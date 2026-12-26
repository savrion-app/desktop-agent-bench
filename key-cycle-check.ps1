# Mock observations and text only. No UI, native helper, keyboard or clipboard.
$ErrorActionPreference='Stop'
. "$PSScriptRoot/draft-cycle.ps1"
. "$PSScriptRoot/t3-value.ps1"

function Test-KeyFixture($product,$fault='none',$position=0,$focus='F',$vBase='',$tBase=''){
    $pattern=[pscustomobject]@{
        Current=[pscustomobject]@{IsReadOnly=$false;Value=$vBase}
        Original=$vBase;TextBase=$tBase;Readback=$tBase;Writes=@()
    }
    $pattern|Add-Member ScriptMethod GetText {param($n) $this.Readback}
    $pattern|Add-Member ScriptMethod SetValue {
        param([string]$replacement)
        $this.Writes+=$replacement
        $this.Current.Value=$replacement+$this.Original
        $this.Readback=$replacement+$this.TextBase
    }
    $fixture=[pscustomobject]@{
        Identity='same';Editor='mock-edit';Safe=$true;Pattern=$pattern;Text=@{DocumentRange=$pattern}
    }
    $probe=@{Scans=0;Keys=0;WrongTarget=$false;Stamp=$null}
    $scan={
        $probe.Scans++
        if($probe.Scans -eq $position){
            switch($fault){
                'identity' {$fixture.Identity='different'}
                'readonly' {$fixture.Pattern.Current.IsReadOnly=$true}
                'unsafe' {$fixture.Safe=$false}
                'changed' {$fixture.Pattern.Current.Value='other'}
                'text' {$fixture.Pattern.Readback='other'}
            }
        }
        $fixture
    }
    $probe.Stamp=@{
        trace=''
        observe={
            param($element)
            if($element -cne 'mock-edit'){$probe.WrongTarget=$true;throw 'wrong editor'}
            if($probe.Scans -eq $position){
                if($fault -eq 'focus'){return $focus}
                if($fault -eq 'observer'){throw 'missing focus'}
            }
            'F'
        }
        key={
            param($s)
            $probe.Keys++
            if($probe.Keys -ne 1 -or $probe.Scans -ne 2 -or $probe.Stamp.trace -cne 'FF' -or
                ![object]::ReferenceEquals($s.Pattern,$fixture.Pattern) -or $s.Editor -cne 'mock-edit'){
                $probe.WrongTarget=$true
                throw 'wrong key target'
            }
            if($fault -eq 'callback'){throw 'callback failed'}
            if($fault -ne 'miss'){
                $s.Pattern.Current.Value='x'+$s.Pattern.Original
                $s.Pattern.Readback='x'+$s.Pattern.TextBase
            }
            if(!$s.Pattern.Current.Value.Equals('x'+$vBase)){throw 'missed input'}
            $probe.Stamp.seen=[Diagnostics.Stopwatch]::GetTimestamp()
            if($fault -eq 'after'){throw 'callback failed after input'}
        }
    }
    $failed=$false
    try {
        if($product -eq 'savrion'){Test-DraftCycle $scan {} $probe.Stamp}
        else{Test-ScratchValue $scan {} $probe.Stamp}
    }catch{$failed=$true}
    $case="$product $fault $position [$focus]"
    if($probe.WrongTarget -or $failed -ne ($fault -ne 'none')){throw "wrong verdict $case"}
    $keys=if($position -in 1,2){0}else{1}
    $clears=if($fault -eq 'none' -or $position -gt 3){1}else{0}
    if($probe.Keys -ne $keys -or $pattern.Writes.Count -ne $clears -or
        ($clears -and !$pattern.Writes[0].Equals(''))){throw "unexpected key or value write $case"}
    if(!$failed -and ($probe.Scans -ne 5 -or $probe.Stamp.trace -cne 'FFFFF' -or
        $probe.Stamp.seen -le 0 -or $probe.Stamp.retained -lt $probe.Stamp.seen -or
        !$pattern.Current.Value.Equals($vBase) -or !$pattern.Readback.Equals($tBase))){
        throw "wrong retained state $case"
    }
    $script:keyCases++
}

$script:keyCases=0
Test-KeyFixture savrion
foreach($v in '',"`r","`n","`r`n"){
    foreach($t in '',"`r","`n","`r`n"){Test-KeyFixture t3 none 0 F $v $t}
}
foreach($app in 'savrion','t3'){
    foreach($failure in 'callback','miss','after'){Test-KeyFixture $app $failure}
    foreach($index in 1..5){
        foreach($code in 'B','N','U','f','',$null,'FF'){Test-KeyFixture $app focus $index $code}
        foreach($failure in 'observer','unsafe','readonly','changed','identity'){
            if($failure -ne 'identity' -or $index -gt 1){Test-KeyFixture $app $failure $index}
        }
        if($app -eq 't3'){Test-KeyFixture $app text $index}
    }
}
"PASS $script:keyCases synthetic keyboard draft checks"

. "$PSScriptRoot/draft-time.ps1"
$line="key 1200 1211 1801 FFFFF`r`n"
$data=Read-KeyTiming $line 1000 1100 3000 1000
if($data.readbackByMs -ne 11 -or $data.Contains('setValueCallMs')){throw 'bad receipt'}
foreach($bad in $line.Replace('key','ticks'),$line.Replace('FFFFF','FFFFU'),$line.Replace('1211','1200'),
    $line.Replace('1211','1199'),$line.Replace('1211','1700'),"key 1200 3201 4000 FFFFF`n","$line$line"){
    $refused=$false
    try{$null=Read-KeyTiming $bad 1000 1100 6000 1000}catch{$refused=$true}
    if(!$refused){throw 'accepted invalid input receipt'}
}
'PASS eight key timing cases'
