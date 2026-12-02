'use client';

import { useEffect, useState, useCallback, useMemo, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import DocumentsVisibilite, { type PortalClient } from './_components/DocumentsVisibilite';
import {
  ClientsATraiter, InvitationMasseBandeau, InvitationMasseModal, useInvitationJob,
} from './_components/InvitationMasse';

interface ClientAccount {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  is_active: boolean;
  client_id: number | null;
  client_raison_sociale: string | null;
  must_change_password: boolean;
  temp_password_expires_at: string | null;
  created_at: string;
}

interface ClientOption {
  id: number;
  raison_sociale: string;
  numero_client: string;
}

interface InvitationInfo {
  client_id: number;
  raison_sociale: string;
  email_fiche: string | null;
  contact_prenom: string;
  contact_nom: string;
}

function statutCompte(a: ClientAccount): { label: string; className: string } {
  if (!a.is_active) return { label: 'Inactif', className: 'bg-gray-100 text-gray-500' };
  if (a.must_change_password) {
    const expiree = a.temp_password_expires_at && new Date(a.temp_password_expires_at) < new Date();
    return expiree
      ? { label: 'Invitation expiree', className: 'bg-red-100 text-red-700' }
      : { label: 'Invitation envoyee', className: 'bg-amber-100 text-amber-700' };
  }
  return { label: 'Actif', className: 'bg-green-100 text-green-700' };
}

interface PaginatedRes<T> {
  success: boolean;
  data: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export default function EspaceClientPage() {
  const { hasPermission } = useAuth();
  const canDeleteUsers = hasPermission('users_delete');
  const [accounts, setAccounts] = useState<ClientAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [modalClient, setModalClient] = useState<ClientOption | null>(null);
  const [showMasse, setShowMasse] = useState(false);
  const [tab, setTab] = useState<'comptes' | 'a_traiter' | 'documents'>('comptes');
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [aTraiterKey, setATraiterKey] = useState(0);

  const portalClients = useMemo<PortalClient[]>(() => {
    const byId = new Map<number, PortalClient>();
    for (const a of accounts) {
      if (a.client_id && !byId.has(a.client_id)) {
        byId.set(a.client_id, { id: a.client_id, raison_sociale: a.client_raison_sociale || `Client #${a.client_id}` });
      }
    }
    return [...byId.values()].sort((a, b) => a.raison_sociale.localeCompare(b.raison_sociale));
  }, [accounts]);

  // /auth/users plafonne à 100 par page : on parcourt toutes les pages.
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const all: ClientAccount[] = [];
      for (let page = 1; ; page++) {
        const res = await api.get<PaginatedRes<ClientAccount>>(`/auth/users?role=client&limit=100&page=${page}`);
        all.push(...res.data);
        if (page >= res.pagination.totalPages) break;
      }
      setAccounts(all);
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const onInvitationTerminee = useCallback(() => {
    load();
    setATraiterKey(k => k + 1);
  }, [load]);
  const { job, demarrer, masquer } = useInvitationJob(onInvitationTerminee);

  function openInvite(client: ClientOption | null) {
    setModalClient(client);
    setShowModal(true);
  }

  async function toggleActive(userId: string, isActive: boolean) {
    try {
      await api.put(`/auth/users/${userId}`, { is_active: !isActive });
      load();
    } catch { /* ignore */ }
  }

  async function resendInvitation(account: ClientAccount) {
    if (!confirm(`Renvoyer l'invitation a ${account.email} ? Un nouveau mot de passe temporaire lui sera envoye.`)) return;
    setResendingId(account.id);
    setNotice(null);
    try {
      await api.post(`/espace-client/comptes/${account.id}/renvoyer-invitation`, {});
      setNotice({ type: 'success', text: `Invitation renvoyee a ${account.email}` });
      load();
    } catch (err: unknown) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Erreur' });
    }
    setResendingId(null);
  }

  async function deleteAccount(userId: string) {
    if (!confirm('Supprimer ce compte client ?')) return;
    try {
      await api.delete(`/auth/users/${userId}`);
      load();
    } catch { /* ignore */ }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Espace client</h1>
          <p className="text-sm text-gray-500 mt-1">Gerez les comptes de connexion de vos clients et les documents qu&apos;ils voient sur le portail</p>
        </div>
        {tab !== 'documents' && (
        <div className="flex items-center gap-2">
        <button
          onClick={() => setShowMasse(true)}
          disabled={job?.statut === 'en_cours'}
          className="inline-flex items-center gap-2 px-4 py-2 border border-blue-600 text-blue-700 rounded-lg text-sm font-medium hover:bg-blue-50 disabled:opacity-50 transition-colors"
        >
          Inviter tous les clients
        </button>
        <button
          onClick={() => openInvite(null)}
          className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          Inviter un client
        </button>
        </div>
        )}
      </div>

      {job && (
        <InvitationMasseBandeau job={job} onFermer={masquer} onVoirATraiter={() => setTab('a_traiter')} />
      )}

      {notice && (
        <div className={`rounded-lg border px-4 py-2.5 text-sm ${notice.type === 'success' ? 'bg-green-50 border-green-200 text-green-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
          {notice.text}
        </div>
      )}

      <div className="flex gap-1 border-b border-gray-200">
        {([['comptes', 'Comptes'], ['a_traiter', 'A traiter'], ['documents', 'Documents visibles']] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === key ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'documents' ? (
        loading ? null : <DocumentsVisibilite clients={portalClients} />
      ) : tab === 'a_traiter' ? (
        <ClientsATraiter reloadKey={aTraiterKey} onInviter={c => openInvite(c)} />
      ) : (
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="px-4 py-3 text-left font-medium text-gray-500">Nom</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Email</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Client</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Statut</th>
              <th className="px-4 py-3 text-right font-medium text-gray-500">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <tr key={i} className="border-b border-gray-50 animate-pulse">
                  {Array.from({ length: 5 }).map((_, j) => (
                    <td key={j} className="px-4 py-3"><div className="h-4 bg-gray-100 rounded w-24" /></td>
                  ))}
                </tr>
              ))
            ) : accounts.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-gray-400">
                  Aucun compte client. Invitez un client pour lui donner acces au portail.
                </td>
              </tr>
            ) : (
              accounts.map(a => {
                const statut = statutCompte(a);
                return (
                <tr key={a.id} className="border-b border-gray-50 hover:bg-gray-50/50">
                  <td className="px-4 py-3 font-medium text-gray-900">{a.first_name} {a.last_name}</td>
                  <td className="px-4 py-3 text-gray-600">{a.email}</td>
                  <td className="px-4 py-3 text-gray-600">{a.client_raison_sociale || '—'}</td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${statut.className}`}>
                      {statut.label}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {a.is_active && a.must_change_password && (
                      <button
                        onClick={() => resendInvitation(a)}
                        disabled={resendingId === a.id}
                        className="text-xs px-2.5 py-1 border border-blue-200 text-blue-700 rounded-lg hover:bg-blue-50 disabled:opacity-50"
                      >
                        {resendingId === a.id ? 'Envoi...' : "Renvoyer l'invitation"}
                      </button>
                      )}
                      <button
                        onClick={() => toggleActive(a.id, a.is_active)}
                        className="text-xs px-2.5 py-1 border border-gray-300 rounded-lg hover:bg-gray-50"
                      >
                        {a.is_active ? 'Desactiver' : 'Activer'}
                      </button>
                      {canDeleteUsers && (
                      <button
                        onClick={() => deleteAccount(a.id)}
                        className="text-xs px-2.5 py-1 border border-red-200 text-red-600 rounded-lg hover:bg-red-50"
                      >
                        Supprimer
                      </button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      )}

      {showModal && (
        <InviteAccountModal
          initialClient={modalClient}
          onClose={() => setShowModal(false)}
          onInvited={(email) => {
            setNotice({ type: 'success', text: `Invitation envoyee a ${email}` });
            load();
            setATraiterKey(k => k + 1);
          }}
        />
      )}

      {showMasse && (
        <InvitationMasseModal
          onClose={() => setShowMasse(false)}
          onStarted={demarrer}
          onVoirATraiter={() => setTab('a_traiter')}
        />
      )}
    </div>
  );
}

function InviteAccountModal({ initialClient, onClose, onInvited }: {
  initialClient: ClientOption | null;
  onClose: () => void;
  onInvited: (email: string) => void;
}) {
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [info, setInfo] = useState<InvitationInfo | null>(null);
  const [infoLoading, setInfoLoading] = useState(false);
  const [email, setEmail] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [clientListOpen, setClientListOpen] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const [clientsLoading, setClientsLoading] = useState(false);

  // Recherche côté serveur : GET /clients plafonne à 100 résultats par page,
  // un filtrage local ne verrait donc pas tous les clients.
  useEffect(() => {
    if (clientId) return;
    let cancelled = false;
    const term = clientSearch.trim();
    const timer = setTimeout(() => {
      setClientsLoading(true);
      const params = new URLSearchParams({ limit: '50' });
      if (term) params.set('search', term);
      api.get<PaginatedRes<ClientOption>>(`/clients?${params}`)
        .then(res => { if (!cancelled) setClients(res.data); })
        .catch(() => { if (!cancelled) setClients([]); })
        .finally(() => { if (!cancelled) setClientsLoading(false); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [clientSearch, clientId]);

  async function selectClient(c: ClientOption) {
    setClientId(String(c.id));
    setClientSearch(`${c.raison_sociale} (${c.numero_client})`);
    setClientListOpen(false);
    setInfo(null);
    setEmail('');
    setError('');
    setInfoLoading(true);
    try {
      const res = await api.get<{ data: InvitationInfo }>(`/espace-client/clients/${c.id}/invitation`);
      setInfo(res.data);
      setEmail(res.data.email_fiche || '');
      setFirstName(res.data.contact_prenom);
      setLastName(res.data.contact_nom);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
    setInfoLoading(false);
  }

  useEffect(() => {
    if (initialClient) selectClient(initialClient);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearClient() {
    setClientSearch('');
    setClientId('');
    setInfo(null);
    setEmail('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!clientId || !info) { setError('Selectionnez un client'); return; }
    setError('');
    setSaving(true);
    try {
      const res = await api.post<{ data: ClientAccount }>('/espace-client/comptes', {
        client_id: parseInt(clientId),
        first_name: firstName,
        last_name: lastName,
        email: email.trim(),
      });
      onInvited(res.data.email);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6">
        <h2 className="text-lg font-bold text-gray-900 mb-1">Inviter un client</h2>
        <p className="text-sm text-gray-500 mb-4">
          Un mot de passe temporaire est genere et envoye directement au client. Il devra le remplacer a sa premiere connexion.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm">{error}</div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Client</label>
            <div className="relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
              </svg>
              <input
                type="text"
                value={clientSearch}
                onChange={e => { setClientSearch(e.target.value); setClientId(''); setInfo(null); setClientListOpen(true); }}
                onFocus={() => setClientListOpen(true)}
                onBlur={() => setTimeout(() => setClientListOpen(false), 150)}
                placeholder="Rechercher un client (nom ou numero)..."
                className="w-full pl-9 pr-8 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none bg-white"
              />
              {clientSearch && (
                <button
                  type="button"
                  onClick={() => { clearClient(); setClientListOpen(true); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
                  aria-label="Effacer"
                >
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              )}
              {clientListOpen && (
                <ul className="absolute z-10 mt-1 w-full max-h-60 overflow-auto bg-white border border-gray-200 rounded-lg shadow-lg text-sm">
                  {clientsLoading && clients.length === 0 ? (
                    <li className="px-3 py-2 text-gray-400">Recherche...</li>
                  ) : clients.length === 0 ? (
                    <li className="px-3 py-2 text-gray-400">Aucun client trouve</li>
                  ) : (
                    clients.map(c => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => selectClient(c)}
                          className={`w-full text-left px-3 py-2 hover:bg-blue-50 ${String(c.id) === clientId ? 'bg-blue-50 text-blue-700 font-medium' : 'text-gray-700'}`}
                        >
                          {c.raison_sociale} <span className="text-gray-400">({c.numero_client})</span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
          </div>

          {infoLoading && <p className="text-sm text-gray-400">Chargement de la fiche client...</p>}

          {info && (
          <>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email du compte</label>
            <input
              type="email" required
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="email@client.fr"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
            />
            {!info.email_fiche ? (
              <p className="text-xs text-amber-700 mt-1">La fiche client n&apos;a pas d&apos;email : saisissez l&apos;adresse du client. Cette saisie est tracee dans le journal.</p>
            ) : email.trim().toLowerCase() !== info.email_fiche ? (
              <p className="text-xs text-amber-700 mt-1">
                Different de l&apos;email de la fiche client ({info.email_fiche}). Ce changement est trace dans le journal.{' '}
                <button type="button" onClick={() => setEmail(info.email_fiche || '')} className="underline hover:text-amber-900">Remettre l&apos;email de la fiche</button>
              </p>
            ) : (
              <p className="text-xs text-gray-500 mt-1">Email de la fiche client.</p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Prenom</label>
              <input
                required minLength={2}
                value={firstName}
                onChange={e => setFirstName(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nom</label>
              <input
                required minLength={2}
                value={lastName}
                onChange={e => setLastName(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
              />
            </div>
          </div>
          </>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50">
              Annuler
            </button>
            <button
              type="submit"
              disabled={saving || !info}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              {saving ? 'Envoi...' : "Envoyer l'invitation"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
