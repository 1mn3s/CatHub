#!/usr/bin/env bash
set -euo pipefail

# GitHub CLI supports authenticated downloads from the private CatHub repository.
repo='1mn3s/CatHub'
os_release_file="${CATHUB_OS_RELEASE:-/etc/os-release}"
mode=${1:-auto}
case "$mode" in
  auto|--arch|--deb|--rpm|--appimage) ;;
  --help|-h)
    echo 'Usage: bash install-linux.sh [--arch|--deb|--rpm|--appimage]'
    echo 'Supports Arch Linux / EndeavourOS (--arch), Debian/Ubuntu (--deb), Fedora/openSUSE (--rpm) and AppImage (--appimage).'
    echo 'Requires GitHub CLI (gh), access to 1mn3s/CatHub and sha256sum.'
    exit 0 ;;
  *) echo "Unknown option: $mode" >&2; exit 1 ;;
esac
[[ $(uname -s) == Linux && $(uname -m) == x86_64 ]] || {
  echo 'This release supports Linux x86_64.' >&2; exit 1;
}
for tool in gh sha256sum awk mktemp; do
  command -v "$tool" >/dev/null || { echo "Required command: $tool" >&2; exit 1; }
done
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
if ! tag=$(gh release view --repo "$repo" --json tagName --jq .tagName); then
  echo "Failed to read latest release from $repo. Authenticate with: gh auth login" >&2
  exit 1
fi
[[ $tag =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Invalid stable release: $tag" >&2; exit 1; }
version=${tag#v}
case "$mode" in
  --arch) asset="CatHub-${version}-archlinux-x86_64.pkg.tar.zst" ;;
  --deb) asset="CatHub-${version}-linux-amd64.deb" ;;
  --rpm) asset="CatHub-${version}-linux-x86_64.rpm" ;;
  --appimage) asset="CatHub-${version}-linux-amd64.AppImage" ;;
esac
work_dir=$(mktemp -d)
trap 'rm -rf -- "$work_dir"' EXIT
gh release download "$tag" --repo "$repo" --pattern "$asset" --pattern SHA256SUMS.txt --dir "$work_dir"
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
