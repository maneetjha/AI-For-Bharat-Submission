import express from 'express';
import prisma from '../config/database.js';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
import {
  getLockedUniversities,
  setApplicationSubmitted,
  getUniversityTasks,
  getUniversityStrategy,
  refreshUniversityStrategy,
  updateTaskCompletion,
  createApplicationTask,
  generateAiApplicationTasks,
  deleteApplicationTask,
  draftSOPWithAI,
  saveSOPAsPdf,
  serveSOPPdf,
} from '../controllers/strategyController.js';
import {
  getApplicationWorkspace,
  saveApplicationSop,
  saveApplicationResume,
  getApplicationChecklist,
  saveApplicationChecklist,
  listInterviewSessions,
  createInterviewSession,
  updateInterviewSession,
  saveResumeAsPdf,
  serveResumePdf,
} from '../controllers/applicationHubController.js';
import { buildOrUpdateAIMemory } from '../utils/aiMemory.js';

const router = express.Router();

const isRetryableUnlockError = (error: any): boolean => {
  const message = String(error?.message || '').toLowerCase();
  return (
    error?.code === 'P2028' || // Transaction context lost
    error?.code === 'P2024' ||
    error?.code === 'P1017' ||
    error?.code === 'P1001' ||
    message.includes('transaction not found') ||
    message.includes('server has closed the connection') ||
    message.includes("can't reach database server") ||
    message.includes('timed out fetching a new connection from the connection pool')
  );
};

const cleanupUniversityData = async (db: any, userId: string, universityId: string) => {
  await db.lockedUniversity.deleteMany({
    where: { userId, universityId },
  });
  await db.applicationTask.deleteMany({
    where: { userId, universityId },
  });
  await db.universityStrategy.deleteMany({
    where: { userId, universityId },
  });
  await (db as any).applicationSopDraft.deleteMany({
    where: { userId, universityId },
  });
  await (db as any).applicationResume.deleteMany({
    where: { userId, universityId },
  });
  await (db as any).applicationChecklistItem.deleteMany({
    where: { userId, universityId },
  });
  await (db as any).applicationInterviewSession.deleteMany({
    where: { userId, universityId },
  });
  await (db as any).applicationDocument.deleteMany({
    where: { userId, universityId },
  });
};

// Locked universities (multi-lock)
router.get('/locked', authenticateToken, getLockedUniversities);
router.patch('/locked/submitted', authenticateToken, setApplicationSubmitted);

// Unlock university
router.post('/unlock', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { universityId } = req.body;

    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    try {
      await prisma.$transaction(async (tx) => {
        await cleanupUniversityData(tx, userId, universityId);
      });
    } catch (txError: any) {
      if (!isRetryableUnlockError(txError)) throw txError;

      console.warn('[Strategy unlock] Transaction failed, retrying cleanup without transaction:', txError?.code || txError?.message);
      await prisma.$connect().catch(() => {
        // ignore connect failure here; cleanup call below will surface if still unavailable
      });
      await cleanupUniversityData(prisma as any, userId, universityId);
    }

    // Update AI Memory (async, don't wait)
    buildOrUpdateAIMemory(userId).catch(console.error);

    res.json({ success: true, message: 'University unlocked successfully' });
  } catch (error: any) {
    console.error('Error unlocking university:', error);
    if (isRetryableUnlockError(error)) {
      return res.status(503).json({ message: 'Database is waking up. Please retry in a few seconds.' });
    }
    res.status(500).json({ message: 'Failed to unlock university' });
  }
});

// SOP draft: send profile + prompt, get AI-generated SOP (must be before :universityId routes)
router.post('/sop/draft', authenticateToken, async (req: AuthRequest, res) => draftSOPWithAI(req, res));
router.post('/sop/save-pdf', authenticateToken, async (req: AuthRequest, res) => saveSOPAsPdf(req, res));
router.get('/sop/pdf/:universityId', authenticateToken, async (req: AuthRequest, res) => serveSOPPdf(req, res));
router.post('/:universityId/resume/save-pdf', authenticateToken, async (req: AuthRequest, res) => saveResumeAsPdf(req, res));
router.get('/resume/pdf/:universityId', authenticateToken, async (req: AuthRequest, res) => serveResumePdf(req, res));

// Application Hub V2 persistence endpoints (workspace + SOP/Resume/Checklist/Interview sessions)
router.get('/:universityId/workspace', authenticateToken, async (req: AuthRequest, res) => getApplicationWorkspace(req, res));
router.put('/:universityId/sop', authenticateToken, async (req: AuthRequest, res) => saveApplicationSop(req, res));
router.put('/:universityId/resume', authenticateToken, async (req: AuthRequest, res) => saveApplicationResume(req, res));
router.get('/:universityId/checklist', authenticateToken, async (req: AuthRequest, res) => getApplicationChecklist(req, res));
router.put('/:universityId/checklist', authenticateToken, async (req: AuthRequest, res) => saveApplicationChecklist(req, res));
router.get('/:universityId/interviews', authenticateToken, async (req: AuthRequest, res) => listInterviewSessions(req, res));
router.post('/:universityId/interviews', authenticateToken, async (req: AuthRequest, res) => createInterviewSession(req, res));
router.patch('/:universityId/interviews/:sessionId', authenticateToken, async (req: AuthRequest, res) => updateInterviewSession(req, res));

// Tasks (on-demand, cached). More specific route first.
router.get('/:universityId/tasks', authenticateToken, getUniversityTasks);
router.post('/:universityId/tasks/generate-ai', authenticateToken, async (req: AuthRequest, res) => generateAiApplicationTasks(req, res));
router.post('/:universityId/tasks', authenticateToken, async (req: AuthRequest, res) => createApplicationTask(req, res));
router.patch('/tasks/:taskId', authenticateToken, async (req: AuthRequest, res) => updateTaskCompletion(req, res));
router.delete('/tasks/:taskId', authenticateToken, async (req: AuthRequest, res) => deleteApplicationTask(req, res));

// Strategy (on-demand, cached). Refresh forces AI regeneration of required documents + timeline.
router.get('/:universityId/strategy', authenticateToken, getUniversityStrategy);
router.post('/:universityId/strategy/refresh', authenticateToken, refreshUniversityStrategy);

export default router;

