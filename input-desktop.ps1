param([switch]$Require)
$ErrorActionPreference='Stop'
# Inspect the current session only. Never switch desktops or change its layout.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class InputDesktop {
    [DllImport("user32.dll")] static extern IntPtr OpenInputDesktop(uint flags,bool inherit,uint access);
    [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr desktop);
    [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint thread);
    [DllImport("imm32.dll")] static extern bool ImmIsIME(IntPtr layout);
    public static bool CanRead() {
        var handle=OpenInputDesktop(0,false,1);
        if(handle==IntPtr.Zero) return false;
        return CloseDesktop(handle);
    }
    public static string Layout() {
        var layout=GetKeyboardLayout(0);
        if(layout==IntPtr.Zero) return "absent";
        if((layout.ToInt64() & 0xffffffffL)==0x04090409) return ImmIsIME(layout) ? "us-with-ime" : "us";
        return ImmIsIME(layout) ? "other-with-ime" : "other";
    }
}
'@
$details=[ordered]@{
    sessionZero=([Diagnostics.Process]::GetCurrentProcess().SessionId -eq 0)
    interactive=[Environment]::UserInteractive
    inputDesktop=[InputDesktop]::CanRead()
    layout=[InputDesktop]::Layout()
}
Write-Output ('INPUTDESKTOP '+($details|ConvertTo-Json -Compress))
if($Require -and ($details.sessionZero -or !$details.interactive -or !$details.inputDesktop -or
    $details.layout -cnotin 'us','us-with-ime')){throw 'No eligible keyboard session. Withhold keyboard results.'}
