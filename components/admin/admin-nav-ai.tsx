'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Brain, ChevronRight, Server, Box, Bot, Wrench, GitBranch, BookOpenCheck, ClipboardCheck } from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from '@/components/ui/sidebar';
import { aiNavItemsFor } from '@/components/auth/admin-access';
import { useAuth } from '@/lib/hooks/useAuth';

const aiNavItems = [
  { title: 'Providers', url: '/admin/ai/providers', icon: Server },
  { title: 'Models', url: '/admin/ai/models', icon: Box },
  { title: 'Agents', url: '/admin/ai/agents', icon: Bot },
  { title: 'Tools', url: '/admin/ai/tools', icon: Wrench },
  { title: 'Skills', url: '/admin/ai/skills', icon: BookOpenCheck },
  { title: 'Workflows', url: '/admin/ai/workflows', icon: GitBranch },
  { title: 'Exams', url: '/admin/ai/exams', icon: ClipboardCheck },
];

export function AdminNavAiSection() {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const { user } = useAuth();
  const items = aiNavItemsFor(user?.role, aiNavItems);

  const isAiSectionActive = pathname.startsWith('/admin/ai');

  return (
    <SidebarGroup>
      <SidebarGroupLabel>AI Management</SidebarGroupLabel>
      <SidebarMenu>
        <Collapsible defaultOpen={isAiSectionActive} className="group/collapsible">
          <SidebarMenuItem>
            <CollapsibleTrigger asChild>
              <SidebarMenuButton tooltip="AI Management" isActive={isAiSectionActive}>
                <Brain />
                <span>AI</span>
                <ChevronRight className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90" />
              </SidebarMenuButton>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <SidebarMenuSub>
                {items.map((item) => {
                  const isActive = pathname.startsWith(item.url);
                  return (
                    <SidebarMenuSubItem key={item.title}>
                      <SidebarMenuSubButton asChild isActive={isActive}>
                        <Link
                          href={item.url}
                          onClick={() => setOpenMobile(false)}
                        >
                          <item.icon />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  );
                })}
              </SidebarMenuSub>
            </CollapsibleContent>
          </SidebarMenuItem>
        </Collapsible>
      </SidebarMenu>
    </SidebarGroup>
  );
}
