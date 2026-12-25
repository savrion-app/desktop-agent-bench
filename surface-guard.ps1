# For the PowerShell 7 parent only. Return one canonical JSON string or throw a fixed message.
function ConvertTo-SafeSurfaceJson {
    param([string]$Raw)
    $ErrorActionPreference='Stop'
    $doc=$null
    try {
        $counts='visible','editors','documents','candidates','firstRawCount','secondRawCount','buttons','texts'
        $flags='verified','signinHint','setupHint','projectHint','skipHint','laterHint','withoutAgentHint','withoutProjectHint','newChatHint'
        $fields=@('state')+$counts+$flags
        $safe=[ordered]@{}
        $doc=[System.Text.Json.JsonDocument]::Parse($Raw,[System.Text.Json.JsonDocumentOptions]::new())
        foreach($property in $doc.RootElement.EnumerateObject()){
            $key=$property.Name
            if($safe.Contains($key) -or [array]::IndexOf($fields,$key) -lt 0){throw 'schema'}
            if($key -ceq 'state'){$safe[$key]=$property.Value.GetString()}
            elseif($key -cin $counts){
                $n=$property.Value.GetInt32()
                if($n -lt 0){throw 'count'}
                $safe[$key]=$n
            } else {$safe[$key]=$property.Value.GetBoolean()}
        }
        if($safe.Count -ne $fields.Count -or $safe.verified -or $safe.secondRawCount -gt 4000 -or
           $safe.visible -gt $safe.secondRawCount -or $safe.candidates -gt $safe.editors -or
           ($safe.editors+$safe.documents+$safe.buttons+$safe.texts) -gt $safe.visible -or
           ($safe.newChatHint -and !$safe.candidates)){throw 'inconsistent'}
        $state=if(!$safe.visible){'unknown'}elseif($safe.signinHint){'signin'}elseif($safe.setupHint){'setup'}elseif($safe.candidates -gt 1){'ambiguous'}elseif($safe.candidates){'candidate'}elseif($safe.projectHint){'project'}else{'other'}
        if(![string]::Equals($state,$safe.state,[StringComparison]::Ordinal)){throw 'state'}
        $safe.state=$state
        return ($safe | ConvertTo-Json -Compress)
    } catch {throw 'Invalid surface summary'}
    finally {if($null -ne $doc){$doc.Dispose()}}
}
