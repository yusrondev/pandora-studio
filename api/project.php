<?php
/**
 * Pandora Editor - Pengaturan Project (config/project.json)
 * Nama game, stage awal, dan urutan stage. Isi tiap stage ada di maps/.
 */

header('Content-Type: application/json; charset=utf-8');

$projectFile = __DIR__ . '/../config/project.json';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    $project = is_file($projectFile) ? json_decode((string) file_get_contents($projectFile), true) : null;
    echo json_encode(['success' => true, 'project' => $project ?: null], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($method === 'POST') {
    $payload = json_decode((string) file_get_contents('php://input'), true);
    if (!is_array($payload)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Data project tidak valid']);
        exit;
    }

    $existing = is_file($projectFile) ? (json_decode((string) file_get_contents($projectFile), true) ?: []) : [];
    $rawTheme = array_key_exists('titleTheme', $payload) ? $payload['titleTheme'] : ($existing['titleTheme'] ?? 'classic');
    $rawTitleLogo = array_key_exists('titleLogo', $payload) ? (string) $payload['titleLogo'] : (string) ($existing['titleLogo'] ?? '');
    $rawStudioLogo = array_key_exists('studioLogo', $payload) ? (string) $payload['studioLogo'] : (string) ($existing['studioLogo'] ?? '');
    $rawClientId = array_key_exists('googleClientId', $payload) ? trim((string) $payload['googleClientId']) : (string) ($existing['googleClientId'] ?? '');

    $project = [
        'name' => trim((string) ($payload['name'] ?? 'Pandora Game')) ?: 'Pandora Game',
        'startStageId' => (string) ($payload['startStageId'] ?? ''),
        'stageOrder' => array_values(array_map('strval', (array) ($payload['stageOrder'] ?? []))),
        // stage yang muncul sebagai pilihan map di game (menu Mulai & lobby online), walau tanpa portal
        'playableStages' => array_values(array_unique(array_map('strval', (array) ($payload['playableStages'] ?? [])))),
        'allowedDomains' => trim((string) ($payload['allowedDomains'] ?? '')),
        // background layar judul build (diunggah lewat api/title-background.php)
        'titleBackground' => preg_match('#^assets/ui/title-background\.(jpg|png|webp)$#', (string) ($payload['titleBackground'] ?? '')) ? (string) $payload['titleBackground'] : '',
        'titleBackgroundDim' => max(0, min(90, (int) ($payload['titleBackgroundDim'] ?? 45))),
        'titleBackgroundPos' => in_array($payload['titleBackgroundPos'] ?? '', ['center', 'left', 'right', 'top', 'bottom'], true) ? $payload['titleBackgroundPos'] : 'center',
        // gaya layar judul build: 'classic' (judul teks) / 'wood' (logo gambar + tombol papan kayu)
        'titleTheme' => in_array($rawTheme, ['classic', 'wood'], true) ? $rawTheme : 'classic',
        // logo judul & logo studio (splash pembuka), gambar di assets/ui
        'titleLogo' => preg_match('#^assets/ui/[A-Za-z0-9_-]+\.(jpg|png|webp)$#', $rawTitleLogo) ? $rawTitleLogo : '',
        'studioLogo' => preg_match('#^assets/ui/[A-Za-z0-9_-]+\.(jpg|png|webp)$#', $rawStudioLogo) ? $rawStudioLogo : '',
        // login akun pemain (Google): OAuth Client ID tipe "Web application" dari Google Cloud Console
        'googleClientId' => preg_match('#^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$#', $rawClientId) ? $rawClientId : ''
    ];
    $saved = file_put_contents($projectFile, json_encode($project, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    echo json_encode(['success' => $saved !== false, 'project' => $project], JSON_UNESCAPED_UNICODE);
    exit;
}

http_response_code(405);
echo json_encode(['success' => false, 'error' => 'Method tidak didukung']);
