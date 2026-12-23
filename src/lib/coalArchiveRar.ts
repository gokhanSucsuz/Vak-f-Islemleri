import JSZip from "jszip";
import * as XLSX from "xlsx";
import { buildPetitionDocxBlob } from "@/lib/petitionDocx";
import { formatStaffDisplayName } from "@/lib/staffIdentity";

export interface CoalArchiveExportItem {
  _id: string;
  citizenName: string;
  tcNo: string;
  subject?: string;
  htmlContent: string;
  createdAt?: string | Date;
  archiveYear?: number | null;
  archivedAt?: string | Date | null;
  archiveLabel?: string;
  createdBy?: {
    name?: string;
    title?: string;
    role?: string;
    email?: string;
  } | null;
  coalData?: {
    householdNo?: string;
    householdSize?: number;
    totalHouseholdIncome?: number;
    perCapitaIncome?: number;
    isRenter?: boolean;
    housingStatus?: string;
    rentAmount?: number;
    hasDebt?: boolean;
    debtAmount?: number;
    debtDescription?: string;
    phone?: string;
    address?: string;
    neighborhood?: string;
    householdNotes?: string;
  } | null;
}

function sanitizeFileSegment(raw: string, fallback = "Dilekce"): string {
  const cleaned = String(raw || "")
    .normalize("NFKC")
    .replace(/[\\/:*?"<>|\r\n\t]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 64);
  return cleaned || fallback;
}

function formatDateTR(input?: string | Date | null): string {
  if (!input) return "";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(
    2,
    "0"
  )}.${d.getFullYear()}`;
}

export async function downloadCoalPetitionsAsRar(params: {
  petitions: CoalArchiveExportItem[];
  povertyThreshold: number;
  fileBaseName: string;
  groupByYear?: boolean;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ exportedCount: number; fileName: string }> {
  const { petitions, povertyThreshold, fileBaseName, groupByYear = false, onProgress } = params;
  if (!petitions.length) {
    throw new Error("İndirilecek kömür dilekçesi bulunamadı.");
  }

  let cachedLogoBytes: Uint8Array | null = null;
  try {
    const logoRes = await fetch("/logo-vakif.jpg");
    if (logoRes.ok) {
      cachedLogoBytes = new Uint8Array(await logoRes.arrayBuffer());
    }
  } catch {
    cachedLogoBytes = null;
  }

  const zip = new JSZip();
  const usedPaths = new Set<string>();
  const summaryRows: Array<Record<string, string | number>> = [];
  const total = petitions.length;

  for (let i = 0; i < total; i++) {
    const item = petitions[i];
    const cd = item.coalData || {};
    const seq = String(i + 1).padStart(Math.max(3, String(total).length), "0");
    const safeName = sanitizeFileSegment(item.citizenName, "Vatandas");
    const safeTc = sanitizeFileSegment(item.tcNo || "", "TC");
    const householdPart = cd.householdNo
      ? `_Hane${sanitizeFileSegment(cd.householdNo, "")}`
      : "";
    const yearFolder =
      groupByYear
        ? `${item.archiveYear || (item.createdAt ? new Date(item.createdAt).getFullYear() : new Date().getFullYear())}/`
        : "";

    let candidatePath = `${yearFolder}${seq}_${safeName}_${safeTc}${householdPart}.docx`;
    let dupCounter = 2;
    while (usedPaths.has(candidatePath)) {
      candidatePath = `${yearFolder}${seq}_${safeName}_${safeTc}${householdPart}_${dupCounter}.docx`;
      dupCounter++;
    }
    usedPaths.add(candidatePath);

    const html =
      item.htmlContent && item.htmlContent.trim()
        ? item.htmlContent
        : `<p><strong>${item.citizenName}</strong> (${item.tcNo})</p><p>${item.subject || "KÖMÜR YARDIMI"}</p>`;

    const docxBlob = await buildPetitionDocxBlob(
      html,
      item.createdBy || undefined,
      cachedLogoBytes
    );
    zip.file(candidatePath, docxBlob);

    const perCapita = Number(cd.perCapitaIncome || 0);
    const isEligible = perCapita <= povertyThreshold;
    summaryRows.push({
      "Sıra": i + 1,
      "Arşiv Yılı": item.archiveYear || (item.createdAt ? new Date(item.createdAt).getFullYear() : ""),
      "Hane No": cd.householdNo || "",
      "Adı Soyadı": item.citizenName || "",
      "T.C. Kimlik No": item.tcNo || "",
      "Telefon": cd.phone || "",
      "Mahalle / Köy": cd.neighborhood || "",
      "Açık Adres": cd.address || "",
      "Kişi Sayısı": Number(cd.householdSize || 0),
      "Toplam Gelir (TL)": Number(cd.totalHouseholdIncome || 0),
      "Kişi Başı Gelir (TL)": perCapita,
      "Muhtaçlık Durumu": isEligible ? "Sınır Altında (Uygun)" : "Sınır Üstünde",
      "Konut Durumu": cd.housingStatus || (cd.isRenter ? "Kiracı" : "Ev Sahibi"),
      "Kira (TL)": Number(cd.rentAmount || 0),
      "Borç (TL)": Number(cd.debtAmount || 0),
      "Borç Açıklaması": cd.debtDescription || "",
      "Hane Notları": cd.householdNotes || "",
      "Dilekçeyi Alan Personel": formatStaffDisplayName(
        item.createdBy?.name,
        item.createdBy?.role,
        item.createdBy?.email,
        ""
      ),
      "Başvuru Tarihi": formatDateTR(item.createdAt),
      "Arşivlenme Tarihi": formatDateTR(item.archivedAt),
      "Dosya Adı": candidatePath,
    });

    if (onProgress && (i % 2 === 0 || i === total - 1)) {
      onProgress(i + 1, total);
    }
    if (i > 0 && i % 8 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const ws = XLSX.utils.json_to_sheet(summaryRows);
  ws["!cols"] = [
    { wch: 6 },
    { wch: 10 },
    { wch: 12 },
    { wch: 24 },
    { wch: 15 },
    { wch: 15 },
    { wch: 18 },
    { wch: 34 },
    { wch: 10 },
    { wch: 16 },
    { wch: 16 },
    { wch: 20 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 22 },
    { wch: 28 },
    { wch: 22 },
    { wch: 14 },
    { wch: 15 },
    { wch: 42 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Komur_Dilekceleri");
  const excelBytes = XLSX.write(wb, { bookType: "xlsx", type: "array" });
  zip.file("_Komur_Dilekceleri_Ozet_Listesi.xlsx", excelBytes);

  const archiveBlob = await zip.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  const safeBase = sanitizeFileSegment(fileBaseName, "Edirne_SYDV_Komur_Dilekceleri");
  const fileName = `${safeBase}.rar`;
  const url = URL.createObjectURL(archiveBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return { exportedCount: total, fileName };
}
