export type PyodideStage =
  | 'idle'
  | 'loading-runtime'
  | 'loading-packages'
  | 'loading-fonts'
  | 'bootstrapping'
  | 'building-scene'
  | 'ready'
  | 'rendering'
  | 'error';

export interface PyodideProgress {
  stage: PyodideStage;
  message: string;
  percent: number;
}

export interface RenderedPyFrame {
  t: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

type ProgressListener = (progress: PyodideProgress) => void;

class PyodideWorkerClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private progressListeners = new Set<ProgressListener>();
  private activeScriptKey: string | null = null;
  private lastProgress: PyodideProgress = {
    stage: 'idle',
    message: '',
    percent: 0,
  };

  computeScriptKey(code: string, filename: string, artWidth = 420, artHeight = 560): string {
    return `${filename}:${artWidth}x${artHeight}:${code.length}:${code.slice(0, 64)}:${code.slice(-64)}`;
  }

  isScriptLoaded(code: string, filename: string, artWidth = 420, artHeight = 560): boolean {
    return this.activeScriptKey !== null && this.activeScriptKey === this.computeScriptKey(code, filename, artWidth, artHeight);
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(`${import.meta.env.BASE_URL}pyodide-worker.js?v=15`);
    worker.onmessage = (event: MessageEvent) => {
      const msg = event.data || {};
      if (msg.type === 'progress') {
        const next: PyodideProgress = {
          stage: msg.stage as PyodideStage,
          message: String(msg.message || ''),
          percent: Number(msg.percent || 0),
        };
        this.lastProgress = next;
        this.progressListeners.forEach((cb) => cb(next));
        return;
      }

      if (msg.type === 'preloaded') {
        const req = this.pending.get(msg.id);
        if (req) {
          this.pending.delete(msg.id);
          req.resolve(true);
        }
        return;
      }

      if (msg.type === 'script-ready') {
        const req = this.pending.get(msg.id);
        if (req) {
          this.pending.delete(msg.id);
          req.resolve(msg.info);
        }
        return;
      }

      if (msg.type === 'frame') {
        const req = this.pending.get(msg.id);
        if (req) {
          this.pending.delete(msg.id);
          req.resolve({
            t: Number(msg.t),
            width: Number(msg.width),
            height: Number(msg.height),
            rgba: new Uint8ClampedArray(msg.rgba as ArrayBuffer),
          } satisfies RenderedPyFrame);
        }
        return;
      }

      if (msg.type === 'error') {
        const err = new Error(String(msg.error || 'حدث خطأ أثناء تشغيل بيئة بايثون'));
        if (msg.id !== undefined) {
          const req = this.pending.get(msg.id);
          if (req) {
            this.pending.delete(msg.id);
            req.reject(err);
          }
        } else {
          this.lastProgress = {
            stage: 'error',
            message: err.message,
            percent: 0,
          };
          this.progressListeners.forEach((cb) => cb(this.lastProgress));
        }
      }
    };

    worker.onerror = (event) => {
      const err = new Error(event.message || 'تعذّر بدء تشغيل محرّك بايثون في المتصفح');
      this.pending.forEach((req) => req.reject(err));
      this.pending.clear();
      this.lastProgress = { stage: 'error', message: err.message, percent: 0 };
      this.progressListeners.forEach((cb) => cb(this.lastProgress));
    };

    this.worker = worker;
    return worker;
  }

  onProgress(listener: ProgressListener): () => void {
    this.progressListeners.add(listener);
    if (this.lastProgress.stage !== 'idle') {
      listener(this.lastProgress);
    }
    return () => {
      this.progressListeners.delete(listener);
    };
  }

  getProgress(): PyodideProgress {
    return this.lastProgress;
  }

  private call<T>(payload: Record<string, unknown>): Promise<T> {
    const worker = this.ensureWorker();
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
      });
      worker.postMessage({ ...payload, id });
    });
  }

  preload(): void {
    if (this.lastProgress.stage !== 'idle') return;
    const worker = this.ensureWorker();
    const id = this.nextId++;
    this.pending.set(id, {
      resolve: () => {},
      reject: () => {},
    });
    worker.postMessage({ type: 'preload', id });
  }

  async initScript(params: {
    code: string;
    filename: string;
    artWidth?: number;
    artHeight?: number;
  }): Promise<{ mode: string; username: string; skipped?: boolean }> {
    const artWidth = params.artWidth ?? 420;
    const artHeight = params.artHeight ?? 560;
    const key = this.computeScriptKey(params.code, params.filename, artWidth, artHeight);
    if (this.activeScriptKey === key) {
      return { mode: 'cached', username: '', skipped: true };
    }
    const info = await this.call<{ mode: string; username: string; skipped?: boolean }>({
      type: 'init-script',
      code: params.code,
      filename: params.filename,
      artWidth,
      artHeight,
    });
    this.activeScriptKey = key;
    return info;
  }

  renderFrame(params: {
    t: number;
    duration: number;
    width: number;
    height: number;
    username: string;
    showCode: boolean;
    showGlow: boolean;
    code?: string;
    filename?: string;
    artWidth?: number;
    artHeight?: number;
  }): Promise<RenderedPyFrame> {
    return this.call<RenderedPyFrame>({
      type: 'render-frame',
      ...params,
    });
  }

  dispose(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    this.activeScriptKey = null;
    this.pending.forEach((req) => req.reject(new Error('تم إيقاف محرّك بايثون')));
    this.pending.clear();
  }
}

export const pyodideClient = new PyodideWorkerClient();

export function drawRgbaToCanvas(
  canvas: HTMLCanvasElement,
  frame: RenderedPyFrame
): void {
  if (canvas.width !== frame.width || canvas.height !== frame.height) {
    canvas.width = frame.width;
    canvas.height = frame.height;
  }
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  const rgba = frame.rgba as Uint8ClampedArray<ArrayBuffer>;
  const imgData = new ImageData(rgba, frame.width, frame.height);
  ctx.putImageData(imgData, 0, 0);
}

export function drawBitmapToCanvas(
  canvas: HTMLCanvasElement,
  bitmap: ImageBitmap
): void {
  if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
  }
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  ctx.drawImage(bitmap, 0, 0);
}
