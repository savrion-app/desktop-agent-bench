$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. "$PSScriptRoot/surface.ps1"
. "$PSScriptRoot/surface-guard.ps1"
. "$PSScriptRoot/panel-guard.ps1"
. "$PSScriptRoot/orca-hints.ps1"
. "$PSScriptRoot/savrion-panel.ps1"
. "$PSScriptRoot/t3-panel.ps1"
function Item($Kind,$Label){
    [pscustomobject]@{Kind=$Kind;Label=$Label;Enabled=$true;Hidden=$false;Password=$false;Focusable=($Kind -eq 'Edit')}
}
function Summary($Items){
    $s=Get-SurfaceSummary -Items $Items
    $s.firstRawCount=$Items.Count
    $s.secondRawCount=$Items.Count
    $s.buttons=@($Items|Where-Object Kind -eq 'Button').Count
    $s.texts=@($Items|Where-Object Kind -eq 'Text').Count
    return ($s|ConvertTo-Json -Compress)
}
$script:rejected=0
function Reject($Raw,$Product){
    $emitted=@(& {try {ConvertTo-SafeDiscovery -Raw $Raw -Product $Product} catch {
        if($_.Exception.Message -cne 'Invalid discovery record'){throw 'unexpected error'}
        'rejected'
    }} *>&1)
    if($emitted.Count -ne 1 -or $emitted[0] -cne 'rejected'){throw "unexpected output in test $script:rejected"}
    $script:rejected++
}
foreach($product in 'savrion','t3','orca'){
    switch($product){
        savrion {
            $items=@((Item Edit 'New chat'),(Item Text 'What do you want to work on?'))
            $panel=Get-SavrionPanel -Items $items
            if(!$panel.candidate){throw 'missing savrion pair'}
        }
        t3 {
            $items=@((Item Button 'Skip for now'),(Item Text 'Welcome to T3 Code'),(Item Text 'Sign in below for the best experience'))
            # No UIA entry point. Use a failed mock result to seed the expected field set.
            $panel=Get-T3PanelObservation $null @() 0 $null $null
            foreach($key in @($panel.Keys)){$panel[$key]=$key -notin 'verified','conflictingScreen'}
        }
        orca {
            $items=@((Item Edit 'Ask anything, @ to mention files, / for commands'),(Item Button 'Attach file'))
            $panel=Get-OrcaHints -Items $items
            $panel.Add('verified',$false)
            if(!$panel.orcaChatLabelHint){throw 'missing orca hint'}
        }
    }
    $surface=Summary $items
    if((ConvertTo-SafeSurfaceJson $surface) -cne $surface){throw 'legacy summary changed'}
    $bits=$panel|ConvertTo-Json -Compress
    $raw=$surface+"`r`n"+$bits+"`r`n"
    $record=ConvertTo-SafeDiscovery $raw $product
    if($record.surface -cne $surface -or $record.panel -cne ('{"product":"'+$product+'","hints":'+$bits+'}')){throw 'control'}
    Reject $raw 'unknown'
    Reject $raw ($product.ToUpperInvariant())
    Reject $raw ($product+[char]0)
    foreach($other in 'savrion','t3','orca'){if($other -ne $product){Reject $raw $other}}
    Reject $surface $product
    Reject ($raw+"extra") $product
    Reject ($raw+"`r`n") $product
    Reject (($surface.Replace('{','{"private":"synthetic-only",'))+"`n"+$bits) $product
    foreach($bad in @(
        $bits.Replace('{','{"extra":false,')
        $bits.Replace('{','{"label":"synthetic-only",')
        $bits.Replace('{','{"verified":false,')
        $bits.Replace('{','{"veri\u0066ied":false,')
        $bits.Replace(',"verified":false','')
        $bits.Replace('"verified":false','"Verified":false')
        $bits.Replace('"verified":false','"verified":true')
        $bits.Replace('"verified":false','"verified":0')
        $bits.Replace('"verified":false','"verified":"false"')
        $bits.Replace('"verified":false','"verified":null')
        $bits.Replace('"verified":false','"verified":{}')
        "[$bits]"
        "$bits $bits"
    )){Reject ($surface+"`n"+$bad) $product}
    Reject ((Summary @())+"`n"+$bits) $product
    if($product -eq 't3'){
        foreach($k in 'complete','skipButton','uniqueSkipButton','sharedPanel','invokeAvailable'){
            Reject ($surface+"`n"+$bits.Replace(('"'+$k+'":true'),('"'+$k+'":false'))) $product
        }
    }
    if($product -eq 'savrion'){
        foreach($k in 'ambiguous','password','modal','onboarding','otherEdit'){
            Reject ($surface+"`n"+$bits.Replace(('"'+$k+'":false'),('"'+$k+'":true'))) $product
        }
    }
}
"PASS three legacy-compatible discovery records and $script:rejected invalid messages rejected"
