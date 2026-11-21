# npm inside the Windows AppContainer: controlled reproduction matrix.
#
# Drives the packaged launcher directly, so every row is an operating-system result rather than a
# mock. Each row changes exactly one variable - shell, npm entry point, NODE_OPTIONS, or whether the
# working directory is a substituted drive - and records which stage stopped progressing.
#
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/npm-diagnostic.ps1
param(
  [int]$TimeoutMs = 45000,
  [string]$Report = ""
)

$ErrorActionPreference = "Continue"
$exe = Join-Path (Split-Path -Parent $PSScriptRoot) "native\windows-sandbox\bin\openbots-sandbox.exe"
$nodeDir = Join-Path $env:LOCALAPPDATA "openbots\runtimes\node"
$node = Join-Path $nodeDir "node.exe"
$npmCli = Join-Path $nodeDir "node_modules\npm\bin\npm-cli.js"
$cmd = Join-Path $env:SystemRoot "System32\cmd.exe"
$root = Join-Path $env:TEMP ("ob-npm-diag-" + [guid]::NewGuid().ToString("N"))
$alpha = Join-Path $root "alpha"
$temp = Join-Path $root "temp"
$out = Join-Path $root "output"
$resultRows = New-Object System.Collections.ArrayList
$drive = "Z:"

if (-not (Test-Path $npmCli)) {
  Write-Output "BLOCKED no per-user npm at $npmCli; a machine-wide install cannot be granted to the container"
  exit 2
}

function Invoke-Launcher($job) {
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $exe
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $started = [DateTime]::UtcNow
  $process = [Diagnostics.Process]::Start($info)
  $process.StandardInput.Write(($job | ConvertTo-Json -Depth 8 -Compress))
  $process.StandardInput.Close()
  $deadline = $TimeoutMs + 25000
  $done = $process.WaitForExit($deadline)
  $elapsed = [int]([DateTime]::UtcNow - $started).TotalMilliseconds
  if (-not $done) { try { $process.Kill() } catch { } }
  $stdout = $process.StandardOutput.ReadToEnd()
  $response = $null
  if ($stdout.Trim()) { try { $response = $stdout | ConvertFrom-Json } catch { } }
  return [pscustomobject]@{
    elapsed = $elapsed
    answered = $done
    response = $response
    stdout = $stdout.Trim()
    stderr = $process.StandardError.ReadToEnd().Trim()
  }
}

function Read-Sink([string]$name) {
  $path = Join-Path $out ("$name.out")
  if (-not (Test-Path $path)) { return "" }
  $text = Get-Content $path -Raw
  if ($null -eq $text) { return "" }
  return $text.Trim()
}

function New-Environment([bool]$flags) {
  $environment = @{
    npm_config_cache = (Join-Path $temp "cache\npm")
    npm_config_update_notifier = "false"
    npm_config_fund = "false"
    npm_config_audit = "false"
    npm_config_offline = "true"
  }
  # The documented requirement: without symlink-preserving resolution Node canonicalises a module
  # path from the volume root, which carries no AppContainer ACE.
  if ($flags) { $environment["NODE_OPTIONS"] = "--preserve-symlinks-main --preserve-symlinks" }
  return $environment
}

function New-Job([string]$id, [string]$executable, [string[]]$arguments, [string]$cwd, [bool]$flags, [string[]]$pathDirectories) {
  return @{
    protocolVersion = 2
    executionId = $id
    projectId = "proj-npm-diagnostic"
    executable = $executable
    arguments = $arguments
    workingDirectory = $cwd
    tempDirectory = $temp
    filesystemRoots = @(@{ path = $alpha; mode = "read-write" })
    timeoutMs = $TimeoutMs
    outputRoot = $out
    outputFile = (Join-Path $out ("$id.out"))
    pathDirectories = $pathDirectories
    environment = (New-Environment $flags)
    budget = @{ maxProcesses = 32 }
  }
}

# One row: record whether the launcher answered, how long it took, the exit code it reported, and the
# first bytes of the child's output. An empty sink with no answer is a stall, not a failure.
function Row([string]$name, $job, [string]$note) {
  $result = Invoke-Launcher $job
  $response = $result.response
  $sink = Read-Sink $job.executionId
  $exit = if ($response) { $response.exitCode } else { $null }
  $state = if (-not $result.answered) { "NO-ANSWER" }
    elseif (-not $response) { "NO-RESPONSE" }
    elseif ($response.status -ne "ok") { "REFUSED" }
    elseif ($response.timedOut -eq $true) { "TIMEOUT" }
    elseif ($exit -eq 0) { "OK" }
    else { "FAILED" }
  $first = ($sink -replace "`r?`n", " | ")
  if ($first.Length -gt 300) { $first = $first.Substring(0, 300) }
  if ($sink.Length -eq 0) { $first = "(empty)" }
  $detail = "state=$state exit=$exit elapsed=$($result.elapsed)ms out=$first"
  [void]$resultRows.Add([pscustomobject]@{
    Name = $name; State = $state; Exit = $exit; Elapsed = $result.elapsed
    Note = $note; Output = $first
  })
  Write-Output ("{0,-46} {1}" -f $name, $detail)
  if ($result.stderr) { Write-Output ("  launcher-stderr: " + $result.stderr.Substring(0, [Math]::Min(200, $result.stderr.Length))) }
}

try {
  New-Item -ItemType Directory -Path $alpha, $temp, $out -Force | Out-Null
  Set-Content -Path (Join-Path $alpha "package.json") -Value @'
{
  "name": "diagnostic",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "build": "node -e \"console.log('BUILT_OK')\"",
    "test": "node --test"
  }
}
'@ -Encoding utf8
  New-Item -ItemType Directory -Path (Join-Path $alpha "test") -Force | Out-Null
  Set-Content -Path (Join-Path $alpha "test\math.test.js") -Value @'
const assert = require("node:assert/strict")
const test = require("node:test")
test("adds", () => { assert.equal(2 + 3, 5) })
'@ -Encoding utf8

  # The diagnostic runs from a substituted drive for the cwd rows; the drive is released in `finally`.
  if (Test-Path "$drive\") { throw "drive $drive is already mapped; the diagnostic needs a free letter" }
  $mapped = (subst $drive $alpha) 2>&1

  $nodePath = @($nodeDir)
  Write-Output "launcher=$exe"
  Write-Output ("launcher-sha256=" + (Get-FileHash $exe -Algorithm SHA256).Hash.ToLower())
  Write-Output ("node=" + $node)
  Write-Output ("npm-cli=" + $npmCli)
  Write-Output ("alpha=" + $alpha)
  Write-Output ("node-version=" + (& $node --version))
  Write-Output ""

  # 1-2: does the shell entry point work, with and without the documented Node flags?
  Row "cmd-npm-version--flags" (New-Job "d1" $cmd @("/c", "npm --version 2>&1") $alpha $true $nodePath) "harness shape"
  Row "cmd-npm-version--no-flags" (New-Job "d2" $cmd @("/c", "npm --version 2>&1") $alpha $false $nodePath) "no NODE_OPTIONS"
  # 3-4: the failing command itself, isolating NODE_OPTIONS.
  Row "cmd-npm-run-build--flags" (New-Job "d3" $cmd @("/c", "npm run build 2>&1") $alpha $true $nodePath) "harness shape"
  Row "cmd-npm-run-build--no-flags" (New-Job "d4" $cmd @("/c", "npm run build 2>&1") $alpha $false $nodePath) "no NODE_OPTIONS"
  # 5-6: structured execution without the batch shim.
  Row "node-npm-cli-version--flags" (New-Job "d5" $node @($npmCli, "--version") $alpha $true $nodePath) "structured argv"
  Row "node-npm-cli-build--flags" (New-Job "d6" $node @($npmCli, "run", "build") $alpha $true $nodePath) "structured argv"
  # 7-8: the same work from a substituted drive root, which is what the production shell path uses.
  Row "cmd-npm-run-build--subst" (New-Job "d7" $cmd @("/c", "npm run build 2>&1") "$drive\" $true $nodePath) "cwd on substituted drive"
  Row "node-npm-cli-build--subst" (New-Job "d8" $node @($npmCli, "run", "build") "$drive\" $true $nodePath) "cwd on substituted drive"
  # 9-10: the rest of the npm lifecycle, including subprocess creation.
  Row "cmd-npm-run-test--flags" (New-Job "d9" $cmd @("/c", "npm run test 2>&1") $alpha $true $nodePath) "subprocess lifecycle"
  Row "cmd-npm-ls--flags" (New-Job "d10" $cmd @("/c", "npm ls --depth=0 2>&1") $alpha $true $nodePath) "read-only"
  # 11-13: `npm test` runs `node --test`, which stalled above. Isolate the test runner itself.
  Row "node-test-discovery--flags" (New-Job "d11" $node @("--test") $alpha $true $nodePath) "test runner, discovery"
  Row "node-test-file--flags" (New-Job "d12" $node @("--test", "test\math.test.js") $alpha $true $nodePath) "test runner, explicit file"
  Row "cmd-node-test--flags" (New-Job "d13" $cmd @("/c", "node --test 2>&1") $alpha $true $nodePath) "test runner through a shell"
  # 14-16: is the runner itself blocked, or the child processes it isolates each test file in?
  Row "node-test-isolation-none" (New-Job "d14" $node @("--test", "--test-isolation=none") $alpha $true $nodePath) "in-process runner"
  Row "node-test-tap-reporter" (New-Job "d15" $node @("--test", "--test-reporter=tap") $alpha $true $nodePath) "immediate reporter"
  Row "node-spawn-child" (New-Job "d16" $node @("-e", "const r=require('child_process').spawnSync(process.execPath,['-e','console.log(1)'],{encoding:'utf8'});console.log('child='+r.status+' out='+String(r.stdout).trim())") $alpha $true $nodePath) "child process creation"
  Row "node-spawn-child--no-flags" (New-Job "d17" $node @("-e", "const r=require('child_process').spawnSync(process.execPath,['-e','console.log(1)'],{encoding:'utf8'});console.log('child='+r.status+' out='+String(r.stdout).trim())") $alpha $false $nodePath) "child creation, no NODE_OPTIONS"
  Row "node-spawn-cmd-child" (New-Job "d18" $node @("-e", "const r=require('child_process').spawnSync(process.env.ComSpec,['/c','node -e console.log(1)'],{encoding:'utf8'});console.log('child='+r.status+' out='+String(r.stdout).trim())") $alpha $true $nodePath) "child through the shell"
  Row "node-spawn-stdin-ignore" (New-Job "d19" $node @("-e", "const r=require('child_process').spawnSync(process.execPath,['-e','console.log(1)'],{encoding:'utf8',stdio:['ignore','pipe','pipe']});console.log('child='+r.status+' out='+String(r.stdout).trim())") $alpha $true $nodePath) "child without inherited stdin"
  # 20-23: does output appear at all, and is an asynchronous spawn the same as spawnSync?
  Row "node-print-control" (New-Job "d20" $node @("-e", "console.log('CONTROL_OK')") $alpha $true $nodePath) "output control"
  Row "node-spawn-async-inherit" (New-Job "d21" $node @("-e", "console.log('before');const c=require('child_process').spawn(process.execPath,['-e','console.log(2)'],{stdio:'inherit'});c.on('exit',(code)=>console.log('exit='+code));c.on('error',(e)=>console.log('err='+e.message))") $alpha $true $nodePath) "async spawn, inherited stdio"
  Row "node-spawn-async-file" (New-Job "d22" $node @("spawn.js") $alpha $true $nodePath) "the same from a script file"
  # 24-25: the runner isolates each test file in a child process. If that isolation can be turned off
  # through the environment, a project's own `node --test` script keeps working unchanged.
  $isolation = New-Job "d24" $node @("--test") $alpha $true $nodePath
  $isolation.environment["NODE_OPTIONS"] = "--preserve-symlinks-main --preserve-symlinks --test-isolation=none"
  Row "node-test--env-isolation-none" $isolation "isolation off via NODE_OPTIONS"
  $npmTest = New-Job "d25" $cmd @("/c", "npm run test 2>&1") $alpha $true $nodePath
  $npmTest.environment["NODE_OPTIONS"] = "--preserve-symlinks-main --preserve-symlinks --test-isolation=none"
  Row "npm-run-test--env-isolation-none" $npmTest "npm test with isolation off"
  # 26-27: the production shape - the confined shell host starting Node, from a substituted root.
  $ps = (Get-Command pwsh -ErrorAction SilentlyContinue).Source
  if (-not $ps) { $ps = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe" }
  $psArgs = @("-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "& '$node' '$npmCli' 'run' 'build'")
  Row "powershell-node-build--subst" (New-Job "d26" $ps $psArgs "$drive\" $true $nodePath) "production shell shape"
  $psArgsCmd = @("-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "& '$cmd' /c 'npm run build'")
  Row "powershell-cmd-npm--subst" (New-Job "d27" $ps $psArgsCmd "$drive\" $true $nodePath) "production shell, batch shim"

  if ($Report) {
    $resultRows | ConvertTo-Json -Depth 4 | Set-Content -Path $Report -Encoding utf8
    Write-Output ("report=" + $Report)
  }
  $stalled = @($resultRows | Where-Object { $_.State -eq "NO-ANSWER" -or $_.State -eq "TIMEOUT" }).Count
  $failed = @($resultRows | Where-Object { $_.State -eq "FAILED" -or $_.State -eq "REFUSED" -or $_.State -eq "NO-RESPONSE" }).Count
  Write-Output ("SUMMARY rows=" + $resultRows.Count + " stalled=" + $stalled + " failed=" + $failed)
} finally {
  subst $drive /d 2>&1 | Out-Null
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
}
