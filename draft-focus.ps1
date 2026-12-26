# Read only. No UIA focus request, keyboard event, field content or window title.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DraftWindow {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern IntPtr GetLastActivePopup(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    public static bool Active(IntPtr hwnd, uint owner) {
        uint pid;
        return hwnd != IntPtr.Zero && hwnd == GetForegroundWindow() &&
            hwnd == GetLastActivePopup(hwnd) && GetWindowThreadProcessId(hwnd,out pid) != 0 && pid == owner;
    }
}
'@
function Read-DraftFocus($Editor,[long]$Handle,[int]$RootProcess){
    try {
        if(![DraftWindow]::Active([IntPtr]$Handle,$RootProcess)){return 'B'}
        $id=$Editor.GetRuntimeId() -join ','
        $pidEditor=$Editor.Current.ProcessId
        $focused=[Windows.Automation.AutomationElement]::FocusedElement
        if(!$id -or !$focused -or $pidEditor -le 0){return 'U'}
        $same=$pidEditor -eq $focused.Current.ProcessId -and $id.Equals(($focused.GetRuntimeId() -join ','))
        $has=$Editor.Current.HasKeyboardFocus
        if(![DraftWindow]::Active([IntPtr]$Handle,$RootProcess)){return 'B'}
        if($same -and $has){return 'F'}
        if(!$same -and !$has){return 'N'}
        return 'U'
    }catch{return 'U'}
}
