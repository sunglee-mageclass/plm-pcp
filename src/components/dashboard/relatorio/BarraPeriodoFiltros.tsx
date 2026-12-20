// Período + filtros do relatório (sempre visíveis no "Montar"). Filtros multi vêm de `relatorio_opcoes()` e a seleção persiste por
// usuário (`useFilterState("relatorio", chave)`); a barra empurra o resultado para o ALVO (`config.filtros`): os filtros do RELATÓRIO
// (todos os blocos que herdam) ou os do próprio bloco em edição, conforme o seletor de escopo.
// ⚠️ Data vazia: a CHAVE é omitida (a config recusa `""`).
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useFilterState } from "@/hooks/useFilterState";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FilterButton, type FilterConfig, type FilterOption } from "@/components/shared/filters";
import { PeriodoPicker, type Periodo } from "@/components/shared/PeriodoPicker";
import { MobileFilterBar } from "@/components/dashboard/mobile";
import type { ConfigRelatorio, Filtros } from "@/lib/relatorio/config";

type ChaveMulti = "colecoes" | "subcolecoes" | "linhas" | "grupos" | "categorias" | "estilistas" | "etapas" | "origens" | "tonalidades";
type Opcoes = Record<ChaveMulti, FilterOption[]>;

// Ordem = ordem dos filtros na tela. Lista CONSTANTE (a ordem dos hooks nunca muda entre renders).
const MULTI: { key: ChaveMulti; label: string }[] = [
  { key: "colecoes", label: "Coleção" },
  { key: "subcolecoes", label: "Subcoleção" },
  { key: "linhas", label: "Linha" },
  { key: "grupos", label: "Grupo" },
  { key: "categorias", label: "Categoria" },
  { key: "estilistas", label: "Estilista" },
  { key: "etapas", label: "Etapa (Desenvolvimento)" },
  { key: "origens", label: "Origem" },
  { key: "tonalidades", label: "Tonalidade" },
];

const BASES: { id: ConfigRelatorio["periodo"]["base"]; nome: string }[] = [
  { id: "mes_ano_card", nome: "Mês/ano do card" },
  { id: "data_lancamento", nome: "Data de lançamento (planejada)" },
  { id: "data_lancamento_real", nome: "Data de lançamento real" },
  { id: "created_at", nome: "Data de criação" },
];

const isoDate = (d?: Date) => (d ? format(d, "yyyy-MM-dd") : undefined);
const SEM_OPCOES: Opcoes = { colecoes: [], subcolecoes: [], linhas: [], grupos: [], categorias: [], estilistas: [], etapas: [], origens: [], tonalidades: [] };

export type EscopoFiltros = "documento" | "bloco";

export function BarraPeriodoFiltros({
  config, onPeriodo, onFiltros, isMobile, carregar, onCarregado, escopo, onEscopo,
}: {
  /** Período + filtros do ALVO (os do relatório se o bloco herda; os do bloco se não). */
  config: Pick<ConfigRelatorio, "periodo" | "filtros">;
  /** Quem a barra está editando: o relatório inteiro ou só o bloco em edição. Sem `escopo` o seletor não aparece. */
  escopo?: EscopoFiltros;
  onEscopo?: (e: EscopoFiltros) => void;
  onPeriodo: (p: Partial<ConfigRelatorio["periodo"]>) => void;
  /** Mescla no `config.filtros`; valor `undefined` remove a chave. */
  onFiltros: (patch: Partial<Record<keyof Filtros, Filtros[keyof Filtros] | undefined>>) => void;
  isMobile: boolean;
  /** Relatório salvo/pronto recém-aberto (carga PENDENTE): o pai JÁ pôs os filtros dele na config; aqui só os espelhamos no
   *  persistido (senão o persistido antigo os sobrescreveria) e avisamos `onCarregado(id)` para o pai CONSUMIR a carga. Carga
   *  nula = nada a aplicar: remontar a barra não reaplica o salvo por cima de uma edição do usuário. */
  carregar?: { id: number; filtros: Filtros } | null;
  onCarregado?: (id: number) => void;
}) {
  const tenantId = useActiveTenantId();
  const opcoesQ = useQuery({
    queryKey: ["relatorio-opcoes", tenantId],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Opcoes> => {
      const { data, error } = await supabase.rpc("relatorio_opcoes" as never);
      if (error) throw error;
      return { ...SEM_OPCOES, ...((data ?? {}) as Partial<Opcoes>) };
    },
  });
  const opcoes = opcoesQ.data ?? SEM_OPCOES;
  const carregou = opcoesQ.data != null;

  // Seleção persistida por filtro (usuário × tela). eslint-disable: lista constante → ordem de hooks estável.
  /* eslint-disable react-hooks/rules-of-hooks */
  const persistido = MULTI.map((f) => useFilterState("relatorio", f.key, []));
  /* eslint-enable react-hooks/rules-of-hooks */

  // Carga de um relatório aberto: espelha os filtros multi dele no PERSISTIDO (vazio limpa) e CONSOME a carga (`onCarregado`). Enquanto
  // a carga está pendente, a seleção que vai para a config vem DELA (não do persistido antigo, que ainda não foi sobrescrito).
  const cargaAplicada = useRef<number | null>(null);
  const cargaPendente = !!carregar && cargaAplicada.current !== carregar.id;
  useEffect(() => {
    if (!carregar || cargaAplicada.current === carregar.id) return;
    cargaAplicada.current = carregar.id;
    MULTI.forEach((m, i) => persistido[i][1](carregar.filtros[m.key] ?? []));
    onCarregado?.(carregar.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregar?.id]);

  // Ids que não existem mais nas opções (coleção apagada etc.) saem — mas só depois das opções carregarem.
  const selecao = MULTI.map((f, i) => {
    // Carga pendente: vale a seleção do relatório aberto (o persistido só alcança no próximo render).
    const sel = cargaPendente ? (carregar!.filtros[f.key] ?? []) : persistido[i][0];
    return carregou ? sel.filter((id) => opcoes[f.key].some((o) => o.id === id)) : sel;
  });
  const assinatura = JSON.stringify(selecao);

  // Ids selecionados que não existem mais nas opções (coleção renomeada/apagada, estilista removido): são ignorados na config —
  // o aviso abaixo conta quantos, para a pessoa não achar que o relatório rodou com o filtro completo.
  const ausentes = carregou
    ? MULTI.reduce((n, f, i) => n + persistido[i][0].filter((id) => !opcoes[f.key].some((o) => o.id === id)).length, 0)
    : 0;

  // Persistido → config.filtros (uma via só; a edição na tela grava no persistido e cai aqui).
  useEffect(() => {
    const patch: Record<string, string[] | undefined> = {};
    MULTI.forEach((f, i) => { patch[f.key] = selecao[i].length > 0 ? selecao[i] : undefined; });
    onFiltros(patch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assinatura]);

  const f = config.filtros;
  const filtros: FilterConfig[] = [
    ...MULTI.map((m, i): FilterConfig => ({
      label: m.label, value: selecao[i], onChange: persistido[i][1], options: opcoes[m.key],
    })),
    {
      label: "Lançado", single: true, emptyValue: "todos", value: f.lancado ?? "todos",
      onChange: (v) => onFiltros({ lancado: v === "todos" ? undefined : (v as Filtros["lancado"]) }),
      options: [{ id: "todos", nome: "Todos" }, { id: "sim", nome: "Lançados" }, { id: "nao", nome: "Não lançados" }],
    },
    {
      label: "Versões", single: true, emptyValue: "todas", value: f.versoes ?? "todas",
      onChange: (v) => onFiltros({ versoes: v === "todas" ? undefined : (v as Filtros["versoes"]) }),
      options: [{ id: "todas", nome: "Todas as versões" }, { id: "ultima", nome: "Só a última de cada família" }],
    },
  ];

  const p = config.periodo;
  const periodo: Periodo = p.de || p.ate ? { from: p.de ? parseISO(p.de) : undefined, to: p.ate ? parseISO(p.ate) : undefined } : undefined;
  const setPeriodo = (v: Periodo) => onPeriodo({ de: isoDate(v?.from), ate: isoDate(v?.to) });

  const base = (
    <div className="grid gap-1">
      <Label className="text-xs">Período por</Label>
      <Select value={p.base} onValueChange={(v) => onPeriodo({ base: v as typeof p.base })}>
        <SelectTrigger className="h-8 max-md:h-11 w-full md:w-52" aria-label="Base do período"><SelectValue /></SelectTrigger>
        <SelectContent>{BASES.map((b) => <SelectItem key={b.id} value={b.id}>{b.nome}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
  const reprovados = (
    <label className="flex items-center gap-2 text-sm max-md:min-h-11">
      <Checkbox checked={f.incluir_reprovados === true} onCheckedChange={(c) => onFiltros({ incluir_reprovados: c === true ? true : undefined })} />
      Incluir reprovados
    </label>
  );

  const ESCOPOS: { v: EscopoFiltros; label: string }[] = [
    { v: "documento", label: "Filtros do relatório (todos os blocos)" },
    { v: "bloco", label: "Filtrar só este bloco" },
  ];

  return (
    <div className="space-y-2">
      {escopo && onEscopo && (
        <div role="group" aria-label="Escopo dos filtros" className={cn("inline-flex rounded-lg border bg-muted/40 p-0.5", isMobile && "flex w-full flex-col")}>
          {ESCOPOS.map((e) => (
            <button key={e.v} type="button" aria-pressed={escopo === e.v} onClick={() => { if (escopo !== e.v) onEscopo(e.v); }}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium transition-colors max-md:min-h-11",
                escopo === e.v ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {e.label}
            </button>
          ))}
        </div>
      )}
      {isMobile ? (
        <div className="space-y-2">
          {base}
          <MobileFilterBar filters={filtros} periodo={periodo} onPeriodo={setPeriodo} />
          {reprovados}
        </div>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          {base}
          <PeriodoPicker value={periodo} onChange={setPeriodo} />
          <FilterButton screen="relatorio" filters={filtros} />
          <div className="pb-1.5">{reprovados}</div>
        </div>
      )}
      {ausentes > 0 && (
        <p role="status" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>Alguns itens selecionados nos filtros não existem mais ({ausentes}) e foram ignorados.</span>
        </p>
      )}
      {opcoesQ.isError && (
        <p className="text-xs text-destructive">Não foi possível carregar as opções dos filtros. Recarregue a página.</p>
      )}
    </div>
  );
}
