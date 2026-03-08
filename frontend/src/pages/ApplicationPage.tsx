import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { getToken } from '../utils/auth';

// Kept for backwards compatibility with older links.
// All application guidance now lives in the multi-university Strategy Workspace.
export default function ApplicationPage() {
  const navigate = useNavigate();
  const { universityId } = useParams<{ universityId: string }>();

  useEffect(() => {
    if (!getToken()) {
      navigate('/login');
      return;
    }
    navigate(universityId ? `/strategy?u=${encodeURIComponent(universityId)}` : '/strategy');
  }, [navigate, universityId]);

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center">
      <div className="text-center">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-white"></div>
        <p className="mt-4 text-white/70">Redirecting to Strategy Workspace...</p>
      </div>
    </div>
  );
}
