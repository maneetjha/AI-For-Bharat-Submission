import { API_BASE } from '../../config/api';
import { getAuthHeaders } from '../../utils/auth';
import type { ApplicationDocument, ChecklistItem, ResumeData, WorkspaceResponse } from './types';

async function parseJsonSafe(res: Response): Promise<any> {
  try {
    return await res.json();
  } catch {
    return {};
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers({
    ...getAuthHeaders(),
    ...(init?.headers || {}),
  });

  // Let the browser set the multipart boundary automatically for uploads.
  if (typeof FormData !== 'undefined' && init?.body instanceof FormData) {
    headers.delete('Content-Type');
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });
  const json = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(json?.message || 'Request failed');
  }
  return json as T;
}

export const applicationHubApi = {
  getShortlistUniversities: () =>
    request<{ universities: Array<{ id: string; name: string }> }>(`${API_BASE}/shortlist/universities`),

  lockShortlistUniversity: (payload: { universityId: string; universityName: string }) =>
    request<{ success?: boolean; message?: string }>(`${API_BASE}/shortlist/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getLockedUniversities: () =>
    request<{ lockedUniversities: Array<any> }>(`${API_BASE}/strategy/locked`),

  getWorkspace: (universityId: string) =>
    request<WorkspaceResponse>(`${API_BASE}/strategy/${encodeURIComponent(universityId)}/workspace`),

  saveSop: (universityId: string, payload: { prompt: string; draft: string; pdfViewUrl?: string | null }) =>
    request<{ sop: WorkspaceResponse['sop'] }>(`${API_BASE}/strategy/${encodeURIComponent(universityId)}/sop`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  draftSopFromProfile: (payload: { universityName?: string; prompt?: string }) =>
    request<{ draft: string }>(`${API_BASE}/strategy/sop/draft`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  saveSopPdf: (payload: { draft: string; universityName?: string; universityId?: string }) =>
    request<{ viewUrl?: string }>(`${API_BASE}/strategy/sop/save-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  saveResume: (universityId: string, data: ResumeData) =>
    request<{ resume: { data: ResumeData; updatedAt: string | null; completeness: number } }>(
      `${API_BASE}/strategy/${encodeURIComponent(universityId)}/resume`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data }),
      }
    ),

  saveResumePdf: (universityId: string, data: ResumeData) =>
    request<{ success: boolean; viewUrl?: string }>(`${API_BASE}/strategy/${encodeURIComponent(universityId)}/resume/save-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data }),
    }),

  saveChecklist: (universityId: string, items: ChecklistItem[]) =>
    request<{ checklist: ChecklistItem[] }>(`${API_BASE}/strategy/${encodeURIComponent(universityId)}/checklist`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    }),

  createInterviewSession: (universityId: string, payload: { focus: string; summary?: string }) =>
    request<{ session: any }>(`${API_BASE}/strategy/${encodeURIComponent(universityId)}/interviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  markInterviewCompleted: (universityId: string, sessionId: string, payload: { summary?: string }) =>
    request<{ session: any }>(`${API_BASE}/strategy/${encodeURIComponent(universityId)}/interviews/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed', summary: payload.summary || '' }),
    }),

  setSubmitted: (universityId: string, submitted: boolean) =>
    request<{ success: true; applicationSubmitted: boolean }>(`${API_BASE}/strategy/locked/submitted`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ universityId, submitted }),
    }),

  listDocuments: (params?: { universityId?: string; docType?: string }) => {
    const query = new URLSearchParams();
    if (params?.universityId) query.set('universityId', params.universityId);
    if (params?.docType) query.set('docType', params.docType);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return request<{ documents: ApplicationDocument[] }>(`${API_BASE}/documents${suffix}`);
  },

  uploadDocument: (payload: { file: File; universityId?: string | null; docType?: string }) => {
    const body = new FormData();
    body.append('file', payload.file);
    if (payload.universityId) body.append('universityId', payload.universityId);
    if (payload.docType) body.append('docType', payload.docType);
    return request<{ document: ApplicationDocument }>(`${API_BASE}/documents/upload`, {
      method: 'POST',
      body,
    });
  },

  updateDocument: (documentId: string, payload: { fileName?: string; docType?: string; universityId?: string | null }) =>
    request<{ document: ApplicationDocument }>(`${API_BASE}/documents/${encodeURIComponent(documentId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteDocument: (documentId: string) =>
    request<{ success: boolean }>(`${API_BASE}/documents/${encodeURIComponent(documentId)}`, {
      method: 'DELETE',
    }),

  getDocumentDownloadUrl: (documentId: string): string =>
    `${API_BASE}/documents/${encodeURIComponent(documentId)}/download`,
};
