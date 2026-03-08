import { useNavigate } from 'react-router-dom';
import { Button } from '../components/ui/Button';
import { GradientBackground } from '../components/ui/GradientBackground';

/** Inline SVG icons – same family as landing (primary color) */
const IconUserCircle = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
  </svg>
);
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
const IconShield = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
  </svg>
);
const IconSend = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
  </svg>
);

const steps = [
  {
    num: 1,
    title: 'Build Your Profile',
    desc: 'Share your academic background, test scores, budget, and dream destinations.',
    Icon: IconUserCircle,
  },
  {
    num: 2,
    title: 'AI Understands You',
    desc: 'Our AI analyzes your unique situation, goals, and constraints deeply.',
    Icon: IconBrain,
  },
  {
    num: 3,
    title: 'Get Matched Universities',
    desc: 'Receive a curated shortlist of universities tailored to your profile.',
    Icon: IconGraduationCap,
  },
  {
    num: 4,
    title: 'Review Risks & Decide',
    desc: 'See acceptance chances, costs, and risks—then lock your final choices.',
    Icon: IconShield,
  },
  {
    num: 5,
    title: 'Apply with Guidance',
    desc: 'Get step-by-step tasks for each deadline and track your applications.',
    Icon: IconSend,
  },
];

/** Step illustration – same card style as landing feature cards (border-border, bg-card/80, primary/accent-purple only) */
function StepIllustration({ Icon }: { Icon: () => React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-card/80 backdrop-blur-md shadow-sm flex items-center justify-center min-h-[200px] md:min-h-[240px] p-6 hover:bg-card hover:border-primary/20 transition-all duration-200 group">
      <div className="rounded-xl bg-gradient-to-br from-primary/15 to-accent-purple/15 w-full h-full min-h-[160px] md:min-h-[200px] flex items-center justify-center">
        <div className="rounded-xl bg-primary/10 p-6 text-primary group-hover:scale-105 transition-transform">
          <Icon />
        </div>
      </div>
    </div>
  );
}

const HowItWorksPage = () => {
  const navigate = useNavigate();

  return (
    <div className="min-h-screen bg-background text-foreground overflow-hidden relative">
      <GradientBackground />

      {/* Nav – same as landing */}
      <nav className="relative z-50 border-b border-border bg-card/95 backdrop-blur-md">
        <div className="mx-auto max-w-[1400px] px-4 md:px-8 py-4 flex items-center justify-between">
          <button onClick={() => navigate('/')} className="flex items-center gap-3" aria-label="Home">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent-purple flex items-center justify-center shadow-md shadow-primary/20">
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
            <Button variant="ghostLight" onClick={() => navigate('/login')}>Sign In</Button>
            <Button variant="primary" onClick={() => navigate('/signup')}>Get Started</Button>
          </div>
        </div>
      </nav>

      <main className="relative z-10 py-16 md:py-24 px-4 md:px-8 bg-background">
        <div className="mx-auto max-w-6xl">
          {/* Section header – same badge + gradient-text as landing */}
          <div className="text-center mb-16 md:mb-20">
            <div className="inline-flex items-center rounded-full bg-primary/10 border border-border px-5 py-2 text-sm font-medium text-primary mb-6">
              How It Works
            </div>
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-bold tracking-tight text-foreground">
              From confusion to clarity in <span className="gradient-text">5 steps</span>
            </h1>
          </div>

          {/* Zigzag steps + curved flowing line (landing color family only) */}
          <div className="relative min-h-[600px] md:min-h-[1400px]">
            {/* Curved flow line – primary → accent-purple, dashed, behind content */}
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none hidden md:block -z-10"
              viewBox="0 0 100 500"
              preserveAspectRatio="none"
              aria-hidden
            >
              <defs>
                <linearGradient id="howItWorksFlowGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="hsl(var(--primary))" />
                  <stop offset="100%" stopColor="hsl(var(--accent-purple))" />
                </linearGradient>
              </defs>
              <path
                d="M 50 0
                   C 82 50, 82 50, 50 100
                   C 18 150, 18 150, 50 200
                   C 82 250, 82 250, 50 300
                   C 18 350, 18 350, 50 400
                   C 82 450, 82 450, 50 500"
                stroke="url(#howItWorksFlowGradient)"
                strokeWidth="0.6"
                strokeDasharray="8 4"
                fill="none"
                style={{ opacity: 0.55 }}
              />
            </svg>

            {/* Mobile: vertical gradient line on left (same tokens as landing) */}
            <div
              className="absolute left-5 top-0 bottom-0 w-0.5 bg-gradient-to-b from-primary to-accent-purple opacity-40 md:hidden -z-10"
              aria-hidden
            />

            {/* Step items – alternating zigzag */}
            {steps.map((step, i) => {
              const Icon = step.Icon;
              const isEven = i % 2 === 0;
              return (
                <div
                  key={step.num}
                  className={`relative flex flex-col md:flex-row items-center gap-8 md:gap-12 mb-20 md:mb-24 last:mb-0 ${
                    isEven ? 'md:flex-row' : 'md:flex-row-reverse'
                  }`}
                >
                  {/* Illustration side – same card family as landing features */}
                  <div className="w-full md:flex-1 md:max-w-md">
                    <StepIllustration Icon={Icon} />
                  </div>

                  {/* Content side – same typography/colors as landing */}
                  <div className="w-full md:flex-1 text-center md:text-left">
                    <div className="flex items-center justify-center md:justify-start gap-4 mb-4">
                      <div className="h-10 w-10 rounded-full bg-gradient-to-br from-primary to-accent-purple flex items-center justify-center text-primary-foreground font-bold text-sm shadow-md shadow-primary/20">
                        {step.num}
                      </div>
                      <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary">
                        <Icon />
                      </div>
                    </div>
                    <h2 className="text-2xl font-bold text-foreground mb-3">{step.title}</h2>
                    <p className="text-muted-foreground leading-relaxed text-base">{step.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* CTA – same as landing */}
          <div className="mt-16 md:mt-24 text-center">
            <Button
              variant="primary"
              className="rounded-full px-8 py-3.5 text-base font-medium min-w-[200px]"
              onClick={() => navigate('/signup')}
            >
              Start My Journey
            </Button>
          </div>
        </div>
      </main>

      {/* Footer – same as landing */}
      <footer className="relative z-10 border-t border-border bg-card/80 backdrop-blur-md py-8 px-4 md:px-8 mt-16">
        <div className="mx-auto max-w-[1400px] flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-sm text-muted-foreground">© 2026 AI Counsellor. Study abroad, simplified.</p>
          <div className="flex items-center gap-6">
            <button onClick={() => navigate('/')} className="text-sm text-muted-foreground hover:text-foreground transition">Home</button>
            <a href="#" className="text-sm text-muted-foreground hover:text-foreground transition">Privacy</a>
            <a href="#" className="text-sm text-muted-foreground hover:text-foreground transition">Terms</a>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default HowItWorksPage;
