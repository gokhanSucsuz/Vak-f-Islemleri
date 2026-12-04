import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/authOptions";
import dbConnect from "@/lib/db";
import Petition, { ICoalPetitionData } from "@/models/Petition";
import SystemSetting from "@/models/SystemSetting";
import Log from "@/models/Log";
import { normalizeTurkish, toTurkishRegexPattern } from "@/lib/turkish";
import { isEncryptionEnabled, decryptJson } from "@/lib/encryption";
import { gzipSync } from "zlib";

const DEFAULT_POVERTY_THRESHOLD = 7368;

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

  return {
    householdSize,
    totalHouseholdIncome,
    perCapitaIncome,
    isRenter,
    housingStatus,
    rentAmount,
    hasDebt,
    debtAmount,
    debtDescription,
    phone: String(unwrapped.phone || "").replace(/\D/g, "").slice(0, 11),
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
  const extraText = cd
    ? normalizeTurkish(
        [
          cd.phone,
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

function sortCoalDocs(docs: any[], sortBy: string): any[] {
  const arr = [...docs];
  arr.sort((a, b) => {
    const ca = getDocCoalData(a);
    const cb = getDocCoalData(b);

    if (sortBy === "per_capita_asc") {
      if (ca.perCapitaIncome !== cb.perCapitaIncome) {
        return ca.perCapitaIncome - cb.perCapitaIncome;
      }
    } else if (sortBy === "per_capita_desc") {
      if (ca.perCapitaIncome !== cb.perCapitaIncome) {
        return cb.perCapitaIncome - ca.perCapitaIncome;
      }
    } else if (sortBy === "rent_desc") {
      const aRentFlag = ca.isRenter || ca.rentAmount > 0 ? 1 : 0;
      const bRentFlag = cb.isRenter || cb.rentAmount > 0 ? 1 : 0;
      if (aRentFlag !== bRentFlag) return bRentFlag - aRentFlag;
      if (ca.rentAmount !== cb.rentAmount) return cb.rentAmount - ca.rentAmount;
    } else if (sortBy === "rent_asc") {
      const aRentFlag = ca.isRenter || ca.rentAmount > 0 ? 1 : 0;
      const bRentFlag = cb.isRenter || cb.rentAmount > 0 ? 1 : 0;
      if (aRentFlag !== bRentFlag) return bRentFlag - aRentFlag;
      if (ca.rentAmount !== cb.rentAmount) return ca.rentAmount - cb.rentAmount;
    } else if (sortBy === "debt_desc") {
      const aDebtFlag = ca.hasDebt || ca.debtAmount > 0 ? 1 : 0;
      const bDebtFlag = cb.hasDebt || cb.debtAmount > 0 ? 1 : 0;
      if (aDebtFlag !== bDebtFlag) return bDebtFlag - aDebtFlag;
      if (ca.debtAmount !== cb.debtAmount) return cb.debtAmount - ca.debtAmount;
    } else if (sortBy === "debt_asc") {
      const aDebtFlag = ca.hasDebt || ca.debtAmount > 0 ? 1 : 0;
      const bDebtFlag = cb.hasDebt || cb.debtAmount > 0 ? 1 : 0;
      if (aDebtFlag !== bDebtFlag) return bDebtFlag - aDebtFlag;
      if (ca.debtAmount !== cb.debtAmount) return ca.debtAmount - cb.debtAmount;
    } else if (sortBy === "income_asc") {
      if (ca.totalHouseholdIncome !== cb.totalHouseholdIncome) {
        return ca.totalHouseholdIncome - cb.totalHouseholdIncome;
      }
    } else if (sortBy === "income_desc") {
      if (ca.totalHouseholdIncome !== cb.totalHouseholdIncome) {
        return cb.totalHouseholdIncome - ca.totalHouseholdIncome;
      }
    } else if (sortBy === "household_desc") {
      if (ca.householdSize !== cb.householdSize) {
        return cb.householdSize - ca.householdSize;
      }
    } else if (sortBy === "household_asc") {
      if (ca.householdSize !== cb.householdSize) {
        return ca.householdSize - cb.householdSize;
      }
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
    const search = (searchParams.get("search") || "").trim();
    const type = searchParams.get("type") || "all"; // "all" | "general" | "detayli" | "matbu" | "komur"
    const sortBy = searchParams.get("sortBy") || "date_desc";
    const page = Math.max(parseInt(searchParams.get("page") || "1", 10), 1);
    const limit = Math.max(parseInt(searchParams.get("limit") || "50", 10), 1);

    const query: any = {};
    if (type === "detayli" || type === "matbu" || type === "komur") {
      query.petitionType = type;
    } else if (type === "general") {
      query.petitionType = { $in: ["detayli", "matbu"] };
    }

    const encryptedMode = isEncryptionEnabled();
    const isCustomCoalSort =
      type === "komur" ||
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
      { $group: { _id: "$petitionType", count: { $sum: 1 } } },
    ]);
    const thresholdPromise = SystemSetting.findOne({ key: "povertyThreshold" }).lean();

    if (search || isCustomCoalSort) {
      const [rawMatched, typeCounts, thresholdDoc] = await Promise.all([
        Petition.find(query)
          .select("-contentCompressed")
          .populate("createdBy", "name email title")
          .populate("updatedBy", "name email")
          .sort(sortOptions)
          .lean(),
        statsPromise,
        thresholdPromise,
      ]);

      const rawT = Number((thresholdDoc as any)?.value);
      const povertyThreshold =
        Number.isFinite(rawT) && rawT >= 0 ? rawT : DEFAULT_POVERTY_THRESHOLD;

      const normalizedDocs = rawMatched.map((doc: any) => ({
        ...doc,
        coalData: doc.petitionType === "komur" || doc.coalData ? getDocCoalData(doc) : null,
      }));

      let filteredDocs = normalizedDocs;
      if (search) {
        const normSearch = normalizeTurkish(search.replace(/\s+/g, " "));
        const normTokens = normSearch.split(/\s+/).filter(Boolean);

        filteredDocs = normalizedDocs.filter((doc: any) => {
          const cd = doc.coalData;
          const extraStr = cd
            ? [
                cd.phone,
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
      if (isCustomCoalSort && sortBy !== "date_desc") {
        ranked = sortCoalDocs(filteredDocs, sortBy);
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
        ranked = sortCoalDocs(filteredDocs, sortBy);
      }

      const totalMatched = ranked.length;
      const skip = (page - 1) * limit;
      const petitions = ranked.slice(skip, skip + limit);

      const detayliCount = typeCounts.find((c: any) => c._id === "detayli")?.count || 0;
      const matbuCount = typeCounts.find((c: any) => c._id === "matbu")?.count || 0;
      const komurCount = typeCounts.find((c: any) => c._id === "komur")?.count || 0;
      const totalCount = detayliCount + matbuCount + komurCount;

      return NextResponse.json({
        petitions,
        povertyThreshold,
        pagination: {
          page,
          limit,
          totalRecords: totalMatched,
          totalPages: Math.ceil(totalMatched / limit) || 1,
        },
        stats: { totalCount, detayliCount, matbuCount, komurCount },
      });
    }

    const skip = (page - 1) * limit;
    const [pagePetitions, matchedCount, typeCounts, thresholdDoc] = await Promise.all([
      Petition.find(query)
        .select("-contentCompressed")
        .populate("createdBy", "name email title")
        .populate("updatedBy", "name email")
        .sort(sortOptions)
        .skip(skip)
        .limit(limit)
        .lean(),
      Petition.countDocuments(query),
      statsPromise,
      thresholdPromise,
    ]);

    const rawT = Number((thresholdDoc as any)?.value);
    const povertyThreshold =
      Number.isFinite(rawT) && rawT >= 0 ? rawT : DEFAULT_POVERTY_THRESHOLD;

    const petitions = pagePetitions.map((doc: any) => ({
      ...doc,
      coalData: doc.petitionType === "komur" || doc.coalData ? getDocCoalData(doc) : null,
    }));

    const detayliCount = typeCounts.find((c: any) => c._id === "detayli")?.count || 0;
    const matbuCount = typeCounts.find((c: any) => c._id === "matbu")?.count || 0;
    const komurCount = typeCounts.find((c: any) => c._id === "komur")?.count || 0;
    const totalCount = detayliCount + matbuCount + komurCount;

    return NextResponse.json({
      petitions,
      povertyThreshold,
      pagination: {
        page,
        limit,
        totalRecords: matchedCount,
        totalPages: Math.ceil(matchedCount / limit) || 1,
      },
      stats: {
        totalCount,
        detayliCount,
        matbuCount,
        komurCount,
      },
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

    await dbConnect();

    const rawBuffer = Buffer.from(htmlContent, "utf8");
    const contentCompressed = gzipSync(rawBuffer);

    const created = await Petition.create({
      petitionType,
      citizenName,
      tcNo,
      subject,
      coalData,
      contentCompressed,
      originalSize: rawBuffer.length,
      createdBy: (session.user as any).id,
    });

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
