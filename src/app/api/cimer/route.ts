import { NextResponse } from "next/server";
import crypto from "crypto";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import CimerApplication from "@/models/CimerApplication";
import Log from "@/models/Log";
import { normalizeTurkish } from "@/lib/turkish";

export type CimerSlaLevel = "green" | "amber" | "red" | "completed";

export function normalizeCimerAppNo(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  return String(raw)
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleUpperCase("tr-TR")
    .slice(0, 64);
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

export function enrichCimerDoc(doc: any) {
  const sla = computeCimerSla(doc);
  return {
    ...doc,
    _id: String(doc._id),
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
    const tab = (searchParams.get("tab") || "in_review").trim(); // in_review | completed | all
    const slaFilter = (searchParams.get("slaFilter") || "all").trim(); // all | green | amber | red
    const firstResponseFilter = (searchParams.get("firstResponseFilter") || "all").trim(); // all | entered | missing
    const search = (searchParams.get("search") || "").trim();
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

    const enrichedAll = rawDocs.map(enrichCimerDoc);

    // KPI & İstatistikler (tüm kayıtlar üzerinden)
    let inReviewCount = 0;
    let completedCount = 0;
    let greenCount = 0;
    let amberCount = 0;
    let redCount = 0;
    let firstResponseEnteredCount = 0;
    let firstResponseMissingCount = 0;
    let inReviewDaysSum = 0;
    let maxInReviewDays = 0;
    let completedDaysSum = 0;

    for (const item of enrichedAll) {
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

    if (search) {
      const normSearch = normalizeTurkish(search.replace(/\s+/g, " "));
      const tokens = normSearch.split(/\s+/).filter(Boolean);
      filtered = filtered.filter((d) => {
        const haystack = normalizeTurkish(
          [
            d.applicationNo,
            d.applicantName,
            d.tcNo,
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
        return tokens.every((t) => haystack.includes(t));
      });
    }

    // Sıralama
    filtered.sort((a, b) => {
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
    const applicationNo = normalizeCimerAppNo(body.applicationNo);
    const applicantName = String(body.applicantName || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleUpperCase("tr-TR")
      .slice(0, 160);

    if (!applicationNo) {
      return NextResponse.json(
        { error: "CİMER başvuru numarası zorunludur." },
        { status: 400 }
      );
    }
    if (!applicantName) {
      return NextResponse.json(
        { error: "Başvuru sahibinin adı soyadı zorunludur." },
        { status: 400 }
      );
    }

    const applicationNoKey = computeCimerAppNoBlindKey(applicationNo);
    const tcNo = String(body.tcNo || "").replace(/\D/g, "").slice(0, 11);
    const phone = normalizePhoneDigits(body.phone);
    const address = String(body.address || "").trim().slice(0, 500);
    const subject = String(body.subject || "").trim().slice(0, 300);
    const notes = String(body.notes || "").trim().slice(0, 2000);
    const applicationDate = parseValidDate(body.applicationDate);
    const status = body.status === "completed" ? "completed" : "in_review";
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

    if (applicationNoKey) {
      const existing = await CimerApplication.findOne({ applicationNoKey })
        .select("_id")
        .lean();
      if (existing) {
        return NextResponse.json(
          {
            error: `Bu başvuru numarası (#${applicationNo}) sistemde zaten kayıtlıdır.`,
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
        ...(applicationNoKey ? { applicationNoKey } : {}),
        applicationDate,
        applicantName,
        tcNo,
        phone,
        address,
        subject,
        notes,
        status,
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
            error: `Bu başvuru numarası (#${applicationNo}) sistemde zaten kayıtlıdır.`,
            code: "DUPLICATE_APPLICATION_NO",
          },
          { status: 409 }
        );
      }
      throw err;
    }

    void Log.create({
      userId,
      action: "CIMER_BASVURU_OLUSTURULDU",
      details: `CİMER başvurusu (#${applicationNo}) - ${applicantName} kaydedildi.`,
    }).catch(() => {});

    const populated = await CimerApplication.findById(created._id)
      .populate("createdBy", "name email role")
      .populate("firstResponseBy", "name email role")
      .populate("completedBy", "name email role")
      .lean();

    return NextResponse.json(
      { application: enrichCimerDoc(populated) },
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
