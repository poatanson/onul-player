import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { root } from '../paths';

// 설치하지 않고는 레지스트리 결과를 볼 수 없으므로, 설치 스크립트가 쓰는 키와 값을 글자 그대로 확인한다.
const script = readFileSync(join(root, 'build', 'installer.nsh'), 'utf8');
const registry = script.split('\n').filter((line) => /^\s*(WriteReg|DeleteReg|ReadReg)/.test(line));

test('모든 레지스트리 키가 Software 아래의 올바른 경로다', () => {
  expect(registry.length).toBeGreaterThan(15);
  for (const line of registry) expect(line).toMatch(/SHELL_CONTEXT "Software\\[^"\\]+(\\[^"\\]+)*"/);
});

for (const ext of ['webm', 'mp4']) {
  test(`.${ext} 열기 명령에 실행 파일과 파일 경로가 모두 따옴표로 묶여 있다`, () => {
    const command = registry.filter((line) => line.includes(String.raw`"Software\Classes\OnulPlayer.${ext}\shell\open\command"`));
    expect(command).toHaveLength(1);
    expect(command[0]).toContain(`'"$appExe" "%1"'`);
    expect(script).toContain(String.raw`"Software\OnulPlayer\Capabilities\FileAssociations" ".${ext}" "OnulPlayer.${ext}"`);
  });
}

test('electron-builder 설정의 연결 이름이 설치 스크립트와 같다', () => {
  const config = readFileSync(join(root, 'electron-builder.yml'), 'utf8');
  for (const ext of ['webm', 'mp4']) expect(config).toMatch(new RegExp(`- ext: ${ext}\\s+name: OnulPlayer\\.${ext}\\b`));
});
