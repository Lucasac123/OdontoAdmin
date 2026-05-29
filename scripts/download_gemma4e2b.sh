#!/usr/bin/env bash

# download_gemma4e2b.sh
# This script downloads the Gemma 4 E2B-IT model files from Hugging Face.
# It expects the Hugging Face access token to be available in the HF_TOKEN environment variable.
# Usage: HF_TOKEN=your_token bash scripts/download_gemma4e2b.sh

set -e

# Configuration
MODEL_REPO="google/gemma-4e2b-it"
TARGET_DIR="../public/models/gemma4e2b"

# Ensure target directory exists
mkdir -p "$TARGET_DIR"

# List of required files (adjust if repository provides different names)
FILES=(
  "model.safetensors"
  "tokenizer.json"
  "tokenizer_config.json"
  "config.json"
)

if [[ -z "$HF_TOKEN" ]]; then
  echo "Error: HF_TOKEN environment variable not set."
  exit 1
fi

for FILE in "${FILES[@]}"; do
  echo "Downloading $FILE..."
  curl -L -H "Authorization: Bearer $HF_TOKEN" \
    "https://huggingface.co/$MODEL_REPO/resolve/main/$FILE" \
    -o "$TARGET_DIR/$FILE"
done

echo "All files downloaded to $TARGET_DIR"
