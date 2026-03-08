import express from 'express';
import prisma from '../config/database.js';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
// Counsellor uses Bedrock through shared AI service.
import {
    getChatModelPrimary,
    getChatModelFallback,
    getChatModelPrimaryId,
    trimChatHistoryForCounsellor,
    isTransientModelError,
    isModelNotFound,
} from '../services/aiModelService.js';
import { getCanonicalUniversityName } from '../utils/universityNormalizer.js';
import { enrichOneRecommendation, profileToProfileInput } from '../utils/enrichRecommendation.js';

const router = express.Router();
const COUNSELLOR_MAX_OUTPUT_TOKENS = Number(process.env.COUNSELLOR_MAX_OUTPUT_TOKENS || 1400);

function toSlug(name: string): string {
    return name
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 64) || 'university';
}

async function normalizeUniversity(raw: string): Promise<{ canonicalName: string; slug: string }> {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) return { canonicalName: '', slug: '' };
    const [namePart, countryPart] = trimmed.split(',').map((s) => s.trim());
    const { canonicalName } = await getCanonicalUniversityName(namePart || trimmed, countryPart);
    const slug = toSlug(canonicalName || trimmed);
    return { canonicalName: canonicalName || trimmed, slug: slug || 'university' };
}

// Frontend sends 'assistant', we convert to 'model' for the shared model adapter
type ChatMessage = { role: 'user' | 'assistant' | 'model' | 'system'; content: string };

type CounsellorActionPayload = {
    reply: string;
    addTodos?: Array<{ title: string; description?: string; priority?: 'High' | 'Medium' | 'Low'; taskType?: 'profile' | 'application'; university?: string }>;
    shortlist?: Array<{ university: string }>;
    lock?: Array<{ university: string }>;
};

const buildSystemPrompt = (context: {
    profileSummary: string;
    stage: string;
    shortlist: string[];
    locked: string[];
}) => {
    return `You are an AI Study Abroad Counsellor helping students plan their journey. Chat naturally and be helpful.

Student Profile:
${context.profileSummary}

Current Stage: ${context.stage}
Shortlisted: ${context.shortlist.join(', ') || 'None yet'}
Locked: ${context.locked.join(', ') || 'None yet'}

Your Role:
- Have natural, friendly conversations about study abroad plans
- Explain profile strengths and gaps clearly
- Recommend universities (Dream/Target/Safe) with reasoning
- Suggest next steps based on their stage
- Take actions when appropriate

Response Format - ALWAYS return ONLY valid JSON:
{
  "reply": "Your natural, conversational response. Be warm, specific, and encouraging.",
  "addTodos": [optional: { "title": "Task", "description": "Details", "priority": "High|Medium|Low", "taskType": "profile|application", "university": "Full Name, Country (only for application tasks)" }],
  "shortlist": [optional: { "university": "Name, Country" }],
  "lock": [optional: { "university": "Name, Country" }]
}

Task routing: For addTodos use taskType so tasks go to the right place.
- taskType "profile": exams, LOR, SOP, resume, documents, general prep → shown on Dashboard.
- taskType "application": university-specific (e.g. "Check MIT application deadline", "Submit form for Stanford") → shown on Application Strategy page. Include "university": "Full Name, Country" matching a shortlisted/locked university.
- If omitted, taskType defaults to "profile".

Guidelines:
- Write like you're chatting naturally, not writing a report
- Use their profile details to personalize responses
- Only add todos for USER actions (exams, documents, applications) - NOT research/analysis tasks
- Explain WHY universities are Dream/Target/Safe
- If they ask to shortlist/lock, add to those arrays
- Be encouraging but honest about challenges
- Keep responses focused and helpful

Remember: Your reply should sound human and conversational!`;
};

const safeJsonParse = (text: string): CounsellorActionPayload | null => {
    try {
        return JSON.parse(text);
    } catch {
        const match = text.match(/\{[\s\S]*\}/);
        if (match) {
            try {
                return JSON.parse(match[0]);
            } catch {
                return null;
            }
        }
        return null;
    }
};

router.post('/chat', authenticateToken, async (req: AuthRequest, res) => {
    try {
        const userId = req.userId;
        const { message, history = [] }: { message: string; history?: ChatMessage[] } = req.body;

        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }
        if (!message || typeof message !== 'string') {
            return res.status(400).json({ message: 'Message is required' });
        }

        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: {
                profile: true,
                universityRecommendations: { select: { universityId: true } },
                lockedUniversities: true,
            },
        });

        if (!user || !user.profile) {
            return res.status(403).json({ message: 'Complete onboarding first', redirectTo: '/onboarding' });
        }

        const profile = user.profile;
        const stage =
            user.lockedUniversities.length > 0
                ? 'Stage 4: Preparing Applications'
                : user.universityRecommendations.length > 0
                    ? 'Stage 3: Finalizing Universities'
                    : 'Stage 2: Discovering Universities';

        const profileSummary = `Education: ${profile.educationLevel} - ${profile.currentDegree} in ${profile.major}, GPA ${profile.gpa ?? 'N/A'}; Target: ${profile.intendedDegree} in ${profile.targetField}, Intake ${profile.targetIntakeSeason ?? ''} ${profile.targetIntakeYear}; Countries: ${profile.preferredCountries.join(', ') || 'N/A'}; Budget: ${profile.budgetMin ?? '?'}-${profile.budgetMax ?? '?'} ${profile.budgetCurrency}; Exams: ${profile.englishTest ?? 'N/A'}${profile.englishStatus === 'Completed' && profile.englishScore != null ? ` ${profile.englishScore}` : ''} (${profile.englishStatus ?? 'N/A'}) / ${profile.gmatGre ?? 'N/A'}${profile.gmatGreStatus === 'Completed' && profile.gmatGreScore != null ? ` ${profile.gmatGreScore}` : ''} (${profile.gmatGreStatus ?? 'N/A'}); SOP: ${profile.sopStatus}; LOR: ${profile.lorStatus ?? 'N/A'}; Resume: ${profile.resumeStatus ?? 'N/A'}; Work: ${profile.workExperience ?? 0} yrs; Research: ${profile.researchExperience ? 'Yes' : 'No'}`;

        const systemPrompt = buildSystemPrompt({
            profileSummary,
            stage,
            shortlist: user.universityRecommendations.map((r) => r.universityId),
            locked: user.lockedUniversities.map((u) => u.universityId),
        });

        // Convert history from 'assistant' to 'model' for adapter compatibility
        const convertedHistory: Array<{ role: 'user' | 'model' | 'system'; content: string }> = history.map((h) => {
            let role: 'user' | 'model' | 'system';
            if (h.role === 'assistant') {
                role = 'model';
            } else if (h.role === 'user' || h.role === 'system') {
                role = h.role;
            } else {
                role = 'user'; // fallback for any other role
            }
            return {
                role,
                content: h.content,
            };
        });

        // Add current user message
        const fullHistory = [
            ...convertedHistory,
            { role: 'user' as const, content: message },
        ];

        // Trim to last 10 turns (20 messages); provider payload excludes system in history.
        const trimmed = trimChatHistoryForCounsellor(fullHistory);

        const modelHistory = trimmed.map((h) => ({
            role: h.role,
            parts: [{ text: h.content }],
        }));

        const genConfigBase = {
            temperature: 0.7,
            maxOutputTokens: COUNSELLOR_MAX_OUTPUT_TOKENS,
            topP: 0.8,
            topK: 40,
        };
        const primaryId = getChatModelPrimaryId();
        let modelUsed = primaryId;
        const tCounsellorStart = Date.now();
        console.log('[Counsellor] Using model:', primaryId);
        const genConfig = genConfigBase;

        let model = getChatModelPrimary();
        let result: Awaited<ReturnType<typeof model.generateContent>>;
        try {
            result = await model.generateContent({
                contents: modelHistory,
                systemInstruction: systemPrompt,
                generationConfig: genConfig,
            });
        } catch (e: any) {
            if (isTransientModelError(e) || isModelNotFound(e)) {
                const fallbackId = process.env.BEDROCK_FALLBACK_MODEL_ID || 'bedrock-fallback';
                console.warn('[Counsellor] primary model failed, using fallback:', primaryId, '→', fallbackId, e?.message);
                modelUsed = fallbackId;
                model = getChatModelFallback();
                result = await model.generateContent({
                    contents: modelHistory,
                    systemInstruction: systemPrompt,
                    generationConfig: genConfigBase,
                });
            } else {
                throw e;
            }
        }

        let rawText = '';
        const resp = result.response as any;
        if (resp?.candidates?.length) {
            for (const c of resp.candidates) {
                if (c?.content?.parts?.length) {
                    for (const p of c.content.parts) {
                        if (p?.text) rawText += p.text;
                    }
                }
            }
        }
        const parsed = safeJsonParse(rawText);
        const counsellorMs = Date.now() - tCounsellorStart;
        console.log('[Counsellor] took', (counsellorMs / 1000).toFixed(2), 's | model:', modelUsed);

        const reply = parsed?.reply || rawText || 'I am here to help.';
        const addTodosRaw = parsed?.addTodos || [];
        const shortlist = parsed?.shortlist || [];
        const lock = parsed?.lock || [];

        // Return suggested todos with taskType/university for frontend to add via add-batch (profile → dashboard, application → strategy page)
        const suggestedTodos = addTodosRaw.slice(0, 5).map((t: any, i: number) => ({
            id: `suggested-${Date.now()}-${i}`,
            title: typeof t?.title === 'string' ? t.title.trim().slice(0, 200) : '',
            description: typeof t?.description === 'string' ? t.description.slice(0, 500) : undefined,
            priority: t?.priority || 'Medium',
            taskType: t?.taskType === 'application' ? 'application' as const : 'profile' as const,
            university: typeof t?.university === 'string' ? t.university.trim() : undefined,
        })).filter((t: { title: string }) => t.title.length > 0);

        const profileForEnrich = shortlist.length > 0
            ? await prisma.profile.findFirst({ where: { userId } })
            : null;

        const shortlisted: string[] = [];
        for (const item of shortlist.slice(0, 3)) {
            const { canonicalName: uniName, slug: uniId } = await normalizeUniversity(item.university);
            if (!uniId) continue;
            const existing = await prisma.universityRecommendation.findFirst({
                where: { userId, universityId: uniId },
            });
            if (!existing) {
                const enriched = profileForEnrich
                    ? await enrichOneRecommendation(profileToProfileInput(profileForEnrich), uniName, null)
                    : null;
                await prisma.universityRecommendation.create({
                    data: enriched
                        ? {
                            userId,
                            universityId: uniId,
                            universityName: uniName,
                            category: enriched.category,
                            fitScore: enriched.fitScore,
                            whyItFits: enriched.whyItFits,
                            risks: enriched.risks,
                            acceptanceChance: enriched.acceptanceChance,
                            costLevel: enriched.costLevel,
                            costAnalysis: enriched.costAnalysis ?? null,
                            tuition: enriched.tuition,
                            livingCost: enriched.livingCost,
                            currency: enriched.currency,
                            nextSteps: enriched.nextSteps,
                        }
                        : {
                            userId,
                            universityId: uniId,
                            universityName: uniName,
                            category: 'Target',
                            fitScore: 50,
                            whyItFits: `${uniName} added from AI Counsellor. Open this card (ⓘ) and click "Generate unique details" to get fit and cost analysis.`,
                            risks: ['Review competitiveness and fit with your profile'],
                            acceptanceChance: 'Medium',
                            costLevel: 'Medium',
                        },
                });
            }
            shortlisted.push(uniId);
        }

        const locked: string[] = [];
        for (const item of lock.slice(0, 2)) {
            const { canonicalName: uniName, slug: uniId } = await normalizeUniversity(item.university);
            if (!uniId) continue;
            const existing = await prisma.lockedUniversity.findFirst({
                where: { userId, universityId: uniId },
            });
            if (!existing) {
                await prisma.lockedUniversity.create({
                    data: { userId, universityId: uniId, universityName: uniName },
                });
            }
            locked.push(uniId);
        }

        res.json({
            reply,
            actions: {
                suggestedTodos,
                shortlisted,
                locked,
            },
        });
    } catch (error: any) {
        if (error?.status === 429 || error?.message?.includes('429')) {
            console.error('Counsellor chat rate limit:', error?.message);
            return res.status(429).json({ message: 'Rate limit reached. Please try again shortly.' });
        }
        console.error('Counsellor chat error:', error);
        res.status(500).json({ message: 'Error generating response', error: error.message });
    }
});

export default router;
