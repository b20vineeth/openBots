# Bounded diagnosis of why compiled executables fail to complete on this host.
# Every child is started with a hard wait limit and killed if it overruns.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-exec-diagnose.ps1

$ErrorActionPreference = "Continue"
$root = Join-Path $env:TEMP ("ob40m-diag-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Path $root -Force | Out-Null
$csc = Join-Path $env:SystemRoot "Microsoft.NET\Framework64\v4.0.30319\csc.exe"

function Invoke-Probe([string]$file, [string]$arguments, [string]$stdin, [int]$limitMs, [string]$workingDirectory) {
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $file
  $info.Arguments = $arguments
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $info.RedirectStandardInput = ($null -ne $stdin)
  if ($workingDirectory) { $info.WorkingDirectory = $workingDirectory }
  $watch = [System.Diagnostics.Stopwatch]::StartNew()
  try {
    $process = [System.Diagnostics.Process]::Start($info)
  } catch {
    return [pscustomobject]@{ Start = "FAILED: " + $_.Exception.Message; Exit = $null; Ms = $watch.ElapsedMilliseconds; Out = ""; Err = ""; Killed = $false }
  }
  if ($null -ne $stdin) {
    $process.StandardInput.Write($stdin)
    $process.StandardInput.Close()
  }
  $finished = $process.WaitForExit($limitMs)
  $watch.Stop()
  if (-not $finished) {
    try { $process.Kill() } catch { }
    $process.WaitForExit(2000) | Out-Null
    return [pscustomobject]@{ Start = "OK"; Exit = $null; Ms = $watch.ElapsedMilliseconds; Out = ""; Err = ""; Killed = $true }
  }
  $out = $process.StandardOutput.ReadToEnd()
  $err = $process.StandardError.ReadToEnd()
  return [pscustomobject]@{ Start = "OK"; Exit = $process.ExitCode; Ms = $watch.ElapsedMilliseconds; Out = $out.Trim(); Err = $err.Trim(); Killed = $false }
}

function Show-Probe([string]$name, $probe) {
  Write-Output ($name + " start=" + $probe.Start + " exit=" + $probe.Exit + " killed=" + $probe.Killed + " ms=" + $probe.Ms)
  if ($probe.Out) { Write-Output ("  out=" + $probe.Out) }
  if ($probe.Err) { Write-Output ("  err=" + $probe.Err.Substring(0, [Math]::Min(300, $probe.Err.Length))) }
}

try {
  Write-Output ("ps=" + $PSVersionTable.PSVersion + " clr=" + [System.Environment]::Version + " elevated=" + (New-Object System.Security.Principal.WindowsPrincipal([System.Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator))

  $helloSource = Join-Path $root "hello.cs"
  Set-Content -Path $helloSource -Value 'public static class Hello { public static int Main() { System.Console.WriteLine("HELLO_OK"); return 0; } }' -Encoding ASCII
  $hello = Join-Path $root "hello.exe"
  $compile = Invoke-Probe $csc ("-nologo -target:exe -out:`"" + $hello + "`" `"" + $helloSource + "`"") $null 60000
  Show-Probe "compile.hello" $compile
  Write-Output ("hello.exists=" + (Test-Path $hello))

  if (Test-Path $hello) {
    Show-Probe "hello.ps" (Invoke-Probe $hello "" $null 10000)
    Show-Probe "hello.cmd" (Invoke-Probe (Join-Path $env:SystemRoot "System32\cmd.exe") ("/c `"" + $hello + "`"") $null 10000)
  }

  $launcher = "D:\app\proj\openbots\packages\core\native\windows-sandbox\bin\openbots-sandbox.exe"
  Write-Output ("launcher.exists=" + (Test-Path $launcher))
  if (Test-Path $launcher) {
    $workspace = Join-Path $root "workspace"
    $temp = Join-Path $root "temp"
    New-Item -ItemType Directory -Path $workspace, $temp -Force | Out-Null
    Set-Content -Path (Join-Path $workspace "allowed-input.txt") -Value "WORKSPACE_INPUT" -NoNewline
    $request = @{
      protocolVersion = 1
      executionId = "diag-1"
      projectId = "proj-diag"
      executable = (Join-Path $env:SystemRoot "System32\cmd.exe")
      arguments = @("/c", "exit 5")
      workingDirectory = $workspace
      tempDirectory = $temp
      filesystemRoots = @(@{ path = $workspace; mode = "read-write" })
      timeoutMs = 5000
    } | ConvertTo-Json -Depth 6 -Compress
    $probe = Invoke-Probe $launcher "" $request 20000
    Show-Probe "launcher.minimal" $probe
    Write-Output ("request=" + $request)
  }

  Write-Output "---POLICY"
  $policy = "HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy"
  if (Test-Path $policy) {
    $values = Get-ItemProperty -Path $policy
    foreach ($name in @("VerifiedAndReputablePolicyState", "UMCIAuditMode")) {
      if ($null -ne $values.$name) { Write-Output ("smartAppControl." + $name + "=" + $values.$name) }
    }
  } else { Write-Output "smartAppControl=absent" }

  foreach ($log in @("Microsoft-Windows-AppLocker/EXE and DLL", "Microsoft-Windows-AppLocker/MSI and Script")) {
    try {
      $events = Get-WinEvent -LogName $log -MaxEvents 3 -ErrorAction Stop
      foreach ($event in $events) { Write-Output ("applocker=" + $event.TimeCreated.ToString("s") + " " + $event.Id) }
    } catch { Write-Output ("applocker." + ($log -replace ".*/", "") + "=no events") }
  }

  try {
    $errors = Get-WinEvent -FilterHashtable @{ LogName = "Application"; Level = 2; StartTime = (Get-Date).AddHours(-2) } -MaxEvents 5 -ErrorAction Stop
    foreach ($event in $errors) { Write-Output ("apperror=" + $event.TimeCreated.ToString("s") + " src=" + $event.ProviderName + " id=" + $event.Id) }
  } catch { Write-Output "apperror=none" }

  try {
    $status = Get-MpComputerStatus -ErrorAction Stop
    Write-Output ("defender.realTime=" + $status.RealTimeProtectionEnabled + " tamper=" + $status.IsTamperProtected)
    $threats = Get-MpThreatDetection -ErrorAction Stop | Sort-Object InitialDetectionTime -Descending | Select-Object -First 3
    foreach ($threat in $threats) { Write-Output ("defender.threat=" + $threat.InitialDetectionTime + " " + $threat.Resources) }
  } catch { Write-Output ("defender=unavailable: " + $_.Exception.Message.Substring(0, [Math]::Min(120, $_.Exception.Message.Length))) }

  $streams = Get-Item -Path $launcher -Stream * -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Stream
  Write-Output ("launcher.streams=" + ($streams -join ","))
  Write-Output ("launcher.zone=" + $(try { Get-Content -Path $launcher -Stream Zone.Identifier -ErrorAction Stop } catch { "none" }))
}
finally {
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
