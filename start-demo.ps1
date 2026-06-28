# Altnautica Command — one-click DEMO launcher (Windows)
#
# Starts the GCS in demo mode (5+ simulated drones, live telemetry) and opens
# your browser straight to the populated dashboard. No hardware required.
#
# Usage:  right-click -> "Run with PowerShell", or from a terminal:
#           powershell -ExecutionPolicy Bypass -File .\start-demo.ps1

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

Write-Host "== Altnautica Command — Demo ==" -ForegroundColor Cyan

# Install deps on first run
if (-not (Test-Path "node_modules")) {
    Write-Host "Installing dependencies (first run, ~3 min)..." -ForegroundColor Yellow
    npm install
}

# Enable demo mode (5 simulated drones) for this process
$env:NEXT_PUBLIC_DEMO_MODE = "true"

# Open the browser once the server is up
Start-Job -ScriptBlock {
    for ($i = 0; $i -lt 60; $i++) {
        try {
            $r = Invoke-WebRequest -Uri "http://127.0.0.1:4000/" -UseBasicParsing -TimeoutSec 3
            if ($r.StatusCode -eq 200) { break }
        } catch { Start-Sleep -Seconds 2 }
    }
    Start-Process "http://localhost:4000/?demo=true"
} | Out-Null

Write-Host "Starting dev server on http://localhost:4000  (Ctrl+C to stop)" -ForegroundColor Green
Write-Host "Browser will open automatically at /?demo=true once ready." -ForegroundColor Green

# `npm run dev` runs predev (cross-platform Cesium copy) then next dev on :4000
npm run dev
