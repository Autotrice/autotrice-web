import { fireEvent, screen, within } from '@testing-library/react';

import { renderWithProviders } from '../../__test-utils__';

import TabList, { useTabFocus } from './TabList';
import type { Tab } from './topBarTabs';

const account: Tab = { key: 'account', type: 'account', titleKey: 'UserMenu.account', route: '/account', closeable: false };
const deck: Tab = {
  key: 'deck:3', type: 'deck', titleKey: 'TopBar.tab.deck', titleParams: { id: '3' }, route: '/deck/3', closeable: true,
};
const game: Tab = { key: 'game:7', type: 'game', title: 'Friday', route: '/game/7', closeable: true, spectating: true };

interface HarnessProps {
  lists: { label: string; tabs: Tab[]; hidden?: boolean }[];
  activeKey?: string;
  onClose: (tab: Tab) => void;
  onLastClosed?: () => void;
  unreadOf?: (tab: Tab) => number;
}

function Harness({ lists, activeKey = 'account', onClose, onLastClosed, unreadOf }: HarnessProps) {
  const focus = useTabFocus(lists.flatMap((list) => list.tabs), onClose, onLastClosed);
  return (
    <>
      {lists.map((list) => (
        <TabList key={list.label} {...list} activeKey={activeKey} focus={focus} unreadOf={unreadOf} />
      ))}
    </>
  );
}

const LISTS = [
  { label: 'Play', tabs: [game] },
  { label: 'Decks', tabs: [deck] },
  { label: 'Pages', tabs: [account] },
];

function renderTabs(activeKey = 'account', unreadOf?: (tab: Tab) => number) {
  const onClose = vi.fn();
  renderWithProviders(<Harness lists={LISTS} activeKey={activeKey} onClose={onClose} unreadOf={unreadOf} />);
  return onClose;
}

describe('TabList', () => {
  it('lists each tab as a link in a labelled list, marking the current one', () => {
    renderTabs('deck:3');

    const decks = screen.getByRole('list', { name: 'Decks' });
    expect(within(decks).getByRole('link', { name: 'TopBar.tab.deck' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'UserMenu.account' })).toHaveAttribute('href', '/account');
    expect(screen.getByRole('link', { name: 'UserMenu.account' })).not.toHaveAttribute('aria-current');
  });

  it('shows each tab as a tile with its full title as a tooltip', () => {
    renderTabs();

    const deckLink = screen.getByRole('link', { name: 'TopBar.tab.deck' });
    expect(deckLink).toHaveAttribute('title', 'TopBar.tab.deck');
    expect(deckLink).toHaveTextContent('TopBar.tab.deck');
  });

  it('says when a game is only being watched', () => {
    renderTabs();

    expect(screen.getByRole('link', { name: /Friday/ })).toHaveAccessibleName('Friday TopBar.tabs.spectating');
  });

  it('shows the unread count in the tab name', () => {
    renderTabs('account', (tab) => (tab.key === 'game:7' ? 4 : 0));

    expect(screen.getByRole('link', { name: /Friday/ })).toHaveAccessibleName('Friday TopBar.tabs.spectating UnreadBadge.label');
    expect(screen.getByRole('link', { name: /Friday/ })).toHaveTextContent('4');
    expect(screen.getByRole('link', { name: 'TopBar.tab.deck' })).not.toHaveTextContent(/\d/);
  });

  it('closes a closeable tab from its Close button', () => {
    const onClose = renderTabs();

    const deckTab = screen.getByRole('link', { name: 'TopBar.tab.deck' }).closest('li')!;
    fireEvent.click(within(deckTab).getByRole('button', { name: 'TopBar.tabs.close' }));

    expect(onClose).toHaveBeenCalledWith(deck);
  });

  it('hands focus back when the last tab goes', () => {
    const onClose = vi.fn();
    const onLastClosed = vi.fn();
    renderWithProviders(<Harness lists={[{ label: 'Decks', tabs: [deck] }]} onClose={onClose} onLastClosed={onLastClosed} />);

    fireEvent.click(screen.getByRole('button', { name: 'TopBar.tabs.close' }));

    expect(onLastClosed).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith(deck);
  });

  it('focuses the nearest shown tab instead, across lists, skipping a closed drawer', () => {
    const onLastClosed = vi.fn();
    renderWithProviders(
      <Harness
        lists={[{ label: 'Play', tabs: [game] }, { label: 'Decks', tabs: [deck] }, { label: 'Pages', tabs: [account], hidden: true }]}
        onClose={vi.fn()}
        onLastClosed={onLastClosed}
      />,
    );

    const deckTab = screen.getByRole('link', { name: 'TopBar.tab.deck' }).closest('li')!;
    fireEvent.click(within(deckTab).getByRole('button', { name: 'TopBar.tabs.close' }));

    expect(onLastClosed).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Friday/ })).toHaveFocus();
  });

  it('gives a pinned tab no Close button', () => {
    renderTabs();

    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(within(screen.getByRole('link', { name: 'UserMenu.account' }).closest('li')!).queryByRole('button')).toBeNull();
  });

  it('closes on middle-click, but never a pinned tab', () => {
    const onClose = renderTabs();

    fireEvent(screen.getByRole('link', { name: 'UserMenu.account' }), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent(screen.getByRole('link', { name: 'TopBar.tab.deck' }), new MouseEvent('auxclick', { bubbles: true, button: 1 }));
    expect(onClose).toHaveBeenCalledWith(deck);
  });
});
