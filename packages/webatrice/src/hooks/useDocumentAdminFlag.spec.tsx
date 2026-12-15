import { act } from '@testing-library/react';
import { server } from '@cockatrice/datatrice';
import { ServerInfo_User_UserLevelFlag as Level } from '@cockatrice/sockatrice/generated';

import { connectedState, makeUser, renderWithProviders } from '../__test-utils__';
import { ADMIN_FLAG_ATTRIBUTE, useDocumentAdminFlag } from './useDocumentAdminFlag';

const Probe = () => {
  useDocumentAdminFlag();
  return null;
};
const flag = () => document.documentElement.getAttribute(ADMIN_FLAG_ATTRIBUTE);
const withLevel = (userLevel: number) => ({
  preloadedState: { ...connectedState, server: { ...connectedState.server, user: makeUser({ userLevel }) } },
});

describe('useDocumentAdminFlag (DanFLewis/webatrice#357)', () => {
  afterEach(() => document.documentElement.removeAttribute(ADMIN_FLAG_ATTRIBUTE));

  it('marks <html> for a server admin', () => {
    renderWithProviders(<Probe />, withLevel(Level.IsRegistered | Level.IsAdmin));
    expect(flag()).toBe('1');
  });

  it('leaves it unmarked for a registered user or a moderator', () => {
    renderWithProviders(<Probe />, withLevel(Level.IsRegistered | Level.IsModerator));
    expect(flag()).toBeNull();
  });

  it('clears the mark when the user stops being an admin and when the app unmounts', () => {
    const { store, unmount } = renderWithProviders(<Probe />, withLevel(Level.IsAdmin));
    act(() => {
      store.dispatch(server.Actions.updateUser({ user: { userLevel: Level.IsRegistered } }));
    });
    expect(flag()).toBeNull();
    act(() => {
      store.dispatch(server.Actions.updateUser({ user: { userLevel: Level.IsAdmin } }));
    });
    expect(flag()).toBe('1');
    unmount();
    expect(flag()).toBeNull();
  });
});
