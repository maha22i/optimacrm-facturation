'use client';

import { useState, useEffect, useLayoutEffect, useRef, useMemo, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import type {
  ApiResponse,
  PaginatedResponse,
  ParcMachine,
  ImportRelevesAnalyseResult,
  ImportRelevesExecuteResult,
  ReleveLigneAnalyse,
  ReleveLigneStatut,
} from '@/lib/types';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

type MachineOption = Pick<ParcMachine,
  'id' | 'numero_serie' | 'designation' | 'marque' | 'modele' | 'statut'
  | 'dernier_compteur_nb' | 'dernier_compteur_couleur' | 'date_dernier_releve' | 'client_raison_sociale'>;

interface Saisie {
  key: number;
  machine: MachineOption | null;
  date_releve: string;
  compteur_nb: string;
  compteur_couleur: string;
}

type LigneAnalyse = ReleveLigneAnalyse & { blocage: string | null };

interface AnalyseManuelle {
  summary: ImportRelevesAnalyseResult['summary'] & { lignes_bloquees: number };
  lignes: LigneAnalyse[];
}

// ═══════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════════

function fmt(n: number): string {
  return n.toLocaleString('fr-FR');
}

function fmtEur(n: number): string {
  return n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function aujourdhui(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function libelleMachine(m: Pick<MachineOption, 'marque' | 'modele' | 'designation'>): string {
  return [m.marque, m.modele].filter(Boolean).join(' ') || m.designation || '';
}

const STATUT_CONFIG: Record<ReleveLigneStatut, { label: string; icon: string; bg: string; text: string; rowBg: string }> = {
  OK: { label: 'OK', icon: '✅', bg: 'bg-emerald-50', text: 'text-emerald-700', rowBg: '' },
  DEPASSEMENT: { label: 'Dépassement', icon: '⚠️', bg: 'bg-amber-50', text: 'text-amber-700', rowBg: 'bg-amber-50/40' },
  ANOMALIE: { label: 'Anomalie', icon: '🔴', bg: 'bg-red-50', text: 'text-red-700', rowBg: 'bg-red-50/40' },
  PREMIER_RELEVE: { label: '1er relevé', icon: 'ℹ️', bg: 'bg-blue-50', text: 'text-blue-700', rowBg: 'bg-blue-50/40' },
  AU_COMPTEUR: { label: 'Au compteur', icon: '💠', bg: 'bg-indigo-50', text: 'text-indigo-700', rowBg: 'bg-indigo-50/40' },
  LOT_ATTACHEE: { label: 'Machine de lot', icon: '🧩', bg: 'bg-violet-50', text: 'text-violet-700', rowBg: 'bg-violet-50/40' },
  SANS_CONTRAT: { label: 'Sans contrat', icon: '🟡', bg: 'bg-gray-50', text: 'text-gray-600', rowBg: 'bg-gray-50/40' },
  HORS_CONTRAT: { label: 'Hors contrat', icon: '🟢', bg: 'bg-gray-50', text: 'text-gray-500', rowBg: 'bg-gray-50/40' },
};

const STEPS = [
  { label: 'Saisie', icon: '1' },
  { label: 'Analyse', icon: '2' },
  { label: 'Résultat', icon: '3' },
];

let nextKey = 1;
const nouvelleSaisie = (date: string): Saisie => ({
  key: nextKey++, machine: null, date_releve: date, compteur_nb: '', compteur_couleur: '',
});

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

export default function SaisieRelevesPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const [periodeDebut, setPeriodeDebut] = useState('');
  const [periodeFin, setPeriodeFin] = useState('');
  const [saisies, setSaisies] = useState<Saisie[]>(() => [nouvelleSaisie(aujourdhui())]);
  const [erreurs, setErreurs] = useState<Record<number, string>>({});

  const [analyzing, setAnalyzing] = useState(false);
  const [analyse, setAnalyse] = useState<AnalyseManuelle | null>(null);

  const [executing, setExecuting] = useState(false);
  const [executeResult, setExecuteResult] = useState<ImportRelevesExecuteResult | null>(null);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const updateSaisie = (key: number, patch: Partial<Saisie>) => {
    setSaisies(prev => prev.map(s => (s.key === key ? { ...s, ...patch } : s)));
    setErreurs(prev => { const n = { ...prev }; delete n[key]; return n; });
  };

  const ajouterLigne = () => {
    const derniere = saisies[saisies.length - 1];
    setSaisies(prev => [...prev, nouvelleSaisie(derniere?.date_releve || aujourdhui())]);
  };

  const retirerLigne = (key: number) => {
    setSaisies(prev => (prev.length > 1 ? prev.filter(s => s.key !== key) : prev));
    setErreurs(prev => { const n = { ...prev }; delete n[key]; return n; });
  };

  const payload = () => ({
    saisies: saisies.map(s => ({
      numero_serie: s.machine?.numero_serie || '',
      date_releve: s.date_releve,
      compteur_nb: s.compteur_nb,
      compteur_couleur: s.compteur_couleur,
    })),
    periode: { date_debut: periodeDebut || null, date_fin: periodeFin || null },
  });

  const validerLocalement = (): boolean => {
    const today = aujourdhui();
    const errs: Record<number, string> = {};
    const vus = new Map<string, number>();
    saisies.forEach((s, i) => {
      if (!s.machine) errs[s.key] = 'Choisissez une machine';
      else if (!s.date_releve) errs[s.key] = 'Indiquez la date du relevé';
      else if (s.date_releve > today) errs[s.key] = 'La date ne peut pas être dans le futur';
      else if (!s.compteur_nb) errs[s.key] = 'Le compteur N/B est obligatoire';
      else {
        const cle = `${s.machine.numero_serie.toUpperCase()}::${s.date_releve}`;
        if (vus.has(cle)) errs[s.key] = `Même machine et même date que la ligne ${vus.get(cle)}`;
        else vus.set(cle, i + 1);
      }
    });
    if (periodeDebut && periodeFin && periodeDebut > periodeFin) {
      setToast({ message: 'La date de début de période doit précéder la date de fin', type: 'error' });
      return false;
    }
    setErreurs(errs);
    return Object.keys(errs).length === 0;
  };

  const handleAnalyze = async () => {
    if (!validerLocalement()) return;
    setAnalyzing(true);
    try {
      const res = await api.post<ApiResponse<AnalyseManuelle>>('/releves-compteurs/manuel/analyze', payload());
      setAnalyse(res.data);
      setStep(1);
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Erreur lors de l'analyse", type: 'error' });
    } finally { setAnalyzing(false); }
  };

  const nbACorriger = useMemo(
    () => (analyse ? analyse.lignes.filter(l => l.statut === 'ANOMALIE' || l.blocage).length : 0),
    [analyse],
  );

  const handleExecute = async () => {
    if (!analyse || nbACorriger > 0) return;
    setExecuting(true);
    try {
      const res = await api.post<ApiResponse<ImportRelevesExecuteResult>>('/releves-compteurs/manuel/execute', payload());
      setExecuteResult(res.data);
      setStep(2);
    } catch (err) {
      setToast({ message: err instanceof Error ? err.message : "Erreur lors de l'enregistrement", type: 'error' });
    } finally { setExecuting(false); }
  };

  const recommencer = () => {
    setSaisies([nouvelleSaisie(aujourdhui())]);
    setErreurs({});
    setAnalyse(null);
    setExecuteResult(null);
    setPeriodeDebut('');
    setPeriodeFin('');
    setStep(0);
  };

  // ═══════════════════════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════════════════════

  return (
    <div className="max-w-[1400px] mx-auto space-y-6">
      {toast && (
        <div className={`fixed top-4 right-4 z-50 flex items-start gap-3 max-w-lg rounded-xl px-5 py-3.5 text-sm font-medium shadow-xl ${toast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'}`}>
          <span className="flex-1">{toast.message}</span>
          <button onClick={() => setToast(null)} className="hover:opacity-70 cursor-pointer">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center gap-3">
        <button onClick={() => router.push('/dashboard/parc-machines')} className="p-2 rounded-lg hover:bg-gray-100 cursor-pointer">
          <svg className="h-5 w-5 text-gray-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" /></svg>
        </button>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Saisie manuelle des relevés compteurs</h1>
          <p className="text-sm text-gray-500">Même calcul que l&apos;import : ancien compteur, forfait et dépassements détectés automatiquement</p>
        </div>
      </div>

      {/* Stepper */}
      <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-4">
        <div className="flex items-center justify-between">
          {STEPS.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <div className={`h-8 w-8 rounded-full flex items-center justify-center text-sm font-bold transition-colors ${
                i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-400'
              }`}>
                {i < step ? <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg> : s.icon}
              </div>
              <span className={`text-sm font-medium ${i <= step ? 'text-gray-900' : 'text-gray-400'}`}>{s.label}</span>
              {i < STEPS.length - 1 && <div className={`w-12 lg:w-32 h-0.5 mx-2 transition-colors ${i < step ? 'bg-emerald-500' : 'bg-gray-200'}`} />}
            </div>
          ))}
        </div>
      </div>

      {/* ═══ STEP 0: SAISIE ═══ */}
      {step === 0 && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-6 text-sm text-blue-800">
              <p className="font-semibold mb-1">Saisie manuelle des relevés</p>
              <p>Choisissez une machine et indiquez ses <strong>compteurs totaux</strong> (N/B et couleur) lus sur la machine. Le système retrouve le client et le contrat, reprend le dernier relevé comme ancien compteur, puis calcule les dépassements exactement comme l&apos;import.</p>
              <ul className="mt-2 text-xs text-blue-700 space-y-1 list-disc list-inside">
                <li>Chaque saisie est tracée dans l&apos;historique des imports avec un numéro unique (IMP-XXXX), sous le nom « Saisie manuelle »</li>
                <li>Vous pouvez l&apos;annuler depuis l&apos;historique tant qu&apos;aucune facture n&apos;a été générée</li>
                <li>Un relevé à une date déjà relevée ou antérieure au dernier relevé de la machine est refusé</li>
              </ul>
              <button onClick={() => router.push('/dashboard/parc-machines/imports')} className="mt-2 text-xs font-medium text-blue-700 underline cursor-pointer">Voir l&apos;historique des imports</button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date début période <span className="text-gray-400 font-normal">(optionnel)</span></label>
                <input type="date" value={periodeDebut} onChange={e => setPeriodeDebut(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 py-2 px-3 text-sm" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date fin période <span className="text-gray-400 font-normal">(optionnel)</span></label>
                <input type="date" value={periodeFin} onChange={e => setPeriodeFin(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 py-2 px-3 text-sm" />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-gray-100 shadow-sm">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-gray-900">Relevés à saisir</h2>
                <p className="text-xs text-gray-500">{saisies.length} ligne{saisies.length > 1 ? 's' : ''}</p>
              </div>
              <button onClick={ajouterLigne} className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 cursor-pointer">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                Ajouter une ligne
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    <th className="w-10 px-3 py-2.5 text-left text-[11px] font-semibold text-gray-500 uppercase">#</th>
                    <th className="px-3 py-2.5 text-left text-[11px] font-semibold text-gray-500 uppercase min-w-[300px]">Machine</th>
                    <th className="px-3 py-2.5 text-left text-[11px] font-semibold text-gray-500 uppercase whitespace-nowrap">Dernier relevé</th>
                    <th className="px-3 py-2.5 text-left text-[11px] font-semibold text-gray-500 uppercase whitespace-nowrap">Date du relevé *</th>
                    <th className="px-3 py-2.5 text-left text-[11px] font-semibold text-gray-500 uppercase whitespace-nowrap">Compteur N/B *</th>
                    <th className="px-3 py-2.5 text-left text-[11px] font-semibold text-gray-500 uppercase whitespace-nowrap">Compteur couleur</th>
                    <th className="w-10 px-3 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {saisies.map((s, i) => (
                    <tr key={s.key} className={erreurs[s.key] ? 'bg-red-50/40' : ''}>
                      <td className="px-3 py-3 align-top text-xs text-gray-400 pt-5">{i + 1}</td>
                      <td className="px-3 py-3 align-top">
                        <MachinePicker value={s.machine} onChange={m => updateSaisie(s.key, { machine: m })} />
                        {erreurs[s.key] && <p className="mt-1 text-xs text-red-600">{erreurs[s.key]}</p>}
                      </td>
                      <td className="px-3 py-3 align-top text-xs text-gray-500 whitespace-nowrap pt-4">
                        {s.machine ? (
                          s.machine.date_dernier_releve ? (
                            <>
                              <p className="text-gray-700">{fmtDate(s.machine.date_dernier_releve)}</p>
                              <p>N/B {fmt(s.machine.dernier_compteur_nb || 0)} · Coul. {fmt(s.machine.dernier_compteur_couleur || 0)}</p>
                            </>
                          ) : <span className="text-blue-600">Aucun relevé (1er relevé)</span>
                        ) : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <input type="date" value={s.date_releve} max={aujourdhui()}
                          onChange={e => updateSaisie(s.key, { date_releve: e.target.value })}
                          className="rounded-lg border border-gray-200 py-2 px-3 text-sm" />
                      </td>
                      <td className="px-3 py-3 align-top">
                        <input type="text" inputMode="numeric" value={s.compteur_nb} placeholder="Ex : 125430"
                          onChange={e => updateSaisie(s.key, { compteur_nb: e.target.value.replace(/\D/g, '') })}
                          className="w-36 rounded-lg border border-gray-200 py-2 px-3 text-sm text-right font-mono" />
                      </td>
                      <td className="px-3 py-3 align-top">
                        <input type="text" inputMode="numeric" value={s.compteur_couleur} placeholder="0 si N/B seul"
                          onChange={e => updateSaisie(s.key, { compteur_couleur: e.target.value.replace(/\D/g, '') })}
                          className="w-36 rounded-lg border border-gray-200 py-2 px-3 text-sm text-right font-mono" />
                      </td>
                      <td className="px-3 py-3 align-top pt-4">
                        <button onClick={() => retirerLigne(s.key)} disabled={saisies.length === 1} title="Retirer la ligne"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-gray-400 cursor-pointer disabled:cursor-not-allowed">
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-end">
            <button onClick={handleAnalyze} disabled={analyzing}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer">
              {analyzing ? (
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 rounded-full border-2 border-white/20 border-t-white animate-spin" />
                  Analyse en cours...
                </span>
              ) : 'Analyser →'}
            </button>
          </div>
        </div>
      )}

      {/* ═══ STEP 1: ANALYSE ═══ */}
      {step === 1 && analyse && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <SummaryCard label="Machines traitées" value={analyse.summary.machines_trouvees} color="blue" />
            <SummaryCard label="Dépassements" value={analyse.summary.avec_depassement} color="amber" suffix="⚠️" />
            <SummaryCard label="À corriger" value={nbACorriger} color="red" suffix="🔴" />
            <SummaryCard label="Sans contrat" value={analyse.summary.sans_contrat + analyse.summary.hors_contrat} color="gray" suffix="🟡" />
            <SummaryCard label="Montant total HT" value={fmtEur(analyse.summary.montant_total_depassement_ht)} color="emerald" isText />
          </div>

          {nbACorriger > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">
              <p className="font-semibold">{nbACorriger} relevé{nbACorriger > 1 ? 's' : ''} à corriger avant d&apos;enregistrer</p>
              <p className="mt-0.5">Revenez à la saisie pour corriger ou retirer les lignes signalées en rouge ci-dessous. Rien n&apos;a encore été enregistré.</p>
            </div>
          )}

          <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
            <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-gray-50/95 backdrop-blur border-b border-gray-200">
                    <Th label="#" />
                    <Th label="Statut" />
                    <Th label="Client" />
                    <Th label="Machine" />
                    <Th label="N° Série" />
                    <Th label="Date" />
                    <Th label="Ancien N/B" right />
                    <Th label="Nouveau N/B" right />
                    <Th label="Volume N/B" right />
                    <Th label="Forfait N/B" right />
                    <Th label="Dép. N/B" right />
                    <Th label="Ancien Coul" right />
                    <Th label="Nouveau Coul" right />
                    <Th label="Volume Coul" right />
                    <Th label="Forfait Coul" right />
                    <Th label="Dép. Coul" right />
                    <Th label="Montant HT" right />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {analyse.lignes.map(l => {
                    const cfg = STATUT_CONFIG[l.statut];
                    const bloquee = l.statut === 'ANOMALIE' || !!l.blocage;
                    const messages = [l.blocage, ...l.alertes].filter(Boolean) as string[];
                    return (
                      <tr key={l.row_number} className={`${bloquee ? 'bg-red-50/60' : cfg.rowBg} align-top`}>
                        <td className="px-3 py-2 text-xs text-gray-400">{l.row_number}</td>
                        <td className="px-3 py-2">
                          <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ${cfg.bg} ${cfg.text}`}>
                            {cfg.icon} {cfg.label}
                          </span>
                          {messages.length > 0 && (
                            <div className="mt-1 space-y-0.5 max-w-[260px]">
                              {messages.map((msg, i) => (
                                <p key={i} className={`text-[11px] leading-snug ${bloquee && (msg === l.blocage || l.statut === 'ANOMALIE') ? 'text-red-700 font-medium' : 'text-gray-500'}`}>{msg}</p>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-gray-700 max-w-[160px] truncate">{l.client_nom || <span className="text-gray-300">—</span>}</td>
                        <td className="px-3 py-2 text-gray-600 max-w-[180px] truncate text-xs">{l.machine_designation || <span className="text-gray-300">—</span>}</td>
                        <td className="px-3 py-2 font-mono text-xs text-gray-700">{l.numero_serie}</td>
                        <td className="px-3 py-2 text-xs text-gray-600 whitespace-nowrap">{fmtDate(l.date_releve)}</td>
                        <CellNum value={l.ancien_compteur_nb} placeholder={l.statut === 'PREMIER_RELEVE' ? '0 (init)' : undefined} />
                        <CellNum value={l.nouveau_compteur_nb} />
                        <CellNum value={l.volume_nb} warn={l.depassement_nb > 0} />
                        <CellNum value={l.forfait_nb} placeholder={!l.forfait_nb ? '—' : undefined} />
                        <CellNum value={l.depassement_nb} warn={l.depassement_nb > 0} />
                        <CellNum value={l.ancien_compteur_couleur} placeholder={l.statut === 'PREMIER_RELEVE' ? '0 (init)' : undefined} />
                        <CellNum value={l.nouveau_compteur_couleur} />
                        <CellNum value={l.volume_couleur} warn={l.depassement_couleur > 0} />
                        <CellNum value={l.forfait_couleur} placeholder={!l.forfait_couleur ? '—' : undefined} />
                        <CellNum value={l.depassement_couleur} warn={l.depassement_couleur > 0} />
                        <td className={`px-3 py-2 text-right text-sm whitespace-nowrap ${l.montant_total_ht > 0 ? 'font-bold text-gray-900' : 'text-gray-400'}`}>
                          {l.statut === 'ANOMALIE' ? '—' : fmtEur(l.montant_total_ht)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex justify-between items-center">
            <button onClick={() => setStep(0)} className="px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 cursor-pointer">← Modifier la saisie</button>
            <button onClick={handleExecute} disabled={executing || nbACorriger > 0}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed">
              {executing ? (
                <span className="flex items-center gap-2">
                  <span className="h-4 w-4 rounded-full border-2 border-white/20 border-t-white animate-spin" />
                  Enregistrement...
                </span>
              ) : `Enregistrer les relevés (${analyse.lignes.length})`}
            </button>
          </div>
        </div>
      )}

      {/* ═══ STEP 2: RÉSULTAT ═══ */}
      {step === 2 && executeResult && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-8 text-center">
          <div className="h-16 w-16 mx-auto rounded-full bg-emerald-100 flex items-center justify-center mb-4">
            <svg className="h-8 w-8 text-emerald-600" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
          </div>
          <h2 className="text-xl font-bold text-gray-900 mb-2">Relevés enregistrés</h2>
          {executeResult.numero_batch && (
            <p className="text-sm text-gray-500 mb-1">
              Saisie <span className="font-mono font-semibold text-blue-600">{executeResult.numero_batch}</span> enregistrée dans l&apos;historique des imports
            </p>
          )}

          <div className="flex flex-wrap justify-center gap-6 my-6">
            <ResultStat value={executeResult.imported} label="Relevés enregistrés" color="emerald" />
            <ResultStat value={executeResult.depassements} label="Dépassements détectés" color="amber" />
            <ResultStat value={fmtEur(executeResult.montant_total_depassement_ht)} label="Montant total HT" color="blue" isText />
            {executeResult.ignored > 0 && <ResultStat value={executeResult.ignored} label="Ignorés (déjà relevés)" color="gray" />}
            {executeResult.errors > 0 && <ResultStat value={executeResult.errors} label="Erreurs" color="red" />}
          </div>

          {executeResult.error_details.length > 0 && (
            <div className="mt-4 text-left max-h-48 overflow-y-auto bg-red-50 rounded-lg p-4">
              {executeResult.error_details.map((e, i) => (
                <p key={i} className="text-xs text-red-600">Ligne {e.row_number} ({e.numero_serie}) : {e.error}</p>
              ))}
            </div>
          )}

          <div className="flex flex-wrap justify-center gap-3 mt-8">
            {executeResult.import_id && (
              <button onClick={() => router.push(`/dashboard/parc-machines/imports/${executeResult.import_id}`)} className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer">
                Voir le détail
              </button>
            )}
            <button onClick={recommencer} className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 cursor-pointer">
              Nouvelle saisie
            </button>
            <button onClick={() => router.push('/dashboard/parc-machines/imports')} className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 cursor-pointer">
              Historique des imports
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// SUB-COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

function MachinePicker({ value, onChange }: { value: MachineOption | null; onChange: (m: MachineOption | null) => void }) {
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<MachineOption[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const showList = open && search.trim().length >= 2;

  // Le tableau défile horizontalement et rognerait la liste : elle est donc
  // rendue hors du tableau, en position fixe sous (ou au-dessus du) champ.
  useLayoutEffect(() => {
    if (!showList) { setPosition(null); return; }
    const placer = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      const hauteurMax = 288;
      const auDessus = window.innerHeight - rect.bottom < hauteurMax + 8 && rect.top > window.innerHeight - rect.bottom;
      setPosition({
        position: 'fixed',
        left: rect.left,
        width: rect.width,
        maxHeight: hauteurMax,
        zIndex: 60,
        ...(auDessus ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
      });
    };
    placer();
    window.addEventListener('scroll', placer, true);
    window.addEventListener('resize', placer);
    return () => {
      window.removeEventListener('scroll', placer, true);
      window.removeEventListener('resize', placer);
    };
  }, [showList]);

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) { setOptions([]); setLoading(false); return; }
    const id = ++requestId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ search: q, limit: '10', sort: 'pm.numero_serie', order: 'ASC' });
        const res = await api.get<PaginatedResponse<ParcMachine>>(`/parc-machines?${params}`);
        if (id === requestId.current) setOptions(res.data);
      } catch {
        if (id === requestId.current) setOptions([]);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  if (value) {
    return (
      <div className="flex items-start justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2">
        <div className="min-w-0">
          <p className="font-mono text-sm font-semibold text-gray-900">{value.numero_serie}</p>
          <p className="text-xs text-gray-500 truncate">
            {libelleMachine(value)}{value.client_raison_sociale ? ` — ${value.client_raison_sociale}` : ' — sans client'}
          </p>
        </div>
        <button onClick={() => { onChange(null); setSearch(''); }} className="shrink-0 text-xs font-medium text-blue-600 hover:underline cursor-pointer">Changer</button>
      </div>
    );
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        value={search}
        onChange={e => { setSearch(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder="N° de série, modèle ou client…"
        className="w-full rounded-lg border border-gray-200 py-2 px-3 text-sm"
      />
      {showList && position && createPortal(
        <div style={position} className="overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-xl">
          {loading && <p className="px-3 py-2 text-xs text-gray-400">Recherche…</p>}
          {!loading && options.length === 0 && <p className="px-3 py-2 text-xs text-gray-400">Aucune machine trouvée</p>}
          {!loading && options.map(m => (
            <button
              key={m.id}
              type="button"
              onMouseDown={e => { e.preventDefault(); onChange(m); setOpen(false); }}
              className="block w-full text-left px-3 py-2 hover:bg-blue-50 cursor-pointer border-b border-gray-50 last:border-0"
            >
              <p className="font-mono text-sm font-semibold text-gray-900">{m.numero_serie}</p>
              <p className="text-xs text-gray-500 truncate">
                {libelleMachine(m)}{m.client_raison_sociale ? ` — ${m.client_raison_sociale}` : ' — sans client'}
                {m.statut && m.statut !== 'En service' ? ` · ${m.statut}` : ''}
              </p>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

function SummaryCard({ label, value, color, suffix, isText }: { label: string; value: number | string; color: string; suffix?: string; isText?: boolean }) {
  const colorMap: Record<string, string> = {
    blue: 'border-blue-100 text-blue-600',
    amber: 'border-amber-100 text-amber-600',
    red: 'border-red-100 text-red-600',
    gray: 'border-gray-100 text-gray-600',
    emerald: 'border-emerald-100 text-emerald-600',
  };
  const c = colorMap[color] || colorMap.gray;
  return (
    <div className={`bg-white rounded-xl border ${c.split(' ')[0]} p-4 text-center shadow-sm`}>
      <p className={`text-2xl font-bold ${c.split(' ')[1]}`}>
        {isText ? value : fmt(value as number)} {suffix}
      </p>
      <p className="text-xs text-gray-500 mt-0.5">{label}</p>
    </div>
  );
}

function ResultStat({ value, label, color, isText }: { value: number | string; label: string; color: string; isText?: boolean }) {
  const colorMap: Record<string, string> = { emerald: 'text-emerald-600', amber: 'text-amber-600', blue: 'text-blue-600', gray: 'text-gray-400', red: 'text-red-600' };
  return (
    <div>
      <p className={`text-3xl font-bold ${colorMap[color] || 'text-gray-700'}`}>{isText ? value : fmt(value as number)}</p>
      <p className="text-sm text-gray-500">{label}</p>
    </div>
  );
}

function Th({ label, right }: { label: string; right?: boolean }) {
  return (
    <th className={`${right ? 'text-right' : 'text-left'} px-3 py-2.5 text-[11px] font-semibold text-gray-500 uppercase whitespace-nowrap`}>
      {label}
    </th>
  );
}

function CellNum({ value, warn, placeholder }: { value: number; warn?: boolean; placeholder?: string }) {
  if (placeholder) return <td className="px-3 py-2 text-right text-xs text-gray-400 whitespace-nowrap">{placeholder}</td>;
  return (
    <td className={`px-3 py-2 text-right text-xs whitespace-nowrap ${warn ? 'text-amber-700 font-semibold' : 'text-gray-700'}`}>
      {fmt(value)}
    </td>
  );
}
