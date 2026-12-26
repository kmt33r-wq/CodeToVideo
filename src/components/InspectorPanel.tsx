import { Bookmark, FileUp, RotateCcw } from 'lucide-react';
import { memo, useLayoutEffect, useRef } from 'react';
import { RESOLUTION_PRESETS } from '../data/presets';
import { PYTHON_TEMPLATES } from '../data/pythonTemplates';
import type { AnimationConfig, TemplateId } from '../types/studio';

let savedInspectorScrollTop = 0;

interface InspectorPanelProps {
  config: AnimationConfig;
  scriptFilename: string;
  onSelectTemplate: (id: TemplateId) => void;
  onUpdateConfig: (patch: Partial<AnimationConfig>) => void;
  onOpenImport: () => void;
  onReplay: () => void;
  onSavePreset: () => void;
}

export const InspectorPanel = memo(function InspectorPanel({
  config,
  scriptFilename,
  onSelectTemplate,
  onUpdateConfig,
  onOpenImport,
  onReplay,
  onSavePreset,
}: InspectorPanelProps) {
  const scrollRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && savedInspectorScrollTop > 0) {
      el.scrollTop = savedInspectorScrollTop;
    }
  }, []);

  return (
    <aside
      ref={scrollRef}
      onScroll={(e) => {
        savedInspectorScrollTop = e.currentTarget.scrollTop;
      }}
      className="w-full h-full lg:w-[292px] lg:border-l border-[#232730] bg-[#111317] flex flex-col shrink-0 overflow-y-auto"
    >
      {/* Section 1: Active Python Template */}
      <section className="p-4 lg:p-5 border-b border-[#232730]">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[13px] font-semibold text-[#f3f2ee]">ملف القالب</h2>
          <button
            type="button"
            onClick={onReplay}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-2 text-xs text-[#989ca6] hover:text-[#f3f2ee] transition-colors cursor-pointer whitespace-nowrap shrink-0 rounded"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            إعادة
          </button>
        </div>

        <div className="space-y-1.5">
          {PYTHON_TEMPLATES.map((tpl) => {
            const active = config.template === tpl.id && !config.customMode;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onSelectTemplate(tpl.id)}
                className={`w-full min-h-[48px] text-right px-3.5 py-2.5 rounded-lg transition-colors cursor-pointer flex items-center justify-between gap-3 border ${
                  active
                    ? 'bg-[#181b21] border-[#d9587a]/60 text-[#f3f2ee]'
                    : 'bg-transparent border-[#232730] text-[#989ca6] hover:bg-[#181b21] hover:text-[#f3f2ee]'
                }`}
              >
                <span className="min-w-0">
                  <span className="block text-sm font-medium truncate">{tpl.title}</span>
                  <span className="block text-[11px] font-mono text-[#989ca6] truncate" dir="ltr">
                    {tpl.filename}
                  </span>
                </span>
              </button>
            );
          })}

          {config.customMode && (
            <div className="px-3.5 py-2.5 rounded-lg bg-[#181b21] border border-[#d9587a]/60">
              <div className="text-xs text-[#989ca6]">ملف مخصّص نشط</div>
              <div className="text-sm font-mono text-[#f3f2ee] truncate mt-0.5" dir="ltr">
                {scriptFilename}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenImport}
          className="mt-3 w-full min-h-[44px] flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#d6d7dc] hover:text-[#f3f2ee] bg-[#090a0c] hover:bg-[#181b21] border border-[#232730] rounded-lg transition-colors cursor-pointer"
        >
          <FileUp className="w-4 h-4 text-[#989ca6]" />
          فتح ملف Python من جهازك
        </button>
      </section>

      {/* Section 2: Signature / Account Name */}
      <section className="p-4 lg:p-5 border-b border-[#232730]">
        <label htmlFor="sig-input" className="block text-[13px] font-semibold text-[#f3f2ee] mb-2.5">
          التوقيع أسفل المشهد
        </label>
        <input
          id="sig-input"
          type="text"
          value={config.signature}
          onChange={(e) => onUpdateConfig({ signature: e.target.value })}
          placeholder="ahm3d.dev"
          dir="auto"
          className="w-full min-h-[44px] px-3.5 py-2 text-[15px] lg:text-sm bg-[#090a0c] border border-[#232730] rounded-lg text-[#f3f2ee] placeholder:text-[#646974] focus:outline-none focus:border-[#d9587a] transition-colors font-mono"
        />
        <p className="mt-2 text-xs text-[#989ca6] leading-relaxed">
          يظهر مباشرة أعلى شريط الكود في المعاينة وفي ملف الفيديو المصدَّر.
        </p>
      </section>

      {/* Section 3: Video Output Settings */}
      <section className="p-4 lg:p-5 border-b border-[#232730] space-y-5">
        <h2 className="text-[13px] font-semibold text-[#f3f2ee]">إعدادات الفيديو</h2>

        <div>
          <span className="block text-xs text-[#989ca6] mb-2">أبعاد العرض</span>
          <div className="grid grid-cols-2 gap-2">
            {RESOLUTION_PRESETS.map((res) => {
              const active = config.width === res.width && config.height === res.height;
              return (
                <button
                  key={res.id}
                  type="button"
                  onClick={() => onUpdateConfig({ width: res.width, height: res.height })}
                  className={`min-h-[44px] px-3 py-2 rounded-lg text-xs transition-colors cursor-pointer flex items-center justify-between gap-2 border ${
                    active
                      ? 'bg-[#181b21] border-[#d9587a]/70 text-[#f3f2ee]'
                      : 'bg-[#090a0c] border-[#232730] text-[#989ca6] hover:text-[#f3f2ee] hover:border-[#323744]'
                  }`}
                >
                  <span className="truncate font-medium">{res.label}</span>
                  <span className="font-mono tabular-nums text-[11px] shrink-0" dir="ltr">
                    {res.ratio}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-[#989ca6]">معدل الإطارات</span>
          <div className="flex items-center gap-1 bg-[#090a0c] p-1 rounded-lg border border-[#232730]">
            {[24, 30, 60].map((fps) => (
              <button
                key={fps}
                type="button"
                onClick={() => onUpdateConfig({ fps })}
                className={`min-w-[44px] min-h-[36px] lg:min-h-[30px] lg:min-w-[40px] px-2 rounded-md text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                  config.fps === fps
                    ? 'bg-[#232730] text-[#f3f2ee] font-medium'
                    : 'text-[#989ca6] hover:text-[#f3f2ee]'
                }`}
              >
                {fps}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-[#989ca6]">المدة الثابتة</span>
          <span className="font-mono tabular-nums text-[#f3f2ee]" dir="ltr">
            15s · {config.width}×{config.height}
          </span>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#989ca6]">سرعة المعاينة</span>
            <span className="font-mono tabular-nums text-[#f3f2ee]" dir="ltr">
              {config.speed.toFixed(1)}×
            </span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.0}
            step={0.1}
            value={config.speed}
            onChange={(e) => onUpdateConfig({ speed: Number(e.target.value) })}
            aria-label="سرعة المعاينة"
            className="studio-slider w-full"
          />
        </div>
      </section>

      {/* Section 4: Display Toggles */}
      <section className="p-4 lg:p-5 border-b border-[#232730] space-y-1">
        <h2 className="text-[13px] font-semibold text-[#f3f2ee] mb-2">خيارات العرض</h2>
        <label className="min-h-[44px] flex items-center justify-between gap-3 text-sm text-[#e4e3df] cursor-pointer rounded-md hover:bg-[#181b21]/60 px-1.5 transition-colors">
          <span>شريط الكود المتحرّك</span>
          <input
            type="checkbox"
            checked={config.showCodeScroll !== false}
            onChange={(e) => onUpdateConfig({ showCodeScroll: e.target.checked })}
            className="accent-[#d9587a] w-5 h-5 lg:w-4 lg:h-4 rounded cursor-pointer"
          />
        </label>
        <label className="min-h-[44px] flex items-center justify-between gap-3 text-sm text-[#e4e3df] cursor-pointer rounded-md hover:bg-[#181b21]/60 px-1.5 transition-colors">
          <span>توهج الإضاءة (Bloom)</span>
          <input
            type="checkbox"
            checked={config.showGlow}
            onChange={(e) => onUpdateConfig({ showGlow: e.target.checked })}
            className="accent-[#d9587a] w-5 h-5 lg:w-4 lg:h-4 rounded cursor-pointer"
          />
        </label>
      </section>

      {/* Section 5: Save preset */}
      <section className="p-4 lg:p-5 mt-auto">
        <button
          type="button"
          onClick={onSavePreset}
          className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#f3f2ee] bg-[#181b21] hover:bg-[#21252e] border border-[#2a2f3a] rounded-lg transition-colors cursor-pointer"
        >
          <Bookmark className="w-4 h-4 text-[#d9587a]" />
          حفظ في محفوظاتي
        </button>
      </section>
    </aside>
  );
});
