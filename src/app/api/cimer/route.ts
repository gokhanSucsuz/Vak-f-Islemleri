import { NextResponse } from "next/server";
import crypto from "crypto";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import CimerApplication from "@/models/CimerApplication";
import Log from "@/models/Log";
import { decryptJson } from "@/lib/encryption";
import { normalizeTurkish } from "@/lib/turkish";

export type CimerSlaLevel = "green" | "amber" | "red" | "completed";

export function normalizeCimerAppNo(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^#+/, "")
    .trim()
    .toLocaleUpperCase("tr-TR")
    .slice(0, 64);
}

export function parseApplicationNumbers(
  rawNumbers: unknown,
  rawPrimary?: unknown
): string[] {
  const candidates: string[] = [];
  const pushFromValue = (val: unknown) => {
    if (val === null || val === undefined) return;
    if (Array.isArray(val)) {
      for (const item of val) pushFromValue(item);
      return;
    }
    const str = String(val).trim();
    if (!str) return;
    const parts = str.split(/[\r\n,;|]+|\s+/);
    for (const part of parts) {
      const cleaned = normalizeCimerAppNo(part);
      if (cleaned) candidates.push(cleaned);
    }
  };

  pushFromValue(rawNumbers);
  pushFromValue(rawPrimary);

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const num of candidates) {
    const key = num.replace(/\s+/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(num);
    if (unique.length >= 30) break;
  }
  return unique;
}

export function resolveDocApplicationNumbers(doc: any): string[] {
  if (!doc) return [];
  const rawArr =
    doc.applicationNumbers &&
    typeof doc.applicationNumbers === "object" &&
    (doc.applicationNumbers as any).__enc
      ? decryptJson(doc.applicationNumbers)
      : doc.applicationNumbers;
  if (Array.isArray(rawArr) && rawArr.length > 0) {
    const parsed = parseApplicationNumbers(rawArr);
    if (parsed.length > 0) return parsed;
  }
  return parseApplicationNumbers(doc.applicationNo);
}

export function computeCimerAppNoBlindKey(appNo: string): string | undefined {
  const canonical = normalizeCimerAppNo(appNo).replace(/\s+/g, "");
  if (!canonical) return undefined;
  const secret =
    (process.env.DATA_ENCRYPTION_KEY || process.env.ENCRYPTION_KEY || "").trim() ||
    "vakif-cimer-appno-unique-v1";
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`cimer:appno:${canonical}`)
    .digest("hex");
  return `cimer:v1:${digest}`;
}

export function normalizePhoneDigits(raw: unknown): string {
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

export function parseValidDate(raw: unknown, fallback?: Date): Date {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw;
  if (typeof raw === "string" && raw.trim()) {
    const d = new Date(raw.trim());
    if (!Number.isNaN(d.getTime())) return d;
  }
  return fallback || new Date();
}

export function computeCimerSla(doc: {
  status?: string;
  applicationDate?: Date | string;
  createdAt?: Date | string;
  completedAt?: Date | string | null;
}): {
  elapsedDays: number;
  slaLevel: CimerSlaLevel;
  waitingLabel: string;
} {
  const startRaw = doc.applicationDate || doc.createdAt || new Date();
  const startDate = new Date(startRaw);
  const startMidnight = Number.isNaN(startDate.getTime())
    ? new Date().setHours(0, 0, 0, 0)
    : new Date(startDate).setHours(0, 0, 0, 0);

  const isCompleted = doc.status === "completed";
  const endRaw = isCompleted && doc.completedAt ? doc.completedAt : new Date();
  const endDate = new Date(endRaw);
  const endMidnight = Number.isNaN(endDate.getTime())
    ? new Date().setHours(0, 0, 0, 0)
    : new Date(endDate).setHours(0, 0, 0, 0);

  const elapsedDays = Math.max(
    0,
    Math.round((endMidnight - startMidnight) / (24 * 60 * 60 * 1000))
  );

  if (isCompleted) {
    return {
      elapsedDays,
      slaLevel: "completed",
      waitingLabel:
        elapsedDays === 0 ? "Aynı gün sonuçlandı" : `${elapsedDays} günde sonuçlandı`,
    };
  }

  let slaLevel: CimerSlaLevel = "green";
  if (elapsedDays > 20) slaLevel = "red";
  else if (elapsedDays > 10) slaLevel = "amber";

  return {
    elapsedDays,
    slaLevel,
    waitingLabel: elapsedDays === 0 ? "Bugün (0 Gün)" : `${elapsedDays} Gün`,
  };
}

export function maskNameToInitials(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const parts = String(raw)
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (parts.length === 0) return "";
  return parts
    .map((p) => {
      const first = p.charAt(0).toLocaleUpperCase("tr-TR");
      return first ? `${first}.` : "";
    })
    .filter(Boolean)
    .join(" ");
}

export function maskTcPartial(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length < 5) return "*".repeat(digits.length);
  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 4)}${digits.slice(-2)}`;
}

export function enrichCimerDoc(
  doc: any,
  viewer?: { userId?: string; role?: string }
) {
  const sla = computeCimerSla(doc);
  const applicationNumbers = resolveDocApplicationNumbers(doc);
  const hasConfidentialityOrder = Boolean(doc.hasConfidentialityOrder);
  const maskedApplicantName = maskNameToInitials(doc.applicantName);
  const maskedTcNo = maskTcPartial(doc.tcNo);

  const isAdmin =
    viewer?.role === "superadmin" || viewer?.role === "manager";
  const ownerId = String(doc.createdBy?._id || doc.createdBy || "");
  const isOwner = Boolean(viewer?.userId && ownerId && viewer.userId === ownerId);
  const canRevealConfidential =
    !hasConfidentialityOrder || !viewer || isAdmin || isOwner;

  return {
    ...doc,
    _id: String(doc._id),
    applicationNo: applicationNumbers[0] || doc.applicationNo || "",
    applicationNumbers,
    applicationCount: applicationNumbers.length,
    hasConfidentialityOrder,
    maskedApplicantName,
    maskedTcNo,
    canRevealConfidential,
    applicantName:
      hasConfidentialityOrder && !canRevealConfidential
        ? maskedApplicantName
        : doc.applicantName,
    tcNo:
      hasConfidentialityOrder && !canRevealConfidential
        ? maskedTcNo
        : doc.tcNo,
    phone:
      hasConfidentialityOrder && !canRevealConfidential
        ? ""
        : doc.phone,
    address:
      hasConfidentialityOrder && !canRevealConfidential
        ? ""
        : doc.address,
    elapsedDays: sla.elapsedDays,
    slaLevel: sla.slaLevel,
    waitingLabel: sla.waitingLabel,
  };
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    await dbConnect();

    const { searchParams } = new URL(req.url);
    const viewer = {
      userId: String((session.user as any).id || ""),
      role: String((session.user as any).role || ""),
    };
    const tab = (searchParams.get("tab") || "in_review").trim(); // in_review | completed | all
    const slaFilter = (searchParams.get("slaFilter") || "all").trim(); // all | green | amber | red
    const firstResponseFilter = (searchParams.get("firstResponseFilter") || "all").trim(); // all | entered | missing
    const confidentialOnly = searchParams.get("confidentialOnly") === "1";
    const search = (searchParams.get("search") || "").trim();
    const searchField = (searchParams.get("searchField") || "all").trim(); // all | applicationNo | tcNo | applicantName
    const dateFrom = (searchParams.get("dateFrom") || "").trim();
    const dateTo = (searchParams.get("dateTo") || "").trim();
    const sortBy = (searchParams.get("sortBy") || "oldest_first").trim();
    const page = Math.max(parseInt(searchParams.get("page") || "1", 10) || 1, 1);
    const limit = Math.min(
      500,
      Math.max(parseInt(searchParams.get("limit") || "50", 10) || 50, 1)
    );

    const rawDocs: any[] = await CimerApplication.find({})
      .populate("createdBy", "name email role")
      .populate("updatedBy", "name email role")
      .populate("firstResponseBy", "name email role")
      .populate("completedBy", "name email role")
      .lean();

    // İlişkilendirme ham (maskesiz) T.C. ve ad soyad üzerinden yapılır
    const rawEnrichedBase = rawDocs.map((doc) => ({
      raw: doc,
      item: enrichCimerDoc(doc, viewer),
    }));

    // Aynı vatandaşın birden fazla aktif başvuru kaydı varsa ilişkilendir
    const activeByTc = new Map<string, any[]>();
    const activeByName = new Map<string, any[]>();
    for (const entry of rawEnrichedBase) {
      if (entry.item.status !== "in_review") continue;
      const tcDigits = String(entry.raw.tcNo || "").replace(/\D/g, "");
      if (tcDigits.length === 11) {
        const list = activeByTc.get(tcDigits) || [];
        list.push(entry.item);
        activeByTc.set(tcDigits, list);
      } else {
        const normName = normalizeTurkish(
          String(entry.raw.applicantName || "").replace(/\s+/g, " ").trim()
        );
        if (normName) {
          const list = activeByName.get(normName) || [];
          list.push(entry.item);
          activeByName.set(normName, list);
        }
      }
    }

    const enrichedAll = rawEnrichedBase.map(({ raw, item }) => {
      const tcDigits = String(raw.tcNo || "").replace(/\D/g, "");
      let peers: any[] = [];
      if (tcDigits.length === 11) {
        peers = activeByTc.get(tcDigits) || [];
      } else {
        const normName = normalizeTurkish(
          String(raw.applicantName || "").replace(/\s+/g, " ").trim()
        );
        if (normName) peers = activeByName.get(normName) || [];
      }
      const relatedActiveApplications = peers
        .filter((p) => p._id !== item._id)
        .map((p) => ({
          _id: p._id,
          applicationNo: p.applicationNo,
          applicationNumbers: p.applicationNumbers,
          applicationDate: p.applicationDate || p.createdAt,
          elapsedDays: p.elapsedDays,
          slaLevel: p.slaLevel,
        }));
      const relatedAppNoCount = relatedActiveApplications.reduce(
        (sum, r) => sum + (Array.isArray(r.applicationNumbers) ? r.applicationNumbers.length : 1),
        0
      );
      const hasMultipleApplications =
        item.applicationNumbers.length > 1 || relatedActiveApplications.length > 0;
      return {
        ...item,
        relatedActiveApplications,
        hasMultipleApplications,
        totalActiveAppNoCount:
          (item.status === "in_review" ? item.applicationNumbers.length : 0) + relatedAppNoCount,
      };
    });

    // KPI & İstatistikler (tüm kayıtlar üzerinden)
    let inReviewCount = 0;
    let completedCount = 0;
    let greenCount = 0;
    let amberCount = 0;
    let redCount = 0;
    let firstResponseEnteredCount = 0;
    let firstResponseMissingCount = 0;
    let confidentialCount = 0;
    let inReviewDaysSum = 0;
    let maxInReviewDays = 0;
    let completedDaysSum = 0;

    for (const item of enrichedAll) {
      if (item.hasConfidentialityOrder) confidentialCount++;
      if (item.status === "completed") {
        completedCount++;
        completedDaysSum += item.elapsedDays;
      } else {
        inReviewCount++;
        inReviewDaysSum += item.elapsedDays;
        if (item.elapsedDays > maxInReviewDays) maxInReviewDays = item.elapsedDays;
        if (item.slaLevel === "green") greenCount++;
        else if (item.slaLevel === "amber") amberCount++;
        else if (item.slaLevel === "red") redCount++;

        if (item.firstResponseEntered) firstResponseEnteredCount++;
        else firstResponseMissingCount++;
      }
    }

    const totalCount = enrichedAll.length;
    const stats = {
      totalCount,
      inReviewCount,
      completedCount,
      greenCount,
      amberCount,
      redCount,
      firstResponseEnteredCount,
      firstResponseMissingCount,
      confidentialCount,
      avgInReviewDays:
        inReviewCount > 0 ? Number((inReviewDaysSum / inReviewCount).toFixed(1)) : 0,
      maxInReviewDays,
      avgCompletionDays:
        completedCount > 0 ? Number((completedDaysSum / completedCount).toFixed(1)) : 0,
      completionRate: totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0,
    };

    // Filtreleme
    let filtered = enrichedAll;
    if (tab === "in_review") {
      filtered = filtered.filter((d) => d.status === "in_review");
    } else if (tab === "completed") {
      filtered = filtered.filter((d) => d.status === "completed");
    }

    if (slaFilter === "green" || slaFilter === "amber" || slaFilter === "red") {
      filtered = filtered.filter(
        (d) => d.status === "in_review" && d.slaLevel === slaFilter
      );
    }

    if (firstResponseFilter === "entered") {
      filtered = filtered.filter((d) => Boolean(d.firstResponseEntered));
    } else if (firstResponseFilter === "missing") {
      filtered = filtered.filter((d) => !d.firstResponseEntered);
    }

    if (confidentialOnly) {
      filtered = filtered.filter((d) => Boolean(d.hasConfidentialityOrder));
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) {
      const fromMs = new Date(`${dateFrom}T00:00:00`).getTime();
      if (!Number.isNaN(fromMs)) {
        filtered = filtered.filter((d) => {
          const dt = new Date(d.applicationDate || d.createdAt).getTime();
          return !Number.isNaN(dt) && dt >= fromMs;
        });
      }
    }

    if (/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
      const toMs = new Date(`${dateTo}T23:59:59.999`).getTime();
      if (!Number.isNaN(toMs)) {
        filtered = filtered.filter((d) => {
          const dt = new Date(d.applicationDate || d.createdAt).getTime();
          return !Number.isNaN(dt) && dt <= toMs;
        });
      }
    }

    const relevanceScore = (d: any): number => {
      if (!search) return 0;
      const cleanNoHash = normalizeTurkish(search.replace(/^#+/, "").trim());
      const cleanCompact = cleanNoHash.replace(/\s+/g, "");
      const digitsOnly = search.replace(/\D/g, "");
      const appNumbers: string[] = Array.isArray(d.applicationNumbers) && d.applicationNumbers.length > 0
        ? d.applicationNumbers
        : [String(d.applicationNo || "")];
      const appNosNorm = appNumbers.map((n) =>
        normalizeTurkish(String(n || "")).replace(/\s+/g, "")
      );
      const tc = String(d.tcNo || "").replace(/\D/g, "");
      const name = normalizeTurkish(String(d.applicantName || ""));
      const maskedName = normalizeTurkish(String(d.maskedApplicantName || ""));

      if (cleanCompact && appNosNorm.some((n) => n && n === cleanCompact)) return 1000;
      if (tc && digitsOnly && tc === digitsOnly) return 980;
      if (name === cleanNoHash || (d.hasConfidentialityOrder && maskedName === cleanNoHash)) return 900;
      if (cleanNoHash && name.startsWith(cleanNoHash)) return 850;
      if (cleanCompact && appNosNorm.some((n) => n && n.startsWith(cleanCompact))) return 820;
      if (digitsOnly && tc.startsWith(digitsOnly)) return 800;
      if (cleanNoHash && name.includes(cleanNoHash)) return 600;
      return 100;
    };

    if (search) {
      const normSearch = normalizeTurkish(search.replace(/\s+/g, " "));
      const cleanNoHash = normalizeTurkish(search.replace(/^#+/, "").trim());
      const tokens = normSearch.split(/\s+/).filter(Boolean);
      const queryDigits = search.replace(/\D/g, "");

      filtered = filtered.filter((d) => {
        const appNumbers: string[] = Array.isArray(d.applicationNumbers) && d.applicationNumbers.length > 0
          ? d.applicationNumbers
          : [String(d.applicationNo || "")];
        const appNosNorm = appNumbers.map((n) =>
          normalizeTurkish(String(n || "")).replace(/\s+/g, "")
        );
        const tcDigits = String(d.tcNo || "").replace(/\D/g, "");
        const nameNorm = normalizeTurkish(String(d.applicantName || ""));
        const maskedNameNorm = normalizeTurkish(String(d.maskedApplicantName || ""));

        if (searchField === "applicationNo") {
          const target = cleanNoHash.replace(/\s+/g, "");
          return Boolean(target) && appNosNorm.some((n) => n.includes(target));
        }
        if (searchField === "tcNo") {
          // Gizlilik kararlı ve görüntüleme yetkisi olmayan kullanıcı maskeli metinde dahi gerçek T.C. arayamaz
          if (d.hasConfidentialityOrder && !d.canRevealConfidential) return false;
          return Boolean(queryDigits) && tcDigits.includes(queryDigits);
        }
        if (searchField === "applicantName") {
          const nameTokens = cleanNoHash.split(/\s+/).filter(Boolean);
          return (
            nameTokens.every((t) => nameNorm.includes(t)) ||
            (d.hasConfidentialityOrder && nameTokens.every((t) => maskedNameNorm.includes(t)))
          );
        }

        const haystack = normalizeTurkish(
          [
            ...appNumbers,
            ...appNumbers.map((n) => (n ? `#${n}` : "")),
            d.applicantName,
            d.maskedApplicantName,
            d.tcNo,
            d.maskedTcNo,
            d.phone,
            d.address,
            d.subject,
            d.notes,
            d.firstResponseNote,
            d.resultSummary,
          ]
            .filter(Boolean)
            .join(" ")
        );
        return tokens.every((t) => {
          const cleanToken = t.replace(/^#+/, "");
          return haystack.includes(t) || (cleanToken && haystack.includes(cleanToken));
        });
      });
    }

    // Sıralama (arama aktifken tam eşleşmeler en üstte)
    filtered.sort((a, b) => {
      if (search) {
        const scoreDiff = relevanceScore(b) - relevanceScore(a);
        if (scoreDiff !== 0) return scoreDiff;
      }
      const aStart = new Date(a.applicationDate || a.createdAt).getTime();
      const bStart = new Date(b.applicationDate || b.createdAt).getTime();
      if (sortBy === "newest_first") return bStart - aStart;
      if (sortBy === "completed_desc") {
        const aComp = a.completedAt ? new Date(a.completedAt).getTime() : 0;
        const bComp = b.completedAt ? new Date(b.completedAt).getTime() : 0;
        if (bComp !== aComp) return bComp - aComp;
        return bStart - aStart;
      }
      if (sortBy === "name_asc") {
        return String(a.applicantName || "").localeCompare(
          String(b.applicantName || ""),
          "tr"
        );
      }
      if (sortBy === "appno_asc") {
        return String(a.applicationNo || "").localeCompare(
          String(b.applicationNo || ""),
          "tr",
          { numeric: true }
        );
      }
      // Varsayılan: oldest_first (en uzun bekleyen / en acil en üstte)
      if (a.status !== b.status) {
        return a.status === "in_review" ? -1 : 1;
      }
      return aStart - bStart;
    });

    const totalRecords = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalRecords / limit));
    const safePage = Math.min(page, totalPages);
    const skip = (safePage - 1) * limit;
    const applications = filtered.slice(skip, skip + limit);

    return NextResponse.json({
      applications,
      pagination: {
        page: safePage,
        limit,
        totalRecords,
        totalPages,
      },
      stats,
    });
  } catch (error: any) {
    console.error("GET /api/cimer error:", error);
    return NextResponse.json(
      { error: error.message || "CİMER başvuruları alınamadı." },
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

    const body = await req.json().catch(() => ({}));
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
    const tcNo = String(body.tcNo || "").replace(/\D/g, "").slice(0, 11);
    const phone = normalizePhoneDigits(body.phone);
    const address = String(body.address || "").trim().slice(0, 500);
    const subject = String(body.subject || "").trim().slice(0, 300);
    const notes = String(body.notes || "").trim().slice(0, 2000);
    const applicationDate = parseValidDate(body.applicationDate);
    const status = body.status === "completed" ? "completed" : "in_review";
    const hasConfidentialityOrder = Boolean(body.hasConfidentialityOrder);
    const firstResponseEntered = Boolean(body.firstResponseEntered);
    const firstResponseDate = firstResponseEntered
      ? parseValidDate(body.firstResponseDate)
      : null;
    const firstResponseNote = firstResponseEntered
      ? String(body.firstResponseNote || "").trim().slice(0, 1000)
      : "";
    const completedAt =
      status === "completed" ? parseValidDate(body.completedAt) : null;
    const resultSummary =
      status === "completed" ? String(body.resultSummary || "").trim().slice(0, 2000) : "";

    const userId = String((session.user as any).id);

    await dbConnect();

    if (applicationNoKeys.length > 0) {
      const existing: any = await CimerApplication.findOne({
        $or: [
          { applicationNoKey: { $in: applicationNoKeys } },
          { applicationNoKeys: { $in: applicationNoKeys } },
        ],
      })
        .select("_id applicationNo applicationNumbers")
        .lean();
      if (existing) {
        const existingNums = resolveDocApplicationNumbers(existing);
        const existingSet = new Set(existingNums.map((n) => n.replace(/\s+/g, "")));
        const conflicts = applicationNumbers.filter((n) =>
          existingSet.has(n.replace(/\s+/g, ""))
        );
        const conflictLabel =
          conflicts.length > 0 ? conflicts.join(", ") : applicationNo;
        return NextResponse.json(
          {
            error: `Bu başvuru numarası (#${conflictLabel}) sistemde zaten kayıtlıdır.`,
            code: "DUPLICATE_APPLICATION_NO",
          },
          { status: 409 }
        );
      }
    }

    let created: any;
    try {
      created = await CimerApplication.create({
        applicationNo,
        applicationNumbers,
        ...(applicationNoKey ? { applicationNoKey } : {}),
        applicationNoKeys,
        applicationDate,
        applicantName,
        tcNo,
        phone,
        address,
        subject,
        notes,
        status,
        hasConfidentialityOrder,
        firstResponseEntered,
        firstResponseDate,
        firstResponseNote,
        firstResponseBy: firstResponseEntered ? userId : null,
        completedAt,
        completedBy: status === "completed" ? userId : null,
        resultSummary,
        createdBy: userId,
      });
    } catch (err: any) {
      if (err?.code === 11000) {
        return NextResponse.json(
          {
            error: `Girilen başvuru numaralarından biri (#${applicationNumbers.join(", #")}) sistemde zaten kayıtlıdır.`,
            code: "DUPLICATE_APPLICATION_NO",
          },
          { status: 409 }
        );
      }
      throw err;
    }

    const logName = hasConfidentialityOrder
      ? maskNameToInitials(applicantName)
      : applicantName;
    void Log.create({
      userId,
      action: "CIMER_BASVURU_OLUSTURULDU",
      details: `CİMER başvurusu (#${applicationNumbers.join(", #")}) - ${logName} kaydedildi.${hasConfidentialityOrder ? " [Gizlilik Kararlı]" : ""}`,
    }).catch(() => {});

    const populated = await CimerApplication.findById(created._id)
      .populate("createdBy", "name email role")
      .populate("firstResponseBy", "name email role")
      .populate("completedBy", "name email role")
      .lean();

    const viewer = {
      userId,
      role: String((session.user as any).role || ""),
    };
    return NextResponse.json(
      { application: enrichCimerDoc(populated, viewer) },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("POST /api/cimer error:", error);
    return NextResponse.json(
      { error: error.message || "CİMER başvurusu kaydedilemedi." },
      { status: 500 }
    );
  }
}
