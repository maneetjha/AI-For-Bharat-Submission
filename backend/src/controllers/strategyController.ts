import type { Response } from 'express';
import fs from 'fs';
import prisma from '../config/database.js';
import type { Prisma } from '../generated/prisma/client.js';
import { getChatModel } from '../services/aiModelService.js';
import type { AuthRequest } from '../middleware/auth.js';
import { getPdfObject, s3DocsEnabled } from '../services/s3ObjectStore.js';

type GeneratedTask = {
  title: string;
  priority: 'High' | 'Medium' | 'Low';
  category: 'Documentation' | 'Test' | 'SOP' | 'Forms' | 'Other';
  deadlineHint?: string;
};

const STRATEGY_MAX_OUTPUT_TOKENS = Number(process.env.STRATEGY_MAX_OUTPUT_TOKENS || 1800);

const isDbConnectionError = (error: any): boolean => {
  const message = String(error?.message || '').toLowerCase();
  return (
    error?.code === 'P2024' ||
    error?.code === 'P1017' ||
    error?.code === 'P1001' ||
    message.includes("can't reach database server") ||
    message.includes('timed out fetching a new connection from the connection pool') ||
    message.includes('server has closed the connection') ||
    message.includes('connection') && message.includes('closed') ||
    message.includes('econnrefused')
  );
};

const normalizePriority = (value: any): 'High' | 'Medium' | 'Low' => {
  const v = String(value || '').toLowerCase();
  if (v.startsWith('h')) return 'High';
  if (v.startsWith('l')) return 'Low';
  return 'Medium';
};

const normalizeCategory = (value: any): GeneratedTask['category'] => {
  const v = String(value || '').toLowerCase();
  if (v.includes('doc')) return 'Documentation';
  if (v.includes('test') || v.includes('exam')) return 'Test';
  if (v.includes('sop') || v.includes('statement')) return 'SOP';
  if (v.includes('form') || v.includes('portal') || v.includes('fee')) return 'Forms';
  return 'Other';
};

const safeParseJsonArray = (raw: string): any[] | null => {
  if (!raw || typeof raw !== 'string') return null;
  let text = raw.trim().replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();

  // Direct parse
  try {
    const direct = JSON.parse(text);
    if (Array.isArray(direct)) return direct;
    // If it's an object with a tasks/items array, extract it
    if (typeof direct === 'object' && direct !== null) {
      if (Array.isArray(direct.tasks)) return direct.tasks;
      if (Array.isArray(direct.items)) return direct.items;
      if (Array.isArray(direct.data)) return direct.data;
    }
  } catch { }

  // Extract balanced [...]
  const start = text.indexOf('[');
  if (start === -1) {
    // Try regex fallback to find array-like structures
    const arrayMatch = text.match(/\[[\s\S]{10,}\]/);
    if (arrayMatch) {
      try {
        const parsed = JSON.parse(arrayMatch[0]);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Try to repair common JSON issues
        let repaired = arrayMatch[0]
          .replace(/,(\s*[}\]])/g, '$1') // Remove trailing commas
          .replace(/([{,]\s*)(\w+)(\s*):/g, '$1"$2"$3:') // Quote unquoted keys
          .replace(/:\s*'([^']*)'/g, ': "$1"'); // Replace single quotes
        try {
          const parsed = JSON.parse(repaired);
          if (Array.isArray(parsed)) return parsed;
        } catch { }
      }
    }
    return null;
  }

  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"' && text[i - 1] !== '\\') inString = !inString;
    if (inString) continue;
    if (ch === '[') depth++;
    if (ch === ']') depth--;
    if (depth === 0) {
      const slice = text.slice(start, i + 1);
      try {
        const parsed = JSON.parse(slice);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Try to repair JSON
        let repaired = slice
          .replace(/,(\s*[}\]])/g, '$1')
          .replace(/([{,]\s*)(\w+)(\s*):/g, '$1"$2"$3:')
          .replace(/:\s*'([^']*)'/g, ': "$1"');
        try {
          const parsed = JSON.parse(repaired);
          if (Array.isArray(parsed)) return parsed;
        } catch { }
      }
      break;
    }
  }

  // Last resort regex with repair
  const match = text.match(/\[[\s\S]{10,}\]/);
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      let repaired = match[0]
        .replace(/,(\s*[}\]])/g, '$1')
        .replace(/([{,]\s*)(\w+)(\s*):/g, '$1"$2"$3:')
        .replace(/:\s*'([^']*)'/g, ': "$1"');
      try {
        const parsed = JSON.parse(repaired);
        if (Array.isArray(parsed)) return parsed;
      } catch { }
    }
  }

  return null;
};

const generateTasksWithAi = async (opts: {
  universityName: string;
  country: string;
  deadlineContext?: string;
}): Promise<GeneratedTask[]> => {
  const model = getChatModel();

  const prompt = `Act as an expert admissions officer.
For "${opts.universityName}" in "${opts.country}", generate a JSON array of up to 5 specific application tasks. Each task must be ONE LINE only (title only, max 60 chars).

Each item MUST include:
- title (string, one short line, max 60 chars)
- priority ("High"|"Medium"|"Low")
- category ("Documentation"|"Test"|"SOP"|"Forms")
- deadlineHint (string, short, max 60 chars)

Rules:
- Maximum 5 tasks. Return ONLY valid JSON array. No markdown. No extra text.
- Keep each title one line (e.g. "Complete IELTS", "Draft SOP", "Submit application form").
${opts.deadlineContext ? `- Deadline context: ${opts.deadlineContext}` : ''}`;

  const result = await model.generateContent({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      maxOutputTokens: STRATEGY_MAX_OUTPUT_TOKENS,
      temperature: 0.3,
      topP: 0.8,
      topK: 40,
    } as any,
  });

  let rawText = '';
  const response = result.response as any;
  if (response?.candidates?.length) {
    for (const c of response.candidates) {
      if (c?.content?.parts?.length) {
        for (const p of c.content.parts) {
          if (p?.text) rawText += p.text;
        }
      }
    }
  }

  const parsed = safeParseJsonArray(rawText);
  if (!parsed) return [];

  const normalized: GeneratedTask[] = parsed
    .map((t: any) => ({
      title: String(t?.title || '').trim().slice(0, 60),
      priority: normalizePriority(t?.priority),
      category: normalizeCategory(t?.category),
      deadlineHint: t?.deadlineHint ? String(t.deadlineHint).trim().slice(0, 60) : undefined,
    }))
    .filter((t) => t.title.length >= 3)
    .slice(0, 5);

  return normalized;
};

export const getLockedUniversities = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const fetchLockedUniversities = async () => {
      const locked = await prisma.lockedUniversity.findMany({
        where: { userId },
        orderBy: { lockedAt: 'desc' },
      });

      if (locked.length === 0) {
        return { lockedUniversities: [] as any[] };
      }

      const ids = locked.map((l) => l.universityId);
      const recs = await prisma.universityRecommendation.findMany({
        where: { userId, universityId: { in: ids } },
      });

      const recById = new Map(recs.map((r) => [r.universityId, r]));

      const payload = locked.map((l) => {
        const rec = recById.get(l.universityId);
        return {
          universityId: l.universityId,
          universityName: l.universityName || rec?.universityName || l.universityId,
          country: rec?.country || 'Unknown',
          category: (rec?.category as any) || 'Target',
          fitScore: rec?.fitScore ?? 0,
          lockedAt: l.lockedAt,
          applicationSubmitted: l.applicationSubmitted,
        };
      });
      return { lockedUniversities: payload };
    };

    try {
      const data = await fetchLockedUniversities();
      return res.json(data);
    } catch (dbError: any) {
      if (!isDbConnectionError(dbError)) throw dbError;
      console.warn('[Strategy] Database connection dropped in getLockedUniversities. Reconnecting and retrying once...');
      await new Promise((resolve) => setTimeout(resolve, 800));
      await prisma.$connect();
      const data = await fetchLockedUniversities();
      return res.json(data);
    }
  } catch (error: any) {
    console.error('Error fetching locked universities:', error);
    if (isDbConnectionError(error)) {
      return res.status(503).json({ message: 'Database is waking up. Please retry in a few seconds.' });
    }
    return res.status(500).json({ message: 'Failed to fetch locked universities' });
  }
};

/** Mark a locked university's application as submitted (Application Hub). Used to complete stage 4 when all are submitted. */
export const setApplicationSubmitted = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId, submitted } = req.body as { universityId?: string; submitted?: boolean };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId || typeof submitted !== 'boolean') {
      return res.status(400).json({ message: 'universityId and submitted (boolean) are required' });
    }

    const locked = await prisma.lockedUniversity.findFirst({
      where: { userId, universityId },
    });
    if (!locked) {
      return res.status(404).json({ message: 'University not found in your locked list.' });
    }

    await prisma.lockedUniversity.update({
      where: { id: locked.id },
      data: { applicationSubmitted: submitted },
    });

    return res.json({ success: true, applicationSubmitted: submitted });
  } catch (error: any) {
    console.error('Error setting application submitted:', error);
    return res.status(500).json({ message: 'Failed to update application submitted status' });
  }
};

export const getUniversityTasks = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const buildTaskResponse = async () => {
      const isLocked = await prisma.lockedUniversity.findFirst({
        where: { userId, universityId },
      });
      if (!isLocked) {
        return { status: 403 as const, body: { message: 'Lock a university first to unlock strategy tasks.' } };
      }

      const existing = await prisma.applicationTask.findMany({
        where: { userId, universityId },
        orderBy: { createdAt: 'desc' },
      });
      if (existing.length > 0) {
        return {
          status: 200 as const,
          body: {
            tasks: existing,
            pending: existing.filter((t) => !t.completed),
            completed: existing.filter((t) => t.completed),
            cached: true,
          },
        };
      }

      const rec = await prisma.universityRecommendation.findFirst({
        where: { userId, universityId },
      });
      const universityName = rec?.universityName || isLocked.universityName || universityId;
      const country = rec?.country || 'Unknown';

      let tasks = await generateTasksWithAi({ universityName, country });
      const usedFallback = tasks.length === 0;
      if (usedFallback) {
        console.log('AI model returned no tasks for', universityName, '- using fallback (not AI-generated)');
        tasks = [
          { title: 'Draft SOP', priority: 'High' as const, category: 'SOP' as const, deadlineHint: '2-3 months before deadline' },
          { title: 'Book Exam Date', priority: 'High' as const, category: 'Test' as const, deadlineHint: '3-4 months before deadline' },
          { title: 'Fill Entry Forms', priority: 'Medium' as const, category: 'Forms' as const, deadlineHint: '1-2 months before deadline' },
        ];
      }

      await prisma.applicationTask.createMany({
        data: tasks.map((t) => ({
          userId,
          universityId,
          title: t.title,
          description: null,
          priority: t.priority,
          category: t.category,
          deadlineHint: t.deadlineHint || null,
          completed: false,
          isAiGenerated: !usedFallback,
        })),
        skipDuplicates: true,
      });

      const saved = await prisma.applicationTask.findMany({
        where: { userId, universityId },
        orderBy: { createdAt: 'desc' },
      });

      return {
        status: 200 as const,
        body: {
          tasks: saved,
          pending: saved.filter((t) => !t.completed),
          completed: saved.filter((t) => t.completed),
          cached: false,
        },
      };
    };

    try {
      const result = await buildTaskResponse();
      return res.status(result.status).json(result.body);
    } catch (dbError: any) {
      if (!isDbConnectionError(dbError)) throw dbError;

      console.warn('[Strategy] Database connection dropped in getUniversityTasks. Reconnecting and retrying once...');
      await new Promise((resolve) => setTimeout(resolve, 800));
      await prisma.$connect();

      const result = await buildTaskResponse();
      return res.status(result.status).json(result.body);
    }
  } catch (error: any) {
    console.error('Error getting university tasks:', error);
    if (error?.status === 429 || String(error?.message || '').toLowerCase().includes('rate')) {
      return res.status(429).json({ message: 'Rate limit reached. Please try again shortly.' });
    }
    if (isDbConnectionError(error)) {
      return res.status(503).json({ message: 'Database is waking up. Please retry in a few seconds.' });
    }
    return res.status(500).json({ message: 'Failed to get university tasks' });
  }
};

export const updateTaskCompletion = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { taskId } = req.params;
    const { completed } = req.body as { completed: boolean };

    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!taskId) return res.status(400).json({ message: 'Task ID is required' });

    const task = await prisma.applicationTask.findFirst({
      where: { id: taskId, userId },
    });
    if (!task) return res.status(404).json({ message: 'Task not found' });

    const updated = await prisma.applicationTask.update({
      where: { id: taskId },
      data: { completed: !!completed },
    });

    return res.json({ task: updated });
  } catch (error: any) {
    console.error('Error updating task completion:', error);
    return res.status(500).json({ message: 'Failed to update task' });
  }
};

export const deleteApplicationTask = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { taskId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!taskId) return res.status(400).json({ message: 'Task ID is required' });
    const task = await prisma.applicationTask.findFirst({
      where: { id: taskId, userId },
    });
    if (!task) return res.status(404).json({ message: 'Task not found' });
    await prisma.applicationTask.delete({ where: { id: taskId } });
    return res.json({ deleted: true, id: taskId });
  } catch (error: any) {
    console.error('Error deleting application task:', error);
    return res.status(500).json({ message: 'Failed to delete task' });
  }
};

export const createApplicationTask = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    const { title, description, category, priority } = req.body as {
      title?: string;
      description?: string;
      category?: string;
      priority?: string;
    };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });
    if (!title || typeof title !== 'string' || title.trim().length === 0) {
      return res.status(400).json({ message: 'Title is required' });
    }

    const isLocked = await prisma.lockedUniversity.findFirst({
      where: { userId, universityId },
    });
    if (!isLocked) {
      return res.status(403).json({ message: 'Lock a university first to add tasks.' });
    }

    const cat = normalizeCategory(category ?? '');
    const prio = normalizePriority(priority ?? '');
    const task = await prisma.applicationTask.create({
      data: {
        userId,
        universityId,
        title: title.trim().slice(0, 200),
        description: description && typeof description === 'string' ? description.trim().slice(0, 500) : null,
        category: cat,
        priority: prio,
        completed: false,
        isAiGenerated: false,
      },
    });
    return res.status(201).json({ task });
  } catch (error: any) {
    console.error('Error creating application task:', error);
    return res.status(500).json({ message: 'Failed to create task' });
  }
};

export const generateAiApplicationTasks = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const isLocked = await prisma.lockedUniversity.findFirst({
      where: { userId, universityId },
    });
    if (!isLocked) {
      return res.status(403).json({ message: 'Lock a university first to generate tasks.' });
    }

    const strategy = await prisma.universityStrategy.findFirst({
      where: { userId, universityId },
    });
    const rec = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });
    const universityName = rec?.universityName || isLocked.universityName || universityId;
    const country = rec?.country || 'Unknown';

    const requiredDocs = (strategy?.requiredDocuments as string[] | null) || [];
    const timeline = (strategy?.timeline as Array<{ milestone: string; timeframe: string; description: string }> | null) || [];
    const deadlineContext = timeline.length > 0
      ? timeline.map((t) => `${t.milestone}: ${t.timeframe}`).join('; ')
      : undefined;

    // Do not delete existing tasks (including ones added from chat). Only add new ones; skipDuplicates avoids duplicate titles.
    let tasks = await generateTasksWithAi({
      universityName,
      country,
      deadlineContext,
    });
    const usedFallback = tasks.length === 0;
    if (usedFallback) {
      console.log('AI model returned no tasks for', universityName, '- using fallback (not AI-generated)');
      tasks = [
        { title: 'Draft SOP', priority: 'High' as const, category: 'SOP' as const, deadlineHint: '2-3 months before deadline' },
        { title: 'Book Exam Date', priority: 'High' as const, category: 'Test' as const, deadlineHint: '3-4 months before deadline' },
        { title: 'Fill Entry Forms', priority: 'Medium' as const, category: 'Forms' as const, deadlineHint: '1-2 months before deadline' },
      ];
    }

    await prisma.applicationTask.createMany({
      data: tasks.map((t) => ({
        userId,
        universityId,
        title: t.title,
        description: null,
        priority: t.priority,
        category: t.category,
        deadlineHint: t.deadlineHint || null,
        completed: false,
        isAiGenerated: !usedFallback,
      })),
      skipDuplicates: true,
    });

    const saved = await prisma.applicationTask.findMany({
      where: { userId, universityId },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({
      tasks: saved,
      pending: saved.filter((t) => !t.completed),
      completed: saved.filter((t) => t.completed),
    });
  } catch (error: any) {
    console.error('Error generating AI application tasks:', error);
    if (error?.status === 429 || String(error?.message || '').toLowerCase().includes('rate')) {
      return res.status(429).json({ message: 'Rate limit reached. Please try again shortly.' });
    }
    return res.status(500).json({ message: 'Failed to generate tasks' });
  }
};

type AiGuidance = { sop: string[]; exams: string[]; forms: string[] };

const generateStrategyWithAi = async (opts: {
  universityName: string;
  country: string;
  targetIntakeYear?: number;
  targetIntakeSeason?: string;
}): Promise<{
  content: string;
  requiredDocuments: string[];
  timeline: Array<{ milestone: string; timeframe: string; description: string }>;
  aiGuidance: AiGuidance;
}> => {
  const model = getChatModel();
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthYear = now.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const intakeLabel = opts.targetIntakeYear
    ? `${opts.targetIntakeSeason || 'Fall'} ${opts.targetIntakeYear}`
    : 'next intake';

  const prompt = `You are an expert admissions officer. For "${opts.universityName}" in "${opts.country}", generate application guidance.

Answer: What documents does ${opts.universityName} require for applications? List those specifically. Then build a high-level timeline from today until the student's target intake: ${intakeLabel}.

Return a JSON object with this exact structure:
{
  "content": "Brief strategy text (200-300 words) covering key tips for this university.",
  "requiredDocuments": ["Document 1", "Document 2", ...],
  "timeline": [
    {"milestone": "Milestone name", "timeframe": "e.g. ${currentMonthYear}", "description": "What to do"},
    ...
  ],
  "aiGuidance": {
    "sop": ["SOP guidance 1", "SOP guidance 2", "SOP guidance 3"],
    "exams": ["Exam guidance 1", "Exam guidance 2", "Exam guidance 3"],
    "forms": ["Form guidance 1", "Form guidance 2", "Form guidance 3"]
  }
}

Rules:
- Return ONLY valid JSON. No markdown. No extra text.
- requiredDocuments: What documents does ${opts.universityName} require? List 5-10 (transcripts, test scores, passport, LOR, etc.).
- timeline: 4-6 milestones from now until ${intakeLabel}; use real month/year where possible.
- timeline MUST start from ${currentMonthYear} onward and MUST NOT include years before ${currentYear}.
- aiGuidance: 3-5 short items each for sop (Statement of Purpose), exams (IELTS/GRE etc.), forms (application forms/portal). Guidance only—no submissions.`;

  const parseJsonObject = (raw: string): any => {
    let parsed: any = null;
    try {
      parsed = JSON.parse(raw.trim());
    } catch {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          parsed = JSON.parse(jsonMatch[0]);
        } catch {
          const repaired = jsonMatch[0]
            .replace(/,(\s*[}\]])/g, '$1')
            .replace(/([{,]\s*)(\w+)(\s*):/g, '$1"$2"$3:')
            .replace(/:\s*'([^']*)'/g, ': "$1"');
          try {
            parsed = JSON.parse(repaired);
          } catch { }
        }
      }
    }
    return parsed;
  };

  const extractText = (resp: any): string => {
    let raw = '';
    if (resp?.candidates?.length) {
      for (const c of resp.candidates) {
        if (c?.content?.parts?.length) {
          for (const p of c.content.parts) {
            if (p?.text) raw += p.text;
          }
        }
      }
    }
    return raw;
  };

  const runStrategyGeneration = async (strictRetry = false): Promise<any> => {
    const retryPrompt = strictRetry
      ? `${prompt}\n\nIMPORTANT RETRY: Reply with only one VALID JSON object in the exact schema. No markdown/code fences/text outside JSON.`
      : prompt;
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: retryPrompt }] }],
      generationConfig: strictRetry
        ? ({
          maxOutputTokens: STRATEGY_MAX_OUTPUT_TOKENS,
          temperature: 0.2,
        } as any)
        : ({
          responseMimeType: 'application/json',
          maxOutputTokens: STRATEGY_MAX_OUTPUT_TOKENS,
          temperature: 0.4,
          topP: 0.8,
          topK: 40,
        } as any),
    });
    const rawText = extractText(result.response as any);
    return parseJsonObject(rawText);
  };

  const defaultGuidance: AiGuidance = {
    sop: ['Draft outline and themes', 'Get feedback from mentors', 'Finalize Statement of Purpose'],
    exams: ['Book test date', 'Prepare and take IELTS/TOEFL or GRE/GMAT', 'Send official scores'],
    forms: ['Create application portal account', 'Fill application form', 'Pay fees and submit'],
  };

  let parsed = await runStrategyGeneration(false);
  if (!parsed || typeof parsed !== 'object') {
    parsed = await runStrategyGeneration(true);
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      content: `Application Strategy for ${opts.universityName}\n\nFocus on strengthening your application materials and meeting all deadlines.`,
      requiredDocuments: ['Official Transcripts', 'Proof of English Proficiency', 'ID'],
      timeline: [
        { milestone: 'Start preparing documents', timeframe: '3-4 months before deadline', description: 'Begin gathering transcripts, test scores, etc.' },
        { milestone: 'Complete standardized tests', timeframe: '2-3 months before deadline', description: 'Take IELTS/TOEFL, GRE/GMAT if required' },
        { milestone: 'Finalize SOP and LORs', timeframe: '1-2 months before deadline', description: 'Complete Statement of Purpose and request Letters of Recommendation' },
        { milestone: 'Submit application', timeframe: '2-4 weeks before deadline', description: 'Complete online application and submit all documents' },
      ],
      aiGuidance: defaultGuidance,
    };
  }

  const ag = parsed.aiGuidance;
  const aiGuidance: AiGuidance = {
    sop: Array.isArray(ag?.sop) ? ag.sop.map((s: any) => String(s || '').trim()).filter((s: string) => s.length > 0).slice(0, 6) : defaultGuidance.sop,
    exams: Array.isArray(ag?.exams) ? ag.exams.map((s: any) => String(s || '').trim()).filter((s: string) => s.length > 0).slice(0, 6) : defaultGuidance.exams,
    forms: Array.isArray(ag?.forms) ? ag.forms.map((s: any) => String(s || '').trim()).filter((s: string) => s.length > 0).slice(0, 6) : defaultGuidance.forms,
  };

  return {
    content: String(parsed.content || '').trim() || `Application Strategy for ${opts.universityName}`,
    requiredDocuments: Array.isArray(parsed.requiredDocuments)
      ? parsed.requiredDocuments.map((d: any) => String(d || '').trim()).filter((d: string) => d.length > 0)
      : ['Official Transcripts', 'Proof of English Proficiency', 'ID'],
    timeline: Array.isArray(parsed.timeline)
      ? parsed.timeline
        .map((t: any) => ({
          milestone: String(t?.milestone || '').trim(),
          timeframe: String(t?.timeframe || '').trim(),
          description: String(t?.description || '').trim(),
        }))
        .filter((t: any) => t.milestone && t.timeframe)
        .slice(0, 6)
      : [
        { milestone: 'Start preparing documents', timeframe: '3-4 months before deadline', description: 'Begin gathering transcripts, test scores, etc.' },
        { milestone: 'Complete standardized tests', timeframe: '2-3 months before deadline', description: 'Take IELTS/TOEFL, GRE/GMAT if required' },
        { milestone: 'Finalize SOP and LORs', timeframe: '1-2 months before deadline', description: 'Complete Statement of Purpose and request Letters of Recommendation' },
        { milestone: 'Submit application', timeframe: '2-4 weeks before deadline', description: 'Complete online application and submit all documents' },
      ],
    aiGuidance,
  };
};

function extractYearFromTimeframe(timeframe: string): number | null {
  const match = String(timeframe || '').match(/\b(19|20)\d{2}\b/);
  if (!match) return null;
  const year = Number(match[0]);
  return Number.isFinite(year) ? year : null;
}

function hasStaleTimeline(
  timeline: Array<{ milestone?: string; timeframe?: string; description?: string }> | null | undefined
): boolean {
  if (!Array.isArray(timeline) || timeline.length === 0) return false;
  const currentYear = new Date().getFullYear();
  return timeline.some((t) => {
    const y = extractYearFromTimeframe(String(t?.timeframe || ''));
    return y != null && y < currentYear;
  });
}

function looksLikeFallbackStrategy(strategy: {
  content?: string | null;
  requiredDocuments?: string[] | null;
  timeline?: Array<{ milestone?: string; timeframe?: string; description?: string }> | null;
  universityName?: string | null;
}): boolean {
  const docs = Array.isArray(strategy.requiredDocuments) ? strategy.requiredDocuments : [];
  const tl = Array.isArray(strategy.timeline) ? strategy.timeline : [];
  const content = String(strategy.content || '').toLowerCase();
  const universityName = String(strategy.universityName || '').toLowerCase();

  const genericContent =
    content.includes('focus on strengthening your application materials') ||
    content.includes('application strategy for');
  const lowDocs = docs.length <= 3;
  const genericDocs = docs.every((d) => {
    const x = String(d || '').toLowerCase();
    return x.includes('transcript') || x.includes('english') || x.includes('id') || x.includes('passport');
  });
  const weakTimeline = tl.length <= 3 || tl.every((t) => /\bbefore deadline\b/i.test(String(t?.timeframe || '')));
  const genericTimelineMilestones = new Set([
    'start preparation',
    'take standardized tests',
    'draft sop and secure lors',
    'submit application',
  ]);
  const milestoneGenericCount = tl.reduce((acc, t) => {
    const key = String(t?.milestone || '').trim().toLowerCase();
    return acc + (genericTimelineMilestones.has(key) ? 1 : 0);
  }, 0);
  const mostlyGenericMilestones = tl.length > 0 && milestoneGenericCount >= Math.min(3, tl.length);

  const uniTokens = universityName
    .split(/\s+/)
    .map((x) => x.trim())
    .filter((x) => x.length >= 4 && !['university', 'college', 'institute', 'technology'].includes(x))
    .slice(0, 3);
  const contentMentionsUniversity = uniTokens.length === 0
    ? true
    : uniTokens.some((token) => content.includes(token));
  const docsText = docs.join(' ').toLowerCase();
  const docsMentionUniversity = uniTokens.length === 0
    ? true
    : uniTokens.some((token) => docsText.includes(token));
  const nonSpecificToUniversity = !contentMentionsUniversity && !docsMentionUniversity;

  return genericContent
    || (lowDocs && genericDocs)
    || weakTimeline
    || (mostlyGenericMilestones && genericDocs)
    || (nonSpecificToUniversity && genericDocs && mostlyGenericMilestones);
}

export const getUniversityStrategy = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const isLocked = await prisma.lockedUniversity.findFirst({
      where: { userId, universityId },
    });
    if (!isLocked) {
      return res.status(403).json({ message: 'Lock a university first to unlock strategy.' });
    }

    const rec = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });
    const universityName = rec?.universityName || isLocked.universityName || universityId;
    const country = rec?.country || 'Unknown';

    const cached = await prisma.universityStrategy.findFirst({
      where: { userId, universityId },
    });
    if (cached) {
      const cachedTimeline = (cached.timeline as any) || [];
      if (!hasStaleTimeline(cachedTimeline) && !looksLikeFallbackStrategy({
        content: cached.content,
        requiredDocuments: (cached.requiredDocuments as any) || [],
        timeline: cachedTimeline,
        universityName,
      })) {
        const aiGuidance = (cached as any).aiGuidance as AiGuidance | null;
        return res.json({
          strategy: cached.content,
          requiredDocuments: (cached.requiredDocuments as any) || [],
          timeline: cachedTimeline,
          aiGuidance: aiGuidance || { sop: [], exams: [], forms: [] },
          cached: true,
        });
      }
      console.log('[Strategy] Cached strategy is stale/generic, regenerating:', universityId);
    }

    const profile = await prisma.profile.findFirst({
      where: { userId },
    });
    const targetIntakeYear = profile?.targetIntakeYear;
    const targetIntakeSeason = profile?.targetIntakeSeason ?? undefined;

    const generated = await generateStrategyWithAi({
      universityName,
      country,
      targetIntakeYear: targetIntakeYear ?? undefined,
      targetIntakeSeason,
    });

    const strategyData: Prisma.UniversityStrategyCreateInput = {
      user: { connect: { id: userId } },
      universityId,
      content: generated.content,
      requiredDocuments: generated.requiredDocuments as Prisma.InputJsonValue,
      timeline: generated.timeline as Prisma.InputJsonValue,
      aiGuidance: generated.aiGuidance as Prisma.InputJsonValue,
    };
    await prisma.universityStrategy.upsert({
      where: {
        userId_universityId: {
          userId,
          universityId,
        },
      },
      create: strategyData,
      update: {
        content: generated.content,
        requiredDocuments: generated.requiredDocuments as Prisma.InputJsonValue,
        timeline: generated.timeline as Prisma.InputJsonValue,
        aiGuidance: generated.aiGuidance as Prisma.InputJsonValue,
      },
    });

    return res.json({
      strategy: generated.content,
      requiredDocuments: generated.requiredDocuments,
      timeline: generated.timeline,
      aiGuidance: generated.aiGuidance,
      cached: false,
    });
  } catch (error: any) {
    console.error('Error getting university strategy:', error);
    if (error?.status === 429 || String(error?.message || '').toLowerCase().includes('rate')) {
      return res.status(429).json({ message: 'Rate limit reached. Please try again shortly.' });
    }
    return res.status(500).json({ message: 'Failed to get university strategy' });
  }
};

/** POST refresh: force regenerate required documents, timeline, and strategy from AI (e.g. if something unexpected happened). */
export const refreshUniversityStrategy = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const isLocked = await prisma.lockedUniversity.findFirst({
      where: { userId, universityId },
    });
    if (!isLocked) {
      return res.status(403).json({ message: 'Lock a university first to refresh strategy.' });
    }

    const rec = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });
    const universityName = rec?.universityName || isLocked.universityName || universityId;
    const country = rec?.country || 'Unknown';

    const profile = await prisma.profile.findFirst({
      where: { userId },
    });
    const targetIntakeYear = profile?.targetIntakeYear;
    const targetIntakeSeason = profile?.targetIntakeSeason ?? undefined;

    const generated = await generateStrategyWithAi({
      universityName,
      country,
      targetIntakeYear: targetIntakeYear ?? undefined,
      targetIntakeSeason,
    });

    const strategyData: Prisma.UniversityStrategyCreateInput = {
      user: { connect: { id: userId } },
      universityId,
      content: generated.content,
      requiredDocuments: generated.requiredDocuments as Prisma.InputJsonValue,
      timeline: generated.timeline as Prisma.InputJsonValue,
      aiGuidance: generated.aiGuidance as Prisma.InputJsonValue,
    };
    await prisma.universityStrategy.upsert({
      where: {
        userId_universityId: {
          userId,
          universityId,
        },
      },
      create: strategyData,
      update: {
        content: generated.content,
        requiredDocuments: generated.requiredDocuments as Prisma.InputJsonValue,
        timeline: generated.timeline as Prisma.InputJsonValue,
        aiGuidance: generated.aiGuidance as Prisma.InputJsonValue,
      },
    });

    return res.json({
      strategy: generated.content,
      requiredDocuments: generated.requiredDocuments,
      timeline: generated.timeline,
      aiGuidance: generated.aiGuidance,
    });
  } catch (error: any) {
    console.error('Error refreshing university strategy:', error);
    if (error?.status === 429 || String(error?.message || '').toLowerCase().includes('rate')) {
      return res.status(429).json({ message: 'Rate limit reached. Please try again shortly.' });
    }
    return res.status(500).json({ message: 'Failed to refresh strategy' });
  }
};

/** Build profile summary string for AI prompts (same format as shortlist/counsellor). Includes exam scores when Completed. */
function buildProfileSummary(profile: {
  educationLevel: string;
  currentDegree: string;
  major: string;
  gpa?: number | null;
  intendedDegree: string;
  targetField: string;
  targetIntakeSeason?: string | null;
  targetIntakeYear?: string | number | null;
  preferredCountries: string[];
  budgetMin?: number | null;
  budgetMax?: number | null;
  budgetCurrency?: string | null;
  englishTest?: string | null;
  englishStatus?: string | null;
  englishScore?: number | null;
  gmatGre?: string | null;
  gmatGreStatus?: string | null;
  gmatGreScore?: number | null;
  sopStatus?: string | null;
  lorStatus?: string | null;
  resumeStatus?: string | null;
  workExperience?: number | null;
  researchExperience?: boolean | null;
}): string {
  const countries = Array.isArray(profile.preferredCountries) ? profile.preferredCountries.join(', ') : String(profile.preferredCountries || '');
  const year = profile.targetIntakeYear != null ? String(profile.targetIntakeYear) : '';
  const englishPart = `${profile.englishTest ?? 'N/A'}${profile.englishStatus === 'Completed' && profile.englishScore != null ? ` ${profile.englishScore}` : ''} (${profile.englishStatus ?? 'N/A'})`;
  const gmatPart = `${profile.gmatGre ?? 'N/A'}${profile.gmatGreStatus === 'Completed' && profile.gmatGreScore != null ? ` ${profile.gmatGreScore}` : ''} (${profile.gmatGreStatus ?? 'N/A'})`;
  return `Education: ${profile.educationLevel} - ${profile.currentDegree} in ${profile.major}, GPA ${profile.gpa ?? 'N/A'}; Target: ${profile.intendedDegree} in ${profile.targetField}, Intake ${profile.targetIntakeSeason ?? ''} ${year}; Countries: ${countries || 'N/A'}; Budget: ${profile.budgetMin ?? '?'}-${profile.budgetMax ?? '?'} ${profile.budgetCurrency ?? 'USD'}; Exams: ${englishPart} / ${gmatPart}; SOP: ${profile.sopStatus ?? 'N/A'}; LOR: ${profile.lorStatus ?? 'N/A'}; Resume: ${profile.resumeStatus ?? 'N/A'}; Work: ${profile.workExperience ?? 0} yrs; Research: ${profile.researchExperience ? 'Yes' : 'No'}`;
}

/** POST /api/strategy/sop/draft - Draft an SOP using profile data and AI. Body: { universityName?: string, prompt?: string }. */
export const draftSOPWithAI = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const profile = await prisma.profile.findFirst({ where: { userId } });
    if (!profile) return res.status(400).json({ message: 'Complete your profile first (Onboarding or Profile page).' });

    const body = (req.body || {}) as { universityName?: string; prompt?: string };
    const universityName = typeof body.universityName === 'string' && body.universityName.trim() ? body.universityName.trim() : 'the target program';
    const userPrompt = typeof body.prompt === 'string' && body.prompt.trim() ? body.prompt.trim() : 'draft a statement of purpose based on my profile';

    const profileSummary = buildProfileSummary(profile);
    const model = getChatModel();
    const prompt = `You are an expert admissions advisor. Using ONLY the following applicant profile, write a first-draft Statement of Purpose (SOP) for ${universityName}.

Applicant profile:
${profileSummary}

User request: ${userPrompt}

Requirements:
- Write in first person, professional tone.
- Length: 500–800 words.
- Include: brief background, why this program/university, career goals, and what you bring. Tailor to the profile and to ${universityName}.
- Output ONLY the SOP text, no headings like "Statement of Purpose", no meta-commentary.`;

    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: STRATEGY_MAX_OUTPUT_TOKENS,
        temperature: 0.7,
      } as any,
    });

    let draft = '';
    const response = result.response as any;
    if (response?.candidates?.length) {
      for (const c of response.candidates) {
        if (c?.content?.parts?.length) {
          for (const p of c.content.parts) {
            if (p?.text) draft += p.text;
          }
        }
      }
    }
    draft = draft.trim();
    if (!draft) return res.status(502).json({ message: 'AI did not return a draft. Please try again.' });

    return res.json({ draft });
  } catch (error: any) {
    console.error('Error drafting SOP:', error);
    if (error?.status === 429 || String(error?.message || '').toLowerCase().includes('rate')) {
      return res.status(429).json({ message: 'Rate limit reached. Please try again shortly.' });
    }
    return res.status(500).json({ message: 'Failed to draft SOP', error: error?.message });
  }
};

/** POST /api/strategy/sop/save-pdf - Save current draft as a formatted PDF; returns viewUrl. */
export const saveSOPAsPdf = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const body = (req.body || {}) as { draft?: string; universityName?: string; universityId?: string };
    const draft = typeof body.draft === 'string' ? body.draft : '';
    const universityName = typeof body.universityName === 'string' ? body.universityName.trim() : 'Target Program';
    const universityId = typeof body.universityId === 'string' && body.universityId.trim() ? body.universityId.trim() : 'sop';

    if (!draft.trim()) {
      return res.status(400).json({ message: 'No draft content to save. Add or generate content first.' });
    }

    let generator: typeof import('../utils/sopPdfGenerator.js');
    try {
      generator = await import('../utils/sopPdfGenerator.js');
    } catch (err) {
      console.error('SOP PDF module failed to load (is pdfkit installed?):', err);
      return res.status(503).json({
        message: 'PDF support unavailable. In the backend folder run: npm install pdfkit',
      });
    }
    const saved = await generator.generateAndSaveSOPPdf({ userId, universityId, universityName, draft });
    const viewPath = `/api/strategy/sop/pdf/${encodeURIComponent(universityId)}`;
    return res.json({
      success: true,
      viewUrl: viewPath,
      storage: saved.storage,
      signedUrl: saved.signedUrl || undefined,
    });
  } catch (error: any) {
    console.error('Error saving SOP as PDF:', error);
    return res.status(500).json({ message: 'Failed to save PDF', error: error?.message });
  }
};

/** GET /api/strategy/sop/pdf/:universityId - Serve saved SOP PDF for the authenticated user. */
export const serveSOPPdf = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID required' });

    let generator: typeof import('../utils/sopPdfGenerator.js');
    try {
      generator = await import('../utils/sopPdfGenerator.js');
    } catch (err) {
      console.error('SOP PDF module failed to load:', err);
      return res.status(503).json({
        message: 'PDF support unavailable. In the backend folder run: npm install pdfkit',
      });
    }
    if (s3DocsEnabled()) {
      try {
        const objectKey = generator.getSOPPdfObjectKey(userId, universityId);
        const bytes = await getPdfObject(objectKey);
        res.contentType('application/pdf');
        res.setHeader('Content-Disposition', 'inline; filename="statement-of-purpose.pdf"');
        return res.send(Buffer.from(bytes));
      } catch (s3Err) {
        console.warn('S3 SOP read failed, trying local fallback:', (s3Err as Error).message);
      }
    }

    const filePath = generator.getSOPPdfPath(userId, universityId);
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ message: 'No saved PDF for this university. Save as PDF first.' });
    }

    res.contentType('application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="statement-of-purpose.pdf"');
    return fs.createReadStream(filePath).pipe(res);
  } catch (error: any) {
    console.error('Error serving SOP PDF:', error);
    return res.status(500).json({ message: 'Failed to load PDF' });
  }
};

