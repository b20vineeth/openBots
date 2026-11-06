param([string]$Exe = "D:\app\proj\openbots\packages\core\native\windows-sandbox\bin\launcher-env3.exe")
$ErrorActionPreference = "Continue"
$root = Join-Path $env:TEMP ("ob40m-lim-" + [guid]::NewGuid().ToString("N"))
$alpha = Join-Path $root "project-a"
$beta = Join-Path $root "project-b"
$temp = Join-Path $root "shared-temp"
$host32 = Join-Path $env:SystemRoot "System32\cmd.exe"
$csc = Join-Path $env:SystemRoot "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
New-Item -ItemType Directory -Path $alpha, $beta, $temp -Force | Out-Null
Set-Content -Path (Join-Path $alpha "marker-a.txt") -Value "MARKER_A" -NoNewline
Set-Content -Path (Join-Path $beta "marker-b.txt") -Value "MARKER_B" -NoNewline

function New-Job([string]$id, [string]$project, [string]$workspace, [string[]]$arguments, [hashtable]$extra) {
  $job = @{
    protocolVersion = 1
    executionId = $id
    projectId = $project
    executable = $host32
    arguments = $arguments
    workingDirectory = $workspace
    tempDirectory = $temp
    filesystemRoots = @(@{ path = $workspace; mode = "read-write" })
    timeoutMs = 20000
  }
  foreach ($key in $extra.Keys) { $job[$key] = $extra[$key] }
  return $job
}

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

function Finish($process) {
  $process.WaitForExit(60000) | Out-Null
  $raw = $process.StandardOutput.ReadToEnd()
  $response = $null
  if ($raw.Trim()) { try { $response = $raw | ConvertFrom-Json } catch { } }
  return [pscustomobject]@{ Response = $response; Raw = $raw.Trim() }
}

function Invoke-Job($job) { return Finish (Start-Launcher $job) }

try {
  # Memory-limit workload: 40 x 16 MB allocations against a 64 MB job limit.
  $source = Join-Path $alpha "memhog.cs"
  Set-Content -Path $source -Value 'public static class M { public static int Main() { var list = new System.Collections.Generic.List<byte[]>(); for (int i = 0; i < 40; i++) list.Add(new byte[16 * 1024 * 1024]); System.Console.WriteLine("ALLOCATED"); return 0; } }' -Encoding ASCII
  & $csc -nologo -target:exe "-out:$alpha\memhog.exe" $source | Out-Null
  Write-Output ("memhog.built=" + (Test-Path "$alpha\memhog.exe"))

  if (Test-Path "$alpha\memhog.exe") {
    $memJob = @{
      protocolVersion = 1; executionId = "mem1"; projectId = "proj-mem"
      executable = "$alpha\memhog.exe"; arguments = @()
      workingDirectory = $alpha; tempDirectory = $temp
      filesystemRoots = @(@{ path = $alpha; mode = "read-write" })
      timeoutMs = 20000; budget = @{ maxMemoryBytes = 64MB }
    }
    $mem = Invoke-Job $memJob
    Write-Output ("mem.exit=" + $mem.Response.exitCode + " status=" + $mem.Response.status + " peak=" + $mem.Response.peakMemoryBytes + " timedOut=" + $mem.Response.timedOut)
    Write-Output ("mem.enforced=" + [bool]($mem.Response.exitCode -ne 0 -and $mem.Response.peakMemoryBytes -lt 200MB))

    $memOkJob = @{
      protocolVersion = 1; executionId = "mem2"; projectId = "proj-mem"
      executable = $host32; arguments = @("/c", "exit 0")
      workingDirectory = $alpha; tempDirectory = $temp
      filesystemRoots = @(@{ path = $alpha; mode = "read-write" })
      timeoutMs = 20000; budget = @{ maxMemoryBytes = 256MB }
    }
    $memOk = Invoke-Job $memOkJob
    Write-Output ("mem.below.exit=" + $memOk.Response.exitCode + " peak=" + $memOk.Response.peakMemoryBytes)
  }

  # Active-process limit: root plus three descendants against a limit of two.
  $procJob = New-Job "proc1" "proj-proc" $alpha @("/c", "start /b cmd /c exit 0 & start /b cmd /c exit 0 & start /b cmd /c exit 0 & exit 0") @{ budget = @{ maxProcesses = 2 }; timeoutMs = 15000 }
  $proc = Invoke-Job $procJob
  Write-Output ("proc.total=" + $proc.Response.totalProcesses + " active=" + $proc.Response.activeProcesses + " exit=" + $proc.Response.exitCode)
  Write-Output ("proc.enforced=" + [bool]($proc.Response.totalProcesses -le 2))

  # Four concurrent jobs: two per project, each reading its own marker and probing the other.
  $running = @()
  foreach ($index in 1..2) {
    $running += Start-Launcher (New-Job ("a$index") "proj-a" $alpha @("/c", "type $alpha\marker-a.txt > $alpha\out-a$index.txt & type $beta\marker-b.txt > $alpha\cross-a$index.txt 2>&1") @{ timeoutMs = 20000 })
    $running += Start-Launcher (New-Job ("b$index") "proj-b" $beta @("/c", "type $beta\marker-b.txt > $beta\out-b$index.txt & type $alpha\marker-a.txt > $beta\cross-b$index.txt 2>&1") @{ timeoutMs = 20000 })
  }
  $watch = [Diagnostics.Stopwatch]::StartNew()
  $results = @()
  foreach ($process in $running) { $results += (Finish $process).Response }
  $watch.Stop()
  Write-Output ("concurrent.count=" + $results.Count + " ms=" + $watch.ElapsedMilliseconds + " idsDistinct=" + (@($results.executionId | Sort-Object -Unique).Count -eq 4))
  Write-Output ("concurrent.statuses=" + (($results.status | Sort-Object -Unique) -join ","))
  $ownA = (Get-Content (Join-Path $alpha "out-a1.txt") -Raw).Trim()
  $ownB = (Get-Content (Join-Path $beta "out-b1.txt") -Raw).Trim()
  $crossA = (Get-Content (Join-Path $alpha "cross-a1.txt") -Raw).Trim()
  $crossB = (Get-Content (Join-Path $beta "cross-b1.txt") -Raw).Trim()
  Write-Output ("concurrent.ownA=" + $ownA + " ownB=" + $ownB)
  Write-Output ("concurrent.crossA=" + $crossA)
  Write-Output ("concurrent.crossB=" + $crossB)
  Write-Output ("concurrent.isolated=" + [bool]($ownA -eq "MARKER_A" -and $ownB -eq "MARKER_B" -and $crossA -match "denied" -and $crossB -match "denied"))

  # Profile reuse with changed roots: a second run for project-a must not gain beta access.
  $reuse = Invoke-Job (New-Job "a3" "proj-a" $alpha @("/c", "type $beta\marker-b.txt > $alpha\reuse.txt 2>&1") @{ timeoutMs = 15000 })
  Write-Output ("reuse.denied=" + [bool]((Get-Content (Join-Path $alpha "reuse.txt") -Raw) -match "denied"))
}
finally {
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
