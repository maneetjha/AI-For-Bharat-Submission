import { useEffect } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Button } from '../components/ui/Button';

/** Inline lightning icon */
const IconZap = ({ className = 'w-5 h-5' }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
  </svg>
);

const VerifyEmailPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const emailFromQuery = searchParams.get('email') || '';

  useEffect(() => {
    const timer = setTimeout(() => navigate('/login'), 2500);
    return () => clearTimeout(timer);
  }, [navigate]);

  return (
    <div className="min-h-screen flex bg-background text-foreground overflow-hidden">
      {/* LEFT – Branding panel (same as login) */}
      <div className="hidden lg:flex lg:flex-1 lg:min-w-0 relative overflow-hidden bg-gradient-to-br from-primary/10 via-primary/5 to-accent-purple/10 flex-col">
        <div className="relative z-20 shrink-0 flex justify-start pl-4 md:pl-8 pr-4 md:pr-8 pt-4 pb-4">
          <Link to="/" className="flex items-center gap-3 w-fit group" aria-label="Home">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent-purple flex items-center justify-center shadow-md shadow-primary/20 group-hover:shadow-primary/30 transition-shadow flex-shrink-0">
              <IconZap className="w-6 h-6 text-primary-foreground flex-shrink-0" />
            </div>
            <span className="text-xl font-bold bg-gradient-to-r from-primary to-accent-purple bg-clip-text text-transparent whitespace-nowrap">AI Counsellor</span>
          </Link>
        </div>

        <div className="absolute inset-0 flex items-center justify-center p-12 pt-24">
          <div className="relative w-full max-w-sm aspect-square flex items-center justify-center">
            <svg className="absolute w-[85%] h-[85%] animate-circle-pulse opacity-50" viewBox="0 0 200 200" fill="none" aria-hidden>
              <defs>
                <linearGradient id="verifyPanelGradientB" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="hsl(var(--primary))" />
                  <stop offset="100%" stopColor="hsl(var(--accent-purple))" />
                </linearGradient>
              </defs>
              <circle cx="100" cy="100" r="88" stroke="url(#verifyPanelGradientB)" strokeWidth="1.5" fill="none" />
            </svg>
            <svg className="absolute w-[70%] h-[70%] animate-circle-pulse animate-circle-pulse-delay opacity-40" viewBox="0 0 200 200" fill="none" aria-hidden>
              <circle cx="100" cy="100" r="88" stroke="url(#verifyPanelGradientB)" strokeWidth="1.25" fill="none" />
            </svg>
            <div className="absolute left-1/2 top-1/2 w-16 h-16 -translate-x-1/2 -translate-y-1/2 rounded-lg bg-card border border-border shadow-md flex items-center justify-center flex-shrink-0">
              <IconZap className="w-8 h-8 text-primary flex-shrink-0" />
            </div>
          </div>
        </div>

        <div className="relative z-10 p-12 mt-auto">
          <p className="text-xl font-medium text-foreground mb-1.5">Your guided path to</p>
          <p className="text-xl font-bold gradient-text">study abroad</p>
        </div>
      </div>

      {/* RIGHT – Form panel (same as login) */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-8 bg-background">
        <div className="w-full max-w-md">
          <Link to="/" className="flex items-center gap-3 mb-8 lg:hidden w-fit group" aria-label="Home">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent-purple flex items-center justify-center shadow-md shadow-primary/20 flex-shrink-0">
              <IconZap className="w-6 h-6 text-primary-foreground flex-shrink-0" />
            </div>
            <span className="text-xl font-bold bg-gradient-to-r from-primary to-accent-purple bg-clip-text text-transparent whitespace-nowrap">AI Counsellor</span>
          </Link>

          <h1 className="text-3xl font-bold text-foreground mb-2">Email verification disabled</h1>
          <p className="text-muted-foreground mb-8">
            OTP verification is currently turned off for this build. Please continue with login.
          </p>

          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-6 sm:p-8">
            {emailFromQuery && (
              <p className="text-sm text-muted-foreground mb-4">
                Account: <span className="font-medium text-foreground">{emailFromQuery}</span>
              </p>
            )}
            <Button type="button" variant="primary" className="w-full py-3 rounded-xl font-medium" onClick={() => navigate('/login')}>
              Go to login
            </Button>

            <p className="text-center text-sm text-muted-foreground mt-6">
              <Link to="/login" className="text-primary font-medium hover:underline">Back to login</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VerifyEmailPage;
