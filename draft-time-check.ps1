$ErrorActionPreference='Stop'
. "$PSScriptRoot/draft-time.ps1"
$ok="ticks 1401 1403 2004 FFUNB`r`n"
$t=Read-DraftTiming $ok 1000 1300 3100 1000
if($t.focusTrace -cne 'FFUNB' -or $t.dispatchMs -ne 401 -or $t.setValueCallMs -ne 2 -or $t.retainedByMs -ne 1004 -or $t.clearedByMs -ne 2100){throw 'conversion'}
foreach($bad in '',$ok.Replace('FFUNB','FFFF'),$ok.Replace('FFUNB','FFFXF'),"extra $ok","$ok$ok",$ok.Trim(),"ticks 1299 1403 2004 FFUNB`n","ticks 1401 1400 2004 FFUNB`n",
        "ticks 1401 1403 1902`n","ticks 1401 1403 3101`n","ticks 1401 1403 2.4`n"){
    $refused=$false
    try{$null=Read-DraftTiming $bad 1000 1300 3100 1000}catch{$refused=$true}
    if(!$refused){throw 'timing accepted'}
}
'PASS timing conversion and eleven refusals'
