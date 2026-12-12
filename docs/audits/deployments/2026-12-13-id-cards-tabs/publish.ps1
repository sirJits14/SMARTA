# Publishes the ID Cards reorganization (PR 138) to SIMS hosting. Nothing else.
# From Windows PowerShell:
#   powershell -ExecutionPolicy Bypass -File "<this file>"
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$wt = (Resolve-Path (Join-Path $here '..\..\..')).Path
$main = (Resolve-Path (Join-Path $wt '..\..\..')).Path
$env:NODE_OPTIONS = '--dns-result-order=ipv4first'

function Invoke-Checked([string]$what) { if ($LASTEXITCODE -ne 0) { throw "ABORT: $what" } }

Set-Location $wt
Write-Host 'Pre-flight (read-only)...'
node (Join-Path $here 'check-live.cjs')
Invoke-Checked 'the live SIMS release is not the one this was built on. Nothing was published.'
node (Join-Path $here 'manifest.mjs') check
Invoke-Checked 'prepared files changed since preparation. Nothing was published.'
node (Join-Path $here 'sims\check-bundle.mjs') (Join-Path $here 'sims\tree\sims\dist-new') (Join-Path $main '.env')
Invoke-Checked 'the bundle check failed. Nothing was published.'

Write-Host ''
Write-Host 'About to publish to project bnhs-sims: SIMS (hosting:sims) with the reorganized ID Cards page' -ForegroundColor Cyan
if ((Read-Host 'Type Y to publish') -ne 'Y') { Write-Host 'Not published.'; exit 1 }
npx firebase deploy --config (Join-Path $here 'sims\firebase.id-cards-sims-release.json') --project bnhs-sims --only hosting:sims --message 'ID Cards in two groups with tabs by step (PR 138)'
Invoke-Checked 'firebase deploy failed'

Start-Sleep -Seconds 10
node (Join-Path $here 'verify-hosting.mjs') (Join-Path $here 'sims\tree\sims\dist-new') 'https://bnhs-sims.web.app' --json (Join-Path $here 'sims-live-verification.json')
Invoke-Checked 'LIVE CHECK FAILED. Wait a minute and re-run verify-hosting.mjs, or roll back in the Firebase console (Hosting > Release history).'
Write-Host 'Published and verified.' -ForegroundColor Green
