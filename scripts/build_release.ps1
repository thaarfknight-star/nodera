$ErrorActionPreference = "Stop"

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
Write-Host "=== Building Nodera v$version (Unified Custom Setup + Updater) ==="

# 1. Build frontend dist/
npm run build

# 2. Build nodera.exe & nodera-pack.exe in release profile
cargo build --release -p nodera-app --bin nodera --features custom-protocol
cargo build --release -p nodera-installer-core --bin nodera-pack

$appExe = "target\release\nodera.exe"
$packExe = "target\release\nodera-pack.exe"
$payloadPath = "target\release\nodera-payload.bin"

# 3. Pack sealed zstd payload (nodera.exe + README.md)
& $packExe "Nodera" $version $payloadPath "nodera.exe=$appExe" "README.md=README.md"

# 4. Build nodera-setup.exe embedding the sealed payload
$env:NODERA_PAYLOAD_PATH = (Resolve-Path $payloadPath).Path
cargo build --release -p nodera-setup --bin nodera-setup --features custom-protocol

# 5. Stage release output
New-Item -ItemType Directory -Force -Path "dist-release" | Out-Null
$setupOut = "dist-release\Nodera-$version-setup.exe"
Copy-Item "target\release\nodera-setup.exe" $setupOut -Force

$appSize = (Get-Item $appExe).Length
$setupSize = (Get-Item $setupOut).Length
$sha256 = (Get-FileHash $setupOut -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -Path "$setupOut.sha256" -Value $sha256 -NoNewline

Write-Host "nodera.exe size: $([math]::Round($appSize / 1MB, 2)) MB ($appSize bytes)"
Write-Host "Nodera-$version-setup.exe size: $([math]::Round($setupSize / 1MB, 2)) MB ($setupSize bytes)"
Write-Host "SHA-256: $sha256"

# 6. Sign setup exe with minisign/Tauri signer if TAURI_SIGNING_PRIVATE_KEY is set
if (-not [string]::IsNullOrWhiteSpace($env:TAURI_SIGNING_PRIVATE_KEY)) {
    $cleanKey = ($env:TAURI_SIGNING_PRIVATE_KEY -replace '\s+', '')
    $env:TAURI_SIGNING_PRIVATE_KEY = $cleanKey
    npx tauri signer sign $setupOut
    if (-not (Test-Path "$setupOut.sig")) {
        throw "Signature file $setupOut.sig was not generated!"
    }
    Write-Host "Signed: $setupOut.sig"
} else {
    Write-Host "TAURI_SIGNING_PRIVATE_KEY not set; skipping signature."
}
