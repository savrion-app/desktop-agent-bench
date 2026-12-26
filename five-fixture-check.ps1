$ErrorActionPreference='Stop'
. "$PSScriptRoot/five-fixture.ps1"
function Fixture($done){
    foreach($n in 1..5){
        $m=Get-LaneMarker $n
        if($m -cnotmatch '^say: Synthetic lane [1-5] (blue blue blue ){1600}finished\z'){throw 'unsafe line'}
        $events=@(@{type='turn.started';seq=1},@{type='message.user';seq=2;data=@{text=$m;files=@()}})
        if($done){$events+=@(@{type='message.agent';seq=3;data=@{text=$m.Substring(5)}},@{type='turn.done';seq=4})}
        [pscustomobject]@{Lane=$n;Events=@($events|ForEach-Object {[pscustomobject]$_})}
    }
}
foreach($done in $true,$false){
    $chats=@(Fixture $done)
    Confirm-Streams $chats 5 $done
    foreach($fault in 'duplicate','missing','text','failed','stage'){
        $copy=@(Fixture $done)
        switch($fault){
            'duplicate' {$copy[1].Lane=1}
            'missing' {$copy=$copy[0..3]}
            'text' {$copy[3].Events[1].data.text='wrong'}
            'failed' {$copy[4].Events+=[pscustomobject]@{type='turn.failed'}}
            'stage' {$copy=@(Fixture (!$done))}
        }
        $caught=$false
        try{Confirm-Streams $copy 5 $done}catch{$caught=$true}
        if(!$caught){throw 'bad verdict'}
    }
}
'PASS 12 synthetic overlap and completion checks'
