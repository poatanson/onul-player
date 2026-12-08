// 현재 운영체제용 설치 파일을 만든다. 내려받는 도구는 프로젝트의 .cache 에만 둔다.
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const flag = { win32: '--win', darwin: '--mac', linux: '--linux' }[process.platform];
if (!flag) {
  console.error(`[오류] 지원하지 않는 운영체제입니다: ${process.platform}`);
  process.exit(1);
}

const release = join(root, 'release');
rmSync(release, { recursive: true, force: true });

const cli = createRequire(import.meta.url).resolve('electron-builder/cli.js');
const { status } = spawnSync(process.execPath, [cli, flag, '--publish', 'never'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_BUILDER_CACHE: join(root, '.cache', 'electron-builder'),
    electron_config_cache: join(root, '.cache', 'electron'),
  },
});
if (status !== 0) process.exit(status ?? 1);

console.log('\n만들어진 설치 파일:');
for (const name of readdirSync(release).filter((file) => /\.(exe|dmg|AppImage)$/.test(file))) {
  console.log(`  ${join(release, name)} (${(statSync(join(release, name)).size / 1024 / 1024).toFixed(1)} MB)`);
}
