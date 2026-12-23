const {execFile}=require('node:child_process'),path=require('node:path');
const script=String.raw`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Security.Credentials.UI.UserConsentVerifier,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
$resultType=[Windows.Security.Credentials.UI.UserConsentVerificationResult,Windows.Security.Credentials.UI,ContentType=WindowsRuntime]
$operation=[Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync('Personal Proxy Browser')
$method=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' } | Select-Object -First 1
$task=$method.MakeGenericMethod($resultType).Invoke($null,@($operation))
if($task.GetAwaiter().GetResult().ToString() -ne 'Verified'){exit 1}
Write-Output 'Verified'
`;
module.exports=()=>new Promise((resolve,reject)=>{
  const exe=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  execFile(exe,['-NoProfile','-NonInteractive','-Command',script],{timeout:90000,windowsHide:true},(e,out)=>{
    if(!e&&out.trim()==='Verified')resolve();
    else reject(Error('Windows Hello 未能验证身份，请检查 Windows 登录选项。'));
  });
});
