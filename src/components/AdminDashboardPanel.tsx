import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  FileText,
  Image as ImageIcon,
  List,
  Lock,
  LogIn,
  LogOut,
  Paperclip,
  Pencil,
  PlusCircle,
  Save,
  Search,
  ShieldAlert,
  Shuffle,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { useFirebasePermit } from '../context/FirebasePermitContext';
import { DEFAULT_PERMIT_DATA } from '../data/defaultPermit';
import {
  IMPORTED_CONTRACTS_BATCH,
} from '../data/importedContractsBatch';
import { BOOTSTRAPPED_ADMIN_EMAIL, FIRESTORE_UPGRADE_URL } from '../lib/firebase';
import {
  DEFAULT_BENEFICIARY_NAME,
  DEFAULT_BENEFICIARY_NUMBER,
  PERMIT_DATE_PATTERN,
  PERMIT_FIELD_LIMITS,
  PermitData,
  areEstablishmentNamesEqual,
  isValidPermitSlug,
  isWatermasterEstablishmentName,
} from '../types/permit';
import { generatePermitPdf, isSupportedAttachmentFile } from '../utils/permitPdf';
import { PermitDocumentView } from './PermitDocumentView';

interface AdminDashboardPanelProps {
  onNavigate: (path: string) => void;
}

const EMPTY_NEW_PERMIT: PermitData = {
  permitNumber: '',
  permitType: 'عقد أجير',
  startDate: '',
  endDate: '',
  verificationStatus: 'ساري / فعال',
  workerName: '',
  workerIdNumber: '',
  nationality: '',
  occupation: '',
  gender: 'ذكر',
  birthDate: '',
  firstEstablishmentName: DEFAULT_BENEFICIARY_NAME,
  firstEstablishmentNumber: DEFAULT_BENEFICIARY_NUMBER,
  secondEstablishmentName: '',
  secondEstablishmentNumber: '',
  customLogoDataUrl: '',
  platformTitle: 'التحقق من تصريح أجير',
  platformSubtitle: 'تم التحقق من التصريح بنجاح.',
};

const STATUS_PRESETS = ['ساري / فعال', 'موقوف مؤقتاً', 'منتهي الصلاحية'];
const LAST_DATES_STORAGE_KEY = 'ajeer_admin_last_dates';

function getTodayDateString(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function loadLastDates(): { startDate: string; endDate: string } {
  try {
    const raw = window.localStorage.getItem(LAST_DATES_STORAGE_KEY);
    if (!raw) return { startDate: '', endDate: '' };
    const parsed = JSON.parse(raw) as { startDate?: unknown; endDate?: unknown };
    return {
      startDate:
        typeof parsed.startDate === 'string' && PERMIT_DATE_PATTERN.test(parsed.startDate)
          ? parsed.startDate
          : '',
      endDate:
        typeof parsed.endDate === 'string' && PERMIT_DATE_PATTERN.test(parsed.endDate)
          ? parsed.endDate
          : '',
    };
  } catch {
    return { startDate: '', endDate: '' };
  }
}

function saveLastDates(startDate: string, endDate: string): void {
  try {
    const current = loadLastDates();
    const next = {
      startDate: PERMIT_DATE_PATTERN.test(startDate) ? startDate : current.startDate,
      endDate: PERMIT_DATE_PATTERN.test(endDate) ? endDate : current.endDate,
    };
    window.localStorage.setItem(LAST_DATES_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage access errors
  }
}

export const AdminDashboardPanel: React.FC<AdminDashboardPanelProps> = ({ onNavigate }) => {
  const {
    allPermits,
    loadingPermitsList,
    user,
    authReady,
    isAdmin,
    saving,
    authError,
    quotaError,
    retryQuotaConnection,
    createPermitWithPermitNumber,
    updatePermitById,
    deletePermitById,
    syncImportedBatch,
    applyWatermasterToAllPermits,
    signInWithGoogle,
    signOutUser,
  } = useFirebasePermit();

  const [mode, setMode] = useState<'list' | 'create' | 'edit'>('list');
  const [editingId, setEditingId] = useState<string>(DEFAULT_PERMIT_DATA.permitNumber);
  const [draft, setDraft] = useState<PermitData>(DEFAULT_PERMIT_DATA);
  const [beneficiaryMode, setBeneficiaryMode] = useState<'watermaster' | 'custom'>('watermaster');
  const [createdSlug, setCreatedSlug] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [generatingPdfKey, setGeneratingPdfKey] = useState<string | null>(null);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const [batchPdfProgress, setBatchPdfProgress] = useState<{ current: number; total: number } | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name'>('newest');
  const [selectedBeneficiary, setSelectedBeneficiary] = useState<string | null>(null);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (filterMenuRef.current && !filterMenuRef.current.contains(event.target as Node)) {
        setFilterMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const beneficiaryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of allPermits) {
      const name = item.data.firstEstablishmentName.trim() || DEFAULT_BENEFICIARY_NAME;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [allPermits]);

  const filteredPermits = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    let list = selectedBeneficiary
      ? allPermits.filter((item) => {
          const name = item.data.firstEstablishmentName.trim() || DEFAULT_BENEFICIARY_NAME;
          return name === selectedBeneficiary;
        })
      : [...allPermits];

    if (query) {
      list = list.filter((item) => {
        const d = item.data;
        return (
          d.workerName.toLowerCase().includes(query) ||
          d.permitNumber.toLowerCase().includes(query) ||
          d.workerIdNumber.toLowerCase().includes(query) ||
          d.secondEstablishmentName.toLowerCase().includes(query) ||
          d.firstEstablishmentName.toLowerCase().includes(query)
        );
      });
    }

    list.sort((a, b) => {
      if (sortBy === 'name') {
        return a.data.workerName.localeCompare(b.data.workerName, 'ar');
      }
      if (sortBy === 'oldest') {
        return a.updatedAtMs - b.updatedAtMs;
      }
      return b.updatedAtMs - a.updatedAtMs;
    });

    return list;
  }, [allPermits, searchQuery, selectedBeneficiary, sortBy]);

  const pendingImportedCount = useMemo(() => {
    const existingIds = new Set(allPermits.map((item) => item.id));
    return IMPORTED_CONTRACTS_BATCH.filter(
      (contract) => !existingIds.has(contract.permitNumber),
    ).length;
  }, [allPermits]);

  const nonWatermasterCount = useMemo(
    () =>
      allPermits.filter(
        (item) =>
          item.data.firstEstablishmentName.trim() !== DEFAULT_BENEFICIARY_NAME ||
          item.data.firstEstablishmentNumber.trim() !== DEFAULT_BENEFICIARY_NUMBER,
      ).length,
    [allPermits],
  );

  const sortLabel =
    sortBy === 'newest'
      ? 'الأحدث إضافة'
      : sortBy === 'oldest'
        ? 'الأقدم إضافة'
        : 'حسب الاسم (أ - ي)';

  const SITE_BASE_URL = 'https://ajeer-qewa-sa.icu';

  const getFullPermitUrl = (slug: string): string => {
    return `${SITE_BASE_URL}/${slug}`;
  };

  const handleCopyUrl = async (slug: string) => {
    const url = getFullPermitUrl(slug);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
    }
    setCopiedId(slug);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const updateField = <K extends keyof PermitData>(key: K, value: PermitData[K]) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'startDate' || key === 'endDate') {
        saveLastDates(next.startDate, next.endDate);
      }
      return next;
    });
    if (feedback) setFeedback(null);
  };

  const handleOpenCreate = () => {
    const lastDates = loadLastDates();

    setDraft({
      ...EMPTY_NEW_PERMIT,
      startDate: lastDates.startDate,
      endDate: lastDates.endDate,
      firstEstablishmentName: DEFAULT_BENEFICIARY_NAME,
      firstEstablishmentNumber: DEFAULT_BENEFICIARY_NUMBER,
    });
    setBeneficiaryMode('watermaster');
    setCreatedSlug(null);
    setAttachedFiles([]);
    setFeedback(null);
    setMode('create');
  };

  const handleOpenEdit = (permitId: string, data: PermitData) => {
    const savedBeneficiaryName = data.firstEstablishmentName.trim() || DEFAULT_BENEFICIARY_NAME;
    const savedBeneficiaryNumber =
      data.firstEstablishmentNumber.trim() || DEFAULT_BENEFICIARY_NUMBER;
    const usesWatermaster =
      isWatermasterEstablishmentName(savedBeneficiaryName) &&
      savedBeneficiaryNumber === DEFAULT_BENEFICIARY_NUMBER;

    setEditingId(permitId);
    setDraft({
      ...data,
      firstEstablishmentName: savedBeneficiaryName,
      firstEstablishmentNumber: savedBeneficiaryNumber,
      customLogoDataUrl: '',
      platformTitle: 'التحقق من تصريح أجير',
      platformSubtitle: 'تم التحقق من التصريح بنجاح.',
    });
    setBeneficiaryMode(usesWatermaster ? 'watermaster' : 'custom');
    setCreatedSlug(null);
    setAttachedFiles([]);
    setFeedback(null);
    setMode('edit');
  };

  const trimmedPermitNumber = draft.permitNumber.trim();
  const isDuplicatePermitNumber =
    Boolean(trimmedPermitNumber) &&
    allPermits.some(
      (item) =>
        (mode === 'create' || item.id !== editingId) &&
        (item.id.toLowerCase() === trimmedPermitNumber.toLowerCase() ||
          item.data.permitNumber.trim().toLowerCase() === trimmedPermitNumber.toLowerCase()),
    );

  const trimmedWorkerIdNumber = draft.workerIdNumber.trim();
  const duplicateWorkerIdMatch = useMemo(() => {
    if (!trimmedWorkerIdNumber) return undefined;
    const target = trimmedWorkerIdNumber.toLowerCase();
    return allPermits.find(
      (item) =>
        (mode === 'create' || item.id !== editingId) &&
        item.data.workerIdNumber.trim().toLowerCase() === target,
    );
  }, [allPermits, editingId, mode, trimmedWorkerIdNumber]);
  const isDuplicateWorkerIdNumber = Boolean(duplicateWorkerIdMatch);

  const activeBeneficiaryName =
    beneficiaryMode === 'watermaster'
      ? DEFAULT_BENEFICIARY_NAME
      : draft.firstEstablishmentName.trim();

  const isMatchingProviderAndBeneficiary = Boolean(
    draft.secondEstablishmentName.trim() &&
      activeBeneficiaryName &&
      areEstablishmentNamesEqual(draft.secondEstablishmentName, activeBeneficiaryName),
  );

  const trimmedServiceProviderName = draft.secondEstablishmentName.trim().replace(/\s+/g, ' ');
  const matchingServiceProviderNumbers = useMemo(() => {
    if (!trimmedServiceProviderName) return [];
    const target = trimmedServiceProviderName.toLowerCase();
    const seen = new Set<string>();
    const matches: { establishmentNumber: string; permitNumber: string }[] = [];
    for (const item of allPermits) {
      if (mode !== 'create' && item.id === editingId) continue;
      const existingName = item.data.secondEstablishmentName
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();
      const existingNum = item.data.secondEstablishmentNumber.trim();
      if (existingName === target && existingNum && !seen.has(existingNum.toLowerCase())) {
        seen.add(existingNum.toLowerCase());
        matches.push({
          establishmentNumber: existingNum,
          permitNumber: item.data.permitNumber,
        });
      }
    }
    return matches;
  }, [allPermits, editingId, mode, trimmedServiceProviderName]);

  const validateRequiredFields = (data: PermitData): string | null => {
    const cleanPermitNumber = data.permitNumber.trim();
    if (!cleanPermitNumber) return 'يرجى إدخال رقم التصريح (حقل إجباري).';
    if (!isValidPermitSlug(cleanPermitNumber)) {
      return 'رقم التصريح يجب أن يتكون من أحرف إنجليزية وأرقام أو (- / _) فقط بدون مسافات لأنه يُستخدم كرابط للصفحة.';
    }
    const duplicateExists = allPermits.some(
      (item) =>
        (mode === 'create' || item.id !== editingId) &&
        (item.id.toLowerCase() === cleanPermitNumber.toLowerCase() ||
          item.data.permitNumber.trim().toLowerCase() === cleanPermitNumber.toLowerCase()),
    );
    if (duplicateExists) {
      return `تنبيه: رقم التصريح "${cleanPermitNumber}" مسجل مسبقاً! يرجى إدخال رقم تصريح جديد غير مكرر.`;
    }
    if (!data.permitType.trim()) return 'يرجى إدخال نوع التصريح.';
    if (!data.startDate.trim()) return 'يرجى إدخال تاريخ بداية التصريح.';
    if (!data.endDate.trim()) return 'يرجى إدخال تاريخ نهاية التصريح.';
    if (!data.workerName.trim()) return 'يرجى إدخال اسم العامل.';
    const cleanWorkerId = data.workerIdNumber.trim();
    if (!cleanWorkerId) return 'يرجى إدخال رقم الهوية / الإقامة.';
    const duplicateWorkerId = allPermits.find(
      (item) =>
        (mode === 'create' || item.id !== editingId) &&
        item.data.workerIdNumber.trim().toLowerCase() === cleanWorkerId.toLowerCase(),
    );
    if (duplicateWorkerId) {
      return `تنبيه: رقم الهوية / الإقامة "${cleanWorkerId}" مسجل مسبقاً في العقد "${duplicateWorkerId.data.permitNumber}" باسم "${duplicateWorkerId.data.workerName}"! لا يمكن إكمال العملية برقم إقامة مكرر.`;
    }
    if (!data.nationality.trim()) return 'يرجى إدخال الجنسية.';
    if (!data.occupation.trim()) return 'يرجى إدخال المهنة.';
    if (!data.birthDate.trim()) return 'يرجى إدخال تاريخ الميلاد.';
    if (!data.secondEstablishmentName.trim()) return 'يرجى إدخال اسم منشأة مقدم الخدمة.';
    if (!data.secondEstablishmentNumber.trim()) return 'يرجى إدخال رقم منشأة مقدم الخدمة.';
    const finalBeneficiaryName =
      beneficiaryMode === 'watermaster'
        ? DEFAULT_BENEFICIARY_NAME
        : data.firstEstablishmentName.trim();
    const finalBeneficiaryNumber =
      beneficiaryMode === 'watermaster'
        ? DEFAULT_BENEFICIARY_NUMBER
        : data.firstEstablishmentNumber.trim();
    if (!finalBeneficiaryName) return 'يرجى إدخال اسم المنشأة المستفيدة من الخدمة.';
    if (!finalBeneficiaryNumber) return 'يرجى إدخال رقم المنشأة المستفيدة من الخدمة.';
    if (areEstablishmentNamesEqual(data.secondEstablishmentName, finalBeneficiaryName)) {
      return `تنبيه: لا يمكن تكرار اسم مقدم الخدمة في خانة المنشأة المستفيدة من الخدمة (${finalBeneficiaryName})! يرجى تغيير اسم أحد الطرفين.`;
    }
    return null;
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const validationError = validateRequiredFields(draft);
    if (validationError) {
      setFeedback({ type: 'error', text: validationError });
      return;
    }

    const payload: PermitData = {
      ...draft,
      firstEstablishmentName:
        beneficiaryMode === 'watermaster'
          ? DEFAULT_BENEFICIARY_NAME
          : draft.firstEstablishmentName.trim(),
      firstEstablishmentNumber:
        beneficiaryMode === 'watermaster'
          ? DEFAULT_BENEFICIARY_NUMBER
          : draft.firstEstablishmentNumber.trim(),
      customLogoDataUrl: '',
      platformTitle: 'التحقق من تصريح أجير',
      platformSubtitle: 'تم التحقق من التصريح بنجاح.',
    };

    try {
      saveLastDates(payload.startDate, payload.endDate);
      if (mode === 'create') {
        const slug = await createPermitWithPermitNumber(payload);
        setCreatedSlug(slug);
        setEditingId(slug);
        setGeneratingPdfKey('submit');
        try {
          await generatePermitPdf({ ...payload, permitNumber: slug }, attachedFiles);
          setFeedback({
            type: 'success',
            text:
              attachedFiles.length > 0
                ? 'تم حفظ التصريح، إنشاء الرابط، ودمج المرفق في ملف PDF واحد بنجاح.'
                : 'تم حفظ التصريح، إنشاء الرابط، وتحميل ملف PDF بنجاح.',
          });
        } catch (pdfErr) {
          setFeedback({
            type: 'error',
            text:
              pdfErr instanceof Error
                ? `تم حفظ التصريح بنجاح، لكن تعذّر تحميل PDF: ${pdfErr.message}`
                : 'تم حفظ التصريح بنجاح، لكن تعذّر تحميل ملف PDF.',
          });
        } finally {
          setGeneratingPdfKey(null);
        }
      } else {
        const updatedSlug = await updatePermitById(editingId, payload);
        setEditingId(updatedSlug);
        setCreatedSlug(updatedSlug);
        setFeedback({
          type: 'success',
          text: 'تم تعديل وحفظ بيانات التصريح بنجاح.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حفظ التصريح.',
      });
    }
  };

  const handleDeletePermit = async (permitId: string) => {
    setFeedback(null);
    try {
      await deletePermitById(permitId);
      setConfirmDeleteId(null);
      setFeedback({ type: 'success', text: 'تم حذف التصريح بنجاح.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حذف التصريح.',
      });
    }
  };

  const generateRandomPermitNumber = () => {
    const existingIds = new Set(
      allPermits.flatMap((item) => [
        item.id.toUpperCase(),
        item.data.permitNumber.trim().toUpperCase(),
      ]),
    );

    let candidate = '';
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const digits = Array.from({ length: 7 }, () => Math.floor(Math.random() * 10)).join('');
      candidate = `TQ${digits}`;
      if (!existingIds.has(candidate)) {
        break;
      }
    }
    updateField('permitNumber', candidate);
  };

  const generateRandomEstablishmentNumber = (): string => {
    const digits = Array.from({ length: 6 }, () => Math.floor(Math.random() * 10)).join('');
    return `1-1${digits}`;
  };

  const handleSelectAttachments = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    const valid: File[] = [];
    const invalidNames: string[] = [];
    for (const file of files) {
      if (isSupportedAttachmentFile(file)) {
        valid.push(file);
      } else {
        invalidNames.push(file.name);
      }
    }

    if (invalidNames.length > 0) {
      setFeedback({
        type: 'error',
        text: `بعض الملفات غير مدعومة (${invalidNames.join('، ')}). الصيغ المدعومة هي PDF أو الصور فقط.`,
      });
    } else if (feedback?.type === 'error') {
      setFeedback(null);
    }

    if (valid.length > 0) {
      setAttachedFiles((prev) => [...prev, ...valid]);
    }
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleDownloadPdf = async (
    permit: PermitData,
    sourceKey: string,
    extraAttachments: File[] = [],
  ) => {
    setFeedback(null);
    if (sourceKey === 'draft' && isDuplicateWorkerIdNumber && duplicateWorkerIdMatch) {
      setFeedback({
        type: 'error',
        text: `تنبيه: رقم الهوية / الإقامة "${trimmedWorkerIdNumber}" مسجل مسبقاً في العقد "${duplicateWorkerIdMatch.data.permitNumber}" باسم "${duplicateWorkerIdMatch.data.workerName}"! لا يمكن إكمال العملية برقم إقامة مكرر.`,
      });
      return;
    }
    if (!permit.workerName.trim()) {
      setFeedback({
        type: 'error',
        text: 'يرجى إدخال اسم العامل قبل تحميل ملف PDF.',
      });
      return;
    }
    const targetBeneficiaryName =
      permit.firstEstablishmentName.trim() || DEFAULT_BENEFICIARY_NAME;
    if (
      permit.secondEstablishmentName.trim() &&
      areEstablishmentNamesEqual(permit.secondEstablishmentName, targetBeneficiaryName)
    ) {
      setFeedback({
        type: 'error',
        text: `تنبيه: لا يمكن تكرار اسم مقدم الخدمة في خانة المنشأة المستفيدة من الخدمة (${targetBeneficiaryName})! يرجى تغيير اسم أحد الطرفين.`,
      });
      return;
    }
    setGeneratingPdfKey(sourceKey);
    try {
      await generatePermitPdf(permit, extraAttachments);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر إنشاء ملف PDF.',
      });
    } finally {
      setGeneratingPdfKey(null);
    }
  };

  const handleSyncImportedBatch = async () => {
    setFeedback(null);
    try {
      const result = await syncImportedBatch(IMPORTED_CONTRACTS_BATCH);
      setFeedback({
        type: 'success',
        text:
          result.savedCount > 0
            ? `تم حفظ ${result.savedCount} عقد جديد في النظام بنجاح بنهاية 2027/5/16.`
            : 'جميع العقود المرفقة (13 عقداً) محفوظة ومطابقة بالفعل في النظام.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر حفظ العقود المرفقة.',
      });
    }
  };

  const handleApplyWatermasterToAll = async () => {
    setFeedback(null);
    try {
      const result = await applyWatermasterToAllPermits();
      setFeedback({
        type: 'success',
        text:
          result.updatedCount > 0
            ? `تم تحديث ${result.updatedCount} تصريح ليكون المستفيد منها «${DEFAULT_BENEFICIARY_NAME}».`
            : `جميع التصاريح مسجلة بالفعل على «${DEFAULT_BENEFICIARY_NAME}».`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحديث التصاريح إلى واترماستر.',
      });
    }
  };

  const handleDownloadAllPermitsPdfs = async () => {
    setFeedback(null);
    if (allPermits.length === 0) {
      setFeedback({
        type: 'error',
        text: 'لا توجد عقود لتحميلها حالياً.',
      });
      return;
    }
    const targets = allPermits.map((item) => item.data);
    setBatchPdfProgress({ current: 0, total: targets.length });
    setGeneratingPdfKey('batch-pdf');
    try {
      for (let i = 0; i < targets.length; i += 1) {
        setBatchPdfProgress({ current: i + 1, total: targets.length });
        await generatePermitPdf(targets[i]);
        if (i < targets.length - 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 350));
        }
      }
      setFeedback({
        type: 'success',
        text: `تم تحميل جميع العقود (${targets.length} عقود) بصيغة PDF بنجاح.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'تعذّر تحميل جميع العقود.',
      });
    } finally {
      setBatchPdfProgress(null);
      setGeneratingPdfKey(null);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-lg mx-auto my-8 border border-gray-200 rounded-xl p-8 text-center bg-white">
        <p className="text-sm text-gray-600 font-medium">جاري التحقق من حالة الحساب...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-lg mx-auto my-8 border border-gray-200 rounded-xl p-6 sm:p-8 bg-white space-y-5 text-center">
        <div className="w-12 h-12 rounded-full bg-gray-100 text-gray-800 flex items-center justify-center mx-auto">
          <Lock className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-gray-950">لوحة الإدارة</h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            يلزم تسجيل الدخول بواسطة حساب Google المصرح به لإضافة وتعديل التصاريح.
          </p>
        </div>

        {authError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
            {authError}
          </div>
        )}

        <div className="flex items-center justify-center pt-2">
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B2240] hover:bg-[#14345c] text-white text-sm font-semibold transition-colors"
          >
            <LogIn className="w-4 h-4" aria-hidden="true" />
            <span>تسجيل الدخول بحساب Google</span>
          </button>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto my-8 border border-gray-200 rounded-xl p-6 sm:p-8 bg-white space-y-5 text-center">
        <div className="w-12 h-12 rounded-full bg-red-50 text-red-700 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h2 className="text-lg font-bold text-gray-950">غير مصرح بالدخول</h2>
          <p className="text-sm text-gray-600 leading-relaxed">
            الحساب{' '}
            <span dir="ltr" className="font-semibold text-gray-900">
              {user.email}
            </span>{' '}
            غير مصرح له بإدارة التصاريح. الدخول الوحيد المصرح به هو:{' '}
            <span dir="ltr" className="font-semibold text-gray-900">
              {BOOTSTRAPPED_ADMIN_EMAIL}
            </span>
            .
          </p>
        </div>
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-gray-900 text-white text-sm font-semibold hover:bg-gray-800 transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    );
  }

  const inputClass =
    'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-[#0B2240] focus:outline-none';
  const labelClass = 'block text-xs font-semibold text-gray-700 mb-1.5';

  return (
    <div className="space-y-6">
      {/* Top Admin Bar */}
      <div className="border border-gray-200 rounded-xl bg-[#f8f9fa] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-gray-950">
            لوحة إدارة التصاريح
          </h2>
          <p className="text-xs text-gray-600 mt-0.5">
            المشرف المعتمد:{' '}
            <span dir="ltr" className="font-semibold text-gray-900">
              {user.email}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-gray-300 bg-white text-red-700 hover:bg-red-50 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>خروج</span>
          </button>
        </div>
      </div>

      {/* Quota Exceeded Banner */}
      {quotaError && (
        <div
          role="alert"
          className="border border-amber-300 bg-amber-50 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950"
        >
          <div className="flex items-start gap-2.5 text-xs sm:text-sm leading-relaxed">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
            <div>
              <div className="font-bold">تنبيه حصة قاعدة البيانات (Firestore)</div>
              <p className="mt-0.5 text-amber-900">{quotaError}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void retryQuotaConnection()}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>إعادة التحقق</span>
            </button>
            <a
              href={FIRESTORE_UPGRADE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>فتح إعدادات Firestore</span>
            </a>
          </div>
        </div>
      )}

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2.5 border-b border-gray-200 pb-3">
        <button
          type="button"
          onClick={() => {
            setMode('list');
            setCreatedSlug(null);
            setFeedback(null);
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
            mode === 'list'
              ? 'bg-[#0B2240] text-white'
              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          <List className="w-4 h-4" aria-hidden="true" />
          <span>جميع التصاريح ({allPermits.length})</span>
        </button>

        <button
          type="button"
          onClick={handleOpenCreate}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${
            mode === 'create'
              ? 'bg-[#1e7a43] text-white'
              : 'bg-emerald-50 text-[#1e7a43] border border-emerald-200 hover:bg-emerald-100'
          }`}
        >
          <PlusCircle className="w-4 h-4" aria-hidden="true" />
          <span>إضافة تصريح جديد</span>
        </button>

        {pendingImportedCount > 0 && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSyncImportedBatch()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B2240] hover:bg-[#13325c] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <span>
              {saving
                ? 'جاري حفظ العقود...'
                : `حفظ العقود المرفقة (${pendingImportedCount})`}
            </span>
          </button>
        )}

        {nonWatermasterCount > 0 && (
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleApplyWatermasterToAll()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 text-[#1e7a43] text-sm font-semibold transition-colors cursor-pointer"
          >
            <span>
              {saving
                ? 'جاري التحديث...'
                : `تعيين الكل: واترماستر (${nonWatermasterCount})`}
            </span>
          </button>
        )}

        <button
          type="button"
          disabled={generatingPdfKey !== null || allPermits.length === 0}
          onClick={() => void handleDownloadAllPermitsPdfs()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#0B2240] bg-white hover:bg-slate-50 disabled:opacity-60 text-[#0B2240] text-sm font-semibold transition-colors cursor-pointer"
        >
          <FileDown className="w-4 h-4" aria-hidden="true" />
          <span>
            {batchPdfProgress
              ? `جاري التحميل (${batchPdfProgress.current}/${batchPdfProgress.total})...`
              : `تحميل جميع العقود (${allPermits.length})`}
          </span>
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl border text-sm font-medium flex items-center gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-300 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Newly Created Permit Full Link Card */}
      {createdSlug && (
        <div className="border-2 border-emerald-500 rounded-xl bg-emerald-50/70 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-bold text-emerald-950">
              رابط التصريح الجديد جاهز للمشاركة:
            </h3>
            <span className="text-xs font-semibold text-emerald-800" dir="ltr">
              /{createdSlug}
            </span>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              readOnly
              dir="ltr"
              value={getFullPermitUrl(createdSlug)}
              className="flex-1 bg-white border border-emerald-300 rounded-lg px-3 py-2 text-xs sm:text-sm font-mono text-gray-900"
            />
            <button
              type="button"
              onClick={() => void handleCopyUrl(createdSlug)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#1e7a43] hover:bg-[#166034] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              {copiedId === createdSlug ? (
                <>
                  <Check className="w-4 h-4" aria-hidden="true" />
                  <span>تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" aria-hidden="true" />
                  <span>نسخ الرابط بالكامل</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigate(`/${createdSlug}`)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B2240] hover:bg-[#13325c] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              <span>فتح التصريح</span>
            </button>
            <button
              type="button"
              disabled={generatingPdfKey !== null}
              onClick={() => {
                const target = allPermits.find((p) => p.id === createdSlug)?.data ?? draft;
                void handleDownloadPdf(target, `banner-${createdSlug}`, attachedFiles);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-[#0B2240] bg-white hover:bg-slate-50 disabled:opacity-60 text-[#0B2240] text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileDown className="w-4 h-4" aria-hidden="true" />
              <span>
                {generatingPdfKey === `banner-${createdSlug}` ? 'جاري التحميل...' : 'تحميل PDF'}
              </span>
            </button>
          </div>
        </div>
      )}

      {mode === 'list' ? (
        /* Permits List View */
        <div className="space-y-3">
          {loadingPermitsList ? (
            <div className="border border-gray-200 rounded-xl p-8 text-center text-sm text-gray-500">
              جاري تحميل التصاريح...
            </div>
          ) : allPermits.length === 0 ? (
            <div className="border border-gray-200 rounded-xl p-8 text-center space-y-3 bg-white">
              <p className="text-sm text-gray-600">لا توجد تصاريح مضافة حتى الآن.</p>
              <button
                type="button"
                onClick={handleOpenCreate}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1e7a43] text-white text-sm font-semibold"
              >
                <PlusCircle className="w-4 h-4" aria-hidden="true" />
                <span>إضافة أول تصريح</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Search Bar & Filter/Sort Button */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search
                    className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث بالاسم، رقم التصريح، الهوية، أو المنشأة..."
                    aria-label="بحث في التصاريح"
                    className="w-full rounded-lg border border-gray-300 bg-white pr-9 pl-9 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#0B2240] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="مسح البحث"
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-0.5 cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div ref={filterMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setFilterMenuOpen((prev) => !prev)}
                    aria-expanded={filterMenuOpen}
                    aria-haspopup="menu"
                    className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap max-w-full ${
                      selectedBeneficiary
                        ? 'border-[#1e7a43] bg-emerald-50 text-[#1e7a43] hover:bg-emerald-100'
                        : 'border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate max-w-[220px]">
                      فلترة: {selectedBeneficiary ?? sortLabel}
                    </span>
                  </button>

                  {filterMenuOpen && (
                    <div
                      role="menu"
                      className="absolute left-0 mt-1.5 w-72 max-h-96 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-lg py-1.5 z-30"
                    >
                      <div className="px-3.5 pt-1.5 pb-1 text-[11px] font-bold text-gray-400">
                        الترتيب
                      </div>
                      {(
                        [
                          { id: 'newest', label: 'الأحدث إضافة' },
                          { id: 'oldest', label: 'الأقدم إضافة' },
                          { id: 'name', label: 'حسب الاسم (أ - ي)' },
                        ] as const
                      ).map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={sortBy === option.id}
                          onClick={() => {
                            setSortBy(option.id);
                            setFilterMenuOpen(false);
                          }}
                          className={`w-full px-3.5 py-2 text-right text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                            sortBy === option.id
                              ? 'bg-slate-100 text-[#0B2240]'
                              : 'text-gray-700 hover:bg-gray-50'
                          }`}
                        >
                          <span>{option.label}</span>
                          {sortBy === option.id && (
                            <Check className="w-3.5 h-3.5 text-[#1e7a43] shrink-0" aria-hidden="true" />
                          )}
                        </button>
                      ))}

                      <div className="my-1.5 border-t border-gray-100" />
                      <div className="px-3.5 pt-1 pb-1 text-[11px] font-bold text-gray-400">
                        حسب المنشأة المستفيدة
                      </div>
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={selectedBeneficiary === null}
                        onClick={() => {
                          setSelectedBeneficiary(null);
                          setFilterMenuOpen(false);
                        }}
                        className={`w-full px-3.5 py-2 text-right text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          selectedBeneficiary === null
                            ? 'bg-emerald-50 text-[#1e7a43]'
                            : 'text-gray-700 hover:bg-gray-50'
                        }`}
                      >
                        <span>جميع المنشآت ({allPermits.length})</span>
                        {selectedBeneficiary === null && (
                          <Check className="w-3.5 h-3.5 text-[#1e7a43] shrink-0" aria-hidden="true" />
                        )}
                      </button>

                      {beneficiaryOptions.map((option) => (
                        <button
                          key={option.name}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selectedBeneficiary === option.name}
                          onClick={() => {
                            setSelectedBeneficiary(option.name);
                            setFilterMenuOpen(false);
                          }}
                          className={`w-full px-3.5 py-2 text-right text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            selectedBeneficiary === option.name
                              ? 'bg-emerald-50 text-[#1e7a43]'
                              : 'text-gray-700 hover:bg-gray-50'
                          }`}
                        >
                          <span className="truncate">{option.name}</span>
                          <span className="inline-flex items-center gap-1.5 shrink-0">
                            <span className="text-[11px] text-gray-500 tabular-nums">
                              ({option.count})
                            </span>
                            {selectedBeneficiary === option.name && (
                              <Check className="w-3.5 h-3.5 text-[#1e7a43]" aria-hidden="true" />
                            )}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {selectedBeneficiary && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950">
                  <span>
                    عرض عقود المنشأة المستفيدة:{' '}
                    <span className="font-bold">{selectedBeneficiary}</span> ({filteredPermits.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedBeneficiary(null)}
                    className="inline-flex items-center gap-1 text-emerald-800 hover:text-emerald-950 font-semibold cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>إلغاء الفلترة</span>
                  </button>
                </div>
              )}

              {filteredPermits.length === 0 ? (
                <div className="border border-gray-200 rounded-xl p-8 text-center space-y-3 bg-white">
                  <p className="text-sm text-gray-600">
                    {searchQuery
                      ? `لا توجد تصاريح مطابقة لـ «${searchQuery}».`
                      : `لا توجد تصاريح مسجلة على المنشأة المستفيدة «${selectedBeneficiary ?? ''}».`}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedBeneficiary(null);
                    }}
                    className="px-4 py-2 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-50 cursor-pointer"
                  >
                    عرض جميع التصاريح
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredPermits.map((item, index) => {
                    const displayNumber = filteredPermits.length - index;
                    const fullUrl = getFullPermitUrl(item.id);
                    const isPrimary =
                      item.id === DEFAULT_PERMIT_DATA.permitNumber &&
                      item.data.workerName === DEFAULT_PERMIT_DATA.workerName;
                    const addedDateLabel =
                      item.updatedAtMs > 0
                        ? new Date(item.updatedAtMs).toLocaleString('ar-SA', {
                            year: 'numeric',
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '';
                    return (
                      <div
                        key={item.id}
                        className="border border-gray-200 rounded-xl bg-white p-4 flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <span
                                aria-label={`عقد رقم ${displayNumber}`}
                                className="inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-lg bg-[#0B2240] text-white text-xs font-bold tabular-nums shrink-0 mt-0.5"
                              >
                                {displayNumber}
                              </span>
                              <div className="min-w-0">
                                <h3 className="text-base font-bold text-gray-950 flex flex-wrap items-center gap-2">
                                  <span>{item.data.workerName}</span>
                                  {isPrimary && (
                                    <span className="text-[11px] font-semibold text-[#0B2240] bg-slate-100 px-2 py-0.5 rounded">
                                      التصريح الأساسي
                                    </span>
                                  )}
                                </h3>
                              <p className="text-xs text-gray-500 mt-0.5">
                                رقم الهوية:{' '}
                                <span dir="ltr" className="font-semibold text-gray-800 tabular-nums">
                                  {item.data.workerIdNumber}
                                </span>
                                {' · '}
                                رقم التصريح:{' '}
                                <span className="font-semibold text-gray-800">
                                  {item.data.permitNumber}
                                  </span>
                                </p>
                              </div>
                            </div>
                            <span className="text-xs font-semibold text-[#1e7a43] shrink-0">
                              {item.data.verificationStatus}
                            </span>
                          </div>

                          <div className="text-xs text-gray-600 space-y-1 pt-1">
                            <div>مقدم الخدمة: {item.data.secondEstablishmentName}</div>
                            <div>المستفيد من الخدمة: {item.data.firstEstablishmentName}</div>
                            {addedDateLabel && (
                              <div className="text-[11px] text-gray-400">
                                تاريخ الإضافة: {addedDateLabel}
                              </div>
                            )}
                          </div>

                      <div className="pt-2">
                        <div className="text-[11px] font-semibold text-gray-500 mb-1">
                          رابط التصريح:
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            readOnly
                            dir="ltr"
                            value={fullUrl}
                            className="flex-1 bg-gray-50 border border-gray-200 rounded-md px-2.5 py-1.5 text-xs font-mono text-gray-700"
                          />
                          <button
                            type="button"
                            onClick={() => void handleCopyUrl(item.id)}
                            title="نسخ الرابط"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-gray-200 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 shrink-0"
                          >
                            {copiedId === item.id ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#1e7a43]" aria-hidden="true" />
                                <span>نُسخ</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>نسخ</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-gray-100">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(item.id, item.data)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B2240] hover:bg-[#13325c] text-white text-xs font-semibold transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>تعديل</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onNavigate(`/${item.id}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>عرض</span>
                        </button>
                        <button
                          type="button"
                          disabled={generatingPdfKey !== null}
                          onClick={() => void handleDownloadPdf(item.data, `card-${item.id}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1e7a43] bg-emerald-50/70 hover:bg-emerald-100 disabled:opacity-60 text-[#1e7a43] text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {generatingPdfKey === `card-${item.id}` ? 'جاري...' : 'PDF'}
                          </span>
                        </button>
                      </div>

                      <div>
                        {confirmDeleteId === item.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleDeletePermit(item.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                            >
                              تأكيد الحذف
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold text-gray-600"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-red-600 hover:bg-red-50 text-xs font-semibold transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>حذف</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        /* Create OR Edit Permit Form */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleSubmitForm} className="lg:col-span-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-gray-200 rounded-xl px-4 py-3">
              <h3 className="text-sm font-bold text-gray-950">
                {mode === 'create'
                  ? 'إضافة تصريح جديد (يرجى تعبئة جميع البيانات المطلوبة)'
                  : `تعديل بيانات التصريح (/${editingId})`}
              </h3>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMode('list');
                    setFeedback(null);
                  }}
                  className="text-xs font-semibold text-gray-600 hover:text-gray-900"
                >
                  العودة للقائمة
                </button>
              </div>
            </div>

            {/* Permit Details */}
            <div className="border border-gray-200 rounded-xl bg-white overflow-hidden">
              <div className="bg-[#f4f5f7] px-4 py-3 border-b border-gray-200">
                <h4 className="text-sm font-bold text-gray-950">بيانات التصريح</h4>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label htmlFor="permitNumber" className="text-xs font-semibold text-gray-700">
                      رقم التصريح (إجباري — يُستخدم كرابط للصفحة) *
                    </label>
                    {mode === 'create' && (
                      <button
                        type="button"
                        onClick={generateRandomPermitNumber}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-[#1e7a43] hover:bg-emerald-100 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                      >
                        <Shuffle className="w-3 h-3" aria-hidden="true" />
                        <span>توليد رقم</span>
                      </button>
                    )}
                  </div>
                  <input
                    id="permitNumber"
                    type="text"
                    dir="ltr"
                    required
                    pattern="[A-Za-z0-9_-]+"
                    title="أحرف إنجليزية وأرقام أو (- / _) فقط بدون مسافات"
                    maxLength={PERMIT_FIELD_LIMITS.permitNumber}
                    value={draft.permitNumber}
                    onChange={(e) => updateField('permitNumber', e.target.value)}
                    className={`${inputClass} tabular-nums ${
                      isDuplicatePermitNumber ? 'border-red-500 bg-red-50/40 focus:border-red-600' : ''
                    }`}
                  />
                  {isDuplicatePermitNumber ? (
                    <div
                      role="alert"
                      className="mt-1.5 flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        تنبيه: رقم التصريح «{trimmedPermitNumber}» مسجل مسبقاً، يرجى كتابة رقم آخر.
                      </span>
                    </div>
                  ) : (
                    <p className="mt-1 text-[11px] text-gray-500">
                      رابط الصفحة:{' '}
                      <span dir="ltr" className="font-mono font-semibold text-gray-700 break-all">
                        {SITE_BASE_URL}/{trimmedPermitNumber || '...'}
                      </span>
                    </p>
                  )}
                </div>
                <div>
                  <label htmlFor="permitType" className={labelClass}>
                    نوع التصريح *
                  </label>
                  <input
                    id="permitType"
                    type="text"
                    required
                    maxLength={PERMIT_FIELD_LIMITS.permitType}
                    value={draft.permitType}
                    onChange={(e) => updateField('permitType', e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label htmlFor="startDate" className="text-xs font-semibold text-gray-700">
                      تاريخ بداية التصريح *
                    </label>
                    <button
                      type="button"
                      onClick={() => updateField('startDate', getTodayDateString())}
                      className="px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-[#1e7a43] hover:bg-emerald-100 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      تاريخ اليوم
                    </button>
                  </div>
                  <input
                    id="startDate"
                    type="date"
                    dir="ltr"
                    required
                    value={draft.startDate}
                    onChange={(e) => updateField('startDate', e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <div>
                  <label htmlFor="endDate" className={labelClass}>
                    تاريخ نهاية التصريح *
                  </label>
                  <input
                    id="endDate"
                    type="date"
                    dir="ltr"
                    required
                    value={draft.endDate}
                    onChange={(e) => updateField('endDate', e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
                <div className="sm:col-span-2 space-y-2">
                  <label htmlFor="verificationStatus" className={labelClass}>
                    حالة التصريح *
                  </label>
                  <input
                    id="verificationStatus"
                    type="text"
                    required
                    maxLength={PERMIT_FIELD_LIMITS.verificationStatus}
                    value={draft.verificationStatus}
                    onChange={(e) => updateField('verificationStatus', e.target.value)}
                    className={inputClass}
                  />
                  <div className="flex flex-wrap gap-2 pt-1">
                    {STATUS_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateField('verificationStatus', preset)}
                        className={`px-2.5 py-1 rounded-md border text-xs transition-colors ${
                          draft.verificationStatus === preset
                            ? 'bg-gray-900 text-white border-gray-900'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Worker Details */}
            <div className="border border-gray-200 rounded-xl bg-white overflow-hidden">
              <div className="bg-[#f4f5f7] px-4 py-3 border-b border-gray-200">
                <h4 className="text-sm font-bold text-gray-950">بيانات العامل</h4>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="workerName" className={labelClass}>
                    اسم العامل *
                  </label>
                  <input
                    id="workerName"
                    type="text"
                    required
                    maxLength={PERMIT_FIELD_LIMITS.workerName}
                    value={draft.workerName}
                    onChange={(e) => updateField('workerName', e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="workerIdNumber" className={labelClass}>
                    رقم الهوية / الإقامة *
                  </label>
                  <input
                    id="workerIdNumber"
                    type="text"
                    dir="ltr"
                    required
                    maxLength={PERMIT_FIELD_LIMITS.workerIdNumber}
                    value={draft.workerIdNumber}
                    onChange={(e) => updateField('workerIdNumber', e.target.value)}
                    className={`${inputClass} tabular-nums ${
                      isDuplicateWorkerIdNumber
                        ? 'border-red-500 bg-red-50/40 focus:border-red-600'
                        : ''
                    }`}
                  />
                  {isDuplicateWorkerIdNumber && duplicateWorkerIdMatch && (
                    <div
                      role="alert"
                      className="mt-1.5 flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-700"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        تنبيه: رقم الإقامة «{trimmedWorkerIdNumber}» مسجل مسبقاً في العقد{' '}
                        <span dir="ltr" className="font-mono font-bold">
                          {duplicateWorkerIdMatch.data.permitNumber}
                        </span>{' '}
                        ({duplicateWorkerIdMatch.data.workerName})، لا يمكن إكمال العملية.
                      </span>
                    </div>
                  )}
                </div>
                <div>
                  <label htmlFor="nationality" className={labelClass}>
                    الجنسية *
                  </label>
                  <input
                    id="nationality"
                    type="text"
                    required
                    maxLength={PERMIT_FIELD_LIMITS.nationality}
                    value={draft.nationality}
                    onChange={(e) => updateField('nationality', e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="occupation" className={labelClass}>
                    المهنة *
                  </label>
                  <input
                    id="occupation"
                    type="text"
                    required
                    maxLength={PERMIT_FIELD_LIMITS.occupation}
                    value={draft.occupation}
                    onChange={(e) => updateField('occupation', e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="gender" className={labelClass}>
                    الجنس *
                  </label>
                  <select
                    id="gender"
                    value={draft.gender}
                    onChange={(e) => updateField('gender', e.target.value)}
                    className={inputClass}
                  >
                    <option value="ذكر">ذكر</option>
                    <option value="أنثى">أنثى</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="birthDate" className={labelClass}>
                    تاريخ الميلاد *
                  </label>
                  <input
                    id="birthDate"
                    type="date"
                    dir="ltr"
                    required
                    value={draft.birthDate}
                    onChange={(e) => updateField('birthDate', e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
              </div>
            </div>

            {/* Establishments Details */}
            <div className="border border-gray-200 rounded-xl bg-white overflow-hidden">
              <div className="bg-[#f4f5f7] px-4 py-3 border-b border-gray-200">
                <h4 className="text-sm font-bold text-gray-950">بيانات مقدم الخدمة</h4>
              </div>
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="secondEstablishmentName" className={labelClass}>
                    اسم المنشأة *
                  </label>
                  <input
                    id="secondEstablishmentName"
                    type="text"
                    required
                    maxLength={PERMIT_FIELD_LIMITS.secondEstablishmentName}
                    value={draft.secondEstablishmentName}
                    onChange={(e) => updateField('secondEstablishmentName', e.target.value)}
                    className={`${inputClass} ${
                      isMatchingProviderAndBeneficiary
                        ? 'border-red-500 bg-red-50/40 focus:border-red-600'
                        : matchingServiceProviderNumbers.length > 0
                          ? 'border-amber-400 bg-amber-50/40 focus:border-amber-500'
                          : ''
                    }`}
                  />
                  {matchingServiceProviderNumbers.length > 0 && (
                    <div
                      role="status"
                      className="mt-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-900 space-y-1.5"
                    >
                      <div className="flex items-start gap-1.5 font-semibold">
                        <AlertTriangle
                          className="w-3.5 h-3.5 shrink-0 text-amber-600 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>
                          تنبيه: اسم المنشأة مسجل مسبقاً في عقد سابق برقم المنشأة:
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pr-5">
                        {matchingServiceProviderNumbers.map((match) => (
                          <button
                            key={match.establishmentNumber}
                            type="button"
                            onClick={() =>
                              updateField('secondEstablishmentNumber', match.establishmentNumber)
                            }
                            title="اضغط لتعبئة رقم المنشأة تلقائياً"
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-amber-300 bg-white hover:bg-amber-100 text-amber-950 font-semibold transition-colors cursor-pointer"
                          >
                            <span dir="ltr" className="font-mono font-bold tabular-nums">
                              {match.establishmentNumber}
                            </span>
                            <span className="text-[10px] text-amber-700">(تعبئة الرقم)</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="secondEstablishmentNumber"
                      className="text-xs font-semibold text-gray-700"
                    >
                      رقم المنشأة *
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateField(
                          'secondEstablishmentNumber',
                          generateRandomEstablishmentNumber(),
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-[#1e7a43] hover:bg-emerald-100 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                    >
                      <Shuffle className="w-3 h-3" aria-hidden="true" />
                      <span>تلقائي</span>
                    </button>
                  </div>
                  <input
                    id="secondEstablishmentNumber"
                    type="text"
                    dir="ltr"
                    required
                    maxLength={PERMIT_FIELD_LIMITS.secondEstablishmentNumber}
                    value={draft.secondEstablishmentNumber}
                    onChange={(e) => updateField('secondEstablishmentNumber', e.target.value)}
                    className={`${inputClass} tabular-nums`}
                  />
                </div>
              </div>
            </div>

            <div className="border border-gray-200 rounded-xl bg-white overflow-hidden">
              <div className="bg-[#f4f5f7] px-4 py-3 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-gray-950">
                  بيانات المنشأة المستفيدة من الخدمة (تظهر في ملف PDF) *
                </h4>
                <span className="text-[11px] font-semibold text-[#1e7a43] bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
                  {beneficiaryMode === 'watermaster' ? 'التلقائي: واترماستر' : 'منشأة مخصصة'}
                </span>
              </div>

              <div className="p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBeneficiaryMode('watermaster');
                      setDraft((prev) => ({
                        ...prev,
                        firstEstablishmentName: DEFAULT_BENEFICIARY_NAME,
                        firstEstablishmentNumber: DEFAULT_BENEFICIARY_NUMBER,
                      }));
                      if (feedback) setFeedback(null);
                    }}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      beneficiaryMode === 'watermaster'
                        ? 'border-[#1e7a43] bg-emerald-50 text-[#1e7a43]'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    شركة واترماستر المحدودة (تلقائي)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBeneficiaryMode('custom');
                      if (feedback) setFeedback(null);
                    }}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                      beneficiaryMode === 'custom'
                        ? 'border-[#0B2240] bg-slate-100 text-[#0B2240]'
                        : 'border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    تغيير إلى منشأة أخرى
                  </button>
                </div>

                {beneficiaryMode === 'watermaster' ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3.5 py-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-gray-800">
                    <div>
                      <span className="block text-[11px] font-semibold text-gray-500 mb-0.5">
                        اسم المنشأة المستفيدة
                      </span>
                      <span className="font-bold text-sm text-gray-950">
                        {DEFAULT_BENEFICIARY_NAME}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] font-semibold text-gray-500 mb-0.5">
                        رقم المنشأة
                      </span>
                      <span dir="ltr" className="font-bold text-sm text-gray-950 tabular-nums">
                        {DEFAULT_BENEFICIARY_NUMBER}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                    <div>
                      <label htmlFor="firstEstablishmentName" className={labelClass}>
                        اسم المنشأة المستفيدة *
                      </label>
                      <input
                        id="firstEstablishmentName"
                        type="text"
                        required
                        maxLength={PERMIT_FIELD_LIMITS.firstEstablishmentName}
                        value={draft.firstEstablishmentName}
                        onChange={(e) => updateField('firstEstablishmentName', e.target.value)}
                        className={`${inputClass} ${
                          isMatchingProviderAndBeneficiary
                            ? 'border-red-500 bg-red-50/40 focus:border-red-600'
                            : ''
                        }`}
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <label
                          htmlFor="firstEstablishmentNumber"
                          className="text-xs font-semibold text-gray-700"
                        >
                          رقم المنشأة المستفيدة *
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            updateField(
                              'firstEstablishmentNumber',
                              generateRandomEstablishmentNumber(),
                            )
                          }
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-[#1e7a43] hover:bg-emerald-100 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                        >
                          <Shuffle className="w-3 h-3" aria-hidden="true" />
                          <span>تلقائي</span>
                        </button>
                      </div>
                      <input
                        id="firstEstablishmentNumber"
                        type="text"
                        dir="ltr"
                        required
                        maxLength={PERMIT_FIELD_LIMITS.firstEstablishmentNumber}
                        value={draft.firstEstablishmentNumber}
                        onChange={(e) => updateField('firstEstablishmentNumber', e.target.value)}
                        className={`${inputClass} tabular-nums`}
                      />
                    </div>
                  </div>
                )}

                {isMatchingProviderAndBeneficiary && (
                  <div
                    role="alert"
                    className="flex items-center gap-1.5 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" aria-hidden="true" />
                    <span>
                      تنبيه: لا يمكن تكرار اسم مقدم الخدمة في المنشأة المستفيدة من الخدمة (
                      {activeBeneficiaryName})! يرجى تغيير اسم أحد الطرفين.
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Optional Extra Attachment (File or Image) Merged into Final PDF */}
            <div className="border border-gray-200 rounded-xl bg-white overflow-hidden">
              <div className="bg-[#f4f5f7] px-4 py-3 border-b border-gray-200 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-gray-950">
                  إرفاق ملف أو صورة مع العقد في PDF واحد (اختياري)
                </h4>
                {attachedFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setAttachedFiles([])}
                    className="text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer"
                  >
                    مسح المرفقات ({attachedFiles.length})
                  </button>
                )}
              </div>

              <div className="p-4 space-y-3">
                <input
                  ref={attachmentInputRef}
                  type="file"
                  accept="application/pdf,image/*,.pdf,.png,.jpg,.jpeg,.webp"
                  multiple
                  onChange={handleSelectAttachments}
                  className="hidden"
                />

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-dashed border-gray-300 bg-gray-50/70 p-3.5">
                  <div className="space-y-1">
                    <div className="text-xs font-bold text-gray-900">
                      دمج ملف PDF أو صورة مع العقد النهائي
                    </div>
                    <p className="text-[11px] text-gray-600 leading-relaxed">
                      اختياري: أضف ملف PDF أو صورة ليتم دمجها مباشرة مع شهادة العقد في ملف PDF واحد عند الحفظ أو التحميل.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => attachmentInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#0B2240] bg-white hover:bg-slate-50 text-[#0B2240] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{attachedFiles.length > 0 ? 'إضافة ملف / صورة أخرى' : 'اختيار ملف أو صورة'}</span>
                  </button>
                </div>

                {attachedFiles.length > 0 && (
                  <ul className="space-y-2">
                    {attachedFiles.map((file, index) => {
                      const isPdf =
                        file.type.toLowerCase() === 'application/pdf' ||
                        /\.pdf$/i.test(file.name);
                      return (
                        <li
                          key={`${file.name}-${file.size}-${index}`}
                          className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {isPdf ? (
                              <FileText className="w-4 h-4 text-red-600 shrink-0" aria-hidden="true" />
                            ) : (
                              <ImageIcon
                                className="w-4 h-4 text-blue-600 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span className="font-semibold text-gray-900 truncate" dir="auto">
                              {file.name}
                            </span>
                            <span
                              dir="ltr"
                              className="text-[11px] text-gray-500 shrink-0 tabular-nums"
                            >
                              ({formatFileSize(file.size)})
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachedFiles((prev) => prev.filter((_, idx) => idx !== index))
                            }
                            aria-label={`إزالة ${file.name}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded text-red-600 hover:bg-red-100/70 font-semibold shrink-0 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>إزالة</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* Submit Actions */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={
                  saving ||
                  generatingPdfKey !== null ||
                  isDuplicatePermitNumber ||
                  isDuplicateWorkerIdNumber ||
                  isMatchingProviderAndBeneficiary
                }
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#1e7a43] hover:bg-[#166034] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {mode === 'create' ? (
                  <>
                    <PlusCircle className="w-4 h-4" aria-hidden="true" />
                    <span>
                      {saving || generatingPdfKey === 'submit'
                        ? 'جاري الحفظ وتحميل PDF...'
                        : attachedFiles.length > 0
                          ? 'إضافة التصريح ودمج المرفق (PDF)'
                          : 'إضافة التصريح وتحميل PDF'}
                    </span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" aria-hidden="true" />
                    <span>{saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={
                  generatingPdfKey !== null ||
                  isDuplicatePermitNumber ||
                  isDuplicateWorkerIdNumber ||
                  isMatchingProviderAndBeneficiary
                }
                onClick={() => void handleDownloadPdf(draft, 'draft', attachedFiles)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#0B2240] hover:bg-[#13325c] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <FileDown className="w-4 h-4" aria-hidden="true" />
                <span>
                  {generatingPdfKey === 'draft'
                    ? 'جاري تجهيز PDF...'
                    : attachedFiles.length > 0
                      ? 'تحميل PDF المدمج'
                      : 'تحميل PDF'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('list');
                  setFeedback(null);
                }}
                className="px-4 py-2.5 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 text-sm font-semibold transition-colors cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>

          {/* Live Preview */}
          <aside className="lg:col-span-5 lg:sticky lg:top-6 space-y-2">
            <div className="text-xs font-bold text-gray-500 px-1">معاينة فورية</div>
            <div className="border border-gray-200 rounded-xl p-2 bg-white shadow-xs">
              <PermitDocumentView permit={draft} loading={false} />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
