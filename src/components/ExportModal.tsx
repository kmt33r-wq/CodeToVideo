import { CheckCircle2, Download, Film, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  detectBestVideoFormat,
  downloadTextFile,
  exportPyodideVideo,
  type ExportProgress,
  type ExportResult,
} from '../engine/videoExporter';
import type { AnimationConfig } from '../types/studio';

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
  const [bitrateMbps, setBitrateMbps] = useState(6);
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const format = detectBestVideoFormat();

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      setIsExporting(false);
      setProgress(null);
      setError(null);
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
    setIsExporting(true);
    setProgress({
      frame: 0,
      totalFrames: Math.round(config.fps * config.duration),
      seconds: 0,
      percent: 0,
      statusText: 'جارٍ بدء التصدير عبر Pyodide…',
    });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const exported = await exportPyodideVideo({
        config,
        sourceCode: pythonCode,
        filename: scriptFilename,
        bitrateMbps,
        artWidth: 420,
        artHeight: 560,
        onProgress: (p) => setProgress(p),
        signal: controller.signal,
      });
      setResult(exported);
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setError((err as Error).message || 'حدث خطأ أثناء تصدير الفيديو.');
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    setIsExporting(false);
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
                {config.duration}s · {config.fps} fps
              </dd>
            </div>
          </dl>

          {/* Quality selector */}
          {!isExporting && !result && (
            <div className="space-y-2.5">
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
              <p className="text-xs text-[#989ca6] leading-relaxed">
                تُرسم كل الإطارات ({Math.round(config.fps * config.duration)} إطارًا) عبر Pyodide مباشرة من ملف بايثون ثم تُرمَّز إلى MP4 داخل المتصفح.
              </p>
            </div>
          )}

          {/* Live Export Progress */}
          {isExporting && progress && (
            <div className="space-y-2.5 py-1">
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
                  {progress.seconds.toFixed(1)}s / {config.duration}s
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
              <div className="flex items-center gap-2 text-sm text-[#4dbb86]">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>الفيديو جاهز للتحميل ({result.format.label})</span>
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
              <button
                type="button"
                onClick={handleDownloadVideo}
                className="min-h-[44px] inline-flex items-center gap-2 px-5 text-sm font-medium text-white bg-[#d9587a] hover:bg-[#e56a8b] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                حفظ الفيديو
              </button>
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
