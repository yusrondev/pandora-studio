#!/bin/sh
# Server lokal untuk macOS/Linux (browser memblokir file:// untuk model 3D).
# Dengan Node.js: game + relay multiplayer di satu port (satu tunnel cukup untuk main online).
# Tanpa Node.js: python3 http.server (main sendiri).
cd "$(dirname "$0")" || exit 1
if command -v node >/dev/null 2>&1; then
    exec node deploy/multiplayer-server.js --static . --open
fi
PORT=8765
URL="http://localhost:$PORT/"
( sleep 1; if command -v open >/dev/null 2>&1; then open "$URL"; else xdg-open "$URL" >/dev/null 2>&1; fi ) &
echo "Game berjalan di $URL (Ctrl+C untuk mengakhiri). Pasang Node.js untuk main online."
exec python3 -m http.server "$PORT" --bind 127.0.0.1
