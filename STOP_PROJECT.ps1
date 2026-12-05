<#
.SYNOPSIS
  Safely stops every Chain of Consequences service running from THIS project folder.
.DESCRIPTION
  - Stops the web app (Next.js) and the local Hardhat chain started from this folder.
  - Stops this project's PostgreSQL gracefully with pg_ctl (fast shutdown), so no data is lost
    and no crash recovery is needed on the next start.
  - Only touches processes whose executable or command line points into this folder, or that
    are recorded in .local\run.json. Other Node.js apps and PostgreSQL installations are left alone.
  - Never deletes database data (.local\pgdata).
.PARAMETER DryRun
  Only list what would be stopped.
.EXAMPLE
  .\STOP_PROJECT.ps1
#>
param([switch]$DryRun)
$ErrorActionPreference = "Continue"
$root = $PSScriptRoot
$rootFwd = $root.Replace('\', '/')
$dataDir = Join-Path $root ".local\pgdata"
$pidFile = Join-Path $dataDir "postmaster.pid"
$runFile = Join-Path $root ".local\run.json"
$pgCtl = Join-Path $root "node_modules\@embedded-postgres\windows-x64\native\bin\pg_ctl.exe"

function Write-Step([string]$msg) { Write-Host "[stop] $msg" }

function Test-ProjectProcess($proc) {
  if ($null -eq $proc) { return $false }
  $cmd = [string]$proc.CommandLine
  $exe = [string]$proc.ExecutablePath
  return ($cmd.IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0) -or
         ($cmd.IndexOf($rootFwd, [StringComparison]::OrdinalIgnoreCase) -ge 0) -or
         ($exe.IndexOf($root, [StringComparison]::OrdinalIgnoreCase) -ge 0)
}

$all = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
$byId = @{}
foreach ($p in $all) { $byId[[int]$p.ProcessId] = $p }

# 1. The orchestrator (node scripts/dev.mjs) recorded in .local\run.json.
$targets = New-Object System.Collections.ArrayList
if (Test-Path $runFile) {
  try {
    $run = Get-Content $runFile -Raw | ConvertFrom-Json
    $o = $byId[[int]$run.orchestratorPid]
    if ($null -ne $o -and $o.Name -eq "node.exe" -and ([string]$o.CommandLine) -match "dev\.mjs") {
      [void]$targets.Add($o)
    }
  } catch { Write-Step "Could not read .local\run.json; continuing with process discovery." }
}

# 2. Node.js processes started from this folder (Hardhat node, Next.js server, workers).
foreach ($p in $all) {
  if ($p.Name -eq "node.exe" -and [int]$p.ProcessId -ne $PID -and (Test-ProjectProcess $p)) {
    if (-not ($targets | Where-Object { $_.ProcessId -eq $p.ProcessId })) { [void]$targets.Add($p) }
  }
}

# 3. This project's PostgreSQL (from its lock file, verified by executable path).
$pgMain = $null
if (Test-Path $pidFile) {
  $pgPid = 0
  [void][int]::TryParse(((Get-Content $pidFile -TotalCount 1) -as [string]).Trim(), [ref]$pgPid)
  $cand = $byId[$pgPid]
  if ($null -ne $cand -and $cand.Name -eq "postgres.exe" -and (Test-ProjectProcess $cand)) { $pgMain = $cand }
}
$pgAll = @($all | Where-Object { $_.Name -eq "postgres.exe" -and (Test-ProjectProcess $_) })

if ($targets.Count -eq 0 -and $null -eq $pgMain -and $pgAll.Count -eq 0) {
  Write-Step "No Chain of Consequences services are running from $root."
  if ((Test-Path $runFile) -and -not $DryRun) { Remove-Item $runFile -Force }
  exit 0
}

foreach ($t in $targets) {
  $short = ([string]$t.CommandLine)
  if ($short.Length -gt 110) { $short = $short.Substring(0, 110) + "..." }
  Write-Step ("Found node  PID {0,-6} {1}" -f $t.ProcessId, $short)
}
if ($null -ne $pgMain) { Write-Step ("Found PostgreSQL PID {0} (data: .local\pgdata, {1} processes)" -f $pgMain.ProcessId, $pgAll.Count) }
elseif ($pgAll.Count -gt 0) { Write-Step ("Found {0} PostgreSQL processes from this folder without a matching lock file" -f $pgAll.Count) }

if ($DryRun) { Write-Step "Dry run: nothing was stopped."; exit 0 }

# 1. Stop PostgreSQL FIRST and gracefully. It is a child of the orchestrator, so ending the
#    orchestrator's process tree first would force-kill it.
if ($null -ne $pgMain -or $pgAll.Count -gt 0) {
  $stopped = $false
  if (Test-Path $pgCtl) {
    & $pgCtl stop -D $dataDir -m fast -w -t 30 2>$null | Out-Null
    $stopped = ($LASTEXITCODE -eq 0)
  }
  Start-Sleep -Milliseconds 500
  $left = @(Get-CimInstance Win32_Process -Filter "Name='postgres.exe'" -ErrorAction SilentlyContinue | Where-Object { Test-ProjectProcess $_ })
  if ($stopped -and $left.Count -eq 0) {
    Write-Step "PostgreSQL stopped cleanly with pg_ctl (data in .local\pgdata kept)."
  } elseif ($left.Count -eq 0) {
    Write-Step "PostgreSQL has stopped (data in .local\pgdata kept)."
  } else {
    Write-Step "PostgreSQL did not stop gracefully within 30 s; ending its remaining processes from this folder."
    foreach ($p in $left) { & taskkill.exe /PID $p.ProcessId /T /F 2>$null | Out-Null }
    Write-Step "PostgreSQL processes ended. Data in .local\pgdata is kept; PostgreSQL recovers automatically on the next start."
  }
}

# 2. Stop the web app, chain and orchestrator. They hold no data (the chain is in memory by design).
foreach ($t in $targets) {
  if (Get-Process -Id $t.ProcessId -ErrorAction SilentlyContinue) {
    & taskkill.exe /PID $t.ProcessId /T /F 2>$null | Out-Null
  }
}
if ($targets.Count -gt 0) { Write-Step "Stopped the web app, local chain and orchestrator processes." }

if (Test-Path $runFile) { Remove-Item $runFile -Force }

# Verify.
Start-Sleep -Milliseconds 500
$remaining = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
  ($_.Name -eq "node.exe" -or $_.Name -eq "postgres.exe") -and [int]$_.ProcessId -ne $PID -and (Test-ProjectProcess $_)
})
if ($remaining.Count -eq 0) {
  Write-Step "All Chain of Consequences services are stopped."
  exit 0
}
Write-Step ("Still running: PIDs {0}" -f (($remaining | ForEach-Object { $_.ProcessId }) -join ", "))
exit 1
