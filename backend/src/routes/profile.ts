import express from 'express';
import prisma from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
import { sendOnboardingCompleteEmail } from '../utils/email.js';
import { calculateProfileHash } from '../utils/profileHash.js';
import { buildOrUpdateAIMemory } from '../utils/aiMemory.js';

const router = express.Router();

// Complete onboarding with optimized schema
router.post('/complete', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const {
      // Academic Background
      educationLevel,
      currentDegree,
      major,
      graduationYear,
      gpa,
      cgpaScale,

      // Study Goals
      intendedDegree,
      targetField,
      targetIntakeYear,
      targetIntakeSeason,

      // Budget
      budgetMin,
      budgetMax,
      budgetCurrency,
      fundingType,

      // Countries
      preferredCountries,

      // Exams
      englishTest,
      englishScore,
      englishStatus,
      gmatGre,
      gmatGreScore,
      gmatGreStatus,

      // Application Readiness
      sopStatus,
      lorStatus,
      resumeStatus,

      // Additional
      workExperience,
      researchExperience,
    } = req.body;

    // Validate required fields
    if (!educationLevel || !currentDegree || !major || !graduationYear ||
      !intendedDegree || !targetField || !targetIntakeYear ||
      !fundingType || !preferredCountries || preferredCountries.length === 0 ||
      !englishTest || !englishStatus || !gmatGre || !gmatGreStatus || !sopStatus) {
      return res.status(400).json({ message: 'Missing required fields' });
    }

    // Sanitize and normalize exam data
    const normalizeExam = (test: string | null | undefined, status: string | null | undefined) => {
      if (!test || !status) return { test: null, status: null };

      const testLower = String(test).toLowerCase().trim();
      const statusLower = String(status).toLowerCase().trim();

      // If test is "none" or "not required", set status to "Not Required"
      if (testLower === 'none' || testLower === 'not required') {
        return { test: 'None', status: 'Not Required' };
      }

      // Normalize status values
      let normalizedStatus = status;
      if (statusLower === 'not started' || statusLower === 'not') {
        normalizedStatus = 'Not Started';
      } else if (statusLower === 'booked' || statusLower === 'scheduled') {
        normalizedStatus = 'Booked';
      } else if (statusLower === 'completed' || statusLower === 'done' || statusLower === 'finished') {
        normalizedStatus = 'Completed';
      } else if (statusLower === 'not required' || statusLower === 'na' || statusLower === 'n/a') {
        normalizedStatus = 'Not Required';
      }

      return { test: String(test).trim(), status: normalizedStatus };
    };

    const englishExam = normalizeExam(englishTest, englishStatus);
    const gmatGreExam = normalizeExam(gmatGre, gmatGreStatus);

    // Calculate profile hash to detect changes
    const profileData = {
      educationLevel,
      currentDegree,
      major,
      graduationYear: parseInt(graduationYear),
      gpa: gpa ? parseFloat(gpa) : null,
      cgpaScale: cgpaScale || '4.0',
      intendedDegree,
      targetField,
      targetIntakeYear: parseInt(targetIntakeYear),
      targetIntakeSeason: targetIntakeSeason || 'Fall',
      budgetMin: budgetMin ? parseFloat(budgetMin) : null,
      budgetMax: budgetMax ? parseFloat(budgetMax) : null,
      budgetCurrency: budgetCurrency || 'USD',
      fundingType,
      preferredCountries: Array.isArray(preferredCountries) ? preferredCountries : [preferredCountries],
      englishTest: englishExam.test,
      englishScore: englishScore ? parseFloat(englishScore) : null,
      englishStatus: englishExam.status,
      gmatGre: gmatGreExam.test,
      gmatGreScore: gmatGreScore ? parseFloat(gmatGreScore) : null,
      gmatGreStatus: gmatGreExam.status,
      sopStatus,
      lorStatus: lorStatus || null,
      resumeStatus: resumeStatus || null,
      workExperience: workExperience ? parseInt(workExperience) : null,
      researchExperience: researchExperience || false,
    };

    const newProfileHash = calculateProfileHash(profileData);

    // Check if profile has changed (for existing profiles)
    const existingProfile = await prisma.profile.findUnique({
      where: { userId },
      select: { profileHash: true },
    });

    const profileChanged = !existingProfile || existingProfile.profileHash !== newProfileHash;

    // Update or create profile with optimized schema
    await prisma.profile.upsert({
      where: { userId },
      update: {
        ...profileData,
        profileHash: newProfileHash,
        // Clear AI cache if profile changed
        ...(profileChanged ? {
          aiEvaluationCache: Prisma.JsonNull,
          aiEvaluationDate: null,
          aiTodosCache: Prisma.JsonNull,
        } : {}),
      },
      create: {
        userId,
        ...profileData,
        profileHash: newProfileHash,
        // No AI cache on initial creation
        aiEvaluationCache: Prisma.JsonNull,
        aiEvaluationDate: null,
      },
    });

    // Mark onboarding as complete
    const user = await prisma.user.update({
      where: { id: userId },
      data: { onboardingCompleted: true },
      select: {
        id: true,
        fullName: true,
        email: true,
        onboardingCompleted: true,
      },
    });

    // Send onboarding complete email (async, don't wait)
    if (user.email) {
      sendOnboardingCompleteEmail(user.email, user.fullName).catch(console.error);
    }

    // Update AI Memory after profile creation/update (async, don't wait)
    buildOrUpdateAIMemory(userId).catch(console.error);

    // No automatic shortlist: user adds universities from AI Counsellor or Discover.

    res.json({
      message: 'Onboarding completed successfully',
      user,
    });
  } catch (error: any) {
    console.error('Complete onboarding error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

// Get user profile (returns profile: null if not yet completed)
router.get('/', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const profile = await prisma.profile.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            onboardingCompleted: true,
          },
        },
      },
    });

    res.json({ profile: profile ?? null });
  } catch (error: any) {
    console.error('Get profile error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

export default router;
