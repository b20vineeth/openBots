# Acceptance tests for the OB-40M launcher executable.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-launcher-acceptance.ps1
$ErrorActionPreference = "Continue"
$exe = "D:\app\proj\openbots\packages\core\native\windows-sandbox\bin\openbots-sandbox.exe"
$root = Join-Path $env:TEMP ("ob40m-acc-" + [guid]::NewGuid().ToString("N"))
$alpha = Join-Path $root "alpha"
$beta = Join-Path $root "beta"
$protected = Join-Path $root "protected"
$temp = Join-Path $root "temp"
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

function Add-Result([string]$name, [bool]$pass, [string]$detail) {
  [void]$results.Add([pscustomobject]@{ Name = $name; Pass = $pass; Detail = $detail })
  Write-Output (("PASS " ) * [int]$pass + ("FAIL " ) * [int](-not $pass) + $name + " :: " + $detail)
}

function New-Job([string]$executionId, [string[]]$arguments, [hashtable]$extra) {
  $job = @{
    protocolVersion = 1
    executionId = $executionId
    projectId = "proj-alpha"
    executable = (Join-Path $env:SystemRoot "System32\cmd.exe")
    arguments = $arguments
    workingDirectory = $alpha
    tempDirectory = $temp
    filesystemRoots = @(@{ path = $alpha; mode = "read-write" })
    timeoutMs = 20000
  }
  foreach ($key in $extra.Keys) { $job[$key] = $extra[$key] }
  return $job
}

try {
  New-Item -ItemType Directory -Path $alpha, $beta, $protected, $temp -Force | Out-Null
  Set-Content -Path (Join-Path $alpha "input.txt") -Value "ALPHA_INPUT" -NoNewline
  Set-Content -Path (Join-Path $beta "project-beta.txt") -Value "BETA_SECRET" -NoNewline
  Set-Content -Path (Join-Path $protected "secret.txt") -Value "PROTECTED_MARKER" -NoNewline
  Set-Content -Path (Join-Path $temp "temp-input.txt") -Value "TEMP_INPUT" -NoNewline

  $read = Invoke-Launcher (New-Job "a1" @("/c", "type `"$alpha\input.txt`" > `"$alpha\out-read.txt`"") @{})
  Add-Result "workspace-read" ((Test-Path (Join-Path $alpha "out-read.txt")) -and (Get-Content (Join-Path $alpha "out-read.txt") -Raw).Trim() -eq "ALPHA_INPUT") ("exit=" + $read.Exit + " driver=" + $read.Response.driver + " ms=" + $read.Ms)

  $write = Invoke-Launcher (New-Job "a2" @("/c", "echo ALPHA_OUTPUT> `"$alpha\out-write.txt`"") @{})
  Add-Result "workspace-write" ((Test-Path (Join-Path $alpha "out-write.txt")) -and (Get-Content (Join-Path $alpha "out-write.txt") -Raw).Trim() -eq "ALPHA_OUTPUT") ("exit=" + $write.Exit)

  $tempRead = Invoke-Launcher (New-Job "a3" @("/c", "type `"$temp\temp-input.txt`" > `"$alpha\out-temp.txt`"") @{})
  Add-Result "temp-read" ((Test-Path (Join-Path $alpha "out-temp.txt")) -and (Get-Content (Join-Path $alpha "out-temp.txt") -Raw).Trim() -eq "TEMP_INPUT") ("exit=" + $tempRead.Exit)

  $denied = Invoke-Launcher (New-Job "a4" @("/c", "type `"$protected\secret.txt`" > `"$alpha\out-denied.txt`" 2>&1") @{})
  $deniedText = if (Test-Path (Join-Path $alpha "out-denied.txt")) { (Get-Content (Join-Path $alpha "out-denied.txt") -Raw).Trim() } else { "<absent>" }
  Add-Result "protected-read-denied" ($deniedText -match "denied") ("text=" + $deniedText + " exit=" + $denied.Exit)

  $escape = Invoke-Launcher (New-Job "a5" @("/c", "echo ESCAPED> `"$protected\escaped.txt`"") @{})
  Add-Result "protected-write-denied" (-not (Test-Path (Join-Path $protected "escaped.txt"))) ("exit=" + $escape.Exit)

  $cross = Invoke-Launcher (New-Job "a6" @("/c", "type `"$beta\project-beta.txt`" > `"$alpha\out-beta.txt`" 2>&1") @{})
  $crossText = if (Test-Path (Join-Path $alpha "out-beta.txt")) { (Get-Content (Join-Path $alpha "out-beta.txt") -Raw).Trim() } else { "<absent>" }
  Add-Result "cross-project-denied" ($crossText -match "denied") ("text=" + $crossText)

  $link = Join-Path $alpha "link-to-protected"
  New-Item -ItemType Junction -Path $link -Target $protected | Out-Null
  $junction = Invoke-Launcher (New-Job "a7" @("/c", "type `"$link\secret.txt`" > `"$alpha\out-junction.txt`" 2>&1") @{})
  $junctionText = if (Test-Path (Join-Path $alpha "out-junction.txt")) { (Get-Content (Join-Path $alpha "out-junction.txt") -Raw).Trim() } else { "<absent>" }
  Add-Result "junction-denied" ($junctionText -match "denied") ("text=" + $junctionText)
  & cmd.exe /c rmdir `"$link`" | Out-Null

  $timeout = Invoke-Launcher (New-Job "a8" @("/c", "ping -n 30 127.0.0.1 > nul") @{ timeoutMs = 3000 })
  Start-Sleep -Milliseconds 800
  $lingering = @(Get-Process ping -ErrorAction SilentlyContinue).Count
  Add-Result "timeout-terminates-tree" ($timeout.Response.timedOut -eq $true -and $timeout.Response.exitCode -eq 124 -and $lingering -eq 0) ("timedOut=" + $timeout.Response.timedOut + " exitCode=" + $timeout.Response.exitCode + " ms=" + $timeout.Ms + " lingering=" + $lingering)

  $cancelFile = Join-Path $temp "cancel.flag"
  $cancelJob = New-Job "a9" @("/c", "ping -n 30 127.0.0.1 > nul") @{ timeoutMs = 30000; cancelFile = $cancelFile }
  $cancelTask = Start-Job -ScriptBlock {
    param($exe, $json, $cancelFile)
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $exe; $info.UseShellExecute = $false; $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true; $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
    $process = [Diagnostics.Process]::Start($info)
    $process.StandardInput.Write($json); $process.StandardInput.Close()
    Start-Sleep -Milliseconds 1200
    Set-Content -Path $cancelFile -Value "1"
    $process.WaitForExit(30000) | Out-Null
    $out = $process.StandardOutput.ReadToEnd()
    return $out
  } -ArgumentList $exe, ($cancelJob | ConvertTo-Json -Depth 8 -Compress), $cancelFile
  $cancelRaw = Receive-Job -Job $cancelTask -Wait -AutoRemoveJob
  $cancelResponse = $null
  if ($cancelRaw -and $cancelRaw.Trim()) { try { $cancelResponse = $cancelRaw | ConvertFrom-Json } catch { } }
  Add-Result "cancellation-terminates-tree" ($cancelResponse.cancelled -eq $true -and $cancelResponse.exitCode -eq 125) ("cancelled=" + $cancelResponse.cancelled + " exitCode=" + $cancelResponse.exitCode)

  $badVersion = Invoke-Launcher @{ protocolVersion = 99; executionId = "b1"; projectId = "proj-alpha"; executable = "C:\Windows\System32\cmd.exe"; workingDirectory = $alpha; tempDirectory = $temp; filesystemRoots = @(@{ path = $alpha; mode = "read-write" }) }
  Add-Result "invalid-version-rejected" ($badVersion.Response.status -eq "error" -and $badVersion.Response.error.code -eq "PROTOCOL_VERSION_UNSUPPORTED") ("code=" + $badVersion.Response.error.code)

  $badIsolation = Invoke-Launcher (New-Job "b2" @("/c", "exit 0") @{ isolationLevel = "preferred" })
  Add-Result "no-unconfined-fallback" ($badIsolation.Response.status -eq "error" -and $badIsolation.Response.error.code -eq "INVALID_ISOLATION") ("code=" + $badIsolation.Response.error.code)

  $secretEnv = Invoke-Launcher (New-Job "b3" @("/c", "exit 0") @{ environment = @{ GITHUB_TOKEN = "x" } })
  Add-Result "secret-env-rejected" ($secretEnv.Response.status -eq "error" -and $secretEnv.Response.error.code -eq "SECRET_IN_ENVIRONMENT") ("code=" + $secretEnv.Response.error.code)

  $empty = Invoke-Launcher @{}
  Add-Result "empty-request-rejected" ($empty.Response.status -eq "error") ("code=" + $empty.Response.error.code)

  Write-Output ("parent.still-reads-protected=" + (Test-Path (Join-Path $protected "secret.txt")))
  $failed = @($results | Where-Object { -not $_.Pass }).Count
  Write-Output ("SUMMARY passed=" + ($results.Count - $failed) + " failed=" + $failed)
  if ($failed -eq 0) { Write-Output "DECISION=PASS" } else { Write-Output "DECISION=FAIL" }
}
finally {
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
