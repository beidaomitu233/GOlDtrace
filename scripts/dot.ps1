[CmdletBinding()]
param(
 [Parameter(Position=0)][ValidateSet('Status','Setup','Check','Apply')][string]$Action='Status',
 [Parameter(Position=1)][string]$Batch
)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$base='http://127.0.0.1:4321'
$dir=Join-Path $root 'local\dot'
$keyPath=Join-Path $dir 'dot-daily.xml'
$name='Dot-Daily'
$priorPort=$env:PORT
$priorDb=$env:GOLD_DB
$priorKey=$env:GOLD_API_KEY
$env:PORT='4321'
$env:GOLD_API_KEY=$null
$env:GOLD_DB=$null
function Get-AtlasWork {
 $info=Invoke-RestMethod -UseBasicParsing -Uri "$base/api/v1/work" -TimeoutSec 8 -MaximumRedirection 0
 if(!$info.latest.GC -or !$info.latest.SH -or !$info.stages){throw '未识别到金迹看板，检查 4321 端口。'}
 return $info
}
Push-Location -LiteralPath $root
try {
 $node=(Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
 [void][IO.Directory]::CreateDirectory($dir)
 $client=New-Object Net.Sockets.TcpClient
 try {$client.Connect('127.0.0.1',4321)}
 catch {
  if($_.Exception.GetBaseException().SocketErrorCode -ne 'ConnectionRefused'){throw}
  if(!(Test-Path -LiteralPath 'local\atlas.sqlite')){throw '本地历史库缺失，请先启动看板并核对数据。'}
  $service=Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput "$dir\service.log" -RedirectStandardError "$dir\service-error.log"
  for($i=0;$i -lt 20;$i++){
   Start-Sleep -Milliseconds 400
   if($service.HasExited){throw '服务启动失败，请检查 local\dot\service-error.log。'}
   try {$null=Get-AtlasWork;break} catch {if($i -eq 19){throw}}
  }
 } finally {$client.Dispose()}
 $work=Get-AtlasWork
 $registered=@((Invoke-RestMethod -UseBasicParsing -Uri "$base/api/keys" -MaximumRedirection 0 -TimeoutSec 8) | Where-Object { $_.name -eq $name })
 $saved=Test-Path -LiteralPath $keyPath
 if($Action -eq 'Setup' -and !$saved -and $registered.Count -eq 0){
  $token=Invoke-RestMethod -UseBasicParsing -Uri "$base/api/keys" -Method Post -Headers @{Origin=$base;'X-Atlas'='local'} -ContentType 'application/json' -Body '{"name":"Dot-Daily"}' -MaximumRedirection 0 -TimeoutSec 10
  if($token.key -notmatch '^gt_[a-f0-9]{64}$'){throw '密钥注册响应异常。'}
  $secure=New-Object System.Security.SecureString
  foreach($ch in $token.key.ToCharArray()){$secure.AppendChar($ch)}
  $secure.MakeReadOnly()
  $token=$null
  $credential=New-Object System.Management.Automation.PSCredential($name,$secure)
  $credential | Export-Clixml -LiteralPath $keyPath -NoClobber
  $saved=$true
  $registered=@((Invoke-RestMethod -UseBasicParsing -Uri "$base/api/keys" -MaximumRedirection 0 -TimeoutSec 8) | Where-Object { $_.name -eq $name })
 }
 $ready=$saved -and $registered.Count -eq 1
 if($ready){
  $credential=Import-Clixml -LiteralPath $keyPath
  $ready=($credential.UserName -eq $name -and $credential.Password.Length -gt 0)
 }
 if($Action -eq 'Setup' -or $Action -eq 'Status'){
  [pscustomobject]@{service=$base;credentialPresent=$ready;latest=$work.latest;pending=$work.pending;reviews=$work.reviews;recent=$work.recent} | ConvertTo-Json -Depth 8
  if($Action -eq 'Setup' -and !$ready){throw '密钥登记与本机文件不一致。请由用户核对专用密钥，暂停写入。'}
 }else{
  if($Batch -notmatch '^[0-9]{8}-(morning|shanghai|evening|catchup)-[0-9]{2}\.json$'){throw '请传入文件名，如 20261222-morning-01.json，文件置于 local\dot。'}
  $path=Join-Path $dir $Batch
  if(!(Test-Path -LiteralPath $path -PathType Leaf)){throw '找不到待提交文件。'}
  if($Action -eq 'Apply'){
   if(!$ready){throw 'Dot-Daily 未就绪，暂停写入。'}
   $env:GOLD_API_KEY=$credential.GetNetworkCredential().Password
   & $node scripts/daily.mjs $path --apply --dot
  }else{
   & $node scripts/daily.mjs $path --dot
  }
  if($LASTEXITCODE -ne 0){throw '批次未通过或未能确认结果，先回读核对再处理。'}
 }
}finally{
 $env:GOLD_API_KEY=$priorKey
 $env:GOLD_DB=$priorDb
 $env:PORT=$priorPort
 Pop-Location
}
