import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApplicationHub } from '../ApplicationHubContext';

const options = [
  { id: 'academic', label: 'Academic fit' },
  { id: 'program', label: 'Program alignment' },
  { id: 'career', label: 'Career goals' },
  { id: 'general', label: 'General interview' },
];

export default function InterviewRoute() {
  const navigate = useNavigate();
  const { submitted, universityId, universityName, interviews, createInterviewSession, completeInterviewSession, saving } = useApplicationHub();
  const [focus, setFocus] = useState('academic');
  const [sessionNote, setSessionNote] = useState('');
  const [completingSessionId, setCompletingSessionId] = useState('');

  return (
    <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className="xl:col-span-2 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900">Interview Prep</h2>
        <p className="mt-1 text-sm text-gray-600">
          Start a track-focused mock interview. Every session is logged for this university.
        </p>

        <div className="mt-5">
          <p className="text-sm font-medium text-gray-700 mb-2">Interview focus</p>
          <div className="flex flex-wrap gap-2">
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                disabled={submitted}
                onClick={() => setFocus(option.id)}
                className={`rounded-lg px-3.5 py-2 text-sm font-semibold ${
                  focus === option.id ? 'bg-indigo-600 text-white' : 'border border-gray-300 text-gray-700 hover:bg-gray-50'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4">
          <label className="block text-sm font-medium text-gray-700 mb-1.5">Session context (optional)</label>
          <textarea
            rows={3}
            disabled={submitted}
            value={sessionNote}
            onChange={(e) => setSessionNote(e.target.value)}
            placeholder="Add context like weak areas or target outcomes for this mock interview."
            className="w-full rounded-xl border border-gray-300 px-3 py-2.5 text-sm disabled:bg-gray-100"
          />
        </div>

        <div className="mt-4 flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={submitted || saving}
            onClick={async () => {
              const sessionId = await createInterviewSession(focus, sessionNote.trim() || undefined);
              const base = `/counsellor?mode=interview&university=${encodeURIComponent(universityName)}&focus=${encodeURIComponent(focus)}&universityId=${encodeURIComponent(universityId)}`;
              const url = sessionId ? `${base}&sessionId=${encodeURIComponent(sessionId)}` : base;
              navigate(url);
            }}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            Start interview
          </button>
        </div>
      </div>

      <aside className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm h-fit">
        <h3 className="text-base font-semibold text-gray-900">Past sessions</h3>
        {interviews.length === 0 ? (
          <p className="mt-3 text-sm text-gray-600">No sessions yet. Start your first mock round.</p>
        ) : (
          <ul className="mt-3 space-y-2.5">
            {interviews.map((session) => (
              <li key={session.id} className="rounded-lg border border-gray-200 p-3">
                <p className="text-sm font-semibold text-gray-900">{session.focus}</p>
                <p className="text-xs text-gray-500 mt-0.5">{new Date(session.startedAt).toLocaleString()}</p>
                {session.summary ? <p className="mt-1.5 text-sm text-gray-700">{session.summary}</p> : null}
                <div className="mt-2 flex items-center gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    session.status === 'completed' ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'
                  }`}>
                    {session.status}
                  </span>
                  {session.status !== 'completed' && (
                    <button
                      type="button"
                      disabled={submitted || saving}
                      onClick={async () => {
                        setCompletingSessionId(session.id);
                        await completeInterviewSession(session.id);
                        setCompletingSessionId('');
                      }}
                      className="text-xs font-semibold text-indigo-700 hover:underline disabled:opacity-60"
                    >
                      {completingSessionId === session.id ? 'Saving...' : 'Mark complete'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </aside>
    </section>
  );
}
