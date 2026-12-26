import { ArrowUpLeft, FileCode2, FileUp, Trash2 } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { PYTHON_TEMPLATES } from '../data/pythonTemplates';
import type { SavedPreset, TemplateId } from '../types/studio';

let savedTemplatesScrollTop = 0;

interface TemplatesGalleryProps {
  activeTemplate: TemplateId;
  savedPresets: SavedPreset[];
  onChooseTemplate: (id: TemplateId) => void;
  onOpenImport: () => void;
  onLoadPreset: (preset: SavedPreset) => void;
  onDeletePreset: (id: string) => void;
}

export function TemplatesGallery({
  activeTemplate,
  savedPresets,
  onChooseTemplate,
  onOpenImport,
  onLoadPreset,
  onDeletePreset,
}: TemplatesGalleryProps) {
  const scrollRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && savedTemplatesScrollTop > 0) {
      el.scrollTop = savedTemplatesScrollTop;
    }
  }, []);

  return (
    <main
      ref={scrollRef}
      onScroll={(e) => {
        savedTemplatesScrollTop = e.currentTarget.scrollTop;
      }}
      className="flex-1 min-h-0 overflow-y-auto bg-[#090a0c] px-4 sm:px-6 lg:px-10 py-6 lg:py-10"
    >
      <div className="max-w-5xl mx-auto space-y-12 pb-6">
        {/* Header Row */}
        <section>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-[#232730]">
            <div className="max-w-xl">
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#f3f2ee] tracking-tight [text-wrap:balance]">
                قوالب Python
              </h1>
              <p className="text-sm text-[#989ca6] mt-2 leading-relaxed">
                كل قالب عبارة عن ملف بايثون واحد يُنفَّذ مباشرة كما هو داخل المتصفح. يمكنك فتح أي ملف خاص بك أو اختيار القالب المتاح أدناه.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenImport}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-[#f3f2ee] bg-[#181b21] hover:bg-[#21252e] border border-[#2a2f3a] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileUp className="w-4 h-4 text-[#d9587a]" />
              فتح ملف .py
            </button>
          </div>

          {/* Template Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-6">
            {PYTHON_TEMPLATES.map((tpl) => {
              const isSelected = activeTemplate === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => onChooseTemplate(tpl.id)}
                  className={`group text-right rounded-xl overflow-hidden bg-[#111317] border transition-colors cursor-pointer flex flex-col ${
                    isSelected
                      ? 'border-[#d9587a]/70'
                      : 'border-[#232730] hover:border-[#383e4d]'
                  }`}
                >
                  <div className="w-full aspect-[4/3] bg-[#000000] px-6 py-8 flex flex-col justify-between border-b border-[#232730]">
                    <div className="flex items-center justify-between text-xs text-[#989ca6]">
                      <span>{tpl.category}</span>
                      <ArrowUpLeft className="w-4 h-4 text-[#989ca6] group-hover:text-[#f3f2ee] group-hover:-translate-y-0.5 group-hover:-translate-x-0.5 transition-transform" />
                    </div>
                    <div className="space-y-1.5 text-left" dir="ltr">
                      <FileCode2
                        className={`w-6 h-6 ${
                          tpl.id === 'rose-bouquet'
                            ? 'text-[#fb7185]'
                            : tpl.id === 'snowy-village'
                              ? 'text-[#93c5fd]'
                              : tpl.id === 'rainy-boat'
                                ? 'text-[#38bdf8]'
                                : tpl.id === 'rain-dance'
                                  ? 'text-[#fbbf24]'
                                  : tpl.id === 'rain-embrace'
                                    ? 'text-[#c084fc]'
                                    : tpl.category === 'أشجار'
                                      ? 'text-[#6ee7b7]'
                                      : tpl.category === 'تلج'
                                        ? 'text-[#7dd3fc]'
                                        : tpl.id === 'particle-butterfly'
                                          ? 'text-[#38bdf8]'
                                          : tpl.id === 'lotus-pond'
                                            ? 'text-[#34d399]'
                                            : tpl.id === 'sakura-branch'
                                              ? 'text-[#f48fb1]'
                                              : tpl.id === 'rose'
                                                ? 'text-[#fb4f68]'
                                                : 'text-[#d9587a]'
                        }`}
                      />
                      <div className="font-mono text-sm text-[#f3f2ee]">{tpl.filename}</div>
                      <div className="text-xs font-mono text-[#989ca6]">
                        Pyodide · NumPy · Pillow
                      </div>
                    </div>
                  </div>
                  <div className="p-5 flex-1 flex flex-col gap-2">
                    <h2 className="font-display text-base font-semibold text-[#f3f2ee]">
                      {tpl.title}
                    </h2>
                    <p className="text-xs text-[#989ca6] leading-relaxed">{tpl.description}</p>
                    <div className="pt-2 text-xs text-[#d9587a] font-medium">
                      {isSelected ? 'نشط حاليًا في المحرر' : 'فتح في المحرر'}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Saved Presets */}
        <section className="pt-8 border-t border-[#232730]">
          <div className="mb-5">
            <h2 className="font-display text-xl font-semibold text-[#f3f2ee]">محفوظاتي</h2>
            <p className="text-sm text-[#989ca6] mt-1">
              الإعدادات التي تحفظها من لوحة التحكم تبقى مخزّنة في متصفحك.
            </p>
          </div>

          {savedPresets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#2a2f3a] bg-[#111317]/60 px-6 py-10 text-center">
              <p className="text-sm text-[#989ca6]">
                لا توجد إعدادات محفوظة بعد. اضبط التوقيع والأبعاد ثم اضغط «حفظ في محفوظاتي».
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {savedPresets.map((preset) => (
                <div
                  key={preset.id}
                  className="rounded-xl border border-[#232730] bg-[#111317] p-4 flex items-center justify-between gap-3 hover:border-[#383e4d] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onLoadPreset(preset)}
                    className="text-right min-w-0 flex-1 min-h-[44px] flex flex-col justify-center cursor-pointer"
                  >
                    <span className="text-sm font-medium text-[#f3f2ee] truncate">
                      {preset.name}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#989ca6] mt-0.5" dir="ltr">
                      {preset.config.width}×{preset.config.height} · {preset.config.fps} fps ·{' '}
                      {preset.config.duration}s
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePreset(preset.id)}
                    aria-label={`حذف ${preset.name}`}
                    className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#989ca6] hover:text-[#e56372] rounded-lg hover:bg-[#181b21] transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
