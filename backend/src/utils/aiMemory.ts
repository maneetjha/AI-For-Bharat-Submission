import prisma from '../config/database.js';
import { getSessionMemory, setSessionMemory } from '../services/dynamoCache.js';

/**
 * Build or update AI Memory for a user
 * This creates a condensed version of user context to save tokens
 */
export async function buildOrUpdateAIMemory(userId: string): Promise<void> {
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            include: {
                profile: true,
                universityRecommendations: {
                    select: {
                        universityName: true,
                        universityId: true,
                        country: true,
                    },
                },
                lockedUniversities: true,
            },
        });

        if (!user || !user.profile) {
            return; // No profile, can't build memory
        }

        const profile = user.profile;

        // Build condensed profile (max 150 chars)
        const condensedProfile = [
            `${profile.educationLevel} ${profile.currentDegree}`,
            profile.major ? `in ${profile.major}` : '',
            profile.gpa ? `GPA ${profile.gpa}` : '',
            `→ ${profile.intendedDegree} ${profile.targetField}`,
            profile.preferredCountries.length > 0 ? `in ${profile.preferredCountries.join('/')}` : '',
            profile.budgetMin && profile.budgetMax 
                ? `Budget: ${profile.budgetMin}-${profile.budgetMax} ${profile.budgetCurrency || 'USD'}`
                : '',
        ]
            .filter(Boolean)
            .join(', ')
            .substring(0, 150);

        // Determine current stage (shortlist = universityRecommendations)
        const stage =
            user.lockedUniversities.length > 0
                ? 'Stage 4: Preparing Applications'
                : user.universityRecommendations.length > 0
                    ? 'Stage 3: Finalizing Universities'
                    : 'Stage 2: Discovering Universities';

        // Get shortlisted university names from recommendations
        const shortlistedUnis = user.universityRecommendations.map((r) => {
            const name = r.universityName || r.universityId;
            const country = r.country || '';
            return country ? `${name}, ${country}` : name;
        });

        // Get locked university names
        const lockedUnis = user.lockedUniversities.map((u) => 
            u.universityName || u.universityId
        );

        // Key preferences as JSON
        const keyPreferences = {
            countries: profile.preferredCountries,
            budgetRange: profile.budgetMin && profile.budgetMax 
                ? `${profile.budgetMin}-${profile.budgetMax} ${profile.budgetCurrency || 'USD'}`
                : null,
            intendedDegree: profile.intendedDegree,
            targetField: profile.targetField,
            examStatus: {
                english: profile.englishStatus,
                greGmat: profile.gmatGreStatus,
            },
        };

        // Upsert memory
        await prisma.aIMemory.upsert({
            where: { userId },
            create: {
                userId,
                condensedProfile,
                currentStage: stage,
                shortlistedUnis,
                lockedUnis,
                keyPreferences: keyPreferences as any,
            },
            update: {
                condensedProfile,
                currentStage: stage,
                shortlistedUnis,
                lockedUnis,
                keyPreferences: keyPreferences as any,
            },
        });

        await setSessionMemory(userId, {
            condensedProfile,
            currentStage: stage,
            shortlistedUnis,
            lockedUnis,
            keyPreferences,
            lastUpdated: new Date().toISOString(),
        }, 3600);
    } catch (error) {
        console.error('Error building AI memory:', error);
        // Don't throw - memory is optional
    }
}

/**
 * Get AI Memory for a user (or build if doesn't exist)
 */
export async function getAIMemory(userId: string) {
    const dynamoMemory = await getSessionMemory<any>(userId);
    if (dynamoMemory) {
        return {
            ...dynamoMemory,
            userId,
            lastUpdated: new Date(dynamoMemory.lastUpdated || Date.now()),
        };
    }

    let memory = await prisma.aIMemory.findUnique({
        where: { userId },
    });

    // If no memory exists, build it
    if (!memory) {
        await buildOrUpdateAIMemory(userId);
        memory = await prisma.aIMemory.findUnique({
            where: { userId },
        });
    }

    if (memory) {
        await setSessionMemory(userId, {
            condensedProfile: memory.condensedProfile,
            currentStage: memory.currentStage,
            shortlistedUnis: memory.shortlistedUnis,
            lockedUnis: memory.lockedUnis,
            keyPreferences: memory.keyPreferences,
            lastUpdated: memory.lastUpdated.toISOString(),
        }, 3600);
    }

    return memory;
}
