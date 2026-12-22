import type { CardAbility, CardSupport, WebClient } from '@autotrice/sockatrice';
import { CardAttribute } from '@autotrice/sockatrice/generated';

import { getSettings, settingsStore } from '../../src/hooks/useSettings';

/**
 * Stands in for a rules server (one that can say which abilities a card has), which the e2e suite's Servatrice is not.
 * It answers a card support query only when the test says so, and keeps every tap and untap the client sends.
 */
export interface FakeRulesServer {
  /** Every tap (true) and untap (false) sent, in order. */
  taps: { cardId: number; tapped: boolean }[];
  /** Queries not answered yet. */
  waiting: () => number;
  /** Answers every waiting query, and from now on every new one at once, with these abilities. */
  answer: (abilities: CardAbility[]) => void;
  /** Saves "Double-click to play" for this page, as Settings would. */
  setDoubleClickToPlay: (on: boolean) => Promise<void>;
}

declare global {
  interface Window {
    fakeRulesServer: FakeRulesServer;
  }
}

/** Replaces the client's card support query and card attribute command. Nothing else the board sends is answered. */
export function installFakeRulesServer(client: WebClient): FakeRulesServer {
  const taps: FakeRulesServer['taps'] = [];
  const waiting: ((support: CardSupport) => void)[] = [];
  let answered: CardSupport | null = null;
  const server: FakeRulesServer = {
    taps,
    waiting: () => waiting.length,
    answer: (abilities) => {
      answered = { status: 'partial', reasons: [], summary: '', faceNames: [], abilities, altCosts: [] };
      for (const resolve of waiting.splice(0)) {
        resolve(answered);
      }
    },
    setDoubleClickToPlay: async (on) => {
      settingsStore.setValue(Object.assign(await getSettings(), { doubleClickToPlay: on }));
    },
  };
  const { game } = client.request;
  client.request.game = {
    ...game,
    queryCardSupport: () => (answered ? Promise.resolve(answered) : new Promise((resolve) => waiting.push(resolve))),
    setCardAttr: (_gameId, { cardId, attribute, attrValue }) => {
      if (attribute === CardAttribute.AttrTapped) {
        taps.push({ cardId: cardId ?? -1, tapped: attrValue === '1' });
      }
    },
  };
  window.fakeRulesServer = server;
  return server;
}
