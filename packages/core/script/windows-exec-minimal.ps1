# Minimal bounded test: can a freshly compiled .NET Framework executable run here?
$ErrorActionPreference = "Continue"
$dir = Join-Path $env:TEMP "ob40m-min"
Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
New-Item -ItemType Directory $dir | Out-Null
$src = Join-Path $dir "hello.cs"
Set-Content -Path $src -Value 'public static class H { public static int Main() { System.Console.WriteLine("HELLO_OK"); return 0; } }' -Encoding ASCII
$csc = Join-Path $env:SystemRoot "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
& $csc -nologo -target:exe "-out:$dir\hello.exe" $src
Write-Output ("compile.exit=" + $LASTEXITCODE)
Write-Output ("exe.exists=" + (Test-Path "$dir\hello.exe"))
$sw = [Diagnostics.Stopwatch]::StartNew()
$p = Start-Process "$dir\hello.exe" -PassThru -NoNewWindow -RedirectStandardOutput "$dir\out.txt" -RedirectStandardError "$dir\err.txt"
Write-Output ("started=" + ($p -ne $null) + " pid=" + $p.Id)
$done = $p.WaitForExit(30000)
Write-Output ("exit.done=" + $done + " ms=" + $sw.ElapsedMilliseconds + " code=" + $(if ($done) { $p.ExitCode } else { "n/a" }))
if (-not $done) { try { $p.Kill() } catch { } }
Write-Output ("out=" + (Get-Content "$dir\out.txt" -Raw -ErrorAction SilentlyContinue))
Write-Output ("err=" + (Get-Content "$dir\err.txt" -Raw -ErrorAction SilentlyContinue))
$bun = (Get-Command bun -ErrorAction SilentlyContinue)
if ($bun) { Write-Output ("bun=" + (& $bun.Source --version)) }
