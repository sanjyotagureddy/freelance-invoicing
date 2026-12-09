<#
.SYNOPSIS
Generates a locally trusted HTTPS certificate for lekhyra.com, www.lekhyra.com, localhost, and 127.0.0.1
and stores it in certs/lekhyra-local-https.pfx (gitignored).
#>
param(
  [string]$OutDir = "certs"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $OutDir)) {
  New-Item -ItemType Directory -Path $OutDir | Out-Null
}

$pfxPath = Join-Path $OutDir "lekhyra-local-https.pfx"
$cerPath = Join-Path $OutDir "lekhyra-local-https.cer"
$passPath = Join-Path $OutDir "lekhyra-local-https.pass"

$bytes = New-Object byte[] 24
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
$plainPwd = [Convert]::ToBase64String($bytes)
$password = ConvertTo-SecureString $plainPwd -AsPlainText -Force

$cert = New-SelfSignedCertificate `
  -Subject "CN=lekhyra.com" `
  -DnsName "lekhyra.com", "www.lekhyra.com", "localhost", "127.0.0.1" `
  -KeyAlgorithm RSA `
  -KeyLength 2048 `
  -HashAlgorithm SHA256 `
  -KeyUsage DigitalSignature, KeyEncipherment `
  -KeyExportPolicy Exportable `
  -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.1") `
  -FriendlyName "Lekhyra Local HTTPS" `
  -NotAfter (Get-Date).AddYears(3) `
  -CertStoreLocation "Cert:\CurrentUser\My"

Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $password | Out-Null
Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null
Set-Content -Path $passPath -Value $plainPwd -NoNewline -Encoding UTF8

# Trust the certificate in CurrentUser\Root so Chrome/Edge/Windows trust https://lekhyra.com
Import-Certificate -FilePath $cerPath -CertStoreLocation "Cert:\CurrentUser\Root" | Out-Null

Write-Host ""
Write-Host "Local HTTPS certificate created and trusted:" -ForegroundColor Green
Write-Host "  PFX:  $pfxPath"
Write-Host "  CER:  $cerPath"
Write-Host "  Thumbprint: $($cert.Thumbprint)"
Write-Host ""
Write-Host "You can now access the app via https://lekhyra.com:3001/overview or https://localhost:3001/overview" -ForegroundColor Cyan
