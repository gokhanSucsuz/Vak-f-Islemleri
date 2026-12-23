import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import Petition from "@/models/Petition";
import Log from "@/models/Log";
import {
  sanitizeCoalData,
  computeCoalHouseholdBlindKey,
  findDuplicateCoalHousehold,
} from "@/app/api/petitions/route";
import { formatStaffDisplayName } from "@/lib/staffIdentity";
import { releaseCoalReportLockForPetition } from "@/lib/coalReporting";
import { gunzipSync, gzipSync } from "zlib";

function isPetitionOwnerOrAdmin(sessionUser: any, createdBy: any): boolean {
  const userRole = sessionUser?.role;
  if (userRole === "superadmin" || userRole === "manager") return true;

  const currentUserId = String(sessionUser?.id || "").trim();
  const ownerId = String(createdBy?._id || createdBy || "").trim();
  if (currentUserId && ownerId && currentUserId === ownerId) return true;

  const currentEmail = String(sessionUser?.email || "")
    .trim()
    .toLowerCase();
  const ownerEmail = String(createdBy?.email || "")
    .trim()
    .toLowerCase();
  if (currentEmail && ownerEmail && currentEmail === ownerEmail) return true;

  const currentStaffName = formatStaffDisplayName(
    sessionUser?.name,
    userRole,
    sessionUser?.email,
    ""
  )
    .trim()
    .toLocaleUpperCase("tr-TR");
  const ownerStaffName = formatStaffDisplayName(
    createdBy?.name,
    undefined,
    createdBy?.email,
    ""
  )
    .trim()
    .toLocaleUpperCase("tr-TR");
  if (currentStaffName && ownerStaffName && currentStaffName === ownerStaffName) {
    return true;
  }

  return false;
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    const { id } = await params;
    await dbConnect();

    const doc: any = await Petition.findById(id)
      .populate("createdBy", "name email title")
      .populate("updatedBy", "name email")
      .lean();

    if (!doc) {
      return NextResponse.json({ error: "Dilekçe bulunamadı" }, { status: 404 });
    }

    if (!isPetitionOwnerOrAdmin(session.user, doc.createdBy)) {
      return NextResponse.json(
        {
          error:
            "Diğer personellerin aldığı dilekçeleri görüntüleme veya müdahale etme yetkiniz bulunmamaktadır.",
        },
        { status: 403 }
      );
    }

    let htmlContent = "";
    if (doc.contentCompressed) {
      const buf = Buffer.isBuffer(doc.contentCompressed)
        ? doc.contentCompressed
        : Buffer.from(doc.contentCompressed.buffer || doc.contentCompressed);
      htmlContent = gunzipSync(buf).toString("utf8");
    }

    const { contentCompressed: _omit, ...rest } = doc;
    return NextResponse.json({
      petition: {
        ...rest,
        coalData:
          rest.petitionType === "komur" || rest.coalData
            ? sanitizeCoalData(rest.coalData)
            : null,
        htmlContent,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Dilekçe içeriği okunamadı" },
      { status: 500 }
    );
  }
}

export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json();
    const citizenName = String(body.citizenName || "")
      .trim()
      .toLocaleUpperCase("tr-TR");
    const tcNo = String(body.tcNo || "").replace(/\D/g, "").slice(0, 11);
    const subject = String(body.subject || "")
      .trim()
      .toLocaleUpperCase("tr-TR");
    const petitionType =
      body.petitionType === "matbu"
        ? "matbu"
        : body.petitionType === "komur"
          ? "komur"
          : "detayli";
    const htmlContent = String(body.htmlContent || "").trim();
    const coalData =
      petitionType === "komur" || body.coalData
        ? sanitizeCoalData(body.coalData)
        : null;

    if (!citizenName || !tcNo || !htmlContent) {
      return NextResponse.json(
        { error: "Ad Soyad, T.C. Kimlik No ve içerik zorunludur." },
        { status: 400 }
      );
    }

    if (petitionType === "komur") {
      if (!coalData?.householdNo) {
        return NextResponse.json(
          {
            error:
              "Kömür yardımı dilekçesinde Hane No girişi zorunludur! Daha önce Hane No girilmemiş dilekçelerde düzenleme kaydedilirken Hane No mutlaka girilmelidir.",
            code: "MISSING_HOUSEHOLD_NO",
          },
          { status: 400 }
        );
      }
      if (!coalData?.phone || coalData.phone.replace(/\D/g, "").length < 10) {
        return NextResponse.json(
          {
            error: "Kömür yardımı dilekçesinde geçerli bir Telefon No girişi zorunludur!",
            code: "MISSING_PHONE",
          },
          { status: 400 }
        );
      }
      if (!coalData?.neighborhood || !coalData?.address) {
        return NextResponse.json(
          {
            error: "Kömür yardımı dilekçesinde Mahalle / Köy ve Açık Adres alanlarının girişi zorunludur!",
            code: "MISSING_ADDRESS",
          },
          { status: 400 }
        );
      }
    }

    if (petitionType === "matbu") {
      if (!coalData?.address || !coalData.address.trim()) {
        return NextResponse.json(
          {
            error: "Matbu dilekçede Açık Adres girişi zorunludur!",
            code: "MISSING_MATBU_ADDRESS",
          },
          { status: 400 }
        );
      }
      if (!coalData?.phone || coalData.phone.replace(/\D/g, "").length < 10) {
        return NextResponse.json(
          {
            error: "Matbu dilekçede geçerli bir Telefon No girişi zorunludur!",
            code: "MISSING_MATBU_PHONE",
          },
          { status: 400 }
        );
      }
    }

    await dbConnect();

    const existing: any = await Petition.findById(id)
      .select("createdBy createdAt petitionType coalData isArchived")
      .populate("createdBy", "name email title")
      .lean();
    if (!existing) {
      return NextResponse.json({ error: "Dilekçe bulunamadı" }, { status: 404 });
    }

    if (existing.isArchived) {
      return NextResponse.json(
        {
          error:
            "Arşivlenmiş kömür dilekçeleri düzenlenemez veya silinemez. Gerekirse önce arşivden çıkarın.",
        },
        { status: 400 }
      );
    }

    if (!isPetitionOwnerOrAdmin(session.user, existing.createdBy)) {
      return NextResponse.json(
        {
          error:
            "Başka bir personelin dilekçesini düzenleyemez ve müdahale edemezsiniz.",
        },
        { status: 403 }
      );
    }

    let coalHouseholdKey: string | undefined = undefined;
    if (petitionType === "komur" && coalData?.householdNo) {
      const dup = await findDuplicateCoalHousehold(coalData.householdNo, id);
      if (dup) {
        return NextResponse.json(
          {
            error: `Bu Hane No (#${coalData.householdNo}) sistemde başka bir kömür yardımı dilekçesinde zaten kayıtlıdır (${dup.dateStr}${dup.staffName ? ` • Personel: ${dup.staffName}` : ""}). Aynı Hane No tekrar kaydedilemez!`,
            code: "DUPLICATE_HOUSEHOLD_NO",
          },
          { status: 409 }
        );
      }
      coalHouseholdKey = computeCoalHouseholdBlindKey(coalData.householdNo);
    }

    const rawBuffer = Buffer.from(htmlContent, "utf8");
    const contentCompressed = gzipSync(rawBuffer);

    let updated: any;
    try {
      updated = await Petition.findByIdAndUpdate(
        id,
        {
          $set: {
            petitionType,
            citizenName,
            tcNo,
            subject,
            ...(coalHouseholdKey ? { coalHouseholdKey } : {}),
            coalData,
            contentCompressed,
            originalSize: rawBuffer.length,
            updatedBy: (session.user as any).id,
          },
          ...(!coalHouseholdKey ? { $unset: { coalHouseholdKey: 1 } } : {}),
        },
        { new: true }
      )
        .select("-contentCompressed")
        .populate("createdBy", "name email title")
        .populate("updatedBy", "name email")
        .lean();
    } catch (updateErr: any) {
      if (updateErr?.code === 11000) {
        return NextResponse.json(
          {
            error: `Bu Hane No (#${coalData?.householdNo || ""}) sistemde zaten kayıtlıdır. Aynı Hane No ile mükerrer kayıt yapılamaz!`,
            code: "DUPLICATE_HOUSEHOLD_NO",
          },
          { status: 409 }
        );
      }
      throw updateErr;
    }

    if (!updated) {
      return NextResponse.json({ error: "Dilekçe bulunamadı" }, { status: 404 });
    }

    await Log.create({
      userId: (session.user as any).id,
      action: "DİLEKÇE GÜNCELLENDİ",
      details: `${citizenName} (${tcNo}) dilekçesi güncellendi.`,
    });

    return NextResponse.json({
      petition: {
        ...updated,
        coalData:
          updated.petitionType === "komur" || updated.coalData
            ? sanitizeCoalData(updated.coalData)
            : null,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Dilekçe güncellenemedi" },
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
    await dbConnect();

    const existing: any = await Petition.findById(id)
      .select("createdBy citizenName tcNo isArchived")
      .populate("createdBy", "name email title")
      .lean();
    if (!existing) {
      return NextResponse.json({ error: "Dilekçe bulunamadı" }, { status: 404 });
    }

    if (existing.isArchived) {
      return NextResponse.json(
        {
          error:
            "Arşivlenmiş kömür dilekçeleri düzenlenemez veya silinemez. Gerekirse önce arşivden çıkarın.",
        },
        { status: 400 }
      );
    }

    const userId = String((session.user as any)?.id || "");
    if (!isPetitionOwnerOrAdmin(session.user, existing.createdBy)) {
      return NextResponse.json(
        { error: "Başka bir personelin dilekçesini silme yetkiniz bulunmamaktadır." },
        { status: 403 }
      );
    }

    await Petition.findByIdAndDelete(id);
    await releaseCoalReportLockForPetition(id);

    await Log.create({
      userId: userId,
      action: "DİLEKÇE SİLİNDİ",
      details: `${existing.citizenName} (${existing.tcNo}) dilekçesi silindi.`,
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Dilekçe silinemedi" },
      { status: 500 }
    );
  }
}
