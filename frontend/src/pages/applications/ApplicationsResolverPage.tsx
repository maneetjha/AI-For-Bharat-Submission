import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layout } from '../../components/layout/Layout';
import { getToken } from '../../utils/auth';
import { applicationHubApi } from './api';

const APP_HUB_ACTIVE_KEY = 'application-hub:active-university-id';

export default function ApplicationsResolverPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    let mounted = true;
    (async () => {
      try {
        let focused = '';
        try {
          focused = localStorage.getItem(APP_HUB_ACTIVE_KEY) || '';
        } catch {
          focused = '';
        }

        // Fast path: if we already know the focused university, jump directly.
        if (focused) {
          navigate(`/applications/${encodeURIComponent(focused)}/overview`, { replace: true });
          return;
        }

        const response = await applicationHubApi.getLockedUniversities();
        const locked = response.lockedUniversities || [];
        if (locked.length === 0) {
          const shortlistResponse = await applicationHubApi.getShortlistUniversities();
          const shortlist = shortlistResponse.universities || [];
          if (shortlist.length === 1) {
            const single = shortlist[0];
            await applicationHubApi.lockShortlistUniversity({
              universityId: single.id,
              universityName: single.name,
            });
            try {
              localStorage.setItem(APP_HUB_ACTIVE_KEY, single.id);
            } catch {
              // ignore
            }
            navigate(`/applications/${encodeURIComponent(single.id)}/overview`, { replace: true });
            return;
          }
          if (!mounted) return;
          setMessage('No focused university found. Lock one from Strategy Workspace first.');
          setLoading(false);
          return;
        }

        const validFocused = locked.find((item: any) => item.universityId === focused)?.universityId;
        const activeUniversityId = validFocused || locked[0].universityId;
        try {
          localStorage.setItem(APP_HUB_ACTIVE_KEY, activeUniversityId);
        } catch {
          // ignore
        }
        navigate(`/applications/${encodeURIComponent(activeUniversityId)}/overview`, { replace: true });
      } catch (error: any) {
        if (!mounted) return;
        setMessage(error?.message || 'Unable to open Application Hub right now.');
        setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [navigate]);

  if (loading) {
    return (
      <Layout>
        <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/30 to-blue-100/30 flex items-center justify-center">
          <div className="text-center">
            <div className="mx-auto h-12 w-12 animate-spin rounded-full border-4 border-[#4F46E5] border-t-transparent" />
            <p className="mt-4 text-sm font-medium text-gray-700">Opening Application Hub...</p>
          </div>
        </main>
      </Layout>
    );
  }

  return (
    <Layout>
      <main className="min-h-screen bg-gradient-to-br from-slate-50 via-indigo-50/30 to-blue-100/30 flex items-center justify-center p-6">
        <div className="max-w-lg rounded-2xl border border-gray-200 bg-white p-8 shadow-sm text-center">
          <h1 className="text-xl font-bold text-gray-900">Application Hub unavailable</h1>
          <p className="mt-2 text-sm text-gray-600">{message}</p>
          <button
            type="button"
            onClick={() => navigate('/strategy')}
            className="mt-5 rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Go to Strategy Workspace
          </button>
        </div>
      </main>
    </Layout>
  );
}
