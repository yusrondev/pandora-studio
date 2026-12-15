<?php
/**
 * Pandora Editor - Standalone Game Exporter
 * POST { name, target? } membuat game mandiri di <folder induk project>/pandora-builds/<slug>/
 * berisi hanya kode gameplay, stage yang terhubung, serta karakter dan attachment yang dipakai.
 * target "apk" sekalian membungkus build web itu menjadi <slug>.apk (lihat android-build.php).
 */

header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Gunakan POST']);
    exit;
}

// Wajib JSON: halaman web lain tidak bisa memicu export tanpa lolos preflight CORS
if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
    http_response_code(415);
    echo json_encode(['success' => false, 'error' => 'Content-Type harus application/json']);
    exit;
}

set_time_limit(0);

const BUILD_MARKER = 'pandora-build.json';
// Akar build (/) berisi situs studio; game sendiri dibuka dari play/<slug>/
const GAME_PAGE_DIR = 'play';
const GAME_PAGE_BASE = '../../';

// Baris JSON dikirim bertahap selama proses; baris terakhir adalah hasilnya
function reportProgress($value, $label) {
    global $progressStreaming, $progressRange;
    // Saat target APK, build web hanya mengisi sebagian bar; sisanya untuk Gradle
    if ($progressRange) $value = $progressRange[0] + $value * ($progressRange[1] - $progressRange[0]);
    if (!$progressStreaming) {
        $progressStreaming = true;
        ini_set('zlib.output_compression', '0');
        ini_set('display_errors', '0');
        header('Content-Type: application/x-ndjson; charset=utf-8');
        header('X-Accel-Buffering: no');
        header('Cache-Control: no-cache');
        while (ob_get_level() > 0) ob_end_flush();
    }
    echo json_encode(['progress' => $value, 'label' => $label], JSON_UNESCAPED_UNICODE) . "\n";
    flush();
}

function fail($message, $code = 500) {
    global $progressStreaming;
    if (!$progressStreaming) http_response_code($code);
    echo json_encode(['success' => false, 'error' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}

function slugify($name) {
    $slug = strtolower(trim(preg_replace('/[^a-zA-Z0-9]+/', '-', $name), '-'));
    return $slug !== '' ? $slug : 'pandora-game';
}

function removeTree($dir) {
    foreach (scandir($dir) as $item) {
        if ($item === '.' || $item === '..') continue;
        $path = $dir . DIRECTORY_SEPARATOR . $item;
        if (is_dir($path) && !is_link($path)) {
            removeTree($path);
        } else {
            unlink($path);
        }
    }
    rmdir($dir);
}

function copyTree($src, $dest, $skip = []) {
    if (!is_dir($dest)) mkdir($dest, 0777, true);
    foreach (scandir($src) as $item) {
        if ($item === '.' || $item === '..' || in_array($item, $skip, true)) continue;
        $from = $src . DIRECTORY_SEPARATOR . $item;
        $to = $dest . DIRECTORY_SEPARATOR . $item;
        if (is_dir($from)) {
            copyTree($from, $to, $skip);
        } elseif (!copy($from, $to)) {
            fail('Gagal menyalin ' . $from);
        }
    }
}

function treeStats($dir) {
    $count = 0;
    $bytes = 0;
    $iter = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS));
    foreach ($iter as $file) {
        if ($file->isFile()) {
            $count++;
            $bytes += $file->getSize();
        }
    }
    return [$count, $bytes];
}

// heroes.php mencetak manifest ke output; ditangkap agar tidak ada logika pemindaian ganda
function buildHeroManifest($projectRoot) {
    ob_start();
    include $projectRoot . '/api/heroes.php';
    $data = json_decode((string) ob_get_clean(), true);
    header_remove('Access-Control-Allow-Origin');
    header_remove('Access-Control-Allow-Methods');
    header_remove('Access-Control-Allow-Headers');
    return is_array($data) ? $data : null;
}

/** Scene cinematic ikut ke build jika ada trigger atau musuh yang memutarnya saat mati. */
function stageUsesCinematic($data) {
    if (!empty($data['triggers'])) return true;
    foreach ((array) ($data['foxes'] ?? []) as $fox) {
        if (($fox['deathMode'] ?? '') === 'scene') return true;
    }
    return false;
}

/** Salin daftar file relatif dari project ke build. */
function copyFiles($root, $dest, $files) {
    foreach ($files as $rel) {
        $from = $root . '/' . $rel;
        if (!is_file($from)) fail('File runtime tidak ditemukan: ' . $rel);
        $to = $dest . '/' . $rel;
        if (!is_dir(dirname($to))) mkdir(dirname($to), 0777, true);
        copy($from, $to);
    }
}

/** Potongan index.html dari penanda $start sampai sebelum penanda $end dibuang. */
function cutBlock($html, $start, $end) {
    $a = strpos($html, $start);
    $b = $a === false ? false : strpos($html, $end, $a);
    if ($b === false) fail("Penanda HTML tidak ditemukan: {$start}");
    return substr($html, 0, $a) . substr($html, $b);
}

/** Isi folder/file relatif di build dienkripsi ke data/p/ lalu file aslinya dihapus. */
function sealPaths($dest, $paths, $master, $packDir, $from, $to) {
    $nameKey = bin2hex(hash('sha256', $master . 'n', true));
    if (!is_dir($dest . '/' . $packDir)) mkdir($dest . '/' . $packDir, 0777, true);
    $total = 0;
    foreach ($paths as $rel) {
        $full = $dest . '/' . $rel;
        $total += is_file($full) ? 1 : (is_dir($full) ? treeStats($full)[0] : 0);
    }
    $done = 0;
    $tick = function () use (&$done, $total, $from, $to) {
        $done++;
        reportProgress($from + ($to - $from) * $done / max(1, $total), "Mengenkripsi aset ({$done}/{$total})");
    };
    foreach ($paths as $rel) {
        $full = $dest . '/' . $rel;
        if (is_file($full)) {
            sealFile($dest, $rel, $master, $nameKey, $packDir);
            $tick();
            continue;
        }
        if (!is_dir($full)) continue;
        $iter = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($full, FilesystemIterator::SKIP_DOTS));
        foreach (iterator_to_array($iter) as $file) {
            if ($file->isFile()) {
                sealFile($dest, str_replace('\\', '/', substr($file->getPathname(), strlen($dest) + 1)), $master, $nameKey, $packDir);
                $tick();
            }
        }
        removeTree($full);
    }
}

function sealFile($dest, $rel, $master, $nameKey, $packDir) {
    $full = $dest . '/' . $rel;
    $iv = random_bytes(12);
    $tag = '';
    $plain = (string) file_get_contents($full);
    $packed = gzencode($plain, 6);
    $body = ($packed !== false && strlen($packed) < strlen($plain)) ? "\x01" . $packed : "\x00" . $plain;
    $sealed = openssl_encrypt($body, 'aes-256-gcm', $master, OPENSSL_RAW_DATA, $iv, $tag, '', 16);
    if ($sealed === false) fail('Gagal mengenkripsi ' . $rel);
    $name = substr(hash('sha256', $nameKey . '|' . $rel), 0, 32);
    file_put_contents($dest . '/' . $packDir . $name . '.bin', $iv . $sealed . $tag);
    if (is_file($full)) unlink($full);
}

/** Modul WebAssembly kecil yang menyusun rahasia build; nilainya tidak tersimpan utuh di dalam file. */
function buildKeyModule($secret, $salt) {
    $mask = random_bytes(32);
    $data = $mask;
    for ($i = 0; $i < 32; $i++) {
        $data .= chr(ord($secret[$i]) ^ ord($mask[$i]) ^ (($i * 167 + $salt) & 255));
    }
    $section = function ($id, $body) { return chr($id) . leb128(strlen($body)) . $body; };
    $code = "\x00"                                // tanpa variabel lokal
        . "\x20\x00\x2d\x00\x00"              // mem[i]
        . "\x20\x00\x2d\x00\x20\x73"          // ^ mem[i + 32]
        . "\x20\x00\x41" . sleb128(167) . "\x6c\x41" . sleb128($salt) . "\x6a\x73" // ^ (i * 167 + salt)
        . "\x41" . sleb128(255) . "\x71\x0b";    // & 255
    return "\x00asm\x01\x00\x00\x00"
        . $section(1, "\x01\x60\x01\x7f\x01\x7f")
        . $section(3, "\x01\x00")
        . $section(5, "\x01\x00\x01")
        . $section(7, "\x01\x01k\x00\x00")
        . $section(10, "\x01" . leb128(strlen($code)) . $code)
        . $section(11, "\x01\x00\x41\x00\x0b" . leb128(strlen($data)) . $data);
}

function leb128($value) {
    $out = '';
    do {
        $byte = $value & 0x7f;
        $value >>= 7;
        if ($value !== 0) $byte |= 0x80;
        $out .= chr($byte);
    } while ($value !== 0);
    return $out;
}

function sleb128($value) {
    $out = '';
    while (true) {
        $byte = $value & 0x7f;
        $value >>= 7;
        if (($value === 0 && !($byte & 0x40)) || ($value === -1 && ($byte & 0x40))) return $out . chr($byte);
        $out .= chr($byte | 0x80);
    }
}

/** Daftar domain dari project: 'https://Game.com/x, *.game.com' menjadi ['game.com', '*.game.com']. */
function parseAllowedDomains($text) {
    $hosts = [];
    foreach (preg_split('/[\s,]+/', (string) $text, -1, PREG_SPLIT_NO_EMPTY) as $entry) {
        $entry = strtolower(preg_replace('#^[a-z]+://#i', '', $entry));
        $host = preg_replace('#[:/].*$#', '', $entry);
        if ($host !== '') $hosts[$host] = true;
    }
    return array_keys($hosts);
}

/** Kunci utama dibungkus per domain, jadi di alamat lain kuncinya memang tidak bisa dibuka. */
function buildLocks($master, $secret, $hosts) {
    $hex = bin2hex($secret);
    $locks = [];
    foreach ($hosts ?: ['*'] as $host) {
        $pad = hash('sha256', $hex . '#' . $host, true);
        $locks[hash('sha256', $hex . '|' . $host)] = bin2hex($master ^ $pad);
    }
    return $locks;
}

/** Halaman game: hanya HUD gameplay dari index.html, tanpa toolbar, panel, dan timeline editor. */
function buildGameHtml($html, $gameName, $vaultFile, $vendorScripts, $scripts, $styles, $studioLogo = '', $gameLogo = '', $googleLogin = false) {
    $html = cutBlock($html, '<!-- TOP COMPACT TOOLBAR -->', '<!-- CRASH NITRO KART');
    $html = cutBlock($html, '<!-- MOBILE SIDEBAR OVERLAY BACKDROP -->', '<!-- MOBILE TOUCH CONTROLS');
    $html = cutBlock($html, '<!-- BOTTOM CINEMATIC', '</body>');

    if (!preg_match('#<body[^>]*>(.*)</body>#s', $html, $m)) fail('Body index.html tidak terbaca');
    $body = $m[1];

    // ?v= memastikan pemain mendapat skrip build terbaru setelah deploy ulang
    $version = date('YmdHis');
    $tags = [];
    foreach ($vendorScripts as $file) $tags[] = '<script src="vendor/' . $file . '?v=' . $version . '"></script>';
    foreach ($scripts as $file) $tags[] = '<script src="' . $file . '?v=' . $version . '"></script>';
    $links = array_map(function ($file) use ($version) {
        return '<link rel="stylesheet" href="' . $file . '?v=' . $version . '">';
    }, $styles);

    // Berlaku juga di hosting statis yang tidak bisa memasang header sendiri
    // Harus selaras dengan runtime/deploy/security-headers.conf: browser menerapkan keduanya sekaligus
    $gsi = $googleLogin ? ['script' => ' https://accounts.google.com/gsi/client', 'style' => ' https://accounts.google.com/gsi/style',
        'img' => ' https://*.googleusercontent.com', 'connect' => ' https://accounts.google.com/gsi/', 'frame' => ' frame-src https://accounts.google.com/gsi/;']
        : ['script' => '', 'style' => '', 'img' => '', 'connect' => '', 'frame' => ''];
    $policy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'{$gsi['script']}; style-src 'self' 'unsafe-inline'{$gsi['style']}; img-src 'self' data: blob:{$gsi['img']}; font-src 'self' data:; connect-src 'self' data: blob: ws: wss:{$gsi['connect']};{$gsi['frame']} worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'";

    return "<!DOCTYPE html>\n<html>\n<head>\n<meta charset=\"UTF-8\">\n"
        // Halaman game ada di play/<slug>/: semua alamat relatif (skrip, data, fetch, worker) tetap menunjuk akar build
        . '<base href="' . GAME_PAGE_BASE . '">' . "\n"
        . '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">' . "\n"
        . '<meta name="apple-mobile-web-app-capable" content="yes">' . "\n"
        . '<meta name="mobile-web-app-capable" content="yes">' . "\n"
        . '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">' . "\n"
        . '<meta name="theme-color" content="#000000">' . "\n"
        . '<link rel="manifest" href="manifest.json">' . "\n"
        . '<title>' . htmlspecialchars($gameName, ENT_QUOTES) . "</title>\n"
        . '<link rel="icon" href="data:,">' . "\n"
        . '<meta http-equiv="Content-Security-Policy" content="' . $policy . '">' . "\n"
        . '<script src="' . $vaultFile . '"></script>' . "\n"
        . implode("\n", $links) . "\n</head>\n<body class=\"pandora-game-runtime\">\n"
        . engineStateInputs() . gameBootOverlays($studioLogo, $gameLogo) . $body . "\n" . implode("\n", $tags) . "\n</body>\n</html>\n";
}

/**
 * Situs studio dari runtime/site: index.html (landing) di akar build, games/index.html (katalog), aset di site/.
 * Halaman situs statis (hanya site.js untuk menu HP); tombol Play mengarah ke $playDir (play/<slug>/).
 */
function writeStudioSite($root, $dest, $gameName, $slug, $playDir, $logoRel, $studioLogoRel = '') {
    $src = $root . '/runtime/site';
    $parts = [];
    if (preg_match_all('/^===([A-Z]+)===\R(.*?)(?=^===)/ms', (string) file_get_contents($src . '/partials.txt'), $m, PREG_SET_ORDER)) {
        foreach ($m as $block) $parts[$block[1]] = rtrim($block[2]);
    }
    if (!is_dir($dest . '/site')) mkdir($dest . '/site', 0777, true);
    copy($src . '/site.css', $dest . '/site/site.css');
    copy($src . '/favicon.svg', $dest . '/site/favicon.svg');
    copy($src . '/site.js', $dest . '/site/site.js');
    copy($src . '/brush-demo.js', $dest . '/site/brush-demo.js');
    // Screenshot in-game (Terania, tanpa HUD) untuk galeri kecil di landing & katalog
    if (is_dir($src . '/shots')) copyTree($src . '/shots', $dest . '/site/shots');

    $esc = function ($text) { return htmlspecialchars($text, ENT_QUOTES); };
    $logoTag = '<span class="logo-fallback">' . $esc($gameName) . '</span>';
    if ($logoRel !== '' && is_file($root . '/' . $logoRel)) {
        $logoName = $slug . '-logo.' . strtolower(pathinfo($logoRel, PATHINFO_EXTENSION));
        copy($root . '/' . $logoRel, $dest . '/site/' . $logoName);
        $size = @getimagesize($root . '/' . $logoRel);
        $dims = $size ? ' width="' . $size[0] . '" height="' . $size[1] . '"' : '';
        $logoTag = '<img src="{{ROOT}}site/' . $logoName . '"' . $dims . ' alt="' . $esc($gameName) . '" draggable="false">';
    }

    // Logo studio (project.json studioLogo) di navbar & footer; tanpa logo dipakai ikon SVG + teks
    $brandTag = ($parts['LOGO'] ?? '') . '<span class="wordmark">Pandora<b>Studio</b></span>';
    if ($studioLogoRel !== '' && is_file($root . '/' . $studioLogoRel)) {
        $studioName = 'studio-logo.' . strtolower(pathinfo($studioLogoRel, PATHINFO_EXTENSION));
        copy($root . '/' . $studioLogoRel, $dest . '/site/' . $studioName);
        $size = @getimagesize($root . '/' . $studioLogoRel);
        $dims = $size ? ' width="' . $size[0] . '" height="' . $size[1] . '"' : '';
        $brandTag = '<img class="brand-logo" src="{{ROOT}}site/' . $studioName . '"' . $dims . ' alt="PandoraStudio" draggable="false">';
    }

    $pages = ['index.html' => ['index.html', './'], 'games.html' => ['games/index.html', '../']];
    foreach ($pages as $from => [$to, $rootRel]) {
        $html = str_replace(['{{NAV}}', '{{FOOTER}}', '{{SHOTS}}'], [$parts['NAV'] ?? '', $parts['FOOTER'] ?? '', $parts['SHOTS'] ?? ''], (string) file_get_contents($src . '/' . $from));
        $html = str_replace(['{{BRAND}}', '{{LOGO}}', '{{GAME_LOGO}}'], [$brandTag, $parts['LOGO'] ?? '', $logoTag], $html);
        $html = str_replace(
            ['{{ROOT}}', '{{PLAY}}', '{{SLUG}}', '{{GAME}}', '{{YEAR}}', '{{V}}'],
            [$rootRel, $playDir, $esc($slug), $esc($gameName), date('Y'), date('YmdHis')],
            $html
        );
        if (!is_dir(dirname($dest . '/' . $to))) mkdir(dirname($dest . '/' . $to), 0777, true);
        if (file_put_contents($dest . '/' . $to, $html) === false) return false;
    }
    return true;
}

/**
 * manifest.json + ikon: membuat game bisa dipasang ke layar utama HP (PWA). Hanya di sana gestur Back
 * sampai ke game sambil tetap layar penuh; di tab browser, Back keluar dari fullscreen lebih dulu.
 */
function writeWebManifest($root, $dest, $gameName, $logoRel, $startUrl = './') {
    $icons = [];
    if (function_exists('imagecreatetruecolor')) {
        $logo = $logoRel !== '' && is_file($root . '/' . $logoRel) ? @imagecreatefromstring((string) file_get_contents($root . '/' . $logoRel)) : false;
        foreach ([192, 512] as $size) {
            $icon = imagecreatetruecolor($size, $size);
            imagefill($icon, 0, 0, imagecolorallocate($icon, 0, 0, 0));
            if ($logo) {
                // 80% tengah agar tidak terpotong ikon bulat
                $scale = $size * 0.8 / max(imagesx($logo), imagesy($logo));
                $w = (int) round(imagesx($logo) * $scale);
                $h = (int) round(imagesy($logo) * $scale);
                imagecopyresampled($icon, $logo, intdiv($size - $w, 2), intdiv($size - $h, 2), 0, 0, $w, $h, imagesx($logo), imagesy($logo));
            }
            imagepng($icon, $dest . '/icon-' . $size . '.png');
            $icons[] = ['src' => 'icon-' . $size . '.png', 'sizes' => $size . 'x' . $size, 'type' => 'image/png'];
        }
    }
    file_put_contents($dest . '/manifest.json', json_encode([
        'name' => $gameName,
        'short_name' => $gameName,
        'start_url' => $startUrl,
        'scope' => './',
        'display' => 'fullscreen',
        'orientation' => 'landscape',
        'background_color' => '#000000',
        'theme_color' => '#000000',
        'icons' => $icons
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
}

/** Sudah ada sejak baris pertama HTML agar canvas kosong tidak pernah sempat terlihat. */
function gameBootOverlays($studioLogo = '', $gameLogo = '') {
    // Splash: logo studio lalu logo game, kemudian memudar bersilang ke layar utama
    $game = $gameLogo !== '' ? '<img class="splash-game" src="' . htmlspecialchars($gameLogo, ENT_QUOTES) . '" alt="" draggable="false">' : '';
    $splash = $studioLogo !== ''
        ? '<div id="game-splash" class="has-logo' . ($game !== '' ? ' has-game-logo' : '') . '"><img class="splash-studio" src="' . htmlspecialchars($studioLogo, ENT_QUOTES) . '" alt="Pandora Studio" draggable="false">' . $game . '</div>'
        : '<div id="game-splash"><span>PANDORA STUDIO</span></div>';
    // Teks tunggu ditanam di HTML: tampil sebelum skrip selesai diunduh, supaya tidak terkesan macet
    if ($studioLogo !== '') $splash = substr($splash, 0, -strlen('</div>')) . '<div class="sp-wait">Menghubungkan<i>.</i><i>.</i><i>.</i></div></div>';
    return '<div id="game-cover"></div>' . "\n" . $splash . "\n";
}

/** Gambar di assets/ui sebagai data URL (logo judul & logo studio ikut tertanam, tanpa file terbuka). */
function uiImageDataUrl($root, $rel, &$warnings, $label) {
    $rel = (string) $rel;
    if ($rel === '') return '';
    $path = $root . '/' . $rel;
    $info = preg_match('#^assets/ui/[A-Za-z0-9_-]+\.(jpg|png|webp)$#', $rel) && is_file($path) ? @getimagesize($path) : false;
    if (!$info || !in_array($info['mime'] ?? '', ['image/jpeg', 'image/png', 'image/webp'], true)) {
        $warnings[] = $label . ' tidak ditemukan (' . $rel . ').';
        return '';
    }
    return 'data:' . $info['mime'] . ';base64,' . base64_encode((string) file_get_contents($path));
}

/** Kontrol tersembunyi yang dibaca engine sebagai state lingkungan (nilainya diisi dari stage). */
function engineStateInputs() {
    return <<<HTML
<div hidden>
<select id="select-sky-preset"><option value="day" selected>day</option><option value="sunset">sunset</option><option value="night">night</option></select>
<input type="range" id="slider-azimuth" min="0" max="360" value="300">
<input type="range" id="slider-elevation" min="5" max="85" value="45">
<span id="val-azimuth"></span><span id="val-elevation"></span>
<input type="range" id="slider-wind-speed" min="0" max="3" step="0.1" value="1">
<input type="range" id="slider-leaf-fall" min="0" max="3" step="0.2" value="1">
<select id="select-player-hero-folder"></select>
</div>

HTML;
}

$payload = json_decode((string) file_get_contents('php://input'), true);
$gameName = trim((string) ($payload['name'] ?? ''));
if ($gameName === '') fail('Nama game wajib diisi', 400);
$exportTarget = ($payload['target'] ?? 'web') === 'apk' ? 'apk' : 'web';

$root = realpath(__DIR__ . '/..');
if ($exportTarget === 'apk') {
    require __DIR__ . '/android-build.php';
    // Dicek sebelum build web agar pengguna tidak menunggu lama hanya untuk gagal di akhir
    $androidTools = findAndroidToolchain($root);
    if ($androidTools['missing']) fail(androidToolchainHint($androidTools['missing']), 400);
    $progressRange = [0, 0.4];
}
$vendorDir = $root . '/runtime/vendor';
if (!is_dir($vendorDir)) fail('Folder runtime/vendor tidak ditemukan');

reportProgress(0.02, 'Membaca stage');

// --- Stage ---
$project = json_decode((string) @file_get_contents($root . '/config/project.json'), true) ?: [];
// Map bisa 20+ MB per file. Saat perencanaan hanya bagian kecil yang disimpan (portal, objek impor,
// karakter, musuh, trigger, aktor cinematic); isi lengkap dibaca ulang satu per satu saat ditulis ke build.
ini_set('memory_limit', '1024M');
function loadStageData($file) {
    $data = json_decode((string) file_get_contents($file), true);
    return is_array($data) ? $data : null;
}
function stagePlanningData($data) {
    $lite = [];
    foreach (['id', 'name', 'character', 'playableCharacters', 'portals', 'importedObjects', 'foxes', 'triggers'] as $key) {
        if (array_key_exists($key, $data)) $lite[$key] = $data[$key];
    }
    if (!empty($data['cinematic']['scenes'])) {
        $lite['cinematic'] = ['scenes' => array_map(function ($scene) {
            return ['isFoxEnabled' => !empty($scene['isFoxEnabled']), 'foxes' => array_map(function ($actor) {
                return ['species' => $actor['species'] ?? null];
            }, (array) ($scene['foxes'] ?? []))];
        }, (array) $data['cinematic']['scenes'])];
    }
    return $lite;
}
$stages = [];
foreach (glob($root . '/maps/*.json') as $file) {
    $data = loadStageData($file);
    if (is_array($data)) {
        $id = $data['id'] ?? basename($file, '.json');
        $stages[$id] = ['id' => $id, 'name' => $data['name'] ?? $id, 'file' => $file, 'data' => stagePlanningData($data),
            'size' => (float) ($data['environment']['canvasSize'] ?? 80)];
    }
    unset($data);
}
if (!$stages) fail('Belum ada stage tersimpan', 400);

$startStageId = $project['startStageId'] ?? '';
if (!isset($stages[$startStageId])) {
    $listed = array_values(array_filter((array) ($project['stageOrder'] ?? []), function ($id) use ($stages) {
        return isset($stages[$id]);
    }));
    $startStageId = $listed[0] ?? array_key_first($stages);
}

// Stage yang ikut ke game: stage awal + stage yang dicentang sebagai pilihan map di panel Project,
// ditambah semua stage yang bisa dicapai dari keduanya lewat portal
$playable = [$startStageId];
foreach ((array) ($project['playableStages'] ?? []) as $pid) {
    $pid = (string) $pid;
    if (isset($stages[$pid]) && !in_array($pid, $playable, true)) $playable[] = $pid;
}
// urutan pilihan mengikuti urutan stage di panel Project
$rankOf = array_flip(array_values(array_map('strval', (array) ($project['stageOrder'] ?? []))));
usort($playable, function ($a, $b) use ($rankOf, $startStageId) {
    if ($a === $startStageId) return -1;
    if ($b === $startStageId) return 1;
    return ($rankOf[$a] ?? 999) <=> ($rankOf[$b] ?? 999);
});
$order = $playable;
for ($i = 0; $i < count($order); $i++) {
    foreach ((array) ($stages[$order[$i]]['data']['portals'] ?? []) as $portal) {
        $target = $portal['targetStageId'] ?? '';
        if (isset($stages[$target]) && !in_array($target, $order, true)) $order[] = $target;
    }
}
$skippedStages = array_diff(array_keys($stages), $order);
$allStages = $stages;
$stages = array_intersect_key($stages, array_flip($order));

$warnings = [];
$importedModelFiles = [];
foreach ($skippedStages as $id) {
    $warnings[] = "Stage {$allStages[$id]['name']} tidak ikut karena tidak terhubung portal dari stage awal. Centang stage ini di panel Project agar muncul sebagai pilihan map.";
}
foreach ($stages as $stage) {
    foreach ((array) ($stage['data']['portals'] ?? []) as $portal) {
        $target = $portal['targetStageId'] ?? '';
        if ($target === '') {
            $warnings[] = "Portal '{$portal['name']}' di {$stage['name']} belum punya tujuan.";
        } elseif (!isset($allStages[$target])) {
            $warnings[] = "Portal '{$portal['name']}' di {$stage['name']} menuju stage yang tidak ada ({$target}).";
        }
    }
    $importedFiles = [];
    foreach ((array) ($stage['data']['importedObjects'] ?? []) as $object) {
        $file = (string) ($object['file'] ?? '');
        if (preg_match('#^assets/imported/[a-f0-9]+\.(glb|gltf)$#', $file) && is_file($root . '/' . $file)) {
            $importedModelFiles[$file] = true;
        } else {
            $warnings[] = "Objek GLB '{$object['name']}' di {$stage['name']} tidak ikut karena filenya belum tersimpan. Impor ulang file GLB-nya di Studio, lalu simpan stage.";
        }
    }
}

// --- Folder tujuan: selalu di luar project; hanya folder build milik exporter (atau folder kosong) yang boleh ditimpa ---
$buildsRoot = dirname($root) . DIRECTORY_SEPARATOR . 'pandora-builds';
$dest = $buildsRoot . DIRECTORY_SEPARATOR . slugify($gameName);
if (is_dir($dest)) {
    $entries = array_values(array_diff(scandir($dest) ?: [], ['.', '..']));
    if ($entries && !is_file($dest . DIRECTORY_SEPARATOR . BUILD_MARKER)) {
        fail("Folder {$dest} sudah ada dan bukan hasil Generate Game. Gunakan nama lain.", 409);
    }
    // Kosongkan isinya tanpa menghapus folder induknya agar tidak gagal di Windows saat folder sedang terbuka di Explorer
    foreach ($entries as $item) {
        $path = $dest . DIRECTORY_SEPARATOR . $item;
        if (is_dir($path) && !is_link($path)) removeTree($path);
        elseif (file_exists($path)) unlink($path);
    }
} elseif (!mkdir($dest, 0777, true)) {
    fail('Gagal membuat folder ' . $dest);
}

reportProgress(0.08, 'Menyiapkan karakter');

// --- Karakter yang dipakai ---
$manifest = buildHeroManifest($root);
if (!$manifest) fail('Gagal membaca daftar karakter');
$allManifestChars = (array) ($manifest['characters'] ?? []);
$usedCharacters = [];
foreach ($stages as $stage) {
    $defChar = $stage['data']['character'] ?? 'red';
    $usedCharacters[] = $defChar;
    foreach ((array) ($stage['data']['playableCharacters'] ?? []) as $pcId) {
        $pcId = trim((string) $pcId);
        if ($pcId !== '') $usedCharacters[] = $pcId;
    }
    foreach ((array) ($stage['data']['foxes'] ?? []) as $fox) {
        $species = $fox['species'] ?? 'foxtree';
        $usedCharacters[] = $species === 'enemy-foxtree' ? 'foxtree' : $species;
    }
    // Aktor cinematic hanya dihitung jika stage punya trigger yang memutarnya
    if (stageUsesCinematic($stage['data'])) {
        foreach ((array) ($stage['data']['cinematic']['scenes'] ?? []) as $cinScene) {
            if (empty($cinScene['isFoxEnabled'])) continue;
            foreach ((array) ($cinScene['foxes'] ?? []) as $actor) {
                if (!empty($actor['species'])) $usedCharacters[] = $actor['species'];
            }
        }
    }
}
$usedCharacters = array_values(array_unique($usedCharacters));
$manifest['characters'] = array_values(array_filter($allManifestChars, function ($c) use ($usedCharacters) {
    return in_array($c['id'], $usedCharacters, true);
}));
$bundled = array_column($manifest['characters'], 'id');

// Attachment hanya untuk karakter yang benar-benar dimainkan/tampil, bukan donor animasi semata
$attachmentOwners = $bundled;

// Acuan gerakan utama: hero/fisher/*. Bila ada karakter tanpa klip lengkap (mis. lucy hanya punya idle.fbx),
// ikutkan fisher sebagai donor animasi dan masukkan ke manifest agar PandoraHeroRegistry dapat memuat klipnya.
$fisherEntry = null;
foreach ($allManifestChars as $mc) {
    if (($mc['id'] ?? '') === 'fisher') { $fisherEntry = $mc; break; }
}
$fisherRefSlots = $fisherEntry ? array_keys((array) ($fisherEntry['slots'] ?? [])) : ['swimming', 'treadingWater', 'throwObject'];
$needFisherDonor = false;
foreach ($manifest['characters'] as $character) {
    if (($character['id'] ?? '') === 'fisher') continue;
    if (array_diff($fisherRefSlots, array_keys((array) ($character['slots'] ?? [])))) {
        $needFisherDonor = true;
        break;
    }
}
if ($needFisherDonor && $fisherEntry && !in_array('fisher', $bundled, true)) {
    $bundled[] = 'fisher';
    $manifest['characters'][] = $fisherEntry;
}

// Karakter tanpa animasi lokomosi/lompat lengkap juga meminjam klip dari hero/red (lihat fallbackSlots di fox-model.js)
$borrowedSlots = ['walk', 'run', 'jump'];
foreach ($manifest['characters'] as $character) {
    if (array_diff($borrowedSlots, array_keys((array) ($character['slots'] ?? []))) && !in_array('red', $bundled, true)) {
        $bundled[] = 'red';
    }
}
foreach (array_diff($usedCharacters, $bundled) as $missing) {
    $warnings[] = "Karakter {$missing} dipakai stage tetapi foldernya tidak ada di hero/.";
}

// --- Attachment milik karakter yang dipakai ---
$attachments = json_decode((string) @file_get_contents($root . '/config/attachments.json'), true) ?: ['characters' => []];
$attachments['characters'] = array_intersect_key((array) ($attachments['characters'] ?? []), array_flip($attachmentOwners));
$attachmentFiles = [];
array_walk_recursive($attachments['characters'], function ($value, $key) use (&$attachmentFiles) {
    if (is_string($value) && strpos($value, 'assets/attachments/') === 0) $attachmentFiles[$value] = true;
});
if (is_file($root . '/assets/attachments/wood-cook.glb')) $attachmentFiles['assets/attachments/wood-cook.glb'] = true;
// Model batu selalu ikut, jadi pemuat GLB selalu dibutuhkan
$hasAttachments = true;

// --- Engine: hanya file gameplay ---
$gameScripts = [
    'js/core/asset-cache.js', 'js/core/random.js', 'js/core/game-settings.js', 'js/core/scene.js', 'js/environment/map-fog.js', 'js/core/baked-shadow.js', 'js/core/ktx2-support.js', 'js/core/cinematic-shared.js', 'js/core/cinematic-player.js', 'js/core/imported-objects.js', 'js/core/imported-batcher.js', 'js/city-kit/city-kit-runtime.js', 'js/china-kit/china-kit-runtime.js', 'js/core/boss-kill-cam.js', 'js/core/post-fx.js', 'js/core/tone-grade.js', 'js/runtime/game-shim.js',
    'js/environment/sky.js', 'js/terrain/terrain.js', 'js/terrain/terra-paint.js', 'js/water/water-manager.js', 'js/environment/fog-manager.js', 'js/environment/weather.js',
    'js/trees/foliage-materials.js', 'js/trees/falling-leaves.js', 'js/trees/tree-generators.js', 'js/trees/reference-conifer.js', 'js/grass/grass.js',
    'js/rocks/rock-manager.js', 'js/terrain/terrain-shapes.js', 'js/roads/road-network.js', 'js/flowers/flower-manager.js', 'js/ferns/fern-manager.js', 'js/bushes/bush-manager.js',
    'js/butterflies/butterfly-manager.js', 'js/waterplants/water-plant-manager.js', 'js/birds/bird-manager.js', 'js/trees/tree-manager.js', 'js/character/play-state.js', 'js/environment/sun.js',
    'js/character/fox-sound.js', 'js/character/fox-species.js', 'js/character/fox-materials.js',
    'js/character/cloth-fabric.js', 'js/character/cloth-cape.js', 'js/character/attachment-system.js', 'js/character/hitbox-system.js', 'js/character/fox-model.js',
    'js/character/fox-stats.js', 'js/character/fox-physics.js', 'js/character/fox-spawner.js',
    'js/items/plasma-weapon.js', 'js/items/item-box-manager.js', 'js/items/item-system.js', 'js/character/fox-ai.js',
    'js/character/combat-hud.js', 'js/character/hit-feedback.js', 'js/character/soul-absorb.js', 'js/character/mobile-controls.js', 'js/character/player-spawn.js',
    'js/character/play-mode.js', 'js/character/backflip.js', 'js/character/dodge.js', 'js/character/pad-moves.js', 'js/character/rock-seat.js', 'js/character/barrier.js', 'js/character/ultimate-system.js', 'js/fishing/fishing-gear.js', 'js/fishing/rod-skins.js', 'js/fishing/rod-viewer.js', 'js/fishing/fishing-rig.js', 'js/fishing/fishing-thrash.js', 'js/fishing/fishing-system.js', 'js/fishing/fishing-wheel.js', 'js/fishing/fishing-inventory.js', 'js/fishing/fishing-showoff.js', 'js/audio/sfx-bank.js', 'js/core/shader-warmup.js', 'js/core/render-loop.js', 'js/forest/forest-core.js', 'js/forest/forest-kit.js', 'js/environment/portal-manager.js', 'js/environment/trigger-manager.js',
    'js/core/stage-loader.js', 'js/core/game-session.js', 'js/core/leave-guard.js', 'js/multiplayer/net-client.js', 'js/multiplayer/voice.js', 'js/core/account.js', 'js/multiplayer/remote-players.js', 'js/terrain/wet-footprints.js', 'js/multiplayer/map-preview.js', 'js/multiplayer/char-stage.js', 'js/multiplayer/map-picker.js', 'js/multiplayer/lobby.js', 'js/multiplayer/challenge.js', 'js/multiplayer/minimap.js', 'js/multiplayer/resume.js', 'js/runtime/splash-preload.js', 'js/runtime/account-ui.js', 'js/runtime/title-screen.js', 'js/runtime/game-runtime.js'
];
$gameStyles = ['css/base.css', 'css/icons.css', 'css/play-hud.css', 'css/items.css', 'css/cinematic-fx.css', 'css/settings-panel.css', 'css/mobile-controls.css', 'css/fishing.css', 'css/rod-skins.css', 'css/game-session.css', 'css/multiplayer.css', 'css/game-runtime.css', 'css/title-screen.css', 'css/hub-account.css', 'css/challenge.css', 'css/theme-wood.css', 'css/ui-clean.css'];
$vendorScripts = ['three.min.js', 'OrbitControls.js', 'fflate.min.js', 'FBXLoader.js', 'SkeletonUtils.js', 'gsap.min.js'];
if ($hasAttachments) {
    array_splice($vendorScripts, 2, 0, ['GLTFLoader.js', 'KTX2Loader.js', 'DRACOLoader.js', 'meshopt_decoder.js', 'meshopt_simplifier.js']);
}

reportProgress(0.12, 'Menyalin engine dan aset');
copyFiles($root, $dest, $gameStyles);
foreach ($vendorScripts as $file) {
    if (!is_file($vendorDir . '/' . $file)) fail('Vendor runtime tidak lengkap: ' . $file);
    if (!is_dir($dest . '/vendor')) mkdir($dest . '/vendor', 0777, true);
    copy($vendorDir . '/' . $file, $dest . '/vendor/' . $file);
}
if ($hasAttachments) {
    copyTree($vendorDir . '/draco', $dest . '/vendor/draco');
    // Transcoder Basis untuk tekstur KTX2 (dimuat KTX2Loader di worker)
    copyTree($vendorDir . '/basis', $dest . '/vendor/basis');
}
copyTree($root . '/runtime/fonts', $dest . '/runtime/fonts');
copyTree($root . '/runtime/deploy', $dest . '/deploy');
// Relay multiplayer dijalankan install-vps.sh sebagai layanan, atau manual: node deploy/multiplayer-server.js
copy($root . '/runtime/multiplayer/server.js', $dest . '/deploy/multiplayer-server.js');
// Client ID login Google juga dibaca relay (memeriksa token pemain)
$googleClientId = preg_match('#^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$#', (string) ($project['googleClientId'] ?? '')) ? (string) $project['googleClientId'] : '';
file_put_contents($dest . '/deploy/account.json', json_encode(['googleClientId' => $googleClientId], JSON_UNESCAPED_SLASHES));
// Halaman privasi (diminta Google saat login Google dipublikasikan)
copy($root . '/runtime/privacy.html', $dest . '/privacy.html');
copy($root . '/runtime/deploy/Deploy-ke-VPS.bat', $dest . '/Deploy-ke-VPS.bat');
copy($root . '/runtime/launcher/Play.bat', $dest . '/Play.bat');
copy($root . '/runtime/launcher/play-server.ps1', $dest . '/play-server.ps1');
copy($root . '/runtime/launcher/play.sh', $dest . '/play.sh');

// --- Data game ---
mkdir($dest . '/data/maps', 0777, true);
$usesForestKit = false;
$forestKitFiles = [];
foreach ($stages as $id => $stage) {
    $data = loadStageData($stage['file']);
    if (!is_array($data)) fail('Gagal membaca stage ' . $stage['name']);
    unset($data['meta']);
    $data['importedObjects'] = array_values(array_filter((array) ($data['importedObjects'] ?? []), function ($object) use ($importedModelFiles) {
        return isset($importedModelFiles[$object['file'] ?? '']);
    }));
    // Forest Kit: aset scan hutan ikut build hanya bila ada stage yang memakainya
    if (!empty($data['forestKit'])) {
        $usesForestKit = true;
        foreach ((array) ($data['forestKit']['style']['textures'] ?? []) as $texUrl) {
            if (is_string($texUrl) && preg_match('#^assets/textures/forest/custom/[a-z]+-[a-f0-9]+\.(jpg|jpeg|png|webp)$#', $texUrl) && is_file($root . '/' . $texUrl)) $forestKitFiles[$texUrl] = true;
        }
    }
    if (!stageUsesCinematic($data)) {
        unset($data['cinematic']);
    } elseif (!empty($data['cinematic']['scenes'])) {
        foreach ($data['cinematic']['scenes'] as &$cinScene) unset($cinScene['treesSnapshot']);
        unset($cinScene);
    }
    // Bayangan statis dipanggang Studio saat stage disimpan (js/core/baked-shadow.js). Tanpa data itu game
    // memanggangnya sekali saat stage dimuat (loading lebih lama).
    if (empty($data['bakedShadow']['data'])) {
        $warnings[] = "Stage {$stage['name']} belum punya bayangan panggang. Buka stage ini di Studio lalu simpan ulang supaya game tidak menghitungnya saat loading.";
    }
    // Urutan acak membuat preset rendah cukup menggambar sebagian awal rumput dan tetap merata
    if (!empty($data['activeGrass'])) shuffle($data['activeGrass']);
    file_put_contents($dest . '/data/maps/' . $id . '.json', json_encode($data, JSON_UNESCAPED_UNICODE));
    unset($data);
}
// Background layar judul: ditanam sebagai data URL di data/project.json (ikut terenkripsi, tanpa file gambar terbuka)
$titleBackground = '';
$titleBgFile = (string) ($project['titleBackground'] ?? '');
if ($titleBgFile !== '') {
    $titleBgPath = $root . '/' . $titleBgFile;
    $titleBgInfo = preg_match('#^assets/ui/title-background\.(jpg|png|webp)$#', $titleBgFile) && is_file($titleBgPath) ? @getimagesize($titleBgPath) : false;
    if ($titleBgInfo && in_array($titleBgInfo['mime'] ?? '', ['image/jpeg', 'image/png', 'image/webp'], true)) {
        $titleBackground = 'data:' . $titleBgInfo['mime'] . ';base64,' . base64_encode((string) file_get_contents($titleBgPath));
    } else {
        $warnings[] = 'Background layar judul tidak ditemukan. Import ulang gambarnya di panel Project.';
    }
}
$titleLogoFile = (string) ($project['titleLogo'] ?? '');
$studioLogoFile = (string) ($project['studioLogo'] ?? '');
if ($studioLogoFile === '' && is_file($root . '/assets/ui/studio-logo.webp')) {
    $studioLogoFile = 'assets/ui/studio-logo.webp';
}
if ($titleLogoFile === '') {
    $slugLogo = 'assets/ui/' . slugify($gameName) . '-logo.webp';
    if (is_file($root . '/' . $slugLogo)) $titleLogoFile = $slugLogo;
}
$titleLogo = uiImageDataUrl($root, $titleLogoFile, $warnings, 'Logo judul');
$studioLogo = uiImageDataUrl($root, $studioLogoFile, $warnings, 'Logo studio');
$charNames = [];
foreach ((array) ($manifest['characters'] ?? []) as $mc) {
    if (!empty($mc['id'])) $charNames[$mc['id']] = $mc['name'] ?? $mc['id'];
}
file_put_contents($dest . '/data/project.json', json_encode([
    'name' => $gameName,
    'titleTheme' => in_array($project['titleTheme'] ?? '', ['classic', 'wood'], true) ? $project['titleTheme'] : 'classic',
    'googleClientId' => $googleClientId,
    'titleLogo' => $titleLogo,
    'titleBackground' => $titleBackground,
    'titleBackgroundDim' => max(0, min(90, (int) ($project['titleBackgroundDim'] ?? 45))),
    'titleBackgroundPos' => (string) ($project['titleBackgroundPos'] ?? 'center'),
    'startStageId' => $startStageId,
    'playableStages' => $playable,
    'fisherDonor' => in_array('fisher', $bundled, true) ? 'fisher' : null,
    'animationDonor' => in_array('red', $bundled, true) ? 'red' : null,
    'characterNames' => $charNames,
    'stages' => array_map(function ($id) use ($stages, $root) {
        $data = $stages[$id]['data'];
        $defChar = $data['character'] ?? 'red';
        $stageChars = [$defChar];
        foreach ((array) ($data['playableCharacters'] ?? []) as $pcId) {
            $pcId = trim((string) $pcId);
            if ($pcId !== '' && !in_array($pcId, $stageChars, true)) $stageChars[] = $pcId;
        }
        $enemies = [];
        foreach ((array) ($data['foxes'] ?? []) as $fox) {
            $species = $fox['species'] ?? 'foxtree';
            $enemies[] = $species === 'enemy-foxtree' ? 'foxtree' : $species;
        }
        if (stageUsesCinematic($data)) {
            foreach ((array) ($data['cinematic']['scenes'] ?? []) as $cinScene) {
                if (empty($cinScene['isFoxEnabled'])) continue;
                foreach ((array) ($cinScene['foxes'] ?? []) as $actor) {
                    if (!empty($actor['species'])) $enemies[] = $actor['species'];
                }
            }
        }
        return [
            'id' => $id,
            'name' => $stages[$id]['name'],
            'player' => $defChar,
            'characters' => $stageChars,
            'others' => array_values(array_unique($enemies)),
            // layar Pilih Map: ukuran map (m) + screenshot preview dari Studio (data URL) bila ada
            'size' => $stages[$id]['size'],
            'preview' => is_file($root . '/assets/map-previews/' . $id . '.jpg')
                ? 'data:image/jpeg;base64,' . base64_encode((string) file_get_contents($root . '/assets/map-previews/' . $id . '.jpg'))
                : ''
        ];
    }, $order)
], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

mkdir($dest . '/config', 0777, true);
file_put_contents($dest . '/config/heroes.json', json_encode($manifest, JSON_UNESCAPED_UNICODE));
file_put_contents($dest . '/config/attachments.json', json_encode($attachments, JSON_UNESCAPED_UNICODE));
if (is_file($root . '/config/hitboxes.json')) copy($root . '/config/hitboxes.json', $dest . '/config/hitboxes.json');

copyTree($root . '/hero/general', $dest . '/hero/general');
copyTree($root . '/assets/rocks', $dest . '/assets/rocks');
if ($usesForestKit) {
    foreach (glob($root . '/assets/textures/forest/*.{jpg,txt}', GLOB_BRACE) as $forestFile) copyFiles($root, $dest, ['assets/textures/forest/' . basename($forestFile)]);
    copyTree($root . '/assets/models/forest', $dest . '/assets/models/forest');
    copyFiles($root, $dest, array_keys($forestKitFiles));
}
if (is_dir($root . '/assets/sfx')) copyTree($root . '/assets/sfx', $dest . '/assets/sfx'); // suara rekaman (bank SFX)
copyFiles($root, $dest, ['hero/red-mature/backflip.fbx']);
foreach ($bundled as $id) {
    copyTree($root . '/hero/' . $id, $dest . '/hero/' . $id);
}
copyFiles($root, $dest, array_keys($importedModelFiles));
foreach (array_keys($attachmentFiles) as $rel) {
    $from = $root . '/' . $rel;
    if (is_file($from)) {
        copyFiles($root, $dest, [$rel]);
    } else {
        $warnings[] = "Attachment {$rel} tidak ditemukan.";
    }
}

$slugForReadme = slugify($gameName);
file_put_contents($dest . '/README.txt', str_replace("\n", "\r\n", <<<TXT
{$gameName}

MAIN DI KOMPUTER INI
  Windows    : klik dua kali Play.bat
  macOS/Linux: jalankan ./play.sh
  Dengan Node.js (nodejs.org) terpasang, launcher juga menjalankan relay multiplayer.
  Tanpa Node.js game tetap jalan, tetapi "Main Online" tidak tersedia.

ALAMAT
  /                  situs PandoraStudio (landing)
  /games/            katalog game
  /play/{$slugForReadme}/    game {$gameName} (dibuka dari tombol Play)

KREDIT ASET
  Model batu: "Free Pack - Rocks Stylized" oleh PolyOne Studio (sketchfab.com/polyone), CC-BY-4.0.

PERLINDUNGAN
  Aset terenkripsi dan hanya dibuka oleh game ini. Jangan bagikan folder deploy/
  karena berisi rahasia tanda tangan URL. Hosting selain deploy VPS di bawah tidak
  memeriksa tanda tangan URL dan tidak memasang header keamanan.

DEPLOY KE VPS (Ubuntu/Debian)
  Dari Windows, klik dua kali Deploy-ke-VPS.bat lalu masukkan alamat VPS, atau:
    Deploy-ke-VPS.bat root@ip-server
    Deploy-ke-VPS.bat root@ip-server namadomain.com email@anda.com    (dengan HTTPS)

  Sudah ada folder ini di server? Jalankan:
    sudo sh deploy/install-vps.sh namadomain.com email@anda.com

  Hosting statis lain: unggah seluruh isi folder ini.

MAIN ONLINE LEWAT TUNNEL (satu tunnel cukup)
  1. Jalankan Play.bat (butuh Node.js). Game dan relay multiplayer berjalan di satu port.
  2. Di terminal lain (port tertulis di jendela Play.bat):
       cloudflared tunnel --url http://localhost:8765
     atau
       ngrok http 8765
  3. Bagikan alamat https dari tunnel. Teman cukup membukanya di browser, tekan
     "Main Online", lalu masuk room dengan kode dari host.
  Hanya komputer host yang butuh Node.js dan tunnel. Folder deploy/ dan file launcher
  tidak dikirim lewat tunnel.

TXT
));
file_put_contents($dest . '/' . BUILD_MARKER, json_encode([
    'name' => $gameName,
    'generatedAt' => date('c'),
    'stageCount' => count($stages)
], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));

// --- Perlindungan: aset terenkripsi, kunci per domain, engine diminifikasi, pemuat diobfuscate ---
$buildId = bin2hex(random_bytes(8));
$master = random_bytes(32);
$secret = random_bytes(32);
$linkSecret = bin2hex(random_bytes(24));
$packDir = 'data/p/';
$keyFile = 'data/' . bin2hex(random_bytes(6)) . '.bin';

$allowedHosts = parseAllowedDomains($project['allowedDomains'] ?? '');
// APK menyajikan game dari host WebView sendiri; tanpa kunci untuk host ini game menolak berjalan
if ($exportTarget === 'apk' && $allowedHosts && !in_array(ANDROID_WEBVIEW_HOST, $allowedHosts, true)) {
    $allowedHosts[] = ANDROID_WEBVIEW_HOST;
}
reportProgress(0.25, 'Memanggang animasi');
// Animasi dipanggang lebih dulu, karena setelah terenkripsi file tidak bisa diolah lagi
$bakeOutput = [];
$bakeStatus = 1;
if (is_file($root . '/tools/protect/node_modules/three/package.json')) {
    exec('node ' . escapeshellarg($root . '/tools/protect/bake-clips.js') . ' ' . escapeshellarg($dest . '/hero') . ' ' . escapeshellarg($vendorDir) . ' 2>&1', $bakeOutput, $bakeStatus);
}
if ($bakeStatus !== 0) {
    $warnings[] = 'Pemanggangan animasi gagal, jadi ukuran game dan waktu muatnya lebih besar. ' . implode(' ', array_slice($bakeOutput, 0, 2));
} else {
    $bakeResult = json_decode((string) end($bakeOutput), true) ?: [];
    foreach ((array) ($bakeResult['failed'] ?? []) as $failedClip) $warnings[] = 'Animasi tidak dipanggang: ' . $failedClip;
}

// Tekstur tertanam di model hero (idle.fbx) dikeluarkan menjadi KTX2; runtime memasangnya lewat PandoraKTX2
reportProgress(0.4, 'Mengompres tekstur karakter');
$heroTextureResult = null;
if (is_dir($dest . '/hero') && is_file($root . '/tools/protect/node_modules/sharp/package.json')) {
    $heroTextureOutput = [];
    $heroTextureStatus = 1;
    exec('node ' . escapeshellarg($root . '/tools/protect/compress-hero-textures.js') . ' ' . escapeshellarg($dest) . ' 2>&1', $heroTextureOutput, $heroTextureStatus);
    $heroTextureResult = $heroTextureStatus === 0 ? json_decode((string) end($heroTextureOutput), true) : null;
    if (!$heroTextureResult) {
        $warnings[] = 'Tekstur karakter gagal dikompres, jadi memori GPU lebih besar. ' . implode(' ', array_slice($heroTextureOutput, 0, 2));
    } else {
        foreach ((array) $heroTextureResult['failed'] as $failedTexture) $warnings[] = 'Tekstur karakter tidak dikompres: ' . $failedTexture;
    }
}

reportProgress(0.45, 'Mengoptimalkan attachment');
if (is_dir($dest . '/assets/attachments') && is_file($root . '/tools/protect/node_modules/sharp/package.json')) {
    $optimizeOutput = [];
    $optimizeStatus = 1;
    exec('node ' . escapeshellarg($root . '/tools/protect/optimize-attachments.js') . ' ' . escapeshellarg($dest . '/assets/attachments') . ' 2>&1', $optimizeOutput, $optimizeStatus);
    $optimizeResult = $optimizeStatus === 0 ? json_decode((string) end($optimizeOutput), true) : null;
    if (!$optimizeResult) {
        $warnings[] = 'Attachment gagal dioptimalkan, jadi waktu muat lebih lama. ' . implode(' ', array_slice($optimizeOutput, 0, 2));
    } else {
        foreach ((array) $optimizeResult['failed'] as $failedModel) $warnings[] = 'Attachment tidak dioptimalkan: ' . $failedModel;
    }
}
// Objek stage dilihat dari dekat dan menjadi bentuk collision, jadi batasnya lebih longgar dari attachment
if (is_dir($dest . '/assets/imported') && is_file($root . '/tools/protect/node_modules/sharp/package.json')) {
    reportProgress(0.52, 'Mengoptimalkan objek 3D');
    $importOutput = [];
    $importStatus = 1;
    exec('node ' . escapeshellarg($root . '/tools/protect/optimize-attachments.js') . ' ' . escapeshellarg($dest . '/assets/imported') . ' 80000 2048 2>&1', $importOutput, $importStatus);
    $importResult = $importStatus === 0 ? json_decode((string) end($importOutput), true) : null;
    if (!$importResult) {
        $warnings[] = 'Objek 3D gagal dioptimalkan, jadi waktu muat lebih lama. ' . implode(' ', array_slice($importOutput, 0, 2));
    } else {
        foreach ((array) $importResult['failed'] as $failedModel) $warnings[] = 'Objek 3D tidak dioptimalkan: ' . $failedModel;
    }
}
// Batu: bentuknya dipakai apa adanya (batas segitiga sangat longgar), hanya teksturnya yang dijadikan KTX2
if (is_dir($dest . '/assets/rocks') && is_file($root . '/tools/protect/node_modules/sharp/package.json')) {
    $rockOutput = [];
    $rockStatus = 1;
    exec('node ' . escapeshellarg($root . '/tools/protect/optimize-attachments.js') . ' ' . escapeshellarg($dest . '/assets/rocks') . ' 10000000 1024 2>&1', $rockOutput, $rockStatus);
    $rockResult = $rockStatus === 0 ? json_decode((string) end($rockOutput), true) : null;
    if (!$rockResult) $warnings[] = 'Tekstur batu gagal dikompres. ' . implode(' ', array_slice($rockOutput, 0, 2));
}
// Perkiraan memori GPU untuk tekstur model sebelum dan sesudah KTX2
$textureVram = [0, 0];
foreach ([$optimizeResult ?? null, $importResult ?? null, $rockResult ?? null, $heroTextureResult] as $stat) {
    if (!is_array($stat)) continue;
    $textureVram[0] += (int) ($stat['vramBeforeMB'] ?? 0);
    $textureVram[1] += (int) ($stat['vramAfterMB'] ?? 0);
}

sealPaths($dest, ['hero', 'assets/attachments', 'assets/imported', 'assets/rocks', 'data/maps', 'data/project.json', 'config'], $master, $packDir, 0.6, 0.85);
if (is_dir($dest . '/assets') && count(scandir($dest . '/assets')) === 2) rmdir($dest . '/assets');
$keySalt = random_int(1, 200);
file_put_contents($dest . '/' . $keyFile, buildKeyModule($secret, $keySalt));

$vaultSource = str_replace('__CONFIG__', json_encode([
    'id' => $buildId,
    'keyFile' => $keyFile,
    'keySalt' => $keySalt,
    'packDir' => $packDir,
    'linkSecret' => $linkSecret,
    'locks' => buildLocks($master, $secret, $allowedHosts),
    'characters' => $bundled,
    'fbxTextures' => (object) ($heroTextureResult['textures'] ?? [])
], JSON_UNESCAPED_SLASHES), (string) file_get_contents($root . '/runtime/protect/vault.js'));

reportProgress(0.87, 'Mengecilkan dan melindungi kode');
$engineSource = '';
foreach ($gameScripts as $rel) {
    $engineSource .= (string) file_get_contents($root . '/' . $rel) . "\n;\n";
}

$engineFile = 'app-' . substr($buildId, 0, 8) . '.js';
$vaultFile = 'core-' . substr($buildId, 8) . '.js';
$workDir = sys_get_temp_dir() . '/pandora-export-' . $buildId;
mkdir($workDir, 0777, true);
file_put_contents($workDir . '/engine.js', $engineSource);
file_put_contents($workDir . '/vault.js', $vaultSource);
file_put_contents($workDir . '/job.json', json_encode([
    'engineIn' => $workDir . '/engine.js',
    'engineOut' => $dest . '/' . $engineFile,
    'vaultIn' => $workDir . '/vault.js',
    'vaultOut' => $dest . '/' . $vaultFile
]));
$toolOutput = [];
$toolStatus = 1;
if (is_file($root . '/tools/protect/node_modules/terser/package.json')) {
    exec('node ' . escapeshellarg($root . '/tools/protect/build-js.js') . ' ' . escapeshellarg($workDir . '/job.json') . ' 2>&1', $toolOutput, $toolStatus);
}
if ($toolStatus !== 0) {
    // Game tetap jalan dan aset tetap terenkripsi, tetapi kode terbaca: pengguna harus tahu
    copy($workDir . '/engine.js', $dest . '/' . $engineFile);
    copy($workDir . '/vault.js', $dest . '/' . $vaultFile);
    $warnings[] = 'Minifikasi kode gagal, jadi kode game dan kunci lebih mudah dibaca. Pastikan Node.js terpasang dan jalankan npm install di tools/protect. ' . implode(' ', array_slice($toolOutput, 0, 2));
}
removeTree($workDir);

$html = (string) file_get_contents($root . '/index.html');
// Wajib berhasil: tanpa index.html build tidak bisa dibuka (Windows bisa mengunci file yang sedang dibaca server lain)
$gamePageDir = GAME_PAGE_DIR . '/' . slugify($gameName) . '/';
if (!is_dir($dest . '/' . $gamePageDir)) mkdir($dest . '/' . $gamePageDir, 0777, true);
if (file_put_contents($dest . '/' . $gamePageDir . 'index.html', buildGameHtml($html, $gameName, $vaultFile, $vendorScripts, [$engineFile], $gameStyles, $studioLogo, $titleLogo, $googleClientId !== '')) === false) {
    fail('Gagal menulis halaman game di folder build. Tutup program yang sedang membuka build ini, lalu Generate lagi.', 500);
}
// Situs studio di akar: landing (/) dan katalog (/games/); game baru dibuka lewat tombol Play
if (!writeStudioSite($root, $dest, $gameName, slugify($gameName), $gamePageDir, $titleLogo !== '' ? $titleLogoFile : '', $studioLogo !== '' ? $studioLogoFile : '')) {
    fail('Gagal menulis halaman situs (index.html) di folder build. Tutup program yang sedang membuka build ini, lalu Generate lagi.', 500);
}

// logo yang gagal divalidasi di atas ($titleLogo kosong) tidak dipakai sebagai ikon
writeWebManifest($root, $dest, $gameName, $titleLogo !== '' ? $titleLogoFile : ($studioLogo !== '' ? $studioLogoFile : ''), $gamePageDir);

$siteConf = (string) file_get_contents($dest . '/deploy/nginx-site.conf');
file_put_contents($dest . '/deploy/nginx-site.conf', str_replace('__LINK_SECRET__', $linkSecret, $siteConf));

if ($allowedHosts) {
    $warnings[] = 'Build dikunci ke domain: ' . implode(', ', $allowedHosts) . '. Play.bat dan alamat lain akan ditolak.';
}

reportProgress(1, 'Build web selesai');
[$fileCount, $bytes] = treeStats($dest);
$result = [
    'success' => true,
    'target' => $exportTarget,
    'path' => $dest,
    'stageCount' => count($stages),
    'fileCount' => $fileCount,
    'sizeMB' => round($bytes / 1048576, 1),
    'textureVramMB' => $textureVram
];

if ($exportTarget === 'apk') {
    $progressRange = [0.4, 1];
    $result['android'] = buildAndroidApk($root, $dest, $gameName, $buildsRoot, 'reportProgress');
    if ($result['android']['sizeMB'] > 150) {
        $warnings[] = 'APK ' . $result['android']['sizeMB'] . ' MB melebihi batas 150 MB Play Store; untuk Play Store perlu AAB + Play Asset Delivery. Pasang langsung (sideload) tetap bisa.';
    }
}

$result['warnings'] = array_values(array_unique($warnings));
echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
