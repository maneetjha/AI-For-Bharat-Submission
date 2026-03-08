import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Layout } from '../components/layout/Layout';
import { applicationHubApi } from './applications/api';
import type { ApplicationDocument, LockedUniversity } from './applications/types';
import { getAuthHeaders, getToken } from '../utils/auth';

const DOC_TYPE_OPTIONS = [
  { value: 'all', label: 'All Types' },
  { value: 'passport', label: 'Passport' },
  { value: 'transcript', label: 'Transcript' },
  { value: 'resume', label: 'Resume' },
  { value: 'sop', label: 'Statement of Purpose' },
  { value: 'lor', label: 'Letter of Recommendation' },
  { value: 'scorecard', label: 'Test Scorecard' },
  { value: 'admit_letter', label: 'Admission Letter' },
  { value: 'visa', label: 'Visa' },
  { value: 'financial', label: 'Financial Documents' },
  { value: 'general', label: 'General' },
] as const;

const formatBytes = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function DocumentsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [docs, setDocs] = useState<ApplicationDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState<LockedUniversity[]>([]);
  const [selectedUniversityId, setSelectedUniversityId] = useState<string>(searchParams.get('universityId') || '');
  const [selectedDocType, setSelectedDocType] = useState<string>(searchParams.get('docType') || 'all');
  const [uploadDocType, setUploadDocType] = useState('general');
  const [uploadUniversityId, setUploadUniversityId] = useState<string>('');
  const [editingDocId, setEditingDocId] = useState<string>('');
  const [editName, setEditName] = useState('');
  const isBusy = saving || uploading;

  const loadDocuments = async () => {
    try {
      setLoading(true);
      setError('');
      const data = await applicationHubApi.listDocuments({
        universityId: selectedUniversityId || undefined,
        docType: selectedDocType === 'all' ? undefined : selectedDocType,
      });
      setDocs(data.documents || []);
    } catch (e: any) {
      setError(e?.message || 'Failed to fetch documents');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    applicationHubApi.getLockedUniversities()
      .then((result) => {
        setLocked(result.lockedUniversities || []);
      })
      .catch(() => {
        setLocked([]);
      });
  }, [navigate]);

  useEffect(() => {
    const params = new URLSearchParams();
    if (selectedUniversityId) params.set('universityId', selectedUniversityId);
    if (selectedDocType && selectedDocType !== 'all') params.set('docType', selectedDocType);
    setSearchParams(params, { replace: true });
    void loadDocuments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedUniversityId, selectedDocType]);

  const sortedUniversities = useMemo(
    () => [...locked].sort((a, b) => a.universityName.localeCompare(b.universityName)),
    [locked]
  );

  const resetRenameState = () => {
    setEditingDocId('');
    setEditName('');
  };

  const saveRename = async (docId: string) => {
    const nextName = editName.trim();
    if (!nextName) {
      resetRenameState();
      return;
    }
    try {
      setSaving(true);
      await applicationHubApi.updateDocument(docId, { fileName: nextName });
      resetRenameState();
      await loadDocuments();
    } catch (e: any) {
      setError(e?.message || 'Failed to rename document');
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (file: File) => {
    try {
      setUploading(true);
      setError('');
      await applicationHubApi.uploadDocument({
        file,
        universityId: uploadUniversityId || undefined,
        docType: uploadDocType,
      });
      await loadDocuments();
    } catch (e: any) {
      setError(e?.message || 'Failed to upload file');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (doc: ApplicationDocument) => {
    try {
      setSaving(true);
      setError('');
      const res = await fetch(applicationHubApi.getDocumentDownloadUrl(doc.id), {
        headers: getAuthHeaders(),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json?.message || 'Failed to download document');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = doc.fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e?.message || 'Failed to download document');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Layout>
      <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/30 to-blue-100/30">
        <div className="max-w-7xl mx-auto px-6 sm:px-8 py-8 space-y-5">
          <section className="rounded-3xl border border-indigo-100 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold tracking-wide uppercase text-indigo-600">Documents Vault</p>
                <h1 className="mt-1 text-3xl font-extrabold text-gray-900">All Application Documents</h1>
                <p className="mt-1 text-sm text-gray-600">Store and manage passport, transcripts, SOP, resume, and other application files.</p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/strategy')}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Back to Strategy
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-gray-900">Upload document</h2>
            <div className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={uploadDocType}
                onChange={(e) => setUploadDocType(e.target.value)}
                className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
              >
                {DOC_TYPE_OPTIONS.filter((type) => type.value !== 'all').map((type) => (
                  <option key={type.value} value={type.value}>{type.label}</option>
                ))}
              </select>
              <select
                value={uploadUniversityId}
                onChange={(e) => setUploadUniversityId(e.target.value)}
                className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
              >
                <option value="">Global (no university tag)</option>
                {sortedUniversities.map((uni) => (
                  <option key={uni.universityId} value={uni.universityId}>{uni.universityName}</option>
                ))}
              </select>
              <label className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                {uploading ? 'Uploading...' : 'Choose file'}
                <input
                  type="file"
                  className="hidden"
                  disabled={isBusy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUpload(file);
                    e.currentTarget.value = '';
                  }}
                />
              </label>
            </div>
            <p className="mt-2 text-xs text-gray-500">Supported: PDF, DOC/DOCX, PNG, JPG, WEBP, TXT (max 8MB).</p>
          </section>

          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedUniversityId}
                onChange={(e) => setSelectedUniversityId(e.target.value)}
                className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
              >
                <option value="">All universities + global</option>
                {sortedUniversities.map((uni) => (
                  <option key={uni.universityId} value={uni.universityId}>{uni.universityName}</option>
                ))}
              </select>
              <select
                value={selectedDocType}
                onChange={(e) => setSelectedDocType(e.target.value)}
                className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
              >
                {DOC_TYPE_OPTIONS.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setSelectedUniversityId('');
                  setSelectedDocType('all');
                  void loadDocuments();
                }}
                className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Reset filters
              </button>
            </div>

            {error && <p className="mt-3 text-sm text-red-700">{error}</p>}

            <div className="mt-4 overflow-x-auto rounded-xl border border-gray-200">
              <table className="min-w-full table-fixed">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="w-[26%] px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase">File</th>
                    <th className="w-[18%] px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase">Type</th>
                    <th className="w-[24%] px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase">University</th>
                    <th className="w-[10%] px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase">Size</th>
                    <th className="w-[14%] px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase">Uploaded</th>
                    <th className="w-[22%] px-3 py-2 text-left text-xs font-semibold text-gray-600 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td className="px-3 py-4 text-sm text-gray-500" colSpan={6}>Loading documents...</td>
                    </tr>
                  ) : docs.length === 0 ? (
                    <tr>
                      <td className="px-3 py-4 text-sm text-gray-500" colSpan={6}>No documents found for this filter.</td>
                    </tr>
                  ) : docs.map((doc) => (
                    <tr key={doc.id} className="border-t border-gray-200 align-top hover:bg-slate-50/50">
                      <td className="px-3 py-3">
                        <p
                          className="truncate text-sm font-semibold text-gray-900"
                          title={doc.fileName}
                        >
                          {doc.fileName}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-sm text-gray-700">
                        <select
                          value={doc.docType}
                          onChange={async (e) => {
                            try {
                              setSaving(true);
                              await applicationHubApi.updateDocument(doc.id, { docType: e.target.value });
                              await loadDocuments();
                            } catch (err: any) {
                              setError(err?.message || 'Failed to update document type');
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs"
                        >
                          {DOC_TYPE_OPTIONS.filter((type) => type.value !== 'all').map((type) => (
                            <option key={type.value} value={type.value}>{type.label}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3 text-sm text-gray-700">
                        <select
                          value={doc.universityId || ''}
                          onChange={async (e) => {
                            try {
                              setSaving(true);
                              await applicationHubApi.updateDocument(doc.id, { universityId: e.target.value || null });
                              await loadDocuments();
                            } catch (err: any) {
                              setError(err?.message || 'Failed to update document university tag');
                            } finally {
                              setSaving(false);
                            }
                          }}
                          className="w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs"
                        >
                          <option value="">Global</option>
                          {sortedUniversities.map((uni) => (
                            <option key={uni.universityId} value={uni.universityId}>{uni.universityName}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-3 text-sm text-gray-700">{formatBytes(doc.sizeBytes)}</td>
                      <td className="px-3 py-3 text-sm text-gray-700">
                        {new Date(doc.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-3 text-sm">
                        <div className="w-full max-w-[280px] space-y-2">
                          <div className="flex flex-wrap items-center gap-3">
                            <button
                              type="button"
                              onClick={() => void handleDownload(doc)}
                              className="font-medium text-indigo-700 hover:text-indigo-900"
                            >
                              Download
                            </button>
                            {editingDocId !== doc.id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDocId(doc.id);
                                  setEditName(doc.fileName);
                                }}
                                className="font-medium text-gray-700 hover:text-gray-900"
                              >
                                Rename
                              </button>
                            )}
                            {editingDocId !== doc.id && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    setSaving(true);
                                    await applicationHubApi.deleteDocument(doc.id);
                                    await loadDocuments();
                                  } catch (e: any) {
                                    setError(e?.message || 'Failed to delete document');
                                  } finally {
                                    setSaving(false);
                                  }
                                }}
                                className="font-medium text-red-700 hover:text-red-900"
                              >
                                Delete
                              </button>
                            )}
                          </div>
                          {editingDocId === doc.id && (
                            <div className="rounded-lg border border-gray-200 bg-gray-50 p-2">
                              <input
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void saveRename(doc.id);
                                  }
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    resetRenameState();
                                  }
                                }}
                                className="w-full rounded-md border border-gray-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                              <div className="mt-2 flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => void saveRename(doc.id)}
                                  className="text-xs font-semibold text-gray-800 hover:text-black"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={resetRenameState}
                                  className="text-xs font-medium text-gray-500 hover:text-gray-700"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      setSaving(true);
                                      await applicationHubApi.deleteDocument(doc.id);
                                      resetRenameState();
                                      await loadDocuments();
                                    } catch (e: any) {
                                      setError(e?.message || 'Failed to delete document');
                                    } finally {
                                      setSaving(false);
                                    }
                                  }}
                                  className="text-xs font-semibold text-red-700 hover:text-red-900"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </Layout>
  );
}
