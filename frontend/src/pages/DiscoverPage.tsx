import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuthHeaders, getToken } from '../utils/auth';
import { useRecalc, type CachedDiscoverRecommendation } from '../context/RecalcContext';
import { Layout } from '../components/layout/Layout';
import { Button } from '../components/ui/Button';
import { GradientBackground } from '../components/ui/GradientBackground';
import { API_BASE } from '../config/api';
const RECENT_SEARCHES_KEY = 'discover-recent-searches';
const RECENT_SEARCHES_MAX = 8;

type SearchResult = { id: string; name: string; country?: string; location?: string };

type DiscoverRecommendedItem = SearchResult & {
  costLevel?: 'Low' | 'Medium' | 'High';
  acceptanceLikelihood?: 'Low' | 'Medium' | 'High';
  riskLevel?: 'Low' | 'Medium' | 'High';
  tuition?: number | null;
  livingCost?: number | null;
  currency?: string;
  whyItFits?: string;
  keyRisks?: string[];
};

type SortOption = 'relevance' | 'name-asc' | 'name-desc' | 'country-asc' | 'country-desc';

function sortResults(list: SearchResult[], sort: SortOption): SearchResult[] {
  const copy = [...list];
  if (sort === 'relevance' || sort === 'name-asc') return copy.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === 'name-desc') return copy.sort((a, b) => b.name.localeCompare(a.name));
  if (sort === 'country-asc') return copy.sort((a, b) => (a.country || '').localeCompare(b.country || ''));
  if (sort === 'country-desc') return copy.sort((a, b) => (b.country || '').localeCompare(a.country || ''));
  return copy;
}

function getRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function pushRecentSearch(query: string): void {
  if (!query.trim()) return;
  const recent = getRecentSearches().filter((q) => q.trim().toLowerCase() !== query.trim().toLowerCase());
  recent.unshift(query.trim());
  const slice = recent.slice(0, RECENT_SEARCHES_MAX);
  localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(slice));
}

function clearRecentSearches(): void {
  localStorage.removeItem(RECENT_SEARCHES_KEY);
}

/** Fallback when profile is missing or empty; kept generic (no field-specific defaults). */
const DEFAULT_AI_SEARCH_SUGGESTIONS = [
  'Affordable graduate programs in my preferred countries',
  'Top universities with high acceptance rates for international students',
  'Universities under $30k per year in Europe',
  'Best research universities for international students',
];

const COUNTRY_CODE_TO_NAME: Record<string, string> = {
  US: 'United States',
  CA: 'Canada',
  UK: 'United Kingdom',
  DE: 'Germany',
  AU: 'Australia',
  NL: 'Netherlands',
  IE: 'Ireland',
  FR: 'France',
  SG: 'Singapore',
};

type ProfileForSuggestions = {
  targetField: string | null;
  intendedDegree: string | null;
  preferredCountries: string[];
  budgetMax: number | null;
};

function getAiSearchSuggestions(profile: ProfileForSuggestions | null): string[] {
  if (!profile?.targetField?.trim()) return DEFAULT_AI_SEARCH_SUGGESTIONS;
  const field = profile.targetField.trim();
  const degree = profile.intendedDegree?.trim() || 'graduate';
  const countryNames = (profile.preferredCountries || [])
    .map((c) => (c.length <= 3 ? COUNTRY_CODE_TO_NAME[c] || c : c))
    .filter(Boolean);
  const firstCountry = countryNames[0] || 'my preferred countries';
  const secondCountry = countryNames[1];
  const suggestions: string[] = [];
  suggestions.push(`Top ${field} programs in ${firstCountry}`);
  if (secondCountry) suggestions.push(`Affordable ${field} in ${secondCountry}`);
  else suggestions.push(`Affordable ${field} programs in ${firstCountry}`);
  suggestions.push(`Best ${degree} in ${field} for international students`);
  if (profile.budgetMax != null && profile.budgetMax > 0) {
    const cap = Math.round(profile.budgetMax / 1000) * 1000;
    suggestions.push(`Universities under $${(cap / 1000).toFixed(0)}k per year in ${firstCountry}`);
  } else {
    suggestions.push(`Universities under $30k per year in ${firstCountry}`);
  }
  return suggestions.slice(0, 4);
}

function getAiSearchPlaceholder(profile: ProfileForSuggestions | null): string {
  if (!profile?.targetField?.trim()) {
    return 'Search with AI — e.g. affordable programs in your preferred countries, universities under budget';
  }
  const field = profile.targetField.trim();
  const countryNames = (profile.preferredCountries || [])
    .map((c) => (c.length <= 3 ? COUNTRY_CODE_TO_NAME[c] || c : c))
    .filter(Boolean);
  const firstCountry = countryNames[0] || 'your preferred countries';
  const budgetPart =
    profile.budgetMax != null && profile.budgetMax > 0
      ? `under $${Math.round(profile.budgetMax / 1000)}k`
      : 'under budget';
  return `Search with AI — e.g. affordable ${field} in ${firstCountry}, universities ${budgetPart} per year`;
}

type ViewMode = 'recommended' | 'top' | 'ai-search';

const DiscoverPage = () => {
  const navigate = useNavigate();
  const {
    setDiscoverLoading,
    discoverRecommendationsCache,
    setDiscoverRecommendationsCache,
    discoverRecommendationsInvalidated,
    clearDiscoverRecommendationsInvalidated,
    setDiscoverRecommendedRecalcDone,
    recommendedFetchInProgress,
    setRecommendedFetchInProgress,
    invalidateDashboard,
    aiSearchState,
    setAiSearchState,
  } = useRecalc();
  const [viewMode, setViewMode] = useState<ViewMode>('recommended');
  /** Local display list; synced from cache on mount and after fetch. */
  const [recommended, setRecommended] = useState<DiscoverRecommendedItem[]>([]);
  const [recommendedLoading, setRecommendedLoading] = useState(false);
  const [recommendedError, setRecommendedError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  /** AI Search: query and results live in context so they persist after navigation. */
  const aiSearchQuery = aiSearchState.query;
  const setAiSearchQuery = useCallback((value: string) => setAiSearchState({ query: value }), [setAiSearchState]);
  const aiSearchResults = (aiSearchState.results || []) as DiscoverRecommendedItem[];
  const aiSearchLoading = aiSearchState.loading;
  const aiSearchError = aiSearchState.error;
  const aiSearchHasSearched = aiSearchState.hasSearched;
  const [shortlistedIds, setShortlistedIds] = useState<Set<string>>(new Set());
  const [addingId, setAddingId] = useState<string | null>(null);
  const [confirmAdd, setConfirmAdd] = useState<{ name: string; country?: string; id: string } | null>(null);
  const [expandedDescriptionIds, setExpandedDescriptionIds] = useState<Set<string>>(new Set());
  const autoExpandedInitializedIdsRef = useRef<Set<string>>(new Set());

  const [countryFilter, setCountryFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortOption>('relevance');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const prevCountryFilterRef = useRef(countryFilter);
  /** Browse Universities tab: curated list from profile preferred countries (when user hasn't searched). */
  const [topSuggested, setTopSuggested] = useState<SearchResult[]>([]);
  const [topSuggestedLoading, setTopSuggestedLoading] = useState(false);
  /** Minimal profile for AI search suggested queries (target field, countries, budget). */
  const [profileForSuggestions, setProfileForSuggestions] = useState<ProfileForSuggestions | null>(null);

  const fetchRecommended = useCallback(
    async (refresh = false) => {
      setRecommendedLoading(true);
      setRecommendedError(null);
      setDiscoverLoading(true);
      try {
        const url = `${API_BASE}/universities/recommended${refresh ? '?refresh=1' : ''}`;
        const res = await fetch(url, { headers: getAuthHeaders() });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Failed to load recommendations');
        const list = (data.universities || []) as DiscoverRecommendedItem[];
        setRecommended(list);
        setDiscoverRecommendationsCache(list as CachedDiscoverRecommendation[]);
        clearDiscoverRecommendationsInvalidated();
      } catch (e: unknown) {
        setRecommendedError(e instanceof Error ? e.message : 'Failed to load recommendations');
        setRecommended([]);
      } finally {
        setRecommendedLoading(false);
        setDiscoverLoading(false);
      }
    },
    [setDiscoverLoading, setDiscoverRecommendationsCache, clearDiscoverRecommendationsInvalidated]
  );

  // Only fetch when cache was invalidated (e.g. profile saved). Use cache if valid; otherwise show empty until user clicks Refresh.
  // One fetch at a time per app (context guard) so multiple mounts/tabs don't fire duplicate backend calls.
  useEffect(() => {
    if (!getToken()) return;
    const hasValidCache = discoverRecommendationsCache !== null && !discoverRecommendationsInvalidated;
    if (hasValidCache) {
      setRecommended((discoverRecommendationsCache || []) as DiscoverRecommendedItem[]);
      setRecommendedLoading(false);
      setRecommendedError(null);
      return;
    }
    if (discoverRecommendationsInvalidated) {
      if (recommendedFetchInProgress) return;
      setRecommendedFetchInProgress(true);
      setRecommendedLoading(true);
      setRecommendedError(null);
      fetchRecommended(true).finally(() => {
        setRecommendedFetchInProgress(false);
        setDiscoverRecommendedRecalcDone(true);
      });
      return;
    }
    // No cache and not invalidated: show empty, do not auto-fetch. User must click Refresh or change profile.
    setRecommended([]);
    setRecommendedLoading(false);
    setRecommendedError(null);
  }, [discoverRecommendationsInvalidated, discoverRecommendationsCache, recommendedFetchInProgress, setRecommendedFetchInProgress, setDiscoverRecommendedRecalcDone, fetchRecommended]);

  /** Load Browse list (from profile preferred countries) when on tab and not searched. Refetch when profile invalidated. Fallback to featured if suggested is empty. */
  useEffect(() => {
    if (!getToken() || viewMode !== 'top' || hasSearched) return;
    if (topSuggested.length > 0 && !discoverRecommendationsInvalidated) return; // already loaded and not invalidated
    let cancelled = false;
    if (discoverRecommendationsInvalidated) setTopSuggested([]); // clear stale list so loading shows
    setTopSuggestedLoading(true);
    fetch(`${API_BASE}/universities/suggested`, { headers: getAuthHeaders() })
      .then((res) => res.json())
      .then(async (data) => {
        if (cancelled) return;
        const list = (data.universities || []) as SearchResult[];
        if (list.length > 0) {
          setTopSuggested(list);
          setTopSuggestedLoading(false);
          return;
        }
        const featRes = await fetch(`${API_BASE}/universities/featured`, { headers: getAuthHeaders() });
        const featData = await featRes.json().catch(() => ({}));
        if (!cancelled) setTopSuggested((featData.universities || []) as SearchResult[]);
      })
      .catch(() => {
        if (!cancelled) setTopSuggested([]);
      })
      .finally(() => {
        if (!cancelled) setTopSuggestedLoading(false);
      });
    return () => { cancelled = true; };
  }, [viewMode, hasSearched, discoverRecommendationsInvalidated]);

  const loadShortlistedIds = useCallback(async () => {
    if (!getToken()) return;
    try {
      const res = await fetch(`${API_BASE}/shortlist/universities`, { headers: getAuthHeaders() });
      const data = await res.json();
      const list = (data.universities || []).map((u: { id: string }) => u.id);
      setShortlistedIds(new Set(list));
    } catch {
      setShortlistedIds(new Set());
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    loadShortlistedIds();
  }, [navigate, loadShortlistedIds]);

  useEffect(() => {
    if (!getToken()) return;
    (async () => {
      try {
        const profileRes = await fetch(`${API_BASE}/profile`, { headers: getAuthHeaders() });
        const profileJson = await profileRes.json();
        if (profileRes.ok && profileJson.profile) {
          const p = profileJson.profile;
          setProfileForSuggestions({
            targetField: p.targetField ?? null,
            intendedDegree: p.intendedDegree ?? null,
            preferredCountries: Array.isArray(p.preferredCountries) ? p.preferredCountries : [],
            budgetMax: typeof p.budgetMax === 'number' ? p.budgetMax : null,
          });
        } else {
          setProfileForSuggestions(null);
        }
      } catch {
        setProfileForSuggestions(null);
      }
    })();
  }, []);

  useEffect(() => {
    setRecentSearches(getRecentSearches());
  }, [hasSearched]);

  const runSearch = useCallback(async (q: string, pushRecent = true) => {
    setSearching(true);
    setHasSearched(true);
    if (pushRecent && q.trim()) pushRecentSearch(q);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (countryFilter.trim()) params.set('country', countryFilter.trim());
      const res = await fetch(`${API_BASE}/universities/search?${params.toString()}`, { headers: getAuthHeaders() });
      const data = await res.json();
      setResults(data.universities || []);
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  }, [countryFilter]);

  const runSearchWithCountry = useCallback(() => {
    runSearch(query, true);
  }, [query, runSearch]);

  useEffect(() => {
    if (!hasSearched) return;
    if (prevCountryFilterRef.current === countryFilter) return;
    prevCountryFilterRef.current = countryFilter;
    runSearch(query, false);
  }, [countryFilter, hasSearched, query, runSearch]);

  const runAiSearch = useCallback(async (q?: string, addToRecent = true) => {
    const searchText = (q ?? aiSearchQuery).trim();
    if (!searchText) return;
    setAiSearchState({ query: searchText, loading: true, error: null, hasSearched: true });
    if (addToRecent) {
      pushRecentSearch(searchText);
      setRecentSearches(getRecentSearches());
    }
    try {
      const res = await fetch(`${API_BASE}/universities/ai-search`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || 'AI search failed');
      setAiSearchState({ results: (data.universities || []) as CachedDiscoverRecommendation[], loading: false, error: null });
    } catch (e: unknown) {
      setAiSearchState({ results: [], loading: false, error: 'Failed to fetch. Please try again.' });
    }
  }, [aiSearchQuery, setAiSearchState]);

  const addToShortlist = async (uni: SearchResult, confirmed = false) => {
    setAddingId(uni.id);
    try {
      const displayName = uni.country ? `${uni.name}, ${uni.country}` : uni.name;
      const res = await fetch(`${API_BASE}/shortlist/add`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ university: displayName, confirmed }),
      });
      const data = await res.json();
      if (data.needsConfirmation && !confirmed) {
        setConfirmAdd({ name: data.displayName, country: data.country, id: uni.id });
        setAddingId(null);
        return;
      }
      if (data.added || data.alreadyShortlisted) {
        await loadShortlistedIds();
        setConfirmAdd(null);
        invalidateDashboard(); // so dashboard stage can move 2 → 3 when shortlist gains an item
        if (data.added) navigate('/shortlist');
      }
    } catch (e) {
      console.error(e);
    } finally {
      setAddingId(null);
    }
  };

  const handleConfirmAdd = () => {
    if (!confirmAdd) return;
    addToShortlist({ id: confirmAdd.id, name: confirmAdd.name, country: confirmAdd.country }, true);
    setConfirmAdd(null);
  };

  /** Country filter options: user's preferred countries from profile; if empty, use countries from recommended or top suggested list. */
  const preferredCountryOptions = useMemo(() => {
    const pref = profileForSuggestions?.preferredCountries ?? [];
    const fromProfile = pref.map((c) => (c.length <= 3 ? COUNTRY_CODE_TO_NAME[c] || c : c)).filter(Boolean);
    if (fromProfile.length > 0) return fromProfile;
    // Fallback: unique countries from recommended and top suggested lists so the dropdown is never empty when there's data
    const fromRecommended = [...new Set([...recommended.map((r) => r.country), ...topSuggested.map((r) => r.country)].filter((c): c is string => !!c))].sort();
    return fromRecommended;
  }, [profileForSuggestions?.preferredCountries, recommended, topSuggested]);

  /** Top Universities: when user has searched = search results; when not = curated list from /universities/suggested (profile preferred countries). */
  const topUniversitiesList = useMemo(() => {
    if (hasSearched) return results;
    return topSuggested;
  }, [hasSearched, results, topSuggested]);
  /** Filter by country (user's preferred only), then sort. Used for Browse tab. */
  const displayResults = useMemo(() => {
    const filtered = !countryFilter ? topUniversitiesList : topUniversitiesList.filter((r) => (r.country || '') === countryFilter);
    return sortResults(filtered, sortBy);
  }, [topUniversitiesList, countryFilter, sortBy]);

  /** Filter and sort recommended list for Recommended tab (same logic as Top). */
  const recommendedFilteredAndSorted = useMemo(() => {
    const filtered = !countryFilter ? recommended : recommended.filter((r) => (r.country || '') === countryFilter);
    return sortResults(filtered, sortBy);
  }, [recommended, countryFilter, sortBy]);

  // Keep descriptions expanded by default for newly seen cards.
  useEffect(() => {
    const ids = [...recommended.map((u) => u.id), ...aiSearchResults.map((u) => u.id)];
    if (ids.length === 0) return;
    setExpandedDescriptionIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const id of ids) {
        if (!autoExpandedInitializedIdsRef.current.has(id)) {
          autoExpandedInitializedIdsRef.current.add(id);
          next.add(id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [recommended, aiSearchResults]);

  const renderRecommendedCard = (uni: DiscoverRecommendedItem) => {
    const inShortlist = shortlistedIds.has(uni.id);
    const costLabel = uni.costLevel ?? '—';
    const acceptLabel = uni.acceptanceLikelihood ?? '—';
    const riskLabel = uni.riskLevel ?? '—';
    const hasCosts = (uni.tuition != null && uni.tuition > 0) || (uni.livingCost != null && uni.livingCost > 0);
    const costStr = hasCosts && (uni.tuition != null || uni.livingCost != null)
      ? [uni.tuition != null ? `Tuition: ${uni.currency ?? ''} ${uni.tuition.toLocaleString()}` : null, uni.livingCost != null ? `Living: ${uni.currency ?? ''} ${uni.livingCost.toLocaleString()}` : null].filter(Boolean).join(', ')
      : null;
    return (
      <li
        key={uni.id}
        className="rounded-xl border border-gray-200 bg-white p-6 flex flex-col gap-4 shadow-md hover:shadow-xl transition-all duration-200"
      >
        <div className="min-w-0 flex-1">
          <h3 className="text-xl font-bold text-gray-900 mb-2">{uni.name}</h3>
          {uni.country && (
            <span className="inline-flex items-center rounded-full bg-blue-100 text-blue-700 px-3 py-1 text-sm font-medium">
              {uni.country}
            </span>
          )}
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-gray-100 text-gray-700 px-2 py-1">Cost: {costLabel}</span>
            <span className="rounded-md bg-gray-100 text-gray-700 px-2 py-1">Acceptance: {acceptLabel}</span>
            <span className="rounded-md bg-gray-100 text-gray-700 px-2 py-1">Risk: {riskLabel}</span>
          </div>
          {costStr && <p className="mt-2 text-sm text-gray-600">{costStr}</p>}
          {uni.whyItFits && (
            <div className="mt-2">
              <p className={`text-sm text-gray-600 ${expandedDescriptionIds.has(uni.id) ? '' : 'line-clamp-2'}`}>
                {uni.whyItFits}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExpandedDescriptionIds((prev) => {
                    const next = new Set(prev);
                    if (next.has(uni.id)) next.delete(uni.id);
                    else next.add(uni.id);
                    return next;
                  })}
                  className={`inline-flex items-center rounded-md border px-2.5 py-1 text-sm font-semibold transition ${
                    expandedDescriptionIds.has(uni.id)
                      ? 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'
                      : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                  }`}
                >
                  {expandedDescriptionIds.has(uni.id) ? 'Show less' : 'Read full'}
                </button>
              </div>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-200">
          {inShortlist ? (
            <>
              <span className="text-sm text-gray-600">In your shortlist</span>
              <Button variant="secondary" onClick={() => navigate('/shortlist')} className="rounded-lg px-3 py-2 text-sm">
                View shortlist
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              onClick={() => addToShortlist(uni)}
              disabled={addingId !== null}
              className="w-full sm:w-auto rounded-lg px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700"
            >
              {addingId === uni.id ? 'Adding...' : 'Add to Shortlist'}
            </Button>
          )}
        </div>
      </li>
    );
  };

  const renderUniversityCard = (uni: SearchResult) => {
    const inShortlist = shortlistedIds.has(uni.id);
    const location = uni.location || uni.country;
    return (
      <li
        key={uni.id}
        className="rounded-xl border border-gray-200 bg-white p-6 flex flex-col gap-4 shadow-md hover:shadow-xl transition-all duration-200"
      >
        <div className="min-w-0 flex-1">
          <h3 className="text-xl font-bold text-gray-900 mb-2">{uni.name}</h3>
          {(location || uni.country) && (
            <span className="inline-flex items-center rounded-full bg-blue-100 text-blue-700 px-3 py-1 text-sm font-medium">
              {location || uni.country}
            </span>
          )}
          <div className="mt-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-md bg-gray-100 text-gray-700 px-2 py-1">Cost: —</span>
            <span className="rounded-md bg-gray-100 text-gray-700 px-2 py-1">Acceptance: —</span>
            <span className="rounded-md bg-gray-100 text-gray-700 px-2 py-1">Risk: —</span>
          </div>
          <div className="mt-2">
            <button
              type="button"
              onClick={() => {
                setViewMode('ai-search');
                setAiSearchQuery(uni.name);
                runAiSearch(uni.name, false);
              }}
              className="text-sm font-medium text-blue-600 hover:text-blue-800 hover:underline"
            >
              Search with AI for more details and profile fit
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-200">
          {inShortlist ? (
            <>
              <span className="text-sm text-gray-600">In your shortlist</span>
              <Button variant="secondary" onClick={() => navigate('/shortlist')} className="rounded-lg px-3 py-2 text-sm">
                View shortlist
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              onClick={() => addToShortlist(uni)}
              disabled={addingId !== null}
              className="w-full sm:w-auto rounded-lg px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700"
            >
              {addingId === uni.id ? 'Adding...' : 'Add to Shortlist'}
            </Button>
          )}
        </div>
      </li>
    );
  };

  const hasActiveFilters = !!countryFilter;
  const hasNonDefaultSort = sortBy !== 'relevance';
  const showClearButton = hasActiveFilters || hasNonDefaultSort;

  const clearSortAndFilters = () => {
    setCountryFilter('');
    setSortBy('relevance');
  };

  return (
    <Layout>
      <div className="relative min-h-[60vh]">
        <GradientBackground pauseOnScroll />
        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
          {/* Hero */}
          <header className="mb-8">
            <h1 className="text-3xl sm:text-4xl font-bold text-gray-900 mb-2">Discover University</h1>
            <p className="text-base text-gray-600 mb-4 max-w-2xl">
              {viewMode === 'recommended'
                ? 'Personalized recommendations based on your profile, budget, and country preferences.'
                : viewMode === 'ai-search'
                  ? 'Natural language search only—describe what you want (e.g. affordable engineering in Canada).'
                  : 'Explore 300+ universities worldwide. Filter by country or use AI Search for natural language.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 mb-4">
              <button
                type="button"
                onClick={() => setViewMode('recommended')}
                className={`rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
                  viewMode === 'recommended'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
                }`}
              >
                Recommended
              </button>
              <button
                type="button"
                onClick={() => setViewMode('top')}
                className={`rounded-xl px-4 py-2.5 text-sm font-medium transition-colors ${
                  viewMode === 'top'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
                }`}
              >
                Browse Universities
              </button>
              <button
                type="button"
                onClick={() => setViewMode('ai-search')}
                className={`rounded-xl px-4 py-2.5 text-sm font-medium transition-colors inline-flex items-center gap-1.5 ${
                  viewMode === 'ai-search'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'
                }`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" /></svg>
                AI Search
              </button>
              {viewMode === 'recommended' && (
                <button
                  type="button"
                  onClick={() => fetchRecommended(true)}
                  disabled={recommendedLoading}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60 inline-flex items-center gap-2"
                  title="Regenerate recommendations (e.g. if AI failed)"
                >
                  {recommendedLoading ? (
                    <span className="h-4 w-4 rounded-full border-2 border-gray-300 border-t-blue-600 animate-spin" />
                  ) : (
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                  )}
                  Refresh
                </button>
              )}
            </div>
            {viewMode === 'top' && (
            <div className="flex flex-col sm:flex-row gap-3 mb-4">
              <div className="flex-1 relative rounded-xl border border-gray-200 bg-white shadow-sm focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-blue-500">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && runSearchWithCountry()}
                  placeholder="Search by name or alias (e.g. MIT, Stanford, UBC)"
                  className="w-full rounded-xl px-4 py-3 pr-12 text-gray-900 placeholder-gray-500 bg-transparent border-0 focus:ring-0 outline-none text-base"
                />
                <button
                  type="button"
                  onClick={() => runSearchWithCountry()}
                  disabled={searching}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-gray-500 hover:text-blue-600 hover:bg-blue-50 transition"
                  aria-label="Search"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                </button>
              </div>
              <Button
                variant="primary"
                onClick={() => setViewMode('ai-search')}
                className="shrink-0 rounded-xl px-5 py-3 bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-lg shadow-blue-500/30"
              >
                <span className="inline-flex items-center gap-2">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" /></svg>
                  AI Search
                </span>
              </Button>
            </div>
            )}
            {viewMode === 'ai-search' && (
            <div className="mb-6">
              <div className="flex flex-col sm:flex-row gap-3 mb-4">
                <div className="flex-1 relative rounded-xl border border-gray-200 bg-white shadow-sm focus-within:ring-2 focus-within:ring-blue-500 focus-within:border-blue-500">
                  <input
                    type="text"
                    value={aiSearchQuery}
                    onChange={(e) => setAiSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && runAiSearch()}
                    placeholder={getAiSearchPlaceholder(profileForSuggestions)}
                    className="w-full rounded-xl px-4 py-3 pr-12 text-gray-900 placeholder-gray-500 bg-transparent border-0 focus:ring-0 outline-none text-base"
                  />
                  <button
                    type="button"
                    onClick={() => runAiSearch()}
                    disabled={aiSearchLoading || !aiSearchQuery.trim()}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-gray-500 hover:text-blue-600 hover:bg-blue-50 transition disabled:opacity-50"
                    aria-label="AI Search"
                  >
                    {aiSearchLoading ? (
                      <span className="h-5 w-5 rounded-full border-2 border-gray-300 border-t-blue-600 animate-spin block" />
                    ) : (
                      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 3v4M3 5h4M6 17v4m-2-2h4m5-16l2.286 6.857L21 12l-5.714 2.143L13 21l-2.286-6.857L5 12l5.714-2.143L13 3z" /></svg>
                    )}
                  </button>
                </div>
              </div>
              <p className="text-xs text-gray-500 mb-2">Suggested queries:</p>
              <div className="flex flex-wrap gap-2">
                {getAiSearchSuggestions(profileForSuggestions).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => { setAiSearchQuery(s); runAiSearch(s, false); }}
                    disabled={aiSearchLoading}
                    className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 hover:border-blue-300 hover:bg-blue-50 transition disabled:opacity-50"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            )}
          </header>

          {/* Filter & Sort bar – for Recommended and Browse Universities */}
          {(viewMode === 'recommended' || viewMode === 'top') && (
          <div className="flex flex-wrap items-center gap-3 mb-6">
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <span>Country</span>
              <select
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-gray-900 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none shadow-sm"
              >
                <option value="">All countries</option>
                {preferredCountryOptions.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-gray-600">
              <span>Sort by</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-gray-900 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 outline-none shadow-sm"
              >
                <option value="relevance">Relevance</option>
                <option value="name-asc">Name A–Z</option>
                <option value="name-desc">Name Z–A</option>
                <option value="country-asc">Country A–Z</option>
                <option value="country-desc">Country Z–A</option>
              </select>
            </label>
            {showClearButton && (
              <button
                type="button"
                onClick={clearSortAndFilters}
                className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900 font-medium rounded-lg px-2.5 py-1.5 hover:bg-gray-100 transition"
                title="Reset to Relevance and clear country filter"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}>
                  <path d="M6 18L18 6M6 6l12 12" />
                </svg>
                Clear sort & filters
              </button>
            )}
          </div>
          )}

          {viewMode === 'top' && recentSearches.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 mb-6">
              <span className="text-sm text-gray-600">Your recent searches:</span>
              {recentSearches.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => { setQuery(q); runSearch(q, false); }}
                  className="rounded-full border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 hover:border-blue-300 hover:bg-blue-50 transition"
                >
                  {q}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  clearRecentSearches();
                  setRecentSearches([]);
                }}
                className="text-xs text-gray-500 hover:text-gray-700 underline"
              >
                Clear
              </button>
            </div>
          )}

        {confirmAdd && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setConfirmAdd(null)}>
            <div className="w-full max-w-sm rounded-2xl border border-gray-200 bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
              <p className="text-gray-900 mb-4">
                Add <strong>{confirmAdd.name}</strong>
                {confirmAdd.country && ` (${confirmAdd.country})`} to your shortlist?
              </p>
              <div className="flex gap-3">
                <Button variant="secondary" onClick={() => setConfirmAdd(null)} className="flex-1 rounded-xl border border-gray-200">Cancel</Button>
                <Button variant="primary" onClick={handleConfirmAdd} className="flex-1 rounded-xl bg-blue-600 hover:bg-blue-700">Add to Shortlist</Button>
              </div>
            </div>
          </div>
        )}

        {/* Recommended view */}
        {viewMode === 'recommended' && (
          <>
            {discoverRecommendationsInvalidated && (recommendedLoading || recommendedFetchInProgress) && (
              <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center mb-10 shadow-md flex flex-col items-center justify-center">
                <div className="w-10 h-10 border-2 border-gray-200 border-t-blue-600 rounded-full animate-spin" />
                <p className="mt-3 text-sm font-medium text-gray-900">AI is loading recommendations with your new profile data.</p>
                <p className="mt-1 text-xs text-gray-500">This may take a minute. Check back shortly.</p>
              </div>
            )}
            {!discoverRecommendationsInvalidated && recommendedLoading && (
              <div className="flex flex-col items-center justify-center py-16">
                <div className="w-10 h-10 border-2 border-gray-200 border-t-blue-600 rounded-full animate-spin" />
                <p className="mt-3 text-sm text-gray-600">Generating recommendations...</p>
                <p className="mt-1 text-xs text-gray-500">Based on your profile, budget, and country preferences</p>
              </div>
            )}
            {!recommendedLoading && !recommendedFetchInProgress && recommendedError && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center mb-10">
                <p className="text-amber-800 font-medium mb-2">Could not load recommendations</p>
                <p className="text-sm text-amber-700 mb-4">{recommendedError}</p>
                <Button variant="primary" onClick={() => fetchRecommended(true)} className="rounded-xl bg-blue-600 hover:bg-blue-700">
                  Try again (Refresh)
                </Button>
              </div>
            )}
            {!recommendedLoading && !recommendedFetchInProgress && !recommendedError && recommended.length > 0 && recommendedFilteredAndSorted.length > 0 && (
              <div className="space-y-4 mb-10">
                <h2 className="text-lg font-bold text-gray-900">Recommended for you</h2>
                <p className="text-sm text-gray-600">
                  Showing {recommendedFilteredAndSorted.length} {recommendedFilteredAndSorted.length === 1 ? 'university' : 'universities'}
                  {(countryFilter || sortBy !== 'relevance') && ' (filtered/sorted)'}
                </p>
                <ul className="flex flex-col gap-6">
                  {recommendedFilteredAndSorted.map(renderRecommendedCard)}
                </ul>
              </div>
            )}
            {!recommendedLoading && !recommendedFetchInProgress && !recommendedError && recommended.length > 0 && recommendedFilteredAndSorted.length === 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center mb-10 shadow-md">
                <p className="text-gray-900 font-medium mb-2">No universities match the selected filter</p>
                <p className="text-sm text-gray-600 mb-4">Try a different country or clear filters to see all recommendations.</p>
                <Button variant="secondary" onClick={clearSortAndFilters} className="rounded-xl border border-gray-200">
                  Clear filters
                </Button>
              </div>
            )}
            {!recommendedLoading && !recommendedFetchInProgress && !recommendedError && recommended.length === 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center mb-10 shadow-md">
                <p className="text-gray-900 font-medium mb-2">No recommendations yet</p>
                <p className="text-sm text-gray-600 mb-4">Click Refresh to generate recommendations from your profile.</p>
                <Button variant="primary" onClick={() => fetchRecommended(true)} className="rounded-xl bg-blue-600 hover:bg-blue-700">
                  Refresh
                </Button>
              </div>
            )}
          </>
        )}

        {/* AI Search view – results load here, no DB search */}
        {viewMode === 'ai-search' && (
          <>
            {aiSearchLoading && (
              <div className="flex flex-col items-center justify-center py-16">
                <div className="w-10 h-10 border-2 border-gray-200 border-t-blue-600 rounded-full animate-spin" />
                <p className="mt-3 text-sm text-gray-600">Searching with AI...</p>
              </div>
            )}
            {!aiSearchLoading && aiSearchError && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center mb-10">
                <p className="text-amber-800 font-medium mb-2">AI search failed</p>
                <p className="text-sm text-amber-700 mb-4">Failed to fetch. Please try again.</p>
                <Button variant="primary" onClick={() => runAiSearch()} className="rounded-xl bg-blue-600 hover:bg-blue-700">
                  Retry
                </Button>
              </div>
            )}
            {!aiSearchLoading && !aiSearchError && aiSearchHasSearched && aiSearchResults.length > 0 && (
              <div className="space-y-4 mb-10">
                <h2 className="text-lg font-bold text-gray-900">AI Search results</h2>
                <p className="text-sm text-gray-600">
                  Showing {aiSearchResults.length} {aiSearchResults.length === 1 ? 'university' : 'universities'}
                </p>
                <ul className="flex flex-col gap-6">
                  {aiSearchResults.map(renderRecommendedCard)}
                </ul>
              </div>
            )}
            {!aiSearchLoading && !aiSearchError && aiSearchHasSearched && aiSearchResults.length === 0 && (
              <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center mb-10 shadow-md">
                <p className="text-gray-900 font-medium mb-2">No universities found</p>
                <p className="text-sm text-gray-600 mb-4">Try a different phrase or pick a suggested query above.</p>
              </div>
            )}
            {!aiSearchLoading && !aiSearchError && !aiSearchHasSearched && (
              <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center mb-10 shadow-md">
                <p className="text-gray-900 font-medium mb-2">Describe what you’re looking for</p>
                <p className="text-sm text-gray-600">Use the search bar above or click a suggested query. Results are AI-only (not from the database).</p>
              </div>
            )}
          </>
        )}

        {/* Top Universities view – when not searched, shows curated list from profile preferred countries (/suggested) */}
        {viewMode === 'top' && !hasSearched && topSuggestedLoading && (
          <div className="flex flex-col items-center justify-center py-16">
            <div className="w-10 h-10 border-2 border-gray-200 border-t-blue-600 rounded-full animate-spin" />
            <p className="mt-3 text-sm text-gray-600">Loading top universities...</p>
          </div>
        )}

        {viewMode === 'top' && searching && (
          <div className="flex flex-col items-center justify-center py-16">
            <div className="w-10 h-10 border-2 border-gray-200 border-t-blue-600 rounded-full animate-spin" />
            <p className="mt-3 text-sm text-gray-600">Searching...</p>
          </div>
        )}

        {viewMode === 'top' && !searching && topUniversitiesList.length > 0 && displayResults.length === 0 && (
          <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center mb-10 shadow-md">
            <p className="text-gray-900 font-medium mb-2">No universities match the selected filter</p>
            <p className="text-sm text-gray-600 mb-4">Try a different country or clear filters to see all.</p>
            <Button variant="secondary" onClick={clearSortAndFilters} className="rounded-xl border border-gray-200">
              Clear filters
            </Button>
          </div>
        )}

        {viewMode === 'top' && !searching && displayResults.length > 0 && (!topSuggestedLoading || hasSearched) && (
          <div className="space-y-4 mb-10">
            <h2 className="text-lg font-bold text-gray-900">
              {hasSearched ? 'Search results' : 'Universities in your preferred countries'}
            </h2>
            <p className="text-sm text-gray-600">
              Showing {displayResults.length} {displayResults.length === 1 ? 'university' : 'universities'}
            </p>
            <ul className="grid gap-6 sm:grid-cols-2">
              {displayResults.map((uni) =>
                'costLevel' in uni && uni.costLevel != null
                  ? renderRecommendedCard(uni as DiscoverRecommendedItem)
                  : renderUniversityCard(uni)
              )}
            </ul>
          </div>
        )}

        {viewMode === 'top' && !searching && hasSearched && results.length === 0 && (
          <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center mb-10 shadow-md">
            <p className="text-gray-900 font-medium mb-1">No universities match your search</p>
            <p className="text-sm text-gray-600 mb-4">
              The search bar matches university names (e.g. MIT, UBC). For phrases like &quot;affordable engineering in Canada&quot;, click <strong>Try AI Search</strong>—your query will be pre-filled.
            </p>
            <Button
              variant="primary"
              onClick={() => {
                if (query.trim()) setAiSearchQuery(query.trim());
                setViewMode('ai-search');
              }}
              className="rounded-xl bg-blue-600 hover:bg-blue-700"
            >
              Try AI Search
            </Button>
          </div>
        )}

        {viewMode === 'top' && !searching && !hasSearched && !topSuggestedLoading && topSuggested.length === 0 && (
          <div className="rounded-2xl border border-gray-200 bg-white p-10 text-center mb-10 shadow-md">
            <p className="text-gray-900 font-medium mb-2">No universities found</p>
            <p className="text-sm text-gray-600 mb-4">Use the search bar above to find universities, or add preferred countries in your profile for a curated list.</p>
          </div>
        )}

        <div className="mt-10 pt-8 border-t border-gray-200">
          <p className="text-sm font-semibold text-gray-900 mb-2">Your University Shortlist</p>
          <p className="text-sm text-gray-600 mb-4">
            Universities you add appear on your shortlist with fit scores and costs. Lock a university there to get application guidance in Strategy.
          </p>
          <Button variant="secondary" onClick={() => navigate('/shortlist')} className="rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50">
            Open Shortlist
          </Button>
        </div>
        </div>
      </div>
    </Layout>
  );
};

export default DiscoverPage;
