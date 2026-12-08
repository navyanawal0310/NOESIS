<#
.SYNOPSIS
Unified NOESIS preflight checker and Windows exhibition launcher.

.DESCRIPTION
Verifies Python, FastAPI backend dependencies, Node/npm, frontend packages,
local Ollama service, and configured qwen3:4b model readiness, optionally warms
the model, and starts both backend and frontend servers cleanly.
#>
param(
    [switch]$CheckOnly,
    [switch]$Warmup,
    [string]$Model = "qwen3:4b",
    [string]$OllamaUrl = "http://localhost:11434"
)

$ErrorActionPreference = "Continue"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$FrontendDir = Join-Path $RepoRoot "frontend"

Write-Host "=== NOESIS Runtime Preflight Check ===" -ForegroundColor Cyan
Write-Host "Repository: $RepoRoot"

# 1. Python & Backend Check
$pyCmd = Get-Command python -ErrorAction SilentlyContinue
if (-not $pyCmd) {
    Write-Host "[ERROR] Python not found on PATH." -ForegroundColor Red
    exit 1
}
$pyVer = (& python --version 2>&1)
Write-Host "[OK] Python: $pyVer" -ForegroundColor Green

Push-Location $RepoRoot
& python -c "import fastapi, uvicorn, sqlite3, pydantic" 2>$null
$depsOk = ($LASTEXITCODE -eq 0)
Pop-Location
if (-not $depsOk) {
    Write-Host "[ERROR] Missing backend Python dependencies. Run: pip install -r backend/requirements.txt" -ForegroundColor Red
    exit 1
}
Write-Host "[OK] Backend FastAPI + SQLite dependencies verified." -ForegroundColor Green

# 2. Frontend Node & Packages Check
$npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npmCmd) {
    Write-Host "[ERROR] npm.cmd not found on PATH. Install Node.js LTS." -ForegroundColor Red
    exit 1
}
$nodeVer = (& node --version 2>&1)
Write-Host "[OK] Node.js: $nodeVer" -ForegroundColor Green

if (-not (Test-Path (Join-Path $FrontendDir "node_modules"))) {
    Write-Host "[WARN] frontend/node_modules missing. Installing dependencies via npm.cmd ci..." -ForegroundColor Yellow
    Push-Location $FrontendDir
    & npm.cmd ci --no-audit --no-fund
    $ciExit = $LASTEXITCODE
    Pop-Location
    if ($ciExit -ne 0) {
        Write-Host "[ERROR] npm.cmd ci failed." -ForegroundColor Red
        exit 1
    }
}
Write-Host "[OK] Frontend packages verified." -ForegroundColor Green

# 3. Ollama & qwen3:4b Check (non-fatal if offline)
$ollamaOnline = $false
$modelReady = $false
try {
    $tags = Invoke-RestMethod -Uri "$($OllamaUrl.TrimEnd('/'))/api/tags" -Method Get -TimeoutSec 3
    $ollamaOnline = $true
    $names = @($tags.models | ForEach-Object { $_.name })
    foreach ($n in $names) {
        if ($n -eq $Model -or $n.StartsWith("$Model`:") -or $Model.StartsWith($n)) {
            $modelReady = $true
            break
        }
    }
} catch {
    $ollamaOnline = $false
}

if ($ollamaOnline -and $modelReady) {
    Write-Host "[OK] Ollama online with configured model '$Model' ready." -ForegroundColor Green
    if ($Warmup) {
        Write-Host "[INFO] Warming up '$Model' into local memory..." -ForegroundColor Cyan
        try {
            $warmBody = @{
                model = $Model
                prompt = "OK"
                stream = $false
                keep_alive = "10m"
                options = @{ num_predict = 1 }
            } | ConvertTo-Json -Depth 4
            $null = Invoke-RestMethod -Uri "$($OllamaUrl.TrimEnd('/'))/api/generate" -Method Post -ContentType "application/json" -Body $warmBody -TimeoutSec 45
            Write-Host "[OK] Model '$Model' warmed up." -ForegroundColor Green
        } catch {
            Write-Host "[WARN] Model warm-up timed out; it will load lazily on first LLM call." -ForegroundColor Yellow
        }
    }
} elseif ($ollamaOnline) {
    Write-Host "[WARN] Ollama is running, but '$Model' is not installed. Run: ollama pull $Model" -ForegroundColor Yellow
    Write-Host "       Deterministic traversal, Atlas, Source Vault, Conflict Radar, Stress Lab, and Reports remain fully active." -ForegroundColor Gray
} else {
    Write-Host "[WARN] Ollama offline at $OllamaUrl. Freeform LLM extraction/planning is paused;" -ForegroundColor Yellow
    Write-Host "       deterministic graph traversal, Atlas, Source Vault, Conflict Radar, Stress Lab, and Reports remain active." -ForegroundColor Gray
}

if ($CheckOnly) {
    Write-Host "Preflight check complete (-CheckOnly specified)." -ForegroundColor Cyan
    exit 0
}

# 4. Launch Backend & Frontend Processes
Write-Host ""
Write-Host "Starting NOESIS Backend (http://127.0.0.1:8000) & Frontend (http://localhost:5173)..." -ForegroundColor Cyan

$backendProc = Start-Process -FilePath "python" -ArgumentList @("-m", "uvicorn", "backend.app.main:app", "--host", "127.0.0.1", "--port", "8000") -WorkingDirectory $RepoRoot -PassThru
$frontendProc = Start-Process -FilePath "npm.cmd" -ArgumentList @("run", "dev") -WorkingDirectory $FrontendDir -PassThru

$healthOk = $false
for ($i = 0; $i -lt 40; $i++) {
    try {
        $h = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/v1/health" -Method Get -TimeoutSec 2
        if ($h.status -eq "healthy") {
            $healthOk = $true
            break
        }
    } catch {
        Start-Sleep -Milliseconds 500
    }
}

if ($healthOk) {
    Write-Host "[READY] NOESIS is running:" -ForegroundColor Green
    Write-Host "        UI App:  http://localhost:5173"
    Write-Host "        API Doc: http://127.0.0.1:8000/docs"
    Write-Host "Press Enter in this window to stop both services cleanly."
    Read-Host | Out-Null
} else {
    Write-Host "[WARN] Backend health endpoint did not respond in time; check spawned windows." -ForegroundColor Yellow
    Write-Host "Press Enter to stop processes."
    Read-Host | Out-Null
}

try {
    if ($frontendProc -and -not $frontendProc.HasExited) { Stop-Process -Id $frontendProc.Id -Force }
} catch {}
try {
    if ($backendProc -and -not $backendProc.HasExited) { Stop-Process -Id $backendProc.Id -Force }
} catch {}
