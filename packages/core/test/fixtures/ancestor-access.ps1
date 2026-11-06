# Support for the ancestor access probe. It derives the AppContainer SID the launcher will use for a
# given profile name and applies or removes ACEs on directories the probe created, so the security
# properties of an ancestor grant can be measured without touching any production ACL.

param(
  [Parameter(Mandatory = $true)][ValidateSet("sid", "sddl", "grant", "revoke", "delete")][string]$Action,
  [string]$Profile,
  [string]$Sid,
  [string]$Paths = "",
  [string]$Rights = "Traverse"
)

$ErrorActionPreference = "Stop"

Add-Type -Namespace Ob40Probe -Name Native -MemberDefinition @'
[DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int CreateAppContainerProfile(string name, string displayName, string description, IntPtr capabilities, int count, out IntPtr sid);
[DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
[DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int DeleteAppContainerProfile(string name);
[DllImport("advapi32.dll", CharSet = CharSet.Unicode)] public static extern bool ConvertSidToStringSid(IntPtr sid, out IntPtr text);
[DllImport("kernel32.dll")] public static extern IntPtr LocalFree(IntPtr memory);
'@

function ConvertTo-SidText([IntPtr]$pointer) {
  $text = [IntPtr]::Zero
  if (-not [Ob40Probe.Native]::ConvertSidToStringSid($pointer, [ref]$text)) { throw "SID conversion failed" }
  $value = [System.Runtime.InteropServices.Marshal]::PtrToStringUni($text)
  [void][Ob40Probe.Native]::LocalFree($text)
  return $value
}

function Get-ContainerSid([string]$name) {
  $pointer = [IntPtr]::Zero
  # An existing profile is expected once the launcher has run, and its SID is derived from the same
  # name, so either outcome yields the identity the sandbox will use.
  $hr = [Ob40Probe.Native]::CreateAppContainerProfile($name, $name, "OpenBots ancestor access probe", [IntPtr]::Zero, 0, [ref]$pointer)
  if ($hr -ne 0) {
    $hr = [Ob40Probe.Native]::DeriveAppContainerSidFromAppContainerName($name, [ref]$pointer)
    if ($hr -ne 0) { throw ("AppContainer profile unavailable (0x{0:X8})" -f $hr) }
  }
  return ConvertTo-SidText $pointer
}

function Set-AncestorRights([string]$path, [string]$sidText, [System.Security.AccessControl.FileSystemRights]$access, [bool]$add) {
  $acl = Get-Acl -LiteralPath $path
  $identity = New-Object System.Security.Principal.SecurityIdentifier($sidText)
  # No inheritance and no propagation: an ancestor grant must never reach the content below it.
  $rule = New-Object System.Security.AccessControl.FileSystemAccessRule(
    $identity,
    $access,
    [System.Security.AccessControl.InheritanceFlags]::None,
    [System.Security.AccessControl.PropagationFlags]::None,
    [System.Security.AccessControl.AccessControlType]::Allow
  )
  if ($add) {
    $acl.AddAccessRule($rule)
  } else {
    $existing = @($acl.Access | Where-Object { $_.IdentityReference.Value -eq $sidText })
    foreach ($item in $existing) { [void]$acl.RemoveAccessRule($item) }
  }
  Set-Acl -LiteralPath $path -AclObject $acl
}

$targets = @($Paths -split "\|" | Where-Object { $_ -ne "" })

switch ($Action) {
  "sid" {
    if (-not $Profile) { throw "Profile is required" }
    Get-ContainerSid $Profile
  }
  "sddl" {
    $result = [ordered]@{}
    foreach ($path in $targets) { $result[$path] = (Get-Acl -LiteralPath $path).Sddl }
    $result | ConvertTo-Json -Compress
  }
  "grant" {
    $access = [System.Security.AccessControl.FileSystemRights]$Rights
    foreach ($path in $targets) { Set-AncestorRights $path $Sid $access $true }
    $result = [ordered]@{}
    foreach ($path in $targets) { $result[$path] = (Get-Acl -LiteralPath $path).Sddl }
    $result | ConvertTo-Json -Compress
  }
  "revoke" {
    foreach ($path in $targets) { Set-AncestorRights $path $Sid ([System.Security.AccessControl.FileSystemRights]::Traverse) $false }
    $result = [ordered]@{}
    foreach ($path in $targets) { $result[$path] = (Get-Acl -LiteralPath $path).Sddl }
    $result | ConvertTo-Json -Compress
  }
  "delete" {
    if ($Profile) { [void][Ob40Probe.Native]::DeleteAppContainerProfile($Profile) }
  }
}
