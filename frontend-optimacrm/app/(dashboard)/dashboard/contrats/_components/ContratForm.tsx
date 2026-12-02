'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { api, ApiError } from '@/lib/api';
import type {
  ContratDetail, ContratLigne, ContratMachine, ServiceMachine, ContratAugmentation, Client,
  TypeContrat, Periodicite, StatutContrat, CategorieLigne,
  ApiResponse, PaginatedResponse, FactureDetail, ReleveCompteur,
  CatalogueProduit,
} from '@/lib/types';
import { formatCout, toNumber } from '@/lib/utils/formatNumber';
import ChampsPersonnalisesForm from '@/components/ChampsPersonnalisesForm';

// ---------------------------------------------------------------------------
// Types locaux
// ---------------------------------------------------------------------------

interface ContratFormData {
  numero_contrat: string;
  type_contrat: TypeContrat;
  type_facturation: 'Unique' | 'Periodique';
  client_id: number | '';
  periodicite: Periodicite;
  terme_facturation: 'TAE' | 'TEC';
  date_signature: string;
  date_installation: string;
  date_debut: string;
  date_echeance: string;
  date_prochaine_facture: string;
  date_renouvellement: string;
  duree_contrat_mois: number;
  duree_reconduction_mois: number;
  preavis_renouvellement_mois: number;
  numero_dossier_financement: string;
  organisme_credit: string;
  montant_finance: number;
  loyer_ht: number;
  location_interne: boolean;
  calage: boolean;
  date_calage: string;
  statut: StatutContrat;
  ftc: number;
  ect: number;
  notes: string;
  devis_id: number | '';
  augmentation_active: boolean;
  augmentation_pourcentage: number;
}

// Calculées par le backend (anniversaire = date d'installation), en lecture seule.
interface AugmentationInfo {
  prochaine_date: string | null;
  derniere_date: string | null;
  nb_appliquees: number;
}

interface LigneLocal extends Omit<ContratLigne, 'id' | 'contrat_id'> {
  id?: number;
  _key: string;
  /** Machine du formulaire dont dérive une ligne générée (est_auto). */
  _machineKey?: string | null;
}

/** Ligne renvoyée par l'aperçu serveur des lignes générées. */
type LigneApercu = Omit<LigneLocal, '_key' | '_machineKey'> & { cle: string | null; machine_cle: string | null };

const CHAMPS_MACHINE_ENVOYES = [
  'numero_serie', 'modele', 'marque', 'designation',
  'cout_copie_nb', 'cout_copie_couleur', 'cout_copie_t1', 'cout_copie_t2', 'cout_copie_t3',
  'volume_forfait_nb', 'volume_forfait_couleur', 'volume_forfait_t1', 'volume_forfait_t2',
  'actif', 'catalogue_produit_id',
] as const;

type ChampNumeriqueMachine =
  | 'cout_copie_nb' | 'cout_copie_couleur' | 'cout_copie_t1' | 'cout_copie_t2' | 'cout_copie_t3'
  | 'volume_forfait_nb' | 'volume_forfait_couleur' | 'volume_forfait_t1' | 'volume_forfait_t2';

const CHAMPS_COUTS_MACHINE: { champ: ChampNumeriqueMachine; libelle: string }[] = [
  { champ: 'cout_copie_nb', libelle: 'N&B' },
  { champ: 'cout_copie_couleur', libelle: 'Couleur' },
  { champ: 'cout_copie_t1', libelle: 'T1' },
  { champ: 'cout_copie_t2', libelle: 'T2' },
  { champ: 'cout_copie_t3', libelle: 'T3' },
];

const CHAMPS_VOLUMES_MACHINE: { champ: ChampNumeriqueMachine; libelle: string }[] = [
  { champ: 'volume_forfait_nb', libelle: 'Forfait N&B' },
  { champ: 'volume_forfait_couleur', libelle: 'Forfait Couleur' },
  { champ: 'volume_forfait_t1', libelle: 'T1' },
  { champ: 'volume_forfait_t2', libelle: 'T2' },
];

function champsMachine(m: MachineLocal) {
  return {
    ...Object.fromEntries(CHAMPS_MACHINE_ENVOYES.map(c => [c, m[c]])),
    services: m.services.map(({ libelle, montant }) => ({ libelle, montant })),
  };
}

function champsLigne(l: LigneLocal, ordre: number) {
  return {
    ordre,
    categorie_ligne: l.categorie_ligne,
    reference: l.reference,
    designation: l.designation,
    complement_info: l.complement_info,
    quantite: l.quantite,
    prix_unitaire_ht: l.prix_unitaire_ht,
    remise_pourcentage: l.remise_pourcentage,
    taux_tva: l.taux_tva,
    catalogue_produit_id: l.catalogue_produit_id,
    actif: l.actif,
  };
}

interface ServiceLocal extends ServiceMachine {
  _key: string;
}

interface MachineLocal extends Omit<ContratMachine, 'id' | 'contrat_id' | 'services'> {
  id?: number;
  _key: string;
  services: ServiceLocal[];
}

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

const CATEGORIES_PAR_TYPE: Record<TypeContrat, CategorieLigne[]> = {
  Copieur: ['Forfait Copie N&B', 'Forfait Copie Couleur', 'Service Connectic', 'Maintenance Service Pass', 'Location Matériel', 'PLC', 'Services', 'Autre', 'Hors Forfait', 'Personnalisé'],
  Telephonie: ['Forfait Fixe', 'Forfait Mobile', 'Fibre', 'Internet', 'Location Matériel', 'Abonnement Divers', 'Sécurité', 'Services IT', 'Service Astreinte IPBX', 'Services', 'Autre', 'Hors Forfait', 'Personnalisé'],
  Informatique: ['Vidéosurveillance', 'Contrôle d\'accès', 'Téléassistance', 'Générateur de brouillard', 'Maintenance serveur', 'Maintenance informatique', 'Cloud', 'Office 365', 'Logiciel / Licence', 'Autre', 'Personnalisé'],
  Securite: ['Vidéosurveillance', 'Contrôle d\'accès', 'Téléassistance', 'Générateur de brouillard', 'Autre', 'Personnalisé'],
};

const PERIODICITE_MOIS: Record<Periodicite, number> = {
  Mensuel: 1, Bimestriel: 2, Trimestriel: 3, Semestriel: 6, Annuel: 12,
};

const EMPTY_FORM: ContratFormData = {
  numero_contrat: '',
  type_contrat: 'Copieur',
  type_facturation: 'Periodique',
  client_id: '',
  periodicite: 'Trimestriel',
  terme_facturation: 'TEC',
  date_signature: '',
  date_installation: '',
  date_debut: new Date().toISOString().split('T')[0],
  date_echeance: '',
  date_prochaine_facture: '',
  date_renouvellement: '',
  duree_contrat_mois: 63,
  duree_reconduction_mois: 12,
  preavis_renouvellement_mois: 6,
  numero_dossier_financement: '',
  organisme_credit: '',
  montant_finance: 0,
  loyer_ht: 0,
  location_interne: false,
  calage: false,
  date_calage: '',
  statut: 'Brouillon',
  ftc: 0,
  ect: 0,
  notes: '',
  devis_id: '',
  augmentation_active: true,
  augmentation_pourcentage: 0,
};

function uid() { return Math.random().toString(36).slice(2, 9); }

/** Lignes du formulaire après application, côté serveur, de la règle des lignes machines. */
async function apercuLignesMachines(machines: MachineLocal[], lignes: LigneLocal[]): Promise<LigneLocal[]> {
  const res = await api.post<ApiResponse<LigneApercu[]>>('/contrats/lignes-machines/apercu', {
    machines: machines.map(m => ({ ...m, ...champsMachine(m), cle: m._key })),
    lignes: lignes.map(l => ({ ...l, cle: l._key, machine_cle: l._machineKey ?? null, est_auto: !!l.est_auto })),
  });
  return res.data.map(({ cle, machine_cle, ...l }) => ({
    ...l,
    _key: cle ?? uid(),
    _machineKey: machine_cle,
    quantite: toNumber(l.quantite) ?? 0,
    prix_unitaire_ht: toNumber(l.prix_unitaire_ht) ?? 0,
    remise_pourcentage: toNumber(l.remise_pourcentage) ?? 0,
    taux_tva: toNumber(l.taux_tva) ?? 20,
    complement_info: l.complement_info ?? null,
    catalogue_produit_id: l.catalogue_produit_id ?? null,
    actif: l.actif ?? true,
  }));
}

function toDateInput(val: unknown): string {
  if (!val) return '';
  const s = String(val);
  return s.includes('T') ? s.split('T')[0] : s;
}

function formatMoney(n: number) {
  return n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
}

/** Nombre affiché au format FR (virgule), sans zéros inutiles. */
function afficherNombre(n: number) {
  return formatCout(n, { formatFR: true }) || '0';
}

const montantLigne = (l: LigneLocal) =>
  l.quantite * l.prix_unitaire_ht * (1 - (l.remise_pourcentage || 0) / 100);

/** Ligne « Abonnement » posée par l'import Capasoft : montant global, pas une ligne facturée. */
const estAbonnementImporte = (l: LigneLocal) =>
  l.actif && !l.est_auto && !l._machineKey && !l.machine_id && !l.reference
  && (l.designation || '').trim().toLowerCase() === 'abonnement';

// Référence et désignation des lignes qu'un import génère depuis une machine
// (miroir de SIGNATURES dans lignesMachine.service.js) : non encore rattachées,
// elles reprennent un forfait ou un service déjà facturé par la machine.
const SIGNATURES_LIGNE_MACHINE = new Set([
  'FORF1|Forfait coût copie noir et blanc', 'FORF2|Forfait coût copie couleur',
  'CNTC|Service Pass', 'AUT|Service Collecteur', 'AUT|Service Divers', 'AUT|Service Autre',
]);
const repriseDUneMachine = (l: LigneLocal) =>
  !l.est_auto && SIGNATURES_LIGNE_MACHINE.has(`${l.reference || ''}|${l.designation || ''}`);

const aUnForfait = (m: MachineLocal) => m.volume_forfait_nb > 0 || m.volume_forfait_couleur > 0;

/**
 * Détail de ce que facture un contrat copieur à chaque période, dans l'ordre
 * de la facture : chaque machine (forfaits, services, dépassement au relevé),
 * puis les lignes saisies sur le contrat, facturées une seule fois.
 */
function DetailMontantCopieur({ machines, lignes }: { machines: MachineLocal[]; lignes: LigneLocal[] }) {
  const actives = machines.filter(m => m.actif !== false);
  if (actives.length === 0) return null;

  // Lot à forfait partagé : une seule machine du lot a un forfait, les autres
  // consomment dedans.
  const machinesParLot = new Map<string, MachineLocal[]>();
  for (const m of actives) {
    if (!m.identifiant_lot) continue;
    const lot = m.identifiant_lot.toUpperCase();
    machinesParLot.set(lot, [...(machinesParLot.get(lot) ?? []), m]);
  }
  const porteuseDuLot = new Map<string, MachineLocal>();
  for (const [lot, duLot] of machinesParLot) {
    const porteuses = duLot.filter(aUnForfait);
    if (duLot.length > 1 && porteuses.length === 1) porteuseDuLot.set(lot, porteuses[0]);
  }

  const detail = actives.map(m => {
    const lot = m.identifiant_lot ? m.identifiant_lot.toUpperCase() : null;
    const porteuse = lot ? porteuseDuLot.get(lot) : undefined;
    const postes: { libelle: string; montant: number }[] = [];
    if (m.volume_forfait_nb > 0) {
      postes.push({
        libelle: `Forfait N&B : ${afficherNombre(m.volume_forfait_nb)} copies × ${afficherNombre(m.cout_copie_nb)} €`,
        montant: m.volume_forfait_nb * m.cout_copie_nb,
      });
    }
    if (m.volume_forfait_couleur > 0) {
      postes.push({
        libelle: `Forfait couleur : ${afficherNombre(m.volume_forfait_couleur)} copies × ${afficherNombre(m.cout_copie_couleur)} €`,
        montant: m.volume_forfait_couleur * m.cout_copie_couleur,
      });
    }
    for (const s of m.services) {
      if (s.montant !== 0) postes.push({ libelle: s.libelle || 'Service sans nom', montant: s.montant });
    }

    let variable: string | null = null;
    if (porteuse && porteuse !== m) {
      variable = `Sans forfait propre : ses copies sont décomptées du forfait de la machine ${porteuse.numero_serie}.`;
    } else if (aUnForfait(m)) {
      variable = porteuse === m
        ? `+ dépassement au relevé : copies du lot ${lot} au-delà du forfait × coût copie.`
        : '+ dépassement au relevé compteur de la machine : copies au-delà du forfait × coût copie.';
    } else if (m.cout_copie_nb > 0 || m.cout_copie_couleur > 0) {
      variable = `Au compteur : copies relevées × ${afficherNombre(m.cout_copie_nb)} € (N&B)`
        + (m.cout_copie_couleur > 0 ? ` et × ${afficherNombre(m.cout_copie_couleur)} € (couleur)` : '') + '.';
    }

    return { machine: m, postes, variable, total: postes.reduce((s, p) => s + p.montant, 0) };
  });

  const reprises = lignes.filter(l => l.actif && repriseDUneMachine(l));
  const lignesContrat = lignes.filter(l => l.actif && !l.est_auto && !estAbonnementImporte(l) && !repriseDUneMachine(l));
  const abonnement = lignes.find(estAbonnementImporte);
  const totalMachines = detail.reduce((s, d) => s + d.total, 0);
  const totalLignes = lignesContrat.reduce((s, l) => s + montantLigne(l), 0);
  const totalFacture = totalMachines + totalLignes;
  const ecart = abonnement ? montantLigne(abonnement) - totalFacture : 0;

  return (
    <div className="rounded-lg border border-blue-100 bg-blue-50/40 p-4 space-y-3 text-xs text-gray-700">
      <div>
        <p className="text-sm font-semibold text-gray-900">Ce que facture ce contrat à chaque période</p>
        <p className="text-gray-500 mt-0.5">
          Chaque machine est facturée avec ses forfaits et ses services ; le dépassement est calculé machine par machine sur son relevé compteur.
          Un service à facturer une seule fois pour tout le contrat (et non par machine) s&apos;ajoute avec « Ajouter une ligne ».
        </p>
      </div>

      {detail.map(({ machine, postes, variable, total }) => (
        <div key={machine._key} className="rounded-md bg-white border border-gray-100 p-3">
          <div className="flex justify-between font-medium text-gray-900">
            <span>
              Machine {machine.numero_serie || '(sans n° de série)'}
              {machine.identifiant_lot && <span className="ml-1 font-normal text-gray-500">— lot {machine.identifiant_lot}</span>}
            </span>
            <span>{formatMoney(total)}</span>
          </div>
          {postes.map((p, i) => (
            <div key={i} className="flex justify-between pl-3 mt-1 text-gray-600">
              <span>{p.libelle}</span>
              <span>{formatMoney(p.montant)}</span>
            </div>
          ))}
          {variable && <p className="pl-3 mt-1 text-blue-700">{variable}</p>}
        </div>
      ))}

      {lignesContrat.length > 0 && (
        <div className="rounded-md bg-white border border-gray-100 p-3">
          <div className="flex justify-between font-medium text-gray-900">
            <span>Lignes du contrat, facturées une seule fois</span>
            <span>{formatMoney(totalLignes)}</span>
          </div>
          {lignesContrat.map(l => (
            <div key={l._key} className="flex justify-between pl-3 mt-1 text-gray-600">
              <span>{l.designation || l.categorie_ligne || 'Ligne sans désignation'}</span>
              <span>{formatMoney(montantLigne(l))}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-between border-t border-blue-100 pt-2 text-sm font-semibold text-gray-900">
        <span>Montant fixe facturé par période (HT, hors dépassements)</span>
        <span>{formatMoney(totalFacture)}</span>
      </div>

      {reprises.length > 0 && (
        <p className="text-gray-600">
          {reprises.length} ligne(s) importée(s) reprennent un forfait ou un service des machines
          ({reprises.map(l => l.designation).join(', ')}) : elles ne sont pas facturées en plus et seront
          rattachées à leur machine à l&apos;enregistrement.
        </p>
      )}

      {abonnement && (
        <p className={Math.abs(ecart) < 0.005 ? 'text-gray-600' : 'text-amber-700'}>
          La ligne « Abonnement » ({formatMoney(montantLigne(abonnement))}) vient de l&apos;import Capasoft : c&apos;est le
          montant de référence, elle n&apos;est pas ajoutée à la facture, qui est calculée depuis les machines ci-dessus.{' '}
          {Math.abs(ecart) < 0.005
            ? 'Les deux montants concordent.'
            : `Le calcul des machines donne ${formatMoney(Math.abs(ecart))} de ${ecart > 0 ? 'moins' : 'plus'} : vérifiez les forfaits et services des machines.`}
        </p>
      )}
    </div>
  );
}

/**
 * Champ numérique : le 0 se vide au focus, virgule et point sont acceptés,
 * l'affichage est au format FR et la valeur est figée au blur.
 */
function NumberInput({
  value,
  onChange,
  className,
  allowEmptyZero = true,
  entier = false,
}: {
  value: number;
  onChange: (n: number) => void;
  className?: string;
  allowEmptyZero?: boolean;
  entier?: boolean;
}) {
  const [text, setText] = useState(() => afficherNombre(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(afficherNombre(value));
  }, [value]);

  function commit(raw: string) {
    const n = toNumber(raw.replace(/\s/g, ''));
    const final = n === null ? 0 : entier ? Math.round(n) : n;
    onChange(final);
    setText(afficherNombre(final));
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      className={className}
      onFocus={(e) => {
        focused.current = true;
        if (allowEmptyZero && (value === 0 || text === '0')) {
          setText('');
        } else {
          requestAnimationFrame(() => e.target.select());
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        const normalized = raw.replace(/\s/g, '').replace(',', '.');
        const motif = entier ? /^-?\d*$/ : /^-?\d*\.?\d*$/;
        if (normalized !== '' && !motif.test(normalized)) return;
        setText(raw);
        if (normalized === '' || normalized === '-' || normalized === '.') {
          if (allowEmptyZero) onChange(0);
          return;
        }
        const n = parseFloat(normalized);
        if (!isNaN(n)) onChange(n);
      }}
      onBlur={() => {
        focused.current = false;
        commit(text);
      }}
    />
  );
}

const TYPE_BADGES: Record<TypeContrat, { label: string; color: string; icon: string }> = {
  Copieur:      { label: 'Copieur',      color: 'bg-blue-50 text-blue-700 ring-blue-600/20',       icon: '🖨️' },
  Telephonie:   { label: 'Téléphonie',   color: 'bg-green-50 text-green-700 ring-green-600/20',    icon: '📞' },
  Informatique: { label: 'Informatique', color: 'bg-purple-50 text-purple-700 ring-purple-600/20', icon: '💻' },
  Securite:     { label: 'Sécurité',     color: 'bg-orange-50 text-orange-700 ring-orange-600/20', icon: '🔒' },
};

function formatDateFr(val: string | null | undefined) {
  if (!val) return '—';
  const [y, m, d] = val.split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Ajoute des mois en bornant au dernier jour du mois cible (31/08 + 1 mois =
 * 30/09). Reproduit addMonthsUTC côté backend, qui reste seul juge à
 * l'enregistrement : ce calcul ne sert qu'à afficher les dates en direct.
 */
function addMonthsISO(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return '';
  const cible = new Date(Date.UTC(y, m - 1 + months, 1));
  const dernierJour = new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(cible.getUTCFullYear(), cible.getUTCMonth(), Math.min(d, dernierJour)))
    .toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Composant principal
// ---------------------------------------------------------------------------

export default function ContratForm({ contratId }: { contratId?: number }) {
  const router = useRouter();
  const isEdit = !!contratId;
  const { user, hasPermission } = useAuth();
  // Même verrou que la suppression : un admin ne peut pas renommer un contrat
  // tant que la permission n'est pas cochée sur son compte.
  const canRenumber = hasPermission('contrats_renumber');
  const numeroVerrouille = isEdit && !canRenumber;
  // Le champ de recherche dégrade déjà proprement (403 → aucun résultat),
  // mais on le masque quand le catalogue est désactivé pour éviter une
  // recherche qui ne renverra jamais rien sans explication.
  const catalogueModuleActive = user?.modules_actifs?.catalogue !== false;

  const [form, setForm] = useState<ContratFormData>({ ...EMPTY_FORM });
  const [lignes, setLignes] = useState<LigneLocal[]>([]);
  const [machines, setMachines] = useState<MachineLocal[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [financementOpen, setFinancementOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [augmentationInfo, setAugmentationInfo] = useState<AugmentationInfo | null>(null);
  const [historiqueAugmentations, setHistoriqueAugmentations] = useState<ContratAugmentation[]>([]);
  const [champsPersoValeurs, setChampsPersoValeurs] = useState<Record<string, string>>({});

  // Client search
  const [clientSearch, setClientSearch] = useState('');
  const [clientResults, setClientResults] = useState<Client[]>([]);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [clientDropdownOpen, setClientDropdownOpen] = useState(false);

  // Machine modal
  const [machineModal, setMachineModal] = useState<MachineLocal | null>(null);
  const [machineModalOpen, setMachineModalOpen] = useState(false);
  const [produitSearch, setProduitSearch] = useState('');
  const [produitResults, setProduitResults] = useState<CatalogueProduit[]>([]);
  const [produitDropdownOpen, setProduitDropdownOpen] = useState(false);

  // Facture generation modal
  const [factureModalOpen, setFactureModalOpen] = useState(false);
  const [facturePeriodeDebut, setFacturePeriodeDebut] = useState('');
  const [facturePeriodeFin, setFacturePeriodeFin] = useState('');
  const [factureGenerating, setFactureGenerating] = useState(false);
  const [factureResult, setFactureResult] = useState<{ id: number; numero_facture: string } | null>(null);
  const [relevesDisponibles, setRelevesDisponibles] = useState<ReleveCompteur[]>([]);
  const [selectedReleveNb, setSelectedReleveNb] = useState<number | ''>('');
  const [selectedReleveCoul, setSelectedReleveCoul] = useState<number | ''>('');
  const [relevesLoading, setRelevesLoading] = useState(false);

  const clientDropdownRef = useRef<HTMLDivElement>(null);
  const produitDropdownRef = useRef<HTMLDivElement>(null);

  // Fermer les dropdowns au clic extérieur
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (clientDropdownRef.current && !clientDropdownRef.current.contains(e.target as Node)) {
        setClientDropdownOpen(false);
      }
      if (produitDropdownRef.current && !produitDropdownRef.current.contains(e.target as Node)) {
        setProduitDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // ---------------------------------------------------------------------------
  // Chargement données existantes
  // ---------------------------------------------------------------------------

  const chargerLignesEtMachines = useCallback((c: ContratDetail) => {
    const machinesLocales: MachineLocal[] = c.machines.map(m => ({
      ...m,
      _key: uid(),
      cout_copie_nb: toNumber(m.cout_copie_nb) ?? 0,
      cout_copie_couleur: toNumber(m.cout_copie_couleur) ?? 0,
      cout_copie_t1: toNumber(m.cout_copie_t1) ?? 0,
      cout_copie_t2: toNumber(m.cout_copie_t2) ?? 0,
      cout_copie_t3: toNumber(m.cout_copie_t3) ?? 0,
      services: (m.services ?? []).map(s => ({ _key: uid(), libelle: s.libelle, montant: toNumber(s.montant) ?? 0 })),
      volume_forfait_nb: toNumber(m.volume_forfait_nb) ?? 0,
      volume_forfait_couleur: toNumber(m.volume_forfait_couleur) ?? 0,
      volume_forfait_t1: toNumber(m.volume_forfait_t1) ?? 0,
      volume_forfait_t2: toNumber(m.volume_forfait_t2) ?? 0,
    }));
    const cleParMachineId = new Map(machinesLocales.map(m => [m.id, m._key]));
    const lignesLocales: LigneLocal[] = c.lignes.map(l => ({
      ...l,
      _key: uid(),
      _machineKey: l.machine_id ? cleParMachineId.get(l.machine_id) ?? null : null,
      quantite: toNumber(l.quantite) ?? 0,
      prix_unitaire_ht: toNumber(l.prix_unitaire_ht) ?? 0,
      remise_pourcentage: toNumber(l.remise_pourcentage) ?? 0,
      taux_tva: toNumber(l.taux_tva) ?? 20,
    }));
    setMachines(machinesLocales);
    setLignes(lignesLocales);

    // Un contrat importé peut porter des lignes qui ne suivent pas encore ses
    // machines (montant « Abonnement » Capasoft, lignes non rattachées) : la
    // fiche affiche d'emblée le calcul des machines, enregistré au prochain
    // enregistrement.
    if (c.type_contrat === 'Copieur' && machinesLocales.length > 0) {
      apercuLignesMachines(machinesLocales, lignesLocales)
        .then(setLignes)
        .catch(() => { /* lignes chargées conservées */ });
    }
  }, []);

  useEffect(() => {
    if (!contratId) return;
    (async () => {
      try {
        const res = await api.get<ApiResponse<ContratDetail>>(`/contrats/${contratId}`);
        const c = res.data;
        setForm({
          numero_contrat: c.numero_contrat,
          type_contrat: c.type_contrat,
          type_facturation: c.type_facturation,
          client_id: c.client_id,
          periodicite: c.periodicite,
          terme_facturation: c.terme_facturation === 'TAE' ? 'TAE' : 'TEC',
          date_signature: toDateInput(c.date_signature),
          date_installation: toDateInput(c.date_installation),
          date_debut: toDateInput(c.date_debut),
          date_echeance: toDateInput(c.date_echeance),
          date_prochaine_facture: toDateInput(c.date_prochaine_facture),
          date_renouvellement: toDateInput(c.date_renouvellement),
          duree_contrat_mois: c.duree_contrat_mois ?? 63,
          duree_reconduction_mois: c.duree_reconduction_mois ?? 12,
          preavis_renouvellement_mois: c.preavis_renouvellement_mois ?? 6,
          numero_dossier_financement: c.numero_dossier_financement || '',
          organisme_credit: c.organisme_credit || '',
          montant_finance: c.montant_finance ?? 0,
          loyer_ht: c.loyer_ht ?? 0,
          location_interne: c.location_interne ?? false,
          calage: c.calage ?? false,
          date_calage: toDateInput(c.date_calage),
          statut: c.statut,
          ftc: parseFloat(String(c.ftc)) || 0,
          ect: parseFloat(String(c.ect)) || 0,
          notes: c.notes || '',
          devis_id: c.devis_id || '',
          augmentation_active: c.augmentation_active ?? true,
          augmentation_pourcentage: parseFloat(String(c.augmentation_pourcentage)) || 0,
        });
        setAugmentationInfo({
          prochaine_date: toDateInput(c.augmentation_prochaine_date) || null,
          derniere_date: toDateInput(c.augmentation_derniere_date) || null,
          nb_appliquees: c.augmentation_nb_appliquees ?? 0,
        });
        chargerLignesEtMachines(c);
        if (c.client_raison_sociale) {
          setSelectedClient({ id: c.client_id, raison_sociale: c.client_raison_sociale, numero_client: c.client_code || '' } as Client);
          setClientSearch(c.client_raison_sociale);
        }
        if (c.numero_dossier_financement || c.organisme_credit || (c.montant_finance && c.montant_finance > 0)) {
          setFinancementOpen(true);
        }
        if ((c.augmentation_nb_appliquees ?? 0) > 0) {
          try {
            const histo = await api.get<ApiResponse<ContratAugmentation[]>>(`/contrats/${contratId}/augmentations`);
            setHistoriqueAugmentations(histo.data);
          } catch { /* historique non bloquant */ }
        }
      } catch {
        router.push('/dashboard/contrats');
      } finally {
        setLoading(false);
      }
    })();
  }, [contratId, router, chargerLignesEtMachines]);

  // ---------------------------------------------------------------------------
  // Recherche client
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (!clientSearch || clientSearch.length < 2) {
      setClientResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await api.get<PaginatedResponse<Client>>(`/clients?search=${encodeURIComponent(clientSearch)}&limit=8`);
        setClientResults(res.data);
      } catch { /* */ }
    }, 250);
    return () => clearTimeout(t);
  }, [clientSearch]);

  const selectClient = (c: Client) => {
    setSelectedClient(c);
    setClientSearch(c.raison_sociale);
    setForm(prev => ({ ...prev, client_id: c.id }));
    setClientDropdownOpen(false);
    setErrors(prev => { const e = { ...prev }; delete e.client_id; return e; });
  };

  // ---------------------------------------------------------------------------
  // Recherche produit catalogue (machine modal)
  // ---------------------------------------------------------------------------

  useEffect(() => {
    if (!produitSearch || produitSearch.length < 2) {
      setProduitResults([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await api.get<PaginatedResponse<CatalogueProduit>>(`/catalogue?search=${encodeURIComponent(produitSearch)}&limit=8`);
        setProduitResults(res.data);
      } catch { /* */ }
    }, 250);
    return () => clearTimeout(t);
  }, [produitSearch]);

  const selectProduit = (p: CatalogueProduit) => {
    if (!machineModal) return;
    setMachineModal({
      ...machineModal,
      modele: p.modele || p.designation || '',
      marque: p.marque_nom || '',
      designation: p.designation || '',
      catalogue_produit_id: p.id,
    });
    setProduitSearch(p.designation + (p.marque_nom ? ` (${p.marque_nom})` : ''));
    setProduitDropdownOpen(false);
  };

  // ---------------------------------------------------------------------------
  // Auto-calcul dates
  // ---------------------------------------------------------------------------

  // Hors copieur, l'échéance reste saisie à la main : on la pré-remplit
  // seulement si elle est vide. Les copieurs passent par le calcul ci-dessous.
  useEffect(() => {
    if (form.type_contrat === 'Copieur') return;
    if (form.date_debut && form.duree_contrat_mois > 0 && !form.date_echeance) {
      const d = new Date(form.date_debut);
      d.setMonth(d.getMonth() + form.duree_contrat_mois);
      setForm(prev => ({ ...prev, date_echeance: d.toISOString().split('T')[0] }));
    }
  }, [form.type_contrat, form.date_debut, form.duree_contrat_mois, form.date_echeance]);

  // Copieur : fin de période initiale, prochaine échéance réelle (tacite
  // reconduction) et date d'alerte. Recalculé à chaque frappe pour que les deux
  // champs en lecture seule suivent la date d'installation et les durées.
  const renouvellement = useMemo(() => {
    if (form.type_contrat !== 'Copieur') return null;
    const depart = form.date_installation || form.date_debut;
    if (!depart || form.duree_contrat_mois <= 0) return null;

    const finInitiale = addMonthsISO(depart, form.duree_contrat_mois);
    if (!finInitiale) return null;

    const aujourdhui = new Date().toISOString().slice(0, 10);
    let prochaine = finInitiale;
    let reconductions = 0;
    if (form.duree_reconduction_mois > 0) {
      while (prochaine < aujourdhui && reconductions < 240) {
        reconductions += 1;
        prochaine = addMonthsISO(finInitiale, form.duree_reconduction_mois * reconductions);
      }
    }

    return {
      finInitiale,
      prochaine,
      alerte: form.preavis_renouvellement_mois > 0
        ? addMonthsISO(prochaine, -form.preavis_renouvellement_mois)
        : prochaine,
      reconductions,
    };
  }, [
    form.type_contrat, form.date_installation, form.date_debut,
    form.duree_contrat_mois, form.duree_reconduction_mois, form.preavis_renouvellement_mois,
  ]);

  // ---------------------------------------------------------------------------
  // Calculs totaux
  // ---------------------------------------------------------------------------

  const totaux = useMemo(() => {
    const sousTotal = lignes
      .filter(l => l.actif)
      .reduce((sum, l) => sum + (l.quantite * l.prix_unitaire_ht * (1 - (l.remise_pourcentage || 0) / 100)), 0);
    const totalHT = sousTotal + (form.ftc || 0) + (form.ect || 0);
    const tva = lignes.filter(l => l.actif).reduce((sum, l) => {
      const montant = l.quantite * l.prix_unitaire_ht * (1 - (l.remise_pourcentage || 0) / 100);
      return sum + montant * l.taux_tva / 100;
    }, 0) + ((form.ftc || 0) + (form.ect || 0)) * 0.2;
    const totalTTC = totalHT + tva;
    const caAnnuel = totalHT * (12 / PERIODICITE_MOIS[form.periodicite]);
    return { sousTotal, totalHT, tva, totalTTC, caAnnuel };
  }, [lignes, form.ftc, form.ect, form.periodicite]);

  // ---------------------------------------------------------------------------
  // Gestion lignes
  // ---------------------------------------------------------------------------

  const addLigne = () => {
    const categories = CATEGORIES_PAR_TYPE[form.type_contrat];
    setLignes(prev => [...prev, {
      _key: uid(),
      ordre: prev.length,
      categorie_ligne: categories[0] || null,
      reference: '',
      designation: '',
      complement_info: null,
      quantite: 1,
      prix_unitaire_ht: 0,
      remise_pourcentage: 0,
      taux_tva: 20,
      catalogue_produit_id: null,
      actif: true,
    }]);
  };

  const updateLigne = (key: string, field: string, value: unknown) => {
    setLignes(prev => prev.map(l => l._key === key ? { ...l, [field]: value } : l));
  };

  const removeLigne = (key: string) => {
    const suivantes = lignes.filter(l => l._key !== key);
    setLignes(suivantes);
    void rafraichirLignesMachines(machines, suivantes);
  };

  // ---------------------------------------------------------------------------
  // Gestion machines
  // ---------------------------------------------------------------------------

  const openMachineModal = (m?: MachineLocal) => {
    setMachineModal(m || {
      _key: uid(),
      numero_serie: '',
      modele: '',
      marque: '',
      designation: '',
      cout_copie_nb: 0,
      cout_copie_couleur: 0,
      cout_copie_t1: 0,
      cout_copie_t2: 0,
      cout_copie_t3: 0,
      volume_forfait_nb: 0,
      volume_forfait_couleur: 0,
      volume_forfait_t1: 0,
      volume_forfait_t2: 0,
      dernier_compteur_nb: 0,
      dernier_compteur_couleur: 0,
      date_dernier_releve: null,
      services: [],
      actif: true,
      catalogue_produit_id: null,
    });
    setProduitSearch(m ? (m.designation || '') : '');
    setProduitResults([]);
    setProduitDropdownOpen(false);
    setMachineModalOpen(true);
  };

  // Les lignes générées (forfaits, services) suivent les machines. La règle vit
  // côté serveur : l'aperçu l'applique à l'état du formulaire, l'enregistrement
  // la rejoue en base.
  const rafraichirLignesMachines = async (machinesCourantes: MachineLocal[], lignesCourantes: LigneLocal[] = lignes) => {
    if (form.type_contrat !== 'Copieur') return;
    try {
      setLignes(await apercuLignesMachines(machinesCourantes, lignesCourantes));
    } catch (err) {
      setToast({
        message: err instanceof ApiError ? err.message : 'Lignes de la machine non recalculées',
        type: 'error',
      });
    }
  };

  const majChampMachine = (champ: ChampNumeriqueMachine, valeur: number) => {
    setMachineModal(prev => (prev ? { ...prev, [champ]: valeur } : prev));
  };

  const ajouterService = () => {
    setMachineModal(prev => (prev ? { ...prev, services: [...prev.services, { _key: uid(), libelle: '', montant: 0 }] } : prev));
  };

  const majService = (key: string, modif: Partial<ServiceMachine>) => {
    setMachineModal(prev => (prev
      ? { ...prev, services: prev.services.map(s => (s._key === key ? { ...s, ...modif } : s)) }
      : prev));
  };

  const retirerService = (key: string) => {
    setMachineModal(prev => (prev ? { ...prev, services: prev.services.filter(s => s._key !== key) } : prev));
  };

  const saveMachine = () => {
    if (!machineModal) return;
    if (!machineModal.numero_serie) return;
    const services = machineModal.services
      .map(s => ({ ...s, libelle: s.libelle.trim() }))
      .filter(s => s.libelle !== '' || s.montant !== 0);
    if (services.some(s => s.libelle === '')) {
      setToast({ message: 'Donnez un nom à chaque service associé', type: 'error' });
      return;
    }
    const machine = { ...machineModal, services };
    const idx = machines.findIndex(m => m._key === machine._key);
    const suivantes = idx >= 0
      ? machines.map(m => (m._key === machine._key ? machine : m))
      : [...machines, machine];
    setMachines(suivantes);
    setMachineModalOpen(false);
    setMachineModal(null);
    void rafraichirLignesMachines(suivantes);
  };

  const removeMachine = (key: string) => {
    const suivantes = machines.filter(m => m._key !== key);
    setMachines(suivantes);
    void rafraichirLignesMachines(suivantes);
  };

  // ---------------------------------------------------------------------------
  // Validation + Submit
  // ---------------------------------------------------------------------------

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!form.type_contrat) e.type_contrat = 'Requis';
    if (!form.client_id) e.client_id = 'Veuillez sélectionner un client';
    if (!form.date_debut) e.date_debut = 'Requis';
    if (lignes.length === 0) e.lignes = 'Ajoutez au moins une ligne';
    if (Object.keys(e).length > 0) {
      e._global = `Veuillez corriger les champs en erreur ci-dessous avant ${isEdit ? "d'enregistrer" : 'de créer'} le contrat : ` + Object.values(e).join(' • ');
    }
    setErrors(e);
    return Object.keys(e).filter(k => k !== '_global').length === 0;
  };

  // On valide avant d'ouvrir la confirmation : inutile de demander de confirmer
  // un enregistrement qui sera refusé.
  const askConfirmation = () => {
    if (!validate()) {
      setToast({ message: 'Formulaire incomplet, vérifiez les champs en erreur', type: 'error' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setConfirmOpen(true);
  };

  const handleSubmit = async () => {
    if (!validate()) {
      setConfirmOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setConfirmOpen(false);
    setSaving(true);
    try {
      const payload = {
        ...form,
        client_id: Number(form.client_id),
        devis_id: form.devis_id ? Number(form.devis_id) : null,
        date_signature: form.date_signature || null,
        date_installation: form.date_installation || null,
        date_calage: form.calage ? form.date_calage || null : null,
        // Copieur : dates calculées, le backend les réécrit de toute façon —
        // on envoie le calcul local pour que l'écran suivant soit déjà juste.
        date_echeance: renouvellement?.finInitiale || form.date_echeance || null,
        date_prochaine_facture: form.date_prochaine_facture || null,
        date_renouvellement: renouvellement?.prochaine || form.date_renouvellement || null,
        // En modification, on envoie toujours le numéro : s'il est inchangé,
        // le backend l'ignore. S'il a changé sans autorisation, il refuse.
        numero_contrat: isEdit ? form.numero_contrat.trim() : (form.numero_contrat.trim() || undefined),
        champs_personnalises: champsPersoValeurs,
        // Les lignes générées sont recalculées depuis les machines par le serveur.
        lignes: lignes.map((l, i) => ({ ...champsLigne(l, i), est_auto: !!l.est_auto })),
        machines: machines.map(champsMachine),
      };

      if (isEdit) {
        await api.put(`/contrats/${contratId}`, payload);
        const existing = await api.get<ApiResponse<ContratDetail>>(`/contrats/${contratId}`);

        // Machines retirées du formulaire : leurs lignes générées partent avec.
        const idsConserves = new Set(machines.map(m => m.id).filter(Boolean));
        for (const m of existing.data.machines) {
          if (!idsConserves.has(m.id)) await api.delete(`/contrats/${contratId}/machines/${m.id}`);
        }

        // Lignes manuelles : remplacées par celles du formulaire. Les lignes
        // générées ne sont jamais renvoyées, la synchronisation machine les tient.
        for (const l of existing.data.lignes) {
          if (!l.est_auto) await api.delete(`/contrats/${contratId}/lignes/${l.id}`);
        }
        const idParLigne = new Map<string, number>();
        for (let i = 0; i < lignes.length; i++) {
          const l = lignes[i];
          if (l.est_auto) continue;
          const cree = await api.post<ApiResponse<{ id: number }>>(`/contrats/${contratId}/lignes`, champsLigne(l, i));
          idParLigne.set(l._key, cree.data.id);
        }

        // Machines conservées en PUT (identifiants, lot et relevés préservés),
        // nouvelles en POST : chaque appel resynchronise les lignes générées.
        const idParMachine = new Map<string, number>();
        for (const m of machines) {
          if (m.id) {
            await api.put(`/contrats/${contratId}/machines/${m.id}`, champsMachine(m));
            idParMachine.set(m._key, m.id);
          } else {
            const cree = await api.post<ApiResponse<{ id: number }>>(`/contrats/${contratId}/machines`, champsMachine(m));
            idParMachine.set(m._key, cree.data.id);
          }
        }

        // Ordre affiché : les lignes générées ont pu être recréées côté serveur,
        // on les retrouve par machine + référence + désignation.
        const apres = await api.get<ApiResponse<ContratDetail>>(`/contrats/${contratId}`);
        const restantes = [...apres.data.lignes];
        const ordonnees = lignes.map(l => {
          const idx = restantes.findIndex(r => (l.est_auto
            ? r.est_auto && r.machine_id === idParMachine.get(l._machineKey ?? '')
              && r.reference === l.reference && r.designation === l.designation
            : r.id === idParLigne.get(l._key)));
          return idx >= 0 ? restantes.splice(idx, 1)[0] : null;
        }).filter((r): r is ContratLigne => r !== null);
        const ordreFinal = [...ordonnees, ...restantes];
        for (let i = 0; i < ordreFinal.length; i++) {
          if (ordreFinal[i].ordre !== i) {
            await api.put(`/contrats/${contratId}/lignes/${ordreFinal[i].id}`, { ordre: i });
          }
        }

        const recharge = await api.get<ApiResponse<ContratDetail>>(`/contrats/${contratId}`);
        chargerLignesEtMachines(recharge.data);
        // On est déjà sur /contrats/[id] : pas de navigation, sinon le
        // composant n'est pas remonté et l'état resterait figé.
        setToast({ message: `Contrat ${form.numero_contrat} enregistré`, type: 'success' });
        setSaving(false);
      } else {
        const res = await api.post<ApiResponse<ContratDetail>>('/contrats', payload);
        setToast({ message: `Contrat ${res.data.numero_contrat} créé`, type: 'success' });
        // Le toast reste visible un instant avant de quitter la page ; `saving`
        // garde le bouton désactivé pendant la transition.
        setTimeout(() => router.push(`/dashboard/contrats/${res.data.id}`), 1200);
      }
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Une erreur est survenue pendant l'enregistrement";
      setErrors({ _global: message });
      setToast({ message, type: 'error' });
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  const updateField = (field: keyof ContratFormData, value: unknown) => {
    setForm(prev => ({ ...prev, [field]: value }));
    setErrors(prev => { const e = { ...prev }; delete e[field]; delete e._global; return e; });
  };

  const categories = CATEGORIES_PAR_TYPE[form.type_contrat];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="h-10 w-10 rounded-full border-2 border-blue-500/20 border-t-blue-500 animate-spin" />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // RENDER
  // ---------------------------------------------------------------------------

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => router.back()} className="p-2 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors cursor-pointer">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5 3 12m0 0 7.5-7.5M3 12h18" />
            </svg>
          </button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {isEdit ? `Contrat ${form.numero_contrat}` : 'Nouveau contrat'}
            </h1>
            {selectedClient && (
              <p className="text-sm text-gray-500 mt-0.5">{selectedClient.raison_sociale}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.back()}
            className="px-4 py-2.5 text-sm font-medium text-gray-700 bg-white border border-gray-200 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
          >
            Annuler
          </button>
          <button
            onClick={askConfirmation}
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
          >
            {saving && <div className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />}
            {isEdit ? 'Enregistrer' : 'Créer le contrat'}
          </button>
        </div>
      </div>

      {errors._global && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-sm text-red-700">{errors._global}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
        {/* ── Colonne gauche ── */}
        <div className="space-y-6">

          {/* Section 1: Informations générales */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-5">
            <h2 className="text-base font-semibold text-gray-900">Informations générales</h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  N° de contrat{' '}
                  {numeroVerrouille
                    ? <span className="text-gray-400 text-xs">(figé)</span>
                    : <span className="text-gray-400 text-xs">(auto si vide)</span>}
                </label>
                <input
                  type="text"
                  value={form.numero_contrat}
                  onChange={e => updateField('numero_contrat', e.target.value)}
                  placeholder="Auto-généré"
                  readOnly={numeroVerrouille}
                  disabled={numeroVerrouille}
                  className={`w-full rounded-lg border px-3 py-2 text-sm outline-none ${
                    numeroVerrouille
                      ? 'border-gray-200 bg-gray-50 text-gray-600 cursor-not-allowed'
                      : 'border-gray-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10'
                  }`}
                />
                {numeroVerrouille && (
                  <p className="text-xs text-gray-400 mt-1">
                    Le numéro ne peut pas être modifié. Une autorisation manuelle est nécessaire, comme pour la suppression.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Type de facturation</label>
                <select
                  value={form.type_facturation}
                  onChange={e => updateField('type_facturation', e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none cursor-pointer"
                >
                  <option value="Periodique">Périodique</option>
                  <option value="Unique">Unique</option>
                </select>
              </div>
            </div>

            {/* Type contrat radio */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Type de contrat {isEdit ? <span className="text-gray-400 text-xs">(figé)</span> : '*'}
              </label>
              {isEdit ? (
                <span className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-medium ring-1 ring-inset ${TYPE_BADGES[form.type_contrat].color}`}>
                  <span aria-hidden>{TYPE_BADGES[form.type_contrat].icon}</span>
                  {TYPE_BADGES[form.type_contrat].label}
                </span>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {(['Copieur', 'Telephonie', 'Informatique', 'Securite'] as TypeContrat[]).map(t => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => updateField('type_contrat', t)}
                      className={`px-4 py-2 rounded-lg text-sm font-medium border transition-all cursor-pointer ${
                        form.type_contrat === t
                          ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                          : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                      }`}
                    >
                      {TYPE_BADGES[t].label}
                    </button>
                  ))}
                </div>
              )}
              {errors.type_contrat && <p className="text-xs text-red-500 mt-1">{errors.type_contrat}</p>}
            </div>

            {/* Client search */}
            <div className="relative" ref={clientDropdownRef}>
              <label className="block text-sm font-medium text-gray-700 mb-1">Client *</label>
              <input
                type="text"
                value={clientSearch}
                onChange={e => { setClientSearch(e.target.value); setClientDropdownOpen(true); if (!e.target.value) { setSelectedClient(null); updateField('client_id', ''); } }}
                onFocus={() => clientResults.length > 0 && setClientDropdownOpen(true)}
                placeholder="Rechercher par raison sociale ou code client..."
                className={`w-full rounded-lg border px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500/10 outline-none ${errors.client_id ? 'border-red-300 focus:border-red-400' : 'border-gray-200 focus:border-blue-300'}`}
              />
              {errors.client_id && <p className="text-xs text-red-500 mt-1">{errors.client_id}</p>}
              {clientDropdownOpen && clientResults.length > 0 && (
                <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-52 overflow-y-auto">
                  {clientResults.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => selectClient(c)}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50 transition-colors cursor-pointer flex items-center justify-between"
                    >
                      <span className="font-medium text-gray-900">{c.raison_sociale}</span>
                      <span className="text-xs text-gray-400">{c.numero_client}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Périodicité + Terme de facturation */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Périodicité</label>
                <select
                  value={form.periodicite}
                  onChange={e => updateField('periodicite', e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none cursor-pointer"
                >
                  {(['Mensuel', 'Bimestriel', 'Trimestriel', 'Semestriel', 'Annuel'] as Periodicite[]).map(p => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Terme de facturation</label>
                <select
                  value={form.terme_facturation}
                  onChange={e => updateField('terme_facturation', e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none cursor-pointer"
                >
                  <option value="TEC">TEC — Terme échu (période passée)</option>
                  <option value="TAE">TAE — Terme à échoir (période à venir)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 2: Dates et durée */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-4">
            <h2 className="text-base font-semibold text-gray-900">Dates et durée</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date de signature</label>
                <input type="date" value={form.date_signature} onChange={e => updateField('date_signature', e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date d&apos;installation</label>
                <input type="date" value={form.date_installation} onChange={e => updateField('date_installation', e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date de début *</label>
                <input type="date" value={form.date_debut} onChange={e => updateField('date_debut', e.target.value)}
                  className={`w-full rounded-lg border px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500/10 outline-none ${errors.date_debut ? 'border-red-300' : 'border-gray-200 focus:border-blue-300'}`} />
                {errors.date_debut && <p className="text-xs text-red-500 mt-1">{errors.date_debut}</p>}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Durée (mois)</label>
                <input type="number" value={form.duree_contrat_mois} onChange={e => updateField('duree_contrat_mois', parseInt(e.target.value) || 0)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
              </div>
              {form.type_contrat === 'Copieur' && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Reconduction (mois)</label>
                    <input
                      type="number" min={0} max={120}
                      value={form.duree_reconduction_mois}
                      onChange={e => updateField('duree_reconduction_mois', parseInt(e.target.value) || 0)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      {form.duree_reconduction_mois > 0
                        ? 'Tacite reconduction par période de ce nombre de mois.'
                        : 'Aucune reconduction : le contrat s\u2019arrête à sa période initiale.'}
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Préavis (mois)</label>
                    <input
                      type="number" min={0} max={60}
                      value={form.preavis_renouvellement_mois}
                      onChange={e => updateField('preavis_renouvellement_mois', parseInt(e.target.value) || 0)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      Délai d&apos;alerte avant l&apos;échéance, pour dénoncer ou resigner à temps.
                    </p>
                  </div>
                </>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Date d&apos;échéance</label>
                {form.type_contrat === 'Copieur' ? (
                  <>
                    <input
                      type="date" readOnly disabled
                      value={renouvellement?.finInitiale || form.date_echeance}
                      className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 outline-none"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      Fin de la période initiale, calculée depuis l&apos;installation.
                    </p>
                  </>
                ) : (
                  <input type="date" value={form.date_echeance} onChange={e => updateField('date_echeance', e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Renouvellement</label>
                {form.type_contrat === 'Copieur' ? (
                  <>
                    <input
                      type="date" readOnly disabled
                      value={renouvellement?.prochaine || form.date_renouvellement}
                      className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600 outline-none"
                    />
                    <p className="text-xs text-gray-400 mt-1">
                      {renouvellement
                        ? <>
                          Prochaine échéance réelle
                          {renouvellement.reconductions > 0 && ` (après ${renouvellement.reconductions} reconduction${renouvellement.reconductions > 1 ? 's' : ''})`}
                          {form.preavis_renouvellement_mois > 0 && <> — alerte le <span className="font-medium text-gray-600">{formatDateFr(renouvellement.alerte)}</span></>}
                        </>
                        : 'Renseignez la date d\u2019installation et la durée pour obtenir la date.'}
                    </p>
                  </>
                ) : (
                  <input type="date" value={form.date_renouvellement} onChange={e => updateField('date_renouvellement', e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Prochaine facture</label>
                <input type="date" value={form.date_prochaine_facture} onChange={e => updateField('date_prochaine_facture', e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
              </div>
            </div>

            <div className="border-t border-gray-100 pt-4 space-y-3">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-700">Augmentation annuelle des tarifs</p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Appliquée à chaque date anniversaire de l&apos;installation sur tous les tarifs du contrat
                    (prix unitaires des lignes, coûts copie, services, FTC), en composé.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.augmentation_active}
                  onClick={() => updateField('augmentation_active', !form.augmentation_active)}
                  className={`relative shrink-0 h-6 w-11 rounded-full transition-colors cursor-pointer ${form.augmentation_active ? 'bg-blue-600' : 'bg-gray-200'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${form.augmentation_active ? 'translate-x-5' : ''}`} />
                </button>
              </div>

              {form.augmentation_active && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Taux annuel (%)</label>
                    <input
                      type="number" min={0} max={100} step={0.01}
                      value={form.augmentation_pourcentage}
                      onChange={e => updateField('augmentation_pourcentage', parseFloat(e.target.value) || 0)}
                      placeholder="Ex. 2"
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none"
                    />
                    {form.augmentation_pourcentage <= 0 && (
                      <p className="text-xs text-gray-400 mt-1">0 % : aucune augmentation ne sera appliquée.</p>
                    )}
                  </div>
                  {augmentationInfo && (
                    <div className="sm:col-span-1 lg:col-span-2 text-xs text-gray-500 self-end pb-2 space-y-1">
                      {augmentationInfo.prochaine_date && form.augmentation_pourcentage > 0 && (
                        <p>
                          Prochaine augmentation le{' '}
                          <span className="font-medium text-gray-700">
                            {new Date(augmentationInfo.prochaine_date).toLocaleDateString('fr-FR')}
                          </span>
                        </p>
                      )}
                      {augmentationInfo.nb_appliquees > 0 && (
                        <p>
                          {augmentationInfo.nb_appliquees} augmentation(s) déjà appliquée(s)
                          {augmentationInfo.derniere_date
                            ? `, la dernière le ${new Date(augmentationInfo.derniere_date).toLocaleDateString('fr-FR')}`
                            : ''}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Section 3: Financement (collapsible) */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setFinancementOpen(!financementOpen)}
              className="w-full flex items-center justify-between p-6 text-left cursor-pointer hover:bg-gray-50/50 transition-colors"
            >
              <h2 className="text-base font-semibold text-gray-900">Financement</h2>
              <svg className={`h-5 w-5 text-gray-400 transition-transform ${financementOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
              </svg>
            </button>
            {financementOpen && (
              <div className="px-6 pb-6 space-y-4 border-t border-gray-50">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">N° dossier financement</label>
                    <input type="text" value={form.numero_dossier_financement} onChange={e => updateField('numero_dossier_financement', e.target.value)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Organisme de crédit</label>
                    <input type="text" value={form.organisme_credit} onChange={e => updateField('organisme_credit', e.target.value)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Montant financé</label>
                    <input type="number" step="0.01" value={form.montant_finance} onChange={e => updateField('montant_finance', parseFloat(e.target.value) || 0)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Loyer HT</label>
                    <input type="number" step="0.01" value={form.loyer_ht} onChange={e => updateField('loyer_ht', parseFloat(e.target.value) || 0)}
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
                  </div>
                </div>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.location_interne} onChange={e => updateField('location_interne', e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500" />
                  <span className="text-sm text-gray-700">Location interne</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-1">Calage</label>
                    <div className="flex gap-2">
                      {[true, false].map(val => (
                        <button
                          key={String(val)}
                          type="button"
                          // Décocher efface la date : elle n'aurait plus de sens seule.
                          onClick={() => {
                            updateField('calage', val);
                            if (!val) updateField('date_calage', '');
                          }}
                          className={`px-4 py-2 rounded-lg text-sm font-medium border transition-all cursor-pointer ${
                            form.calage === val
                              ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                              : 'bg-white text-gray-600 border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                          }`}
                        >
                          {val ? 'Oui' : 'Non'}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-gray-400 mt-1">Information indicative, sans effet sur la facturation.</p>
                  </div>
                  {form.calage && (
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Date du calage</label>
                      <input type="date" value={form.date_calage} onChange={e => updateField('date_calage', e.target.value)}
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none" />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Section 4: Machines (Copieur only) */}
          {form.type_contrat === 'Copieur' && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-gray-900">Machines</h2>
                <button type="button" onClick={() => openMachineModal()} className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700 cursor-pointer">
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                  Ajouter une machine
                </button>
              </div>

              {machines.length > 0 ? (
                <div className="overflow-x-auto -mx-6">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-100 bg-gray-50/50">
                        <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">N° Série</th>
                        <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Modèle</th>
                        <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Marque</th>
                        <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Coût N&B</th>
                        <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Coût Couleur</th>
                        <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Forfait N&B</th>
                        <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Forfait Coul.</th>
                        <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                      {machines.map(m => (
                        <tr key={m._key} className="hover:bg-gray-50/50">
                          <td className="px-4 py-2 font-medium text-gray-900">{m.numero_serie}</td>
                          <td className="px-4 py-2 text-gray-600">{m.modele || '—'}</td>
                          <td className="px-4 py-2 text-gray-600">{m.marque || '—'}</td>
                          <td className="px-4 py-2 text-right text-gray-600">{formatCout(m.cout_copie_nb, { formatFR: true })}</td>
                          <td className="px-4 py-2 text-right text-gray-600">{formatCout(m.cout_copie_couleur, { formatFR: true })}</td>
                          <td className="px-4 py-2 text-right text-gray-600">{Number(m.volume_forfait_nb).toLocaleString('fr-FR')}</td>
                          <td className="px-4 py-2 text-right text-gray-600">{Number(m.volume_forfait_couleur).toLocaleString('fr-FR')}</td>
                          <td className="px-4 py-2 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button type="button" onClick={() => openMachineModal(m)} className="p-1 rounded text-gray-400 hover:text-blue-600 hover:bg-blue-50 cursor-pointer">
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" /></svg>
                              </button>
                              <button type="button" onClick={() => removeMachine(m._key)} className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 cursor-pointer">
                                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-gray-400 text-center py-4">Aucune machine ajoutée</p>
              )}
            </div>
          )}

          {/* Section 5: Lignes de contrat */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-gray-900">Lignes de contrat</h2>
              <button type="button" onClick={addLigne} className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:text-blue-700 cursor-pointer">
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                Ajouter une ligne
              </button>
            </div>
            {errors.lignes && <p className="text-xs text-red-500">{errors.lignes}</p>}

            {lignes.length > 0 ? (
              <div className="overflow-x-auto -mx-6">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-100 bg-gray-50/50">
                      <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase w-8">#</th>
                      <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Catégorie</th>
                      <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase w-20">Réf.</th>
                      <th className="text-left px-3 py-2 text-xs font-semibold text-gray-500 uppercase">Désignation</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase w-20">Qté</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase w-24">P.U HT</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase w-16">TVA</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase w-24">Total HT</th>
                      <th className="text-right px-3 py-2 text-xs font-semibold text-gray-500 uppercase w-16">Act.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {lignes.map((l, idx) => {
                      const total = l.quantite * l.prix_unitaire_ht * (1 - (l.remise_pourcentage || 0) / 100);
                      if (l.est_auto) {
                        const serie = machines.find(m => m._key === l._machineKey)?.numero_serie
                          || l.machine_numero_serie || '';
                        return (
                          <tr key={l._key} className="bg-blue-50/30">
                            <td className="px-3 py-1.5 text-gray-400 text-center">{idx + 1}</td>
                            <td className="px-3 py-1.5 text-xs text-gray-700">{l.categorie_ligne || '—'}</td>
                            <td className="px-3 py-1.5 text-xs text-gray-700">{l.reference || '—'}</td>
                            <td className="px-3 py-1.5 text-xs text-gray-700">
                              {l.designation}
                              <p className="text-[11px] text-blue-600 mt-0.5">
                                Calculé depuis la machine {serie} — modifiez la machine
                              </p>
                            </td>
                            <td className="px-3 py-1.5 text-right text-xs text-gray-700">{afficherNombre(l.quantite)}</td>
                            <td className="px-3 py-1.5 text-right text-xs text-gray-700">{afficherNombre(l.prix_unitaire_ht)}</td>
                            <td className="px-3 py-1.5 text-right text-xs text-gray-700">{afficherNombre(l.taux_tva)}%</td>
                            <td className="px-3 py-1.5 text-right font-medium text-gray-900 text-xs whitespace-nowrap">
                              {formatMoney(total)}
                            </td>
                            <td className="px-3 py-1.5" />
                          </tr>
                        );
                      }
                      return (
                        <tr key={l._key} className="hover:bg-gray-50/50">
                          <td className="px-3 py-1.5 text-gray-400 text-center">{idx + 1}</td>
                          <td className="px-3 py-1.5">
                            <select value={l.categorie_ligne || ''} onChange={e => updateLigne(l._key, 'categorie_ligne', e.target.value || null)}
                              className="w-full rounded border border-gray-200 px-2 py-1 text-xs focus:border-blue-300 outline-none cursor-pointer">
                              <option value="">—</option>
                              {l.categorie_ligne && !categories.includes(l.categorie_ligne) && (
                                <option value={l.categorie_ligne}>{l.categorie_ligne}</option>
                              )}
                              {categories.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                          </td>
                          <td className="px-3 py-1.5">
                            <input type="text" value={l.reference || ''} onChange={e => updateLigne(l._key, 'reference', e.target.value)}
                              placeholder="REF" className="w-full rounded border border-gray-200 px-2 py-1 text-xs focus:border-blue-300 outline-none" />
                          </td>
                          <td className="px-3 py-1.5">
                            <input type="text" value={l.designation} onChange={e => updateLigne(l._key, 'designation', e.target.value)}
                              placeholder="Désignation" className="w-full rounded border border-gray-200 px-2 py-1 text-xs focus:border-blue-300 outline-none" />
                          </td>
                          <td className="px-3 py-1.5">
                            <NumberInput
                              value={l.quantite}
                              onChange={n => updateLigne(l._key, 'quantite', n)}
                              className="w-full rounded border border-gray-200 px-2 py-1 text-xs text-right focus:border-blue-300 outline-none"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <NumberInput
                              value={l.prix_unitaire_ht}
                              onChange={n => updateLigne(l._key, 'prix_unitaire_ht', n)}
                              className="w-full rounded border border-gray-200 px-2 py-1 text-xs text-right focus:border-blue-300 outline-none"
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <select value={l.taux_tva} onChange={e => updateLigne(l._key, 'taux_tva', parseFloat(e.target.value))}
                              className="w-full rounded border border-gray-200 px-1 py-1 text-xs text-right focus:border-blue-300 outline-none cursor-pointer">
                              <option value={20}>20%</option>
                              <option value={10}>10%</option>
                              <option value={5.5}>5,5%</option>
                              <option value={0}>0%</option>
                            </select>
                          </td>
                          <td className="px-3 py-1.5 text-right font-medium text-gray-900 text-xs whitespace-nowrap">
                            {formatMoney(total)}
                          </td>
                          <td className="px-3 py-1.5 text-right">
                            <button type="button" onClick={() => removeLigne(l._key)}
                              className="p-1 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 cursor-pointer">
                              <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-gray-400 text-center py-4">Aucune ligne ajoutée</p>
            )}

            {form.type_contrat === 'Copieur' && <DetailMontantCopieur machines={machines} lignes={lignes} />}

            {/* FTC / PLC / Totaux */}
            <div className="border-t border-gray-100 pt-4 mt-4">
              <div className="flex flex-col items-end gap-2">
                <div className="grid grid-cols-[auto_120px] gap-x-4 gap-y-2 text-sm">
                  <span className="text-gray-500 text-right">Sous-total HT :</span>
                  <span className="text-right font-medium text-gray-900">{formatMoney(totaux.sousTotal)}</span>

                  <span className="text-gray-500 text-right flex items-center gap-2 justify-end">
                    FTC :
                    <NumberInput
                      value={form.ftc}
                      onChange={n => updateField('ftc', n)}
                      className="w-20 rounded border border-gray-200 px-2 py-1 text-xs text-right focus:border-blue-300 outline-none"
                    />
                  </span>
                  <span className="text-right font-medium text-gray-900">{formatMoney(form.ftc)}</span>

                  <span className="text-gray-500 text-right flex items-center gap-2 justify-end">
                    PLC :
                    <NumberInput
                      value={form.ect}
                      onChange={n => updateField('ect', n)}
                      className="w-20 rounded border border-gray-200 px-2 py-1 text-xs text-right focus:border-blue-300 outline-none"
                    />
                  </span>
                  <span className="text-right font-medium text-gray-900">{formatMoney(form.ect)}</span>

                  <span className="text-gray-700 text-right font-semibold border-t border-gray-200 pt-2">Total HT :</span>
                  <span className="text-right font-bold text-gray-900 border-t border-gray-200 pt-2">{formatMoney(totaux.totalHT)}</span>

                  <span className="text-gray-500 text-right">TVA :</span>
                  <span className="text-right font-medium text-gray-600">{formatMoney(totaux.tva)}</span>

                  <span className="text-gray-700 text-right font-semibold">Total TTC :</span>
                  <span className="text-right font-bold text-blue-600 text-base">{formatMoney(totaux.totalTTC)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 7: Notes */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6 space-y-3">
            <h2 className="text-base font-semibold text-gray-900">Notes internes</h2>
            <textarea
              value={form.notes}
              onChange={e => updateField('notes', e.target.value)}
              rows={3}
              placeholder="Notes internes sur ce contrat..."
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none resize-y"
            />
          </div>

          {/* Section 8: Champs personnalisés */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-6">
            <h2 className="text-base font-semibold text-gray-900 mb-4">Champs personnalisés</h2>
            <ChampsPersonnalisesForm
              entite="CONTRAT"
              entiteId={isEdit && contratId ? contratId : null}
              onChange={setChampsPersoValeurs}
            />
          </div>
        </div>

        {/* ── Colonne droite (30%) ── */}
        <div className="space-y-5">

          {/* Card Statut */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-4">
            <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Statut</h3>
            <select
              value={form.statut}
              onChange={e => updateField('statut', e.target.value)}
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none cursor-pointer"
            >
              {(['Brouillon', 'Actif', 'Suspendu', 'Résilié', 'Échu', 'Renouvelé'] as StatutContrat[]).map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            {isEdit && (
              <div className="text-xs text-gray-400 space-y-1">
                <p>Créé le {new Date(form.date_debut).toLocaleDateString('fr-FR')}</p>
              </div>
            )}
          </div>

          {/* Card Résumé financier */}
          <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-3">
            <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Résumé financier</h3>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">Montant HT {form.periodicite.toLowerCase()}</span>
                <span className="font-semibold text-gray-900">{formatMoney(totaux.totalHT)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Montant TTC {form.periodicite.toLowerCase()}</span>
                <span className="font-semibold text-gray-900">{formatMoney(totaux.totalTTC)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-gray-100">
                <span className="text-gray-500">CA annuel estimé</span>
                <span className="font-bold text-blue-600">{formatMoney(totaux.caAnnuel)}</span>
              </div>
            </div>
          </div>

          {/* Card Historique des augmentations */}
          {isEdit && historiqueAugmentations.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-3">
              <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Augmentations appliquées</h3>
              <div className="space-y-2 text-sm">
                {historiqueAugmentations.map(a => (
                  <div key={a.id} className="flex justify-between gap-2">
                    <span className="text-gray-500">
                      {new Date(a.date_anniversaire).toLocaleDateString('fr-FR')}
                    </span>
                    <span className="text-gray-900">
                      +{parseFloat(String(a.pourcentage))} %
                      <span className="text-gray-400"> · {a.nb_elements} tarif(s)</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Card Dernière facturation */}
          {isEdit && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-3">
              <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Dernière facturation</h3>
              <div className="space-y-2 text-sm text-gray-500">
                <p>Pas encore de facture émise</p>
              </div>
            </div>
          )}

          {/* Card Client */}
          {selectedClient && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-3">
              <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Client</h3>
              <div className="space-y-1.5 text-sm">
                <p className="font-medium text-gray-900">{selectedClient.raison_sociale}</p>
                <p className="text-gray-500">{selectedClient.numero_client}</p>
                {selectedClient.email_principal && <p className="text-gray-500">{selectedClient.email_principal}</p>}
              </div>
              <button
                type="button"
                onClick={() => router.push(`/dashboard/clients/${selectedClient.id}`)}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                Voir la fiche client →
              </button>
            </div>
          )}

          {/* Card Actions */}
          {isEdit && (
            <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-5 space-y-3">
              <h3 className="text-sm font-semibold text-gray-900 uppercase tracking-wider">Actions</h3>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await api.post<ApiResponse<ContratDetail>>(`/contrats/${contratId}/duplicate`, {});
                      router.push(`/dashboard/contrats/${res.data.id}`);
                    } catch { /* */ }
                  }}
                  className="w-full text-left px-3 py-2 text-sm rounded-lg hover:bg-gray-50 text-gray-700 transition-colors cursor-pointer flex items-center gap-2"
                >
                  <svg className="h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 0 1-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 0 1 1.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 0 0-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 0 1-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 0 0-3.375-3.375h-1.5a1.125 1.125 0 0 1-1.125-1.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H9.75" />
                  </svg>
                  Dupliquer le contrat
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    const debut = new Date(now.getFullYear(), now.getMonth(), 1);
                    const fin = new Date(now.getFullYear(), now.getMonth() + 1, 0);
                    setFacturePeriodeDebut(debut.toISOString().slice(0, 10));
                    setFacturePeriodeFin(fin.toISOString().slice(0, 10));
                    setFactureResult(null);
                    setSelectedReleveNb('');
                    setSelectedReleveCoul('');
                    setRelevesDisponibles([]);
                    setFactureModalOpen(true);
                    if (form.type_contrat === 'Copieur' && contratId) {
                      setRelevesLoading(true);
                      api.get<ApiResponse<ReleveCompteur[]>>(`/factures/releves-disponibles/${contratId}`)
                        .then(res => setRelevesDisponibles(res.data))
                        .catch(() => setRelevesDisponibles([]))
                        .finally(() => setRelevesLoading(false));
                    }
                  }}
                  disabled={form.statut !== 'Actif'}
                  className={`w-full text-left px-3 py-2 text-sm rounded-lg flex items-center gap-2 transition-colors cursor-pointer ${form.statut === 'Actif' ? 'text-violet-700 hover:bg-violet-50 font-medium' : 'text-gray-400 cursor-not-allowed'}`}
                >
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
                  </svg>
                  Créer une facture
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Facture Generation Modal ── */}
      {factureModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full mx-4 overflow-hidden">
            <div className="border-b border-gray-100 px-6 py-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-900">
                {factureResult ? 'Facture créée' : `Générer une facture pour ${form.numero_contrat}`}
              </h3>
              <button type="button" onClick={() => setFactureModalOpen(false)} className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 cursor-pointer">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
              </button>
            </div>

            <div className="px-6 py-5 space-y-4">
              {factureResult ? (
                <div className="text-center py-4">
                  <div className="h-12 w-12 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-3">
                    <svg className="h-6 w-6 text-emerald-600" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" /></svg>
                  </div>
                  <p className="font-semibold text-gray-900 mb-1">Facture {factureResult.numero_facture} créée en brouillon</p>
                  <button
                    type="button"
                    onClick={() => router.push(`/dashboard/factures/${factureResult.id}`)}
                    className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-violet-600 text-white text-sm font-semibold hover:bg-violet-700 transition cursor-pointer"
                  >
                    Ouvrir la facture
                  </button>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">Période du</label>
                      <input type="date" value={facturePeriodeDebut} onChange={e => setFacturePeriodeDebut(e.target.value)}
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-violet-400 focus:ring-2 focus:ring-violet-500/10 outline-none" />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-1">au</label>
                      <input type="date" value={facturePeriodeFin} onChange={e => setFacturePeriodeFin(e.target.value)}
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-violet-400 focus:ring-2 focus:ring-violet-500/10 outline-none" />
                    </div>
                  </div>

                  {form.type_contrat === 'Copieur' && (
                    <div className="bg-gray-50 rounded-lg p-4">
                      <p className="text-sm font-semibold text-gray-700 mb-3">Relevés de compteur</p>
                      {relevesLoading ? (
                        <p className="text-sm text-gray-400">Chargement des relevés...</p>
                      ) : relevesDisponibles.length === 0 ? (
                        <p className="text-sm text-gray-500">Aucun relevé importé — les compteurs seront à 0</p>
                      ) : (
                        <div className="space-y-3">
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Relevé N&B</label>
                            <select value={selectedReleveNb} onChange={e => setSelectedReleveNb(e.target.value ? Number(e.target.value) : '')}
                              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-violet-400 outline-none cursor-pointer">
                              <option value="">Aucun</option>
                              {relevesDisponibles.map(r => (
                                <option key={r.id} value={r.id}>
                                  {new Date(r.date_releve).toLocaleDateString('fr-FR')} — NB: {r.compteur_nb?.toLocaleString('fr-FR') ?? 0} | Coul: {r.compteur_couleur?.toLocaleString('fr-FR') ?? 0}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">Relevé Couleur</label>
                            <select value={selectedReleveCoul} onChange={e => setSelectedReleveCoul(e.target.value ? Number(e.target.value) : '')}
                              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-violet-400 outline-none cursor-pointer">
                              <option value="">Aucun</option>
                              {relevesDisponibles.map(r => (
                                <option key={r.id} value={r.id}>
                                  {new Date(r.date_releve).toLocaleDateString('fr-FR')} — NB: {r.compteur_nb?.toLocaleString('fr-FR') ?? 0} | Coul: {r.compteur_couleur?.toLocaleString('fr-FR') ?? 0}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {!factureResult && (
              <div className="border-t border-gray-100 px-6 py-4 flex items-center justify-end gap-3">
                <button type="button" onClick={() => setFactureModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer">
                  Annuler
                </button>
                <button
                  type="button"
                  disabled={!facturePeriodeDebut || !facturePeriodeFin || factureGenerating}
                  onClick={async () => {
                    if (!contratId || !facturePeriodeDebut || !facturePeriodeFin) return;
                    setFactureGenerating(true);
                    try {
                      const body: Record<string, unknown> = { periode_debut: facturePeriodeDebut, periode_fin: facturePeriodeFin };
                      if (selectedReleveNb) body.releve_compteur_nb_id = selectedReleveNb;
                      if (selectedReleveCoul) body.releve_compteur_coul_id = selectedReleveCoul;
                      const res = await api.post<ApiResponse<FactureDetail>>(`/contrats/${contratId}/generer-facture`, body);
                      setFactureResult({ id: res.data.id, numero_facture: res.data.numero_facture });
                    } catch (err: unknown) {
                      alert(err instanceof Error ? err.message : 'Erreur lors de la génération');
                    } finally {
                      setFactureGenerating(false);
                    }
                  }}
                  className="px-4 py-2 text-sm font-semibold text-white bg-violet-600 rounded-lg hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {factureGenerating ? (
                    <span className="flex items-center gap-2">
                      <span className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full" />
                      Génération...
                    </span>
                  ) : 'Générer la facture'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Machine Modal ── */}
      {machineModalOpen && machineModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full mx-4 max-h-[85vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-gray-100 px-6 py-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold text-gray-900">
                {machineModal.id ? 'Modifier la machine' : 'Ajouter une machine'}
              </h3>
              <button type="button" onClick={() => setMachineModalOpen(false)} className="p-1 rounded-md text-gray-400 hover:text-gray-600 hover:bg-gray-100 cursor-pointer">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="p-6 space-y-5">
              {/* Recherche produit catalogue */}
              {catalogueModuleActive && (
              <div className="relative" ref={produitDropdownRef}>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Rechercher dans le catalogue
                  <span className="text-xs text-gray-400 font-normal ml-1">(optionnel)</span>
                </label>
                <div className="relative">
                  <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                  </svg>
                  <input
                    type="text"
                    value={produitSearch}
                    onChange={e => { setProduitSearch(e.target.value); setProduitDropdownOpen(true); }}
                    onFocus={() => produitResults.length > 0 && setProduitDropdownOpen(true)}
                    placeholder="Rechercher par désignation, référence, marque..."
                    className="w-full rounded-lg border border-gray-200 pl-9 pr-3 py-2 text-sm focus:border-blue-300 focus:ring-2 focus:ring-blue-500/10 outline-none"
                  />
                </div>
                {produitDropdownOpen && produitResults.length > 0 && (
                  <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg max-h-52 overflow-y-auto">
                    {produitResults.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectProduit(p)}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-blue-50 transition-colors cursor-pointer flex items-center justify-between"
                      >
                        <div>
                          <span className="font-medium text-gray-900">{p.designation}</span>
                          {p.marque_nom && <span className="text-gray-500 ml-2">— {p.marque_nom}</span>}
                          {p.modele && <span className="text-gray-400 ml-1">({p.modele})</span>}
                        </div>
                        <span className="text-xs text-gray-400">{p.reference}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">N° Série *</label>
                  <input type="text" value={machineModal.numero_serie} onChange={e => setMachineModal({ ...machineModal, numero_serie: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Modèle</label>
                  <input type="text" value={machineModal.modele || ''} onChange={e => setMachineModal({ ...machineModal, modele: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Marque</label>
                  <input type="text" value={machineModal.marque || ''} onChange={e => setMachineModal({ ...machineModal, marque: e.target.value })}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Désignation</label>
                <input type="text" value={machineModal.designation || ''} onChange={e => setMachineModal({ ...machineModal, designation: e.target.value })}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-blue-300 outline-none" />
              </div>

              <div>
                <h4 className="text-sm font-medium text-gray-700 mb-3">Coûts copie</h4>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {CHAMPS_COUTS_MACHINE.map(({ champ, libelle }) => (
                    <div key={champ}>
                      <label className="block text-xs text-gray-500 mb-1">{libelle}</label>
                      <NumberInput
                        value={machineModal[champ]}
                        onChange={n => majChampMachine(champ, n)}
                        className="w-full rounded border border-gray-200 px-2 py-1.5 text-sm text-right focus:border-blue-300 outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h4 className="text-sm font-medium text-gray-700 mb-3">Volumes forfaitaires</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {CHAMPS_VOLUMES_MACHINE.map(({ champ, libelle }) => (
                    <div key={champ}>
                      <label className="block text-xs text-gray-500 mb-1">{libelle}</label>
                      <NumberInput
                        entier
                        value={machineModal[champ]}
                        onChange={n => majChampMachine(champ, n)}
                        className="w-full rounded border border-gray-200 px-2 py-1.5 text-sm text-right focus:border-blue-300 outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-medium text-gray-700">Services associés</h4>
                  <button type="button" onClick={ajouterService}
                    className="text-sm font-medium text-blue-600 hover:text-blue-700 cursor-pointer">
                    + Ajouter un service
                  </button>
                </div>
                {machineModal.services.length === 0 ? (
                  <p className="text-sm text-gray-400">Aucun service associé</p>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-[1fr_9rem_2rem] gap-2 text-xs text-gray-500">
                      <span>Nom du service</span>
                      <span className="text-right">Montant HT / période</span>
                      <span />
                    </div>
                    {machineModal.services.map(s => (
                      <div key={s._key} className="grid grid-cols-[1fr_9rem_2rem] gap-2 items-center">
                        <input
                          type="text"
                          value={s.libelle}
                          placeholder="Ex. KPAX, Collecteur…"
                          onChange={e => majService(s._key, { libelle: e.target.value })}
                          className="w-full rounded border border-gray-200 px-2 py-1.5 text-sm focus:border-blue-300 outline-none"
                        />
                        <NumberInput
                          value={s.montant}
                          onChange={n => majService(s._key, { montant: n })}
                          className="w-full rounded border border-gray-200 px-2 py-1.5 text-sm text-right focus:border-blue-300 outline-none"
                        />
                        <button type="button" onClick={() => retirerService(s._key)} title="Retirer ce service"
                          className="h-8 w-8 flex items-center justify-center rounded text-gray-400 hover:text-red-600 hover:bg-red-50 cursor-pointer">
                          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                          </svg>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="sticky bottom-0 bg-white border-t border-gray-100 px-6 py-4 flex items-center justify-end gap-3">
              <button type="button" onClick={() => setMachineModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer">
                Annuler
              </button>
              <button type="button" onClick={saveMachine}
                className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer">
                {machineModal.id ? 'Modifier' : 'Ajouter'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmation enregistrement ── */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
          <div className="bg-white rounded-xl shadow-2xl max-w-md w-full mx-4 overflow-hidden">
            <div className="px-6 pt-6 pb-4 flex items-start gap-4">
              <div className="h-10 w-10 shrink-0 rounded-full bg-blue-50 flex items-center justify-center">
                <svg className="h-5 w-5 text-blue-600" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                </svg>
              </div>
              <div>
                <h3 className="text-lg font-semibold text-gray-900">
                  {isEdit ? 'Enregistrer les modifications ?' : 'Créer ce contrat ?'}
                </h3>
                <p className="text-sm text-gray-500 mt-1">
                  {isEdit
                    ? 'Les lignes et machines du contrat seront remplacées par le contenu actuel du formulaire.'
                    : 'Le contrat sera créé avec les informations saisies.'}
                </p>
              </div>
            </div>

            <div className="mx-6 mb-4 rounded-lg bg-gray-50 px-4 py-3 space-y-1.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Contrat</span>
                <span className="font-medium text-gray-900">{form.numero_contrat || 'Numéro auto'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Client</span>
                <span className="font-medium text-gray-900 truncate max-w-[200px]">{selectedClient?.raison_sociale || '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Lignes / machines</span>
                <span className="font-medium text-gray-900">{lignes.length} / {machines.length}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Total HT {form.periodicite.toLowerCase()}</span>
                <span className="font-semibold text-gray-900">{formatMoney(totaux.totalHT)}</span>
              </div>
            </div>

            <div className="border-t border-gray-100 px-6 py-4 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200 transition-colors cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {saving && <div className="h-4 w-4 rounded-full border-2 border-white/30 border-t-white animate-spin" />}
                {isEdit ? 'Confirmer et enregistrer' : 'Confirmer et créer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Toast ── */}
      {toast && (
        <div className={`fixed bottom-6 right-6 z-[60] flex items-center gap-3 rounded-2xl px-5 py-3.5 text-sm font-semibold shadow-xl transition-all ${toast.type === 'success' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'}`}>
          {toast.type === 'success' ? (
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
            </svg>
          ) : (
            <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z" />
            </svg>
          )}
          <span>{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-1 opacity-70 hover:opacity-100 transition cursor-pointer">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
