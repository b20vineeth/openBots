# Reports which Windows isolation APIs a standard user account can actually use.
# It creates no real sandbox: it records API results and the exact error codes, so a
# claim about confinement can cite this output instead of an assumption.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-sandbox-probe.ps1

$ErrorActionPreference = "Stop"
$source = @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class SandboxProbe {
    [StructLayout(LayoutKind.Sequential)]
    public struct STARTUPINFO {
        public uint cb; public IntPtr lpReserved; public IntPtr lpDesktop; public IntPtr lpTitle;
        public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public ushort wShowWindow, cbReserved2; public IntPtr lpReserved2;
        public IntPtr hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PROCESS_INFORMATION {
        public IntPtr hProcess; public IntPtr hThread; public uint dwProcessId; public uint dwThreadId;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public int bInheritHandle; }

    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll", SetLastError = true)] public static extern bool CloseHandle(IntPtr handle);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateRestrictedToken(IntPtr token, uint flags, uint disableCount, IntPtr disable,
        uint deleteCount, IntPtr delete, uint restrictCount, IntPtr restrict, out IntPtr restricted);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessAsUserW(IntPtr token, string app, StringBuilder command, IntPtr processAttributes,
        IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string directory,
        ref STARTUPINFO startup, out PROCESS_INFORMATION info);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessWithTokenW(IntPtr token, uint logonFlags, string app, StringBuilder command,
        uint flags, IntPtr environment, string directory, ref STARTUPINFO startup, out PROCESS_INFORMATION info);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessW(string app, StringBuilder command, IntPtr processAttributes,
        IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string directory,
        ref STARTUPINFO startup, out PROCESS_INFORMATION info);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
    [DllImport("advapi32.dll", SetLastError = true)]
    static extern bool GetTokenInformation(IntPtr token, int infoClass, out uint value, uint length, out uint needed);

    const uint TOKEN_ASSIGN_PRIMARY = 0x0001, TOKEN_DUPLICATE = 0x0002, TOKEN_QUERY = 0x0008;
    const uint DISABLE_MAX_PRIVILEGE = 0x1;
    const uint CREATE_NO_WINDOW = 0x08000000;
    const int TokenIntegrityLevel = 25;

    public static string RestrictedToken() {
        IntPtr token, restricted;
        if (!OpenProcessToken(GetCurrentProcess(), TOKEN_DUPLICATE | TOKEN_ASSIGN_PRIMARY | TOKEN_QUERY, out token))
            return "ERR OpenProcessToken " + Marshal.GetLastWin32Error();
        if (!CreateRestrictedToken(token, DISABLE_MAX_PRIVILEGE, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, out restricted))
            return "ERR CreateRestrictedToken " + Marshal.GetLastWin32Error();
        CloseHandle(token);
        CloseHandle(restricted);
        return "OK";
    }

    static STARTUPINFO Startup() {
        var startup = new STARTUPINFO();
        startup.cb = (uint)Marshal.SizeOf(typeof(STARTUPINFO));
        return startup;
    }

    static IntPtr RestrictedHandle() {
        IntPtr token, restricted;
        OpenProcessToken(GetCurrentProcess(), TOKEN_DUPLICATE | TOKEN_ASSIGN_PRIMARY | TOKEN_QUERY, out token);
        CreateRestrictedToken(token, DISABLE_MAX_PRIVILEGE, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, out restricted);
        CloseHandle(token);
        return restricted;
    }

    public static string AsUser() {
        var startup = Startup();
        PROCESS_INFORMATION info;
        var command = new StringBuilder("cmd.exe /c exit 0");
        var ok = CreateProcessAsUserW(RestrictedHandle(), null, command, IntPtr.Zero, IntPtr.Zero, false,
            CREATE_NO_WINDOW, IntPtr.Zero, Environment.CurrentDirectory, ref startup, out info);
        if (!ok) return "ERR CreateProcessAsUserW " + Marshal.GetLastWin32Error();
        CloseHandle(info.hProcess); CloseHandle(info.hThread);
        return "OK";
    }

    public static string WithToken() {
        var startup = Startup();
        PROCESS_INFORMATION info;
        var command = new StringBuilder("cmd.exe /c exit 0");
        var ok = CreateProcessWithTokenW(RestrictedHandle(), 0, null, command, CREATE_NO_WINDOW, IntPtr.Zero,
            Environment.CurrentDirectory, ref startup, out info);
        if (!ok) return "ERR CreateProcessWithTokenW " + Marshal.GetLastWin32Error();
        CloseHandle(info.hProcess); CloseHandle(info.hThread);
        return "OK";
    }

    public static string JobObject() {
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) return "ERR CreateJobObject " + Marshal.GetLastWin32Error();
        // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE with no other limits: lifecycle only.
        IntPtr info = Marshal.AllocHGlobal(144);
        try {
            for (int i = 0; i < 144; i++) Marshal.WriteByte(info, i, 0);
            Marshal.WriteInt64(info, 16, 0x2000);
            if (!SetInformationJobObject(job, 9, info, 144)) return "ERR SetInformationJobObject " + Marshal.GetLastWin32Error();
        } finally { Marshal.FreeHGlobal(info); }
        var startup = Startup();
        PROCESS_INFORMATION child;
        var command = new StringBuilder("cmd.exe /c exit 0");
        if (!CreateProcessW(null, command, IntPtr.Zero, IntPtr.Zero, false, CREATE_NO_WINDOW, IntPtr.Zero,
            Environment.CurrentDirectory, ref startup, out child))
            return "ERR CreateProcessW " + Marshal.GetLastWin32Error();
        try {
            if (!AssignProcessToJobObject(job, child.hProcess))
                return "ERR AssignProcessToJobObject " + Marshal.GetLastWin32Error();
            return "OK";
        } finally { CloseHandle(child.hProcess); CloseHandle(child.hThread); CloseHandle(job); }
    }

    public static string Integrity() {
        IntPtr token;
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, out token);
        uint level, needed;
        try {
            if (!GetTokenInformation(token, TokenIntegrityLevel, out level, 4, out needed))
                return "ERR GetTokenInformation " + Marshal.GetLastWin32Error();
            return level.ToString();
        } finally { CloseHandle(token); }
    }
}
"@

Add-Type -TypeDefinition $source -Language CSharp

Write-Output ("user=" + [System.Security.Principal.WindowsIdentity]::GetCurrent().Name)
Write-Output ("elevated=" + (New-Object System.Security.Principal.WindowsPrincipal([System.Security.Principal.WindowsIdentity]::GetCurrent())).IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator))
$privileges = & whoami /priv 2>$null
foreach ($name in @("SeAssignPrimaryTokenPrivilege", "SeImpersonatePrivilege", "SeTcbPrivilege", "SeIncreaseQuotaPrivilege")) {
  $state = if ($privileges -match ($name + "\s+(\S+)")) { $Matches[1] } else { "absent" }
  Write-Output ("privilege." + $name + "=" + $state)
}
Write-Output ("api.CreateRestrictedToken=" + [SandboxProbe]::RestrictedToken())
Write-Output ("api.CreateProcessAsUserW=" + [SandboxProbe]::AsUser())
Write-Output ("api.CreateProcessWithTokenW=" + [SandboxProbe]::WithToken())
Write-Output ("api.JobObjectAssign=" + [SandboxProbe]::JobObject())
Write-Output ("token.integrityLevel=" + [SandboxProbe]::Integrity())
