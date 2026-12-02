// Vérifie que les lignes de contrat des copieurs (FORF1 / FORF2 / services)
// correspondent à leurs machines, selon genererLignesDepuisMachine.
//
//   node --env-file=.env scripts/verifier-lignes-copieur.js            # dry-run (défaut)
//   node --env-file=.env scripts/verifier-lignes-copieur.js --apply    # régénère les lignes auto
//
// --dry-run : lecture seule, liste les écarts machine / ligne.
// --apply   : aligne les lignes générées de chaque contrat en écart, contrat
//             par contrat (une transaction chacun). Les lignes manuelles et les
//             factures déjà émises ne sont jamais touchées.

import { pool, runWithTenantContext } from '../src/config/database.js';
import { synchroniserLignesMachines, planEstVide } from '../src/modules/contrats/lignesMachine.service.js';

const APPLY = process.argv.includes('--apply');
const CATEGORIES_FORFAIT = ['Forfait Copie N&B', 'Forfait Copie Couleur'];

const fr = n => (n === null || n === undefined ? '—' : Number(n).toLocaleString('fr-FR', { maximumFractionDigits: 10 }));
const valeur = l => (l ? `${fr(l.quantite)} × ${fr(l.prix_unitaire_ht)}` : '—');
const serie = m => m?.numero_serie || '(machine supprimée)'; 

function decrire(plan, lignes) {
  const ecarts = [];
  const rattachements = [];

  for (const { ligne, machine, attendue } of plan.maj) {
    ecarts.push(`  ${serie(machine)}  ${attendue.reference}  ${attendue.designation} : machine ${valeur(attendue)}  |  ligne ${valeur(ligne)}`);
  }
  for (const { ligne, machine, attendue, ecarts: champs } of plan.adoptees) {
    if (champs.length > 0) {
      ecarts.push(`  ${serie(machine)}  ${attendue.reference}  ${attendue.designation} : machine ${valeur(attendue)}  |  ligne ${valeur(ligne)}  (ligne importée non rattachée)`);
    } else {
      rattachements.push(`${attendue.reference} → ${serie(machine)}`);
    }
  }
  for (const { machine, attendue } of plan.creees) {
    ecarts.push(`  ${serie(machine)}  ${attendue.reference}  ${attendue.designation} : machine ${valeur(attendue)}  |  ligne absente`);
  }
  for (const { ligne, machine } of plan.supprimees) {
    ecarts.push(`  ${serie(machine)}  ${ligne.reference}  ${ligne.designation} : machine —  |  ligne ${valeur(ligne)}  (ligne en trop)`);
  }

  // Lignes de forfait saisies à la main : jamais modifiées, mais signalées car
  // elles doublonnent souvent les forfaits machine.
  const adoptees = new Set(plan.adoptees.map(a => a.ligne.id));
  const manuelles = lignes
    .filter(l => !l.est_auto && !adoptees.has(l.id) && CATEGORIES_FORFAIT.includes(l.categorie_ligne))
    .map(l => `  ligne manuelle « ${l.designation} » ${valeur(l)} : non modifiée, à vérifier`);

  return { ecarts, rattachements, manuelles };
}

async function main() {
  const { rows: contrats } = await pool.query(
    `SELECT id, numero_contrat, tenant_id FROM contrats
     WHERE type_contrat = 'Copieur' AND deleted_at IS NULL
     ORDER BY tenant_id, numero_contrat`,
  );

  console.log(`${APPLY ? 'APPLY' : 'DRY-RUN'} — ${contrats.length} contrat(s) copieur analysé(s)\n`);

  let enEcart = 0, aRattacher = 0, avecManuelles = 0, corriges = 0;

  for (const c of contrats) {
    const resultat = await runWithTenantContext(c.tenant_id, () =>
      synchroniserLignesMachines(c.id, { simulation: true }));
    if (!resultat) continue;

    const { ecarts, rattachements, manuelles } = decrire(resultat.plan, resultat.lignes);
    if (ecarts.length === 0 && rattachements.length === 0 && manuelles.length === 0) continue;

    if (ecarts.length > 0 || manuelles.length > 0) {
      console.log(`Contrat ${c.numero_contrat} (#${c.id})`);
      for (const l of [...ecarts, ...manuelles]) console.log(l);
      if (rattachements.length > 0) console.log(`  + rattachement sans écart : ${rattachements.join(', ')}`);
      console.log('');
    }
    if (ecarts.length > 0) enEcart++;
    else if (rattachements.length > 0) aRattacher++;
    if (manuelles.length > 0) avecManuelles++;

    if (APPLY && !planEstVide(resultat.plan)) {
      await runWithTenantContext(c.tenant_id, () => synchroniserLignesMachines(c.id));
      corriges++;
    }
  }

  console.log('Résumé');
  console.log(`  contrats avec écart machine / ligne     : ${enEcart}`);
  console.log(`  contrats à rattacher seulement (valeurs identiques, lignes d'import non liées) : ${aRattacher}`);
  console.log(`  contrats avec lignes de forfait manuelles (jamais modifiées) : ${avecManuelles}`);
  if (APPLY) console.log(`  contrats corrigés                       : ${corriges}`);
  else console.log('\nAucune écriture. Relancez avec --apply après validation.');
}

main()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(() => pool.end());
