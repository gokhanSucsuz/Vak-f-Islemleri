"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  ClipboardCheck,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Search,
  X,
  FileText,
  FilePlus2,
  FileCheck2,
  User as UserIcon,
  Users,
  Phone,
  MapPin,
  Calendar,
  Download,
  FileSpreadsheet,
  Plus,
  Edit3,
  Trash2,
  Eye,
  BarChart3,
  SlidersHorizontal,
  Printer,
  RotateCcw,
  Lock,
} from "lucide-react";
import ModernConfirmDialog, { DialogType } from "@/components/ModernConfirmDialog";
import PaginationControls from "@/components/PaginationControls";
import {
  formatStaffDisplayName,
  formatStaffDisplayTitle,
} from "@/lib/staffIdentity";
import {
  extractAndCleanTC,
  extractNeighborhoodAndAddress,
} from "@/lib/turkish";

type ReviewTab = "pending" | "reviewed" | "all" | "istatistik";
type ReviewSortBy =
  | "oldest_first"
  | "wait_desc"
  | "newest_first"
  | "reviewed_desc"
  | "name_asc"
  | "name_desc";

interface StaffRef {
  _id?: string;
  name?: string;
  email?: string;
  role?: string;
  title?: string;
}

interface PetitionReviewRecord {
  _id: string;
  sourcePetitionId: string | null;
  petitionType: "detayli" | "matbu";
  citizenName: string;
  tcNo: string;
  phone?: string;
  neighborhood?: string;
  address?: string;
  subject?: string;
  requestedAidType?: string;
  petitionSummary?: string;
  petitionCreatedAt?: string;
  petitionCreatedBy?: StaffRef | null;
  transferredBy?: StaffRef | null;
  transferredAt: string;
  status: "pending" | "reviewed";
  reviewedBy?: StaffRef | null;
  reviewedAt?: string | null;
  reviewNotes?: string;
  waitingDays: number;
  waitingLabel: string;
  urgencyLevel: "normal" | "warning" | "urgent" | "completed";
  createdAt: string;
  updatedAt: string;
}

interface ReviewStats {
  totalCount: number;
  pendingCount: number;
  reviewedCount: number;
  overdue7Count: number;
  overdue15Count: number;
  detayliCount: number;
  matbuCount: number;
  pendingDetayliCount: number;
  pendingMatbuCount: number;
  reviewedDetayliCount: number;
  reviewedMatbuCount: number;
  avgPendingWaitDays: number;
  maxPendingWaitDays: number;
  avgReviewTurnaroundDays: number;
  completionRate: number;
  waitBuckets: {
    days0to2: number;
    days3to7: number;
    days8to14: number;
    days15plus: number;
  };
  staffBreakdown: Array<{
    userId: string;
    name: string;
    email: string;
    role?: string;
    transferredCount: number;
    reviewedCount: number;
    pendingTransferredCount: number;
    avgReviewDays: number;
  }>;
}

function formatDateDotTR(dateInput: Date | string | undefined | null): string {
  if (!dateInput) return "-";
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return "-";
  return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(
    2,
    "0"
  )}.${d.getFullYear()}`;
}

function toInputDateValue(dateInput: Date | string | undefined | null): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  const valid = isNaN(d.getTime()) ? new Date() : d;
  return `${valid.getFullYear()}-${String(valid.getMonth() + 1).padStart(2, "0")}-${String(
    valid.getDate()
  ).padStart(2, "0")}`;
}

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

function sanitizeAddressDisplay(rawAddress: string | undefined | null): string {
  if (!rawAddress) return "";
  return String(rawAddress)
    .replace(/[\u00a0\u2003\u2002]/g, " ")
    .replace(
      /(?:^|[\s,|;/•-])(?:CEP\s*)?(?:TELEFON(?:U|\s*NO|\s*NUMARASI)?|TEL(?:\s*NO)?|GSM|[İI]LET[İI]Ş[İI]M(?:\s*NO)?)\s*[:.]?\s*(?:\+?90|0)?\s*[2-9]?\d{0,2}[\s.-]*\d{0,3}[\s.-]*\d{0,2}[\s.-]*\d{0,2}/gi,
      " "
    )
    .replace(
      /(?:\+?90\s*|0\s*)?5\d{2}[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}|\b0\s*[2348]\d{2}[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}\b/g,
      " "
    )
    .replace(/\s+(?:ADI\s*SOYADI|AD\s*SOYAD|T\.?\s*C\.?\s*KİMLİK|[İI]MZA)\s*:[\s\S]*$/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;|:/-]+|[\s,;|:/-]+$/g, "")
    .trim();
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

export default function PetitionReviewsPage() {
  const { data: session } = useSession();
  const currentUserId = (session?.user as any)?.id || "";
  const currentUserRole = (session?.user as any)?.role || "";
  const isSuperAdmin =
    String(currentUserRole || "").trim().toLowerCase() === "superadmin";

  // Sekme & Filtre Durumları (Varsayılan: İnceleme Bekleyenler, En Erken Eklenen Üstte)
  const [activeTab, setActiveTab] = useState<ReviewTab>("pending");
  const [quickStatusFilter, setQuickStatusFilter] = useState<
    "all" | "pending" | "reviewed" | "overdue7"
  >("pending");
  const [typeFilter, setTypeFilter] = useState<"all" | "detayli" | "matbu">("all");
  const [staffFilter, setStaffFilter] = useState<string>("all");
  const [dateFrom, setDateFrom] = useState<string>("");
  const [dateTo, setDateTo] = useState<string>("");
  const [sortBy, setSortBy] = useState<ReviewSortBy>("oldest_first");
  const [searchTerm, setSearchTerm] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");

  // Liste & Sayfalama
  const [reviews, setReviews] = useState<PetitionReviewRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalRecords, setTotalRecords] = useState<number>(0);
  const [exportingReport, setExportingReport] = useState<"pdf" | "excel" | null>(null);

  const [stats, setStats] = useState<ReviewStats>({
    totalCount: 0,
    pendingCount: 0,
    reviewedCount: 0,
    overdue7Count: 0,
    overdue15Count: 0,
    detayliCount: 0,
    matbuCount: 0,
    pendingDetayliCount: 0,
    pendingMatbuCount: 0,
    reviewedDetayliCount: 0,
    reviewedMatbuCount: 0,
    avgPendingWaitDays: 0,
    maxPendingWaitDays: 0,
    avgReviewTurnaroundDays: 0,
    completionRate: 0,
    waitBuckets: {
      days0to2: 0,
      days3to7: 0,
      days8to14: 0,
      days15plus: 0,
    },
    staffBreakdown: [],
  });

  // İnceleme Tamamla / Güncelle Modalı
  const [reviewModalRecord, setReviewModalRecord] = useState<PetitionReviewRecord | null>(null);
  const [reviewModalMode, setReviewModalMode] = useState<"complete" | "edit">("complete");
  const [modalForm, setModalForm] = useState<{
    citizenName: string;
    tcNo: string;
    petitionType: "detayli" | "matbu";
    phone: string;
    neighborhood: string;
    address: string;
    subject: string;
    petitionSummary: string;
    status: "pending" | "reviewed";
    reviewedAt: string;
    reviewedBy: string;
    reviewNotes: string;
  }>({
    citizenName: "",
    tcNo: "",
    petitionType: "detayli",
    phone: "",
    neighborhood: "",
    address: "",
    subject: "",
    petitionSummary: "",
    status: "reviewed",
    reviewedAt: toInputDateValue(new Date()),
    reviewedBy: "",
    reviewNotes: "",
  });
  const [savingModal, setSavingModal] = useState<boolean>(false);

  // Manuel Yeni İncelenecek Dilekçe Ekleme Modalı
  const [isAddModalOpen, setIsAddModalOpen] = useState<boolean>(false);
  const [addForm, setAddForm] = useState<{
    citizenName: string;
    tcNo: string;
    petitionType: "detayli" | "matbu";
    phone: string;
    neighborhood: string;
    address: string;
    subject: string;
    petitionSummary: string;
  }>({
    citizenName: "",
    tcNo: "",
    petitionType: "detayli",
    phone: "",
    neighborhood: "",
    address: "",
    subject: "",
    petitionSummary: "",
  });
  const [savingAdd, setSavingAdd] = useState<boolean>(false);

  // Kaynak Dilekçe A4 Önizleme Modalı
  const [sourcePreview, setSourcePreview] = useState<{
    citizenName: string;
    tcNo: string;
    petitionType: string;
    htmlContent: string;
    createdAt: string;
    createdBy?: { name?: string; email?: string; title?: string };
  } | null>(null);
  const [loadingSourceId, setLoadingSourceId] = useState<string | null>(null);

  // Silme Onay Modalı
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    type: DialogType;
    confirmText?: string;
    onConfirm?: () => void;
    isLoading?: boolean;
  }>({ isOpen: false, title: "", message: null, type: "danger" });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchTerm]);

  const handleSelectTab = useCallback((tab: ReviewTab) => {
    setActiveTab(tab);
    setPage(1);
    if (tab === "pending") {
      setQuickStatusFilter("pending");
      setSortBy("oldest_first");
    } else if (tab === "reviewed") {
      setQuickStatusFilter("reviewed");
      setSortBy("reviewed_desc");
    } else if (tab === "all") {
      setQuickStatusFilter("all");
      setSortBy("oldest_first");
    }
  }, []);

  const fetchReviews = useCallback(async () => {
    setLoading(true);
    try {
      const effectiveStatus =
        activeTab === "istatistik" ? "all" : quickStatusFilter;
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        status: effectiveStatus,
        type: typeFilter,
        staffId: staffFilter,
        sortBy,
      });
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);

      const res = await fetch(`/api/petition-reviews?${params.toString()}`);
      if (!res.ok) throw new Error("İncelenecek dilekçeler yüklenemedi");
      const data = await res.json();
      setReviews(data.reviews || []);
      setTotalPages(data.pagination?.totalPages || 1);
      setTotalRecords(data.pagination?.totalRecords || 0);
      if (data.stats) {
        setStats(data.stats);
      }
    } catch (err: any) {
      toast.error(err.message || "İncelenecek dilekçeler alınamadı");
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    quickStatusFilter,
    typeFilter,
    staffFilter,
    dateFrom,
    dateTo,
    sortBy,
    debouncedSearch,
    page,
    pageSize,
  ]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  const selectedStaffObj = useMemo(
    () =>
      staffFilter !== "all"
        ? stats.staffBreakdown.find((s) => s.userId === staffFilter) || null
        : null,
    [staffFilter, stats.staffBreakdown]
  );

  const getStaffActiveTabCount = useCallback(
    (st: {
      transferredCount: number;
      reviewedCount: number;
      pendingTransferredCount: number;
    }) => {
      if (activeTab === "reviewed" || quickStatusFilter === "reviewed") {
        return st.reviewedCount;
      }
      if (activeTab === "pending" || quickStatusFilter === "pending") {
        return st.pendingTransferredCount;
      }
      return st.reviewedCount + st.pendingTransferredCount;
    },
    [activeTab, quickStatusFilter]
  );

  const activeTabStaffUnitLabel =
    activeTab === "reviewed" || quickStatusFilter === "reviewed"
      ? "İncelenen"
      : activeTab === "pending" || quickStatusFilter === "pending"
        ? "Bekleyen"
        : "Kayıt";

  const openCompleteReviewModal = (
    rec: PetitionReviewRecord,
    mode: "complete" | "edit" = "complete"
  ) => {
    setReviewModalRecord(rec);
    setReviewModalMode(mode);
    setModalForm({
      citizenName: rec.citizenName || "",
      tcNo: rec.tcNo || "",
      petitionType: rec.petitionType || "detayli",
      phone: formatTurkishPhone(rec.phone || ""),
      neighborhood: sanitizeAddressDisplay(rec.neighborhood),
      address: sanitizeAddressDisplay(rec.address),
      subject: rec.requestedAidType || rec.subject || "",
      petitionSummary: rec.petitionSummary || "",
      status: mode === "complete" ? "reviewed" : rec.status,
      reviewedAt: toInputDateValue(rec.reviewedAt || new Date()),
      reviewedBy:
        (rec.reviewedBy?._id ? String(rec.reviewedBy._id) : "") || currentUserId,
      reviewNotes: rec.reviewNotes || "",
    });
  };

  const handleSaveReviewModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewModalRecord) return;
    if (!modalForm.citizenName.trim() || modalForm.tcNo.replace(/\D/g, "").length !== 11) {
      toast.error("Ad Soyad ve 11 haneli T.C. Kimlik Numarası zorunludur.");
      return;
    }

    setSavingModal(true);
    try {
      const res = await fetch(`/api/petition-reviews/${reviewModalRecord._id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          citizenName: modalForm.citizenName,
          tcNo: modalForm.tcNo,
          phone: modalForm.phone,
          neighborhood: modalForm.neighborhood,
          address: modalForm.address,
          subject: modalForm.subject,
          petitionSummary: modalForm.petitionSummary,
          status: modalForm.status,
          reviewedAt: modalForm.status === "reviewed" ? modalForm.reviewedAt : null,
          reviewedBy:
            modalForm.status === "reviewed"
              ? modalForm.reviewedBy || currentUserId
              : null,
          reviewNotes: modalForm.reviewNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Kayıt güncellenemedi");

      toast.success(
        modalForm.status === "reviewed"
          ? `${modalForm.citizenName} adına kayıtlı dilekçe İNCELENDİ olarak kaydedildi.`
          : "İnceleme kaydı güncellendi."
      );
      setReviewModalRecord(null);
      fetchReviews();
    } catch (err: any) {
      toast.error(err.message || "İşlem başarısız");
    } finally {
      setSavingModal(false);
    }
  };

  const handleAddManualReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addForm.citizenName.trim() || addForm.tcNo.replace(/\D/g, "").length !== 11) {
      toast.error("Vatandaşın Adı Soyadı ve 11 haneli T.C. Kimlik Numarası zorunludur.");
      return;
    }

    setSavingAdd(true);
    try {
      const res = await fetch("/api/petition-reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(addForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Kayıt oluşturulamadı");

      toast.success("İncelenecek dilekçe kaydı başarıyla eklendi.");
      setIsAddModalOpen(false);
      setAddForm({
        citizenName: "",
        tcNo: "",
        petitionType: "detayli",
        phone: "",
        neighborhood: "",
        address: "",
        subject: "",
        petitionSummary: "",
      });
      fetchReviews();
    } catch (err: any) {
      toast.error(err.message || "Kayıt eklenemedi");
    } finally {
      setSavingAdd(false);
    }
  };

  const handleDeleteReview = (rec: PetitionReviewRecord) => {
    if (rec.status === "reviewed" && !isSuperAdmin) {
      toast.error("İncelemesi tamamlanmış kayıtları yalnızca Süper Admin silebilir.");
      return;
    }

    setConfirmState({
      isOpen: true,
      title: "İnceleme Kaydını Listeden Kaldır",
      type: "danger",
      confirmText: "Evet, İnceleme Listesinden Sil",
      message: (
        <div className="space-y-2">
          <p>
            <strong>{rec.citizenName}</strong> (T.C.: <strong>{rec.tcNo}</strong>) adına kayıtlı
            inceleme takibini bu listeden silmek istediğinize emin misiniz?
          </p>
          <p className="text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
            Güvenlik Bilgisi: Bu işlem yalnızca <strong>İncelenecek Dilekçeler</strong> listesindeki
            takip kaydını siler. <strong>Dilekçe İşlemleri</strong> sayfasındaki asıl dilekçe kaydı
            kesinlikle silinmez ve korunur.
          </p>
        </div>
      ),
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isLoading: true }));
        try {
          const res = await fetch(`/api/petition-reviews/${rec._id}`, {
            method: "DELETE",
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Kayıt silinemedi");
          toast.success("İnceleme kaydı listeden kaldırıldı (Asıl dilekçe korundu).");
          setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
          fetchReviews();
        } catch (err: any) {
          toast.error(err.message || "Silme hatası");
          setConfirmState((p) => ({ ...p, isLoading: false }));
        }
      },
    });
  };

  const handleRevertReviewStatus = (rec: PetitionReviewRecord) => {
    if (!isSuperAdmin) {
      toast.error(
        "Tamamlanmış inceleme durumunu yalnızca Süper Admin geri alabilir."
      );
      return;
    }
    if (rec.status !== "reviewed") return;

    setConfirmState({
      isOpen: true,
      title: "Tamamlanmış İncelemeyi Geri Al",
      type: "warning",
      confirmText: "Evet, İnceleme Bekliyor Durumuna Al",
      message: (
        <div className="space-y-2">
          <p>
            <strong>{rec.citizenName}</strong> (T.C.: <strong>{rec.tcNo}</strong>) adına
            tamamlanmış olan inceleme kaydını geri alarak tekrar{" "}
            <strong>İnceleme Bekliyor</strong> durumuna döndürmek istiyor musunuz?
          </p>
          <p className="text-xs text-slate-600 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
            Bu işlem sonrasında kayıt tekrar İnceleme Bekleyenler listesine döner ve dilekçe
            ekranındaki rozet <strong>İncelenecek</strong> olarak güncellenir.
          </p>
        </div>
      ),
      onConfirm: async () => {
        setConfirmState((p) => ({ ...p, isLoading: true }));
        try {
          const res = await fetch(`/api/petition-reviews/${rec._id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: "pending",
              reviewedAt: null,
              reviewedBy: null,
            }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Durum geri alınamadı");
          toast.success(
            `${rec.citizenName} inceleme durumu İnceleme Bekliyor olarak geri alındı.`
          );
          setConfirmState((p) => ({ ...p, isOpen: false, isLoading: false }));
          fetchReviews();
        } catch (err: any) {
          toast.error(err.message || "İşlem başarısız");
          setConfirmState((p) => ({ ...p, isLoading: false }));
        }
      },
    });
  };

  const handleOpenSourcePetition = async (rec: PetitionReviewRecord) => {
    if (!rec.sourcePetitionId) {
      toast.error("Bu kayıt manuel eklenmiş olup bağlı bir kaynak dilekçe dosyası bulunmamaktadır.");
      return;
    }
    setLoadingSourceId(rec._id);
    try {
      const res = await fetch(`/api/petitions/${rec.sourcePetitionId}`);
      const data = await res.json();
      if (!res.ok || !data.petition) {
        throw new Error(data.error || "Kaynak dilekçe metni alınamadı");
      }
      setSourcePreview({
        citizenName: data.petition.citizenName || rec.citizenName,
        tcNo: data.petition.tcNo || rec.tcNo,
        petitionType: data.petition.petitionType || rec.petitionType,
        htmlContent: data.petition.htmlContent || "<p></p>",
        createdAt: data.petition.createdAt || rec.petitionCreatedAt || rec.transferredAt,
        createdBy: data.petition.createdBy,
      });
    } catch (err: any) {
      toast.error(err.message || "Kaynak dilekçe görüntülenemedi");
    } finally {
      setLoadingSourceId(null);
    }
  };

  const fetchAllForExport = async (): Promise<{
    records: PetitionReviewRecord[];
    reportStats: ReviewStats;
  }> => {
    const effectiveStatus =
      activeTab === "istatistik" ? "all" : quickStatusFilter;
    const params = new URLSearchParams({
      page: "1",
      limit: "5000",
      status: effectiveStatus,
      type: typeFilter,
      staffId: staffFilter,
      sortBy,
    });
    if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (dateTo) params.set("dateTo", dateTo);

    const res = await fetch(`/api/petition-reviews?${params.toString()}`);
    if (!res.ok) throw new Error("Rapor verileri alınamadı");
    const data = await res.json();
    return {
      records: data.reviews || [],
      reportStats: data.stats || stats,
    };
  };

  const handleExportPdf = async () => {
    setExportingReport("pdf");
    try {
      const [
        { records, reportStats },
        { default: jsPDF },
        { default: autoTable },
        { registerTurkishFont },
      ] = await Promise.all([
        fetchAllForExport(),
        import("jspdf"),
        import("jspdf-autotable"),
        import("@/lib/pdfFont"),
      ]);

      if (records.length === 0) {
        toast.error("Raporlanacak inceleme kaydı bulunamadı.");
        return;
      }

      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
      const fontName = await registerTurkishFont(doc);
      const todayStr = formatDateDotTR(new Date());
      const officerName = formatStaffDisplayName(
        session?.user?.name,
        currentUserRole,
        session?.user?.email,
        "Personel"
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
      doc.setTextColor(30, 58, 138);
      doc.text(
        "İNCELENECEK DİLEKÇELER TAKİP VE SOSYAL İNCELEME DURUM RAPORU",
        148.5,
        27,
        { align: "center" }
      );

      // Üst Özet Bilgi Şeridi
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(10, 30, 277, 10, 1.5, 1.5, "FD");
      doc.setFont(fontName, "normal");
      doc.setFontSize(8.2);
      doc.setTextColor(30, 41, 59);
      doc.text(`Rapor Tarihi: ${todayStr}`, 13, 36.2);
      doc.text(
        `Listelenen Kayıt: ${records.length}  |  Bekleyen: ${reportStats.pendingCount} (Ort. ${reportStats.avgPendingWaitDays} Gün)  |  İncelenen: ${reportStats.reviewedCount} (%${reportStats.completionRate})`,
        62,
        36.2
      );
      doc.text(`Raporu Alan: ${officerName}`, 225, 36.2);

      const tableBody = records.map((rec, idx) => {
        const typeStr = rec.petitionType === "matbu" ? "MATBU" : "DETAYLI";
        const cleanNeigh = sanitizeAddressDisplay(rec.neighborhood);
        const cleanAddr = sanitizeAddressDisplay(rec.address);
        const fullAddr = [cleanNeigh, cleanAddr].filter(Boolean).join(" - ") || "-";
        const primaryTopic = rec.requestedAidType || rec.subject;
        const topicAndSummary =
          [primaryTopic, rec.petitionSummary]
            .filter(Boolean)
            .filter((v, i, a) => a.indexOf(v) === i)
            .join(" / ") || "-";
        const transferredStaff = formatStaffDisplayName(
          rec.transferredBy?.name,
          rec.transferredBy?.role,
          rec.transferredBy?.email,
          "-"
        );
        const reviewerStaff = rec.reviewedBy
          ? formatStaffDisplayName(
              rec.reviewedBy?.name,
              rec.reviewedBy?.role,
              rec.reviewedBy?.email,
              "-"
            )
          : "-";
        const statusAndWait =
          rec.status === "reviewed"
            ? `İNCELENDİ\n(${rec.waitingDays === 0 ? "Aynı Gün" : `${rec.waitingDays} Günde`})`
            : `BEKLİYOR\n(${rec.waitingDays} Gündür)`;
        const reviewDetails =
          rec.status === "reviewed"
            ? `Tarih: ${formatDateDotTR(rec.reviewedAt)}\nPersonel: ${reviewerStaff}${
                rec.reviewNotes ? `\nNot: ${rec.reviewNotes}` : ""
              }`
            : `Aktarım: ${formatDateDotTR(rec.transferredAt)}\nAktaran: ${transferredStaff}`;

        return [
          String(idx + 1),
          typeStr,
          (rec.citizenName || "").toLocaleUpperCase("tr-TR"),
          rec.tcNo || "-",
          formatTurkishPhone(rec.phone) || "-",
          fullAddr,
          topicAndSummary,
          statusAndWait,
          reviewDetails,
        ];
      });

      autoTable(doc, {
        startY: 43,
        margin: { left: 10, right: 10, bottom: 14 },
        head: [
          [
            "NO",
            "TÜR",
            "ADI SOYADI",
            "T.C. KİMLİK NO",
            "TELEFON",
            "MAHALLE / ADRES",
            "DİLEKÇE KONUSU & TALEP ÖZETİ",
            "DURUM / SÜRE",
            "İNCELEME TARİHİ / PERSONEL / NOT",
          ],
        ],
        body: tableBody,
        styles: {
          font: fontName,
          fontSize: 7.8,
          cellPadding: 2.2,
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
          1: { cellWidth: 17, halign: "center", fontStyle: "bold" },
          2: { cellWidth: 32, fontStyle: "bold" },
          3: { cellWidth: 23, halign: "center" },
          4: { cellWidth: 23, halign: "center" },
          5: { cellWidth: 48 },
          6: { cellWidth: 52 },
          7: { cellWidth: 24, halign: "center", fontStyle: "bold" },
          8: { cellWidth: 48 },
        },
        didDrawPage: (hookData) => {
          const pageCount = (doc as any).internal.getNumberOfPages();
          doc.setFont(fontName, "normal");
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text(
            "T.C. Edirne Valiliği Sosyal Yardımlaşma ve Dayanışma Vakfı Başkanlığı — İncelenecek Dilekçeler Resmi Takip Raporu",
            10,
            203
          );
          doc.text(`Sayfa ${hookData.pageNumber} / ${pageCount}`, 287, 203, {
            align: "right",
          });
        },
      });

      doc.save(`Edirne_SYDV_Incelenecek_Dilekceler_Raporu_${todayStr}.pdf`);
      toast.success("Resmi PDF raporu (.pdf) başarıyla indirildi.");
    } catch (err: any) {
      toast.error(err.message || "PDF raporu oluşturulamadı");
    } finally {
      setExportingReport(null);
    }
  };

  const handleExportExcel = async () => {
    setExportingReport("excel");
    try {
      const [{ records, reportStats }, XLSX] = await Promise.all([
        fetchAllForExport(),
        import("xlsx"),
      ]);

      if (records.length === 0) {
        toast.error("Raporlanacak inceleme kaydı bulunamadı.");
        return;
      }

      const todayStr = formatDateDotTR(new Date());
      const rows: any[][] = [
        ["T.C. EDİRNE VALİLİĞİ"],
        ["SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞI"],
        [
          `İNCELENECEK DİLEKÇELER TAKİP VE İNCELEME DURUM RAPORU (Rapor Tarihi: ${todayStr} | Bekleyen: ${reportStats.pendingCount} | İncelenen: ${reportStats.reviewedCount})`,
        ],
        [],
        [
          "SIRA NO",
          "DİLEKÇE TÜRÜ",
          "ADI SOYADI",
          "T.C. KİMLİK NO",
          "TELEFON NO",
          "MAHALLE / KÖY",
          "AÇIK ADRES",
          "DİLEKÇE KONUSU",
          "DİLEKÇE ÖZETİ / AÇIKLAMA",
          "İNCELEMEYE AKTARIM TARİHİ",
          "AKTARAN PERSONEL",
          "BEKLEME SÜRESİ (GÜN)",
          "İNCELEME DURUMU",
          "İNCELENDİĞİ TARİH",
          "İNCELEMEYİ YAPAN PERSONEL",
          "İNCELEME TESPİT / SONUÇ NOTU",
        ],
      ];

      records.forEach((rec, idx) => {
        const transferredStaff = formatStaffDisplayName(
          rec.transferredBy?.name,
          rec.transferredBy?.role,
          rec.transferredBy?.email,
          "-"
        );
        const reviewerStaff = rec.reviewedBy
          ? formatStaffDisplayName(
              rec.reviewedBy?.name,
              rec.reviewedBy?.role,
              rec.reviewedBy?.email,
              "-"
            )
          : "-";

        rows.push([
          idx + 1,
          rec.petitionType === "matbu" ? "MATBU DİLEKÇE" : "DETAYLI DİLEKÇE",
          rec.citizenName || "-",
          rec.tcNo || "-",
          formatTurkishPhone(rec.phone) || "-",
          sanitizeAddressDisplay(rec.neighborhood) || "-",
          sanitizeAddressDisplay(rec.address) || "-",
          rec.requestedAidType || rec.subject || "-",
          rec.petitionSummary || "-",
          formatDateDotTR(rec.transferredAt),
          transferredStaff,
          rec.waitingDays,
          rec.status === "reviewed" ? "İNCELENDİ" : "İNCELEME BEKLİYOR",
          rec.status === "reviewed" ? formatDateDotTR(rec.reviewedAt) : "-",
          rec.status === "reviewed" ? reviewerStaff : "-",
          rec.reviewNotes || "-",
        ]);
      });

      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws["!cols"] = [
        { wch: 9 },
        { wch: 16 },
        { wch: 24 },
        { wch: 15 },
        { wch: 16 },
        { wch: 18 },
        { wch: 32 },
        { wch: 24 },
        { wch: 36 },
        { wch: 18 },
        { wch: 22 },
        { wch: 18 },
        { wch: 18 },
        { wch: 16 },
        { wch: 22 },
        { wch: 36 },
      ];

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "İncelenecek Dilekçeler");
      XLSX.writeFile(wb, `Edirne_SYDV_Incelenecek_Dilekceler_Raporu_${todayStr}.xlsx`);
      toast.success("Resmi Excel raporu (.xlsx) indirildi.");
    } catch (err: any) {
      toast.error(err.message || "Excel raporu oluşturulamadı");
    } finally {
      setExportingReport(null);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* ================================================================= */}
      {/* RESMİ KURUM ÜST BAŞLIK, RAPOR BUTONLARI VE 4 ANA SEKME ÇUBUĞU      */}
      {/* ================================================================= */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0b192c] via-[#12284c] to-[#1e3a8a] text-white shadow-md border border-slate-800/70 px-4 py-3 sm:px-5 sm:py-3.5 print:hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Sol: Resmi Başlık */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
              {activeTab === "istatistik" ? (
                <BarChart3 className="w-5 h-5 text-sky-300" />
              ) : activeTab === "reviewed" ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-300" />
              ) : (
                <ClipboardCheck className="w-5 h-5 text-amber-300" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
                  İncelenecek Dilekçeler & Sosyal İnceleme Takip Merkezi
                </h1>
              </div>
              <p className="text-[11px] sm:text-xs text-blue-100/80 truncate">
                {activeTab === "istatistik"
                  ? "Dilekçe inceleme süreleri, bekleme yaşlandırma analizi ve personel bazlı resmi raporlama"
                  : activeTab === "reviewed"
                    ? "Sosyal incelemesi tamamlanan dilekçeler, inceleme tarihleri ve inceleyen personel kayıtları"
                    : "En erken eklenen (en uzun süredir bekleyen) dilekçeler listenin en başında öncelikli olarak sıralanır"}
              </p>
            </div>
          </div>

          {/* Sağ: Resmi PDF / Excel Raporu ve Manuel Kayıt Ekleme Butonları */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={exportingReport !== null}
              onClick={handleExportPdf}
              className="h-9.5 px-3.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm transition-colors disabled:opacity-50"
              title="Filtrelenen veya tüm incelenecek dilekçelerin resmi PDF raporunu indir"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>
                {exportingReport === "pdf" ? "PDF Hazırlanıyor..." : "Resmi PDF Raporu (.pdf)"}
              </span>
            </button>

            <button
              type="button"
              disabled={exportingReport !== null}
              onClick={handleExportExcel}
              className="h-9.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shadow-sm transition-colors disabled:opacity-50"
              title="Resmi Excel tablosu (.xlsx) olarak indir"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>
                {exportingReport === "excel" ? "Hazırlanıyor..." : "Excel Raporu (.xlsx)"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="h-9.5 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>+ Manuel Kayıt Ekle</span>
            </button>
          </div>
        </div>

        {/* Alt Satır: 4 Resmi Sekme */}
        <div className="mt-3 pt-2.5 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => handleSelectTab("pending")}
            className={`h-9.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between gap-2 transition-all whitespace-nowrap ${
              activeTab === "pending"
                ? "bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-sm ring-2 ring-amber-300"
                : "bg-white/10 text-blue-100 hover:bg-white/15"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Clock
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "pending" ? "text-white" : "text-amber-300"
                }`}
              />
              <span className="truncate">İnceleme Bekleyenler</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeTab === "pending" ? "bg-black/25 text-white" : "bg-black/25 text-amber-200"
              }`}
            >
              {stats.pendingCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab("reviewed")}
            className={`h-9.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between gap-2 transition-all whitespace-nowrap ${
              activeTab === "reviewed"
                ? "bg-white text-emerald-950 shadow-sm ring-2 ring-emerald-400"
                : "bg-white/10 text-blue-100 hover:bg-white/15"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <CheckCircle2
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "reviewed" ? "text-emerald-600" : "text-emerald-300"
                }`}
              />
              <span className="truncate">İncelenen Dilekçeler</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeTab === "reviewed"
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-black/25 text-white"
              }`}
            >
              {stats.reviewedCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab("all")}
            className={`h-9.5 px-3 rounded-xl text-xs font-extrabold flex items-center justify-between gap-2 transition-all whitespace-nowrap ${
              activeTab === "all"
                ? "bg-white text-indigo-950 shadow-sm ring-2 ring-indigo-400"
                : "bg-white/10 text-blue-100 hover:bg-white/15"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <FileText
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeTab === "all" ? "text-indigo-600" : "text-indigo-300"
                }`}
              />
              <span className="truncate">Tüm İnceleme Kayıtları</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeTab === "all"
                  ? "bg-indigo-100 text-indigo-800"
                  : "bg-black/25 text-white"
              }`}
            >
              {stats.totalCount}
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
              <span className="truncate">İnceleme İstatistikleri</span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeTab === "istatistik"
                  ? "bg-blue-100 text-blue-800"
                  : "bg-black/25 text-white"
              }`}
            >
              %{stats.completionRate}
            </span>
          </button>
        </div>
      </div>

      {/* ================================================================= */}
      {/* SEKME 4: İNCELEME İSTATİSTİKLERİ VE RESMİ RAPORLAMA MERKEZİ       */}
      {/* ================================================================= */}
      {activeTab === "istatistik" ? (
        <div className="space-y-4 print:hidden">
          {/* 4 Ana KPI Kartı */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="gov-card p-4 rounded-2xl border border-slate-200/80 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Toplam İnceleme Kaydı
                </p>
                <div className="text-2xl font-black text-slate-900 tabular-nums mt-0.5">
                  {stats.totalCount}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {stats.detayliCount} Detaylı · {stats.matbuCount} Matbu Dilekçe
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleSelectTab("pending")}
              className="gov-card p-4 rounded-2xl border border-amber-300/90 hover:border-amber-500 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">
                  İnceleme Bekleyenler
                </p>
                <div className="text-2xl font-black text-amber-900 tabular-nums mt-0.5">
                  {stats.pendingCount}
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                  Ort. Bekleme: <strong>{stats.avgPendingWaitDays} Gün</strong> (Maks:{" "}
                  {stats.maxPendingWaitDays} Gün)
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectTab("reviewed")}
              className="gov-card p-4 rounded-2xl border border-emerald-200/90 hover:border-emerald-400 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                  İncelenen / Tamamlanan
                </p>
                <div className="text-2xl font-black text-emerald-900 tabular-nums mt-0.5">
                  {stats.reviewedCount}
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                  Tamamlanma: <strong>%{stats.completionRate}</strong> · Ort. Süre:{" "}
                  {stats.avgReviewTurnaroundDays} Gün
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab("pending");
                setQuickStatusFilter("overdue7");
                setSortBy("oldest_first");
                setPage(1);
              }}
              className="gov-card p-4 rounded-2xl border border-red-200/90 hover:border-red-400 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold text-red-700 uppercase tracking-wider">
                  7+ Gün Bekleyen (Öncelikli)
                </p>
                <div className="text-2xl font-black text-red-900 tabular-nums mt-0.5">
                  {stats.overdue7Count}
                </div>
                <p className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                  15+ Gün Bekleyen: <strong>{stats.overdue15Count}</strong> · Listeyi Aç →
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-red-50 text-red-600 border border-red-100 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
            </button>
          </div>

          {/* Bekleme Süresi Yaşlandırma Analizi & Resmi Raporlama Kutusu */}
          <div className="gov-card rounded-2xl border border-slate-200/90 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                  Bekleme Süresi Yaşlandırma Analizi & Dilekçe Türü Dağılımı
                </h2>
                <p className="text-xs text-slate-500">
                  İnceleme bekleyen dilekçelerin bekleme gün sayılarına göre dağılımı ve resmi rapor çıktıları
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={exportingReport !== null}
                  onClick={handleExportPdf}
                  className="h-9 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {exportingReport === "pdf" ? "Hazırlanıyor..." : "Resmi PDF Raporu İndir (.pdf)"}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={exportingReport !== null}
                  onClick={handleExportExcel}
                  className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-2xs transition-colors disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>
                    {exportingReport === "excel"
                      ? "Hazırlanıyor..."
                      : "Resmi Excel Raporu İndir (.xlsx)"}
                  </span>
                </button>
              </div>
            </div>

            <div className="p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40">
                <div className="text-[11px] font-bold text-emerald-800 uppercase">
                  0 – 2 Gün Bekleyen
                </div>
                <div className="text-xl font-black text-emerald-950 tabular-nums mt-0.5">
                  {stats.waitBuckets.days0to2}
                </div>
                <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                  Yeni Aktarılanlar
                </div>
              </div>

              <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/50">
                <div className="text-[11px] font-bold text-amber-900 uppercase">
                  3 – 7 Gün Bekleyen
                </div>
                <div className="text-xl font-black text-amber-950 tabular-nums mt-0.5">
                  {stats.waitBuckets.days3to7}
                </div>
                <div className="text-[11px] text-amber-800 font-semibold mt-0.5">
                  Normal Süreç
                </div>
              </div>

              <div className="p-3 rounded-xl border border-orange-200 bg-orange-50/50">
                <div className="text-[11px] font-bold text-orange-900 uppercase">
                  8 – 14 Gün Bekleyen
                </div>
                <div className="text-xl font-black text-orange-950 tabular-nums mt-0.5">
                  {stats.waitBuckets.days8to14}
                </div>
                <div className="text-[11px] text-orange-800 font-semibold mt-0.5">
                  Öncelikli İnceleme
                </div>
              </div>

              <div className="p-3 rounded-xl border border-red-200 bg-red-50/50">
                <div className="text-[11px] font-bold text-red-800 uppercase">
                  15+ Gün Bekleyen
                </div>
                <div className="text-xl font-black text-red-900 tabular-nums mt-0.5">
                  {stats.waitBuckets.days15plus}
                </div>
                <div className="text-[11px] text-red-700 font-semibold mt-0.5">
                  Kritik Bekleme Süresi
                </div>
              </div>

              <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/40">
                <div className="text-[11px] font-bold text-indigo-800 uppercase">
                  Detaylı Dilekçeler
                </div>
                <div className="text-xl font-black text-indigo-950 tabular-nums mt-0.5">
                  {stats.detayliCount}
                </div>
                <div className="text-[11px] text-indigo-700 font-semibold tabular-nums mt-0.5">
                  {stats.pendingDetayliCount} Bekleyen · {stats.reviewedDetayliCount} İncelenen
                </div>
              </div>

              <div className="p-3 rounded-xl border border-teal-200 bg-teal-50/40">
                <div className="text-[11px] font-bold text-teal-800 uppercase">
                  Matbu Dilekçeler
                </div>
                <div className="text-xl font-black text-teal-950 tabular-nums mt-0.5">
                  {stats.matbuCount}
                </div>
                <div className="text-[11px] text-teal-700 font-semibold tabular-nums mt-0.5">
                  {stats.pendingMatbuCount} Bekleyen · {stats.reviewedMatbuCount} İncelenen
                </div>
              </div>
            </div>
          </div>

          {/* Personel Bazlı İnceleme Performans Tablosu */}
          <div className="gov-card rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-800">
                Personel Bazlı Dilekçe İnceleme ve Aktarım İstatistikleri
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
                    <th className="py-2.5 px-4 text-right">İncelemeye Aktardığı</th>
                    <th className="py-2.5 px-4 text-right">Halen Bekleyen</th>
                    <th className="py-2.5 px-4 text-right">İncelediği (Tamamlanan)</th>
                    <th className="py-2.5 px-4 text-right">Ort. İnceleme Süresi</th>
                    <th className="py-2.5 px-4 text-right">İnceleme Payı</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {stats.staffBreakdown.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        Henüz personel inceleme istatistiği bulunmuyor.
                      </td>
                    </tr>
                  ) : (
                    stats.staffBreakdown.map((st, idx) => {
                      const ratio =
                        stats.reviewedCount > 0
                          ? Math.round((st.reviewedCount / stats.reviewedCount) * 100)
                          : 0;
                      return (
                        <tr
                          key={st.userId || `${st.name}-${idx}`}
                          onClick={() => {
                            setStaffFilter(st.userId);
                            handleSelectTab("all");
                          }}
                          className={`cursor-pointer hover:bg-blue-50/60 transition-colors ${
                            idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"
                          }`}
                          title="Bu personelin kayıtlarını filtrelemek için tıklayın"
                        >
                          <td className="py-2.5 px-4 font-mono text-xs font-bold text-slate-500 tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="py-2.5 px-4 font-bold text-slate-900">
                            {formatStaffDisplayName(st.name, st.role, st.email, "-")}
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold text-indigo-700 tabular-nums">
                            {st.transferredCount}
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold text-amber-800 tabular-nums">
                            {st.pendingTransferredCount}
                          </td>
                          <td className="py-2.5 px-4 text-right font-black text-emerald-800 tabular-nums">
                            {st.reviewedCount}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs font-bold text-slate-700 tabular-nums">
                            {st.reviewedCount > 0 ? `${st.avgReviewDays} Gün` : "-"}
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
        /* SEKMELER 1-2-3: ARAMA, FİLTRELEME VE ZEBRA İNCELEME TABLOSU        */
        /* ================================================================= */
        <div className="gov-card rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden print:hidden">
          {/* Üst Arama, Personel Filtresi, Tür Filtresi ve Sıralama Çubuğu */}
          <div className="px-3.5 py-2.5 sm:px-4 sm:py-3 bg-slate-50/90 border-b border-slate-200/80 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
            {/* Sol: Başlık + Kayıt Sayısı + Kompakt Ara-Bul Kutusu */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <h2
                  id="reviews-list-heading"
                  className="text-xs sm:text-sm font-extrabold text-slate-900 whitespace-nowrap flex items-center gap-1.5"
                >
                  {activeTab === "reviewed" ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>İncelenen Dilekçeler</span>
                    </>
                  ) : activeTab === "all" ? (
                    <>
                      <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                      <span>Tüm İnceleme Kayıtları</span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>İnceleme Bekleyen Dilekçeler</span>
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
                      {getStaffActiveTabCount(selectedStaffObj)} {activeTabStaffUnitLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setStaffFilter("all");
                        setPage(1);
                      }}
                      title="Personel filtresini kaldır"
                      className="ml-0.5 p-0.5 rounded hover:bg-blue-200/70 text-blue-700 hover:text-red-700"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>

              {/* Ara-Bul Input */}
              <div className="relative flex-1 max-w-xl">
                <Search
                  aria-hidden="true"
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 pointer-events-none"
                />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Ad soyad, T.C. No, mahalle, adres, telefon, konu veya inceleme notu ile ara..."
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

            {/* Sağ: Tür Filtresi, Personel Filtresi, Sıralama ve Kayıt Sayısı */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value as "all" | "detayli" | "matbu");
                  setPage(1);
                }}
                aria-label="Dilekçe türüne göre filtrele"
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-400 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600"
              >
                <option value="all">Tüm Türler ({stats.totalCount})</option>
                <option value="detayli">Detaylı Dilekçe ({stats.detayliCount})</option>
                <option value="matbu">Matbu Dilekçe ({stats.matbuCount})</option>
              </select>

              <div className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-slate-400 hidden sm:inline shrink-0" />
                <select
                  value={staffFilter}
                  onChange={(e) => {
                    setStaffFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Personele göre filtrele"
                  className={`h-9 px-2.5 rounded-xl border text-xs font-bold focus:outline-none transition-colors ${
                    staffFilter !== "all"
                      ? "border-blue-500 bg-blue-50/90 text-blue-950"
                      : "border-slate-300 bg-white hover:border-blue-400 text-slate-700"
                  }`}
                >
                  <option value="all">Tüm Personeller</option>
                  {stats.staffBreakdown.map((st) => {
                    const displayName = formatStaffDisplayName(
                      st.name,
                      st.role,
                      st.email,
                      "Personel"
                    );
                    const cnt = getStaffActiveTabCount(st);
                    return (
                      <option key={st.userId} value={st.userId}>
                        {displayName} ({cnt} {activeTabStaffUnitLabel})
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400 hidden sm:inline" />
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as ReviewSortBy);
                    setPage(1);
                  }}
                  aria-label="Sıralama ölçütü"
                  className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-400 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600"
                >
                  <option value="oldest_first">
                    En Erken Eklenen Üstte (En Uzun Bekleyen Önce)
                  </option>
                  <option value="wait_desc">
                    Bekleme Süresi (En Çok Gündür Bekleyen Önce)
                  </option>
                  <option value="newest_first">
                    Eklenme Tarihi (En Yeni Eklenen Önce)
                  </option>
                  <option value="reviewed_desc">
                    İnceleme Tarihi (En Son İncelenen Önce)
                  </option>
                  <option value="name_asc">Ad Soyad (A → Z)</option>
                  <option value="name_desc">Ad Soyad (Z → A)</option>
                </select>
              </div>

              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-400 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600 tabular-nums"
              >
                <option value={50}>50 Kayıt</option>
                <option value={100}>100 Kayıt</option>
                <option value={250}>250 Kayıt</option>
                <option value={500}>500 Kayıt</option>
              </select>
            </div>
          </div>

          {/* Alt Filtre Şeridi: Hızlı Durum / Bekleme Süresi Filtreleri ve Tarih Aralığı */}
          <div className="px-3.5 py-2 sm:px-4 bg-amber-50/60 border-b border-amber-200/70 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setQuickStatusFilter("pending");
                  setActiveTab("pending");
                  setSortBy("oldest_first");
                  setPage(1);
                }}
                className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  quickStatusFilter === "pending"
                    ? "bg-amber-600 text-white shadow-2xs"
                    : "bg-white text-amber-900 border border-amber-300 hover:bg-amber-50"
                }`}
              >
                <Clock className="w-3 h-3 shrink-0" />
                <span>İnceleme Bekleyenler</span>
                <span className="tabular-nums">({stats.pendingCount})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickStatusFilter(
                    quickStatusFilter === "overdue7" ? "pending" : "overdue7"
                  );
                  setActiveTab("pending");
                  setSortBy("oldest_first");
                  setPage(1);
                }}
                className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  quickStatusFilter === "overdue7"
                    ? "bg-red-600 text-white shadow-2xs"
                    : "bg-white text-red-800 border border-red-300 hover:bg-red-50"
                }`}
              >
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>7+ Gündür Bekleyenler</span>
                <span className="tabular-nums">({stats.overdue7Count})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickStatusFilter("reviewed");
                  setActiveTab("reviewed");
                  setSortBy("reviewed_desc");
                  setPage(1);
                }}
                className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  quickStatusFilter === "reviewed"
                    ? "bg-emerald-600 text-white shadow-2xs"
                    : "bg-white text-emerald-800 border border-emerald-300 hover:bg-emerald-50"
                }`}
              >
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>İncelenenler</span>
                <span className="tabular-nums">({stats.reviewedCount})</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setQuickStatusFilter("all");
                  setActiveTab("all");
                  setSortBy("oldest_first");
                  setPage(1);
                }}
                className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  quickStatusFilter === "all"
                    ? "bg-slate-900 text-white shadow-2xs"
                    : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                }`}
              >
                <span>Tümü</span>
                <span className="tabular-nums opacity-80">({stats.totalCount})</span>
              </button>
            </div>

            {/* Tarih Aralığı Filtresi */}
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-bold text-slate-600 inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-slate-400" />
                <span>Tarih:</span>
              </span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="h-7.5 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 tabular-nums"
              />
              <span className="text-slate-400 font-bold">–</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="h-7.5 px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:border-blue-600 tabular-nums"
              />
              {(dateFrom ||
                dateTo ||
                typeFilter !== "all" ||
                staffFilter !== "all" ||
                searchTerm) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom("");
                    setDateTo("");
                    setTypeFilter("all");
                    setStaffFilter("all");
                    setSearchTerm("");
                    setPage(1);
                  }}
                  className="h-7.5 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-bold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Filtreleri Sıfırla</span>
                </button>
              )}
            </div>
          </div>

          {/* Mobil Görünüm */}
          <div className="md:hidden divide-y divide-slate-200/70">
            {loading ? (
              <div className="py-10 text-center text-slate-500 text-sm flex items-center justify-center gap-2">
                <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                İncelenecek dilekçeler yükleniyor...
              </div>
            ) : reviews.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-sm">
                Bu filtreye uygun incelenecek dilekçe kaydı bulunamadı.
              </div>
            ) : (
              reviews.map((rec, idx) => {
                const rowNumber = (page - 1) * pageSize + idx + 1;
                const transferredStaffName = formatStaffDisplayName(
                  rec.transferredBy?.name,
                  rec.transferredBy?.role,
                  rec.transferredBy?.email,
                  "Personel"
                );
                const reviewerStaffName = rec.reviewedBy
                  ? formatStaffDisplayName(
                      rec.reviewedBy?.name,
                      rec.reviewedBy?.role,
                      rec.reviewedBy?.email,
                      "Personel"
                    )
                  : "-";

                const cleanNeigh = sanitizeAddressDisplay(rec.neighborhood);
                const cleanAddr = sanitizeAddressDisplay(rec.address);
                const primaryAidText = (rec.requestedAidType || rec.subject || "").trim();
                const canDeleteRecord = rec.status !== "reviewed" || isSuperAdmin;

                return (
                  <div
                    key={`mob-rev-${rec._id}`}
                    className={`p-3 space-y-2 ${
                      idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[13px] font-extrabold text-slate-900 uppercase leading-tight">
                          {highlightMatch(rec.citizenName, debouncedSearch)}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-0.5 text-[11px] font-mono font-semibold text-slate-600 tabular-nums">
                          <span>TC: {highlightMatch(rec.tcNo, debouncedSearch)}</span>
                          {rec.phone && (
                            <span className="inline-flex items-center gap-0.5 text-slate-700">
                              <Phone className="w-3 h-3 text-slate-400" />
                              {highlightMatch(formatTurkishPhone(rec.phone), debouncedSearch)}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="font-mono text-xs font-bold text-slate-500 tabular-nums">
                          #{rowNumber}
                        </span>
                        <div className="text-[10px] font-extrabold text-indigo-700">
                          {rec.petitionType === "matbu" ? "Matbu" : "Detaylı"}
                        </div>
                      </div>
                    </div>

                    {/* Bekleme Süresi ve Durum Kutusu */}
                    <div
                      className={`px-2.5 py-2 rounded-xl border text-xs ${
                        rec.status === "reviewed"
                          ? "bg-emerald-50/80 border-emerald-300 text-emerald-950"
                          : rec.waitingDays >= 7
                            ? "bg-red-50/90 border-red-300 text-red-950"
                            : rec.waitingDays >= 3
                              ? "bg-amber-50/90 border-amber-300 text-amber-950"
                              : "bg-blue-50/90 border-blue-200 text-blue-950"
                      }`}
                    >
                      {rec.status === "reviewed" ? (
                        <div className="space-y-0.5">
                          <div className="font-extrabold flex items-center justify-between">
                            <span className="inline-flex items-center gap-1 text-emerald-800">
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                              <span>İncelendi ({rec.waitingLabel})</span>
                            </span>
                            <span className="font-mono tabular-nums">
                              {formatDateDotTR(rec.reviewedAt)}
                            </span>
                          </div>
                          <div className="text-[11px]">
                            İnceleyen: <strong>{reviewerStaffName}</strong>
                          </div>
                          {rec.reviewNotes && (
                            <div className="text-[11px] pt-0.5">
                              Not: {highlightMatch(rec.reviewNotes, debouncedSearch)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>{rec.waitingLabel}</span>
                          </span>
                          <span className="font-mono text-[11px] tabular-nums">
                            {formatDateDotTR(rec.transferredAt)}
                          </span>
                        </div>
                      )}
                    </div>

                    {(cleanNeigh || cleanAddr) && (
                      <div className="text-xs text-slate-700">
                        <span className="font-bold text-slate-500">Adres: </span>
                        <span>
                          {highlightMatch(
                            [cleanNeigh, cleanAddr].filter(Boolean).join(" — "),
                            debouncedSearch
                          )}
                        </span>
                      </div>
                    )}

                    {(primaryAidText || rec.petitionSummary) && (
                      <div className="text-xs text-slate-700 bg-slate-100/80 p-2 rounded-lg space-y-0.5">
                        {primaryAidText && (
                          <div className="font-extrabold text-slate-900 leading-snug">
                            <span className="text-[10px] font-bold text-indigo-700 uppercase mr-1">
                              Talep Edilen Yardım:
                            </span>
                            {highlightMatch(primaryAidText, debouncedSearch)}
                          </div>
                        )}
                        {rec.petitionSummary && rec.petitionSummary !== primaryAidText && (
                          <div className="text-[11px] text-slate-600 leading-snug">
                            {highlightMatch(rec.petitionSummary, debouncedSearch)}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="pt-1.5 border-t border-slate-200/70 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openCompleteReviewModal(rec, "complete")}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 text-white ${
                            rec.status === "reviewed"
                              ? "bg-emerald-600 hover:bg-emerald-700"
                              : "bg-blue-600 hover:bg-blue-700"
                          }`}
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>
                            {rec.status === "reviewed" ? "Detay" : "İncele"}
                          </span>
                        </button>
                        {rec.sourcePetitionId && (
                          <button
                            type="button"
                            disabled={loadingSourceId === rec._id}
                            onClick={() => handleOpenSourcePetition(rec)}
                            className="px-2 py-1.5 rounded-lg bg-slate-100 text-slate-800 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Dilekçe</span>
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {rec.status === "reviewed" && isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => handleRevertReviewStatus(rec)}
                            className="p-1.5 rounded-lg text-amber-700 bg-amber-50 border border-amber-200"
                            title="Tamamlandı durumunu geri al"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCompleteReviewModal(rec, "edit")}
                          className="p-1.5 rounded-lg text-indigo-600 bg-indigo-50"
                          aria-label="Düzenle"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canDeleteRecord}
                          onClick={() => handleDeleteReview(rec)}
                          title={
                            canDeleteRecord
                              ? "Listeden kaldır"
                              : "İncelemesi tamamlanmış kayıtları yalnızca Süper Admin silebilir"
                          }
                          className={`p-1.5 rounded-lg ${
                            canDeleteRecord
                              ? "text-red-600 bg-red-50"
                              : "text-slate-400 bg-slate-100 opacity-50 cursor-not-allowed"
                          }`}
                          aria-label="Listeden sil"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Masaüstü Görünüm: Derli Toplu, Alan Tasarruflu ve Modern Zebra Tablo */}
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="reviews-list-heading"
            className="hidden md:block w-full overflow-x-auto"
          >
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-800 text-white border-b border-slate-700 text-[10.5px] font-extrabold uppercase tracking-wider">
                  <th scope="col" className="py-2 px-2.5 w-[92px]">
                    No / Tür
                  </th>
                  <th scope="col" className="py-2 px-2.5 w-[17%]">
                    Başvuru Sahibi / Tel
                  </th>
                  <th scope="col" className="py-2 px-2.5 w-[17%]">
                    Mahalle / Köy & Açık Adres
                  </th>
                  <th scope="col" className="py-2 px-2.5 w-[28%]">
                    Dilekçe Konusu & Talep Özeti
                  </th>
                  <th scope="col" className="py-2 px-2.5 w-[21%]">
                    Bekleme & İnceleme Durumu
                  </th>
                  <th scope="col" className="py-2 px-2.5 w-[160px] text-right">
                    İşlemler
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-sm">
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                        İncelenecek dilekçeler yükleniyor...
                      </div>
                    </td>
                  </tr>
                ) : reviews.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400 text-sm">
                      Bu sekmede veya filtrede kayıtlı incelenecek dilekçe bulunamadı.
                    </td>
                  </tr>
                ) : (
                  reviews.map((rec, idx) => {
                    const rowNumber = (page - 1) * pageSize + idx + 1;
                    const transferredStaffName = formatStaffDisplayName(
                      rec.transferredBy?.name,
                      rec.transferredBy?.role,
                      rec.transferredBy?.email,
                      "Personel"
                    );
                    const reviewerStaffName = rec.reviewedBy
                      ? formatStaffDisplayName(
                          rec.reviewedBy?.name,
                          rec.reviewedBy?.role,
                          rec.reviewedBy?.email,
                          "Personel"
                        )
                      : "-";
                    const cleanNeigh = sanitizeAddressDisplay(rec.neighborhood);
                    const cleanAddr = sanitizeAddressDisplay(rec.address);
                    const primaryAidText = (rec.requestedAidType || rec.subject || "").trim();
                    const canDeleteRecord = rec.status !== "reviewed" || isSuperAdmin;

                    return (
                      <tr
                        key={rec._id}
                        className={`${
                          idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"
                        } hover:bg-blue-50/55 transition-colors group`}
                      >
                        <td className="py-2 px-2.5 align-middle">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-extrabold text-slate-400 tabular-nums">
                              #{rowNumber}
                            </span>
                            {rec.petitionType === "matbu" ? (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-emerald-800">
                                <FileCheck2 className="w-3 h-3 text-emerald-600 shrink-0" />
                                <span>Matbu</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-indigo-800">
                                <FilePlus2 className="w-3 h-3 text-indigo-600 shrink-0" />
                                <span>Detaylı</span>
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-500 mt-0.5 tabular-nums">
                            {formatDateDotTR(rec.transferredAt)}
                          </div>
                        </td>

                        <td className="py-2 px-2.5 align-middle">
                          <div className="font-extrabold text-[12.5px] text-slate-900 uppercase leading-tight">
                            {highlightMatch(rec.citizenName, debouncedSearch)}
                          </div>
                          <div className="font-mono text-[11px] font-semibold text-slate-500 mt-0.5 tabular-nums">
                            TC: {highlightMatch(rec.tcNo, debouncedSearch)}
                          </div>
                          {rec.phone && (
                            <div className="text-[11px] font-mono font-bold text-slate-700 mt-0.5 inline-flex items-center gap-1 tabular-nums">
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>
                                {highlightMatch(formatTurkishPhone(rec.phone), debouncedSearch)}
                              </span>
                            </div>
                          )}
                        </td>

                        <td className="py-2 px-2.5 align-middle">
                          {cleanNeigh || cleanAddr ? (
                            <div className="space-y-0.5">
                              {cleanNeigh && (
                                <div className="text-[11.5px] font-extrabold text-slate-800 inline-flex items-center gap-1 leading-tight">
                                  <MapPin className="w-3 h-3 text-blue-600 shrink-0" />
                                  <span>{highlightMatch(cleanNeigh, debouncedSearch)}</span>
                                </div>
                              )}
                              {cleanAddr && (
                                <div className="text-[11px] text-slate-600 line-clamp-2 leading-snug">
                                  {highlightMatch(cleanAddr, debouncedSearch)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">
                              Adres belirtilmemiş
                            </span>
                          )}
                        </td>

                        <td className="py-2 px-2.5 align-middle min-w-[230px]">
                          {primaryAidText ? (
                            <div className="space-y-0.5">
                              <div className="text-[12px] font-extrabold text-slate-900 uppercase leading-snug break-words">
                                <span className="inline-block text-[9.5px] font-extrabold tracking-wide text-indigo-700 bg-indigo-50 border border-indigo-200/80 rounded px-1 py-0.2 mr-1.5 align-middle">
                                  YARDIM TÜRÜ
                                </span>
                                {highlightMatch(primaryAidText, debouncedSearch)}
                              </div>
                              {rec.petitionSummary && rec.petitionSummary !== primaryAidText && (
                                <div
                                  className="text-[11px] text-slate-600 line-clamp-2 leading-snug"
                                  title={rec.petitionSummary}
                                >
                                  {highlightMatch(rec.petitionSummary, debouncedSearch)}
                                </div>
                              )}
                            </div>
                          ) : rec.petitionSummary ? (
                            <div
                              className="text-[11.5px] text-slate-700 line-clamp-3 leading-snug"
                              title={rec.petitionSummary}
                            >
                              {highlightMatch(rec.petitionSummary, debouncedSearch)}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">-</span>
                          )}
                        </td>

                        <td className="py-2 px-2.5 align-middle">
                          {rec.status === "reviewed" ? (
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-2.5 py-1.5 space-y-0.5">
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-emerald-800">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span>İncelendi</span>
                                </span>
                                <span className="text-[10px] font-mono font-bold text-emerald-700 tabular-nums">
                                  {formatDateDotTR(rec.reviewedAt)} •{" "}
                                  {rec.waitingDays === 0 ? "Aynı Gün" : `${rec.waitingDays}G`}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-700 truncate">
                                İnceleyen: <strong>{reviewerStaffName}</strong>
                              </div>
                              {rec.reviewNotes && (
                                <div
                                  className="text-[10.5px] text-emerald-950/90 line-clamp-1 font-medium"
                                  title={rec.reviewNotes}
                                >
                                  Not: {highlightMatch(rec.reviewNotes, debouncedSearch)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div
                              className={`rounded-xl border px-2.5 py-1.5 space-y-0.5 ${
                                rec.waitingDays >= 7
                                  ? "bg-red-50/90 border-red-300 text-red-950"
                                  : rec.waitingDays >= 3
                                    ? "bg-amber-50/90 border-amber-300 text-amber-950"
                                    : "bg-blue-50/80 border-blue-200 text-blue-950"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1.5">
                                <span className="inline-flex items-center gap-1 text-[11.5px] font-black tabular-nums">
                                  <Clock className="w-3 h-3 shrink-0" />
                                  <span>
                                    {rec.waitingDays === 0
                                      ? "Bugün (0 Gün)"
                                      : `${rec.waitingDays} Gündür Bekliyor`}
                                  </span>
                                </span>
                              </div>
                              <div className="text-[10.5px] text-slate-600 truncate">
                                Aktaran: <strong className="text-slate-800">{transferredStaffName}</strong>
                              </div>
                            </div>
                          )}
                        </td>

                        <td className="py-2 px-2.5 align-middle text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openCompleteReviewModal(rec, "complete")}
                              className={`h-7 px-2 rounded-lg text-[11px] font-extrabold text-white inline-flex items-center gap-1 transition-colors shrink-0 whitespace-nowrap shadow-2xs ${
                                rec.status === "reviewed"
                                  ? "bg-emerald-600 hover:bg-emerald-700"
                                  : "bg-blue-600 hover:bg-blue-700"
                              }`}
                              title={
                                rec.status === "reviewed"
                                  ? "İnceleme tarihini, personelini veya tespit notunu görüntüle / güncelle"
                                  : "Dilekçeyi incelendi olarak işaretle ve inceleme notu gir"
                              }
                            >
                              <ClipboardCheck className="w-3 h-3 shrink-0" />
                              <span>{rec.status === "reviewed" ? "Detay" : "İncele"}</span>
                            </button>

                            {rec.sourcePetitionId && (
                              <button
                                type="button"
                                disabled={loadingSourceId === rec._id}
                                onClick={() => handleOpenSourcePetition(rec)}
                                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-blue-600 text-slate-700 hover:text-white inline-flex items-center justify-center transition-colors shrink-0"
                                title="Asıl Dilekçe Metnini Görüntüle / Yazdır"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => openCompleteReviewModal(rec, "edit")}
                              className="w-7 h-7 rounded-lg text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 inline-flex items-center justify-center transition-colors shrink-0"
                              title="Kayıt Bilgilerini Düzenle"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            {rec.status === "reviewed" && isSuperAdmin && (
                              <button
                                type="button"
                                onClick={() => handleRevertReviewStatus(rec)}
                                className="w-7 h-7 rounded-lg text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-300/80 inline-flex items-center justify-center transition-colors shrink-0"
                                title="Tamamlandı Durumunu Geri Al (İnceleme Bekliyor'a Döndür)"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <button
                              type="button"
                              disabled={!canDeleteRecord}
                              onClick={() => handleDeleteReview(rec)}
                              className={`w-7 h-7 rounded-lg border inline-flex items-center justify-center transition-colors shrink-0 ${
                                canDeleteRecord
                                  ? "text-red-600 bg-red-50 hover:bg-red-100 border-red-200/80"
                                  : "text-slate-400 bg-slate-100 border-slate-200 opacity-45 cursor-not-allowed"
                              }`}
                              title={
                                canDeleteRecord
                                  ? "İncelenecekler Listesinden Kaldır (Asıl dilekçe silinmez)"
                                  : "İncelemesi tamamlanmış kayıtları yalnızca Süper Admin silebilir"
                              }
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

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
      {/* İNCELEME TAMAMLA / GÜNCELLE & DÜZENLE MODALI                      */}
      {/* ================================================================= */}
      {reviewModalRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => !savingModal && setReviewModalRecord(null)}
          />
          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 z-10 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-blue-100 text-blue-700">
                  <ClipboardCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">
                    {reviewModalMode === "complete"
                      ? "Dilekçe İnceleme Durumu & Sonuç Kaydı"
                      : "İncelenecek Dilekçe Bilgilerini Düzenle"}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Aktarım Tarihi: {formatDateDotTR(reviewModalRecord.transferredAt)} •{" "}
                    {reviewModalRecord.waitingLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewModalRecord(null)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveReviewModal} className="mt-4 space-y-4">
              {/* İnceleme Durumu Seçimi */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    İnceleme Durumu
                  </span>
                  <div className="inline-flex rounded-xl p-1 bg-slate-200/80 gap-1">
                    <button
                      type="button"
                      disabled={
                        reviewModalRecord.status === "reviewed" && !isSuperAdmin
                      }
                      title={
                        reviewModalRecord.status === "reviewed" && !isSuperAdmin
                          ? "Tamamlanmış inceleme durumunu yalnızca Süper Admin geri alabilir"
                          : undefined
                      }
                      onClick={() =>
                        setModalForm((prev) => ({ ...prev, status: "pending" }))
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition-all ${
                        reviewModalRecord.status === "reviewed" && !isSuperAdmin
                          ? "opacity-45 cursor-not-allowed text-slate-500"
                          : modalForm.status === "pending"
                            ? "bg-amber-600 text-white shadow-xs"
                            : "text-slate-700 hover:text-slate-900"
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>İnceleme Bekliyor</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setModalForm((prev) => ({
                          ...prev,
                          status: "reviewed",
                          reviewedAt: prev.reviewedAt || toInputDateValue(new Date()),
                          reviewedBy: prev.reviewedBy || currentUserId,
                        }))
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-extrabold inline-flex items-center gap-1 transition-all ${
                        modalForm.status === "reviewed"
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "text-slate-700 hover:text-slate-900"
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>İncelendi (Tamamlandı)</span>
                    </button>
                  </div>
                </div>

                {reviewModalRecord.status === "reviewed" && !isSuperAdmin && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-900">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>
                      Bu inceleme tamamlanmıştır. Tamamlandı durumunu geri alma veya kaydı
                      silme yetkisi yalnızca Süper Admin&apos;dedir.
                    </span>
                  </div>
                )}

                {modalForm.status === "reviewed" && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/80">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        İncelendiği Tarih <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="date"
                        required
                        value={modalForm.reviewedAt}
                        onChange={(e) =>
                          setModalForm((prev) => ({ ...prev, reviewedAt: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-600 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        İncelemeyi Yapan Personel <span className="text-red-600">*</span>
                      </label>
                      <select
                        value={modalForm.reviewedBy}
                        onChange={(e) =>
                          setModalForm((prev) => ({ ...prev, reviewedBy: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-600"
                      >
                        {stats.staffBreakdown.map((st) => (
                          <option key={st.userId} value={st.userId}>
                            {formatStaffDisplayName(st.name, st.role, st.email, "Personel")}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                    İnceleme Tespit / Sosyal İnceleme Sonuç Notu
                  </label>
                  <textarea
                    rows={3}
                    value={modalForm.reviewNotes}
                    onChange={(e) =>
                      setModalForm((prev) => ({
                        ...prev,
                        reviewNotes: e.target.value.toLocaleUpperCase("tr-TR"),
                      }))
                    }
                    placeholder="HANE ZİYARETİ VEYA SİSTEM İNCELEMESİ SONUCU TESPİT EDİLEN DURUMU YAZINIZ..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                  />
                </div>
              </div>

              {/* Vatandaş & Dilekçe Bilgileri */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Adı Soyadı <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={modalForm.citizenName}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const { tc, cleanText } = extractAndCleanTC(raw);
                      if (tc) {
                        setModalForm((prev) => ({
                          ...prev,
                          citizenName: (cleanText || prev.citizenName).toLocaleUpperCase("tr-TR"),
                          tcNo: tc,
                        }));
                        return;
                      }
                      setModalForm((prev) => ({
                        ...prev,
                        citizenName: raw.toLocaleUpperCase("tr-TR"),
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    T.C. Kimlik No <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    value={modalForm.tcNo}
                    onChange={(e) =>
                      setModalForm((prev) => ({
                        ...prev,
                        tcNo: e.target.value.replace(/\D/g, "").slice(0, 11),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600 tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Telefon No
                  </label>
                  <input
                    type="tel"
                    value={formatTurkishPhone(modalForm.phone)}
                    onChange={(e) =>
                      setModalForm((prev) => ({
                        ...prev,
                        phone: formatTurkishPhone(e.target.value),
                      }))
                    }
                    placeholder="0 5XX XXX XX XX"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Mahalle / Köy
                  </label>
                  <input
                    type="text"
                    value={modalForm.neighborhood}
                    onChange={(e) =>
                      setModalForm((prev) => ({
                        ...prev,
                        neighborhood: e.target.value.toLocaleUpperCase("tr-TR"),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Dilekçe Konusu
                  </label>
                  <input
                    type="text"
                    value={modalForm.subject}
                    onChange={(e) =>
                      setModalForm((prev) => ({
                        ...prev,
                        subject: e.target.value.toLocaleUpperCase("tr-TR"),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Açık Adres
                </label>
                <input
                  type="text"
                  value={modalForm.address}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const parsed = extractNeighborhoodAndAddress(raw);
                    if (parsed.neighborhood && parsed.remainingAddress.length > 0) {
                      setModalForm((prev) => ({
                        ...prev,
                        neighborhood: parsed.neighborhood || "",
                        address: parsed.remainingAddress,
                      }));
                      return;
                    }
                    setModalForm((prev) => ({
                      ...prev,
                      address: raw.toLocaleUpperCase("tr-TR"),
                    }));
                  }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Dilekçe Talep Özeti / Vatandaş Beyanı
                </label>
                <textarea
                  rows={2}
                  value={modalForm.petitionSummary}
                  onChange={(e) =>
                    setModalForm((prev) => ({
                      ...prev,
                      petitionSummary: e.target.value.toLocaleUpperCase("tr-TR"),
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingModal}
                  onClick={() => setReviewModalRecord(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs sm:text-sm font-bold hover:bg-slate-50"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={savingModal}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-extrabold shadow-md transition-colors disabled:opacity-50"
                >
                  {savingModal
                    ? "Kaydediliyor..."
                    : modalForm.status === "reviewed"
                      ? "İncelemeyi Tamamla & Kaydet"
                      : "Değişiklikleri Kaydet"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MANUEL YENİ İNCELENECEK DİLEKÇE EKLEME MODALI                     */}
      {/* ================================================================= */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 print:hidden">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => !savingAdd && setIsAddModalOpen(false)}
          />
          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 p-6 z-10 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-amber-100 text-amber-800">
                  <Plus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-extrabold text-slate-900">
                    Yeni İncelenecek Dilekçe Kaydı Ekle
                  </h3>
                  <p className="text-xs text-slate-500">
                    Dilekçe listelerinden tek tuşla aktarıma ek olarak buradan doğrudan da kayıt ekleyebilirsiniz.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddManualReview} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Dilekçe Türü
                  </label>
                  <select
                    value={addForm.petitionType}
                    onChange={(e) =>
                      setAddForm((prev) => ({
                        ...prev,
                        petitionType: e.target.value as "detayli" | "matbu",
                      }))
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-bold text-slate-900 focus:outline-none focus:border-blue-600"
                  >
                    <option value="detayli">Detaylı Dilekçe</option>
                    <option value="matbu">Matbu Dilekçe</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Adı Soyadı <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={addForm.citizenName}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const { tc, cleanText } = extractAndCleanTC(raw);
                      if (tc) {
                        setAddForm((prev) => ({
                          ...prev,
                          citizenName: (cleanText || prev.citizenName).toLocaleUpperCase("tr-TR"),
                          tcNo: tc,
                        }));
                        return;
                      }
                      setAddForm((prev) => ({
                        ...prev,
                        citizenName: raw.toLocaleUpperCase("tr-TR"),
                      }));
                    }}
                    placeholder="AD SOYAD"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-bold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    T.C. Kimlik No <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    value={addForm.tcNo}
                    onChange={(e) =>
                      setAddForm((prev) => ({
                        ...prev,
                        tcNo: e.target.value.replace(/\D/g, "").slice(0, 11),
                      }))
                    }
                    placeholder="11 Haneli T.C. No"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600 tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Telefon No
                  </label>
                  <input
                    type="tel"
                    value={formatTurkishPhone(addForm.phone)}
                    onChange={(e) =>
                      setAddForm((prev) => ({
                        ...prev,
                        phone: formatTurkishPhone(e.target.value),
                      }))
                    }
                    placeholder="0 5XX XXX XX XX"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-600 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Mahalle / Köy
                  </label>
                  <input
                    type="text"
                    value={addForm.neighborhood}
                    onChange={(e) =>
                      setAddForm((prev) => ({
                        ...prev,
                        neighborhood: e.target.value.toLocaleUpperCase("tr-TR"),
                      }))
                    }
                    placeholder="ADRESTEN OTOMATİK GELİR"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                    Dilekçe Konusu
                  </label>
                  <input
                    type="text"
                    value={addForm.subject}
                    onChange={(e) =>
                      setAddForm((prev) => ({
                        ...prev,
                        subject: e.target.value.toLocaleUpperCase("tr-TR"),
                      }))
                    }
                    placeholder="ÖRN: NAKDİ YARDIM TALEBİ"
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Açık Adres
                </label>
                <input
                  type="text"
                  value={addForm.address}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const parsed = extractNeighborhoodAndAddress(raw);
                    if (parsed.neighborhood && parsed.remainingAddress.length > 0) {
                      setAddForm((prev) => ({
                        ...prev,
                        neighborhood: parsed.neighborhood || "",
                        address: parsed.remainingAddress,
                      }));
                      return;
                    }
                    setAddForm((prev) => ({
                      ...prev,
                      address: raw.toLocaleUpperCase("tr-TR"),
                    }));
                  }}
                  placeholder="AÇIK ADRES YAPIŞTIRILDIĞINDA MAHALLE/KÖY OTOMATİK AYRILIR"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">
                  Dilekçe Talep Özeti / Açıklama
                </label>
                <textarea
                  rows={3}
                  value={addForm.petitionSummary}
                  onChange={(e) =>
                    setAddForm((prev) => ({
                      ...prev,
                      petitionSummary: e.target.value.toLocaleUpperCase("tr-TR"),
                    }))
                  }
                  placeholder="VATANDAŞIN DİLEKÇEDEKİ TALEBİ VEYA İNCELEME NOTU..."
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs sm:text-sm text-slate-900 focus:outline-none focus:border-blue-600 uppercase"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingAdd}
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-xs sm:text-sm font-bold hover:bg-slate-50"
                >
                  Vazgeç
                </button>
                <button
                  type="submit"
                  disabled={savingAdd}
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-extrabold shadow-md transition-colors disabled:opacity-50"
                >
                  {savingAdd ? "Kaydediliyor..." : "İncelenecekler Listesine Kaydet"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* ASIL KAYNAK DİLEKÇE A4 ÖNİZLEME MODALI                            */}
      {/* ================================================================= */}
      {sourcePreview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 print:static print:block print:p-0">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm print:hidden"
            onClick={() => setSourcePreview(null)}
          />
          <div className="relative w-full max-w-4xl bg-white rounded-3xl shadow-2xl border border-slate-100 p-6 z-10 max-h-[92vh] flex flex-col print:max-w-none print:max-h-none print:block print:shadow-none print:border-none print:p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 print:hidden">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 uppercase">
                  {sourcePreview.citizenName} ({sourcePreview.tcNo})
                </h3>
                <p className="text-xs text-slate-500">
                  Kaynak Dilekçe Tarihi: {formatDateDotTR(sourcePreview.createdAt)} • Alan Personel:{" "}
                  {formatStaffDisplayName(
                    sourcePreview.createdBy?.name,
                    undefined,
                    sourcePreview.createdBy?.email,
                    "-"
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Yazdır</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSourcePreview(null)}
                  className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto overflow-x-auto bg-slate-100 p-3 sm:p-6 rounded-2xl mt-4 print:bg-white print:p-0 print:mt-0">
              <div className="w-[210mm] min-w-[210mm] max-w-[210mm] min-h-[294mm] mx-auto bg-white shadow-md border border-slate-200 px-[14mm] py-[10mm] text-slate-900 print:shadow-none print:border-none flex flex-col justify-between">
                <div>
                  <div className="flex justify-center mb-1.5">
                    <img
                      src="/logo-vakif.jpg"
                      alt="Vakıf Logosu"
                      className="w-15 h-15 object-contain rounded-full"
                    />
                  </div>
                  <div
                    className={`text-slate-900 text-[13px] leading-[1.32] [&_p]:m-0 [&_table]:w-full [&_table]:!mt-[4pt] [&_table]:border-collapse [&_td]:!py-1 [&_td]:!px-2.5 [&_th]:!py-1 [&_th]:!px-2.5 ${
                      sourcePreview.petitionType === "matbu"
                        ? "[&_td]:!border-0 [&_th]:!border-0"
                        : "[&_td]:border [&_td]:border-black [&_th]:border [&_th]:border-black"
                    }`}
                    dangerouslySetInnerHTML={{ __html: sourcePreview.htmlContent }}
                  />
                </div>
                <div className="pt-6 mt-4 flex justify-between items-end gap-6 text-[10.5px] leading-snug text-slate-600 select-none">
                  <div className="space-y-0.5">
                    <p>Babademirtaş Mahallesi Sebil Sokak No:15/EDİRNE</p>
                    <p>Telefon No: 0 (284) 2120957 Faks No: 0(284) 2120957</p>
                    <p>e-Posta: edirnesydv@gmail.com</p>
                  </div>
                  <div className="space-y-0.5 text-left min-w-[200px]">
                    <p>
                      Bilgi için:{" "}
                      {formatStaffDisplayName(
                        sourcePreview.createdBy?.name,
                        undefined,
                        sourcePreview.createdBy?.email
                      )}
                    </p>
                    <p>
                      {formatStaffDisplayTitle(
                        sourcePreview.createdBy?.title,
                        undefined,
                        sourcePreview.createdBy?.name,
                        sourcePreview.createdBy?.email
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
        confirmText={confirmState.confirmText || "Onayla"}
        isLoading={confirmState.isLoading}
        onConfirm={confirmState.onConfirm}
        onClose={() => setConfirmState((p) => ({ ...p, isOpen: false }))}
      />
    </div>
  );
}
