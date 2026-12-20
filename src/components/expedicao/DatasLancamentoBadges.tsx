// Expedição › Lançamentos: badges das datas Planejada (borda amarela) e Real (borda verde) + filtro de período por base.

export type BasePeriodoLancamento = "real" | "planejada";

/** Data ISO (yyyy-MM-dd) → dd/MM/yyyy sem passar por new Date() (evita deslocar 1 dia por fuso). */
export function fmtDataLancamentoBR(s: string | null | undefined): string | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s.split("-").reverse().join("/");
}

/** Filtro de período De/Até sobre a base escolhida ("real" padrão ou "planejada"). */
export function passaPeriodoLancamento(
  card: { data_lancamento: string | null; data_lancamento_real: string | null },
  base: BasePeriodoLancamento,
  de: string,
  ate: string,
): boolean {
  if (!de && !ate) return true;
  const dt = base === "real" ? card.data_lancamento_real : card.data_lancamento;
  if (de && (!dt || dt < de)) return false;
  if (ate && (!dt || dt > ate)) return false;
  return true;
}

/** Badges das duas datas de lançamento no card de Expedição › Lançamentos: Planejado (amarelo) e Real (verde). */
export function DatasLancamentoBadges({
  planejada,
  real,
}: {
  planejada: string | null;
  real: string | null;
}) {
  const fmtPlan = fmtDataLancamentoBR(planejada);
  const fmtReal = fmtDataLancamentoBR(real);
  if (!fmtPlan && !fmtReal) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 pt-0.5" data-testid="lancamento-datas-badges">
      {fmtPlan && (
        <span
          data-badge-data="planejada"
          className="inline-flex items-center rounded-md border border-amber-400 bg-amber-50/70 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
        >
          Planejado: {fmtPlan}
        </span>
      )}
      {fmtReal && (
        <span
          data-badge-data="real"
          className="inline-flex items-center rounded-md border border-emerald-500 bg-emerald-50/70 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300"
        >
          Real: {fmtReal}
        </span>
      )}
    </div>
  );
}
