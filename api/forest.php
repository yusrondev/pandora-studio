<?php
/**
 * Pandora Forest Studio API
 * GET                         → daftar preset (config/forest-presets.json)
 * POST JSON {action:save}     → simpan preset {name, params}
 * POST JSON {action:delete}   → hapus preset {name}
 * POST multipart action=upload (slot, file) → simpan tekstur ke assets/textures/forest/custom/
 */
header('Content-Type: application/json; charset=utf-8');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$configDir = __DIR__ . '/../config';
$presetFile = $configDir . '/forest-presets.json';
$texDir = __DIR__ . '/../assets/textures/forest/custom';
$texUrl = 'assets/textures/forest/custom/';
$slots = ['ground', 'bark', 'moss', 'leaf', 'fern', 'grass'];

function out($data, $code = 200) {
    http_response_code($code);
    echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}
function readPresets($file) {
    if (!file_exists($file)) return [];
    $d = json_decode((string)@file_get_contents($file), true);
    return is_array($d) ? $d : [];
}
function writePresets($file, $presets) {
    $dir = dirname($file);
    if (!is_dir($dir)) @mkdir($dir, 0777, true);
    $json = json_encode($presets, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    $tmp = $file . '.tmp';
    if (@file_put_contents($tmp, $json, LOCK_EX) === false || !@rename($tmp, $file)) out(['success' => false, 'error' => 'Tidak bisa menulis file preset'], 500);
}

if ($method === 'GET') {
    out(['success' => true, 'presets' => (object)readPresets($presetFile)]);
}
if ($method !== 'POST') out(['success' => false, 'error' => 'Metode tidak didukung'], 405);

// ---- unggah tekstur ----
if (($_POST['action'] ?? '') === 'upload') {
    $slot = $_POST['slot'] ?? '';
    if (!in_array($slot, $slots, true)) out(['success' => false, 'error' => 'Slot tekstur tidak dikenal'], 400);
    if (empty($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) out(['success' => false, 'error' => 'File tidak terunggah'], 400);
    $f = $_FILES['file'];
    if ($f['size'] > 25 * 1024 * 1024) out(['success' => false, 'error' => 'File terlalu besar (maks 25 MB)'], 400);
    $info = @getimagesize($f['tmp_name']);
    $types = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];
    if (!$info || !isset($types[$info[2]])) out(['success' => false, 'error' => 'Hanya JPG, PNG, atau WebP'], 400);
    if ($info[0] > 8192 || $info[1] > 8192) out(['success' => false, 'error' => 'Gambar maksimal 8192 piksel'], 400);
    if (!is_dir($texDir)) @mkdir($texDir, 0777, true);
    $name = $slot . '-' . substr(sha1_file($f['tmp_name']), 0, 12) . '.' . $types[$info[2]];
    if (!file_exists($texDir . '/' . $name) && !@move_uploaded_file($f['tmp_name'], $texDir . '/' . $name)) out(['success' => false, 'error' => 'Gagal menyimpan file'], 500);
    out(['success' => true, 'url' => $texUrl . $name]);
}

// ---- preset ----
$payload = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($payload)) out(['success' => false, 'error' => 'Payload tidak valid'], 400);
$name = trim((string)($payload['name'] ?? ''));
if ($name === '' || mb_strlen($name) > 80) out(['success' => false, 'error' => 'Nama preset harus 1-80 karakter'], 400);
$presets = readPresets($presetFile);
$action = $payload['action'] ?? '';

if ($action === 'save') {
    if (!isset($payload['params']) || !is_array($payload['params'])) out(['success' => false, 'error' => 'Parameter preset kosong'], 400);
    $presets[$name] = $payload['params'];
    writePresets($presetFile, $presets);
    out(['success' => true, 'presets' => (object)$presets]);
}
if ($action === 'delete') {
    unset($presets[$name]);
    writePresets($presetFile, $presets);
    out(['success' => true, 'presets' => (object)$presets]);
}
out(['success' => false, 'error' => 'Aksi tidak dikenal'], 400);
