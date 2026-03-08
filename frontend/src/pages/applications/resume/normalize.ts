import type {
  LegacyResumeData,
  ResumeData,
  ResumeEducationEntry,
  ResumeExperienceEntry,
  ResumeProjectEntry,
  ResumeTemplateId,
} from '../types';

const createId = (prefix: string): string => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;

const parseLines = (text: string): string[] =>
  String(text || '')
    .split(/\n+/)
    .map((line) => line.replace(/^\s*[-*]\s*/, '').trim())
    .filter(Boolean);

const parseLegacyEducation = (text: string): ResumeEducationEntry[] => {
  const lines = parseLines(text);
  if (lines.length === 0) {
    return [{
      id: createId('edu'),
      institution: '',
      degree: '',
      field: '',
      startYear: '',
      endYear: '',
      grade: '',
      location: '',
    }];
  }

  return lines.map((line, index) => ({
    id: createId('edu'),
    institution: line,
    degree: index === 0 ? 'Degree' : '',
    field: '',
    startYear: '',
    endYear: '',
    grade: '',
    location: '',
  }));
};

const parseLegacyExperience = (text: string): ResumeExperienceEntry[] => {
  const lines = parseLines(text);
  if (lines.length === 0) {
    return [{
      id: createId('exp'),
      company: '',
      role: '',
      location: '',
      startDate: '',
      endDate: '',
      bullets: [''],
    }];
  }

  return [{
    id: createId('exp'),
    company: '',
    role: lines[0] || '',
    location: '',
    startDate: '',
    endDate: '',
    bullets: lines.slice(1).length > 0 ? lines.slice(1) : [''],
  }];
};

const parseLegacyProjects = (text: string): ResumeProjectEntry[] => {
  const lines = parseLines(text);
  if (lines.length === 0) {
    return [{
      id: createId('proj'),
      name: '',
      stack: '',
      link: '',
      bullets: [''],
    }];
  }
  return [{
    id: createId('proj'),
    name: lines[0] || '',
    stack: '',
    link: '',
    bullets: lines.slice(1).length > 0 ? lines.slice(1) : [''],
  }];
};

const validTemplate = (v: unknown): ResumeTemplateId =>
  v === 'professional' || v === 'minimal' || v === 'compact' ? v : 'professional';

export const getDefaultResumeData = (): ResumeData => ({
  template: 'professional',
  header: {
    fullName: '',
    email: '',
    phone: '',
    location: '',
    linkedin: '',
  },
  summary: '',
  education: [{
    id: createId('edu'),
    institution: '',
    degree: '',
    field: '',
    startYear: '',
    endYear: '',
    grade: '',
    location: '',
  }],
  experience: [{
    id: createId('exp'),
    company: '',
    role: '',
    location: '',
    startDate: '',
    endDate: '',
    bullets: [''],
  }],
  projects: [{
    id: createId('proj'),
    name: '',
    stack: '',
    link: '',
    bullets: [''],
  }],
  skills: [],
  pdfViewUrl: null,
});

export const normalizeResumeData = (input: unknown): ResumeData => {
  const def = getDefaultResumeData();
  if (!input || typeof input !== 'object') return def;
  const raw = input as Record<string, unknown>;

  // New shape
  if (raw.header && typeof raw.header === 'object') {
    const header = raw.header as Record<string, unknown>;
    return {
      template: validTemplate(raw.template),
      header: {
        fullName: String(header.fullName || ''),
        email: String(header.email || ''),
        phone: String(header.phone || ''),
        location: String(header.location || ''),
        linkedin: String(header.linkedin || ''),
      },
      summary: String(raw.summary || ''),
      education: Array.isArray(raw.education)
        ? (raw.education as ResumeEducationEntry[]).map((item) => ({
          id: String(item.id || createId('edu')),
          institution: String(item.institution || ''),
          degree: String(item.degree || ''),
          field: String(item.field || ''),
          startYear: String(item.startYear || ''),
          endYear: String(item.endYear || ''),
          grade: String(item.grade || ''),
          location: String(item.location || ''),
        }))
        : def.education,
      experience: Array.isArray(raw.experience)
        ? (raw.experience as ResumeExperienceEntry[]).map((item) => ({
          id: String(item.id || createId('exp')),
          company: String(item.company || ''),
          role: String(item.role || ''),
          location: String(item.location || ''),
          startDate: String(item.startDate || ''),
          endDate: String(item.endDate || ''),
          bullets: Array.isArray(item.bullets) ? item.bullets.map((b) => String(b || '')) : [''],
        }))
        : def.experience,
      projects: Array.isArray(raw.projects)
        ? (raw.projects as ResumeProjectEntry[]).map((item) => ({
          id: String(item.id || createId('proj')),
          name: String(item.name || ''),
          stack: String(item.stack || ''),
          link: String(item.link || ''),
          bullets: Array.isArray(item.bullets) ? item.bullets.map((b) => String(b || '')) : [''],
        }))
        : def.projects,
      skills: Array.isArray(raw.skills)
        ? raw.skills.map((s) => String(s || '')).filter(Boolean)
        : [],
      pdfViewUrl: raw.pdfViewUrl ? String(raw.pdfViewUrl) : null,
    };
  }

  // Legacy shape
  const legacy = raw as LegacyResumeData;
  return {
    template: validTemplate(legacy.template),
    header: {
      fullName: String(legacy.fullName || ''),
      email: String(legacy.email || ''),
      phone: String(legacy.phone || ''),
      location: String(legacy.location || ''),
      linkedin: String(legacy.linkedin || ''),
    },
    summary: String(legacy.summary || ''),
    education: parseLegacyEducation(String(legacy.education || '')),
    experience: parseLegacyExperience(String(legacy.experience || '')),
    projects: parseLegacyProjects(String(legacy.projects || '')),
    skills: parseLines(String(legacy.skills || '')).flatMap((line) => line.split(',')).map((s) => s.trim()).filter(Boolean),
    pdfViewUrl: legacy.pdfViewUrl || null,
  };
};

export const resumeWordCount = (resume: ResumeData): number => {
  const words = [
    resume.header.fullName,
    resume.header.location,
    resume.summary,
    ...resume.education.flatMap((e) => [e.institution, e.degree, e.field, e.grade, e.location]),
    ...resume.experience.flatMap((e) => [e.company, e.role, e.location, ...e.bullets]),
    ...resume.projects.flatMap((p) => [p.name, p.stack, p.link, ...p.bullets]),
    ...resume.skills,
  ].join(' ');
  return words.trim() ? words.trim().split(/\s+/).length : 0;
};

export const resumeCompleteness = (resume: ResumeData): number => {
  const checks = [
    Boolean(resume.header.fullName && resume.header.email),
    resume.summary.trim().length >= 80,
    resume.education.some((e) => e.institution.trim().length > 0 && e.degree.trim().length > 0),
    resume.experience.some((e) => e.role.trim().length > 0 && e.bullets.some((b) => b.trim().length > 0)),
    resume.projects.some((p) => p.name.trim().length > 0 && p.bullets.some((b) => b.trim().length > 0)),
    resume.skills.length >= 6,
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
};
