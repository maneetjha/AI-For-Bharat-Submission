import type { Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import prisma from '../config/database.js';
import type { AuthRequest } from '../middleware/auth.js';
import { deleteObject, getObject, putObject, s3DocsEnabled } from '../services/s3ObjectStore.js';
import {
  generateAndSaveResumePdf,
  getResumePdfObjectKey,
  getResumePdfPath,
  loadResumePdfFromS3,
} from '../utils/resumePdfGenerator.js';

type ChecklistSeedItem = {
  itemKey: string;
  label: string;
  linkRoute: string | null;
  sortOrder: number;
};

const DEFAULT_CHECKLIST: ChecklistSeedItem[] = [
  { itemKey: 'transcripts', label: 'Upload official transcripts', linkRoute: null, sortOrder: 1 },
  { itemKey: 'english', label: 'Upload English proficiency scores', linkRoute: null, sortOrder: 2 },
  { itemKey: 'resume', label: 'Finalize resume for this university', linkRoute: 'resume', sortOrder: 3 },
  { itemKey: 'sop', label: 'Finalize statement of purpose', linkRoute: 'sop', sortOrder: 4 },
  { itemKey: 'lor', label: 'Collect all letters of recommendation', linkRoute: null, sortOrder: 5 },
  { itemKey: 'portal', label: 'Complete university portal form', linkRoute: 'submit', sortOrder: 6 },
  { itemKey: 'fee', label: 'Pay application fee', linkRoute: 'submit', sortOrder: 7 },
  { itemKey: 'interview', label: 'Practice mock interview session', linkRoute: 'interview', sortOrder: 8 },
  { itemKey: 'final_submit', label: 'Submit application', linkRoute: 'submit', sortOrder: 9 },
];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOCUMENTS_DIR = path.join(__dirname, '../../data/documents');

type ResumeHeader = {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
};

type ResumeEducationEntry = {
  id: string;
  institution: string;
  degree: string;
  field: string;
  startYear: string;
  endYear: string;
  grade: string;
  location: string;
};

type ResumeExperienceEntry = {
  id: string;
  company: string;
  role: string;
  location: string;
  startDate: string;
  endDate: string;
  bullets: string[];
};

type ResumeProjectEntry = {
  id: string;
  name: string;
  stack: string;
  link: string;
  bullets: string[];
};

type StructuredResume = {
  template: 'professional' | 'minimal' | 'compact';
  header: ResumeHeader;
  summary: string;
  education: ResumeEducationEntry[];
  experience: ResumeExperienceEntry[];
  projects: ResumeProjectEntry[];
  skills: string[];
  pdfViewUrl?: string | null;
};

const DEFAULT_RESUME: StructuredResume = {
  template: 'professional',
  header: {
    fullName: '',
    email: '',
    phone: '',
    location: '',
    linkedin: '',
  },
  summary: '',
  education: [{
    id: 'edu-default',
    institution: '',
    degree: '',
    field: '',
    startYear: '',
    endYear: '',
    grade: '',
    location: '',
  }],
  experience: [{
    id: 'exp-default',
    company: '',
    role: '',
    location: '',
    startDate: '',
    endDate: '',
    bullets: [''],
  }],
  projects: [{
    id: 'proj-default',
    name: '',
    stack: '',
    link: '',
    bullets: [''],
  }],
  skills: [],
  pdfViewUrl: null,
};

const clampText = (v: unknown, max = 20000): string => {
  if (typeof v !== 'string') return '';
  return v.trim().slice(0, max);
};

const normalizeTemplate = (v: unknown): StructuredResume['template'] =>
  v === 'professional' || v === 'minimal' || v === 'compact' ? v : 'professional';

function normalizeResumeData(raw: unknown): StructuredResume {
  if (!raw || typeof raw !== 'object') return DEFAULT_RESUME;
  const data = raw as Record<string, any>;

  if (data.header && typeof data.header === 'object') {
    return {
      template: normalizeTemplate(data.template),
      header: {
        fullName: clampText(data.header.fullName, 120),
        email: clampText(data.header.email, 200),
        phone: clampText(data.header.phone, 60),
        location: clampText(data.header.location, 120),
        linkedin: clampText(data.header.linkedin, 300),
      },
      summary: clampText(data.summary, 3000),
      education: Array.isArray(data.education) && data.education.length > 0 ? data.education.map((item: any, idx: number) => ({
        id: clampText(item?.id, 64) || `edu-${idx + 1}`,
        institution: clampText(item?.institution, 200),
        degree: clampText(item?.degree, 120),
        field: clampText(item?.field, 120),
        startYear: clampText(item?.startYear, 16),
        endYear: clampText(item?.endYear, 16),
        grade: clampText(item?.grade, 40),
        location: clampText(item?.location, 120),
      })) : DEFAULT_RESUME.education,
      experience: Array.isArray(data.experience) && data.experience.length > 0 ? data.experience.map((item: any, idx: number) => ({
        id: clampText(item?.id, 64) || `exp-${idx + 1}`,
        company: clampText(item?.company, 160),
        role: clampText(item?.role, 160),
        location: clampText(item?.location, 120),
        startDate: clampText(item?.startDate, 32),
        endDate: clampText(item?.endDate, 32),
        bullets: Array.isArray(item?.bullets) ? item.bullets.map((b: any) => clampText(b, 280)).filter(Boolean).slice(0, 12) : [''],
      })) : DEFAULT_RESUME.experience,
      projects: Array.isArray(data.projects) && data.projects.length > 0 ? data.projects.map((item: any, idx: number) => ({
        id: clampText(item?.id, 64) || `proj-${idx + 1}`,
        name: clampText(item?.name, 160),
        stack: clampText(item?.stack, 200),
        link: clampText(item?.link, 300),
        bullets: Array.isArray(item?.bullets) ? item.bullets.map((b: any) => clampText(b, 280)).filter(Boolean).slice(0, 10) : [''],
      })) : DEFAULT_RESUME.projects,
      skills: Array.isArray(data.skills) ? data.skills.map((s: any) => clampText(s, 80)).filter(Boolean).slice(0, 40) : [],
      pdfViewUrl: data.pdfViewUrl ? clampText(data.pdfViewUrl, 500) : null,
    };
  }

  // Legacy migration (flat shape)
  const educationLines = String(data.education || '').split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const experienceLines = String(data.experience || '').split(/\n+/).map((line) => line.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean);
  const projectLines = String(data.projects || '').split(/\n+/).map((line) => line.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean);
  const skillLines = String(data.skills || '')
    .split(/\n+/)
    .flatMap((line) => line.split(','))
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    template: normalizeTemplate(data.template),
    header: {
      fullName: clampText(data.fullName, 120),
      email: clampText(data.email, 200),
      phone: clampText(data.phone, 60),
      location: clampText(data.location, 120),
      linkedin: clampText(data.linkedin, 300),
    },
    summary: clampText(data.summary, 3000),
    education: educationLines.length > 0
      ? educationLines.map((line, idx) => ({
        id: `edu-${idx + 1}`,
        institution: line,
        degree: idx === 0 ? 'Degree' : '',
        field: '',
        startYear: '',
        endYear: '',
        grade: '',
        location: '',
      }))
      : DEFAULT_RESUME.education,
    experience: [{
      id: 'exp-1',
      company: '',
      role: experienceLines[0] || '',
      location: '',
      startDate: '',
      endDate: '',
      bullets: experienceLines.slice(1).length > 0 ? experienceLines.slice(1) : [''],
    }],
    projects: [{
      id: 'proj-1',
      name: projectLines[0] || '',
      stack: '',
      link: '',
      bullets: projectLines.slice(1).length > 0 ? projectLines.slice(1) : [''],
    }],
    skills: skillLines,
    pdfViewUrl: data.pdfViewUrl ? clampText(data.pdfViewUrl, 500) : null,
  };
}

const isDbConnectionError = (error: any): boolean => {
  const message = String(error?.message || '').toLowerCase();
  return (
    error?.code === 'P2024' ||
    error?.code === 'P1017' ||
    error?.code === 'P1001' ||
    message.includes("can't reach database server") ||
    message.includes('timed out fetching a new connection from the connection pool') ||
    message.includes('server has closed the connection') ||
    (message.includes('connection') && message.includes('closed')) ||
    message.includes('econnrefused')
  );
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const reconnectPrisma = async () => {
  try {
    await prisma.$disconnect();
  } catch {
    // ignore disconnect failures
  }
  await wait(300);
  await prisma.$connect();
};

async function runWithDbRetry<T>(
  operation: () => Promise<T>,
  label: string,
  maxAttempts = 3
): Promise<T> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt < maxAttempts) {
    attempt += 1;
    try {
      return await operation();
    } catch (error: any) {
      lastError = error;
      if (!isDbConnectionError(error) || attempt >= maxAttempts) {
        throw error;
      }
      console.warn(`[ApplicationHub] ${label} failed due to DB connection. Reconnecting (attempt ${attempt + 1}/${maxAttempts})...`);
      await reconnectPrisma();
      await wait(350 * attempt);
    }
  }
  throw lastError;
}

const hasApplicationHubModels = (): boolean => {
  const p = prisma as any;
  return Boolean(
    p?.applicationSopDraft &&
    p?.applicationResume &&
    p?.applicationChecklistItem &&
    p?.applicationInterviewSession
  );
};

async function assertLockedUniversity(userId: string, universityId: string) {
  const locked = await prisma.lockedUniversity.findFirst({ where: { userId, universityId } });
  if (!locked) return null;

  const rec = await prisma.universityRecommendation.findFirst({
    where: { userId, universityId },
    select: { universityName: true, country: true, category: true, fitScore: true },
  });

  return {
    locked,
    recommendation: rec,
  };
}

async function ensureChecklistSeeded(userId: string, universityId: string): Promise<void> {
  await runWithDbRetry(async () => {
    const existing = await (prisma as any).applicationChecklistItem.findMany({
      where: { userId, universityId },
      take: 1,
    });
    if (existing.length > 0) return;

    await (prisma as any).applicationChecklistItem.createMany({
      data: DEFAULT_CHECKLIST.map((item) => ({
        userId,
        universityId,
        itemKey: item.itemKey,
        label: item.label,
        done: false,
        linkRoute: item.linkRoute,
        sortOrder: item.sortOrder,
      })),
      skipDuplicates: true,
    });
  }, 'checklist seed');
}

async function getChecklistRows(userId: string, universityId: string): Promise<any[]> {
  return runWithDbRetry(
    async () =>
      (prisma as any).applicationChecklistItem.findMany({
        where: { userId, universityId },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      }),
    'checklist fetch'
  );
}

async function getLockedUniversityContext(userId: string, universityId: string) {
  return runWithDbRetry(() => assertLockedUniversity(userId, universityId), 'locked university lookup');
}

async function withLockedUniversityCheck(userId: string, universityId: string) {
  const context = await getLockedUniversityContext(userId, universityId);
  if (!context) return null;
  return context;
}

async function saveChecklistRows(userId: string, universityId: string, items: Array<any>) {
  await runWithDbRetry(
    () =>
      prisma.$transaction(async (tx) => {
        await (tx as any).applicationChecklistItem.deleteMany({
          where: { userId, universityId },
        });
        await (tx as any).applicationChecklistItem.createMany({
          data: items.map((item, index) => ({
            userId,
            universityId,
            itemKey: clampText(item.itemKey || `item-${index + 1}`, 64) || `item-${index + 1}`,
            label: clampText(item.label || 'Untitled task', 280) || 'Untitled task',
            done: !!item.done,
            linkRoute: item.linkRoute ? clampText(item.linkRoute, 32) : null,
            sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : index + 1,
          })),
        });
      }),
    'checklist save'
  );
}

function getResumeCompleteness(data: StructuredResume): number {
  const checks = [
    Boolean(data.header.fullName && data.header.email),
    data.summary.trim().length >= 80,
    data.education.some((entry) => entry.institution.trim().length > 0 && entry.degree.trim().length > 0),
    data.experience.some((entry) => entry.role.trim().length > 0 && entry.bullets.some((bullet) => bullet.trim().length > 0)),
    data.projects.some((entry) => entry.name.trim().length > 0 && entry.bullets.some((bullet) => bullet.trim().length > 0)),
    data.skills.length >= 6,
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

function buildReadiness(input: {
  sopDraft: string;
  resumeData: StructuredResume;
  checklist: Array<{ done: boolean }>;
}): {
  sopReady: boolean;
  resumeReady: boolean;
  checklistProgress: number;
  overallProgress: number;
} {
  const sopReady = input.sopDraft.trim().length >= 350;
  const resumeReady = getResumeCompleteness(input.resumeData) >= 70;
  const done = input.checklist.filter((i) => i.done).length;
  const checklistProgress = input.checklist.length > 0 ? Math.round((done / input.checklist.length) * 100) : 0;
  const overallProgress = Math.round((Number(sopReady) * 25) + (Number(resumeReady) * 25) + (checklistProgress * 0.5));
  return { sopReady, resumeReady, checklistProgress, overallProgress };
}

export const getApplicationWorkspace = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const context = await withLockedUniversityCheck(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to access Application Hub.' });

    if (!hasApplicationHubModels()) {
      const checklist = DEFAULT_CHECKLIST.map((item) => ({
        id: `default-${item.itemKey}`,
        itemKey: item.itemKey,
        label: item.label,
        done: false,
        linkRoute: item.linkRoute,
        sortOrder: item.sortOrder,
      }));
      return res.json({
        university: {
          universityId,
          universityName: context.locked.universityName || context.recommendation?.universityName || universityId,
          country: context.recommendation?.country || 'Unknown',
          category: context.recommendation?.category || 'Target',
          fitScore: context.recommendation?.fitScore ?? 0,
        },
        submitted: context.locked.applicationSubmitted,
        sop: { prompt: '', draft: '', lastSavedAt: null, pdfViewUrl: null },
        resume: { data: DEFAULT_RESUME, updatedAt: null },
        checklist,
        interviews: [],
        readiness: buildReadiness({ sopDraft: '', resumeData: DEFAULT_RESUME, checklist }),
      });
    }

    const loadWorkspace = async () => {
      await ensureChecklistSeeded(userId, universityId);

      const [sop, resume, checklist, interviews] = await Promise.all([
        (prisma as any).applicationSopDraft.findUnique({
          where: { userId_universityId: { userId, universityId } },
        }),
        (prisma as any).applicationResume.findUnique({
          where: { userId_universityId: { userId, universityId } },
        }),
        (prisma as any).applicationChecklistItem.findMany({
          where: { userId, universityId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        }),
        (prisma as any).applicationInterviewSession.findMany({
          where: { userId, universityId },
          orderBy: { startedAt: 'desc' },
          take: 20,
        }),
      ]);

      const resumeData = normalizeResumeData((resume?.data as Record<string, unknown> | null) || DEFAULT_RESUME);
      if (resume?.pdfViewUrl) {
        resumeData.pdfViewUrl = resume.pdfViewUrl;
      }
      const readiness = buildReadiness({
        sopDraft: sop?.draft || '',
        resumeData,
        checklist: checklist || [],
      });

      return res.json({
        university: {
          universityId,
          universityName: context.locked.universityName || context.recommendation?.universityName || universityId,
          country: context.recommendation?.country || 'Unknown',
          category: context.recommendation?.category || 'Target',
          fitScore: context.recommendation?.fitScore ?? 0,
        },
        submitted: context.locked.applicationSubmitted,
        sop: {
          prompt: sop?.prompt || '',
          draft: sop?.draft || '',
          lastSavedAt: sop?.lastSavedAt || null,
          pdfViewUrl: sop?.pdfViewUrl || null,
        },
        resume: {
          data: resumeData,
          updatedAt: resume?.updatedAt || null,
        },
        checklist: checklist.map((item: any) => ({
          id: item.id,
          itemKey: item.itemKey,
          label: item.label,
          done: item.done,
          linkRoute: item.linkRoute || null,
          sortOrder: item.sortOrder,
        })),
        interviews: interviews.map((session: any) => ({
          id: session.id,
          focus: session.focus,
          status: session.status,
          summary: session.summary || '',
          startedAt: session.startedAt,
          endedAt: session.endedAt,
        })),
        readiness,
      });
    };

    return await runWithDbRetry(loadWorkspace, 'workspace load');
  } catch (error: any) {
    console.error('Error fetching application workspace:', error);
    if (isDbConnectionError(error)) {
      return res.status(503).json({ message: 'Database is waking up. Please retry in a few seconds.' });
    }
    return res.status(500).json({ message: 'Failed to fetch application workspace' });
  }
};

export const saveApplicationSop = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    const { prompt, draft, pdfViewUrl } = (req.body || {}) as {
      prompt?: string;
      draft?: string;
      pdfViewUrl?: string;
    };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const context = await assertLockedUniversity(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to save SOP.' });
    if (!hasApplicationHubModels()) {
      return res.json({
        sop: {
          prompt: clampText(prompt, 4000),
          draft: clampText(draft, 50000),
          lastSavedAt: new Date(),
          pdfViewUrl: clampText(pdfViewUrl, 500) || null,
        },
      });
    }

    const saved = await (prisma as any).applicationSopDraft.upsert({
      where: { userId_universityId: { userId, universityId } },
      create: {
        userId,
        universityId,
        prompt: clampText(prompt, 4000),
        draft: clampText(draft, 50000),
        pdfViewUrl: clampText(pdfViewUrl, 500) || null,
        lastSavedAt: new Date(),
      },
      update: {
        prompt: clampText(prompt, 4000),
        draft: clampText(draft, 50000),
        pdfViewUrl: clampText(pdfViewUrl, 500) || null,
        lastSavedAt: new Date(),
      },
    });

    return res.json({
      sop: {
        prompt: saved.prompt,
        draft: saved.draft,
        lastSavedAt: saved.lastSavedAt,
        pdfViewUrl: saved.pdfViewUrl || null,
      },
    });
  } catch (error: any) {
    console.error('Error saving application SOP:', error);
    return res.status(500).json({ message: 'Failed to save SOP draft' });
  }
};

export const saveApplicationResume = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    const body = (req.body || {}) as { data?: Record<string, unknown> };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });
    if (!body.data || typeof body.data !== 'object') return res.status(400).json({ message: 'Resume data is required' });

    const context = await assertLockedUniversity(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to save resume.' });

    const mergedData = normalizeResumeData(body.data || {});
    if (!hasApplicationHubModels()) {
      return res.json({
        resume: {
          data: mergedData,
          updatedAt: new Date(),
          completeness: getResumeCompleteness(mergedData),
        },
      });
    }

    const saved = await (prisma as any).applicationResume.upsert({
      where: { userId_universityId: { userId, universityId } },
      create: {
        userId,
        universityId,
        data: mergedData,
        pdfViewUrl: mergedData.pdfViewUrl || null,
      },
      update: {
        data: mergedData,
        pdfViewUrl: mergedData.pdfViewUrl || null,
      },
    });

    const normalizedSaved = normalizeResumeData(saved.data as Record<string, unknown>);
    normalizedSaved.pdfViewUrl = saved.pdfViewUrl || null;

    return res.json({
      resume: {
        data: normalizedSaved,
        updatedAt: saved.updatedAt,
        completeness: getResumeCompleteness(normalizedSaved),
      },
    });
  } catch (error: any) {
    console.error('Error saving application resume:', error);
    return res.status(500).json({ message: 'Failed to save resume' });
  }
};

export const getApplicationChecklist = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const context = await withLockedUniversityCheck(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to view checklist.' });
    if (!hasApplicationHubModels()) {
      return res.json({
        checklist: DEFAULT_CHECKLIST.map((item) => ({
          id: `default-${item.itemKey}`,
          itemKey: item.itemKey,
          label: item.label,
          done: false,
          linkRoute: item.linkRoute || null,
          sortOrder: item.sortOrder,
        })),
      });
    }

    await ensureChecklistSeeded(userId, universityId);

    const checklist = await getChecklistRows(userId, universityId);

    return res.json({
      checklist: checklist.map((item: any) => ({
        id: item.id,
        itemKey: item.itemKey,
        label: item.label,
        done: item.done,
        linkRoute: item.linkRoute || null,
        sortOrder: item.sortOrder,
      })),
    });
  } catch (error: any) {
    console.error('Error fetching application checklist:', error);
    return res.status(500).json({ message: 'Failed to fetch checklist' });
  }
};

export const saveApplicationChecklist = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    const body = (req.body || {}) as {
      items?: Array<{
        id?: string;
        itemKey?: string;
        label?: string;
        done?: boolean;
        linkRoute?: string | null;
        sortOrder?: number;
      }>;
    };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return res.status(400).json({ message: 'Checklist items are required' });
    }

    const context = await withLockedUniversityCheck(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to save checklist.' });
    if (!hasApplicationHubModels()) {
      return res.json({
        checklist: body.items!.map((item, index) => ({
          id: item.id || `default-${index + 1}`,
          itemKey: clampText(item.itemKey || `item-${index + 1}`, 64) || `item-${index + 1}`,
          label: clampText(item.label || 'Untitled task', 280) || 'Untitled task',
          done: !!item.done,
          linkRoute: item.linkRoute ? clampText(item.linkRoute, 32) : null,
          sortOrder: typeof item.sortOrder === 'number' ? item.sortOrder : index + 1,
        })),
      });
    }

    await saveChecklistRows(userId, universityId, body.items!);

    const checklist = await getChecklistRows(userId, universityId);

    return res.json({
      checklist: checklist.map((item: any) => ({
        id: item.id,
        itemKey: item.itemKey,
        label: item.label,
        done: item.done,
        linkRoute: item.linkRoute || null,
        sortOrder: item.sortOrder,
      })),
    });
  } catch (error: any) {
    console.error('Error saving application checklist:', error);
    if (isDbConnectionError(error)) {
      return res.status(503).json({ message: 'Database is waking up. Please retry in a few seconds.' });
    }
    return res.status(500).json({ message: 'Failed to save checklist' });
  }
};

export const listInterviewSessions = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const context = await assertLockedUniversity(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to view interview sessions.' });
    if (!hasApplicationHubModels()) {
      return res.json({ sessions: [] });
    }

    const sessions = await (prisma as any).applicationInterviewSession.findMany({
      where: { userId, universityId },
      orderBy: { startedAt: 'desc' },
      take: 30,
    });

    return res.json({
      sessions: sessions.map((session: any) => ({
        id: session.id,
        focus: session.focus,
        status: session.status,
        summary: session.summary || '',
        startedAt: session.startedAt,
        endedAt: session.endedAt,
      })),
    });
  } catch (error: any) {
    console.error('Error listing interview sessions:', error);
    return res.status(500).json({ message: 'Failed to fetch interview sessions' });
  }
};

export const createInterviewSession = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    const body = (req.body || {}) as { focus?: string; summary?: string };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const context = await assertLockedUniversity(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to start interview practice.' });
    if (!hasApplicationHubModels()) {
      return res.status(201).json({
        session: {
          id: `temp-${Date.now()}`,
          focus: clampText(body.focus || 'general', 32) || 'general',
          status: 'started',
          summary: clampText(body.summary || '', 1000),
          startedAt: new Date(),
          endedAt: null,
        },
      });
    }

    const session = await (prisma as any).applicationInterviewSession.create({
      data: {
        userId,
        universityId,
        focus: clampText(body.focus || 'general', 32) || 'general',
        status: 'started',
        summary: clampText(body.summary || '', 1000) || null,
        startedAt: new Date(),
      },
    });

    return res.status(201).json({
      session: {
        id: session.id,
        focus: session.focus,
        status: session.status,
        summary: session.summary || '',
        startedAt: session.startedAt,
        endedAt: session.endedAt,
      },
    });
  } catch (error: any) {
    console.error('Error creating interview session:', error);
    return res.status(500).json({ message: 'Failed to create interview session' });
  }
};

export const updateInterviewSession = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId, sessionId } = req.params;
    const body = (req.body || {}) as { status?: string; summary?: string };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId || !sessionId) return res.status(400).json({ message: 'University ID and session ID are required' });

    const context = await assertLockedUniversity(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to update interview session.' });
    if (!hasApplicationHubModels()) {
      const nextStatus = clampText(body.status || 'completed', 20) || 'completed';
      return res.json({
        session: {
          id: sessionId,
          focus: 'general',
          status: nextStatus,
          summary: body.summary != null ? clampText(body.summary, 1000) : '',
          startedAt: new Date(),
          endedAt: nextStatus === 'completed' ? new Date() : null,
        },
      });
    }

    const existing = await (prisma as any).applicationInterviewSession.findFirst({
      where: { id: sessionId, userId, universityId },
    });
    if (!existing) return res.status(404).json({ message: 'Interview session not found' });

    const nextStatus = clampText(body.status || existing.status, 20) || existing.status;
    const endedAt = nextStatus === 'completed' ? new Date() : null;

    const updated = await (prisma as any).applicationInterviewSession.update({
      where: { id: sessionId },
      data: {
        status: nextStatus,
        summary: body.summary != null ? clampText(body.summary, 1000) : existing.summary,
        endedAt,
      },
    });

    return res.json({
      session: {
        id: updated.id,
        focus: updated.focus,
        status: updated.status,
        summary: updated.summary || '',
        startedAt: updated.startedAt,
        endedAt: updated.endedAt,
      },
    });
  } catch (error: any) {
    console.error('Error updating interview session:', error);
    return res.status(500).json({ message: 'Failed to update interview session' });
  }
};

const safeFileToken = (value: string): string =>
  String(value || '')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 120) || 'file';

const userDocumentsDir = (userId: string): string =>
  path.join(DOCUMENTS_DIR, String(userId).replace(/[^a-zA-Z0-9-_]/g, '_'));

const documentStorageKey = (userId: string, universityId: string | null, fileName: string): string => {
  const scope = universityId ? safeFileToken(universityId) : 'global';
  return `documents/${safeFileToken(userId)}/${scope}/${Date.now()}-${safeFileToken(fileName)}`;
};

export const saveResumeAsPdf = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const context = await assertLockedUniversity(userId, universityId);
    if (!context) return res.status(403).json({ message: 'Lock a university first to save resume PDF.' });

    const body = (req.body || {}) as { data?: unknown };
    const resumePayload = body.data
      ? normalizeResumeData(body.data)
      : normalizeResumeData((await (prisma as any).applicationResume.findUnique({
        where: { userId_universityId: { userId, universityId } },
      }))?.data || DEFAULT_RESUME);

    const generated = await generateAndSaveResumePdf({
      userId,
      universityId,
      universityName: context.locked.universityName || context.recommendation?.universityName || universityId,
      resume: resumePayload,
    });

    const viewUrl = `/api/strategy/resume/pdf/${encodeURIComponent(universityId)}`;
    if (hasApplicationHubModels()) {
      await (prisma as any).applicationResume.upsert({
        where: { userId_universityId: { userId, universityId } },
        create: {
          userId,
          universityId,
          data: resumePayload,
          pdfViewUrl: viewUrl,
        },
        update: {
          data: resumePayload,
          pdfViewUrl: viewUrl,
        },
      });
    }

    return res.json({
      success: true,
      viewUrl,
      storage: generated.storage,
      signedUrl: generated.signedUrl || undefined,
    });
  } catch (error: any) {
    console.error('Error saving resume as PDF:', error);
    return res.status(500).json({ message: 'Failed to save resume PDF' });
  }
};

export const serveResumePdf = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    if (s3DocsEnabled()) {
      try {
        const objectKey = getResumePdfObjectKey(userId, universityId);
        const bytes = await loadResumePdfFromS3(objectKey);
        res.contentType('application/pdf');
        res.setHeader('Content-Disposition', 'inline; filename="resume.pdf"');
        return res.send(Buffer.from(bytes));
      } catch {
        // fallback to local
      }
    }

    const filePath = getResumePdfPath(userId, universityId);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ message: 'No saved resume PDF found for this university.' });
    }
    res.contentType('application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="resume.pdf"');
    return fs.createReadStream(filePath).pipe(res);
  } catch (error: any) {
    console.error('Error serving resume PDF:', error);
    return res.status(500).json({ message: 'Failed to load resume PDF' });
  }
};

export const listApplicationDocuments = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!(prisma as any).applicationDocument) return res.json({ documents: [] });

    const universityId = typeof req.query.universityId === 'string' ? req.query.universityId : undefined;
    const docType = typeof req.query.docType === 'string' ? req.query.docType : undefined;

    const docs = await (prisma as any).applicationDocument.findMany({
      where: {
        userId,
        ...(universityId ? { universityId } : {}),
        ...(docType ? { docType } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.json({
      documents: docs.map((doc: any) => ({
        id: doc.id,
        universityId: doc.universityId || null,
        docType: doc.docType,
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        createdAt: doc.createdAt,
      })),
    });
  } catch (error: any) {
    console.error('Error listing documents:', error);
    return res.status(500).json({ message: 'Failed to list documents' });
  }
};

export const uploadApplicationDocument = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!(prisma as any).applicationDocument) return res.status(503).json({ message: 'Documents storage is not ready yet.' });

    const uploaded = (req as any).file as Express.Multer.File | undefined;
    if (!uploaded) return res.status(400).json({ message: 'No file uploaded' });

    const universityId = typeof req.body.universityId === 'string' && req.body.universityId.trim()
      ? req.body.universityId.trim()
      : null;
    if (universityId) {
      const context = await assertLockedUniversity(userId, universityId);
      if (!context) return res.status(403).json({ message: 'Lock the university first before tagging documents to it.' });
    }

    const docType = clampText(req.body.docType || 'general', 40) || 'general';
    const fileName = safeFileToken(uploaded.originalname || 'document');
    const key = documentStorageKey(userId, universityId, fileName);
    const buffer = uploaded.buffer;

    if (s3DocsEnabled()) {
      await putObject(key, buffer, uploaded.mimetype || 'application/octet-stream');
    } else {
      const baseDir = userDocumentsDir(userId);
      await fs.promises.mkdir(baseDir, { recursive: true });
      await fs.promises.writeFile(path.join(baseDir, key.replace(/\//g, '__')), buffer);
    }

    const created = await (prisma as any).applicationDocument.create({
      data: {
        userId,
        universityId,
        docType,
        fileName,
        mimeType: uploaded.mimetype || 'application/octet-stream',
        sizeBytes: Number(uploaded.size || buffer.length || 0),
        storageKey: key,
      },
    });

    return res.status(201).json({
      document: {
        id: created.id,
        universityId: created.universityId,
        docType: created.docType,
        fileName: created.fileName,
        mimeType: created.mimeType,
        sizeBytes: created.sizeBytes,
        createdAt: created.createdAt,
      },
    });
  } catch (error: any) {
    console.error('Error uploading document:', error);
    return res.status(500).json({ message: 'Failed to upload document' });
  }
};

export const downloadApplicationDocument = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { documentId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!(prisma as any).applicationDocument) return res.status(503).json({ message: 'Documents storage is not ready yet.' });

    const doc = await (prisma as any).applicationDocument.findFirst({
      where: { id: documentId, userId },
    });
    if (!doc) return res.status(404).json({ message: 'Document not found' });

    let bytes: Buffer;
    if (s3DocsEnabled()) {
      bytes = Buffer.from(await getObject(doc.storageKey));
    } else {
      const local = path.join(userDocumentsDir(userId), doc.storageKey.replace(/\//g, '__'));
      if (!fs.existsSync(local)) return res.status(404).json({ message: 'Document file not found on disk' });
      bytes = await fs.promises.readFile(local);
    }

    res.contentType(doc.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileToken(doc.fileName)}"`);
    return res.send(bytes);
  } catch (error: any) {
    console.error('Error downloading document:', error);
    return res.status(500).json({ message: 'Failed to download document' });
  }
};

export const updateApplicationDocument = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { documentId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!(prisma as any).applicationDocument) return res.status(503).json({ message: 'Documents storage is not ready yet.' });

    const body = (req.body || {}) as { fileName?: string; docType?: string; universityId?: string | null };
    const existing = await (prisma as any).applicationDocument.findFirst({
      where: { id: documentId, userId },
    });
    if (!existing) return res.status(404).json({ message: 'Document not found' });

    const nextUniversityId = typeof body.universityId === 'string' && body.universityId.trim() ? body.universityId.trim() : null;
    if (nextUniversityId) {
      const context = await assertLockedUniversity(userId, nextUniversityId);
      if (!context) return res.status(403).json({ message: 'Lock the university first before tagging documents to it.' });
    }

    const updated = await (prisma as any).applicationDocument.update({
      where: { id: documentId },
      data: {
        fileName: body.fileName ? safeFileToken(body.fileName) : existing.fileName,
        docType: body.docType ? clampText(body.docType, 40) : existing.docType,
        universityId: body.universityId !== undefined ? nextUniversityId : existing.universityId,
      },
    });

    return res.json({
      document: {
        id: updated.id,
        universityId: updated.universityId,
        docType: updated.docType,
        fileName: updated.fileName,
        mimeType: updated.mimeType,
        sizeBytes: updated.sizeBytes,
        createdAt: updated.createdAt,
      },
    });
  } catch (error: any) {
    console.error('Error updating document:', error);
    return res.status(500).json({ message: 'Failed to update document' });
  }
};

export const deleteApplicationDocument = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { documentId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!(prisma as any).applicationDocument) return res.status(503).json({ message: 'Documents storage is not ready yet.' });

    const existing = await (prisma as any).applicationDocument.findFirst({
      where: { id: documentId, userId },
    });
    if (!existing) return res.status(404).json({ message: 'Document not found' });

    if (s3DocsEnabled()) {
      await deleteObject(existing.storageKey).catch(() => {
        // continue deletion even if object missing
      });
    } else {
      const local = path.join(userDocumentsDir(userId), existing.storageKey.replace(/\//g, '__'));
      if (fs.existsSync(local)) {
        await fs.promises.unlink(local).catch(() => {
          // ignore missing file race
        });
      }
    }

    await (prisma as any).applicationDocument.delete({ where: { id: documentId } });
    return res.json({ success: true, id: documentId });
  } catch (error: any) {
    console.error('Error deleting document:', error);
    return res.status(500).json({ message: 'Failed to delete document' });
  }
};
