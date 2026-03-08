import { getChatModel } from '../services/aiModelService.js';

interface StrategyInput {
  universityName: string;
  universityCategory: string;
  whyItFits: string;
  risks: string[];
  costAnalysis?: string;
  nextSteps?: string;
  profileSummary: string;
  targetIntake: string;
}

async function generateApplicationStrategyWithBedrock(
  input: StrategyInput
): Promise<string> {
  const prompt = `You are an expert study-abroad counselor. Generate a detailed, comprehensive application strategy for a student applying to ${input.universityName}.

University Context:
- Category: ${input.universityCategory}
- Why it fits: ${input.whyItFits}
- Key Risks: ${input.risks.join('; ')}
${input.costAnalysis ? `- Cost Analysis: ${input.costAnalysis}` : ''}
${input.nextSteps ? `- Next Steps: ${input.nextSteps}` : ''}

Student Profile Summary:
${input.profileSummary}

Target Intake: ${input.targetIntake}

Generate a detailed application strategy (500-800 words) that includes:

1. **Application Timeline** - Month-by-month breakdown leading up to the application deadline
2. **Required Documents** - Complete list with specific requirements for this university
3. **Application Process** - Step-by-step guide specific to this university
4. **Strengths to Highlight** - What aspects of the student's profile to emphasize
5. **Areas to Address** - How to mitigate risks and strengthen weak areas
6. **Financial Planning** - Specific guidance based on the cost analysis
7. **Next Steps** - Immediate actions the student should take

Write in a clear, encouraging, and professional tone. Use markdown formatting with headers (##), bullet points (-), and bold text (**) for emphasis.

Return ONLY the strategy text, no JSON wrapper or code blocks.`;

  const model = getChatModel();
  const result = await model.generateContent({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.7,
      topP: 0.95,
      maxOutputTokens: 2000,
    },
  });
  const text = result.response?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!text) {
    throw new Error('No response text from API');
  }

  // Clean up the response (remove markdown code blocks if present)
  let cleaned = text.trim();
  cleaned = cleaned.replace(/```markdown\n?/g, '').replace(/```\n?/g, '').trim();

  return cleaned;
}

export async function generateApplicationStrategy(input: StrategyInput): Promise<string> {
  console.log(`🤖 Generating detailed application strategy (Bedrock) for ${input.universityName}...`);

  try {
    const strategy = await generateApplicationStrategyWithBedrock(input);
    console.log(`✅ Generated detailed application strategy (${strategy.length} chars)`);
    return strategy;
  } catch (error: any) {
    console.error('❌ Error generating application strategy:', error.message);
    // Return basic strategy as fallback
    return `## Application Strategy for ${input.universityName}

Based on your profile and ${input.universityName}, here's your personalized application strategy:

**Why ${input.universityName} Fits:**
${input.whyItFits}

**Key Considerations:**
${input.risks.length > 0 ? input.risks.map((r: string) => `• ${r}`).join('\n') : 'No major concerns identified.'}

**Next Steps:**
${input.nextSteps || 'Focus on strengthening your application materials and meeting all deadlines.'}`;
  }
}
