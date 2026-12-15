<?php
/**
 * Pandora Editor - Deploy hasil Generate Game ke VPS.
 * Semua permintaan: POST JSON { action, ... }
 *   status  : konfigurasi server, kunci SSH, dan daftar build di <folder induk project>/pandora-builds/
 *   save    : simpan { host, user, port }
 *   keygen  : buat kunci SSH khusus Studio (sekali)
 *   test    : uji koneksi + sudo tanpa password, baca game yang sudah terpasang di server
 *   deploy  : { slug, domain?, email? } kemas -> unggah -> pasang (install-vps.sh) -> cek situs.
 *             Dijawab bertahap (ndjson): { progress, label } / { log } lalu baris hasil.
 *
 * Password VPS tidak pernah lewat Studio: koneksi memakai kunci SSH yang dipasang sekali oleh
 * pengguna lewat terminal. Kunci & konfigurasi disimpan di luar folder web (profil pengguna).
 */

header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Gunakan POST']);
    exit;
}
// Wajib JSON: halaman web lain tidak bisa memicu deploy tanpa lolos preflight CORS
if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
    http_response_code(415);
    echo json_encode(['success' => false, 'error' => 'Content-Type harus application/json']);
    exit;
}
// Hanya dari komputer ini
$remote = $_SERVER['REMOTE_ADDR'] ?? '';
if (!in_array($remote, ['127.0.0.1', '::1'], true)) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Deploy hanya bisa dijalankan dari komputer Studio.']);
    exit;
}

set_time_limit(0);
ignore_user_abort(false);

const BUILD_MARKER = 'pandora-build.json';
$root = dirname(__DIR__);
$buildsRoot = dirname($root) . DIRECTORY_SEPARATOR . 'pandora-builds';
$input = json_decode((string) file_get_contents('php://input'), true) ?: [];
$action = (string) ($input['action'] ?? 'status');

$streaming = false;
function startStream() {
    global $streaming;
    if ($streaming) return;
    $streaming = true;
    ini_set('zlib.output_compression', '0');
    ini_set('display_errors', '0');
    header('Content-Type: application/x-ndjson; charset=utf-8');
    header('X-Accel-Buffering: no');
    header('Cache-Control: no-cache');
    while (ob_get_level() > 0) ob_end_flush();
}
function emit($obj) {
    echo json_encode($obj, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
    flush();
}
function progress($value, $label) { emit(['progress' => $value, 'label' => $label]); }
function logLine($line) { if (trim($line) !== '') emit(['log' => $line]); }
function done($data) {
    global $streaming;
    $data = array_merge(['success' => true], $data);
    if ($streaming) emit($data); else echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
function fail($message, $code = 400) {
    global $streaming;
    if (!$streaming) http_response_code($code);
    $data = ['success' => false, 'error' => $message];
    if ($streaming) emit($data); else echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

// ---------- Penyimpanan di luar folder web ----------
function deployHome() {
    $base = getenv('USERPROFILE') ?: ((getenv('HOMEDRIVE') && getenv('HOMEPATH')) ? getenv('HOMEDRIVE') . getenv('HOMEPATH') : (getenv('HOME') ?: ''));
    if ($base === '' || !is_dir($base)) fail('Folder profil pengguna tidak ditemukan untuk menyimpan kunci SSH.', 500);
    $dir = rtrim($base, '\\/') . DIRECTORY_SEPARATOR . '.pandora-deploy';
    if (!is_dir($dir) && !mkdir($dir, 0700, true)) fail('Gagal membuat folder ' . $dir, 500);
    return $dir;
}
function keyFile() { return deployHome() . DIRECTORY_SEPARATOR . 'id_ed25519'; }
function knownHostsFile() { return deployHome() . DIRECTORY_SEPARATOR . 'known_hosts'; }
function loadConfig() {
    $file = deployHome() . DIRECTORY_SEPARATOR . 'server.json';
    $cfg = is_file($file) ? (json_decode((string) file_get_contents($file), true) ?: []) : [];
    return ['host' => (string) ($cfg['host'] ?? ''), 'user' => (string) ($cfg['user'] ?? 'ubuntu'), 'port' => (int) ($cfg['port'] ?? 22), 'lastDeploy' => $cfg['lastDeploy'] ?? null];
}
function saveConfig($cfg) {
    file_put_contents(deployHome() . DIRECTORY_SEPARATOR . 'server.json', json_encode($cfg, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
}

// ---------- Validasi (nilai ini masuk ke perintah ssh) ----------
function validHost($h) {
    return (bool) (filter_var($h, FILTER_VALIDATE_IP) || preg_match('/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i', $h));
}
function validUser($u) { return (bool) preg_match('/^[a-z_][a-z0-9_-]{0,31}$/', $u); }
function validDomain($d) { return $d === '' || (bool) preg_match('/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i', $d); }
function validEmail($e) { return $e === '' || (filter_var($e, FILTER_VALIDATE_EMAIL) && preg_match('/^[A-Za-z0-9._%+@-]+$/', $e)); }
function validSlug($s) { return (bool) preg_match('/^[a-z0-9][a-z0-9-]{0,63}$/', $s); }

// ---------- Alat (OpenSSH & tar bawaan Windows, atau dari PATH) ----------
function tool($name) {
    $win = getenv('SystemRoot') ?: 'C:\\Windows';
    $candidates = $name === 'tar'
        ? [$win . '\\System32\\tar.exe']
        : [$win . '\\System32\\OpenSSH\\' . $name . '.exe'];
    foreach ($candidates as $c) if (is_file($c)) return $c;
    return $name;
}
function sshOpts($cfg) {
    return ['-i', keyFile(), '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=accept-new',
        '-o', 'UserKnownHostsFile=' . knownHostsFile(), '-o', 'ConnectTimeout=12', '-o', 'ServerAliveInterval=15'];
}
/** Jalankan proses tanpa shell; tiap baris output diteruskan ke $onLine. Mengembalikan kode keluar. */
function run(array $cmd, $onLine = null, $cwd = null) {
    $process = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['redirect', 1]], $pipes, $cwd);
    if (!is_resource($process)) return -1;
    fclose($pipes[0]);
    while (($line = fgets($pipes[1])) !== false) {
        if ($onLine) $onLine(rtrim($line, "\r\n"));
    }
    fclose($pipes[1]);
    return proc_close($process);
}
function ssh($cfg, $remoteCmd, $onLine = null) {
    $cmd = array_merge([tool('ssh')], sshOpts($cfg), ['-p', (string) $cfg['port'], $cfg['user'] . '@' . $cfg['host'], $remoteCmd]);
    return run($cmd, $onLine);
}
// Pesan ssh yang umum diterjemahkan agar mudah dipahami
function explainSsh(array $lines) {
    $all = implode("\n", $lines);
    if (stripos($all, 'Permission denied') !== false) return 'Server menolak kunci Studio. Jalankan perintah pemasangan kunci di terminal (sekali), lalu tes lagi.';
    if (stripos($all, 'timed out') !== false || stripos($all, 'No route') !== false) return 'Server tidak bisa dihubungi. Periksa IP, port SSH, dan firewall VPS (port 22).';
    if (stripos($all, 'Connection refused') !== false) return 'Port SSH ditolak. Pastikan SSH aktif dan port-nya benar.';
    if (stripos($all, 'REMOTE HOST IDENTIFICATION HAS CHANGED') !== false) return 'Identitas server berubah (VPS di-install ulang?). Simpan ulang alamat server untuk mereset.';
    if (stripos($all, 'Could not resolve') !== false) return 'Alamat server tidak dikenal.';
    $last = trim((string) end($lines));
    return $last !== '' ? $last : 'Koneksi SSH gagal.';
}

function listBuilds($buildsRoot) {
    $out = [];
    foreach (glob($buildsRoot . DIRECTORY_SEPARATOR . '*', GLOB_ONLYDIR) ?: [] as $dir) {
        $slug = basename($dir);
        $marker = $dir . DIRECTORY_SEPARATOR . BUILD_MARKER;
        if (!validSlug($slug) || !is_file($marker) || !is_file($dir . '/deploy/install-vps.sh')) continue;
        $meta = json_decode((string) file_get_contents($marker), true) ?: [];
        $bytes = 0; $files = 0;
        $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
        foreach ($it as $f) { if ($f->isFile()) { $bytes += $f->getSize(); $files++; } }
        $out[] = [
            'slug' => $slug,
            'name' => (string) ($meta['name'] ?? $slug),
            'generatedAt' => (string) ($meta['generatedAt'] ?? date('c', filemtime($marker))),
            'stageCount' => (int) ($meta['stageCount'] ?? 0),
            'sizeMB' => round($bytes / 1048576, 1),
            'files' => $files,
        ];
    }
    usort($out, function ($a, $b) { return strcmp($b['generatedAt'], $a['generatedAt']); });
    return $out;
}

function publicKey() {
    $pub = keyFile() . '.pub';
    return is_file($pub) ? trim((string) file_get_contents($pub)) : '';
}
// Perintah sekali jalan di terminal pengguna (PowerShell di Windows, Terminal di Mac/Linux): memasang kunci publik Studio di server (meminta password di terminal)
function installCommand($cfg) {
    if ($cfg['host'] === '' || publicKey() === '') return '';
    $port = $cfg['port'] !== 22 ? '-p ' . $cfg['port'] . ' ' : '';
    $read = PHP_OS_FAMILY === 'Windows' ? 'type' : 'cat';
    return $read . ' "' . keyFile() . '.pub" | ssh ' . $port . $cfg['user'] . '@' . $cfg['host']
        . ' "mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && echo Kunci terpasang"';
}

$cfg = loadConfig();

switch ($action) {
    case 'status':
        done([
            'config' => ['host' => $cfg['host'], 'user' => $cfg['user'], 'port' => $cfg['port']],
            'lastDeploy' => $cfg['lastDeploy'],
            'hasKey' => is_file(keyFile()),
            'publicKey' => publicKey(),
            'installCommand' => installCommand($cfg),
            'builds' => listBuilds($buildsRoot),
            'buildsRoot' => $buildsRoot,
        ]);

    case 'save': {
        $host = strtolower(trim((string) ($input['host'] ?? '')));
        $user = trim((string) ($input['user'] ?? 'ubuntu'));
        $port = (int) ($input['port'] ?? 22);
        if (!validHost($host)) fail('Alamat server tidak valid. Isi IP (contoh 43.173.22.88) atau nama domain.');
        if (!validUser($user)) fail('Username tidak valid.');
        if ($port < 1 || $port > 65535) fail('Port tidak valid.');
        // alamat berganti: identitas server lama tidak berlaku lagi
        if ($host !== $cfg['host'] && is_file(knownHostsFile())) @unlink(knownHostsFile());
        $cfg = array_merge($cfg, ['host' => $host, 'user' => $user, 'port' => $port]);
        saveConfig($cfg);
        done(['config' => ['host' => $host, 'user' => $user, 'port' => $port], 'installCommand' => installCommand($cfg)]);
    }

    case 'keygen': {
        if (!is_file(keyFile())) {
            $out = [];
            $code = run([tool('ssh-keygen'), '-t', 'ed25519', '-N', '', '-C', 'pandora-studio', '-f', keyFile(), '-q'], function ($l) use (&$out) { $out[] = $l; });
            if ($code !== 0 || !is_file(keyFile())) fail('Gagal membuat kunci SSH: ' . implode(' ', array_slice($out, -2)), 500);
        }
        done(['publicKey' => publicKey(), 'installCommand' => installCommand($cfg)]);
    }

    case 'test': {
        if ($cfg['host'] === '') fail('Isi alamat server dulu.');
        if (!is_file(keyFile())) fail('Buat kunci SSH dulu.');
        $remoteCmd = 'echo PANDORA_OK; if sudo -n true 2>/dev/null; then echo SUDO_OK; fi; '
            . '. /etc/os-release 2>/dev/null && echo "OS=$PRETTY_NAME"; '
            . 'echo "NODE=$(node -v 2>/dev/null || echo -)"; echo "NGINX=$(nginx -v 2>&1 | sed s/.*nginx.//)"; '
            . 'for f in /var/www/*/pandora-build.json; do [ -f "$f" ] && echo "GAME=$(basename "$(dirname "$f")")|$(tr -d \'\n\r\' < "$f")"; done; '
            . 'for s in /etc/nginx/sites-enabled/*; do [ -e "$s" ] && echo "SITE=$(basename "$s")|$(grep -m1 -o \'server_name [^;]*\' "$s" | cut -d" " -f2-)"; done; '
            . 'echo "DISK=$(df -h / | awk \'NR==2{print $4" kosong dari "$2}\')"';
        $lines = [];
        $code = ssh($cfg, $remoteCmd, function ($l) use (&$lines) { $lines[] = $l; });
        if ($code !== 0 && !in_array('PANDORA_OK', $lines, true)) {
            http_response_code(400);
            echo json_encode(['success' => false, 'error' => explainSsh($lines), 'detail' => array_slice($lines, -6)], JSON_UNESCAPED_UNICODE);
            exit;
        }
        $info = ['sudo' => in_array('SUDO_OK', $lines, true), 'os' => '', 'node' => '', 'nginx' => '', 'disk' => '', 'games' => []];
        $sites = [];
        foreach ($lines as $l) {
            if (strpos($l, 'OS=') === 0) $info['os'] = substr($l, 3);
            elseif (strpos($l, 'NODE=') === 0) $info['node'] = substr($l, 5);
            elseif (strpos($l, 'NGINX=') === 0) $info['nginx'] = trim(substr($l, 6));
            elseif (strpos($l, 'DISK=') === 0) $info['disk'] = substr($l, 5);
            elseif (strpos($l, 'SITE=') === 0) { [$n, $sn] = array_pad(explode('|', substr($l, 5), 2), 2, ''); $sites[$n] = trim($sn); }
            elseif (strpos($l, 'GAME=') === 0) {
                [$slug, $json] = array_pad(explode('|', substr($l, 5), 2), 2, '');
                $meta = json_decode($json, true) ?: [];
                $info['games'][] = ['slug' => $slug, 'name' => (string) ($meta['name'] ?? $slug), 'generatedAt' => (string) ($meta['generatedAt'] ?? '')];
            }
        }
        foreach ($info['games'] as &$g) {
            $g['enabled'] = isset($sites[$g['slug']]);
            $g['serverName'] = $sites[$g['slug']] ?? '';
        }
        unset($g);
        if (!$info['nginx'] || stripos($info['nginx'], 'not found') !== false) $info['nginx'] = '';
        done(['server' => $info]);
    }

    case 'deploy': {
        $slug = (string) ($input['slug'] ?? '');
        $domain = strtolower(trim((string) ($input['domain'] ?? '')));
        $email = trim((string) ($input['email'] ?? ''));
        if ($cfg['host'] === '' || !is_file(keyFile())) fail('Hubungkan server dulu.');
        if (!validSlug($slug)) fail('Build tidak valid.');
        $buildDir = $buildsRoot . DIRECTORY_SEPARATOR . $slug;
        if (!is_file($buildDir . DIRECTORY_SEPARATOR . BUILD_MARKER)) fail('Build tidak ditemukan. Generate Game dulu.');
        if (!validDomain($domain)) fail('Domain tidak valid.');
        if (!validEmail($email)) fail('Email tidak valid.');
        if ($email !== '' && $domain === '') fail('Email HTTPS hanya dipakai bersama domain.');
        $meta = json_decode((string) file_get_contents($buildDir . DIRECTORY_SEPARATOR . BUILD_MARKER), true) ?: [];

        startStream();
        $target = $cfg['user'] . '@' . $cfg['host'];
        $tmp = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'pandora-deploy-' . $slug . '-' . bin2hex(random_bytes(3)) . '.tar.gz';
        $remoteTar = '/tmp/pandora-' . $slug . '.tar.gz';
        $remoteInstall = '/tmp/pandora-' . $slug . '-install.sh';
        $work = '/tmp/pandora-deploy-' . $slug;
        $tail = [];
        $collect = function ($l) use (&$tail) { $tail[] = $l; if (count($tail) > 40) array_shift($tail); logLine($l); };
        $cleanup = function () use ($tmp) { if (is_file($tmp)) @unlink($tmp); };

        progress(0.04, 'Memeriksa koneksi ke ' . $cfg['host']);
        $lines = [];
        if (ssh($cfg, 'if sudo -n true 2>/dev/null; then echo SUDO_OK; else echo SUDO_NO; fi', function ($l) use (&$lines) { $lines[] = $l; }) !== 0) {
            fail(explainSsh($lines));
        }
        if (!in_array('SUDO_OK', $lines, true)) fail('User ' . $cfg['user'] . ' tidak bisa sudo tanpa password. Pakai user dengan sudo tanpa password (contoh: ubuntu di VPS Tencent) atau root.');

        progress(0.12, 'Mengemas build ' . ($meta['name'] ?? $slug));
        // bsdtar macOS menyisipkan file ._* dan atribut Mac ke arsip; matikan agar tidak ikut terpasang di server
        $tarOpts = [];
        if (PHP_OS_FAMILY === 'Darwin') { putenv('COPYFILE_DISABLE=1'); $tarOpts = ['--no-xattrs']; }
        if (run(array_merge([tool('tar')], $tarOpts, ['-czf', $tmp, '-C', $buildsRoot, $slug]), $collect) !== 0 || !is_file($tmp)) { $cleanup(); fail('Gagal mengemas build.'); }
        $mb = round(filesize($tmp) / 1048576, 1);

        progress(0.2, 'Mengunggah ' . $mb . ' MB ke server');
        $scp = array_merge([tool('scp')], sshOpts($cfg), ['-P', (string) $cfg['port'], '-q', $tmp, $root . DIRECTORY_SEPARATOR . 'runtime' . DIRECTORY_SEPARATOR . 'deploy' . DIRECTORY_SEPARATOR . 'install-vps.sh', $target . ':/tmp/']);
        // scp ke folder: nama file tetap, lalu diganti nama di server
        if (run($scp, $collect) !== 0) { $cleanup(); fail('Unggah gagal. ' . explainSsh($tail)); }
        $cleanup();

        progress(0.55, 'Memasang di server (nginx, relay multiplayer)');
        $args = $domain !== '' ? ' ' . $domain . ($email !== '' ? ' ' . $email : '') : '';
        $remote = 'set -e; '
            . 'mv -f /tmp/' . basename($tmp) . ' ' . $remoteTar . '; mv -f /tmp/install-vps.sh ' . $remoteInstall . '; '
            . 'rm -rf ' . $work . '; mkdir -p ' . $work . '; tar -xzf ' . $remoteTar . ' -C ' . $work . '; '
            // skrip pemasang terbaru dari Studio (build lama mungkin membawa versi lama)
            . 'cp -f ' . $remoteInstall . ' ' . $work . '/' . $slug . '/deploy/install-vps.sh; '
            // checkout Windows (git core.autocrlf) bisa membawa CRLF: "set -e\r" membuat sh gagal ("Illegal option -")
            . 'find ' . $work . '/' . $slug . '/deploy -type f \( -name \'*.sh\' -o -name \'*.conf\' -o -name \'*.js\' \) -exec sed -i \'s/\r$//\' {} +; '
            . 'sudo -n env DEBIAN_FRONTEND=noninteractive sh ' . $work . '/' . $slug . '/deploy/install-vps.sh' . $args . ' 2>&1; '
            . 'rm -rf ' . $work . ' ' . $remoteTar . ' ' . $remoteInstall . '; echo PANDORA_DEPLOYED';
        $step = 0.55;
        $deployed = false;
        $code = ssh($cfg, $remote, function ($l) use (&$tail, &$step, &$deployed) {
            if ($l === 'PANDORA_DEPLOYED') { $deployed = true; return; }
            $tail[] = $l; if (count($tail) > 40) array_shift($tail);
            logLine($l);
            // gerakkan bar perlahan selama apt / nginx bekerja
            if ($step < 0.88) { $step += 0.006; progress($step, 'Memasang di server (nginx, relay multiplayer)'); }
        });
        if ($code !== 0 || !$deployed) {
            $errs = array_values(array_filter($tail, function ($l) { return preg_match('/error|gagal|failed|denied|E:/i', $l); }));
            fail('Pemasangan di server gagal. ' . implode(' | ', array_slice($errs ?: $tail, -3)));
        }

        $url = $domain !== '' ? (($email !== '' ? 'https://' : 'http://') . $domain . '/') : 'http://' . $cfg['host'] . '/';
        progress(0.92, 'Mengecek situs ' . $url);
        $ok = false; $httpCode = 0;
        for ($i = 0; $i < 4 && !$ok; $i++) {
            if ($i) sleep(2);
            $ctx = stream_context_create(['http' => ['timeout' => 8, 'ignore_errors' => true, 'header' => "Cache-Control: no-cache\r\n"], 'ssl' => ['verify_peer' => true]]);
            $body = @file_get_contents($url, false, $ctx);
            if (isset($http_response_header[0]) && preg_match('#\s(\d{3})\s#', $http_response_header[0], $m)) $httpCode = (int) $m[1];
            $ok = $httpCode === 200 && is_string($body) && stripos($body, '<html') !== false;
        }

        $cfg['lastDeploy'] = ['slug' => $slug, 'name' => (string) ($meta['name'] ?? $slug), 'generatedAt' => (string) ($meta['generatedAt'] ?? ''), 'at' => date('c'), 'url' => $url];
        saveConfig($cfg);
        progress(1, $ok ? 'Selesai' : 'Terpasang, tapi situs belum menjawab');
        done(['url' => $url, 'reachable' => $ok, 'httpCode' => $httpCode, 'sizeMB' => $mb,
            'note' => $ok ? '' : ($httpCode ? 'Server menjawab kode ' . $httpCode . '.' : 'Port 80 mungkin ditutup firewall VPS. Buka port 80 (dan 443 untuk HTTPS) di tab Firewall panel VPS.')]);
    }

    default:
        fail('Aksi tidak dikenal.');
}
