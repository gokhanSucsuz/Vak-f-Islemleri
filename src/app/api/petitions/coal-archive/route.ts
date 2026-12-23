import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import Petition from "@/models/Petition";
import SystemSetting from "@/models/SystemSetting";
import Log from "@/models/Log";
import {
  DEFAULT_POVERTY_THRESHOLD,
  matchesCoalSearch,
  sanitizeCoalDataShared,
  sortCoalDocsShared,
} from "@/lib/coalReporting";
import {
  computeCoalHouseholdBlindKey,
  findDuplicateCoalHousehold,
} from "@/app/api/petitions/route";
import { gunzipSync } from "zlib";

function isAdminOrManagerSession(session: any): boolean {
  const role = (session?.user as any)?.role;
  return role === "superadmin" || role === "manager";
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    await dbConnect();

    const { searchParams } = new URL(req.url);
    const scope = searchParams.get("scope") === "archived" ? "archived" : "active";
    const archiveYear = (searchParams.get("archiveYear") || "all").trim();
    const staffId = (searchParams.get("staffId") || "all").trim();
    const coalFilter = (searchParams.get("coalFilter") || "all").trim();
    const search = (searchParams.get("search") || "").trim();
    const sortBy = (searchParams.get("sortBy") || "per_capita_asc").trim();

    const isManager = isAdminOrManagerSession(session);
    const currentUserId = String((session.user as any)?.id || "").trim();

    const query: any = {
      petitionType: "komur",
      isArchived: scope === "archived" ? true : { $ne: true },
    };

    if (scope === "archived" && /^\d{4}$/.test(archiveYear)) {
      query.archiveYear = Number(archiveYear);
    }

    if (!isManager) {
      if (!mongoose.Types.ObjectId.isValid(currentUserId)) {
        return NextResponse.json({ error: "Geçersiz kullanıcı oturumu." }, { status: 403 });
      }
      query.createdBy = new mongoose.Types.ObjectId(currentUserId);
    } else if (staffId && staffId !== "all") {
      if (mongoose.Types.ObjectId.isValid(staffId)) {
        query.createdBy = new mongoose.Types.ObjectId(staffId);
      } else if (staffId === "unknown") {
        query.createdBy = { $in: [null, undefined] };
      }
    }

    const [rawDocs, thresholdDoc] = await Promise.all([
      Petition.find(query)
        .populate("createdBy", "name email title role")
        .lean(),
      SystemSetting.findOne({ key: "povertyThreshold" }).lean(),
    ]);

    const rawT = Number((thresholdDoc as any)?.value);
    const povertyThreshold =
      Number.isFinite(rawT) && rawT >= 0 ? rawT : DEFAULT_POVERTY_THRESHOLD;

    const filtered: any[] = [];
    for (const doc of rawDocs as any[]) {
      const cd = sanitizeCoalDataShared(doc.coalData);
      const enriched = { ...doc, coalData: cd };

      if (coalFilter && coalFilter !== "all") {
        if (coalFilter === "eligible" && cd.perCapitaIncome > povertyThreshold) continue;
        if (coalFilter === "over" && cd.perCapitaIncome <= povertyThreshold) continue;
        if (coalFilter === "renter" && !(cd.isRenter || cd.rentAmount > 0)) continue;
        if (coalFilter === "debtor" && !(cd.hasDebt || cd.debtAmount > 0)) continue;
      }

      if (search && !matchesCoalSearch(enriched, search)) continue;

      filtered.push(enriched);
    }

    const sorted = sortCoalDocsShared(filtered, sortBy, povertyThreshold);

    const petitions = sorted.map((doc: any) => {
      let htmlContent = "";
      if (doc.contentCompressed) {
        try {
          const buf = Buffer.isBuffer(doc.contentCompressed)
            ? doc.contentCompressed
            : Buffer.from(doc.contentCompressed.buffer || doc.contentCompressed);
          htmlContent = gunzipSync(buf).toString("utf8");
        } catch {
          htmlContent = "";
        }
      }

      return {
        _id: String(doc._id),
        citizenName: doc.citizenName || "",
        tcNo: doc.tcNo || "",
        subject: doc.subject || "",
        coalData: doc.coalData,
        htmlContent,
        createdAt: doc.createdAt,
        archiveYear: doc.archiveYear ?? (doc.createdAt ? new Date(doc.createdAt).getFullYear() : null),
        archivedAt: doc.archivedAt || null,
        archiveLabel: doc.archiveLabel || "",
        createdBy: doc.createdBy || null,
      };
    });

    return NextResponse.json({
      petitions,
      povertyThreshold,
      totalCount: petitions.length,
    });
  } catch (error: any) {
    console.error("GET /api/petitions/coal-archive error:", error);
    return NextResponse.json(
      { error: error.message || "Arşiv indirme verileri hazırlanamadı." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }
    if (!isAdminOrManagerSession(session)) {
      return NextResponse.json(
        {
          error:
            "Kömür dilekçesi arşivleme ve arşivden çıkarma işlemleri yalnızca yöneticiler tarafından yapılabilir.",
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const action = body.action === "unarchive" ? "unarchive" : "archive";
    const userId = String((session.user as any)?.id || "").trim();

    await dbConnect();

    if (action === "unarchive") {
      const petitionId = String(body.petitionId || "").trim();
      if (!petitionId || !mongoose.Types.ObjectId.isValid(petitionId)) {
        return NextResponse.json(
          { error: "Geçersiz dilekçe kimliği." },
          { status: 400 }
        );
      }

      const doc: any = await Petition.findById(petitionId)
        .select("petitionType isArchived citizenName tcNo coalData")
        .lean();

      if (!doc || doc.petitionType !== "komur") {
        return NextResponse.json(
          { error: "Arşivlenmiş kömür dilekçesi bulunamadı." },
          { status: 404 }
        );
      }

      if (!doc.isArchived) {
        return NextResponse.json(
          { error: "Bu dilekçe zaten aktif listededir." },
          { status: 400 }
        );
      }

      const cd = sanitizeCoalDataShared(doc.coalData);
      if (cd.householdNo) {
        const dup = await findDuplicateCoalHousehold(cd.householdNo, petitionId);
        if (dup) {
          return NextResponse.json(
            {
              error: `Bu Hane No (#${cd.householdNo}) aktif kömür dilekçeleri arasında zaten kayıtlıdır (${dup.dateStr}${dup.staffName ? ` • Personel: ${dup.staffName}` : ""}). Arşivden çıkarılamaz.`,
              code: "DUPLICATE_HOUSEHOLD_NO",
            },
            { status: 409 }
          );
        }
      }

      const coalHouseholdKey = cd.householdNo
        ? computeCoalHouseholdBlindKey(cd.householdNo)
        : undefined;

      const updateOps: any = {
        $set: {
          isArchived: false,
          archivedAt: null,
          archivedBy: null,
          archiveYear: null,
          archiveLabel: "",
          ...(coalHouseholdKey ? { coalHouseholdKey } : {}),
        },
      };
      if (!coalHouseholdKey) {
        updateOps.$unset = { coalHouseholdKey: "" };
      }

      await Petition.updateOne({ _id: doc._id }, updateOps);

      await Log.create({
        userId,
        action: "KOMUR_DILEKCESI_ARSIVDEN_CIKARILDI",
        details: `${doc.citizenName} (${doc.tcNo}) kömür yardımı dilekçesi arşivden çıkarılarak aktif listeye alındı.`,
      });

      return NextResponse.json({ success: true });
    }

    // action === "archive"
    const archiveYearMode =
      body.archiveYearMode === "byCreatedAt" ? "byCreatedAt" : "fixed";
    const parsedYear = Number(body.archiveYear);
    const currentYear = new Date().getFullYear();
    const targetYear =
      Number.isFinite(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
        ? Math.trunc(parsedYear)
        : currentYear;
    const archiveLabel = String(body.archiveLabel || "")
      .trim()
      .slice(0, 120);

    const activeDocs: any[] = await Petition.find({
      petitionType: "komur",
      isArchived: { $ne: true },
    })
      .select("_id createdAt")
      .lean();

    if (activeDocs.length === 0) {
      return NextResponse.json(
        { error: "Arşivlenecek aktif kömür dilekçesi bulunmamaktadır." },
        { status: 400 }
      );
    }

    const now = new Date();
    let archivedCount = 0;

    if (archiveYearMode === "byCreatedAt") {
      const idsByYear = new Map<number, mongoose.Types.ObjectId[]>();
      for (const doc of activeDocs) {
        const d = doc.createdAt ? new Date(doc.createdAt) : now;
        const yr = Number.isFinite(d.getTime()) ? d.getFullYear() : targetYear;
        const list = idsByYear.get(yr) || [];
        list.push(doc._id);
        idsByYear.set(yr, list);
      }

      for (const [yr, ids] of idsByYear.entries()) {
        const res = await Petition.updateMany(
          { _id: { $in: ids } },
          {
            $set: {
              isArchived: true,
              archivedAt: now,
              archivedBy: userId,
              archiveYear: yr,
              archiveLabel,
            },
            $unset: { coalHouseholdKey: "" },
          }
        );
        archivedCount += res.modifiedCount || ids.length;
      }

      const yearSummary = Array.from(idsByYear.keys())
        .sort((a, b) => b - a)
        .join(", ");

      await Log.create({
        userId,
        action: "KOMUR_DILEKCELERI_ARSIVLENDI",
        details: `${archivedCount} adet kömür yardımı dilekçesi kayıt tarihine göre (${yearSummary}) yıllarına arşivlendi.${archiveLabel ? ` Etiket: ${archiveLabel}` : ""}`,
      });
    } else {
      const res = await Petition.updateMany(
        {
          petitionType: "komur",
          isArchived: { $ne: true },
        },
        {
          $set: {
            isArchived: true,
            archivedAt: now,
            archivedBy: userId,
            archiveYear: targetYear,
            archiveLabel,
          },
          $unset: { coalHouseholdKey: "" },
        }
      );
      archivedCount = res.modifiedCount || activeDocs.length;

      await Log.create({
        userId,
        action: "KOMUR_DILEKCELERI_ARSIVLENDI",
        details: `${archivedCount} adet kömür yardımı dilekçesi ${targetYear} yılı arşivine taşındı.${archiveLabel ? ` Etiket: ${archiveLabel}` : ""}`,
      });
    }

    return NextResponse.json({
      success: true,
      archivedCount,
      archiveYear: targetYear,
      archivedAt: now.toISOString(),
    });
  } catch (error: any) {
    console.error("POST /api/petitions/coal-archive error:", error);
    return NextResponse.json(
      { error: error.message || "Arşivleme işlemi gerçekleştirilemedi." },
      { status: 500 }
    );
  }
}
