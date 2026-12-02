'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  pointerWithin,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core';
import { useAuth } from '@/lib/auth-context';
import { api } from '@/lib/api';
import type {
  ApiResponse, PaginatedResponse, User, PlanningCreneau, TicketPlanifiable, PrioriteTicket,
} from '@/lib/types';

// ─────────────────────────────────────────────────────────────────────────────
// Configuration de la grille horaire
// ─────────────────────────────────────────────────────────────────────────────

const HOUR_START = 6;   // première heure affichée
const HOUR_END = 22;    // dernière heure affichée (exclusive) → plage 6h–22h
const SLOT_MINUTES = 30;
const SLOT_HEIGHT = 26; // hauteur en px d'un créneau de 30 min
const SLOTS_PER_DAY = ((HOUR_END - HOUR_START) * 60) / SLOT_MINUTES;
const DEFAULT_DURATION_MIN = 60; // durée par défaut d'un ticket déposé
const BUSINESS_START = 8;
const BUSINESS_END = 19;
const LUNCH_START = 12;
const LUNCH_END = 14;

const PRIORITE_CONFIG: Record<PrioriteTicket, { label: string; bg: string; text: string; border: string; solid: string; ring: string; soft: string }> = {
  basse:   { label: 'Basse',   bg: 'bg-slate-100', text: 'text-slate-600',  border: 'border-l-slate-400',  solid: 'bg-slate-400', ring: 'ring-slate-200', soft: 'from-slate-50/80 to-white' },
  normale: { label: 'Normale', bg: 'bg-sky-50',    text: 'text-sky-700',    border: 'border-l-sky-500',    solid: 'bg-sky-500',   ring: 'ring-sky-100',  soft: 'from-sky-50/70 to-white' },
  haute:   { label: 'Haute',   bg: 'bg-amber-50',  text: 'text-amber-800',  border: 'border-l-amber-500',  solid: 'bg-amber-500', ring: 'ring-amber-100', soft: 'from-amber-50/80 to-white' },
  urgente: { label: 'Urgente', bg: 'bg-rose-50',   text: 'text-rose-700',   border: 'border-l-rose-500',   solid: 'bg-rose-500',  ring: 'ring-rose-100', soft: 'from-rose-50/80 to-white' },
};

const PRIORITE_ORDER: PrioriteTicket[] = ['urgente', 'haute', 'normale', 'basse'];

const STATUT_CONFIG: Record<string, { label: string; bg: string; text: string; dot: string }> = {
  nouveau:    { label: 'Nouveau',    bg: 'bg-blue-50',    text: 'text-blue-700',    dot: 'bg-blue-500' },
  assigne:    { label: 'Assigné',    bg: 'bg-indigo-50',  text: 'text-indigo-700',  dot: 'bg-indigo-500' },
  en_cours:   { label: 'En cours',   bg: 'bg-yellow-50',  text: 'text-yellow-700',  dot: 'bg-yellow-500' },
  en_attente: { label: 'En attente', bg: 'bg-orange-50',  text: 'text-orange-700',  dot: 'bg-orange-500' },
  resolu:     { label: 'Résolu',     bg: 'bg-emerald-50', text: 'text-emerald-700', dot: 'bg-emerald-500' },
  cloture:    { label: 'Clôturé',    bg: 'bg-gray-100',   text: 'text-gray-600',    dot: 'bg-gray-400' },
};

// ─────────────────────────────────────────────────────────────────────────────
// Helpers dates : les créneaux sont stockés en UTC (ISO 8601) côté serveur ;
// l'affichage et la grille utilisent l'heure locale du navigateur.
// ─────────────────────────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalDateStr = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function startOfWeek(d: Date): Date {
  const r = new Date(d);
  r.setDate(r.getDate() - ((r.getDay() + 6) % 7)); // lundi
  r.setHours(0, 0, 0, 0);
  return r;
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

/** Date UTC ISO correspondant à un slot de la grille (jour local + index de slot). */
function slotToIso(dateStr: string, slotIndex: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const minutes = HOUR_START * 60 + slotIndex * SLOT_MINUTES;
  return new Date(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, 0, 0).toISOString();
}

/** Minutes écoulées depuis HOUR_START pour une date UTC ISO, dans le jour local donné. */
function minutesFromDayStart(iso: string, dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayStart = new Date(y, m - 1, d, HOUR_START, 0, 0, 0);
  return (new Date(iso).getTime() - dayStart.getTime()) / 60000;
}

function formatHeure(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const JOURS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

// ─────────────────────────────────────────────────────────────────────────────
// Types internes drag & drop
// ─────────────────────────────────────────────────────────────────────────────

type DragData =
  | { type: 'ticket'; ticket: TicketPlanifiable }
  | { type: 'creneau'; creneau: PlanningCreneau };

/** Une colonne de la grille = un jour + un technicien. */
interface GridColumn {
  key: string;
  dateStr: string;
  technicienId: string;
  header: string;
  subHeader?: string;
  isToday: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// Carte ticket draggable (liste latérale)
// ─────────────────────────────────────────────────────────────────────────────

function TicketCard({ ticket, dragging = false }: { ticket: TicketPlanifiable; dragging?: boolean }) {
  const prio = PRIORITE_CONFIG[ticket.priorite] || PRIORITE_CONFIG.normale;
  const statut = STATUT_CONFIG[ticket.statut];
  const techLabel = ticket.technicien_id
    ? `${ticket.technicien_prenom || ''} ${ticket.technicien_nom_famille?.[0] ? `${ticket.technicien_nom_famille[0]}.` : ''}`.trim()
    : null;

  return (
    <div
      className={`group relative overflow-hidden rounded-xl border border-gray-200/80 bg-gradient-to-br ${prio.soft} p-3.5 transition-all duration-150 ${
        dragging
          ? 'scale-[1.02] shadow-xl shadow-slate-900/10 ring-2 ring-blue-500/20'
          : 'shadow-sm hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md'
      }`}
    >
      <span className={`absolute inset-y-2 left-0 w-1 rounded-full ${prio.solid}`} />

      <div className="flex items-start gap-2.5 pl-1.5">
        <span className="mt-0.5 flex h-7 w-4 shrink-0 items-center justify-center text-gray-300 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden>
          <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="5" cy="4" r="1.2" /><circle cx="11" cy="4" r="1.2" />
            <circle cx="5" cy="8" r="1.2" /><circle cx="11" cy="8" r="1.2" />
            <circle cx="5" cy="12" r="1.2" /><circle cx="11" cy="12" r="1.2" />
          </svg>
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-semibold tracking-wide text-gray-400">{ticket.numero}</span>
            <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${prio.bg} ${prio.text} ${ticket.priorite === 'urgente' ? 'ring-1 ring-rose-200' : ''}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${prio.solid}`} />
              {prio.label}
            </span>
          </div>

          <p className="mt-1.5 text-[13px] font-semibold leading-snug text-gray-900 line-clamp-2">{ticket.sujet}</p>

          <div className="mt-2.5 flex items-center gap-2 border-t border-gray-100/80 pt-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <svg className="h-3 w-3 shrink-0 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 21h19.5m-18-18v18m10.5-18v18m6-13.5V21M6.75 6.75h.75m-.75 3h.75m-.75 3h.75m3-6h.75m-.75 3h.75m-.75 3h.75M6.75 21v-3.375c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21M3 3h12" />
              </svg>
              <span className="truncate text-[11px] font-medium text-gray-500">{ticket.client_nom || 'Sans client'}</span>
            </div>
            {statut && (
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${statut.bg} ${statut.text}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${statut.dot}`} />
                {statut.label}
              </span>
            )}
          </div>

          <div className="mt-1.5 flex items-center gap-1.5 text-[10px] text-gray-400">
            {techLabel ? (
              <>
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-100 text-[9px] font-bold text-indigo-700">
                  {(ticket.technicien_prenom?.[0] || 'T').toUpperCase()}
                </span>
                <span className="font-medium text-indigo-600">{techLabel}</span>
              </>
            ) : (
              <span className="italic">Non assigné · glisser pour planifier</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function DraggableTicket({ ticket }: { ticket: TicketPlanifiable }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `ticket-${ticket.id}`,
    data: { type: 'ticket', ticket } satisfies DragData,
  });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} className={`cursor-grab active:cursor-grabbing touch-none ${isDragging ? 'opacity-25' : ''}`}>
      <TicketCard ticket={ticket} />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Bloc créneau (draggable + redimensionnable + cliquable)
// ─────────────────────────────────────────────────────────────────────────────

function CreneauBlock({
  creneau, dateStr, canEdit, canDelete, suppressClickRef, onResizeEnd, onDelete, onOpen, compact,
}: {
  creneau: PlanningCreneau;
  dateStr: string;
  canEdit: boolean;
  canDelete: boolean;
  suppressClickRef: React.MutableRefObject<boolean>;
  onResizeEnd: (creneau: PlanningCreneau, newFinIso: string) => void;
  onDelete: (creneau: PlanningCreneau) => void;
  onOpen: (creneau: PlanningCreneau) => void;
  compact: boolean;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `creneau-${creneau.id}`,
    data: { type: 'creneau', creneau } satisfies DragData,
    disabled: !canEdit,
  });

  const [resizeDeltaPx, setResizeDeltaPx] = useState<number | null>(null);

  const startMin = minutesFromDayStart(creneau.date_debut, dateStr);
  const endMin = minutesFromDayStart(creneau.date_fin, dateStr);
  const clampedStart = Math.max(0, startMin);
  const clampedEnd = Math.min(SLOTS_PER_DAY * SLOT_MINUTES, endMin);
  if (clampedEnd <= 0 || clampedStart >= SLOTS_PER_DAY * SLOT_MINUTES) return null;

  const top = (clampedStart / SLOT_MINUTES) * SLOT_HEIGHT;
  const baseHeight = ((clampedEnd - clampedStart) / SLOT_MINUTES) * SLOT_HEIGHT;
  const height = Math.max(SLOT_HEIGHT, baseHeight + (resizeDeltaPx ?? 0));

  const prio = PRIORITE_CONFIG[creneau.ticket_priorite] || PRIORITE_CONFIG.normale;
  const statut = STATUT_CONFIG[creneau.ticket_statut] || STATUT_CONFIG.nouveau;
  const termine = creneau.statut_creneau === 'termine';

  const handleResizeStart = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const startY = e.clientY;
    let delta = 0;

    const onMove = (ev: PointerEvent) => {
      delta = ev.clientY - startY;
      setResizeDeltaPx(delta);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setResizeDeltaPx(null);
      const deltaMinutes = Math.round(delta / SLOT_HEIGHT) * SLOT_MINUTES;
      if (deltaMinutes !== 0) {
        const debut = new Date(creneau.date_debut).getTime();
        const fin = new Date(creneau.date_fin).getTime() + deltaMinutes * 60000;
        const newFin = Math.max(debut + SLOT_MINUTES * 60000, fin);
        onResizeEnd(creneau, new Date(newFin).toISOString());
      }
      suppressClickRef.current = true;
      setTimeout(() => { suppressClickRef.current = false; }, 0);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <div
      ref={setNodeRef}
      style={{ top, height }}
      className={`group absolute left-0.5 right-0.5 z-10 ${isDragging ? 'opacity-30' : ''}`}
    >
      <div
        {...listeners}
        {...attributes}
        onClick={() => { if (!suppressClickRef.current) onOpen(creneau); }}
        className={`relative flex h-full flex-col overflow-hidden rounded-lg border border-l-[3px] ${prio.border} ${
          termine ? 'border-slate-100 bg-slate-50/90 opacity-70' : `border-slate-200/80 bg-gradient-to-br ${prio.soft}`
        } px-1.5 py-1 text-left shadow-sm ring-1 ring-black/[0.03] transition-shadow hover:shadow-md ${canEdit ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} touch-none`}
        title={`${creneau.ticket_numero} — ${creneau.ticket_sujet}\n${formatHeure(creneau.date_debut)} → ${formatHeure(creneau.date_fin)}`}
      >
        <div className="flex items-center gap-1">
          <span className={`h-1.5 w-1.5 flex-shrink-0 rounded-full ${statut.dot}`} />
          <span className="truncate text-[10px] font-bold text-slate-700">{creneau.ticket_numero}</span>
          <span className="ml-auto text-[9px] font-medium tabular-nums text-slate-400 whitespace-nowrap">
            {formatHeure(creneau.date_debut)}–{formatHeure(creneau.date_fin)}
          </span>
        </div>
        {height >= SLOT_HEIGHT * 1.5 && (
          <p className={`text-[11px] font-semibold leading-tight text-slate-800 ${termine ? 'line-through' : ''} ${height >= SLOT_HEIGHT * 3 ? 'line-clamp-2' : 'truncate'}`}>
            {creneau.ticket_sujet}
          </p>
        )}
        {height >= SLOT_HEIGHT * 2.5 && (
          <div className="mt-auto flex items-center justify-between gap-1">
            <span className="truncate text-[10px] text-slate-500">{creneau.client_nom || '—'}</span>
            {!compact && (
              <span className={`inline-flex items-center rounded-full px-1.5 py-px text-[9px] font-semibold ${statut.bg} ${statut.text}`}>
                {statut.label}
              </span>
            )}
          </div>
        )}
        {canEdit && canDelete && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onDelete(creneau); }}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute right-0.5 top-0.5 hidden h-4 w-4 items-center justify-center rounded-full bg-white/90 text-[10px] text-slate-500 shadow-sm hover:bg-rose-50 hover:text-rose-600 group-hover:flex"
            title="Retirer du planning"
          >
            ✕
          </button>
        )}
      </div>
      {canEdit && (
        <div
          onPointerDown={handleResizeStart}
          className="absolute -bottom-0.5 left-1/2 h-2.5 w-8 -translate-x-1/2 cursor-ns-resize rounded-full opacity-0 transition-opacity hover:opacity-100 group-hover:opacity-100"
          title="Modifier la durée"
        >
          <div className="mx-auto mt-1 h-1 w-6 rounded-full bg-blue-400" />
        </div>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Cellule droppable de la grille
// ─────────────────────────────────────────────────────────────────────────────

function slotHour(slotIndex: number) {
  return HOUR_START + Math.floor((slotIndex * SLOT_MINUTES) / 60);
}

function DroppableCell({ column, slotIndex }: { column: GridColumn; slotIndex: number }) {
  const { isOver, setNodeRef } = useDroppable({
    id: `cell|${column.technicienId}|${column.dateStr}|${slotIndex}`,
  });
  const hour = slotHour(slotIndex);
  const isHourStart = slotIndex % 2 === 0;
  const isLunch = hour >= LUNCH_START && hour < LUNCH_END;
  const isOffHours = hour < BUSINESS_START || hour >= BUSINESS_END;
  return (
    <div
      ref={setNodeRef}
      style={{ height: SLOT_HEIGHT }}
      className={`border-b transition-colors ${
        isHourStart ? 'border-slate-200/80' : 'border-slate-100/60'
      } ${
        isOver ? 'bg-blue-200/60 ring-1 ring-inset ring-blue-400/40'
          : isLunch ? 'bg-amber-50/40'
          : isOffHours ? 'bg-slate-50/80'
          : column.isToday ? 'bg-sky-50/20'
          : 'bg-white'
      }`}
    />
  );
}

/** Ligne « maintenant » sur la colonne du jour. */
function NowLine({ dateStr }: { dateStr: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, []);
  if (toLocalDateStr(now) !== dateStr) return null;
  const minutes = now.getHours() * 60 + now.getMinutes() - HOUR_START * 60;
  if (minutes < 0 || minutes > (HOUR_END - HOUR_START) * 60) return null;
  const top = (minutes / SLOT_MINUTES) * SLOT_HEIGHT;
  return (
    <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top }}>
      <div className="relative border-t-2 border-rose-500">
        <span className="absolute -left-1.5 -top-[5px] h-2.5 w-2.5 rounded-full bg-rose-500 shadow-sm ring-2 ring-white" />
        <span className="absolute -top-2.5 left-2 rounded bg-rose-500 px-1 py-px text-[9px] font-bold text-white">
          {pad(now.getHours())}:{pad(now.getMinutes())}
        </span>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Page Planning
// ─────────────────────────────────────────────────────────────────────────────

export default function PlanningPage() {
  const router = useRouter();
  const { user, hasPermission } = useAuth();
  const isTechnicien = user?.role === 'technicien';
  const isManager = ['admin', 'admin_technique'].includes(user?.role || '');

  const [view, setView] = useState<'jour' | 'semaine'>('semaine');
  const [currentDate, setCurrentDate] = useState(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; });
  const [techniciens, setTechniciens] = useState<User[]>([]);
  const [selectedTechId, setSelectedTechId] = useState<string>('');
  const [creneaux, setCreneaux] = useState<PlanningCreneau[]>([]);
  const [ticketsDispo, setTicketsDispo] = useState<TicketPlanifiable[]>([]);
  const [ticketSearch, setTicketSearch] = useState('');
  const [prioFilter, setPrioFilter] = useState<PrioriteTicket | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [activeDrag, setActiveDrag] = useState<DragData | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const suppressClickRef = useRef(false);
  const gridScrollRef = useRef<HTMLDivElement>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Positionne la grille sur l'heure courante (ou 8h) au chargement.
  useEffect(() => {
    const el = gridScrollRef.current;
    if (!el) return;
    const now = new Date();
    const targetHour = Math.min(Math.max(now.getHours(), BUSINESS_START), BUSINESS_END - 1);
    const minutes = (targetHour - HOUR_START) * 60 - 30;
    el.scrollTop = Math.max(0, (minutes / SLOT_MINUTES) * SLOT_HEIGHT);
  }, [view, currentDate, selectedTechId]);

  // ── Plage visible ──────────────────────────────────────────────────────────
  const rangeStart = useMemo(
    () => (view === 'semaine' ? startOfWeek(currentDate) : currentDate),
    [view, currentDate],
  );
  const rangeDays = view === 'semaine' ? 7 : 1;
  const rangeEnd = useMemo(() => addDays(rangeStart, rangeDays), [rangeStart, rangeDays]);

  // ── Chargement des données ─────────────────────────────────────────────────
  const fetchTechniciens = useCallback(async () => {
    if (!isManager) return;
    try {
      // Pagination : ne pas se limiter à la 1re page (défaut 20).
      const all: User[] = [];
      for (let page = 1; ; page++) {
        const res = await api.get<PaginatedResponse<User>>(`/auth/users?role=technicien&limit=100&page=${page}`);
        const chunk = Array.isArray(res.data) ? res.data : [];
        all.push(...chunk);
        if (page >= (res.pagination?.totalPages || 1)) break;
      }
      const techs = all.filter(u => u.role === 'technicien' && u.is_active);
      setTechniciens(techs);
      setSelectedTechId(prev => (prev && techs.some(t => t.id === prev) ? prev : (techs[0]?.id || '')));
    } catch { /* ignore */ }
  }, [isManager]);

  const fetchCreneaux = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        date_debut: rangeStart.toISOString(),
        date_fin: rangeEnd.toISOString(),
      });
      const res = await api.get<ApiResponse<PlanningCreneau[]>>(`/planning?${params}`);
      setCreneaux(Array.isArray(res.data) ? res.data : []);
    } catch {
      setToast({ message: 'Erreur lors du chargement du planning', type: 'error' });
    }
  }, [rangeStart, rangeEnd]);

  const fetchTicketsDispo = useCallback(async () => {
    try {
      const res = await api.get<ApiResponse<TicketPlanifiable[]>>('/planning/tickets-disponibles');
      setTicketsDispo(Array.isArray(res.data) ? res.data : []);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    void (async () => {
      await fetchTechniciens();
    })();
  }, [fetchTechniciens]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await Promise.all([fetchCreneaux(), fetchTicketsDispo()]);
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [fetchCreneaux, fetchTicketsDispo]);

  const refresh = useCallback(() => {
    fetchCreneaux();
    fetchTicketsDispo();
  }, [fetchCreneaux, fetchTicketsDispo]);

  // ── Colonnes de la grille ──────────────────────────────────────────────────
  const columns: GridColumn[] = useMemo(() => {
    const todayStr = toLocalDateStr(new Date());

    // Vue jour manager avec techniciens : une colonne par technicien sur la journée.
    if (isManager && view === 'jour' && techniciens.length > 0) {
      const dateStr = toLocalDateStr(currentDate);
      return techniciens.map(t => ({
        key: `${dateStr}-${t.id}`,
        dateStr,
        technicienId: t.id,
        header: `${t.first_name} ${t.last_name}`,
        isToday: dateStr === todayStr,
      }));
    }

    // Vue semaine, vue jour technicien, ou jour manager sans technicien :
    // une colonne par jour (la grille journalière reste toujours visible).
    const techId = isManager ? selectedTechId : (user?.id || '');
    return Array.from({ length: rangeDays }, (_, i) => {
      const d = addDays(rangeStart, i);
      const dateStr = toLocalDateStr(d);
      return {
        key: dateStr,
        dateStr,
        technicienId: techId,
        header: `${JOURS[(d.getDay() + 6) % 7]} ${d.getDate()}`,
        subHeader: MOIS[d.getMonth()],
        isToday: dateStr === todayStr,
      };
    });
  }, [isManager, view, currentDate, techniciens, selectedTechId, user?.id, rangeStart, rangeDays]);

  const creneauxForColumn = useCallback((col: GridColumn) => {
    const [y, m, d] = col.dateStr.split('-').map(Number);
    const dayStart = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    const dayEnd = dayStart + 24 * 3600000;
    return creneaux.filter(c =>
      c.technicien_id === col.technicienId &&
      c.statut_creneau !== 'annule' &&
      new Date(c.date_debut).getTime() < dayEnd &&
      new Date(c.date_fin).getTime() > dayStart,
    );
  }, [creneaux]);

  // ── Actions API ────────────────────────────────────────────────────────────
  const apiErrorMessage = (err: unknown) =>
    (err instanceof Error && err.message) ? err.message : 'Une erreur est survenue';

  const placeTicket = async (ticket: TicketPlanifiable, technicienId: string, debutIso: string) => {
    try {
      const fin = new Date(new Date(debutIso).getTime() + DEFAULT_DURATION_MIN * 60000).toISOString();
      await api.post('/planning', {
        ticket_id: ticket.id,
        technicien_id: technicienId,
        date_debut: debutIso,
        date_fin: fin,
      });
      setToast({ message: `Ticket ${ticket.numero} planifié`, type: 'success' });
      refresh();
    } catch (err) {
      setToast({ message: apiErrorMessage(err), type: 'error' });
    }
  };

  const moveCreneau = async (creneau: PlanningCreneau, technicienId: string, debutIso: string) => {
    const duree = new Date(creneau.date_fin).getTime() - new Date(creneau.date_debut).getTime();
    const finIso = new Date(new Date(debutIso).getTime() + duree).toISOString();
    // Mise à jour optimiste pour éviter le "saut" visuel
    setCreneaux(prev => prev.map(c =>
      c.id === creneau.id ? { ...c, technicien_id: technicienId, date_debut: debutIso, date_fin: finIso } : c,
    ));
    try {
      await api.put(`/planning/${creneau.id}`, {
        technicien_id: technicienId,
        date_debut: debutIso,
        date_fin: finIso,
      });
      fetchCreneaux();
    } catch (err) {
      setToast({ message: apiErrorMessage(err), type: 'error' });
      fetchCreneaux();
    }
  };

  const resizeCreneau = async (creneau: PlanningCreneau, newFinIso: string) => {
    setCreneaux(prev => prev.map(c => (c.id === creneau.id ? { ...c, date_fin: newFinIso } : c)));
    try {
      await api.put(`/planning/${creneau.id}`, { date_fin: newFinIso });
      fetchCreneaux();
    } catch (err) {
      setToast({ message: apiErrorMessage(err), type: 'error' });
      fetchCreneaux();
    }
  };

  const deleteCreneau = async (creneau: PlanningCreneau) => {
    try {
      await api.delete(`/planning/${creneau.id}`);
      setToast({ message: `Créneau du ticket ${creneau.ticket_numero} retiré`, type: 'success' });
      refresh();
    } catch (err) {
      setToast({ message: apiErrorMessage(err), type: 'error' });
    }
  };

  // ── Drag & drop ────────────────────────────────────────────────────────────
  const handleDragStart = (e: DragStartEvent) => {
    setActiveDrag((e.active.data.current as DragData) || null);
  };

  const handleDragEnd = (e: DragEndEvent) => {
    const data = e.active.data.current as DragData | undefined;
    setActiveDrag(null);
    suppressClickRef.current = true;
    setTimeout(() => { suppressClickRef.current = false; }, 0);

    if (!data || !e.over) return;
    const overId = String(e.over.id);
    if (!overId.startsWith('cell|')) return;

    const [, technicienId, dateStr, slotStr] = overId.split('|');
    if (!technicienId) {
      setToast({ message: 'Créez un technicien avant de planifier un créneau', type: 'error' });
      return;
    }
    const debutIso = slotToIso(dateStr, parseInt(slotStr));

    if (data.type === 'ticket') {
      placeTicket(data.ticket, technicienId, debutIso);
    } else {
      moveCreneau(data.creneau, technicienId, debutIso);
    }
  };

  // ── Navigation dates ───────────────────────────────────────────────────────
  const navigate = (dir: -1 | 1) => {
    setCurrentDate(d => addDays(d, dir * (view === 'semaine' ? 7 : 1)));
  };

  const rangeLabel = useMemo(() => {
    if (view === 'jour') {
      return `${JOURS[(currentDate.getDay() + 6) % 7]} ${currentDate.getDate()} ${MOIS[currentDate.getMonth()]} ${currentDate.getFullYear()}`;
    }
    const end = addDays(rangeStart, 6);
    if (rangeStart.getMonth() === end.getMonth()) {
      return `${rangeStart.getDate()} – ${end.getDate()} ${MOIS[end.getMonth()]} ${end.getFullYear()}`;
    }
    return `${rangeStart.getDate()} ${MOIS[rangeStart.getMonth()]} – ${end.getDate()} ${MOIS[end.getMonth()]} ${end.getFullYear()}`;
  }, [view, currentDate, rangeStart]);

  const canDeleteCreneau = hasPermission('tickets_delete');

  const canEditCreneau = useCallback((c: PlanningCreneau) => {
    if (isManager) return true;
    return c.technicien_id === user?.id;
  }, [isManager, user?.id]);

  const compactColumns = columns.length > 5;

  const ticketsFiltres = useMemo(() => {
    const term = ticketSearch.trim().toLowerCase();
    return [...ticketsDispo]
      .filter(t => {
        if (prioFilter !== 'all' && t.priorite !== prioFilter) return false;
        if (!term) return true;
        return (
          t.numero.toLowerCase().includes(term)
          || t.sujet.toLowerCase().includes(term)
          || (t.client_nom || '').toLowerCase().includes(term)
        );
      })
      .sort((a, b) => PRIORITE_ORDER.indexOf(a.priorite) - PRIORITE_ORDER.indexOf(b.priorite));
  }, [ticketsDispo, ticketSearch, prioFilter]);

  const countsParPrio = useMemo(() => {
    const counts = Object.fromEntries(PRIORITE_ORDER.map(p => [p, 0])) as Record<PrioriteTicket, number>;
    for (const t of ticketsDispo) counts[t.priorite] = (counts[t.priorite] || 0) + 1;
    return counts;
  }, [ticketsDispo]);

  // ── Rendu ──────────────────────────────────────────────────────────────────
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
    >
      <div className="flex h-[calc(100dvh-8.5rem)] flex-col gap-3 overflow-hidden">
        {/* En-tête */}
        <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-gray-900">Planning des techniciens</h1>
            <p className="text-[13px] text-gray-500">
              {isTechnicien
                ? 'Vos interventions — glissez un ticket sur votre planning pour le prendre.'
                : 'Glissez les tickets sur le planning · plage 6h–22h'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isManager && (view === 'semaine' || techniciens.length === 0) && (
              <select
                value={selectedTechId}
                onChange={(e) => setSelectedTechId(e.target.value)}
                className="rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-[13px] font-medium text-gray-700 shadow-sm focus:border-blue-400 focus:outline-none"
              >
                {techniciens.length === 0 && <option value="">Aucun technicien</option>}
                {techniciens.map(t => (
                  <option key={t.id} value={t.id}>{t.first_name} {t.last_name}</option>
                ))}
              </select>
            )}

            <div className="flex items-center rounded-xl border border-gray-200 bg-white p-0.5 shadow-sm">
              {(['jour', 'semaine'] as const).map(v => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
                    view === v ? 'bg-slate-900 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {v === 'jour' ? 'Jour' : 'Semaine'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-gray-200 bg-white p-0.5 shadow-sm">
              <button
                onClick={() => navigate(-1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-50"
                title="Précédent"
              >
                ‹
              </button>
              <button
                onClick={() => { const d = new Date(); d.setHours(0, 0, 0, 0); setCurrentDate(d); }}
                className="rounded-lg px-3 py-1.5 text-[13px] font-medium text-gray-700 hover:bg-gray-50"
              >
                Aujourd&apos;hui
              </button>
              <button
                onClick={() => navigate(1)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-50"
                title="Suivant"
              >
                ›
              </button>
            </div>

            <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-[13px] font-semibold capitalize text-slate-800">{rangeLabel}</span>
          </div>
        </div>

        {isManager && techniciens.length === 0 && (
          <div className="flex flex-shrink-0 items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900">
            <svg className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
            </svg>
            <p>
              Aucun technicien actif. La grille du jour s&apos;affiche quand même, mais pour assigner des créneaux créez un compte
              {' '}<a href="/dashboard/users" className="font-semibold underline hover:text-amber-950">technicien</a>.
            </p>
          </div>
        )}

        <div className="flex min-h-0 flex-1 gap-3">
          {/* Liste latérale : tickets à planifier */}
          <aside className="flex w-72 min-h-0 flex-shrink-0 flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm lg:w-80">
            <div className="border-b border-gray-100 bg-gradient-to-b from-slate-50/80 to-white px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[13px] font-bold tracking-tight text-gray-900">
                    {isTechnicien ? 'Tickets disponibles' : 'À planifier'}
                  </h2>
                  <p className="mt-0.5 text-[11px] text-gray-500">Glissez une carte sur le planning</p>
                </div>
                <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-slate-900 px-2 text-[11px] font-bold text-white">
                  {ticketsDispo.length}
                </span>
              </div>

              <div className="relative mt-3">
                <svg className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
                </svg>
                <input
                  type="search"
                  value={ticketSearch}
                  onChange={e => setTicketSearch(e.target.value)}
                  placeholder="Rechercher un ticket…"
                  className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-8 pr-3 text-[12px] text-gray-800 outline-none placeholder:text-gray-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/10"
                />
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setPrioFilter('all')}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                    prioFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50'
                  }`}
                >
                  Tous
                </button>
                {PRIORITE_ORDER.map(p => {
                  const cfg = PRIORITE_CONFIG[p];
                  const count = countsParPrio[p];
                  if (!count) return null;
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPrioFilter(prioFilter === p ? 'all' : p)}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold transition-colors ${
                        prioFilter === p ? `${cfg.bg} ${cfg.text} ring-1 ${cfg.ring}` : 'bg-white text-gray-600 ring-1 ring-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${cfg.solid}`} />
                      {cfg.label}
                      <span className="opacity-70">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto bg-slate-50/40 p-3">
              {loading && ticketsDispo.length === 0 ? (
                <div className="space-y-2.5">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-[88px] animate-pulse rounded-xl bg-white ring-1 ring-gray-100" />
                  ))}
                </div>
              ) : ticketsDispo.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-4 py-12 text-center">
                  <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                    </svg>
                  </div>
                  <p className="text-[13px] font-semibold text-gray-800">Rien à planifier</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-gray-500">Tous les tickets ouverts sont déjà placés sur le planning.</p>
                </div>
              ) : ticketsFiltres.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <p className="text-[13px] font-medium text-gray-700">Aucun résultat</p>
                  <p className="mt-1 text-[11px] text-gray-500">Modifiez la recherche ou le filtre de priorité.</p>
                </div>
              ) : (
                ticketsFiltres.map(t => <DraggableTicket key={t.id} ticket={t} />)
              )}
            </div>
          </aside>

          {/* Grille planning */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm">
            {columns.length === 0 ? (
              <div className="flex flex-1 items-center justify-center p-8 text-[13px] text-gray-400">
                Aucune donnée à afficher
              </div>
            ) : (
              <div ref={gridScrollRef} className="min-h-0 flex-1 overflow-auto">
                <div className="min-w-fit">
                  {/* En-têtes de colonnes */}
                  <div className="sticky top-0 z-30 flex border-b border-slate-200 bg-white/95 backdrop-blur-sm">
                    <div className="flex w-16 flex-shrink-0 items-end justify-center border-r border-slate-100 pb-2">
                      <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Heure</span>
                    </div>
                    {columns.map(col => {
                      const dayNum = Number(col.dateStr.split('-')[2]);
                      const jourLabel = col.header.split(' ')[0]; // "Lun" en vue semaine
                      return (
                        <div
                          key={col.key}
                          className={`flex flex-1 flex-col items-center justify-center gap-0.5 border-r border-slate-100 px-2 py-2.5 ${
                            col.isToday ? 'bg-sky-50' : 'bg-white'
                          }`}
                          style={{ minWidth: compactColumns ? 120 : 150 }}
                        >
                          {col.subHeader ? (
                            <>
                              <p className={`text-[10px] font-semibold uppercase tracking-wide ${col.isToday ? 'text-sky-600' : 'text-slate-400'}`}>
                                {jourLabel}
                              </p>
                              <span className={`flex h-8 w-8 items-center justify-center rounded-full text-[14px] font-bold ${
                                col.isToday
                                  ? 'bg-sky-600 text-white shadow-sm shadow-sky-600/30'
                                  : 'bg-slate-100 text-slate-800'
                              }`}>
                                {dayNum}
                              </span>
                            </>
                          ) : (
                            <>
                              <div className={`flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-bold ${
                                col.isToday ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700'
                              }`}>
                                {(col.header.split(' ')[0]?.[0] || '?').toUpperCase()}
                              </div>
                              <p className={`truncate text-[12px] font-semibold ${col.isToday ? 'text-sky-700' : 'text-slate-800'}`}>
                                {col.header}
                              </p>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Corps de la grille */}
                  <div className="flex">
                    {/* Gouttière des heures */}
                    <div className="w-16 flex-shrink-0 border-r border-slate-100 bg-slate-50/50">
                      {Array.from({ length: SLOTS_PER_DAY }, (_, i) => {
                        const hour = slotHour(i);
                        const isHourStart = i % 2 === 0;
                        const isOff = hour < BUSINESS_START || hour >= BUSINESS_END;
                        return (
                          <div key={i} style={{ height: SLOT_HEIGHT }} className="relative">
                            {isHourStart && (
                              <span className={`absolute -top-2.5 right-2.5 text-[11px] font-semibold tabular-nums ${
                                isOff ? 'text-slate-300' : 'text-slate-500'
                              }`}>
                                {pad(hour)}:00
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Colonnes */}
                    {columns.map(col => (
                      <div
                        key={col.key}
                        className="relative flex-1 border-r border-slate-100"
                        style={{ minWidth: compactColumns ? 120 : 150 }}
                      >
                        {Array.from({ length: SLOTS_PER_DAY }, (_, i) => (
                          <DroppableCell key={i} column={col} slotIndex={i} />
                        ))}
                        <NowLine dateStr={col.dateStr} />
                        {creneauxForColumn(col).map(c => (
                          <CreneauBlock
                            key={c.id}
                            creneau={c}
                            dateStr={col.dateStr}
                            canEdit={canEditCreneau(c)}
                            canDelete={canDeleteCreneau}
                            suppressClickRef={suppressClickRef}
                            onResizeEnd={resizeCreneau}
                            onDelete={deleteCreneau}
                            onOpen={(cr) => router.push(`/dashboard/tickets/${cr.ticket_id}`)}
                            compact={compactColumns}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Aperçu pendant le drag */}
      <DragOverlay dropAnimation={null}>
        {activeDrag?.type === 'ticket' && (
          <div className="w-72"><TicketCard ticket={activeDrag.ticket} dragging /></div>
        )}
        {activeDrag?.type === 'creneau' && (
          <div className={`w-40 rounded-lg border border-l-4 ${(PRIORITE_CONFIG[activeDrag.creneau.ticket_priorite] || PRIORITE_CONFIG.normale).border} border-gray-200 bg-white px-2 py-1.5 shadow-lg`}>
            <p className="text-[10px] font-bold text-gray-700">{activeDrag.creneau.ticket_numero}</p>
            <p className="truncate text-[11px] text-gray-800">{activeDrag.creneau.ticket_sujet}</p>
          </div>
        )}
      </DragOverlay>

      {/* Toast */}
      {toast && (
        <div className={`fixed bottom-6 right-6 z-50 rounded-xl px-4 py-3 text-[13px] font-medium text-white shadow-lg ${toast.type === 'success' ? 'bg-emerald-600' : 'bg-red-600'}`}>
          {toast.message}
        </div>
      )}
    </DndContext>
  );
}
