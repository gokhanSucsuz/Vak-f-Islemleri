"use client";

import { Fragment, useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  Landmark,
  Plus,
  Search,
  X,
  Clock,
  CheckCircle2,
  AlertTriangle,
  AlertOctagon,
  MessageSquareCheck,
  MessageSquareDashed,
  Edit3,
  Trash2,
  RotateCcw,
  FileSpreadsheet,
  SlidersHorizontal,
  Phone,
  MapPin,
  Calendar,
  ChevronDown,
  ChevronUp,
  User as UserIcon,
  RefreshCw,
  Shield,
  Eye,
  EyeOff,
  Printer,
} from "lucide-react";
import ModernConfirmDialog, { DialogType } from "@/components/ModernConfirmDialog";
import PaginationControls from "@/components/PaginationControls";
import { formatStaffDisplayName } from "@/lib/staffIdentity";
import { extractAndCleanTC } from "@/lib/turkish";

type CimerTab = "in_review" | "completed" | "all";
type CimerSlaFilter = "all" | "green" | "amber" | "red";
type CimerFirstRespFilter = "all" | "entered" | "missing";
type CimerSearchField = "all" | "applicationNo" | "tcNo" | "applicantName";
type CimerSortBy =
  | "oldest_first"
  | "newest_first"
  | "completed_desc"
  | "name_asc"
  | "appno_asc";

interface StaffRef {
  _id?: string;
  name?: string;
  email?: string;
  role?: string;
}

interface RelatedActiveCimer {
  _id: string;
  applicationNo: string;
  applicationNumbers: string[];
  applicationDate: string;
  elapsedDays: number;
  slaLevel: string;
}

interface CimerRecord {
  _id: string;
  applicationNo: string;
  applicationNumbers: string[];
  applicationCount?: number;
  hasMultipleApplications?: boolean;
  totalActiveAppNoCount?: number;
  relatedActiveApplications?: RelatedActiveCimer[];
  applicationDate: string;
  applicantName: string;
  tcNo: string;
  phone: string;
  address: string;
  subject: string;
  notes: string;
  status: "in_review" | "completed";
  hasConfidentialityOrder?: boolean;
  maskedApplicantName?: string;
  maskedTcNo?: string;
  canRevealConfidential?: boolean;
  firstResponseEntered: boolean;
  firstResponseDate?: string | null;
  firstResponseNote: string;
  firstResponseBy?: StaffRef | null;
  completedAt?: string | null;
  completedBy?: StaffRef | null;
  resultSummary: string;
  createdBy?: StaffRef | null;
  updatedBy?: StaffRef | null;
  elapsedDays: number;
  slaLevel: "green" | "amber" | "red" | "completed";
  waitingLabel: string;
  createdAt: string;
  updatedAt: string;
}

interface CimerStats {
  totalCount: number;
  inReviewCount: number;
  completedCount: number;
  greenCount: number;
  amberCount: number;
  redCount: number;
  firstResponseEnteredCount: number;
  firstResponseMissingCount: number;
  confidentialCount: number;
  avgInReviewDays: number;
  maxInReviewDays: number;
  avgCompletionDays: number;
  completionRate: number;
}

const EMPTY_STATS: CimerStats = {
  totalCount: 0,
  inReviewCount: 0,
  completedCount: 0,
  greenCount: 0,
  amberCount: 0,
  redCount: 0,
  firstResponseEnteredCount: 0,
  firstResponseMissingCount: 0,
  confidentialCount: 0,
  avgInReviewDays: 0,
  maxInReviewDays: 0,
  avgCompletionDays: 0,
  completionRate: 0,
};

interface CimerFormState {
  applicationNumbers: string[];
  applicationNoDraft: string;
  applicationDate: string;
  applicantName: string;
  tcNo: string;
  phone: string;
  address: string;
  subject: string;
  notes: string;
  hasConfidentialityOrder: boolean;
  firstResponseEntered: boolean;
  firstResponseDate: string;
  firstResponseNote: string;
  status: "in_review" | "completed";
  completedAt: string;
  resultSummary: string;
}

function toInputDateValue(dateInput?: Date | string | null): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getFullYear()}-${String(valid.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(valid.getDate()).padStart(2, "0")}`;
}

function formatDateDotTR(dateInput?: Date | string | null): string {
  if (!dateInput) return "-";
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "-";
  return `${String(d.getDate()).padStart(2, "0")}.${String(
    d.getMonth() + 1
  ).padStart(2, "0")}.${d.getFullYear()}`;
}

function normalizePhoneDigits(raw: string): string {
  const trimmed = String(raw || "").trim();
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

function formatTurkishPhone(raw?: string | null): string {
  if (!raw) return "";
  const d = normalizePhoneDigits(raw);
  if (!d) return "";
  if (d.length <= 1) return d;
  if (d.length <= 4) return `${d.slice(0, 1)} ${d.slice(1)}`;
  if (d.length <= 7) return `${d.slice(0, 1)} ${d.slice(1, 4)} ${d.slice(4)}`;
  if (d.length <= 9)
    return `${d.slice(0, 1)} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  return `${d.slice(0, 1)} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(
    7,
    9
  )} ${d.slice(9, 11)}`;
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
        <mark
          key={i}
          className="bg-amber-200/90 text-slate-950 font-bold rounded px-0.5"
        >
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

function parseClientAppNumbers(raw: string): string[] {
  if (!raw) return [];
  const parts = raw.split(/[\r\n,;|]+|\s+/);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const p of parts) {
    const cleaned = p
      .replace(/^#+/, "")
      .trim()
      .toLocaleUpperCase("tr-TR")
      .slice(0, 64);
    const key = cleaned.replace(/\s+/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

function getRecordAppNumbers(rec: Pick<CimerRecord, "applicationNo" | "applicationNumbers">): string[] {
  if (Array.isArray(rec.applicationNumbers) && rec.applicationNumbers.length > 0) {
    return rec.applicationNumbers;
  }
  return rec.applicationNo ? [rec.applicationNo] : [];
}

function maskNameToInitials(raw?: string | null): string {
  if (!raw) return "";
  const parts = String(raw)
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  return parts
    .map((p) => {
      const first = p.charAt(0).toLocaleUpperCase("tr-TR");
      return first ? `${first}.` : "";
    })
    .filter(Boolean)
    .join(" ");
}

function maskTcPartial(raw?: string | null): string {
  if (!raw) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length < 5) return "*".repeat(digits.length);
  return `${digits.slice(0, 2)}${"*".repeat(digits.length - 4)}${digits.slice(-2)}`;
}

function escapeHtml(raw?: string | null): string {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildEmptyForm(): CimerFormState {
  const today = toInputDateValue(new Date());
  return {
    applicationNumbers: [],
    applicationNoDraft: "",
    applicationDate: today,
    applicantName: "",
    tcNo: "",
    phone: "",
    address: "",
    subject: "",
    notes: "",
    hasConfidentialityOrder: false,
    firstResponseEntered: false,
    firstResponseDate: today,
    firstResponseNote: "",
    status: "in_review",
    completedAt: today,
    resultSummary: "",
  };
}

function getSlaBadgeMeta(slaLevel: CimerRecord["slaLevel"]) {
  if (slaLevel === "red") {
    return {
      barClass: "bg-red-600",
      badgeClass: "bg-red-50 text-red-800 border-red-300 ring-1 ring-red-200",
      dotClass: "bg-red-600 animate-pulse",
      label: "Kritik (21+ Gün)",
      rowBg: "bg-red-50/35",
    };
  }
  if (slaLevel === "amber") {
    return {
      barClass: "bg-amber-500",
      badgeClass: "bg-amber-50 text-amber-900 border-amber-300",
      dotClass: "bg-amber-500",
      label: "Dikkat (11–20 Gün)",
      rowBg: "bg-amber-50/30",
    };
  }
  if (slaLevel === "completed") {
    return {
      barClass: "bg-slate-300",
      badgeClass: "bg-slate-100 text-slate-700 border-slate-300",
      dotClass: "bg-emerald-600",
      label: "Sonuçlandı",
      rowBg: "",
    };
  }
  return {
    barClass: "bg-emerald-500",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-300",
    dotClass: "bg-emerald-500",
    label: "Normal (0–10 Gün)",
    rowBg: "",
  };
}

export default function CimerPage() {
  const { data: session } = useSession();
  const userRole = String((session?.user as any)?.role || "");
  const userId = String((session?.user as any)?.id || "");
  const isAdmin = userRole === "superadmin" || userRole === "manager";

  const [applications, setApplications] = useState<CimerRecord[]>([]);
  const [stats, setStats] = useState<CimerStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useState<CimerTab>("in_review");
  const [slaFilter, setSlaFilter] = useState<CimerSlaFilter>("all");
  const [firstResponseFilter, setFirstResponseFilter] =
    useState<CimerFirstRespFilter>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [searchField, setSearchField] = useState<CimerSearchField>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sortBy, setSortBy] = useState<CimerSortBy>("oldest_first");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [confidentialOnly, setConfidentialOnly] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [printingList, setPrintingList] = useState(false);

  // Create / Edit Modal
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<CimerRecord | null>(null);
  const [formState, setFormState] = useState<CimerFormState>(buildEmptyForm);
  const [savingForm, setSavingForm] = useState(false);

  // Complete Modal
  const [completeTarget, setCompleteTarget] = useState<CimerRecord | null>(null);
  const [completeDate, setCompleteDate] = useState<string>(
    toInputDateValue(new Date())
  );
  const [completeSummary, setCompleteSummary] = useState("");
  const [completeMarkFirstResp, setCompleteMarkFirstResp] = useState(true);
  const [completeMultiConfirmed, setCompleteMultiConfirmed] = useState(false);
  const [savingComplete, setSavingComplete] = useState(false);

  // First Response Modal
  const [firstRespTarget, setFirstRespTarget] = useState<CimerRecord | null>(null);
  const [firstRespEntered, setFirstRespEntered] = useState(false);
  const [firstRespDate, setFirstRespDate] = useState<string>(
    toInputDateValue(new Date())
  );
  const [firstRespNote, setFirstRespNote] = useState("");
  const [savingFirstResp, setSavingFirstResp] = useState(false);

  // Confirm Dialog
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    type: DialogType;
    confirmText?: string;
    isLoading?: boolean;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: "",
    message: "",
    type: "danger",
    onConfirm: () => {},
  });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const fetchApplications = useCallback(
    async (isManualRefresh = false) => {
      if (isManualRefresh) setRefreshing(true);
      else setLoading(true);
      try {
        const params = new URLSearchParams({
          tab: activeTab,
          slaFilter: activeTab === "completed" ? "all" : slaFilter,
          firstResponseFilter,
          sortBy,
          page: String(page),
          limit: String(pageSize),
        });
        if (debouncedSearch) {
          params.set("search", debouncedSearch);
          params.set("searchField", searchField);
        }
        if (dateFrom) params.set("dateFrom", dateFrom);
        if (dateTo) params.set("dateTo", dateTo);
        if (confidentialOnly) params.set("confidentialOnly", "1");

        const res = await fetch(`/api/cimer?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Başvurular alınamadı.");

        setApplications(data.applications || []);
        setStats(data.stats || EMPTY_STATS);
        setTotalPages(data.pagination?.totalPages || 1);
        setTotalRecords(data.pagination?.totalRecords || 0);
      } catch (err: any) {
        toast.error(err.message || "CİMER başvuruları yüklenemedi.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [
      activeTab,
      slaFilter,
      firstResponseFilter,
      sortBy,
      page,
      pageSize,
      debouncedSearch,
      searchField,
      dateFrom,
      dateTo,
      confidentialOnly,
    ]
  );

  useEffect(() => {
    fetchApplications();
  }, [fetchApplications]);

  const handleSelectTab = (tab: CimerTab) => {
    setActiveTab(tab);
    setPage(1);
    if (tab === "completed") {
      setSlaFilter("all");
      setSortBy("completed_desc");
    } else if (tab === "in_review") {
      setSortBy("oldest_first");
    }
  };

  const openCreateModal = () => {
    setEditingRecord(null);
    setFormState(buildEmptyForm());
    setIsFormModalOpen(true);
  };

  const openEditModal = (rec: CimerRecord) => {
    setEditingRecord(rec);
    setFormState({
      applicationNumbers: [...getRecordAppNumbers(rec)],
      applicationNoDraft: "",
      applicationDate: toInputDateValue(rec.applicationDate || rec.createdAt),
      applicantName: rec.applicantName || "",
      tcNo: rec.tcNo || "",
      phone: formatTurkishPhone(rec.phone),
      address: rec.address || "",
      subject: rec.subject || "",
      notes: rec.notes || "",
      hasConfidentialityOrder: Boolean(rec.hasConfidentialityOrder),
      firstResponseEntered: Boolean(rec.firstResponseEntered),
      firstResponseDate: toInputDateValue(rec.firstResponseDate || new Date()),
      firstResponseNote: rec.firstResponseNote || "",
      status: rec.status,
      completedAt: toInputDateValue(rec.completedAt || new Date()),
      resultSummary: rec.resultSummary || "",
    });
    setIsFormModalOpen(true);
  };

  const handleAddDraftAppNumbers = () => {
    const incoming = parseClientAppNumbers(formState.applicationNoDraft);
    if (incoming.length === 0) return;
    setFormState((prev) => {
      const existingKeys = new Set(
        prev.applicationNumbers.map((n) => n.replace(/\s+/g, ""))
      );
      const merged = [...prev.applicationNumbers];
      let skipped = 0;
      for (const n of incoming) {
        const key = n.replace(/\s+/g, "");
        if (existingKeys.has(key)) {
          skipped++;
          continue;
        }
        if (merged.length >= 30) break;
        existingKeys.add(key);
        merged.push(n);
      }
      if (skipped > 0) {
        toast(`${skipped} adet tekrar eden başvuru numarası atlandı.`);
      }
      return {
        ...prev,
        applicationNumbers: merged,
        applicationNoDraft: "",
      };
    });
  };

  const handleRemoveAppNumber = (numToRemove: string) => {
    setFormState((prev) => ({
      ...prev,
      applicationNumbers: prev.applicationNumbers.filter((n) => n !== numToRemove),
    }));
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingForm) return;
    const draftNums = parseClientAppNumbers(formState.applicationNoDraft);
    const mergedKeys = new Set(
      formState.applicationNumbers.map((n) => n.replace(/\s+/g, ""))
    );
    const finalAppNumbers = [...formState.applicationNumbers];
    for (const n of draftNums) {
      const k = n.replace(/\s+/g, "");
      if (!mergedKeys.has(k) && finalAppNumbers.length < 30) {
        mergedKeys.add(k);
        finalAppNumbers.push(n);
      }
    }

    if (finalAppNumbers.length === 0) {
      toast.error("Lütfen en az bir CİMER başvuru numarası girin.");
      return;
    }
    if (!formState.applicantName.trim()) {
      toast.error("Lütfen başvuru sahibinin adı soyadını girin.");
      return;
    }

    setSavingForm(true);
    try {
      const { applicationNoDraft: _draft, ...restForm } = formState;
      const payload = {
        ...restForm,
        applicationNo: finalAppNumbers[0],
        applicationNumbers: finalAppNumbers,
        applicantName: formState.applicantName.trim().toLocaleUpperCase("tr-TR"),
        tcNo: formState.tcNo.replace(/\D/g, "").slice(0, 11),
        phone: normalizePhoneDigits(formState.phone),
      };

      const res = editingRecord
        ? await fetch(`/api/cimer/${editingRecord._id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "edit", ...payload }),
          })
        : await fetch("/api/cimer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Kayıt işlemi başarısız.");

      const savedCount = finalAppNumbers.length;
      toast.success(
        editingRecord
          ? `CİMER başvurusu (${savedCount > 1 ? `${savedCount} başvuru no` : `#${data.application?.applicationNo}`}) güncellendi.`
          : `CİMER başvurusu (${savedCount > 1 ? `${savedCount} başvuru no` : `#${data.application?.applicationNo}`}) kaydedildi.`
      );
      setIsFormModalOpen(false);
      await fetchApplications();
    } catch (err: any) {
      toast.error(err.message || "İşlem başarısız.");
    } finally {
      setSavingForm(false);
    }
  };

  const openCompleteModal = (rec: CimerRecord) => {
    setCompleteTarget(rec);
    setCompleteDate(toInputDateValue(new Date()));
    setCompleteSummary(rec.resultSummary || "");
    setCompleteMarkFirstResp(!rec.firstResponseEntered);
    setCompleteMultiConfirmed(false);
  };

  const handleConfirmComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeTarget || savingComplete) return;
    const targetNums = getRecordAppNumbers(completeTarget);
    const hasRelated = (completeTarget.relatedActiveApplications?.length || 0) > 0;
    if ((targetNums.length > 1 || hasRelated) && !completeMultiConfirmed) {
      toast.error(
        "Birden fazla başvuru uyarısını okuyup onay kutusunu işaretlemeniz gerekiyor."
      );
      return;
    }
    setSavingComplete(true);
    try {
      const res = await fetch(`/api/cimer/${completeTarget._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "complete",
          completedAt: completeDate,
          resultSummary: completeSummary.trim(),
          markFirstResponseEntered: completeMarkFirstResp,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sonuçlandırılamadı.");
      toast.success(
        `#${completeTarget.applicationNo} başvurusu sonuçlandırıldı.`
      );
      setCompleteTarget(null);
      await fetchApplications();
    } catch (err: any) {
      toast.error(err.message || "Sonuçlandırma başarısız.");
    } finally {
      setSavingComplete(false);
    }
  };

  const openFirstRespModal = (rec: CimerRecord) => {
    setFirstRespTarget(rec);
    setFirstRespEntered(Boolean(rec.firstResponseEntered));
    setFirstRespDate(toInputDateValue(rec.firstResponseDate || new Date()));
    setFirstRespNote(rec.firstResponseNote || "");
  };

  const handleSaveFirstResponse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firstRespTarget || savingFirstResp) return;
    setSavingFirstResp(true);
    try {
      const res = await fetch(`/api/cimer/${firstRespTarget._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggleFirstResponse",
          firstResponseEntered: firstRespEntered,
          firstResponseDate: firstRespDate,
          firstResponseNote: firstRespNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "İlk cevap güncellenemedi.");
      toast.success(
        firstRespEntered
          ? `#${firstRespTarget.applicationNo} için ilk cevap girildi olarak işaretlendi.`
          : `#${firstRespTarget.applicationNo} ilk cevap bilgisi kaldırıldı.`
      );
      setFirstRespTarget(null);
      await fetchApplications();
    } catch (err: any) {
      toast.error(err.message || "Güncelleme başarısız.");
    } finally {
      setSavingFirstResp(false);
    }
  };

  const handleReopen = (rec: CimerRecord) => {
    setConfirmState({
      isOpen: true,
      title: "Tekrar İncelemeye Al",
      message: `#${rec.applicationNo} (${rec.applicantName}) başvurusunu sonuçlananlar listesinden çıkarıp tekrar aktif inceleme sürecine almak istiyor musunuz?`,
      type: "warning",
      confirmText: "Evet, Tekrar Aç",
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isLoading: true }));
        try {
          const res = await fetch(`/api/cimer/${rec._id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "reopen" }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "İşlem başarısız.");
          toast.success(`#${rec.applicationNo} tekrar incelemeye alındı.`);
          setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
          await fetchApplications();
        } catch (err: any) {
          toast.error(err.message || "İşlem başarısız.");
          setConfirmState((p) => ({ ...p, isLoading: false }));
        }
      },
    });
  };

  const getDisplayName = (rec: CimerRecord): string => {
    if (!rec.hasConfidentialityOrder) return rec.applicantName;
    if (rec.canRevealConfidential && revealedIds[rec._id]) return rec.applicantName;
    return rec.maskedApplicantName || maskNameToInitials(rec.applicantName);
  };

  const getDisplayTc = (rec: CimerRecord): string => {
    if (!rec.hasConfidentialityOrder) return rec.tcNo;
    if (rec.canRevealConfidential && revealedIds[rec._id]) return rec.tcNo;
    return rec.maskedTcNo || maskTcPartial(rec.tcNo);
  };

  const getExportName = (rec: CimerRecord): string => {
    if (rec.hasConfidentialityOrder) {
      return rec.maskedApplicantName || maskNameToInitials(rec.applicantName);
    }
    return rec.applicantName;
  };

  const getExportTc = (rec: CimerRecord): string => {
    if (rec.hasConfidentialityOrder) {
      return rec.maskedTcNo || maskTcPartial(rec.tcNo);
    }
    return rec.tcNo || "";
  };

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleDelete = (rec: CimerRecord) => {
    const shownName = getDisplayName(rec);
    setConfirmState({
      isOpen: true,
      title: "CİMER Başvurusunu Sil",
      message: `#${rec.applicationNo} numaralı "${shownName}" başvurusu kalıcı olarak silinecektir. Onaylıyor musunuz?`,
      type: "danger",
      confirmText: "Evet, Sil",
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isLoading: true }));
        try {
          const res = await fetch(`/api/cimer/${rec._id}`, { method: "DELETE" });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Silinemedi.");
          toast.success(`#${rec.applicationNo} silindi.`);
          setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
          await fetchApplications();
        } catch (err: any) {
          toast.error(err.message || "Silme başarısız.");
          setConfirmState((p) => ({ ...p, isLoading: false }));
        }
      },
    });
  };

  const handleExportExcel = async () => {
    if (exportingExcel) return;
    setExportingExcel(true);
    try {
      const params = new URLSearchParams({
        tab: activeTab,
        slaFilter: activeTab === "completed" ? "all" : slaFilter,
        firstResponseFilter,
        sortBy,
        page: "1",
        limit: "500",
      });
      if (debouncedSearch) {
        params.set("search", debouncedSearch);
        params.set("searchField", searchField);
      }
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (confidentialOnly) params.set("confidentialOnly", "1");

      const res = await fetch(`/api/cimer?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Excel verisi alınamadı.");
      const list: CimerRecord[] = data.applications || [];
      if (list.length === 0) {
        toast.error("Dışa aktarılacak CİMER kaydı bulunamadı.");
        return;
      }

      const XLSX = await import("xlsx");
      const rows = list.map((r, i) => ({
        "Sıra": i + 1,
        "Başvuru No": getRecordAppNumbers(r).join(", "),
        "Başvuru Sayısı": getRecordAppNumbers(r).length,
        "Başvuru Tarihi": formatDateDotTR(r.applicationDate),
        "Gizlilik Kararı": r.hasConfidentialityOrder ? "Var (Maskeli)" : "Yok",
        "Durum": r.status === "completed" ? "Sonuçlandı" : "İnceleme Sürecinde",
        "Geçen Süre (Gün)": r.elapsedDays,
        "Süre Uyarısı":
          r.slaLevel === "red"
            ? "Kritik (21+ Gün)"
            : r.slaLevel === "amber"
              ? "Dikkat (11-20 Gün)"
              : r.slaLevel === "green"
                ? "Normal (0-10 Gün)"
                : "Sonuçlandı",
        "İlk Cevap Durumu": r.firstResponseEntered ? "Girildi" : "Girilmedi",
        "İlk Cevap Tarihi": r.firstResponseEntered
          ? formatDateDotTR(r.firstResponseDate)
          : "",
        "İlk Cevap Notu": r.firstResponseNote || "",
        "Başvuran Adı Soyadı": getExportName(r),
        "T.C. Kimlik No": getExportTc(r),
        "Telefon": r.hasConfidentialityOrder ? "Gizli" : formatTurkishPhone(r.phone),
        "Adres": r.hasConfidentialityOrder ? "Gizli" : r.address || "",
        "Konu / Özet": r.subject || "",
        "İnceleme Notları": r.notes || "",
        "Sonuçlanma Tarihi":
          r.status === "completed" ? formatDateDotTR(r.completedAt) : "",
        "Sonuç Özeti": r.resultSummary || "",
        "Kaydeden Personel": formatStaffDisplayName(
          r.createdBy?.name,
          r.createdBy?.role,
          r.createdBy?.email,
          "-"
        ),
      }));

      const ws = XLSX.utils.json_to_sheet(rows);
      ws["!cols"] = [
        { wch: 6 },
        { wch: 18 },
        { wch: 14 },
        { wch: 18 },
        { wch: 14 },
        { wch: 18 },
        { wch: 16 },
        { wch: 14 },
        { wch: 24 },
        { wch: 24 },
        { wch: 15 },
        { wch: 16 },
        { wch: 28 },
        { wch: 28 },
        { wch: 28 },
        { wch: 15 },
        { wch: 28 },
        { wch: 20 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "CIMER_Basvurulari");
      const today = toInputDateValue(new Date());
      XLSX.writeFile(wb, `Edirne_SYDV_CIMER_Takip_${today}.xlsx`);
      toast.success(`${list.length} adet CİMER kaydı Excel olarak indirildi.`);
    } catch (err: any) {
      toast.error(err.message || "Excel oluşturulamadı.");
    } finally {
      setExportingExcel(false);
    }
  };

  const handlePrintCimerList = async () => {
    if (printingList) return;
    setPrintingList(true);
    try {
      const params = new URLSearchParams({
        tab: activeTab,
        slaFilter: activeTab === "completed" ? "all" : slaFilter,
        firstResponseFilter,
        sortBy,
        page: "1",
        limit: "500",
      });
      if (debouncedSearch) {
        params.set("search", debouncedSearch);
        params.set("searchField", searchField);
      }
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      if (confidentialOnly) params.set("confidentialOnly", "1");

      const res = await fetch(`/api/cimer?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Yazdırma verisi alınamadı.");
      const list: CimerRecord[] = data.applications || [];
      if (list.length === 0) {
        toast.error("Yazdırılacak CİMER kaydı bulunamadı.");
        return;
      }

      const printWindow = window.open("", "_blank", "width=1100,height=800");
      if (!printWindow) {
        toast.error("Lütfen tarayıcıda açılır pencere (pop-up) izni verin.");
        return;
      }

      const rowsHtml = list
        .map((r, i) => {
          const name = escapeHtml(getExportName(r));
          const tc = escapeHtml(getExportTc(r));
          const nums = escapeHtml(getRecordAppNumbers(r).map((n) => `#${n}`).join(", "));
          const slaText =
            r.slaLevel === "red"
              ? "Kritik (21+ Gün)"
              : r.slaLevel === "amber"
                ? "Dikkat (11–20 Gün)"
                : r.slaLevel === "green"
                  ? "Normal (0–10 Gün)"
                  : "Sonuçlandı";
          const privacyBadge = r.hasConfidentialityOrder
            ? ` <span style="display:inline-block;padding:1px 5px;border-radius:4px;background:#f3e8ff;color:#6b21a8;border:1px solid #d8b4fe;font-size:9px;font-weight:700;">GİZLİLİK KARARI</span>`
            : "";
          return `
            <tr>
              <td style="text-align:center;">${i + 1}</td>
              <td style="font-family:monospace;font-weight:700;">${nums}</td>
              <td style="text-align:center;">${escapeHtml(formatDateDotTR(r.applicationDate))}</td>
              <td><strong>${name}</strong>${privacyBadge}</td>
              <td style="font-family:monospace;text-align:center;">${tc || "-"}</td>
              <td>${escapeHtml(r.subject || "-")}</td>
              <td style="text-align:center;">${r.firstResponseEntered ? "Girildi" : "Girilmedi"}</td>
              <td style="text-align:center;">${escapeHtml(r.waitingLabel)}<br/><span style="font-size:9px;color:#475569;">${slaText}</span></td>
            </tr>
          `;
        })
        .join("");

      const nowStr = new Date().toLocaleString("tr-TR");
      printWindow.document.write(`<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>CİMER Başvuru Takip Listesi</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; font-size: 11px; }
    .header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
    .header h1 { margin: 0; font-size: 16px; letter-spacing: 0.2px; }
    .header p { margin: 2px 0 0; font-size: 10px; color: #475569; }
    .note { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 6px 10px; font-size: 10px; margin-bottom: 10px; color: #334155; }
    table { width: 100%; border-collapse: collapse; }
    th { background: #1e293b; color: #fff; font-size: 10px; text-transform: uppercase; padding: 6px; border: 1px solid #334155; text-align: left; }
    td { padding: 5px 6px; border: 1px solid #cbd5e1; vertical-align: top; }
    tr:nth-child(even) td { background: #f8fafc; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>Edirne SYDV — CİMER Başvuru Takip Çıktısı</h1>
      <p>Toplam ${list.length} kayıt • Yazdırma Tarihi: ${escapeHtml(nowStr)}</p>
    </div>
    <div style="text-align:right;font-size:10px;color:#475569;">
      Resmi Takip Raporu
    </div>
  </div>
  <div class="note">
    <strong>Gizlilik Bildirimi:</strong> Gizlilik kararı bulunan başvuru sahiplerinin adı soyadı baş harflerle (Örn: A. Y.) ve T.C. Kimlik Numarası kısmi maskeli (Örn: 12*******01) olarak basılmaktadır.
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:36px;text-align:center;">No</th>
        <th style="width:140px;">Başvuru No</th>
        <th style="width:82px;text-align:center;">Tarih</th>
        <th style="width:160px;">Adı Soyadı</th>
        <th style="width:105px;text-align:center;">T.C. Kimlik No</th>
        <th>Konu</th>
        <th style="width:80px;text-align:center;">İlk Cevap</th>
        <th style="width:110px;text-align:center;">Süre / Durum</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
      printWindow.document.close();
    } catch (err: any) {
      toast.error(err.message || "Yazdırma sayfası hazırlanamadı.");
    } finally {
      setPrintingList(false);
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const canDeleteRecord = (rec: CimerRecord) => {
    if (isAdmin) return true;
    const ownerId = String(rec.createdBy?._id || rec.createdBy || "");
    return Boolean(userId && ownerId && userId === ownerId);
  };

  const handleApplicantNamePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text");
    if (!pasted) return;
    const { tc, cleanText } = extractAndCleanTC(pasted);
    if (tc) {
      e.preventDefault();
      const nameOnly = cleanText.replace(/\s+/g, " ").trim().toLocaleUpperCase("tr-TR");
      setFormState((prev) => ({
        ...prev,
        applicantName: nameOnly || prev.applicantName,
        tcNo: tc,
      }));
      toast.success("Ad Soyad ve 11 haneli T.C. Kimlik No otomatik ayrıştırıldı.");
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 pb-10">
      {/* Üst Kurumsal Başlık Bannerı */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0b192c] via-[#122a4d] to-[#1e3a6b] text-white p-4 sm:p-5 shadow-lg border border-slate-700/60">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-rose-500 to-red-700 flex items-center justify-center shadow-md ring-1 ring-white/20 shrink-0">
              <Landmark className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black tracking-tight">
                CİMER Başvuru Takip Sistemi
              </h1>
              <p className="text-xs sm:text-sm text-blue-100/90 mt-0.5">
                Cumhurbaşkanlığı İletişim Merkezi başvurularını süre uyarılarıyla takip edin, ilk cevap durumunu yönetin ve sonuçlandırın.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  0–10 Gün: Normal (Yeşil)
                </span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-200 border border-amber-400/30">
                  <span className="w-2 h-2 rounded-full bg-amber-400" />
                  11–20 Gün: Dikkat (Turuncu)
                </span>
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-red-500/25 text-red-200 border border-red-400/35">
                  <span className="w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                  21+ Gün: Kritik (Kırmızı)
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => fetchApplications(true)}
              className="h-9.5 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold inline-flex items-center gap-1.5 border border-white/15 transition-colors disabled:opacity-50"
              title="Listeyi yenile"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">Yenile</span>
            </button>
            <button
              type="button"
              disabled={printingList}
              onClick={handlePrintCimerList}
              className="h-9.5 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
              title="Gizlilik kararı olan kayıtları otomatik maskeleyerek yazdır"
            >
              <Printer className="w-4 h-4" />
              <span>{printingList ? "Hazırlanıyor..." : "Yazdır"}</span>
            </button>
            <button
              type="button"
              disabled={exportingExcel}
              onClick={handleExportExcel}
              className="h-9.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{exportingExcel ? "Hazırlanıyor..." : "Excel İndir"}</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="h-9.5 px-4 rounded-xl bg-white hover:bg-blue-50 text-slate-900 text-xs font-black inline-flex items-center gap-1.5 shadow-md transition-colors"
            >
              <Plus className="w-4 h-4 text-blue-700" />
              <span>Yeni CİMER Başvurusu</span>
            </button>
          </div>
        </div>
      </div>

      {/* 5'li İstatistik / SLA KPI Kartları */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => {
            setActiveTab("in_review");
            setSlaFilter("all");
            setPage(1);
          }}
          className={`gov-card p-3.5 rounded-2xl border text-left transition-all ${
            activeTab === "in_review" && slaFilter === "all"
              ? "border-blue-500 ring-2 ring-blue-500/20"
              : "border-slate-200/80 hover:border-blue-300"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
              Aktif İncelemede
            </span>
            <Clock className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.inReviewCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Ort. {stats.avgInReviewDays} gün · İlk cevap yok:{" "}
            <strong className="text-rose-700">
              {stats.firstResponseMissingCount}
            </strong>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("in_review");
            setSlaFilter(slaFilter === "green" ? "all" : "green");
            setPage(1);
          }}
          className={`gov-card p-3.5 rounded-2xl border text-left transition-all ${
            slaFilter === "green"
              ? "border-emerald-500 bg-emerald-50/70 ring-2 ring-emerald-500/20"
              : "border-emerald-200/90 hover:border-emerald-400"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">
              0–10 Gün (Normal)
            </span>
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-900 mt-1 tabular-nums">
            {stats.greenCount}
          </div>
          <div className="text-[11px] text-emerald-700/90 mt-0.5">
            Süresi içinde takip
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("in_review");
            setSlaFilter(slaFilter === "amber" ? "all" : "amber");
            setPage(1);
          }}
          className={`gov-card p-3.5 rounded-2xl border text-left transition-all ${
            slaFilter === "amber"
              ? "border-amber-500 bg-amber-50/80 ring-2 ring-amber-500/20"
              : "border-amber-200/90 hover:border-amber-400"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-800">
              11–20 Gün (Dikkat)
            </span>
            <AlertTriangle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-900 mt-1 tabular-nums">
            {stats.amberCount}
          </div>
          <div className="text-[11px] text-amber-800/90 mt-0.5">
            Öncelikli kontrol
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab("in_review");
            setSlaFilter(slaFilter === "red" ? "all" : "red");
            setPage(1);
          }}
          className={`gov-card p-3.5 rounded-2xl border text-left transition-all ${
            slaFilter === "red"
              ? "border-red-600 bg-red-50/85 ring-2 ring-red-500/25"
              : "border-red-200/90 hover:border-red-400"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-red-700">
              21+ Gün (Kritik)
            </span>
            <AlertOctagon className="w-4 h-4 text-red-600 animate-pulse" />
          </div>
          <div className="text-2xl font-black text-red-900 mt-1 tabular-nums">
            {stats.redCount}
          </div>
          <div className="text-[11px] text-red-700 mt-0.5 tabular-nums">
            En uzun: {stats.maxInReviewDays} gün
          </div>
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab("completed")}
          className={`gov-card p-3.5 rounded-2xl border text-left transition-all col-span-2 md:col-span-1 ${
            activeTab === "completed"
              ? "border-slate-700 bg-slate-50 ring-2 ring-slate-400/25"
              : "border-slate-200/80 hover:border-slate-400"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
              Sonuçlananlar
            </span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1 tabular-nums">
            {stats.completedCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Oran: %{stats.completionRate} · Ort. {stats.avgCompletionDays} gün
          </div>
        </button>
      </div>

      {/* Ana Kart: Sekmeler + Filtre Araç Çubuğu + Liste */}
      <div className="gov-card rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {/* Sekme Çubuğu */}
        <div className="px-3.5 py-2.5 sm:px-4 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleSelectTab("in_review")}
              className={`h-8.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-all ${
                activeTab === "in_review"
                  ? "bg-blue-600 text-white shadow-sm ring-2 ring-blue-300"
                  : "bg-white/10 text-slate-200 hover:bg-white/15"
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Aktif İncelemede</span>
              <span className="px-1.5 py-0.2 rounded bg-black/25 text-[11px] font-black tabular-nums">
                {stats.inReviewCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectTab("completed")}
              className={`h-8.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-all ${
                activeTab === "completed"
                  ? "bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-300"
                  : "bg-white/10 text-slate-200 hover:bg-white/15"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Sonuçlananlar</span>
              <span className="px-1.5 py-0.2 rounded bg-black/25 text-[11px] font-black tabular-nums">
                {stats.completedCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => handleSelectTab("all")}
              className={`h-8.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 transition-all ${
                activeTab === "all"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "bg-white/10 text-slate-200 hover:bg-white/15"
              }`}
            >
              <span>Tüm Başvurular</span>
              <span
                className={`px-1.5 py-0.2 rounded text-[11px] font-black tabular-nums ${
                  activeTab === "all"
                    ? "bg-slate-200 text-slate-900"
                    : "bg-black/25 text-white"
                }`}
              >
                {stats.totalCount}
              </span>
            </button>
          </div>

          <div className="text-xs font-bold text-slate-300 tabular-nums">
            Listelenen: <span className="text-white">{totalRecords}</span> kayıt
          </div>
        </div>

        {/* Arama, Sıralama ve Filtre Barı */}
        <div className="px-3.5 py-2.5 sm:px-4 bg-slate-50/90 border-b border-slate-200/80 space-y-2.5">
          <div className="flex flex-col xl:flex-row xl:items-center gap-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1 min-w-0">
              <select
                value={searchField}
                onChange={(e) => {
                  setSearchField(e.target.value as CimerSearchField);
                  setPage(1);
                }}
                aria-label="Arama alanı seçin"
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-400 text-xs font-extrabold text-slate-800 focus:outline-none focus:border-blue-600 shrink-0"
              >
                <option value="all">Tüm Alanlar</option>
                <option value="applicationNo">Başvuru No</option>
                <option value="tcNo">T.C. Kimlik No</option>
                <option value="applicantName">Adı Soyadı</option>
              </select>

              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder={
                    searchField === "applicationNo"
                      ? "CİMER Başvuru No ile ara (Örn: 2601234567)..."
                      : searchField === "tcNo"
                        ? "11 haneli T.C. Kimlik No ile ara..."
                        : searchField === "applicantName"
                          ? "Başvuran adı soyadı ile ara..."
                          : "Başvuru No, T.C. Kimlik No, ad soyad, konu veya not ile ara..."
                  }
                  className="w-full h-9 pl-9 pr-16 rounded-xl bg-white border border-slate-300 hover:border-blue-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm("")}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-slate-100 hover:bg-red-100 text-slate-600 hover:text-red-700 text-[11px] font-bold inline-flex items-center gap-0.5"
                  >
                    <X className="w-3 h-3" />
                    <span>Temizle</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex items-center gap-1.5 bg-white px-2 h-9 rounded-xl border border-slate-300 text-xs">
                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setPage(1);
                  }}
                  title="Başvuru tarihi başlangıç"
                  aria-label="Başvuru tarihi başlangıç"
                  className="text-xs font-semibold text-slate-700 focus:outline-none bg-transparent"
                />
                <span className="text-slate-400 font-bold">–</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setPage(1);
                  }}
                  title="Başvuru tarihi bitiş"
                  aria-label="Başvuru tarihi bitiş"
                  className="text-xs font-semibold text-slate-700 focus:outline-none bg-transparent"
                />
              </div>

              <div className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as CimerSortBy);
                    setPage(1);
                  }}
                  className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600"
                >
                  <option value="oldest_first">En Uzun Bekleyen (Acil Üstte)</option>
                  <option value="newest_first">En Yeni Başvuru</option>
                  <option value="completed_desc">Sonuçlanma Tarihi (Yeni → Eski)</option>
                  <option value="name_asc">Ad Soyad (A → Z)</option>
                  <option value="appno_asc">Başvuru No</option>
                </select>
              </div>

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600 tabular-nums"
              >
                <option value={25}>25 Kayıt</option>
                <option value={50}>50 Kayıt</option>
                <option value={100}>100 Kayıt</option>
                <option value={250}>250 Kayıt</option>
              </select>

              {(searchTerm ||
                searchField !== "all" ||
                slaFilter !== "all" ||
                firstResponseFilter !== "all" ||
                dateFrom ||
                dateTo ||
                confidentialOnly) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    setDebouncedSearch("");
                    setSearchField("all");
                    setSlaFilter("all");
                    setFirstResponseFilter("all");
                    setDateFrom("");
                    setDateTo("");
                    setConfidentialOnly(false);
                    setPage(1);
                  }}
                  className="h-9 px-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-extrabold inline-flex items-center gap-1 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Filtreleri Temizle</span>
                </button>
              )}
            </div>
          </div>

          {/* Alt Filtre Şeridi: SLA Renkleri & İlk Cevap Durumu */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {activeTab !== "completed" ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-extrabold text-slate-500 mr-1">
                  Süre Uyarısı:
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSlaFilter("all");
                    setPage(1);
                  }}
                  className={`h-7 px-2.5 rounded-lg text-xs font-extrabold transition-colors ${
                    slaFilter === "all"
                      ? "bg-slate-900 text-white"
                      : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Tümü
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSlaFilter(slaFilter === "green" ? "all" : "green");
                    setPage(1);
                  }}
                  className={`h-7 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition-colors ${
                    slaFilter === "green"
                      ? "bg-emerald-600 text-white"
                      : "bg-white text-emerald-800 border border-emerald-300 hover:bg-emerald-50"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-current" />
                  <span>0–10 Gün ({stats.greenCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSlaFilter(slaFilter === "amber" ? "all" : "amber");
                    setPage(1);
                  }}
                  className={`h-7 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition-colors ${
                    slaFilter === "amber"
                      ? "bg-amber-600 text-white"
                      : "bg-white text-amber-900 border border-amber-300 hover:bg-amber-50"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-current" />
                  <span>11–20 Gün ({stats.amberCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSlaFilter(slaFilter === "red" ? "all" : "red");
                    setPage(1);
                  }}
                  className={`h-7 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition-colors ${
                    slaFilter === "red"
                      ? "bg-red-600 text-white"
                      : "bg-white text-red-800 border border-red-300 hover:bg-red-50"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-current" />
                  <span>21+ Gün ({stats.redCount})</span>
                </button>
              </div>
            ) : (
              <div />
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-extrabold text-slate-500 mr-1">
                İlk Cevap:
              </span>
              <button
                type="button"
                onClick={() => {
                  setFirstResponseFilter("all");
                  setPage(1);
                }}
                className={`h-7 px-2.5 rounded-lg text-xs font-extrabold transition-colors ${
                  firstResponseFilter === "all"
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                }`}
              >
                Tümü
              </button>
              <button
                type="button"
                onClick={() => {
                  setFirstResponseFilter(
                    firstResponseFilter === "entered" ? "all" : "entered"
                  );
                  setPage(1);
                }}
                className={`h-7 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition-colors ${
                  firstResponseFilter === "entered"
                    ? "bg-teal-700 text-white"
                    : "bg-white text-teal-800 border border-teal-300 hover:bg-teal-50"
                }`}
              >
                <MessageSquareCheck className="w-3 h-3" />
                <span>
                  Girildi
                  {activeTab === "in_review"
                    ? ` (${stats.firstResponseEnteredCount})`
                    : ""}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFirstResponseFilter(
                    firstResponseFilter === "missing" ? "all" : "missing"
                  );
                  setPage(1);
                }}
                className={`h-7 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition-colors ${
                  firstResponseFilter === "missing"
                    ? "bg-rose-600 text-white"
                    : "bg-white text-rose-800 border border-rose-300 hover:bg-rose-50"
                }`}
              >
                <MessageSquareDashed className="w-3 h-3" />
                <span>
                  Girilmedi
                  {activeTab === "in_review"
                    ? ` (${stats.firstResponseMissingCount})`
                    : ""}
                </span>
              </button>
              {stats.confidentialCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setConfidentialOnly((prev) => !prev);
                    setPage(1);
                  }}
                  className={`h-7 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition-colors ${
                    confidentialOnly
                      ? "bg-purple-700 text-white"
                      : "bg-white text-purple-800 border border-purple-300 hover:bg-purple-50"
                  }`}
                >
                  <Shield className="w-3 h-3" />
                  <span>Gizlilik Kararlı ({stats.confidentialCount})</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Mobil Kart Görünümü */}
        <div className="md:hidden divide-y divide-slate-200">
          {loading ? (
            <div className="py-12 text-center text-slate-500 text-sm">
              CİMER başvuruları yükleniyor...
            </div>
          ) : applications.length === 0 ? (
            <div className="py-12 text-center text-slate-400 text-sm">
              Bu görünümde kayıtlı CİMER başvurusu bulunamadı.
            </div>
          ) : (
            applications.map((rec) => {
              const sla = getSlaBadgeMeta(rec.slaLevel);
              return (
                <div
                  key={`mob-${rec._id}`}
                  className={`relative p-3.5 pl-4 space-y-2.5 ${sla.rowBg || "bg-white"}`}
                >
                  <span
                    className={`absolute left-0 top-0 bottom-0 w-1.5 ${sla.barClass}`}
                    aria-hidden="true"
                  />
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1">
                        {getRecordAppNumbers(rec).map((num) => (
                          <span
                            key={num}
                            className="font-mono text-xs font-black text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md inline-block"
                          >
                            #{highlightMatch(num, debouncedSearch.replace(/^#+/, ""))}
                          </span>
                        ))}
                        {getRecordAppNumbers(rec).length > 1 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black inline-flex items-center gap-0.5">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            {getRecordAppNumbers(rec).length} Başvuru
                          </span>
                        )}
                        {(rec.relatedActiveApplications?.length || 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black">
                            +{rec.relatedActiveApplications?.length} diğer aktif
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        <span className="text-sm font-extrabold text-slate-900 uppercase">
                          {highlightMatch(getDisplayName(rec), debouncedSearch)}
                        </span>
                        {rec.hasConfidentialityOrder && (
                          <span className="px-1.5 py-0.5 rounded-md bg-purple-100 text-purple-900 border border-purple-300 text-[10px] font-black inline-flex items-center gap-0.5">
                            <Shield className="w-2.5 h-2.5" />
                            Gizlilik Kararı
                          </span>
                        )}
                        {rec.hasConfidentialityOrder && rec.canRevealConfidential && (
                          <button
                            type="button"
                            onClick={() => toggleReveal(rec._id)}
                            className="px-1.5 py-0.5 rounded-md bg-slate-100 hover:bg-purple-100 text-slate-700 hover:text-purple-900 border border-slate-300 text-[10px] font-bold inline-flex items-center gap-0.5"
                          >
                            {revealedIds[rec._id] ? (
                              <>
                                <EyeOff className="w-2.5 h-2.5" />
                                Gizle
                              </>
                            ) : (
                              <>
                                <Eye className="w-2.5 h-2.5" />
                                Göster
                              </>
                            )}
                          </button>
                        )}
                      </div>
                      {rec.tcNo && (
                        <div className="font-mono text-[11px] font-semibold text-slate-500">
                          TC: {highlightMatch(getDisplayTc(rec), debouncedSearch)}
                        </div>
                      )}
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-extrabold whitespace-nowrap tabular-nums ${sla.badgeClass}`}
                    >
                      <span className={`w-2 h-2 rounded-full ${sla.dotClass}`} />
                      {rec.waitingLabel}
                    </span>
                  </div>

                  {rec.subject && (
                    <div className="text-xs font-semibold text-slate-700 bg-white/80 rounded-lg border border-slate-200 px-2.5 py-1.5">
                      {highlightMatch(rec.subject, debouncedSearch)}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-slate-600 font-semibold tabular-nums">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      {formatDateDotTR(rec.applicationDate)}
                    </span>
                    <button
                      type="button"
                      onClick={() => openFirstRespModal(rec)}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-extrabold ${
                        rec.firstResponseEntered
                          ? "bg-teal-50 text-teal-800 border-teal-300"
                          : "bg-rose-50 text-rose-800 border-rose-300"
                      }`}
                    >
                      {rec.firstResponseEntered ? (
                        <>
                          <MessageSquareCheck className="w-3 h-3" />
                          İlk Cevap Girildi
                        </>
                      ) : (
                        <>
                          <MessageSquareDashed className="w-3 h-3" />
                          İlk Cevap Girilmedi
                        </>
                      )}
                    </button>
                  </div>

                  <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {rec.status === "in_review" ? (
                        <button
                          type="button"
                          onClick={() => openCompleteModal(rec)}
                          className="h-8 px-2.5 rounded-lg bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Sonuçlandır
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleReopen(rec)}
                          className="h-8 px-2.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Tekrar Aç
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {(!rec.hasConfidentialityOrder || rec.canRevealConfidential) && (
                        <button
                          type="button"
                          onClick={() => openEditModal(rec)}
                          className="p-2 rounded-lg bg-blue-50 text-blue-700"
                          aria-label="Düzenle"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canDeleteRecord(rec) && (
                        <button
                          type="button"
                          onClick={() => handleDelete(rec)}
                          className="p-2 rounded-lg bg-red-50 text-red-600"
                          aria-label="Sil"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Masaüstü Kurumsal Tablo */}
        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-800 text-white text-[11px] font-extrabold uppercase tracking-wider">
                <th className="py-2.5 px-3 w-[160px]">Başvuru No</th>
                <th className="py-2.5 px-3">Başvuran Bilgileri</th>
                <th className="py-2.5 px-3">Konu / Açıklama</th>
                <th className="py-2.5 px-3 w-[170px]">İlk Cevap Durumu</th>
                <th className="py-2.5 px-3 w-[175px]">İnceleme Süresi / Durum</th>
                <th className="py-2.5 px-3 text-right w-[210px]">İşlemler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2">
                      <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                      <span>CİMER başvuruları yükleniyor...</span>
                    </div>
                  </td>
                </tr>
              ) : applications.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    Bu görünümde kayıtlı CİMER başvurusu bulunamadı.
                  </td>
                </tr>
              ) : (
                applications.map((rec, idx) => {
                  const sla = getSlaBadgeMeta(rec.slaLevel);
                  const isExpanded = Boolean(expandedIds[rec._id]);
                  const hasDetails = Boolean(
                    rec.notes ||
                      rec.address ||
                      rec.firstResponseNote ||
                      rec.resultSummary
                  );
                  return (
                    <Fragment key={rec._id}>
                      <tr
                        className={`${
                          sla.rowBg || (idx % 2 === 1 ? "bg-slate-50/90" : "bg-white")
                        } hover:bg-blue-50/50 transition-colors`}
                      >
                        {/* Başvuru No + Sol Renk Şeridi */}
                        <td className="py-3 px-3 align-middle relative pl-4">
                          <span
                            className={`absolute left-0 top-0 bottom-0 w-1.5 ${sla.barClass}`}
                            aria-hidden="true"
                          />
                          <div className="flex flex-col items-start gap-1">
                            {getRecordAppNumbers(rec).map((num) => (
                              <span
                                key={num}
                                className="font-mono text-xs font-black text-blue-800 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-lg inline-block tabular-nums"
                              >
                                #{highlightMatch(num, debouncedSearch.replace(/^#+/, ""))}
                              </span>
                            ))}
                            {getRecordAppNumbers(rec).length > 1 && (
                              <span
                                className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black inline-flex items-center gap-0.5"
                                title="Bu kayıtta birden fazla CİMER başvuru numarası takip edilmektedir"
                              >
                                <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                                <span>{getRecordAppNumbers(rec).length} Başvuru</span>
                              </span>
                            )}
                            {(rec.relatedActiveApplications?.length || 0) > 0 && (
                              <span
                                className="px-1.5 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-black"
                                title="Bu vatandaşın aktif incelemede olan başka CİMER kayıtları da mevcuttur"
                              >
                                +{rec.relatedActiveApplications?.length} diğer aktif
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-500 mt-1 flex items-center gap-1 tabular-nums">
                            <Calendar className="w-3 h-3 text-slate-400" />
                            <span>{formatDateDotTR(rec.applicationDate)}</span>
                          </div>
                        </td>

                        {/* Başvuran */}
                        <td className="py-3 px-3 align-middle">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-extrabold text-slate-900 uppercase">
                              {highlightMatch(getDisplayName(rec), debouncedSearch)}
                            </span>
                            {rec.hasConfidentialityOrder && (
                              <span
                                className="px-1.5 py-0.5 rounded-md bg-purple-100 text-purple-900 border border-purple-300 text-[10px] font-black inline-flex items-center gap-0.5"
                                title="Çıktılarda adı soyadı baş harfleriyle ve T.C. kısmi maskeli olarak basılır"
                              >
                                <Shield className="w-2.5 h-2.5 shrink-0" />
                                <span>Gizlilik Kararı</span>
                              </span>
                            )}
                            {rec.hasConfidentialityOrder && rec.canRevealConfidential && (
                              <button
                                type="button"
                                onClick={() => toggleReveal(rec._id)}
                                className="px-1.5 py-0.5 rounded-md bg-slate-100 hover:bg-purple-100 text-slate-700 hover:text-purple-900 border border-slate-300 text-[10px] font-bold inline-flex items-center gap-0.5 transition-colors"
                                title={
                                  revealedIds[rec._id]
                                    ? "Bilgileri tekrar maskele"
                                    : "Yetkili görüntüleme: gerçek adı ve T.C. göster"
                                }
                              >
                                {revealedIds[rec._id] ? (
                                  <>
                                    <EyeOff className="w-2.5 h-2.5" />
                                    <span>Gizle</span>
                                  </>
                                ) : (
                                  <>
                                    <Eye className="w-2.5 h-2.5" />
                                    <span>Göster</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-600 font-mono tabular-nums">
                            {rec.tcNo && (
                              <span>
                                TC: {highlightMatch(getDisplayTc(rec), debouncedSearch)}
                              </span>
                            )}
                            {rec.phone && (!rec.hasConfidentialityOrder || (rec.canRevealConfidential && revealedIds[rec._id])) && (
                              <span className="inline-flex items-center gap-0.5">
                                <Phone className="w-3 h-3 text-slate-400" />
                                {formatTurkishPhone(rec.phone)}
                              </span>
                            )}
                          </div>
                          {rec.address && (!rec.hasConfidentialityOrder || (rec.canRevealConfidential && revealedIds[rec._id])) && (
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[260px] flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{rec.address}</span>
                            </div>
                          )}
                        </td>

                        {/* Konu */}
                        <td className="py-3 px-3 align-middle max-w-[280px]">
                          <div className="text-xs font-semibold text-slate-800 line-clamp-2">
                            {rec.subject
                              ? highlightMatch(rec.subject, debouncedSearch)
                              : <span className="text-slate-400 italic">Konu belirtilmemiş</span>}
                          </div>
                          {hasDetails && (
                            <button
                              type="button"
                              onClick={() => toggleExpand(rec._id)}
                              className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-extrabold text-blue-700 hover:underline"
                            >
                              <span>{isExpanded ? "Notları Gizle" : "Detay / Notlar"}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          )}
                        </td>

                        {/* İlk Cevap */}
                        <td className="py-3 px-3 align-middle">
                          <button
                            type="button"
                            onClick={() => openFirstRespModal(rec)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-extrabold transition-all hover:shadow-2xs ${
                              rec.firstResponseEntered
                                ? "bg-teal-50 text-teal-800 border-teal-300 hover:bg-teal-100"
                                : "bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100"
                            }`}
                            title="İlk cevap durumunu güncellemek için tıklayın"
                          >
                            {rec.firstResponseEntered ? (
                              <MessageSquareCheck className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <MessageSquareDashed className="w-3.5 h-3.5 shrink-0" />
                            )}
                            <span>
                              {rec.firstResponseEntered
                                ? "İlk Cevap Girildi"
                                : "İlk Cevap Girilmedi"}
                            </span>
                          </button>
                          {rec.firstResponseEntered && rec.firstResponseDate && (
                            <div className="text-[10.5px] font-mono text-teal-700 mt-1 tabular-nums">
                              {formatDateDotTR(rec.firstResponseDate)}
                            </div>
                          )}
                        </td>

                        {/* İnceleme Süresi / Durum */}
                        <td className="py-3 px-3 align-middle">
                          <div
                            className={`inline-flex flex-col px-2.5 py-1 rounded-xl border ${sla.badgeClass}`}
                          >
                            <div className="inline-flex items-center gap-1.5 text-xs font-black tabular-nums">
                              <span
                                className={`w-2 h-2 rounded-full shrink-0 ${sla.dotClass}`}
                              />
                              <span>{rec.waitingLabel}</span>
                            </div>
                            <span className="text-[10px] font-extrabold uppercase tracking-wider opacity-85">
                              {sla.label}
                            </span>
                          </div>
                          {rec.status === "completed" && rec.completedAt && (
                            <div className="text-[10.5px] font-mono text-slate-500 mt-1 tabular-nums">
                              Kapanış: {formatDateDotTR(rec.completedAt)}
                            </div>
                          )}
                        </td>

                        {/* İşlemler */}
                        <td className="py-3 px-3 align-middle text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {rec.status === "in_review" ? (
                              <button
                                type="button"
                                onClick={() => openCompleteModal(rec)}
                                className="h-7.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
                                title="Başvuruyu sonuçlandır"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Sonuçlandır</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleReopen(rec)}
                                className="h-7.5 px-2.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
                                title="Tekrar incelemeye al"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>Tekrar Aç</span>
                              </button>
                            )}
                            {(!rec.hasConfidentialityOrder || rec.canRevealConfidential) && (
                              <button
                                type="button"
                                onClick={() => openEditModal(rec)}
                                className="w-7.5 h-7.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 inline-flex items-center justify-center transition-colors"
                                title="Düzenle"
                                aria-label="Düzenle"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDeleteRecord(rec) && (
                              <button
                                type="button"
                                onClick={() => handleDelete(rec)}
                                className="w-7.5 h-7.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200/80 inline-flex items-center justify-center transition-colors"
                                title="Sil"
                                aria-label="Sil"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr
                          key={`${rec._id}-detail`}
                          className="bg-slate-50/90 border-b border-slate-200"
                        >
                          <td colSpan={6} className="px-6 py-3">
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                              <div className="p-3 rounded-xl bg-white border border-slate-200">
                                <div className="text-[10.5px] font-black uppercase text-slate-500 mb-1">
                                  İnceleme Notları
                                </div>
                                <div className="text-slate-800 whitespace-pre-wrap">
                                  {rec.notes || (
                                    <span className="text-slate-400 italic">
                                      Not girilmemiş
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="p-3 rounded-xl bg-white border border-teal-200">
                                <div className="text-[10.5px] font-black uppercase text-teal-700 mb-1">
                                  İlk Cevap Bilgisi
                                </div>
                                {rec.firstResponseEntered ? (
                                  <div className="space-y-1 text-slate-800">
                                    <div className="font-bold text-teal-800">
                                      {formatDateDotTR(rec.firstResponseDate)}{" "}
                                      {rec.firstResponseBy?.name
                                        ? `• ${formatStaffDisplayName(
                                            rec.firstResponseBy.name,
                                            rec.firstResponseBy.role,
                                            rec.firstResponseBy.email
                                          )}`
                                        : ""}
                                    </div>
                                    <div className="whitespace-pre-wrap">
                                      {rec.firstResponseNote || "Açıklama girilmemiş"}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="text-rose-700 font-semibold">
                                    Henüz ilk cevap girilmemiş.
                                  </div>
                                )}
                              </div>
                              <div className="p-3 rounded-xl bg-white border border-emerald-200">
                                <div className="text-[10.5px] font-black uppercase text-emerald-700 mb-1">
                                  Sonuç / Kapanış Özeti
                                </div>
                                {rec.status === "completed" ? (
                                  <div className="space-y-1 text-slate-800">
                                    <div className="font-bold text-emerald-800">
                                      {formatDateDotTR(rec.completedAt)}{" "}
                                      {rec.completedBy?.name
                                        ? `• ${formatStaffDisplayName(
                                            rec.completedBy.name,
                                            rec.completedBy.role,
                                            rec.completedBy.email
                                          )}`
                                        : ""}
                                    </div>
                                    <div className="whitespace-pre-wrap">
                                      {rec.resultSummary || "Sonuç özeti girilmemiş"}
                                    </div>
                                  </div>
                                ) : (
                                  <div className="text-slate-400 italic">
                                    Başvuru henüz sonuçlandırılmadı.
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <UserIcon className="w-3 h-3" />
                                Kaydeden:{" "}
                                <strong className="text-slate-700">
                                  {formatStaffDisplayName(
                                    rec.createdBy?.name,
                                    rec.createdBy?.role,
                                    rec.createdBy?.email,
                                    "-"
                                  )}
                                </strong>
                              </span>
                              {rec.address &&
                                (!rec.hasConfidentialityOrder ||
                                  (rec.canRevealConfidential && revealedIds[rec._id])) && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="w-3 h-3" />
                                    {rec.address}
                                  </span>
                                )}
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
        </div>

        {/* Sayfalama */}
        {totalRecords > 0 && (
          <div className="px-4 py-3 border-t border-slate-200/80 bg-slate-50/70">
            <PaginationControls
              currentPage={page}
              totalPages={totalPages}
              totalRecords={totalRecords}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          </div>
        )}
      </div>

      {/* Modal 1: Yeni CİMER Başvurusu / Düzenle */}
      {isFormModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 overflow-y-auto"
        >
          <form
            onSubmit={handleSaveForm}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto"
          >
            <div className="px-5 py-4 bg-gradient-to-r from-[#0b192c] to-blue-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Landmark className="w-5 h-5 text-blue-200" />
                <div>
                  <h2 className="text-sm sm:text-base font-extrabold">
                    {editingRecord
                      ? `CİMER Başvurusunu Düzenle (#${editingRecord.applicationNo})`
                      : "Yeni CİMER Başvurusu Kaydet"}
                  </h2>
                  <p className="text-[11px] text-blue-200">
                    Başvuru numarası tekildir; süre uyarıları başvuru tarihinden itibaren otomatik hesaplanır.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingForm}
                onClick={() => setIsFormModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs sm:text-sm max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-extrabold text-slate-700">
                      CİMER Başvuru Numarası / Numaraları *
                    </label>
                    {formState.applicationNumbers.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200 text-[10.5px] font-black tabular-nums">
                        {formState.applicationNumbers.length} Başvuru No
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={formState.applicationNoDraft}
                      onChange={(e) =>
                        setFormState((p) => ({
                          ...p,
                          applicationNoDraft: e.target.value.toLocaleUpperCase("tr-TR"),
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddDraftAppNumbers();
                        }
                      }}
                      placeholder="Örn: 2601234567 (virgül/boşluk ile çoklu yapıştırılabilir)"
                      className="flex-1 h-9.5 px-3 rounded-xl border border-slate-300 font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                    />
                    <button
                      type="button"
                      onClick={handleAddDraftAppNumbers}
                      className="h-9.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Ekle</span>
                    </button>
                  </div>
                  {formState.applicationNumbers.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {formState.applicationNumbers.map((num, idx) => (
                        <span
                          key={num}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-900 border border-blue-200 font-mono text-xs font-black"
                        >
                          <span>#{num}</span>
                          {idx === 0 && formState.applicationNumbers.length > 1 && (
                            <span className="text-[9.5px] font-sans font-bold text-blue-600">
                              (Ana)
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRemoveAppNumber(num)}
                            aria-label={`${num} numarasını kaldır`}
                            className="ml-0.5 p-0.5 rounded hover:bg-red-100 text-blue-700 hover:text-red-700 transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="mt-1 text-[10.5px] text-slate-500">
                    Aynı vatandaşın birden fazla başvurusu varsa tek tek ekleyebilir veya virgül/boşlukla ayırarak yapıştırıp <strong>Ekle</strong>&apos;ye basabilirsiniz.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    Başvuru Tarihi *
                  </label>
                  <input
                    type="date"
                    required
                    value={formState.applicationDate}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        applicationDate: e.target.value,
                      }))
                    }
                    className="w-full h-9.5 px-3 rounded-xl border border-slate-300 font-semibold text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    Başvuran Adı Soyadı *{" "}
                    <span className="text-[10px] font-normal text-slate-400">
                      (Ad + T.C. yapıştırılabilir)
                    </span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.applicantName}
                    onPaste={handleApplicantNamePaste}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        applicantName: e.target.value,
                      }))
                    }
                    placeholder="Örn: AHMET YILMAZ"
                    className="w-full h-9.5 px-3 rounded-xl border border-slate-300 font-bold uppercase text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    T.C. Kimlik No
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={11}
                    value={formState.tcNo}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        tcNo: e.target.value.replace(/\D/g, "").slice(0, 11),
                      }))
                    }
                    placeholder="11 haneli T.C. No"
                    className="w-full h-9.5 px-3 rounded-xl border border-slate-300 font-mono font-semibold text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    Telefon Numarası
                  </label>
                  <input
                    type="text"
                    inputMode="tel"
                    value={formState.phone}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        phone: formatTurkishPhone(e.target.value),
                      }))
                    }
                    placeholder="0 5XX XXX XX XX"
                    className="w-full h-9.5 px-3 rounded-xl border border-slate-300 font-mono font-semibold text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-extrabold text-slate-700 mb-1">
                    Adres
                  </label>
                  <input
                    type="text"
                    value={formState.address}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, address: e.target.value }))
                    }
                    placeholder="Mahalle, sokak, kapı no..."
                    className="w-full h-9.5 px-3 rounded-xl border border-slate-300 font-medium text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Başvuru Konusu / Talep Özeti
                </label>
                <input
                  type="text"
                  value={formState.subject}
                  onChange={(e) =>
                    setFormState((p) => ({ ...p, subject: e.target.value }))
                  }
                  placeholder="Örn: Sosyal yardım talebi incelemesi"
                  className="w-full h-9.5 px-3 rounded-xl border border-slate-300 font-medium text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  İnceleme Notları
                </label>
                <textarea
                  rows={2}
                  value={formState.notes}
                  onChange={(e) =>
                    setFormState((p) => ({ ...p, notes: e.target.value }))
                  }
                  placeholder="Süreçle ilgili takip notları..."
                  className="w-full p-3 rounded-xl border border-slate-300 font-medium text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              {/* Gizlilik Kararı Bölümü */}
              <div className="p-3.5 rounded-xl border border-purple-200 bg-purple-50/60 space-y-2">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.hasConfidentialityOrder}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        hasConfidentialityOrder: e.target.checked,
                      }))
                    }
                    className="mt-0.5 w-4 h-4 rounded border-purple-400 text-purple-700 focus:ring-purple-500"
                  />
                  <div className="space-y-0.5">
                    <span className="text-xs font-extrabold text-purple-950 inline-flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-purple-700" />
                      Gizlilik Kararı Bulunmaktadır (Ad Soyad ve T.C. Maskele)
                    </span>
                    <p className="text-[11px] text-purple-900/90 leading-snug">
                      İşaretlendiğinde ekranda maskeli görünür (yetkililer &ldquo;Göster&rdquo; ile açabilir); Yazdır ve Excel çıktılarında <strong>her zaman</strong> baş harfleri ve kısmi T.C. ile yer alır.
                    </p>
                  </div>
                </label>
                {formState.hasConfidentialityOrder && (
                  <div className="ml-6 px-2.5 py-1.5 rounded-lg bg-white border border-purple-200 text-[11px] font-mono text-purple-950">
                    <span className="font-sans font-bold text-purple-700 mr-1.5">
                      Çıktı Önizleme:
                    </span>
                    <strong>{maskNameToInitials(formState.applicantName) || "A. Y."}</strong>
                    {formState.tcNo ? ` • ${maskTcPartial(formState.tcNo)}` : ""}
                  </div>
                )}
              </div>

              {/* İlk Cevap Bölümü */}
              <div className="p-3.5 rounded-xl border border-teal-200 bg-teal-50/50 space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.firstResponseEntered}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        firstResponseEntered: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span className="text-xs font-extrabold text-teal-950">
                    İlk cevap sisteme girildi
                  </span>
                </label>
                {formState.firstResponseEntered && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-teal-900 mb-1">
                        İlk Cevap Tarihi
                      </label>
                      <input
                        type="date"
                        value={formState.firstResponseDate}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            firstResponseDate: e.target.value,
                          }))
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-teal-300 bg-white text-xs font-semibold"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-teal-900 mb-1">
                        İlk Cevap Notu / Özeti
                      </label>
                      <input
                        type="text"
                        value={formState.firstResponseNote}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            firstResponseNote: e.target.value,
                          }))
                        }
                        placeholder="Örn: Başvuru incelemeye alındı bilgisi girildi"
                        className="w-full h-9 px-2.5 rounded-lg border border-teal-300 bg-white text-xs font-medium"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Durum */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-extrabold text-slate-700 mr-1">
                    Başvuru Durumu:
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState((p) => ({ ...p, status: "in_review" }))
                    }
                    className={`h-8 px-3 rounded-lg text-xs font-extrabold border transition-colors ${
                      formState.status === "in_review"
                        ? "bg-blue-600 text-white border-blue-600"
                        : "bg-white text-slate-700 border-slate-300"
                    }`}
                  >
                    İnceleme Sürecinde
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setFormState((p) => ({ ...p, status: "completed" }))
                    }
                    className={`h-8 px-3 rounded-lg text-xs font-extrabold border transition-colors ${
                      formState.status === "completed"
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-white text-slate-700 border-slate-300"
                    }`}
                  >
                    Sonuçlandı
                  </button>
                </div>

                {formState.status === "completed" && (
                  <div className="space-y-2.5">
                    {(formState.applicationNumbers.length > 1 ||
                      (editingRecord?.relatedActiveApplications?.length || 0) > 0) && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div className="leading-snug">
                          <strong>Dikkat:</strong> Bu vatandaşın birden fazla başvurusu bulunuyor
                          {formState.applicationNumbers.length > 1
                            ? ` (bu kayıtta ${formState.applicationNumbers.length} adet başvuru no)`
                            : ""}
                          {(editingRecord?.relatedActiveApplications?.length || 0) > 0
                            ? ` ve aktif incelemede ${editingRecord?.relatedActiveApplications?.length} adet başka kaydı mevcut`
                            : ""}
                          . Sonuçlandırmadan önce tüm başvuru numaralarını kontrol ediniz.
                        </div>
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Sonuçlanma Tarihi
                      </label>
                      <input
                        type="date"
                        value={formState.completedAt}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            completedAt: e.target.value,
                          }))
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Sonuç / Nihai Cevap Özeti
                      </label>
                      <input
                        type="text"
                        value={formState.resultSummary}
                        onChange={(e) =>
                          setFormState((p) => ({
                            ...p,
                            resultSummary: e.target.value,
                          }))
                        }
                        placeholder="Örn: Vakıf Mütevelli Heyeti kararı ile sonuçlandırıldı"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                      />
                    </div>
                  </div>
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingForm}
                onClick={() => setIsFormModalOpen(false)}
                className="h-9.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                disabled={savingForm}
                className="h-9.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-sm disabled:opacity-50"
              >
                {savingForm
                  ? "Kaydediliyor..."
                  : editingRecord
                    ? "Değişiklikleri Kaydet"
                    : "Başvuruyu Kaydet"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal 2: Başvuruyu Sonuçlandır */}
      {completeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
        >
          <form
            onSubmit={handleConfirmComplete}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-4 bg-gradient-to-r from-emerald-700 to-teal-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-extrabold">Başvuruyu Sonuçlandır</h3>
                  <p className="text-[11px] text-emerald-100 font-mono">
                    #{completeTarget.applicationNo} • {getDisplayName(completeTarget)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingComplete}
                onClick={() => setCompleteTarget(null)}
                className="p-1.5 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs sm:text-sm">
              {(() => {
                const targetNums = getRecordAppNumbers(completeTarget);
                const related = completeTarget.relatedActiveApplications || [];
                const isMulti = targetNums.length > 1 || related.length > 0;
                if (!isMulti) return null;
                return (
                  <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-2.5">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-xs sm:text-sm font-black text-red-900">
                          Dikkat: Bu Vatandaşın Birden Fazla Başvurusu Bulunuyor!
                        </h4>
                        <p className="text-[11px] text-amber-900 mt-0.5 leading-snug">
                          Hiçbir başvurunun cevapsız kalmaması için lütfen aşağıdaki tüm başvuru numaralarını CİMER üzerinde kontrol ediniz.
                        </p>
                      </div>
                    </div>

                    {targetNums.length > 1 && (
                      <div className="bg-white/90 rounded-lg border border-amber-200 p-2.5">
                        <div className="text-[10.5px] font-extrabold uppercase text-amber-900 mb-1.5">
                          Bu kayıttaki başvuru numaraları ({targetNums.length} adet):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {targetNums.map((num) => (
                            <span
                              key={num}
                              className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-900 border border-blue-200 font-mono text-[11px] font-black"
                            >
                              #{num}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {related.length > 0 && (
                      <div className="bg-white/90 rounded-lg border border-rose-200 p-2.5">
                        <div className="text-[10.5px] font-extrabold uppercase text-rose-800 mb-1.5">
                          Aynı vatandaşın aktif incelemedeki diğer kayıtları ({related.length} kayıt):
                        </div>
                        <ul className="space-y-1">
                          {related.map((rel) => (
                            <li
                              key={rel._id}
                              className="text-[11px] font-semibold text-slate-800 flex flex-wrap items-center justify-between gap-1"
                            >
                              <span className="font-mono font-bold text-rose-800">
                                #{(rel.applicationNumbers || [rel.applicationNo]).join(", #")}
                              </span>
                              <span className="text-[10.5px] text-slate-500 tabular-nums">
                                {formatDateDotTR(rel.applicationDate)} ({rel.elapsedDays} gün)
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <label className="flex items-start gap-2 pt-0.5 cursor-pointer text-[11px] font-extrabold text-red-950">
                      <input
                        type="checkbox"
                        checked={completeMultiConfirmed}
                        onChange={(e) => setCompleteMultiConfirmed(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded border-amber-500 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>
                        Bu vatandaşa ait tüm başvuru numaralarını kontrol ettim, sonuçlandırmayı onaylıyorum.
                      </span>
                    </label>
                  </div>
                );
              })()}
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Sonuçlanma Tarihi
                </label>
                <input
                  type="date"
                  required
                  value={completeDate}
                  onChange={(e) => setCompleteDate(e.target.value)}
                  className="w-full h-9.5 px-3 rounded-xl border border-slate-300 font-semibold focus:outline-none focus:border-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  Sonuç / Nihai Cevap Özeti
                </label>
                <textarea
                  rows={3}
                  value={completeSummary}
                  onChange={(e) => setCompleteSummary(e.target.value)}
                  placeholder="Başvurunun nasıl sonuçlandığını kısaca yazınız..."
                  className="w-full p-3 rounded-xl border border-slate-300 font-medium focus:outline-none focus:border-emerald-600"
                />
              </div>
              {!completeTarget.firstResponseEntered && (
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-teal-50 border border-teal-200 cursor-pointer text-xs font-bold text-teal-900">
                  <input
                    type="checkbox"
                    checked={completeMarkFirstResp}
                    onChange={(e) => setCompleteMarkFirstResp(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-teal-600"
                  />
                  <span>İlk cevap da girildi olarak işaretle</span>
                </label>
              )}
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingComplete}
                  onClick={() => setCompleteTarget(null)}
                  className="h-9 px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={
                    savingComplete ||
                    ((getRecordAppNumbers(completeTarget).length > 1 ||
                      (completeTarget.relatedActiveApplications?.length || 0) > 0) &&
                      !completeMultiConfirmed)
                  }
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {savingComplete ? "Kaydediliyor..." : "Sonuçlandır"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal 3: İlk Cevap Güncelleme */}
      {firstRespTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
        >
          <form
            onSubmit={handleSaveFirstResponse}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="px-5 py-4 bg-gradient-to-r from-teal-700 to-cyan-800 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <MessageSquareCheck className="w-5 h-5" />
                <div>
                  <h3 className="text-sm font-extrabold">İlk Cevap Durumu</h3>
                  <p className="text-[11px] text-teal-100 font-mono">
                    #{firstRespTarget.applicationNo} •{" "}
                    {getDisplayName(firstRespTarget)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingFirstResp}
                onClick={() => setFirstRespTarget(null)}
                className="p-1.5 rounded-lg hover:bg-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs sm:text-sm">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setFirstRespEntered(true)}
                  className={`p-3 rounded-xl border font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition-colors ${
                    firstRespEntered
                      ? "bg-teal-600 text-white border-teal-600"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  <MessageSquareCheck className="w-4 h-4" />
                  <span>Girildi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFirstRespEntered(false)}
                  className={`p-3 rounded-xl border font-extrabold text-xs inline-flex items-center justify-center gap-1.5 transition-colors ${
                    !firstRespEntered
                      ? "bg-rose-600 text-white border-rose-600"
                      : "bg-white text-slate-700 border-slate-300"
                  }`}
                >
                  <MessageSquareDashed className="w-4 h-4" />
                  <span>Girilmedi</span>
                </button>
              </div>

              {firstRespEntered && (
                <>
                  <div>
                    <label className="block text-xs font-extrabold text-slate-700 mb-1">
                      İlk Cevap Tarihi
                    </label>
                    <input
                      type="date"
                      value={firstRespDate}
                      onChange={(e) => setFirstRespDate(e.target.value)}
                      className="w-full h-9.5 px-3 rounded-xl border border-slate-300 font-semibold focus:outline-none focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-extrabold text-slate-700 mb-1">
                      İlk Cevap Açıklaması / Notu
                    </label>
                    <textarea
                      rows={3}
                      value={firstRespNote}
                      onChange={(e) => setFirstRespNote(e.target.value)}
                      placeholder="Girilen ilk cevaba ilişkin kısa not..."
                      className="w-full p-3 rounded-xl border border-slate-300 font-medium focus:outline-none focus:border-teal-600"
                    />
                  </div>
                </>
              )}

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={savingFirstResp}
                  onClick={() => setFirstRespTarget(null)}
                  className="h-9 px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={savingFirstResp}
                  className="h-9 px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold disabled:opacity-50"
                >
                  {savingFirstResp ? "Kaydediliyor..." : "Kaydet"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Onay Diyaloğu */}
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
