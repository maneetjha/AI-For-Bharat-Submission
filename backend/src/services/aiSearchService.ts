/**
 * Dedicated AI Search for Discover University using Bedrock.
 * Returns normalized JSON so Discover flow stays unchanged.
 */

import { getAiSearchModel, getAiSearchModelPrimaryId, getGenerativeModelByIdForAiSearch } from './aiModelService.js';
import { toSlugPublic } from '../utils/universityNormalizer.js';
import { enrichUniversitiesWithLiveWeb, shouldRunLiveWeb, getLiveWebMode } from './liveWebSearchService.js';

export type AiSearchUniversityItem = {
  id: string;
  name: string;
  country: string;
  costLevel: 'Low' | 'Medium' | 'High';
  acceptanceLikelihood: 'Low' | 'Medium' | 'High';
  riskLevel: 'Low' | 'Medium' | 'High';
  tuition: number | null;
  livingCost: number | null;
  currency: string;
  whyItFits: string;
  keyRisks: string[];
  sourceLinks?: string[];
};

export type AiSearchResult = {
  universities: AiSearchUniversityItem[];
  citations?: { webSearchQueries?: string[]; groundingChunks?: unknown[] };
};

type QueryIntent = {
  wantsAffordability: boolean;
  mentionsComputerScience: boolean;
};

function parseLocationToCountry(location: string): string {
  const s = (location || '').trim();
  const lastComma = s.lastIndexOf(',');
  if (lastComma > 0) return s.slice(lastComma + 1).trim();
  return s;
}

function extractTextFromResponse(response: any): string {
  let raw = '';
  if (response?.candidates?.length) {
    for (const c of response.candidates) {
      if (c?.content?.parts?.length) {
        for (const p of c.content.parts) {
          if (p?.text) raw += p.text;
        }
      }
    }
  }
  return raw;
}

function detectQueryIntent(query: string): QueryIntent {
  const q = String(query || '').toLowerCase();
  const wantsAffordability =
    /\b(affordable|cheap|low cost|low-cost|budget|cost effective|cost-effective|tuition|fee)\b/.test(q);
  const mentionsComputerScience =
    /\b(computer science|cs|software|computing|data science|ai)\b/.test(q);
  return { wantsAffordability, mentionsComputerScience };
}

function classifyCostLevel(estimatedTuitionUsd: number | null | undefined): 'Low' | 'Medium' | 'High' {
  if (typeof estimatedTuitionUsd !== 'number' || Number.isNaN(estimatedTuitionUsd)) return 'Medium';
  if (estimatedTuitionUsd <= 18000) return 'Low';
  if (estimatedTuitionUsd <= 35000) return 'Medium';
  return 'High';
}

function scoreForIntent(
  u: { costLevel: 'Low' | 'Medium' | 'High'; tuition: number | null; whyItFits: string },
  intent: QueryIntent
): number {
  let score = 0;

  if (intent.wantsAffordability) {
    if (u.costLevel === 'Low') score += 6;
    else if (u.costLevel === 'Medium') score += 3;
    else score -= 2;

    if (typeof u.tuition === 'number') {
      if (u.tuition <= 20000) score += 5;
      else if (u.tuition <= 35000) score += 2;
      else score -= 2;
    }
    if (/\b(affordable|low tuition|budget|cost)\b/i.test(u.whyItFits)) score += 2;
  }

  if (intent.mentionsComputerScience && /\b(computer science|cs|ai|software|computing)\b/i.test(u.whyItFits)) {
    score += 2;
  }

  return score;
}

export type AiSearchOptions = { singleUniversityName?: string };
let aiSearchBlockedUntilMs = 0;
let aiSearchBlockedReason = '';

function isLegacyAccessError(err: unknown): boolean {
  const text = String((err as any)?.message || '').toLowerCase();
  const code = String((err as any)?.name || (err as any)?.code || '').toLowerCase();
  return code.includes('resourcenotfound') || (text.includes('legacy') && text.includes('model'));
}

function isBillingEntitlementError(err: unknown): boolean {
  const text = String((err as any)?.message || '').toLowerCase();
  const code = String((err as any)?.name || (err as any)?.code || '').toLowerCase();
  return code.includes('accessdenied') &&
    (text.includes('invalid_payment_instrument') ||
      text.includes('marketplace subscription') ||
      text.includes('payment instrument'));
}

export async function runAiSearch(query: string, options?: AiSearchOptions): Promise<AiSearchResult> {
  if (Date.now() < aiSearchBlockedUntilMs) {
    throw new Error(`AI_SEARCH_TEMP_BLOCKED:${aiSearchBlockedReason || 'billing_entitlement'}`);
  }

  let model = getAiSearchModel();
  const escapedQuery = query.replace(/"/g, '\\"');
  const singleName = options?.singleUniversityName;
  const intent = detectQueryIntent(query);

  const aiSearchModelId = process.env.BEDROCK_AI_SEARCH_MODEL_ID || process.env.BEDROCK_MODEL_ID || 'default-bedrock-model';
  const aiSearchFallbackModelId = process.env.BEDROCK_AI_SEARCH_FALLBACK_MODEL_ID || 'amazon.nova-lite-v1:0';
  console.log(
    '[AiSearchService] model-selection',
    {
      primaryEnv: aiSearchModelId,
      primaryEffective: getAiSearchModelPrimaryId(),
      fallback: aiSearchFallbackModelId,
      sharedChatModel: process.env.BEDROCK_MODEL_ID || 'unset',
      region: process.env.AWS_REGION || 'unset',
      singleUniversity: singleName || null,
    }
  );
  const tStart = Date.now();

  const prompt = singleName
    ? `You are a university search assistant.
Return details for ONLY this university as JSON:
"${singleName.replace(/"/g, '')}"

Output format (JSON only):
{
  "universities": [
    {
      "name": "Full official university name",
      "location": "Country or City, Country",
      "keyHighlights": ["highlight 1", "highlight 2"],
      "sourceLinks": ["https://official-source-1", "https://official-source-2"]
    }
  ]
}`
    : `You are a university search assistant.
User query: "${escapedQuery}"

Return 6 to 12 universities matching the query. Output JSON only:
{
  "universities": [
    {
      "name": "Full official university name",
      "location": "Country or City, Country",
      "keyHighlights": ["highlight 1", "highlight 2"],
      "whyFitsQuery": "1 short line directly tied to user query intent",
      "estimatedTuitionUsd": 25000,
      "sourceLinks": ["https://official-source-1", "https://official-source-2"]
    }
  ]
}

Ranking rules:
- Respect user constraints first (country/program/budget).
- If affordability is requested, rank lower-tuition options first and mention tuition/cost explicitly in whyFitsQuery.
- If Computer Science is requested, mention program strength for CS in whyFitsQuery.
- Prefer precise, realistic data over generic claims.`;

  let result;
  try {
    result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 2500, temperature: 0.2 },
    });
  } catch (error) {
    if (isBillingEntitlementError(error)) {
      aiSearchBlockedReason = 'invalid_payment_instrument_or_marketplace_entitlement';
      aiSearchBlockedUntilMs = Date.now() + 10 * 60 * 1000; // 10 minutes
      console.warn('[AiSearchService] Billing/entitlement blocked. Entering local-fallback-only mode for 10 minutes.');
      throw error;
    }
    if (!isLegacyAccessError(error)) throw error;
    console.warn('[AiSearchService] Primary AI search model denied as legacy, falling back to:', aiSearchFallbackModelId);
    model = getGenerativeModelByIdForAiSearch(aiSearchFallbackModelId);
    result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 2500, temperature: 0.2 },
    });
  }
  const totalMs = Date.now() - tStart;
  console.log('[AiSearchService] took', (totalMs / 1000).toFixed(2), 's');
  const jsonText = extractTextFromResponse(result.response);

  let parsed: {
    universities?: Array<{
      name?: string;
      location?: string;
      keyHighlights?: string[];
      whyFitsQuery?: string;
      estimatedTuitionUsd?: number | null;
      sourceLinks?: string[];
    }>;
  } | null = null;
  try {
    const trimmed = jsonText.trim();
    const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
    if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
    else parsed = JSON.parse(trimmed);
  } catch (e) {
    console.warn('[AiSearchService] Step 2: failed to parse JSON:', jsonText?.slice(0, 500));
    throw new Error('Failed to fetch recommendations. Please try again.');
  }

  if (!parsed?.universities || !Array.isArray(parsed.universities)) {
    console.warn('[AiSearchService] No universities array in Step 2:', parsed ? Object.keys(parsed) : 'null');
    throw new Error('Failed to fetch recommendations. Please try again.');
  }

  let universities: AiSearchUniversityItem[] = parsed.universities.slice(0, singleName ? 1 : 12).map((u) => {
    const name = String(u?.name ?? '').trim() || 'Unknown';
    const location = String(u?.location ?? '').trim();
    const country = parseLocationToCountry(location) || location;
    const highlights = Array.isArray(u?.keyHighlights) ? (u.keyHighlights as string[]).filter((x) => typeof x === 'string').slice(0, 3) : [];
    const sourceLinks = Array.isArray(u?.sourceLinks) ? (u.sourceLinks as string[]).filter((x) => typeof x === 'string').slice(0, 3) : [];
    const whyFitsQuery = String(u?.whyFitsQuery ?? '').trim();
    const tuition = typeof u?.estimatedTuitionUsd === 'number' && Number.isFinite(u.estimatedTuitionUsd)
      ? Math.max(0, Math.round(u.estimatedTuitionUsd))
      : null;
    const costLevel = classifyCostLevel(tuition);
    const intentNotes: string[] = [];
    if (intent.wantsAffordability) {
      if (typeof tuition === 'number') {
        intentNotes.push(`Estimated tuition around USD ${tuition.toLocaleString()} per year.`);
      } else {
        intentNotes.push('Affordability is considered; verify latest tuition on official site.');
      }
    }
    if (intent.mentionsComputerScience) {
      intentNotes.push('Includes Computer Science fit based on query intent.');
    }
    return {
      id: toSlugPublic(name),
      name,
      country,
      costLevel,
      acceptanceLikelihood: 'Medium' as const,
      riskLevel: 'Medium' as const,
      tuition,
      livingCost: null,
      currency: 'USD',
      whyItFits: [whyFitsQuery, highlights.length > 0 ? highlights.join('. ') : '', intentNotes.join(' ')]
        .filter((x) => x.length > 0)
        .join(' ')
        .trim() || 'Relevant to your search.',
      keyRisks: [],
      sourceLinks: sourceLinks.length > 0 ? sourceLinks : undefined,
    };
  });
  if (singleName && universities.length > 1) {
    const lower = singleName.toLowerCase();
    const match = universities.find((u) => u.name.toLowerCase().includes(lower) || lower.includes(u.name.toLowerCase()));
    universities = match ? [match] : universities.slice(0, 1);
  }

  if (!singleName) {
    universities = universities
      .map((u) => ({ u, s: scoreForIntent(u, intent) }))
      .sort((a, b) => {
        if (b.s !== a.s) return b.s - a.s;
        const tA = typeof a.u.tuition === 'number' ? a.u.tuition : Number.POSITIVE_INFINITY;
        const tB = typeof b.u.tuition === 'number' ? b.u.tuition : Number.POSITIVE_INFINITY;
        return tA - tB;
      })
      .map((x) => x.u);
  }

  const liveWebRequested = shouldRunLiveWeb(query);
  if (liveWebRequested) {
    const tLive = Date.now();
    universities = await enrichUniversitiesWithLiveWeb(universities, query);
    console.log(
      '[AiSearchService] live-web enrichment took',
      ((Date.now() - tLive) / 1000).toFixed(2),
      's',
      'mode=',
      getLiveWebMode()
    );
  }

  let citations: AiSearchResult['citations'] | undefined;
  citations = liveWebRequested ? { webSearchQueries: [query] } : undefined;

  return { universities, citations };
}
