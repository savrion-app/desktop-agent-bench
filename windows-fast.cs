// Windows x64 only. The caller owns a dedicated job and a live launcher-returned
// root process handle. Hold both for the entire observation. No global PID scan.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32.SafeHandles;

namespace SavrionTrial {
    public struct Member {
        public long Born, Cpu, Bytes;
        public Member(long born, long cpu, long bytes) { Born = born; Cpu = cpu; Bytes = bytes; }
    }
    public sealed class Roster {
        public long JobTicks = -1;
        public uint Ever;
        public uint[] Ids;
        public Roster(uint ever, uint[] ids) { Ever = ever; Ids = ids; }
    }
    public interface ISource : IDisposable {
        uint Root { get; }
        long RootBirth { get; }
        Roster Members();
        Member Read(uint id);
    }
    public sealed partial class JobSource : ISource {
        [DllImport("kernel32.dll")] static extern bool QueryInformationJobObject(IntPtr job, int kind, [Out] byte[] data, uint length, out uint used);
        [DllImport("kernel32.dll")] static extern SafeProcessHandle OpenProcess(uint rights, bool inherit, uint id);
        [DllImport("kernel32.dll")] static extern uint GetProcessId(IntPtr handle);
        [DllImport("kernel32.dll")] static extern bool IsProcessInJob(IntPtr handle, IntPtr job, out bool member);
        [DllImport("kernel32.dll")] static extern bool GetProcessTimes(IntPtr handle, out long born, out long exit, out long kernel, out long user);
        [DllImport("kernel32.dll")] static extern bool K32GetProcessMemoryInfo(IntPtr handle, [Out] byte[] data, uint length);
        [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint timeout);
        readonly IntPtr job;
        readonly Dictionary<uint, SafeProcessHandle> handles = new Dictionary<uint, SafeProcessHandle>();
        readonly byte[] memory = new byte[80], accounting = new byte[48];
        byte[] list = new byte[128];
        bool disposed;
        public uint Root { get; private set; }
        public long RootBirth { get; private set; }
        public JobSource(IntPtr jobHandle, IntPtr rootHandle) {
            if (Environment.OSVersion.Platform != PlatformID.Win32NT || IntPtr.Size != 8 ||
                jobHandle == IntPtr.Zero || rootHandle == IntPtr.Zero) throw new InvalidOperationException();
            job = jobHandle;
            Root = GetProcessId(rootHandle);
            Check(rootHandle);
            long born, exit, k, u;
            if (Root == 0 || !GetProcessTimes(rootHandle, out born, out exit, out k, out u)) throw new InvalidOperationException();
            RootBirth = born;
        }
        void Check(IntPtr h) {
            bool inside;
            if (disposed || WaitForSingleObject(h, 0) != 258 || !IsProcessInJob(h, job, out inside) || !inside)
                throw new InvalidOperationException();
        }
        public Roster Members() {
            uint used;
            if (disposed || !QueryInformationJobObject(job, 1, accounting, 48, out used) || used < 48)
                throw new InvalidOperationException();
            uint active = BitConverter.ToUInt32(accounting, 40);
            int needed = checked(8 + 8 * (int)active);
            if (list.Length < needed) list = new byte[needed];
            if (!QueryInformationJobObject(job, 3, list, (uint)list.Length, out used) || used < needed ||
                BitConverter.ToUInt32(list, 0) != active || BitConverter.ToUInt32(list, 4) != active)
                throw new InvalidOperationException();
            var ids = new uint[active];
            for (int i = 0; i < ids.Length; i++) ids[i] = checked((uint)BitConverter.ToUInt64(list, 8 + i * 8));
            return new Roster(BitConverter.ToUInt32(accounting, 36), ids) {
                JobTicks=checked(BitConverter.ToInt64(accounting,0)+BitConverter.ToInt64(accounting,8))
            };
        }
        public Member Read(uint id) {
            SafeProcessHandle owned;
            if (disposed) throw new InvalidOperationException();
            if (!handles.TryGetValue(id, out owned)) {
                owned = OpenProcess(0x00100410, false, id); // synchronize, query, VM read for memory counters
                if (owned.IsInvalid) { owned.Dispose(); throw new InvalidOperationException(); }
                handles.Add(id, owned);
            }
            IntPtr h = owned.DangerousGetHandle();
            Check(h);
            long born, exit, kernel, user;
            if (GetProcessId(h) != id || !GetProcessTimes(h, out born, out exit, out kernel, out user) ||
                !K32GetProcessMemoryInfo(h, memory, 80) || BitConverter.ToUInt32(memory, 0) != 80)
                throw new InvalidOperationException();
            Check(h);
            return new Member(born, checked(kernel + user), BitConverter.ToInt64(memory, 72));
        }
        [DllImport("kernel32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
        static extern bool QueryFullProcessImageNameW(SafeProcessHandle h,uint flags,System.Text.StringBuilder path,ref uint length);
        public int[] ControlCounts(string runtime) {
            var counts=new int[3];
            var host=System.IO.Path.Combine(Environment.SystemDirectory,"conhost.exe");
            foreach(uint id in Members().Ids) {
                Read(id);
                var name=new System.Text.StringBuilder(32768);
                uint length=(uint)name.Capacity;
                if(!QueryFullProcessImageNameW(handles[id],0,name,ref length)) throw new InvalidOperationException();
                var path=name.ToString();
                counts[String.Equals(path,runtime,StringComparison.OrdinalIgnoreCase)?0:
                    String.Equals(path,host,StringComparison.OrdinalIgnoreCase)?1:2]++;
            }
            return counts;
        }
        public void Dispose() {
            disposed = true;
            foreach (var h in handles.Values) h.Dispose();
            handles.Clear();
        }
    }

    public sealed class Interval {
        public int ActiveProcesses;
        public uint NewProcesses;
        public double ElapsedMs, ScanMs, CpuMs;
        public long PrivateCommittedBytes;
    }
    public sealed class Result {
        public int Processes, RequestedIntervals, IntervalMs;
        public double BaselineScanMs;
        public readonly List<Interval> Samples = new List<Interval>();
        public string Failure;
        public int? FailureIndex;
        public double? CpuPercentOneCore;
        public long? MaxPrivateCommittedBytes;
        public bool Eligible { get { return Failure == null && Samples.Count == RequestedIntervals; } }
    }
    public static class Observer {
        sealed class Invalid : Exception { public Invalid(string kind) : base(kind) {} }
        static void Validate(Roster r, Roster initial, uint root) {
            if (r == null || r.Ids == null || r.Ids.Length == 0 || r.Ever < r.Ids.Length)
                throw new Invalid("membership");
            var ids = new HashSet<uint>(r.Ids);
            if (!ids.Contains(root) || ids.Contains(0) || ids.Count != r.Ids.Length ||
                r.Ever != initial.Ever || !ids.SetEquals(initial.Ids)) throw new Invalid("membership");
        }
        // Does not take ownership of source, job or launcher handles.
        public static Result Observe(ISource source, int count, int delay) {
            var watch = Stopwatch.StartNew();
            return Run(source, count, delay, () => watch.Elapsed.TotalMilliseconds, ms => Thread.Sleep(ms));
        }
        public static Result Run(ISource source, int count, int delay, Func<double> now, Action<int> sleep) {
            return Measure(source,count,delay,now,sleep,false);
        }
        public static Result ObserveJob(JobSource source,int count,int delay) {
            var watch=Stopwatch.StartNew();
            return RunJob(source,count,delay,()=>watch.Elapsed.TotalMilliseconds,ms=>Thread.Sleep(ms));
        }
        public static Result RunJob(ISource source,int count,int delay,Func<double> now,Action<int> sleep) {
            return Measure(source,count,delay,now,sleep,true);
        }
        static Result Measure(ISource source,int count,int delay,Func<double> now,Action<int> sleep,bool job) {
            var report = new Result { RequestedIntervals = count, IntervalMs = delay };
            int i = 0;
            try {
                if (count < 1 || delay < 1) throw new Invalid("arguments");
                var previous = new Dictionary<uint, Member>();
                Roster first = null;
                double origin = now(), last = 0, cpu = 0, elapsed = 0;
                long max = 0;
                long lastJobClose = 0;
                for (i = 0; i <= count; i++) {
                    double due = i * (double)delay;
                    double left = due - (now() - origin);
                    if (left > 0) sleep(checked((int)Math.Ceiling(left)));
                    double start = now() - origin;
                    var roster = source.Members();
                    first = first ?? roster;
                    Validate(roster, job ? roster : first, source.Root);
                    if(i==0) report.Processes = first.Ids.Length;
                    long ticks = 0, bytes = 0;
                    uint added=0;
                    if(job) {
                        if(roster.JobTicks<lastJobClose || roster.Ever<first.Ever)
                            throw new Invalid("counters");
                        ticks=roster.JobTicks-first.JobTicks;
                        added=roster.Ever-first.Ever;
                        var incoming=new HashSet<uint>(roster.Ids);
                        incoming.ExceptWith(first.Ids);
                        if(incoming.Count>added) throw new Invalid("membership");
                        first=roster;
                    }
                    foreach (uint id in roster.Ids) {
                        Member p = source.Read(id);
                        if (p.Born <= 0 || p.Cpu < 0 || p.Bytes < 0) throw new Invalid("counters");
                        if ((id == source.Root && source.RootBirth != p.Born) ||
                            (previous.ContainsKey(id) && p.Born != previous[id].Born)) throw new Invalid("identity");
                        if (!job && i > 0) {
                            if (p.Cpu < previous[id].Cpu) throw new Invalid("counters");
                            ticks = checked(ticks + p.Cpu - previous[id].Cpu);
                        }
                        bytes = checked(bytes + p.Bytes);
                        previous[id] = p;
                    }
                    var endRoster=source.Members();
                    Validate(endRoster, first, source.Root);
                    if(job && endRoster.JobTicks<roster.JobTicks) throw new Invalid("counters");
                    // Validate every read in order, while measuring CPU from opening reads only.
                    if(job) lastJobClose=endRoster.JobTicks;
                    double end = now() - origin;
                    if (!(end >= start && start >= due && end <= due + delay)) throw new Invalid("timing");
                    if (i == 0) report.BaselineScanMs = end - start;
                    else {
                        double duration = start - last;
                        if (!(duration > 0)) throw new Invalid("timing");
                        report.Samples.Add(new Interval { ElapsedMs = duration, ScanMs = end - start,
                            ActiveProcesses=roster.Ids.Length,NewProcesses=added,
                            CpuMs = ticks / 10000.0, PrivateCommittedBytes = bytes });
                        cpu += ticks / 10000.0;
                        elapsed += duration;
                        max = Math.Max(max, bytes);
                    }
                    last = start;
                }
                report.CpuPercentOneCore = 100 * cpu / elapsed;
                report.MaxPrivateCommittedBytes = max;
            } catch (Exception e) {
                report.FailureIndex = i;
                report.Failure = e is Invalid ? e.Message : "read";
            }
            return report;
        }
    }
}
