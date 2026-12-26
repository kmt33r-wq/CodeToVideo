import { Check, Copy, Download, Play } from 'lucide-react';
import { memo, useState } from 'react';
import { downloadTextFile } from '../engine/videoExporter';
import type { ParseResult } from '../types/studio';

interface CodePanelProps {
  code: string;
  filename: string;
  onChangeCode: (next: string) => void;
  onApplyCode: () => void;
  lastParseResult?: ParseResult | null;
  fullWidth?: boolean;
}

export const CodePanel = memo(function CodePanel({
  code,
  filename,
  onChangeCode,
  onApplyCode,
  lastParseResult,
  fullWidth = false,
}: CodePanelProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const lineCount = Math.max(1, code.split('\n').length);

  return (
    <section
      className={`bg-[#111317] flex flex-col min-h-0 h-full ${
        fullWidth
          ? 'flex-1 lg:border-l border-[#232730]'
          : 'w-full lg:w-[320px] xl:w-[404px] lg:border-r border-[#232730] shrink-0'
      }`}
    >
      {/* Clean single-row code toolbar with generous mobile hit targets */}
      <div className="min-h-[52px] px-3 lg:px-4 py-1.5 border-b border-[#232730] flex items-center justify-between gap-2 shrink-0">
        <span className="font-mono text-xs text-[#989ca6] truncate" dir="ltr">
          {filename}
          <span className="text-[#565b68] mx-1.5">·</span>
          <span className="tabular-nums">{lineCount}</span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onApplyCode}
            className="min-h-[40px] lg:min-h-[34px] inline-flex items-center gap-1.5 px-3 text-xs font-medium text-white bg-[#d9587a] hover:bg-[#e56a8b] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            تشغيل
          </button>
          <button
            type="button"
            onClick={handleCopy}
            aria-label="نسخ الكود"
            className="min-h-[40px] min-w-[40px] lg:min-h-[34px] lg:min-w-0 inline-flex items-center justify-center gap-1.5 px-2.5 text-xs text-[#d6d7dc] hover:text-[#f3f2ee] bg-[#181b21] border border-[#2a2f3a] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#4dbb86]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">{copied ? 'نُسخ' : 'نسخ'}</span>
          </button>
          <button
            type="button"
            onClick={() => downloadTextFile(code, filename)}
            aria-label="تنزيل ملف Python"
            className="min-h-[40px] min-w-[40px] lg:min-h-[34px] lg:min-w-0 inline-flex items-center justify-center gap-1 px-2.5 text-xs text-[#d6d7dc] hover:text-[#f3f2ee] bg-[#181b21] border border-[#2a2f3a] rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline font-mono">.py</span>
          </button>
        </div>
      </div>

      {/* Feedback strip when executing code */}
      {lastParseResult && (
        <div
          className={`px-4 py-2.5 text-xs border-b border-[#232730] shrink-0 ${
            lastParseResult.ok
              ? 'bg-[#111c17] text-[#a7dfc2]'
              : 'bg-[#211316] text-[#f2c9cf]'
          }`}
        >
          <p>{lastParseResult.summary}</p>
        </div>
      )}

      {/* Editable monospace Python surface */}
      <div className="flex-1 min-h-0 flex overflow-auto bg-[#090a0c]" dir="ltr">
        <div
          aria-hidden="true"
          className="select-none py-3.5 px-2.5 text-right font-mono text-[11px] leading-[1.65] text-[#555a66] bg-[#0c0e11] border-r border-[#1b1e26] shrink-0 tabular-nums"
        >
          {Array.from({ length: lineCount }, (_, i) => (
            <div key={i}>{i + 1}</div>
          ))}
        </div>
        <textarea
          value={code}
          onChange={(e) => onChangeCode(e.target.value)}
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          aria-label="محرر كود بايثون"
          className="flex-1 min-w-0 py-3.5 px-3 font-mono text-[12px] sm:text-[12.5px] leading-[1.65] text-[#e6e5e1] bg-transparent resize-none focus:outline-none whitespace-pre overflow-x-auto"
          style={{ minHeight: `${Math.max(320, lineCount * 20.6 + 28)}px` }}
        />
      </div>
    </section>
  );
});
