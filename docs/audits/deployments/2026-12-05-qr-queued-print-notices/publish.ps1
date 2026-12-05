# Publishes ONE step of the "QR Code on its way" release (PR 126). Run the steps in this order:
#   parent, functions, sims
# From Windows PowerShell:
#   powershell -ExecutionPolicy Bypass -File "<this file>" parent
# No rules and no indexes step: qr_print_notices is closed to clients by the live rules' default deny (no catch-all
# match exists) and its query uses equality filters only.
# The Parent App goes FIRST: the old Parent bundle shows blank chips for the new "queued" and "done" rows.
param([Parameter(Mandatory = $true)][ValidateSet('parent', 'functions', 'sims')][string]$Step)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$wt = (Resolve-Path (Join-Path $here '..\..\..')).Path
$main = (Resolve-Path (Join-Path $wt '..\..\..')).Path
$parentTree = Join-Path $main '.claude\worktrees\temp-pass-parent'
$env:NODE_OPTIONS = '--dns-result-order=ipv4first'
$env:FUNCTIONS_DISCOVERY_TIMEOUT = '120'
# OneDrive locks old folders under .git\worktrees, so Git's automatic cleanup after a fetch asks
# "Should I try again? (y/n)" forever. Switch it off for this script and everything it starts.
$env:GIT_CONFIG_COUNT = '2'
$env:GIT_CONFIG_KEY_0 = 'gc.auto'; $env:GIT_CONFIG_VALUE_0 = '0'
$env:GIT_CONFIG_KEY_1 = 'maintenance.auto'; $env:GIT_CONFIG_VALUE_1 = 'false'

function Invoke-Checked([string]$what) { if ($LASTEXITCODE -ne 0) { throw "ABORT: $what" } }
function Confirm-Publish([string]$summary) {
    Write-Host ''
    Write-Host "About to publish to project bnhs-sims: $summary" -ForegroundColor Cyan
    if ((Read-Host 'Type Y to publish') -ne 'Y') { Write-Host 'Not published.'; exit 1 }
}

Set-Location $wt
Write-Host "Pre-flight for '$Step' (read-only)..."
node (Join-Path $here 'check-live.cjs') before $Step
Invoke-Checked 'production is not in the expected state. Nothing was published.'
if ($Step -ne 'parent') {
    node (Join-Path $here 'manifest.mjs') check $Step
    Invoke-Checked 'prepared files changed since preparation. Nothing was published.'
}

$dist = $null
switch ($Step) {
    'parent' {
        git -C $parentTree fetch origin master
        Invoke-Checked 'could not fetch master'
        # The Parent App is built from merged master, never from this branch (AGENTS.md).
        $merged = git -C $parentTree show 'origin/master:parent/src/strings.js' | Select-String -SimpleMatch 'qrBlockedQueued'
        if (-not $merged) { throw 'ABORT: PR 126 is not merged into master yet. Merge it on GitHub, then run this step again.' }
        git -C $parentTree checkout --detach origin/master
        Invoke-Checked 'could not update the Parent checkout'
        $env:PARENT_ENV_DIR = Join-Path $main 'parent'
        Confirm-Publish 'the Parent App (hosting:parent), built fresh from merged master (QR Code on its way, Waiting for print, QR Code printing is done)'
        Set-Location $parentTree
        npm run deploy:parent -- --message 'Parent App: QR Code on its way, Waiting for print and QR Code printing is done rows (PR 126)'
        Invoke-Checked 'firebase deploy failed'
        $dist = Join-Path $parentTree 'parent\dist'; $site = 'https://bnhs-parent.web.app'
    }
    'functions' {
        # By name only; never "--only functions" alone (master holds the coordinator rollout).
        $names = 'getQrReprintRequestsFn', 'requestQrReprintsFn', 'onIdCardBatchDeleted', 'onIdCardApprovedDeleted'
        $only = ($names | ForEach-Object { "functions:$_" }) -join ','
        if (-not (Test-Path (Join-Path $here 'functions\backend\functions\node_modules'))) { throw 'ABORT: the functions node_modules link is missing.' }
        Confirm-Publish "$($names.Count) functions by name: $($names -join ', ')"
        Write-Host 'If Firebase asks about retry policies for new triggers, answer y. Answer N to any question about DELETING functions.' -ForegroundColor Yellow
        $envFile = Join-Path $here 'functions\backend\functions\.env'
        'PORTAL_URL=https://bnhs-parent.web.app' | Out-File -Encoding ascii $envFile
        try {
            npx firebase deploy --config (Join-Path $here 'functions\firebase.json') --project bnhs-sims --only $only
            Invoke-Checked 'firebase deploy failed. Run this step again only after reading the error.'
        } finally { Remove-Item $envFile -Force -Confirm:$false }
    }
    'sims' {
        node (Join-Path $here 'check-bundle.mjs') (Join-Path $here 'sims\tree\sims\dist-tree') (Join-Path $main '.env')
        Invoke-Checked 'the SIMS bundle has no reCAPTCHA key or has emulator addresses. Nothing was published.'
        Confirm-Publish 'SIMS (hosting:sims), the live 2026-12-04 release plus the Mark as printed adviser notice'
        npx firebase deploy --config (Join-Path $here 'sims\firebase.json') --project bnhs-sims --only hosting:sims --message 'SIMS: Mark as printed tells advisers QR Code printing is done (PR 126)'
        Invoke-Checked 'firebase deploy failed'
        $dist = Join-Path $here 'sims\tree\sims\dist-tree'; $site = 'https://bnhs-sims.web.app'
    }
}

Start-Sleep -Seconds 10
Set-Location $wt
if ($dist) {
    node (Join-Path $here 'verify-hosting.mjs') $dist $site --json (Join-Path $here "$Step-live-verification.json")
    Invoke-Checked "LIVE CHECK FAILED for $Step. Wait a minute and re-run verify-hosting.mjs, or roll back in the Firebase console (Hosting > Release history)."
    if ($Step -eq 'parent') { node (Join-Path $here 'check-live.cjs') after parent; Invoke-Checked 'the Parent App does not hold the new text.' }
} else {
    node (Join-Path $here 'check-live.cjs') after $Step
    Invoke-Checked "the live check after '$Step' failed. Do not continue to the next step."
}
Write-Host "Step '$Step' published and verified." -ForegroundColor Green
