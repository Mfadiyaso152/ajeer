import React from 'react';
import {
  DEFAULT_BENEFICIARY_NAME,
  DEFAULT_BENEFICIARY_NUMBER,
  PermitData,
} from '../types/permit';
import { MockOrganizationLogo, MockPlatformLogo } from './MockLogos';

interface PermitDocumentViewProps {
  permit: PermitData;
  loading: boolean;
}

interface DataRowProps {
  label: string;
  value: string;
  bold?: boolean;
  ltrValue?: boolean;
}

const DataRow: React.FC<DataRowProps> = ({
  label,
  value,
  bold = false,
  ltrValue = false,
}) => {
  return (
    <div className="border-t border-[#e5e7eb]">
      <div className="bg-[#fafafa] px-3.5 pt-2 pb-0.5 text-right text-[12px] text-[#8c929c] font-normal">
        {label}
      </div>
      <div className="bg-white px-3.5 pt-0.5 pb-2.5 flex items-center justify-start">
        <span
          dir={ltrValue ? 'ltr' : 'auto'}
          className={`text-[13.5px] text-[#111827] break-words text-right ${
            bold ? 'font-bold' : 'font-semibold'
          } ${ltrValue ? 'tabular-nums' : ''}`}
        >
          {value}
        </span>
      </div>
    </div>
  );
};

interface SectionCardProps {
  title: string;
  children: React.ReactNode;
}

const SectionCard: React.FC<SectionCardProps> = ({ title, children }) => {
  return (
    <section className="print-card border border-[#dcdcdc] bg-white overflow-hidden">
      <div className="bg-[#f2f3f5] px-3.5 py-2.5 text-right">
        <h2 className="text-[15.5px] font-bold text-[#111827]">{title}</h2>
      </div>
      <div>{children}</div>
    </section>
  );
};

export const PermitDocumentView: React.FC<PermitDocumentViewProps> = ({ permit, loading }) => {
  if (loading) {
    return (
      <div
        className="border border-[#dcdcdc] bg-white p-3 space-y-3 animate-pulse"
        aria-busy="true"
        aria-label="جاري تحميل بيانات التصريح"
      >
        <div className="h-28 bg-gray-100" />
        <div className="h-14 bg-gray-100" />
        <div className="h-56 bg-gray-100" />
        <div className="h-72 bg-gray-100" />
      </div>
    );
  }

  return (
    <div className="border border-[#dcdcdc] bg-white">
      {/* Header Logos + Title + Status + Subtitle */}
      <header className="bg-white">
        <div className="py-5 px-4 flex items-center justify-around gap-4 border-b border-[#e5e7eb]">
          {permit.customLogoDataUrl ? (
            <img
              src={permit.customLogoDataUrl}
              alt="الشعار المخصص"
              referrerPolicy="no-referrer"
              className="max-h-20 w-auto max-w-full object-contain mx-auto"
            />
          ) : (
            <>
              <div className="flex-1 flex items-center justify-center">
                <MockPlatformLogo size="md" />
              </div>
              <div className="flex-1 flex items-center justify-center">
                <MockOrganizationLogo size="md" />
              </div>
            </>
          )}
        </div>

        <div className="py-3 px-4 text-center border-b border-[#e5e7eb]">
          <h1 className="text-[19px] font-bold text-[#111827] leading-snug">
            {permit.platformTitle === 'التحقق من تصريح'
              ? 'التحقق من تصريح أجير'
              : permit.platformTitle}
          </h1>
        </div>

        <div className="py-2.5 px-4 text-center border-b border-[#e5e7eb] bg-white">
          <p className="text-[15.5px] font-medium text-[#1e7a43]">
            {permit.verificationStatus}
          </p>
        </div>

        <div className="py-3 px-4 text-center bg-white">
          <p className="text-[13px] text-[#7c828d] leading-relaxed">
            {permit.platformSubtitle}
          </p>
        </div>
      </header>

      {/* Main Sequential Cards */}
      <div className="px-2.5 pb-3 space-y-3 bg-white">
        {/* Card 1: Permit Details */}
        <SectionCard title="بيانات التصريح">
          <DataRow label="رقم التصريح" value={permit.permitNumber} />
          <DataRow label="نوع التصريح" value={permit.permitType} />
          <DataRow label="تاريخ بداية التصريح" value={permit.startDate} ltrValue />
          <DataRow label="تاريخ نهاية التصريح" value={permit.endDate} ltrValue />
        </SectionCard>

        {/* Card 2: Worker Details */}
        <SectionCard title="بيانات العامل">
          <DataRow label="اسم العامل" value={permit.workerName} bold />
          <DataRow
            label="رقم الهوية / الإقامة"
            value={permit.workerIdNumber}
            bold
            ltrValue
          />
          <DataRow label="الجنسية" value={permit.nationality} />
          <DataRow label="المهنة" value={permit.occupation} />
          <DataRow label="الجنس" value={permit.gender} />
          <DataRow label="تاريخ الميلاد" value={permit.birthDate} ltrValue />
        </SectionCard>

        {/* Card 3: Service Provider Details */}
        <SectionCard title="بيانات مقدم الخدمة">
          <DataRow label="اسم المنشأة" value={permit.secondEstablishmentName} />
          <DataRow
            label="رقم المنشأة"
            value={permit.secondEstablishmentNumber}
            ltrValue
          />
        </SectionCard>

        {/* Card 4: Service Beneficiary Details */}
        <SectionCard title="بيانات المنشأة المستفيدة من الخدمة">
          <DataRow
            label="اسم المنشأة"
            value={permit.firstEstablishmentName.trim() || DEFAULT_BENEFICIARY_NAME}
          />
          <DataRow
            label="رقم المنشأة"
            value={permit.firstEstablishmentNumber.trim() || DEFAULT_BENEFICIARY_NUMBER}
            ltrValue
          />
        </SectionCard>
      </div>
    </div>
  );
};
