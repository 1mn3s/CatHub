#!/usr/bin/env bash
set -euo pipefail
tar -xzf /input/source.tar.gz -C /build
cd /build
npm ci --no-audit --no-fund
npm run build
node scripts/bundle-desktop-runtime.mjs
node scripts/verify-desktop-runtime.mjs
npx --yes @tauri-apps/cli@2 build --bundles appimage,deb,rpm
version=$(node -p "require('./package.json').version")
cp src-tauri/target/release/bundle/appimage/*.AppImage "/output/CatHub-${version}-linux-amd64.AppImage"
cp src-tauri/target/release/bundle/deb/*.deb "/output/CatHub-${version}-linux-amd64.deb"
cp src-tauri/target/release/bundle/rpm/*.rpm "/output/CatHub-${version}-linux-x86_64.rpm"
echo "Linux packages built and collected for ${version}."
