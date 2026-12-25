$ErrorActionPreference='Stop'
. "$PSScriptRoot/surface.ps1"
function Example($kind,$name,$hidden=$false,$secret=$false,$focus=$true){
    [pscustomobject]@{Kind=$kind;Label=$name;Hidden=$hidden;Password=$secret;Focusable=$focus;Enabled=$true}
}
$cases=@(
    @{expected='unknown'; items=@()},
    @{expected='other';items=@((Example Edit 'Search'))},
    @{expected='other';items=@((Example Edit 'Message' $false $false $false))},
    @{expected='unknown';items=@((Example Edit 'Message' $true))},
    @{expected='signin';items=@((Example Edit 'Message' $false $true))},
    @{expected='signin';items=@((Example Button 'Sign in with GitHub'),(Example Edit 'Message'))},
    @{expected='project';items=@((Example Button 'Open folder'))},
    @{expected='setup';items=@((Example Text 'Welcome to Orca'))},
    @{expected='candidate';items=@((Example Edit 'Ask anything, or say what to make'))},
    @{expected='candidate';items=@((Example Edit 'New chat'))},
    @{expected='other';items=@((Example Button 'New chat'))},
    @{expected='other';items=@((Example Edit 'New chat search'))},
    @{expected='ambiguous';items=@((Example Edit 'Prompt'),(Example Edit 'Message'))}
)
foreach($case in $cases){
    $s=Get-SurfaceSummary -Items $case.items
    if($s.state -cne $case.expected -or $s.verified -ne $false){throw "Expected $($case.expected)"}
}
$private=Get-SurfaceSummary -Items @((Example Edit 'fixture-never-log'))
if(($private|ConvertTo-Json) -match 'fixture-never-log'){throw 'unexpected label'}
$hints=Get-SurfaceSummary -Items @((Example Button 'Skip for now'),(Example Button 'Start without an agent'),(Example Button 'Set up later'),(Example Button 'Start without a project'),(Example Edit 'New chat'))
if(!$hints.skipHint -or !$hints.withoutAgentHint -or !$hints.laterHint -or !$hints.withoutProjectHint -or !$hints.newChatHint){throw 'missing hints'}
$hidden=Get-SurfaceSummary -Items @((Example Text 'Skip for now'),(Example Button 'Set up later' $true),(Example Button 'New chat'))
if($hidden.skipHint -or $hidden.laterHint -or $hidden.newChatHint){throw 'wrong hint'}
'PASS 16 synthetic screen checks'
