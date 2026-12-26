// Append to the adapted observer in one assembly. Never accepts arbitrary PID or HWND via the public API.
namespace SavrionTrial {
    public sealed class CloseReport {
        internal long EditedWindow;
        internal Launch EditedApp;
        public WindowReport Trial { get; internal set; }
        public WindowReport Recheck { get; internal set; }
        public double? RecheckStartMs { get; internal set; }
        internal double? RequestMs;
        public CloseState AfterTimeout { get; internal set; }
        public string Outcome { get; internal set; }
        public bool Drained => Outcome=="drained";
    }

    public sealed class CloseState {
        public bool RootRunning { get; internal set; }
        public int ActiveProcesses { get; internal set; }
        public string OriginalWindow { get; internal set; }
        public int? EligibleWindows { get; internal set; }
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

        internal static CloseState Snapshot(uint root,long key,bool running,Roster before,
                List<WindowInfo> windows,Roster after) {
            var ids=new HashSet<uint>(before.Ids);
            if(before.Ever!=after.Ever || before.Ids.Length!=after.Ids.Length ||
                ids.Count!=before.Ids.Length || ids.Count!=new HashSet<uint>(after.Ids).Count ||
                !ids.SetEquals(after.Ids) || ids.Contains(root)!=running ||
                before.Ever<ids.Count || ids.Contains(0)) throw new InvalidOperationException();
            var result=new CloseState {RootRunning=running,ActiveProcesses=ids.Count,
                OriginalWindow=running?"absent":"root-exited"};
            if(!running) return result;
            result.EligibleWindows=0;
            foreach(var w in windows) {
                if(!ids.Contains(w.Pid)) throw new InvalidOperationException();
                if(w.Eligible) result.EligibleWindows++;
                if(w.Pid==root && w.Key==key)
                    result.OriginalWindow=!w.Visible?"hidden":w.Iconic?"minimized":w.Eligible?"eligible":"excluded";
            }
            return result;
        }

        static CloseState AfterTimeout(Launch app,long key) {
            var job=app.Source;
            var before=job.Members();
            bool running=!app.Root.HasExited;
            var windows=running?Native(job):null;
            var after=job.Members();
            if(app.Root.HasExited==running) throw new InvalidOperationException();
            return Snapshot(job.Root,key,running,before,windows,after);
        }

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

        public static CloseReport ObserveThenClose(Launch app,bool settled=false) =>
            CloseSession(app,settled,false);
        internal static bool HiddenOnly(CloseState s) =>
            s!=null && s.RootRunning && s.ActiveProcesses>0 && s.EligibleWindows==0 && s.OriginalWindow=="hidden";
        public static bool CanReactivate(Launch app,CloseReport report) {
            RequireHosted();
            if(Environment.GetEnvironmentVariable("DRAFT_RETURN")!="1" ||
               report.EditedApp!=app || report.EditedWindow<=65535 || report.Outcome!="incomplete" ||
               !HiddenOnly(report.AfterTimeout) || app.Root.HasExited) return false;
            app.Source.VerifyWindowRoot(app.Root.SafeHandle);
            return HiddenOnly(AfterTimeout(app,report.EditedWindow));
        }
        internal static bool SameRestoredWindow(WindowReport result,long key,long original) =>
            original>65535 && key==original && !result.Replaced && result.Ambiguous==0 &&
            !result.ChildEligible && !result.Cutoff && result.ConfirmedMs!=null && result.Outcome=="observed";
        public static WindowReport ObserveReactivation(Launch app,CloseReport report,Launch activation) {
            RequireHosted();
            if(Environment.GetEnvironmentVariable("DRAFT_RETURN")!="1" || report.EditedApp!=app ||
               activation==null || activation==app || !activation.Clock.IsRunning ||
               !HiddenOnly(report.AfterTimeout)) throw new InvalidOperationException();
            var result=ObserveCore(app,out long key,false,activation.Clock);
            if(!SameRestoredWindow(result,key,report.EditedWindow))
                throw new InvalidOperationException();
            app.Source.VerifyWindowRoot(app.Root.SafeHandle);
            return result;
        }
        public static CloseReport CloseEditedDraft(Launch app) {
            if(Environment.GetEnvironmentVariable("DRAFT_RETURN")!="1") throw new InvalidOperationException();
            return CloseSession(app,false,true);
        }
        static CloseReport CloseSession(Launch app,bool settled,bool edited) {
            RequireHosted();
            if(Environment.GetEnvironmentVariable("WINDOW_RELAUNCH_DISPOSABLE")!="1" ||
                app==null || !app.Clock.IsRunning) throw new InvalidOperationException();
            used.Add(app,new object());
            var result=new CloseReport { Outcome="unverified" };
            try {
                // Pin the original Process object to a live, verified handle before sampling.
                var handle=app.Root.SafeHandle;
                app.Source.VerifyWindowRoot(handle);
                var expected=edited ? app.Root.MainWindowHandle.ToInt64() : 0L;
                result.Trial=ObserveCore(app,out long key,edited);
                if(edited && (expected!=key || !result.Trial.FirstScanPositive)) return result;
                if(edited){result.EditedApp=app;result.EditedWindow=key;}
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
                result.Outcome=CloseOnce(result.Recheck??result.Trial,key,()=>{
                    if(!RequestClose(app,handle,key)) return false;
                    result.RequestMs=app.Clock.Elapsed.TotalMilliseconds;
                    return true;
                },
                    ()=>app.Root.HasExited ? app.Root.ExitCode : (int?)null,
                    app.Source.Members,()=>app.Clock.ElapsedMilliseconds,()=>Thread.Sleep(50));
                if(result.Outcome=="incomplete") result.AfterTimeout=AfterTimeout(app,key);
            } catch(Exception) {
                result.Outcome="unverified";
            } finally { GC.KeepAlive(app); }
            return result;
        }
    }
}
