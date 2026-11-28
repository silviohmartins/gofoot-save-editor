import React, { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Save, X } from 'lucide-react';
import { ConfirmDialog } from './ConfirmDialog';

interface Props {
  title: string;
  subtitle?: ReactNode;
  /** When true, closing asks for confirmation before discarding the edits. */
  dirty: boolean;
  saving: boolean;
  saveLabel: string;
  onDirtyChange?: (dirty: boolean) => void;
  onClose: () => void;
  onSave: () => void;
  children: ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Right-side edit panel shared by the player and junior editors.
 * Esc closes, unsaved edits are confirmed, Tab stays inside the panel and
 * focus returns to the element that opened it.
 */
export function Drawer({
  title,
  subtitle,
  dirty,
  saving,
  saveLabel,
  onDirtyChange,
  onClose,
  onSave,
  children,
}: Props) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const requestClose = useCallback(() => {
    if (saving) return;
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  }, [dirty, saving, onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmDiscard) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
        return;
      }
      if (e.key !== 'Tab' || !panelRef.current) return;
      const items = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !panelRef.current.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panelRef.current.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [requestClose, confirmDiscard]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    return () => {
      if (opener && document.contains(opener)) opener.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-[2px]" onClick={requestClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg bg-panel-slate border-l border-slate-800 h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between bg-stand-shadow">
          <div className="min-w-0">
            <h2 id={titleId} className="font-semibold text-slate-100 text-base truncate">
              {title}
            </h2>
            {subtitle && <p className="text-xs text-slate-400">{subtitle}</p>}
          </div>
          <button
            ref={closeButtonRef}
            onClick={requestClose}
            aria-label="Fechar"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">{children}</div>

        <div className="px-5 py-3.5 border-t border-slate-800 bg-stand-shadow flex items-center justify-end gap-2">
          <button
            onClick={requestClose}
            className="px-4 py-2 rounded-lg text-sm font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
          >
            Cancelar
          </button>
          <button
            onClick={onSave}
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium bg-emerald-700 hover:bg-emerald-800 text-white transition cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Salvando...' : saveLabel}
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmDiscard}
        title="Descartar alterações?"
        description="Você editou campos neste painel que ainda não foram gravados no save. Deseja descartá-los?"
        confirmLabel="Descartar"
        cancelLabel="Continuar editando"
        variant="danger"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={() => {
          setConfirmDiscard(false);
          onClose();
        }}
      />
    </div>
  );
}
