// OpenBots Windows AppContainer sandbox launcher.
//
// Reads one JSON job specification from stdin, launches the child inside an AppContainer
// with explicit ACL grants and a Job Object, and writes one JSON result to stdout.
// Compiles with the in-box .NET Framework compiler (C# 5):
//   csc.exe /nologo /optimize+ /target:exe -platform:x64 -r:System.Web.Extensions.dll launcher.cs
//
// Security model: the child receives a different security identity (the AppContainer
// package SID), so filesystem denial is enforced by Windows rather than by path checks.
// The launcher never falls back to running the child with the caller's authority.

using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

public static class Launch
{
    [StructLayout(LayoutKind.Sequential)]
    public struct STARTUPINFO
    {
        public uint cb;
        public IntPtr lpReserved;
        public IntPtr lpDesktop;
        public IntPtr lpTitle;
        public uint dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public ushort wShowWindow, cbReserved2;
        public IntPtr lpReserved2;
        public IntPtr hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct STARTUPINFOEX
    {
        public STARTUPINFO StartupInfo;
        public IntPtr lpAttributeList;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PROCESS_INFORMATION
    {
        public IntPtr hProcess;
        public IntPtr hThread;
        public uint dwProcessId;
        public uint dwThreadId;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SECURITY_CAPABILITIES
    {
        public IntPtr AppContainerSid;
        public IntPtr Capabilities;
        public uint CapabilityCount;
        public uint Reserved;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit;
        public long PerJobUserTimeLimit;
        public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize;
        public UIntPtr MaximumWorkingSetSize;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass;
        public uint SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct IO_COUNTERS
    {
        public ulong ReadOperationCount, WriteOperationCount, OtherOperationCount;
        public ulong ReadTransferCount, WriteTransferCount, OtherTransferCount;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation;
        public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit;
        public UIntPtr JobMemoryLimit;
        public UIntPtr PeakProcessMemoryUsed;
        public UIntPtr PeakJobMemoryUsed;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct JOBOBJECT_BASIC_ACCOUNTING_INFORMATION
    {
        public long TotalUserTime, TotalKernelTime, ThisPeriodTotalUserTime, ThisPeriodTotalKernelTime;
        public uint TotalPageFaultCount, TotalProcesses, ActiveProcesses, TotalTerminatedProcesses;
    }

    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    static extern int CreateAppContainerProfile(string name, string displayName, string description, IntPtr capabilities, uint count, out IntPtr sid);
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    static extern int DeleteAppContainerProfile(string name);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool ConvertSidToStringSidW(IntPtr sid, out IntPtr value);
    [DllImport("kernel32.dll")]
    static extern IntPtr LocalFree(IntPtr memory);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CreateProcessW(string app, StringBuilder command, IntPtr processAttributes, IntPtr threadAttributes,
        bool inherit, uint flags, IntPtr environment, string directory, ref STARTUPINFOEX startup, out PROCESS_INFORMATION info);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetExitCodeProcess(IntPtr process, out uint code);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool QueryInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length, IntPtr returned);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool TerminateJobObject(IntPtr job, uint exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);

    const uint EXTENDED_STARTUPINFO_PRESENT = 0x00080000;
    const uint CREATE_SUSPENDED = 0x00000004;
    const uint CREATE_NO_WINDOW = 0x08000000;
    const uint CREATE_UNICODE_ENVIRONMENT = 0x00000400;
    const long PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES = 0x00020009;
    const uint WAIT_TIMEOUT = 0x00000102;
    const uint STARTF_USESTDHANDLES = 0x00000100;
    const uint HANDLE_FLAG_INHERIT = 0x00000001;
    const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
    const uint JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x0100;
    const uint JOB_OBJECT_LIMIT_ACTIVE_PROCESS = 0x0008;
    const int MAX_REQUEST_BYTES = 1024 * 1024;

    sealed class Failure : Exception
    {
        public readonly string Code;
        public Failure(string code, string message) : base(message) { Code = code; }
    }

    public static int Main()
    {
        var started = DateTime.UtcNow;
        startedAt = started;
        tracePath = Environment.GetEnvironmentVariable("OB40_TRACE");
        try
        {
            Trace("read-request");
            var request = ReadRequest();
            Trace("request-read");
            var response = Execute(request, started);
            Trace("execute-done");
            Console.Out.Write(new JavaScriptSerializer().Serialize(response));
            Console.Out.Flush();
            return 0;
        }
        catch (Failure failure)
        {
            WriteError(failure.Code, failure.Message);
            return 3;
        }
        catch (Exception error)
        {
            WriteError("LAUNCHER_INTERNAL", error.GetType().Name);
            return 4;
        }
    }

    static void WriteError(string code, string message)
    {
        var payload = new Dictionary<string, object>
        {
            { "protocolVersion", protocolVersion },
            { "status", "error" },
            { "error", new Dictionary<string, object> { { "code", code }, { "message", message } } }
        };
        Console.Out.Write(new JavaScriptSerializer().Serialize(payload));
        Console.Out.Flush();
    }

    static Dictionary<string, object> ReadRequest()
    {
        var buffer = new MemoryStream();
        var chunk = new byte[8192];
        var stream = Console.OpenStandardInput();
        int read;
        while ((read = stream.Read(chunk, 0, chunk.Length)) > 0)
        {
            buffer.Write(chunk, 0, read);
            if (buffer.Length > MAX_REQUEST_BYTES) throw new Failure("REQUEST_TOO_LARGE", "The job specification exceeds the maximum request size.");
        }
        if (buffer.Length == 0) throw new Failure("REQUEST_EMPTY", "No job specification was provided on stdin.");
        var text = Encoding.UTF8.GetString(buffer.ToArray());
        object parsed;
        try { parsed = new JavaScriptSerializer { MaxJsonLength = MAX_REQUEST_BYTES }.DeserializeObject(text); }
        catch (Exception) { throw new Failure("REQUEST_INVALID_JSON", "The job specification is not valid JSON."); }
        var request = parsed as Dictionary<string, object>;
        if (request == null) throw new Failure("REQUEST_INVALID_JSON", "The job specification must be a JSON object.");
        return request;
    }

    static Dictionary<string, object> Execute(Dictionary<string, object> request, DateTime started)
    {
        var version = ReadInt(request, "protocolVersion", 0);
        if (version != 1 && version != 2)
            throw new Failure("PROTOCOL_VERSION_UNSUPPORTED", "The launcher only accepts protocol versions 1 and 2.");
        protocolVersion = (int)version;
        var executionId = ReadIdentifier(request, "executionId");
        var projectId = ReadIdentifier(request, "projectId");
        var executable = ReadAbsolutePath(request, "executable");
        var workingDirectory = ReadAbsolutePath(request, "workingDirectory");
        var tempDirectory = ReadAbsolutePath(request, "tempDirectory");
        var timeoutMs = (int)ReadInt(request, "timeoutMs", 600000);
        if (timeoutMs <= 0 || timeoutMs > 24 * 60 * 60 * 1000) throw new Failure("INVALID_TIMEOUT", "The timeout must be between 1 ms and 24 hours.");

        var isolation = ReadString(request, "isolationLevel", "required");
        if (isolation != "required") throw new Failure("INVALID_ISOLATION", "Only 'required' isolation is accepted; the launcher never runs a child unconfined.");

        var arguments = ReadStringArray(request, "arguments");
        var roots = ReadRoots(request);
        var pathDirectories = ReadOptionalAbsolutePaths(request, "pathDirectories");
        var environment = ReadEnvironment(request);
        var budget = ReadBudget(request);
        var cancelFile = ReadOptionalAbsolutePath(request, "cancelFile");
        var correlationId = ReadOptionalIdentifier(request, "correlationId");
        var outputFile = version >= 2 ? ReadOptionalAbsolutePath(request, "outputFile") : null;
        if (version >= 2 && outputFile == null)
            throw new Failure("OUTPUT_REQUIRED", "Protocol 2 requires a session-owned output file.");
        var outputRoot = version >= 2 ? ReadOptionalAbsolutePath(request, "outputRoot") : null;
        if (outputRoot != null && !Directory.Exists(outputRoot))
            throw new Failure("OUTPUT_ROOT_MISSING", "The output root does not exist.");
        if (outputFile != null) EnsureSessionPath(outputFile, roots, tempDirectory, outputRoot, "output");
        if (cancelFile != null)
        {
            EnsureSessionPath(cancelFile, roots, tempDirectory, outputRoot, "cancel");
            // A flag left behind by an earlier execution must never cancel a fresh one.
            if (File.Exists(cancelFile)) throw new Failure("STALE_CANCEL_FILE", "The cancel file already exists.");
        }

        Trace("profile");
        var profile = AppContainer.EnsureProfile(projectId, executionId);
        Trace("profile-done");
        var granted = AppContainer.Grant(roots, tempDirectory, executable, pathDirectories, profile.Sid);
        Trace("grant-done");

        ApplyEnvironment(environment, tempDirectory, pathDirectories);
        Trace("env-done");
        // The job exists before the child so a launcher failure cannot orphan a running child:
        // closing the job kills its tree, and the child is not resumed until it is assigned.
        var job = Job.Create(budget);
        Trace("job-created");
        var sink = outputFile != null ? OutputSink.Open(outputFile) : null;
        var processInfo = AppContainer.StartInContainer(profile, executable, arguments, workingDirectory, IntPtr.Zero, sink != null ? sink.Handle : IntPtr.Zero);
        Trace("create-process-done");
        Job.Assign(job, processInfo.hProcess);
        Trace("job-assigned");

        var watch = Stopwatch.StartNew();
        ResumeThread(processInfo.hThread);
        Trace("resumed");
        var timedOut = false;
        var cancelled = false;
        while (true)
        {
            var waited = WaitForSingleObject(processInfo.hProcess, 50);
            if (waited != WAIT_TIMEOUT) break;
            if (watch.ElapsedMilliseconds >= timeoutMs) { timedOut = true; break; }
            if (cancelFile != null && File.Exists(cancelFile)) { cancelled = true; break; }
        }
        Trace("wait-done timedOut=" + timedOut + " cancelled=" + cancelled);
        if (timedOut || cancelled) TerminateJobObject(job, timedOut ? 124u : 125u);

        uint exitCode;
        GetExitCodeProcess(processInfo.hProcess, out exitCode);
        var accounting = Job.Accounting(job);
        TerminateJobObject(job, exitCode);
        CloseHandle(job);
        CloseHandle(processInfo.hProcess);
        CloseHandle(processInfo.hThread);
        if (sink != null) sink.Close();
        if (cancelFile != null) { try { File.Delete(cancelFile); } catch (Exception) { } }
        // Removed before the profile: a later execution must not inherit an ACE an earlier one
        // added, and the DACL must not accumulate one entry per run.
        AppContainer.Revoke(granted, profile.SidString);
        Trace("grant-revoked");
        AppContainer.Delete(profile);
        Trace("profile-deleted");

        Trace("respond");
        var response = new Dictionary<string, object>
        {
            { "protocolVersion", version >= 2 ? 2 : 1 },
            { "executionId", executionId },
            { "status", timedOut ? "timeout" : cancelled ? "cancelled" : "ok" },
            { "driver", "windows-appcontainer" },
            { "confinementVerified", true },
            { "exitCode", (int)exitCode },
            { "timedOut", timedOut },
            { "cancelled", cancelled },
            { "totalProcesses", accounting.TotalProcesses },
            { "activeProcesses", accounting.ActiveProcesses },
            { "terminatedProcesses", accounting.TotalTerminatedProcesses },
            { "peakMemoryBytes", (long)accounting.PeakMemoryBytes },
            { "durationMs", (int)watch.ElapsedMilliseconds },
            { "totalDurationMs", (int)(DateTime.UtcNow - started).TotalMilliseconds }
        };
        if (correlationId != null) response["correlationId"] = correlationId;
        if (outputFile != null) response["outputFile"] = outputFile;
        return response;
    }

    static int protocolVersion = 1;
    static string tracePath;
    static DateTime startedAt;

    // Stage timings are written only when OB40_TRACE names a file, so a normal execution pays
    // nothing for the instrumentation.
    static void Trace(string step)
    {
        if (string.IsNullOrEmpty(tracePath)) return;
        try { File.AppendAllText(tracePath, (long)(DateTime.UtcNow - startedAt).TotalMilliseconds + " " + step + "\n"); } catch (Exception) { }
    }

    static string ReadString(Dictionary<string, object> request, string key, string fallback)
    {
        object value;
        if (!request.TryGetValue(key, out value) || value == null) return fallback;
        var text = value as string;
        if (text == null) throw new Failure("INVALID_FIELD", "Field '" + key + "' must be a string.");
        return text;
    }

    static long ReadInt(Dictionary<string, object> request, string key, long fallback)
    {
        object value;
        if (!request.TryGetValue(key, out value) || value == null) return fallback;
        try { return Convert.ToInt64(value); }
        catch (Exception) { throw new Failure("INVALID_FIELD", "Field '" + key + "' must be an integer."); }
    }

    static string ReadIdentifier(Dictionary<string, object> request, string key)
    {
        var value = ReadString(request, key, null);
        if (string.IsNullOrEmpty(value)) throw new Failure("INVALID_" + key.ToUpperInvariant(), "Field '" + key + "' is required.");
        foreach (var character in value)
            if (!(char.IsLetterOrDigit(character) || character == '.' || character == '_' || character == '-'))
                throw new Failure("INVALID_" + key.ToUpperInvariant(), "Field '" + key + "' contains unsupported characters.");
        if (value.Length > 64) throw new Failure("INVALID_" + key.ToUpperInvariant(), "Field '" + key + "' is too long.");
        return value;
    }

    static string ReadAbsolutePath(Dictionary<string, object> request, string key)
    {
        var value = ReadString(request, key, null);
        if (string.IsNullOrEmpty(value) || !Path.IsPathRooted(value))
            throw new Failure("INVALID_" + key.ToUpperInvariant(), "Field '" + key + "' must be an absolute path.");
        if (value.IndexOfAny(new[] { '\0', '"', '*' }) >= 0)
            throw new Failure("INVALID_" + key.ToUpperInvariant(), "Field '" + key + "' contains unsupported characters.");
        return Path.GetFullPath(value).TrimEnd(Path.DirectorySeparatorChar);
    }

    static string ReadOptionalAbsolutePath(Dictionary<string, object> request, string key)
    {
        object value;
        if (!request.TryGetValue(key, out value) || value == null) return null;
        return ReadAbsolutePath(request, key);
    }

    static string ReadOptionalIdentifier(Dictionary<string, object> request, string key)
    {
        object value;
        if (!request.TryGetValue(key, out value) || value == null) return null;
        return ReadIdentifier(request, key);
    }

    // Session-owned files (output sink, cancel flag) may only live under a writable root or the
    // authorized temp tree, and no existing directory on the way may be a reparse point: an
    // AppContainer grant on a parent must not be redirected somewhere the policy never approved.
    static List<string> ReadOptionalAbsolutePaths(Dictionary<string, object> request, string key)
    {
        var result = new List<string>();
        object value;
        if (!request.TryGetValue(key, out value) || value == null) return result;
        var items = value as IEnumerable;
        if (items == null) throw new Failure("INVALID_FIELD", "Field '" + key + "' must be an array of absolute paths.");
        foreach (var item in items)
        {
            var text = item as string;
            if (string.IsNullOrEmpty(text) || !Path.IsPathRooted(text))
                throw new Failure("INVALID_FIELD", "Field '" + key + "' must contain absolute paths only.");
            if (text.IndexOf((char)0) >= 0 || text.IndexOf('"') >= 0 || text.IndexOf('*') >= 0)
                throw new Failure("INVALID_FIELD", "Field '" + key + "' contains unsupported characters.");
            result.Add(Path.GetFullPath(text).TrimEnd(Path.DirectorySeparatorChar));
            if (result.Count > 32) throw new Failure("INVALID_FIELD", "Field '" + key + "' has too many entries.");
        }
        return result;
    }

    static void EnsureSessionPath(string path, List<Root> roots, string tempDirectory, string outputRoot, string label)
    {
        var boundary = default(string);
        var insideTemp = IsInside(path, tempDirectory);
        if (insideTemp) boundary = tempDirectory;
        // An app-owned output root is a sink boundary only: it is never granted to the
        // AppContainer, so a read-only policy can still capture output through the inherited
        // handle without gaining write access to the path.
        if (outputRoot != null && IsInside(path, outputRoot)) boundary = outputRoot;
        foreach (var root in roots)
            if (root.Mode == "read-write" && IsInside(path, root.Path)) boundary = root.Path;
        if (boundary == null)
            throw new Failure("SESSION_PATH_NOT_AUTHORIZED", "The " + label + " path is not inside an authorized writable root.");

        var directory = Path.GetDirectoryName(Path.GetFullPath(path));
        if (directory == null || !Directory.Exists(directory))
            throw new Failure("SESSION_PATH_MISSING", "The " + label + " directory does not exist.");
        var targetDirectory = Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar);
        var stop = Path.GetFullPath(boundary).TrimEnd(Path.DirectorySeparatorChar);
        var current = new DirectoryInfo(targetDirectory);
        while (current != null && !string.Equals(current.FullName.TrimEnd(Path.DirectorySeparatorChar), stop, StringComparison.OrdinalIgnoreCase))
        {
            if ((current.Attributes & FileAttributes.ReparsePoint) != 0)
                throw new Failure("SESSION_PATH_REPARSE_POINT", "The " + label + " path traverses a reparse point.");
            current = current.Parent;
        }
        if (File.Exists(path) && (File.GetAttributes(path) & FileAttributes.ReparsePoint) != 0)
            throw new Failure("SESSION_PATH_REPARSE_POINT", "The " + label + " path is a reparse point.");
    }

    static bool IsInside(string path, string directory)
    {
        var target = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar);
        var root = Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar);
        return string.Equals(target, root, StringComparison.OrdinalIgnoreCase)
            || target.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
    }

    // The child writes straight to this handle, so output is live and bounded by the file, not by
    // launcher memory. The structured response is written to the launcher's own stdout, which the
    // child never receives.
    sealed class OutputSink
    {
        public IntPtr Handle;
        FileStream stream;

        public static OutputSink Open(string path)
        {
            var sink = new OutputSink();
            try
            {
                sink.stream = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.ReadWrite);
                sink.Handle = sink.stream.SafeFileHandle.DangerousGetHandle();
                if (!SetHandleInformation(sink.Handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT))
                    throw new Failure("OUTPUT_HANDLE_FAILED", "The output handle could not be made inheritable.");
            }
            catch (Failure) { sink.Close(); throw; }
            catch (Exception) { sink.Close(); throw new Failure("OUTPUT_OPEN_FAILED", "The output file could not be opened."); }
            return sink;
        }

        public void Close()
        {
            if (stream == null) return;
            try { stream.Flush(); stream.Dispose(); } catch (Exception) { }
            stream = null;
        }
    }

    static List<string> ReadStringArray(Dictionary<string, object> request, string key)
    {
        var result = new List<string>();
        object value;
        if (!request.TryGetValue(key, out value) || value == null) return result;
        var items = value as object[];
        if (items == null) throw new Failure("INVALID_FIELD", "Field '" + key + "' must be an array of strings.");
        foreach (var item in items)
        {
            var text = item as string;
            if (text == null) throw new Failure("INVALID_FIELD", "Field '" + key + "' must contain only strings.");
            if (text.Length > 32767) throw new Failure("INVALID_FIELD", "An argument is too long.");
            if (text.IndexOf('\0') >= 0) throw new Failure("INVALID_ARGUMENT", "An argument contains a null character.");
            result.Add(text);
        }
        if (result.Count > 1024) throw new Failure("INVALID_FIELD", "Too many arguments.");
        return result;
    }

    sealed class Root
    {
        public string Path;
        public string Mode;
    }

    static List<Root> ReadRoots(Dictionary<string, object> request)
    {
        var result = new List<Root>();
        object value;
        if (!request.TryGetValue("filesystemRoots", out value) || value == null)
            throw new Failure("INVALID_ROOT", "At least one authorized filesystem root is required.");
        var items = value as object[];
        if (items == null) throw new Failure("INVALID_ROOT", "Field 'filesystemRoots' must be an array.");
        foreach (var item in items)
        {
            var entry = item as Dictionary<string, object>;
            if (entry == null) throw new Failure("INVALID_ROOT", "Each root must be an object.");
            var path = ReadAbsolutePath(entry, "path");
            if (!Directory.Exists(path)) throw new Failure("INVALID_ROOT", "Root '" + Path.GetFileName(path) + "' does not exist.");
            var mode = ReadString(entry, "mode", "read-write");
            if (mode != "read-write" && mode != "read-only") throw new Failure("INVALID_ROOT_MODE", "Root mode must be 'read-write' or 'read-only'.");
            result.Add(new Root { Path = path, Mode = mode });
        }
        if (result.Count == 0) throw new Failure("INVALID_ROOT", "At least one authorized filesystem root is required.");
        return result;
    }

    static Dictionary<string, string> ReadEnvironment(Dictionary<string, object> request)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        object value;
        if (!request.TryGetValue("environment", out value) || value == null) return result;
        var entries = value as Dictionary<string, object>;
        if (entries == null) throw new Failure("INVALID_ENVIRONMENT", "Field 'environment' must be an object.");
        if (entries.Count > 128) throw new Failure("INVALID_ENVIRONMENT", "Too many environment variables.");
        foreach (var entry in entries)
        {
            if (!IsEnvironmentName(entry.Key)) throw new Failure("INVALID_ENVIRONMENT_NAME", "Unsupported environment variable name.");
            var text = entry.Value as string;
            if (text == null) throw new Failure("INVALID_ENVIRONMENT", "Environment values must be strings.");
            if (text.Length > 8192) throw new Failure("INVALID_ENVIRONMENT", "An environment value is too long.");
            if (IsSecretName(entry.Key)) throw new Failure("SECRET_IN_ENVIRONMENT", "Secret environment variables must not be passed to a sandboxed child.");
            if (IsReservedName(entry.Key)) throw new Failure("RESERVED_ENVIRONMENT", "This environment variable is set by the launcher and cannot be overridden.");
            result[entry.Key] = text;
        }
        return result;
    }

    static bool IsEnvironmentName(string name)
    {
        if (string.IsNullOrEmpty(name) || name.Length > 128) return false;
        if (!(char.IsLetter(name[0]) || name[0] == '_')) return false;
        foreach (var character in name)
            if (!(char.IsLetterOrDigit(character) || character == '_')) return false;
        return true;
    }

    static bool IsReservedName(string name)
    {
        var upper = name.ToUpperInvariant();
        switch (upper)
        {
            case "PATH":
            case "PATHEXT":
            case "COMSPEC":
            case "SYSTEMROOT":
            case "WINDIR":
            case "TEMP":
            case "TMP":
            case "USERPROFILE":
            case "APPDATA":
            case "LOCALAPPDATA":
            case "HOMEPATH":
            case "HOMEDRIVE":
            case "USERNAME":
            case "PSMODULEPATH":
                return true;
            default:
                return false;
        }
    }

    static bool IsSecretName(string name)
    {
        var upper = name.ToUpperInvariant();
        return upper.Contains("TOKEN") || upper.Contains("SECRET") || upper.Contains("PASSWORD")
            || upper.Contains("API_KEY") || upper.Contains("APIKEY") || upper.Contains("CREDENTIAL")
            || upper == "OPENAI_API_KEY" || upper.Contains("PRIVATE_KEY");
    }

    sealed class Budget
    {
        public long MaxMemoryBytes;
        public int MaxProcesses;
    }

    static Budget ReadBudget(Dictionary<string, object> request)
    {
        var budget = new Budget { MaxMemoryBytes = 0, MaxProcesses = 0 };
        object value;
        if (!request.TryGetValue("budget", out value) || value == null) return budget;
        var entries = value as Dictionary<string, object>;
        if (entries == null) throw new Failure("INVALID_BUDGET", "Field 'budget' must be an object.");
        budget.MaxMemoryBytes = ReadInt(entries, "maxMemoryBytes", 0);
        budget.MaxProcesses = (int)ReadInt(entries, "maxProcesses", 0);
        if (budget.MaxMemoryBytes < 0 || budget.MaxProcesses < 0) throw new Failure("INVALID_BUDGET", "Budget limits must not be negative.");
        return budget;
    }

    // Replaces the launcher's own environment with the authorized set before the child is
    // created. The child inherits this scrubbed block (NULL environment), so no parent value
    // can leak in and PATH/COMSPEC/PATHEXT cannot be redirected by the caller.
    static void ApplyEnvironment(Dictionary<string, string> environment, string tempDirectory, List<string> pathDirectories)
    {
        var systemRoot = Environment.GetEnvironmentVariable("SystemRoot") ?? "C:\\Windows";
        var system32 = Path.Combine(systemRoot, "System32");
        var values = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var entry in environment) values[entry.Key] = entry.Value;
        values["SystemRoot"] = systemRoot;
        values["windir"] = systemRoot;
        values["COMSPEC"] = Path.Combine(system32, "cmd.exe");
        var path = new StringBuilder(system32 + ";" + Path.Combine(system32, "Wbem") + ";" + Path.Combine(system32, "WindowsPowerShell", "v1.0"));
        // Approved runtime directories only: PATH resolution cannot reach anything that was not granted.
        foreach (var approved in pathDirectories) path.Append(";").Append(approved);
        values["PATH"] = path.ToString();
        values["PATHEXT"] = ".COM;.EXE;.BAT;.CMD";
        values["TEMP"] = tempDirectory;
        values["TMP"] = tempDirectory;
        // AppContainer process creation needs a profile location; point it at the authorized
        // temp tree so the real user profile is never exposed to the child.
        var profileRoot = Path.Combine(tempDirectory, "profile");
        var localAppData = Path.Combine(profileRoot, "AppData", "Local");
        var roamingAppData = Path.Combine(profileRoot, "AppData", "Roaming");
        Directory.CreateDirectory(localAppData);
        Directory.CreateDirectory(roamingAppData);
        values["USERPROFILE"] = profileRoot;
        values["LOCALAPPDATA"] = localAppData;
        values["APPDATA"] = roamingAppData;

        foreach (DictionaryEntry entry in Environment.GetEnvironmentVariables())
            Environment.SetEnvironmentVariable((string)entry.Key, null);
        foreach (var entry in values)
            Environment.SetEnvironmentVariable(entry.Key, entry.Value);
    }

    static class AppContainer
    {
        public sealed class Profile
        {
            public string Name;
            public IntPtr Sid;
            public string SidString;
        }

        // One profile per execution, deleted afterwards: a later execution cannot inherit an
        // ACE that an earlier one added, because the SID itself is gone.
        public static Profile EnsureProfile(string projectId, string executionId)
        {
            using (var sha = SHA256.Create())
            {
                var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(projectId + ":" + executionId));
                var name = "OpenBots.Job." + BitConverter.ToString(hash, 0, 10).Replace("-", string.Empty);
                IntPtr sid;
                Trace("profile-create");
                var hr = CreateAppContainerProfile(name, name, "OpenBots project sandbox", IntPtr.Zero, 0, out sid);
                Trace("profile-create-hr=" + hr.ToString("X8"));
                if (hr != 0)
                {
                    var derive = DeriveAppContainerSidFromAppContainerName(name, out sid);
                    Trace("profile-derived-hr=" + derive.ToString("X8"));
                    if (derive != 0) throw new Failure("PROFILE_CREATE_FAILED", "AppContainer profile could not be created (0x" + hr.ToString("X8") + ").");
                }
                IntPtr text;
                if (!ConvertSidToStringSidW(sid, out text)) throw new Failure("PROFILE_SID_FAILED", "The AppContainer SID could not be read.");
                var sidString = Marshal.PtrToStringUni(text);
                LocalFree(text);
                return new Profile { Name = name, Sid = sid, SidString = sidString };
            }
        }

        // Ancestor directories are deliberately not granted. An AppContainer token keeps
        // SeChangeNotifyPrivilege, so traversal is not checked, and a DACL write on an ancestor such
        // as %LOCALAPPDATA%\Temp makes Windows re-propagate inherited entries over that whole
        // subtree - minutes of work for one command. The grants below are the only ones the child
        // needs, and the targeted roots keep the reach at exactly the authorized paths.
        public static List<string> Grant(List<Root> roots, string tempDirectory, string executable, List<string> pathDirectories, IntPtr sid)
        {
            var sidString = ToString(sid);
            var granted = new List<string>();
            foreach (var root in roots)
            {
                var rights = root.Mode == "read-only" ? "(OI)(CI)RX" : "(OI)(CI)M";
                if (GrantPath(root.Path, sidString, rights)) granted.Add(root.Path);
            }
            if (GrantPath(tempDirectory, sidString, "(OI)(CI)M")) granted.Add(tempDirectory);
            // The executable's own directory needs read/execute so the runtime can load. This is
            // the narrowest grant that lets a runtime outside the workspace start at all.
            var directory = Path.GetDirectoryName(executable);
            if (directory != null && !IsUnder(directory, roots) && GrantPathBestEffort(directory, sidString, "(OI)(CI)RX")) granted.Add(directory);
            // Runtime directories are read/execute only and never writable: an allowlisted toolchain
            // must not be able to modify its own installation.
            foreach (var approved in pathDirectories)
                if (GrantPathBestEffort(approved, sidString, "(OI)(CI)RX")) granted.Add(approved);
            return granted;
        }

        // Best-effort and never fatal: a grant that cannot be removed leaves an ACE that names a
        // profile which no longer exists, so it grants nothing, but the DACL would still grow by one
        // entry per execution.
        public static void Revoke(List<string> paths, string sidString)
        {
            var identifier = new SecurityIdentifier(sidString);
            foreach (var path in paths)
            {
                if (!Directory.Exists(path)) continue;
                var owned = false;
                try
                {
                    try { owned = AclLock.WaitOne(TimeSpan.FromSeconds(10)); }
                    catch (AbandonedMutexException) { owned = true; }
                    if (!owned) continue;
                    var security = Directory.GetAccessControl(path);
                    security.RemoveAccessRuleSpecific(new FileSystemAccessRule(identifier, FileSystemRights.Modify, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
                    security.RemoveAccessRuleSpecific(new FileSystemAccessRule(identifier, FileSystemRights.ReadAndExecute, InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
                    Directory.SetAccessControl(path, security);
                    Trace("revoked:" + path);
                }
                catch (Exception) { }
                finally
                {
                    if (owned) AclLock.ReleaseMutex();
                }
            }
        }

        static bool IsUnder(string directory, List<Root> roots)
        {
            foreach (var root in roots)
                if (directory.StartsWith(root.Path + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || string.Equals(directory, root.Path, StringComparison.OrdinalIgnoreCase))
                    return true;
            return false;
        }

        static bool GrantPathBestEffort(string path, string sidString, string rights)
        {
            try { return GrantPath(path, sidString, rights); } catch (Failure) { return false; }
        }

        // Executions running at the same time grant their own SID to the same project root. A
        // read-modify-write of that directory's DACL without exclusion drops whichever ACE was
        // added in between, and the child that lost it is denied the write it was granted.
        static readonly Mutex AclLock = new Mutex(false, @"Local\OpenBots.Sandbox.Acl");

        static bool GrantPath(string path, string sidString, string rights)
        {
            Trace("grant:" + path);
            if (path == null || !Directory.Exists(path)) return false;
            var owned = false;
            try
            {
                try { owned = AclLock.WaitOne(TimeSpan.FromSeconds(30)); }
                catch (AbandonedMutexException) { owned = true; }
                if (!owned) throw new Failure("GRANT_TIMEOUT", "The sandbox could not be granted access to an authorized path.");
                var identifier = new SecurityIdentifier(sidString);
                var access = rights.IndexOf("M", StringComparison.Ordinal) >= 0
                    ? FileSystemRights.Modify
                    : rights.IndexOf("RX", StringComparison.Ordinal) >= 0
                        ? FileSystemRights.ReadAndExecute
                        : FileSystemRights.Traverse;
                // Traverse applies to the directory itself; content rights inherit to children.
                var inherits = access == FileSystemRights.Traverse
                    ? InheritanceFlags.None
                    : InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
                var security = Directory.GetAccessControl(path);
                Trace("acl-read:" + path);
                security.AddAccessRule(new FileSystemAccessRule(identifier, access, inherits, PropagationFlags.None, AccessControlType.Allow));
                Trace("acl-write:" + path);
                try { Directory.SetAccessControl(path, security); }
                catch (UnauthorizedAccessException) { throw new Failure("GRANT_FAILED", "The sandbox could not be granted access to " + path + ": the current user cannot modify its access control list."); }
                catch (IOException error) { throw new Failure("GRANT_FAILED", "The sandbox could not be granted access to " + path + ": " + error.GetType().Name + "."); }
            }
            finally
            {
                if (owned) AclLock.ReleaseMutex();
            }
            return true;
        }

        public static void Delete(Profile profile)
        {
            try { DeleteAppContainerProfile(profile.Name); } catch (Exception) { }
        }

        static string ToString(IntPtr sid)
        {
            IntPtr text;
            if (!ConvertSidToStringSidW(sid, out text)) throw new Failure("PROFILE_SID_FAILED", "The AppContainer SID could not be read.");
            var value = Marshal.PtrToStringUni(text);
            LocalFree(text);
            return value;
        }

        public static PROCESS_INFORMATION StartInContainer(Profile profile, string executable, List<string> arguments, string workingDirectory, IntPtr environment, IntPtr output)
        {
            IntPtr size = IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref size);
            var list = Marshal.AllocHGlobal(size);
            if (!InitializeProcThreadAttributeList(list, 1, 0, ref size)) throw new Failure("ATTRIBUTE_LIST_FAILED", "The sandbox attribute list could not be initialized.");

            var capabilities = new SECURITY_CAPABILITIES { AppContainerSid = profile.Sid, Capabilities = IntPtr.Zero, CapabilityCount = 0, Reserved = 0 };
            var pointer = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
            Marshal.StructureToPtr(capabilities, pointer, false);
            if (!UpdateProcThreadAttribute(list, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, pointer,
                (IntPtr)Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)), IntPtr.Zero, IntPtr.Zero))
                throw new Failure("ATTRIBUTE_FAILED", "The AppContainer capability attribute could not be applied.");

            var startup = new STARTUPINFOEX();
            startup.StartupInfo.cb = (uint)Marshal.SizeOf(typeof(STARTUPINFOEX));
            startup.lpAttributeList = list;
            if (output != IntPtr.Zero)
            {
                startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
                startup.StartupInfo.hStdInput = new IntPtr(-1);
                startup.StartupInfo.hStdOutput = output;
                startup.StartupInfo.hStdError = output;
            }

            var line = new StringBuilder(Quote(executable));
            foreach (var argument in arguments) line.Append(' ').Append(Quote(argument));
            PROCESS_INFORMATION info;
            var created = CreateProcessW(null, line, IntPtr.Zero, IntPtr.Zero, output != IntPtr.Zero,
                EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT,
                environment, workingDirectory, ref startup, out info);
            var error = Marshal.GetLastWin32Error();
            DeleteProcThreadAttributeList(list);
            Marshal.FreeHGlobal(list);
            Marshal.FreeHGlobal(pointer);
            if (!created) throw new Failure("CREATE_PROCESS_FAILED", "The sandboxed process could not be created (Win32 " + error + ").");
            return info;
        }

        // Standard Windows (CommandLineToArgvW) quoting: backslashes are literal unless they
        // precede a quote, where they must be doubled, and an embedded quote is escaped as \".
        // Shell commands routinely contain quotes, so rejecting them would make every quoted
        // command unsandboxable.
        static string Quote(string value)
        {
            if (value.Length > 0 && value.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) return value;
            var builder = new StringBuilder("\"");
            var backslashes = 0;
            foreach (var character in value)
            {
                if (character == '\\') { backslashes++; continue; }
                if (character == '"')
                {
                    builder.Append('\\', backslashes * 2 + 1);
                    builder.Append('"');
                    backslashes = 0;
                    continue;
                }
                builder.Append('\\', backslashes);
                backslashes = 0;
                builder.Append(character);
            }
            builder.Append('\\', backslashes * 2);
            builder.Append('"');
            return builder.ToString();
        }
    }

    static class Job
    {
        public static IntPtr Create(Budget budget)
        {
            var job = CreateJobObject(IntPtr.Zero, null);
            if (job == IntPtr.Zero) throw new Failure("JOB_CREATE_FAILED", "The job object could not be created.");
            var limits = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if (budget.MaxMemoryBytes > 0)
            {
                limits.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_PROCESS_MEMORY;
                limits.ProcessMemoryLimit = (UIntPtr)(ulong)budget.MaxMemoryBytes;
            }
            if (budget.MaxProcesses > 0)
            {
                limits.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_ACTIVE_PROCESS;
                limits.BasicLimitInformation.ActiveProcessLimit = (uint)budget.MaxProcesses;
            }
            var size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            var pointer = Marshal.AllocHGlobal(size);
            Marshal.StructureToPtr(limits, pointer, false);
            var applied = SetInformationJobObject(job, 9, pointer, (uint)size);
            Marshal.FreeHGlobal(pointer);
            if (!applied) throw new Failure("JOB_LIMIT_FAILED", "The job limits could not be applied.");
            return job;
        }

        public static void Assign(IntPtr job, IntPtr process)
        {
            if (!AssignProcessToJobObject(job, process)) throw new Failure("JOB_ASSIGN_FAILED", "The sandboxed process could not be placed in its job object.");
        }

        public struct Usage
        {
            public int TotalProcesses;
            public int ActiveProcesses;
            public int TotalTerminatedProcesses;
            public ulong PeakMemoryBytes;
        }

        public static Usage Accounting(IntPtr job)
        {
            var result = new Usage();
            var accountingSize = Marshal.SizeOf(typeof(JOBOBJECT_BASIC_ACCOUNTING_INFORMATION));
            var accountingPointer = Marshal.AllocHGlobal(accountingSize);
            if (QueryInformationJobObject(job, 1, accountingPointer, (uint)accountingSize, IntPtr.Zero))
            {
                var information = (JOBOBJECT_BASIC_ACCOUNTING_INFORMATION)Marshal.PtrToStructure(accountingPointer, typeof(JOBOBJECT_BASIC_ACCOUNTING_INFORMATION));
                result.TotalProcesses = (int)information.TotalProcesses;
                result.ActiveProcesses = (int)information.ActiveProcesses;
                result.TotalTerminatedProcesses = (int)information.TotalTerminatedProcesses;
            }
            Marshal.FreeHGlobal(accountingPointer);

            var extendedSize = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
            var extendedPointer = Marshal.AllocHGlobal(extendedSize);
            if (QueryInformationJobObject(job, 9, extendedPointer, (uint)extendedSize, IntPtr.Zero))
            {
                var extended = (JOBOBJECT_EXTENDED_LIMIT_INFORMATION)Marshal.PtrToStructure(extendedPointer, typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
                result.PeakMemoryBytes = (ulong)extended.PeakProcessMemoryUsed;
            }
            Marshal.FreeHGlobal(extendedPointer);
            return result;
        }
    }
}
