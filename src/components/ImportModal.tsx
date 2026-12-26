import { FileCode2, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { DEFAULT_PYTHON_TEMPLATE, loadPythonTemplateSource } from '../data/pythonTemplates';

interface ImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportCode: (code: string, label: string) => void;
}

export function ImportModal({ isOpen, onClose, onImportCode }: ImportModalProps) {
  const [pasted, setPasted] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleFile = async (file: File) => {
    const text = await file.text();
    onImportCode(text, file.name);
    setPasted('');
    onClose();
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  };

  const handleApplyPasted = () => {
    if (!pasted.trim()) return;
    onImportCode(pasted, 'custom_script.py');
    setPasted('');
    onClose();
  };

  const handleLoadPeony = async () => {
    setLoadingSample(true);
    try {
      const code = await loadPythonTemplateSource(DEFAULT_PYTHON_TEMPLATE);
      onImportCode(code, DEFAULT_PYTHON_TEMPLATE.filename);
      setPasted('');
      onClose();
    } finally {
      setLoadingSample(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-dialog-title"
      onClick={onClose}
    >
      <div
        className="sheet-enter w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-2xl sm:rounded-xl bg-[#111317] border border-[#232730] overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div aria-hidden="true" className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#323744]" />
        </div>

        <div className="px-5 py-3.5 border-b border-[#232730] flex items-center justify-between shrink-0">
          <h2 id="import-dialog-title" className="font-display text-base font-semibold text-[#f3f2ee]">
            فتح ملف Python
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-w-[40px] min-h-[40px] -ml-2 flex items-center justify-center text-[#989ca6] hover:text-[#f3f2ee] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* File Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileRef.current?.click()}
            className={`rounded-xl border border-dashed px-5 py-7 text-center cursor-pointer transition-colors ${
              isDragging
                ? 'border-[#d9587a] bg-[#d9587a]/10'
                : 'border-[#323744] bg-[#090a0c] hover:border-[#4b5163]'
            }`}
          >
            <Upload className="w-5 h-5 mx-auto text-[#989ca6] mb-2.5" />
            <p className="text-sm font-medium text-[#f3f2ee]">
              اضغط لاختيار ملف .py أو اسحبه هنا
            </p>
            <p className="text-xs text-[#989ca6] mt-1.5 leading-relaxed">
              يدعم ملفات Python التي تعرّف <span className="font-mono" dir="ltr">art(t)</span> أو{' '}
              <span className="font-mono" dir="ltr">Painter</span> كما هي دون تعديل.
            </p>
            <input
              ref={fileRef}
              type="file"
              accept=".py,.txt"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
          </div>

          {/* Reload attached Python template */}
          <button
            type="button"
            onClick={() => void handleLoadPeony()}
            disabled={loadingSample}
            className="w-full min-h-[48px] px-4 py-2.5 rounded-lg bg-[#090a0c] hover:bg-[#181b21] border border-[#232730] text-sm text-[#f3f2ee] flex items-center justify-between gap-3 cursor-pointer transition-colors disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <FileCode2 className="w-4 h-4 text-[#d9587a] shrink-0" />
              <span className="truncate font-medium">{DEFAULT_PYTHON_TEMPLATE.title}</span>
            </span>
            <span className="text-xs font-mono text-[#989ca6] shrink-0" dir="ltr">
              {DEFAULT_PYTHON_TEMPLATE.filename}
            </span>
          </button>

          {/* Paste Python directly */}
          <div>
            <label htmlFor="paste-py" className="block text-xs text-[#989ca6] mb-1.5">
              أو الصق كود Python مباشرة:
            </label>
            <textarea
              id="paste-py"
              dir="ltr"
              rows={5}
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              placeholder="def art(t):&#10;    ..."
              autoCapitalize="none"
              autoCorrect="off"
              className="w-full px-3.5 py-2.5 font-mono text-xs bg-[#090a0c] border border-[#232730] rounded-lg text-[#e6e5e1] placeholder:text-[#555a66] focus:outline-none focus:border-[#d9587a] resize-none"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#232730] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 text-sm text-[#989ca6] hover:text-[#f3f2ee] rounded-lg transition-colors cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={handleApplyPasted}
            disabled={!pasted.trim()}
            className="min-h-[44px] px-5 text-sm font-medium text-white bg-[#d9587a] hover:bg-[#e56a8b] disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
          >
            تشغيل الكود
          </button>
        </div>
      </div>
    </div>
  );
}
