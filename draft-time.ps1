function Read-DraftTiming([string]$Line,[long]$Origin,[long]$Begin,[long]$End,[long]$Hz){
    if($Origin -le 0 -or $Begin -lt $Origin -or $End -le $Begin -or $Hz -le 0 -or
       $Line -cnotmatch '\Aticks ([1-9][0-9]{0,17}) ([1-9][0-9]{0,17}) ([1-9][0-9]{0,17}) ([BFNU]{5})\r?\n\z'){throw 'timing'}
    $start=[long]$Matches[1]
    $returned=[long]$Matches[2]
    $retained=[long]$Matches[3]
    if($start -lt $Begin -or $returned -lt $start -or $retained -gt $End -or
       ($retained-$returned)/$Hz -lt 0.5 -or ($End-$Origin)/$Hz -gt 300){throw 'interval'}
    [ordered]@{
        focusTrace=$Matches[4]
        dispatchMs=[Math]::Ceiling(1000.0*($start-$Origin)/$Hz)
        setValueCallMs=[Math]::Round(1000.0*($returned-$start)/$Hz,2)
        retainedByMs=[Math]::Ceiling(1000.0*($retained-$Origin)/$Hz)
        clearedByMs=[Math]::Ceiling(1000.0*($End-$Origin)/$Hz)
    }
}
