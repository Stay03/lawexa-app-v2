/* The agents' colours, shared by their rows and the line over the message box. */

/** Faces by how deep the agent sits: gold for an agent Lawexa asked, green for its helper, blue a level further. */
export type FaceTone = 'agent' | 'helper' | 'deep';
export const levelTone = (level: number): FaceTone => (level === 0 ? 'agent' : level === 1 ? 'helper' : 'deep');
export const FACE_FILL: Record<FaceTone, string> = {
  agent: 'bg-amber-400 text-amber-950 dark:bg-amber-500',
  helper: 'bg-emerald-400 text-emerald-950 dark:bg-emerald-500',
  deep: 'bg-sky-400 text-sky-950 dark:bg-sky-500',
};
