$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$distDir = Join-Path $scriptDir "dist"
$outFile = Join-Path $distDir "x_quick_action.user.js"

if (-not (Test-Path $distDir)) {
    New-Item -ItemType Directory -Path $distDir | Out-Null
}

$jsFiles = Get-ChildItem -Path $scriptDir -Filter "*.js" |
    Where-Object { $_.Name -match '^\d+_' } |
    Sort-Object Name

if ($jsFiles.Count -eq 0) {
    Write-Host "[ERROR] 結合対象のJSファイル（00_*.js 等）が見つかりません。" -ForegroundColor Red
    exit 1
}

$sb = New-Object System.Text.StringBuilder
$index = 0
foreach ($file in $jsFiles) {
    $text = [System.IO.File]::ReadAllText($file.FullName, [System.Text.Encoding]::UTF8)
    $text = $text -replace "`r`n", "`n"
    $text = $text.TrimEnd() + "`n"
    if ($index -gt 0) {
        [void]$sb.Append("`n  // ==================== [$($file.Name)] ====================`n")
    }
    [void]$sb.Append($text)
    $index++
}

$merged = $sb.ToString()
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($outFile, $merged, $utf8NoBom)

# 日本語・絵文字を文字化けさせずにクリップボードへコピー
Set-Clipboard -Value $merged

$lineCount = ($merged -split "`n").Count
Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host " ビルド＆クリップボードコピー完了！" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "結合ファイル ($($jsFiles.Count)件):"
foreach ($file in $jsFiles) {
    Write-Host "  - $($file.Name)"
}
Write-Host ""
Write-Host "出力先 : $outFile"
Write-Host "総行数 : $lineCount 行"
Write-Host ""
Write-Host "Tampermonkey の編集画面で Ctrl+A -> Ctrl+V -> Ctrl+S で反映できます。" -ForegroundColor Yellow
Write-Host ""
