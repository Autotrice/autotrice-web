import { describe, it, expect } from 'vitest';

import { buildWebSocketUrl, isLocalTargetHost, isPrivateNetworkHost } from './buildWebSocketUrl';

describe('buildWebSocketUrl', () => {
  it('uses wss:// and includes the port for direct (pathless) remote endpoints', () => {
    expect(buildWebSocketUrl('mtg.chickatrice.net', '443')).toBe(
      'wss://mtg.chickatrice.net:443',
    );
  });

  it('uses wss:// and drops the port for nginx-proxied hosts that bake a path into the host string', () => {
    expect(buildWebSocketUrl('server.cockatrice.us/servatrice', '4748')).toBe(
      'wss://server.cockatrice.us/servatrice',
    );
  });

  it('uses ws:// for a local proxied host that carries a port (a locked production build on localhost)', () => {
    expect(buildWebSocketUrl('localhost:4173/servatrice', '4173')).toBe('ws://localhost:4173/servatrice');
    expect(buildWebSocketUrl('127.0.0.1:8080/servatrice', '8080')).toBe('ws://127.0.0.1:8080/servatrice');
  });

  it('preserves multi-segment proxy paths', () => {
    expect(buildWebSocketUrl('example.com/foo/bar', '443')).toBe(
      'wss://example.com/foo/bar',
    );
  });

  it('uses ws:// for a local target host', () => {
    expect(buildWebSocketUrl('localhost', 4748)).toBe('ws://localhost:4748');
  });

  it('uses ws:// for the loopback IP', () => {
    expect(buildWebSocketUrl('127.0.0.1', '4748')).toBe('ws://127.0.0.1:4748');
  });

  it('uses ws:// for the bracketed IPv6 loopback (the only supported ::1 form)', () => {
    expect(buildWebSocketUrl('[::1]', '4748')).toBe('ws://[::1]:4748');
  });

  it('treats the local-host check case-insensitively', () => {
    expect(buildWebSocketUrl('LOCALHOST', '4748')).toBe('ws://LOCALHOST:4748');
  });

  it('treats *.localhost names as local', () => {
    expect(buildWebSocketUrl('foo.localhost', '4748')).toBe('ws://foo.localhost:4748');
  });

  it('uses ws:// for a proxied local target and drops the port', () => {
    expect(buildWebSocketUrl('localhost/servatrice', 4748)).toBe(
      'ws://localhost/servatrice',
    );
  });

  it.each([
    ['192.168.50.254', 'ws://192.168.50.254:4748'],
    ['10.0.0.5', 'ws://10.0.0.5:4748'],
    ['172.20.1.2', 'ws://172.20.1.2:4748'],
    ['169.254.10.1', 'ws://169.254.10.1:4748'],
    ['gamebox.local', 'ws://gamebox.local:4748'],
    ['[fd12:3456::1]', 'ws://[fd12:3456::1]:4748'],
    ['[fe80::1]', 'ws://[fe80::1]:4748'],
  ])('uses ws:// for the private-network server %s', (host, url) => {
    expect(buildWebSocketUrl(host, 4748)).toBe(url);
  });

  it.each([
    ['8.8.8.8'],
    ['172.32.0.1'],
    ['192.169.0.1'],
    ['[2001:db8::1]'],
    ['local.example.com'],
  ])('keeps wss:// for the public host %s', (host) => {
    expect(buildWebSocketUrl(host, 4748)).toBe(`wss://${host}:4748`);
  });

  it('dials a saved public server (host/servatrice on 443) at desktop\'s wss://host:443/servatrice endpoint', () => {
    const url = new URL(buildWebSocketUrl('public.example/servatrice', '443'));
    expect(url.href).toBe('wss://public.example/servatrice');
    expect(url.port).toBe('');
    expect(url.pathname).toBe('/servatrice');
  });
});

describe('isLocalTargetHost', () => {
  it('is true for localhost, loopback and *.localhost, ignoring case and any path', () => {
    expect(isLocalTargetHost('localhost')).toBe(true);
    expect(isLocalTargetHost('127.0.0.1')).toBe(true);
    expect(isLocalTargetHost('[::1]')).toBe(true);
    expect(isLocalTargetHost('Dev.LOCALHOST/servatrice')).toBe(true);
  });

  it('is false for remote hosts', () => {
    expect(isLocalTargetHost('server.cockatrice.us/servatrice')).toBe(false);
    expect(isLocalTargetHost('localhost.example')).toBe(false);
  });
});

describe('isPrivateNetworkHost', () => {
  it('is true for private IPv4 ranges, *.local names and private IPv6, ignoring any path', () => {
    expect(isPrivateNetworkHost('192.168.1.10')).toBe(true);
    expect(isPrivateNetworkHost('10.1.2.3/servatrice')).toBe(true);
    expect(isPrivateNetworkHost('172.16.0.1')).toBe(true);
    expect(isPrivateNetworkHost('172.31.255.255')).toBe(true);
    expect(isPrivateNetworkHost('GameBox.Local')).toBe(true);
    expect(isPrivateNetworkHost('[fd00::1]')).toBe(true);
  });

  it('is false for public addresses, malformed IPs and public names', () => {
    expect(isPrivateNetworkHost('172.15.0.1')).toBe(false);
    expect(isPrivateNetworkHost('192.168.1.300')).toBe(false);
    expect(isPrivateNetworkHost('11.0.0.1')).toBe(false);
    expect(isPrivateNetworkHost('server.cockatrice.us/servatrice')).toBe(false);
    expect(isPrivateNetworkHost('[2001:db8::1]')).toBe(false);
  });
});
