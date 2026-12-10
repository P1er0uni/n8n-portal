# setup-topes.ps1 — Levanta el stack local de "Control Topes Roaming"
#   MariaDB portable (3306)  +  Mailpit SMTP (1025 / UI 8025)  +  n8n (5678)
#   + importa el dump `topes_roaming` y los workflows del paquete.
#
# Uso (desde Git Bash o PowerShell), en la raíz del proyecto:
#   ! powershell -ExecutionPolicy Bypass -File scripts/topes/setup-topes.ps1
#
# Requiere: Node.js + npm en el PATH, conexión a internet (descarga MariaDB,
# Mailpit y n8n). NO requiere permisos de administrador (todo va en .tools/).
#
# Al terminar, crea en la UI de n8n (http://localhost:5678) las 2 credenciales:
#   - MySQL: host 127.0.0.1, puerto 3306, usuario root, clave root, DB topes_roaming, SSL off.
#   - SMTP : host 127.0.0.1, puerto 1025, sin usuario/clave, sin SSL  (Mailpit local).
# y luego asígnalas en cada nodo que diga "credential not found". Ver README.

$ErrorActionPreference = 'Stop'

$Root  = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$Tools = Join-Path $Root '.tools'
New-Item -ItemType Directory -Force $Tools | Out-Null

$Pkg     = Join-Path $env:USERPROFILE 'Downloads\paquete_front'
$Dump    = Join-Path $Pkg 'topes_roaming_dump.sql'
$WfDir   = Join-Path $Pkg 'workflows'
$MariaDbUrl = 'https://archive.mariadb.org/mariadb-11.4.2/winx64-packages/mariadb-11.4.2-winx64.zip'
$MailpitUrl = 'https://github.com/axllent/mailpit/releases/latest/download/mailpit-windows-amd64.zip'

function Fetch($url, $out) {
  if (-not (Test-Path $out)) {
    Write-Host "-> Descargando $url" -ForegroundColor Cyan
    Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing
  }
}
function Wait-Port($port, $seconds = 90) {
  for ($i = 0; $i -lt $seconds; $i++) {
    try {
      $c = New-Object Net.Sockets.TcpClient
      $c.Connect('127.0.0.1', $port); $c.Close(); return $true
    } catch { Start-Sleep 1 }
  }
  return $false
}

# ---------- 1) MariaDB portable ----------
Write-Host "`n== 1/4 MariaDB ==" -ForegroundColor Green
$dbZip = Join-Path $Tools 'mariadb.zip'
$dbDir = Join-Path $Tools 'mariadb'
Fetch $MariaDbUrl $dbZip
if (-not (Test-Path $dbDir)) { Expand-Archive $dbZip -DestinationPath $dbDir -Force }
$mysqld = Get-ChildItem $dbDir -Recurse -Filter mysqld.exe | Select-Object -First 1
if (-not $mysqld) { throw "No se encontró mysqld.exe tras descomprimir MariaDB." }
$bin  = $mysqld.DirectoryName
$base = $mysqld.Directory.Parent.FullName
$data = Join-Path $Tools 'mariadb-data'

if (-not (Test-Path (Join-Path $data 'mysql'))) {
  Write-Host "-> Inicializando datos (root/root)..." -ForegroundColor Cyan
  $installer = @('mariadb-install-db.exe','mysql_install_db.exe') |
    ForEach-Object { Join-Path $bin $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1
  & $installer "--basedir=$base" "--datadir=$data" "--password=root"
}

$maria = Join-Path $bin 'mariadb.exe'
if (-not (Wait-Port 3306 2)) {
  Write-Host "-> Arrancando MariaDB en 3306..." -ForegroundColor Cyan
  Start-Process -FilePath $mysqld.FullName `
    -ArgumentList "--basedir=`"$base`"","--datadir=`"$data`"","--port=3306","--console" `
    -WindowStyle Hidden
  if (-not (Wait-Port 3306 90)) { throw "MariaDB no abrió el puerto 3306." }
}

Write-Host "-> Importando dump topes_roaming..." -ForegroundColor Cyan
& $maria -u root -proot -e "CREATE DATABASE IF NOT EXISTS topes_roaming CHARACTER SET utf8mb4;"
cmd /c "`"$maria`" -u root -proot topes_roaming < `"$Dump`""

# ---------- 2) Mailpit (SMTP local) ----------
Write-Host "`n== 2/4 Mailpit (SMTP) ==" -ForegroundColor Green
$mpZip = Join-Path $Tools 'mailpit.zip'
$mpDir = Join-Path $Tools 'mailpit'
Fetch $MailpitUrl $mpZip
if (-not (Test-Path $mpDir)) { Expand-Archive $mpZip -DestinationPath $mpDir -Force }
$mp = Get-ChildItem $mpDir -Recurse -Filter mailpit.exe | Select-Object -First 1
if (-not (Wait-Port 1025 2)) {
  Start-Process -FilePath $mp.FullName `
    -ArgumentList '--smtp','127.0.0.1:1025','--listen','127.0.0.1:8025' -WindowStyle Hidden
  Wait-Port 1025 30 | Out-Null
}
Write-Host "-> Mailpit SMTP en 127.0.0.1:1025  (bandeja web: http://localhost:8025)" -ForegroundColor Cyan

# ---------- 3) n8n + workflows ----------
Write-Host "`n== 3/4 n8n (instalando si hace falta) ==" -ForegroundColor Green
$npmGlobalBin = Split-Path (npm root -g) -Parent
$n8nExe = Join-Path $npmGlobalBin 'n8n.cmd'
if (-not (Test-Path $n8nExe)) {
  Write-Host "-> npm i -g n8n (puede tardar varios minutos)..." -ForegroundColor Cyan
  npm i -g n8n
}
if (-not (Test-Path $n8nExe)) { $n8nExe = 'n8n' }
$env:N8N_USER_FOLDER = Join-Path $Tools 'n8n-data'
New-Item -ItemType Directory -Force $env:N8N_USER_FOLDER | Out-Null

Write-Host "-> Importando workflows..." -ForegroundColor Cyan
$wfs = @('FASE1_Tope1','FASE1_Tope2','FASE1_Tope3','FASE1_Tope4','FASE1_Tope5','FASE3_ejecutar_aprobadas','ERRORES_manejo')
foreach ($w in $wfs) {
  $file = Join-Path $WfDir "$w.json"
  if (Test-Path $file) { & $n8nExe import:workflow --input="$file" }
}
Write-Host "-> Activando workflows (registra webhooks)..." -ForegroundColor Cyan
& $n8nExe update:workflow --all --active=true

# ---------- 4) Arrancar n8n ----------
Write-Host "`n== 4/4 Arrancando n8n en :5678 ==" -ForegroundColor Green
Write-Host "Webhooks: http://localhost:5678/webhook/fase1-tope1 … fase1-tope5 , /fase3-aprobar" -ForegroundColor Cyan
& $n8nExe start --port=5678
