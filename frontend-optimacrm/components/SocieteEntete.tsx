'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import type { ApiResponse, SocieteEntete as SocieteEnteteData } from '@/lib/types';

export function useSocieteEntete() {
  const [entete, setEntete] = useState<SocieteEnteteData | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .get<ApiResponse<SocieteEnteteData | null>>('/parametres/societe/entete')
      .then(res => { if (alive) setEntete(res.data); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return entete;
}

export default function SocieteEntete({ size = 'lg', detailed = false }: { size?: 'lg' | 'xl'; detailed?: boolean }) {
  const s = useSocieteEntete();
  const titleCls = size === 'xl' ? 'text-xl font-bold text-gray-900' : 'text-lg font-bold text-gray-900';

  if (!s) {
    return <div className="h-6 w-40 rounded bg-gray-100 animate-pulse" />;
  }

  const villeLigne = [s.code_postal, s.ville].filter(Boolean).join(' ');
  const villePays = [villeLigne, s.pays && s.pays !== 'France' ? s.pays : null].filter(Boolean).join(', ');

  return (
    <div>
      <h2 className={titleCls}>{s.raison_sociale || 'Raison sociale non renseignée'}</h2>
      {s.adresse_ligne1 && <p className="text-sm text-gray-500 mt-1">{s.adresse_ligne1}</p>}
      {s.adresse_ligne2 && <p className="text-sm text-gray-500">{s.adresse_ligne2}</p>}
      {villePays && <p className="text-sm text-gray-500">{villePays}</p>}
      {detailed && s.telephone && <p className="text-sm text-gray-500 mt-1">Tél : {s.telephone}</p>}
      {detailed && s.email_contact && <p className="text-sm text-gray-500">{s.email_contact}</p>}
    </div>
  );
}
