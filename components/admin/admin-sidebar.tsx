'use client';

import * as React from 'react';
import {
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { AdminNavConversationsSection } from '@/components/admin/admin-nav-conversations';
import { AdminNavUsersSection } from '@/components/admin/admin-nav-users';
import { AdminNavContentSection } from '@/components/admin/admin-nav-content';
import { AdminNavQuizSection } from '@/components/admin/admin-nav-quiz';
import { AdminNavBillingSection } from '@/components/admin/admin-nav-billing';
import { AdminNavAiSection } from '@/components/admin/admin-nav-ai';
import { AdminNavFilesSection } from '@/components/admin/admin-nav-files';
import { AdminNavOperationsSection } from '@/components/admin/admin-nav-operations';
import { NavUser } from '@/components/layout/nav-user';
import { adminSidebarSections, type AdminSidebarSection } from '@/components/auth/admin-access';
import { useAuth } from '@/lib/hooks/useAuth';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';

const SECTION_COMPONENTS: Record<AdminSidebarSection, React.ComponentType> = {
  conversations: AdminNavConversationsSection,
  users: AdminNavUsersSection,
  content: AdminNavContentSection,
  quiz: AdminNavQuizSection,
  files: AdminNavFilesSection,
  billing: AdminNavBillingSection,
  ai: AdminNavAiSection,
  operations: AdminNavOperationsSection,
  system: AdminNavSystemSection,
};

export function AdminSidebar({
  ...props
}: React.ComponentProps<typeof Sidebar>) {
  const { user } = useAuth();
  // A researcher sees only the AI section, and in it only Exams (admin-access.ts).
  const sections = adminSidebarSections(user?.role);
  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              asChild
              className="group-data-[collapsible=icon]:hidden"
            >
              <Link href="/admin" className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="flex flex-col">
                  <span className="font-semibold">Lawexa Admin</span>
                  <span className="text-xs text-muted-foreground">
                    Management Console
                  </span>
                </div>
              </Link>
            </SidebarMenuButton>
            <SidebarMenuButton
              size="lg"
              asChild
              className="hidden group-data-[collapsible=icon]:flex"
            >
              <Link href="/admin">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <ShieldCheck className="h-4 w-4" />
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="flex flex-col gap-0">
        {sections.map((section) => {
          const Section = SECTION_COMPONENTS[section];
          return <Section key={section} />;
        })}
      </SidebarContent>
      <SidebarFooter>
        <NavUser />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function AdminNavSystemSection() {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const isActive = pathname === '/admin/settings' || pathname.startsWith('/admin/settings/');

  return (
    <SidebarGroup>
      <SidebarGroupLabel>System</SidebarGroupLabel>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton asChild tooltip="Settings" isActive={isActive}>
            <Link href="/admin/settings" onClick={() => setOpenMobile(false)}>
              <SlidersHorizontal />
              <span>Settings</span>
            </Link>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  );
}
