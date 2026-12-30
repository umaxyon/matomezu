# Installs matomezu on Windows without Node.js or npm:
#   irm https://raw.githubusercontent.com/umaxyon/matomezu/main/install.ps1 | iex
# Gets the package with matomezu.exe from the npm registry, checks its sha512, unpacks it, and runs its "matomezu install-app".
# Kept in ASCII (Windows PowerShell 5.1 may read it in another encoding). No "exit": with iex it would close the terminal.
& {
    $ErrorActionPreference = 'Stop'
    $ProgressPreference = 'SilentlyContinue'
    if (-not [Environment]::Is64BitOperatingSystem) { throw 'matomezu needs 64-bit Windows.' }
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $registry = 'https://registry.npmjs.org/'
    if ($env:npm_config_registry) { $registry = $env:npm_config_registry.TrimEnd('/') + '/' }
    $version = (Invoke-RestMethod -UseBasicParsing "${registry}matomezu/latest").version
    $dist = (Invoke-RestMethod -UseBasicParsing "${registry}@matomezu%2fcli-win32-x64/$version").dist

    $app = Join-Path $env:USERPROFILE '.matomezu\app'
    $had = Test-Path (Join-Path $app 'matomezu.exe')
    # The version before, to tell the user what to restart (left out when the old matomezu does not run)
    $from = ''
    if ($had) {
        try {
            $was = & (Join-Path $app 'matomezu.exe') version
            if ($LASTEXITCODE -eq 0) { $from = "$was" }
        } catch { }
    }
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('matomezu-install-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory $tmp | Out-Null
    try {
        Write-Host "Downloading matomezu $version..."
        $tgz = Join-Path $tmp 'matomezu.tgz'
        Invoke-WebRequest -UseBasicParsing $dist.tarball -OutFile $tgz
        $hex = (Get-FileHash -Algorithm SHA512 $tgz).Hash
        $bytes = [byte[]]@(for ($i = 0; $i -lt $hex.Length; $i += 2) { [Convert]::ToByte($hex.Substring($i, 2), 16) })
        if ($dist.integrity -cne ('sha512-' + [Convert]::ToBase64String($bytes))) { throw 'The download is not what the registry says it is (sha512 differs).' }
        & "$env:SystemRoot\System32\tar.exe" -xzf $tgz -C $tmp
        if ($LASTEXITCODE -ne 0) { throw 'The download could not be unpacked.' }
        & (Join-Path $tmp 'package\bin\matomezu.exe') install-app
        if ($LASTEXITCODE -ne 0) { throw 'matomezu was not installed.' }
    } finally {
        Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
    }
    if (($env:Path -split ';') -notcontains $app) { $env:Path = $env:Path.TrimEnd(';') + ';' + $app }
    # Run again on a PC that has matomezu: the AI plugins and the server follow the new version
    if ($had) {
        $rest = @('update', '--placed')
        if ($from) { $rest += "--from=$from" }
        & (Join-Path $app 'matomezu.exe') $rest
        if ($LASTEXITCODE -ne 0) { throw 'matomezu is in place, but not everything was updated.' }
    }
}
