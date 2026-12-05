/**
 * Who may open which part of the admin area. Admin and superadmin open all of it.
 * A researcher opens only the AI Exams pages, where they view runs and review
 * flagged turns (Backend's AiExamPolicy still decides every call). Kept free of
 * React so it is tested directly (admin-access.test.ts).
 */

/** Admin paths a researcher may open: each one and everything under it. */
export const RESEARCHER_ADMIN_PATHS = ['/admin/ai/exams'] as const;

/** Where a researcher lands when they open the admin area itself. */
export const RESEARCHER_ADMIN_HOME = '/admin/ai/exams';

const FULL_ADMIN_ROLES = new Set(['admin', 'superadmin']);

export function isFullAdmin(role: string | null | undefined): boolean {
  return role !== null && role !== undefined && FULL_ADMIN_ROLES.has(role);
}

/** True when this role may see the page at this admin path. */
export function canOpenAdminPath(role: string | null | undefined, pathname: string): boolean {
  if (isFullAdmin(role)) return true;
  if (role !== 'researcher') return false;
  return RESEARCHER_ADMIN_PATHS.some((allowed) => pathname === allowed || pathname.startsWith(`${allowed}/`));
}

/** The admin sidebar sections a role sees, in order. */
export const ADMIN_SIDEBAR_SECTIONS = [
  'conversations',
  'users',
  'content',
  'quiz',
  'files',
  'billing',
  'ai',
  'operations',
  'system',
] as const;

export type AdminSidebarSection = (typeof ADMIN_SIDEBAR_SECTIONS)[number];

export function adminSidebarSections(role: string | null | undefined): readonly AdminSidebarSection[] {
  if (isFullAdmin(role)) return ADMIN_SIDEBAR_SECTIONS;
  return role === 'researcher' ? ['ai'] : [];
}

/** The entries of the AI section a role sees: a researcher sees only the pages they may open. */
export function aiNavItemsFor<T extends { url: string }>(role: string | null | undefined, items: readonly T[]): T[] {
  if (isFullAdmin(role)) return [...items];
  return items.filter((item) => canOpenAdminPath(role, item.url));
}
