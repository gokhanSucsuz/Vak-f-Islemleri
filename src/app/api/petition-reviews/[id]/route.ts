import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import PetitionReview from "@/models/PetitionReview";
import Log from "@/models/Log";
import { extractNeighborhoodAndAddress } from "@/lib/turkish";
import { computeReviewWaitMetrics, stripPhoneFromAddress } from "../route";

function normalizePhoneDigits(raw: any): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0090") && digits.length > 4) {
    digits = "0" + digits.slice(4);
  } else if (
    (trimmed.startsWith("+90") && digits.startsWith("90")) ||
    (digits.startsWith("90") && digits.length >= 12)
  ) {
    digits = "0" + digits.slice(2);
  } else if (digits[0] === "5") {
    digits = "0" + digits;
  } else if (digits.length === 10 && /^[2348]/.test(digits)) {
    digits = "0" + digits;
  }
  return digits.slice(0, 11);
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Geçersiz kayıt kimliği." }, { status: 400 });
    }

    await dbConnect();

    const existing: any = await PetitionReview.findById(id);
    if (!existing) {
      return NextResponse.json({ error: "İnceleme kaydı bulunamadı." }, { status: 404 });
    }

    const body = await req.json();
    const currentUserId = (session.user as any).id;
    const isSuperAdmin =
      String((session.user as any).role || "").trim().toLowerCase() === "superadmin";

    const wasReviewed = existing.status === "reviewed";

    // İncelemesi tamamlanmış bir kaydın durumunu yalnızca Süper Admin geri alabilir
    if (wasReviewed && body.status && body.status !== "reviewed" && !isSuperAdmin) {
      return NextResponse.json(
        {
          error:
            "İncelemesi tamamlanmış bir kaydın durumunu yalnızca Süper Admin geri alabilir.",
        },
        { status: 403 }
      );
    }

    if (typeof body.citizenName === "string" && body.citizenName.trim()) {
      existing.citizenName = body.citizenName.trim().toLocaleUpperCase("tr-TR");
    }
    if (typeof body.tcNo === "string") {
      const cleanTc = body.tcNo.replace(/\D/g, "").slice(0, 11);
      if (cleanTc.length === 11) {
        existing.tcNo = cleanTc;
      }
    }
    if (typeof body.phone === "string") {
      existing.phone = normalizePhoneDigits(body.phone);
    }
    if (typeof body.address === "string" || typeof body.neighborhood === "string") {
      const rawAddrObj =
        typeof body.address === "string"
          ? stripPhoneFromAddress(body.address)
          : stripPhoneFromAddress(existing.address);
      let nextAddress = rawAddrObj.cleanAddress;
      let nextNeighborhood =
        typeof body.neighborhood === "string"
          ? stripPhoneFromAddress(body.neighborhood).cleanAddress
          : stripPhoneFromAddress(existing.neighborhood).cleanAddress;

      if (!existing.phone && rawAddrObj.extractedPhone) {
        existing.phone = rawAddrObj.extractedPhone;
      }

      if (nextAddress && !nextNeighborhood) {
        const parsed = extractNeighborhoodAndAddress(nextAddress);
        if (parsed.neighborhood) {
          nextNeighborhood = stripPhoneFromAddress(parsed.neighborhood).cleanAddress;
          nextAddress = stripPhoneFromAddress(
            parsed.remainingAddress || nextAddress
          ).cleanAddress;
        }
      }
      existing.address = nextAddress;
      existing.neighborhood = nextNeighborhood;
    }
    if (typeof body.subject === "string") {
      existing.subject = body.subject.trim().toLocaleUpperCase("tr-TR");
    }
    if (typeof body.petitionSummary === "string") {
      existing.petitionSummary = body.petitionSummary.trim().toLocaleUpperCase("tr-TR");
    }
    if (typeof body.reviewNotes === "string") {
      existing.reviewNotes = body.reviewNotes.trim().toLocaleUpperCase("tr-TR");
    }

    if (body.status === "reviewed") {
      existing.status = "reviewed";
      if (body.reviewedAt) {
        const parsedDate = new Date(body.reviewedAt);
        existing.reviewedAt = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
      } else if (!existing.reviewedAt) {
        existing.reviewedAt = new Date();
      }
      if (body.reviewedBy && mongoose.Types.ObjectId.isValid(String(body.reviewedBy))) {
        existing.reviewedBy = new mongoose.Types.ObjectId(String(body.reviewedBy));
      } else if (!existing.reviewedBy) {
        existing.reviewedBy = new mongoose.Types.ObjectId(currentUserId);
      }
    } else if (body.status === "pending") {
      existing.status = "pending";
      existing.reviewedAt = null;
      existing.reviewedBy = null;
    }

    await existing.save();

    const revertedToPending = wasReviewed && existing.status === "pending";

    await Log.create({
      userId: currentUserId,
      action: revertedToPending
        ? "DİLEKÇE İNCELEME DURUMU GERİ ALINDI"
        : existing.status === "reviewed"
          ? "DİLEKÇE İNCELEMESİ TAMAMLANDI"
          : "İNCELENECEK DİLEKÇE GÜNCELLENDİ",
      details: `${existing.citizenName} (${existing.tcNo}) inceleme durumu: ${
        existing.status === "reviewed" ? "İNCELENDİ" : "İNCELEME BEKLİYOR"
      }.`,
    });

    const populated: any = await PetitionReview.findById(existing._id)
      .populate("petitionCreatedBy", "name email role title")
      .populate("transferredBy", "name email role title")
      .populate("reviewedBy", "name email role title")
      .lean();

    const waitInfo = computeReviewWaitMetrics(populated);

    return NextResponse.json({
      review: {
        ...populated,
        _id: String(populated._id),
        sourcePetitionId: populated.sourcePetitionId
          ? String(populated.sourcePetitionId)
          : null,
        waitingDays: waitInfo.waitingDays,
        waitingLabel: waitInfo.waitingLabel,
        urgencyLevel: waitInfo.urgencyLevel,
      },
    });
  } catch (error: any) {
    console.error("PetitionReview PUT error:", error);
    return NextResponse.json(
      { error: error.message || "İnceleme kaydı güncellenemedi" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Geçersiz kayıt kimliği." }, { status: 400 });
    }

    await dbConnect();

    // DİKKAT: Sadece İncelenecek Dilekçeler (PetitionReview) tablosundaki kayıt silinir,
    // Dilekçe İşlemleri (Petition) tablosundaki asıl dilekçe KESİNLİKLE SİLİNMEZ.
    const existing: any = await PetitionReview.findById(id).lean();
    if (!existing) {
      return NextResponse.json({ error: "İnceleme kaydı bulunamadı." }, { status: 404 });
    }

    const isSuperAdmin =
      String((session.user as any).role || "").trim().toLowerCase() === "superadmin";

    if (existing.status === "reviewed" && !isSuperAdmin) {
      return NextResponse.json(
        {
          error:
            "İncelemesi tamamlanmış kayıtları yalnızca Süper Admin silebilir.",
        },
        { status: 403 }
      );
    }

    await PetitionReview.findByIdAndDelete(id);

    await Log.create({
      userId: (session.user as any).id,
      action: "İNCELENECEK DİLEKÇE KAYDI SİLİNDİ",
      details: `${existing.citizenName} (${existing.tcNo}) inceleme listesinden çıkarıldı (Asıl dilekçe korundu).`,
    });

    return NextResponse.json({
      success: true,
      message: "İnceleme kaydı listeden silindi (Asıl dilekçe kaydı korundu).",
    });
  } catch (error: any) {
    console.error("PetitionReview DELETE error:", error);
    return NextResponse.json(
      { error: error.message || "İnceleme kaydı silinemedi" },
      { status: 500 }
    );
  }
}
