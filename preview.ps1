# Varead - PowerShell Web Preview Launcher
Set-Location -Path $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    $defaultNode = Join-Path $env:ProgramFiles "nodejs"
    if (Test-Path (Join-Path $defaultNode "node.exe")) {
        $env:PATH = "$defaultNode;$env:PATH"
    } else {
        Write-Host "[ERROR] Node.js was not found on PATH. Install Node.js LTS from https://nodejs.org/." -ForegroundColor Red
        exit 1
    }
}

$alreadyRunning = $false
try {
    $resp = Invoke-WebRequest -Uri "http://localhost:5173/" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    if ($resp.StatusCode -ge 200 -and $resp.StatusCode -lt 400) {
        $alreadyRunning = $true
    }
} catch {
    $alreadyRunning = $false
}

if ($alreadyRunning) {
    Write-Host "Varead Web Preview is already running at http://localhost:5173" -ForegroundColor Green
    Write-Host "Opening in your default browser..." -ForegroundColor Cyan
    Start-Process "http://localhost:5173/"
    exit 0
}

if (-not (Test-Path "node_modules")) {
    Write-Host "Installing dependencies for first-time preview..." -ForegroundColor Cyan
    npm.cmd install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "Starting Varead Web Preview at http://localhost:5173 ..." -ForegroundColor Green
npm.cmd run preview:web
