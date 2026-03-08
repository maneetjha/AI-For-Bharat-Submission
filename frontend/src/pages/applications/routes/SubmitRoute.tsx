import { useNavigate } from 'react-router-dom';
import { useApplicationHub } from '../ApplicationHubContext';
import { resumeWordCount } from '../resume/normalize';

export default function SubmitRoute() {
  const navigate = useNavigate();
  const {
    universityName,
    universityId,
    submitted,
    checklist,
    readiness,
    sop,
    resume,
    saving,
    setSubmitted,
  } = useApplicationHub();

  const allChecklistDone = checklist.length > 0 && checklist.every((item) => item.done);
  const readyToSubmit = allChecklistDone && readiness.sopReady && readiness.resumeReady;

  return (
    <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className="xl:col-span-2 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm space-y-5">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Final Submission Workspace</h2>
          <p className="mt-1 text-sm text-gray-600">Run final readiness checks and lock this application when complete.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className={`rounded-xl border p-3 ${readiness.sopReady ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}`}>
            <p className="text-xs uppercase tracking-wide font-semibold text-gray-500">SOP</p>
            <p className="mt-1 text-sm font-semibold text-gray-900">{readiness.sopReady ? 'Ready' : 'Incomplete'}</p>
          </div>
          <div className={`rounded-xl border p-3 ${readiness.resumeReady ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}`}>
            <p className="text-xs uppercase tracking-wide font-semibold text-gray-500">Resume</p>
            <p className="mt-1 text-sm font-semibold text-gray-900">{readiness.resumeReady ? 'Ready' : 'Incomplete'}</p>
          </div>
          <div className={`rounded-xl border p-3 ${allChecklistDone ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}`}>
            <p className="text-xs uppercase tracking-wide font-semibold text-gray-500">Checklist</p>
            <p className="mt-1 text-sm font-semibold text-gray-900">{allChecklistDone ? 'Complete' : 'Pending items'}</p>
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
          <p className="text-sm font-semibold text-gray-900 mb-2">Final review links</p>
          <div className="space-y-1.5 text-sm">
            <button type="button" onClick={() => navigate(`/applications/${encodeURIComponent(universityId)}/sop`)} className="text-indigo-700 hover:underline">Review SOP draft ({sop.draft.trim().split(/\s+/).filter(Boolean).length} words)</button>
            <br />
            <button type="button" onClick={() => navigate(`/applications/${encodeURIComponent(universityId)}/resume`)} className="text-indigo-700 hover:underline">Review Resume ({resumeWordCount(resume)} words core content)</button>
            <br />
            <button type="button" onClick={() => navigate(`/applications/${encodeURIComponent(universityId)}/checklist`)} className="text-indigo-700 hover:underline">Review checklist completion ({checklist.filter((i) => i.done).length}/{checklist.length})</button>
            <br />
            <button type="button" onClick={() => navigate(`/documents?universityId=${encodeURIComponent(universityId)}`)} className="text-indigo-700 hover:underline">Review uploaded documents for this university</button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => window.open(`https://www.google.com/search?q=${encodeURIComponent(universityName)}+application+portal`, '_blank', 'noopener')}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            Open application portal search
          </button>
          {!submitted && (
            <button
              type="button"
              disabled={!readyToSubmit || saving}
              onClick={() => void setSubmitted(true)}
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              Mark as submitted
            </button>
          )}
        </div>
        {!readyToSubmit && !submitted && (
          <p className="text-sm text-amber-700">Complete SOP, resume, and all checklist tasks before submitting.</p>
        )}
      </div>

      <aside className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm h-fit">
        <h3 className="text-base font-semibold text-gray-900">Submission state</h3>
        <p className={`mt-3 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
          submitted ? 'bg-green-100 text-green-700' : 'bg-blue-100 text-blue-700'
        }`}>
          {submitted ? 'Submitted' : 'In progress'}
        </p>
        <p className="mt-2 text-sm text-gray-600">
          Once submitted, edits are locked until you explicitly unlock from the hub header.
        </p>
      </aside>
    </section>
  );
}
