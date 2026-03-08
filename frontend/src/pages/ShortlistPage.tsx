import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import { getAuthHeaders, getToken } from '../utils/auth';
import { useRecalc } from '../context/RecalcContext';
import { Layout } from '../components/layout/Layout';
import { API_BASE } from '../config/api';

type University = {
  id: string;
  name: string;
  country: string;
  category: 'Dream' | 'Target' | 'Safe';
  fitScore: number; // 0-100
  acceptanceChance: 'Low' | 'Medium' | 'High';
  costLevel: 'Low' | 'Medium' | 'High';
  keyRisks: string[];
  whyItFits: string;
  costAnalysis: string;
  tuition: number;
  livingCost: number;
  currency: string;
  nextSteps?: string;
  isShortlisted?: boolean; // Whether already shortlisted
};

const LOCK_BUTTON_LABEL_UNLOCK = 'Unlock';
const LOCK_BUTTON_LABEL_LOCK = 'Lock for application guidance';

/** Detect minimal/placeholder data (same logic as backend) so we can enrich on view. */
function hasMinimalData(u: University): boolean {
  const why = (u.whyItFits || '').trim();
  const placeholderWhy =
    why.includes('Added from AI Counsellor') ||
    why.includes('Added to shortlist. Open this card') ||
    (why.includes('Open this card') && (why.includes('Generate unique details') || /to get AI-generated/i.test(why)));
  const noCosts = (u.tuition == null || u.tuition === 0) && (u.livingCost == null || u.livingCost === 0);
  const genericRisks = (u.keyRisks?.length ?? 0) <= 1 && (u.keyRisks ?? []).some((r) => /review.*fit|competitiveness/i.test(r));
  return !!(placeholderWhy || (noCosts && genericRisks));
}

/** Detect if card still has generic/fallback text (same on every university) so we show "Generate unique details" and can auto-trigger. */
function hasFallbackData(u: University): boolean {
  const why = (u.whyItFits || '').trim();
  return !!(
    /review fit and costs on the shortlist/i.test(why) ||
    /open this card.*to get AI-generated/i.test(why) ||
    /added from the AI Counsellor\.\s*Review fit/i.test(why) ||
    (why.includes('Open this card') && why.includes('Generate unique details'))
  );
}

function toCleanLines(text?: string | null): string[] {
  return String(text || '')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function isMostlyNumberedList(lines: string[]): boolean {
  if (lines.length < 2) return false;
  const numberedCount = lines.filter((line) => /^\d+[\).:-]\s+/.test(line)).length;
  return numberedCount >= Math.max(2, Math.floor(lines.length / 2));
}

/** When panel opens with fallback data, trigger refresh once so unique details are fetched (same flow as shortlist i enrich). */
function EnrichFallbackOnce({ universityId, onRefresh }: { universityId: string; onRefresh: () => void }) {
  const triggeredRef = useRef<string | null>(null);
  useEffect(() => {
    if (triggeredRef.current === universityId) return;
    triggeredRef.current = universityId;
    const t = setTimeout(() => {
      onRefresh();
    }, 400);
    return () => clearTimeout(t);
  }, [universityId, onRefresh]);
  return null;
}

const SHORTLIST_API = `${API_BASE}/shortlist`;

/** Lock body scroll when modal is open so the page doesn't scroll and the modal stays in viewport center. */
function LockBodyScroll() {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return null;
}

/** When the detail panel opens, fetch the latest recommendation from the server so we show current data (not stale list data). */
function FetchRecommendationOnOpen({
  universityId,
  onFetched,
}: {
  universityId: string;
  onFetched: (u: University) => void;
}) {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `${SHORTLIST_API}/recommendation/${encodeURIComponent(universityId)}`,
          { headers: getAuthHeaders() }
        );
        if (cancelled || !res.ok) return;
        const data = await res.json();
        const uni = data?.university as University | undefined;
        if (uni && !cancelled) onFetched(uni);
      } catch {
        // keep showing existing data
      }
    })();
    return () => { cancelled = true; };
  }, [universityId, onFetched]);
  return null;
}

/** Calls enrich when a minimal recommendation is opened. Fast path: GET first (cached from DB); if still minimal, POST enrich with retry. */
function EnrichOnView({
  universityId,
  onEnriched,
  onDone,
}: {
  universityId: string;
  onEnriched: (u: University) => void;
  onDone?: () => void;
}) {
  const activeIdRef = useRef<string>(universityId);

  useEffect(() => {
    activeIdRef.current = universityId;
    let cancelled = false;

    const applyIfActive = (uni: University) => {
      if (cancelled || activeIdRef.current !== universityId) return;
      onEnriched(uni);
    };

    (async () => {
      try {
        // 1) Fast path: GET latest from DB (no AI). If already enriched, use it immediately.
        const getRes = await fetch(
          `${SHORTLIST_API}/recommendation/${encodeURIComponent(universityId)}`,
          { headers: getAuthHeaders() }
        );
        if (cancelled) return;
        if (getRes.ok) {
          const getData = await getRes.json();
          const uni = getData?.university as University | undefined;
          if (uni) {
            applyIfActive(uni);
            if (!hasMinimalData(uni) && !cancelled) onDone?.();
            if (!hasMinimalData(uni)) return;
          }
        }

        // 2) Need AI: POST enrich. Retry once on failure for robustness.
        const doEnrich = async (): Promise<boolean> => {
          const res = await fetch(
            `${SHORTLIST_API}/recommendation/${encodeURIComponent(universityId)}/enrich`,
            { method: 'POST', headers: getAuthHeaders() }
          );
          if (cancelled) return false;
          if (!res.ok) return false;
          const data = await res.json();
          if (data?.university) {
            applyIfActive(data.university as University);
            return true;
          }
          return false;
        };

        const ok = await doEnrich();
        if (!ok && !cancelled) {
          await new Promise((r) => setTimeout(r, 800));
          await doEnrich();
        }
      } catch {
        // ignore; panel still shows existing data
      } finally {
        if (!cancelled) onDone?.();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [universityId, onEnriched, onDone]);
  return null;
}

const ShortlistPage = () => {
  const navigate = useNavigate();
  const { universityId } = useParams<{ universityId: string }>();
  const { invalidateDashboard } = useRecalc();
  const [universities, setUniversities] = useState<University[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedUniversity, setSelectedUniversity] = useState<University | null>(null);
  const [showLockModal, setShowLockModal] = useState(false);
  const [universityToLock, setUniversityToLock] = useState<University | null>(null);
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [universityToUnlock, setUniversityToUnlock] = useState<University | null>(null);
  const [showRemoveModal, setShowRemoveModal] = useState(false);
  const [universityToRemove, setUniversityToRemove] = useState<University | null>(null);
  const [lockedUniversityIds, setLockedUniversityIds] = useState<string[]>([]);
  const [isLocking, setIsLocking] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState<string | null>(null);
  const [isRemoving, setIsRemoving] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'All' | 'Dream' | 'Target' | 'Safe'>('All');
  const [enrichingUniversityId, setEnrichingUniversityId] = useState<string | null>(null);
  const routeUniversityId = universityId ? decodeURIComponent(universityId) : null;

  const loadData = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    if (!silent) setLoading(true);
    try {
      const [universitiesResult, lockedResult] = await Promise.all([
        fetch(`${SHORTLIST_API}/universities`, { headers: getAuthHeaders() }).then((res) => res.json()),
        fetch(`${API_BASE}/strategy/locked`, { headers: getAuthHeaders() }).then((res) => res.json()),
      ]);
      setUniversities(universitiesResult.universities || []);
      const list: Array<{ universityId: string }> = lockedResult.lockedUniversities || [];
      const ids = list.map((u) => String(u.universityId || '').trim()).filter(Boolean);
      setLockedUniversityIds(ids);
    } catch (error) {
      console.error('Error loading data:', error);
      if (!silent) {
        setUniversities([]);
        setLockedUniversityIds([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    loadData();
  }, [navigate, loadData]);

  // Route-driven detail view: /shortlist/:universityId
  // Keep selected university synced with URL so browser back/forward works naturally.
  useEffect(() => {
    if (!routeUniversityId) {
      setSelectedUniversity(null);
      setEnrichingUniversityId(null);
      return;
    }
    const matched = universities.find((u) => u.id === routeUniversityId);
    if (matched) {
      setSelectedUniversity((prev) => {
        if (prev?.id === matched.id) return { ...prev, ...matched };
        return matched;
      });
    }
  }, [routeUniversityId, universities]);

  // Refetch only when user returns to this tab (visibility), not on every window focus.
  // Silent refetch keeps list visible and preserves scroll; throttle to avoid rapid refetches.
  const lastVisibilityRefetchRef = useRef<number>(0);
  const VISIBILITY_REFETCH_MIN_INTERVAL_MS = 30_000; // 30 seconds
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || !getToken()) return;
      const now = Date.now();
      if (now - lastVisibilityRefetchRef.current < VISIBILITY_REFETCH_MIN_INTERVAL_MS) return;
      lastVisibilityRefetchRef.current = now;
      loadData({ silent: true });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [loadData]);

  const handleLockUniversity = (university: University) => {
    setUniversityToLock(university);
    setShowLockModal(true);
  };

  /** Manually trigger enrich for the currently selected university (e.g. when auto-enrich failed or returned fallback). */
  const handleRequestEnrich = useCallback(async () => {
    if (!selectedUniversity) return;
    setEnrichingUniversityId(selectedUniversity.id);
    try {
      const res = await fetch(
        `${SHORTLIST_API}/recommendation/${encodeURIComponent(selectedUniversity.id)}/enrich`,
        { method: 'POST', headers: getAuthHeaders() }
      );
      const data = await res.json();
      if (data?.university) {
        setUniversities((prev) => prev.map((u) => (u.id === data.university.id ? data.university : u)));
        setSelectedUniversity(data.university as University);
      }
    } catch {
      // keep current data
    } finally {
      setEnrichingUniversityId(null);
    }
  }, [selectedUniversity]);

  /** Refresh: always run AI and overwrite DB cache for the selected university (e.g. to fix missing cost data). */
  const handleRefreshEnrich = useCallback(async () => {
    if (!selectedUniversity) return;
    setEnrichingUniversityId(selectedUniversity.id);
    try {
      const res = await fetch(
        `${SHORTLIST_API}/recommendation/${encodeURIComponent(selectedUniversity.id)}/enrich`,
        {
          method: 'POST',
          headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
          body: JSON.stringify({ force: true }),
        }
      );
      const data = await res.json();
      if (data?.university) {
        setUniversities((prev) => prev.map((u) => (u.id === data.university.id ? data.university : u)));
        setSelectedUniversity(data.university as University);
      }
    } catch {
      // keep current data
    } finally {
      setEnrichingUniversityId(null);
    }
  }, [selectedUniversity]);

  /** Stable callbacks for EnrichOnView so the enrich effect does not re-run every render. */
  const handleEnriched = useCallback((updated: University) => {
    setUniversities((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    setSelectedUniversity(updated);
    setEnrichingUniversityId(null);
  }, []);
  const handleEnrichDone = useCallback(() => setEnrichingUniversityId(null), []);

  const confirmLock = async () => {
    if (!universityToLock) return;

    setIsLocking(true);
    try {
      const response = await fetch(`${SHORTLIST_API}/lock`, {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          universityId: universityToLock.id,
          universityName: universityToLock.name,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to lock university');
      }

      setLockedUniversityIds((prev) => (prev.includes(universityToLock.id) ? prev : [universityToLock.id, ...prev]));
      setShowLockModal(false);
      setUniversityToLock(null);
      invalidateDashboard(); // so dashboard stage/stats refresh when user returns
    } catch (error) {
      console.error('Error locking university:', error);
      alert('Failed to lock university. Please try again.');
    } finally {
      setIsLocking(false);
    }
  };

  const handleUnlockUniversity = (university: University) => {
    setUniversityToUnlock(university);
    setShowUnlockModal(true);
  };

  const confirmUnlock = async () => {
    if (!universityToUnlock) return;
    const university = universityToUnlock;
    setShowUnlockModal(false);
    setUniversityToUnlock(null);
    setIsUnlocking(university.id);
    try {
      const res = await fetch(`${API_BASE}/strategy/unlock`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ universityId: university.id }),
      });
      if (!res.ok) throw new Error('Failed to unlock');
      setLockedUniversityIds((prev) => prev.filter((id) => id !== university.id));
      invalidateDashboard(); // so dashboard stage/stats refresh when user returns
    } catch (e) {
      console.error(e);
      alert('Failed to unlock university. Please try again.');
    } finally {
      setIsUnlocking(null);
    }
  };

  const handleRemoveFromShortlist = useCallback((university: University) => {
    setUniversityToRemove(university);
    setShowRemoveModal(true);
  }, []);

  const confirmRemove = useCallback(async () => {
    if (!universityToRemove) return;
    const university = universityToRemove;
    setShowRemoveModal(false);
    setUniversityToRemove(null);
    setIsRemoving(university.id);
    try {
      // Use POST /remove with universityId so removal works in production (some proxies block DELETE)
      const res = await fetch(`${SHORTLIST_API}/remove`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ universityId: university.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error((data as { message?: string }).message || 'Failed to remove');
      }
      setSelectedUniversity(null);
      if (routeUniversityId === university.id) navigate('/shortlist');
      setLockedUniversityIds((prev) => prev.filter((id) => id !== university.id));
      setUniversities((prev) => prev.filter((u) => u.id !== university.id));
      invalidateDashboard(); // so dashboard stage/stats refresh when user returns
    } catch (e) {
      console.error(e);
      alert(e instanceof Error ? e.message : 'Failed to remove from shortlist. Please try again.');
    } finally {
      setIsRemoving(null);
    }
  }, [invalidateDashboard, navigate, routeUniversityId, universityToRemove]);

  const lockedUniversities = lockedUniversityIds
    .map((id) => universities.find((u) => u.id === id))
    .filter(Boolean) as University[];
  const unlockedUniversities = universities.filter((u) => !lockedUniversityIds.includes(u.id));

  const matchesCategory = (u: University) => categoryFilter === 'All' || u.category === categoryFilter;
  const filteredLocked = lockedUniversities.filter(matchesCategory);
  const filteredUnlocked = unlockedUniversities.filter(matchesCategory);
  const counts = {
    All: universities.length,
    Dream: universities.filter((u) => u.category === 'Dream').length,
    Target: universities.filter((u) => u.category === 'Target').length,
    Safe: universities.filter((u) => u.category === 'Safe').length,
  };

  return (
    <Layout>
      <main className="min-h-screen bg-gradient-to-br from-blue-50 via-purple-50 to-blue-100 bg-fixed">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          {routeUniversityId ? (
            <>
              <div className="mb-6 flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => navigate('/shortlist')}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  <span aria-hidden>←</span>
                  Back to shortlist
                </button>
              </div>
              {loading ? (
                <div className="text-center py-12">
                  <div className="inline-block animate-spin rounded-full h-8 w-8 border-2 border-[#4F46E5] border-t-transparent"></div>
                  <p className="mt-4 text-gray-700">Loading university details...</p>
                </div>
              ) : selectedUniversity ? (
                <UniversityDetailPageView
                  university={selectedUniversity}
                  isLocked={lockedUniversityIds.includes(selectedUniversity.id)}
                  isShortlisted={selectedUniversity.isShortlisted}
                  onClose={() => {
                    setEnrichingUniversityId(null);
                    setSelectedUniversity(null);
                    navigate('/shortlist');
                  }}
                  onLock={handleLockUniversity}
                  onUnlock={handleUnlockUniversity}
                  onRemove={handleRemoveFromShortlist}
                  isUnlocking={isUnlocking === selectedUniversity.id}
                  isRemoving={isRemoving === selectedUniversity.id}
                  isEnriching={enrichingUniversityId === selectedUniversity.id}
                  canEnrich={hasMinimalData(selectedUniversity)}
                  isFallbackData={hasFallbackData(selectedUniversity)}
                  onRequestEnrich={handleRequestEnrich}
                  onRefreshEnrich={handleRefreshEnrich}
                />
              ) : (
                <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm">
                  <h2 className="text-xl font-bold text-gray-900">University not found in shortlist</h2>
                  <p className="mt-2 text-gray-600">It may have been removed or the link is outdated.</p>
                  <button
                    type="button"
                    onClick={() => navigate('/shortlist')}
                    className="mt-4 rounded-lg bg-[#4F46E5] px-4 py-2 text-sm font-medium text-white hover:bg-[#4338CA]"
                  >
                    Go to shortlist
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="mb-6">
                <h1 className="text-3xl font-bold text-gray-900">University Shortlist</h1>
                <p className="text-gray-600 mt-1">Discover and lock your target universities</p>
              </div>
              {loading ? (
            <div className="text-center py-12">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-2 border-[#4F46E5] border-t-transparent"></div>
              <p className="mt-4 text-gray-700">Loading universities...</p>
            </div>
          ) : universities.length === 0 ? (
            <div className="text-center py-20">
              <div className="max-w-md mx-auto">
                <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-2xl bg-gray-200 shadow-lg">
                  <svg className="w-10 h-10 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                  </svg>
                </div>
                <h2 className="text-2xl font-bold text-gray-900 mb-3">Shortlist is locked</h2>
                <p className="text-gray-700 mb-6">
                  Add universities from the <strong>AI Counsellor</strong> or <strong>Discover</strong> page to unlock your shortlist. Then you can lock universities here to get application guidance in the Strategy Workspace.
                </p>
                <div className="flex flex-col sm:flex-row gap-3 justify-center">
                  <button
                    type="button"
                    onClick={() => navigate('/counsellor')}
                    className="rounded-xl bg-[#4F46E5] px-6 py-3 font-semibold text-white shadow-lg transition hover:bg-[#4338CA]"
                  >
                    Go to AI Counsellor
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/discover')}
                    className="rounded-xl border-2 border-gray-300 text-gray-700 px-6 py-3 font-semibold hover:bg-gray-50 transition"
                  >
                    Go to Discover
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Filter tabs - pill-shaped with counts */}
              <div className="flex flex-wrap items-center gap-3 mb-6">
                {(['All', 'Dream', 'Target', 'Safe'] as const).map((cat) => {
                  const isActive = categoryFilter === cat;
                  return (
                    <button
                      type="button"
                      key={cat}
                      onClick={() => setCategoryFilter(cat)}
                      className={`rounded-full px-4 py-2 text-sm font-medium transition-all duration-200 ${isActive
                        ? 'bg-[#4F46E5] text-white shadow-md'
                        : 'bg-white/80 border border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-white'
                        }`}
                    >
                      {cat} {counts[cat] > 0 && <span className="opacity-90">({counts[cat]})</span>}
                    </button>
                  );
                })}
              </div>

              {/* Active Applications section - mint/green when locked universities exist */}
              {lockedUniversities.length > 0 && (
                <div className="w-full mb-6 rounded-xl border-l-4 border-green-500 bg-emerald-50 p-6 shadow-sm">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-lg font-semibold text-gray-900">Active Applications</h2>
                      <p className="text-sm text-gray-600 mt-0.5">
                        Locked universities get personalized application guidance (documents, timeline, SOP/Exams/Forms).
                      </p>
                      <ul className="mt-3 space-y-1">
                        {lockedUniversities.map((u) => (
                          <li key={u.id}>
                            <button
                              type="button"
                              onClick={() => navigate('/strategy')}
                              className="text-left text-sm font-medium text-gray-800 hover:text-[#4F46E5] transition-colors"
                            >
                              • {u.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/strategy')}
                      className="shrink-0 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4338CA] transition-colors"
                    >
                      Open Strategy Workspace
                    </button>
                  </div>
                </div>
              )}

              <p className="mb-6 text-sm text-gray-600">Use the info button on each card for full details. Lock universities to get application guidance.</p>

              {/* University Grid - filtered by category */}
              {(filteredLocked.length > 0 || filteredUnlocked.length > 0) && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredLocked.map((u) => (
                    <UniversityCard
                      key={u.id}
                      university={u}
                      isLocked={true}
                      isShortlisted={u.isShortlisted}
                      onOpenDetail={() => {
                        navigate(`/shortlist/${encodeURIComponent(u.id)}`);
                        if (hasMinimalData(u)) setEnrichingUniversityId(u.id);
                      }}
                      onLock={handleLockUniversity}
                      onUnlock={handleUnlockUniversity}
                      onRemove={handleRemoveFromShortlist}
                      isUnlocking={isUnlocking === u.id}
                      isRemoving={isRemoving === u.id}
                    />
                  ))}
                  {filteredUnlocked.map((university) => (
                    <UniversityCard
                      key={university.id}
                      university={university}
                      isLocked={false}
                      isShortlisted={university.isShortlisted}
                      onOpenDetail={() => {
                        navigate(`/shortlist/${encodeURIComponent(university.id)}`);
                        if (hasMinimalData(university)) setEnrichingUniversityId(university.id);
                      }}
                      onLock={handleLockUniversity}
                      onUnlock={handleUnlockUniversity}
                      onRemove={handleRemoveFromShortlist}
                      isUnlocking={isUnlocking === university.id}
                      isRemoving={isRemoving === university.id}
                    />
                  ))}
                </div>
              )}
              {filteredLocked.length === 0 && filteredUnlocked.length === 0 && (
                <p className="text-sm text-gray-600 py-4">No universities in this category. Try another filter.</p>
              )}
            </>
          )}
            </>
          )}
        </div>
      </main>

      {/* Always fetch latest recommendation when panel opens so we show current DB data (not stale list data) */}
      {selectedUniversity && (
        <FetchRecommendationOnOpen
          universityId={selectedUniversity.id}
          onFetched={handleEnriched}
        />
      )}
      {/* Enrich minimal recommendations when user opens detail panel */}
      {selectedUniversity && hasMinimalData(selectedUniversity) && (
        <EnrichOnView
          universityId={selectedUniversity.id}
          onEnriched={handleEnriched}
          onDone={handleEnrichDone}
        />
      )}

      {/* Auto-trigger "Generate unique details" once when panel opens with fallback data (same flow as shortlist i enrich) */}
      {selectedUniversity && hasFallbackData(selectedUniversity) && enrichingUniversityId !== selectedUniversity.id && (
        <EnrichFallbackOnce
          universityId={selectedUniversity.id}
          onRefresh={handleRefreshEnrich}
        />
      )}

      {/* University Info Modal (ⓘ): render into document.body so it's always in the middle of the user's screen, not the list */}
      {!routeUniversityId && selectedUniversity &&
        createPortal(
          <>
            <LockBodyScroll />
            <UniversityDetailPanel
              university={selectedUniversity}
              isLocked={lockedUniversityIds.includes(selectedUniversity.id)}
              isShortlisted={selectedUniversity.isShortlisted}
              onClose={() => {
                setEnrichingUniversityId(null);
                setSelectedUniversity(null);
                navigate('/shortlist');
              }}
              onLock={handleLockUniversity}
              onUnlock={handleUnlockUniversity}
              onRemove={handleRemoveFromShortlist}
              isUnlocking={isUnlocking === selectedUniversity.id}
              isRemoving={isRemoving === selectedUniversity.id}
              isEnriching={enrichingUniversityId === selectedUniversity.id}
              canEnrich={hasMinimalData(selectedUniversity)}
              isFallbackData={hasFallbackData(selectedUniversity)}
              onRequestEnrich={handleRequestEnrich}
              onRefreshEnrich={handleRefreshEnrich}
            />
          </>,
          document.body
        )}

      {/* Lock Confirmation Modal: render into document.body so it's always in the middle of the screen (same as ⓘ panel) */}
      {showLockModal && universityToLock &&
        createPortal(
          <>
            <LockBodyScroll />
            <LockWarningModal
              university={universityToLock}
              onConfirm={confirmLock}
              onCancel={() => {
                setShowLockModal(false);
                setUniversityToLock(null);
              }}
              isLocking={isLocking}
            />
          </>,
          document.body
        )}

      {showUnlockModal && universityToUnlock &&
        createPortal(
          <>
            <LockBodyScroll />
            <UnlockWarningModal
              university={universityToUnlock}
              onConfirm={confirmUnlock}
              onCancel={() => {
                setShowUnlockModal(false);
                setUniversityToUnlock(null);
              }}
              isUnlocking={isUnlocking === universityToUnlock.id}
            />
          </>,
          document.body
        )}

      {showRemoveModal && universityToRemove &&
        createPortal(
          <>
            <LockBodyScroll />
            <RemoveWarningModal
              university={universityToRemove}
              onConfirm={confirmRemove}
              onCancel={() => {
                setShowRemoveModal(false);
                setUniversityToRemove(null);
              }}
              isRemoving={isRemoving === universityToRemove.id}
            />
          </>,
          document.body
        )}
    </Layout>
  );
};

// Category tag colors (pill shape)
const categoryTagStyles: Record<string, string> = {
  Dream: 'bg-blue-100 text-blue-700',
  Target: 'bg-purple-100 text-purple-700',
  Safe: 'bg-green-100 text-green-700',
};

// Acceptance & cost badge styles
const acceptanceBadgeStyles: Record<string, string> = {
  Low: 'bg-red-100 text-red-700',
  Medium: 'bg-yellow-100 text-yellow-700',
  High: 'bg-green-100 text-green-700',
};
const costBadgeStyles: Record<string, string> = {
  Low: 'bg-green-100 text-green-700',
  Medium: 'bg-yellow-100 text-yellow-700',
  High: 'bg-red-100 text-red-700',
};

// University Card Component
const UniversityCard = ({
  university,
  isLocked,
  isDisabled = false,
  isShortlisted: _isShortlisted = false,
  onOpenDetail,
  onLock,
  onUnlock,
  onRemove,
  isUnlocking = false,
  isRemoving = false,
}: {
  university: University;
  isLocked: boolean;
  isDisabled?: boolean;
  isShortlisted?: boolean;
  onOpenDetail: () => void;
  onLock: (university: University) => void;
  onUnlock?: (university: University) => void;
  onRemove?: (university: University) => void;
  isUnlocking?: boolean;
  isRemoving?: boolean;
}) => {
  void _isShortlisted;

  return (
    <div
      className={`relative p-6 rounded-xl transition-all duration-200 shadow-lg ${isLocked
        ? 'bg-blue-50 shadow-md hover:shadow-lg'
        : isDisabled
          ? 'bg-gray-100 opacity-60'
          : 'bg-white hover:shadow-xl'
        }`}
    >
      {/* Header row: category tag + info button */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${categoryTagStyles[university.category]}`}>
          {university.category}
        </span>
        {!isDisabled && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onOpenDetail(); }}
            className="w-8 h-8 shrink-0 rounded-full bg-gray-200 hover:bg-[#4F46E5] text-gray-600 hover:text-white flex items-center justify-center transition-all duration-200"
            title="View full details"
            aria-label="View full details"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </button>
        )}
      </div>

      {isDisabled && (
        <div className="absolute inset-0 bg-black/20 rounded-xl z-10 pointer-events-none" />
      )}

      {/* Fixed-height name block so cards align whether name is 1 or 2 lines */}
      <div className="min-h-[3.25rem] mb-2 flex flex-col justify-center">
        <h3 className="text-xl font-bold text-gray-900 line-clamp-2 leading-tight" title={university.name}>
          {university.name}
        </h3>
      </div>
      <p className="text-gray-600 text-sm mb-4">{university.country}</p>

      {/* Fit Score */}
      <div className="mb-4">
        <div className="flex items-center justify-between mb-1">
          <span className="text-sm font-medium text-gray-700">Fit Score</span>
          <span className="text-sm font-medium text-gray-900">{university.fitScore}%</span>
        </div>
        <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full bg-gradient-to-r from-blue-500 to-purple-500 transition-all duration-300"
            style={{ width: `${Math.min(100, Math.max(0, university.fitScore))}%` }}
          />
        </div>
      </div>

      {/* Acceptance & Cost */}
      <div className="space-y-2 mb-4">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-gray-700">Acceptance</span>
          <span className={`text-sm font-medium px-2.5 py-0.5 rounded-full ${acceptanceBadgeStyles[university.acceptanceChance]}`}>
            {university.acceptanceChance}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-gray-700">Cost Level</span>
          <span className={`text-sm font-medium px-2.5 py-0.5 rounded-full ${costBadgeStyles[university.costLevel]}`}>
            {university.costLevel}
          </span>
        </div>
      </div>

      {/* Action buttons */}
      {!isDisabled && (
        <div className="mt-4 space-y-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              if (isLocked && onUnlock) {
                onUnlock(university);
              } else {
                onLock(university);
              }
            }}
            disabled={isUnlocking}
            className={`w-full rounded-lg py-3 font-medium transition-all duration-200 ${isUnlocking ? 'cursor-not-allowed opacity-50' : ''} ${isLocked
              ? 'border-2 border-[#4F46E5]/60 text-[#4F46E5] hover:bg-[#4F46E5]/10 hover:border-[#4F46E5]'
              : 'bg-[#4F46E5] hover:bg-[#4338CA] text-white'
              }`}
          >
            {isUnlocking ? (
              <span className="flex items-center justify-center gap-2">
                <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                Unlocking...
              </span>
            ) : isLocked ? (
              LOCK_BUTTON_LABEL_UNLOCK
            ) : (
              LOCK_BUTTON_LABEL_LOCK
            )}
          </button>
          {onRemove && (
            <button
              onClick={(e) => { e.stopPropagation(); onRemove(university); }}
              disabled={isRemoving}
              className="w-full py-2 text-sm font-medium text-red-500 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
            >
              {isRemoving ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="inline-block w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  Removing...
                </span>
              ) : (
                'Remove from shortlist'
              )}
            </button>
          )}
        </div>
      )}
    </div>
  );
};

// Inline icons for Info Modal (no lucide dependency)
const IconCheckCircle = () => (
  <svg className="w-5 h-5 text-green-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);
const IconAlertTriangle = () => (
  <svg className="w-5 h-5 text-red-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
  </svg>
);
const IconDollarSign = () => (
  <svg className="w-5 h-5 text-amber-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
  </svg>
);
const IconLightbulb = () => (
  <svg className="w-5 h-5 text-blue-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
  </svg>
);

// University Detail Full Page (route view)
const UniversityDetailPageView = ({
  university,
  isLocked,
  isShortlisted: _isShortlisted = false,
  onClose,
  onLock,
  onUnlock,
  onRemove,
  isUnlocking = false,
  isRemoving = false,
  isEnriching = false,
  canEnrich = false,
  isFallbackData = false,
  onRequestEnrich,
  onRefreshEnrich,
}: {
  university: University;
  isLocked: boolean;
  isShortlisted?: boolean;
  onClose: () => void;
  onLock: (university: University) => void;
  onUnlock?: (university: University) => void;
  onRemove?: (university: University) => void;
  isUnlocking?: boolean;
  isRemoving?: boolean;
  isEnriching?: boolean;
  canEnrich?: boolean;
  isFallbackData?: boolean;
  onRequestEnrich?: () => void;
  onRefreshEnrich?: () => void;
}) => {
  void _isShortlisted;
  const tuition = university.tuition ?? 0;
  const living = university.livingCost ?? 0;
  const total = tuition + living;
  const currency = university.currency || 'USD';
  const whyLines = toCleanLines(university.whyItFits);
  const costLines = toCleanLines(university.costAnalysis || '');
  const nextStepLines = toCleanLines(university.nextSteps || '');
  const numberedNextSteps = isMostlyNumberedList(nextStepLines);

  const generatingPhrase = (
    <span className="inline-flex items-center gap-2 text-gray-500 italic">
      <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" />
      Generating using AI...
    </span>
  );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl">
      <div className="shrink-0 border-b border-gray-100 bg-gradient-to-r from-indigo-50 via-white to-blue-50 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-indigo-700">University Profile</p>
            <h2 className="text-3xl font-extrabold text-gray-900 sm:text-4xl">{university.name}</h2>
            <p className="mt-2 text-sm text-gray-600">{university.country || 'Unknown location'}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="rounded-full border border-indigo-200 bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-700">
                Category: {university.category}
              </span>
              <span className="rounded-full border border-blue-200 bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
                Fit Score: {university.fitScore}%
              </span>
              <span className="rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                Acceptance: {university.acceptanceChance}
              </span>
              <span className="rounded-full border border-amber-200 bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
                Cost: {university.costLevel}
              </span>
              {isLocked && (
                <span className="rounded-full border border-violet-200 bg-violet-100 px-3 py-1 text-xs font-semibold text-violet-700">
                  Locked
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isLocked && onUnlock) onUnlock(university);
                else onLock(university);
              }}
              disabled={isUnlocking}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-all duration-200 ${
                isUnlocking ? 'cursor-not-allowed opacity-50' : ''
              } ${
                isLocked
                  ? 'border border-[#4F46E5]/60 text-[#4F46E5] hover:bg-[#4F46E5]/10'
                  : 'bg-[#4F46E5] text-white hover:bg-[#4338CA]'
              }`}
            >
              {isUnlocking ? (
                <>
                  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                  Unlocking...
                </>
              ) : (
                isLocked ? 'Unlock' : 'Lock'
              )}
            </button>
            {onRefreshEnrich && (
              <button
                type="button"
                onClick={onRefreshEnrich}
                disabled={isEnriching}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                title="Regenerate all fields with AI and update cache"
              >
                {isEnriching ? (
                  <>
                    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" />
                    Refreshing...
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                    </svg>
                    Refresh
                  </>
                )}
              </button>
            )}
            {onRemove && (
              <button
                type="button"
                onClick={() => {
                  onRemove(university);
                }}
                disabled={isRemoving}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-red-200 text-red-500 hover:bg-red-50 hover:text-red-600 hover:border-red-300 transition-colors disabled:opacity-50"
                title="Remove from shortlist"
                aria-label="Remove from shortlist"
              >
                {isRemoving ? (
                  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3M4 7h16" />
                  </svg>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-10 w-10 rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
              aria-label="Close"
            >
              <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6">
        {(canEnrich || isFallbackData) && (onRequestEnrich || onRefreshEnrich) && (
          <div className="rounded-xl border-2 border-[#4F46E5]/40 bg-[#4F46E5]/10 p-4">
            {isEnriching ? (
              <p className="text-sm text-gray-800 mb-3 inline-flex items-center gap-2">
                <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#4F46E5] border-t-transparent" />
                Loading details…
              </p>
            ) : (
              <>
                <p className="text-sm text-gray-800 mb-3">
                  Details for this university aren&apos;t loaded yet. Click <strong>Generate unique details</strong> to load fit and cost analysis.
                </p>
                <div className="flex flex-wrap gap-2">
                  {onRefreshEnrich && (
                    <button
                      type="button"
                      onClick={onRefreshEnrich}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4338CA] transition-colors"
                    >
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                      </svg>
                      Generate unique details
                    </button>
                  )}
                  {!isFallbackData && onRequestEnrich && (
                    <button
                      type="button"
                      onClick={onRequestEnrich}
                      className="inline-flex items-center gap-2 rounded-lg border-2 border-[#4F46E5] bg-white px-4 py-2.5 text-sm font-medium text-[#4F46E5] hover:bg-[#4F46E5]/5 transition-colors"
                    >
                      Generate using AI
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
            <IconCheckCircle />
            Why It Fits Your Profile
          </h3>
          {isEnriching ? (
            <p className="text-gray-700 leading-relaxed">{generatingPhrase}</p>
          ) : whyLines.length > 1 ? (
            <div className="space-y-2">
              {whyLines.map((line, idx) => (
                <p key={idx} className="text-gray-700 leading-relaxed">{line}</p>
              ))}
            </div>
          ) : (
            <p className="text-gray-700 leading-relaxed">{university.whyItFits || '—'}</p>
          )}
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
            <IconAlertTriangle />
            Key Risks
          </h3>
          {isEnriching ? (
            <p className="text-gray-700">{generatingPhrase}</p>
          ) : (
            <ul className="text-gray-700 space-y-1 list-disc list-inside">
              {(university.keyRisks && university.keyRisks.length > 0)
                ? university.keyRisks.map((risk, idx) => <li key={idx}>{risk}</li>)
                : <li>Review competitiveness and fit with your profile.</li>}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
            <IconDollarSign />
            Cost Analysis
          </h3>
          {isEnriching ? (
            <p className="text-gray-700">{generatingPhrase}</p>
          ) : (
            <>
              <div className="bg-gray-100 rounded-lg p-4 space-y-2">
                <div className="flex justify-between text-gray-700">
                  <span>Tuition (per year)</span>
                  <span>{currency} {tuition.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-gray-700">
                  <span>Living Costs (per year)</span>
                  <span>{currency} {living.toLocaleString()}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-gray-200 font-bold text-gray-900">
                  <span>Total (per year)</span>
                  <span>{currency} {total.toLocaleString()}</span>
                </div>
              </div>
              {costLines.length > 1 ? (
                <ul className="mt-3 space-y-1 text-sm text-gray-700 list-disc list-inside">
                  {costLines.map((line, idx) => <li key={idx}>{line}</li>)}
                </ul>
              ) : (
                <p className="text-sm text-gray-600 italic mt-2">
                  {university.costAnalysis || 'Costs to be confirmed; check the program page.'}
                </p>
              )}
            </>
          )}
        </section>

        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
            <IconLightbulb />
            Recommended Next Steps
          </h3>
          {isEnriching ? (
            <p className="text-gray-700 leading-relaxed">{generatingPhrase}</p>
          ) : numberedNextSteps ? (
            <ol className="list-decimal list-inside space-y-1 text-gray-700 leading-relaxed">
              {nextStepLines.map((line, idx) => (
                <li key={idx}>{line.replace(/^\d+[\).:-]\s+/, '')}</li>
              ))}
            </ol>
          ) : nextStepLines.length > 1 ? (
            <ul className="list-disc list-inside space-y-1 text-gray-700 leading-relaxed">
              {nextStepLines.map((line, idx) => (
                <li key={idx}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="text-gray-700 leading-relaxed">
              {university.nextSteps || 'Check program requirements and deadlines; refine your shortlist as needed.'}
            </p>
          )}
        </section>
      </div>
    </div>
  );
};

// University Info Modal (centered, white, sections with icons)
const UniversityDetailPanel = ({
  university,
  isLocked,
  isShortlisted: _isShortlisted = false,
  onClose,
  onLock,
  onUnlock,
  onRemove,
  isUnlocking = false,
  isRemoving = false,
  isEnriching = false,
  canEnrich = false,
  isFallbackData = false,
  onRequestEnrich,
  onRefreshEnrich,
}: {
  university: University;
  isLocked: boolean;
  isShortlisted?: boolean;
  onClose: () => void;
  onLock: (university: University) => void;
  onUnlock?: (university: University) => void;
  onRemove?: (university: University) => void;
  isUnlocking?: boolean;
  isRemoving?: boolean;
  isEnriching?: boolean;
  canEnrich?: boolean;
  isFallbackData?: boolean;
  onRequestEnrich?: () => void;
  onRefreshEnrich?: () => void;
}) => {
  void _isShortlisted;
  const tuition = university.tuition ?? 0;
  const living = university.livingCost ?? 0;
  const total = tuition + living;
  const currency = university.currency || 'USD';
  const whyLines = toCleanLines(university.whyItFits);
  const costLines = toCleanLines(university.costAnalysis || '');
  const nextStepLines = toCleanLines(university.nextSteps || '');
  const numberedNextSteps = isMostlyNumberedList(nextStepLines);

  const generatingPhrase = (
    <span className="inline-flex items-center gap-2 text-gray-500 italic">
      <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" />
      Generating using AI...
    </span>
  );

  return (
    <div className="fixed inset-0 z-50">
      {/* Overlay - fixed so it stays in place when scrolling the panel container */}
      <div
        className="fixed inset-0 bg-gray-900/70 transition-opacity cursor-pointer"
        onClick={onClose}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
        aria-hidden
      />

      {/* Scrollable wrapper */}
      <div
        className="relative z-10 h-full w-full overflow-y-auto overflow-x-hidden px-3 py-4 sm:px-6 sm:py-6"
        onClick={(e) => e.target === e.currentTarget && onClose()}
      >
        {/* Full-page style detail panel */}
        <div
          className="mx-auto flex w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header card */}
          <div className="shrink-0 border-b border-gray-100 bg-gradient-to-r from-indigo-50 via-white to-blue-50 p-6 sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-indigo-700">University Profile</p>
                <h2 className="text-3xl font-extrabold text-gray-900 sm:text-4xl">{university.name}</h2>
                <p className="mt-2 text-sm text-gray-600">{university.country || 'Unknown location'}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className="rounded-full border border-indigo-200 bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-700">
                    Category: {university.category}
                  </span>
                  <span className="rounded-full border border-blue-200 bg-blue-100 px-3 py-1 text-xs font-semibold text-blue-700">
                    Fit Score: {university.fitScore}%
                  </span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700">
                    Acceptance: {university.acceptanceChance}
                  </span>
                  <span className="rounded-full border border-amber-200 bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700">
                    Cost: {university.costLevel}
                  </span>
                  {isLocked && (
                    <span className="rounded-full border border-violet-200 bg-violet-100 px-3 py-1 text-xs font-semibold text-violet-700">
                      Locked
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onRefreshEnrich && (
                  <button
                    type="button"
                    onClick={onRefreshEnrich}
                    disabled={isEnriching}
                    className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                    title="Regenerate all fields with AI and update cache"
                  >
                    {isEnriching ? (
                      <>
                        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-400 border-t-transparent" />
                        Refreshing...
                      </>
                    ) : (
                      <>
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                        Refresh
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="h-10 w-10 rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
                  aria-label="Close"
                >
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* Content - scrollable */}
          <div className="max-h-[72vh] flex-1 overflow-y-auto p-6 sm:p-8 space-y-6">
          {/* Loading or placeholder: show loading when enriching, otherwise short friendly message */}
          {(canEnrich || isFallbackData) && (onRequestEnrich || onRefreshEnrich) && (
            <div className="rounded-xl border-2 border-[#4F46E5]/40 bg-[#4F46E5]/10 p-4">
              {isEnriching ? (
                <p className="text-sm text-gray-800 mb-3 inline-flex items-center gap-2">
                  <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#4F46E5] border-t-transparent" />
                  Loading details…
                </p>
              ) : (
                <>
                  <p className="text-sm text-gray-800 mb-3">
                    Details for this university aren&apos;t loaded yet. Click <strong>Generate unique details</strong> to load fit and cost analysis.
                  </p>
              <div className="flex flex-wrap gap-2">
                {onRefreshEnrich && (
                  <button
                    type="button"
                    onClick={onRefreshEnrich}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4338CA] transition-colors"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                    Generate unique details
                  </button>
                )}
                {!isFallbackData && onRequestEnrich && (
                  <button
                    type="button"
                    onClick={onRequestEnrich}
                    className="inline-flex items-center gap-2 rounded-lg border-2 border-[#4F46E5] bg-white px-4 py-2.5 text-sm font-medium text-[#4F46E5] hover:bg-[#4F46E5]/5 transition-colors"
                  >
                    Generate using AI
                  </button>
                )}
              </div>
                </>
              )}
            </div>
          )}

          {/* Why It Fits Your Profile */}
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
              <IconCheckCircle />
              Why It Fits Your Profile
            </h3>
            {isEnriching ? (
              <p className="text-gray-700 leading-relaxed">{generatingPhrase}</p>
            ) : whyLines.length > 1 ? (
              <div className="space-y-2">
                {whyLines.map((line, idx) => (
                  <p key={idx} className="text-gray-700 leading-relaxed">{line}</p>
                ))}
              </div>
            ) : (
              <p className="text-gray-700 leading-relaxed">{university.whyItFits || '—'}</p>
            )}
          </section>

          {/* Key Risks */}
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
              <IconAlertTriangle />
              Key Risks
            </h3>
            {isEnriching ? (
              <p className="text-gray-700">{generatingPhrase}</p>
            ) : (
              <ul className="text-gray-700 space-y-1 list-disc list-inside">
                {(university.keyRisks && university.keyRisks.length > 0)
                  ? university.keyRisks.map((risk, idx) => (
                    <li key={idx}>{risk}</li>
                  ))
                  : <li>Review competitiveness and fit with your profile.</li>}
              </ul>
            )}
          </section>

          {/* Cost Analysis */}
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
              <IconDollarSign />
              Cost Analysis
            </h3>
            {isEnriching ? (
              <p className="text-gray-700">{generatingPhrase}</p>
            ) : (
              <>
                <div className="bg-gray-100 rounded-lg p-4 space-y-2">
                  <div className="flex justify-between text-gray-700">
                    <span>Tuition (per year)</span>
                    <span>{currency} {tuition.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-gray-700">
                    <span>Living Costs (per year)</span>
                    <span>{currency} {living.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-gray-200 font-bold text-gray-900">
                    <span>Total (per year)</span>
                    <span>{currency} {total.toLocaleString()}</span>
                  </div>
                </div>
                {costLines.length > 1 ? (
                  <ul className="mt-3 space-y-1 text-sm text-gray-700 list-disc list-inside">
                    {costLines.map((line, idx) => <li key={idx}>{line}</li>)}
                  </ul>
                ) : (
                  <p className="text-sm text-gray-600 italic mt-2">
                    {university.costAnalysis || 'Costs to be confirmed; check the program page.'}
                  </p>
                )}
              </>
            )}
          </section>

          {/* Recommended Next Steps */}
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h3 className="text-lg font-semibold text-gray-900 mb-2 flex items-center gap-2">
              <IconLightbulb />
              Recommended Next Steps
            </h3>
            {isEnriching ? (
              <p className="text-gray-700 leading-relaxed">{generatingPhrase}</p>
            ) : numberedNextSteps ? (
              <ol className="list-decimal list-inside space-y-1 text-gray-700 leading-relaxed">
                {nextStepLines.map((line, idx) => (
                  <li key={idx}>{line.replace(/^\d+[\).:-]\s+/, '')}</li>
                ))}
              </ol>
            ) : nextStepLines.length > 1 ? (
              <ul className="list-disc list-inside space-y-1 text-gray-700 leading-relaxed">
                {nextStepLines.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="text-gray-700 leading-relaxed">
                {university.nextSteps || 'Check program requirements and deadlines; refine your shortlist as needed.'}
              </p>
            )}
          </section>
        </div>

        {/* Footer - actions */}
        <div className="shrink-0 border-t border-gray-100 bg-gray-50 p-5 sm:p-6 space-y-3">
          <button
            type="button"
            onClick={() => {
              if (isLocked && onUnlock) {
                onUnlock(university);
              } else {
                onLock(university);
              }
              onClose();
            }}
            disabled={isUnlocking}
            className={`w-full rounded-lg py-3 font-medium transition-all duration-200 ${isUnlocking ? 'cursor-not-allowed opacity-50' : ''} ${isLocked
              ? 'border-2 border-[#4F46E5]/60 text-[#4F46E5] hover:bg-[#4F46E5]/10 hover:border-[#4F46E5]'
              : 'bg-[#4F46E5] hover:bg-[#4338CA] text-white'
              }`}
          >
            {isUnlocking ? (
              <span className="flex items-center justify-center gap-2">
                <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                Unlocking...
              </span>
            ) : isLocked ? (
              LOCK_BUTTON_LABEL_UNLOCK
            ) : (
              LOCK_BUTTON_LABEL_LOCK
            )}
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={() => {
                onRemove(university);
                onClose();
              }}
              disabled={isRemoving}
              className="w-full rounded-lg py-3 font-medium border border-red-200 text-red-500 hover:bg-red-50 hover:text-red-600 hover:border-red-300 transition-colors disabled:opacity-50"
            >
              {isRemoving ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="inline-block w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  Removing...
                </span>
              ) : (
                'Remove from shortlist'
              )}
            </button>
          )}
        </div>
        </div>
      </div>
    </div>
  );
};

// Lock Warning Modal
const LockWarningModal = ({
  university,
  onConfirm,
  onCancel,
  isLocking,
}: {
  university: University;
  onConfirm: () => void;
  onCancel: () => void;
  isLocking: boolean;
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-gray-900/75" onClick={onCancel} aria-hidden />
      <div className="relative bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
        <div className="flex items-center space-x-3 mb-4">
          <div className="w-12 h-12 bg-amber-100 rounded-lg flex items-center justify-center shrink-0">
            <svg className="w-6 h-6 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-gray-900">Lock University Selection</h3>
        </div>

        <p className="text-gray-700 mb-4">
          You are about to lock <span className="font-semibold text-gray-900">{university.name}</span> as your primary target.
        </p>

        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-6">
          <p className="text-sm text-amber-800">
            <strong>Important:</strong> Lock this university to focus your application workflow and generate university-specific guidance.
            You can unlock later anytime from here.
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isLocking}
            className="flex-1 px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLocking}
            className="flex-1 rounded-lg bg-[#4F46E5] px-4 py-2.5 font-medium text-white transition hover:bg-[#4338CA] disabled:opacity-50"
          >
            {isLocking ? 'Locking...' : 'Confirm Lock'}
          </button>
        </div>
      </div>
    </div>
  );
};

// Unlock Warning Modal (mirrors Lock modal: title, body, warning box, Cancel / Confirm)
const UnlockWarningModal = ({
  university,
  onConfirm,
  onCancel,
  isUnlocking,
}: {
  university: University;
  onConfirm: () => void;
  onCancel: () => void;
  isUnlocking: boolean;
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-gray-900/75" onClick={onCancel} aria-hidden />
      <div className="relative bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
        <div className="flex items-center space-x-3 mb-4">
          <div className="w-12 h-12 bg-amber-100 rounded-lg flex items-center justify-center shrink-0">
            <svg className="w-6 h-6 text-amber-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-gray-900">Unlock University Selection</h3>
        </div>

        <p className="text-gray-700 mb-4">
          You are about to unlock <span className="font-semibold text-gray-900">{university.name}</span>. It will be removed from Active Applications.
        </p>

        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 mb-6">
          <p className="text-sm text-amber-800">
            <strong>Important:</strong> Unlocking removes this university from your active application focus.
            You can lock it again later whenever you want to continue.
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isUnlocking}
            className="flex-1 px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isUnlocking}
            className="flex-1 rounded-lg bg-[#4F46E5] px-4 py-2.5 font-medium text-white transition hover:bg-[#4338CA] disabled:opacity-50"
          >
            {isUnlocking ? 'Unlocking...' : 'Confirm Unlock'}
          </button>
        </div>
      </div>
    </div>
  );
};

const RemoveWarningModal = ({
  university,
  onConfirm,
  onCancel,
  isRemoving,
}: {
  university: University;
  onConfirm: () => void;
  onCancel: () => void;
  isRemoving: boolean;
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-gray-900/75" onClick={onCancel} aria-hidden />
      <div className="relative bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
        <div className="flex items-center space-x-3 mb-4">
          <div className="w-12 h-12 bg-red-100 rounded-lg flex items-center justify-center shrink-0">
            <svg className="w-6 h-6 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3M4 7h16" />
            </svg>
          </div>
          <h3 className="text-xl font-bold text-gray-900">Remove from Shortlist</h3>
        </div>

        <p className="text-gray-700 mb-4">
          Remove <span className="font-semibold text-gray-900">{university.name}</span> from your shortlist?
        </p>

        <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
          <p className="text-sm text-red-800">
            <strong>Important:</strong> This will remove it from your shortlist and any locked/application guidance for this university.
          </p>
        </div>

        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isRemoving}
            className="flex-1 px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isRemoving}
            className="flex-1 rounded-lg bg-red-600 px-4 py-2.5 font-medium text-white transition hover:bg-red-700 disabled:opacity-50"
          >
            {isRemoving ? 'Removing...' : 'Confirm Remove'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ShortlistPage;
