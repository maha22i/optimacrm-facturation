'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { ApiResponse, DevisDetail } from '@/lib/types';
import { formatDate, formatMontant, formatMontantLigne, devisStatutLabel } from '@/lib/utils';
import { Card, BackLink, StatusBadge, DownloadIcon, BRAND_LINK, BRAND_GRADIENT, BRAND_SHADOW } from '@/components/ui';

const CONDITIONS_PAIEMENT: Record<string, string> = {
  COMPTANT: 'Comptant',
  '15_JOURS': '15 jours',
  '30_JOURS': '30 jours',
  '45_JOURS_FIN_MOIS': '45 jours fin de mois',
  '60_JOURS': '60 jours',
};

const MODES_PAIEMENT: Record<string, string> = {
  VIREMENT: 'Virement',
  PRELEVEMENT_SEPA: 'Prélèvement SEPA',
  CHEQUE: 'Chèque',
  CARTE: 'Carte bancaire',
  ESPECES: 'Espèces',
};

export default function DevisDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [devis, setDevis] = useState<DevisDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    api.get<ApiResponse<DevisDetail>>(`/devis/${id}`)
      .then(res => setDevis(res.data))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  async function handleDownload() {
    if (!devis) return;
    setDownloading(true);
    try {
      await api.downloadPdf(`/devis/${id}/pdf`, `${devis.numero_devis}.pdf`);
    } catch { /* ignore */ }
    setDownloading(false);
  }

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 bg-gray-200 rounded w-48" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200/80 h-64" />
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-gray-200/80 h-40" />
            <div className="bg-white rounded-2xl border border-gray-200/80 h-52" />
          </div>
        </div>
      </div>
    );
  }

  if (!devis) {
    return (
      <div className="text-center py-16">
        <p className="text-gray-500">Devis introuvable</p>
        <Link href="/portal/devis" className={`text-sm mt-2 inline-block ${BRAND_LINK}`}>Retour aux devis</Link>
      </div>
    );
  }

  const remise = parseFloat(devis.montant_remise) || 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <BackLink href="/portal/devis" />
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-gray-900">{devis.numero_devis}</h1>
        <StatusBadge status={devis.statut} label={devisStatutLabel(devis.statut)} />
      </div>
      {devis.objet && <p className="-mt-3 text-sm text-gray-500">{devis.objet}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900">Détail du devis</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 text-left">
                    <th className="px-5 py-2.5 font-medium text-gray-500">Désignation</th>
                    <th className="px-5 py-2.5 font-medium text-gray-500 text-right">Qté</th>
                    <th className="px-5 py-2.5 font-medium text-gray-500 text-right">P.U. HT</th>
                    <th className="px-5 py-2.5 font-medium text-gray-500 text-right">Total HT</th>
                  </tr>
                </thead>
                <tbody>
                  {devis.lignes.map((l, i) => {
                    if (l.type === 'SAUT_DE_LIGNE') return null;
                    if (l.type === 'COMMENTAIRE') {
                      return (
                        <tr key={i} className="border-b border-gray-50 last:border-0">
                          <td colSpan={4} className="px-5 py-2.5 text-gray-500 italic whitespace-pre-line">
                            {l.designation || l.description_detaillee}
                          </td>
                        </tr>
                      );
                    }
                    if (l.type === 'SOUS_TOTAL') {
                      return (
                        <tr key={i} className="border-b border-gray-100 bg-gray-50/60">
                          <td colSpan={3} className="px-5 py-2.5 font-medium text-gray-700">{l.designation || 'Sous-total'}</td>
                          <td className="px-5 py-2.5 text-right font-semibold text-gray-900">{formatMontant(l.montant_ht)}</td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={i} className="border-b border-gray-50 last:border-0 align-top">
                        <td className="px-5 py-3 text-gray-900">
                          <div className="flex items-center gap-2">
                            <span>{l.designation}</span>
                            {l.est_optionnel && (
                              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500">Option</span>
                            )}
                          </div>
                          {l.description_detaillee && (
                            <p className="mt-1 text-xs text-gray-500 whitespace-pre-line">{l.description_detaillee}</p>
                          )}
                        </td>
                        <td className="px-5 py-3 text-right text-gray-600 whitespace-nowrap">
                          {parseFloat(l.quantite).toLocaleString('fr-FR')}{l.unite ? ` ${l.unite}` : ''}
                        </td>
                        <td className="px-5 py-3 text-right text-gray-600 whitespace-nowrap">{formatMontantLigne(l.prix_unitaire_ht)}</td>
                        <td className="px-5 py-3 text-right font-medium text-gray-900 whitespace-nowrap">{formatMontantLigne(l.montant_ht)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {devis.message_client && (
            <Card padded>
              <h2 className="font-semibold text-gray-900 mb-2">Message</h2>
              <p className="text-sm text-gray-600 whitespace-pre-line">{devis.message_client}</p>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card padded>
            <h2 className="font-semibold text-gray-900 mb-4">Informations</h2>
            <div className="space-y-3">
              <InfoRow label="Date" value={formatDate(devis.date_emission || devis.date_creation)} />
              <InfoRow label="Valable jusqu'au" value={formatDate(devis.date_validite)} />
              {devis.reference_client && <InfoRow label="Votre référence" value={devis.reference_client} />}
              <InfoRow label="Conditions de paiement" value={CONDITIONS_PAIEMENT[devis.conditions_paiement] || devis.conditions_paiement} />
              <InfoRow label="Mode de paiement" value={MODES_PAIEMENT[devis.mode_paiement] || devis.mode_paiement} />
              {devis.date_signature && <InfoRow label="Signé le" value={formatDate(devis.date_signature)} />}
            </div>
          </Card>

          <Card padded>
            <h2 className="font-semibold text-gray-900 mb-4">Totaux</h2>
            <div className="space-y-2">
              <TotalRow label="Total HT" value={formatMontant(devis.montant_ht)} />
              {remise > 0 && (
                <>
                  <TotalRow label="Remise" value={`- ${formatMontant(remise)}`} />
                  <TotalRow label="Total HT après remise" value={formatMontant(devis.montant_ht_apres_remise)} />
                </>
              )}
              <TotalRow label="TVA" value={formatMontant(devis.montant_tva)} />
              <div className="rounded-xl bg-[var(--brand-light)] px-3.5 py-3 mt-2">
                <TotalRow label="Total TTC" value={formatMontant(devis.montant_ttc)} bold />
              </div>
            </div>
          </Card>

          {devis.lien_signature && (
            <a
              href={devis.lien_signature}
              target="_blank"
              rel="noopener noreferrer"
              className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 text-white rounded-xl text-sm font-semibold hover:brightness-110 transition-all ${BRAND_GRADIENT} ${BRAND_SHADOW}`}
            >
              Signer le devis en ligne
            </a>
          )}

          <button
            onClick={handleDownload}
            disabled={downloading}
            className={devis.lien_signature
              ? 'w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 transition-all disabled:opacity-60'
              : `w-full flex items-center justify-center gap-2 px-4 py-2.5 text-white rounded-xl text-sm font-semibold hover:brightness-110 transition-all disabled:opacity-60 ${BRAND_GRADIENT} ${BRAND_SHADOW}`}
          >
            {downloading ? (
              <span className={`h-4 w-4 animate-spin rounded-full border-2 ${devis.lien_signature ? 'border-gray-300 border-t-gray-600' : 'border-white/40 border-t-white'}`} />
            ) : (
              <DownloadIcon className="w-4 h-4" />
            )}
            Télécharger le PDF
          </button>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-gray-900 font-medium text-right">{value || '—'}</span>
    </div>
  );
}

function TotalRow({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between text-sm ${bold ? 'font-semibold text-gray-900' : 'text-gray-600'}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
