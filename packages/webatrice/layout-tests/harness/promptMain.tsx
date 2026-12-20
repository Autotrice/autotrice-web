import '../../src/polyfills';

import { Suspense } from 'react';
import { create } from '@bufbuild/protobuf';
import { ServerInfo_Prompt_Kind, ServerInfo_PromptSchema } from '@autotrice/sockatrice/generated';
import { createRoot } from 'react-dom/client';
import { StyledEngineProvider } from '@mui/material/styles';

import { DatatriceProvider, WebClientProvider } from '@autotrice/data/react';
import { extensions } from '@app/store';
import { AppThemeProvider } from '@app/components';
import { CLIENT_CONFIG, CLIENT_OPTIONS } from '../../src/clientConfig';
import { connected31State } from '../../src/__test-utils__/storeFixtures';
import { GameIdProvider } from '../../src/features/game/components/ui/GameIdContext';
import ServerPromptDialog from '../../src/features/game/dialogs/ServerPromptDialog/ServerPromptDialog';
import { buildLayoutGame } from './fixture';

import '../../src/i18n';
import '../../src/index.css';

// A server prompt with `options` PICK_MODE choices (default 300), mounted on its own so the pinned-footer
// layout can be measured without the rest of the game UI.
const count = Number(new URLSearchParams(window.location.search).get('options') ?? 300);
const game = buildLayoutGame({ players: 2, spectator: false });
game.serverPrompt = {
  prompt: create(ServerInfo_PromptSchema, {
    promptId: 7,
    casterPlayerId: 1,
    responderPlayerId: 1,
    kind: ServerInfo_Prompt_Kind.PICK_MODE,
    min: 1,
    max: 1,
    sourceCardName: 'Layout Check',
    text: 'Choose a creature type',
    options: Array.from({ length: count }, (_, index) => ({ label: `Type ${index}` })),
  }),
  timeReceived: Date.now(),
};
const base = connected31State as Record<string, Record<string, unknown>>;
const state = { ...base, games: { ...base.games, games: { 1: game } } };

createRoot(document.getElementById('root')!).render(
  <DatatriceProvider extensions={extensions} preloadedState={state as never}>
    <WebClientProvider config={CLIENT_CONFIG} options={CLIENT_OPTIONS}>
      <StyledEngineProvider injectFirst>
        <AppThemeProvider>
          <Suspense fallback="loading">
            <GameIdProvider value={1}>
              <ServerPromptDialog />
            </GameIdProvider>
          </Suspense>
        </AppThemeProvider>
      </StyledEngineProvider>
    </WebClientProvider>
  </DatatriceProvider>,
);
