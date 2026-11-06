# Verifies the sandboxed child gets only the constructed environment.
$ErrorActionPreference = "Continue"
$exe = "D:\app\proj\openbots\packages\core\native\windows-sandbox\bin\launcher-env3.exe"
$root = Join-Path $env:TEMP ("ob40m-env-" + [guid]::NewGuid().ToString("N"))
$workspace = Join-Path $root "workspace"
$temp = Join-Path $root "temp"

function Invoke-Launcher($job) {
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
  $process.WaitForExit(30000) | Out-Null
  $stdout = $process.StandardOutput.ReadToEnd()
  $stderr = $process.StandardError.ReadToEnd()
  $response = $null
  if ($stdout.Trim()) { try { $response = $stdout | ConvertFrom-Json } catch { } }
  return [pscustomobject]@{ Exit = $process.ExitCode; Response = $response; Raw = $stdout.Trim(); Error = $stderr.Trim() }
}

try {
  New-Item -ItemType Directory -Path $workspace, $temp -Force | Out-Null
  Set-Content -Path (Join-Path $workspace "input.txt") -Value "INPUT" -NoNewline
  $env:OB40_SYNTH_SECRET = "leak-me"

  $job = @{
    protocolVersion = 1
    executionId = "env1"
    projectId = "proj-env"
    executable = (Join-Path $env:SystemRoot "System32\cmd.exe")
    arguments = @("/c", "set > $workspace\env.txt")
    workingDirectory = $workspace
    tempDirectory = $temp
    filesystemRoots = @(@{ path = $workspace; mode = "read-write" })
    timeoutMs = 10000
  }
  $run = Invoke-Launcher $job
  Write-Output ("run.exit=" + $run.Exit + " status=" + $run.Response.status)
  if ($run.Response.status -eq "error") { Write-Output ("error=" + $run.Response.error.code + " " + $run.Response.error.message) }

  $envFile = Join-Path $workspace "env.txt"
  $text = if (Test-Path $envFile) { Get-Content $envFile -Raw } else { "" }
  Write-Output ("env.captured=" + (Test-Path $envFile))
  Write-Output ("env.hasPath=" + [bool]($text -match "(?m)^PATH="))
  Write-Output ("env.hasSystemRoot=" + [bool]($text -match "(?m)^SystemRoot="))
  Write-Output ("env.leaksSecret=" + [bool]($text -match "OB40_SYNTH_SECRET"))
  Write-Output ("env.hasUserProfile=" + [bool]($text -match "USERPROFILE"))
  Write-Output ("env.hasAppData=" + [bool]($text -match "APPDATA"))
  Write-Output ("env.hasTemp=" + [bool]($text -match ("(?m)^TEMP=" + [regex]::Escape($temp))))

  $override = $job.Clone()
  $override.executionId = "env2"
  $override.environment = @{ PATH = "C:\evil" }
  $denied = Invoke-Launcher $override
  Write-Output ("override.path=" + $denied.Response.error.code)

  $secret = $job.Clone()
  $secret.executionId = "env3"
  $secret.environment = @{ MY_API_KEY = "x" }
  $secretDenied = Invoke-Launcher $secret
  Write-Output ("override.secret=" + $secretDenied.Response.error.code)
}
finally {
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
