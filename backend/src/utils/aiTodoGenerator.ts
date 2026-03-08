import { getChatModel } from '../services/aiModelService.js';

export interface ProfileData {
  education: {
    level: string;
    degree: string;
    major: string;
    graduationYear: number;
    gpa: number | null;
    gpaScale: string | null;
  };
  target: {
    degree: string;
    field: string;
    intakeYear: number;
    intakeSeason: string | null;
  };
  countries: string[];
  budget: {
    min: number | null;
    max: number | null;
    currency: string;
    fundingType: string;
  };
  englishTest: string | null;
  englishScore: number | null;
  englishStatus: string | null;
  gmatGre: string | null;
  gmatGreScore: number | null;
  gmatGreStatus: string | null;
  sopStatus: string;
  lorStatus: string | null;
  resumeStatus: string | null;
  workExperience: number | null;
  researchExperience: boolean;
}

export interface AITodo {
  title: string;
  description: string;
  priority: 'High' | 'Medium' | 'Low';
}

/** Uses AI model adapter for profile todo generation. On failure returns []. */
export async function generateAITodos(profile: ProfileData): Promise<AITodo[]> {
  try {
    const model = getChatModel();
    const prompt = `You are an expert study-abroad counselor. Based on this student profile, generate up to 10 actionable to-do items as a JSON array. Each item must be ONE LINE only (title only, no long description).

Profile:
- Education: ${profile.education.degree} in ${profile.education.major}, graduating ${profile.education.graduationYear}
- GPA: ${profile.education.gpa ?? 'Not provided'} (scale: ${profile.education.gpaScale ?? 'N/A'})
- Target: ${profile.target.degree} in ${profile.target.field}, ${profile.target.intakeSeason} ${profile.target.intakeYear}
- Countries: ${profile.countries.join(', ')}
- Budget: ${profile.budget.min && profile.budget.max ? `$${profile.budget.min / 1000}k–$${profile.budget.max / 1000}k` : 'Not specified'} (${profile.budget.fundingType})
- English: ${profile.englishTest ?? 'None'} (${profile.englishStatus ?? 'N/A'}, score: ${profile.englishScore ?? 'N/A'})
- GRE/GMAT: ${profile.gmatGre ?? 'None'} (${profile.gmatGreStatus ?? 'N/A'}, score: ${profile.gmatGreScore ?? 'N/A'})
- SOP: ${profile.sopStatus}, LOR: ${profile.lorStatus ?? 'N/A'}, Resume: ${profile.resumeStatus ?? 'N/A'}
- Work: ${profile.workExperience ?? 0} yrs, Research: ${profile.researchExperience ? 'Yes' : 'No'}

Focus on: (1) Standardized tests (IELTS/TOEFL/GRE/GMAT) if missing or low; (2) Profile improvement (work, research, projects); (3) Document prep (Resume, LOR, SOP). Do NOT include university research or shortlisting.

Rules: Maximum 10 items. Each title must be one short line (max 60 chars). Examples: "Complete IELTS test", "Draft SOP", "Request LOR from professor".

Return ONLY a valid JSON array, no markdown:
[
  {"title": "One-line todo (max 60 chars)", "description": "", "priority": "High"|"Medium"|"Low"},
  ...
]`;

    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        maxOutputTokens: 10000,
        temperature: 0.3,
      } as any,
    });

    const response = result.response as any;
    let rawText = '';
    if (response?.candidates?.length) {
      for (const c of response.candidates) {
        if (c?.content?.parts?.length) {
          for (const p of c.content.parts) {
            if (p?.text) rawText += p.text;
          }
        }
      }
    }
    const jsonMatch = rawText.match(/\[[\s\S]*\]/);
    if (!jsonMatch) return [];
    const todos = JSON.parse(jsonMatch[0]);
    if (!Array.isArray(todos)) return [];
    const normalized = todos.slice(0, 10).map((t: any) => ({
      title: String(t?.title ?? '').trim().slice(0, 60),
      description: String(t?.description ?? '').trim().slice(0, 120),
      priority: ['High', 'Medium', 'Low'].includes(t?.priority) ? t.priority : 'Medium' as 'High' | 'Medium' | 'Low',
    }));
    console.log('🤖 AI: profile todos generated:', normalized.length);
    return normalized;
  } catch (err: any) {
    console.warn('Profile todo AI generation failed:', err?.message ?? err);
    return [];
  }
}
