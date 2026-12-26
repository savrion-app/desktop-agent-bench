// Append to the adapted observer in one assembly. Never accepts arbitrary PID or HWND via the public API.
namespace SavrionTrial {
    public sealed class CloseReport {
        public WindowReport Trial { get; internal set; }
        public WindowReport Recheck { get; internal set; }
        public double? RecheckStartMs { get; internal set; }
        public string Outcome { get; internal set; }
        public bool Drained => Outcome=="drained";
    }

    public sealed partial class JobSource {
        internal void VerifyWindowRoot(SafeProcessHandle root) {
            var h=root.DangerousGetHandle();
            Check(h);
            if(GetProcessId(h)!=Root || !GetProcessTimes(h,out long born,out _,out _,out _) ||
                born!=RootBirth || born<=0) throw new InvalidOperationException();
            GC.KeepAlive(root);
        }
    }

    public static partial class WindowObserver {
        [DllImport("user32",ExactSpelling=true)]
        static extern bool PostMessageW(IntPtr hwnd,uint msg,IntPtr wp,IntPtr lp);
        static readonly System.Runtime.CompilerServices.ConditionalWeakTable<Launch,object> used=new();

        internal static bool SoleTarget(List<WindowInfo> windows,uint pid,long key) {
            if(windows==null || pid==0 || key<=65535) return false;
            int count=0;
            foreach(var w in windows) {
                if(!w.Eligible) continue;
                if(w.Pid!=pid || w.Key!=key) return false;
                count++;
            }
            return count==1;
        }

        // Values are process exit codes. A null result means the original root is still running.
        internal static string CloseOnce(WindowReport r,long key,Func<bool> request,
            Func<int?> exit,Func<Roster> members,Func<long> now,Action pause) {
            if(key<=65535 || r.Outcome!="observed" || r.Cutoff || r.ConfirmedMs==null ||
                r.InitialContinuousAtFollowUp!=true || r.Replaced || r.Interrupted ||
                r.Ambiguous!=0 || r.ChildEligible || r.FollowUpMs==null) return "ineligible";
            if(!request()) return "close-refused";
            long start=now(),emptySince=-1;
            uint ever=0;
            while(now()-start<10000) {
                int? code=exit();
                if(code!=null) {
                    if(code!=0) return "abnormal-exit";
                    var roster=members();
                    long time=now();
                    if(time-start>=10000) break;
                    if(roster.Ever==0) return "invalid-job";
                    if(roster.Ids.Length==0) {
                        if(emptySince<0) { emptySince=time; ever=roster.Ever; }
                        else if(ever!=roster.Ever) return "job-changed";
                        else if(time-emptySince>=250) return "drained";
                    } else if(emptySince>=0) return "job-changed";
                } else if(emptySince>=0) return "job-changed";
                pause();
            }
            return "incomplete";
        }

        internal static bool VerifiedPost(uint root,Func<(uint thread,uint pid)> identity,Func<bool> eligible,
            Action verifyRoot,Func<bool> post) {
            var before=identity();
            if(before.thread==0 || before.pid!=root || !eligible()) return false;
            verifyRoot();
            return identity()==before && post();
        }

        static bool RequestClose(Launch app, SafeProcessHandle handle,long key) {
            var old=SetThreadDpiAwarenessContext(new IntPtr(-4));
            if(old==IntPtr.Zero) return false;
            try {
                var job=app.Source;
                if(!SoleTarget(Native(job),job.Root,key)) return false;
                var h=new IntPtr(key);
                return VerifiedPost(job.Root,()=>(GetWindowThreadProcessId(h,out uint pid),pid),
                    ()=>Inspect(h,job.Root).Eligible,()=>job.VerifyWindowRoot(handle),
                    ()=>PostMessageW(h,0x0010,IntPtr.Zero,IntPtr.Zero));
            } finally {
                if(SetThreadDpiAwarenessContext(old)==IntPtr.Zero) throw new InvalidOperationException();
            }
        }

        internal static bool Matches(WindowReport first,long original,WindowReport later,long current) =>
            first.Outcome=="observed" && !first.Cutoff && first.ConfirmedMs!=null &&
            !first.Replaced && first.Ambiguous==0 && !first.ChildEligible &&
            original>65535 && original==current && later.FirstScanPositive && !later.EarlierUncertain;

        public static CloseReport ObserveThenClose(Launch app,bool settled=false) {
            RequireHosted();
            if(Environment.GetEnvironmentVariable("WINDOW_RELAUNCH_DISPOSABLE")!="1" ||
                app==null || !app.Clock.IsRunning) throw new InvalidOperationException();
            used.Add(app,new object());
            var result=new CloseReport { Outcome="unverified" };
            try {
                // Pin the original Process object to a live, verified handle before sampling.
                var handle=app.Root.SafeHandle;
                app.Source.VerifyWindowRoot(handle);
                result.Trial=ObserveCore(app,out long key);
                if(settled) {
                    while(app.Clock.ElapsedMilliseconds<30000) {
                        if(app.Root.HasExited) return result;
                        Thread.Sleep(50);
                    }
                    app.Source.VerifyWindowRoot(handle);
                    result.RecheckStartMs=app.Clock.Elapsed.TotalMilliseconds;
                    result.Recheck=ObserveCore(app,out long current,true);
                    if(!Matches(result.Trial,key,result.Recheck,current)) {
                        result.Outcome="ineligible";
                        return result;
                    }
                }
                result.Outcome=CloseOnce(result.Recheck??result.Trial,key,()=>RequestClose(app,handle,key),
                    ()=>app.Root.HasExited ? app.Root.ExitCode : (int?)null,
                    app.Source.Members,()=>app.Clock.ElapsedMilliseconds,()=>Thread.Sleep(50));
            } catch(Exception) {
                result.Outcome="unverified";
            } finally { GC.KeepAlive(app); }
            return result;
        }
    }
}
