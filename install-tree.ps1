# Sum logical bytes per file entry in an isolated, quiescent install folder.
function Read-InstallTree([string]$Root) {
    $stack = [Collections.Generic.Stack[IO.DirectoryInfo]]::new()
    $stack.Push([IO.DirectoryInfo]::new($Root))
    $entries = [Collections.Generic.Dictionary[string,string]]::new([StringComparer]::Ordinal)
    [long]$bytes = 0
    $count = 0
    while ($stack.Count) {
        $folder = $stack.Pop()
        $folder.Refresh()
        if (!$folder.Exists -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw 'Invalid install directory'
        }
        foreach ($entry in $folder.EnumerateFileSystemInfos()) {
            if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked entry' }
            if ($entry -is [IO.DirectoryInfo]) {
                $stack.Push($entry)
            } elseif ($entry -is [IO.FileInfo]) {
                $length = $entry.Length
                if ($length -lt 0 -or $length -gt (9007199254740991L - $bytes)) { throw 'Invalid size' }
                $entries.Add($entry.FullName, "$length/$($entry.LastWriteTimeUtc.Ticks)")
                $bytes += $length
                $count++
            } else { throw 'Unknown entry' }
        }
    }
    if (!$count -or !$bytes) { throw 'No payload' }
    return @{files=$count; bytes=$bytes; entries=$entries}
}

function Compare-InstallScans($First, $Second) {
    if ($First.files -ne $Second.files -or $First.bytes -ne $Second.bytes) { throw 'Totals changed' }
    foreach ($pair in $First.entries.GetEnumerator()) {
        if ($Second.entries[$pair.Key] -cne $pair.Value) { throw 'Payload changed' }
    }
    return [ordered]@{files=$Second.files; logicalBytes=$Second.bytes}
}
