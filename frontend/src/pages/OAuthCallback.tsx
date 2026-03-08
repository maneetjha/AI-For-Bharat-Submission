import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { setToken } from '../utils/auth';
import { API_BASE } from '../config/api';

const OAuthCallback = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const error = searchParams.get('error');

  useEffect(() => {
    if (error) {
      // Handle error - redirect to login
      navigate('/login?error=google_auth_failed');
      return;
    }

    if (token) {
      // Store token first so we don't lose the session
      setToken(token);
      // Check onboarding status by fetching user data
      fetch(`${API_BASE}/auth/me`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      })
        .then((res) => res.json())
        .then((data) => {
          if (data.user) {
            if (data.user.onboardingCompleted) {
              navigate('/dashboard');
            } else {
              navigate('/onboarding');
            }
          } else {
            // No user in response but we have token: go to dashboard (app will validate)
            navigate('/dashboard');
          }
        })
        .catch(() => {
          // Network/CORS failure: token is stored; go to dashboard so we don't drop the user
          navigate('/dashboard');
        });
    } else {
      navigate('/login');
    }
  }, [token, error, navigate]);

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center">
      <div className="text-center">
        <div className="w-16 h-16 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
        <p className="text-muted-foreground">Completing sign in...</p>
      </div>
    </div>
  );
};

export default OAuthCallback;
