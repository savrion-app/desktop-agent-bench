// Append after windows-fast.cs and job-launch.cs in the dedicated resident mode only.
namespace SavrionTrial {
    public sealed partial class JobSource {
        [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
        [DllImport("kernel32.dll")] static extern IntPtr VirtualAlloc(IntPtr address,UIntPtr bytes,uint flags,uint protect);
        [DllImport("kernel32.dll")] static extern bool VirtualFree(IntPtr address,UIntPtr bytes,uint flags);
        const long ProbeBytes=16*1024*1024;
        static (long commit,long resident) ReadSelf(byte[] buffer) {
            Array.Fill(buffer,(byte)255);
            BitConverter.GetBytes(96u).CopyTo(buffer,0);
            if (!K32GetProcessMemoryInfo(GetCurrentProcess(),buffer,96))
                throw new InvalidOperationException("EX2 self-read failed");
            long commit=BitConverter.ToInt64(buffer,72);
            if(commit<=0) throw new InvalidOperationException("Invalid EX2 commit");
            return (commit,Decode(buffer));
        }
        internal static bool Signal(long commitRise,long earlyRise,long touchRise,long releaseDrop) {
            const long tolerance=ProbeBytes/4, low=ProbeBytes-tolerance, high=ProbeBytes+tolerance;
            return commitRise>=low && commitRise<=high && earlyRise>=-tolerance && earlyRise<=tolerance &&
                touchRise>=low && touchRise<=high && releaseDrop>=low && releaseDrop<=high;
        }
        public static long[] RequireEx2() {
            if (!OperatingSystem.IsWindows() || RuntimeInformation.ProcessArchitecture!=Architecture.X64)
                throw new PlatformNotSupportedException("Windows x64 required");
            var buffer=new byte[96];
            ReadSelf(buffer);
            var baseline=ReadSelf(buffer);
            var block=VirtualAlloc(IntPtr.Zero,(UIntPtr)ProbeBytes,0x3000,4);
            if(block==IntPtr.Zero) throw new InvalidOperationException("Probe allocation failed");
            (long commit,long resident) reserved,touched;
            try {
                reserved=ReadSelf(buffer);
                for(int offset=0;offset<ProbeBytes;offset+=Environment.SystemPageSize)
                    Marshal.WriteByte(block,offset,1);
                touched=ReadSelf(buffer);
            } finally {
                if (!VirtualFree(block,UIntPtr.Zero,0x8000))
                    throw new InvalidOperationException("Probe release failed");
            }
            var released=ReadSelf(buffer);
            long commitRise=reserved.commit-baseline.commit, earlyRise=reserved.resident-baseline.resident;
            long touchRise=touched.resident-reserved.resident, releaseDrop=touched.resident-released.resident;
            if (!Signal(commitRise,earlyRise,touchRise,releaseDrop))
                throw new InvalidOperationException("EX2 touch signal inconclusive");
            return new long[]{commitRise,earlyRise,touchRise,releaseDrop};
        }
        readonly byte[] ex2 = new byte[96];
        internal long PrivateResident(uint id, long born) {
            // Read() has already acquired and verified this job member's retained handle.
            var handle = handles[id];
            var h = handle.DangerousGetHandle();
            Check(h);
            Array.Fill(ex2,(byte)255);
            BitConverter.GetBytes(96u).CopyTo(ex2,0);
            if (GetProcessId(h)!=id || !GetProcessTimes(h,out long actual,out _,out _,out _) ||
                actual!=born || !K32GetProcessMemoryInfo(h,ex2,96))
                throw new InvalidOperationException();
            Check(h);
            return Decode(ex2);
        }
        internal static long Decode(byte[] data) {
            if (data.Length!=96 || BitConverter.ToUInt32(data,0)!=96)
                throw new InvalidOperationException();
            long total=BitConverter.ToInt64(data,16), resident=BitConverter.ToInt64(data,80);
            if (resident<0 || resident>total) throw new InvalidOperationException();
            return resident;
        }
        internal void CheckClosingCounts(Roster roster) {
            // Members() reads accounting before the PID list. Bracket that list.
            if (!QueryInformationJobObject(job,1,accounting,48,out uint used) || used<48 ||
                BitConverter.ToUInt32(accounting,36)!=roster.Ever ||
                BitConverter.ToUInt32(accounting,40)!=roster.Ids.Length)
                throw new InvalidOperationException();
        }
    }

    public sealed class ResidentTrial {
        public string Failure;
        public int? FailureIndex;
        public bool Complete => Failure==null && Samples!=null;
        public List<ResidentSample> Samples;
    }
    public sealed class ResidentSample {
        public long PrivateWorkingSetBytes;
        public int ActiveProcesses;
        public double ElapsedMs, ScanMs;
    }
    public sealed class ResidentObserver : ISource {
        readonly ISource source;
        readonly Func<uint,long,long> read;
        readonly Action<Roster> close;
        readonly List<long> totals = new();
        long bytes;
        bool scanning;
        ResidentObserver(ISource source,Func<uint,long,long> read,Action<Roster> close) {
            this.source=source; this.read=read; this.close=close;
        }
        public uint Root => source.Root;
        public long RootBirth => source.RootBirth;
        public void Dispose() {} // Launch retains ownership.
        public Roster Members() {
            var roster=source.Members();
            if (scanning) {
                close(roster);
                if (bytes<=0 || bytes>9007199254740991L) throw new InvalidOperationException();
                totals.Add(bytes);
            } else bytes=0;
            scanning=!scanning;
            return roster;
        }
        public Member Read(uint id) {
            var p=source.Read(id);
            long value=read(id,p.Born);
            if (value<0) throw new InvalidOperationException();
            bytes=checked(bytes+value);
            return p; // Leave private commit and CPU untouched.
        }
        public static ResidentTrial Observe(Launch launch,int count,int delay) {
            var source=launch.Source;
            var watch=Stopwatch.StartNew();
            return Run(source,source.PrivateResident,source.CheckClosingCounts,count,delay,
                ()=>watch.Elapsed.TotalMilliseconds,ms=>Thread.Sleep(ms));
        }
        internal static ResidentTrial Run(ISource source,Func<uint,long,long> read,
                Action<Roster> close,int count,int delay,Func<double> now,Action<int> sleep) {
            var tap=new ResidentObserver(source,read,close);
            var r=Observer.RunJob(tap,count,delay,now,sleep);
            if (!r.Eligible || tap.totals.Count!=count+1)
                return new ResidentTrial { Failure=r.Failure??"incomplete",FailureIndex=r.FailureIndex };
            // Only publish after closing roster, job counters and timing all passed.
            var samples=new List<ResidentSample>();
            for (int i=0;i<count;i++) {
                var s=r.Samples[i];
                samples.Add(new ResidentSample { PrivateWorkingSetBytes=tap.totals[i+1],
                    ActiveProcesses=s.ActiveProcesses,ElapsedMs=s.ElapsedMs,ScanMs=s.ScanMs });
            }
            return new ResidentTrial { Samples=samples };
        }
    }
}
