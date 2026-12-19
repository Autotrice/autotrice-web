# Hosting the client on Cloudflare Pages

The client is static files, so it can be served from Cloudflare Pages while the server (Servatrice, the database,
art packs) runs somewhere else. The client then connects to the server by a name set at build time. Nothing in the
repo names a deployment: every address below is a Pages setting, so moving the client or the server is a matter of
changing settings and DNS.

The examples use `autotrice.example` for the client and `autotrice-server.example` for the server.

## What the server side needs

- **The game connection**: Servatrice's websocket port reachable over `wss://`, e.g. through a reverse proxy or a
  Cloudflare Tunnel at `wss://autotrice-server.example/servatrice`. Servatrice does not check the page's origin, so
  a client on another host can connect.
- **The real player address**: behind Cloudflare, set Servatrice's `web_socket_ip_header` (e.g. to
  `CF-Connecting-IP`) and list the proxy in `security/trusted_sources`; otherwise bans and rate limits see the
  proxy's address for everyone.
- **Art packs** (optional): the server owns them. Serve the `art-packs/` folder from the server host with an
  `Access-Control-Allow-Origin` header (the client fetches `index.json`, the pack XML and the images from another
  origin), and set Servatrice's `[artpacks] url` to it, e.g. `https://autotrice-server.example/art-packs/`. The
  server announces it at login, so the client needs no setting for it.

## The Pages project

1. Connect the repository with Cloudflare's GitHub app; production branch `develop` (the integration
   branch users actually play on). `main` and every other branch gets a preview URL.
2. Build settings:
   - **Build command**:
     `npm ci --ignore-scripts && npm run -w @autotrice/sockatrice proto:generate && npm run -w @autotrice/web prebuild && npm run build`
   - **Output directory**: `packages/webatrice/build`
   - **Root directory**: the repository root. The `vendor/cockatrice` submodule (protocol files) is public and is
     fetched with the repository.
3. Environment variables (production, and preview if previews should reach a server):
   - `VITE_SERVER_URL`: the server's websocket address, e.g. `wss://autotrice-server.example/servatrice`. The build
     only connects there, and hides the server picker.
   - `NODE_VERSION`: `22`.
4. Add the custom domain (`autotrice.example`) to the project.

`packages/webatrice/public/_headers` sets the cache rules Pages serves: everything is revalidated except the hashed
files in `assets/`. Pages serves `index.html` for app routes on its own.

## Without these settings

Unset, the client behaves as before: it connects to `/servatrice` on its own host, and when the server announces
no art packs it loads `art-packs/` next to itself. That is what a single host with a reverse proxy (as in
[private-server.md](private-server.md)) needs.
