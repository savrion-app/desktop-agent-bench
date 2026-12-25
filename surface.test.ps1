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
    @{expected='ambiguous';items=@((Example Edit 'Prompt'),(Example Edit 'Message'))}
)
foreach($case in $cases){
    $s=Get-SurfaceSummary -Items $case.items
    if($s.state -cne $case.expected -or $s.verified -ne $false){throw "Expected $($case.expected)"}
}
$private=Get-SurfaceSummary -Items @((Example Edit 'fixture-never-log'))
if(($private|ConvertTo-Json) -match 'fixture-never-log'){throw 'unexpected label'}
'PASS 11 synthetic screen checks'
