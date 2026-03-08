/**
 * Generate exactly 3 university recommendations (Dream, Target, Safe) from profile only.
 * Step 1 of University Shortlisting Flow. Uses the shared AI model adapter; fallback: fixed mock.
 */

import { getChatModel } from '../services/aiModelService.js';
import { calibrateRecommendation, enforceTriadCategories } from './recommendationScoring.js';

export type ProfileInput = {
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
};

export type InitialShortlistRecommendation = {
  university: string; // "University Name, Country"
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

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'university';
}

export function getSlugFromRecommendation(rec: InitialShortlistRecommendation): string {
  return toSlug(rec.university);
}

/** Fallback when AI fails or returns invalid data: 3 fixed recommendations, each with distinct copy */
const FALLBACK_RECOMMENDATIONS: InitialShortlistRecommendation[] = [
  {
    university: 'Stanford University, United States',
    category: 'Dream',
    fitScore: 65,
    whyItFits: 'Stanford’s program is world-leading in your field but highly selective; your profile is competitive for consideration. Focus on research fit and standout LORs.',
    risks: ['Very competitive', 'High cost'],
    acceptanceChance: 'Low',
    costLevel: 'High',
    costAnalysis: 'Stanford: high tuition and Bay Area living costs; merit and need-based aid available but limited for international students.',
    tuition: 55000,
    livingCost: 25000,
    currency: 'USD',
    nextSteps: 'Aim for top test scores and a clear research narrative; apply early.',
  },
  {
    university: 'University of Toronto, Canada',
    category: 'Target',
    fitScore: 78,
    whyItFits: 'U of T offers a strong match for your degree and field, with good recognition globally. Toronto is a major hub; admission is competitive but realistic for your profile.',
    risks: ['Competitive for international students'],
    acceptanceChance: 'Medium',
    costLevel: 'Medium',
    costAnalysis: 'U of T: tuition and living costs in Toronto are moderate for Canada; check program-specific fees and funding options.',
    tuition: 45000,
    livingCost: 18000,
    currency: 'CAD',
    nextSteps: 'Meet English requirements (if applicable) and highlight fit with your target department.',
  },
  {
    university: 'University of Waterloo, Canada',
    category: 'Safe',
    fitScore: 82,
    whyItFits: 'Waterloo is known for co-op and industry links in your area; acceptance tends to be more achievable for strong applicants. Good option to balance reach and safety.',
    risks: ['Co-op placement competitive'],
    acceptanceChance: 'Medium',
    costLevel: 'Medium',
    costAnalysis: 'Waterloo: tuition and living in Ontario; co-op earnings can help offset costs. Program-specific scholarships available.',
    tuition: 42000,
    livingCost: 15000,
    currency: 'CAD',
    nextSteps: 'Emphasize relevant experience and interest in co-op; submit a focused application.',
  },
];

const safeJsonParse = (raw: string): { recommendations?: InitialShortlistRecommendation[] } | null => {
  try {
    const parsed = JSON.parse(raw.trim());
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch {
        const repaired = match[0]
          .replace(/,(\s*[}\]])/g, '$1')
          .replace(/([{,]\s*)(\w+)(\s*):/g, '$1"$2"$3:')
          .replace(/:\s*'([^']*)'/g, ': "$1"');
        try {
          return JSON.parse(repaired);
        } catch {
          return null;
        }
      }
    }
    return null;
  }
};

/**
 * Generate exactly 3 universities (1 Dream, 1 Target, 1 Safe) from profile only.
 * Uses AI model adapter. On AI failure or invalid response, returns 3 fixed mock recommendations.
 */
export async function generateInitialShortlistFromProfile(profile: ProfileInput): Promise<InitialShortlistRecommendation[]> {
  try {
    const model = getChatModel();

    const budgetStr = profile.budgetMax != null || profile.budgetMin != null
      ? `${profile.budgetMin ?? '?'}–${profile.budgetMax ?? '?'} ${profile.budgetCurrency}`
      : 'Not specified';
    const countriesStr = profile.preferredCountries?.length ? profile.preferredCountries.join(', ') : 'Any';

    const prompt = `You are an expert study-abroad counsellor. Based ONLY on this student profile, recommend exactly 3 universities: 1 Dream (reach), 1 Target (match), 1 Safe (high acceptance). Consider: profile, budget, country preferences, and competition level.

Profile:
- Education: ${profile.educationLevel}, ${profile.currentDegree} in ${profile.major}, graduation ${profile.graduationYear}, GPA ${profile.gpa ?? 'N/A'}
- Target: ${profile.intendedDegree} in ${profile.targetField}, Intake ${profile.targetIntakeSeason ?? 'Fall'} ${profile.targetIntakeYear}
- Budget: ${budgetStr}
- Preferred countries: ${countriesStr}
- Exams: ${profile.englishTest ?? 'N/A'} (${profile.englishStatus ?? 'N/A'}), ${profile.gmatGre ?? 'N/A'} (${profile.gmatGreStatus ?? 'N/A'})
- Work: ${profile.workExperience ?? 0} yrs, Research: ${profile.researchExperience ? 'Yes' : 'No'}

Return ONLY valid JSON (no markdown):
{
  "recommendations": [
    {
      "university": "Full University Name, Country",
      "category": "Dream",
      "fitScore": 0-100,
      "whyItFits": "2-4 full sentences (minimum ~120 characters): why THIS university fits the student's profile. Mention the university by name, its strengths in their field, and how it matches their goals. Never use a one-line or single-sentence summary.",
      "risks": ["risk1", "risk2"],
      "acceptanceChance": "Low|Medium|High",
      "costLevel": "Low|Medium|High",
      "costAnalysis": "2-3 sentences: costs for THIS university (tuition, living, aid). Name the university and location.",
      "tuition": number or null,
      "livingCost": number or null,
      "currency": "USD|CAD|etc",
      "nextSteps": "2-3 sentences: concrete next steps for THIS university. Be specific to this school."
    },
    { "category": "Target", ... },
    { "category": "Safe", ... }
  ]
}

CRITICAL: Each of the 3 universities MUST have a UNIQUE, PERSONALIZED summary. whyItFits, costAnalysis, and nextSteps must be distinct and specific to each university—no duplicate or copy-pasted text. costAnalysis and nextSteps are required and must be specific to that university's name, location, and costs. Do NOT repeat the same or similar text across universities. Order: first Dream, then Target, then Safe. university must be "Name, Country".`;

    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        maxOutputTokens: 10000,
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
      console.warn('Shortlist from profile: AI did not return valid recommendations; using fallback');
      return FALLBACK_RECOMMENDATIONS;
    }

    const normalized: InitialShortlistRecommendation[] = parsed.recommendations
      .slice(0, 5)
      .map((r: any) => ({
        university: String(r?.university || '').trim(),
        category: r?.category === 'Dream' || r?.category === 'Target' || r?.category === 'Safe' ? r.category : 'Target',
        fitScore: Math.max(0, Math.min(100, Number(r?.fitScore) || 50)),
        whyItFits: String(r?.whyItFits || '').trim().slice(0, 500),
        risks: Array.isArray(r?.risks) ? r.risks.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 5) : [],
        acceptanceChance: r?.acceptanceChance === 'Low' || r?.acceptanceChance === 'High' ? r.acceptanceChance : 'Medium',
        costLevel: r?.costLevel === 'Low' || r?.costLevel === 'High' ? r.costLevel : 'Medium',
        costAnalysis: r?.costAnalysis ? String(r.costAnalysis).trim().slice(0, 500) : undefined,
        tuition: typeof r?.tuition === 'number' ? r.tuition : undefined,
        livingCost: typeof r?.livingCost === 'number' ? r.livingCost : undefined,
        currency: r?.currency ? String(r.currency).trim() : undefined,
        nextSteps: r?.nextSteps ? String(r.nextSteps).trim().slice(0, 500) : undefined,
      }))
      .filter((r) => r.university.length >= 5);

    if (normalized.length < 3) {
      console.warn('Shortlist from profile: fewer than 3 valid items; using fallback');
      return FALLBACK_RECOMMENDATIONS;
    }

    // Reject if any whyItFits is too short (one-liner / fallback quality)
    const tooShort = normalized.some((r) => (r.whyItFits || '').trim().length < 80);
    if (tooShort) {
      console.warn('Shortlist from profile: at least one whyItFits shorter than 80 characters; using fallback');
      return FALLBACK_RECOMMENDATIONS;
    }

    // Detect duplicate or near-identical summaries (AI sometimes repeats for 2+ universities)
    const whyItFitsSet = new Set<string>();
    let hasDuplicateSummary = false;
    for (const r of normalized) {
      const key = r.whyItFits.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 150);
      if (whyItFitsSet.has(key)) {
        hasDuplicateSummary = true;
        break;
      }
      whyItFitsSet.add(key);
    }
    if (hasDuplicateSummary) {
      console.warn('Shortlist from profile: duplicate or same summary across universities; using fallback');
      return FALLBACK_RECOMMENDATIONS;
    }

    // Recompute fit/category with deterministic scoring to avoid LLM drift.
    const rescored = normalized.map((r) => {
      const calibrated = calibrateRecommendation(profile, {
        acceptanceChance: r.acceptanceChance,
        costLevel: r.costLevel,
        tuition: r.tuition ?? null,
        livingCost: r.livingCost ?? null,
        currency: r.currency ?? null,
        whyItFits: r.whyItFits,
      });
      return {
        ...r,
        fitScore: calibrated.fitScore,
        category: calibrated.category,
      };
    });

    // Keep top 3 by score and enforce one each: Dream/Target/Safe.
    const top3 = [...rescored]
      .sort((a, b) => b.fitScore - a.fitScore)
      .slice(0, 3);
    const triad = enforceTriadCategories(top3);
    const ordered = [...triad].sort((a, b) => {
      const order = { Dream: 0, Target: 1, Safe: 2 };
      return (order[a.category] ?? 1) - (order[b.category] ?? 1);
    });
    return ordered;
  } catch (err: any) {
    console.warn('Shortlist from profile: AI failed', err?.message || err, '; using fallback');
    return FALLBACK_RECOMMENDATIONS;
  }
}
