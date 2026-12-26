// Test-only console executable for the disposable runner. Compiles with Framework csc.
using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using System.Runtime.InteropServices;

public static class JointWorker {
    [DllImport("kernel32.dll")]
    static extern IntPtr VirtualAlloc(IntPtr address,UIntPtr size,uint allocation,uint protection);
    [DllImport("kernel32.dll")]
    static extern bool VirtualFree(IntPtr address,UIntPtr size,uint kind);
    public static int Main(string[] args) {
        IntPtr untouched=IntPtr.Zero;
        try {
            string path=System.Reflection.Assembly.GetExecutingAssembly().Location;
            string slot=args.Length==0?"0":"1";
            // Deliberately separate private commit from physically touched pages.
            untouched=VirtualAlloc(IntPtr.Zero,(UIntPtr)(32*1024*1024),0x3000,4);
            if(untouched==IntPtr.Zero) return 4;
            byte[] pages=new byte[16*1024*1024];
            for(int i=0;i<pages.Length;i+=4096) pages[i]=1;
            if(args.Length==0) {
                var child=new ProcessStartInfo(path,"child");
                child.UseShellExecute=false;
                child.CreateNoWindow=true;
                Process.Start(child).Dispose();
            }
            var wall=Stopwatch.StartNew();
            File.WriteAllText(path+".ready"+slot,"ready");
            while(!File.Exists(path+".go")){
                if(wall.ElapsedMilliseconds>20000) return 2;
                Thread.Sleep(20);
            }
            using(var self=Process.GetCurrentProcess()) {
                var begin=self.TotalProcessorTime;
                while((self.TotalProcessorTime-begin).TotalMilliseconds<300) {
                    if(wall.ElapsedMilliseconds>25000) return 3;
                    Thread.SpinWait(200000);
                    self.Refresh();
                }
            }
            File.WriteAllText(path+".done"+slot,"done");
            Thread.Sleep(15000);
            GC.KeepAlive(pages);
            return 0;
        } catch {return 1;}
        finally { if(untouched!=IntPtr.Zero) VirtualFree(untouched,UIntPtr.Zero,0x8000); }
    }
}
