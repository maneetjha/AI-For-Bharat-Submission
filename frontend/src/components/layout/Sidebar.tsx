import { NavLink, useNavigate } from 'react-router-dom';
import { getToken, removeToken } from '../../utils/auth';
import { Avatar } from '../ui/Avatar';

export type SidebarAccess = {
  onboardingCompleted?: boolean;
  lockedCount?: number;
};

type NavIconKey = 'profile' | 'dashboard' | 'counsellor' | 'discover' | 'shortlist' | 'strategy' | 'applications' | 'documents';

const navItems: Array<{ to: string; label: string; icon: NavIconKey; requireOnboarding?: boolean; requireLocked?: boolean; unresponsive?: boolean; loadingKey?: 'dashboard' | 'discover' }> = [
  { to: '/profile', label: 'Profile', icon: 'profile', requireOnboarding: false },
  { to: '/dashboard', label: 'Dashboard', icon: 'dashboard', requireOnboarding: false, loadingKey: 'dashboard' },
  { to: '/counsellor', label: 'AI Counsellor', icon: 'counsellor', requireOnboarding: true },
  { to: '/discover', label: 'Discover University', icon: 'discover', requireOnboarding: true, loadingKey: 'discover' },
  { to: '/shortlist', label: 'University Shortlist', icon: 'shortlist', requireOnboarding: true },
  { to: '/strategy', label: 'Strategy Workspace', icon: 'strategy', requireOnboarding: true },
  { to: '/applications', label: 'Application Hub', icon: 'applications', requireOnboarding: true },
  { to: '/documents', label: 'Documents Vault', icon: 'documents', requireOnboarding: true },
];

function NavIcon({ name }: { name: NavIconKey }) {
  switch (name) {
    case 'profile':
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20 21a8 8 0 10-16 0M12 11a4 4 0 100-8 4 4 0 000 8z" />
        </svg>
      );
    case 'dashboard':
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l9-9 9 9M5 10.5V20a1 1 0 001 1h12a1 1 0 001-1v-9.5" />
        </svg>
      );
    case 'counsellor':
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6M9 16h3M7 4h10a3 3 0 013 3v8a3 3 0 01-3 3h-4l-4 3v-3H7a3 3 0 01-3-3V7a3 3 0 013-3z" />
        </svg>
      );
    case 'discover':
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.3-4.3M11 18a7 7 0 100-14 7 7 0 000 14z" />
        </svg>
      );
    case 'shortlist':
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 6l9-3 9 3-9 3-9-3zm0 6l9 3 9-3M3 18l9 3 9-3" />
        </svg>
      );
    case 'strategy':
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5h11M9 12h11M9 19h11M4 6h.01M4 13h.01M4 20h.01" />
        </svg>
      );
    case 'applications':
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7h16a1 1 0 011 1v10a2 2 0 01-2 2H5a2 2 0 01-2-2V8a1 1 0 011-1zm4 0V5a2 2 0 012-2h4a2 2 0 012 2v2" />
        </svg>
      );
    case 'documents':
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 3h7l5 5v13a1 1 0 01-1 1H7a2 2 0 01-2-2V5a2 2 0 012-2zm7 1v5h5" />
        </svg>
      );
    default:
      return null;
  }
}

interface SidebarProps {
  user?: { fullName: string; email: string } | null;
  access?: SidebarAccess;
  dashboardLoading?: boolean;
  discoverLoading?: boolean;
}

export function Sidebar({ user, access, dashboardLoading = false, discoverLoading = false }: SidebarProps) {
  const isLoading = (item: (typeof navItems)[number]) => {
    if (item.loadingKey === 'dashboard') return dashboardLoading;
    if (item.loadingKey === 'discover') return discoverLoading;
    return false;
  };
  const navigate = useNavigate();
  const token = getToken();
  const onboardingOk = access?.onboardingCompleted ?? true;

  const isDisabled = (item: (typeof navItems)[number]) => {
    if (item.requireOnboarding === true && !onboardingOk) return true;
    return false;
  };

  const handleLogout = () => {
    removeToken();
    navigate('/login');
  };

  return (
    <aside className="fixed left-0 top-0 z-40 h-screen w-60 border-r border-border bg-white dark:bg-card shadow-sm">
      <div className="flex h-full flex-col">
        {/* Brand */}
        <div className="flex items-center gap-3 border-b border-border p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent-purple shadow-lg shadow-primary/20">
            <svg className="h-6 w-6 text-primary-foreground" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
          </div>
          <span className="text-lg font-bold bg-gradient-to-r from-primary to-accent-purple bg-clip-text text-transparent">AI Counsellor</span>
        </div>

        {/* Nav */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {navItems.map((item, idx) => {
            const disabled = isDisabled(item);
            const to = item.to;
            const unresponsive = item.unresponsive === true;

            if (unresponsive) {
              return (
                <div
                  key={`${item.to}-${item.label}-${idx}`}
                  className="flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium text-muted-foreground cursor-not-allowed opacity-70"
                >
                  <span className="inline-flex h-5 w-5 items-center justify-center"><NavIcon name={item.icon} /></span>
                  <span>{item.label}</span>
                </div>
              );
            }

            const loading = isLoading(item);
            return (
              <NavLink
                key={`${item.to}-${item.label}-${idx}`}
                to={disabled ? '#' : to}
                onClick={(e) => disabled && e.preventDefault()}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-all duration-200 ${
                    disabled
                      ? 'cursor-not-allowed text-muted-foreground'
                      : isActive
                        ? 'bg-primary text-primary-foreground shadow-lg shadow-primary/20'
                        : 'text-foreground hover:bg-muted'
                  }`
                }
              >
                <span className="inline-flex h-5 w-5 items-center justify-center"><NavIcon name={item.icon} /></span>
                <span>{item.label}</span>
                {loading && (
                  <span className="ml-auto h-4 w-4 shrink-0" aria-hidden>
                    <svg className="h-4 w-4 animate-spin text-muted-foreground" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* User section – card clickable → profile; logout below */}
        {token && (
          <div className="border-t border-border p-3">
            {user && (
              <button
                type="button"
                onClick={() => navigate('/profile')}
                className="w-full flex items-center gap-3 rounded-xl border border-primary/20 bg-gradient-to-r from-primary/10 to-accent-purple/10 px-3 py-2.5 text-left transition-all duration-200 hover:shadow-md hover:shadow-primary/10 cursor-pointer"
              >
                <Avatar name={user.fullName} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-foreground">{user.fullName}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                </div>
              </button>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="mt-3 w-full rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-all duration-200 hover:bg-primary/90 hover:shadow-md hover:shadow-primary/20"
            >
              Logout
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
