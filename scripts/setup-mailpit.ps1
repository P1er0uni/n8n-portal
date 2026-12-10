# Instala y arranca Mailpit — servidor SMTP de PRUEBAS con interfaz web para
# leer los correos que envían los workflows. Nada sale a internet: todo queda
# en tu máquina. SMTP en 127.0.0.1:1025, correos visibles en http://localhost:8025
#
# Uso:  powershell -ExecutionPolicy Bypass -File scripts\setup-mailpit.ps1

$ErrorActionPreference = "Stop"

$root = "C:\Users\nunezpi\mailpit"
New-Item -ItemType Directory -Force $root | Out-Null

if (-not (Test-Path "$root\mailpit.exe")) {
  Write-Host "== Descargando Mailpit (ultima version) =="
  $rel = Invoke-RestMethod "https://api.github.com/repos/axllent/mailpit/releases/latest"
  $asset = $rel.assets | Where-Object { $_.name -like "*windows-amd64.zip" } | Select-Object -First 1
  if (-not $asset) { Write-Host "No se encontro el binario de Windows en el release."; exit 1 }
  Write-Host "   Version: $($rel.tag_name)"
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile "$root\mailpit.zip"
  Expand-Archive -Path "$root\mailpit.zip" -DestinationPath $root -Force
  Remove-Item "$root\mailpit.zip"
  if (-not (Test-Path "$root\mailpit.exe")) {
    # por si el zip trae subcarpeta
    $exe = Get-ChildItem $root -Recurse -Filter "mailpit.exe" | Select-Object -First 1
    if ($exe) { Move-Item $exe.FullName "$root\mailpit.exe" -Force }
  }
} else {
  Write-Host "== Mailpit ya esta descargado =="
}

$running = (Test-NetConnection -ComputerName 127.0.0.1 -Port 8025 -WarningAction SilentlyContinue).TcpTestSucceeded
if ($running) {
  Write-Host "== Mailpit ya esta corriendo =="
} else {
  Start-Process -FilePath "$root\mailpit.exe" -ArgumentList "--smtp=1025", "--listen=8025" -WindowStyle Hidden
  Start-Sleep -Seconds 3
  $ok = (Test-NetConnection -ComputerName 127.0.0.1 -Port 8025 -WarningAction SilentlyContinue).TcpTestSucceeded
  if ($ok) {
    Write-Host "== Mailpit arrancado =="
  } else {
    Write-Host "Mailpit no respondio en 3s; puede estar arrancando, reintenta en unos segundos."
  }
}

Write-Host ""
Write-Host "SMTP de pruebas : 127.0.0.1:1025  (sin usuario ni contrasena)"
Write-Host "Ver correos     : http://localhost:8025"
Write-Host ""
Write-Host "En n8n, edita la credencial 'SMTP account' con:"
Write-Host "  Host: 127.0.0.1   Puerto: 1025   Usuario/Contrasena: (vacio)   Secure: false/none"
