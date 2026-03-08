/**
 * Common gate: enrich a single university with full recommendation data (whyItFits, risks, costAnalysis, tuition, etc.)
 * so any university that enters the shortlist has complete data in the DB.
 * Used when: AI adds to shortlist, user adds from counsellor action, etc.
 * Uses same primary+fallback as Counsellor chat so model changes don't break enrich.
 */

import {
  getChatModelPrimary,
  getChatModelFallback,
  getChatModelPrimaryId,
  isTransientModelError,
  isModelNotFound,
} from '../services/aiModelService.js';
import type { ProfileInput } from './shortlistFromProfileGenerator.js';
import { calibrateRecommendation } from './recommendationScoring.js';

export type EnrichedRecommendation = {
  category: 'Dream' | 'Target' | 'Safe';
  fitScore: number;
  whyItFits: string;
  risks: string[];
  acceptanceChance: 'Low' | 'Medium' | 'High';
  costLevel: 'Low' | 'Medium' | 'High';
  costAnalysis: string | null;
  tuition: number | null;
  livingCost: number | null;
  currency: string | null;
  nextSteps: string | null;
};

/** University-specific fallback so each card is distinguishable; tells user to open the card to get AI-generated details. */
function getFallback(universityName: string): EnrichedRecommendation {
  return {
    category: 'Target',
    fitScore: 50,
    whyItFits: `${universityName} is on your shortlist. Open this card (ⓘ) and click "Generate unique details" to get AI-generated fit and cost analysis.`,
    risks: ['Review competitiveness and fit with your profile'],
    acceptanceChance: 'Medium',
    costLevel: 'Medium',
    costAnalysis: 'Costs to be confirmed; check the program page for tuition and living expenses.',
    tuition: null,
    livingCost: null,
    currency: 'USD',
    nextSteps: 'Open this card (ⓘ) and click "Generate unique details" to get personalized fit and costs.',
  };
}

/** Strip markdown code blocks so we can parse JSON inside them. Handles truncated response (no closing ```). */
function stripMarkdownJson(raw: string): string {
  const trimmed = raw.trim();
  const codeBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (codeBlock?.[1]) return codeBlock[1].trim();
  if (/^```(?:json)?\s*\n?/.test(trimmed)) {
    return trimmed.replace(/^```(?:json)?\s*\n?/, '').trim();
  }
  return trimmed;
}

/**
 * Try to parse JSON, including truncated AI output. Repairs common truncation (missing closing braces/quotes).
 */
function safeJsonParse(raw: string): { recommendation?: Record<string, unknown> } | Record<string, unknown> | null {
  const str = stripMarkdownJson(raw);
  try {
    const parsed = JSON.parse(str);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    // ignore
  }
  const match = str.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      return JSON.parse(match[0]);
    } catch {
      // ignore
    }
  }
  // Truncated: try repairing by closing unclosed string and braces
  const recIdx = str.indexOf('"recommendation"');
  if (recIdx !== -1) {
    const start = str.indexOf('{', recIdx);
    if (start !== -1) {
      const fragment = str.slice(start);
      // Count open braces (ignoring inside strings loosely)
      let depth = 0;
      let inStr = false;
      let i = 0;
      while (i < fragment.length) {
        const c = fragment[i];
        if (c === '\\' && inStr) {
          i += 2;
          continue;
        }
        if ((c === '"' || c === "'") && (i === 0 || fragment[i - 1] !== '\\')) {
          inStr = !inStr;
          i++;
          continue;
        }
        if (!inStr) {
          if (c === '{') depth++;
          else if (c === '}') depth--;
        }
        i++;
      }
      // If we ended inside a string, add closing quote
      let repaired = fragment;
      if (inStr) repaired += '"';
      repaired += '}'.repeat(Math.max(1, depth));
      try {
        const obj = JSON.parse(repaired);
        return obj && typeof obj === 'object' ? obj : null;
      } catch {
        try {
          const withRoot = '{"recommendation":' + repaired + '}';
          return JSON.parse(withRoot);
        } catch {
          // ignore
        }
      }
    }
  }
  return null;
}

/** Coerce AI output to number or null; AI often returns strings like "25000" or "30,000". */
function toNumber(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
    const match = cleaned.match(/\d[\d.]*/);
    if (match) {
      const parsed = Number(match[0].replace(/,/g, ''));
      return Number.isFinite(parsed) ? parsed : null;
    }
  }
  return null;
}

/**
 * Build ProfileInput from Prisma profile (so callers can pass profile from DB).
 */
export function profileToProfileInput(profile: {
  educationLevel: string;
  currentDegree: string;
  major: string;
  graduationYear: number;
  gpa: number | null;
  intendedDegree: string;
  targetField: string;
  targetIntakeYear: number;
  targetIntakeSeason: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
  preferredCountries: string[];
  englishTest: string | null;
  englishStatus: string | null;
  gmatGre: string | null;
  gmatGreStatus: string | null;
  workExperience: number | null;
  researchExperience: boolean;
}): ProfileInput {
  return {
    educationLevel: profile.educationLevel,
    currentDegree: profile.currentDegree,
    major: profile.major,
    graduationYear: profile.graduationYear,
    gpa: profile.gpa,
    intendedDegree: profile.intendedDegree,
    targetField: profile.targetField,
    targetIntakeYear: profile.targetIntakeYear,
    targetIntakeSeason: profile.targetIntakeSeason,
    budgetMin: profile.budgetMin,
    budgetMax: profile.budgetMax,
    budgetCurrency: profile.budgetCurrency,
    preferredCountries: profile.preferredCountries ?? [],
    englishTest: profile.englishTest,
    englishStatus: profile.englishStatus,
    gmatGre: profile.gmatGre,
    gmatGreStatus: profile.gmatGreStatus,
    workExperience: profile.workExperience,
    researchExperience: profile.researchExperience ?? false,
  };
}

/** Detect if result is effectively fallback (generic / no real AI content) so we can retry or prompt user. */
const GENERIC_WHY_PATTERNS = [
  /review fit and costs on the shortlist/i,
  /open this card.*to get AI-generated/i,
  /added from the AI Counsellor/i,
  /added to shortlist\.\s*open this card/i,
];

function looksLikeFallback(whyItFits: string): boolean {
  return GENERIC_WHY_PATTERNS.some((p) => p.test(whyItFits));
}

function isRichRecommendation(rec: EnrichedRecommendation): boolean {
  const whyLen = (rec.whyItFits || '').trim().length;
  const costLen = (rec.costAnalysis || '').trim().length;
  const nextLen = (rec.nextSteps || '').trim().length;
  const risksCount = Array.isArray(rec.risks) ? rec.risks.length : 0;
  return whyLen >= 220 && costLen >= 160 && nextLen >= 180 && risksCount >= 4;
}

type CostSignal = {
  snippet: string;
  url?: string;
  source: 'duckduckgo' | 'wikipedia';
};

function isObject(v: unknown): v is Record<string, any> {
  return typeof v === 'object' && v !== null;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 3500): Promise<unknown> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function truncate(text: string, max = 220): string {
  const t = String(text || '').trim();
  if (!t) return '';
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1)}...`;
}

async function getDuckDuckGoCostSignals(universityName: string, country: string | null): Promise<CostSignal[]> {
  const q = `${universityName} ${country || ''} tuition fees international students living cost latest`;
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
  const data = await fetchJsonWithTimeout(url, 3500);
  if (!isObject(data)) return [];

  const out: CostSignal[] = [];
  const abstractText = typeof data.AbstractText === 'string' ? data.AbstractText.trim() : '';
  const abstractUrl = typeof data.AbstractURL === 'string' ? data.AbstractURL.trim() : '';
  if (abstractText) out.push({ snippet: truncate(abstractText), url: abstractUrl || undefined, source: 'duckduckgo' });

  const related = Array.isArray(data.RelatedTopics) ? data.RelatedTopics : [];
  for (const item of related) {
    if (out.length >= 4) break;
    if (!isObject(item)) continue;
    const nested = Array.isArray(item.Topics) ? item.Topics : [];
    if (nested.length > 0) {
      for (const n of nested) {
        if (out.length >= 4) break;
        if (!isObject(n)) continue;
        const text = typeof n.Text === 'string' ? n.Text.trim() : '';
        const firstUrl = typeof n.FirstURL === 'string' ? n.FirstURL.trim() : '';
        if (!text) continue;
        const lower = text.toLowerCase();
        if (!/(tuition|fee|cost|living|scholarship|funding)/.test(lower)) continue;
        out.push({ snippet: truncate(text), url: firstUrl || undefined, source: 'duckduckgo' });
      }
      continue;
    }
    const text = typeof item.Text === 'string' ? item.Text.trim() : '';
    const firstUrl = typeof item.FirstURL === 'string' ? item.FirstURL.trim() : '';
    if (!text) continue;
    const lower = text.toLowerCase();
    if (!/(tuition|fee|cost|living|scholarship|funding)/.test(lower)) continue;
    out.push({ snippet: truncate(text), url: firstUrl || undefined, source: 'duckduckgo' });
  }
  return out.slice(0, 4);
}

async function getWikipediaCostSignal(universityName: string): Promise<CostSignal[]> {
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`${universityName} tuition`)}&format=json&utf8=1&srlimit=1`;
  const data = await fetchJsonWithTimeout(searchUrl, 3500);
  if (!isObject(data) || !isObject(data.query) || !Array.isArray(data.query.search) || data.query.search.length === 0) {
    return [];
  }
  const first = data.query.search[0];
  if (!isObject(first) || typeof first.title !== 'string' || !first.title.trim()) return [];
  const title = first.title.trim();
  const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
  const summary = await fetchJsonWithTimeout(summaryUrl, 3500);
  if (!isObject(summary)) return [];
  const extract = typeof summary.extract === 'string' ? summary.extract.trim() : '';
  if (!extract) return [];
  const pageUrl =
    isObject(summary.content_urls) &&
    isObject(summary.content_urls.desktop) &&
    typeof summary.content_urls.desktop.page === 'string'
      ? summary.content_urls.desktop.page
      : `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
  return [{ snippet: truncate(extract), url: pageUrl, source: 'wikipedia' }];
}

async function buildLiveCostContext(universityName: string, country: string | null): Promise<string> {
  const signals: CostSignal[] = [];
  try {
    const ddg = await getDuckDuckGoCostSignals(universityName, country);
    signals.push(...ddg);
  } catch {
    // ignore
  }
  if (signals.length === 0) {
    try {
      const wiki = await getWikipediaCostSignal(universityName);
      signals.push(...wiki);
    } catch {
      // ignore
    }
  }
  if (signals.length === 0) {
    return 'No live web signals available; use conservative realistic estimates and clearly state assumptions.';
  }
  const deduped = Array.from(new Map(signals.map((s) => [`${s.snippet}|${s.url || ''}`, s])).values()).slice(0, 5);
  return deduped
    .map((s, idx) => `${idx + 1}. [${s.source}] ${s.snippet}${s.url ? ` (source: ${s.url})` : ''}`)
    .join('\n');
}

/**
 * Enrich one university with full recommendation data using AI. Returns university-specific fallback if AI fails.
 * Retries once before returning fallback so the same flow as shortlist "i" button works reliably.
 */
export async function enrichOneRecommendation(
  profileInput: ProfileInput,
  universityName: string,
  country: string | null
): Promise<EnrichedRecommendation> {
  const fallback = () => getFallback(universityName);
  const location = country ? `${universityName}, ${country}` : universityName;
  const budgetStr =
    profileInput.budgetMax != null || profileInput.budgetMin != null
      ? `${profileInput.budgetMin ?? '?'}–${profileInput.budgetMax ?? '?'} ${profileInput.budgetCurrency}`
      : 'Not specified';
  const countriesStr = profileInput.preferredCountries?.length ? profileInput.preferredCountries.join(', ') : 'Any';
  const currentYear = new Date().getFullYear();
  const liveCostContext = await buildLiveCostContext(universityName, country);

  const prompt = `You are an expert study-abroad admissions strategist. For this ONE university, return a HIGH-DETAIL decision brief in JSON.

University: ${location}
Current year: ${currentYear}

Student profile:
- Education: ${profileInput.educationLevel}, ${profileInput.currentDegree} in ${profileInput.major}, graduation ${profileInput.graduationYear}, GPA ${profileInput.gpa ?? 'N/A'}
- Target: ${profileInput.intendedDegree} in ${profileInput.targetField}, Intake ${profileInput.targetIntakeSeason ?? 'Fall'} ${profileInput.targetIntakeYear}
- Budget: ${budgetStr}
- Preferred countries: ${countriesStr}

Live web signals for costs/funding (use these as grounding hints, prioritize official university pages when present):
${liveCostContext}

Return ONLY valid JSON with no markdown, no code fences, no extra text:
{"recommendation":{"category":"Dream|Target|Safe","fitScore":0-100,"whyItFits":"4-7 lines with clear sections separated by newline","risks":["4-8 specific risks with mitigation hints"],"acceptanceChance":"Low|Medium|High","costLevel":"Low|Medium|High","costAnalysis":"4-8 lines covering tuition, living, total, budget fit, funding options","tuition":25000,"livingCost":12000,"currency":"USD","nextSteps":"6-10 numbered action steps with timeline and priority"}}

QUALITY RULES (MANDATORY):
- WhyItFits must be university-specific and profile-specific. Mention the university name at least once.
- whyItFits should include: program fit, profile match, career outcomes/ROI, and a final verdict.
- risks must be 4-8 concrete bullets, not generic. Include at least one risk about admission competitiveness and one about profile gap.
- costAnalysis must include annual tuition, annual living, 2-year total estimate, budget-fit verdict, scholarship/funding angle, and mention that estimates are aligned to ${currentYear} best-available public information.
- nextSteps must be a practical plan (numbered) for the next 4-12 weeks and include at least one "must-do this week" item.
- Use realistic numbers for ${universityName}. Use the live web signals above when relevant; if uncertain, use reasonable estimates and state assumptions in text.
- Keep output useful for a student deciding whether to LOCK this university.

NUMERIC RULES:
- tuition and livingCost must be numbers (annual USD integer) when possible.
- If unknown, use null.
- Typical ranges: tuition 15000-70000, living 8000-30000.`;

  const extractText = (resp: any): string => {
    let text = '';
    if (resp?.candidates?.length) {
      for (const c of resp.candidates) {
        if (c?.content?.parts?.length) {
          for (const p of c.content.parts) {
            if ((p as any).text) text += (p as any).text;
          }
        }
      }
    }
    if (resp?.text && typeof resp.text === 'function') {
      try {
        const t = resp.text();
        if (t && t.length > text.length) text = t;
      } catch {
        // ignore
      }
    }
    return text;
  };

  const runOnce = async (useFallback = false): Promise<EnrichedRecommendation | null> => {
    try {
      const model = useFallback ? getChatModelFallback() : getChatModelPrimary();
      const genConfig = {
        responseMimeType: 'application/json',
        maxOutputTokens: 10000,
        temperature: 0.4,
      } as any;
      let result = await model.generateContent({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: genConfig,
      });

      let rawText = extractText(result.response);

      let parsed = safeJsonParse(rawText);
      if (!parsed || typeof parsed !== 'object') {
        try {
          const plainConfig = { maxOutputTokens: 10000, temperature: 0.3 } as any;
          const plainResult = await model.generateContent({
            contents: [{ role: 'user', parts: [{ text: prompt + '\n\nReply with ONLY a valid JSON object, no markdown, no explanation outside JSON.' }] }],
            generationConfig: plainConfig,
          });
          const plainText = extractText(plainResult.response);
          if (plainText.length > rawText.length) rawText = plainText;
          parsed = safeJsonParse(rawText);
        } catch {
          // ignore
        }
      }

      if (!parsed || typeof parsed !== 'object') return null;
      const r = (parsed as any).recommendation ?? parsed;
      if (!r || typeof r !== 'object') return null;

      const whyItFits = String(r?.whyItFits ?? '').trim().slice(0, 1800) || getFallback(universityName).whyItFits;
      const risks = Array.isArray(r?.risks)
        ? r.risks.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 8)
        : getFallback(universityName).risks;
      if (risks.length === 0) risks.push('Review fit with your profile');

      const acceptanceChance: EnrichedRecommendation['acceptanceChance'] =
        r?.acceptanceChance === 'Low' || r?.acceptanceChance === 'High' ? r.acceptanceChance : 'Medium';
      const costLevel: EnrichedRecommendation['costLevel'] =
        r?.costLevel === 'Low' || r?.costLevel === 'High' ? r.costLevel : 'Medium';
      const tuition = toNumber((r as any)?.tuition ?? (r as any)?.tuitionPerYear ?? (r as any)?.annualTuition) ?? null;
      const livingCost = toNumber((r as any)?.livingCost ?? (r as any)?.living ?? (r as any)?.livingExpenses) ?? null;
      const currency = r?.currency ? String(r.currency).trim() : 'USD';
      const calibrated = calibrateRecommendation(profileInput, {
        acceptanceChance,
        costLevel,
        tuition,
        livingCost,
        currency,
        whyItFits,
      });

      const out: EnrichedRecommendation = {
        category: calibrated.category,
        fitScore: calibrated.fitScore,
        whyItFits,
        risks,
        acceptanceChance,
        costLevel,
        costAnalysis: r?.costAnalysis ? String(r.costAnalysis).trim().slice(0, 1800) : getFallback(universityName).costAnalysis,
        tuition,
        livingCost,
        currency,
        nextSteps: r?.nextSteps ? String(r.nextSteps).trim().slice(0, 2200) : getFallback(universityName).nextSteps,
      };
      return out;
    } catch (e: any) {
      if (!useFallback && (isTransientModelError(e) || isModelNotFound(e))) {
        console.warn('[Enrich] Primary model failed, retrying with fallback:', getChatModelPrimaryId(), e?.message);
        return runOnce(true);
      }
      console.warn('[Enrich] AI call failed:', e?.message ?? e);
      return null;
    }
  };

  // First attempt (primary model; on 404/HTML retries with fallback inside runOnce)
  let result = await runOnce(false);
  if (result != null && !looksLikeFallback(result.whyItFits) && isRichRecommendation(result)) return result;
  if (result != null && !looksLikeFallback(result.whyItFits)) {
    console.warn('[Enrich] First attempt returned shallow content, retrying for richer output:', universityName);
  }
  // Retry once before returning fallback (same flow as shortlist "i" enrich)
  result = await runOnce(false);
  if (result != null && !looksLikeFallback(result.whyItFits)) return result;
  console.warn('[Enrich] Returning fallback for', universityName, '(AI did not return valid data)');
  return fallback();
}
