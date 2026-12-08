const TIME_LINE =
  /^\s*(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})\s*-->\s*(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})(.*)$/;

const stripBom = (text: string): string => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

function vttTime(h: string | undefined, m: string, s: string, ms: string): string {
  return `${pad(Number(h ?? 0))}:${pad(Number(m))}:${pad(Number(s))}.${ms.padEnd(3, '0')}`;
}

/** SRT 본문의 태그 중 VTT가 이해하는 b/i/u만 남기고, 나머지 <, >, & 는 글자로 바꾼다. */
function convertText(text: string): { text: string; top: boolean } {
  const top = /\{\\an[789]\}/.test(text);
  const withoutAss = text.replace(/\{\\[^}]*\}/g, '');
  const withoutFont = withoutAss.replace(/<\/?font[^>]*>/gi, '');
  const kept: string[] = [];
  const marked = withoutFont.replace(/<(\/?)([biu])>/gi, (_m, slash: string, tag: string) => {
    kept.push(`<${slash}${tag.toLowerCase()}>`);
    return `\u0001${kept.length - 1}\u0002`;
  });
  const escaped = marked
    .replace(/&(?!(?:amp|lt|gt|nbsp|lrm|rlm);)/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  // 바로 위에서 넣은 자리표시자(제어 문자)를 태그로 되돌린다.
  // eslint-disable-next-line no-control-regex
  return { text: escaped.replace(/\u0001(\d+)\u0002/g, (_m, i: string) => kept[Number(i)] ?? ''), top };
}

export interface ConvertedSubtitle {
  vtt: string;
  cueCount: number;
}

export function srtToVtt(source: string): ConvertedSubtitle {
  const lines = stripBom(source).replace(/\r\n?/g, '\n').split('\n');
  const cues: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const match = TIME_LINE.exec(lines[i] ?? '');
    if (!match) {
      i++;
      continue;
    }
    const [, h1, m1 = '0', s1 = '0', ms1 = '0', h2, m2 = '0', s2 = '0', ms2 = '0'] = match;
    i++;
    const body: string[] = [];
    while (i < lines.length) {
      const line = lines[i] ?? '';
      if (TIME_LINE.test(line)) {
        // 빈 줄 없이 다음 자막이 이어진 경우: 마지막 줄은 다음 자막의 번호다.
        if (/^\s*\d+\s*$/.test(body.at(-1) ?? '')) body.pop();
        break;
      }
      if (line.trim() === '') break;
      body.push(line);
      i++;
    }
    const { text, top } = convertText(body.join('\n'));
    if (text.trim() === '') continue;
    const settings = top ? ' line:5%' : '';
    cues.push(`${vttTime(h1, m1, s1, ms1)} --> ${vttTime(h2, m2, s2, ms2)}${settings}\n${text}`);
  }
  return { vtt: `WEBVTT\n\n${cues.join('\n\n')}\n`, cueCount: cues.length };
}

/** 확장자가 아니라 내용으로 VTT/SRT를 구분한다. */
export function toVtt(source: string): ConvertedSubtitle {
  const text = stripBom(source);
  if (/^WEBVTT(?:[ \t\n\r]|$)/.test(text)) {
    const normalized = text.replace(/\r\n?/g, '\n');
    const cueCount = normalized.split('\n').filter((line) => TIME_LINE.test(line)).length;
    return { vtt: normalized, cueCount };
  }
  return srtToVtt(text);
}
