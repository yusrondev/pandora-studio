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

# apt bisa sedang dipakai proses lain (unattended-upgrades, deploy sebelumnya): tunggu kuncinya lepas
# dulu (maks. 10 menit), jangan langsung gagal dengan "Could not get lock".
apt_busy() {
    if command -v fuser >/dev/null 2>&1; then
        fuser /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock /var/cache/apt/archives/lock >/dev/null 2>&1 && return 0
    fi
    pgrep -x apt-get >/dev/null 2>&1 || pgrep -x apt >/dev/null 2>&1 || pgrep -x dpkg >/dev/null 2>&1 || pgrep -f unattended-upgr >/dev/null 2>&1
}
apt_wait() {
    n=0
    while apt_busy; do
        if [ "$n" -eq 0 ]; then echo "Menunggu apt yang sedang berjalan (update otomatis server) selesai..."; fi
        n=$((n + 1))
        if [ "$n" -ge 120 ]; then echo "Peringatan: apt masih terkunci setelah 10 menit, dicoba tetap lanjut."; break; fi
        sleep 5
    done
}
APT_OPT="-o DPkg::Lock::Timeout=600"
APT_UPDATED=""
apt_install() {
    apt_wait
    if [ -z "$APT_UPDATED" ]; then
        # update dicoba ulang: kunci daftar paket bisa direbut lagi tepat setelah ditunggu
        i=0
        until apt-get $APT_OPT update -y; do
            i=$((i + 1)); [ "$i" -ge 5 ] && return 1
            sleep 10; apt_wait
        done
        APT_UPDATED=1
    fi
    apt_wait
    apt-get $APT_OPT install -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold "$@"
}

if ! command -v nginx >/dev/null 2>&1; then
    apt_install nginx
fi

# Relay lama dibandingkan sebelum file diganti: layanan hanya di-restart bila kodenya berubah,
# supaya pemain yang sedang online tidak terputus saat yang diperbarui hanya aset / stage
OLD_RELAY_SUM=""
if [ -f "$WEBROOT/deploy/multiplayer-server.js" ]; then
    OLD_RELAY_SUM="$(cat "$WEBROOT/deploy/multiplayer-server.js" "$WEBROOT/deploy/account.json" 2>/dev/null | cksum)"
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
# Relay butuh Node 22.13+ untuk database akun bawaan (node:sqlite). Node bawaan Ubuntu terlalu lama:
# dipasang dari repositori resmi NodeSource. Relay tetap jalan di Node lama (akun disimpan ke file JSON).
node_ok() {
    command -v node >/dev/null 2>&1 || return 1
    node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'
}
if ! node_ok; then
    apt_install ca-certificates curl gnupg
    apt_wait
    if curl -fsSL https://deb.nodesource.com/setup_22.x -o /tmp/nodesource_setup.sh && bash /tmp/nodesource_setup.sh; then
        apt_wait
        apt-get $APT_OPT install -y nodejs || true
    fi
    rm -f /tmp/nodesource_setup.sh
    if ! command -v node >/dev/null 2>&1; then apt_install nodejs; fi
fi
echo "Node.js $(node -v)"

# ---------- Voice room: server TURN (coturn) ----------
# Jalur cadangan audio WebRTC bila dua pemain tidak bisa tersambung langsung (NAT operator seluler).
# Relay membagikan kredensial sementara dari rahasia bersama (use-auth-secret); rahasia tidak pernah ke browser.
TURN_PORT=3478
TURN_SECRET_FILE=/etc/pandora/turn-secret
if ! command -v turnserver >/dev/null 2>&1; then apt_install coturn; fi
command -v curl >/dev/null 2>&1 || apt_install curl
mkdir -p /etc/pandora
chmod 700 /etc/pandora
if [ ! -s "$TURN_SECRET_FILE" ]; then
    (umask 077; head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$TURN_SECRET_FILE")
fi
# VPS cloud (Tencent, AWS, dst.) memakai IP privat di balik IP publik: coturn perlu tahu keduanya
PRIV_IP="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<NF;i++) if($i=="src"){print $(i+1); exit}}')"
PUB_IP="$(curl -fs4 --max-time 3 http://metadata.tencentyun.com/latest/meta-data/public-ipv4 2>/dev/null || true)"
case "$PUB_IP" in *[!0-9.]*|"") PUB_IP="$(curl -fs4 --max-time 5 https://api.ipify.org 2>/dev/null || true)";; esac
case "$PUB_IP" in *[!0-9.]*) PUB_IP="";; esac
TURN_EXT=""
if [ -n "$PUB_IP" ]; then
    if [ -n "$PRIV_IP" ] && [ "$PRIV_IP" != "$PUB_IP" ]; then TURN_EXT="external-ip=$PUB_IP/$PRIV_IP"; else TURN_EXT="external-ip=$PUB_IP"; fi
fi
OLD_TURN_SUM="$(cksum < /etc/turnserver.conf 2>/dev/null || true)"
cat > /etc/turnserver.conf <<TURNCONF
# Dibuat oleh Pandora (install-vps.sh): server TURN untuk voice room game
listening-port=$TURN_PORT
fingerprint
use-auth-secret
static-auth-secret=$(cat "$TURN_SECRET_FILE")
realm=pandora
$TURN_EXT
min-port=49160
max-port=49200
total-quota=300
user-quota=24
stale-nonce=600
no-tls
no-dtls
no-cli
no-multicast-peers
no-loopback-peers
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
syslog
simple-log
TURNCONF
chown root:turnserver /etc/turnserver.conf 2>/dev/null || true
chmod 640 /etc/turnserver.conf
if [ -f /etc/default/coturn ]; then sed -i 's/^#\{0,1\}TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn; fi
systemctl enable coturn >/dev/null 2>&1 || true
if [ "$OLD_TURN_SUM" != "$(cksum < /etc/turnserver.conf)" ] || ! systemctl is-active --quiet coturn; then
    systemctl restart coturn || echo "Peringatan: coturn gagal dijalankan, voice hanya lewat koneksi langsung."
fi
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
    ufw allow 3478/udp >/dev/null; ufw allow 3478/tcp >/dev/null; ufw allow 49160:49200/udp >/dev/null
fi
echo "TURN voice: port $TURN_PORT (UDP/TCP) + 49160-49200/UDP, IP publik ${PUB_IP:-tidak terdeteksi}"

MP_SERVICE="pandora-mp-$ZONE"
# unit & versi Node ikut dibandingkan: perubahan keduanya juga butuh restart relay
OLD_UNIT_SUM="$(cat "/etc/systemd/system/$MP_SERVICE.service" 2>/dev/null | cksum)$(cat /var/lib/pandora-node-version 2>/dev/null || true)"
cat > "/etc/systemd/system/$MP_SERVICE.service" <<UNIT
[Unit]
Description=Pandora multiplayer relay ($SLUG)
After=network.target

[Service]
Environment=PORT=$MP_PORT
Environment=HOST=127.0.0.1
# Database akun (/var/lib/$MP_SERVICE) terpisah dari folder game: aman saat game di-deploy ulang
StateDirectory=$MP_SERVICE
StateDirectoryMode=0700
# Rahasia TURN dibaca relay dari \$CREDENTIALS_DIRECTORY (tidak tampil di file unit / env)
LoadCredential=turn-secret:$TURN_SECRET_FILE
Environment=TURN_PORT=$TURN_PORT
# IP publik untuk voice: domain yang di-proxy CDN tidak meneruskan TURN
Environment=TURN_HOST=$PUB_IP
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
# account.json (Client ID Google) dibaca relay saat mulai: perubahannya juga butuh restart
NEW_RELAY_SUM="$(cat "$WEBROOT/deploy/multiplayer-server.js" "$WEBROOT/deploy/account.json" 2>/dev/null | cksum)"
node -v > /var/lib/pandora-node-version
NEW_UNIT_SUM="$(cat "/etc/systemd/system/$MP_SERVICE.service" | cksum)$(cat /var/lib/pandora-node-version)"
if [ "$OLD_RELAY_SUM" != "$NEW_RELAY_SUM" ] || [ "$OLD_UNIT_SUM" != "$NEW_UNIT_SUM" ] || ! systemctl is-active --quiet "$MP_SERVICE"; then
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
    # certbot sudah terpasang dari deploy sebelumnya: jangan sentuh apt lagi (bisa tertahan
    # update otomatis server bermenit-menit). Sertifikat yang masih berlaku cukup dipasang ulang.
    if ! command -v certbot >/dev/null 2>&1 || ! python3 -c "import certbot_nginx" >/dev/null 2>&1; then
        apt_install certbot python3-certbot-nginx
    fi
    certbot --nginx --non-interactive --agree-tos --keep-until-expiring -m "$EMAIL" -d "$DOMAIN" --redirect
fi

# Deploy tanpa email: konfigurasi nginx di atas ditulis ulang (hanya port 80). Bila sertifikat
# domain ini sudah ada, pasang lagi supaya HTTPS tidak hilang (Cloudflare akan menjawab 521).
HTTPS_ON=""
if [ "$DOMAIN" != "_" ] && [ -z "$EMAIL" ] && [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ] && command -v certbot >/dev/null 2>&1; then
    if certbot install --nginx --non-interactive --cert-name "$DOMAIN" -d "$DOMAIN" --redirect; then
        HTTPS_ON=1
    else
        echo "Peringatan: sertifikat HTTPS $DOMAIN gagal dipasang ulang. Deploy lagi dengan email HTTPS diisi."
    fi
fi

if [ "$DOMAIN" = "_" ]; then
    echo "Selesai. Buka http://<ip-server>/"
elif [ -n "$EMAIL" ] || [ -n "$HTTPS_ON" ]; then
    echo "Selesai. Buka https://$DOMAIN/"
else
    echo "Selesai. Buka http://$DOMAIN/"
fi
