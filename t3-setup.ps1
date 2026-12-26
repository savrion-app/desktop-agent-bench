param([long]$Window,[int]$Owner,[Parameter(Mandatory)][ValidateRange(0,3)][int]$StepIndex,[switch]$ReadOnly)
if($ReadOnly -and $StepIndex -ne 3){exit 20}
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$stage=20
try {
    if($env:GITHUB_ACTIONS -cne 'true' -or $env:RUNNER_ENVIRONMENT -cne 'github-hosted' -or
       $env:GITHUB_REPOSITORY -cne 'savrion-app/desktop-agent-bench' -or $env:GITHUB_EVENT_NAME -cne 'workflow_dispatch' -or
       $env:GITHUB_REF -cne 'refs/heads/main' -or $env:T3_SETUP -cne '1' -or !$Window -or $Owner -le 0){exit 20}
    . "$PSScriptRoot/t3-panel.ps1"
    $scratchMode=$env:T3_SCRATCH -ceq '1'
    if($StepIndex -eq 3 -and !$scratchMode){exit 20}
    Add-Type -AssemblyName WindowsBase,UIAutomationClient,UIAutomationTypes
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SetupWindow {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr GetLastActivePopup(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flag);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder name, int size);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
}
'@
    $tree=[Windows.Automation.TreeWalker]::RawViewWalker
    function Identity($element){
        $id=$element.GetRuntimeId() -join ','
        if(!$id -or $element.Current.ProcessId -ne $Owner){throw 'identity'}
        return $id
    }
    function Check-Owner {
        if([SetupWindow]::GetForegroundWindow().ToInt64() -ne $Window -or
           [SetupWindow]::GetLastActivePopup([IntPtr]$Window).ToInt64() -ne $Window -or
           $process.HasExited -or $process.MainWindowHandle.ToInt64() -ne $Window){throw 'owner'}
    }
    function Confirm-RenderingPane($n,$foreignCount){
        $c=$n.Current
        $child=[IntPtr]$c.NativeWindowHandle
        if($child -eq [IntPtr]::Zero -or $c.ProcessId -le 0 -or $c.ProcessId -eq $Owner){exit 3850}
        [uint32]$nativeOwner=0
        $className=[Text.StringBuilder]::new(128)
        if(![SetupWindow]::GetClassName($child,$className,128)){exit 3851}
        $native=[SetupWindow]::GetWindowThreadProcessId($child,[ref]$nativeOwner)
        if(!$native -or $nativeOwner -ne $c.ProcessId){exit 3852}
        $other=[Diagnostics.Process]::GetProcessById($c.ProcessId)
        try{
            $birth=$other.StartTime.ToUniversalTime().ToFileTimeUtc()
            $key="$nativeOwner/$birth"
            if(($env:T3_TRIAL_BIRTHS -split ',') -cnotcontains $key){exit 3853}
            $bounds=$c.BoundingRectangle
            $facts=@{
                kind=$c.ControlType.ProgrammaticName;framework=$c.FrameworkId;class=$c.ClassName;nativeClass=$className.ToString()
                unique=$foreignCount -eq 1;direct=(Identity ($tree.GetParent($n))) -ceq $initial
                nativeParent=[SetupWindow]::GetAncestor($child,1).ToInt64() -eq $Window
                nativePid=$nativeOwner -eq $n.Current.ProcessId
                visible=!$c.IsOffscreen -and !$bounds.IsEmpty -and $bounds.Width -gt 0 -and $bounds.Height -gt 0
                leaf=$null -eq $tree.GetFirstChild($n)
                passive=!$c.IsKeyboardFocusable -and !$c.IsPassword -and !$c.HasKeyboardFocus -and
                    !$n.GetCurrentPropertyValue([Windows.Automation.AutomationElement]::IsInvokePatternAvailableProperty)
                sameImage=$process.MainModule.FileName -ceq $other.MainModule.FileName
                jobBirth=!$other.HasExited -and $birth -eq $other.StartTime.ToUniversalTime().ToFileTimeUtc()
            }
            if(!(Test-RenderingPane $facts)){exit 3854}
            return "$key/$child"
        }finally{$other.Dispose()}
    }
    function Read-Step([int]$step,[bool]$allowEmpty){
        Check-Owner
        $root=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
        $rootId=Identity $root
        if($rootId -cne $initial -or !$root.Current.IsEnabled -or $root.Current.IsOffscreen){throw 'root'}
        $nodes=$root.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
        if(!$nodes.Count){
            if($allowEmpty){return $null}
            throw 'nodes'
        }
        if($nodes.Count -gt 4000){exit (3300+$step)}
        $pane=$null
        $owned=[Collections.Generic.List[object]]::new()
        foreach($node in $nodes){
            if($node.Current.ProcessId -eq $Owner){$owned.Add($node);continue}
            if($null -ne $pane){exit 3855}
            $pane=$node
        }
        $render='none'
        if($null -ne $pane){
            $render=Confirm-RenderingPane $pane ($nodes.Count-$owned.Count)
            $nodes=$owned.ToArray()
        }
        if($null -eq $script:expectedRender){$script:expectedRender=$render}
        if($script:expectedRender -cne $render){exit 3856}
        if(!$step){
            $failureCode=0
            $panel=Get-T3PanelEvidence $root $nodes $Owner -FailureCode ([ref]$failureCode)
            if($failureCode){exit $failureCode}
            # The first tree can exist before the optional onboarding button is rendered.
            # Only poll a clean, incomplete first view before any action in key mode.
            if($env:DRAFT_KEY -ceq '1' -and $allowEmpty -and $panel.complete -and
               !$panel.skipButton -and !$panel.conflictingScreen){return $null}
            $code=3100
            foreach($key in 'complete','skipButton','uniqueSkipButton','visibleSkip','enabledSkip','focusableSkip',
                'invokeAvailable','uniqueWelcome','uniqueSignInCaption','sharedPanel','sharedDocument','optionalSkipCandidate'){
                if(!$panel[$key]){exit $code}
                $code++
            }
        }
        if($step -eq 3){
            $edit=$doc=$null
            foreach($n in $nodes){
                $c=$n.Current
                $kind=$c.ControlType.ProgrammaticName.Split('.')[-1]
                if($c.ProcessId -ne $Owner -or $c.IsPassword -or $kind -in 'Window','Menu','Dialog','AlertDialog'){exit 3400}
                if($c.IsOffscreen -or $c.BoundingRectangle.IsEmpty -or $c.BoundingRectangle.Width -le 0 -or $c.BoundingRectangle.Height -le 0){continue}
                if($kind -eq 'Document'){if($doc){exit 3401};$doc=Identity $n}
                if($kind -eq 'Edit'){if($edit){exit 3402};$edit=$n}
                # DraftHeroHeadline and NoProjectsHero share the same question.
                if($kind -in 'Button','Text' -and $c.Name -in 'Skip for now','Start without an agent','Start without a project',
                    'Add a project, or start without one.','Add a project to start your first thread.'){exit 3403}
            }
            if(!$doc -or !$edit){exit 3404}
            $c=$edit.Current
            if($c.IsPassword -or !$c.IsEnabled -or !$c.IsKeyboardFocusable){exit 3405}
            if($c.Name -cne 'Message New thread'){exit 3406}
            $cursor=$edit
            $path=@()
            for($depth=0;$depth -lt 48;$depth++){
                $cursor=$tree.GetParent($cursor)
                $path+=Identity $cursor
                if($path[-1] -ceq $rootId){break}
            }
            if($path[-1] -cne $rootId -or $doc -cnotin $path){exit 3407}
            $pattern=$null
            $available=$edit.TryGetCurrentPattern([Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)
            $writable=$available -and !$pattern.Current.IsReadOnly
            $text=$null
            if($env:T3_MARKER -ceq '1' -and !$edit.TryGetCurrentPattern([Windows.Automation.TextPattern]::Pattern,[ref]$text)){exit 3430}
            Check-Owner
            $id=((Identity $edit)+'|'+($path -join '/')+"|$available|$writable")
            $c=$edit.Current
            if($c.IsPassword -or !$c.IsEnabled -or !$c.IsKeyboardFocusable -or $c.IsOffscreen -or
                $c.Name -cne 'Message New thread' -or $c.ControlType.ProgrammaticName -cne 'ControlType.Edit'){exit 3409}
            if($ReadOnly -and $env:DRAFT_RETURN -ceq '1'){
                if(!$writable -or !$text -or $pattern.Current.Value -cnotin @('',"`r","`n","`r`n") -or
                    $text.DocumentRange.GetText(8) -cnotin @('',"`r","`n","`r`n")){exit 3431}
            }
            return @{Identity=$id;Editor=$edit;Writable=$writable;Safe=$writable;Pattern=$pattern;Text=$text}
        }
        $target=@('Skip for now','Start without an agent','Add project')[$step]
        $heading=@('Welcome to T3 Code','Set up your agents.','What should we work on?')[$step]
        $ids=@{}
        $addCount=0
        $button=$title=$null
        foreach($n in $nodes){
            $c=$n.Current
            $kind=$c.ControlType.ProgrammaticName.Split('.')[-1]
            if($c.ProcessId -ne $Owner -or $c.IsPassword -or $kind -in 'Window','Menu','Dialog','AlertDialog'){throw 'conflict'}
            $rect=$c.BoundingRectangle
            $shown=!$c.IsOffscreen -and !$rect.IsEmpty -and $rect.Width -gt 0 -and $rect.Height -gt 0
            if($kind -eq 'Edit' -and $shown){throw 'editor'}
            $key=''
            if($kind -eq 'Document'){$key='document'}
            if($kind -eq 'Button'){
                $label=[string]$c.Name
                if($step -eq 2 -and $label.Equals('Add project')){
                    if(!$shown -or !$c.IsEnabled){continue}
                    $addCount++
                    $ids["add$addCount"]=Identity $n
                    if($button){continue}
                }
                if($label.Equals($target)){$key='button';$button=$n}
                elseif($label.Trim() -in 'Skip for now','Start without an agent','Add project'){throw 'competing'}
                elseif($label.Trim() -ieq 'Start without a project'){
                    if(!$label.Equals('Start without a project')){throw 'competing'}
                    $key='scratch';$scratchButton=$n
                }
            }
            if($kind -eq 'Text' -or ($step -eq 1 -and $kind -eq 'Group')){
                $label=[string]$c.Name
                if($step -eq 2 -and $shown -and $c.IsEnabled){
                    if($label.Equals('Add a project, or start without one.')){$key='offersScratch';$offer=$n}
                    if($label.Equals('Add a project to start your first thread.')){$key='requiresProject'}
                }
                $joined=$step -eq 1 -and $label.Trim().Equals('Set up your agents. Install, sign in, paste a code.')
                if(($kind -eq 'Text' -and ($label.Trim().Equals($heading) -or ($step -eq 1 -and $label -cmatch '^Set up your agents on .+\.$'))) -or $joined){
                    if($joined -and $kind -eq 'Group'){$key='combined';$combinedTitle=$n}
                    else{$key='heading';$title=$n}
                }
                if($label.Equals('Sign in below for the best experience')){$key='caption'}
            }
            if($key){
                if($ids.ContainsKey($key) -or !$shown -or !$c.IsEnabled){throw 'duplicate'}
                $ids[$key]=Identity $n
            }
        }
        if(!$title -and $ids.ContainsKey('combined')){$ids.heading=$ids.combined;$title=$combinedTitle}
        if(!$ids.ContainsKey('document')){exit (3200+$step*10)}
        if(!$ids.ContainsKey('button')){exit (3201+$step*10)}
        if(!$ids.ContainsKey('heading')){exit (3202+$step*10)}
        if($step -eq 2 -and ($ids.ContainsKey('offersScratch') -eq $ids.ContainsKey('requiresProject') -or
            $ids.ContainsKey('scratch') -ne $ids.ContainsKey('offersScratch'))){exit 3223}
        if((!$step -ne $ids.ContainsKey('caption')) -or
           ($step -lt 2 -and $ids.ContainsKey('scratch'))){throw 'landmarks'}
        $invokeScratch=$step -eq 2 -and $scratchMode
        $landmarks=@($button,$title)
        if($invokeScratch){
            if(!$ids.ContainsKey('scratch')){exit 3224}
            $target='Start without a project'
            $button=$scratchButton
            $ids.button=$ids.scratch
            $landmarks=@($button,$title,$offer)
            $shared=$null
        }
        foreach($element in $landmarks){
            $cursor=$element
            $chain=@()
            $panels=@()
            for($depth=0;$depth -lt 48;$depth++){
                $cursor=$tree.GetParent($cursor)
                $chain+=Identity $cursor
                if($ids.document -cnotin $chain -and $cursor.Current.ControlType.ProgrammaticName -in 'ControlType.Pane','ControlType.Group'){$panels+=$chain[-1]}
                if($chain[-1] -ceq $rootId){break}
            }
            if($chain[-1] -cne $rootId -or $ids.document -cnotin $chain){throw 'ancestry'}
            if($invokeScratch){
                if($null -eq $shared){$shared=$panels}else{$shared=@($shared|Where-Object {$_ -cin $panels})}
                if(!$shared.Count){exit 3225}
            }
            $ids[(Identity $element)]=$chain -join '/'
        }
        $fingerprint=($ids.GetEnumerator()|Sort-Object Key|ForEach-Object {$_.Key+'='+$_.Value}) -join '|'
        if($step -eq 2 -and !$invokeScratch){return @{Identity=$fingerprint;Scratch=$ids.ContainsKey('scratch')}}
        $pattern=$button.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern)
        $bounds=$button.Current.BoundingRectangle
        $point=[Windows.Point]::new($bounds.X+$bounds.Width/2,$bounds.Y+$bounds.Height/2)
        $hit=[Windows.Automation.AutomationElement]::FromPoint($point)
        $matched=$false
        for($i=0;$i -lt 12;$i++){
            $id=Identity $hit
            if($id -ceq $ids.button){$matched=$true;break}
            if($id -ceq $rootId){break}
            $hit=$tree.GetParent($hit)
        }
        $c=$button.Current
        Check-Owner
        if(!$matched -or !$pattern -or (Identity $button) -cne $ids.button -or $c.IsPassword -or !$c.IsEnabled -or
           !$c.IsKeyboardFocusable -or $c.IsOffscreen -or $c.Name -cne $target -or
           $c.ControlType.ProgrammaticName -cne 'ControlType.Button' -or !$bounds.Equals($c.BoundingRectangle)){throw 'button'}
        return @{Identity=$fingerprint;Pattern=$pattern}
    }
    $script:expectedRender=$null
    $process=[Diagnostics.Process]::GetProcessById($Owner)
    $startRoot=[Windows.Automation.AutomationElement]::FromHandle([IntPtr]$Window)
    $initial=Identity $startRoot
    # Electron can initially expose only the outer window. Wait for descendants
    # before the two strict observations. No action is retried.
    $i=$StepIndex
    $stage=21+3*$i
    Check-Owner
    $count=$startRoot.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition).Count
    if($count -gt 4000){exit 3300}
    for($attempt=0;$attempt -lt 6;$attempt++){
        if($env:DRAFT_TIME -cne '1' -or $attempt -gt 0){Start-Sleep -Seconds 3}
        $a=Read-Step $i $true
        if($null -ne $a){break}
    }
    if($null -eq $a){throw 'nodes'}
    Start-Sleep -Milliseconds 650
    $stage++
    $b=Read-Step $i $false
    if($a.Identity -cne $b.Identity){throw 'unstable'}
    if($i -eq 3){
        if(!$b.Writable){exit 3408}
        if($ReadOnly){exit 0}
        if($env:T3_MARKER -ceq '1'){
            . "$PSScriptRoot/t3-value.ps1"
            try{
                $expectedEditor=$b.Identity
                $stamp=if($env:DRAFT_TIME -ceq '1'){
                    . "$PSScriptRoot/draft-focus.ps1"
                    @{trace='';observe={param($element) Read-DraftFocus $element $Window $Owner}}
                }else{$null}
                if($env:DRAFT_KEY -ceq '1'){. "$PSScriptRoot/draft-key.ps1"}
                Test-ScratchValue {
                    $snapshot=Read-Step 3 $false
                    if($snapshot.Identity -cne $expectedEditor){throw 'changed'}
                    $snapshot
                } {Start-Sleep -Milliseconds 550} $stamp
                if($env:DRAFT_KEY -ceq '1'){[Console]::WriteLine("key $($stamp.start) $($stamp.seen) $($stamp.retained) $($stamp.trace)")}
                elseif($null -ne $stamp){[Console]::WriteLine("ticks $($stamp.start) $($stamp.returned) $($stamp.retained) $($stamp.trace)")}
            }catch{
                $errors=@('identity','changed','readonly','format','unexpected-initial','retention',
                    'clear','write','mismatch-write','mismatch-cleared','mismatch-settled')
                $index=[array]::IndexOf($errors,$_.Exception.Message)
                if($index -lt 0){
                    $line=$_.InvocationInfo.ScriptLineNumber
                    if($line -gt 0 -and $line -lt 300){exit (3500+$line)}
                }
                exit (3441+$index)
            }
        }
        exit 0
    }
    if($i -eq 2 -and !$scratchMode){if($b.Scratch){exit 0}else{exit 29}}
    $stage++
    $b.Pattern.Invoke()
    exit 0

}catch{
    $reason=[array]::IndexOf(@('owner','identity','root','nodes','screen','conflict','editor','competing',
        'duplicate','landmarks','ancestry','button','unstable'),$_.Exception.Message)
    if($stage -eq 31 -and $reason -eq 0){exit 3650}
    if($reason -lt 0){
        $reason=13
        $line=$_.InvocationInfo.ScriptLineNumber
        if($line -gt 0 -and $line -lt 180){exit (4000+($stage-20)*200+$line)}
    }
    exit ($stage*100+$reason)
}
