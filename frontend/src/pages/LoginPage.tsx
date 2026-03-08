import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { setToken } from '../utils/auth';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { API_BASE, API_ORIGIN } from '../config/api';

const IconZap = ({ className = 'w-5 h-5' }: { className?: string }) => (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
    </svg>
);

const GoogleLogo = ({ className = 'w-5 h-5' }: { className?: string }) => (
    <svg className={className} viewBox="0 0 24 24">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
);

const LoginPage = () => {
    const navigate = useNavigate();
    const [formData, setFormData] = useState({ email: '', password: '' });
    const [errors, setErrors] = useState<{ [key: string]: string }>({});
    const [loading, setLoading] = useState(false);
    const [showForgotModal, setShowForgotModal] = useState(false);
    const [forgotEmail, setForgotEmail] = useState('');
    const [forgotLoading, setForgotLoading] = useState(false);
    const [forgotSuccess, setForgotSuccess] = useState(false);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
        if (errors[e.target.name]) setErrors({ ...errors, [e.target.name]: '' });
    };

    const validateForm = () => {
        const newErrors: { [key: string]: string } = {};
        if (!formData.email.trim()) newErrors.email = 'Email is required';
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) newErrors.email = 'Please enter a valid email';
        if (!formData.password) newErrors.password = 'Password is required';
        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!validateForm()) return;
        setLoading(true);
        try {
            const response = await fetch(`${API_BASE}/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData),
            });
            const data = await response.json();
            if (response.ok) {
                if (data.token) setToken(data.token);
                navigate(data.onboardingCompleted ? '/dashboard' : '/onboarding');
            } else {
                setErrors({ submit: data.message || 'Login failed. Please check your credentials.' });
            }
        } catch {
            setErrors({ submit: 'Network error. If you\'re on production, ensure VITE_API_URL points to your backend and the frontend was redeployed after setting it.' });
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleLogin = () => {
        window.location.href = `${API_ORIGIN}/api/auth/google`;
    };

    const handleForgotSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!forgotEmail.trim()) return;
        setForgotLoading(true);
        setErrors({});
        try {
            const res = await fetch(`${API_BASE}/auth/forgot-password`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: forgotEmail }),
            });
            const data = await res.json();
            if (res.ok && !(data._dev && !data._dev.userExists)) setForgotSuccess(true);
            else setErrors({ forgotPassword: data.message || 'Failed to send reset email.' });
        } catch {
            setErrors({ forgotPassword: 'Network error. If on production, check VITE_API_URL and redeploy the frontend.' });
        } finally {
            setForgotLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex bg-background text-foreground overflow-hidden">
            {/* LEFT – Branding panel (logo same place/size as landing for better switch feel) */}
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
                                <linearGradient id="authPanelGradientB" x1="0%" y1="0%" x2="100%" y2="100%">
                                    <stop offset="0%" stopColor="hsl(var(--primary))" />
                                    <stop offset="100%" stopColor="hsl(var(--accent-purple))" />
                                </linearGradient>
                            </defs>
                            <circle cx="100" cy="100" r="88" stroke="url(#authPanelGradientB)" strokeWidth="1.5" fill="none" />
                        </svg>
                        <svg className="absolute w-[70%] h-[70%] animate-circle-pulse animate-circle-pulse-delay opacity-40" viewBox="0 0 200 200" fill="none" aria-hidden>
                            <circle cx="100" cy="100" r="88" stroke="url(#authPanelGradientB)" strokeWidth="1.25" fill="none" />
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

            {/* RIGHT – Form panel */}
            <div className="flex-1 flex items-center justify-center p-6 sm:p-8 bg-background">
                <div className="w-full max-w-md">
                    <Link to="/" className="flex items-center gap-3 mb-8 lg:hidden w-fit group" aria-label="Home">
                        <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent-purple flex items-center justify-center shadow-md shadow-primary/20 flex-shrink-0">
                            <IconZap className="w-6 h-6 text-primary-foreground flex-shrink-0" />
                        </div>
                        <span className="text-xl font-bold bg-gradient-to-r from-primary to-accent-purple bg-clip-text text-transparent whitespace-nowrap">AI Counsellor</span>
                    </Link>

                    <h1 className="text-3xl font-bold text-foreground mb-2">Welcome back</h1>
                    <p className="text-muted-foreground mb-8">From confusion to clarity—sign in to continue.</p>

                    <div className="rounded-2xl border border-primary/20 bg-primary/5 p-6 sm:p-8">
                        <form onSubmit={handleSubmit} className="space-y-5">
                            <Input
                                label="Email"
                                type="email"
                                name="email"
                                value={formData.email}
                                onChange={handleChange}
                                placeholder="john@example.com"
                                error={errors.email}
                            />
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <label className="text-sm font-medium text-foreground">Password</label>
                                    <button type="button" onClick={() => setShowForgotModal(true)} className="text-sm text-primary font-medium hover:underline">
                                        Forgot password?
                                    </button>
                                </div>
                                <Input
                                    type="password"
                                    name="password"
                                    value={formData.password}
                                    onChange={handleChange}
                                    placeholder="••••••••"
                                    error={errors.password}
                                />
                            </div>
                            {errors.submit && (
                                <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/50 text-sm text-destructive">{errors.submit}</div>
                            )}
                            <Button type="submit" variant="primary" className="w-full py-3 rounded-xl font-medium" disabled={loading}>
                                {loading ? 'Signing in...' : 'Sign In'}
                            </Button>
                        </form>

                        <div className="flex items-center gap-4 my-5">
                            <div className="flex-1 h-px bg-border" />
                            <span className="text-sm text-muted-foreground">Or</span>
                            <div className="flex-1 h-px bg-border" />
                        </div>

                        <button
                            type="button"
                            onClick={handleGoogleLogin}
                            className="w-full py-3 rounded-xl bg-card border border-border text-foreground font-medium hover:bg-muted/50 transition flex items-center justify-center gap-3"
                        >
                            <GoogleLogo />
                            Sign in with Google
                        </button>

                        <p className="text-center text-sm text-muted-foreground mt-5">
                            Don't have an account? <Link to="/signup" className="text-primary font-medium hover:underline">Sign up</Link>
                        </p>
                    </div>
                </div>
            </div>

            {showForgotModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setShowForgotModal(false)}>
                    <div className="flex flex-col items-center w-full max-w-md" onClick={(e) => e.stopPropagation()}>
                        <div className="relative w-full rounded-xl border border-border bg-card/80 backdrop-blur-md p-6 shadow-sm">
                            <h2 className="text-2xl font-bold mb-2 text-foreground">Reset password</h2>
                            <p className="text-muted-foreground text-sm mb-6">Enter your email and we'll send you a reset link.</p>
                            {forgotSuccess ? (
                                <div className="text-center space-y-4">
                                    <div className="w-14 h-14 mx-auto rounded-full bg-primary/10 border border-primary/30 flex items-center justify-center">
                                        <svg className="w-7 h-7 text-primary" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                                        </svg>
                                    </div>
                                    <p className="text-muted-foreground">Check your email at <strong className="text-foreground">{forgotEmail}</strong></p>
                                    <Button variant="secondary" onClick={() => { setShowForgotModal(false); setForgotSuccess(false); setForgotEmail(''); }}>Back to login</Button>
                                    <p className="text-red-600 text-sm pt-2">Make sure you check your spam folder if you don&apos;t see the email.</p>
                                </div>
                            ) : (
                                <form onSubmit={handleForgotSubmit} className="space-y-4">
                                    <Input type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} placeholder="john@example.com" label="Email" error={errors.forgotPassword} />
                                    <div className="flex gap-3">
                                        <Button type="button" variant="secondary" className="flex-1" onClick={() => setShowForgotModal(false)}>Cancel</Button>
                                        <Button type="submit" variant="primary" className="flex-1" disabled={forgotLoading}>{forgotLoading ? 'Sending...' : 'Send reset link'}</Button>
                                    </div>
                                </form>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default LoginPage;
