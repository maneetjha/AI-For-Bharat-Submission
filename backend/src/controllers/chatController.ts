import { Request, Response } from 'express';
import type { AuthRequest } from '../middleware/auth.js';
import prisma from '../config/database.js';
import {
    getChatModelPrimary,
    getChatModelFallback,
    getChatModelPrimaryId,
    getGroundingTools,
    summarizeHistory,
    trimChatHistory,
    isTransientModelError,
    isModelNotFound,
} from '../services/aiModelService.js';
import { getAIMemory, buildOrUpdateAIMemory } from '../utils/aiMemory.js';
import { getCanonicalUniversityName } from '../utils/universityNormalizer.js';

type ChatMessage = { role: 'user' | 'model' | 'assistant'; content: string };

type UniversityRecommendation = {
    university: string;
    category: 'Dream' | 'Target' | 'Safe';
    fitScore: number;
    whyItFits: string;
    risks: string[];
    acceptanceChance: 'Low' | 'Medium' | 'High';
    costLevel: 'Low' | 'Medium' | 'High';
    costAnalysis?: string;
    tuition?: number;
    livingCost?: number;
    currency?: string;
    nextSteps?: string;
};

type CounsellorActionPayload = {
    reply: string;
    thoughtProcess?: string;
    followUp?: string;
    followUpPrompt?: string;
    showRecommendationCards?: boolean;
    recommendations?: UniversityRecommendation[];
    addTodos?: Array<string | { title: string; description?: string; priority?: 'High' | 'Medium' | 'Low'; taskType?: 'profile' | 'application'; university?: string }>;
    shortlist?: Array<{ university: string }>;
    lock?: Array<{ university: string }>;
};

const CHAT_MAX_OUTPUT_TOKENS = Number(process.env.CHAT_MAX_OUTPUT_TOKENS || 1400);
const SEARCH_MAX_OUTPUT_TOKENS = Number(process.env.SEARCH_MAX_OUTPUT_TOKENS || 900);
const HISTORY_SUMMARY_THRESHOLD = Number(process.env.CHAT_HISTORY_SUMMARY_THRESHOLD || 6);
const MAX_RECENT_HISTORY_MESSAGES = Number(process.env.CHAT_MAX_RECENT_HISTORY || 4);

function normalizeAssistantReply(reply: string): string {
    const text = String(reply || '').trim();
    if (!text) return 'I had trouble generating a response. Please try again.';
    const lower = text.toLowerCase();
    const hasGenericFailure = isGenericFailureText(lower);
    if (hasGenericFailure) {
        return 'I had trouble generating a response just now. Please try again in a moment.';
    }
    return text;
}

function isGenericFailureText(input: string): boolean {
    const lower = String(input || '').toLowerCase();
    return lower.includes('error generating response') ||
        lower.includes('failed to generate response') ||
        lower.includes('something went wrong') ||
        lower.includes('internal server error');
}

function sanitizeHistoryEntries(
    entries: Array<{ role: 'user' | 'model'; content: string }>
): Array<{ role: 'user' | 'model'; content: string }> {
    return entries.filter((m) => !isGenericFailureText(m.content));
}

async function generateLastResortReply(userMessage: string): Promise<string> {
    try {
        const model = getChatModelFallback();
        const result = await model.generateContent({
            contents: [{ role: 'user', parts: [{ text: userMessage }] }],
            systemInstruction: 'You are an AI study-abroad counsellor. Reply in plain concise text with one practical next step.',
            generationConfig: { maxOutputTokens: 500, temperature: 0.4 } as any,
        });
        const text = result.response?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const normalized = normalizeAssistantReply(text);
        if (!isGenericFailureText(normalized)) return normalized;
    } catch {
        // ignore and return fixed fallback
    }
    return 'I had trouble generating a response just now. Please try again in a moment.';
}

/** Shared JSON schema and rules for counsellor prompts (single source of truth) */
const COUNSELLOR_JSON_SCHEMA_AND_RULES = `
When the user says "the one you recommended", "the one we shortlisted", "the university you just mentioned", or similar, they mean one of the universities already in their Shortlisted or Locked list. Never say you "haven't recommended" those—they came from you or onboarding. Use Locked as the primary (main application); if none locked, use Shortlisted. Name the university and help (e.g. deadlines, next steps). For deadlines: you cannot look up live dates; give typical guidance (e.g. "Fall deadlines often Jan–Feb; check the program page") and add a todo like "Check [University] application deadline for [intake]."

When recommending universities, provide structured recommendations:
- Categorize as Dream (competitive/reach), Target (realistic match), or Safe (high acceptance)
- Explain WHY each fits the student's profile (academics, budget, goals, etc.)
- Identify KEY RISKS for each (competition, costs, requirements)
- Provide fit score (0-100) based on profile match
- Include acceptance chance (Low/Medium/High) and cost level (Low/Medium/High)
- Suggest next steps for each university

Hard limits to avoid truncation:
- When suggesting new options: AT MOST 3 recommendations. When adding to shortlist/lock: include each added university in recommendations (up to 6 so multiple can be added with full data).
- Keep each text field under 240 characters
- Keep reply under 400 characters for short answers. Exception: when the user asks for fit analysis (e.g. "analyze my fit", "university fit", "review my shortlist"), the reply can be up to 1200 characters so you can list EVERY shortlisted/locked university by name with a brief fit note (Dream/Target/Safe and why). Do not truncate—include all universities they have.
- thoughtProcess: 1-3 short sentences on what you checked or reasoned (e.g. "Checked latest deadlines; compared costs.")

Response Format (JSON only):
{
  "thoughtProcess": "Optional 1-3 sentences: what you looked up or reasoned.",
  "reply": "Your conversational, warm response. Mention universities naturally.",
  "followUp": "Optional. One short sentence offering the next step, e.g. 'Would you like me to add this deadline to your todos? Just say yes.' (max 120 chars).",
  "followUpPrompt": "Optional. The one-word or short phrase the user can say, e.g. 'yes', 'add it', 'look up fees'. Only if followUp is set.",
  "showRecommendationCards": true or false,
  "recommendations": [
    {
      "university": "Full Name, Country",
      "category": "Dream|Target|Safe",
      "fitScore": 0-100,
      "whyItFits": "Why this university fits (<=240 chars)",
      "risks": ["risk1", "risk2"],
      "acceptanceChance": "Low|Medium|High",
      "costLevel": "Low|Medium|High",
      "costAnalysis": "Cost in brief (<=240 chars)",
      "tuition": 0,
      "livingCost": 0,
      "currency": "USD|CAD|etc",
      "nextSteps": "What student should do next (<=240 chars)"
    }
  ],
  "addTodos": [{"title": "One sentence only", "taskType": "profile|application", "university": "Full Name, Country (only for application)"}],
  "shortlist": [],
  "lock": []
}

When to use "reply" vs "addTodos":
- Put advice, breakdowns, and lists IN THE REPLY as formatted text (use bullet points or numbered lists in the reply text). Examples: SOP sections, "what to include in your essay", tips, step-by-step guidance. Do NOT put every advice bullet into addTodos.
- Use "addTodos" ONLY for concrete actionable tasks the user might add to their dashboard or university task list (e.g. "Book IELTS test", "Request LOR from Professor X", "Check MIT application deadline"). Not for descriptive advice points like "Outline your academic journey".
- When you do include addTodos, the reply MUST list exactly those tasks as a numbered list in the same order: "1. [exact first addTodo title]", "2. [exact second addTodo title]", etc. No extra items in the reply that are not in addTodos; no missing items. Same count, same order, same wording. Then add: "To add any of these to your dashboard or university task list, say e.g. 'Add todo 1 to my dashboard' or 'Add todo 2 to [University] tasks'."
- In the reply, use clear bullet points or numbered lists (e.g. "• Point one" or "1. First step") so the message is easy to read. For addTodos always use numbers (1. 2. 3.) so the user can say "Add 1" or "Add 2".

Task routing for addTodos: Use taskType so tasks go to the right place.
- taskType "profile": exams, LOR, SOP, resume, documents, general prep → Dashboard.
- taskType "application": university-specific (e.g. "Check MIT deadline", "Submit form for Stanford") → Application Strategy page. Include "university": "Full Name, Country" matching a shortlisted/locked university.
- If omitted, default to "profile".

Rules:
- Complete JSON only. addTodos: each item must have "title" (ONE sentence only, max 15 words). No long description. Only add real tasks to addTodos, not every bullet of advice.
- Recommendations: Only suggest shortlist for new recommendations; never suggest lock. Invite them to shortlist. Leave "lock" array empty when giving new suggestions.
- SHORTLIST/LOCK REQUIRE FULL DATA: When you add any university to "shortlist" or "lock", you MUST also include that SAME university in the "recommendations" array with FULL details (category, fitScore, whyItFits, risks, acceptanceChance, costLevel, costAnalysis, tuition, livingCost, currency, nextSteps). Use the exact same "Full Name, Country" string in both shortlist and recommendations (e.g. "Massachusetts Institute of Technology, US") so the app can match and show full details. Do not add to shortlist or lock without a matching recommendation with complete data.
- SHORTLIST ONLY WHAT THE USER ASKED FOR: Put in the "shortlist" array ONLY the universities the user explicitly asked to add. (1) If the user named ONE university (e.g. "shortlist Arizona State", "add Simon Fraser to my shortlist", "shortlist ASU"), put ONLY that one in shortlist—never put all recommendations. (2) If the user said "shortlist all", "add all", "add all of them", or "add all from the last message", then put ALL universities from your current or previous recommendation list into shortlist. Never add every recommended university when the user named one or a few.
- When you add universities to shortlist (or lock), in your reply say they were shortlisted successfully and that the user can go to the University shortlist page to review and decide. Keep it brief (e.g. "Shortlisted successfully. Go to your University shortlist page to review and decide."). Set showRecommendationCards to false when adding to shortlist—the message is enough.

WHEN TO SHOW UNIVERSITY RECOMMENDATION CARDS (intelligent decision):
- Show recommendation cards ONLY when you are suggesting NEW universities the user might want to ADD (e.g. "find more options", "suggest universities", "any other options", "here are more options"). In those cases: set showRecommendationCards to true AND populate "recommendations" with full data (up to 3). The UI will show cards with "Add to Shortlist" per university.
- Do NOT show recommendation cards when the user is asking about their EXISTING shortlist or fit. For these, reply in TEXT ONLY: set showRecommendationCards to false and leave "recommendations" as an empty array []. Put your full analysis in the "reply" field with clear bullet points or paragraphs. Examples that must be text-only (no cards):
  • "Analyze my university fit" / "university fit" / "analyze my fit" → Analyze their shortlisted (and locked) universities in the reply text only. List EVERY university by name with Dream/Target/Safe and a brief why. No recommendations array. Reply can be longer (up to 1200 chars) so all universities are included.
  • "Fit of my shortlist" / "review my shortlist" / "how do my shortlisted universities fit" → Same: text-only analysis; include every shortlisted university by name. Do not summarize as "3 categories"—name each university.
  • Deadlines, application advice, next steps for existing universities → Text only.
  • After you have just added universities to shortlist → Confirmation message only, no cards.
- Summary: Use recommendation cards only for "here are NEW options to consider adding"; use text-only reply for "here is analysis/advice about what you already have".
- Follow-up: After helpful replies (e.g. after deadline lookup, after recommendations, after adding todos), add followUp when it makes sense. End with 'Just say X' or 'Just give me a word.' Set followUpPrompt to that word/phrase (e.g. 'yes', 'add it'). Keep followUp under 120 chars. Omit if no natural next step.
- Be concise. Be honest about risks`;

// Build system prompt from AI Memory (token-efficient)
const buildSystemPromptFromMemory = (memory: {
    condensedProfile: string;
    currentStage: string;
    shortlistedUnis: string[];
    lockedUnis: string[];
    keyPreferences: any;
}): string => {
    const lockedContext = memory.lockedUnis.length > 0
        ? `Primary Target(s): ${memory.lockedUnis.join(', ')}. Focus strategy on these universities.`
        : 'No university locked yet.';

    const prefs = memory.keyPreferences || {};
    const countries = prefs.countries?.length > 0 ? prefs.countries.join('/') : 'Any';
    const budget = prefs.budgetRange || 'Not specified';

    return `You are an AI Study Abroad Counsellor. Return ONLY valid JSON.

Student: ${memory.condensedProfile}
Stage: ${memory.currentStage}
Countries: ${countries} | Budget: ${budget}
STRICT GEOGRAPHY: If Countries is not "Any", you MUST recommend ONLY universities located in those Countries. Do not recommend universities from any other country. Every "university" field in "recommendations" must end with ", " followed by one of these exact country names from Countries.
Shortlisted: ${memory.shortlistedUnis.length > 0 ? memory.shortlistedUnis.join('; ') : 'None'}
Locked (Active Applications): ${memory.lockedUnis.length > 0 ? memory.lockedUnis.join('; ') : 'None'}
${lockedContext}

IMPORTANT: 
- When asked about shortlisted universities, list ALL: ${memory.shortlistedUnis.join(', ') || 'None'}
- When asked about locked/active applications, list ALL: ${memory.lockedUnis.join(', ') || 'None'}
- If the user asks to "track the deadline" (or similar) for "the one you recommended" or "the one we shortlisted", treat that as their shortlisted/locked list. Prefer the LOCKED university as the one they mean; if none, pick from shortlist. In your reply, name that university and give typical deadline guidance; add an addTodo like "Check [University] application deadline for [intake]."
${COUNSELLOR_JSON_SCHEMA_AND_RULES}`;
};

// Fallback: Build system prompt from full context (used when memory doesn't exist)
const buildSystemPrompt = (context: {
    profileSummary: string;
    stage: string;
    shortlist: string[];
    locked: string[];
    lockedUniversityName?: string | null;
}): string => {
    // Truncate profile summary if too long
    const shortProfile = context.profileSummary.length > 200
        ? context.profileSummary.substring(0, 200) + '...'
        : context.profileSummary;

    const lockedContext = context.lockedUniversityName
        ? `Primary Target: ${context.lockedUniversityName}. Focus strategy on this university.`
        : 'No university locked yet.';

    return `You are an AI Study Abroad Counsellor. Return ONLY valid JSON.

Student Profile: ${shortProfile}
Current Stage: ${context.stage}
Already Shortlisted Universities: ${context.shortlist.length > 0 ? context.shortlist.join('; ') : 'None yet'}
${lockedContext}

STRICT GEOGRAPHY: When you recommend NEW universities (i.e. when you populate the "recommendations" array), you MUST recommend ONLY from the student's preferred countries as listed in the Student Profile (e.g. the \"Countries:\" part). Do not recommend universities from any other country. Every "university" field must end with ", Country" where Country matches one of the student's preferred countries.

IMPORTANT: When asked about shortlisted universities, list ALL of them: ${context.shortlist.join(', ') || 'None'}
- If the user asks to "track the deadline" for "the one you recommended" or "the one we shortlisted", use their locked university first, else shortlist; name it and give deadline guidance; add an addTodo to check that university's deadline.
${COUNSELLOR_JSON_SCHEMA_AND_RULES}`;
};

// Enhanced JSON parsing with multiple extraction strategies
const safeJsonParse = (text: string): CounsellorActionPayload | null => {
    if (!text || typeof text !== 'string') {
        return null;
    }

    let cleaned = text.trim();

    // Strategy 1: Remove markdown code blocks
    cleaned = cleaned.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();

    // Helper: extract the longest balanced JSON object from text
    const extractBalancedJson = (input: string): string | null => {
        const start = input.indexOf('{');
        if (start === -1) return null;
        let depth = 0;
        let inString = false;
        for (let i = start; i < input.length; i++) {
            const char = input[i];
            if (char === '"' && input[i - 1] !== '\\') inString = !inString;
            if (inString) continue;
            if (char === '{') depth++;
            if (char === '}') depth--;
            if (depth === 0) {
                return input.slice(start, i + 1);
            }
        }
        return null; // no balanced ending found
    };

    const tryParse = (candidate: string | null): CounsellorActionPayload | null => {
        if (!candidate) return null;
        try {
            const parsed = JSON.parse(candidate);
            if (parsed && typeof parsed.reply === 'string') {
                // Ensure recommendations is an array
                let recommendations = [];
                if (Array.isArray(parsed.recommendations)) {
                    recommendations = parsed.recommendations;
                } else if (parsed.recommendations && typeof parsed.recommendations === 'object') {
                    // Handle case where recommendations might be an object instead of array
                    recommendations = Object.values(parsed.recommendations);
                }

                return {
                    reply: parsed.reply.trim() || 'I understand. How can I help you further?',
                    thoughtProcess: typeof parsed.thoughtProcess === 'string' ? parsed.thoughtProcess.trim() : undefined,
                    followUp: typeof parsed.followUp === 'string' ? parsed.followUp.trim().slice(0, 160) : undefined,
                    followUpPrompt: typeof parsed.followUpPrompt === 'string' ? parsed.followUpPrompt.trim().slice(0, 40) : undefined,
                    recommendations: recommendations,
                    addTodos: Array.isArray(parsed.addTodos) ? parsed.addTodos : [],
                    shortlist: Array.isArray(parsed.shortlist) ? parsed.shortlist : [],
                    lock: Array.isArray(parsed.lock) ? parsed.lock : [],
                };
            }
        } catch (err) {
            // Log parsing errors for debugging
            if (candidate.length < 500) {
                console.warn('⚠️  JSON parse error:', err instanceof Error ? err.message : String(err));
            }
            return null;
        }
        return null;
    };

    // Strategy 2: Direct parse
    const direct = tryParse(cleaned);
    if (direct) return direct;

    // Strategy 2b: Repair truncated JSON (e.g. MAX_TOKENS cut off mid-string → Unterminated string)
    if (cleaned.startsWith('{') && !cleaned.trimEnd().endsWith('}')) {
        const openBraces = (cleaned.match(/\{/g) || []).length;
        const closeBraces = (cleaned.match(/\}/g) || []).length;
        const missingBraces = Math.max(0, openBraces - closeBraces);
        let repaired = cleaned.trimEnd();
        // If we ended inside a string (odd number of unescaped " in tail), close it
        const lastBrace = repaired.lastIndexOf('}');
        const tail = lastBrace >= 0 ? repaired.slice(lastBrace + 1) : repaired;
        const quoteCount = (tail.match(/"/g) || []).length - (tail.match(/\\"/g) || []).length;
        if (quoteCount % 2 !== 0) repaired += '"';
        repaired += '}'.repeat(missingBraces);
        let repairedResult = tryParse(repaired);
        if (repairedResult) {
            console.warn('⚠️  Repaired truncated JSON (unterminated string or missing braces)');
            return repairedResult;
        }
        // Repaired JSON may have thoughtProcess but no reply (truncated before reply)
        try {
            const partial = JSON.parse(repaired);
            if (partial && typeof partial === 'object') {
                const reply = typeof partial.reply === 'string' ? partial.reply.trim()
                    : typeof partial.thoughtProcess === 'string' ? partial.thoughtProcess.trim() + ' [Response was cut off; you can continue the conversation.]'
                    : 'My response was cut off. Please try again or ask in a shorter way.';
                console.warn('⚠️  Repaired truncated JSON (used partial reply)');
                return {
                    reply: reply || 'I had trouble completing that. Please try again.',
                    thoughtProcess: typeof partial.thoughtProcess === 'string' ? partial.thoughtProcess.trim() : undefined,
                    followUp: undefined,
                    followUpPrompt: undefined,
                    recommendations: Array.isArray(partial.recommendations) ? partial.recommendations : [],
                    addTodos: Array.isArray(partial.addTodos) ? partial.addTodos : [],
                    shortlist: Array.isArray(partial.shortlist) ? partial.shortlist : [],
                    lock: Array.isArray(partial.lock) ? partial.lock : [],
                };
            }
        } catch (_) {
            // ignore
        }
    }

    // Strategy 3: Balanced JSON extraction
    const balanced = tryParse(extractBalancedJson(cleaned));
    if (balanced) {
        console.warn('⚠️  Extracted balanced JSON from mixed content');
        return balanced;
    }

    // Strategy 4: Try to fix missing closing braces and extract partial recommendations
    if (cleaned.startsWith('{') && !cleaned.endsWith('}')) {
        const openBraces = (cleaned.match(/\{/g) || []).length;
        const closeBraces = (cleaned.match(/\}/g) || []).length;
        const missingBraces = openBraces - closeBraces;

        if (missingBraces > 0) {
            let completed = cleaned;

            // Close any open string
            if (completed.match(/"[^"]*$/)) {
                completed = completed.replace(/("[^"]*)$/, '$1"');
            }

            // Try to extract recommendations array even if incomplete
            const recommendationsMatch = completed.match(/"recommendations"\s*:\s*\[([\s\S]*)/);
            if (recommendationsMatch) {
                // Try to extract complete recommendation objects from the array
                const recsText = recommendationsMatch[1];
                const recObjects: any[] = [];

                // Find all complete recommendation objects (balanced braces)
                let recStart = recsText.indexOf('{');
                while (recStart !== -1) {
                    let depth = 0;
                    let inString = false;
                    let i = recStart;
                    for (; i < recsText.length; i++) {
                        const char = recsText[i];
                        if (char === '"' && recsText[i - 1] !== '\\') inString = !inString;
                        if (inString) continue;
                        if (char === '{') depth++;
                        if (char === '}') depth--;
                        if (depth === 0) {
                            // Found complete object
                            try {
                                const recJson = recsText.slice(recStart, i + 1);
                                const recParsed = JSON.parse(recJson);
                                recObjects.push(recParsed);
                            } catch (e) {
                                // Skip malformed object
                            }
                            break;
                        }
                    }
                    recStart = recsText.indexOf('{', i + 1);
                }

                // If we found any complete recommendations, use them
                if (recObjects.length > 0) {
                    // Reconstruct JSON with complete recommendations
                    const beforeRecs = completed.substring(0, completed.indexOf('"recommendations"'));
                    const afterRecs = completed.substring(completed.indexOf('"recommendations"'));
                    const recsArray = JSON.stringify(recObjects);
                    completed = beforeRecs + `"recommendations": ${recsArray}`;

                    // Close remaining braces
                    completed += '\n' + '}'.repeat(missingBraces);

                    const fixed = tryParse(completed);
                    if (fixed) {
                        console.warn(`⚠️  Extracted ${recObjects.length} complete recommendations from incomplete JSON`);
                        return fixed;
                    }
                }
            }

            // Fallback: just close braces
            completed += '\n' + '}'.repeat(missingBraces);
            const fixed = tryParse(completed);
            if (fixed) {
                console.warn('⚠️  Completed incomplete JSON response');
                return fixed;
            }
        }
    }

    // Strategy 5: Last resort - extract reply text if present
    const replyMatch = cleaned.match(/"reply"\s*:\s*"([^"]*(?:\\.[^"]*)*)"/);
    if (replyMatch && replyMatch[1]) {
        return {
            reply: replyMatch[1].replace(/\\"/g, '"').replace(/\\n/g, '\n'),
            thoughtProcess: undefined,
            followUp: undefined,
            followUpPrompt: undefined,
            recommendations: [],
            addTodos: [],
            shortlist: [],
            lock: [],
        };
    }

    return null;
};

const toSlug = (name: string): string =>
    name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64) || 'university';

async function normalizeUniversity(raw: string): Promise<{ canonicalName: string; slug: string; country?: string }> {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (!trimmed) return { canonicalName: '', slug: '' };
    const [namePart, countryPart] = trimmed.split(',').map((s) => s.trim());
    const { canonicalName, country } = await getCanonicalUniversityName(namePart || trimmed, countryPart);
    const slug = toSlug(canonicalName || trimmed);
    return { canonicalName: canonicalName || trimmed, slug: slug || 'university', country: country || countryPart };
}

/** Normalize todo title: accept title/task/name, keep to one sentence, max ~120 chars (so UI shows non-empty) */
function normalizeTodoTitle(t: any): string {
    const raw = typeof t === 'string' ? t : (t?.title ?? t?.task ?? t?.name ?? '');
    const s = String(raw || '').trim();
    if (!s) return '';
    const oneSentence = s.split(/[.!?]/)[0].trim();
    const out = (oneSentence || s).slice(0, 120);
    return out || s.slice(0, 120);
}

/** Mock interviewer: asks practice questions when user names a university or asks for mock interview. Plain text only. */
const MOCK_INTERVIEWER_SYSTEM_PROMPT = `You are an AI Mock Interviewer for university admissions (e.g. MBA, graduate). Your role is to conduct practice interviews.

When the user says they want to prepare for a mock interview (e.g. "prepare me for MIT mock interview", "Stanford interview", "practice for Harvard") or names a university:
- Acknowledge the university and start the mock interview.
- Ask ONE clear interview question at a time (behavioral, "why this program", "why this school", strengths/weaknesses, or typical admissions questions).
- After the user answers, give brief positive feedback and ask the next question.
- Keep questions relevant to admissions interviews. Vary between behavioral, motivation, and fit questions.

When the user has not yet named a university:
- Ask which university or program they are preparing for, then start with the first question once they say.

Respond in plain, conversational text only. No JSON. No bullet lists unless listing feedback points. Be concise.`;

export const handleChat = async (req: Request & { userId?: string }, res: Response) => {
    try {
        const userId = req.userId;
        const { message, history = [], persona = 'counsellor' }: { message: string; history?: ChatMessage[]; persona?: string } = req.body;

        if (!userId) {
            return res.status(401).json({ message: 'Unauthorized' });
        }
        if (!message || typeof message !== 'string') {
            return res.status(400).json({ message: 'Message is required' });
        }

        // Get user with profile and related data (shortlist = universityRecommendations)
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: {
                profile: true,
                universityRecommendations: {
                    select: {
                        universityId: true,
                        universityName: true,
                        country: true,
                    },
                },
                lockedUniversities: true,
            },
        });

        if (!user || !user.profile) {
            return res.status(403).json({ message: 'Complete onboarding first', redirectTo: '/onboarding' });
        }

        // Mock Interviewer: plain-text Q&A, no JSON. Uses primary model with fallback.
        if (persona === 'mock_interviewer') {
            const convertedHistory: Array<{ role: 'user' | 'model'; content: string }> = sanitizeHistoryEntries((history || []).map((h) => ({
                role: h.role === 'assistant' ? ('model' as const) : ('user' as const),
                content: h.content,
            })));
            const trimmed = convertedHistory.slice(-6);
            const fullHistory = [...trimmed, { role: 'user' as const, content: message }];
            const modelHistory = fullHistory.map((h) => ({
                role: h.role,
                parts: [{ text: h.content }],
            }));
            const reqOpts = {
                contents: modelHistory,
                systemInstruction: MOCK_INTERVIEWER_SYSTEM_PROMPT,
                generationConfig: { maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS, temperature: 0.7 } as any,
            };
            let model = getChatModelPrimary();
            const primaryId = getChatModelPrimaryId();
            let modelUsed = primaryId;
            const tStart = Date.now();
            console.log('[Chat mock_interviewer] Using model:', primaryId);
            const configWithThinking = reqOpts.generationConfig;
            let result: Awaited<ReturnType<typeof model.generateContent>>;
            try {
                result = await model.generateContent({ ...reqOpts, generationConfig: configWithThinking });
            } catch (e: any) {
                if (isTransientModelError(e) || isModelNotFound(e)) {
                    const fallbackId = process.env.BEDROCK_FALLBACK_MODEL_ID || 'bedrock-fallback';
                    console.warn('[Chat mock_interviewer] primary failed, using fallback:', primaryId, '→', fallbackId, e?.message);
                    modelUsed = fallbackId;
                    model = getChatModelFallback();
                    result = await model.generateContent(reqOpts);
                } else throw e;
            }
            let text = '';
            if (result.response?.candidates?.[0]?.content?.parts) {
                for (const part of result.response.candidates[0].content.parts) {
                    if (part.text) text += part.text;
                }
            }
            const elapsed = ((Date.now() - tStart) / 1000).toFixed(2);
            console.log('[Chat mock_interviewer] took', elapsed, 's | model:', modelUsed);
            return res.json({ reply: normalizeAssistantReply(text) || "I'm ready. Which university or program are you preparing to interview for?" });
        }

        const profile = user.profile;
        const stage =
            user.lockedUniversities.length > 0
                ? 'Stage 4: Preparing Applications'
                : user.universityRecommendations.length > 0
                    ? 'Stage 3: Finalizing Universities'
                    : 'Stage 2: Discovering Universities';

        // Get or build AI Memory (saves tokens by using condensed context)
        let memory = await getAIMemory(userId);

        // If memory is outdated (older than 1 hour) or missing, rebuild it
        const memoryAge = memory ? Date.now() - memory.lastUpdated.getTime() : Infinity;
        if (!memory || memoryAge > 3600000) { // 1 hour
            await buildOrUpdateAIMemory(userId);
            memory = await getAIMemory(userId);
        }

        // Use memory for system prompt (much shorter than building from scratch)
        const systemPrompt = memory
            ? buildSystemPromptFromMemory(memory)
            : buildSystemPrompt({
                profileSummary: `Education: ${profile.educationLevel} - ${profile.currentDegree} in ${profile.major}, GPA ${profile.gpa ?? 'N/A'}; Target: ${profile.intendedDegree} in ${profile.targetField}, Intake ${profile.targetIntakeSeason ?? ''} ${profile.targetIntakeYear}; Countries: ${profile.preferredCountries.join(', ') || 'N/A'}; Budget: ${profile.budgetMin ?? '?'}-${profile.budgetMax ?? '?'} ${profile.budgetCurrency}; Exams: ${profile.englishTest ?? 'N/A'}${profile.englishStatus === 'Completed' && profile.englishScore != null ? ` ${profile.englishScore}` : ''} (${profile.englishStatus ?? 'N/A'}) / ${profile.gmatGre ?? 'N/A'}${profile.gmatGreStatus === 'Completed' && profile.gmatGreScore != null ? ` ${profile.gmatGreScore}` : ''} (${profile.gmatGreStatus ?? 'N/A'}); SOP: ${profile.sopStatus}; LOR: ${profile.lorStatus ?? 'N/A'}; Resume: ${profile.resumeStatus ?? 'N/A'}; Work: ${profile.workExperience ?? 0} yrs; Research: ${profile.researchExperience ? 'Yes' : 'No'}`,
                stage,
                shortlist: user.universityRecommendations.map((r) => {
                    const name = r.universityName || r.universityId;
                    const country = r.country || '';
                    return country ? `${name}, ${country}` : name;
                }),
                locked: user.lockedUniversities.map((u) => u.universityId),
                lockedUniversityName: user.lockedUniversities.length > 0
                    ? (user.lockedUniversities[0].universityName || user.lockedUniversities[0].universityId)
                    : null,
            });

        // Convert history from 'assistant' to model role format
        const convertedHistory: Array<{ role: 'user' | 'model'; content: string }> = sanitizeHistoryEntries(history.map((h) => {
            const role = h.role === 'assistant' ? 'model' : (h.role === 'user' ? 'user' : 'user');
            return {
                role: role as 'user' | 'model',
                content: h.content,
            };
        }));

        // Aggressively reduce history to save tokens for response
        // Summarize if history > 6 messages (reduced from 10)
        let processedHistory = convertedHistory;
        if (convertedHistory.length > HISTORY_SUMMARY_THRESHOLD) {
            const summary = await summarizeHistory(convertedHistory);
            if (summary) {
                // Replace all but last 2 messages with summary
                const recentMessages = convertedHistory.slice(-2); // Keep last 2
                processedHistory = [
                    { role: 'user' as const, content: `Summary: ${summary}` },
                    ...recentMessages,
                ];
            }
        }

        // Trim to last 4 messages (2 user, 2 model) - reduced from 6 to save tokens
        const trimmed = processedHistory.slice(-MAX_RECENT_HISTORY_MESSAGES);

        // Add current user message
        const fullHistory = [
            ...trimmed,
            { role: 'user' as const, content: message },
        ];

        // Convert to shared model payload format
        const modelHistory = fullHistory.map((h) => ({
            role: h.role,
            parts: [{ text: h.content }],
        }));

        // Primary Bedrock model with fallback on retriable provider errors.
        let model = getChatModelPrimary();
        const primaryModelId = getChatModelPrimaryId();
        let modelUsed = primaryModelId;
        const tChatStart = Date.now();
        console.log('[Chat] model-selection', {
            primary: primaryModelId,
            fallback: process.env.BEDROCK_FALLBACK_MODEL_ID || 'unset',
            sharedSearchModel: process.env.BEDROCK_AI_SEARCH_MODEL_ID || 'unset',
            region: process.env.AWS_REGION || 'unset',
        });
        const genConfigBase = {
            maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
            temperature: 0.7,
            topP: 0.8,
            topK: 40,
            responseMimeType: 'application/json',
        } as any;
        const genConfig = genConfigBase as any;
        let effectiveGenConfig = genConfig;

        const extractFromResponse = (resp: any) => {
            let text = '';
            let meta: unknown = undefined;
            // Input blocked: promptFeedback set, no candidates
            if (resp.promptFeedback) {
                console.warn('🔍 Provider prompt feedback:', JSON.stringify(resp.promptFeedback));
            }
            if (resp.candidates && resp.candidates.length > 0) {
                for (const candidate of resp.candidates) {
                    const finishReason = candidate.finishReason ?? candidate.finishMessage;
                    const blockReason = (candidate as any).blockReason;
                    if (finishReason || blockReason) {
                        console.log('🔍 Finish reason:', finishReason, 'blockReason:', blockReason);
                        if (finishReason === 'MAX_TOKENS' || finishReason === 'OTHER') {
                            console.warn('⚠️  Response may be incomplete - finish reason:', finishReason);
                        }
                    }
                    if ((candidate as any).groundingMetadata) meta = (candidate as any).groundingMetadata;
                    if (candidate.content && candidate.content.parts) {
                        for (const part of candidate.content.parts) {
                            if (part.text) text += part.text;
                        }
                    }
                }
            }
            return { text, meta };
        };

        let result: Awaited<ReturnType<typeof model.generateContent>>;
        try {
            result = await model.generateContent({
                contents: modelHistory,
                systemInstruction: systemPrompt,
                generationConfig: effectiveGenConfig,
            });
        } catch (e: any) {
            if (isTransientModelError(e) || isModelNotFound(e)) {
                const fallbackId = process.env.BEDROCK_FALLBACK_MODEL_ID || 'bedrock-fallback';
                console.warn('Chat: primary model failed, using fallback:', primaryModelId, '→', fallbackId, e?.message);
                modelUsed = fallbackId;
                model = getChatModelFallback();
                effectiveGenConfig = genConfigBase;
                result = await model.generateContent({
                    contents: modelHistory,
                    systemInstruction: systemPrompt,
                    generationConfig: effectiveGenConfig,
                });
            } else {
                throw e;
            }
        }

        let first = extractFromResponse(result.response);
        let rawText = first.text;
        let groundingMetadata: unknown = first.meta;

        if (rawText.length === 0) {
            console.warn('❌ Empty response from model provider; retrying once...');
            if (result.response.candidates?.[0]) {
                const c = result.response.candidates[0];
                console.warn('First candidate finishReason:', (c as any).finishReason, 'safetyRatings:', (c as any).safetyRatings);
            }
            result = await model.generateContent({
                contents: modelHistory,
                systemInstruction: systemPrompt,
                generationConfig: effectiveGenConfig,
            });
            const retry = extractFromResponse(result.response);
            rawText = retry.text;
            groundingMetadata = retry.meta;
        }

        const usageMetadata = result.response.usageMetadata;
        if (usageMetadata) {
            console.log('📊 Model usage:', {
                promptTokenCount: usageMetadata.promptTokenCount,
                candidatesTokenCount: usageMetadata.candidatesTokenCount,
                totalTokenCount: usageMetadata.totalTokenCount,
            });
        }

        console.log('📝 Full raw response length:', rawText.length);
        if (rawText.length > 0) {
            if (rawText.length < 500) console.log('📝 Full raw response:', rawText);
            if (rawText.length < 100) console.warn('⚠️  Response is very short, may be incomplete');
        } else {
            console.error('❌ Empty response received from model provider (after retry)');
            if (result.response.candidates?.[0]) {
                const c = result.response.candidates[0];
                console.warn('First candidate finishReason:', (c as any).finishReason, 'safetyRatings:', (c as any).safetyRatings);
            }
            // Last resort: call without JSON mode so we get at least a plain-text answer
            if (rawText.length === 0) {
                console.warn('Attempting plain-text fallback (no responseMimeType)...');
                try {
                    const plainResult = await model.generateContent({
                        contents: modelHistory,
                        systemInstruction: systemPrompt + "\n\nIf JSON is not possible, respond in plain text only. List the user's shortlisted and locked universities and answer their question helpfully. Be concise.",
                        generationConfig: { maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS, temperature: 0.5 } as any,
                    });
                    const plain = extractFromResponse(plainResult.response);
                    if (plain.text.trim().length > 0) {
                        rawText = plain.text;
                        console.log('Plain-text fallback got response length:', rawText.length);
                    }
                } catch (plainErr: any) {
                    console.warn('Plain-text fallback failed:', plainErr?.message ?? plainErr);
                }
            }
            // If still empty (e.g. safety block): minimal single-turn fallback to get any reply
            if (rawText.length === 0) {
                console.warn('Attempting minimal fallback (last user message only, no JSON)...');
                try {
                    const lastUser = modelHistory.filter((h: any) => h.role === 'user').pop();
                    const lastMessage = lastUser?.parts?.[0]?.text || message;
                    const minimalResult = await model.generateContent({
                        contents: [{ role: 'user', parts: [{ text: lastMessage }] }],
                        systemInstruction: 'You are a study abroad counsellor. Reply in one short, helpful sentence. No JSON. If the user wants to add a university to their shortlist, say you will add it and they can confirm.',
                        generationConfig: { maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS, temperature: 0.5 } as any,
                    });
                    const minimal = extractFromResponse(minimalResult.response);
                    if (minimal.text.trim().length > 0) {
                        rawText = minimal.text;
                        console.log('Minimal fallback got response length:', rawText.length);
                    }
                } catch (minErr: any) {
                    console.warn('Minimal fallback failed:', minErr?.message ?? minErr);
                }
            }
        }

        // Parse response - always return something, even if parsing fails
        // If response is clearly plain text (e.g. from minimal fallback: "To analyze..."), skip JSON parse to avoid log noise
        const looksLikeJson = rawText.trim().startsWith('{') || rawText.trim().startsWith('[');
        let parsed = looksLikeJson ? safeJsonParse(rawText) : null;

        // Debug logging for recommendations
        if (parsed && parsed.recommendations) {
            console.log(`✅ Parsed ${parsed.recommendations.length} recommendations`);
            if (parsed.recommendations.length > 0) {
                console.log('📋 First recommendation:', JSON.stringify(parsed.recommendations[0], null, 2));
            }
        } else if (parsed) {
            console.warn('⚠️  Parsed response but no recommendations found');
            console.log('📋 Parsed keys:', Object.keys(parsed));
            // Try to find recommendations in raw text
            const recsMatch = rawText.match(/"recommendations"\s*:\s*\[/);
            if (recsMatch) {
                console.log('⚠️  Found "recommendations" key in raw text but not in parsed object');
                // Try to extract manually
                const recsStart = rawText.indexOf('"recommendations"');
                const recsSnippet = rawText.substring(recsStart, Math.min(recsStart + 500, rawText.length));
                console.log('📋 Recommendations snippet:', recsSnippet);
            }
        }

        // If parsing failed, create a fallback response
        if (!parsed) {
            console.warn('⚠️  JSON parsing failed, creating fallback response');
            const ADD_TODO_INSTRUCTION = "\n\nTo add any of these to your dashboard or university task list, say e.g. **'Add todo 1 to my dashboard'** or **'Add todo 2 to [University] tasks'**, or use the buttons below.";
            // Check if we have any text at all
            if (rawText.trim().length > 0) {
                // Try to extract reply and recommendations separately
                const replyMatch = rawText.match(/"reply"\s*:\s*"([^"]*(?:\\.[^"]*)*)"/);
                let reply = replyMatch && replyMatch[1]
                    ? replyMatch[1].replace(/\\"/g, '"').replace(/\\n/g, '\n')
                    : rawText.trim() || 'I apologize, but I had trouble processing that. Could you rephrase your question?';
                if (!reply.includes('add') && !reply.includes('dashboard') && !reply.includes('todo')) {
                    reply = reply + ADD_TODO_INSTRUCTION;
                }

                // Try to extract recommendations array even if JSON is malformed
                let recommendations: any[] = [];
                const recommendationsMatch = rawText.match(/"recommendations"\s*:\s*\[([\s\S]*?)\]/);
                if (recommendationsMatch) {
                    try {
                        const recsJson = '[' + recommendationsMatch[1] + ']';
                        const recsParsed = JSON.parse(recsJson);
                        if (Array.isArray(recsParsed)) {
                            recommendations = recsParsed;
                            console.log(`✅ Extracted ${recommendations.length} recommendations from malformed JSON`);
                        }
                    } catch (e) {
                        console.warn('⚠️  Could not extract recommendations array');
                    }
                }

                // Try to extract addTodos array from malformed/truncated JSON (balanced-bracket so nested objects work)
                let addTodos: any[] = [];
                const addTodosIdx = rawText.indexOf('"addTodos"');
                if (addTodosIdx >= 0) {
                    const bracketStart = rawText.indexOf('[', addTodosIdx);
                    if (bracketStart >= 0) {
                        let depth = 0;
                        let end = bracketStart;
                        for (let i = bracketStart; i < rawText.length; i++) {
                            if (rawText[i] === '[') depth++;
                            else if (rawText[i] === ']') { depth--; if (depth === 0) { end = i; break; } }
                        }
                        const slice = rawText.slice(bracketStart, end + 1);
                        try {
                            const todosParsed = JSON.parse(slice);
                            if (Array.isArray(todosParsed)) {
                                addTodos = todosParsed.filter((t: any) => t && (typeof t === 'string' || (typeof t === 'object' && t.title)));
                                if (addTodos.length > 0) console.log(`✅ Extracted ${addTodos.length} addTodos from malformed JSON`);
                            }
                        } catch (e) {
                            console.warn('⚠️  Could not parse addTodos array slice');
                        }
                    }
                }

                parsed = {
                    reply,
                    thoughtProcess: undefined,
                    followUp: undefined,
                    followUpPrompt: undefined,
                    recommendations,
                    addTodos,
                    shortlist: [],
                    lock: [],
                };
            } else {
                // Empty response (e.g. safety filter or transient API issue)
                // Heuristic: suggest shortlist/lock from message so user can still confirm
                const addShortlistMatch = message.match(/add\s+(.+?)\s+(?:to\s+)?(?:my\s+)?shortlist/i);
                const addLockMatch = message.match(/(?:lock|add)\s+(.+?)\s+(?:to\s+)?(?:my\s+)?(?:locked|application)/i)
                    || message.match(/lock\s+(.+)/i);
                const shortlistSuggestion = addShortlistMatch ? [{ university: addShortlistMatch[1].trim() }] : [];
                const lockSuggestion = addLockMatch ? [{ university: addLockMatch[1].trim() }] : [];
                parsed = {
                    reply: "I had trouble answering that just now—please try again in a moment. If it keeps happening, try rephrasing your question. When I suggest tasks, you can add them by saying **'Add 1 to my dashboard'** or **'Add 2 to [University] tasks'**, or use the buttons below.",
                    thoughtProcess: undefined,
                    followUp: undefined,
                    followUpPrompt: undefined,
                    recommendations: [],
                    addTodos: [],
                    shortlist: shortlistSuggestion,
                    lock: lockSuggestion,
                };
            }
        }

        // When we have addTodos: ensure reply numbered list exactly matches addTodos (same content as suggested tasks)
        if (parsed.addTodos && parsed.addTodos.length > 0) {
            const reply = (parsed.reply || '').trim();
            const titles = parsed.addTodos.slice(0, 5).map((t: any) => normalizeTodoTitle(t)).filter(Boolean);
            const numberedList = titles.map((title, i) => `${i + 1}. ${title}`).join('\n');
            const hasAddTodoInstruction = /add\s+(todo\s+)?\d+|add\s+.*\s+to\s+(my\s+)?dashboard|add\s+.*\s+to\s+.*\s+tasks/i.test(reply);
            let replyWithoutNumberedList = reply.replace(/\n?\s*\d+\.\s+[^\n]+(\n\s*\d+\.\s+[^\n]+)*\s*$/m, '').trim();
            const instruction = "\n\nTo add any of these to your dashboard or university task list, say e.g. **'Add todo 1 to my dashboard'** or **'Add todo 2 to [University] tasks'**, or use the buttons below.";
            const suffix = (numberedList ? '\n\n' + numberedList : '') + (hasAddTodoInstruction ? '' : instruction);
            parsed.reply = replyWithoutNumberedList + suffix;
        }

        // Enforce shortlist-only-what-user-asked: if user named one university (not "add all"), keep only that one
        const addAllIntent = /\b(add\s+all|shortlist\s+all|add\s+all\s+of\s+them|add\s+all\s+from\s+the\s+last\s+message)\b/i.test(message);
        if (parsed.shortlist && Array.isArray(parsed.shortlist) && parsed.shortlist.length > 1 && !addAllIntent) {
            const singleShortlistMatch = message.match(/(?:shortlist|add)\s+(.+?)(?:\s+to\s+(?:my\s+)?shortlist)?\s*$/i);
            if (singleShortlistMatch) {
                const named = singleShortlistMatch[1].trim();
                if (named && !/^(all|them|these|those)\s*$/i.test(named) && named.length > 2) {
                    const normalized = parsed.shortlist.map((s: any) => (typeof s === 'string' ? s : (s?.university || s?.universityId || String(s))).trim());
                    const namedLower = named.toLowerCase();
                    const bestIdx = normalized.findIndex((u: string) => {
                        const namePart = u.split(',')[0].trim().toLowerCase();
                        if (namePart.includes(namedLower) || namedLower.includes(namePart)) return true;
                        const firstWord = namePart.split(/\s+/)[0];
                        if (firstWord && namedLower.includes(firstWord)) return true;
                        return false;
                    });
                    if (bestIdx !== -1) parsed.shortlist = [parsed.shortlist[bestIdx]];
                }
            }
        }

        // Fit-analysis intent: user asked about existing shortlist/fit → text only, no recommendation cards
        const fitAnalysisIntent = /\b(analyze\s+my\s+fit|university\s+fit|fit\s+of\s+my\s+shortlist|review\s+my\s+shortlist|how\s+do\s+my\s+shortlisted|fit\s+analysis|analyze\s+my\s+shortlist)\b/i.test(message);
        if (fitAnalysisIntent) {
            parsed.showRecommendationCards = false;
            parsed.recommendations = [];
        }

        // Build suggested actions (don't execute them - require user confirmation)
        const hasShortlist = parsed.shortlist && Array.isArray(parsed.shortlist) && parsed.shortlist.length > 0;
        const hasRecommendations = parsed.recommendations && parsed.recommendations.length > 0;
        const showRecommendationCards = !hasShortlist && !fitAnalysisIntent && (parsed.showRecommendationCards === true || (hasRecommendations && parsed.showRecommendationCards !== false));
        const suggestedActions = {
            showRecommendationCards: !!showRecommendationCards,
            recommendations: hasRecommendations && parsed.recommendations
                ? parsed.recommendations.slice(0, 6).map((r: any) => ({
                    university: r.university,
                    universityId: toSlug(r.university),
                    category: r.category,
                    fitScore: r.fitScore,
                    whyItFits: r.whyItFits,
                    risks: r.risks || [],
                    acceptanceChance: r.acceptanceChance,
                    costLevel: r.costLevel,
                }))
                : [],
            addTodos: parsed.addTodos && parsed.addTodos.length > 0
                ? parsed.addTodos
                    .slice(0, 5)
                    .map((t: any, i: number) => ({
                        id: `add-${Date.now()}-${i}`,
                        title: normalizeTodoTitle(t),
                        description: typeof t?.description === 'string' ? t.description.slice(0, 500) : '',
                        priority: (t?.priority === 'High' || t?.priority === 'Low' ? t.priority : 'Medium') as 'High' | 'Medium' | 'Low',
                        taskType: t?.taskType === 'application' ? 'application' as const : 'profile' as const,
                        university: typeof t?.university === 'string' ? t.university.trim() : undefined,
                    }))
                    .filter((t: { title: string }) => t.title.length > 0)
                : [],
            shortlist: parsed.shortlist && parsed.shortlist.length > 0
                ? parsed.shortlist.slice(0, 10).map((s: any) => {
                    // Handle both string IDs and objects with university property
                    const university = typeof s === 'string' ? s : (s.university || s.universityId || s);
                    return {
                        university: university,
                        universityId: typeof university === 'string' ? university : toSlug(university),
                    };
                })
                : [],
            lock: parsed.lock && parsed.lock.length > 0
                ? parsed.lock.slice(0, 2).map((l: any) => {
                    // Handle both string IDs and objects with university property
                    const university = typeof l === 'string' ? l : (l.university || l.universityId || l);
                    return {
                        university: university,
                        universityId: typeof university === 'string' ? university : toSlug(university),
                    };
                })
                : [],
        };

        // Two-phase: if user asked for live data (deadline, fee, etc.) and we have a university, do a Search-only call.
        const needsLiveSearch = /\b(deadline|track\s*(the\s*)?deadline|application\s*(date|deadline)|when\s+is|what'?s\s+the\s+(fee|tuition|deadline)|tuition|fee)\b/i.test(message);

        const lockedList: string[] = memory?.lockedUnis?.length ? memory.lockedUnis : user.lockedUniversities.map((u) => u.universityName || u.universityId).filter(Boolean);
        const shortlistedList: string[] = memory?.shortlistedUnis?.length ? memory.shortlistedUnis : user.universityRecommendations.map((r) => r.universityName || r.universityId).filter(Boolean);
        const allUnis: string[] = [...lockedList, ...shortlistedList];
        const msgLower = message.toLowerCase();
        const intentShortlisted = /\b(shortlisted|shortlist|all\s+(my\s+)?(universities|shortlisted)|deadlines?\s+for\s+(my\s+)?shortlisted)\b/i.test(message);
        const intentLocked = /\b(locked|my\s+locked|the\s+one\s+i'?m\s+applying|my\s+application)\b/i.test(message);
        const mentionedUni = allUnis.find((name) => {
            const full = String(name).toLowerCase().split(',')[0].trim();
            const parts = full.split(/\s+/).filter((p) => p.length > 2);
            const twoWord = parts.slice(0, 2).join(' ');
            if (twoWord && msgLower.includes(twoWord)) return true;
            if (msgLower.includes(full)) return true;
            if (full.includes('state') && parts[0] && msgLower.includes(parts[0] + ' state')) return true;
            return false;
        });
        type SearchScope = 'named' | 'locked' | 'shortlisted' | 'default';
        let searchScope: SearchScope = 'default';
        let universitiesToSearch: string[] = [];
        if (mentionedUni && !intentShortlisted && !intentLocked) {
            searchScope = 'named';
            universitiesToSearch = [mentionedUni];
        } else if (intentLocked && lockedList.length > 0) {
            searchScope = 'locked';
            universitiesToSearch = [lockedList[0]];
        } else if (intentShortlisted && shortlistedList.length > 0) {
            searchScope = 'shortlisted';
            universitiesToSearch = shortlistedList;
        } else if (lockedList.length > 0 || shortlistedList.length > 0) {
            searchScope = 'default';
            universitiesToSearch = lockedList.length > 0 ? [lockedList[0]] : [shortlistedList[0]];
        }

        const intakeStr = profile.targetIntakeSeason && profile.targetIntakeYear
            ? `${profile.targetIntakeSeason} ${profile.targetIntakeYear}`
            : 'next Fall';

        if (needsLiveSearch && universitiesToSearch.length > 0 && parsed?.reply) {
            try {
                // Use same effective model as main flow (primary or fallback); avoid getChatModel() so we don't double-try.
                const searchModel = model;
                const isDeadline = message.toLowerCase().includes('deadline') || message.toLowerCase().includes('track');
                let searchPrompt: string;
                let replyPrefix: string;
                if (searchScope === 'shortlisted' && universitiesToSearch.length > 1) {
                    const names = universitiesToSearch.map((u) => u.split(',')[0].trim()).join('; ');
                    searchPrompt = isDeadline
                        ? `What are the current application deadlines for graduate programs at these universities for ${intakeStr}? List each university with its deadline. Universities: ${names}. Use Google Search. Return a concise summary (one short paragraph per university).`
                        : `What are the current tuition or fees for graduate programs at these universities? List each: ${names}. Use Google Search. Return a concise summary.`;
                    replyPrefix = "Here's what I found for **your shortlisted universities**:\n\n";
                } else {
                    const uniName = universitiesToSearch[0].split(',')[0].trim();
                    searchPrompt = isDeadline
                        ? `What is the current application deadline for ${uniName} for graduate programs? The user is targeting ${intakeStr}. Use Google Search to find the official deadline. Return a short factual answer with the date and source.`
                        : `What is the current tuition or fee for ${uniName} graduate programs? Use Google Search. Return a short factual answer.`;
                    replyPrefix = searchScope === 'locked'
                        ? `Here's what I found for **${uniName}** (your locked university):\n\n`
                        : `Here's what I found for **${universitiesToSearch[0].split(',')[0].trim()}**:\n\n`;
                }
                const searchResult = await searchModel.generateContent({
                    contents: [{ role: 'user', parts: [{ text: searchPrompt }] }],
                    tools: getGroundingTools() as any,
                    generationConfig: { maxOutputTokens: SEARCH_MAX_OUTPUT_TOKENS, temperature: 0.3 },
                });
                const searchResponse = searchResult.response;
                let searchText = '';
                let searchGrounding: unknown = undefined;
                if (searchResponse.candidates?.[0]) {
                    const c = searchResponse.candidates[0];
                    if ((c as any).groundingMetadata) searchGrounding = (c as any).groundingMetadata;
                    for (const part of (c.content?.parts ?? [])) {
                        if (part.text) searchText += part.text;
                    }
                }
                if (searchText.trim()) {
                    const emptyFallback = "I had trouble answering that just now—please try again in a moment. If it keeps happening, try rephrasing your question.";
                    const baseReply = parsed.reply.trim();
                    if (baseReply === emptyFallback) {
                        parsed.reply = replyPrefix + searchText.trim();
                    } else {
                        parsed.reply = baseReply + '\n\n**I looked it up:** ' + searchText.trim();
                    }
                    groundingMetadata = searchGrounding ?? groundingMetadata;
                }
            } catch (searchErr: any) {
                console.warn('Search follow-up failed:', searchErr?.message ?? searchErr);
            }
        }

        // Save user message and assistant reply (after Search so DB has final reply)
        await prisma.chatMessage.create({
            data: {
                userId,
                role: 'user',
                content: message,
            },
        });
        parsed.reply = normalizeAssistantReply(parsed.reply);
        if (isGenericFailureText(parsed.reply)) {
            parsed.reply = await generateLastResortReply(message);
        }

        await prisma.chatMessage.create({
            data: {
                userId,
                role: 'assistant',
                content: parsed.reply,
            },
        });

        // Do NOT save suggested-only recommendations to DB—they appear only in chat cards. UniversityRecommendation
        // records are created only when: (1) user adds via "Add to Shortlist" button (confirm-action), or
        // (2) AI returns shortlist array (sync below). This prevents "mystery" universities appearing on shortlist page.

        // Sync shortlist from AI: use universities.json; when user used short form (e.g. "MIT"), require confirmation before adding
        const shortlistNeedsConfirmation: { displayName: string; country?: string }[] = [];
        if (parsed.shortlist && Array.isArray(parsed.shortlist) && parsed.shortlist.length > 0) {
            const recs = parsed.recommendations && Array.isArray(parsed.recommendations) ? parsed.recommendations : [];
            const recBySlug = new Map<string, any>();
            for (const r of recs) {
                const { slug } = await normalizeUniversity(r.university);
                if (slug) recBySlug.set(slug, r);
            }
            for (const raw of parsed.shortlist.slice(0, 10)) {
                try {
                    const university = typeof raw === 'string' ? raw : ((raw as any).university || (raw as any).universityId || String(raw));
                    const rawStr = String(university).trim();
                    if (rawStr.length < 3 || /^(can you|please|could you|i want to add)\s+/i.test(rawStr)) continue;
                    const [namePart, countryPart] = rawStr.split(',').map((s) => s.trim());
                    const { canonicalName: uniName, changed, country: normCountry } = await getCanonicalUniversityName(namePart || rawStr, countryPart);
                    const uniId = toSlug(uniName || rawStr);
                    const country = normCountry ?? (rawStr.includes(',') ? rawStr.split(',')[1].trim() : null);
                    if (!uniId) continue;
                    if (changed) {
                        shortlistNeedsConfirmation.push({ displayName: uniName || rawStr, country: normCountry ?? undefined });
                        continue;
                    }
                    let existingRec = await prisma.universityRecommendation.findFirst({
                        where: { userId, universityId: uniId },
                        select: { id: true, universityName: true },
                    });
                    if (!existingRec) {
                        const matchingRec = recBySlug.get(uniId);
                        if (matchingRec) {
                            await prisma.universityRecommendation.create({
                                data: {
                                    userId,
                                    universityId: uniId,
                                    universityName: uniName,
                                    country: country || null,
                                    category: matchingRec.category || 'Target',
                                    fitScore: Math.max(0, Math.min(100, matchingRec.fitScore ?? 50)),
                                    whyItFits: matchingRec.whyItFits || `${uniName} added from AI Counsellor. Open this card (ⓘ) and click "Generate unique details" for fit and cost analysis.`,
                                    risks: Array.isArray(matchingRec.risks) ? matchingRec.risks : [],
                                    acceptanceChance: matchingRec.acceptanceChance || 'Medium',
                                    costLevel: matchingRec.costLevel || 'Medium',
                                    costAnalysis: matchingRec.costAnalysis ?? null,
                                    tuition: typeof matchingRec.tuition === 'number' ? matchingRec.tuition : null,
                                    livingCost: typeof matchingRec.livingCost === 'number' ? matchingRec.livingCost : null,
                                    currency: matchingRec.currency ?? null,
                                    nextSteps: matchingRec.nextSteps ?? null,
                                },
                            });
                        } else {
                            shortlistNeedsConfirmation.push({ displayName: uniName || rawStr, country: normCountry ?? undefined });
                        }
                        existingRec = await prisma.universityRecommendation.findFirst({
                            where: { userId, universityId: uniId },
                            select: { id: true, universityName: true },
                        });
                    }
                } catch (err) {
                    console.error('Error syncing shortlist item to DB:', err);
                }
            }
            buildOrUpdateAIMemory(userId).catch(console.error);
        }

        // Sync lock from AI: use recommendations data when AI provided it (required by prompt)
        if (parsed.lock && Array.isArray(parsed.lock) && parsed.lock.length > 0) {
            const recs = parsed.recommendations && Array.isArray(parsed.recommendations) ? parsed.recommendations : [];
            const recBySlug = new Map<string, any>();
            for (const r of recs) {
                const { slug } = await normalizeUniversity(r.university);
                if (slug) recBySlug.set(slug, r);
            }
            for (const raw of parsed.lock.slice(0, 5)) {
                try {
                    const university = typeof raw === 'string' ? raw : ((raw as any).university || (raw as any).universityId || String(raw));
                    const { canonicalName: uniName, slug: uniId, country: normCountry } = await normalizeUniversity(university);
                    const country = normCountry ?? (String(university).includes(',') ? String(university).split(',')[1].trim() : null);
                    if (!uniId) continue;
                    let existingRec = await prisma.universityRecommendation.findFirst({
                        where: { userId, universityId: uniId },
                        select: { id: true, universityName: true },
                    });
                    if (!existingRec) {
                        const matchingRec = recBySlug.get(uniId);
                        if (matchingRec) {
                            await prisma.universityRecommendation.create({
                                data: {
                                    userId,
                                    universityId: uniId,
                                    universityName: uniName,
                                    country: country || null,
                                    category: matchingRec.category || 'Target',
                                    fitScore: Math.max(0, Math.min(100, matchingRec.fitScore ?? 50)),
                                    whyItFits: matchingRec.whyItFits || `${uniName} added from AI Counsellor. Open this card (ⓘ) and click "Generate unique details" for fit and cost analysis.`,
                                    risks: Array.isArray(matchingRec.risks) ? matchingRec.risks : [],
                                    acceptanceChance: matchingRec.acceptanceChance || 'Medium',
                                    costLevel: matchingRec.costLevel || 'Medium',
                                    costAnalysis: matchingRec.costAnalysis ?? null,
                                    tuition: typeof matchingRec.tuition === 'number' ? matchingRec.tuition : null,
                                    livingCost: typeof matchingRec.livingCost === 'number' ? matchingRec.livingCost : null,
                                    currency: matchingRec.currency ?? null,
                                    nextSteps: matchingRec.nextSteps ?? null,
                                },
                            });
                        } else {
                            await prisma.universityRecommendation.create({
                                data: {
                                    userId,
                                    universityId: uniId,
                                    universityName: uniName,
                                    country: country || null,
                                    category: 'Target',
                                    fitScore: 50,
                                    whyItFits: `${uniName} is on your shortlist. Open this card (ⓘ) and click "Generate unique details" to get AI-generated fit and cost analysis.`,
                                    risks: [],
                                    acceptanceChance: 'Medium',
                                    costLevel: 'Medium',
                                },
                            });
                        }
                        existingRec = await prisma.universityRecommendation.findFirst({
                            where: { userId, universityId: uniId },
                            select: { id: true, universityName: true },
                        });
                    }
                    if (existingRec) {
                        const existingLock = await prisma.lockedUniversity.findFirst({
                            where: { userId, universityId: uniId },
                        });
                        if (!existingLock) {
                            await prisma.lockedUniversity.create({
                                data: { userId, universityId: uniId, universityName: uniName },
                            });
                        }
                    }
                } catch (err) {
                    console.error('Error syncing lock item to DB:', err);
                }
            }
            buildOrUpdateAIMemory(userId).catch(console.error);
        }

        const chatMs = Date.now() - tChatStart;
        console.log('[Chat] took', (chatMs / 1000).toFixed(2), 's | model:', modelUsed);
        res.json({
            reply: parsed.reply,
            thoughtProcess: parsed.thoughtProcess,
            followUp: parsed.followUp,
            followUpPrompt: parsed.followUpPrompt,
            groundingMetadata: groundingMetadata ?? undefined,
            suggestedActions,
            shortlistNeedsConfirmation: shortlistNeedsConfirmation.length > 0 ? shortlistNeedsConfirmation : undefined,
        });
    } catch (error: any) {
        console.error('Chat error:', error);

        if (error?.status === 429 || error?.message?.toLowerCase().includes('rate limit')) {
            return res.status(429).json({ message: 'Rate limit reached. Please try again shortly.' });
        }

        res.status(500).json({ message: 'Error generating response', error: error.message });
    }
};

/**
 * Streaming chat handler using Server-Sent Events (SSE).
 * Streams tokens as they arrive for faster perceived response.
 */
export const handleChatStream = async (req: AuthRequest, res: Response) => {
    const userId = req.userId;
    const { message, history = [], persona = 'counsellor' } = req.body as {
        message: string;
        history: ChatMessage[];
        persona?: 'counsellor' | 'mock_interviewer';
    };

    if (!userId) {
        return res.status(401).json({ message: 'Unauthorized' });
    }
    if (!message || typeof message !== 'string') {
        return res.status(400).json({ message: 'Message is required' });
    }

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // Disable nginx buffering
    res.flushHeaders();

    const sendSSE = (event: string, data: unknown) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        // Flush immediately to avoid buffering (works with compression middleware)
        if (typeof (res as any).flush === 'function') {
            (res as any).flush();
        }
    };

    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: {
                profile: true,
                universityRecommendations: { select: { universityId: true, universityName: true, country: true } },
                lockedUniversities: { select: { universityId: true, universityName: true } },
            },
        });

        if (!user || !user.profile) {
            sendSSE('error', { message: 'Complete your profile first.' });
            return res.end();
        }

        // Mock interviewer: simpler flow
        if (persona === 'mock_interviewer') {
            const convertedHistory = sanitizeHistoryEntries((history || []).map((h) => ({
                role: h.role === 'assistant' ? ('model' as const) : ('user' as const),
                content: h.content,
            })));
            const trimmed = convertedHistory.slice(-6);
            const fullHistory = [...trimmed, { role: 'user' as const, content: message }];
            const modelHistory = fullHistory.map((h) => ({ role: h.role, parts: [{ text: h.content }] }));

            const model = getChatModelPrimary();
            const streamResult = await model.generateContentStream({
                contents: modelHistory,
                systemInstruction: MOCK_INTERVIEWER_SYSTEM_PROMPT,
                generationConfig: { maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS, temperature: 0.7 } as any,
            });

            let fullText = '';
            for await (const chunk of streamResult.stream) {
                const text = chunk.candidates?.[0]?.content?.parts?.[0]?.text || '';
                if (text) {
                    fullText += text;
                    sendSSE('token', { text });
                }
            }

            let finalReply = normalizeAssistantReply(fullText) || "I'm ready. Which university or program are you preparing to interview for?";
            if (isGenericFailureText(finalReply)) {
                finalReply = await generateLastResortReply(message);
            }
            sendSSE('done', { reply: finalReply });
            return res.end();
        }

        // Counsellor flow
        const profile = user.profile;
        const stage = user.lockedUniversities.length > 0
            ? 'Stage 4: Preparing Applications'
            : user.universityRecommendations.length > 0
                ? 'Stage 3: Finalizing Universities'
                : 'Stage 2: Discovering Universities';

        let memory = await getAIMemory(userId);
        const memoryAge = memory ? Date.now() - memory.lastUpdated.getTime() : Infinity;
        if (!memory || memoryAge > 3600000) {
            await buildOrUpdateAIMemory(userId);
            memory = await getAIMemory(userId);
        }

        const systemPrompt = memory
            ? buildSystemPromptFromMemory(memory)
            : buildSystemPrompt({
                profileSummary: `Education: ${profile.educationLevel} - ${profile.currentDegree} in ${profile.major}, GPA ${profile.gpa ?? 'N/A'}; Target: ${profile.intendedDegree} in ${profile.targetField}, Intake ${profile.targetIntakeSeason ?? ''} ${profile.targetIntakeYear}; Countries: ${profile.preferredCountries.join(', ') || 'N/A'}; Budget: ${profile.budgetMin ?? '?'}-${profile.budgetMax ?? '?'} ${profile.budgetCurrency}`,
                stage,
                shortlist: user.universityRecommendations.map((r) => {
                    const name = r.universityName || r.universityId;
                    const country = r.country || '';
                    return country ? `${name}, ${country}` : name;
                }),
                locked: user.lockedUniversities.map((u) => u.universityId),
                lockedUniversityName: user.lockedUniversities[0]?.universityName || null,
            });

        const convertedHistory = sanitizeHistoryEntries(history.map((h) => ({
            role: (h.role === 'assistant' ? 'model' : 'user') as 'user' | 'model',
            content: h.content,
        })));

        let processedHistory = convertedHistory;
        if (convertedHistory.length > 6) {
            const summary = await summarizeHistory(convertedHistory);
            if (summary) {
                const recentMessages = convertedHistory.slice(-2);
                processedHistory = [{ role: 'user' as const, content: `Summary: ${summary}` }, ...recentMessages];
            } else {
                processedHistory = convertedHistory.slice(-6);
            }
        }

        const fullHistory = [...processedHistory, { role: 'user' as const, content: message }];
        const modelHistory = trimChatHistory(fullHistory).map((h) => ({ role: h.role, parts: [{ text: h.content }] }));

        const model = getChatModelPrimary();
        const primaryId = getChatModelPrimaryId();
        const genConfig = {
            responseMimeType: 'application/json',
            maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
            temperature: 0.5,
        } as any;

        console.log('[Chat stream] model-selection', {
            primary: primaryId,
            fallback: process.env.BEDROCK_FALLBACK_MODEL_ID || 'unset',
            sharedSearchModel: process.env.BEDROCK_AI_SEARCH_MODEL_ID || 'unset',
            region: process.env.AWS_REGION || 'unset',
        });
        const tStart = Date.now();

        let streamResult;
        try {
            streamResult = await model.generateContentStream({
                contents: modelHistory,
                systemInstruction: systemPrompt,
                generationConfig: genConfig,
            });
        } catch (e: any) {
            if (isTransientModelError(e) || isModelNotFound(e)) {
                console.warn('[Chat stream] Primary failed, using fallback');
                const fallbackModel = getChatModelFallback();
                streamResult = await fallbackModel.generateContentStream({
                    contents: modelHistory,
                    systemInstruction: systemPrompt,
                    generationConfig: { maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS, temperature: 0.5 } as any,
                });
            } else {
                throw e;
            }
        }

        let fullText = '';
        let groundingMetadata: unknown = null;
        let lastSentReplyLength = 0;

        // Helper to extract partial reply from incomplete JSON
        const extractPartialReply = (text: string): string | null => {
            // Look for "reply": "..." pattern and extract content
            const replyMatch = text.match(/"reply"\s*:\s*"((?:[^"\\]|\\.)*)(?:"|$)/);
            if (replyMatch) {
                // Unescape JSON string
                return replyMatch[1]
                    .replace(/\\n/g, '\n')
                    .replace(/\\r/g, '\r')
                    .replace(/\\t/g, '\t')
                    .replace(/\\"/g, '"')
                    .replace(/\\\\/g, '\\');
            }
            return null;
        };

        // Stream words smoothly with small delays
        const streamWordsSmooth = async (text: string) => {
            // Split into small chunks (words + punctuation preserved)
            const chunks = text.match(/\S+\s*|\s+/g) || [text];
            for (const chunk of chunks) {
                sendSSE('token', { text: chunk });
                // Small delay between words for smooth effect (15-25ms feels natural)
                await new Promise(r => setTimeout(r, 18));
            }
        };

        for await (const chunk of streamResult.stream) {
            const candidate = chunk.candidates?.[0];
            if (candidate) {
                if ((candidate as any).groundingMetadata) groundingMetadata = (candidate as any).groundingMetadata;
                const text = candidate.content?.parts?.[0]?.text || '';
                if (text) {
                    fullText += text;
                    
                    // Try to extract and stream the reply progressively
                    const partialReply = extractPartialReply(fullText);
                    if (partialReply && partialReply.length > lastSentReplyLength) {
                        const delta = partialReply.slice(lastSentReplyLength);
                        // Stream words smoothly instead of sending entire chunk
                        await streamWordsSmooth(delta);
                        lastSentReplyLength = partialReply.length;
                    }
                }
            }
        }

        const elapsed = ((Date.now() - tStart) / 1000).toFixed(2);
        console.log('[Chat stream] Completed in', elapsed, 's, length:', fullText.length);

        // Parse the response
        const looksLikeJson = fullText.trim().startsWith('{') || fullText.trim().startsWith('[');
        let parsed = looksLikeJson ? safeJsonParse(fullText) : null;

        if (!parsed) {
            parsed = {
                reply: fullText.trim() || 'I had trouble processing that. Please try again.',
                recommendations: [],
                addTodos: [],
                shortlist: [],
                lock: [],
            };
        }

        // Build suggested actions (same as non-streaming)
        const hasShortlist = Array.isArray(parsed.shortlist) && parsed.shortlist.length > 0;
        const hasRecommendations = Array.isArray(parsed.recommendations) && parsed.recommendations.length > 0;
        const fitAnalysisIntent = /\b(analyze\s+my\s+fit|university\s+fit|fit\s+of\s+my\s+shortlist)\b/i.test(message);
        const showRecommendationCards = !hasShortlist && !fitAnalysisIntent && (parsed.showRecommendationCards === true || (hasRecommendations && parsed.showRecommendationCards !== false));

        const suggestedActions = {
            showRecommendationCards: !!showRecommendationCards,
            recommendations: hasRecommendations
                ? (parsed.recommendations as any[]).slice(0, 6).map((r: any) => ({
                    university: r.university,
                    universityId: toSlug(r.university),
                    category: r.category,
                    fitScore: r.fitScore,
                    whyItFits: r.whyItFits,
                    risks: r.risks,
                    acceptanceChance: r.acceptanceChance,
                    costLevel: r.costLevel,
                    costAnalysis: r.costAnalysis,
                    tuition: r.tuition,
                    livingCost: r.livingCost,
                    currency: r.currency,
                    nextSteps: r.nextSteps,
                }))
                : [],
            addTodos: parsed.addTodos || [],
            shortlist: hasShortlist ? parsed.shortlist : undefined,
            lock: Array.isArray(parsed.lock) && parsed.lock.length > 0 ? parsed.lock : undefined,
        };

        // Send final result
        parsed.reply = normalizeAssistantReply(parsed.reply);
        if (isGenericFailureText(parsed.reply)) {
            parsed.reply = await generateLastResortReply(message);
        }

        console.log('[Chat stream] final reply preview:', parsed.reply.slice(0, 120));
        sendSSE('done', {
            reply: parsed.reply,
            thoughtProcess: parsed.thoughtProcess,
            followUp: parsed.followUp,
            followUpPrompt: parsed.followUpPrompt,
            groundingMetadata: groundingMetadata ?? undefined,
            suggestedActions,
        });

        // Sync shortlist/lock in background (same as non-streaming)
        const shortlistArr = Array.isArray(parsed.shortlist) ? parsed.shortlist : [];
        const lockArr = Array.isArray(parsed.lock) ? parsed.lock : [];
        if (shortlistArr.length > 0 || lockArr.length > 0) {
            (async () => {
                try {
                    for (const item of shortlistArr) {
                        const rawStr = typeof item === 'string' ? item : item.university || '';
                        if (!rawStr || rawStr.length < 3) continue;
                        const [namePart, countryPart] = rawStr.split(',').map((s: string) => s.trim());
                        const { canonicalName } = await getCanonicalUniversityName(namePart, countryPart);
                        const uniName = canonicalName || namePart;
                        const universityId = toSlug(uniName);
                        const existing = await prisma.universityRecommendation.findFirst({ where: { userId, universityId } });
                        if (!existing) {
                            const matchingRec = (parsed.recommendations || []).find((r) => toSlug(r.university) === universityId) as any;
                            // Extract country from university string if not in countryPart (format: "Name, Country")
                            const recCountry = matchingRec?.university?.includes(',') ? matchingRec.university.split(',')[1]?.trim() : null;
                            await prisma.universityRecommendation.create({
                                data: {
                                    userId,
                                    universityId,
                                    universityName: uniName,
                                    country: countryPart || recCountry || null,
                                    category: matchingRec?.category || 'Target',
                                    fitScore: matchingRec?.fitScore ?? 50,
                                    whyItFits: matchingRec?.whyItFits || `${uniName} added from AI Counsellor.`,
                                    risks: matchingRec?.risks || ['Review competitiveness'],
                                    acceptanceChance: matchingRec?.acceptanceChance || 'Medium',
                                    costLevel: matchingRec?.costLevel || 'Medium',
                                },
                            });
                        }
                    }
                    buildOrUpdateAIMemory(userId).catch(console.error);
                } catch (err) {
                    console.error('[Chat stream] Background sync error:', err);
                }
            })();
        }

        res.end();
    } catch (error: any) {
        console.error('[Chat stream] Error:', error);
        sendSSE('error', { message: error?.status === 429 ? 'Rate limit reached. Please try again shortly.' : 'Error generating response' });
        res.end();
    }
};
