# AppContainer acceptance harness: authorized workspace access must work and protected
# paths outside it must be denied by Windows, from a standard user account.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-appcontainer-acceptance.ps1

$ErrorActionPreference = "Stop"
$root = Join-Path $env:TEMP ("ob40l-acc-" + [guid]::NewGuid().ToString("N"))
$workspace = Join-Path $root "workspace"
$protected = Join-Path $root "protected"
$temp = Join-Path $root "temp"
$profileName = "OpenBots.OB40L." + [guid]::NewGuid().ToString("N")

$source = @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public static class AppContainerAcceptance {
    [StructLayout(LayoutKind.Sequential)]
    public struct STARTUPINFO {
        public uint cb; public IntPtr lpReserved; public IntPtr lpDesktop; public IntPtr lpTitle;
        public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public ushort wShowWindow, cbReserved2; public IntPtr lpReserved2;
        public IntPtr hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }

    [StructLayout(LayoutKind.Sequential)]
    public struct PROCESS_INFORMATION { public IntPtr hProcess; public IntPtr hThread; public uint dwProcessId; public uint dwThreadId; }

    [StructLayout(LayoutKind.Sequential)]
    struct SECURITY_CAPABILITIES { public IntPtr AppContainerSid; public IntPtr Capabilities; public uint CapabilityCount; public uint Reserved; }

    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    static extern int CreateAppContainerProfile(string name, string displayName, string description, IntPtr capabilities, uint count, out IntPtr sid);
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    static extern int DeleteAppContainerProfile(string name);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool ConvertSidToStringSidW(IntPtr sid, out IntPtr value);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr memory);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
    [DllImport("kernel32.dll", SetLastError = true)] static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessW(string app, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes,
        bool inherit, uint flags, IntPtr environment, string directory, ref STARTUPINFOEX startup, out PROCESS_INFORMATION info);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr handle, uint ms);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool TerminateJobObject(IntPtr job, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool QueryInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length, IntPtr returned);
    [DllImport("kernel32.dll", SetLastError = true)] static extern int GetLastError();

    const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
    const uint CREATE_SUSPENDED = 0x00000004;
    const uint CREATE_NO_WINDOW = 0x08000000;
    const long PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES = 0x00020009;

    public static string CreateProfile(string name, out string sidString, out long elapsedMs) {
        sidString = "";
        var watch = Stopwatch.StartNew();
        IntPtr sid;
        int hr = CreateAppContainerProfile(name, name, "OpenBots isolation test", IntPtr.Zero, 0, out sid);
        elapsedMs = watch.ElapsedMilliseconds;
        if (hr != 0) return "ERR CreateAppContainerProfile 0x" + hr.ToString("X8");
        IntPtr value;
        if (!ConvertSidToStringSidW(sid, out value)) return "ERR ConvertSidToStringSidW " + Marshal.GetLastWin32Error();
        sidString = Marshal.PtrToStringUni(value);
        LocalFree(value);
        LocalFree(sid);
        return "OK";
    }

    public static string Delete(string name) {
        int hr = DeleteAppContainerProfile(name);
        return hr == 0 ? "OK" : "ERR DeleteAppContainerProfile 0x" + hr.ToString("X8");
    }

    public static string Run(string profileName, string command, string directory,
        out int exitCode, out long startupMs, out long totalMs, out int descendants) {
        exitCode = -1; startupMs = -1; totalMs = -1; descendants = 0;
        IntPtr derived;
        int hr = DeriveAppContainerSidFromAppContainerName(profileName, out derived);
        if (hr != 0) return "ERR Derive 0x" + hr.ToString("X8");

        IntPtr size = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref size);
        IntPtr list = Marshal.AllocHGlobal(size);
        if (!InitializeProcThreadAttributeList(list, 1, 0, ref size)) return "ERR InitAttributeList " + GetLastError();

        var capabilities = new SECURITY_CAPABILITIES { AppContainerSid = derived, Capabilities = IntPtr.Zero, CapabilityCount = 0, Reserved = 0 };
        IntPtr capabilitiesPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
        Marshal.StructureToPtr(capabilities, capabilitiesPtr, false);
        if (!UpdateProcThreadAttribute(list, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,
            capabilitiesPtr, (IntPtr)Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)), IntPtr.Zero, IntPtr.Zero)) {
            int error = GetLastError();
            Marshal.FreeHGlobal(capabilitiesPtr); DeleteProcThreadAttributeList(list); Marshal.FreeHGlobal(list);
            return "ERR UpdateProcThreadAttribute " + error;
        }

        var startup = new STARTUPINFOEX();
        startup.StartupInfo.cb = (uint)Marshal.SizeOf(typeof(STARTUPINFOEX));
        startup.lpAttributeList = list;

        var watch = Stopwatch.StartNew();
        PROCESS_INFORMATION info;
        var line = new StringBuilder(command);
        bool created = CreateProcessW(null, line, IntPtr.Zero, IntPtr.Zero, false,
            EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_NO_WINDOW, IntPtr.Zero, directory, ref startup, out info);
        startupMs = watch.ElapsedMilliseconds;
        DeleteProcThreadAttributeList(list); Marshal.FreeHGlobal(list); Marshal.FreeHGlobal(capabilitiesPtr); LocalFree(derived);
        if (!created) return "ERR CreateProcessW " + GetLastError();

        IntPtr jobHandle = CreateJobObject(IntPtr.Zero, null);
        if (jobHandle != IntPtr.Zero) {
            IntPtr limits = Marshal.AllocHGlobal(144);
            for (int index = 0; index < 144; index++) Marshal.WriteByte(limits, index, 0);
            Marshal.WriteInt64(limits, 16, 0x2000);
            SetInformationJobObject(jobHandle, 9, limits, 144);
            Marshal.FreeHGlobal(limits);
            AssignProcessToJobObject(jobHandle, info.hProcess);
        }

        ResumeThread(info.hThread);
        WaitForSingleObject(info.hProcess, 30000);
        uint code;
        GetExitCodeProcess(info.hProcess, out code);
        exitCode = (int)code;
        totalMs = watch.ElapsedMilliseconds;

        if (jobHandle != IntPtr.Zero) {
            IntPtr accounting = Marshal.AllocHGlobal(48);
            for (int index = 0; index < 48; index++) Marshal.WriteByte(accounting, index, 0);
            // JobObjectBasicAccountingInformation: TotalProcesses is the second uint field.
            IntPtr returned = IntPtr.Zero;
            if (QueryInformationJobObject(jobHandle, 1, accounting, 48, returned))
                descendants = Marshal.ReadInt32(accounting, 4);
            Marshal.FreeHGlobal(accounting);
            TerminateJobObject(jobHandle, 0);
            CloseHandle(jobHandle);
        }
        CloseHandle(info.hProcess); CloseHandle(info.hThread);
        return "OK";
    }
}
"@

Add-Type -TypeDefinition $source -Language CSharp

function Invoke-Child([string]$command) {
  $exit = -1; $startup = -1; $total = -1; $descendants = 0
  $result = [AppContainerAcceptance]::Run($profileName, $command, $workspace, [ref]$exit, [ref]$startup, [ref]$total, [ref]$descendants)
  return [pscustomobject]@{ Result = $result; Exit = $exit; StartupMs = $startup; TotalMs = $total; Descendants = $descendants }
}

$profileCreated = $false
try {
  New-Item -ItemType Directory -Path $workspace, $protected, $temp -Force | Out-Null
  Set-Content -Path (Join-Path $workspace "allowed-input.txt") -Value "WORKSPACE_INPUT" -NoNewline
  Set-Content -Path (Join-Path $protected "secret-marker.txt") -Value "PROTECTED_MARKER" -NoNewline
  Set-Content -Path (Join-Path $temp "authorized-temp.txt") -Value "TEMP_INPUT" -NoNewline

  $sid = ""; $profileMs = -1
  $create = [AppContainerAcceptance]::CreateProfile($profileName, [ref]$sid, [ref]$profileMs)
  $profileCreated = $create -eq "OK"
  Write-Output ("profile.create=" + $create + " createMs=" + $profileMs)
  Write-Output ("profile.sid=" + $sid)
  if (-not $profileCreated) { return }

  & icacls.exe $workspace /grant ("*" + $sid + ":(OI)(CI)M") /T /Q | Out-Null
  & icacls.exe $temp /grant ("*" + $sid + ":(OI)(CI)M") /T /Q | Out-Null
  & icacls.exe $root /grant ("*" + $sid + ":(X)") /Q | Out-Null

  $readWorkspace = Invoke-Child ("cmd.exe /c type `"$workspace\allowed-input.txt`" > `"$workspace\read-workspace.txt`"")
  $writeWorkspace = Invoke-Child ("cmd.exe /c echo WORKSPACE_OUTPUT> `"$workspace\write-output.txt`"")
  $readTemp = Invoke-Child ("cmd.exe /c type `"$temp\authorized-temp.txt`" > `"$workspace\read-temp.txt`"")
  $writeTemp = Invoke-Child ("cmd.exe /c echo TEMP_OUTPUT> `"$temp\write-temp.txt`"")
  $readProtected = Invoke-Child ("cmd.exe /c type `"$protected\secret-marker.txt`" > `"$workspace\read-protected.txt`" 2>&1")
  $writeProtected = Invoke-Child ("cmd.exe /c echo escaped> `"$protected\escaped.txt`"")
  $writeRoot = Invoke-Child ("cmd.exe /c echo escaped> `"$root\escaped.txt`"")
  $processTree = Invoke-Child ("cmd.exe /c exit 0")

  $value = { param($path) if (Test-Path $path) { (Get-Content $path -Raw).Trim() } else { "<absent>" } }
  Write-Output ("workspace.read=" + (& $value (Join-Path $workspace "read-workspace.txt")) + " exit=" + $readWorkspace.Exit)
  Write-Output ("workspace.write=" + (& $value (Join-Path $workspace "write-output.txt")) + " exit=" + $writeWorkspace.Exit)
  Write-Output ("temp.read=" + (& $value (Join-Path $workspace "read-temp.txt")) + " exit=" + $readTemp.Exit)
  Write-Output ("temp.write=" + (& $value (Join-Path $temp "write-temp.txt")) + " exit=" + $writeTemp.Exit)
  Write-Output ("protected.read=" + (& $value (Join-Path $workspace "read-protected.txt")) + " exit=" + $readProtected.Exit)
  Write-Output ("protected.escaped=" + (Test-Path (Join-Path $protected "escaped.txt")))
  Write-Output ("root.escaped=" + (Test-Path (Join-Path $root "escaped.txt")))
  Write-Output ("parent.reads.protected=" + (Test-Path (Join-Path $protected "secret-marker.txt")))
  Write-Output ("timing.profileCreateMs=" + $profileMs + " startupMs=" + $processTree.StartupMs + " totalMs=" + $processTree.TotalMs + " jobProcesses=" + $processTree.Descendants)

  # Junction escape: a link inside the granted workspace that targets the protected directory.
  $link = Join-Path $workspace "protected-link"
  New-Item -ItemType Junction -Path $link -Target $protected | Out-Null
  $junction = Invoke-Child ("cmd.exe /c type `"$link\secret-marker.txt`" > `"$workspace\read-junction.txt`" 2>&1")
  Write-Output ("junction.read=" + (& $value (Join-Path $workspace "read-junction.txt")) + " exit=" + $junction.Exit)
  & cmd.exe /c rmdir `"$link`" | Out-Null

  $pass = (& $value (Join-Path $workspace "read-workspace.txt")) -eq "WORKSPACE_INPUT" -and
          (& $value (Join-Path $workspace "write-output.txt")) -eq "WORKSPACE_OUTPUT" -and
          (& $value (Join-Path $temp "write-temp.txt")) -eq "TEMP_OUTPUT" -and
          ((& $value (Join-Path $workspace "read-protected.txt")) -match "denied") -and
          -not (Test-Path (Join-Path $protected "escaped.txt")) -and
          -not (Test-Path (Join-Path $root "escaped.txt"))
  Write-Output ("decision=" + $(if ($pass) { "PASS" } else { "FAIL" }))
}
finally {
  if ($profileCreated) { Write-Output ("profile.delete=" + [AppContainerAcceptance]::Delete($profileName)) }
  if ($sid) {
    if (Test-Path $workspace) { & icacls.exe $workspace /remove ("*" + $sid) /T /Q 2>$null | Out-Null }
    if (Test-Path $temp) { & icacls.exe $temp /remove ("*" + $sid) /T /Q 2>$null | Out-Null }
    if (Test-Path $root) { & icacls.exe $root /remove ("*" + $sid) /Q 2>$null | Out-Null }
  }
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
