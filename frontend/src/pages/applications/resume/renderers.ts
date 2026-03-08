import type { ResumeData, ResumeTemplateId } from '../types';

const esc = (v: string): string =>
  String(v || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const bulletsHtml = (items: string[]): string => {
  const cleaned = items.map((item) => esc(item)).filter(Boolean);
  if (cleaned.length === 0) return '';
  return `<ul>${cleaned.map((item) => `<li>${item}</li>`).join('')}</ul>`;
};

const baseCss = `
body{font-family:Inter,system-ui,-apple-system,sans-serif;color:#0f172a;margin:0;padding:0;background:#f8fafc}
.page{max-width:920px;margin:20px auto;background:#fff;padding:28px 34px;line-height:1.45}
h1{margin:0;font-size:30px;letter-spacing:-.02em}
h2{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#334155;border-bottom:1px solid #cbd5e1;margin:16px 0 8px;padding-bottom:4px}
p{margin:0 0 8px}
.muted{color:#64748b}
.entry{margin-bottom:12px}
.row{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
ul{margin:6px 0 0 18px;padding:0}
li{margin:0 0 4px}
.skills{display:flex;gap:6px;flex-wrap:wrap}
.pill{font-size:12px;border:1px solid #cbd5e1;border-radius:999px;padding:2px 8px;color:#334155}
`;

const cssByTemplate: Record<ResumeTemplateId, string> = {
  professional: `${baseCss}
  .page{border:1px solid #e2e8f0}
  h1{font-size:32px}
  `,
  minimal: `${baseCss}
  .page{padding:24px 28px}
  h2{border-bottom:1px solid #e2e8f0;color:#475569}
  ul{margin-left:14px}
  `,
  compact: `${baseCss}
  .page{max-width:980px;padding:20px 22px}
  h1{font-size:26px}
  h2{margin-top:12px}
  p,li,.pill{font-size:13px}
  `,
};

function renderEducation(resume: ResumeData): string {
  return resume.education
    .filter((entry) => entry.institution || entry.degree || entry.field)
    .map((entry) => `
      <div class="entry">
        <div class="row">
          <strong>${esc(entry.institution)}</strong>
          <span class="muted">${esc([entry.startYear, entry.endYear].filter(Boolean).join(' - '))}</span>
        </div>
        <div class="row">
          <span>${esc([entry.degree, entry.field].filter(Boolean).join(' in '))}</span>
          <span class="muted">${esc([entry.grade, entry.location].filter(Boolean).join(' · '))}</span>
        </div>
      </div>
    `).join('');
}

function renderExperience(resume: ResumeData): string {
  return resume.experience
    .filter((entry) => entry.role || entry.company || entry.bullets.some((b) => b.trim()))
    .map((entry) => `
      <div class="entry">
        <div class="row">
          <strong>${esc([entry.role, entry.company].filter(Boolean).join(' · '))}</strong>
          <span class="muted">${esc([entry.startDate, entry.endDate].filter(Boolean).join(' - '))}</span>
        </div>
        ${entry.location ? `<p class="muted">${esc(entry.location)}</p>` : ''}
        ${bulletsHtml(entry.bullets)}
      </div>
    `).join('');
}

function renderProjects(resume: ResumeData): string {
  return resume.projects
    .filter((entry) => entry.name || entry.stack || entry.bullets.some((b) => b.trim()))
    .map((entry) => `
      <div class="entry">
        <div class="row">
          <strong>${esc(entry.name)}</strong>
          <span class="muted">${esc(entry.stack)}</span>
        </div>
        ${entry.link ? `<p class="muted">${esc(entry.link)}</p>` : ''}
        ${bulletsHtml(entry.bullets)}
      </div>
    `).join('');
}

export function buildResumeHtml(resume: ResumeData, universityName: string): string {
  const template = resume.template || 'professional';
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${esc(resume.header.fullName || 'Resume')} - ${template}</title>
    <style>${cssByTemplate[template]}</style>
  </head>
  <body>
    <main class="page">
      <h1>${esc(resume.header.fullName || 'Candidate Name')}</h1>
      <p class="muted">${esc([resume.header.email, resume.header.phone, resume.header.location].filter(Boolean).join(' · '))}</p>
      ${resume.header.linkedin ? `<p class="muted">${esc(resume.header.linkedin)}</p>` : ''}
      <p class="muted">Target University: ${esc(universityName)}</p>

      <h2>Summary</h2>
      <p>${esc(resume.summary)}</p>

      <h2>Education</h2>
      ${renderEducation(resume) || '<p class="muted">Add education details.</p>'}

      <h2>Experience</h2>
      ${renderExperience(resume) || '<p class="muted">Add experience details.</p>'}

      <h2>Projects</h2>
      ${renderProjects(resume) || '<p class="muted">Add project details.</p>'}

      <h2>Skills</h2>
      <div class="skills">
        ${resume.skills.map((skill) => `<span class="pill">${esc(skill)}</span>`).join('')}
      </div>
    </main>
  </body>
</html>`;
}
