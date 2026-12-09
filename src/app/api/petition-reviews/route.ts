import { NextResponse } from "next/server";
import mongoose from "mongoose";
import { gunzipSync } from "zlib";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import Petition from "@/models/Petition";
import PetitionReview from "@/models/PetitionReview";
import User from "@/models/User";
import Log from "@/models/Log";
import { decryptBuffer, decryptJson } from "@/lib/encryption";
import {
  extractNeighborhoodAndAddress,
  normalizeTurkish,
} from "@/lib/turkish";
import { formatStaffDisplayName } from "@/lib/staffIdentity";

const DAY_MS = 24 * 60 * 60 * 1000;

function toStartOfDayMs(dateInput: any): number {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = isNaN(d.getTime()) ? new Date() : d;
  return new Date(valid.getFullYear(), valid.getMonth(), valid.getDate()).getTime();
}

export function computeReviewWaitMetrics(doc: any): {
  waitingDays: number;
  waitingLabel: string;
  urgencyLevel: "normal" | "warning" | "urgent" | "completed";
} {
  const startDay = toStartOfDayMs(doc.transferredAt || doc.createdAt);
  const isReviewed = doc.status === "reviewed" && doc.reviewedAt;
  const endDay = isReviewed ? toStartOfDayMs(doc.reviewedAt) : toStartOfDayMs(new Date());
  const days = Math.max(0, Math.round((endDay - startDay) / DAY_MS));

  if (isReviewed) {
    return {
      waitingDays: days,
      waitingLabel: days === 0 ? "Aynı Gün İncelendi" : `${days} Günde İncelendi`,
      urgencyLevel: "completed",
    };
  }

  const urgencyLevel = days >= 7 ? "urgent" : days >= 3 ? "warning" : "normal";
  const waitingLabel =
    days === 0 ? "Bugün Eklendi (0 Gün)" : `${days} Gündür İnceleme Bekliyor`;

  return {
    waitingDays: days,
    waitingLabel,
    urgencyLevel,
  };
}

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

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function extractFieldsFromPetitionHtml(html: string): {
  phone: string;
  address: string;
  neighborhood: string;
  subject: string;
  summary: string;
} {
  if (!html) {
    return { phone: "", address: "", neighborhood: "", subject: "", summary: "" };
  }

  let phone = "";
  let address = "";
  let subject = "";
  let summary = "";

  // 1. data-live-field spanlarından doğrudan yakala
  const phoneLiveMatch = html.match(
    /<[^>]*data-live-field=["']phone["'][^>]*>([\s\S]*?)<\/[^>]+>/i
  );
  if (phoneLiveMatch?.[1]) {
    phone = normalizePhoneDigits(decodeHtmlEntities(phoneLiveMatch[1].replace(/<[^>]+>/g, " ")));
  }

  const addrLiveMatch = html.match(
    /<[^>]*data-live-field=["']address["'][^>]*>([\s\S]*?)<\/[^>]+>/i
  );
  if (addrLiveMatch?.[1]) {
    address = decodeHtmlEntities(addrLiveMatch[1].replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleUpperCase("tr-TR");
  }

  const subjLiveMatch = html.match(
    /<[^>]*data-live-field=["']subject["'][^>]*>([\s\S]*?)<\/[^>]+>/i
  );
  if (subjLiveMatch?.[1]) {
    subject = decodeHtmlEntities(subjLiveMatch[1].replace(/<[^>]+>/g, " "))
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleUpperCase("tr-TR");
  }

  // 2. Tablo satırlarından (Detaylı dilekçe tablosu: ADRESİ, TELEFON NUMARASI, AÇIKLAMA, MÜRACAAT KONUSU)
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const rowHtml = trMatch[1];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    const cells: string[] = [];
    let cMatch: RegExpExecArray | null;
    while ((cMatch = cellRegex.exec(rowHtml)) !== null) {
      const cleanCell = decodeHtmlEntities(
        cMatch[1]
          .replace(/<br\s*\/?>/gi, " ")
          .replace(/<\/p>/gi, " ")
          .replace(/<[^>]+>/g, " ")
      )
        .replace(/\s+/g, " ")
        .trim();
      cells.push(cleanCell);
    }

    if (cells.length >= 2) {
      const labelUpper = cells[0].toLocaleUpperCase("tr-TR");
      const valText = cells.slice(1).join(" ").trim();
      if (!valText) continue;

      if (!address && (labelUpper.includes("ADRES") || labelUpper.includes("İKAMET"))) {
        address = valText.toLocaleUpperCase("tr-TR");
      } else if (!phone && (labelUpper.includes("TELEFON") || labelUpper.includes("TEL"))) {
        const p = normalizePhoneDigits(valText);
        if (p.length >= 10) phone = p;
      } else if (
        !subject &&
        (labelUpper.includes("MÜRACAAT KONUSU") ||
          labelUpper.includes("TALEP KONUSU") ||
          labelUpper === "KONU" ||
          labelUpper === "KONUSU")
      ) {
        subject = valText.toLocaleUpperCase("tr-TR");
      } else if (
        !summary &&
        (labelUpper.includes("AÇIKLAMA") ||
          labelUpper.includes("BEYAN") ||
          labelUpper.includes("HANE BİLGİ"))
      ) {
        summary = valText.toLocaleUpperCase("tr-TR");
      }
    }
  }

  // 3. Düz metin üzerinden yedek telefon/adres/özet yakalama
  const plainLines = decodeHtmlEntities(
    html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|li)>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  for (const line of plainLines) {
    const up = line.toLocaleUpperCase("tr-TR");
    if (!address && /^ADRES[İI]?\s*:/.test(up)) {
      const extracted = line.replace(/^[^:]+:\s*/, "").trim();
      if (extracted) address = extracted.toLocaleUpperCase("tr-TR");
    }
    if (!phone && /^(TEL|TELEFON)[^:]*:/.test(up)) {
      const extracted = normalizePhoneDigits(line.replace(/^[^:]+:\s*/, ""));
      if (extracted.length >= 10) phone = extracted;
    }
  }

  if (!phone) {
    const fullText = plainLines.join(" ");
    const phoneMatch = fullText.match(/(?:\+?90|0)?\s*5\d{2}[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/);
    if (phoneMatch?.[0]) {
      phone = normalizePhoneDigits(phoneMatch[0]);
    }
  }

  if (!summary) {
    const bodyLines = plainLines.filter((l) => {
      const u = l.toLocaleUpperCase("tr-TR");
      if (u.includes("YARDIMLAŞMA VE DAYANIŞMA VAKFI")) return false;
      if (u === "EDİRNE") return false;
      if (/^(ADRES|TEL|TELEFON|T\.?C\.?\s*KİMLİK|ADI SOYADI|İMZA)/.test(u)) return false;
      return l.length > 15;
    });
    if (bodyLines.length > 0) {
      summary = bodyLines.slice(0, 3).join(" ").slice(0, 500).toLocaleUpperCase("tr-TR");
    }
  }

  let neighborhood = "";
  let cleanAddress = address;
  if (address) {
    const parsedAddr = extractNeighborhoodAndAddress(address);
    if (parsedAddr.neighborhood) {
      neighborhood = parsedAddr.neighborhood;
      cleanAddress = parsedAddr.remainingAddress || address;
    }
  }

  return {
    phone,
    address: cleanAddress,
    neighborhood,
    subject,
    summary,
  };
}

export async function GET(req: Request) {
  try {
    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ error: "Yetkisiz erişim" }, { status: 401 });
    }

    await dbConnect();

    const { searchParams } = new URL(req.url);
    const search = (searchParams.get("search") || "").trim();
    const statusFilter = (searchParams.get("status") || "all").trim(); // "all" | "pending" | "reviewed" | "overdue7"
    const typeFilter = (searchParams.get("type") || "all").trim(); // "all" | "detayli" | "matbu"
    const staffId = (searchParams.get("staffId") || "all").trim();
    const dateFrom = (searchParams.get("dateFrom") || "").trim();
    const dateTo = (searchParams.get("dateTo") || "").trim();
    const sortBy = (searchParams.get("sortBy") || "oldest_first").trim();
    const page = Math.max(parseInt(searchParams.get("page") || "1", 10), 1);
    const limit = Math.max(parseInt(searchParams.get("limit") || "50", 10), 1);

    const [allDocsRaw, allUsers] = await Promise.all([
      PetitionReview.find({})
        .populate("petitionCreatedBy", "name email role title")
        .populate("transferredBy", "name email role title")
        .populate("reviewedBy", "name email role title")
        .lean(),
      User.find({}).select("_id name email role title").lean(),
    ]);

    // Tüm kayıtlar için bekleme süresi metriklerini hesapla
    const enrichedAll = allDocsRaw.map((doc: any) => {
      const waitInfo = computeReviewWaitMetrics(doc);
      return {
        ...doc,
        _id: String(doc._id),
        sourcePetitionId: doc.sourcePetitionId ? String(doc.sourcePetitionId) : null,
        waitingDays: waitInfo.waitingDays,
        waitingLabel: waitInfo.waitingLabel,
        urgencyLevel: waitInfo.urgencyLevel,
      };
    });

    // Global İstatistikleri Hesapla
    let pendingCount = 0;
    let reviewedCount = 0;
    let overdue7Count = 0;
    let overdue15Count = 0;
    let detayliCount = 0;
    let matbuCount = 0;
    let pendingDetayliCount = 0;
    let pendingMatbuCount = 0;
    let reviewedDetayliCount = 0;
    let reviewedMatbuCount = 0;
    let pendingWaitDaysSum = 0;
    let maxPendingWaitDays = 0;
    let reviewTurnaroundDaysSum = 0;

    const waitBuckets = {
      days0to2: 0,
      days3to7: 0,
      days8to14: 0,
      days15plus: 0,
    };

    const staffMap = new Map<
      string,
      {
        userId: string;
        name: string;
        email: string;
        role?: string;
        transferredCount: number;
        reviewedCount: number;
        pendingTransferredCount: number;
        reviewDaysSum: number;
        avgReviewDays: number;
      }
    >();

    for (const u of allUsers as any[]) {
      const uid = String(u._id);
      staffMap.set(uid, {
        userId: uid,
        name: u.name || "Personel",
        email: u.email || "",
        role: u.role,
        transferredCount: 0,
        reviewedCount: 0,
        pendingTransferredCount: 0,
        reviewDaysSum: 0,
        avgReviewDays: 0,
      });
    }

    for (const item of enrichedAll) {
      const isMatbu = item.petitionType === "matbu";
      if (isMatbu) matbuCount++;
      else detayliCount++;

      const transferredUserId = item.transferredBy?._id
        ? String(item.transferredBy._id)
        : item.transferredBy
          ? String(item.transferredBy)
          : "";
      if (transferredUserId && staffMap.has(transferredUserId)) {
        const st = staffMap.get(transferredUserId)!;
        st.transferredCount++;
        if (item.status === "pending") {
          st.pendingTransferredCount++;
        }
      }

      if (item.status === "reviewed") {
        reviewedCount++;
        if (isMatbu) reviewedMatbuCount++;
        else reviewedDetayliCount++;
        reviewTurnaroundDaysSum += item.waitingDays;

        const reviewedUserId = item.reviewedBy?._id
          ? String(item.reviewedBy._id)
          : item.reviewedBy
            ? String(item.reviewedBy)
            : "";
        if (reviewedUserId) {
          const st = staffMap.get(reviewedUserId) || {
            userId: reviewedUserId,
            name: item.reviewedBy?.name || "Personel",
            email: item.reviewedBy?.email || "",
            role: item.reviewedBy?.role,
            transferredCount: 0,
            reviewedCount: 0,
            pendingTransferredCount: 0,
            reviewDaysSum: 0,
            avgReviewDays: 0,
          };
          st.reviewedCount++;
          st.reviewDaysSum += item.waitingDays;
          staffMap.set(reviewedUserId, st);
        }
      } else {
        pendingCount++;
        if (isMatbu) pendingMatbuCount++;
        else pendingDetayliCount++;
        pendingWaitDaysSum += item.waitingDays;
        if (item.waitingDays > maxPendingWaitDays) {
          maxPendingWaitDays = item.waitingDays;
        }
        if (item.waitingDays >= 7) overdue7Count++;
        if (item.waitingDays >= 15) overdue15Count++;

        if (item.waitingDays <= 2) waitBuckets.days0to2++;
        else if (item.waitingDays <= 7) waitBuckets.days3to7++;
        else if (item.waitingDays <= 14) waitBuckets.days8to14++;
        else waitBuckets.days15plus++;
      }
    }

    const staffBreakdown = Array.from(staffMap.values())
      .map((s) => ({
        ...s,
        avgReviewDays:
          s.reviewedCount > 0 ? Number((s.reviewDaysSum / s.reviewedCount).toFixed(1)) : 0,
      }))
      .sort(
        (a, b) =>
          b.reviewedCount - a.reviewedCount ||
          b.transferredCount - a.transferredCount ||
          a.name.localeCompare(b.name, "tr")
      );

    // Filtreleme
    let filtered = enrichedAll;

    if (statusFilter === "pending") {
      filtered = filtered.filter((d) => d.status === "pending");
    } else if (statusFilter === "reviewed") {
      filtered = filtered.filter((d) => d.status === "reviewed");
    } else if (statusFilter === "overdue7") {
      filtered = filtered.filter((d) => d.status === "pending" && d.waitingDays >= 7);
    }

    if (typeFilter === "detayli" || typeFilter === "matbu") {
      filtered = filtered.filter((d) => d.petitionType === typeFilter);
    }

    if (staffId !== "all") {
      filtered = filtered.filter((d) => {
        const tId = d.transferredBy?._id ? String(d.transferredBy._id) : String(d.transferredBy || "");
        const rId = d.reviewedBy?._id ? String(d.reviewedBy._id) : String(d.reviewedBy || "");
        const cId = d.petitionCreatedBy?._id
          ? String(d.petitionCreatedBy._id)
          : String(d.petitionCreatedBy || "");
        if (statusFilter === "reviewed") return rId === staffId;
        if (statusFilter === "pending" || statusFilter === "overdue7") {
          return tId === staffId || cId === staffId;
        }
        return rId === staffId || tId === staffId || cId === staffId;
      });
    }

    if (dateFrom) {
      const fromMs = toStartOfDayMs(dateFrom);
      filtered = filtered.filter((d) => {
        const targetDate = statusFilter === "reviewed" && d.reviewedAt ? d.reviewedAt : d.transferredAt;
        return toStartOfDayMs(targetDate) >= fromMs;
      });
    }

    if (dateTo) {
      const toMs = toStartOfDayMs(dateTo) + DAY_MS - 1;
      filtered = filtered.filter((d) => {
        const targetDate = statusFilter === "reviewed" && d.reviewedAt ? d.reviewedAt : d.transferredAt;
        return new Date(targetDate).getTime() <= toMs;
      });
    }

    if (search) {
      const normSearch = normalizeTurkish(search.replace(/\s+/g, " "));
      const normTokens = normSearch.split(/\s+/).filter(Boolean);
      filtered = filtered.filter((d) => {
        const reviewerName = formatStaffDisplayName(
          d.reviewedBy?.name,
          d.reviewedBy?.role,
          d.reviewedBy?.email,
          ""
        );
        const transferredName = formatStaffDisplayName(
          d.transferredBy?.name,
          d.transferredBy?.role,
          d.transferredBy?.email,
          ""
        );
        const haystack = normalizeTurkish(
          [
            d.citizenName,
            d.tcNo,
            d.phone,
            d.neighborhood,
            d.address,
            d.subject,
            d.petitionSummary,
            d.reviewNotes,
            reviewerName,
            transferredName,
          ]
            .filter(Boolean)
            .join(" ")
        );
        return normTokens.every((t) => haystack.includes(t));
      });
    }

    // Sıralama: Varsayılan olarak EN ERKEN EKLENEN (en uzun bekleyen) en üstte!
    filtered.sort((a, b) => {
      if (sortBy === "oldest_first") {
        // Tüm sekmesinde bekleyenler önce, kendi içinde en erken eklenen (transferredAt ASC) en üstte
        if (statusFilter === "all" && a.status !== b.status) {
          return a.status === "pending" ? -1 : 1;
        }
        const aTime = new Date(a.transferredAt || a.createdAt).getTime();
        const bTime = new Date(b.transferredAt || b.createdAt).getTime();
        if (aTime !== bTime) return aTime - bTime;
        return b.waitingDays - a.waitingDays;
      }
      if (sortBy === "newest_first") {
        return (
          new Date(b.transferredAt || b.createdAt).getTime() -
          new Date(a.transferredAt || a.createdAt).getTime()
        );
      }
      if (sortBy === "wait_desc") {
        if (b.waitingDays !== a.waitingDays) return b.waitingDays - a.waitingDays;
        return (
          new Date(a.transferredAt || a.createdAt).getTime() -
          new Date(b.transferredAt || b.createdAt).getTime()
        );
      }
      if (sortBy === "reviewed_desc") {
        const aRev = a.reviewedAt ? new Date(a.reviewedAt).getTime() : 0;
        const bRev = b.reviewedAt ? new Date(b.reviewedAt).getTime() : 0;
        if (bRev !== aRev) return bRev - aRev;
        return (
          new Date(a.transferredAt || a.createdAt).getTime() -
          new Date(b.transferredAt || b.createdAt).getTime()
        );
      }
      if (sortBy === "name_asc") {
        return String(a.citizenName || "").localeCompare(String(b.citizenName || ""), "tr");
      }
      if (sortBy === "name_desc") {
        return String(b.citizenName || "").localeCompare(String(a.citizenName || ""), "tr");
      }
      return (
        new Date(a.transferredAt || a.createdAt).getTime() -
        new Date(b.transferredAt || b.createdAt).getTime()
      );
    });

    const totalRecords = filtered.length;
    const totalPages = Math.ceil(totalRecords / limit) || 1;
    const skip = (page - 1) * limit;
    const reviews = filtered.slice(skip, skip + limit);

    return NextResponse.json({
      reviews,
      pagination: {
        page,
        limit,
        totalRecords,
        totalPages,
      },
      stats: {
        totalCount: enrichedAll.length,
        pendingCount,
        reviewedCount,
        overdue7Count,
        overdue15Count,
        detayliCount,
        matbuCount,
        pendingDetayliCount,
        pendingMatbuCount,
        reviewedDetayliCount,
        reviewedMatbuCount,
        avgPendingWaitDays:
          pendingCount > 0 ? Number((pendingWaitDaysSum / pendingCount).toFixed(1)) : 0,
        maxPendingWaitDays,
        avgReviewTurnaroundDays:
          reviewedCount > 0 ? Number((reviewTurnaroundDaysSum / reviewedCount).toFixed(1)) : 0,
        completionRate:
          enrichedAll.length > 0 ? Math.round((reviewedCount / enrichedAll.length) * 100) : 0,
        waitBuckets,
        staffBreakdown,
      },
    });
  } catch (error: any) {
    console.error("PetitionReviews GET error:", error);
    return NextResponse.json(
      { error: error.message || "İncelenecek dilekçeler alınamadı" },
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

    await dbConnect();

    const body = await req.json();
    const currentUserId = (session.user as any).id;

    // 1. Dilekçeler sayfasından tek tuşla aktarım (sourcePetitionId ile)
    if (body.sourcePetitionId) {
      const sourceIdStr = String(body.sourcePetitionId).trim();
      if (!mongoose.Types.ObjectId.isValid(sourceIdStr)) {
        return NextResponse.json({ error: "Geçersiz dilekçe kimliği." }, { status: 400 });
      }
      const sourceObjId = new mongoose.Types.ObjectId(sourceIdStr);

      // Daha önce aktarılmış mı kontrol et
      const existingReview: any = await PetitionReview.findOne({
        sourcePetitionId: sourceObjId,
      })
        .populate("transferredBy", "name email")
        .populate("reviewedBy", "name email")
        .lean();

      if (existingReview) {
        return NextResponse.json(
          {
            error:
              "Bu dilekçe daha önce İncelenecek Dilekçeler listesine aktarılmıştır. Aynı dilekçe yalnızca bir kez aktarılabilir.",
            code: "ALREADY_TRANSFERRED",
            existingReview,
          },
          { status: 409 }
        );
      }

      const sourcePetition: any = await Petition.findById(sourceObjId).lean();
      if (!sourcePetition) {
        return NextResponse.json({ error: "Kaynak dilekçe bulunamadı." }, { status: 404 });
      }

      if (sourcePetition.petitionType === "komur") {
        return NextResponse.json(
          {
            error:
              "Yalnızca Detaylı ve Matbu dilekçeler İncelenecek Dilekçeler listesine aktarılabilir.",
          },
          { status: 400 }
        );
      }

      // Sıkıştırılmış dilekçe HTML içeriğini çöz ve adres/telefon/açıklama bilgilerini çıkar
      let htmlContent = "";
      try {
        if (sourcePetition.contentCompressed) {
          const rawBuf = Buffer.isBuffer(sourcePetition.contentCompressed)
            ? sourcePetition.contentCompressed
            : Buffer.from(
                sourcePetition.contentCompressed.buffer || sourcePetition.contentCompressed
              );
          const decryptedBuf = decryptBuffer(rawBuf);
          htmlContent = gunzipSync(decryptedBuf).toString("utf8");
        }
      } catch {
        htmlContent = "";
      }

      const rawCoal =
        sourcePetition.coalData &&
        typeof sourcePetition.coalData === "object" &&
        sourcePetition.coalData.__enc
          ? decryptJson(sourcePetition.coalData)
          : sourcePetition.coalData || {};

      const htmlExtracted = extractFieldsFromPetitionHtml(htmlContent);

      const rawPhone =
        normalizePhoneDigits(rawCoal?.phone) || htmlExtracted.phone || "";
      const rawAddress = String(rawCoal?.address || htmlExtracted.address || "")
        .trim()
        .toLocaleUpperCase("tr-TR");
      let rawNeighborhood = String(rawCoal?.neighborhood || htmlExtracted.neighborhood || "")
        .trim()
        .toLocaleUpperCase("tr-TR");
      let finalAddress = rawAddress;

      if (rawAddress && !rawNeighborhood) {
        const parsed = extractNeighborhoodAndAddress(rawAddress);
        if (parsed.neighborhood) {
          rawNeighborhood = parsed.neighborhood;
          finalAddress = parsed.remainingAddress || rawAddress;
        }
      }

      const finalSubject = String(sourcePetition.subject || htmlExtracted.subject || "")
        .trim()
        .toLocaleUpperCase("tr-TR");
      const finalSummary = String(
        rawCoal?.householdNotes || htmlExtracted.summary || finalSubject || ""
      )
        .trim()
        .toLocaleUpperCase("tr-TR");

      let created: any;
      try {
        created = await PetitionReview.create({
          sourcePetitionId: sourceObjId,
          petitionType: sourcePetition.petitionType === "matbu" ? "matbu" : "detayli",
          citizenName: String(sourcePetition.citizenName || "")
            .trim()
            .toLocaleUpperCase("tr-TR"),
          tcNo: String(sourcePetition.tcNo || "").replace(/\D/g, "").slice(0, 11),
          phone: rawPhone,
          neighborhood: rawNeighborhood,
          address: finalAddress,
          subject: finalSubject,
          petitionSummary: finalSummary,
          petitionCreatedAt: sourcePetition.createdAt || new Date(),
          petitionCreatedBy: sourcePetition.createdBy || currentUserId,
          transferredBy: currentUserId,
          transferredAt: new Date(),
          status: "pending",
        });
      } catch (err: any) {
        if (err?.code === 11000) {
          return NextResponse.json(
            {
              error:
                "Bu dilekçe zaten İncelenecek Dilekçeler listesine aktarılmış durumda. Aynı dilekçe yalnızca bir kez aktarılabilir.",
              code: "ALREADY_TRANSFERRED",
            },
            { status: 409 }
          );
        }
        throw err;
      }

      await Log.create({
        userId: currentUserId,
        action: "DİLEKÇE İNCELEMEYE AKTARILDI",
        details: `${created.citizenName} (${created.tcNo}) adına kayıtlı ${
          created.petitionType === "matbu" ? "Matbu" : "Detaylı"
        } dilekçe İncelenecek Dilekçeler listesine aktarıldı.`,
      });

      const populated: any = await PetitionReview.findById(created._id)
        .populate("petitionCreatedBy", "name email role title")
        .populate("transferredBy", "name email role title")
        .populate("reviewedBy", "name email role title")
        .lean();

      const waitInfo = computeReviewWaitMetrics(populated);

      return NextResponse.json(
        {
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
        },
        { status: 201 }
      );
    }

    // 2. İncelenecek Dilekçeler sayfasından doğrudan yeni kayıt ekleme
    const citizenName = String(body.citizenName || "")
      .trim()
      .toLocaleUpperCase("tr-TR");
    const tcNo = String(body.tcNo || "").replace(/\D/g, "").slice(0, 11);
    const petitionType = body.petitionType === "matbu" ? "matbu" : "detayli";
    const phone = normalizePhoneDigits(body.phone);
    let neighborhood = String(body.neighborhood || "")
      .trim()
      .toLocaleUpperCase("tr-TR");
    let address = String(body.address || "")
      .trim()
      .toLocaleUpperCase("tr-TR");

    if (address && !neighborhood) {
      const parsed = extractNeighborhoodAndAddress(address);
      if (parsed.neighborhood) {
        neighborhood = parsed.neighborhood;
        address = parsed.remainingAddress || address;
      }
    }

    const subject = String(body.subject || "")
      .trim()
      .toLocaleUpperCase("tr-TR");
    const petitionSummary = String(body.petitionSummary || "")
      .trim()
      .toLocaleUpperCase("tr-TR");

    if (!citizenName || tcNo.length !== 11) {
      return NextResponse.json(
        { error: "Vatandaşın Adı Soyadı ve 11 haneli T.C. Kimlik Numarası zorunludur." },
        { status: 400 }
      );
    }

    const created = await PetitionReview.create({
      sourcePetitionId: null,
      petitionType,
      citizenName,
      tcNo,
      phone,
      neighborhood,
      address,
      subject,
      petitionSummary,
      petitionCreatedAt: new Date(),
      petitionCreatedBy: currentUserId,
      transferredBy: currentUserId,
      transferredAt: new Date(),
      status: "pending",
    });

    await Log.create({
      userId: currentUserId,
      action: "İNCELENECEK DİLEKÇE EKLENDİ",
      details: `${citizenName} (${tcNo}) için incelenecek dilekçe kaydı oluşturuldu.`,
    });

    const populated: any = await PetitionReview.findById(created._id)
      .populate("petitionCreatedBy", "name email role title")
      .populate("transferredBy", "name email role title")
      .populate("reviewedBy", "name email role title")
      .lean();

    const waitInfo = computeReviewWaitMetrics(populated);

    return NextResponse.json(
      {
        review: {
          ...populated,
          _id: String(populated._id),
          sourcePetitionId: null,
          waitingDays: waitInfo.waitingDays,
          waitingLabel: waitInfo.waitingLabel,
          urgencyLevel: waitInfo.urgencyLevel,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("PetitionReviews POST error:", error);
    return NextResponse.json(
      { error: error.message || "İncelenecek dilekçe kaydedilemedi" },
      { status: 500 }
    );
  }
}
