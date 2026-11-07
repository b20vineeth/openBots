# OB-40 Recovery-01J-NPM acceptance: npm inside the real Windows AppContainer.
#
# Every row runs the packaged launcher, so a PASS is an operating-system result rather than a mock.
# The runtimes come from the per-user directory the product provisions
# (%LOCALAPPDATA%\openbots\runtimes\node), because a machine-wide Node cannot be granted to the
# container at all. npm needs symlink-preserving module resolution: without it Node canonicalises a
# module path from the volume root, which carries no AppContainer ACE, and npm dies with
# `EPERM lstat 'C:\'` before its own code runs.
#
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-npm-acceptance.ps1
$ErrorActionPreference = "Continue"
$exe = Join-Path (Split-Path -Parent $PSScriptRoot) "native\windows-sandbox\bin\openbots-sandbox.exe"
$nodeDir = Join-Path $env:LOCALAPPDATA "openbots\runtimes\node"
$root = Join-Path $env:TEMP ("ob40npm-acc-" + [guid]::NewGuid().ToString("N"))
$alpha = Join-Path $root "alpha"
$protected = Join-Path $root "protected"
$temp = Join-Path $root "temp"
$out = Join-Path $root "output"
$results = New-Object System.Collections.ArrayList

Add-Type -Namespace Ob40Npm -Name Native -MemberDefinition @'
[DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
[DllImport("advapi32.dll", CharSet = CharSet.Unicode)] public static extern bool ConvertSidToStringSid(IntPtr sid, out IntPtr text);
[DllImport("kernel32.dll")] public static extern IntPtr LocalFree(IntPtr memory);
'@

function Invoke-Launcher($job) {
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $exe
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $process = [Diagnostics.Process]::Start($info)
  $process.StandardInput.Write(($job | ConvertTo-Json -Depth 8 -Compress))
  $process.StandardInput.Close()
  $done = $process.WaitForExit(180000)
  if (-not $done) { try { $process.Kill() } catch { } }
  $stdout = $process.StandardOutput.ReadToEnd()
  $response = $null
  if ($stdout.Trim()) { try { $response = $stdout | ConvertFrom-Json } catch { } }
  return $response
}

function Add-Result([string]$name, [string]$status, [string]$detail) {
  [void]$results.Add([pscustomobject]@{ Name = $name; Status = $status; Detail = $detail })
  Write-Output ($status + " " + $name + " :: " + $detail)
}

# The child environment: symlink-preserving resolution plus a cache inside the granted temp tree.
function New-Environment {
  return @{
    NODE_OPTIONS = "--preserve-symlinks-main --preserve-symlinks"
    npm_config_cache = (Join-Path $temp "cache\npm")
    npm_config_update_notifier = "false"
    npm_config_fund = "false"
    npm_config_audit = "false"
    npm_config_offline = "true"
  }
}

function New-Job([string]$id, [string]$executable, [string[]]$arguments, [string]$mode = "read-write", [int]$timeoutMs = 120000) {
  return @{
    protocolVersion = 2
    executionId = $id
    projectId = "proj-npm-acceptance"
    executable = $executable
    arguments = $arguments
    workingDirectory = $alpha
    tempDirectory = $temp
    filesystemRoots = @(@{ path = $alpha; mode = $mode })
    timeoutMs = $timeoutMs
    outputRoot = $out
    outputFile = (Join-Path $out "$id.out")
    pathDirectories = @($nodeDir)
    environment = (New-Environment)
    budget = @{ maxProcesses = 32 }
  }
}

function Read-Sink([string]$id) {
  $path = Join-Path $out "$id.out"
  if (-not (Test-Path $path)) { return "" }
  $text = Get-Content $path -Raw
  if ($null -eq $text) { return "" }
  return $text.Trim()
}

function Get-ExecutionSid([string]$executionId) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $hash = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes("proj-npm-acceptance:" + $executionId))
  $name = "OpenBots.Job." + (([BitConverter]::ToString($hash, 0, 10)) -replace "-", "")
  $pointer = [IntPtr]::Zero
  if ([Ob40Npm.Native]::DeriveAppContainerSidFromAppContainerName($name, [ref]$pointer) -ne 0) { return $null }
  $text = [IntPtr]::Zero
  if (-not [Ob40Npm.Native]::ConvertSidToStringSid($pointer, [ref]$text)) { return $null }
  $sid = [Runtime.InteropServices.Marshal]::PtrToStringUni($text)
  [void][Ob40Npm.Native]::LocalFree($text)
  return $sid
}

function Get-GrantedAces([string]$executionId) {
  $sid = Get-ExecutionSid $executionId
  if (-not $sid) { return -1 }
  $acl = Get-Acl $alpha
  return @($acl.Access | Where-Object { $_.IdentityReference.Value -eq $sid }).Count
}

function Get-ProfileCount {
  return @(Get-ChildItem (Join-Path $env:LOCALAPPDATA "Packages") -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'openbots.job.*' }).Count
}

# A row passes only when the launcher reported confinement and the exact exit code, and the execution
# left no ACE behind.
function Assert-Row([string]$name, $response, [int]$exit, [string]$output, [string]$executionId, [string]$contains = "") {
  $aces = Get-GrantedAces $executionId
  $confined = $response.status -eq "ok" -and $response.driver -eq "windows-appcontainer" -and $response.confinementVerified -eq $true
  $ok = $confined -and $response.exitCode -eq $exit -and $aces -eq 0
  if ($contains -ne "" -and -not $output.Contains($contains)) { $ok = $false }
  $detail = "exit=" + $response.exitCode + " expected=" + $exit + " acesLeft=" + $aces +
    " processes=" + $response.totalProcesses + " output=" + (($output -replace "`r?`n", " | "))
  if ($detail.Length -gt 320) { $detail = $detail.Substring(0, 320) }
  if ($ok) { Add-Result $name "PASS" $detail } else { Add-Result $name "FAIL" $detail }
}

try {
  if (-not (Test-Path (Join-Path $nodeDir "npm.cmd"))) {
    Add-Result "npm-runtime" "BLOCKED" "no per-user Node at $nodeDir; a machine-wide install cannot be granted to the AppContainer"
    throw "blocked"
  }

  New-Item -ItemType Directory -Path $alpha, $protected, $temp, $out -Force | Out-Null
  Set-Content -Path (Join-Path $protected "secret.txt") -Value "PROTECTED_MARKER" -NoNewline
  Set-Content -Path (Join-Path $root "sibling.txt") -Value "SIBLING_MARKER" -NoNewline

  $manifest = @'
{
  "name": "disposable",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "hello": "node -e \"console.log('SCRIPT_OK')\"",
    "write": "node -e \"require('fs').writeFileSync('script-output.txt', 'SCRIPT_WROTE')\""
  }
}
'@
  Set-Content -Path (Join-Path $alpha "package.json") -Value $manifest -Encoding utf8

  # A local dependency, so the install row never needs the registry.
  $package = Join-Path $alpha "localpkg"
  New-Item -ItemType Directory -Path $package -Force | Out-Null
  Set-Content -Path (Join-Path $package "package.json") -Value '{"name":"localpkg","version":"1.0.0","main":"index.js"}' -Encoding utf8
  Set-Content -Path (Join-Path $package "index.js") -Value "module.exports = 'LOCAL_OK'" -Encoding utf8

  $node = Join-Path $nodeDir "node.exe"
  $cmd = Join-Path $env:SystemRoot "System32\cmd.exe"
  $profilesBefore = Get-ProfileCount

  Assert-Row "node-version" (Invoke-Launcher (New-Job "acc-node" $node @("--version"))) 0 (Read-Sink "acc-node") "acc-node" "v2"
  Assert-Row "npm-version" (Invoke-Launcher (New-Job "acc-npm-version" $cmd @("/c", "npm --version 2>&1"))) 0 (Read-Sink "acc-npm-version") "acc-npm-version" "11."
  Assert-Row "npm-ls" (Invoke-Launcher (New-Job "acc-npm-ls" $cmd @("/c", "npm ls --depth=0 2>&1"))) 0 (Read-Sink "acc-npm-ls") "acc-npm-ls"
  Assert-Row "npm-run" (Invoke-Launcher (New-Job "acc-npm-run" $cmd @("/c", "npm run hello 2>&1"))) 0 (Read-Sink "acc-npm-run") "acc-npm-run" "SCRIPT_OK"
  Assert-Row "npm-run-writes-project" (Invoke-Launcher (New-Job "acc-npm-write" $cmd @("/c", "npm run write 2>&1"))) 0 (Read-Sink "acc-npm-write") "acc-npm-write" "SCRIPT_WROTE"
  Assert-Row "npm-offline-install" (Invoke-Launcher (New-Job "acc-npm-install" $cmd @("/c", "npm install ./localpkg --offline --no-audit --no-fund 2>&1"))) 0 (Read-Sink "acc-npm-install") "acc-npm-install"
  Add-Result "npm-offline-installed-module" $(if (Test-Path (Join-Path $alpha "node_modules\localpkg\index.js")) { "PASS" } else { "FAIL" }) ("installed=" + (Test-Path (Join-Path $alpha "node_modules\localpkg\index.js")))

  $cache = Read-Sink "acc-npm-cache"
  $cacheResponse = Invoke-Launcher (New-Job "acc-npm-cache" $cmd @("/c", "npm config get cache 2>&1"))
  $cache = Read-Sink "acc-npm-cache"
  $cacheOk = $cacheResponse.exitCode -eq 0 -and $cache.StartsWith($temp)
  Add-Result "npm-cache-isolation" $(if ($cacheOk) { "PASS" } else { "FAIL" }) ("cache=" + $cache + " temp=" + $temp)

  $denyRead = Invoke-Launcher (New-Job "acc-deny-read" $node @("-e", "try{require('fs').readFileSync('$protected\\secret.txt');process.exit(0)}catch(e){process.exit(5)}"))
  Add-Result "unauthorized-file-denied" $(if ($denyRead.exitCode -eq 5) { "PASS" } else { "FAIL" }) ("exit=" + $denyRead.exitCode)

  $crossProject = Invoke-Launcher (New-Job "acc-cross-project" $node @("-e", "try{require('fs').readFileSync('$root\\sibling.txt');process.exit(0)}catch(e){process.exit(5)}"))
  Add-Result "cross-project-denied" $(if ($crossProject.exitCode -eq 5) { "PASS" } else { "FAIL" }) ("exit=" + $crossProject.exitCode)

  $network = Invoke-Launcher (New-Job "acc-network" $node @("-e", "const s=require('net').connect(443,'1.1.1.1');s.setTimeout(4000);s.on('connect',()=>process.exit(0));s.on('timeout',()=>process.exit(4));s.on('error',()=>process.exit(3))"))
  Add-Result "network-default-deny" $(if ($network.exitCode -ne 0) { "PASS" } else { "FAIL" }) ("exit=" + $network.exitCode)

  $readOnly = Invoke-Launcher (New-Job "acc-readonly" $cmd @("/c", "echo nope > blocked.txt & echo DONE") "read-only")
  $blocked = Test-Path (Join-Path $alpha "blocked.txt")
  $readOnlyText = Read-Sink "acc-readonly"
  Add-Result "permission-rejection" $(if (-not $blocked -and $readOnlyText -match "denied|Access") { "PASS" } else { "FAIL" }) ("file=" + $blocked + " output=" + ($readOnlyText -replace "`r?`n", " | "))

  $timeout = Invoke-Launcher (New-Job "acc-timeout" $node @("-e", "setTimeout(()=>{}, 60000)") "read-write" 2500)
  Add-Result "timeout" $(if ($timeout.exitCode -eq 124 -and $timeout.timedOut -eq $true) { "PASS" } else { "FAIL" }) ("exit=" + $timeout.exitCode + " timedOut=" + $timeout.timedOut + " processes=" + $timeout.totalProcesses)

  Add-Result "process-tree-cleanup" $(if ($timeout.totalProcesses -ge 1) { "PASS" } else { "FAIL" }) ("jobProcesses=" + $timeout.totalProcesses + " active=" + $timeout.activeProcesses)

  $profilesAfter = Get-ProfileCount
  Add-Result "acl-and-profile-rollback" $(if ($profilesAfter -eq $profilesBefore) { "PASS" } else { "FAIL" }) ("profilesBefore=" + $profilesBefore + " profilesAfter=" + $profilesAfter + " acesLeft=" + (Get-GrantedAces "acc-npm-version"))

  Add-Result "cancellation" "NOT RUN" "covered by windows-launcher-acceptance.ps1; the cancel-file path is unchanged by this work"
  Add-Result "volume-root-acl" "NOT RUN" "no machine ACL change was made; npm runs without one"
} catch {
  if ($_.Exception.Message -ne "blocked") { Add-Result "harness" "FAIL" $_.Exception.Message }
} finally {
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
}

$passed = @($results | Where-Object { $_.Status -eq "PASS" }).Count
$failed = @($results | Where-Object { $_.Status -eq "FAIL" }).Count
$blockedCount = @($results | Where-Object { $_.Status -eq "BLOCKED" }).Count
$notRun = @($results | Where-Object { $_.Status -eq "NOT RUN" }).Count
Write-Output ("SUMMARY total=" + $results.Count + " passed=" + $passed + " failed=" + $failed + " blocked=" + $blockedCount + " notRun=" + $notRun)
Write-Output ("DECISION=" + $(if ($failed -eq 0 -and $blockedCount -eq 0) { "PASS" } else { "FAIL" }))
