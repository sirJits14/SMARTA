# Publishes the Parent App (hosting:parent) from merged master c1dc245 (PR 119, Class tab options as icon tiles).
#   powershell -ExecutionPolicy Bypass -File "<this file>"
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$wt = (Resolve-Path (Join-Path $here '..\..\..')).Path
$main = (Resolve-Path (Join-Path $wt '..\..\..')).Path
$parentTree = Join-Path $main '.claude\worktrees\temp-pass-parent'
$preparedMaster = 'c1dc245'
$baseVersion = '7ffa33bd2199508c'
$env:NODE_OPTIONS = '--dns-result-order=ipv4first'
$env:GIT_CONFIG_COUNT = '2'
$env:GIT_CONFIG_KEY_0 = 'gc.auto'; $env:GIT_CONFIG_VALUE_0 = '0'
$env:GIT_CONFIG_KEY_1 = 'maintenance.auto'; $env:GIT_CONFIG_VALUE_1 = 'false'
function Invoke-Checked([string]$what) { if ($LASTEXITCODE -ne 0) { throw "ABORT: $what" } }

git -C $parentTree fetch origin master
Invoke-Checked 'could not fetch master'
$newer = git -C $parentTree log --oneline "$preparedMaster..origin/master" -- parent shared scripts/buildParentRelease.mjs
if ($newer) { throw "ABORT: master has newer Parent changes than this release was checked on: $($newer -join '; ')" }
$live = (Invoke-RestMethod 'https://bnhs-parent.web.app/' -Headers @{ 'Cache-Control' = 'no-cache' })
if ($live -notmatch 'index-DIl_2tlL\.js') { throw "ABORT: the live Parent App is not the expected base (version $baseVersion, index-DIl_2tlL.js)." }
git -C $parentTree checkout --detach origin/master
Invoke-Checked 'could not update the Parent checkout'
$env:PARENT_ENV_DIR = Join-Path $main 'parent'
Write-Host ''
Write-Host 'About to publish to project bnhs-sims: the Parent App (hosting:parent), built fresh from merged master (Class tab options as icon tiles)' -ForegroundColor Cyan
if ((Read-Host 'Type Y to publish') -ne 'Y') { Write-Host 'Not published.'; exit 1 }
Set-Location $parentTree
npm run deploy:parent -- --message 'Parent App: Class tab options as icon tiles (PR 119)'
Invoke-Checked 'firebase deploy failed'
Start-Sleep -Seconds 10
node (Join-Path $here 'verify-hosting.mjs') (Join-Path $parentTree 'parent\dist') 'https://bnhs-parent.web.app' --json (Join-Path $here 'parent-live-verification.json')
Invoke-Checked 'LIVE CHECK FAILED. Wait a minute and re-run verify-hosting.mjs, or roll back in the Firebase console (Hosting > Release history).'
Write-Host 'Published and verified.' -ForegroundColor Green
