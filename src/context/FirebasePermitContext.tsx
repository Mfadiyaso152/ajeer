import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_PERMIT_DATA } from '../data/defaultPermit';
import {
  IMPORTED_BATCH_SYNC_STORAGE_KEY,
  IMPORTED_CONTRACTS_BATCH,
  isPermitMatchingImportedBatch,
} from '../data/importedContractsBatch';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  QUOTA_EXCEEDED_USER_MESSAGE,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isQuotaExceededError,
  testConnection,
} from '../lib/firebase';
import {
  DEFAULT_BENEFICIARY_NAME,
  DEFAULT_BENEFICIARY_NUMBER,
  PermitData,
  SAVED_BENEFICIARY_ESTABLISHMENTS,
  areEstablishmentNamesEqual,
  isValidPermitSlug,
  sanitizePermitPayload,
} from '../types/permit';

export interface PermitListItem {
  id: string;
  data: PermitData;
  updatedAtMs: number;
}

export interface ServiceProviderItem {
  id: string;
  name: string;
  establishmentNumber: string;
  createdAtMs: number;
}

interface FirebasePermitContextValue {
  permit: PermitData;
  allPermits: PermitListItem[];
  serviceProviders: ServiceProviderItem[];
  loadingPermitsList: boolean;
  loadingProviders: boolean;
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  saving: boolean;
  authError: string | null;
  quotaError: string | null;
  fetchPermitBySlug: (slug: string) => Promise<PermitData | null>;
  refreshAllPermits: () => Promise<void>;
  retryQuotaConnection: () => Promise<void>;
  addServiceProvider: (name: string, establishmentNumber: string) => Promise<ServiceProviderItem>;
  deleteServiceProvider: (providerId: string) => Promise<void>;
  createPermitWithPermitNumber: (nextData: PermitData) => Promise<string>;
  updatePermitById: (permitId: string, nextData: PermitData) => Promise<string>;
  deletePermitById: (permitId: string) => Promise<void>;
  syncImportedBatch: (
    contracts?: PermitData[],
  ) => Promise<{ savedCount: number; alreadySyncedCount: number }>;
  applyWatermasterToAllPermits: () => Promise<{
    updatedCount: number;
    alreadyWatermasterCount: number;
  }>;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  submitSupportInquiry: (serviceTopic: string, message: string) => Promise<boolean>;
}

const FirebasePermitContext = createContext<FirebasePermitContextValue | undefined>(undefined);

function mapDocToPermitData(data: Record<string, unknown>): PermitData {
  return sanitizePermitPayload({
    permitNumber: String(data.permitNumber ?? DEFAULT_PERMIT_DATA.permitNumber),
    permitType: String(data.permitType ?? DEFAULT_PERMIT_DATA.permitType),
    startDate: String(data.startDate ?? DEFAULT_PERMIT_DATA.startDate),
    endDate: String(data.endDate ?? DEFAULT_PERMIT_DATA.endDate),
    verificationStatus: String(
      data.verificationStatus ?? DEFAULT_PERMIT_DATA.verificationStatus,
    ),
    workerName: String(data.workerName ?? DEFAULT_PERMIT_DATA.workerName),
    workerIdNumber: String(data.workerIdNumber ?? DEFAULT_PERMIT_DATA.workerIdNumber),
    nationality: String(data.nationality ?? DEFAULT_PERMIT_DATA.nationality),
    occupation: String(data.occupation ?? DEFAULT_PERMIT_DATA.occupation),
    gender: String(data.gender ?? DEFAULT_PERMIT_DATA.gender),
    birthDate: String(data.birthDate ?? DEFAULT_PERMIT_DATA.birthDate),
    firstEstablishmentName: String(
      data.firstEstablishmentName ?? DEFAULT_PERMIT_DATA.firstEstablishmentName,
    ),
    firstEstablishmentNumber: String(
      data.firstEstablishmentNumber ?? DEFAULT_PERMIT_DATA.firstEstablishmentNumber,
    ),
    secondEstablishmentName: String(
      data.secondEstablishmentName ?? DEFAULT_PERMIT_DATA.secondEstablishmentName,
    ),
    secondEstablishmentNumber: String(
      data.secondEstablishmentNumber ?? DEFAULT_PERMIT_DATA.secondEstablishmentNumber,
    ),
    customLogoDataUrl: String(data.customLogoDataUrl ?? ''),
    platformTitle: String(data.platformTitle ?? DEFAULT_PERMIT_DATA.platformTitle),
    platformSubtitle: String(data.platformSubtitle ?? DEFAULT_PERMIT_DATA.platformSubtitle),
  });
}

export const DEFAULT_WATERMASTER_PROVIDER_ID = '__default_watermaster__';

const WATERMASTER_ONLY_PROVIDERS: ServiceProviderItem[] = SAVED_BENEFICIARY_ESTABLISHMENTS.map(
  (item, idx) => ({
    id: idx === 0 ? DEFAULT_WATERMASTER_PROVIDER_ID : `__saved_${item.id}__`,
    name: item.name,
    establishmentNumber: item.establishmentNumber,
    createdAtMs: 0,
  }),
);

const WRITE_TIMEOUT_MS = 7500;
const WRITE_TIMEOUT_MESSAGE =
  'تعذّر حفظ التعديلات في قاعدة البيانات (انتهت مهلة الانتظار أو تم بلوغ الحد اليومي المجاني للكتابة في Firestore). يمكنك تحميل ملف PDF مباشرة بالبيانات الحالية.';

async function withWriteTimeout<T>(
  promise: Promise<T>,
  timeoutMessage = WRITE_TIMEOUT_MESSAGE,
): Promise<T> {
  let timerId: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timerId = window.setTimeout(() => {
          reject(new Error(timeoutMessage));
        }, WRITE_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
    }
  }
}

export const FirebasePermitProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [permit, setPermit] = useState<PermitData>(DEFAULT_PERMIT_DATA);
  const [allPermits, setAllPermits] = useState<PermitListItem[]>([]);
  const [serviceProviders] = useState<ServiceProviderItem[]>(WATERMASTER_ONLY_PROVIDERS);
  const [loadingPermitsList, setLoadingPermitsList] = useState<boolean>(false);
  const [loadingProviders] = useState<boolean>(false);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [saving, setSaving] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const hasFetchedAdminDataRef = useRef<boolean>(false);
  const hasCompletedInitialFetchRef = useRef<boolean>(false);
  const hasAutoSyncedBatchRef = useRef<boolean>(false);
  const permitCacheRef = useRef<Map<string, PermitData>>(new Map());

  useEffect(() => {
    void testConnection();
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      setAuthError(null);

      if (
        currentUser &&
        currentUser.emailVerified &&
        currentUser.email === BOOTSTRAPPED_ADMIN_EMAIL
      ) {
        setIsAdmin(true);
      } else {
        setIsAdmin(false);
        setAllPermits([]);
        setQuotaError(null);
        hasFetchedAdminDataRef.current = false;
        hasCompletedInitialFetchRef.current = false;
        hasAutoSyncedBatchRef.current = false;
      }
    });

    return () => unsubscribe();
  }, []);

  const refreshAllPermits = useCallback(async () => {
    if (!isAdmin || !user) return;
    setLoadingPermitsList(true);
    try {
      const snap = await getDocs(query(collection(db, 'permits'), limit(200)));
      const items: PermitListItem[] = [];
      snap.forEach((docSnap) => {
        const raw = docSnap.data() as Record<string, unknown>;
        const ts = raw.updatedAt as { toMillis?: () => number } | undefined;
        const updatedAtMs = typeof ts?.toMillis === 'function' ? ts.toMillis() : 0;
        const normalizedData = mapDocToPermitData(raw);
        items.push({
          id: docSnap.id,
          data: normalizedData,
          updatedAtMs,
        });
      });

      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      setAllPermits(items);
      if (items.length > 0) {
        setPermit(items[0].data);
      }
      hasCompletedInitialFetchRef.current = true;
      setQuotaError(null);
    } catch (error) {
      if (isQuotaExceededError(error)) {
        setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, 'permits');
    } finally {
      setLoadingPermitsList(false);
    }
  }, [isAdmin, user]);

  useEffect(() => {
    if (isAdmin && !hasFetchedAdminDataRef.current) {
      hasFetchedAdminDataRef.current = true;
      void refreshAllPermits().catch((err) => {
        if (isQuotaExceededError(err)) {
          setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
        }
      });
    }
  }, [isAdmin, refreshAllPermits]);

  const addServiceProvider = useCallback(
    async (): Promise<ServiceProviderItem> => {
      return WATERMASTER_ONLY_PROVIDERS[0];
    },
    [],
  );

  const deleteServiceProvider = useCallback(async (): Promise<void> => {
    return;
  }, []);

  const fetchPermitBySlug = useCallback(
    async (slug: string): Promise<PermitData | null> => {
      const cleanSlug = slug.trim();
      if (!/^[a-zA-Z0-9_-]+$/.test(cleanSlug) || cleanSlug.length > 128) {
        return null;
      }
      const inList = allPermits.find((item) => item.id === cleanSlug);
      if (inList) {
        permitCacheRef.current.set(cleanSlug, inList.data);
        return inList.data;
      }
      const cached = permitCacheRef.current.get(cleanSlug);
      if (cached) {
        return cached;
      }
      const permitPath = `permits/${cleanSlug}`;
      try {
        const snap = await getDoc(doc(db, 'permits', cleanSlug));
        if (!snap.exists()) {
          return null;
        }
        const mapped = mapDocToPermitData(snap.data() as Record<string, unknown>);
        permitCacheRef.current.set(cleanSlug, mapped);
        return mapped;
      } catch (error) {
        if (isQuotaExceededError(error)) {
          setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
        }
        handleFirestoreError(error, OperationType.GET, permitPath);
      }
    },
    [allPermits],
  );

  const createPermitWithPermitNumber = useCallback(
    async (nextData: PermitData): Promise<string> => {
      if (!user || user.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new Error('الدخول والتعديل مصرح به فقط لحساب mfb.15.f@gmail.com.');
      }
      if (quotaError) {
        throw new Error(quotaError);
      }
      const slug = nextData.permitNumber.trim();
      if (!isValidPermitSlug(slug)) {
        throw new Error(
          'رقم التصريح إجباري ويجب أن يتكون من أحرف إنجليزية وأرقام أو (- / _) بدون مسافات.',
        );
      }

      const duplicateInList = allPermits.some(
        (item) =>
          item.id.toLowerCase() === slug.toLowerCase() ||
          item.data.permitNumber.trim().toLowerCase() === slug.toLowerCase(),
      );
      if (duplicateInList) {
        throw new Error(
          `تنبيه: رقم التصريح "${slug}" مسجل مسبقاً! يرجى إدخال رقم تصريح جديد غير مكرر.`,
        );
      }

      const cleanWorkerId = nextData.workerIdNumber.trim();
      if (!cleanWorkerId) {
        throw new Error('يرجى إدخال رقم الهوية / الإقامة.');
      }

      const duplicateWorkerInList = allPermits.find(
        (item) => item.data.workerIdNumber.trim().toLowerCase() === cleanWorkerId.toLowerCase(),
      );
      if (duplicateWorkerInList) {
        throw new Error(
          `تنبيه: رقم الإقامة / الهوية "${cleanWorkerId}" مسجل مسبقاً في العقد "${duplicateWorkerInList.data.permitNumber}" باسم "${duplicateWorkerInList.data.workerName}"! لا يمكن إكمال الإضافة برقم إقامة مكرر.`,
        );
      }

      const cleanBeneficiaryName =
        nextData.firstEstablishmentName.trim() || DEFAULT_BENEFICIARY_NAME;
      const cleanBeneficiaryNumber =
        nextData.firstEstablishmentNumber.trim() || DEFAULT_BENEFICIARY_NUMBER;
      const cleanProviderName = nextData.secondEstablishmentName.trim();
      if (cleanProviderName && areEstablishmentNamesEqual(cleanProviderName, cleanBeneficiaryName)) {
        throw new Error(
          `تنبيه: لا يمكن تكرار اسم مقدم الخدمة في المنشأة المستفيدة من الخدمة (${cleanBeneficiaryName})! يرجى تغيير اسم أحد الطرفين.`,
        );
      }

      setSaving(true);
      const permitPath = `permits/${slug}`;
      try {
        if (allPermits.length === 0) {
          const existingSnap = await withWriteTimeout(getDoc(doc(db, 'permits', slug)));
          if (existingSnap.exists()) {
            throw new Error(
              `تنبيه: رقم التصريح "${slug}" مسجل مسبقاً! يرجى إدخال رقم تصريح جديد غير مكرر.`,
            );
          }

          const workerIdSnap = await withWriteTimeout(
            getDocs(
              query(collection(db, 'permits'), where('workerIdNumber', '==', cleanWorkerId), limit(1)),
            ),
          );
          if (!workerIdSnap.empty) {
            throw new Error(
              `تنبيه: رقم الإقامة / الهوية "${cleanWorkerId}" مسجل مسبقاً في عقد آخر! لا يمكن إكمال الإضافة برقم إقامة مكرر.`,
            );
          }
        }

        const sanitized = sanitizePermitPayload({
          ...nextData,
          permitNumber: slug,
          firstEstablishmentName: cleanBeneficiaryName,
          firstEstablishmentNumber: cleanBeneficiaryNumber,
        });
        await withWriteTimeout(
          setDoc(doc(db, 'permits', slug), {
            ...sanitized,
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          }),
        );

        const newItem: PermitListItem = {
          id: slug,
          data: sanitized,
          updatedAtMs: Date.now(),
        };
        setAllPermits((prev) => [newItem, ...prev.filter((item) => item.id !== slug)]);
        permitCacheRef.current.set(slug, sanitized);
        setPermit(sanitized);
        setQuotaError(null);
        return slug;
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message.includes('تنبيه:') || error.message === WRITE_TIMEOUT_MESSAGE)
        ) {
          if (error.message === WRITE_TIMEOUT_MESSAGE) {
            setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
          }
          throw error;
        }
        if (isQuotaExceededError(error)) {
          setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
        }
        handleFirestoreError(error, OperationType.CREATE, permitPath);
      } finally {
        setSaving(false);
      }
    },
    [user, allPermits, quotaError],
  );

  const updatePermitById = useCallback(
    async (permitId: string, nextData: PermitData): Promise<string> => {
      if (!user || user.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new Error('الدخول والتعديل مصرح به فقط لحساب mfb.15.f@gmail.com.');
      }
      if (quotaError) {
        throw new Error(quotaError);
      }
      const nextSlug = nextData.permitNumber.trim();
      if (!isValidPermitSlug(nextSlug)) {
        throw new Error(
          'رقم التصريح إجباري ويجب أن يتكون من أحرف إنجليزية وأرقام أو (- / _) بدون مسافات.',
        );
      }

      if (nextSlug !== permitId) {
        const duplicateInList = allPermits.some(
          (item) =>
            item.id !== permitId &&
            (item.id.toLowerCase() === nextSlug.toLowerCase() ||
              item.data.permitNumber.trim().toLowerCase() === nextSlug.toLowerCase()),
        );
        if (duplicateInList) {
          throw new Error(`تنبيه: يوجد تصريح آخر مسجل مسبقاً برقم "${nextSlug}".`);
        }
      }

      const cleanWorkerId = nextData.workerIdNumber.trim();
      if (!cleanWorkerId) {
        throw new Error('يرجى إدخال رقم الهوية / الإقامة.');
      }

      const duplicateWorkerInList = allPermits.find(
        (item) =>
          item.id !== permitId &&
          item.data.workerIdNumber.trim().toLowerCase() === cleanWorkerId.toLowerCase(),
      );
      if (duplicateWorkerInList) {
        throw new Error(
          `تنبيه: رقم الإقامة / الهوية "${cleanWorkerId}" مسجل مسبقاً في العقد "${duplicateWorkerInList.data.permitNumber}" باسم "${duplicateWorkerInList.data.workerName}"! لا يمكن إكمال الحفظ برقم إقامة مكرر.`,
        );
      }

      const cleanBeneficiaryName =
        nextData.firstEstablishmentName.trim() || DEFAULT_BENEFICIARY_NAME;
      const cleanBeneficiaryNumber =
        nextData.firstEstablishmentNumber.trim() || DEFAULT_BENEFICIARY_NUMBER;
      const cleanProviderName = nextData.secondEstablishmentName.trim();
      if (cleanProviderName && areEstablishmentNamesEqual(cleanProviderName, cleanBeneficiaryName)) {
        throw new Error(
          `تنبيه: لا يمكن تكرار اسم مقدم الخدمة في المنشأة المستفيدة من الخدمة (${cleanBeneficiaryName})! يرجى تغيير اسم أحد الطرفين.`,
        );
      }

      setSaving(true);
      const targetPath = `permits/${nextSlug}`;
      try {
        if (allPermits.length === 0) {
          const workerIdSnap = await withWriteTimeout(
            getDocs(
              query(collection(db, 'permits'), where('workerIdNumber', '==', cleanWorkerId), limit(2)),
            ),
          );
          const conflictingDoc = workerIdSnap.docs.find((d) => d.id !== permitId);
          if (conflictingDoc) {
            throw new Error(
              `تنبيه: رقم الإقامة / الهوية "${cleanWorkerId}" مسجل مسبقاً في عقد آخر! لا يمكن إكمال الحفظ برقم إقامة مكرر.`,
            );
          }
        }

        const sanitized = sanitizePermitPayload({
          ...nextData,
          permitNumber: nextSlug,
          firstEstablishmentName: cleanBeneficiaryName,
          firstEstablishmentNumber: cleanBeneficiaryNumber,
        });

        if (nextSlug !== permitId) {
          if (allPermits.length === 0) {
            const existingSnap = await withWriteTimeout(getDoc(doc(db, 'permits', nextSlug)));
            if (existingSnap.exists()) {
              throw new Error(`تنبيه: يوجد تصريح آخر مسجل مسبقاً برقم "${nextSlug}".`);
            }
          }
          await withWriteTimeout(
            setDoc(doc(db, 'permits', nextSlug), {
              ...sanitized,
              updatedAt: serverTimestamp(),
              updatedBy: user.uid,
            }),
          );
          await withWriteTimeout(deleteDoc(doc(db, 'permits', permitId)));
        } else {
          await withWriteTimeout(
            setDoc(doc(db, 'permits', permitId), {
              ...sanitized,
              updatedAt: serverTimestamp(),
              updatedBy: user.uid,
            }),
          );
        }

        const updatedItem: PermitListItem = {
          id: nextSlug,
          data: sanitized,
          updatedAtMs: Date.now(),
        };
        setAllPermits((prev) => [
          updatedItem,
          ...prev.filter((item) => item.id !== permitId && item.id !== nextSlug),
        ]);
        permitCacheRef.current.delete(permitId);
        permitCacheRef.current.set(nextSlug, sanitized);
        setPermit(sanitized);
        setQuotaError(null);
        return nextSlug;
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message.includes('تنبيه:') || error.message === WRITE_TIMEOUT_MESSAGE)
        ) {
          if (error.message === WRITE_TIMEOUT_MESSAGE) {
            setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
          }
          throw error;
        }
        if (isQuotaExceededError(error)) {
          setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
        }
        handleFirestoreError(error, OperationType.WRITE, targetPath);
      } finally {
        setSaving(false);
      }
    },
    [user, allPermits, quotaError],
  );

  const deletePermitById = useCallback(
    async (permitId: string): Promise<void> => {
      if (!user || user.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new Error('الدخول والتعديل مصرح به فقط لحساب mfb.15.f@gmail.com.');
      }
      if (quotaError) {
        throw new Error(quotaError);
      }
      setSaving(true);
      const permitPath = `permits/${permitId}`;
      try {
        await withWriteTimeout(deleteDoc(doc(db, 'permits', permitId)));
        setAllPermits((prev) => prev.filter((item) => item.id !== permitId));
        permitCacheRef.current.delete(permitId);
        setQuotaError(null);
      } catch (error) {
        if (error instanceof Error && error.message === WRITE_TIMEOUT_MESSAGE) {
          setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
          throw error;
        }
        if (isQuotaExceededError(error)) {
          setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
        }
        handleFirestoreError(error, OperationType.DELETE, permitPath);
      } finally {
        setSaving(false);
      }
    },
    [user, quotaError],
  );

  const syncImportedBatch = useCallback(
    async (
      contracts: PermitData[] = IMPORTED_CONTRACTS_BATCH,
    ): Promise<{ savedCount: number; alreadySyncedCount: number }> => {
      if (!user || user.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
        throw new Error('الدخول والتعديل مصرح به فقط لحساب mfb.15.f@gmail.com.');
      }
      if (quotaError) {
        throw new Error(quotaError);
      }

      const existingMap = new Map<string, PermitData>();
      for (const item of allPermits) {
        existingMap.set(item.id, item.data);
      }

      const toWrite: PermitData[] = [];
      for (const contract of contracts) {
        const slug = contract.permitNumber.trim();
        if (!isValidPermitSlug(slug)) continue;
        const sanitized = sanitizePermitPayload({
          ...contract,
          permitNumber: slug,
          firstEstablishmentName: DEFAULT_BENEFICIARY_NAME,
          firstEstablishmentNumber: DEFAULT_BENEFICIARY_NUMBER,
        });
        if (!isPermitMatchingImportedBatch(existingMap.get(slug), sanitized)) {
          toWrite.push(sanitized);
        }
      }

      if (toWrite.length === 0) {
        try {
          window.localStorage.setItem(IMPORTED_BATCH_SYNC_STORAGE_KEY, '1');
        } catch {
          // Ignore storage access errors
        }
        return { savedCount: 0, alreadySyncedCount: contracts.length };
      }

      setSaving(true);
      try {
        const batch = writeBatch(db);
        for (const item of toWrite) {
          batch.set(doc(db, 'permits', item.permitNumber), {
            ...item,
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          });
        }
        await withWriteTimeout(batch.commit());

        const nowMs = Date.now();
        const writtenIds = new Set(toWrite.map((item) => item.permitNumber));
        const newItems: PermitListItem[] = toWrite.map((item, idx) => ({
          id: item.permitNumber,
          data: item,
          updatedAtMs: nowMs + (toWrite.length - idx),
        }));

        for (const item of toWrite) {
          permitCacheRef.current.set(item.permitNumber, item);
        }
        setAllPermits((prev) => [
          ...newItems,
          ...prev.filter((existing) => !writtenIds.has(existing.id)),
        ]);
        setQuotaError(null);
        try {
          window.localStorage.setItem(IMPORTED_BATCH_SYNC_STORAGE_KEY, '1');
        } catch {
          // Ignore storage access errors
        }
        return {
          savedCount: toWrite.length,
          alreadySyncedCount: contracts.length - toWrite.length,
        };
      } catch (error) {
        if (error instanceof Error && error.message === WRITE_TIMEOUT_MESSAGE) {
          setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
          throw error;
        }
        if (isQuotaExceededError(error)) {
          setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
        }
        handleFirestoreError(error, OperationType.WRITE, 'permits/batch');
      } finally {
        setSaving(false);
      }
    },
    [allPermits, quotaError, user],
  );

  useEffect(() => {
    if (
      !isAdmin ||
      !user ||
      loadingPermitsList ||
      !hasCompletedInitialFetchRef.current ||
      hasAutoSyncedBatchRef.current ||
      quotaError
    ) {
      return;
    }

    let alreadyMarkedSynced = false;
    try {
      alreadyMarkedSynced =
        window.localStorage.getItem(IMPORTED_BATCH_SYNC_STORAGE_KEY) === '1';
    } catch {
      alreadyMarkedSynced = false;
    }
    if (alreadyMarkedSynced) {
      hasAutoSyncedBatchRef.current = true;
      return;
    }

    hasAutoSyncedBatchRef.current = true;
    void syncImportedBatch(IMPORTED_CONTRACTS_BATCH).catch((err) => {
      if (isQuotaExceededError(err)) {
        setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
      }
    });
  }, [isAdmin, user, loadingPermitsList, quotaError, syncImportedBatch]);

  const applyWatermasterToAllPermits = useCallback(async (): Promise<{
    updatedCount: number;
    alreadyWatermasterCount: number;
  }> => {
    if (!user || user.email !== BOOTSTRAPPED_ADMIN_EMAIL) {
      throw new Error('الدخول والتعديل مصرح به فقط لحساب mfb.15.f@gmail.com.');
    }
    if (quotaError) {
      throw new Error(quotaError);
    }

    const toUpdate = allPermits.filter(
      (item) =>
        item.data.firstEstablishmentName.trim() !== DEFAULT_BENEFICIARY_NAME ||
        item.data.firstEstablishmentNumber.trim() !== DEFAULT_BENEFICIARY_NUMBER,
    );

    if (toUpdate.length === 0) {
      return { updatedCount: 0, alreadyWatermasterCount: allPermits.length };
    }

    setSaving(true);
    try {
      const batch = writeBatch(db);
      const updatedMap = new Map<string, PermitData>();
      for (const item of toUpdate) {
        const nextPermit = sanitizePermitPayload({
          ...item.data,
          firstEstablishmentName: DEFAULT_BENEFICIARY_NAME,
          firstEstablishmentNumber: DEFAULT_BENEFICIARY_NUMBER,
        });
        updatedMap.set(item.id, nextPermit);
        batch.set(doc(db, 'permits', item.id), {
          ...nextPermit,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
      }
      await withWriteTimeout(batch.commit());

      updatedMap.forEach((nextPermit, id) => {
        permitCacheRef.current.set(id, nextPermit);
      });
      setAllPermits((prev) =>
        prev.map((item) => {
          const nextPermit = updatedMap.get(item.id);
          return nextPermit ? { ...item, data: nextPermit } : item;
        }),
      );
      setQuotaError(null);
      return {
        updatedCount: toUpdate.length,
        alreadyWatermasterCount: allPermits.length - toUpdate.length,
      };
    } catch (error) {
      if (error instanceof Error && error.message === WRITE_TIMEOUT_MESSAGE) {
        setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
        throw error;
      }
      if (isQuotaExceededError(error)) {
        setQuotaError(QUOTA_EXCEEDED_USER_MESSAGE);
      }
      handleFirestoreError(error, OperationType.WRITE, 'permits/watermaster-batch');
    } finally {
      setSaving(false);
    }
  }, [allPermits, quotaError, user]);

  const retryQuotaConnection = useCallback(async () => {
    setQuotaError(null);
    await refreshAllPermits();
  }, [refreshAllPermits]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      let msg = error instanceof Error ? error.message : 'تعذّر تسجيل الدخول بحساب Google.';
      if (code === 'auth/unauthorized-domain') {
        msg = `هذا النطاق (${window.location.hostname}) غير مضاف ضمن النطاقات المصرح بها في Firebase Authentication.`;
      }
      setAuthError(msg);
      throw error;
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const submitSupportInquiry = useCallback(
    async (serviceTopic: string, message: string): Promise<boolean> => {
      const cleanMessage = message.trim().slice(0, 1000);
      const cleanTopic = serviceTopic.trim().slice(0, 120) || 'استفسار عام';
      if (!cleanMessage || !user || !user.emailVerified) {
        return false;
      }

      const path = 'supportInquiries';
      try {
        await addDoc(collection(db, 'supportInquiries'), {
          userId: user.uid,
          serviceTopic: cleanTopic,
          message: cleanMessage,
          createdAt: serverTimestamp(),
        });
        return true;
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
    },
    [user],
  );

  return (
    <FirebasePermitContext.Provider
      value={{
        permit,
        allPermits,
        serviceProviders,
        loadingPermitsList,
        loadingProviders,
        user,
        authReady,
        isAdmin,
        saving,
        authError,
        quotaError,
        fetchPermitBySlug,
        refreshAllPermits,
        retryQuotaConnection,
        addServiceProvider,
        deleteServiceProvider,
        createPermitWithPermitNumber,
        updatePermitById,
        deletePermitById,
        syncImportedBatch,
        applyWatermasterToAllPermits,
        signInWithGoogle,
        signOutUser,
        submitSupportInquiry,
      }}
    >
      {children}
    </FirebasePermitContext.Provider>
  );
};

export function useFirebasePermit(): FirebasePermitContextValue {
  const ctx = useContext(FirebasePermitContext);
  if (!ctx) {
    throw new Error('useFirebasePermit must be used inside FirebasePermitProvider');
  }
  return ctx;
}
