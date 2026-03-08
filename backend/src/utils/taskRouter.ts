/**
 * Routes AI-suggested tasks to the correct store:
 * - Profile-related (exams, LOR, SOP, resume, documents, general prep) → ProfileTodo (dashboard)
 * - Application-related (university-specific: deadlines, submit form for X) → ApplicationTask (strategy page)
 */
import prisma from '../config/database.js';
import { getCanonicalUniversityName } from './universityNormalizer.js';

export const UNIVERSITY_NOT_LOCKED = 'UNIVERSITY_NOT_LOCKED';

function toSlug(name: string): string {
    return name
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}

export type ResolveUniversityResult = {
    universityId: string;
    canonicalName: string;
    standardized: boolean;
};

/** Resolve "University Name", "MIT", or "Name, Country" to universityId from user's locked list only. Application tasks are allowed only for locked universities. */
export async function resolveUniversityId(userId: string, university: string): Promise<ResolveUniversityResult | null> {
    if (!university || typeof university !== 'string') return null;
    const [namePart, countryPart] = university.split(',').map((s) => s.trim());
    const rawName = namePart || university.trim();
    if (!rawName) return null;

    const { canonicalName, changed } = await getCanonicalUniversityName(rawName, countryPart);
    const slug = toSlug(canonicalName);
    const slugRaw = toSlug(rawName);
    if (!slug && !slugRaw) return null;

    const trySlug = async (id: string) => {
        const locked = await prisma.lockedUniversity.findFirst({
            where: { userId, universityId: id },
        });
        if (locked) return { universityId: locked.universityId, canonicalName: locked.universityName || canonicalName || rawName, standardized: changed };
        return null;
    };
    const result = await trySlug(slug || slugRaw);
    if (result) return result;
    if (slug && slug !== slugRaw) return await trySlug(slugRaw);
    return null;
}

export type TaskInput = {
    title: string;
    description?: string;
    priority?: string;
    taskType?: 'profile' | 'application';
    university?: string; // "Full Name, Country" or slug for application tasks
};

export type TaskResult =
    | { kind: 'profile'; id: string }
    | { kind: 'application'; id: string; universityId: string; standardizedName?: string };

/**
 * Create one task: ProfileTodo (dashboard) or ApplicationTask (strategy page).
 * - If taskType === 'application' and university is provided but not in locked list → throws UNIVERSITY_NOT_LOCKED.
 * - If taskType === 'application' and university resolves → ApplicationTask (with standardizedName if name was normalized).
 * - Otherwise → ProfileTodo (category General; isAiGenerated true if from AI).
 */
export async function createRoutedTask(
    userId: string,
    input: TaskInput,
    options: { isAiGenerated?: boolean } = {}
): Promise<TaskResult | null> {
    const { title, description, taskType, university } = input;
    const isApp = taskType === 'application' && university;
    let resolved: ResolveUniversityResult | null = null;
    if (isApp) {
        resolved = await resolveUniversityId(userId, university);
        if (!resolved) {
            throw new Error(UNIVERSITY_NOT_LOCKED);
        }
    }

    const universityId = resolved?.universityId ?? null;
    const effectiveApp = isApp && universityId;
    if (effectiveApp) {
        const titleTrim = title.slice(0, 255);
        const existing = await prisma.applicationTask.findFirst({
            where: { userId, universityId, title: titleTrim },
        });
        if (existing) {
            return {
                kind: 'application',
                id: existing.id,
                universityId,
                ...(resolved!.standardized ? { standardizedName: resolved!.canonicalName } : {}),
            };
        }
        const task = await prisma.applicationTask.create({
            data: {
                userId,
                universityId,
                title: titleTrim,
                description: description?.slice(0, 500) ?? null,
                priority: (input.priority === 'High' || input.priority === 'Low' ? input.priority : 'Medium') as 'High' | 'Medium' | 'Low',
                category: 'Other',
                completed: false,
                isAiGenerated: options.isAiGenerated ?? true,
            },
        });
        return {
            kind: 'application',
            id: task.id,
            universityId,
            ...(resolved!.standardized ? { standardizedName: resolved!.canonicalName } : {}),
        };
    }

    // Profile task (dashboard)
    const existing = await prisma.profileTodo.findFirst({
        where: { userId, title: title.slice(0, 255) },
    });
    if (existing) return { kind: 'profile', id: existing.id };
    const todo = await prisma.profileTodo.create({
        data: {
            userId,
            title: title.slice(0, 255),
            description: description?.slice(0, 500) ?? null,
            category: 'General',
            completed: false,
            isAiGenerated: options.isAiGenerated ?? true,
        },
    });
    return { kind: 'profile', id: todo.id };
}
