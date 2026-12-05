<#
.SYNOPSIS
  Starts the complete Chain of Consequences stack locally on Windows (PowerShell 5.1 or 7).
.DESCRIPTION
  1. Checks Node.js (22 or newer) and npm.
  2. If this project's stack is already running and healthy, opens it instead of starting a duplicate.
  3. Checks the dependencies in the root, contracts\ and web\ folders. Missing or incomplete
     node_modules folders are reinstalled from the lockfiles with "npm ci". A damaged folder is
     renamed to a timestamped backup first (never deleted).
  4. Creates .env with random local secrets on the first run only (never overwrites it).
  5. Reports which programs hold the ports the stack needs.
  6. Runs scripts\dev.mjs: starts or reuses PostgreSQL, starts or reuses the local chain, deploys the
     contracts when needed, applies migrations, seeds, starts the web app, waits until /api/health
     reports database, chain and contracts as ok, prints the URL and opens it in the browser.
  Press Ctrl+C to stop everything this run started. To stop everything from any window: .\STOP_PROJECT.ps1
.PARAMETER Production
  Build and run the optimised production server instead of the development server.
.PARAMETER NoBrowser
  Do not open the browser when the app is ready.
.PARAMETER Repair
  Reinstall all dependencies from the lockfiles (the old folders are kept as backups).
#>
param([switch]$Production, [switch]$NoBrowser, [switch]$Repair)
$ErrorActionPreference = "Continue"
Set-Location -Path $PSScriptRoot
$root = $PSScriptRoot

function Write-Step([string]$msg) { Write-Host "[start] $msg" }
function Stop-WithError([string]$msg) { Write-Host "[start] ERROR: $msg" -ForegroundColor Red; exit 1 }

# --- 1. Tools -----------------------------------------------------------------------------------
if ($null -eq (Get-Command node -ErrorAction SilentlyContinue)) { Stop-WithError "Node.js 22 or newer is required: https://nodejs.org" }
if ($null -eq (Get-Command npm -ErrorAction SilentlyContinue)) { Stop-WithError "npm was not found. Reinstall Node.js from https://nodejs.org" }
$nodeVersion = (& node --version).Trim()
$major = [int]($nodeVersion.TrimStart("v").Split(".")[0])
if ($major -lt 22) { Stop-WithError "Node.js 22 or newer is required (found $nodeVersion)." }
Write-Step "Node.js $nodeVersion, npm $((& npm --version).Trim())"

# --- 2. Already running? ------------------------------------------------------------------------
$runFile = Join-Path $root ".local\run.json"
if ((Test-Path $runFile) -and -not $Repair) {
  try {
    $run = Get-Content $runFile -Raw | ConvertFrom-Json
    $orch = Get-Process -Id ([int]$run.orchestratorPid) -ErrorAction SilentlyContinue
    if ($null -ne $orch -and $orch.ProcessName -eq "node" -and $run.url) {
      $h = Invoke-RestMethod -Uri "$($run.url)/api/health" -TimeoutSec 5 -ErrorAction Stop
      if ($h.database -eq "ok" -and $h.chain.status -eq "ok" -and $h.contract -eq "ok") {
        Write-Step "Chain of Consequences is already running at $($run.url) (orchestrator PID $($run.orchestratorPid))."
        Write-Step "Nothing new was started. To stop it: .\STOP_PROJECT.ps1"
        if (-not $NoBrowser) { Start-Process $run.url }
        exit 0
      }
    }
  } catch { }
}

# --- 3. Dependencies ----------------------------------------------------------------------------
# Files that must exist for each folder's install to be considered complete.
$required = @{
  "."         = @("node_modules\.package-lock.json", "node_modules\embedded-postgres\package.json", "node_modules\viem\package.json",
                  "node_modules\@embedded-postgres\windows-x64\native\bin\postgres.exe", "node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe")
  "contracts" = @("node_modules\.package-lock.json", "node_modules\hardhat\package.json", "node_modules\@openzeppelin\contracts\package.json",
                  "node_modules\@nomicfoundation\edr\package.json", "node_modules\@nomicfoundation\edr-win32-x64-msvc\edr.win32-x64-msvc.node")
  "web"       = @("node_modules\.package-lock.json", "node_modules\next\package.json", "node_modules\prisma\package.json",
                  "node_modules\@prisma\client\package.json", "node_modules\tsx\package.json", "node_modules\pg\package.json")
}

function Test-ProjectServicesRunning {
  $hits = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    ($_.Name -eq "node.exe" -or $_.Name -eq "postgres.exe") -and $_.ProcessId -ne $PID -and
    (([string]$_.CommandLine).IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or
     ([string]$_.CommandLine).IndexOf($root.Replace('\', '/'), [StringComparison]::OrdinalIgnoreCase) -ge 0 -or
     ([string]$_.ExecutablePath).IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0)
  })
  return ($hits.Count -gt 0)
}

foreach ($dir in @(".", "contracts", "web")) {
  $label = if ($dir -eq ".") { "root" } else { $dir }
  $nm = Join-Path (Join-Path $root $dir) "node_modules"
  $missing = @($required[$dir] | Where-Object { -not (Test-Path (Join-Path (Join-Path $root $dir) $_)) })
  if ((Test-Path $nm) -and $missing.Count -eq 0 -and -not $Repair) {
    Write-Step "Dependencies OK: $label"
    continue
  }
  if (Test-Path $nm) {
    if ($missing.Count -gt 0) { Write-Step "Dependencies in $label are incomplete (missing: $($missing[0]))." }
    # Running services lock native files (PostgreSQL DLLs, Hardhat's EDR module); stop them first.
    if (Test-ProjectServicesRunning) {
      Write-Step "Stopping this project's running services so their files can be replaced..."
      & (Join-Path $root "STOP_PROJECT.ps1")
    }
    $backup = "node_modules_backup_" + (Get-Date -Format "yyyyMMddHHmmss")
    try {
      Rename-Item -Path $nm -NewName $backup -ErrorAction Stop
      Write-Step "Kept the old folder as $label\$backup"
    } catch {
      Stop-WithError "Could not rename $nm ($($_.Exception.Message)). A program still has files open in it; close it or run .\STOP_PROJECT.ps1, then retry."
    }
  }
  Write-Step "Installing dependencies in $label from the lockfile (npm ci)..."
  Push-Location (Join-Path $root $dir)
  & npm ci --no-fund
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) { Stop-WithError "npm ci failed in $label (exit $code). See the npm output above." }
}

# Native modules must load, not just exist.
Push-Location (Join-Path $root "contracts")
& node -e "require('@nomicfoundation/edr')" 2>$null
$edrOk = ($LASTEXITCODE -eq 0)
Pop-Location
if (-not $edrOk) { Stop-WithError "Hardhat's native EDR module does not load. Run: .\start-local.ps1 -Repair" }

# --- 4. Local configuration ---------------------------------------------------------------------
& node scripts/setup.mjs
if ($LASTEXITCODE -ne 0) { Stop-WithError "scripts/setup.mjs failed." }

# --- 5. Ports -----------------------------------------------------------------------------------
$ports = @{ 54329 = "PostgreSQL"; 8545 = "local chain"; 3000 = "web app" }
foreach ($port in $ports.Keys) {
  $conn = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($null -eq $conn) { continue }
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)" -ErrorAction SilentlyContinue
  $mine = $false
  if ($null -ne $p) {
    $mine = (([string]$p.CommandLine).IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0) -or
            (([string]$p.CommandLine).IndexOf($root.Replace('\', '/'), [StringComparison]::OrdinalIgnoreCase) -ge 0) -or
            (([string]$p.ExecutablePath).IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0)
  }
  if ($mine) { Write-Step "Port $port ($($ports[$port])): this project's service is already running; it will be reused." }
  else { Write-Step "Port $port ($($ports[$port])): used by another program ($($p.Name), PID $($conn.OwningProcess)). The start script will work around it or explain." }
}

# --- 6. Start -----------------------------------------------------------------------------------
$devArgs = @("scripts/dev.mjs")
if ($Production) { $devArgs += "--production" }
if (-not $NoBrowser) { $devArgs += "--open" }
Write-Step "Starting the stack (Ctrl+C stops everything this run started)..."
& node @devArgs
exit $LASTEXITCODE
