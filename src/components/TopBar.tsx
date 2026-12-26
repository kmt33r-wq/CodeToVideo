import { memo } from 'react';
import type { WorkspaceTab } from '../types/studio';

interface TopBarProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenImport: () => void;
  onOpenExport: () => void;
}

export const TopBar = memo(function TopBar({
  activeTab,
  onSelectTab,
  onOpenImport,
  onOpenExport,
}: TopBarProps) {
  const navItems: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'editor', label: 'المُحرّر' },
    { id: 'templates', label: 'القوالب' },
    { id: 'code', label: 'الكود' },
  ];

  return (
    <header className="h-[52px] lg:h-14 w-full pt-safe border-b border-[#232730] bg-[#0e1014]/95 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-4 lg:gap-8 shrink-0 z-30">
      {/* Zone 1: Single-line brand wordmark */}
      <button
        type="button"
        onClick={() => onSelectTab('editor')}
        className="font-sans text-[17px] lg:text-lg font-semibold tracking-tight text-[#f3f2ee] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9587a] rounded min-h-[40px] flex items-center"
      >
        أثر ستوديو
      </button>

      {/* Zone 2: Clean single-line text navigation (desktop only; mobile uses bottom thumb tab bar) */}
      <nav
        className="hidden lg:flex items-center gap-7"
        aria-label="التنقل الرئيسي"
      >
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative h-14 flex items-center text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9587a] ${
                isActive ? 'text-[#f3f2ee]' : 'text-[#989ca6] hover:text-[#f3f2ee]'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 inset-x-0 h-[2px] bg-[#d9587a]"
                />
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenImport}
          className="h-14 flex items-center text-sm font-medium text-[#989ca6] hover:text-[#f3f2ee] whitespace-nowrap shrink-0 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9587a]"
        >
          فتح ملف .py
        </button>
      </nav>

      {/* Zone 3: Single primary action */}
      <div className="shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          className="h-9 lg:h-9 px-4 text-[13px] lg:text-sm font-medium text-[#ffffff] bg-[#d9587a] hover:bg-[#e56a8b] active:scale-[0.98] rounded-md transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1014] focus-visible:ring-[#d9587a]"
        >
          تصدير MP4
        </button>
      </div>
    </header>
  );
});
