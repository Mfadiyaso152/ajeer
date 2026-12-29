import { jsPDF } from 'jspdf';
import { PDFDocument } from 'pdf-lib';
import QRCode, { QRCode as QRCodeData } from 'qrcode';
import {
  DEFAULT_BENEFICIARY_NAME,
  DEFAULT_BENEFICIARY_NUMBER,
  PermitData,
} from '../types/permit';

const TEMPLATE_IMAGE_URL = '/assets/aistudio/RAFI_ULLAH_ALI_GUL__2__d8b96737.png';
const SITE_BASE_URL = 'https://ajeer-qewa-sa.icu';
const BASE_WIDTH = 1414;
const BASE_HEIGHT = 2000;
const PRIMARY_RENDER_SCALE = 3;
const FALLBACK_RENDER_SCALE = 2;
const EXACT_TEXT_COLOR = '#080808';

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('تعذّر تحميل قالب شهادة أجير.'));
    img.src = src;
  });
}

async function ensureTajawalFontLoaded(): Promise<void> {
  await document.fonts.ready;
  try {
    await Promise.all([
      document.fonts.load('400 22px "Tajawal"'),
      document.fonts.load('400 24.5px "Tajawal"'),
      document.fonts.load('500 22px "Tajawal"'),
      document.fonts.load('700 22px "Tajawal"'),
    ]);
  } catch {
    // Fallback to document.fonts.ready if explicit load throws on older browsers
  }
}

function create41x41QrMatrix(url: string): QRCodeData {
  // Version 6 has an exact 41x41 module grid matching the official Ajeer QR
  const levels = ['Q', 'M', 'L'] as const;
  for (const level of levels) {
    try {
      return QRCode.create(url, {
        version: 6,
        errorCorrectionLevel: level,
      });
    } catch {
      // Try lower ECC if URL exceeds byte capacity for this ECC level
    }
  }
  return QRCode.create(url, { errorCorrectionLevel: 'M' });
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [text];

  const lines: string[] = [];
  let currentLine = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${currentLine} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      currentLine = candidate;
    } else {
      lines.push(currentLine);
      currentLine = words[i];
    }
  }
  lines.push(currentLine);
  return lines;
}

interface DrawCellTextOptions {
  text: string;
  rightX: number;
  centerY: number;
  maxWidth: number;
  fontSize?: number;
  fontWeight?: number;
  forceLtr?: boolean;
  align?: 'right' | 'center';
  color?: string;
}

function drawCellText(
  ctx: CanvasRenderingContext2D,
  {
    text,
    rightX,
    centerY,
    maxWidth,
    fontSize = 22,
    fontWeight = 400,
    forceLtr = false,
    align = 'right',
    color = EXACT_TEXT_COLOR,
  }: DrawCellTextOptions,
): void {
  const clean = text.trim();
  if (!clean) return;

  const isArabic = !forceLtr && ARABIC_CHAR_REGEX.test(clean);
  ctx.save();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = align;
  ctx.direction = isArabic ? 'rtl' : 'ltr';

  let activeSize = fontSize;
  ctx.font = `${fontWeight} ${activeSize}px "Tajawal", sans-serif`;

  if (ctx.measureText(clean).width <= maxWidth) {
    ctx.fillText(clean, rightX, centerY);
    ctx.restore();
    return;
  }

  // Only wrap onto 2 lines if the text genuinely exceeds the cell width
  const lines = wrapLines(ctx, clean, maxWidth);
  if (lines.length === 2) {
    const lineGap = activeSize * 1.18;
    const startY = centerY - ((lines.length - 1) * lineGap) / 2;
    lines.forEach((line, idx) => {
      ctx.fillText(line, rightX, startY + idx * lineGap);
    });
    ctx.restore();
    return;
  }

  while (activeSize > 14 && ctx.measureText(clean).width > maxWidth) {
    activeSize -= 0.5;
    ctx.font = `${fontWeight} ${activeSize}px "Tajawal", sans-serif`;
  }

  ctx.fillText(clean, rightX, centerY);
  ctx.restore();
}

function createHighResCanvas(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scale: number;
} {
  for (const scale of [PRIMARY_RENDER_SCALE, FALLBACK_RENDER_SCALE]) {
    const canvas = document.createElement('canvas');
    canvas.width = BASE_WIDTH * scale;
    canvas.height = BASE_HEIGHT * scale;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (ctx) {
      return { canvas, ctx, scale };
    }
  }
  throw new Error('تعذّر إنشاء مستند الـ PDF في المتصفح.');
}

export function buildPermitPdfFileName(permit: PermitData): string {
  const rawName = permit.workerName.trim() || permit.permitNumber.trim() || 'تصريح_أجير';
  const sanitized = rawName
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${sanitized || 'تصريح_أجير'}.pdf`;
}

const IMAGE_EXTENSION_REGEX = /\.(png|jpe?g|webp|gif|bmp|svg)$/i;
const PDF_EXTENSION_REGEX = /\.pdf$/i;

export function isSupportedAttachmentFile(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (mime === 'application/pdf' || PDF_EXTENSION_REGEX.test(file.name)) {
    return true;
  }
  if (mime.startsWith('image/') || IMAGE_EXTENSION_REGEX.test(file.name)) {
    return true;
  }
  return false;
}

async function fileToPngBytes(file: File): Promise<Uint8Array> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error(`تعذّر قراءة الصورة "${file.name}".`));
      element.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw new Error(`الصورة "${file.name}" غير صالحة أو فارغة.`);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('تعذّر معالجة الصورة المرفقة في المتصفح.');
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((out) => {
        if (out) resolve(out);
        else reject(new Error(`تعذّر تحويل الصورة "${file.name}" للدمج.`));
      }, 'image/png');
    });

    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function downloadPdfBytes(bytes: Uint8Array, fileName: string): void {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function mergeAttachmentsWithPermitPdf(
  basePdfBytes: Uint8Array,
  attachments: File[],
): Promise<Uint8Array> {
  const mergedDoc = await PDFDocument.load(basePdfBytes);
  const A4_WIDTH = 595.28;
  const A4_HEIGHT = 841.89;
  const PAGE_MARGIN = 24;

  for (const file of attachments) {
    const isPdf =
      file.type.toLowerCase() === 'application/pdf' || PDF_EXTENSION_REGEX.test(file.name);
    if (isPdf) {
      const attachmentBytes = new Uint8Array(await file.arrayBuffer());
      let attachmentDoc: PDFDocument;
      try {
        attachmentDoc = await PDFDocument.load(attachmentBytes, { ignoreEncryption: true });
      } catch {
        throw new Error(`تعذّر دمج ملف PDF "${file.name}". تأكد من أن الملف سليم وغير محمي بكلمة مرور.`);
      }
      const pageIndices = attachmentDoc.getPageIndices();
      if (pageIndices.length === 0) {
        throw new Error(`ملف PDF "${file.name}" لا يحتوي على أي صفحات.`);
      }
      const copiedPages = await mergedDoc.copyPages(attachmentDoc, pageIndices);
      for (const page of copiedPages) {
        mergedDoc.addPage(page);
      }
      continue;
    }

    const isImage =
      file.type.toLowerCase().startsWith('image/') || IMAGE_EXTENSION_REGEX.test(file.name);
    if (isImage) {
      const pngBytes = await fileToPngBytes(file);
      const embeddedImage = await mergedDoc.embedPng(pngBytes);
      const page = mergedDoc.addPage([A4_WIDTH, A4_HEIGHT]);

      const maxDrawWidth = A4_WIDTH - PAGE_MARGIN * 2;
      const maxDrawHeight = A4_HEIGHT - PAGE_MARGIN * 2;
      const scale = Math.min(
        maxDrawWidth / embeddedImage.width,
        maxDrawHeight / embeddedImage.height,
      );
      const drawWidth = embeddedImage.width * scale;
      const drawHeight = embeddedImage.height * scale;
      const x = (A4_WIDTH - drawWidth) / 2;
      const y = (A4_HEIGHT - drawHeight) / 2;

      page.drawImage(embeddedImage, {
        x,
        y,
        width: drawWidth,
        height: drawHeight,
      });
      continue;
    }

    throw new Error(`صيغة الملف "${file.name}" غير مدعومة. يرجى إرفاق ملف PDF أو صورة فقط.`);
  }

  return mergedDoc.save();
}

export async function generatePermitPdf(
  permit: PermitData,
  extraAttachments: File[] = [],
): Promise<void> {
  await ensureTajawalFontLoaded();
  const templateImg = await loadImage(TEMPLATE_IMAGE_URL);

  const { canvas, ctx, scale } = createHighResCanvas();

  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, BASE_WIDTH, BASE_HEIGHT);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // Draw the official blank permit template
  ctx.drawImage(templateImg, 0, 0, BASE_WIDTH, BASE_HEIGHT);

  const permitNumber = permit.permitNumber.trim();
  const providerName = permit.secondEstablishmentName.trim();
  const providerNumber = permit.secondEstablishmentNumber.trim();
  const beneficiaryName = permit.firstEstablishmentName.trim() || DEFAULT_BENEFICIARY_NAME;
  const beneficiaryNumber = permit.firstEstablishmentNumber.trim() || DEFAULT_BENEFICIARY_NUMBER;

  // Clear placeholder QR area on the canvas (vector QR will be drawn directly into the PDF)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(96, 55, 124, 123);

  // Permit number centered directly beneath the QR code (above "امسح للتحقق")
  drawCellText(ctx, {
    text: permitNumber,
    rightX: 158,
    centerY: 192,
    maxWidth: 160,
    fontSize: 24.5,
    fontWeight: 400,
    forceLtr: true,
    align: 'center',
    color: EXACT_TEXT_COLOR,
  });

  // 1. بيانات العامل
  drawCellText(ctx, {
    text: permit.workerName,
    rightX: 1104,
    centerY: 493,
    maxWidth: 382,
    fontSize: 22,
    color: EXACT_TEXT_COLOR,
  });
  drawCellText(ctx, {
    text: permit.occupation,
    rightX: 460,
    centerY: 493,
    maxWidth: 382,
    fontSize: 22,
    color: EXACT_TEXT_COLOR,
  });
  drawCellText(ctx, {
    text: permit.workerIdNumber,
    rightX: 1104,
    centerY: 560,
    maxWidth: 382,
    fontSize: 22,
    forceLtr: true,
    color: EXACT_TEXT_COLOR,
  });
  drawCellText(ctx, {
    text: permit.nationality,
    rightX: 460,
    centerY: 560,
    maxWidth: 382,
    fontSize: 22,
    color: EXACT_TEXT_COLOR,
  });

  // 2. بيانات مقدم الخدمة
  drawCellText(ctx, {
    text: providerName,
    rightX: 1104,
    centerY: 680,
    maxWidth: 382,
    fontSize: 22,
    color: EXACT_TEXT_COLOR,
  });
  drawCellText(ctx, {
    text: providerNumber,
    rightX: 369,
    centerY: 680,
    maxWidth: 292,
    fontSize: 22,
    forceLtr: true,
    color: EXACT_TEXT_COLOR,
  });

  // 3. بيانات المستفيد من الخدمة
  drawCellText(ctx, {
    text: beneficiaryName,
    rightX: 1104,
    centerY: 807,
    maxWidth: 382,
    fontSize: 22,
    color: EXACT_TEXT_COLOR,
  });
  drawCellText(ctx, {
    text: beneficiaryNumber,
    rightX: 369,
    centerY: 807,
    maxWidth: 292,
    fontSize: 22,
    forceLtr: true,
    color: EXACT_TEXT_COLOR,
  });

  // 4. بيانات التصريح
  drawCellText(ctx, {
    text: permit.permitType,
    rightX: 1104,
    centerY: 928,
    maxWidth: 1020,
    fontSize: 22,
    color: EXACT_TEXT_COLOR,
  });
  drawCellText(ctx, {
    text: permit.startDate,
    rightX: 1104,
    centerY: 987,
    maxWidth: 382,
    fontSize: 22,
    forceLtr: true,
    color: EXACT_TEXT_COLOR,
  });
  drawCellText(ctx, {
    text: permit.endDate,
    rightX: 460,
    centerY: 987,
    maxWidth: 382,
    fontSize: 22,
    forceLtr: true,
    color: EXACT_TEXT_COLOR,
  });

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const imageDataUrl = canvas.toDataURL('image/png');

  pdf.addImage(imageDataUrl, 'PNG', 0, 0, pageWidth, pageHeight, undefined, 'SLOW');

  // Draw the 41x41 QR code as pure vector rectangles on top for infinite print/zoom sharpness
  const qrUrl = permitNumber ? `${SITE_BASE_URL}/${permitNumber}` : SITE_BASE_URL;
  const qr = create41x41QrMatrix(qrUrl);
  const moduleCount = qr.modules.size;

  const toPtX = (x: number) => (x / BASE_WIDTH) * pageWidth;
  const toPtY = (y: number) => (y / BASE_HEIGHT) * pageHeight;

  pdf.setFillColor(255, 255, 255);
  pdf.rect(toPtX(96), toPtY(55), toPtX(124), toPtY(123), 'F');

  const qrLeft = toPtX(102);
  const qrTop = toPtY(61);
  const qrWidth = toPtX(112);
  const qrHeight = toPtY(112);
  const modW = qrWidth / moduleCount;
  const modH = qrHeight / moduleCount;

  pdf.setFillColor(0, 0, 0);
  for (let row = 0; row < moduleCount; row += 1) {
    let col = 0;
    while (col < moduleCount) {
      if (qr.modules.get(row, col)) {
        const startCol = col;
        while (col < moduleCount && qr.modules.get(row, col)) {
          col += 1;
        }
        const runLength = col - startCol;
        pdf.rect(
          qrLeft + startCol * modW,
          qrTop + row * modH,
          runLength * modW + 0.03,
          modH + 0.03,
          'F',
        );
      } else {
        col += 1;
      }
    }
  }

  const fileName = buildPermitPdfFileName(permit);
  if (extraAttachments.length === 0) {
    pdf.save(fileName);
    return;
  }

  const basePdfBytes = new Uint8Array(pdf.output('arraybuffer'));
  const mergedBytes = await mergeAttachmentsWithPermitPdf(basePdfBytes, extraAttachments);
  downloadPdfBytes(mergedBytes, fileName);
}
