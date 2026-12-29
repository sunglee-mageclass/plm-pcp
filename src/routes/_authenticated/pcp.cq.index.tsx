import { useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Ruler } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CqPcpDetail } from "@/components/pcp/CqPcpDetail";
import { Indisponivel } from "@/components/pcp/cq-pcp-detail/Indisponivel";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { EmptyState } from "@/components/shared/EmptyState";
import { FilterButton, SearchToggle } from "@/components/shared/filters";
import { ModeloFotoHoverRow, ModeloResumoLinhaMobile } from "@/components/shared/ModeloFotoHover";
import { SkeletonTableRow } from "@/components/shared/Skeletons";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { useCqPcpLista, type ModeloDoCq } from "@/hooks/useCqPcpLista";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { useFilterState } from "@/hooks/useFilterState";
import { agrupar, filtrar, type CqPcpAgrupamento, type CqPcpItem } from "@/lib/cq-pcp";
import { mensagemErro } from "@/lib/erro-mensagem";

// Lista PCP › CQ (Deploy F): os produtos que JÁ foram recebidos na Expedição, para conferir as medidas da peça. O portão de permissão (`producao_cq_pcp`) e o
// `<Outlet />` estão em `pcp.cq.tsx`; a carga (e a regra de quem entra) em `useCqPcpLista`; a regra de filtrar/agrupar em `@/lib/cq-pcp`.
// A ficha (Sheet "Medidas da Peça", `CqPcpDetail`) abre por `?modelo=<id>` na URL: clicar numa linha só põe o id lá; esta tela lê o mesmo parâmetro e monta o Sheet.
export const Route = createFileRoute("/_authenticated/pcp/cq/")({
  validateSearch: (s: Record<string, unknown>): { modelo?: string } => ({
    modelo: typeof s.modelo === "string" && s.modelo ? s.modelo : undefined,
  }),
  component: CqPcpListaPage,
});

/** As chaves das preferências desta tela (a Expedição usa a tela "cq"; esta é outra). */
const TELA = "pcp-cq";

const OPCOES_AGRUPAMENTO: { id: CqPcpAgrupamento; nome: string }[] = [
  { id: "status", nome: "Pendente × Confirmado" },
  { id: "tecido", nome: "Por tecido" },
  { id: "status_tecido", nome: "Pendente × Confirmado, por tecido" },
  { id: "lista", nome: "Sem agrupar" },
];
const AGRUPAMENTO_PADRAO: CqPcpAgrupamento = "status";
/** O nome do modo de agrupar que aparece no seletor fechado. */
const nomeDoAgrupamento = (v: string): string => OPCOES_AGRUPAMENTO.find((o) => o.id === v)?.nome ?? OPCOES_AGRUPAMENTO[0].nome;
/** A preferência salva é texto livre: valor desconhecido (de uma versão antiga, ou estragado) cai no padrão. */
const agrupamentoValido = (v: string | undefined): CqPcpAgrupamento =>
  OPCOES_AGRUPAMENTO.find((o) => o.id === v)?.id ?? AGRUPAMENTO_PADRAO;

const COLATOR = new Intl.Collator("pt-BR", { sensitivity: "base", numeric: true });
/** Valores distintos (sem os vazios), em ordem natural, no formato das opções do filtro. */
const opcoesDe = (itens: CqPcpItem[], campo: "colecao" | "subcolecao" | "lancamento" | "categoria" | "subcategoria") =>
  Array.from(new Set(itens.map((i) => i[campo]).filter((v): v is string => !!v)))
    .sort((a, b) => COLATOR.compare(a, b))
    .map((v) => ({ id: v, nome: v }));

const TEXTO_VAZIO = "Nenhum produto recebido na Expedição para conferir.";

function CqPcpListaPage() {
  const fl = useFieldLabels();
  const navigate = useNavigate({ from: Route.fullPath });
  const aberto = Route.useSearch({ select: (s) => s.modelo }) ?? null;
  const { itens, modelos, carregando, erro, recarregando, recarregar } = useCqPcpLista();

  const [q, setQ] = useState("");
  const [fColecao, setFColecao] = useFilterState(TELA, "Coleção", []);
  const [fSubcolecao, setFSubcolecao] = useFilterState(TELA, "Subcoleção", []);
  const [fLancamento, setFLancamento] = useFilterState(TELA, "Lançamento", []);
  const [fCategoria, setFCategoria] = useFilterState(TELA, "Categoria", []);
  const [fSubcategoria, setFSubcategoria] = useFilterState(TELA, "Subcategoria", []);
  const [prefAgrupar, setPrefAgrupar] = useFilterState(TELA, "Agrupar", [AGRUPAMENTO_PADRAO]);
  const modo = agrupamentoValido(prefAgrupar[0]);

  const opcoes = useMemo(
    () => ({
      colecao: opcoesDe(itens, "colecao"),
      subcolecao: opcoesDe(itens, "subcolecao"),
      lancamento: opcoesDe(itens, "lancamento"),
      categoria: opcoesDe(itens, "categoria"),
      subcategoria: opcoesDe(itens, "subcategoria"),
    }),
    [itens],
  );
  const visiveis = useMemo(
    () => filtrar(itens, { busca: q, colecao: fColecao, subcolecao: fSubcolecao, lancamento: fLancamento, categoria: fCategoria, subcategoria: fSubcategoria }),
    [itens, q, fColecao, fSubcolecao, fLancamento, fCategoria, fSubcategoria],
  );
  const grupos = useMemo(() => agrupar(visiveis, modo), [visiveis, modo]);

  const limparFiltros = () => {
    setQ("");
    setFColecao([]);
    setFSubcolecao([]);
    setFLancamento([]);
    setFCategoria([]);
    setFSubcategoria([]);
  };
  // Abrir a ficha = pôr o id do modelo na URL (os outros parâmetros ficam); fechar = tirar só ele.
  const abrirFicha = (modeloId: string) => void navigate({ search: (prev) => ({ ...prev, modelo: modeloId }) });
  const fecharFicha = () => void navigate({ search: (prev) => ({ ...prev, modelo: undefined }) });

  // A ficha aberta: o item e o modelo de AGORA (a ficha recebe o `rev` novo quando outra pessoa grava). Se o produto SAI da lista com a ficha aberta (a Expedição foi desfeita, ou o CQ do tipo foi
  // desligado na Config da Loja) ou a releitura da lista falha, a ficha NÃO pode sumir (quem digitou perderia tudo): segue com o último item visto DESTE id.
  // O último só vale para o id aberto: fechar ou trocar de produto o esquece (nunca mostra o produto anterior no lugar do pedido). Escrever no ref aqui é idempotente.
  const ultimaFicha = useRef<{ id: string; item: CqPcpItem; modelo: ModeloDoCq } | null>(null);
  const itemAberto = aberto ? itens.find((i) => i.modeloId === aberto) : undefined;
  const modeloAberto = aberto ? modelos.get(aberto) : undefined;
  if (aberto && itemAberto && modeloAberto) ultimaFicha.current = { id: aberto, item: itemAberto, modelo: modeloAberto };
  else if (ultimaFicha.current && ultimaFicha.current.id !== aberto) ultimaFicha.current = null;
  const ficha = aberto && ultimaFicha.current?.id === aberto ? ultimaFicha.current : null;
  // `saiuDaLista` = a ficha aberta é de um produto que ESTAVA na lista (há `ficha`: o último item visto deste id) e a lista foi relida COM SUCESSO (sem erro, sem carga em andamento) sem ele.
  // Erro de carga e carga em andamento NÃO contam (nelas `itens` vem vazio sem que o produto tenha saído); o `?modelo=` de um produto que nunca esteve na lista não tem `ficha` (vai para "Indisponível").
  // Se o produto volta à lista (a Expedição foi refeita) o aviso some sozinho: é derivado do render, sem estado nem efeito.
  const saiuDaLista = !!ficha && !itemAberto && !carregando && !erro;

  return (
    <div className="container mx-auto space-y-6 p-3 sm:p-6">
      <Breadcrumb items={[{ label: "PCP", to: "/pcp" }, { label: "CQ" }]} />
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <div className="flex items-start gap-3">
          <Ruler className="mt-0.5 h-7 w-7 shrink-0 text-primary" />
          <div>
            <h1 className="font-display text-xl font-semibold tracking-tight">CQ</h1>
            <p className="text-sm text-muted-foreground">Medidas da peça depois do recebimento na Expedição.</p>
          </div>
        </div>
        {/* Padrão de toolbar: LUPA à esquerda · Agrupar e Filtros à direita (ml-auto). */}
        <div className="flex flex-wrap items-center gap-2">
          <SearchToggle value={q} onChange={setQ} placeholder={`${fl("ref")} ou nome…`} ariaLabel="Buscar no CQ" />
          {/* No celular (<640 px) o seletor ocupa a LINHA INTEIRA (o botão Filtros fica ao lado dele): com a largura fixa de antes o texto do modo era cortado seco (Debugger E3). */}
          <div className="ml-auto flex items-center gap-2 max-sm:w-full">
            <Select value={modo} onValueChange={(v) => setPrefAgrupar([agrupamentoValido(v)])}>
              <SelectTrigger aria-label="Agrupar por" className="h-9 w-[15rem] max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
                {/* `truncate` no VALOR: o `line-clamp-1` do `ui/select.tsx` com `whitespace-nowrap` corta seco; assim, se o texto não couber, termina em reticências. */}
                <SelectValue>
                  <span className="block truncate">{nomeDoAgrupamento(modo)}</span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {OPCOES_AGRUPAMENTO.map((o) => (
                  <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FilterButton
              screen={TELA}
              filters={[
                { label: "Coleção", value: fColecao, onChange: setFColecao, options: opcoes.colecao },
                { label: "Subcoleção", value: fSubcolecao, onChange: setFSubcolecao, options: opcoes.subcolecao },
                { label: "Lançamento", value: fLancamento, onChange: setFLancamento, options: opcoes.lancamento },
                { label: "Categoria", value: fCategoria, onChange: setFCategoria, options: opcoes.categoria },
                { label: "Subcategoria", value: fSubcategoria, onChange: setFSubcategoria, options: opcoes.subcategoria },
              ]}
            />
          </div>
        </div>
      </header>

      {erro ? (
        // Erro de carga NUNCA vira "lista vazia" (nem mostra a lista de um cache velho como se fosse a de agora).
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">Não foi possível carregar a lista do CQ.</p>
            <p className="text-muted-foreground">{mensagemErro(erro, "Verifique a conexão e tente de novo.")}</p>
          </div>
          <Button size="sm" variant="outline" disabled={recarregando} onClick={recarregar}>
            {recarregando ? "Tentando…" : "Tentar de novo"}
          </Button>
        </div>
      ) : carregando ? (
        <Card className="overflow-x-auto">
          <p role="status" className="px-4 py-3 text-sm text-muted-foreground">Carregando…</p>
          <table className="w-full text-sm">
            <tbody>
              <SkeletonTableRow cols={4} />
            </tbody>
          </table>
        </Card>
      ) : itens.length === 0 ? (
        <EmptyState
          icon={Ruler}
          title={TEXTO_VAZIO}
          description="Os produtos aparecem aqui depois que a Expedição confirma o recebimento e se o tipo do produto estiver ligado no card “CQ do PCP” da Config da Loja."
        />
      ) : visiveis.length === 0 ? (
        <EmptyState
          icon={Ruler}
          title="Nenhum produto encontrado"
          description="Nenhum produto confere com a busca e os filtros atuais."
          action={{ label: "Limpar filtros", onClick: limparFiltros }}
        />
      ) : (
        grupos.map((g) => (
          <section key={g.titulo || "todos"} data-grupo={g.titulo || undefined} className="space-y-2">
            {g.titulo && (
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                {g.titulo}
                <Badge variant="secondary">{g.itens.length}</Badge>
              </h2>
            )}
            <Card className="overflow-x-auto">
              <table className="card-table card-table-foto w-full text-sm">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="px-4 py-2 font-medium">{fl("ref")}</th>
                    <th className="px-4 py-2 font-medium">Nome</th>
                    <th className="px-4 py-2 font-medium">Tecido</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {g.itens.map((i) => (
                    <ModeloFotoHoverRow key={i.modeloId} fonte={modelos.get(i.modeloId) ?? null} nome={i.nome}>
                      <tr
                        className="cursor-pointer border-t hover:bg-muted/30 focus-visible:bg-muted/50 focus-visible:outline-none data-[aberto]:bg-muted/50"
                        tabIndex={0}
                        data-aberto={aberto === i.modeloId ? "" : undefined}
                        onClick={() => abrirFicha(i.modeloId)}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                            e.preventDefault();
                            abrirFicha(i.modeloId);
                          }
                        }}
                      >
                        <ModeloResumoLinhaMobile
                          fonte={modelos.get(i.modeloId) ?? null}
                          refModelo={i.ref}
                          versao={i.versao}
                          nome={i.nome}
                          categoria={i.categoria}
                          extra={<StatusCq status={i.status} />}
                        />
                        <td className="px-4 py-2" data-label={fl("ref")}>
                          <span className="inline-flex items-center gap-2">
                            <span className="font-mono text-primary">{i.ref ?? "—"}</span>
                            <VersaoBadge versao={i.versao} className="text-[10px]" />
                          </span>
                        </td>
                        <td className="px-4 py-2" data-label="Nome">{i.nome || "—"}</td>
                        <td className="px-4 py-2 text-muted-foreground" data-label="Tecido">{i.tecido ?? "—"}</td>
                        <td className="px-4 py-2" data-label="Status"><StatusCq status={i.status} /></td>
                      </tr>
                    </ModeloFotoHoverRow>
                  ))}
                </tbody>
              </table>
            </Card>
          </section>
        ))
      )}

      {/* A ficha: `key` = uma ficha nova por produto (o digitado de um não vai para o outro). Lista ainda carregando ou com erro = espera (o erro já está na tela); lista carregada
          sem um produto que NUNCA esteve nela = o aviso "indisponível" com Voltar; sem um produto que estava = a mesma ficha, com `saiuDaLista` (aviso e travas na própria ficha). */}
      {aberto && ficha && <CqPcpDetail key={aberto} item={ficha.item} modelo={ficha.modelo} saiuDaLista={saiuDaLista} onClose={fecharFicha} />}
      {aberto && !ficha && !carregando && !erro && <Indisponivel onClose={fecharFicha} />}
    </div>
  );
}

function StatusCq({ status }: { status: CqPcpItem["status"] }) {
  return status === "confirmado" ? <StatusBadge tone="success">Confirmado</StatusBadge> : <StatusBadge tone="warning">Pendente</StatusBadge>;
}
