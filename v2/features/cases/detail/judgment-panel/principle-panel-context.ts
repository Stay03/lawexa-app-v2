'use client';

import { createContext, useContext } from 'react';

import type { PrincipleRef } from './principle-panel';

/**
 * How a principle row opens its judgment panel. The case page provides it,
 * since the page owns the panel's `?side=` and lays itself out round it; a
 * page that draws the case without a panel provides nothing, and its rows
 * stay plain text.
 */
export interface PrincipleOpener {
  open: (ref: PrincipleRef) => void;
  /** Read the judgment ahead, for a reader the case came whole to; absent for everyone else. */
  readAhead?: () => void;
}

const PrincipleOpenerContext = createContext<PrincipleOpener | null>(null);

export const PrincipleOpenerProvider = PrincipleOpenerContext.Provider;

export function usePrincipleOpener(): PrincipleOpener | null {
  return useContext(PrincipleOpenerContext);
}
