#!/usr/bin/env node
/**
 * The AUR package `tmuxy-bin`: the release's .deb, unpacked for Arch.
 *
 * Writes PKGBUILD and .SRCINFO, the two files an AUR repository holds. The
 * AUR reads .SRCINFO and never runs the PKGBUILD, so both come from the same
 * values here; `makepkg --printsrcinfo` on the PKGBUILD prints this .SRCINFO.
 *
 * Usage: aur-package.mjs <version> <sha256 amd64.deb> <sha256 arm64.deb> <LICENSE file> <out dir>
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = 'flplima/tmuxy';
const NAME = 'tmuxy-bin';
const DESC = 'A GUI for the tmux you already run, on the desktop and in the browser';
const URL = 'https://tmuxy.sh/';
const DEPENDS = ['tmux', 'webkit2gtk-4.1', 'gtk3', 'bash'];

/** Throws unless the version is one pacman takes and every hash is a sha256. */
function check({ version, amd64, arm64, license }) {
  // A pkgver holds no hyphen, so a pre-release version has no package.
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`not a release version: '${version}'`);
  for (const [name, sha] of Object.entries({ amd64, arm64, license })) {
    if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error(`not a sha256 for ${name}: '${sha}'`);
  }
}

export function pkgbuild(release) {
  check(release);
  const { version, amd64, arm64, license } = release;
  const deb = `https://github.com/${REPO}/releases/download/v$pkgver/tmuxy_\${pkgver}`;
  return `# Maintainer: Felipe Lima <https://github.com/flplima>
# Written by bin/ci/aur-package.mjs in ${REPO}, on every release.
pkgname=${NAME}
pkgver=${version}
pkgrel=1
pkgdesc='${DESC}'
arch=('x86_64' 'aarch64')
url='${URL}'
license=('MIT')
depends=(${DEPENDS.map((name) => `'${name}'`).join(' ')})
provides=('tmuxy')
conflicts=('tmuxy')
options=('!strip' '!debug')
source=("tmuxy-$pkgver-LICENSE::https://raw.githubusercontent.com/${REPO}/v$pkgver/LICENSE")
source_x86_64=("${deb}_amd64.deb")
source_aarch64=("${deb}_arm64.deb")
sha256sums=('${license}')
sha256sums_x86_64=('${amd64}')
sha256sums_aarch64=('${arm64}')

package() {
  bsdtar -xf data.tar.* -C "$pkgdir"
  install -Dm644 "tmuxy-$pkgver-LICENSE" "$pkgdir/usr/share/licenses/$pkgname/LICENSE"
}
`;
}

export function srcinfo(release) {
  check(release);
  const { version, amd64, arm64, license } = release;
  const deb = `https://github.com/${REPO}/releases/download/v${version}/tmuxy_${version}`;
  const fields = [
    ['pkgdesc', DESC],
    ['pkgver', version],
    ['pkgrel', '1'],
    ['url', URL],
    ['arch', 'x86_64'],
    ['arch', 'aarch64'],
    ['license', 'MIT'],
    ...DEPENDS.map((name) => ['depends', name]),
    ['provides', 'tmuxy'],
    ['conflicts', 'tmuxy'],
    ['options', '!strip'],
    ['options', '!debug'],
    [
      'source',
      `tmuxy-${version}-LICENSE::https://raw.githubusercontent.com/${REPO}/v${version}/LICENSE`,
    ],
    ['sha256sums', license],
    ['source_x86_64', `${deb}_amd64.deb`],
    ['sha256sums_x86_64', amd64],
    ['source_aarch64', `${deb}_arm64.deb`],
    ['sha256sums_aarch64', arm64],
  ];
  const body = fields.map(([key, value]) => `\t${key} = ${value}\n`).join('');
  return `pkgbase = ${NAME}\n${body}\npkgname = ${NAME}\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [version, amd64, arm64, licenseFile, out] = process.argv.slice(2);
  if (!out) {
    console.error('usage: aur-package.mjs <version> <amd64 sha> <arm64 sha> <LICENSE> <out dir>');
    process.exit(2);
  }
  const license = createHash('sha256').update(readFileSync(licenseFile)).digest('hex');
  const release = { version, amd64, arm64, license };
  writeFileSync(join(out, 'PKGBUILD'), pkgbuild(release));
  writeFileSync(join(out, '.SRCINFO'), srcinfo(release));
}
