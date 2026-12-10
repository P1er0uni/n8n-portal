# Instalación PORTABLE de MariaDB (sin permisos de administrador).
# Todo vive en C:\Users\<usuario>\mariadb-portable. El servidor corre como un
# proceso normal del usuario en el puerto 3306.
#
# Uso:  powershell -ExecutionPolicy Bypass -File scripts\setup-mariadb.ps1

$ErrorActionPreference = "Stop"

$root      = "C:\Users\nunezpi\mariadb-portable"
$zip       = "$root\mariadb.zip"
$version   = "13.1.2"
$zipUrl    = "https://downloads.mariadb.org/rest-api/mariadb/$version/mariadb-$version-winx64.zip"
$dumpFile = "C:\Users\nunezpi\Downloads\paquete_front\topes_roaming_dump.sql"

Write-Host "== 1/5 Descargando MariaDB $version (ZIP portable)..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force $root | Out-Null
try {
  Invoke-WebRequest -Uri $zipUrl -OutFile $zip
} catch {
  Write-Host "La URL del ZIP fallo. Listado del API para ajustar la URL:" -ForegroundColor Yellow
  try { Invoke-RestMethod -Uri "https://downloads.mariadb.org/rest-api/mariadb/$version" | ConvertTo-Json -Depth 5 }
  catch { Write-Host $_.Exception.Message }
  exit 1
}
Write-Host "   Descargado: $([math]::Round((Get-Item $zip).Length / 1MB)) MB"

Write-Host "== 2/5 Descomprimiendo..." -ForegroundColor Cyan
Expand-Archive -Path $zip -DestinationPath $root -Force
$mdb = Get-ChildItem $root -Directory | Where-Object Name -like "mariadb-*" | Select-Object -First 1
if (-not $mdb) { Write-Host "No se encontro la carpeta de MariaDB tras descomprimir"; exit 1 }
$bin = Join-Path $mdb.FullName "bin"
Write-Host "   MariaDB en: $($mdb.FullName)"

$dataDir = "$root\data"
if (-not (Test-Path "$dataDir\mysql")) {
  Write-Host "== 3/5 Inicializando datos (primera vez)..." -ForegroundColor Cyan
  & "$bin\mysql_install_db.exe" --datadir="$dataDir"
  if ($LASTEXITCODE -ne 0) { Write-Host "Fallo la inicializacion"; exit 1 }
} else {
  Write-Host "== 3/5 Datos ya inicializados, se reutiliza $dataDir" -ForegroundColor Cyan
}

# Arranca el servidor solo si no esta corriendo ya (puerto 3306 ocupado = ya arriba)
$running = (Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -WarningAction SilentlyContinue).TcpTestSucceeded
if ($running) {
  Write-Host "== 4/5 El servidor ya esta corriendo en el puerto 3306" -ForegroundColor Cyan
} else {
  Write-Host "== 4/5 Arrancando servidor MariaDB (proceso del usuario, puerto 3306)..." -ForegroundColor Cyan
  Start-Process -FilePath "$bin\mysqld.exe" -ArgumentList "--datadir=`"$dataDir`" --port=3306" -WindowStyle Hidden
  Start-Sleep -Seconds 10
  $running = (Test-NetConnection -ComputerName 127.0.0.1 -Port 3306 -WarningAction SilentlyContinue).TcpTestSucceeded
  if (-not $running) { Write-Host "El servidor no respondio en 10s; espera unos segundos y reintenta"; exit 1 }
}

Write-Host "== 5/5 Creando base topes_roaming y cargando el dump..." -ForegroundColor Cyan
& "$bin\mysql.exe" -u root -e "CREATE DATABASE IF NOT EXISTS topes_roaming CHARACTER SET utf8mb4;"
if ($LASTEXITCODE -ne 0) { Write-Host "Fallo al crear la base"; exit 1 }
cmd /c "`"$bin\mysql.exe`" -u root topes_roaming < `"$dumpFile`""
if ($LASTEXITCODE -ne 0) { Write-Host "Fallo al cargar el dump"; exit 1 }

Write-Host ""
Write-Host "== Listo. Tablas en topes_roaming:" -ForegroundColor Green
& "$bin\mysql.exe" -u root -e "SHOW TABLES FROM topes_roaming;"
Write-Host ""
Write-Host "Servidor: 127.0.0.1:3306  |  usuario: root  |  sin contrasena"
Write-Host "Para volver a arrancarlo tras reiniciar el PC:"
Write-Host "  powershell -ExecutionPolicy Bypass -Command `"Start-Process '$bin\mysqld.exe' -ArgumentList '--datadir=$dataDir --port=3306' -WindowStyle Hidden`""
