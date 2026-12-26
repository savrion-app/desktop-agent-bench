// Standalone blank synthetic fixture. Compiled only by window-smoke.ps1.
#if !DISPOSABLE_RUNNER
#error Requires disposable runner fixture build
#endif
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Windows.Forms;

internal static class Fixture {
    static Form Blank(int x) {
        return new Form {
            StartPosition=FormStartPosition.Manual, Location=new Point(x,40),
            ClientSize=new Size(220,160), FormBorderStyle=FormBorderStyle.None
        };
    }
    [STAThread]
    static void Main() {
        string dir=AppDomain.CurrentDomain.BaseDirectory;
        string gate=Path.Combine(dir,"hosted-smoke-only");
        if(!File.Exists(gate) || !Environment.UserInteractive) return;
        File.Delete(gate);
        using(var log=new BinaryWriter(File.Open(Path.Combine(dir,"ticks.bin"),FileMode.CreateNew,FileAccess.Write,FileShare.Read)))
        using(var splash=Blank(-25000))
        using(var main=Blank(40))
        using(var timer=new Timer()) {
            IntPtr hidden=splash.Handle;
            int stage=0;
            timer.Interval=700;
            timer.Tick+=delegate {
                switch(++stage) {
                    case 1: splash.Show(); break;
                    case 2: splash.WindowState=FormWindowState.Minimized; break;
                    case 3:
                        log.Write(Stopwatch.GetTimestamp()); log.Flush();
                        splash.Location=new Point(40,40);
                        splash.WindowState=FormWindowState.Normal;
                        splash.Location=new Point(40,40);
                        break;
                    case 4:
                        log.Write(Stopwatch.GetTimestamp()); log.Flush();
                        main.Show();
                        splash.Hide();
                        break;
                    case 11: Application.ExitThread(); break;
                }
            };
            timer.Start();
            Application.Run();
        }
    }
}
