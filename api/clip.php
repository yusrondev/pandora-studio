<?php
/**
 * Klip animasi ringkas untuk Studio (api/clip.php)
 * File animasi FBX di hero/ membawa mesh + rig penuh (1,5-3 MB), padahal yang dipakai hanya
 * gerakannya. tools/protect/bake-clips.js memanggangnya menjadi klip biner (~10x lebih kecil)
 * ke .cache/clips/, tanpa mengubah FBX asli. Klip dipanggang ulang otomatis bila FBX diganti.
 *
 *   ?list=1           Daftar klip yang sudah segar: { clips: { "hero/red/idle2.fbx": versi }, missing, baking }
 *   ?bake=1           Memanggang klip yang belum ada / basi di latar (proses node terpisah)
 *   ?f=hero/x/y.fbx   Isi klip (404 bila belum siap; Studio lalu memakai FBX aslinya)
 */

$root = realpath(__DIR__ . '/..');
$heroDir = $root . DIRECTORY_SEPARATOR . 'hero';
$clipDir = $root . DIRECTORY_SEPARATOR . '.cache' . DIRECTORY_SEPARATOR . 'clips';
$lockFile = $clipDir . DIRECTORY_SEPARATOR . '.baking';
const LOCK_STALE_SECONDS = 600;

function jsonOut($data, $status = 200) {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-cache');
    echo json_encode($data, JSON_UNESCAPED_SLASHES);
    exit;
}

/** idle.fbx adalah model karakter (mesh + rig), jadi tidak pernah diganti klip. Sama dengan aturan build. */
function isBakeable($name) {
    return (bool) preg_match('/\.fbx$/i', $name) && !preg_match('/^idle\.fbx$/i', $name);
}

function animationFiles($heroDir) {
    $out = [];
    if (!is_dir($heroDir)) return $out;
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($heroDir, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $file) {
        if (!$file->isFile() || !isBakeable($file->getFilename())) continue;
        $rel = 'hero/' . str_replace('\\', '/', substr($file->getPathname(), strlen($heroDir) + 1));
        $out[$rel] = $file->getPathname();
    }
    return $out;
}

function clipPath($clipDir, $rel) {
    return $clipDir . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, substr($rel, strlen('hero/'))) . '.clip';
}

/** Klip segar = ada dan tidak lebih tua dari FBX-nya. Versi = waktu ubah FBX (dipakai klien sebagai penanda cache). */
function freshVersion($source, $clip) {
    if (!is_file($clip)) return null;
    $srcTime = filemtime($source);
    return filemtime($clip) >= $srcTime ? (string) $srcTime : null;
}

function isBaking($lockFile) {
    return is_file($lockFile) && (time() - filemtime($lockFile)) < LOCK_STALE_SECONDS;
}

function startBake($root, $heroDir, $clipDir, $lockFile) {
    if (isBaking($lockFile)) return 'running';
    if (!is_file($root . '/tools/protect/node_modules/three/package.json')) return 'no-three';
    if (!is_dir($clipDir) && !@mkdir($clipDir, 0775, true)) return 'no-dir';
    file_put_contents($lockFile, (string) time());
    $args = [
        $root . '/tools/protect/bake-clips.js',
        $heroDir,
        $root . '/runtime/vendor',
        $clipDir,
        $lockFile
    ];
    $cmd = 'node ' . implode(' ', array_map('escapeshellarg', $args));
    // Dilepas dari permintaan ini: server PHP bawaan hanya melayani satu permintaan sekaligus
    if (stripos(PHP_OS, 'WIN') === 0) {
        pclose(popen('start "" /B ' . $cmd . ' > NUL 2>&1', 'r'));
    } else {
        exec($cmd . ' > /dev/null 2>&1 &');
    }
    return 'started';
}

$files = animationFiles($heroDir);

if (isset($_GET['f'])) {
    $rel = str_replace('\\', '/', (string) $_GET['f']);
    if (!isset($files[$rel])) jsonOut(['error' => 'Bukan file animasi'], 404);
    $clip = clipPath($clipDir, $rel);
    $version = freshVersion($files[$rel], $clip);
    if ($version === null) jsonOut(['error' => 'Klip belum dipanggang'], 404);
    header('Content-Type: application/octet-stream');
    header('Content-Length: ' . filesize($clip));
    // URL klien memuat &v=<versi>, jadi isi untuk URL yang sama tidak pernah berubah
    header('Cache-Control: public, max-age=31536000, immutable');
    readfile($clip);
    exit;
}

if (isset($_GET['bake'])) {
    jsonOut(['status' => startBake($root, $heroDir, $clipDir, $lockFile)]);
}

$clips = [];
$missing = 0;
foreach ($files as $rel => $source) {
    $version = freshVersion($source, clipPath($clipDir, $rel));
    if ($version === null) $missing++;
    else $clips[$rel] = $version;
}
jsonOut(['clips' => (object) $clips, 'missing' => $missing, 'baking' => isBaking($lockFile)]);
