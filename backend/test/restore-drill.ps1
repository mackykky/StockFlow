# Run against an idle local stockflow_test database after the E2E suite.
$ErrorActionPreference = 'Stop'
$id = [guid]::NewGuid().ToString('N')
$target = "stockflow_drill_$id"
$archive = "/tmp/stockflow_$id.dump"
$restoredArchive = "/tmp/stockflow_${id}_restore.dump"
$hostCopy = Join-Path ([IO.Path]::GetTempPath()) "stockflow_$id.dump"
$created = $false

function Invoke-Container([string[]] $Arguments) {
    & docker exec stockflow-postgres @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Container command failed: $($Arguments[0])" }
}

# Compare every public table including migration history, plus sequence positions.
# Only counts and digests leave PostgreSQL.
$manifest = @'
SELECT format('SELECT %L, count(*), md5(string_agg(md5(to_jsonb(t)::text), '''' ORDER BY md5(to_jsonb(t)::text))) FROM %I.%I t', tablename, schemaname, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
\gexec
SELECT format('SELECT %L, last_value, is_called FROM %I.%I', sequencename, schemaname, sequencename)
FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename
\gexec
'@
function Get-Manifest([string] $Database) {
    $result = $manifest | docker exec -i stockflow-postgres psql -X -qAt -v ON_ERROR_STOP=1 -U stockflow -d $Database
    if ($LASTEXITCODE -ne 0 -or !$result) { throw "Manifest failed for $Database" }
    return $result
}

try {
    $before = Get-Manifest 'stockflow_test'
    Invoke-Container @('pg_dump','-U','stockflow','-Fc','-f',$archive,'stockflow_test')
    docker cp "stockflow-postgres:$archive" $hostCopy
    if ($LASTEXITCODE -ne 0) { throw 'Backup copy failed' }
    docker cp $hostCopy "stockflow-postgres:$restoredArchive"
    if ($LASTEXITCODE -ne 0) { throw 'Restore copy failed' }
    Invoke-Container @('createdb','-U','stockflow','-T','template0',$target)
    $created = $true
    Invoke-Container @('pg_restore','-U','stockflow','--single-transaction','--exit-on-error','-d',$target,$restoredArchive)
    $after = Get-Manifest $target
    if (Compare-Object $before $after) { throw 'Restored table or sequence contents differ' }
    Write-Output "Recovery passed: $($after.Count) matching table and sequence entries, $((Get-Item -LiteralPath $hostCopy).Length) backup bytes."
} finally {
    if ($created) { Invoke-Container @('dropdb','-U','stockflow',$target) }
    Invoke-Container @('rm','-f',$archive,$restoredArchive)
    if (Test-Path -LiteralPath $hostCopy) { Remove-Item -LiteralPath $hostCopy }
}
