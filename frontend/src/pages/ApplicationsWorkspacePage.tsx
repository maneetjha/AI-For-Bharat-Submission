import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { getAuthHeaders, getToken } from '../utils/auth';
import { useRecalc } from '../context/RecalcContext';
import { Layout } from '../components/layout/Layout';
import { API_BASE, API_ORIGIN } from '../config/api';

type LockedUniversity = {
  universityId: string;
  universityName: string;
  country: string;
  category: string;
  fitScore: number;
  lockedAt: string;
  applicationSubmitted?: boolean;
};

type TabId = 'sop' | 'resume' | 'interview' | 'checklist' | 'submit';

/** Per-university SOP working area (prompt, draft text, last saved time). */
type SOPData = { prompt: string; draft: string; lastSaved: Date | null };
const DEFAULT_SOP: SOPData = { prompt: '', draft: '', lastSaved: null };

type ResumeData = {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  summary: string;
  education: string;
  experience: string;
  projects: string;
  skills: string;
};

const DEFAULT_RESUME: ResumeData = {
  fullName: '',
  email: '',
  phone: '',
  location: '',
  linkedin: '',
  summary: '',
  education: '',
  experience: '',
  projects: '',
  skills: '',
};

/** Checklist item for Application Hub (per university). */
type ChecklistItem = { id: string; label: string; done: boolean; linkTab?: TabId };
const DEFAULT_CHECKLIST_ITEMS: ChecklistItem[] = [
  { id: 'transcripts', label: 'Official Transcripts', done: true },
  { id: 'english', label: 'English Proficiency Test - IELTS 7.5', done: true },
  { id: 'lor', label: 'Letters of Recommendation (0/3)', done: false },
  { id: 'resume', label: 'Resume - Draft in progress', done: false, linkTab: 'resume' },
  { id: 'sop', label: 'Statement of Purpose - Not started', done: false, linkTab: 'sop' },
  { id: 'gre', label: 'GRE - Score: 325', done: true },
  { id: 'toefl', label: 'TOEFL - Scheduled for next month', done: false },
  { id: 'portal', label: 'Create account on university portal', done: false },
  { id: 'form', label: 'Fill online application form', done: false },
  { id: 'fee', label: 'Pay application fee', done: false },
  { id: 'submit', label: 'Submit application', done: false },
  { id: 'mock', label: 'Complete 3 mock interviews (1/3)', done: false, linkTab: 'interview' },
];

const TABS: { id: TabId; label: string; icon: string }[] = [
  { id: 'sop', label: 'Draft SOP', icon: '📝' },
  { id: 'resume', label: 'Resume', icon: '📄' },
  { id: 'interview', label: 'Mock Interview', icon: '🎤' },
  { id: 'checklist', label: 'Checklist', icon: '📋' },
  { id: 'submit', label: 'Submit', icon: '📤' },
];

export default function ApplicationsWorkspacePage() {
  const navigate = useNavigate();
  const { invalidateDashboard } = useRecalc();
  const APP_HUB_ACTIVE_KEY = 'application-hub:active-university-id';
  const [universityId, setUniversityId] = useState<string>('');
  const [locked, setLocked] = useState<LockedUniversity[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>('sop');
  /** SOP working area per university so MIT and ETH Zurich (etc.) each have separate prompt/draft. */
  const [sopByUniversity, setSopByUniversity] = useState<Record<string, SOPData>>({});
  /** Resume working area per university. */
  const [resumeByUniversity, setResumeByUniversity] = useState<Record<string, ResumeData>>({});
  /** Universities marked as submitted (Application Hub locked until Edit is clicked). */
  const [submittedUniversityIds, setSubmittedUniversityIds] = useState<Set<string>>(new Set());
  /** Checklist items and progress per university. */
  const [checklistByUniversity, setChecklistByUniversity] = useState<Record<string, { items: ChecklistItem[]; progress: number }>>({});
  /** Which tab's info popover is open (sop | resume | interview). */
  const [infoPopover, setInfoPopover] = useState<'sop' | 'resume' | 'interview' | null>(null);

  const updateSopForUniversity = useCallback((uniId: string, updates: Partial<SOPData>) => {
    setSopByUniversity((prev) => ({
      ...prev,
      [uniId]: { ...DEFAULT_SOP, ...prev[uniId], ...updates },
    }));
  }, []);
  const updateResumeForUniversity = useCallback((uniId: string, updates: Partial<ResumeData>) => {
    setResumeByUniversity((prev) => ({
      ...prev,
      [uniId]: { ...DEFAULT_RESUME, ...prev[uniId], ...updates },
    }));
  }, []);
  const currentSop = universityId ? (sopByUniversity[universityId] ?? DEFAULT_SOP) : DEFAULT_SOP;
  const currentResume = universityId ? (resumeByUniversity[universityId] ?? DEFAULT_RESUME) : DEFAULT_RESUME;
  /** After "Save as PDF", store view path per university so we can show "View PDF" link. */
  const [pdfViewUrlByUniversity, setPdfViewUrlByUniversity] = useState<Record<string, string>>({});

  const currentChecklist = universityId
    ? (checklistByUniversity[universityId] ?? { items: [...DEFAULT_CHECKLIST_ITEMS], progress: Math.round((DEFAULT_CHECKLIST_ITEMS.filter((i) => i.done).length / DEFAULT_CHECKLIST_ITEMS.length) * 100) })
    : { items: DEFAULT_CHECKLIST_ITEMS, progress: 0 };
  const allChecklistDone = currentChecklist.items.length > 0 && currentChecklist.items.every((i) => i.done);
  const isSubmitted = universityId ? submittedUniversityIds.has(universityId) : false;

  const updateChecklistForUniversity = useCallback((uniId: string, items: ChecklistItem[]) => {
    const done = items.filter((i) => i.done).length;
    const progress = items.length ? Math.round((done / items.length) * 100) : 0;
    setChecklistByUniversity((prev) => ({ ...prev, [uniId]: { items, progress } }));
  }, []);

  const handleMarkSubmitted = useCallback(async () => {
    if (!universityId || !allChecklistDone) return;
    try {
      const res = await fetch(`${API_BASE}/strategy/locked/submitted`, {
        method: 'PATCH',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ universityId, submitted: true }),
      });
      if (res.ok) {
        setSubmittedUniversityIds((prev) => new Set(prev).add(universityId));
        invalidateDashboard(); // so dashboard stage 4 completed / "All applications submitted" updates
      }
    } catch {
      // keep local state on error so UI still updates
      setSubmittedUniversityIds((prev) => new Set(prev).add(universityId));
    }
  }, [universityId, allChecklistDone, invalidateDashboard]);

  const handleUnlockEdit = useCallback(async () => {
    if (!universityId) return;
    try {
      const res = await fetch(`${API_BASE}/strategy/locked/submitted`, {
        method: 'PATCH',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ universityId, submitted: false }),
      });
      if (res.ok) {
        setSubmittedUniversityIds((prev) => {
          const next = new Set(prev);
          next.delete(universityId);
          return next;
        });
        invalidateDashboard(); // so dashboard stage 4 completed reverts if some applications not submitted
      }
    } catch {
      setSubmittedUniversityIds((prev) => {
        const next = new Set(prev);
        next.delete(universityId);
        return next;
      });
    }
  }, [universityId, invalidateDashboard]);

  const current = locked.find((u) => u.universityId === universityId);
  const displayName = current?.universityName ?? universityId ?? '';

  useEffect(() => {
    try {
      const saved = localStorage.getItem(APP_HUB_ACTIVE_KEY) || '';
      setUniversityId(saved);
    } catch {
      setUniversityId('');
    }
  }, []);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    const fetchLocked = async () => {
      try {
        const res = await fetch(`${API_BASE}/strategy/locked`, { headers: getAuthHeaders() });
        const json = await res.json();
        const list = json.lockedUniversities || [];
        setLocked(list);
        setSubmittedUniversityIds(new Set(list.filter((u: LockedUniversity) => u.applicationSubmitted).map((u: LockedUniversity) => u.universityId)));
      } catch {
        setLocked([]);
      } finally {
        setLoading(false);
      }
    };
    fetchLocked();
  }, [navigate]);

  // Keep active university valid: if unlocked/removed, clear context.
  useEffect(() => {
    if (loading) return;
    if (!universityId) return;
    const exists = locked.some((u) => u.universityId === universityId);
    if (!exists) {
      setUniversityId('');
      try {
        localStorage.removeItem(APP_HUB_ACTIVE_KEY);
      } catch {
        // ignore
      }
    }
  }, [loading, universityId, locked]);

  // Persist active university for future visits.
  useEffect(() => {
    if (!universityId) return;
    try {
      localStorage.setItem(APP_HUB_ACTIVE_KEY, universityId);
    } catch {
      // ignore
    }
  }, [universityId]);

  if (loading) {
    return (
      <Layout>
        <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-100/40 bg-fixed flex items-center justify-center">
          <div className="text-center">
            <div className="mx-auto h-12 w-12 animate-spin rounded-full border-4 border-[#4F46E5] border-t-transparent" />
            <p className="mt-4 text-gray-600 text-lg">Loading Application Hub...</p>
          </div>
        </main>
      </Layout>
    );
  }

  if (!universityId) {
    return (
      <Layout>
        <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-100/40 bg-fixed flex items-center justify-center p-6">
          <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-xl max-w-md w-full text-center">
            <h2 className="text-xl font-bold text-gray-900 mb-3">No active university selected</h2>
            <p className="text-gray-600 mb-6">
              Go to Strategy Workspace and lock one university for Application Hub. Focus can only be changed there.
            </p>
            <button
              type="button"
              onClick={() => navigate('/strategy')}
              className="rounded-lg bg-[#4F46E5] px-6 py-3 font-medium text-white hover:bg-[#4338CA] transition-colors"
            >
              Go to Strategy Workspace
            </button>
          </div>
        </main>
      </Layout>
    );
  }

  return (
    <Layout>
      <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/40 to-blue-100/40 bg-fixed">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 py-8 space-y-6">
              {/* Header */}
              <div className="rounded-2xl border border-indigo-100 bg-white/90 shadow-sm p-5 sm:p-6">
                <nav className="text-sm text-gray-600 mb-4">
                  <button
                    type="button"
                    onClick={() => navigate('/strategy' + (universityId ? `?u=${encodeURIComponent(universityId)}` : ''))}
                    className="hover:text-[#4F46E5]"
                  >
                    Application Hub
                  </button>
                  <span className="mx-1">›</span>
                  <span className="text-gray-900 font-medium truncate max-w-[200px] sm:max-w-none">{displayName}</span>
                </nav>
                <button
                  type="button"
                  onClick={() => navigate('/strategy' + (universityId ? `?u=${encodeURIComponent(universityId)}` : ''))}
                  className="text-sm font-medium text-[#4F46E5] hover:text-[#4338CA] flex items-center gap-1 mb-4"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                  </svg>
                  Back to Strategy
                </button>
                <h1 className="text-3xl sm:text-4xl font-extrabold text-gray-900 mb-2">{displayName}</h1>
                <p className="text-base text-gray-600 mb-5">
                  {current?.country ?? '—'} • {current?.category ?? '—'} • Fit Score: {current?.fitScore ?? '—'}%
                </p>
                <div className="mt-3 flex items-center gap-3">
                  <div className="flex-1 h-2.5 bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#4F46E5] to-indigo-400 rounded-full transition-all duration-300"
                      style={{ width: `${currentChecklist.progress}%` }}
                    />
                  </div>
                  <span className="text-sm font-medium text-gray-700">Progress: {currentChecklist.progress}%</span>
                </div>
                {/* Submitted banner: lock hub until Edit is clicked */}
                {isSubmitted && (
                  <div className="mt-4 rounded-xl border-2 border-green-200 bg-green-50 p-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm font-medium text-green-800">
                      Application submitted for {displayName}. To make changes, click Edit.
                    </p>
                    <button
                      type="button"
                      onClick={handleUnlockEdit}
                      className="shrink-0 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4338CA]"
                    >
                      Edit
                    </button>
                  </div>
                )}
              </div>

              {/* Tab navigation - disabled when submitted */}
              <div className="rounded-2xl border border-gray-200 bg-white p-3 flex overflow-x-auto gap-2 items-center flex-wrap shadow-sm">
                {TABS.map((tab) => (
                  <div key={tab.id} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => !isSubmitted && setActiveTab(tab.id)}
                      disabled={isSubmitted}
                      className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors duration-200 ${
                        isSubmitted
                          ? 'opacity-50 cursor-not-allowed text-gray-400'
                          : activeTab === tab.id
                            ? 'bg-indigo-600 text-white shadow'
                            : 'text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      <span>{tab.icon}</span>
                      <span>{tab.label}</span>
                    </button>
                    {(tab.id === 'sop' || tab.id === 'resume' || tab.id === 'interview') && (
                      <button
                        type="button"
                        onClick={() => setInfoPopover(infoPopover === tab.id ? null : (tab.id as 'sop' | 'resume' | 'interview'))}
                        className="rounded-full p-1.5 text-gray-500 hover:text-[#4F46E5] hover:bg-indigo-50 transition-colors"
                        title="How to use"
                        aria-label="Info"
                      >
                        <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
                        </svg>
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {/* Info popover for Draft SOP / Resume / Mock Interview */}
              {infoPopover && (
                <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4 bg-black/30" onClick={() => setInfoPopover(null)}>
                  <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-5 text-left" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-between items-start gap-2">
                      <h3 className="text-lg font-semibold text-gray-900">
                        {infoPopover === 'sop' && 'How to use Draft SOP'}
                        {infoPopover === 'resume' && 'How to use Resume'}
                        {infoPopover === 'interview' && 'How Mock Interview works'}
                      </h3>
                      <button type="button" onClick={() => setInfoPopover(null)} className="text-gray-400 hover:text-gray-600 p-1">
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                      </button>
                    </div>
                    <div className="mt-3 text-sm text-gray-600 space-y-2">
                      {infoPopover === 'sop' && (
                        <>
                          <p>Use <strong>Draft SOP from my profile</strong> to generate a first draft from your profile and this university. Edit in the writing area, then use <strong>Save as PDF</strong> when ready.</p>
                        </>
                      )}
                      {infoPopover === 'resume' && (
                        <>
                          <p>Choose a template, then edit each section (Personal Information, Education, Work Experience, Skills). Use <strong>Optimize for University</strong> to tailor the resume for this application, and <strong>Check ATS Compatibility</strong> to improve screening. Preview or download your resume when done.</p>
                        </>
                      )}
                      {infoPopover === 'interview' && (
                        <ol className="list-decimal list-inside space-y-1">
                          <li>Select interview focus (Academic Fit, Program Interest, Career Goals, or General)</li>
                          <li>Click Start Interview — the AI will ask questions based on your profile</li>
                          <li>Record or type your responses</li>
                          <li>Get feedback on your answers</li>
                          <li>Review and improve before the real interview</li>
                        </ol>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab content - show lock message when submitted */}
              <div className="space-y-6">
              {isSubmitted ? (
                <div className="rounded-xl border border-gray-200 bg-white p-8 shadow-sm text-center">
                  <p className="text-gray-600 mb-4">
                    Application submitted for {displayName}. To make changes, click Edit above.
                  </p>
                  <button
                    type="button"
                    onClick={handleUnlockEdit}
                    className="rounded-lg bg-[#4F46E5] px-6 py-2.5 text-sm font-medium text-white hover:bg-[#4338CA]"
                  >
                    Edit
                  </button>
                </div>
              ) : (
              <>
              {activeTab === 'sop' && universityId && (
                <DraftSOPTab
                  universityId={universityId}
                  universityName={displayName}
                  prompt={currentSop.prompt}
                  draft={currentSop.draft}
                  lastSaved={currentSop.lastSaved}
                  pdfViewUrl={pdfViewUrlByUniversity[universityId]}
                  onPromptChange={(value) => updateSopForUniversity(universityId, { prompt: value })}
                  onDraftChange={(value) => updateSopForUniversity(universityId, { draft: value })}
                  onSave={() => updateSopForUniversity(universityId, { lastSaved: new Date() })}
                  onPdfSaved={(viewUrl) => setPdfViewUrlByUniversity((prev) => ({ ...prev, [universityId]: viewUrl }))}
                />
              )}
              {activeTab === 'resume' && (
                <BuildResumeTab
                  universityName={displayName}
                  resume={currentResume}
                  onResumeChange={(updates) => {
                    if (universityId) updateResumeForUniversity(universityId, updates);
                  }}
                  onShowInfo={() => setInfoPopover('resume')}
                />
              )}
              {activeTab === 'interview' && (
                <MockInterviewTab
                  universityId={universityId}
                  universityName={displayName}
                  onStartInterview={() => navigate(`/counsellor?mode=interview&university=${encodeURIComponent(universityId)}`)}
                />
              )}
              {activeTab === 'checklist' && universityId && (
                <ChecklistTab
                  items={currentChecklist.items}
                  progress={currentChecklist.progress}
                  onToggle={(id) => {
                    const next = currentChecklist.items.map((i) => (i.id === id ? { ...i, done: !i.done } : i));
                    updateChecklistForUniversity(universityId, next);
                  }}
                  onNavigateTab={setActiveTab}
                />
              )}
              {activeTab === 'submit' && (
                <SubmitTab
                  universityName={displayName}
                  allChecklistDone={allChecklistDone}
                  onMarkSubmitted={handleMarkSubmitted}
                />
              )}
              </>
              )}
              </div>
        </div>
      </main>
    </Layout>
  );
}


function DraftSOPTab({
  universityId,
  universityName,
  prompt,
  draft,
  lastSaved,
  pdfViewUrl,
  onPromptChange,
  onDraftChange,
  onSave,
  onPdfSaved,
}: {
  universityId: string;
  universityName: string;
  prompt: string;
  draft: string;
  lastSaved: Date | null;
  pdfViewUrl?: string;
  onPromptChange: (value: string) => void;
  onDraftChange: (value: string) => void;
  onSave: () => void;
  onPdfSaved: (viewUrl: string) => void;
}) {
  const [wordCount, setWordCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [pdfSaving, setPdfSaving] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  useEffect(() => {
    const words = draft.trim() ? draft.trim().split(/\s+/).length : 0;
    setWordCount(words);
  }, [draft]);

  const handleDraftFromProfile = async () => {
    setDraftError(null);
    setDraftLoading(true);
    try {
      const res = await fetch(`${API_BASE}/strategy/sop/draft`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          universityName: universityName || undefined,
          prompt: prompt.trim() || 'draft a statement of purpose based on my profile',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDraftError(data.message || 'Failed to generate draft. Please try again.');
        return;
      }
      if (data.draft) onDraftChange(data.draft);
    } catch {
      setDraftError('Network error. Please try again.');
    } finally {
      setDraftLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    await new Promise((r) => setTimeout(r, 800));
    setSaving(false);
    onSave();
  };

  const handleSaveAsPdf = async () => {
    setPdfError(null);
    if (!draft.trim()) {
      setPdfError('Add or generate content first, then save as PDF.');
      return;
    }
    setPdfSaving(true);
    try {
      const res = await fetch(`${API_BASE}/strategy/sop/save-pdf`, {
        method: 'POST',
        headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft: draft.trim(),
          universityName,
          universityId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPdfError(data.message || 'Failed to save PDF.');
        return;
      }
      if (data.viewUrl) onPdfSaved(data.viewUrl);
    } catch {
      setPdfError('Network error. Please try again.');
    } finally {
      setPdfSaving(false);
    }
  };

  const handleViewPdf = async () => {
    if (!pdfViewUrl) return;
    setPdfError(null);
    try {
      const res = await fetch(`${API_ORIGIN}${pdfViewUrl}`, { headers: getAuthHeaders() });
      if (!res.ok) {
        setPdfError('Could not load PDF. Save again and try viewing.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener');
      URL.revokeObjectURL(url);
    } catch {
      setPdfError('Could not open PDF.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-gray-900 mb-4">Draft Statement of Purpose</h2>
        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-2">University Prompt (for {universityName})</label>
          <textarea
            value={prompt}
            onChange={(e) => onPromptChange(e.target.value)}
            placeholder="Optional: add context for the AI draft"
            className="w-full rounded-lg border border-gray-300 px-4 py-3 text-gray-900 placeholder-gray-400 focus:ring-2 focus:ring-[#4F46E5] focus:border-transparent"
            rows={2}
          />
        </div>
        <div className="mb-6">
          <p className="text-sm font-medium text-gray-700 mb-2">Need help getting started?</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleDraftFromProfile}
              disabled={draftLoading}
              className="rounded-lg bg-[#4F46E5] px-4 py-2 text-sm font-medium text-white hover:bg-[#4338CA] disabled:opacity-60 flex items-center gap-2"
            >
              {draftLoading ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : null}
              Draft SOP from my profile
            </button>
          </div>
          {draftError && <p className="text-sm text-red-600 mt-2">{draftError}</p>}
        </div>
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium text-gray-700">Writing Area</label>
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-500">{wordCount} words</span>
              {saving ? (
                <span className="text-sm text-amber-600">Saving…</span>
              ) : lastSaved ? (
                <span className="text-sm text-green-600">Saved {lastSaved.toLocaleTimeString()}</span>
              ) : null}
            </div>
          </div>
          <div className="border border-gray-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-[#4F46E5] focus-within:border-transparent">
            <div className="flex border-b border-gray-200 bg-gray-50 px-2 py-1 gap-1">
              <button type="button" className="p-2 rounded hover:bg-gray-200" title="Bold">B</button>
              <button type="button" className="p-2 rounded hover:bg-gray-200" title="Italic">I</button>
              <button type="button" className="p-2 rounded hover:bg-gray-200" title="Bullets">•</button>
            </div>
            <textarea
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              onBlur={handleSave}
              placeholder="Use the button above to generate a draft, or write here."
              className="w-full min-h-[280px] px-4 py-3 text-gray-900 placeholder-gray-400 resize-y focus:outline-none"
              spellCheck
            />
          </div>
          {/* Save as PDF and View link just below writing area */}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleSaveAsPdf}
              disabled={pdfSaving || !draft.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#4338CA] disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {pdfSaving ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              )}
              Save as PDF
            </button>
            {pdfViewUrl && (
              <button
                type="button"
                onClick={handleViewPdf}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                </svg>
                View PDF
              </button>
            )}
            {pdfError && <p className="text-sm text-red-600">{pdfError}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}

function BuildResumeTab({
  universityName,
  resume,
  onResumeChange,
  onShowInfo,
}: {
  universityName: string;
  resume: ResumeData;
  onResumeChange: (updates: Partial<ResumeData>) => void;
  onShowInfo?: () => void;
}) {
  const [template, setTemplate] = useState(1);
  const [toast, setToast] = useState<string | null>(null);
  const [atsSuggestions, setAtsSuggestions] = useState<string[]>([]);
  const completionItems = [
    { id: 'personal', label: 'Personal Information', done: Boolean(resume.fullName && resume.email) },
    { id: 'summary', label: 'Professional Summary', done: Boolean(resume.summary.trim().length >= 80) },
    { id: 'education', label: 'Education', done: Boolean(resume.education.trim().length >= 40) },
    { id: 'experience', label: 'Work Experience', done: Boolean(resume.experience.trim().length >= 60) },
    { id: 'projects', label: 'Projects', done: Boolean(resume.projects.trim().length >= 40) },
    { id: 'skills', label: 'Skills', done: Boolean(resume.skills.trim().length >= 20) },
  ];
  const completionPct = Math.round((completionItems.filter((i) => i.done).length / completionItems.length) * 100);

  const textBlob = [
    resume.summary,
    resume.education,
    resume.experience,
    resume.projects,
    resume.skills,
  ].join('\n').toLowerCase();

  const buildResumeHtml = () => {
    const title = template === 1 ? 'Professional' : template === 2 ? 'Academic' : 'Modern';
    const esc = (v: string) => v
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const lineBreak = (v: string) => esc(v || '').replace(/\n/g, '<br/>');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Resume - ${title}</title><style>body{font-family:system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;line-height:1.55;color:#111827}h1{font-size:2rem;margin-bottom:.25rem}h2{font-size:1rem;border-bottom:1px solid #d1d5db;padding-bottom:.25rem;margin-bottom:.6rem}.muted{color:#6b7280}.row{display:flex;gap:10px;flex-wrap:wrap}.pill{font-size:.8rem;background:#eef2ff;color:#4338ca;padding:.2rem .55rem;border-radius:9999px}.section{margin-top:1.2rem}</style></head><body><h1>${esc(resume.fullName || 'Your Name')}</h1><p class="muted">${esc([resume.email, resume.phone, resume.location].filter(Boolean).join(' • '))}</p><p class="muted">${esc(resume.linkedin)}</p><div class="row"><span class="pill">Template: ${esc(title)}</span><span class="pill">Target: ${esc(universityName)}</span></div><div class="section"><h2>Professional Summary</h2><p>${lineBreak(resume.summary || 'Add your summary in Application Hub.')}</p></div><div class="section"><h2>Education</h2><p>${lineBreak(resume.education || 'Add education details in Application Hub.')}</p></div><div class="section"><h2>Work Experience</h2><p>${lineBreak(resume.experience || 'Add work experience details in Application Hub.')}</p></div><div class="section"><h2>Projects</h2><p>${lineBreak(resume.projects || 'Add projects in Application Hub.')}</p></div><div class="section"><h2>Skills</h2><p>${lineBreak(resume.skills || 'Add skills in Application Hub.')}</p></div></body></html>`;
  };

  const handlePreviewPdf = () => {
    const html = buildResumeHtml();
    const w = window.open('', '_blank');
    if (w) {
      w.document.write(html);
      w.document.close();
    }
  };

  const handleDownloadResume = () => {
    const html = buildResumeHtml();
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(resume.fullName || 'resume').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleOptimizeForUniversity = () => {
    const hints: string[] = [];
    if (!resume.summary.toLowerCase().includes('computer')) hints.push('Mention your strongest Computer Science focus in the summary.');
    if (!/impact|improved|increased|reduced|built|designed|implemented/.test(textBlob)) hints.push('Add impact verbs and measurable outcomes (%, scale, users, latency, etc.).');
    if (!textBlob.includes('research') && universityName) hints.push(`Add at least one research/academic angle relevant to ${universityName}.`);
    if (!textBlob.includes('lead') && !textBlob.includes('team')) hints.push('Include one leadership/collaboration bullet.');
    if (!textBlob.includes('intern') && !textBlob.includes('experience')) hints.push('Highlight internship or practical experience clearly.');
    setAtsSuggestions(hints.length > 0 ? hints : ['Resume is already well-tailored for this university.']);
    setToast('Optimization suggestions generated.');
  };

  const handleAtsCheck = () => {
    const suggestions: string[] = [];
    if ((resume.summary || '').length < 100) suggestions.push('Increase summary to at least 100 characters.');
    if ((resume.skills || '').split(/,|\n/).filter(Boolean).length < 8) suggestions.push('Add more explicit skills/keywords (8+ is ideal).');
    if (!/\d/.test(textBlob)) suggestions.push('Add quantifiable achievements (numbers, percentages, scale).');
    if ((resume.experience || '').length < 120) suggestions.push('Expand experience with concrete responsibilities and outcomes.');
    if ((resume.education || '').length < 60) suggestions.push('Add degree, university, graduation year, and GPA/CGPA if strong.');
    setAtsSuggestions(suggestions.length > 0 ? suggestions : ['ATS check passed for baseline quality.']);
    setToast('ATS compatibility check complete.');
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div className="rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 px-4 py-2 text-sm flex justify-between items-center">
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} className="text-indigo-600 hover:underline">Dismiss</button>
        </div>
      )}
      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-4">
          <h2 className="text-lg font-bold text-gray-900">Build Resume</h2>
          {onShowInfo && (
            <button type="button" onClick={onShowInfo} className="rounded-full p-1.5 text-gray-500 hover:text-[#4F46E5] hover:bg-indigo-50" title="How to use" aria-label="Info">
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" /></svg>
            </button>
          )}
        </div>
        <div className="mb-6 rounded-xl border border-indigo-100 bg-indigo-50 p-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-indigo-800">Resume completeness</p>
            <p className="text-sm font-semibold text-indigo-800">{completionPct}%</p>
          </div>
          <div className="mt-2 h-2 rounded-full bg-indigo-100 overflow-hidden">
            <div className="h-full bg-indigo-600" style={{ width: `${completionPct}%` }} />
          </div>
        </div>
        <div className="mb-6">
          <p className="text-sm font-medium text-gray-700 mb-3">Choose a template</p>
          <div className="flex gap-3 flex-wrap">
            {[1, 2, 3].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setTemplate(n)}
                className={`rounded-lg border-2 px-6 py-3 text-sm font-medium transition ${
                  template === n ? 'border-[#4F46E5] bg-indigo-50 text-[#4F46E5]' : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                Template {n}
              </button>
            ))}
          </div>
        </div>
        <div className="mb-6">
          <p className="text-sm font-medium text-gray-700 mb-3">Resume Sections</p>
          <ul className="space-y-2">
            {completionItems.map((s) => (
              <li key={s.id} className="flex items-center justify-between rounded-lg border border-gray-200 px-4 py-3">
                <span className="flex items-center gap-2">
                  {s.done ? (
                    <span className="text-green-600" aria-hidden>✓</span>
                  ) : (
                    <span className="w-5 h-5 rounded border-2 border-gray-300" />
                  )}
                  {s.label}
                </span>
                <button type="button" className="text-sm text-[#4F46E5] hover:underline">Ready</button>
              </li>
            ))}
          </ul>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <input value={resume.fullName} onChange={(e) => onResumeChange({ fullName: e.target.value })} placeholder="Full name" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
          <input value={resume.email} onChange={(e) => onResumeChange({ email: e.target.value })} placeholder="Email" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
          <input value={resume.phone} onChange={(e) => onResumeChange({ phone: e.target.value })} placeholder="Phone" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
          <input value={resume.location} onChange={(e) => onResumeChange({ location: e.target.value })} placeholder="Location" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
          <input value={resume.linkedin} onChange={(e) => onResumeChange({ linkedin: e.target.value })} placeholder="LinkedIn URL" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm md:col-span-2" />
        </div>
        <div className="space-y-4 mb-6">
          <textarea value={resume.summary} onChange={(e) => onResumeChange({ summary: e.target.value })} rows={3} placeholder="Professional Summary (3-5 lines, target program fit)" className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
          <textarea value={resume.education} onChange={(e) => onResumeChange({ education: e.target.value })} rows={3} placeholder="Education (degree, institution, year, GPA)" className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
          <textarea value={resume.experience} onChange={(e) => onResumeChange({ experience: e.target.value })} rows={4} placeholder="Experience (bullet points with outcomes)" className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
          <textarea value={resume.projects} onChange={(e) => onResumeChange({ projects: e.target.value })} rows={3} placeholder="Projects (problem, stack, impact)" className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
          <textarea value={resume.skills} onChange={(e) => onResumeChange({ skills: e.target.value })} rows={2} placeholder="Skills (comma-separated)" className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm" />
        </div>
        <div className="mb-6">
          <p className="text-sm font-medium text-gray-700 mb-2">AI Optimization</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleOptimizeForUniversity} className="rounded-lg bg-[#4F46E5] px-4 py-2 text-sm font-medium text-white hover:bg-[#4338CA]">
              Optimize for University
            </button>
            <button type="button" onClick={handleAtsCheck} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
              Check ATS Compatibility
            </button>
          </div>
          {atsSuggestions.length > 0 && (
            <ul className="mt-3 list-disc list-inside text-sm text-gray-700 space-y-1">
              {atsSuggestions.map((s, idx) => <li key={idx}>{s}</li>)}
            </ul>
          )}
        </div>
        <div className="flex gap-3">
          <button type="button" onClick={handlePreviewPdf} className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Preview PDF
          </button>
          <button type="button" onClick={handleDownloadResume} className="rounded-lg bg-[#4F46E5] px-4 py-2 text-sm font-medium text-white hover:bg-[#4338CA]">
            Download Resume
          </button>
        </div>
      </div>
    </div>
  );
}

function MockInterviewTab({
  universityId: _universityId,
  universityName,
  onStartInterview,
}: {
  universityId: string;
  universityName: string;
  onStartInterview: () => void;
}) {
  void _universityId;
  const [focus, setFocus] = useState<'academic' | 'program' | 'career' | 'general'>('academic');

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-gray-900 mb-4">Mock Interview Practice</h2>
        <div className="mb-6">
          <p className="text-sm font-medium text-gray-700 mb-3">Choose interview focus</p>
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'academic', label: 'Academic Fit' },
              { id: 'program', label: 'Program Interest' },
              { id: 'career', label: 'Career Goals' },
              { id: 'general', label: 'General' },
            ].map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setFocus(o.id as typeof focus)}
                className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
                  focus === o.id ? 'bg-[#4F46E5] text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-xl bg-gradient-to-br from-indigo-50 to-purple-50 border border-indigo-100 p-6 mb-6">
          <p className="text-lg font-semibold text-gray-900 mb-1">🤖 AI Interview Coach</p>
          <p className="text-sm text-gray-600 mb-4">
            Practice with our AI interviewer powered by your profile and tailored to {universityName}.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onStartInterview}
              className="rounded-lg bg-[#4F46E5] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#4338CA] shadow"
            >
              Start Interview
            </button>
            <button type="button" className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-white">
              View Past Sessions
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ChecklistTab({
  items,
  progress,
  onToggle,
  onNavigateTab,
}: {
  items: ChecklistItem[];
  progress: number;
  onToggle: (id: string) => void;
  onNavigateTab: (tab: TabId) => void;
}) {

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-gray-900 mb-4">Application Checklist</h2>
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <span className="text-sm font-medium text-gray-700">Overall Progress</span>
            <span className="text-sm font-medium text-gray-700">{progress}%</span>
          </div>
          <div className="h-2.5 bg-gray-200 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#4F46E5] to-indigo-400 rounded-full transition-all"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>
        <div className="space-y-4">
          <p className="text-sm font-semibold text-gray-700">Documents</p>
          <ul className="space-y-2">
            {items.slice(0, 5).map((i) => (
              <li key={i.id} className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onToggle(i.id)}
                  className={`w-6 h-6 rounded border-2 flex items-center justify-center flex-shrink-0 ${
                    i.done ? 'bg-green-500 border-green-500 text-white' : 'border-gray-300 hover:border-gray-400'
                  }`}
                >
                  {i.done && <span className="text-sm">✓</span>}
                </button>
                <span className={i.done ? 'text-gray-500' : 'text-gray-900'}>
                  {i.label}
                  {i.linkTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(i.linkTab!)}
                      className="ml-2 text-[#4F46E5] hover:underline text-sm"
                    >
                      (Tab: {i.linkTab === 'sop' ? 'Draft SOP' : i.linkTab === 'resume' ? 'Resume' : 'Mock Interview'})
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm font-semibold text-gray-700 pt-2">Tests &amp; Portal</p>
          <ul className="space-y-2">
            {items.slice(5, 12).map((i) => (
              <li key={i.id} className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onToggle(i.id)}
                  className={`w-6 h-6 rounded border-2 flex items-center justify-center flex-shrink-0 ${
                    i.done ? 'bg-green-500 border-green-500 text-white' : 'border-gray-300 hover:border-gray-400'
                  }`}
                >
                  {i.done && <span className="text-sm">✓</span>}
                </button>
                <span className={i.done ? 'text-gray-500' : 'text-gray-900'}>
                  {i.label}
                  {i.linkTab && (
                    <button
                      type="button"
                      onClick={() => onNavigateTab(i.linkTab!)}
                      className="ml-2 text-[#4F46E5] hover:underline text-sm"
                    >
                      (Tab: Mock Interview)
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function SubmitTab({
  universityName,
  allChecklistDone,
  onMarkSubmitted,
}: {
  universityName: string;
  allChecklistDone: boolean;
  onMarkSubmitted: () => void;
}) {
  const preItems = [
    'All documents uploaded',
    'SOP finalized and reviewed',
    'Resume updated and optimized',
    'Application fee paid',
    'All forms completed',
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-gray-900 mb-4">Submit Application</h2>
        <p className="text-gray-600 mb-6">Ready to submit your application?</p>
        {!allChecklistDone && (
          <p className="text-amber-700 text-sm font-medium mb-4 bg-amber-50 border border-amber-200 rounded-lg px-4 py-2">
            Complete all checklist items in the Checklist tab first.
          </p>
        )}
        <div className="mb-6">
          <p className="text-sm font-medium text-gray-700 mb-3">Pre-submission Checklist</p>
          <ul className="space-y-2">
            {preItems.map((label, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-5 h-5 rounded border-2 border-gray-300 flex items-center justify-center text-sm">☐</span>
                {label}
              </li>
            ))}
          </ul>
        </div>
        <div className="mb-6">
          <p className="text-sm font-medium text-gray-700 mb-2">Application Portal</p>
          <a
            href="#"
            className="text-[#4F46E5] hover:underline font-medium"
          >
            {universityName} Application Portal →
          </a>
        </div>
        <div className="mb-6">
          <p className="text-sm font-medium text-gray-700 mb-2">Final Review</p>
          <ul className="text-sm text-gray-600 space-y-1">
            <li>Statement of Purpose <button type="button" className="text-[#4F46E5] hover:underline">View</button></li>
            <li>Resume <button type="button" className="text-[#4F46E5] hover:underline">View</button></li>
            <li>Transcripts <button type="button" className="text-[#4F46E5] hover:underline">View</button></li>
            <li>Test Scores <button type="button" className="text-[#4F46E5] hover:underline">View</button></li>
          </ul>
        </div>
        <button
          type="button"
          onClick={onMarkSubmitted}
          disabled={!allChecklistDone}
          className="rounded-lg bg-[#4F46E5] px-6 py-3 text-base font-medium text-white hover:bg-[#4338CA] shadow disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Mark as Submitted
        </button>
      </div>
    </div>
  );
}
