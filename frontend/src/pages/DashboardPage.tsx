import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuthHeaders, getToken } from '../utils/auth';
import { useRecalc, type DashboardDataCache } from '../context/RecalcContext';
import TodoList, { type TodoItem } from '../components/TodoList';
import { Layout } from '../components/layout/Layout';
import { API_BASE } from '../config/api';

interface DashboardData {
  recalculationPending?: boolean;
  user: {
    id: string;
    fullName: string;
    email: string;
  };
  profile: {
    education: {
      level: string;
      degree: string;
      major: string;
      graduationYear: number;
      gpa: number | null;
      gpaScale: string | null;
    };
    target: {
      degree: string;
      field: string;
      intakeYear: number;
      intakeSeason: string | null;
    };
    countries: string[];
    budget: {
      min: number | null;
      max: number | null;
      currency: string;
      fundingType: string;
    };
    englishTest?: string | null;
    englishStatus?: string | null;
    englishScore?: number | null;
    gmatGre?: string | null;
    gmatGreStatus?: string | null;
    gmatGreScore?: number | null;
  };
  profileStrength: {
    academics: 'Strong' | 'Average' | 'Weak';
    exams: 'Not Started' | 'In Progress' | 'Completed';
    sop: 'Not Started' | 'Draft' | 'Ready';
    insights: string[];
    aiEvaluating?: boolean;
    aiEvaluated?: boolean;
  };
  currentStage: {
    stage: number;
    stageName: string;
    description: string;
  };
  stage4Completed?: boolean;
  todos: Array<{
    id: string;
    title: string;
    description: string | null;
    completed: boolean;
    dueDate: string | null;
    createdAt: string;
  }>;
  stats: {
    shortlistedCount: number;
    lockedCount: number;
    todosCount: number;
    completedTodosCount: number;
  };
}

/** Next Step action card content per stage (between Stage Progress bar and Profile Summary). */
const stageActions: Record<number, { title: string; description: string; actions: { label: string; href: string; variant: 'primary' | 'secondary'; icon: 'user' | 'search' | 'bot' | 'list' | 'file' }[] }> = {
  1: {
    title: 'Complete your profile',
    description: 'Add your details to unlock personalized recommendations.',
    actions: [{ label: 'Edit Profile', href: '/profile', variant: 'primary', icon: 'user' }],
  },
  2: {
    title: 'Ready to discover universities?',
    description: 'Choose how you\'d like to find your perfect match.',
    actions: [
      { label: 'Browse Universities', href: '/discover', variant: 'primary', icon: 'search' },
      { label: 'Ask AI Counsellor', href: '/counsellor?from=dashboard', variant: 'secondary', icon: 'bot' },
    ],
  },
  3: {
    title: 'Review your shortlist',
    description: 'Lock your final university choices to proceed.',
    actions: [{ label: 'View University Shortlist', href: '/shortlist', variant: 'primary', icon: 'list' }],
  },
  4: {
    title: 'Time to apply!',
    description: 'Complete your application requirements.',
    actions: [{ label: 'Strategy Workspace', href: '/strategy', variant: 'primary', icon: 'file' }],
  },
};

type StageActionIcon = 'user' | 'search' | 'bot' | 'list' | 'file';

/** Shown when stage 4 (Apply) is completed: all applications submitted. */
const stage4CompletedActions: {
  title: string;
  description: string;
  actions: { label: string; href: string; variant: 'primary' | 'secondary'; icon: StageActionIcon }[];
} = {
  title: 'All applications submitted',
  description: "You've completed your application requirements for all locked universities. You can still open Strategy Workspace to view or edit.",
  actions: [{ label: 'Strategy Workspace', href: '/strategy', variant: 'primary', icon: 'file' }],
};

const stages = [
  { 
    number: 1, 
    name: 'Profile', 
    fullName: 'Building Profile',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
      </svg>
    ),
    color: 'from-blue-500 to-cyan-500' 
  },
  { 
    number: 2, 
    name: 'Discovery', 
    fullName: 'Discovering Universities',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
      </svg>
    ),
    color: 'from-accent-purple to-pink-500' 
  },
  { 
    number: 3, 
    name: 'Finalize', 
    fullName: 'Finalizing Universities',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
      </svg>
    ),
    color: 'from-orange-500 to-red-500' 
  },
  { 
    number: 4, 
    name: 'Apply', 
    fullName: 'Preparing Applications',
    icon: (
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
      </svg>
    ),
    color: 'from-green-500 to-emerald-500' 
  },
];

const DashboardPage = () => {
  const navigate = useNavigate();
  const {
    setDashboardRecalculating,
    dashboardDataCache,
    setDashboardDataCache,
    dashboardInvalidated,
    clearDashboardInvalidated,
    discoverRecommendationsInvalidated,
    discoverRecommendedRecalcDone,
    setDiscoverRecommendedRecalcDone,
    setDiscoverRecommendationsCache,
    clearDiscoverRecommendationsInvalidated,
    profileStrengthFetchInProgress,
    setProfileStrengthFetchInProgress,
  } = useRecalc();
  // When we have valid cache, show it immediately (no loading) like Discover Recommended/Top
  const hasValidCache = !!(dashboardDataCache && !dashboardInvalidated);
  const [data, setData] = useState<DashboardData | null>(() =>
    hasValidCache ? (dashboardDataCache as unknown as DashboardData) : null
  );
  const [loading, setLoading] = useState(() => !hasValidCache);
  const [error, setError] = useState<string | null>(null);
  const [aiEvaluating, setAiEvaluating] = useState(false);
  const [profileTodos, setProfileTodos] = useState<TodoItem[]>(() => {
    if (!hasValidCache || !dashboardDataCache) return [];
    const c = dashboardDataCache as unknown as DashboardData;
    return Array.isArray(c.todos) ? c.todos : [];
  });
  const [profileTodosLoading, setProfileTodosLoading] = useState(false);
  const [todoOverlayOpen, setTodoOverlayOpen] = useState(false);
  const [aiGeneratingProfileTodos, setAiGeneratingProfileTodos] = useState(false);
  const [insightsExpanded, setInsightsExpanded] = useState(false);
  /** Only show top "being updated" banner when we refetched after profile save (dashboard invalidated), not on every load when AI is loading. */
  const [showRecalculationBanner, setShowRecalculationBanner] = useState(false);
  const hasFetchedRef = useRef(false); // Guard against React StrictMode double execution
  const hasRequestedAIEvaluationRef = useRef(false); // Only request profile-strength once per "need" state
  const discoverRecommendedRecalcDoneRef = useRef(discoverRecommendedRecalcDone);
  const discoverRecommendationsInvalidatedRef = useRef(discoverRecommendationsInvalidated);
  discoverRecommendedRecalcDoneRef.current = discoverRecommendedRecalcDone;
  discoverRecommendationsInvalidatedRef.current = discoverRecommendationsInvalidated;

  const fetchProfileTodos = useCallback(async () => {
    try {
      setProfileTodosLoading(true);
      const res = await fetch(`${API_BASE}/dashboard/profile-todos`, { headers: getAuthHeaders() });
      const json = await res.json();
      if (res.ok && json.todos) {
        setProfileTodos(json.todos);
      }
    } catch (e) {
      console.error('Fetch profile todos error:', e);
    } finally {
      setProfileTodosLoading(false);
    }
  }, []);

  useEffect(() => {
    if (data && !loading) fetchProfileTodos();
  }, [data, loading, fetchProfileTodos]);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    if (hasFetchedRef.current) return;
    hasFetchedRef.current = true;

    // Use cache if valid (no profile/stage change since last load)
    if (dashboardDataCache && !dashboardInvalidated) {
      const cached = dashboardDataCache as unknown as DashboardData;
      setData(cached);
      setProfileTodos(Array.isArray(cached.todos) ? cached.todos : []);
      setLoading(false);
      setDashboardRecalculating(!!cached.recalculationPending);
      // Restore banner when coming back: show it if recalculation is still pending
      setShowRecalculationBanner(!!cached.recalculationPending);
      return;
    }

    fetchDashboardData();
  }, [dashboardDataCache, dashboardInvalidated, setDashboardRecalculating]);

  const fetchDashboardData = async () => {
    try {
      // Load dashboard immediately (with rule-based evaluation)
      const response = await fetch(`${API_BASE}/dashboard`, {
        headers: getAuthHeaders(),
      });

      const result = await response.json();

      if (!response.ok) {
        if (result.redirectTo) {
          navigate(result.redirectTo);
          return;
        }
        throw new Error(result.message || 'Failed to load dashboard');
      }

      setData(result);
      setLoading(false);
      setDashboardRecalculating(!!result.recalculationPending);
      setDashboardDataCache(result);
      // Show top "being updated" banner only when we refetched after profile save (dashboard was invalidated) and backend says recalculation pending
      if (result.recalculationPending && dashboardInvalidated) {
        setShowRecalculationBanner(true);
        // Trigger discover recommended fetch in background so banner can hide when both profile strength and discover are done
        fetch(`${API_BASE}/universities/recommended?refresh=1`, { headers: getAuthHeaders() })
          .then((r) => r.json())
          .then((d) => {
            if (d.universities && Array.isArray(d.universities)) {
              setDiscoverRecommendationsCache(d.universities);
              clearDiscoverRecommendationsInvalidated();
            }
          })
          .catch(() => {})
          .finally(() => setDiscoverRecommendedRecalcDone(true));
      }
      // Hide banner only when profile strength is done AND (discover recalc done or discover was not invalidated)
      if (!result.recalculationPending && (discoverRecommendedRecalcDone || !discoverRecommendationsInvalidated)) {
        setShowRecalculationBanner(false);
      }
      clearDashboardInvalidated();

      // If AI evaluation is needed (not cached), the effect will call fetchAIEvaluation once (single gate). Do not call here to avoid double-call.
      if (result.profileStrength?.aiEvaluating && !result.profileStrength?.aiEvaluated) {
        setAiEvaluating(true);
      } else {
        setAiEvaluating(false);
      }

      // Profile todos are loaded separately and AI generation is on-demand via "Generate AI" button
    } catch (err: any) {
      setError(err.message || 'Failed to load dashboard');
      setLoading(false);
    }
  };

  const fetchAIEvaluation = useCallback(async () => {
    try {
      setAiEvaluating(true);
      const response = await fetch(`${API_BASE}/dashboard/profile-strength`, {
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        throw new Error('Failed to fetch AI evaluation');
      }

      const result = await response.json();
      const updatedStrength = result.profileStrength
        ? { ...result.profileStrength, aiEvaluated: true }
        : null;

      // Update profile strength with AI evaluation (so Profile Strength card shows data)
      setData((prevData) => {
        if (!prevData || !updatedStrength) return prevData;
        return {
          ...prevData,
          profileStrength: updatedStrength,
        };
      });
      setDashboardDataCache((prev: DashboardDataCache) => {
        if (!prev || !updatedStrength) return prev;
        return { ...prev, profileStrength: updatedStrength } as DashboardDataCache;
      });
      setDashboardRecalculating(false);
    } catch (err: any) {
      console.error('Failed to fetch AI evaluation:', err);
      // Don't show error to user, just keep rule-based evaluation
    } finally {
      setAiEvaluating(false);
      setProfileStrengthFetchInProgress(false);
    }
  }, [setDashboardDataCache, setProfileStrengthFetchInProgress]);

  // When data has AI evaluation needed, fetch once; context guard prevents duplicate requests when switching pages before cache is filled
  useEffect(() => {
    const need = data?.profileStrength?.aiEvaluating && !data?.profileStrength?.aiEvaluated;
    if (!need) {
      hasRequestedAIEvaluationRef.current = false;
      return;
    }
    if (hasRequestedAIEvaluationRef.current || profileStrengthFetchInProgress) return;
    hasRequestedAIEvaluationRef.current = true;
    setProfileStrengthFetchInProgress(true);
    setAiEvaluating(true);
    fetchAIEvaluation();
  }, [data?.profileStrength?.aiEvaluating, data?.profileStrength?.aiEvaluated, profileStrengthFetchInProgress, setProfileStrengthFetchInProgress, fetchAIEvaluation]);

  // When profile strength is recalculating (e.g. after profile save), poll dashboard until result is ready so the card updates without manual refresh.
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    if (!data?.recalculationPending) return;
    const poll = async () => {
      try {
        const res = await fetch(`${API_BASE}/dashboard`, { headers: getAuthHeaders() });
        const result = await res.json();
        if (!res.ok) return;
        setData(result);
        setDashboardDataCache(result);
        setDashboardRecalculating(!!result.recalculationPending);
        // Hide banner only when both profile strength and discover recalc are done
        if (!result.recalculationPending && (discoverRecommendedRecalcDoneRef.current || !discoverRecommendationsInvalidatedRef.current)) {
          setShowRecalculationBanner(false);
          if (pollIntervalRef.current) {
            clearInterval(pollIntervalRef.current);
            pollIntervalRef.current = null;
          }
        }
        if (result.todos && Array.isArray(result.todos)) {
          setProfileTodos(result.todos);
        }
      } catch {
        // ignore
      }
    };
    pollIntervalRef.current = setInterval(poll, 4000);
    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };
  }, [data?.recalculationPending, discoverRecommendedRecalcDone, discoverRecommendationsInvalidated]);

  const toggleTodo = async (todoId: string, currentStatus: boolean) => {
    try {
      const response = await fetch(`${API_BASE}/dashboard/profile-todos/${todoId}`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ completed: !currentStatus }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Failed to update todo');
      setProfileTodos((prev) =>
        prev.map((t) => (t.id === todoId ? { ...t, completed: !currentStatus } : t))
      );
    } catch (err: any) {
      console.error('Error toggling todo:', err);
      alert(err.message || 'Failed to update todo');
    }
  };

  const addProfileTodo = async (title: string, description: string) => {
    try {
      const res = await fetch(`${API_BASE}/dashboard/profile-todos`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, category: 'General' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to add todo');
      if (json.todo) setProfileTodos((prev) => [json.todo, ...prev]);
    } catch (err: any) {
      console.error('Add profile todo error:', err);
      alert(err.message || 'Failed to add todo');
    }
  };

  const generateAIProfileTodos = async () => {
    try {
      setAiGeneratingProfileTodos(true);
      const res = await fetch(`${API_BASE}/dashboard/profile-todos/generate-ai`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to generate AI todos');
      if (json.todos) setProfileTodos(json.todos);
    } catch (err: any) {
      console.error('Generate AI profile todos error:', err);
      alert(err.message || 'Failed to generate AI todos');
    } finally {
      setAiGeneratingProfileTodos(false);
    }
  };

  const deleteProfileTodo = async (id: string) => {
    try {
      const res = await fetch(`${API_BASE}/dashboard/profile-todos/${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to delete todo');
      setProfileTodos((prev) => prev.filter((t) => t.id !== id));
    } catch (err: any) {
      console.error('Delete profile todo error:', err);
      alert(err.message || 'Failed to delete todo');
    }
  };

  const clearAllPendingTodos = async () => {
    const pendingCount = profileTodos.filter((t) => !t.completed).length;
    if (pendingCount === 0) return;
    if (!confirm(`Clear all ${pendingCount} pending task${pendingCount === 1 ? '' : 's'}? This cannot be undone.`)) return;
    try {
      const res = await fetch(`${API_BASE}/dashboard/profile-todos/clear-pending`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to clear pending todos');
      setProfileTodos((prev) => prev.filter((t) => t.completed));
    } catch (err: any) {
      console.error('Clear pending todos error:', err);
      alert(err?.message || 'Failed to clear pending todos');
    }
  };

  /** Premium status badge: gradient top bar + gradient bg for visual hierarchy */
  const getStrengthStyle = (strength: string) => {
    if (strength === 'Strong' || strength === 'Completed' || strength === 'Ready') {
      return {
        wrapper: 'relative overflow-hidden rounded-xl bg-gradient-to-br from-green-50 to-emerald-50 border border-green-200 p-3 text-center',
        bar: 'absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-green-400 to-emerald-400',
        label: 'text-[10px] text-green-700 uppercase tracking-wider font-medium',
        value: 'text-sm font-bold text-green-800 mt-0.5 block',
      };
    }
    if (strength === 'Average' || strength === 'In Progress' || strength === 'Draft') {
      return {
        wrapper: 'relative overflow-hidden rounded-xl bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200 p-3 text-center',
        bar: 'absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-amber-400 to-orange-400',
        label: 'text-[10px] text-amber-700 uppercase tracking-wider font-medium',
        value: 'text-sm font-bold text-amber-800 mt-0.5 block',
      };
    }
    return {
      wrapper: 'relative overflow-hidden rounded-xl bg-gradient-to-br from-red-50 to-rose-50 border border-red-200 p-3 text-center',
      bar: 'absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-red-400 to-rose-400',
      label: 'text-[10px] text-red-700 uppercase tracking-wider font-medium',
      value: 'text-sm font-bold text-red-800 mt-0.5 block',
    };
  };

  if (loading) {
    return (
      <Layout>
        <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
          <div className="text-center">
            <div className="w-16 h-16 border-4 border-border border-t-primary rounded-full animate-spin mx-auto mb-4" />
            <p className="text-muted-foreground">Loading dashboard...</p>
          </div>
        </div>
      </Layout>
    );
  }

  if (error) {
    return (
      <Layout>
        <div className="min-h-screen bg-background text-foreground flex items-center justify-center">
          <div className="text-center">
            <p className="text-destructive mb-4">{error}</p>
            <button
              onClick={() => navigate('/login')}
              className="px-6 py-3 bg-primary text-primary-foreground rounded-xl font-medium"
            >
              Go to Login
            </button>
          </div>
        </div>
      </Layout>
    );
  }

  if (!data) return null;

  const currentStageNum = data.currentStage.stage;

  const insights = data.profileStrength.insights ?? [];
  const displayedInsights = insightsExpanded ? insights : insights.slice(0, 3);
  const hasMoreInsights = insights.length > 3;

  return (
    <Layout
      user={{ fullName: data.user.fullName, email: data.user.email }}
      access={{ onboardingCompleted: true, lockedCount: data.stats.lockedCount }}
    >
      {/* Premium background – gradient + blur blobs (like landing) */}
      <div className="relative min-h-screen overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-background via-card to-primary/5" aria-hidden />
        <div className="absolute top-10 right-10 w-80 h-80 bg-primary/10 rounded-full blur-3xl pointer-events-none" aria-hidden />
        <div className="absolute bottom-10 left-1/4 w-60 h-60 bg-accent-purple/10 rounded-full blur-3xl pointer-events-none" aria-hidden />

        <div className="relative z-10 max-w-7xl mx-auto px-4 pt-4 pb-4">
          {data.recalculationPending && showRecalculationBanner && (
            <div className="mb-4 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 flex items-center gap-3">
              <div className="h-5 w-5 shrink-0 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              <div>
                <p className="text-sm font-medium text-foreground">Profile strength is being updated.</p>
                <p className="text-xs text-muted-foreground">Check Discover for new recommendations. For tasks, open the To-Do list and click Generate AI if needed (10 per click).</p>
              </div>
              <a href="/discover" className="ml-auto text-sm font-medium text-primary hover:underline shrink-0">Discover →</a>
            </div>
          )}
          {/* Stage Progress – track behind pills for visual continuity */}
          <div className="mb-4 rounded-2xl border border-border/80 bg-card/80 backdrop-blur-sm p-4 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Current Stage</h2>
                <p className="text-sm text-muted-foreground mt-0.5">{data.currentStage.description}</p>
              </div>
              <div className="text-right">
                <span className="text-xs text-muted-foreground uppercase tracking-wide">Stage</span>
                <p className="text-2xl font-bold bg-gradient-to-r from-primary to-accent-purple bg-clip-text text-transparent">{currentStageNum}/4</p>
              </div>
            </div>

            <div className="relative flex items-center justify-between">
              {/* Full-width track bar behind pills */}
              <div className="absolute top-1/2 left-0 right-0 h-1 -translate-y-1/2 bg-muted rounded-full" aria-hidden />
              {/* Gradient-filled progress on top of track */}
              <div
                className="absolute top-1/2 left-0 h-1 -translate-y-1/2 bg-gradient-to-r from-primary to-accent-purple rounded-full transition-all duration-500"
                style={{
                  width: currentStageNum === 1 ? '0%' : `${((currentStageNum - 1) / 3) * 100}%`,
                }}
                aria-hidden
              />
              {/* Pills as milestone markers above track */}
              {stages.map((stage) => {
                const isCurrent = stage.number === currentStageNum;
                const isCompleted = stage.number < currentStageNum || (stage.number === 4 && !!data.stage4Completed);
                return (
                  <div
                    key={stage.number}
                    className={`
                      relative z-10 flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-medium transition-all flex-shrink-0
                      ${isCompleted
                        ? 'bg-gradient-to-r from-primary to-accent-purple text-primary-foreground shadow-md shadow-primary/20'
                        : isCurrent
                        ? 'bg-card border-2 border-primary text-primary shadow-md animate-pulse-subtle'
                        : 'bg-muted text-muted-foreground border border-border'
                      }
                    `}
                  >
                    {isCompleted ? (
                      <svg className="h-4 w-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    ) : (
                      <span className="[&>svg]:h-4 [&>svg]:w-4 flex-shrink-0">{stage.icon}</span>
                    )}
                    <span className="hidden sm:inline">{stage.name}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Next Step action card – full width, contextual to current stage */}
          {stageActions[currentStageNum] && (
            <div className="mb-4 w-full rounded-2xl border border-primary/20 bg-gradient-to-r from-primary/10 to-accent-purple/10 p-4 shadow-sm">
              <h3 className="text-lg font-semibold text-foreground mb-0.5">
                {currentStageNum === 4 && data.stage4Completed
                  ? stage4CompletedActions.title
                  : stageActions[currentStageNum].title}
              </h3>
              <p className="text-sm text-muted-foreground mb-3">
                {currentStageNum === 4 && data.stage4Completed
                  ? stage4CompletedActions.description
                  : stageActions[currentStageNum].description}
              </p>
              <div className="flex flex-wrap gap-2">
                {(currentStageNum === 4 && data.stage4Completed ? stage4CompletedActions.actions : stageActions[currentStageNum].actions).map((action) => {
                  const isPrimary = action.variant === 'primary';
                  const iconMap = {
                    user: (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                      </svg>
                    ),
                    search: (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                    ),
                    bot: (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                      </svg>
                    ),
                    list: (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                      </svg>
                    ),
                    file: (
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                      </svg>
                    ),
                  };
                  return (
                    <button
                      key={action.href}
                      type="button"
                      onClick={() => navigate(action.href)}
                      className={`
                        inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-200
                        ${isPrimary
                          ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/20 hover:bg-primary/90 hover:shadow-md'
                          : 'bg-card border border-border text-foreground hover:border-primary/30 hover:bg-primary/5 hover:shadow-sm'
                        }
                      `}
                    >
                      <span className={isPrimary ? 'text-primary-foreground' : 'text-primary'}>{iconMap[action.icon]}</span>
                      {action.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Two-column grid – items-stretch so Profile Summary and Strength card bottoms align */}
          <div className="grid lg:grid-cols-12 gap-5 items-stretch">
            {/* Left – Profile Summary (stretches to match right column height) */}
            <div className="lg:col-span-8 flex flex-col min-h-0">
              <div className="rounded-2xl border border-border/80 bg-card/80 backdrop-blur-sm p-5 shadow-sm flex-1 flex flex-col min-h-0">
                <div className="flex items-center gap-3 mb-5">
                  <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-primary to-accent-purple flex items-center justify-center shadow-md shadow-primary/20">
                    <svg className="h-5 w-5 text-primary-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                  </div>
                  <h2 className="text-lg font-semibold text-foreground">Profile Summary</h2>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-border bg-muted/50 p-4 hover:border-primary/30 hover:shadow-sm transition-all duration-200">
                  <div className="flex items-center gap-2 mb-3">
                    <svg className="h-4 w-4 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                    </svg>
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Education</span>
                  </div>
                  <p className="text-xl font-bold text-foreground">{data.profile.education.degree}</p>
                  <p className="text-sm text-muted-foreground">{data.profile.education.major}</p>
                  <p className="text-xs text-muted-foreground mt-1">Graduating {data.profile.education.graduationYear}</p>
                  {data.profile.education.gpa != null && data.profile.education.gpa > 0 && (
                    <span className="inline-flex mt-2 px-2.5 py-1 rounded-full bg-green-100 text-green-800 text-xs font-medium">
                      GPA: {data.profile.education.gpa} / {data.profile.education.gpaScale}
                    </span>
                  )}
                  {(data.profile.englishStatus === 'Completed' && data.profile.englishScore != null) || (data.profile.gmatGreStatus === 'Completed' && data.profile.gmatGreScore != null) ? (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {data.profile.englishStatus === 'Completed' && data.profile.englishScore != null && (
                        <span className="inline-flex px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-xs font-medium">
                          {data.profile.englishTest || 'English'}: {data.profile.englishScore}
                        </span>
                      )}
                      {data.profile.gmatGreStatus === 'Completed' && data.profile.gmatGreScore != null && (
                        <span className="inline-flex px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-xs font-medium">
                          {data.profile.gmatGre || 'GRE/GMAT'}: {data.profile.gmatGreScore}
                        </span>
                      )}
                    </div>
                  ) : null}
                </div>

                <div className="rounded-xl border border-border bg-muted/50 p-4 hover:border-primary/30 hover:shadow-sm transition-all duration-200">
                  <div className="flex items-center gap-2 mb-3">
                    <svg className="h-4 w-4 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Target Intake</span>
                  </div>
                  <p className="text-xl font-bold text-foreground">
                    {data.profile.target.intakeSeason} {data.profile.target.intakeYear}
                  </p>
                  <p className="text-sm text-muted-foreground">{data.profile.target.degree}</p>
                  <p className="text-xs text-muted-foreground">{data.profile.target.field}</p>
                </div>

                <div className="rounded-xl border border-border bg-muted/50 p-4 hover:border-primary/30 hover:shadow-sm transition-all duration-200">
                  <div className="flex items-center gap-2 mb-3">
                    <svg className="h-4 w-4 text-muted-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Countries</span>
                  </div>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {data.profile.countries.map((country) => (
                      <span
                        key={country}
                        className="px-2.5 py-1 rounded-lg border border-border bg-card text-xs font-medium text-foreground"
                      >
                        {country}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 hover:border-primary/30 hover:shadow-sm transition-all duration-200">
                  <div className="flex items-center gap-2 mb-3">
                    <svg className="h-4 w-4 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-xs font-medium text-primary uppercase tracking-wide">Budget</span>
                  </div>
                  {data.profile.budget.min != null && data.profile.budget.max != null ? (
                    <>
                      <p className="text-xl font-bold text-foreground">
                        ${(data.profile.budget.min / 1000).toFixed(0)}k – ${(data.profile.budget.max / 1000).toFixed(0)}k
                      </p>
                      <p className="text-sm text-muted-foreground">per year</p>
                      <span className="inline-flex mt-2 px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 text-xs font-medium">
                        {data.profile.budget.fundingType}
                      </span>
                    </>
                  ) : (
                    <p className="text-sm text-foreground">Not specified</p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right Column – To-Do + Profile Strength (flex-1 on Strength so column height matches row) */}
          <div className="lg:col-span-4 flex flex-col gap-4 min-h-0">
            <button
              type="button"
              onClick={() => setTodoOverlayOpen(true)}
              className="w-full rounded-2xl border border-border/80 bg-card/80 backdrop-blur-sm p-5 shadow-sm hover:bg-muted/50 hover:border-primary/20 hover:shadow-sm transition-all duration-200 text-left sticky top-20 group"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-xl bg-primary/10 flex items-center justify-center">
                    <svg className="h-5 w-5 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-foreground">To-Do List</h3>
                    <p className="text-sm text-muted-foreground">Profile tasks – Click to open</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-1 rounded-full bg-gradient-to-r from-primary to-accent-purple text-primary-foreground text-sm font-medium shadow-sm">
                    {profileTodos.filter((t) => t.completed).length}/{profileTodos.length}
                  </span>
                  <svg className="h-5 w-5 text-muted-foreground group-hover:text-foreground transition" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </div>
              </div>
              <div className="w-full h-2 bg-muted rounded-full mt-4">
                <div
                  className="h-2 bg-green-600 rounded-full transition-all duration-500"
                  style={{ width: `${profileTodos.length > 0 ? (profileTodos.filter((t) => t.completed).length / profileTodos.length) * 100 : 0}%` }}
                />
              </div>
            </button>

            <div className="rounded-2xl border border-border/80 bg-card/80 backdrop-blur-sm overflow-hidden shadow-sm flex-1 flex flex-col min-h-0">
              <div className="px-5 py-4 border-b border-border flex items-center justify-between flex-shrink-0">
                <div className="flex items-center gap-3">
                  <div className="h-9 w-9 rounded-xl bg-green-100 flex items-center justify-center">
                    <svg className="h-5 w-5 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-foreground">Profile Strength</h3>
                    <p className="text-sm text-muted-foreground">Powered by Amazon Bedrock</p>
                  </div>
                </div>
                {(aiEvaluating || (data.profileStrength.aiEvaluating && !data.profileStrength.aiEvaluated)) && (
                  <span className="text-xs font-medium text-primary flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse" />
                    Evaluating
                  </span>
                )}
              </div>
              <div className="p-5 flex-1 min-h-0 flex flex-col">
                {(aiEvaluating || (data.profileStrength.aiEvaluating && !data.profileStrength.aiEvaluated)) ? (
                  <div className="flex items-center justify-center py-6">
                    <div className="w-6 h-6 border-2 border-border border-t-primary rounded-full animate-spin" />
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-3 mb-4 flex-shrink-0">
                      {(['academics', 'exams', 'sop'] as const).map((key) => {
                        const strength = data.profileStrength[key];
                        const style = getStrengthStyle(strength);
                        return (
                          <div key={key} className={style.wrapper}>
                            <div className={style.bar} aria-hidden />
                            <span className={style.label}>
                              {key === 'academics' ? 'Academics' : key === 'exams' ? 'Exams' : 'SOP'}
                            </span>
                            <span className={style.value}>{strength}</span>
                          </div>
                        );
                      })}
                    </div>
                    {insights.length > 0 && (
                      <div className="flex-1 min-h-0">
                        <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">AI Insights</h4>
                        <ul className="space-y-2">
                          {displayedInsights.map((insight, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="h-1.5 w-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0" />
                              <span className="text-sm text-foreground leading-tight">{insight}</span>
                            </li>
                          ))}
                        </ul>
                        {hasMoreInsights && (
                          <button
                            type="button"
                            onClick={() => setInsightsExpanded(!insightsExpanded)}
                            className="text-xs text-primary font-medium mt-2 hover:underline focus:outline-none focus:ring-2 focus:ring-primary/20 rounded transition"
                          >
                            {insightsExpanded ? 'Show less' : `+${insights.length - 3} more insights`}
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* To-Do List modal */}
          {todoOverlayOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/50">
              <div className="rounded-2xl bg-white shadow-2xl w-full max-w-4xl h-[88vh] flex flex-col overflow-hidden border border-gray-200">
                <div className="shrink-0 flex items-center justify-between px-8 py-6 border-b border-gray-200">
                  <h2 className="text-2xl font-bold text-gray-900">To-Do List</h2>
                  <button
                    type="button"
                    onClick={() => setTodoOverlayOpen(false)}
                    className="p-2 rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors"
                    aria-label="Close"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
                  <TodoList
                    title="Profile tasks"
                    type="profile"
                    todos={profileTodos.map((t) => ({
                      id: t.id,
                      title: t.title,
                      description: t.description,
                      completed: t.completed,
                      isAiGenerated: t.isAiGenerated,
                      category: t.category,
                      createdAt: t.createdAt,
                    }))}
                    onToggle={toggleTodo}
                    onAdd={addProfileTodo}
                    onDelete={deleteProfileTodo}
                    onClearAllPending={clearAllPendingTodos}
                    isExpanded={true}
                    onToggleExpand={() => {}}
                    loading={profileTodosLoading}
                    loadingMessage={data.recalculationPending ? 'Updating profile strength...' : undefined}
                    onGenerateAI={generateAIProfileTodos}
                    generatingAI={aiGeneratingProfileTodos}
                    inOverlay
                  />
                </div>
              </div>
            </div>
          )}
        </div>
        </div>
      </div>
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 6px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: hsl(var(--muted));
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: hsl(var(--border));
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: hsl(var(--muted-foreground) / 0.4);
        }
      `}</style>
    </Layout>
  );
};

export default DashboardPage;
