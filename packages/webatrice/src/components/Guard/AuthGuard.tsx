import { Navigate, useLocation } from 'react-router-dom';

import { server } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { RouteEnum, type LoginRouteState } from '@app/types';

const AuthGuard = () => {
  const isConnected = useAppSelector(server.Selectors.getIsConnected);
  const isReconnectingSession = useAppSelector(server.Selectors.getIsReconnectingSession);
  const { pathname, search } = useLocation();
  if (isConnected || isReconnectingSession || pathname === RouteEnum.LOGIN) {
    return <></>;
  }
  return <Navigate to={RouteEnum.LOGIN} state={{ from: pathname + search } satisfies LoginRouteState} />;
};

export default AuthGuard;
