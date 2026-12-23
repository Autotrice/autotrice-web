import { createElement } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { SettingDTO, resetAppIconStoreForTests, setServerDefaultIcon } from '@app/services';
import { AppLogo } from '@app/components';
import { getSettings, settingsStore } from '@app/hooks';
import { Images } from '@app/images';
import { resetDexie } from './resetDexie';

const SAVED_ICON = 'data:image/png;base64,AQI=';
const SERVER_ICON = 'https://server.example/icon.png';

beforeEach(async () => {
  vi.useRealTimers();
  await resetDexie();
  settingsStore.reset();
  resetAppIconStoreForTests();
});
afterEach(() => resetAppIconStoreForTests());

it('clears a custom icon saved before #757 and shows the default or the server icon', async () => {
  await Object.assign(new SettingDTO('*app'), { version: 9, customIcon: SAVED_ICON }).save();
  expect(await SettingDTO.get('*app')).toHaveProperty('customIcon', SAVED_ICON);

  await getSettings();
  expect(await SettingDTO.get('*app')).not.toHaveProperty('customIcon');

  render(createElement(AppLogo));
  expect(screen.getByTestId('app-logo')).toHaveAttribute('src', Images.Logo);
  act(() => setServerDefaultIcon(SERVER_ICON));
  expect(screen.getByTestId('app-logo')).toHaveAttribute('src', SERVER_ICON);
});
