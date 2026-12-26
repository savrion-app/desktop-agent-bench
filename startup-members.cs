// Read surviving processes only after the visibility observation has ended.
namespace SavrionTrial {
    public sealed partial class JobSource {
        internal static object BirthSummary(ISource source, Func<uint,CpuGroup> classify) {
            var start=source.Members();
            var active=new HashSet<uint>(start.Ids);
            if(!active.Contains(source.Root) || active.Contains(0) || active.Count!=start.Ids.Length ||
               start.Ever<active.Count || source.RootBirth<=0) throw new InvalidOperationException();
            var groups=new SortedDictionary<string,List<double>>();
            foreach(uint id in active) {
                long born=source.Read(id).Born;
                if(born<source.RootBirth || (id==source.Root && born!=source.RootBirth))
                    throw new InvalidOperationException();
                if(id==source.Root) continue;
                string group=classify(id).ToString();
                if(!groups.ContainsKey(group)) groups.Add(group,new List<double>());
                groups[group].Add((born-source.RootBirth)/10000.0);
            }
            var end=source.Members();
            if(end.Ever!=start.Ever || end.Ids.Length!=active.Count || !active.SetEquals(end.Ids))
                throw new InvalidOperationException();
            foreach(var list in groups.Values) list.Sort();
            return new { active=active.Count, exited=start.Ever-active.Count, survivorBirthOffsetsMs=groups };
        }
        public object StartupMembers(string rootPath) =>
            BirthSummary(this,id=>ImageGroup(id,rootPath));
    }
}
