# Publishes the one step of this release: the six QR reprint callables, by name, so a learner
# without a SIMS print record can be requested (PR 117). From Windows PowerShell:
#   powershell -ExecutionPolicy Bypass -File "<this file>"
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$wt = (Resolve-Path (Join-Path $here '..\..\..')).Path
$env:NODE_OPTIONS = '--dns-result-order=ipv4first'
$env:FUNCTIONS_DISCOVERY_TIMEOUT = '120'
function Invoke-Checked([string]$what) { if ($LASTEXITCODE -ne 0) { throw "ABORT: $what" } }

Set-Location $wt
Write-Host "Pre-flight (read-only)..."
node (Join-Path $here 'check-live.cjs') before functions
Invoke-Checked 'production is not in the expected state. Nothing was published.'
node (Join-Path $here 'manifest.mjs') check functions
Invoke-Checked 'prepared files changed since preparation. Nothing was published.'

# By name only; never "--only functions" alone (master holds the coordinator rollout).
$names = 'requestQrReprintsFn', 'withdrawQrReprintFn', 'getQrReprintRequestsFn', 'listQrReprintRequestsFn', 'approveQrReprintFn', 'declineQrReprintFn'
$only = ($names | ForEach-Object { "functions:$_" }) -join ','
if (-not (Test-Path (Join-Path $here 'functions\backend\functions\node_modules'))) { throw 'ABORT: the functions node_modules link is missing.' }
Write-Host ''
Write-Host "About to publish to project bnhs-sims: $($names.Count) functions by name: $($names -join ', ')" -ForegroundColor Cyan
if ((Read-Host 'Type Y to publish') -ne 'Y') { Write-Host 'Not published.'; exit 1 }
Write-Host 'Answer N to any question about DELETING functions.' -ForegroundColor Yellow
$envFile = Join-Path $here 'functions\backend\functions\.env'
'PORTAL_URL=https://bnhs-parent.web.app' | Out-File -Encoding ascii $envFile
try {
    npx firebase deploy --config (Join-Path $here 'functions\firebase.json') --project bnhs-sims --only $only
    Invoke-Checked 'firebase deploy failed. Run this step again only after reading the error.'
} finally { Remove-Item $envFile -Force -Confirm:$false }

Start-Sleep -Seconds 10
node (Join-Path $here 'check-live.cjs') after functions
Invoke-Checked "the live check after publishing failed."
Write-Host "Published and verified." -ForegroundColor Green
