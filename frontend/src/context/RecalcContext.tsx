import { createContext, useContext, useState, useCallback, type ReactNode, type SetStateAction } from 'react';

/** Cached recommended universities for Discover page (avoids refetch on every visit). */
export type CachedDiscoverRecommendation = Record<string, unknown>;

/** Cached dashboard API response (avoids refetch on every visit until profile/stage changes). */
export type DashboardDataCache = Record<string, unknown> | null;

/** AI Search state on Discover – persisted so results show after navigation. */
export type AiSearchState = {
  query: string;
  results: CachedDiscoverRecommendation[];
  loading: boolean;
  error: string | null;
  hasSearched: boolean;
};

const initialAiSearchState: AiSearchState = {
  query: '',
  results: [],
  loading: false,
  error: null,
  hasSearched: false,
};

const DISCOVER_CACHE_KEY = 'discover-recommendations-cache';
const DISCOVER_INVALIDATED_KEY = 'discover-recommendations-invalidated';

function readDiscoverCacheFromStorage(): CachedDiscoverRecommendation[] | null {
  try {
    const s = localStorage.getItem(DISCOVER_CACHE_KEY);
    if (s) {
      const parsed = JSON.parse(s);
      return Array.isArray(parsed) ? parsed : null;
    }
  } catch {
    // ignore
  }
  return null;
}

function readDiscoverInvalidatedFromStorage(): boolean {
  try {
    return localStorage.getItem(DISCOVER_INVALIDATED_KEY) === '1';
  } catch {
    return false;
  }
}

type RecalcContextValue = {
  dashboardRecalculating: boolean;
  setDashboardRecalculating: (v: boolean) => void;
  discoverLoading: boolean;
  setDiscoverLoading: (v: boolean) => void;
  /** Client cache for Discover recommended universities. Only updated on Refresh or after profile change. */
  discoverRecommendationsCache: CachedDiscoverRecommendation[] | null;
  setDiscoverRecommendationsCache: (v: CachedDiscoverRecommendation[] | null) => void;
  /** When true, Discover page will refetch recommendations (set after profile save). */
  discoverRecommendationsInvalidated: boolean;
  invalidateDiscoverRecommendations: () => void;
  clearDiscoverRecommendationsInvalidated: () => void;
  /** True when discover recommended fetch has completed after an invalidation (so top banner can hide). */
  discoverRecommendedRecalcDone: boolean;
  setDiscoverRecommendedRecalcDone: (v: boolean) => void;
  /** True while a recommended fetch is in progress (one at a time across mounts). */
  recommendedFetchInProgress: boolean;
  setRecommendedFetchInProgress: (v: boolean) => void;
  /** Client cache for Dashboard (show immediately on revisit until profile/stage changes). */
  dashboardDataCache: DashboardDataCache;
  setDashboardDataCache: (v: SetStateAction<DashboardDataCache>) => void;
  /** When true, Dashboard page will refetch (set after profile save). */
  dashboardInvalidated: boolean;
  invalidateDashboard: () => void;
  clearDashboardInvalidated: () => void;
  /** True while a profile-strength AI request is in progress (one at a time across page switches). */
  profileStrengthFetchInProgress: boolean;
  setProfileStrengthFetchInProgress: (v: boolean) => void;
  /** Client cache for Profile page (show immediately on revisit until account/profile changes). */
  profileDataCache: Record<string, unknown> | null;
  setProfileDataCache: (v: Record<string, unknown> | null) => void;
  /** When true, Profile page will refetch (set after account update). */
  profileInvalidated: boolean;
  invalidateProfile: () => void;
  clearProfileInvalidated: () => void;
  /** AI Search (Discover): persisted so results show after user navigates away and back. */
  aiSearchState: AiSearchState;
  setAiSearchState: (update: Partial<AiSearchState>) => void;
};

const RecalcContext = createContext<RecalcContextValue | null>(null);

export function RecalcProvider({ children }: { children: ReactNode }) {
  const [dashboardRecalculating, setDashboardRecalculatingState] = useState(false);
  const [discoverLoading, setDiscoverLoadingState] = useState(false);
  const [discoverRecommendationsCache, setDiscoverRecommendationsCacheState] = useState<CachedDiscoverRecommendation[] | null>(readDiscoverCacheFromStorage);
  const [discoverRecommendationsInvalidated, setDiscoverRecommendationsInvalidatedState] = useState(readDiscoverInvalidatedFromStorage);
  const [discoverRecommendedRecalcDone, setDiscoverRecommendedRecalcDone] = useState(false);
  const [recommendedFetchInProgress, setRecommendedFetchInProgress] = useState(false);
  const [dashboardDataCache, setDashboardDataCache] = useState<DashboardDataCache>(null);
  const [dashboardInvalidated, setDashboardInvalidated] = useState(false);
  const [profileStrengthFetchInProgress, setProfileStrengthFetchInProgress] = useState(false);
  const [profileDataCache, setProfileDataCache] = useState<Record<string, unknown> | null>(null);
  const [profileInvalidated, setProfileInvalidated] = useState(false);
  const [aiSearchState, setAiSearchStateRaw] = useState<AiSearchState>(initialAiSearchState);
  const setAiSearchState = useCallback((update: Partial<AiSearchState>) => {
    setAiSearchStateRaw((prev) => ({ ...prev, ...update }));
  }, []);

  const setDiscoverRecommendationsCache = useCallback((v: CachedDiscoverRecommendation[] | null) => {
    setDiscoverRecommendationsCacheState(v);
    try {
      if (v && v.length > 0) localStorage.setItem(DISCOVER_CACHE_KEY, JSON.stringify(v));
      else localStorage.removeItem(DISCOVER_CACHE_KEY);
    } catch {
      // ignore
    }
  }, []);
  const invalidateDiscoverRecommendations = useCallback(() => {
    setDiscoverRecommendationsInvalidatedState(true);
    setDiscoverRecommendedRecalcDone(false);
    try {
      localStorage.setItem(DISCOVER_INVALIDATED_KEY, '1');
    } catch {
      // ignore
    }
  }, []);
  const clearDiscoverRecommendationsInvalidated = useCallback(() => {
    setDiscoverRecommendationsInvalidatedState(false);
    try {
      localStorage.removeItem(DISCOVER_INVALIDATED_KEY);
    } catch {
      // ignore
    }
  }, []);

  const setDashboardRecalculating = useCallback((v: boolean) => setDashboardRecalculatingState(v), []);
  const setDiscoverLoading = useCallback((v: boolean) => setDiscoverLoadingState(v), []);
  const invalidateDashboard = useCallback(() => setDashboardInvalidated(true), []);
  const clearDashboardInvalidated = useCallback(() => setDashboardInvalidated(false), []);
  const invalidateProfile = useCallback(() => setProfileInvalidated(true), []);
  const clearProfileInvalidated = useCallback(() => setProfileInvalidated(false), []);
  return (
    <RecalcContext.Provider
      value={{
        dashboardRecalculating,
        setDashboardRecalculating,
        discoverLoading,
        setDiscoverLoading,
        discoverRecommendationsCache,
        setDiscoverRecommendationsCache,
        discoverRecommendationsInvalidated,
        invalidateDiscoverRecommendations,
        clearDiscoverRecommendationsInvalidated,
        discoverRecommendedRecalcDone,
        setDiscoverRecommendedRecalcDone,
        recommendedFetchInProgress,
        setRecommendedFetchInProgress,
        dashboardDataCache,
        setDashboardDataCache,
        dashboardInvalidated,
        invalidateDashboard,
        clearDashboardInvalidated,
        profileStrengthFetchInProgress,
        setProfileStrengthFetchInProgress,
        profileDataCache,
        setProfileDataCache,
        profileInvalidated,
        invalidateProfile,
        clearProfileInvalidated,
        aiSearchState,
        setAiSearchState,
      }}
    >
      {children}
    </RecalcContext.Provider>
  );
}

export function useRecalc() {
  const ctx = useContext(RecalcContext);
  if (!ctx) {
    return {
      dashboardRecalculating: false,
      setDashboardRecalculating: (_: boolean) => {},
      discoverLoading: false,
      setDiscoverLoading: (_: boolean) => {},
      discoverRecommendationsCache: null as CachedDiscoverRecommendation[] | null,
      setDiscoverRecommendationsCache: (_: CachedDiscoverRecommendation[] | null) => {},
      discoverRecommendationsInvalidated: false,
      invalidateDiscoverRecommendations: () => {},
      clearDiscoverRecommendationsInvalidated: () => {},
      discoverRecommendedRecalcDone: false,
      setDiscoverRecommendedRecalcDone: () => {},
      recommendedFetchInProgress: false,
      setRecommendedFetchInProgress: () => {},
      dashboardDataCache: null as DashboardDataCache,
      setDashboardDataCache: (_: SetStateAction<DashboardDataCache>) => {},
      dashboardInvalidated: false,
      invalidateDashboard: () => {},
      clearDashboardInvalidated: () => {},
      profileStrengthFetchInProgress: false,
      setProfileStrengthFetchInProgress: () => {},
      profileDataCache: null,
      setProfileDataCache: (_: Record<string, unknown> | null) => {},
      profileInvalidated: false,
      invalidateProfile: () => {},
      clearProfileInvalidated: () => {},
      aiSearchState: initialAiSearchState,
      setAiSearchState: () => {},
    };
  }
  return ctx;
}
