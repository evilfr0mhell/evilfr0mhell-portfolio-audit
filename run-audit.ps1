$nodeCommand = Get-Command node.exe -All -ErrorAction SilentlyContinue | Where-Object {
  $versionOutput = & $_.Source --version 2>$null
  $LASTEXITCODE -eq 0 -and $versionOutput -match '^v(\d+)\.(\d+)\.' -and
    ([int]$Matches[1] -gt 22 -or ([int]$Matches[1] -eq 22 -and [int]$Matches[2] -ge 12))
} | Select-Object -First 1

if (-not $nodeCommand) {
  Write-Error 'Требуется Node.js 22.12 или новее.'
  exit 1
}

& $nodeCommand.Source (Join-Path $PSScriptRoot 'audit.js') @args
exit $LASTEXITCODE
