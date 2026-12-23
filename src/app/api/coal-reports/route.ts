import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import Petition from "@/models/Petition";
import SystemSetting from "@/models/SystemSetting";
import Log from "@/models/Log";
import { CoalReportBatch, CoalReportLock } from "@/models/CoalReportBatch";
import {
  DEFAULT_POVERTY_THRESHOLD,
  getActiveReportedPetitionMap,
  getCoalFilterLabelTR,
  matchesCoalSearch,
  sanitizeCoalDataShared,
  sortCoalDocsShared,
} from "@/lib/coalReporting";
import { formatStaffDisplayName } from "@/lib/staffIdentity";

function isSuperAdminSession(session: any): boolean {
  return Boolean(session?.user && (session.user as any).role === "superadmin");
}

function buildFilterQuery(staffId: string) {
  const query: any = { petitionType: "komur", isArchived: { $ne: true } };
  if (staffId && staffId !== "all") {
    if (mongoose.Types.ObjectId.isValid(staffId)) {
      query.createdBy = new mongoose.Types.ObjectId(staffId);
    } else if (staffId === "unknown") {
      query.createdBy = { $in: [null, undefined] };
    }
  }
  return query;
}

async function resolveUnreportedCandidates(options: {
  coalFilter: string;
  staffId: string;
  search: string;
  sortBy: string;
}) {
  const effectiveFilter =
    options.coalFilter === "reported" || options.coalFilter === "unreported"
      ? "all"
      : options.coalFilter || "all";

  const [{ map: reportedMap, activeBatchCount }, thresholdDoc, rawCoalDocs] = await Promise.all([
    getActiveReportedPetitionMap(),
    SystemSetting.findOne({ key: "povertyThreshold" }).lean(),
    Petition.find(buildFilterQuery(options.staffId))
      .select("-contentCompressed")
      .populate("createdBy", "name email title")
      .populate("updatedBy", "name email")
      .lean(),
  ]);

  const rawT = Number((thresholdDoc as any)?.value);
  const povertyThreshold =
    Number.isFinite(rawT) && rawT >= 0 ? rawT : DEFAULT_POVERTY_THRESHOLD;

  const allCoalDocs = await Petition.find({ petitionType: "komur", isArchived: { $ne: true } }).select("_id").lean();
  let totalUnreportedAll = 0;
  let totalReportedAll = 0;
  for (const d of allCoalDocs) {
    if (reportedMap.has(String(d._id))) totalReportedAll++;
    else totalUnreportedAll++;
  }

  let scopedAlreadyReportedCount = 0;
  const normalizedUnreported: any[] = [];

  for (const doc of rawCoalDocs) {
    const cd = sanitizeCoalDataShared(doc.coalData);
    const enriched = { ...doc, coalData: cd };

    if (effectiveFilter !== "all") {
      if (effectiveFilter === "eligible" && cd.perCapitaIncome > povertyThreshold) continue;
      if (effectiveFilter === "over" && cd.perCapitaIncome <= povertyThreshold) continue;
      if (effectiveFilter === "renter" && !(cd.isRenter || cd.rentAmount > 0)) continue;
      if (effectiveFilter === "debtor" && !(cd.hasDebt || cd.debtAmount > 0)) continue;
    }

    if (options.search && !matchesCoalSearch(enriched, options.search)) continue;

    if (reportedMap.has(String(doc._id))) {
      scopedAlreadyReportedCount++;
      continue;
    }

    normalizedUnreported.push(enriched);
  }

  const sortedUnreported = sortCoalDocsShared(
    normalizedUnreported,
    options.sortBy || "per_capita_asc",
    povertyThreshold
  );

  return {
    records: sortedUnreported,
    povertyThreshold,
    scopedAlreadyReportedCount,
    totalUnreportedAll,
    totalReportedAll,
    totalCoalAll: allCoalDocs.length,
    activeBatchCount,
    effectiveFilter,
  };
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }
    if (!isSuperAdminSession(session)) {
      return NextResponse.json(
        { error: "Kömür raporlama işlemleri yalnızca Süper Admin tarafından yapılabilir." },
        { status: 403 }
      );
    }

    await dbConnect();
    const { searchParams } = new URL(req.url);
    const isPreview = searchParams.get("preview") === "1";

    if (isPreview) {
      const coalFilter = searchParams.get("coalFilter") || "all";
      const staffId = (searchParams.get("staffId") || "all").trim();
      const search = (searchParams.get("search") || "").trim();
      const sortBy = searchParams.get("sortBy") || "per_capita_asc";

      const [resolved, latestBatch] = await Promise.all([
        resolveUnreportedCandidates({ coalFilter, staffId, search, sortBy }),
        CoalReportBatch.findOne({}).sort({ batchNo: -1 }).select("batchNo").lean(),
      ]);

      const nextBatchNo = Number((latestBatch as any)?.batchNo || 0) + 1;

      return NextResponse.json({
        nextBatchNo,
        unreportedCount: resolved.records.length,
        scopedAlreadyReportedCount: resolved.scopedAlreadyReportedCount,
        totalUnreportedAll: resolved.totalUnreportedAll,
        totalReportedAll: resolved.totalReportedAll,
        totalCoalAll: resolved.totalCoalAll,
        activeBatchCount: resolved.activeBatchCount,
        povertyThreshold: resolved.povertyThreshold,
        filterLabel: getCoalFilterLabelTR(resolved.effectiveFilter),
      });
    }

    // Alınan tüm rapor partilerini (aktif & iptal edilmiş) listele
    const [{ map: reportedMap }, batches, allCoalCount] = await Promise.all([
      getActiveReportedPetitionMap(),
      CoalReportBatch.find({})
        .populate("createdBy", "name email role")
        .populate("cancelledBy", "name email role")
        .populate({
          path: "petitionIds",
          select: "_id citizenName tcNo coalData createdAt",
        })
        .sort({ batchNo: -1, createdAt: -1 })
        .lean(),
      Petition.countDocuments({ petitionType: "komur", isArchived: { $ne: true } }),
    ]);

    const activeBatchCount = batches.filter((b: any) => b.status === "active").length;
    const cancelledBatchCount = batches.filter((b: any) => b.status === "cancelled").length;

    const existingCoalDocs = await Petition.find({ petitionType: "komur", isArchived: { $ne: true } }).select("_id").lean();
    let totalReportedExisting = 0;
    let totalUnreportedExisting = 0;
    for (const d of existingCoalDocs) {
      if (reportedMap.has(String(d._id))) totalReportedExisting++;
      else totalUnreportedExisting++;
    }

    const serializedBatches = batches.map((b: any) => {
      const items = Array.isArray(b.petitionIds)
        ? b.petitionIds
            .filter((p: any) => p && p._id)
            .map((p: any) => {
              const cd = sanitizeCoalDataShared(p.coalData);
              return {
                _id: String(p._id),
                citizenName: p.citizenName || "",
                tcNo: p.tcNo || "",
                householdNo: cd.householdNo || "",
                perCapitaIncome: cd.perCapitaIncome,
              };
            })
        : [];

      return {
        _id: String(b._id),
        batchNo: Number(b.batchNo || 1),
        format: b.format === "pdf" ? "pdf" : "excel",
        recordCount: Number(b.recordCount || items.length || 0),
        activeExistingCount: items.length,
        eligibleCount: Number(b.eligibleCount || 0),
        overLimitCount: Number(b.overLimitCount || 0),
        povertyThreshold: Number(b.povertyThreshold || DEFAULT_POVERTY_THRESHOLD),
        filterLabel: b.filterLabel || "Tüm Raporlanmamış Kayıtlar",
        status: b.status === "cancelled" ? "cancelled" : "active",
        createdAt: b.createdAt,
        createdByName: formatStaffDisplayName(
          b.createdBy?.name,
          b.createdBy?.role,
          b.createdBy?.email,
          "Gökhan SUÇSUZ"
        ),
        cancelledAt: b.cancelledAt || null,
        cancelledByName: b.cancelledBy
          ? formatStaffDisplayName(
              b.cancelledBy?.name,
              b.cancelledBy?.role,
              b.cancelledBy?.email,
              "Gökhan SUÇSUZ"
            )
          : null,
        cancelReason: b.cancelReason || "",
        citizensPreview: items,
      };
    });

    return NextResponse.json({
      batches: serializedBatches,
      summary: {
        activeBatchCount,
        cancelledBatchCount,
        totalBatchCount: serializedBatches.length,
        totalCoalCount: allCoalCount,
        totalReportedCount: totalReportedExisting,
        totalUnreportedCount: totalUnreportedExisting,
      },
    });
  } catch (error: any) {
    console.error("CoalReports GET error:", error);
    return NextResponse.json(
      { error: error.message || "Kömür rapor listeleri alınamadı" },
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
    if (!isSuperAdminSession(session)) {
      return NextResponse.json(
        { error: "Kömür raporlama işlemleri yalnızca Süper Admin tarafından yapılabilir." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const format = body.format === "pdf" ? "pdf" : "excel";
    const coalFilter = String(body.coalFilter || "all");
    const staffId = String(body.staffId || "all").trim();
    const search = String(body.search || "").trim();
    const sortBy = String(body.sortBy || "per_capita_asc");

    await dbConnect();

    const resolved = await resolveUnreportedCandidates({
      coalFilter,
      staffId,
      search,
      sortBy,
    });

    if (resolved.records.length === 0) {
      return NextResponse.json(
        {
          error:
            "Raporlanmamış yeni kömür dilekçesi bulunmamaktadır. Bir kayıt yalnızca 1 kez raporlanabilir; önceki listeleri iptal ederek kayıtları yeniden raporlanabilir hale getirebilirsiniz.",
          code: "NO_UNREPORTED_RECORDS",
        },
        { status: 409 }
      );
    }

    // Benzersiz parti numarası üret
    const latestBatch: any = await CoalReportBatch.findOne({})
      .sort({ batchNo: -1 })
      .select("batchNo")
      .lean();
    let batchNo = Number(latestBatch?.batchNo || 0) + 1;

    const candidateRecords = resolved.records;
    const candidateIds = candidateRecords.map((r: any) => new mongoose.Types.ObjectId(String(r._id)));

    const eligibleCount = candidateRecords.filter(
      (r: any) => (r.coalData?.perCapitaIncome ?? 0) <= resolved.povertyThreshold
    ).length;
    const overLimitCount = candidateRecords.length - eligibleCount;

    // Geçici parti nesnesi oluşturmadan önce kilit yarışını engelle
    let createdBatch: any = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        createdBatch = await CoalReportBatch.create({
          batchNo,
          format,
          petitionIds: candidateIds,
          recordCount: candidateRecords.length,
          eligibleCount,
          overLimitCount,
          povertyThreshold: resolved.povertyThreshold,
          filterLabel: getCoalFilterLabelTR(resolved.effectiveFilter),
          sortBy,
          status: "active",
          createdBy: (session.user as any).id,
        });
        break;
      } catch (err: any) {
        if (err?.code === 11000 && attempt < 4) {
          const freshMax: any = await CoalReportBatch.findOne({})
            .sort({ batchNo: -1 })
            .select("batchNo")
            .lean();
          batchNo = Number(freshMax?.batchNo || batchNo) + 1;
          continue;
        }
        throw err;
      }
    }

    if (!createdBatch) {
      throw new Error("Rapor parti numarası oluşturulamadı.");
    }

    // Veritabanı düzeyinde tekillik kilidi (aynı dilekçe aynı anda 2 aktif partide yer alamaz)
    const lockedIdStrings = new Set<string>();
    const lockDocs = candidateIds.map((pid) => ({
      petitionId: pid,
      batchId: createdBatch._id,
      batchNo: createdBatch.batchNo,
    }));

    try {
      const inserted = await CoalReportLock.insertMany(lockDocs, { ordered: false });
      for (const item of inserted) {
        lockedIdStrings.add(String(item.petitionId));
      }
    } catch (lockErr: any) {
      // Kısmi çakışma olduysa gerçekten bu partiye yazılan kilitleri çek
      const ownedLocks: any[] = await CoalReportLock.find({
        batchId: createdBatch._id,
      })
        .select("petitionId")
        .lean();
      for (const l of ownedLocks) {
        lockedIdStrings.add(String(l.petitionId));
      }
      if (ownedLocks.length === 0 && lockErr?.code !== 11000) {
        await CoalReportBatch.findByIdAndDelete(createdBatch._id).catch(() => {});
        throw lockErr;
      }
    }

    const finalRecords = candidateRecords.filter((r: any) =>
      lockedIdStrings.has(String(r._id))
    );

    if (finalRecords.length === 0) {
      await CoalReportBatch.findByIdAndDelete(createdBatch._id).catch(() => {});
      return NextResponse.json(
        {
          error:
            "Seçili kayıtlar eşzamanlı başka bir rapor işleminde raporlandı. Raporlanmamış yeni kayıt bulunamadı.",
          code: "NO_UNREPORTED_RECORDS",
        },
        { status: 409 }
      );
    }

    // Eğer kısmi yarış nedeniyle bazı ID'ler dışarıda kaldıysa partiyi kesinleşen listeye eşitle
    if (finalRecords.length !== candidateRecords.length) {
      const finalIds = finalRecords.map((r: any) => new mongoose.Types.ObjectId(String(r._id)));
      const finalEligible = finalRecords.filter(
        (r: any) => (r.coalData?.perCapitaIncome ?? 0) <= resolved.povertyThreshold
      ).length;
      await CoalReportBatch.findByIdAndUpdate(createdBatch._id, {
        $set: {
          petitionIds: finalIds,
          recordCount: finalRecords.length,
          eligibleCount: finalEligible,
          overLimitCount: finalRecords.length - finalEligible,
        },
      });
    }

    await Log.create({
      userId: (session.user as any).id,
      action: "KÖMÜR RAPORU OLUŞTURULDU",
      details: `Rapor #${createdBatch.batchNo} (${format.toUpperCase()}) ile ${finalRecords.length} adet kömür yardımı dilekçesi raporlandı.`,
    });

    return NextResponse.json(
      {
        batch: {
          _id: String(createdBatch._id),
          batchNo: createdBatch.batchNo,
          format,
          recordCount: finalRecords.length,
          eligibleCount: finalRecords.filter(
            (r: any) => (r.coalData?.perCapitaIncome ?? 0) <= resolved.povertyThreshold
          ).length,
          overLimitCount:
            finalRecords.length -
            finalRecords.filter(
              (r: any) => (r.coalData?.perCapitaIncome ?? 0) <= resolved.povertyThreshold
            ).length,
          createdAt: createdBatch.createdAt,
        },
        threshold: resolved.povertyThreshold,
        records: finalRecords,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("CoalReports POST error:", error);
    return NextResponse.json(
      { error: error.message || "Kömür raporu oluşturulamadı" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }
    if (!isSuperAdminSession(session)) {
      return NextResponse.json(
        { error: "Alınan rapor listelerini yalnızca Süper Admin iptal edebilir." },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    if (searchParams.get("all") !== "true") {
      return NextResponse.json(
        { error: "Geçersiz iptal isteği. Tekil iptal için rapor kimliği belirtin." },
        { status: 400 }
      );
    }

    await dbConnect();

    const activeCount = await CoalReportBatch.countDocuments({ status: "active" });
    if (activeCount === 0) {
      return NextResponse.json(
        { error: "İptal edilecek aktif rapor listesi bulunmamaktadır." },
        { status: 404 }
      );
    }

    const now = new Date();
    const userId = (session.user as any).id;

    await Promise.all([
      CoalReportBatch.updateMany(
        { status: "active" },
        {
          $set: {
            status: "cancelled",
            cancelledBy: userId,
            cancelledAt: now,
            cancelReason: "Tüm aktif rapor listeleri Süper Admin tarafından toplu iptal edildi.",
          },
        }
      ),
      CoalReportLock.deleteMany({}),
    ]);

    await Log.create({
      userId,
      action: "TÜM KÖMÜR RAPORLARI İPTAL EDİLDİ",
      details: `${activeCount} adet aktif kömür raporu iptal edildi; tüm kömür dilekçeleri yeniden raporlanabilir duruma getirildi.`,
    });

    return NextResponse.json({
      success: true,
      cancelledCount: activeCount,
    });
  } catch (error: any) {
    console.error("CoalReports DELETE all error:", error);
    return NextResponse.json(
      { error: error.message || "Rapor listeleri iptal edilemedi" },
      { status: 500 }
    );
  }
}
