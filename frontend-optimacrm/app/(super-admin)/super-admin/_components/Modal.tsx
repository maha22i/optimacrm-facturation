'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Spinner, extractErrorMessage } from './shared';

export type Confirmation = {
  titre: string;
  message: ReactNode;
  libelle: string;
  danger?: boolean;
  /** Renvoie le message de succès à afficher. */
  action: () => Promise<string>;
};

export function Modal({ titre, onClose, children }: { titre: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-950/40" onClick={onClose} />
      <div role="dialog" aria-modal="true" className="relative w-full max-w-lg rounded-xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <h2 className="text-sm font-semibold text-gray-900">{titre}</h2>
          <button type="button" onClick={onClose} aria-label="Fermer" className="text-gray-400 hover:text-gray-600 cursor-pointer">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmModal({ confirmation, onClose, onDone }: {
  confirmation: Confirmation;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const valider = async () => {
    setSaving(true);
    setError('');
    try {
      onDone(await confirmation.action());
    } catch (err) {
      setError(extractErrorMessage(err, 'Une erreur est survenue'));
      setSaving(false);
    }
  };

  return (
    <Modal titre={confirmation.titre} onClose={onClose}>
      <div className="space-y-4 p-6">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="text-sm text-gray-600">{confirmation.message}</div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 cursor-pointer">
            Annuler
          </button>
          <button type="button" onClick={valider} disabled={saving}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-60 cursor-pointer ${
              confirmation.danger ? 'bg-red-600 hover:bg-red-700' : 'bg-slate-900 hover:bg-slate-800'
            }`}>
            {saving && <Spinner />}
            {confirmation.libelle}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Notification éphémère en bas à droite. */
export function Toast({ toast, onDismiss }: {
  toast: { message: string; type: 'success' | 'error' } | null;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onDismiss, 4000);
    return () => clearTimeout(t);
  }, [toast, onDismiss]);

  if (!toast) return null;
  return (
    <div className={`fixed bottom-6 right-6 z-[70] rounded-lg px-4 py-3 text-sm font-medium shadow-lg text-white ${
      toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'
    }`}>
      {toast.message}
    </div>
  );
}
