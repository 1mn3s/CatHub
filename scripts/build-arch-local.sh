#!/usr/bin/env bash
set -euo pipefail
pacman -Syu --noconfirm
mkdir -p /work
cp /input/* /work/
useradd -m builder
chown -R builder:builder /work
su builder -c 'cd /work && makepkg --nodeps --noconfirm'
pacman -U --noconfirm /work/cathub-*.pkg.tar.zst
test -x /usr/bin/cathub
ldd /usr/bin/CatHub > /work/ldd.txt
cat /work/ldd.txt
if grep -q 'not found' /work/ldd.txt; then exit 1; fi
pacman -Qk cathub
version=$(sed -n 's/^pkgver=//p' /input/PKGBUILD)
cp /work/cathub-*.pkg.tar.zst "/output/CatHub-${version}-archlinux-x86_64.pkg.tar.zst"
