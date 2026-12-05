'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/hooks/useAuth';
import { Skeleton } from '@/components/ui/skeleton';
import { canOpenAdminPath, RESEARCHER_ADMIN_HOME } from './admin-access';

interface AdminGuardProps {
  children: React.ReactNode;
}

export function AdminGuard({ children }: AdminGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, isAuthenticated, isGuest, isLoading } = useAuth();

  // Admin and superadmin open everything; a researcher opens only the AI Exams pages.
  const allowed = canOpenAdminPath(user?.role, pathname);
  // A researcher who opens the admin area itself lands on the page they can use.
  const researcherAtAdminRoot = user?.role === 'researcher' && pathname === '/admin';

  useEffect(() => {
    if (isLoading) return;
    if (researcherAtAdminRoot && isAuthenticated && !isGuest) {
      router.replace(RESEARCHER_ADMIN_HOME);
    } else if (!isAuthenticated || isGuest || !allowed) {
      router.replace('/');
    }
  }, [isLoading, isAuthenticated, isGuest, allowed, researcherAtAdminRoot, router]);

  if (isLoading) {
    return (
      <div className="space-y-4 p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-72" />
        <div className="flex gap-6 mt-6">
          <Skeleton className="h-64 w-60" />
          <Skeleton className="h-64 flex-1" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated || isGuest || !allowed) {
    return null;
  }

  return <>{children}</>;
}
