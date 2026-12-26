import { AlertTriangle, Camera, Pause, Play, Repeat, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatTime } from '../engine/math';
import {
  drawBitmapToCanvas,
  drawRgbaToCanvas,
  pyodideClient,
  type PyodideProgress,
} from '../engine/pyodideClient';
import { downloadCanvasElementPng } from '../engine/videoExporter';
import type { AnimationConfig } from '../types/studio';

const PREVIEW_FPS = 24;
const PREVIEW_MAX_EDGE = 640;

function getMaxCacheFrames(): number {
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 72;
  }
  return 180;
}

interface PreviewStageProps {
  config: AnimationConfig;
  pythonCode: string;
  scriptFilename: string;
  codeVersion: number;
  currentTime: number;
  isPlaying: boolean;
  isLooping: boolean;
  onTogglePlay: () => void;
  onRestart: () => void;
  onSeek: (sec: number) => void;
  onToggleLoop: () => void;
  onReadyChange?: (ready: boolean) => void;
}

export function PreviewStage({
  config,
  pythonCode,
  scriptFilename,
  codeVersion,
  currentTime,
  isPlaying,
  isLooping,
  onTogglePlay,
  onRestart,
  onSeek,
  onToggleLoop,
  onReadyChange,
}: PreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pyProgress, setPyProgress] = useState<PyodideProgress>(() => pyodideClient.getProgress());
  const [sceneReady, setSceneReady] = useState(() =>
    pythonCode.trim() ? pyodideClient.isScriptLoaded(pythonCode, scriptFilename, 420, 560) : false
  );
  const [pyError, setPyError] = useState<string | null>(null);

  const inFlightRef = useRef(false);
  const pendingRenderRef = useRef<{
    t: number;
    duration: number;
    width: number;
    height: number;
    username: string;
    showCode: boolean;
    showGlow: boolean;
    cacheKey: string;
    isPrefetch?: boolean;
  } | null>(null);
  const lastRenderedKeyRef = useRef<string>('');
  const cacheNamespaceRef = useRef<string>('');
  const frameCacheRef = useRef<Map<string, ImageBitmap>>(new Map());
  const isPlayingRef = useRef(isPlaying);
  const isLoopingRef = useRef(isLooping);
  const pyErrorRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    pyErrorRef.current = pyError;
  }, [pyError]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isLoopingRef.current = isLooping;
  }, [isLooping]);

  const clearFrameCache = () => {
    frameCacheRef.current.forEach((bmp) => {
      try {
        bmp.close();
      } catch {
        // Ignore already-closed bitmap
      }
    });
    frameCacheRef.current.clear();
  };

  useEffect(() => {
    return () => {
      clearFrameCache();
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const unsub = pyodideClient.onProgress((p) => {
      if (!mountedRef.current) return;
      setPyProgress(p);
    });
    return () => {
      mountedRef.current = false;
      unsub();
    };
  }, []);

  // Initialize / reload the Python script only when the committed script actually changes
  useEffect(() => {
    if (!pythonCode.trim()) return;
    if (pyodideClient.isScriptLoaded(pythonCode, scriptFilename, 420, 560)) {
      setSceneReady(true);
      setPyError(null);
      onReadyChange?.(true);
      return;
    }

    let cancelled = false;
    setSceneReady(false);
    setPyError(null);
    lastRenderedKeyRef.current = '';
    onReadyChange?.(false);

    pyodideClient
      .initScript({
        code: pythonCode,
        filename: scriptFilename,
        artWidth: 420,
        artHeight: 560,
      })
      .then(() => {
        if (cancelled || !mountedRef.current) return;
        setSceneReady(true);
        setPyError(null);
        onReadyChange?.(true);
      })
      .catch((err: unknown) => {
        if (cancelled || !mountedRef.current) return;
        setPyError(err instanceof Error ? err.message : String(err));
        setSceneReady(false);
        onReadyChange?.(false);
      });

    return () => {
      cancelled = true;
    };
  }, [pythonCode, scriptFilename, codeVersion, onReadyChange]);

  // Single-flight frame pump with bounded LRU ImageBitmap cache & 1-frame lookahead prefetch
  // Live preview caps longest edge to 640px for silky smooth playback (MP4 export stays full res).
  useEffect(() => {
    if (!sceneReady) return;
    const maxDim = Math.max(config.width, config.height);
    const previewScale = maxDim > PREVIEW_MAX_EDGE ? PREVIEW_MAX_EDGE / maxDim : 1;
    const previewW = Math.max(2, Math.round((config.width * previewScale) / 2) * 2);
    const previewH = Math.max(2, Math.round((config.height * previewScale) / 2) * 2);
    const showCode = config.showCodeScroll !== false;
    const showGlow = config.showGlow;
    const namespace = `${codeVersion}:${previewW}x${previewH}:${config.duration}:${config.signature}:${showCode}:${showGlow}`;

    if (cacheNamespaceRef.current !== namespace) {
      clearFrameCache();
      cacheNamespaceRef.current = namespace;
      lastRenderedKeyRef.current = '';
    }

    const step = 1 / PREVIEW_FPS;
    const quantizedT = Math.min(
      config.duration,
      Math.max(0, Math.round(currentTime * PREVIEW_FPS) / PREVIEW_FPS)
    );
    const frameKey = `${namespace}:${quantizedT.toFixed(3)}`;
    if (frameKey === lastRenderedKeyRef.current) return;

    const cache = frameCacheRef.current;
    const cachedBitmap = cache.get(frameKey);
    if (cachedBitmap) {
      // Refresh LRU order
      cache.delete(frameKey);
      cache.set(frameKey, cachedBitmap);
      const canvas = canvasRef.current;
      if (canvas) {
        drawBitmapToCanvas(canvas, cachedBitmap);
      }
      lastRenderedKeyRef.current = frameKey;
      if (pyErrorRef.current) setPyError(null);
      // Warm next frame proactively in the background while worker is idle
      if (isPlayingRef.current && !inFlightRef.current && !pendingRenderRef.current) {
        let nextT = quantizedT + step;
        if (nextT >= config.duration) {
          nextT = isLoopingRef.current ? 0 : config.duration;
        }
        const nextKey = `${namespace}:${nextT.toFixed(3)}`;
        if (!cache.has(nextKey)) {
          pendingRenderRef.current = {
            t: nextT,
            duration: config.duration,
            width: previewW,
            height: previewH,
            username: config.signature,
            showCode,
            showGlow,
            cacheKey: nextKey,
            isPrefetch: true,
          };
        } else {
          return;
        }
      } else {
        return;
      }
    } else {
      pendingRenderRef.current = {
        t: quantizedT,
        duration: config.duration,
        width: previewW,
        height: previewH,
        username: config.signature,
        showCode,
        showGlow,
        cacheKey: frameKey,
        isPrefetch: false,
      };
    }

    const storeBitmap = (key: string, bmp: ImageBitmap) => {
      const targetCache = frameCacheRef.current;
      if (targetCache.has(key)) {
        const prev = targetCache.get(key);
        targetCache.delete(key);
        if (prev && prev !== bmp) {
          try {
            prev.close();
          } catch {
            // Ignore
          }
        }
      }
      targetCache.set(key, bmp);
      const limit = getMaxCacheFrames();
      while (targetCache.size > limit) {
        const oldestKey = targetCache.keys().next().value;
        if (!oldestKey) break;
        const oldest = targetCache.get(oldestKey);
        targetCache.delete(oldestKey);
        if (oldest) {
          try {
            oldest.close();
          } catch {
            // Ignore
          }
        }
      }
    };

    const flush = async () => {
      if (inFlightRef.current || !pendingRenderRef.current) return;
      const next = pendingRenderRef.current;
      pendingRenderRef.current = null;
      inFlightRef.current = true;
      const reqNamespace = namespace;

      try {
        const frame = await pyodideClient.renderFrame({
          t: next.t,
          duration: next.duration,
          width: next.width,
          height: next.height,
          username: next.username,
          showCode: next.showCode,
          showGlow: next.showGlow,
        });
        if (!mountedRef.current || cacheNamespaceRef.current !== reqNamespace) return;

        // Draw immediately unless this was strictly a background prefetch
        if (!next.isPrefetch) {
          const canvas = canvasRef.current;
          if (canvas) {
            drawRgbaToCanvas(canvas, frame);
          }
          lastRenderedKeyRef.current = next.cacheKey;
          if (pyErrorRef.current) setPyError(null);
        }

        // Convert to GPU ImageBitmap in background for instant looping & scrubbing
        if (typeof createImageBitmap === 'function') {
          try {
            const imgData = new ImageData(
              frame.rgba as Uint8ClampedArray<ArrayBuffer>,
              frame.width,
              frame.height
            );
            const bmp = await createImageBitmap(imgData);
            if (!mountedRef.current || cacheNamespaceRef.current !== reqNamespace) {
              bmp.close();
              return;
            }
            storeBitmap(next.cacheKey, bmp);
          } catch {
            // Ignore bitmap conversion errors on restricted devices
          }
        }

        // If playback is running and queue is empty, prefetch the upcoming frame ahead of VSync
        if (
          mountedRef.current &&
          isPlayingRef.current &&
          !pendingRenderRef.current &&
          cacheNamespaceRef.current === reqNamespace
        ) {
          let lookT = next.t + step;
          if (lookT >= next.duration) {
            lookT = isLoopingRef.current ? 0 : next.duration;
          }
          const lookKey = `${reqNamespace}:${lookT.toFixed(3)}`;
          if (!frameCacheRef.current.has(lookKey)) {
            pendingRenderRef.current = {
              t: lookT,
              duration: next.duration,
              width: next.width,
              height: next.height,
              username: next.username,
              showCode: next.showCode,
              showGlow: next.showGlow,
              cacheKey: lookKey,
              isPrefetch: true,
            };
          }
        }
      } catch (err) {
        if (!mountedRef.current) return;
        if (!next.isPrefetch) {
          setPyError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        inFlightRef.current = false;
        if (pendingRenderRef.current && mountedRef.current) {
          void flush();
        }
      }
    };

    void flush();
  }, [
    sceneReady,
    currentTime,
    config.duration,
    config.width,
    config.height,
    config.signature,
    config.showCodeScroll,
    config.showGlow,
    codeVersion,
  ]);

  const totalFrames = Math.max(1, Math.round(config.duration * config.fps));
  const currentFrame = Math.min(totalFrames, Math.round(currentTime * config.fps));
  const aspectRatio = `${config.width} / ${config.height}`;
  const baseName = scriptFilename.replace(/\.py$/i, '') || config.template;

  return (
    <main className="flex-1 min-w-0 min-h-0 bg-[#090a0c] flex flex-col justify-between overflow-hidden">
      {/* Subtle quiet metadata row above canvas (unboxed, zero pills) */}
      <div className="hidden lg:flex items-center justify-between px-6 py-2.5 border-b border-[#191c22] text-xs text-[#989ca6] shrink-0">
        <div className="flex items-center gap-2 min-w-0" dir="ltr">
          <span className="font-mono text-[#e4e3df] truncate">{scriptFilename}</span>
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums shrink-0" dir="ltr">
          <span>
            {config.width}×{config.height}
          </span>
          <span aria-hidden="true" className="text-[#4a4f5b]">
            ·
          </span>
          <span>{config.fps} fps</span>
          <span aria-hidden="true" className="text-[#4a4f5b]">
            ·
          </span>
          <span>{config.duration}s</span>
        </div>
      </div>

      {/* Centered Cinema Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-3 sm:p-5 lg:p-6">
        <div
          className="relative max-h-full max-w-full rounded-lg overflow-hidden border border-[#232730] bg-[#000000]"
          style={{
            aspectRatio,
            height: config.height >= config.width ? '100%' : 'auto',
            width: config.width > config.height ? '100%' : 'auto',
          }}
        >
          <canvas
            ref={canvasRef}
            onClick={onTogglePlay}
            className="w-full h-full block cursor-pointer"
          />

          {/* Quiet minimal loading overlay while Pyodide initializes */}
          {!sceneReady && !pyError && (
            <div className="absolute inset-0 bg-[#000000]/86 flex flex-col items-center justify-center p-6 text-center gap-3.5">
              <div className="w-44 h-[2px] rounded-full bg-[#232730] overflow-hidden">
                <div
                  className="h-full bg-[#d9587a] transition-all duration-300 ease-out"
                  style={{ width: `${Math.max(8, pyProgress.percent || 10)}%` }}
                />
              </div>
              <p className="text-xs text-[#f3f2ee] font-medium max-w-[240px] leading-relaxed">
                {pyProgress.message || 'جارٍ تشغيل بيئة بايثون في المتصفح…'}
              </p>
              <p className="text-[11px] font-mono text-[#989ca6] tabular-nums" dir="ltr">
                {Math.max(0, Math.min(100, Math.round(pyProgress.percent || 0)))}%
              </p>
            </div>
          )}

          {/* Python runtime error overlay */}
          {pyError && (
            <div className="absolute inset-0 bg-[#090a0c]/95 flex flex-col items-center justify-center p-5 text-center gap-3 overflow-auto">
              <AlertTriangle className="w-5 h-5 text-[#e56372] shrink-0" />
              <p className="text-xs font-medium text-[#f3f2ee]">تعذّر تشغيل كود بايثون</p>
              <pre
                dir="ltr"
                className="w-full max-h-56 overflow-auto rounded-md bg-[#111317] border border-[#4a262c] p-3 text-left font-mono text-[11px] leading-relaxed text-[#f2c9cf] whitespace-pre-wrap"
              >
                {pyError}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Responsive Transport Bar — thumb-friendly on Android phones */}
      <div className="border-t border-[#232730] bg-[#111317] px-3 sm:px-4 py-2 lg:py-0 lg:h-14 flex flex-col lg:flex-row lg:items-center gap-1.5 lg:gap-4 shrink-0">
        {/* Scrubber row sits on top on mobile for effortless thumb dragging */}
        <div className="flex-1 flex items-center gap-2.5 lg:order-2 min-w-0" dir="ltr">
          <span className="font-mono tabular-nums text-[11px] sm:text-xs text-[#f3f2ee] w-10 text-right shrink-0">
            {formatTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={config.duration}
            step={1 / config.fps}
            value={Math.min(config.duration, currentTime)}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label="شريط التوقيت"
            className="studio-slider flex-1 min-w-0"
          />
          <span className="font-mono tabular-nums text-[11px] sm:text-xs text-[#989ca6] w-10 shrink-0">
            {formatTime(config.duration)}
          </span>
        </div>

        {/* Controls row */}
        <div className="flex items-center justify-between lg:justify-start lg:order-1 gap-1.5 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
              className="w-11 h-11 lg:w-9 lg:h-9 rounded-md bg-[#d9587a] hover:bg-[#e56a8b] active:scale-[0.96] text-white flex items-center justify-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9587a]"
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 mr-0.5" />}
            </button>
            <button
              type="button"
              onClick={onRestart}
              aria-label="إعادة من البداية"
              title="إعادة من البداية"
              className="w-11 h-11 lg:w-9 lg:h-9 rounded-md text-[#989ca6] hover:text-[#f3f2ee] hover:bg-[#181b21] flex items-center justify-center transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onToggleLoop}
              aria-label="تكرار تلقائي"
              title="تكرار تلقائي"
              className={`w-11 h-11 lg:w-9 lg:h-9 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                isLooping
                  ? 'text-[#e56a8b] bg-[#d9587a]/14'
                  : 'text-[#989ca6] hover:text-[#f3f2ee] hover:bg-[#181b21]'
              }`}
            >
              <Repeat className="w-4 h-4" />
            </button>
          </div>

          {/* Mobile compact frame readout + PNG button */}
          <div className="flex lg:hidden items-center gap-2 shrink-0">
            <span className="font-mono tabular-nums text-[11px] text-[#989ca6]" dir="ltr">
              {String(currentFrame).padStart(3, '0')}/{totalFrames}
            </span>
            <button
              type="button"
              onClick={() =>
                downloadCanvasElementPng(
                  canvasRef.current,
                  `${baseName}_frame_${currentTime.toFixed(1)}s.png`
                )
              }
              disabled={!sceneReady}
              aria-label="تنزيل لقطة PNG"
              className="h-10 px-3 inline-flex items-center gap-1.5 text-xs text-[#f3f2ee] disabled:opacity-40 bg-[#181b21] border border-[#2a2f3a] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Camera className="w-3.5 h-3.5" />
              PNG
            </button>
          </div>
        </div>

        {/* Desktop frame readout + PNG snapshot */}
        <div className="hidden lg:flex lg:order-3 items-center gap-3 shrink-0">
          <span className="font-mono tabular-nums text-xs text-[#989ca6]" dir="ltr">
            {String(currentFrame).padStart(3, '0')} / {totalFrames}
          </span>
          <button
            type="button"
            onClick={() =>
              downloadCanvasElementPng(
                canvasRef.current,
                `${baseName}_frame_${currentTime.toFixed(1)}s.png`
              )
            }
            disabled={!sceneReady}
            title="تنزيل لقطة PNG"
            className="h-9 inline-flex items-center gap-1.5 px-3 text-xs text-[#d6d7dc] hover:text-[#f3f2ee] disabled:opacity-40 bg-[#090a0c] hover:bg-[#181b21] border border-[#232730] rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Camera className="w-3.5 h-3.5" />
            لقطة PNG
          </button>
        </div>
      </div>
    </main>
  );
}
