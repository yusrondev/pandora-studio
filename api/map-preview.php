<?php
/**
 * Pandora Editor - Screenshot preview map
 * POST {id, image: dataURL jpeg/png/webp}  -> simpan ke assets/map-previews/<id>.jpg
 * DELETE ?id=<id>                          -> hapus preview (kembali ke peta top-down otomatis)
 * Dipakai layar Pilih Map (Studio & hasil Generate Game).
 */
header('Content-Type: application/json; charset=utf-8');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$dir = __DIR__ . '/../assets/map-previews';

function fail($msg, $code = 400) {
    http_response_code($code);
    echo json_encode(['success' => false, 'error' => $msg]);
    exit;
}
function cleanMapId($id) {
    $id = preg_replace('/[^a-zA-Z0-9_\-]/', '', (string) $id);
    return substr($id, 0, 80);
}

if ($method === 'POST') {
    $payload = json_decode((string) file_get_contents('php://input'), true);
    $id = cleanMapId($payload['id'] ?? '');
    if ($id === '' || !is_file(__DIR__ . '/../maps/' . $id . '.json')) fail('Map tidak ditemukan');
    $image = (string) ($payload['image'] ?? '');
    if (!preg_match('#^data:image/(jpeg|png|webp);base64,#', $image, $m)) fail('Format gambar tidak valid');
    $bin = base64_decode(substr($image, strlen($m[0])), true);
    if ($bin === false || strlen($bin) > 8 * 1024 * 1024) fail('Gambar terlalu besar atau rusak');
    $info = @getimagesizefromstring($bin);
    if (!$info || !in_array($info['mime'] ?? '', ['image/jpeg', 'image/png', 'image/webp'], true)) fail('Gambar tidak valid');
    if (!is_dir($dir)) @mkdir($dir, 0777, true);
    // Disimpan sebagai .jpg; gambar dari Studio sudah JPEG, format lain dikonversi bila GD tersedia
    if ($info['mime'] !== 'image/jpeg' && function_exists('imagecreatefromstring')) {
        $img = @imagecreatefromstring($bin);
        if ($img) {
            ob_start();
            imagejpeg($img, null, 86);
            $bin = (string) ob_get_clean();
            imagedestroy($img);
        }
    }
    if (file_put_contents($dir . '/' . $id . '.jpg', $bin, LOCK_EX) === false) fail('Gagal menyimpan preview', 500);
    $rel = 'assets/map-previews/' . $id . '.jpg';
    echo json_encode(['success' => true, 'previewImage' => $rel . '?v=' . filemtime($dir . '/' . $id . '.jpg')]);
    exit;
}

if ($method === 'DELETE') {
    $id = cleanMapId($_GET['id'] ?? '');
    if ($id === '') fail('Id map kosong');
    $file = $dir . '/' . $id . '.jpg';
    if (is_file($file)) @unlink($file);
    echo json_encode(['success' => true]);
    exit;
}

fail('Metode tidak didukung', 405);
