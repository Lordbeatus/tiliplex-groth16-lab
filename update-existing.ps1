$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem

$downloads = Join-Path $env:USERPROFILE 'Downloads'
$project = 'C:\Users\dthom\Downloads\tiliplex_groth16_lab (1)\tiliplex_groth16_lab'
$zipPath = $null

foreach ($candidate in (Get-ChildItem -LiteralPath $downloads -File -Filter 'tiliplex_groth16_lab*.zip' | Sort-Object LastWriteTime -Descending)) {
    $archive = [IO.Compression.ZipFile]::OpenRead($candidate.FullName)
    $valid = $false
    try {
        $entry = $archive.GetEntry('tiliplex_groth16_lab/package.json')
        $launcher = $archive.GetEntry('tiliplex_groth16_lab/tools/upgrade-joint.mjs')
        if ($entry -and $launcher) {
            $reader = [IO.StreamReader]::new($entry.Open())
            try {
                $valid = (($reader.ReadToEnd() | ConvertFrom-Json).version -eq '0.7.0')
            } finally { $reader.Dispose() }
        }
    } finally { $archive.Dispose() }

    if ($valid) { $zipPath = $candidate.FullName; break }
}

if (-not $zipPath) { throw 'Download the current 0.7.0 ZIP into Downloads first.' }

# This generates NEW native proofs: power-25 development setup. Parameter
# files alone exceed 54 GiB; keys, phase-2 data and temporaries are additional.
# Existing completed files are preserved and matching native stages resume.
$stage = Join-Path $env:TEMP ('tiliplex_update_' + [guid]::NewGuid().ToString('N'))
Expand-Archive -LiteralPath $zipPath -DestinationPath $stage

node (Join-Path $stage 'tiliplex_groth16_lab\tools\upgrade-joint.mjs') $project
if ($LASTEXITCODE -ne 0) { throw 'Update stopped. Send the error above; keep the completed files.' }

Set-Location -LiteralPath $project
npm run serve
