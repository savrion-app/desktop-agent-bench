$ErrorActionPreference='Stop'
. "$PSScriptRoot/t3-panel.ps1"
$pane=@{kind='ControlType.Pane';framework='Win32';class='Intermediate D3D Window';nativeClass='Intermediate D3D Window';
    unique=$true;direct=$true;nativeParent=$true;nativePid=$true;visible=$true;leaf=$true;passive=$true;sameImage=$true;jobBirth=$true}
if(!(Test-RenderingPane $pane)){throw 'unexpected refusal'}
foreach($k in $pane.Keys){
    $altered=$pane.Clone()
    $altered[$k]=if($pane[$k] -is [bool]){$false}else{'other'}
    if(Test-RenderingPane $altered){throw 'unexpected allowance'}
}
function New-EvidenceNode($Id,$Kind,$Name,$Parent) {
    $node=[pscustomobject]@{
        Id=$Id; Parent=$Parent; Supported=$true
        Current=[pscustomobject]@{
            ProcessId=123; Name=$Name; IsOffscreen=$false; IsPassword=$false
            ControlType=@{ProgrammaticName="ControlType.$Kind"}
            IsEnabled=$true; IsKeyboardFocusable=($Kind -eq 'Button')
            BoundingRectangle=@{IsEmpty=$false; Width=100; Height=30}
        }
    }
    $node | Add-Member ScriptMethod GetRuntimeId {return @(42,$this.Id)}
    $node | Add-Member ScriptMethod GetCurrentPropertyValue {
        param($Property,$NoDefault)
        if ($Property -cne 'InvokeAvailable' -or !$NoDefault) {throw 'bad property'}
        $this.Supported
    }
    $node
}
$walker=[pscustomobject]@{}
$walker | Add-Member ScriptMethod GetParent {param($Node) $Node.Parent}
$checks=0
foreach ($case in 'valid','nested','wrongOwner','differentParent','differentDoc','flat','cycle','lost',
        'missingHeading','missingCaption','duplicateHeading','disabled','hidden','zeroWidth','noFocus',
        'unsupported','nonBoolean','duplicateDisabled','duplicateOffscreen','wrongKind','similar','password',
        'edit','anotherPage','dialog','wrongRoot','caseMismatch','onlyButton') {
    $root=New-EvidenceNode 1 Window '' $null
    $doc=New-EvidenceNode 2 Document '' $root
    $panel=New-EvidenceNode 3 Group '' $doc
    $heading=New-EvidenceNode 4 Text 'Welcome to T3 Code' $panel
    $caption=New-EvidenceNode 5 Text 'Sign in below for the best experience' $panel
    $skip=New-EvidenceNode 6 Button 'Skip for now' $panel
    $nodes=@($doc,$panel,$heading,$caption,$skip)
    $duplicate=New-EvidenceNode 7 Button 'Skip for now' $panel
    switch ($case) {
        nested {$skip.Parent=New-EvidenceNode 8 Pane '' $panel; $nodes+=$skip.Parent}
        wrongOwner {$skip.Current.ProcessId=124}
        differentParent {$caption.Parent=$doc}
        differentDoc {$caption.Parent=New-EvidenceNode 9 Document '' $root; $nodes+=$caption.Parent}
        flat {$heading.Parent=$caption.Parent=$skip.Parent=$doc}
        cycle {$panel.Parent=$panel}
        lost {$panel.Parent=$null}
        missingHeading {$heading.Current.Name=''}
        missingCaption {$caption.Current.Name=''}
        duplicateHeading {$nodes+=$heading}
        disabled {$skip.Current.IsEnabled=$false}
        hidden {$skip.Current.IsOffscreen=$true}
        zeroWidth {$skip.Current.BoundingRectangle.Width=0}
        noFocus {$skip.Current.IsKeyboardFocusable=$false}
        unsupported {$skip.Supported=$false}
        nonBoolean {$skip.Supported='true'}
        duplicateDisabled {$duplicate.Current.IsEnabled=$false; $nodes+=$duplicate}
        duplicateOffscreen {$duplicate.Current.IsOffscreen=$true; $nodes+=$duplicate}
        wrongKind {$skip.Current.ControlType.ProgrammaticName='ControlType.Hyperlink'}
        similar {$skip.Current.Name+='!'}
        password {$duplicate.Current.IsPassword=$true; $nodes+=$duplicate}
        edit {$nodes+=New-EvidenceNode 8 Edit 'private' $panel}
        anotherPage {$nodes+=New-EvidenceNode 8 Button 'Start without an agent' $panel}
        dialog {$nodes+=New-EvidenceNode 8 Window '' $panel}
        wrongRoot {$root.Current.ProcessId=124}
        caseMismatch {$skip.Current.Name='SKIP FOR NOW'}
        onlyButton {$nodes=@($skip)}
    }
    $result=Get-T3PanelObservation $root $nodes 123 $walker InvokeAvailable
    if ($result.Count -ne 15 -or $result.verified -or
        $result.optionalSkipCandidate -ne ($case -in 'valid','nested')) {throw "bad result for $case"}
    foreach ($value in $result.Values) {if ($value -isnot [bool]) {throw "leak for $case"}}
    if ($case -eq 'nested' -and $result.sameParent) {throw 'wrong parent'}
    if ($case -eq 'flat' -and (!$result.sharedDocument -or $result.sharedPanel)) {throw 'flat tree'}
    if ($case -eq 'onlyButton' -and (!$result.uniqueSkipButton -or $result.uniqueWelcome)) {throw 'hint lost'}
    if ($case -eq 'disabled' -and (!$result.visibleSkip -or $result.enabledSkip)) {throw 'disabled'}
    if ($case -in 'cycle','lost','wrongOwner','wrongRoot' -and $result.complete) {throw 'bad ownership'}
    $checks++
}
"Passed $checks synthetic panel cases."
