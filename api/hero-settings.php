<?php
/**
 * Pandora Editor - Pengaturan per Hero (api/hero-settings.php)
 * Menyimpan metadata kustom satu karakter ke hero/<folder>/character.json (file yang sudah dibaca
 * api/heroes.php). Saat ini dipakai untuk skala hero: { "id": "tharon", "scale": 1.25 }.
 * Kunci lain di character.json (name, badge, yOffset, ...) dipertahankan.
 */

header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Gunakan POST']);
    exit;
}

$payload = json_decode((string) file_get_contents('php://input'), true);
$id = is_array($payload) && isset($payload['id']) ? (string) $payload['id'] : '';

// Hanya nama folder biasa di dalam hero/ (tanpa path traversal), dan bukan folder animasi umum
if ($id === '' || !preg_match('/^[A-Za-z0-9_\-]+$/', $id) || strtolower($id) === 'general') {
    http_response_code(400);
    echo json_encode(['success' => false, 'error' => 'ID hero tidak valid']);
    exit;
}

$heroRoot = realpath(__DIR__ . '/../hero');
$charDir = $heroRoot ? $heroRoot . DIRECTORY_SEPARATOR . $id : '';
if (!$heroRoot || !is_dir($charDir)) {
    http_response_code(404);
    echo json_encode(['success' => false, 'error' => 'Folder hero/' . $id . ' tidak ditemukan']);
    exit;
}

$metaFile = $charDir . DIRECTORY_SEPARATOR . 'character.json';
$meta = [];
if (is_file($metaFile)) {
    $decoded = json_decode((string) file_get_contents($metaFile), true);
    if (is_array($decoded)) $meta = $decoded;
}

if (array_key_exists('scale', $payload)) {
    $scale = floatval($payload['scale']);
    if (!is_finite($scale) || $scale <= 0) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Nilai skala tidak valid']);
        exit;
    }
    $scale = round($scale, 4); // tanpa batas, cukup lebih dari 0
    // Skala standar tidak perlu disimpan: hero tetap identik dengan hero tanpa pengaturan
    if (abs($scale - 1.0) < 0.0001) unset($meta['scale']);
    else $meta['scale'] = $scale;
}

if (empty($meta)) {
    if (is_file($metaFile)) @unlink($metaFile);
} else if (@file_put_contents($metaFile, json_encode($meta, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE)) === false) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Gagal menulis character.json']);
    exit;
}

echo json_encode([
    'success' => true,
    'id' => $id,
    'scale' => isset($meta['scale']) ? $meta['scale'] : 1.0
]);
