#!/usr/bin/env bash
set -euo pipefail

# Build-time downloads only. Digests are reviewed together with version bumps;
# no mutable installer/latest manifest is executed at workspace startup.
case "${TARGETARCH:-$(uname -m)}" in
  amd64|x86_64)
    herdr_arch=x86_64
    herdr_sha=14d9e8bc8b4a9e0118d77c32266f76d461f09b40342eb23752960bd89f59929d
    bun_arch=x64-baseline
    bun_sha=95e57eecbe15d4570b0353bad0e9eee33656c8a4e533aee867781adbe2da701d
    ;;
  arm64|aarch64)
    herdr_arch=aarch64
    herdr_sha=17d7536f2da50859523680ef279dffcac8e4a235f4e46fe8da6c2ec44141897c
    bun_arch=aarch64
    bun_sha=24f0230bcb70747cf48920197a22ba4e057d67636381a3a764b6a77f7062f159
    ;;
  *) echo "Unsupported runtime architecture" >&2; exit 1 ;;
esac
temporary="$(mktemp -d)"
trap 'rm -rf -- "$temporary"' EXIT
download() {
  curl --fail --silent --show-error --location --retry 3 --connect-timeout 10 --max-time 180 \
    --proto '=https' --proto-redir '=https' "$1" -o "$2"
  printf '%s  %s\n' "$3" "$2" | sha256sum --check --status
}
destination=/usr/local/share/herdr/home-bin
mkdir -p "$destination"
download "https://github.com/herdrdev/herdr/releases/download/v0.9.5/herdr-linux-$herdr_arch" "$temporary/herdr" "$herdr_sha"
install -m 0755 "$temporary/herdr" "$destination/herdr"
download "https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-linux-$bun_arch.zip" "$temporary/bun.zip" "$bun_sha"
unzip -q "$temporary/bun.zip" -d "$temporary"
install -m 0755 "$temporary/bun-linux-$bun_arch/bun" "$destination/bun"
ref=v0.5.19
download "https://raw.githubusercontent.com/ovis-sh/ovis/4f89e4a9521010953ed981c41ba93e6733f4ded4/install.sh" "$temporary/install.sh" f2aea053718d70828646877848000fb8a8d33be8f5c9b1ce9ef0e2a5064a846e
install -m 0644 "$temporary/install.sh" /usr/local/share/herdr/ovis-install.sh
printf '%s\n' "$ref" > /usr/local/share/herdr/ovis-ref

# Preserve the existing rename migration for homes with the legacy plugin ID.
legacy_ref=5761411a0c784d104591b6df3ae007de68a494dc
download "https://raw.githubusercontent.com/ovis-sh/ovis/$legacy_ref/install.sh" "$temporary/install.sh" 69d31a8b0104ee8e97858cf1c4bc2b819ae0f7873e1c1d3d8dfb88200b5066b8
install -m 0644 "$temporary/install.sh" /usr/local/share/herdr/ovis-legacy-install.sh
printf '%s\n' "$legacy_ref" > /usr/local/share/herdr/ovis-legacy-ref
