import express from 'express';
import rateLimit from 'express-rate-limit';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
import { handleChat, handleChatStream } from '../controllers/chatController.js';
import prisma from '../config/database.js';
import { buildOrUpdateAIMemory } from '../utils/aiMemory.js';
import { enrichOneRecommendation, profileToProfileInput } from '../utils/enrichRecommendation.js';
import { createRoutedTask, UNIVERSITY_NOT_LOCKED } from '../utils/taskRouter.js';
import { getCanonicalUniversityName } from '../utils/universityNormalizer.js';

const router = express.Router();

function toSlug(name: string): string {
    return name
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 64) || 'university';
}

// Rate limiter: 20 requests per minute per user
// Note: Since we use authenticateToken middleware, userId will always be available
const chatRateLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minute
    max: 20, // 20 requests per window
    message: 'Too many chat requests. Please wait a moment.',
    standardHeaders: true,
    legacyHeaders: false,
    // Use userId from request (always available due to authenticateToken middleware)
    keyGenerator: (req: AuthRequest) => {
        // Since authenticateToken ensures userId exists, we can safely use it
        // This avoids IPv6 handling issues since we're not using IP as fallback
        return req.userId || 'unauthenticated';
    },
    skip: (req: AuthRequest) => {
        // Skip rate limiting if userId is not available (shouldn't happen with authenticateToken)
        return !req.userId;
    },
});

// POST /api/chat - Chat with AI Counsellor
router.post('/', authenticateToken, chatRateLimiter, handleChat);

// POST /api/chat/stream - Streaming chat with SSE (faster perceived response)
router.post('/stream', authenticateToken, chatRateLimiter, handleChatStream);

// GET /api/chat/history - Get chat history
router.get('/history', authenticateToken, async (req: AuthRequest, res: express.Response) => {
    try {
        const userId = req.userId;
        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }

        const messages = await prisma.chatMessage.findMany({
            where: { userId },
            orderBy: { createdAt: 'asc' },
            select: {
                role: true,
                content: true,
                createdAt: true,
            },
        });

        res.json({ messages });
    } catch (error: any) {
        console.error('Error fetching chat history:', error);
        res.status(500).json({ message: 'Failed to fetch chat history' });
    }
});

// DELETE /api/chat/history - Clear all chat messages
router.delete('/history', authenticateToken, async (req: AuthRequest, res: express.Response) => {
    try {
        const userId = req.userId;
        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }

        await prisma.chatMessage.deleteMany({
            where: { userId },
        });

        res.json({ success: true, message: 'Chat history cleared successfully' });
    } catch (error: any) {
        console.error('Error clearing chat history:', error);
        res.status(500).json({ message: 'Failed to clear chat history' });
    }
});

// POST /api/chat/confirm-action - Confirm and execute an action
router.post('/confirm-action', authenticateToken, async (req: AuthRequest, res: express.Response) => {
    try {
        const userId = req.userId;
        const { actionType, data } = req.body; // actionType: 'addTodo' | 'shortlist' | 'lock'

        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }

        if (!actionType || !data) {
            return res.status(400).json({ message: 'Action type and data are required' });
        }

        /** Fetch profile when we may need to create a recommendation (shortlist/lock). */
        let profileForEnrich: Awaited<ReturnType<typeof prisma.profile.findFirst>> = null;
        if (actionType === 'shortlist' || actionType === 'lock') {
            profileForEnrich = await prisma.profile.findFirst({ where: { userId } });
        }

        /** Ensure UniversityRecommendation exists with full data (common gate); create with enriched data if not. */
        const ensureRecommendationExists = async (universityId: string, universityName: unknown): Promise<{ id: string; universityName: string }> => {
            const rec = await prisma.universityRecommendation.findFirst({
                where: { userId, universityId },
                select: { id: true, universityName: true },
            });
            if (rec) return { id: rec.id, universityName: rec.universityName };
            const name = typeof universityName === 'string' && universityName.trim()
                ? universityName.trim().split(',')[0].trim()
                : universityId;
            const country = typeof universityName === 'string' && String(universityName).includes(',')
                ? String(universityName).split(',')[1].trim()
                : null;
            const enriched = profileForEnrich
                ? await enrichOneRecommendation(profileToProfileInput(profileForEnrich), name, country)
                : null;
            try {
                const created = await prisma.universityRecommendation.create({
                    data: enriched
                        ? {
                            userId,
                            universityId,
                            universityName: name,
                            country,
                            category: enriched.category,
                            fitScore: enriched.fitScore,
                            whyItFits: enriched.whyItFits,
                            risks: enriched.risks,
                            acceptanceChance: enriched.acceptanceChance,
                            costLevel: enriched.costLevel,
                            costAnalysis: enriched.costAnalysis,
                            tuition: enriched.tuition,
                            livingCost: enriched.livingCost,
                            currency: enriched.currency,
                            nextSteps: enriched.nextSteps,
                        }
                        : {
                            userId,
                            universityId,
                            universityName: name,
                            country,
                            category: 'Target',
                            fitScore: 50,
                            whyItFits: `${name} is on your shortlist. Open this card (ⓘ) and click "Generate unique details" to get AI-generated fit and cost analysis.`,
                            risks: ['Review competitiveness and fit with your profile'],
                            acceptanceChance: 'Medium',
                            costLevel: 'Medium',
                            costAnalysis: 'Costs to be confirmed; check program page.',
                        },
                });
                return { id: created.id, universityName: created.universityName };
            } catch (err: any) {
                if (err?.code === 'P2002') {
                    const existing = await prisma.universityRecommendation.findFirst({
                        where: { userId, universityId },
                        select: { id: true, universityName: true },
                    });
                    if (existing) return { id: existing.id, universityName: existing.universityName };
                }
                throw err;
            }
        };

        if (actionType === 'addTodo') {
            const { title, description, taskType, university } = data;
            if (!title || typeof title !== 'string') {
                return res.status(400).json({ message: 'Todo title is required' });
            }
            try {
                const result = await createRoutedTask(userId, {
                    title: title.trim(),
                    description: description ?? undefined,
                    taskType: taskType === 'application' ? 'application' : 'profile',
                    university: typeof university === 'string' ? university : undefined,
                    priority: data.priority,
                }, { isAiGenerated: true });
                if (result) {
                    buildOrUpdateAIMemory(userId).catch(console.error);
                    const where = result.kind === 'profile' ? 'dashboard' : 'application strategy';
                    const payload: { success: true; message: string; taskKind: string; standardizedName?: string } = { success: true, message: `Task added to ${where}`, taskKind: result.kind };
                    if (result.kind === 'application' && result.standardizedName) payload.standardizedName = result.standardizedName;
                    res.json(payload);
                } else {
                    res.json({ success: true, message: 'Task already exists' });
                }
            } catch (err: any) {
                if (err?.message === UNIVERSITY_NOT_LOCKED) {
                    return res.status(400).json({
                        message: "That university isn't in your locked list. Please add it from the Shortlist page first, then you can add tasks here.",
                    });
                }
                throw err;
            }
        } else if (actionType === 'shortlist') {
            const raw = (data.universityName || data.universityId || '').trim();
            const [namePart, countryPart] = raw.split(',').map((s: string) => s.trim());
            const { canonicalName } = await getCanonicalUniversityName(namePart || raw, countryPart);
            const universityId = toSlug(canonicalName || raw);
            const universityName = canonicalName || raw;
            const rec = await ensureRecommendationExists(universityId, universityName);
            // Shortlist = recommendation exists; no separate table
            buildOrUpdateAIMemory(userId).catch(console.error);
            res.json({ success: true, message: 'University shortlisted successfully' });
        } else if (actionType === 'lock') {
            const raw = (data.universityName || data.universityId || '').trim();
            const [namePart, countryPart] = raw.split(',').map((s: string) => s.trim());
            const { canonicalName } = await getCanonicalUniversityName(namePart || raw, countryPart);
            const universityId = toSlug(canonicalName || raw);
            const universityName = canonicalName || raw;
            const rec = await ensureRecommendationExists(universityId, universityName);
            const existing = await prisma.lockedUniversity.findFirst({
                where: { userId, universityId },
            });
            if (!existing) {
                await prisma.lockedUniversity.create({
                    data: { userId, universityId, universityName: rec.universityName },
                });
                buildOrUpdateAIMemory(userId).catch(console.error);
                res.json({ success: true, message: 'University locked successfully' });
            } else {
                res.json({ success: true, message: 'University already locked' });
            }
        } else {
            res.status(400).json({ message: 'Invalid action type' });
        }
    } catch (error: any) {
        console.error('Error confirming action:', error);
        res.status(500).json({ message: 'Failed to confirm action' });
    }
});

export default router;
