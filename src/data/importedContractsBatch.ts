import {
  DEFAULT_BENEFICIARY_NAME,
  DEFAULT_BENEFICIARY_NUMBER,
  PermitData,
} from '../types/permit';

export const IMPORTED_BATCH_SYNC_STORAGE_KEY = 'ajeer_imported_batch_2026_12_11_v1';
export const IMPORTED_BATCH_END_DATE = '2027-05-16';

const BASE_IMPORTED_METADATA = {
  permitType: 'عقد أجير',
  endDate: IMPORTED_BATCH_END_DATE,
  verificationStatus: 'ساري / فعال',
  gender: 'ذكر',
  firstEstablishmentName: DEFAULT_BENEFICIARY_NAME,
  firstEstablishmentNumber: DEFAULT_BENEFICIARY_NUMBER,
  customLogoDataUrl: '',
  platformTitle: 'التحقق من تصريح أجير',
  platformSubtitle: 'تم التحقق من التصريح بنجاح.',
} as const;

export const IMPORTED_CONTRACTS_BATCH: PermitData[] = [
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW7583146',
    workerName: 'ALI ABBAS ASHRAF ALI',
    workerIdNumber: '2642318519',
    occupation: 'عامل تحميل وتنزيل',
    nationality: 'باكستان',
    birthDate: '2004-12-18',
    startDate: '2026-11-17',
    secondEstablishmentName: 'شركة فرج مسفر الفهادي',
    secondEstablishmentNumber: '1-0847062',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW6418279',
    workerName: 'AMIN ULLAH BAKHT ZADA',
    workerIdNumber: '2552333367',
    occupation: 'مبلط',
    nationality: 'باكستان',
    birthDate: '1998-04-04',
    startDate: '2026-11-17',
    secondEstablishmentName: 'مؤسسة يعقوب محمد عسيري',
    secondEstablishmentNumber: '1-1684029',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW8274163',
    workerName: 'FARMAN ULLAH SULTAN YOUSAF',
    workerIdNumber: '2491369506',
    occupation: 'عامل بناء',
    nationality: 'باكستان',
    birthDate: '1995-01-01',
    startDate: '2026-11-17',
    secondEstablishmentName: 'فاطمه بنت علي يحي ابوالغيث',
    secondEstablishmentNumber: '1-1638295',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW3951827',
    workerName: 'IMRAN ULLAH SULTAN YOUSAF',
    workerIdNumber: '2640057788',
    occupation: 'عامل مرفأ',
    nationality: 'باكستان',
    birthDate: '2002-02-28',
    startDate: '2026-11-17',
    secondEstablishmentName: 'مؤسسة الجازي جربوع الشيباني',
    secondEstablishmentNumber: '1-1905724',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW5827394',
    workerName: 'MUHAMMAD ASIF MUHAMMAD JAFFAR',
    workerIdNumber: '2629842937',
    occupation: 'عامل تحميل وتنزيل',
    nationality: 'باكستان',
    birthDate: '1982-10-09',
    startDate: '2026-11-17',
    secondEstablishmentName: 'شركة نوره هلال العتيبي',
    secondEstablishmentNumber: '1-1546893',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW4369821',
    workerName: 'NAEEM ABBAS ANWAR HUSSAIN',
    workerIdNumber: '2642318394',
    occupation: 'عامل تحميل وتنزيل',
    nationality: 'باكستان',
    birthDate: '2001-07-12',
    startDate: '2026-11-17',
    secondEstablishmentName: 'شركة فرج مسفر الفهادي',
    secondEstablishmentNumber: '1-0847062',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW6419508',
    workerName: 'NISARULLAH HABIB MUHAMMAD',
    workerIdNumber: '2615958820',
    occupation: 'عامل تحميل وتنزيل',
    nationality: 'باكستان',
    birthDate: '2000-04-21',
    startDate: '2026-11-17',
    secondEstablishmentName: 'شركة سلطان هلال العتيبي',
    secondEstablishmentNumber: '1-1286943',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW2937564',
    workerName: 'QUTAB KHAN JAFFAR HUSSAIN',
    workerIdNumber: '2627958107',
    occupation: 'سائق شاحنة بمقطورة',
    nationality: 'باكستان',
    birthDate: '1997-01-01',
    startDate: '2026-11-17',
    secondEstablishmentName: 'شركة موسى بن علي بن موسى الشهري',
    secondEstablishmentNumber: '1-1572936',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW9736254',
    workerName: 'SHAIMAN JAN BAKHTIAR GUL',
    workerIdNumber: '2591557265',
    occupation: 'نجار',
    nationality: 'باكستان',
    birthDate: '1989-05-11',
    startDate: '2026-11-17',
    secondEstablishmentName: 'فرح صديق سعيد الحسني',
    secondEstablishmentNumber: '1-0397250',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW9146285',
    workerName: 'SHEHZAD ALI MUHAMMAD ALI',
    workerIdNumber: '2533438723',
    occupation: 'عامل انشاءات',
    nationality: 'باكستان',
    birthDate: '1991-04-12',
    startDate: '2026-11-17',
    secondEstablishmentName: 'نقليات نوير الحربي',
    secondEstablishmentNumber: '1-1826394',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW8254931',
    workerName: 'TAJ MUHAMMAD SARFARAZ KHAN',
    workerIdNumber: '2635253632',
    occupation: 'عامل تحميل وتنزيل',
    nationality: 'باكستان',
    birthDate: '2003-01-01',
    startDate: '2026-11-17',
    secondEstablishmentName: 'فاطمة بنت عايش العتيبي للمقاولات',
    secondEstablishmentNumber: '1-1937258',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW3671508',
    workerName: 'WASEEM ABBAS GHULAM RASOOL',
    workerIdNumber: '2579921194',
    occupation: 'مشرف صحة وسلامة مهنية',
    nationality: 'باكستان',
    birthDate: '1999-01-01',
    startDate: '2026-11-17',
    secondEstablishmentName: 'مبارك مسعود فلاح زبيد للمقاولات',
    secondEstablishmentNumber: '1-1758206',
  },
  {
    ...BASE_IMPORTED_METADATA,
    permitNumber: 'TW2587341',
    workerName: 'YASEEN KHAN ZARIF KHAN',
    workerIdNumber: '2628963981',
    occupation: 'عامل تحميل وتنزيل',
    nationality: 'باكستان',
    birthDate: '2004-08-01',
    startDate: '2026-11-17',
    secondEstablishmentName: 'شركة منيره مشعان العتيبي',
    secondEstablishmentNumber: '1-1742086',
  },
];

export const IMPORTED_BATCH_PERMIT_IDS: ReadonlySet<string> = new Set(
  IMPORTED_CONTRACTS_BATCH.map((item) => item.permitNumber),
);

export function isPermitMatchingImportedBatch(
  existing: PermitData | undefined,
  target: PermitData,
): boolean {
  if (!existing) return false;
  return (
    existing.permitNumber === target.permitNumber &&
    existing.permitType === target.permitType &&
    existing.startDate === target.startDate &&
    existing.endDate === target.endDate &&
    existing.verificationStatus === target.verificationStatus &&
    existing.workerName === target.workerName &&
    existing.workerIdNumber === target.workerIdNumber &&
    existing.nationality === target.nationality &&
    existing.occupation === target.occupation &&
    existing.gender === target.gender &&
    existing.birthDate === target.birthDate &&
    existing.firstEstablishmentName === target.firstEstablishmentName &&
    existing.firstEstablishmentNumber === target.firstEstablishmentNumber &&
    existing.secondEstablishmentName === target.secondEstablishmentName &&
    existing.secondEstablishmentNumber === target.secondEstablishmentNumber
  );
}
