'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import type { PaginatedResponse, Devis } from '@/lib/types';
import { formatDate, formatMontant, devisStatutLabel } from '@/lib/utils';
import { Card, PageHeader, SearchInput, Pagination, StatusBadge, EmptyState, TableSkeleton, DownloadIcon, RowLink, BRAND_LINK, BRAND_SPINNER } from '@/components/ui';

export default function DevisPage() {
  const [devis, setDevis] = useState<Devis[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '20' });
      if (search) params.set('search', search);
      const res = await api.get<PaginatedResponse<Devis>>(`/devis?${params}`);
      setDevis(res.data);
      setTotalPages(res.pagination.totalPages);
    } catch { /* ignore */ }
    setLoading(false);
  }, [page, search]);

  useEffect(() => { load(); }, [load]);

  async function handleDownload(id: number, numero: string) {
    setDownloadingId(id);
    try {
      await api.downloadPdf(`/devis/${id}/pdf`, `${numero}.pdf`);
    } catch { /* ignore */ }
    setDownloadingId(null);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Devis"
        description="Consultez, téléchargez et signez vos devis"
        icon={
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
          </svg>
        }
      />

      <Card>
        <div className="p-4 border-b border-gray-100">
          <SearchInput value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Rechercher par numéro ou objet..." />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left">
                <th className="px-5 py-3 font-medium text-gray-500">Numéro</th>
                <th className="px-5 py-3 font-medium text-gray-500">Objet</th>
                <th className="px-5 py-3 font-medium text-gray-500">Date</th>
                <th className="px-5 py-3 font-medium text-gray-500">Validité</th>
                <th className="px-5 py-3 font-medium text-gray-500 text-right">Total TTC</th>
                <th className="px-5 py-3 font-medium text-gray-500">Statut</th>
                <th className="px-5 py-3 font-medium text-gray-500 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <TableSkeleton cols={7} />
              ) : devis.length === 0 ? (
                <tr><td colSpan={7}><EmptyState title="Aucun devis" description="Vos devis apparaîtront ici." /></td></tr>
              ) : (
                devis.map(d => (
                  <RowLink key={d.id} href={`/portal/devis/${d.id}`} className="border-b border-gray-50 hover:bg-gray-50/60 transition-colors">
                    <td className="px-5 py-3.5">
                      <Link href={`/portal/devis/${d.id}`} className={`font-medium ${BRAND_LINK}`}>
                        {d.numero_devis}
                      </Link>
                    </td>
                    <td className="px-5 py-3.5 text-gray-600 max-w-xs truncate">{d.objet}</td>
                    <td className="px-5 py-3.5 text-gray-600">{formatDate(d.date_emission || d.date_creation)}</td>
                    <td className="px-5 py-3.5 text-gray-600">{formatDate(d.date_validite)}</td>
                    <td className="px-5 py-3.5 text-right font-medium text-gray-900">{formatMontant(d.montant_ttc)}</td>
                    <td className="px-5 py-3.5"><StatusBadge status={d.statut} label={devisStatutLabel(d.statut)} /></td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {d.lien_signature && (
                          <a
                            href={d.lien_signature}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`text-xs font-semibold px-2.5 py-1 rounded-lg hover:bg-[var(--brand-light)] ${BRAND_LINK}`}
                          >
                            Signer
                          </a>
                        )}
                        <button
                          onClick={() => handleDownload(d.id, d.numero_devis)}
                          disabled={downloadingId === d.id}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-[var(--brand-light)] hover:text-[var(--brand)] disabled:opacity-50"
                          title="Télécharger le PDF"
                        >
                          {downloadingId === d.id ? (
                            <span className={`h-4 w-4 animate-spin rounded-full border-2 ${BRAND_SPINNER}`} />
                          ) : (
                            <DownloadIcon className="w-5 h-5" />
                          )}
                        </button>
                      </div>
                    </td>
                  </RowLink>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination page={page} totalPages={totalPages} onChange={setPage} />
      </Card>
    </div>
  );
}
