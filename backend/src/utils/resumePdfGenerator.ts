import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getObject, getSignedObjectUrl, putObject, s3DocsEnabled } from '../services/s3ObjectStore.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RESUME_DIR = path.join(__dirname, '../../data/resume');

function safeFilename(universityId: string): string {
  return String(universityId || 'resume').replace(/[^a-zA-Z0-9-]/g, '_').slice(0, 80) || 'resume';
}

type ResumePayload = {
  header?: {
    fullName?: string;
    email?: string;
    phone?: string;
    location?: string;
    linkedin?: string;
  };
  summary?: string;
  education?: Array<{ institution?: string; degree?: string; field?: string; startYear?: string; endYear?: string; grade?: string; location?: string }>;
  experience?: Array<{ company?: string; role?: string; location?: string; startDate?: string; endDate?: string; bullets?: string[] }>;
  projects?: Array<{ name?: string; stack?: string; link?: string; bullets?: string[] }>;
  skills?: string[];
};

export async function generateAndSaveResumePdf(params: {
  userId: string;
  universityId: string;
  universityName: string;
  resume: ResumePayload;
}): Promise<{ storage: 's3' | 'local'; location: string; key?: string; signedUrl?: string }> {
  const { userId, universityId, universityName, resume } = params;
  const userDir = path.join(RESUME_DIR, String(userId).replace(/[^a-zA-Z0-9-_]/g, '_'));
  const filename = `${safeFilename(universityId)}.pdf`;
  const filePath = path.join(userDir, filename);
  await fs.promises.mkdir(userDir, { recursive: true });

  const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 56, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const header = resume.header || {};
    doc.fontSize(20).font('Helvetica-Bold').text(String(header.fullName || 'Candidate Name'));
    doc.moveDown(0.2);
    doc.fontSize(10).font('Helvetica');
    const contact = [header.email, header.phone, header.location].filter(Boolean).join(' • ');
    if (contact) doc.text(contact);
    if (header.linkedin) doc.text(String(header.linkedin));
    doc.fillColor('#666666').text(`Target University: ${String(universityName || '')}`).fillColor('#000000');
    doc.moveDown(0.8);

    const sectionTitle = (title: string) => {
      doc.fontSize(11).font('Helvetica-Bold').text(title.toUpperCase());
      doc.moveDown(0.2);
      doc.moveTo(doc.x, doc.y).lineTo(doc.page.width - 56, doc.y).strokeColor('#cccccc').stroke();
      doc.moveDown(0.4);
      doc.strokeColor('#000000');
      doc.font('Helvetica').fontSize(10);
    };

    sectionTitle('Summary');
    doc.text(String(resume.summary || ''), { lineGap: 2 });
    doc.moveDown(0.5);

    sectionTitle('Education');
    for (const edu of resume.education || []) {
      const line1 = [edu.degree, edu.field].filter(Boolean).join(' in ');
      const line2 = [edu.institution, edu.location].filter(Boolean).join(' • ');
      const line3 = [edu.startYear, edu.endYear].filter(Boolean).join(' - ');
      if (line1) doc.font('Helvetica-Bold').text(line1);
      doc.font('Helvetica');
      if (line2) doc.text(line2);
      if (line3) doc.text(line3);
      if (edu.grade) doc.text(`Grade: ${edu.grade}`);
      doc.moveDown(0.35);
    }
    doc.moveDown(0.2);

    sectionTitle('Experience');
    for (const exp of resume.experience || []) {
      const top = [exp.role, exp.company].filter(Boolean).join(' • ');
      const period = [exp.startDate, exp.endDate].filter(Boolean).join(' - ');
      if (top) doc.font('Helvetica-Bold').text(top);
      doc.font('Helvetica');
      if (period) doc.text(period);
      if (exp.location) doc.text(String(exp.location));
      for (const bullet of exp.bullets || []) {
        if (!String(bullet).trim()) continue;
        doc.text(`• ${String(bullet)}`, { indent: 12, lineGap: 1 });
      }
      doc.moveDown(0.35);
    }
    doc.moveDown(0.2);

    sectionTitle('Projects');
    for (const project of resume.projects || []) {
      if (project.name) doc.font('Helvetica-Bold').text(String(project.name));
      doc.font('Helvetica');
      if (project.stack) doc.text(String(project.stack));
      if (project.link) doc.text(String(project.link));
      for (const bullet of project.bullets || []) {
        if (!String(bullet).trim()) continue;
        doc.text(`• ${String(bullet)}`, { indent: 12, lineGap: 1 });
      }
      doc.moveDown(0.3);
    }
    doc.moveDown(0.2);

    sectionTitle('Skills');
    doc.text((resume.skills || []).join(' • '));
    doc.end();
  });

  const objectKey = `resume/${String(userId).replace(/[^a-zA-Z0-9-_]/g, '_')}/${filename}`;
  if (s3DocsEnabled()) {
    await putObject(objectKey, pdfBuffer, 'application/pdf');
    const signedUrl = await getSignedObjectUrl(objectKey);
    return { storage: 's3', location: objectKey, key: objectKey, signedUrl };
  }

  await fs.promises.writeFile(filePath, pdfBuffer);
  return { storage: 'local', location: filePath };
}

export function getResumePdfPath(userId: string, universityId: string): string | null {
  const userDir = path.join(RESUME_DIR, String(userId).replace(/[^a-zA-Z0-9-_]/g, '_'));
  const filename = `${safeFilename(universityId)}.pdf`;
  const filePath = path.join(userDir, filename);
  try {
    if (fs.existsSync(filePath)) return filePath;
  } catch {
    // ignore
  }
  return null;
}

export function getResumePdfObjectKey(userId: string, universityId: string): string {
  const filename = `${safeFilename(universityId)}.pdf`;
  return `resume/${String(userId).replace(/[^a-zA-Z0-9-_]/g, '_')}/${filename}`;
}

export async function loadResumePdfFromS3(objectKey: string): Promise<Buffer> {
  const bytes = await getObject(objectKey);
  return Buffer.from(bytes);
}
