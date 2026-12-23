import { describe, expect, it } from 'vitest';
import { pkgbuild, srcinfo } from './aur-package.mjs';

const release = {
  version: '1.2.3',
  amd64: 'a'.repeat(64),
  arm64: 'b'.repeat(64),
  license: 'c'.repeat(64),
};

/** The value(s) a PKGBUILD variable holds, with $pkgver filled in. */
function variable(text, name) {
  const [, raw] = new RegExp(`^${name}=(.*)$`, 'm').exec(text);
  const version = /^pkgver=(.*)$/m.exec(text)[1];
  const values = raw.startsWith('(') ? raw.slice(1, -1).match(/'[^']*'|"[^"]*"/g) : [raw];
  return values.map((v) => v.replace(/^['"]|['"]$/g, '').replace(/\$\{?pkgver\}?/g, version));
}

describe('the AUR package files', () => {
  it('say the same in PKGBUILD and .SRCINFO, field by field', () => {
    const build = pkgbuild(release);
    const info = srcinfo(release);
    const listed = [...info.matchAll(/^\t(\S+) = (.*)$/gm)];
    const names = [...new Set(listed.map(([, name]) => name))];
    const assigned = [...build.matchAll(/^(\w+)=/gm)].map(([, name]) => name);
    expect([...names, 'pkgname'].sort()).toEqual(assigned.sort());
    for (const name of names) {
      const values = listed.filter(([, key]) => key === name).map(([, , value]) => value);
      expect(values, name).toEqual(variable(build, name));
    }
  });

  it('pin each architecture to the hash of its own .deb', () => {
    const info = srcinfo(release);
    expect(info).toMatch(
      /source_x86_64 = \S+\/v1\.2\.3\/tmuxy_1\.2\.3_amd64\.deb\n\tsha256sums_x86_64 = a{64}\n/,
    );
    expect(info).toMatch(
      /source_aarch64 = \S+\/v1\.2\.3\/tmuxy_1\.2\.3_arm64\.deb\n\tsha256sums_aarch64 = b{64}\n/,
    );
  });

  it('refuse a pre-release version and a hash that is not one', () => {
    expect(() => pkgbuild({ ...release, version: '1.2.3-rc.1' })).toThrow('not a release version');
    expect(() => pkgbuild({ ...release, version: "1.2.3'; id" })).toThrow('not a release version');
    expect(() => srcinfo({ ...release, arm64: '' })).toThrow('not a sha256 for arm64');
  });
});
