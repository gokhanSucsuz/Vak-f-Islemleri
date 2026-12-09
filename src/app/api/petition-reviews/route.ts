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
    .replace(/&gt;/gi, ">")
    .replace(/&ccedil;/gi, "ç")
    .replace(/&Ccedil;/gi, "Ç")
    .replace(/&ouml;/gi, "ö")
    .replace(/&Ouml;/gi, "Ö")
    .replace(/&uuml;/gi, "ü")
    .replace(/&Uuml;/gi, "Ü")
    .replace(/&#304;/g, "İ")
    .replace(/&#305;/g, "ı")
    .replace(/&#286;/g, "Ğ")
    .replace(/&#287;/g, "ğ")
    .replace(/&#350;/g, "Ş")
    .replace(/&#351;/g, "ş");
}

/**
 * Adres metninin içinde yanlışlıkla yer almış telefon/GSM ibarelerini ve numaralarını
 * temizler; varsa yakaladığı telefon numarasını ayrı olarak döndürür.
 */
export function stripPhoneFromAddress(rawAddress: string | undefined | null): {
  cleanAddress: string;
  extractedPhone: string;
} {
  if (!rawAddress) return { cleanAddress: "", extractedPhone: "" };
  let text = String(rawAddress).replace(/[\u00a0\u2003\u2002]/g, " ").trim();
  if (!text) return { cleanAddress: "", extractedPhone: "" };

  let extractedPhone = "";

  // 1. Etiketli telefon bloklarını yakala ve temizle (Örn: "Tel: 0 535 335 89 27", "Telefon No: 0535...")
  const labeledPhoneRegex =
    /(?:^|[\s,|;/•-])(?:CEP\s*)?(?:TELEFON(?:U|\s*NO|\s*NUMARASI)?|TEL(?:\s*NO)?|GSM|[İI]LET[İI]Ş[İI]M(?:\s*NO)?)\s*[:.]?\s*((?:\+?90|0)?\s*[2-9]\d{2}[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2})?/gi;

  text = text.replace(labeledPhoneRegex, (_full, numPart) => {
    if (!extractedPhone && numPart) {
      const norm = normalizePhoneDigits(numPart);
      if (norm.length >= 10) extractedPhone = norm;
    }
    return " ";
  });

  // 2. Adres içine gömülmüş etiketsiz GSM/sabit telefon numaralarını temizle
  const barePhoneRegex =
    /(?:\+?90\s*|0\s*)?5\d{2}[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}|\b0\s*[2348]\d{2}[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}\b/g;

  text = text.replace(barePhoneRegex, (match) => {
    if (!extractedPhone) {
      const norm = normalizePhoneDigits(match);
      if (norm.length >= 10) extractedPhone = norm;
    }
    return " ";
  });

  // 3. Adres hücresine karışabilecek Adı Soyadı / T.C. / İmza kuyruklarını temizle
  text = text.replace(
    /\s+(?:ADI\s*SOYADI|AD\s*SOYAD|T\.?\s*C\.?\s*KİMLİK|[İI]MZA)\s*:[\s\S]*$/i,
    ""
  );

  // Başlangıç/bitiş fazla noktalama işaretlerini temizle
  text = text
    .replace(/\s+/g, " ")
    .replace(/^[\s,;|:/-]+|[\s,;|:/-]+$/g, "")
    .trim()
    .toLocaleUpperCase("tr-TR");

  return { cleanAddress: text, extractedPhone };
}

function splitHtmlToLines(fragmentHtml: string): string[] {
  return decodeHtmlEntities(
    fragmentHtml
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " ")
  )
    .split("\n")
    .map((line) => line.replace(/[\u00a0\u2003\u2002]/g, " ").replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0 && !/^[_.\s…-]+$/.test(line));
}

function isPureLabelText(text: string): boolean {
  const clean = text.replace(/[\u00a0\u2003\u2002]/g, " ").replace(/\s+/g, " ").trim();
  const colonIdx = clean.indexOf(":");
  if (colonIdx === -1) return true;
  const afterColon = clean.slice(colonIdx + 1).trim();
  return !afterColon || /^[_.\s…-]+$/.test(afterColon);
}

const REQUESTED_AID_LABEL_RE =
  /TALEP\s*ET[TİI]Ğ[İI]\s*YARDIM|TALEP\s*ED[İI]LEN\s*YARDIM|YARDIM\s*TÜRÜ|YARDIM\s*TALEB[İI]/i;
const SUBJECT_LABEL_RE =
  /MÜRACAAT\s*KONUSU|D[İI]LEKÇE\s*KONUSU|TALEP\s*KONUSU|^KONU(?:SU)?$/i;
const ADDRESS_LABEL_RE =
  /^(?:ADRES[İI]?|AÇIK\s*ADRES[İI]?|[İI]KAMET(?:GAH)?\s*ADRES[İI]?|EV\s*ADRES[İI]?)$/i;
const PHONE_LABEL_RE =
  /^(?:TELEFON(?:\s*NO|\s*NUMARASI)?|CEP\s*TELEFONU|TEL(?:\s*NO)?|[İI]LET[İI]Ş[İI]M(?:\s*NO)?|GSM)$/i;
const SUMMARY_LABEL_RE =
  /AÇIKLAMA|BEYAN|HANE\s*B[İI]LG[İI]|TALEP\s*ÖZET[İI]|D[İI]LEKÇE\s*METN[İI]/i;

function extractFieldsFromPetitionHtml(html: string): {
  phone: string;
  address: string;
  neighborhood: string;
  subject: string;
  requestedAidType: string;
  summary: string;
} {
  if (!html) {
    return {
      phone: "",
      address: "",
      neighborhood: "",
      subject: "",
      requestedAidType: "",
      summary: "",
    };
  }

  let phone = "";
  let address = "";
  let subject = "";
  let requestedAidType = "";
  let summary = "";

  const assignAddressCandidate = (rawVal: string) => {
    const { cleanAddress, extractedPhone } = stripPhoneFromAddress(rawVal);
    if (!phone && extractedPhone) {
      phone = extractedPhone;
    }
    if (!address && cleanAddress) {
      address = cleanAddress;
    }
  };

  // 1. data-live-field spanlarından doğrudan yakala (Matbu + Detaylı)
  const phoneLiveMatch =
    html.match(/<[^>]*data-live-field=["']citizenPhone["'][^>]*>([\s\S]*?)<\/[^>]+>/i) ||
    html.match(/<[^>]*data-live-field=["']phone["'][^>]*>([\s\S]*?)<\/[^>]+>/i) ||
    html.match(/<[^>]*data-live-field=["']coal_phone["'][^>]*>([\s\S]*?)<\/[^>]+>/i);
  if (phoneLiveMatch?.[1]) {
    const p = normalizePhoneDigits(
      decodeHtmlEntities(phoneLiveMatch[1].replace(/<[^>]+>/g, " "))
    );
    if (p.length >= 10) phone = p;
  }

  const addrLiveMatch =
    html.match(/<[^>]*data-live-field=["']citizenAddress["'][^>]*>([\s\S]*?)<\/[^>]+>/i) ||
    html.match(/<[^>]*data-live-field=["']address["'][^>]*>([\s\S]*?)<\/[^>]+>/i) ||
    html.match(/<[^>]*data-live-field=["']coal_address["'][^>]*>([\s\S]*?)<\/[^>]+>/i);
  if (addrLiveMatch?.[1]) {
    assignAddressCandidate(
      decodeHtmlEntities(addrLiveMatch[1].replace(/<[^>]+>/g, " "))
    );
  }

  const subjLiveMatch = html.match(
    /<[^>]*data-live-field=["']subject["'][^>]*>([\s\S]*?)<\/[^>]+>/i
  );
  if (subjLiveMatch?.[1]) {
    const subjVal = decodeHtmlEntities(subjLiveMatch[1].replace(/<[^>]+>/g, " "))
      .replace(/[\u00a0\u2003\u2002]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleUpperCase("tr-TR");
    if (subjVal && !/^[_.\s…-]+$/.test(subjVal)) {
      subject = subjVal;
    }
  }

  const processLabelValuePair = (rawLabel: string, rawValue: string) => {
    const cleanLabel = rawLabel
      .replace(/[:.\s…_-]+$/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleUpperCase("tr-TR");
    const cleanVal = rawValue
      .replace(/^[:\s]+/, "")
      .replace(/[\u00a0\u2003\u2002]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!cleanLabel || !cleanVal || /^[_.\s…-]+$/.test(cleanVal)) return;

    if (REQUESTED_AID_LABEL_RE.test(cleanLabel)) {
      const upper = cleanVal.toLocaleUpperCase("tr-TR");
      if (!requestedAidType) requestedAidType = upper;
      if (!subject) subject = upper;
    } else if (
      SUBJECT_LABEL_RE.test(cleanLabel) ||
      cleanLabel.includes("MÜRACAAT KONUSU") ||
      cleanLabel.includes("TALEP KONUSU") ||
      cleanLabel.includes("DİLEKÇE KONUSU")
    ) {
      if (!subject) subject = cleanVal.toLocaleUpperCase("tr-TR");
    } else if (
      ADDRESS_LABEL_RE.test(cleanLabel) ||
      cleanLabel.includes("ADRES") ||
      cleanLabel.includes("İKAMET")
    ) {
      assignAddressCandidate(cleanVal);
    } else if (
      PHONE_LABEL_RE.test(cleanLabel) ||
      cleanLabel.includes("TELEFON") ||
      cleanLabel === "TEL" ||
      cleanLabel === "TEL NO" ||
      cleanLabel === "GSM"
    ) {
      if (!phone) {
        const p = normalizePhoneDigits(cleanVal);
        if (p.length >= 10) phone = p;
      }
    } else if (SUMMARY_LABEL_RE.test(cleanLabel)) {
      if (!summary) summary = cleanVal.toLocaleUpperCase("tr-TR");
    }
  };

  // Satır içi "Etiket: Değer" çizgilerini işle (Matbu tek hücredeki Adres + Tel gibi)
  const processCellInlineLines = (cellHtml: string) => {
    const lines = splitHtmlToLines(cellHtml);
    let collectingField: "address" | "requestedAid" | null = null;
    const addrBuf: string[] = [];

    for (const line of lines) {
      const colonIdx = line.indexOf(":");
      if (colonIdx > 1 && colonIdx < 48) {
        const keyPart = line
          .slice(0, colonIdx)
          .replace(/\s+/g, " ")
          .trim()
          .toLocaleUpperCase("tr-TR");
        const valPart = line.slice(colonIdx + 1).trim();

        if (PHONE_LABEL_RE.test(keyPart) || /^(?:TELEFON|CEP\s*TEL|TEL|GSM)/.test(keyPart)) {
          collectingField = null;
          if (!phone && valPart) {
            const p = normalizePhoneDigits(valPart);
            if (p.length >= 10) phone = p;
          }
          continue;
        }
        if (ADDRESS_LABEL_RE.test(keyPart) || /^(?:ADRES|AÇIK\s*ADRES|[İI]KAMET)/.test(keyPart)) {
          collectingField = "address";
          if (valPart && !/^[_.\s…-]+$/.test(valPart)) {
            addrBuf.push(valPart);
          }
          continue;
        }
        if (REQUESTED_AID_LABEL_RE.test(keyPart)) {
          collectingField = "requestedAid";
          if (valPart && !/^[_.\s…-]+$/.test(valPart)) {
            if (!requestedAidType) requestedAidType = valPart.toLocaleUpperCase("tr-TR");
            if (!subject) subject = valPart.toLocaleUpperCase("tr-TR");
          }
          continue;
        }
        collectingField = null;
        processLabelValuePair(keyPart, valPart);
        continue;
      }

      if (collectingField === "address") {
        // Adres alt satırı devam ediyor (Örn: EDİRNE MERKEZ/EDİRNE), telefon veya TC değilse ekle
        if (!/^(?:T\.?C\.?|ADI\s*SOYADI|İMZA|TEL|TELEFON)/i.test(line)) {
          addrBuf.push(line);
        } else {
          collectingField = null;
        }
      }
    }

    if (!address && addrBuf.length > 0) {
      assignAddressCandidate(addrBuf.join(" "));
    }
  };

  // 2. Tablo satırlarından çıkarım (Detaylı 2/3/4 sütunlu tablolar ve Matbu alt tablosu)
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let trMatch: RegExpExecArray | null;
  while ((trMatch = trRegex.exec(html)) !== null) {
    const rowHtml = trMatch[1];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    const rawCellsHtml: string[] = [];
    const cells: string[] = [];
    let cMatch: RegExpExecArray | null;

    while ((cMatch = cellRegex.exec(rowHtml)) !== null) {
      rawCellsHtml.push(cMatch[1]);
      const lines = splitHtmlToLines(cMatch[1]);
      cells.push(lines.join(" ").trim());
    }

    // Her hücrenin kendi içindeki satır içi "Etiket: Değer" yapılarını her durumda kontrol et
    for (const ch of rawCellsHtml) {
      processCellInlineLines(ch);
    }

    if (cells.length === 2) {
      if (isPureLabelText(cells[0])) {
        processLabelValuePair(cells[0], cells[1]);
      }
    } else if (cells.length === 3 && cells[1] === ":") {
      if (isPureLabelText(cells[0])) {
        processLabelValuePair(cells[0], cells[2]);
      }
    } else if (cells.length >= 3) {
      let i = 0;
      while (i + 1 < cells.length) {
        const lbl = cells[i];
        if (isPureLabelText(lbl) && !/^:$/.test(lbl)) {
          if (cells[i + 1] === ":" && i + 2 < cells.length) {
            processLabelValuePair(lbl, cells[i + 2]);
            i += 3;
            continue;
          }
          processLabelValuePair(lbl, cells[i + 1]);
          i += 2;
          continue;
        }
        i += 1;
      }
    }
  }

  // 3. Düz metin üzerinden yedek telefon/adres/talep edilen yardım/özet yakalama
  const plainLines = splitHtmlToLines(html);
  for (let idx = 0; idx < plainLines.length; idx++) {
    const line = plainLines[idx];
    const up = line.toLocaleUpperCase("tr-TR");
    const colonIdx = line.indexOf(":");

    if (colonIdx > 1 && colonIdx < 50) {
      const k = line.slice(0, colonIdx).trim().toLocaleUpperCase("tr-TR");
      const v = line.slice(colonIdx + 1).trim();

      if (REQUESTED_AID_LABEL_RE.test(k) && v && !/^[_.\s…-]+$/.test(v)) {
        if (!requestedAidType) requestedAidType = v.toLocaleUpperCase("tr-TR");
        if (!subject) subject = v.toLocaleUpperCase("tr-TR");
      } else if (ADDRESS_LABEL_RE.test(k) && v && !/^[_.\s…-]+$/.test(v)) {
        const nextLine = plainLines[idx + 1] || "";
        const combined =
          nextLine &&
          !nextLine.includes(":") &&
          !/^(?:T\.?C\.?|ADI\s*SOYADI|İMZA|TEL|TELEFON)/i.test(nextLine) &&
          /EDİRNE|MERKEZ|MAH|KÖY|SOK|SK\.?|CAD|NO:/i.test(nextLine)
            ? `${v} ${nextLine}`
            : v;
        assignAddressCandidate(combined);
      } else if (PHONE_LABEL_RE.test(k) && v && !phone) {
        const p = normalizePhoneDigits(v);
        if (p.length >= 10) phone = p;
      }
    } else if (!requestedAidType && REQUESTED_AID_LABEL_RE.test(up)) {
      const nextLine = plainLines[idx + 1] || "";
      if (nextLine && nextLine.length < 180 && !nextLine.includes(":")) {
        requestedAidType = nextLine.toLocaleUpperCase("tr-TR");
        if (!subject) subject = requestedAidType;
      }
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
      if (REQUESTED_AID_LABEL_RE.test(u) && l.length < 40) return false;
      return l.length > 15;
    });
    if (bodyLines.length > 0) {
      summary = bodyLines.slice(0, 3).join(" ").slice(0, 500).toLocaleUpperCase("tr-TR");
    }
  }

  // Son güvenlik katmanı: adresteki tüm telefon kalıntılarını kesin temizle
  const finalCleanAddrObj = stripPhoneFromAddress(address);
  if (!phone && finalCleanAddrObj.extractedPhone) {
    phone = finalCleanAddrObj.extractedPhone;
  }

  let neighborhood = "";
  let cleanAddress = finalCleanAddrObj.cleanAddress;
  if (cleanAddress) {
    const parsedAddr = extractNeighborhoodAndAddress(cleanAddress);
    if (parsedAddr.neighborhood) {
      neighborhood = stripPhoneFromAddress(parsedAddr.neighborhood).cleanAddress;
      cleanAddress = stripPhoneFromAddress(parsedAddr.remainingAddress || cleanAddress).cleanAddress;
    }
  }

  return {
    phone,
    address: cleanAddress,
    neighborhood,
    subject: requestedAidType || subject,
    requestedAidType,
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

    // Tüm kayıtlar için bekleme süresi metriklerini hesapla ve adres alanından telefon kalıntılarını arındır
    const enrichedAll = allDocsRaw.map((doc: any) => {
      const waitInfo = computeReviewWaitMetrics(doc);
      const addrCleaned = stripPhoneFromAddress(doc.address);
      const neighCleaned = stripPhoneFromAddress(doc.neighborhood);
      let cleanAddr = addrCleaned.cleanAddress;
      let cleanNeigh = neighCleaned.cleanAddress;
      if (cleanAddr && !cleanNeigh) {
        const parsedAddr = extractNeighborhoodAndAddress(cleanAddr);
        if (parsedAddr.neighborhood) {
          cleanNeigh = stripPhoneFromAddress(parsedAddr.neighborhood).cleanAddress;
          cleanAddr = stripPhoneFromAddress(
            parsedAddr.remainingAddress || cleanAddr
          ).cleanAddress;
        }
      }
      const cleanPhone =
        normalizePhoneDigits(doc.phone) ||
        addrCleaned.extractedPhone ||
        neighCleaned.extractedPhone ||
        "";

      return {
        ...doc,
        _id: String(doc._id),
        sourcePetitionId: doc.sourcePetitionId ? String(doc.sourcePetitionId) : null,
        phone: cleanPhone,
        neighborhood: cleanNeigh,
        address: cleanAddr,
        requestedAidType: "",
        waitingDays: waitInfo.waitingDays,
        waitingLabel: waitInfo.waitingLabel,
        urgencyLevel: waitInfo.urgencyLevel,
      };
    });

    // Kaynak dilekçesi olan ve konu/yardım türü/adres bilgisi eksik olan veya detayı gereken kayıtlar için kaynak HTML'den TALEP ETTİĞİ YARDIM TÜRÜ bilgisini zenginleştir
    const hydrateSourceIds = Array.from(
      new Set(
        enrichedAll
          .filter((d) => d.sourcePetitionId)
          .map((d) => d.sourcePetitionId as string)
      )
    );

    if (hydrateSourceIds.length > 0) {
      const validObjIds = hydrateSourceIds
        .filter((sid) => mongoose.Types.ObjectId.isValid(sid))
        .map((sid) => new mongoose.Types.ObjectId(sid));

      if (validObjIds.length > 0) {
        const sourcePetitions: any[] = await Petition.find({
          _id: { $in: validObjIds },
        })
          .select("_id subject contentCompressed coalData")
          .lean();

        const sourceMap = new Map<string, any>();
        for (const sp of sourcePetitions) {
          let htmlContent = "";
          try {
            if (sp.contentCompressed) {
              const rawBuf = Buffer.isBuffer(sp.contentCompressed)
                ? sp.contentCompressed
                : Buffer.from(sp.contentCompressed.buffer || sp.contentCompressed);
              const decryptedBuf = decryptBuffer(rawBuf);
              htmlContent = gunzipSync(decryptedBuf).toString("utf8");
            }
          } catch {
            htmlContent = "";
          }
          const extracted = extractFieldsFromPetitionHtml(htmlContent);
          sourceMap.set(String(sp._id), {
            petitionSubject: String(sp.subject || "").trim().toLocaleUpperCase("tr-TR"),
            ...extracted,
          });
        }

        for (const item of enrichedAll) {
          if (!item.sourcePetitionId) continue;
          const src = sourceMap.get(item.sourcePetitionId);
          if (!src) continue;

          if (src.requestedAidType) {
            item.requestedAidType = src.requestedAidType;
          }
          if (!item.subject) {
            item.subject = src.requestedAidType || src.petitionSubject || src.subject || "";
          }
          if (!item.petitionSummary && src.summary) {
            item.petitionSummary = src.summary;
          }
          if (!item.address && src.address) {
            item.address = src.address;
          }
          if (!item.neighborhood && src.neighborhood) {
            item.neighborhood = src.neighborhood;
          }
          if (!item.phone && src.phone) {
            item.phone = src.phone;
          }
        }
      }
    }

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
            d.requestedAidType,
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

      const rawCoalAddrObj = stripPhoneFromAddress(rawCoal?.address);
      const rawPhone =
        normalizePhoneDigits(rawCoal?.phone) ||
        htmlExtracted.phone ||
        rawCoalAddrObj.extractedPhone ||
        "";
      const rawAddress = (rawCoalAddrObj.cleanAddress || htmlExtracted.address || "")
        .trim()
        .toLocaleUpperCase("tr-TR");
      let rawNeighborhood = stripPhoneFromAddress(
        rawCoal?.neighborhood || htmlExtracted.neighborhood || ""
      ).cleanAddress;
      let finalAddress = rawAddress;

      if (rawAddress && !rawNeighborhood) {
        const parsed = extractNeighborhoodAndAddress(rawAddress);
        if (parsed.neighborhood) {
          rawNeighborhood = stripPhoneFromAddress(parsed.neighborhood).cleanAddress;
          finalAddress = stripPhoneFromAddress(
            parsed.remainingAddress || rawAddress
          ).cleanAddress;
        }
      }

      const petSubject = String(sourcePetition.subject || "")
        .trim()
        .toLocaleUpperCase("tr-TR");
      const finalSubject = String(
        htmlExtracted.requestedAidType || petSubject || htmlExtracted.subject || ""
      )
        .trim()
        .toLocaleUpperCase("tr-TR");
      const finalSummary = String(
        rawCoal?.householdNotes ||
          htmlExtracted.summary ||
          (petSubject && petSubject !== finalSubject ? petSubject : "") ||
          finalSubject ||
          ""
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
    const manualAddrCleaned = stripPhoneFromAddress(body.address);
    const phone =
      normalizePhoneDigits(body.phone) || manualAddrCleaned.extractedPhone || "";
    let neighborhood = stripPhoneFromAddress(body.neighborhood).cleanAddress;
    let address = manualAddrCleaned.cleanAddress;

    if (address && !neighborhood) {
      const parsed = extractNeighborhoodAndAddress(address);
      if (parsed.neighborhood) {
        neighborhood = stripPhoneFromAddress(parsed.neighborhood).cleanAddress;
        address = stripPhoneFromAddress(parsed.remainingAddress || address).cleanAddress;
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
