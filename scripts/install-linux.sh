#!/usr/bin/env bash
set -euo pipefail

# Supports direct public downloads via curl (no GitHub login required) and falls back to gh CLI if needed.
repo='1mn3s/CatHub'
os_release_file="${CATHUB_OS_RELEASE:-/etc/os-release}"
mode=${1:-auto}
case "$mode" in
  auto|--arch|--deb|--rpm|--appimage) ;;
  --help|-h)
    echo 'Usage: bash install-linux.sh [--arch|--deb|--rpm|--appimage]'
    echo 'Supports Arch Linux / EndeavourOS (--arch), Debian/Ubuntu (--deb), Fedora/openSUSE (--rpm) and AppImage (--appimage).'
    echo 'Uses curl (default for public releases) or GitHub CLI (gh), plus sha256sum.'
    exit 0 ;;
  *) echo "Unknown option: $mode" >&2; exit 1 ;;
esac
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || {
  echo 'This release supports Linux x86_64.' >&2; exit 1;
}
for tool in sha256sum awk mktemp; do
  command -v "$tool" >/dev/null || { echo "Required command: $tool" >&2; exit 1; }
done
if ! command -v gh >/dev/null && ! command -v curl >/dev/null; then
  echo 'Required command: curl (or gh)' >&2
  exit 1
fi
if [[ $mode == auto ]]; then
  distro_id='' distro_like=''
  if [[ -r $os_release_file ]]; then
    # shellcheck disable=SC1090
    . "$os_release_file"
    distro_id=${ID:-} distro_like=${ID_LIKE:-}
  fi
  distro_tokens=" ${distro_id,,} ${distro_like,,} "
  case "$distro_tokens" in
    *' arch '*|*' endeavouros '*|*' manjaro '*|*' cachyos '*|*' garuda '*) mode=--arch ;;
    *' debian '*|*' ubuntu '*|*' pop '*|*' linuxmint '*) mode=--deb ;;
    *' fedora '*|*' rhel '*|*' centos '*|*' rocky '*|*' almalinux '*|*' opensuse'*|*' suse '*) mode=--rpm ;;
    *) mode=--appimage ;;
  esac
fi

use_gh=0
tag=''
if command -v gh >/dev/null && tag=$(gh release view --repo "$repo" --json tagName --jq .tagName 2>/dev/null) && [[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  use_gh=1
elif command -v curl >/dev/null; then
  effective_url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/${repo}/releases/latest")
  tag="${effective_url##*/}"
fi

if [[ ! $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Failed to read latest release from $repo. Check your internet connection or authenticate with: gh auth login" >&2
  exit 1
fi
version=${tag#v}
case "$mode" in
  --arch) asset="CatHub-${version}-archlinux-x86_64.pkg.tar.zst" ;;
  --deb) asset="CatHub-${version}-linux-amd64.deb" ;;
  --rpm) asset="CatHub-${version}-linux-x86_64.rpm" ;;
  --appimage) asset="CatHub-${version}-linux-amd64.AppImage" ;;
esac
work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT
if [[ $use_gh -eq 1 ]]; then
  gh release download "$tag" --repo "$repo" --pattern "$asset" --pattern SHA256SUMS.txt --dir "$work_dir"
else
  base_url="https://github.com/${repo}/releases/download/${tag}"
  echo "Downloading CatHub ${version} (${asset})..."
  curl -fSL --progress-bar "${base_url}/${asset}" -o "${work_dir}/${asset}"
  curl -fsSL "${base_url}/SHA256SUMS.txt" -o "${work_dir}/SHA256SUMS.txt"
fi
cd "$work_dir"
awk -v name="$asset" '$2 == name { print; found=1 } END { if (!found) exit 1 }' SHA256SUMS.txt > selected.sha256
sha256sum --check --strict selected.sha256
case "$mode" in
  --arch) sudo pacman -U -- "$work_dir/$asset" ;;
  --deb) sudo apt install -- "$work_dir/$asset" ;;
  --rpm)
    if command -v dnf >/dev/null; then
      sudo dnf install -y -- "$work_dir/$asset"
    elif command -v zypper >/dev/null; then
      sudo zypper install -y --allow-unsigned-rpm -- "$work_dir/$asset"
    else
      sudo rpm -Uvh -- "$work_dir/$asset"
    fi
    ;;
  --appimage)
    install_dir="${XDG_DATA_HOME:-$HOME/.local/share}/CatHub/application"
    bin_dir="$HOME/.local/bin"
    mkdir -p "$install_dir" "$bin_dir"
    # Replace by rename so an open AppImage keeps running until the next launch.
    install -m755 "$asset" "$install_dir/.CatHub.AppImage.new"
    mv -f -- "$install_dir/.CatHub.AppImage.new" "$install_dir/CatHub.AppImage"
    # Extract-and-run also works on distributions without FUSE 2 installed.
    printf '#!/usr/bin/env bash\nexec env APPIMAGE_EXTRACT_AND_RUN=1 %q "$@"\n' "$install_dir/CatHub.AppImage" > "$bin_dir/cathub"
    chmod +x "$bin_dir/cathub"
    echo "Installed: $bin_dir/cathub (add $bin_dir to PATH if needed)."
    ;;
esac
if [[ $mode == --deb || $mode == --rpm ]]; then
  echo "CatHub $version installed. Start with: CatHub"
else
  echo "CatHub $version installed. Start with: cathub"
fi
