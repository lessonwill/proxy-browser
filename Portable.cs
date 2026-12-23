using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;
[assembly: AssemblyTitle("Personal Proxy Browser")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class Portable
{
    // Windows command line quoting, including embedded quotes and trailing backslashes.
    static string Quote(string arg)
    {
        var text = new StringBuilder("\"");
        int slashes = 0;
        foreach (char ch in arg) {
            if (ch == '\\') { slashes++; continue; }
            if (ch == '"') text.Append('\\', slashes + 1);
            text.Append('\\', slashes).Append(ch);
            slashes = 0;
        }
        return text.Append('\\', slashes * 2).Append('"').ToString();
    }

    [STAThread]
    static int Main(string[] args)
    {
        bool test = Array.Exists(args, a => a.StartsWith("--self-test=", StringComparison.Ordinal));
        try {
            string dir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "App");
            if (!File.Exists(Path.Combine(dir, "portable.flag")) ||
                !File.Exists(Path.Combine(dir, @"resources\app\main.js")))
                throw new FileNotFoundException("Keep the App folder next to ProxyBrowser.exe.");
            var start = new ProcessStartInfo(Path.Combine(dir, "ProxyBrowser.exe"),
                String.Join(" ", Array.ConvertAll(args, Quote)));
            start.UseShellExecute = false;
            start.WorkingDirectory = dir;
            start.EnvironmentVariables.Remove("ELECTRON_RUN_AS_NODE");
            using (var browser = Process.Start(start)) {
                if (!test) return 0;
                browser.WaitForExit();
                return browser.ExitCode;
            }
        } catch (Exception error) {
            if (test) Console.Error.WriteLine(error.Message);
            else MessageBox.Show(error.Message, "Personal Proxy Browser", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
