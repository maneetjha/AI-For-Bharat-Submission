import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { getAuthHeaders, getToken } from '../utils/auth';
import { useRecalc } from '../context/RecalcContext';
import { Layout } from '../components/layout/Layout';
import { Card, CardHeader, CardTitle } from '../components/ui/Card';
import { Input } from '../components/ui/Input';
import { Button } from '../components/ui/Button';
import { API_BASE } from '../config/api';

// Shared constants with onboarding
const EDUCATION_LEVELS = ['High School', "Bachelor's", "Master's", 'PhD'];
const DEGREE_OPTIONS = ["Bachelor's", "Master's", 'MBA', 'PhD'];
const INTAKE_SEASONS = ['Fall', 'Spring', 'Winter'];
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
const FUNDING_TYPES = ['Self-funded', 'Scholarship', 'Loan', 'Mixed'];
const EXAM_STATUS = ['Not Started', 'Booked', 'Completed', 'Not Required'];
const ENGLISH_TESTS = ['IELTS', 'TOEFL', 'PTE', 'Duolingo', 'None'];
const GMAT_GRE_OPTIONS = ['GRE', 'GMAT', 'None', 'Not Required'];
const SOP_STATUS = ['Not Started', 'Draft', 'Ready'];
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

type ProfileForm = {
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
  budgetMin: string;
  budgetMax: string;
  fundingType: string;
  englishTest: string;
  englishStatus: string;
  englishScore: string;
  gmatGre: string;
  gmatGreStatus: string;
  gmatGreScore: string;
  sopStatus: string;
};

const emptyForm: ProfileForm = {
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
  budgetMin: '',
  budgetMax: '',
  fundingType: '',
  englishTest: '',
  englishStatus: '',
  englishScore: '',
  gmatGre: '',
  gmatGreStatus: '',
  gmatGreScore: '',
  sopStatus: '',
};

interface UserData {
  id: string;
  fullName: string;
  email: string;
  onboardingCompleted: boolean;
}

interface ProfileRecord {
  educationLevel: string;
  currentDegree: string;
  major: string;
  graduationYear: number;
  gpa: number | null;
  cgpaScale: string | null;
  intendedDegree: string;
  targetField: string;
  targetIntakeYear: number;
  targetIntakeSeason: string | null;
  preferredCountries: string[];
  budgetMin: number | null;
  budgetMax: number | null;
  budgetCurrency: string;
  fundingType: string;
  englishTest: string | null;
  englishStatus: string | null;
  englishScore: number | null;
  gmatGre: string | null;
  gmatGreStatus: string | null;
  gmatGreScore: number | null;
  sopStatus: string;
}

/** Lock body scroll when modal is open so the modal stays in viewport center (same as shortlist lock). */
function LockBodyScroll() {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);
  return null;
}

const ProfilePage = () => {
  const navigate = useNavigate();
  const {
    setDashboardRecalculating,
    invalidateDiscoverRecommendations,
    invalidateDashboard,
    profileDataCache,
    setProfileDataCache,
    profileInvalidated,
    clearProfileInvalidated,
    invalidateProfile,
  } = useRecalc();
  const [user, setUser] = useState<UserData | null>(null);
  const [hasPassword, setHasPassword] = useState(false);
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [lockedCount, setLockedCount] = useState(0);

  // Account form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountMessage, setAccountMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Password form
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Profile form (onboarding fields)
  const [form, setForm] = useState<ProfileForm>(emptyForm);
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showProfileSaveSuccessModal, setShowProfileSaveSuccessModal] = useState(false);

  const fetchData = useCallback(async () => {
    if (!getToken()) return;
    try {
      const [meRes, profileRes, dashboardRes] = await Promise.all([
        fetch(`${API_BASE}/auth/me`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE}/profile`, { headers: getAuthHeaders() }),
        fetch(`${API_BASE}/dashboard`, { headers: getAuthHeaders() }),
      ]);

      const meJson = await meRes.json();
      if (!meRes.ok) {
        if (meJson.redirectTo) navigate(meJson.redirectTo);
        return;
      }
      let userData: UserData | null = null;
      let hasPasswordVal = false;
      if (meJson.user) {
        userData = meJson.user;
        setUser(meJson.user);
        setFullName(meJson.user.fullName);
        setEmail(meJson.user.email);
        hasPasswordVal = meJson.hasPassword ?? false;
        setHasPassword(hasPasswordVal);
      }

      let profileData: ProfileRecord | null = null;
      let formData: ProfileForm = emptyForm;
      const profileJson = await profileRes.json();
      if (profileRes.ok && profileJson.profile) {
        const p = profileJson.profile;
        profileData = p;
        formData = {
          educationLevel: p.educationLevel ?? '',
          currentDegree: p.currentDegree ?? '',
          major: p.major ?? '',
          graduationYear: String(p.graduationYear ?? ''),
          gpa: p.gpa != null ? String(p.gpa) : '',
          intendedDegree: p.intendedDegree ?? '',
          targetField: p.targetField ?? '',
          targetIntakeYear: String(p.targetIntakeYear ?? ''),
          targetIntakeSeason: p.targetIntakeSeason ?? '',
          preferredCountries: Array.isArray(p.preferredCountries) ? p.preferredCountries : [],
          budgetMin: p.budgetMin != null ? String(p.budgetMin) : '',
          budgetMax: p.budgetMax != null ? String(p.budgetMax) : '',
          fundingType: p.fundingType ?? '',
          englishTest: p.englishTest ?? '',
          englishStatus: p.englishStatus ?? '',
          englishScore: p.englishScore != null ? String(p.englishScore) : '',
          gmatGre: p.gmatGre ?? '',
          gmatGreStatus: p.gmatGreStatus ?? '',
          gmatGreScore: p.gmatGreScore != null ? String(p.gmatGreScore) : '',
          sopStatus: p.sopStatus ?? '',
        };
        setProfile(p);
        setForm(formData);
      } else {
        setProfile(null);
        setForm(emptyForm);
      }

      let lockedCountVal = 0;
      const dashJson = await dashboardRes.json();
      if (dashboardRes.ok && dashJson.stats?.lockedCount != null) {
        lockedCountVal = dashJson.stats.lockedCount;
        setLockedCount(lockedCountVal);
      }

      setProfileDataCache({
        user: userData,
        hasPassword: hasPasswordVal,
        profile: profileData,
        form: formData,
        lockedCount: lockedCountVal,
      });
      clearProfileInvalidated();
    } catch {
      setUser(null);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [navigate, setProfileDataCache, clearProfileInvalidated]);

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    // Use cache if valid (no account change since last load)
    if (profileDataCache && !profileInvalidated) {
      const c = profileDataCache as {
        user: UserData | null;
        hasPassword: boolean;
        profile: ProfileRecord | null;
        form: ProfileForm;
        lockedCount: number;
      };
      setUser(c.user ?? null);
      setHasPassword(c.hasPassword ?? false);
      setProfile(c.profile ?? null);
      setForm(c.form ?? emptyForm);
      setLockedCount(c.lockedCount ?? 0);
      if (c.user) {
        setFullName(c.user.fullName);
        setEmail(c.user.email);
      }
      setLoading(false);
      return;
    }
    fetchData();
  }, [navigate, fetchData, profileDataCache, profileInvalidated]);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountMessage(null);
    if (!fullName.trim() || !email.trim()) return;
    setAccountSaving(true);
    try {
      const res = await fetch(`${API_BASE}/auth/me`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        body: JSON.stringify({ fullName: fullName.trim(), email: email.trim() }),
      });
      const json = await res.json();
      if (res.ok) {
        setUser((u) => (u ? { ...u, fullName: json.user.fullName, email: json.user.email } : null));
        invalidateProfile(); // so next visit to Profile refetches and shows fresh account data
        setAccountMessage({ type: 'success', text: 'Account updated.' });
      } else {
        setAccountMessage({ type: 'error', text: json.message || 'Failed to update account.' });
      }
    } catch {
      setAccountMessage({ type: 'error', text: 'Network error.' });
    } finally {
      setAccountSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMessage(null);
    if (newPassword !== confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'New passwords do not match.' });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordMessage({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    setPasswordSaving(true);
    try {
      const res = await fetch(`${API_BASE}/auth/change-password`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const json = await res.json();
      if (res.ok) {
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
        setPasswordMessage({ type: 'success', text: 'Password updated.' });
      } else {
        setPasswordMessage({ type: 'error', text: json.message || 'Failed to update password.' });
      }
    } catch {
      setPasswordMessage({ type: 'error', text: 'Network error.' });
    } finally {
      setPasswordSaving(false);
    }
  };

  const updateForm = (field: keyof ProfileForm, value: string | string[]) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (profileErrors[field]) setProfileErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const toggleCountry = (code: string) => {
    setForm((prev) => {
      const exists = prev.preferredCountries.includes(code);
      const next = exists
        ? prev.preferredCountries.filter((c) => c !== code)
        : [...prev.preferredCountries, code];
      return { ...prev, preferredCountries: next };
    });
    if (profileErrors.preferredCountries) setProfileErrors((prev) => ({ ...prev, preferredCountries: '' }));
  };

  const validateProfile = (): boolean => {
    const err: Record<string, string> = {};
    const required: (keyof ProfileForm)[] = [
      'educationLevel',
      'currentDegree',
      'major',
      'graduationYear',
      'intendedDegree',
      'targetField',
      'targetIntakeYear',
      'targetIntakeSeason',
      'fundingType',
      'englishTest',
      'englishStatus',
      'gmatGre',
      'gmatGreStatus',
      'sopStatus',
    ];
    required.forEach((key) => {
      const v = form[key];
      if (Array.isArray(v)) {
        if (v.length === 0) err[key] = 'Required';
      } else if (!String(v).trim()) err[key] = 'Required';
    });
    if (form.englishStatus === 'Completed' && !String(form.englishScore || '').trim()) err.englishScore = 'Score required when status is Completed';
    if (form.gmatGreStatus === 'Completed' && !String(form.gmatGreScore || '').trim()) err.gmatGreScore = 'Score required when status is Completed';
    if (form.graduationYear && !/^\d{4}$/.test(form.graduationYear)) err.graduationYear = 'Must be a 4-digit year';
    if (form.targetIntakeYear && !/^\d{4}$/.test(form.targetIntakeYear)) err.targetIntakeYear = 'Must be a 4-digit year';
    if (form.preferredCountries.length === 0) err.preferredCountries = 'Select at least one country';
    setProfileErrors(err);
    return Object.keys(err).length === 0;
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMessage(null);
    if (!validateProfile()) return;
    setProfileSaving(true);
    try {
      const min = form.budgetMin ? parseFloat(form.budgetMin) : null;
      const max = form.budgetMax ? parseFloat(form.budgetMax) : null;
      const gpaStr = form.gpa.trim();
      let gpa: number | null = null;
      let cgpaScale = '4.0';
      if (gpaStr) {
        const cleaned = gpaStr.replace(/[^\d.]/g, '');
        const val = parseFloat(cleaned);
        if (!isNaN(val)) {
          gpa = val;
          if (val <= 4.5) cgpaScale = '4.0';
          else if (val <= 10) cgpaScale = '10.0';
          else cgpaScale = '100';
        }
      }
      const payload = {
        educationLevel: form.educationLevel,
        currentDegree: form.currentDegree,
        major: form.major,
        graduationYear: parseInt(form.graduationYear, 10),
        gpa,
        cgpaScale,
        intendedDegree: form.intendedDegree,
        targetField: form.targetField,
        targetIntakeYear: parseInt(form.targetIntakeYear, 10),
        targetIntakeSeason: form.targetIntakeSeason,
        budgetMin: min,
        budgetMax: max,
        budgetCurrency: 'USD',
        fundingType: form.fundingType,
        preferredCountries: form.preferredCountries,
        englishTest: form.englishTest,
        englishStatus: form.englishStatus,
        englishScore: form.englishStatus === 'Completed' && form.englishScore ? parseFloat(form.englishScore) : null,
        gmatGre: form.gmatGre,
        gmatGreStatus: form.gmatGreStatus,
        gmatGreScore: form.gmatGreStatus === 'Completed' && form.gmatGreScore ? parseFloat(form.gmatGreScore) : null,
        sopStatus: form.sopStatus,
      };
      const res = await fetch(`${API_BASE}/profile/complete`, {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.ok) {
        setDashboardRecalculating(true);
        invalidateDiscoverRecommendations();
        invalidateDashboard();
        setProfileMessage(null);
        setShowProfileSaveSuccessModal(true);
        fetchData();
      } else {
        setProfileMessage({ type: 'error', text: json.message || 'Failed to save profile.' });
      }
    } catch {
      setProfileMessage({ type: 'error', text: 'Network error.' });
    } finally {
      setProfileSaving(false);
    }
  };

  if (loading) {
    return (
      <Layout user={user ? { fullName: user.fullName, email: user.email } : undefined} access={{ onboardingCompleted: !!profile, lockedCount }}>
        <div className="flex min-h-[60vh] items-center justify-center bg-fixed bg-gradient-to-br from-primary/10 via-background to-accent-purple/10">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-border border-t-primary" />
        </div>
      </Layout>
    );
  }

  if (!user) {
    return (
      <Layout>
        <div className="flex min-h-[60vh] items-center justify-center bg-fixed bg-gradient-to-br from-primary/10 via-background to-accent-purple/10">
          <div className="max-w-2xl mx-auto px-6 py-12 text-center">
            <p className="text-muted-foreground mb-4">Could not load profile.</p>
            <Button onClick={() => navigate('/dashboard')}>Go to Dashboard</Button>
          </div>
        </div>
      </Layout>
    );
  }

  return (
    <Layout
      user={{ fullName: user.fullName, email: user.email }}
      access={{ onboardingCompleted: !!profile, lockedCount }}
    >
      <div className="min-h-screen bg-fixed bg-gradient-to-br from-primary/10 via-background to-accent-purple/10 px-6 py-8">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-2xl font-bold text-foreground mb-2">Profile</h1>
          <p className="text-muted-foreground mb-2">
            Edit your account and study-abroad details. Any profile change will refresh university recommendations, tasks, and acceptance estimates so the AI Counsellor always uses your latest information.
          </p>

          {/* Account */}
          <Card className="mb-6 bg-white border border-gray-200 shadow-sm">
            <CardHeader>
              <CardTitle className="text-gray-900">Account</CardTitle>
            </CardHeader>
            <form onSubmit={handleSaveAccount} className="space-y-4">
              <Input
                label="Full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your name"
              />
              <Input
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
              {accountMessage && (
                <p className={`text-sm ${accountMessage.type === 'success' ? 'text-green-600' : 'text-red-600'}`}>
                  {accountMessage.text}
                </p>
              )}
              <Button type="submit" disabled={accountSaving}>
                {accountSaving ? 'Saving...' : 'Save account'}
              </Button>
            </form>
          </Card>

          {/* Password (only for email/password accounts) */}
          {hasPassword && (
            <Card className="mb-6 bg-white border border-gray-200 shadow-sm">
              <CardHeader>
                <CardTitle className="text-gray-900">Change password</CardTitle>
              </CardHeader>
              <form onSubmit={handleChangePassword} className="space-y-4">
                <Input
                  label="Current password"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                />
                <Input
                  label="New password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 6 characters"
                />
                <Input
                  label="Confirm new password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                />
                {passwordMessage && (
                  <p className={`text-sm ${passwordMessage.type === 'success' ? 'text-green-600' : 'text-red-600'}`}>
                    {passwordMessage.text}
                  </p>
                )}
                <Button type="submit" disabled={passwordSaving}>
                  {passwordSaving ? 'Updating...' : 'Update password'}
                </Button>
              </form>
            </Card>
          )}

          {/* Study-abroad profile */}
          {profile ? (
            <>
            <Card className="mb-6 bg-white border border-gray-200 shadow-sm">
              <CardHeader>
                <CardTitle className="text-gray-900">Study-abroad profile</CardTitle>
                <p className="text-sm text-muted-foreground mt-1">Profile strength will recalculate. For tasks, go to the To-Do list on Dashboard, clear old ones if needed, and click Generate AI to add new ones (10 per click, no duplicates).</p>
              </CardHeader>
              <form onSubmit={handleSaveProfile} className="space-y-6">
                {/* Education */}
                <div>
                  <h4 className="text-sm font-semibold text-gray-900 mb-3">Education</h4>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Education level</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.educationLevel}
                        onChange={(e) => updateForm('educationLevel', e.target.value)}
                      >
                        <option value="">Select</option>
                        {EDUCATION_LEVELS.map((l) => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                      </select>
                      {profileErrors.educationLevel && <p className="text-xs text-red-600 mt-1">{profileErrors.educationLevel}</p>}
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Current degree</label>
                      <input
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        placeholder="e.g. B.Tech, MBA"
                        value={form.currentDegree}
                        onChange={(e) => updateForm('currentDegree', e.target.value)}
                      />
                      {profileErrors.currentDegree && <p className="text-xs text-red-600 mt-1">{profileErrors.currentDegree}</p>}
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Major</label>
                      <input
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        placeholder="e.g. Computer Science"
                        list="profile-fields"
                        value={form.major}
                        onChange={(e) => updateForm('major', e.target.value)}
                      />
                      <datalist id="profile-fields">
                        {POPULAR_FIELDS.map((f) => <option key={f} value={f} />)}
                      </datalist>
                      {profileErrors.major && <p className="text-xs text-red-600 mt-1">{profileErrors.major}</p>}
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Graduation year</label>
                      <input
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        placeholder="e.g. 2025"
                        value={form.graduationYear}
                        onChange={(e) => updateForm('graduationYear', e.target.value)}
                      />
                      {profileErrors.graduationYear && <p className="text-xs text-red-600 mt-1">{profileErrors.graduationYear}</p>}
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm text-gray-600 mb-1">GPA / % (optional)</label>
                      <input
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        placeholder="e.g. 3.6, 8.5, 85%"
                        value={form.gpa}
                        onChange={(e) => updateForm('gpa', e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* Target */}
                <div>
                  <h4 className="text-sm font-semibold text-gray-900 mb-3">Target</h4>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Intended degree</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.intendedDegree}
                        onChange={(e) => updateForm('intendedDegree', e.target.value)}
                      >
                        <option value="">Select</option>
                        {DEGREE_OPTIONS.map((d) => (
                          <option key={d} value={d}>{d}</option>
                        ))}
                      </select>
                      {profileErrors.intendedDegree && <p className="text-xs text-red-600 mt-1">{profileErrors.intendedDegree}</p>}
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Target field</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.targetField}
                        onChange={(e) => updateForm('targetField', e.target.value)}
                      >
                        <option value="">Select</option>
                        {POPULAR_FIELDS.map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                      </select>
                      {profileErrors.targetField && <p className="text-xs text-red-600 mt-1">{profileErrors.targetField}</p>}
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Intake year</label>
                      <input
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        placeholder="e.g. 2026"
                        value={form.targetIntakeYear}
                        onChange={(e) => updateForm('targetIntakeYear', e.target.value)}
                      />
                      {profileErrors.targetIntakeYear && <p className="text-xs text-red-600 mt-1">{profileErrors.targetIntakeYear}</p>}
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Intake season</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.targetIntakeSeason}
                        onChange={(e) => updateForm('targetIntakeSeason', e.target.value)}
                      >
                        <option value="">Select</option>
                        {INTAKE_SEASONS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                      {profileErrors.targetIntakeSeason && <p className="text-xs text-red-600 mt-1">{profileErrors.targetIntakeSeason}</p>}
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm text-gray-600 mb-2">Preferred countries</label>
                      <div className="flex flex-wrap gap-2">
                        {COUNTRIES.map((c) => (
                          <button
                            key={c.code}
                            type="button"
                            onClick={() => toggleCountry(c.code)}
                            className={`rounded-full border px-3 py-1 text-xs font-medium transition ${form.preferredCountries.includes(c.code) ? 'border-primary bg-primary text-primary-foreground' : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400'}`}
                          >
                            {c.name}
                          </button>
                        ))}
                      </div>
                      {profileErrors.preferredCountries && <p className="text-xs text-red-600 mt-1">{profileErrors.preferredCountries}</p>}
                    </div>
                  </div>
                </div>

                {/* Budget */}
                <div>
                  <h4 className="text-sm font-semibold text-gray-900 mb-3">Budget</h4>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Min per year (USD)</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        placeholder="e.g. 20000"
                        value={form.budgetMin}
                        onChange={(e) => updateForm('budgetMin', e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">Max per year (USD)</label>
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        placeholder="e.g. 40000"
                        value={form.budgetMax}
                        onChange={(e) => updateForm('budgetMax', e.target.value)}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-sm text-gray-600 mb-1">Funding type</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.fundingType}
                        onChange={(e) => updateForm('fundingType', e.target.value)}
                      >
                        <option value="">Select</option>
                        {FUNDING_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                      {profileErrors.fundingType && <p className="text-xs text-red-600 mt-1">{profileErrors.fundingType}</p>}
                    </div>
                  </div>
                </div>

                {/* Exams & readiness */}
                <div>
                  <h4 className="text-sm font-semibold text-gray-900 mb-3">Exams & readiness</h4>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">English test</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.englishTest}
                        onChange={(e) => updateForm('englishTest', e.target.value)}
                      >
                        <option value="">Select</option>
                        {ENGLISH_TESTS.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                      {profileErrors.englishTest && <p className="text-xs text-red-600 mt-1">{profileErrors.englishTest}</p>}
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">English status</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.englishStatus}
                        onChange={(e) => updateForm('englishStatus', e.target.value)}
                      >
                        <option value="">Select</option>
                        {EXAM_STATUS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                      {profileErrors.englishStatus && <p className="text-xs text-red-600 mt-1">{profileErrors.englishStatus}</p>}
                    </div>
                    {form.englishStatus === 'Completed' && (
                      <div>
                        <label className="block text-sm text-gray-600 mb-1">English test score</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="e.g. 7.5 (IELTS) or 100 (TOEFL)"
                          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                          value={form.englishScore}
                          onChange={(e) => updateForm('englishScore', e.target.value)}
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">GRE / GMAT</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.gmatGre}
                        onChange={(e) => updateForm('gmatGre', e.target.value)}
                      >
                        <option value="">Select</option>
                        {GMAT_GRE_OPTIONS.map((o) => (
                          <option key={o} value={o}>{o}</option>
                        ))}
                      </select>
                      {profileErrors.gmatGre && <p className="text-xs text-red-600 mt-1">{profileErrors.gmatGre}</p>}
                    </div>
                    <div>
                      <label className="block text-sm text-gray-600 mb-1">GRE / GMAT status</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.gmatGreStatus}
                        onChange={(e) => updateForm('gmatGreStatus', e.target.value)}
                      >
                        <option value="">Select</option>
                        {EXAM_STATUS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                      {profileErrors.gmatGreStatus && <p className="text-xs text-red-600 mt-1">{profileErrors.gmatGreStatus}</p>}
                    </div>
                    {form.gmatGreStatus === 'Completed' && (
                      <div>
                        <label className="block text-sm text-gray-600 mb-1">GRE / GMAT score</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="e.g. 320 (GRE) or 650 (GMAT)"
                          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                          value={form.gmatGreScore}
                          onChange={(e) => updateForm('gmatGreScore', e.target.value)}
                        />
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <label className="block text-sm text-gray-600 mb-1">SOP status</label>
                      <select
                        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-gray-900"
                        value={form.sopStatus}
                        onChange={(e) => updateForm('sopStatus', e.target.value)}
                      >
                        <option value="">Select</option>
                        {SOP_STATUS.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                      {profileErrors.sopStatus && <p className="text-xs text-red-600 mt-1">{profileErrors.sopStatus}</p>}
                    </div>
                  </div>
                </div>

                {profileMessage && !showProfileSaveSuccessModal && (
                  <p className={`text-sm ${profileMessage.type === 'success' ? 'text-green-600' : 'text-red-600'}`}>
                    {profileMessage.text}
                  </p>
                )}
                <Button type="submit" disabled={profileSaving}>
                  {profileSaving ? 'Saving...' : 'Save profile'}
                </Button>
              </form>
            </Card>

          {showProfileSaveSuccessModal && createPortal(
            <>
              <LockBodyScroll />
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-gray-900/75" onClick={() => setShowProfileSaveSuccessModal(false)} aria-hidden />
                <div className="relative bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl">
                  <div className="flex items-center space-x-3 mb-4">
                    <div className="w-12 h-12 bg-green-100 rounded-lg flex items-center justify-center shrink-0">
                      <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                    </div>
                    <h3 className="text-xl font-bold text-gray-900">Profile saved</h3>
                  </div>
                  <div className="bg-green-50 border border-green-200 rounded-lg p-4 mb-6">
                    <p className="text-sm text-green-800">
                      Profile strength is being recalculated—check Dashboard and Discover for updated recommendations.
                      Please go to the To-Do list on the Dashboard and click <strong>Generate AI</strong> to get new tasks based on your latest profile. New AI-generated tasks may be added; existing tasks (manual and AI) are never removed.
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => setShowProfileSaveSuccessModal(false)}
                      className="flex-1 px-4 py-2.5 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 transition"
                    >
                      Stay
                    </button>
                    <button
                      type="button"
                      onClick={() => { setShowProfileSaveSuccessModal(false); navigate('/dashboard'); }}
                      className="flex-1 rounded-lg bg-[#4F46E5] px-4 py-2.5 font-medium text-white transition hover:bg-[#4338CA]"
                    >
                      Go to Dashboard
                    </button>
                  </div>
                </div>
              </div>
            </>,
            document.body
          )}
            </>

          ) : (
            <Card className="mb-6 bg-white border border-gray-200 shadow-sm">
              <p className="text-gray-700">Complete onboarding to edit your study-abroad profile here.</p>
              <Button className="mt-4" onClick={() => navigate('/onboarding')}>
                Complete onboarding
              </Button>
            </Card>
          )}
        </div>
      </div>
    </Layout>
  );
};

export default ProfilePage;
