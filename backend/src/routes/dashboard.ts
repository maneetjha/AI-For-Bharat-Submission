import express from 'express';
import prisma from '../config/database.js';
import { Prisma } from '../generated/prisma/client.js';
import { authenticateToken, AuthRequest } from '../middleware/auth.js';
import { evaluateProfileStrength, evaluateProfileStrengthRuleBased } from '../utils/aiEvaluator.js';
import { generateAITodos } from '../utils/aiTodoGenerator.js';
import { calculateProfileHash } from '../utils/profileHash.js';
import { createRoutedTask, UNIVERSITY_NOT_LOCKED } from '../utils/taskRouter.js';

const router = express.Router();

/** In-flight profile-strength run per user so we only run one at a time (no duplicate todo generation). */
const profileStrengthInFlightByUser = new Map<string, Promise<{ profileStrength: object }>>();

// Get AI-generated todos (separate endpoint for async loading)
router.get('/ai-todos', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });

    if (!user || !user.profile) {
      return res.status(404).json({ message: 'Profile not found' });
    }

    const profile = user.profile;

    console.log('🤖 Generating AI todos...');

    // Calculate current profile hash
    const currentProfileHash = calculateProfileHash({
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

    const profileData = {
      education: {
        level: profile.educationLevel,
        degree: profile.currentDegree,
        major: profile.major,
        graduationYear: profile.graduationYear,
        gpa: profile.gpa,
        gpaScale: profile.cgpaScale,
      },
      target: {
        degree: profile.intendedDegree,
        field: profile.targetField,
        intakeYear: profile.targetIntakeYear,
        intakeSeason: profile.targetIntakeSeason,
      },
      countries: profile.preferredCountries,
      budget: {
        min: profile.budgetMin,
        max: profile.budgetMax,
        currency: profile.budgetCurrency,
        fundingType: profile.fundingType,
      },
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
    };

    // Generate AI todos
    const aiTodos = await generateAITodos(profileData);

    // Cache the AI todos
    await prisma.profile.update({
      where: { userId },
      data: {
        aiTodosCache: aiTodos.length > 0 ? (aiTodos as any) : Prisma.JsonNull,
        profileHash: currentProfileHash,
      },
    });

    // Create AI-generated profile todos (dashboard tasks)
    if (aiTodos.length > 0) {
      const existing = await prisma.profileTodo.findMany({
        where: { userId },
        select: { title: true },
      });
      const existingTitles = new Set(existing.map(t => t.title));
      const categoryMap = (title: string, desc: string): string => {
        const lower = (title + ' ' + desc).toLowerCase();
        if (lower.includes('ielts') || lower.includes('toefl') || lower.includes('gre') || lower.includes('gmat') || lower.includes('exam')) return 'Test';
        if (lower.includes('resume') || lower.includes('lor') || lower.includes('sop') || lower.includes('document')) return 'Documents';
        if (lower.includes('experience') || lower.includes('research') || lower.includes('improve')) return 'Profile';
        return 'General';
      };
      for (const todo of aiTodos) {
        if (existingTitles.has(todo.title)) continue;
        await prisma.profileTodo.create({
          data: {
            userId,
            title: todo.title.slice(0, 200),
            description: todo.description?.slice(0, 500) ?? null,
            category: categoryMap(todo.title, todo.description ?? ''),
            completed: false,
            isAiGenerated: true,
          },
        });
        existingTitles.add(todo.title);
      }
    }

    const profileTodos = await prisma.profileTodo.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    res.json({
      todos: profileTodos,
      aiGenerated: true,
    });
  } catch (error: any) {
    console.error('Get AI todos error:', error);
    res.status(500).json({ message: 'Error generating AI todos', error: error.message });
  }
});

// --- Profile Todos (Dashboard) ---

// GET /api/dashboard/profile-todos - Returns all profile todos; migrates from Todo if needed
router.get('/profile-todos', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    let profileTodos = await prisma.profileTodo.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });

    // One-time migration: if user has old Todo records and no profile todos, copy to ProfileTodo
    if (profileTodos.length === 0) {
      const oldTodos = await prisma.todo.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });
      if (oldTodos.length > 0) {
        await prisma.profileTodo.createMany({
          data: oldTodos.map((t) => ({
            userId,
            title: t.title,
            description: t.description,
            category: 'General',
            completed: t.completed,
            isAiGenerated: false,
          })),
        });
        await prisma.todo.deleteMany({ where: { userId } });
        profileTodos = await prisma.profileTodo.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
        });
      }
    }

    const pending = profileTodos.filter((t) => !t.completed);
    const completed = profileTodos.filter((t) => t.completed);
    res.json({
      todos: profileTodos,
      pending,
      completed,
      stats: {
        todosCount: profileTodos.length,
        completedTodosCount: completed.length,
      },
    });
  } catch (error: any) {
    console.error('Get profile todos error:', error);
    res.status(500).json({ message: 'Failed to load profile todos', error: error.message });
  }
});

// POST /api/dashboard/profile-todos - Create manual profile todo
router.post('/profile-todos', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { title, description, category } = req.body as { title?: string; description?: string; category?: string };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!title || typeof title !== 'string' || title.trim().length === 0) {
      return res.status(400).json({ message: 'Title is required' });
    }
    const cat: string = category && ['Test', 'Profile', 'Documents', 'General'].includes(category) ? category : 'General';
    const todo = await prisma.profileTodo.create({
      data: {
        userId,
        title: title.trim().slice(0, 200),
        description: description && typeof description === 'string' ? description.trim().slice(0, 500) : null,
        category: cat,
        completed: false,
        isAiGenerated: false,
      },
    });
    res.status(201).json({ todo });
  } catch (error: any) {
    console.error('Create profile todo error:', error);
    res.status(500).json({ message: 'Failed to create todo', error: error.message });
  }
});

// PATCH /api/dashboard/profile-todos/:id - Toggle completion
router.patch('/profile-todos/:id', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    const { completed } = req.body as { completed?: boolean };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    const existing = await prisma.profileTodo.findFirst({ where: { id, userId } });
    if (!existing) return res.status(404).json({ message: 'Todo not found' });
    const updated = await prisma.profileTodo.update({
      where: { id },
      data: { completed: completed ?? !existing.completed },
    });
    res.json({ todo: updated });
  } catch (error: any) {
    console.error('Patch profile todo error:', error);
    res.status(500).json({ message: 'Failed to update todo', error: error.message });
  }
});

// DELETE /api/dashboard/profile-todos/clear-pending - Delete all pending (incomplete) profile todos (must be before /:id)
router.delete('/profile-todos/clear-pending', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    const result = await prisma.profileTodo.deleteMany({
      where: { userId, completed: false },
    });
    res.json({ deleted: result.count });
  } catch (error: any) {
    console.error('Clear pending profile todos error:', error);
    res.status(500).json({ message: 'Failed to clear pending todos', error: error.message });
  }
});

// DELETE /api/dashboard/profile-todos/:id
router.delete('/profile-todos/:id', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { id } = req.params;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!id) return res.status(400).json({ message: 'Todo id is required' });
    const existing = await prisma.profileTodo.findFirst({ where: { id, userId } });
    if (!existing) return res.status(404).json({ message: 'Todo not found' });
    await prisma.profileTodo.delete({ where: { id: existing.id } });
    res.json({ deleted: true, id: existing.id });
  } catch (error: any) {
    console.error('Delete profile todo error:', error);
    res.status(500).json({ message: 'Failed to delete todo', error: error.message });
  }
});

// POST /api/dashboard/todos/add-batch - Add multiple tasks from AI/counsellor; routes to ProfileTodo (dashboard) or ApplicationTask (strategy)
router.post('/todos/add-batch', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { items } = req.body as { items?: Array<{ title: string; description?: string; taskType?: 'profile' | 'application'; university?: string; priority?: string }> };
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'items array is required and must not be empty' });
    }
    const results: Array<{ kind: 'profile' | 'application'; id: string; universityId?: string }> = [];
    let standardizedName: string | undefined;
    for (const item of items.slice(0, 20)) {
      if (!item?.title || typeof item.title !== 'string') continue;
      try {
        const result = await createRoutedTask(userId, {
          title: item.title.trim(),
          description: item.description,
          taskType: item.taskType === 'application' ? 'application' : 'profile',
          university: typeof item.university === 'string' ? item.university : undefined,
          priority: item.priority,
        }, { isAiGenerated: true });
        if (result) {
          if (result.kind === 'profile') results.push({ kind: 'profile', id: result.id });
          else {
            results.push({ kind: 'application', id: result.id, universityId: result.universityId });
            if (result.standardizedName) standardizedName = result.standardizedName;
          }
        }
      } catch (err: any) {
        if (err?.message === UNIVERSITY_NOT_LOCKED) {
          return res.status(400).json({
            message: "That university isn't in your locked list. Please add it from the Shortlist page first, then you can add tasks here.",
          });
        }
        throw err;
      }
    }
    const payload: { added: number; results: typeof results; standardizedName?: string } = { added: results.length, results };
    if (standardizedName) payload.standardizedName = standardizedName;
    res.status(201).json(payload);
  } catch (error: any) {
    console.error('Add batch todos error:', error);
    res.status(500).json({ message: 'Failed to add tasks', error: error.message });
  }
});

// POST /api/dashboard/profile-todos/generate-ai - Generate up to 10 new profile todos per click (avoids duplicates); no auto-generation on profile update
router.post('/profile-todos/generate-ai', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true, profileTodos: true },
    });
    if (!user?.profile) return res.status(404).json({ message: 'Profile not found' });

    const profile = user.profile;
    const profileData = {
      education: {
        level: profile.educationLevel,
        degree: profile.currentDegree,
        major: profile.major,
        graduationYear: profile.graduationYear,
        gpa: profile.gpa,
        gpaScale: profile.cgpaScale,
      },
      target: {
        degree: profile.intendedDegree,
        field: profile.targetField,
        intakeYear: profile.targetIntakeYear,
        intakeSeason: profile.targetIntakeSeason,
      },
      countries: profile.preferredCountries,
      budget: {
        min: profile.budgetMin,
        max: profile.budgetMax,
        currency: profile.budgetCurrency,
        fundingType: profile.fundingType,
      },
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
    };

    const existingTitles = new Set((user.profileTodos || []).map((t) => t.title));
    const aiTodos = await generateAITodos(profileData);
    // Add up to 10 new per click, avoiding duplicates
    const categoryMap = (title: string, desc: string): string => {
      const lower = (title + ' ' + desc).toLowerCase();
      if (lower.includes('ielts') || lower.includes('toefl') || lower.includes('gre') || lower.includes('gmat') || lower.includes('exam')) return 'Test';
      if (lower.includes('resume') || lower.includes('lor') || lower.includes('sop') || lower.includes('letter') || lower.includes('document')) return 'Documents';
      if (lower.includes('experience') || lower.includes('research') || lower.includes('improve')) return 'Profile';
      return 'General';
    };
    const toCreate = aiTodos.filter((t) => !existingTitles.has(t.title)).slice(0, 10);
    if (toCreate.length > 0) {
      await prisma.profileTodo.createMany({
        data: toCreate.map((t) => ({
          userId,
          title: t.title.slice(0, 200),
          description: t.description?.slice(0, 500) ?? null,
          category: categoryMap(t.title, t.description ?? ''),
          completed: false,
          isAiGenerated: true,
        })),
      });
    }

    const profileTodos = await prisma.profileTodo.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    res.json({
      todos: profileTodos,
      pending: profileTodos.filter((t) => !t.completed),
      completed: profileTodos.filter((t) => t.completed),
      stats: {
        todosCount: profileTodos.length,
        completedTodosCount: profileTodos.filter((t) => t.completed).length,
      },
    });
  } catch (error: any) {
    console.error('Generate AI profile todos error:', error);
    res.status(500).json({ message: 'Error generating AI todos', error: error.message });
  }
});

// Get AI-evaluated profile strength (separate endpoint for async loading)
router.get('/profile-strength', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    // One run per user at a time so we don't generate todos multiple times (33 → 77)
    let promise = profileStrengthInFlightByUser.get(userId);
    if (promise) {
      const result = await promise;
      return res.json(result);
    }

    const run = async (): Promise<{ profileStrength: object }> => {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { profile: true },
      });
      if (!user || !user.profile) {
        throw new Error('Profile not found');
      }
      const profile = user.profile;

      const currentProfileHash = calculateProfileHash({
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

      // Before calling AI: if cache was just filled by another request (e.g. user switched pages), return it and avoid duplicate AI calls
      if (profile.aiEvaluationCache && profile.aiEvaluationDate && profile.profileHash === currentProfileHash) {
        try {
          const cached = profile.aiEvaluationCache as { academics?: string; exams?: string; sop?: string; insights?: string[] };
          return {
            profileStrength: {
              academics: cached.academics ?? 'Average',
              exams: cached.exams ?? 'Not Started',
              sop: cached.sop ?? 'Not Started',
              insights: cached.insights ?? [],
              aiEvaluated: true,
            },
          };
        } catch {
          // invalid cache, fall through to AI
        }
      }

    // Check if profile hash matches (should always match when called from frontend)
    if (profile.profileHash !== currentProfileHash) {
      console.log('⚠️  Profile hash mismatch, clearing cache');
      // Clear cache if profile changed
      await prisma.profile.update({
        where: { userId },
        data: {
          aiEvaluationCache: Prisma.JsonNull,
          aiEvaluationDate: null,
          aiTodosCache: Prisma.JsonNull,
          profileHash: currentProfileHash,
        },
      });
    }

    const profileData = {
      education: {
        level: profile.educationLevel,
        degree: profile.currentDegree,
        major: profile.major,
        graduationYear: profile.graduationYear,
        gpa: profile.gpa,
        gpaScale: profile.cgpaScale,
      },
      target: {
        degree: profile.intendedDegree,
        field: profile.targetField,
        intakeYear: profile.targetIntakeYear,
        intakeSeason: profile.targetIntakeSeason,
      },
      countries: profile.preferredCountries,
      budget: {
        min: profile.budgetMin,
        max: profile.budgetMax,
        currency: profile.budgetCurrency,
        fundingType: profile.fundingType,
      },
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
    };

    // Evaluate profile strength using AI only (no auto-generation of tasks)
    const tProfileStrengthStart = Date.now();
    console.log('[Profile strength] AI evaluation started');
    const profileStrength = await evaluateProfileStrength(profileData);
    console.log('[Profile strength] AI evaluation took', ((Date.now() - tProfileStrengthStart) / 1000).toFixed(2), 's');

    // Cache the AI evaluation result only; tasks are generated on To-Do page via Generate AI (10 per click)
    await prisma.profile.update({
      where: { userId },
      data: {
        aiEvaluationCache: {
          academics: profileStrength.academics,
          exams: profileStrength.exams,
          sop: profileStrength.sop,
          insights: profileStrength.insights,
        },
        aiEvaluationDate: new Date(),
        profileHash: currentProfileHash,
      },
    });

      return {
        profileStrength: {
          academics: profileStrength.academics,
          exams: profileStrength.exams,
          sop: profileStrength.sop,
          insights: profileStrength.insights,
          aiEvaluated: true,
        },
      };
    };

    promise = run().finally(() => {
      profileStrengthInFlightByUser.delete(userId);
    });
    profileStrengthInFlightByUser.set(userId, promise);
    const result = await promise;
    return res.json(result);
  } catch (error: any) {
    profileStrengthInFlightByUser.delete(req.userId!);
    console.error('Get profile strength error:', error);
    res.status(500).json({ message: 'Error evaluating profile strength', error: error.message });
  }
});

// Test AI endpoint
router.get('/test-ai', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { profile: true },
    });

    if (!user || !user.profile) {
      return res.status(404).json({ message: 'Profile not found' });
    }

    const profile = user.profile;

    console.log('\n🧪 Testing Bedrock evaluation...');
    console.log('   Bedrock configured:', !!process.env.BEDROCK_MODEL_ID);

    const profileStrength = await evaluateProfileStrength({
      education: {
        level: profile.educationLevel,
        degree: profile.currentDegree,
        major: profile.major,
        graduationYear: profile.graduationYear,
        gpa: profile.gpa,
        gpaScale: profile.cgpaScale,
      },
      target: {
        degree: profile.intendedDegree,
        field: profile.targetField,
        intakeYear: profile.targetIntakeYear,
        intakeSeason: profile.targetIntakeSeason,
      },
      countries: profile.preferredCountries,
      budget: {
        min: profile.budgetMin,
        max: profile.budgetMax,
        currency: profile.budgetCurrency,
        fundingType: profile.fundingType,
      },
      englishTest: profile.englishTest,
      englishScore: profile.englishScore,
      englishStatus: profile.englishStatus,
      gmatGre: profile.gmatGre,
      gmatGreScore: profile.gmatGreScore,
      gmatGreStatus: profile.gmatGreStatus,
      sopStatus: profile.sopStatus,
      workExperience: profile.workExperience,
      researchExperience: profile.researchExperience,
    });

    res.json({
      success: true,
      message: 'AI evaluation test complete',
      evaluation: profileStrength,
      usingAI: !!process.env.BEDROCK_MODEL_ID,
    });
  } catch (error: any) {
    console.error('Test AI error:', error);
    res.status(500).json({ 
      success: false,
      message: 'Error testing AI', 
      error: error.message,
      usingAI: !!process.env.BEDROCK_MODEL_ID,
    });
  }
});

// Get dashboard data
router.get('/', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    // Get user with profile (with retry logic for connection issues)
    let user;
    try {
      user = await prisma.user.findUnique({
        where: { id: userId },
        include: {
          profile: true,
          profileTodos: {
            orderBy: { createdAt: 'desc' },
          },
          universityRecommendations: {
            take: 5,
            orderBy: { createdAt: 'desc' },
          },
          lockedUniversities: {
            take: 5,
            orderBy: { lockedAt: 'desc' },
          },
        },
      });
    } catch (dbError: any) {
      // Handle Neon database pause/connection issues
      const isConnectionError = 
        dbError.code === 'P1017' || 
        dbError.code === 'P1001' ||
        dbError.message?.includes('Can\'t reach database server') ||
        dbError.message?.includes('closed') ||
        dbError.message?.includes('ECONNREFUSED');
      
      if (isConnectionError) {
        console.log('⚠️  Database connection issue detected. This might be a Neon database pause.');
        console.log('   Attempting to reconnect...');
        
        try {
          // Reconnect without forcing a global disconnect (safer for concurrent requests)
          await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
          await prisma.$connect();
          
          // Retry the query
          user = await prisma.user.findUnique({
            where: { id: userId },
            include: {
              profile: true,
              profileTodos: {
                orderBy: { createdAt: 'desc' },
              },
              universityRecommendations: {
                take: 5,
                orderBy: { createdAt: 'desc' },
              },
              lockedUniversities: {
                take: 5,
                orderBy: { lockedAt: 'desc' },
              },
            },
          });
          console.log('✅ Database reconnected successfully');
        } catch (retryError: any) {
          console.error('❌ Failed to reconnect to database:', retryError.message);
          console.error('💡 If using Neon.tech, check your dashboard - the database may be paused.');
          console.error('   Visit: https://console.neon.tech to wake up your database');
          throw new Error('Database connection failed. Please check if your Neon database is active.');
        }
      } else {
        throw dbError;
      }
    }

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!user.onboardingCompleted) {
      return res.status(403).json({ 
        message: 'Onboarding not completed',
        redirectTo: '/onboarding',
      });
    }

    if (!user.profile) {
      return res.status(404).json({ message: 'Profile not found' });
    }

    const profile = user.profile;

    // Calculate current profile hash
    const currentProfileHash = calculateProfileHash({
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

    // Check if we have cached AI evaluation and if profile hasn't changed
    let cachedAIStrength = null;
    let needsAIEvaluation = false;

    if (profile.aiEvaluationCache && profile.aiEvaluationDate && profile.profileHash === currentProfileHash) {
      // Use cached AI evaluation
      try {
        cachedAIStrength = profile.aiEvaluationCache as {
          academics: string;
          exams: string;
          sop: string;
          insights: string[];
        };
        console.log('✅ Using cached AI evaluation');
      } catch (error) {
        console.log('⚠️  Cached AI evaluation invalid, will re-evaluate');
        needsAIEvaluation = true;
      }
    } else {
      // Profile changed or no cache - needs AI evaluation
      needsAIEvaluation = true;
      if (!profile.aiEvaluationCache) {
        console.log('📊 No cached AI evaluation, will evaluate');
      } else {
        console.log('📊 Profile changed, will re-evaluate AI');
      }
    }

    // Use rule-based evaluation immediately only if no cached AI evaluation
    let ruleBasedStrength = null;
    if (!cachedAIStrength) {
      ruleBasedStrength = evaluateProfileStrengthRuleBased({
        education: {
          level: profile.educationLevel,
          degree: profile.currentDegree,
          major: profile.major,
          graduationYear: profile.graduationYear,
          gpa: profile.gpa,
          gpaScale: profile.cgpaScale,
        },
        target: {
          degree: profile.intendedDegree,
          field: profile.targetField,
          intakeYear: profile.targetIntakeYear,
          intakeSeason: profile.targetIntakeSeason,
        },
        countries: profile.preferredCountries,
        budget: {
          min: profile.budgetMin,
          max: profile.budgetMax,
          currency: profile.budgetCurrency,
          fundingType: profile.fundingType,
        },
        englishTest: profile.englishTest,
        englishScore: profile.englishScore,
        englishStatus: profile.englishStatus,
        gmatGre: profile.gmatGre,
        gmatGreScore: profile.gmatGreScore,
        gmatGreStatus: profile.gmatGreStatus,
        sopStatus: profile.sopStatus,
        workExperience: profile.workExperience,
        researchExperience: profile.researchExperience,
      });
    }

    // Full counts for stage logic (include uses take: 5)
    const lockedCount = await prisma.lockedUniversity.count({ where: { userId } });
    const submittedCount = await prisma.lockedUniversity.count({ where: { userId, applicationSubmitted: true } });
    const stage4Completed = lockedCount > 0 && lockedCount === submittedCount;

    // Determine current stage
    const currentStage = determineCurrentStage(profile, lockedCount, user.universityRecommendations.length);

    // Clean up any invalid todos (e.g., "Prepare for None")
    await cleanupInvalidTodos(userId, profile);

    // Check for cached AI todos
    let cachedAITodos: Array<{ title: string; description: string; priority: string }> | null = null;
    let needsAITodos = false;

    if (profile.aiTodosCache && profile.profileHash === currentProfileHash) {
      try {
        cachedAITodos = profile.aiTodosCache as Array<{ title: string; description: string; priority: string }>;
      } catch (error) {
        needsAITodos = true;
      }
    } else {
      needsAITodos = true;
    }

    // Do not sync cachedAITodos to ProfileTodo here — tasks are only added via Generate AI on To-Do page (avoids 10 tasks added on every dashboard refresh)

    // Use profile todos (dashboard tasks)
    const todos = user.profileTodos || [];

    // Recalculation is only for profile strength; tasks are generated on To-Do page via Generate AI (no auto-generation)
    const recalculationPending = needsAIEvaluation;

    res.json({
      recalculationPending,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
      },
      profile: {
        education: {
          level: profile.educationLevel,
          degree: profile.currentDegree,
          major: profile.major,
          graduationYear: profile.graduationYear,
          gpa: profile.gpa,
          gpaScale: profile.cgpaScale,
        },
        target: {
          degree: profile.intendedDegree,
          field: profile.targetField,
          intakeYear: profile.targetIntakeYear,
          intakeSeason: profile.targetIntakeSeason,
        },
        countries: profile.preferredCountries,
        budget: {
          min: profile.budgetMin,
          max: profile.budgetMax,
          currency: profile.budgetCurrency,
          fundingType: profile.fundingType,
        },
        englishTest: profile.englishTest,
        englishStatus: profile.englishStatus,
        englishScore: profile.englishScore,
        gmatGre: profile.gmatGre,
        gmatGreStatus: profile.gmatGreStatus,
        gmatGreScore: profile.gmatGreScore,
      },
      profileStrength: cachedAIStrength ? {
        academics: cachedAIStrength.academics as 'Strong' | 'Average' | 'Weak',
        exams: cachedAIStrength.exams as 'Not Started' | 'In Progress' | 'Completed',
        sop: cachedAIStrength.sop as 'Not Started' | 'Draft' | 'Ready',
        insights: cachedAIStrength.insights,
        aiEvaluated: true,
        aiEvaluating: false,
      } : ruleBasedStrength ? {
        academics: ruleBasedStrength.academics,
        exams: ruleBasedStrength.exams,
        sop: ruleBasedStrength.sop,
        insights: ruleBasedStrength.insights,
        aiEvaluating: needsAIEvaluation, // Flag to indicate AI evaluation is needed
        aiEvaluated: false,
      } : {
        academics: 'Average' as const,
        exams: 'Not Started' as const,
        sop: 'Not Started' as const,
        insights: [],
        aiEvaluating: needsAIEvaluation,
        aiEvaluated: false,
      },
      currentStage,
      stage4Completed,
      todos: todos,
      todosAIEvaluating: needsAITodos && !cachedAITodos, // Flag to indicate AI todos are needed
      todosAIEvaluated: !needsAITodos || !!cachedAITodos, // Flag to indicate AI todos are cached
      stats: {
        shortlistedCount: user.universityRecommendations.length,
        lockedCount: user.lockedUniversities.length,
        todosCount: todos.length,
        completedTodosCount: (todos as Array<{ completed: boolean }>).filter(t => t.completed).length,
      },
    });
  } catch (error: any) {
    console.error('Get dashboard error:', error);
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

// Determine current stage
function determineCurrentStage(profile: any, lockedCount: number, shortlistedCount: number): {
  stage: number;
  stageName: string;
  description: string;
} {
  // Stage 4: Preparing Applications (has locked universities)
  if (lockedCount > 0) {
    return {
      stage: 4,
      stageName: 'Preparing Applications',
      description: 'You have locked universities. Focus on completing application requirements.',
    };
  }

  // Stage 3: Finalizing Universities (has shortlisted universities)
  if (shortlistedCount > 0) {
    return {
      stage: 3,
      stageName: 'Finalizing Universities',
      description: 'Review your shortlisted universities and lock your final choices.',
    };
  }

  // Stage 2: Discovering Universities (profile complete, no shortlists yet)
  if (profile.targetField && profile.intendedDegree) {
    return {
      stage: 2,
      stageName: 'Discovering Universities',
      description: 'Start exploring universities that match your profile.',
    };
  }

  // Stage 1: Building Profile (default)
  return {
    stage: 1,
    stageName: 'Building Profile',
    description: 'Complete your profile to unlock university discovery.',
  };
}

// Clean up invalid profile todos (dashboard tasks)
async function cleanupInvalidTodos(userId: string, _profile: any) {
  try {
    const todos = await prisma.profileTodo.findMany({
      where: { userId },
    });

    const invalidPatterns = [
      /prepare for none/i,
      /prepare for not required/i,
      /none exam/i,
      /not required exam/i,
    ];

    for (const todo of todos) {
      const titleLower = todo.title.toLowerCase();
      let isInvalid = invalidPatterns.some(pattern => pattern.test(titleLower));
      if (titleLower.includes('prepare for')) {
        const examName = todo.title.replace(/prepare for/i, '').trim();
        if (examName === 'None' || examName === 'Not Required') isInvalid = true;
      }
      if (isInvalid) {
        try {
          await prisma.profileTodo.delete({ where: { id: todo.id } });
        } catch (deleteError) {
          console.error(`Failed to delete invalid profile todo ${todo.id}:`, deleteError);
        }
      }
    }
  } catch (error: any) {
    console.error('Error cleaning up invalid todos:', error);
  }
}

// Generate initial todos based on profile
async function generateInitialTodos(userId: string, profile: any) {
  const todos = [];

  // Helper to check if exam is valid and needed
  const isValidExam = (test: string | null, status: string | null) => {
    if (!test || !status) return false;
    const testLower = String(test).toLowerCase().trim();
    const statusLower = String(status).toLowerCase().trim();
    
    // Skip if test is "none" or "not required"
    if (testLower === 'none' || testLower === 'not required') return false;
    
    // Skip if already completed or not required
    if (statusLower === 'completed' || statusLower === 'not required') return false;
    
    return true;
  };

  // English test todo
  if (isValidExam(profile.englishTest, profile.englishStatus)) {
    const testName = String(profile.englishTest).trim();
    todos.push({
      userId,
      title: `Prepare for ${testName}`,
      description: profile.englishStatus === 'Booked' 
        ? `Your ${testName} test is booked. Continue your preparation.`
        : `Start preparing for ${testName} exam.`,
      dueDate: null,
    });
  }

  // GRE/GMAT todo
  if (isValidExam(profile.gmatGre, profile.gmatGreStatus)) {
    const testName = String(profile.gmatGre).trim();
    todos.push({
      userId,
      title: `Prepare for ${testName}`,
      description: profile.gmatGreStatus === 'Booked'
        ? `Your ${testName} test is booked. Continue your preparation.`
        : `Start preparing for ${testName} exam.`,
      dueDate: null,
    });
  }

  // SOP todo
  if (profile.sopStatus !== 'Ready') {
    todos.push({
      userId,
      title: 'Work on Statement of Purpose (SOP)',
      description: profile.sopStatus === 'Draft'
        ? 'Continue refining your SOP draft.'
        : 'Start drafting your Statement of Purpose.',
      dueDate: null,
    });
  }

  // LOR todo
  if (profile.lorStatus !== 'Ready') {
    todos.push({
      userId,
      title: 'Request Letters of Recommendation (LOR)',
      description: profile.lorStatus === 'In Progress'
        ? 'Follow up with your recommenders for LORs.'
        : 'Start requesting Letters of Recommendation from professors or employers.',
      dueDate: null,
    });
  }

  // Resume todo
  if (profile.resumeStatus !== 'Ready') {
    todos.push({
      userId,
      title: 'Update Resume/CV',
      description: profile.resumeStatus === 'Draft'
        ? 'Continue refining your resume.'
        : 'Prepare an updated resume highlighting your achievements.',
      dueDate: null,
    });
  }

  // University discovery todo
  todos.push({
    userId,
    title: 'Discover Universities',
    description: `Start exploring universities for ${profile.intendedDegree} in ${profile.targetField}.`,
    dueDate: null,
  });

  // Create profile todos (dashboard tasks)
  if (todos.length > 0) {
    await prisma.profileTodo.createMany({
      data: todos.map((t: { userId: string; title: string; description?: string | null }) => ({
        userId: t.userId,
        title: t.title,
        description: t.description ?? null,
        category: 'General',
        completed: false,
        isAiGenerated: false,
      })),
    });
  }
}

// Toggle todo completion (ProfileTodo - dashboard tasks)
router.patch('/todos/:todoId', authenticateToken, async (req: AuthRequest, res) => {
  try {
    const userId = req.userId;
    const { todoId } = req.params;
    const { completed } = req.body;

    if (!userId) return res.status(401).json({ message: 'Unauthorized' });

    const todo = await prisma.profileTodo.findFirst({
      where: { id: todoId, userId },
    });
    if (!todo) return res.status(404).json({ message: 'Todo not found' });

    const updated = await prisma.profileTodo.update({
      where: { id: todoId },
      data: { completed: completed ?? !todo.completed },
    });
    res.json({ todo: updated });
  } catch (error: any) {
    console.error('Toggle todo error:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

export default router;
