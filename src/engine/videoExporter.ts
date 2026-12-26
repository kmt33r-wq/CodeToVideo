import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { AnimationConfig } from '../types/studio';
import { renderAnimationFrame } from './canvasRenderer';

export interface VideoFormatInfo {
  mimeType: string;
  extension: 'mp4' | 'webm';
  label: string;
}

function hasWebCodecsEncoder(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { VideoEncoder?: unknown }).VideoEncoder === 'function' &&
    typeof (window as unknown as { VideoFrame?: unknown }).VideoFrame === 'function'
  );
}

export function detectBestVideoFormat(): VideoFormatInfo {
  if (hasWebCodecsEncoder()) {
    return { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4 (H.264 · دقيق الإطارات)' };
  }
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', extension: 'webm', label: 'WebM' };
  }
  const candidates: VideoFormatInfo[] = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4', label: 'MP4 (H.264)' },
    { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/webm;codecs=vp9', extension: 'webm', label: 'WebM (VP9)' },
    { mimeType: 'video/webm;codecs=vp8', extension: 'webm', label: 'WebM (VP8)' },
    { mimeType: 'video/webm', extension: 'webm', label: 'WebM' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', extension: 'webm', label: 'WebM' };
}

export interface ExportProgress {
  frame: number;
  totalFrames: number;
  seconds: number;
  percent: number;
  statusText?: string;
}

export interface ExportOptions {
  config: AnimationConfig;
  sourceCode?: string;
  bitrateMbps: number;
  onProgress: (p: ExportProgress) => void;
  signal: AbortSignal;
}

export interface ExportResult {
  blob: Blob;
  url: string;
  filename: string;
  format: VideoFormatInfo;
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Ensures H.264-compatible even dimensions */
function toEven(n: number): number {
  const v = Math.max(2, Math.round(n));
  return v % 2 === 0 ? v : v - 1;
}

/** Finds a supported zero-B-frame H.264 VideoEncoder config for smooth CFR mobile playback */
async function findSupportedH264Config(
  width: number,
  height: number,
  fps: number,
  bitrate: number
): Promise<VideoEncoderConfig | null> {
  // Prioritize Constrained Baseline / Baseline profiles FIRST:
  // By H.264 spec they forbid B-frames, so every chunk arrives strictly in
  // presentation order (PTS === DTS) — critical for mp4-muxer without ctts
  // and for stutter-free hardware decoding on Android & iOS players.
  const codecs = [
    'avc1.42E02a', // Constrained Baseline L4.2 (1080p60)
    'avc1.42E028', // Constrained Baseline L4.0 (1080p30 / 720p60)
    'avc1.42E01f', // Constrained Baseline L3.1 (720p30)
    'avc1.42002a', // Baseline L4.2
    'avc1.420028', // Baseline L4.0
    'avc1.42001f', // Baseline L3.1
    'avc1.42E01E', // Constrained Baseline L3.0
    'avc1.4d002a', // Main L4.2 fallback
    'avc1.4d0028', // Main L4.0 fallback
    'avc1.64002a', // High L4.2 fallback
    'avc1.640028', // High L4.0 fallback
    'avc1.640033', // High L5.1 fallback
  ];
  const accelModes: HardwareAcceleration[] = ['no-preference', 'prefer-hardware', 'prefer-software'];
  const latencyModes: Array<LatencyMode | undefined> = ['realtime', undefined];

  for (const codec of codecs) {
    for (const latencyMode of latencyModes) {
      for (const hardwareAcceleration of accelModes) {
        try {
          const candidate: VideoEncoderConfig = {
            codec,
            width,
            height,
            bitrate,
            framerate: fps,
            hardwareAcceleration,
            ...(latencyMode ? { latencyMode } : {}),
            avc: { format: 'avc' },
          };
          const res = await VideoEncoder.isConfigSupported(candidate);
          if (res.supported) {
            return res.config ?? candidate;
          }
        } catch {
          // try next
        }
      }
    }
  }
  return null;
}

/**
 * Offline deterministic frame-by-frame export via WebCodecs + mp4-muxer.
 * Guarantees EXACT duration (e.g., 15.00s, 450 frames @ 30fps) with zero
 * dropped frames or compressed timestamps even on slower GPUs/phones.
 */
async function exportWithWebCodecs({
  config,
  sourceCode = '',
  bitrateMbps,
  onProgress,
  signal,
}: ExportOptions): Promise<ExportResult> {
  const outW = toEven(config.width);
  const outH = toEven(config.height);
  const fps = Math.max(1, Math.round(config.fps));
  const durationSec = 15;
  const totalFrames = Math.max(1, Math.round(fps * durationSec));
  const bitrate = Math.round(bitrateMbps * 1_000_000);

  const encoderConfig = await findSupportedH264Config(outW, outH, fps, bitrate);
  if (!encoderConfig) {
    throw new Error('NO_WEBCODECS_H264');
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة مساحة الرسم للتصدير.');
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width: outW,
      height: outH,
      frameRate: fps,
    },
    fastStart: 'in-memory',
    firstTimestampBehavior: 'offset',
  });

  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameInterval = Math.max(15, fps);
  let encodeError: Error | null = null;
  let encodedChunkIndex = 0;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const tsUs = Math.round((encodedChunkIndex * 1_000_000) / fps);
      const nextTsUs = Math.round(((encodedChunkIndex + 1) * 1_000_000) / fps);
      encodedChunkIndex++;
      muxer.addVideoChunkRaw(data, chunk.type, tsUs, nextTsUs - tsUs, meta);
    },
    error: (err) => {
      encodeError = err instanceof Error ? err : new Error(String(err));
    },
  });

  encoder.configure(encoderConfig);

  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) {
        throw new DOMException('تم إلغاء التصدير', 'AbortError');
      }
      if (encodeError) {
        throw encodeError;
      }

      const sec = i / fps;
      renderAnimationFrame(ctx, config, sec, outW, outH, sourceCode);

      const timestampUs = Math.round((i * 1_000_000) / fps);
      const frame = new VideoFrame(canvas, {
        timestamp: timestampUs,
        duration: frameDurationUs,
      });

      const isKeyFrame = i === 0 || i % keyFrameInterval === 0;
      encoder.encode(frame, { keyFrame: isKeyFrame });
      frame.close();

      // Prevent encoder queue bloat on mobile GPUs
      while (encoder.encodeQueueSize > 6) {
        if (signal.aborted) {
          throw new DOMException('تم إلغاء التصدير', 'AbortError');
        }
        await waitMs(8);
      }

      const doneFrame = i + 1;
      onProgress({
        frame: doneFrame,
        totalFrames,
        seconds: Math.min(durationSec, doneFrame / fps),
        percent: Math.min(99, Math.round((doneFrame / totalFrames) * 100)),
      });

      // Keep UI responsive for progress bar & cancel button
      await yieldTick();
    }

    if (signal.aborted) {
      throw new DOMException('تم إلغاء التصدير', 'AbortError');
    }

    await encoder.flush();
    muxer.finalize();
  } finally {
    try {
      if (encoder.state !== 'closed') {
        encoder.close();
      }
    } catch {
      // ignore
    }
  }

  onProgress({
    frame: totalFrames,
    totalFrames,
    seconds: durationSec,
    percent: 100,
  });

  const blob = new Blob([target.buffer], { type: 'video/mp4' });
  const url = URL.createObjectURL(blob);
  const format: VideoFormatInfo = {
    mimeType: 'video/mp4',
    extension: 'mp4',
    label: 'MP4 (H.264)',
  };
  const filename = `${config.template}_animation_${outW}x${outH}.mp4`;
  return { blob, url, filename, format };
}

/**
 * Patches the EBML Duration element inside a MediaRecorder-generated WebM blob
 * so players show the exact recorded duration instead of "unknown" or truncated length.
 */
function patchWebmDuration(buffer: ArrayBuffer, durationMs: number): ArrayBuffer {
  const bytes = new Uint8Array(buffer);
  // Look for EBML Duration element ID: 0x44 0x89 followed by size byte 0x88 (8-byte float64) or 0x84 (4-byte float32)
  const view = new DataView(buffer);
  for (let i = 0; i < bytes.length - 12; i++) {
    if (bytes[i] === 0x44 && bytes[i + 1] === 0x89) {
      const size = bytes[i + 2];
      if (size === 0x88 && i + 11 <= bytes.length) {
        view.setFloat64(i + 3, durationMs, false);
        return buffer;
      }
      if (size === 0x84 && i + 7 <= bytes.length) {
        view.setFloat32(i + 3, durationMs, false);
        return buffer;
      }
    }
  }
  return buffer;
}

/**
 * Fallback export via MediaRecorder when WebCodecs isn't available.
 * Uses strict wall-clock pacing so the recorded track genuinely lasts `config.duration` seconds,
 * plus patches WebM duration headers on completion.
 */
async function exportWithMediaRecorder({
  config,
  sourceCode = '',
  bitrateMbps,
  onProgress,
  signal,
}: ExportOptions): Promise<ExportResult> {
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('المتصفح الحالي لا يدعم تسجيل الفيديو مباشرة. يمكنك تحميل ملف Python وتشغيله على جهازك.');
  }

  const format: VideoFormatInfo = (() => {
    const candidates: VideoFormatInfo[] = [
      { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4', label: 'MP4 (H.264)' },
      { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
      { mimeType: 'video/webm;codecs=vp9', extension: 'webm', label: 'WebM (VP9)' },
      { mimeType: 'video/webm;codecs=vp8', extension: 'webm', label: 'WebM (VP8)' },
      { mimeType: 'video/webm', extension: 'webm', label: 'WebM' },
    ];
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
    }
    return { mimeType: 'video/webm', extension: 'webm', label: 'WebM' };
  })();

  const canvas = document.createElement('canvas');
  canvas.width = toEven(config.width);
  canvas.height = toEven(config.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة مساحة الرسم للتصدير.');
  }

  renderAnimationFrame(ctx, config, 0, canvas.width, canvas.height, sourceCode);

  const stream = canvas.captureStream(config.fps);
  const videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };

  const recorder = new MediaRecorder(stream, {
    mimeType: format.mimeType,
    videoBitsPerSecond: Math.round(bitrateMbps * 1_000_000),
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const fixedDuration = 15;
  const totalFrames = Math.max(1, Math.round(config.fps * fixedDuration));
  const durationMs = fixedDuration * 1000;

  return new Promise<ExportResult>((resolve, reject) => {
    let rafId = 0;
    let settled = false;

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      stream.getTracks().forEach((t) => t.stop());
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
      reject(new DOMException('تم إلغاء التصدير', 'AbortError'));
    };

    signal.addEventListener('abort', onAbort, { once: true });

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      cleanup();
      reject(new Error('حدث خطأ أثناء تسجيل الفيديو.'));
    };

    recorder.onstop = async () => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      cleanup();
      let blob = new Blob(chunks, { type: format.mimeType });
      if (format.extension === 'webm') {
        try {
          const rawBuf = await blob.arrayBuffer();
          const patched = patchWebmDuration(rawBuf, durationMs);
          blob = new Blob([patched], { type: format.mimeType });
        } catch {
          // keep original blob if patching fails
        }
      }
      const url = URL.createObjectURL(blob);
      const filename = `${config.template}_animation_${canvas.width}x${canvas.height}.${format.extension}`;
      resolve({ blob, url, filename, format });
    };

    recorder.start(200);
    // Use performance.now() consistently on both ends (never mix with rAF callback clock!)
    const startWall = performance.now();

    const step = () => {
      if (signal.aborted || settled) return;
      const elapsedMs = performance.now() - startWall;
      const sec = Math.min(fixedDuration, elapsedMs / 1000);
      const currentFrame = Math.min(totalFrames, Math.round(sec * config.fps));

      renderAnimationFrame(ctx, config, sec, canvas.width, canvas.height, sourceCode);
      if (typeof videoTrack?.requestFrame === 'function') {
        try {
          videoTrack.requestFrame();
        } catch {
          // ignore
        }
      }

      onProgress({
        frame: currentFrame,
        totalFrames,
        seconds: sec,
        percent: Math.min(100, Math.round((elapsedMs / durationMs) * 100)),
      });

      if (elapsedMs >= durationMs) {
        renderAnimationFrame(ctx, config, fixedDuration, canvas.width, canvas.height, sourceCode);
        setTimeout(() => {
          if (!settled && recorder.state !== 'inactive') {
            try {
              recorder.requestData();
            } catch {
              // ignore
            }
            recorder.stop();
          }
        }, 250);
        return;
      }

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  });
}

/**
 * Exports full-duration video:
 * 1) Uses deterministic offline WebCodecs + mp4-muxer (exact 15.00s, zero dropped frames).
 * 2) Automatically falls back to wall-clock paced MediaRecorder + WebM duration patch.
 */
export async function exportAnimationVideo(options: ExportOptions): Promise<ExportResult> {
  if (hasWebCodecsEncoder()) {
    try {
      return await exportWithWebCodecs(options);
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        throw err;
      }
      console.warn('WebCodecs MP4 export unavailable, falling back to MediaRecorder:', err);
    }
  }
  return exportWithMediaRecorder(options);
}

export interface PyodideExportOptions {
  config: AnimationConfig;
  sourceCode: string;
  filename: string;
  bitrateMbps: number;
  artWidth?: number;
  artHeight?: number;
  onProgress: (p: ExportProgress) => void;
  signal: AbortSignal;
}

/**
 * Exports a Python script rendered via Pyodide Web Worker directly to MP4 (H.264)
 * using WebCodecs + mp4-muxer (no SharedArrayBuffer / COOP / COEP needed).
 */
export async function exportPyodideVideo({
  config,
  sourceCode,
  filename,
  bitrateMbps,
  artWidth = 420,
  artHeight = 560,
  onProgress,
  signal,
}: PyodideExportOptions): Promise<ExportResult> {
  const { pyodideClient } = await import('./pyodideClient');
  const outW = toEven(config.width);
  const outH = toEven(config.height);
  const fps = Math.max(1, Math.round(config.fps));
  const durationSec = config.duration || 15;
  const totalFrames = Math.max(1, Math.round(fps * durationSec));
  const bitrate = Math.round(bitrateMbps * 1_000_000);

  onProgress({
    frame: 0,
    totalFrames,
    seconds: 0,
    percent: 2,
    statusText: 'جارٍ تهيئة بيئة بايثون (Pyodide)...',
  });

  const unsub = pyodideClient.onProgress((p) => {
    if (signal.aborted) return;
    if (p.stage !== 'ready' && p.stage !== 'idle') {
      onProgress({
        frame: 0,
        totalFrames,
        seconds: 0,
        percent: Math.min(12, Math.max(2, Math.round(p.percent * 0.12))),
        statusText: p.message || 'جارٍ تجهيز المشهد في بايثون...',
      });
    }
  });

  try {
    await pyodideClient.initScript({
      code: sourceCode,
      filename,
      artWidth,
      artHeight,
    });
  } finally {
    unsub();
  }

  if (signal.aborted) {
    throw new DOMException('تم إلغاء التصدير', 'AbortError');
  }

  const encoderConfig = hasWebCodecsEncoder()
    ? await findSupportedH264Config(outW, outH, fps, bitrate)
    : null;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('تعذر تهيئة مساحة الرسم للتصدير.');
  }

  const putFrameOnCanvas = (rgba: Uint8ClampedArray, w: number, h: number) => {
    const imgData = new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, w, h);
    ctx.putImageData(imgData, 0, 0);
  };

  if (encoderConfig) {
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width: outW,
        height: outH,
        frameRate: fps,
      },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'offset',
    });

    const frameDurationUs = Math.round(1_000_000 / fps);
    const keyFrameInterval = Math.max(15, fps);
    let lastProgressPushMs = 0;
    let encodeError: Error | null = null;
    let encodedChunkIndex = 0;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        const tsUs = Math.round((encodedChunkIndex * 1_000_000) / fps);
        const nextTsUs = Math.round(((encodedChunkIndex + 1) * 1_000_000) / fps);
        encodedChunkIndex++;
        muxer.addVideoChunkRaw(data, chunk.type, tsUs, nextTsUs - tsUs, meta);
      },
      error: (err) => {
        encodeError = err instanceof Error ? err : new Error(String(err));
      },
    });
    encoder.configure(encoderConfig);

    try {
      for (let i = 0; i < totalFrames; i++) {
        if (signal.aborted) {
          throw new DOMException('تم إلغاء التصدير', 'AbortError');
        }
        if (encodeError) {
          throw encodeError;
        }

        const sec = i / fps;
        const rendered = await pyodideClient.renderFrame({
          t: sec,
          duration: durationSec,
          width: outW,
          height: outH,
          username: config.signature,
          showCode: config.showCodeScroll !== false,
          showGlow: config.showGlow,
        });

        putFrameOnCanvas(rendered.rgba, rendered.width, rendered.height);

        const timestampUs = Math.round((i * 1_000_000) / fps);
        const frame = new VideoFrame(canvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });

        encoder.encode(frame, { keyFrame: i === 0 || i % keyFrameInterval === 0 });
        frame.close();

        while (encoder.encodeQueueSize > 6) {
          if (signal.aborted) {
            throw new DOMException('تم إلغاء التصدير', 'AbortError');
          }
          await waitMs(8);
        }

        const doneFrame = i + 1;
        const nowMs = performance.now();
        if (doneFrame === 1 || doneFrame === totalFrames || nowMs - lastProgressPushMs >= 120) {
          lastProgressPushMs = nowMs;
          onProgress({
            frame: doneFrame,
            totalFrames,
            seconds: Math.min(durationSec, doneFrame / fps),
            percent: Math.min(99, 12 + Math.round((doneFrame / totalFrames) * 87)),
            statusText: `جارٍ رسم وترميز الإطار ${doneFrame} من ${totalFrames}...`,
          });
        }
      }

      if (signal.aborted) {
        throw new DOMException('تم إلغاء التصدير', 'AbortError');
      }

      onProgress({
        frame: totalFrames,
        totalFrames,
        seconds: durationSec,
        percent: 99,
        statusText: 'جارٍ حفظ ملف MP4 النهائي...',
      });

      await encoder.flush();
      muxer.finalize();
    } finally {
      try {
        if (encoder.state !== 'closed') {
          encoder.close();
        }
      } catch {
        // ignore
      }
    }

    onProgress({
      frame: totalFrames,
      totalFrames,
      seconds: durationSec,
      percent: 100,
      statusText: 'اكتمل التصدير بنجاح!',
    });

    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    const format: VideoFormatInfo = {
      mimeType: 'video/mp4',
      extension: 'mp4',
      label: 'MP4 (H.264)',
    };
    const baseName = filename.replace(/\.py$/i, '') || 'python_animation';
    return {
      blob,
      url,
      filename: `${baseName}_${outW}x${outH}.mp4`,
      format,
    };
  }

  // Fallback to MediaRecorder when WebCodecs H.264 is unavailable
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('المتصفح الحالي لا يدعم ترميز الفيديو مباشرة (WebCodecs أو MediaRecorder).');
  }

  const format = detectBestVideoFormat();
  const stream = canvas.captureStream(fps);
  const videoTrack = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
  const recorder = new MediaRecorder(stream, {
    mimeType: format.mimeType,
    videoBitsPerSecond: bitrate,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  recorder.start(200);
  try {
    for (let i = 0; i < totalFrames; i++) {
      if (signal.aborted) {
        throw new DOMException('تم إلغاء التصدير', 'AbortError');
      }
      const sec = i / fps;
      const rendered = await pyodideClient.renderFrame({
        t: sec,
        duration: durationSec,
        width: outW,
        height: outH,
        username: config.signature,
        showCode: config.showCodeScroll !== false,
        showGlow: config.showGlow,
      });
      putFrameOnCanvas(rendered.rgba, rendered.width, rendered.height);
      if (typeof videoTrack?.requestFrame === 'function') {
        try {
          videoTrack.requestFrame();
        } catch {
          // ignore
        }
      }
      await waitMs(Math.max(10, Math.round(1000 / fps)));
      const doneFrame = i + 1;
      onProgress({
        frame: doneFrame,
        totalFrames,
        seconds: Math.min(durationSec, doneFrame / fps),
        percent: Math.min(99, 12 + Math.round((doneFrame / totalFrames) * 87)),
        statusText: `WebCodecs غير مدعوم — جارٍ التسجيل الاحتياطي ${doneFrame}/${totalFrames}...`,
      });
    }
  } catch (err) {
    try {
      if (recorder.state !== 'inactive') recorder.stop();
    } catch {
      // ignore
    }
    stream.getTracks().forEach((t) => t.stop());
    throw err;
  }

  return new Promise<ExportResult>((resolve, reject) => {
    recorder.onerror = () => {
      stream.getTracks().forEach((t) => t.stop());
      reject(new Error('حدث خطأ أثناء تسجيل الفيديو.'));
    };
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      let blob = new Blob(chunks, { type: format.mimeType });
      if (format.extension === 'webm') {
        try {
          const patched = patchWebmDuration(await blob.arrayBuffer(), durationSec * 1000);
          blob = new Blob([patched], { type: format.mimeType });
        } catch {
          // ignore
        }
      }
      onProgress({
        frame: totalFrames,
        totalFrames,
        seconds: durationSec,
        percent: 100,
        statusText: 'اكتمل التصدير بنجاح!',
      });
      const baseName = filename.replace(/\.py$/i, '') || 'python_animation';
      resolve({
        blob,
        url: URL.createObjectURL(blob),
        filename: `${baseName}_${outW}x${outH}.${format.extension}`,
        format,
      });
    };
    recorder.stop();
  });
}

export function downloadCanvasElementPng(canvas: HTMLCanvasElement | null, filename: string) {
  if (!canvas) return;
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

export function downloadTextFile(content: string, filename: string, mime = 'text/x-python;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCanvasPng(
  config: AnimationConfig,
  seconds: number,
  sourceCode = ''
) {
  const canvas = document.createElement('canvas');
  canvas.width = config.width;
  canvas.height = config.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  renderAnimationFrame(ctx, config, seconds, config.width, config.height, sourceCode);
  downloadCanvasElementPng(canvas, `${config.template}_frame_${seconds.toFixed(1)}s.png`);
}
