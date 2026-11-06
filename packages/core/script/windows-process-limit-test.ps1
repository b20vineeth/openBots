param([string]$Exe = "D:\app\proj\openbots\packages\core\native\windows-sandbox\bin\openbots-sandbox.exe")
$ErrorActionPreference = "Continue"
$root = Join-Path $env:TEMP ("ob40m-proc-" + [guid]::NewGuid().ToString("N"))
$workspace = Join-Path $root "workspace"
$temp = Join-Path $root "temp"
New-Item -ItemType Directory -Path $workspace, $temp -Force | Out-Null
$csc = Join-Path $env:SystemRoot "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$source = Join-Path $workspace "limit.cs"
Copy-Item "D:\app\proj\openbots\packages\core\native\windows-sandbox\process-limit-helper.cs" $source
& $csc -nologo -target:exe "-out:$workspace\limit.exe" $source | Out-Null
Write-Output ("helper.built=" + (Test-Path "$workspace\limit.exe"))

function Invoke-Launcher($job) {
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $Exe
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardInput = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $process = [Diagnostics.Process]::Start($info)
  $process.StandardInput.Write(($job | ConvertTo-Json -Depth 8 -Compress))
  $process.StandardInput.Close()
  $process.WaitForExit(60000) | Out-Null
  $raw = $process.StandardOutput.ReadToEnd()
  $response = $null
  if ($raw.Trim()) { try { $response = $raw | ConvertFrom-Json } catch { } }
  return [pscustomobject]@{ Exit = $process.ExitCode; Response = $response; Raw = $raw.Trim() }
}

function New-LimitJob([string]$id, [string[]]$arguments, [int]$maxProcesses) {
  return @{
    protocolVersion = 1; executionId = $id; projectId = "proj-limit"
    executable = "$workspace\limit.exe"; arguments = $arguments
    workingDirectory = $workspace; tempDirectory = $temp
    filesystemRoots = @(@{ path = $workspace; mode = "read-write" })
    timeoutMs = 30000; budget = @{ maxProcesses = $maxProcesses }
  }
}

try {
  $atLimit = Join-Path $workspace "at-limit.txt"
  $run = Invoke-Launcher (New-LimitJob "limit1" @("limit", "2", "0", $atLimit) 3)
  Write-Output ("atLimit.exit=" + $run.Exit + " status=" + $run.Response.status + " total=" + $run.Response.totalProcesses + " active=" + $run.Response.activeProcesses)
  Write-Output ("atLimit.result=" + $(if (Test-Path $atLimit) { (Get-Content $atLimit -Raw).Trim() } else { "<absent>" }))

  $recover = Join-Path $workspace "recover.txt"
  $recoverRun = Invoke-Launcher (New-LimitJob "limit2" @("recover", "2", $recover) 3)
  Write-Output ("recover.exit=" + $recoverRun.Exit + " status=" + $recoverRun.Response.status)
  Write-Output ("recover.result=" + $(if (Test-Path $recover) { (Get-Content $recover -Raw).Trim() } else { "<absent>" }))

  $below = Join-Path $workspace "below.txt"
  $belowRun = Invoke-Launcher (New-LimitJob "limit3" @("limit", "0", "0", $below) 5)
  Write-Output ("below.exit=" + $belowRun.Exit + " result=" + $(if (Test-Path $below) { (Get-Content $below -Raw).Trim() } else { "<absent>" }))
}
finally {
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
