# Only sourced by the two hosted helpers, inside their verified draft phase.
if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
   $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
   $env:GITHUB_REF -cne 'refs/heads/main' -or $env:DRAFT_KEY -cne '1' -or $env:DRAFT_TIME -cne '1' -or
   [Environment]::OSVersion.Version.Build -ne 26100 -or [IntPtr]::Size -ne 8 -or $ReadOnly){throw 'mode'}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SingleMarker {
    [StructLayout(LayoutKind.Explicit, Size=40)]
    struct Input {
        [FieldOffset(0)] public uint type;
        [FieldOffset(10)] public ushort scan;
        [FieldOffset(12)] public uint flags;
    }
    [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] inputs,int size);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
    [DllImport("imm32.dll")] static extern bool ImmIsIME(IntPtr layout);
    static bool attempted;
    public static int Once(IntPtr hwnd,uint owner) {
        if(attempted || IntPtr.Size!=8 || hwnd==IntPtr.Zero) return 1;
        attempted=true;
        var pair=new Input[]{new Input{type=1,scan=120,flags=4},new Input{type=1,scan=120,flags=6}};
        uint pid;
        var thread=GetWindowThreadProcessId(hwnd,out pid);
        if(thread==0 || pid!=owner) return 2;
        var layout=GetKeyboardLayout(thread);
        if(layout==IntPtr.Zero || ImmIsIME(layout)) return 3;
        foreach(var k in new int[]{1,2,4,5,6,13,16,17,18,91,92,160,161,162,163,164,165})
            if(GetAsyncKeyState(k)<0) return 4;
        if(GetLastActivePopup(hwnd)!=hwnd || GetForegroundWindow()!=hwnd) return 5;
        return SendInput(2,pair,Marshal.SizeOf(typeof(Input))) == 2 ? 0 : 6;
    }
}
'@
$stamp.key={
    param($field)
    $stageKey=0
    try{
    $scratch=$env:T3_MARKER -ceq '1'
    $value=$field.Pattern.Current.Value
    if($scratch){
        $text=$field.Text.DocumentRange.GetText(8)
        if($value -cnotin @('',"`r","`n","`r`n") -or $text -cnotin @('',"`r","`n","`r`n")){throw 'nonempty'}
    }elseif(!$value.Equals('')){throw 'nonempty'}
    if($field.Pattern.Current.IsReadOnly -or (Read-DraftFocus $field.Editor $Window $Owner) -cne 'F'){throw 'route'}
    $stamp.start=[Diagnostics.Stopwatch]::GetTimestamp()
    $stageKey=1
    $dispatchResult=[SingleMarker]::Once([IntPtr]$Window,$Owner)
    if($dispatchResult -ne 0){exit (6000+$dispatchResult)}
    $stageKey=2
    $hz=[Diagnostics.Stopwatch]::Frequency
    do{
        $v=$field.Pattern.Current.Value
        $ok=$v.Equals('x') -or $v.Equals('x'+$value)
        if(!$ok -and !$v.Equals($value)){throw 'unexpected'}
        if($scratch){
            $t=$field.Text.DocumentRange.GetText(8)
            $ready=$t.Equals('x') -or $t.Equals('x'+$text)
            if(!$ready -and !$t.Equals($text)){throw 'unexpected'}
            $ok=$ok -and $ready
        }
        $now=[Diagnostics.Stopwatch]::GetTimestamp()
        if(($now-$stamp.start)/$hz -gt 2){throw 'miss'}
        if((Read-DraftFocus $field.Editor $Window $Owner) -cne 'F'){throw 'route'}
        if($ok){$stamp.seen=$now;return}
        [Threading.Thread]::Sleep(10)
    }while($true)
    }catch{
        $failure=[Array]::IndexOf(@('nonempty','route','unexpected','miss'),$_.Exception.Message)
        if($failure -ge 0){exit (6010+$failure)}
        exit (6020+$stageKey)
    }
}
