#if DISPOSABLE_RUNNER
using System;
using System.IO;
using System.Diagnostics;
using System.Windows.Forms;

class CloseFixture {
    [STAThread]
    static int Main(string[] args) {
        string dir=AppDomain.CurrentDomain.BaseDirectory;
        if(!File.Exists(Path.Combine(dir,"hosted-smoke-only"))) return 5;
        string mode=File.ReadAllText(Path.Combine(dir,"scenario"));
        if(args.Length>0) {
            System.Threading.Thread.Sleep(18000);
            return 0;
        }
        var form=new Form { Width=480, Height=320, StartPosition=FormStartPosition.CenterScreen };
        var timeout=new Timer { Interval=65000 };
        timeout.Tick+=delegate { Environment.Exit(7); };
        timeout.Start();
        form.FormClosing+=delegate(object src,FormClosingEventArgs ev) {
            if(mode=="ignore" || mode=="hide") {
                ev.Cancel=true;
                if(mode=="hide") form.Hide();
            } else if(mode=="linger") {
                var info=new ProcessStartInfo(Application.ExecutablePath,"child");
                info.UseShellExecute=false;
                info.CreateNoWindow=true;
                Process.Start(info).Dispose();
            }
            File.WriteAllText(Path.Combine(dir,"requested"),mode);
        };
        Application.Run(form);
        return 0;
    }
}
#endif
