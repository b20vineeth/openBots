// OpenBots Windows AppContainer sandbox launcher.
//
// Reads one JSON job specification from stdin, launches the child inside an AppContainer
// with explicit ACL grants and a Job Object, and writes one JSON result to stdout.
//
// It also hosts long-running workers (--stream, protocol 3): the same confinement, plus a framed
// relay that keeps the child alive with its stdin, stdout and stderr connected across the
// AppContainer boundary. See the streaming section below for the frame contract.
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
    [DllImport("advapi32.dll")]
    static extern IntPtr FreeSid(IntPtr sid);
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
    const uint PROC_THREAD_ATTRIBUTE_HANDLE_LIST = 0x00020002;
    const int MAX_FRAME_BYTES = 256 * 1024;
    const int MAX_FRAME_PAYLOAD = 96 * 1024;
    const int PIPE_BUFFER_BYTES = 64 * 1024;
    const int MAX_INPUT_FRAMES = 32;
    const int MAX_INPUT_BYTES = 3 * 1024 * 1024;

    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool CreatePipe(out IntPtr read, out IntPtr write, IntPtr attributes, uint size);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool ReadFile(IntPtr handle, byte[] buffer, uint count, out uint read, IntPtr overlapped);
    [DllImport("kernel32.dll", SetLastError = true)]
    static extern bool WriteFile(IntPtr handle, byte[] buffer, uint count, out uint written, IntPtr overlapped);

    sealed class Failure : Exception
    {
        public readonly string Code;
        public Failure(string code, string message) : base(message) { Code = code; }
    }

    public static int Main(string[] args)
    {
        var started = DateTime.UtcNow;
        startedAt = started;
        tracePath = Environment.GetEnvironmentVariable("OB40_TRACE");
        // Recovery mode for a host that watched this launcher die: the process was killed before its
        // own cleanup could run, so the ACEs it added and the profile it created are removed here for
        // exactly the execution and paths it names. Nothing is created and nothing else is touched.
        if (args.Length == 1 && string.Equals(args[0], "--cleanup", StringComparison.OrdinalIgnoreCase)) return Cleanup();
        if (args.Length == 1 && string.Equals(args[0], "--stream", StringComparison.OrdinalIgnoreCase)) return StreamMain();
        try
        {
            Trace("read-request");
            var request = ReadRequest();
            Trace("request-read");
            var response = Execute(request, started);
            Trace("execute-done");
            Write(response);
            return 0;
        }
        catch (Failure failure)
        {
            AppContainer.Cleanup();
            WriteError(failure.Code, failure.Message);
            return 3;
        }
        catch (Exception error)
        {
            AppContainer.Cleanup();
            WriteError("LAUNCHER_INTERNAL", error.GetType().Name);
            return 4;
        }
    }

    static int Cleanup()
    {
        try
        {
            var request = ReadRequest();
            var projectId = ReadIdentifier(request, "projectId");
            var executionId = ReadIdentifier(request, "executionId");
            currentExecutionId = executionId;
            var paths = ReadOptionalAbsolutePaths(request, "paths");
            var profile = AppContainer.Derive(projectId, executionId);
            var revoked = 0;
            var deleted = false;
            if (profile != null)
            {
                revoked = AppContainer.Revoke(paths, profile.SidString);
                deleted = AppContainer.Delete(profile);
                AppContainer.Release(profile);
            }
            Trace("cleanup-done deleted=" + deleted + " revoked=" + revoked);
            Write(new Dictionary<string, object>
            {
                { "protocolVersion", 2 },
                { "status", "ok" },
                { "driver", "windows-appcontainer" },
                { "revoked", revoked },
                { "profileDeleted", deleted }
            });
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

    static void Write(Dictionary<string, object> payload)
    {
        Console.Out.Write(new JavaScriptSerializer().Serialize(payload));
        Console.Out.Flush();
    }

    // A refusal carries the execution it belongs to whenever the request was readable. Without it the
    // host can only report an anonymous launcher failure, and the reason a grant was refused - the part
    // the caller has to act on - is lost.
    static void WriteError(string code, string message)
    {
        var payload = new Dictionary<string, object>
        {
            { "protocolVersion", protocolVersion },
            { "status", "error" },
            { "error", new Dictionary<string, object> { { "code", code }, { "message", message } } }
        };
        if (currentExecutionId != null) payload["executionId"] = currentExecutionId;
        Write(payload);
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
        return ParseRequest(text);
    }

    // One JSON object bounded by MAX_REQUEST_BYTES. Shared by the one-shot body (the whole of stdin)
    // and the streaming body (the first newline-terminated line), so both reject the same inputs.
    static Dictionary<string, object> ParseRequest(string text)
    {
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
        currentExecutionId = executionId;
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
        // Credentials are a separate, explicit grant from the authorizing tool. Only these names may
        // look like secrets; a blind inherited environment still cannot carry one.
        foreach (var entry in ReadCredentials(request))
        {
            if (environment.ContainsKey(entry.Key)) throw new Failure("DUPLICATE_ENVIRONMENT", "A credential cannot replace an environment variable.");
            environment[entry.Key] = entry.Value;
        }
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

        // A profile older than the longest possible execution cannot belong to a live run, so a host
        // crash is reconciled here instead of accumulating one profile per interrupted command.
        AppContainer.Sweep(AppContainer.OrphanGraceHours);
        Trace("profile");
        var profile = AppContainer.EnsureProfile(projectId, executionId);
        // From here every exit path - refusal, launch failure, timeout, cancellation, completion -
        // removes the ACEs before the profile, so no execution outlives its grants or its profile.
        AppContainer.Track(profile);
        Trace("profile-done");
        // The project root is the first authorized root: the sandbox's own tree is the only one whose
        // grants may inherit, so everything else is judged against it.
        var projectRoot = roots[0].Path;
        AppContainer.Grant(roots, projectRoot, tempDirectory, executable, pathDirectories, profile.Sid);
        Trace("grant-done");

        ApplyEnvironment(environment, tempDirectory, pathDirectories);
        Trace("env-done");
        // The job exists before the child so a launcher failure cannot orphan a running child:
        // closing the job kills its tree, and the child is not resumed until it is assigned.
        var job = Job.Create(budget);
        Trace("job-created");
        Trace("job-start");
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
        AppContainer.Cleanup();
        Trace("grant-revoked");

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

    // ---------------------------------------------------------------------------------------------
    // Streaming mode (protocol 3, `--stream`)
    //
    // The one-shot path above starts a command and reports one result. A plugin, an MCP stdio server
    // or any other long-running worker needs the opposite shape: it stays alive, keeps its stdin and
    // hands its output back as it happens. This mode keeps the same confinement - AppContainer token,
    // explicit ACL grants, Job Object, scrubbed environment - and adds a framed relay:
    //
    //   host  --(one JSON line)------->  launcher          job specification
    //   host  --({"type":"in"})------>  launcher  -->  child stdin
    //   host  --({"type":"eof"})----->  launcher  -->  child stdin EOF
    //   host  --({"type":"cancel"})-->  launcher          terminate the job tree
    //   host  --({"type":"ping"})---->  launcher  <--  {"type":"pong"}
    //   host  <--({"type":"ready"})--  launcher          after the child is resumed
    //   host  <--({"type":"out"})----  launcher  <--  child stdout / stderr
    //   host  <--({"type":"exit"})---  launcher          exit status and accounting
    //
    // The relay never interprets the payload and never starts a command that was not in the job
    // specification. Every frame is one bounded JSON line; the child receives exactly three inherited
    // pipes; a host that disconnects terminates the job instead of leaving a worker behind.
    // ---------------------------------------------------------------------------------------------

    static Stream frameOutput;

    static int StreamMain()
    {
        var started = DateTime.UtcNow;
        startedAt = started;
        tracePath = Environment.GetEnvironmentVariable("OB40_TRACE");
        frameOutput = Console.OpenStandardOutput();
        // Buffered, so a byte-wise line read costs one syscall per buffer rather than per byte, and
        // never consumes past a delimiter.
        var input = new BufferedStream(Console.OpenStandardInput(), 64 * 1024);
        try
        {
            var line = ReadFrameLine(input);
            if (line == null) throw new Failure("REQUEST_EMPTY", "No job specification was provided on stdin.");
            var request = ParseRequest(line);
            if (ReadInt(request, "protocolVersion", 0) != 3)
                throw new Failure("PROTOCOL_VERSION_UNSUPPORTED", "The streaming launcher only accepts protocol version 3.");
            protocolVersion = 3;
            return Relay(request, input, started);
        }
        catch (Failure failure)
        {
            AppContainer.Cleanup();
            TryWriteFrame(ErrorPayload(failure.Code, failure.Message));
            return 3;
        }
        catch (Exception error)
        {
            AppContainer.Cleanup();
            TryWriteFrame(ErrorPayload("LAUNCHER_INTERNAL", error.GetType().Name));
            return 4;
        }
    }

    static Dictionary<string, object> ErrorPayload(string code, string message)
    {
        var payload = new Dictionary<string, object>
        {
            { "protocolVersion", protocolVersion },
            { "type", "error" },
            { "status", "error" },
            { "error", new Dictionary<string, object> { { "code", code }, { "message", message } } }
        };
        if (currentExecutionId != null) payload["executionId"] = currentExecutionId;
        return payload;
    }

    // A host that has already gone away must not turn teardown into a second failure.
    static void TryWriteFrame(Dictionary<string, object> payload)
    {
        try { WriteFrame(payload); } catch (Exception) { }
    }

    static void WriteFrame(Dictionary<string, object> payload)
    {
        var bytes = Encoding.UTF8.GetBytes(new JavaScriptSerializer().Serialize(payload) + "\n");
        lock (frameOutput)
        {
            frameOutput.Write(bytes, 0, bytes.Length);
            frameOutput.Flush();
        }
    }

    // Newline-delimited framing over the buffered control stream. A read stops at the delimiter, so
    // the payload lines that follow a request are still intact for the relay loop, and a line larger
    // than the frame bound is refused instead of buffered.
    static string ReadFrameLine(Stream input)
    {
        var buffer = new MemoryStream();
        while (true)
        {
            var value = input.ReadByte();
            if (value < 0) return null;
            if (value == '\n') break;
            buffer.WriteByte((byte)value);
            if (buffer.Length > MAX_FRAME_BYTES) throw new Failure("FRAME_TOO_LARGE", "A relay frame exceeds the maximum frame size.");
        }
        return Encoding.UTF8.GetString(buffer.ToArray()).Trim();
    }

    static Dictionary<string, object> ParseFrame(string text)
    {
        object parsed;
        try { parsed = new JavaScriptSerializer { MaxJsonLength = MAX_FRAME_BYTES }.DeserializeObject(text); }
        catch (Exception) { throw new Failure("FRAME_INVALID_JSON", "A relay frame is not valid JSON."); }
        var frame = parsed as Dictionary<string, object>;
        if (frame == null) throw new Failure("FRAME_INVALID_JSON", "A relay frame must be a JSON object.");
        return frame;
    }

    static byte[] ReadFrameData(Dictionary<string, object> frame)
    {
        var text = ReadString(frame, "data", null);
        if (text == null) throw new Failure("FRAME_MISSING_DATA", "A relay input frame must carry data.");
        if (text.Length > MAX_FRAME_PAYLOAD * 2) throw new Failure("FRAME_TOO_LARGE", "A relay input frame exceeds the maximum payload.");
        byte[] data;
        try { data = Convert.FromBase64String(text); }
        catch (FormatException) { throw new Failure("FRAME_INVALID_DATA", "A relay input frame is not valid base64."); }
        if (data.Length > MAX_FRAME_PAYLOAD) throw new Failure("FRAME_TOO_LARGE", "A relay input frame exceeds the maximum payload.");
        return data;
    }

    sealed class RelayState
    {
        public IntPtr Job;
        public PROCESS_INFORMATION Process;
        public IntPtr ChildInput;
        public IntPtr ChildOutput;
        public IntPtr ChildError;
        public volatile bool Cancelled;
        public volatile bool HostGone;
        public volatile bool Overflow;
        public volatile string Reason;
        public readonly InputQueue Queue = new InputQueue();
        readonly object closeGate = new object();

        public void CloseInput()
        {
            lock (closeGate)
            {
                if (ChildInput != IntPtr.Zero) { CloseHandle(ChildInput); ChildInput = IntPtr.Zero; }
            }
        }

        public void CloseHandles()
        {
            lock (closeGate)
            {
                if (ChildInput != IntPtr.Zero) { CloseHandle(ChildInput); ChildInput = IntPtr.Zero; }
                if (ChildOutput != IntPtr.Zero) { CloseHandle(ChildOutput); ChildOutput = IntPtr.Zero; }
                if (ChildError != IntPtr.Zero) { CloseHandle(ChildError); ChildError = IntPtr.Zero; }
            }
        }
    }

    // The child's stdin is written by its own thread from a bounded queue: a worker that stops reading
    // must not block the control channel, and a host that writes without bound is refused instead of
    // growing the launcher's memory.
    sealed class InputQueue
    {
        readonly Queue<byte[]> items = new Queue<byte[]>();
        readonly object gate = new object();
        int bytes;
        bool finished;

        public bool Push(byte[] data)
        {
            lock (gate)
            {
                if (finished) return false;
                if (items.Count >= MAX_INPUT_FRAMES || bytes + data.Length > MAX_INPUT_BYTES) return false;
                items.Enqueue(data);
                bytes += data.Length;
                Monitor.PulseAll(gate);
                return true;
            }
        }

        public void Finish()
        {
            lock (gate) { finished = true; Monitor.PulseAll(gate); }
        }

        public bool Take(out byte[] data)
        {
            lock (gate)
            {
                while (items.Count == 0 && !finished) Monitor.Wait(gate, 100);
                if (items.Count == 0) { data = null; return false; }
                data = items.Dequeue();
                bytes -= data.Length;
                return true;
            }
        }
    }

    static int Relay(Dictionary<string, object> request, Stream input, DateTime started)
    {
        var executionId = ReadIdentifier(request, "executionId");
        currentExecutionId = executionId;
        var projectId = ReadIdentifier(request, "projectId");
        var executable = ReadAbsolutePath(request, "executable");
        var workingDirectory = ReadAbsolutePath(request, "workingDirectory");
        var tempDirectory = ReadAbsolutePath(request, "tempDirectory");
        if (!Directory.Exists(workingDirectory)) throw new Failure("WORKING_DIRECTORY_MISSING", "The working directory does not exist.");
        if (!Directory.Exists(tempDirectory)) throw new Failure("TEMP_MISSING", "The temporary directory does not exist.");
        var timeoutMs = ReadInt(request, "timeoutMs", 0);
        if (timeoutMs < 0 || timeoutMs > 24L * 60 * 60 * 1000) throw new Failure("INVALID_TIMEOUT", "The timeout must be zero or up to 24 hours.");
        if (ReadString(request, "isolationLevel", "required") != "required")
            throw new Failure("INVALID_ISOLATION", "Only 'required' isolation is accepted; the launcher never runs a child unconfined.");
        // A streaming session returns its output on the relay. A request that also names a sink is
        // refused rather than silently writing the worker's output somewhere the host never reads.
        if (request.ContainsKey("outputFile") || request.ContainsKey("outputRoot"))
            throw new Failure("OUTPUT_UNSUPPORTED", "A streaming session returns output on the relay and cannot redirect it to a file.");

        var arguments = ReadStringArray(request, "arguments");
        var roots = ReadRoots(request);
        if (roots.Count == 0) throw new Failure("INVALID_ROOTS", "At least one filesystem root is required.");
        var pathDirectories = ReadOptionalAbsolutePaths(request, "pathDirectories");
        var environment = ReadEnvironment(request);
        foreach (var entry in ReadCredentials(request))
        {
            if (environment.ContainsKey(entry.Key)) throw new Failure("DUPLICATE_ENVIRONMENT", "A credential cannot replace an environment variable.");
            environment[entry.Key] = entry.Value;
        }
        var budget = ReadBudget(request);
        var cancelFile = ReadOptionalAbsolutePath(request, "cancelFile");
        if (cancelFile != null && File.Exists(cancelFile)) throw new Failure("STALE_CANCEL_FILE", "The cancel file already exists.");

        AppContainer.Sweep(AppContainer.OrphanGraceHours);
        var profile = AppContainer.EnsureProfile(projectId, executionId);
        AppContainer.Track(profile);
        AppContainer.Grant(roots, roots[0].Path, tempDirectory, executable, pathDirectories, profile.Sid);
        ApplyEnvironment(environment, tempDirectory, pathDirectories);

        var relay = new RelayState();
        IntPtr stdinRead, stdinWrite, stdoutRead, stdoutWrite, stderrRead, stderrWrite;
        CreatePipeOrFail(out stdinRead, out stdinWrite);
        CreatePipeOrFail(out stdoutRead, out stdoutWrite);
        CreatePipeOrFail(out stderrRead, out stderrWrite);
        // The child receives three inheritable handles and nothing else: every launcher-side end is
        // explicitly non-inheritable, and the process attributes name exactly these three.
        SetInheritable(stdinRead, true);
        SetInheritable(stdinWrite, false);
        SetInheritable(stdoutRead, false);
        SetInheritable(stdoutWrite, true);
        SetInheritable(stderrRead, false);
        SetInheritable(stderrWrite, true);
        relay.ChildInput = stdinWrite;
        relay.ChildOutput = stdoutRead;
        relay.ChildError = stderrRead;
        relay.Job = Job.Create(budget);
        try
        {
            relay.Process = AppContainer.StartInContainerStreaming(profile, executable, arguments, workingDirectory, stdinRead, stdoutWrite, stderrWrite);
            Job.Assign(relay.Job, relay.Process.hProcess);
            // The child owns its copies now; the launcher keeps only the relay ends.
            CloseHandle(stdinRead);
            CloseHandle(stdoutWrite);
            CloseHandle(stderrWrite);
            stdinRead = stdoutWrite = stderrWrite = IntPtr.Zero;

            var stdoutPump = new Thread(delegate() { Pump(relay.ChildOutput, "stdout"); });
            var stderrPump = new Thread(delegate() { Pump(relay.ChildError, "stderr"); });
            var stdinPump = new Thread(delegate() { InputLoop(relay); });
            var control = new Thread(delegate() { ControlLoop(relay, input); });
            stdoutPump.IsBackground = true;
            stderrPump.IsBackground = true;
            stdinPump.IsBackground = true;
            control.IsBackground = true;
            stdoutPump.Start();
            stderrPump.Start();
            stdinPump.Start();
            control.Start();
            ResumeThread(relay.Process.hThread);
            Trace("stream-resumed");

            WriteFrame(new Dictionary<string, object>
            {
                { "protocolVersion", 3 },
                { "type", "ready" },
                { "status", "ready" },
                { "executionId", executionId },
                { "projectId", projectId },
                { "driver", "windows-appcontainer" },
                { "confinementVerified", true },
                { "streaming", true },
                { "pid", (int)relay.Process.dwProcessId }
            });

            var watch = Stopwatch.StartNew();
            var reason = "";
            while (true)
            {
                if (WaitForSingleObject(relay.Process.hProcess, 50) != WAIT_TIMEOUT) break;
                if (relay.Cancelled) { reason = relay.Reason ?? "CANCELLED"; break; }
                if (relay.Overflow) { reason = "INPUT_OVERFLOW"; break; }
                if (timeoutMs > 0 && watch.ElapsedMilliseconds >= timeoutMs) { reason = "TIMEOUT"; break; }
                if (cancelFile != null && File.Exists(cancelFile)) { reason = "CANCELLED_BY_FILE"; break; }
            }
            var timedOut = reason == "TIMEOUT";
            var overflow = reason == "INPUT_OVERFLOW";
            var status = timedOut ? "timeout" : overflow ? "overflow" : relay.HostGone ? "disconnected" : reason.Length == 0 ? "ok" : "cancelled";
            Trace("stream-settled " + status + " " + reason);
            if (status != "ok") TerminateJobObject(relay.Job, timedOut ? 124u : 125u);

            uint exitCode;
            GetExitCodeProcess(relay.Process.hProcess, out exitCode);
            var accounting = Job.Accounting(relay.Job);
            // Closing the job terminates every remaining descendant: a worker that started a child of
            // its own cannot outlive the session that owned it.
            TerminateJobObject(relay.Job, exitCode);
            relay.Queue.Finish();
            relay.CloseInput();
            stdoutPump.Join(5000);
            stderrPump.Join(5000);
            if (cancelFile != null) { try { File.Delete(cancelFile); } catch (Exception) { } }
            AppContainer.Cleanup();
            Trace("stream-cleaned");

            TryWriteFrame(new Dictionary<string, object>
            {
                { "protocolVersion", 3 },
                { "type", "exit" },
                { "status", status },
                { "executionId", executionId },
                { "driver", "windows-appcontainer" },
                { "confinementVerified", true },
                { "exitCode", (int)exitCode },
                { "totalProcesses", accounting.TotalProcesses },
                { "activeProcesses", accounting.ActiveProcesses },
                { "terminatedProcesses", accounting.TotalTerminatedProcesses },
                { "peakMemoryBytes", (long)accounting.PeakMemoryBytes },
                { "durationMs", (int)watch.ElapsedMilliseconds },
                { "reason", reason }
            });
            return 0;
        }
        finally
        {
            // Every exit path removes the ACEs before the profile, so no session outlives its grants,
            // and every handle this execution opened is closed here.
            relay.CloseHandles();
            if (relay.Job != IntPtr.Zero) { CloseHandle(relay.Job); relay.Job = IntPtr.Zero; }
            if (relay.Process.hProcess != IntPtr.Zero) { CloseHandle(relay.Process.hProcess); relay.Process.hProcess = IntPtr.Zero; }
            if (relay.Process.hThread != IntPtr.Zero) { CloseHandle(relay.Process.hThread); relay.Process.hThread = IntPtr.Zero; }
            if (stdinRead != IntPtr.Zero) CloseHandle(stdinRead);
            if (stdoutWrite != IntPtr.Zero) CloseHandle(stdoutWrite);
            if (stderrWrite != IntPtr.Zero) CloseHandle(stderrWrite);
            AppContainer.Cleanup();
        }
    }

    static void ControlLoop(RelayState relay, Stream input)
    {
        while (true)
        {
            string line;
            try { line = ReadFrameLine(input); }
            catch (Failure) { relay.Reason = "FRAME_TOO_LARGE"; relay.Cancelled = true; return; }
            if (line == null)
            {
                // The host closed the control channel without cancelling: it is gone, so the worker
                // must not outlive it.
                relay.HostGone = true;
                relay.Reason = "HOST_DISCONNECTED";
                relay.Cancelled = true;
                return;
            }
            if (line.Length == 0) continue;
            try
            {
                var frame = ParseFrame(line);
                var type = ReadString(frame, "type", "");
                if (type == "in")
                {
                    var data = ReadFrameData(frame);
                    if (!relay.Queue.Push(data)) { relay.Reason = "INPUT_OVERFLOW"; relay.Overflow = true; return; }
                    continue;
                }
                if (type == "eof") { relay.Queue.Finish(); continue; }
                if (type == "cancel")
                {
                    relay.Reason = ReadString(frame, "reason", "CANCELLED_BY_HOST");
                    relay.Cancelled = true;
                    return;
                }
                if (type == "ping")
                {
                    TryWriteFrame(new Dictionary<string, object> { { "protocolVersion", 3 }, { "type", "pong" } });
                    continue;
                }
                // An unknown frame could be a newer host asking for something this launcher does not
                // implement. Refusing the session is the closed direction.
                relay.Reason = "FRAME_TYPE_UNSUPPORTED";
                relay.Cancelled = true;
                return;
            }
            catch (Failure failure)
            {
                relay.Reason = failure.Code;
                relay.Cancelled = true;
                return;
            }
        }
    }

    static void InputLoop(RelayState relay)
    {
        byte[] data;
        while (relay.Queue.Take(out data))
        {
            if (relay.Cancelled) break;
            if (!WriteAll(relay.ChildInput, data)) { relay.Reason = "CHILD_INPUT_FAILED"; relay.Cancelled = true; break; }
        }
        relay.CloseInput();
    }

    static void Pump(IntPtr handle, string channel)
    {
        var buffer = new byte[16 * 1024];
        while (true)
        {
            uint read;
            if (!ReadFile(handle, buffer, (uint)buffer.Length, out read, IntPtr.Zero) || read == 0) return;
            var payload = new byte[read];
            Array.Copy(buffer, payload, (int)read);
            TryWriteFrame(new Dictionary<string, object>
            {
                { "protocolVersion", 3 },
                { "type", "out" },
                { "channel", channel },
                { "data", Convert.ToBase64String(payload) }
            });
        }
    }

    static bool WriteAll(IntPtr handle, byte[] data)
    {
        if (handle == IntPtr.Zero) return false;
        var offset = 0;
        while (offset < data.Length)
        {
            var length = Math.Min(16 * 1024, data.Length - offset);
            var slice = new byte[length];
            Array.Copy(data, offset, slice, 0, length);
            uint written;
            if (!WriteFile(handle, slice, (uint)length, out written, IntPtr.Zero) || written == 0) return false;
            offset += (int)written;
        }
        return true;
    }

    static void CreatePipeOrFail(out IntPtr read, out IntPtr write)
    {
        if (!CreatePipe(out read, out write, IntPtr.Zero, PIPE_BUFFER_BYTES))
            throw new Failure("PIPE_CREATE_FAILED", "A relay pipe could not be created.");
    }

    static void SetInheritable(IntPtr handle, bool inheritable)
    {
        if (!SetHandleInformation(handle, HANDLE_FLAG_INHERIT, inheritable ? HANDLE_FLAG_INHERIT : 0))
            throw new Failure("PIPE_INHERIT_FAILED", "A relay pipe could not be configured.");
    }

    static int protocolVersion = 1;
    static string currentExecutionId;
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

    static Dictionary<string, string> ReadCredentials(Dictionary<string, object> request)
    {
        var result = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        object value;
        if (!request.TryGetValue("credentials", out value) || value == null) return result;
        var entries = value as Dictionary<string, object>;
        if (entries == null) throw new Failure("INVALID_CREDENTIAL", "Field 'credentials' must be an object.");
        if (entries.Count > 32) throw new Failure("INVALID_CREDENTIAL", "Too many credentials.");
        foreach (var entry in entries)
        {
            if (!IsEnvironmentName(entry.Key)) throw new Failure("INVALID_CREDENTIAL_NAME", "Unsupported credential name.");
            var text = entry.Value as string;
            if (text == null) throw new Failure("INVALID_CREDENTIAL", "Credential values must be strings.");
            if (text.Length > 8192) throw new Failure("INVALID_CREDENTIAL", "A credential value is too long.");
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
        Trace("env-profile-create");
        Directory.CreateDirectory(localAppData);
        Directory.CreateDirectory(roamingAppData);
        Trace("env-profile-done");
        values["USERPROFILE"] = profileRoot;
        values["LOCALAPPDATA"] = localAppData;
        values["APPDATA"] = roamingAppData;

        foreach (DictionaryEntry entry in Environment.GetEnvironmentVariables())
            Environment.SetEnvironmentVariable((string)entry.Key, null);
        Trace("env-cleared");
        foreach (var entry in values)
            Environment.SetEnvironmentVariable(entry.Key, entry.Value);
        Trace("env-set-done");
    }

    static class AppContainer
    {
        // A profile is execution-scoped, so one older than the longest possible execution cannot
        // belong to a live run.
        public const int OrphanGraceHours = 48;

        public sealed class Profile
        {
            public string Name;
            public IntPtr Sid;
            public string SidString;
        }

        static Profile activeProfile;
        static List<AclGrant> activeGrants = new List<AclGrant>();

        // One profile per execution: the name is derived from the project and execution, so a retried
        // attempt for the same execution reuses the profile it already owns, and no other execution
        // can share its SID.
        static string ProfileName(string projectId, string executionId)
        {
            using (var sha = SHA256.Create())
            {
                var hash = sha.ComputeHash(Encoding.UTF8.GetBytes(projectId + ":" + executionId));
                return "OpenBots.Job." + BitConverter.ToString(hash, 0, 10).Replace("-", string.Empty);
            }
        }

        // Deriving works without creating anything, which is what recovery needs: the profile of an
        // interrupted execution must be removable without first creating a replacement for it.
        public static Profile Derive(string projectId, string executionId)
        {
            var name = ProfileName(projectId, executionId);
            IntPtr sid;
            if (DeriveAppContainerSidFromAppContainerName(name, out sid) != 0)
            {
                Trace("profile-derive-failed");
                return null;
            }
            return Describe(name, sid);
        }

        // Creation doubles as the existence check: a first attempt creates the profile, while a retry
        // of the same execution gets "already exists" and adopts the profile it already owns instead of
        // creating a second one. Derivation alone is not enough, because it succeeds for a name whose
        // profile does not exist, and a child launched under such a profile cannot start.
        public static Profile EnsureProfile(string projectId, string executionId)
        {
            var name = ProfileName(projectId, executionId);
            IntPtr sid;
            Trace("profile-create");
            var hr = CreateAppContainerProfile(name, name, "OpenBots project sandbox", IntPtr.Zero, 0, out sid);
            Trace("profile-create-hr=" + hr.ToString("X8"));
            if (hr != 0)
            {
                Trace("profile-derive");
                var derive = DeriveAppContainerSidFromAppContainerName(name, out sid);
                Trace("profile-derive-hr=" + derive.ToString("X8"));
                if (derive != 0) throw new Failure("PROFILE_CREATE_FAILED", "AppContainer profile could not be created (0x" + hr.ToString("X8") + ").");
            }
            return Describe(name, sid);
        }

        static Profile Describe(string name, IntPtr sid)
        {
            IntPtr text;
            if (!ConvertSidToStringSidW(sid, out text)) throw new Failure("PROFILE_SID_FAILED", "The AppContainer SID could not be read.");
            var sidString = Marshal.PtrToStringUni(text);
            LocalFree(text);
            return new Profile { Name = name, Sid = sid, SidString = sidString };
        }

        public static void Release(Profile profile)
        {
            if (profile == null || profile.Sid == IntPtr.Zero) return;
            try { FreeSid(profile.Sid); } catch (Exception) { }
            profile.Sid = IntPtr.Zero;
        }

        public static void Track(Profile profile)
        {
            activeProfile = profile;
        }

        // Idempotent. It runs on the success path and, through the launcher's failure handlers, on
        // every refusal, timeout, cancellation and launch failure. A process that is killed outright
        // cannot run it, which is what the `--cleanup` mode and the orphan sweep exist for.
        public static void Cleanup()
        {
            var profile = activeProfile;
            var grants = activeGrants;
            activeProfile = null;
            activeGrants = new List<AclGrant>();
            if (profile == null) return;
            var paths = new List<string>();
            foreach (var grant in grants)
                if (grant != null) paths.Add(grant.Path);
            Revoke(paths, profile.SidString);
            Trace("grant-revoked");
            Delete(profile);
            Trace("profile-deleted");
            Release(profile);
        }

        // Least privilege, per root. A root inside the project - or inside the session temp tree,
        // which the host creates per execution - belongs to the sandbox, so container/object
        // inheritance there is required and reviewed. Every other root is external: its own directory
        // gets an object ACE, and its content rights are inherit-only, so a grant on an approved
        // directory can never read as a grant on the directory itself. A root too broad to grant
        // safely is refused before a single ACE is written.
        //
        // Ancestor directories are still deliberately not granted. An AppContainer token keeps
        // SeChangeNotifyPrivilege, so traversal is not checked, and a DACL write on an ancestor such
        // as %LOCALAPPDATA%\Temp makes Windows re-propagate inherited entries over that whole
        // subtree - minutes of work for one command.
        public static void Grant(List<Root> roots, string projectRoot, string tempDirectory, string executable, List<string> pathDirectories, IntPtr sid)
        {
            var sidString = ToString(sid);
            var granted = new List<AclGrant>();
            activeGrants = granted;
            foreach (var root in roots)
            {
                var content = root.Mode == "read-only" ? FileSystemRights.ReadAndExecute : FileSystemRights.Modify;
                if (IsInside(root.Path, projectRoot) || IsInside(root.Path, tempDirectory))
                {
                    granted.Add(GrantPath(root.Path, sidString, new[]
                    {
                        new Ace { Rights = content, Inheritance = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, Propagation = PropagationFlags.None },
                    }, true));
                    continue;
                }
                RequireGrantable(root.Path, root.Mode);
                // Two ACEs, written together: the directory object itself, and the content its
                // descendants need. They cannot be two calls, because each call rewrites the DACL and
                // the second would drop the object ACE the first added.
                granted.Add(GrantPath(root.Path, sidString, new[]
                {
                    new Ace { Rights = content, Inheritance = InheritanceFlags.None, Propagation = PropagationFlags.None },
                    new Ace { Rights = content, Inheritance = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, Propagation = PropagationFlags.InheritOnly },
                }, true));
            }
            granted.Add(GrantPath(tempDirectory, sidString, new[]
            {
                new Ace { Rights = FileSystemRights.Modify, Inheritance = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, Propagation = PropagationFlags.None },
            }, true, true));
            // The executable's own directory needs read/execute so the runtime can load. This is the
            // narrowest grant that lets a runtime outside the workspace start at all. A directory the
            // user cannot modify (System32, Program Files) is skipped: the child reaches it through its
            // own token, and a grant that cannot be written must not fail the execution.
            var readOnly = new[]
            {
                new Ace { Rights = FileSystemRights.ReadAndExecute, Inheritance = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, Propagation = PropagationFlags.None },
            };
            var directory = Path.GetDirectoryName(executable);
            if (directory != null && !IsUnder(directory, roots)) granted.Add(GrantPath(directory, sidString, readOnly, false));
            // Runtime directories are read/execute only and never writable: an allowlisted toolchain
            // must not be able to modify its own installation.
            foreach (var approved in pathDirectories) granted.Add(GrantPath(approved, sidString, readOnly, false));
        }

        // Directories whose content a sandboxed command must never be granted: credential stores and
        // the application's own state. Names are roles, never a particular account.
        static readonly string[] deniedDirectories =
        {
            ".ssh", ".aws", ".gnupg", ".azure", ".kube", ".docker", ".config",
            "AppData\\Local\\Microsoft\\Credentials", "AppData\\Roaming\\Microsoft\\Credentials",
            "AppData\\Roaming\\Microsoft\\Protect", "AppData\\Local\\Microsoft\\Vault",
            "AppData\\Local\\openbots",
        };

        // A recursive grant on a shared tree is the overgrant this build must not perform. Every
        // refusal happens before any ACL is touched, so the caller receives an unsupported-capability
        // result instead of a widened permission.
        static void RequireGrantable(string path, string mode)
        {
            if (path.Length <= 2 && (path.Length < 2 || path[1] == ':'))
                throw Unsupported("A drive root cannot be granted to a sandboxed command.");
            var profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
            if (profile.Length > 0 && IsInside(profile, path))
                throw Unsupported("The user profile and its ancestors cannot be granted to a sandboxed command; approve a directory inside it instead.");
            foreach (var directory in new[]
            {
                Environment.GetFolderPath(Environment.SpecialFolder.Windows),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
                Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
            })
                if (directory.Length > 0 && IsInside(directory, path))
                    throw Unsupported("A system directory cannot be granted to a sandboxed command.");
            // A toolchain the product installs for this user lives under the application data
            // directory: it holds executables, not credentials, so it is the one subtree there that a
            // read-only runtime grant may name. Everything else under the application's state stays
            // refused, and a runtime installation can never be granted writable.
            var runtimes = profile.Length > 0 ? Path.Combine(profile, "AppData", "Local", "openbots", "runtimes") : null;
            var runtimeInstall = runtimes != null && IsInside(path, runtimes);
            if (runtimeInstall && mode != "read-only")
                throw Unsupported("A runtime installation is granted read-only; it cannot be made writable.");
            foreach (var name in deniedDirectories)
                if (!runtimeInstall && IsInside(path, Path.Combine(profile, name)))
                    throw Unsupported("A directory that holds credentials or application state cannot be granted to a sandboxed command.");
        }

        static Failure Unsupported(string message)
        {
            return new Failure("GRANT_UNSUPPORTED", message);
        }

        // Removes every ACE that names this execution's SID, on the paths this execution touched. The
        // SID is unique to the execution and disappears with its profile, so removing it by identity -
        // rather than by the rights it was granted - is both exact and idempotent: a rule recorded in a
        // different shape can never survive, and a directory without the SID is not rewritten at all.
        public static int Revoke(List<string> paths, string sidString)
        {
            if (paths == null || paths.Count == 0) return 0;
            var identifier = new SecurityIdentifier(sidString);
            var removed = 0;
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var path in paths)
            {
                if (path == null || !seen.Add(path) || !Directory.Exists(path)) continue;
                var owned = false;
                try
                {
                    try { owned = AclLock.WaitOne(TimeSpan.FromSeconds(10)); }
                    catch (AbandonedMutexException) { owned = true; }
                    if (!owned) continue;
                    var security = Directory.GetAccessControl(path);
                    var existing = 0;
                    foreach (FileSystemAccessRule rule in security.GetAccessRules(true, false, typeof(SecurityIdentifier)))
                        if (rule.IdentityReference.Equals(identifier)) existing++;
                    // An unchanged DACL costs no write, and therefore no inheritance re-propagation.
                    if (existing == 0) continue;
                    security.RemoveAccessRuleAll(new FileSystemAccessRule(identifier, FileSystemRights.FullControl, AccessControlType.Allow));
                    Directory.SetAccessControl(path, security);
                    removed += existing;
                    Trace("revoked:" + path);
                }
                catch (Exception) { }
                finally
                {
                    if (owned) AclLock.ReleaseMutex();
                }
            }
            return removed;
        }

        static bool IsUnder(string directory, List<Root> roots)
        {
            foreach (var root in roots)
                if (directory.StartsWith(root.Path + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || string.Equals(directory, root.Path, StringComparison.OrdinalIgnoreCase))
                    return true;
            return false;
        }

        // Executions running at the same time grant their own SID to the same project root. A
        // read-modify-write of that directory's DACL without exclusion drops whichever ACE was
        // added in between, and the child that lost it is denied the write it was granted.
        static readonly Mutex AclLock = new Mutex(false, @"Local\OpenBots.Sandbox.Acl");

        sealed class AclGrant
        {
            public string Path;
        }

        sealed class Ace
        {
            public FileSystemRights Rights;
            public InheritanceFlags Inheritance;
            public PropagationFlags Propagation;
        }

        // One DACL read and one DACL write, whatever the number of ACEs: propagation to descendants is
        // the expensive part of an ACL change, so a path is rewritten exactly once and never
        // accumulated across calls.
        static AclGrant GrantPath(string path, string sidString, Ace[] aces, bool required, bool keepOwnerAccess = false)
        {
            Trace("grant:" + path);
            if (path == null || !Directory.Exists(path))
            {
                if (required) throw new Failure("GRANT_FAILED", "An authorized path that must be granted does not exist.");
                return null;
            }
            var owned = false;
            try
            {
                try { owned = AclLock.WaitOne(TimeSpan.FromSeconds(30)); }
                catch (AbandonedMutexException) { owned = true; }
                if (!owned) throw new Failure("GRANT_TIMEOUT", "The sandbox could not be granted access to an authorized path.");
                var identifier = new SecurityIdentifier(sidString);
                var security = Directory.GetAccessControl(path);
                Trace("acl-read:" + path);
                // A machine-wide install such as Program Files already grants every AppContainer
                // read/execute, and a standard user cannot modify its DACL. When the rights this
                // grant would add are already effective, nothing is written: the container needs
                // nothing added and no permission is widened by standing still.
                if (!keepOwnerAccess && AlreadyGranted(security, identifier, aces)) return new AclGrant { Path = path };
                // The SID is derived from the execution, so a retried attempt can meet ACEs that an
                // interrupted one left behind. Clearing them first keeps the grant exactly what this
                // attempt asked for, never the union of both.
                security.RemoveAccessRuleAll(new FileSystemAccessRule(identifier, FileSystemRights.FullControl, AccessControlType.Allow));
                foreach (var ace in aces)
                    security.AddAccessRule(new FileSystemAccessRule(identifier, ace.Rights, ace.Inheritance, ace.Propagation, AccessControlType.Allow));
                // The execution's scratch tree must stay writable by the user who owns it: the launcher
                // creates the child's profile directories inside that tree after this grant, and a
                // host temp root such as C:\Windows\Temp does not guarantee an explicit owner ACE.
                // This restores only the owner's pre-existing authority; it never widens the sandbox.
                if (keepOwnerAccess)
                {
                    var owner = WindowsIdentity.GetCurrent().User;
                    if (owner != null)
                        security.AddAccessRule(new FileSystemAccessRule(owner, FileSystemRights.FullControl,
                            InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit, PropagationFlags.None, AccessControlType.Allow));
                }
                Trace("acl-write:" + path);
                try { Directory.SetAccessControl(path, security); }
                catch (UnauthorizedAccessException) { throw new Failure("GRANT_FAILED", "The sandbox could not be granted access to " + path + ": the current user cannot modify its access control list."); }
                catch (IOException error) { throw new Failure("GRANT_FAILED", "The sandbox could not be granted access to " + path + ": " + error.GetType().Name + "."); }
            }
            catch (Failure)
            {
                if (required) throw;
                return null;
            }
            catch (Exception error)
            {
                if (required) throw new Failure("GRANT_FAILED", "The sandbox could not be granted access to " + path + ": " + error.GetType().Name + ".");
                return null;
            }
            finally
            {
                if (owned) AclLock.ReleaseMutex();
            }
            return new AclGrant { Path = path };
        }

        // Effective access for the exact rights a grant would add, checked against the identity that
        // will use them. An AppContainer is a member of ALL APPLICATION PACKAGES (and of ALL
        // RESTRICTED APPLICATION PACKAGES), which is how a machine-wide toolchain is readable with no
        // ACL change at all. Rights are compared per operation, never by name: read does not imply
        // execute, and neither implies write, so a read-only root under Program Files is satisfied
        // while a writable one is still refused by the failed write that follows.
        static bool AlreadyGranted(DirectorySecurity security, SecurityIdentifier identifier, Ace[] aces)
        {
            var packages = new SecurityIdentifier("S-1-15-2-1");
            var restricted = new SecurityIdentifier("S-1-15-2-2");
            var rights = (FileSystemRights)0;
            foreach (var ace in aces) rights |= ace.Rights;
            var granted = (FileSystemRights)0;
            var denied = false;
            foreach (FileSystemAccessRule rule in security.GetAccessRules(true, true, typeof(SecurityIdentifier)))
            {
                var matches = rule.IdentityReference.Equals(identifier)
                    || rule.IdentityReference.Equals(packages)
                    || rule.IdentityReference.Equals(restricted);
                if (!matches) continue;
                // An inherit-only entry applies to descendants, not to this directory.
                if ((rule.PropagationFlags & PropagationFlags.InheritOnly) != 0) continue;
                if (rule.AccessControlType == AccessControlType.Deny)
                {
                    if ((rule.FileSystemRights & rights) != 0) denied = true;
                    continue;
                }
                granted |= rule.FileSystemRights;
            }
            return !denied && (granted & rights) == rights;
        }

        // Idempotent: a profile that is already gone is a no-op, and a profile a surviving process
        // still uses is left alone rather than forced.
        public static bool Delete(Profile profile)
        {
            if (profile == null) return false;
            return DeleteByName(profile.Name);
        }

        public static bool DeleteByName(string name)
        {
            try { return DeleteAppContainerProfile(name) == 0; }
            catch (Exception) { return false; }
        }

        // A launcher that is killed cannot clean up after itself, so any execution-scoped profile
        // older than the longest possible execution is orphaned by definition. Only names this build
        // creates are considered, and nothing in use is forced.
        public static int Sweep(int graceHours)
        {
            var packages = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Packages");
            if (!Directory.Exists(packages)) return 0;
            var removed = 0;
            var cutoff = DateTime.UtcNow.AddHours(-graceHours);
            try
            {
                foreach (var directory in Directory.GetDirectories(packages, "openbots.job.*"))
                {
                    var name = Path.GetFileName(directory);
                    if (!name.StartsWith("OpenBots.Job.", StringComparison.OrdinalIgnoreCase)) continue;
                    if (Directory.GetCreationTimeUtc(directory) > cutoff) continue;
                    if (DeleteByName(name)) removed++;
                }
            }
            catch (Exception) { }
            if (removed > 0) Trace("swept=" + removed);
            return removed;
        }

        static string ToString(IntPtr sid)
        {
            IntPtr text;
            if (!ConvertSidToStringSidW(sid, out text)) throw new Failure("PROFILE_SID_FAILED", "The AppContainer SID could not be read.");
            var value = Marshal.PtrToStringUni(text);
            LocalFree(text);
            return value;
        }

        // Streaming variant: the child keeps its own stdin, stdout and stderr, and receives exactly
        // those three inherited handles. PROC_THREAD_ATTRIBUTE_HANDLE_LIST is what makes that an
        // enforced list instead of "every inheritable handle this process happens to hold", so a
        // handle the launcher opened for its own purposes cannot reach the sandboxed worker.
        public static PROCESS_INFORMATION StartInContainerStreaming(Profile profile, string executable, List<string> arguments, string workingDirectory, IntPtr input, IntPtr output, IntPtr error)
        {
            IntPtr size = IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 2, 0, ref size);
            var list = Marshal.AllocHGlobal(size);
            if (!InitializeProcThreadAttributeList(list, 2, 0, ref size)) throw new Failure("ATTRIBUTE_LIST_FAILED", "The sandbox attribute list could not be initialized.");

            var capabilities = new SECURITY_CAPABILITIES { AppContainerSid = profile.Sid, Capabilities = IntPtr.Zero, CapabilityCount = 0, Reserved = 0 };
            var capabilityPointer = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
            Marshal.StructureToPtr(capabilities, capabilityPointer, false);
            if (!UpdateProcThreadAttribute(list, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, capabilityPointer,
                (IntPtr)Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)), IntPtr.Zero, IntPtr.Zero))
                throw new Failure("ATTRIBUTE_FAILED", "The AppContainer capability attribute could not be applied.");

            var handles = new[] { input, output, error };
            var handlePointer = Marshal.AllocHGlobal(IntPtr.Size * handles.Length);
            Marshal.Copy(handles, 0, handlePointer, handles.Length);
            if (!UpdateProcThreadAttribute(list, 0, (IntPtr)PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handlePointer,
                (IntPtr)(IntPtr.Size * handles.Length), IntPtr.Zero, IntPtr.Zero))
                throw new Failure("ATTRIBUTE_FAILED", "The inherited handle list could not be restricted.");

            var startup = new STARTUPINFOEX();
            startup.StartupInfo.cb = (uint)Marshal.SizeOf(typeof(STARTUPINFOEX));
            startup.lpAttributeList = list;
            startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
            startup.StartupInfo.hStdInput = input;
            startup.StartupInfo.hStdOutput = output;
            startup.StartupInfo.hStdError = error;

            var verbatim = IsCommandInterpreter(executable);
            var line = new StringBuilder(Quote(executable));
            foreach (var argument in arguments) line.Append(' ').Append(verbatim ? argument : Quote(argument));
            PROCESS_INFORMATION info;
            var created = CreateProcessW(null, line, IntPtr.Zero, IntPtr.Zero, true,
                EXTENDED_STARTUPINFO_PRESENT | CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT,
                IntPtr.Zero, workingDirectory, ref startup, out info);
            var code = Marshal.GetLastWin32Error();
            DeleteProcThreadAttributeList(list);
            Marshal.FreeHGlobal(list);
            Marshal.FreeHGlobal(capabilityPointer);
            Marshal.FreeHGlobal(handlePointer);
            if (!created) throw new Failure("CREATE_PROCESS_FAILED", "The sandboxed process could not be created (Win32 " + code + ").");
            return info;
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

            // A command interpreter parses its own command string: CRT-style backslash escaping would
            // reach it literally, so a quoted path such as "C:\\my dir\\file.txt" would arrive as
            // \"C:\\my dir\\file.txt\" and be rejected as a syntax error. Everything else is quoted the
            // way the C runtime expects, because that is how its argv is produced.
            var verbatim = IsCommandInterpreter(executable);
            var line = new StringBuilder(Quote(executable));
            foreach (var argument in arguments) line.Append(' ').Append(verbatim ? argument : Quote(argument));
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
        /** The executables that receive their arguments as text to interpret, not as an argv. */
        static bool IsCommandInterpreter(string executable)
        {
            // Only cmd.exe takes its arguments as raw text after /c. PowerShell's -Command argument is an
            // ordinary argv element: appending it verbatim lets PowerShell's own command-line parser eat
            // the quotes, so `$value = "hello"` runs as `$value = hello` — a different command from the
            // one that was authorised.
            var name = Path.GetFileName(executable).ToLowerInvariant();
            return name == "cmd.exe";
        }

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
