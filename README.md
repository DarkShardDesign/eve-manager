# Eve Manager

Clean, local-first EVE Online character manager for Linux (CachyOS-friendly). Next.js + Electron, modeled after the EveTrader stack but trimmed to SSO, multi-character accounts, and character sheets.

## Features (v0.1)

- **EVE SSO** — broad character/corporation scopes; multiple EVE logins and alts
- **Character sheet** — wallet, SP, skill queue (including active training), trained skills
- **Desktop app** — Electron with AppImage/deb builds and optional `.desktop` install script

## Setup

1. Copy `.env.example` → `.env.local` and set `EVE_CLIENT_ID`, `EVE_CLIENT_SECRET`, and `EVE_CALLBACK_URL` (`http://127.0.0.1:3000/api/esi/callback`).
2. `npm install`
3. **Web dev:** `npm run dev` → http://127.0.0.1:3000
4. **Desktop dev:** `npm run electron:dev` (starts Next + Electron window; SSO opens in your browser)

Data lives in `./data` during development, or in Electron `userData/data` when packaged.

## Linux installer

Build:

```bash
npm run electron:build:linux
```

Artifacts are under `dist/` (AppImage and `.deb`). The `.deb` installer registers a menu entry; for AppImage or dev:

```bash
chmod +x deploy/install-desktop.sh
./deploy/install-desktop.sh dist/Eve\ Manager-0.1.0.AppImage
# or
./deploy/install-desktop.sh --dev
```

## Project layout

- `lib/` — ESI, SSO, SQLite store, character sheet
- `app/api/` — SSO routes and character sync
- `electron/` — desktop shell
- `deploy/` — desktop entry helper

## License

Released under the [MIT License](LICENSE). Free to use, modify, and distribute.

**Use at your own risk.** This project is unofficial fan software, not affiliated with or endorsed by CCP Games. You are responsible for compliance with EVE Online’s terms of service and for keeping your SSO credentials and local `data/` directory private.