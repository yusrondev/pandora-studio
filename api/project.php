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
        'titleTheme' => in_array($payload['titleTheme'] ?? '', ['classic', 'wood'], true) ? $payload['titleTheme'] : 'classic',
        // logo judul & logo studio (splash pembuka), gambar di assets/ui
        'titleLogo' => preg_match('#^assets/ui/[A-Za-z0-9_-]+\.(jpg|png|webp)$#', (string) ($payload['titleLogo'] ?? '')) ? (string) $payload['titleLogo'] : '',
        'studioLogo' => preg_match('#^assets/ui/[A-Za-z0-9_-]+\.(jpg|png|webp)$#', (string) ($payload['studioLogo'] ?? '')) ? (string) $payload['studioLogo'] : ''
    ];
    $saved = file_put_contents($projectFile, json_encode($project, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
    echo json_encode(['success' => $saved !== false, 'project' => $project], JSON_UNESCAPED_UNICODE);
    exit;
}

http_response_code(405);
echo json_encode(['success' => false, 'error' => 'Method tidak didukung']);
