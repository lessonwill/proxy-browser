param(
    [string]$Out = 'release-msi',
    [string]$Wix = 'wix',
    [string]$Runtime = "$PSScriptRoot\node_modules\electron\dist"
)
$ErrorActionPreference = 'Stop'
# Always work from a new build, never from an installed or used browser.
& "$PSScriptRoot\build.ps1" -Runtime $Runtime -Out $Out -PortableOnly
$dest = Join-Path $PSScriptRoot $Out
$root = Join-Path $dest 'Portable'
$app = Join-Path $root 'App'
$version = (Get-Content -Raw -LiteralPath "$PSScriptRoot\package.json" | ConvertFrom-Json).version
$dirs = [ordered]@{
    INSTALLFOLDER = ''
    Locales = 'locales'
    Resources = 'resources'
    BrowserCode = 'resources\app'
    PdfLib = 'resources\app\node_modules\pdf-lib'
}
$components = foreach ($dir in $dirs.Keys) {
    $folder = Join-Path $app $dirs[$dir]
    foreach ($file in (Get-ChildItem -LiteralPath $folder -File | Sort-Object Name)) {
        if ($file.Name -eq 'portable.flag') { continue }
        $path = [Security.SecurityElement]::Escape($file.FullName)
        $id = ($dir + '_' + $file.Name) -replace '[^a-zA-Z0-9_.]', '_'
        $extra = ''
        if ($file.FullName -eq (Join-Path $app 'ProxyBrowser.exe')) {
            $extra = '<Shortcut Id="MenuLink" Directory="ProgramMenuFolder" Name="Personal Proxy Browser" WorkingDirectory="INSTALLFOLDER" Advertise="yes" />'
        }
        "    <Component Id=""$id"" Directory=""$dir"" Guid=""*""><File Id=""F_$id"" KeyPath=""yes"" Source=""$path"">$extra</File></Component>"
    }
}
$definition = @"
<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">
  <Package Name="Personal Proxy Browser" Manufacturer="lessonwill" Version="$version"
           UpgradeCode="F944423C-43FA-4FA1-8EFE-9777364E89C8" Scope="perUser" InstallerVersion="500">
    <MajorUpgrade DowngradeErrorMessage="A newer version of Personal Proxy Browser is already installed." />
    <MediaTemplate EmbedCab="yes" CompressionLevel="high" />
    <StandardDirectory Id="ProgramMenuFolder" />
    <StandardDirectory Id="LocalAppDataFolder">
      <Directory Id="UserPrograms" Name="Programs">
        <Directory Id="BrowserRoot" Name="PersonalProxyBrowserMSI">
          <Directory Id="INSTALLFOLDER" Name="Application">
            <Directory Id="Locales" Name="locales" />
            <Directory Id="Resources" Name="resources">
              <Directory Id="BrowserCode" Name="app">
                <Directory Id="NodeModules" Name="node_modules">
                  <Directory Id="PdfLib" Name="pdf-lib" />
                </Directory>
              </Directory>
            </Directory>
          </Directory>
        </Directory>
      </Directory>
    </StandardDirectory>
    <ComponentGroup Id="ProgramFiles">
$($components -join [Environment]::NewLine)
    </ComponentGroup>
    <Feature Id="Browser" Title="Personal Proxy Browser" Level="1"><ComponentGroupRef Id="ProgramFiles" /></Feature>
  </Package>
</Wix>
"@
$wxs = Join-Path $dest 'browser.wxs'
[IO.File]::WriteAllText($wxs, $definition)
$msi = Join-Path $dest 'ProxyBrowser-Setup-win-x64.msi'
& $Wix build $wxs -arch x64 -o $msi
if ($LASTEXITCODE) { throw 'MSI build failed' }
$zip = Join-Path $dest 'ProxyBrowser-Portable-win-x64.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($root, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
$hashes = foreach ($file in @($zip, $msi)) {
    (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($file)
}
[IO.File]::WriteAllLines((Join-Path $dest 'SHA256SUMS.txt'), [string[]]$hashes, [Text.Encoding]::ASCII)
