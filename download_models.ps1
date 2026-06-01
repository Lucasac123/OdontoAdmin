# download_models.ps1
# Script to download quantized models for OdontoAdmin (Gemma 4 E2B, Whisper tiny, BLIP2 small)
# Uses a HuggingFace token stored in the environment variable $env:HF_TOKEN
# The token must have at least read access to the model repos.

$token = $env:HF_TOKEN
if (-not $token) {
  Write-Host "Error: HF_TOKEN environment variable not set. Exiting."
  exit 1
}

$headers = @{ "Authorization" = "Bearer $token" }
$destDir = "public/models"
if (-not (Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir | Out-Null }

# ---------- Note: Gemma WebGPU model is downloaded dynamically at runtime in the client browser ----------
# No need to bundle 2.6GB Gemma assets inside the Vercel project build as it exceeds limits.
# We will download Whisper and BLIP-2 ONNX files which are small and safe for server side/bundling.

# ---------- Whisper tiny (ONNX) ----------
$whisperBase = "https://huggingface.co/onnx-community/whisper-tiny/resolve/main"
$whisperFiles = @(
  "onnx/encoder_model.onnx",
  "onnx/decoder_model.onnx",
  "tokenizer.json",
  "config.json"
)
Write-Host "Downloading Whisper tiny model..."
foreach ($f in $whisperFiles) {
  $url = "$whisperBase/$f"
  $filename = Split-Path $f -Leaf
  $out = "$destDir/$filename"
  if (Test-Path $out) {
    Write-Host "  $filename already exists. Skipping."
    continue
  }
  Write-Host "  $filename"
  Invoke-WebRequest -Uri $url -OutFile $out -Headers $headers -UseBasicParsing
}

# ---------- BLIP Image Captioning (ONNX) ----------
$blipBase = "https://huggingface.co/Xenova/blip-image-captioning-base-onnx/resolve/main"
$blipFiles = @(
  "onnx/model.onnx",
  "config.json",
  "preprocessor_config.json"
)
Write-Host "Downloading BLIP image captioning model..."
foreach ($f in $blipFiles) {
  $url = "$blipBase/$f"
  $filename = Split-Path $f -Leaf
  $out = "$destDir/$filename"
  if (Test-Path $out) {
    Write-Host "  $filename already exists. Skipping."
    continue
  }
  Write-Host "  $filename"
  Invoke-WebRequest -Uri $url -OutFile $out -Headers $headers -UseBasicParsing
}

Write-Host "All model files downloaded successfully."
