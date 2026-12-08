import { open, type FileHandle } from 'node:fs/promises';

const WINDOW = 256 * 1024;

/**
 * 파일을 통째로 읽지 않고 필요한 구간만 읽는 리더.
 * 최근에 읽은 구간(256KB)을 하나만 들고 있어서 순차 탐색이 빠르다.
 */
export class RandomReader {
  private window: Buffer = Buffer.alloc(0);
  private windowStart = 0;

  private constructor(
    private readonly handle: FileHandle,
    readonly size: number,
  ) {}

  static async open(path: string): Promise<RandomReader> {
    const handle = await open(path, 'r');
    try {
      const { size } = await handle.stat();
      return new RandomReader(handle, size);
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  /** [position, position+length) 중 파일에 실제로 있는 만큼만 돌려준다. */
  async read(position: number, length: number): Promise<Buffer> {
    const start = Math.max(0, position);
    const end = Math.min(this.size, start + length);
    if (end <= start) return Buffer.alloc(0);
    const inWindow = start >= this.windowStart && end <= this.windowStart + this.window.length;
    if (!inWindow) {
      const want = Math.min(this.size - start, Math.max(length, WINDOW));
      const buffer = Buffer.allocUnsafe(want);
      let filled = 0;
      while (filled < want) {
        const { bytesRead } = await this.handle.read(buffer, filled, want - filled, start + filled);
        if (bytesRead === 0) break;
        filled += bytesRead;
      }
      this.window = buffer.subarray(0, filled);
      this.windowStart = start;
    }
    const offset = start - this.windowStart;
    return this.window.subarray(offset, offset + (end - start));
  }

  close(): Promise<void> {
    return this.handle.close();
  }
}
