$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. "$PSScriptRoot/surface-guard.ps1"
# Parse source only. Evaluate only the pure in-memory reducer, never the UIA branch.
$preview=Join-Path $PSScriptRoot '.'
$source=Get-Content (Join-Path $preview 'surface.ps1') -Raw
$tokens=$null; $errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseInput($source,[ref]$tokens,[ref]$errors)
$fn=$ast.Find({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -ceq 'Get-SurfaceSummary'},$false)
if($errors.Count -or !$fn -or $fn.Extent.Text -match 'AutomationElement|FromHandle|FindAll|Add-Type|Start-Process'){throw 'Review reducer first'}
. ([scriptblock]::Create($fn.Extent.Text))
function Item($Kind,$Label){
    [pscustomobject]@{Kind=$Kind;Label=$Label;Hidden=$false;Password=$false;Enabled=$true;Focusable=$true}
}
function Example($Items,$Expected){
    $s=Get-SurfaceSummary -Items $Items
    $s.firstRawCount=$Items.Count
    $s.secondRawCount=$Items.Count
    $s.buttons=@($Items|Where-Object Kind -eq 'Button').Count
    $s.texts=@($Items|Where-Object Kind -eq 'Text').Count
    $wire=$s|ConvertTo-Json -Compress
    $safe=ConvertTo-SafeSurfaceJson $wire
    if($safe -cne $wire -or $s.state -cne $Expected -or $s.verified -or $safe.Contains('synthetic-only')){throw 'control'}
    return $wire
}
$edit=Item Edit 'New chat'
$ok=Example @($edit) 'candidate'
$null=Example @() 'unknown'
$null=Example @((Item Edit 'synthetic-only')) 'other'
$null=Example @($edit,(Item Button 'Sign in')) 'signin'
$null=Example @($edit,(Item Button 'Set up later')) 'setup'
$null=Example @((Item Button 'Open folder')) 'project'
$null=Example @($edit,(Item Edit 'Message')) 'ambiguous'
$null=Example @($edit,(Item Edit 'Search'),(Item Button 'Open folder')) 'candidate'
$null=Example @((Item Edit 'Message history'),(Item Button 'Skip for now')) 'candidate'
$extra=$ok.Replace('{','{"unexpected":"synthetic-only",')
$legacy=$extra|ConvertFrom-Json
if($legacy.state -cnotin 'unknown','other','signin','setup','project','candidate','ambiguous' -or
   !(($legacy|ConvertTo-Json -Compress).Contains('synthetic-only'))){throw 'legacy reproduction'}
$cases=@(
    $extra
    $ok.Replace('{','{"draft":{"verified":true},')
    $ok.Replace('{','{"readyForDraft":true,')
    $ok.Replace('{','{"verified":true,')
    $ok.Replace('{','{"veri\u0066ied":true,')
    $ok.Replace('"verified":false,','')
    $ok.Replace('"verified":false','"verified":true')
    $ok.Replace('"verified":false','"verified":"false"')
    $ok.Replace('"verified":false','"verified":null')
    $ok.Replace('"verified":false','"Verified":false')
    $ok.Replace('"candidate"','"candidate\u0000"')
    $ok.Replace('"candidate"','"verified"')
    $ok.Replace('"candidate"','"unknown"')
    $ok.Replace('"visible":1','"visible":"1"')
    $ok.Replace('"visible":1','"visible":-1')
    $ok.Replace('"visible":1','"visible":1.5')
    $ok.Replace('"candidates":1','"candidates":2')
    $ok.Replace('"secondRawCount":1','"secondRawCount":4001')
    "[$ok]"
    "$ok $ok"
    "synthetic-only$ok"
)
foreach($case in $cases){
    $rejected=$false
    $seen=@(& {try {ConvertTo-SafeSurfaceJson $case} catch {if($_.Exception.Message -cne 'Invalid surface summary'){throw};'rejected'}} *>&1)
    if($seen.Count -ne 1 -or $seen[0] -cne 'rejected'){throw 'unexpected output'}
}
"PASS 9 controls, $($cases.Count) rejected records, legacy extra property reproduced, PowerShell $($PSVersionTable.PSVersion)"
