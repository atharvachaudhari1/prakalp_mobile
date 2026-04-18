# Stops whatever is listening on Metro's default port (8081).
$ErrorActionPreference = 'Stop'

$listeners = Get-NetTCPConnection -LocalPort 8081 -State Listen -ErrorAction SilentlyContinue
if (-not $listeners) {
  Write-Host 'Nothing is listening on port 8081.'
  exit 0
}

$pids = $listeners | Select-Object -ExpandProperty OwningProcess -Unique
foreach ($procId in $pids) {
  $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
  $name = if ($p) { $p.ProcessName } else { '?' }
  Write-Host "Stopping PID $procId ($name)..."
  Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
}

Write-Host 'Port 8081 should be free. Start Metro with: npm run start'
