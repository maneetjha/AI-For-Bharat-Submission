import { useMemo, useState } from 'react';
import { API_ORIGIN } from '../../../config/api';
import { getAuthHeaders } from '../../../utils/auth';
import { applicationHubApi } from '../api';
import { useApplicationHub } from '../ApplicationHubContext';

function surroundSelection(textarea: HTMLTextAreaElement, before: string, after: string): string {
  const start = textarea.selectionStart || 0;
  const end = textarea.selectionEnd || 0;
  const value = textarea.value;
  const selected = value.slice(start, end);
  return `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
}

export default function SopRoute() {
  const { submitted, universityId, universityName, sop, saveSop, setToast } = useApplicationHub();
  const [prompt, setPrompt] = useState(sop.prompt || '');
  const [draft, setDraft] = useState(sop.draft || '');
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [savingPdf, setSavingPdf] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const wordCount = useMemo(() => (draft.trim() ? draft.trim().split(/\s+/).length : 0), [draft]);

  const handleSave = async () => {
    await saveSop({ prompt, draft, pdfViewUrl: sop.pdfViewUrl });
  };

  return (
    <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
      <div className="xl:col-span-2 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-bold text-gray-900">SOP Studio</h2>
          <p className="text-sm text-gray-500">{wordCount} words</p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1.5">Program prompt context</label>
          <textarea
            rows={3}
            disabled={submitted}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Add details you want emphasized: projects, goals, faculty interests, domain alignment."
            className="w-full rounded-xl border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-gray-100"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-sm font-medium text-gray-700">SOP Draft</label>
            {sop.lastSavedAt ? <span className="text-xs text-gray-500">Last saved {new Date(sop.lastSavedAt).toLocaleTimeString()}</span> : null}
          </div>
          <div className="rounded-xl border border-gray-300 overflow-hidden">
            <div className="flex items-center gap-1 border-b border-gray-200 bg-gray-50 p-1.5">
              <button
                type="button"
                disabled={submitted}
                onClick={() => {
                  const el = document.getElementById('sop-editor') as HTMLTextAreaElement | null;
                  if (!el) return;
                  setDraft(surroundSelection(el, '**', '**'));
                }}
                className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
              >
                Bold
              </button>
              <button
                type="button"
                disabled={submitted}
                onClick={() => {
                  const el = document.getElementById('sop-editor') as HTMLTextAreaElement | null;
                  if (!el) return;
                  setDraft(surroundSelection(el, '*', '*'));
                }}
                className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
              >
                Italic
              </button>
              <button
                type="button"
                disabled={submitted}
                onClick={() => setDraft((prev) => `${prev}\n- `)}
                className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
              >
                Bullet
              </button>
            </div>
            <textarea
              id="sop-editor"
              rows={18}
              disabled={submitted}
              value={draft}
              onBlur={handleSave}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Generate from profile or write your statement of purpose here."
              className="w-full px-3.5 py-3 text-sm text-gray-900 focus:outline-none disabled:bg-gray-100"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={submitted || loadingDraft}
            onClick={async () => {
              try {
                setLoadingDraft(true);
                const result = await applicationHubApi.draftSopFromProfile({
                  universityName,
                  prompt: prompt.trim() || 'Draft SOP from my profile for this university',
                });
                setDraft(result.draft || '');
                setToast({ type: 'success', message: 'SOP draft generated from profile context.' });
              } catch (error: any) {
                setToast({ type: 'error', message: error?.message || 'Failed to generate SOP draft.' });
              } finally {
                setLoadingDraft(false);
              }
            }}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loadingDraft ? 'Generating...' : 'Draft from profile'}
          </button>
          <button
            type="button"
            onClick={() => {
              const html = `
                <!doctype html>
                <html><head><meta charset="utf-8"/><title>SOP Preview</title></head>
                <body style="font-family: Inter, Arial, sans-serif; margin: 40px; color: #111827;">
                  <h1 style="margin: 0 0 16px;">Statement of Purpose</h1>
                  <pre style="white-space: pre-wrap; font-family: inherit; line-height: 1.7;">${draft.replace(/</g, '&lt;')}</pre>
                </body></html>
              `;
              const w = window.open('', '_blank');
              if (w) {
                w.document.write(html);
                w.document.close();
              } else {
                setToast({ type: 'error', message: 'Unable to open preview window.' });
              }
            }}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            Preview
          </button>
          <button
            type="button"
            disabled={submitted || savingPdf || !draft.trim()}
            onClick={async () => {
              try {
                setSavingPdf(true);
                const result = await applicationHubApi.saveSopPdf({ draft, universityName, universityId });
                await saveSop({ prompt, draft, pdfViewUrl: result.viewUrl || null });
                const viewUrl = result.viewUrl || null;
                if (!viewUrl) throw new Error('SOP PDF view URL missing.');
                const pdfRes = await fetch(`${API_ORIGIN}${viewUrl}`, {
                  headers: getAuthHeaders(),
                });
                if (!pdfRes.ok) throw new Error('Failed to load generated SOP PDF.');
                const blob = await pdfRes.blob();
                const fileName = `${(universityName || 'sop').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-sop.pdf`;
                const file = new File([blob], fileName, { type: 'application/pdf' });
                await applicationHubApi.uploadDocument({
                  file,
                  universityId,
                  docType: 'sop',
                });
                setToast({ type: 'success', message: 'SOP saved to Documents Vault.' });
              } catch (error: any) {
                setToast({ type: 'error', message: error?.message || 'Failed to save SOP to Documents Vault.' });
              } finally {
                setSavingPdf(false);
              }
            }}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {savingPdf ? 'Saving...' : 'Save to Document Vault'}
          </button>
          <button
            type="button"
            disabled={savingPdf || !draft.trim()}
            onClick={async () => {
              try {
                setSavingPdf(true);
                const result = await applicationHubApi.saveSopPdf({ draft, universityName, universityId });
                const viewUrl = result.viewUrl || null;
                await saveSop({ prompt, draft, pdfViewUrl: viewUrl });
                if (!viewUrl) throw new Error('SOP PDF view URL missing.');
                const pdfRes = await fetch(`${API_ORIGIN}${viewUrl}`, {
                  headers: getAuthHeaders(),
                });
                if (!pdfRes.ok) throw new Error('Failed to download generated SOP PDF.');
                const blob = await pdfRes.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${(universityName || 'sop').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-sop.pdf`;
                a.click();
                URL.revokeObjectURL(url);
              } catch (error: any) {
                setToast({ type: 'error', message: error?.message || 'Failed to download SOP PDF.' });
              } finally {
                setSavingPdf(false);
              }
            }}
            className="rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
          >
            Download
          </button>
          <button
            type="button"
            disabled={submitted || savingPdf || (!draft.trim() && !prompt.trim())}
            onClick={() => setShowDeleteConfirm(true)}
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
          >
            Delete
          </button>
        </div>
      </div>

      <aside className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm space-y-4 h-fit">
        <h3 className="text-base font-semibold text-gray-900">Quality checklist</h3>
        <ul className="space-y-2 text-sm text-gray-700">
          <li>Strong opening with motivation and direction.</li>
          <li>Specific academic/program fit signals.</li>
          <li>Evidence through projects and outcomes.</li>
          <li>Clear career outcome after graduation.</li>
          <li>Confident but realistic closing.</li>
        </ul>
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Recommended range</p>
          <p className="mt-1 text-sm text-gray-700">500 to 800 words for the primary draft.</p>
        </div>
      </aside>
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-gray-900">Delete SOP draft?</h3>
            <p className="mt-2 text-sm text-gray-600">
              This will clear your SOP prompt and draft for this university.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    setSavingPdf(true);
                    setPrompt('');
                    setDraft('');
                    await saveSop({ prompt: '', draft: '', pdfViewUrl: null });
                    setToast({ type: 'success', message: 'SOP draft deleted.' });
                  } catch (error: any) {
                    setToast({ type: 'error', message: error?.message || 'Failed to delete SOP draft.' });
                  } finally {
                    setSavingPdf(false);
                    setShowDeleteConfirm(false);
                  }
                }}
                className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
