# OB-40S-03: optional, explicitly-invoked volume-root metadata provisioning for the AppContainer.
#
# WHY THIS EXISTS
# Node's module loader and Git's ref/lock helpers resolve paths by calling realpath/stat, which walks
# from the volume root. An AppContainer has no access control entry on the volume root object, so that
# walk fails with `EPERM: operation not permitted, lstat 'C:\'` (node script.js, npm) or
# `unable to create directory for .../.git/HEAD` (git init). The grant below answers those attribute
# queries and nothing else.
#
# WHAT IT GRANTS
#   SID     S-1-15-2-1 (ALL APPLICATION PACKAGES)
#   Rights  FILE_READ_ATTRIBUTES + SYNCHRONIZE
#   Scope   the volume root only, non-inheriting, allow
# It grants no FILE_READ_DATA, no FILE_LIST_DIRECTORY, no write, no delete, and no inheritance, so a
# sandboxed process still cannot read or list the root or any other directory it was not granted.
#
# IT IS NOT AUTOMATIC. The application, launcher, and installer never call this script. A human runs
# it from an elevated PowerShell, after reading docs/security/ob40s3/README.md, and can roll it back:
#
#   powershell -File script/windows-provision-volume-root.ps1            # dry run, no change
#   powershell -File script/windows-provision-volume-root.ps1 -Apply     # requires elevation
#   powershell -File script/windows-provision-volume-root.ps1 -Remove    # exact rollback
#
# Applying is a machine-wide security change: every AppContainer on the machine gains the same
# attribute-only access to the volume root. The narrower alternative - a dedicated capability SID in
# the launcher's token - is described in the package document and is not implemented here because it
# requires a launcher change that cannot be verified without a signed rebuild.
[CmdletBinding()]
param(
  [switch]$Apply,
  [switch]$Remove,
  [string[]]$Volumes = @()
)

$ErrorActionPreference = "Stop"
$SidValue = "S-1-15-2-1"
$Rights = [System.Security.AccessControl.FileSystemRights]::ReadAttributes -bor `
  [System.Security.AccessControl.FileSystemRights]::Synchronize

function Get-Elevated {
  $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function New-ProvisionRule {
  $sid = New-Object System.Security.Principal.SecurityIdentifier($SidValue)
  return New-Object System.Security.AccessControl.FileSystemAccessRule(
    $sid,
    $Rights,
    [System.Security.AccessControl.InheritanceFlags]::None,
    [System.Security.AccessControl.PropagationFlags]::None,
    [System.Security.AccessControl.AccessControlType]::Allow)
}

# Resolves an ACE's identity without throwing on an unresolvable SID: the well-known package authority
# SID can be reported either as its SID string or as its translated account name.
function Test-ProvisionIdentity($identity) {
  $name = $identity.ToString()
  return ($name -eq $SidValue) -or ($name -like "*ALL APPLICATION PACKAGES") -or ($name -like "*S-1-15-2-*")
}

function Test-ProvisionRule($rule) {
  return (Test-ProvisionIdentity $rule.IdentityReference) -and `
    (($rule.FileSystemRights -band $Rights) -eq $Rights) -and `
    ($rule.AccessControlType -eq [System.Security.AccessControl.AccessControlType]::Allow) -and `
    ($rule.InheritanceFlags -eq [System.Security.AccessControl.InheritanceFlags]::None)
}

if ($Volumes.Count -eq 0) {
  $Volumes = @(Get-PSDrive -PSProvider FileSystem |
    Where-Object { $_.Root -match '^[A-Za-z]:\\$' } |
    ForEach-Object { $_.Root })
}

if (-not ($Apply -or $Remove)) {
  Write-Output "DRY RUN - no access control list is changed."
  Write-Output "  SID:    $SidValue (ALL APPLICATION PACKAGES)"
  Write-Output "  Rights: ReadAttributes + Synchronize (no read, list, write, or delete)"
  Write-Output "  Scope:  volume root only, non-inheriting"
  foreach ($volume in $Volumes) {
    $acl = Get-Acl -Path $volume
    $present = @($acl.Access | Where-Object { Test-ProvisionRule $_ }).Count
    Write-Output "  $volume - matching rules currently present: $present"
  }
  Write-Output "Run with -Apply to add, or -Remove to roll back. Both require elevation."
  exit 0
}

if (-not (Get-Elevated)) {
  throw "Changing a machine-wide ACL requires an elevated PowerShell. Nothing was changed."
}

foreach ($volume in $Volumes) {
  $acl = Get-Acl -Path $volume
  if ($Remove) {
    $matches = @($acl.Access | Where-Object { Test-ProvisionRule $_ })
    if ($matches.Count -eq 0) {
      Write-Output "SKIP    $volume - no provisioning rule present"
      continue
    }
    # Removes only the exact rule this script adds; other entries for the same SID are left alone.
    foreach ($match in $matches) {
      $acl.RemoveAccessRuleSpecific($match) | Out-Null
    }
    Set-Acl -Path $volume -AclObject $acl
    Write-Output "REMOVED $volume - $($matches.Count) provisioning rule(s)"
    continue
  }

  if (@($acl.Access | Where-Object { Test-ProvisionRule $_ }).Count -gt 0) {
    Write-Output "PRESENT $volume - provisioning rule already present"
    continue
  }
  $acl.AddAccessRule((New-ProvisionRule))
  Set-Acl -Path $volume -AclObject $acl
  Write-Output "APPLIED $volume - ReadAttributes + Synchronize for $SidValue"
}

Write-Output "Done. Verify with W-ROOT-1 in docs/security/ob40s3/README.md, then roll back with -Remove if the result is not wanted."
