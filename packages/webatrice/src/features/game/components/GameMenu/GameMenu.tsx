import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Menu as MenuIcon } from 'lucide-react';
import { Menu, MenuGroup, MenuItem, MenuRadioItem, MenuSeparator, MenuSubmenu, type MenuAnchor } from '@app/components';
import { useMenuShortcut } from '@app/feature-widgets/shortcuts';

import { useGameId } from '../ui/GameIdContext';
import { useRadialActivationMode } from '../ui/RadialMenu/activation/RadialGestureContext';
import { RADIAL_ACTIVATION_MODES, type RadialActivationMode } from '../ui/RadialMenu/activation/radialModes';
import { useGameMenu } from './useGameMenu';

const RADIAL_MODE_LABEL_KEYS: Record<RadialActivationMode, string> = {
  rightDrag: 'GameMenu.debug.radialModes.rightDrag',
  leftClick: 'GameMenu.debug.radialModes.leftClick',
  middleDrag: 'GameMenu.debug.radialModes.middleDrag',
  hover: 'GameMenu.debug.radialModes.hover',
  off: 'GameMenu.debug.radialModes.off',
};

interface GameMenuProps {
  className: string;
}

export default function GameMenu({ className }: GameMenuProps) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const entries = useGameMenu(gameId);
  const menuShortcut = useMenuShortcut();
  // In game only (#688): how the radial menu opens. The same saved preference as Settings → User interface (#711).
  const radialMode = useRadialActivationMode();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const close = () => setAnchor(null);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => setAnchor(anchor ? null : { rect: e.currentTarget.getBoundingClientRect(), placement: 'below' })}
        disabled={gameId == null}
        title={t('GameMenu.title')}
        aria-haspopup="menu"
        aria-expanded={anchor != null}
        className={className}
      >
        <MenuIcon size={12} /> {t('GameMenu.button')}
      </button>
      {anchor && (
        <Menu anchor={anchor} label={t('GameMenu.button')} onClose={close} triggerRef={buttonRef} className="min-w-[240px]">
          {entries.map((entry) =>
            entry.kind === 'divider' ? (
              <MenuSeparator key={entry.id} />
            ) : (
              <MenuItem
                key={entry.id}
                disabled={entry.disabled}
                onSelect={entry.onClick}
                {...menuShortcut(entry.shortcut)}
              >
                {t(`GameMenu.item.${entry.id}`)}
              </MenuItem>
            ),
          )}
          {radialMode && (
            <>
              <MenuSeparator />
              <MenuSubmenu label={t('GameMenu.debug.title')}>
                <MenuGroup label={t('GameMenu.debug.radialMode')}>
                  {RADIAL_ACTIVATION_MODES.map((mode) => (
                    <MenuRadioItem
                      key={mode}
                      checked={radialMode.mode === mode}
                      onSelect={() => radialMode.setMode(mode)}
                    >
                      {t(RADIAL_MODE_LABEL_KEYS[mode])}
                    </MenuRadioItem>
                  ))}
                </MenuGroup>
              </MenuSubmenu>
            </>
          )}
        </Menu>
      )}
    </>
  );
}
