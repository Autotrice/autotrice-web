// See .github/instructions/sockatrice-transport.instructions.md#websocket-url-construction.

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

const hostnameOf = (host: string): string => {
  const hostname = host.split('/')[0].toLowerCase();
  // Bracketed IPv6 keeps its brackets; anything else may carry a :port.
  if (hostname.startsWith('[')) {
    return hostname;
  }
  return hostname.split(':')[0];
};

export function isLocalTargetHost(host: string): boolean {
  // `localhost:4173/servatrice` is local too: the port is not part of the name.
  const hostname = hostnameOf(host);
  return LOCAL_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost');
}

const isPrivateIPv4 = (hostname: string): boolean => {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) {
    return false;
  }
  const [a, b] = [Number(match[1]), Number(match[2])];
  if (match.slice(1).some((octet) => Number(octet) > 255)) {
    return false;
  }
  // 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16 and link-local 169.254.0.0/16
  return a === 10
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 169 && b === 254);
};

const isPrivateIPv6 = (hostname: string): boolean => {
  if (!hostname.startsWith('[') || !hostname.endsWith(']')) {
    return false;
  }
  const address = hostname.slice(1, -1);
  // Unique local fc00::/7 and link-local fe80::/10
  return /^f[cd][0-9a-f]{0,2}:/.test(address)
    || /^fe[89ab][0-9a-f]?:/.test(address);
};

/**
 * A server on the user's own network: a private IPv4 or IPv6 address, or an
 * mDNS `*.local` name. Servatrice there is a LAN or dev install that speaks
 * plain WebSocket; there is no public certificate it could present for wss.
 */
export function isPrivateNetworkHost(host: string): boolean {
  const hostname = hostnameOf(host);
  return isPrivateIPv4(hostname) || isPrivateIPv6(hostname) || hostname.endsWith('.local');
}

export function buildWebSocketUrl(host: string, port: string | number): string {
  const protocol = isLocalTargetHost(host) || isPrivateNetworkHost(host) ? 'ws' : 'wss';
  if (host.includes('/')) {
    return `${protocol}://${host}`;
  }
  return `${protocol}://${host}:${port}`;
}
