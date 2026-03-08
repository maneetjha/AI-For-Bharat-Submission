export type ApplicationTabId = 'overview' | 'sop' | 'resume' | 'interview' | 'checklist' | 'submit';

export type LockedUniversity = {
  universityId: string;
  universityName: string;
  country: string;
  category: string;
  fitScore: number;
  lockedAt: string;
  applicationSubmitted?: boolean;
};

export type SopState = {
  prompt: string;
  draft: string;
  lastSavedAt: string | null;
  pdfViewUrl: string | null;
};

export type ResumeTemplateId = 'professional' | 'minimal' | 'compact';

export type ResumeHeader = {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
};

export type ResumeEducationEntry = {
  id: string;
  institution: string;
  degree: string;
  field: string;
  startYear: string;
  endYear: string;
  grade: string;
  location: string;
};

export type ResumeExperienceEntry = {
  id: string;
  company: string;
  role: string;
  location: string;
  startDate: string;
  endDate: string;
  bullets: string[];
};

export type ResumeProjectEntry = {
  id: string;
  name: string;
  stack: string;
  link: string;
  bullets: string[];
};

export type ResumeData = {
  template: ResumeTemplateId;
  header: ResumeHeader;
  summary: string;
  education: ResumeEducationEntry[];
  experience: ResumeExperienceEntry[];
  projects: ResumeProjectEntry[];
  skills: string[];
  pdfViewUrl?: string | null;
};

// Backward compatibility while old resume shape may still be in local state/DB.
export type LegacyResumeData = {
  fullName?: string;
  email?: string;
  phone?: string;
  location?: string;
  linkedin?: string;
  summary?: string;
  education?: string;
  experience?: string;
  projects?: string;
  skills?: string;
  template?: string;
  pdfViewUrl?: string | null;
};

export type ChecklistItem = {
  id: string;
  itemKey: string;
  label: string;
  done: boolean;
  linkRoute: ApplicationTabId | null;
  sortOrder: number;
};

export type InterviewSession = {
  id: string;
  focus: string;
  status: string;
  summary: string;
  startedAt: string;
  endedAt: string | null;
};

export type ApplicationDocument = {
  id: string;
  universityId: string | null;
  docType: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
};

export type Readiness = {
  sopReady: boolean;
  resumeReady: boolean;
  checklistProgress: number;
  overallProgress: number;
};

export type WorkspaceResponse = {
  university: {
    universityId: string;
    universityName: string;
    country: string;
    category: string;
    fitScore: number;
  };
  submitted: boolean;
  sop: SopState;
  resume: { data: ResumeData; updatedAt: string | null };
  checklist: ChecklistItem[];
  interviews: InterviewSession[];
  readiness: Readiness;
};
