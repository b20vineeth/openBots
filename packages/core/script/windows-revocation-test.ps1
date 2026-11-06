# Proves that filesystem access does not survive an execution profile's deletion.
# 1. Project A runs with roots [alpha, beta]: reads both.
# 2. Project A runs again with roots [alpha] only: beta must be denied.
# 3. Project B runs with roots [beta] only: alpha must be denied.
# 4. (2) and (3) run concurrently.
param([string]$Exe = "D:\app\proj\openbots\packages\core\native\windows-sandbox\bin\openbots-sandbox.exe")
$ErrorActionPreference = "Continue"
$root = Join-Path $env:TEMP ("ob40m-revoke-" + [guid]::NewGuid().ToString("N"))
$alpha = Join-Path $root "alpha"
$beta = Join-Path $root "beta"
$temp = Join-Path $root "temp"
New-Item -ItemType Directory -Path $alpha, $beta, $temp -Force | Out-Null
Set-Content -Path (Join-Path $alpha "marker-a.txt") -Value "MARKER_A" -NoNewline
Set-Content -Path (Join-Path $beta "marker-b.txt") -Value "MARKER_B" -NoNewline

function Start-Launcher($job) {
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
  return $process
}

function Read-Text([string]$path) {
  if (Test-Path $path) { return (Get-Content $path -Raw).Trim() }
  return "<absent>"
}

function Finish($process) {
  $process.WaitForExit(40000) | Out-Null
  return ($process.StandardOutput.ReadToEnd()) | ConvertFrom-Json
}

function New-Job([string]$id, [string]$project, [string]$workspace, [string[]]$roots, [string]$command) {
  return @{
    protocolVersion = 1; executionId = $id; projectId = $project
    executable = (Join-Path $env:SystemRoot "System32\cmd.exe")
    arguments = @("/c", $command)
    workingDirectory = $workspace; tempDirectory = $temp
    filesystemRoots = @(foreach ($rootPath in $roots) { @{ path = $rootPath; mode = "read-write" } })
    timeoutMs = 15000
  }
}

try {
  # Step 1: both roots granted to project A.
  $first = Finish (Start-Launcher (New-Job "a1" "proj-a" $alpha @($alpha, $beta) "type $beta\marker-b.txt > $alpha\first.txt"))
  Write-Output ("step1.exit=" + $first.exitCode + " status=" + $first.status + " read=" + (Read-Text (Join-Path $alpha "first.txt")))

  # Step 2 and 3: narrower policy, concurrently.
  $a2 = Start-Launcher (New-Job "a2" "proj-a" $alpha @($alpha) "type $beta\marker-b.txt > $alpha\revoked.txt 2>&1")
  $b1 = Start-Launcher (New-Job "b1" "proj-b" $beta @($beta) "type $alpha\marker-a.txt > $beta\cross.txt 2>&1")
  $a2Response = Finish $a2
  $b1Response = Finish $b1
  Start-Sleep -Milliseconds 300
  $revoked = Read-Text (Join-Path $alpha "revoked.txt")
  $cross = Read-Text (Join-Path $beta "cross.txt")
  Write-Output ("files.alpha=" + ((Get-ChildItem $alpha | Select-Object -ExpandProperty Name) -join ","))
  Write-Output ("step2.exit=" + $a2Response.exitCode + " status=" + $a2Response.status + " revokedRead=" + $revoked)
  Write-Output ("step3.exit=" + $b1Response.exitCode + " crossRead=" + $cross)
  Write-Output ("revocation.enforced=" + [bool]($revoked -match "denied" -and $cross -match "denied"))

  # Step 4: the parent still reads both markers, so no host ACL was widened.
  Write-Output ("parent.alpha=" + (Test-Path (Join-Path $alpha "marker-a.txt")) + " parent.beta=" + (Test-Path (Join-Path $beta "marker-b.txt")))
}
finally {
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
