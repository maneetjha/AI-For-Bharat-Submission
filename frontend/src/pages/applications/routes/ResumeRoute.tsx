import { useEffect, useMemo, useRef, useState } from 'react';
import { API_ORIGIN } from '../../../config/api';
import { getAuthHeaders } from '../../../utils/auth';
import { applicationHubApi } from '../api';
import { useApplicationHub } from '../ApplicationHubContext';
import type { ResumeData } from '../types';
import { buildResumeHtml } from '../resume/renderers';
import { getDefaultResumeData, normalizeResumeData, resumeCompleteness, resumeWordCount } from '../resume/normalize';

const getResumeNameStorageKey = (universityId: string) => `application-hub:resume-doc-name:${universityId}`;

export default function ResumeRoute() {
  const { submitted, universityId, universityName, resume, saveResume, setToast } = useApplicationHub();
  const [local, setLocal] = useState<ResumeData>(normalizeResumeData(resume));
  const [saving, setSaving] = useState(false);
  const [autosaving, setAutosaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [viewMode, setViewMode] = useState<'start' | 'templates' | 'template-preview' | 'editor'>('start');
  const [selectedTemplate, setSelectedTemplate] = useState<ResumeData['template'] | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [resumeDocName, setResumeDocName] = useState('');
  const [newResumeName, setNewResumeName] = useState('');
  const editVersionRef = useRef(0);
  const lastUniversityIdRef = useRef(universityId);

  useEffect(() => {
    const universityChanged = lastUniversityIdRef.current !== universityId;
    if (universityChanged) {
      lastUniversityIdRef.current = universityId;
    }
    if (dirty && !universityChanged) return;
    setLocal(normalizeResumeData(resume));
    setDirty(false);
  }, [dirty, resume, universityId]);

  const score = useMemo(() => {
    const pct = resumeCompleteness(local);
    const suggestions: string[] = [];
    if (!local.header.fullName || !local.header.email) suggestions.push('Add complete personal details (name + email).');
    if (local.summary.trim().length < 90) suggestions.push('Expand summary with clear profile + outcomes.');
    if (!local.education.some((entry) => entry.institution.trim() && entry.degree.trim())) suggestions.push('Add at least one complete education entry.');
    if (!local.experience.some((entry) => entry.role.trim() && entry.bullets.some((bullet) => bullet.trim()))) suggestions.push('Add measurable bullets in experience.');
    if (!local.projects.some((entry) => entry.name.trim() && entry.bullets.some((bullet) => bullet.trim()))) suggestions.push('Add project entries with impact bullets.');
    if (local.skills.length < 8) suggestions.push('Add at least 8 ATS-friendly skills.');
    return { pct, suggestions };
  }, [local]);

  useEffect(() => {
    try {
      const savedName = localStorage.getItem(getResumeNameStorageKey(universityId)) || '';
      setResumeDocName(savedName);
      setNewResumeName(savedName);
    } catch {
      setResumeDocName('');
      setNewResumeName('');
    }
  }, [universityId]);

  useEffect(() => {
    if (submitted || !dirty || viewMode !== 'editor') return;
    const saveVersion = editVersionRef.current;
    const snapshot = local;
    const timer = setTimeout(async () => {
      try {
        setAutosaving(true);
        await saveResume(snapshot);
        if (editVersionRef.current === saveVersion) {
          setDirty(false);
        }
      } catch {
        // toast already handled by context
      } finally {
        setAutosaving(false);
      }
    }, 900);
    return () => clearTimeout(timer);
  }, [dirty, local, saveResume, submitted, viewMode]);

  const update = (patch: Partial<ResumeData>) => {
    editVersionRef.current += 1;
    setLocal((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  };

  const updateHeader = (patch: Partial<ResumeData['header']>) => {
    editVersionRef.current += 1;
    setLocal((prev) => ({ ...prev, header: { ...prev.header, ...patch } }));
    setDirty(true);
  };

  const createEducationEntry = () => ({
    id: `edu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    institution: '',
    degree: '',
    field: '',
    startYear: '',
    endYear: '',
    grade: '',
    location: '',
  });

  const createExperienceEntry = () => ({
    id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    company: '',
    role: '',
    location: '',
    startDate: '',
    endDate: '',
    bullets: [''],
  });

  const createProjectEntry = () => ({
    id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    stack: '',
    link: '',
    bullets: [''],
  });

  const clearEducationEntry = (index: number) => {
    const next = [...local.education];
    next[index] = {
      ...next[index],
      institution: '',
      degree: '',
      field: '',
      startYear: '',
      endYear: '',
      grade: '',
      location: '',
    };
    update({ education: next });
  };

  const clearExperienceEntry = (index: number) => {
    const next = [...local.experience];
    next[index] = {
      ...next[index],
      company: '',
      role: '',
      location: '',
      startDate: '',
      endDate: '',
      bullets: [''],
    };
    update({ experience: next });
  };

  const clearProjectEntry = (index: number) => {
    const next = [...local.projects];
    next[index] = {
      ...next[index],
      name: '',
      stack: '',
      link: '',
      bullets: [''],
    };
    update({ projects: next });
  };

  const templateOptions: Array<{ id: ResumeData['template']; title: string; subtitle: string }> = [
    { id: 'professional', title: 'Professional', subtitle: 'Balanced structure for most university and ATS workflows.' },
    { id: 'minimal', title: 'Minimal', subtitle: 'Clean and light style with sharp readability.' },
    { id: 'compact', title: 'Compact', subtitle: 'Dense layout to fit more achievements on one page.' },
  ];

  const buildTemplateSampleData = (template: ResumeData['template']): ResumeData => ({
    ...getDefaultResumeData(),
    template,
    header: {
      fullName: 'Aarav Sharma',
      email: 'aarav.sharma@email.com',
      phone: '+91 98XXX XXXXX',
      location: 'Bengaluru, India',
      linkedin: 'linkedin.com/in/aaravsharma',
    },
    summary:
      'Computer Science graduate focused on AI and distributed systems. Built production-ready student tools with measurable impact and strong ownership across backend and product delivery.',
    education: [{
      id: 'edu-sample-1',
      institution: 'ABC Institute of Technology',
      degree: 'B.Tech',
      field: 'Computer Science',
      startYear: '2020',
      endYear: '2024',
      grade: '8.7/10',
      location: 'India',
    }],
    experience: [{
      id: 'exp-sample-1',
      company: 'TechNova Labs',
      role: 'Software Engineering Intern',
      location: 'Remote',
      startDate: 'Jan 2024',
      endDate: 'Jun 2024',
      bullets: [
        'Implemented API optimizations that reduced endpoint latency by 32%.',
        'Shipped resume parsing and scoring workflows used by 1,500+ users.',
      ],
    }],
    projects: [{
      id: 'proj-sample-1',
      name: 'AI Counsellor Platform',
      stack: 'React, Node.js, PostgreSQL, AWS Bedrock',
      link: 'github.com/example/ai-counsellor',
      bullets: [
        'Designed application guidance workflows for SOP, resume, and checklist operations.',
        'Integrated model fallback and resilience guards for stable response quality.',
      ],
    }],
    skills: ['TypeScript', 'React', 'Node.js', 'PostgreSQL', 'Prisma', 'AWS', 'REST APIs', 'System Design'],
  });

  const handleStartNewResumeFromTemplate = (template: ResumeData['template']) => {
    const finalName = newResumeName.trim();
    if (!finalName) {
      setToast({ type: 'error', message: 'Please enter a resume file name first.' });
      return;
    }
    const fresh = getDefaultResumeData();
    fresh.template = template;
    editVersionRef.current += 1;
    setLocal(fresh);
    setDirty(true);
    setResumeDocName(finalName);
    try {
      localStorage.setItem(getResumeNameStorageKey(universityId), finalName);
    } catch {
      // ignore storage errors
    }
    setSelectedTemplate(template);
    setViewMode('editor');
    setToast({ type: 'success', message: `${template[0].toUpperCase() + template.slice(1)} template selected. Start editing your new resume.` });
  };

  const hasContent = useMemo(() => {
    if (local.summary.trim()) return true;
    if (local.header.fullName.trim() || local.header.email.trim() || local.header.phone.trim() || local.header.location.trim() || local.header.linkedin.trim()) return true;
    if (local.skills.some((skill) => skill.trim())) return true;
    if (local.education.some((item) => [item.institution, item.degree, item.field, item.startYear, item.endYear, item.grade, item.location].some((v) => String(v || '').trim()))) return true;
    if (local.experience.some((item) => [item.company, item.role, item.location, item.startDate, item.endDate, ...item.bullets].some((v) => String(v || '').trim()))) return true;
    if (local.projects.some((item) => [item.name, item.stack, item.link, ...item.bullets].some((v) => String(v || '').trim()))) return true;
    return false;
  }, [local]);

  const words = useMemo(() => resumeWordCount(local), [local]);

  if (viewMode === 'start') {
    return (
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="text-2xl font-bold text-gray-900">Resume Lab</h2>
          <p className="mt-1 text-sm text-gray-600">
            Start fresh with a template or continue your current draft.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={submitted}
              onClick={() => {
                setNewResumeName(resumeDocName || '');
                setViewMode('templates');
              }}
              className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              Start New Resume
            </button>
          </div>
        </div>

        <aside className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm h-fit">
          <h3 className="text-base font-semibold text-gray-900">Draft Status</h3>
          {hasContent ? (
            <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3">
              <p className="text-sm font-semibold text-indigo-900">Saved Draft</p>
              <p className="mt-1 text-sm text-indigo-800 break-all">{resumeDocName || 'untitled-resume'}</p>
              <button
                type="button"
                onClick={() => setViewMode('editor')}
                className="mt-3 w-full rounded-lg border border-indigo-300 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
              >
                Continue Editing
              </button>
            </div>
          ) : (
            <p className="mt-3 text-sm text-gray-600">No previous resume draft found for this university.</p>
          )}
        </aside>
      </section>
    );
  }

  if (viewMode === 'templates') {
    return (
      <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">Choose a Template</h2>
            <p className="mt-1 text-sm text-gray-600">Select one to view a full-page sample before starting.</p>
          </div>
          <button
            type="button"
            onClick={() => setViewMode('start')}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
          >
            Back
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-gray-200 bg-gray-50 p-4">
          <label className="text-xs font-semibold uppercase tracking-wide text-gray-600">Resume file name</label>
          <input
            value={newResumeName}
            onChange={(e) => setNewResumeName(e.target.value)}
            placeholder="e.g. ManeetJha_MSCS_Resume"
            className="mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm"
          />
          <p className="mt-1 text-xs text-gray-500">This name appears on saved draft and download file.</p>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-3">
          {templateOptions.map((option) => (
            <article key={option.id} className="flex h-full flex-col rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-base font-semibold text-gray-900">{option.title}</p>
              <p className="mt-1 text-sm text-gray-600">{option.subtitle}</p>
              <button
                type="button"
                onClick={() => {
                  if (!newResumeName.trim()) {
                    setToast({ type: 'error', message: 'Enter a resume file name before previewing templates.' });
                    return;
                  }
                  setSelectedTemplate(option.id);
                  setViewMode('template-preview');
                }}
                className="mt-auto pt-4 w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Preview Template
              </button>
            </article>
          ))}
        </div>
      </section>
    );
  }

  if (viewMode === 'template-preview' && selectedTemplate) {
    const selected = templateOptions.find((item) => item.id === selectedTemplate);
    const sampleHtml = buildResumeHtml(buildTemplateSampleData(selectedTemplate), universityName || 'Sample University');
    return (
      <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">{selected?.title || 'Template'} sample</h2>
            <p className="mt-1 text-sm text-gray-600">{selected?.subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode('templates')}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Back
            </button>
            <button
              type="button"
              disabled={submitted}
              onClick={() => handleStartNewResumeFromTemplate(selectedTemplate)}
              className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              Use This Template
            </button>
          </div>
        </div>
        <div className="mt-4 h-[72vh] overflow-auto rounded-xl border border-gray-200 bg-gray-50">
          <iframe
            title="Resume template sample"
            className="h-[125%] w-[125%] origin-top-left scale-[0.8] bg-white"
            srcDoc={sampleHtml}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold text-gray-900">Resume Lab</h2>
          <div className="flex items-center gap-2">
            {autosaving ? <span className="text-xs text-amber-700">Autosaving...</span> : null}
            {dirty ? <span className="text-xs text-gray-500">Unsaved changes</span> : <span className="text-xs text-green-700">Saved</span>}
            <div className="rounded-lg bg-indigo-50 px-3 py-1.5 text-sm font-semibold text-indigo-700">Completeness {score.pct}%</div>
          </div>
        </div>
        <div className="mt-3 h-2 rounded-full bg-gray-200 overflow-hidden">
          <div className="h-full bg-gradient-to-r from-indigo-600 to-blue-500" style={{ width: `${score.pct}%` }} />
        </div>
        <p className="mt-2 text-xs text-gray-500">{words} words</p>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-3">
          <input disabled={submitted} value={local.header.fullName} onChange={(e) => updateHeader({ fullName: e.target.value })} placeholder="Full name" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm disabled:bg-gray-100" />
          <input disabled={submitted} value={local.header.email} onChange={(e) => updateHeader({ email: e.target.value })} placeholder="Email" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm disabled:bg-gray-100" />
          <input disabled={submitted} value={local.header.phone} onChange={(e) => updateHeader({ phone: e.target.value })} placeholder="Phone" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm disabled:bg-gray-100" />
          <input disabled={submitted} value={local.header.location} onChange={(e) => updateHeader({ location: e.target.value })} placeholder="Location" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm disabled:bg-gray-100" />
          <input disabled={submitted} value={local.header.linkedin} onChange={(e) => updateHeader({ linkedin: e.target.value })} placeholder="LinkedIn URL" className="rounded-lg border border-gray-300 px-3 py-2.5 text-sm md:col-span-2 disabled:bg-gray-100" />
        </div>

        <div className="mt-4 space-y-3">
          <textarea disabled={submitted} value={local.summary} onChange={(e) => update({ summary: e.target.value })} rows={4} placeholder="Professional summary (program fit + outcomes)" className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm disabled:bg-gray-100" />
        </div>

        <div className="mt-4 space-y-3">
          <h3 className="text-sm font-semibold text-gray-900">Education</h3>
          {local.education.map((entry, index) => (
            <div key={entry.id} className="rounded-lg border border-gray-200 p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Education {index + 1}</p>
                <button
                  type="button"
                  disabled={submitted}
                  onClick={() => {
                    if (local.education.length > 1) {
                      update({ education: local.education.filter((_, i) => i !== index) });
                      return;
                    }
                    clearEducationEntry(index);
                  }}
                  className="text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-50"
                >
                  {local.education.length > 1 ? 'Remove' : 'Clear'}
                </button>
              </div>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              <input disabled={submitted} value={entry.institution} onChange={(e) => {
                const next = [...local.education];
                next[index] = { ...entry, institution: e.target.value };
                update({ education: next });
              }} placeholder="Institution" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
              <input disabled={submitted} value={entry.degree} onChange={(e) => {
                const next = [...local.education];
                next[index] = { ...entry, degree: e.target.value };
                update({ education: next });
              }} placeholder="Degree" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
              <input disabled={submitted} value={entry.field} onChange={(e) => {
                const next = [...local.education];
                next[index] = { ...entry, field: e.target.value };
                update({ education: next });
              }} placeholder="Field" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
              <input disabled={submitted} value={entry.location} onChange={(e) => {
                const next = [...local.education];
                next[index] = { ...entry, location: e.target.value };
                update({ education: next });
              }} placeholder="Location" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
              <input disabled={submitted} value={entry.startYear} onChange={(e) => {
                const next = [...local.education];
                next[index] = { ...entry, startYear: e.target.value };
                update({ education: next });
              }} placeholder="Start year" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
              <input disabled={submitted} value={entry.endYear} onChange={(e) => {
                const next = [...local.education];
                next[index] = { ...entry, endYear: e.target.value };
                update({ education: next });
              }} placeholder="End year" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
              </div>
            </div>
          ))}
          <button type="button" disabled={submitted} onClick={() => update({
            education: [...local.education, createEducationEntry()],
          })} className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">Add education</button>
        </div>

        <div className="mt-4 space-y-3">
          <h3 className="text-sm font-semibold text-gray-900">Experience</h3>
          {local.experience.map((entry, index) => (
            <div key={entry.id} className="rounded-lg border border-gray-200 p-3 space-y-2">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Experience {index + 1}</p>
                <button
                  type="button"
                  disabled={submitted}
                  onClick={() => {
                    if (local.experience.length > 1) {
                      update({ experience: local.experience.filter((_, i) => i !== index) });
                      return;
                    }
                    clearExperienceEntry(index);
                  }}
                  className="text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-50"
                >
                  {local.experience.length > 1 ? 'Remove' : 'Clear'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <input disabled={submitted} value={entry.role} onChange={(e) => {
                  const next = [...local.experience];
                  next[index] = { ...entry, role: e.target.value };
                  update({ experience: next });
                }} placeholder="Role" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
                <input disabled={submitted} value={entry.company} onChange={(e) => {
                  const next = [...local.experience];
                  next[index] = { ...entry, company: e.target.value };
                  update({ experience: next });
                }} placeholder="Company" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
              </div>
              <textarea disabled={submitted} value={entry.bullets.join('\n')} onChange={(e) => {
                const next = [...local.experience];
                next[index] = { ...entry, bullets: e.target.value.split('\n') };
                update({ experience: next });
              }} rows={4} placeholder="One bullet per line" className="w-full rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
            </div>
          ))}
          <button type="button" disabled={submitted} onClick={() => update({
            experience: [...local.experience, createExperienceEntry()],
          })} className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">Add experience</button>
        </div>

        <div className="mt-4 space-y-3">
          <h3 className="text-sm font-semibold text-gray-900">Projects</h3>
          {local.projects.map((entry, index) => (
            <div key={entry.id} className="rounded-lg border border-gray-200 p-3 space-y-2">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Project {index + 1}</p>
                <button
                  type="button"
                  disabled={submitted}
                  onClick={() => {
                    if (local.projects.length > 1) {
                      update({ projects: local.projects.filter((_, i) => i !== index) });
                      return;
                    }
                    clearProjectEntry(index);
                  }}
                  className="text-xs font-medium text-red-600 hover:text-red-700 disabled:opacity-50"
                >
                  {local.projects.length > 1 ? 'Remove' : 'Clear'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                <input disabled={submitted} value={entry.name} onChange={(e) => {
                  const next = [...local.projects];
                  next[index] = { ...entry, name: e.target.value };
                  update({ projects: next });
                }} placeholder="Project name" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
                <input disabled={submitted} value={entry.stack} onChange={(e) => {
                  const next = [...local.projects];
                  next[index] = { ...entry, stack: e.target.value };
                  update({ projects: next });
                }} placeholder="Stack / tools" className="rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
              </div>
              <textarea disabled={submitted} value={entry.bullets.join('\n')} onChange={(e) => {
                const next = [...local.projects];
                next[index] = { ...entry, bullets: e.target.value.split('\n') };
                update({ projects: next });
              }} rows={3} placeholder="Project bullets" className="w-full rounded border border-gray-300 px-2 py-2 text-sm disabled:bg-gray-100" />
            </div>
          ))}
          <button type="button" disabled={submitted} onClick={() => update({
            projects: [...local.projects, createProjectEntry()],
          })} className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-60">Add project</button>
        </div>

        <div className="mt-4 space-y-3">
          <h3 className="text-sm font-semibold text-gray-900">Skills</h3>
          <textarea disabled={submitted} value={local.skills.join(', ')} onChange={(e) => update({ skills: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} rows={2} placeholder="Comma-separated skills" className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm disabled:bg-gray-100" />
        </div>

        <div className="mt-5 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => {
              const html = buildResumeHtml(local, universityName);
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
            disabled={submitted || saving}
            onClick={async () => {
              try {
                setSaving(true);
                const snapshot = local;
                const result = await applicationHubApi.saveResumePdf(universityId, snapshot);
                const viewUrl = result.viewUrl || `/api/strategy/resume/pdf/${encodeURIComponent(universityId)}`;
                const pdfRes = await fetch(`${API_ORIGIN}${viewUrl}`, {
                  headers: getAuthHeaders(),
                });
                if (!pdfRes.ok) {
                  throw new Error('Failed to load generated resume PDF.');
                }
                const blob = await pdfRes.blob();
                const baseName = (resumeDocName || snapshot.header.fullName || universityName || 'resume')
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/(^-|-$)/g, '');
                const fileName = `${baseName || 'resume'}-resume.pdf`;
                const file = new File([blob], fileName, { type: 'application/pdf' });
                await applicationHubApi.uploadDocument({
                  file,
                  universityId,
                  docType: 'resume',
                });
                editVersionRef.current += 1;
                const nextLocal = { ...snapshot, pdfViewUrl: viewUrl };
                setLocal(nextLocal);
                await saveResume(nextLocal);
                setDirty(false);
                setToast({ type: 'success', message: 'Resume saved to Documents Vault.' });
              } catch (error: any) {
                setToast({ type: 'error', message: error?.message || 'Failed to save resume to Documents Vault.' });
              } finally {
                setSaving(false);
              }
            }}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save to Document Vault'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              try {
                setSaving(true);
                const snapshot = local;
                const result = await applicationHubApi.saveResumePdf(universityId, snapshot);
                const viewUrl = result.viewUrl || `/api/strategy/resume/pdf/${encodeURIComponent(universityId)}`;
                const pdfRes = await fetch(`${API_ORIGIN}${viewUrl}`, {
                  headers: getAuthHeaders(),
                });
                if (!pdfRes.ok) {
                  throw new Error('Failed to download generated resume PDF.');
                }
                const blob = await pdfRes.blob();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${(resumeDocName || snapshot.header.fullName || 'resume').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-resume.pdf`;
                a.click();
                URL.revokeObjectURL(url);
              } catch (error: any) {
                setToast({ type: 'error', message: error?.message || 'Failed to download resume PDF.' });
              } finally {
                setSaving(false);
              }
            }}
            className="rounded-lg border border-indigo-300 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Download
          </button>
          <button
            type="button"
            disabled={submitted || saving}
            onClick={() => setShowDeleteConfirm(true)}
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
          >
            Delete Progress
          </button>
          <button
            type="button"
            disabled={submitted || saving}
            onClick={() => setViewMode('templates')}
            className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60"
          >
            Start New Resume
          </button>
        </div>
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-gray-900">Delete current resume progress?</h3>
            <p className="mt-2 text-sm text-gray-600">
              This will clear the current resume draft for this university and return you to the Start New Resume screen.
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
                    setSaving(true);
                    const fresh = getDefaultResumeData();
                    editVersionRef.current += 1;
                    setLocal(fresh);
                    await saveResume(fresh);
                    setDirty(false);
                    setSelectedTemplate(null);
                    setResumeDocName('');
                    setNewResumeName('');
                    try {
                      localStorage.removeItem(getResumeNameStorageKey(universityId));
                    } catch {
                      // ignore storage errors
                    }
                    setViewMode('start');
                    setToast({ type: 'success', message: 'Resume progress deleted.' });
                  } catch (error: any) {
                    setToast({ type: 'error', message: error?.message || 'Failed to delete resume progress.' });
                  } finally {
                    setSaving(false);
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
