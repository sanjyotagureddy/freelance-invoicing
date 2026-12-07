<#
.SYNOPSIS
Generates an Authenticode Code Signing certificate (.pfx) and public trust cert (.cer)
for private/family Windows builds (e.g., GitHub Releases via WIN_CSC_LINK + WIN_CSC_KEY_PASSWORD).
#>
param(
  [string]$SubjectName = "CN=Sanjyot Agureddy",
  [string]$OutDir = "certs",
  [switch]$AutoPassword
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $OutDir)) {
  New-Item -ItemType Directory -Path $OutDir | Out-Null
}

if ($AutoPassword) {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
  $plainPwd = [Convert]::ToBase64String($bytes)
  $password = ConvertTo-SecureString $plainPwd -AsPlainText -Force
} else {
  $password = Read-Host -Prompt "Enter a strong password for the .pfx signing certificate" -AsSecureString
  $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
  $plainPwd = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
  [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}

if ([string]::IsNullOrWhiteSpace($plainPwd)) {
  throw "Certificate password cannot be empty."
}

$cert = New-SelfSignedCertificate `
  -Type CodeSigningCert `
  -Subject $SubjectName `
  -KeyAlgorithm RSA `
  -KeyLength 2048 `
  -HashAlgorithm SHA256 `
  -NotAfter (Get-Date).AddYears(5) `
  -CertStoreLocation "Cert:\CurrentUser\My"

$pfxPath = Join-Path $OutDir "lekhyra-signing.pfx"
$cerPath = Join-Path $OutDir "lekhyra-trust.cer"
$b64Path = Join-Path $OutDir "win_csc_link_base64.txt"

Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $password | Out-Null
Export-Certificate -Cert $cert -FilePath $cerPath | Out-Null

$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Resolve-Path $pfxPath)))
Set-Content -Path $b64Path -Value $b64 -NoNewline
if ($AutoPassword) {
  Set-Content -Path (Join-Path $OutDir "win_csc_key_password.txt") -Value $plainPwd -NoNewline
}

Write-Host ""
Write-Host "Created:" -ForegroundColor Green
Write-Host "  PFX (keep private!): $pfxPath"
Write-Host "  CER (public trust):  $cerPath"
Write-Host "  Base64 WIN_CSC_LINK: $b64Path"
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Cyan
Write-Host "1. On BOTH your PC and your dad's PC, run PowerShell as Administrator:"
Write-Host "     Import-Certificate -FilePath '$cerPath' -CertStoreLocation Cert:\LocalMachine\Root"
Write-Host "     Import-Certificate -FilePath '$cerPath' -CertStoreLocation Cert:\LocalMachine\TrustedPublisher"
Write-Host "2. In GitHub Repo -> Settings -> Secrets and variables -> Actions -> Secrets, add:"
Write-Host "     WIN_CSC_LINK         = contents of $b64Path"
Write-Host "     WIN_CSC_KEY_PASSWORD = your PFX password"
Write-Host "   (And optionally set Repository Variable REQUIRE_SIGNED_RELEASE = 1)"
Write-Host "3. Push a new v* tag (e.g. git tag v1.0.3 && git push origin v1.0.3)."
Write-Host ""
