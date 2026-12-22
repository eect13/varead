# Varead - PowerShell Web Preview Launcher
Set-Location -Path $PSScriptRoot

if (-not (Test-Path "node_modules")) {
    Write-Host "Installing dependencies for first-time preview..." -ForegroundColor Cyan
    npm.cmd install
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "Starting Varead Web Preview at http://localhost:5173 ..." -ForegroundColor Green
npm.cmd run preview:web
