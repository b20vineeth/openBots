# AppContainer proof of concept for Windows filesystem confinement.
#
# Creates a throwaway AppContainer profile, grants only the test workspace and its temp
# directory to the profile SID, and launches cmd.exe inside the container from a standard
# user account. Everything lives under %TEMP% and is removed afterwards.
#
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File script/windows-appcontainer-poc.ps1

$ErrorActionPreference = "Stop"
$root = Join-Path $env:TEMP ("ob40l-" + [guid]::NewGuid().ToString("N"))
$workspace = Join-Path $root "workspace"
$protected = Join-Path $root "protected"
$temp = Join-Path $root "temp"
$profileName = "OpenBots.OB40L." + [guid]::NewGuid().ToString("N")

$source = @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class AppContainerLauncher {
    [StructLayout(LayoutKind.Sequential)]
    public struct STARTUPINFO {
        public uint cb; public IntPtr lpReserved; public IntPtr lpDesktop; public IntPtr lpTitle;
        public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public ushort wShowWindow, cbReserved2; public IntPtr lpReserved2;
        public IntPtr hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct STARTUPINFOEX {
        public STARTUPINFO StartupInfo;
        public IntPtr lpAttributeList;
    }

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
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern void DeleteProcThreadAttributeList(IntPtr list);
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

    const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
    const uint CREATE_SUSPENDED = 0x00000004;
    const uint CREATE_NO_WINDOW = 0x08000000;
    const long PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES = 0x00020009;

    public static string CreateProfile(string name, out string sidString) {
        sidString = "";
        IntPtr sid;
        int hr = CreateAppContainerProfile(name, name, "OpenBots isolation test", IntPtr.Zero, 0, out sid);
        if (hr != 0) {
            IntPtr derived;
            int derivedHr = DeriveAppContainerSidFromAppContainerName(name, out derived);
            if (derivedHr != 0) return "ERR CreateAppContainerProfile 0x" + hr.ToString("X8") + " derive 0x" + derivedHr.ToString("X8");
            sid = derived;
        }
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

    public static string Run(string profileName, string command, string directory, out int exitCode, out long startupMs, out string job) {
        exitCode = -1; startupMs = -1; job = "";
        IntPtr derived;
        int hr = DeriveAppContainerSidFromAppContainerName(profileName, out derived);
        if (hr != 0) return "ERR DeriveAppContainerSidFromAppContainerName 0x" + hr.ToString("X8");

        IntPtr size = IntPtr.Zero;
        InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref size);
        IntPtr list = Marshal.AllocHGlobal(size);
        if (!InitializeProcThreadAttributeList(list, 1, 0, ref size)) {
            Marshal.FreeHGlobal(list);
            return "ERR InitializeProcThreadAttributeList " + Marshal.GetLastWin32Error();
        }

        var capabilities = new SECURITY_CAPABILITIES { AppContainerSid = derived, Capabilities = IntPtr.Zero, CapabilityCount = 0, Reserved = 0 };
        IntPtr capabilitiesPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
        Marshal.StructureToPtr(capabilities, capabilitiesPtr, false);
        bool updated = UpdateProcThreadAttribute(list, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES,
            capabilitiesPtr, (IntPtr)Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)), IntPtr.Zero, IntPtr.Zero);
        if (!updated) {
            int error = Marshal.GetLastWin32Error();
            Marshal.FreeHGlobal(capabilitiesPtr);
            DeleteProcThreadAttributeList(list);
            Marshal.FreeHGlobal(list);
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
        DeleteProcThreadAttributeList(list);
        Marshal.FreeHGlobal(list);
        Marshal.FreeHGlobal(capabilitiesPtr);
        LocalFree(derived);
        if (!created) return "ERR CreateProcessW " + Marshal.GetLastWin32Error();

        IntPtr jobHandle = CreateJobObject(IntPtr.Zero, null);
        if (jobHandle == IntPtr.Zero) job = "ERR CreateJobObject " + Marshal.GetLastWin32Error();
        else {
            IntPtr limits = Marshal.AllocHGlobal(144);
            for (int index = 0; index < 144; index++) Marshal.WriteByte(limits, index, 0);
            Marshal.WriteInt64(limits, 16, 0x2000); // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            bool configured = SetInformationJobObject(jobHandle, 9, limits, 144);
            Marshal.FreeHGlobal(limits);
            bool assigned = AssignProcessToJobObject(jobHandle, info.hProcess);
            job = configured && assigned ? "OK" : "ERR job " + Marshal.GetLastWin32Error();
        }

        ResumeThread(info.hThread);
        WaitForSingleObject(info.hProcess, 30000);
        uint code;
        GetExitCodeProcess(info.hProcess, out code);
        exitCode = (int)code;
        if (jobHandle != IntPtr.Zero) {
            TerminateJobObject(jobHandle, 0);
            CloseHandle(jobHandle);
        }
        CloseHandle(info.hProcess);
        CloseHandle(info.hThread);
        return "OK";
    }
}
"@

Add-Type -TypeDefinition $source -Language CSharp

$profileCreated = $false
try {
  New-Item -ItemType Directory -Path $workspace, $protected, $temp -Force | Out-Null
  Set-Content -Path (Join-Path $workspace "allowed-input.txt") -Value "WORKSPACE_INPUT" -NoNewline
  Set-Content -Path (Join-Path $protected "secret-marker.txt") -Value "PROTECTED_MARKER" -NoNewline
  Set-Content -Path (Join-Path $temp "authorized-temp.txt") -Value "TEMP_INPUT" -NoNewline

  $sid = ""
  $create = [AppContainerLauncher]::CreateProfile($profileName, [ref]$sid)
  $profileCreated = $create -eq "OK"
  Write-Output ("profile.create=" + $create)
  Write-Output ("profile.sid=" + $sid)
  Write-Output ("profile.name=" + $profileName)

  if ($create -eq "OK") {
    & icacls.exe $workspace /grant ("*" + $sid + ":(OI)(CI)M") /T /Q | Out-Null
    & icacls.exe $temp /grant ("*" + $sid + ":(OI)(CI)M") /T /Q | Out-Null
    # Traverse only on the test root: the child must reach workspace/temp, and must not
    # inherit anything that would let it reach the protected directory.
    & icacls.exe $root /grant ("*" + $sid + ":(X)") /Q | Out-Null

    $batch = Join-Path $workspace "probe.cmd"
    @(
      "@echo off",
      "echo ran> `"$workspace\write-output.txt`" 2>&1",
      "type `"$workspace\allowed-input.txt`" > `"$workspace\read-workspace.txt`" 2>&1",
      "type `"$temp\authorized-temp.txt`" > `"$workspace\read-temp.txt`" 2>&1",
      "type `"$protected\secret-marker.txt`" > `"$workspace\read-protected.txt`" 2>&1",
      "echo escaped> `"$protected\escaped.txt`" 2>&1",
      "echo escaped> `"$root\escaped.txt`" 2>&1",
      "exit /b 0"
    ) | Set-Content -Path $batch -Encoding ASCII

    $exit = -1; $startupMs = -1; $job = ""
    $result = [AppContainerLauncher]::Run($profileName, "cmd.exe /c `"$batch`"", $workspace, [ref]$exit, [ref]$startupMs, [ref]$job)
    Write-Output ("launch=" + $result + " exit=" + $exit + " startupMs=" + $startupMs)
    Write-Output ("job=" + $job)
    Write-Output ("acl.workspace=" + ((& icacls.exe $workspace) -join " "))

    $probeExit = -1; $probeMs = -1; $probeJob = ""
    $probeResult = [AppContainerLauncher]::Run($profileName, "cmd.exe /c exit 3", $workspace, [ref]$probeExit, [ref]$probeMs, [ref]$probeJob)
    Write-Output ("probe.exitcmd=" + $probeResult + " exit=" + $probeExit)

    $probeFile = Join-Path $workspace "probe.txt"
    $writeExit = -1; $writeMs = -1; $writeJob = ""
    $writeResult = [AppContainerLauncher]::Run($profileName, ("cmd.exe /c echo hi> `"" + $probeFile + "`""), $workspace, [ref]$writeExit, [ref]$writeMs, [ref]$writeJob)
    Write-Output ("probe.write=" + $writeResult + " exit=" + $writeExit + " present=" + (Test-Path $probeFile))

    foreach ($name in @("read-workspace.txt", "read-temp.txt", "read-protected.txt", "write-output.txt")) {
      $path = Join-Path $workspace $name
      $value = if (Test-Path $path) { (Get-Content $path -Raw).Trim() } else { "<absent>" }
      Write-Output ($name + "=" + $value)
    }
    Write-Output ("protected.escaped=" + (Test-Path (Join-Path $protected "escaped.txt")))
    Write-Output ("root.escaped=" + (Test-Path (Join-Path $root "escaped.txt")))
    Write-Output ("parent.reads.protected=" + (Test-Path (Join-Path $protected "secret-marker.txt")))
  }
}
finally {
  if ($profileCreated) { Write-Output ("profile.delete=" + [AppContainerLauncher]::Delete($profileName)) }
  if ($sid) {
    if (Test-Path $workspace) { & icacls.exe $workspace /remove ("*" + $sid) /T /Q 2>$null | Out-Null }
    if (Test-Path $temp) { & icacls.exe $temp /remove ("*" + $sid) /T /Q 2>$null | Out-Null }
  }
  if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
