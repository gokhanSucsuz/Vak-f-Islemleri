import { NextResponse } from "next/server";
import crypto from "crypto";
import mongoose from "mongoose";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import Petition, { ICoalPetitionData } from "@/models/Petition";
import PetitionReview from "@/models/PetitionReview";
import User from "@/models/User";
import SystemSetting from "@/models/SystemSetting";
import Log from "@/models/Log";
import { normalizeTurkish, toTurkishRegexPattern } from "@/lib/turkish";
import { isEncryptionEnabled, decryptJson } from "@/lib/encryption";
import { formatStaffDisplayName } from "@/lib/staffIdentity";
import { getActiveReportedPetitionMap, CoalReportInfo } from "@/lib/coalReporting";
import { gzipSync } from "zlib";

const DEFAULT_POVERTY_THRESHOLD = 7368;

/**
 * Hane numarasını boşluklardan, '#' işaretinden ve tamamen rakamsa baştaki sıfırlardan
 * arındırarak tekil karşılaştırmaya hazır standart forma dönüştürür.
 */
export function normalizeHouseholdNo(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const cleaned = String(raw)
    .replace(/[\r\n\t]+/g, "")
    .replace(/^#+/, "")
    .replace(/\s+/g, "")
    .toLocaleUpperCase("tr-TR")
    .slice(0, 32);
  if (!cleaned) return "";
  if (/^\d+$/.test(cleaned)) {
    return cleaned.replace(/^0+(?=\d)/, "");
  }
  return cleaned;
}

export function computeCoalHouseholdBlindKey(householdNo: string): string | undefined {
  const canonical = normalizeHouseholdNo(householdNo);
  if (!canonical) return undefined;
  const secret =
    (process.env.DATA_ENCRYPTION_KEY || process.env.ENCRYPTION_KEY || "").trim() ||
    "vakif-coal-household-unique-v1";
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`komur:hane:${canonical}`)
    .digest("hex");
  return `hno:v1:${digest}`;
}

function formatShortDateTR(dateInput: any): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = isNaN(d.getTime()) ? new Date() : d;
  return `${String(valid.getDate()).padStart(2, "0")}.${String(valid.getMonth() + 1).padStart(
    2,
    "0"
  )}.${valid.getFullYear()}`;
}

async function attachReviewInfoToPetitions(docs: any[]): Promise<any[]> {
  if (!docs || docs.length === 0) return [];
  const sourceIds = docs
    .filter((d) => d._id && mongoose.Types.ObjectId.isValid(String(d._id)))
    .map((d) => new mongoose.Types.ObjectId(String(d._id)));

  if (sourceIds.length === 0) return docs;

  const reviewDocs: any[] = await PetitionReview.find({
    sourcePetitionId: { $in: sourceIds },
  })
    .populate("transferredBy", "name email role")
    .populate("reviewedBy", "name email role")
    .lean();

  const reviewBySourceId = new Map<string, any>();
  for (const r of reviewDocs) {
    if (r.sourcePetitionId) {
      reviewBySourceId.set(String(r.sourcePetitionId), r);
    }
  }

  return docs.map((doc) => {
    const rev = reviewBySourceId.get(String(doc._id));
    if (!rev) {
      return { ...doc, reviewInfo: null };
    }
    const startMs = new Date(rev.transferredAt || rev.createdAt).setHours(0, 0, 0, 0);
    const endMs =
      rev.status === "reviewed" && rev.reviewedAt
        ? new Date(rev.reviewedAt).setHours(0, 0, 0, 0)
        : new Date().setHours(0, 0, 0, 0);
    const waitingDays = Math.max(0, Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)));

    return {
      ...doc,
      reviewInfo: {
        reviewId: String(rev._id),
        status: rev.status === "reviewed" ? "reviewed" : "pending",
        transferredAt: rev.transferredAt || rev.createdAt,
        transferredByName: formatStaffDisplayName(
          rev.transferredBy?.name,
          rev.transferredBy?.role,
          rev.transferredBy?.email,
          "Personel"
        ),
        reviewedAt: rev.reviewedAt || null,
        reviewedByName: rev.reviewedBy
          ? formatStaffDisplayName(
              rev.reviewedBy?.name,
              rev.reviewedBy?.role,
              rev.reviewedBy?.email,
              "Personel"
            )
          : null,
        reviewNotes: rev.reviewNotes || "",
        waitingDays,
      },
    };
  });
}

export async function findDuplicateCoalHousehold(
  householdNo: string,
  excludePetitionId?: string
): Promise<{
  _id: string;
  householdNo: string;
  createdAt: Date;
  dateStr: string;
  staffName: string;
} | null> {
  const canonical = normalizeHouseholdNo(householdNo);
  if (!canonical) return null;
  const blindKey = computeCoalHouseholdBlindKey(canonical);

  const excludeFilter =
    excludePetitionId && mongoose.Types.ObjectId.isValid(excludePetitionId)
      ? { _id: { $ne: new mongoose.Types.ObjectId(excludePetitionId) } }
      : {};

  if (blindKey) {
    const fastHit: any = await Petition.findOne({
      petitionType: "komur",
      isArchived: { $ne: true },
      coalHouseholdKey: blindKey,
      ...excludeFilter,
    })
      .select("createdAt createdBy")
      .populate("createdBy", "name email")
      .lean();

    if (fastHit) {
      return {
        _id: String(fastHit._id),
        householdNo: canonical,
        createdAt: fastHit.createdAt,
        dateStr: formatShortDateTR(fastHit.createdAt),
        staffName: formatStaffDisplayName(
          fastHit.createdBy?.name,
          undefined,
          fastHit.createdBy?.email,
          ""
        ),
      };
    }
  }

  // Şifreli veya eski kayıtlarda da %100 kesinlik için coalData taraması + eksik indeks tamamlama
  const candidates: any[] = await Petition.find({
    petitionType: "komur",
    isArchived: { $ne: true },
    ...excludeFilter,
  })
    .select("coalData coalHouseholdKey createdAt createdBy")
    .populate("createdBy", "name email")
    .lean();

  for (const doc of candidates) {
    const cd = sanitizeCoalData(doc.coalData);
    if (cd.householdNo && cd.householdNo === canonical) {
      if (blindKey && doc.coalHouseholdKey !== blindKey) {
        void Petition.updateOne({ _id: doc._id }, { $set: { coalHouseholdKey: blindKey } }).catch(
          () => {}
        );
      }
      return {
        _id: String(doc._id),
        householdNo: canonical,
        createdAt: doc.createdAt,
        dateStr: formatShortDateTR(doc.createdAt),
        staffName: formatStaffDisplayName(
          doc.createdBy?.name,
          undefined,
          doc.createdBy?.email,
          ""
        ),
      };
    }
  }

  return null;
}

function normalizePhoneDigitsServer(raw: any): string {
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

function formatPhoneDigitsServer(d: string): string {
  if (!d) return "";
  if (d.length === 11 && d.startsWith("0")) {
    return `${d.slice(0, 1)} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9, 11)}`;
  }
  return d;
}

export function sanitizeCoalData(raw: any): ICoalPetitionData {
  const unwrapped = raw && typeof raw === "object" && raw.__enc ? decryptJson(raw) : raw || {};
  const householdSize = Math.max(
    1,
    parseInt(String(unwrapped.householdSize ?? 1).replace(/\D/g, ""), 10) || 1
  );
  const parseAmount = (v: any): number => {
    if (typeof v === "number" && Number.isFinite(v)) return Math.max(0, Number(v.toFixed(2)));
    if (typeof v === "string") {
      const cleaned = v
        .replace(/[^\d,.-]/g, "")
        .replace(/\.(?=\d{3}(?:[,.]|$))/g, "")
        .replace(",", ".");
      const n = Number(cleaned);
      return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : 0;
    }
    return 0;
  };

  const totalHouseholdIncome = parseAmount(unwrapped.totalHouseholdIncome);
  // Kişi başı muhtaçlık hesabı = Toplam Hane Geliri / Hanedeki Kişi Sayısı (Borç ve kira dahil edilmez)
  const perCapitaIncome = Number((totalHouseholdIncome / householdSize).toFixed(2));
  const housingStatusRaw = String(unwrapped.housingStatus || "").trim();
  const isExplicitNonRenter = /ev\s*sahibi|akraba/i.test(housingStatusRaw);
  const rawRentAmount = isExplicitNonRenter ? 0 : parseAmount(unwrapped.rentAmount);
  const isRenter = isExplicitNonRenter
    ? false
    : Boolean(
        unwrapped.isRenter ||
          rawRentAmount > 0 ||
          /kirac[ıi]|kirada/i.test(housingStatusRaw)
      );
  const rentAmount = isRenter ? rawRentAmount : 0;
  const housingStatus = housingStatusRaw || (isRenter ? "Kiracı" : "Ev Sahibi");

  const debtAmount = parseAmount(unwrapped.debtAmount);
  const debtDescription = String(unwrapped.debtDescription || "")
    .trim()
    .toLocaleUpperCase("tr-TR");
  const hasDebt = Boolean(
    unwrapped.hasDebt || debtAmount > 0 || debtDescription.length > 0
  );

  const householdNotes = String(unwrapped.householdNotes || "")
    .trim()
    .toLocaleUpperCase("tr-TR");

  const extractedFields = Array.isArray(unwrapped.extractedFields)
    ? unwrapped.extractedFields
        .filter((f: any) => f && typeof f.label === "string")
        .map((f: any) => ({
          key: String(f.key || f.label).trim(),
          label: String(f.label).trim(),
          value: String(f.value ?? "").trim(),
        }))
    : [];

  const extraValues: Record<string, string> = {};
  if (unwrapped.extraValues && typeof unwrapped.extraValues === "object") {
    for (const [k, v] of Object.entries(unwrapped.extraValues)) {
      if (v !== undefined && v !== null) {
        extraValues[String(k)] = String(v).trim();
      }
    }
  }

  const householdNo = normalizeHouseholdNo(unwrapped.householdNo);

  return {
    householdNo,
    householdSize,
    totalHouseholdIncome,
    perCapitaIncome,
    isRenter,
    housingStatus,
    rentAmount,
    hasDebt,
    debtAmount,
    debtDescription,
    phone: normalizePhoneDigitsServer(unwrapped.phone),
    address: String(unwrapped.address || "").trim().toLocaleUpperCase("tr-TR"),
    neighborhood: String(unwrapped.neighborhood || "").trim().toLocaleUpperCase("tr-TR"),
    householdNotes,
    extractedFields,
    extraValues,
  };
}

function getDocCoalData(doc: any): ICoalPetitionData {
  return sanitizeCoalData(doc?.coalData);
}

function computePetitionRelevance(
  doc: any,
  normSearch: string,
  normTokens: string[]
): number {
  const tc = normalizeTurkish(String(doc.tcNo || ""));
  const name = normalizeTurkish(String(doc.citizenName || ""));
  const subj = normalizeTurkish(String(doc.subject || ""));
  const cd = doc.coalData ? getDocCoalData(doc) : null;
  const normHouseholdNo = cd?.householdNo ? normalizeTurkish(cd.householdNo) : "";
  const extraText = cd
    ? normalizeTurkish(
        [
          cd.householdNo,
          cd.householdNo ? `#${cd.householdNo}` : "",
          cd.phone,
          cd.phone ? formatPhoneDigitsServer(cd.phone) : "",
          cd.address,
          cd.neighborhood,
          cd.housingStatus,
          cd.debtDescription,
          cd.householdNotes,
          ...(cd.extractedFields || []).map((f) => `${f.label} ${f.value}`),
        ]
          .filter(Boolean)
          .join(" ")
      )
    : "";

  const cleanSearchNoHash = normSearch.replace(/^#+/, "");
  if (normHouseholdNo && normHouseholdNo === cleanSearchNoHash) return 980;
  if (tc && tc === normSearch) return 1000;
  if (name === normSearch) return 900;
  if (name.startsWith(normSearch)) return 850;
  if (name.includes(normSearch)) return 800;
  if (normTokens.length > 1 && normTokens.every((t) => name.includes(t))) return 500;
  if (tc && tc.startsWith(normSearch)) return 300;
  if (subj.includes(normSearch)) return 200;
  if (extraText && extraText.includes(normSearch)) return 150;
  return 50;
}

function sortCoalDocs(docs: any[], sortBy: string, povertyThreshold: number): any[] {
  const arr = [...docs];
  arr.sort((a, b) => {
    const ca = getDocCoalData(a);
    const cb = getDocCoalData(b);

    const aDebt = ca.hasDebt || ca.debtAmount > 0 ? ca.debtAmount : 0;
    const bDebt = cb.hasDebt || cb.debtAmount > 0 ? cb.debtAmount : 0;
    const aRent = ca.isRenter || ca.rentAmount > 0 ? ca.rentAmount : 0;
    const bRent = cb.isRenter || cb.rentAmount > 0 ? cb.rentAmount : 0;

    if (sortBy === "per_capita_asc") {
      if (ca.perCapitaIncome !== cb.perCapitaIncome) {
        return ca.perCapitaIncome - cb.perCapitaIncome;
      }
      // Kişi başı gelir eşit olduğunda (özellikle muhtaçlık sınırı üzerinde çıkanlarda):
      // Borcu yüksek olan muhtaçlık sınırına daha yakın (daha üst sırada) yer alır.
      if (aDebt !== bDebt) return bDebt - aDebt;
      if (ca.hasDebt !== cb.hasDebt) return (cb.hasDebt ? 1 : 0) - (ca.hasDebt ? 1 : 0);
      if (aRent !== bRent) return bRent - aRent;
      if (ca.householdSize !== cb.householdSize) return cb.householdSize - ca.householdSize;
    } else if (sortBy === "per_capita_desc") {
      if (ca.perCapitaIncome !== cb.perCapitaIncome) {
        return cb.perCapitaIncome - ca.perCapitaIncome;
      }
      // Azalan sıralamada (yüksek gelirden muhtaçlık sınırına doğru inerken):
      // Muhtaçlık sınırı üzerinde ve kişi başı geliri eşit olanlarda borcu yüksek olan muhtaçlık sınırına daha yakın tarafta yer alır.
      if (ca.perCapitaIncome > povertyThreshold && aDebt !== bDebt) {
        return aDebt - bDebt;
      }
      if (aDebt !== bDebt) return bDebt - aDebt;
      if (aRent !== bRent) return bRent - aRent;
    } else if (sortBy === "rent_desc") {
      const aRentFlag = ca.isRenter || ca.rentAmount > 0 ? 1 : 0;
      const bRentFlag = cb.isRenter || cb.rentAmount > 0 ? 1 : 0;
      if (aRentFlag !== bRentFlag) return bRentFlag - aRentFlag;
      if (ca.rentAmount !== cb.rentAmount) return cb.rentAmount - ca.rentAmount;
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return ca.perCapitaIncome - cb.perCapitaIncome;
      if (aDebt !== bDebt) return bDebt - aDebt;
    } else if (sortBy === "rent_asc") {
      const aRentFlag = ca.isRenter || ca.rentAmount > 0 ? 1 : 0;
      const bRentFlag = cb.isRenter || cb.rentAmount > 0 ? 1 : 0;
      if (aRentFlag !== bRentFlag) return bRentFlag - aRentFlag;
      if (ca.rentAmount !== cb.rentAmount) return ca.rentAmount - cb.rentAmount;
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return ca.perCapitaIncome - cb.perCapitaIncome;
    } else if (sortBy === "debt_desc") {
      const aDebtFlag = ca.hasDebt || ca.debtAmount > 0 ? 1 : 0;
      const bDebtFlag = cb.hasDebt || cb.debtAmount > 0 ? 1 : 0;
      if (aDebtFlag !== bDebtFlag) return bDebtFlag - aDebtFlag;
      if (ca.debtAmount !== cb.debtAmount) return cb.debtAmount - ca.debtAmount;
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return ca.perCapitaIncome - cb.perCapitaIncome;
    } else if (sortBy === "debt_asc") {
      const aDebtFlag = ca.hasDebt || ca.debtAmount > 0 ? 1 : 0;
      const bDebtFlag = cb.hasDebt || cb.debtAmount > 0 ? 1 : 0;
      if (aDebtFlag !== bDebtFlag) return bDebtFlag - aDebtFlag;
      if (ca.debtAmount !== cb.debtAmount) return ca.debtAmount - cb.debtAmount;
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return ca.perCapitaIncome - cb.perCapitaIncome;
    } else if (sortBy === "income_asc") {
      if (ca.totalHouseholdIncome !== cb.totalHouseholdIncome) {
        return ca.totalHouseholdIncome - cb.totalHouseholdIncome;
      }
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return ca.perCapitaIncome - cb.perCapitaIncome;
      if (aDebt !== bDebt) return bDebt - aDebt;
    } else if (sortBy === "income_desc") {
      if (ca.totalHouseholdIncome !== cb.totalHouseholdIncome) {
        return cb.totalHouseholdIncome - ca.totalHouseholdIncome;
      }
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return cb.perCapitaIncome - ca.perCapitaIncome;
      if (aDebt !== bDebt) return bDebt - aDebt;
    } else if (sortBy === "household_desc") {
      if (ca.householdSize !== cb.householdSize) {
        return cb.householdSize - ca.householdSize;
      }
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return ca.perCapitaIncome - cb.perCapitaIncome;
      if (aDebt !== bDebt) return bDebt - aDebt;
    } else if (sortBy === "household_asc") {
      if (ca.householdSize !== cb.householdSize) {
        return ca.householdSize - cb.householdSize;
      }
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return ca.perCapitaIncome - cb.perCapitaIncome;
      if (aDebt !== bDebt) return bDebt - aDebt;
    } else if (sortBy === "name_asc") {
      return String(a.citizenName || "").localeCompare(String(b.citizenName || ""), "tr");
    } else if (sortBy === "name_desc") {
      return String(b.citizenName || "").localeCompare(String(a.citizenName || ""), "tr");
    } else if (sortBy === "date_asc") {
      return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }

    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
  return arr;
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    await dbConnect();

    const { searchParams } = new URL(req.url);

    // Kömür dilekçesi Hane No canlı tekillik (mükerrer başvuru) kontrolü
    const checkHouseholdRaw = searchParams.get("checkHouseholdNo");
    if (checkHouseholdRaw !== null) {
      const normalized = normalizeHouseholdNo(checkHouseholdRaw);
      if (!normalized) {
        return NextResponse.json({
          valid: false,
          available: false,
          normalized: "",
          duplicate: null,
        });
      }
      const excludeId = (searchParams.get("excludeId") || "").trim();
      const dup = await findDuplicateCoalHousehold(normalized, excludeId || undefined);
      return NextResponse.json({
        valid: true,
        normalized,
        available: !dup,
        duplicate: dup
          ? {
              dateStr: dup.dateStr,
              staffName: dup.staffName,
            }
          : null,
      });
    }

    const search = (searchParams.get("search") || "").trim();
    const type = searchParams.get("type") || "all"; // "all" | "general" | "detayli" | "matbu" | "komur"
    const archiveMode = searchParams.get("archiveMode") === "archived" ? "archived" : "active";
    const archiveYear = (searchParams.get("archiveYear") || "all").trim();
    const coalFilter = searchParams.get("coalFilter") || "all"; // "all" | "eligible" | "over" | "renter" | "debtor"
    const staffId = (searchParams.get("staffId") || "all").trim();
    const sortBy = searchParams.get("sortBy") || (type === "komur" ? "per_capita_asc" : "date_desc");
    const page = Math.max(parseInt(searchParams.get("page") || "1", 10), 1);
    const limit = Math.max(parseInt(searchParams.get("limit") || "50", 10), 1);

    const query: any = {};
    if (type === "detayli" || type === "matbu" || type === "komur") {
      query.petitionType = type;
    } else if (type === "general") {
      query.petitionType = { $in: ["detayli", "matbu"] };
    }
    if (type === "komur") {
      if (archiveMode === "archived") {
        query.isArchived = true;
        if (/^\d{4}$/.test(archiveYear)) {
          query.archiveYear = Number(archiveYear);
        }
      } else {
        query.isArchived = { $ne: true };
      }
    }
    const hasValidStaffFilter = staffId !== "all" && mongoose.Types.ObjectId.isValid(staffId);
    if (hasValidStaffFilter) {
      query.createdBy = new mongoose.Types.ObjectId(staffId);
    } else if (staffId === "unknown") {
      query.createdBy = { $in: [null, undefined] };
    }

    const encryptedMode = isEncryptionEnabled();
    const isCustomCoalSort =
      type === "komur" ||
      coalFilter !== "all" ||
      [
        "per_capita_asc",
        "per_capita_desc",
        "rent_desc",
        "rent_asc",
        "debt_desc",
        "debt_asc",
        "income_asc",
        "income_desc",
        "household_desc",
        "household_asc",
      ].includes(sortBy);

    if (search && !encryptedMode && !isCustomCoalSort) {
      const tokens = search.split(/\s+/).filter(Boolean);
      query.$and = tokens.map((token) => {
        const regex = new RegExp(toTurkishRegexPattern(token), "i");
        return {
          $or: [{ citizenName: regex }, { tcNo: regex }, { subject: regex }],
        };
      });
    }

    let sortOptions: any = { createdAt: -1 };
    if (sortBy === "date_asc") sortOptions = { createdAt: 1 };
    else if (sortBy === "name_asc") sortOptions = { citizenName: 1, createdAt: -1 };
    else if (sortBy === "name_desc") sortOptions = { citizenName: -1, createdAt: -1 };

    const statsPromise = Petition.aggregate([
      { $match: { isArchived: { $ne: true } } },
      { $group: { _id: "$petitionType", count: { $sum: 1 } } },
    ]);
    const archivedYearsPromise = Petition.aggregate([
      { $match: { petitionType: "komur", isArchived: true } },
      {
        $group: {
          _id: { $ifNull: ["$archiveYear", { $year: "$createdAt" }] },
          count: { $sum: 1 },
          latestArchivedAt: { $max: "$archivedAt" },
        },
      },
      { $sort: { _id: -1 } },
    ]);
    const staffAggPromise = Petition.aggregate([
      { $match: { isArchived: { $ne: true } } },
      {
        $group: {
          _id: { userId: "$createdBy", type: "$petitionType" },
          count: { $sum: 1 },
        },
      },
    ]);
    const archivedCoalStaffMatch: any = { petitionType: "komur", isArchived: true };
    if (archiveMode === "archived" && /^\d{4}$/.test(archiveYear)) {
      archivedCoalStaffMatch.archiveYear = Number(archiveYear);
    }
    const archivedCoalStaffAggPromise = Petition.aggregate([
      { $match: archivedCoalStaffMatch },
      {
        $group: {
          _id: "$createdBy",
          count: { $sum: 1 },
        },
      },
    ]);
    const allUsersPromise = User.find({}).select("_id name email role").lean();
    const coalDocsStatsQuery: any = { petitionType: "komur" };
    if (type === "komur" && archiveMode === "archived") {
      coalDocsStatsQuery.isArchived = true;
      if (/^\d{4}$/.test(archiveYear)) {
        coalDocsStatsQuery.archiveYear = Number(archiveYear);
      }
    } else {
      coalDocsStatsQuery.isArchived = { $ne: true };
    }
    if (type === "komur" && hasValidStaffFilter) {
      coalDocsStatsQuery.createdBy = new mongoose.Types.ObjectId(staffId);
    } else if (type === "komur" && staffId === "unknown") {
      coalDocsStatsQuery.createdBy = { $in: [null, undefined] };
    }
    const allCoalDocsPromise = Petition.find(coalDocsStatsQuery)
      .select("coalData")
      .lean();
    const thresholdPromise = SystemSetting.findOne({ key: "povertyThreshold" }).lean();
    const activeReportedPromise = getActiveReportedPetitionMap();

    const buildExtendedStats = (
      typeCounts: any[],
      allCoalDocs: any[],
      staffAgg: any[],
      allUsers: any[],
      povertyThreshold: number,
      reportedMap: Map<string, CoalReportInfo>,
      activeBatchCount: number,
      archivedYearsRaw: any[],
      archivedCoalStaffAgg: any[]
    ) => {
      const detayliCount = typeCounts.find((c: any) => c._id === "detayli")?.count || 0;
      const matbuCount = typeCounts.find((c: any) => c._id === "matbu")?.count || 0;
      const komurCount = typeCounts.find((c: any) => c._id === "komur")?.count || 0;
      const totalCount = detayliCount + matbuCount + komurCount;
      const archiveYears = (archivedYearsRaw || [])
        .map((row: any) => ({
          year: Number(row._id),
          count: Number(row.count || 0),
          latestArchivedAt: row.latestArchivedAt
            ? new Date(row.latestArchivedAt).toISOString()
            : null,
        }))
        .filter((y: any) => Number.isFinite(y.year) && y.year > 1900 && y.count > 0);
      const archivedKomurCount = archiveYears.reduce(
        (sum: number, y: any) => sum + y.count,
        0
      );

      let eligibleCount = 0;
      let overLimitCount = 0;
      let renterCount = 0;
      let debtorCount = 0;
      let reportedCount = 0;
      let unreportedCount = 0;
      let totalPerCapitaSum = 0;
      let totalIncomeSum = 0;
      let totalDebtSum = 0;
      let totalHouseholdMembers = 0;

      for (const cDoc of allCoalDocs) {
        const cd = getDocCoalData(cDoc);
        if (cd.perCapitaIncome <= povertyThreshold) eligibleCount++;
        else overLimitCount++;
        if (cd.isRenter || cd.rentAmount > 0) renterCount++;
        if (cd.hasDebt || cd.debtAmount > 0) debtorCount++;
        if (reportedMap.has(String(cDoc._id))) reportedCount++;
        else unreportedCount++;
        totalPerCapitaSum += cd.perCapitaIncome;
        totalIncomeSum += cd.totalHouseholdIncome;
        totalDebtSum += cd.debtAmount;
        totalHouseholdMembers += cd.householdSize;
      }

      const userById = new Map<string, any>();
      for (const u of allUsers) {
        userById.set(String(u._id), u);
      }

      const staffMap = new Map<
        string,
        {
          userId: string;
          name: string;
          email: string;
          role?: string;
          detayli: number;
          matbu: number;
          komur: number;
          archivedKomur: number;
          total: number;
        }
      >();

      // Sistemdeki tüm kayıtlı personelleri başlangıçta ekle (henüz dilekçe almamış olanlar da filtrede görünsün)
      for (const u of allUsers) {
        const uid = String(u._id);
        staffMap.set(uid, {
          userId: uid,
          name: u.name || "Personel",
          email: u.email || "",
          role: u.role,
          detayli: 0,
          matbu: 0,
          komur: 0,
          archivedKomur: 0,
          total: 0,
        });
      }

      for (const row of staffAgg) {
        const key = String(row._id?.userId || "unknown");
        const u = userById.get(key);
        const existing = staffMap.get(key) || {
          userId: key,
          name: u?.name || "Sistem Kullanıcısı",
          email: u?.email || "",
          role: u?.role,
          detayli: 0,
          matbu: 0,
          komur: 0,
          archivedKomur: 0,
          total: 0,
        };
        const pType = row._id?.type;
        const cnt = Number(row.count || 0);
        if (pType === "detayli") existing.detayli += cnt;
        else if (pType === "matbu") existing.matbu += cnt;
        else if (pType === "komur") existing.komur += cnt;
        existing.total += cnt;
        staffMap.set(key, existing);
      }

      for (const row of archivedCoalStaffAgg || []) {
        const key = String(row._id || "unknown");
        const u = userById.get(key);
        const existing = staffMap.get(key) || {
          userId: key,
          name: u?.name || "Sistem Kullanıcısı",
          email: u?.email || "",
          role: u?.role,
          detayli: 0,
          matbu: 0,
          komur: 0,
          archivedKomur: 0,
          total: 0,
        };
        existing.archivedKomur += Number(row.count || 0);
        staffMap.set(key, existing);
      }

      const staffBreakdown = Array.from(staffMap.values()).sort(
        (a, b) => b.total - a.total || b.komur - a.komur || a.name.localeCompare(b.name, "tr")
      );

      return {
        totalCount,
        detayliCount,
        matbuCount,
        komurCount,
        archivedKomurCount,
        archiveYears,
        coalStats: {
          filteredKomurCount: allCoalDocs.length,
          eligibleCount,
          overLimitCount,
          renterCount,
          debtorCount,
          reportedCount,
          unreportedCount,
          activeBatchCount,
          avgPerCapitaIncome:
            allCoalDocs.length > 0 ? Number((totalPerCapitaSum / allCoalDocs.length).toFixed(2)) : 0,
          totalIncomeSum: Number(totalIncomeSum.toFixed(2)),
          totalDebtSum: Number(totalDebtSum.toFixed(2)),
          totalHouseholdMembers,
        },
        staffBreakdown,
      };
    };

    if (search || isCustomCoalSort) {
      const [
        rawMatched,
        typeCounts,
        thresholdDoc,
        allCoalDocs,
        staffAgg,
        allUsers,
        activeReportedState,
        archivedYearsRaw,
        archivedCoalStaffAgg,
      ] = await Promise.all([
        Petition.find(query)
          .select("-contentCompressed")
          .populate("createdBy", "name email title")
          .populate("updatedBy", "name email")
          .populate("archivedBy", "name email")
          .sort(sortOptions)
          .lean(),
        statsPromise,
        thresholdPromise,
        allCoalDocsPromise,
        staffAggPromise,
        allUsersPromise,
        activeReportedPromise,
        archivedYearsPromise,
        archivedCoalStaffAggPromise,
      ]);

      const { map: reportedMap, activeBatchCount } = activeReportedState;
      const rawT = Number((thresholdDoc as any)?.value);
      const povertyThreshold =
        Number.isFinite(rawT) && rawT >= 0 ? rawT : DEFAULT_POVERTY_THRESHOLD;

      const normalizedDocs = rawMatched.map((doc: any) => ({
        ...doc,
        coalData: doc.petitionType === "komur" || doc.coalData ? getDocCoalData(doc) : null,
        coalReportInfo:
          doc.petitionType === "komur" ? reportedMap.get(String(doc._id)) || null : null,
      }));

      let filteredDocs = normalizedDocs;
      if (type === "komur" && coalFilter !== "all") {
        filteredDocs = filteredDocs.filter((doc: any) => {
          const cd = doc.coalData || getDocCoalData(doc);
          if (coalFilter === "eligible") return cd.perCapitaIncome <= povertyThreshold;
          if (coalFilter === "over") return cd.perCapitaIncome > povertyThreshold;
          if (coalFilter === "renter") return Boolean(cd.isRenter || cd.rentAmount > 0);
          if (coalFilter === "debtor") return Boolean(cd.hasDebt || cd.debtAmount > 0);
          if (coalFilter === "unreported") return !doc.coalReportInfo;
          if (coalFilter === "reported") return Boolean(doc.coalReportInfo);
          return true;
        });
      }

      if (search) {
        const normSearch = normalizeTurkish(search.replace(/\s+/g, " "));
        const normTokens = normSearch.split(/\s+/).filter(Boolean);

        filteredDocs = filteredDocs.filter((doc: any) => {
          const cd = doc.coalData;
          const extraStr = cd
            ? [
                cd.householdNo,
                cd.householdNo ? `#${cd.householdNo}` : "",
                cd.phone,
                cd.phone ? formatPhoneDigitsServer(cd.phone) : "",
                cd.address,
                cd.neighborhood,
                cd.housingStatus,
                cd.debtDescription,
                cd.householdNotes,
                ...(cd.extractedFields || []).map((f: any) => `${f.label} ${f.value}`),
              ]
                .filter(Boolean)
                .join(" ")
            : "";
          const haystack = normalizeTurkish(
            [doc.citizenName, doc.tcNo, doc.subject, extraStr].filter(Boolean).join(" ")
          );
          return normTokens.every((t) => haystack.includes(t));
        });
      }

      let ranked: any[];
      if (isCustomCoalSort) {
        ranked = sortCoalDocs(filteredDocs, sortBy, povertyThreshold);
      } else if (search) {
        const normSearch = normalizeTurkish(search.replace(/\s+/g, " "));
        const normTokens = normSearch.split(/\s+/).filter(Boolean);
        const scored = filteredDocs.map((doc: any) => ({
          doc,
          score: computePetitionRelevance(doc, normSearch, normTokens),
        }));
        scored.sort((a, b) => b.score - a.score);
        ranked = scored.map((s) => s.doc);
      } else {
        ranked = sortCoalDocs(filteredDocs, sortBy, povertyThreshold);
      }

      const totalMatched = ranked.length;
      const skip = (page - 1) * limit;
      const petitions = await attachReviewInfoToPetitions(ranked.slice(skip, skip + limit));

      return NextResponse.json({
        petitions,
        povertyThreshold,
        pagination: {
          page,
          limit,
          totalRecords: totalMatched,
          totalPages: Math.ceil(totalMatched / limit) || 1,
        },
        stats: buildExtendedStats(
          typeCounts,
          allCoalDocs,
          staffAgg,
          allUsers,
          povertyThreshold,
          reportedMap,
          activeBatchCount,
          archivedYearsRaw,
          archivedCoalStaffAgg
        ),
      });
    }

    const skip = (page - 1) * limit;
    const [
      pagePetitions,
      matchedCount,
      typeCounts,
      thresholdDoc,
      allCoalDocs,
      staffAgg,
      allUsers,
      activeReportedState,
      archivedYearsRaw,
      archivedCoalStaffAgg,
    ] = await Promise.all([
      Petition.find(query)
        .select("-contentCompressed")
        .populate("createdBy", "name email title")
        .populate("updatedBy", "name email")
        .populate("archivedBy", "name email")
        .sort(sortOptions)
        .skip(skip)
        .limit(limit)
        .lean(),
      Petition.countDocuments(query),
      statsPromise,
      thresholdPromise,
      allCoalDocsPromise,
      staffAggPromise,
      allUsersPromise,
      activeReportedPromise,
      archivedYearsPromise,
      archivedCoalStaffAggPromise,
    ]);

    const { map: reportedMap, activeBatchCount } = activeReportedState;
    const rawT = Number((thresholdDoc as any)?.value);
    const povertyThreshold =
      Number.isFinite(rawT) && rawT >= 0 ? rawT : DEFAULT_POVERTY_THRESHOLD;

    const mappedPetitions = pagePetitions.map((doc: any) => ({
      ...doc,
      coalData: doc.petitionType === "komur" || doc.coalData ? getDocCoalData(doc) : null,
      coalReportInfo:
        doc.petitionType === "komur" ? reportedMap.get(String(doc._id)) || null : null,
    }));
    const petitions = await attachReviewInfoToPetitions(mappedPetitions);

    return NextResponse.json({
      petitions,
      povertyThreshold,
      pagination: {
        page,
        limit,
        totalRecords: matchedCount,
        totalPages: Math.ceil(matchedCount / limit) || 1,
      },
      stats: buildExtendedStats(
        typeCounts,
        allCoalDocs,
        staffAgg,
        allUsers,
        povertyThreshold,
        reportedMap,
        activeBatchCount,
        archivedYearsRaw,
        archivedCoalStaffAgg
      ),
    });
  } catch (error: any) {
    console.error("Petitions GET error:", error);
    return NextResponse.json(
      { error: error.message || "Dilekçeler alınamadı" },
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

    const body = await req.json();
    const petitionType =
      body.petitionType === "matbu"
        ? "matbu"
        : body.petitionType === "komur"
          ? "komur"
          : "detayli";
    const citizenName = String(body.citizenName || "")
      .trim()
      .toLocaleUpperCase("tr-TR");
    const tcNo = String(body.tcNo || "").replace(/\D/g, "").slice(0, 11);
    const subject = String(body.subject || "")
      .trim()
      .toLocaleUpperCase("tr-TR");
    const htmlContent = String(body.htmlContent || "").trim();
    const coalData =
      petitionType === "komur" || body.coalData
        ? sanitizeCoalData(body.coalData)
        : null;

    if (!citizenName || !tcNo) {
      return NextResponse.json(
        { error: "Dilekçe sahibinin Adı Soyadı ve T.C. Kimlik No alanları zorunludur." },
        { status: 400 }
      );
    }

    if (!htmlContent) {
      return NextResponse.json(
        { error: "Dilekçe içeriği boş olamaz." },
        { status: 400 }
      );
    }

    if (petitionType === "komur") {
      if (!coalData?.householdNo) {
        return NextResponse.json(
          {
            error:
              "Kömür yardımı dilekçesinde Hane No girişi zorunludur! Lütfen geçerli bir Hane No girin.",
            code: "MISSING_HOUSEHOLD_NO",
          },
          { status: 400 }
        );
      }
      if (!coalData?.phone || coalData.phone.replace(/\D/g, "").length < 10) {
        return NextResponse.json(
          {
            error:
              "Kömür yardımı dilekçesinde geçerli bir Telefon Numarası (D1) girişi zorunludur!",
            code: "MISSING_PHONE",
          },
          { status: 400 }
        );
      }
      if (!coalData?.neighborhood?.trim() || !coalData?.address?.trim()) {
        return NextResponse.json(
          {
            error:
              "Kömür yardımı dilekçesinde Mahalle / Köy (A4) ve Açık Adres (B4:C4) alanlarının girişi zorunludur!",
            code: "MISSING_ADDRESS",
          },
          { status: 400 }
        );
      }
    }

    if (petitionType === "matbu") {
      if (!coalData?.address?.trim()) {
        return NextResponse.json(
          {
            error: "Matbu dilekçede Adres alanının girişi zorunludur!",
            code: "MISSING_ADDRESS",
          },
          { status: 400 }
        );
      }
      if (!coalData?.phone || coalData.phone.replace(/\D/g, "").length < 10) {
        return NextResponse.json(
          {
            error: "Matbu dilekçede geçerli bir Telefon Numarası girişi zorunludur!",
            code: "MISSING_PHONE",
          },
          { status: 400 }
        );
      }
    }

    await dbConnect();

    let coalHouseholdKey: string | undefined = undefined;
    if (petitionType === "komur" && coalData?.householdNo) {
      const dup = await findDuplicateCoalHousehold(coalData.householdNo);
      if (dup) {
        return NextResponse.json(
          {
            error: `Bu Hane No (#${coalData.householdNo}) ile sistemde zaten kayıtlı bir kömür yardımı dilekçesi bulunmaktadır (${dup.dateStr}${dup.staffName ? ` • Personel: ${dup.staffName}` : ""}). Aynı Hane No tekrar kaydedilemez!`,
            code: "DUPLICATE_HOUSEHOLD_NO",
          },
          { status: 409 }
        );
      }
      coalHouseholdKey = computeCoalHouseholdBlindKey(coalData.householdNo);
    }

    const rawBuffer = Buffer.from(htmlContent, "utf8");
    const contentCompressed = gzipSync(rawBuffer);

    let created: any;
    try {
      created = await Petition.create({
        petitionType,
        citizenName,
        tcNo,
        subject,
        ...(coalHouseholdKey ? { coalHouseholdKey } : {}),
        coalData,
        contentCompressed,
        originalSize: rawBuffer.length,
        createdBy: (session.user as any).id,
      });
    } catch (createErr: any) {
      if (createErr?.code === 11000) {
        return NextResponse.json(
          {
            error: `Bu Hane No (#${coalData?.householdNo || ""}) sistemde zaten kayıtlıdır. Aynı Hane No ile mükerrer kömür yardımı dilekçesi kaydedilemez!`,
            code: "DUPLICATE_HOUSEHOLD_NO",
          },
          { status: 409 }
        );
      }
      throw createErr;
    }

    await Log.create({
      userId: (session.user as any).id,
      action: "DİLEKÇE OLUŞTURULDU",
      details: `${citizenName} (${tcNo}) için ${
        petitionType === "matbu"
          ? "Matbu"
          : petitionType === "komur"
            ? "Kömür Yardımı"
            : "Detaylı"
      } dilekçe kaydedildi.`,
    });

    const populated: any = await Petition.findById(created._id)
      .select("-contentCompressed")
      .populate("createdBy", "name email title")
      .lean();

    return NextResponse.json(
      {
        petition: {
          ...populated,
          coalData:
            populated?.petitionType === "komur" || populated?.coalData
              ? getDocCoalData(populated)
              : null,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("Petition POST error:", error);
    return NextResponse.json(
      { error: error.message || "Dilekçe kaydedilemedi" },
      { status: 500 }
    );
  }
}
