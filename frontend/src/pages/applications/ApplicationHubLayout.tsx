import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Layout } from '../../components/layout/Layout';
import { getToken } from '../../utils/auth';
import { useRecalc } from '../../context/RecalcContext';
import { applicationHubApi } from './api';
import { ApplicationHubContext } from './ApplicationHubContext';
import type { ApplicationTabId, ChecklistItem, Readiness, ResumeData, SopState, WorkspaceResponse } from './types';
import { getDefaultResumeData, normalizeResumeData, resumeCompleteness } from './resume/normalize';

const DEFAULT_RESUME: ResumeData = getDefaultResumeData();

const DEFAULT_SOP: SopState = {
  prompt: '',
  draft: '',
  lastSavedAt: null,
  pdfViewUrl: null,
};

const DEFAULT_READINESS: Readiness = {
  sopReady: false,
  resumeReady: false,
  checklistProgress: 0,
  overallProgress: 0,
};

const workspaceCache = new Map<string, WorkspaceResponse>();

const navItems: Array<{ id: ApplicationTabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'sop', label: 'SOP Studio' },
  { id: 'resume', label: 'Resume Lab' },
  { id: 'interview', label: 'Interview Prep' },
  { id: 'checklist', label: 'Checklist' },
  { id: 'submit', label: 'Submit' },
];

const pathFor = (universityId: string, tab: ApplicationTabId): string =>
  `/applications/${encodeURIComponent(universityId)}/${tab}`;

const computeReadiness = (
  sopDraft: string,
  resumeData: ResumeData,
  checklistItems: ChecklistItem[]
): Readiness => {
  const sopReady = (sopDraft || '').trim().length >= 350;
  const resumeReady = resumeCompleteness(resumeData) >= 70;
  const checklistDone = checklistItems.filter((item) => item.done).length;
  const checklistProgress = checklistItems.length > 0 ? Math.round((checklistDone / checklistItems.length) * 100) : 0;
  const overallProgress = Math.round((Number(sopReady) * 25) + (Number(resumeReady) * 25) + (checklistProgress * 0.5));
  return { sopReady, resumeReady, checklistProgress, overallProgress };
};

export default function ApplicationHubLayout() {
  const { universityId = '' } = useParams<{ universityId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { invalidateDashboard } = useRecalc();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [universityName, setUniversityName] = useState('');
  const [country, setCountry] = useState('');
  const [category, setCategory] = useState('');
  const [fitScore, setFitScore] = useState(0);
  const [submitted, setSubmittedState] = useState(false);
  const [sop, setSop] = useState<SopState>(DEFAULT_SOP);
  const [resume, setResumeState] = useState<ResumeData>(DEFAULT_RESUME);
  const [checklist, setChecklistState] = useState<ChecklistItem[]>([]);
  const [interviews, setInterviews] = useState<Array<any>>([]);
  const [readiness, setReadiness] = useState<Readiness>(DEFAULT_READINESS);
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);

  const applyWorkspace = useCallback((workspace: WorkspaceResponse) => {
    setUniversityName(workspace.university.universityName);
    setCountry(workspace.university.country);
    setCategory(workspace.university.category);
    setFitScore(workspace.university.fitScore);
    setSubmittedState(workspace.submitted);
    setSop(workspace.sop || DEFAULT_SOP);
    setResumeState(normalizeResumeData(workspace.resume?.data || DEFAULT_RESUME));
    setChecklistState(workspace.checklist || []);
    setInterviews(workspace.interviews || []);
    setReadiness(workspace.readiness || DEFAULT_READINESS);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!universityId) return;
    const workspace = await applicationHubApi.getWorkspace(universityId);
    workspaceCache.set(universityId, workspace);
    applyWorkspace(workspace);
  }, [applyWorkspace, universityId]);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    if (!universityId) {
      navigate('/applications');
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const cached = workspaceCache.get(universityId);
        if (cached) {
          applyWorkspace(cached);
          setLoading(false);
        } else {
          setLoading(true);
        }
        await refreshWorkspace();
      } catch (error: any) {
        if (!mounted) return;
        setToast({ type: 'error', message: error?.message || 'Failed to load Application Hub workspace.' });
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [navigate, refreshWorkspace, universityId]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!universityId) return;
    const segments = location.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1] as ApplicationTabId | undefined;
    const validTab = navItems.some((item) => item.id === last);
    if (!validTab) {
      navigate(pathFor(universityId, 'overview'), { replace: true });
    }
  }, [location.pathname, navigate, universityId]);

  const saveSop = useCallback(async (payload: { prompt: string; draft: string; pdfViewUrl?: string | null }) => {
    if (!universityId) return;
    try {
      setSaving(true);
      const result = await applicationHubApi.saveSop(universityId, payload);
      setSop(result.sop);
      setReadiness(computeReadiness(result.sop?.draft || '', resume, checklist));
      setToast({ type: 'success', message: 'SOP draft saved.' });
    } catch (error: any) {
      setToast({ type: 'error', message: error?.message || 'Failed to save SOP draft.' });
      throw error;
    } finally {
      setSaving(false);
    }
  }, [checklist, resume, universityId]);

  const saveResume = useCallback(async (data: ResumeData) => {
    if (!universityId) return;
    try {
      setSaving(true);
      const result = await applicationHubApi.saveResume(universityId, data);
      const nextResume = normalizeResumeData(result.resume?.data || DEFAULT_RESUME);
      setResumeState(nextResume);
      setReadiness(computeReadiness(sop.draft || '', nextResume, checklist));
      setToast({ type: 'success', message: 'Resume saved.' });
    } catch (error: any) {
      setToast({ type: 'error', message: error?.message || 'Failed to save resume.' });
      throw error;
    } finally {
      setSaving(false);
    }
  }, [checklist, sop.draft, universityId]);

  const saveChecklist = useCallback(async (items: ChecklistItem[]) => {
    if (!universityId) return;
    try {
      setSaving(true);
      const result = await applicationHubApi.saveChecklist(universityId, items);
      const nextChecklist = result.checklist || [];
      setChecklistState(nextChecklist);
      setReadiness(computeReadiness(sop.draft || '', resume, nextChecklist));
    } catch (error: any) {
      setToast({ type: 'error', message: error?.message || 'Failed to save checklist.' });
      throw error;
    } finally {
      setSaving(false);
    }
  }, [resume, sop.draft, universityId]);

  const setSubmitted = useCallback(async (nextSubmitted: boolean) => {
    if (!universityId) return;
    try {
      setSaving(true);
      await applicationHubApi.setSubmitted(universityId, nextSubmitted);
      setSubmittedState(nextSubmitted);
      invalidateDashboard();
      setToast({
        type: 'success',
        message: nextSubmitted ? 'Application marked as submitted.' : 'Application unlocked for edits.',
      });
    } catch (error: any) {
      setToast({ type: 'error', message: error?.message || 'Failed to update application state.' });
      throw error;
    } finally {
      setSaving(false);
    }
  }, [invalidateDashboard, universityId]);

  const createInterviewSession = useCallback(async (focus: string, summary?: string): Promise<string | null> => {
    if (!universityId) return null;
    try {
      setSaving(true);
      const result = await applicationHubApi.createInterviewSession(universityId, { focus, summary });
      if (result.session) {
        setInterviews((prev) => [result.session, ...prev]);
      }
      return result.session?.id || null;
    } catch (error: any) {
      setToast({ type: 'error', message: error?.message || 'Failed to start interview session.' });
      return null;
    } finally {
      setSaving(false);
    }
  }, [universityId]);

  const completeInterviewSession = useCallback(async (sessionId: string, summary?: string) => {
    if (!universityId || !sessionId) return;
    try {
      setSaving(true);
      const result = await applicationHubApi.markInterviewCompleted(universityId, sessionId, { summary });
      setInterviews((prev) =>
        prev.map((item) => (item.id === sessionId ? result.session : item))
      );
      setToast({ type: 'success', message: 'Interview session marked as completed.' });
    } catch (error: any) {
      setToast({ type: 'error', message: error?.message || 'Failed to update interview session.' });
    } finally {
      setSaving(false);
    }
  }, [universityId]);

  const value = useMemo(() => ({
    universityId,
    universityName,
    country,
    category,
    fitScore,
    submitted,
    sop,
    resume,
    checklist,
    interviews,
    readiness,
    loading,
    saving,
    toast,
    setToast,
    refreshWorkspace,
    saveSop,
    saveResume,
    saveChecklist,
    setSubmitted,
    createInterviewSession,
    completeInterviewSession,
  }), [
    category,
    checklist,
    completeInterviewSession,
    country,
    createInterviewSession,
    fitScore,
    interviews,
    loading,
    readiness,
    refreshWorkspace,
    resume,
    saveChecklist,
    saveResume,
    saveSop,
    saving,
    setSubmitted,
    sop,
    submitted,
    toast,
    universityId,
    universityName,
  ]);

  if (loading) {
    return (
      <Layout>
        <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/30 to-blue-100/30 flex items-center justify-center">
          <div className="text-center">
            <div className="mx-auto h-12 w-12 animate-spin rounded-full border-4 border-[#4F46E5] border-t-transparent" />
            <p className="mt-4 text-sm font-medium text-gray-700">Loading Application Hub workspace...</p>
          </div>
        </main>
      </Layout>
    );
  }

  return (
    <ApplicationHubContext.Provider value={value}>
      <Layout>
        <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/30 to-blue-100/30">
          <div className="max-w-7xl mx-auto px-6 sm:px-8 py-7 space-y-5">
            <section className="rounded-3xl border border-indigo-100 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold tracking-wide uppercase text-indigo-600">Application Hub</p>
                  <h1 className="mt-1 text-3xl font-extrabold text-gray-900">{universityName}</h1>
                  <p className="mt-1 text-sm text-gray-600">{country} · {category} · Fit Score {fitScore}%</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/strategy?u=${encodeURIComponent(universityId)}`)}
                  className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Back to Strategy
                </button>
              </div>

              <div className="mt-5 flex items-center gap-3">
                <div className="h-2.5 flex-1 rounded-full bg-gray-200 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-blue-500"
                    style={{ width: `${readiness.overallProgress}%` }}
                  />
                </div>
                <span className="text-sm font-semibold text-gray-700">{readiness.overallProgress}%</span>
              </div>

              {submitted && (
                <div className="mt-4 rounded-xl border border-green-200 bg-green-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-green-900">This application is currently marked as submitted.</p>
                  <button
                    type="button"
                    onClick={() => setUnlockModalOpen(true)}
                    className="rounded-lg border border-green-300 bg-white px-3.5 py-2 text-sm font-medium text-green-800 hover:bg-green-100"
                  >
                    Unlock for edits
                  </button>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-gray-200 bg-white p-2 shadow-sm">
              <div className="flex flex-wrap gap-1.5">
                {navItems.map((item) => (
                  <NavLink
                    key={item.id}
                    to={pathFor(universityId, item.id)}
                    className={({ isActive }) => `rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors ${
                      isActive ? 'bg-indigo-600 text-white' : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    {item.label}
                  </NavLink>
                ))}
              </div>
            </section>

            {toast && (
              <section className={`rounded-xl border px-4 py-3 text-sm font-medium ${
                toast.type === 'error'
                  ? 'border-red-200 bg-red-50 text-red-700'
                  : toast.type === 'success'
                    ? 'border-green-200 bg-green-50 text-green-700'
                    : 'border-indigo-200 bg-indigo-50 text-indigo-700'
              }`}>
                {toast.message}
              </section>
            )}

            <Outlet />
          </div>
        </main>

        {unlockModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl">
              <h3 className="text-lg font-semibold text-gray-900">Unlock submitted application?</h3>
              <p className="mt-2 text-sm text-gray-600">
                You are about to reopen this application for edits. Keep this only for intentional updates before final submission.
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setUnlockModalOpen(false)}
                  className="rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setUnlockModalOpen(false);
                    await setSubmitted(false);
                  }}
                  className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  Unlock
                </button>
              </div>
            </div>
          </div>
        )}
      </Layout>
    </ApplicationHubContext.Provider>
  );
}
