// ffmpeg로 테스트 영상을 만든다. 결과는 tests/fixtures 에만 저장한다.
import { execFileSync, spawnSync } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tests', 'fixtures');
const force = process.argv.includes('--force');

function findFfmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    const bundled = createRequire(import.meta.url)('ffmpeg-static');
    if (bundled && existsSync(bundled)) return bundled;
  } catch {
    // PATH의 ffmpeg로 넘어간다.
  }
  if (spawnSync('ffmpeg', ['-version']).status === 0) return 'ffmpeg';
  console.error('[오류] ffmpeg를 찾을 수 없습니다. `npm install`을 다시 실행하거나 FFMPEG_PATH 환경 변수를 지정하세요.');
  process.exit(1);
}

const ffmpeg = findFfmpeg();
const encoders = execFileSync(ffmpeg, ['-hide_banner', '-encoders'], { encoding: 'utf8' });
const required = ['libvpx', 'libvpx-vp9', 'libaom-av1', 'libx264', 'libx265', 'aac', 'ac3', 'libopus', 'libvorbis'];
const missing = required.filter((name) => !new RegExp(`^ [VA]\\S{5} ${name} `, 'm').test(encoders));
if (missing.length > 0) {
  console.error(`[오류] ffmpeg에 필요한 인코더가 없습니다: ${missing.join(', ')}`);
  process.exit(1);
}

const stamp = join(out, '.complete');
if (existsSync(stamp) && !force) {
  console.log('테스트 영상이 이미 있습니다. 다시 만들려면 --force 를 붙이세요.');
  process.exit(0);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const input = (seconds = 12) => [
  '-f', 'lavfi', '-i', `testsrc2=size=320x180:rate=24:duration=${seconds}`,
  '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${seconds}`,
];
const vp8 = ['-c:v', 'libvpx', '-b:v', '300k', '-deadline', 'realtime', '-cpu-used', '8', '-g', '24'];
const vp9 = ['-c:v', 'libvpx-vp9', '-b:v', '300k', '-deadline', 'realtime', '-cpu-used', '8', '-g', '24'];
const av1 = ['-c:v', 'libaom-av1', '-b:v', '300k', '-usage', 'realtime', '-cpu-used', '8', '-g', '24'];
const h264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '24'];
const h265 = ['-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1', '-x265-params', 'log-level=error'];
const opus = ['-c:a', 'libopus', '-b:a', '64k'];
const vorbis = ['-c:a', 'libvorbis', '-q:a', '2'];
const aac = ['-c:a', 'aac', '-b:a', '96k'];

function target(name) {
  const path = join(out, name);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

function run(name, args, inputArgs = input()) {
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...inputArgs, ...args, target(name)], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  console.log(`  생성: ${name}`);
}

/** 표준 출력으로 내보내면 ffmpeg가 되돌아가 쓸 수 없어 Duration과 Cues가 없는 녹화형 파일이 된다. */
function runPiped(name, args, inputArgs = input()) {
  const fd = openSync(target(name), 'w');
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...inputArgs, ...args, 'pipe:1'], {
      stdio: ['ignore', fd, 'inherit'],
    });
  } finally {
    closeSync(fd);
  }
  console.log(`  생성: ${name}`);
}

function put(name, data) {
  writeFileSync(target(name), data);
  console.log(`  생성: ${name}`);
}

const noise = (i) => (Math.imul(i + 1, 2654435761) >>> 24) & 0xff;

console.log(`ffmpeg: ${ffmpeg}`);

// 1) 지원 형식
run('vp8_vorbis.webm', [...vp8, ...vorbis]);
run('vp9_opus.webm', [...vp9, ...opus]);
run('av1_opus.webm', [...av1, ...opus]);
run('h264_aac.mp4', [...h264, ...aac]);
run('audio_only.webm', ['-map', '1:a', ...opus]);

// 2) duration이 없는 녹화형 파일
runPiped('live_vp9_opus.webm', [...vp9, ...opus, '-f', 'webm']);
runPiped('live_vp8_vorbis.webm', [...vp8, ...vorbis, '-f', 'webm']);
runPiped('live_audio_only.webm', ['-map', '1:a', ...opus, '-f', 'webm']);
runPiped('fragmented_h264_aac.mp4', [...h264, ...aac, '-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof']);

// 3) 손상·비정상 파일
const live = readFileSync(join(out, 'live_vp9_opus.webm'));
const mp4 = readFileSync(join(out, 'h264_aac.mp4'));
const webm = readFileSync(join(out, 'vp9_opus.webm'));
put('live_truncated.webm', live.subarray(0, Math.floor(live.length * 0.6)));
put('empty.webm', Buffer.alloc(0));
put('garbage.webm', Buffer.from(Array.from({ length: 64 * 1024 }, (_, i) => noise(i))));
put('text_renamed.webm', '이 파일은 동영상이 아니라 텍스트입니다.\n'.repeat(200));
put('no_moov.mp4', mp4.subarray(0, Math.floor(mp4.length * 0.6)));
put('header_only.webm', webm.subarray(0, 200));
{
  // 트랙 정보는 정상이지만 영상 데이터가 전부 깨진 파일
  const broken = Buffer.from(webm);
  const firstCluster = broken.indexOf(Buffer.from([0x1f, 0x43, 0xb6, 0x75]));
  for (let i = firstCluster; i < broken.length; i++) broken[i] = noise(i);
  put('broken_clusters.webm', broken);
}
{
  // 앞부분은 정상이고 가운데 일부만 깨진 파일
  const broken = Buffer.from(webm);
  const from = Math.floor(broken.length * 0.4);
  for (let i = from; i < from + 4096; i++) broken[i] = noise(i);
  put('broken_middle.webm', broken);
}

// 4) 지원하지 않는 코덱·컨테이너
run('hevc_aac.mp4', [...h265, ...aac], input(3));
run('h264_ac3.mp4', [...h264, '-c:a', 'ac3'], input(4));
run('mpeg4.avi', ['-c:v', 'mpeg4', '-c:a', 'libmp3lame'], input(3));
run('mpeg4_video.mp4', ['-c:v', 'mpeg4', ...aac], input(3));
run('flv1.flv', ['-c:v', 'flv1', '-ar', '44100', '-c:a', 'libmp3lame'], input(3));

// 5) 이름·경로: 한글, 공백, 특수문자, 확장자 없음(MIME 빈 값), 잘못된 확장자
copyFileSync(join(out, 'vp9_opus.webm'), join(out, 'noextension'));
copyFileSync(join(out, 'vp9_opus.webm'), join(out, 'webm_named_as.mp4'));
const ko = '한글 폴더 #1 & 100%';
copyFileSync(join(out, 'vp8_vorbis.webm'), target(join(ko, '영상 10.webm')));
copyFileSync(join(out, 'vp9_opus.webm'), target(join(ko, '영상 2.webm')));
copyFileSync(join(out, 'h264_aac.mp4'), target(join(ko, '영상 1.mp4')));
put(join(ko, '메모.txt'), '동영상이 아닌 파일');

// 6) 자막
/** UTF-8 문자열을 CP949로 바꾼다(테스트 전용). */
function toCp949(text) {
  const decoder = new TextDecoder('euc-kr');
  const table = new Map();
  for (let hi = 0x81; hi <= 0xfe; hi++) {
    for (let lo = 0x41; lo <= 0xfe; lo++) {
      const ch = decoder.decode(Uint8Array.of(hi, lo));
      if (ch.length === 1 && ch !== '�' && !table.has(ch)) table.set(ch, [hi, lo]);
    }
  }
  // Node의 ICU는 CP949 확장 글자를 모르므로 직접 넣는다. (Electron은 정상 해석한다)
  table.set('똠', [0x8c, 0x63]);
  const bytes = [];
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code < 0x80) bytes.push(code);
    else bytes.push(...(table.get(ch) ?? [0x3f]));
  }
  return Buffer.from(bytes);
}
const srt = [
  '1', '00:00:00,500 --> 00:00:03,000', '안녕하세요, 첫 번째 자막입니다.', '',
  '2', '00:00:04,000 --> 00:00:06,500', '<i>두 번째</i> 자막 <font color="#ff0000">똠방각하</font>', '둘째 줄 & 기호 < >', '',
  '3', '00:00:08,000 --> 00:00:11,000', '{\\an8}위쪽 자막', '',
].join('\r\n');
const vtt = 'WEBVTT\n\n00:00.500 --> 00:03.000\nEnglish subtitle one\n\n00:04.000 --> 00:06.500 line:10%\n<b>English</b> subtitle two\n';
copyFileSync(join(out, 'vp9_opus.webm'), join(out, '자막 영상.webm'));
put('자막 영상.srt', toCp949(srt));
put('자막 영상.en.vtt', vtt);
put('별도 자막.srt', '﻿' + srt.replace('첫 번째', '따로 연'));
put('utf16.srt', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(srt, 'utf16le')]));
put('broken.srt', '자막 형식이 아닌 내용');

// 7) 큰 파일(2.5GB): mdat와 moov 사이에 빈 free 상자를 넣어 크기만 키운다.
//    희소 파일이라 실제 디스크는 거의 쓰지 않는다.
{
  let moovStart = -1;
  for (let p = 0; p + 8 <= mp4.length; ) {
    const size = mp4.readUInt32BE(p);
    if (mp4.toString('latin1', p + 4, p + 8) === 'moov') moovStart = p;
    if (size < 8) break;
    p += size;
  }
  const head = mp4.subarray(0, moovStart);
  const tail = mp4.subarray(moovStart);
  const gap = 2_500_000_000;
  const path = target('big_2.5GB.mp4');
  closeSync(openSync(path, 'w'));
  const sparse = process.platform !== 'win32' || spawnSync('fsutil', ['sparse', 'setflag', path]).status === 0;
  if (sparse) {
    const fd = openSync(path, 'r+');
    const free = Buffer.alloc(16);
    free.writeUInt32BE(1, 0);
    free.write('free', 4, 'latin1');
    free.writeBigUInt64BE(BigInt(gap), 8);
    writeSync(fd, head, 0, head.length, 0);
    writeSync(fd, free, 0, free.length, head.length);
    writeSync(fd, tail, 0, tail.length, head.length + gap);
    closeSync(fd);
    console.log('  생성: big_2.5GB.mp4 (희소 파일)');
  } else {
    rmSync(path);
    console.warn('  건너뜀: big_2.5GB.mp4 (희소 파일을 만들 수 없는 디스크)');
  }
}

writeFileSync(stamp, new Date().toISOString());
console.log('테스트 영상 준비 완료');
