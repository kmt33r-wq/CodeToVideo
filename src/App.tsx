/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Code2, LayoutGrid, PlaySquare, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CodePanel } from './components/CodePanel';
import { ExportModal } from './components/ExportModal';
import { ImportModal } from './components/ImportModal';
import { InspectorPanel } from './components/InspectorPanel';
import { PreviewStage } from './components/PreviewStage';
import { TemplatesGallery } from './components/TemplatesGallery';
import { TopBar } from './components/TopBar';
import { createConfigFromTemplate, getTemplateById } from './data/presets';
import {
  DEFAULT_PYTHON_TEMPLATE,
  getPythonTemplateEntry,
  loadPythonTemplateSource,
} from './data/pythonTemplates';
import type {
  AnimationConfig,
  ParseResult,
  SavedPreset,
  TemplateId,
  WorkspaceTab,
} from './types/studio';

const STORAGE_KEY = 'athar_studio_saved_presets_v1';

type MobilePane = 'preview' | 'settings' | 'code' | 'templates';

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isDesktop;
}

function loadSavedPresets(): SavedPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedPreset[];
    return Array.isArray(parsed)
      ? parsed.map((p) => ({
          ...p,
          config: { ...p.config, duration: 15 },
        }))
      : [];
  } catch {
    return [];
  }
}

export default function App() {
  const isDesktop = useIsDesktop();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('editor');
  const [mobilePane, setMobilePane] = useState<MobilePane>('preview');
  const [config, setConfig] = useState<AnimationConfig>(() =>
    createConfigFromTemplate(DEFAULT_PYTHON_TEMPLATE.id, {
      width: 720,
      height: 1280,
      fps: 30,
      duration: 15,
      signature: DEFAULT_PYTHON_TEMPLATE.defaultSignature,
      showCodeScroll: true,
      showGlow: true,
    })
  );
  const [pythonCode, setPythonCode] = useState<string>('');
  const [appliedCode, setAppliedCode] = useState<string>('');
  const [scriptFilename, setScriptFilename] = useState<string>(DEFAULT_PYTHON_TEMPLATE.filename);
  const [codeVersion, setCodeVersion] = useState<number>(1);
  const [lastParseResult, setLastParseResult] = useState<ParseResult | null>(null);

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isLooping, setIsLooping] = useState<boolean>(true);
  const [isEngineReady, setIsEngineReady] = useState<boolean>(false);
  const [isBakedVideoActive, setIsBakedVideoActive] = useState<boolean>(false);

  const [importOpen, setImportOpen] = useState<boolean>(false);
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [savedPresets, setSavedPresets] = useState<SavedPreset[]>(loadSavedPresets);
  const [notice, setNotice] = useState<string | null>(null);

  const lastTickRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 2400);
  }, []);

  // Load the default unchanged Python file on startup
  useEffect(() => {
    let cancelled = false;
    loadPythonTemplateSource(DEFAULT_PYTHON_TEMPLATE)
      .then((src) => {
        if (cancelled) return;
        setPythonCode(src);
        setAppliedCode(src);
        setScriptFilename(DEFAULT_PYTHON_TEMPLATE.filename);
        setCodeVersion((v) => v + 1);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        showNotice(err instanceof Error ? err.message : 'تعذر تحميل ملف بايثون');
      });
    return () => {
      cancelled = true;
    };
  }, [showNotice]);

  // Persist saved presets
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedPresets));
    } catch {
      // Ignore storage quota errors
    }
  }, [savedPresets]);

  // Playback loop (waits until Pyodide finishes compiling; yields to native <video> when baked preview is active)
  useEffect(() => {
    if (!isPlaying || exportOpen || !isEngineReady || isBakedVideoActive) {
      lastTickRef.current = null;
      return;
    }

    let rafId = 0;
    let accumSec = 0;
    const minStep = 1 / 24;
    const tick = (now: number) => {
      if (lastTickRef.current === null) {
        lastTickRef.current = now;
      }
      const deltaSec = Math.min(0.1, (now - lastTickRef.current) / 1000) * (config.speed || 1);
      lastTickRef.current = now;
      accumSec += deltaSec;

      if (accumSec >= minStep) {
        const step = accumSec;
        accumSec = 0;
        setCurrentTime((prev) => {
          const next = prev + step;
          if (next >= config.duration) {
            if (isLooping) {
              return next % config.duration;
            }
            setIsPlaying(false);
            return config.duration;
          }
          return next;
        });
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isLooping, config.duration, config.speed, exportOpen, isEngineReady, isBakedVideoActive]);

  // Keyboard shortcut: Space toggles playback outside text inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (isEditing) return;
      if (e.code === 'Space' && !importOpen && !exportOpen) {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [importOpen, exportOpen]);

  const handleSelectTab = useCallback((tab: WorkspaceTab) => {
    setActiveTab(tab);
    if (tab === 'editor') setMobilePane('preview');
    if (tab === 'templates') setMobilePane('templates');
    if (tab === 'code') setMobilePane('code');
  }, []);

  const handleSelectMobilePane = useCallback((pane: MobilePane) => {
    setMobilePane(pane);
    if (pane === 'preview' || pane === 'settings') setActiveTab('editor');
    if (pane === 'code') setActiveTab('code');
    if (pane === 'templates') setActiveTab('templates');
  }, []);

  const handleSelectTemplate = useCallback(
    async (id: TemplateId) => {
      const entry = getPythonTemplateEntry(id) ?? DEFAULT_PYTHON_TEMPLATE;
      try {
        const src = await loadPythonTemplateSource(entry);
        setConfig((prev) =>
          createConfigFromTemplate(entry.id, {
            width: prev.width,
            height: prev.height,
            fps: prev.fps,
            duration: 15,
            signature: prev.signature || entry.defaultSignature,
            showCodeScroll: prev.showCodeScroll,
            showGlow: prev.showGlow,
          })
        );
        setPythonCode(src);
        setAppliedCode(src);
        setScriptFilename(entry.filename);
        setLastParseResult(null);
        setCodeVersion((v) => v + 1);
        setCurrentTime(0);
        setIsPlaying(true);
        setActiveTab('editor');
        setMobilePane('preview');
      } catch (err) {
        showNotice(err instanceof Error ? err.message : 'تعذر تحميل القالب');
      }
    },
    [showNotice]
  );

  // Never overwrite the user's unchanged Python file when tweaking UI controls
  const handleUpdateConfig = useCallback((patch: Partial<AnimationConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch, duration: 15 }));
  }, []);

  const handleOpenImport = useCallback(() => setImportOpen(true), []);
  const handleOpenExport = useCallback(() => {
    setIsPlaying(false);
    setExportOpen(true);
  }, []);
  const handleTogglePlay = useCallback(() => setIsPlaying((p) => !p), []);
  const handleRestart = useCallback(() => {
    setCurrentTime(0);
    setIsPlaying(true);
  }, []);
  const handleSeek = useCallback((sec: number) => setCurrentTime(sec), []);
  const handleToggleLoop = useCallback(() => setIsLooping((l) => !l), []);
  const handleVideoTimeSync = useCallback((sec: number, ended?: boolean) => {
    setCurrentTime(sec);
    if (ended) {
      setIsPlaying(false);
    }
  }, []);

  const handleReplay = useCallback(() => {
    setCurrentTime(0);
    setIsPlaying(true);
    setMobilePane('preview');
    showNotice('أُعيد تشغيل مشهد بايثون من البداية');
  }, [showNotice]);

  // Execute the edited Python source verbatim in Pyodide
  const handleApplyCode = useCallback(() => {
    if (!pythonCode.trim()) {
      setLastParseResult({
        ok: false,
        summary: 'الملف فارغ. أدخل كود Python ثم اضغط تشغيل.',
        warnings: [],
        config,
        detectedItems: [],
      });
      return;
    }
    setLastParseResult({
      ok: true,
      summary: 'جارٍ تشغيل كود بايثون كما هو داخل Pyodide…',
      warnings: [],
      config,
      detectedItems: [scriptFilename],
    });
    setAppliedCode(pythonCode);
    setCodeVersion((v) => v + 1);
    setCurrentTime(0);
    setIsPlaying(true);
    setMobilePane('preview');
    showNotice('تم تشغيل الكود وتحديث المعاينة');
  }, [pythonCode, config, scriptFilename, showNotice]);

  const handleImportCode = useCallback(
    (rawCode: string, label: string) => {
      setPythonCode(rawCode);
      setAppliedCode(rawCode);
      setScriptFilename(label || 'custom_template.py');
      setConfig((prev) => ({
        ...prev,
        customMode: true,
        customSourceLabel: label,
        duration: 15,
      }));
      setLastParseResult({
        ok: true,
        summary: `تم تحميل ${label} للتشغيل عبر Pyodide دون تعديل الكود.`,
        warnings: [],
        config,
        detectedItems: [label],
      });
      setCodeVersion((v) => v + 1);
      setCurrentTime(0);
      setIsPlaying(true);
      setActiveTab('editor');
      setMobilePane('preview');
      showNotice(`تم فتح ${label}`);
    },
    [config, showNotice]
  );

  const handleSavePreset = useCallback(() => {
    const tpl = getTemplateById(config.template);
    const title = config.titleText.trim() || `${tpl.name} · ${savedPresets.length + 1}`;
    const preset: SavedPreset = {
      id: `preset_${Date.now()}`,
      name: title,
      createdAt: Date.now(),
      config: { ...(JSON.parse(JSON.stringify(config)) as AnimationConfig), duration: 15 },
    };
    setSavedPresets((prev) => [preset, ...prev]);
    showNotice('تم الحفظ في «محفوظاتي»');
  }, [config, savedPresets.length, showNotice]);

  const handleLoadPreset = useCallback(
    (preset: SavedPreset) => {
      const cloned = {
        ...(JSON.parse(JSON.stringify(preset.config)) as AnimationConfig),
        duration: 15,
      };
      setConfig(cloned);
      const entry = getPythonTemplateEntry(cloned.template) ?? DEFAULT_PYTHON_TEMPLATE;
      loadPythonTemplateSource(entry)
        .then((src) => {
          setPythonCode(src);
          setAppliedCode(src);
          setScriptFilename(entry.filename);
          setCodeVersion((v) => v + 1);
        })
        .catch(() => {});
      setCurrentTime(0);
      setIsPlaying(true);
      setActiveTab('editor');
      setMobilePane('preview');
      showNotice(`تم فتح «${preset.name}»`);
    },
    [showNotice]
  );

  const handleDeletePreset = useCallback((id: string) => {
    setSavedPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const mobileNavItems: Array<{
    id: MobilePane;
    label: string;
    icon: typeof PlaySquare;
  }> = [
    { id: 'preview', label: 'المعاينة', icon: PlaySquare },
    { id: 'settings', label: 'الإعدادات', icon: SlidersHorizontal },
    { id: 'code', label: 'الكود', icon: Code2 },
    { id: 'templates', label: 'القوالب', icon: LayoutGrid },
  ];

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#090a0c] text-[#f3f2ee] overflow-hidden">
      <TopBar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        onOpenImport={handleOpenImport}
        onOpenExport={handleOpenExport}
      />

      {/* Non-blocking subtle feedback notice */}
      {notice && (
        <div className="fixed bottom-20 lg:bottom-16 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-lg bg-[#181b21] border border-[#323744] text-xs font-medium text-[#f3f2ee] shadow-xl pointer-events-none whitespace-nowrap">
          {notice}
        </div>
      )}

      {/* Main Workspace Area — full 3-column desktop studio, single focused pane on Android */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {isDesktop ? (
          <div className="flex flex-1 min-w-0 min-h-0">
            {activeTab === 'editor' && (
              <>
                <InspectorPanel
                  config={config}
                  scriptFilename={scriptFilename}
                  onSelectTemplate={handleSelectTemplate}
                  onUpdateConfig={handleUpdateConfig}
                  onOpenImport={handleOpenImport}
                  onReplay={handleReplay}
                  onSavePreset={handleSavePreset}
                />
                <PreviewStage
                  config={config}
                  pythonCode={appliedCode}
                  scriptFilename={scriptFilename}
                  codeVersion={codeVersion}
                  currentTime={currentTime}
                  isPlaying={isPlaying}
                  isLooping={isLooping}
                  onTogglePlay={handleTogglePlay}
                  onRestart={handleRestart}
                  onSeek={handleSeek}
                  onToggleLoop={handleToggleLoop}
                  onReadyChange={setIsEngineReady}
                  onBakedModeChange={setIsBakedVideoActive}
                  onVideoTimeSync={handleVideoTimeSync}
                />
                <CodePanel
                  code={pythonCode}
                  filename={scriptFilename}
                  onChangeCode={setPythonCode}
                  onApplyCode={handleApplyCode}
                  lastParseResult={lastParseResult}
                />
              </>
            )}

            {activeTab === 'templates' && (
              <TemplatesGallery
                activeTemplate={config.template}
                savedPresets={savedPresets}
                onChooseTemplate={handleSelectTemplate}
                onOpenImport={handleOpenImport}
                onLoadPreset={handleLoadPreset}
                onDeletePreset={handleDeletePreset}
              />
            )}

            {activeTab === 'code' && (
              <>
                <CodePanel
                  code={pythonCode}
                  filename={scriptFilename}
                  onChangeCode={setPythonCode}
                  onApplyCode={handleApplyCode}
                  lastParseResult={lastParseResult}
                  fullWidth
                />
                <div className="flex-1 min-w-0 min-h-0 flex flex-col">
                  <PreviewStage
                    config={config}
                    pythonCode={appliedCode}
                    scriptFilename={scriptFilename}
                    codeVersion={codeVersion}
                    currentTime={currentTime}
                    isPlaying={isPlaying}
                    isLooping={isLooping}
                    onTogglePlay={handleTogglePlay}
                    onRestart={handleRestart}
                    onSeek={handleSeek}
                    onToggleLoop={handleToggleLoop}
                    onReadyChange={setIsEngineReady}
                    onBakedModeChange={setIsBakedVideoActive}
                    onVideoTimeSync={handleVideoTimeSync}
                  />
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden">
            {mobilePane === 'preview' && (
              <PreviewStage
                config={config}
                pythonCode={appliedCode}
                scriptFilename={scriptFilename}
                codeVersion={codeVersion}
                currentTime={currentTime}
                isPlaying={isPlaying}
                isLooping={isLooping}
                onTogglePlay={handleTogglePlay}
                onRestart={handleRestart}
                onSeek={handleSeek}
                onToggleLoop={handleToggleLoop}
                onReadyChange={setIsEngineReady}
                onBakedModeChange={setIsBakedVideoActive}
                onVideoTimeSync={handleVideoTimeSync}
              />
            )}

            {mobilePane === 'settings' && (
              <InspectorPanel
                config={config}
                scriptFilename={scriptFilename}
                onSelectTemplate={handleSelectTemplate}
                onUpdateConfig={handleUpdateConfig}
                onOpenImport={() => setImportOpen(true)}
                onReplay={handleReplay}
                onSavePreset={handleSavePreset}
              />
            )}

            {mobilePane === 'code' && (
              <CodePanel
                code={pythonCode}
                filename={scriptFilename}
                onChangeCode={setPythonCode}
                onApplyCode={handleApplyCode}
                lastParseResult={lastParseResult}
                fullWidth
              />
            )}

            {mobilePane === 'templates' && (
              <TemplatesGallery
                activeTemplate={config.template}
                savedPresets={savedPresets}
                onChooseTemplate={handleSelectTemplate}
                onOpenImport={() => setImportOpen(true)}
                onLoadPreset={handleLoadPreset}
                onDeletePreset={handleDeletePreset}
              />
            )}
          </div>
        )}
      </div>

      {/* Android Mobile Bottom Tab Bar (56px height + safe-area inset) */}
      <nav
        aria-label="التنقل على الهاتف"
        className="lg:hidden grid grid-cols-4 border-t border-[#232730] bg-[#0e1014]/95 backdrop-blur-md pb-safe shrink-0 z-30"
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = mobilePane === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectMobilePane(item.id)}
              className={`min-h-[56px] flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                active ? 'text-[#f3f2ee]' : 'text-[#989ca6]'
              }`}
            >
              <Icon
                className={`w-[20px] h-[20px] transition-colors ${
                  active ? 'text-[#d9587a]' : 'text-[#989ca6]'
                }`}
                strokeWidth={active ? 2.2 : 1.75}
              />
              <span className="text-[11px] font-medium leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <ImportModal
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        onImportCode={handleImportCode}
      />

      <ExportModal
        isOpen={exportOpen}
        config={config}
        pythonCode={pythonCode}
        scriptFilename={scriptFilename}
        onClose={() => setExportOpen(false)}
      />
    </div>
  );
}
