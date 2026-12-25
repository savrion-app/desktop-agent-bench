# PowerShell 7 parent. Validate both child lines before releasing either.
function ConvertTo-SafeDiscovery {
    param([string]$Raw,[string]$Product)
    $ErrorActionPreference='Stop'
    $doc=$null
    try {
        $names=switch -CaseSensitive ($Product){
            'savrion' {'newChatEdit','firstChatHeading','searchEdit','otherEdit','onboarding','modal',
                'password','ambiguous','candidate','verified'}
            't3' {'complete','skipButton','uniqueSkipButton','visibleSkip','enabledSkip','focusableSkip',
                'invokeAvailable','uniqueWelcome','uniqueSignInCaption','sameParent','sharedPanel',
                'sharedDocument','conflictingScreen','optionalSkipCandidate','verified'}
            'orca' {'orcaWelcomeHint','orcaChoiceHint','orcaChatLabelHint','orcaSearchHint',
                'orcaWorkspaceNameHint','orcaAttachHint','orcaSendHint','orcaLandingHint','verified'}
            default {throw 'product'}
        }
        if([array]::IndexOf(@('savrion','t3','orca'),$Product) -lt 0){throw 'product'}
        $lines=($Raw -replace '\r?\n\z','') -split '\r?\n'
        if($lines.Count -ne 2){throw 'lines'}
        $surface=ConvertTo-SafeSurfaceJson $lines[0]
        $summary=$surface|ConvertFrom-Json
        $doc=[System.Text.Json.JsonDocument]::Parse($lines[1],[System.Text.Json.JsonDocumentOptions]::new())
        $p=[ordered]@{}
        foreach($bit in $doc.RootElement.EnumerateObject()){
            if($p.Contains($bit.Name) -or [array]::IndexOf($names,$bit.Name) -lt 0){throw 'schema'}
            $p[$bit.Name]=$bit.Value.GetBoolean()
        }
        if($p.Count -ne $names.Count -or $p.verified){throw 'schema'}
        if($Product -ceq 'savrion'){
            $matches=($p.newChatEdit -and $p.firstChatHeading -and !$p.ambiguous -and
                !$p.onboarding -and !$p.modal -and !$p.password)
            if($matches -ne $p.candidate -or ($p.newChatEdit -and !$summary.newChatHint) -or
               ($p.firstChatHeading -and !$summary.texts) -or ($p.password -and !$summary.signinHint) -or
               ($p.newChatEdit -and ($p.searchEdit -or $p.otherEdit) -and !$p.ambiguous)){throw 'sav'}
        } elseif($Product -ceq 't3'){
            if((!$p.complete -and $p.Values -contains $true) -or
               ($p.uniqueSkipButton -and !$p.skipButton) -or
               (!$p.uniqueSkipButton -and ($p.visibleSkip -or $p.enabledSkip -or $p.focusableSkip -or $p.invokeAvailable)) -or
               (($p.sameParent -or $p.sharedPanel -or $p.sharedDocument) -and
                    !($p.uniqueSkipButton -and $p.uniqueWelcome -and $p.uniqueSignInCaption)) -or
               ($p.optionalSkipCandidate -and !$summary.skipHint) -or
               $p.optionalSkipCandidate -ne ($p.sharedPanel -and $p.sharedDocument -and $p.visibleSkip -and
                    $p.enabledSkip -and $p.focusableSkip -and $p.invokeAvailable -and !$p.conflictingScreen)){throw 't3'}
        } else {
            if(($p.orcaChatLabelHint -and !$summary.candidates) -or
               (($p.orcaSearchHint -or $p.orcaWorkspaceNameHint) -and !$summary.editors) -or
               (($p.orcaAttachHint -or $p.orcaSendHint) -and !$summary.buttons) -or
               ($p.orcaLandingHint -and !$summary.texts)){throw 'orca'}
        }
        $panel=[ordered]@{product=$Product;hints=$p}
        return [pscustomobject]@{surface=$surface;panel=($panel|ConvertTo-Json -Depth 3 -Compress)}
    } catch {throw 'Invalid discovery record'}
    finally {if($null -ne $doc){$doc.Dispose()}}
}
