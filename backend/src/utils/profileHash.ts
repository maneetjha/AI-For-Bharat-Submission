import crypto from 'crypto';

/**
 * Calculate a hash of profile data to detect changes
 * This hash is used to determine if AI evaluation needs to be re-run
 */
export function calculateProfileHash(profile: {
  educationLevel: string;
  currentDegree: string;
  major: string;
  graduationYear: number;
  gpa: number | null;
  cgpaScale: string | null;
  intendedDegree: string;
  targetField: string;
  targetIntakeYear: number;
  targetIntakeSeason: string | null;
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
  fundingType: string;
  preferredCountries: string[];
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
}): string {
  // Create a string representation of all profile fields
  const profileString = JSON.stringify({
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
    preferredCountries: profile.preferredCountries.sort().join(','),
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

  // Calculate SHA256 hash
  return crypto.createHash('sha256').update(profileString).digest('hex');
}
