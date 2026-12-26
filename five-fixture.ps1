function Get-LaneMarker([ValidateRange(1,5)][int]$Lane){
    # One line, no command or file directives. 45 three-word groups, replayed at 0.04x.
    return "say: Synthetic lane $Lane "+('blue blue blue '*45)+'finished'
}

function Test-LaneEvents($Events,[int]$Lane,[bool]$Completed){
    $start=@($Events | Where-Object type -eq 'turn.started')
    $done=@($Events | Where-Object type -eq 'turn.done')
    $user=@($Events | Where-Object type -eq 'message.user')
    $agent=@($Events | Where-Object type -eq 'message.agent')
    $expected=Get-LaneMarker $Lane
    if($start.Count -ne 1 -or $user.Count -ne 1 -or !$user[0].data.text.Equals($expected) -or
       $user[0].data.files.Count -ne 0 -or $done.Count -ne [int]$Completed -or $agent.Count -ne [int]$Completed -or
       @($Events | Where-Object type -in 'turn.stopped','turn.failed').Count){throw 'turn'}
    if($Completed -and (!$agent[0].data.text.Equals($expected.Substring(5)) -or
        $start[0].seq -ge $agent[0].seq -or $agent[0].seq -ge $done[0].seq)){throw 'reply'}
}
function Read-FixtureChats([string]$Path){
    $dir=Get-Item -LiteralPath (Join-Path $Path 'chats') -ErrorAction Stop
    if(!$dir.PSIsContainer -or $dir.LinkType){throw 'root'}
    foreach($folder in Get-ChildItem -LiteralPath $dir.FullName -Directory){
        if($folder.LinkType){throw 'folder'}
        $f=Get-Item -LiteralPath (Join-Path $folder.FullName 'events.jsonl') -ErrorAction Stop
        if($f.LinkType -or $f.Length -gt 2MB){throw 'file'}
        $events=@(Get-Content -LiteralPath $f.FullName -Encoding utf8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop)
        $user=@($events|Where-Object type -eq 'message.user')
        if($user.Count -ne 1 -or $user[0].data.text -cnotmatch '^say: Synthetic lane ([1-5]) '){throw 'unexpected'}
        [pscustomobject]@{Lane=[int]$Matches[1];Events=$events;Chat=$folder.Name}
    }
}
function Confirm-Streams($Chats,[int]$Count,[bool]$Done){
    if($Chats.Count -ne $Count){throw 'count'}
    foreach($i in 1..$Count){
        $which=@($Chats|Where-Object Lane -eq $i)
        if($which.Count -ne 1){throw 'lane'}
        Test-LaneEvents $which[0].Events $i $Done
    }
}
