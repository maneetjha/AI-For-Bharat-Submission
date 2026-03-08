import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getAuthHeaders, getToken } from '../utils/auth';
import TodoList, { type TodoItem } from '../components/TodoList';
import { Layout } from '../components/layout/Layout';
import { API_BASE } from '../config/api';

type LockedUniversity = {
  universityId: string;
  universityName: string;
  country: string;
  category: 'Dream' | 'Target' | 'Safe' | string;
  fitScore: number;
  lockedAt: string;
};

const toStrategyBullets = (text: string): string[] => {
  const raw = String(text || '').trim();
  if (!raw) return [];
  if (raw.includes('\n')) {
    const fromLines = raw
      .split('\n')
      .map((line) => line.replace(/^\s*[-*\d.)]+\s*/, '').trim())
      .filter(Boolean);
    if (fromLines.length > 0) return fromLines;
  }
  return raw
    .split(/(?<=[.!?])\s+/)
    .map((line) => line.trim())
    .filter(Boolean);
};

export default function StrategyPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselect = searchParams.get('u') || '';
  const APP_HUB_ACTIVE_KEY = 'application-hub:active-university-id';

  const [locked, setLocked] = useState<LockedUniversity[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<string>('');
  const [strategy, setStrategy] = useState<string>('');
  const [requiredDocuments, setRequiredDocuments] = useState<string[]>([]);
  const [timeline, setTimeline] = useState<Array<{ milestone: string; timeframe: string; description: string }>>([]);
  const [strategyLoading, setStrategyLoading] = useState(false);
  const [strategyRefreshing, setStrategyRefreshing] = useState(false);
  const [unlocking, setUnlocking] = useState<string | null>(null);
  const [taskUniversityId, setTaskUniversityId] = useState<string>('');
  const [appTasks, setAppTasks] = useState<TodoItem[]>([]);
  const [appTasksLoading, setAppTasksLoading] = useState(false);
  const [appTasksGeneratingAI, setAppTasksGeneratingAI] = useState(false);
  const [tasksOverlayOpen, setTasksOverlayOpen] = useState(false);
  const [focusedHubUniversityId, setFocusedHubUniversityId] = useState<string>('');
  const [unlockFocusModalOpen, setUnlockFocusModalOpen] = useState(false);

  const fetchAppTasks = useCallback(async (universityId: string) => {
    if (!universityId) {
      setAppTasks([]);
      return;
    }
    try {
      setAppTasksLoading(true);
      const res = await fetch(`${API_BASE}/strategy/${universityId}/tasks`, { headers: getAuthHeaders() });
      const json = await res.json();
      if (res.ok && json.tasks) {
        setAppTasks(
          json.tasks.map((t: any) => ({
            id: t.id,
            title: t.title,
            description: t.description ?? null,
            completed: t.completed,
            isAiGenerated: t.isAiGenerated,
            category: t.category,
          }))
        );
      } else {
        setAppTasks([]);
      }
    } catch (e) {
      console.error('Fetch app tasks error:', e);
      setAppTasks([]);
    } finally {
      setAppTasksLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selected) setTaskUniversityId(selected);
  }, [selected]);

  // When tasks overlay opens, ensure a university is selected for the sidebar
  useEffect(() => {
    if (tasksOverlayOpen && locked.length > 0 && !taskUniversityId) {
      setTaskUniversityId(selected || locked[0].universityId);
    }
  }, [tasksOverlayOpen, locked, selected, taskUniversityId]);

  useEffect(() => {
    if (taskUniversityId) fetchAppTasks(taskUniversityId);
    else setAppTasks([]);
  }, [taskUniversityId, fetchAppTasks]);

  useEffect(() => {
    try {
      setFocusedHubUniversityId(localStorage.getItem(APP_HUB_ACTIVE_KEY) || '');
    } catch {
      setFocusedHubUniversityId('');
    }
  }, []);

  const toggleAppTask = async (taskId: string, completed: boolean) => {
    try {
      const res = await fetch(`${API_BASE}/strategy/tasks/${taskId}`, {
        method: 'PATCH',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ completed: !completed }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to update task');
      setAppTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, completed: !completed } : t)));
    } catch (err: any) {
      console.error('Toggle app task error:', err);
      alert(err.message || 'Failed to update task');
    }
  };

  const addAppTask = async (title: string, description: string) => {
    if (!taskUniversityId) return;
    try {
      const res = await fetch(`${API_BASE}/strategy/${taskUniversityId}/tasks`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, category: 'Other', priority: 'Medium' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to add task');
      if (json.task) setAppTasks((prev) => [json.task, ...prev]);
    } catch (err: any) {
      console.error('Add app task error:', err);
      alert(err.message || 'Failed to add task');
    }
  };

  const generateAIAppTasks = async () => {
    if (!taskUniversityId) return;
    try {
      setAppTasksGeneratingAI(true);
      const res = await fetch(`${API_BASE}/strategy/${taskUniversityId}/tasks/generate-ai`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to generate AI tasks');
      if (json.tasks) setAppTasks(json.tasks);
    } catch (err: any) {
      console.error('Generate AI app tasks error:', err);
      alert(err.message || 'Failed to generate AI tasks');
    } finally {
      setAppTasksGeneratingAI(false);
    }
  };

  const deleteAppTask = async (taskId: string) => {
    try {
      const res = await fetch(`${API_BASE}/strategy/tasks/${taskId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to delete task');
      setAppTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch (err: any) {
      console.error('Delete app task error:', err);
      alert(err.message || 'Failed to delete task');
    }
  };

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    const load = async () => {
      try {
        setLoading(true);
        const res = await fetch(`${API_BASE}/strategy/locked`, {
          headers: getAuthHeaders(),
        });
        const json = await res.json();
        const list: LockedUniversity[] = json.lockedUniversities || [];
        setLocked(list);
        if (list.length === 0) {
          setSelected('');
        } else {
          const initial = preselect && list.find((l) => l.universityId === preselect) ? preselect : list[0].universityId;
          setSelected(initial);
        }
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [navigate, preselect]);

  const selectedUni = useMemo(() => locked.find((l) => l.universityId === selected) || null, [locked, selected]);
  const canAccess = locked.length >= 1;
  const isSelectedLocked = selectedUni !== null;

  // Load application guidance (strategy) when a locked university is selected — cached per uni in DB
  const loadStrategy = useCallback(async () => {
    if (!selected || !isSelectedLocked) return;
    setStrategyLoading(true);
    try {
      const res = await fetch(`${API_BASE}/strategy/${selected}/strategy`, {
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (res.ok) {
        setStrategy(json.strategy || '');
        setRequiredDocuments(json.requiredDocuments || []);
        setTimeline(json.timeline || []);
      }
    } finally {
      setStrategyLoading(false);
    }
  }, [selected, isSelectedLocked]);

  useEffect(() => {
    loadStrategy();
  }, [loadStrategy]);

  // Refresh: force regenerate required documents + timeline from AI (e.g. if something unexpected happened)
  const refreshStrategy = useCallback(async () => {
    if (!selected || !isSelectedLocked) return;
    setStrategyRefreshing(true);
    try {
      const res = await fetch(`${API_BASE}/strategy/${selected}/strategy/refresh`, {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || 'Failed to refresh');
      setStrategy(json.strategy || '');
      setRequiredDocuments(json.requiredDocuments || []);
      setTimeline(json.timeline || []);
    } catch (err: any) {
      console.error('Refresh strategy error:', err);
      alert(err.message || 'Failed to refresh strategy. Please try again.');
    } finally {
      setStrategyRefreshing(false);
    }
  }, [selected, isSelectedLocked]);

  const handleUnlock = async (universityId: string, universityName: string) => {
    if (!confirm(`Are you sure you want to unlock ${universityName}? This will remove cached application guidance for this university.`)) {
      return;
    }

    setUnlocking(universityId);
    try {
      const res = await fetch(`${API_BASE}/strategy/unlock`, {
        method: 'POST',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ universityId }),
      });

      if (!res.ok) throw new Error('Failed to unlock');

      setLocked((prev) => prev.filter((u) => u.universityId !== universityId));

      if (selected === universityId) {
        const remaining = locked.filter((u) => u.universityId !== universityId);
        setSelected(remaining.length > 0 ? remaining[0].universityId : '');
      }
      if (focusedHubUniversityId === universityId) {
        try {
          localStorage.removeItem(APP_HUB_ACTIVE_KEY);
        } catch {
          // ignore
        }
        setFocusedHubUniversityId('');
      }
    } catch (error) {
      alert('Failed to unlock university. Please try again.');
    } finally {
      setUnlocking(null);
    }
  };

  const lockForApplicationHub = useCallback((universityId: string) => {
    if (!universityId) return;
    try {
      localStorage.setItem(APP_HUB_ACTIVE_KEY, universityId);
      setFocusedHubUniversityId(universityId);
    } catch {
      // ignore
    }
  }, []);

  const unlockApplicationHubFocus = useCallback(() => {
    try {
      localStorage.removeItem(APP_HUB_ACTIVE_KEY);
      setFocusedHubUniversityId('');
      setUnlockFocusModalOpen(false);
    } catch {
      // ignore
    }
  }, []);

  if (loading) {
    return (
      <Layout>
        <main className="min-h-screen bg-gradient-to-br from-blue-50 via-purple-50 to-blue-100 bg-fixed flex items-center justify-center">
          <div className="text-center">
            <div className="mx-auto h-12 w-12 animate-spin rounded-full border-4 border-[#4F46E5] border-t-transparent" />
            <p className="mt-4 text-gray-600 text-lg">Loading Strategy Workspace...</p>
          </div>
        </main>
      </Layout>
    );
  }

  if (!canAccess) {
    return (
      <Layout>
        <main className="min-h-screen bg-gradient-to-br from-blue-50 via-purple-50 to-blue-100 bg-fixed flex items-center justify-center p-6">
          <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-xl max-w-md w-full text-center">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-2xl bg-[#4F46E5]/10">
              <svg className="h-10 w-10 text-[#4F46E5]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-3">Lock one university to unlock Application Guidance</h2>
            <p className="text-gray-600 mb-8">
              Once you lock a university, we'll generate required documents, a high-level timeline (based on your intake), and application strategy—all cached for future visits.
            </p>
            <button
              type="button"
              onClick={() => navigate('/shortlist')}
              className="rounded-lg bg-blue-600 px-8 py-4 text-lg font-semibold text-white shadow-md hover:bg-blue-700 transition-colors"
            >
              Go lock a university
            </button>
          </div>
        </main>
      </Layout>
    );
  }

  const handleStartApplication = () => {
    if (!selected || !selectedUni) return;
    if (!focusedHubUniversityId) {
      alert('Lock one university for Application Hub first.');
      return;
    }
    if (focusedHubUniversityId !== selected) {
      const focusedName = focusedHubUniversity?.universityName || 'another university';
      alert(`Application Hub is focused on ${focusedName}. Unlock focus first to switch.`);
      return;
    }
    navigate('/applications');
  };

  const hasAppTasksForSelected = selected ? (appTasks.length > 0 && taskUniversityId === selected) : false;
  const isSelectedFocusedForHub = selected ? focusedHubUniversityId === selected : false;
  const focusedHubUniversity = locked.find((u) => u.universityId === focusedHubUniversityId) || null;

  return (
    <Layout>
      <main className="min-h-screen bg-gradient-to-br from-blue-50 via-purple-50 to-blue-100 bg-fixed">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
          {/* Header */}
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold text-gray-900">Strategy Workspace</h1>
              <p className="text-gray-600 mt-1">Application guidance for your locked universities</p>
            </div>
            <button
              type="button"
              onClick={() => setTasksOverlayOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 transition-colors"
            >
              <svg className="h-5 w-5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
              Application Tasks
              {locked.length > 0 && (
                <span className="rounded-full bg-[#4F46E5] px-2.5 py-0.5 text-xs font-semibold text-white">{locked.length}</span>
              )}
            </button>
          </div>

          {/* Top lock bar: shortlist-style quick context */}
          <div className="mb-6 w-full rounded-xl border-l-4 border-green-500 bg-emerald-50 p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-semibold text-gray-900">Application Hub Focus Lock</h2>
                <p className="text-sm text-gray-600 mt-0.5">
                  {focusedHubUniversity
                    ? <>Focused university: <span className="font-semibold text-gray-900">{focusedHubUniversity.universityName}</span></>
                    : 'No university focused yet. Select one in the left panel and lock it.'}
                </p>
              </div>
              {focusedHubUniversityId ? (
                <button
                  type="button"
                  onClick={() => setUnlockFocusModalOpen(true)}
                  className="shrink-0 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-100 transition-colors"
                >
                  Unlock Application Hub Focus
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col lg:flex-row gap-6">
            {/* Left Sidebar - Active Applications: 340px, more padding and breathing room */}
            <div className="w-full lg:w-[340px] flex-shrink-0">
              <div className="sticky top-24 rounded-xl border border-gray-100 bg-white p-6 shadow-xl">
                <h2 className="text-sm font-bold uppercase tracking-wider text-blue-600 pb-4 mb-4 border-b border-gray-200">
                  Active Applications
                </h2>
                <div className="space-y-5">
                  {locked.map((u) => (
                    <div
                      key={u.universityId}
                      className={`group relative rounded-xl border transition-all duration-200 ${u.universityId === selected
                        ? 'bg-blue-50 border-l-4 border-l-blue-600 border border-gray-200 shadow-md'
                        : 'bg-white border border-gray-200 hover:bg-gray-50'
                        }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelected(u.universityId)}
                        className="w-full text-left p-5 pr-12 leading-relaxed"
                      >
                        <p className="text-lg font-bold text-gray-900 mb-3">{u.universityName}</p>
                        <p className="text-sm text-gray-600 mb-2">{u.country}</p>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-sm px-2 py-0.5 rounded-full font-medium ${u.category === 'Dream' ? 'bg-blue-100 text-blue-700' : u.category === 'Target' ? 'bg-purple-100 text-purple-700' : 'bg-green-100 text-green-700'}`}>
                            {u.category}
                          </span>
                          <span className="text-sm text-gray-500">Fit {u.fitScore}%</span>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleUnlock(u.universityId, u.universityName)}
                        disabled={unlocking === u.universityId}
                        className="absolute top-4 right-4 p-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-50 text-red-600"
                        title="Unlock university"
                      >
                        {unlocking === u.universityId ? (
                          <div className="w-4 h-4 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Main: Application Guidance */}
            <div className="flex-1 min-w-0 space-y-6">
              {/* University Header + Start Application (Option 1: top right) */}
              {selectedUni && (
                <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-lg">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div>
                      <h2 className="text-2xl font-bold text-gray-900 mb-2">{selectedUni.universityName}</h2>
                      <div className="flex items-center gap-3 flex-wrap">
                        <span className="text-sm text-gray-600">{selectedUni.country}</span>
                        <span className={`rounded-full px-3 py-1 text-sm font-medium ${selectedUni.category === 'Dream' ? 'bg-blue-100 text-blue-700' : selectedUni.category === 'Target' ? 'bg-purple-100 text-purple-700' : 'bg-green-100 text-green-700'}`}>
                          {selectedUni.category}
                        </span>
                        <span className="text-sm text-gray-600">Fit Score: <span className="font-semibold text-gray-900">{selectedUni.fitScore}%</span></span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleStartApplication}
                      disabled={!isSelectedFocusedForHub}
                      className={`shrink-0 inline-flex items-center gap-2 rounded-lg px-6 py-3 font-medium shadow-md transition-colors ${
                        isSelectedFocusedForHub
                          ? 'bg-blue-600 text-white hover:bg-blue-700'
                          : 'bg-gray-100 text-gray-500 cursor-not-allowed shadow-none'
                      }`}
                    >
                      {!focusedHubUniversityId
                        ? 'Lock university to continue'
                        : isSelectedFocusedForHub
                          ? (hasAppTasksForSelected ? 'Continue Application' : 'Start Application')
                          : 'Focused on another university'}
                      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                      </svg>
                    </button>
                    {!focusedHubUniversityId && (
                      <button
                        type="button"
                        onClick={() => selected && lockForApplicationHub(selected)}
                        className="shrink-0 inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm font-medium text-indigo-700 hover:bg-indigo-100 transition-colors"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                        </svg>
                        Lock for Application Hub
                      </button>
                    )}
                  </div>
                  <p className="mt-3 text-xs text-gray-500">
                    Lock from this selected university card. Unlock is available only from the top lock bar.
                  </p>
                </div>
              )}

              {!isSelectedLocked && (
                <div className="rounded-xl border border-gray-200 bg-white p-8 text-center shadow-lg">
                  <p className="text-sm text-gray-600">Select a locked university from the sidebar to view Application Guidance.</p>
                </div>
              )}

              {isSelectedLocked && (
                <>
                  {strategyLoading ? (
                    <>
                      {/* Required Documents loading skeleton */}
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-lg">
                        <h4 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                          <svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                          Required Documents
                        </h4>
                        <div className="space-y-3 animate-pulse">
                          {[1, 2, 3, 4, 5].map((i) => (
                            <div key={i} className="h-4 bg-gray-200 rounded w-full" />
                          ))}
                        </div>
                      </div>
                      {/* Timeline loading skeleton */}
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-lg">
                        <h4 className="text-lg font-bold text-gray-900 mb-5 flex items-center gap-2">
                          <svg className="w-6 h-6 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          High-level Timeline
                        </h4>
                        <div className="space-y-4 animate-pulse">
                          {[1, 2, 3, 4].map((i) => (
                            <div key={i} className="h-16 bg-gray-200 rounded w-full" />
                          ))}
                        </div>
                      </div>
                      {/* Application Strategy loading skeleton */}
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-lg">
                        <h4 className="text-xl font-bold text-gray-900 mb-4">Application Strategy</h4>
                        <div className="rounded-lg bg-gray-100 p-6 animate-pulse space-y-3">
                          <div className="h-4 bg-gray-200 rounded w-full" />
                          <div className="h-4 bg-gray-200 rounded w-3/4" />
                          <div className="h-4 bg-gray-200 rounded w-5/6" />
                        </div>
                        <p className="text-sm text-gray-500 italic mt-4">Creating application strategy...</p>
                      </div>
                    </>
                  ) : (
                    <div className="space-y-6">
                      {/* Refresh button: regenerate required documents + timeline from AI */}
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={refreshStrategy}
                          disabled={strategyRefreshing}
                          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          {strategyRefreshing ? (
                            <>
                              <span className="w-4 h-4 border-2 border-[#4F46E5] border-t-transparent rounded-full animate-spin" />
                              Refreshing...
                            </>
                          ) : (
                            <>
                              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                              </svg>
                              Refresh documents & timeline
                            </>
                          )}
                        </button>
                      </div>

                      {/* Required Documents */}
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-lg">
                        <h4 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                          <svg className="w-6 h-6 text-[#4F46E5]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                          </svg>
                          Required Documents
                        </h4>
                        {requiredDocuments.length > 0 ? (
                          <ul className="space-y-2 ml-8 list-disc text-gray-700">
                            {requiredDocuments.map((doc, idx) => (
                              <li key={idx} className="text-sm">{doc}</li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-sm text-gray-500">No required documents listed yet.</p>
                        )}
                      </div>

                      {/* High-level Timeline + Submit application milestone */}
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-lg">
                        <h4 className="text-lg font-bold text-gray-900 mb-5 flex items-center gap-2">
                          <svg className="w-6 h-6 text-[#4F46E5]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                          </svg>
                          High-level Timeline
                        </h4>
                        <div className="ml-2 space-y-5">
                          {timeline.map((item, idx) => (
                            <div key={idx} className="flex items-start gap-4">
                              <div className="w-3 h-3 rounded-full bg-[#4F46E5] mt-2 shrink-0" />
                              <div className="flex-1 pb-4 border-b border-gray-100 last:border-0">
                                <p className="font-semibold text-gray-900 mb-1">{item.milestone}</p>
                                <p className="text-sm font-medium text-[#4F46E5] mb-1">{item.timeframe}</p>
                                {item.description && <p className="text-sm text-gray-600">{item.description}</p>}
                              </div>
                            </div>
                          ))}
                          {/* Submit application section (always at end) */}
                          <div className="flex items-start gap-4">
                            <div className="w-3 h-3 rounded-full bg-[#4F46E5] mt-2 shrink-0" />
                            <div className="flex-1">
                              <p className="font-semibold text-gray-900 mb-1">Submit application</p>
                              <p className="text-sm font-medium text-[#4F46E5] mb-1">2–4 weeks before deadline</p>
                              <p className="text-sm text-gray-600">Complete online application and submit all documents.</p>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Application Strategy */}
                      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-lg">
                        <h4 className="text-xl font-bold text-gray-900 mb-4">Application Strategy</h4>
                        <div className="rounded-lg bg-gray-100 p-6 text-gray-700 leading-relaxed">
                          {strategy ? (
                            <ul className="list-disc list-outside pl-5 space-y-2 text-sm">
                              {toStrategyBullets(strategy).map((point, idx) => (
                                <li key={`${idx}-${point.slice(0, 24)}`}>{point}</li>
                              ))}
                            </ul>
                          ) : (
                            <p className="text-sm text-gray-500">No strategy text yet.</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Application Tasks modal: render in portal so it centers in viewport (not affected by main's transform) */}
      {tasksOverlayOpen &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6 bg-black/50">
            <div className="flex h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-gray-200">
              <div className="shrink-0 flex items-center justify-between px-8 py-6 border-b border-gray-200">
                <h2 className="text-2xl font-bold text-gray-900">Application Tasks</h2>
                <button
                  type="button"
                  onClick={() => setTasksOverlayOpen(false)}
                  className="p-2 rounded-full text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors"
                  aria-label="Close"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <div className="flex min-h-0 flex-1">
                {/* Sidebar: BY UNIVERSITY */}
                <div className="flex w-[280px] shrink-0 flex-col border-r border-gray-200 bg-gray-50 p-6">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-4">By University</h3>
                  <div className="flex-1 space-y-3 overflow-y-auto min-h-0 custom-scrollbar">
                    {locked.map((u) => {
                      const isSelected = taskUniversityId === u.universityId;
                      const taskCount = isSelected ? appTasks.length : 0;
                      const doneCount = isSelected ? appTasks.filter((t) => t.completed).length : 0;
                      return (
                        <button
                          key={u.universityId}
                          type="button"
                          onClick={() => setTaskUniversityId(u.universityId)}
                          className={`w-full rounded-lg border p-4 text-left transition-all duration-200 ${isSelected
                            ? 'bg-blue-600 border-blue-600 text-white shadow-md'
                            : 'bg-white border-gray-200 hover:border-gray-300 hover:bg-white'
                            }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-semibold truncate flex-1">{u.universityName}</p>
                            {isSelected && (
                              <span className="shrink-0 px-2 py-0.5 rounded-full text-xs font-medium bg-white/20 text-white">
                                {doneCount}/{taskCount}
                              </span>
                            )}
                          </div>
                          <p className={`text-xs mt-1 truncate ${isSelected ? 'text-blue-100' : 'text-gray-500'}`}>
                            {u.country}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
                {/* Main: TodoList for selected university */}
                <div className="flex-1 min-w-0 flex flex-col bg-white overflow-hidden">
                  {taskUniversityId ? (
                    <TodoList
                      title={locked.find((u) => u.universityId === taskUniversityId)?.universityName ?? 'Tasks'}
                      type="application"
                      todos={appTasks}
                      onToggle={toggleAppTask}
                      onAdd={addAppTask}
                      onDelete={deleteAppTask}
                      isExpanded={true}
                      onToggleExpand={() => { }}
                      loading={appTasksLoading}
                      onGenerateAI={generateAIAppTasks}
                      generatingAI={appTasksGeneratingAI}
                      inOverlay
                    />
                  ) : (
                    <div className="flex flex-1 flex-col items-center justify-center px-8 py-16 text-center">
                      <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mb-4">
                        <svg className="w-8 h-8 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                        </svg>
                      </div>
                      <p className="text-base font-semibold text-gray-900 mb-1">No university selected</p>
                      <p className="text-sm text-gray-600">Select a university from the sidebar to view and manage tasks.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
      {/* Unlock focus confirmation modal */}
      {unlockFocusModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-6 bg-black/50">
            <div className="w-full max-w-lg rounded-2xl border border-red-200 bg-white p-6 shadow-2xl">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M5.07 19h13.86c1.54 0 2.5-1.67 1.73-3L13.73 4c-.77-1.33-2.69-1.33-3.46 0L3.34 16c-.77 1.33.19 3 1.73 3z" />
                  </svg>
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-semibold text-gray-900">Unlock Application Hub focus?</h3>
                  <p className="mt-1 text-sm text-gray-600">
                    You are about to unlock{' '}
                    <span className="font-semibold text-gray-900">
                      {focusedHubUniversity?.universityName || 'the currently focused university'}
                    </span>.
                  </p>
                  <p className="mt-2 text-sm text-red-700">
                    Warning: all progress on the active application workflow may be lost.
                  </p>
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setUnlockFocusModalOpen(false)}
                  className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={unlockApplicationHubFocus}
                  className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 transition-colors"
                >
                  Yes, Unlock
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: #f3f4f6; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #d1d5db; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #9ca3af; }
      `}</style>
    </Layout>
  );
}
