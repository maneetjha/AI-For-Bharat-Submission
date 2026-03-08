import { useNavigate } from 'react-router-dom';
import { useApplicationHub } from '../ApplicationHubContext';
import { resumeWordCount } from '../resume/normalize';

export default function OverviewRoute() {
  const navigate = useNavigate();
  const { universityId, readiness, checklist, sop, resume, interviews } = useApplicationHub();

  const doneCount = checklist.filter((item) => item.done).length;
  const resumeLength = resumeWordCount(resume);
  const sopWordCount = sop.draft.trim() ? sop.draft.trim().split(/\s+/).length : 0;

  return (
    <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900">Execution snapshot</h2>
        <p className="mt-1 text-sm text-gray-600">Track your application quality before final submission.</p>

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <p className="text-xs uppercase tracking-wide font-semibold text-gray-500">SOP readiness</p>
            <p className="mt-1 text-lg font-bold text-gray-900">{readiness.sopReady ? 'Ready' : 'Needs work'}</p>
            <p className="text-sm text-gray-600">{sopWordCount} words drafted</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <p className="text-xs uppercase tracking-wide font-semibold text-gray-500">Resume quality</p>
            <p className="mt-1 text-lg font-bold text-gray-900">{readiness.resumeReady ? 'Ready' : 'Improve sections'}</p>
            <p className="text-sm text-gray-600">{resumeLength} words across resume content</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <p className="text-xs uppercase tracking-wide font-semibold text-gray-500">Checklist progress</p>
            <p className="mt-1 text-lg font-bold text-gray-900">{readiness.checklistProgress}% complete</p>
            <p className="text-sm text-gray-600">{doneCount}/{checklist.length} items done</p>
          </div>
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <p className="text-xs uppercase tracking-wide font-semibold text-gray-500">Interview sessions</p>
            <p className="mt-1 text-lg font-bold text-gray-900">{interviews.length}</p>
            <p className="text-sm text-gray-600">Mock sessions logged for this university</p>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <h3 className="text-base font-semibold text-gray-900">Quick actions</h3>
        <div className="mt-4 space-y-2.5">
          <button
            type="button"
            onClick={() => navigate(`/applications/${encodeURIComponent(universityId)}/sop`)}
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Continue SOP drafting
          </button>
          <button
            type="button"
            onClick={() => navigate(`/applications/${encodeURIComponent(universityId)}/resume`)}
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Refine resume profile
          </button>
          <button
            type="button"
            onClick={() => navigate(`/applications/${encodeURIComponent(universityId)}/interview`)}
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-left text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Start mock interview
          </button>
          <button
            type="button"
            onClick={() => navigate(`/applications/${encodeURIComponent(universityId)}/submit`)}
            className="w-full rounded-lg bg-indigo-600 px-3 py-2.5 text-left text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Open final submit workspace
          </button>
          <button
            type="button"
            onClick={() => navigate(`/documents?universityId=${encodeURIComponent(universityId)}`)}
            className="w-full rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2.5 text-left text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Open university documents
          </button>
        </div>
      </div>
    </section>
  );
}
