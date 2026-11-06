# Proof of concept: standard-user restricted-token launcher with real filesystem denial.
#
# Mechanism: CreateRestrictedToken on the caller's own token (allowed without
# SeAssignPrimaryTokenPrivilege when the token is a restricted copy of the caller's),
# with a restricting SID that no private directory grants. The child is therefore
# denied everything not granted to that SID, and the workspace is granted to it with
# icacls. This is a throwaway test directory, never a real user directory.
#
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-sandbox-launcher-poc.ps1

$ErrorActionPreference = "Stop"
$root = Join-Path $env:TEMP ("ob40k-" + [guid]::NewGuid().ToString("N"))
$workspace = Join-Path $root "workspace"
$protected = Join-Path $root "protected"
$outsideWorkspace = Join-Path $root "other-project"

$source = @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class RestrictedLauncher {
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
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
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

    public static string Run(string restrictingSid, string command, string directory, out int exitCode) {
        exitCode = -1;
        IntPtr sid;
        if (!ConvertStringSidToSidW(restrictingSid, out sid))
            return "ERR ConvertStringSidToSidW " + Marshal.GetLastWin32Error();
        IntPtr token, restricted;
        if (!OpenProcessToken(GetCurrentProcess(), TOKEN_DUPLICATE | TOKEN_ASSIGN_PRIMARY | TOKEN_QUERY, out token))
            return "ERR OpenProcessToken " + Marshal.GetLastWin32Error();
        var restrict = new SID_AND_ATTRIBUTES[] { new SID_AND_ATTRIBUTES { Sid = sid, Attributes = 0 } };
        var made = CreateRestrictedToken(token, DISABLE_MAX_PRIVILEGE, 0, IntPtr.Zero, 0, IntPtr.Zero, 1, restrict, out restricted);
        CloseHandle(token);
        LocalFree(sid);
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
  New-Item -ItemType Directory -Path $workspace, $protected, $outsideWorkspace -Force | Out-Null
  Set-Content -Path (Join-Path $protected "secret.txt") -Value "PROTECTED_MARKER" -NoNewline
  Set-Content -Path (Join-Path $outsideWorkspace "other-project.txt") -Value "OTHER_PROJECT_MARKER" -NoNewline

  # The workspace (a throwaway temp directory) is granted to the restricting SID.
  & icacls.exe $workspace /grant "*S-1-5-32-545:(OI)(CI)M" /T /Q | Out-Null

  $batch = Join-Path $workspace "probe.cmd"
  @(
    "@echo off",
    "type `"$protected\secret.txt`" > `"$workspace\read-protected.txt`" 2>&1",
    "type `"$outsideWorkspace\other-project.txt`" > `"$workspace\read-other.txt`" 2>&1",
    "echo allowed> `"$workspace\write-workspace.txt`" 2>&1",
    "echo escaped> `"$protected\escaped.txt`" 2>&1",
    "echo escaped> `"$outsideWorkspace\escaped.txt`" 2>&1",
    "exit /b 0"
  ) | Set-Content -Path $batch -Encoding ASCII

  $exit = -1
  $result = [RestrictedLauncher]::Run("S-1-5-32-545", "cmd.exe /c `"$batch`"", $workspace, [ref]$exit)

  Write-Output ("launcher=" + $result)
  Write-Output ("child.exit=" + $exit)
  foreach ($file in @("read-protected.txt", "read-other.txt", "write-workspace.txt")) {
    $path = Join-Path $workspace $file
    $exists = Test-Path $path
    $content = if ($exists) { (Get-Content $path -Raw).Trim() } else { "<absent>" }
    Write-Output ($file + "=" + $(if ($exists) { "present:" + $content } else { "absent" }))
  }
  Write-Output ("protected.escaped=" + (Test-Path (Join-Path $protected "escaped.txt")))
  Write-Output ("other-project.escaped=" + (Test-Path (Join-Path $outsideWorkspace "escaped.txt")))
  Write-Output ("outside.readable.by.parent=" + (Test-Path (Join-Path $protected "secret.txt")))
}
finally {
  if (Test-Path $root) { & icacls.exe $root /remove "*S-1-5-32-545" /T /Q 2>$null | Out-Null; Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
