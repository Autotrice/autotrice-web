import { createContext, useContext, useState, ReactNode } from 'react';

// Whether the local user may act on a given seat's cards (own seat, or judge).
// Built from the board layout's per-cell canAct.
export type CanActFor = (playerId: number) => boolean;

// The shared-stack card under the pointer, as a makeCardKey() of its stack slot. Its own pair of contexts so a
// hover change re-renders only the arrow overlay and the stack, not every card painter.
const HoveredStackCardContext = createContext<string | null>(null);
const SetHoveredStackCardContext = createContext<(key: string | null) => void>(() => undefined);
const CardActabilityContext = createContext<CanActFor | null>(null);

export interface CardVisualStateProviderProps {
  canActFor: CanActFor;
  children: ReactNode;
}

/** Shares which seats the local user may act on, and which stack card is hovered, with every card on the board. */
export function CardVisualStateProvider({ canActFor, children }: CardVisualStateProviderProps) {
  const [hoveredStackCardKey, setHoveredStackCardKey] = useState<string | null>(null);
  return (
    <CardActabilityContext.Provider value={canActFor}>
      <SetHoveredStackCardContext.Provider value={setHoveredStackCardKey}>
        <HoveredStackCardContext.Provider value={hoveredStackCardKey}>
          {children}
        </HoveredStackCardContext.Provider>
      </SetHoveredStackCardContext.Provider>
    </CardActabilityContext.Provider>
  );
}

/** The stack card being hovered (makeCardKey of its stack slot), or null. Outgoing arrows of that card are emphasised. */
export function useHoveredStackCardKey(): string | null {
  return useContext(HoveredStackCardContext);
}

export function useSetHoveredStackCardKey(): (key: string | null) => void {
  return useContext(SetHoveredStackCardContext);
}

export function useCanActFor(): CanActFor {
  const ctx = useContext(CardActabilityContext);
  if (!ctx) {
    throw new Error('useCanActFor must be used inside <CardVisualStateProvider>');
  }
  return ctx;
}
