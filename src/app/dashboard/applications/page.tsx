"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  FileSpreadsheet,
  UploadCloud,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  FileText,
  Trash2,
  Edit3,
  ShieldCheck,
  UserCheck,
  X,
  RefreshCw,
  FolderOpen,
  ArrowRight,
  Hash,
  User as UserIcon,
  Phone,
  MapPin,
  HelpCircle,
  Layers,
  Sparkles,
  SlidersHorizontal,
  Calendar,
  ArrowUpDown,
  Download,
  RotateCcw,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Database,
  Users as UsersIcon,
  Heart,
  Archive,
  Clock,
  Copy,
  BarChart3,
} from "lucide-react";
import {
  turkishIncludes,
  toTurkishRegexPattern,
  cleanHeaderKey,
  exportStyledApplicationExcel,
  extractAndCleanTC,
  extractNeighborhoodAndAddress,
  parseDateOrExtractDate,
  matchEdirneMahalleKoy,
  isHeaderRow,
} from "@/lib/turkish";
import ModernConfirmDialog, { DialogType } from "@/components/ModernConfirmDialog";

interface ApplicationFileRecord {
  _id: string;
  applicationNo: string;
  applicationNoSeq: number;
  sheetName?: string;
  applicantName: string;
  spouseName?: string;
  tcNo: string;
  spouseTcNo?: string;
  helpType?: string;
  neighborhood?: string;
  phone: string;
  address: string;
  fileStatus: string;
  applicationDate?: string | null;
  notes?: string;
  importBatchId?: string;
  importBatchName?: string;
  extraData?: Record<string, any>;
  columnHeaders?: string[];
  createdBy?: { name: string; email: string };
  updatedBy?: { name: string; email: string };
  createdAt: string;
  updatedAt: string;
}

interface SheetTabInfo {
  name: string;
  count: number;
  columnHeaders: string[];
}

interface ImportBatchInfo {
  _id: string;
  name: string;
  count: number;
  firstCreatedAt: string;
  lastCreatedAt: string;
}

/**
 * Başvuru numarasındaki sabit kurum ön ekini (#102201-) ve asıl önemli sıra numarasını ayrıştırır
 */
function parseApplicationNoParts(rawVal: string): {
  prefix: string;
  mainNo: string;
  fullNo: string;
} {
  const clean = String(rawVal || "").replace(/^#/, "").trim();
  const match =
    clean.match(/^(102201\s*[-/]\s*)(.+)$/i) ||
    clean.match(/^(102201)(.+)$/i) ||
    clean.match(/^(\d{5,}\s*[-/]\s*)(.+)$/);
  if (match && match[2] && match[2].trim()) {
    const rawPrefix = match[1].replace(/\s+/g, "");
    const normalizedPrefix =
      rawPrefix === "102201" && !rawPrefix.endsWith("-") ? "102201-" : rawPrefix;
    const rawMain = match[2].replace(/^[-/\s]+/, "").trim();
    return {
      prefix: normalizedPrefix,
      mainNo: rawMain || clean,
      fullNo: clean,
    };
  }
  return {
    prefix: "",
    mainNo: clean,
    fullNo: clean,
  };
}

/**
 * Sayfalama numaralarını mükerrerlik olmadan ardışık ve güvenli şekilde hesaplar
 */
function getPaginationPages(current: number, total: number, maxVisible = 5): number[] {
  if (total <= 0) return [1];
  if (total <= maxVisible) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  let start = current - Math.floor(maxVisible / 2);
  let end = current + Math.floor(maxVisible / 2);
  if (start < 1) {
    start = 1;
    end = maxVisible;
  }
  if (end > total) {
    end = total;
    start = total - maxVisible + 1;
  }
  const pages: number[] = [];
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  return pages;
}

/**
 * ISO tarih stringlerini veya Date nesnelerini GG.AA.YYYY (örn: 16.11.2026) formatına çevirir
 */
function formatTurkishDate(val: any): string | null {
  if (!val) return null;
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null;
    return `${String(val.getDate()).padStart(2, "0")}.${String(val.getMonth() + 1).padStart(
      2,
      "0"
    )}.${val.getFullYear()}`;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}(T|\s|$)/.test(trimmed)) {
      const d = new Date(trimmed);
      if (!isNaN(d.getTime())) {
        return `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(
          2,
          "0"
        )}.${d.getFullYear()}`;
      }
    }
  }
  return null;
}

/**
 * Arama terimini metin içinde vurgular (ISO tarihleri GG.AA.YYYY formatına çevirir ve Türkçe karakter duyarlı vurgular)
 */
function highlightText(rawText: string, query: string): React.ReactNode {
  if (!rawText) return rawText;
  const text = String(rawText).replace(
    /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/g,
    (m) => formatTurkishDate(m) || m
  );
  const cleanQuery = query.trim();
  if (!cleanQuery) return text;
  const pattern = toTurkishRegexPattern(cleanQuery);
  try {
    const regex = new RegExp(`(${pattern})`, "gi");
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

const moduleAppFilesCache = new Map<
  string,
  {
    records: ApplicationFileRecord[];
    pagination: { page: number; limit: number; totalRecords: number; totalPages: number };
    stats: {
      totalCount: number;
      emptyCount: number;
      activeCount: number;
      nextApplicationNo: string | number;
      nextSeqNumber?: number;
      sheetPrefix?: string;
    };
    sheets?: SheetTabInfo[];
    activeColumns?: string[];
    canManage?: boolean;
  }
>();

export default function ApplicationsPage() {
  const { data: session } = useSession();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Önbellek Sistemi (Cache): Sayfalar arası geçişte bile anında açılan modül seviyesi önbellek
  const cacheRef = useRef(moduleAppFilesCache);

  const [records, setRecords] = useState<ApplicationFileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [canManage, setCanManage] = useState(false);

  // Sekmeli Görünüm (Sheet Tabs) Durumları - Her sekme ayrı listelenir
  const [sheets, setSheets] = useState<SheetTabInfo[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>("YENİ BAŞVURU KAYIT");
  const [activeView, setActiveView] = useState<"list" | "istatistik">("list");
  const [activeTableColumns, setActiveTableColumns] = useState<string[]>([]);

  // Çoklu Excel Sekme Yükleme Durumları
  const [parsedSheets, setParsedSheets] = useState<{
    [key: string]: { rows: any[]; columns: string[] };
  }>({});
  const [sheetNamesList, setSheetNamesList] = useState<string[]>([]);
  const [activePreviewSheet, setActivePreviewSheet] = useState<string>("");
  const [selectedUploadSheets, setSelectedUploadSheets] = useState<{ [key: string]: boolean }>({});

  // Sayfalama (Pagination) Durumları
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRecords, setTotalRecords] = useState(0);

  // Arama & Filtreleme Durumları
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterTab, setFilterTab] = useState<"all" | "active" | "empty">("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [dateStart, setDateStart] = useState("");
  const [dateEnd, setDateEnd] = useState("");
  const [minNo, setMinNo] = useState("");
  const [maxNo, setMaxNo] = useState("");
  // Varsayılan sıralama: Son kayıttan ilk kayıta doğru (no_desc)
  const [sortBy, setSortBy] = useState<
    "no_desc" | "no_asc" | "date_desc" | "date_asc" | "name_asc" | "name_desc"
  >("no_desc");
  const [isAdvancedFilterOpen, setIsAdvancedFilterOpen] = useState(false);
  const [isMobileSearchFocused, setIsMobileSearchFocused] = useState(false);
  const searchSectionRef = useRef<HTMLDivElement | null>(null);

  // Masaüstünde açılışta otomatik odakla; mobilde sanal klavyeyi zorla açma
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) {
      searchInputRef.current?.focus();
    }
  }, []);

  // Arama girdisini anlık ve kesintisiz 50ms gecikmeli tetikleme (Debounce)
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 50);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  // '/' kısayolu ile arama kutusuna hızlı odaklanma
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA" &&
        document.activeElement?.tagName !== "SELECT"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleCopyFileNo = useCallback((id: string, fileNo: string) => {
    const cleanNo = String(fileNo || "").replace(/^#/, "").trim();
    if (!cleanNo) return;
    navigator.clipboard?.writeText(cleanNo).then(() => {
      setCopiedId(id);
      toast.success(`Dosya No kopyalandı: ${cleanNo}`);
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    }).catch(() => {});
  }, []);

  const [stats, setStats] = useState<{
    totalCount: number;
    emptyCount: number;
    activeCount: number;
    nextApplicationNo: string | number;
    nextSeqNumber?: number;
    sheetPrefix?: string;
  }>({
    totalCount: 0,
    emptyCount: 0,
    activeCount: 0,
    nextApplicationNo: "1",
    nextSeqNumber: 1,
    sheetPrefix: "",
  });

  // Modern Dialog State
  const [dialogState, setDialogState] = useState<{
    isOpen: boolean;
    title: string;
    message: React.ReactNode;
    details?: React.ReactNode;
    type: DialogType;
    confirmText?: string;
    cancelText?: string;
    onConfirm?: () => void;
    onClose?: () => void;
    secondaryAction?: {
      text: string;
      onClick: () => void;
      className?: string;
    };
    isLoading?: boolean;
  }>({
    isOpen: false,
    title: "",
    message: null,
    type: "question",
    isLoading: false,
  });

  // Record Form Modal State
  const [isFormModalOpen, setIsFormModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<ApplicationFileRecord | null>(null);
  const [targetEmptyFileId, setTargetEmptyFileId] = useState<string | null>(null);
  const [formPrefix, setFormPrefix] = useState("");
  const [formSeqNo, setFormSeqNo] = useState("");

  const [formData, setFormData] = useState({
    applicationNo: "",
    applicantName: "",
    spouseName: "",
    tcNo: "",
    spouseTcNo: "",
    helpType: "",
    neighborhood: "",
    phone: "",
    address: "",
    applicationDate: "",
    fileStatus: "Aktif",
    notes: "",
  });

  // Excel Upload Modal State
  const [isExcelModalOpen, setIsExcelModalOpen] = useState(false);
  const [parsedRows, setParsedRows] = useState<any[]>([]);
  const [excelFileName, setExcelFileName] = useState("");
  const [uploadingExcel, setUploadingExcel] = useState(false);
  const [detectedColumns, setDetectedColumns] = useState<string[]>([]);
  const [customMapping, setCustomMapping] = useState({
    applicationNo: "",
    applicantName: "",
    spouseName: "",
    helpType: "",
    applicationDate: "",
    neighborhood: "",
    tcNo: "",
    phone: "",
    address: "",
  });

  // Excel Dosyalarını Yönet / Sil Modalı
  const [isBatchManageModalOpen, setIsBatchManageModalOpen] = useState(false);
  const [importBatches, setImportBatches] = useState<ImportBatchInfo[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);

  // Modern Excel Dışa Aktarma Modalı (Tüm Kullanıcılar İçin)
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportScope, setExportScope] = useState<"page" | "filtered" | "all" | "active" | "empty">("filtered");
  const [exportInstitutionName, setExportInstitutionName] = useState(
    "T.C. SOSYAL YARDIMLAŞMA VE DAYANIŞMA VAKFI BAŞKANLIĞI"
  );
  const [exportReportTitle, setExportReportTitle] = useState(
    "HANE VE BAŞVURU DOSYALARI CETVELİ"
  );

  const [isSuperAdminSyncing, setIsSuperAdminSyncing] = useState(false);
  const isSuperAdmin = session?.user?.role === "superadmin";

  // Önbellek Sıfırlama
  const invalidateCache = useCallback(() => {
    cacheRef.current.clear();
  }, []);

  // Kayıtları Sunucudan veya Önbellekten Çekme (İlk açılışta en büyük numaralı dosyaları anında lazy-load getirir, geri kalanını arka planda tamamlar)
  const fetchRecords = useCallback(async (ignoreCache = false, backgroundHydrate = false) => {
    const cleanSearch = debouncedSearch.trim();
    const cacheKey = `${selectedSheet}_${currentPage}_${pageSize}_${filterTab}_${statusFilter}_${cleanSearch}_${dateStart}_${dateEnd}_${minNo}_${maxNo}_${sortBy}`;

    // Önbellek kontrolü (Hemen Ara-Bul)
    if (!ignoreCache && !backgroundHydrate && cacheRef.current.has(cacheKey)) {
      const cached = cacheRef.current.get(cacheKey)!;
      setRecords(cached.records);
      setTotalPages(cached.pagination.totalPages);
      setTotalRecords(cached.pagination.totalRecords);
      setStats(cached.stats as any);
      if (cached.sheets?.length) setSheets(cached.sheets);
      if (cached.activeColumns?.length) setActiveTableColumns(cached.activeColumns);
      if (typeof cached.canManage === "boolean") setCanManage(cached.canManage);
      setLoading(false);
      return;
    }

    if (!backgroundHydrate && abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    if (!backgroundHydrate) {
      abortControllerRef.current = controller;
      setLoading(true);
    } else {
      setIsSuperAdminSyncing(true);
    }

    try {
      const params = new URLSearchParams();
      params.append("page", String(currentPage));
      params.append("limit", String(pageSize));
      params.append("sortBy", sortBy);
      if (!backgroundHydrate && !cleanSearch && sortBy === "no_desc" && !dateStart && !dateEnd) {
        params.append("fast", "1");
      }
      if (selectedSheet) params.append("sheet", selectedSheet);

      if (cleanSearch) params.append("search", cleanSearch);
      if (filterTab !== "all") params.append("status", filterTab);
      else if (statusFilter !== "all") params.append("status", statusFilter);

      if (dateStart) params.append("dateStart", dateStart);
      if (dateEnd) params.append("dateEnd", dateEnd);

      const res = await fetch(`/api/application-files?${params.toString()}`, {
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json();
        const recs = data.records || [];
        setRecords(recs);
        setCanManage(Boolean(data.canManage));

        if (data.sheets && data.sheets.length > 0) {
          // YENİ BAŞVURU KAYIT sekmesi her zaman en başta yer alsın
          const sortedSheets = [...data.sheets].sort((a: any, b: any) => {
            if (a.name === "YENİ BAŞVURU KAYIT") return -1;
            if (b.name === "YENİ BAŞVURU KAYIT") return 1;
            return a.name.localeCompare(b.name, "tr");
          });
          setSheets(sortedSheets);
          // Eğer seçili sekme yoksa veya listede yoksa, YENİ BAŞVURU KAYIT sekmesini seç
          if (!selectedSheet || !sortedSheets.some((s: any) => s.name === selectedSheet)) {
            const defSheet = (sortedSheets.find((s: any) => s.name === "YENİ BAŞVURU KAYIT")?.name) || data.activeSheet || sortedSheets[0].name;
            setSelectedSheet(defSheet);
          }
        }
        if (data.activeColumns && data.activeColumns.length > 0) {
          setActiveTableColumns(data.activeColumns);
        } else if (recs.length > 0) {
          const cols =
            recs[0].columnHeaders && recs[0].columnHeaders.length > 0
              ? recs[0].columnHeaders
              : recs[0].extraData
              ? Object.keys(recs[0].extraData)
              : [];
          if (cols.length > 0) setActiveTableColumns(cols);
        }

        if (data.pagination) {
          setTotalPages(data.pagination.totalPages || 1);
          setTotalRecords(data.pagination.totalRecords || 0);
        }
        if (data.stats) {
          setStats(data.stats);
        }

        if (data.cacheWarm !== false) {
          // Tam önbellek hazırsa istemci önbelleğine kaydet
          cacheRef.current.set(cacheKey, {
            records: recs,
            pagination: data.pagination || { page: currentPage, limit: pageSize, totalRecords: recs.length, totalPages: 1 },
            stats: data.stats || { totalCount: 0, emptyCount: 0, activeCount: 0, nextApplicationNo: "1", nextSeqNumber: 1, sheetPrefix: "" },
            sheets: data.sheets,
            activeColumns: data.activeColumns,
            canManage: Boolean(data.canManage),
          });
        } else if (!backgroundHydrate) {
          // İlk sayfa (en büyük numaralı dosyalar) anında ekrana basıldı; şimdi ekranı bloklamadan tam arşivi arka planda tamamla
          setTimeout(() => {
            void fetchRecords(true, true);
          }, 120);
        }
      } else if (!backgroundHydrate) {
        toast.error("Dosya kayıtları yüklenemedi.");
      }
    } catch (e: any) {
      if (e?.name === "AbortError") return;
      if (!backgroundHydrate) {
        console.error(e);
        toast.error("Sunucu ile bağlantı kurulamadı.");
      }
    } finally {
      if (!backgroundHydrate && abortControllerRef.current === controller) {
        setLoading(false);
      }
      if (backgroundHydrate) {
        setIsSuperAdminSyncing(false);
      }
    }
  }, [selectedSheet, currentPage, pageSize, filterTab, statusFilter, debouncedSearch, dateStart, dateEnd, minNo, maxNo, sortBy]);

  // Sekme Seçimi Değiştiğinde (Her sekme tamamen bağımsız gösterilir)
  const handleSelectSheet = (sName: string) => {
    setActiveView("list");
    setSelectedSheet(sName);
    setCurrentPage(1);
    const sObj = sheets.find((item) => item.name === sName);
    if (sObj && sObj.columnHeaders && sObj.columnHeaders.length > 0) {
      setActiveTableColumns(sObj.columnHeaders);
    }
  };

  useEffect(() => {
    if (session) {
      fetchRecords();
    }
  }, [session, selectedSheet, currentPage, pageSize, filterTab, statusFilter, sortBy, debouncedSearch, dateStart, dateEnd]);

  // Arama değiştiğinde 1. sayfaya dön
  const handleSearchChange = (val: string) => {
    setSearchTerm(val);
    setCurrentPage(1);
    if (!val.trim()) {
      setDebouncedSearch("");
    }
  };

  // İçe Aktarılan Excel Paketlerini Getir
  const fetchImportBatches = async () => {
    setLoadingBatches(true);
    try {
      const res = await fetch("/api/application-files/import");
      if (res.ok) {
        const data = await res.json();
        setImportBatches(data.batches || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoadingBatches(false);
    }
  };

  // Belirli bir Excel Yükleme Paketini Sil
  const handleDeleteBatch = (batch: ImportBatchInfo) => {
    // Katman çakışması veya arkada kalma olmaması için aktif modalı kapat
    setIsBatchManageModalOpen(false);

    setDialogState({
      isOpen: true,
      isLoading: false,
      type: "danger",
      title: "Excel Yükleme Paketini Sil",
      message: (
        <span>
          <strong>{batch.name || "Excel Paketi"}</strong> kapsamında yüklenmiş olan{" "}
          <strong>{batch.count} adet</strong> dosya kaydını sistemden silmek istediğinize emin misiniz? Bu işlem geri alınamaz.
        </span>
      ),
      confirmText: "Evet, Paketi Sil",
      cancelText: "Vazgeç",
      onClose: () => {
        setDialogState((prev) => ({ ...prev, isOpen: false }));
        setIsBatchManageModalOpen(true);
      },
      onConfirm: async () => {
        setDialogState((prev) => ({ ...prev, isLoading: true }));
        try {
          const res = await fetch(`/api/application-files/import?batchId=${batch._id}`, {
            method: "DELETE",
          });
          const data = await res.json();
          if (res.ok) {
            toast.success(data.message || "Excel paketi başarıyla silindi.");
            setDialogState((prev) => ({ ...prev, isOpen: false, isLoading: false }));
            invalidateCache();
            fetchRecords(true);
            fetchImportBatches();
            setIsBatchManageModalOpen(true);
          } else {
            toast.error(data.error || "Silinemedi.");
            setDialogState((prev) => ({ ...prev, isLoading: false }));
            setIsBatchManageModalOpen(true);
          }
        } catch (e) {
          toast.error("Bir hata oluştu.");
          setDialogState((prev) => ({ ...prev, isLoading: false }));
          setIsBatchManageModalOpen(true);
        }
      },
    });
  };

  // Tüm Başvuru Dosyalarını Sıfırla (Süper Admin veya Yetkili Kullanıcı)
  const handleClearAllRecords = () => {
    // Katman çakışması veya arkada kalma olmaması için aktif modalı HEMEN kapat
    setIsBatchManageModalOpen(false);

    setDialogState({
      isOpen: true,
      isLoading: false,
      type: "danger",
      title: "DİKKAT: TÜM DOSYA VERİTABANINI SIFIRLA",
      message: (
        <div className="space-y-2">
          <p className="text-red-700 font-semibold text-base">
            Sistemde kayıtlı bulunan tüm ({stats.totalCount}) başvuru ve hane dosyası tamamen silinecektir!
          </p>
          <p className="text-xs text-slate-500">
            Bu işlem tüm geçmiş kayıtları ve sekmeleri kalıcı olarak temizler. Eski kayıtlar silindikten sonra yeni Excel dosyanızı sekmeleriyle birlikte sıfırdan rahatlıkla yükleyebilirsiniz.
          </p>
        </div>
      ),
      confirmText: "TÜM KAYITLARI SİL",
      cancelText: "İptal",
      onClose: () => {
        setDialogState((prev) => ({ ...prev, isOpen: false }));
        setIsBatchManageModalOpen(true);
      },
      onConfirm: async () => {
        setDialogState((prev) => ({ ...prev, isLoading: true }));
        try {
          const res = await fetch("/api/application-files/import?clearAll=true", {
            method: "DELETE",
          });
          const data = await res.json();
          if (res.ok) {
            toast.success(data.message || "Tüm dosya kayıtları silindi.");
            setDialogState((prev) => ({ ...prev, isOpen: false, isLoading: false }));
            invalidateCache();
            setSelectedSheet("YENİ BAŞVURU KAYIT");
            fetchRecords(true);
            fetchImportBatches();
          } else {
            toast.error(data.error || "Silinemedi.");
            setDialogState((prev) => ({ ...prev, isLoading: false }));
            setIsBatchManageModalOpen(true);
          }
        } catch (e) {
          toast.error("Bir hata oluştu.");
          setDialogState((prev) => ({ ...prev, isLoading: false }));
          setIsBatchManageModalOpen(true);
        }
      },
    });
  };

  // Filtre Sıfırlama
  const handleResetFilters = () => {
    setSearchTerm("");
    setFilterTab("all");
    setStatusFilter("all");
    setDateStart("");
    setDateEnd("");
    setMinNo("");
    setMaxNo("");
    setSortBy("no_desc");
    setCurrentPage(1);
    toast.success("Filtreler sıfırlandı.");
  };

  const hasActiveFilters =
    searchTerm ||
    filterTab !== "all" ||
    statusFilter !== "all" ||
    dateStart ||
    dateEnd ||
    minNo ||
    maxNo ||
    sortBy !== "no_desc";

  // ---------------------------------------------------------
  // MANUEL DOSYA EKLEME (Sabit Kod + Otomatik Sıradaki No Desteği)
  // ---------------------------------------------------------
  const handleStartManualCreate = () => {
    openFormModalForNew();
  };

  const openFormModalForNew = () => {
    setEditingRecord(null);
    setTargetEmptyFileId(null);

    // Aktif sekmenin ön eki (örn: YENİ BAŞVURU KAYIT için 102201-) ve sıradaki numarası
    const pfx =
      stats.sheetPrefix !== undefined
        ? stats.sheetPrefix
        : selectedSheet === "YENİ BAŞVURU KAYIT"
        ? "102201-"
        : "";
    const nextSeq = stats.nextSeqNumber
      ? String(stats.nextSeqNumber)
      : stats.nextApplicationNo
      ? String(stats.nextApplicationNo).replace(pfx, "")
      : "1";

    setFormPrefix(pfx);
    setFormSeqNo(nextSeq);
    setFormData({
      applicationNo: pfx ? `${pfx}${nextSeq}` : nextSeq,
      applicantName: "",
      spouseName: "",
      tcNo: "",
      spouseTcNo: "",
      helpType: "",
      neighborhood: "",
      phone: "",
      address: "",
      applicationDate: new Date().toISOString().split("T")[0],
      fileStatus: "Aktif",
      notes: "",
    });
    setIsFormModalOpen(true);
  };

  const openFormModalForEmpty = (emptyFile: ApplicationFileRecord) => {
    setEditingRecord(null);
    setTargetEmptyFileId(emptyFile._id);

    // Başvuru numarasından sabit ön eki ve sıra numarasını ayıkla
    const match = String(emptyFile.applicationNo).trim().match(/^(.*?)(0*[1-9]\d*|0)$/);
    if (match && match[1]) {
      setFormPrefix(match[1]);
      setFormSeqNo(match[2]);
    } else {
      setFormPrefix("");
      setFormSeqNo(emptyFile.applicationNo);
    }

    setFormData({
      applicationNo: emptyFile.applicationNo,
      applicantName: "",
      spouseName: emptyFile.spouseName || "",
      tcNo: emptyFile.tcNo || "",
      spouseTcNo: emptyFile.spouseTcNo || "",
      helpType: emptyFile.helpType || "",
      neighborhood: emptyFile.neighborhood || "",
      phone: emptyFile.phone || "",
      address: emptyFile.address || "",
      applicationDate: emptyFile.applicationDate ? new Date(emptyFile.applicationDate).toISOString().split("T")[0] : "",
      fileStatus: "Aktif",
      notes: emptyFile.notes || "",
    });
    setIsFormModalOpen(true);
  };

  const openFormModalForEdit = (record: ApplicationFileRecord) => {
    setEditingRecord(record);
    setTargetEmptyFileId(null);

    // Başvuru numarasından sabit ön eki ve sıra numarasını ayıkla
    const match = String(record.applicationNo).trim().match(/^(.*?)(0*[1-9]\d*|0)$/);
    if (match && match[1]) {
      setFormPrefix(match[1]);
      setFormSeqNo(match[2]);
    } else {
      setFormPrefix("");
      setFormSeqNo(record.applicationNo);
    }

    setFormData({
      applicationNo: record.applicationNo,
      applicantName: record.applicantName || "",
      spouseName: record.spouseName || "",
      tcNo: record.tcNo || "",
      spouseTcNo: record.spouseTcNo || "",
      helpType: record.helpType || "",
      neighborhood: record.neighborhood || "",
      phone: record.phone || "",
      address: record.address || "",
      applicationDate: record.applicationDate ? new Date(record.applicationDate).toISOString().split("T")[0] : "",
      fileStatus: record.fileStatus || "Aktif",
      notes: record.notes || "",
    });
    setIsFormModalOpen(true);
  };

  // Kayıt Formunu Gönder
  const handleSubmitRecord = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanSeq = formSeqNo.trim().replace(formPrefix, "");
    if (!cleanSeq) {
      toast.error("Lütfen Başvuru / Dosya Numarasını giriniz.");
      return;
    }

    const fullAppNo = formPrefix ? `${formPrefix}${cleanSeq}` : cleanSeq;

    // İstemci tarafı anlık mükerrerlik kontrolü (Aynı sekmede iki dosya aynı numaraya sahip olamaz)
    const isDuplicate = records.some(
      (r) =>
        r.applicationNo.toLowerCase() === fullAppNo.toLowerCase() &&
        (!editingRecord || r._id !== editingRecord._id)
    );
    if (isDuplicate) {
      toast.error(`"${fullAppNo}" başvuru numarası bu sekmede zaten mevcut! Lütfen farklı bir numara girin.`);
      return;
    }

    const payload = {
      ...formData,
      applicationNo: fullAppNo,
      sheetName: selectedSheet || "YENİ BAŞVURU KAYIT",
      targetRecordId: targetEmptyFileId,
    };

    try {
      if (editingRecord) {
        const res = await fetch(`/api/application-files/${editingRecord._id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || "Güncelleme başarısız.");
        }
        toast.success("Dosya kaydı başarıyla güncellendi.");
      } else {
        const res = await fetch("/api/application-files", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const errData = await res.json();
          throw new Error(errData.error || "Kayıt eklenemedi.");
        }
        toast.success(
          targetEmptyFileId ? "Boş dosya başarıyla dolduruldu." : "Yeni dosya kaydı başarıyla oluşturuldu."
        );
      }

      setIsFormModalOpen(false);
      invalidateCache();
      fetchRecords(true);
    } catch (err: any) {
      toast.error(err.message || "Bir hata oluştu.");
    }
  };

  // Tekil Kayıt Silme Onayı
  const handleDeleteRecord = (record: ApplicationFileRecord) => {
    setDialogState({
      isOpen: true,
      isLoading: false,
      type: "danger",
      title: "Dosya Kaydını Sil",
      message: (
        <span>
          <strong>#{record.applicationNo}</strong> nolu dosya kaydını ({record.applicantName || "Boş Dosya"}) silmek istediğinize emin misiniz? Bu işlem geri alınamaz.
        </span>
      ),
      confirmText: "Evet, Sil",
      cancelText: "Vazgeç",
      onConfirm: async () => {
        setDialogState((prev) => ({ ...prev, isLoading: true }));
        try {
          const res = await fetch(`/api/application-files/${record._id}`, { method: "DELETE" });
          if (res.ok) {
            toast.success("Kayıt silindi.");
            setDialogState((prev) => ({ ...prev, isOpen: false, isLoading: false }));
            invalidateCache();
            fetchRecords(true);
          } else {
            const data = await res.json();
            toast.error(data.error || "Silinemedi.");
            setDialogState((prev) => ({ ...prev, isLoading: false }));
          }
        } catch (e) {
          toast.error("Bir hata oluştu.");
          setDialogState((prev) => ({ ...prev, isLoading: false }));
        }
      },
    });
  };

  // ---------------------------------------------------------
  // EXCEL DOSYASI OKUMA & İÇE AKTARMA (IMPORT - ÇOKLU SEKME DESTEĞİ)
  // ---------------------------------------------------------
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setExcelFileName(file.name);
    const reader = new FileReader();

    reader.onload = async (evt) => {
      try {
        const XLSX = await import("xlsx");
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: "binary", cellDates: true });
        const sheetNames = wb.SheetNames;

        if (!sheetNames || sheetNames.length === 0) {
          toast.error("Excel dosyasında sayfa bulunamadı.");
          return;
        }

        const allSheetsData: { [key: string]: { rows: any[]; columns: string[] } } = {};
        const checkboxes: { [key: string]: boolean } = {};
        let totalRows = 0;

        for (const sName of sheetNames) {
          const ws = wb.Sheets[sName];
          const rawRows: any[] = XLSX.utils.sheet_to_json(ws, { defval: "" });
          
          // Sadece geçerli sütunları al (En fazla 6 sütun, __EMPTY veya boş olanları tamamen hariç tut)
          const allRawCols = rawRows.length > 0 ? Object.keys(rawRows[0]) : [];
          const validCols = allRawCols
            .filter((c) => c && typeof c === "string" && !c.startsWith("__EMPTY") && c.trim() !== "")
            .slice(0, 6);

          // Mahalle/Köy ve Yardım Türü sütun başlıklarını tespit et
          const mahalleCol = validCols.find((c) => /mahalle|köy|koy|yerleşim/i.test(cleanHeaderKey(c))) || "MAHALLE/KÖY";
          const helpCol = validCols.find((c) => /yardım|yardim/i.test(cleanHeaderKey(c)));

          // Tamamen boş satırları ayıkla, mükerrer başlık satırlarını atla ve kaymış Edirne Mahalle/Köy kayıtlarını düzelt
          const cleanRows: any[] = [];
          for (const r of rawRows) {
            // Başlık satırı kontrolü: Eğer satırdaki değerler sütun başlıkları ise atla!
            if (isHeaderRow(r)) {
              continue;
            }

            let hasData = false;
            const cleanRow: Record<string, any> = {};
            for (const col of validCols) {
              const val = r[col];
              cleanRow[col] = val !== undefined && val !== null ? val : "";
              if (String(cleanRow[col]).trim() !== "") {
                hasData = true;
              }
            }

            // KURAL: Eğer mahalle/köy sütunundaki değer boşsa veya geçerli bir Edirne mahalle/köy adı değilse;
            // bir sonraki sütunlardaki hücreleri kontrol et. Eğer Edirne mahalle/köy adı varsa o alana ekle;
            // mahalle veya köy adı dışında başka bir durum (örn: telefon, not vb.) var ise diğer sütunda o veri kalacak.
            const currentMahalleVal = cleanRow[mahalleCol];
            const directMahalleMatch = matchEdirneMahalleKoy(currentMahalleVal);

            if (directMahalleMatch) {
              cleanRow[mahalleCol] = directMahalleMatch;
            } else {
              // Satırdaki diğer hücrelerde (özellikle sonraki sütun / __EMPTY) Edirne mahalle/köyü var mı?
              let shiftedMahalle: string | null = null;
              for (const [key, cellVal] of Object.entries(r)) {
                if (key === mahalleCol) continue;
                const match = matchEdirneMahalleKoy(cellVal);
                if (match) {
                  shiftedMahalle = match;
                  break;
                }
              }

              if (shiftedMahalle) {
                // Eğer mahalle sütununda önceden başka bir veri varsa (örn: "GSS", "VERİ AKTARIMI")
                // ve yardım türü sütunu boşsa ya da sadece tarih içeriyorsa, bu veriyi yardım türüne koru:
                const prevStr = String(currentMahalleVal || "").trim();
                if (prevStr && helpCol && (!cleanRow[helpCol] || /^\d{1,2}[./\-]\d{1,2}[./\-]\d{2,4}$/.test(String(cleanRow[helpCol])))) {
                  cleanRow[helpCol] = prevStr;
                }
                cleanRow[mahalleCol] = shiftedMahalle;
                hasData = true;
              }
            }

            // Satırda en az bir alanda veri varsa listeye al, tamamen boşsa yok say
            if (hasData) {
              cleanRows.push(cleanRow);
            }
          }

          allSheetsData[sName] = { rows: cleanRows, columns: validCols };
          checkboxes[sName] = true;
          totalRows += cleanRows.length;
        }

        if (totalRows === 0) {
          toast.error("Seçilen Excel dosyasında veri satırı bulunamadı.");
          return;
        }

        const firstSheet = sheetNames[0];
        setParsedSheets(allSheetsData);
        setSheetNamesList(sheetNames);
        setSelectedUploadSheets(checkboxes);
        setActivePreviewSheet(firstSheet);
        setDetectedColumns(allSheetsData[firstSheet].columns);
        setParsedRows(allSheetsData[firstSheet].rows);

        const firstCols = allSheetsData[firstSheet].columns;

        // Otomatik sütun eşleştirmesi
        const mapping = {
          applicationNo:
            firstCols.find((c) =>
              /başvuru\s*no|basvuru\s*no|hane\s*no|dosya\s*no|sıra\s*no|sira\s*no|^no$/i.test(c.trim())
            ) || firstCols[0] || "",
          applicantName:
            firstCols.find((c) =>
              /adı\s*soyadı|ad\s*soyad|adi\s*soyadi|adı|adi|müracaatçı|hak\s*sahibi|vatandaş/i.test(c)
            ) || "",
          spouseName:
            firstCols.find((c) =>
              /eşinin\s*adı|eş\s*adı|es\s*adi|eş\s*soyadı|es\s*soyadi|eş|es/i.test(c)
            ) || "",
          helpType:
            firstCols.find((c) =>
              /yardım\s*türü|yardim\s*turu|başvuru\s*tarihi|yardım|yardim/i.test(c)
            ) || "",
          applicationDate:
            firstCols.find((c) =>
              /başvuru\s*tarihi|kayıt\s*tarihi|basvuru\s*tarihi|kayit\s*tarihi|tarih/i.test(c)
            ) || "",
          neighborhood:
            firstCols.find((c) =>
              /mahalle|köy|koy|yerleşim/i.test(cleanHeaderKey(c))
            ) || "",
          tcNo: firstCols.find((c) => /t\.?c\.?\s*kimlik|tc\s*no|kimlik\s*no/i.test(c)) || "",
          phone: firstCols.find((c) => /telefon|cep|gsm|tel/i.test(c)) || "",
          address: firstCols.find((c) => /adres|ikametgah/i.test(c)) || "",
        };

        setCustomMapping(mapping);
        setIsExcelModalOpen(true);
      } catch (err: any) {
        console.error(err);
        toast.error("Excel dosyası okunurken hata oluştu: " + err.message);
      }
    };

    reader.readAsBinaryString(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleExecuteImport = async () => {
    setUploadingExcel(true);

    try {
      // Seçili sekmeleri içe aktar
      const sheetsToImport = Object.keys(selectedUploadSheets)
        .filter((sName) => selectedUploadSheets[sName])
        .map((sName) => ({
          sheetName: sName,
          rows: parsedSheets[sName]?.rows || [],
          columnHeaders: parsedSheets[sName]?.columns || [],
        }));

      if (sheetsToImport.length === 0) {
        toast.error("Lütfen içe aktarılacak en az bir sekme seçiniz.");
        setUploadingExcel(false);
        return;
      }

      const res = await fetch("/api/application-files/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sheets: sheetsToImport,
          customMapping,
          fileName: excelFileName,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "İçe aktarma sırasında hata oluştu.");
      }

      setIsExcelModalOpen(false);
      invalidateCache();
      setSelectedSheet(sheetsToImport.find((s) => s.sheetName === "YENİ BAŞVURU KAYIT")?.sheetName || sheetsToImport[0]?.sheetName || "YENİ BAŞVURU KAYIT");
      fetchRecords(true);

      const sum = data.summary;
      setDialogState({
        isOpen: true,
        isLoading: false,
        type: "success",
        title: "Excel Verileri Başarıyla Yüklendi!",
        message: (
          <div className="space-y-3">
            <p className="text-slate-700 text-sm">
              Excel tablosundaki veriler orijinal sütun düzeni ve sekmeleriyle eksiksiz sisteme aktarılmıştır.
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="p-2.5 bg-blue-50 text-blue-900 rounded-xl font-medium">
                Toplam Satır: <strong>{sum.totalProcessed}</strong>
              </div>
              <div className="p-2.5 bg-emerald-50 text-emerald-900 rounded-xl font-medium">
                Yeni Eklenen: <strong>{sum.insertedCount}</strong>
              </div>
              <div className="p-2.5 bg-purple-50 text-purple-900 rounded-xl font-medium">
                Aktarılan Sekme: <strong>{sheetsToImport.length}</strong>
              </div>
              <div className="p-2.5 bg-amber-50 text-amber-900 rounded-xl font-medium">
                Boş Dosya: <strong>{sum.emptyFilesCount}</strong>
              </div>
            </div>
            {data.errors?.length > 0 && (
              <div className="p-3 bg-red-50 text-red-800 rounded-xl text-xs">
                <span className="font-semibold block mb-1">Uyarılar:</span>
                <ul className="list-disc pl-4 space-y-0.5">
                  {data.errors.map((e: string, i: number) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ),
        confirmText: "Tamam",
        onConfirm: () => setDialogState((prev) => ({ ...prev, isOpen: false })),
      });
    } catch (err: any) {
      toast.error(err.message || "Bir hata oluştu.");
    } finally {
      setUploadingExcel(false);
    }
  };

  // ---------------------------------------------------------
  // GÜZEL MODERN EXCEL ÇIKTISI (TÜM KULLANICILAR İÇİN)
  // ---------------------------------------------------------
  const executeExportExcel = async () => {
    let datasetToExport = records;

    if (exportScope === "page") {
      datasetToExport = records;
    } else {
      // Tüm verileri sunucudan çekip aktar
      try {
        const params = new URLSearchParams();
        params.append("all", "true");
        params.append("sortBy", sortBy);
        if (selectedSheet) params.append("sheet", selectedSheet);
        if (searchTerm.trim()) params.append("search", searchTerm.trim());

        if (exportScope === "active") params.append("status", "active");
        else if (exportScope === "empty") params.append("status", "empty");
        else if (filterTab !== "all") params.append("status", filterTab);
        else if (statusFilter !== "all") params.append("status", statusFilter);

        const res = await fetch(`/api/application-files?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          datasetToExport = data.records || [];
        }
      } catch (e) {
        console.error(e);
      }
    }

    if (datasetToExport.length === 0) {
      toast.error("Dışa aktarılacak kayıt bulunamadı.");
      return;
    }

    const dateStr = new Date().toISOString().split("T")[0];
    const sheetPrefix = selectedSheet ? `${selectedSheet} - ` : "";
    const filterInfo =
      exportScope === "page"
        ? `${sheetPrefix}Mevcut Sayfa Listesi (${datasetToExport.length} Kayıt)`
        : exportScope === "filtered"
        ? `${sheetPrefix}Filtrelenmiş Liste (${datasetToExport.length} Kayıt)`
        : exportScope === "all"
        ? `${sheetPrefix}Tüm Dosyalar (${datasetToExport.length} Kayıt)`
        : exportScope === "active"
        ? `${sheetPrefix}Dolu Dosyalar (${datasetToExport.length} Kayıt)`
        : `${sheetPrefix}Boş Dosyalar (${datasetToExport.length} Kayıt)`;

    const sanitizedFileName = (selectedSheet || "Hane_Basvuru_Dosyalari").replace(/[^a-zA-Z0-9_\u00C0-\u017F-]/g, "_");
    exportStyledApplicationExcel(datasetToExport, `${sanitizedFileName}_${dateStr}`, {
      institutionName: exportInstitutionName,
      reportTitle: exportReportTitle,
      filterInfo,
    });

    setIsExportModalOpen(false);
    toast.success("Excel tablosu kurumsal standartlarda başarıyla indirildi.");
  };

  // Hızlı doğrudan Excel indirme
  const handleQuickExport = () => {
    if (records.length === 0) {
      toast.error("İndirilecek kayıt bulunamadı.");
      return;
    }
    const dateStr = new Date().toISOString().split("T")[0];
    const sanitizedFileName = (selectedSheet || "Hane_Basvuru_Dosyalari").replace(/[^a-zA-Z0-9_\u00C0-\u017F-]/g, "_");
    exportStyledApplicationExcel(records, `${sanitizedFileName}_${dateStr}`, {
      institutionName: exportInstitutionName,
      reportTitle: exportReportTitle,
      filterInfo: `${selectedSheet ? `${selectedSheet} - ` : ""}Mevcut Liste (${records.length} Kayıt)`,
    });
    toast.success("Excel tablosu Türkçe karakter uyumlu ve antetli olarak indirildi.");
  };

  // Aktif sekmenin veya yüklenen dosyanın orijinal sütunları (En fazla 6 sütun, __EMPTY tamamen hariç)
  const getTableColumns = (): string[] => {
    let cols: string[] = [];
    if (activeTableColumns && activeTableColumns.length > 0) {
      cols = activeTableColumns;
    } else if (records.length > 0) {
      if (records[0].columnHeaders && records[0].columnHeaders.length > 0) {
        cols = records[0].columnHeaders;
      } else if (records[0].extraData) {
        cols = Object.keys(records[0].extraData);
      }
    }
    if (cols.length === 0) {
      cols = [
        "Başvuru No",
        "Adı Soyadı",
        "Eşinin Adı Soyadı",
        "Dosya Açılış Tarihi",
        "Mahalle / Köy",
      ];
    }
    return cols
      .filter((c) => c && typeof c === "string" && !c.startsWith("__EMPTY") && c.trim() !== "")
      .slice(0, 6);
  };

  const tableColumns = getTableColumns();

  // "Yardım Türü" sütun başlığını listede "Dosya Açılış Tarihi" olarak göster
  const formatTableColumnHeader = (col: string): string => {
    const cleanCol = cleanHeaderKey(col);
    if (cleanCol.includes("yardim")) {
      return "Dosya Açılış Tarihi";
    }
    return col;
  };

  // Tüm sütunların yatay kaydırma olmadan %100 ekrana sığması ve Başvuru No'daki #102201 sonrası numaranın kesintisiz görünmesi için dengeli sütun genişlikleri
  const getTableColumnWidthClass = (col: string): string => {
    const cleanCol = cleanHeaderKey(col);
    if (
      cleanCol.includes("basvuru") ||
      cleanCol.includes("dosyano") ||
      cleanCol.includes("haneno") ||
      cleanCol === "no" ||
      cleanCol === "sirano"
    ) {
      return "w-[180px] lg:w-[200px]";
    }
    if (
      cleanCol.includes("yardim") ||
      cleanCol.includes("tarih") ||
      cleanCol.includes("dosyaacilis")
    ) {
      return "w-[13%]";
    }
    if (
      cleanCol.includes("mahalle") ||
      cleanCol.includes("koy") ||
      cleanCol.includes("yerlesim")
    ) {
      return "w-[15%]";
    }
    if (cleanCol.includes("tc") || cleanCol.includes("kimlik") || cleanCol.includes("tel")) {
      return "w-[13%]";
    }
    return "";
  };

  // Hücre içeriğini dinamik & düzeni bozmadan formatlama
  const renderCellContent = (col: string, record: ApplicationFileRecord) => {
    let val: any = undefined;

    // 1. extraData içinde doğrudan veya esnek anahtarla ara
    if (record.extraData) {
      if (record.extraData[col] !== undefined && String(record.extraData[col]).trim() !== "") {
        val = record.extraData[col];
      } else {
        const cleanCol = cleanHeaderKey(col);
        for (const [k, v] of Object.entries(record.extraData)) {
          if (cleanHeaderKey(k) === cleanCol && v !== undefined && v !== null && String(v).trim() !== "") {
            val = v;
            break;
          }
        }
      }
    }

    // 2. Standart model alanlarıyla eşleştir
    const cleanCol = cleanHeaderKey(col);

    // Mahalle / Köy kontrolü: Eğer modelde veya hücrede eşleşen geçerli Edirne mahalle/köyü varsa öncelikle onu kullan
    if (cleanCol.includes("mahalle") || cleanCol.includes("koy") || cleanCol.includes("yerlesim")) {
      const matchNeigh = matchEdirneMahalleKoy(record.neighborhood);
      const matchExtra = matchEdirneMahalleKoy(val);
      if (matchNeigh) {
        val = matchNeigh;
      } else if (matchExtra) {
        val = matchExtra;
      } else if (record.neighborhood) {
        val = record.neighborhood;
      }
    }

    if (val === undefined || val === null || String(val).trim() === "") {
      if (
        cleanCol.includes("basvuru") ||
        cleanCol.includes("dosya") ||
        cleanCol.includes("haneno") ||
        cleanCol === "no" ||
        cleanCol === "sirano" ||
        cleanCol === "sira"
      ) {
        val = record.applicationNo;
      } else if (
        cleanCol.includes("ad") &&
        cleanCol.includes("soyad") &&
        !cleanCol.includes("es")
      ) {
        val = record.applicantName;
      } else if (cleanCol.includes("es")) {
        val = record.spouseName;
      } else if (cleanCol.includes("tc") || cleanCol.includes("kimlik")) {
        val = record.tcNo;
      } else if (cleanCol.includes("yardim") || cleanCol.includes("dosyaacilis")) {
        val = record.applicationDate || record.helpType;
      } else if (cleanCol.includes("mahalle") || cleanCol.includes("koy") || cleanCol.includes("yerlesim")) {
        val = record.neighborhood;
      } else if (cleanCol.includes("tarih")) {
        val = record.applicationDate;
      } else if (cleanCol.includes("telefon") || cleanCol.includes("tel") || cleanCol.includes("gsm")) {
        val = record.phone;
      } else if (cleanCol.includes("adres")) {
        val = record.address;
      } else if (cleanCol.includes("durum")) {
        val = record.fileStatus;
      } else if (cleanCol.includes("not") || cleanCol.includes("aciklama")) {
        val = record.notes;
      }
    }

    if (val === undefined || val === null || String(val).trim() === "") {
      const norm = col.toLowerCase();
      if (
        (norm.includes("ad") ||
          norm.includes("müracaat") ||
          norm.includes("hak") ||
          norm.includes("vatandaş")) &&
        !norm.includes("eş") &&
        !norm.includes("es")
      ) {
        return (
          <div className="flex items-center gap-1.5">
            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200/70">
              Boş Dosya
            </span>
            {canManage && (
              <button
                type="button"
                onClick={() => openFormModalForEmpty(record)}
                className="text-[11px] text-blue-600 hover:text-blue-800 font-bold underline flex items-center gap-0.5"
              >
                Doldur
              </button>
            )}
          </div>
        );
      }
      return <span className="text-slate-300 font-mono">-</span>;
    }

    const formattedDate = formatTurkishDate(val);
    if (formattedDate) {
      return (
        <span className="text-slate-700 font-mono text-xs font-semibold tabular-nums">
          {formattedDate}
        </span>
      );
    }

    if (val === "Boş Dosya") {
      return (
        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200/70">
          Boş Dosya
        </span>
      );
    } else if (val === "Aktif") {
      return (
        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200/70">
          Aktif
        </span>
      );
    }

    const normCol = col.toLowerCase();
    const cleanColName = cleanHeaderKey(col);
    if (
      normCol.includes("başvuru") ||
      normCol.includes("dosya") ||
      normCol.includes("hane no") ||
      cleanColName === "basvuruno" ||
      cleanColName === "dosyano" ||
      cleanColName === "haneno"
    ) {
      const { prefix, mainNo, fullNo } = parseApplicationNoParts(String(val));
      const isCopied = copiedId === record._id;
      return (
        <button
          type="button"
          onClick={() => handleCopyFileNo(record._id, fullNo)}
          title={`Tam Dosya Numarasını Kopyala: #${fullNo}`}
          className="group inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 text-white font-mono shadow-xs transition-all active:scale-95 whitespace-nowrap"
        >
          {prefix ? (
            <>
              <span className="text-[10px] font-semibold text-blue-200/90 tracking-tighter shrink-0">
                #{prefix}
              </span>
              <span className="text-xs sm:text-[13px] font-black text-white tracking-tight tabular-nums shrink-0">
                {highlightText(mainNo, debouncedSearch)}
              </span>
            </>
          ) : (
            <>
              <span className="text-[11px] font-bold text-blue-200 shrink-0">#</span>
              <span className="text-xs sm:text-[13px] font-black text-white tracking-tight tabular-nums shrink-0">
                {highlightText(mainNo, debouncedSearch)}
              </span>
            </>
          )}
          {isCopied ? (
            <Check className="w-3 h-3 text-emerald-300 shrink-0 ml-0.5" />
          ) : (
            <Copy className="w-2.5 h-2.5 text-blue-200 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-0.5" />
          )}
        </button>
      );
    }

    return (
      <span
        title={String(val)}
        className="block truncate text-slate-800 text-xs sm:text-[13px] font-semibold"
      >
        {highlightText(String(val), debouncedSearch)}
      </span>
    );
  };

  const isMobileSearchActive = isMobileSearchFocused || searchTerm.trim().length > 0;
  const activeSheetList: SheetTabInfo[] =
    sheets.length > 0
      ? sheets
      : [
          {
            name: selectedSheet || "YENİ BAŞVURU KAYIT",
            count: stats.totalCount,
            columnHeaders: activeTableColumns,
          },
        ];

  return (
    <div className="space-y-3.5">
      {/* Gizli Excel File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx, .xls, .csv"
        className="hidden"
        onChange={handleFileSelect}
      />

      {/* ================================================================= */}
      {/* KOMPAKT RESMİ KURUM BAŞLIĞI + СЕКMEYE DUYARLI AKSİYON + SEKMELER   */}
      {/* (Dilekçeler Sayfası Tasarımıyla Birebir Uyumlu ve Alan Tasarruflu) */}
      {/* ================================================================= */}
      <div className="rounded-2xl bg-gradient-to-r from-[#0b192c] via-[#132c52] to-[#1e3a8a] text-white shadow-md border border-slate-800/70 px-4 py-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Sol: Başlık ve Tek Satırda Kompakt Özet */}
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm ring-1 ring-white/20 flex items-center justify-center shrink-0">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
                  Hane ve Başvuru Dosyaları
                </h1>
                <span className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 text-[11px] font-bold text-blue-200 tabular-nums">
                  Toplam: {stats.totalCount} Dosya
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-bold text-emerald-200 tabular-nums">
                  Dolu: {stats.activeCount}
                </span>
                {stats.emptyCount > 0 && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/35 text-[11px] font-bold text-amber-200 tabular-nums">
                    Boş Dosya: {stats.emptyCount}
                  </span>
                )}
                {isSuperAdminSyncing && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-400/30 text-[11px] font-bold text-sky-200">
                    <RefreshCw className="w-3 h-3 animate-spin" />
                    Senkronize ediliyor
                  </span>
                )}
              </div>
              <p className="text-xs text-blue-100/80 truncate mt-0.5">
                Sabit kurum kodu (#102201-) sonrası dosya sıra numaraları, hane arşiv kayıtları ve kurumsal Excel raporlama sistemi
              </p>
            </div>
          </div>

          {/* Sağ: Kompakt Aksiyon Butonları + Vurgulu Ana Buton */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  fetchImportBatches();
                  setIsBatchManageModalOpen(true);
                }}
                className="h-9 px-3 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 border border-rose-400/30 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                title="Yüklenen Excel Dosyalarını veya Paketleri Sil"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                <span>Excel Sil</span>
              </button>
            )}

            {canManage && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                title="Excel Dosyası Yükle (.xlsx, .xls)"
              >
                <UploadCloud className="w-3.5 h-3.5 text-blue-200 shrink-0" />
                <span>Excel Yükle</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsExportModalOpen(true)}
              className="h-9 px-3 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 text-emerald-100 border border-emerald-400/35 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              title="Kurumsal Standartta Excel Raporu İndir"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span>Excel Çıktısı Al</span>
            </button>

            {canManage ? (
              <button
                type="button"
                onClick={handleStartManualCreate}
                className="h-10 px-4 sm:px-5 rounded-xl bg-gradient-to-r from-amber-500 via-orange-600 to-rose-600 hover:from-amber-400 hover:via-orange-500 hover:to-rose-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 whitespace-nowrap shadow-lg shadow-orange-950/50 ring-2 ring-amber-300/80 transition-all hover:scale-[1.01] active:scale-95"
              >
                <Plus className="w-4 h-4 stroke-[2.6] shrink-0" />
                <span>+ Manuel Kayıt Ekle</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 h-9 px-3 bg-white/10 border border-white/15 rounded-xl text-xs font-semibold text-blue-100">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>Görüntüleme Modu</span>
              </div>
            )}
          </div>
        </div>

        {/* Alt Satır: Sekmeli Görünüm (Excel Sekmeleri + Dosya İstatistikleri Sekmesi) */}
        <div className="mt-3 pt-2.5 border-t border-white/10 flex flex-wrap items-center gap-1.5">
          {activeSheetList.map((s) => {
            const isSheetActive = activeView === "list" && selectedSheet === s.name;
            return (
              <button
                key={s.name}
                type="button"
                onClick={() => handleSelectSheet(s.name)}
                className={`h-9 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 transition-all whitespace-nowrap ${
                  isSheetActive
                    ? "bg-white text-indigo-950 shadow-sm ring-2 ring-indigo-400"
                    : "bg-white/10 text-blue-100 hover:bg-white/15"
                }`}
              >
                <FileText
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isSheetActive ? "text-indigo-600" : "text-indigo-300"
                  }`}
                />
                <span>{s.name}</span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                    isSheetActive
                      ? "bg-indigo-100 text-indigo-800"
                      : "bg-black/25 text-white"
                  }`}
                >
                  {s.count}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setActiveView("istatistik")}
            className={`h-9 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 transition-all whitespace-nowrap ml-auto ${
              activeView === "istatistik"
                ? "bg-white text-slate-900 shadow-sm ring-2 ring-sky-400"
                : "bg-white/10 text-blue-100 hover:bg-white/15"
            }`}
          >
            <BarChart3
              className={`w-3.5 h-3.5 shrink-0 ${
                activeView === "istatistik" ? "text-blue-600" : "text-sky-300"
              }`}
            />
            <span>Dosya İstatistikleri</span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-black tabular-nums ${
                activeView === "istatistik"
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
      {/* SEKME: DOSYA İSTATİSTİKLERİ VE ARŞİV DAĞILIMI                      */}
      {/* ================================================================= */}
      {activeView === "istatistik" ? (
        <div className="space-y-4">
          {/* 4 Ana İstatistik Kartı */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="gov-card p-4 rounded-2xl border border-slate-200/80 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Toplam Hane & Başvuru Dosyası
                </p>
                <div className="text-2xl font-black text-slate-900 tabular-nums mt-0.5">
                  {stats.totalCount}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Seçili sekmedeki tüm kayıtlar
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setFilterTab("active");
                setCurrentPage(1);
                setActiveView("list");
              }}
              className="gov-card p-4 rounded-2xl border border-emerald-200/80 hover:border-emerald-400 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">
                  Dolu / Aktif Dosyalar
                </p>
                <div className="text-2xl font-black text-emerald-900 tabular-nums mt-0.5">
                  {stats.activeCount}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Toplamın %
                  {stats.totalCount > 0
                    ? Math.round((stats.activeCount / stats.totalCount) * 100)
                    : 0}
                  ’i · Dolu Dosyaları Aç →
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setFilterTab("empty");
                setCurrentPage(1);
                setActiveView("list");
              }}
              className="gov-card p-4 rounded-2xl border border-amber-200/80 hover:border-amber-400 flex items-center justify-between text-left transition-colors"
            >
              <div>
                <p className="text-[11px] font-bold text-amber-800 uppercase tracking-wider">
                  Boş / Doldurulabilir Dosyalar
                </p>
                <div className="text-2xl font-black text-amber-900 tabular-nums mt-0.5">
                  {stats.emptyCount}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  Toplamın %
                  {stats.totalCount > 0
                    ? Math.round((stats.emptyCount / stats.totalCount) * 100)
                    : 0}
                  ’i · Boş Dosyaları Aç →
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
            </button>

            <div className="gov-card p-4 rounded-2xl border border-indigo-200/80 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold text-indigo-700 uppercase tracking-wider">
                  Önerilen Sıradaki Dosya No
                </p>
                <div className="text-xl font-black font-mono text-indigo-950 tabular-nums mt-0.5">
                  #{stats.nextApplicationNo || "102201-1"}
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Sabit Kod: {stats.sheetPrefix || "102201-"}
                </p>
              </div>
              <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Excel Sekme Bazlı Dosya Dağılımı Tablosu */}
          <div className="gov-card rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200/80 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-800">
                Sekme Bazlı Başvuru Dosyası Dağılımı
              </h3>
              <span className="text-xs font-semibold text-slate-500 tabular-nums">
                Toplam {activeSheetList.length} Sekme
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
                    <th className="py-2.5 px-4 w-16">Sıra</th>
                    <th className="py-2.5 px-4">Sekme Adı</th>
                    <th className="py-2.5 px-4">Tanımlı Sütunlar</th>
                    <th className="py-2.5 px-4 text-right">Kayıtlı Dosya</th>
                    <th className="py-2.5 px-4 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70">
                  {activeSheetList.map((sh, idx) => (
                    <tr
                      key={sh.name}
                      className={idx % 2 === 1 ? "bg-slate-50/90" : "bg-white"}
                    >
                      <td className="py-2.5 px-4 font-mono text-xs font-bold text-slate-500 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-4 font-extrabold text-slate-900">
                        {sh.name}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {(sh.columnHeaders && sh.columnHeaders.length > 0
                          ? sh.columnHeaders
                          : tableColumns
                        )
                          .slice(0, 6)
                          .join(" · ")}
                      </td>
                      <td className="py-2.5 px-4 text-right font-black text-indigo-700 tabular-nums">
                        {sh.count} Dosya
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleSelectSheet(sh.name)}
                          className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors"
                        >
                          Listeyi Aç
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* ================================================================= */
        /* ANA LİSTE: KOMPAKT TEK KART İÇİ ARAMA, FİLTRE VE ZEBRA TABLO      */
        /* ================================================================= */
        <div className="gov-card rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
          {/* Üst Kompakt Arama, Durum Filtresi & Sıralama Barı */}
          <div
            ref={searchSectionRef as any}
            className="px-3.5 py-2.5 sm:px-4 sm:py-3 bg-slate-50/90 border-b border-slate-200/80 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5"
          >
            {/* Sol: Aktif Sekme Başlığı + Kompakt Ara-Bul Kutusu */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-1 min-w-0">
              <div className="flex items-center gap-2 shrink-0">
                <h2 className="text-xs sm:text-sm font-extrabold text-slate-900 whitespace-nowrap flex items-center gap-1.5">
                  <Archive className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>{selectedSheet || "YENİ BAŞVURU KAYIT"}</span>
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-slate-200/80 text-slate-800 text-xs font-black tabular-nums">
                  {totalRecords}
                </span>
              </div>

              {/* Kompakt Ara-Bul Input */}
              <div className="relative flex-1 max-w-xl">
                <label htmlFor="applications-search-input" className="sr-only">
                  Ad soyad, T.C. kimlik no, eş adı veya dosya numarası ara
                </label>
                {loading || (searchTerm && searchTerm !== debouncedSearch) ? (
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
                    <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : (
                  <Search
                    aria-hidden="true"
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 w-4 h-4 pointer-events-none"
                  />
                )}
                <input
                  id="applications-search-input"
                  name="applicationSearch"
                  ref={searchInputRef}
                  type="search"
                  enterKeyHint="search"
                  placeholder="Ad soyad, T.C., eş adı veya #102201 sonrası dosya no ile ara..."
                  value={searchTerm}
                  onFocus={() => setIsMobileSearchFocused(true)}
                  onBlur={() => {
                    if (!searchTerm.trim()) {
                      setTimeout(() => setIsMobileSearchFocused(false), 150);
                    }
                  }}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      if (searchTerm) {
                        setSearchTerm("");
                        setDebouncedSearch("");
                        setCurrentPage(1);
                      } else {
                        setIsMobileSearchFocused(false);
                        searchInputRef.current?.blur();
                      }
                    }
                  }}
                  className="w-full h-9 pl-9 pr-16 rounded-xl bg-white border border-slate-300 hover:border-blue-400 focus:border-blue-600 focus:ring-2 focus:ring-blue-500/15 text-xs sm:text-sm font-semibold text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none transition-all"
                />
                {searchTerm ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm("");
                      setDebouncedSearch("");
                      setCurrentPage(1);
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2 py-1 rounded-lg bg-slate-100 hover:bg-red-100 text-slate-600 hover:text-red-700 text-[11px] font-bold inline-flex items-center gap-0.5 transition-colors"
                  >
                    <X className="w-3 h-3" />
                    <span>Temizle</span>
                  </button>
                ) : (
                  <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-400 text-[10px] font-mono font-bold absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none">
                    /
                  </kbd>
                )}
              </div>
            </div>

            {/* Sağ: Hızlı Durum Sekmeleri + Sıralama + Sayfa Başına Kayıt + Detaylı Filtre */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {/* Hızlı Durum Filtreleri: Tümü / Dolu / Boş */}
              <div className="inline-flex items-center gap-1 p-0.5 bg-white border border-slate-300 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setFilterTab("all");
                    setCurrentPage(1);
                  }}
                  className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold transition-colors whitespace-nowrap ${
                    filterTab === "all"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Tümü ({stats.totalCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterTab("active");
                    setCurrentPage(1);
                  }}
                  className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold transition-colors whitespace-nowrap ${
                    filterTab === "active"
                      ? "bg-emerald-600 text-white"
                      : "text-emerald-800 hover:bg-emerald-50"
                  }`}
                >
                  Dolu ({stats.activeCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterTab("empty");
                    setCurrentPage(1);
                  }}
                  className={`h-7.5 px-2.5 rounded-lg text-xs font-extrabold transition-colors whitespace-nowrap ${
                    filterTab === "empty"
                      ? "bg-amber-500 text-white"
                      : "text-amber-800 hover:bg-amber-50"
                  }`}
                >
                  Boş ({stats.emptyCount})
                </button>
              </div>

              {/* Sıralama Seçici */}
              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as any);
                  setCurrentPage(1);
                }}
                aria-label="Dosya sıralama ölçütü"
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-400 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600"
              >
                <option value="no_desc">Dosya No (Son → İlk)</option>
                <option value="no_asc">Dosya No (İlk → Son)</option>
                <option value="date_desc">Tarih (Yeni → Eski)</option>
                <option value="date_asc">Tarih (Eski → Yeni)</option>
                <option value="name_asc">Ad Soyad (A → Z)</option>
                <option value="name_desc">Ad Soyad (Z → A)</option>
              </select>

              {/* Sayfa Başına Kayıt Seçici (50, 100, 250, 500) */}
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(parseInt(e.target.value, 10));
                  setCurrentPage(1);
                }}
                title="Sayfa başına gösterilecek kayıt sayısı"
                className="h-9 px-2.5 rounded-xl border border-slate-300 bg-white hover:border-blue-400 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600 tabular-nums"
              >
                <option value={25}>25 Kayıt</option>
                <option value={50}>50 Kayıt</option>
                <option value={100}>100 Kayıt</option>
                <option value={200}>200 Kayıt</option>
              </select>

              {/* Detaylı Filtre Butonu */}
              <button
                type="button"
                onClick={() => setIsAdvancedFilterOpen(!isAdvancedFilterOpen)}
                className={`h-9 px-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                  isAdvancedFilterOpen || hasActiveFilters
                    ? "bg-blue-600 border-blue-600 text-white"
                    : "bg-white border-slate-300 text-slate-700 hover:border-blue-400"
                }`}
                title="Detaylı Tarih ve Durum Filtresi"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Filtre</span>
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="h-9 px-2.5 rounded-xl border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 text-xs font-bold inline-flex items-center gap-1 transition-colors"
                  title="Tüm Filtreleri Temizle"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Sıfırla</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleQuickExport}
                className="h-9 px-2.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-extrabold inline-flex items-center gap-1 transition-colors"
                title="Mevcut listeyi hemen Excel olarak indir"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Hızlı Excel</span>
              </button>
            </div>
          </div>

          {/* Açılır Kompakt Detaylı Filtre Satırı */}
          {isAdvancedFilterOpen && (
            <div className="px-4 py-2.5 bg-slate-100/80 border-b border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-bold text-slate-600 uppercase whitespace-nowrap">
                  Dosya Durumu:
                </label>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="flex-1 h-8 px-2.5 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                >
                  <option value="all">Tüm Durumlar</option>
                  <option value="Aktif">Sadece Aktif Dosyalar</option>
                  <option value="Boş Dosya">Sadece Boş Dosyalar</option>
                  <option value="Pasif">Pasif Dosyalar</option>
                  <option value="Arşiv">Arşivlenmiş Dosyalar</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-[11px] font-bold text-slate-600 uppercase whitespace-nowrap">
                  Başlangıç:
                </label>
                <input
                  type="date"
                  value={dateStart}
                  onChange={(e) => {
                    setDateStart(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="flex-1 h-8 px-2.5 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                />
              </div>

              <div className="flex items-center gap-2">
                <label className="text-[11px] font-bold text-slate-600 uppercase whitespace-nowrap">
                  Bitiş:
                </label>
                <input
                  type="date"
                  value={dateEnd}
                  onChange={(e) => {
                    setDateEnd(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="flex-1 h-8 px-2.5 border border-slate-300 rounded-lg text-xs bg-white font-semibold"
                />
              </div>
            </div>
          )}

          {/* Arama Yapıldığında Kompakt Arşiv Dosya Numarası Vitrini */}
          {debouncedSearch.trim().length > 0 && records.length > 0 && (
            <div className="px-3.5 py-2.5 sm:px-4 bg-blue-50/70 border-b border-blue-200/80 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-blue-950 flex items-center gap-1.5">
                  <Archive className="w-3.5 h-3.5 text-blue-600" />
                  <span>
                    Eşleşen Fiziki Arşiv Dosyaları ({records.length}
                    {totalRecords > records.length ? ` / ${totalRecords}` : ""})
                  </span>
                </span>
                <span className="text-[11px] font-semibold text-blue-700">
                  Kopyalamak için dosya numarasına tıklayın
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {records.slice(0, 6).map((rec) => {
                  const { prefix, mainNo, fullNo } = parseApplicationNoParts(
                    String(rec.applicationNo || "-")
                  );
                  const isEmptyRec = !rec.applicantName || rec.applicantName.trim() === "";
                  const isCopied = copiedId === rec._id;
                  const neigh = matchEdirneMahalleKoy(rec.neighborhood) || rec.neighborhood;

                  return (
                    <div
                      key={`spotlight-${rec._id}`}
                      className="bg-white rounded-xl border border-blue-200/90 px-3 py-2 flex items-center justify-between gap-2.5 shadow-2xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyFileNo(rec._id, fullNo)}
                            title={`Dosya Numarasını Kopyala: #${fullNo}`}
                            className="inline-flex items-baseline gap-0.5 px-2 py-0.5 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-700 text-white font-mono whitespace-nowrap shrink-0"
                          >
                            {prefix && (
                              <span className="text-[10px] font-semibold text-blue-200">
                                #{prefix}
                              </span>
                            )}
                            <span className="text-sm font-black text-white tabular-nums">
                              {!prefix && "#"}
                              {highlightText(mainNo, debouncedSearch)}
                            </span>
                          </button>
                          {isEmptyRec ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">
                              Boş Dosya
                            </span>
                          ) : (
                            <span className="text-xs font-extrabold text-slate-900 truncate">
                              {highlightText(rec.applicantName, debouncedSearch)}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                          {rec.tcNo && (
                            <span className="font-mono font-bold text-slate-700">
                              TC: {highlightText(rec.tcNo, debouncedSearch)}
                            </span>
                          )}
                          {rec.spouseName && (
                            <span className="truncate">
                              Eş: {highlightText(rec.spouseName, debouncedSearch)}
                            </span>
                          )}
                          {neigh && (
                            <span className="text-slate-500 truncate">{neigh}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyFileNo(rec._id, fullNo)}
                          className={`p-1.5 rounded-lg text-xs font-bold transition-colors ${
                            isCopied
                              ? "bg-emerald-600 text-white"
                              : "bg-slate-100 hover:bg-blue-100 text-slate-700 hover:text-blue-800"
                          }`}
                          title="Dosya No Kopyala"
                        >
                          {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                        {canManage && (
                          <button
                            type="button"
                            onClick={() =>
                              isEmptyRec ? openFormModalForEmpty(rec) : openFormModalForEdit(rec)
                            }
                            className="p-1.5 rounded-lg bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white transition-colors"
                            title={isEmptyRec ? "Boş Dosyayı Doldur" : "Düzenle"}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* MOBİL GÖRÜNÜM: Kompakt Dosya Kartları */}
          <div className="md:hidden divide-y divide-slate-100">
            {loading && records.length === 0 ? (
              <div className="py-10 px-4 text-center text-slate-500 text-xs flex items-center justify-center gap-2">
                <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                Dosyalar yükleniyor...
              </div>
            ) : records.length === 0 ? (
              <div className="py-10 px-4 text-center text-slate-400 text-xs">
                Aranan kriterlere uygun dosya kaydı bulunamadı.
              </div>
            ) : (
              records.map((record) => {
                const { prefix, mainNo, fullNo } = parseApplicationNoParts(
                  String(record.applicationNo || "-")
                );
                const isEmpty = !record.applicantName || record.applicantName.trim() === "";
                const isSearchActive = debouncedSearch.trim().length > 0;
                const isExactHighlight =
                  isSearchActive && ((record as any)._exactMatch || records.length <= 5);
                const isCopied = copiedId === record._id;
                const neigh =
                  matchEdirneMahalleKoy(record.neighborhood) || record.neighborhood;

                return (
                  <div
                    key={`mob-rec-${record._id}`}
                    className={`p-3 space-y-2 transition-colors ${
                      isExactHighlight
                        ? "bg-amber-50/80 ring-2 ring-inset ring-amber-300"
                        : isEmpty
                          ? "bg-amber-50/25"
                          : "bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="inline-flex items-baseline gap-0.5 px-2.5 py-1 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-700 text-white font-mono shadow-xs shrink-0 whitespace-nowrap">
                          {prefix ? (
                            <>
                              <span className="text-[10px] font-semibold text-blue-200">
                                #{prefix}
                              </span>
                              <span className="text-sm font-black text-white tabular-nums">
                                {highlightText(mainNo, debouncedSearch)}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="text-blue-200 text-xs font-bold">#</span>
                              <span className="text-sm font-black text-white tabular-nums">
                                {highlightText(mainNo, debouncedSearch)}
                              </span>
                            </>
                          )}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyFileNo(record._id, fullNo)}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border transition-colors shrink-0 ${
                            isCopied
                              ? "bg-emerald-500 border-emerald-500 text-white"
                              : "bg-slate-100 border-slate-200 text-slate-700"
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3" /> Kopyalandı
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" /> Kopyala
                            </>
                          )}
                        </button>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                          isEmpty || record.fileStatus === "Boş Dosya"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {isEmpty ? "Boş Dosya" : record.fileStatus || "Aktif"}
                      </span>
                    </div>

                    <div>
                      {isEmpty ? (
                        <div className="text-xs font-semibold text-amber-700">
                          Atanmamış boş arşiv dosyası
                        </div>
                      ) : (
                        <div className="text-sm font-extrabold text-slate-900 leading-snug">
                          {highlightText(record.applicantName, debouncedSearch)}
                        </div>
                      )}

                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                        {record.tcNo && (
                          <span className="font-mono font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md">
                            TC: {highlightText(record.tcNo, debouncedSearch)}
                          </span>
                        )}
                        {record.spouseName && (
                          <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-700 px-2 py-0.5 rounded-md font-medium">
                            Eş: {highlightText(record.spouseName, debouncedSearch)}
                          </span>
                        )}
                        {neigh && (
                          <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-medium">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {highlightText(neigh, debouncedSearch)}
                          </span>
                        )}
                        {record.helpType && (
                          <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-md font-semibold">
                            {highlightText(record.helpType, debouncedSearch)}
                          </span>
                        )}
                      </div>
                    </div>

                    {canManage && (
                      <div className="pt-1.5 border-t border-slate-100 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            isEmpty
                              ? openFormModalForEmpty(record)
                              : openFormModalForEdit(record)
                          }
                          className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          {isEmpty ? "Dosyayı Doldur" : "Düzenle"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecord(record)}
                          aria-label="Dosyayı sil"
                          className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* MASAÜSTÜ RESMİ KURUM TABLOSU (Dilekçeler Sayfası İle Birebir Uyumlu Zebra Tablo) */}
          <div
            role="region"
            aria-label="Hane ve başvuru dosyaları listesi"
            className="hidden md:block w-full overflow-x-auto"
          >
            <table className="w-full table-fixed text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-800 text-white text-[11px] font-bold uppercase tracking-wider">
                  <th
                    scope="col"
                    className="py-2.5 px-2.5 font-extrabold w-[52px] text-center"
                  >
                    #
                  </th>
                  {tableColumns.map((col) => {
                    const displayHeader = formatTableColumnHeader(col);
                    return (
                      <th
                        key={col}
                        scope="col"
                        title={displayHeader}
                        className={`py-2.5 px-2.5 font-extrabold text-left overflow-hidden ${getTableColumnWidthClass(
                          col
                        )}`}
                      >
                        <span className="block truncate">{displayHeader}</span>
                      </th>
                    );
                  })}
                  {canManage && (
                    <th
                      scope="col"
                      className="py-2.5 px-2.5 font-extrabold text-right w-[84px]"
                    >
                      İşlemler
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {loading && records.length === 0 ? (
                  <tr>
                    <td colSpan={tableColumns.length + 2} className="py-10 text-center text-slate-500">
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                        Dosyalar yükleniyor...
                      </div>
                    </td>
                  </tr>
                ) : records.length === 0 ? (
                  <tr>
                    <td colSpan={tableColumns.length + 2} className="py-10 text-center text-slate-400">
                      Aranan kriterlere uygun dosya kaydı bulunamadı.
                    </td>
                  </tr>
                ) : (
                  records.map((record, idx) => {
                    const isEmpty = !record.applicantName || record.applicantName.trim() === "";
                    const isSearchActive = debouncedSearch.trim().length > 0;
                    const isExactHighlight =
                      isSearchActive && ((record as any)._exactMatch || records.length <= 5);

                    return (
                      <tr
                        key={record._id}
                        className={`transition-colors ${
                          isExactHighlight
                            ? "bg-amber-50/90 hover:bg-amber-100/80 ring-1 ring-inset ring-amber-400"
                            : isEmpty
                              ? "bg-amber-50/35 hover:bg-amber-50/60"
                              : idx % 2 === 1
                                ? "bg-slate-50/90 hover:bg-blue-50/50"
                                : "bg-white hover:bg-blue-50/50"
                        }`}
                      >
                        {/* Sıra No */}
                        <td className="py-2 px-2 font-mono text-xs font-bold text-slate-500 text-center align-middle tabular-nums">
                          {(currentPage - 1) * pageSize + idx + 1}
                        </td>

                        {/* Dinamik Excel Sütunları */}
                        {tableColumns.map((col) => (
                          <td
                            key={col}
                            className="py-2 px-2.5 align-middle min-w-0 overflow-hidden"
                          >
                            {renderCellContent(col, record)}
                          </td>
                        ))}

                        {/* İşlemler */}
                        {canManage && (
                          <td className="py-2 px-2.5 text-right align-middle">
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  isEmpty
                                    ? openFormModalForEmpty(record)
                                    : openFormModalForEdit(record)
                                }
                                aria-label="Dosyayı düzenle"
                                className="w-7 h-7 inline-flex items-center justify-center text-blue-700 bg-blue-50 hover:bg-blue-600 hover:text-white border border-blue-200/80 hover:border-blue-600 rounded-lg transition-colors shrink-0"
                                title={isEmpty ? "Boş Dosyayı Doldur" : "Düzenle"}
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteRecord(record)}
                                aria-label="Dosyayı sil"
                                className="w-7 h-7 inline-flex items-center justify-center text-red-600 bg-red-50 hover:bg-red-600 hover:text-white border border-red-200/80 hover:border-red-600 rounded-lg transition-colors shrink-0"
                                title="Sil"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* ========================================================= */}
          {/* KOMPAKT SAYFALAMA KONTROLLERİ (PAGINATION)                 */}
          {/* ========================================================= */}
          <div className="px-4 py-2.5 border-t border-slate-200/80 flex flex-col sm:flex-row justify-between items-center gap-2.5 bg-slate-50/70">
            <div className="text-xs text-slate-600 font-semibold tabular-nums">
              Toplam <strong>{totalRecords}</strong> kayıttan{" "}
              <strong>
                {totalRecords === 0 ? 0 : (currentPage - 1) * pageSize + 1}–
                {Math.min(currentPage * pageSize, totalRecords)}
              </strong>{" "}
              arası gösteriliyor (Sayfa {currentPage} / {totalPages || 1})
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setCurrentPage(1)}
                disabled={currentPage <= 1 || loading}
                className="p-1.5 border border-slate-200 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 transition-colors"
                title="İlk Sayfa"
              >
                <ChevronsLeft className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                disabled={currentPage <= 1 || loading}
                className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 text-xs font-bold transition-colors flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Önceki
              </button>

              <div className="flex items-center gap-1 px-0.5">
                {getPaginationPages(currentPage, totalPages).map((pageNum) => (
                  <button
                    key={pageNum}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`w-7 h-7 rounded-lg text-xs font-bold transition-all tabular-nums ${
                      currentPage === pageNum
                        ? "bg-blue-600 text-white shadow-2xs"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                disabled={currentPage >= totalPages || loading}
                className="px-2.5 py-1 border border-slate-200 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 text-xs font-bold transition-colors flex items-center gap-1"
              >
                Sonraki
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setCurrentPage(totalPages)}
                disabled={currentPage >= totalPages || loading}
                className="p-1.5 border border-slate-200 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 transition-colors"
                title="Son Sayfa"
              >
                <ChevronsRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* YÜKLENEN EXCEL DOSYALARINI YÖNET & SİL MODALI              */}
      {/* ========================================================= */}
      {isBatchManageModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setIsBatchManageModalOpen(false)}
          />

          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-100 p-6 z-10 animate-in zoom-in-95 duration-200 max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-red-100 text-red-600 rounded-2xl">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800">
                    Yüklenen Excel Dosyalarını Sil & Yönet
                  </h3>
                  <p className="text-xs text-slate-500">
                    Daha önce yüklenmiş olan Excel paketlerini görüntüleyin veya gerektiğinde geri alıp silin.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsBatchManageModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-3 pr-1">
              {loadingBatches ? (
                <div className="py-8 text-center text-slate-500 text-sm">
                  Excel paketleri yükleniyor...
                </div>
              ) : importBatches.length === 0 ? (
                <div className="p-6 text-center text-slate-400 text-sm bg-slate-50 rounded-2xl border border-slate-200">
                  Sistemde silinebilecek aktif Excel yükleme paketi kaydı bulunamadı.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {importBatches.map((batch) => (
                    <div
                      key={batch._id}
                      className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between gap-3 hover:bg-slate-100/60 transition-colors"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                          <p className="font-bold text-slate-800 text-sm">
                            {batch.name || "Excel Yükleme Paketi"}
                          </p>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-500 mt-1">
                          <span>
                            Toplam: <strong className="text-slate-700">{batch.count} Dosya</strong>
                          </span>
                          <span>•</span>
                          <span>
                            Yüklenme:{" "}
                            {new Date(batch.firstCreatedAt).toLocaleDateString("tr-TR")}{" "}
                            {new Date(batch.firstCreatedAt).toLocaleTimeString("tr-TR", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteBatch(batch)}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-white hover:bg-red-50 text-red-600 border border-red-200 transition-colors shadow-sm flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Bu Paketi Sil
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Süper Admin veya Yetkili Kullanıcı: Tüm Veritabanını Temizleme Seçeneği */}
              {(isSuperAdmin || canManage) && (
                <div className="mt-6 p-4 bg-red-50/70 border border-red-200 rounded-2xl space-y-2">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="font-bold text-red-900 text-sm">Tüm Dosya Kayıtlarını Sıfırla</h4>
                      <p className="text-xs text-red-700 mt-0.5">
                        Sistemdeki tüm ({stats.totalCount}) başvuru dosyasını tek seferde kalıcı olarak siler.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearAllRecords}
                      className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold transition-all shadow-sm"
                    >
                      Tümünü Temizle
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setIsBatchManageModalOpen(false)}
                className="px-5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-sm font-semibold transition-colors"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* GÜZEL MODERN EXCEL ÇIKTISI MODALI (TÜM KULLANICILAR İÇİN)  */}
      {/* ========================================================= */}
      {isExportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setIsExportModalOpen(false)}
          />

          <div className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-slate-100 p-6 z-10 animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-2xl">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800">
                    Kurumsal Standartta Excel Raporu Al
                  </h3>
                  <p className="text-xs text-slate-500">
                    Başlık, otomatik sütun genişlikleri ve özet satırları ile modern Excel tablosu oluşturun.
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsExportModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {/* Kapsam Seçimi */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  1. Dışa Aktarılacak Dosya Kapsamı
                </label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setExportScope("filtered")}
                    className={`p-3 rounded-2xl border text-left font-semibold transition-all ${
                      exportScope === "filtered"
                        ? "bg-emerald-50 border-emerald-500 text-emerald-900 shadow-sm"
                        : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between">
                      <span>Filtrelenmiş Liste</span>
                      {exportScope === "filtered" && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    </div>
                    <span className="text-[11px] text-slate-500 font-normal">
                      Arama ve filtrelere uyan {totalRecords} dosya
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportScope("all")}
                    className={`p-3 rounded-2xl border text-left font-semibold transition-all ${
                      exportScope === "all"
                        ? "bg-emerald-50 border-emerald-500 text-emerald-900 shadow-sm"
                        : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between">
                      <span>Tüm Kayıtlar</span>
                      {exportScope === "all" && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    </div>
                    <span className="text-[11px] text-slate-500 font-normal">
                      Sistemdeki tüm {stats.totalCount} dosya
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportScope("active")}
                    className={`p-3 rounded-2xl border text-left font-semibold transition-all ${
                      exportScope === "active"
                        ? "bg-emerald-50 border-emerald-500 text-emerald-900 shadow-sm"
                        : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between">
                      <span>Sadece Dolu Dosyalar</span>
                      {exportScope === "active" && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    </div>
                    <span className="text-[11px] text-slate-500 font-normal">
                      {stats.activeCount} aktif kişi dosyası
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setExportScope("empty")}
                    className={`p-3 rounded-2xl border text-left font-semibold transition-all ${
                      exportScope === "empty"
                        ? "bg-emerald-50 border-emerald-500 text-emerald-900 shadow-sm"
                        : "bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <div className="font-bold flex items-center justify-between">
                      <span>Sadece Boş Dosyalar</span>
                      {exportScope === "empty" && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                    </div>
                    <span className="text-[11px] text-slate-500 font-normal">
                      {stats.emptyCount} doldurulabilir boş dosya
                    </span>
                  </button>
                </div>
              </div>

              {/* Kurumsal Başlık ve Antet Bilgisi */}
              <div className="space-y-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  2. Kurumsal Antet ve Başlık Bilgileri
                </label>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Kurum Adı (Excel Antet Satırı)
                  </label>
                  <input
                    type="text"
                    value={exportInstitutionName}
                    onChange={(e) => setExportInstitutionName(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                    Cetvel / Belge Başlığı
                  </label>
                  <input
                    type="text"
                    value={exportReportTitle}
                    onChange={(e) => setExportReportTitle(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              {/* Bilgilendirme Kutusu */}
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-900 flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
                <span>
                  Excel tablosunda: Başvuru No, T.C. Kimlik No, Adı Soyadı, Eşinin Adı Soyadı, Yardım Türü, Kayıt / Başvuru Tarihi, Mahalle / Köy ve ek bilgiler kurumsal formatta yer alır.
                </span>
              </div>

              {/* Butonlar */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsExportModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={executeExportExcel}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-bold transition-all shadow-md shadow-emerald-600/20 flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Excel Dosyasını İndir (.xlsx)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MANUEL KAYIT / DÜZENLEME MODALI                           */}
      {/* Sütunlar: başvuru no, adı soyadı, eşinin adı soyadı,      */}
      {/* yardım türü veya başvuru tarihi, mahalle/köy              */}
      {/* ========================================================= */}
      {isFormModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => setIsFormModalOpen(false)}
          />

          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-100 p-6 z-10 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-blue-100 text-blue-600 rounded-2xl">
                  {editingRecord ? <Edit3 className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800">
                    {editingRecord
                      ? "Dosya Kaydını Düzenle"
                      : targetEmptyFileId
                      ? "Boş Dosyayı Doldur"
                      : "Yeni Dosya Kaydı"}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {targetEmptyFileId
                      ? `Boş olarak kayıtlı #${formData.applicationNo} nolu dosya dolduruluyor.`
                      : "Başvuru ve hane bilgilerini eksiksiz giriniz."}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsFormModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitRecord} className="mt-5 space-y-4">
              {/* Başvuru No (Sabit Kod ve Sıradaki Numara) */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 flex items-center justify-between">
                  <span>Başvuru / Hane / Dosya No</span>
                  <div className="flex items-center gap-2">
                    {formPrefix && (
                      <span className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md">
                        Sabit Kod: {formPrefix}
                      </span>
                    )}
                    {!editingRecord && !targetEmptyFileId && (
                      <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                        Önerilen Sıradaki No
                      </span>
                    )}
                  </div>
                </label>

                {formPrefix ? (
                  <div className="flex rounded-xl shadow-xs overflow-hidden border border-slate-300 focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-blue-500">
                    <span className="inline-flex items-center px-3.5 bg-slate-100 text-slate-800 font-mono font-black text-sm border-r border-slate-300 select-none">
                      {formPrefix}
                    </span>
                    <input
                      type="text"
                      required
                      value={formSeqNo}
                      onChange={(e) => {
                        const val = e.target.value.replace(formPrefix, "").trim();
                        setFormSeqNo(val);
                      }}
                      placeholder={String(stats.nextSeqNumber || "1")}
                      className="block w-full px-3.5 py-2.5 text-sm font-mono font-bold bg-white focus:outline-none text-slate-900"
                    />
                  </div>
                ) : (
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Hash className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type="text"
                      required
                      value={formSeqNo}
                      onChange={(e) => setFormSeqNo(e.target.value)}
                      placeholder="Örn: 269 veya 104"
                      className="block w-full pl-10 pr-3.5 py-2.5 border border-slate-300 rounded-xl text-sm font-mono font-bold bg-white focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-slate-900"
                    />
                  </div>
                )}

                {/* Numara Önizlemesi ve Canlı Mükerrer Kontrolü */}
                <div className="flex items-center justify-between mt-1.5 text-xs">
                  <span className="text-slate-500 font-medium">
                    Kayıt edilecek tam numara:{" "}
                    <strong className="text-blue-700 font-mono font-black">
                      #{formPrefix ? `${formPrefix}${formSeqNo.trim()}` : formSeqNo.trim()}
                    </strong>
                  </span>
                  {formSeqNo.trim() &&
                    records.some(
                      (r) =>
                        r.applicationNo.toLowerCase() ===
                          (formPrefix ? `${formPrefix}${formSeqNo.trim()}` : formSeqNo.trim()).toLowerCase() &&
                        (!editingRecord || r._id !== editingRecord._id)
                    ) && (
                      <span className="text-red-600 font-bold flex items-center gap-1 text-[11px]">
                        ⚠️ Bu numara bu sekmede zaten kayıtlı!
                      </span>
                    )}
                </div>
              </div>

              {/* Adı Soyadı & TC Kimlik No */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Adı Soyadı (Boşsa "Boş Dosya" olur)
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <UserIcon className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type="text"
                      value={formData.applicantName}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const { tc: extractedTc, cleanText } = extractAndCleanTC(raw);
                        if (extractedTc) {
                          setFormData({
                            ...formData,
                            applicantName: cleanText || formData.applicantName,
                            tcNo: extractedTc,
                          });
                          return;
                        }
                        setFormData({ ...formData, applicantName: raw });
                      }}
                      placeholder="Örn: Fatma Demir"
                      className="block w-full pl-10 pr-3.5 py-2.5 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    T.C. Kimlik No
                  </label>
                  <input
                    type="text"
                    maxLength={11}
                    value={formData.tcNo}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        tcNo: e.target.value.replace(/\D/g, "").slice(0, 11),
                      })
                    }
                    placeholder="11 haneli T.C."
                    className="block w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm font-mono bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Eşinin Adı Soyadı & Eş TC */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Eşinin Adı Soyadı
                  </label>
                  <input
                    type="text"
                    value={formData.spouseName}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const { tc: extractedTc, cleanText } = extractAndCleanTC(raw);
                      if (extractedTc) {
                        setFormData({
                          ...formData,
                          spouseName: cleanText || formData.spouseName,
                          spouseTcNo: extractedTc,
                        });
                        return;
                      }
                      setFormData({ ...formData, spouseName: raw });
                    }}
                    placeholder="Örn: Mehmet Demir"
                    className="block w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Eşinin T.C. Kimlik No
                  </label>
                  <input
                    type="text"
                    maxLength={11}
                    value={formData.spouseTcNo}
                    onChange={(e) =>
                      setFormData({
                        ...formData,
                        spouseTcNo: e.target.value.replace(/\D/g, "").slice(0, 11),
                      })
                    }
                    placeholder="Eş T.C. (isteğe bağlı)"
                    className="block w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm font-mono bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Yardım Türü ve Kayıt / Başvuru Tarihi */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Yardım Türü
                  </label>
                  <input
                    type="text"
                    value={formData.helpType}
                    onChange={(e) => setFormData({ ...formData, helpType: e.target.value })}
                    placeholder="Örn: Gıda, Nakdi, Kömür..."
                    className="block w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Dosya Açılış Tarihi (Boş bırakılabilir)
                  </label>
                  <input
                    type="date"
                    value={formData.applicationDate}
                    onChange={(e) => setFormData({ ...formData, applicationDate: e.target.value })}
                    className="block w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Mahalle / Köy ve Telefon */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Mahalle / Köy
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <MapPin className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type="text"
                      value={formData.neighborhood}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const parsed = extractNeighborhoodAndAddress(raw);
                        if (parsed.neighborhood && parsed.remainingAddress.length >= 2) {
                          setFormData({ ...formData, neighborhood: parsed.neighborhood });
                          return;
                        }
                        setFormData({ ...formData, neighborhood: raw });
                      }}
                      placeholder="Örn: Fatih Mahallesi"
                      className="block w-full pl-10 pr-3.5 py-2.5 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Telefon
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none">
                      <Phone className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                      type="text"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      placeholder="05XX XXX XX XX"
                      className="block w-full pl-10 pr-3.5 py-2.5 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>

              {/* Durum ve Açıklama */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Dosya Durumu
                  </label>
                  <select
                    value={formData.fileStatus}
                    onChange={(e) => setFormData({ ...formData, fileStatus: e.target.value })}
                    className="block w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="Aktif">Aktif</option>
                    <option value="Boş Dosya">Boş Dosya</option>
                    <option value="Pasif">Pasif</option>
                    <option value="Arşiv">Arşiv</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Açıklama / Not
                  </label>
                  <input
                    type="text"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                    placeholder="Ek açıklama"
                    className="block w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-sm bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Alt Butonlar */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsFormModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-all shadow-md shadow-blue-600/20"
                >
                  {editingRecord
                    ? "Değişiklikleri Kaydet"
                    : targetEmptyFileId
                    ? "Boş Dosyayı Güncelle"
                    : "Kaydı Oluştur"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* EXCEL YÜKLEME & EŞLEŞTİRME MODALI                         */}
      {/* ========================================================= */}
      {isExcelModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
            onClick={() => !uploadingExcel && setIsExcelModalOpen(false)}
          />

          <div className="relative w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-100 p-6 z-10 animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-indigo-100 text-indigo-600 rounded-2xl">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800">Excel Dosyası İçe Aktarma</h3>
                  <p className="text-xs text-slate-500">
                    Dosya: <strong>{excelFileName}</strong> ({parsedRows.length} satır tespit edildi)
                  </p>
                </div>
              </div>
              <button
                disabled={uploadingExcel}
                onClick={() => setIsExcelModalOpen(false)}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              {/* ÇOKLU SEKME SEÇİCİ */}
              {sheetNamesList.length > 1 && (
                <div className="p-4 bg-slate-100 rounded-2xl border border-slate-200">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-indigo-600" />
                      Excel Sekmeleri ({sheetNamesList.length} Sekme Tespit Edildi):
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected = sheetNamesList.every((s) => selectedUploadSheets[s]);
                        const next: { [k: string]: boolean } = {};
                        sheetNamesList.forEach((s) => {
                          next[s] = !allSelected;
                        });
                        setSelectedUploadSheets(next);
                      }}
                      className="text-[11px] font-semibold text-indigo-600 hover:underline"
                    >
                      {sheetNamesList.every((s) => selectedUploadSheets[s]) ? "Seçimi Kaldır" : "Tümünü Seç"}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {sheetNamesList.map((sName) => {
                      const isChecked = selectedUploadSheets[sName] !== false;
                      const rowCount = parsedSheets[sName]?.rows?.length || 0;
                      const isCurrent = activePreviewSheet === sName;
                      return (
                        <div
                          key={sName}
                          onClick={() => {
                            setActivePreviewSheet(sName);
                            setDetectedColumns(parsedSheets[sName]?.columns || []);
                            setParsedRows(parsedSheets[sName]?.rows || []);
                          }}
                          className={`cursor-pointer px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-all ${
                            isCurrent
                              ? "bg-indigo-600 text-white border-indigo-600 shadow-sm"
                              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              setSelectedUploadSheets((prev) => ({
                                ...prev,
                                [sName]: e.target.checked,
                              }));
                            }}
                            className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5"
                          />
                          <span>{sName}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                              isCurrent ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {rowCount} satır
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="p-4 bg-indigo-50/70 border border-indigo-200/60 rounded-2xl text-xs text-indigo-900 leading-relaxed space-y-1">
                <span className="font-bold block">Otomatik Dönüştürme Kuralları:</span>
                <p>• <strong>Başvuru No:</strong> Birincil anahtar (Primary Key) olarak kaydedilir.</p>
                <p>• <strong>Ad Soyad T.C. Kontrolü:</strong> Adı soyadı içinde T.C. kimlik numarası varsa otomatik ayıklanır ve isim temizlenir.</p>
                <p>• <strong>Tarih & Yardım Türü:</strong> Tarih alanı yok ise veya yardım türü sütununda tarih var ise kayıt tarihi o yapılır. Herhangi bir tarih yok ise tarih alanı boş bırakılır.</p>
                <p>• <strong>Boş Dosyalar:</strong> Adı soyadı boş olan kayıtlar otomatik olarak "Boş Dosya" olarak işaretlenir.</p>
              </div>

              {/* Sütun Eşleştirme Seçenekleri */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-2xl border border-slate-200/80">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Başvuru / Hane / Dosya No Sütunu <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={customMapping.applicationNo}
                    onChange={(e) =>
                      setCustomMapping({ ...customMapping, applicationNo: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
                  >
                    <option value="">Seçiniz...</option>
                    {detectedColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Adı Soyadı Sütunu
                  </label>
                  <select
                    value={customMapping.applicantName}
                    onChange={(e) =>
                      setCustomMapping({ ...customMapping, applicantName: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs font-semibold bg-white"
                  >
                    <option value="">Seçiniz (veya boş bırakınız)...</option>
                    {detectedColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Eşinin Adı Soyadı Sütunu
                  </label>
                  <select
                    value={customMapping.spouseName}
                    onChange={(e) =>
                      setCustomMapping({ ...customMapping, spouseName: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                  >
                    <option value="">(Yoksa atla)</option>
                    {detectedColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Yardım Türü veya Başvuru Tarihi
                  </label>
                  <select
                    value={customMapping.helpType}
                    onChange={(e) =>
                      setCustomMapping({ ...customMapping, helpType: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                  >
                    <option value="">(Yoksa atla)</option>
                    {detectedColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Mahalle / Köy Sütunu
                  </label>
                  <select
                    value={customMapping.neighborhood}
                    onChange={(e) =>
                      setCustomMapping({ ...customMapping, neighborhood: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                  >
                    <option value="">(Yoksa atla)</option>
                    {detectedColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Ayrı T.C. Kimlik No Sütunu
                  </label>
                  <select
                    value={customMapping.tcNo}
                    onChange={(e) =>
                      setCustomMapping({ ...customMapping, tcNo: e.target.value })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
                  >
                    <option value="">(İsimden otomatik ayıklanır veya ayrı seçin)</option>
                    {detectedColumns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Önizleme Tablosu */}
              <div>
                <p className="text-xs font-bold text-slate-700 mb-2">
                  Excel Önizlemesi (İlk 3 Satır):
                </p>
                <div className="border border-slate-200 rounded-2xl overflow-hidden overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-700">
                      <tr>
                        {detectedColumns.slice(0, 6).map((col) => (
                          <th key={col} className="p-2.5 font-bold">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {parsedRows.slice(0, 3).map((r, i) => (
                        <tr key={i} className="bg-white">
                          {detectedColumns.slice(0, 6).map((col) => (
                            <td key={col} className="p-2.5 text-slate-600 truncate max-w-xs">
                              {String(r[col] || "-")}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Butonlar */}
              <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={uploadingExcel}
                  onClick={() => setIsExcelModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-colors"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  disabled={uploadingExcel}
                  onClick={handleExecuteImport}
                  className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-all shadow-md shadow-indigo-600/20 flex items-center gap-2"
                >
                  {uploadingExcel ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Yükleniyor...
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-4 h-4" />
                      {parsedRows.length} Kaydı Güvenli Yükle
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* Modern Dialog Bileşeni - En son render edilerek tüm pencerelerin ve modalların üstünde kalması garanti altına alındı */}
      <ModernConfirmDialog
        isOpen={dialogState.isOpen}
        onClose={() => {
          if (dialogState.onClose) dialogState.onClose();
          else setDialogState((prev) => ({ ...prev, isOpen: false }));
        }}
        title={dialogState.title}
        message={dialogState.message}
        details={dialogState.details}
        type={dialogState.type}
        confirmText={dialogState.confirmText}
        cancelText={dialogState.cancelText}
        onConfirm={dialogState.onConfirm}
        secondaryAction={dialogState.secondaryAction}
        isLoading={dialogState.isLoading}
      />
    </div>
  );
}
