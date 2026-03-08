// University recommendation service
// Currently uses mock data with profile-based adjustments
// TODO: Can be enhanced with the AI model adapter for personalized recommendations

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
  workExperience: number | null;
  researchExperience: boolean;
}

interface University {
  id: string;
  name: string;
  country: string;
  category: 'Dream' | 'Target' | 'Safe';
  fitScore: number;
  acceptanceChance: 'Low' | 'Medium' | 'High';
  costLevel: 'Low' | 'Medium' | 'High';
  keyRisks: string[];
  whyItFits: string;
  costAnalysis: string;
  tuition: number;
  livingCost: number;
  currency: string;
}

// Mock university data (fallback if AI fails)
const MOCK_UNIVERSITIES: University[] = [
  {
    id: 'stanford-university',
    name: 'Stanford University',
    country: 'United States',
    category: 'Dream',
    fitScore: 65,
    acceptanceChance: 'Low',
    costLevel: 'High',
    keyRisks: ['Very competitive admission', 'High tuition costs', 'Requires exceptional profile'],
    whyItFits: 'Strong CS program aligns with your field. However, admission is highly competitive.',
    costAnalysis: 'Tuition and living costs are significantly above typical budgets. Financial aid may be available.',
    tuition: 55000,
    livingCost: 25000,
    currency: 'USD',
  },
  {
    id: 'university-of-toronto',
    name: 'University of Toronto',
    country: 'Canada',
    category: 'Target',
    fitScore: 78,
    acceptanceChance: 'Medium',
    costLevel: 'Medium',
    keyRisks: ['Competitive for international students', 'Limited funding options'],
    whyItFits: 'Excellent CS program with good reputation. More affordable than US options.',
    costAnalysis: 'Tuition is moderate for international students. Living costs in Toronto are reasonable.',
    tuition: 45000,
    livingCost: 18000,
    currency: 'CAD',
  },
  {
    id: 'university-of-waterloo',
    name: 'University of Waterloo',
    country: 'Canada',
    category: 'Target',
    fitScore: 82,
    acceptanceChance: 'Medium',
    costLevel: 'Medium',
    keyRisks: ['Co-op program competitive', 'Strong emphasis on work experience'],
    whyItFits: 'Renowned for CS and co-op programs. Good value for money.',
    costAnalysis: 'Moderate tuition with excellent co-op opportunities to offset costs.',
    tuition: 42000,
    livingCost: 15000,
    currency: 'CAD',
  },
  {
    id: 'carnegie-mellon-university',
    name: 'Carnegie Mellon University',
    country: 'United States',
    category: 'Dream',
    fitScore: 70,
    acceptanceChance: 'Low',
    costLevel: 'High',
    keyRisks: ['Extremely competitive', 'High costs', 'Requires strong GRE scores'],
    whyItFits: 'Top-tier CS program. Excellent for your field but very competitive.',
    costAnalysis: 'High tuition and living costs. Limited financial aid for international students.',
    tuition: 58000,
    livingCost: 22000,
    currency: 'USD',
  },
  {
    id: 'university-of-british-columbia',
    name: 'University of British Columbia',
    country: 'Canada',
    category: 'Safe',
    fitScore: 75,
    acceptanceChance: 'High',
    costLevel: 'Medium',
    keyRisks: ['Vancouver living costs', 'Moderate competition'],
    whyItFits: 'Good CS program with reasonable admission requirements. Fits your budget.',
    costAnalysis: 'Moderate costs with good scholarship opportunities.',
    tuition: 40000,
    livingCost: 20000,
    currency: 'CAD',
  },
  {
    id: 'university-of-california-berkeley',
    name: 'University of California, Berkeley',
    country: 'United States',
    category: 'Dream',
    fitScore: 68,
    acceptanceChance: 'Low',
    costLevel: 'High',
    keyRisks: ['Extremely competitive', 'High out-of-state tuition', 'Strong research focus required'],
    whyItFits: 'Elite CS program. Excellent reputation but very difficult admission.',
    costAnalysis: 'High out-of-state tuition. Limited financial aid for international students.',
    tuition: 52000,
    livingCost: 24000,
    currency: 'USD',
  },
];

export async function generateUniversityRecommendations(profile: ProfileData): Promise<University[]> {
  // For now, return mock data with profile-based adjustments
  // TODO: Integrate with AI model adapter for personalized recommendations
  
  const adjustedUniversities = MOCK_UNIVERSITIES.map((uni) => {
    // Adjust fit score based on profile
    let adjustedFitScore = uni.fitScore;
    
    // Adjust based on budget
    if (profile.budget.max) {
      const totalCost = uni.tuition + uni.livingCost;
      if (totalCost > profile.budget.max * 1.2) {
        adjustedFitScore -= 15;
      } else if (totalCost <= profile.budget.max) {
        adjustedFitScore += 10;
      }
    }
    
    // Adjust based on country preference
    if (profile.countries.length > 0 && !profile.countries.some(c => uni.country.toLowerCase().includes(c.toLowerCase()))) {
      adjustedFitScore -= 5;
    }
    
    // Adjust based on GPA
    if (profile.education.gpa) {
      if (profile.education.gpa >= 3.7) {
        adjustedFitScore += 5;
      } else if (profile.education.gpa < 3.0) {
        adjustedFitScore -= 10;
      }
    }
    
    // Clamp fit score
    adjustedFitScore = Math.max(0, Math.min(100, adjustedFitScore));
    
    // Recalculate category based on adjusted fit score
    let category: 'Dream' | 'Target' | 'Safe' = uni.category;
    if (adjustedFitScore >= 80 && uni.acceptanceChance !== 'Low') {
      category = 'Safe';
    } else if (adjustedFitScore >= 70) {
      category = 'Target';
    } else {
      category = 'Dream';
    }
    
    return {
      ...uni,
      fitScore: Math.round(adjustedFitScore),
      category,
    };
  });
  
  // Sort by fit score (descending)
  return adjustedUniversities.sort((a, b) => b.fitScore - a.fitScore);
}
