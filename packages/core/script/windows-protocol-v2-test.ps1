# Protocol v2 tests for the OB-40O-01 launcher: live combined output to a session-owned sink,
# execution-scoped cancellation, and sink path confinement.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-protocol-v2-test.ps1
$ErrorActionPreference = "Continue"
$exe = "D:\app\proj\openbots\packages\core\native\windows-sandbox\bin\openbots-sandbox.exe"
$root = Join-Path $env:TEMP ("ob40o-v2-" + [guid]::NewGuid().ToString("N"))
$alpha = Join-Path $root "alpha"
$beta = Join-Path $root "beta"
$protected = Join-Path $root "protected"
$temp = Join-Path $root "temp"
$out = Join-Path $temp "output"
$results = New-Object System.Collections.ArrayList

function Invoke-Launcher($job) {
  $json = $job | ConvertTo-Json -Depth 8 -Compress
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $exe
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $process = [Diagnostics.Process]::Start($info)
  $process.StandardInput.Write($json)
  $process.StandardInput.Close()
  $done = $process.WaitForExit(60000)
  $watch.Stop()
  if (-not $done) { try { $process.Kill() } catch { } }
  $stdout = $process.StandardOutput.ReadToEnd()
  $stderr = $process.StandardError.ReadToEnd()
  $response = $null
  if ($stdout.Trim()) { try { $response = $stdout | ConvertFrom-Json } catch { } }
  return [pscustomobject]@{ Done = $done; Exit = $(if ($done) { $process.ExitCode } else { $null }); Response = $response; Raw = $stdout.Trim(); Error = $stderr.Trim(); Ms = $watch.ElapsedMilliseconds }
}

function Invoke-LauncherAsync($job, $cancelFile, $delayMs) {
  $json = $job | ConvertTo-Json -Depth 8 -Compress
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $exe
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $process = [Diagnostics.Process]::Start($info)
  $process.StandardInput.Write($json)
  $process.StandardInput.Close()
  if ($cancelFile) {
    Start-Sleep -Milliseconds $delayMs
    Set-Content -Path $cancelFile -Value "1"
  }
  $process.WaitForExit(60000) | Out-Null
  $stdout = $process.StandardOutput.ReadToEnd()
  $response = $null
  if ($stdout.Trim()) { try { $response = $stdout | ConvertFrom-Json } catch { } }
  return $response
}

function Add-Result([string]$name, [bool]$pass, [string]$detail) {
  [void]$results.Add([pscustomobject]@{ Name = $name; Pass = $pass; Detail = $detail })
  Write-Output (("PASS " ) * [int]$pass + ("FAIL " ) * [int](-not $pass) + $name + " :: " + $detail)
}

function New-Job([string]$executionId, [string[]]$arguments, [hashtable]$extra) {
  $job = @{
    protocolVersion = 2
    executionId = $executionId
    projectId = "proj-alpha"
    executable = (Join-Path $env:SystemRoot "System32\cmd.exe")
    arguments = $arguments
    workingDirectory = $alpha
    tempDirectory = $temp
    filesystemRoots = @(@{ path = $alpha; mode = "read-write" })
    timeoutMs = 30000
    outputFile = (Join-Path $out "$executionId.out")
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

try {
  New-Item -ItemType Directory -Path $alpha, $beta, $protected, $temp, $out -Force | Out-Null
  Set-Content -Path (Join-Path $protected "secret.txt") -Value "PROTECTED_MARKER" -NoNewline

  # 1. stdout streaming to the session sink.
  $stdout = Invoke-Launcher (New-Job "s1" @("/c", "echo STDOUT_MARKER") @{})
  $text = Read-Text (Join-Path $out "s1.out")
  Add-Result "stdout-sink" ($stdout.Response.status -eq "ok" -and $stdout.Response.protocolVersion -eq 2 -and $text -match "STDOUT_MARKER") ("text=" + $text.Trim() + " exit=" + $stdout.Response.exitCode)

  # 2. stderr streaming into the same combined sink.
  $stderr = Invoke-Launcher (New-Job "s2" @("/c", "echo STDERR_MARKER 1>&2") @{})
  $text = Read-Text (Join-Path $out "s2.out")
  Add-Result "stderr-sink" ($stderr.Response.status -eq "ok" -and $text -match "STDERR_MARKER") ("text=" + $text.Trim() + " exit=" + $stderr.Response.exitCode)

  # 3. Large output is written to the file, not buffered in the launcher.
  $large = Invoke-Launcher (New-Job "s3" @("/c", "for /L %i in (1,1,20000) do @echo LINE_%i") @{})
  $largeFile = Join-Path $out "s3.out"
  $largeSize = if (Test-Path $largeFile) { (Get-Item $largeFile).Length } else { 0 }
  $largeText = Read-Text $largeFile
  Add-Result "large-output" ($large.Response.status -eq "ok" -and $largeSize -gt 100000 -and $largeText -match "LINE_20000") ("bytes=" + $largeSize + " exit=" + $large.Response.exitCode)

  # 4. Output persists after the launcher exits and stays readable.
  $persist = Invoke-Launcher (New-Job "s4" @("/c", "echo PERSISTED") @{})
  Start-Sleep -Milliseconds 100
  Add-Result "output-persisted" ((Read-Text (Join-Path $out "s4.out")).Trim() -eq "PERSISTED" -and $persist.Response.outputFile) ("file=" + $persist.Response.outputFile)

  # 5. Cancellation terminates the tree with exit 125 and a structured status.
  $cancelFile = Join-Path $temp "s5.cancel"
  $cancelJob = New-Job "s5" @("/c", "for /L %i in (1,1,9000000) do @rem") @{ cancelFile = $cancelFile; timeoutMs = 20000 }
  $cancelled = Invoke-LauncherAsync $cancelJob $cancelFile 900
  Add-Result "cancellation" ($cancelled.status -eq "cancelled" -and $cancelled.exitCode -eq 125 -and $cancelled.cancelled -eq $true) ("status=" + $cancelled.status + " exit=" + $cancelled.exitCode)

  # 6. Timeout terminates the tree with exit 124.
  $timed = Invoke-Launcher (New-Job "s6" @("/c", "for /L %i in (1,1,9000000) do @rem") @{ timeoutMs = 700 })
  Add-Result "timeout" ($timed.Response.status -eq "timeout" -and $timed.Response.exitCode -eq 124) ("status=" + $timed.Response.status + " exit=" + $timed.Response.exitCode)

  # 7. Concurrent executions keep separate sinks and outcomes.
  $jobs = @("c1", "c2") | ForEach-Object {
    Start-Job -ScriptBlock {
      param($path, $json)
      $info = New-Object System.Diagnostics.ProcessStartInfo
      $info.FileName = $path; $info.UseShellExecute = $false; $info.CreateNoWindow = $true
      $info.RedirectStandardInput = $true; $info.RedirectStandardOutput = $true
      $process = [Diagnostics.Process]::Start($info)
      $process.StandardInput.Write($json); $process.StandardInput.Close()
      $process.WaitForExit(60000) | Out-Null
      return $process.StandardOutput.ReadToEnd()
    } -ArgumentList $exe, ((New-Job $_ @("/c", "echo JOB_$_ & for /L %i in (1,1,2000000) do @rem") @{}) | ConvertTo-Json -Depth 8 -Compress)
  }
  $concurrent = @($jobs | Receive-Job -Wait -AutoRemoveJob)
  $c1 = Read-Text (Join-Path $out "c1.out")
  $c2 = Read-Text (Join-Path $out "c2.out")
  Add-Result "concurrent-execution" ($concurrent.Count -eq 2 -and $c1 -match "JOB_c1" -and $c2 -match "JOB_c2" -and $c1 -notmatch "JOB_c2" -and $c2 -notmatch "JOB_c1") ("outputs=" + $concurrent.Count + " c1=" + $c1.Trim().Length + "B c2=" + $c2.Trim().Length + "B")

  # 8. An output sink outside every authorized writable root is refused.
  $outside = Invoke-Launcher (New-Job "s8" @("/c", "echo NOPE") @{ outputFile = (Join-Path $protected "escape.out") })
  Add-Result "sink-outside-denied" ($outside.Response.status -eq "error" -and $outside.Response.error.code -eq "SESSION_PATH_NOT_AUTHORIZED" -and -not (Test-Path (Join-Path $protected "escape.out"))) ("code=" + $outside.Response.error.code)

  # 9. A junction on the sink path is refused rather than followed.
  $link = Join-Path $temp "link-to-protected"
  New-Item -ItemType Junction -Path $link -Target $protected | Out-Null
  $junction = Invoke-Launcher (New-Job "s9" @("/c", "echo NOPE") @{ outputFile = (Join-Path $link "junction.out") })
  Add-Result "sink-junction-denied" ($junction.Response.status -eq "error" -and $junction.Response.error.code -eq "SESSION_PATH_REPARSE_POINT" -and -not (Test-Path (Join-Path $protected "junction.out"))) ("code=" + $junction.Response.error.code)
  & cmd.exe /c rmdir $link | Out-Null

  # 10. Protocol v1 request still runs, without a sink.
  $v1 = @{
    protocolVersion = 1; executionId = "v1"; projectId = "proj-alpha"
    executable = (Join-Path $env:SystemRoot "System32\cmd.exe")
    arguments = @("/c", "echo V1_MARKER > $alpha\v1.txt")
    workingDirectory = $alpha; tempDirectory = $temp
    filesystemRoots = @(@{ path = $alpha; mode = "read-write" }); timeoutMs = 20000
  }
  $legacy = Invoke-Launcher $v1
  Add-Result "protocol-v1-compatible" ($legacy.Response.status -eq "ok" -and $legacy.Response.protocolVersion -eq 1 -and $legacy.Response.outputFile -eq $null -and (Read-Text (Join-Path $alpha "v1.txt")).Trim() -eq "V1_MARKER") ("version=" + $legacy.Response.protocolVersion)

  # 11. Protocol v2 validation: a sink is mandatory, stale cancel flags are rejected.
  $missingSink = Invoke-Launcher (New-Job "s11" @("/c", "echo X") @{ outputFile = $null })
  $stale = Join-Path $temp "stale.cancel"
  Set-Content -Path $stale -Value "1"
  $staleJob = Invoke-Launcher (New-Job "s11b" @("/c", "echo X") @{ cancelFile = $stale })
  Add-Result "protocol-v2-validation" ($missingSink.Response.error.code -eq "OUTPUT_REQUIRED" -and $staleJob.Response.error.code -eq "STALE_CANCEL_FILE") ("missing=" + $missingSink.Response.error.code + " stale=" + $staleJob.Response.error.code)

  # 12. No unrestricted fallback: a weaker isolation level is refused.
  $fallback = Invoke-Launcher (New-Job "s12" @("/c", "echo X") @{ isolationLevel = "preferred" })
  Add-Result "no-unconfined-fallback" ($fallback.Response.status -eq "error" -and $fallback.Response.error.code -eq "INVALID_ISOLATION") ("code=" + $fallback.Response.error.code)

  $failed = @($results | Where-Object { -not $_.Pass }).Count
  Write-Output ("SUMMARY passed=" + ($results.Count - $failed) + " failed=" + $failed)
  if ($failed -eq 0) { Write-Output "DECISION=PASS" } else { Write-Output "DECISION=FAIL" }
}
finally {
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
