import { CheckCircle2, Download, Film, RefreshCw, Smartphone, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { buildVideoCacheKey, getCachedVideo, saveCachedVideo } from '../engine/videoCache';
import {
  detectBestVideoFormat,
  downloadTextFile,
  exportPyodideVideo,
  type ExportProgress,
  type ExportResult,
} from '../engine/videoExporter';
import { acquireExportWakeLock } from '../engine/wakeLock';
import type { AnimationConfig } from '../types/studio';

const BITRATE_STORAGE_KEY = 'athar_export_bitrate_v1';

function loadSavedBitrate(): number {
  try {
    const raw = Number(localStorage.getItem(BITRATE_STORAGE_KEY));
    if (raw === 4 || raw === 6 || raw === 10) return raw;
  } catch {
    // ignore
  }
  return 6;
}

interface ExportModalProps {
  isOpen: boolean;
  config: AnimationConfig;
  pythonCode: string;
  scriptFilename: string;
  onClose: () => void;
}

export function ExportModal({
  isOpen,
  config,
  pythonCode,
  scriptFilename,
  onClose,
}: ExportModalProps) {
  const [bitrateMbps, setBitrateMbps] = useState<number>(loadSavedBitrate);
  const [exportFps, setExportFps] = useState<number>(config.fps || 30);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [etaSec, setEtaSec] = useState<number | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [restoredFromCache, setRestoredFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const wakeLockReleaseRef = useRef<(() => void) | null>(null);
  const exportStartMsRef = useRef<number>(0);

  const format = detectBestVideoFormat();

  const currentCacheKey = buildVideoCacheKey({
    filename: scriptFilename,
    code: pythonCode,
    width: config.width,
    height: config.height,
    duration: config.duration,
    fps: exportFps,
    signature: config.signature,
    showCode: config.showCodeScroll !== false,
    showGlow: config.showGlow,
  });

  useEffect(() => {
    if (isOpen) {
      setExportFps(config.fps || 30);
    }
  }, [isOpen, config.fps]);

  useEffect(() => {
    try {
      localStorage.setItem(BITRATE_STORAGE_KEY, String(bitrateMbps));
    } catch {
      // ignore
    }
  }, [bitrateMbps]);

  // Restore already-exported video for the exact same settings from IndexedDB if the tab reloaded
  useEffect(() => {
    if (!isOpen || isExporting || !pythonCode.trim()) return;
    let cancelled = false;
    void getCachedVideo(currentCacheKey).then((cached) => {
      if (cancelled || !cached) return;
      const url = URL.createObjectURL(cached.blob);
      setResult((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return {
          blob: cached.blob,
          url,
          filename: cached.filename,
          format: {
            mimeType: cached.mimeType,
            extension: cached.extension,
            label: cached.extension === 'mp4' ? 'MP4 (H.264)' : 'WebM',
          },
        };
      });
      setRestoredFromCache(true);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, isExporting, currentCacheKey, pythonCode]);

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      wakeLockReleaseRef.current?.();
      wakeLockReleaseRef.current = null;
      setIsExporting(false);
      setProgress(null);
      setEtaSec(null);
      setError(null);
      setRestoredFromCache(false);
      if (result) {
        URL.revokeObjectURL(result.url);
        setResult(null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const startExport = async () => {
    if (result) {
      URL.revokeObjectURL(result.url);
      setResult(null);
    }
    setError(null);
    setRestoredFromCache(false);
    setEtaSec(null);
    setIsExporting(true);
    const totalFrames = Math.max(1, Math.round(exportFps * config.duration));
    setProgress({
      frame: 0,
      totalFrames,
      seconds: 0,
      percent: 0,
      statusText: 'جارٍ بدء التصدير عبر Pyodide…',
    });

    const controller = new AbortController();
    abortRef.current = controller;
    exportStartMsRef.current = performance.now();
    wakeLockReleaseRef.current?.();
    wakeLockReleaseRef.current = acquireExportWakeLock();

    try {
      const exported = await exportPyodideVideo({
        config: { ...config, fps: exportFps },
        sourceCode: pythonCode,
        filename: scriptFilename,
        bitrateMbps,
        artWidth: 420,
        artHeight: 560,
        onProgress: (p) => {
          setProgress(p);
          if (p.frame >= 6 && p.frame < p.totalFrames) {
            const elapsedSec = (performance.now() - exportStartMsRef.current) / 1000;
            if (elapsedSec > 0.25) {
              const rate = p.frame / elapsedSec;
              setEtaSec(Math.max(1, Math.round((p.totalFrames - p.frame) / Math.max(0.1, rate))));
            }
          } else if (p.frame >= p.totalFrames) {
            setEtaSec(null);
          }
        },
        signal: controller.signal,
      });

      setResult(exported);
      // Persist completed video in IndexedDB so even a mobile refresh won't lose it
      void saveCachedVideo({
        key: currentCacheKey,
        blob: exported.blob,
        filename: exported.filename,
        fps: exportFps,
        width: config.width,
        height: config.height,
        mimeType: exported.format.mimeType,
        extension: exported.format.extension,
      });
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError((err as Error).message || 'حدث خطأ أثناء تصدير الفيديو.');
      }
    } finally {
      wakeLockReleaseRef.current?.();
      wakeLockReleaseRef.current = null;
      setIsExporting(false);
      setEtaSec(null);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    wakeLockReleaseRef.current?.();
    wakeLockReleaseRef.current = null;
    setIsExporting(false);
    setEtaSec(null);
  };

  const handleDownloadVideo = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.url;
    a.download = result.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const totalFrameCount = Math.round(exportFps * config.duration);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-dialog-title"
      onClick={() => {
        if (!isExporting) onClose();
      }}
    >
      <div
        className="sheet-enter w-full sm:max-w-md max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-[#111317] border border-[#232730] overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div aria-hidden="true" className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#323744]" />
        </div>

        <div className="px-5 py-3.5 border-b border-[#232730] flex items-center justify-between shrink-0">
          <h2 id="export-dialog-title" className="font-display text-base font-semibold text-[#f3f2ee]">
            تصدير الفيديو
          </h2>
          <button
            type="button"
            onClick={() => {
              handleCancel();
              onClose();
            }}
            aria-label="إغلاق"
            className="min-w-[40px] min-h-[40px] -ml-2 flex items-center justify-center text-[#989ca6] hover:text-[#f3f2ee] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Output summary — flat hairline rows */}
          <dl className="divide-y divide-[#232730] border-y border-[#232730] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#989ca6]">الصيغة</dt>
              <dd className="font-mono text-[#f3f2ee]" dir="ltr">
                {format.label}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#989ca6]">الأبعاد</dt>
              <dd className="font-mono tabular-nums text-[#f3f2ee]" dir="ltr">
                {config.width}×{config.height}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="text-[#989ca6]">المدة ومعدل الإطارات</dt>
              <dd className="font-mono tabular-nums text-[#f3f2ee]" dir="ltr">
                {config.duration}s · {exportFps} fps ({totalFrameCount}f)
              </dd>
            </div>
          </dl>

          {/* FPS & Quality selectors */}
          {!isExporting && !result && (
            <div className="space-y-4">
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#989ca6]">معدل الإطارات (السرعة)</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { fps: 24, hint: 'أسرع' },
                    { fps: 30, hint: 'متوازن' },
                    { fps: 60, hint: 'أنعم (أبطأ)' },
                  ].map((opt) => (
                    <button
                      key={opt.fps}
                      type="button"
                      onClick={() => setExportFps(opt.fps)}
                      className={`min-h-[48px] px-2 py-2 rounded-lg text-xs transition-colors cursor-pointer border flex flex-col items-center justify-center gap-0.5 ${
                        exportFps === opt.fps
                          ? 'bg-[#181b21] border-[#d9587a]/70 text-[#f3f2ee]'
                          : 'bg-[#090a0c] border-[#232730] text-[#989ca6] hover:text-[#f3f2ee]'
                      }`}
                    >
                      <span className="font-mono font-medium">{opt.fps} fps</span>
                      <span className="text-[10px] text-[#989ca6]">{opt.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#989ca6]">جودة الترميز</span>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: 'قياسية', mbps: 4 },
                    { label: 'عالية', mbps: 6 },
                    { label: 'فائقة', mbps: 10 },
                  ].map((opt) => (
                    <button
                      key={opt.mbps}
                      type="button"
                      onClick={() => setBitrateMbps(opt.mbps)}
                      className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer border ${
                        bitrateMbps === opt.mbps
                          ? 'bg-[#181b21] border-[#d9587a]/70 text-[#f3f2ee]'
                          : 'bg-[#090a0c] border-[#232730] text-[#989ca6] hover:text-[#f3f2ee]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="text-xs text-[#989ca6] leading-relaxed">
                تُرسم كل الإطارات ({totalFrameCount} إطارًا) عبر Pyodide داخل المتصفح. لاختصار الوقت على الهاتف اختر 24 أو 30 fps، وبعد اكتمال الفيديو يُحفظ تلقائياً حتى لو أعيد تحميل الصفحة.
              </p>
            </div>
          )}

          {/* Live Export Progress */}
          {isExporting && progress && (
            <div className="space-y-3 py-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[#f3f2ee] truncate">
                  {progress.statusText || 'جارٍ تسجيل الفيديو…'}
                </span>
                <span className="font-mono tabular-nums text-[#f3f2ee] shrink-0">
                  {progress.percent}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-[#232730] overflow-hidden">
                <div
                  className="h-full bg-[#d9587a] transition-all duration-150"
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              <div
                className="flex items-center justify-between text-[11px] text-[#989ca6] font-mono tabular-nums"
                dir="ltr"
              >
                <span>
                  {progress.frame} / {progress.totalFrames} frames
                </span>
                <span>
                  {etaSec !== null ? `~${etaSec}s left` : `${progress.seconds.toFixed(1)}s / ${config.duration}s`}
                </span>
              </div>

              <div className="flex items-start gap-2 rounded-lg bg-[#181b21] border border-[#2a2f3a] px-3 py-2.5 text-[11px] text-[#d6d7dc] leading-relaxed">
                <Smartphone className="w-3.5 h-3.5 text-[#d9587a] shrink-0 mt-0.5" />
                <span>
                  أبقِ هذه الصفحة مفتوحة حتى يكتمل التصدير — مغادرة المتصفح على الهاتف قد توقف العملية أو تعيد تحميل الصفحة.
                </span>
              </div>
            </div>
          )}

          {/* Error state */}
          {error && (
            <div className="rounded-lg bg-[#211316] border border-[#4a262c] px-3.5 py-2.5 text-xs text-[#f2c9cf] whitespace-pre-wrap max-h-40 overflow-auto">
              {error}
            </div>
          )}

          {/* Success result with video preview */}
          {result && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-sm text-[#4dbb86]">
                <span className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {restoredFromCache
                      ? `الفيديو محفوظ وجاهز للتحميل (${result.format.label})`
                      : `الفيديو جاهز للتحميل (${result.format.label})`}
                  </span>
                </span>
              </div>
              <div className="rounded-lg overflow-hidden bg-black border border-[#232730] max-h-60 flex items-center justify-center">
                <video
                  src={result.url}
                  controls
                  autoPlay
                  loop
                  muted
                  playsInline
                  className="max-h-60 w-auto"
                />
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="px-5 py-3.5 border-t border-[#232730] flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => downloadTextFile(pythonCode, scriptFilename)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 text-xs text-[#d6d7dc] hover:text-[#f3f2ee] bg-[#090a0c] hover:bg-[#181b21] border border-[#232730] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            ملف .py
          </button>

          <div className="flex items-center gap-2">
            {isExporting ? (
              <button
                type="button"
                onClick={handleCancel}
                className="min-h-[44px] px-5 text-sm font-medium text-[#f3f2ee] bg-[#181b21] hover:bg-[#232730] border border-[#2a2f3a] rounded-lg transition-colors cursor-pointer"
              >
                إلغاء
              </button>
            ) : result ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(result.url);
                    setResult(null);
                    setRestoredFromCache(false);
                  }}
                  title="إعادة التصدير"
                  aria-label="إعادة التصدير"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-[#989ca6] hover:text-[#f3f2ee] bg-[#090a0c] hover:bg-[#181b21] border border-[#232730] rounded-lg transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleDownloadVideo}
                  className="min-h-[44px] inline-flex items-center gap-2 px-5 text-sm font-medium text-white bg-[#d9587a] hover:bg-[#e56a8b] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" />
                  حفظ الفيديو
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={startExport}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 text-sm font-medium text-white bg-[#d9587a] hover:bg-[#e56a8b] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Film className="w-4 h-4" />
                بدء التصدير
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
