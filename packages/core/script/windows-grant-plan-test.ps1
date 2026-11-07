# OB-40 Recovery-01H native regression: least-privilege filesystem grants, ACL revocation and
# AppContainer profile lifecycle. Every check runs the real launcher; nothing is simulated.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-grant-plan-test.ps1
$ErrorActionPreference = "Continue"
$exe = Join-Path (Split-Path -Parent $PSScriptRoot) "native\windows-sandbox\bin\openbots-sandbox.exe"
$root = Join-Path $env:TEMP ("ob40h-grant-" + [guid]::NewGuid().ToString("N"))
$alpha = Join-Path $root "alpha"
$ext = Join-Path $root "ext"
$sibling = Join-Path $root "sibling"
$temp = Join-Path $root "temp"
$out = Join-Path $root "output"
$projectID = "proj-grant"
$results = New-Object System.Collections.ArrayList

Add-Type -Namespace Ob40Grant -Name Native -MemberDefinition @'
[DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
[DllImport("advapi32.dll", CharSet = CharSet.Unicode)] public static extern bool ConvertSidToStringSid(IntPtr sid, out IntPtr text);
[DllImport("kernel32.dll")] public static extern IntPtr LocalFree(IntPtr memory);
'@

function Start-Launcher($job) {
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
  return $process
}

function Invoke-Launcher($job, [string[]]$arguments = @()) {
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $exe
  $info.Arguments = ($arguments -join " ")
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $process = [Diagnostics.Process]::Start($info)
  $process.StandardInput.Write(($job | ConvertTo-Json -Depth 8 -Compress))
  $process.StandardInput.Close()
  $done = $process.WaitForExit(60000)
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

function New-Job([string]$executionId, [string]$command, [hashtable]$extra = @{}) {
  $job = @{
    protocolVersion = 2
    executionId = $executionId
    projectId = $projectID
    executable = (Join-Path $env:SystemRoot "System32\cmd.exe")
    arguments = @("/c", $command)
    workingDirectory = $alpha
    tempDirectory = $temp
    filesystemRoots = @(@{ path = $alpha; mode = "read-write" })
    timeoutMs = 30000
    outputRoot = $out
    outputFile = (Join-Path $out "$executionId.out")
  }
  foreach ($key in $extra.Keys) { $job[$key] = $extra[$key] }
  return $job
}

function External-Job([string]$executionId, [string]$command, [hashtable]$extra = @{}) {
  $job = New-Job $executionId $command @{
    filesystemRoots = @(@{ path = $alpha; mode = "read-write" }, @{ path = $ext; mode = "read-write" })
    workingDirectory = $ext
  }
  foreach ($key in $extra.Keys) { $job[$key] = $extra[$key] }
  return $job
}

function Read-Text([string]$path) {
  if (-not (Test-Path $path)) { return "<absent>" }
  $text = Get-Content $path -Raw
  if ($null -eq $text) { return "" }
  return $text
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
  if ([Ob40Grant.Native]::DeriveAppContainerSidFromAppContainerName($name, [ref]$pointer) -ne 0) { return $null }
  $text = [IntPtr]::Zero
  if (-not [Ob40Grant.Native]::ConvertSidToStringSid($pointer, [ref]$text)) { return $null }
  $sid = [Runtime.InteropServices.Marshal]::PtrToStringUni($text)
  [void][Ob40Grant.Native]::LocalFree($text)
  return $sid
}

function Get-SidAceCount([string]$path, [string]$sid) {
  if (-not $sid) { return -1 }
  $acl = Get-Acl -LiteralPath $path
  return @($acl.Access | Where-Object { $_.IdentityReference.Value -eq $sid }).Count
}

try {
  New-Item -ItemType Directory -Path $alpha, $ext, $sibling, $temp, $out -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $ext "sub") -Force | Out-Null
  Set-Content -Path (Join-Path $ext "marker.txt") -Value "EXTERNAL_MARKER" -NoNewline
  Set-Content -Path (Join-Path $ext "sub\deep.txt") -Value "DEEP_MARKER" -NoNewline
  Set-Content -Path (Join-Path $sibling "secret.txt") -Value "SIBLING_SECRET" -NoNewline
  Set-Content -Path (Join-Path $alpha "input.txt") -Value "ALPHA_INPUT" -NoNewline

  $profileBaseline = Get-ProfileCount
  $homeSddl = (Get-Acl -LiteralPath $env:USERPROFILE).Sddl
  $rootSddl = (Get-Acl -LiteralPath $root).Sddl

  # 1. The user profile root is too broad to grant recursively. The request is refused with a clear
  #    capability result, before any ACL is written, and it no longer hangs.
  $homeJob = New-Job "g1" "echo X" @{ filesystemRoots = @(
      @{ path = $alpha; mode = "read-write" }, @{ path = $env:USERPROFILE; mode = "read-write" }) }
  $homeRun = Invoke-Launcher $homeJob
  # The first execution of a freshly built artifact also pays operating-system image scanning, so the
  # timing assertion measures the warm run: the point is that no recursive ACL rewrite happens at all,
  # not how fast the binary is loaded.
  $homeWarm = Invoke-Launcher $homeJob
  Add-Result "profile-root-refused-fast" (
    $homeRun.Response.status -eq "error" -and $homeRun.Response.error.code -eq "GRANT_UNSUPPORTED" -and
    $homeWarm.Response.error.code -eq "GRANT_UNSUPPORTED" -and $homeWarm.Ms -lt 5000 -and
    (Get-ProfileCount) -eq $profileBaseline -and
    (Get-Acl -LiteralPath $env:USERPROFILE).Sddl -eq $homeSddl) (
    "code=" + $homeRun.Response.error.code + " coldMs=" + $homeRun.Ms + " warmMs=" + $homeWarm.Ms +
    " profiles=" + (Get-ProfileCount) +
    " homeUnchanged=" + ((Get-Acl -LiteralPath $env:USERPROFILE).Sddl -eq $homeSddl))

  # 2. A drive root is refused for the same reason.
  $drive = Invoke-Launcher (New-Job "g2" "echo X" @{ filesystemRoots = @(
        @{ path = $alpha; mode = "read-write" }, @{ path = "C:\"; mode = "read-write" }) })
  Add-Result "drive-root-refused" ($drive.Response.status -eq "error" -and $drive.Response.error.code -eq "GRANT_UNSUPPORTED") (
    "code=" + $drive.Response.error.code)

  # 3. An approved bounded external directory works, including descendants that exist before the
  #    grant: read and write both reach them, and the ACE is removed afterwards.
  $extSddl = (Get-Acl -LiteralPath $ext).Sddl
  $extRun = Invoke-Launcher (External-Job "g3" ("type " + (Join-Path $ext 'sub\deep.txt') + " & echo DEEP_WRITE> " + (Join-Path $ext 'sub\written.txt')))
  $extText = Read-Text (Join-Path $out "g3.out")
  $sid = Get-ExecutionSid "g3"
  Add-Result "external-descendant-access" (
    $extRun.Response.status -eq "ok" -and $extRun.Response.exitCode -eq 0 -and $extText -match "DEEP_MARKER" -and
    (Test-Path (Join-Path $ext "sub\written.txt")) -and (Get-SidAceCount $ext $sid) -eq 0 -and
    (Get-Acl -LiteralPath $ext).Sddl -eq $extSddl) (
    "exit=" + $extRun.Response.exitCode + " text=" + $extText.Trim() + " aces=" + (Get-SidAceCount $ext $sid) +
    " restored=" + ((Get-Acl -LiteralPath $ext).Sddl -eq $extSddl))

  # 4. A sibling of the approved directory stays unreadable: the grant names one directory, not the
  #    tree above it.
  $sib = Invoke-Launcher (External-Job "g4" ("type " + (Join-Path $sibling 'secret.txt')))
  $sibText = Read-Text (Join-Path $out "g4.out")
  Add-Result "external-sibling-denied" (-not ($sibText -match "SIBLING_SECRET") -and $sib.Response.exitCode -ne 0) (
    "exit=" + $sib.Response.exitCode + " text=" + $sibText.Trim())

  # 5. The parent of every authorized path keeps its exact ACL.
  Add-Result "external-parent-untouched" ((Get-Acl -LiteralPath $root).Sddl -eq $rootSddl) (
    "restored=" + ((Get-Acl -LiteralPath $root).Sddl -eq $rootSddl))

  # 6. A read-only external root cannot be written.
  $readonly = Invoke-Launcher (New-Job "g6" ("echo NOPE> " + (Join-Path $ext 'readonly.txt')) @{
      filesystemRoots = @(@{ path = $alpha; mode = "read-write" }, @{ path = $ext; mode = "read-only" }) })
  Add-Result "external-read-only-write-denied" (-not (Test-Path (Join-Path $ext "readonly.txt"))) (
    "exit=" + $readonly.Response.exitCode)

  # 7. A junction inside the approved directory cannot escape to an unauthorized sibling.
  $link = Join-Path $ext "escape"
  & cmd.exe /c mklink /J $link $sibling | Out-Null
  $junction = Invoke-Launcher (External-Job "g7" ("type " + (Join-Path $link 'secret.txt')))
  $junctionText = Read-Text (Join-Path $out "g7.out")
  Add-Result "external-junction-denied" (-not ($junctionText -match "SIBLING_SECRET")) (
    "text=" + $junctionText.Trim())
  & cmd.exe /c rmdir $link | Out-Null

  # 8. Repeated executions neither grow the profile store nor accumulate ACEs, and every run still
  #    succeeds.
  $repeatOk = $true
  $repeatDetail = @()
  for ($index = 1; $index -le 3; $index++) {
    $run = Invoke-Launcher (External-Job ("r$index") ("echo REPEAT_$index> " + (Join-Path $ext "repeat$index.txt")))
    $exists = Test-Path (Join-Path $ext "repeat$index.txt")
    $repeatDetail += ("r$index=" + $run.Response.status + "/" + $run.Response.exitCode + "/" + $exists +
      "/" + (Read-Text (Join-Path $out "r$index.out")).Trim())
    if ($run.Response.status -ne "ok" -or $run.Response.exitCode -ne 0 -or -not $exists) { $repeatOk = $false }
  }
  Add-Result "repeated-execution-stable" (
    $repeatOk -and (Get-ProfileCount) -eq $profileBaseline -and (Get-Acl -LiteralPath $ext).Sddl -eq $extSddl) (
    ($repeatDetail -join " | ") + " profiles=" + (Get-ProfileCount) + " baseline=" + $profileBaseline +
    " aclRestored=" + ((Get-Acl -LiteralPath $ext).Sddl -eq $extSddl))

  # 9. A host-fired deadline removes the grants and the profile.
  $timed = Invoke-Launcher (External-Job "t1" 'for /L %i in (1,1,9000000) do @rem' @{ timeoutMs = 700 })
  Start-Sleep -Milliseconds 500
  Add-Result "timeout-cleanup" (
    $timed.Response.status -eq "timeout" -and $timed.Response.exitCode -eq 124 -and
    (Get-ProfileCount) -eq $profileBaseline -and (Get-Acl -LiteralPath $ext).Sddl -eq $extSddl) (
    "status=" + $timed.Response.status + " exit=" + $timed.Response.exitCode + " profiles=" + (Get-ProfileCount))

  # 10. Cancellation removes the grants and the profile.
  $cancelFile = Join-Path $temp "t2.cancel"
  $cancelJob = External-Job "t2" 'for /L %i in (1,1,9000000) do @rem' @{ cancelFile = $cancelFile; timeoutMs = 25000 }
  $cancelProcess = Start-Launcher $cancelJob
  Start-Sleep -Milliseconds 1200
  Set-Content -Path $cancelFile -Value "1"
  [void]$cancelProcess.WaitForExit(30000)
  $cancelResponse = $null
  $cancelRaw = $cancelProcess.StandardOutput.ReadToEnd()
  if ($cancelRaw.Trim()) { try { $cancelResponse = $cancelRaw | ConvertFrom-Json } catch { } }
  Add-Result "cancellation-cleanup" (
    $cancelResponse.status -eq "cancelled" -and $cancelResponse.exitCode -eq 125 -and
    (Get-ProfileCount) -eq $profileBaseline -and (Get-Acl -LiteralPath $ext).Sddl -eq $extSddl) (
    "status=" + $cancelResponse.status + " exit=" + $cancelResponse.exitCode + " profiles=" + (Get-ProfileCount))

  # 11. A launcher killed outright leaves its grants and profile behind; the recovery mode removes
  #     exactly those, and a retry of the same execution then starts from a clean slate.
  $killed = Start-Launcher (External-Job "k1" 'for /L %i in (1,1,9000000) do @rem' @{ timeoutMs = 25000 })
  Start-Sleep -Milliseconds 1500
  $killedSid = Get-ExecutionSid "k1"
  $leakedProfiles = Get-ProfileCount
  $leakedAces = Get-SidAceCount $ext $killedSid
  try { $killed.Kill() } catch { }
  [void]$killed.WaitForExit(10000)
  Start-Sleep -Milliseconds 500
  $cleanup = Invoke-Launcher @{
    protocolVersion = 2; projectId = $projectID; executionId = "k1"; paths = @($ext, $alpha, $temp)
  } @("--cleanup")
  Add-Result "killed-launcher-reconciled" (
    $leakedAces -ge 1 -and $leakedProfiles -eq ($profileBaseline + 1) -and
    $cleanup.Response.status -eq "ok" -and $cleanup.Response.profileDeleted -eq $true -and
    (Get-SidAceCount $ext $killedSid) -eq 0 -and (Get-ProfileCount) -eq $profileBaseline -and
    (Get-Acl -LiteralPath $ext).Sddl -eq $extSddl) (
    "leakedAces=" + $leakedAces + " leakedProfiles=" + $leakedProfiles + " revoked=" + $cleanup.Response.revoked +
    " profilesAfter=" + (Get-ProfileCount) + " aclRestored=" + ((Get-Acl -LiteralPath $ext).Sddl -eq $extSddl))

  # 12. The same execution id can be retried after reconciliation without inheriting the earlier
  #     attempt's rights: the grant is exactly what the retry asks for.
  $retry = Invoke-Launcher (External-Job "k1" ("echo RETRY_OK> " + (Join-Path $ext 'retry.txt')))
  $retrySid = Get-ExecutionSid "k1"
  Add-Result "retry-after-recovery" (
    $retry.Response.status -eq "ok" -and $retry.Response.exitCode -eq 0 -and
    (Test-Path (Join-Path $ext "retry.txt")) -and (Get-SidAceCount $ext $retrySid) -eq 0 -and
    (Get-Acl -LiteralPath $ext).Sddl -eq $extSddl -and (Get-ProfileCount) -eq $profileBaseline) (
    "status=" + $retry.Response.status + " exit=" + $retry.Response.exitCode + " aces=" + (Get-SidAceCount $ext $retrySid) +
    " profiles=" + (Get-ProfileCount) + " out=" + (Read-Text (Join-Path $out "k1.out")).Trim())

  # 13. No unrestricted fallback survives any of the above: the launcher still refuses a weaker
  #     isolation level and a secret environment value.
  $fallback = Invoke-Launcher (New-Job "s1" "echo X" @{ isolationLevel = "preferred" })
  $secret = Invoke-Launcher (New-Job "s2" "echo X" @{ environment = @{ GITHUB_TOKEN = "x" } })
  Add-Result "no-unrestricted-fallback" (
    $fallback.Response.error.code -eq "INVALID_ISOLATION" -and $secret.Response.error.code -eq "SECRET_IN_ENVIRONMENT") (
    "isolation=" + $fallback.Response.error.code + " secret=" + $secret.Response.error.code)

  $failed = @($results | Where-Object { -not $_.Pass }).Count
  Write-Output ("SUMMARY total=" + $results.Count + " passed=" + ($results.Count - $failed) + " failed=" + $failed)
  if ($failed -eq 0) { Write-Output "DECISION=PASS" } else { Write-Output "DECISION=FAIL" }
}
finally {
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
