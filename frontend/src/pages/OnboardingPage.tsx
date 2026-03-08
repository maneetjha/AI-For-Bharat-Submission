import { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { getAuthHeaders } from '../utils/auth';
import { useVoice } from '../hooks/useVoice';
import { API_BASE } from '../config/api';

type OnboardingData = {
  educationLevel: string;
  currentDegree: string;
  major: string;
  graduationYear: string;
  gpa: string;
  intendedDegree: string;
  targetField: string;
  targetIntakeYear: string;
  targetIntakeSeason: string;
  preferredCountries: string[];
  budgetRange: string;
  fundingType: string;
  englishTest: string;
  englishStatus: string;
  englishScore: string;
  gmatGre: string;
  gmatGreStatus: string;
  gmatGreScore: string;
  sopStatus: string;
};

type ChatMessage = { role: 'assistant' | 'user'; content: string };

/** Renders message content with **text** as bold (Counsellor-style) */
function MessageContent({ content }: { content: string }) {
  const parts = content.split('**');
  return (
    <span className="leading-relaxed whitespace-pre-wrap">
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <strong key={i} className="font-semibold mx-0.5">
            {part}
          </strong>
        ) : (
          part
        )
      )}
    </span>
  );
}

// Options matching spec + backend
const EDUCATION_LEVELS = ['High School', "Associate's Degree", "Bachelor's Degree", "Master's Degree", 'PhD'];
const DEGREE_OPTIONS = ["Bachelor's", "Master's", 'MBA', 'PhD', 'Diploma/Certificate'];
const INTAKE_SEASONS = ['Fall (September/October)', 'Spring (January/February)', 'Summer (May/June)'];
const COUNTRIES = [
  { code: 'US', name: 'United States' },
  { code: 'CA', name: 'Canada' },
  { code: 'UK', name: 'United Kingdom' },
  { code: 'DE', name: 'Germany' },
  { code: 'AU', name: 'Australia' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'IE', name: 'Ireland' },
  { code: 'FR', name: 'France' },
  { code: 'SG', name: 'Singapore' },
];

/** Map AI value (code or name) to country code for form */
function countryNameToCode(value: string): string {
  const v = value.trim().toUpperCase();
  if (v.length === 2) {
    const found = COUNTRIES.find((c) => c.code === v);
    return found ? found.code : v;
  }
  const byName = COUNTRIES.find(
    (c) =>
      c.name.toLowerCase() === value.toLowerCase() ||
      c.name.toLowerCase().includes(value.toLowerCase()) ||
      value.toLowerCase().includes(c.name.toLowerCase())
  );
  return byName ? byName.code : '';
}
const BUDGET_RANGES = [
  { label: 'Under $10,000', value: '0-10000' },
  { label: '$10,000 - $20,000', value: '10000-20000' },
  { label: '$20,000 - $30,000', value: '20000-30000' },
  { label: '$30,000 - $50,000', value: '30000-50000' },
  { label: '$50,000 - $70,000', value: '50000-70000' },
  { label: 'Above $70,000', value: '70000-150000' },
  { label: 'Custom (type below)', value: '' },
];
const FUNDING_TYPES = ['Self-funded', 'Scholarship-dependent', 'Loan-dependent', 'Mix of sources'];
const FUNDING_BACKEND: Record<string, string> = {
  'Scholarship-dependent': 'Scholarship',
  'Loan-dependent': 'Loan',
  'Mix of sources': 'Mixed',
};
const EXAM_STATUS = ['Not started', 'Preparing', 'Scheduled', 'Completed', 'Not applicable'];
const EXAM_STATUS_BACKEND: Record<string, string> = {
  'Not started': 'Not Started',
  'Preparing': 'Not Started',
  'Scheduled': 'Booked',
  'Not applicable': 'Not Required',
};
const ENGLISH_TESTS = ['IELTS', 'TOEFL', 'PTE', 'Duolingo English Test', 'Not applicable', 'Not decided yet'];
const ENGLISH_TESTS_BACKEND: Record<string, string> = { 'Not applicable': 'None', 'Not decided yet': 'None' };
const GMAT_GRE_OPTIONS = ['GRE', 'GMAT', 'Both', 'Not applicable', 'Not decided yet'];
const GMAT_GRE_BACKEND: Record<string, string> = { 'Not applicable': 'None', 'Not decided yet': 'Not Required' };
const SOP_STATUS = ['Not started', 'Drafting', 'Ready for review', 'Completed'];
const SOP_STATUS_BACKEND: Record<string, string> = { 'Not started': 'Not Started', 'Drafting': 'Draft', 'Ready for review': 'Ready', 'Completed': 'Ready' };
const POPULAR_FIELDS = [
  'Computer Science',
  'Data Science',
  'Business Administration',
  'Mechanical Engineering',
  'Electrical Engineering',
  'Finance',
  'Medicine',
  'Law',
  'Design',
  'Other',
];

const initialData: OnboardingData = {
  educationLevel: '',
  currentDegree: '',
  major: '',
  graduationYear: '',
  gpa: '',
  intendedDegree: '',
  targetField: '',
  targetIntakeYear: '',
  targetIntakeSeason: '',
  preferredCountries: [],
  budgetRange: '',
  fundingType: '',
  englishTest: '',
  englishStatus: '',
  englishScore: '',
  gmatGre: '',
  gmatGreStatus: '',
  gmatGreScore: '',
  sopStatus: '',
};

/** Find exact option (case-insensitive) so dropdown shows selection */
function findOption(options: string[], value: string): string | null {
  const lower = value.trim().toLowerCase();
  const found = options.find((o) => o.toLowerCase() === lower);
  return found ?? null;
}

/** Common typos in majors/fields (case-insensitive) → correct spelling */
const TEXT_TYPO_FIXES: [RegExp, string][] = [
  [/intellingence/gi, 'intelligence'],
  [/enginnering/gi, 'engineering'],
  [/artifical/gi, 'artificial'],
  [/compter/gi, 'computer'],
  [/sceince/gi, 'science'],
  [/buisness/gi, 'business'],
  [/admnistration/gi, 'administration'],
  [/electrical/gi, 'electrical'],
  [/mechanical/gi, 'mechanical'],
];

/** Title-case and fix typos so "computer science" / "artificial intellingence" → "Computer Science" / "Artificial Intelligence"; preserve B.Tech, MBA, etc. */
function normalizeTextForDisplay(s: string): string {
  let v = s.trim();
  if (!v) return v;
  TEXT_TYPO_FIXES.forEach(([re, repl]) => { v = v.replace(re, repl); });
  const words = v.split(/\s+/);
  const out = words.map((word) => {
    if (/^[A-Z]{2,}$/.test(word)) return word; // already MBA, PhD
    if (word.length <= 3 && /^[a-zA-Z]+$/.test(word)) return word.toUpperCase(); // mba → MBA, phd → PhD
    if (word.includes('.')) {
      return word.split('.').map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase()).join('.');
    }
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  });
  return out.join(' ');
}

/** Normalize AI-extracted values to match form dropdown option strings exactly */
function normalizeExtractedValue(
  field: keyof OnboardingData,
  value: string
): string {
  const v = value.trim();
  if (!v) return v;

  switch (field) {
    case 'educationLevel': {
      const exact = findOption(EDUCATION_LEVELS, v);
      if (exact) return exact;
      if (/high\s*school/i.test(v)) return 'High School';
      if (/associate/i.test(v)) return "Associate's Degree";
      if (/bachelor|b\.?tech|b\.?e\.?|b\.?s\.?/i.test(v)) return "Bachelor's Degree";
      if (/master|m\.?tech|m\.?s\.?|m\.?a\.?/i.test(v)) return "Master's Degree";
      if (/phd|doctorate/i.test(v)) return 'PhD';
      return v;
    }
    case 'intendedDegree': {
      const exact = findOption(DEGREE_OPTIONS, v);
      if (exact) return exact;
      if (/bachelor|b\.?tech|b\.?e\.?|b\.?s\.?/i.test(v)) return "Bachelor's";
      if (/master|m\.?s\.?|m\.?a\.?/i.test(v)) return "Master's";
      if (/mba/i.test(v)) return 'MBA';
      if (/phd|doctorate/i.test(v)) return 'PhD';
      if (/diploma|certificate/i.test(v)) return 'Diploma/Certificate';
      return v;
    }
    case 'targetIntakeSeason': {
      const exact = findOption(INTAKE_SEASONS, v);
      if (exact) return exact;
      if (/fall/i.test(v)) return 'Fall (September/October)';
      if (/spring/i.test(v)) return 'Spring (January/February)';
      if (/summer/i.test(v)) return 'Summer (May/June)';
      return v;
    }
    case 'budgetRange': {
      const presetValues = BUDGET_RANGES.map((r) => r.value).filter(Boolean);
      const exact = findOption(presetValues, v);
      if (exact) return exact;
      // Match by label (e.g. "Under $10,000" -> "0-10000")
      const byLabel = BUDGET_RANGES.find((r) => r.label.toLowerCase().includes(v.toLowerCase()) || v.toLowerCase().includes(r.label.toLowerCase().replace(/\$/g, '').trim()));
      if (byLabel?.value) return byLabel.value;
      const withK = v.replace(/(\d+(?:\.\d+)?)\s*k/gi, (_, n) => String(Math.round(parseFloat(n) * 1000)));
      const num = withK.replace(/[^0-9.-]/g, '');
      const dash = num.match(/^(\d+)-(\d+)$/);
      if (dash) {
        const low = parseInt(dash[1], 10);
        const high = parseInt(dash[2], 10);
        const mid = (low + high) / 2;
        const preset = BUDGET_RANGES.find((r) => {
          if (!r.value) return false;
          const [pLow, pHigh] = r.value.split('-').map(Number);
          return mid >= pLow && mid <= pHigh;
        });
        if (preset?.value) return preset.value;
      }
      const single = num.match(/^(\d+)$/);
      if (single) {
        const n = parseInt(single[1], 10);
        const preset = BUDGET_RANGES.find((r) => {
          if (!r.value) return false;
          const [pLow, pHigh] = r.value.split('-').map(Number);
          return n >= pLow && n <= pHigh;
        });
        if (preset?.value) return preset.value;
      }
      return v;
    }
    case 'fundingType': {
      const exact = findOption(FUNDING_TYPES, v);
      if (exact) return exact;
      if (/self|own|personal/i.test(v)) return 'Self-funded';
      if (/scholarship/i.test(v)) return 'Scholarship-dependent';
      if (/loan/i.test(v)) return 'Loan-dependent';
      if (/mix|mixed|both/i.test(v)) return 'Mix of sources';
      return v;
    }
    case 'englishTest': {
      const exact = findOption(ENGLISH_TESTS, v);
      if (exact) return exact;
      if (/duolingo/i.test(v)) return 'Duolingo English Test';
      if (/none|not\s*applicable|na/i.test(v)) return 'Not applicable';
      if (/not\s*decided|undecided/i.test(v)) return 'Not decided yet';
      if (/ielts/i.test(v)) return 'IELTS';
      if (/toefl/i.test(v)) return 'TOEFL';
      if (/pte/i.test(v)) return 'PTE';
      return v;
    }
    case 'englishStatus':
    case 'gmatGreStatus': {
      const exact = findOption(EXAM_STATUS, v);
      if (exact) return exact;
      if (/not\s*started|not\s*start/i.test(v)) return 'Not started';
      if (/preparing|prep/i.test(v)) return 'Preparing';
      if (/scheduled|booked/i.test(v)) return 'Scheduled';
      if (/completed|done/i.test(v)) return 'Completed';
      if (/not\s*applicable|not\s*required|na/i.test(v)) return 'Not applicable';
      return v;
    }
    case 'gmatGre': {
      const exact = findOption(GMAT_GRE_OPTIONS, v);
      if (exact) return exact;
      if (/none|not\s*applicable|na/i.test(v)) return 'Not applicable';
      if (/not\s*decided|not\s*required/i.test(v)) return 'Not decided yet';
      if (/both/i.test(v)) return 'Both';
      if (/gmat/i.test(v)) return 'GMAT';
      if (/gre/i.test(v)) return 'GRE';
      return v;
    }
    case 'englishScore':
    case 'gmatGreScore':
      return String(v).trim();
    case 'sopStatus': {
      const exact = findOption(SOP_STATUS, v);
      if (exact) return exact;
      if (/not\s*started/i.test(v)) return 'Not started';
      if (/draft/i.test(v)) return 'Drafting';
      if (/ready|review/i.test(v)) return 'Ready for review';
      if (/completed|done/i.test(v)) return 'Completed';
      return v;
    }
    case 'major':
    case 'currentDegree':
    case 'targetField':
      return normalizeTextForDisplay(v);
    default:
      return v;
  }
}

const STAGES = [
  { id: 0, label: 'Academic Background', icon: '🎓' },
  { id: 1, label: 'Study Goal', icon: '🎯' },
  { id: 2, label: 'Budget', icon: '💰' },
  { id: 3, label: 'Exam Readiness', icon: '📝' },
] as const;

const STAGE_FIELDS: (keyof OnboardingData)[][] = [
  ['educationLevel', 'currentDegree', 'major', 'graduationYear'],
  ['intendedDegree', 'targetField', 'targetIntakeYear', 'targetIntakeSeason', 'preferredCountries'],
  ['budgetRange', 'fundingType'],
  ['englishTest', 'englishStatus', 'englishScore', 'gmatGre', 'gmatGreStatus', 'gmatGreScore', 'sopStatus'],
];

// Welcome: short, classy; title prominent; field-focused; one button to start guided flow
const ONBOARDING_WELCOME = {
  heading: 'Welcome to your profile assistant',
  sub: "I'll ask for each field—education, degree, countries, budget, exams—and fill the form as you answer.",
  startButtonLabel: 'Start onboarding',
};

function toBackendFunding(v: string): string {
  return FUNDING_BACKEND[v] ?? v;
}
function toBackendExamStatus(v: string): string {
  return EXAM_STATUS_BACKEND[v] ?? v;
}
function toBackendEnglishTest(v: string): string {
  return ENGLISH_TESTS_BACKEND[v] ?? v;
}
function toBackendGmatGre(v: string): string {
  return GMAT_GRE_BACKEND[v] ?? v;
}
function toBackendSopStatus(v: string): string {
  return SOP_STATUS_BACKEND[v] ?? v;
}
function intakeSeasonToBackend(v: string): string {
  if (v.startsWith('Fall')) return 'Fall';
  if (v.startsWith('Spring')) return 'Spring';
  if (v.startsWith('Summer')) return 'Summer';
  return v || 'Fall';
}

const OnboardingPage = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<OnboardingData>(initialData);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [currentStage, setCurrentStage] = useState(0); // 0 Academic, 1 Study Goal, 2 Budget, 3 Exam Readiness
  const [activeTab, setActiveTab] = useState<'form' | 'ai'>('form');

  const voice = useVoice();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [userInput, setUserInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [readAloudEnabled, setReadAloudEnabled] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const onboardingInputRef = useRef<HTMLTextAreaElement>(null);
  const wasListeningRef = useRef(false);
  const skipAutoAdvanceRef = useRef(false); // set when user clicks Back so we don't immediately advance again
  const justAppliedFromAIRef = useRef(false); // set when AI fills fields; only then do we auto-advance (not on manual typing)
  const showWelcome = messages.length <= 1 && messages.every((m) => m.role === 'assistant');

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);
  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  // Live transcript in message bar while speaking; keep final transcript when dictate ends (silence or stop)
  useEffect(() => {
    if (voice.isListening) {
      setUserInput(voice.transcript);
    } else if (wasListeningRef.current && voice.transcript.trim()) {
      setUserInput(voice.transcript.trim());
    }
    wasListeningRef.current = voice.isListening;
  }, [voice.isListening, voice.transcript]);

  // Refocus message bar after each AI response so user can type without clicking
  const prevChatLoadingRef = useRef(chatLoading);
  useEffect(() => {
    if (prevChatLoadingRef.current && !chatLoading) onboardingInputRef.current?.focus();
    prevChatLoadingRef.current = chatLoading;
  }, [chatLoading]);

  useEffect(() => {
    const el = onboardingInputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [userInput]);

  const requiredFields: (keyof OnboardingData)[] = [
    'educationLevel',
    'currentDegree',
    'major',
    'graduationYear',
    'intendedDegree',
    'targetField',
    'targetIntakeYear',
    'targetIntakeSeason',
    'preferredCountries',
    'budgetRange',
    'fundingType',
    'englishTest',
    'englishStatus',
    'gmatGre',
    'gmatGreStatus',
    'sopStatus',
  ];

  const completionPercent = useMemo(() => {
    const completed = requiredFields.filter((field) => {
      const value = data[field];
      if (Array.isArray(value)) return value.length > 0;
      return String(value).trim().length > 0;
    }).length;
    return Math.round((completed / requiredFields.length) * 100);
  }, [data]);

  const isStageComplete = useCallback((stage: number) => {
    const fields = STAGE_FIELDS[stage];
    return fields.every((field) => {
      const value = data[field];
      if (Array.isArray(value)) return value.length > 0;
      return String(value ?? '').trim().length > 0;
    });
  }, [data]);

  /** Stage is clickable only if all previous stages are complete */
  const isStageUnlocked = useCallback(
    (stageId: number) => {
      for (let i = 0; i < stageId; i++) if (!isStageComplete(i)) return false;
      return true;
    },
    [isStageComplete]
  );

  const validateStage = useCallback((stage: number): boolean => {
    const fields = STAGE_FIELDS[stage];
    const newErrors: Record<string, string> = {};
    fields.forEach((field) => {
      const value = data[field];
      if (Array.isArray(value)) {
        if (value.length === 0) newErrors[field] = 'Required';
      } else if (!String(value ?? '').trim()) {
        newErrors[field] = 'Required';
      }
    });
    if (stage === 0 && data.graduationYear && !/^\d{4}$/.test(data.graduationYear)) newErrors.graduationYear = 'Must be a 4-digit year';
    if (stage === 1 && data.targetIntakeYear && !/^\d{4}$/.test(data.targetIntakeYear)) newErrors.targetIntakeYear = 'Must be a 4-digit year';
    setErrors((prev) => ({ ...prev, ...newErrors }));
    return Object.keys(newErrors).length === 0;
  }, [data]);

  const goNext = useCallback(() => {
    if (!validateStage(currentStage)) return;
    if (currentStage < 3) setCurrentStage((s) => s + 1);
  }, [currentStage, validateStage]);

  const updateField = useCallback((field: keyof OnboardingData, value: unknown) => {
    setData((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: '' } : prev));
  }, []);

  const applyExtractedFields = useCallback((extracted: Record<string, unknown>) => {
    if (!extracted || typeof extracted !== 'object') return;
    justAppliedFromAIRef.current = true; // allow auto-advance once after this update (not on manual typing)
    setData((prev) => {
      const next = { ...prev };
      const keys: (keyof OnboardingData)[] = [
        'educationLevel',
        'currentDegree',
        'major',
        'graduationYear',
        'gpa',
        'intendedDegree',
        'targetField',
        'targetIntakeYear',
        'targetIntakeSeason',
        'budgetRange',
        'fundingType',
        'englishTest',
        'englishStatus',
        'englishScore',
        'gmatGre',
        'gmatGreStatus',
        'gmatGreScore',
        'sopStatus',
      ];
      keys.forEach((k) => {
        const v = extracted[k];
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          if (k !== 'preferredCountries') {
            const raw = String(v).trim();
            (next as Record<string, unknown>)[k] = normalizeExtractedValue(k, raw);
          }
        }
      });
      // preferredCountries: array or single string -> country codes
      const rawCountries = Array.isArray(extracted.preferredCountries)
        ? extracted.preferredCountries
        : typeof extracted.preferredCountries === 'string' && extracted.preferredCountries.trim()
          ? [extracted.preferredCountries.trim()]
          : [];
      if (rawCountries.length > 0) {
        const codes = rawCountries
          .filter((c): c is string => typeof c === 'string')
          .map((c) => countryNameToCode(c.trim()))
          .filter(Boolean);
        if (codes.length > 0) next.preferredCountries = codes;
      }
      return next;
    });
  }, []);

  const sendAiMessage = useCallback(async (overrideText?: string) => {
    const text = (overrideText !== undefined ? overrideText : userInput).trim();
    if (!text || chatLoading) return;

    const userMessage: ChatMessage = { role: 'user', content: text };
    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    if (overrideText === undefined) setUserInput('');
    setChatLoading(true);

    try {
      const formState = {
        ...data,
        preferredCountries: data.preferredCountries,
      };
      const res = await fetch(`${API_BASE}/onboarding/chat`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ messages: newMessages, formState }),
      });
      const json = await res.json();

      if (res.ok && json.reply) {
        setMessages((m) => [...m, { role: 'assistant', content: json.reply }]);
        if (json.extractedFields && Object.keys(json.extractedFields).length > 0) {
          applyExtractedFields(json.extractedFields);
        }
        if (readAloudEnabled && json.reply) {
          const forTts = String(json.reply)
            .replace(/\be\.g\.\s*/gi, 'for example ')
            .replace(/\beg\.\s*/gi, 'for example ')
            .replace(/\beg\b/gi, 'example');
          voice.speak(forTts);
        }
      } else {
        setMessages((m) => [...m, { role: 'assistant', content: json.message || 'Something went wrong. Please try again.' }]);
      }
    } catch {
      setMessages((m) => [...m, { role: 'assistant', content: 'Network error. Please try again.' }]);
    } finally {
      setChatLoading(false);
    }
  }, [userInput, chatLoading, messages, data, applyExtractedFields, readAloudEnabled, voice]);

  const validate = (): { valid: boolean; newErrors: Record<string, string> } => {
    const newErrors: Record<string, string> = {};
    requiredFields.forEach((field) => {
      const value = data[field];
      if (Array.isArray(value)) {
        if (value.length === 0) newErrors[field] = 'Required';
      } else if (!String(value).trim()) {
        newErrors[field] = 'Required';
      }
    });
    if (data.graduationYear && !/^\d{4}$/.test(data.graduationYear)) newErrors.graduationYear = 'Must be a 4-digit year';
    if (data.targetIntakeYear && !/^\d{4}$/.test(data.targetIntakeYear)) newErrors.targetIntakeYear = 'Must be a 4-digit year';
    setErrors(newErrors);
    const valid = Object.keys(newErrors).length === 0;
    return { valid, newErrors };
  };

  const parseBudgetRange = (range: string): { min: number; max: number } => {
    const cleaned = range.replace(/[$,£€₹]/g, '');
    const rangeMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*k?\s*[-to]\s*(\d+(?:\.\d+)?)\s*k?/i);
    if (rangeMatch) {
      const mult = cleaned.toLowerCase().includes('k') ? 1000 : 1;
      return { min: parseFloat(rangeMatch[1]) * mult, max: parseFloat(rangeMatch[2]) * mult };
    }
    const dash = cleaned.match(/^(\d+)-(\d+)$/);
    if (dash) return { min: parseFloat(dash[1]), max: parseFloat(dash[2]) };
    const single = cleaned.match(/(\d+(?:\.\d+)?)\s*k?/i);
    if (single) {
      const v = parseFloat(single[1]) * (single[0].toLowerCase().includes('k') ? 1000 : 1);
      return { min: v * 0.8, max: v * 1.2 };
    }
    return { min: 20000, max: 40000 };
  };

  /** Accept GPA (e.g. 3.6) or percentage (e.g. 85, 85%); convert percentage to 4.0 scale */
  const parseGPA = (gpaStr: string): { gpa: number | null; scale: string } => {
    if (!gpaStr) return { gpa: null, scale: '4.0' };
    const cleaned = gpaStr.replace(/[^\d.]/g, '');
    const value = parseFloat(cleaned);
    if (isNaN(value)) return { gpa: null, scale: '4.0' };
    const isPercentage = gpaStr.includes('%') || (value >= 50 && value <= 100 && !gpaStr.match(/^\d\.\d/));
    if (isPercentage && value >= 0 && value <= 100) {
      const gpa4 = Math.round((value / 100) * 4 * 10) / 10;
      return { gpa: Math.min(4, gpa4), scale: '4.0' };
    }
    if (value <= 4.5) return { gpa: value, scale: '4.0' };
    if (value <= 10) return { gpa: value, scale: '10.0' };
    return { gpa: value, scale: '100' };
  };

  const handleSubmit = async () => {
    const { valid, newErrors } = validate();
    if (!valid) {
      // Switch to the first stage that has an error so the user sees what's missing (manual form fill often leaves them on stage 3)
      const firstErrorField = requiredFields.find((f) => newErrors[f]) ?? Object.keys(newErrors)[0];
      if (firstErrorField) {
        const stageIndex = STAGE_FIELDS.findIndex((fields) => fields.includes(firstErrorField as keyof OnboardingData));
        if (stageIndex >= 0) setCurrentStage(stageIndex);
      }
      setErrors((prev) => ({ ...prev, ...newErrors, submit: 'Please fill the missing required fields in the section below.' }));
      return;
    }
    setErrors((prev) => (prev.submit ? { ...prev, submit: '' } : prev));
    setLoading(true);
    try {
      const { min, max } = parseBudgetRange(data.budgetRange);
      const { gpa, scale } = parseGPA(data.gpa);
      const payload = {
        educationLevel: data.educationLevel.replace(/\s*Degree\s*$/i, '') || data.educationLevel,
        currentDegree: data.currentDegree,
        major: data.major,
        graduationYear: parseInt(data.graduationYear, 10),
        gpa,
        cgpaScale: scale,
        intendedDegree: data.intendedDegree,
        targetField: data.targetField,
        targetIntakeYear: parseInt(data.targetIntakeYear, 10),
        targetIntakeSeason: intakeSeasonToBackend(data.targetIntakeSeason),
        budgetMin: min,
        budgetMax: max,
        budgetCurrency: 'USD',
        fundingType: toBackendFunding(data.fundingType),
        preferredCountries: data.preferredCountries,
        englishTest: toBackendEnglishTest(data.englishTest),
        englishStatus: toBackendExamStatus(data.englishStatus),
        englishScore: data.englishStatus === 'Completed' && data.englishScore ? parseFloat(data.englishScore) : null,
        gmatGre: toBackendGmatGre(data.gmatGre),
        gmatGreStatus: toBackendExamStatus(data.gmatGreStatus),
        gmatGreScore: data.gmatGreStatus === 'Completed' && data.gmatGreScore ? parseFloat(data.gmatGreScore) : null,
        sopStatus: toBackendSopStatus(data.sopStatus),
      };
      const response = await fetch(`${API_BASE}/profile/complete`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) {
        setErrors({ submit: result.message || 'Failed to save profile.' });
        return;
      }
      setSuccess(true);
      setTimeout(() => navigate('/dashboard'), 1500);
    } catch {
      setErrors({ submit: 'Network error. Please try again.' });
    } finally {
      setLoading(false);
    }
  };

  const selectClass = 'w-full mt-1 px-4 py-3 rounded-lg border-2 border-indigo-200 bg-white text-gray-900 text-base focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none transition-all duration-200 hover:border-indigo-300';
  const inputClass = 'w-full mt-1 px-4 py-3 rounded-lg border-2 border-indigo-200 bg-white text-gray-900 placeholder-gray-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 outline-none transition-all duration-200 hover:border-indigo-300';

  const formPanel = (
    <div className="rounded-2xl border-2 border-indigo-100 bg-white shadow-xl shadow-indigo-100/50 p-6 md:p-8">
      {/* Current stage content only */}
      {currentStage === 0 && (
        <section className="rounded-xl bg-gradient-to-r from-indigo-50/80 to-transparent p-4 border-l-4 border-indigo-500">
          <h2 className="text-lg font-bold text-indigo-900 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-indigo-500 text-white flex items-center justify-center text-sm">🎓</span>
            Academic Background
          </h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">Current education level *</label>
              <select className={selectClass} value={data.educationLevel} onChange={(e) => updateField('educationLevel', e.target.value)}>
                <option value="">Select</option>
                {EDUCATION_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              {errors.educationLevel && <p className="text-xs text-red-600 mt-1">{errors.educationLevel}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Current degree *</label>
              <input className={inputClass} placeholder="for example: B.Tech, BBA, MBA" value={data.currentDegree} onChange={(e) => updateField('currentDegree', e.target.value)} />
              {errors.currentDegree && <p className="text-xs text-red-600 mt-1">{errors.currentDegree}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Major / Field of Study *</label>
              <input className={inputClass} placeholder="for example: Computer Science" list="fields-list" value={data.major} onChange={(e) => updateField('major', e.target.value)} />
              <datalist id="fields-list">{POPULAR_FIELDS.map((f) => <option key={f} value={f} />)}</datalist>
              {errors.major && <p className="text-xs text-red-600 mt-1">{errors.major}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Graduation year *</label>
              <input className={inputClass} type="number" min={2000} max={2030} placeholder="YYYY" value={data.graduationYear} onChange={(e) => updateField('graduationYear', e.target.value)} />
              {errors.graduationYear && <p className="text-xs text-red-600 mt-1">{errors.graduationYear}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">GPA / Percentage (optional)</label>
              <input className={inputClass} placeholder="for example: 3.6, 8.5, or 85%" value={data.gpa} onChange={(e) => updateField('gpa', e.target.value)} />
            </div>
          </div>
        </section>
      )}
      {currentStage === 1 && (
        <section className="rounded-xl bg-gradient-to-r from-violet-50/80 to-transparent p-4 border-l-4 border-violet-500">
          <h2 className="text-lg font-bold text-violet-900 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-violet-500 text-white flex items-center justify-center text-sm">🎯</span>
            Study Goal
          </h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">Intended degree *</label>
              <select className={selectClass} value={data.intendedDegree} onChange={(e) => updateField('intendedDegree', e.target.value)}>
                <option value="">Select</option>
                {DEGREE_OPTIONS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              {errors.intendedDegree && <p className="text-xs text-red-600 mt-1">{errors.intendedDegree}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Target field of study *</label>
              <select className={selectClass} value={data.targetField} onChange={(e) => updateField('targetField', e.target.value)}>
                <option value="">Select</option>
                {POPULAR_FIELDS.map((f) => (
                  <option key={f} value={f}>{f}</option>
                ))}
              </select>
              {errors.targetField && <p className="text-xs text-red-600 mt-1">{errors.targetField}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Target intake year *</label>
              <input className={inputClass} type="number" min={2024} max={2030} placeholder="YYYY" value={data.targetIntakeYear} onChange={(e) => updateField('targetIntakeYear', e.target.value)} />
              {errors.targetIntakeYear && <p className="text-xs text-red-600 mt-1">{errors.targetIntakeYear}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Intake season *</label>
              <select className={selectClass} value={data.targetIntakeSeason} onChange={(e) => updateField('targetIntakeSeason', e.target.value)}>
                <option value="">Select</option>
                {INTAKE_SEASONS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {errors.targetIntakeSeason && <p className="text-xs text-red-600 mt-1">{errors.targetIntakeSeason}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Preferred countries *</label>
              <select
                multiple
                size={5}
                value={data.preferredCountries}
                onChange={(e) => {
                  const selected = Array.from(e.target.selectedOptions, (o) => o.value);
                  updateField('preferredCountries', selected);
                }}
                className={`${selectClass} min-h-[120px]`}
                aria-label="Preferred countries (hold Ctrl/Cmd to select multiple)"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-gray-500 mt-1">Hold Ctrl (Windows) or Cmd (Mac) to select multiple</p>
              {errors.preferredCountries && <p className="text-xs text-red-600 mt-1">{errors.preferredCountries}</p>}
            </div>
          </div>
        </section>
      )}
      {currentStage === 2 && (
        <section className="rounded-xl bg-gradient-to-r from-emerald-50/80 to-transparent p-4 border-l-4 border-emerald-500">
          <h2 className="text-lg font-bold text-emerald-900 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-emerald-500 text-white flex items-center justify-center text-sm">💰</span>
            Budget
          </h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">Budget range per year *</label>
              <select className={selectClass} value={BUDGET_RANGES.some((r) => r.value === data.budgetRange) ? data.budgetRange : ''} onChange={(e) => updateField('budgetRange', e.target.value)}>
                <option value="">Select</option>
                {BUDGET_RANGES.map((r) => <option key={r.value || 'custom'} value={r.value}>{r.label}</option>)}
              </select>
              {!BUDGET_RANGES.some((r) => r.value === data.budgetRange) && <input className={`${inputClass} mt-2`} placeholder="for example: 20k-30k or 25000" value={data.budgetRange} onChange={(e) => updateField('budgetRange', e.target.value)} />}
              {errors.budgetRange && <p className="text-xs text-red-600 mt-1">{errors.budgetRange}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">Funding type *</label>
              <select className={selectClass} value={data.fundingType} onChange={(e) => updateField('fundingType', e.target.value)}>
                <option value="">Select</option>
                {FUNDING_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              {errors.fundingType && <p className="text-xs text-red-600 mt-1">{errors.fundingType}</p>}
            </div>
          </div>
        </section>
      )}
      {currentStage === 3 && (
        <section className="rounded-xl bg-gradient-to-r from-amber-50/80 to-transparent p-4 border-l-4 border-amber-500">
          <h2 className="text-lg font-bold text-amber-900 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center text-sm">📝</span>
            Exam Readiness
          </h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">English test *</label>
              <select className={selectClass} value={data.englishTest} onChange={(e) => updateField('englishTest', e.target.value)}>
                <option value="">Select</option>
                {ENGLISH_TESTS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              {errors.englishTest && <p className="text-xs text-red-600 mt-1">{errors.englishTest}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">English test status *</label>
              <select className={selectClass} value={data.englishStatus} onChange={(e) => updateField('englishStatus', e.target.value)}>
                <option value="">Select</option>
                {EXAM_STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {errors.englishStatus && <p className="text-xs text-red-600 mt-1">{errors.englishStatus}</p>}
            </div>
            {data.englishStatus === 'Completed' && (
              <div>
                <label className="block text-sm font-medium text-gray-700">English test score</label>
                <input className={inputClass} type="text" inputMode="decimal" placeholder="e.g. 7.5 (IELTS) or 100 (TOEFL)" value={data.englishScore} onChange={(e) => updateField('englishScore', e.target.value)} />
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700">GRE / GMAT *</label>
              <select className={selectClass} value={data.gmatGre} onChange={(e) => updateField('gmatGre', e.target.value)}>
                <option value="">Select</option>
                {GMAT_GRE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
              {errors.gmatGre && <p className="text-xs text-red-600 mt-1">{errors.gmatGre}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">GRE / GMAT status *</label>
              <select className={selectClass} value={data.gmatGreStatus} onChange={(e) => updateField('gmatGreStatus', e.target.value)}>
                <option value="">Select</option>
                {EXAM_STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {errors.gmatGreStatus && <p className="text-xs text-red-600 mt-1">{errors.gmatGreStatus}</p>}
            </div>
            {data.gmatGreStatus === 'Completed' && (
              <div>
                <label className="block text-sm font-medium text-gray-700">GRE / GMAT score</label>
                <input className={inputClass} type="text" inputMode="decimal" placeholder="e.g. 320 (GRE) or 650 (GMAT)" value={data.gmatGreScore} onChange={(e) => updateField('gmatGreScore', e.target.value)} />
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700">SOP status *</label>
              <select className={selectClass} value={data.sopStatus} onChange={(e) => updateField('sopStatus', e.target.value)}>
                <option value="">Select</option>
                {SOP_STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              {errors.sopStatus && <p className="text-xs text-red-600 mt-1">{errors.sopStatus}</p>}
            </div>
          </div>
        </section>
      )}

      {/* Stage nav: Back + Next / Complete */}
      <div className="mt-6 pt-6 border-t-2 border-indigo-100 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            skipAutoAdvanceRef.current = true; // prevent auto-advance from pushing forward again
            setCurrentStage((s) => Math.max(0, s - 1));
          }}
          disabled={currentStage === 0}
          className="px-5 py-2.5 rounded-xl border-2 border-indigo-200 text-indigo-700 font-semibold hover:bg-indigo-50 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          ← Back
        </button>
        {currentStage < 3 ? (
          <button
            type="button"
            onClick={goNext}
            disabled={!isStageComplete(currentStage)}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-semibold shadow-md hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Next →
          </button>
        ) : (
          <button type="button" onClick={handleSubmit} disabled={loading || completionPercent < 100} className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-bold shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all">
            {loading ? 'Saving...' : 'Complete Onboarding'}
          </button>
        )}
      </div>
      <p className="text-xs text-indigo-600/80 mt-3 text-center font-medium">🔒 AI Counsellor unlocks after onboarding</p>
    </div>
  );

  const handleOnboardingKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendAiMessage();
    }
  };

  const aiPanel = (
    <div className="rounded-2xl border-2 border-violet-100 bg-white shadow-xl shadow-violet-100/50 overflow-hidden flex flex-col h-full min-h-[420px]">
      <div className="px-6 py-3 bg-gradient-to-r from-indigo-600 to-violet-600 text-white border-b border-violet-200 shrink-0 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-bold">🤖 AI Assistant</h2>
          <p className="text-sm text-indigo-100 mt-0.5">I’ll collect your study-abroad details field by field.</p>
        </div>
        <button
          type="button"
          onClick={() => setReadAloudEnabled((e) => !e)}
          className={`shrink-0 p-2 rounded-lg transition-colors ${readAloudEnabled ? 'bg-white/20 text-white' : 'text-white/80 hover:bg-white/10'}`}
          title={readAloudEnabled ? 'AI reads responses aloud (on)' : 'AI reads responses aloud (off)'}
          aria-label={readAloudEnabled ? 'Turn off read aloud' : 'Turn on read aloud'}
        >
          {readAloudEnabled ? (
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" /></svg>
          ) : (
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24"><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" /></svg>
          )}
        </button>
      </div>
      {/* Message area – welcome block with one button, or message list */}
      <div className="flex-1 overflow-y-auto p-4 min-h-0 bg-gradient-to-br from-indigo-50/50 via-violet-50/30 to-transparent custom-scrollbar">
        {showWelcome ? (
          <div className="max-w-xl mx-auto pt-4 pb-3 text-center antialiased flex flex-col items-center gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-gray-900 mb-2 tracking-tight">{ONBOARDING_WELCOME.heading}</h2>
              <p className="text-sm text-gray-600 leading-relaxed">{ONBOARDING_WELCOME.sub}</p>
            </div>
            <button
              type="button"
              onClick={() => sendAiMessage(ONBOARDING_WELCOME.startButtonLabel)}
              disabled={chatLoading}
              className="px-6 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-semibold shadow-md hover:from-indigo-700 hover:to-violet-700 disabled:opacity-60 transition-all"
            >
              {ONBOARDING_WELCOME.startButtonLabel}
            </button>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto flex flex-col gap-4">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`rounded-2xl shadow-sm ${
                    m.role === 'assistant'
                      ? 'mr-auto max-w-3xl bg-blue-50 p-4 text-gray-900'
                      : 'ml-auto max-w-2xl bg-blue-600 px-4 py-3 text-white'
                  }`}
                >
                  <MessageContent content={m.content} />
                </div>
              </div>
            ))}
            {chatLoading && (
              <div className="flex justify-start">
                <div className="mr-auto max-w-3xl rounded-2xl bg-blue-50 p-4 shadow-sm flex items-center gap-2 text-base text-gray-600">
                  <span className="w-2 h-2 bg-blue-600 rounded-full animate-pulse" aria-hidden />
                  Thinking...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>
      {/* Input bar: textarea, dictate (mic), send (always visible) */}
      <div className="shrink-0 border-t border-gray-200 bg-white p-3 antialiased">
        <div className="max-w-3xl mx-auto flex items-end gap-2 rounded-2xl border border-gray-300 bg-gray-100 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/30 pl-4 pr-2 py-2">
          <textarea
            ref={onboardingInputRef}
            value={userInput}
            onChange={(e) => {
              setUserInput(e.target.value);
              const el = e.target;
              el.style.height = 'auto';
              el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
            }}
            onKeyDown={handleOnboardingKeyDown}
            placeholder="Ask about your profile or type here..."
            rows={1}
            className="flex-1 min-h-[44px] max-h-[240px] py-2.5 px-2 text-base text-gray-900 placeholder-gray-500 bg-transparent resize-none overflow-hidden outline-none border-0"
            aria-label="Message"
            style={{ overflow: 'hidden' }}
            disabled={chatLoading}
          />
          {voice.isSupported && (
            <button
              type="button"
              onClick={() => {
                if (voice.isListening) {
                  voice.stopListening();
                } else {
                  voice.startListening();
                }
              }}
              className={`group relative shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition-colors ${
                voice.isListening ? 'bg-red-100 text-red-600 hover:bg-red-200' : 'text-gray-600 hover:bg-gray-200 hover:text-gray-900'
              }`}
              aria-label="Dictate"
            >
              <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2.5 py-1 rounded-md bg-gray-800 text-white text-xs font-medium whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
                Dictate
              </span>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}>
                <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
                <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                <line x1="12" y1="19" x2="12" y2="23" />
                <line x1="8" y1="23" x2="16" y2="23" />
              </svg>
            </button>
          )}
          <button
            type="button"
            onClick={() => sendAiMessage()}
            disabled={chatLoading || !userInput.trim()}
            className="group relative shrink-0 w-9 h-9 rounded-full bg-white border border-gray-300 flex items-center justify-center text-gray-900 shadow-sm hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            aria-label="Send"
          >
            <span className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2.5 py-1 rounded-md bg-gray-800 text-white text-xs font-medium whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity shadow-lg">
              Send
            </span>
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 4l-8 8h5v8h6v-8h5L12 4z" />
            </svg>
          </button>
        </div>
      </div>
      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: hsl(var(--muted)); border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: hsl(var(--border)); border-radius: 10px; }
      `}</style>
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-violet-50 to-blue-100 text-gray-900 px-4 py-6 md:px-6 md:py-8">
      <div className="max-w-6xl mx-auto">
        {/* Header: title + back link */}
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-700 bg-clip-text text-transparent">
              Mandatory Onboarding
            </h1>
            <p className="text-violet-700/90 text-sm md:text-base mt-1 font-medium">Complete your profile to unlock the AI Counsellor.</p>
          </div>
          <Link to="/" className="text-sm font-medium text-violet-700 hover:text-indigo-800 transition">← Back to Home</Link>
        </div>

        {/* Stage bar: 4 steps, shows progress */}
        <div className="rounded-2xl border-2 border-indigo-200 bg-white shadow-lg shadow-indigo-100/50 p-3 md:p-4 mb-6">
          <div className="flex items-center justify-between gap-1 md:gap-2">
            {STAGES.map((stage) => {
              const isActive = currentStage === stage.id;
              const isComplete = isStageComplete(stage.id);
              const unlocked = isStageUnlocked(stage.id);
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => {
                    if (unlocked) {
                      skipAutoAdvanceRef.current = true; // user chose this stage; don't auto-advance
                      setCurrentStage(stage.id);
                    } else {
                      const firstIncomplete = STAGES.findIndex((_, i) => !isStageComplete(i));
                      if (firstIncomplete >= 0) {
                        skipAutoAdvanceRef.current = true;
                        setCurrentStage(firstIncomplete);
                        validateStage(firstIncomplete);
                      }
                    }
                  }}
                  className={`flex flex-1 items-center justify-center gap-1.5 md:gap-2 py-2.5 px-2 md:px-3 rounded-xl font-semibold text-sm transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md'
                      : unlocked
                        ? isComplete
                          ? 'bg-indigo-100 text-indigo-800 hover:bg-indigo-200'
                          : 'bg-gray-50 text-gray-700 hover:bg-gray-100'
                        : 'bg-gray-100 text-gray-400 cursor-not-allowed'
                  }`}
                >
                  <span className="text-base">{stage.icon}</span>
                  <span className="hidden sm:inline truncate">{stage.label}</span>
                  {isComplete && !isActive && <span className="text-indigo-600">✓</span>}
                </button>
              );
            })}
          </div>
          {/* Progress line under labels */}
          <div className="mt-2 h-1.5 w-full rounded-full bg-indigo-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300"
              style={{ width: `${((currentStage + 1) / 4) * 100}%` }}
            />
          </div>
        </div>

        {errors.submit && (
          <div className="mb-4 p-4 bg-red-50 border-2 border-red-200 rounded-xl">
            <p className="text-sm font-medium text-red-700">{errors.submit}</p>
          </div>
        )}
        {success && (
          <div className="mb-4 p-4 bg-emerald-50 border-2 border-emerald-200 rounded-xl">
            <p className="text-sm font-medium text-emerald-700">✅ Profile completed! Redirecting to dashboard...</p>
          </div>
        )}

        {/* Tabs: Form | AI — each takes full width when active */}
        <div className="rounded-2xl border-2 border-indigo-200 bg-white shadow-lg shadow-indigo-100/50 overflow-hidden">
          <div className="flex border-b-2 border-indigo-100">
            <button
              type="button"
              onClick={() => setActiveTab('form')}
              className={`flex-1 px-6 py-4 font-semibold text-base transition-all ${
                activeTab === 'form'
                  ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white border-b-2 border-transparent -mb-0.5'
                  : 'text-gray-600 hover:bg-indigo-50 hover:text-indigo-800'
              }`}
            >
              Form
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ai')}
              className={`flex-1 px-6 py-4 font-semibold text-base transition-all ${
                activeTab === 'ai'
                  ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white border-b-2 border-transparent -mb-0.5'
                  : 'text-gray-600 hover:bg-indigo-50 hover:text-indigo-800'
              }`}
            >
              AI
            </button>
          </div>
          <div className={`min-h-[420px] ${activeTab === 'ai' ? 'flex flex-col md:h-[calc(100vh-12rem)] md:min-h-[520px]' : ''}`}>
            {activeTab === 'form' && <div className="p-4 md:p-6">{formPanel}</div>}
            {activeTab === 'ai' && (
              <div className="flex flex-col flex-1 min-h-[480px] md:min-h-0">
                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{aiPanel}</div>
                {completionPercent === 100 ? (
                  <div className="shrink-0 p-4 border-t border-indigo-100 bg-indigo-50/50 flex justify-center">
                    <button
                      type="button"
                      onClick={handleSubmit}
                      disabled={loading}
                      className="px-8 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-bold shadow-md hover:shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                    >
                      {loading ? 'Saving...' : 'Complete onboarding'}
                    </button>
                  </div>
                ) : (
                  <div className="shrink-0 p-3 border-t border-indigo-100 bg-indigo-50/30 text-center">
                    <p className="text-sm text-gray-600">Answer the questions above to finish. When all fields are filled, a button will appear to complete and go to the dashboard.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default OnboardingPage;
