import type { ReportPrinciple } from '@/types/case';

/**
 * The badge a principle carries on the case page, by who is reading.
 *
 * Stay, 6 December 2026 (thread e6ad5357, "principle auto-show"): a principle
 * whose words match the judgment at 80% or more now shows to every reader
 * before anyone reviews it, and the server marks it `verified_by_match`. A
 * reader sees no badge on it, as on an approved one. Staff still need to know
 * nobody has reviewed it, so they see "Matches judgment" on it, and keep
 * "Unreviewed" on a principle that is neither approved nor matched.
 */
export type PrincipleBadge = 'matches_judgment' | 'unreviewed';

export const PRINCIPLE_BADGE_LABELS: Record<PrincipleBadge, string> = {
  matches_judgment: 'Matches judgment',
  unreviewed: 'Unreviewed',
};

/** Researchers and up: the roles the server sends unreviewed principles to. */
const STAFF_ROLES = new Set(['researcher', 'admin', 'superadmin']);

export function isStaffRole(role: string | null | undefined): boolean {
  return !!role && STAFF_ROLES.has(role);
}

export function principleBadge(
  principle: Pick<ReportPrinciple, 'reviewed' | 'verified_by_match'>,
  role: string | null | undefined,
): PrincipleBadge | null {
  if (principle.reviewed) return null;
  if (principle.verified_by_match === true) return isStaffRole(role) ? 'matches_judgment' : null;
  return 'unreviewed';
}
