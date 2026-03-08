import type { AiSearchOptions, AiSearchResult } from './aiSearchService.js';
import { runAiSearch } from './aiSearchService.js';

/**
 * Compatibility shim retained so old imports keep working after Bedrock migration.
 */
export async function runAiSearchWithGenai(query: string, options?: AiSearchOptions): Promise<AiSearchResult> {
  return runAiSearch(query, options);
}
