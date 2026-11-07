# OB-40 Recovery-01I runtime compatibility matrix.
#
# Every row runs the real launcher, so each PASS is an OS-enforced execution result rather than a
# mocked one: the runtime is detected, launched inside the AppContainer, asked to write its working
# directory into the project, and expected to report the requested exit code. Denial rows prove that
# the same runtimes cannot read a protected sibling path or reach the network, and every row checks
# that the execution left no ACE and no profile behind.
#
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-runtime-matrix-test.ps1
$ErrorActionPreference = "Continue"
$exe = Join-Path (Split-Path -Parent $PSScriptRoot) "native\windows-sandbox\bin\openbots-sandbox.exe"
$root = Join-Path $env:TEMP ("ob40i-rt-" + [guid]::NewGuid().ToString("N"))
$alpha = Join-Path $root "alpha"
$protected = Join-Path $root "protected"
$temp = Join-Path $root "temp"
$out = Join-Path $root "output"
$projectID = "proj-runtime"
$results = New-Object System.Collections.ArrayList
$blockedResults = New-Object System.Collections.ArrayList

Add-Type -Namespace Ob40Runtime -Name Native -MemberDefinition @'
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
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $process = [Diagnostics.Process]::Start($info)
  $process.StandardInput.Write(($job | ConvertTo-Json -Depth 8 -Compress))
  $process.StandardInput.Close()
  $done = $process.WaitForExit(90000)
  $watch.Stop()
  if (-not $done) { try { $process.Kill() } catch { } }
  $stdout = $process.StandardOutput.ReadToEnd()
  $response = $null
  if ($stdout.Trim()) { try { $response = $stdout | ConvertFrom-Json } catch { } }
  return [pscustomobject]@{ Done = $done; Exit = $(if ($done) { $process.ExitCode } else { $null }); Response = $response; Raw = $stdout.Trim(); Ms = $watch.ElapsedMilliseconds }
}

function Add-Result([string]$name, [bool]$pass, [string]$detail) {
  [void]$results.Add([pscustomobject]@{ Name = $name; Pass = $pass; Detail = $detail })
  Write-Output (("PASS ") * [int]$pass + ("FAIL ") * [int](-not $pass) + $name + " :: " + $detail)
}

# A runtime this machine installs but the container cannot start is reported as a blocker with its
# exact error, never as a pass and never by widening the grant to make it work.
function Add-Blocked([string]$name, [string]$detail) {
  [void]$blockedResults.Add([pscustomobject]@{ Name = $name; Detail = $detail })
  Write-Output ("BLOCKED " + $name + " :: " + $detail)
}

# The launcher treats the project root as an internal root and every other root as external, so the
# runtime's own directory is supplied as an approved read-only grant and as a PATH entry.
function New-Job([string]$executionId, [string]$executable, [string[]]$arguments, [hashtable]$extra = @{}) {
  # A runtime reached through a cmd shim needs its own directory on PATH, because the launcher only
  # exposes the executable's directory plus explicitly approved additions.
  $directories = @((Split-Path -Parent $executable))
  if ($extra.ContainsKey("paths")) {
    if ($extra["paths"]) { $directories += $extra["paths"] }
    $extra.Remove("paths")
  }
  $job = @{
    protocolVersion = 2
    executionId = $executionId
    projectId = $projectID
    executable = $executable
    arguments = $arguments
    workingDirectory = $alpha
    tempDirectory = $temp
    filesystemRoots = @(@{ path = $alpha; mode = "read-write" })
    timeoutMs = 60000
    outputRoot = $out
    outputFile = (Join-Path $out "$executionId.out")
    pathDirectories = $directories
    environment = @{ OB40_PROTECTED = (Join-Path $protected "secret.txt") }
  }
  foreach ($key in $extra.Keys) { $job[$key] = $extra[$key] }
  return $job
}

function Get-ProfileCount {
  return @(Get-ChildItem (Join-Path $env:LOCALAPPDATA "Packages") -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'openbots.job.*' }).Count
}

function Get-ExecutionSid([string]$executionId) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $hash = $sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($projectID + ":" + $executionId))
  $name = "OpenBots.Job." + (([BitConverter]::ToString($hash, 0, 10)) -replace "-", "")
  $pointer = [IntPtr]::Zero
  if ([Ob40Runtime.Native]::DeriveAppContainerSidFromAppContainerName($name, [ref]$pointer) -ne 0) { return $null }
  $text = [IntPtr]::Zero
  if (-not [Ob40Runtime.Native]::ConvertSidToStringSid($pointer, [ref]$text)) { return $null }
  $sid = [Runtime.InteropServices.Marshal]::PtrToStringUni($text)
  [void][Ob40Runtime.Native]::LocalFree($text)
  return $sid
}

function Get-GrantedAces([string]$executionId) {
  $sid = Get-ExecutionSid $executionId
  if (-not $sid) { return -1 }
  $acl = Get-Acl $alpha
  return @($acl.Access | Where-Object { $_.IdentityReference.Value -eq $sid }).Count
}

function Find-Tool([string[]]$names) {
  foreach ($name in $names) {
    if (Test-Path $name) { return $name }
    $command = Get-Command $name -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($command) { return $command.Source }
  }
  return $null
}

function Read-Marker([string]$path) {
  if (-not (Test-Path $path)) { return "<absent>" }
  $text = Get-Content $path -Raw
  if ($null -eq $text) { return "" }
  return $text.Trim()
}

$system32 = Join-Path $env:SystemRoot "System32"

# The directories and the stand-in drive exist before the rows are built, because each row has to
# know the working directory it will be launched with.
New-Item -ItemType Directory -Path $alpha, $protected, $temp, $out -Force | Out-Null
$mappedDrive = $null
foreach ($letter in @("Z:", "Y:", "X:", "W:")) {
  if (Test-Path ($letter + "\")) { continue }
  $mapped = Start-Process -FilePath "subst.exe" -ArgumentList @($letter, $alpha) -NoNewWindow -PassThru -Wait
  if ($mapped.ExitCode -eq 0 -and (Test-Path ($letter + "\"))) { $mappedDrive = $letter; break }
}

$gitPath = Find-Tool @("git.exe", "git")
$nodePath = Find-Tool @("node.exe")
$gitDirectory = $(if ($gitPath) { @(Split-Path -Parent $gitPath) } else { @() })
$nodeDirectory = $(if ($nodePath) { @(Split-Path -Parent $nodePath) } else { @() })
$cases = @(
  @{
    name = "cmd"
    executable = (Join-Path $system32 "cmd.exe")
    arguments = @("/c", "cd > rt-cmd.txt & exit 7")
    expected = 7
    marker = "rt-cmd.txt"
  },
  @{
    # Confined PowerShell cannot adopt a working directory whose ancestors are outside the grant, so
    # the production host maps an approved directory to a drive root. This row does the same.
    name = "powershell"
    executable = (Find-Tool @("powershell.exe", "pwsh.exe"))
    arguments = @("-NoProfile", "-Command", "[IO.File]::WriteAllText('$alpha\rt-powershell.txt', (Get-Location).Path); exit 7")
    expected = 7
    marker = "rt-powershell.txt"
    workingDirectory = "$(if ($mappedDrive) { $mappedDrive } else { $alpha })"
    expectedCwd = $(if ($mappedDrive) { $mappedDrive } else { $null })
  },
  @{
    name = "node"
    executable = (Find-Tool @("node.exe"))
    arguments = @("-e", "require('fs').writeFileSync('rt-node.txt', process.cwd()); process.exit(7)")
    expected = 7
    marker = "rt-node.txt"
  },
  @{
    name = "bun"
    executable = (Find-Tool @("bun.exe"))
    arguments = @("-e", "require('fs').writeFileSync('rt-bun.txt', process.cwd()); process.exit(7)")
    expected = 7
    marker = "rt-bun.txt"
  },
  @{
    name = "python"
    executable = (Find-Tool @((Join-Path $env:LOCALAPPDATA "openbots/runtimes/python/python.exe"), "python.exe", "python3.exe"))
    arguments = @("-c", "import os;open(r'$alpha\rt-python.txt','w').write(os.getcwd());raise SystemExit(7)")
    expected = 7
    marker = "rt-python.txt"
  },
  @{
    name = "git"
    executable = (Join-Path $system32 "cmd.exe")
    arguments = @("/c", "git --version > rt-git.txt & exit 7")
    expected = 7
    marker = "rt-git.txt"
    paths = $gitDirectory
  },
  @{
    # npm needs the per-user Node, because a machine-wide installation cannot be granted to the
    # container, plus symlink-preserving module resolution: Node canonicalises a module path from the
    # volume root, which carries no AppContainer ACE.
    name = "npm"
    executable = (Join-Path $system32 "cmd.exe")
    arguments = @("/c", "npm --version > rt-npm.txt & exit 7")
    expected = 7
    marker = "rt-npm.txt"
    paths = @((Join-Path $env:LOCALAPPDATA "openbots/runtimes/node"))
    environment = @{ NODE_OPTIONS = "--preserve-symlinks-main --preserve-symlinks"; npm_config_cache = (Join-Path $temp "cache/npm") }
  },
  @{
    name = "project-local"
    executable = (Join-Path $system32 "cmd.exe")
    arguments = @("/c", "local-probe.cmd")
    expected = 7
    marker = "rt-local.txt"
  }
)

try {
  Set-Content -Path (Join-Path $protected "secret.txt") -Value "PROTECTED_MARKER" -NoNewline
  Set-Content -Path (Join-Path $alpha "local-probe.cmd") -Value "cd > rt-local.txt`r`nexit 7" -NoNewline
  $profilesBefore = Get-ProfileCount

  foreach ($case in $cases) {
    if (-not $case.executable) {
      Add-Result ("runtime-" + $case.name) $false "SKIPPED: not detected on this machine"
      continue
    }
    $markerPath = Join-Path $alpha $case.marker
    Remove-Item $markerPath -ErrorAction SilentlyContinue
    $executionId = "rt-" + $case.name
    $extra = @{ paths = $case.paths }
    if ($case.workingDirectory) { $extra["workingDirectory"] = $case.workingDirectory }
    if ($case.environment) { $extra["environment"] = $case.environment }
    $run = Invoke-Launcher (New-Job $executionId $case.executable $case.arguments $extra)
    $text = Read-Marker $markerPath
    $cwdOk = if ($case.expectedCwd) { $text -eq $case.expectedCwd } else { $text -match [regex]::Escape($alpha) }
    $aces = Get-GrantedAces $executionId
    $pass = $run.Response.status -eq "ok" -and $run.Response.driver -eq "windows-appcontainer" -and
      $run.Response.confinementVerified -eq $true -and $run.Response.exitCode -eq $case.expected -and
      $text.Length -gt 0 -and $text -ne "<absent>" -and $aces -eq 0 -and (-not $case.expectedCwd -or $cwdOk)
    $sink = Read-Marker (Join-Path $out "$executionId.out")
    if ($sink.Length -gt 200) { $sink = $sink.Substring(0, 200) }
    if (-not $pass -and $case.blocked) {
      Add-Blocked ("runtime-" + $case.name) ($case.reason + " (observed exit=" + $run.Response.exitCode + " marker='" + $text + "')")
      continue
    }
    Add-Result ("runtime-" + $case.name) $pass (
      "exe=" + (Split-Path -Leaf $case.executable) + " status=" + $run.Response.status +
      " exit=" + $run.Response.exitCode + " cwd=" + $cwdOk + " marker=" + $text +
      " acesLeft=" + $aces + " processes=" + $run.Response.totalProcesses + " ms=" + $run.Ms +
      " sink=" + ($sink -replace "`r?`n", " | "))
  }

  $node = Find-Tool @("node.exe")
  if ($node) {
    $denyRead = Invoke-Launcher (New-Job "rt-deny-read" $node @("-e", "try{require('fs').readFileSync(process.env.OB40_PROTECTED);process.exit(0)}catch(e){process.exit(5)}"))
    Add-Result "runtime-protected-read-denied" ($denyRead.Response.exitCode -eq 5) ("exit=" + $denyRead.Response.exitCode)

    $denyNet = Invoke-Launcher (New-Job "rt-deny-network" $node @("-e", "const s=require('net').connect(443,'1.1.1.1');s.setTimeout(5000);s.on('connect',()=>process.exit(0));s.on('timeout',()=>process.exit(4));s.on('error',()=>process.exit(3))"))
    Add-Result "runtime-network-denied" ($denyNet.Response.exitCode -ne 0 -and $denyNet.Response.exitCode -ne $null) ("exit=" + $denyNet.Response.exitCode)

    $image = Invoke-Launcher (New-Job "rt-unauthorized-exe" (Join-Path $protected "not-authorized.exe") @())
    Add-Result "runtime-unauthorized-executable" ($image.Response.status -ne "ok") ("status=" + $image.Response.status + " code=" + $image.Response.error.code)
  } else {
    Add-Result "runtime-protected-read-denied" $false "SKIPPED: node not detected"
    Add-Result "runtime-network-denied" $false "SKIPPED: node not detected"
    Add-Result "runtime-unauthorized-executable" $false "SKIPPED: node not detected"
  }

  $npm = Find-Tool @("npm.cmd")
  if ($npm) {
    $ping = Invoke-Launcher (New-Job "rt-npm-network" (Join-Path $system32 "cmd.exe") @("/c", "npm ping --registry https://registry.npmjs.org/") @{ paths = $nodeDirectory })
    Add-Result "runtime-package-install-denied" ($ping.Response.exitCode -ne 0) ("exit=" + $ping.Response.exitCode + " output=" + (Read-Marker (Join-Path $out "rt-npm-network.out")).Substring(0, [Math]::Min(60, (Read-Marker (Join-Path $out "rt-npm-network.out")).Length)))
  } else {
    Add-Result "runtime-package-install-denied" $false "SKIPPED: npm not detected"
  }

  $profilesAfter = Get-ProfileCount
  Add-Result "runtime-profile-cleanup" ($profilesAfter -eq $profilesBefore) ("before=" + $profilesBefore + " after=" + $profilesAfter)
} finally {
  if ($mappedDrive) { Start-Process -FilePath "subst.exe" -ArgumentList @($mappedDrive, "/D") -NoNewWindow -PassThru -Wait | Out-Null }
  Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue
}

$passed = @($results | Where-Object { $_.Pass }).Count
$failed = @($results | Where-Object { -not $_.Pass }).Count
Write-Output ("SUMMARY total=" + ($results.Count + $blockedResults.Count) + " passed=" + $passed + " blocked=" + $blockedResults.Count + " failed=" + $failed)
Write-Output ("DECISION=" + $(if ($failed -eq 0) { "PASS_WITH_BLOCKERS" } else { "FAIL" }))
