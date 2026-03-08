/**
 * University search from data/universities.json for Discover University page.
 * GET /api/universities/search?q=...&country=... - search with optional country filter
 * GET /api/universities/countries - unique countries list
 * GET /api/universities/featured - curated featured list
 * GET /api/universities/suggested - by profile preferred countries
 * GET /api/universities/recommended - AI-generated discover recommendations (profile, budget, country)
 * POST /api/universities/ai-search - body { query } - AI-style search
 */

import express from 'express';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
import prisma from '../config/database.js';
import {
  searchUniversities,
  findExactUniversity,
  getFeaturedUniversitiesDiverse,
  getUniqueCountries,
  getUniversitiesByCountries,
} from '../utils/universityNormalizer.js';
import { generateDiscoverRecommendations } from '../utils/discoverRecommendationsGenerator.js';
import { calculateProfileHash } from '../utils/profileHash.js';
import { runAiSearch } from '../services/aiSearchService.js';
import { getCachedJson, setCachedJson, hashKey } from '../services/dynamoCache.js';
import { enrichUniversitiesWithLiveWeb, shouldRunLiveWeb } from '../services/liveWebSearchService.js';

const router = express.Router();

const MAX_RESULTS = 40;
const RECOMMENDED_CACHE_TTL_MS = 5 * 60 * 1000; // 5 min
type RecommendedCacheEntry = { profileHash: string; at: number; data: unknown[] };
const recommendedCacheByUser = new Map<string, RecommendedCacheEntry>();
/** In-flight recommended request per user so we only run one at a time per user (no duplicate Discover calls). */
const recommendedInFlightByUser = new Map<string, Promise<unknown[]>>();

// GET /api/universities/countries - unique countries for filters
router.get('/countries', authenticateToken, async (_req, res) => {
  try {
    const countries = getUniqueCountries();
    return res.json({ countries });
  } catch (err: unknown) {
    console.error('Universities countries error:', err);
    return res.status(500).json({ message: 'Failed to load countries', error: (err as Error).message });
  }
});

// GET /api/universities/featured - diverse regions (not all US) for Discover page
router.get('/featured', authenticateToken, async (_req, res) => {
  try {
    const universities = getFeaturedUniversitiesDiverse(6);
    return res.json({ universities });
  } catch (err: unknown) {
    console.error('Universities featured error:', err);
    return res.status(500).json({ message: 'Failed to load featured', error: (err as Error).message });
  }
});

/** Profile stores country codes (US, CA, UK); universities.json uses full names. Map so suggested list matches. */
const COUNTRY_CODE_TO_NAME: Record<string, string> = {
  US: 'United States', CA: 'Canada', UK: 'United Kingdom', DE: 'Germany', AU: 'Australia',
  NL: 'Netherlands', IE: 'Ireland', FR: 'France', SG: 'Singapore',
};

// GET /api/universities/suggested - by profile preferred countries
router.get('/suggested', authenticateToken, async (req: AuthRequest, res) => {
  try {
    if (!req.userId) return res.status(401).json({ message: 'Unauthorized' });
    const profile = await prisma.profile.findFirst({ where: { userId: req.userId } });
    const raw = profile?.preferredCountries?.length ? profile.preferredCountries : [];
    const countries = raw.map((c) => (c.length <= 3 ? (COUNTRY_CODE_TO_NAME[c.toUpperCase()] ?? c) : c));
    const universities = getUniversitiesByCountries(countries.length ? countries : [], 24);
    return res.json({ universities });
  } catch (err: unknown) {
    console.error('Universities suggested error:', err);
    return res.status(500).json({ message: 'Failed to load suggested', error: (err as Error).message });
  }
});

// GET /api/universities/recommended - AI-generated discover list (profile, budget, country). Optional ?refresh=1 to bypass cache.
router.get('/recommended', authenticateToken, async (req: AuthRequest, res) => {
  try {
    if (!req.userId) return res.status(401).json({ message: 'Unauthorized' });
    const profile = await prisma.profile.findFirst({ where: { userId: req.userId } });
    if (!profile) return res.status(404).json({ message: 'Profile not found' });

    const currentHash = calculateProfileHash({
      educationLevel: profile.educationLevel,
      currentDegree: profile.currentDegree,
      major: profile.major,
      graduationYear: profile.graduationYear,
      gpa: profile.gpa,
      cgpaScale: profile.cgpaScale,
      intendedDegree: profile.intendedDegree,
      targetField: profile.targetField,
      targetIntakeYear: profile.targetIntakeYear,
      targetIntakeSeason: profile.targetIntakeSeason,
      budgetMin: profile.budgetMin,
      budgetMax: profile.budgetMax,
      budgetCurrency: profile.budgetCurrency,
      fundingType: profile.fundingType,
      preferredCountries: profile.preferredCountries,
      englishTest: profile.englishTest,
      englishScore: profile.englishScore,
      englishStatus: profile.englishStatus,
      gmatGre: profile.gmatGre,
      gmatGreScore: profile.gmatGreScore,
      gmatGreStatus: profile.gmatGreStatus,
      sopStatus: profile.sopStatus,
      lorStatus: profile.lorStatus,
      resumeStatus: profile.resumeStatus,
      workExperience: profile.workExperience,
      researchExperience: profile.researchExperience,
    });

    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = req.userId;
    const persistentCacheKey = hashKey(`recommended:${req.userId}:${currentHash}`);
    let cache = recommendedCacheByUser.get(cacheKey);

    if (
      !refresh &&
      cache &&
      cache.profileHash === currentHash &&
      cache.data.length > 0 &&
      Date.now() - cache.at < RECOMMENDED_CACHE_TTL_MS
    ) {
      return res.json({ universities: cache.data });
    }

    if (!refresh) {
      const cachedPersistent = await getCachedJson<unknown[]>(persistentCacheKey);
      if (cachedPersistent && cachedPersistent.length > 0) {
        recommendedCacheByUser.set(cacheKey, { profileHash: currentHash, at: Date.now(), data: cachedPersistent });
        return res.json({ universities: cachedPersistent });
      }
    }

    // One in-flight request per user: concurrent calls share the same run (no duplicate Discover calls).
    let inFlight = recommendedInFlightByUser.get(cacheKey);
    if (inFlight) {
      const universities = await inFlight;
      return res.json({ universities });
    }

    const run = async (): Promise<unknown[]> => {
      const tRecommendedStart = Date.now();
      const profileInput = {
        educationLevel: profile.educationLevel,
        currentDegree: profile.currentDegree,
        major: profile.major,
        graduationYear: profile.graduationYear,
        gpa: profile.gpa,
        cgpaScale: profile.cgpaScale ?? null,
        intendedDegree: profile.intendedDegree,
        targetField: profile.targetField,
        targetIntakeYear: profile.targetIntakeYear,
        targetIntakeSeason: profile.targetIntakeSeason,
        budgetMin: profile.budgetMin,
        budgetMax: profile.budgetMax,
        budgetCurrency: profile.budgetCurrency,
        fundingType: profile.fundingType ?? null,
        preferredCountries: profile.preferredCountries,
        englishTest: profile.englishTest,
        englishScore: profile.englishScore ?? null,
        englishStatus: profile.englishStatus,
        gmatGre: profile.gmatGre,
        gmatGreScore: profile.gmatGreScore ?? null,
        gmatGreStatus: profile.gmatGreStatus,
        workExperience: profile.workExperience ?? null,
        researchExperience: profile.researchExperience,
      };
      const universities = await generateDiscoverRecommendations(profileInput);
      console.log('[Discover recommended] took', ((Date.now() - tRecommendedStart) / 1000).toFixed(2), 's');
      recommendedCacheByUser.set(cacheKey, { profileHash: currentHash, at: Date.now(), data: universities });
      await setCachedJson(persistentCacheKey, universities, 300);
      return universities;
    };

    const promise = run().finally(() => {
      recommendedInFlightByUser.delete(cacheKey);
    });
    recommendedInFlightByUser.set(cacheKey, promise);
    const universities = await promise;
    return res.json({ universities });
  } catch (err: unknown) {
    console.error('Universities recommended error:', err);
    return res.status(500).json({ message: 'Failed to load recommendations', error: (err as Error).message });
  }
});

// GET /api/universities/search?q=mit&country=United States (optional country filter)
router.get('/search', authenticateToken, async (req: AuthRequest, res) => {
  try {
    if (!req.userId) return res.status(401).json({ message: 'Unauthorized' });
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const countryParam = typeof req.query.country === 'string' ? req.query.country.trim() : '';
    const limit = Math.min(MAX_RESULTS, parseInt(String(req.query.limit), 10) || MAX_RESULTS);
    const universities = searchUniversities(q, limit, countryParam || undefined);
    return res.json({ universities });
  } catch (err: unknown) {
    console.error('Universities search error:', err);
    return res.status(500).json({ message: 'Search failed', error: (err as Error).message });
  }
});

// POST /api/universities/ai-search - dedicated AI Search with Bedrock + optional live-web hybrid enrichment.
router.post('/ai-search', authenticateToken, async (req: AuthRequest, res) => {
  try {
    if (!req.userId) return res.status(401).json({ message: 'Unauthorized' });
    const { query } = req.body as { query?: string };
    const q = typeof query === 'string' ? query.trim() : '';
    if (!q) return res.json({ universities: [] });

    const tAiSearchStart = Date.now();
    const exactMatch = findExactUniversity(q);
    const result = await runAiSearch(q, exactMatch ? { singleUniversityName: exactMatch.name } : undefined);
    console.log('[AI search] request took', ((Date.now() - tAiSearchStart) / 1000).toFixed(2), 's');
    return res.json({ universities: result.universities, citations: result.citations });
  } catch (err: unknown) {
    console.error('Universities AI search error:', err);
    const errMsg = String((err as Error)?.message || '');
    // Graceful fallback so Discover AI Search remains usable even if Bedrock access is blocked
    // (e.g., INVALID_PAYMENT_INSTRUMENT / temporary model-access entitlement issues).
    const { query } = req.body as { query?: string };
    const q = typeof query === 'string' ? query.trim() : '';
    const exactMatch = q ? findExactUniversity(q) : null;
    const local = exactMatch
      ? [exactMatch]
      : searchUniversities(q, 10);
    let universities = local.map((u) => ({
      id: ((u as { id?: string }).id || String((u as { name?: string }).name || 'university')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64) || 'university'),
      name: u.name,
      country: u.country || '',
      costLevel: 'Medium' as const,
      acceptanceLikelihood: 'Medium' as const,
      riskLevel: 'Medium' as const,
      tuition: null,
      livingCost: null,
      currency: 'USD',
      whyItFits: 'Fallback result from local university dataset while AI search is temporarily unavailable.',
      keyRisks: [],
    }));

    if (shouldRunLiveWeb(q)) {
      universities = await enrichUniversitiesWithLiveWeb(universities, q);
    }

    return res.json({
      universities,
      degraded: true,
      message: errMsg.startsWith('AI_SEARCH_TEMP_BLOCKED:')
        ? 'AI search temporarily blocked by AWS billing/entitlement. Showing local fallback results.'
        : 'AI search is temporarily unavailable; showing local fallback results.',
    });
  }
});

export default router;
