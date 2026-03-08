import express from 'express';
import prisma from '../config/database.js';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
import { generateUniversityTodos } from '../utils/universityTodoGenerator.js';
import { generateApplicationStrategy } from '../utils/applicationStrategyGenerator.js';
import { buildOrUpdateAIMemory } from '../utils/aiMemory.js';
import { enrichOneRecommendation, profileToProfileInput } from '../utils/enrichRecommendation.js';
import { getCanonicalUniversityName, isUniversityInFile, addUniversityToFile } from '../utils/universityNormalizer.js';
import { extractUniversityNameFromMessage } from '../utils/extractUniversityFromMessage.js';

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

// POST /api/shortlist/add - Add a university to shortlist by name (e.g. from chat "add MIT to my shortlist")
// When user sends a short form (e.g. "MIT"), we resolve via data/universities.json and return needsConfirmation
// so frontend can ask "Are you talking about Massachusetts Institute of Technology (United States)? Confirm to add."
router.post('/add', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { university, confirmed } = req.body as { university?: string; confirmed?: boolean };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    const raw = typeof university === 'string' ? university.trim() : '';
    if (!raw) return res.status(400).json({ message: 'University name is required' });
    if (raw.length < 3) return res.status(400).json({ message: 'Please provide a full university name (e.g. University of Waterloo or MIT).' });
    if (/^(can you|please|could you|i want to add|add)\s+/i.test(raw)) {
      return res.status(400).json({ message: 'Please provide only the university name (e.g. University of Waterloo), not a full sentence.' });
    }

    const [namePart, countryPart] = raw.split(',').map((s) => s.trim());
    const { canonicalName, country: normCountry, changed } = await getCanonicalUniversityName(namePart || raw, countryPart);
    const displayName = canonicalName || raw;
    const universityId = toSlug(displayName);

    // If this university is not in our universities.json, add it so future searches and shortlists see it
    if (!isUniversityInFile(displayName)) {
      addUniversityToFile(displayName, normCountry ?? countryPart ?? undefined);
    }

    if (changed && !confirmed) {
      return res.json({
        needsConfirmation: true,
        displayName,
        country: normCountry ?? undefined,
        message: normCountry
          ? `Are you talking about **${displayName}** (located in ${normCountry})? Confirm to add to your shortlist.`
          : `Are you talking about **${displayName}**? Confirm to add to your shortlist.`,
      });
    }

    // Reject single-word unknowns (e.g. "psb") so we don't add arbitrary text; require full name or confirmation
    if (!confirmed && !displayName.includes(' ') && !isUniversityInFile(displayName)) {
      return res.status(400).json({
        message: "We couldn't find that university. Please use the full name (e.g. University of Waterloo or PSB Academy).",
      });
    }

    const existing = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });
    if (existing) {
      buildOrUpdateAIMemory(userId).catch(console.error);
      return res.json({
        alreadyShortlisted: true,
        message: `${displayName} is already in your shortlist.`,
        displayName,
      });
    }

    const country: string | null = normCountry ?? countryPart ?? null;
    const profile = await prisma.profile.findFirst({ where: { userId } });
    const enriched = profile
      ? await enrichOneRecommendation(profileToProfileInput(profile), displayName, country)
      : null;

    await prisma.universityRecommendation.create({
      data: enriched
        ? {
            userId,
            universityId,
            universityName: displayName,
            country: country ?? null,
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
            universityId,
            universityName: displayName,
            country: country ?? null,
            category: 'Target',
            fitScore: 50,
            whyItFits: `${displayName} is on your shortlist. Open this card (ⓘ) and click "Generate unique details" to get AI-generated fit and cost analysis.`,
            risks: ['Review competitiveness and fit with your profile'],
            acceptanceChance: 'Medium',
            costLevel: 'Medium',
          },
    });
    buildOrUpdateAIMemory(userId).catch(console.error);
    res.status(201).json({
      added: true,
      message: `${displayName} has been added to your shortlist.`,
      displayName,
    });
  } catch (error: any) {
    console.error('Shortlist add error:', error);
    res.status(500).json({ message: 'Failed to add to shortlist', error: error.message });
  }
});

// POST /api/shortlist/add-from-message - Add to shortlist from raw chat message (AI extracts university name, then check shortlist → add → enrich)
router.post('/add-from-message', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { message, confirmed, displayName: confirmedDisplayName, country: confirmedCountry } = req.body as {
      message?: string;
      confirmed?: boolean;
      displayName?: string;
      country?: string;
    };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    let raw: string;
    if (confirmed && typeof confirmedDisplayName === 'string' && confirmedDisplayName.trim()) {
      const namePart = confirmedDisplayName.trim();
      raw = namePart.includes(',') ? namePart : namePart + (typeof confirmedCountry === 'string' && confirmedCountry.trim() ? `, ${confirmedCountry.trim()}` : '');
    } else {
      const msg = typeof message === 'string' ? message.trim() : '';
      if (!msg || msg.length < 3) return res.status(400).json({ message: 'Message is required (e.g. "add University of Waterloo to my shortlist").' });
      const extracted = await extractUniversityNameFromMessage(msg);
      if (!extracted) return res.status(400).json({ message: "Could not identify a university from your message. Try: 'Add University of Waterloo to my shortlist'." });
      raw = extracted;
    }

    const [namePart, countryPart] = raw.split(',').map((s) => s.trim());
    const { canonicalName, country: normCountry, changed } = await getCanonicalUniversityName(namePart || raw, countryPart);
    const displayName = canonicalName || raw;
    const universityId = toSlug(displayName);

    if (!isUniversityInFile(displayName)) {
      addUniversityToFile(displayName, normCountry ?? countryPart ?? undefined);
    }

    if (changed && !confirmed) {
      return res.json({
        needsConfirmation: true,
        displayName,
        country: normCountry ?? undefined,
        message: normCountry
          ? `Are you talking about **${displayName}** (located in ${normCountry})? Confirm to add to your shortlist.`
          : `Are you talking about **${displayName}**? Confirm to add to your shortlist.`,
      });
    }

    const existing = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });
    if (existing) {
      buildOrUpdateAIMemory(userId).catch(console.error);
      return res.json({
        alreadyShortlisted: true,
        message: `${displayName} is already in your shortlist.`,
        displayName,
      });
    }

    const profile = await prisma.profile.findFirst({ where: { userId } });
    const country = normCountry ?? countryPart ?? null;

    const enriched = profile
      ? await enrichOneRecommendation(profileToProfileInput(profile), displayName, country)
      : null;

    await prisma.universityRecommendation.create({
      data: enriched
        ? {
            userId,
            universityId,
            universityName: displayName,
            country: country ?? null,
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
            universityId,
            universityName: displayName,
            country: country ?? null,
            category: 'Target',
            fitScore: 50,
            whyItFits: `${displayName} is on your shortlist. Open this card (ⓘ) and click "Generate unique details" to get AI-generated fit and cost analysis.`,
            risks: ['Review competitiveness and fit with your profile'],
            acceptanceChance: 'Medium',
            costLevel: 'Medium',
          },
    });
    buildOrUpdateAIMemory(userId).catch(console.error);
    res.status(201).json({
      added: true,
      message: `${displayName} has been added to your shortlist.`,
      displayName,
    });
  } catch (error: any) {
    console.error('Shortlist add-from-message error:', error);
    res.status(500).json({ message: 'Failed to add to shortlist', error: error.message });
  }
});

// GET /api/shortlist/universities - Get AI-recommended universities
router.get('/universities', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    // Shortlist = UniversityRecommendation (one table; each row is a shortlisted university with full data)
    const aiRecommendations = await prisma.universityRecommendation.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    if (aiRecommendations.length > 0) {
      const universities = aiRecommendations.map((rec) => ({
        id: rec.universityId,
        name: rec.universityName,
        country: rec.country || 'Unknown',
        category: rec.category as 'Dream' | 'Target' | 'Safe',
        fitScore: rec.fitScore,
        acceptanceChance: rec.acceptanceChance as 'Low' | 'Medium' | 'High',
        costLevel: rec.costLevel as 'Low' | 'Medium' | 'High',
        keyRisks: rec.risks,
        whyItFits: rec.whyItFits,
        costAnalysis: rec.costAnalysis || '',
        tuition: rec.tuition || 0,
        livingCost: rec.livingCost || 0,
        currency: rec.currency || 'USD',
        nextSteps: rec.nextSteps,
        isShortlisted: true, // every recommendation is on the shortlist
      }));

      return res.json({ universities });
    }

    // No recommendations yet; user adds from AI Counsellor or Discover
    return res.json({
      universities: [],
      message: 'No university recommendations yet. Add universities from the AI Counsellor or Discover page.',
    });
  } catch (error: any) {
    console.error('Error fetching universities:', error);
    res.status(500).json({ message: 'Failed to fetch universities', error: error.message });
  }
});

// GET /api/shortlist/count - Lightweight count for sidebar (e.g. to show message when empty)
router.get('/count', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    const count = await prisma.universityRecommendation.count({ where: { userId } });
    res.json({ count });
  } catch (error: any) {
    console.error('Error fetching shortlist count:', error);
    res.status(500).json({ message: 'Failed to fetch count', error: error.message });
  }
});

// POST /api/shortlist/remove-by-name - Remove university from shortlist by display name (e.g. from chat "Yes, remove it").
// Finds the same DB row the shortlist list uses: first try slug from name; if no row deleted, match by universityName.
router.post('/remove-by-name', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { displayName } = req.body as { displayName?: string };

    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    const raw = typeof displayName === 'string' ? displayName.trim() : '';
    if (!raw) return res.status(400).json({ message: 'University name is required' });

    const [namePart, countryPart] = raw.split(',').map((s: string) => s.trim());
    const { canonicalName } = await getCanonicalUniversityName(namePart || raw, countryPart);
    let universityId = toSlug(canonicalName || raw);

    let deleted = await prisma.universityRecommendation.deleteMany({ where: { userId, universityId } });
    if (deleted.count === 0) {
      // Slug may differ between chatController and shortlist (different toSlug logic). Find by stored universityName.
      const recs = await prisma.universityRecommendation.findMany({
        where: { userId },
        select: { universityId: true, universityName: true },
      });
      const rawLower = raw.toLowerCase();
      const slugFromRaw = universityId;
      // Match: exact name, name part (before comma), slug, or user query as substring of stored name (e.g. "south dakota" → "South Dakota State University")
      const matches = recs.filter((r) => {
        const name = r.universityName.trim().toLowerCase();
        const namePartOnly = name.split(',')[0].trim();
        return (
          name === rawLower ||
          namePartOnly === rawLower ||
          toSlug(r.universityName.trim().split(',')[0].trim()) === slugFromRaw ||
          (rawLower.length >= 4 && name.includes(rawLower)) ||
          (rawLower.length >= 4 && namePartOnly.includes(rawLower))
        );
      });
      // Prefer single exact match; else first by inclusion (e.g. "south dakota" → "South Dakota State University")
      const match = matches.length === 1
        ? matches[0]
        : matches.find((r) => r.universityName.trim().toLowerCase().split(',')[0].trim() === rawLower)
          ?? matches.find((r) => r.universityName.trim().toLowerCase().startsWith(rawLower))
          ?? matches[0];
      if (match) {
        universityId = match.universityId;
        deleted = await prisma.universityRecommendation.deleteMany({ where: { userId, universityId } });
      }
    }

    if (deleted.count === 0) {
      return res.status(404).json({ message: 'That university was not found in your shortlist. It may already have been removed.' });
    }

    await prisma.lockedUniversity.deleteMany({ where: { userId, universityId } });
    await prisma.applicationTask.deleteMany({ where: { userId, universityId } });
    await prisma.universityStrategy.deleteMany({ where: { userId, universityId } });
    await (prisma as any).applicationDocument?.deleteMany({ where: { userId, universityId } });
    buildOrUpdateAIMemory(userId).catch(console.error);

    res.json({ success: true, message: 'University removed from shortlist' });
  } catch (error: any) {
    console.error('Error removing from shortlist by name:', error);
    res.status(500).json({ message: 'Failed to remove from shortlist', error: error.message });
  }
});

// POST /api/shortlist/remove - Remove by universityId or displayName (works when DELETE is blocked in production).
// Body: { universityId?: string, displayName?: string }. Prefer universityId when available (same as DELETE).
router.post('/remove', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { universityId: bodyId, displayName } = req.body as { universityId?: string; displayName?: string };

    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    if (bodyId && typeof bodyId === 'string' && bodyId.trim()) {
      const universityId = bodyId.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 64) || '';
      if (!universityId) return res.status(400).json({ message: 'University ID is required' });
      const deleted = await prisma.universityRecommendation.deleteMany({ where: { userId, universityId } });
      if (deleted.count === 0) return res.status(404).json({ message: 'That university was not found in your shortlist.' });
      await prisma.lockedUniversity.deleteMany({ where: { userId, universityId } });
      await prisma.applicationTask.deleteMany({ where: { userId, universityId } });
      await prisma.universityStrategy.deleteMany({ where: { userId, universityId } });
      await (prisma as any).applicationDocument?.deleteMany({ where: { userId, universityId } });
      buildOrUpdateAIMemory(userId).catch(console.error);
      return res.json({ success: true, message: 'University removed from shortlist' });
    }

    if (displayName && typeof displayName === 'string' && displayName.trim()) {
      const raw = displayName.trim();
      const [namePart, countryPart] = raw.split(',').map((s: string) => s.trim());
      const { canonicalName } = await getCanonicalUniversityName(namePart || raw, countryPart);
      let universityId = toSlug(canonicalName || raw);
      let deleted = await prisma.universityRecommendation.deleteMany({ where: { userId, universityId } });
      if (deleted.count === 0) {
        const recs = await prisma.universityRecommendation.findMany({ where: { userId }, select: { universityId: true, universityName: true } });
        const rawLower = raw.toLowerCase();
        const slugFromRaw = universityId;
        const matches = recs.filter((r) => {
          const name = r.universityName.trim().toLowerCase();
          const namePartOnly = name.split(',')[0].trim();
          return name === rawLower || namePartOnly === rawLower || toSlug(r.universityName.trim().split(',')[0].trim()) === slugFromRaw || (rawLower.length >= 4 && name.includes(rawLower)) || (rawLower.length >= 4 && namePartOnly.includes(rawLower));
        });
        const match = matches.length === 1 ? matches[0] : matches.find((r) => r.universityName.trim().toLowerCase().split(',')[0].trim() === rawLower) ?? matches.find((r) => r.universityName.trim().toLowerCase().startsWith(rawLower)) ?? matches[0];
        if (match) {
          universityId = match.universityId;
          deleted = await prisma.universityRecommendation.deleteMany({ where: { userId, universityId } });
        }
      }
      if (deleted.count === 0) return res.status(404).json({ message: 'That university was not found in your shortlist.' });
      await prisma.lockedUniversity.deleteMany({ where: { userId, universityId } });
      await prisma.applicationTask.deleteMany({ where: { userId, universityId } });
      await prisma.universityStrategy.deleteMany({ where: { userId, universityId } });
      await (prisma as any).applicationDocument?.deleteMany({ where: { userId, universityId } });
      buildOrUpdateAIMemory(userId).catch(console.error);
      return res.json({ success: true, message: 'University removed from shortlist' });
    }

    return res.status(400).json({ message: 'Provide universityId or displayName in the request body.' });
  } catch (error: any) {
    console.error('Error removing from shortlist:', error);
    res.status(500).json({ message: 'Failed to remove from shortlist', error: error.message });
  }
});

// DELETE /api/shortlist/recommendation/:universityId - Remove university from shortlist (removes from list entirely).
// Normalize id to 64-char slug so production (proxy/caching) doesn't break when client sends a different encoding.
router.delete('/recommendation/:universityId', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const rawId = req.params.universityId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!rawId) return res.status(400).json({ message: 'University ID is required' });
    const universityId = decodeURIComponent(rawId).trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 64) || '';
    if (!universityId) return res.status(400).json({ message: 'University ID is required' });

    const deleted = await prisma.universityRecommendation.deleteMany({ where: { userId, universityId } });
    if (deleted.count === 0) return res.status(404).json({ message: 'That university was not found in your shortlist. It may already have been removed.' });

    await prisma.lockedUniversity.deleteMany({ where: { userId, universityId } });
    await prisma.applicationTask.deleteMany({ where: { userId, universityId } });
    await prisma.universityStrategy.deleteMany({ where: { userId, universityId } });
    await (prisma as any).applicationDocument?.deleteMany({ where: { userId, universityId } });
    buildOrUpdateAIMemory(userId).catch(console.error);
    res.json({ success: true, message: 'University removed from shortlist' });
  } catch (error: any) {
    console.error('Error removing from shortlist:', error);
    res.status(500).json({ message: 'Failed to remove from shortlist', error: error.message });
  }
});

/** Map DB recommendation to frontend university shape (same as GET /universities and enrich response). */
function recToUniversity(rec: { universityId: string; universityName: string; country: string | null; category: string; fitScore: number; acceptanceChance: string; costLevel: string; risks: string[]; whyItFits: string; costAnalysis: string | null; tuition: number | null; livingCost: number | null; currency: string | null; nextSteps: string | null }) {
  return {
    id: rec.universityId,
    name: rec.universityName,
    country: rec.country || 'Unknown',
    category: rec.category as 'Dream' | 'Target' | 'Safe',
    fitScore: rec.fitScore,
    acceptanceChance: rec.acceptanceChance as 'Low' | 'Medium' | 'High',
    costLevel: rec.costLevel as 'Low' | 'Medium' | 'High',
    keyRisks: rec.risks,
    whyItFits: rec.whyItFits,
    costAnalysis: rec.costAnalysis || '',
    tuition: rec.tuition ?? 0,
    livingCost: rec.livingCost ?? 0,
    currency: rec.currency || 'USD',
    nextSteps: rec.nextSteps ?? undefined,
    isShortlisted: true,
  };
}

// GET /api/shortlist/recommendation/:universityId - Get detailed recommendation (fast, from DB only; no AI).
// Returns same shape as enrich so frontend can show cached data immediately when opening the "i" panel.
router.get('/recommendation/:universityId', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const recommendation = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });

    if (!recommendation) {
      return res.status(404).json({ message: 'Recommendation not found' });
    }

    const university = recToUniversity(recommendation);
    res.json({ recommendation, university });
  } catch (error: any) {
    console.error('Error fetching recommendation:', error);
    res.status(500).json({ message: 'Failed to fetch recommendation', error: error.message });
  }
});

/** Check if a recommendation has minimal/placeholder data (needs enrichment). */
function isMinimalRecommendation(rec: { whyItFits: string; risks: string[]; tuition: number | null; livingCost: number | null }): boolean {
  const why = (rec.whyItFits || '').trim();
  const placeholderWhy = !!(
    why.includes('Added from AI Counsellor') ||
    why.includes('Added to shortlist. Open this card') ||
    (why.includes('Open this card') && (why.includes('Generate unique details') || /to get AI-generated/i.test(why)))
  );
  const noCosts = (rec.tuition == null || rec.tuition === 0) && (rec.livingCost == null || rec.livingCost === 0);
  const genericRisks = rec.risks?.length <= 1 && rec.risks?.some((r) => /review.*fit|competitiveness/i.test(r));
  return !!(placeholderWhy || (noCosts && genericRisks));
}

// POST /api/shortlist/recommendation/:universityId/enrich - Enrich a minimal recommendation with full data.
// Cached: if the recommendation already has full data (not minimal), return from DB without calling AI.
// When minimal, call AI once, persist to DB, then return; subsequent requests get cached data.
// Body: { force?: boolean } - when true, always run AI and overwrite DB (e.g. "Refresh" in UI).
router.post('/recommendation/:universityId/enrich', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;
    const force = (req.body as { force?: boolean })?.force === true;

    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const recommendation = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });
    if (!recommendation) return res.status(404).json({ message: 'Recommendation not found' });

    // Already enriched (cached): return existing data, no AI call — unless force refresh
    if (!force && !isMinimalRecommendation(recommendation)) {
      return res.json({ university: recToUniversity(recommendation) });
    }

    const profile = await prisma.profile.findFirst({ where: { userId } });
    if (!profile) return res.status(400).json({ message: 'Profile required to enrich' });

    console.log('[Shortlist enrich] Calling AI for', recommendation.universityName);
    const enriched = await enrichOneRecommendation(
      profileToProfileInput(profile),
      recommendation.universityName,
      recommendation.country
    );
    const isFallback = (enriched.whyItFits || '').includes('Open this card');
    if (isFallback) console.warn('[Shortlist enrich] Got fallback data for', recommendation.universityName);

    await prisma.universityRecommendation.update({
      where: { id: recommendation.id },
      data: {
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
      },
    });

    const updated = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });
    if (!updated) return res.status(500).json({ message: 'Failed to return updated recommendation' });
    res.json({ university: recToUniversity(updated) });
  } catch (error: any) {
    console.error('Error enriching recommendation:', error);
    res.status(500).json({ message: 'Failed to enrich recommendation', error: error.message });
  }
});

// POST /api/shortlist/lock - Lock a university
router.post('/lock', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { universityId, universityName } = req.body;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    if (!universityId || !universityName) {
      return res.status(400).json({ message: 'University ID and name are required' });
    }

    // Check if already locked
    const existing = await prisma.lockedUniversity.findFirst({
      where: { userId, universityId },
    });

    if (existing) {
      return res.json({ message: 'University already locked', universityId });
    }

    // Lock the university
    await prisma.lockedUniversity.create({
      data: {
        userId,
        universityId,
        universityName,
      },
    });

    // Update AI Memory (async, don't wait)
    buildOrUpdateAIMemory(userId).catch(console.error);

    res.json({
      success: true,
      message: 'University locked successfully',
      universityId,
    });
  } catch (error: any) {
    console.error('Error locking university:', error);
    res.status(500).json({ message: 'Failed to lock university', error: error.message });
  }
});

// POST /api/shortlist/unlock - Unlock a university
router.post('/unlock', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { universityId } = req.body;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    if (!universityId) {
      return res.status(400).json({ message: 'University ID is required' });
    }

    // Unlock university and clear Application Hub state for consistency with /api/strategy/unlock
    await prisma.$transaction(async (tx) => {
      await tx.lockedUniversity.deleteMany({
        where: { userId, universityId },
      });
      await tx.applicationTask.deleteMany({
        where: { userId, universityId },
      });
      await tx.universityStrategy.deleteMany({
        where: { userId, universityId },
      });
      await (tx as any).applicationSopDraft.deleteMany({
        where: { userId, universityId },
      });
      await (tx as any).applicationResume.deleteMany({
        where: { userId, universityId },
      });
      await (tx as any).applicationChecklistItem.deleteMany({
        where: { userId, universityId },
      });
      await (tx as any).applicationInterviewSession.deleteMany({
        where: { userId, universityId },
      });
      await (tx as any).applicationDocument?.deleteMany({
        where: { userId, universityId },
      });
    });

    // Update AI Memory (async, don't wait)
    buildOrUpdateAIMemory(userId).catch(console.error);

    res.json({
      success: true,
      message: 'University unlocked successfully',
    });
  } catch (error: any) {
    console.error('Error unlocking university:', error);
    res.status(500).json({ message: 'Failed to unlock university', error: error.message });
  }
});

// GET /api/shortlist/locked - Get currently locked university
router.get('/locked', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const locked = await prisma.lockedUniversity.findFirst({
      where: { userId },
      orderBy: { lockedAt: 'desc' },
    });

    res.json({
      universityId: locked?.universityId || null,
      lockedAt: locked?.lockedAt || null,
    });
  } catch (error: any) {
    console.error('Error fetching locked university:', error);
    res.status(500).json({ message: 'Failed to fetch locked university', error: error.message });
  }
});

// GET /api/shortlist/application/:universityId/todos - Get university-specific todos
router.get('/application/:universityId/todos', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    // Verify university is locked
    const locked = await prisma.lockedUniversity.findFirst({
      where: { userId, universityId },
    });

    if (!locked) {
      return res.status(403).json({ message: 'University must be locked to view application todos' });
    }

    // Get recommendation and user profile
    const recommendation = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });

    if (!recommendation) {
      return res.status(404).json({ message: 'Recommendation not found' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });

    if (!user || !user.profile) {
      return res.status(404).json({ message: 'User profile not found' });
    }

    const profile = user.profile;
    const profileSummary = `Education: ${profile.educationLevel} - ${profile.currentDegree} in ${profile.major}, GPA ${profile.gpa ?? 'N/A'}; Target: ${profile.intendedDegree} in ${profile.targetField}, Intake ${profile.targetIntakeSeason ?? ''} ${profile.targetIntakeYear}; Countries: ${profile.preferredCountries.join(', ') || 'N/A'}; Budget: ${profile.budgetMin ?? '?'}-${profile.budgetMax ?? '?'} ${profile.budgetCurrency}; Exams: ${profile.englishTest ?? 'N/A'}${profile.englishStatus === 'Completed' && profile.englishScore != null ? ` ${profile.englishScore}` : ''} (${profile.englishStatus ?? 'N/A'}) / ${profile.gmatGre ?? 'N/A'}${profile.gmatGreStatus === 'Completed' && profile.gmatGreScore != null ? ` ${profile.gmatGreScore}` : ''} (${profile.gmatGreStatus ?? 'N/A'}); SOP: ${profile.sopStatus}; LOR: ${profile.lorStatus ?? 'N/A'}; Resume: ${profile.resumeStatus ?? 'N/A'}; Work: ${profile.workExperience ?? 0} yrs; Research: ${profile.researchExperience ? 'Yes' : 'No'}`;

    // Generate university-specific todos
    const todos = await generateUniversityTodos({
      universityName: recommendation.universityName,
      universityCategory: recommendation.category,
      whyItFits: recommendation.whyItFits,
      risks: recommendation.risks,
      nextSteps: recommendation.nextSteps || undefined,
      profileSummary,
    });

    res.json({ todos });
  } catch (error: any) {
    console.error('Error generating university todos:', error);
    res.status(500).json({ message: 'Failed to generate university todos', error: error.message });
  }
});

// GET /api/shortlist/application/:universityId/strategy - Get detailed application strategy
router.get('/application/:universityId/strategy', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { universityId } = req.params;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    // Verify university is locked
    const locked = await prisma.lockedUniversity.findFirst({
      where: { userId, universityId },
    });

    if (!locked) {
      return res.status(403).json({ message: 'University must be locked to view application strategy' });
    }

    // Get recommendation and user profile
    const recommendation = await prisma.universityRecommendation.findFirst({
      where: { userId, universityId },
    });

    if (!recommendation) {
      return res.status(404).json({ message: 'Recommendation not found' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });

    if (!user || !user.profile) {
      return res.status(404).json({ message: 'User profile not found' });
    }

    const profile = user.profile;
    const profileSummary = `Education: ${profile.educationLevel} - ${profile.currentDegree} in ${profile.major}, GPA ${profile.gpa ?? 'N/A'}; Target: ${profile.intendedDegree} in ${profile.targetField}, Intake ${profile.targetIntakeSeason ?? ''} ${profile.targetIntakeYear}; Countries: ${profile.preferredCountries.join(', ') || 'N/A'}; Budget: ${profile.budgetMin ?? '?'}-${profile.budgetMax ?? '?'} ${profile.budgetCurrency}; Exams: ${profile.englishTest ?? 'N/A'}${profile.englishStatus === 'Completed' && profile.englishScore != null ? ` ${profile.englishScore}` : ''} (${profile.englishStatus ?? 'N/A'}) / ${profile.gmatGre ?? 'N/A'}${profile.gmatGreStatus === 'Completed' && profile.gmatGreScore != null ? ` ${profile.gmatGreScore}` : ''} (${profile.gmatGreStatus ?? 'N/A'}); SOP: ${profile.sopStatus}; LOR: ${profile.lorStatus ?? 'N/A'}; Resume: ${profile.resumeStatus ?? 'N/A'}; Work: ${profile.workExperience ?? 0} yrs; Research: ${profile.researchExperience ? 'Yes' : 'No'}`;

    const targetIntake = `${profile.targetIntakeSeason ?? ''} ${profile.targetIntakeYear}`.trim();

    // Generate detailed application strategy
    const strategy = await generateApplicationStrategy({
      universityName: recommendation.universityName,
      universityCategory: recommendation.category,
      whyItFits: recommendation.whyItFits,
      risks: recommendation.risks,
      costAnalysis: recommendation.costAnalysis || undefined,
      nextSteps: recommendation.nextSteps || undefined,
      profileSummary,
      targetIntake,
    });

    res.json({ strategy });
  } catch (error: any) {
    console.error('Error generating application strategy:', error);
    res.status(500).json({ message: 'Failed to generate application strategy', error: error.message });
  }
});

export default router;
