export type ChanceBand = 'Low' | 'Medium' | 'High';
export type CostBand = 'Low' | 'Medium' | 'High';
export type UniCategory = 'Dream' | 'Target' | 'Safe';

export type ScoringProfile = {
  gpa: number | null;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
  targetField: string;
  englishStatus: string | null;
  gmatGreStatus: string | null;
  workExperience: number | null;
  researchExperience: boolean;
};

export type RecommendationSignal = {
  acceptanceChance: ChanceBand;
  costLevel: CostBand;
  tuition?: number | null;
  livingCost?: number | null;
  currency?: string | null;
  whyItFits?: string | null;
};

const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

function normalizeGpaTo4(gpa: number | null): number | null {
  if (gpa == null || !Number.isFinite(gpa)) return null;
  if (gpa <= 4) return clamp(gpa, 0, 4);
  if (gpa <= 10) return clamp((gpa / 10) * 4, 0, 4);
  if (gpa <= 100) return clamp((gpa / 100) * 4, 0, 4);
  return null;
}

function profileReadinessScore(profile: ScoringProfile): number {
  const gpa4 = normalizeGpaTo4(profile.gpa);
  const gpaScore = gpa4 == null ? 58 : clamp((gpa4 / 4) * 100, 30, 98);

  const examScore = (() => {
    const e = String(profile.englishStatus || '').toLowerCase();
    const g = String(profile.gmatGreStatus || '').toLowerCase();
    const completed = (e.includes('complete') || e.includes('not required')) && (g.includes('complete') || g.includes('not required') || g.includes('na'));
    if (completed) return 85;
    if (e.includes('booked') || g.includes('booked') || e.includes('in progress') || g.includes('in progress')) return 68;
    return 50;
  })();

  const experienceScore = clamp(
    55 +
      Math.min(20, Math.max(0, Number(profile.workExperience || 0) * 3)) +
      (profile.researchExperience ? 12 : 0),
    50,
    90
  );

  return Math.round(0.58 * gpaScore + 0.25 * examScore + 0.17 * experienceScore);
}

function acceptanceScore(chance: ChanceBand): number {
  if (chance === 'High') return 86;
  if (chance === 'Low') return 36;
  return 63;
}

function affordabilityScore(profile: ScoringProfile, signal: RecommendationSignal): number {
  const budgetMax = profile.budgetMax;
  const budgetMin = profile.budgetMin;
  const tuition = signal.tuition ?? null;
  const living = signal.livingCost ?? null;
  const totalAnnual = tuition != null || living != null ? Math.max(0, (tuition || 0) + (living || 0)) : null;

  // If we have numeric costs and budget, use ratio-based scoring.
  if (totalAnnual != null && budgetMax != null && budgetMax > 0) {
    const ratio = totalAnnual / budgetMax;
    let score =
      ratio <= 0.85 ? 92 :
        ratio <= 1.0 ? 83 :
          ratio <= 1.2 ? 70 :
            ratio <= 1.5 ? 52 : 34;

    // If recommendation currency differs from budget currency and we did not convert FX,
    // keep a modest penalty to account for uncertainty.
    if (signal.currency && profile.budgetCurrency && signal.currency.toUpperCase() !== profile.budgetCurrency.toUpperCase()) {
      score -= 8;
    }

    // If value is unrealistically below user's minimum budget, slightly reduce confidence.
    if (budgetMin != null && totalAnnual < budgetMin * 0.5) {
      score -= 5;
    }
    return clamp(Math.round(score), 20, 96);
  }

  // Fallback if costs missing: use AI cost band.
  if (signal.costLevel === 'Low') return 76;
  if (signal.costLevel === 'High') return 41;
  return 60;
}

function fieldAlignmentScore(profile: ScoringProfile, whyItFits?: string | null): number {
  const text = String(whyItFits || '').toLowerCase();
  if (!text) return 60;
  const tokens = String(profile.targetField || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 4)
    .slice(0, 6);
  if (tokens.length === 0) return 64;
  const hits = tokens.filter((t) => text.includes(t)).length;
  if (hits >= 2) return 84;
  if (hits === 1) return 72;
  return 58;
}

function deriveCategory(fitScore: number, chance: ChanceBand, affordability: number): UniCategory {
  const chanceScore = acceptanceScore(chance);
  if (chanceScore <= 45 || fitScore <= 56) return 'Dream';
  if (chanceScore >= 80 && fitScore >= 74 && affordability >= 55) return 'Safe';
  return 'Target';
}

export function calibrateRecommendation(profile: ScoringProfile, signal: RecommendationSignal): {
  fitScore: number;
  category: UniCategory;
} {
  const profileScore = profileReadinessScore(profile);
  const admScore = acceptanceScore(signal.acceptanceChance);
  const costScore = affordabilityScore(profile, signal);
  const alignScore = fieldAlignmentScore(profile, signal.whyItFits);

  const fitScore = Math.round(
    0.38 * profileScore +
    0.30 * admScore +
    0.22 * costScore +
    0.10 * alignScore
  );

  return {
    fitScore: clamp(fitScore, 0, 100),
    category: deriveCategory(clamp(fitScore, 0, 100), signal.acceptanceChance, costScore),
  };
}

/**
 * Ensure exactly one Dream/Target/Safe across shortlist triad.
 * Uses score ranking: top = Safe, bottom = Dream, middle = Target.
 */
export function enforceTriadCategories<T extends { fitScore: number; category: UniCategory }>(items: T[]): T[] {
  if (items.length <= 1) return items;
  const sortedIdx = items
    .map((_, i) => i)
    .sort((a, b) => items[b].fitScore - items[a].fitScore);

  const safeIdx = sortedIdx[0];
  const dreamIdx = sortedIdx[sortedIdx.length - 1];
  const targetIdx = sortedIdx.find((i) => i !== safeIdx && i !== dreamIdx) ?? safeIdx;

  return items.map((item, i) => ({
    ...item,
    category: i === safeIdx ? 'Safe' : i === dreamIdx ? 'Dream' : i === targetIdx ? 'Target' : item.category,
  }));
}

