/**
 * Parse natural-language university search query with LLM into structured filters (country, keywords).
 * Used by POST /api/universities/ai-search. Uses shared discover model adapter.
 * We only have name, aliases, country in our data; keywords are used for Fuse search on name/aliases.
 */

import { getDiscoverModel } from '../services/aiModelService.js';

export type ParsedAISearch = { country?: string; keywords?: string[] };

const COUNTRY_ALIASES: Record<string, string> = {
  uk: 'United Kingdom',
  us: 'United States',
  usa: 'United States',
  uae: 'United Arab Emirates',
};

function normalizeCountry(c: string): string {
  const lower = c.trim().toLowerCase();
  return COUNTRY_ALIASES[lower] || c.trim();
}

/**
 * Call the model adapter to extract country (full name) and keywords from user query.
 * Returns null on failure (caller should fall back to plain text search).
 */
export async function parseAISearchQuery(query: string): Promise<ParsedAISearch | null> {
  const trimmed = typeof query === 'string' ? query.trim() : '';
  if (!trimmed) return null;

  try {
    const model = getDiscoverModel();
    const prompt = `You are a university search assistant. The user typed a natural language search. Extract:
1) country: one country name in full (e.g. "United States", "Canada", "United Kingdom", "Australia"). If they said "UK" or "US" use "United Kingdom" or "United States". If they said "Europe" or "Asia" leave country empty. If no country mentioned, leave empty.
2) keywords: 1-5 short words or phrases that describe the kind of university or program (e.g. "engineering", "computer science", "CS", "affordable", "top ranked", "business"). Use these for matching university names/aliases. If the query is just a university name or alias, use that as the only keyword.

Reply with ONLY a JSON object, no other text. Example: {"country":"Canada","keywords":["engineering","affordable"]}
User query: "${trimmed.replace(/"/g, '\\"')}"`;

    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens: 10000,
        temperature: 0.2,
      },
    });

    const text = result.response?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) return null;

    const jsonMatch = text.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : null;
    if (!parsed || typeof parsed !== 'object') return null;

    const country = typeof parsed.country === 'string' && parsed.country.trim()
      ? normalizeCountry(parsed.country)
      : undefined;
    const keywords = Array.isArray(parsed.keywords)
      ? parsed.keywords.filter((k: unknown) => typeof k === 'string' && k.trim()).map((k: string) => k.trim()).slice(0, 5)
      : undefined;

    return { country, keywords };
  } catch (err) {
    console.warn('[aiSearchParser] Parse failed, falling back to plain search:', (err as Error)?.message);
    return null;
  }
}
