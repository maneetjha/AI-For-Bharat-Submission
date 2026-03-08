/**
 * University normalization using a local reference file (data/universities.json) and Fuse.js.
 * Ensures a single canonical name per institution so "MIT" → "Massachusetts Institute of Technology"
 * and the database can use UNIQUE on university name/slug to block duplicates.
 */

import Fuse from 'fuse.js';
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** Resolve path to data/universities.json so it works from backend/ (cwd) or from src/utils / dist/utils. */
function getUniversitiesFilePath(): string {
  const fromCwd = join(process.cwd(), 'data', 'universities.json');
  if (existsSync(fromCwd)) return fromCwd;
  return join(__dirname, '..', '..', 'data', 'universities.json');
}

type UniversityEntry = { name: string; aliases: string[]; country?: string; location?: string };

let universities: UniversityEntry[] = [];
let fuse: Fuse<UniversityEntry> | null = null;

function loadUniversities(): UniversityEntry[] {
  if (universities.length > 0) return universities;
  const path = getUniversitiesFilePath();
  try {
    const raw = readFileSync(path, 'utf-8');
    const data = JSON.parse(raw);
    universities = Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn('[universityNormalizer] Could not load universities:', path, (err as Error)?.message);
    universities = [];
  }
  return universities;
}

/** Clear in-memory cache so next load reads from file (e.g. after adding a new university). */
export function clearUniversitiesCache(): void {
  universities = [];
  fuse = null;
}

/** Check if a university (by canonical name) already exists in universities.json (by slug match). */
export function isUniversityInFile(canonicalName: string): boolean {
  const list = loadUniversities();
  const slug = toSlugPublic(canonicalName);
  return list.some((u) => toSlugPublic(u.name) === slug);
}

/**
 * If the query exactly matches one university by name or alias (case-insensitive), return that entry.
 * Used by AI Search to return only that university when the user types a specific name.
 */
export function findExactUniversity(query: string): UniversityEntry | null {
  const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
  if (!q) return null;
  const list = loadUniversities();
  const matches = list.filter(
    (u) =>
      u.name.toLowerCase() === q || (u.aliases || []).some((a) => a.toLowerCase().trim() === q)
  );
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    const byName = matches.find((u) => u.name.toLowerCase() === q);
    return byName ?? matches[0];
  }
  return null;
}

/**
 * Append a university to data/universities.json if not already present.
 * Call this when user shortlists a university that is not in our file.
 */
export function addUniversityToFile(name: string, country?: string): void {
  const trimmedName = typeof name === 'string' ? name.trim() : '';
  if (!trimmedName) return;
  if (isUniversityInFile(trimmedName)) return;
  const path = getUniversitiesFilePath();
  try {
    const raw = readFileSync(path, 'utf-8');
    const data: UniversityEntry[] = Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
    const loc = country?.trim() || undefined;
    data.push({ name: trimmedName, aliases: [], country: loc, location: loc });
    writeFileSync(path, JSON.stringify(data, null, 2), 'utf-8');
    clearUniversitiesCache();
  } catch (err) {
    console.error('[universityNormalizer] Failed to add university to file:', (err as Error)?.message);
  }
}

function getFuse(): Fuse<UniversityEntry> | null {
  if (fuse) return fuse;
  const list = loadUniversities();
  if (list.length === 0) return null;
  fuse = new Fuse(list, {
    keys: ['name', 'aliases'],
    threshold: 0.2,
    includeScore: true,
  });
  return fuse;
}

/**
 * Normalize a university name using local JSON + Fuse.js.
 * If a match has score <= 0.2 (i.e. match quality > 0.8), return the canonical name from JSON.
 * If no match or score too low, return the original name.
 */
export function normalizeUniversity(name: string): string {
  const r = resolveUniversity(name);
  return r.canonicalName;
}

/**
 * Resolve a short form or name to canonical name and optional country (for confirmation message).
 * Uses data/universities.json so we can ask "Are you talking about X (located in Y)?"
 */
export function resolveUniversity(rawName: string): { canonicalName: string; country?: string; changed: boolean } {
  const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
  if (!trimmed) return { canonicalName: trimmed, changed: false };

  const search = getFuse();
  if (!search) return { canonicalName: trimmed, changed: false };

  const results = search.search(trimmed);
  if (results.length === 0) return { canonicalName: trimmed, changed: false };

  const best = results[0];
  const score = best.score ?? 1;
  if (score <= 0.2) {
    const item = best.item;
    const canonical = item.name;
    const changed = canonical && canonical.toLowerCase() !== trimmed.toLowerCase();
    if (changed) {
      console.info('[universityNormalizer] Normalized:', trimmed, '->', canonical);
    }
    return {
      canonicalName: canonical || trimmed,
      country: item.country,
      changed: !!changed,
    };
  }
  return { canonicalName: trimmed, changed: false };
}

export interface CanonicalResult {
  canonicalName: string;
  changed: boolean;
  country?: string;
}

/**
 * Async wrapper for callers that expect getCanonicalUniversityName(rawName, country?).
 * Uses local Fuse search only; country is not used for lookup (kept for API compatibility).
 */
export function getCanonicalUniversityName(
  rawName: string,
  _country?: string
): Promise<CanonicalResult> {
  const trimmed = typeof rawName === 'string' ? rawName.trim() : '';
  if (!trimmed) {
    return Promise.resolve({ canonicalName: trimmed, changed: false });
  }
  const { canonicalName, country, changed } = resolveUniversity(trimmed);
  return Promise.resolve({
    canonicalName: canonicalName || trimmed,
    changed,
    country,
  });
}

/** Slug for university ID (same logic as shortlist) */
function toSlug(name: string): string {
  return toSlugPublic(name);
}

export function toSlugPublic(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64) || 'university';
}

function toResult(u: UniversityEntry): { id: string; name: string; country?: string; location?: string } {
  const loc = (u.location && u.location.trim()) || u.country;
  return { id: toSlug(u.name), name: u.name, country: u.country, location: loc };
}

/** Search universities from data/universities.json. Only returns universities where the query appears in name or any alias (substring, case-insensitive). */
export function searchUniversities(
  query: string,
  limit = 40,
  countryFilter?: string
): { id: string; name: string; country?: string; location?: string }[] {
  const list = loadUniversities();
  if (list.length === 0) return [];
  let base = list;
  if (countryFilter && countryFilter.trim()) {
    const lower = countryFilter.trim().toLowerCase();
    base = list.filter((u) => u.country && u.country.toLowerCase() === lower);
  }
  const trimmed = typeof query === 'string' ? query.trim() : '';
  if (!trimmed) {
    return base.slice(0, limit).map(toResult);
  }
  const q = trimmed.toLowerCase();
  const matched = base.filter((u) => {
    if (u.name.toLowerCase().includes(q)) return true;
    return (u.aliases || []).some((a) => a.toLowerCase().includes(q));
  });
  return matched.slice(0, limit).map(toResult);
}

export type UniversityResult = { id: string; name: string; country?: string; location?: string };

/** Return a curated "featured" slice (first N by list order). */
export function getFeaturedUniversities(limit = 12): UniversityResult[] {
  const list = loadUniversities();
  return list.slice(0, limit).map((u) => ({ id: toSlug(u.name), name: u.name, country: u.country }));
}

/** Featured universities from diverse regions (one top per region, not all US). */
const FEATURED_REGIONS = [
  'United States',
  'United Kingdom',
  'Canada',
  'Australia',
  'Germany',
  'Switzerland',
  'Singapore',
  'China',
  'Japan',
  'France',
  'Netherlands',
  'Hong Kong',
];

export function getFeaturedUniversitiesDiverse(limit = 6): UniversityResult[] {
  const list = loadUniversities();
  const featured: UniversityResult[] = [];
  const seen = new Set<string>();
  for (const country of FEATURED_REGIONS) {
    const first = list.find((u) => u.country === country);
    if (first && !seen.has(first.name)) {
      seen.add(first.name);
      featured.push({ id: toSlug(first.name), name: first.name, country: first.country });
      if (featured.length >= limit) break;
    }
  }
  return featured;
}

/** Return unique country names from the dataset (sorted). */
export function getUniqueCountries(): string[] {
  const list = loadUniversities();
  const set = new Set<string>();
  list.forEach((u) => {
    if (u.country && u.country.trim()) set.add(u.country.trim());
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

/** Normalize country for matching (lowercase, trim). */
function normalizeCountry(c: string): string {
  return (c || '').toLowerCase().trim();
}

/** Return universities that match any of the given preferred countries (e.g. from profile). */
export function getUniversitiesByCountries(preferredCountries: string[], limit = 24): UniversityResult[] {
  const list = loadUniversities();
  if (!preferredCountries || preferredCountries.length === 0) {
    return list.slice(0, limit).map((u) => ({ id: toSlug(u.name), name: u.name, country: u.country }));
  }
  const preferredSet = new Set(preferredCountries.map(normalizeCountry));
  const matched = list.filter((u) => u.country && preferredSet.has(normalizeCountry(u.country)));
  return matched.slice(0, limit).map((u) => ({ id: toSlug(u.name), name: u.name, country: u.country }));
}
