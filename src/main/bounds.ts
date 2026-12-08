import type { WindowBounds } from './store';

interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 모니터 구성이 바뀌어 화면 밖으로 나간 위치는 버리고 가운데에 띄운다. */
export function visibleBounds(saved: WindowBounds, areas: Area[]): { x?: number; y?: number; width: number; height: number } {
  const { width, height, x, y } = saved;
  if (x === undefined || y === undefined) return { width, height };
  const visible = areas.some((area) => {
    const overlapX = Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
    const titleVisible = y >= area.y - 8 && y < area.y + area.height - 40;
    return overlapX >= 120 && titleVisible;
  });
  return visible ? { x, y, width, height } : { width, height };
}

/** 화면 배율 때문에 생기는 반올림 오차(px) */
const ROUNDING = 2;

/**
 * 저장할 창 크기를 정한다. 배율이 125%처럼 정수가 아니면 요청한 값과 실제 값이 1~2px 달라지는데,
 * 실제 값을 그대로 저장하면 실행할 때마다 창이 조금씩 커진다. 그래서 사용자가 바꾼 값만 저장한다.
 */
export function boundsToSave(requested: Partial<Area> & { width: number; height: number }, created: Area, now: Area): Area {
  const pick = (key: keyof Area): number =>
    Math.abs(now[key] - created[key]) <= ROUNDING ? (requested[key] ?? now[key]) : now[key];
  return { x: pick('x'), y: pick('y'), width: pick('width'), height: pick('height') };
}
