# Diagnostic for the restricted-token launcher: which token shape can start a child at all?
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-sandbox-launcher-variants.ps1

$ErrorActionPreference = "Stop"
$root = Join-Path $env:TEMP ("ob40k-var-" + [guid]::NewGuid().ToString("N"))
$workspace = Join-Path $root "workspace"
$protected = Join-Path $root "protected"

$source = @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class VariantLauncher {
    [StructLayout(LayoutKind.Sequential)]
    public struct STARTUPINFO {
        public uint cb; public IntPtr lpReserved; public IntPtr lpDesktop; public IntPtr lpTitle;
        public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public ushort wShowWindow, cbReserved2; public IntPtr lpReserved2;
        public IntPtr hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PROCESS_INFORMATION { public IntPtr hProcess; public IntPtr hThread; public uint dwProcessId; public uint dwThreadId; }

    [StructLayout(LayoutKind.Sequential)]
    struct SID_AND_ATTRIBUTES { public IntPtr Sid; public uint Attributes; }

    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool ConvertStringSidToSidW(string value, out IntPtr sid);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr memory);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateRestrictedToken(IntPtr token, uint flags, uint disableCount, IntPtr disable,
        uint deleteCount, IntPtr delete, uint restrictCount, SID_AND_ATTRIBUTES[] restrict, out IntPtr restricted);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessAsUserW(IntPtr token, string app, StringBuilder command, IntPtr processAttributes,
        IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string directory,
        ref STARTUPINFO startup, out PROCESS_INFORMATION info);

    const uint TOKEN_ASSIGN_PRIMARY = 0x0001, TOKEN_DUPLICATE = 0x0002, TOKEN_QUERY = 0x0008;
    const uint DISABLE_MAX_PRIVILEGE = 0x1;
    const uint CREATE_NO_WINDOW = 0x08000000;

    public static string Run(string[] restrictingSids, string command, string directory, out int exitCode) {
        exitCode = -1;
        IntPtr token, restricted;
        if (!OpenProcessToken(GetCurrentProcess(), TOKEN_DUPLICATE | TOKEN_ASSIGN_PRIMARY | TOKEN_QUERY, out token))
            return "ERR OpenProcessToken " + Marshal.GetLastWin32Error();
        SID_AND_ATTRIBUTES[] restrict = new SID_AND_ATTRIBUTES[restrictingSids.Length];
        IntPtr[] allocated = new IntPtr[restrictingSids.Length];
        for (int i = 0; i < restrictingSids.Length; i++) {
            IntPtr sid;
            if (!ConvertStringSidToSidW(restrictingSids[i], out sid))
                return "ERR ConvertStringSidToSidW " + restrictingSids[i] + " " + Marshal.GetLastWin32Error();
            allocated[i] = sid;
            restrict[i] = new SID_AND_ATTRIBUTES { Sid = sid, Attributes = 0 };
        }
        var made = CreateRestrictedToken(token, DISABLE_MAX_PRIVILEGE, 0, IntPtr.Zero, 0, IntPtr.Zero,
            (uint)restrictingSids.Length, restrictingSids.Length == 0 ? null : restrict, out restricted);
        CloseHandle(token);
        foreach (var sid in allocated) LocalFree(sid);
        if (!made) return "ERR CreateRestrictedToken " + Marshal.GetLastWin32Error();

        var startup = new STARTUPINFO();
        startup.cb = (uint)Marshal.SizeOf(typeof(STARTUPINFO));
        PROCESS_INFORMATION info;
        var line = new StringBuilder(command);
        var ok = CreateProcessAsUserW(restricted, null, line, IntPtr.Zero, IntPtr.Zero, false, CREATE_NO_WINDOW,
            IntPtr.Zero, directory, ref startup, out info);
        CloseHandle(restricted);
        if (!ok) return "ERR CreateProcessAsUserW " + Marshal.GetLastWin32Error();
        WaitForSingleObject(info.hProcess, 30000);
        uint code;
        GetExitCodeProcess(info.hProcess, out code);
        exitCode = (int)code;
        CloseHandle(info.hProcess);
        CloseHandle(info.hThread);
        return "OK";
    }
}
"@

Add-Type -TypeDefinition $source -Language CSharp

try {
  New-Item -ItemType Directory -Path $workspace, $protected -Force | Out-Null
  Set-Content -Path (Join-Path $protected "secret.txt") -Value "PROTECTED_MARKER" -NoNewline
  & icacls.exe $workspace /grant "*S-1-5-32-545:(OI)(CI)M" /T /Q | Out-Null

  $variants = @(
    @{ name = "privileges-only"; sids = @() },
    @{ name = "users"; sids = @("S-1-5-32-545") },
    @{ name = "users+everyone"; sids = @("S-1-5-32-545", "S-1-1-0") },
    @{ name = "users+everyone+authenticated"; sids = @("S-1-5-32-545", "S-1-1-0", "S-1-11-0") }
  )

  foreach ($variant in $variants) {
    $marker = Join-Path $workspace ($variant.name + ".txt")
    $batch = Join-Path $workspace ($variant.name + ".cmd")
    @(
      "@echo off",
      "echo ran> `"$marker`"",
      "type `"$protected\secret.txt`" > `"$workspace\$($variant.name)-read.txt`" 2>&1",
      "exit /b 0"
    ) | Set-Content -Path $batch -Encoding ASCII
    $exit = -1
    $result = [VariantLauncher]::Run([string[]]$variant.sids, "cmd.exe /c `"$batch`"", $workspace, [ref]$exit)
    $read = Join-Path $workspace ($variant.name + "-read.txt")
    $readValue = if (Test-Path $read) { (Get-Content $read -Raw).Trim() } else { "<absent>" }
    Write-Output ("variant." + $variant.name + "=" + $result + " exit=" + $exit + " ran=" + (Test-Path $marker) + " read=" + $readValue)
  }
}
finally {
  if (Test-Path $root) { & icacls.exe $root /remove "*S-1-5-32-545" /T /Q 2>$null | Out-Null; Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
