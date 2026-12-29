import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, ChevronRight, History, Loader2, SearchX } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { DateField } from "@/components/shared/DateField";
import { EmptyState } from "@/components/shared/EmptyState";
import { FilterButton } from "@/components/shared/filters";
import { InfoHover } from "@/components/shared/InfoHover";
import { StatusBadge, type StatusTone } from "@/components/shared/StatusBadge";
import { useKanbanConfig } from "@/hooks/useKanbanConfig";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { useAuth } from "@/hooks/useAuth";
import { useHistoricoModelo, type DadosEtapa, type DiffHistorico, type EventoHistorico } from "@/hooks/useHistoricoModelo";
import { ACAO_META, ENTIDADE_CQ_PCP, TEXTO_VALOR_OCULTO, campoLabel, coletarPares, ehValorOculto, fmtDataHoraFuso, rotuloDaAcaoCqPcpPorDados, valLegivel } from "@/lib/audit-legivel";
import { desdobrarRetratoDoHistorico, paresDoCqPcpNoHistorico, type ParDaLinha } from "@/lib/auditoria/agrupar";
import { podeVerValoresDeCusto, textoDaFichaSemValor, valorEscondidoNaFicha } from "@/lib/auditoria/mascara";
import { mensagemErro } from "@/lib/erro-mensagem";
import {
  FILTROS_HISTORICO_VAZIOS, camposVisiveis, filtrarHistorico, pessoasDe, quemDoEvento, secaoDoEvento, secoesDe, type FiltrosHistorico,
} from "@/lib/historico-filtros";
import { boardDaLoja } from "@/lib/kanban-auto";
import { DEFAULT_STATUSES, labelColunaKanban, type KanbanStatus } from "@/lib/kanban-status";

// `quemDoEvento` e `camposVisiveis` moram em `@/lib/historico-filtros` (o filtro precisa deles); seguem exportados daqui.
export { camposVisiveis, quemDoEvento };

// "Histórico" do produto (F5-3 Task 6) — Sheet lateral SÓ LEITURA aberto pelo item "Histórico" do menu ⋯ do Sheet do Planejamento.
// Mostra a TIMELINE ÚNICA (auditoria da ficha + etapas do kanban), do mais recente ao mais antigo, como a RPC `historico_modelo`
// (Task 4) devolve — aqui não se reordena nem se recalcula nada. Texto legível (UUID→nome, rótulo PT) vem da lib `audit-legivel`
// (Task 5), a MESMA da tela /admin/auditoria. Montado `{open && <… />}` pelo chamador (nasce limpo: consulta nova a cada abertura).
// T12 (lote 61): o movimento de etapa mostra QUEM moveu (a RPC acha o autor no gêmeo do audit_log) e o RÓTULO da coluna no board da loja; a barra de
// filtros (pessoa, tipo, seção, período) e o interruptor "Ocultar recálculos automáticos" agem no CLIENTE, sobre a lista que a RPC já trouxe —
// estado LOCAL deste Sheet (nada persiste; nasce limpo a cada abertura) e o interruptor nasce DESLIGADO (nada some sem o dono pedir).

// Ação própria do kanban (a lib só conhece as da auditoria).
const ACAO_ETAPA = { label: "Moveu", tone: "info" as StatusTone };

/** dd/mm/aaaa hh:mm no fuso da loja (a lib `audit-legivel` é a fonte única: a Auditoria e o valor dos campos `*_at` usam a mesma). */
export function fmtQuandoHistorico(iso: string, fuso: string): string {
  return fmtDataHoraFuso(iso, fuso);
}

/**
 * Rótulo da coluna do kanban de Desenvolvimento, como a loja a vê no board (`labelColunaKanban` sobre o board da loja). Coluna que SAIU do board
 * (renomeada/removida depois do movimento) mostra o texto que ficou gravado: `labelColunaKanban` devolveria a 1ª coluna, e um histórico não pode
 * dizer que o card foi para uma coluna onde nunca esteve.
 */
export function rotuloEtapa(status: string | null | undefined, board: KanbanStatus[]): string {
  const s = String(status ?? "").trim();
  if (!s) return "";
  const colunas = board.length ? board : DEFAULT_STATUSES;
  return colunas.some((c) => c.key === s) ? labelColunaKanban(s, colunas) : s;
}

type ItemProps = { e: EventoHistorico; fuso: string; nomes: Record<string, string>; board: KanbanStatus[]; podeVerCustos: boolean };

function ItemTimeline({ e, fuso, nomes, board, podeVerCustos }: ItemProps) {
  const metaBase = e.tipo === "etapa" ? ACAO_ETAPA : ACAO_META[e.acao] ?? { label: e.acao, tone: "neutral" as StatusTone };
  // CQ do PCP: as 4 ações gravam `acao = 'editar'` (selo "Editou") e a RPC não manda a descrição; a frase ("Confirmou CQ do PCP", "Reabriu CQ do PCP (Expedição desfeita)"…) sai do que mudou. Mesmo tom de antes.
  const acaoCq = e.tipo === "audit" ? rotuloDaAcaoCqPcpPorDados(e.entidade, e.dados) : null;
  const meta = acaoCq ? { ...metaBase, label: acaoCq } : metaBase;
  const status = e.tipo === "etapa" ? (e.dados as DadosEtapa | null)?.status : null;
  // Auditoria global (D4, rodada 1): quem esconde o valor de custo é o BANCO — `historico_modelo` devolve TODA linha do registro (criou, editou, excluiu, salvou) já mascarada
  // para quem não vê custos, com a marca `{"de":null,"para":null,"oculto":true}` no lugar do valor (também no fundo de JSON). Aqui só se mostra o texto de aviso (o nome do
  // campo fica). O espelho local (`valorEscondidoNaFicha`) é a 2ª BARREIRA para site novo com banco velho: vale para QUALQUER ação do registro (`tipo === "audit"`) e só para quem
  // não vê custos — quem vê não nota diferença, e a linha de ETAPA (movimento no kanban) segue como está. Data, REF, grade, consumo, status e texto comum passam (crivos por chave).
  // Dinheiro escrito dentro de TEXTO livre não esconde o campo: só o trecho vira "[valor oculto]" (mesma regra do banco; medida como "1,5 cm" fica).
  const esconderCusto = e.tipo === "audit" && !podeVerCustos;
  // Troca de lançamento do Mural (e aparência): o "de" e o "para" da linha são um RETRATO (objeto com Coleção/Subcoleção/Lançamento…), não um valor; `valLegivel` o resumiria em "3 item(s)".
  // Aqui vira um campo por chave ("Lançamento: 3 → 5"), pelo MESMO desdobramento da Auditoria. Quem não vê custos e teria o "de" ou o "para" escondido pelo espelho local não ganha o
  // desdobramento (falha fechado: o retrato continua escondido inteiro, como antes). Linha comum não muda.
  const brutos = camposVisiveis(e);
  const retratoEscondido = esconderCusto && brutos.some(([campo, d]) => (campo === "de" || campo === "para") && valorEscondidoNaFicha(e.entidade, campo, d));
  const campos = retratoEscondido ? brutos : desdobrarRetratoDoHistorico(brutos);
  // CQ do PCP (entidade "CQ do PCP"): estado, motivo e medidas por linha e tamanho em português, pelo MESMO texto da Auditoria (`paresDoCqPcpNoHistorico`). A máscara vem ANTES, campo a campo e do mesmo jeito do caminho comum:
  // o que o banco escondeu (ou o espelho local esconderia, `valorEscondidoNaFicha` pela entidade crua) vira a marca `oculto` e sai com o aviso; o resto passa pelo crivo do texto com dinheiro. As medidas (`linhas`) estão na lista permitida.
  const paresCq: ParDaLinha[] | null = e.tipo === "audit" && e.entidade === ENTIDADE_CQ_PCP
    ? paresDoCqPcpNoHistorico(
        brutos.map(([campo, d]): [string, unknown] => [campo, ehValorOculto(d) || (esconderCusto && valorEscondidoNaFicha(e.entidade, campo, d)) ? { de: null, para: null, oculto: true } : (esconderCusto ? textoDaFichaSemValor(d) : d)]),
        { nomes, fuso },
      )
    : null;
  const totalCampos = paresCq ? paresCq.length : campos.length;
  const expansivel = totalCampos > 0;

  const cabecalho = (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-left">
      <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
      {!(acaoCq && acaoCq.includes(secaoDoEvento(e))) && <span className="text-sm font-medium">{secaoDoEvento(e)}</span>}
      {e.tipo === "etapa" && status && <span className="text-sm">→ {rotuloEtapa(status, board)}</span>}
      {expansivel && (
        <span className="text-xs text-muted-foreground">
          {totalCampos} {totalCampos === 1 ? "alteração" : "alterações"}
        </span>
      )}
      <span className="basis-full text-xs text-muted-foreground">
        {quemDoEvento(e)} · {fmtQuandoHistorico(e.quando, fuso)}
      </span>
    </div>
  );

  return (
    <li className="relative pl-6" data-testid="historico-item">
      {/* trilho + ponto da linha do tempo */}
      <span aria-hidden className="absolute left-[5px] top-0 h-full w-px bg-border" />
      <span aria-hidden className="absolute left-0 top-3 h-[11px] w-[11px] rounded-full border-2 border-background bg-muted-foreground" />
      <Collapsible className="pb-4">
        {expansivel ? (
          <CollapsibleTrigger className="group flex w-full items-start gap-2 rounded-md px-2 py-2 hover:bg-muted/50 data-[state=open]:bg-muted/40">
            {cabecalho}
            <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-90" />
          </CollapsibleTrigger>
        ) : (
          <div className="flex w-full items-start gap-2 px-2 py-2">{cabecalho}</div>
        )}
        {expansivel && (
          <CollapsibleContent>
            <ul className="mx-2 mb-1 space-y-1.5 rounded-md border bg-card/40 p-3 text-sm">
              {paresCq && paresCq.map((p) => (
                <li key={p.campo} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-medium">{p.rotulo}:</span>
                  {p.oculto ? (
                    <span className="break-words italic text-muted-foreground">{TEXTO_VALOR_OCULTO}</span>
                  ) : p.de !== null ? (
                    <>
                      <span className="break-words text-muted-foreground line-through">{p.de}</span>
                      <span aria-hidden className="text-muted-foreground">→</span>
                      <span className="break-words">{p.para}</span>
                    </>
                  ) : (
                    <span className="break-words">{p.para}</span>
                  )}
                </li>
              ))}
              {!paresCq && campos.map(([campo, d]) => {
                const temDePara = d !== null && typeof d === "object" && ("de" in d || "para" in d);
                // marca do banco no campo todo = campo escondido; marca no fundo de `de` OU de `para` = só aquele lado vira o aviso (`valLegivel`), o outro mostra o que o banco mandou
                const valorEscondido = ehValorOculto(d) || (esconderCusto && valorEscondidoNaFicha(e.entidade, campo, d));
                // quem não vê custos lê o texto com o trecho de dinheiro trocado (o banco novo já mandou assim; o espelho só garante, e é idempotente)
                const v = (esconderCusto ? textoDaFichaSemValor(d) : d) as typeof d;
                return (
                  <li key={campo} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-medium">{campoLabel(campo)}:</span>
                    {valorEscondido ? (
                      <span className="break-words italic text-muted-foreground">{TEXTO_VALOR_OCULTO}</span>
                    ) : temDePara ? (
                      <>
                        <span className="break-words text-muted-foreground line-through">{valLegivel(campo, v.de, nomes, fuso)}</span>
                        <span aria-hidden className="text-muted-foreground">→</span>
                        <span className="break-words">{valLegivel(campo, v.para, nomes, fuso)}</span>
                      </>
                    ) : (
                      <span className="break-words">{valLegivel(campo, v, nomes, fuso)}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </CollapsibleContent>
        )}
      </Collapsible>
    </li>
  );
}

const TEXTO_RECALCULOS =
  "Esconde os eventos em que só mudaram custos que o sistema recalcula sozinho (custo previsto da peça, de tecido, forro, entretela e aviamentos, mão de obra). " +
  "Nada é apagado: desligue para ver tudo de novo.";

const OPCOES_TIPO: { id: FiltrosHistorico["tipo"]; nome: string }[] = [
  { id: "todos", nome: "Todos" },
  { id: "etapa", nome: "Movimentos de etapa" },
  { id: "edicao", nome: "Edições" },
];

type BarraProps = {
  filtros: FiltrosHistorico;
  onChange: (parcial: Partial<FiltrosHistorico>) => void;
  onLimpar: () => void;
  pessoas: string[];
  secoes: string[];
  mostrando: number;
  total: number;
};

/** Filtros (pessoa, seção, tipo, período) no botão "Filtros", o interruptor de recálculos À VISTA (não some dentro do popover) e o contador. */
function BarraFiltros({ filtros, onChange, onLimpar, pessoas, secoes, mostrando, total }: BarraProps) {
  const ativos =
    (filtros.pessoas.length > 0 ? 1 : 0) + (filtros.secoes.length > 0 ? 1 : 0) + (filtros.tipo !== "todos" ? 1 : 0) +
    (filtros.de !== "" ? 1 : 0) + (filtros.ate !== "" ? 1 : 0);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="historico-barra">
      <FilterButton
        filters={[
          { label: "Pessoa", value: filtros.pessoas, onChange: (v) => onChange({ pessoas: v }), options: pessoas.map((p) => ({ id: p, nome: p })) },
          { label: "Seção", value: filtros.secoes, onChange: (v) => onChange({ secoes: v }), options: secoes.map((x) => ({ id: x, nome: x })) },
          {
            label: "Tipo", single: true, emptyValue: "todos", value: filtros.tipo, options: OPCOES_TIPO,
            onChange: (v) => onChange({ tipo: v as FiltrosHistorico["tipo"] }),
          },
        ]}
        activeCount={ativos}
        onClear={onLimpar}
      >
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <Label className="text-xs">De</Label>
            <DateField className="text-sm" value={filtros.de} onChange={(e) => onChange({ de: e.target.value })} aria-label="Data inicial" />
          </div>
          <div className="grid gap-1">
            <Label className="text-xs">Até</Label>
            <DateField className="text-sm" value={filtros.ate} onChange={(e) => onChange({ ate: e.target.value })} aria-label="Data final" />
          </div>
        </div>
      </FilterButton>

      <div className="flex items-center gap-1.5">
        {/* max-md:min-h-11 = linha clicável de 44px no toque (§Q/§G). */}
        <label className="flex cursor-pointer items-center gap-2 text-sm max-md:min-h-11">
          <Checkbox checked={filtros.ocultarRecalculos} onCheckedChange={(v) => onChange({ ocultarRecalculos: v === true })} />
          Ocultar recálculos automáticos (custo)
        </label>
        <InfoHover ariaLabel="O que são recálculos automáticos">{TEXTO_RECALCULOS}</InfoHover>
      </div>

      <p className="ml-auto text-xs text-muted-foreground" data-testid="historico-contador" aria-live="polite">
        {mostrando} de {total} {total === 1 ? "evento" : "eventos"}
      </p>
    </div>
  );
}

export type HistoricoProdutoSheetProps = {
  modeloId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function HistoricoProdutoSheet({ modeloId, open, onOpenChange }: HistoricoProdutoSheetProps) {
  const fuso = useStoreTimezone();
  const { canView } = useAuth();
  const podeVerCustos = podeVerValoresDeCusto(canView);
  const q = useHistoricoModelo(modeloId);
  const eventos = useMemo(() => q.data ?? [], [q.data]);
  // Board da loja (rótulo da coluna de cada movimento). Falha/atraso ao ler a config cai no board padrão: só o rótulo muda, nunca some evento.
  const { cfg } = useKanbanConfig();
  const board = useMemo(() => boardDaLoja(cfg), [cfg]);

  // Filtros = estado LOCAL (D8): o Sheet monta `{open && …}` e nasce limpo; nada persiste. Filtra-se DEPOIS de `eventos`, sobre a lista que a RPC
  // trouxe — a consulta de nomes (UUID→nome) abaixo segue usando a lista COMPLETA, então abrir/fechar filtro não refaz nenhuma chamada.
  const [filtros, setFiltros] = useState<FiltrosHistorico>(FILTROS_HISTORICO_VAZIOS);
  const mudarFiltros = (parcial: Partial<FiltrosHistorico>) => setFiltros((f) => ({ ...f, ...parcial }));
  const limparFiltros = () => setFiltros(FILTROS_HISTORICO_VAZIOS);
  const pessoas = useMemo(() => pessoasDe(eventos), [eventos]);
  const secoes = useMemo(() => secoesDe(eventos), [eventos]);
  const visiveis = useMemo(() => filtrarHistorico(eventos, filtros, fuso), [eventos, filtros, fuso]);
  // Chave ESTÁVEL por evento (posição na lista COMPLETA): filtrar não faz o item expandido "pular" para outro evento.
  const chaves = useMemo(() => new Map(eventos.map((e, i) => [e, `${e.tipo}-${e.quando}-${i}`] as const)), [eventos]);

  // Resolve os UUID de FK (escalar ou em array) de TODA a timeline → nome, numa única chamada (mesmo padrão da /admin/auditoria).
  // Fallback "(removido)" p/ registro apagado. Falha aqui NÃO derruba a timeline: só avisa que alguns nomes não vieram.
  const nomesQ = useQuery({
    queryKey: ["historico-nomes", modeloId, eventos.length],
    enabled: eventos.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const pares = eventos.flatMap((e) => (e.tipo === "audit" && e.dados ? coletarPares(e.dados as DiffHistorico) : []));
      if (pares.length === 0) return {} as Record<string, string>;
      const seen = new Set<string>();
      const uniq = pares.filter((p) => {
        const k = `${p.campo}|${p.id}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      const { data, error } = await supabase.rpc("audit_resolver_referencias" as any, { _pares: uniq });
      if (error) throw error;
      return (data ?? {}) as Record<string, string>;
    },
  });
  const nomes = nomesQ.data ?? {};

  // P-57: "ainda não há dado" = isPending (cobre a consulta PAUSADA sem rede, em que isLoading é false) — nunca cai no "vazio".
  const semConexao = q.isPending && q.fetchStatus === "paused";
  const carregando = q.isPending && !semConexao;
  const falhou = q.isError && !q.data;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* SÓ LEITURA por natureza: quem só VÊ o card não herda o `fieldset disabled` do SheetContent (senão "Tentar de novo" e
          a árvore de expandir ficam mortos — e no celular não há outro jeito de fechar). */}
      <ReadOnlyScope value={false}>
        <SheetContent side="right" size="editor" className="flex flex-col gap-0 p-0 max-sm:[&>button]:hidden">
          <SheetHeader className="shrink-0 space-y-1 border-b p-4 text-left">
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" className="sm:hidden" onClick={() => onOpenChange(false)}>
                <ArrowLeft className="mr-1 h-4 w-4" /> Voltar
              </Button>
            </div>
            <SheetTitle className="flex items-center gap-2 text-base sm:text-lg">
              <History className="h-5 w-5 text-muted-foreground" /> Histórico do produto
            </SheetTitle>
            <SheetDescription>Tudo o que mudou neste produto, do mais recente ao mais antigo.</SheetDescription>
          </SheetHeader>

          {/* overscroll-contain + touch-pan-y: rolagem própria dentro do Sheet (bug Radix #1159). */}
          <div className="flex-1 touch-pan-y overflow-y-auto overscroll-contain p-4">
            {semConexao && (
              <p className="rounded-lg border p-4 text-sm text-muted-foreground">Sem conexão — o histórico carrega quando a internet voltar.</p>
            )}

            {carregando && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Carregando histórico…
              </p>
            )}

            {falhou && (
              <div role="alert" className="flex flex-col items-start gap-3 rounded-lg border border-destructive/40 p-4">
                <EmptyState
                  className="w-full border-0 bg-transparent py-6"
                  icon={AlertTriangle}
                  title="Não foi possível carregar o histórico"
                  description={mensagemErro(q.error, "Tente de novo em instantes.")}
                />
                <Button type="button" variant="outline" size="sm" className="self-center" onClick={() => { void q.refetch(); }} disabled={q.isFetching}>
                  {q.isFetching ? "Tentando…" : "Tentar de novo"}
                </Button>
              </div>
            )}

            {!q.isPending && !falhou && eventos.length === 0 && (
              <EmptyState icon={History} title="Sem histórico ainda" description="As próximas alterações deste produto aparecem aqui." />
            )}

            {!q.isPending && !falhou && eventos.length > 0 && (
              <>
                {nomesQ.isError && (
                  <p className="mb-3 text-xs text-muted-foreground">Alguns nomes não puderam ser carregados e aparecem como (removido).</p>
                )}
                <BarraFiltros
                  filtros={filtros} onChange={mudarFiltros} onLimpar={limparFiltros}
                  pessoas={pessoas} secoes={secoes} mostrando={visiveis.length} total={eventos.length}
                />
                {visiveis.length === 0 ? (
                  <EmptyState
                    icon={SearchX}
                    title="Nenhum evento com esses filtros"
                    description="Mude ou limpe os filtros para ver o histórico deste produto."
                    action={{ label: "Limpar filtros", onClick: limparFiltros }}
                  />
                ) : (
                  <ol className="list-none p-0" data-testid="historico-lista">
                    {visiveis.map((e) => (
                      <ItemTimeline key={chaves.get(e)} e={e} fuso={fuso} nomes={nomes} board={board} podeVerCustos={podeVerCustos} />
                    ))}
                  </ol>
                )}
              </>
            )}
          </div>
        </SheetContent>
      </ReadOnlyScope>
    </Sheet>
  );
}
