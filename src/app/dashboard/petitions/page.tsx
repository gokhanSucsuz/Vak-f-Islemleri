"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  FileText,
  FilePlus2,
  FileCheck2,
  UploadCloud,
  Search,
  X,
  Printer,
  Download,
  Save,
  Eye,
  Edit3,
  Trash2,
  CopyPlus,
  ArrowLeft,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List,
  ListOrdered,
  Undo2,
  Redo2,
  SlidersHorizontal,
  User as UserIcon,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Flame,
  Users,
  Wallet,
  Home,
  CreditCard,
  ArrowUpDown,
  Phone,
  MapPin,
  Settings,
  FileSpreadsheet,
  Lock,
} from "lucide-react";
import ModernConfirmDialog, { DialogType } from "@/components/ModernConfirmDialog";
import PaginationControls from "@/components/PaginationControls";
import {
  formatStaffDisplayName,
  formatStaffDisplayTitle,
  replaceSuperAdminLabel,
} from "@/lib/staffIdentity";

type PetitionKind = "detayli" | "matbu" | "komur";
type PetitionFilterType = "all" | "general" | PetitionKind;
type PetitionSortBy =
  | "date_desc"
  | "date_asc"
  | "name_asc"
  | "name_desc"
  | "per_capita_asc"
  | "per_capita_desc"
  | "income_asc"
  | "income_desc"
  | "rent_desc"
  | "rent_asc"
  | "debt_desc"
  | "debt_asc"
  | "household_desc"
  | "household_asc";

export interface CoalExtractedField {
  key: string;
  label: string;
  value: string;
}

export interface CoalPetitionData {
  householdSize: number;
  totalHouseholdIncome: number;
  perCapitaIncome: number;
  isRenter: boolean;
  housingStatus?: string;
  rentAmount: number;
  hasDebt: boolean;
  debtAmount: number;
  debtDescription?: string;
  phone?: string;
  address?: string;
  neighborhood?: string;
  householdNotes?: string;
  extractedFields?: CoalExtractedField[];
  extraValues?: Record<string, string>;
}

interface CoalFormState {
  householdSize: string;
  totalHouseholdIncome: string;
  housingStatus: "Ev Sahibi" | "Kiracı" | "Akraba Yanı / Kira Ödemiyor";
  rentAmount: string;
  hasDebt: boolean;
  debtAmount: string;
  debtDescription: string;
  phone: string;
  neighborhood: string;
  address: string;
  householdNotes: string;
}

const DEFAULT_COAL_FORM: CoalFormState = {
  householdSize: "1",
  totalHouseholdIncome: "0",
  housingStatus: "Ev Sahibi",
  rentAmount: "0",
  hasDebt: false,
  debtAmount: "0",
  debtDescription: "",
  phone: "",
  neighborhood: "",
  address: "",
  householdNotes: "",
};

/**
 * Gelir ve parasal alanlara yalnızca rakam ve tek bir kuruş ayracı (virgül/nokta) girilmesine izin verir.
 */
function sanitizeCurrencyInputString(raw: string): string {
  const digitsAndSep = raw.replace(/[^\d.,]/g, "");
  if (!digitsAndSep) return "";
  const firstSepIdx = digitsAndSep.search(/[.,]/);
  if (firstSepIdx === -1) {
    return digitsAndSep.replace(/^0+(\d)/, "$1");
  }
  const intPart = digitsAndSep.slice(0, firstSepIdx).replace(/^0+(\d)/, "$1") || "0";
  const fracPart = digitsAndSep
    .slice(firstSepIdx + 1)
    .replace(/[.,]/g, "")
    .slice(0, 2);
  return `${intPart},${fracPart}`;
}

function parseTurkishCurrencyInput(val: string | number | undefined | null): number {
  if (typeof val === "number" && Number.isFinite(val)) return Math.max(0, Number(val.toFixed(2)));
  if (!val) return 0;
  const str = String(val).trim();
  if (!str) return 0;
  const cleaned = str
    .replace(/[^\d,.-]/g, "")
    .replace(/\.(?=\d{3}(?:[,.]|$))/g, "")
    .replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : 0;
}

function formatCurrencyTR(amount: number | undefined | null): string {
  const num = typeof amount === "number" && Number.isFinite(amount) ? amount : 0;
  return num.toLocaleString("tr-TR", {
    minimumFractionDigits: num % 1 !== 0 ? 2 : 0,
    maximumFractionDigits: 2,
  });
}

function formatDateDotTR(dateInput: Date | string | undefined | null): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = isNaN(d.getTime()) ? new Date() : d;
  return `${String(valid.getDate()).padStart(2, "0")}.${String(valid.getMonth() + 1).padStart(
    2,
    "0"
  )}.${valid.getFullYear()}`;
}

function isMatbuLike(type?: PetitionKind | string): boolean {
  return type === "matbu" || type === "komur";
}

function getPetitionTypeLabel(type?: PetitionKind | string, full = false): string {
  if (type === "komur") return full ? "Kömür Yardımı Dilekçesi" : "Kömür Matbu";
  if (type === "matbu") return full ? "Matbu Dilekçe" : "Matbu";
  return full ? "Detaylı Dilekçe" : "Detaylı";
}

interface TemplateInfo {
  _id: string;
  type: PetitionKind;
  fileName: string;
  fileSize: number;
  htmlContent: string;
  uploadedBy?: { name: string; email: string };
  updatedAt: string;
}

interface PetitionRecord {
  _id: string;
  petitionType: PetitionKind;
  citizenName: string;
  tcNo: string;
  subject?: string;
  coalData?: CoalPetitionData | null;
  originalSize?: number;
  createdBy?: { _id: string; name: string; email: string; title?: string };
  updatedBy?: { _id: string; name: string; email: string };
  createdAt: string;
  updatedAt: string;
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean || !text) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    const regex = new RegExp(`(${escaped})`, "gi");
    const parts = text.split(regex);
    if (parts.length === 1) return text;
    return parts.map((part, i) =>
      i % 2 === 1 ? (
        <mark key={i} className="bg-amber-200/90 text-slate-950 font-bold rounded px-0.5">
          {part}
        </mark>
      ) : (
        part
      )
    );
  } catch {
    return text;
  }
}

export default function PetitionsPage() {
  const { data: session } = useSession();
  const userRole = (session?.user as any)?.role;
  const userId = (session?.user as any)?.id;
  const isOnlySuperAdmin = userRole === "superadmin";
  const isAdminOrManager = userRole === "superadmin" || userRole === "manager";
  const isSuperAdmin = isAdminOrManager;

  // Templates
  const [templates, setTemplates] = useState<{
    detayli: TemplateInfo | null;
    matbu: TemplateInfo | null;
    komur: TemplateInfo | null;
  }>({ detayli: null, matbu: null, komur: null });
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [uploadingType, setUploadingType] = useState<PetitionKind | null>(null);
  const detayliInputRef = useRef<HTMLInputElement>(null);
  const matbuInputRef = useRef<HTMLInputElement>(null);
  const komurInputRef = useRef<HTMLInputElement>(null);

  // List & Search State (Varsayılan 50 kayıt, 50/100/250/500 seçenekleri)
  const [petitions, setPetitions] = useState<PetitionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<PetitionFilterType>("all");
  const [sortBy, setSortBy] = useState<PetitionSortBy>("date_desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [stats, setStats] = useState({
    totalCount: 0,
    detayliCount: 0,
    matbuCount: 0,
    komurCount: 0,
  });

  // Poverty Threshold (Güncel Kişi Başı Muhtaçlık Tutarı)
  const [povertyThreshold, setPovertyThreshold] = useState<number>(7368);
  const [thresholdDraft, setThresholdDraft] = useState<string>("7368");
  const [isEditingThreshold, setIsEditingThreshold] = useState(false);
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [exportingReport, setExportingReport] = useState<"excel" | "pdf" | null>(null);

  // Editor Workspace State (Sayfa içi Word Editörü)
  const [editorMode, setEditorMode] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorType, setEditorType] = useState<PetitionKind>("detayli");
  const [editorDateStr, setEditorDateStr] = useState<string>(() => formatDateDotTR(new Date()));
  const [citizenName, setCitizenName] = useState("");
  const [tcNo, setTcNo] = useState("");
  const [subject, setSubject] = useState("");
  const [coalForm, setCoalForm] = useState<CoalFormState>(DEFAULT_COAL_FORM);
  const [editorInitialHtml, setEditorInitialHtml] = useState("");
  const [editorStaffInfo, setEditorStaffInfo] = useState<{ name: string; title: string }>({
    name: "",
    title: "",
  });
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);

  // Preview Modal State
  const [previewPetition, setPreviewPetition] = useState<
    (PetitionRecord & { htmlContent: string }) | null
  >(null);
  const [loadingContentId, setLoadingContentId] = useState<string | null>(null);

  // Confirm Dialog
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    type: DialogType;
    onConfirm?: () => void;
    isLoading?: boolean;
  }>({ isOpen: false, title: "", message: null, type: "danger" });

  // Live per-capita calculation in Editor (Toplam Hane Geliri / Hanedeki Kişi Sayısı - Kira ve borç hesaba katılmaz)
  const computedEditorCoalMetrics = useMemo(() => {
    const householdSize = Math.max(
      1,
      parseInt(String(coalForm.householdSize || "1").replace(/\D/g, ""), 10) || 1
    );
    const totalHouseholdIncome = parseTurkishCurrencyInput(coalForm.totalHouseholdIncome);
    const perCapitaIncome = Number((totalHouseholdIncome / householdSize).toFixed(2));
    const isRenter = coalForm.housingStatus === "Kiracı";
    const rentAmount = isRenter ? parseTurkishCurrencyInput(coalForm.rentAmount) : 0;
    const debtAmount = parseTurkishCurrencyInput(coalForm.debtAmount);
    const hasDebt = Boolean(
      coalForm.hasDebt || debtAmount > 0 || coalForm.debtDescription.trim().length > 0
    );
    const isBelowThreshold = perCapitaIncome <= povertyThreshold;
    return {
      householdSize,
      totalHouseholdIncome,
      perCapitaIncome,
      rentAmount,
      isRenter,
      debtAmount,
      hasDebt,
      isBelowThreshold,
    };
  }, [coalForm, povertyThreshold]);

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  /**
   * Dilekçenin her zaman tek 1 A4 sayfasına sığmasını ve ekranda göründüğü gibi (WYSIWYG) çıktı vermesini sağlar
   */
  const recalculatePrintFit = useCallback(() => {
    if (typeof document === "undefined") return;
    const sheets = document.querySelectorAll<HTMLElement>('[data-petition-a4-sheet="true"]');
    sheets.forEach((sheetEl) => {
      sheetEl.style.removeProperty("--petition-print-zoom");
      const widthPx = sheetEl.offsetWidth;
      if (widthPx <= 0) return;
      const maxSinglePageHeightPx = widthPx * (294 / 210);
      const actualHeightPx = sheetEl.scrollHeight;
      if (actualHeightPx > maxSinglePageHeightPx + 1) {
        const zoomFactor = Math.max(
          0.62,
          Math.floor((maxSinglePageHeightPx / actualHeightPx) * 1000) / 1000
        );
        sheetEl.style.setProperty("--petition-print-zoom", String(zoomFactor));
      } else {
        sheetEl.style.setProperty("--petition-print-zoom", "1");
      }
    });
  }, []);

  useEffect(() => {
    const handleBeforePrint = () => {
      toast.dismiss();
      recalculatePrintFit();
    };
    window.addEventListener("beforeprint", handleBeforePrint);
    return () => window.removeEventListener("beforeprint", handleBeforePrint);
  }, [recalculatePrintFit]);

  const fetchTemplates = useCallback(async () => {
    try {
      const res = await fetch("/api/petitions/templates");
      if (!res.ok) return;
      const data = await res.json();
      const map: {
        detayli: TemplateInfo | null;
        matbu: TemplateInfo | null;
        komur: TemplateInfo | null;
      } = {
        detayli: null,
        matbu: null,
        komur: null,
      };
      for (const tpl of data.templates || []) {
        if (tpl.type === "detayli") map.detayli = tpl;
        if (tpl.type === "matbu") map.matbu = tpl;
        if (tpl.type === "komur") map.komur = tpl;
      }
      setTemplates(map);
    } catch {
      /* ignore */
    }
  }, []);

  const fetchPetitions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        type: typeFilter,
        sortBy,
      });
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());

      const res = await fetch(`/api/petitions?${params.toString()}`);
      if (!res.ok) throw new Error("Dilekçeler alınamadı");
      const data = await res.json();
      setPetitions(data.petitions || []);
      if (typeof data.povertyThreshold === "number") {
        setPovertyThreshold(data.povertyThreshold);
        setThresholdDraft(String(data.povertyThreshold));
      }
      setTotalPages(data.pagination?.totalPages || 1);
      setTotalRecords(data.pagination?.totalRecords || 0);
      setStats({
        totalCount: data.stats?.totalCount || 0,
        detayliCount: data.stats?.detayliCount || 0,
        matbuCount: data.stats?.matbuCount || 0,
        komurCount: data.stats?.komurCount || 0,
      });
    } catch (err: any) {
      toast.error(err.message || "Liste yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, typeFilter, sortBy, debouncedSearch]);

  useEffect(() => {
    fetchTemplates();
  }, [fetchTemplates]);

  useEffect(() => {
    fetchPetitions();
  }, [fetchPetitions]);

  const handleSavePovertyThreshold = async () => {
    const parsed = parseTurkishCurrencyInput(thresholdDraft);
    if (parsed <= 0) {
      toast.error("Lütfen geçerli bir kişi başı muhtaçlık tutarı girin.");
      return;
    }
    setSavingThreshold(true);
    try {
      const res = await fetch("/api/settings/system", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ povertyThreshold: parsed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Muhtaçlık sınırı güncellenemedi");
      const nextVal = typeof data.povertyThreshold === "number" ? data.povertyThreshold : parsed;
      setPovertyThreshold(nextVal);
      setThresholdDraft(String(nextVal));
      setIsEditingThreshold(false);
      toast.success(
        `Güncel kişi başı muhtaçlık sınırı ${formatCurrencyTR(nextVal)} ₺ olarak kaydedildi.`
      );
    } catch (err: any) {
      toast.error(err.message || "Güncelleme başarısız");
    } finally {
      setSavingThreshold(false);
    }
  };

  /**
   * Hücrenin en az 3 satır genişliğinde (boş olsa bile 3 satır) görünmesini garanti eder
   */
  const enforceCellMinLines = (cell: HTMLElement, minLines = 3) => {
    if (cell.querySelector("table")) return;
    cell.style.minHeight = minLines >= 3 ? "44pt" : "28pt";
    // Mevcut padding boş satırlarını temizle, gerçek içerik satırlarını koru
    Array.from(cell.querySelectorAll<HTMLElement>('p[data-pad-line="true"]')).forEach((p) =>
      p.remove()
    );
    const existingPs = Array.from(cell.querySelectorAll("p"));
    if (existingPs.length === 0) {
      const rawText = (cell.textContent || "").replace(/\u00a0/g, " ").trim();
      if (rawText) {
        cell.innerHTML = `<p style="font-weight:normal;">${cell.innerHTML}</p>`;
      } else {
        cell.innerHTML = "";
      }
    }
    const currentPs = Array.from(cell.querySelectorAll("p"));
    const needed = Math.max(0, minLines - currentPs.length);
    for (let i = 0; i < needed; i++) {
      const padP = cell.ownerDocument.createElement("p");
      padP.setAttribute("data-pad-line", "true");
      padP.innerHTML = "&nbsp;";
      cell.appendChild(padP);
    }
  };

  // Sync editor initial HTML whenever editor opens
  useEffect(() => {
    if (editorMode && editorRef.current) {
      editorRef.current.innerHTML = editorInitialHtml || "<p></p>";
      syncLiveFieldsToEditor(citizenName, tcNo, subject, editorDateStr);
      if (editorType === "komur") {
        syncCoalFieldsToEditor(coalForm, editorDateStr);
      }
      requestAnimationFrame(() => recalculatePrintFit());
    }
  }, [editorMode, editorInitialHtml, recalculatePrintFit]);

  useEffect(() => {
    if (previewPetition) {
      requestAnimationFrame(() => recalculatePrintFit());
    }
  }, [previewPetition, recalculatePrintFit]);

  const exitEditorMode = useCallback(() => {
    if (editorRef.current) {
      editorRef.current.innerHTML = "";
    }
    setEditorMode(false);
    setEditingId(null);
    setPreviewPetition(null);
    setEditorInitialHtml("");
    setCoalForm(DEFAULT_COAL_FORM);
  }, []);

  useEffect(() => {
    if (!editorMode) return;
    if (typeof window !== "undefined" && !window.history.state?.petitionEditor) {
      window.history.pushState({ petitionEditor: true }, "");
    }
    const onPopState = () => {
      exitEditorMode();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, [editorMode, exitEditorMode]);

  const handleUploadTemplate = async (type: PetitionKind, file?: File) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".docx")) {
      toast.error("Lütfen yalnızca .docx uzantılı Word dosyası seçin.");
      return;
    }

    setUploadingType(type);
    try {
      const fd = new FormData();
      fd.append("type", type);
      fd.append("file", file);

      const res = await fetch("/api/petitions/templates", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Şablon yüklenemedi");

      toast.success(`${getPetitionTypeLabel(type, true)} şablonu başarıyla yüklendi.`);
      fetchTemplates();
    } catch (err: any) {
      toast.error(err.message || "Şablon yükleme hatası");
    } finally {
      setUploadingType(null);
      if (detayliInputRef.current) detayliInputRef.current.value = "";
      if (matbuInputRef.current) matbuInputRef.current.value = "";
      if (komurInputRef.current) komurInputRef.current.value = "";
    }
  };

  const normalizePetitionTableHtml = (
    html: string,
    type?: PetitionKind
  ): string => {
    if (typeof window === "undefined" || !html) return html;
    const isCoal = type === "komur";
    const isStrictBorderlessMatbu = type === "matbu";
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");

      // Tablo üstten 1 satır boşluk (14pt)
      doc.querySelectorAll<HTMLElement>("table").forEach((tbl) => {
        tbl.style.marginTop = "14pt";
        if (isCoal) {
          tbl.setAttribute("data-coal-table", "true");
        }
      });

      doc.querySelectorAll<HTMLElement>("tr").forEach((tr) => {
        tr.style.removeProperty("height");
        if (!tr.getAttribute("style")?.trim()) tr.removeAttribute("style");
      });

      doc.querySelectorAll<HTMLElement>("td, th").forEach((cell) => {
        cell.style.removeProperty("height");
        const parentTable = cell.closest("table");
        const tableIsBorderless =
          isStrictBorderlessMatbu ||
          (!isCoal &&
            (parentTable?.getAttribute("data-borderless") === "true" ||
              cell.style.border === "none" ||
              cell.style.borderStyle === "none"));

        if (tableIsBorderless) {
          cell.style.border = "none";
        } else {
          cell.style.border = "1.5px solid #000";
        }
        if (!cell.getAttribute("style")?.trim()) cell.removeAttribute("style");
        const paragraphs = Array.from(cell.querySelectorAll("p"));
        if (paragraphs.length > 0) {
          const nonEmpty = paragraphs.filter(
            (p) => (p.textContent || "").replace(/\u00a0/g, " ").trim().length > 0
          );
          if (nonEmpty.length === 0) {
            cell.innerHTML = "<p>&nbsp;</p>";
          } else {
            paragraphs.forEach((p) => {
              if (
                (p.textContent || "").replace(/\u00a0/g, " ").trim().length === 0 &&
                p.getAttribute("data-pad-line") !== "true"
              ) {
                p.remove();
              }
            });
          }
        }
      });

      if (!isStrictBorderlessMatbu) {
        doc.querySelectorAll<HTMLElement>("table").forEach((tbl) => {
          tbl.removeAttribute("data-borderless");
        });

        const isCellEmpty = (cell: HTMLElement) =>
          (cell.textContent || "").replace(/\u00a0/g, " ").trim().length === 0 &&
          !cell.querySelector("table");

        const fillEmptyCellLines = (cell: HTMLElement, count: number) => {
          cell.innerHTML = Array.from(
            { length: count },
            (_, idx) => `<p${idx > 0 ? ' data-pad-line="true"' : ""}>&nbsp;</p>`
          ).join("");
        };

        const ensureTrailingBlankLines = (cell: HTMLElement, totalLines: number) => {
          const allPs = Array.from(cell.querySelectorAll("p"));
          for (let k = allPs.length; k < totalLines; k++) {
            const p = doc.createElement("p");
            p.setAttribute("data-pad-line", "true");
            p.innerHTML = "&nbsp;";
            cell.appendChild(p);
          }
        };

        // Kömür dilekçesinde HANE BİLGİLERİ satırı tabloda yoksa İMZA satırından hemen önce otomatik ekle
        if (isCoal) {
          const firstTable = doc.querySelector("table");
          if (firstTable) {
            const rows = Array.from(firstTable.querySelectorAll("tr"));
            const hasHaneBilgileriRow = rows.some((r) =>
              /HANE\s*B[İI]LG[İI]LER[İI]|HANE\s*AÇIKLAMA|ÖZEL\s*B[İI]LG[İI]/i.test(
                (r.textContent || "").toLocaleUpperCase("tr-TR")
              )
            );
            if (!hasHaneBilgileriRow && rows.length > 0) {
              const newTr = doc.createElement("tr");
              const sampleRow = rows[0];
              const sampleCells = Array.from(sampleRow.children).filter(
                (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
              );
              const labelTd = doc.createElement("td");
              labelTd.style.border = "1.5px solid #000";
              labelTd.style.padding = "5pt 7pt";
              labelTd.style.verticalAlign = "middle";
              if (sampleCells[0]?.style.width) {
                labelTd.style.width = sampleCells[0].style.width;
              }
              labelTd.innerHTML = `<p><span style="font-weight:bold;">HANE BİLGİLERİ</span></p>`;

              const valTd = doc.createElement("td");
              valTd.setAttribute("data-value-cell", "true");
              valTd.style.border = "1.5px solid #000";
              valTd.style.padding = "5pt 7pt";
              valTd.style.verticalAlign = "middle";
              if (sampleCells.length > 2) {
                valTd.setAttribute("colspan", String(sampleCells.length - 1));
              } else if (sampleCells[1]?.style.width) {
                valTd.style.width = sampleCells[1].style.width;
              }
              valTd.innerHTML = `<p><span data-live-field="coal_householdNotes" style="font-weight:normal;">&nbsp;</span></p><p data-pad-line="true">&nbsp;</p><p data-pad-line="true">&nbsp;</p>`;

              newTr.appendChild(labelTd);
              newTr.appendChild(valTd);

              const imzaRow = rows.find((r) =>
                /\b[İI]MZA\b/.test((r.textContent || "").toLocaleUpperCase("tr-TR"))
              );
              if (imzaRow && imzaRow.parentElement) {
                imzaRow.parentElement.insertBefore(newTr, imzaRow);
              } else {
                const tbody = firstTable.querySelector("tbody") || firstTable;
                tbody.appendChild(newTr);
              }
            }
          }
        }

        doc.querySelectorAll<HTMLTableRowElement>("tr").forEach((tr) => {
          const cells = Array.from(tr.children).filter(
            (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
          );
          cells.forEach((cell, idx) => {
            const txt = (cell.textContent || "")
              .replace(/\u00a0/g, " ")
              .trim()
              .toLocaleUpperCase("tr-TR");
            if (!txt) return;

            let targetLines = isCoal ? 3 : 0;
            if (/MEDEN[İI]\s*HAL[İI]|ÇOCUKLARI|SOSYAL\s*DURUMU/.test(txt)) {
              targetLines = Math.max(targetLines, isCoal ? 3 : 6);
            } else if (/\bADRES[İI]?\b|\b[İI]MZA\b|HANE\s*B[İI]LG[İI]LER[İI]/.test(txt)) {
              targetLines = Math.max(targetLines, 3);
            }
            if (!targetLines) return;

            const nextCell = cells[idx + 1];
            if (nextCell && isCellEmpty(nextCell)) {
              fillEmptyCellLines(nextCell, targetLines);
              return;
            }

            if (cells.length === 1) {
              const nextTr = tr.nextElementSibling as HTMLTableRowElement | null;
              if (nextTr) {
                const nextRowCells = Array.from(nextTr.children).filter(
                  (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
                );
                if (nextRowCells.length > 0 && nextRowCells.every(isCellEmpty)) {
                  nextRowCells.forEach((nc) => fillEmptyCellLines(nc, targetLines));
                  return;
                }
              }
            }
          });

          // Kömür dilekçesinde her satır en az 3 satır boş genişlikte; detaylı dilekçede en az 2 (imza 3) satır
          const rowText = (tr.textContent || "")
            .replace(/\u00a0/g, " ")
            .trim()
            .toLocaleUpperCase("tr-TR");
          const isImzaRow = /\b[İI]MZA\b/.test(rowText);
          const minRowLines = isCoal ? 3 : isImzaRow ? 3 : 2;
          cells.forEach((cell, cIdx) => {
            if (cell.querySelector("table")) return;
            cell.style.minHeight = minRowLines >= 3 ? "44pt" : "28pt";
            if (cIdx > 0 || cells.length === 1) {
              cell.setAttribute("data-value-cell", "true");
              cell.style.fontWeight = "normal";
              // Değer hücresindeki tüm yazılar kalın olmayan büyük harf olsun
              cell.querySelectorAll<HTMLElement>("strong, b").forEach((bEl) => {
                bEl.style.fontWeight = "normal";
              });
              cell.querySelectorAll<HTMLElement>("span, p").forEach((sEl) => {
                sEl.style.fontWeight = "normal";
              });
            }
            if (isCellEmpty(cell)) {
              fillEmptyCellLines(cell, minRowLines);
            } else if (cIdx > 0 || cells.length === 1 || isCoal) {
              ensureTrailingBlankLines(cell, minRowLines);
            }
          });
        });
      }

      if (!isStrictBorderlessMatbu) {
        doc.querySelectorAll<HTMLElement>("p, div").forEach((el) => {
          if (el.querySelector("p, div, table")) return;
          const rawTxt = (el.textContent || "").replace(/[\u00a0\u2003\u2002]/g, " ").trim();
          if (/muhtaçlığım\s+nedeniyle/i.test(rawTxt)) {
            const lowerSentence =
              rawTxt.charAt(0).toLocaleUpperCase("tr-TR") +
              rawTxt
                .slice(1)
                .toLocaleLowerCase("tr-TR")
                .replace(/\bvakfınızca\b/g, "Vakfınızca")
                .replace(/\bkanun\b/g, "Kanun");
            const formattedHtml = lowerSentence.replace(
              /(\d{2}\.\d{2}\.\d{4})/,
              '<span data-petition-date="true" style="font-weight:normal;">$1</span>'
            );
            el.innerHTML = formattedHtml;
            el.style.fontSize = "9pt";
            el.style.fontWeight = "normal";
            el.style.marginTop = "12pt";
            el.style.marginBottom = "14pt";
            el.style.lineHeight = "1.35";
          }
        });
      }

      if (isMatbuLike(type)) {
        doc.querySelectorAll<HTMLElement>("div, p, h1, h2, h3").forEach((div) => {
          const t = (div.textContent || "").toLocaleUpperCase("tr-TR");
          if (
            (t.includes("SOSYAL YARDIMLAŞMA VE DAYANIŞMA") || t.includes("BAŞKANLIĞINA")) &&
            (t.includes("EDİRNE") || t.includes("VAKFI")) &&
            !div.querySelector("table")
          ) {
            if (div.parentElement && div.parentElement.getAttribute("data-matbu-title") === "true") {
              return;
            }
            div.style.marginTop = "12pt";
            div.style.marginBottom = "14pt";
            div.style.marginLeft = "auto";
            div.style.marginRight = "auto";
            div.setAttribute("data-matbu-title", "true");
          }
        });

        if (isStrictBorderlessMatbu) {
          doc.querySelectorAll<HTMLElement>("table").forEach((tbl) => {
            tbl.setAttribute("data-borderless", "true");
            tbl.style.border = "none";
            tbl.style.marginTop = "14pt";
          });
        }

        doc.querySelectorAll<HTMLElement>("p, td, th").forEach((el) => {
          if (el.querySelector("p, table")) return;
          const txt = (el.textContent || "").replace(/\u00a0/g, " ").trim();
          if (!txt) return;
          if (/BAŞKANLIĞINA|^EDİRNE$/i.test(txt)) return;

          if (/bilgilerinize\s+arz\s+ederim/i.test(txt)) {
            el.innerHTML = el.innerHTML.replace(/^(?:&emsp;|&ensp;|&nbsp;|\u00a0|\u2003|\s)+/gi, "");
            el.style.textIndent = "35.4pt";
            el.style.marginLeft = "0";
            el.style.paddingLeft = "0";
            el.style.marginBottom = isCoal ? "24pt" : "72pt";
          } else if (/(talep|arz\s*ederim|arz\s*olunur|\barz\b)/i.test(txt)) {
            el.innerHTML = el.innerHTML.replace(/^(?:&emsp;|&ensp;|&nbsp;|\u00a0|\u2003|\s)+/gi, "");
            el.style.textIndent = "35.4pt";
            el.style.marginLeft = "0";
            el.style.paddingLeft = "0";
          }

          const boldLabelMatch = txt.match(
            /^(Ad[ıi]\s*Soyad[ıi]|T\.?\s*C\.?\s*Kimlik\s*(?:No|Numaras[ıi])?)\s*:\s*(.*)$/i
          );
          if (boldLabelMatch && el.tagName.toLowerCase() === "p") {
            const label = boldLabelMatch[1].trim();
            const liveSpan = el.querySelector<HTMLElement>("[data-live-field]");
            if (liveSpan) {
              liveSpan.style.fontWeight = "normal";
              el.innerHTML = `<strong>${label}:</strong> ${liveSpan.outerHTML}`;
            } else {
              const rest = (boldLabelMatch[2] || "\u00a0").toLocaleUpperCase("tr-TR");
              el.innerHTML = `<strong>${label}:</strong> <span style="font-weight: normal;">${rest}</span>`;
            }
          }
        });
      }

      return doc.body.innerHTML;
    } catch {
      return html;
    }
  };

  const applyPetitionDateToHtml = (
    rawHtml: string,
    targetDate: Date,
    isNewApplication: boolean
  ): string => {
    if (!rawHtml) return "<p></p>";
    const dateStr = formatDateDotTR(targetDate);
    const dateSpan = `<span data-petition-date="true" style="font-weight:normal;">${dateStr}</span>`;

    let html = replaceSuperAdminLabel(rawHtml)
      .replace(
        /\(\s*(?:<[^>]+>\s*)*tar[iİıI]h(?:\s*<[^>]+>)*\s*\)|\[\s*(?:<[^>]+>\s*)*tar[iİıI]h(?:\s*<[^>]+>)*\s*\]|\{\{\s*(?:<[^>]+>\s*)*tar[iİıI]h(?:\s*<[^>]+>)*\s*\}\}/gi,
        dateSpan
      )
      .replace(
        /(?:[.…]|\s|<[^>]+>){2,}\/(?:[.…]|\s|<[^>]+>){2,}\/\s*(?:<[^>]+>\s*)*20\d{2}/g,
        dateSpan
      );

    if (typeof window === "undefined") return html;
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      doc.querySelectorAll<HTMLElement>('[data-petition-date="true"]').forEach((el) => {
        el.textContent = dateStr;
        el.style.fontWeight = "normal";
      });

      const firstTable = doc.querySelector("table");
      if (firstTable) {
        // Tablo üstten 1 satır boşluk
        (firstTable as HTMLElement).style.marginTop = "14pt";
      }

      doc.querySelectorAll<HTMLElement>("p, div").forEach((el) => {
        const isBeforeTable =
          !firstTable ||
          Boolean(el.compareDocumentPosition(firstTable) & Node.DOCUMENT_POSITION_FOLLOWING);

        if (isBeforeTable && !el.contains(firstTable)) {
          const rawCheck = (el.textContent || "").replace(/[\u00a0\u2003\u2002]/g, " ").trim();
          if (!rawCheck && !el.querySelector("img, table")) {
            el.remove();
            return;
          }
          const rawUpper = rawCheck.toLocaleUpperCase("tr-TR");
          const isTitleElement =
            el.hasAttribute("data-matbu-title") ||
            el.style.width === "fit-content" ||
            ((rawUpper.includes("SOSYAL YARDIMLAŞMA VE DAYANIŞMA") || rawUpper.includes("BAŞKANLIĞINA")) &&
              (rawUpper.includes("EDİRNE") || rawUpper.includes("VAKFI")));

          if (isTitleElement) {
            el.style.marginTop = "12pt";
            el.style.marginBottom = "14pt";
            el.style.marginLeft = "auto";
            el.style.marginRight = "auto";
            el.style.lineHeight = "1.2";
            el.setAttribute("data-matbu-title", "true");
          } else if (el.tagName === "P") {
            el.style.marginTop = "0";
            el.style.marginBottom = "0";
            el.style.lineHeight = "1.25";
          }
        }

        if (el.querySelector("p, div, table")) return;
        const txt = (el.textContent || "").replace(/[\u00a0\u2003\u2002]/g, " ").trim();
        if (!txt) return;

        if (/[.…]{2,}\s*[./]\s*[.…]{2,}\s*[./]\s*20\d{2}/.test(txt)) {
          const replaced = txt.replace(
            /[.…]{2,}\s*[./]\s*[.…]{2,}\s*[./]\s*20\d{2}/g,
            dateStr
          );
          el.innerHTML = `<span data-petition-date="true" style="font-weight:normal;">${replaced}</span>`;
          return;
        }

        if (isNewApplication && /\d{2}[./]\d{2}[./]20\d{2}/.test(txt)) {
          if (/^\d{2}[./]\d{2}[./]20\d{2}$/.test(txt)) {
            el.innerHTML = `<span data-petition-date="true" style="font-weight:normal;">${dateStr}</span>`;
          } else if (isBeforeTable) {
            el.innerHTML = el.innerHTML.replace(/\d{2}[./]\d{2}[./]20\d{2}/g, dateStr);
          }
        }
      });

      return doc.body.innerHTML;
    } catch {
      return html;
    }
  };

  const coalDataToFormState = (cd?: CoalPetitionData | null): CoalFormState => {
    if (!cd) return DEFAULT_COAL_FORM;
    const housingStatus: CoalFormState["housingStatus"] = cd.isRenter
      ? "Kiracı"
      : cd.housingStatus === "Akraba Yanı / Kira Ödemiyor"
        ? "Akraba Yanı / Kira Ödemiyor"
        : "Ev Sahibi";
    return {
      householdSize: String(Math.max(1, cd.householdSize || 1)),
      totalHouseholdIncome: String(cd.totalHouseholdIncome ?? 0),
      housingStatus,
      rentAmount: housingStatus === "Kiracı" ? String(cd.rentAmount ?? 0) : "0",
      hasDebt: Boolean(cd.hasDebt || (cd.debtAmount ?? 0) > 0 || cd.debtDescription),
      debtAmount: String(cd.debtAmount ?? 0),
      debtDescription: (cd.debtDescription || "").toLocaleUpperCase("tr-TR"),
      phone: (cd.phone || "").replace(/\D/g, "").slice(0, 11),
      neighborhood: (cd.neighborhood || "").toLocaleUpperCase("tr-TR"),
      address: (cd.address || "").toLocaleUpperCase("tr-TR"),
      householdNotes: (cd.householdNotes || "").toLocaleUpperCase("tr-TR"),
    };
  };

  /**
   * Normal kullanıcılar yalnızca kendi aldıkları dilekçeleri görüntüleyebilir ve düzenleyebilir.
   * Diğer personellerin dilekçelerine müdahale edemez ve görüntüleyemez, sadece listede görebilirler.
   */
  const canAccessPetitionRecord = (rec: Pick<PetitionRecord, "createdBy">) => {
    if (isAdminOrManager) return true;
    return String(rec.createdBy?._id || "") === String(userId || "");
  };

  const isPetitionEditable = (rec: Pick<PetitionRecord, "createdAt" | "createdBy">) => {
    if (!canAccessPetitionRecord(rec)) return false;
    if (isAdminOrManager) return true;
    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    return Date.now() - new Date(rec.createdAt).getTime() < ONE_DAY_MS;
  };

  // Şablondan Yeni Dilekçe Aç
  const handleStartFromTemplate = (type: PetitionKind) => {
    const tpl = templates[type];
    if (!tpl) {
      toast.error(
        `${getPetitionTypeLabel(type, true)} şablonu henüz yönetici tarafından yüklenmemiş.`
      );
      if (isAdminOrManager) setIsTemplateModalOpen(true);
      return;
    }

    const now = new Date();
    const currentDateDot = formatDateDotTR(now);
    setEditorDateStr(currentDateDot);

    let filledHtml = applyPetitionDateToHtml(tpl.htmlContent || "<p></p>", now, true);

    const isDirectHtmlTemplate = (tpl.fileName || "").toLowerCase().endsWith(".html");
    if (!isDirectHtmlTemplate) {
      filledHtml = filledHtml
        .replace(
          /<p[^>]*>[\s\S]*?(SOSYAL\s+YARDIMLAŞMA\s+VE\s+DAYANIŞMA\s+VAKFI\s+BAŞKANLIĞINA)[\s\S]*?<\/p>\s*<p[^>]*>[\s\S]*?(EDİRNE)[\s\S]*?<\/p>/i,
          (_m, titleText, cityText) =>
            `<div data-matbu-title="true" style="width:fit-content;margin:12pt auto 14pt auto;text-align:center;line-height:1.2;"><div style="font-weight:bold;">${titleText.trim()}</div><div style="text-align:right;font-weight:bold;">${cityText.trim()}</div></div>`
        )
        .replace(
          /<p[^>]*>[\s\S]*?(SOSYAL\s+YARDIMLAŞMA\s+VE\s+DAYANIŞMA\s+VAKFI\s+BAŞKANLIĞINA)[\s\S]*?<br\s*\/?>[\s\S]*?(EDİRNE)[\s\S]*?<\/p>/i,
          (_m, titleText, cityText) =>
            `<div data-matbu-title="true" style="width:fit-content;margin:12pt auto 14pt auto;text-align:center;line-height:1.2;"><div style="font-weight:bold;">${titleText.trim()}</div><div style="text-align:right;font-weight:bold;">${cityText.trim()}</div></div>`
        );
      filledHtml = normalizePetitionTableHtml(filledHtml, type);
    } else {
      filledHtml = normalizePetitionTableHtml(filledHtml, type);
    }

    setEditingId(null);
    setEditorType(type);
    setCitizenName("");
    setTcNo("");
    setSubject(type === "komur" ? "KÖMÜR YARDIMI" : "");
    setCoalForm(DEFAULT_COAL_FORM);
    const currentStaffName = formatStaffDisplayName(
      session?.user?.name,
      userRole,
      session?.user?.email
    );
    setEditorStaffInfo({
      name: currentStaffName,
      title: formatStaffDisplayTitle(
        (session?.user as any)?.title,
        userRole,
        currentStaffName,
        session?.user?.email
      ),
    });
    setEditorInitialHtml(filledHtml);
    setEditorMode(true);
  };

  const handleOpenPetition = async (
    record: PetitionRecord,
    action: "preview" | "edit" | "useAsTemplate"
  ) => {
    if (!canAccessPetitionRecord(record)) {
      toast.error(
        "Diğer personellerin aldığı dilekçeleri görüntüleyemez ve müdahale edemezsiniz."
      );
      return;
    }

    if (action === "edit" && !isPetitionEditable(record)) {
      toast.error(
        "Kaydedildikten 1 gün geçen dilekçeler düzenlenemez. Sadece görüntüleyebilirsiniz."
      );
      return;
    }

    setLoadingContentId(record._id);
    try {
      const res = await fetch(`/api/petitions/${record._id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Dilekçe içeriği alınamadı");

      const full = data.petition;
      const savedDate = full.createdAt ? new Date(full.createdAt) : new Date();
      const savedDateDot = formatDateDotTR(savedDate);

      if (action === "preview") {
        setPreviewPetition({
          ...full,
          htmlContent: normalizePetitionTableHtml(
            applyPetitionDateToHtml(full.htmlContent || "<p></p>", savedDate, false),
            full.petitionType
          ),
        });
      } else if (action === "edit") {
        setPreviewPetition(null);
        setEditingId(full._id);
        setEditorType(full.petitionType);
        setEditorDateStr(savedDateDot);
        setCitizenName((full.citizenName || "").toLocaleUpperCase("tr-TR"));
        setTcNo(String(full.tcNo || "").replace(/\D/g, "").slice(0, 11));
        setSubject((full.subject || "").toLocaleUpperCase("tr-TR"));
        setCoalForm(coalDataToFormState(full.coalData));
        const resolvedEditName = formatStaffDisplayName(
          full.createdBy?.name || session?.user?.name,
          full.createdBy ? undefined : userRole,
          full.createdBy?.email || session?.user?.email
        );
        setEditorStaffInfo({
          name: resolvedEditName,
          title: formatStaffDisplayTitle(
            full.createdBy?.title || (session?.user as any)?.title,
            full.createdBy ? undefined : userRole,
            resolvedEditName,
            full.createdBy?.email || session?.user?.email
          ),
        });
        setEditorInitialHtml(
          normalizePetitionTableHtml(
            applyPetitionDateToHtml(full.htmlContent || "<p></p>", savedDate, false),
            full.petitionType
          )
        );
        setEditorMode(true);
      } else if (action === "useAsTemplate") {
        const now = new Date();
        setPreviewPetition(null);
        setEditingId(null);
        setEditorType(full.petitionType);
        setEditorDateStr(formatDateDotTR(now));
        setCitizenName("");
        setTcNo("");
        setSubject(
          (full.subject || (full.petitionType === "komur" ? "KÖMÜR YARDIMI" : "")).toLocaleUpperCase(
            "tr-TR"
          )
        );
        setCoalForm(DEFAULT_COAL_FORM);
        const resolvedTplName = formatStaffDisplayName(
          session?.user?.name,
          userRole,
          session?.user?.email
        );
        setEditorStaffInfo({
          name: resolvedTplName,
          title: formatStaffDisplayTitle(
            (session?.user as any)?.title,
            userRole,
            resolvedTplName,
            session?.user?.email
          ),
        });
        setEditorInitialHtml(
          normalizePetitionTableHtml(
            applyPetitionDateToHtml(full.htmlContent || "<p></p>", now, true),
            full.petitionType
          )
        );
        setEditorMode(true);
        toast.success("Dilekçe şablon olarak açıldı. Bilgileri güncelleyip kaydedebilirsiniz.");
      }
    } catch (err: any) {
      toast.error(err.message || "İşlem başarısız");
    } finally {
      setLoadingContentId(null);
    }
  };

  const handleSetAsDefaultTemplate = async (rec: {
    _id: string;
    citizenName: string;
    petitionType: PetitionKind;
  }) => {
    setLoadingContentId(rec._id);
    try {
      const res = await fetch("/api/petitions/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "setFromPetition",
          petitionId: rec._id,
          type: rec.petitionType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Varsayılan şablon güncellenemedi");
      toast.success(
        `"${rec.citizenName}" dilekçesi ${getPetitionTypeLabel(rec.petitionType)} varsayılan şablonu olarak kaydedildi.`
      );
      await fetchTemplates();
    } catch (err: any) {
      toast.error(err.message || "İşlem başarısız");
    } finally {
      setLoadingContentId(null);
    }
  };

  /**
   * Dilekçe üzerine yazılan bilgiler koyu (bold) olmaz ve tüm harfler BÜYÜK (UPPERCASE) olarak yansır.
   * Kömür dilekçesinde her satır en az 3 satır yüksekliğini korur.
   */
  const syncLiveFieldsToEditor = (
    nameVal: string,
    tcVal: string,
    subjectVal: string,
    dateDotVal?: string
  ) => {
    const root = editorRef.current;
    if (!root) return;

    const upperName = (nameVal || "").toLocaleUpperCase("tr-TR");
    const cleanTc = (tcVal || "").replace(/\D/g, "").slice(0, 11);
    const upperSubject = (subjectVal || "").toLocaleUpperCase("tr-TR");
    const activeDate = dateDotVal || editorDateStr || formatDateDotTR(new Date());
    const minLinesForCell = editorType === "komur" ? 3 : 2;

    const normTr = (s: string) =>
      s
        .replace(/[\u00a0\u2003\u2002]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLocaleUpperCase("tr-TR");

    const getTargetCell = (cells: HTMLElement[], idx: number): HTMLElement | undefined => {
      const next = cells[idx + 1];
      if (!next) return undefined;
      if (normTr(next.textContent || "") === ":") {
        return cells[idx + 2];
      }
      return next;
    };

    // 0. "MÜRACAATÇININ ADI SOYADI" satırı
    root.querySelectorAll("tr").forEach((tr) => {
      const cells = Array.from(tr.children).filter(
        (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
      );
      cells.forEach((cell, idx) => {
        const txt = normTr(cell.textContent || "");
        if (/^(?:MÜRACAATÇININ|BAŞVURUCUNUN)\s+(?:ADI\s*SOYADI|AD\s*SOYAD)\s*:?$/.test(txt)) {
          const targetCell = getTargetCell(cells, idx);
          if (
            targetCell &&
            !targetCell.querySelector("table") &&
            !targetCell.querySelector('[data-live-field="citizenName"]')
          ) {
            targetCell.setAttribute("data-value-cell", "true");
            targetCell.style.fontWeight = "normal";
            targetCell.innerHTML = `<p style="font-weight:normal;"><span data-live-field="citizenName" style="font-weight:normal;">\u00a0</span> — <span data-live-field="tcNo" style="font-weight:normal;">\u00a0</span></p>`;
            enforceCellMinLines(targetCell, minLinesForCell);
          }
        }
      });
    });

    const ensureFieldTargets = (
      field: string,
      labelRegex: RegExp,
      inlineRegex: RegExp
    ) => {
      root.querySelectorAll("tr").forEach((tr) => {
        const cells = Array.from(tr.children).filter(
          (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
        );
        cells.forEach((cell, idx) => {
          const txt = normTr(cell.textContent || "");
          if (labelRegex.test(txt)) {
            const targetCell = getTargetCell(cells, idx);
            if (
              targetCell &&
              !targetCell.querySelector("table") &&
              !targetCell.querySelector(`[data-live-field="${field}"]`)
            ) {
              targetCell.setAttribute("data-value-cell", "true");
              targetCell.style.fontWeight = "normal";
              targetCell.innerHTML = `<p style="font-weight:normal;"><span data-live-field="${field}" style="font-weight:normal;">\u00a0</span></p>`;
              enforceCellMinLines(targetCell, minLinesForCell);
            }
          }
        });
      });

      root.querySelectorAll<HTMLElement>("p, td, th").forEach((el) => {
        if (el.querySelector("p, table")) return;
        if (el.querySelector(`[data-live-field="${field}"]`)) return;

        if (/<br\s*\/?>/i.test(el.innerHTML)) {
          const parts = el.innerHTML.split(/<br\s*\/?>/i);
          let changed = false;
          const nextParts = parts.map((partHtml) => {
            const tmp = document.createElement("div");
            tmp.innerHTML = partHtml;
            const rawLine = (tmp.textContent || "").replace(/[\u00a0\u2003\u2002]/g, " ").trim();
            const upperLine = rawLine.toLocaleUpperCase("tr-TR");
            if (inlineRegex.test(upperLine) && !tmp.querySelector(`[data-live-field="${field}"]`)) {
              const colonIdx = rawLine.indexOf(":");
              const labelPart = colonIdx >= 0 ? rawLine.slice(0, colonIdx + 1).trim() : rawLine;
              changed = true;
              return `<strong>${labelPart}</strong> <span data-live-field="${field}" style="font-weight:normal;">\u00a0</span>`;
            }
            return partHtml;
          });
          if (changed) {
            el.innerHTML = nextParts.join("<br/>");
          }
          return;
        }

        const rawTxt = (el.textContent || "").replace(/[\u00a0\u2003\u2002]/g, " ").trim();
        const upperTxt = rawTxt.toLocaleUpperCase("tr-TR");
        if (inlineRegex.test(upperTxt)) {
          const colonIdx = rawTxt.indexOf(":");
          const labelPart = colonIdx >= 0 ? rawTxt.slice(0, colonIdx + 1).trim() : rawTxt;
          el.innerHTML = `<strong>${labelPart}</strong> <span data-live-field="${field}" style="font-weight:normal;">\u00a0</span>`;
        }
      });
    };

    ensureFieldTargets(
      "citizenName",
      /^(?:ADI\s*SOYADI|AD\s*SOYAD|AD\s*-\s*SOYAD|İSİM\s*SOYİSİM|DİLEKÇE\s*SAHİBİ(?:\s*ADI\s*SOYADI)?)\s*:?$/,
      /^(?:ADI\s*SOYADI|AD\s*SOYAD|AD\s*-\s*SOYAD|İSİM\s*SOYİSİM|DİLEKÇE\s*SAHİBİ(?:\s*ADI\s*SOYADI)?)\s*:(?:[\s._…-]*)$/
    );
    ensureFieldTargets(
      "tcNo",
      /^(?:T\.?\s*C\.?\s*(?:KİMLİK)?\s*(?:NO|NUMARASI)?|T\.?\s*C\.?\s*K\.?\s*N\.?|TCKN|KİMLİK\s*(?:NO|NUMARASI))\s*:?$/,
      /^(?:T\.?\s*C\.?\s*(?:KİMLİK)?\s*(?:NO|NUMARASI)?|T\.?\s*C\.?\s*K\.?\s*N\.?|TCKN|KİMLİK\s*(?:NO|NUMARASI))\s*:(?:[\s._…-]*)$/
    );
    ensureFieldTargets(
      "subject",
      /^(?:TALEP\s*ETTİĞİ\s*YARDIM(?:\s*TÜRÜ)?|YARDIM\s*TÜRÜ|DİLEKÇE\s*KONUSU|KONU(?:SU)?|TALEP\s*KONUSU)\s*:?$/,
      /^(?:TALEP\s*ETTİĞİ\s*YARDIM(?:\s*TÜRÜ)?|YARDIM\s*TÜRÜ|DİLEKÇE\s*KONUSU|KONU(?:SU)?|TALEP\s*KONUSU)\s*:(?:[\s._…-]*)$/
    );
    ensureFieldTargets(
      "petitionDate",
      /^(?:TAR[İI]H[İI]?|BAŞVURU\s*TAR[İI]H[İI]|MÜRACAAT\s*TAR[İI]H[İI]|D[İI]LEKÇE\s*TAR[İI]H[İI])\s*:?$/,
      /^(?:TAR[İI]H[İI]?|BAŞVURU\s*TAR[İI]H[İI]|MÜRACAAT\s*TAR[İI]H[İI]|D[İI]LEKÇE\s*TAR[İI]H[İI])\s*:(?:[\s._…/\d-]*)$/
    );

    root.querySelectorAll<HTMLElement>('[data-live-field="citizenName"]').forEach((el) => {
      el.style.fontWeight = "normal";
      el.textContent = upperName || "\u00a0";
    });
    root.querySelectorAll<HTMLElement>('[data-live-field="tcNo"]').forEach((el) => {
      el.style.fontWeight = "normal";
      el.textContent = cleanTc || "\u00a0";
    });
    root.querySelectorAll<HTMLElement>('[data-live-field="subject"]').forEach((el) => {
      el.style.fontWeight = "normal";
      el.textContent = upperSubject || "\u00a0";
    });
    root.querySelectorAll<HTMLElement>('[data-live-field="petitionDate"], [data-petition-date="true"]').forEach((el) => {
      el.style.fontWeight = "normal";
      el.textContent = activeDate;
    });
  };

  // Kömür Yardımı dilekçesi özel alanlarını (ve Hane Bilgileri açıklamasını) Word şablonuyla canlı eşitle
  const syncCoalFieldsToEditor = (nextForm: CoalFormState, dateDotVal?: string) => {
    const root = editorRef.current;
    if (!root) return;

    const normTr = (s: string) =>
      s
        .replace(/[\u00a0\u2003\u2002]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLocaleUpperCase("tr-TR");

    const getTargetCell = (cells: HTMLElement[], idx: number): HTMLElement | undefined => {
      const next = cells[idx + 1];
      if (!next) return undefined;
      if (normTr(next.textContent || "") === ":") {
        return cells[idx + 2];
      }
      return next;
    };

    const bindCoalField = (
      fieldKey: string,
      labelRegex: RegExp,
      inlineRegex: RegExp,
      displayVal: string,
      isMultiline = false
    ) => {
      const upperVal = (displayVal || "").toLocaleUpperCase("tr-TR");

      root.querySelectorAll("tr").forEach((tr) => {
        const cells = Array.from(tr.children).filter(
          (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
        );
        cells.forEach((cell, idx) => {
          const txt = normTr(cell.textContent || "");
          if (labelRegex.test(txt)) {
            const targetCell = getTargetCell(cells, idx);
            if (targetCell && !targetCell.querySelector("table")) {
              targetCell.setAttribute("data-value-cell", "true");
              targetCell.style.fontWeight = "normal";
              if (!targetCell.querySelector(`[data-live-field="${fieldKey}"]`)) {
                const existingVal = (targetCell.textContent || "").replace(/\u00a0/g, " ").trim();
                if (!existingVal || /^[_.\s…-]+$/.test(existingVal)) {
                  targetCell.innerHTML = `<p style="font-weight:normal;"><span data-live-field="${fieldKey}" style="font-weight:normal;">\u00a0</span></p>`;
                }
              }
              enforceCellMinLines(targetCell, 3);
            }
          }
        });
      });

      root.querySelectorAll<HTMLElement>("p, td, th").forEach((el) => {
        if (el.querySelector("p, table")) return;
        if (el.querySelector(`[data-live-field="${fieldKey}"]`)) return;
        const rawTxt = (el.textContent || "").replace(/[\u00a0\u2003\u2002]/g, " ").trim();
        const upperTxt = rawTxt.toLocaleUpperCase("tr-TR");
        if (inlineRegex.test(upperTxt)) {
          const colonIdx = rawTxt.indexOf(":");
          const labelPart = colonIdx >= 0 ? rawTxt.slice(0, colonIdx + 1).trim() : rawTxt;
          el.innerHTML = `<strong>${labelPart}</strong> <span data-live-field="${fieldKey}" style="font-weight:normal;">\u00a0</span>`;
        }
      });

      root.querySelectorAll<HTMLElement>(`[data-live-field="${fieldKey}"]`).forEach((el) => {
        el.style.fontWeight = "normal";
        const parentCell = el.closest("td, th") as HTMLElement | null;
        if (isMultiline && parentCell) {
          const lines = upperVal
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean);
          if (lines.length <= 1) {
            el.textContent = lines[0] || "\u00a0";
            enforceCellMinLines(parentCell, 3);
          } else {
            parentCell.innerHTML = lines
              .map((line, lIdx) =>
                lIdx === 0
                  ? `<p style="font-weight:normal;"><span data-live-field="${fieldKey}" style="font-weight:normal;">${line}</span></p>`
                  : `<p style="font-weight:normal;">${line}</p>`
              )
              .join("");
            enforceCellMinLines(parentCell, 3);
          }
        } else {
          el.textContent = upperVal || "\u00a0";
          if (parentCell) {
            enforceCellMinLines(parentCell, 3);
          }
        }
      });
    };

    const hhSizeNum = Math.max(
      1,
      parseInt(String(nextForm.householdSize || "1").replace(/\D/g, ""), 10) || 1
    );
    const incomeNum = parseTurkishCurrencyInput(nextForm.totalHouseholdIncome);
    const perCapitaNum = Number((incomeNum / hhSizeNum).toFixed(2));
    const isRenter = nextForm.housingStatus === "Kiracı";
    const rentNum = isRenter ? parseTurkishCurrencyInput(nextForm.rentAmount) : 0;
    const debtNum = parseTurkishCurrencyInput(nextForm.debtAmount);

    const rentText = isRenter
      ? `KİRACI (${formatCurrencyTR(rentNum)} TL)`
      : `${nextForm.housingStatus.toLocaleUpperCase("tr-TR")} (0 TL)`;

    const debtText =
      nextForm.hasDebt || debtNum > 0 || nextForm.debtDescription.trim()
        ? [
            debtNum > 0 ? `${formatCurrencyTR(debtNum)} TL` : "VAR",
            nextForm.debtDescription.trim().toLocaleUpperCase("tr-TR"),
          ]
            .filter(Boolean)
            .join(" - ")
        : "YOK";

    bindCoalField(
      "coal_householdSize",
      /^(?:HANEDEK[İI]\s*K[İI]Ş[İI]\s*SAYISI|HANE\s*K[İI]Ş[İI]\s*SAYISI|HANE\s*NÜFUSU|HANEDE\s*YAŞAYAN\s*K[İI]Ş[İI]\s*SAYISI|A[İI]LEDEK[İI]\s*K[İI]Ş[İI]\s*SAYISI|K[İI]Ş[İI]\s*SAYISI)\s*:?$/,
      /^(?:HANEDEK[İI]\s*K[İI]Ş[İI]\s*SAYISI|HANE\s*K[İI]Ş[İI]\s*SAYISI|HANE\s*NÜFUSU|HANEDE\s*YAŞAYAN\s*K[İI]Ş[İI]\s*SAYISI|A[İI]LEDEK[İI]\s*K[İI]Ş[İI]\s*SAYISI|K[İI]Ş[İI]\s*SAYISI)\s*:(?:[\s._…-]*)$/,
      `${hhSizeNum} KİŞİ`
    );

    bindCoalField(
      "coal_totalIncome",
      /^(?:TOPLAM\s*HANE\s*GEL[İI]R[İI]|HANE\s*GEL[İI]R[İI]|HANEN[İI]N\s*TOPLAM\s*GEL[İI]R[İI]|AYLIK\s*TOPLAM\s*GEL[İI]R[İI]?|TOPLAM\s*GEL[İI]R[İI]?|AYLIK\s*GEL[İI]R[İI]?|GEL[İI]R\s*DURUMU)\s*:?$/,
      /^(?:TOPLAM\s*HANE\s*GEL[İI]R[İI]|HANE\s*GEL[İI]R[İI]|HANEN[İI]N\s*TOPLAM\s*GEL[İI]R[İI]|AYLIK\s*TOPLAM\s*GEL[İI]R[İI]?|TOPLAM\s*GEL[İI]R[İI]?|AYLIK\s*GEL[İI]R[İI]?|GEL[İI]R\s*DURUMU)\s*:(?:[\s._…-]*)$/,
      incomeNum > 0 ? `${formatCurrencyTR(incomeNum)} TL` : "0 TL"
    );

    bindCoalField(
      "coal_perCapita",
      /^(?:K[İI]Ş[İI]\s*BAŞI(?:NA\s*DÜŞEN)?\s*GEL[İI]R|K[İI]Ş[İI]\s*BAŞI\s*MUHTAÇLIK(?:\s*TUTARI)?)\s*:?$/,
      /^(?:K[İI]Ş[İI]\s*BAŞI(?:NA\s*DÜŞEN)?\s*GEL[İI]R|K[İI]Ş[İI]\s*BAŞI\s*MUHTAÇLIK(?:\s*TUTARI)?)\s*:(?:[\s._…-]*)$/,
      `${formatCurrencyTR(perCapitaNum)} TL`
    );

    bindCoalField(
      "coal_housing",
      /^(?:EV\s*DURUMU|KONUT\s*DURUMU|MÜLK[İI]YET\s*DURUMU|[İI]KAMET\s*DURUMU|EV[İI]\s*K[İI]RA\s*MI|K[İI]RA\s*DURUMU)\s*:?$/,
      /^(?:EV\s*DURUMU|KONUT\s*DURUMU|MÜLK[İI]YET\s*DURUMU|[İI]KAMET\s*DURUMU|EV[İI]\s*K[İI]RA\s*MI|K[İI]RA\s*DURUMU)\s*:(?:[\s._…-]*)$/,
      rentText
    );

    bindCoalField(
      "coal_rentAmount",
      /^(?:K[İI]RA\s*TUTARI|AYLIK\s*K[İI]RA(?:\s*TUTARI)?|K[İI]RA\s*M[İI]KTARI|K[İI]RA\s*BEDEL[İI])\s*:?$/,
      /^(?:K[İI]RA\s*TUTARI|AYLIK\s*K[İI]RA(?:\s*TUTARI)?|K[İI]RA\s*M[İI]KTARI|K[İI]RA\s*BEDEL[İI])\s*:(?:[\s._…-]*)$/,
      `${formatCurrencyTR(rentNum)} TL`
    );

    bindCoalField(
      "coal_debt",
      /^(?:BORÇ\s*DURUMU|BORÇ\s*TUTARI|TOPLAM\s*BORÇ|BORÇ\s*M[İI]KTARI|BORCU(?:\s*VAR\s*MI)?)\s*:?$/,
      /^(?:BORÇ\s*DURUMU|BORÇ\s*TUTARI|TOPLAM\s*BORÇ|BORÇ\s*M[İI]KTARI|BORCU(?:\s*VAR\s*MI)?)\s*:(?:[\s._…-]*)$/,
      debtText
    );

    bindCoalField(
      "coal_phone",
      /^(?:TELEFON(?:\s*NO|\s*NUMARASI)?|CEP\s*TELEFONU|TEL(?:\s*NO)?|[İI]LET[İI]Ş[İI]M(?:\s*NO)?|GSM)\s*:?$/,
      /^(?:TELEFON(?:\s*NO|\s*NUMARASI)?|CEP\s*TELEFONU|TEL(?:\s*NO)?|[İI]LET[İI]Ş[İI]M(?:\s*NO)?|GSM)\s*:(?:[\s._…-]*)$/,
      nextForm.phone
    );

    bindCoalField(
      "coal_neighborhood",
      /^(?:MAHALLE(?:\s*\/\s*KÖY)?|MAHALLES[İI]|KÖYÜ?)\s*:?$/,
      /^(?:MAHALLE(?:\s*\/\s*KÖY)?|MAHALLES[İI]|KÖYÜ?)\s*:(?:[\s._…-]*)$/,
      nextForm.neighborhood
    );

    bindCoalField(
      "coal_address",
      /^(?:ADRES[İI]?|AÇIK\s*ADRES[İI]?|[İI]KAMETGAH\s*ADRES[İI]?|EV\s*ADRES[İI]?)\s*:?$/,
      /^(?:ADRES[İI]?|AÇIK\s*ADRES[İI]?|[İI]KAMETGAH\s*ADRES[İI]?|EV\s*ADRES[İI]?)\s*:(?:[\s._…-]*)$/,
      [nextForm.neighborhood, nextForm.address].filter(Boolean).join(" ")
    );

    bindCoalField(
      "coal_householdNotes",
      /^(?:HANE\s*B[İI]LG[İI]LER[İI]|HANE\s*AÇIKLAMASI|HANE\s*AÇIKLAMALARI|AÇIKLAMA(?:LAR)?|ÖZEL\s*B[İI]LG[İI]LER|SOSYAL\s*DURUMU)\s*:?$/,
      /^(?:HANE\s*B[İI]LG[İI]LER[İI]|HANE\s*AÇIKLAMASI|HANE\s*AÇIKLAMALARI|AÇIKLAMA(?:LAR)?|ÖZEL\s*B[İI]LG[İI]LER)\s*:(?:[\s._…-]*)$/,
      nextForm.householdNotes,
      true
    );

    if (dateDotVal) {
      root.querySelectorAll<HTMLElement>('[data-petition-date="true"]').forEach((el) => {
        el.style.fontWeight = "normal";
        el.textContent = dateDotVal;
      });
    }

    recalculatePrintFit();
  };

  // Word şablonundaki tablo ve satırlardan tüm alanları ayrıştırarak coalData nesnesi üretir
  const extractCoalDataFromEditorDom = (): CoalPetitionData => {
    const root = editorRef.current;
    const extractedFields: CoalExtractedField[] = [];
    const extraValues: Record<string, string> = {};

    let householdSize = Math.max(
      1,
      parseInt(String(coalForm.householdSize || "1").replace(/\D/g, ""), 10) || 1
    );
    let totalHouseholdIncome = parseTurkishCurrencyInput(coalForm.totalHouseholdIncome);
    let housingStatus: string = coalForm.housingStatus;
    let isRenter = coalForm.housingStatus === "Kiracı";
    let rentAmount = isRenter ? parseTurkishCurrencyInput(coalForm.rentAmount) : 0;
    let debtAmount = parseTurkishCurrencyInput(coalForm.debtAmount);
    let debtDescription = coalForm.debtDescription.trim().toLocaleUpperCase("tr-TR");
    let hasDebt = Boolean(coalForm.hasDebt || debtAmount > 0 || debtDescription.length > 0);
    let phone = coalForm.phone.replace(/\D/g, "").slice(0, 11);
    let neighborhood = coalForm.neighborhood.trim().toLocaleUpperCase("tr-TR");
    let address = coalForm.address.trim().toLocaleUpperCase("tr-TR");
    let householdNotes = coalForm.householdNotes.trim().toLocaleUpperCase("tr-TR");

    if (root) {
      // Kaydetmeden önce değer hücrelerindeki tüm yazıların büyük harf ve kalın olmayan (normal) yapısını kesinleştir
      root.querySelectorAll<HTMLElement>('[data-value-cell="true"], [data-live-field]').forEach((el) => {
        el.style.fontWeight = "normal";
        el.querySelectorAll<HTMLElement>("strong, b").forEach((b) => {
          b.style.fontWeight = "normal";
        });
      });

      const cleanStr = (s: string) =>
        s.replace(/[\u00a0\u2003\u2002]/g, " ").replace(/\s+/g, " ").trim();

      const recordPair = (rawLabel: string, rawVal: string) => {
        const label = cleanStr(rawLabel).replace(/:$/, "").trim();
        const value = cleanStr(rawVal).toLocaleUpperCase("tr-TR");
        if (!label || label.length > 90) return;
        const key = label.toLocaleUpperCase("tr-TR");
        extraValues[key] = value;
        if (!extractedFields.some((f) => f.key === key)) {
          extractedFields.push({ key, label, value });
        }

        if (!value || /^[_.\s…-]+$/.test(value)) return;

        if (
          /HANEDEK[İI]\s*K[İI]Ş[İI]|HANE\s*K[İI]Ş[İI]|HANE\s*NÜFUSU|K[İI]Ş[İI]\s*SAYISI/.test(key) &&
          householdSize === 1
        ) {
          const n = parseInt(value.replace(/\D/g, ""), 10);
          if (n > 0 && n <= 30) householdSize = n;
        } else if (
          /(?:TOPLAM|HANE|AYLIK)\s*GEL[İI]R|GEL[İI]R\s*DURUMU/.test(key) &&
          !/K[İI]Ş[İI]\s*BAŞI/.test(key) &&
          totalHouseholdIncome === 0
        ) {
          const amt = parseTurkishCurrencyInput(value);
          if (amt > 0) totalHouseholdIncome = amt;
        } else if (/TELEFON|CEP\s*TEL|GSM|[İI]LET[İI]Ş[İI]M/.test(key) && !phone) {
          phone = value.replace(/\D/g, "").slice(0, 11);
        } else if (/MAHALLE|KÖY/.test(key) && !neighborhood) {
          neighborhood = value;
        } else if (/ADRES|[İI]KAMETGAH/.test(key) && !address) {
          address = value;
        } else if (/HANE\s*B[İI]LG[İI]LER[İI]|HANE\s*AÇIKLAMA/.test(key) && !householdNotes) {
          householdNotes = value;
        }
      };

      root.querySelectorAll("tr").forEach((tr) => {
        const cells = Array.from(tr.children).filter(
          (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
        );
        if (cells.length === 2) {
          recordPair(cells[0].textContent || "", cells[1].textContent || "");
        } else if (cells.length === 3 && cleanStr(cells[1].textContent || "") === ":") {
          recordPair(cells[0].textContent || "", cells[2].textContent || "");
        } else if (cells.length >= 4) {
          for (let i = 0; i + 1 < cells.length; i += 2) {
            recordPair(cells[i].textContent || "", cells[i + 1].textContent || "");
          }
        }
      });

      root.querySelectorAll<HTMLElement>("p").forEach((p) => {
        if (p.closest("table")) return;
        const txt = cleanStr(p.textContent || "");
        const colonIdx = txt.indexOf(":");
        if (colonIdx > 1 && colonIdx < 45) {
          recordPair(txt.slice(0, colonIdx), txt.slice(colonIdx + 1));
        }
      });
    }

    if (!isRenter) {
      rentAmount = 0;
    }

    // Kişi başı muhtaçlık tutarı = Toplam Hane Geliri / Hanedeki Kişi Sayısı (Kira ve borç hesaba katılmaz)
    const perCapitaIncome = Number((totalHouseholdIncome / Math.max(1, householdSize)).toFixed(2));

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
      phone,
      address,
      neighborhood,
      householdNotes,
      extractedFields,
      extraValues,
    };
  };

  const handleSavePetition = async () => {
    const cleanName = citizenName.trim().toLocaleUpperCase("tr-TR");
    const cleanTc = tcNo.replace(/\D/g, "").slice(0, 11);
    const cleanSubject = (
      subject.trim() || (editorType === "komur" ? "KÖMÜR YARDIMI" : "")
    ).toLocaleUpperCase("tr-TR");

    if (!cleanName || cleanTc.length !== 11) {
      toast.error(
        "Lütfen dilekçe sahibinin Adı Soyadı ve 11 haneli T.C. Kimlik No bilgilerini eksiksiz girin."
      );
      return;
    }

    // Kayıt öncesi canlı alanları ve 3 satır yüksekliği son kez senkronize et
    syncLiveFieldsToEditor(cleanName, cleanTc, cleanSubject, editorDateStr);
    if (editorType === "komur") {
      syncCoalFieldsToEditor(coalForm, editorDateStr);
    }

    const htmlContent = editorRef.current?.innerHTML?.trim() || "";
    if (!htmlContent || htmlContent === "<p></p>" || htmlContent === "<br>") {
      toast.error("Dilekçe içeriği boş olamaz.");
      return;
    }

    const coalDataPayload = editorType === "komur" ? extractCoalDataFromEditorDom() : null;

    setSaving(true);
    try {
      const url = editingId ? `/api/petitions/${editingId}` : "/api/petitions";
      const method = editingId ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          petitionType: editorType,
          citizenName: cleanName,
          tcNo: cleanTc,
          subject: cleanSubject,
          coalData: coalDataPayload,
          htmlContent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Dilekçe kaydedilemedi");

      toast.dismiss();
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
      if (data?.petition?._id && !editingId) {
        setEditingId(data.petition._id);
      }
      void fetchPetitions();
    } catch (err: any) {
      toast.error(err.message || "Kaydetme hatası");
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePetition = (record: PetitionRecord) => {
    if (!canAccessPetitionRecord(record)) {
      toast.error("Başka bir personelin dilekçesini silemezsiniz.");
      return;
    }
    setConfirmState({
      isOpen: true,
      title: "Dilekçeyi Sil",
      type: "danger",
      message: (
        <span>
          <strong>{record.citizenName}</strong> ({record.tcNo}) adına kayıtlı dilekçeyi kalıcı olarak
          silmek istiyor musunuz?
        </span>
      ),
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isLoading: true }));
        try {
          const res = await fetch(`/api/petitions/${record._id}`, { method: "DELETE" });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Silinemedi");
          toast.success("Dilekçe silindi.");
          setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
          fetchPetitions();
        } catch (err: any) {
          toast.error(err.message || "Silme hatası");
          setConfirmState((p) => ({ ...p, isLoading: false }));
        }
      },
    });
  };

  const execFormat = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
  };

  const handlePrintCurrent = () => {
    if (editorMode && !editingId) {
      toast.error("Yazdırmak için önce dilekçeyi sisteme kaydedin.");
      return;
    }
    toast.dismiss();
    recalculatePrintFit();
    setTimeout(() => {
      recalculatePrintFit();
      window.print();
    }, 60);
  };

  const handleDownloadEditorDocx = async () => {
    if (!editingId) {
      toast.error("Word (.docx) olarak indirmek için önce dilekçeyi sisteme kaydedin.");
      return;
    }
    const html = editorRef.current?.innerHTML || "";
    const namePart = citizenName.trim() || "Dilekce";
    const typePart =
      editorType === "komur" ? "Komur_Matbu" : editorType === "matbu" ? "Matbu" : "Detayli";
    const { downloadPetitionAsDocx } = await import("@/lib/petitionDocx");
    await downloadPetitionAsDocx(html, `${namePart}_${typePart}_Dilekce`, editorStaffInfo);
    toast.success("Word (.docx) dosyası indirildi.");
  };

  /**
   * Süper Admin (Gökhan SUÇSUZ) için Resmi Kurum Standartlarında Kömür Yardımı Excel & PDF Raporu
   */
  const fetchAllRecordsForExport = async (): Promise<{
    records: PetitionRecord[];
    threshold: number;
  }> => {
    const params = new URLSearchParams({
      page: "1",
      limit: "5000",
      type: typeFilter === "all" ? "komur" : typeFilter,
      sortBy,
    });
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    const res = await fetch(`/api/petitions?${params.toString()}`);
    if (!res.ok) throw new Error("Rapor verileri alınamadı");
    const data = await res.json();
    return {
      records: data.petitions || [],
      threshold:
        typeof data.povertyThreshold === "number" ? data.povertyThreshold : povertyThreshold,
    };
  };

  const handleExportCoalExcel = async () => {
    if (!isOnlySuperAdmin) return;
    setExportingReport("excel");
    try {
      const [{ records, threshold }, XLSX] = await Promise.all([
        fetchAllRecordsForExport(),
        import("xlsx"),
      ]);

      if (records.length === 0) {
        toast.error("Raporlanacak kayıt bulunamadı.");
        return;
      }

      const todayStr = formatDateDotTR(new Date());
      const rows: any[][] = [
        ["T.C. EDİRNE VALİLİĞİ"],
        ["SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞI"],
        [
          `KÖMÜR YARDIMI BAŞVURU VE MUHTAÇLIK ANALİZ RAPORU (Rapor Tarihi: ${todayStr} | Güncel Kişi Başı Muhtaçlık Sınırı: ${formatCurrencyTR(
            threshold
          )} TL)`,
        ],
        [],
        [
          "SIRA NO",
          "ADI SOYADI",
          "T.C. KİMLİK NO",
          "TELEFON NO",
          "MAHALLE / KÖY",
          "AÇIK ADRES",
          "HANE KİŞİ SAYISI",
          "TOPLAM HANE GELİRİ (TL)",
          "KİŞİ BAŞI MUHTAÇLIK (TL)",
          "MUHTAÇLIK DURUMU",
          "KONUT DURUMU",
          "KİRA TUTARI (TL)",
          "BORÇ TUTARI (TL)",
          "BORÇ AÇIKLAMASI",
          "HANE BİLGİLERİ / AÇIKLAMA",
          "ALAN PERSONEL",
          "BAŞVURU TARİHİ",
        ],
      ];

      records.forEach((rec, idx) => {
        const cd = rec.coalData;
        const hhSize = cd?.householdSize ?? 1;
        const totalInc = cd?.totalHouseholdIncome ?? 0;
        const perCapita = cd?.perCapitaIncome ?? 0;
        const isEligible = perCapita <= threshold;
        const isRenter = Boolean(cd?.isRenter);
        const rentAmt = isRenter ? cd?.rentAmount ?? 0 : 0;
        const debtAmt = cd?.debtAmount ?? 0;
        const fullAddress = [cd?.neighborhood, cd?.address].filter(Boolean).join(" ") || "-";

        rows.push([
          idx + 1,
          (rec.citizenName || "").toLocaleUpperCase("tr-TR"),
          rec.tcNo || "",
          cd?.phone || "-",
          cd?.neighborhood || "-",
          fullAddress,
          hhSize,
          totalInc,
          perCapita,
          isEligible ? "SINIR ALTINDA (UYGUN)" : "SINIR ÜSTÜNDE",
          isRenter ? "KİRACI" : (cd?.housingStatus || "EV SAHİBİ").toLocaleUpperCase("tr-TR"),
          rentAmt,
          debtAmt,
          cd?.debtDescription || "-",
          cd?.householdNotes || rec.subject || "-",
          formatStaffDisplayName(rec.createdBy?.name, undefined, rec.createdBy?.email, "-"),
          formatDateDotTR(rec.createdAt),
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws["!cols"] = [
        { wch: 9 },
        { wch: 26 },
        { wch: 15 },
        { wch: 15 },
        { wch: 20 },
        { wch: 34 },
        { wch: 16 },
        { wch: 22 },
        { wch: 22 },
        { wch: 22 },
        { wch: 16 },
        { wch: 16 },
        { wch: 16 },
        { wch: 22 },
        { wch: 36 },
        { wch: 22 },
        { wch: 15 },
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Kömür Yardımı Raporu");
      XLSX.writeFile(wb, `Edirne_SYDV_Komur_Yardimi_Raporu_${todayStr}.xlsx`);
      toast.success("Resmi Excel raporu (.xlsx) indirildi.");
    } catch (err: any) {
      toast.error(err.message || "Excel raporu oluşturulamadı");
    } finally {
      setExportingReport(null);
    }
  };

  const handleExportCoalPdf = async () => {
    if (!isOnlySuperAdmin) return;
    setExportingReport("pdf");
    try {
      const [{ records, threshold }, { default: jsPDF }, { default: autoTable }, { registerTurkishFont }] =
        await Promise.all([
          fetchAllRecordsForExport(),
          import("jspdf"),
          import("jspdf-autotable"),
          import("@/lib/pdfFont"),
        ]);

      if (records.length === 0) {
        toast.error("Raporlanacak kayıt bulunamadı.");
        return;
      }

      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const fontName = await registerTurkishFont(doc);
      const todayStr = formatDateDotTR(new Date());

      const eligibleTotal = records.filter(
        (r) => (r.coalData?.perCapitaIncome ?? 0) <= threshold
      ).length;
      const overTotal = records.length - eligibleTotal;

      // Resmi Kurum Başlığı
      doc.setFont(fontName, "bold");
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text("T.C.", 148.5, 11, { align: "center" });
      doc.text("EDİRNE VALİLİĞİ", 148.5, 16, { align: "center" });
      doc.setFontSize(10);
      doc.text("SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞI", 148.5, 21, {
        align: "center",
      });
      doc.setFontSize(11);
      doc.setTextColor(180, 83, 9);
      doc.text("KÖMÜR YARDIMI BAŞVURU VE MUHTAÇLIK ANALİZ RAPORU", 148.5, 27, {
        align: "center",
      });

      // Üst Bilgi Şeridi
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(10, 30, 277, 10, 1.5, 1.5, "FD");
      doc.setFont(fontName, "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(`Rapor Tarihi: ${todayStr}`, 14, 36.2);
      doc.text(
        `Güncel Kişi Başı Muhtaçlık Sınırı: ${formatCurrencyTR(threshold)} TL`,
        68,
        36.2
      );
      doc.text(
        `Toplam Başvuru: ${records.length}  |  Sınır Altında (Uygun): ${eligibleTotal}  |  Sınır Üstünde: ${overTotal}`,
        148,
        36.2
      );
      doc.text("Rapor Yetkilisi: Gökhan SUÇSUZ", 238, 36.2);

      const tableBody = records.map((rec, idx) => {
        const cd = rec.coalData;
        const hhSize = cd?.householdSize ?? 1;
        const totalInc = cd?.totalHouseholdIncome ?? 0;
        const perCapita = cd?.perCapitaIncome ?? 0;
        const isEligible = perCapita <= threshold;
        const isRenter = Boolean(cd?.isRenter);
        const rentAmt = isRenter ? cd?.rentAmount ?? 0 : 0;
        const debtAmt = cd?.debtAmount ?? 0;
        const fullAddr =
          [cd?.neighborhood, cd?.address].filter(Boolean).join(" - ") || "-";

        return [
          String(idx + 1),
          (rec.citizenName || "").toLocaleUpperCase("tr-TR"),
          rec.tcNo || "-",
          cd?.phone || "-",
          fullAddr,
          `${hhSize} KİŞİ`,
          `${formatCurrencyTR(totalInc)} TL`,
          `${formatCurrencyTR(perCapita)} TL\n(${isEligible ? "UYGUN" : "SINIR ÜSTÜ"})`,
          isRenter
            ? `KİRACI\n(${formatCurrencyTR(rentAmt)} TL)`
            : `${(cd?.housingStatus || "EV SAHİBİ").toLocaleUpperCase("tr-TR")}\n(0 TL)`,
          debtAmt > 0 || cd?.hasDebt
            ? `${formatCurrencyTR(debtAmt)} TL${cd?.debtDescription ? `\n(${cd.debtDescription})` : ""}`
            : "YOK",
          cd?.householdNotes || rec.subject || "-",
          `${formatStaffDisplayName(rec.createdBy?.name, undefined, rec.createdBy?.email, "-")}\n${formatDateDotTR(rec.createdAt)}`,
        ];
      });

      autoTable(doc, {
        startY: 43,
        margin: { left: 10, right: 10, bottom: 14 },
        head: [
          [
            "NO",
            "ADI SOYADI",
            "T.C. KİMLİK NO",
            "TELEFON",
            "ADRES / MAHALLE",
            "KİŞİ",
            "HANE GELİRİ",
            "KİŞİ BAŞI MUHTAÇLIK",
            "KONUT / KİRA",
            "BORÇ DURUMU",
            "HANE BİLGİLERİ",
            "PERSONEL / TARİH",
          ],
        ],
        body: tableBody,
        styles: {
          font: fontName,
          fontSize: 7.5,
          cellPadding: 2,
          textColor: [15, 23, 42],
          lineColor: [203, 213, 225],
          lineWidth: 0.2,
          valign: "middle",
        },
        headStyles: {
          font: fontName,
          fontStyle: "bold",
          fillColor: [15, 23, 42],
          textColor: [255, 255, 255],
          halign: "center",
        },
        alternateRowStyles: {
          fillColor: [241, 245, 249],
        },
        columnStyles: {
          0: { cellWidth: 9, halign: "center" },
          1: { cellWidth: 28, fontStyle: "bold" },
          2: { cellWidth: 21, halign: "center" },
          3: { cellWidth: 20, halign: "center" },
          4: { cellWidth: 42 },
          5: { cellWidth: 12, halign: "center" },
          6: { cellWidth: 21, halign: "right" },
          7: { cellWidth: 26, halign: "right", fontStyle: "bold" },
          8: { cellWidth: 22, halign: "center" },
          9: { cellWidth: 22, halign: "center" },
          10: { cellWidth: 32 },
          11: { cellWidth: 22, halign: "center" },
        },
        didParseCell: (hookData) => {
          if (hookData.section === "body" && hookData.column.index === 7) {
            const rawText = String(hookData.cell.raw || "");
            if (rawText.includes("UYGUN")) {
              hookData.cell.styles.textColor = [5, 150, 105];
            } else {
              hookData.cell.styles.textColor = [220, 38, 38];
            }
          }
        },
        didDrawPage: (hookData) => {
          const pageCount = (doc as any).internal.getNumberOfPages();
          doc.setFont(fontName, "normal");
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text(
            "T.C. Edirne Valiliği Sosyal Yardımlaşma ve Dayanışma Vakfı Başkanlığı — Resmi Kurumsal Rapor",
            10,
            203
          );
          doc.text(
            `Sayfa ${hookData.pageNumber} / ${pageCount}`,
            287,
            203,
            { align: "right" }
          );
        },
      });

      doc.save(`Edirne_SYDV_Komur_Yardimi_Raporu_${todayStr}.pdf`);
      toast.success("Resmi PDF raporu (.pdf) indirildi.");
    } catch (err: any) {
      toast.error(err.message || "PDF raporu oluşturulamadı");
    } finally {
      setExportingReport(null);
    }
  };

  const toggleCoalSort = (
    ascKey: PetitionSortBy,
    descKey: PetitionSortBy,
    defaultFirst: PetitionSortBy = ascKey
  ) => {
    setSortBy((prev) =>
      prev === defaultFirst ? (defaultFirst === ascKey ? descKey : ascKey) : defaultFirst
    );
    setPage(1);
  };

  const coalListSummary = useMemo(() => {
    const coalItems = petitions.filter((p) => p.petitionType === "komur");
    let eligibleCount = 0;
    let overLimitCount = 0;
    let renterCount = 0;
    let debtorCount = 0;

    for (const item of coalItems) {
      const cd = item.coalData;
      const perCapita = cd?.perCapitaIncome ?? 0;
      if (perCapita <= povertyThreshold) eligibleCount++;
      else overLimitCount++;
      if (cd?.isRenter) renterCount++;
      if (cd?.hasDebt || (cd?.debtAmount ?? 0) > 0) debtorCount++;
    }
    return { eligibleCount, overLimitCount, renterCount, debtorCount, count: coalItems.length };
  }, [petitions, povertyThreshold]);

  // =========================================================================
  // SAYFA İÇİ WORD DİLEKÇE EDİTÖRÜ GÖRÜNÜMÜ
  // =========================================================================
  if (editorMode) {
    return (
      <div key="petition-editor-view" className="space-y-4">
        {/* Üst Kontrol Çubuğu (Yazdırmada Gizli) */}
        <div className="bg-white p-4 sm:p-5 rounded-3xl shadow-sm border border-slate-200/80 space-y-4 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (typeof window !== "undefined" && window.history.state?.petitionEditor) {
                    window.history.back();
                  } else {
                    exitEditorMode();
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold"
                title="Dilekçeyi Kapat ve Ana Sayfaya Dön"
              >
                <ArrowLeft className="w-4 h-4" />
                Dilekçeyi Kapat
              </button>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-extrabold text-slate-900">
                    {editingId ? "Dilekçeyi Düzenle" : "Yeni Dilekçe Hazırla"}
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                      editorType === "komur"
                        ? "bg-amber-100 text-amber-900 border border-amber-300"
                        : editorType === "matbu"
                          ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                          : "bg-indigo-100 text-indigo-800 border border-indigo-200"
                    }`}
                  >
                    {getPetitionTypeLabel(editorType, true)}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">
                    Tarih: {editorDateStr}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Dilekçe üzerine yazılan tüm bilgiler otomatik olarak büyük harf ve koyu olmayan standart yazı tipinde tek A4 sayfasına yerleştirilir.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!editingId && (
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-semibold">
                  Yazdırma ve Word indirme kayıt sonrası aktif olur
                </span>
              )}
              <button
                type="button"
                onClick={handlePrintCurrent}
                disabled={!editingId}
                title={!editingId ? "Önce dilekçeyi sisteme kaydedin" : "Yazdır / PDF"}
                className={`px-4 py-2.5 rounded-xl bg-slate-800 text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-all shadow-sm ${
                  !editingId ? "opacity-45 cursor-not-allowed" : "hover:bg-slate-900"
                }`}
              >
                <Printer className="w-4 h-4" />
                Yazdır / PDF
              </button>
              <button
                type="button"
                onClick={handleDownloadEditorDocx}
                disabled={!editingId}
                title={!editingId ? "Önce dilekçeyi sisteme kaydedin" : "Word (.docx) İndir"}
                className={`px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-all shadow-sm ${
                  !editingId ? "opacity-45 cursor-not-allowed" : "hover:bg-indigo-700"
                }`}
              >
                <Download className="w-4 h-4" />
                Word (.docx) İndir
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSavePetition}
                className={`px-5 py-2.5 rounded-xl text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-all shadow-lg disabled:opacity-50 ${
                  saveSuccess
                    ? "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/30"
                    : "bg-blue-600 hover:bg-blue-700 shadow-blue-600/25"
                }`}
              >
                {saveSuccess ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    Kaydedildi!
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    {saving ? "Kaydediliyor..." : editingId ? "Değişiklikleri Kaydet" : "Sisteme Kaydet"}
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Dilekçe Sahibi Bilgileri (Tüm Harfler Büyük) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Dilekçe Sahibi Adı Soyadı *
              </label>
              <input
                type="text"
                value={citizenName}
                onChange={(e) => {
                  const val = e.target.value.toLocaleUpperCase("tr-TR");
                  setCitizenName(val);
                  syncLiveFieldsToEditor(val, tcNo, subject, editorDateStr);
                }}
                placeholder="ÖRN: AHMET YILMAZ"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:outline-none text-sm font-semibold text-slate-900 uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                T.C. Kimlik No (Sadece Rakam) *
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={11}
                value={tcNo}
                onChange={(e) => {
                  const val = e.target.value.replace(/\D/g, "").slice(0, 11);
                  setTcNo(val);
                  syncLiveFieldsToEditor(citizenName, val, subject, editorDateStr);
                }}
                placeholder="11 haneli T.C. No"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:outline-none text-sm font-mono font-bold text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                Dilekçe Konusu / Kısa Not
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => {
                  const val = e.target.value.toLocaleUpperCase("tr-TR");
                  setSubject(val);
                  syncLiveFieldsToEditor(citizenName, tcNo, val, editorDateStr);
                }}
                placeholder="ÖRN: KÖMÜR YARDIMI"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:outline-none text-sm text-slate-900 uppercase"
              />
            </div>
          </div>

          {/* KÖMÜR YARDIMI DİLEKÇESİ ÖZEL VERİLERİ, HANE BİLGİLERİ VE MUHTAÇLIK HESABI */}
          {editorType === "komur" && (
            <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-50/80 via-orange-50/40 to-stone-50 border border-amber-200/90 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-amber-200/70">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-amber-600 text-white">
                    <Flame className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
                      Kömür Yardımı Dilekçe Verileri & Kişi Başı Muhtaçlık Hesabı
                    </h3>
                    <p className="text-[11px] text-slate-600">
                      Kişi başı muhtaçlık tutarı yalnızca <strong>Toplam Hane Geliri ÷ Hanedeki Kişi Sayısı</strong> ile hesaplanır (Kira ve borç hesaba dahil edilmez).
                    </p>
                  </div>
                </div>

                {/* Canlı Kişi Başı Muhtaçlık Rozeti (Yeşil / Kırmızı) */}
                <div
                  className={`px-3.5 py-2 rounded-xl border-2 flex items-center gap-2.5 shadow-2xs ${
                    computedEditorCoalMetrics.isBelowThreshold
                      ? "bg-emerald-50 border-emerald-400 text-emerald-900"
                      : "bg-red-50 border-red-400 text-red-900"
                  }`}
                >
                  <div className="text-right">
                    <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                      Kişi Başı Muhtaçlık (Sınır: {formatCurrencyTR(povertyThreshold)} ₺)
                    </div>
                    <div className="text-sm sm:text-base font-black tabular-nums">
                      {formatCurrencyTR(computedEditorCoalMetrics.perCapitaIncome)} ₺ / Kişi
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold text-white ${
                      computedEditorCoalMetrics.isBelowThreshold ? "bg-emerald-600" : "bg-red-600"
                    }`}
                  >
                    {computedEditorCoalMetrics.isBelowThreshold
                      ? "SINIR ALTINDA (UYGUN)"
                      : "SINIR ÜSTÜNDE"}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {/* Hanedeki Kişi Sayısı (Sadece Sayı) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Hanedeki Kişi Sayısı (Sadece Sayı) *
                  </label>
                  <div className="relative">
                    <Users className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      value={coalForm.householdSize}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 2);
                        const next = { ...coalForm, householdSize: digitsOnly };
                        setCoalForm(next);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="1"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-amber-300 bg-white focus:border-amber-600 focus:outline-none text-sm font-extrabold text-slate-900 tabular-nums"
                    />
                  </div>
                </div>

                {/* Toplam Hane Geliri (Sadece Tutar) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Toplam Hane Geliri (₺) *
                  </label>
                  <div className="relative">
                    <Wallet className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={coalForm.totalHouseholdIncome}
                      onChange={(e) => {
                        const sanitized = sanitizeCurrencyInputString(e.target.value);
                        const next = { ...coalForm, totalHouseholdIncome: sanitized };
                        setCoalForm(next);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="Örn: 17002"
                      className="w-full pl-9 pr-8 py-2 rounded-xl border border-amber-300 bg-white focus:border-amber-600 focus:outline-none text-sm font-extrabold text-slate-900 tabular-nums"
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                      ₺
                    </span>
                  </div>
                </div>

                {/* Ev / Kira Durumu (Ev Sahibi veya Akraba Yanı seçildiğinde Kira = 0 TL ve kilitli) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Ev / Konut Durumu & Kira (₺)
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Home className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        value={coalForm.housingStatus}
                        onChange={(e) => {
                          const statusVal = e.target.value as CoalFormState["housingStatus"];
                          const next: CoalFormState = {
                            ...coalForm,
                            housingStatus: statusVal,
                            rentAmount: statusVal === "Kiracı" ? coalForm.rentAmount : "0",
                          };
                          setCoalForm(next);
                          syncCoalFieldsToEditor(next, editorDateStr);
                        }}
                        className="w-full pl-9 pr-2 py-2 rounded-xl border border-amber-300 bg-white focus:border-amber-600 focus:outline-none text-xs font-bold text-slate-900"
                      >
                        <option value="Ev Sahibi">Ev Sahibi</option>
                        <option value="Kiracı">Kiracı</option>
                        <option value="Akraba Yanı / Kira Ödemiyor">Akraba Yanı</option>
                      </select>
                    </div>
                    <div className="relative w-28 shrink-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        disabled={coalForm.housingStatus !== "Kiracı"}
                        readOnly={coalForm.housingStatus !== "Kiracı"}
                        value={coalForm.housingStatus === "Kiracı" ? coalForm.rentAmount : "0"}
                        onChange={(e) => {
                          if (coalForm.housingStatus !== "Kiracı") return;
                          const sanitized = sanitizeCurrencyInputString(e.target.value);
                          const next: CoalFormState = {
                            ...coalForm,
                            rentAmount: sanitized,
                          };
                          setCoalForm(next);
                          syncCoalFieldsToEditor(next, editorDateStr);
                        }}
                        placeholder="0"
                        title={
                          coalForm.housingStatus !== "Kiracı"
                            ? "Ev sahibi veya akraba yanı seçildiğinde kira tutarı 0 TL olarak sabittir"
                            : "Aylık Kira Tutarı (₺)"
                        }
                        className={`w-full px-2.5 pr-6 py-2 rounded-xl border text-xs font-extrabold tabular-nums focus:outline-none ${
                          coalForm.housingStatus !== "Kiracı"
                            ? "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed select-none"
                            : "border-amber-300 bg-white text-slate-900 focus:border-amber-600"
                        }`}
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">
                        ₺
                      </span>
                    </div>
                  </div>
                </div>

                {/* Borç Durumu (Sadece Tutar + Büyük Harf Açıklama) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Borç Tutarı (₺) & Açıklama
                  </label>
                  <div className="flex items-center gap-2">
                    <div className="relative w-28 shrink-0">
                      <CreditCard className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={coalForm.debtAmount}
                        onChange={(e) => {
                          const sanitized = sanitizeCurrencyInputString(e.target.value);
                          const amt = parseTurkishCurrencyInput(sanitized);
                          const next: CoalFormState = {
                            ...coalForm,
                            debtAmount: sanitized,
                            hasDebt: amt > 0 || Boolean(coalForm.debtDescription.trim()),
                          };
                          setCoalForm(next);
                          syncCoalFieldsToEditor(next, editorDateStr);
                        }}
                        placeholder="0"
                        className="w-full pl-7 pr-5 py-2 rounded-xl border border-amber-300 bg-white focus:border-amber-600 focus:outline-none text-xs font-extrabold text-slate-900 tabular-nums"
                      />
                      <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">
                        ₺
                      </span>
                    </div>
                    <input
                      type="text"
                      value={coalForm.debtDescription}
                      onChange={(e) => {
                        const val = e.target.value.toLocaleUpperCase("tr-TR");
                        const next: CoalFormState = {
                          ...coalForm,
                          debtDescription: val,
                          hasDebt:
                            Boolean(val.trim()) ||
                            parseTurkishCurrencyInput(coalForm.debtAmount) > 0,
                        };
                        setCoalForm(next);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="KREDİ / FATURA VB."
                      className="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-amber-300 bg-white focus:border-amber-600 focus:outline-none text-xs text-slate-900 uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* İletişim & Adres Satırı */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Telefon No (Sadece Rakam)
                  </label>
                  <div className="relative">
                    <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={11}
                      value={coalForm.phone}
                      onChange={(e) => {
                        const digitsOnly = e.target.value.replace(/\D/g, "").slice(0, 11);
                        const next = { ...coalForm, phone: digitsOnly };
                        setCoalForm(next);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="05XXXXXXXXX"
                      className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white focus:border-amber-600 focus:outline-none text-xs font-mono font-semibold text-slate-900"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Mahalle / Köy
                  </label>
                  <div className="relative">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={coalForm.neighborhood}
                      onChange={(e) => {
                        const val = e.target.value.toLocaleUpperCase("tr-TR");
                        const next = { ...coalForm, neighborhood: val };
                        setCoalForm(next);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="ÖRN: BABADEMİRTAŞ MAH."
                      className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-200 bg-white focus:border-amber-600 focus:outline-none text-xs font-semibold text-slate-900 uppercase"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                    Açık Adres
                  </label>
                  <input
                    type="text"
                    value={coalForm.address}
                    onChange={(e) => {
                      const val = e.target.value.toLocaleUpperCase("tr-TR");
                      const next = { ...coalForm, address: val };
                      setCoalForm(next);
                      syncCoalFieldsToEditor(next, editorDateStr);
                    }}
                    placeholder="SOKAK, KAPI NO, DAİRE..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:border-amber-600 focus:outline-none text-xs text-slate-900 uppercase"
                  />
                </div>
              </div>

              {/* HANE BİLGİLERİ (Hane Açıklaması / Özel Bilgiler RichTextBox Alanı) */}
              <div className="pt-1">
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-extrabold text-amber-900 uppercase tracking-wider">
                    Hane Bilgileri (Hane Açıklaması ve Özel Bilgiler)
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Buraya yazılan açıklamalar dilekçedeki <strong>HANE BİLGİLERİ</strong> bölümünde görüntülenir
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={coalForm.householdNotes}
                  onChange={(e) => {
                    const val = e.target.value.toLocaleUpperCase("tr-TR");
                    const next = { ...coalForm, householdNotes: val };
                    setCoalForm(next);
                    syncCoalFieldsToEditor(next, editorDateStr);
                  }}
                  placeholder="HANENİN ÖZEL DURUMU, SAĞLIK, ENGEL, EĞİTİM VEYA EK AÇIKLAMALARI BURAYA YAZABİLİRSİNİZ (DİLEKÇEDE HANE BİLGİLERİ BÖLÜMÜNE OTOMATİK YANSIR)..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-amber-300 bg-white focus:border-amber-600 focus:ring-2 focus:ring-amber-500/20 focus:outline-none text-xs sm:text-sm text-slate-900 uppercase leading-relaxed"
                />
              </div>
            </div>
          )}

          {/* Word Biçimlendirme Araç Çubuğu */}
          <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => execFormat("undo")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="Geri Al"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execFormat("redo")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="İleri Al"
            >
              <Redo2 className="w-4 h-4" />
            </button>
            <div className="w-px h-5 bg-slate-200 mx-1" />
            <button
              type="button"
              onClick={() => execFormat("bold")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="Kalın"
            >
              <Bold className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execFormat("italic")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="İtalik"
            >
              <Italic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execFormat("underline")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="Altı Çizili"
            >
              <Underline className="w-4 h-4" />
            </button>
            <div className="w-px h-5 bg-slate-200 mx-1" />
            <button
              type="button"
              onClick={() => execFormat("justifyLeft")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="Sola Hizala"
            >
              <AlignLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execFormat("justifyCenter")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="Ortala"
            >
              <AlignCenter className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execFormat("justifyRight")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="Sağa Hizala"
            >
              <AlignRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execFormat("justifyFull")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="İki Yana Yasla"
            >
              <AlignJustify className="w-4 h-4" />
            </button>
            <div className="w-px h-5 bg-slate-200 mx-1" />
            <button
              type="button"
              onClick={() => execFormat("insertUnorderedList")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="Madde İşaretleri"
            >
              <List className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => execFormat("insertOrderedList")}
              className="p-2 rounded-lg hover:bg-slate-100 text-slate-700"
              title="Numaralı Liste"
            >
              <ListOrdered className="w-4 h-4" />
            </button>
            <div className="w-px h-5 bg-slate-200 mx-1" />
            <select
              onChange={(e) => {
                if (e.target.value) execFormat("fontSize", e.target.value);
              }}
              defaultValue="3"
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700"
              title="Yazı Boyutu"
            >
              <option value="2">Küçük (10pt)</option>
              <option value="3">Normal (12pt)</option>
              <option value="4">Orta (14pt)</option>
              <option value="5">Büyük (18pt)</option>
            </select>
          </div>
        </div>

        {/* Tek 1 A4 Sayfası WYSIWYG Yazdırma Kuralları */}
        <style>{`@media print {
          @page { size: A4 portrait; margin: 0; }
          html, body {
            background: #fff !important;
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm !important;
            min-height: 0 !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
          }
          [data-petition-a4-sheet="true"] {
            width: 210mm !important;
            min-width: 210mm !important;
            max-width: 210mm !important;
            min-height: 294mm !important;
            max-height: 296mm !important;
            height: auto !important;
            box-sizing: border-box !important;
            page-break-inside: avoid !important;
            page-break-after: avoid !important;
            break-inside: avoid !important;
            overflow: hidden !important;
            zoom: var(--petition-print-zoom, 1) !important;
          }
          [data-petition-a4-content="true"],
          [data-petition-a4-footer="true"] {
            flex-shrink: 0 !important;
          }
          #react-hot-toast,
          .toaster,
          [data-toaster-wrapper],
          [data-hot-toast],
          div[role="status"],
          div[aria-live="polite"],
          div[aria-live="assertive"],
          body > div[style*="fixed"],
          body > div[style*="position: fixed"] {
            display: none !important;
            visibility: hidden !important;
            opacity: 0 !important;
          }
          [data-matbu-title],
          div[style*="fit-content"] {
            margin-top: 10pt !important;
            margin-bottom: 12pt !important;
            margin-left: auto !important;
            margin-right: auto !important;
          }
        }`}</style>

        {/* A4 Word Kağıt Alanı */}
        <div className="bg-slate-200/70 p-2 sm:p-8 rounded-3xl overflow-x-auto print:bg-white print:p-0 print:overflow-hidden">
          <div
            data-petition-a4-sheet="true"
            className="w-[210mm] min-w-[210mm] max-w-[210mm] min-h-[294mm] print:w-[210mm] print:max-w-[210mm] print:min-h-[294mm] print:h-auto box-border mx-auto bg-white shadow-xl border border-slate-200 px-[14mm] py-[10mm] print:px-[14mm] print:py-[10mm] text-slate-900 print:shadow-none print:border-none flex flex-col justify-between"
          >
            <div data-petition-a4-content="true" className="shrink-0">
              <div className="flex justify-center mb-2.5">
                <img
                  src="/logo-vakif.jpg"
                  alt="Vakıf Logosu"
                  className="w-15 h-15 object-contain rounded-full"
                />
              </div>
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                onInput={() => recalculatePrintFit()}
                className={`w-full min-h-[195mm] print:min-h-0 text-slate-900 text-[13px] leading-[1.32] focus:outline-none [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_p]:m-0 [&_p]:leading-[1.32] [&_table]:w-full [&_table]:!mt-[14pt] [&_table]:border-collapse [&_tr]:!h-auto [&_td]:!py-1 [&_td]:!px-2.5 [&_td]:!align-middle [&_td_p]:!m-0 [&_td_p]:!leading-[1.3] [&_th]:!py-1 [&_th]:!px-2.5 [&_th]:!align-middle [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_[data-live-field]]:!font-normal [&_[data-live-field]]:uppercase [&_[data-value-cell='true']]:!font-normal [&_[data-value-cell='true']]:uppercase [&_[data-value-cell='true']_strong]:!font-normal [&_[data-value-cell='true']_b]:!font-normal ${
                  editorType === "matbu"
                    ? "[&_td]:!border-0 [&_th]:!border-0"
                    : "[&_td]:border [&_td]:border-black [&_th]:border [&_th]:border-black"
                }`}
              />
            </div>

            {/* Standart Altbilgi */}
            <div
              data-petition-a4-footer="true"
              className="shrink-0 pt-6 mt-4 flex justify-between items-end gap-6 text-[10.5px] leading-snug text-slate-600 select-none"
            >
              <div className="space-y-0.5">
                <p>Babademirtaş Mahallesi Sebil Sokak No:15/EDİRNE</p>
                <p>Telefon No: 0 (284) 2120957 Faks No: 0(284) 2120957</p>
                <p>e-Posta: edirnesydv@gmail.com</p>
              </div>
              <div className="space-y-0.5 text-left min-w-[200px]">
                <p>
                  Bilgi için:{" "}
                  {formatStaffDisplayName(
                    editorStaffInfo.name || session?.user?.name,
                    userRole,
                    session?.user?.email
                  )}
                </p>
                <p>
                  {formatStaffDisplayTitle(
                    editorStaffInfo.title || (session?.user as any)?.title,
                    userRole,
                    editorStaffInfo.name || session?.user?.name,
                    session?.user?.email
                  )}
                </p>
                <p>Telefon No: 0 (284) 2120957</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // ANA DİLEKÇE MERKEZİ & ARAMA LİSTESİ
  // =========================================================================
  return (
    <div key="petition-main-view" className="space-y-6">
      {/* Gizli Şablon File Inputları */}
      <input
        ref={detayliInputRef}
        type="file"
        accept=".docx"
        className="hidden"
        onChange={(e) => handleUploadTemplate("detayli", e.target.files?.[0])}
      />
      <input
        ref={matbuInputRef}
        type="file"
        accept=".docx"
        className="hidden"
        onChange={(e) => handleUploadTemplate("matbu", e.target.files?.[0])}
      />
      <input
        ref={komurInputRef}
        type="file"
        accept=".docx"
        className="hidden"
        onChange={(e) => handleUploadTemplate("komur", e.target.files?.[0])}
      />

      {/* Kurumsal Koyu Lacivert Üst Başlık & Uyumlu Aksiyon Barı */}
      <div className="rounded-3xl p-5 sm:p-6 bg-gradient-to-r from-[#0b192c] via-[#132c52] to-[#1e3a8a] text-white shadow-xl shadow-slate-900/15 border border-slate-800/60 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 print:hidden">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="p-3.5 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-lg shadow-blue-950/50 ring-1 ring-white/20 shrink-0">
            <FileText className="w-6 h-6 sm:w-7 sm:h-7" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold text-blue-200">
                <Sparkles className="w-3 h-3 text-amber-300" />
                Kurumsal Dilekçe Otomasyonu
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-bold text-emerald-200">
                Word (.docx) & Tek Sayfa A4 Çıktı
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
              Dilekçe İşlemleri
            </h1>
            <p className="text-xs sm:text-sm text-blue-100/85 mt-0.5 max-w-2xl">
              Şablon üzerinden detaylı, matbu veya kömür yardımı dilekçesi hazırlayın, yazdırın, Word indirin ve arşivleyin.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 w-full xl:w-auto shrink-0">
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setIsTemplateModalOpen(true)}
              className="flex-1 sm:flex-none h-10.5 px-4 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap backdrop-blur-xs transition-all active:scale-95"
            >
              <UploadCloud className="w-4 h-4 text-blue-200 shrink-0" />
              <span>Şablonları Yönet</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => handleStartFromTemplate("komur")}
            className="flex-1 sm:flex-none h-11 px-4 sm:px-5 rounded-2xl bg-gradient-to-r from-stone-700 via-amber-700 to-orange-700 hover:from-stone-600 hover:via-amber-600 hover:to-orange-600 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-lg shadow-stone-950/40 ring-1 ring-amber-300/30 transition-all hover:-translate-y-0.5 active:scale-95"
          >
            <Flame className="w-4 h-4 text-amber-300 shrink-0" />
            <span>Kömür Matbu Dilekçe Al</span>
          </button>

          <button
            type="button"
            onClick={() => handleStartFromTemplate("matbu")}
            className="flex-1 sm:flex-none h-11 px-4 sm:px-5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-lg shadow-emerald-950/35 ring-1 ring-white/20 transition-all hover:-translate-y-0.5 active:scale-95"
          >
            <FileCheck2 className="w-4 h-4 shrink-0" />
            <span>Matbu Dilekçe Al</span>
          </button>

          <button
            type="button"
            onClick={() => handleStartFromTemplate("detayli")}
            className="flex-1 sm:flex-none h-11 px-4 sm:px-5 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 hover:from-amber-400 hover:via-orange-500 hover:to-rose-400 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap shadow-lg shadow-orange-950/35 ring-1 ring-white/25 transition-all hover:-translate-y-0.5 active:scale-95"
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            <span>Detaylı Dilekçe Al</span>
          </button>
        </div>
      </div>

      {/* İstatistik Kartları */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4 print:hidden">
        <button
          type="button"
          onClick={() => {
            setTypeFilter("all");
            setSortBy("date_desc");
            setPage(1);
          }}
          className={`gov-card p-4 sm:p-5 rounded-2xl sm:rounded-3xl flex items-center gap-4 text-left transition-all ${
            typeFilter === "all" ? "ring-2 ring-blue-600 bg-blue-50/30" : "hover:bg-slate-50"
          }`}
        >
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <p className="text-[11px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">
              Toplam Dilekçe
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-slate-900 tabular-nums">
              {stats.totalCount}
            </h3>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTypeFilter("detayli");
            setSortBy("date_desc");
            setPage(1);
          }}
          className={`gov-card p-4 sm:p-5 rounded-2xl sm:rounded-3xl flex items-center gap-4 text-left transition-all ${
            typeFilter === "detayli" ? "ring-2 ring-indigo-600 bg-indigo-50/30" : "hover:bg-slate-50"
          }`}
        >
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
            <FilePlus2 className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <p className="text-[11px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">
              Detaylı Dilekçe
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-indigo-700 tabular-nums">
              {stats.detayliCount}
            </h3>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTypeFilter("matbu");
            setSortBy("date_desc");
            setPage(1);
          }}
          className={`gov-card p-4 sm:p-5 rounded-2xl sm:rounded-3xl flex items-center gap-4 text-left transition-all ${
            typeFilter === "matbu" ? "ring-2 ring-emerald-600 bg-emerald-50/30" : "hover:bg-slate-50"
          }`}
        >
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
            <FileCheck2 className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <p className="text-[11px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider">
              Matbu Dilekçe
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-emerald-700 tabular-nums">
              {stats.matbuCount}
            </h3>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTypeFilter("komur");
            setSortBy("per_capita_asc");
            setPage(1);
          }}
          className={`gov-card p-4 sm:p-5 rounded-2xl sm:rounded-3xl flex items-center gap-4 text-left transition-all ${
            typeFilter === "komur" ? "ring-2 ring-amber-600 bg-amber-50/40" : "hover:bg-amber-50/20"
          }`}
        >
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-amber-50 text-amber-700 border border-amber-200/80 flex items-center justify-center shrink-0">
            <Flame className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <p className="text-[11px] sm:text-xs font-bold text-amber-800/80 uppercase tracking-wider">
              Kömür Yardımı Dilekçeleri
            </p>
            <h3 className="text-xl sm:text-2xl font-black text-amber-800 tabular-nums">
              {stats.komurCount}
            </h3>
          </div>
        </button>
      </div>

      {/* Ana Bölüm Seçici */}
      <div className="bg-white p-2 rounded-2xl shadow-xs border border-slate-200/80 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 print:hidden">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full">
          <button
            type="button"
            onClick={() => {
              setTypeFilter("general");
              if (!["date_desc", "date_asc", "name_asc", "name_desc"].includes(sortBy)) {
                setSortBy("date_desc");
              }
              setPage(1);
            }}
            className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all ${
              typeFilter === "general" || typeFilter === "detayli" || typeFilter === "matbu"
                ? "bg-blue-600 text-white shadow-md shadow-blue-600/20"
                : "bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Diğer Dilekçeler (Detaylı & Matbu)</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-black/15 text-current tabular-nums">
              {stats.detayliCount + stats.matbuCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTypeFilter("komur");
              setPage(1);
            }}
            className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all ${
              typeFilter === "komur"
                ? "bg-gradient-to-r from-stone-800 via-amber-700 to-orange-700 text-white shadow-md shadow-amber-900/25"
                : "bg-amber-50/70 text-amber-900 hover:bg-amber-100/80 border border-amber-200/70"
            }`}
          >
            <Flame className="w-4 h-4 shrink-0" />
            <span>Kömür Yardımı Dilekçeleri (Özel Tablo)</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-black/15 text-current tabular-nums">
              {stats.komurCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTypeFilter("all");
              setPage(1);
            }}
            className={`px-4 py-3 rounded-xl text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-all ${
              typeFilter === "all"
                ? "bg-slate-800 text-white shadow-md"
                : "bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            <span>Tüm Dilekçeler Birlikte</span>
            <span className="px-2 py-0.5 rounded-full text-[11px] bg-black/15 text-current tabular-nums">
              {stats.totalCount}
            </span>
          </button>
        </div>
      </div>

      {/* KÖMÜR YARDIMI SEKMESİ AKTİFKEN: MUHTAÇLIK SINIRI, RAPORLAMA VE ÖZET PANELİ */}
      {typeFilter === "komur" && (
        <div className="rounded-3xl p-4 sm:p-5 bg-gradient-to-br from-amber-50 via-orange-50/50 to-white border-2 border-amber-200/90 shadow-sm space-y-4 print:hidden">
          <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3">
              <div className="p-3 rounded-2xl bg-amber-600 text-white shadow-md shadow-amber-600/20 shrink-0">
                <Flame className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900">
                    Kömür Yardımı Başvuru & Muhtaçlık Analiz Tablosu
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                    Güncel Kişi Başı Muhtaçlık Sınırı: {formatCurrencyTR(povertyThreshold)} ₺
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  Kişi başı muhtaçlık tutarı = <strong>Toplam Hane Geliri ÷ Hanedeki Kişi Sayısı</strong> (Borç ve kira tutarları muhtaçlık hesabına dahil edilmez). Sınırın altındakiler{" "}
                  <strong className="text-emerald-700">YEŞİL</strong>, üstündekiler{" "}
                  <strong className="text-red-700">KIRMIZI</strong> ile gösterilir.
                </p>
              </div>
            </div>

            {/* Süper Admin (Gökhan SUÇSUZ) Resmi Excel/PDF Raporlama ve Muhtaçlık Sınırı Güncelleme */}
            {isOnlySuperAdmin && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={exportingReport !== null}
                  onClick={handleExportCoalExcel}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>
                    {exportingReport === "excel" ? "Hazırlanıyor..." : "Resmi Excel Raporu (.xlsx)"}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={exportingReport !== null}
                  onClick={handleExportCoalPdf}
                  className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-all disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {exportingReport === "pdf" ? "Hazırlanıyor..." : "Resmi PDF Raporu (.pdf)"}
                  </span>
                </button>

                {isEditingThreshold ? (
                  <div className="flex items-center gap-1.5 bg-white p-1.5 rounded-2xl border border-amber-300 shadow-xs">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={thresholdDraft}
                      onChange={(e) => setThresholdDraft(sanitizeCurrencyInputString(e.target.value))}
                      placeholder="Örn: 7368"
                      className="w-28 px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-extrabold text-slate-900 focus:outline-none focus:border-amber-600 tabular-nums"
                    />
                    <span className="text-xs font-bold text-slate-500">₺</span>
                    <button
                      type="button"
                      disabled={savingThreshold}
                      onClick={handleSavePovertyThreshold}
                      className="px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold transition-colors disabled:opacity-50"
                    >
                      {savingThreshold ? "..." : "Kaydet"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingThreshold(false);
                        setThresholdDraft(String(povertyThreshold));
                      }}
                      className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setThresholdDraft(String(povertyThreshold));
                      setIsEditingThreshold(true);
                    }}
                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-amber-100/60 text-amber-900 border border-amber-300 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors"
                  >
                    <Settings className="w-3.5 h-3.5 text-amber-700" />
                    Muhtaçlık Sınırı ({formatCurrencyTR(povertyThreshold)} ₺)
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Kömür Tablosu Hızlı Sıralama Kartları */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setSortBy(sortBy === "per_capita_asc" ? "per_capita_desc" : "per_capita_asc");
                setPage(1);
              }}
              className={`p-3 rounded-2xl border text-left transition-all flex items-center justify-between ${
                sortBy === "per_capita_asc"
                  ? "bg-emerald-600 text-white border-emerald-700 shadow-sm"
                  : "bg-white border-emerald-200 text-slate-800 hover:bg-emerald-50/60"
              }`}
            >
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                  Muhtaçlık Sınırı Altında (Yeşil)
                </div>
                <div className="text-base font-black tabular-nums mt-0.5">
                  {coalListSummary.eligibleCount} Başvuru
                </div>
              </div>
              <ArrowUpDown className="w-4 h-4 opacity-75 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSortBy(sortBy === "per_capita_desc" ? "per_capita_asc" : "per_capita_desc");
                setPage(1);
              }}
              className={`p-3 rounded-2xl border text-left transition-all flex items-center justify-between ${
                sortBy === "per_capita_desc"
                  ? "bg-red-600 text-white border-red-700 shadow-sm"
                  : "bg-white border-red-200 text-slate-800 hover:bg-red-50/60"
              }`}
            >
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                  Muhtaçlık Sınırı Üstünde (Kırmızı)
                </div>
                <div className="text-base font-black tabular-nums mt-0.5">
                  {coalListSummary.overLimitCount} Başvuru
                </div>
              </div>
              <ArrowUpDown className="w-4 h-4 opacity-75 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSortBy(sortBy === "rent_desc" ? "rent_asc" : "rent_desc");
                setPage(1);
              }}
              className={`p-3 rounded-2xl border text-left transition-all flex items-center justify-between ${
                sortBy === "rent_desc" || sortBy === "rent_asc"
                  ? "bg-amber-700 text-white border-amber-800 shadow-sm"
                  : "bg-white border-amber-200 text-slate-800 hover:bg-amber-50/60"
              }`}
            >
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                  Kira Durumuna Göre Sırala
                </div>
                <div className="text-base font-black tabular-nums mt-0.5">
                  {coalListSummary.renterCount} Kiracı
                </div>
              </div>
              <Home className="w-4 h-4 opacity-75 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setSortBy(sortBy === "debt_desc" ? "debt_asc" : "debt_desc");
                setPage(1);
              }}
              className={`p-3 rounded-2xl border text-left transition-all flex items-center justify-between ${
                sortBy === "debt_desc" || sortBy === "debt_asc"
                  ? "bg-purple-700 text-white border-purple-800 shadow-sm"
                  : "bg-white border-purple-200 text-slate-800 hover:bg-purple-50/60"
              }`}
            >
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                  Borç Durumuna Göre Sırala
                </div>
                <div className="text-base font-black tabular-nums mt-0.5">
                  {coalListSummary.debtorCount} Borçlu
                </div>
              </div>
              <CreditCard className="w-4 h-4 opacity-75 shrink-0" />
            </button>
          </div>
        </div>
      )}

      {/* Dikkat Çekici Dilekçe Ara-Bul & Filtreleme Barı */}
      <search
        aria-label="Alınan dilekçelerde ara ve filtrele"
        className="bg-gradient-to-br from-blue-50/90 via-indigo-50/40 to-white p-4 sm:p-6 rounded-3xl shadow-md shadow-blue-900/5 border-2 border-blue-200/95 focus-within:border-blue-600 focus-within:ring-4 focus-within:ring-blue-500/15 transition-all space-y-3.5 sm:space-y-4 print:hidden"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-600 text-white text-[11px] sm:text-xs font-extrabold tracking-wide shadow-sm shadow-blue-600/20">
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              DİLEKÇE ARA-BUL
            </span>
            <span className="text-xs sm:text-sm font-medium text-slate-600">
              Ad soyad, T.C. kimlik numarası, mahalle, telefon veya hane bilgileri ile anında filtreleyin
            </span>
          </div>
          {debouncedSearch.trim() && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {loading ? "Aranıyor..." : `${totalRecords} eşleşen dilekçe`}
            </span>
          )}
        </div>

        <div className="relative">
          <label htmlFor="petitions-search-input" className="sr-only">
            Dilekçe sahibinin adı soyadı, T.C. kimlik no veya konusu ile ara
          </label>
          <Search
            aria-hidden="true"
            className="absolute left-4 top-1/2 -translate-y-1/2 text-blue-600 w-5 h-5 pointer-events-none"
          />
          <input
            id="petitions-search-input"
            name="petitionSearch"
            type="search"
            enterKeyHint="search"
            placeholder="Dilekçe sahibinin adı soyadı, T.C. kimlik no, mahalle, telefon veya hane bilgileri ile ara-bul..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className={`w-full h-12 sm:h-13 pl-12 ${
              searchTerm ? "pr-28" : "pr-4"
            } rounded-2xl text-sm sm:text-base font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none transition-all ${
              searchTerm.trim()
                ? "bg-white border-2 border-blue-600 ring-4 ring-blue-500/20 shadow-md"
                : "bg-white border-2 border-blue-300/90 hover:border-blue-400 focus:border-blue-600 shadow-xs"
            }`}
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-red-100 text-slate-700 hover:text-red-700 text-xs font-bold inline-flex items-center gap-1 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>Temizle</span>
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3">
          {/* Tür Sekmeleri */}
          <div className="inline-flex items-center p-1 bg-white border border-slate-200/90 rounded-2xl shadow-2xs overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setTypeFilter("all");
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap ${
                typeFilter === "all"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Tümü ({stats.totalCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setTypeFilter("general");
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap ${
                typeFilter === "general"
                  ? "bg-slate-800 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Detaylı + Matbu ({stats.detayliCount + stats.matbuCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setTypeFilter("detayli");
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap ${
                typeFilter === "detayli"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Detaylı ({stats.detayliCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setTypeFilter("matbu");
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap ${
                typeFilter === "matbu"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Matbu ({stats.matbuCount})
            </button>
            <button
              type="button"
              onClick={() => {
                setTypeFilter("komur");
                setPage(1);
              }}
              className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all whitespace-nowrap inline-flex items-center gap-1 ${
                typeFilter === "komur"
                  ? "bg-amber-700 text-white shadow-xs"
                  : "text-amber-900 hover:bg-amber-50"
              }`}
            >
              <Flame className="w-3.5 h-3.5" />
              Kömür Yardımı ({stats.komurCount})
            </button>
          </div>

          {/* Sıralama ve Sayfa Başına Kayıt Sayısı */}
          <div className="flex flex-wrap items-center gap-2 justify-end">
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              title="Sayfa başına gösterilecek kayıt sayısı"
              className="h-9.5 px-3 rounded-xl border border-slate-200/90 bg-white hover:border-blue-300 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs"
            >
              <option value={50}>50 Kayıt / Sayfa</option>
              <option value={100}>100 Kayıt / Sayfa</option>
              <option value={250}>250 Kayıt / Sayfa</option>
              <option value={500}>500 Kayıt / Sayfa</option>
            </select>

            <SlidersHorizontal className="w-4 h-4 text-slate-500" aria-hidden="true" />
            <label htmlFor="petitions-sort-select" className="sr-only">
              Dilekçe sıralama ölçütü
            </label>
            <select
              id="petitions-sort-select"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as PetitionSortBy);
                setPage(1);
              }}
              className="h-9.5 px-3.5 rounded-xl border border-slate-200/90 bg-white hover:border-blue-300 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs"
            >
              <option value="date_desc">Tarihe Göre (En Yeni Önce)</option>
              <option value="date_asc">Tarihe Göre (En Eski Önce)</option>
              <option value="per_capita_asc">
                Kişi Başı Gelir / Muhtaçlık (En Düşük → En Yüksek)
              </option>
              <option value="per_capita_desc">
                Kişi Başı Gelir / Muhtaçlık (En Yüksek → En Düşük)
              </option>
              <option value="income_asc">Toplam Hane Geliri (En Düşük → En Yüksek)</option>
              <option value="income_desc">Toplam Hane Geliri (En Yüksek → En Düşük)</option>
              <option value="household_desc">Hanedeki Kişi Sayısı (Çoktan Aza)</option>
              <option value="household_asc">Hanedeki Kişi Sayısı (Azdan Çoğa)</option>
              <option value="rent_desc">Kira Durumu (Kiracılar & Yüksek Kira Önce)</option>
              <option value="rent_asc">Kira Durumu (Düşük Kira Önce)</option>
              <option value="debt_desc">Borç Durumu (Borçlular & Yüksek Borç Önce)</option>
              <option value="debt_asc">Borç Durumu (Düşük Borç Önce)</option>
              <option value="name_asc">Ad Soyad (A → Z)</option>
              <option value="name_desc">Ad Soyad (Z → A)</option>
            </select>
          </div>
        </div>
      </search>

      {/* ================================================================= */}
      {/* LİSTE GÖRÜNÜMÜ (ZEBRA DESENLİ TABLO VE SAYFALAMA)                 */}
      {/* ================================================================= */}
      <div className="gov-card rounded-3xl overflow-hidden print:hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2">
          <h2
            id="petitions-list-heading"
            className="text-sm sm:text-base font-extrabold text-slate-800 flex items-center gap-2"
          >
            {typeFilter === "komur" ? (
              <>
                <Flame className="w-4 h-4 text-amber-700" aria-hidden="true" />
                <span>Alınan Kömür Yardımı Dilekçeleri</span>
              </>
            ) : (
              <>
                <FileText className="w-4 h-4 text-blue-600" aria-hidden="true" />
                <span>
                  {typeFilter === "general"
                    ? "Diğer Dilekçeler (Detaylı & Matbu)"
                    : "Alınan Dilekçeler"}
                </span>
              </>
            )}
            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-xs font-extrabold border border-blue-200/80 tabular-nums">
              {totalRecords}
            </span>
          </h2>
          <span className="text-[11px] font-medium text-slate-500 hidden sm:inline">
            {typeFilter === "komur"
              ? "Sütun başlıklarına tıklayarak kişi başı gelir, kira, borç veya tarihe göre sıralayabilirsiniz"
              : "Personeller yalnızca kendi aldıkları dilekçeleri görüntüleyebilir ve düzenleyebilir"}
          </span>
        </div>

        {/* Mobil Görünüm: Zebra Desenli Dilekçe Kartları */}
        <div className="md:hidden divide-y divide-slate-200/70">
          {loading ? (
            <div className="py-12 text-center text-slate-500 text-sm flex items-center justify-center gap-2">
              <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
              Dilekçeler yükleniyor...
            </div>
          ) : petitions.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              Kayıtlı dilekçe bulunamadı.
            </div>
          ) : (
            petitions.map((rec, idx) => {
              const hasAccess = canAccessPetitionRecord(rec);
              const canEdit = isPetitionEditable(rec);
              const isBusy = loadingContentId === rec._id;
              const cd = rec.coalData;
              const isBelowLimit = (cd?.perCapitaIncome ?? 0) <= povertyThreshold;

              return (
                <div
                  key={`mob-pet-${rec._id}`}
                  className={`p-4 space-y-2.5 ${idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-slate-900 truncate uppercase">
                        {highlightMatch(rec.citizenName, debouncedSearch)}
                      </div>
                      <div className="font-mono text-xs font-bold text-slate-600 mt-0.5">
                        TC: {highlightMatch(rec.tcNo, debouncedSearch)}
                      </div>
                    </div>
                    {rec.petitionType === "komur" ? (
                      <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                        <Flame className="w-3 h-3 shrink-0" />
                        Kömür Matbu
                      </span>
                    ) : rec.petitionType === "matbu" ? (
                      <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                        Matbu
                      </span>
                    ) : (
                      <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-200">
                        Detaylı
                      </span>
                    )}
                  </div>

                  {rec.petitionType === "komur" && cd && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <div
                        className={`p-2 rounded-xl border text-xs ${
                          isBelowLimit
                            ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                            : "bg-red-50 border-red-300 text-red-900"
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase">Kişi Başı Muhtaçlık</div>
                        <div className="font-black tabular-nums">
                          {formatCurrencyTR(cd.perCapitaIncome)} ₺
                        </div>
                        <div className="text-[10px] font-extrabold">
                          {isBelowLimit ? "Sınır Altında (Uygun)" : "Sınır Üstünde"}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 space-y-0.5">
                        <div>
                          Gelir: <strong>{formatCurrencyTR(cd.totalHouseholdIncome)} ₺</strong> (
                          {cd.householdSize} Kişi)
                        </div>
                        <div>
                          Kira:{" "}
                          <strong>
                            {cd.isRenter
                              ? `${formatCurrencyTR(cd.rentAmount)} ₺`
                              : `${cd.housingStatus || "Ev Sahibi"} (0 ₺)`}
                          </strong>
                        </div>
                        <div>
                          Borç:{" "}
                          <strong>
                            {cd.hasDebt || cd.debtAmount > 0
                              ? `${formatCurrencyTR(cd.debtAmount)} ₺`
                              : "Yok"}
                          </strong>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {formatStaffDisplayName(
                        rec.createdBy?.name,
                        undefined,
                        rec.createdBy?.email,
                        "-"
                      )}
                    </span>
                    <span className="font-mono">{formatDateDotTR(rec.createdAt)}</span>
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2 flex-wrap">
                    {hasAccess ? (
                      <>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenPetition(rec, "preview")}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" /> Görüntüle
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleOpenPetition(rec, "useAsTemplate")}
                            className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 inline-flex items-center gap-1"
                          >
                            <CopyPlus className="w-3.5 h-3.5" /> Şablon
                          </button>
                        </div>
                        <div className="flex items-center gap-1">
                          {canEdit && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenPetition(rec, "edit")}
                              aria-label="Düzenle"
                              className="p-2 rounded-xl text-indigo-600 bg-indigo-50"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeletePetition(rec)}
                            aria-label="Sil"
                            className="p-2 rounded-xl text-red-600 bg-red-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                        <Lock className="w-3.5 h-3.5" />
                        Başka Personele Ait (Görüntülenemez)
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Masaüstü Görünüm: Zebra Desenli Tablo */}
        <div
          role="region"
          aria-labelledby="petitions-list-heading"
          className="hidden md:block w-full overflow-x-auto"
        >
          {typeFilter === "komur" ? (
            /* ============================================================= */
            /* KÖMÜR YARDIMI DİLEKÇELERİ ÖZEL TABLOSU (ZEBRA DESENLİ)        */
            /* ============================================================= */
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-800 text-white border-b border-slate-700 text-[11px] font-extrabold uppercase tracking-wider">
                  <th scope="col" className="py-3 px-3 w-[52px] text-center">
                    No
                  </th>
                  <th scope="col" className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleCoalSort("name_asc", "name_desc")}
                      className="inline-flex items-center gap-1 hover:text-amber-300"
                    >
                      <span>Başvuru Sahibi / T.C. / İletişim</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleCoalSort("income_asc", "income_desc")}
                      className="inline-flex items-center gap-1 hover:text-amber-300"
                    >
                      <span>Hane Geliri & Kişi</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleCoalSort("per_capita_asc", "per_capita_desc")}
                      className="inline-flex items-center gap-1 hover:text-amber-300"
                    >
                      <span>Kişi Başı Muhtaçlık</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleCoalSort("rent_desc", "rent_asc", "rent_desc")}
                      className="inline-flex items-center gap-1 hover:text-amber-300"
                    >
                      <span>Kira Durumu</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleCoalSort("debt_desc", "debt_asc", "debt_desc")}
                      className="inline-flex items-center gap-1 hover:text-amber-300"
                    >
                      <span>Borç & Hane Bilgileri</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => toggleCoalSort("date_desc", "date_asc", "date_desc")}
                      className="inline-flex items-center gap-1 hover:text-amber-300"
                    >
                      <span>Personel & Tarih</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th scope="col" className="py-3 px-3 text-right">
                    İşlemler
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-500">
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-5 h-5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                        Kömür yardımı dilekçeleri yükleniyor...
                      </div>
                    </td>
                  </tr>
                ) : petitions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-400">
                      Kayıtlı kömür yardımı dilekçesi bulunamadı.
                    </td>
                  </tr>
                ) : (
                  petitions.map((rec, idx) => {
                    const hasAccess = canAccessPetitionRecord(rec);
                    const canEdit = isPetitionEditable(rec);
                    const isBusy = loadingContentId === rec._id;
                    const rowNumber = (page - 1) * pageSize + idx + 1;
                    const cd: CoalPetitionData = rec.coalData || {
                      householdSize: 1,
                      totalHouseholdIncome: 0,
                      perCapitaIncome: 0,
                      isRenter: false,
                      housingStatus: "Ev Sahibi",
                      rentAmount: 0,
                      hasDebt: false,
                      debtAmount: 0,
                    };
                    const isBelowLimit = cd.perCapitaIncome <= povertyThreshold;

                    return (
                      <tr
                        key={rec._id}
                        onClick={() => {
                          if (!hasAccess) {
                            toast.error(
                              "Diğer personellerin aldığı dilekçeleri görüntüleyemez ve müdahale edemezsiniz."
                            );
                            return;
                          }
                          handleOpenPetition(rec, "preview");
                        }}
                        className={`${
                          idx % 2 === 1 ? "bg-slate-50/95" : "bg-white"
                        } hover:bg-amber-50/70 transition-colors ${
                          hasAccess ? "cursor-pointer" : "cursor-default"
                        } group`}
                      >
                        <td className="py-3 px-3 align-middle text-center font-mono text-xs font-bold text-slate-500 tabular-nums">
                          {rowNumber}
                        </td>

                        <td className="py-3 px-3 align-middle">
                          <div className="font-bold text-slate-900 group-hover:text-amber-900 transition-colors uppercase">
                            {highlightMatch(rec.citizenName, debouncedSearch)}
                          </div>
                          <div className="font-mono text-xs font-semibold text-slate-500 mt-0.5">
                            TC: {highlightMatch(rec.tcNo, debouncedSearch)}
                          </div>
                          {(cd.neighborhood || cd.address || cd.phone) && (
                            <div className="text-[11px] text-slate-600 mt-0.5 flex flex-wrap items-center gap-2">
                              {(cd.neighborhood || cd.address) && (
                                <span className="inline-flex items-center gap-0.5 max-w-[230px] truncate">
                                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                                  {highlightMatch(
                                    [cd.neighborhood, cd.address].filter(Boolean).join(" "),
                                    debouncedSearch
                                  )}
                                </span>
                              )}
                              {cd.phone && (
                                <span className="inline-flex items-center gap-0.5 font-mono">
                                  <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                  {highlightMatch(cd.phone, debouncedSearch)}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-middle">
                          <div className="font-extrabold text-slate-900 tabular-nums">
                            {formatCurrencyTR(cd.totalHouseholdIncome)} ₺
                          </div>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-slate-200/70 text-slate-700 mt-0.5">
                            <Users className="w-3 h-3 text-slate-500" />
                            {cd.householdSize} Kişi
                          </span>
                        </td>

                        <td className="py-3 px-3 align-middle">
                          <div
                            className={`inline-flex flex-col px-3 py-1.5 rounded-xl border-2 ${
                              isBelowLimit
                                ? "bg-emerald-50 border-emerald-400 text-emerald-900"
                                : "bg-red-50 border-red-400 text-red-900"
                            }`}
                          >
                            <div className="text-sm font-black tabular-nums">
                              {formatCurrencyTR(cd.perCapitaIncome)} ₺ / Kişi
                            </div>
                            <span
                              className={`mt-0.5 inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider ${
                                isBelowLimit ? "text-emerald-700" : "text-red-700"
                              }`}
                            >
                              <span
                                className={`w-2 h-2 rounded-full ${
                                  isBelowLimit ? "bg-emerald-600" : "bg-red-600"
                                }`}
                              />
                              {isBelowLimit ? "Muhtaçlık Sınırı Altında" : "Muhtaçlık Sınırı Üstünde"}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-3 align-middle">
                          {cd.isRenter ? (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                                <Home className="w-3 h-3" />
                                Kiracı
                              </span>
                              <div className="text-xs font-extrabold text-slate-800 tabular-nums mt-1">
                                {formatCurrencyTR(cd.rentAmount)} ₺ / Ay
                              </div>
                            </div>
                          ) : (
                            <div>
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-200/70 text-slate-700">
                                {cd.housingStatus || "Ev Sahibi"}
                              </span>
                              <div className="text-[11px] font-bold text-slate-500 tabular-nums mt-0.5">
                                0 ₺
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-middle max-w-[230px]">
                          {cd.hasDebt || cd.debtAmount > 0 ? (
                            <div>
                              <div className="text-xs font-extrabold text-purple-900 tabular-nums">
                                Borç: {formatCurrencyTR(cd.debtAmount)} ₺
                              </div>
                              {cd.debtDescription && (
                                <div className="text-[11px] text-slate-600 truncate">
                                  {cd.debtDescription}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="text-xs text-slate-400 font-medium">Borç Yok</div>
                          )}
                          {cd.householdNotes && (
                            <div
                              className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200/80 rounded-lg px-2 py-0.5 mt-1 truncate"
                              title={cd.householdNotes}
                            >
                              {highlightMatch(cd.householdNotes, debouncedSearch)}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-middle">
                          <div className="text-xs font-semibold text-slate-700 truncate">
                            {formatStaffDisplayName(
                              rec.createdBy?.name,
                              undefined,
                              rec.createdBy?.email,
                              "-"
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {formatDateDotTR(rec.createdAt)}
                          </div>
                        </td>

                        <td
                          className="py-3 px-3 align-middle text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {hasAccess ? (
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleOpenPetition(rec, "preview")}
                                aria-label="Dilekçeyi görüntüle ve yazdır"
                                className="w-7.5 h-7.5 rounded-lg bg-slate-100 hover:bg-blue-600 text-slate-700 hover:text-white inline-flex items-center justify-center transition-colors shrink-0"
                                title="Görüntüle / Yazdır / Word İndir"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleOpenPetition(rec, "useAsTemplate")}
                                className="h-7.5 px-2 rounded-lg text-[11px] font-extrabold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                                title="Bu dilekçeyi şablon olarak kullanıp yeni dilekçe oluştur"
                              >
                                <CopyPlus className="w-3 h-3 shrink-0" />
                                <span>Şablon</span>
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSetAsDefaultTemplate(rec)}
                                  aria-label="Varsayılan şablon yap"
                                  className="w-7.5 h-7.5 rounded-lg text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition-colors inline-flex items-center justify-center shrink-0"
                                  title="Bu dilekçeyi tüm özellikleri ile varsayılan şablon yap"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleOpenPetition(rec, "edit")}
                                  aria-label="Dilekçeyi düzenle"
                                  className="w-7.5 h-7.5 rounded-lg text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 transition-colors inline-flex items-center justify-center shrink-0"
                                  title="Düzenle"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeletePetition(rec)}
                                aria-label="Dilekçeyi sil"
                                className="w-7.5 h-7.5 rounded-lg text-red-600 bg-red-50 hover:bg-red-100 border border-red-200/80 transition-colors inline-flex items-center justify-center shrink-0"
                                title="Sil"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-400 text-[11px] font-semibold select-none"
                              title="Diğer personellerin aldığı dilekçeleri görüntüleyemez ve müdahale edemezsiniz"
                            >
                              <Lock className="w-3 h-3" />
                              <span>Başka Personel</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            /* ============================================================= */
            /* GENEL DİLEKÇELER TABLOSU (ZEBRA DESENLİ)                      */
            /* ============================================================= */
            <table className="w-full table-fixed text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-800 text-white border-b border-slate-700 text-[11px] font-bold uppercase tracking-wider">
                  <th scope="col" className="py-3 px-3 w-[52px] text-center">
                    No
                  </th>
                  <th scope="col" className="py-3 px-3 w-[124px]">
                    Tür
                  </th>
                  <th scope="col" className="py-3 px-3 w-[22%]">
                    Dilekçe Sahibi / T.C.
                  </th>
                  <th scope="col" className="py-3 px-3">
                    Konu / Not / Muhtaçlık Özeti
                  </th>
                  <th scope="col" className="py-3 px-3 w-[14%]">
                    Alan Personel
                  </th>
                  <th scope="col" className="py-3 px-3 w-[106px]">
                    Tarih
                  </th>
                  <th
                    scope="col"
                    className={`py-3 px-3 text-right ${
                      isSuperAdmin ? "w-[244px]" : "w-[208px]"
                    }`}
                  >
                    İşlemler
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-500">
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                        Dilekçeler yükleniyor...
                      </div>
                    </td>
                  </tr>
                ) : petitions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-400">
                      Kayıtlı dilekçe bulunamadı.
                    </td>
                  </tr>
                ) : (
                  petitions.map((rec, idx) => {
                    const hasAccess = canAccessPetitionRecord(rec);
                    const canEdit = isPetitionEditable(rec);
                    const isBusy = loadingContentId === rec._id;
                    const rowNumber = (page - 1) * pageSize + idx + 1;
                    const cd = rec.coalData;
                    const isBelowLimit = (cd?.perCapitaIncome ?? 0) <= povertyThreshold;

                    return (
                      <tr
                        key={rec._id}
                        onClick={() => {
                          if (!hasAccess) {
                            toast.error(
                              "Diğer personellerin aldığı dilekçeleri görüntüleyemez ve müdahale edemezsiniz."
                            );
                            return;
                          }
                          handleOpenPetition(rec, "preview");
                        }}
                        className={`${
                          idx % 2 === 1 ? "bg-slate-50/95" : "bg-white"
                        } hover:bg-blue-50/60 transition-colors ${
                          hasAccess ? "cursor-pointer" : "cursor-default"
                        } group`}
                      >
                        <td className="py-3 px-3 align-middle text-center font-mono text-xs font-bold text-slate-500 tabular-nums">
                          {rowNumber}
                        </td>

                        <td className="py-3 px-3 align-middle overflow-hidden">
                          {rec.petitionType === "komur" ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                              <Flame className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>Kömür Matbu</span>
                            </span>
                          ) : rec.petitionType === "matbu" ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                              <FileCheck2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>Matbu</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-200">
                              <FilePlus2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                              <span>Detaylı</span>
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 align-middle min-w-0 overflow-hidden">
                          <div className="font-bold text-slate-900 group-hover:text-blue-700 truncate transition-colors uppercase">
                            {highlightMatch(rec.citizenName, debouncedSearch)}
                          </div>
                          <div className="font-mono text-xs font-semibold text-slate-500 truncate mt-0.5">
                            TC: {highlightMatch(rec.tcNo, debouncedSearch)}
                          </div>
                        </td>

                        <td className="py-3 px-3 align-middle min-w-0 overflow-hidden">
                          {rec.petitionType === "komur" && cd ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-extrabold border ${
                                  isBelowLimit
                                    ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                                    : "bg-red-50 border-red-300 text-red-800"
                                }`}
                              >
                                Kişi Başı: {formatCurrencyTR(cd.perCapitaIncome)} ₺
                              </span>
                              <span className="text-xs text-slate-500">
                                ({formatCurrencyTR(cd.totalHouseholdIncome)} ₺ / {cd.householdSize} Kişi)
                              </span>
                            </div>
                          ) : (
                            <div className="text-slate-600 text-xs sm:text-sm truncate uppercase">
                              {rec.subject ? highlightMatch(rec.subject, debouncedSearch) : "-"}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-middle min-w-0 overflow-hidden">
                          <div className="flex items-center gap-1.5 min-w-0 text-xs font-semibold text-slate-700">
                            <UserIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                            <span className="truncate">
                              {formatStaffDisplayName(
                                rec.createdBy?.name,
                                undefined,
                                rec.createdBy?.email,
                                "-"
                              )}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-3 align-middle overflow-hidden">
                          <span className="block text-xs font-mono font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDateDotTR(rec.createdAt)}
                          </span>
                        </td>

                        <td
                          className="py-3 px-3 align-middle text-right overflow-hidden"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {hasAccess ? (
                            <div className="inline-flex items-center justify-end gap-1 max-w-full">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleOpenPetition(rec, "preview")}
                                aria-label="Dilekçeyi görüntüle ve yazdır"
                                className="w-7.5 h-7.5 rounded-lg bg-slate-100 hover:bg-blue-600 text-slate-700 hover:text-white inline-flex items-center justify-center transition-colors shrink-0"
                                title="Görüntüle / Yazdır / Word İndir"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleOpenPetition(rec, "useAsTemplate")}
                                className="h-7.5 px-2 rounded-lg text-[11px] font-extrabold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                                title="Bu dilekçeyi şablon olarak kullanıp yeni dilekçe oluştur"
                              >
                                <CopyPlus className="w-3 h-3 shrink-0" />
                                <span>Şablon</span>
                              </button>
                              {isSuperAdmin && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSetAsDefaultTemplate(rec)}
                                  aria-label="Varsayılan şablon yap"
                                  className="w-7.5 h-7.5 rounded-lg text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition-colors inline-flex items-center justify-center shrink-0"
                                  title="Bu dilekçeyi tüm özellikleri ile varsayılan şablon yap"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {canEdit && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleOpenPetition(rec, "edit")}
                                  aria-label="Dilekçeyi düzenle"
                                  className="w-7.5 h-7.5 rounded-lg text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 transition-colors inline-flex items-center justify-center shrink-0"
                                  title="Düzenle"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeletePetition(rec)}
                                aria-label="Dilekçeyi sil"
                                className="w-7.5 h-7.5 rounded-lg text-red-600 bg-red-50 hover:bg-red-100 border border-red-200/80 transition-colors inline-flex items-center justify-center shrink-0"
                                title="Sil"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-400 text-[11px] font-semibold select-none"
                              title="Diğer personellerin aldığı dilekçeleri görüntüleyemez ve müdahale edemezsiniz"
                            >
                              <Lock className="w-3 h-3" />
                              <span>Başka Personel</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Sayfalama (Varsayılan 50, Seçenekler: 50, 100, 250, 500) */}
        <PaginationControls
          currentPage={page}
          totalPages={totalPages}
          totalRecords={totalRecords}
          pageSize={pageSize}
          pageSizeOptions={[50, 100, 250, 500]}
          onPageChange={(nextPage) => setPage(nextPage)}
          onPageSizeChange={(nextSize) => {
            setPageSize(nextSize);
            setPage(1);
          }}
        />
      </div>

      {/* ================================================================= */}
      {/* ŞABLON YÖNETİM MODALI                                             */}
      {/* ================================================================= */}
      {isTemplateModalOpen && isSuperAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setIsTemplateModalOpen(false)}
          />
          <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-100 p-6 z-10 space-y-5">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-100 text-blue-600 rounded-2xl">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Word (.docx) Dilekçe Şablonlarını Yönet
                  </h3>
                  <p className="text-xs text-slate-500">
                    Detaylı, Matbu ve Kömür Yardımı dilekçe şablonlarını (.docx) buradan yükleyip güncelleyebilirsiniz.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsTemplateModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Detaylı Dilekçe Şablonu */}
              <div className="p-4 rounded-2xl border-2 border-indigo-100 bg-indigo-50/40 space-y-3 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-indigo-100 text-indigo-800">
                      Detaylı Dilekçe Şablonu
                    </span>
                    {templates.detayli ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                  </div>
                  {templates.detayli ? (
                    <div className="text-xs text-slate-600 space-y-1">
                      <p className="font-bold text-slate-800 truncate">{templates.detayli.fileName}</p>
                      <p>Güncelleme: {formatDateDotTR(templates.detayli.updatedAt)}</p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Henüz şablon yüklenmemiş.</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={uploadingType === "detayli"}
                  onClick={() => detayliInputRef.current?.click()}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  <UploadCloud className="w-4 h-4" />
                  {uploadingType === "detayli"
                    ? "Yükleniyor..."
                    : templates.detayli
                      ? "Şablonu Değiştir (.docx)"
                      : "Şablon Yükle (.docx)"}
                </button>
              </div>

              {/* Matbu Dilekçe Şablonu */}
              <div className="p-4 rounded-2xl border-2 border-emerald-100 bg-emerald-50/40 space-y-3 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800">
                      Matbu Dilekçe Şablonu
                    </span>
                    {templates.matbu ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                  </div>
                  {templates.matbu ? (
                    <div className="text-xs text-slate-600 space-y-1">
                      <p className="font-bold text-slate-800 truncate">{templates.matbu.fileName}</p>
                      <p>Güncelleme: {formatDateDotTR(templates.matbu.updatedAt)}</p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Henüz şablon yüklenmemiş.</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={uploadingType === "matbu"}
                  onClick={() => matbuInputRef.current?.click()}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  <UploadCloud className="w-4 h-4" />
                  {uploadingType === "matbu"
                    ? "Yükleniyor..."
                    : templates.matbu
                      ? "Şablonu Değiştir (.docx)"
                      : "Şablon Yükle (.docx)"}
                </button>
              </div>

              {/* Kömür Yardımı Dilekçe Şablonu */}
              <div className="p-4 rounded-2xl border-2 border-amber-200 bg-amber-50/50 space-y-3 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="px-2.5 py-1 rounded-full text-xs font-extrabold bg-amber-100 text-amber-900 inline-flex items-center gap-1">
                      <Flame className="w-3.5 h-3.5 text-amber-700" />
                      Kömür Yardımı Şablonu
                    </span>
                    {templates.komur ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                    )}
                  </div>
                  {templates.komur ? (
                    <div className="text-xs text-slate-600 space-y-1">
                      <p className="font-bold text-slate-800 truncate">{templates.komur.fileName}</p>
                      <p>Güncelleme: {formatDateDotTR(templates.komur.updatedAt)}</p>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Henüz kömür yardımı şablonu yüklenmemiş.</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={uploadingType === "komur"}
                  onClick={() => komurInputRef.current?.click()}
                  className="w-full py-2.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                >
                  <UploadCloud className="w-4 h-4" />
                  {uploadingType === "komur"
                    ? "Yükleniyor..."
                    : templates.komur
                      ? "Şablonu Değiştir (.docx)"
                      : "Şablon Yükle (.docx)"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* DİLEKÇE ÖNİZLEME & TEK SAYFA A4 ÇIKTI MODALI                      */}
      {/* ================================================================= */}
      {previewPetition && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 print:static print:block print:p-0">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm print:hidden"
            onClick={() => setPreviewPetition(null)}
          />
          <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-100 p-6 z-10 max-h-[92vh] flex flex-col print:max-w-none print:max-h-none print:block print:shadow-none print:border-none print:p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 print:hidden">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-slate-900 uppercase">
                    {previewPetition.citizenName}
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold ${
                      previewPetition.petitionType === "komur"
                        ? "bg-amber-100 text-amber-900"
                        : previewPetition.petitionType === "matbu"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-indigo-100 text-indigo-800"
                    }`}
                  >
                    {getPetitionTypeLabel(previewPetition.petitionType)}
                  </span>
                </div>
                <p className="text-xs text-slate-500 font-mono">
                  TC: {previewPetition.tcNo} • Alan:{" "}
                  {formatStaffDisplayName(
                    previewPetition.createdBy?.name,
                    undefined,
                    previewPetition.createdBy?.email,
                    "-"
                  )}{" "}
                  • {formatDateDotTR(previewPetition.createdAt)}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const rec = previewPetition;
                    const now = new Date();
                    setPreviewPetition(null);
                    setEditingId(null);
                    setEditorType(rec.petitionType);
                    setEditorDateStr(formatDateDotTR(now));
                    setCitizenName("");
                    setTcNo("");
                    setSubject(
                      (
                        rec.subject || (rec.petitionType === "komur" ? "KÖMÜR YARDIMI" : "")
                      ).toLocaleUpperCase("tr-TR")
                    );
                    setCoalForm(DEFAULT_COAL_FORM);
                    const resolvedName = formatStaffDisplayName(
                      session?.user?.name,
                      userRole,
                      session?.user?.email
                    );
                    setEditorStaffInfo({
                      name: resolvedName,
                      title: formatStaffDisplayTitle(
                        (session?.user as any)?.title,
                        userRole,
                        resolvedName,
                        session?.user?.email
                      ),
                    });
                    setEditorInitialHtml(
                      normalizePetitionTableHtml(
                        applyPetitionDateToHtml(rec.htmlContent || "<p></p>", now, true),
                        rec.petitionType
                      )
                    );
                    setEditorMode(true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Şablon Olarak Kullan
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => handleSetAsDefaultTemplate(previewPetition)}
                    className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Varsayılan Şablon Yap
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePrintCurrent}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Yazdır / PDF
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const { downloadPetitionAsDocx } = await import("@/lib/petitionDocx");
                    const staffName = formatStaffDisplayName(
                      previewPetition.createdBy?.name,
                      undefined,
                      previewPetition.createdBy?.email
                    );
                    await downloadPetitionAsDocx(
                      previewPetition.htmlContent,
                      `${previewPetition.citizenName}_${previewPetition.petitionType}_Dilekce`,
                      {
                        name: staffName,
                        title: formatStaffDisplayTitle(
                          previewPetition.createdBy?.title,
                          undefined,
                          staffName,
                          previewPetition.createdBy?.email
                        ),
                      }
                    );
                    toast.success("Word (.docx) dosyası indirildi.");
                  }}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Word (.docx)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPetition(null)}
                  className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Kömür Yardımı Dilekçesi Kayıtlı Veri Özeti (Yazdırmada Gizli) */}
            {previewPetition.petitionType === "komur" && previewPetition.coalData && (
              <div className="mt-3 p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200/90 space-y-1.5 text-xs print:hidden">
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`px-3 py-1 rounded-xl font-extrabold border ${
                      previewPetition.coalData.perCapitaIncome <= povertyThreshold
                        ? "bg-emerald-100 border-emerald-400 text-emerald-900"
                        : "bg-red-100 border-red-400 text-red-900"
                    }`}
                  >
                    Kişi Başı Muhtaçlık: {formatCurrencyTR(previewPetition.coalData.perCapitaIncome)} ₺ (
                    {previewPetition.coalData.perCapitaIncome <= povertyThreshold
                      ? "Sınır Altında / Uygun"
                      : "Sınır Üstünde"}
                    )
                  </span>
                  <span className="text-slate-700">
                    <strong>Hane Geliri:</strong>{" "}
                    {formatCurrencyTR(previewPetition.coalData.totalHouseholdIncome)} ₺ (
                    {previewPetition.coalData.householdSize} Kişi)
                  </span>
                  <span className="text-slate-700">
                    <strong>Konut:</strong>{" "}
                    {previewPetition.coalData.isRenter
                      ? `Kiracı (${formatCurrencyTR(previewPetition.coalData.rentAmount)} ₺)`
                      : `${previewPetition.coalData.housingStatus || "Ev Sahibi"} (0 ₺)`}
                  </span>
                  <span className="text-slate-700">
                    <strong>Borç:</strong>{" "}
                    {previewPetition.coalData.hasDebt || previewPetition.coalData.debtAmount > 0
                      ? `${formatCurrencyTR(previewPetition.coalData.debtAmount)} ₺ ${
                          previewPetition.coalData.debtDescription
                            ? `(${previewPetition.coalData.debtDescription})`
                            : ""
                        }`
                      : "Yok"}
                  </span>
                </div>
                {previewPetition.coalData.householdNotes && (
                  <div className="text-slate-800 pt-1 border-t border-amber-200/60">
                    <strong>Hane Bilgileri:</strong> {previewPetition.coalData.householdNotes}
                  </div>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto overflow-x-auto bg-slate-100 p-2 sm:p-8 rounded-2xl mt-4 print:bg-white print:p-0 print:mt-0 print:overflow-hidden">
              <style>{`@media print {
                @page { size: A4 portrait; margin: 0; }
                html, body {
                  background: #fff !important;
                  width: 210mm !important;
                  height: 297mm !important;
                  max-height: 297mm !important;
                  min-height: 0 !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  overflow: hidden !important;
                }
                [data-petition-a4-sheet="true"] {
                  width: 210mm !important;
                  min-width: 210mm !important;
                  max-width: 210mm !important;
                  min-height: 294mm !important;
                  max-height: 296mm !important;
                  height: auto !important;
                  box-sizing: border-box !important;
                  page-break-inside: avoid !important;
                  page-break-after: avoid !important;
                  break-inside: avoid !important;
                  overflow: hidden !important;
                  zoom: var(--petition-print-zoom, 1) !important;
                }
                [data-petition-a4-content="true"],
                [data-petition-a4-footer="true"] {
                  flex-shrink: 0 !important;
                }
                #react-hot-toast,
                .toaster,
                [data-toaster-wrapper],
                [data-hot-toast],
                div[role="status"],
                div[aria-live="polite"],
                div[aria-live="assertive"],
                body > div[style*="fixed"],
                body > div[style*="position: fixed"] {
                  display: none !important;
                  visibility: hidden !important;
                  opacity: 0 !important;
                }
                [data-matbu-title],
                div[style*="fit-content"] {
                  margin-top: 10pt !important;
                  margin-bottom: 12pt !important;
                  margin-left: auto !important;
                  margin-right: auto !important;
                }
              }`}</style>
              <div
                data-petition-a4-sheet="true"
                className="w-[210mm] min-w-[210mm] max-w-[210mm] min-h-[294mm] print:w-[210mm] print:max-w-[210mm] print:min-h-[294mm] print:h-auto box-border mx-auto bg-white shadow-md border border-slate-200 px-[14mm] py-[10mm] print:px-[14mm] print:py-[10mm] text-slate-900 print:shadow-none print:border-none flex flex-col justify-between"
              >
                <div data-petition-a4-content="true" className="shrink-0">
                  <div className="flex justify-center mb-2.5">
                    <img
                      src="/logo-vakif.jpg"
                      alt="Vakıf Logosu"
                      className="w-15 h-15 object-contain rounded-full"
                    />
                  </div>
                  <div
                    className={`text-slate-900 text-[13px] leading-[1.32] [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_p]:m-0 [&_p]:leading-[1.32] [&_table]:w-full [&_table]:!mt-[14pt] [&_table]:border-collapse [&_tr]:!h-auto [&_td]:!py-1 [&_td]:!px-2.5 [&_td]:!align-middle [&_td_p]:!m-0 [&_td_p]:!leading-[1.3] [&_th]:!py-1 [&_th]:!px-2.5 [&_th]:!align-middle [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_[data-live-field]]:!font-normal [&_[data-live-field]]:uppercase [&_[data-value-cell='true']]:!font-normal [&_[data-value-cell='true']]:uppercase [&_[data-value-cell='true']_strong]:!font-normal [&_[data-value-cell='true']_b]:!font-normal ${
                      previewPetition.petitionType === "matbu"
                        ? "[&_td]:!border-0 [&_th]:!border-0"
                        : "[&_td]:border [&_td]:border-black [&_th]:border [&_th]:border-black"
                    }`}
                    dangerouslySetInnerHTML={{ __html: previewPetition.htmlContent }}
                  />
                </div>

                {/* Standart Altbilgi */}
                <div
                  data-petition-a4-footer="true"
                  className="shrink-0 pt-6 mt-4 flex justify-between items-end gap-6 text-[10.5px] leading-snug text-slate-600 select-none"
                >
                  <div className="space-y-0.5">
                    <p>Babademirtaş Mahallesi Sebil Sokak No:15/EDİRNE</p>
                    <p>Telefon No: 0 (284) 2120957 Faks No: 0(284) 2120957</p>
                    <p>e-Posta: edirnesydv@gmail.com</p>
                  </div>
                  <div className="space-y-0.5 text-left min-w-[200px]">
                    <p>
                      Bilgi için:{" "}
                      {formatStaffDisplayName(
                        previewPetition.createdBy?.name,
                        undefined,
                        previewPetition.createdBy?.email
                      )}
                    </p>
                    <p>
                      {formatStaffDisplayTitle(
                        previewPetition.createdBy?.title,
                        undefined,
                        previewPetition.createdBy?.name,
                        previewPetition.createdBy?.email
                      )}
                    </p>
                    <p>Telefon No: 0 (284) 2120957</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Silme Onay Modalı */}
      <ModernConfirmDialog
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        type={confirmState.type}
        isLoading={confirmState.isLoading}
        onConfirm={confirmState.onConfirm}
        onClose={() => setConfirmState((p) => ({ ...p, isOpen: false }))}
      />
    </div>
  );
}
