import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { setToken } from '../utils/auth';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { API_BASE, API_ORIGIN } from '../config/api';

/** Inline lightning icon (no lucide) */
const IconZap = ({ className = 'w-5 h-5' }: { className?: string }) => (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
    </svg>
);

/** Official Google "G" multicolor logo */
const GoogleLogo = ({ className = 'w-5 h-5' }: { className?: string }) => (
    <svg className={className} viewBox="0 0 24 24">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
);

const SignupPage = () => {
    const navigate = useNavigate();
    const [formData, setFormData] = useState({ fullName: '', email: '', password: '', confirmPassword: '' });
    const [errors, setErrors] = useState<{ [key: string]: string }>({});
    const [loading, setLoading] = useState(false);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
        if (errors[e.target.name]) setErrors({ ...errors, [e.target.name]: '' });
    };

    const validateForm = () => {
        const newErrors: { [key: string]: string } = {};
        if (!formData.fullName.trim()) newErrors.fullName = 'Full name is required';
        if (!formData.email.trim()) newErrors.email = 'Email is required';
        else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) newErrors.email = 'Please enter a valid email';
        if (!formData.password) newErrors.password = 'Password is required';
        else if (formData.password.length < 6) newErrors.password = 'Password must be at least 6 characters';
        if (!formData.confirmPassword) newErrors.confirmPassword = 'Please confirm your password';
        else if (formData.password !== formData.confirmPassword) newErrors.confirmPassword = 'Passwords do not match';
        setErrors(newErrors);
        return Object.keys(newErrors).length === 0;
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!validateForm()) return;
        setLoading(true);
        try {
            const response = await fetch(`${API_BASE}/auth/signup`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ fullName: formData.fullName, email: formData.email, password: formData.password }),
            });
            const data = await response.json();
            if (response.ok) {
                if (data.token) {
                    setToken(data.token);
                    navigate('/onboarding');
                } else {
                    setErrors({ submit: 'Something went wrong. Please try again.' });
                }
            } else {
                setErrors({ submit: data.message || 'Signup failed. Please try again.' });
            }
        } catch {
            setErrors({ submit: 'Network error. If you\'re on production, ensure VITE_API_URL points to your backend and the frontend was redeployed after setting it.' });
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleSignup = () => {
        window.location.href = `${API_ORIGIN}/api/auth/google`;
    };

    return (
        <div className="min-h-screen flex bg-background text-foreground overflow-hidden">
            {/* LEFT – Branding panel (logo same place/size as landing nav for better switch feel) */}
            <div className="hidden lg:flex lg:flex-1 lg:min-w-0 relative overflow-hidden bg-gradient-to-br from-primary/10 via-primary/5 to-accent-purple/10 flex-col">
                {/* Logo – exact same size/position as landing nav: top-left, no shift right */}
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
                                <linearGradient id="authPanelGradientA" x1="0%" y1="0%" x2="100%" y2="100%">
                                    <stop offset="0%" stopColor="hsl(var(--primary))" />
                                    <stop offset="100%" stopColor="hsl(var(--accent-purple))" />
                                </linearGradient>
                            </defs>
                            <circle cx="100" cy="100" r="88" stroke="url(#authPanelGradientA)" strokeWidth="1.5" fill="none" />
                        </svg>
                        <svg className="absolute w-[70%] h-[70%] animate-circle-pulse animate-circle-pulse-delay opacity-40" viewBox="0 0 200 200" fill="none" aria-hidden>
                            <circle cx="100" cy="100" r="88" stroke="url(#authPanelGradientA)" strokeWidth="1.25" fill="none" />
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
                    {/* Mobile logo – exact same size as landing nav */}
                    <Link to="/" className="flex items-center gap-3 mb-8 lg:hidden w-fit group" aria-label="Home">
                        <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent-purple flex items-center justify-center shadow-md shadow-primary/20 flex-shrink-0">
                            <IconZap className="w-6 h-6 text-primary-foreground flex-shrink-0" />
                        </div>
                        <span className="text-xl font-bold bg-gradient-to-r from-primary to-accent-purple bg-clip-text text-transparent whitespace-nowrap">AI Counsellor</span>
                    </Link>

                    <h1 className="text-3xl font-bold text-foreground mb-2">Start your journey</h1>
                    <p className="text-muted-foreground mb-8">From confusion to clarity—let's begin.</p>

                    {/* Form card – light tint (design tokens) */}
                    <div className="rounded-2xl border border-primary/20 bg-primary/5 p-6 sm:p-8">
                        <form onSubmit={handleSubmit} className="space-y-5">
                            <Input label="Full Name" type="text" name="fullName" value={formData.fullName} onChange={handleChange} placeholder="John Doe" error={errors.fullName} />
                            <Input label="Email" type="email" name="email" value={formData.email} onChange={handleChange} placeholder="john@example.com" error={errors.email} />
                            <Input label="Password" type="password" name="password" value={formData.password} onChange={handleChange} placeholder="••••••••" error={errors.password} />
                            <Input label="Confirm password" type="password" name="confirmPassword" value={formData.confirmPassword} onChange={handleChange} placeholder="••••••••" error={errors.confirmPassword} />
                            {errors.submit && (
                                <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/50 text-sm text-destructive">{errors.submit}</div>
                            )}
                            <Button type="submit" variant="primary" className="w-full py-3 rounded-xl font-medium" disabled={loading}>
                                {loading ? 'Creating account...' : 'Create My Profile'}
                            </Button>
                        </form>

                        <div className="flex items-center gap-4 my-5">
                            <div className="flex-1 h-px bg-border" />
                            <span className="text-sm text-muted-foreground">Or</span>
                            <div className="flex-1 h-px bg-border" />
                        </div>

                        <button
                            type="button"
                            onClick={handleGoogleSignup}
                            className="w-full py-3 rounded-xl bg-card border border-border text-foreground font-medium hover:bg-muted/50 transition flex items-center justify-center gap-3"
                        >
                            <GoogleLogo />
                            Sign up with Google
                        </button>

                        <p className="text-center text-sm text-muted-foreground mt-5">
                            Already have an account? <Link to="/login" className="text-primary font-medium hover:underline">Log in</Link>
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default SignupPage;
