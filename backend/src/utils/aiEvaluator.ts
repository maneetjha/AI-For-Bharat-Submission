import { getChatModel } from '../services/aiModelService.js';

interface ProfileData {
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
  workExperience: number | null;
  researchExperience: boolean;
}

export interface ProfileStrength {
  academics: 'Strong' | 'Average' | 'Weak';
  exams: 'Not Started' | 'In Progress' | 'Completed';
  sop: 'Not Started' | 'Draft' | 'Ready';
  insights: string[];
}

/** Uses AI model adapter. On failure, falls back to rule-based. */
export async function evaluateProfileStrength(profile: ProfileData): Promise<ProfileStrength> {
  try {
    const model = getChatModel();
    const prompt = `You are an expert study-abroad counselor evaluating a student's profile. Analyze the following and return a JSON object.

Profile:
- Education: ${profile.education.degree} in ${profile.education.major}, graduating ${profile.education.graduationYear}
- GPA: ${profile.education.gpa ?? 'Not provided'} (scale: ${profile.education.gpaScale ?? 'N/A'})
- Target: ${profile.target.degree} in ${profile.target.field}, ${profile.target.intakeSeason} ${profile.target.intakeYear}
- Countries: ${profile.countries.join(', ')}
- Budget: ${profile.budget.min && profile.budget.max ? `$${profile.budget.min / 1000}k–$${profile.budget.max / 1000}k` : 'Not specified'} (${profile.budget.fundingType})
- English: ${profile.englishTest ?? 'None'} (${profile.englishStatus ?? 'N/A'}, score: ${profile.englishScore ?? 'N/A'})
- GRE/GMAT: ${profile.gmatGre ?? 'None'} (${profile.gmatGreStatus ?? 'N/A'}, score: ${profile.gmatGreScore ?? 'N/A'})
- SOP: ${profile.sopStatus}, Work: ${profile.workExperience ?? 0} yrs, Research: ${profile.researchExperience ? 'Yes' : 'No'}

Return ONLY valid JSON with this exact structure (no markdown):
{
  "academics": "Strong" | "Average" | "Weak",
  "exams": "Not Started" | "In Progress" | "Completed",
  "sop": "Not Started" | "Draft" | "Ready",
  "insights": ["insight1", "insight2", "insight3", "insight4", "insight5"]
}
- academics: based on GPA, degree, major, work/research
- exams: based on English and GRE/GMAT status
- sop: use the provided SOP status
- insights: provide exactly 3 to 5 short actionable insights (max 60 chars each) for this student`;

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
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('No JSON in response');
    const evaluation = JSON.parse(jsonMatch[0]);
    const insights = Array.isArray(evaluation.insights)
      ? evaluation.insights.slice(0, 5).map((i: any) => String(i ?? '').trim().slice(0, 60)).filter(Boolean)
      : [];
    const ruleBased = evaluateProfileStrengthRuleBased(profile);
    const finalInsights = insights.length >= 3 ? insights : [...insights, ...ruleBased.insights].slice(0, 5);
    return {
      academics: ['Strong', 'Average', 'Weak'].includes(evaluation.academics) ? evaluation.academics : ruleBased.academics,
      exams: ['Not Started', 'In Progress', 'Completed'].includes(evaluation.exams) ? evaluation.exams : ruleBased.exams,
      sop: ['Not Started', 'Draft', 'Ready'].includes(evaluation.sop) ? evaluation.sop : ruleBased.sop,
      insights: finalInsights.length >= 3 ? finalInsights : ruleBased.insights,
    };
  } catch (err: any) {
    console.warn('Profile strength AI evaluation failed, using rule-based:', err?.message ?? err);
    return evaluateProfileStrengthRuleBased(profile);
  }
}

export function evaluateProfileStrengthRuleBased(profile: ProfileData): ProfileStrength {
  const insights: string[] = [];

  let academics: 'Strong' | 'Average' | 'Weak' = 'Average';
  if (profile.education.gpa) {
    const gpaValue = profile.education.gpa;
    const scale = profile.education.gpaScale || '4.0';
    let normalizedGPA = gpaValue;
    if (scale === '10.0') normalizedGPA = (gpaValue / 10) * 4;
    else if (scale === '100') normalizedGPA = (gpaValue / 100) * 4;
    if (normalizedGPA >= 3.5) {
      academics = 'Strong';
      insights.push('Strong academic performance');
    } else if (normalizedGPA < 3.0) {
      academics = 'Weak';
      insights.push('Consider improving GPA');
    }
  } else insights.push('Add GPA for better evaluation');

  const englishDone = profile.englishStatus === 'Completed';
  const greGmatDone = profile.gmatGreStatus === 'Completed' || profile.gmatGreStatus === 'Not Required';
  let exams: 'Not Started' | 'In Progress' | 'Completed' = 'Not Started';
  if (englishDone && greGmatDone) {
    exams = 'Completed';
    insights.push('All exams completed');
  } else if (profile.englishStatus === 'Booked' || profile.gmatGreStatus === 'Booked') {
    exams = 'In Progress';
    insights.push('Complete pending exams');
  } else insights.push('Start exam preparation');

  const sop = (profile.sopStatus || 'Not Started') as 'Not Started' | 'Draft' | 'Ready';
  if (sop === 'Not Started') insights.push('Begin SOP drafting');

  return {
    academics,
    exams,
    sop,
    insights: insights.length >= 3 ? insights : [...insights, 'Review your profile for stronger applications'].slice(0, 5),
  };
}
