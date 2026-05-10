#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

xcrun safari-web-extension-converter extension \
  --project-location build \
  --app-name "ThreadSaver" \
  --bundle-identifier "app.threadsaver" \
  --macos-only \
  --copy-resources \
  --no-open \
  --no-prompt \
  --force

# The converter derives the containing app identifier from the display name.
# Keep the app and appex identifiers in the required parent/child form.
project_file="build/ThreadSaver/ThreadSaver.xcodeproj/project.pbxproj"
perl -0pi -e 's/PRODUCT_BUNDLE_IDENTIFIER = "app\.ThreadSaver";/PRODUCT_BUNDLE_IDENTIFIER = app.threadsaver;/g' "$project_file"
