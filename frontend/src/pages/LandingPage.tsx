import { useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { SoundWaveAnimation } from '../components/ui/SoundWaveAnimation';
import { GradientBackground } from '../components/ui/GradientBackground';

/** Inline SVG icons in primary color (no external deps) */
const IconBrain = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
  </svg>
);
const IconGraduationCap = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l9-5-9-5-9 5 9 5z" />
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z" />
  </svg>
);
const IconListChecks = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
  </svg>
);

const features = [
  {
    title: 'AI-Powered Guidance',
    desc: 'Personalized advice based on your profile and goals.',
    Icon: IconBrain,
  },
  {
    title: 'University Recommendations',
    desc: 'Dream, Target, and Safe fits with fit scores and analysis.',
    Icon: IconGraduationCap,
  },
  {
    title: 'Step-by-Step Support',
    desc: 'Documents, timeline, and application tasks in one place.',
    Icon: IconListChecks,
  },
];

const LandingPage = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background text-foreground overflow-hidden relative">
      <GradientBackground />

      {/* Navigation */}
      <nav className="relative z-50 border-b border-border bg-card/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1400px] px-4 md:px-8 py-4 flex items-center justify-between">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-3 group"
            aria-label="Home"
          >
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent-purple flex items-center justify-center shadow-md shadow-primary/20 group-hover:shadow-primary/30 transition-shadow">
              <svg className="w-6 h-6 text-primary-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
            </div>
            <span className="text-xl font-bold bg-gradient-to-r from-primary to-accent-purple bg-clip-text text-transparent">AI Counsellor</span>
          </button>
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate('/how-it-works')}
              className="px-4 py-2.5 text-sm font-medium text-foreground hover:text-foreground/80 transition"
            >
              How It Works
            </button>
            <Button variant="ghostLight" onClick={() => navigate('/login')}>
              Sign In
            </Button>
            <Button variant="primary" onClick={() => navigate('/signup')}>
              Get Started
            </Button>
          </div>
        </div>
      </nav>

      <main className="relative z-10 py-16 md:py-24 px-4 md:px-8">
        <div className="mx-auto max-w-[1400px]">
          <div className="absolute left-0 right-0 top-0 h-[420px] overflow-hidden pointer-events-none -z-[1]">
            <SoundWaveAnimation />
          </div>

          <div className="relative z-10 max-w-5xl mx-auto text-center">
            {/* Badge */}
            <div className="inline-flex items-center rounded-full bg-primary/10 border border-border px-5 py-2 text-sm font-medium text-primary mb-8">
              From confusion to clarity
            </div>

            {/* Headline */}
            <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-bold tracking-tight leading-tight mb-6">
              <span className="block gradient-text">
                From profile to acceptance guided by AI.
              </span>
            </h1>

            {/* Subheadline */}
            <div className="rounded-xl border border-border bg-card/80 backdrop-blur-md shadow-sm max-w-2xl mx-auto mb-10 px-8 py-6">
              <p className="text-lg md:text-xl text-card-foreground leading-relaxed">
                Tell us your goals, budget, and background. We'll build your university shortlist, flag risks, and guide every step until you apply.
              </p>
            </div>

            {/* CTAs */}
            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              <Button
                variant="primary"
                className="min-w-[200px] rounded-full px-8 py-3.5 text-base font-medium"
                onClick={() => navigate('/signup')}
              >
                Start My Journey
              </Button>
              <Button
                variant="ghostLight"
                className="min-w-[200px] rounded-full px-8 py-3.5 text-base"
                onClick={() => navigate('/how-it-works')}
              >
                See How It Works
              </Button>
            </div>
          </div>

          {/* Features - inline SVG icons in primary color */}
          <div className="mt-24 grid gap-6 sm:grid-cols-2 md:grid-cols-3 max-w-6xl mx-auto">
            {features.map((f, i) => {
              const Icon = f.Icon;
              return (
                <div
                  key={i}
                  className="rounded-xl border border-border bg-card/80 backdrop-blur-md p-6 text-left hover:bg-card hover:border-primary/20 transition-all duration-200 group shadow-sm"
                >
                  <div className="mb-4 inline-flex rounded-lg bg-primary/10 p-3 text-primary group-hover:scale-110 transition-transform">
                    <Icon />
                  </div>
                  <h3 className="text-lg font-bold text-foreground mb-2">{f.title}</h3>
                  <p className="text-base text-muted-foreground leading-relaxed">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </main>

      <footer className="relative z-10 border-t border-border bg-card/80 backdrop-blur-md py-8 px-4 md:px-8">
        <div className="mx-auto max-w-[1400px] flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">© 2026 AI Counsellor. Study abroad, simplified.</p>
          <div className="flex items-center gap-6">
            <button
              onClick={() => navigate('/how-it-works')}
              className="text-sm text-muted-foreground hover:text-foreground transition"
            >
              How It Works
            </button>
            <a href="#" className="text-sm text-muted-foreground hover:text-foreground transition">Privacy</a>
            <a href="#" className="text-sm text-muted-foreground hover:text-foreground transition">Terms</a>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
