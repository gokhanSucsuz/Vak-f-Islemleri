import mongoose from "mongoose";
import { CoalReportBatch, CoalReportLock } from "@/models/CoalReportBatch";
import { ICoalPetitionData } from "@/models/Petition";
import { formatStaffDisplayName } from "@/lib/staffIdentity";
import { decryptJson } from "@/lib/encryption";
import { normalizeTurkish } from "@/lib/turkish";

export const DEFAULT_POVERTY_THRESHOLD = 7368;

export interface CoalReportInfo {
  batchId: string;
  batchNo: number;
  format: "excel" | "pdf";
  reportedAt: string;
  reportedByName: string;
}

export function normalizeHouseholdNoShared(raw: unknown): string {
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

export function normalizePhoneDigitsShared(raw: any): string {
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

export function formatPhoneDigitsShared(d: string): string {
  if (!d) return "";
  if (d.length === 11 && d.startsWith("0")) {
    return `${d.slice(0, 1)} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9, 11)}`;
  }
  return d;
}

export function sanitizeCoalDataShared(raw: any): ICoalPetitionData {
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
  const hasDebt = Boolean(unwrapped.hasDebt || debtAmount > 0 || debtDescription.length > 0);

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

  const householdNo = normalizeHouseholdNoShared(unwrapped.householdNo);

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
    phone: normalizePhoneDigitsShared(unwrapped.phone),
    address: String(unwrapped.address || "").trim().toLocaleUpperCase("tr-TR"),
    neighborhood: String(unwrapped.neighborhood || "").trim().toLocaleUpperCase("tr-TR"),
    householdNotes,
    extractedFields,
    extraValues,
  };
}

export function sortCoalDocsShared(docs: any[], sortBy: string, povertyThreshold: number): any[] {
  const arr = [...docs];
  arr.sort((a, b) => {
    const ca = sanitizeCoalDataShared(a?.coalData);
    const cb = sanitizeCoalDataShared(b?.coalData);

    const aDebt = ca.hasDebt || ca.debtAmount > 0 ? ca.debtAmount : 0;
    const bDebt = cb.hasDebt || cb.debtAmount > 0 ? cb.debtAmount : 0;
    const aRent = ca.isRenter || ca.rentAmount > 0 ? ca.rentAmount : 0;
    const bRent = cb.isRenter || cb.rentAmount > 0 ? cb.rentAmount : 0;

    if (sortBy === "per_capita_asc") {
      if (ca.perCapitaIncome !== cb.perCapitaIncome) {
        return ca.perCapitaIncome - cb.perCapitaIncome;
      }
      if (aDebt !== bDebt) return bDebt - aDebt;
      if (ca.hasDebt !== cb.hasDebt) return (cb.hasDebt ? 1 : 0) - (ca.hasDebt ? 1 : 0);
      if (aRent !== bRent) return bRent - aRent;
      if (ca.householdSize !== cb.householdSize) return cb.householdSize - ca.householdSize;
    } else if (sortBy === "per_capita_desc") {
      if (ca.perCapitaIncome !== cb.perCapitaIncome) {
        return cb.perCapitaIncome - ca.perCapitaIncome;
      }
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
      if (ca.perCapitaIncome !== cb.perCapitaIncome) return cb.perCapitaIncome - cb.perCapitaIncome;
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

export function matchesCoalSearch(doc: any, search: string): boolean {
  const cleanSearch = search.trim();
  if (!cleanSearch) return true;
  const normSearch = normalizeTurkish(cleanSearch.replace(/\s+/g, " "));
  const normTokens = normSearch.split(/\s+/).filter(Boolean);
  if (normTokens.length === 0) return true;

  const cd = doc.coalData ? sanitizeCoalDataShared(doc.coalData) : null;
  const extraStr = cd
    ? [
        cd.householdNo,
        cd.householdNo ? `#${cd.householdNo}` : "",
        cd.phone,
        cd.phone ? formatPhoneDigitsShared(cd.phone) : "",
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
}

/**
 * Aktif (iptal edilmemiş) kömür rapor partilerinden tüm raporlanmış dilekçe eşleşmelerini döndürür.
 * Herhangi bir tutarsızlık durumunda kilit tablosunu aktif partilerle senkronize eder.
 */
export async function getActiveReportedPetitionMap(): Promise<{
  map: Map<string, CoalReportInfo>;
  activeBatchCount: number;
}> {
  const activeBatches: any[] = await CoalReportBatch.find({ status: "active" })
    .select("_id batchNo format petitionIds createdAt createdBy")
    .populate("createdBy", "name email role")
    .sort({ batchNo: 1, createdAt: 1 })
    .lean();

  const map = new Map<string, CoalReportInfo>();
  for (const batch of activeBatches) {
    const info: CoalReportInfo = {
      batchId: String(batch._id),
      batchNo: Number(batch.batchNo || 1),
      format: batch.format === "pdf" ? "pdf" : "excel",
      reportedAt: new Date(batch.createdAt).toISOString(),
      reportedByName: formatStaffDisplayName(
        batch.createdBy?.name,
        batch.createdBy?.role,
        batch.createdBy?.email,
        "Gökhan SUÇSUZ"
      ),
    };
    const pids = Array.isArray(batch.petitionIds) ? batch.petitionIds : [];
    for (const pid of pids) {
      const pidStr = String(pid);
      if (!map.has(pidStr)) {
        map.set(pidStr, info);
      }
    }
  }

  const activeBatchObjectIds = activeBatches.map((b) => b._id);
  if (activeBatchObjectIds.length === 0) {
    await CoalReportLock.deleteMany({}).catch(() => {});
  } else {
    await CoalReportLock.deleteMany({ batchId: { $nin: activeBatchObjectIds } }).catch(() => {});
  }

  return {
    map,
    activeBatchCount: activeBatches.length,
  };
}

/**
 * Bir kömür dilekçesi silindiğinde kilit kaydını temizler.
 */
export async function releaseCoalReportLockForPetition(petitionId: string): Promise<void> {
  if (!petitionId || !mongoose.Types.ObjectId.isValid(petitionId)) return;
  const oid = new mongoose.Types.ObjectId(petitionId);
  await CoalReportLock.deleteMany({ petitionId: oid }).catch(() => {});
}

export function getCoalFilterLabelTR(coalFilter: string): string {
  switch (coalFilter) {
    case "eligible":
      return "Sınır Altında (Uygun)";
    case "over":
      return "Sınır Üstünde (Borç Öncelikli)";
    case "renter":
      return "Kiracılar";
    case "debtor":
      return "Borçlular";
    case "unreported":
    case "reported":
    case "all":
    default:
      return "Tüm Raporlanmamış Kayıtlar";
  }
}
