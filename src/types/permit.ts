export interface PermitData {
  permitNumber: string;
  permitType: string;
  startDate: string;
  endDate: string;
  verificationStatus: string;
  workerName: string;
  workerIdNumber: string;
  nationality: string;
  occupation: string;
  gender: string;
  birthDate: string;
  firstEstablishmentName: string;
  firstEstablishmentNumber: string;
  secondEstablishmentName: string;
  secondEstablishmentNumber: string;
  customLogoDataUrl: string;
  platformTitle: string;
  platformSubtitle: string;
}

export const PERMIT_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const PERMIT_SLUG_PATTERN = /^[a-zA-Z0-9_-]+$/;

export function isValidPermitSlug(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    trimmed.length >= 1 &&
    trimmed.length <= 80 &&
    PERMIT_SLUG_PATTERN.test(trimmed) &&
    trimmed.toLowerCase() !== 'admin'
  );
}

export const PERMIT_FIELD_LIMITS = {
  permitNumber: 80,
  permitType: 80,
  startDate: 10,
  endDate: 10,
  verificationStatus: 120,
  workerName: 120,
  workerIdNumber: 40,
  nationality: 60,
  occupation: 100,
  gender: 30,
  birthDate: 10,
  firstEstablishmentName: 150,
  firstEstablishmentNumber: 60,
  secondEstablishmentName: 150,
  secondEstablishmentNumber: 60,
  customLogoDataUrl: 180000,
  platformTitle: 120,
  platformSubtitle: 180,
} as const;

export const PAGE_FIELD_LIMITS = {
  title: 150,
  subtitle: 250,
  content: 8000,
} as const;

export interface SavedEstablishmentOption {
  id: string;
  name: string;
  establishmentNumber: string;
  isDefault?: boolean;
}

export const DEFAULT_BENEFICIARY_NAME = 'شركة واترماستر المحدودة';
export const DEFAULT_BENEFICIARY_NUMBER = '1-2902058';

export const SAVED_BENEFICIARY_ESTABLISHMENTS: SavedEstablishmentOption[] = [
  {
    id: 'watermaster',
    name: DEFAULT_BENEFICIARY_NAME,
    establishmentNumber: DEFAULT_BENEFICIARY_NUMBER,
    isDefault: true,
  },
  {
    id: 'kindico',
    name: 'مؤسسة كينديكو',
    establishmentNumber: '26-1681282',
  },
];

export function normalizeEstablishmentName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isWatermasterEstablishmentName(value: string): boolean {
  const normalized = normalizeEstablishmentName(value);
  return (
    normalized === normalizeEstablishmentName(DEFAULT_BENEFICIARY_NAME) ||
    normalized === 'واترماستر' ||
    normalized === 'واتر ماستر'
  );
}

export function areEstablishmentNamesEqual(first: string, second: string): boolean {
  const normFirst = normalizeEstablishmentName(first);
  const normSecond = normalizeEstablishmentName(second);
  if (!normFirst || !normSecond) return false;
  if (normFirst === normSecond) return true;
  return isWatermasterEstablishmentName(first) && isWatermasterEstablishmentName(second);
}

export function sanitizePermitPayload(raw: PermitData): PermitData {
  const trimClamp = (value: string, max: number, fallback: string): string => {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    return trimmed.slice(0, max);
  };

  const validDateOrFallback = (value: string, fallback: string): string => {
    const trimmed = value.trim();
    return PERMIT_DATE_PATTERN.test(trimmed) ? trimmed : fallback;
  };

  const firstEstablishmentName = trimClamp(
    raw.firstEstablishmentName,
    PERMIT_FIELD_LIMITS.firstEstablishmentName,
    DEFAULT_BENEFICIARY_NAME,
  );
  const firstEstablishmentNumber = trimClamp(
    raw.firstEstablishmentNumber,
    PERMIT_FIELD_LIMITS.firstEstablishmentNumber,
    DEFAULT_BENEFICIARY_NUMBER,
  );

  const secondEstablishmentName = trimClamp(
    raw.secondEstablishmentName,
    PERMIT_FIELD_LIMITS.secondEstablishmentName,
    'مؤسسة نماذج التميز للمقاولات',
  );
  const secondEstablishmentNumber = trimClamp(
    raw.secondEstablishmentNumber,
    PERMIT_FIELD_LIMITS.secondEstablishmentNumber,
    '1-1496479',
  );

  return {
    permitNumber: trimClamp(raw.permitNumber, PERMIT_FIELD_LIMITS.permitNumber, 'غير مقدم'),
    permitType: trimClamp(raw.permitType, PERMIT_FIELD_LIMITS.permitType, 'عقد أجير'),
    startDate: validDateOrFallback(raw.startDate, '2026-09-11'),
    endDate: validDateOrFallback(raw.endDate, '2027-05-16'),
    verificationStatus: trimClamp(
      raw.verificationStatus,
      PERMIT_FIELD_LIMITS.verificationStatus,
      'ساري / فعال',
    ),
    workerName: trimClamp(raw.workerName, PERMIT_FIELD_LIMITS.workerName, 'فادي بلبل'),
    workerIdNumber: trimClamp(raw.workerIdNumber, PERMIT_FIELD_LIMITS.workerIdNumber, '2174090627'),
    nationality: trimClamp(raw.nationality, PERMIT_FIELD_LIMITS.nationality, 'سوريا'),
    occupation: trimClamp(raw.occupation, PERMIT_FIELD_LIMITS.occupation, 'مندوب مبيعات'),
    gender: trimClamp(raw.gender, PERMIT_FIELD_LIMITS.gender, 'ذكر'),
    birthDate: validDateOrFallback(raw.birthDate, '1992-05-15'),
    firstEstablishmentName,
    firstEstablishmentNumber,
    secondEstablishmentName,
    secondEstablishmentNumber,
    customLogoDataUrl:
      raw.customLogoDataUrl && raw.customLogoDataUrl.length <= PERMIT_FIELD_LIMITS.customLogoDataUrl
        ? raw.customLogoDataUrl
        : '',
    platformTitle: trimClamp(
      raw.platformTitle,
      PERMIT_FIELD_LIMITS.platformTitle,
      'التحقق من تصريح أجير',
    ),
    platformSubtitle: trimClamp(
      raw.platformSubtitle,
      PERMIT_FIELD_LIMITS.platformSubtitle,
      'تم التحقق من التصريح بنجاح.',
    ),
  };
}
