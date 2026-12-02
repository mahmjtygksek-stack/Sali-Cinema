param(
  [Parameter(Mandatory = $true)]
  [string]$FilePath
)

$ErrorActionPreference = "Stop"
$file = Get-Item -LiteralPath $FilePath
$signature = Get-AuthenticodeSignature -LiteralPath $file.FullName
[pscustomobject]@{
  fileVersion = $file.VersionInfo.FileVersion
  productVersion = $file.VersionInfo.ProductVersion
  signatureStatus = [string]$signature.Status
  signerThumbprint = if ($signature.SignerCertificate) { $signature.SignerCertificate.Thumbprint } else { "" }
  signerSubject = if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { "" }
} | ConvertTo-Json -Compress
