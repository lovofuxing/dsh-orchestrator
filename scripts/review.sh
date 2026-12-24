#!/bin/sh
set -eu
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
[ -n "${OCR_DELEGATE_CONTEXT:-}" ] || { echo "R-505 delegated context required: OCR_DELEGATE_CONTEXT" >&2; exit 2; }
[ "$#" -gt 0 ] || { echo "usage: OCR_DELEGATE_CONTEXT=<context> sh scripts/review.sh <path>..." >&2; exit 2; }
command -v ocr >/dev/null 2>&1 || { echo "OCR delegate channel missing; review not run" >&2; exit 127; }
ocr delegate preview --format json
ocr delegate rule --format json "$@"
echo "OCR preview/rules only; independent spec, rule and business-boundary review still required." >&2
