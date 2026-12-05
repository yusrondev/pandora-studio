<?php
/**
 * Pandora Editor - Asset Library (model 3D yang sudah diimpor)
 * GET                      : daftar file di assets/imported/ + nama, ukuran, thumbnail, dan map yang memakainya
 * POST action=rename       : { file, name }
 * POST action=thumb        : { file, png }  (data URL PNG dari renderer Studio)
 * POST action=delete       : { file }       (ditolak bila masih dipakai map)
 * Metadata disimpan di assets/imported/library.json, thumbnail di assets/imported/thumbs/.
 */

header('Content-Type: application/json; charset=utf-8');

function respond($code, $data) {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

$root = realpath(__DIR__ . '/..');
$dir = $root . '/assets/imported';
$thumbDir = $dir . '/thumbs';
$indexPath = $dir . '/library.json';
if (!is_dir($dir)) mkdir($dir, 0777, true);

function loadIndex($path) {
    if (!is_file($path)) return [];
    $data = json_decode((string) file_get_contents($path), true);
    return is_array($data) ? $data : [];
}

function saveIndex($path, $index) {
    ksort($index);
    return file_put_contents($path, json_encode($index, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX) !== false;
}

// Hanya nama hash yang dibuat upload-model.php, supaya tidak bisa keluar folder
function validFile($file) {
    $base = basename((string) $file);
    return preg_match('/^[a-f0-9]{24}\.(glb|gltf)$/', $base) ? $base : null;
}

// Semua referensi assets/imported/<hash> di sebuah teks JSON (slash bisa ter-escape "\/")
function countRefs($text) {
    $counts = [];
    if (preg_match_all('#assets\\\\?/imported\\\\?/([a-f0-9]{24}\.(?:glb|gltf))#', $text, $m)) {
        foreach ($m[1] as $base) $counts[$base] = ($counts[$base] ?? 0) + 1;
    }
    return $counts;
}

// file -> [ [id, nama pemakai, jumlah referensi], ... ] dan nama dasar dari data pemakai.
// Pemakai: map (objek impor, lantai, dll.) dan koleksi model Stone Floor Brush.
function scanMaps($root) {
    $usage = [];
    $names = [];
    foreach (glob($root . '/maps/*.json') ?: [] as $mapFile) {
        $text = (string) file_get_contents($mapFile);
        $map = json_decode($text, true);
        if (!is_array($map)) continue;
        $id = basename($mapFile, '.json');
        foreach ((array) ($map['importedObjects'] ?? []) as $obj) {
            $base = isset($obj['file']) ? validFile($obj['file']) : null;
            if ($base && !isset($names[$base]) && !empty($obj['name'])) {
                $names[$base] = preg_replace('/\.\d{3}$/', '', (string) $obj['name']);
            }
        }
        foreach (countRefs($text) as $base => $n) {
            $usage[$base][] = ['id' => $id, 'name' => (string) ($map['name'] ?? $id), 'count' => $n];
        }
    }

    $floorPath = $root . '/config/floor-models.json';
    if (is_file($floorPath)) {
        $floor = json_decode((string) file_get_contents($floorPath), true);
        foreach ((array) ($floor['models'] ?? []) as $model) {
            $base = isset($model['file']) ? validFile($model['file']) : null;
            if (!$base) continue;
            $usage[$base][] = ['id' => 'floor-models', 'name' => 'Stone Floor Brush', 'count' => 1];
            $label = trim((string) ($model['baseName'] ?? $model['name'] ?? ''));
            if (!isset($names[$base]) && $label !== '') $names[$base] = $label;
        }
    }
    return [$usage, $names];
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $index = loadIndex($indexPath);
    [$usage, $mapNames] = scanMaps($root);
    $changed = false;
    $assets = [];
    foreach (glob($dir . '/*.{glb,gltf}', GLOB_BRACE) ?: [] as $path) {
        $base = basename($path);
        if (!validFile($base)) continue;
        $meta = $index[$base] ?? [];
        // File lama tanpa metadata: ambil nama dari map yang memakainya
        if (empty($meta['name'])) {
            $meta['name'] = $mapNames[$base] ?? pathinfo($base, PATHINFO_FILENAME);
            $meta['added'] = $meta['added'] ?? filemtime($path);
            $index[$base] = $meta;
            $changed = true;
        }
        $thumb = 'assets/imported/thumbs/' . pathinfo($base, PATHINFO_FILENAME) . '.png';
        $assets[] = [
            'file' => 'assets/imported/' . $base,
            'name' => $meta['name'],
            'size' => filesize($path),
            'added' => (int) ($meta['added'] ?? filemtime($path)),
            'format' => strtoupper(pathinfo($base, PATHINFO_EXTENSION)),
            'thumb' => is_file($root . '/' . $thumb) ? $thumb . '?v=' . filemtime($root . '/' . $thumb) : null,
            'maps' => $usage[$base] ?? [],
        ];
    }
    if ($changed) saveIndex($indexPath, $index);
    usort($assets, fn($a, $b) => strcasecmp($a['name'], $b['name']));
    respond(200, ['success' => true, 'assets' => $assets]);
}

if ($method !== 'POST') respond(405, ['success' => false, 'error' => 'Metode tidak didukung']);
// Sama seperti upload-model.php: JSON memaksa preflight CORS untuk halaman web lain
if (stripos($_SERVER['CONTENT_TYPE'] ?? '', 'application/json') !== 0) {
    respond(415, ['success' => false, 'error' => 'Content-Type tidak didukung']);
}

$body = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($body)) respond(400, ['success' => false, 'error' => 'Body JSON tidak valid']);
$base = validFile($body['file'] ?? '');
if (!$base || !is_file($dir . '/' . $base)) respond(404, ['success' => false, 'error' => 'Asset tidak ditemukan']);

$index = loadIndex($indexPath);
$action = (string) ($body['action'] ?? '');

if ($action === 'rename') {
    $name = trim(preg_replace('/[^\p{L}\p{N} _.\-]+/u', '', (string) ($body['name'] ?? '')));
    $name = mb_substr($name, 0, 60);
    if ($name === '') respond(400, ['success' => false, 'error' => 'Nama kosong']);
    $index[$base]['name'] = $name;
    if (!saveIndex($indexPath, $index)) respond(500, ['success' => false, 'error' => 'Gagal menyimpan library.json']);
    respond(200, ['success' => true, 'name' => $name]);
}

if ($action === 'thumb') {
    $png = (string) ($body['png'] ?? '');
    if (strpos($png, 'data:image/png;base64,') !== 0) respond(400, ['success' => false, 'error' => 'Thumbnail harus PNG']);
    $bin = base64_decode(substr($png, 22), true);
    if ($bin === false || strncmp($bin, "\x89PNG", 4) !== 0 || strlen($bin) > 512 * 1024) {
        respond(400, ['success' => false, 'error' => 'Thumbnail tidak valid']);
    }
    if (!is_dir($thumbDir) && !mkdir($thumbDir, 0777, true)) respond(500, ['success' => false, 'error' => 'Gagal membuat folder thumbs']);
    $thumb = $thumbDir . '/' . pathinfo($base, PATHINFO_FILENAME) . '.png';
    if (file_put_contents($thumb, $bin) === false) respond(500, ['success' => false, 'error' => 'Gagal menyimpan thumbnail']);
    respond(200, ['success' => true, 'thumb' => 'assets/imported/thumbs/' . basename($thumb) . '?v=' . filemtime($thumb)]);
}

if ($action === 'delete') {
    [$usage] = scanMaps($root);
    if (!empty($usage[$base])) {
        $list = implode(', ', array_map(fn($m) => $m['name'], $usage[$base]));
        respond(409, ['success' => false, 'error' => 'Masih dipakai di map: ' . $list]);
    }
    @unlink($dir . '/' . $base);
    @unlink($thumbDir . '/' . pathinfo($base, PATHINFO_FILENAME) . '.png');
    unset($index[$base]);
    saveIndex($indexPath, $index);
    respond(200, ['success' => true]);
}

respond(400, ['success' => false, 'error' => 'Aksi tidak dikenal']);
