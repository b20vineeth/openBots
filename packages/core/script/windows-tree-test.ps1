# Verifies a grandchild is created inside the job and terminated with it.
$ErrorActionPreference = "Continue"
$exe = "D:\app\proj\openbots\packages\core\native\windows-sandbox\bin\launcher-env3.exe"
$root = Join-Path $env:TEMP ("ob40m-tree-" + [guid]::NewGuid().ToString("N"))
$workspace = Join-Path $root "workspace"
$temp = Join-Path $root "temp"
New-Item -ItemType Directory -Path $workspace, $temp -Force | Out-Null

$job = @{
  protocolVersion = 1
  executionId = "tree1"
  projectId = "proj-tree"
  executable = (Join-Path $env:SystemRoot "System32\cmd.exe")
  arguments = @("/c", "start /b cmd /c findstr /s /i a C:\Windows\System32\notepad.exe")
  workingDirectory = $workspace
  tempDirectory = $temp
  filesystemRoots = @(@{ path = $workspace; mode = "read-write" })
  timeoutMs = 1200
}

$info = New-Object System.Diagnostics.ProcessStartInfo
$info.FileName = $exe
$info.UseShellExecute = $false
$info.CreateNoWindow = $true
$info.RedirectStandardInput = $true
$info.RedirectStandardOutput = $true
$info.RedirectStandardError = $true
$before = @(Get-Process cmd -ErrorAction SilentlyContinue).Count
$process = [Diagnostics.Process]::Start($info)
$process.StandardInput.Write(($job | ConvertTo-Json -Depth 8 -Compress))
$process.StandardInput.Close()
$process.WaitForExit(30000) | Out-Null
$response = ($process.StandardOutput.ReadToEnd()) | ConvertFrom-Json
Start-Sleep -Milliseconds 900
$after = @(Get-Process cmd -ErrorAction SilentlyContinue).Count

Write-Output ("timedOut=" + $response.timedOut + " exitCode=" + $response.exitCode)
Write-Output ("totalProcesses=" + $response.totalProcesses + " activeProcesses=" + $response.activeProcesses)
Write-Output ("cmd.before=" + $before + " cmd.after=" + $after)
Write-Output ("tree.term=" + [bool]($response.timedOut -eq $true -and $response.exitCode -eq 124 -and $response.totalProcesses -ge 3 -and $after -le $before))
if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
