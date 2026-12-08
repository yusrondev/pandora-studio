<?php
/**
 * Pandora Editor - Background layar judul game (hasil build)
 * POST   {image: "data:image/jpeg;base64,..."}  -> simpan ke assets/ui/title-background.<ext>
 * DELETE                                          -> hapus gambar
 * Path gambar disimpan Studio di config/project.json (titleBackground); Generate Game
 * menanamnya ke data/project.json build (ikut terenkripsi bersama data game).
 */

header('Content-Type: application/json; charset=utf-8');

$dir = realpath(__DIR__ . '/..') . '/assets/ui';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
const TITLE_BG_MAX_BYTES = 12 * 1024 * 1024;
const TITLE_BG_TYPES = ['jpeg' => 'jpg', 'png' => 'png', 'webp' => 'webp'];

function titleBgFail($msg, $code = 400) {
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg], JSON_UNESCAPED_UNICODE);
    exit;
}

function removeOldTitleBackgrounds($dir) {
    foreach (glob($dir . '/title-background.*') ?: [] as $old) @unlink($old);
}

if ($method === 'POST') {
    $payload = json_decode((string) file_get_contents('php://input'), true);
    $image = is_array($payload) ? (string) ($payload['image'] ?? '') : '';
    if (!preg_match('#^data:image/(jpeg|png|webp);base64,(.+)$#s', $image, $m)) titleBgFail('Format gambar harus JPG, PNG, atau WEBP');
    $bytes = base64_decode($m[2], true);
    if ($bytes === false || $bytes === '') titleBgFail('Data gambar rusak');
    if (strlen($bytes) > TITLE_BG_MAX_BYTES) titleBgFail('Gambar terlalu besar (maks 12 MB)');
    $info = @getimagesizefromstring($bytes);
    if (!$info || $info[0] < 16 || $info[1] < 16) titleBgFail('File bukan gambar yang valid');
    $mime = $info['mime'] ?? '';
    $ext = TITLE_BG_TYPES[str_replace('image/', '', $mime)] ?? null;
    if (!$ext) titleBgFail('Format gambar harus JPG, PNG, atau WEBP');

    if (!is_dir($dir) && !mkdir($dir, 0777, true)) titleBgFail('Folder assets/ui tidak bisa dibuat', 500);
    removeOldTitleBackgrounds($dir);
    $file = $dir . '/title-background.' . $ext;
    if (file_put_contents($file, $bytes) === false) titleBgFail('Gagal menyimpan gambar', 500);

    echo json_encode([
        'success' => true,
        'path' => 'assets/ui/title-background.' . $ext,
        'width' => $info[0],
        'height' => $info[1],
        'bytes' => strlen($bytes)
    ]);
    exit;
}

if ($method === 'DELETE') {
    removeOldTitleBackgrounds($dir);
    echo json_encode(['success' => true]);
    exit;
}

titleBgFail('Method tidak didukung', 405);
