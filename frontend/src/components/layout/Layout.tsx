import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getToken } from '../../utils/auth';
import { useRecalc } from '../../context/RecalcContext';
import { Sidebar } from './Sidebar';
import type { SidebarAccess } from './Sidebar';

interface LayoutProps {
  children: ReactNode;
  /** Optional: pass dashboard-style data so sidebar can show user + access */
  user?: { fullName: string; email: string } | null;
  access?: SidebarAccess;
}

export function Layout({ children, user, access }: LayoutProps) {
  const navigate = useNavigate();
  const [mounted, setMounted] = useState(false);
  const { dashboardRecalculating, discoverLoading } = useRecalc();

  useEffect(() => {
    setMounted(true);
    if (!getToken()) {
      navigate('/login');
    }
  }, [navigate]);

  if (!mounted) return null;
  if (!getToken()) return null;

  const dashboardLoading = dashboardRecalculating;
  const discoverNavLoading = discoverLoading || dashboardRecalculating;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <Sidebar user={user} access={access} dashboardLoading={dashboardLoading} discoverLoading={discoverNavLoading} />
      <main className="pl-60 min-h-screen [transform:translateZ(0)]">
        {children}
      </main>
    </div>
  );
}
