/**
 * Generate 6–12 university recommendations for the Discover page from profile only.
 * Uses the shared discover model adapter. Fallback: suggested by profile countries.
 * Does not touch shortlist or AI Counsellor flows.
 */

import { getDiscoverModel } from '../services/aiModelService.js';
import { getUniversitiesByCountries, toSlugPublic } from './universityNormalizer.js';
const DISCOVER_MAX_OUTPUT_TOKENS = Number(process.env.DISCOVER_MAX_OUTPUT_TOKENS || 1600);

export type DiscoverProfileInput = {
  educationLevel: string;
  currentDegree: string;
  major: string;
  graduationYear: number;
  gpa: number | null;
  cgpaScale?: string | null;
  intendedDegree: string;
  targetField: string;
  targetIntakeYear: number;
  targetIntakeSeason: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
  fundingType?: string | null;
  preferredCountries: string[];
  englishTest: string | null;
  englishScore?: number | null;
  englishStatus: string | null;
  gmatGre: string | null;
  gmatGreScore?: number | null;
  gmatGreStatus: string | null;
  workExperience: number | null;
  researchExperience: boolean;
};

export type DiscoverRecommendation = {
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
};

function parseNameCountry(full: string): { name: string; country: string } {
  const s = (full || '').trim();
  const lastComma = s.lastIndexOf(',');
  if (lastComma > 0) {
    return {
      name: s.slice(0, lastComma).trim(),
      country: s.slice(lastComma + 1).trim(),
    };
  }
  return { name: s, country: '' };
}

function toId(name: string): string {
  return toSlugPublic(name);
}

/** Try to repair truncated JSON by closing open brackets/braces in correct order, then parse. */
function tryRepairAndParse(text: string): { recommendations?: Array<Record<string, unknown>> } | null {
  const stack: string[] = [];
  let inString: '"' | null = null;
  let escape = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escape) {
        escape = false;
        continue;
      }
      if (c === '\\') {
        escape = true;
        continue;
      }
      if (c === inString) {
        inString = null;
        continue;
      }
      continue;
    }
    if (c === '"') {
      inString = '"';
      continue;
    }
    if (c === '{') {
      stack.push('}');
      continue;
    }
    if (c === '[') {
      stack.push(']');
      continue;
    }
    if (c === '}' || c === ']') {
      stack.pop();
    }
  }
  if (stack.length === 0 && !inString) return null;
  const suffix = (inString ? '"' : '') + stack.reverse().join('');
  const repaired = text + suffix;
  try {
    const parsed = JSON.parse(repaired);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

const safeJsonParse = (raw: string): { recommendations?: Array<Record<string, unknown>> } | null => {
  let text = raw.trim();
  // Strip markdown code fences if present (e.g. ```json ... ```)
  const fenceMatch = text.match(/^```(?:json)?\s*([\s\S]*?)```$/s);
  if (fenceMatch) text = fenceMatch[1].trim();
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    // Often the model truncates mid-response (e.g. mid-string); try repairing brackets first
    const repaired = tryRepairAndParse(text);
    if (repaired?.recommendations?.length) return repaired;
    const match = text.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        const repairedMatch = tryRepairAndParse(match[0]);
        if (repairedMatch?.recommendations?.length) return repairedMatch;
        return null;
      }
    }
    return null;
  }
};

const COUNTRY_CODE_TO_NAME: Record<string, string> = {
  US: 'United States',
  CA: 'Canada',
  UK: 'United Kingdom',
  DE: 'Germany',
  AU: 'Australia',
  NL: 'Netherlands',
  IE: 'Ireland',
  FR: 'France',
  SG: 'Singapore',
};

/** European countries for region filter when user says "Europe". */
const EUROPEAN_COUNTRIES = new Set([
  'Albania', 'Andorra', 'Armenia', 'Austria', 'Azerbaijan', 'Belarus', 'Belgium', 'Bosnia and Herzegovina',
  'Bulgaria', 'Croatia', 'Cyprus', 'Czech Republic', 'Denmark', 'Estonia', 'Finland', 'France', 'Georgia',
  'Germany', 'Greece', 'Hungary', 'Iceland', 'Ireland', 'Italy', 'Kazakhstan', 'Kosovo', 'Latvia',
  'Liechtenstein', 'Lithuania', 'Luxembourg', 'Malta', 'Moldova', 'Monaco', 'Montenegro', 'Netherlands',
  'North Macedonia', 'Norway', 'Poland', 'Portugal', 'Romania', 'Russia', 'San Marino', 'Serbia',
  'Slovakia', 'Slovenia', 'Spain', 'Sweden', 'Switzerland', 'Turkey', 'Ukraine', 'United Kingdom',
]);

/** If searchQuery specifies a region/country, return allowed country names; otherwise null. Used to post-filter results. */
function getGeoFilterCountries(searchQuery: string | undefined): Set<string> | null {
  const q = (searchQuery || '').trim().toLowerCase();
  if (!q) return null;
  if (q.includes('europe')) return EUROPEAN_COUNTRIES;
  if (q.includes('asia')) return new Set(['China', 'Japan', 'South Korea', 'Singapore', 'Hong Kong', 'India', 'Malaysia', 'Thailand', 'Vietnam', 'Indonesia', 'Philippines', 'Taiwan', 'United Arab Emirates']);
  if (q.includes('uk') || q.includes('united kingdom')) return new Set(['United Kingdom']);
  if (q.includes('usa') || q.includes('united states') || q.includes(' u.s.') || q.includes(' us ')) return new Set(['United States']);
  if (q.includes('canada')) return new Set(['Canada']);
  if (q.includes('australia')) return new Set(['Australia']);
  if (q.includes('germany')) return new Set(['Germany']);
  if (q.includes('france')) return new Set(['France']);
  if (q.includes('netherlands')) return new Set(['Netherlands']);
  if (q.includes('ireland')) return new Set(['Ireland']);
  return null;
}

/** Fallback: suggested by profile countries with dummy cost/risk/acceptance */
function getFallbackRecommendations(profile: DiscoverProfileInput): DiscoverRecommendation[] {
  const raw = profile.preferredCountries ?? [];
  const countries = raw.map((c) => (c.length <= 3 ? (COUNTRY_CODE_TO_NAME[c.toUpperCase()] ?? c) : c));
  const list = getUniversitiesByCountries(countries.length ? countries : [], 12);
  return list.map((u, i) => {
    const tier = i % 3;
    const costLevel: 'Low' | 'Medium' | 'High' = tier === 0 ? 'Medium' : tier === 1 ? 'High' : 'Low';
    const acceptanceLikelihood: 'Low' | 'Medium' | 'High' = tier === 0 ? 'Medium' : tier === 1 ? 'Low' : 'High';
    const riskLevel: 'Low' | 'Medium' | 'High' = tier === 0 ? 'Medium' : tier === 1 ? 'High' : 'Low';
    return {
      id: u.id,
      name: u.name,
      country: u.country || '',
      costLevel,
      acceptanceLikelihood,
      riskLevel,
      tuition: tier === 0 ? 35000 : tier === 1 ? 50000 : 25000,
      livingCost: 15000,
      currency: profile.budgetCurrency || 'USD',
      whyItFits: `Suggested based on your preferred countries and profile. Check program fit and costs on the university site.`,
      keyRisks: ['Review admission requirements', 'Confirm funding options'],
    };
  });
}

/**
 * Generate 6–12 discover recommendations from profile. Optionally filter/prioritize by searchQuery (e.g. for AI Search).
 * Uses AI; on failure returns fallback. Returns same shape: id, name, country, costLevel, acceptanceLikelihood, riskLevel, tuition, livingCost, currency, whyItFits, keyRisks.
 */
export async function generateDiscoverRecommendations(
  profile: DiscoverProfileInput,
  searchQuery?: string
): Promise<DiscoverRecommendation[]> {
  try {
    const model = getDiscoverModel();
    const budgetStr =
      profile.budgetMax != null || profile.budgetMin != null
        ? `${profile.budgetMin ?? '?'}–${profile.budgetMax ?? '?'} ${profile.budgetCurrency}`
        : 'Not specified';
    const preferredRaw = profile.preferredCountries ?? [];
    const preferredNames = preferredRaw.map((c) => (c.length <= 3 ? (COUNTRY_CODE_TO_NAME[c.toUpperCase()] ?? c) : c));
    const countriesStr = preferredNames.length ? preferredNames.join(', ') : 'Any';
    const geographyStrict =
      preferredNames.length > 0
        ? `\n\nSTRICT GEOGRAPHY: The user's preferred countries are: ${countriesStr}. You MUST recommend ONLY universities located in these countries. Do not recommend universities from any other country. Every "university" field must end with ", " followed by one of these exact country names.`
        : '';

    const searchHint = searchQuery && searchQuery.trim()
      ? `\n\nIMPORTANT: The user ran this search: "${searchQuery.trim()}".
- Prioritize universities that match this search (e.g. field, affordability, program type) while considering their profile above.
- STRICT GEOGRAPHY: If the search specifies a geographic area (e.g. "in Europe", "in Canada", "UK", "Europe", "Asia"), you MUST return ONLY universities in that area. Do not include universities from other regions or countries.`
      : '';

    const prompt = `You are an expert study-abroad counsellor. Based on this student profile, recommend 6 to 12 universities for them to discover. Mix of Dream (reach), Target (match), and Safe (high acceptance). Consider: profile, budget, country preferences.${geographyStrict}${searchHint}

Profile:
- Education: ${profile.educationLevel}, ${profile.currentDegree} in ${profile.major}, graduation ${profile.graduationYear}, GPA ${profile.gpa ?? 'N/A'}
- Target: ${profile.intendedDegree} in ${profile.targetField}, Intake ${profile.targetIntakeSeason ?? 'Fall'} ${profile.targetIntakeYear}
- Budget: ${budgetStr}
- Preferred countries (recommend ONLY from these): ${countriesStr}
- Funding: ${profile.fundingType ?? 'Not specified'}
- Exams: ${profile.englishTest ?? 'N/A'}${profile.englishScore != null ? ` ${profile.englishScore}` : ''} (${profile.englishStatus ?? 'N/A'}), ${profile.gmatGre ?? 'N/A'}${profile.gmatGreScore != null ? ` ${profile.gmatGreScore}` : ''} (${profile.gmatGreStatus ?? 'N/A'})
- Work: ${profile.workExperience ?? 0} yrs, Research: ${profile.researchExperience ? 'Yes' : 'No'}

Return ONLY valid JSON (no markdown):
{
  "recommendations": [
    {
      "university": "Full University Name, Country",
      "category": "Dream|Target|Safe",
      "fitScore": 0-100,
      "whyItFits": "1-2 sentences why this university fits.",
      "risks": ["risk1", "risk2"],
      "acceptanceChance": "Low|Medium|High",
      "costLevel": "Low|Medium|High",
      "tuition": number or null,
      "livingCost": number or null,
      "currency": "USD|CAD|GBP|etc"
    }
  ]
}

CRITICAL: university must be "Full University Name, Country" (e.g. "Stanford University, United States"). Return 6-12 universities.`;

    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        maxOutputTokens: DISCOVER_MAX_OUTPUT_TOKENS,
        temperature: 0.4,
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
    if (response?.text && typeof response.text === 'function') {
      try {
        const fullText = response.text();
        if (fullText && fullText.length > rawText.length) rawText = fullText;
      } catch {
        // ignore
      }
    }

    const parsed = safeJsonParse(rawText);
    if (!parsed?.recommendations || !Array.isArray(parsed.recommendations)) {
      const excerpt = typeof rawText === 'string' ? rawText.slice(0, 2000) : String(rawText).slice(0, 2000);
      console.warn('Discover recommendations: AI did not return valid list. Raw length:', rawText?.length ?? 0, 'parsed keys:', parsed ? Object.keys(parsed) : 'null');
      console.warn('Discover recommendations: raw response excerpt:', excerpt);
      if (searchQuery) {
        throw new Error('Failed to fetch recommendations. The AI did not return a valid list. Please try again.');
      }
      return getFallbackRecommendations(profile);
    }

    const normalized: DiscoverRecommendation[] = [];
    for (const r of parsed.recommendations.slice(0, 12)) {
      const raw = String(r?.university ?? r?.name ?? '').trim();
      if (raw.length < 5) continue;
      const { name, country } = parseNameCountry(raw);
      const acceptanceChance: 'Low' | 'Medium' | 'High' = r?.acceptanceChance === 'Low' || r?.acceptanceChance === 'High' ? (r.acceptanceChance as 'Low' | 'High') : 'Medium';
      const costLevel: 'Low' | 'Medium' | 'High' = r?.costLevel === 'Low' || r?.costLevel === 'High' ? (r.costLevel as 'Low' | 'High') : 'Medium';
      const risks = Array.isArray(r?.risks) ? (r.risks as string[]).map((x) => String(x).trim()).filter(Boolean).slice(0, 3) : [];
      const riskLevel: 'Low' | 'Medium' | 'High' = risks.length >= 2 ? 'Medium' : risks.length === 1 ? 'Low' : 'Medium';
      normalized.push({
        id: toId(name),
        name,
        country: country || '',
        costLevel,
        acceptanceLikelihood: acceptanceChance,
        riskLevel,
        tuition: typeof r?.tuition === 'number' ? r.tuition : null,
        livingCost: typeof r?.livingCost === 'number' ? r.livingCost : null,
        currency: (r?.currency != null && String(r.currency).trim() !== '') ? String(r.currency).trim() : (profile.budgetCurrency || 'USD'),
        whyItFits: (r?.whyItFits != null && String(r.whyItFits).trim() !== '') ? String(r.whyItFits).trim().slice(0, 300) : 'Good fit for your profile and goals.',
        keyRisks: risks,
      });
    }

    if (normalized.length < 3) {
      console.warn('Discover recommendations: fewer than 3 valid items; count:', normalized.length, 'searchQuery:', searchQuery ?? '');
      if (searchQuery) {
        throw new Error('Failed to fetch recommendations. The AI returned too few valid universities. Please try again.');
      }
      if (normalized.length >= 1) {
        const fallback = getFallbackRecommendations(profile);
        const existingIds = new Set(normalized.map((u) => u.id));
        const extra = fallback.filter((u) => !existingIds.has(u.id)).slice(0, Math.max(0, 6 - normalized.length));
        console.warn('Discover recommendations: using', normalized.length, 'AI item(s) +', extra.length, 'fallback');
        return [...normalized, ...extra];
      }
      return getFallbackRecommendations(profile);
    }

    // Post-filter by geography when search specifies a region/country (e.g. "Europe" must not include Canada)
    let list: DiscoverRecommendation[] = normalized;
    const geoFilter = getGeoFilterCountries(searchQuery);
    if (geoFilter && geoFilter.size > 0) {
      const filtered = list.filter((u) => geoFilter.has(u.country.trim()));
      if (filtered.length >= 3) list = filtered;
      else if (filtered.length > 0) list = filtered;
      else if (searchQuery) {
        throw new Error('Failed to fetch recommendations. No universities matched the requested region. Please try a different search.');
      }
    }

    // Enforce profile preferred countries: only return universities in the user's preferred countries
    if (preferredNames.length > 0) {
      const allowedSet = new Set(preferredNames.map((c) => c.trim().toLowerCase()));
      const inPreferred = list.filter((u) => allowedSet.has(u.country.trim().toLowerCase()));
      if (inPreferred.length >= 3) list = inPreferred;
      else if (inPreferred.length > 0) list = inPreferred;
      else list = getFallbackRecommendations(profile);
    }

    return list;
  } catch (err: any) {
    console.warn('Discover recommendations: AI failed', err?.message || err, 'searchQuery:', searchQuery ?? '');
    if (searchQuery) {
      throw err;
    }
    return getFallbackRecommendations(profile);
  }
}
