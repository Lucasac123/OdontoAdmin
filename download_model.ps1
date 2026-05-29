# download_model.ps1
$token = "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"
$headers = @{"Authorization" = "Bearer $token"}
$destDir = "public/models"
if (-not (Test-Path $destDir)) { New-Item -ItemType Directory -Path $destDir }
# Correct repository URLs for Gemma 4 E4B‑IT (adjust if using E2B variant)
$baseUrl = "https://huggingface.co/google/gemma-4-E4B-it/resolve/main"
$modelUrl = "$baseUrl/model.safetensors"
$configUrl = "$baseUrl/config.json"
$tokenizerUrl = "$baseUrl/tokenizer.json"
$tokenizerConfigUrl = "$baseUrl/tokenizer_config.json"
Write-Host "Downloading model weights..."
Invoke-WebRequest -Uri $modelUrl -OutFile "$destDir\model.safetensors" -Headers $headers
Write-Host "Downloading config..."
Invoke-WebRequest -Uri $configUrl -OutFile "$destDir\config.json" -Headers $headers
Write-Host "Downloading tokenizer..."
Invoke-WebRequest -Uri $tokenizerUrl -OutFile "$destDir\tokenizer.json" -Headers $headers
Write-Host "Downloading tokenizer config..."
Invoke-WebRequest -Uri $tokenizerConfigUrl -OutFile "$destDir\tokenizer_config.json" -Headers $headers
Write-Host "All files downloaded successfully."
