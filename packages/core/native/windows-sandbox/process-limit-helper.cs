// Helper that runs inside the AppContainer and reports whether Windows refuses a process
// creation beyond the Job Object active-process limit.
//   limit <held> <unused> <resultPath>  spawn <held> long-lived children, then try one more
//   recover <short> <resultPath>        spawn short-lived children, wait, then try one more
//   hold <milliseconds>                 child mode
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Text;

public static class LimitHelper
{
    public static int Main(string[] args)
    {
        var self = Process.GetCurrentProcess().MainModule.FileName;
        if (args.Length >= 2 && args[0] == "hold")
        {
            System.Threading.Thread.Sleep(int.Parse(args[1]));
            return 0;
        }
        if (args.Length >= 4 && args[0] == "limit")
        {
            var lines = new StringBuilder();
            var held = 0;
            for (var index = 0; index < int.Parse(args[1]); index++)
            {
                var child = Spawn(self, "hold 20000");
                if (child == null) break;
                held++;
            }
            lines.Append("held=").Append(held);
            lines.Append(" extra=").Append(TrySpawn(self));
            File.WriteAllText(args[3], lines.ToString());
            return 0;
        }
        if (args.Length >= 3 && args[0] == "recover")
        {
            var lines = new StringBuilder();
            var shortLived = 0;
            for (var index = 0; index < int.Parse(args[1]); index++)
                if (Spawn(self, "hold 400") != null) shortLived++;
            lines.Append("short=").Append(shortLived);
            System.Threading.Thread.Sleep(1500);
            lines.Append(" afterExit=").Append(TrySpawn(self));
            File.WriteAllText(args[2], lines.ToString());
            return 0;
        }
        return 2;
    }

    static Process Spawn(string self, string arguments)
    {
        try
        {
            var start = new ProcessStartInfo(self, arguments);
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            return Process.Start(start);
        }
        catch (Win32Exception)
        {
            return null;
        }
    }

    static string TrySpawn(string self)
    {
        try
        {
            var start = new ProcessStartInfo(self, "hold 20000");
            start.UseShellExecute = false;
            start.CreateNoWindow = true;
            var process = Process.Start(start);
            return "OK:" + process.Id;
        }
        catch (Win32Exception error)
        {
            return "DENIED:" + error.NativeErrorCode;
        }
        catch (Exception error)
        {
            return "ERROR:" + error.GetType().Name;
        }
    }
}
