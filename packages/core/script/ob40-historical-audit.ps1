# Read-only OB-40 historical audit: which AppContainer execution SIDs are still on disk, and which
# OpenBots profiles exist. Prints evidence and changes nothing; removal stays a separate, approved
# operation. Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/ob40-historical-audit.ps1

param(
  [string]$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "../../..")).Path,
  [switch]$IncludeProfile
)

$ErrorActionPreference = "SilentlyContinue"

# An AppContainer SID is only evidence of OpenBots ownership once it is derived from a profile name
# this product created, so mapping is done by name rather than by SID shape.
$source = @"
using System;
using System.Runtime.InteropServices;
public static class OpenBotsSid {
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool ConvertSidToStringSidW(IntPtr sid, out IntPtr value);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr memory);
    public static string Of(string name) {
        IntPtr sid;
        if (DeriveAppContainerSidFromAppContainerName(name, out sid) != 0) return "";
        IntPtr value;
        if (!ConvertSidToStringSidW(sid, out value)) return "";
        string text = Marshal.PtrToStringUni(value);
        LocalFree(value);
        return text;
    }
}
"@
Add-Type -TypeDefinition $source

$storage = "HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Storage"
$profiles = @()
if (Test-Path $storage) {
  $profiles = Get-ChildItem -LiteralPath $storage |
    Where-Object { $_.PSChildName -like "openbots*" -or $_.PSChildName -like "OpenBots*" } |
    ForEach-Object { [pscustomobject]@{ Name = $_.PSChildName; Sid = [OpenBotsSid]::Of($_.PSChildName) } }
}

$roots = @($ProjectRoot)
if ($IncludeProfile) { $roots += $env:USERPROFILE }

$paths = @(Get-Item -LiteralPath $ProjectRoot)
$paths += Get-ChildItem -LiteralPath $ProjectRoot -Directory -Recurse -Force |
  Where-Object { $_.FullName -notmatch "\\(node_modules|\.git|\.tmp|doc|dist|out)\\" }
if ($IncludeProfile) {
  # Walking the whole profile tree is minutes of I/O over AppData. The root and its direct children
  # are where a grant inherited from a broad approved root surfaces, so they are scanned instead.
  $paths += Get-Item -LiteralPath $env:USERPROFILE
  $paths += Get-ChildItem -LiteralPath $env:USERPROFILE -Force | Where-Object { $_.PSIsContainer }
}

$hits = @()
if ($true) {
  foreach ($path in $paths) {
    $acl = Get-Acl -LiteralPath $path.FullName
    if (-not $acl) { continue }
    foreach ($rule in $acl.Access) {
      if ($rule.IdentityReference.Value -notlike "S-1-15-2-*") { continue }
      $owner = $profiles | Where-Object { $_.Sid -eq $rule.IdentityReference.Value } | Select-Object -First 1
      $hits += [pscustomobject]@{
        Path = $path.FullName
        Sid = $rule.IdentityReference.Value
        Profile = if ($owner) { $owner.Name } else { "UNATTRIBUTED" }
        Rights = $rule.FileSystemRights
        Inherited = $rule.IsInherited
      }
    }
  }
}

Write-Output ("PROFILE_COUNT=" + $profiles.Count)
Write-Output ("SCANNED_ROOTS=" + ($roots -join ";"))
Write-Output ("ACE_HITS=" + $hits.Count)
Write-Output ("UNATTRIBUTED=" + ($hits | Where-Object { $_.Profile -eq "UNATTRIBUTED" }).Count)
Write-Output ""
$hits | Format-Table Path, Profile, Rights, Inherited -AutoSize | Out-String -Width 240
