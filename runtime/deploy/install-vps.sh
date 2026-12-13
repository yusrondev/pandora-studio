#!/bin/sh
# Pasang game di VPS Ubuntu/Debian. Jalankan dari dalam folder build:
#   sudo sh deploy/install-vps.sh namadomain.com [email-untuk-https]
# Tanpa domain, game disajikan lewat IP server:
#   sudo sh deploy/install-vps.sh
set -e
export DEBIAN_FRONTEND=noninteractive

DOMAIN="${1:-_}"
EMAIL="$2"
BUILD_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SLUG="$(basename "$BUILD_DIR")"
WEBROOT="/var/www/$SLUG"

if [ "$(id -u)" -ne 0 ]; then
    echo "Jalankan dengan sudo." >&2
    exit 1
fi

APT_UPDATED=""
apt_install() {
    if [ -z "$APT_UPDATED" ]; then apt-get update -y; APT_UPDATED=1; fi
    apt-get install -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold "$@"
}

if ! command -v nginx >/dev/null 2>&1; then
    apt_install nginx
fi

# Relay lama dibandingkan sebelum file diganti: layanan hanya di-restart bila kodenya berubah,
# supaya pemain yang sedang online tidak terputus saat yang diperbarui hanya aset / stage
OLD_RELAY_SUM=""
if [ -f "$WEBROOT/deploy/multiplayer-server.js" ]; then
    OLD_RELAY_SUM="$(cksum < "$WEBROOT/deploy/multiplayer-server.js")"
fi

if [ "$BUILD_DIR" != "$WEBROOT" ]; then
    # Disalin ke folder baru lalu ditukar: tidak ada file sisa build lama, dan situs hanya sesaat berganti
    NEW="$WEBROOT.new"
    rm -rf "$NEW"
    mkdir -p "$NEW"
    cp -a "$BUILD_DIR"/. "$NEW"/
    # Hanya root yang bisa menulis: proses web tidak bisa mengubah game walau berhasil dieksploitasi
    chown -R root:root "$NEW"
    find "$NEW" -type d -exec chmod 755 {} +
    find "$NEW" -type f -exec chmod 644 {} +
    rm -rf "$WEBROOT.old"
    if [ -d "$WEBROOT" ]; then mv "$WEBROOT" "$WEBROOT.old"; fi
    mv "$NEW" "$WEBROOT"
    rm -rf "$WEBROOT.old"
else
    chown -R root:root "$WEBROOT"
    find "$WEBROOT" -type d -exec chmod 755 {} +
    find "$WEBROOT" -type f -exec chmod 644 {} +
fi

ZONE="$(printf '%s' "$SLUG" | tr -c 'a-zA-Z0-9' '_')"
SNIPPET="/etc/nginx/snippets/$SLUG-security.conf"
mkdir -p /etc/nginx/snippets
cp "$BUILD_DIR/deploy/security-headers.conf" "$SNIPPET"

# Relay multiplayer: Node.js sebagai layanan systemd, port lokal tetap per game
MP_PORT="${MP_PORT:-$((8700 + $(printf '%s' "$SLUG" | cksum | cut -d' ' -f1) % 250))}"
if ! command -v node >/dev/null 2>&1; then
    apt_install nodejs
fi
MP_SERVICE="pandora-mp-$ZONE"
cat > "/etc/systemd/system/$MP_SERVICE.service" <<UNIT
[Unit]
Description=Pandora multiplayer relay ($SLUG)
After=network.target

[Service]
Environment=PORT=$MP_PORT
Environment=HOST=127.0.0.1
ExecStart=$(command -v node) $WEBROOT/deploy/multiplayer-server.js
Restart=always
RestartSec=2
DynamicUser=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable "$MP_SERVICE" >/dev/null 2>&1 || true
NEW_RELAY_SUM="$(cksum < "$WEBROOT/deploy/multiplayer-server.js")"
if [ "$OLD_RELAY_SUM" != "$NEW_RELAY_SUM" ] || ! systemctl is-active --quiet "$MP_SERVICE"; then
    systemctl restart "$MP_SERVICE"
    echo "Relay multiplayer dijalankan ulang."
else
    echo "Relay multiplayer tidak berubah: pemain online tetap terhubung."
fi

SITE="/etc/nginx/sites-available/$SLUG"
sed -e "s|__MP_PORT__|$MP_PORT|g" -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__WEBROOT__|$WEBROOT|g" -e "s|__ZONE__|$ZONE|g" -e "s|__SECURITY_SNIPPET__|$SNIPPET|g" "$BUILD_DIR/deploy/nginx-site.conf" > "$SITE"

# Tanda tangan URL paket aset memakai modul secure_link
if ! nginx -V 2>&1 | grep -q http_secure_link_module; then
    apt_install nginx-extras
fi
ln -sf "$SITE" "/etc/nginx/sites-enabled/$SLUG"

# Akses lewat IP: hanya satu game yang dilayani. Situs bawaan nginx dan game lain yang memakai
# alamat IP dimatikan (filenya tetap di sites-available, bisa diaktifkan lagi)
if [ "$DOMAIN" = "_" ]; then
    rm -f /etc/nginx/sites-enabled/default
    for other in /etc/nginx/sites-enabled/*; do
        [ -e "$other" ] || continue
        [ "$(basename "$other")" = "$SLUG" ] && continue
        # hanya situs game Pandora (berisi blok pandora-build.json) yang dilayani lewat IP
        if grep -q "server_name _;" "$other" && grep -q "pandora-build" "$other"; then
            echo "Menonaktifkan $(basename "$other") (sebelumnya dilayani lewat IP)."
            rm -f "$other"
        fi
    done
fi

nginx -t
systemctl enable nginx >/dev/null 2>&1 || true
systemctl reload nginx || systemctl restart nginx

if [ "$DOMAIN" != "_" ] && [ -n "$EMAIL" ]; then
    apt_install certbot python3-certbot-nginx
    certbot --nginx --non-interactive --agree-tos -m "$EMAIL" -d "$DOMAIN" --redirect
fi

if [ "$DOMAIN" = "_" ]; then
    echo "Selesai. Buka http://<ip-server>/"
elif [ -n "$EMAIL" ]; then
    echo "Selesai. Buka https://$DOMAIN/"
else
    echo "Selesai. Buka http://$DOMAIN/"
fi
