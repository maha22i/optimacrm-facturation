'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export interface ClientCandidat {
  id: number;
  numero_client: string;
  raison_sociale: string;
  statut: string;
  email: string | null;
}

export interface ClientATraiter extends ClientCandidat {
  motif: 'sans_email' | 'email_partage' | 'email_deja_utilise';
  motif_label: string;
  detail: string | null;
}

interface Apercu {
  eligibles: ClientCandidat[];
  a_traiter: ClientATraiter[];
  deja_invites: number;
}

export interface JobInvitation {
  id: string;
  statut: 'en_cours' | 'termine' | 'interrompu';
  total: number;
  traites: number;
  invites: number;
  echecs: { id: number; numero_client: string; raison_sociale: string; email: string; motif: string }[];
  mis_de_cote: number;
  lance_par: string;
  debut: string;
  fin: string | null;
  message: string | null;
}

function useApercu(inclureNonActifs: boolean, reloadKey = 0) {
  const key = `${inclureNonActifs}-${reloadKey}`;
  const [state, setState] = useState<{ key: string; apercu: Apercu | null; error: string }>({ key: '', apercu: null, error: '' });

  useEffect(() => {
    let cancelled = false;
    api.get<{ data: Apercu }>(`/espace-client/invitation-masse/apercu?inclure_non_actifs=${inclureNonActifs}`)
      .then(res => { if (!cancelled) setState({ key, apercu: res.data, error: '' }); })
      .catch((err: unknown) => {
        if (!cancelled) setState({ key, apercu: null, error: err instanceof Error ? err.message : 'Erreur' });
      });
    return () => { cancelled = true; };
  }, [key, inclureNonActifs]);

  return { apercu: state.apercu, loading: state.key !== key, error: state.error };
}

function InclureNonActifs({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-sm text-gray-600 select-none">
      <input type="checkbox" checked={value} onChange={e => onChange(e.target.checked)} className="h-4 w-4 rounded border-gray-300" />
      Inclure les clients prospects et inactifs
    </label>
  );
}

// ── Modale de lancement ─────────────────────────────────────────────────────

export function InvitationMasseModal({ onClose, onStarted, onVoirATraiter }: {
  onClose: () => void;
  onStarted: (job: JobInvitation) => void;
  onVoirATraiter: () => void;
}) {
  const [inclureNonActifs, setInclureNonActifs] = useState(false);
  const { apercu, loading, error: apercuError } = useApercu(inclureNonActifs);
  const [showListe, setShowListe] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);

  async function lancer() {
    if (!apercu) return;
    if (!confirm(`Envoyer une invitation a ${apercu.eligibles.length} client(s) ? Chacun recevra un email avec un mot de passe temporaire.`)) return;
    setStarting(true);
    setError('');
    try {
      const res = await api.post<{ data: JobInvitation }>('/espace-client/invitation-masse', { inclure_non_actifs: inclureNonActifs });
      onStarted(res.data);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur');
    }
    setStarting(false);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-xl p-6">
        <h2 className="text-lg font-bold text-gray-900 mb-1">Inviter tous les clients</h2>
        <p className="text-sm text-gray-500 mb-4">
          Chaque client recoit, a l&apos;email de sa fiche, un mot de passe temporaire a remplacer a sa premiere connexion.
          Les clients sans email exploitable sont mis de cote pour un traitement manuel.
        </p>

        <InclureNonActifs value={inclureNonActifs} onChange={setInclureNonActifs} />

        {(error || apercuError) && (
          <div className="mt-4 bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm">{error || apercuError}</div>
        )}

        {loading ? (
          <p className="mt-4 text-sm text-gray-400">Analyse des fiches clients...</p>
        ) : apercu && (
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5">
                <p className="text-2xl font-bold text-blue-700">{apercu.eligibles.length}</p>
                <p className="text-xs text-blue-700">seront invites</p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                <p className="text-2xl font-bold text-amber-700">{apercu.a_traiter.length}</p>
                <p className="text-xs text-amber-700">a traiter manuellement</p>
              </div>
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5">
                <p className="text-2xl font-bold text-gray-700">{apercu.deja_invites}</p>
                <p className="text-xs text-gray-500">ont deja un compte</p>
              </div>
            </div>

            {apercu.a_traiter.length > 0 && (
              <button type="button" onClick={() => { onVoirATraiter(); onClose(); }} className="text-sm text-amber-700 underline hover:text-amber-900">
                Voir les {apercu.a_traiter.length} client(s) a traiter manuellement
              </button>
            )}

            {apercu.eligibles.length > 0 && (
              <div>
                <button type="button" onClick={() => setShowListe(v => !v)} className="text-sm text-blue-700 hover:underline">
                  {showListe ? 'Masquer' : 'Afficher'} la liste des clients invites
                </button>
                {showListe && (
                  <ul className="mt-2 max-h-56 overflow-auto rounded-lg border border-gray-200 divide-y divide-gray-100 text-sm">
                    {apercu.eligibles.map(c => (
                      <li key={c.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                        <span className="truncate text-gray-800">{c.raison_sociale} <span className="text-gray-400">({c.numero_client})</span></span>
                        <span className="truncate text-gray-500">{c.email}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-5">
          <button type="button" onClick={onClose} className="px-4 py-2 border border-gray-300 rounded-lg text-sm text-gray-700 hover:bg-gray-50">
            Annuler
          </button>
          <button
            type="button"
            onClick={lancer}
            disabled={starting || loading || !apercu || apercu.eligibles.length === 0}
            className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors"
          >
            {starting ? 'Lancement...' : `Inviter ${apercu?.eligibles.length ?? 0} client(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Suivi de l'envoi ────────────────────────────────────────────────────────

export function useInvitationJob(onFinished: () => void) {
  const [job, setJob] = useState<JobInvitation | null>(null);
  const statutPrecedent = useRef<JobInvitation['statut'] | null>(null);
  const onFinishedRef = useRef(onFinished);
  useEffect(() => { onFinishedRef.current = onFinished; }, [onFinished]);

  const demarrer = useCallback((started: JobInvitation) => {
    statutPrecedent.current = started.statut;
    setJob(started);
  }, []);

  const enCours = job?.statut === 'en_cours';
  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      api.get<{ data: JobInvitation | null }>('/espace-client/invitation-masse/statut')
        .then(res => {
          if (cancelled) return;
          if (statutPrecedent.current === 'en_cours' && res.data && res.data.statut !== 'en_cours') onFinishedRef.current();
          statutPrecedent.current = res.data?.statut ?? null;
          setJob(res.data);
        })
        .catch(() => {});
    };
    tick();
    const timer = enCours ? setInterval(tick, 2000) : null;
    return () => { cancelled = true; if (timer) clearInterval(timer); };
  }, [enCours]);

  return { job, demarrer, masquer: () => setJob(null) };
}

export function InvitationMasseBandeau({ job, onFermer, onVoirATraiter }: {
  job: JobInvitation;
  onFermer: () => void;
  onVoirATraiter: () => void;
}) {
  const [showEchecs, setShowEchecs] = useState(false);
  const pourcentage = job.total ? Math.round((job.traites / job.total) * 100) : 0;
  const enCours = job.statut === 'en_cours';
  const couleur = enCours
    ? 'border-blue-200 bg-blue-50'
    : job.statut === 'interrompu' || job.echecs.length > 0 ? 'border-amber-200 bg-amber-50' : 'border-green-200 bg-green-50';

  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${couleur}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-gray-900">
            {enCours
              ? `Invitation groupee en cours : ${job.traites} / ${job.total}`
              : job.statut === 'interrompu' ? 'Invitation groupee interrompue' : 'Invitation groupee terminee'}
          </p>
          <p className="mt-0.5 text-gray-600">
            {job.invites} invite(s), {job.echecs.length} echec(s)
            {job.mis_de_cote > 0 && (
              <>
                , {job.mis_de_cote} mis de cote{' '}
                <button type="button" onClick={onVoirATraiter} className="underline hover:text-gray-900">(a traiter)</button>
              </>
            )}
          </p>
          {job.message && <p className="mt-1 text-amber-800">{job.message}</p>}
        </div>
        {!enCours && (
          <button type="button" onClick={onFermer} className="text-gray-400 hover:text-gray-600" aria-label="Fermer">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {enCours && (
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-blue-100">
          <div className="h-full bg-blue-600 transition-all" style={{ width: `${pourcentage}%` }} />
        </div>
      )}

      {job.echecs.length > 0 && (
        <div className="mt-2">
          <button type="button" onClick={() => setShowEchecs(v => !v)} className="text-amber-800 underline hover:text-amber-900">
            {showEchecs ? 'Masquer' : 'Voir'} les echecs
          </button>
          {showEchecs && (
            <ul className="mt-2 max-h-56 overflow-auto rounded-lg border border-amber-200 bg-white divide-y divide-gray-100">
              {job.echecs.map(e => (
                <li key={e.id} className="px-3 py-1.5">
                  <Link href={`/dashboard/clients/${e.id}`} className="font-medium text-gray-800 hover:underline">{e.raison_sociale}</Link>
                  <span className="text-gray-400"> ({e.numero_client}) — {e.email}</span>
                  <p className="text-xs text-red-600">{e.motif}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// ── Clients à traiter manuellement ──────────────────────────────────────────

const MOTIF_STYLES: Record<ClientATraiter['motif'], string> = {
  sans_email: 'bg-gray-100 text-gray-600',
  email_partage: 'bg-amber-100 text-amber-700',
  email_deja_utilise: 'bg-red-100 text-red-700',
};

export function ClientsATraiter({ reloadKey, onInviter }: {
  reloadKey: number;
  onInviter: (c: ClientATraiter) => void;
}) {
  const [inclureNonActifs, setInclureNonActifs] = useState(false);
  const { apercu, loading, error } = useApercu(inclureNonActifs, reloadKey);
  const [search, setSearch] = useState('');

  const term = search.trim().toLowerCase();
  const liste = (apercu?.a_traiter ?? []).filter(c => !term
    || c.raison_sociale.toLowerCase().includes(term)
    || c.numero_client?.toLowerCase().includes(term)
    || c.email?.toLowerCase().includes(term));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          Clients sans compte qui ne peuvent pas etre invites automatiquement. Corrigez la fiche client ou invitez-les un par un avec l&apos;adresse a utiliser.
        </p>
        <InclureNonActifs value={inclureNonActifs} onChange={setInclureNonActifs} />
      </div>

      <input
        type="text"
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder="Rechercher (nom, numero, email)..."
        className="w-full max-w-sm px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
      />

      {error && <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg px-3 py-2 text-sm">{error}</div>}

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50">
              <th className="px-4 py-3 text-left font-medium text-gray-500">Client</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Email de la fiche</th>
              <th className="px-4 py-3 text-left font-medium text-gray-500">Motif</th>
              <th className="px-4 py-3 text-right font-medium text-gray-500">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-400">Chargement...</td></tr>
            ) : liste.length === 0 ? (
              <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-400">Aucun client a traiter.</td></tr>
            ) : liste.map(c => (
              <tr key={c.id} className="border-b border-gray-50 hover:bg-gray-50/50">
                <td className="px-4 py-3">
                  <p className="font-medium text-gray-900">{c.raison_sociale}</p>
                  <p className="text-xs text-gray-400">{c.numero_client}{c.statut !== 'ACTIF' ? ` · ${c.statut}` : ''}</p>
                </td>
                <td className="px-4 py-3 text-gray-600">{c.email || '—'}</td>
                <td className="px-4 py-3">
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${MOTIF_STYLES[c.motif]}`}>{c.motif_label}</span>
                  {c.detail && <p className="mt-0.5 text-xs text-gray-400">{c.detail}</p>}
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="flex items-center justify-end gap-2">
                    <Link href={`/dashboard/clients/${c.id}`} className="text-xs px-2.5 py-1 border border-gray-300 rounded-lg hover:bg-gray-50">
                      Ouvrir la fiche
                    </Link>
                    <button
                      type="button"
                      onClick={() => onInviter(c)}
                      className="text-xs px-2.5 py-1 border border-blue-200 text-blue-700 rounded-lg hover:bg-blue-50"
                    >
                      Inviter manuellement
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
