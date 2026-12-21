vi.mock('../../WebClient');

import { WebClient } from '../../WebClient';
import { WebSocketConnectReason } from '../../types/ConnectOptions';
import { StatusEnum } from '../../types/StatusEnum';
import { consumePendingOptions } from '../../utils/connectionState';

import { login } from './login';

const HOST = 'server.example';
const PORT = '4748';

describe('login', () => {
  beforeEach(() => {
    // pendingOptions is module-level state that survives vi.clearAllMocks().
    consumePendingOptions();
    vi.clearAllMocks();
  });

  it('queues LOGIN options carrying the name and password, then connects to the host', () => {
    login({ host: HOST, port: PORT, userName: 'alice', password: 'secret' });

    expect(consumePendingOptions()).toEqual({
      host: HOST,
      port: PORT,
      userName: 'alice',
      password: 'secret',
      reason: WebSocketConnectReason.LOGIN,
    });
    expect(WebClient.instance.connect).toHaveBeenCalledWith({ host: HOST, port: PORT });
  });

  it('marks the session CONNECTING while the socket opens', () => {
    login({ host: HOST, port: PORT, userName: 'alice' });

    expect(WebClient.instance.response.session.updateStatus).toHaveBeenCalledWith(
      StatusEnum.CONNECTING, 'Connecting...',
    );
    expect(WebClient.instance.updateStatus).toHaveBeenCalledWith(StatusEnum.CONNECTING);
  });

  it('forwards the optional transport and hashed-password fields unchanged', () => {
    login({
      host: HOST,
      port: PORT,
      userName: 'alice',
      hashedPassword: 'hash',
      keepalive: 30,
      autojoinrooms: true,
      clientid: 'cid',
    });

    expect(consumePendingOptions()).toEqual(expect.objectContaining({
      userName: 'alice',
      hashedPassword: 'hash',
      keepalive: 30,
      autojoinrooms: true,
      clientid: 'cid',
    }));
  });

  it('replaces a previously queued connect instead of merging with it', () => {
    login({ host: 'first', port: '1', userName: 'alice' });
    login({ host: 'second', port: '2', userName: 'bob' });

    expect(consumePendingOptions()).toEqual(
      expect.objectContaining({ host: 'second', port: '2', userName: 'bob' }),
    );
  });
});
