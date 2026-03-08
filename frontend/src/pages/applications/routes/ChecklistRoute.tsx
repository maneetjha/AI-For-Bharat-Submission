import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApplicationHub } from '../ApplicationHubContext';
import type { ChecklistItem } from '../types';

function toRoute(linkRoute: string | null): string | null {
  if (!linkRoute) return null;
  if (['overview', 'sop', 'resume', 'interview', 'checklist', 'submit'].includes(linkRoute)) return linkRoute;
  return null;
}

export default function ChecklistRoute() {
  const navigate = useNavigate();
  const { submitted, universityId, checklist, saveChecklist, saving, setToast } = useApplicationHub();
  const [localItems, setLocalItems] = useState<ChecklistItem[]>(checklist);

  const progress = useMemo(() => {
    const done = localItems.filter((item) => item.done).length;
    return localItems.length > 0 ? Math.round((done / localItems.length) * 100) : 0;
  }, [localItems]);

  const sync = async (next: ChecklistItem[]) => {
    setLocalItems(next);
    try {
      await saveChecklist(next);
    } catch {
      setToast({ type: 'error', message: 'Checklist save failed. Retry in a moment.' });
    }
  };

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-gray-900">Checklist Workspace</h2>
          <p className="mt-1 text-sm text-gray-600">Track every application artifact until you are ready to submit.</p>
        </div>
        <div className="rounded-lg bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700">{progress}% complete</div>
      </div>

      <div className="mt-4 h-2.5 rounded-full bg-gray-200 overflow-hidden">
        <div className="h-full bg-gradient-to-r from-indigo-600 to-blue-500" style={{ width: `${progress}%` }} />
      </div>

      <ul className="mt-5 space-y-2.5">
        {localItems.map((item, idx) => (
          <li key={item.id} className="rounded-xl border border-gray-200 p-3">
            <div className="flex items-start gap-3">
              <button
                type="button"
                disabled={submitted || saving}
                onClick={() => {
                  const next = localItems.map((candidate) =>
                    candidate.id === item.id ? { ...candidate, done: !candidate.done } : candidate
                  );
                  void sync(next);
                }}
                className={`mt-0.5 h-5 w-5 shrink-0 rounded border-2 ${
                  item.done ? 'border-green-500 bg-green-500' : 'border-gray-300'
                }`}
                aria-label="toggle checklist item"
              />
              <div className="min-w-0 flex-1">
                <input
                  disabled={submitted || saving}
                  value={item.label}
                  onChange={(e) => {
                    const next = localItems.map((candidate) =>
                      candidate.id === item.id ? { ...candidate, label: e.target.value } : candidate
                    );
                    setLocalItems(next);
                  }}
                  onBlur={() => void sync(localItems)}
                  className={`w-full rounded-md border px-2.5 py-1.5 text-sm ${
                    item.done ? 'border-green-200 bg-green-50 text-green-800 line-through' : 'border-gray-200'
                  }`}
                />
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  {toRoute(item.linkRoute) && (
                    <button
                      type="button"
                      onClick={() => navigate(`/applications/${encodeURIComponent(universityId)}/${item.linkRoute}`)}
                      className="text-xs font-semibold text-indigo-700 hover:underline"
                    >
                      Open linked section
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={submitted || saving}
                    onClick={() => {
                      const next = localItems.filter((candidate) => candidate.id !== item.id)
                        .map((candidate, index) => ({ ...candidate, sortOrder: index + 1 }));
                      void sync(next);
                    }}
                    className="text-xs font-semibold text-red-700 hover:underline disabled:opacity-60"
                  >
                    Remove
                  </button>
                  <span className="text-xs text-gray-500">Order {idx + 1}</span>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-wrap gap-2.5">
        <button
          type="button"
          disabled={submitted || saving}
          onClick={() => {
            const next: ChecklistItem[] = [
              ...localItems,
              {
                id: `tmp-${Date.now()}`,
                itemKey: `custom-${Date.now()}`,
                label: 'New checklist item',
                done: false,
                linkRoute: null,
                sortOrder: localItems.length + 1,
              },
            ];
            void sync(next);
          }}
          className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
        >
          Add item
        </button>
        <button
          type="button"
          disabled={submitted || saving}
          onClick={() => void sync(localItems)}
          className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          Save checklist
        </button>
      </div>
    </section>
  );
}
