# Read-only supplement for surface.ps1. The caller retains the runner
# checks and owns the already captured root and descendant collection.
function Test-RenderingPane($Facts){
    if($Facts.kind -cne 'ControlType.Pane' -or $Facts.framework -cne 'Win32' -or
       $Facts.class -cne 'Intermediate D3D Window' -or $Facts.nativeClass -cne 'Intermediate D3D Window'){return $false}
    foreach($key in 'unique','direct','nativeParent','nativePid','visible','leaf','passive','sameImage','jobBirth'){
        if($Facts[$key] -isnot [bool] -or !$Facts[$key]){return $false}
    }
    return $true
}

function Get-T3PanelEvidence {
    param($Root,$Nodes,$Owner,[ref]$FailureCode)
    if(!$FailureCode){$ignoredCode=0;$FailureCode=[ref]$ignoredCode}
    Get-T3PanelObservation $Root $Nodes $Owner ([Windows.Automation.TreeWalker]::RawViewWalker) ([Windows.Automation.AutomationElement]::IsInvokePatternAvailableProperty) -FailureCode $FailureCode
}

function Get-T3PanelObservation {
    param($Root,$Nodes,$Owner,$Walker,$InvokeAvailability,[ref]$FailureCode)
    Set-StrictMode -Version Latest
    $ErrorActionPreference='Stop'
    $empty=[ordered]@{
        complete=$false; skipButton=$false; uniqueSkipButton=$false; visibleSkip=$false
        enabledSkip=$false; focusableSkip=$false; invokeAvailable=$false
        uniqueWelcome=$false; uniqueSignInCaption=$false; sameParent=$false
        sharedPanel=$false; sharedDocument=$false; conflictingScreen=$false
        optionalSkipCandidate=$false; verified=$false
    }
    try {
        if ($Owner -isnot [int] -or $Owner -le 0 -or $null -eq $InvokeAvailability -or
            $Root.Current.ProcessId -ne $Owner -or !$Nodes.Count -or $Nodes.Count -gt 4000) {if($FailureCode){$FailureCode.Value=3610};return $empty}
        $r=[ordered]@{}
        foreach ($k in $empty.Keys) {$r[$k]=$false}
        $rootKey=$Root.GetRuntimeId() -join ','
        if (!$rootKey) {if($FailureCode){$FailureCode.Value=3611};return $empty}
        $skip=@()
        $welcome=@()
        $caption=@()
        foreach ($node in $Nodes) {
            $c=$node.Current
            if ($c.ProcessId -ne $Owner) {if($FailureCode){$FailureCode.Value=3612};return $empty}
            $kind=$c.ControlType.ProgrammaticName.Split('.')[-1]
            $rect=$c.BoundingRectangle
            $visible=!$c.IsOffscreen -and !$rect.IsEmpty -and $rect.Width -gt 0 -and $rect.Height -gt 0
            if ($c.IsPassword -or $kind -in 'Edit','Window') {
                if ($visible) {$r.conflictingScreen=$true}
                continue
            }
            if ($kind -eq 'Button') {
                # Count disabled and offscreen duplicate buttons too. Never read an Edit.
                $name=[string]$c.Name
                if ($name.Equals('Skip for now')) {$skip+=$node}
                elseif ($visible -and ($name -in 'Start without an agent','Start without a project','Add project' -or
                    $name.Trim() -eq 'Skip for now')) {$r.conflictingScreen=$true}
            } elseif ($visible -and $kind -eq 'Text' -and $c.IsEnabled) {
                $name=[string]$c.Name
                if ($name.Equals('Welcome to T3 Code')) {$welcome+=$node}
                if ($name.Equals('Sign in below for the best experience')) {$caption+=$node}
            }
        }
        $r.skipButton=($skip.Count -gt 0)
        $r.uniqueSkipButton=($skip.Count -eq 1)
        $r.uniqueWelcome=($welcome.Count -eq 1)
        $r.uniqueSignInCaption=($caption.Count -eq 1)
        if ($r.uniqueSkipButton) {
            $c=$skip[0].Current
            if ($c.ProcessId -ne $Owner -or $c.IsPassword -or
                $c.ControlType.ProgrammaticName -cne 'ControlType.Button' -or
                !([string]$c.Name).Equals('Skip for now')) {if($FailureCode){$FailureCode.Value=3613};return $empty}
            $rect=$c.BoundingRectangle
            $r.visibleSkip=(!$c.IsOffscreen -and !$rect.IsEmpty -and $rect.Width -gt 0 -and $rect.Height -gt 0)
            $r.enabledSkip=($c.IsEnabled -is [bool] -and $c.IsEnabled)
            $r.focusableSkip=($c.IsKeyboardFocusable -is [bool] -and $c.IsKeyboardFocusable)
            $supported=$skip[0].GetCurrentPropertyValue($InvokeAvailability,$true)
            $r.invokeAvailable=($supported -is [bool] -and $supported)
        }
        if ($r.uniqueSkipButton -and $r.uniqueWelcome -and $r.uniqueSignInCaption) {
            $paths=@()
            foreach ($target in @($skip[0],$welcome[0],$caption[0])) {
                if ($target.Current.ProcessId -ne $Owner) {if($FailureCode){$FailureCode.Value=3614};return $empty}
                $cursor=$target
                $path=@{Parent=''; Panels=@(); Document=''}
                $seen=@{}
                while ($true) {
                    $cursor=$Walker.GetParent($cursor)
                    if ($null -eq $cursor -or $cursor.Current.ProcessId -ne $Owner) {if($FailureCode){$FailureCode.Value=3615};return $empty}
                    $id=$cursor.GetRuntimeId() -join ','
                    if (!$id -or $seen.ContainsKey($id) -or $seen.Count -gt $Nodes.Count) {if($FailureCode){$FailureCode.Value=3616};return $empty}
                    if ($id -ceq $rootKey) {break}
                    $seen[$id]=$true
                    if (!$path.Parent) {$path.Parent=$id}
                    $kind=$cursor.Current.ControlType.ProgrammaticName.Split('.')[-1]
                    if ($kind -eq 'Window') {$r.conflictingScreen=$true}
                    if (!$path.Document) {
                        if ($kind -in 'Group','Pane') {$path.Panels+=$id}
                        if ($kind -eq 'Document') {$path.Document=$id}
                    }
                }
                $paths+=$path
            }
            $a,$b,$d=$paths
            $r.sameParent=($a.Parent -and $a.Parent -ceq $b.Parent -and $a.Parent -ceq $d.Parent)
            $r.sharedDocument=($a.Document -and $a.Document -ceq $b.Document -and $a.Document -ceq $d.Document)
            foreach ($panel in $a.Panels) {
                if ($panel -cin $b.Panels -and $panel -cin $d.Panels) {$r.sharedPanel=$true}
            }
        }
        if ($Root.Current.ProcessId -ne $Owner -or ($Root.GetRuntimeId() -join ',') -cne $rootKey) {if($FailureCode){$FailureCode.Value=3617};return $empty}
        $r.complete=$true
        $r.optionalSkipCandidate=($r.sharedPanel -and $r.sharedDocument -and $r.visibleSkip -and
            $r.enabledSkip -and $r.focusableSkip -and $r.invokeAvailable -and !$r.conflictingScreen)
        return $r
    } catch {if($FailureCode){$FailureCode.Value=3618};return $empty}
}
