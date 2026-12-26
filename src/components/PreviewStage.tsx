import { AlertTriangle, Camera, Download, Film, Pause, Play, Repeat, RotateCcw, Zap } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime } from '../engine/math';
import {
  drawBitmapToCanvas,
  drawRgbaToCanvas,
  pyodideClient,
  type PyodideProgress,
} from '../engine/pyodideClient';
import { buildVideoCacheKey, getCachedVideo, saveCachedVideo } from '../engine/videoCache';
import {
  downloadCanvasElementPng,
  exportPyodideVideo,
  type ExportProgress,
} from '../engine/videoExporter';
import { acquireExportWakeLock } from '../engine/wakeLock';
import type { AnimationConfig } from '../types/studio';

const PREVIEW_FPS = 24;
const PREVIEW_MAX_EDGE = 640;

function getMaxCacheFrames(): number {
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 24;
  }
  return 72;
}

interface BakedVideoState {
  url: string;
  filename: string;
  fps: number;
  width: number;
  height: number;
  mimeType: string;
  extension: 'mp4' | 'webm';
  configKey: string;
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
  onBakedModeChange?: (active: boolean) => void;
  onVideoTimeSync?: (sec: number, ended?: boolean) => void;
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
  onBakedModeChange,
  onVideoTimeSync,
}: PreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [pyProgress, setPyProgress] = useState<PyodideProgress>(() => pyodideClient.getProgress());
  const [sceneReady, setSceneReady] = useState(() =>
    pythonCode.trim() ? pyodideClient.isScriptLoaded(pythonCode, scriptFilename, 420, 560) : false
  );
  const [pyError, setPyError] = useState<string | null>(null);

  // Smooth hardware-decoded MP4 preview state (locked 60 FPS / 30 FPS playback)
  const [bakedVideo, setBakedVideo] = useState<BakedVideoState | null>(null);
  const [showBaked, setShowBaked] = useState(false);
  const [isBaking, setIsBaking] = useState(false);
  const [bakeFps, setBakeFps] = useState(60);
  const [bakeProgress, setBakeProgress] = useState<ExportProgress | null>(null);
  const [bakeEtaSec, setBakeEtaSec] = useState<number | null>(null);
  const [bakeError, setBakeError] = useState<string | null>(null);

  const bakedConfigKey = `${codeVersion}:${config.width}x${config.height}:${config.duration}:${config.signature}:${config.showCodeScroll !== false}:${config.showGlow}`;
  const isBakedValid = Boolean(bakedVideo && bakedVideo.configKey === bakedConfigKey);
  const isBakedActive = showBaked && isBakedValid;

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
  const isBakingRef = useRef(isBaking);
  const isBakedActiveRef = useRef(isBakedActive);
  const pyErrorRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const bakeAbortRef = useRef<AbortController | null>(null);
  const wakeLockReleaseRef = useRef<(() => void) | null>(null);
  const bakeStartMsRef = useRef<number>(0);
  const bakedUrlRef = useRef<string | null>(null);
  const bakedConfigKeyRef = useRef<string>(bakedConfigKey);
  const lastReportedVideoTimeRef = useRef<number>(0);

  useEffect(() => {
    pyErrorRef.current = pyError;
  }, [pyError]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    isLoopingRef.current = isLooping;
  }, [isLooping]);

  useEffect(() => {
    isBakingRef.current = isBaking;
  }, [isBaking]);

  useEffect(() => {
    isBakedActiveRef.current = isBakedActive;
    onBakedModeChange?.(isBakedActive);
  }, [isBakedActive, onBakedModeChange]);

  useEffect(() => {
    return () => {
      onBakedModeChange?.(false);
    };
  }, [onBakedModeChange]);

  useEffect(() => {
    bakedConfigKeyRef.current = bakedConfigKey;
  }, [bakedConfigKey]);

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

  const revokeBakedUrl = useCallback(() => {
    if (bakedUrlRef.current) {
      URL.revokeObjectURL(bakedUrlRef.current);
      bakedUrlRef.current = null;
    }
  }, []);

  // Invalidate baked video when script or visual output settings change
  useEffect(() => {
    if (bakeAbortRef.current) {
      bakeAbortRef.current.abort();
      bakeAbortRef.current = null;
      isBakingRef.current = false;
      setIsBaking(false);
      setBakeProgress(null);
      setBakeEtaSec(null);
    }
    setBakedVideo((prev) => {
      if (prev && prev.configKey !== bakedConfigKey) {
        if (bakedUrlRef.current === prev.url) {
          URL.revokeObjectURL(prev.url);
          bakedUrlRef.current = null;
        }
        return null;
      }
      return prev;
    });
    setShowBaked((prev) => (prev && bakedVideo && bakedVideo.configKey === bakedConfigKey ? prev : false));
    setBakeError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bakedConfigKey]);

  // Release GPU ImageBitmap cache and halt background worker/decoder activity whenever the user leaves the browser tab
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) {
        pendingRenderRef.current = null;
        clearFrameCache();
        lastRenderedKeyRef.current = '';
        if (videoRef.current && !videoRef.current.paused) {
          videoRef.current.pause();
        }
      } else if (isBakedActiveRef.current && isPlayingRef.current && videoRef.current) {
        const playPromise = videoRef.current.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {});
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Restore a previously finished baked/exported video from IndexedDB after mobile refreshes
  useEffect(() => {
    if (!pythonCode.trim() || isBaking) return;
    if (bakedVideo && bakedVideo.configKey === bakedConfigKey) return;
    let cancelled = false;
    const reqKey = bakedConfigKey;

    const lookup = async () => {
      for (const fpsCandidate of [60, 30, 24]) {
        const cacheKey = buildVideoCacheKey({
          filename: scriptFilename,
          code: pythonCode,
          width: config.width,
          height: config.height,
          duration: config.duration,
          fps: fpsCandidate,
          signature: config.signature,
          showCode: config.showCodeScroll !== false,
          showGlow: config.showGlow,
        });
        const cached = await getCachedVideo(cacheKey);
        if (cancelled || !mountedRef.current || bakedConfigKeyRef.current !== reqKey) return;
        if (cached) {
          const url = URL.createObjectURL(cached.blob);
          revokeBakedUrl();
          bakedUrlRef.current = url;
          setBakedVideo({
            url,
            filename: cached.filename,
            fps: cached.fps,
            width: cached.width,
            height: cached.height,
            mimeType: cached.mimeType,
            extension: cached.extension,
            configKey: reqKey,
          });
          return;
        }
      }
    };

    void lookup();
    return () => {
      cancelled = true;
    };
  }, [
    pythonCode,
    scriptFilename,
    config.width,
    config.height,
    config.duration,
    config.signature,
    config.showCodeScroll,
    config.showGlow,
    bakedConfigKey,
    bakedVideo,
    isBaking,
    revokeBakedUrl,
  ]);

  useEffect(() => {
    return () => {
      clearFrameCache();
      bakeAbortRef.current?.abort();
      wakeLockReleaseRef.current?.();
      wakeLockReleaseRef.current = null;
      revokeBakedUrl();
    };
  }, [revokeBakedUrl]);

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

  // Synchronize native <video> element playback state with studio controls
  useEffect(() => {
    const video = videoRef.current;
    if (!isBakedActive || !video) return;
    video.loop = isLooping;
    video.playbackRate = config.speed || 1;
    if (isPlaying) {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Ignore autoplay interruption when user switches tabs/scrubs
        });
      }
    } else {
      video.pause();
    }
  }, [isBakedActive, isPlaying, isLooping, config.speed, bakedVideo?.url]);

  // Sync user scrubs & Restart into the native <video> element without fighting normal playback
  useEffect(() => {
    const video = videoRef.current;
    if (!isBakedActive || !video) return;
    const isRestart = currentTime === 0 && video.currentTime > 0.1;
    const isExternalSeek = Math.abs(currentTime - lastReportedVideoTimeRef.current) > 0.12;
    if (isRestart || isExternalSeek) {
      const maxDur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : config.duration;
      try {
        video.currentTime = Math.min(maxDur, Math.max(0, currentTime));
        lastReportedVideoTimeRef.current = video.currentTime;
      } catch {
        // Ignore seek before metadata loads
      }
    }
  }, [isBakedActive, currentTime, config.duration]);

  // Smoothly push native <video> playhead back to App.tsx scrubber (throttled ~20 Hz to avoid React overhead)
  useEffect(() => {
    if (!isBakedActive || !onVideoTimeSync) return;
    let rafId = 0;
    let lastEmitMs = 0;

    const tick = (now: number) => {
      const video = videoRef.current;
      if (video && now - lastEmitMs >= 50) {
        lastEmitMs = now;
        const t = video.currentTime;
        if (Math.abs(t - lastReportedVideoTimeRef.current) >= 0.015) {
          lastReportedVideoTimeRef.current = t;
          onVideoTimeSync(Math.min(config.duration, t), false);
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isBakedActive, config.duration, onVideoTimeSync]);

  // Single-flight live Pyodide frame pump with bounded LRU ImageBitmap cache & non-blocking bitmap encoding
  // Live preview caps longest edge to 640px; baked MP4 preview runs at full resolution via hardware decoder.
  useEffect(() => {
    if (!sceneReady || isBaking || isBakedActive) return;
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
      cache.delete(frameKey);
      cache.set(frameKey, cachedBitmap);
      const canvas = canvasRef.current;
      if (canvas) {
        drawBitmapToCanvas(canvas, cachedBitmap);
      }
      lastRenderedKeyRef.current = frameKey;
      if (pyErrorRef.current) setPyError(null);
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
      if (
        inFlightRef.current ||
        !pendingRenderRef.current ||
        isBakingRef.current ||
        isBakedActiveRef.current ||
        (typeof document !== 'undefined' && document.hidden)
      ) {
        return;
      }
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
        if (
          !mountedRef.current ||
          cacheNamespaceRef.current !== reqNamespace ||
          isBakingRef.current ||
          isBakedActiveRef.current
        ) {
          return;
        }

        // Paint immediately to the visible canvas
        if (!next.isPrefetch) {
          const canvas = canvasRef.current;
          if (canvas) {
            drawRgbaToCanvas(canvas, frame);
          }
          lastRenderedKeyRef.current = next.cacheKey;
          if (pyErrorRef.current) setPyError(null);
        }

        // Encode GPU ImageBitmap asynchronously WITHOUT blocking the next Pyodide worker frame
        if (typeof createImageBitmap === 'function') {
          try {
            const imgData = new ImageData(
              frame.rgba as Uint8ClampedArray<ArrayBuffer>,
              frame.width,
              frame.height
            );
            createImageBitmap(imgData)
              .then((bmp) => {
                if (!mountedRef.current || cacheNamespaceRef.current !== reqNamespace) {
                  bmp.close();
                  return;
                }
                storeBitmap(next.cacheKey, bmp);
              })
              .catch(() => {
                // Ignore bitmap conversion errors on restricted devices
              });
          } catch {
            // Ignore ImageData errors on restricted devices
          }
        }

        // Prefetch the upcoming frame immediately while the main thread stays free
        if (
          mountedRef.current &&
          isPlayingRef.current &&
          !pendingRenderRef.current &&
          !isBakingRef.current &&
          !isBakedActiveRef.current &&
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
        if (!next.isPrefetch && !isBakingRef.current) {
          setPyError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        inFlightRef.current = false;
        if (
          pendingRenderRef.current &&
          mountedRef.current &&
          !isBakingRef.current &&
          !isBakedActiveRef.current
        ) {
          void flush();
        }
      }
    };

    void flush();
  }, [
    sceneReady,
    isBaking,
    isBakedActive,
    currentTime,
    config.duration,
    config.width,
    config.height,
    config.signature,
    config.showCodeScroll,
    config.showGlow,
    codeVersion,
  ]);

  const handleCancelBake = useCallback(() => {
    bakeAbortRef.current?.abort();
    bakeAbortRef.current = null;
    wakeLockReleaseRef.current?.();
    wakeLockReleaseRef.current = null;
    isBakingRef.current = false;
    setIsBaking(false);
    setBakeProgress(null);
    setBakeEtaSec(null);
    setBakeError(null);
  }, []);

  const startBake = useCallback(
    async (targetFps: number) => {
      if (!sceneReady || !pythonCode.trim()) return;
      bakeAbortRef.current?.abort();
      wakeLockReleaseRef.current?.();
      pendingRenderRef.current = null;
      isBakingRef.current = true;
      setIsBaking(true);
      setBakeFps(targetFps);
      setBakeError(null);
      setBakeEtaSec(null);
      setShowBaked(false);

      const reqKey = bakedConfigKeyRef.current;
      const totalFrames = Math.max(1, Math.round(targetFps * config.duration));
      setBakeProgress({
        frame: 0,
        totalFrames,
        seconds: 0,
        percent: 0,
        statusText: `جارٍ تجهيز معاينة ${targetFps} fps…`,
      });
      bakeStartMsRef.current = performance.now();

      const controller = new AbortController();
      bakeAbortRef.current = controller;
      wakeLockReleaseRef.current = acquireExportWakeLock();

      try {
        const exported = await exportPyodideVideo({
          config: { ...config, fps: targetFps },
          sourceCode: pythonCode,
          filename: scriptFilename,
          bitrateMbps: targetFps >= 60 ? 8 : 6,
          artWidth: 420,
          artHeight: 560,
          signal: controller.signal,
          onProgress: (p) => {
            if (!mountedRef.current || controller.signal.aborted) return;
            setBakeProgress(p);
            if (p.frame >= 6 && p.frame < p.totalFrames) {
              const elapsedSec = (performance.now() - bakeStartMsRef.current) / 1000;
              if (elapsedSec > 0.25) {
                const fpsRate = p.frame / elapsedSec;
                const remSec = Math.max(1, Math.round((p.totalFrames - p.frame) / Math.max(0.1, fpsRate)));
                setBakeEtaSec(remSec);
              }
            } else if (p.frame >= p.totalFrames) {
              setBakeEtaSec(null);
            }
          },
        });

        if (!mountedRef.current || controller.signal.aborted || bakedConfigKeyRef.current !== reqKey) {
          URL.revokeObjectURL(exported.url);
          return;
        }

        revokeBakedUrl();
        bakedUrlRef.current = exported.url;
        setBakedVideo({
          url: exported.url,
          filename: exported.filename,
          fps: targetFps,
          width: config.width,
          height: config.height,
          mimeType: exported.format.mimeType,
          extension: exported.format.extension,
          configKey: reqKey,
        });
        // Persist completed video in IndexedDB so mobile tab reloads keep it ready
        void saveCachedVideo({
          key: buildVideoCacheKey({
            filename: scriptFilename,
            code: pythonCode,
            width: config.width,
            height: config.height,
            duration: config.duration,
            fps: targetFps,
            signature: config.signature,
            showCode: config.showCodeScroll !== false,
            showGlow: config.showGlow,
          }),
          blob: exported.blob,
          filename: exported.filename,
          fps: targetFps,
          width: config.width,
          height: config.height,
          mimeType: exported.format.mimeType,
          extension: exported.format.extension,
        });
        lastReportedVideoTimeRef.current = 0;
        setShowBaked(true);
        onVideoTimeSync?.(0, false);
        if (!isPlayingRef.current) {
          onTogglePlay();
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError' && mountedRef.current) {
          setBakeError(err instanceof Error ? err.message : 'تعذّر تجهيز الفيديو السلس.');
        }
      } finally {
        wakeLockReleaseRef.current?.();
        wakeLockReleaseRef.current = null;
        if (bakeAbortRef.current === controller) {
          bakeAbortRef.current = null;
        }
        if (mountedRef.current) {
          isBakingRef.current = false;
          setIsBaking(false);
          setBakeEtaSec(null);
        }
      }
    },
    [sceneReady, pythonCode, config, scriptFilename, revokeBakedUrl, onVideoTimeSync, onTogglePlay]
  );

  const handleDownloadBaked = () => {
    if (!bakedVideo) return;
    const a = document.createElement('a');
    a.href = bakedVideo.url;
    a.download = bakedVideo.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleCapturePng = () => {
    const filename = `${baseName}_frame_${currentTime.toFixed(1)}s.png`;
    if (isBakedActive && videoRef.current) {
      const video = videoRef.current;
      const vw = video.videoWidth || config.width;
      const vh = video.videoHeight || config.height;
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = vw;
      snapCanvas.height = vh;
      const ctx = snapCanvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, vw, vh);
        downloadCanvasElementPng(snapCanvas, filename);
        return;
      }
    }
    downloadCanvasElementPng(canvasRef.current, filename);
  };

  const readoutFps = isBakedActive && bakedVideo ? bakedVideo.fps : config.fps;
  const totalFrames = Math.max(1, Math.round(config.duration * readoutFps));
  const currentFrame = Math.min(totalFrames, Math.round(currentTime * readoutFps));
  const aspectRatio = `${config.width} / ${config.height}`;
  const baseName = scriptFilename.replace(/\.py$/i, '') || config.template;

  return (
    <main className="flex-1 min-w-0 min-h-0 bg-[#090a0c] flex flex-col justify-between overflow-hidden">
      {/* Stage header bar — visible on mobile and desktop with direct 60 FPS hardware preview trigger */}
      <div className="flex items-center justify-between gap-2 px-3 sm:px-5 lg:px-6 py-2 border-b border-[#191c22] text-xs text-[#989ca6] shrink-0">
        <div className="flex items-center gap-2 min-w-0" dir="ltr">
          <span className="hidden lg:inline font-mono text-[#e4e3df] truncate">{scriptFilename}</span>
          <span className="font-mono tabular-nums text-[11px] lg:text-xs text-[#989ca6] whitespace-nowrap">
            {config.width}×{config.height} · {isBakedActive && bakedVideo ? `${bakedVideo.fps} fps` : `${config.fps} fps`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isBakedActive && bakedVideo ? (
            <>
              <button
                type="button"
                onClick={handleDownloadBaked}
                className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-[#181b21] hover:bg-[#232730] border border-[#2a2f3a] text-[11px] font-medium text-[#f3f2ee] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3 h-3 text-[#d9587a]" />
                MP4 ({bakedVideo.fps}fps)
              </button>
              <button
                type="button"
                onClick={() => setShowBaked(false)}
                className="h-7 px-2.5 inline-flex items-center gap-1 rounded-md text-[11px] text-[#989ca6] hover:text-[#f3f2ee] hover:bg-[#181b21] border border-transparent hover:border-[#232730] transition-colors cursor-pointer whitespace-nowrap"
              >
                معاينة حيّة
              </button>
            </>
          ) : isBakedValid && bakedVideo && !isBaking ? (
            <button
              type="button"
              onClick={() => setShowBaked(true)}
              className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-[#d9587a]/15 hover:bg-[#d9587a]/25 border border-[#d9587a]/50 text-[11px] font-medium text-[#f7b2c5] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Film className="w-3 h-3" />
              عودة لفيديو {bakedVideo.fps} fps
            </button>
          ) : !isBaking ? (
            <button
              type="button"
              onClick={() => void startBake(60)}
              disabled={!sceneReady || Boolean(pyError)}
              className="h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md bg-[#d9587a]/15 hover:bg-[#d9587a]/25 disabled:opacity-40 border border-[#d9587a]/50 text-[11px] font-medium text-[#f7c5d3] transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Zap className="w-3 h-3 text-[#d9587a]" />
              تشغيل سلس 60 fps
            </button>
          ) : null}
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
          {/* Live Pyodide Canvas */}
          <canvas
            ref={canvasRef}
            onClick={onTogglePlay}
            className={`w-full h-full block cursor-pointer ${isBakedActive ? 'hidden' : ''}`}
          />

          {/* Hardware-decoded 60 FPS / 30 FPS MP4 Video Layer */}
          {isBakedActive && bakedVideo && (
            <video
              ref={videoRef}
              src={bakedVideo.url}
              autoPlay={isPlaying}
              loop={isLooping}
              muted
              playsInline
              onClick={onTogglePlay}
              onEnded={() => {
                if (!isLoopingRef.current) {
                  lastReportedVideoTimeRef.current = config.duration;
                  onVideoTimeSync?.(config.duration, true);
                }
              }}
              className="w-full h-full block cursor-pointer object-contain bg-black"
            />
          )}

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

          {/* Baking progress overlay for locked 60 FPS / 30 FPS playback */}
          {isBaking && bakeProgress && (
            <div className="absolute inset-0 bg-[#000000]/90 flex flex-col items-center justify-center p-5 text-center gap-3">
              <p className="text-xs font-medium text-[#f3f2ee]">
                جارٍ تجهيز فيديو سلس ({bakeFps} fps)
              </p>
              <div className="w-48 h-1.5 rounded-full bg-[#232730] overflow-hidden">
                <div
                  className="h-full bg-[#d9587a] transition-all duration-150"
                  style={{ width: `${Math.max(3, bakeProgress.percent)}%` }}
                />
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono text-[#989ca6] tabular-nums" dir="ltr">
                <span>{bakeProgress.percent}%</span>
                <span>·</span>
                <span>
                  {bakeProgress.frame} / {bakeProgress.totalFrames}
                </span>
                {bakeEtaSec !== null && (
                  <>
                    <span>·</span>
                    <span>~{bakeEtaSec}s</span>
                  </>
                )}
              </div>
              <p className="text-[11px] text-[#989ca6] max-w-[230px] leading-relaxed">
                أبقِ الصفحة مفتوحة حتى يكتمل التجهيز، وبعدها سيُحفظ الفيديو تلقائياً.
              </p>
              <div className="flex items-center gap-2 pt-1">
                {bakeFps === 60 && (
                  <button
                    type="button"
                    onClick={() => void startBake(30)}
                    className="h-8 px-3 rounded-md bg-[#181b21] hover:bg-[#232730] border border-[#2a2f3a] text-[11px] text-[#e4e3df] transition-colors cursor-pointer"
                  >
                    30 fps (أسرع)
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCancelBake}
                  className="h-8 px-3 rounded-md bg-[#111317] hover:bg-[#232730] border border-[#232730] text-[11px] text-[#989ca6] hover:text-[#f3f2ee] transition-colors cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {/* Bake error banner */}
          {bakeError && !isBaking && (
            <div className="absolute inset-x-3 bottom-3 rounded-md bg-[#211316]/95 border border-[#4a262c] px-3 py-2 text-[11px] text-[#f2c9cf] flex items-center justify-between gap-2">
              <span className="truncate">{bakeError}</span>
              <button
                type="button"
                onClick={() => setBakeError(null)}
                className="text-[#f2c9cf] hover:text-white underline shrink-0 cursor-pointer"
              >
                إخفاء
              </button>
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
            step={1 / readoutFps}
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
              onClick={handleCapturePng}
              disabled={!sceneReady && !isBakedActive}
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
            onClick={handleCapturePng}
            disabled={!sceneReady && !isBakedActive}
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
