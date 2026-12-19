import { Suspense, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { useAnimationPreference } from '@app/hooks';
import { pageEnter } from './services/motion/screenMotion';
import RouteTimings from './RouteTimings';
import RouteLoading from './RouteLoading';
import RoutePrefetch from './RoutePrefetch';
import { lazyRoutes } from './lazyRoutes';
import { homePreview } from './services/storage/homeSnapshot';
import ReconnectingHome from './features/server/ReconnectingHome';

import { RouteEnum } from '@app/types';
import { Login } from '@app/features/login';
import { Server } from '@app/features/server';
import { Initialize, Unsupported } from '@app/features/shell';
import StaffToolGuard from './feature-wrappers/staff/StaffToolGuard';
import RouteFocus from './feature-wrappers/layout/RouteFocus';

const {
  Account: { Component: Account },
  Accounts: { Component: Accounts },
  AccountDetail: { Component: AccountDetail },
  Administration: { Component: Administration },
  CardArtRules: { Component: CardArtRules },
  Decks: { Component: Decks },
  DeckEditor: { Component: DeckEditor },
  PublicDecks: { Component: PublicDecks },
  SharedDeck: { Component: SharedDeck },
  Developer: { Component: Developer },
  Game: { Component: Game },
  GameReplay: { Component: GameReplay },
  Logs: { Component: Logs },
  Moderation: { Component: Moderation },
  Player: { Component: Player },
  People: { Component: People },
  Replays: { Component: Replays },
  MyReports: { Component: MyReports },
  ProxyArt: { Component: ProxyArt },
  DeckSubmissions: { Component: DeckSubmissions },
  ReportSubmissions: { Component: ReportSubmissions },
  ReportQueue: { Component: ReportQueue },
  Room: { Component: Room },
  Settings: { Component: Settings },
  Shortcuts: { Component: Shortcuts },
} = lazyRoutes;

/** The part of the path that names the screen: /game/3 and /game/4 are both the game screen. */
export function screenOf(pathname: string): string {
  return pathname.split('/')[1] ?? '';
}

/** Fades each new screen in as the user moves between them; a change within one screen plays nothing. */
function useScreenEntrance() {
  const ref = useRef<HTMLDivElement>(null);
  const screen = screenOf(useLocation().pathname);
  const animate = useAnimationPreference('screenAnimation');
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (animate) {
      pageEnter(ref.current);
    }
    // Only when the screen changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen]);
  return ref;
}

const AppShellRoutes = () => {
  const snapshot = useSyncExternalStore(homePreview.subscribe, homePreview.get);
  const screenRef = useScreenEntrance();
  return (
    <>
      {snapshot && <ReconnectingHome snapshot={snapshot} />}
      <div ref={screenRef} hidden={Boolean(snapshot)} className="AppShell-routes scrollable no-gutter">
        <Suspense fallback={<RouteLoading />}>
          <Routes>
            <Route path='*' element={<Initialize />} />

            <Route path={RouteEnum.ACCOUNT} element={<Account />} />
            <Route path={RouteEnum.ACCOUNTS} element={<StaffToolGuard tool="accounts"><Accounts /></StaffToolGuard>} />
            <Route path={RouteEnum.ACCOUNT_DETAIL} element={<StaffToolGuard tool="accounts"><AccountDetail /></StaffToolGuard>} />
            <Route path={RouteEnum.ADMINISTRATION} element={<StaffToolGuard tool="administration"><Administration /></StaffToolGuard>} />
            <Route path={RouteEnum.CARD_ART_RULES} element={<StaffToolGuard tool="cardArtRules"><CardArtRules /></StaffToolGuard>} />
            <Route path={RouteEnum.DECKS} element={<Decks />} />
            <Route path={RouteEnum.DECK} element={<DeckEditor />} />
            <Route path={RouteEnum.DECK_DRAFT} element={<DeckEditor />} />
            <Route path={RouteEnum.SHARED_DECK} element={<SharedDeck />} />
            <Route path={RouteEnum.PUBLIC_DECKS} element={<PublicDecks />} />
            <Route path={RouteEnum.DEVELOPER} element={<StaffToolGuard tool="developer"><Developer /></StaffToolGuard>} />
            <Route path={RouteEnum.GAME} element={<Game />} />
            <Route path={RouteEnum.LOGS} element={<StaffToolGuard tool="logs"><Logs /></StaffToolGuard>} />
            <Route path={RouteEnum.MODERATION} element={<StaffToolGuard tool="moderation"><Moderation /></StaffToolGuard>} />
            <Route path={RouteEnum.PLAYER} element={<Player />} />
            <Route path={RouteEnum.PEOPLE} element={<People />} />
            <Route path={RouteEnum.REPLAYS} element={<Replays />} />
            <Route path={RouteEnum.REPLAY} element={<GameReplay />} />
            <Route path={RouteEnum.ROOM} element={<Room />} />
            <Route path={RouteEnum.SERVER} element={<><Server /><RoutePrefetch /></>} />
            <Route path={RouteEnum.SETTINGS} element={<Settings />} />
            <Route path={RouteEnum.SHORTCUTS} element={<Shortcuts />} />
            <Route path={RouteEnum.MY_REPORTS} element={<MyReports />} />
            <Route path={RouteEnum.PROXY_ART} element={<ProxyArt />} />
            <Route path={RouteEnum.DECK_SUBMISSIONS} element={<DeckSubmissions />} />
            <Route path={RouteEnum.REPORT_SUBMISSIONS} element={<ReportSubmissions />} />
            <Route path={RouteEnum.REPORT_QUEUE} element={<StaffToolGuard tool="reports"><ReportQueue /></StaffToolGuard>} />
            <Route path={RouteEnum.LOGIN} element={<Login />} />
            <Route path={RouteEnum.UNSUPPORTED} element={<Unsupported />} />
          </Routes>
          <RouteFocus />
          <RouteTimings />
        </Suspense>
      </div>
    </>
  );
};

export default AppShellRoutes;
