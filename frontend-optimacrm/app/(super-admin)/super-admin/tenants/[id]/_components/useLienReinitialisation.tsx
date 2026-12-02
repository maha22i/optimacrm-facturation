'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { ApiResponse } from '@/lib/types';
import { ConfirmModal, Toast, type Confirmation } from '../../../_components/Modal';

type Destinataire = { id: string; email: string; first_name: string; last_name: string };

/**
 * Envoi par le super-admin (SMTP plateforme) d'un lien de réinitialisation
 * de mot de passe à un utilisateur du tenant : confirmation, puis toast.
 */
export function useLienReinitialisation(tenantId: string) {
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const fermerToast = useCallback(() => setToast(null), []);

  const demander = (u: Destinataire, espace: 'crm' | 'portail') => setConfirmation({
    titre: 'Envoyer un lien de réinitialisation',
    message: (
      <div className="space-y-2">
        <p>
          <strong>{`${u.first_name} ${u.last_name}`.trim() || u.email}</strong> va recevoir à <strong>{u.email}</strong> un
          lien valable 24 h pour choisir un nouveau mot de passe {espace === 'crm' ? 'du CRM' : 'de son espace client'}.
        </p>
        <p className="text-xs text-gray-500">
          L&apos;email part du SMTP plateforme (<Link href="/super-admin/email" className="underline">configuration</Link>).
          Le mot de passe actuel reste valable tant que le lien n&apos;est pas utilisé. L&apos;envoi est tracé dans le journal du tenant.
        </p>
      </div>
    ),
    libelle: 'Envoyer le lien',
    action: async () => {
      const res = await api.post<ApiResponse<{ email: string }>>(
        `/super-admin/tenants/${tenantId}/users/${u.id}/reset-password-link`, {},
      );
      return res.message || `Lien envoyé à ${u.email}`;
    },
  });

  const rendu = (
    <>
      {confirmation && (
        <ConfirmModal
          confirmation={confirmation}
          onClose={() => setConfirmation(null)}
          onDone={(message) => { setConfirmation(null); setToast({ message, type: 'success' }); }}
        />
      )}
      <Toast toast={toast} onDismiss={fermerToast} />
    </>
  );

  return { demander, rendu };
}
