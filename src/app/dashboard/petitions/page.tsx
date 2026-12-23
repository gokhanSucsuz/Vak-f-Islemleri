"use client";

import {
  Fragment,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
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
  BarChart3,
  Plus,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ClipboardCheck,
  Clock,
  Send,
  Filter,
  Archive,
  ArchiveRestore,
  FolderOpen,
} from "lucide-react";
import ModernConfirmDialog, { DialogType } from "@/components/ModernConfirmDialog";
import PaginationControls from "@/components/PaginationControls";
import {
  formatStaffDisplayName,
  formatStaffDisplayTitle,
  replaceSuperAdminLabel,
} from "@/lib/staffIdentity";
import {
  extractAndCleanTC,
  extractNeighborhoodAndAddress,
  formatCombinedAddress,
  normalizeNeighborhoodLabel,
  extractStreetNameFromAddress,
  turkishIncludes,
} from "@/lib/turkish";

type PetitionKind = "detayli" | "matbu" | "komur";
type PetitionMainTab = "detayli" | "matbu" | "komur" | "istatistik";
type CoalQuickFilter =
  | "all"
  | "eligible"
  | "over"
  | "renter"
  | "debtor"
  | "unreported"
  | "reported";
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
  householdNo?: string;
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
  householdNo: string;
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
  householdNo: "",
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

/**
 * Kontrollü input/textarea alanlarında imleç (caret) konumunu hesaplamak için yardımcı.
 */
function computeCaretForTransformedValue(
  raw: string,
  caretIndex: number,
  transformPrefix: (prefix: string) => string,
  maxAllowedLen?: number
): number {
  const safeSlice = raw.slice(0, Math.max(0, Math.min(raw.length, caretIndex)));
  const transformedLen = transformPrefix(safeSlice).length;
  return typeof maxAllowedLen === "number"
    ? Math.min(maxAllowedLen, transformedLen)
    : transformedLen;
}

/**
 * Hane numarasını boşluklardan, '#' işaretinden ve tamamen rakamsa baştaki sıfırlardan
 * arındırarak tekil karşılaştırma ve kayıt için standartlaştırır.
 */
function normalizeHouseholdNoClient(raw: string | undefined | null): string {
  if (!raw) return "";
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

/**
 * Boşluklu ("0 555 555 55 55"), parantezli, tireli veya +90/0090 önekli telefon verisini
 * kayıpsız olarak standart 11 haneli Türkiye rakam dizisine (05XXXXXXXXX) dönüştürür.
 */
function normalizeTurkishPhoneDigits(raw: string | undefined | null): string {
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

/**
 * Türkiye telefon numarasını yazarken ve yapıştırırken otomatik olarak
 * "0 555 555 55 55" formatında gösterir.
 */
function formatTurkishPhone(raw: string | undefined | null): string {
  const d = normalizeTurkishPhoneDigits(raw);
  if (!d) return "";
  if (!d.startsWith("0")) {
    if (d.length <= 3) return d;
    if (d.length <= 6) return `${d.slice(0, 3)} ${d.slice(3)}`;
    if (d.length <= 8) return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
    return `${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6, 8)} ${d.slice(8, 10)}`;
  }
  if (d.length <= 1) return d;
  if (d.length <= 4) return `${d.slice(0, 1)} ${d.slice(1)}`;
  if (d.length <= 7) return `${d.slice(0, 1)} ${d.slice(1, 4)} ${d.slice(4)}`;
  if (d.length <= 9) return `${d.slice(0, 1)} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  return `${d.slice(0, 1)} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9, 11)}`;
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

interface PetitionReviewLinkInfo {
  reviewId: string;
  status: "pending" | "reviewed";
  transferredAt: string;
  transferredByName: string;
  reviewedAt?: string | null;
  reviewedByName?: string | null;
  reviewNotes?: string;
  waitingDays: number;
}

interface CoalPetitionReportInfo {
  batchId: string;
  batchNo: number;
  format: "excel" | "pdf";
  reportedAt: string;
  reportedByName: string;
}

interface CoalReportBatchListItem {
  _id: string;
  batchNo: number;
  format: "excel" | "pdf";
  recordCount: number;
  activeExistingCount: number;
  eligibleCount: number;
  overLimitCount: number;
  povertyThreshold: number;
  filterLabel: string;
  status: "active" | "cancelled";
  createdAt: string;
  createdByName: string;
  cancelledAt?: string | null;
  cancelledByName?: string | null;
  cancelReason?: string;
  citizensPreview: Array<{
    _id: string;
    citizenName: string;
    tcNo: string;
    householdNo: string;
    perCapitaIncome: number;
  }>;
}

interface PetitionRecord {
  _id: string;
  petitionType: PetitionKind;
  citizenName: string;
  tcNo: string;
  subject?: string;
  coalData?: CoalPetitionData | null;
  coalReportInfo?: CoalPetitionReportInfo | null;
  reviewInfo?: PetitionReviewLinkInfo | null;
  isArchived?: boolean;
  archivedAt?: string | null;
  archiveYear?: number | null;
  archiveLabel?: string;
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
  const [activeTab, setActiveTab] = useState<PetitionMainTab>("detayli");
  const [typeFilter, setTypeFilter] = useState<PetitionFilterType>("detayli");
  const [coalFilter, setCoalFilter] = useState<CoalQuickFilter>("all");
  const [staffFilter, setStaffFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<PetitionSortBy>("date_desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [stats, setStats] = useState<{
    totalCount: number;
    detayliCount: number;
    matbuCount: number;
    komurCount: number;
    archivedKomurCount: number;
    archiveYears: Array<{
      year: number;
      count: number;
      latestArchivedAt?: string | null;
    }>;
    coalStats: {
      filteredKomurCount?: number;
      eligibleCount: number;
      overLimitCount: number;
      renterCount: number;
      debtorCount: number;
      reportedCount?: number;
      unreportedCount?: number;
      activeBatchCount?: number;
      avgPerCapitaIncome: number;
      totalIncomeSum: number;
      totalDebtSum: number;
      totalHouseholdMembers: number;
    };
    staffBreakdown: Array<{
      userId: string;
      name: string;
      email: string;
      role?: string;
      detayli: number;
      matbu: number;
      komur: number;
      archivedKomur: number;
      total: number;
    }>;
  }>({
    totalCount: 0,
    detayliCount: 0,
    matbuCount: 0,
    komurCount: 0,
    archivedKomurCount: 0,
    archiveYears: [],
    coalStats: {
      filteredKomurCount: 0,
      eligibleCount: 0,
      overLimitCount: 0,
      renterCount: 0,
      debtorCount: 0,
      reportedCount: 0,
      unreportedCount: 0,
      activeBatchCount: 0,
      avgPerCapitaIncome: 0,
      totalIncomeSum: 0,
      totalDebtSum: 0,
      totalHouseholdMembers: 0,
    },
    staffBreakdown: [],
  });

  // Kömür Dilekçeleri Arşiv Sekmesi & RAR İndirme Durumları
  const [coalSubTab, setCoalSubTab] = useState<"active" | "archive">("active");
  const [selectedArchiveYear, setSelectedArchiveYear] = useState<string>("all");
  const [downloadingRar, setDownloadingRar] = useState(false);
  const [rarProgress, setRarProgress] = useState<{ done: number; total: number } | null>(null);
  const [isArchiveModalOpen, setIsArchiveModalOpen] = useState(false);
  const [archiveYearMode, setArchiveYearMode] = useState<"fixed" | "byCreatedAt">("fixed");
  const [archiveYearInput, setArchiveYearInput] = useState<string>(
    String(new Date().getFullYear())
  );
  const [archiveLabelInput, setArchiveLabelInput] = useState<string>("");
  const [downloadRarBeforeArchive, setDownloadRarBeforeArchive] = useState(false);
  const [archivingCoal, setArchivingCoal] = useState(false);
  const [restoringPetitionId, setRestoringPetitionId] = useState<string | null>(null);

  const handleSelectTab = useCallback(
    (tab: PetitionMainTab) => {
      setActiveTab(tab);
      setPage(1);
      if (tab === "detayli") {
        setTypeFilter("detayli");
        setCoalFilter("all");
        setSortBy((prev) =>
          ["date_desc", "date_asc", "name_asc", "name_desc"].includes(prev) ? prev : "date_desc"
        );
      } else if (tab === "matbu") {
        setTypeFilter("matbu");
        setCoalFilter("all");
        setSortBy((prev) =>
          ["date_desc", "date_asc", "name_asc", "name_desc"].includes(prev) ? prev : "date_desc"
        );
      } else if (tab === "komur") {
        setTypeFilter("komur");
        setSortBy("per_capita_asc");
      }
    },
    []
  );

  // Poverty Threshold (Güncel Kişi Başı Muhtaçlık Tutarı)
  const [povertyThreshold, setPovertyThreshold] = useState<number>(7368);
  const [thresholdDraft, setThresholdDraft] = useState<string>("7368");
  const [isEditingThreshold, setIsEditingThreshold] = useState(false);
  const [savingThreshold, setSavingThreshold] = useState(false);
  const [exportingReport, setExportingReport] = useState<"excel" | "pdf" | null>(null);
  const [isCoalBatchesModalOpen, setIsCoalBatchesModalOpen] = useState(false);
  const [coalBatchesLoading, setCoalBatchesLoading] = useState(false);
  const [coalBatches, setCoalBatches] = useState<CoalReportBatchListItem[]>([]);
  const [coalBatchesSummary, setCoalBatchesSummary] = useState<{
    activeBatchCount: number;
    cancelledBatchCount: number;
    totalBatchCount: number;
    totalCoalCount: number;
    totalReportedCount: number;
    totalUnreportedCount: number;
  }>({
    activeBatchCount: 0,
    cancelledBatchCount: 0,
    totalBatchCount: 0,
    totalCoalCount: 0,
    totalReportedCount: 0,
    totalUnreportedCount: 0,
  });
  const [expandedBatchId, setExpandedBatchId] = useState<string | null>(null);
  const [redownloadingBatchKey, setRedownloadingBatchKey] = useState<string | null>(null);
  const [cancellingBatchId, setCancellingBatchId] = useState<string | null>(null);

  // Mahalle & Sokak Bazlı İstatistiksel Rapor Modalı
  const geoReportDialogRef = useRef<HTMLDialogElement>(null);
  const [geoReportOpen, setGeoReportOpen] = useState(false);
  const [geoReportLoading, setGeoReportLoading] = useState(false);
  const [geoReportRecords, setGeoReportRecords] = useState<PetitionRecord[]>([]);
  const [geoNeighborhoodFilter, setGeoNeighborhoodFilter] = useState<string>("ALL");
  const [geoStreetFilter, setGeoStreetFilter] = useState<string>("ALL");
  const [geoStreetSearch, setGeoStreetSearch] = useState<string>("");
  const [geoStatusFilter, setGeoStatusFilter] = useState<
    "all" | "eligible" | "over" | "unreported" | "reported"
  >("all");
  const [geoViewMode, setGeoViewMode] = useState<"grouped" | "streets" | "records">("grouped");
  const [expandedGeoNeighborhoods, setExpandedGeoNeighborhoods] = useState<Record<string, boolean>>(
    {}
  );
  const [exportingGeoReport, setExportingGeoReport] = useState<"pdf" | "excel" | null>(null);

  // Editor Workspace State (Sayfa içi Word Editörü)
  const [editorMode, setEditorMode] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorType, setEditorType] = useState<PetitionKind>("detayli");
  const [editorDateStr, setEditorDateStr] = useState<string>(() => formatDateDotTR(new Date()));
  const [citizenName, setCitizenName] = useState("");
  const [tcNo, setTcNo] = useState("");
  const [subject, setSubject] = useState("");
  const [citizenAddress, setCitizenAddress] = useState("");
  const [citizenPhone, setCitizenPhone] = useState("");
  const [isEditorDirty, setIsEditorDirty] = useState(false);
  const [coalForm, setCoalForm] = useState<CoalFormState>(DEFAULT_COAL_FORM);
  const [savedHouseholdNo, setSavedHouseholdNo] = useState<string>("");
  const [householdNoCheck, setHouseholdNoCheck] = useState<{
    status: "idle" | "checking" | "available" | "duplicate";
    checkedNo: string;
    dateStr?: string;
    staffName?: string;
  }>({ status: "idle", checkedNo: "" });
  const [editorInitialHtml, setEditorInitialHtml] = useState("");
  const [editorStaffInfo, setEditorStaffInfo] = useState<{ name: string; title: string }>({
    name: "",
    title: "",
  });
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const coalSheetRef = useRef<HTMLDivElement>(null);
  const [activeExcelCell, setActiveExcelCell] = useState<string>("A1");
  const [expandedCoalIds, setExpandedCoalIds] = useState<Record<string, boolean>>({});

  // Kontrollü input ve textarea (özellikle HANE BİLGİLERİ) alanlarında metnin ortasına
  // ekleme/silme yapılırken React commit aşamasından hemen sonra imleç konumunu korur.
  const pendingCaretRef = useRef<{
    el: HTMLInputElement | HTMLTextAreaElement;
    start: number;
    end: number;
    scrollTop: number;
  } | null>(null);

  const restoreCaretToElement = useCallback(
    (
      el: HTMLInputElement | HTMLTextAreaElement,
      start: number,
      end: number,
      scrollTop: number
    ) => {
      if (typeof document === "undefined" || document.activeElement !== el) return;
      try {
        const maxLen = el.value.length;
        const safeStart = Math.max(0, Math.min(maxLen, start));
        const safeEnd = Math.max(safeStart, Math.min(maxLen, end));
        if (el.selectionStart !== safeStart || el.selectionEnd !== safeEnd) {
          el.setSelectionRange(safeStart, safeEnd);
        }
        if (el instanceof HTMLTextAreaElement && el.scrollTop !== scrollTop) {
          el.scrollTop = scrollTop;
        }
      } catch {
        /* bazı input türleri selectionRange desteklemez */
      }
    },
    []
  );

  useLayoutEffect(() => {
    const pending = pendingCaretRef.current;
    if (!pending) return;
    pendingCaretRef.current = null;
    restoreCaretToElement(pending.el, pending.start, pending.end, pending.scrollTop);
  });

  const scheduleCaretRestore = useCallback(
    (
      el: HTMLInputElement | HTMLTextAreaElement,
      nextStart: number,
      nextEnd: number
    ) => {
      const scrollTop = el instanceof HTMLTextAreaElement ? el.scrollTop : 0;
      pendingCaretRef.current = {
        el,
        start: nextStart,
        end: nextEnd,
        scrollTop,
      };
      queueMicrotask(() => {
        restoreCaretToElement(el, nextStart, nextEnd, scrollTop);
      });
      requestAnimationFrame(() => {
        restoreCaretToElement(el, nextStart, nextEnd, scrollTop);
      });
    },
    [restoreCaretToElement]
  );

  const applyUppercaseKeepCaret = useCallback(
    (el: HTMLInputElement | HTMLTextAreaElement): string => {
      const raw = el.value;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const upper = raw.toLocaleUpperCase("tr-TR");
      if (start !== null && end !== null) {
        const nextStart = computeCaretForTransformedValue(raw, start, (p) =>
          p.toLocaleUpperCase("tr-TR")
        );
        const nextEnd = computeCaretForTransformedValue(raw, end, (p) =>
          p.toLocaleUpperCase("tr-TR")
        );
        scheduleCaretRestore(el, nextStart, nextEnd);
      }
      return upper;
    },
    [scheduleCaretRestore]
  );

  const applyDigitsKeepCaret = useCallback(
    (el: HTMLInputElement, maxLen: number): string => {
      const raw = el.value;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const cleaned = raw.replace(/\D/g, "").slice(0, maxLen);
      if (start !== null && end !== null) {
        const nextStart = computeCaretForTransformedValue(
          raw,
          start,
          (p) => p.replace(/\D/g, ""),
          maxLen
        );
        const nextEnd = computeCaretForTransformedValue(
          raw,
          end,
          (p) => p.replace(/\D/g, ""),
          maxLen
        );
        scheduleCaretRestore(el, nextStart, nextEnd);
      }
      return cleaned;
    },
    [scheduleCaretRestore]
  );

  const applyCurrencyKeepCaret = useCallback(
    (el: HTMLInputElement): string => {
      const raw = el.value;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const sanitized = sanitizeCurrencyInputString(raw);
      if (start !== null && end !== null) {
        const nextStart = computeCaretForTransformedValue(
          raw,
          start,
          (p) => sanitizeCurrencyInputString(p),
          sanitized.length
        );
        const nextEnd = computeCaretForTransformedValue(
          raw,
          end,
          (p) => sanitizeCurrencyInputString(p),
          sanitized.length
        );
        scheduleCaretRestore(el, nextStart, nextEnd);
      }
      return sanitized;
    },
    [scheduleCaretRestore]
  );

  const toggleCoalRowExpand = useCallback((id: string) => {
    setExpandedCoalIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  // Kömür dilekçesi Hane No canlı mükerrer kontrolü
  useEffect(() => {
    if (!editorMode || editorType !== "komur") {
      setHouseholdNoCheck({ status: "idle", checkedNo: "" });
      return;
    }
    const cleanNo = normalizeHouseholdNoClient(coalForm.householdNo);
    if (!cleanNo) {
      setHouseholdNoCheck({ status: "idle", checkedNo: "" });
      return;
    }
    setHouseholdNoCheck((prev) => ({ ...prev, status: "checking", checkedNo: cleanNo }));
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ checkHouseholdNo: cleanNo });
        if (editingId) params.set("excludeId", editingId);
        const res = await fetch(`/api/petitions?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.available) {
          setHouseholdNoCheck({
            status: "available",
            checkedNo: cleanNo,
          });
        } else {
          setHouseholdNoCheck({
            status: "duplicate",
            checkedNo: cleanNo,
            dateStr: data.duplicate?.dateStr || "",
            staffName: data.duplicate?.staffName || "",
          });
        }
      } catch (err: any) {
        if (err?.name === "AbortError") return;
      }
    }, 260);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [editorMode, editorType, coalForm.householdNo, editingId]);

  const handleExcelGridKeyDown = useCallback((e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Enter") return;
    const target = e.target as HTMLElement;
    if (!target || target.tagName === "TEXTAREA") return;
    e.preventDefault();
    const container = coalSheetRef.current;
    if (!container) return;
    const cells = Array.from(
      container.querySelectorAll<HTMLElement>('[data-excel-nav="true"]:not(:disabled)')
    );
    const idx = cells.indexOf(target);
    if (idx === -1) return;
    const nextIdx = e.shiftKey ? Math.max(0, idx - 1) : Math.min(cells.length - 1, idx + 1);
    const nextEl = cells[nextIdx];
    if (nextEl) {
      nextEl.focus();
      if (nextEl instanceof HTMLInputElement) {
        nextEl.select();
      }
    }
  }, []);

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
    confirmText?: string;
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

  // Hiç kaydedilmeyen dilekçeler (Ctrl+P / Cmd+P kısayoluyla dahi) yazdırılamaz
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        if (editorMode && !editingId) {
          e.preventDefault();
          e.stopPropagation();
          toast.error("Hiç kaydedilmeyen dilekçeler yazdırılamaz. Lütfen önce dilekçeyi sisteme kaydedin.");
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [editorMode, editingId]);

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
        coalFilter: typeFilter === "komur" ? coalFilter : "all",
        staffId: staffFilter,
        sortBy,
      });
      if (typeFilter === "komur") {
        params.set("archiveMode", coalSubTab === "archive" ? "archived" : "active");
        if (coalSubTab === "archive" && selectedArchiveYear !== "all") {
          params.set("archiveYear", selectedArchiveYear);
        }
      }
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
        archivedKomurCount: data.stats?.archivedKomurCount || 0,
        archiveYears: Array.isArray(data.stats?.archiveYears)
          ? data.stats.archiveYears
          : [],
        coalStats: {
          filteredKomurCount:
            typeof data.stats?.coalStats?.filteredKomurCount === "number"
              ? data.stats.coalStats.filteredKomurCount
              : data.stats?.komurCount || 0,
          eligibleCount: data.stats?.coalStats?.eligibleCount || 0,
          overLimitCount: data.stats?.coalStats?.overLimitCount || 0,
          renterCount: data.stats?.coalStats?.renterCount || 0,
          debtorCount: data.stats?.coalStats?.debtorCount || 0,
          reportedCount: data.stats?.coalStats?.reportedCount || 0,
          unreportedCount: data.stats?.coalStats?.unreportedCount || 0,
          activeBatchCount: data.stats?.coalStats?.activeBatchCount || 0,
          avgPerCapitaIncome: data.stats?.coalStats?.avgPerCapitaIncome || 0,
          totalIncomeSum: data.stats?.coalStats?.totalIncomeSum || 0,
          totalDebtSum: data.stats?.coalStats?.totalDebtSum || 0,
          totalHouseholdMembers: data.stats?.coalStats?.totalHouseholdMembers || 0,
        },
        staffBreakdown: Array.isArray(data.stats?.staffBreakdown)
          ? data.stats.staffBreakdown
          : [],
      });
    } catch (err: any) {
      toast.error(err.message || "Liste yüklenemedi");
    } finally {
      setLoading(false);
    }
  }, [
    page,
    pageSize,
    typeFilter,
    coalFilter,
    staffFilter,
    sortBy,
    debouncedSearch,
    coalSubTab,
    selectedArchiveYear,
  ]);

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

  const handleDownloadCoalRar = useCallback(
    async (opts?: {
      scope?: "active" | "archived";
      archiveYear?: string;
      ignoreFilters?: boolean;
    }) => {
      if (downloadingRar) return;
      const scope = opts?.scope || (coalSubTab === "archive" ? "archived" : "active");
      const year =
        opts?.archiveYear ?? (scope === "archived" ? selectedArchiveYear : "all");
      const ignoreFilters = Boolean(opts?.ignoreFilters);

      setDownloadingRar(true);
      setRarProgress({ done: 0, total: 0 });
      try {
        const params = new URLSearchParams({
          scope,
          archiveYear: scope === "archived" ? year : "all",
          sortBy,
        });
        if (!ignoreFilters) {
          if (staffFilter !== "all") params.set("staffId", staffFilter);
          if (coalFilter !== "all" && coalFilter !== "reported" && coalFilter !== "unreported") {
            params.set("coalFilter", coalFilter);
          }
          if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
        }

        const res = await fetch(`/api/petitions/coal-archive?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Arşiv indirme verileri alınamadı.");
        const list = Array.isArray(data.petitions) ? data.petitions : [];
        if (list.length === 0) {
          toast.error("İndirilecek kömür dilekçesi bulunamadı.");
          return;
        }

        setRarProgress({ done: 0, total: list.length });
        const { downloadCoalPetitionsAsRar } = await import("@/lib/coalArchiveRar");
        const today = new Date();
        const dateStamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(today.getDate()).padStart(2, "0")}`;
        const fileBaseName =
          scope === "archived"
            ? year !== "all"
              ? `Edirne_SYDV_Komur_Arsiv_${year}_${dateStamp}`
              : `Edirne_SYDV_Komur_Arsiv_Tum_Yillar_${dateStamp}`
            : `Edirne_SYDV_Komur_Dilekceleri_${dateStamp}`;

        const result = await downloadCoalPetitionsAsRar({
          petitions: list,
          povertyThreshold:
            typeof data.povertyThreshold === "number"
              ? data.povertyThreshold
              : povertyThreshold,
          fileBaseName,
          groupByYear: scope === "archived" && year === "all",
          onProgress: (done, total) => setRarProgress({ done, total }),
        });

        toast.success(
          `${result.exportedCount} adet kömür dilekçesi "${result.fileName}" olarak indirildi.`
        );
      } catch (err: any) {
        toast.error(err.message || "RAR dosyası oluşturulamadı.");
      } finally {
        setDownloadingRar(false);
        setRarProgress(null);
      }
    },
    [
      downloadingRar,
      coalSubTab,
      selectedArchiveYear,
      sortBy,
      staffFilter,
      coalFilter,
      debouncedSearch,
      povertyThreshold,
    ]
  );

  const handleArchiveAllCoalPetitions = useCallback(async () => {
    if (archivingCoal) return;
    const parsedYear = Number(archiveYearInput);
    const targetYear =
      Number.isFinite(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
        ? Math.trunc(parsedYear)
        : new Date().getFullYear();

    if (stats.komurCount <= 0) {
      toast.error("Arşivlenecek aktif kömür dilekçesi bulunmamaktadır.");
      return;
    }

    setArchivingCoal(true);
    try {
      if (downloadRarBeforeArchive) {
        await handleDownloadCoalRar({ scope: "active", ignoreFilters: true });
      }

      const res = await fetch("/api/petitions/coal-archive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "archive",
          archiveYearMode,
          archiveYear: targetYear,
          archiveLabel: archiveLabelInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Arşivleme işlemi başarısız oldu.");

      toast.success(
        archiveYearMode === "byCreatedAt"
          ? `${data.archivedCount} adet kömür dilekçesi kayıt yıllarına göre arşive taşındı.`
          : `${data.archivedCount} adet kömür dilekçesi ${data.archiveYear} yılı arşivine taşındı.`
      );
      setIsArchiveModalOpen(false);
      setArchiveLabelInput("");
      setDownloadRarBeforeArchive(false);
      setCoalSubTab("archive");
      setSelectedArchiveYear(
        archiveYearMode === "byCreatedAt" ? "all" : String(data.archiveYear || targetYear)
      );
      setPage(1);
    } catch (err: any) {
      toast.error(err.message || "Arşivleme başarısız.");
    } finally {
      setArchivingCoal(false);
    }
  }, [
    archivingCoal,
    archiveYearInput,
    archiveYearMode,
    archiveLabelInput,
    downloadRarBeforeArchive,
    stats.komurCount,
    handleDownloadCoalRar,
  ]);

  const handleUnarchiveCoalPetition = useCallback(
    async (rec: PetitionRecord) => {
      if (restoringPetitionId) return;
      setRestoringPetitionId(rec._id);
      try {
        const res = await fetch("/api/petitions/coal-archive", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "unarchive",
            petitionId: rec._id,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Arşivden çıkarılamadı.");
        toast.success(`${rec.citizenName} arşivden çıkarılarak aktif listeye alındı.`);
        await fetchPetitions();
      } catch (err: any) {
        toast.error(err.message || "İşlem başarısız.");
      } finally {
        setRestoringPetitionId(null);
      }
    },
    [restoringPetitionId, fetchPetitions]
  );

  /**
   * Hücrenin en az 2 satır genişliğinde (boş olsa bile 2 satır) görünmesini garanti eder
   */
  const enforceCellMinLines = (cell: HTMLElement, minLines = 2) => {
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
      syncLiveFieldsToEditor(
        citizenName,
        tcNo,
        subject,
        editorDateStr,
        citizenAddress,
        citizenPhone
      );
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
    setCitizenAddress("");
    setCitizenPhone("");
    setIsEditorDirty(false);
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

  const normalizeHeaderAndPreTableSpacingDom = (doc: Document) => {
    const firstTable = doc.querySelector("table") as HTMLElement | null;
    const isNodeBeforeTable = (el: HTMLElement) =>
      !firstTable ||
      Boolean(el.compareDocumentPosition(firstTable) & Node.DOCUMENT_POSITION_FOLLOWING);

    const buildHeaderDiv = () => {
      const headerDiv = doc.createElement("div");
      headerDiv.setAttribute("data-matbu-title", "true");
      headerDiv.setAttribute(
        "style",
        "display:table;width:fit-content;margin:6pt auto 8pt auto;line-height:1.25;"
      );
      headerDiv.innerHTML =
        '<div style="font-weight:bold;text-align:center;white-space:nowrap;">SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞINA</div>' +
        '<div style="font-weight:bold;text-align:right;white-space:nowrap;">EDİRNE</div>';
      return headerDiv;
    };

    const normUpper = (s: string) =>
      s
        .replace(/[\u00a0\u2003\u2002\u200b]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .toLocaleUpperCase("tr-TR");

    // 1. Halihazırda hem başlığı hem EDİRNE'yi içeren kapsayıcı varsa standart bloğa dönüştür
    const allBlocks = Array.from(doc.querySelectorAll<HTMLElement>("div, p, h1, h2, h3"));
    let headerNormalized = false;

    for (const el of allBlocks) {
      if (!el.isConnected || !isNodeBeforeTable(el)) continue;
      if (firstTable && el.contains(firstTable)) continue;
      if (el.querySelector("table")) continue;
      const u = normUpper(el.textContent || "");
      if (
        u.includes("YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞINA") &&
        u.includes("EDİRNE") &&
        !u.includes("MUHTAÇLIĞIM") &&
        !u.includes("MÜRACAAT")
      ) {
        el.replaceWith(buildHeaderDiv());
        headerNormalized = true;
        break;
      }
    }

    // 2. Başlık ve EDİRNE ayrı paragraflarda/satırlarda ise birleştir ve aradaki boş satırları kaldır
    if (!headerNormalized) {
      const leafBlocks = Array.from(doc.querySelectorAll<HTMLElement>("p, div, h1, h2, h3")).filter(
        (el) =>
          el.isConnected &&
          isNodeBeforeTable(el) &&
          (!firstTable || !el.contains(firstTable)) &&
          !el.querySelector("p, div, table")
      );
      const titleEl = leafBlocks.find((el) =>
        normUpper(el.textContent || "").includes("YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞINA")
      );
      if (titleEl) {
        const cityEl = leafBlocks.find(
          (el) => el !== titleEl && /^ED[İI]RNE$/i.test(normUpper(el.textContent || ""))
        );
        if (cityEl) {
          const cityParent = cityEl.parentElement;
          cityEl.remove();
          if (
            cityParent &&
            cityParent !== doc.body &&
            !normUpper(cityParent.textContent || "") &&
            !cityParent.querySelector("img, table")
          ) {
            cityParent.remove();
          }
        }
        const targetToReplace =
          titleEl.parentElement &&
          titleEl.parentElement !== doc.body &&
          titleEl.parentElement.getAttribute("data-matbu-title") === "true"
            ? titleEl.parentElement
            : titleEl;
        targetToReplace.replaceWith(buildHeaderDiv());
      }
    }

    // 3. Tablodan önceki tüm boş paragraf ve div'leri temizle (tablo üstünde ekstra boş satır kalmasın)
    Array.from(doc.querySelectorAll<HTMLElement>("p, div")).forEach((el) => {
      if (!el.isConnected || !isNodeBeforeTable(el)) return;
      if (firstTable && el.contains(firstTable)) return;
      if (
        el.getAttribute("data-matbu-title") === "true" ||
        el.closest('[data-matbu-title="true"]') ||
        el.querySelector('[data-matbu-title="true"], img, table')
      ) {
        return;
      }
      const rawCheck = normUpper(el.textContent || "");
      if (!rawCheck) {
        el.remove();
      }
    });

    if (firstTable) {
      firstTable.style.marginTop = "4pt";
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

      normalizeHeaderAndPreTableSpacingDom(doc);

      doc.querySelectorAll<HTMLElement>("table").forEach((tbl) => {
        tbl.style.marginTop = "4pt";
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
        // Önceki pad satırlarını temizle ki varsayılan satır sayısı (en az 2 satır) temiz şekilde yeniden kurulsun
        Array.from(cell.querySelectorAll<HTMLElement>('p[data-pad-line="true"]')).forEach((p) =>
          p.remove()
        );
        const paragraphs = Array.from(cell.querySelectorAll("p"));
        if (paragraphs.length > 0) {
          const nonEmpty = paragraphs.filter(
            (p) => (p.textContent || "").replace(/\u00a0/g, " ").trim().length > 0
          );
          if (nonEmpty.length === 0) {
            cell.innerHTML = "<p>&nbsp;</p>";
          } else {
            paragraphs.forEach((p) => {
              if ((p.textContent || "").replace(/\u00a0/g, " ").trim().length === 0) {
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
              valTd.innerHTML = `<p><span data-live-field="coal_householdNotes" style="font-weight:normal;">&nbsp;</span></p><p data-pad-line="true">&nbsp;</p>`;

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

            let targetLines = isCoal ? 2 : 0;
            if (/MEDEN[İI]\s*HAL[İI]|ÇOCUKLARI|SOSYAL\s*DURUMU/.test(txt)) {
              targetLines = Math.max(targetLines, isCoal ? 2 : 6);
            } else if (/\bADRES[İI]?\b|\b[İI]MZA\b|HANE\s*B[İI]LG[İI]LER[İI]/.test(txt)) {
              targetLines = Math.max(targetLines, isCoal ? 2 : 3);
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

          // Kömür dilekçesinde her satır varsayılan en az 2 satır boş genişlikte; detaylı dilekçede en az 2 (imza 3) satır
          const rowText = (tr.textContent || "")
            .replace(/\u00a0/g, " ")
            .trim()
            .toLocaleUpperCase("tr-TR");
          const isImzaRow = /\b[İI]MZA\b/.test(rowText);
          const minRowLines = isCoal ? 2 : isImzaRow ? 3 : 2;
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
            el.style.marginTop = "6pt";
            el.style.marginBottom = "4pt";
            el.style.lineHeight = "1.35";
          }
        });
      }

      if (isMatbuLike(type)) {
        if (isStrictBorderlessMatbu) {
          doc.querySelectorAll<HTMLElement>("table").forEach((tbl) => {
            tbl.setAttribute("data-borderless", "true");
            tbl.style.border = "none";
            tbl.style.marginTop = "4pt";
          });

          // Matbu 2 sütunlu alt tabloda sağ sütundaki Adı Soyadı ve İmza hücrelerini koru / onar
          doc.querySelectorAll<HTMLTableRowElement>("table tr").forEach((tr) => {
            const rowCells = Array.from(tr.children).filter(
              (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
            );
            if (rowCells.length >= 2) {
              const leftTxt = (rowCells[0].textContent || "")
                .replace(/\u00a0/g, " ")
                .trim()
                .toLocaleUpperCase("tr-TR");
              const rightTxt = (rowCells[1].textContent || "")
                .replace(/\u00a0/g, " ")
                .trim()
                .toLocaleUpperCase("tr-TR");

              if (
                (/^ADRES|^AÇIK\s*ADRES/.test(leftTxt) ||
                  rowCells[0].querySelector('[data-live-field="citizenAddress"]')) &&
                (rowCells[1].querySelector('[data-live-field="citizenAddress"]') ||
                  (!rightTxt && !doc.querySelector('[data-live-field="citizenName"]'))) &&
                !/AD[Iİ]?\s*(?:-\s*)?SOYAD/i.test(rightTxt)
              ) {
                rowCells[1].innerHTML =
                  '<p style="margin:0;"><strong>Adı Soyadı:</strong> <span data-live-field="citizenName" style="font-weight:normal;">\u00a0</span></p>';
              }

              if (
                (/^TEL|^CEP\s*TEL|^GSM/.test(leftTxt) ||
                  rowCells[0].querySelector('[data-live-field="citizenPhone"]')) &&
                (rowCells[1].querySelector('[data-live-field="citizenPhone"]') ||
                  (!rightTxt && !/\b[İI]MZA\b/i.test(doc.body.textContent || ""))) &&
                !/[İI]MZA/i.test(rightTxt)
              ) {
                rowCells[1].innerHTML = '<p style="margin:0;"><strong>İmza:</strong></p>';
              }
            }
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

          if (/^[İI]mza\s*:?$/i.test(txt) && el.tagName.toLowerCase() === "p") {
            el.innerHTML = `<strong>${txt}</strong>`;
            return;
          }

          const boldLabelMatch = txt.match(
            /^(Ad[ıiIİ]?\s*(?:-\s*)?Soyad[ıiIİ]?|T\.?\s*C\.?\s*(?:Kimlik)?\s*(?:No|Numaras[ıiIİ])?|Adres[iİıI]?|Aç[ıiIİ]k\s*Adres|Telefon(?:\s*No|\s*Numaras[ıiIİ])?|Tel(?:\s*No)?)\s*:\s*(.*)$/i
          );
          if (boldLabelMatch && el.tagName.toLowerCase() === "p") {
            const label = boldLabelMatch[1].trim();
            const liveSpan = el.querySelector<HTMLElement>("[data-live-field]");
            if (liveSpan) {
              liveSpan.style.fontWeight = "normal";
              el.innerHTML = `<strong>${label}:</strong> ${liveSpan.outerHTML}`;
            } else {
              const rest = (boldLabelMatch[2] || "\u00a0").toLocaleUpperCase("tr-TR");
              const upperLabel = label.toLocaleUpperCase("tr-TR");
              const liveAttr = /AD[Iİ]?\s*(?:-\s*)?SOYAD/i.test(upperLabel)
                ? ' data-live-field="citizenName"'
                : /KİMLİK|T\.?\s*C/i.test(upperLabel)
                  ? ' data-live-field="tcNo"'
                  : /ADRES/i.test(upperLabel)
                    ? ' data-live-field="citizenAddress"'
                    : /TEL/i.test(upperLabel)
                      ? ' data-live-field="citizenPhone"'
                      : "";
              el.innerHTML = `<strong>${label}:</strong> <span${liveAttr} style="font-weight: normal;">${rest}</span>`;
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

      normalizeHeaderAndPreTableSpacingDom(doc);

      const firstTable = doc.querySelector("table");
      if (firstTable) {
        (firstTable as HTMLElement).style.marginTop = "4pt";
      }

      doc.querySelectorAll<HTMLElement>("p, div").forEach((el) => {
        const isBeforeTable =
          !firstTable ||
          Boolean(el.compareDocumentPosition(firstTable) & Node.DOCUMENT_POSITION_FOLLOWING);

        if (isBeforeTable && (!firstTable || !el.contains(firstTable))) {
          if (
            el.getAttribute("data-matbu-title") === "true" ||
            el.closest('[data-matbu-title="true"]')
          ) {
            return;
          }
          const rawCheck = (el.textContent || "").replace(/[\u00a0\u2003\u2002\u200b]/g, " ").trim();
          if (!rawCheck && !el.querySelector("img, table")) {
            el.remove();
            return;
          }
          if (el.tagName === "P") {
            el.style.marginTop = /muhtaçlığım\s+nedeniyle/i.test(rawCheck) ? "6pt" : "0";
            el.style.marginBottom = /muhtaçlığım\s+nedeniyle/i.test(rawCheck) ? "4pt" : "0";
            el.style.lineHeight = "1.3";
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
    let rawNeighborhood = (cd.neighborhood || "").toLocaleUpperCase("tr-TR").trim();
    let rawAddress = (cd.address || "").toLocaleUpperCase("tr-TR").trim();
    if (!rawNeighborhood && rawAddress) {
      const parsedAddr = extractNeighborhoodAndAddress(rawAddress);
      if (parsedAddr.neighborhood) {
        rawNeighborhood = parsedAddr.neighborhood;
        if (parsedAddr.remainingAddress) {
          rawAddress = parsedAddr.remainingAddress;
        }
      }
    }
    return {
      householdNo: normalizeHouseholdNoClient(cd.householdNo),
      householdSize: String(Math.max(1, cd.householdSize || 1)),
      totalHouseholdIncome: String(cd.totalHouseholdIncome ?? 0),
      housingStatus,
      rentAmount: housingStatus === "Kiracı" ? String(cd.rentAmount ?? 0) : "0",
      hasDebt: Boolean(cd.hasDebt || (cd.debtAmount ?? 0) > 0 || cd.debtDescription),
      debtAmount: String(cd.debtAmount ?? 0),
      debtDescription: (cd.debtDescription || "").toLocaleUpperCase("tr-TR"),
      phone: formatTurkishPhone(cd.phone || ""),
      neighborhood: rawNeighborhood,
      address: rawAddress,
      householdNotes: (cd.householdNotes || "").toLocaleUpperCase("tr-TR"),
    };
  };

  /**
   * Matbu dilekçe HTML içeriğinden Adres ve Telefon alanlarını okur.
   */
  const extractMatbuContactFromHtml = (
    htmlOrRoot: string | HTMLElement | null | undefined
  ): { address: string; phone: string } => {
    if (typeof window === "undefined" || !htmlOrRoot) {
      return { address: "", phone: "" };
    }
    try {
      const root: ParentNode =
        typeof htmlOrRoot === "string"
          ? new DOMParser().parseFromString(htmlOrRoot, "text/html").body
          : htmlOrRoot;

      const cleanText = (s: string) =>
        s
          .replace(/[\u00a0\u2003\u2002\u200b]/g, " ")
          .replace(/\s+/g, " ")
          .trim();

      let address = "";
      let phone = "";

      const addrSpan = root.querySelector<HTMLElement>(
        '[data-live-field="citizenAddress"], [data-live-field="coal_address"]'
      );
      if (addrSpan) {
        const val = cleanText(addrSpan.textContent || "");
        if (val && !/^[_.\s…-]+$/.test(val)) {
          address = val.toLocaleUpperCase("tr-TR");
        }
      }

      const phoneSpan = root.querySelector<HTMLElement>(
        '[data-live-field="citizenPhone"], [data-live-field="coal_phone"]'
      );
      if (phoneSpan) {
        const val = cleanText(phoneSpan.textContent || "");
        if (val && !/^[_.\s…-]+$/.test(val)) {
          phone = formatTurkishPhone(val);
        }
      }

      if (!address || !phone) {
        root.querySelectorAll<HTMLElement>("p, td, th").forEach((el) => {
          if (el.querySelector("p, table")) return;
          const txt = cleanText(el.textContent || "");
          if (!txt) return;
          if (!address) {
            const addrMatch = txt.match(
              /^(?:Adres[iİ]?|Aç[ıi]k\s*Adres|[İI]kametgah\s*Adresi?)\s*:\s*(.+)$/i
            );
            if (addrMatch && addrMatch[1]) {
              const candidate = cleanText(addrMatch[1]);
              if (candidate && !/^[_.\s…-]+$/.test(candidate)) {
                address = candidate.toLocaleUpperCase("tr-TR");
              }
            }
          }
          if (!phone) {
            const phoneMatch = txt.match(
              /^(?:Telefon(?:\s*No|\s*Numaras[ıi])?|Cep\s*Telefonu|Tel(?:\s*No)?|[İI]leti[şs]im(?:\s*No)?|GSM)\s*:\s*(.+)$/i
            );
            if (phoneMatch && phoneMatch[1]) {
              const candidate = cleanText(phoneMatch[1]);
              if (candidate && !/^[_.\s…-]+$/.test(candidate)) {
                phone = formatTurkishPhone(candidate);
              }
            }
          }
        });
      }

      return { address, phone };
    } catch {
      return { address: "", phone: "" };
    }
  };

  /**
   * Normal kullanıcılar yalnızca kendi aldıkları dilekçeleri görüntüleyebilir ve düzenleyebilir.
   * Diğer personellerin dilekçelerine müdahale edemez ve görüntüleyemez, sadece listede görebilirler.
   */
  const canAccessPetitionRecord = (rec: Pick<PetitionRecord, "createdBy">) => {
    if (isAdminOrManager) return true;
    const rawCreatedBy: any = rec.createdBy;
    const ownerId = String(rawCreatedBy?._id || rawCreatedBy || "").trim();
    const currentId = String(userId || "").trim();
    if (ownerId && currentId && ownerId === currentId) return true;

    const ownerEmail = String(rawCreatedBy?.email || "")
      .trim()
      .toLowerCase();
    const currentEmail = String(session?.user?.email || "")
      .trim()
      .toLowerCase();
    if (ownerEmail && currentEmail && ownerEmail === currentEmail) return true;

    const ownerDisplayName = formatStaffDisplayName(
      rawCreatedBy?.name,
      undefined,
      rawCreatedBy?.email,
      ""
    )
      .trim()
      .toLocaleUpperCase("tr-TR");
    const currentDisplayName = formatStaffDisplayName(
      session?.user?.name,
      userRole,
      session?.user?.email,
      ""
    )
      .trim()
      .toLocaleUpperCase("tr-TR");
    if (
      ownerDisplayName &&
      currentDisplayName &&
      ownerDisplayName === currentDisplayName
    ) {
      return true;
    }

    return false;
  };

  /**
   * Personeller kendi aldıkları tüm dilekçeleri (kömür, matbu ve detaylı) her zaman düzenleyebilir.
   */
  const isPetitionEditable = (
    rec: Pick<
      PetitionRecord,
      "createdAt" | "createdBy" | "petitionType" | "coalData" | "isArchived"
    >
  ) => {
    if (rec.isArchived) return false;
    return canAccessPetitionRecord(rec);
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
    filledHtml = normalizePetitionTableHtml(filledHtml, type);

    setEditingId(null);
    setEditorType(type);
    setCitizenName("");
    setTcNo("");
    setSubject(type === "komur" ? "KÖMÜR YARDIMI" : "");
    setCitizenAddress("");
    setCitizenPhone("");
    setIsEditorDirty(false);
    setCoalForm(DEFAULT_COAL_FORM);
    setSavedHouseholdNo("");
    setHouseholdNoCheck({ status: "idle", checkedNo: "" });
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
        "Başka bir personelin aldığı dilekçeyi düzenleyemezsiniz."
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
        const normalizedLoadedHtml = normalizePetitionTableHtml(
          applyPetitionDateToHtml(full.htmlContent || "<p></p>", savedDate, false),
          full.petitionType
        );
        const extractedMatbu = extractMatbuContactFromHtml(normalizedLoadedHtml);
        const loadedForm = coalDataToFormState(full.coalData);
        setCitizenAddress(
          (loadedForm.address || extractedMatbu.address || "").toLocaleUpperCase("tr-TR")
        );
        setCitizenPhone(
          formatTurkishPhone(loadedForm.phone || extractedMatbu.phone || "")
        );
        setCoalForm(loadedForm);
        setSavedHouseholdNo(loadedForm.householdNo);
        setHouseholdNoCheck({ status: "idle", checkedNo: "" });
        setIsEditorDirty(false);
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
        setEditorInitialHtml(normalizedLoadedHtml);
        setEditorMode(true);
        if (full.petitionType === "komur" && !loadedForm.householdNo) {
          toast("Bu dilekçede Hane No kayıtlı değil. Kaydetmek için Hane No girişi zorunludur.", {
            icon: "⚠️",
          });
          setTimeout(() => {
            setActiveExcelCell("C1");
            document.getElementById("excel-cell-c1")?.focus();
          }, 120);
        }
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
        setCitizenAddress("");
        setCitizenPhone("");
        setIsEditorDirty(false);
        setCoalForm(DEFAULT_COAL_FORM);
        setSavedHouseholdNo("");
        setHouseholdNoCheck({ status: "idle", checkedNo: "" });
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
   * Kömür dilekçesinde her satır varsayılan en az 2 satır yüksekliğini korur.
   */
  const syncLiveFieldsToEditor = (
    nameVal: string,
    tcVal: string,
    subjectVal: string,
    dateDotVal?: string,
    addressVal?: string,
    phoneVal?: string
  ) => {
    const root = editorRef.current;
    if (!root) return;

    const upperName = (nameVal || "").toLocaleUpperCase("tr-TR");
    const cleanTc = (tcVal || "").replace(/\D/g, "").slice(0, 11);
    const upperSubject = (subjectVal || "").toLocaleUpperCase("tr-TR");
    const upperAddress = (
      addressVal !== undefined ? addressVal : citizenAddress || ""
    ).toLocaleUpperCase("tr-TR");
    const formattedPhone = formatTurkishPhone(
      phoneVal !== undefined ? phoneVal : citizenPhone || ""
    );
    const activeDate = dateDotVal || editorDateStr || formatDateDotTR(new Date());
    const minLinesForCell = 2;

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

    // Matbu dilekçede 2 sütunlu kenarlıksız alt tabloda sağ sütundaki Adı Soyadı ve İmza hücrelerini koru/onar
    if (editorType === "matbu") {
      root.querySelectorAll<HTMLTableRowElement>("table tr").forEach((tr) => {
        const rowCells = Array.from(tr.children).filter(
          (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
        );
        if (rowCells.length >= 2) {
          const leftTxt = normTr(rowCells[0].textContent || "");
          const rightTxt = normTr(rowCells[1].textContent || "");

          if (
            (/^ADRES|^AÇIK\s*ADRES/.test(leftTxt) ||
              rowCells[0].querySelector('[data-live-field="citizenAddress"]')) &&
            (rowCells[1].querySelector('[data-live-field="citizenAddress"]') ||
              (!rightTxt && !root.querySelector('[data-live-field="citizenName"]'))) &&
            !/AD[Iİ]?\s*(?:-\s*)?SOYAD/i.test(rightTxt)
          ) {
            rowCells[1].innerHTML =
              '<p style="margin:0;"><strong>Adı Soyadı:</strong> <span data-live-field="citizenName" style="font-weight:normal;">\u00a0</span></p>';
          }

          if (
            (/^TEL|^CEP\s*TEL|^GSM/.test(leftTxt) ||
              rowCells[0].querySelector('[data-live-field="citizenPhone"]')) &&
            (rowCells[1].querySelector('[data-live-field="citizenPhone"]') ||
              (!rightTxt && !/\b[İI]MZA\b/i.test(root.textContent || ""))) &&
            !/[İI]MZA/i.test(rightTxt)
          ) {
            rowCells[1].innerHTML = '<p style="margin:0;"><strong>İmza:</strong></p>';
          }
        }
      });
    }

    const ensureFieldTargets = (
      field: string,
      labelRegex: RegExp,
      inlineRegex: RegExp
    ) => {
      if (editorType !== "matbu") {
        root.querySelectorAll("tr").forEach((tr) => {
          if (tr.closest('table[data-borderless="true"]')) return;
          const cells = Array.from(tr.children).filter(
            (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
          );
          cells.forEach((cell, idx) => {
            if (cell.querySelector("[data-live-field]")) return;
            const txt = normTr(cell.textContent || "");
            if (labelRegex.test(txt)) {
              const targetCell = getTargetCell(cells, idx);
              if (
                targetCell &&
                !targetCell.querySelector("table") &&
                !targetCell.querySelector("[data-live-field]")
              ) {
                const targetTxt = normTr(targetCell.textContent || "");
                if (!targetTxt || /^[_.\s…-]+$/.test(targetTxt)) {
                  targetCell.setAttribute("data-value-cell", "true");
                  targetCell.style.fontWeight = "normal";
                  targetCell.innerHTML = `<p style="font-weight:normal;"><span data-live-field="${field}" style="font-weight:normal;">\u00a0</span></p>`;
                  enforceCellMinLines(targetCell, minLinesForCell);
                }
              }
            }
          });
        });
      }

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
            if (inlineRegex.test(upperLine) && !tmp.querySelector("[data-live-field]")) {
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

        if (el.querySelector("[data-live-field]")) return;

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
      /^(?:ADI\s*SOYADI|AD\s*SOYAD|AD\s*-\s*SOYAD|ADI\s*-\s*SOYADI|İSİM\s*SOYİSİM|DİLEKÇE\s*SAHİBİ(?:\s*ADI\s*SOYADI)?)\s*:?$/,
      /^(?:ADI\s*SOYADI|AD\s*SOYAD|AD\s*-\s*SOYAD|ADI\s*-\s*SOYADI|İSİM\s*SOYİSİM|DİLEKÇE\s*SAHİBİ(?:\s*ADI\s*SOYADI)?)\s*:(?:[\s._…-]*)$/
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

    if (editorType === "matbu") {
      ensureFieldTargets(
        "citizenAddress",
        /^(?:ADRES[İI]?|AÇIK\s*ADRES[İI]?|[İI]KAMETGAH\s*ADRES[İI]?|EV\s*ADRES[İI]?)\s*:?$/,
        /^(?:ADRES[İI]?|AÇIK\s*ADRES[İI]?|[İI]KAMETGAH\s*ADRES[İI]?|EV\s*ADRES[İI]?)\s*:(?:[\s._…-]*)$/
      );
      ensureFieldTargets(
        "citizenPhone",
        /^(?:TELEFON(?:\s*NO|\s*NUMARASI)?|CEP\s*TELEFONU|TEL(?:\s*NO)?|[İI]LET[İI]Ş[İI]M(?:\s*NO)?|GSM)\s*:?$/,
        /^(?:TELEFON(?:\s*NO|\s*NUMARASI)?|CEP\s*TELEFONU|TEL(?:\s*NO)?|[İI]LET[İI]Ş[İI]M(?:\s*NO)?|GSM)\s*:(?:[\s._…-]*)$/
      );

      // Eğer matbu şablonda Adres veya Telefon satırı mevcut değilse Adı Soyadı / T.C. Kimlik bloğunun hemen altına ekle
      const hasAddressSpan = Boolean(
        root.querySelector('[data-live-field="citizenAddress"]')
      );
      const hasPhoneSpan = Boolean(
        root.querySelector('[data-live-field="citizenPhone"]')
      );

      if (!hasAddressSpan || !hasPhoneSpan) {
        const anchorSpan =
          root.querySelector<HTMLElement>('[data-live-field="tcNo"]') ||
          root.querySelector<HTMLElement>('[data-live-field="citizenName"]');
        const anchorTr = anchorSpan?.closest("tr");
        const anchorP = anchorSpan?.closest("p");

        if (anchorTr && anchorTr.parentElement) {
          const sampleCells = Array.from(anchorTr.children).filter(
            (c): c is HTMLElement => c.tagName === "TD" || c.tagName === "TH"
          );
          let insertAfterRow: Element = anchorTr;

          const createMatbuContactRow = (labelText: string, fieldName: string) => {
            const tr = document.createElement("tr");
            if (sampleCells.length >= 2) {
              const tdLabel = document.createElement("td");
              tdLabel.style.border = "none";
              tdLabel.style.padding = "2pt 6pt";
              if (sampleCells[0]?.style.width) {
                tdLabel.style.width = sampleCells[0].style.width;
              }
              tdLabel.innerHTML = `<p><strong>${labelText}</strong></p>`;

              if (
                sampleCells.length === 3 &&
                normTr(sampleCells[1].textContent || "") === ":"
              ) {
                const tdColon = document.createElement("td");
                tdColon.style.border = "none";
                tdColon.style.padding = "2pt 2pt";
                tdColon.innerHTML = "<p><strong>:</strong></p>";

                const tdVal = document.createElement("td");
                tdVal.setAttribute("data-value-cell", "true");
                tdVal.style.border = "none";
                tdVal.style.padding = "2pt 6pt";
                tdVal.style.fontWeight = "normal";
                tdVal.innerHTML = `<p style="font-weight:normal;"><span data-live-field="${fieldName}" style="font-weight:normal;">\u00a0</span></p>`;

                tr.appendChild(tdLabel);
                tr.appendChild(tdColon);
                tr.appendChild(tdVal);
              } else {
                tdLabel.innerHTML = `<p><strong>${labelText}:</strong></p>`;
                const tdVal = document.createElement("td");
                tdVal.setAttribute("data-value-cell", "true");
                tdVal.style.border = "none";
                tdVal.style.padding = "2pt 6pt";
                tdVal.style.fontWeight = "normal";
                if (sampleCells.length > 2) {
                  tdVal.setAttribute("colspan", String(sampleCells.length - 1));
                }
                tdVal.innerHTML = `<p style="font-weight:normal;"><span data-live-field="${fieldName}" style="font-weight:normal;">\u00a0</span></p>`;
                tr.appendChild(tdLabel);
                tr.appendChild(tdVal);
              }
            } else {
              const tdSingle = document.createElement("td");
              tdSingle.style.border = "none";
              tdSingle.style.padding = "2pt 6pt";
              tdSingle.innerHTML = `<p><strong>${labelText}:</strong> <span data-live-field="${fieldName}" style="font-weight:normal;">\u00a0</span></p>`;
              tr.appendChild(tdSingle);
            }
            return tr;
          };

          if (!hasAddressSpan) {
            const addrTr = createMatbuContactRow("Adres", "citizenAddress");
            insertAfterRow.insertAdjacentElement("afterend", addrTr);
            insertAfterRow = addrTr;
          }
          if (!hasPhoneSpan) {
            const phoneTr = createMatbuContactRow("Telefon", "citizenPhone");
            insertAfterRow.insertAdjacentElement("afterend", phoneTr);
          }
        } else if (anchorP && anchorP.parentElement) {
          let insertAfterEl: Element = anchorP;
          const alignStyle = anchorP.style.textAlign
            ? `text-align:${anchorP.style.textAlign};`
            : "";
          const marginLeftStyle = anchorP.style.marginLeft
            ? `margin-left:${anchorP.style.marginLeft};`
            : "";

          if (!hasAddressSpan) {
            const addrP = document.createElement("p");
            if (alignStyle || marginLeftStyle) {
              addrP.setAttribute("style", `${alignStyle}${marginLeftStyle}`);
            }
            addrP.innerHTML = `<strong>Adres:</strong> <span data-live-field="citizenAddress" style="font-weight:normal;">\u00a0</span>`;
            insertAfterEl.insertAdjacentElement("afterend", addrP);
            insertAfterEl = addrP;
          }
          if (!hasPhoneSpan) {
            const phoneP = document.createElement("p");
            if (alignStyle || marginLeftStyle) {
              phoneP.setAttribute("style", `${alignStyle}${marginLeftStyle}`);
            }
            phoneP.innerHTML = `<strong>Telefon:</strong> <span data-live-field="citizenPhone" style="font-weight:normal;">\u00a0</span>`;
            insertAfterEl.insertAdjacentElement("afterend", phoneP);
          }
        } else {
          const footerWrap = document.createElement("div");
          footerWrap.style.marginTop = "10pt";
          if (!hasAddressSpan) {
            const addrP = document.createElement("p");
            addrP.innerHTML = `<strong>Adres:</strong> <span data-live-field="citizenAddress" style="font-weight:normal;">\u00a0</span>`;
            footerWrap.appendChild(addrP);
          }
          if (!hasPhoneSpan) {
            const phoneP = document.createElement("p");
            phoneP.innerHTML = `<strong>Telefon:</strong> <span data-live-field="citizenPhone" style="font-weight:normal;">\u00a0</span>`;
            footerWrap.appendChild(phoneP);
          }
          root.appendChild(footerWrap);
        }
      }
    }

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
    root.querySelectorAll<HTMLElement>('[data-live-field="citizenAddress"]').forEach((el) => {
      el.style.fontWeight = "normal";
      el.textContent = upperAddress || "\u00a0";
    });
    root.querySelectorAll<HTMLElement>('[data-live-field="citizenPhone"]').forEach((el) => {
      el.style.fontWeight = "normal";
      el.textContent = formattedPhone || "\u00a0";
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
              enforceCellMinLines(targetCell, 2);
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
            enforceCellMinLines(parentCell, 2);
          } else {
            parentCell.innerHTML = lines
              .map((line, lIdx) =>
                lIdx === 0
                  ? `<p style="font-weight:normal;"><span data-live-field="${fieldKey}" style="font-weight:normal;">${line}</span></p>`
                  : `<p style="font-weight:normal;">${line}</p>`
              )
              .join("");
            enforceCellMinLines(parentCell, 2);
          }
        } else {
          el.textContent = upperVal || "\u00a0";
          if (parentCell) {
            enforceCellMinLines(parentCell, 2);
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
      formatTurkishPhone(nextForm.phone)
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
      formatCombinedAddress(nextForm.neighborhood, nextForm.address, " ")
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

    const householdNo = normalizeHouseholdNoClient(coalForm.householdNo);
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
    let phone = normalizeTurkishPhoneDigits(coalForm.phone);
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
          phone = normalizeTurkishPhoneDigits(value);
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
      phone,
      address,
      neighborhood,
      householdNotes,
      extractedFields,
      extraValues,
    };
  };

  /**
   * Dilekçe kağıdı (contentEditable) üzerinde doğrudan yapılan düzenlemeleri
   * üstteki form alanlarına çift yönlü senkronize eder ve kaydet butonunu aktif eder.
   */
  const handleEditorDomInput = () => {
    setIsEditorDirty(true);
    const root = editorRef.current;
    if (root) {
      const cleanLive = (selector: string): string | null => {
        const el = root.querySelector<HTMLElement>(selector);
        if (!el) return null;
        return (el.textContent || "")
          .replace(/[\u00a0\u2003\u2002\u200b]/g, " ")
          .replace(/\s+/g, " ")
          .trim();
      };

      const domName = cleanLive('[data-live-field="citizenName"]');
      if (domName !== null) {
        const { tc: extractedTcFromDom, cleanText: cleanedDomName } = extractAndCleanTC(domName);
        if (extractedTcFromDom) {
          const upperClean = (cleanedDomName || citizenName).toLocaleUpperCase("tr-TR");
          if (upperClean !== citizenName) setCitizenName(upperClean);
          if (extractedTcFromDom !== tcNo) setTcNo(extractedTcFromDom);
          root.querySelectorAll<HTMLElement>('[data-live-field="citizenName"]').forEach((el) => {
            el.textContent = upperClean || "\u00a0";
          });
          root.querySelectorAll<HTMLElement>('[data-live-field="tcNo"]').forEach((el) => {
            el.textContent = extractedTcFromDom;
          });
        } else {
          const upper = domName.toLocaleUpperCase("tr-TR");
          if (upper !== citizenName) setCitizenName(upper);
        }
      }

      const domTc = cleanLive('[data-live-field="tcNo"]');
      if (domTc !== null) {
        const digits = domTc.replace(/\D/g, "").slice(0, 11);
        if (digits && digits !== tcNo) setTcNo(digits);
      }

      const domSubject = cleanLive('[data-live-field="subject"]');
      if (domSubject !== null) {
        const upperSubj = domSubject.toLocaleUpperCase("tr-TR");
        if (upperSubj !== subject) setSubject(upperSubj);
      }

      if (editorType === "matbu") {
        const { address: domAddr, phone: domPhone } = extractMatbuContactFromHtml(root);
        const liveAddrEl = root.querySelector<HTMLElement>(
          '[data-live-field="citizenAddress"]'
        );
        const livePhoneEl = root.querySelector<HTMLElement>(
          '[data-live-field="citizenPhone"]'
        );

        if (liveAddrEl) {
          const rawAddr = cleanLive('[data-live-field="citizenAddress"]') || "";
          const upperAddr = rawAddr.toLocaleUpperCase("tr-TR");
          if (upperAddr !== citizenAddress) setCitizenAddress(upperAddr);
        } else if (domAddr && domAddr !== citizenAddress) {
          setCitizenAddress(domAddr);
        }

        if (livePhoneEl) {
          const rawPhone = cleanLive('[data-live-field="citizenPhone"]') || "";
          const fmtPhone = formatTurkishPhone(rawPhone);
          if (fmtPhone !== citizenPhone) setCitizenPhone(fmtPhone);
        } else if (domPhone && domPhone !== citizenPhone) {
          setCitizenPhone(domPhone);
        }
      } else if (editorType === "komur") {
        const domCoalPhone = cleanLive('[data-live-field="coal_phone"]');
        if (domCoalPhone !== null) {
          const fmt = formatTurkishPhone(domCoalPhone);
          if (fmt !== coalForm.phone) {
            setCoalForm((prev) => ({ ...prev, phone: fmt }));
          }
        }
        const domCoalNotes = cleanLive('[data-live-field="coal_householdNotes"]');
        if (domCoalNotes !== null) {
          const upperNotes = domCoalNotes.toLocaleUpperCase("tr-TR");
          if (upperNotes !== coalForm.householdNotes) {
            setCoalForm((prev) => ({ ...prev, householdNotes: upperNotes }));
          }
        }
      }
    }
    recalculatePrintFit();
  };

  const handleSavePetition = async () => {
    if (saving || (editingId && !isEditorDirty)) return;

    const cleanName = citizenName.trim().toLocaleUpperCase("tr-TR");
    const cleanTc = tcNo.replace(/\D/g, "").slice(0, 11);
    const cleanSubject = (
      subject.trim() || (editorType === "komur" ? "KÖMÜR YARDIMI" : "")
    ).toLocaleUpperCase("tr-TR");
    const cleanMatbuAddress = citizenAddress.trim().toLocaleUpperCase("tr-TR");
    const cleanMatbuPhoneDigits = normalizeTurkishPhoneDigits(citizenPhone);

    if (!cleanName || cleanTc.length !== 11) {
      toast.error(
        "Lütfen dilekçe sahibinin Adı Soyadı ve 11 haneli T.C. Kimlik No bilgilerini eksiksiz girin."
      );
      return;
    }

    if (editorType === "matbu") {
      if (!cleanMatbuAddress) {
        document.getElementById("matbu-address-input")?.focus();
        toast.error("Matbu dilekçede Açık Adres girişi zorunludur!");
        return;
      }
      if (!cleanMatbuPhoneDigits || cleanMatbuPhoneDigits.length < 10) {
        document.getElementById("matbu-phone-input")?.focus();
        toast.error("Matbu dilekçede geçerli bir Telefon No (en az 10 rakam) girişi zorunludur!");
        return;
      }
    }

    const cleanHouseholdNo =
      editorType === "komur" ? normalizeHouseholdNoClient(coalForm.householdNo) : "";
    const cleanCoalPhoneDigits =
      editorType === "komur" ? normalizeTurkishPhoneDigits(coalForm.phone) : "";
    const rawCoalAddress =
      editorType === "komur" ? coalForm.address.trim().toLocaleUpperCase("tr-TR") : "";
    const autoParsedCoalAddr =
      editorType === "komur" && rawCoalAddress
        ? extractNeighborhoodAndAddress(rawCoalAddress)
        : { neighborhood: null, remainingAddress: rawCoalAddress, fullAddress: rawCoalAddress };
    const cleanCoalNeighborhood =
      editorType === "komur"
        ? (
            coalForm.neighborhood.trim() ||
            autoParsedCoalAddr.neighborhood ||
            ""
          ).toLocaleUpperCase("tr-TR")
        : "";
    const cleanCoalAddress =
      editorType === "komur"
        ? (autoParsedCoalAddr.remainingAddress || rawCoalAddress).trim().toLocaleUpperCase("tr-TR")
        : "";

    if (editorType === "komur") {
      if (!cleanHouseholdNo) {
        setActiveExcelCell("C1");
        document.getElementById("excel-cell-c1")?.focus();
        toast.error(
          editingId && !savedHouseholdNo
            ? "Bu eski kömür dilekçesinde Hane No kayıtlı değildir! Değişiklikleri kaydedebilmek için C1 hücresindeki Hane No alanını doldurmanız zorunludur."
            : "Kömür yardımı dilekçesinde Hane No girişi zorunludur! Lütfen C1 hücresine Hane No girin."
        );
        return;
      }

      if (
        householdNoCheck.status === "duplicate" &&
        householdNoCheck.checkedNo === cleanHouseholdNo
      ) {
        setActiveExcelCell("C1");
        document.getElementById("excel-cell-c1")?.focus();
        toast.error(
          `Bu Hane No (#${cleanHouseholdNo}) sistemde zaten kayıtlıdır${
            householdNoCheck.dateStr
              ? ` (${householdNoCheck.dateStr}${
                  householdNoCheck.staffName ? ` • ${householdNoCheck.staffName}` : ""
                })`
              : ""
          }. Mükerrer başvuru kaydedilemez!`
        );
        return;
      }

      if (!cleanCoalPhoneDigits || cleanCoalPhoneDigits.length < 10) {
        setActiveExcelCell("D1");
        document.getElementById("excel-cell-d1")?.focus();
        toast.error(
          "Kömür yardımı dilekçesinde Telefon No girişi zorunludur! Lütfen D1 hücresine geçerli bir telefon numarası girin."
        );
        return;
      }

      if (!cleanCoalAddress) {
        setActiveExcelCell("B4");
        document.getElementById("excel-cell-b4")?.focus();
        toast.error(
          "Kömür yardımı dilekçesinde Açık Adres girişi zorunludur! Lütfen B4:C4 hücresine açık adresi yapıştırın veya yazın."
        );
        return;
      }

      if (!cleanCoalNeighborhood) {
        setActiveExcelCell("B4");
        document.getElementById("excel-cell-b4")?.focus();
        toast.error(
          "Mahalle / Köy bilgisi açık adresten otomatik algılanamadı! Lütfen B4:C4 Açık Adres alanına mahalle veya köy içeren tam adresi girin (Örn: ÇAVUŞBEY MAH. CAMBAZLAR SK. NO: 19...)."
        );
        return;
      }
    }

    // Kayıt öncesi canlı alanları ve 2 satır yüksekliği son kez senkronize et
    syncLiveFieldsToEditor(
      cleanName,
      cleanTc,
      cleanSubject,
      editorDateStr,
      cleanMatbuAddress,
      cleanMatbuPhoneDigits
    );
    if (editorType === "komur") {
      syncCoalFieldsToEditor(coalForm, editorDateStr);
    }

    const htmlContent = editorRef.current?.innerHTML?.trim() || "";
    if (!htmlContent || htmlContent === "<p></p>" || htmlContent === "<br>") {
      toast.error("Dilekçe içeriği boş olamaz.");
      return;
    }

    const coalDataPayload: CoalPetitionData | null =
      editorType === "komur"
        ? extractCoalDataFromEditorDom()
        : editorType === "matbu"
          ? {
              householdSize: 1,
              totalHouseholdIncome: 0,
              perCapitaIncome: 0,
              isRenter: false,
              housingStatus: "Ev Sahibi",
              rentAmount: 0,
              hasDebt: false,
              debtAmount: 0,
              address: cleanMatbuAddress,
              phone: cleanMatbuPhoneDigits,
            }
          : null;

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
      setIsEditorDirty(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
      if (editorType === "komur" && cleanHouseholdNo) {
        setSavedHouseholdNo(cleanHouseholdNo);
        setCoalForm((prev) => ({ ...prev, householdNo: cleanHouseholdNo }));
      }
      if (data?.petition?._id && !editingId) {
        setEditingId(data.petition._id);
      }
      void fetchPetitions();
    } catch (err: any) {
      toast.error(err.message || "Kaydetme hatası");
      if (editorType === "komur" && /hane\s*no/i.test(String(err.message || ""))) {
        setActiveExcelCell("C1");
        document.getElementById("excel-cell-c1")?.focus();
      }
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
      confirmText: "Onayla",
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

  const handleTransferToReview = (record: PetitionRecord) => {
    if (record.petitionType === "komur") return;
    if (record.reviewInfo) {
      toast.error(
        "Bu dilekçe daha önce İncelenecek Dilekçeler listesine aktarılmıştır. Aynı dilekçe yalnızca bir kez aktarılabilir."
      );
      return;
    }

    const typeLabel = record.petitionType === "matbu" ? "Matbu" : "Detaylı";
    setConfirmState({
      isOpen: true,
      title: "İncelenecek Dilekçeler Listesine Aktar",
      type: "question",
      confirmText: "Evet, İncelemeye Aktar",
      message: (
        <div className="space-y-2">
          <p>
            <strong>{record.citizenName}</strong> (T.C.: <strong>{record.tcNo}</strong>) adına
            kayıtlı <strong>{typeLabel} Dilekçe</strong> içerisindeki başvuru, adres, telefon ve
            talep bilgilerini <strong>İncelenecek Dilekçeler</strong> sayfasına aktarmak
            istediğinize emin misiniz?
          </p>
          <p className="text-xs text-slate-500">
            Not: Onay verdiğinizde dilekçe üzerinde <strong>İncelenecek</strong> rozeti görünür ve
            aynı dilekçe yalnızca bir kez inceleme listesine aktarılabilir.
          </p>
        </div>
      ),
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isLoading: true }));
        try {
          const res = await fetch("/api/petition-reviews", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sourcePetitionId: record._id }),
          });
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || "İnceleme listesine aktarılamadı");
          }
          toast.success(
            `${record.citizenName} adına kayıtlı dilekçe İncelenecek Dilekçeler sayfasına aktarıldı.`
          );
          setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
          fetchPetitions();
        } catch (err: any) {
          toast.error(err.message || "Aktarım sırasında hata oluştu");
          setConfirmState((p) => ({ ...p, isLoading: false }));
          fetchPetitions();
        }
      },
    });
  };

  const execFormat = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    setIsEditorDirty(true);
  };

  const handlePrintCurrent = () => {
    if ((editorMode && !editingId) || (!editorMode && !previewPetition?._id)) {
      toast.error("Hiç kaydedilmeyen dilekçeler yazdırılamaz. Lütfen önce dilekçeyi sisteme kaydedin.");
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
   * Her kömür dilekçesi aktif bir raporda yalnızca 1 kez yer alabilir.
   */
  const fetchCoalBatches = useCallback(async () => {
    if (!isOnlySuperAdmin) return;
    setCoalBatchesLoading(true);
    try {
      const res = await fetch("/api/coal-reports");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Rapor listeleri alınamadı");
      setCoalBatches(Array.isArray(data.batches) ? data.batches : []);
      if (data.summary) {
        setCoalBatchesSummary(data.summary);
      }
    } catch (err: any) {
      toast.error(err.message || "Rapor listeleri yüklenemedi");
    } finally {
      setCoalBatchesLoading(false);
    }
  }, [isOnlySuperAdmin]);

  const handleOpenCoalBatchesModal = () => {
    if (!isOnlySuperAdmin) return;
    setIsCoalBatchesModalOpen(true);
    void fetchCoalBatches();
  };

  const generateCoalExcelFile = async (params: {
    records: PetitionRecord[];
    threshold: number;
    batchNo: number;
    reportDate?: Date | string;
  }) => {
    const { records, threshold, batchNo, reportDate } = params;
    const XLSX = await import("xlsx");
    const dateStr = formatDateDotTR(reportDate || new Date());
    const rows: any[][] = [
      ["T.C. EDİRNE VALİLİĞİ"],
      ["SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞI"],
      [
        `KÖMÜR YARDIMI BAŞVURU VE MUHTAÇLIK ANALİZ RAPORU (Rapor No: #${batchNo} | Rapor Tarihi: ${dateStr} | Güncel Kişi Başı Muhtaçlık Sınırı: ${formatCurrencyTR(
          threshold
        )} TL)`,
      ],
      [],
      [
        "SIRA NO",
        "HANE NO",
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
        cd?.householdNo || "-",
        (rec.citizenName || "").toLocaleUpperCase("tr-TR"),
        rec.tcNo || "",
        formatTurkishPhone(cd?.phone) || "-",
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
      { wch: 14 },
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
    XLSX.writeFile(wb, `Edirne_SYDV_Komur_Rapor_No_${batchNo}_${dateStr}.xlsx`);
  };

  const generateCoalPdfFile = async (params: {
    records: PetitionRecord[];
    threshold: number;
    batchNo: number;
    reportDate?: Date | string;
    authorityName?: string;
  }) => {
    const { records, threshold, batchNo, reportDate, authorityName } = params;
    const [{ default: jsPDF }, { default: autoTable }, { registerTurkishFont }] =
      await Promise.all([
        import("jspdf"),
        import("jspdf-autotable"),
        import("@/lib/pdfFont"),
      ]);

    const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    const fontName = await registerTurkishFont(doc);
    const dateStr = formatDateDotTR(reportDate || new Date());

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
    doc.text(
      `KÖMÜR YARDIMI BAŞVURU VE MUHTAÇLIK ANALİZ RAPORU (RAPOR NO: #${batchNo})`,
      148.5,
      27,
      { align: "center" }
    );

    // Üst Bilgi Şeridi
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(10, 30, 277, 10, 1.5, 1.5, "FD");
    doc.setFont(fontName, "normal");
    doc.setFontSize(8.3);
    doc.setTextColor(30, 41, 59);
    doc.text(`Rapor No: #${batchNo}  |  Tarih: ${dateStr}`, 14, 36.2);
    doc.text(
      `Muhtaçlık Sınırı: ${formatCurrencyTR(threshold)} TL`,
      78,
      36.2
    );
    doc.text(
      `Toplam: ${records.length}  |  Uygun: ${eligibleTotal}  |  Sınır Üstü: ${overTotal}`,
      146,
      36.2
    );
    doc.text(`Rapor Yetkilisi: ${authorityName || "Gökhan SUÇSUZ"}`, 234, 36.2);

    const tableBody = records.map((rec, idx) => {
      const cd = rec.coalData;
      const hhSize = cd?.householdSize ?? 1;
      const fullAddr =
        [cd?.neighborhood, cd?.address].filter(Boolean).join(" - ") || "-";

      return [
        String(idx + 1),
        (rec.citizenName || "").toLocaleUpperCase("tr-TR"),
        rec.tcNo || "-",
        formatTurkishPhone(cd?.phone) || "-",
        fullAddr,
        `${hhSize} KİŞİ`,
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
          "HANE BİLGİLERİ",
          "PERSONEL / TARİH",
        ],
      ],
      body: tableBody,
      styles: {
        font: fontName,
        fontSize: 8.2,
        cellPadding: 2.4,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.2,
        valign: "middle",
        overflow: "linebreak",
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
        0: { cellWidth: 10, halign: "center" },
        1: { cellWidth: 32, fontStyle: "bold" },
        2: { cellWidth: 23, halign: "center" },
        3: { cellWidth: 22, halign: "center" },
        4: { cellWidth: 46 },
        5: { cellWidth: 14, halign: "center" },
        6: { cellWidth: 106, valign: "top" },
        7: { cellWidth: 24, halign: "center" },
      },
      didDrawPage: (hookData) => {
        const pageCount = (doc as any).internal.getNumberOfPages();
        doc.setFont(fontName, "normal");
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `T.C. Edirne Valiliği Sosyal Yardımlaşma ve Dayanışma Vakfı Başkanlığı — Resmi Rapor #${batchNo}`,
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

    doc.save(`Edirne_SYDV_Komur_Rapor_No_${batchNo}_${dateStr}.pdf`);
  };

  const getEffectiveCoalExportParams = () => {
    const effectiveSort =
      activeTab === "komur" &&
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
        "name_asc",
        "name_desc",
        "date_desc",
        "date_asc",
      ].includes(sortBy)
        ? sortBy
        : "per_capita_asc";
    const effectiveCoalFilter =
      activeTab === "komur" && coalFilter !== "reported" ? coalFilter : "all";
    const effectiveSearch = activeTab === "komur" ? debouncedSearch.trim() : "";
    return {
      coalFilter: effectiveCoalFilter,
      staffId: staffFilter,
      search: effectiveSearch,
      sortBy: effectiveSort,
    };
  };

  const initiateCoalReportExport = async (format: "excel" | "pdf") => {
    if (!isOnlySuperAdmin) return;
    setExportingReport(format);
    try {
      const scope = getEffectiveCoalExportParams();
      const params = new URLSearchParams({
        preview: "1",
        coalFilter: scope.coalFilter,
        staffId: scope.staffId,
        sortBy: scope.sortBy,
      });
      if (scope.search) params.set("search", scope.search);

      const previewRes = await fetch(`/api/coal-reports?${params.toString()}`);
      const preview = await previewRes.json();
      if (!previewRes.ok) {
        throw new Error(preview.error || "Raporlanabilir kayıt kontrolü yapılamadı");
      }

      if (!preview.unreportedCount || preview.unreportedCount <= 0) {
        if (preview.totalUnreportedAll === 0 && preview.totalCoalAll > 0) {
          toast.error(
            "Raporlanmamış yeni kömür dilekçesi bulunmamaktadır. Tüm kayıtlar daha önce raporlanmıştır."
          );
        } else {
          toast.error(
            "Seçili filtre kapsamında raporlanmamış kömür dilekçesi bulunamadı."
          );
        }
        setExportingReport(null);
        return;
      }

      setExportingReport(null);
      setConfirmState({
        isOpen: true,
        title:
          format === "excel"
            ? `Resmi Excel Raporu (#${preview.nextBatchNo}) Oluştur`
            : `Resmi PDF Raporu (#${preview.nextBatchNo}) Oluştur`,
        type: "question",
        confirmText:
          format === "excel" ? "Onayla ve Excel Raporu Al" : "Onayla ve PDF Raporu Al",
        message: (
          <div className="space-y-2.5 text-slate-700">
            <p>
              <strong>Rapor No #{preview.nextBatchNo}</strong> ile{" "}
              <strong className="text-emerald-700">
                {preview.unreportedCount} adet raporlanmamış
              </strong>{" "}
              kömür yardımı dilekçesi resmi rapora dahil edilecektir.
            </p>
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
              <div>
                <strong>Kapsam:</strong> {preview.filterLabel}
              </div>
              {preview.scopedAlreadyReportedCount > 0 && (
                <div className="text-amber-800">
                  <strong>Hariç Tutulan (Önceden Raporlanmış):</strong>{" "}
                  {preview.scopedAlreadyReportedCount} kayıt
                </div>
              )}
              <div>
                <strong>Güncel Muhtaçlık Sınırı:</strong>{" "}
                {formatCurrencyTR(preview.povertyThreshold)} ₺
              </div>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Not: Her kömür dilekçesi yalnızca <strong>1 kez</strong> raporlanabilir.
              Onayladığınızda bu rapordaki kayıtlar <strong>Raporlandı</strong> olarak
              işaretlenir; yalnızca Süper Admin alınan raporu iptal ederse tekrar
              raporlanabilir hale gelir.
            </p>
          </div>
        ),
        onConfirm: async () => {
          setConfirmState((p) => ({ ...p, isLoading: true }));
          setExportingReport(format);
          try {
            const createRes = await fetch("/api/coal-reports", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                format,
                ...scope,
              }),
            });
            const createData = await createRes.json();
            if (!createRes.ok) {
              throw new Error(createData.error || "Resmi rapor oluşturulamadı");
            }

            const lockedRecords: PetitionRecord[] = createData.records || [];
            const batchNo = Number(createData.batch?.batchNo || preview.nextBatchNo);
            const usedThreshold =
              typeof createData.threshold === "number"
                ? createData.threshold
                : povertyThreshold;

            if (format === "excel") {
              await generateCoalExcelFile({
                records: lockedRecords,
                threshold: usedThreshold,
                batchNo,
                reportDate: createData.batch?.createdAt,
              });
              toast.success(
                `Resmi Excel Raporu (#${batchNo} • ${lockedRecords.length} kayıt) oluşturuldu ve indirildi.`
              );
            } else {
              await generateCoalPdfFile({
                records: lockedRecords,
                threshold: usedThreshold,
                batchNo,
                reportDate: createData.batch?.createdAt,
              });
              toast.success(
                `Resmi PDF Raporu (#${batchNo} • ${lockedRecords.length} kayıt) oluşturuldu ve indirildi.`
              );
            }

            setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
            fetchPetitions();
            if (isCoalBatchesModalOpen) void fetchCoalBatches();
          } catch (err: any) {
            toast.error(err.message || "Rapor oluşturulurken hata oluştu");
            setConfirmState((p) => ({ ...p, isLoading: false }));
            fetchPetitions();
          } finally {
            setExportingReport(null);
          }
        },
      });
    } catch (err: any) {
      toast.error(err.message || "Rapor hazırlanamadı");
      setExportingReport(null);
    }
  };

  const handleExportCoalExcel = () => initiateCoalReportExport("excel");
  const handleExportCoalPdf = () => initiateCoalReportExport("pdf");

  // =========================================================================
  // MAHALLE & SOKAK BAZLI İSTATİSTİKSEL KÖMÜR RAPORU
  // =========================================================================
  const handleOpenGeoReportModal = async () => {
    setGeoReportOpen(true);
    const dlg = geoReportDialogRef.current;
    if (dlg && !dlg.open) {
      dlg.showModal();
    }
    setGeoReportLoading(true);
    try {
      const res = await fetch("/api/petitions?type=komur&limit=10000&sortBy=per_capita_asc");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Kömür dilekçeleri yüklenemedi");
      const list: PetitionRecord[] = Array.isArray(data.petitions) ? data.petitions : [];
      setGeoReportRecords(list);
    } catch (err: any) {
      toast.error(err.message || "Mahalle & sokak raporu verileri alınamadı");
    } finally {
      setGeoReportLoading(false);
    }
  };

  const handleCloseGeoReportModal = () => {
    const dlg = geoReportDialogRef.current;
    if (dlg && dlg.open) {
      dlg.close();
    }
    setGeoReportOpen(false);
  };

  const geoReportStats = useMemo(() => {
    type GeoNormalizedRecord = {
      rec: PetitionRecord;
      neighborhood: string;
      street: string;
      isEligible: boolean;
      householdSize: number;
      perCapitaIncome: number;
      totalHouseholdIncome: number;
      isRenter: boolean;
      hasDebt: boolean;
      isReported: boolean;
    };

    const statusFiltered: GeoNormalizedRecord[] = [];
    for (const rec of geoReportRecords) {
      const cd = rec.coalData;
      const perCapita = cd?.perCapitaIncome ?? 0;
      const isEligible = perCapita <= povertyThreshold;
      const isReported = Boolean(rec.coalReportInfo);

      if (geoStatusFilter === "eligible" && !isEligible) continue;
      if (geoStatusFilter === "over" && isEligible) continue;
      if (geoStatusFilter === "unreported" && isReported) continue;
      if (geoStatusFilter === "reported" && !isReported) continue;

      let rawNb = String(cd?.neighborhood || "").trim();
      let rawAddr = String(cd?.address || "").trim();

      if (!rawNb && rawAddr) {
        const parsed = extractNeighborhoodAndAddress(rawAddr);
        if (parsed.neighborhood) {
          rawNb = parsed.neighborhood;
          rawAddr = parsed.remainingAddress || rawAddr;
        }
      } else if (rawNb) {
        const parsedNb = extractNeighborhoodAndAddress(rawNb);
        if (parsedNb.neighborhood && parsedNb.remainingAddress) {
          rawNb = parsedNb.neighborhood;
          if (!rawAddr) rawAddr = parsedNb.remainingAddress;
        }
      }

      const neighborhood = normalizeNeighborhoodLabel(rawNb);
      // Açık adresin başında mahalle adı tekrar ediyorsa sokak çıkarımından önce temizle
      if (rawAddr && rawNb) {
        const parsedAddr = extractNeighborhoodAndAddress(rawAddr);
        if (parsedAddr.neighborhood && parsedAddr.remainingAddress) {
          rawAddr = parsedAddr.remainingAddress;
        }
      }
      const street = extractStreetNameFromAddress(rawAddr);

      statusFiltered.push({
        rec,
        neighborhood,
        street,
        isEligible,
        householdSize: cd?.householdSize ?? 1,
        perCapitaIncome: perCapita,
        totalHouseholdIncome: cd?.totalHouseholdIncome ?? 0,
        isRenter: Boolean(cd?.isRenter || (cd?.rentAmount ?? 0) > 0),
        hasDebt: Boolean(cd?.hasDebt || (cd?.debtAmount ?? 0) > 0),
        isReported,
      });
    }

    const neighborhoodCountMap = new Map<string, number>();
    for (const item of statusFiltered) {
      neighborhoodCountMap.set(
        item.neighborhood,
        (neighborhoodCountMap.get(item.neighborhood) || 0) + 1
      );
    }

    const neighborhoodOptions = Array.from(neighborhoodCountMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr-TR"));

    const streetCountMap = new Map<string, number>();
    for (const item of statusFiltered) {
      if (geoNeighborhoodFilter !== "ALL" && item.neighborhood !== geoNeighborhoodFilter) {
        continue;
      }
      streetCountMap.set(item.street, (streetCountMap.get(item.street) || 0) + 1);
    }

    const streetOptions = Array.from(streetCountMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, "tr-TR"));

    const filteredItems = statusFiltered.filter((item) => {
      if (geoNeighborhoodFilter !== "ALL" && item.neighborhood !== geoNeighborhoodFilter) {
        return false;
      }
      if (geoStreetFilter !== "ALL" && item.street !== geoStreetFilter) {
        return false;
      }
      if (geoStreetSearch.trim()) {
        const hay = `${item.neighborhood} ${item.street} ${item.rec.coalData?.address || ""}`;
        if (!turkishIncludes(hay, geoStreetSearch)) return false;
      }
      return true;
    });

    const totalApplications = filteredItems.length;
    let eligibleCount = 0;
    let overLimitCount = 0;
    let totalHouseholdMembers = 0;
    let renterCount = 0;
    let debtorCount = 0;
    let reportedCount = 0;
    let unreportedCount = 0;

    type StreetAgg = {
      neighborhood: string;
      street: string;
      totalCount: number;
      eligibleCount: number;
      overLimitCount: number;
      totalMembers: number;
      perCapitaSum: number;
    };

    type NeighborhoodAgg = {
      neighborhood: string;
      totalCount: number;
      eligibleCount: number;
      overLimitCount: number;
      totalMembers: number;
      perCapitaSum: number;
      streetsMap: Map<string, StreetAgg>;
    };

    const groupMap = new Map<string, NeighborhoodAgg>();

    for (const item of filteredItems) {
      if (item.isEligible) eligibleCount++;
      else overLimitCount++;
      totalHouseholdMembers += item.householdSize;
      if (item.isRenter) renterCount++;
      if (item.hasDebt) debtorCount++;
      if (item.isReported) reportedCount++;
      else unreportedCount++;

      let nGroup = groupMap.get(item.neighborhood);
      if (!nGroup) {
        nGroup = {
          neighborhood: item.neighborhood,
          totalCount: 0,
          eligibleCount: 0,
          overLimitCount: 0,
          totalMembers: 0,
          perCapitaSum: 0,
          streetsMap: new Map<string, StreetAgg>(),
        };
        groupMap.set(item.neighborhood, nGroup);
      }

      nGroup.totalCount++;
      if (item.isEligible) nGroup.eligibleCount++;
      else nGroup.overLimitCount++;
      nGroup.totalMembers += item.householdSize;
      nGroup.perCapitaSum += item.perCapitaIncome;

      let sGroup = nGroup.streetsMap.get(item.street);
      if (!sGroup) {
        sGroup = {
          neighborhood: item.neighborhood,
          street: item.street,
          totalCount: 0,
          eligibleCount: 0,
          overLimitCount: 0,
          totalMembers: 0,
          perCapitaSum: 0,
        };
        nGroup.streetsMap.set(item.street, sGroup);
      }
      sGroup.totalCount++;
      if (item.isEligible) sGroup.eligibleCount++;
      else sGroup.overLimitCount++;
      sGroup.totalMembers += item.householdSize;
      sGroup.perCapitaSum += item.perCapitaIncome;
    }

    const neighborhoodGroups = Array.from(groupMap.values())
      .map((ng) => {
        const streets = Array.from(ng.streetsMap.values())
          .map((sg) => ({
            ...sg,
            avgPerCapita: sg.totalCount > 0 ? sg.perCapitaSum / sg.totalCount : 0,
            neighborhoodSharePct:
              ng.totalCount > 0 ? (sg.totalCount / ng.totalCount) * 100 : 0,
            totalSharePct:
              totalApplications > 0 ? (sg.totalCount / totalApplications) * 100 : 0,
          }))
          .sort((a, b) =>
            a.street.localeCompare(b.street, "tr-TR", { numeric: true })
          );

        return {
          neighborhood: ng.neighborhood,
          totalCount: ng.totalCount,
          eligibleCount: ng.eligibleCount,
          overLimitCount: ng.overLimitCount,
          totalMembers: ng.totalMembers,
          avgPerCapita: ng.totalCount > 0 ? ng.perCapitaSum / ng.totalCount : 0,
          sharePct:
            totalApplications > 0 ? (ng.totalCount / totalApplications) * 100 : 0,
          streets,
        };
      })
      .sort((a, b) =>
        a.neighborhood.localeCompare(b.neighborhood, "tr-TR", { numeric: true })
      );

    const flatStreetRows = neighborhoodGroups
      .flatMap((ng) => ng.streets)
      .sort(
        (a, b) =>
          a.neighborhood.localeCompare(b.neighborhood, "tr-TR", { numeric: true }) ||
          a.street.localeCompare(b.street, "tr-TR", { numeric: true })
      );

    return {
      totalAllCoal: geoReportRecords.length,
      totalApplications,
      eligibleCount,
      overLimitCount,
      totalHouseholdMembers,
      renterCount,
      debtorCount,
      reportedCount,
      unreportedCount,
      neighborhoodCount: neighborhoodGroups.length,
      streetCount: flatStreetRows.length,
      neighborhoodOptions,
      streetOptions,
      neighborhoodGroups,
      flatStreetRows,
      filteredItems,
    };
  }, [
    geoReportRecords,
    geoStatusFilter,
    geoNeighborhoodFilter,
    geoStreetFilter,
    geoStreetSearch,
    povertyThreshold,
  ]);

  const getGeoFilterSummaryText = () => {
    const statusMap: Record<typeof geoStatusFilter, string> = {
      all: "Tüm Başvurular",
      eligible: "Sınır Altında (Uygun)",
      over: "Sınır Üstünde",
      unreported: "Raporlanmamış",
      reported: "Raporlanan",
    };
    const parts = [
      `Mahalle: ${geoNeighborhoodFilter === "ALL" ? "Tümü" : geoNeighborhoodFilter}`,
      `Sokak: ${geoStreetFilter === "ALL" ? "Tümü" : geoStreetFilter}`,
      `Durum: ${statusMap[geoStatusFilter]}`,
    ];
    if (geoStreetSearch.trim()) {
      parts.push(`Arama: "${geoStreetSearch.trim().toLocaleUpperCase("tr-TR")}"`);
    }
    return parts.join("  |  ");
  };

  const handleExportGeoPdf = async () => {
    if (geoReportStats.totalApplications === 0) {
      toast.error("Raporlanacak başvuru verisi bulunamadı.");
      return;
    }
    setExportingGeoReport("pdf");
    try {
      const [{ default: jsPDF }, { default: autoTable }, { registerTurkishFont }] =
        await Promise.all([
          import("jspdf"),
          import("jspdf-autotable"),
          import("@/lib/pdfFont"),
        ]);

      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const fontName = await registerTurkishFont(doc);
      const dateStr = formatDateDotTR(new Date());
      const authorityName = formatStaffDisplayName(
        session?.user?.name,
        undefined,
        session?.user?.email,
        "Gökhan SUÇSUZ"
      );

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
      doc.text(
        "KÖMÜR YARDIMI MAHALLE VE SOKAK BAZLI İSTATİSTİK RAPORU",
        148.5,
        27,
        { align: "center" }
      );

      // Üst Bilgi ve Özet Şeridi
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(10, 30, 277, 16, 1.5, 1.5, "FD");
      doc.setFont(fontName, "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(30, 41, 59);
      doc.text(`Rapor Tarihi: ${dateStr}`, 14, 35.8);
      doc.text(
        `Toplam Başvuru: ${geoReportStats.totalApplications}  |  Mahalle Sayısı: ${geoReportStats.neighborhoodCount}  |  Sokak/Cadde Sayısı: ${geoReportStats.streetCount}  |  Uygun: ${geoReportStats.eligibleCount}  |  Sınır Üstü: ${geoReportStats.overLimitCount}  |  Toplam Nüfus: ${geoReportStats.totalHouseholdMembers} Kişi`,
        60,
        35.8
      );
      doc.text(`Rapor Yetkilisi: ${authorityName}`, 283, 35.8, { align: "right" });
      doc.setFontSize(7.8);
      doc.setTextColor(71, 85, 105);
      doc.text(`Filtre Kapsamı: ${getGeoFilterSummaryText()}`, 14, 42.2);

      // Bölüm 1: Mahalle / Köy Bazlı Özet Tablosu
      doc.setFont(fontName, "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text("1. MAHALLE / KÖY BAZLI BAŞVURU İSTATİSTİĞİ", 10, 52.5);

      const neighborhoodBody = geoReportStats.neighborhoodGroups.map((ng, idx) => [
        String(idx + 1),
        ng.neighborhood,
        String(ng.streets.length),
        String(ng.totalCount),
        String(ng.eligibleCount),
        String(ng.overLimitCount),
        `${ng.totalMembers} KİŞİ`,
        `%${ng.sharePct.toFixed(1)}`,
      ]);

      autoTable(doc, {
        startY: 55,
        margin: { left: 10, right: 10, bottom: 14 },
        head: [
          [
            "NO",
            "MAHALLE / KÖY",
            "SOKAK SAYISI",
            "TOPLAM BAŞVURU",
            "UYGUN (SINIR ALTI)",
            "SINIR ÜSTÜ",
            "TOPLAM NÜFUS",
            "GENEL PAY",
          ],
        ],
        body: neighborhoodBody,
        styles: {
          font: fontName,
          fontSize: 8.2,
          cellPadding: 2.3,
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
          0: { cellWidth: 12, halign: "center" },
          1: { cellWidth: 96, fontStyle: "bold" },
          2: { cellWidth: 28, halign: "center" },
          3: { cellWidth: 32, halign: "center", fontStyle: "bold" },
          4: { cellWidth: 32, halign: "center", textColor: [5, 150, 105] },
          5: { cellWidth: 26, halign: "center", textColor: [220, 38, 38] },
          6: { cellWidth: 28, halign: "center" },
          7: { cellWidth: 23, halign: "center", fontStyle: "bold" },
        },
      });

      const afterFirstY = ((doc as any).lastAutoTable?.finalY || 90) + 8;

      // Bölüm 2: Mahalle & Sokak Detaylı Dağılım Tablosu
      let section2StartY = afterFirstY;
      if (section2StartY > 175) {
        doc.addPage();
        section2StartY = 16;
      }
      doc.setFont(fontName, "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text("2. MAHALLE VE SOKAK / CADDE BAZLI DETAYLI BAŞVURU DAĞILIMI", 10, section2StartY);

      const streetBody = geoReportStats.neighborhoodGroups.flatMap((ng) =>
        ng.streets.map((sg) => [
          ng.neighborhood,
          sg.street,
          String(sg.totalCount),
          String(sg.eligibleCount),
          String(sg.overLimitCount),
          `${sg.totalMembers} KİŞİ`,
          `%${sg.neighborhoodSharePct.toFixed(1)}`,
          `%${sg.totalSharePct.toFixed(1)}`,
        ])
      );

      autoTable(doc, {
        startY: section2StartY + 2.5,
        margin: { left: 10, right: 10, bottom: 14 },
        head: [
          [
            "NO",
            "MAHALLE / KÖY",
            "SOKAK / CADDE",
            "BAŞVURU SAYISI",
            "UYGUN",
            "SINIR ÜSTÜ",
            "TOPLAM KİŞİ",
            "MAHALLE PAYI",
            "GENEL PAY",
          ],
        ],
        body: streetBody.map((row, idx) => [String(idx + 1), ...row]),
        styles: {
          font: fontName,
          fontSize: 8,
          cellPadding: 2.1,
          textColor: [15, 23, 42],
          lineColor: [203, 213, 225],
          lineWidth: 0.2,
          valign: "middle",
        },
        headStyles: {
          font: fontName,
          fontStyle: "bold",
          fillColor: [180, 83, 9],
          textColor: [255, 255, 255],
          halign: "center",
        },
        alternateRowStyles: {
          fillColor: [255, 251, 235],
        },
        columnStyles: {
          0: { cellWidth: 11, halign: "center" },
          1: { cellWidth: 58, fontStyle: "bold" },
          2: { cellWidth: 74 },
          3: { cellWidth: 26, halign: "center", fontStyle: "bold" },
          4: { cellWidth: 22, halign: "center", textColor: [5, 150, 105] },
          5: { cellWidth: 22, halign: "center", textColor: [220, 38, 38] },
          6: { cellWidth: 24, halign: "center" },
          7: { cellWidth: 20, halign: "center" },
          8: { cellWidth: 20, halign: "center" },
        },
        didDrawPage: (hookData) => {
          const pageCount = (doc as any).internal.getNumberOfPages();
          doc.setFont(fontName, "normal");
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text(
            "T.C. Edirne Valiliği Sosyal Yardımlaşma ve Dayanışma Vakfı Başkanlığı — Mahalle & Sokak İstatistik Raporu",
            10,
            203
          );
          doc.text(`Sayfa ${hookData.pageNumber} / ${pageCount}`, 287, 203, {
            align: "right",
          });
        },
      });

      // Sayfa 2'de başlıklar güncellendiğinde altbilginin tüm sayfalarda olması için head düzeltmesi:
      // Not: Yukarıdaki body 9 sütun ürettiği için head de 9 sütunlu olmalı; ikinci tabloyu tekrar doğrulayalım.
      doc.save(`Edirne_SYDV_Komur_Mahalle_Sokak_Istatistik_${dateStr}.pdf`);
      toast.success("Mahalle ve Sokak Bazlı İstatistik PDF Raporu indirildi.");
    } catch (err: any) {
      toast.error(err.message || "PDF raporu oluşturulamadı");
    } finally {
      setExportingGeoReport(null);
    }
  };

  const handleExportGeoExcel = async () => {
    if (geoReportStats.totalApplications === 0) {
      toast.error("Raporlanacak başvuru verisi bulunamadı.");
      return;
    }
    setExportingGeoReport("excel");
    try {
      const XLSX = await import("xlsx");
      const dateStr = formatDateDotTR(new Date());

      // Sayfa 1: Mahalle & Sokak İstatistiği
      const streetSheetRows: any[][] = [
        ["T.C. EDİRNE VALİLİĞİ"],
        ["SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞI"],
        [
          `KÖMÜR YARDIMI MAHALLE VE SOKAK BAZLI İSTATİSTİK RAPORU (Tarih: ${dateStr})`,
        ],
        [`Filtre: ${getGeoFilterSummaryText()}`],
        [
          `Toplam Başvuru: ${geoReportStats.totalApplications} | Mahalle: ${geoReportStats.neighborhoodCount} | Sokak/Cadde: ${geoReportStats.streetCount} | Uygun: ${geoReportStats.eligibleCount} | Sınır Üstü: ${geoReportStats.overLimitCount}`,
        ],
        [],
        [
          "SIRA NO",
          "MAHALLE / KÖY",
          "SOKAK / CADDE",
          "BAŞVURU SAYISI",
          "UYGUN (SINIR ALTI)",
          "SINIR ÜSTÜ",
          "TOPLAM HANE NÜFUSU",
          "MAHALLE İÇİ PAY (%)",
          "GENEL PAY (%)",
        ],
      ];

      let seq = 1;
      for (const ng of geoReportStats.neighborhoodGroups) {
        for (const sg of ng.streets) {
          streetSheetRows.push([
            seq++,
            ng.neighborhood,
            sg.street,
            sg.totalCount,
            sg.eligibleCount,
            sg.overLimitCount,
            sg.totalMembers,
            Number(sg.neighborhoodSharePct.toFixed(1)),
            Number(sg.totalSharePct.toFixed(1)),
          ]);
        }
      }

      const wsStreets = XLSX.utils.aoa_to_sheet(streetSheetRows);
      wsStreets["!cols"] = [
        { wch: 9 },
        { wch: 28 },
        { wch: 34 },
        { wch: 16 },
        { wch: 18 },
        { wch: 14 },
        { wch: 20 },
        { wch: 18 },
        { wch: 15 },
      ];

      // Sayfa 2: Mahalle Özeti
      const neighborhoodSheetRows: any[][] = [
        ["T.C. EDİRNE VALİLİĞİ — MAHALLE / KÖY BAZLI BAŞVURU ÖZETİ"],
        [`Rapor Tarihi: ${dateStr} | Filtre: ${getGeoFilterSummaryText()}`],
        [],
        [
          "SIRA NO",
          "MAHALLE / KÖY",
          "FARKLI SOKAK SAYISI",
          "TOPLAM BAŞVURU",
          "UYGUN (SINIR ALTI)",
          "SINIR ÜSTÜ",
          "TOPLAM HANE NÜFUSU",
          "GENEL PAY (%)",
        ],
      ];
      geoReportStats.neighborhoodGroups.forEach((ng, idx) => {
        neighborhoodSheetRows.push([
          idx + 1,
          ng.neighborhood,
          ng.streets.length,
          ng.totalCount,
          ng.eligibleCount,
          ng.overLimitCount,
          ng.totalMembers,
          Number(ng.sharePct.toFixed(1)),
        ]);
      });

      const wsNeighborhoods = XLSX.utils.aoa_to_sheet(neighborhoodSheetRows);
      wsNeighborhoods["!cols"] = [
        { wch: 9 },
        { wch: 30 },
        { wch: 20 },
        { wch: 16 },
        { wch: 18 },
        { wch: 14 },
        { wch: 20 },
        { wch: 15 },
      ];

      // Sayfa 3: Filtreli Başvuru Detayı
      const detailRows: any[][] = [
        ["FİLTRELİ KÖMÜR YARDIMI BAŞVURU LİSTESİ"],
        [],
        [
          "SIRA NO",
          "ADI SOYADI",
          "T.C. KİMLİK NO",
          "MAHALLE / KÖY",
          "SOKAK / CADDE",
          "AÇIK ADRES",
          "KİŞİ SAYISI",
          "KİŞİ BAŞI GELİR (TL)",
          "DURUM",
        ],
      ];
      geoReportStats.filteredItems.forEach((item, idx) => {
        detailRows.push([
          idx + 1,
          item.rec.citizenName,
          item.rec.tcNo,
          item.neighborhood,
          item.street,
          item.rec.coalData?.address || "-",
          item.householdSize,
          item.perCapitaIncome,
          item.isEligible ? "SINIR ALTINDA (UYGUN)" : "SINIR ÜSTÜNDE",
        ]);
      });
      const wsDetails = XLSX.utils.aoa_to_sheet(detailRows);
      wsDetails["!cols"] = [
        { wch: 9 },
        { wch: 26 },
        { wch: 15 },
        { wch: 24 },
        { wch: 28 },
        { wch: 38 },
        { wch: 12 },
        { wch: 18 },
        { wch: 22 },
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, wsStreets, "Mahalle & Sokak İstatistiği");
      XLSX.utils.book_append_sheet(wb, wsNeighborhoods, "Mahalle Özeti");
      XLSX.utils.book_append_sheet(wb, wsDetails, "Filtreli Başvurular");
      XLSX.writeFile(wb, `Edirne_SYDV_Komur_Mahalle_Sokak_Istatistik_${dateStr}.xlsx`);
      toast.success("Mahalle ve Sokak Bazlı İstatistik Excel Raporu indirildi.");
    } catch (err: any) {
      toast.error(err.message || "Excel raporu oluşturulamadı");
    } finally {
      setExportingGeoReport(null);
    }
  };

  const handleRedownloadBatch = async (
    batchId: string,
    format: "excel" | "pdf"
  ) => {
    if (!isOnlySuperAdmin) return;
    const key = `${batchId}:${format}`;
    setRedownloadingBatchKey(key);
    try {
      const res = await fetch(`/api/coal-reports/${batchId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Rapor verileri alınamadı");
      const records: PetitionRecord[] = data.records || [];
      if (records.length === 0) {
        toast.error("Bu rapor listesinde görüntülenecek aktif kayıt kalmamış.");
        return;
      }
      const batchNo = Number(data.batch?.batchNo || 1);
      const usedThreshold =
        typeof data.threshold === "number" ? data.threshold : povertyThreshold;
      if (format === "excel") {
        await generateCoalExcelFile({
          records,
          threshold: usedThreshold,
          batchNo,
          reportDate: data.batch?.createdAt,
        });
      } else {
        await generateCoalPdfFile({
          records,
          threshold: usedThreshold,
          batchNo,
          reportDate: data.batch?.createdAt,
          authorityName: data.batch?.createdByName,
        });
      }
      toast.success(`Rapor #${batchNo} (${format.toUpperCase()}) tekrar indirildi.`);
    } catch (err: any) {
      toast.error(err.message || "Rapor tekrar indirilemedi");
    } finally {
      setRedownloadingBatchKey(null);
    }
  };

  const handleCancelBatch = (batch: CoalReportBatchListItem) => {
    if (!isOnlySuperAdmin || batch.status === "cancelled") return;
    setConfirmState({
      isOpen: true,
      title: `Rapor #${batch.batchNo} Listesini İptal Et`,
      type: "danger",
      confirmText: "Evet, Raporu İptal Et",
      message: (
        <div className="space-y-2">
          <p>
            <strong>Rapor #{batch.batchNo}</strong> ({batch.recordCount} kömür dilekçesi)
            rapor listesini iptal etmek istediğinize emin misiniz?
          </p>
          <p className="text-xs text-slate-500">
            İptal işlemi sonrası bu raporda yer alan tüm dilekçeler{" "}
            <strong>Raporlanmamış</strong> durumuna döner ve yeni raporlarda tekrar yer
            alabilir. Dilekçe kayıtları silinmez.
          </p>
        </div>
      ),
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isLoading: true }));
        setCancellingBatchId(batch._id);
        try {
          const res = await fetch(`/api/coal-reports/${batch._id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Rapor iptal edilemedi");
          toast.success(
            `Rapor #${batch.batchNo} iptal edildi. Kayıtlar tekrar raporlanabilir duruma geldi.`
          );
          setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
          void fetchCoalBatches();
          fetchPetitions();
        } catch (err: any) {
          toast.error(err.message || "İptal işlemi başarısız");
          setConfirmState((p) => ({ ...p, isLoading: false }));
        } finally {
          setCancellingBatchId(null);
        }
      },
    });
  };

  const handleCancelAllBatches = () => {
    if (!isOnlySuperAdmin || coalBatchesSummary.activeBatchCount === 0) return;
    setConfirmState({
      isOpen: true,
      title: "Tüm Aktif Kömür Raporlarını İptal Et",
      type: "danger",
      confirmText: "Tüm Listeleri İptal Et",
      message: (
        <div className="space-y-2">
          <p>
            Şu anda aktif olan <strong>{coalBatchesSummary.activeBatchCount} adet</strong>{" "}
            rapor listesinin tamamını iptal etmek istediğinize emin misiniz?
          </p>
          <p className="text-xs text-slate-500">
            Tüm listeler iptal edildiğinde o ana kadarki tüm kömür dilekçeleri tekrar
            raporlanabilir duruma geçecektir.
          </p>
        </div>
      ),
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isLoading: true }));
        setCancellingBatchId("ALL");
        try {
          const res = await fetch("/api/coal-reports?all=true", {
            method: "DELETE",
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Listeler iptal edilemedi");
          toast.success(
            `${data.cancelledCount} aktif rapor listesi iptal edildi. Tüm kömür dilekçeleri artık yeniden raporlanabilir.`
          );
          setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
          void fetchCoalBatches();
          fetchPetitions();
        } catch (err: any) {
          toast.error(err.message || "Toplu iptal işlemi başarısız");
          setConfirmState((p) => ({ ...p, isLoading: false }));
        } finally {
          setCancellingBatchId(null);
        }
      },
    });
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

  const selectedStaffObj = useMemo(
    () =>
      staffFilter !== "all"
        ? stats.staffBreakdown.find((s) => s.userId === staffFilter) || null
        : null,
    [staffFilter, stats.staffBreakdown]
  );

  const getStaffActiveTabCount = useCallback(
    (st: {
      detayli: number;
      matbu: number;
      komur: number;
      archivedKomur?: number;
      total: number;
    }) => {
      if (activeTab === "detayli") return st.detayli;
      if (activeTab === "matbu") return st.matbu;
      if (activeTab === "komur") {
        return coalSubTab === "archive" ? st.archivedKomur || 0 : st.komur;
      }
      return st.total;
    },
    [activeTab, coalSubTab]
  );

  const activeTabTotalCount =
    activeTab === "detayli"
      ? stats.detayliCount
      : activeTab === "matbu"
        ? stats.matbuCount
        : activeTab === "komur"
          ? coalSubTab === "archive"
            ? stats.archivedKomurCount
            : stats.komurCount
          : stats.totalCount;

  const activeTabTypeShortLabel =
    activeTab === "detayli"
      ? "Detaylı"
      : activeTab === "matbu"
        ? "Matbu"
        : activeTab === "komur"
          ? coalSubTab === "archive"
            ? "Arşiv"
            : "Kömür"
          : "Toplam";

  const sortedStaffForActiveTab = useMemo(() => {
    return [...stats.staffBreakdown].sort((a, b) => {
      const countA = getStaffActiveTabCount(a);
      const countB = getStaffActiveTabCount(b);
      if (countB !== countA) return countB - countA;
      if (b.total !== a.total) return b.total - a.total;
      return a.name.localeCompare(b.name, "tr");
    });
  }, [stats.staffBreakdown, getStaffActiveTabCount]);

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
              {(!editingId || (editorType === "komur" && !savedHouseholdNo)) && (
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-semibold">
                  {!editingId
                    ? "Hiç kaydedilmeyen dilekçeler yazdırılamaz"
                    : "Yazdırma için önce zorunlu Hane No bilgisini kaydedin"}
                </span>
              )}
              <button
                type="button"
                onClick={handlePrintCurrent}
                disabled={!editingId || (editorType === "komur" && !savedHouseholdNo)}
                title={
                  !editingId
                    ? "Hiç kaydedilmeyen dilekçeler yazdırılamaz. Lütfen önce dilekçeyi kaydedin."
                    : editorType === "komur" && !savedHouseholdNo
                      ? "Önce zorunlu Hane No bilgisini girip dilekçeyi kaydedin"
                      : "Yazdır / PDF"
                }
                className={`px-4 py-2.5 rounded-xl bg-slate-800 text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-all shadow-sm ${
                  !editingId || (editorType === "komur" && !savedHouseholdNo)
                    ? "opacity-45 cursor-not-allowed"
                    : "hover:bg-slate-900"
                }`}
              >
                <Printer className="w-4 h-4" />
                Yazdır / PDF
              </button>
              <button
                type="button"
                onClick={handleDownloadEditorDocx}
                disabled={!editingId || (editorType === "komur" && !savedHouseholdNo)}
                title={
                  !editingId
                    ? "Önce dilekçeyi sisteme kaydedin"
                    : editorType === "komur" && !savedHouseholdNo
                      ? "Önce zorunlu Hane No bilgisini girip dilekçeyi kaydedin"
                      : "Word (.docx) İndir"
                }
                className={`px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-all shadow-sm ${
                  !editingId || (editorType === "komur" && !savedHouseholdNo)
                    ? "opacity-45 cursor-not-allowed"
                    : "hover:bg-indigo-700"
                }`}
              >
                <Download className="w-4 h-4" />
                Word (.docx) İndir
              </button>
              <button
                type="button"
                disabled={saving || (Boolean(editingId) && !isEditorDirty)}
                onClick={handleSavePetition}
                title={
                  editingId && !isEditorDirty
                    ? "Dilekçe kaydedildi. Değişiklik yapıldığında kaydet butonu tekrar aktif olur."
                    : editingId
                      ? "Değişiklikleri Kaydet"
                      : "Dilekçeyi Sisteme Kaydet"
                }
                className={`px-5 py-2.5 rounded-xl text-white text-xs sm:text-sm font-bold flex items-center gap-2 transition-all shadow-lg disabled:opacity-45 disabled:cursor-not-allowed ${
                  saveSuccess || (editingId && !isEditorDirty)
                    ? "bg-emerald-600 shadow-emerald-600/20"
                    : "bg-blue-600 hover:bg-blue-700 shadow-blue-600/25"
                }`}
              >
                {saveSuccess ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    Kaydedildi!
                  </>
                ) : editingId && !isEditorDirty ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    Kaydedildi (Değişiklik Yok)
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

          {/* Detaylı ve Matbu Dilekçeler İçin Standart Üst Kimlik Alanı */}
          {editorType !== "komur" && (
            <div className="space-y-3 pt-3 border-t border-slate-100">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    Dilekçe Sahibi Adı Soyadı <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    value={citizenName}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const { tc: extractedTc, cleanText } = extractAndCleanTC(raw);
                      if (extractedTc) {
                        const nextName = (cleanText || citizenName).toLocaleUpperCase("tr-TR");
                        setCitizenName(nextName);
                        setTcNo(extractedTc);
                        setIsEditorDirty(true);
                        scheduleCaretRestore(e.target, nextName.length, nextName.length);
                        syncLiveFieldsToEditor(
                          nextName,
                          extractedTc,
                          subject,
                          editorDateStr,
                          citizenAddress,
                          citizenPhone
                        );
                        return;
                      }
                      const val = applyUppercaseKeepCaret(e.target);
                      setCitizenName(val);
                      setIsEditorDirty(true);
                      syncLiveFieldsToEditor(
                        val,
                        tcNo,
                        subject,
                        editorDateStr,
                        citizenAddress,
                        citizenPhone
                      );
                    }}
                    placeholder="ÖRN: AHMET YILMAZ"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:outline-none text-sm font-semibold text-slate-900 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                    T.C. Kimlik No (Sadece Rakam) <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={tcNo}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const { tc: extractedTc, cleanText } = extractAndCleanTC(raw);
                      if (extractedTc && cleanText.length >= 2) {
                        const nextName = citizenName.trim()
                          ? citizenName
                          : cleanText.toLocaleUpperCase("tr-TR");
                        if (!citizenName.trim()) {
                          setCitizenName(nextName);
                        }
                        setTcNo(extractedTc);
                        setIsEditorDirty(true);
                        scheduleCaretRestore(e.target, extractedTc.length, extractedTc.length);
                        syncLiveFieldsToEditor(
                          nextName,
                          extractedTc,
                          subject,
                          editorDateStr,
                          citizenAddress,
                          citizenPhone
                        );
                        return;
                      }
                      const val = applyDigitsKeepCaret(e.target, 11);
                      setTcNo(val);
                      setIsEditorDirty(true);
                      syncLiveFieldsToEditor(
                        citizenName,
                        val,
                        subject,
                        editorDateStr,
                        citizenAddress,
                        citizenPhone
                      );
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
                      const val = applyUppercaseKeepCaret(e.target);
                      setSubject(val);
                      setIsEditorDirty(true);
                      syncLiveFieldsToEditor(
                        citizenName,
                        tcNo,
                        val,
                        editorDateStr,
                        citizenAddress,
                        citizenPhone
                      );
                    }}
                    placeholder="ÖRN: NAKDİ YARDIM TALEBİ"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:outline-none text-sm text-slate-900 uppercase"
                  />
                </div>
              </div>

              {/* Matbu Dilekçe İçin Ad Soyad ve T.C. Kimlik Altında Zorunlu Adres ve Telefon Giriş Alanları */}
              {editorType === "matbu" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="matbu-address-input"
                      className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1"
                    >
                      Açık Adres (Mahalle, Cadde, Sokak, Kapı / Daire No){" "}
                      <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="matbu-address-input"
                      type="text"
                      value={citizenAddress}
                      onChange={(e) => {
                        const val = applyUppercaseKeepCaret(e.target);
                        setCitizenAddress(val);
                        setIsEditorDirty(true);
                        syncLiveFieldsToEditor(
                          citizenName,
                          tcNo,
                          subject,
                          editorDateStr,
                          val,
                          citizenPhone
                        );
                      }}
                      placeholder="ÖRN: BABADEMİRTAŞ MAH. SEBİL SOK. NO:15 DAİRE:2 EDİRNE (Zorunlu)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-emerald-600 focus:outline-none text-sm font-semibold text-slate-900 uppercase"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="matbu-phone-input"
                      className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1"
                    >
                      Telefon No <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="matbu-phone-input"
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      value={formatTurkishPhone(citizenPhone)}
                      onPaste={(e) => {
                        const pasted = e.clipboardData?.getData("text");
                        if (!pasted) return;
                        e.preventDefault();
                        const input = e.currentTarget;
                        const start = input.selectionStart ?? input.value.length;
                        const end = input.selectionEnd ?? input.value.length;
                        const pastedDigits = normalizeTurkishPhoneDigits(pasted);
                        const combinedRaw =
                          pastedDigits.length >= 10
                            ? pasted
                            : input.value.slice(0, start) + pasted + input.value.slice(end);
                        const formatted = formatTurkishPhone(combinedRaw);
                        setCitizenPhone(formatted);
                        setIsEditorDirty(true);
                        syncLiveFieldsToEditor(
                          citizenName,
                          tcNo,
                          subject,
                          editorDateStr,
                          citizenAddress,
                          formatted
                        );
                      }}
                      onChange={(e) => {
                        const input = e.target;
                        const rawVal = input.value;
                        const caret = input.selectionStart ?? rawVal.length;
                        const prevFormatted = formatTurkishPhone(citizenPhone);
                        const prevDigits = normalizeTurkishPhoneDigits(prevFormatted);
                        let nextDigits = normalizeTurkishPhoneDigits(rawVal);

                        let targetDigitCountBeforeCaret = normalizeTurkishPhoneDigits(
                          rawVal.slice(0, caret)
                        ).length;

                        if (
                          rawVal.length === prevFormatted.length - 1 &&
                          nextDigits === prevDigits &&
                          prevDigits.length > 0
                        ) {
                          const rawDigitsBeforeCaret = rawVal
                            .slice(0, caret)
                            .replace(/\D/g, "").length;
                          if (rawDigitsBeforeCaret > 0) {
                            nextDigits =
                              prevDigits.slice(0, rawDigitsBeforeCaret - 1) +
                              prevDigits.slice(rawDigitsBeforeCaret);
                            targetDigitCountBeforeCaret = rawDigitsBeforeCaret - 1;
                          }
                        }

                        const formatted = formatTurkishPhone(nextDigits);
                        setCitizenPhone(formatted);
                        setIsEditorDirty(true);
                        syncLiveFieldsToEditor(
                          citizenName,
                          tcNo,
                          subject,
                          editorDateStr,
                          citizenAddress,
                          formatted
                        );

                        if (caret < rawVal.length || formatted !== rawVal) {
                          requestAnimationFrame(() => {
                            if (document.activeElement !== input) return;
                            if (targetDigitCountBeforeCaret <= 0) {
                              input.setSelectionRange(0, 0);
                              return;
                            }
                            let seen = 0;
                            let pos = formatted.length;
                            for (let i = 0; i < formatted.length; i++) {
                              if (/\d/.test(formatted[i])) {
                                seen++;
                                if (seen === targetDigitCountBeforeCaret) {
                                  pos = i + 1;
                                  break;
                                }
                              }
                            }
                            input.setSelectionRange(pos, pos);
                          });
                        }
                      }}
                      placeholder="0 5XX XXX XX XX (Zorunlu)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-emerald-600 focus:outline-none text-sm font-mono font-bold text-slate-900 tabular-nums"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* KÖMÜR YARDIMI DİLEKÇESİ — EXCEL ÇALIŞMA SAYFASI GÖRÜNÜMÜ */}
          {editorType === "komur" && (
            <div
              ref={coalSheetRef}
              onKeyDown={handleExcelGridKeyDown}
              className="mt-2 rounded-xl border border-slate-300 bg-white shadow-xs overflow-hidden"
            >
              {/* 1. Excel Üst Şerit (Workbook Başlığı & Anlık Durum) */}
              <div className="px-3.5 py-2.5 bg-[#107c41] text-white flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                    <FileSpreadsheet className="w-4.5 h-4.5 text-white" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-xs sm:text-sm font-extrabold tracking-tight text-white">
                        KÖMÜR YARDIMI DİLEKÇESİ — VERİ GİRİŞ TABLOSU
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-emerald-950/50 border border-white/20 text-[10px] font-mono font-bold text-emerald-100">
                        Enter / Tab: Sonraki Hücre
                      </span>
                    </div>
                    <p className="text-[11px] text-emerald-100 truncate">
                      Hücrelere girilen tüm veriler aşağıdaki resmi dilekçe metnine anlık olarak işlenir.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const resetSubject = "KÖMÜR YARDIMI";
                      setCitizenName("");
                      setTcNo("");
                      setSubject(resetSubject);
                      setCoalForm(DEFAULT_COAL_FORM);
                      setIsEditorDirty(true);
                      syncLiveFieldsToEditor("", "", resetSubject, editorDateStr);
                      syncCoalFieldsToEditor(DEFAULT_COAL_FORM, editorDateStr);
                      toast.success("Tablo hücreleri temizlendi.");
                    }}
                    className="h-8 px-2.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                    title="Tablodaki tüm hücreleri sıfırla"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Hücreleri Temizle</span>
                  </button>

                  <div className="px-3 py-1 rounded-lg bg-white text-slate-900 flex items-center gap-2 shadow-2xs">
                    <div className="text-right leading-tight">
                      <div className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
                        Kişi Başı (Sınır: {formatCurrencyTR(povertyThreshold)} ₺)
                      </div>
                      <div className="text-xs sm:text-sm font-black tabular-nums text-slate-900">
                        {formatCurrencyTR(computedEditorCoalMetrics.perCapitaIncome)} ₺ / Kişi
                      </div>
                    </div>
                    <span
                      className={`px-2 py-1 rounded-md text-[10px] font-black text-white whitespace-nowrap ${
                        computedEditorCoalMetrics.isBelowThreshold
                          ? "bg-[#107c41]"
                          : "bg-red-600"
                      }`}
                    >
                      {computedEditorCoalMetrics.isBelowThreshold
                        ? "SINIR ALTINDA (UYGUN)"
                        : "SINIR ÜSTÜNDE"}
                    </span>
                  </div>
                </div>
              </div>

              {/* 2. Excel Formül Çubuğu (fx) */}
              <div className="bg-[#f8fafc] border-b border-slate-300 flex flex-wrap sm:flex-nowrap items-center text-xs">
                <div className="w-14 shrink-0 py-1.5 px-2 bg-white border-r border-slate-300 font-mono font-extrabold text-center text-[#107c41] select-none">
                  {activeExcelCell}
                </div>
                <div className="px-2.5 py-1.5 border-r border-slate-200 font-serif italic font-black text-slate-500 select-none shrink-0">
                  fx
                </div>
                <div className="px-3 py-1.5 text-[11px] sm:text-xs text-slate-700 font-mono flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                  <span className="font-semibold text-slate-900 tabular-nums">
                    = TOPLAM_GELİR ({formatCurrencyTR(computedEditorCoalMetrics.totalHouseholdIncome)} ₺) ÷ KİŞİ_SAYISI ({computedEditorCoalMetrics.householdSize})
                  </span>
                  <span className="text-slate-400">→</span>
                  <span
                    className={`font-extrabold tabular-nums ${
                      computedEditorCoalMetrics.isBelowThreshold
                        ? "text-emerald-700"
                        : "text-red-700"
                    }`}
                  >
                    {formatCurrencyTR(computedEditorCoalMetrics.perCapitaIncome)} ₺ / Kişi
                  </span>
                  <span className="text-[11px] font-sans text-slate-500">
                    (Kira ve borç tutarları muhtaçlık hesabına dahil edilmez)
                  </span>
                </div>
              </div>

              {/* Eski Dilekçelerde Eksik Hane No Zorunluluk Uyarısı */}
              {editingId && !savedHouseholdNo && (
                <div className="px-3.5 py-2.5 bg-amber-50 border-b border-amber-300 text-amber-950 flex items-start sm:items-center gap-2.5 text-xs">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                  <div className="font-semibold">
                    <span className="font-extrabold">Zorunlu Alan Uyarısı:</span> Bu dilekçe daha önce{" "}
                    <strong>Hane No</strong> girilmeden kaydedilmiştir. Düzenlemeyi kaydedebilmek için{" "}
                    <strong>C1</strong> hücresindeki <strong>Hane No</strong> alanını doldurmanız zorunludur (dilekçe çıktısında görünmez).
                  </div>
                </div>
              )}

              {/* Canlı Mükerrer Hane No Engelleme Uyarısı */}
              {householdNoCheck.status === "duplicate" && (
                <div className="px-3.5 py-2.5 bg-red-50 border-b border-red-300 text-red-950 flex items-start sm:items-center gap-2.5 text-xs">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5 sm:mt-0" />
                  <div className="font-semibold">
                    <span className="font-extrabold">Mükerrer Başvuru Engeli:</span>{" "}
                    <strong>#{householdNoCheck.checkedNo}</strong> Hane Numarası sistemde zaten kayıtlıdır
                    {householdNoCheck.dateStr
                      ? ` (Kayıt Tarihi: ${householdNoCheck.dateStr}${
                          householdNoCheck.staffName ? ` • Personel: ${householdNoCheck.staffName}` : ""
                        })`
                      : ""}
                    . Aynı Hane No ile ikinci kez kömür yardımı dilekçesi kaydedilemez!
                  </div>
                </div>
              )}

              {/* 3. Masaüstü Sütun Harf Başlıkları (A | B | C | D) */}
              <div
                aria-hidden="true"
                className="hidden lg:grid lg:grid-cols-[36px_repeat(4,minmax(0,1fr))] bg-[#f1f5f9] border-b border-slate-300 text-[11px] font-extrabold text-slate-600 select-none"
              >
                <div className="py-1 border-r border-slate-300 text-center text-slate-400">#</div>
                <div className="py-1 border-r border-slate-300 text-center">A</div>
                <div className="py-1 border-r border-slate-300 text-center">B</div>
                <div className="py-1 border-r border-slate-300 text-center">C</div>
                <div className="py-1 text-center">D</div>
              </div>

              {/* SATIR 1: A1 Ad Soyad | B1 T.C. Kimlik No | C1 Telefon No | D1 Dilekçe Konusu */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[36px_repeat(4,minmax(0,1fr))] border-b border-slate-300">
                <div
                  aria-hidden="true"
                  className="hidden lg:flex items-center justify-center bg-[#f1f5f9] border-r border-slate-300 font-mono text-xs font-bold text-slate-500 select-none"
                >
                  1
                </div>

                {/* A1: Dilekçe Sahibi Adı Soyadı */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors border-b sm:border-b lg:border-b-0 sm:border-r border-slate-300">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-a1"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Dilekçe Sahibi Adı Soyadı <span className="text-red-600">*</span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">A1</span>
                  </div>
                  <input
                    id="excel-cell-a1"
                    data-excel-nav="true"
                    type="text"
                    value={citizenName}
                    onFocus={() => setActiveExcelCell("A1")}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const { tc: extractedTc, cleanText } = extractAndCleanTC(raw);
                      if (extractedTc) {
                        const nextName = (cleanText || citizenName).toLocaleUpperCase("tr-TR");
                        setCitizenName(nextName);
                        setTcNo(extractedTc);
                        setIsEditorDirty(true);
                        scheduleCaretRestore(e.target, nextName.length, nextName.length);
                        syncLiveFieldsToEditor(nextName, extractedTc, subject, editorDateStr);
                        return;
                      }
                      const val = applyUppercaseKeepCaret(e.target);
                      setCitizenName(val);
                      setIsEditorDirty(true);
                      syncLiveFieldsToEditor(val, tcNo, subject, editorDateStr);
                    }}
                    placeholder="ÖRN: AHMET YILMAZ"
                    className="w-full px-2.5 py-2 bg-transparent text-sm font-extrabold text-slate-900 placeholder:text-slate-300 placeholder:font-normal focus:outline-none uppercase"
                  />
                </div>

                {/* B1: T.C. Kimlik No */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors border-b sm:border-b lg:border-b-0 lg:border-r border-slate-300">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-b1"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      T.C. Kimlik No (11 Hane) <span className="text-red-600">*</span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">B1</span>
                  </div>
                  <input
                    id="excel-cell-b1"
                    data-excel-nav="true"
                    type="text"
                    inputMode="numeric"
                    value={tcNo}
                    onFocus={() => setActiveExcelCell("B1")}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const { tc: extractedTc, cleanText } = extractAndCleanTC(raw);
                      if (extractedTc && cleanText.length >= 2) {
                        const nextName = citizenName.trim()
                          ? citizenName
                          : cleanText.toLocaleUpperCase("tr-TR");
                        if (!citizenName.trim()) {
                          setCitizenName(nextName);
                        }
                        setTcNo(extractedTc);
                        setIsEditorDirty(true);
                        scheduleCaretRestore(e.target, extractedTc.length, extractedTc.length);
                        syncLiveFieldsToEditor(nextName, extractedTc, subject, editorDateStr);
                        return;
                      }
                      const val = applyDigitsKeepCaret(e.target, 11);
                      setTcNo(val);
                      setIsEditorDirty(true);
                      syncLiveFieldsToEditor(citizenName, val, subject, editorDateStr);
                    }}
                    placeholder="11 haneli T.C. No"
                    className="w-full px-2.5 py-2 bg-transparent text-sm font-mono font-extrabold text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-300 placeholder:font-normal focus:outline-none"
                  />
                </div>

                {/* C1: Hane No (Zorunlu • Tekil • Dilekçe Çıktısında Görünmez) */}
                <div
                  className={`transition-colors border-b sm:border-b-0 sm:border-r border-slate-300 ${
                    householdNoCheck.status === "duplicate"
                      ? "bg-red-50/80 ring-2 ring-inset ring-red-600"
                      : editingId && !savedHouseholdNo && !coalForm.householdNo.trim()
                        ? "bg-amber-50/70 focus-within:bg-amber-50 focus-within:ring-2 focus-within:ring-inset focus-within:ring-amber-600"
                        : "bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41]"
                  }`}
                >
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-c1"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer flex items-center gap-1 flex-wrap"
                    >
                      <span>
                        Hane No <span className="text-red-600">*</span>
                      </span>
                      <span
                        className="px-1.5 py-0.2 rounded bg-slate-200/80 text-[9px] font-bold text-slate-600 normal-case tracking-normal"
                        title="Bu alan yalnızca mükerrer başvuru kontrolü içindir; yazdırılan veya indirilen dilekçe üzerinde kesinlikle görünmez."
                      >
                        Dilekçede Görünmez
                      </span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400 shrink-0">C1</span>
                  </div>
                  <div className="flex items-center gap-1.5 px-2.5 py-2">
                    <input
                      id="excel-cell-c1"
                      data-excel-nav="true"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      value={coalForm.householdNo}
                      onFocus={() => setActiveExcelCell("C1")}
                      onBlur={() => {
                        const normalized = normalizeHouseholdNoClient(coalForm.householdNo);
                        if (normalized !== coalForm.householdNo) {
                          setCoalForm((prev) => ({ ...prev, householdNo: normalized }));
                        }
                      }}
                      onChange={(e) => {
                        const input = e.target;
                        const raw = input.value;
                        const start = input.selectionStart;
                        const end = input.selectionEnd;
                        const cleaned = raw
                          .replace(/[\r\n\t\s#]+/g, "")
                          .toLocaleUpperCase("tr-TR")
                          .slice(0, 32);
                        if (start !== null && end !== null) {
                          const nextStart = computeCaretForTransformedValue(
                            raw,
                            start,
                            (p) => p.replace(/[\r\n\t\s#]+/g, "").toLocaleUpperCase("tr-TR"),
                            32
                          );
                          const nextEnd = computeCaretForTransformedValue(
                            raw,
                            end,
                            (p) => p.replace(/[\r\n\t\s#]+/g, "").toLocaleUpperCase("tr-TR"),
                            32
                          );
                          scheduleCaretRestore(input, nextStart, nextEnd);
                        }
                        setCoalForm((prev) => ({ ...prev, householdNo: cleaned }));
                        setIsEditorDirty(true);
                      }}
                      placeholder="ÖRN: 14520 (Zorunlu)"
                      className={`w-full bg-transparent text-sm font-mono font-extrabold tabular-nums placeholder:font-sans placeholder:text-slate-300 placeholder:font-normal focus:outline-none ${
                        householdNoCheck.status === "duplicate"
                          ? "text-red-700"
                          : "text-slate-900"
                      }`}
                    />
                    {householdNoCheck.status === "checking" && (
                      <span
                        className="w-3.5 h-3.5 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin shrink-0"
                        title="Hane No kontrol ediliyor..."
                      />
                    )}
                    {householdNoCheck.status === "available" && (
                      <span
                        className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300 text-[9.5px] font-extrabold whitespace-nowrap shrink-0"
                        title="Bu Hane No ile daha önce kayıt açılmamış (Uygun)"
                      >
                        ✓ Tekil
                      </span>
                    )}
                    {householdNoCheck.status === "duplicate" && (
                      <span
                        className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[9.5px] font-extrabold whitespace-nowrap shrink-0"
                        title="Bu Hane No sistemde zaten kayıtlı!"
                      >
                        ✕ Mükerrer
                      </span>
                    )}
                  </div>
                </div>

                {/* D1: Telefon Numarası (Zorunlu) */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-d1"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Telefon No <span className="text-red-600">*</span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">D1</span>
                  </div>
                  <input
                    id="excel-cell-d1"
                    data-excel-nav="true"
                    type="tel"
                    inputMode="tel"
                    autoComplete="off"
                    value={formatTurkishPhone(coalForm.phone)}
                    onFocus={() => setActiveExcelCell("D1")}
                    onPaste={(e) => {
                      const pasted = e.clipboardData?.getData("text");
                      if (!pasted) return;
                      e.preventDefault();
                      const input = e.currentTarget;
                      const start = input.selectionStart ?? input.value.length;
                      const end = input.selectionEnd ?? input.value.length;
                      const pastedDigits = normalizeTurkishPhoneDigits(pasted);
                      const combinedRaw =
                        pastedDigits.length >= 10
                          ? pasted
                          : input.value.slice(0, start) + pasted + input.value.slice(end);
                      const formatted = formatTurkishPhone(combinedRaw);
                      const next = { ...coalForm, phone: formatted };
                      setCoalForm(next);
                      setIsEditorDirty(true);
                      syncCoalFieldsToEditor(next, editorDateStr);
                    }}
                    onChange={(e) => {
                      const input = e.target;
                      const rawVal = input.value;
                      const caret = input.selectionStart ?? rawVal.length;
                      const prevFormatted = formatTurkishPhone(coalForm.phone);
                      const prevDigits = normalizeTurkishPhoneDigits(prevFormatted);
                      let nextDigits = normalizeTurkishPhoneDigits(rawVal);

                      let targetDigitCountBeforeCaret = normalizeTurkishPhoneDigits(
                        rawVal.slice(0, caret)
                      ).length;

                      // Aradaki otomatik boşluk Backspace ile silindiyse boşluğun solundaki rakamı sil
                      if (
                        rawVal.length === prevFormatted.length - 1 &&
                        nextDigits === prevDigits &&
                        prevDigits.length > 0
                      ) {
                        const rawDigitsBeforeCaret = rawVal
                          .slice(0, caret)
                          .replace(/\D/g, "").length;
                        if (rawDigitsBeforeCaret > 0) {
                          nextDigits =
                            prevDigits.slice(0, rawDigitsBeforeCaret - 1) +
                            prevDigits.slice(rawDigitsBeforeCaret);
                          targetDigitCountBeforeCaret = rawDigitsBeforeCaret - 1;
                        }
                      }

                      const formatted = formatTurkishPhone(nextDigits);
                      const next = { ...coalForm, phone: formatted };
                      setCoalForm(next);
                      setIsEditorDirty(true);
                      syncCoalFieldsToEditor(next, editorDateStr);

                      if (caret < rawVal.length || formatted !== rawVal) {
                        requestAnimationFrame(() => {
                          if (document.activeElement !== input) return;
                          if (targetDigitCountBeforeCaret <= 0) {
                            input.setSelectionRange(0, 0);
                            return;
                          }
                          let seen = 0;
                          let pos = formatted.length;
                          for (let i = 0; i < formatted.length; i++) {
                            if (/\d/.test(formatted[i])) {
                              seen++;
                              if (seen === targetDigitCountBeforeCaret) {
                                pos = i + 1;
                                break;
                              }
                            }
                          }
                          input.setSelectionRange(pos, pos);
                        });
                      }
                    }}
                    placeholder="0 5XX XXX XX XX (Zorunlu)"
                    className="w-full px-2.5 py-2 bg-transparent text-sm font-mono font-bold text-slate-900 tabular-nums placeholder:font-sans placeholder:text-slate-300 placeholder:font-normal focus:outline-none"
                  />
                </div>
              </div>

              {/* SATIR 2: A2 Kişi Sayısı | B2 Toplam Hane Geliri | C2 Kişi Başı Gelir (fx) | D2 Muhtaçlık Sonucu (fx) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[36px_repeat(4,minmax(0,1fr))] border-b border-slate-300">
                <div
                  aria-hidden="true"
                  className="hidden lg:flex items-center justify-center bg-[#f1f5f9] border-r border-slate-300 font-mono text-xs font-bold text-slate-500 select-none"
                >
                  2
                </div>

                {/* A2: Hanedeki Kişi Sayısı */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors border-b sm:border-b lg:border-b-0 sm:border-r border-slate-300">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-a2"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Hanedeki Kişi Sayısı <span className="text-red-600">*</span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">A2</span>
                  </div>
                  <div className="flex items-center px-2.5 py-2">
                    <input
                      id="excel-cell-a2"
                      data-excel-nav="true"
                      type="text"
                      inputMode="numeric"
                      maxLength={2}
                      value={coalForm.householdSize}
                      onFocus={() => setActiveExcelCell("A2")}
                      onChange={(e) => {
                        const digitsOnly = applyDigitsKeepCaret(e.target, 2);
                        const next = { ...coalForm, householdSize: digitsOnly };
                        setCoalForm(next);
                        setIsEditorDirty(true);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="1"
                      className="w-full bg-transparent text-sm font-black text-slate-900 tabular-nums focus:outline-none"
                    />
                    <span className="text-[11px] font-bold text-slate-400 shrink-0 select-none">
                      Kişi
                    </span>
                  </div>
                </div>

                {/* B2: Toplam Hane Geliri */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors border-b sm:border-b lg:border-b-0 lg:border-r border-slate-300">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-b2"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Toplam Hane Geliri (₺) <span className="text-red-600">*</span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">B2</span>
                  </div>
                  <div className="flex items-center px-2.5 py-2">
                    <input
                      id="excel-cell-b2"
                      data-excel-nav="true"
                      type="text"
                      inputMode="decimal"
                      value={coalForm.totalHouseholdIncome}
                      onFocus={() => setActiveExcelCell("B2")}
                      onChange={(e) => {
                        const sanitized = applyCurrencyKeepCaret(e.target);
                        const next = { ...coalForm, totalHouseholdIncome: sanitized };
                        setCoalForm(next);
                        setIsEditorDirty(true);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="0"
                      className="w-full bg-transparent text-sm font-black text-slate-900 tabular-nums focus:outline-none"
                    />
                    <span className="text-xs font-extrabold text-slate-500 shrink-0 select-none">
                      ₺
                    </span>
                  </div>
                </div>

                {/* C2: Otomatik Kişi Başı Gelir Hücresi (Formül) */}
                <div className="bg-slate-50/90 border-b sm:border-b-0 sm:border-r border-slate-300 select-none">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-100/90 border-b border-slate-200/70">
                    <span className="text-[10px] font-extrabold text-slate-600 uppercase tracking-wider">
                      Kişi Başı Gelir (Otomatik)
                    </span>
                    <span className="font-mono text-[10px] font-bold text-emerald-700">
                      C2 • =B2/A2
                    </span>
                  </div>
                  <div className="px-2.5 py-2 flex items-center justify-between">
                    <span className="text-sm font-black text-slate-900 tabular-nums">
                      {formatCurrencyTR(computedEditorCoalMetrics.perCapitaIncome)} ₺
                    </span>
                    <span className="text-[10px] font-bold text-slate-500">/ Kişi</span>
                  </div>
                </div>

                {/* D2: Otomatik Muhtaçlık Sonucu Hücresi (Formül) */}
                <div
                  className={`select-none ${
                    computedEditorCoalMetrics.isBelowThreshold
                      ? "bg-emerald-50/80 text-emerald-950"
                      : "bg-red-50/80 text-red-950"
                  }`}
                >
                  <div
                    className={`px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 border-b ${
                      computedEditorCoalMetrics.isBelowThreshold
                        ? "bg-emerald-100/70 border-emerald-200/80"
                        : "bg-red-100/70 border-red-200/80"
                    }`}
                  >
                    <span className="text-[10px] font-extrabold uppercase tracking-wider">
                      Muhtaçlık Durumu
                    </span>
                    <span className="font-mono text-[10px] font-bold opacity-75">D2 • fx</span>
                  </div>
                  <div className="px-2.5 py-2 flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-black uppercase tracking-wide ${
                        computedEditorCoalMetrics.isBelowThreshold
                          ? "text-emerald-800"
                          : "text-red-700"
                      }`}
                    >
                      {computedEditorCoalMetrics.isBelowThreshold
                        ? "✓ SINIR ALTINDA (UYGUN)"
                        : "✕ SINIR ÜSTÜNDE"}
                    </span>
                  </div>
                </div>
              </div>

              {/* SATIR 3: A3 Konut Durumu | B3 Aylık Kira Tutarı | C3 Borç Tutarı | D3 Borç Açıklaması */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[36px_repeat(4,minmax(0,1fr))] border-b border-slate-300">
                <div
                  aria-hidden="true"
                  className="hidden lg:flex items-center justify-center bg-[#f1f5f9] border-r border-slate-300 font-mono text-xs font-bold text-slate-500 select-none"
                >
                  3
                </div>

                {/* A3: Ev / Konut Durumu */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors border-b sm:border-b lg:border-b-0 sm:border-r border-slate-300">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-a3"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Ev / Konut Durumu
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">A3</span>
                  </div>
                  <select
                    id="excel-cell-a3"
                    data-excel-nav="true"
                    value={coalForm.housingStatus}
                    onFocus={() => setActiveExcelCell("A3")}
                    onChange={(e) => {
                      const statusVal = e.target.value as CoalFormState["housingStatus"];
                      const next: CoalFormState = {
                        ...coalForm,
                        housingStatus: statusVal,
                        rentAmount: statusVal === "Kiracı" ? coalForm.rentAmount : "0",
                      };
                      setCoalForm(next);
                      setIsEditorDirty(true);
                      syncCoalFieldsToEditor(next, editorDateStr);
                    }}
                    className="w-full px-2 py-2 bg-transparent text-sm font-bold text-slate-900 focus:outline-none cursor-pointer"
                  >
                    <option value="Ev Sahibi">Ev Sahibi</option>
                    <option value="Kiracı">Kiracı</option>
                    <option value="Akraba Yanı / Kira Ödemiyor">Akraba Yanı (Kira Yok)</option>
                  </select>
                </div>

                {/* B3: Aylık Kira Tutarı */}
                <div
                  className={`transition-colors border-b sm:border-b lg:border-b-0 lg:border-r border-slate-300 ${
                    coalForm.housingStatus !== "Kiracı"
                      ? "bg-slate-100/80"
                      : "bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41]"
                  }`}
                >
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-b3"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Aylık Kira Tutarı (₺)
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">B3</span>
                  </div>
                  <div className="flex items-center px-2.5 py-2">
                    <input
                      id="excel-cell-b3"
                      data-excel-nav="true"
                      type="text"
                      inputMode="decimal"
                      disabled={coalForm.housingStatus !== "Kiracı"}
                      readOnly={coalForm.housingStatus !== "Kiracı"}
                      value={coalForm.housingStatus === "Kiracı" ? coalForm.rentAmount : "0"}
                      onFocus={() => setActiveExcelCell("B3")}
                      onChange={(e) => {
                        if (coalForm.housingStatus !== "Kiracı") return;
                        const sanitized = applyCurrencyKeepCaret(e.target);
                        const next: CoalFormState = {
                          ...coalForm,
                          rentAmount: sanitized,
                        };
                        setCoalForm(next);
                        setIsEditorDirty(true);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="0"
                      title={
                        coalForm.housingStatus !== "Kiracı"
                          ? "Ev sahibi veya akraba yanı seçildiğinde kira 0 TL olarak sabittir"
                          : "Aylık Kira Tutarı (₺)"
                      }
                      className={`w-full bg-transparent text-sm font-extrabold tabular-nums focus:outline-none ${
                        coalForm.housingStatus !== "Kiracı"
                          ? "text-slate-400 cursor-not-allowed select-none"
                          : "text-slate-900"
                      }`}
                    />
                    <span className="text-xs font-bold text-slate-400 shrink-0 select-none">
                      {coalForm.housingStatus !== "Kiracı" ? "₺ (Sabit)" : "₺"}
                    </span>
                  </div>
                </div>

                {/* C3: Toplam Borç Tutarı */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors border-b sm:border-b-0 sm:border-r border-slate-300">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-c3"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Borç Tutarı (₺)
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">C3</span>
                  </div>
                  <div className="flex items-center px-2.5 py-2">
                    <input
                      id="excel-cell-c3"
                      data-excel-nav="true"
                      type="text"
                      inputMode="decimal"
                      value={coalForm.debtAmount}
                      onFocus={() => setActiveExcelCell("C3")}
                      onChange={(e) => {
                        const sanitized = applyCurrencyKeepCaret(e.target);
                        const amt = parseTurkishCurrencyInput(sanitized);
                        const next: CoalFormState = {
                          ...coalForm,
                          debtAmount: sanitized,
                          hasDebt: amt > 0 || Boolean(coalForm.debtDescription.trim()),
                        };
                        setCoalForm(next);
                        setIsEditorDirty(true);
                        syncCoalFieldsToEditor(next, editorDateStr);
                      }}
                      placeholder="0"
                      className="w-full bg-transparent text-sm font-extrabold text-slate-900 tabular-nums focus:outline-none"
                    />
                    <span className="text-xs font-bold text-slate-500 shrink-0 select-none">₺</span>
                  </div>
                </div>

                {/* D3: Borç Açıklaması */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-d3"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Borç Açıklaması
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">D3</span>
                  </div>
                  <input
                    id="excel-cell-d3"
                    data-excel-nav="true"
                    type="text"
                    value={coalForm.debtDescription}
                    onFocus={() => setActiveExcelCell("D3")}
                    onChange={(e) => {
                      const val = applyUppercaseKeepCaret(e.target);
                      const next: CoalFormState = {
                        ...coalForm,
                        debtDescription: val,
                        hasDebt:
                          Boolean(val.trim()) ||
                          parseTurkishCurrencyInput(coalForm.debtAmount) > 0,
                      };
                      setCoalForm(next);
                      setIsEditorDirty(true);
                      syncCoalFieldsToEditor(next, editorDateStr);
                    }}
                    placeholder="KREDİ, ELEKTRİK/SU FATURASI VB."
                    className="w-full px-2.5 py-2 bg-transparent text-sm font-semibold text-slate-900 placeholder:text-slate-300 placeholder:font-normal focus:outline-none uppercase"
                  />
                </div>
              </div>

              {/* SATIR 4: A4 Mahalle / Köy (Zorunlu) | B4:C4 Açık Adres (Zorunlu) | D4 Dilekçe Konusu */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[36px_repeat(4,minmax(0,1fr))] border-b border-slate-300">
                <div
                  aria-hidden="true"
                  className="hidden lg:flex items-center justify-center bg-[#f1f5f9] border-r border-slate-300 font-mono text-xs font-bold text-slate-500 select-none"
                >
                  4
                </div>

                {/* A4: Mahalle / Köy (Açık Adresten Otomatik • Salt Okunur) */}
                <div
                  onClick={() => {
                    setActiveExcelCell("B4");
                    document.getElementById("excel-cell-b4")?.focus();
                  }}
                  className="bg-slate-50/80 transition-colors border-b sm:border-b-0 sm:border-r border-slate-300 cursor-default"
                  title="Bu alan Açık Adres (B4:C4) alanına yapıştırılan adresten otomatik olarak doldurulur."
                >
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-100/90 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-a4"
                      className="text-[10px] font-extrabold text-slate-600 uppercase tracking-wider flex items-center gap-1 select-none"
                    >
                      Mahalle / Köy{" "}
                      <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100/80 px-1 py-0.2 rounded">
                        OTOMATİK
                      </span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">A4</span>
                  </div>
                  <input
                    id="excel-cell-a4"
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={coalForm.neighborhood}
                    placeholder="ADRESTEN OTOMATİK GELİR"
                    className="w-full px-2.5 py-2 bg-transparent text-sm font-extrabold text-emerald-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none uppercase cursor-default select-none"
                  />
                </div>

                {/* B4:C4: Açık Adres */}
                <div className="lg:col-span-2 bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors border-b sm:border-b-0 sm:border-r border-slate-300">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-b4"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Açık Adres (Mahalle/Köy, Cadde, Sokak, Kapı No){" "}
                      <span className="text-red-600">*</span>
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">B4:C4</span>
                  </div>
                  <input
                    id="excel-cell-b4"
                    data-excel-nav="true"
                    type="text"
                    value={coalForm.address}
                    onFocus={() => setActiveExcelCell("B4")}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (!raw.trim()) {
                        const next = {
                          ...coalForm,
                          neighborhood: "",
                          address: "",
                        };
                        setCoalForm(next);
                        setIsEditorDirty(true);
                        syncCoalFieldsToEditor(next, editorDateStr);
                        return;
                      }
                      const parsed = extractNeighborhoodAndAddress(raw);
                      if (parsed.neighborhood && parsed.remainingAddress.length > 0) {
                        const next = {
                          ...coalForm,
                          neighborhood: parsed.neighborhood,
                          address: parsed.remainingAddress,
                        };
                        setCoalForm(next);
                        setIsEditorDirty(true);
                        scheduleCaretRestore(
                          e.target,
                          parsed.remainingAddress.length,
                          parsed.remainingAddress.length
                        );
                        syncCoalFieldsToEditor(next, editorDateStr);
                        return;
                      }
                      const val = applyUppercaseKeepCaret(e.target);
                      const next = {
                        ...coalForm,
                        neighborhood: parsed.neighborhood || coalForm.neighborhood,
                        address: val,
                      };
                      setCoalForm(next);
                      setIsEditorDirty(true);
                      syncCoalFieldsToEditor(next, editorDateStr);
                    }}
                    placeholder="ÖRN: ÇAVUŞBEY MAH. CAMBAZLAR SK. NO: 19 EDİRNE MERKEZ/EDİRNE (Zorunlu)"
                    className="w-full px-2.5 py-2 bg-transparent text-sm font-semibold text-slate-900 placeholder:text-slate-300 placeholder:font-normal focus:outline-none uppercase"
                  />
                </div>

                {/* D4: Dilekçe Konusu */}
                <div className="bg-white focus-within:bg-emerald-50/45 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors">
                  <div className="px-2.5 pt-1.5 pb-0.5 flex items-center justify-between gap-1 bg-slate-50/80 border-b border-slate-200/70">
                    <label
                      htmlFor="excel-cell-d4"
                      className="text-[10px] font-extrabold text-slate-700 uppercase tracking-wider cursor-pointer"
                    >
                      Dilekçe Konusu / Kısa Not
                    </label>
                    <span className="font-mono text-[10px] font-bold text-slate-400">D4</span>
                  </div>
                  <input
                    id="excel-cell-d4"
                    data-excel-nav="true"
                    type="text"
                    value={subject}
                    onFocus={() => setActiveExcelCell("D4")}
                    onChange={(e) => {
                      const val = applyUppercaseKeepCaret(e.target);
                      setSubject(val);
                      setIsEditorDirty(true);
                      syncLiveFieldsToEditor(citizenName, tcNo, val, editorDateStr);
                    }}
                    placeholder="KÖMÜR YARDIMI"
                    className="w-full px-2.5 py-2 bg-transparent text-sm font-bold text-slate-900 placeholder:text-slate-300 placeholder:font-normal focus:outline-none uppercase"
                  />
                </div>
              </div>

              {/* SATIR 5: A5:D5 Hane Bilgileri (Çok Satırlı Geniş Hücre) */}
              <div className="grid grid-cols-1 lg:grid-cols-[36px_minmax(0,1fr)]">
                <div
                  aria-hidden="true"
                  className="hidden lg:flex items-center justify-center bg-[#f1f5f9] border-r border-slate-300 font-mono text-xs font-bold text-slate-500 select-none"
                >
                  5
                </div>

                <div className="bg-white focus-within:bg-emerald-50/35 focus-within:ring-2 focus-within:ring-inset focus-within:ring-[#107c41] transition-colors">
                  <div className="px-2.5 pt-1.5 pb-1 flex flex-wrap items-center justify-between gap-1 bg-amber-50/70 border-b border-slate-200/80">
                    <label
                      htmlFor="excel-cell-a5"
                      className="text-[10px] font-black text-amber-950 uppercase tracking-wider cursor-pointer"
                    >
                      Hane Bilgileri (Hane Açıklaması, Sağlık, Engel, Eğitim ve Özel Durum Notları)
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-medium text-slate-500">
                        Dilekçedeki <strong>HANE BİLGİLERİ</strong> bölümüne otomatik yansır
                      </span>
                      <span className="font-mono text-[10px] font-bold text-slate-400">A5:D5</span>
                    </div>
                  </div>
                  <textarea
                    id="excel-cell-a5"
                    data-excel-nav="true"
                    rows={3}
                    value={coalForm.householdNotes}
                    onFocus={() => setActiveExcelCell("A5")}
                    onChange={(e) => {
                      const val = applyUppercaseKeepCaret(e.target);
                      const next = { ...coalForm, householdNotes: val };
                      setCoalForm(next);
                      setIsEditorDirty(true);
                      syncCoalFieldsToEditor(next, editorDateStr);
                    }}
                    placeholder="HANENİN ÖZEL DURUMU, KRONİK HASTALIK, ENGEL, ÖĞRENCİ DURUMU VEYA EK AÇIKLAMALARI BURAYA YAZINIZ..."
                    className="w-full px-2.5 py-2 bg-transparent text-xs sm:text-sm font-medium text-slate-900 placeholder:text-slate-300 placeholder:font-normal focus:outline-none uppercase leading-relaxed"
                  />
                </div>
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
            display: table !important;
            width: fit-content !important;
            margin-top: 6pt !important;
            margin-bottom: 8pt !important;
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
              <div className="flex justify-center mb-1.5">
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
                onInput={handleEditorDomInput}
                className={`w-full min-h-[195mm] print:min-h-0 text-slate-900 text-[13px] leading-[1.32] focus:outline-none [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_p]:m-0 [&_p]:leading-[1.32] [&_table]:w-full [&_table]:!mt-[4pt] [&_table]:border-collapse [&_tr]:!h-auto [&_td]:!py-1 [&_td]:!px-2.5 [&_td]:!align-middle [&_td_p]:!m-0 [&_td_p]:!leading-[1.3] [&_th]:!py-1 [&_th]:!px-2.5 [&_th]:!align-middle [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_[data-live-field]]:!font-normal [&_[data-live-field]]:uppercase [&_[data-value-cell='true']]:!font-normal [&_[data-value-cell='true']]:uppercase [&_[data-value-cell='true']_strong]:!font-normal [&_[data-value-cell='true']_b]:!font-normal ${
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
    <div key="petition-main-view" className="space-y-3.5">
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

      {/* ================================================================= */}
      {/* KOMPAKT RESMİ ÜST BAŞLIK, SEKME ÇUBUĞU VE SEKMESİNE ÖZEL BUTON     */}
      {/* ================================================================= */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0b192c] via-[#12284c] to-[#1e3a8a] text-white shadow-md border border-slate-800/70 px-4 py-3 sm:px-5 sm:py-3.5 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Sol: Resmi Kurum Başlığı */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              {activeTab === "komur" ? (
                <Flame className="w-5 h-5 text-amber-300" />
              ) : activeTab === "matbu" ? (
                <FileCheck2 className="w-5 h-5 text-emerald-300" />
              ) : activeTab === "istatistik" ? (
                <BarChart3 className="w-5 h-5 text-sky-300" />
              ) : (
                <FileText className="w-5 h-5 text-indigo-200" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
                  Dilekçe Yönetim Merkezi
                </h1>
                <span className="text-[11px] text-blue-200/90 hidden sm:inline">
                  · Tek Sayfa A4 & Word (.docx) Resmi Otomasyon
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-blue-100/75 truncate">
                {activeTab === "komur"
                  ? "Kömür yardımı matbu dilekçeleri, kişi başı muhtaçlık ve borç önceliği sıralaması"
                  : activeTab === "matbu"
                    ? "Standart matbu dilekçe hazırlama, arşivleme ve tek sayfa A4 çıktı yönetimi"
                    : activeTab === "istatistik"
                      ? "Kurumsal dilekçe dağılımı, muhtaçlık sınırı analizi ve personel işlem istatistikleri"
                      : "Detaylı vatandaş başvuru dilekçeleri hazırlama, düzenleme ve arşiv yönetimi"}
              </p>
            </div>
          </div>

          {/* Sağ: Aktif Sekmeye Özel Dikkat Çekici Ana Dilekçe Butonu + Şablon Yönetimi */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setIsTemplateModalOpen(true)}
                className="h-9.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                title="Word (.docx) Dilekçe Şablonlarını Yönet"
              >
                <UploadCloud className="w-3.5 h-3.5 text-blue-200 shrink-0" />
                <span>Şablonlar</span>
              </button>
            )}

            {activeTab === "detayli" && (
              <button
                type="button"
                onClick={() => handleStartFromTemplate("detayli")}
                className="h-10 px-4 sm:px-5 rounded-xl bg-gradient-to-r from-indigo-500 via-blue-600 to-indigo-600 hover:from-indigo-400 hover:via-blue-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 whitespace-nowrap shadow-lg shadow-indigo-950/50 ring-2 ring-indigo-300/70 transition-all hover:scale-[1.01] active:scale-95"
              >
                <FilePlus2 className="w-4 h-4 shrink-0" />
                <span>+ Detaylı Dilekçe Al</span>
              </button>
            )}

            {activeTab === "matbu" && (
              <button
                type="button"
                onClick={() => handleStartFromTemplate("matbu")}
                className="h-10 px-4 sm:px-5 rounded-xl bg-gradient-to-r from-emerald-500 via-teal-600 to-emerald-600 hover:from-emerald-400 hover:via-teal-500 hover:to-emerald-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 whitespace-nowrap shadow-lg shadow-emerald-950/50 ring-2 ring-emerald-300/70 transition-all hover:scale-[1.01] active:scale-95"
              >
                <FileCheck2 className="w-4 h-4 shrink-0" />
                <span>+ Matbu Dilekçe Al</span>
              </button>
            )}

            {activeTab === "komur" && (
              <button
                type="button"
                onClick={() => handleStartFromTemplate("komur")}
                className="h-10 px-4 sm:px-5 rounded-xl bg-gradient-to-r from-amber-500 via-orange-600 to-amber-700 hover:from-amber-400 hover:via-orange-500 hover:to-amber-600 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 whitespace-nowrap shadow-lg shadow-amber-950/50 ring-2 ring-amber-300/80 transition-all hover:scale-[1.01] active:scale-95"
              >
                <Flame className="w-4 h-4 text-amber-200 shrink-0" />
                <span>+ Kömür Matbu Dilekçe Al</span>
              </button>
            )}

            {activeTab === "istatistik" && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleStartFromTemplate("detayli")}
                  className="h-9 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Detaylı Dilekçe</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStartFromTemplate("matbu")}
                  className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Matbu Dilekçe</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleStartFromTemplate("komur")}
                  className="h-9 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-xs transition-colors"
                >
                  <Flame className="w-3.5 h-3.5" />
                  <span>Kömür Dilekçesi</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Alt Satır: 4 Resmi Sekme (Her Dilekçe Kendi Sekmesinde, Kömür ve İstatistik Ayrı) */}
        <div className="mt-3 pt-2.5 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => handleSelectTab("detayli")}
            className={`h-9.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between gap-2 transition-all whitespace-nowrap ${
              activeTab === "detayli"
                ? "bg-white text-indigo-950 shadow-sm ring-2 ring-indigo-400"
                : "bg-white/10 text-blue-100 hover:bg-white/15"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <FilePlus2
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "detayli" ? "text-indigo-600" : "text-indigo-300"
                }`}
              />
              <span className="truncate">Detaylı Dilekçeler</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeTab === "detayli"
                  ? "bg-indigo-100 text-indigo-800"
                  : "bg-black/25 text-white"
              }`}
              title={
                selectedStaffObj
                  ? `Seçili Personel: ${selectedStaffObj.detayli} Detaylı Dilekçe (Kurum Toplamı: ${stats.detayliCount})`
                  : `Toplam Detaylı Dilekçe: ${stats.detayliCount}`
              }
            >
              {selectedStaffObj
                ? `${selectedStaffObj.detayli} / ${stats.detayliCount}`
                : stats.detayliCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab("matbu")}
            className={`h-9.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between gap-2 transition-all whitespace-nowrap ${
              activeTab === "matbu"
                ? "bg-white text-emerald-950 shadow-sm ring-2 ring-emerald-400"
                : "bg-white/10 text-blue-100 hover:bg-white/15"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <FileCheck2
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "matbu" ? "text-emerald-600" : "text-emerald-300"
                }`}
              />
              <span className="truncate">Matbu Dilekçeler</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeTab === "matbu"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-black/25 text-white"
              }`}
              title={
                selectedStaffObj
                  ? `Seçili Personel: ${selectedStaffObj.matbu} Matbu Dilekçe (Kurum Toplamı: ${stats.matbuCount})`
                  : `Toplam Matbu Dilekçe: ${stats.matbuCount}`
              }
            >
              {selectedStaffObj
                ? `${selectedStaffObj.matbu} / ${stats.matbuCount}`
                : stats.matbuCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab("komur")}
            className={`h-9.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between gap-2 transition-all whitespace-nowrap ${
              activeTab === "komur"
                ? "bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-sm ring-2 ring-amber-300"
                : "bg-amber-500/20 text-amber-100 hover:bg-amber-500/30 border border-amber-400/30"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Flame
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "komur" ? "text-white" : "text-amber-300"
                }`}
              />
              <span className="truncate">Kömür Yardımı Dilekçeleri</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeTab === "komur" ? "bg-black/25 text-white" : "bg-black/25 text-amber-200"
              }`}
              title={
                selectedStaffObj
                  ? `Seçili Personel: ${selectedStaffObj.komur} Kömür Dilekçesi (Kurum Toplamı: ${stats.komurCount})`
                  : `Toplam Kömür Yardımı Dilekçesi: ${stats.komurCount}`
              }
            >
              {selectedStaffObj
                ? `${selectedStaffObj.komur} / ${stats.komurCount}`
                : stats.komurCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab("istatistik")}
            className={`h-9.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between gap-2 transition-all whitespace-nowrap ${
              activeTab === "istatistik"
                ? "bg-white text-slate-900 shadow-sm ring-2 ring-sky-400"
                : "bg-white/10 text-blue-100 hover:bg-white/15"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <BarChart3
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "istatistik" ? "text-blue-600" : "text-sky-300"
                }`}
              />
              <span className="truncate">Dilekçe İstatistikleri</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeTab === "istatistik"
                  ? "bg-blue-100 text-blue-800"
                  : "bg-black/25 text-white"
              }`}
            >
              {stats.totalCount}
            </span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SEKME 4: DİLEKÇE İSTATİSTİKLERİ VE MUHTAÇLIK ANALİZ MERKEZİ       */}
      {/* ================================================================= */}
      {activeTab === "istatistik" ? (
        <div className="space-y-4 print:hidden">
          {/* 4 Ana İstatistik Kartı */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="gov-card p-4 rounded-2xl border border-slate-200/80 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Toplam Alınan Dilekçe
                </p>
                <div className="text-2xl font-black text-slate-900 tabular-nums mt-0.5">
                  {stats.totalCount}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tüm şablon ve kategoriler toplamı
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleSelectTab("detayli")}
              className="gov-card p-4 rounded-2xl border border-indigo-200/80 hover:border-indigo-400 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">
                  Detaylı Dilekçeler
                </p>
                <div className="text-2xl font-black text-indigo-900 tabular-nums mt-0.5">
                  {stats.detayliCount}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Toplamın %
                  {stats.totalCount > 0
                    ? Math.round((stats.detayliCount / stats.totalCount) * 100)
                    : 0}
                  ’i · Listeyi Aç →
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
                <FilePlus2 className="w-5 h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectTab("matbu")}
              className="gov-card p-4 rounded-2xl border border-emerald-200/80 hover:border-emerald-400 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                  Matbu Dilekçeler
                </p>
                <div className="text-2xl font-black text-emerald-900 tabular-nums mt-0.5">
                  {stats.matbuCount}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Toplamın %
                  {stats.totalCount > 0
                    ? Math.round((stats.matbuCount / stats.totalCount) * 100)
                    : 0}
                  ’i · Listeyi Aç →
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                <FileCheck2 className="w-5 h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectTab("komur")}
              className="gov-card p-4 rounded-2xl border border-amber-300/90 hover:border-amber-500 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">
                  Kömür Yardımı Dilekçeleri
                </p>
                <div className="text-2xl font-black text-amber-900 tabular-nums mt-0.5">
                  {stats.komurCount}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Toplamın %
                  {stats.totalCount > 0
                    ? Math.round((stats.komurCount / stats.totalCount) * 100)
                    : 0}
                  ’i · Özel Tabloyu Aç →
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
                <Flame className="w-5 h-5" />
              </div>
            </button>
          </div>

          {/* Kömür Yardımı & Muhtaçlık Analiz Raporlama Özeti */}
          <div className="gov-card rounded-2xl border border-amber-200/90 overflow-hidden">
            <div className="px-4 py-3 bg-gradient-to-r from-amber-50 via-orange-50/60 to-white border-b border-amber-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="p-2 rounded-xl bg-amber-600 text-white shrink-0">
                  <Flame className="w-4 h-4" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                      Kömür Yardımı Muhtaçlık Analizi & Resmi Raporlama
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-md text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-300 tabular-nums">
                      Güncel Kişi Başı Muhtaçlık Sınırı: {formatCurrencyTR(povertyThreshold)} ₺
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    Kişi başı gelir eşit ve muhtaçlık sınırı üzerinde çıkan başvurularda borcu yüksek olan hane otomatik olarak muhtaçlık sınırına daha yakın sıralanır.
                  </p>
                </div>
              </div>

              {isOnlySuperAdmin && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={exportingReport !== null}
                    onClick={handleExportCoalExcel}
                    className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors disabled:opacity-50"
                    title="Yalnızca henüz raporlanmamış kömür dilekçeleri için Resmi Excel Raporu oluştur"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>
                      {exportingReport === "excel"
                        ? "Hazırlanıyor..."
                        : `Resmi Excel Raporu (${stats.coalStats.unreportedCount ?? 0})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={exportingReport !== null}
                    onClick={handleExportCoalPdf}
                    className="h-9 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors disabled:opacity-50"
                    title="Yalnızca henüz raporlanmamış kömür dilekçeleri için Resmi PDF Raporu oluştur"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {exportingReport === "pdf"
                        ? "Hazırlanıyor..."
                        : `Resmi PDF Raporu (${stats.coalStats.unreportedCount ?? 0})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenCoalBatchesModal}
                    className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors"
                    title="Alınan kömür rapor listelerini görüntüle, tekrar indir veya iptal et"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Alınan Raporlar</span>
                    <span className="px-1.5 py-0.2 rounded bg-amber-500 text-slate-950 text-[11px] font-black tabular-nums">
                      {stats.coalStats.activeBatchCount ?? 0}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenGeoReportModal}
                    className="h-9 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors"
                    title="Mahalle ve sokak bazlı filtreli resmi istatistik raporu al"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>Mahalle &amp; Sokak Raporu</span>
                  </button>
                </div>
              )}
            </div>

            <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <button
                type="button"
                onClick={() => {
                  setCoalFilter("eligible");
                  handleSelectTab("komur");
                }}
                className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 hover:bg-emerald-50 text-left transition-colors"
              >
                <div className="text-[11px] font-bold text-emerald-800 uppercase">
                  Sınır Altında (Uygun)
                </div>
                <div className="text-xl font-black text-emerald-900 tabular-nums mt-0.5">
                  {stats.coalStats.eligibleCount}
                </div>
                <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                  ≤ {formatCurrencyTR(povertyThreshold)} ₺ / Kişi
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCoalFilter("over");
                  handleSelectTab("komur");
                }}
                className="p-3 rounded-xl border border-red-200 bg-red-50/50 hover:bg-red-50 text-left transition-colors"
              >
                <div className="text-[11px] font-bold text-red-800 uppercase">
                  Sınır Üstünde
                </div>
                <div className="text-xl font-black text-red-900 tabular-nums mt-0.5">
                  {stats.coalStats.overLimitCount}
                </div>
                <div className="text-[11px] text-red-700 font-semibold mt-0.5">
                  &gt; {formatCurrencyTR(povertyThreshold)} ₺ / Kişi
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCoalFilter("renter");
                  handleSelectTab("komur");
                }}
                className="p-3 rounded-xl border border-amber-200 bg-amber-50/40 hover:bg-amber-50 text-left transition-colors"
              >
                <div className="text-[11px] font-bold text-amber-900 uppercase">
                  Kiracı Başvuruları
                </div>
                <div className="text-xl font-black text-amber-950 tabular-nums mt-0.5">
                  {stats.coalStats.renterCount}
                </div>
                <div className="text-[11px] text-amber-800 font-semibold mt-0.5">
                  Kira Ödeyen Hane
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCoalFilter("debtor");
                  handleSelectTab("komur");
                }}
                className="p-3 rounded-xl border border-purple-200 bg-purple-50/40 hover:bg-purple-50 text-left transition-colors"
              >
                <div className="text-[11px] font-bold text-purple-900 uppercase">
                  Borçlu Başvuruları
                </div>
                <div className="text-xl font-black text-purple-950 tabular-nums mt-0.5">
                  {stats.coalStats.debtorCount}
                </div>
                <div className="text-[11px] text-purple-800 font-semibold tabular-nums mt-0.5">
                  Top: {formatCurrencyTR(stats.coalStats.totalDebtSum)} ₺
                </div>
              </button>

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="text-[11px] font-bold text-slate-600 uppercase">
                  Ort. Kişi Başı Gelir
                </div>
                <div className="text-xl font-black text-slate-900 tabular-nums mt-0.5">
                  {formatCurrencyTR(stats.coalStats.avgPerCapitaIncome)} ₺
                </div>
                <div className="text-[11px] text-slate-500 font-semibold mt-0.5">
                  Kömür Başvuruları Ort.
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70">
                <div className="text-[11px] font-bold text-slate-600 uppercase">
                  İncelenen Hane Nüfusu
                </div>
                <div className="text-xl font-black text-slate-900 tabular-nums mt-0.5">
                  {stats.coalStats.totalHouseholdMembers} Kişi
                </div>
                <div className="text-[11px] text-slate-500 font-semibold mt-0.5">
                  {stats.komurCount} Hane Toplamı
                </div>
              </div>
            </div>
          </div>

          {/* Personel Bazlı Dilekçe İşlem Dağılımı Tablosu */}
          <div className="gov-card rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-800">
                Personel Bazlı Alınan Dilekçe Dağılımı
              </h3>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                Toplam {stats.staffBreakdown.length} Personel
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-2.5 px-4">Sıra</th>
                    <th className="py-2.5 px-4">Personel Adı Soyadı</th>
                    <th className="py-2.5 px-4 text-right">Detaylı Dilekçe</th>
                    <th className="py-2.5 px-4 text-right">Matbu Dilekçe</th>
                    <th className="py-2.5 px-4 text-right">Kömür Yardımı</th>
                    <th className="py-2.5 px-4 text-right">Toplam Dilekçe</th>
                    <th className="py-2.5 px-4 text-right">Oran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {stats.staffBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Henüz kayıtlı dilekçe istatistiği bulunmuyor.
                      </td>
                    </tr>
                  ) : (
                    stats.staffBreakdown.map((st, idx) => {
                      const ratio =
                        stats.totalCount > 0 ? Math.round((st.total / stats.totalCount) * 100) : 0;
                      return (
                        <tr
                          key={`${st.name}-${idx}`}
                          className={idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"}
                        >
                          <td className="py-2.5 px-4 font-mono text-xs font-bold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-4 font-bold text-slate-900">
                            {formatStaffDisplayName(st.name, undefined, st.email, "-")}
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold text-indigo-700 tabular-nums">
                            {st.detayli}
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold text-emerald-700 tabular-nums">
                            {st.matbu}
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold text-amber-800 tabular-nums">
                            {st.komur}
                          </td>
                          <td className="py-2.5 px-4 text-right font-black text-slate-900 tabular-nums">
                            {st.total}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs font-bold text-slate-600 tabular-nums">
                            %{ratio}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* ================================================================= */
        /* SEKMELER 1-2-3: KOMPAKT TEK KART İÇİ ARAMA, FİLTRE VE ZEBRA TABLO  */
        /* ================================================================= */
        <div className="gov-card rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden print:hidden">
          {/* Üst Kompakt Arama, Personel Filtresi & Sıralama Barı */}
          <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 bg-slate-50/90 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            {/* Sol: Aktif Sekme Başlığı + Seçili Personel Sayacı + Kompakt Arama Kutusu */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <h2
                  id="petitions-list-heading"
                  className="text-xs sm:text-sm font-extrabold text-slate-900 whitespace-nowrap flex items-center gap-1.5"
                >
                  {activeTab === "komur" ? (
                    <>
                      <Flame className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Kömür Yardımı Dilekçeleri</span>
                    </>
                  ) : activeTab === "matbu" ? (
                    <>
                      <FileCheck2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Matbu Dilekçeler</span>
                    </>
                  ) : (
                    <>
                      <FilePlus2 className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>Detaylı Dilekçeler</span>
                    </>
                  )}
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-800 text-xs font-black tabular-nums">
                  {totalRecords}
                </span>

                {selectedStaffObj && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs font-extrabold whitespace-nowrap">
                    <UserIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span>
                      {formatStaffDisplayName(
                        selectedStaffObj.name,
                        selectedStaffObj.role,
                        selectedStaffObj.email,
                        "Personel"
                      )}
                    </span>
                    <span className="px-1.5 py-0.2 rounded bg-blue-600 text-white text-[11px] font-black tabular-nums">
                      {getStaffActiveTabCount(selectedStaffObj)} {activeTabTypeShortLabel} Dilekçe
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setStaffFilter("all");
                        setPage(1);
                      }}
                      title="Personel filtresini kaldır ve tüm personelleri göster"
                      className="ml-0.5 p-0.5 rounded hover:bg-blue-200/70 text-blue-700 hover:text-red-700 transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>

              {/* Kompakt Ara-Bul Input */}
              <div className="relative flex-1 max-w-xl">
                <Search
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 pointer-events-none"
                />
                <input
                  id="petitions-search-input"
                  name="petitionSearch"
                  type="search"
                  enterKeyHint="search"
                  placeholder={
                    activeTab === "komur"
                      ? "Ad soyad, T.C. No, mahalle, telefon veya hane bilgileri ile ara..."
                      : "Dilekçe sahibinin adı soyadı, 11 haneli T.C. No veya konusu ile ara..."
                  }
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-9 pl-9 pr-16 rounded-xl bg-white border border-slate-300 hover:border-blue-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none transition-all"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm("")}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-slate-100 hover:bg-red-100 text-slate-600 hover:text-red-700 text-[11px] font-bold inline-flex items-center gap-0.5 transition-colors"
                  >
                    <X className="w-3 h-3" />
                    <span>Temizle</span>
                  </button>
                )}
              </div>
            </div>

            {/* Sağ: Personele Göre Filtreleme & Sıralama & Sayfa Başına Kayıt Seçici (50, 100, 250, 500) */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Personele Göre Filtreleme (Aktif Sekmedeki Dilekçe Sayısı İle) */}
              <div className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400 hidden sm:inline shrink-0" />
                <select
                  id="petitions-staff-filter-select"
                  value={staffFilter}
                  onChange={(e) => {
                    setStaffFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Personele göre dilekçe filtrele"
                  title="Personele Göre Filtrele (Aktif sekmedeki dilekçe sayısı parantez içinde gösterilir)"
                  className={`h-9 px-2.5 rounded-xl border text-xs font-bold focus:outline-none transition-colors ${
                    staffFilter !== "all"
                      ? "border-blue-500 bg-blue-50/90 text-blue-950 ring-2 ring-blue-500/15"
                      : "border-slate-300 bg-white hover:border-blue-400 text-slate-700 focus:border-blue-600"
                  }`}
                >
                  <option value="all">
                    Tüm Personeller ({activeTabTotalCount} {activeTabTypeShortLabel})
                  </option>
                  {sortedStaffForActiveTab.map((st) => {
                    const displayName = formatStaffDisplayName(
                      st.name,
                      st.role,
                      st.email,
                      "Personel"
                    );
                    const tabCount = getStaffActiveTabCount(st);
                    return (
                      <option key={st.userId || st.email || st.name} value={st.userId}>
                        {displayName} ({tabCount} {activeTabTypeShortLabel})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 hidden sm:inline" />
                <select
                  id="petitions-sort-select"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as PetitionSortBy);
                    setPage(1);
                  }}
                  aria-label="Dilekçe sıralama ölçütü"
                  className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-400 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600"
                >
                  {activeTab === "komur" ? (
                    <>
                      <option value="per_capita_asc">
                        Muhtaçlık Sıralaması (Sınıra En Yakın & Borç Öncelikli)
                      </option>
                      <option value="per_capita_desc">
                        Kişi Başı Gelir (En Yüksek → En Düşük)
                      </option>
                      <option value="debt_desc">Borç Durumu (Yüksek Borçlu Önce)</option>
                      <option value="rent_desc">Kira Durumu (Kiracılar & Yüksek Kira Önce)</option>
                      <option value="income_asc">Toplam Hane Geliri (Düşük → Yüksek)</option>
                      <option value="income_desc">Toplam Hane Geliri (Yüksek → Düşük)</option>
                      <option value="household_desc">Hane Kişi Sayısı (Çoktan Aza)</option>
                      <option value="date_desc">Tarihe Göre (En Yeni Önce)</option>
                      <option value="date_asc">Tarihe Göre (En Eski Önce)</option>
                      <option value="name_asc">Ad Soyad (A → Z)</option>
                    </>
                  ) : (
                    <>
                      <option value="date_desc">Tarihe Göre (En Yeni Önce)</option>
                      <option value="date_asc">Tarihe Göre (En Eski Önce)</option>
                      <option value="name_asc">Ad Soyad (A → Z)</option>
                      <option value="name_desc">Ad Soyad (Z → A)</option>
                    </>
                  )}
                </select>
              </div>

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                title="Sayfa başına gösterilecek kayıt sayısı"
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-400 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600 tabular-nums"
              >
                <option value={50}>50 Kayıt</option>
                <option value={100}>100 Kayıt</option>
                <option value={250}>250 Kayıt</option>
                <option value={500}>500 Kayıt</option>
              </select>
            </div>
          </div>

          {/* KÖMÜR YARDIMI SEKMESİ AKTİFKEN: AKTİF / ARŞİV ALT SEKMELERİ VE YIL FİLTRESİ */}
          {activeTab === "komur" && (
            <div className="px-3.5 py-2.5 sm:px-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 border-b border-slate-700 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCoalSubTab("active");
                    setPage(1);
                  }}
                  className={`h-8.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    coalSubTab === "active"
                      ? "bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-sm ring-2 ring-amber-300"
                      : "bg-white/10 text-slate-200 hover:bg-white/15"
                  }`}
                >
                  <Flame className="w-3.5 h-3.5 shrink-0" />
                  <span>Aktif Kömür Dilekçeleri</span>
                  <span className="px-1.5 py-0.2 rounded bg-black/25 text-white text-[11px] font-black tabular-nums">
                    {stats.komurCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCoalSubTab("archive");
                    if (coalFilter === "reported" || coalFilter === "unreported") {
                      setCoalFilter("all");
                    }
                    setPage(1);
                  }}
                  className={`h-8.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-all whitespace-nowrap ${
                    coalSubTab === "archive"
                      ? "bg-gradient-to-r from-indigo-500 to-blue-600 text-white shadow-sm ring-2 ring-indigo-300"
                      : "bg-white/10 text-slate-200 hover:bg-white/15"
                  }`}
                >
                  <Archive className="w-3.5 h-3.5 shrink-0" />
                  <span>Kömür Arşivi</span>
                  <span className="px-1.5 py-0.2 rounded bg-black/25 text-white text-[11px] font-black tabular-nums">
                    {stats.archivedKomurCount}
                  </span>
                </button>
              </div>

              {coalSubTab === "archive" ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-indigo-200 mr-1">
                    <FolderOpen className="w-3.5 h-3.5 text-indigo-300" />
                    <span>Yıllara Göre:</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedArchiveYear("all");
                      setPage(1);
                    }}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-extrabold transition-colors tabular-nums ${
                      selectedArchiveYear === "all"
                        ? "bg-white text-slate-900 shadow-xs"
                        : "bg-white/10 text-slate-200 hover:bg-white/20"
                    }`}
                  >
                    Tüm Yıllar ({stats.archivedKomurCount})
                  </button>
                  {stats.archiveYears.map((yr) => (
                    <button
                      key={yr.year}
                      type="button"
                      onClick={() => {
                        setSelectedArchiveYear(String(yr.year));
                        setPage(1);
                      }}
                      className={`h-7 px-2.5 rounded-lg text-[11px] font-extrabold transition-colors tabular-nums ${
                        selectedArchiveYear === String(yr.year)
                          ? "bg-indigo-500 text-white shadow-xs ring-1 ring-indigo-200"
                          : "bg-white/10 text-slate-200 hover:bg-white/20"
                      }`}
                    >
                      {yr.year} ({yr.count})
                    </button>
                  ))}
                  {stats.archiveYears.length === 0 && (
                    <span className="text-[11px] text-slate-400 italic">
                      Henüz arşivlenmiş yıl bulunmuyor
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={downloadingRar || stats.komurCount === 0}
                    onClick={() =>
                      handleDownloadCoalRar({ scope: "active", ignoreFilters: true })
                    }
                    className="h-8 px-3 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-50"
                    title="Tüm aktif kömür dilekçelerini Word (.docx) + özet Excel ile tek tıkla .RAR olarak indir"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {downloadingRar
                        ? rarProgress && rarProgress.total > 0
                          ? `RAR Hazırlanıyor (${rarProgress.done}/${rarProgress.total})`
                          : "RAR Hazırlanıyor..."
                        : `Tümünü RAR İndir (${stats.komurCount})`}
                    </span>
                  </button>

                  {isAdminOrManager && (
                    <button
                      type="button"
                      disabled={archivingCoal || stats.komurCount === 0}
                      onClick={() => {
                        setArchiveYearInput(String(new Date().getFullYear()));
                        setIsArchiveModalOpen(true);
                      }}
                      className="h-8 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-50"
                      title="Alınan tüm aktif kömür dilekçelerini seçili yıl arşivine taşı"
                    >
                      <Archive className="w-3.5 h-3.5 shrink-0" />
                      <span>Tümünü Arşivle</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* KÖMÜR YARDIMI SEKMESİ AKTİFKEN: TEK SATIR KOMPAKT MUHTAÇLIK FİLTRESİ VE RESMİ RAPOR ÇUBUĞU */}
          {activeTab === "komur" && (
            <div
              className={`px-3.5 py-2 sm:px-4 border-b flex flex-col xl:flex-row xl:items-center justify-between gap-2 ${
                coalSubTab === "archive"
                  ? "bg-indigo-50/75 border-indigo-200/80"
                  : "bg-amber-50/75 border-amber-200/80"
              }`}
            >
              {/* Sol: Hızlı Filtre Butonları */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCoalFilter("all");
                    setSortBy("per_capita_asc");
                    setPage(1);
                  }}
                  className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    coalFilter === "all"
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <span>Tümü</span>
                  <span className="tabular-nums opacity-80">
                    (
                    {coalSubTab === "archive"
                      ? stats.coalStats.filteredKomurCount ?? stats.archivedKomurCount
                      : stats.coalStats.filteredKomurCount ?? stats.komurCount}
                    )
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCoalFilter(coalFilter === "eligible" ? "all" : "eligible");
                    setSortBy("per_capita_asc");
                    setPage(1);
                  }}
                  className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    coalFilter === "eligible"
                      ? "bg-emerald-600 text-white shadow-2xs"
                      : "bg-white text-emerald-800 border border-emerald-300 hover:bg-emerald-50"
                  }`}
                >
                  <span>Sınır Altında / Uygun</span>
                  <span className="tabular-nums">({stats.coalStats.eligibleCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCoalFilter(coalFilter === "over" ? "all" : "over");
                    setSortBy("per_capita_asc");
                    setPage(1);
                  }}
                  className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    coalFilter === "over"
                      ? "bg-red-600 text-white shadow-2xs"
                      : "bg-white text-red-800 border border-red-300 hover:bg-red-50"
                  }`}
                >
                  <span>Sınır Üstünde (Borç Öncelikli)</span>
                  <span className="tabular-nums">({stats.coalStats.overLimitCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCoalFilter(coalFilter === "renter" ? "all" : "renter");
                    setSortBy("rent_desc");
                    setPage(1);
                  }}
                  className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    coalFilter === "renter"
                      ? "bg-amber-700 text-white shadow-2xs"
                      : "bg-white text-amber-900 border border-amber-300 hover:bg-amber-50"
                  }`}
                >
                  <Home className="w-3 h-3 shrink-0" />
                  <span>Kiracılar</span>
                  <span className="tabular-nums">({stats.coalStats.renterCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCoalFilter(coalFilter === "debtor" ? "all" : "debtor");
                    setSortBy("debt_desc");
                    setPage(1);
                  }}
                  className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    coalFilter === "debtor"
                      ? "bg-purple-700 text-white shadow-2xs"
                      : "bg-white text-purple-900 border border-purple-300 hover:bg-purple-50"
                  }`}
                >
                  <CreditCard className="w-3 h-3 shrink-0" />
                  <span>Borçlular</span>
                  <span className="tabular-nums">({stats.coalStats.debtorCount})</span>
                </button>

                {coalSubTab === "active" && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setCoalFilter(coalFilter === "unreported" ? "all" : "unreported");
                        setSortBy("per_capita_asc");
                        setPage(1);
                      }}
                      className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        coalFilter === "unreported"
                          ? "bg-amber-600 text-white shadow-2xs"
                          : "bg-white text-amber-900 border border-amber-300 hover:bg-amber-50"
                      }`}
                      title="Henüz hiçbir resmi kömür raporunda adı geçmemiş kayıtlar"
                    >
                      <Clock className="w-3 h-3 shrink-0" />
                      <span>Raporlanmamış</span>
                      <span className="tabular-nums">({stats.coalStats.unreportedCount ?? 0})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setCoalFilter(coalFilter === "reported" ? "all" : "reported");
                        setSortBy("per_capita_asc");
                        setPage(1);
                      }}
                      className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        coalFilter === "reported"
                          ? "bg-teal-700 text-white shadow-2xs"
                          : "bg-white text-teal-900 border border-teal-300 hover:bg-teal-50"
                      }`}
                      title="Daha önce alınan aktif bir raporda yer almış kayıtlar"
                    >
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span>Raporlanan</span>
                      <span className="tabular-nums">({stats.coalStats.reportedCount ?? 0})</span>
                    </button>
                  </>
                )}
              </div>

              {/* Sağ: Arşivde RAR İndir / Aktif modda Muhtaçlık Sınırı & Raporlama */}
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {coalSubTab === "archive" ? (
                  <>
                    <span className="h-7.5 px-2.5 rounded-lg bg-white border border-indigo-200 text-indigo-950 text-xs font-extrabold inline-flex items-center gap-1 tabular-nums">
                      Sınır: {formatCurrencyTR(povertyThreshold)} ₺
                    </span>
                    <button
                      type="button"
                      disabled={downloadingRar || totalRecords === 0}
                      onClick={() =>
                        handleDownloadCoalRar({
                          scope: "archived",
                          archiveYear: selectedArchiveYear,
                        })
                      }
                      className="h-7.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs transition-colors disabled:opacity-50"
                      title="Seçili arşiv yılındaki veya filtrelenmiş dilekçeleri tek tıkla .RAR olarak indir"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {downloadingRar
                          ? rarProgress && rarProgress.total > 0
                            ? `RAR Hazırlanıyor (${rarProgress.done}/${rarProgress.total})`
                            : "RAR Hazırlanıyor..."
                          : selectedArchiveYear !== "all"
                            ? `${selectedArchiveYear} Arşivini RAR İndir`
                            : "Tüm Arşivi RAR İndir"}
                      </span>
                    </button>
                  </>
                ) : isOnlySuperAdmin ? (
                  <>
                    {isEditingThreshold ? (
                      <div className="inline-flex items-center gap-1 bg-white px-2 py-1 rounded-lg border border-amber-400">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={thresholdDraft}
                          onChange={(e) =>
                            setThresholdDraft(sanitizeCurrencyInputString(e.target.value))
                          }
                          placeholder="9358,50"
                          className="w-22 px-1.5 py-0.5 rounded border border-slate-200 text-xs font-extrabold text-slate-900 focus:outline-none focus:border-amber-600 tabular-nums"
                        />
                        <span className="text-[11px] font-bold text-slate-500">₺</span>
                        <button
                          type="button"
                          disabled={savingThreshold}
                          onClick={handleSavePovertyThreshold}
                          className="px-2 py-0.5 rounded bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold"
                        >
                          {savingThreshold ? "..." : "Kaydet"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingThreshold(false);
                            setThresholdDraft(String(povertyThreshold));
                          }}
                          className="p-0.5 text-slate-400 hover:text-slate-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setThresholdDraft(String(povertyThreshold));
                          setIsEditingThreshold(true);
                        }}
                        className="h-7.5 px-2.5 rounded-lg bg-white hover:bg-amber-100/70 text-amber-950 border border-amber-300 text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap transition-colors tabular-nums"
                        title="Kişi başı muhtaçlık sınırını güncelle"
                      >
                        <Settings className="w-3 h-3 text-amber-700 shrink-0" />
                        <span>Sınır: {formatCurrencyTR(povertyThreshold)} ₺</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={exportingReport !== null}
                      onClick={handleExportCoalExcel}
                      className="h-7.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap shadow-2xs transition-colors disabled:opacity-50"
                      title="Yalnızca raporlanmamış yeni kömür dilekçeleri için Resmi Excel Raporu oluştur ve indir"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {exportingReport === "excel"
                          ? "..."
                          : `Excel Raporu (${stats.coalStats.unreportedCount ?? 0})`}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={exportingReport !== null}
                      onClick={handleExportCoalPdf}
                      className="h-7.5 px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap shadow-2xs transition-colors disabled:opacity-50"
                      title="Yalnızca raporlanmamış yeni kömür dilekçeleri için Resmi PDF Raporu oluştur ve indir"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {exportingReport === "pdf"
                          ? "..."
                          : `PDF Raporu (${stats.coalStats.unreportedCount ?? 0})`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleOpenCoalBatchesModal}
                      className="h-7.5 px-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs transition-colors"
                      title="Alınan resmi kömür rapor listelerini görüntüle, tekrar indir veya iptal et"
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span>Alınan Raporlar</span>
                      <span className="px-1.5 py-0.2 rounded bg-white/20 text-white text-[10.5px] font-black tabular-nums">
                        {stats.coalStats.activeBatchCount ?? 0}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleOpenGeoReportModal}
                      className="h-7.5 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs transition-colors"
                      title="Mahalle ve sokak bazlı filtreli resmi istatistik raporu oluştur"
                    >
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      <span>Mahalle &amp; Sokak Raporu</span>
                    </button>
                  </>
                ) : (
                  <span className="h-7.5 px-2.5 rounded-lg bg-white border border-amber-300 text-amber-950 text-xs font-extrabold inline-flex items-center gap-1 tabular-nums">
                    Muhtaçlık Sınırı: {formatCurrencyTR(povertyThreshold)} ₺
                  </span>
                )}

                {(() => {
                  const accessibleCoalIds = petitions
                    .filter((r) => canAccessPetitionRecord(r))
                    .map((r) => r._id);
                  if (accessibleCoalIds.length === 0) return null;
                  const allExpanded = accessibleCoalIds.every((id) => Boolean(expandedCoalIds[id]));
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (allExpanded) {
                          setExpandedCoalIds({});
                        } else {
                          const nextMap: Record<string, boolean> = {};
                          for (const id of accessibleCoalIds) nextMap[id] = true;
                          setExpandedCoalIds(nextMap);
                        }
                      }}
                      className="h-7.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap shadow-2xs transition-colors"
                      title="Listedeki tüm satırların hane detaylarını aç veya kapat"
                    >
                      {allExpanded ? (
                        <>
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                          <span>Tümünü Daralt</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                          <span>Tüm Detayları Aç</span>
                        </>
                      )}
                    </button>
                  );
                })()}
              </div>
            </div>
          )}

          {/* Mobil Görünüm: Zebra Desenli Dilekçe Kartları */}
          <div className="md:hidden divide-y divide-slate-200/70">
            {loading ? (
              <div className="py-10 text-center text-slate-500 text-sm flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                Dilekçeler yükleniyor...
              </div>
            ) : petitions.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-sm">
                Bu sekmede kayıtlı dilekçe bulunamadı.
              </div>
            ) : (
              petitions.map((rec, idx) => {
                const hasAccess = canAccessPetitionRecord(rec);
                const canEdit = isPetitionEditable(rec);
                const isBusy = loadingContentId === rec._id;
                const cd = rec.coalData;
                const isBelowLimit = (cd?.perCapitaIncome ?? 0) <= povertyThreshold;
                const isMobExpanded = Boolean(expandedCoalIds[rec._id]);

                return (
                  <div
                    key={`mob-pet-${rec._id}`}
                    className={`p-3.5 space-y-2 ${idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900 truncate uppercase">
                          {highlightMatch(rec.citizenName, debouncedSearch)}
                        </div>
                        <div className="font-mono text-xs font-bold text-slate-600 mt-0.5 tabular-nums">
                          TC: {highlightMatch(rec.tcNo, debouncedSearch)}
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-500 tabular-nums">
                        #{(page - 1) * pageSize + idx + 1}
                      </span>
                    </div>

                    {activeTab === "komur" && cd && (
                      <div className="space-y-2 pt-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {rec.isArchived && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-900 border border-indigo-300 text-[10.5px] font-extrabold tabular-nums">
                              <Archive className="w-3 h-3 text-indigo-700 shrink-0" />
                              <span>
                                Arşiv: {rec.archiveYear || new Date(rec.createdAt).getFullYear()}
                              </span>
                            </span>
                          )}
                          {rec.coalReportInfo ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-300 text-[10.5px] font-extrabold tabular-nums">
                              <CheckCircle2 className="w-3 h-3 text-teal-600 shrink-0" />
                              <span>
                                Rapor #{rec.coalReportInfo.batchNo} •{" "}
                                {formatDateDotTR(rec.coalReportInfo.reportedAt)}
                              </span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-300 text-[10.5px] font-bold">
                              <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                              <span>Raporlanmadı</span>
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-2">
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
                          <div className="p-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 space-y-0.5 tabular-nums">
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

                        {hasAccess && (
                          <div>
                            <button
                              type="button"
                              aria-expanded={isMobExpanded}
                              onClick={() => toggleCoalRowExpand(rec._id)}
                              className="w-full px-3 py-1.5 rounded-xl border border-amber-300/90 bg-amber-50/80 hover:bg-amber-100/80 text-amber-950 text-xs font-extrabold flex items-center justify-between transition-colors"
                            >
                              <span>Hane Bilgileri & Ayrıntılı Detaylar</span>
                              {isMobExpanded ? (
                                <ChevronUp className="w-4 h-4 text-amber-800 shrink-0" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-amber-800 shrink-0" />
                              )}
                            </button>

                            {isMobExpanded && (
                              <div className="mt-2 p-3 rounded-xl border border-amber-200 bg-amber-50/40 space-y-2.5 text-xs">
                                <div>
                                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-900 mb-1">
                                    Hane Bilgileri & Özel Durum Açıklaması
                                  </div>
                                  <div className="p-2.5 rounded-lg bg-white border border-amber-200/80 text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                                    {cd.householdNotes ? (
                                      highlightMatch(cd.householdNotes, debouncedSearch)
                                    ) : (
                                      <span className="text-slate-400 italic">
                                        Hane açıklaması / özel durum notu girilmemiş.
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 gap-1.5 text-[11px] text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200">
                                    <div>
                                      <span className="font-bold text-slate-500">Telefon: </span>
                                      <span className="font-mono font-semibold tabular-nums">
                                        {formatTurkishPhone(cd.phone) || "-"}
                                      </span>
                                    </div>
                                  <div>
                                    <span className="font-bold text-slate-500">Mahalle / Adres: </span>
                                    <span className="font-semibold">
                                      {[cd.neighborhood, cd.address].filter(Boolean).join(" — ") || "-"}
                                    </span>
                                  </div>
                                  {(cd.debtDescription || cd.debtAmount > 0) && (
                                    <div>
                                      <span className="font-bold text-slate-500">Borç Detayı: </span>
                                      <span className="font-semibold text-purple-900">
                                        {formatCurrencyTR(cd.debtAmount)} ₺
                                        {cd.debtDescription ? ` (${cd.debtDescription})` : ""}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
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
                      <span className="font-mono tabular-nums">{formatDateDotTR(rec.createdAt)}</span>
                    </div>

                    {/* Detaylı ve Matbu Dilekçelerde İncelenecek / İncelendi Rozeti ve İnceleme Bilgisi */}
                    {rec.petitionType !== "komur" && rec.reviewInfo && (
                      <div
                        className={`p-2 rounded-xl border text-[11px] leading-snug ${
                          rec.reviewInfo.status === "reviewed"
                            ? "bg-emerald-50/90 border-emerald-200 text-emerald-900"
                            : "bg-amber-50/90 border-amber-300 text-amber-950"
                        }`}
                      >
                        {rec.reviewInfo.status === "reviewed" ? (
                          <div className="space-y-0.5">
                            <div className="font-extrabold inline-flex items-center gap-1 text-emerald-800">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>İncelendi</span>
                            </div>
                            <div className="font-semibold text-emerald-950">
                              {formatDateDotTR(rec.reviewInfo.reviewedAt)} tarihinde{" "}
                              <strong>{rec.reviewInfo.reviewedByName || "Personel"}</strong>{" "}
                              tarafından inceleme yapıldı.
                            </div>
                            {rec.reviewInfo.reviewNotes && (
                              <div className="text-[10.5px] text-emerald-800/90">
                                Not: {rec.reviewInfo.reviewNotes}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-extrabold inline-flex items-center gap-1 text-amber-900">
                              <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                              <span>İncelenecek</span>
                            </span>
                            <span className="font-mono font-bold text-[10.5px] text-amber-800 tabular-nums">
                              {rec.reviewInfo.waitingDays === 0
                                ? "Bugün incelemeye aktarıldı"
                                : `${rec.reviewInfo.waitingDays} gündür inceleme bekliyor`}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2 flex-wrap">
                      {hasAccess ? (
                        <>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenPetition(rec, "preview")}
                              className="px-2.5 py-1.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" /> Görüntüle
                            </button>
                            {rec.petitionType !== "komur" && (
                              <>
                                {!rec.reviewInfo ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleTransferToReview(rec)}
                                    className="px-2.5 py-1.5 rounded-xl text-xs font-extrabold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 inline-flex items-center gap-1"
                                  >
                                    <Send className="w-3.5 h-3.5 text-amber-700" />
                                    <span>İncelemeye Aktar</span>
                                  </button>
                                ) : (
                                  <span
                                    className={`px-2.5 py-1.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 border select-none ${
                                      rec.reviewInfo.status === "reviewed"
                                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                        : "bg-amber-100/80 text-amber-900 border-amber-300"
                                    }`}
                                  >
                                    {rec.reviewInfo.status === "reviewed" ? (
                                      <>
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>İncelendi</span>
                                      </>
                                    ) : (
                                      <>
                                        <Clock className="w-3.5 h-3.5 text-amber-700" />
                                        <span>İncelenecek</span>
                                      </>
                                    )}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleOpenPetition(rec, "useAsTemplate")}
                                  className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 inline-flex items-center gap-1"
                                >
                                  <CopyPlus className="w-3.5 h-3.5" /> Şablon
                                </button>
                              </>
                            )}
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
                            {rec.isArchived ? (
                              isAdminOrManager && (
                                <button
                                  type="button"
                                  disabled={restoringPetitionId === rec._id}
                                  onClick={() => handleUnarchiveCoalPetition(rec)}
                                  aria-label="Arşivden çıkar"
                                  className="px-2.5 py-1.5 rounded-xl text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 inline-flex items-center gap-1"
                                >
                                  <ArchiveRestore className="w-3.5 h-3.5" />
                                  <span>
                                    {restoringPetitionId === rec._id ? "..." : "Arşivden Çıkar"}
                                  </span>
                                </button>
                              )
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleDeletePetition(rec)}
                                aria-label="Sil"
                                className="p-2 rounded-xl text-red-600 bg-red-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </>
                      ) : (
                        <div className="w-full flex items-center justify-between gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                            <Lock className="w-3.5 h-3.5" />
                            Başka Personele Ait
                          </span>
                          {rec.petitionType !== "komur" && !rec.reviewInfo && (
                            <button
                              type="button"
                              onClick={() => handleTransferToReview(rec)}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-extrabold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 inline-flex items-center gap-1"
                            >
                              <Send className="w-3.5 h-3.5 text-amber-700" />
                              <span>İncelemeye Aktar</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Masaüstü Görünüm: Kompakt Resmi Zebra Desenli Tablo */}
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="petitions-list-heading"
            className="hidden md:block w-full overflow-x-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40"
          >
            {activeTab === "komur" ? (
              /* ============================================================= */
              /* KÖMÜR YARDIMI DİLEKÇELERİ ÖZEL TABLOSU (ZEBRA DESENLİ)        */
              /* ============================================================= */
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-800 text-white border-b border-slate-700 text-[11px] font-extrabold uppercase tracking-wider">
                    <th scope="col" className="py-2.5 px-3 w-[68px] text-center">
                      No
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleCoalSort("name_asc", "name_desc")}
                        className="inline-flex items-center gap-1 hover:text-amber-300"
                      >
                        <span>Başvuru Sahibi / T.C. / İletişim</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleCoalSort("income_asc", "income_desc")}
                        className="inline-flex items-center gap-1 hover:text-amber-300"
                      >
                        <span>Hane Geliri & Kişi</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleCoalSort("per_capita_asc", "per_capita_desc")}
                        className="inline-flex items-center gap-1 hover:text-amber-300"
                      >
                        <span>Kişi Başı Muhtaçlık</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleCoalSort("rent_desc", "rent_asc", "rent_desc")}
                        className="inline-flex items-center gap-1 hover:text-amber-300"
                      >
                        <span>Kira Durumu</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleCoalSort("debt_desc", "debt_asc", "debt_desc")}
                        className="inline-flex items-center gap-1 hover:text-amber-300"
                      >
                        <span>Borç & Hane Bilgileri</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      <button
                        type="button"
                        onClick={() => toggleCoalSort("date_desc", "date_asc", "date_desc")}
                        className="inline-flex items-center gap-1 hover:text-amber-300"
                      >
                        <span>Personel & Tarih</span>
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th scope="col" className="py-2.5 px-3 text-right">
                      İşlemler
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {loading ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-500">
                        <div className="flex items-center justify-center gap-2">
                          <div className="w-5 h-5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                          Kömür yardımı dilekçeleri yükleniyor...
                        </div>
                      </td>
                    </tr>
                  ) : petitions.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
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

                      // Kişi başı geliri komşu satırla eşit ve muhtaçlık sınırı üzerinde olup borç önceliğiyle sıralananları kontrol et
                      const prevCd = idx > 0 ? petitions[idx - 1]?.coalData : null;
                      const nextCd =
                        idx < petitions.length - 1 ? petitions[idx + 1]?.coalData : null;
                      const hasEqualOverThresholdTie =
                        !isBelowLimit &&
                        (cd.debtAmount > 0 || cd.hasDebt) &&
                        ((prevCd && prevCd.perCapitaIncome === cd.perCapitaIncome) ||
                          (nextCd && nextCd.perCapitaIncome === cd.perCapitaIncome));

                      const isExpanded = Boolean(expandedCoalIds[rec._id]);
                      const fullAddressText =
                        [cd.neighborhood, cd.address].filter(Boolean).join(" — ") || "Belirtilmemiş";

                      return (
                        <Fragment key={rec._id}>
                          <tr
                            onClick={() => {
                              if (!hasAccess) {
                                toast.error(
                                  "Diğer personellerin aldığı dilekçeleri görüntüleyemez ve müdahale edemezsiniz."
                                );
                                return;
                              }
                              toggleCoalRowExpand(rec._id);
                            }}
                            className={`${
                              isExpanded
                                ? "bg-amber-50/85"
                                : idx % 2 === 1
                                  ? "bg-slate-50/95"
                                  : "bg-white"
                            } hover:bg-amber-50/70 transition-colors ${
                              hasAccess ? "cursor-pointer" : "cursor-default"
                            } group`}
                          >
                            <td className="py-2.5 px-2.5 align-middle text-center">
                              <div className="inline-flex items-center justify-center gap-1">
                                {hasAccess && (
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    aria-label={
                                      isExpanded
                                        ? `${rec.citizenName} hane detaylarını daralt`
                                        : `${rec.citizenName} hane detaylarını genişlet`
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleCoalRowExpand(rec._id);
                                    }}
                                    className={`w-6 h-6 rounded-md inline-flex items-center justify-center border transition-colors ${
                                      isExpanded
                                        ? "bg-amber-600 border-amber-600 text-white shadow-2xs"
                                        : "bg-slate-100 border-slate-200 text-slate-600 group-hover:border-amber-400 group-hover:bg-amber-100/80 group-hover:text-amber-900"
                                    }`}
                                    title={
                                      isExpanded
                                        ? "Ayrıntılı hane bilgisini kapat"
                                        : "Aşağı genişleterek ayrıntılı hane bilgisini göster"
                                    }
                                  >
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                                <span className="font-mono text-xs font-bold text-slate-500 tabular-nums">
                                  {rowNumber}
                                </span>
                              </div>
                            </td>

                            <td className="py-2.5 px-3 align-middle">
                              <div className="font-bold text-slate-900 group-hover:text-amber-900 transition-colors uppercase">
                                {highlightMatch(rec.citizenName, debouncedSearch)}
                              </div>
                              <div className="font-mono text-xs font-semibold text-slate-500 mt-0.5 tabular-nums flex flex-wrap items-center gap-1.5">
                                <span>TC: {highlightMatch(rec.tcNo, debouncedSearch)}</span>
                                {rec.isArchived && (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-900 border border-indigo-300 text-[10.5px] font-extrabold tabular-nums"
                                    title={
                                      rec.archiveLabel
                                        ? `${rec.archiveYear} Arşivi • ${rec.archiveLabel}`
                                        : `${rec.archiveYear} Yılı Arşiv Kaydı`
                                    }
                                  >
                                    <Archive className="w-3 h-3 text-indigo-700 shrink-0" />
                                    <span>
                                      Arşiv: {rec.archiveYear || new Date(rec.createdAt).getFullYear()}
                                    </span>
                                  </span>
                                )}
                                {cd.householdNo ? (
                                  <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10.5px] font-extrabold">
                                    Hane No: #{highlightMatch(cd.householdNo, debouncedSearch)}
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                                    Hane No Girilmemiş
                                  </span>
                                )}
                                {rec.coalReportInfo ? (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-300 text-[10.5px] font-extrabold"
                                    title={`Rapor #${rec.coalReportInfo.batchNo} (${formatDateDotTR(rec.coalReportInfo.reportedAt)}) — Bir kayıt aktif raporda yalnızca 1 kez yer alabilir`}
                                  >
                                    <CheckCircle2 className="w-3 h-3 text-teal-600 shrink-0" />
                                    <span>
                                      Rapor #{rec.coalReportInfo.batchNo} •{" "}
                                      {formatDateDotTR(rec.coalReportInfo.reportedAt)}
                                    </span>
                                  </span>
                                ) : (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold"
                                    title="Henüz hiçbir resmi kömür raporuna dahil edilmedi"
                                  >
                                    <Clock className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                                    <span>Raporlanmadı</span>
                                  </span>
                                )}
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
                                    <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                                      <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                      {highlightMatch(formatTurkishPhone(cd.phone), debouncedSearch)}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3 align-middle">
                              <div className="font-extrabold text-slate-900 tabular-nums">
                                {formatCurrencyTR(cd.totalHouseholdIncome)} ₺
                              </div>
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 mt-0.5 tabular-nums">
                                <Users className="w-3 h-3 text-slate-400" />
                                {cd.householdSize} Kişi
                              </span>
                            </td>

                            <td className="py-2.5 px-3 align-middle">
                              <div
                                className={`inline-flex flex-col px-2.5 py-1 rounded-xl border ${
                                  isBelowLimit
                                    ? "bg-emerald-50 border-emerald-400 text-emerald-900"
                                    : "bg-red-50 border-red-400 text-red-900"
                                }`}
                              >
                                <div className="text-xs sm:text-sm font-black tabular-nums">
                                  {formatCurrencyTR(cd.perCapitaIncome)} ₺ / Kişi
                                </div>
                                <span
                                  className={`text-[10px] font-extrabold uppercase tracking-wider ${
                                    isBelowLimit ? "text-emerald-700" : "text-red-700"
                                  }`}
                                >
                                  {isBelowLimit ? "Sınır Altında (Uygun)" : "Sınır Üstünde"}
                                </span>
                                {hasEqualOverThresholdTie && (
                                  <span className="mt-0.5 text-[10px] font-extrabold text-purple-800">
                                    Borç Önceliği (Sınıra Yakın)
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-2.5 px-3 align-middle">
                              {cd.isRenter ? (
                                <div>
                                  <span className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-900">
                                    <Home className="w-3 h-3 text-amber-700" />
                                    Kiracı
                                  </span>
                                  <div className="text-xs font-extrabold text-slate-800 tabular-nums">
                                    {formatCurrencyTR(cd.rentAmount)} ₺ / Ay
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <span className="text-xs font-semibold text-slate-700">
                                    {cd.housingStatus || "Ev Sahibi"}
                                  </span>
                                  <div className="text-[11px] font-bold text-slate-400 tabular-nums">
                                    0 ₺
                                  </div>
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3 align-middle max-w-[240px]">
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
                                <div className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200/80 rounded-lg px-2 py-0.5 mt-1 truncate">
                                  {highlightMatch(cd.householdNotes, debouncedSearch)}
                                </div>
                              )}
                              {hasAccess && (
                                <div className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-extrabold text-amber-800 group-hover:underline">
                                  <span>{isExpanded ? "Detayı Gizle" : "Detayı Göster"}</span>
                                  {isExpanded ? (
                                    <ChevronUp className="w-3 h-3" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" />
                                  )}
                                </div>
                              )}
                            </td>

                            <td className="py-2.5 px-3 align-middle">
                              <div className="text-xs font-semibold text-slate-700 truncate">
                                {formatStaffDisplayName(
                                  rec.createdBy?.name,
                                  undefined,
                                  rec.createdBy?.email,
                                  "-"
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5 tabular-nums">
                                {formatDateDotTR(rec.createdAt)}
                              </div>
                            </td>

                            <td
                              className="py-2.5 px-3 align-middle text-right"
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
                                    title="Dilekçe Metnini Görüntüle / Yazdır / Word İndir"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                  </button>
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
                                  {rec.isArchived ? (
                                    isAdminOrManager && (
                                      <button
                                        type="button"
                                        disabled={restoringPetitionId === rec._id}
                                        onClick={() => handleUnarchiveCoalPetition(rec)}
                                        aria-label="Arşivden çıkar"
                                        className="h-7.5 px-2 rounded-lg text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 transition-colors inline-flex items-center justify-center gap-1 text-[11px] font-extrabold shrink-0"
                                        title="Arşivden çıkarıp aktif listeye taşı"
                                      >
                                        <ArchiveRestore className="w-3.5 h-3.5" />
                                        <span>
                                          {restoringPetitionId === rec._id ? "..." : "Çıkar"}
                                        </span>
                                      </button>
                                    )
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleDeletePetition(rec)}
                                      aria-label="Dilekçeyi sil"
                                      className="w-7.5 h-7.5 rounded-lg text-red-600 bg-red-50 hover:bg-red-100 border border-red-200/80 transition-colors inline-flex items-center justify-center shrink-0"
                                      title="Sil"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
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

                          {isExpanded && hasAccess && (
                            <tr className="bg-gradient-to-b from-amber-50/75 via-amber-50/30 to-slate-50/60 border-b-2 border-amber-300/80">
                              <td colSpan={8} className="p-4 sm:p-5">
                                <div className="rounded-2xl border border-amber-200/90 bg-white shadow-xs overflow-hidden">
                                  {/* Detay Başlık Şeridi */}
                                  <div className="px-4 py-2.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[11px] font-black tabular-nums">
                                        #{rowNumber}
                                      </span>
                                      <span className="font-extrabold text-xs sm:text-sm uppercase truncate">
                                        {rec.citizenName}
                                      </span>
                                      <span className="text-xs font-mono text-slate-300 tabular-nums">
                                        (T.C.: {rec.tcNo})
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleOpenPetition(rec, "preview")}
                                        className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
                                      >
                                        <Eye className="w-3.5 h-3.5" />
                                        <span>Dilekçe Metnini Görüntüle / Yazdır</span>
                                      </button>
                                      {canEdit && (
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => handleOpenPetition(rec, "edit")}
                                          className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                          <span>Kaydı Düzenle</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => toggleCoalRowExpand(rec._id)}
                                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                                      >
                                        <ChevronUp className="w-3.5 h-3.5" />
                                        <span>Kapat</span>
                                      </button>
                                    </div>
                                  </div>

                                  <div className="p-4 space-y-3.5">
                                    {/* Geniş Hane Bilgileri ve Özel Durum Kutusu */}
                                    <div className="rounded-xl border-l-4 border-l-amber-500 border border-amber-200/90 bg-amber-50/45 p-3.5">
                                      <div className="flex items-center justify-between gap-2 mb-1.5">
                                        <span className="text-[11px] font-black uppercase tracking-wider text-amber-950 flex items-center gap-1.5">
                                          <FileText className="w-3.5 h-3.5 text-amber-700" />
                                          Hane Bilgileri & Özel Durum Açıklaması
                                        </span>
                                        {rec.subject && (
                                          <span className="text-[11px] font-bold text-slate-500 uppercase">
                                            Konu: {rec.subject}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-xs sm:text-sm font-medium text-slate-900 whitespace-pre-wrap break-words leading-relaxed">
                                        {cd.householdNotes ? (
                                          highlightMatch(cd.householdNotes, debouncedSearch)
                                        ) : (
                                          <span className="text-slate-400 italic">
                                            Bu başvuru için ek hane bilgisi / özel durum açıklaması girilmemiştir.
                                          </span>
                                        )}
                                      </div>

                                      {cd.extractedFields && cd.extractedFields.length > 0 && (
                                        <div className="mt-3 pt-2.5 border-t border-amber-200/70 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                          {cd.extractedFields.map((ef) => (
                                            <div
                                              key={ef.key}
                                              className="px-2.5 py-1.5 rounded-lg bg-white border border-amber-200/80 text-xs"
                                            >
                                              <span className="font-bold text-slate-500">{ef.label}: </span>
                                              <span className="font-bold text-slate-900">{ef.value || "-"}</span>
                                            </div>
                                          ))}
                                        </div>
                                      )}
                                    </div>

                                    {/* 4 Sütunlu Yapılandırılmış Hane Detay Kartları */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                                      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1">
                                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                                          <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                          İletişim & Açık Adres
                                        </div>
                                        <div className="font-bold text-slate-900 break-words">
                                          {fullAddressText}
                                        </div>
                                        <div className="text-slate-600 font-mono font-semibold tabular-nums pt-0.5">
                                          Hane No: {cd.householdNo ? `#${cd.householdNo}` : "Girilmemiş"}
                                        </div>
                                        <div className="text-slate-600 font-mono font-semibold tabular-nums">
                                          Tel: {formatTurkishPhone(cd.phone) || "Belirtilmemiş"}
                                        </div>
                                      </div>

                                      <div
                                        className={`p-3 rounded-xl border space-y-1 tabular-nums ${
                                          isBelowLimit
                                            ? "border-emerald-300 bg-emerald-50/60 text-emerald-950"
                                            : "border-red-300 bg-red-50/60 text-red-950"
                                        }`}
                                      >
                                        <div className="text-[10px] font-extrabold uppercase tracking-wider opacity-80 flex items-center gap-1">
                                          <Wallet className="w-3.5 h-3.5" />
                                          Gelir & Muhtaçlık Hesabı
                                        </div>
                                        <div className="font-black text-sm">
                                          {formatCurrencyTR(cd.perCapitaIncome)} ₺ / Kişi
                                        </div>
                                        <div className="text-[11px] font-semibold">
                                          Toplam Gelir: {formatCurrencyTR(cd.totalHouseholdIncome)} ₺ ÷{" "}
                                          {cd.householdSize} Kişi
                                        </div>
                                        <div className="text-[10px] font-extrabold uppercase">
                                          Sınır ({formatCurrencyTR(povertyThreshold)} ₺):{" "}
                                          {isBelowLimit ? "SINIR ALTINDA (UYGUN)" : "SINIR ÜSTÜNDE"}
                                        </div>
                                      </div>

                                      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1 tabular-nums">
                                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                                          <Home className="w-3.5 h-3.5 text-slate-400" />
                                          Konut & Kira Bilgisi
                                        </div>
                                        <div className="font-extrabold text-slate-900">
                                          {cd.isRenter
                                            ? "Kiracı"
                                            : cd.housingStatus || "Ev Sahibi"}
                                        </div>
                                        <div className="text-slate-600 font-semibold">
                                          Aylık Kira:{" "}
                                          {cd.isRenter
                                            ? `${formatCurrencyTR(cd.rentAmount)} ₺`
                                            : "0 ₺"}
                                        </div>
                                      </div>

                                      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/70 space-y-1 tabular-nums">
                                        <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                                          <CreditCard className="w-3.5 h-3.5 text-slate-400" />
                                          Borç Durumu & Kayıt
                                        </div>
                                        <div className="font-extrabold text-purple-950">
                                          {cd.hasDebt || cd.debtAmount > 0
                                            ? `${formatCurrencyTR(cd.debtAmount)} ₺ Borç`
                                            : "Beyan Edilen Borç Yok"}
                                        </div>
                                        {cd.debtDescription && (
                                          <div className="text-[11px] font-semibold text-slate-700 break-words">
                                            Açıklama: {cd.debtDescription}
                                          </div>
                                        )}
                                        <div className="text-[11px] text-slate-500 pt-0.5">
                                          Personel:{" "}
                                          {formatStaffDisplayName(
                                            rec.createdBy?.name,
                                            undefined,
                                            rec.createdBy?.email,
                                            "-"
                                          )}{" "}
                                          • {formatDateDotTR(rec.createdAt)}
                                        </div>
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : (
              /* ============================================================= */
              /* DETAYLI VEYA MATBU DİLEKÇELER TABLOSU (ZEBRA DESENLİ)         */
              /* ============================================================= */
              <table className="w-full table-fixed text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-800 text-white border-b border-slate-700 text-[11px] font-bold uppercase tracking-wider">
                    <th scope="col" className="py-2.5 px-3 w-[52px] text-center">
                      No
                    </th>
                    <th scope="col" className="py-2.5 px-3 w-[124px]">
                      Tür
                    </th>
                    <th scope="col" className="py-2.5 px-3 w-[24%]">
                      Dilekçe Sahibi / T.C.
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      Dilekçe Konusu / Kısa Not
                    </th>
                    <th scope="col" className="py-2.5 px-3 w-[15%]">
                      Alan Personel
                    </th>
                    <th scope="col" className="py-2.5 px-3 w-[106px]">
                      Tarih
                    </th>
                    <th
                      scope="col"
                      className={`py-2.5 px-3 text-right ${
                        isSuperAdmin ? "w-[335px]" : "w-[300px]"
                      }`}
                    >
                      İşlemler
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        <div className="flex items-center justify-center gap-2">
                          <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                          Dilekçeler yükleniyor...
                        </div>
                      </td>
                    </tr>
                  ) : petitions.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        Bu sekmede kayıtlı dilekçe bulunamadı.
                      </td>
                    </tr>
                  ) : (
                    petitions.map((rec, idx) => {
                      const hasAccess = canAccessPetitionRecord(rec);
                      const canEdit = isPetitionEditable(rec);
                      const isBusy = loadingContentId === rec._id;
                      const rowNumber = (page - 1) * pageSize + idx + 1;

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
                          <td className="py-2.5 px-3 align-middle text-center font-mono text-xs font-bold text-slate-500 tabular-nums">
                            {rowNumber}
                          </td>

                          <td className="py-2.5 px-3 align-middle overflow-hidden">
                            <div className="flex flex-col items-start gap-1">
                              {rec.petitionType === "matbu" ? (
                                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-800">
                                  <FileCheck2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>Matbu</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-indigo-800">
                                  <FilePlus2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                                  <span>Detaylı</span>
                                </span>
                              )}

                              {rec.reviewInfo?.status === "pending" && (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-extrabold whitespace-nowrap"
                                  title={
                                    rec.reviewInfo.waitingDays === 0
                                      ? `Bugün (${formatDateDotTR(rec.reviewInfo.transferredAt)}) ${rec.reviewInfo.transferredByName} tarafından incelemeye aktarıldı`
                                      : `${rec.reviewInfo.waitingDays} gündür inceleme bekliyor (${formatDateDotTR(rec.reviewInfo.transferredAt)} • ${rec.reviewInfo.transferredByName})`
                                  }
                                >
                                  <Clock className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                                  <span>İncelenecek</span>
                                </span>
                              )}

                              {rec.reviewInfo?.status === "reviewed" && (
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px] font-extrabold whitespace-nowrap"
                                  title={`${formatDateDotTR(rec.reviewInfo.reviewedAt)} tarihinde ${rec.reviewInfo.reviewedByName || "Personel"} tarafından inceleme yapıldı`}
                                >
                                  <CheckCircle2 className="w-2.5 h-2.5 text-emerald-700 shrink-0" />
                                  <span>İncelendi</span>
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 align-middle min-w-0 overflow-hidden">
                            <div className="font-bold text-slate-900 group-hover:text-blue-700 truncate transition-colors uppercase">
                              {highlightMatch(rec.citizenName, debouncedSearch)}
                            </div>
                            <div className="font-mono text-xs font-semibold text-slate-500 truncate mt-0.5 tabular-nums">
                              TC: {highlightMatch(rec.tcNo, debouncedSearch)}
                            </div>
                          </td>

                          <td className="py-2.5 px-3 align-middle min-w-0 overflow-hidden">
                            <div className="text-slate-700 text-xs sm:text-sm truncate uppercase">
                              {rec.subject ? highlightMatch(rec.subject, debouncedSearch) : "-"}
                            </div>
                            {rec.reviewInfo?.status === "reviewed" && (
                              <div
                                className="mt-1 text-[11px] font-semibold text-emerald-800 truncate"
                                title={
                                  rec.reviewInfo.reviewNotes
                                    ? `${formatDateDotTR(rec.reviewInfo.reviewedAt)} tarihinde ${rec.reviewInfo.reviewedByName || "Personel"} tarafından inceleme yapıldı • Not: ${rec.reviewInfo.reviewNotes}`
                                    : `${formatDateDotTR(rec.reviewInfo.reviewedAt)} tarihinde ${rec.reviewInfo.reviewedByName || "Personel"} tarafından inceleme yapıldı`
                                }
                              >
                                {formatDateDotTR(rec.reviewInfo.reviewedAt)} tarihinde{" "}
                                <span className="font-extrabold">
                                  {rec.reviewInfo.reviewedByName || "Personel"}
                                </span>{" "}
                                tarafından inceleme yapıldı
                              </div>
                            )}
                            {rec.reviewInfo?.status === "pending" && (
                              <div className="mt-1 text-[11px] font-semibold text-amber-800 truncate tabular-nums">
                                {rec.reviewInfo.waitingDays === 0
                                  ? `İnceleme bekliyor (Bugün aktarıldı • ${rec.reviewInfo.transferredByName})`
                                  : `${rec.reviewInfo.waitingDays} gündür inceleme bekliyor (Aktaran: ${rec.reviewInfo.transferredByName})`}
                              </div>
                            )}
                          </td>

                          <td className="py-2.5 px-3 align-middle min-w-0 overflow-hidden">
                            <div className="flex items-center gap-1.5 min-w-0 text-xs font-semibold text-slate-700">
                              <UserIcon
                                className="w-3.5 h-3.5 text-slate-400 shrink-0"
                                aria-hidden="true"
                              />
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

                          <td className="py-2.5 px-3 align-middle overflow-hidden">
                            <span className="block text-xs font-mono font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                              {formatDateDotTR(rec.createdAt)}
                            </span>
                          </td>

                          <td
                            className="py-2.5 px-3 align-middle text-right overflow-hidden"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {hasAccess ? (
                              <div className="inline-flex items-center justify-end gap-1 max-w-full">
                                {!rec.reviewInfo ? (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => handleTransferToReview(rec)}
                                    className="h-7.5 px-2 rounded-lg text-[11px] font-extrabold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 transition-colors inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                                    title="Bu dilekçenin bilgilerini tek tuşla İncelenecek Dilekçeler sayfasına aktar"
                                  >
                                    <Send className="w-3 h-3 text-amber-700 shrink-0" />
                                    <span>İncelemeye Aktar</span>
                                  </button>
                                ) : (
                                  <span
                                    className={`h-7.5 px-2 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 whitespace-nowrap border select-none ${
                                      rec.reviewInfo.status === "reviewed"
                                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                        : "bg-amber-100/80 text-amber-900 border-amber-300"
                                    }`}
                                    title={
                                      rec.reviewInfo.status === "reviewed"
                                        ? `${formatDateDotTR(rec.reviewInfo.reviewedAt)} tarihinde ${rec.reviewInfo.reviewedByName || "Personel"} tarafından inceleme yapıldı`
                                        : "Bu dilekçe İncelenecek Dilekçeler listesine aktarılmıştır (Aynı dilekçe yalnızca 1 kez aktarılabilir)"
                                    }
                                  >
                                    {rec.reviewInfo.status === "reviewed" ? (
                                      <>
                                        <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                        <span>İncelendi</span>
                                      </>
                                    ) : (
                                      <>
                                        <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                                        <span>İncelenecek</span>
                                      </>
                                    )}
                                  </span>
                                )}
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
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {!rec.reviewInfo && (
                                  <button
                                    type="button"
                                    onClick={() => handleTransferToReview(rec)}
                                    className="h-7.5 px-2 rounded-lg text-[11px] font-extrabold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 transition-colors inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                                    title="Bu dilekçenin bilgilerini tek tuşla İncelenecek Dilekçeler sayfasına aktar"
                                  >
                                    <Send className="w-3 h-3 text-amber-700 shrink-0" />
                                    <span>İncelemeye Aktar</span>
                                  </button>
                                )}
                                <span
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-400 text-[11px] font-semibold select-none"
                                  title="Diğer personellerin aldığı dilekçeleri görüntüleyemez ve müdahale edemezsiniz"
                                >
                                  <Lock className="w-3 h-3" />
                                  <span>Başka Personel</span>
                                </span>
                              </div>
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
      )}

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
                {isPetitionEditable(previewPetition) && (
                  <button
                    type="button"
                    onClick={() => handleOpenPetition(previewPetition, "edit")}
                    className="px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Düzenle
                  </button>
                )}
                {previewPetition.petitionType !== "komur" && (
                  <>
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
                        setCitizenAddress("");
                        setCitizenPhone("");
                        setIsEditorDirty(false);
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
                  </>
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
                  <span className="px-2.5 py-1 rounded-xl font-mono font-extrabold bg-indigo-100 border border-indigo-300 text-indigo-950">
                    Hane No: {previewPetition.coalData.householdNo ? `#${previewPetition.coalData.householdNo}` : "Girilmemiş"}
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
                  display: table !important;
                  width: fit-content !important;
                  margin-top: 6pt !important;
                  margin-bottom: 8pt !important;
                  margin-left: auto !important;
                  margin-right: auto !important;
                }
              }`}</style>
              <div
                data-petition-a4-sheet="true"
                className="w-[210mm] min-w-[210mm] max-w-[210mm] min-h-[294mm] print:w-[210mm] print:max-w-[210mm] print:min-h-[294mm] print:h-auto box-border mx-auto bg-white shadow-md border border-slate-200 px-[14mm] py-[10mm] print:px-[14mm] print:py-[10mm] text-slate-900 print:shadow-none print:border-none flex flex-col justify-between"
              >
                <div data-petition-a4-content="true" className="shrink-0">
                  <div className="flex justify-center mb-1.5">
                    <img
                      src="/logo-vakif.jpg"
                      alt="Vakıf Logosu"
                      className="w-15 h-15 object-contain rounded-full"
                    />
                  </div>
                  <div
                    className={`text-slate-900 text-[13px] leading-[1.32] [&_h1]:text-xl [&_h1]:font-bold [&_h1]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:mb-2 [&_p]:m-0 [&_p]:leading-[1.32] [&_table]:w-full [&_table]:!mt-[4pt] [&_table]:border-collapse [&_tr]:!h-auto [&_td]:!py-1 [&_td]:!px-2.5 [&_td]:!align-middle [&_td_p]:!m-0 [&_td_p]:!leading-[1.3] [&_th]:!py-1 [&_th]:!px-2.5 [&_th]:!align-middle [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_[data-live-field]]:!font-normal [&_[data-live-field]]:uppercase [&_[data-value-cell='true']]:!font-normal [&_[data-value-cell='true']]:uppercase [&_[data-value-cell='true']_strong]:!font-normal [&_[data-value-cell='true']_b]:!font-normal ${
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

      {/* ================================================================= */}
      {/* SÜPER ADMİN ÖZEL: ALINAN KÖMÜR RAPOR LİSTELERİ & İPTAL YÖNETİMİ    */}
      {/* ================================================================= */}
      {isOnlySuperAdmin && isCoalBatchesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setIsCoalBatchesModalOpen(false)}
          />
          <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-200 z-10 max-h-[90vh] flex flex-col overflow-hidden">
            {/* Başlık */}
            <div className="px-5 py-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="p-2 rounded-xl bg-amber-500 text-slate-950 shrink-0">
                  <FileText className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="text-base font-extrabold leading-tight">
                    Alınan Kömür Rapor Listeleri & İptal Yönetimi
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Bir kömür dilekçesi yalnızca 1 aktif raporda yer alabilir. İptal edilen raporlardaki kayıtlar tekrar raporlanabilir.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCoalBatchesModalOpen(false)}
                aria-label="Modalı kapat"
                className="p-2 rounded-xl text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Özet Şeridi & Toplu İptal */}
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-900 font-extrabold tabular-nums">
                  Aktif Rapor: {coalBatchesSummary.activeBatchCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-extrabold tabular-nums">
                  Raporlanan Kayıt: {coalBatchesSummary.totalReportedCount}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 font-extrabold tabular-nums">
                  Rapor Bekleyen: {coalBatchesSummary.totalUnreportedCount}
                </span>
                {coalBatchesSummary.cancelledBatchCount > 0 && (
                  <span className="px-2.5 py-1 rounded-lg bg-slate-200/80 border border-slate-300 text-slate-700 font-bold tabular-nums">
                    İptal Edilen: {coalBatchesSummary.cancelledBatchCount}
                  </span>
                )}
              </div>

              {coalBatchesSummary.activeBatchCount > 0 && (
                <button
                  type="button"
                  disabled={cancellingBatchId !== null}
                  onClick={handleCancelAllBatches}
                  className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Tüm Aktif Raporları İptal Et</span>
                </button>
              )}
            </div>

            {/* Liste İçeriği */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/40">
              {coalBatchesLoading ? (
                <div className="py-12 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <div className="w-5 h-5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                  Rapor listeleri yükleniyor...
                </div>
              ) : coalBatches.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <AlertCircle className="w-10 h-10 text-slate-300 mx-auto" />
                  <p className="text-sm font-bold text-slate-600">
                    Henüz oluşturulmuş bir kömür raporu bulunmamaktadır.
                  </p>
                  <p className="text-xs text-slate-400">
                    Excel Raporu veya PDF Raporu butonlarını kullanarak ilk raporunuzu oluşturabilirsiniz.
                  </p>
                </div>
              ) : (
                coalBatches.map((batch) => {
                  const isActive = batch.status === "active";
                  const isExpanded = expandedBatchId === batch._id;
                  return (
                    <div
                      key={batch._id}
                      className={`rounded-2xl border overflow-hidden transition-colors ${
                        isActive
                          ? "bg-white border-slate-200 shadow-2xs"
                          : "bg-slate-100/70 border-slate-200/80 opacity-85"
                      }`}
                    >
                      <div className="p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-0.5 rounded-lg bg-slate-900 text-white text-xs font-black tabular-nums">
                              Rapor #{batch.batchNo}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold uppercase border ${
                                batch.format === "excel"
                                  ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                  : "bg-red-50 text-red-800 border-red-200"
                              }`}
                            >
                              {batch.format === "excel" ? "EXCEL (.xlsx)" : "PDF (.pdf)"}
                            </span>
                            {isActive ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-800 border border-teal-300 text-[11px] font-extrabold">
                                <CheckCircle2 className="w-3 h-3 text-teal-600" />
                                Aktif Rapor Listesi
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-100 text-red-800 border border-red-200 text-[11px] font-extrabold">
                                <X className="w-3 h-3 text-red-600" />
                                İptal Edildi
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-extrabold tabular-nums">
                              {batch.recordCount} Başvuru (Uygun: {batch.eligibleCount} | Sınır Üstü: {batch.overLimitCount})
                            </span>
                          </div>

                          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span>
                              <strong>Oluşturan:</strong> {batch.createdByName}
                            </span>
                            <span className="font-mono tabular-nums">
                              <strong>Tarih:</strong> {formatDateDotTR(batch.createdAt)}
                            </span>
                            <span>
                              <strong>Kapsam:</strong> {batch.filterLabel}
                            </span>
                          </div>

                          {!isActive && (
                            <div className="text-[11px] text-red-800 bg-red-50/80 border border-red-200 rounded-lg px-2.5 py-1 inline-block">
                              <strong>İptal Bilgisi:</strong>{" "}
                              {batch.cancelledAt ? formatDateDotTR(batch.cancelledAt) : "-"} •{" "}
                              {batch.cancelledByName || "Gökhan SUÇSUZ"} — Bu rapordaki kayıtlar yeniden raporlanabilir durumdadır.
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedBatchId(isExpanded ? null : batch._id)
                            }
                            className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                          >
                            <Users className="w-3.5 h-3.5" />
                            <span>Kayıtlar ({batch.citizensPreview.length})</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={redownloadingBatchKey !== null}
                            onClick={() => handleRedownloadBatch(batch._id, "excel")}
                            className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                            title="Bu rapor listesini Excel olarak tekrar indir (yeni rapor sayılmaz)"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            <span>
                              {redownloadingBatchKey === `${batch._id}:excel`
                                ? "..."
                                : "Excel"}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={redownloadingBatchKey !== null}
                            onClick={() => handleRedownloadBatch(batch._id, "pdf")}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                            title="Bu rapor listesini PDF olarak tekrar indir (yeni rapor sayılmaz)"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {redownloadingBatchKey === `${batch._id}:pdf` ? "..." : "PDF"}
                            </span>
                          </button>

                          {isActive && (
                            <button
                              type="button"
                              disabled={cancellingBatchId !== null}
                              onClick={() => handleCancelBatch(batch)}
                              className="px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
                              title="Bu rapor listesini iptal et ve içindeki kayıtları tekrar raporlanabilir yap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Raporu İptal Et</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-slate-200 bg-slate-50/75 p-3 max-h-60 overflow-y-auto">
                          {batch.citizensPreview.length === 0 ? (
                            <p className="text-xs text-slate-400 text-center py-2">
                              Bu listedeki dilekçe kayıtları sistemden silinmiş.
                            </p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {batch.citizensPreview.map((cit, cIdx) => (
                                <div
                                  key={`${batch._id}-${cit._id}`}
                                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 truncate uppercase">
                                      {cIdx + 1}. {cit.citizenName}
                                    </div>
                                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                                      TC: {cit.tcNo}
                                      {cit.householdNo ? ` • #${cit.householdNo}` : ""}
                                    </div>
                                  </div>
                                  <span className="font-mono text-[11px] font-extrabold text-slate-700 tabular-nums shrink-0">
                                    {formatCurrencyTR(cit.perCapitaIncome)} ₺
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mahalle & Sokak Bazlı İstatistiksel Kömür Raporu Modalı */}
      <dialog
        ref={geoReportDialogRef}
        {...({ closedby: "any" } as any)}
        aria-labelledby="geo-report-dialog-title"
        onClose={() => setGeoReportOpen(false)}
        className="m-auto w-[min(96vw,1220px)] max-h-[92vh] rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl overflow-hidden"
      >
        {geoReportOpen && (
          <div className="flex flex-col max-h-[92vh]">
            {/* Üst Resmi Başlık Şeridi */}
            <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="p-2 rounded-xl bg-amber-600 text-white shrink-0">
                  <MapPin className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <h1
                    id="geo-report-dialog-title"
                    className="text-sm sm:text-base font-extrabold text-white truncate"
                  >
                    Kömür Dilekçeleri — Mahalle ve Sokak Bazlı İstatistik Raporu
                  </h1>
                  <p className="text-[11px] text-slate-300 truncate">
                    Mahalle/köy ve sokak/cadde kırılımına göre başvuru sayıları, muhtaçlık dağılımı ve resmi kurum çıktısı
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={geoReportLoading || exportingGeoReport !== null || geoReportStats.totalApplications === 0}
                  onClick={handleExportGeoExcel}
                  className="h-8.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>{exportingGeoReport === "excel" ? "Hazırlanıyor..." : "Resmi Excel İndir"}</span>
                </button>
                <button
                  type="button"
                  disabled={geoReportLoading || exportingGeoReport !== null || geoReportStats.totalApplications === 0}
                  onClick={handleExportGeoPdf}
                  className="h-8.5 px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportingGeoReport === "pdf" ? "Hazırlanıyor..." : "Resmi PDF İndir"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCloseGeoReportModal}
                  aria-label="Mahalle ve sokak raporu penceresini kapat"
                  className="w-8.5 h-8.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Filtre Paneli */}
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 shrink-0 space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div>
                  <label
                    htmlFor="geo-neighborhood-select"
                    className="block text-[10px] font-extrabold text-slate-600 uppercase tracking-wider mb-1"
                  >
                    Mahalle / Köy Filtresi
                  </label>
                  <select
                    id="geo-neighborhood-select"
                    autoFocus
                    value={geoNeighborhoodFilter}
                    onChange={(e) => {
                      setGeoNeighborhoodFilter(e.target.value);
                      setGeoStreetFilter("ALL");
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
                  >
                    <option value="ALL">
                      Tüm Mahalleler / Köyler ({geoReportStats.neighborhoodOptions.length})
                    </option>
                    {geoReportStats.neighborhoodOptions.map((opt) => (
                      <option key={opt.name} value={opt.name}>
                        {opt.name} ({opt.count} Başvuru)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="geo-street-select"
                    className="block text-[10px] font-extrabold text-slate-600 uppercase tracking-wider mb-1"
                  >
                    Sokak / Cadde Filtresi
                  </label>
                  <select
                    id="geo-street-select"
                    value={geoStreetFilter}
                    onChange={(e) => setGeoStreetFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
                  >
                    <option value="ALL">
                      Tüm Sokak / Caddeler ({geoReportStats.streetOptions.length})
                    </option>
                    {geoReportStats.streetOptions.map((opt) => (
                      <option key={opt.name} value={opt.name}>
                        {opt.name} ({opt.count} Başvuru)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="geo-street-search"
                    className="block text-[10px] font-extrabold text-slate-600 uppercase tracking-wider mb-1"
                  >
                    Mahalle veya Sokak Adı Ara
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="geo-street-search"
                      type="search"
                      value={geoStreetSearch}
                      onChange={(e) => setGeoStreetSearch(e.target.value)}
                      placeholder="Örn: Cambazlar, Babademirtaş..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:border-amber-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="geo-status-select"
                    className="block text-[10px] font-extrabold text-slate-600 uppercase tracking-wider mb-1"
                  >
                    Başvuru Durumu
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      id="geo-status-select"
                      value={geoStatusFilter}
                      onChange={(e) => setGeoStatusFilter(e.target.value as any)}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-900 focus:border-amber-600 focus:outline-none"
                    >
                      <option value="all">Tüm Kömür Başvuruları</option>
                      <option value="eligible">Sınır Altında (Uygun)</option>
                      <option value="over">Sınır Üstünde</option>
                      <option value="unreported">Henüz Raporlanmamış</option>
                      <option value="reported">Önceden Raporlanmış</option>
                    </select>
                    {(geoNeighborhoodFilter !== "ALL" ||
                      geoStreetFilter !== "ALL" ||
                      geoStreetSearch.trim() !== "" ||
                      geoStatusFilter !== "all") && (
                      <button
                        type="button"
                        onClick={() => {
                          setGeoNeighborhoodFilter("ALL");
                          setGeoStreetFilter("ALL");
                          setGeoStreetSearch("");
                          setGeoStatusFilter("all");
                        }}
                        title="Filtreleri sıfırla"
                        className="p-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Özet İstatistik Kartları */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase text-slate-500">
                      Toplam Başvuru
                    </div>
                    <div className="text-lg font-black text-slate-900 tabular-nums">
                      {geoReportStats.totalApplications}
                    </div>
                  </div>
                  <div className="text-right text-[11px] font-bold text-slate-600 tabular-nums">
                    <div>{geoReportStats.totalHouseholdMembers} Kişi</div>
                    <div className="text-[10px] text-slate-400">
                      Genel: {geoReportStats.totalAllCoal}
                    </div>
                  </div>
                </div>

                <div className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase text-slate-500">
                      Mahalle / Köy Sayısı
                    </div>
                    <div className="text-lg font-black text-amber-800 tabular-nums">
                      {geoReportStats.neighborhoodCount}
                    </div>
                  </div>
                  <MapPin className="w-5 h-5 text-amber-500 shrink-0" />
                </div>

                <div className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase text-slate-500">
                      Sokak / Cadde Sayısı
                    </div>
                    <div className="text-lg font-black text-indigo-800 tabular-nums">
                      {geoReportStats.streetCount}
                    </div>
                  </div>
                  <Filter className="w-5 h-5 text-indigo-500 shrink-0" />
                </div>

                <div className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2 tabular-nums">
                  <div>
                    <div className="text-[10px] font-extrabold uppercase text-slate-500">
                      Muhtaçlık Dağılımı
                    </div>
                    <div className="text-xs font-extrabold text-emerald-700 mt-0.5">
                      Uygun: {geoReportStats.eligibleCount}
                    </div>
                  </div>
                  <div className="text-right text-xs font-extrabold text-red-700">
                    Sınır Üstü: {geoReportStats.overLimitCount}
                  </div>
                </div>
              </div>

              {/* Görünüm Sekmeleri */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="inline-flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setGeoViewMode("grouped")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                      geoViewMode === "grouped"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Mahalle &amp; Sokak Dağılımı ({geoReportStats.neighborhoodCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeoViewMode("streets")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                      geoViewMode === "streets"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Sokak Sıralı Liste ({geoReportStats.streetCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setGeoViewMode("records")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-colors ${
                      geoViewMode === "records"
                        ? "bg-slate-900 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    Başvuru Listesi ({geoReportStats.totalApplications})
                  </button>
                </div>

                {geoViewMode === "grouped" && geoReportStats.neighborhoodGroups.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allOpen = geoReportStats.neighborhoodGroups.every(
                        (ng) => expandedGeoNeighborhoods[ng.neighborhood] !== false
                      );
                      const next: Record<string, boolean> = {};
                      for (const ng of geoReportStats.neighborhoodGroups) {
                        next[ng.neighborhood] = !allOpen;
                      }
                      setExpandedGeoNeighborhoods(next);
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Tüm Mahalleleri Aç / Daralt</span>
                  </button>
                )}
              </div>
            </div>

            {/* İçerik Alanı */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-white">
              {geoReportLoading ? (
                <div className="py-16 text-center text-slate-500 text-sm flex items-center justify-center gap-2">
                  <div className="w-5 h-5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                  Kömür dilekçeleri mahalle ve sokak bazında analiz ediliyor...
                </div>
              ) : geoReportStats.totalApplications === 0 ? (
                <div className="py-16 text-center text-slate-400 text-sm">
                  Seçili mahalle, sokak veya durum filtresine uygun başvuru bulunamadı.
                </div>
              ) : geoViewMode === "grouped" ? (
                <div className="space-y-3">
                  {geoReportStats.neighborhoodGroups.map((ng, nIdx) => {
                    const isOpen = expandedGeoNeighborhoods[ng.neighborhood] !== false;
                    return (
                      <div
                        key={ng.neighborhood}
                        className="rounded-xl border border-slate-200 overflow-hidden shadow-2xs"
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() =>
                            setExpandedGeoNeighborhoods((prev) => ({
                              ...prev,
                              [ng.neighborhood]: !(prev[ng.neighborhood] !== false),
                            }))
                          }
                          className="w-full px-4 py-2.5 bg-slate-800 hover:bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2 text-left transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-[11px] font-black tabular-nums">
                              #{nIdx + 1}
                            </span>
                            <span className="font-extrabold text-xs sm:text-sm truncate">
                              {ng.neighborhood}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-white/15 text-[11px] font-bold text-slate-100 tabular-nums">
                              {ng.streets.length} Sokak/Cadde
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                            <span className="px-2 py-0.5 rounded bg-white text-slate-900 font-black">
                              {ng.totalCount} Başvuru (%{ng.sharePct.toFixed(1)})
                            </span>
                            <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-bold">
                              Uygun: {ng.eligibleCount}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-red-600 text-white font-bold">
                              Üstü: {ng.overLimitCount}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-700 text-slate-200 font-bold">
                              {ng.totalMembers} Kişi
                            </span>
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4 text-slate-300" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-300" />
                            )}
                          </div>
                        </button>

                        {isOpen && (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-100 text-slate-700 border-b border-slate-200 text-[10.5px] font-extrabold uppercase tracking-wider">
                                  <th className="py-2 px-3 w-12 text-center">No</th>
                                  <th className="py-2 px-3">Sokak / Cadde / Küme Evler</th>
                                  <th className="py-2 px-3 text-center">Sokak Başvuru</th>
                                  <th className="py-2 px-3 text-center">Uygun</th>
                                  <th className="py-2 px-3 text-center">Sınır Üstü</th>
                                  <th className="py-2 px-3 text-center">Toplam Nüfus</th>
                                  <th className="py-2 px-3 w-48">Mahalle İçi Pay</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {ng.streets.map((sg, sIdx) => (
                                  <tr
                                    key={`${ng.neighborhood}-${sg.street}`}
                                    className="hover:bg-amber-50/50 transition-colors"
                                  >
                                    <td className="py-2 px-3 text-center font-mono font-bold text-slate-400 tabular-nums">
                                      {sIdx + 1}
                                    </td>
                                    <td className="py-2 px-3 font-bold text-slate-900">
                                      {sg.street}
                                    </td>
                                    <td className="py-2 px-3 text-center">
                                      <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-900 text-white font-black tabular-nums">
                                        {sg.totalCount}
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 text-center font-extrabold text-emerald-700 tabular-nums">
                                      {sg.eligibleCount}
                                    </td>
                                    <td className="py-2 px-3 text-center font-extrabold text-red-700 tabular-nums">
                                      {sg.overLimitCount}
                                    </td>
                                    <td className="py-2 px-3 text-center font-semibold text-slate-700 tabular-nums">
                                      {sg.totalMembers} Kişi
                                    </td>
                                    <td className="py-2 px-3">
                                      <div className="flex items-center gap-2">
                                        <div className="flex-1 h-2 rounded-full bg-slate-200 overflow-hidden">
                                          <div
                                            className="h-full bg-amber-600 rounded-full"
                                            style={{
                                              width: `${Math.min(100, sg.neighborhoodSharePct)}%`,
                                            }}
                                          />
                                        </div>
                                        <span className="font-mono font-extrabold text-slate-700 w-12 text-right tabular-nums">
                                          %{sg.neighborhoodSharePct.toFixed(1)}
                                        </span>
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : geoViewMode === "streets" ? (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-800 text-white text-[11px] font-extrabold uppercase tracking-wider">
                        <th className="py-2.5 px-3 w-12 text-center">No</th>
                        <th className="py-2.5 px-3">Mahalle / Köy</th>
                        <th className="py-2.5 px-3">Sokak / Cadde</th>
                        <th className="py-2.5 px-3 text-center">Başvuru</th>
                        <th className="py-2.5 px-3 text-center">Uygun</th>
                        <th className="py-2.5 px-3 text-center">Sınır Üstü</th>
                        <th className="py-2.5 px-3 text-center">Nüfus</th>
                        <th className="py-2.5 px-3 text-center">Mahalle Payı</th>
                        <th className="py-2.5 px-3 text-center">Genel Pay</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {geoReportStats.flatStreetRows.map((row, idx) => (
                        <tr
                          key={`${row.neighborhood}-${row.street}`}
                          className={idx % 2 === 1 ? "bg-slate-50" : "bg-white"}
                        >
                          <td className="py-2 px-3 text-center font-mono font-bold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3 font-bold text-slate-900">{row.neighborhood}</td>
                          <td className="py-2 px-3 font-semibold text-slate-800">{row.street}</td>
                          <td className="py-2 px-3 text-center font-black text-slate-900 tabular-nums">
                            {row.totalCount}
                          </td>
                          <td className="py-2 px-3 text-center font-extrabold text-emerald-700 tabular-nums">
                            {row.eligibleCount}
                          </td>
                          <td className="py-2 px-3 text-center font-extrabold text-red-700 tabular-nums">
                            {row.overLimitCount}
                          </td>
                          <td className="py-2 px-3 text-center font-semibold text-slate-700 tabular-nums">
                            {row.totalMembers} Kişi
                          </td>
                          <td className="py-2 px-3 text-center font-mono font-bold text-amber-800 tabular-nums">
                            %{row.neighborhoodSharePct.toFixed(1)}
                          </td>
                          <td className="py-2 px-3 text-center font-mono font-bold text-slate-600 tabular-nums">
                            %{row.totalSharePct.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-800 text-white text-[11px] font-extrabold uppercase tracking-wider">
                        <th className="py-2.5 px-3 w-12 text-center">No</th>
                        <th className="py-2.5 px-3">Adı Soyadı / T.C.</th>
                        <th className="py-2.5 px-3">Mahalle / Köy</th>
                        <th className="py-2.5 px-3">Sokak / Cadde</th>
                        <th className="py-2.5 px-3">Açık Adres</th>
                        <th className="py-2.5 px-3 text-center">Kişi</th>
                        <th className="py-2.5 px-3 text-right">Kişi Başı Gelir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {geoReportStats.filteredItems.map((item, idx) => (
                        <tr
                          key={item.rec._id}
                          className={idx % 2 === 1 ? "bg-slate-50" : "bg-white"}
                        >
                          <td className="py-2 px-3 text-center font-mono font-bold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900 uppercase">
                              {item.rec.citizenName}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {item.rec.tcNo}
                            </div>
                          </td>
                          <td className="py-2 px-3 font-bold text-slate-800">{item.neighborhood}</td>
                          <td className="py-2 px-3 font-semibold text-slate-700">{item.street}</td>
                          <td className="py-2 px-3 text-slate-600">
                            {item.rec.coalData?.address || "-"}
                          </td>
                          <td className="py-2 px-3 text-center font-bold tabular-nums">
                            {item.householdSize}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-black tabular-nums ${
                              item.isEligible ? "text-emerald-700" : "text-red-700"
                            }`}
                          >
                            {formatCurrencyTR(item.perCapitaIncome)} ₺
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </dialog>

      {/* Kömür Dilekçelerini Arşivleme Modalı */}
      {isArchiveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={() => {
            if (!archivingCoal) setIsArchiveModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 bg-gradient-to-r from-indigo-700 to-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                  <Archive className="w-5 h-5 text-indigo-100" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold">
                    Kömür Dilekçelerini Arşivle
                  </h3>
                  <p className="text-[11px] text-indigo-100">
                    Aktif listedeki {stats.komurCount} adet kömür dilekçesi arşive taşınacak
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={archivingCoal}
                onClick={() => setIsArchiveModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/15 transition-colors disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs sm:text-sm">
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed">
                <strong>Bilgi:</strong> Arşivlenen dilekçeler <strong>Kömür Arşivi</strong>{" "}
                sekmesinde yıllara göre aranabilir, görüntülenebilir ve tek tıkla{" "}
                <strong>.RAR</strong> olarak indirilebilir. Arşivlenen kayıtlar yeni dönem
                başvurularında Hane No çakışması oluşturmaz ve salt okunur olarak korunur.
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                  Arşiv Yılı Seçimi
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setArchiveYearMode("fixed")}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      archiveYearMode === "fixed"
                        ? "border-indigo-600 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-500/20"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="font-extrabold text-xs">Tek Yıl Altında Arşivle</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      Tüm dilekçeleri belirlediğiniz yıla taşır
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setArchiveYearMode("byCreatedAt")}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      archiveYearMode === "byCreatedAt"
                        ? "border-indigo-600 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-500/20"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <div className="font-extrabold text-xs">Kayıt Tarihine Göre Ayır</div>
                    <div className="text-[11px] opacity-80 mt-0.5">
                      Her dilekçeyi alındığı yılın arşivine koyar
                    </div>
                  </button>
                </div>
              </div>

              {archiveYearMode === "fixed" && (
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    Hedef Arşiv Yılı
                  </label>
                  <input
                    type="number"
                    min={2000}
                    max={2100}
                    value={archiveYearInput}
                    onChange={(e) => setArchiveYearInput(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-sm font-extrabold text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 tabular-nums"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Dönem Notu / Etiket <span className="text-slate-400 font-normal">(İsteğe bağlı)</span>
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={archiveLabelInput}
                  onChange={(e) => setArchiveLabelInput(e.target.value)}
                  placeholder="Örn: 2026 Kış Dönemi Kömür Dağıtımı"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-teal-200 bg-teal-50/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadRarBeforeArchive}
                  onChange={(e) => setDownloadRarBeforeArchive(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                />
                <span className="text-xs text-teal-950 font-semibold leading-snug">
                  Arşivlemeden önce tüm aktif dilekçelerin <strong>.RAR yedeğini</strong>{" "}
                  bilgisayarıma indir
                </span>
              </label>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={archivingCoal}
                  onClick={() => setIsArchiveModalOpen(false)}
                  className="h-9.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={archivingCoal || stats.komurCount === 0}
                  onClick={handleArchiveAllCoalPetitions}
                  className="h-9.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
                >
                  <Archive className="w-4 h-4" />
                  <span>
                    {archivingCoal
                      ? "Arşivleniyor..."
                      : `${stats.komurCount} Dilekçeyi Arşivle`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Silme, Raporlama ve İncelemeye Aktarım Onay Modalı */}
      <ModernConfirmDialog
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        type={confirmState.type}
        confirmText={confirmState.confirmText || "Onayla"}
        isLoading={confirmState.isLoading}
        onConfirm={confirmState.onConfirm}
        onClose={() => setConfirmState((p) => ({ ...p, isOpen: false }))}
      />
    </div>
  );
}
