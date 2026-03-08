import { getChatModel } from '../services/aiModelService.js';

interface AITodo {
  title: string;
  description: string;
  priority: 'High' | 'Medium' | 'Low';
}

interface UniversityTodoInput {
  universityName: string;
  universityCategory: string;
  whyItFits: string;
  risks: string[];
  nextSteps?: string;
  profileSummary: string;
}

async function generateUniversityTodosWithBedrock(
  input: UniversityTodoInput
): Promise<AITodo[]> {
  const prompt = `You are an expert study-abroad counselor. Generate a prioritized list of actionable to-do items specifically for applying to ${input.universityName}.

University Context:
- Category: ${input.universityCategory}
- Why it fits: ${input.whyItFits}
- Key Risks: ${input.risks.join('; ')}
${input.nextSteps ? `- Next Steps: ${input.nextSteps}` : ''}

Student Profile Summary:
${input.profileSummary}

Generate 5-8 prioritized to-do items as a JSON array. Each item should be SPECIFIC to this university application:
- title: Short, actionable title (max 60 chars)
- description: Detailed description explaining what needs to be done (max 150 chars)
- priority: "High", "Medium", or "Low"

Focus on university-specific actions:
1. University-specific application requirements (deadlines, documents, forms)
2. SOP customization for this university
3. LOR requirements specific to this university
4. Exam score submission (if required)
5. Financial documentation for this university
6. Application fee payment
7. Interview preparation (if applicable)
8. Scholarship applications specific to this university

Return ONLY a valid JSON array, no other text:
[
  {
    "title": "Submit IELTS scores to ${input.universityName}",
    "description": "Request official IELTS score report to be sent directly to the university admissions office",
    "priority": "High"
  },
  ...
]`;

  const model = getChatModel();
  const result = await model.generateContent({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens: 1600, temperature: 0.3 },
  });
  const text = result.response?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!text) {
    throw new Error('No response text from API');
  }

  // Extract JSON from response
  const jsonMatch = text.match(/\[[\s\S]*\]/);
  if (jsonMatch) {
    try {
      const todos = JSON.parse(jsonMatch[0]);
      
      if (Array.isArray(todos)) {
        return todos.slice(0, 8).map((todo: any) => ({
          title: String(todo.title || '').substring(0, 60),
          description: String(todo.description || '').substring(0, 150),
          priority: ['High', 'Medium', 'Low'].includes(todo.priority) ? todo.priority : 'Medium' as 'High' | 'Medium' | 'Low',
        }));
      }
    } catch (parseError) {
      console.error('Error parsing todos JSON:', parseError);
    }
  }

  throw new Error('Invalid JSON response from AI');
}

export async function generateUniversityTodos(input: UniversityTodoInput): Promise<AITodo[]> {
  console.log(`🤖 Generating university-specific todos (Bedrock) for ${input.universityName}...`);

  try {
    const todos = await generateUniversityTodosWithBedrock(input);
    console.log(`✅ Generated ${todos.length} university-specific todos`);
    return todos;
  } catch (error: any) {
    console.error('❌ Error generating university todos:', error.message);
    return [];
  }
}
