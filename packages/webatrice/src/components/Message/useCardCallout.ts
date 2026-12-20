import { useEffect, useState } from 'react';

import { CardDTO, TokenDTO } from '@app/services';

export interface CardCallout {
  card: CardDTO | null;
  token: TokenDTO | null;
  anchorEl: Element | null;
  open: boolean;
  handlePopoverOpen: (event: React.SyntheticEvent) => void;
  handlePopoverClose: () => void;
}

export function useCardCallout(name: string): CardCallout {
  const [card, setCard] = useState<CardDTO | null>(null);
  const [token, setToken] = useState<TokenDTO | null>(null);
  const [anchorEl, setAnchorEl] = useState<Element | null>(null);

  // Look the name up after render, and drop a lookup that a newer name (or an
  // unmount) has superseded: the previous name's card must not linger.
  useEffect(() => {
    let cancelled = false;
    setCard(null);
    setToken(null);
    void (async () => {
      const c = await CardDTO.get(name);
      if (cancelled) {
        return;
      }
      if (c) {
        setCard(c);
        return;
      }
      const t = await TokenDTO.get(name);
      if (!cancelled && t) {
        setToken(t);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [name]);

  const handlePopoverOpen = (event: React.SyntheticEvent) => {
    setAnchorEl(event.currentTarget);
  };

  const handlePopoverClose = () => {
    setAnchorEl(null);
  };

  const open = Boolean(anchorEl);

  return { card, token, anchorEl, open, handlePopoverOpen, handlePopoverClose };
}
