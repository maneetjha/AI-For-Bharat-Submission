import { createContext, useContext } from 'react';
import type { ChecklistItem, InterviewSession, Readiness, ResumeData, SopState } from './types';

type Toast = { type: 'success' | 'error' | 'info'; message: string } | null;

export type ApplicationHubContextValue = {
  universityId: string;
  universityName: string;
  country: string;
  category: string;
  fitScore: number;
  submitted: boolean;
  sop: SopState;
  resume: ResumeData;
  checklist: ChecklistItem[];
  interviews: InterviewSession[];
  readiness: Readiness;
  loading: boolean;
  saving: boolean;
  toast: Toast;
  setToast: (toast: Toast) => void;
  refreshWorkspace: () => Promise<void>;
  saveSop: (payload: { prompt: string; draft: string; pdfViewUrl?: string | null }) => Promise<void>;
  saveResume: (data: ResumeData) => Promise<void>;
  saveChecklist: (items: ChecklistItem[]) => Promise<void>;
  setSubmitted: (submitted: boolean) => Promise<void>;
  createInterviewSession: (focus: string, summary?: string) => Promise<string | null>;
  completeInterviewSession: (sessionId: string, summary?: string) => Promise<void>;
};

export const ApplicationHubContext = createContext<ApplicationHubContextValue | null>(null);

export function useApplicationHub(): ApplicationHubContextValue {
  const ctx = useContext(ApplicationHubContext);
  if (!ctx) {
    throw new Error('useApplicationHub must be used inside ApplicationHubContext provider.');
  }
  return ctx;
}
