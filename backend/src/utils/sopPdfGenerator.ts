/**
 * Generate a well-formatted SOP PDF and save to disk for the view link.
 */

import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getSignedPdfUrl, putPdfObject, s3DocsEnabled } from '../services/s3ObjectStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOP_DIR = path.join(__dirname, '../../data/sop');

/** Safe filename from universityId (alphanumeric and hyphen only). */
function safeFilename(universityId: string): string {
  return String(universityId || 'sop').replace(/[^a-zA-Z0-9-]/g, '_').slice(0, 80) || 'sop';
}

/**
 * Generate PDF from SOP text and save to data/sop/{userId}/{universityId}.pdf.
 * Returns the absolute path to the saved file.
 */
export async function generateAndSaveSOPPdf(params: {
  userId: string;
  universityId: string;
  universityName: string;
  draft: string;
}): Promise<{ storage: 's3' | 'local'; location: string; key?: string; signedUrl?: string }> {
  const { userId, universityId, universityName, draft } = params;
  const userDir = path.join(SOP_DIR, String(userId).replace(/[^a-zA-Z0-9-_]/g, '_'));
  const filename = `${safeFilename(universityId)}.pdf`;
  const filePath = path.join(userDir, filename);

  await fs.promises.mkdir(userDir, { recursive: true });

  const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 72, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    // Title
    doc.fontSize(18).font('Helvetica-Bold').text('Statement of Purpose', { align: 'center' });
    doc.moveDown(0.5);

    // University and date
    doc.fontSize(11).font('Helvetica');
    doc.text(`For: ${universityName || 'Target Program'}`, { align: 'center' });
    doc.text(`Date: ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`, { align: 'center' });
    doc.moveDown(1.5);

    // Body: professional formatting with wrapping
    doc.fontSize(11).font('Helvetica');
    const body = (draft || '').trim() || 'No content yet.';
    doc.text(body, {
      align: 'left',
      lineGap: 4,
      paragraphGap: 8,
      width: doc.page.width - 144,
      continued: false,
    });

    doc.end();
    doc.on('error', reject);
  });

  const objectKey = `sop/${String(userId).replace(/[^a-zA-Z0-9-_]/g, '_')}/${filename}`;

  if (s3DocsEnabled()) {
    await putPdfObject(objectKey, pdfBuffer);
    const signedUrl = await getSignedPdfUrl(objectKey);
    return { storage: 's3', location: objectKey, key: objectKey, signedUrl };
  }

  await fs.promises.writeFile(filePath, pdfBuffer);
  return { storage: 'local', location: filePath };
}

/** Resolve path to saved SOP PDF for a user and university. Returns null if file does not exist. */
export function getSOPPdfPath(userId: string, universityId: string): string | null {
  const userDir = path.join(SOP_DIR, String(userId).replace(/[^a-zA-Z0-9-_]/g, '_'));
  const filename = `${safeFilename(universityId)}.pdf`;
  const filePath = path.join(userDir, filename);
  try {
    if (fs.existsSync(filePath)) return filePath;
  } catch {
    // ignore
  }
  return null;
}

export function getSOPPdfObjectKey(userId: string, universityId: string): string {
  const filename = `${safeFilename(universityId)}.pdf`;
  return `sop/${String(userId).replace(/[^a-zA-Z0-9-_]/g, '_')}/${filename}`;
}
