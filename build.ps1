param([string]$Runtime="$PSScriptRoot\node_modules\electron\dist",[string]$Out="release",[switch]$PortableOnly)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression.FileSystem
$target=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot $Out))
if(Test-Path -LiteralPath $target){throw 'Choose a new output directory'}
$root=Join-Path $target 'Portable'
$portable=Join-Path $root 'App'
[IO.Directory]::CreateDirectory($portable) | Out-Null
$bitmap=[Drawing.Bitmap]::new(256,256)
$g=[Drawing.Graphics]::FromImage($bitmap)
$g.SmoothingMode='AntiAlias'
$g.Clear([Drawing.Color]::Transparent)
$brush=[Drawing.Drawing2D.LinearGradientBrush]::new([Drawing.Rectangle]::new(0,0,256,256),[Drawing.Color]::FromArgb(18,196,191),[Drawing.Color]::FromArgb(25,67,193),55.0)
$g.FillEllipse($brush,6,6,244,244)
$pen=[Drawing.Pen]::new([Drawing.Color]::White,17)
$g.DrawEllipse($pen,48,48,160,160)
$g.DrawEllipse($pen,94,48,68,160)
$g.DrawLine($pen,49,128,207,128)
$g.FillEllipse([Drawing.Brushes]::Gold,164,37,54,54)
$ico=Join-Path $PSScriptRoot 'browser.ico'
$ms=[IO.MemoryStream]::new()
$bitmap.Save($ms,[Drawing.Imaging.ImageFormat]::Png)
$writer=[IO.BinaryWriter]::new([IO.File]::Create($ico))
$writer.Write([byte[]]@(0,0,1,0,1,0,0,0,0,0,1,0,32,0))
$writer.Write([int]$ms.Length)
$writer.Write([int]22)
$writer.Write($ms.ToArray())
$writer.Dispose()
$g.Dispose()
$bitmap.Dispose()
# Keep Chromium binaries, GPU fallbacks, ICU and notices. Only ship UI locales we support.
# Copy only the pinned Windows runtime, including the upstream license notices.
$runtimeFiles=@(
    'chrome_100_percent.pak','chrome_200_percent.pak','d3dcompiler_47.dll',
    'dxcompiler.dll','dxil.dll','electron.exe','ffmpeg.dll','icudtl.dat',
    'LICENSE','LICENSES.chromium.html','resources.pak','snapshot_blob.bin',
    'v8_context_snapshot.bin','version','vk_swiftshader_icd.json','vk_swiftshader.dll','vulkan-1.dll'
)
foreach($file in $runtimeFiles){
    Copy-Item -LiteralPath (Join-Path $Runtime $file) -Destination $portable
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'THIRD-PARTY-NOTICES.md') -Destination $portable
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LICENSE') -Destination (Join-Path $portable 'LICENSE-ProxyBrowser.txt')
$locales=Join-Path $portable 'locales'
[IO.Directory]::CreateDirectory($locales) | Out-Null
foreach($language in @('en-US','zh-CN')){
    Copy-Item -LiteralPath (Join-Path $Runtime "locales\$language.pak") -Destination $locales
}
$exe=Join-Path $portable 'ProxyBrowser.exe'
Rename-Item -LiteralPath (Join-Path $portable 'electron.exe') -NewName 'ProxyBrowser.exe'
$editor=Join-Path $PSScriptRoot 'build-tools\node_modules\rcedit\bin\rcedit-x64.exe'
& $editor $exe --set-icon $ico --set-version-string ProductName 'Personal Proxy Browser' --set-version-string FileDescription 'Personal Proxy Browser' --set-version-string OriginalFilename 'ProxyBrowser.exe' --set-file-version 1.0.1 --set-product-version 1.0.1
if($LASTEXITCODE){throw 'Failed to write EXE resources'}
$program=Join-Path $portable 'resources\app'
[IO.Directory]::CreateDirectory($program) | Out-Null
Get-ChildItem -File | Where-Object { $_.Extension -in @('.css','.html','.js','.ico') -or $_.Name -eq 'package.json' } | Copy-Item -Destination $program
# The upstream UMD bundle includes the PDF library's runtime dependencies.
$pdf=Join-Path $program 'node_modules\pdf-lib'
[IO.Directory]::CreateDirectory($pdf) | Out-Null
Copy-Item -LiteralPath 'node_modules\pdf-lib\dist\pdf-lib.min.js' -Destination (Join-Path $pdf 'index.js')
$notices=@('pdf-lib\LICENSE.md','@pdf-lib\standard-fonts\LICENSE.md','@pdf-lib\upng\LICENSE','pako\LICENSE','tslib\LICENSE.txt','tslib\CopyrightNotice.txt')
$license=foreach($notice in $notices){
    $notice
    [IO.File]::ReadAllText((Join-Path $PSScriptRoot "node_modules\$notice"))
}
[IO.File]::WriteAllLines((Join-Path $pdf 'LICENSES.txt'),[string[]]$license)
if(!$PortableOnly){
$zip=Join-Path $target 'payload.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($portable,$zip,[IO.Compression.CompressionLevel]::Optimal,$false)
$setup=Join-Path $target 'Setup.exe'
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 "/win32icon:$ico" "/out:$setup" "/resource:$zip,payload" /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll /reference:Microsoft.CSharp.dll Setup.cs
if($LASTEXITCODE){throw 'Installer build failed'}
}
# Only the portable build uses this launcher. The installer keeps its original layout.
[IO.File]::WriteAllText((Join-Path $portable 'portable.flag'),'sibling-data-v1')
[IO.Directory]::CreateDirectory((Join-Path $root 'Data')) | Out-Null
$launcher=Join-Path $root 'ProxyBrowser.exe'
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 "/win32icon:$ico" "/out:$launcher" /reference:System.Windows.Forms.dll Portable.cs
if($LASTEXITCODE){throw 'Launcher build failed'}
Get-Item -LiteralPath $launcher,$exe | Select-Object FullName,Length
if(!$PortableOnly){Get-Item -LiteralPath $setup | Select-Object FullName,Length}
