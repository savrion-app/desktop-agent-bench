// Append after windows-fast.cs. Diagnostic-only, same observations as RunJob.
namespace SavrionTrial {
    public enum CpuGroup { SameImage, WebView, Engine, ConsoleHost, Other }

    public sealed class CpuSplit {
        public long StartOpen, StartClose, EndOpen, EndClose;
        public decimal Root, SameImage, WebView, Engine, ConsoleHost, Other;
        public long Job => EndOpen - StartOpen;
        public decimal Residual => Job - Root - SameImage - WebView - Engine - ConsoleHost - Other;
    }

    public sealed class CpuDiagnostic {
        public Result Observation;
        public readonly List<CpuSplit> Intervals = new List<CpuSplit>();
        public string Failure;
        public int? FailureIndex;
        public bool Complete => Observation.Eligible && Failure == null &&
            Intervals.Count == Observation.RequestedIntervals;
    }

    // Private membership and image information never enter the returned result.
    public sealed class CpuAttribution : ISource {
        readonly ISource source;
        readonly Func<uint,CpuGroup> classify;
        readonly CpuDiagnostic report = new CpuDiagnostic();
        Dictionary<uint,(Member p,CpuGroup group)> previous = new();
        Dictionary<uint,(Member p,CpuGroup group)> current;
        long lastJob, endJob, job;
        int scan;
        CpuSplit split;

        CpuAttribution(ISource source, Func<uint,CpuGroup> classify) {
            this.source = source;
            this.classify = classify;
        }

        public static CpuDiagnostic Run(ISource source, Func<uint,CpuGroup> classify,
            int count, int delay, Func<double> now, Action<int> sleep) {
            var tap = new CpuAttribution(source, classify);
            var report = tap.report;
            report.Observation = Observer.RunJob(tap, count, delay, now, sleep);
            // Observer validates the closing roster and timing after Members returns.
            if (report.Intervals.Count > report.Observation.Samples.Count)
                report.Intervals.RemoveAt(report.Intervals.Count - 1);
            return report;
        }

        public uint Root => source.Root;
        public long RootBirth => source.RootBirth;
        public void Dispose() {} // caller owns the source

        void Fail(string reason) {
            if (report.Failure != null) return;
            report.Failure = reason;
            report.FailureIndex = scan;
        }

        public Roster Members() {
            var roster = source.Members();
            if (report.Failure != null || roster == null) return roster;
            if (current == null) {
                current = new();
                job = roster.JobTicks;
                if (job < endJob) Fail("counters");
                else split = new CpuSplit { StartOpen = lastJob, StartClose = endJob, EndOpen = job };
            } else {
                split.EndClose = roster.JobTicks;
                if (scan > 0) report.Intervals.Add(split);
                previous = current;
                current = null;
                endJob = roster.JobTicks;
                lastJob = job;
                scan++;
            }
            return roster;
        }

        public Member Read(uint id) {
            var p = source.Read(id);
            if (report.Failure != null) return p;
            bool matched = previous.TryGetValue(id, out var old);
            CpuGroup group;
            try {
                group = matched ? old.group : id == Root ? CpuGroup.Other : classify(id);
                if (!Enum.IsDefined(typeof(CpuGroup), group)) { Fail("classification"); return p; }
            } catch (Exception) { Fail("classification"); return p; }
            current.Add(id, (p,group));
            if (!matched) return p;
            if (p.Born != old.p.Born) { Fail("identity"); return p; }
            if (p.Cpu < old.p.Cpu) { Fail("counters"); return p; }
            long delta = p.Cpu - old.p.Cpu;
            if (id == Root) split.Root += delta;
            else switch (group) {
                case CpuGroup.SameImage: split.SameImage += delta; break;
                case CpuGroup.WebView: split.WebView += delta; break;
                case CpuGroup.Engine: split.Engine += delta; break;
                case CpuGroup.ConsoleHost: split.ConsoleHost += delta; break;
                default: split.Other += delta; break;
            }
            return p;
        }

        // Synthetic names or the verified job handle's image. Filename hints only.
        public static CpuGroup ClassifyImage(string rootPath, string path) {
            if (String.IsNullOrEmpty(path) || String.IsNullOrEmpty(rootPath))
                throw new InvalidOperationException();
            if (String.Equals(path,rootPath,StringComparison.OrdinalIgnoreCase)) return CpuGroup.SameImage;
            var name = path.Substring(path.LastIndexOf('\\') + 1);
            switch (name.ToLowerInvariant()) {
                case "msedgewebview2.exe": return CpuGroup.WebView;
                case "savrion-engine.exe": return CpuGroup.Engine;
                case "conhost.exe": return CpuGroup.ConsoleHost;
                default: return CpuGroup.Other;
            }
        }
    }
}
