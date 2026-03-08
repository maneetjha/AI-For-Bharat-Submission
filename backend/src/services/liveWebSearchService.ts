type SearchHit = {
  snippet: string;
  url?: string;
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export function shouldUseLiveWeb(query: string): boolean {
  const q = String(query || '').toLowerCase();
  return /\b(deadline|latest|current|updated|update|tuition|fee|cost|ranking|scholarship|visa|admission cycle)\b/.test(q);
}

export type LiveWebMode = 'smart' | 'always' | 'off';

export function getLiveWebMode(): LiveWebMode {
  const raw = String(process.env.AI_SEARCH_LIVE_WEB_MODE || '').trim().toLowerCase();
  if (raw === 'always') return 'always';
  if (raw === 'off') return 'off';

  // Backward compatibility: existing boolean-style flag still works.
  if (String(process.env.AI_SEARCH_LIVE_WEB || '').trim().toLowerCase() === 'false') {
    return 'off';
  }
  return 'smart';
}

export function shouldRunLiveWeb(query: string): boolean {
  const mode = getLiveWebMode();
  if (mode === 'off') return false;
  if (mode === 'always') return true;
  return shouldUseLiveWeb(query);
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 3000): Promise<unknown> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchDuckDuckGo(query: string): Promise<SearchHit[]> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const data = await fetchJsonWithTimeout(url, 3500);
  if (!isObject(data)) return [];

  const hits: SearchHit[] = [];

  const abstractText = typeof data.AbstractText === 'string' ? data.AbstractText.trim() : '';
  const abstractUrl = typeof data.AbstractURL === 'string' ? data.AbstractURL.trim() : '';
  if (abstractText) hits.push({ snippet: abstractText, url: abstractUrl || undefined });

  const related = Array.isArray(data.RelatedTopics) ? data.RelatedTopics : [];
  for (const item of related) {
    if (hits.length >= 4) break;
    if (!isObject(item)) continue;
    // Some items are nested groups with Topics[]
    const nested = Array.isArray(item.Topics) ? item.Topics : [];
    if (nested.length > 0) {
      for (const n of nested) {
        if (hits.length >= 4) break;
        if (!isObject(n)) continue;
        const text = typeof n.Text === 'string' ? n.Text.trim() : '';
        const firstUrl = typeof n.FirstURL === 'string' ? n.FirstURL.trim() : '';
        if (text) hits.push({ snippet: text, url: firstUrl || undefined });
      }
      continue;
    }
    const text = typeof item.Text === 'string' ? item.Text.trim() : '';
    const firstUrl = typeof item.FirstURL === 'string' ? item.FirstURL.trim() : '';
    if (text) hits.push({ snippet: text, url: firstUrl || undefined });
  }

  return hits.slice(0, 4);
}

async function searchWikipedia(query: string): Promise<SearchHit[]> {
  const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&utf8=1&srlimit=1`;
  const data = await fetchJsonWithTimeout(searchUrl, 3500);
  if (!isObject(data) || !isObject(data.query) || !Array.isArray(data.query.search) || data.query.search.length === 0) {
    return [];
  }

  const first = data.query.search[0];
  if (!isObject(first) || typeof first.title !== 'string' || !first.title.trim()) return [];

  const title = first.title.trim();
  const summaryUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;
  const summary = await fetchJsonWithTimeout(summaryUrl, 3500);
  if (!isObject(summary)) return [];

  const extract = typeof summary.extract === 'string' ? summary.extract.trim() : '';
  const pageUrl =
    isObject(summary.content_urls) &&
    isObject(summary.content_urls.desktop) &&
    typeof summary.content_urls.desktop.page === 'string'
      ? summary.content_urls.desktop.page
      : `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;

  if (!extract) return [];
  return [{ snippet: extract, url: pageUrl }];
}

export async function enrichUniversitiesWithLiveWeb<T extends { name: string; whyItFits?: string; sourceLinks?: string[] }>(
  universities: T[],
  query: string
): Promise<T[]> {
  if (!shouldRunLiveWeb(query) || universities.length === 0) return universities;

  const limit = Math.min(4, universities.length);
  const targets = universities.slice(0, limit);
  const rest = universities.slice(limit);

  const enrichedTop = await Promise.all(targets.map(async (u) => {
    let hits = await searchDuckDuckGo(`${u.name} ${query} official`);
    if (hits.length === 0) {
      hits = await searchWikipedia(`${u.name} university`);
    }
    if (hits.length === 0) return u;
    const best = hits[0];
    const liveSummary = String(best.snippet || '').trim();
    const baseWhy = String(u.whyItFits || 'Relevant to your search.').trim();
    const combinedWhy = `${baseWhy} Live update: ${liveSummary}`.trim();
    const links = hits
      .map((h) => h.url)
      .filter((x): x is string => typeof x === 'string' && x.length > 0)
      .slice(0, 3);
    return {
      ...u,
      whyItFits: combinedWhy,
      sourceLinks: links.length > 0 ? links : u.sourceLinks,
    };
  }));

  return [...enrichedTop, ...rest];
}
