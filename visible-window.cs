// Append after windows-fast.cs and job-launch.cs in x64 PowerShell 7.
namespace SavrionTrial {
    public sealed partial class JobSource {
        internal long WindowBirth(uint pid) {
            using var h = OpenProcess(0x101000,false,pid);
            if (h.IsInvalid) throw new InvalidOperationException();
            var ptr = h.DangerousGetHandle();
            Check(ptr);
            if (GetProcessId(ptr)!=pid || !GetProcessTimes(ptr,out long birth,out _,out _,out _) ||
                birth<=0 || (pid==Root && birth!=RootBirth)) throw new InvalidOperationException();
            Check(ptr);
            return birth;
        }
    }

    public sealed class RootMilestones {
        public double? ToolMs, OwnedMs, ChildMs, FirstCandidateHiddenMs;
        public double? AnyMs, VisibleMs, NotMinimizedMs, TopLevelMs, UncloakedMs, NonemptyMs, OffscreenMs, OnscreenMs;
        internal void Visit(WindowInfo w, double ms) {
            AnyMs??=ms;
            if(!w.Visible) return;
            VisibleMs??=ms;
            if(w.Iconic) return;
            NotMinimizedMs??=ms;
            if(w.Tool) ToolMs??=ms;
            if(w.Owned) OwnedMs??=ms;
            if(w.Child) ChildMs??=ms;
            if(w.Child || w.Owned || w.Tool) return;
            TopLevelMs??=ms;
            if(w.Cloaked) return;
            UncloakedMs??=ms;
            if(w.X1==w.X2 || w.Y1==w.Y2) return;
            NonemptyMs??=ms;
            if(w.Monitor) OnscreenMs??=ms;
            else OffscreenMs??=ms;
        }
    }

    public sealed class WindowReport {
        public RootMilestones Milestones=new();
        public string Schema => "root-window-v1";
        public string FirstPaint => "unmeasured";
        public string InputReadiness => "unmeasured";
        public bool Comparable => false;
        public string Outcome {get; internal set;} = "pending";
        public double? FirstStartMs, FirstObservedMs, NegativeStartMs, NegativeEndMs;
        public double? PersistentStartMs, ConfirmedMs, FollowUpMs;
        public double MaxGapMs, MaxScanMs, LastEndMs;
        public int Scans, Skipped, Unknown, Ambiguous;
        public bool FirstScanPositive, EarlierUncertain, ChildEligible, Replaced, Interrupted, Cutoff;
        public bool? InitialContinuousAtFollowUp;
    }

    internal struct WindowInfo {
        internal long Key;
        internal uint Pid;
        internal bool Child, Owned, Tool, Visible, Iconic, Cloaked, Monitor;
        internal int X1,Y1,X2,Y2;
        internal bool Eligible => !Child && !Owned && !Tool && Visible && !Iconic && !Cloaked &&
            Monitor && X1!=X2 && Y1!=Y2;
    }

    internal sealed class WindowTrace {
        internal const int Period=20, GapLimit=60, Deadline=30000;
        internal readonly WindowReport R = new WindowReport();
        readonly uint root;
        long first, current;
        internal long FirstKey => first;
        double previousStart, streakStart;
        internal WindowTrace(uint pid) {
            if(pid==0) throw new ArgumentException();
            root=pid;
        }
        // A prior hidden sighting is evidence about a numeric handle only.
        // A handle can be recycled, including inside the same process.
        readonly Dictionary<long,double> hidden=new();
        internal bool Sample(double begin,double end,List<WindowInfo> windows) {
            if(!double.IsFinite(begin) || !double.IsFinite(end) || begin<R.LastEndMs ||
                end<begin || R.Outcome!="pending") throw new ArgumentException();
            double gap=R.Scans==0 ? 0 : begin-previousStart;
            R.MaxGapMs=Math.Max(R.MaxGapMs,gap);
            R.MaxScanMs=Math.Max(R.MaxScanMs,end-begin);
            R.LastEndMs=end;
            previousStart=begin;
            R.Scans++;
            if (end>Deadline) return Finish(true);
            bool broken=gap>GapLimit || end-begin>GapLimit;
            long sole=0;
            int count=0;
            if(windows==null) R.Unknown++;
            else {
                foreach(var w in windows) {
                    if(w.Pid==root) R.Milestones.Visit(w,end);
                    if(first==0 && w.Pid==root && !w.Visible) hidden.TryAdd(w.Key,end);
                    if(!w.Eligible) continue;
                    if(w.Pid!=root) { R.ChildEligible=true; continue; }
                    count++;
                    sole=w.Key;
                }
                if(count>1) R.Ambiguous++;
            }
            if(first==0) {
                if(windows==null || count>1 || broken) R.EarlierUncertain=true;
                else if(count==0) { R.NegativeStartMs=begin; R.NegativeEndMs=end; }
            }
            if(first!=0 && (broken || count!=1 || sole!=current)) R.Interrupted=true;
            if(broken || count!=1) current=0;
            if(count==1) {
                if(first==0) {
                    first=sole;
                    if(hidden.TryGetValue(sole,out var seen)) R.Milestones.FirstCandidateHiddenMs=seen;
                    hidden.Clear();
                    R.FirstStartMs=begin;
                    R.FirstObservedMs=end;
                    R.FirstScanPositive=R.Scans==1;
                }
                if(sole!=first) R.Replaced=true;
                if(current!=sole) { current=sole; streakStart=end; }
                if(end-streakStart>=500 && R.ConfirmedMs==null) {
                    R.PersistentStartMs=streakStart;
                    R.ConfirmedMs=end;
                }
            }
            if(first!=0 && end>=R.FirstObservedMs.Value+2000) {
                R.FollowUpMs=end;
                R.InitialContinuousAtFollowUp=!R.Interrupted;
                return Finish(false);
            }
            return end>=Deadline && Finish(true);
        }
        internal bool Finish(bool cutoff) {
            R.Cutoff=cutoff;
            R.Outcome=first!=0 ? "observed" : R.Unknown>0 ? "indeterminate" :
                R.Ambiguous>0 ? "ambiguous" : R.ChildEligible ? "child-only" : "timeout";
            return true;
        }
    }

    public static partial class WindowObserver {
        [StructLayout(LayoutKind.Sequential)] struct Point { internal int X,Y; }
        [StructLayout(LayoutKind.Sequential)] struct Rect { internal int L,T,R,B; }
        internal delegate bool Visit(IntPtr hwnd,IntPtr data);
        [DllImport("user32")] static extern bool EnumWindows(Visit callback,IntPtr data);
        [DllImport("user32")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
        [DllImport("user32")] static extern IntPtr GetWindow(IntPtr h,uint command);
        [DllImport("user32",ExactSpelling=true,SetLastError=true)] static extern IntPtr GetWindowLongPtrW(IntPtr h,int index);
        [DllImport("user32")] static extern bool IsIconic(IntPtr h);
        [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h);
        [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr h,uint key,out uint value,uint length);
        [DllImport("user32")] static extern bool GetClientRect(IntPtr h,out Rect r);
        [DllImport("user32")] static extern bool ClientToScreen(IntPtr h,ref Point p);
        [DllImport("user32")] static extern IntPtr MonitorFromRect(ref Rect r,uint flags);
        [DllImport("user32")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);

        static long Style(IntPtr h,int index) {
            long bits=GetWindowLongPtrW(h,index).ToInt64();
            if(bits==0 && Marshal.GetLastWin32Error()!=0) throw new InvalidOperationException();
            return bits;
        }
        static WindowInfo Inspect(IntPtr h,uint pid) {
            var w=new WindowInfo { Key=h.ToInt64(),Pid=pid,Visible=IsWindowVisible(h),Iconic=IsIconic(h) };
            if(!w.Visible || w.Iconic) return w;
            w.Child=(Style(h,-16)&0x40000000)!=0;
            w.Tool=(Style(h,-20)&0x80)!=0;
            w.Owned=GetWindow(h,4)!=IntPtr.Zero;
            if(w.Child || w.Tool || w.Owned) return w;
            if(DwmGetWindowAttribute(h,14,out uint cloak,4)!=0 || !GetClientRect(h,out Rect r))
                throw new InvalidOperationException();
            w.Cloaked=cloak!=0;
            var a=new Point { X=r.L,Y=r.T };
            var b=new Point { X=r.R,Y=r.B };
            if(!ClientToScreen(h,ref a) || !ClientToScreen(h,ref b)) throw new InvalidOperationException();
            w.X1=a.X; w.Y1=a.Y; w.X2=b.X; w.Y2=b.Y;
            r=new Rect { L=Math.Min(a.X,b.X),T=Math.Min(a.Y,b.Y),R=Math.Max(a.X,b.X),B=Math.Max(a.Y,b.Y) };
            w.Monitor=MonitorFromRect(ref r,0)!=IntPtr.Zero;
            return w;
        }
        internal static List<WindowInfo> Scan(uint root,long birth,HashSet<uint> ids,Func<uint,long> check,
            Func<Visit,bool> enumerate,Func<IntPtr,uint> owner,Func<IntPtr,uint,WindowInfo> inspect) {
            if(!ids.Contains(root) || check(root)!=birth) throw new InvalidOperationException();
            var result=new List<WindowInfo>();
            var known=new Dictionary<IntPtr,long>();
            bool failed=false;
            bool ok=enumerate((h,unused)=>{
                try {
                    uint pid=owner(h);
                    if(!ids.Contains(pid)) return true;
                    long born=check(pid);
                    if(born<=0 || (pid==root && born!=birth)) throw new InvalidOperationException();
                    known.Add(h,born);
                    result.Add(inspect(h,pid));
                    return true;
                } catch { failed=true; return false; }
            });
            if(failed || !ok) throw new InvalidOperationException();
            foreach(var w in result) {
                var h=new IntPtr(w.Key);
                if(owner(h)!=w.Pid || check(w.Pid)!=known[h]) throw new InvalidOperationException();
            }
            if(check(root)!=birth) throw new InvalidOperationException();
            return result;
        }
        static List<WindowInfo> Native(JobSource source) =>
            Scan(source.Root,source.RootBirth,new HashSet<uint>(source.Members().Ids),source.WindowBirth,
                visit=>EnumWindows(visit,IntPtr.Zero),
                h=>GetWindowThreadProcessId(h,out uint pid)==0 ? 0 : pid,Inspect);

        public static void RequireHosted() {
            string Env(string name)=>Environment.GetEnvironmentVariable(name);
            if(!OperatingSystem.IsWindows() || IntPtr.Size!=8 || !Environment.UserInteractive ||
                Env("GITHUB_ACTIONS")!="true" || Env("GITHUB_EVENT_NAME")!="workflow_dispatch" ||
                Env("GITHUB_REPOSITORY")!="savrion-app/desktop-agent-bench" || Env("GITHUB_REF")!="refs/heads/main" ||
                Env("RUNNER_ENVIRONMENT")!="github-hosted" || Env("WINDOW_OBSERVER_DISPOSABLE")!="1")
                throw new InvalidOperationException("Disposable hosted workflow required.");
        }
        public static WindowReport Observe(Launch launch) => ObserveCore(launch,out _);
        static WindowReport ObserveCore(Launch launch,out long firstKey,bool fresh=false,Stopwatch activation=null) {
            RequireHosted();
            var trace=new WindowTrace(launch.Source.Root);
            var clock=activation ?? (fresh ? Stopwatch.StartNew() : launch.Clock);
            var prior=SetThreadDpiAwarenessContext(new IntPtr(-4));
            if(prior==IntPtr.Zero) throw new InvalidOperationException();
            try {
                double next=clock.Elapsed.TotalMilliseconds;
                for(;;) {
                    double begin=clock.Elapsed.TotalMilliseconds;
                    if(begin>=WindowTrace.Deadline) { trace.Finish(true); break; }
                    if(begin<next) { Thread.Sleep((int)Math.Ceiling(next-begin)); continue; }
                    while(next+WindowTrace.Period<=begin) { next+=WindowTrace.Period; trace.R.Skipped++; }
                    next+=WindowTrace.Period;
                    List<WindowInfo> samples=null;
                    try { samples=Native(launch.Source); }
                    catch(InvalidOperationException) { }
                    if(launch.Root.HasExited) { trace.R.Outcome="root-exited"; break; }
                    if(trace.Sample(begin,clock.Elapsed.TotalMilliseconds,samples)) break;
                }
                firstKey=trace.FirstKey;
                return trace.R;
            } finally {
                if(SetThreadDpiAwarenessContext(prior)==IntPtr.Zero) throw new InvalidOperationException();
                GC.KeepAlive(launch);
            }
        }
    }
}
