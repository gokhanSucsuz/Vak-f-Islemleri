import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import CimerApplication from "@/models/CimerApplication";
import Log from "@/models/Log";
import {
  computeCimerAppNoBlindKey,
  enrichCimerDoc,
  maskNameToInitials,
  normalizePhoneDigits,
  parseApplicationNumbers,
  parseValidDate,
  resolveDocApplicationNumbers,
} from "@/app/api/cimer/route";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Geçersiz başvuru kimliği." }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "edit").trim();
    const userId = String((session.user as any).id);
    const role = String((session.user as any).role || "");
    const isAdmin = role === "superadmin" || role === "manager";

    await dbConnect();

    const doc: any = await CimerApplication.findById(id);
    if (!doc) {
      return NextResponse.json({ error: "CİMER başvurusu bulunamadı." }, { status: 404 });
    }

    const logDisplayName = () =>
      doc.hasConfidentialityOrder ? maskNameToInitials(doc.applicantName) : doc.applicantName;

    if (action === "complete") {
      doc.status = "completed";
      doc.completedAt = parseValidDate(body.completedAt, new Date());
      doc.completedBy = userId;
      doc.resultSummary = String(body.resultSummary ?? doc.resultSummary ?? "")
        .trim()
        .slice(0, 2000);
      if (body.markFirstResponseEntered && !doc.firstResponseEntered) {
        doc.firstResponseEntered = true;
        doc.firstResponseDate = new Date();
        doc.firstResponseBy = userId;
      }
      doc.updatedBy = userId;
      await doc.save();

      const loggedNums = resolveDocApplicationNumbers(doc).join(", #");
      void Log.create({
        userId,
        action: "CIMER_BASVURU_SONUCLANDIRILDI",
        details: `CİMER başvurusu (#${loggedNums}) - ${logDisplayName()} sonuçlandırıldı.`,
      }).catch(() => {});
    } else if (action === "reopen") {
      doc.status = "in_review";
      doc.completedAt = null;
      doc.completedBy = null;
      doc.updatedBy = userId;
      await doc.save();

      const loggedNums = resolveDocApplicationNumbers(doc).join(", #");
      void Log.create({
        userId,
        action: "CIMER_BASVURU_TEKRAR_ACILDI",
        details: `CİMER başvurusu (#${loggedNums}) - ${logDisplayName()} tekrar incelemeye alındı.`,
      }).catch(() => {});
    } else if (action === "toggleFirstResponse") {
      const entered = Boolean(body.firstResponseEntered);
      doc.firstResponseEntered = entered;
      if (entered) {
        doc.firstResponseDate = parseValidDate(
          body.firstResponseDate,
          doc.firstResponseDate || new Date()
        );
        doc.firstResponseNote = String(
          body.firstResponseNote ?? doc.firstResponseNote ?? ""
        )
          .trim()
          .slice(0, 1000);
        doc.firstResponseBy = userId;
      } else {
        doc.firstResponseDate = null;
        doc.firstResponseNote = "";
        doc.firstResponseBy = null;
      }
      doc.updatedBy = userId;
      await doc.save();

      const loggedNums = resolveDocApplicationNumbers(doc).join(", #");
      void Log.create({
        userId,
        action: "CIMER_ILK_CEVAP_GUNCELLENDI",
        details: `CİMER başvurusu (#${loggedNums}) ilk cevap durumu güncellendi: ${entered ? "Girildi" : "Girilmedi"}.`,
      }).catch(() => {});
    } else {
      if (doc.hasConfidentialityOrder && !isAdmin && String(doc.createdBy) !== userId) {
        return NextResponse.json(
          {
            error:
              "Gizlilik kararı bulunan bu kaydı yalnızca yöneticiler veya kaydı oluşturan personel düzenleyebilir.",
          },
          { status: 403 }
        );
      }

      const applicationNumbers = parseApplicationNumbers(
        body.applicationNumbers,
        body.applicationNo
      );
      const applicationNo = applicationNumbers[0] || "";
      const applicantName = String(body.applicantName || "")
        .replace(/\s+/g, " ")
        .trim()
        .toLocaleUpperCase("tr-TR")
        .slice(0, 160);

      if (applicationNumbers.length === 0 || !applicationNo) {
        return NextResponse.json(
          { error: "En az bir CİMER başvuru numarası zorunludur." },
          { status: 400 }
        );
      }
      if (!applicantName) {
        return NextResponse.json(
          { error: "Başvuru sahibinin adı soyadı zorunludur." },
          { status: 400 }
        );
      }

      const applicationNoKeys = applicationNumbers
        .map((num) => computeCimerAppNoBlindKey(num))
        .filter((k): k is string => Boolean(k));
      const applicationNoKey = applicationNoKeys[0];
      if (applicationNoKeys.length > 0) {
        const dup: any = await CimerApplication.findOne({
          _id: { $ne: doc._id },
          $or: [
            { applicationNoKey: { $in: applicationNoKeys } },
            { applicationNoKeys: { $in: applicationNoKeys } },
          ],
        })
          .select("_id applicationNo applicationNumbers")
          .lean();
        if (dup) {
          const dupNums = resolveDocApplicationNumbers(dup);
          const dupSet = new Set(dupNums.map((n) => n.replace(/\s+/g, "")));
          const conflicts = applicationNumbers.filter((n) =>
            dupSet.has(n.replace(/\s+/g, ""))
          );
          const conflictLabel =
            conflicts.length > 0 ? conflicts.join(", #") : applicationNo;
          return NextResponse.json(
            {
              error: `Bu başvuru numarası (#${conflictLabel}) başka bir kayıtta zaten kullanılmaktadır.`,
              code: "DUPLICATE_APPLICATION_NO",
            },
            { status: 409 }
          );
        }
      }

      doc.applicationNo = applicationNo;
      doc.applicationNumbers = applicationNumbers;
      doc.markModified("applicationNumbers");
      if (applicationNoKey) doc.applicationNoKey = applicationNoKey;
      doc.applicationNoKeys = applicationNoKeys;
      doc.applicationDate = parseValidDate(body.applicationDate, doc.applicationDate);
      doc.applicantName = applicantName;
      doc.tcNo = String(body.tcNo || "").replace(/\D/g, "").slice(0, 11);
      doc.phone = normalizePhoneDigits(body.phone);
      doc.address = String(body.address || "").trim().slice(0, 500);
      doc.subject = String(body.subject || "").trim().slice(0, 300);
      doc.notes = String(body.notes || "").trim().slice(0, 2000);
      if (body.hasConfidentialityOrder !== undefined) {
        doc.hasConfidentialityOrder = Boolean(body.hasConfidentialityOrder);
      }

      const firstResponseEntered = Boolean(body.firstResponseEntered);
      doc.firstResponseEntered = firstResponseEntered;
      if (firstResponseEntered) {
        doc.firstResponseDate = parseValidDate(
          body.firstResponseDate,
          doc.firstResponseDate || new Date()
        );
        doc.firstResponseNote = String(body.firstResponseNote || "")
          .trim()
          .slice(0, 1000);
        if (!doc.firstResponseBy) doc.firstResponseBy = userId;
      } else {
        doc.firstResponseDate = null;
        doc.firstResponseNote = "";
        doc.firstResponseBy = null;
      }

      const nextStatus = body.status === "completed" ? "completed" : "in_review";
      doc.status = nextStatus;
      if (nextStatus === "completed") {
        doc.completedAt = parseValidDate(body.completedAt, doc.completedAt || new Date());
        if (!doc.completedBy) doc.completedBy = userId;
        doc.resultSummary = String(body.resultSummary || "").trim().slice(0, 2000);
      } else {
        doc.completedAt = null;
        doc.completedBy = null;
      }

      doc.updatedBy = userId;

      try {
        await doc.save();
      } catch (err: any) {
        if (err?.code === 11000) {
          return NextResponse.json(
            {
              error: `Girilen başvuru numaralarından biri (#${applicationNumbers.join(", #")}) başka bir kayıtta zaten kullanılmaktadır.`,
              code: "DUPLICATE_APPLICATION_NO",
            },
            { status: 409 }
          );
        }
        throw err;
      }

      void Log.create({
        userId,
        action: "CIMER_BASVURU_GUNCELLENDI",
        details: `CİMER başvurusu (#${applicationNumbers.join(", #")}) - ${logDisplayName()} güncellendi.${doc.hasConfidentialityOrder ? " [Gizlilik Kararlı]" : ""}`,
      }).catch(() => {});
    }

    const populated = await CimerApplication.findById(doc._id)
      .populate("createdBy", "name email role")
      .populate("updatedBy", "name email role")
      .populate("firstResponseBy", "name email role")
      .populate("completedBy", "name email role")
      .lean();

    return NextResponse.json({
      application: enrichCimerDoc(populated, { userId, role }),
    });
  } catch (error: any) {
    console.error("PATCH /api/cimer/[id] error:", error);
    return NextResponse.json(
      { error: error.message || "CİMER başvurusu güncellenemedi." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Geçersiz başvuru kimliği." }, { status: 400 });
    }

    await dbConnect();
    const existing: any = await CimerApplication.findById(id)
      .select("createdBy applicationNo applicationNumbers applicantName hasConfidentialityOrder")
      .lean();
    if (!existing) {
      return NextResponse.json({ error: "CİMER başvurusu bulunamadı." }, { status: 404 });
    }

    const role = (session.user as any).role;
    const userId = String((session.user as any).id || "");
    const isAdmin = role === "superadmin" || role === "manager";
    if (!isAdmin && String(existing.createdBy) !== userId) {
      return NextResponse.json(
        { error: "Sadece yöneticiler veya kaydı oluşturan personel silebilir." },
        { status: 403 }
      );
    }

    await CimerApplication.findByIdAndDelete(id);

    const deletedNums = resolveDocApplicationNumbers(existing).join(", #");
    const delLogName = existing.hasConfidentialityOrder
      ? maskNameToInitials(existing.applicantName)
      : existing.applicantName;
    void Log.create({
      userId,
      action: "CIMER_BASVURU_SILINDI",
      details: `CİMER başvurusu (#${deletedNums}) - ${delLogName} silindi.`,
    }).catch(() => {});

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("DELETE /api/cimer/[id] error:", error);
    return NextResponse.json(
      { error: error.message || "CİMER başvurusu silinemedi." },
      { status: 500 }
    );
  }
}
