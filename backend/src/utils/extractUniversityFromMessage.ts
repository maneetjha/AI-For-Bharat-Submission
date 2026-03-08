/**
 * Extract the university name the user wants to add to shortlist from a natural-language message.
 * Used by POST /api/shortlist/add-from-message so we don't rely on regex (e.g. "can you add X" → X).
 */

import { getChatModelPrimary } from '../services/aiModelService.js';

/**
 * Call AI to extract the full, official university name from a user message.
 * Returns a string like "University of Waterloo, Canada" or "Massachusetts Institute of Technology, United States".
 * Returns null on failure (caller should show error or fall back).
 */
export async function extractUniversityNameFromMessage(userMessage: string): Promise<string | null> {
  const trimmed = typeof userMessage === 'string' ? userMessage.trim() : '';
  if (!trimmed || trimmed.length < 3) return null;

  try {
    const model = getChatModelPrimary();
    const prompt = `You are a study-abroad assistant. The user wants to add a university to their shortlist. From their message, extract ONLY the full, official university name they mean.

Rules:
- Return ONLY the university name, optionally followed by comma and country (e.g. "University of Waterloo, Canada" or "MIT, United States").
- Use the full official name when possible (e.g. "Massachusetts Institute of Technology" not just "MIT" if the message says "MIT").
- Strip any conversational phrases (e.g. "can you add", "please add", "I want to add X to my shortlist" → return only "X" or full name).
- If the message mentions a nickname or abbreviation (e.g. "Waterloo", "MIT"), return the full name and country if you can infer it (e.g. "University of Waterloo, Canada", "Massachusetts Institute of Technology, United States").
- No other text, no quotes, no explanation. Just: University Name, Country (or University Name if country unknown).

User message: "${trimmed.replace(/"/g, '\\"')}"`;

    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: 256,
        temperature: 0.1,
      },
    });

    const text = result.response?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) return null;

    // Take first line and strip quotes/code fences
    const line = text.split('\n')[0].trim().replace(/^["'`]|["'`]$/g, '').trim();
    if (line.length < 2) return null;

    return line;
  } catch (err) {
    console.warn('[extractUniversityFromMessage] AI extract failed:', (err as Error)?.message);
    return null;
  }
}
