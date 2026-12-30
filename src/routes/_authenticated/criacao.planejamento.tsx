import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ClipboardList, Plus, Trash2, ImageIcon, Layers, LayoutGrid, ArrowLeft, ArrowUp, ArrowDown, CheckSquare, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, AlertTriangle, Rocket, MoreHorizontal, ExternalLink, Boxes, List } from "lucide-react";
import { EditarMixDialog } from "@/components/plan-tecido/EditarMixDialog";
import { toast } from "sonner";
import { mensagemErro } from "@/lib/erro-mensagem";
import { supabase } from "@/integrations/supabase/client";


import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { useDirtySnapshot } from "@/hooks/useDirtySnapshot";
import { useAuth } from "@/hooks/useAuth";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useLossPadraoEstado } from "@/hooks/useLossPadrao";
import { useInsumosPadrao } from "@/components/planejamento/planejamento-detail/useInsumosPadrao";
import { aplicarInsumosPadraoEmLote, lerLossPadraoAntesDoInsert, resumoToastLote } from "@/lib/insumos-iniciais";
import { MoListaSection } from "@/components/planejamento/MoListaSection";
import { type MoLinha } from "@/lib/mao-obra";
import { DateField } from "@/components/shared/DateField";
import { PrecoVendaCell } from "@/components/planejamento/PrecoVendaCell";
import { ColabPresenceOverlay } from "@/components/shared/ColabPresenceOverlay";
import { useColabPresencaPagina } from "@/hooks/useColabPresencaPagina";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import { ResumoVenda } from "@/components/shared/ResumoVenda";
import { HeaderActions } from "@/components/shared/HeaderActions";
import { BarraTopoFixa } from "@/components/shared/BarraTopoFixa";
import { useCursorTip } from "@/components/shared/CursorTip";
import { precoDoCard } from "@/lib/preco";
import { ImagePreview } from "@/components/shared/ImagePreview";
import { markupDePreco } from "@/lib/preco-revenda";
import { cqLiberado, pecasReaisLiberadas } from "@/lib/cq-status";
import { prontoParaLancar, textoLancarExige, TEXTO_LANCAR_DATA, particionarLancaveis, textoAvisoLancarPulados } from "@/lib/lancar";
import { comRotuloColecaoLista } from "@/lib/colecao-rotulo";
import { artigoTecido1DoEmbed, chavesGrupoCatTecido, chavesGrupoTecido, type ModeloTecidoEmbed } from "@/lib/tecido-principal";
import { ehOrigemComprada, normalizarOrigem, rotuloOrigemLane } from "@/lib/origem";
import { ehGrupoAcessorio } from "@/lib/produto-acabado";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger, PopoverClose } from "@/components/ui/popover";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useGridCols, GRID_COLS_OPTIONS, GRID_COLS_CARROSSEL_CLASS, GRID_CARROSSEL_ITEM_CLASS, useCompactCards } from "@/hooks/useGridCols";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { useFilterState } from "@/hooks/useFilterState";
import { useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import { opcoesLancamento, opcoesLancamentoComValores } from "@/lib/lancamentos-opcoes";
import { OPCOES_FILTRO_FECHAMENTO, passaFiltroFechamento } from "@/lib/fechamento";
import { OPCOES_LACRADO, OPCOES_STATUS_FILTRO, opcoesMolde, passaStatusLacradoMolde } from "@/lib/filtros-status-lacrado-molde";
import { lacreDaLinha, textoLacre } from "@/lib/lacrado";
import { aoFalharExcluirEmLote, dividirParaExcluir, excluirCardsEmLote, motivoExcluirTravado, portaoConferenciaOc, textoConfirmarExclusaoEmLote, textoNaoExcluidos } from "@/lib/lacrado-excluir";
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { useUserPref } from "@/hooks/useUiPrefs";
import { useGuardaTrocaLista } from "@/components/shared/useGuardaTrocaLista";
import { ProdutosGradeAba } from "@/components/planejamento/grade/ProdutosGradeAba";
import { useAgrupamentoState } from "@/hooks/useAgrupamentoState";
import { brl } from "@/lib/format";
import { FilterButton, SearchToggle, AgrupamentoButton } from "@/components/shared/filters";
import { useSort } from "@/components/shared/sort";
import { EmptyState } from "@/components/shared/EmptyState";
import { MobileActionBar } from "@/components/shared/MobileActionBar";
import { useIsMobile } from "@/hooks/use-mobile";

import { RequirePermission } from "@/components/RequirePermission";
import { useTenantModules } from "@/hooks/useTenantModules";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { EtapaKanbanBadge, EtapaKanbanLegenda } from "@/components/shared/EtapaKanbanBadge";
import { useKanbanConfig } from "@/hooks/useKanbanConfig";
import { etapaDoModelo, etapaFiltroId, etapaKanbanFiltroOpts, type EtapaSelo } from "@/lib/kanban-auto-ui";
import { Checkbox } from "@/components/ui/checkbox";
import { useIntegracaoEstados } from "@/hooks/useIntegracaoEstado";
import { useCardsComOc } from "@/hooks/useCardsComOc";
import { TEXTO_PRECO_TRAVADO, colunasTravadas, invalidarEstadoSeTravado, textoExcluirTravado } from "@/lib/integracao/trava";
import { InfoHover } from "@/components/shared/InfoHover";
import { BulkEditDialog } from "@/components/planejamento/BulkEditDialog";
import { useConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { textoCancelarLancamento } from "@/lib/confirmacoes-textos";
import { onClickSemSelecao } from "@/lib/selecao-texto";
// Detalhe do card + campos compartilhados extraídos (refactor 2026-08-25).
import { PlanejamentoDetail, FieldText, FieldSelect } from "@/components/planejamento/PlanejamentoDetail";
import { usePlanejamentoOpts } from "@/hooks/usePlanejamentoOpts";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import {
  STATUS_OPTS, statusMetaExibido, bordaCardLacrado, numOr0,
  type Opt, type CatOpt, type LinhaOpt, type ArtigoOpt, type SubOpt,
} from "@/components/planejamento/modelo-shared";
import { useOrcamento, orcLabel } from "@/components/otb/orcamento";
// `?modelo=<id>` abre o card direto (deep-link) — usado pelo ⧉ "abrir card no Plan. Produto"
// do planejador Produto Acabado (Task 6, revenda), que precisa navegar pra um card específico
// sem um mecanismo próprio de endereçamento (a tela não tinha nenhum search param antes).
export const Route = createFileRoute("/_authenticated/criacao/planejamento")({
  validateSearch: (s: Record<string, unknown>): { modelo?: string } => ({
    modelo: typeof s.modelo === "string" && s.modelo ? s.modelo : undefined,
  }),
  component: () => (
    <RequirePermission page="criacao_planejamento">
      <PlanejamentoPage />
    </RequirePermission>
  ),
});

type Modelo = {
  id: string;
  nome: string | null;
  ref: string | null;
  ref_auto: string | null;
  estilista_id: string | null;
  linha_id: string | null;
  colecao: string | null;
  colecao_id: string | null;
  subcolecao: string | null;
  semana: string | null;
  mes_id: string | null;
  ano_id: string | null;
  categoria_principal_id: string | null;
  subcategoria1_id: string | null;
  status_planejamento: string | null;
  fotos_modelo: string[] | null;
  fotos_referencia: string[] | null;
  desenho_tecnico_url: string | null;
  croqui_url: string | null;
  observacoes_gerais: string | null;
  versao: number;
  modelo_base_id: string | null;
  preco_venda: number | null;
  markup_editado: number | null;
  origem: string | null;
  tecidos_planejados: string[] | null;
  // Artigo do Tecido 1 PRINCIPAL (derivado do embed `modelo_tecidos`; sem substitutos) — só p/ agrupar Tecido/Categoria de tecido.
  artigo_tecido1?: string | null;
  mix_id: string | null;
  lancado: boolean | null;
  // Lacrado (Sim/Não; NULL = Não) e Molde (texto livre; NULL/vazio = sem molde): só alimentam os filtros "Lacrado" e "Molde" (dez/2026).
  lacrado: boolean | null;
  // Quem e quando fechou (só informam; lacrado antigo = os dois vazios): a dica do card diz "Fechado por Fulano, dd/mm hh:mm".
  lacrado_em?: string | null;
  lacrado_por_nome?: string | null;
  molde: string | null;
  // Selo da etapa do kanban (F2): a coluna do Dev só vale depois da Ordem de Criação.
  status_desenvolvimento: string | null;
  ordem_criacao_enviada: boolean | null;
  // Fechamento de custo/preço (dez/2026): data de fechamento (NULL = aberto). Só alimenta os 3 filtros Fechado/Aberto.
  custo_fechado_em?: string | null;
  preco_varejo_fechado_em?: string | null;
  preco_atacado_fechado_em?: string | null;
};

const fmtDataBR = (s: string | null) => s ? s.split("-").reverse().join("/") : null;

// MO por serviço: invalidations padrão após aprovar/reprovar POR SERVIÇO (`aprovar_servico_mo`,
// spec 2026-08-11 Task 2). Extraída p/ ser chamada tanto pelo editor do detalhe
// (`PlanejamentoDetail`, aprovação de dentro do card aberto — tem sua PRÓPRIA cópia lá) quanto
// pela seção expandida da lista (`ModeloCard` via `PlanejamentoPage`) sem duplicar a lista de
// queryKeys entre as duas mutations desta página.
function invalidarAposAprovarMO(qc: QueryClient, modeloId: string) {
  // Re-sincroniza a rev do colab (o rollup no banco bumpa `modelos.rev`) — sem isto o próximo
  // Salvar do card compara `.eq('rev', revRef)` desatualizado e dá P0409 falso.
  qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
  qc.invalidateQueries({ queryKey: ["mo-resumo", modeloId] });
  qc.invalidateQueries({ queryKey: ["plan-custo-unit", modeloId] });
  qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
  qc.invalidateQueries({ queryKey: ["mo-resumo-list"] });
  // Cross-invalidation (bidirecionalidade c/ o Desenvolvimento, spec 2026-08-11): sem isto o
  // Dev não ficava sabendo de aprovações feitas aqui sem refetch manual.
  qc.invalidateQueries({ queryKey: ["modelo-mo-resumo"] });
  // Reprovar MO pode REGREDIR o card no kanban (Fase 2) — refresca o board de Desenvolvimento.
  qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
}

function PlanejamentoPage() {
  const qc = useQueryClient();
  const navigate = useNavigate({ from: Route.fullPath });
  const [search, setSearch] = useState("");
  const [fStatus, setFStatus] = useFilterState("planejamento", "Status", []); // multi: [] = todos os status
  const [fLacrado, setFLacrado] = useFilterState("planejamento", "Lacrado", []); // multi: Sim/Não; [] = todos
  const [fMolde, setFMolde] = useFilterState("planejamento", "Molde", []); // multi: os moldes digitados nos cards; [] = todos
  const [fEstilista, setFEstilista] = useFilterState("planejamento", "Estilista", []);
  const [fSemana, setFSemana] = useFilterState("planejamento", "Lançamento nº", []);
  // Lançamento configurável (Cadastro › Atributos): o filtro compara o NÚMERO gravado e mostra o NOME.
  const { lista: lancamentos } = useLancamentoOpcoes();
  const [fMes, setFMes] = useFilterState("planejamento", "Mês de Planejamento", []);
  const [fAno, setFAno] = useFilterState("planejamento", "Ano", []);
  const [fGrupo, setFGrupo] = useFilterState("planejamento", "Grupo", []);
  const [fCat, setFCat] = useFilterState("planejamento", "Categoria", []);
  const [fSubcolecao, setFSubcolecao] = useFilterState("planejamento", "Subcoleção", []);
  const [fSub1, setFSub1] = useFilterState("planejamento", "Subcategoria", []);
  const [fRep, setFRep] = useFilterState("planejamento", "Repetição", []);
  const [fOrigem, setFOrigem] = useFilterState("planejamento", "Origem", []);
  const [fColecao, setFColecao] = useFilterState("planejamento", "Coleção", []);
  const [fLancamento, setFLancamento] = useFilterState("planejamento", "Lançamento", []); // multi: [] = todos
  const [fEtapaKanban, setFEtapaKanban] = useFilterState("planejamento", "Etapa do kanban", []); // multi: [] = todas
  // Fechamento de custo/preço (Task 5): 3 filtros separados Fechado/Aberto; [] = todos.
  const [fCustoFechado, setFCustoFechado] = useFilterState("planejamento", "Custo fechado", []);
  const [fPrecoVarejoFechado, setFPrecoVarejoFechado] = useFilterState("planejamento", "Preço varejo fechado", []);
  const [fPrecoAtacadoFechado, setFPrecoAtacadoFechado] = useFilterState("planejamento", "Preço atacado fechado", []);
  const [openId, setOpenId] = useState<string | null>(null);
  // PR-GRADE-2 — seção que o Sheet abre ao nascer (botão "Editar a grade no Sheet" da Lista tipo Excel; Sheet lateral, NÃO troca de página).
  // Só vale para a abertura feita por esse botão: limpa ao fechar (as aberturas normais — cards, deep-link — nunca a trazem).
  const [secaoInicial, setSecaoInicial] = useState<string | null>(null);
  // Presença por campo NO CANVAS (ring nos campos inline dos cards — preço/data de lançamento).
  // Canal único por página (barato); o campoFocado codifica `<campo>:<modeloId>` do card focado.
  // Reforço de segurança S1 (achado S1): o canal leva a LOJA ATIVA no nome — presença/broadcast não passam por RLS, e o
  // canal fixo antigo mostrava nomes e o card/campo em edição de OUTRAS lojas. Sem loja resolvida = canal desligado.
  const tenantIdCanvas = useActiveTenantId();
  const [campoFocadoCanvas, setCampoFocadoCanvas] = useState<string | null>(null);
  const colabScopeRef = useRef<HTMLDivElement>(null);
  const { presentes: presentesCanvas } = useColabPresencaPagina({
    canal: tenantIdCanvas ? `colab-canvas:planejamento:${tenantIdCanvas}` : null,
    campoFocado: campoFocadoCanvas,
  });
  // Deep-link `?modelo=<id>` (ver Route.validateSearch acima) — abre o card uma vez ao montar;
  // não reabre se o usuário fechar e a URL ainda tiver o param (evita reabrir sozinho).
  const modeloParam = Route.useSearch({ select: (s) => s.modelo });
  const deepLinkAbertoRef = useRef(false);
  useEffect(() => {
    if (modeloParam && !deepLinkAbertoRef.current) {
      deepLinkAbertoRef.current = true;
      setOpenId(modeloParam);
    }
  }, [modeloParam]);
  const [openNew, setOpenNew] = useState(false);
  const [openBatch, setOpenBatch] = useState(false);
  const [openBulk, setOpenBulk] = useState(false);
  // Seleção múltipla SEM "modo": o checkbox fica sempre à mostra no card (pedido do dono) e a barra
  // de ações em massa aparece quando há ≥1 selecionado.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const isMobile = useIsMobile();
  // Visão da tela: "cards" (padrão) | "lista" (grade tipo Excel). Persistida por usuário (`user_ui_prefs`). No celular a grade não abre:
  // força Cards (e avisa se a preferência salva era Lista).
  const [visaoPref, setVisaoPref] = useUserPref("filtro", "planejamento", "visao", ["cards"]);
  const visaoSalva: "cards" | "lista" = visaoPref[0] === "lista" ? "lista" : "cards";
  const visao: "cards" | "lista" = isMobile ? "cards" : visaoSalva;
  const avisoListaMobile = isMobile && visaoSalva === "lista";
  // Rascunho da Lista: trocar de visão (Cards), a busca, QUALQUER filtro ou o escopo do "Editar Fam." muda/esvazia a lista e a grade
  // DESCARTARIA o que não foi salvo → pede confirmação (`proteger`); com a Lista limpa, roda direto. A grade avisa `aoMudarSujo`.
  const guarda = useGuardaTrocaLista("produtos");
  const toggleSel = (id: string) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectAllFiltered = () => setSelected(new Set(sorted.map((m) => m.id)));
  const clearSel = () => setSelected(new Set());
  // Cards do Planejamento alimentam o Plan. Tecido (subcoleção/semana/BOM/exclusão) → refresca o
  // cache dele junto (espelha o `invalidarDownstream` do OTB; sem isso a Plan. Tecido aberta na
  // sessão fica presa no cache até remontar).
  const invalidarPlanTecido = () =>
    qc.invalidateQueries({ predicate: (q) => typeof q.queryKey?.[0] === "string" && (q.queryKey[0] as string).startsWith("plan-tecido") });
  const [confirmBulkDel, setConfirmBulkDel] = useState(false);
  const bulkDel = useMutation({
    mutationFn: () => {
      // Pedidos de compra ainda não conferidos (carregando ou erro de leitura): NÃO exclui às cegas (o diálogo já não oferece; esta é a segunda guarda).
      if (!portaoOc.liberado) throw new RecusaEsperadaError(portaoOc.aviso ?? "Aguarde a conferência dos pedidos de compra.");
      // m2 (final-review) — o `.delete().in("id", ids)` incluindo os travados fazia o banco recusar o lote INTEIRO (a recusa vale por STATEMENT). Os travados pela Integração, os produtos FECHADOS
      // (lacrado; o banco recusa `lacrado_card_excluir`) e os cards com produto em PEDIDO DE COMPRA (`card_com_oc`) saem da lista ANTES do delete — os demais excluem normalmente; o toast final soma quantos ficaram de fora.
      return excluirCardsEmLote({
        ids: selected,
        integracao: (id) => !!estadosIntegracao[id],
        fechado: (id) => lacradoPorId.get(id) === true,
        comOc: (id) => cardsComOc.porId.has(id),
        deletar: (ids) => supabase.from("modelos").delete().in("id", ids),
      });
    },
    onSuccess: ({ excluidos, travados, fechados, comOc }) => {
      if (excluidos > 0) toast.success(`${excluidos} card(s) excluído(s)`);
      const aviso = textoNaoExcluidos({ travadosIntegracao: travados, fechados, comOc });
      if (aviso) toast.warning(aviso);
      clearSel(); setConfirmBulkDel(false);
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
      invalidarPlanTecido();
    },
    // Falhou (ex.: o lacre chegou entre a leitura e o DELETE e o banco recusou o lote todo): mostra o erro, relê a lista e MANTÉM a seleção — na próxima tentativa o fechado já sai do lote.
    onError: (e: any) => { setConfirmBulkDel(false); toast.error(mensagemErro(e, "Erro ao excluir os cards")); aoFalharExcluirEmLote(qc); },
  });
  // Mover a seleção para um mix (update direto via RLS — precedente BulkEditDialog).
  const bulkMoverMix = useMutation({
    mutationFn: async (mixId: string | null) => {
      const ids = [...selected];
      if (!ids.length) return;
      const { error } = await supabase.from("modelos").update({ mix_id: mixId } as any).in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Cards movidos.");
      clearSel(); setMixMassaOpen(false);
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["colecao-mixes-nomes"] });
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao mover os cards")),
  });
  // MO por serviço (spec 2026-08-06): aprovar/reprovar por linha vive no editor do detalhe
  // (`MaoObraEditor`, dentro do card aberto). O card FECHADO mostra o badge agregado (derivado
  // de `modelo_mo_resumo.estado`) e, na variante completa, a seção expandida `MoListaSection`
  // (spec 2026-08-11, Task 2) — aprovar/reprovar POR SERVIÇO direto da lista, sem abrir o card.
  const aprovarServicoMOLista = useMutation({
    mutationFn: async ({ modeloId, linhaId, aprovado, motivo }: { modeloId: string; linhaId: string; aprovado: boolean; motivo?: string }) => {
      const { error } = await supabase.rpc("aprovar_servico_mo" as any, {
        _modelo_id: modeloId, _linha_id: linhaId, _aprovado: aprovado, _motivo: motivo ?? null,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.aprovado ? "Mão de obra aprovada." : "Mão de obra reprovada.");
      invalidarAposAprovarMO(qc, vars.modeloId);
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Não foi possível atualizar a mão de obra.")),
  });
  // Lançar/cancelar direto do card (botão foguete) — mesma RPC do detalhe (gate no servidor).
  const lancarCard = useMutation({
    mutationFn: async ({ id, data, send }: { id: string; data: string | null; send: boolean }) => {
      const { error } = await supabase.rpc("lancar_modelo" as any, { _modelo_id: id, _data_lancamento: send ? data : null, _send: send });
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      toast.success(v.send ? "Modelo lançado" : "Lançamento cancelado");
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["lancamentos-cards"] });
      qc.invalidateQueries({ queryKey: ["sidebar-badges"] });
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao lançar")),
  });
  // [camada C2 · P-263 A] CANCELAR o lançamento (foguete verde do card) desfaz: pede "Tem certeza?" antes. Lançar segue direto.
  const { pedir: pedirConfirmacao, dialog: dialogConfirmacao } = useConfirmacao();
  // "Lançar selecionados" (spec 2026-12-03 parte D): NÃO é update de campo — chama `lancar_modelo` card a card (só os elegíveis, ver
  // `particionarLancaveis`). O servidor re-valida e pode recusar um card: o erro é capturado POR CARD e o lote segue (sem toast por card).
  const lancarEmMassa = useMutation({
    mutationFn: async (itens: Array<{ id: string; data: string }>) => {
      let lancados = 0;
      const erros: unknown[] = [];
      for (const it of itens) {
        const { error } = await supabase.rpc("lancar_modelo" as any, { _modelo_id: it.id, _data_lancamento: it.data, _send: true });
        if (error) erros.push(error); else lancados++;
      }
      return { lancados, erros };
    },
    onSuccess: ({ lancados, erros }) => {
      if (lancados > 0) toast.success(lancados === 1 ? "1 produto lançado." : `${lancados} produtos lançados.`);
      if (erros.length > 0) {
        toast.error(`${erros.length} ${erros.length === 1 ? "produto não foi lançado" : "produtos não foram lançados"}: ${mensagemErro(erros[0], "o servidor recusou o lançamento")}`);
      }
      clearSel();
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["lancamentos-cards"] });
      qc.invalidateQueries({ queryKey: ["sidebar-badges"] });
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao lançar os selecionados")),
  });
  // Preço de venda editável DIRETO no card (novo desenho tabulado, set/2026). Update pontual em
  // `modelos.preco_venda` (molde do `bulkMoverMix`/`lancarCard`: RLS tenant-scope; o gate de
  // permissão é o trigger `fn_modelo_preco_venda_gate`, que exige criacao_planejamento:preco_venda).
  // Same-field, mesmo destino do preço do Sheet. Sem `.eq("rev")` (last-write-wins como as outras
  // mutations pontuais da página); o Sheet aberto detecta o bump de rev no próximo refetch. Invalida
  // a lista + o custo unitário (o preço efetivo/markup do card sai de piFor→custoMap+preco_venda).
  const salvarPrecoVenda = useMutation({
    mutationFn: async ({ id, preco }: { id: string; preco: number | null }) => {
      const { error } = await supabase.from("modelos").update({ preco_venda: preco }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["plan-custo-unit"] });
      qc.invalidateQueries({ queryKey: ["modelo", v.id] });          // re-sync rev do Sheet/colab
      qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] }); // identidade compartilhada Plan.↔Dev
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Não foi possível salvar o preço de venda.")),
  });
  // Revenda: o "preço de venda" do card grava o PREÇO DE VAREJO FIXO (set/2026 — antes convertia p/
  // markup e o arredondamento fazia "298"→"297,84"). A RPC `salvar_precos_fixo_produto_acabado` grava
  // o preço EXATO e limpa o markup do canal varejo (o preço manda); o recompute do servidor respeita
  // o fixo. NUNCA grava modelos.preco_venda direto (seria sobrescrito pelo recompute).
  const salvarPrecoVarejoRevenda = useMutation({
    mutationFn: async ({ produtoId, precoVarejo }: { produtoId: string; precoVarejo: number | null }) => {
      // Toca SÓ o canal varejo (o atacado fica intacto). precoVarejo null = destrava (volta a derivar).
      const { error } = await supabase.rpc("salvar_precos_fixo_produto_acabado" as any, {
        _produto_id: produtoId, _tocar_atacado: false, _preco_atacado_fixo: null,
        _tocar_varejo: true, _preco_varejo_fixo: precoVarejo,
      });
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] }); // identidade compartilhada Plan.↔Dev
      qc.invalidateQueries({ queryKey: ["plan-custo-unit"] });
      qc.invalidateQueries({ queryKey: ["plan-revenda-markups"] });
      qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
      void v;
    },
    onError: (e: any) => {
      // m1 (final-review) — 42501 `integracao_travado:preco_venda` refeta `["integracao-estado", tenantId]`
      // pra o PRÓXIMO Salvar já vir com `precoTravado` certo (mirror de `usePlanejamentoSave.ts` onError).
      invalidarEstadoSeTravado(qc, e);
      toast.error(mensagemErro(e, "Não foi possível salvar o preço de venda."));
    },
  });
  // n2 (Integração, D14): importado — espelho de `salvarPrecoVarejoRevenda` (mesma RPC, gravador PRÓPRIO
  // `salvar_precos_fixo_produto_importado`), pra o card do canvas parar de mandar o importado pro gravador da
  // revenda (que dava "Aguarde o produto de revenda carregar" — o importado nunca tem linha em produtos_acabados).
  const salvarPrecoVarejoImportado = useMutation({
    mutationFn: async ({ produtoId, precoVarejo }: { produtoId: string; precoVarejo: number | null }) => {
      const { error } = await supabase.rpc("salvar_precos_fixo_produto_importado" as any, {
        _produto_id: produtoId, _tocar_atacado: false, _preco_atacado_fixo: null,
        _tocar_varejo: true, _preco_varejo_fixo: precoVarejo,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      for (const k of ["modelos-planejamento", "modelos-desenvolvimento", "plan-custo-unit", "produtos-importados"]) {
        void qc.invalidateQueries({ queryKey: [k] });
      }
    },
    onError: (e: any) => {
      invalidarEstadoSeTravado(qc, e);
      toast.error(mensagemErro(e, "Não foi possível salvar o preço de venda."));
    },
  });
  // Default: agrupa por Tecido (nível 1) > Categoria (nível 2).
  const agrup = useAgrupamentoState("criacao-planejamento", ["tecido"]);
  const groupByCat = agrup.isOn("categoria");
  const groupByLinha = agrup.isOn("linha");
  const groupBySub1 = agrup.isOn("sub1");
  const groupByRep = agrup.isOn("repeticao");
  const groupByCatTecido = agrup.isOn("cat-tecido");
  const groupByTecido = agrup.isOn("tecido");
  const groupByOrigem = agrup.isOn("origem");
  // Agrupar por Mix (eixo mais AMPLO — nível 1 quando ligado). Pertencimento único.
  const groupByMix = agrup.isOn("mix");
  // Editar Mix no Plan. Produto: popover de escopo (coleção+subcoleção, ligado ao filtro) + dialog.
  const [escopoOpen, setEscopoOpen] = useState(false);
  const [mixDialogOpen, setMixDialogOpen] = useState(false);
  const [mixMassaOpen, setMixMassaOpen] = useState(false);
  // Grupos EXPANDIDOS (por caminho único pai/filho). Vazio = todos RECOLHIDOS —
  // default pedido pelo dono (ago/2026): a lista abre com os grupos fechados.
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const toggleGroup = (path: string) =>
    setExpandedGroups((prev) => {
      const n = new Set(prev);
      if (n.has(path)) n.delete(path); else n.add(path);
      return n;
    });
  // Planejamento sempre abre com 5 colunas (não persiste a escolha entre acessos).
  // Abre com 4 colunas (era 5): o card TABULADO (set/2026) é mais informativo e precisa de mais
  // largura — a data de lançamento (dd/mm/aaaa) + foguete não cabem confortáveis em 5 col. O
  // usuário ainda pode escolher 5+ no seletor de colunas (não persiste — alwaysReset).
  const [cols, setCols] = useGridCols("planejamento", 4, true);
  const gridRef = useRef<HTMLDivElement>(null);
  const compact = useCompactCards(gridRef, cols);
  const fl = useFieldLabels();

  // As 7 listas de opção do Planejamento (mesmas queryKeys/queryFns de antes — cache
  // compartilhado com o detalhe do card via `usePlanejamentoOpts`, sem refetch duplo).
  const { estilistas, linhas, meses, anos, grupos, categorias, artigos } = usePlanejamentoOpts();

  const { isModuleEnabled } = useTenantModules();
  const otbOn = isModuleEnabled("otb");
  // [modularidade P-252 A] o CQ liberado só é exigido para Lançar com o módulo Produção (como o servidor, `lancar_modelo`).
  const cqExigido = isModuleEnabled("producao");
  // Selo da etapa (F2): board/requisitos/chave da loja — `select("*")`, tolera banco sem a F1 (= chave desligada).
  const { cfg: kanbanCfg, ligado: kanbanLigado } = useKanbanConfig();
  // Opções do filtro "Etapa do kanban": Planejamento → colunas do board NA ORDEM da loja → Lançado
  // (mesmos rótulos do selo, `etapaKanbanFiltroOpts` — não depende das condições, só do board).
  const etapaKanbanOpts = useMemo(() => etapaKanbanFiltroOpts(kanbanCfg), [kanbanCfg]);
  const { data: colecoesList = [] } = useQuery({
    queryKey: ["otb-colecoes-opts"],
    enabled: otbOn,
    queryFn: async () => {
      const { data } = await supabase.from("colecoes").select("id, nome, mes_id, ano_id").order("nome");
      return (data ?? []) as { id: string; nome: string; mes_id: string | null; ano_id: string | null }[];
    },
  });
  const { data: sub1Opts = [] } = useQuery({
    queryKey: ["opt", "subcategorias1_produto"],
    queryFn: async () => {
      const { data, error } = await supabase.from("subcategorias1_produto").select("id, nome, categoria_id").order("nome");
      if (error) throw error;
      return (data ?? []) as SubOpt[];
    },
  });
  const { data: sub2Opts = [] } = useQuery({
    queryKey: ["opt", "subcategorias2_produto"],
    queryFn: async () => {
      const { data, error } = await supabase.from("subcategorias2_produto").select("id, nome, categoria_id").order("nome");
      if (error) throw error;
      return (data ?? []) as SubOpt[];
    },
  });

  const { data: modelos = [] } = useQuery({
    queryKey: ["modelos-planejamento"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("modelos")
        .select("id, nome, ref, ref_auto, estilista_id, linha_id, colecao, colecao_id, colecoes(nome), subcolecao, semana, mes_id, ano_id, categoria_principal_id, subcategoria1_id, status_planejamento, lacrado, lacrado_em, lacrado_por_nome, molde, fotos_modelo, fotos_referencia, desenho_tecnico_url, croqui_url, observacoes_gerais, versao, modelo_base_id, preco_venda, markup_editado, origem, tecidos_planejados, mix_id, lancado, custo_terceirizados_previsto, custo_terceirizados_aprovado, data_lancamento, data_lancamento_real, observacoes_mao_obra, motivo_reprovacao_mao_obra, status_desenvolvimento, ordem_criacao_enviada, custo_fechado_em, preco_varejo_fechado_em, preco_atacado_fechado_em, modelo_tecidos(artigo_id, numero, tipo)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      // [modularidade R11] `colecao` = rótulo (nome do OTB, senão o texto): filtro, opções e card veem o que só tem `colecao_id`.
      // Tecido 1 principal (sem substitutos) p/ os agrupamentos Tecido/Categoria de tecido; o embed cru não segue adiante.
      const comTecido1 = ((data ?? []) as unknown as (Modelo & { modelo_tecidos?: ModeloTecidoEmbed[] | null })[]).map(
        ({ modelo_tecidos, ...m }) => ({ ...m, artigo_tecido1: artigoTecido1DoEmbed(modelo_tecidos) }),
      );
      return comRotuloColecaoLista(comTecido1 as Modelo[]);
    },
  });

  // Mixes (Agrupamento por Mix): nome por id, p/ o splitter byMix e o editor.
  const { data: mixes = [] } = useQuery({
    queryKey: ["colecao-mixes-nomes"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("colecao_mixes" as any)
        .select("id, nome, colecao_id, subcolecao")
        .order("ordem");
      if (error) throw error;
      return (data ?? []) as unknown as { id: string; nome: string; colecao_id: string | null; subcolecao: string | null }[];
    },
  });
  const mixNomeMap = useMemo(() => Object.fromEntries(mixes.map((m) => [m.id, m.nome])), [mixes]);
  // nome da coleção → id (dos próprios modelos; fColecao guarda o NOME). Cobre o escopo do Editar Mix.
  const colecaoIdPorNome = useMemo(() => {
    const m: Record<string, string> = {};
    for (const md of modelos) if (md.colecao && md.colecao_id) m[md.colecao] = md.colecao_id;
    return m;
  }, [modelos]);
  // subcoleções por nome de coleção (dos modelos) — p/ o dropdown de escopo encadeado.
  const subcolecoesPorColecao = useMemo(() => {
    const m: Record<string, Set<string>> = {};
    for (const md of modelos) if (md.colecao && md.subcolecao) (m[md.colecao] ??= new Set()).add(md.subcolecao);
    return m;
  }, [modelos]);

  const modeloIdsAll = useMemo(() => modelos.map((m) => m.id).sort(), [modelos]);

  // Custo unitário (real senão previsto) e grade planejada por modelo — p/ o preço
  // efetivo e o "poder de venda" (preço × grade).
  const { data: custoMap = {} } = useQuery({
    queryKey: ["plan-custo-unit", modeloIdsAll],
    enabled: modeloIdsAll.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("custo_unitario_modelos" as any, { _ids: modeloIdsAll });
      if (error) throw error;
      return (data ?? {}) as Record<string, { previsto: number; real: number; confirmado: boolean }>;
    },
  });
  // Markups de revenda (moram em produtos_acabados, não em modelos) — p/ o card do canvas mostrar o
  // markup de VAREJO da revenda (não o markup interno, enganoso) e editar o preço → recalcular o
  // mk_varejo. Mapa modelo_id → {produtoId, mkAtacado, mkVarejo}. Só os modelos de revenda visíveis.
  const { data: revendaMap = {} } = useQuery({
    queryKey: ["plan-revenda-markups", modeloIdsAll],
    enabled: modeloIdsAll.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("produtos_acabados" as any)
        .select("id, modelo_id, markup_atacado, markup_varejo").in("modelo_id", modeloIdsAll);
      if (error) throw error;
      const map: Record<string, { produtoId: string; mkAtacado: number | null; mkVarejo: number | null }> = {};
      for (const r of (data ?? []) as any[]) {
        if (r.modelo_id) map[r.modelo_id] = { produtoId: r.id, mkAtacado: r.markup_atacado, mkVarejo: r.markup_varejo };
      }
      return map;
    },
  });
  // n2 (Integração, D14): o importado grava o preço pelo gravador PRÓPRIO — mapa modelo_id → produto importado (antes o card
  // mandava o importado para o gravador da revenda e dava "Aguarde o produto de revenda carregar").
  const { data: importadoMap = {} } = useQuery({
    queryKey: ["plan-importado-produtos", modeloIdsAll],
    enabled: modeloIdsAll.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("produtos_importados" as any).select("id, modelo_id").in("modelo_id", modeloIdsAll);
      if (error) throw error;
      const map: Record<string, string> = {};
      for (const r of (data ?? []) as unknown as { id: string; modelo_id: string | null }[]) if (r.modelo_id) map[r.modelo_id] = r.id;
      return map;
    },
  });
  const estadosIntegracao = useIntegracaoEstados();
  // Produto fechado (lacrado) por card: o Excluir em lote os separa antes do DELETE e o diálogo diz o que fica.
  const lacradoPorId = useMemo(() => new Map(modelos.map((m) => [m.id, m.lacrado === true])), [modelos]);
  // Deploy E (b): cards com produto em PEDIDO DE COMPRA (o banco recusa excluir: `card_com_oc`). UMA leitura da lista toda (`modeloIdsAll`, já ordenada) serve ao Excluir de cada card e ao lote.
  // `portaoOc`: carregando ou com erro de leitura, o Excluir fica travado — a leitura que falha nunca vira "sem OC".
  const cardsComOc = useCardsComOc(modeloIdsAll);
  const portaoOc = portaoConferenciaOc(cardsComOc);
  const divisaoExclusao = dividirParaExcluir(selected, { integracao: (id) => !!estadosIntegracao[id], fechado: (id) => lacradoPorId.get(id) === true, comOc: (id) => cardsComOc.porId.has(id) });
  const confirmarExclusao = textoConfirmarExclusaoEmLote(divisaoExclusao);
  // Estado da MO por serviço (badge do card) — derivado do resumo (`modelo_mo_resumo.estado`):
  // sem_servico | pendente | reprovada | aprovada. Substitui o antigo badge do flag
  // `custo_terceirizados_aprovado` (2 estados) por 4 estados. Sem custo exposto: só `estado`.
  // `linhas[]` (spec 2026-08-11, Task 2) alimenta a seção expandida de MO no card completo —
  // já vem mascarada (valor NULL) p/ quem não vê custos, mesmo shape do `moResumo` de `ModeloDialog`.
  const { data: moResumoLista = {} } = useQuery({
    queryKey: ["mo-resumo-list", modeloIdsAll],
    enabled: modeloIdsAll.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("modelo_mo_resumo" as any, { _ids: modeloIdsAll });
      if (error) throw error;
      return (data ?? {}) as Record<string, { estado: string; total: number | null; total_aprovado: number | null; linhas: MoLinha[] }>;
    },
  });
  const { data: gradeByModelo = {} } = useQuery({
    queryKey: ["plan-grade-total", modeloIdsAll],
    enabled: modeloIdsAll.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("modelo_grades").select("modelo_id, grade_total").in("modelo_id", modeloIdsAll);
      if (error) throw error;
      const m: Record<string, number> = {};
      for (const r of (data ?? []) as any[]) m[r.modelo_id] = (m[r.modelo_id] ?? 0) + Number(r.grade_total ?? 0);
      return m;
    },
  });
  // Total de peças REAL (após a Grade Real do CQ) por modelo — cad_grades.grade_total_real somado,
  // SÓ quando o CQ está LIBERADO (`cqLiberado` = Pré confirmado E, se há serviço pós-costura ativo,
  // Pós confirmado; SSOT `@/lib/cq-status`, mesmo gate do `cqProntoMap` abaixo). Antes disso o card
  // mostra a estimativa (grade planejada, `gradeByModelo`) em laranja; com o CQ liberado, a real em
  // preto — coerente com "a grade real só é autoritativa quando o modelo está liberado" (invariante
  // #6), sem pintar de "real" um modelo cujo acabamento ainda não passou. Liga por cad.modelo_id.
  const { data: pecasRealByModelo = {} } = useQuery({
    queryKey: ["plan-grade-real", modeloIdsAll],
    enabled: modeloIdsAll.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cad")
        .select("modelo_id, controle_qualidade(status, status_pos), producao_terceirizados(ativo, categorias_terceirizado(etapa)), cad_grades(grade_total_real)")
        .in("modelo_id", modeloIdsAll);
      if (error) throw error;
      // real só vale com o CQ liberado (Pré + Pós se houver) — fonte única com o Dashboard Comercial
      return pecasReaisLiberadas((data ?? []) as any[]);
    },
  });
  // CQ liberado por modelo (Pré + Pós se há serviço pós-costura) → "pronto para lançar".
  // Reusa o SSOT `cqLiberado` (@/lib/cq-status) sobre o CAD embedado, p/ não divergir do
  // gate do setor Lançamento. Map modelo_id → boolean (CQ liberado, ainda sem olhar lançado).
  const { data: cqProntoMap = {} } = useQuery({
    queryKey: ["plan-cq-pronto", modeloIdsAll],
    enabled: modeloIdsAll.length > 0 && cqExigido,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cad")
        .select("modelo_id, controle_qualidade(status, status_pos), producao_terceirizados(ativo, categorias_terceirizado(etapa))")
        .in("modelo_id", modeloIdsAll);
      if (error) throw error;
      const m: Record<string, boolean> = {};
      for (const row of (data ?? []) as any[]) if (row.modelo_id) m[row.modelo_id] = cqLiberado(row);
      return m;
    },
  });
  // "lançado" | "pronto" | null — p/ filtro e badge. "pronto" = mesmo gate do botão
  // Lançar: valor dos serviços externos aprovado E, só com o módulo Produção, CQ liberado; e ainda não lançado.
  const lancStatusDe = (m: Modelo): "lancado" | "pronto" | null => {
    if (m.lancado) return "lancado";
    const cqOk = !!(cqProntoMap as Record<string, boolean>)[m.id];
    return prontoParaLancar({ cqExigido, cqLiberado: cqOk, moAprovada: !!(m as any).custo_terceirizados_aprovado }) ? "pronto" : null;
  };

  // Botão "Lançar selecionados": particiona, avisa dos pulados e confirma ANTES de lançar (lançar muda o status do produto em N cards).
  const lancarSelecionados = () => {
    const { elegiveis, pulados } = particionarLancaveis(
      modelos.filter((m) => selected.has(m.id)),
      lancStatusDe,
      (m) => (m as any).data_lancamento_real as string | null,
    );
    const aviso = textoAvisoLancarPulados(pulados, cqExigido);
    if (elegiveis.length === 0) { toast.warning(aviso ?? "Nenhum produto selecionado."); return; }
    if (aviso) toast.warning(aviso);
    const n = elegiveis.length;
    pedirConfirmacao({
      titulo: `Lançar ${n} ${n === 1 ? "produto" : "produtos"}?`,
      descricao: `${n === 1 ? "O produto passa" : "Os produtos passam"} a constar como lançado${n === 1 ? "" : "s"}, cada um com a sua data de lançamento. O servidor confere cada um e pode recusar algum.`,
      confirmar: "Lançar", cancelar: "Cancelar", destrutivo: false,
      onConfirmar: () => lancarEmMassa.mutate(elegiveis.map((e) => ({ id: e.item.id, data: e.data }))),
    });
  };

  const colecoes = useMemo(() => {
    const s = new Set<string>();
    modelos.forEach((m) => m.colecao && s.add(m.colecao));
    return Array.from(s).sort();
  }, [modelos]);

  const subcolecoes = useMemo(() => {
    const s = new Set<string>();
    modelos.forEach((m) => m.subcolecao && s.add(m.subcolecao));
    return Array.from(s).sort();
  }, [modelos]);

  // Escopo do mix no Plan. Produto = LIGADO ao filtro (bidirecional). Definido quando o filtro
  // tem exatamente 1 coleção + 1 subcoleção. O popover de escopo lê/escreve fColecao/fSubcolecao.
  const escopoCol = fColecao.length === 1 ? fColecao[0] : "";
  const escopoSub = fSubcolecao.length === 1 ? fSubcolecao[0] : "";
  const escopoMixDefinido = !!escopoCol && !!escopoSub;
  const escopoColId = escopoCol ? (colecaoIdPorNome[escopoCol] ?? null) : null;
  // "Editar Fam." também FILTRA a tela por coleção/subcoleção (muda a lista da Lista): passa pela mesma guarda do rascunho.
  const setEscopoCol = guarda.proteger((nome: string) => {
    setFColecao(nome ? [nome] : []);
    setFSubcolecao([]);
  });
  const setEscopoSub = guarda.proteger((nome: string) => setFSubcolecao(nome ? [nome] : []));
  const abrirEditarMix = () => { if (escopoMixDefinido && escopoColId) { setEscopoOpen(false); setMixDialogOpen(true); } };

  // Coleção comum dos cards selecionados (p/ o BulkEditDialog oferecer as subcoleções
  // certas sem exigir escolher Coleção). null se a seleção mistura coleções (ou nenhuma).
  const bulkColecaoId = useMemo(() => {
    if (!selected.size) return null;
    const byId = new Map(modelos.map((m) => [m.id, m]));
    const cols = new Set([...selected].map((id) => byId.get(id)?.colecao_id ?? null));
    return cols.size === 1 ? ([...cols][0] ?? null) : null;
  }, [selected, modelos]);

  const catGrupoMap = Object.fromEntries(categorias.map((c) => [c.id, c.grupo_id]));
  // Grupo (id→nome) + "é acessório?" p/ o agrupamento por tecido: o card não carrega grupo_id, deriva
  // pela cadeia categoria → grupo → nome. `ehGrupoAcessorio` é a fonte única da regra (inv. #13).
  const grupoMap: Record<string, string> = Object.fromEntries(grupos.map((g) => [g.id, g.nome]));
  const modeloEhAcessorio = (m: Modelo) =>
    ehGrupoAcessorio(grupoMap[catGrupoMap[m.categoria_principal_id ?? ""] ?? ""] ?? null);
  // CASCATA Grupo→Categoria (filtro): opções de Categoria = união das categorias dos
  // grupos marcados (nenhum grupo marcado = todas as categorias).
  const categoriasParaFiltro = !fGrupo.length ? categorias : categorias.filter((c) => fGrupo.includes(c.grupo_id ?? ""));
  // PODA: ao desmarcar/trocar Grupo, remove de fCat os ids que saíram da união acima —
  // idempotente (só remove, nunca reintroduz), evita filtro de Categoria "fantasma".
  useEffect(() => {
    const validos = new Set(categoriasParaFiltro.map((c) => c.id));
    const podado = fCat.filter((id) => validos.has(id));
    if (podado.length !== fCat.length) setFCat(podado);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fGrupo, categorias]);
  // "Repetição" = versão v2 em diante (cópia). O original (v1) é "único".
  const isRepeticao = (m: Modelo) => (m.versao ?? 1) > 1;
  const filtered = modelos.filter((m) => {
    // Lupa casa por nome OU REF (ref/ref_auto — a REF só é exibida a partir do
    // Desenvolvimento, mas ref_auto já existe desde a chegada lá). Mesma normalização
    // do nome (sem accent-fold — o filtro de nome também não normaliza acento).
    if (search) {
      const q = search.toLowerCase();
      const okNome = (m.nome ?? "").toLowerCase().includes(q);
      const okRef = (m.ref ?? "").toLowerCase().includes(q);
      const okRefAuto = (m.ref_auto ?? "").toLowerCase().includes(q);
      if (!okNome && !okRef && !okRefAuto) return false;
    }
    // Status / Lacrado / Molde: regra única de `@/lib/filtros-status-lacrado-molde` (o card com status NULL conta como "Em planejamento", como a tela o mostra).
    if (!passaStatusLacradoMolde(m, { status: fStatus, lacrado: fLacrado, molde: fMolde })) return false;
    if (fEstilista.length && !fEstilista.includes(m.estilista_id ?? "")) return false;
    if (fSemana.length && !fSemana.includes(m.semana ?? "")) return false;
    if (fMes.length && !fMes.includes(m.mes_id ?? "")) return false;
    if (fAno.length && !fAno.includes(m.ano_id ?? "")) return false;
    if (fGrupo.length && !fGrupo.includes((m.categoria_principal_id ? catGrupoMap[m.categoria_principal_id] : null) ?? "")) return false;
    if (fCat.length && !fCat.includes(m.categoria_principal_id ?? "")) return false;
    if (fColecao.length && !fColecao.includes(m.colecao ?? "")) return false;
    if (fSubcolecao.length && !fSubcolecao.includes(m.subcolecao ?? "")) return false;
    if (fSub1.length && !fSub1.includes(m.subcategoria1_id ?? "")) return false;
    if (fRep.length && !fRep.includes(isRepeticao(m) ? "rep" : "uni")) return false;
    if (fOrigem.length && !fOrigem.includes(m.origem ?? "interno")) return false;
    if (fLancamento.length && !fLancamento.includes(lancStatusDe(m) ?? "")) return false;
    // Etapa do kanban: MESMA fonte do selo (`etapaDoModelo`) — filtro e badge nunca divergem.
    if (fEtapaKanban.length && !fEtapaKanban.includes(etapaFiltroId(etapaDoModelo(m, kanbanCfg)))) return false;
    // Fechamento: a mesma regra do selo do Sheet (`*_fechado_em` preenchida = fechado).
    if (!passaFiltroFechamento(fCustoFechado, m, "custo")) return false;
    if (!passaFiltroFechamento(fPrecoVarejoFechado, m, "preco_varejo")) return false;
    if (!passaFiltroFechamento(fPrecoAtacadoFechado, m, "preco_atacado")) return false;
    return true;
  });

  const estMap = Object.fromEntries(estilistas.map((e) => [e.id, e.nome]));
  const catMap = Object.fromEntries(categorias.map((c) => [c.id, c.nome]));
  const sub1Map = Object.fromEntries(sub1Opts.map((s) => [s.id, s.nome]));
  const linhaMap = Object.fromEntries(linhas.map((l) => [l.id, l.nome]));
  const artigoMap = Object.fromEntries(artigos.map((a) => [a.id, a.nome]));
  // artigo → categoria de tecido (id + nome), p/ o agrupamento "Categoria de tecido".
  const artigoCatTecMap = Object.fromEntries(artigos.map((a) => [a.id, (a as any).categoria_tecido_id ?? null]));
  const catTecNomeMap = Object.fromEntries(
    artigos.filter((a) => (a as any).categoria_tecido_id).map((a) => [(a as any).categoria_tecido_id, (a as any).categorias_tecido?.nome ?? "—"]),
  );
  const linhaMarkupMap = Object.fromEntries(linhas.map((l) => [l.id, l.markup]));
  // Preço/markup efetivos de um modelo (custo × markup da linha → sugerido → venda).
  const piFor = (m: Modelo) => precoDoCard(m, custoMap as any, linhaMarkupMap);
  const mesMap = Object.fromEntries(meses.map((x) => [x.id, x.nome]));
  const anoMap = Object.fromEntries(anos.map((x) => [x.id, x.nome]));

  // Ordenação dos cards. Como nome/estilista/categoria/coleção/linha/status são
  // exibidos formatados (ou via mapa de id→nome), ordenamos pelo VALOR CRU usando
  // accessors. `sorted` substitui o array `filtered` na renderização e no agrupamento.
  // estMap/catMap/linhaMap são recriados a cada render (Object.fromEntries), logo
  // dependemos das listas estáveis (estilistas/categorias/linhas) p/ não recriar o
  // objeto de accessors — e assim o useMemo do useSort não recomputa em todo render.
  const sortAccessors = useMemo(() => ({
    estilista: (m: Modelo) => (m.estilista_id ? estMap[m.estilista_id] : null),
    categoria: (m: Modelo) => (m.categoria_principal_id ? catMap[m.categoria_principal_id] : null),
    linha: (m: Modelo) => (m.linha_id ? linhaMap[m.linha_id] : null),
    status: (m: Modelo) => statusMetaExibido(m.status_planejamento, m.lacrado, m.status_desenvolvimento).label,
    // versão do modelo (2+ = repetição); default 1. useSort compara numericamente.
    versao: (m: Modelo) => m.versao ?? 1,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [estilistas, categorias, linhas]);
  // `opts` precisa ser estável (referência) — senão o useMemo interno do useSort,
  // que tem `opts` nas deps, recomputa a ordenação a cada render.
  const sortOpts = useMemo(() => ({ accessors: sortAccessors }), [sortAccessors]);
  const s = useSort(filtered, sortOpts);
  const sorted = s.sorted;

  // Resumo (poder de venda = Σ preço efetivo × grade; markup médio real = média
  // aritmética do markup real dos que o têm) — de uma lista qualquer de modelos.
  const computeResumo = (items: Modelo[]) => {
    let poder = 0, somaMk = 0, nMk = 0;
    for (const m of items) {
      const p = piFor(m);
      poder += p.efetivo * numOr0((gradeByModelo as any)[m.id]);
      if (p.markupReal > 0) { somaMk += p.markupReal; nMk++; }
    }
    return { poder, qtd: items.length, markupMedio: nMk > 0 ? somaMk / nMk : 0 };
  };
  const resumo = computeResumo(sorted);

  // Sentinela "__none__" = ordem padrão. (Radix Select v2 PROÍBE SelectItem com
  // value "" — daí o sentinela.) Como não existe accessor "__none__" nem campo
  // homônimo no Modelo, useSort lê undefined p/ todos → comparador estável →
  // devolve a ordem original (created_at desc da query). Tratamos como "sem ordenação".
  const SORT_NONE = "__none__";
  const SORT_COLS: { key: string; label: string }[] = [
    { key: SORT_NONE, label: "Padrão" },
    { key: "nome", label: "Nome" },
    { key: "estilista", label: fl("estilista") },
    { key: "colecao", label: fl("colecao") },
    { key: "categoria", label: "Categoria" },
    { key: "linha", label: "Linha" },
    { key: "semana", label: "Lançamento" },
    { key: "status", label: "Status" },
    { key: "versao", label: "Versão" },
  ];

  const renderCard = (m: Modelo) => (
    <div key={m.id} className={`relative ${GRID_CARROSSEL_ITEM_CLASS}`}>
      <div className="absolute left-2 top-2 z-10">
        <Checkbox checked={selected.has(m.id)} onCheckedChange={() => toggleSel(m.id)} className="bg-background/80 shadow-sm" />
      </div>
      <ModeloCard
        modelo={m}
        estilistaNome={m.estilista_id ? estMap[m.estilista_id] : null}
        categoriaNome={m.categoria_principal_id ? catMap[m.categoria_principal_id] : null}
        linhaNome={m.linha_id ? linhaMap[m.linha_id] : null}
        colecaoNome={m.colecao || null}
        custo={(() => { const p = piFor(m); return p.custo > 0 ? p.custo : null; })()}
        custoReal={!!(custoMap as any)[m.id]?.confirmado}
        markup={(() => {
          // Revenda: o markup exibido é o de VAREJO da revenda (não o markup interno, que é
          // irrelevante p/ produto comprado). Se o markup gravado é null (preço FIXO — set/2026), DERIVA
          // do preço real ÷ base (= custo previsto + MO), espelhando o Sheet. Manufaturado: markup interno.
          if (ehOrigemComprada(m.origem)) {
            const mk = (revendaMap as any)[m.id]?.mkVarejo;
            if (mk != null) return mk;
            const c = (custoMap as any)[m.id];
            const base = (Number(c?.previsto) || 0) + (Number(c?.mao_obra_previsto) || 0);
            return (m as any).preco_venda != null ? markupDePreco(base, (m as any).preco_venda) : null;
          }
          const p = piFor(m); return p.markupExibir > 0 ? p.markupExibir : null;
        })()}
        preco={(() => { const p = piFor(m); return p.efetivo > 0 ? p.efetivo : null; })()}
        maoObra={(() => {
          // MO exibida = a mão de obra PLANEJADA do modelo (Σ modelo_servico_mo), que bate com o
          // badge "MO aprovada/pendente" e a linha detalhada. NÃO usar `mao_obra_real` da RPC: essa
          // é só serviço EXTERNO ÷ grade (=0 p/ modelo cuja MO é toda por serviço interno, como o
          // Vestal) — mostraria "R$ 0,00" e a MO do card "sumiria". Ver custoMat abaixo: materiais e
          // mão de obra são DOIS números independentes, não uma soma que recompõe o `real`.
          return (custoMap as any)[m.id]?.mao_obra_previsto ?? null;
        })()}
        custoMat={(() => {
          const p = piFor(m);
          const custo = p.custo > 0 ? p.custo : null;
          if (custo == null) return null;
          const c = (custoMap as any)[m.id];
          // Materiais = custo − a MO que JÁ está embutida em `real`. A RPC embute mao_obra_real
          // quando veio do CAD (confirmado), senão a prevista (fallback custo_peca_previsto).
          // Chavear por `confirmado`, NÃO por lançamento/CQ — era esse o bug do "26,23" (subtraía
          // a MO prevista de um `real` que só tinha a real=0).
          const moEmbutida = c?.confirmado ? (c?.mao_obra_real ?? null) : (c?.mao_obra_previsto ?? null);
          return moEmbutida != null ? custo - moEmbutida : custo;
        })()}
        moEstado={(moResumoLista as Record<string, { estado: string }>)[m.id]?.estado ?? null}
        linhasMO={(moResumoLista as Record<string, { linhas?: MoLinha[] }>)[m.id]?.linhas ?? []}
        onAprovarMO={(linhaId) => aprovarServicoMOLista.mutate({ modeloId: m.id, linhaId, aprovado: true })}
        onReprovarMO={(linhaId, motivo) => aprovarServicoMOLista.mutate({ modeloId: m.id, linhaId, aprovado: false, motivo })}
        // Guard de duplo-clique: a mutation é COMPARTILHADA por todos os cards da lista — só
        // resolve um linhaId "pendente" pra ESTE card quando o `modeloId` em voo bate com
        // `m.id` (senão aprovar num card deixaria botões de OUTROS cards desabilitados à toa).
        pendingLinhaMO={aprovarServicoMOLista.isPending && aprovarServicoMOLista.variables?.modeloId === m.id ? aprovarServicoMOLista.variables.linhaId : undefined}
        dataLancamento={(m as any).data_lancamento_real ?? null}
        onLancar={(data, send) => {
          if (send) { lancarCard.mutate({ id: m.id, data, send }); return; }
          pedirConfirmacao({
            ...textoCancelarLancamento({ nome: m.nome, ref: (m as any).ref, dataLancamento: data ?? (m as any).data_lancamento_real }),
            onConfirmar: () => lancarCard.mutate({ id: m.id, data, send }),
          });
        }}
        lancStatus={lancStatusDe(m)}
        cqExigido={cqExigido}
        mesNome={m.mes_id ? mesMap[m.mes_id] : null}
        anoNome={m.ano_id ? anoMap[m.ano_id] : null}
        refModelo={(m as any).ref || null}
        etapa={etapaDoModelo(m, kanbanCfg)}
        precoVenda={(m as any).preco_venda ?? null}
        precoTravado={colunasTravadas(estadosIntegracao[m.id]).has("preco_venda") ? TEXTO_PRECO_TRAVADO : null}
        // m2 (final-review) — a lista tinha `precoTravado` (T22) mas não travava o Excluir; mirror do
        // que PA/PI/Plan.Tecido já fazem: `disabled` + tooltip com `textoExcluirTravado`.
        // Lacrado: o produto fechado também não exclui (o banco recusa) — o motivo da Integração vem primeiro.
        excluirTravado={motivoExcluirTravado({ integracao: estadosIntegracao[m.id] ? textoExcluirTravado(estadosIntegracao[m.id].estado) : null, fechado: m.lacrado === true, comOc: cardsComOc.porId.get(m.id) ?? null })}
        onPrecoVenda={(preco) => {
          if (m.origem === "importado") {
            // n2 (Integração, D14): importado grava pelo gravador PRÓPRIO — espelho do ramo revenda logo abaixo
            // (antes caía no ramo genérico `ehOrigemComprada`, que só conhece `produtos_acabados`/revenda, e dava
            // "Aguarde o produto de revenda carregar" pra um importado, que nunca tem linha lá).
            const pid = (importadoMap as Record<string, string>)[m.id];
            if (pid) salvarPrecoVarejoImportado.mutate({ produtoId: pid, precoVarejo: preco });
            else toast.error("Aguarde o produto importado carregar (ou crie o cadastro no Produto Importado) e tente de novo.");
            return;
          }
          if (ehOrigemComprada(m.origem)) {
            // Revenda: grava o PREÇO DE VAREJO FIXO EXATO (set/2026 — antes convertia p/ markup e o
            // arredondamento fazia "298"→"297,84"). O servidor grava o preço fixo e recomputa; o
            // atacado não é tocado. NÃO depende mais do custo (base) — funciona mesmo com base 0.
            const rev = (revendaMap as any)[m.id];
            if (rev?.produtoId) {
              salvarPrecoVarejoRevenda.mutate({ produtoId: rev.produtoId, precoVarejo: preco });
            } else {
              // Sem produto de revenda carregado ainda (a query `plan-revenda-markups` é assíncrona) ou
              // sem vínculo — não engole em silêncio (achado A): avisa p/ o usuário reclicar (senão o
              // campo fica "sujo" e ele acha que salvou).
              toast.error("Aguarde o produto de revenda carregar e tente de novo.");
            }
          } else {
            salvarPrecoVenda.mutate({ id: m.id, preco });
          }
        }}
        pecasEst={numOr0((gradeByModelo as any)[m.id]) || null}
        pecasReal={numOr0((pecasRealByModelo as any)[m.id]) || null}
        // Com seleção ATIVA (≥1 card marcado), clicar no card/foto ALTERNA a seleção em vez de
        // abrir o sheet — facilita marcar vários em sequência (abrir = botão "↗"). Sem seleção,
        // abre o sheet como antes. `selectionActive` desliga o zoom da foto no modo seleção.
        selectionActive={selected.size > 0}
        selecionado={selected.has(m.id)}
        onOpen={() => (selected.size > 0 ? toggleSel(m.id) : setOpenId(m.id))}
        onAbrir={() => setOpenId(m.id)}
        onExcluir={() => { setSelected(new Set([m.id])); setConfirmBulkDel(true); }}
        compact={compact}
      />
    </div>
  );

  // Agrupamentos combináveis: por linha, categoria e/ou repetição. Aninhamento de
  // amplo→fino (linha › categoria › repetição); qualquer combinação liga/desliga
  // independente. Cada nó carrega o próprio resumo (poder de venda etc.).
  type Split = { key: string; nome: string; items: Modelo[] };
  // Ordem: nomeados (alfabético pt-BR) → "Acessórios" → "__none__" (Sem tecido/categoria) por último.
  // Acessórios fica no rodapé mas ANTES do balde genérico, visível como grupo nomeado.
  const rankSplit = (k: string) => (k === "__none__" ? 2 : k === "__acessorios__" ? 1 : 0);
  const sortSplits = (a: Split, b: Split) =>
    rankSplit(a.key) !== rankSplit(b.key)
      ? rankSplit(a.key) - rankSplit(b.key)
      : a.nome.localeCompare(b.nome, "pt-BR");
  // Mix: pertencimento ÚNICO (cada modelo em no máximo 1 mix). "Sem mix" por último.
  const byMix = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    items.forEach((m) => {
      const key = m.mix_id ?? "__none__";
      const arr = map.get(key);
      if (arr) arr.push(m); else map.set(key, [m]);
    });
    return Array.from(map.entries())
      .map(([key, its]) => ({ key, nome: key === "__none__" ? "Sem família" : mixNomeMap[key] ?? "Sem família", items: its }))
      .sort(sortSplits);
  };
  const byLinha = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    items.forEach((m) => {
      const key = m.linha_id ?? "__none__";
      const arr = map.get(key);
      if (arr) arr.push(m); else map.set(key, [m]);
    });
    return Array.from(map.entries())
      .map(([key, its]) => ({ key, nome: key === "__none__" ? "Sem linha" : linhaMap[key] ?? "Sem linha", items: its }))
      .sort(sortSplits);
  };
  const byCat = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    items.forEach((m) => {
      const key = m.categoria_principal_id ?? "__none__";
      const arr = map.get(key);
      if (arr) arr.push(m); else map.set(key, [m]);
    });
    return Array.from(map.entries())
      .map(([key, its]) => ({ key, nome: key === "__none__" ? "Sem categoria" : catMap[key] ?? "Sem categoria", items: its }))
      .sort(sortSplits);
  };
  const bySub1 = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    items.forEach((m) => {
      const key = m.subcategoria1_id ?? "__none__";
      const arr = map.get(key);
      if (arr) arr.push(m); else map.set(key, [m]);
    });
    return Array.from(map.entries())
      .map(([key, its]) => ({ key, nome: key === "__none__" ? "Sem subcategoria" : sub1Map[key] ?? "Sem subcategoria", items: its }))
      .sort(sortSplits);
  };
  const byRep = (items: Modelo[]): Split[] => {
    const reps = items.filter(isRepeticao);
    const unis = items.filter((m) => !isRepeticao(m));
    const out: Split[] = [];
    if (reps.length) out.push({ key: "rep", nome: "Repetidos", items: reps });
    if (unis.length) out.push({ key: "uni", nome: "Únicos", items: unis });
    return out;
  };
  // Origem: Interno (padrão/NULL) × Revenda × Importado — mesma leitura do filtro (fOrigem acima).
  const byOrigem = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    items.forEach((m) => {
      const key = normalizarOrigem(m.origem);
      const arr = map.get(key);
      if (arr) arr.push(m); else map.set(key, [m]);
    });
    return Array.from(map.entries())
      .map(([key, its]) => ({ key, nome: rotuloOrigemLane(key), items: its }))
      // Interno (fabricado) primeiro; depois as origens compradas em ordem alfabética.
      .sort((a, b) => (a.key === "interno" ? -1 : b.key === "interno" ? 1 : a.nome.localeCompare(b.nome, "pt-BR")));
  };
  // Categoria de tecido: categoria do Tecido 1 PRINCIPAL (não do pool tecidos_planejados, que inclui substitutos).
  // Cada modelo aparece em UM grupo só.
  const byCatTecido = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    items.forEach((m) => {
      // Acessório nunca tem tecido → grupo próprio "Acessórios" em vez do balde genérico.
      const keys = chavesGrupoCatTecido(m.artigo_tecido1, artigoCatTecMap, modeloEhAcessorio(m));
      keys.forEach((k) => { const arr = map.get(k); if (arr) arr.push(m); else map.set(k, [m]); });
    });
    return Array.from(map.entries())
      .map(([key, its]) => ({ key, nome: key === "__acessorios__" ? "Acessórios" : key === "__none__" ? "Sem categoria de tecido" : catTecNomeMap[key] ?? "Sem categoria de tecido", items: its }))
      .sort(sortSplits);
  };
  // Tecido: agrupa SÓ pelo Tecido 1 PRINCIPAL (substitutos do pool `tecidos_planejados` NÃO entram) — um modelo
  // aparece em UM grupo de tecido só (o poder de venda dos grupos fecha com o total).
  const byTecido = (items: Modelo[]): Split[] => {
    const map = new Map<string, Modelo[]>();
    items.forEach((m) => {
      // Acessório nunca tem tecido → grupo próprio "Acessórios" em vez do balde genérico "Sem tecido".
      const keys = chavesGrupoTecido(m.artigo_tecido1, modeloEhAcessorio(m));
      keys.forEach((k) => {
        const arr = map.get(k);
        if (arr) arr.push(m); else map.set(k, [m]);
      });
    });
    return Array.from(map.entries())
      .map(([key, its]) => ({ key, nome: key === "__acessorios__" ? "Acessórios" : key === "__none__" ? "Sem tecido" : artigoMap[key] ?? "Sem tecido", items: its }))
      .sort(sortSplits);
  };
  // Ordem de aninhamento fixa (amplo→fino); os toggles só escolhem quais níveis entram.
  // Ordem = hierarquia de aninhamento. Mix é o eixo mais AMPLO (nível 1, decisão do dono),
  // depois Categoria de tecido, Tecido, etc.
  const splitters: ((items: Modelo[]) => Split[])[] = [
    groupByMix ? byMix : null,             // Mix = eixo mais amplo (curadoria manual, vem no topo)
    groupByCatTecido ? byCatTecido : null, // categoria de tecido é mais ampla que o tecido → nível acima
    groupByTecido ? byTecido : null,
    groupByLinha ? byLinha : null,
    groupByCat ? byCat : null,
    groupBySub1 ? bySub1 : null,
    groupByRep ? byRep : null,
    groupByOrigem ? byOrigem : null,
  ].filter(Boolean) as ((items: Modelo[]) => Split[])[];
  type Grupo = { key: string; nome: string; resumo: ReturnType<typeof computeResumo>; items?: Modelo[]; subgroups?: Grupo[] };
  const buildGroups = (items: Modelo[], depth: number): Grupo[] =>
    splitters[depth](items).map((g) => {
      const node: Grupo = { key: g.key, nome: g.nome, resumo: computeResumo(g.items) };
      if (depth + 1 < splitters.length) node.subgroups = buildGroups(g.items, depth + 1);
      else node.items = g.items;
      return node;
    });
  const groups: Grupo[] | null = splitters.length ? buildGroups(sorted, 0) : null;
  // Recolher/Expandir TODOS os grupos (dono, jul/2026). Paths iguais ao render: raiz = g.key,
  // aninhado = `${path}/${sub.key}`. Percorre todos os níveis (Tecido → Linha → Categoria…).
  const allGroupPaths: string[] = [];
  if (groups) {
    const walk = (nodes: Grupo[], path: string) => {
      for (const g of nodes) { const p = path ? `${path}/${g.key}` : g.key; allGroupPaths.push(p); if (g.subgroups) walk(g.subgroups, p); }
    };
    walk(groups, "");
  }
  const allGruposRecolhidos = allGroupPaths.length > 0 && allGroupPaths.every((p) => !expandedGroups.has(p));
  const toggleGrupos = () => setExpandedGroups(allGruposRecolhidos ? new Set(allGroupPaths) : new Set());

  // Render recursivo dos grupos (profundidade arbitrária). Título encolhe com a
  // profundidade; nós internos ganham barra/indentação à esquerda.
  const HEADER_CLS = ["text-lg font-semibold", "text-base font-semibold", "text-sm font-semibold text-muted-foreground"];
  // Nº de selecionados DENTRO do grupo (recursivo): feedback do "Selecionar todos" mesmo com os
  // grupos RECOLHIDOS — sem isso a seleção acontecia invisível e o botão parecia morto (dono ago/2026).
  const selCountOf = (g: Grupo): number =>
    g.subgroups
      ? g.subgroups.reduce((a, sg) => a + selCountOf(sg), 0)
      : (g.items ?? []).reduce((a, m) => a + (selected.has(m.id) ? 1 : 0), 0);

  const renderGroup = (g: Grupo, depth: number, path: string) => {
    const collapsed = !expandedGroups.has(path);
    const nSel = selCountOf(g);
    return (
      <section key={g.key}>
        <div
          role="button"
          tabIndex={0}
          onClick={() => toggleGroup(path)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleGroup(path); } }}
          className={`flex cursor-pointer select-none flex-wrap items-center gap-x-2 gap-y-1 ${depth === 0 ? "mb-3" : "mb-2"}`}
          aria-expanded={!collapsed}
        >
          {collapsed
            ? <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            : <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />}
          <h2 className={HEADER_CLS[Math.min(depth, HEADER_CLS.length - 1)]}>{g.nome}</h2>
          <ResumoVenda {...g.resumo} />
          {nSel > 0 && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
              {nSel} selecionado{nSel === 1 ? "" : "s"}
            </span>
          )}
        </div>
        {!collapsed && (g.subgroups ? (
          <div className="space-y-5 border-l pl-3">{g.subgroups.map((sg) => renderGroup(sg, depth + 1, `${path}/${sg.key}`))}</div>
        ) : (
          <div className={GRID_COLS_CARROSSEL_CLASS[cols]}>{g.items!.map(renderCard)}</div>
        ))}
      </section>
    );
  };

  return (
    <div
      ref={colabScopeRef}
      className="container mx-auto p-3 sm:p-6 space-y-6 max-md:pb-24"
      onFocusCapture={(e) => {
        const scope = colabScopeRef.current;
        setCampoFocadoCanvas(scope ? pathDoElemento(e.target as HTMLElement, scope) : null);
      }}
      onBlurCapture={() => setCampoFocadoCanvas(null)}
    >
      {/* Ring de presença nos campos inline dos cards do canvas (preço/data). */}
      <ColabPresenceOverlay presentes={presentesCanvas} scopeRef={colabScopeRef} />
      {/* Seleção múltipla no HEADER STICKY (portal), ao lado do nome do módulo. Ativa
          mostra Todos / contagem / Definir em massa ali mesmo. NO MOBILE as ações de seleção
          NÃO ficam no header (dono ago/2026 — "ficou péssimo"): "Selecionar todos" mora na
          toolbar da página e as ações em massa descem pra MobileActionBar no rodapé. */}
      {!isMobile && (
        <HeaderActions>
          {selected.size > 0 ? (
            <>
              <Button size="sm" variant="ghost" onClick={clearSel}>Limpar ({selected.size})</Button>
              <Button size="sm" variant="ghost" onClick={selectAllFiltered}>Todos ({sorted.length})</Button>
              {escopoMixDefinido && (
                <Button size="sm" variant="outline" className="gap-1" onClick={() => setMixMassaOpen(true)}><Boxes className="h-4 w-4" /> Mover p/ família</Button>
              )}
              <Button size="sm" onClick={() => setOpenBulk(true)}>Definir em massa</Button>
              <Button size="sm" variant="outline" className="gap-1" disabled={lancarEmMassa.isPending} onClick={lancarSelecionados}>
                <Rocket className="h-4 w-4" /> Lançar selecionados
              </Button>
              <Button size="sm" variant="destructive" disabled={bulkDel.isPending || !portaoOc.liberado} title={portaoOc.aviso ?? undefined} onClick={() => setConfirmBulkDel(true)} aria-label="Excluir selecionados">
                <Trash2 className="h-4 w-4 sm:mr-1" /><span className="max-sm:sr-only">Excluir</span>
              </Button>
              {portaoOc.tentarDeNovo && <Button size="sm" variant="outline" title={portaoOc.aviso ?? undefined} onClick={() => void cardsComOc.recarregar()}>Tentar de novo</Button>}
              {/* Por que o Excluir está cinza (conferindo os pedidos de compra / não foi possível conferir): visível, não só em `title` (botão desabilitado não tem foco nem dica no toque). */}
              {portaoOc.aviso && <span role="status" data-testid="aviso-lote-oc" className="max-w-[16rem] text-xs leading-tight text-amber-800 dark:text-amber-200">{portaoOc.aviso}</span>}
            </>
          ) : (
            <Button size="sm" variant="outline" onClick={selectAllFiltered} aria-label="Selecionar todos">
              <CheckSquare className="h-4 w-4 sm:mr-1" /><span className="max-sm:sr-only">Selecionar todos</span>
            </Button>
          )}
        </HeaderActions>
      )}
      {isMobile && selected.size > 0 && (
        <MobileActionBar breakpoint="md">
          {/* Coluna: o aviso (quando há) fica numa linha acima dos botões — a barra é uma linha só e o texto não cabe ao lado deles em 360 px. */}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {portaoOc.aviso && <span role="status" data-testid="aviso-lote-oc" className="text-xs leading-tight text-amber-800 dark:text-amber-200">{portaoOc.aviso}</span>}
            {/* flex-wrap: com o "Tentar de novo" são 5 botões e a linha estourava 360 px (T5 N2, T18); sobra de largura vai para o "Definir em massa" (flex-1). */}
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="ghost" className="min-h-11" onClick={clearSel}>Limpar ({selected.size})</Button>
              <Button className="min-h-11 flex-1" onClick={() => setOpenBulk(true)}>Definir em massa</Button>
              <Button variant="outline" className="min-h-11" disabled={lancarEmMassa.isPending} onClick={lancarSelecionados} aria-label="Lançar selecionados">
                <Rocket className="h-4 w-4" />
              </Button>
              <Button variant="destructive" className="min-h-11" disabled={bulkDel.isPending || !portaoOc.liberado} title={portaoOc.aviso ?? undefined} onClick={() => setConfirmBulkDel(true)} aria-label="Excluir selecionados">
                <Trash2 className="h-4 w-4" />
              </Button>
              {portaoOc.tentarDeNovo && <Button variant="outline" className="min-h-11" title={portaoOc.aviso ?? undefined} onClick={() => void cardsComOc.recarregar()}>Tentar de novo</Button>}
            </div>
          </div>
        </MobileActionBar>
      )}
      {/* Barra de título + pesquisa/filtros/botões FIXA ao rolar (pós-Deploy F; mesmo componente do Plan. Tecido).
          O `<div>` de fora faz o `space-y-6` do container contar UMA vez (a barra são 2 irmãos: sentinela + espaço reservado).
          `z-[25]` ao grudar: o `thead sticky z-20` da Lista (ProdutosGradeTabela) vem depois no DOM e, empatado em z-20, pintaria por cima da barra. */}
      <div>
      <BarraTopoFixa
        className="items-center"
        controlesClassName="flex-wrap w-full sm:w-auto max-sm:justify-end"
        slotClassName="mb-0"
        fixaClassName="z-[25]"
        titulo={
        <div className="flex min-w-0 items-start gap-3">
          <ClipboardList className="h-7 w-7 shrink-0 text-primary mt-0.5" />
          <div className="min-w-0">
            {/* Mobile: título curto — "Planejamento de Produto" cortava (dono ago/2026). */}
            <h1 className="font-display text-xl font-semibold tracking-tight truncate">
              <span className="md:hidden">P. Produto</span>
              <span className="hidden md:inline">Planejamento de Produto</span>
            </h1>
            <p className="text-sm text-muted-foreground">Cards de modelos em planejamento.</p>
          </div>
        </div>
        }
      >
          <SearchToggle value={search} onChange={guarda.proteger(setSearch)} placeholder="Pesquisar por nome ou REF…" />
          {visao === "cards" && groups && allGroupPaths.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className="hidden md:inline-flex h-9"
              onClick={toggleGrupos}
              title={allGruposRecolhidos ? "Expandir todos os grupos" : "Recolher todos os grupos"}
            >
              {allGruposRecolhidos ? <ChevronsUpDown className="h-4 w-4 sm:mr-1" /> : <ChevronsDownUp className="h-4 w-4 sm:mr-1" />}
              <span className="max-lg:sr-only">{allGruposRecolhidos ? "Expandir todos" : "Recolher todos"}</span>
            </Button>
          )}
          {/* Mobile: "Selecionar todos" SÓ ÍCONE, na mesma linha do Agrupar, à esquerda dele
              (dono ago/2026 — as ações de seleção não moram no header sticky no mobile; as
              ações em massa aparecem na MobileActionBar ao selecionar). */}
          <Button
            variant="outline"
            className="md:hidden h-11 w-11 p-0"
            onClick={selectAllFiltered}
            aria-label="Selecionar todos"
            title="Selecionar todos"
          >
            <CheckSquare className="h-4 w-4" />
          </Button>
          {!isMobile && (
            <div
              role="group"
              aria-label="Visão da tela"
              className="inline-flex items-center rounded-md border p-0.5"
            >
              <Button
                type="button"
                size="sm"
                variant={visao === "cards" ? "secondary" : "ghost"}
                aria-pressed={visao === "cards"}
                className="h-7 px-2"
                onClick={guarda.proteger(() => setVisaoPref(["cards"]))}
              >
                <LayoutGrid className="h-3.5 w-3.5 mr-1" /> Cards
              </Button>
              <Button
                type="button"
                size="sm"
                variant={visao === "lista" ? "secondary" : "ghost"}
                aria-pressed={visao === "lista"}
                className="h-7 px-2"
                onClick={() => {
                  // A seleção em massa só existe nos cards: sair dela evita ações em massa sobre uma seleção que a Lista não mostra.
                  clearSel();
                  setVisaoPref(["lista"]);
                }}
              >
                <List className="h-3.5 w-3.5 mr-1" /> Lista
              </Button>
            </div>
          )}
          <AgrupamentoButton
            groups={[
              { label: "Fam. de Produtos", active: groupByMix, onToggle: () => agrup.toggle("mix", !groupByMix) },
              { label: "Linha", active: groupByLinha, onToggle: () => agrup.toggle("linha", !groupByLinha) },
              { label: "Categoria", active: groupByCat, onToggle: () => agrup.toggle("categoria", !groupByCat) },
              { label: "Subcategoria", active: groupBySub1, onToggle: () => agrup.toggle("sub1", !groupBySub1) },
              { label: "Categoria de tecido", active: groupByCatTecido, onToggle: () => agrup.toggle("cat-tecido", !groupByCatTecido) },
              { label: "Tecido", active: groupByTecido, onToggle: () => agrup.toggle("tecido", !groupByTecido) },
              { label: "Repetição", active: groupByRep, onToggle: () => agrup.toggle("repeticao", !groupByRep) },
              { label: "Origem", active: groupByOrigem, onToggle: () => agrup.toggle("origem", !groupByOrigem) },
            ]}
          />
          <FilterButton
            screen="planejamento"
            filters={[
              { label: "Status", value: fStatus, onChange: guarda.proteger(setFStatus), options: OPCOES_STATUS_FILTRO },
              { label: "Lacrado", value: fLacrado, onChange: guarda.proteger(setFLacrado), options: OPCOES_LACRADO },
              { label: "Molde", value: fMolde, onChange: guarda.proteger(setFMolde), options: opcoesMolde(modelos) },
              { label: "Lançamento", value: fLancamento, onChange: guarda.proteger(setFLancamento), options: [{ id: "pronto", nome: "Prontos para lançar" }, { id: "lancado", nome: "Lançados" }] },
              { label: "Etapa do kanban", value: fEtapaKanban, onChange: guarda.proteger(setFEtapaKanban), options: etapaKanbanOpts },
              { label: "Custo", value: fCustoFechado, onChange: guarda.proteger(setFCustoFechado), options: OPCOES_FILTRO_FECHAMENTO },
              { label: "Preço varejo", value: fPrecoVarejoFechado, onChange: guarda.proteger(setFPrecoVarejoFechado), options: OPCOES_FILTRO_FECHAMENTO },
              { label: "Preço atacado", value: fPrecoAtacadoFechado, onChange: guarda.proteger(setFPrecoAtacadoFechado), options: OPCOES_FILTRO_FECHAMENTO },
              { label: fl("estilista"), value: fEstilista, onChange: guarda.proteger(setFEstilista), options: estilistas },
              { label: "Lançamento nº", value: fSemana, onChange: guarda.proteger(setFSemana), options: opcoesLancamentoComValores(lancamentos, modelos.map((m) => m.semana)) },
              {
                label: "Mês de Planejamento",
                value: fMes,
                onChange: guarda.proteger(setFMes),
                options: meses,
              },
              { label: "Ano", value: fAno, onChange: guarda.proteger(setFAno), options: anos },
              {
                label: "Grupo",
                value: fGrupo,
                onChange: guarda.proteger(setFGrupo),
                options: grupos,
              },
              {
                label: "Categoria",
                value: fCat,
                onChange: guarda.proteger(setFCat),
                options: categoriasParaFiltro,
              },
              { label: "Subcategoria", value: fSub1, onChange: guarda.proteger(setFSub1), options: sub1Opts.map((s) => ({ id: s.id, nome: s.nome })) },
              { label: fl("colecao"), value: fColecao, onChange: guarda.proteger(setFColecao), options: colecoes.map((c) => ({ id: c, nome: c })) },
              { label: "Subcoleção", value: fSubcolecao, onChange: guarda.proteger(setFSubcolecao), options: subcolecoes.map((c) => ({ id: c, nome: c })) },
              { label: "Origem", value: fOrigem, onChange: guarda.proteger(setFOrigem), options: [{ id: "interno", nome: "Interno" }, { id: "revenda", nome: "Revenda" }, { id: "importado", nome: "Importado" }] },
              { label: "Repetição", value: fRep, onChange: guarda.proteger(setFRep), options: [{ id: "rep", nome: "Repetidos" }, { id: "uni", nome: "Únicos" }] },
            ]}
          />
          {/* Editar Fam. — abre popover de escopo (coleção+subcoleção, ligado ao filtro). */}
          <Popover open={escopoOpen} onOpenChange={setEscopoOpen}>
            <PopoverTrigger asChild>
              <Button variant="outline" aria-label="Editar Família de Produtos" className="gap-1 max-sm:aspect-square max-sm:px-0"><Boxes className="h-4 w-4" /><span className="max-sm:sr-only"> Editar Fam.</span><ChevronDown className="h-3.5 w-3.5 max-sm:hidden" /></Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-64 space-y-3">
              <p className="text-sm font-medium">Editar famílias de qual escopo?</p>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Coleção</Label>
                <Select value={escopoCol || undefined} onValueChange={setEscopoCol}>
                  <SelectTrigger><SelectValue placeholder="— escolha —" /></SelectTrigger>
                  <SelectContent>
                    {colecoes.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs text-muted-foreground">Subcoleção</Label>
                <Select value={escopoSub || undefined} onValueChange={setEscopoSub} disabled={!escopoCol}>
                  <SelectTrigger><SelectValue placeholder={escopoCol ? "— escolha —" : "— escolha a coleção —"} /></SelectTrigger>
                  <SelectContent>
                    {[...(subcolecoesPorColecao[escopoCol] ?? [])].sort().map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {escopoMixDefinido && <p className="text-[11px] text-muted-foreground">Ao editar, a tela também passa a filtrar por este escopo.</p>}
              <Button className="w-full" disabled={!escopoMixDefinido || !escopoColId} onClick={abrirEditarMix}>Editar</Button>
            </PopoverContent>
          </Popover>
          <Button className="hidden md:inline-flex" variant="outline" onClick={() => setOpenBatch(true)} aria-label="Novos Cards"><Layers className="h-4 w-4 mr-1" />Novos Cards</Button>
          <Button className="hidden md:inline-flex" onClick={() => setOpenNew(true)}><Plus className="h-4 w-4 mr-1" />Novo Modelo</Button>
      </BarraTopoFixa>
      </div>

      {/* Seleção migrou pro header (acima). Aqui ficam só o resumo de venda e a ordenação. */}
      <div className="flex items-center gap-2 flex-wrap max-sm:border-b max-sm:pb-3">
        <ResumoVenda {...resumo} className="max-sm:order-last max-sm:w-full" />
        <div className="flex items-center gap-1.5 ml-auto">
          <Label className="text-xs text-muted-foreground">Ordenar por</Label>
          <Select
            value={s.sortKey ?? SORT_NONE}
            // `toggle(v)` define a chave em ASC ao trocar de coluna; "Padrão"
            // (SORT_NONE) volta à ordem original. A direção (ASC/DESC) é invertida
            // pelo botão ao lado, não aqui (Radix não re-dispara onValueChange p/ a
            // mesma opção, então o toggle de direção precisa de um controle próprio).
            onValueChange={(v) => { if (v !== (s.sortKey ?? SORT_NONE)) s.toggle(v); }}
          >
            <SelectTrigger className="h-8 w-[140px]"><SelectValue placeholder="Padrão" /></SelectTrigger>
            <SelectContent>
              {SORT_COLS.map((c) => <SelectItem key={c.key} value={c.key}>{c.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {/* Botão de direção: só aparece com uma coluna real escolhida. Inverte
              ASC↔DESC re-chamando toggle na MESMA chave (ramo que a UI de Select
              sozinha nunca alcançava). */}
          {s.sortKey && s.sortKey !== SORT_NONE && (
            <Button
              variant="outline"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => s.toggle(s.sortKey!)}
              aria-label={s.sortDir === "asc" ? "Ordenar decrescente" : "Ordenar crescente"}
              title={s.sortDir === "asc" ? "Crescente" : "Decrescente"}
            >
              {s.sortDir === "asc" ? <ArrowUp className="h-4 w-4" /> : <ArrowDown className="h-4 w-4" />}
            </Button>
          )}
        </div>
        <div className={`${visao === "cards" ? "hidden lg:flex" : "hidden"} items-center gap-1.5`}>
          <LayoutGrid className="h-4 w-4 text-muted-foreground" />
          <Label className="text-xs text-muted-foreground">Colunas</Label>
          <Select value={String(cols)} onValueChange={(v) => setCols(Number(v))}>
            <SelectTrigger className="h-8 w-16"><SelectValue /></SelectTrigger>
            <SelectContent>
              {GRID_COLS_OPTIONS.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {avisoListaMobile && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm"
        >
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-warning" />
          <span>A lista tipo Excel é usada no computador. No celular, abra pelos cartões.</span>
        </div>
      )}

      <div ref={gridRef}>
      {filtered.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Nenhum modelo encontrado" description="Crie um modelo usando o botão Novo Modelo." />
      ) : visao === "lista" ? (
        // `sorted` = filtrado E ordenado pela tela (a Lista segue a mesma ordem); agrupamento não se aplica à grade.
        <ProdutosGradeAba
          modelos={sorted}
          isMobile={isMobile}
          onDirtyChange={guarda.aoMudarSujo}
          onAbrirNoSheet={(id, secao) => {
            setSecaoInicial(secao);
            setOpenId(id);
          }}
        />
      ) : groups ? (
        <div className="space-y-8">
          {groups.map((g) => renderGroup(g, 0, g.key))}
        </div>
      ) : (
        <div className={GRID_COLS_CARROSSEL_CLASS[cols]}>{sorted.map(renderCard)}</div>
      )}
      </div>
      {visao === "cards" && filtered.length > 0 && <EtapaKanbanLegenda ligado={kanbanLigado} />}

      {guarda.dialog}

      {(openNew || openId) && (
        <PlanejamentoDetail
          modeloId={openId}
          secaoInicial={secaoInicial}
          onClose={() => {
            setOpenNew(false);
            setOpenId(null);
            setSecaoInicial(null);
            // Deep-link `?modelo=<id>` consumido (FF4): limpa da URL ao fechar — senão um
            // F5/"voltar" do browser reabre o mesmo card sozinho (mantém o resto do search).
            if (modeloParam) navigate({ search: (prev) => ({ ...prev, modelo: undefined }), replace: true, resetScroll: false });
          }}
          onSaved={() => { qc.invalidateQueries({ queryKey: ["modelos-planejamento"] }); invalidarPlanTecido(); }}
        />
      )}

      {openBatch && (
        <BatchCardsDialog
          meses={meses}
          anos={anos}
          grupos={grupos}
          categorias={categorias}
          linhas={linhas}
          onClose={() => setOpenBatch(false)}
          onSaved={() => { qc.invalidateQueries({ queryKey: ["modelos-planejamento"] }); qc.invalidateQueries({ queryKey: ["otb-orcamento"] }); invalidarPlanTecido(); }}
        />
      )}

      {/* Editar Mix (Plan. Produto) — escopo do popover (coleção+subcoleção filtradas). */}
      {mixDialogOpen && escopoColId && escopoSub && (
        <EditarMixDialog
          colecaoId={escopoColId}
          colecaoNome={escopoCol}
          subcolecao={escopoSub}
          breadcrumbBase={["Criação", "Planejamento de Produto"]}
          onClose={() => setMixDialogOpen(false)}
        />
      )}

      {/* Mover a seleção para uma família do escopo filtrado */}
      <Dialog open={mixMassaOpen} onOpenChange={setMixMassaOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Mover {selected.size} card(s) para uma família</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-1.5">
            {(() => {
              const doEscopo = mixes.filter((mx) => mx.colecao_id === escopoColId && mx.subcolecao === escopoSub);
              return doEscopo.length === 0 ? (
                <div className="rounded-md border border-dashed bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  Nenhuma família em <strong>{escopoCol} › {escopoSub}</strong>. Crie uma em <strong>Editar Fam.</strong>.
                </div>
              ) : (
                doEscopo.map((mx) => (
                  <Button key={mx.id} variant="outline" size="sm" className="justify-start gap-2" disabled={bulkMoverMix.isPending} onClick={() => bulkMoverMix.mutate(mx.id)}><Boxes className="h-3.5 w-3.5" /> {mx.nome}</Button>
                ))
              );
            })()}
            <Button variant="ghost" size="sm" className="justify-start text-muted-foreground" disabled={bulkMoverMix.isPending} onClick={() => bulkMoverMix.mutate(null)}>Remover da família</Button>
          </div>
        </DialogContent>
      </Dialog>

      {openBulk && (
        <BulkEditDialog
          ids={[...selected]}
          otbOn={otbOn}
          defaultColecaoId={bulkColecaoId}
          colecoes={colecoesList}
          grupos={grupos}
          categorias={categorias}
          sub1={sub1Opts}
          sub2={sub2Opts}
          estilistas={estilistas}
          linhas={linhas}
          meses={meses}
          anos={anos}
          statusOpts={STATUS_OPTS.map((s) => ({ id: s.value, nome: s.label }))}
          onClose={() => setOpenBulk(false)}
          onSaved={() => { qc.invalidateQueries({ queryKey: ["modelos-planejamento"] }); qc.invalidateQueries({ queryKey: ["otb-orcamento"] }); invalidarPlanTecido(); clearSel(); }}
        />
      )}

      <AlertDialog open={confirmBulkDel} onOpenChange={setConfirmBulkDel}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmarExclusao.titulo}</AlertDialogTitle>
            <AlertDialogDescription>{confirmarExclusao.descricao}</AlertDialogDescription>
            {/* Pedidos de compra ainda não conferidos (carregando ou erro de leitura): o Excluir de UM card também passa por aqui e não é oferecido às cegas. */}
            {portaoOc.aviso && (
              <p role="status" data-testid="aviso-excluir-card-oc" className="text-sm text-amber-800 dark:text-amber-200">
                {portaoOc.aviso}
                {portaoOc.tentarDeNovo && <> <Button type="button" variant="outline" size="sm" className="ml-1" onClick={() => void cardsComOc.recarregar()}>Tentar de novo</Button></>}
              </p>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{confirmarExclusao.cancelar}</AlertDialogCancel>
            {/* Nada que possa ser excluído (todos fechados/travados): não oferece "Excluir". */}
            {confirmarExclusao.podeExcluir && (
              <AlertDialogAction variant="destructive"
                onClick={(e) => { e.preventDefault(); bulkDel.mutate(); }} disabled={bulkDel.isPending || !portaoOc.liberado}>
                {bulkDel.isPending ? "Excluindo…" : "Excluir"}
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {dialogConfirmacao}

      {/* Barra CONTEXTUAL: com seleção ativa, a barra de seleção (acima) substitui esta —
          duas barras fixed no rodapé se sobrepunham. */}
      {selected.size === 0 && (
        <MobileActionBar breakpoint="md">
          <Button variant="outline" onClick={() => setOpenBatch(true)}><Layers className="h-4 w-4 mr-1" /> Novos Cards</Button>
          <Button className="ml-auto" onClick={() => setOpenNew(true)}><Plus className="h-4 w-4 mr-1" /> Novo Modelo</Button>
        </MobileActionBar>
      )}
    </div>
  );
}


function ModeloCard({ modelo, estilistaNome, categoriaNome, linhaNome, colecaoNome, custo, custoReal, markup, preco, maoObra, custoMat, moEstado, linhasMO, onAprovarMO, onReprovarMO, pendingLinhaMO, dataLancamento, onLancar, lancStatus, cqExigido, mesNome, anoNome, refModelo, etapa, precoVenda, onPrecoVenda, precoTravado, excluirTravado, pecasEst, pecasReal, onOpen, onAbrir, onExcluir, compact, selectionActive, selecionado }: {
  modelo: Modelo; estilistaNome: string | null; categoriaNome: string | null; linhaNome: string | null; colecaoNome: string | null; custo: number | null; custoReal: boolean; markup: number | null; preco: number | null; maoObra: number | null; custoMat: number | null; moEstado: string | null; linhasMO: MoLinha[]; onAprovarMO: (linhaId: string) => void; onReprovarMO: (linhaId: string, motivo: string) => void; pendingLinhaMO?: string | null; dataLancamento: string | null; onLancar: (data: string | null, send: boolean) => void; lancStatus: "lancado" | "pronto" | null; cqExigido: boolean; mesNome: string | null; anoNome: string | null; refModelo: string | null; etapa: EtapaSelo; precoVenda: number | null; onPrecoVenda: (preco: number | null) => void; precoTravado?: string | null; excluirTravado?: string | null; pecasEst: number | null; pecasReal: number | null; onOpen: () => void; onAbrir: () => void; onExcluir: () => void; compact?: boolean; selectionActive?: boolean; selecionado?: boolean;
}) {
  // Capa pela hierarquia do dono (foto do modelo > croqui > desenho técnico > referência; `src/lib/foto-principal.ts`). PDF = a imagem-irmã `<pdf>.jpg` (irmã ausente = o ícone; sem <iframe>).
  const { url } = useFotoUrl(modelo);
  // Selo pelo status EXIBIDO: card fechado = "Lacrado" (verde cheio); Reprovado vence o lacre (no Planejamento ou só no kanban).
  const meta = statusMetaExibido(modelo.status_planejamento, modelo.lacrado, modelo.status_desenvolvimento);
  const tz = useStoreTimezone();
  const [dtLanc, setDtLanc] = useState(dataLancamento ?? "");
  useEffect(() => {
    setDtLanc(dataLancamento ?? "");
  }, [dataLancamento]);
  const { canView, canEdit } = useAuth();
  const podeVerCustos = canView("criacao_planejamento:custos");
  const podeAprovarMaoObra = canEdit("producao_servico_aprovacao");
  // Permissão à parte SÓ p/ editar o preço de venda (banco enforça via trigger). VER o preço
  // segue sob `podeVerCustos`. Revenda TAMBÉM edita aqui: o preço é DERIVADO (inv. #13) mas o
  // `onPrecoVenda` do mount converte preço→mk_varejo e grava via a RPC de markup (o banco recompõe
  // o preço). Fluxo manufaturado grava `modelos.preco_venda` direto, como antes.
  const podeEditarPreco = canEdit("criacao_planejamento:preco_venda");
  // Preço de venda = RASCUNHO por card (camada intermediária): o estado e o ✓/↺ moram em <PrecoVendaCell>;
  // só o ✓ chama `onPrecoVenda` (a mutation por origem). Nada grava ao digitar/sair do campo.
  // Mão de obra por serviço (estado agregado do modelo): sem_servico | pendente | reprovada |
  // aprovada. Aprovar/reprovar é POR LINHA no editor do detalhe — o card só exibe o estado.
  const moTxt = moEstado === "aprovada" ? "Mão de obra aprovada"
    : moEstado === "reprovada" ? "Mão de obra reprovada"
    : moEstado === "sem_servico" ? "Sem serviço de mão de obra"
    : "Mão de obra pendente";
  const obsMO = String((modelo as any).observacoes_mao_obra ?? "").trim();
  // Tooltip que SEGUE o cursor: status + situação da mão de obra + obs. O motivo da reprova
  // (agora por serviço) fica visível na linha do serviço, dentro do editor do detalhe.
  const tip = (
    <div className="space-y-1">
      <div className="font-medium">{meta.label}</div>
      {modelo.lacrado === true && <div>{textoLacre(lacreDaLinha(modelo), tz)}</div>}
      {(podeVerCustos || podeAprovarMaoObra) && <div>{moTxt}</div>}
      {obsMO && podeVerCustos && <div><span className="opacity-70">Obs. MO: </span>{obsMO}</div>}
    </div>
  );
  const { handlers, node } = useCursorTip(tip);
  return (
    <>
    <Card
      className={`overflow-hidden cursor-pointer hover:shadow-md transition-shadow ${bordaCardLacrado(modelo.lacrado, `border-l-4 ${meta.border}`)} ${selecionado ? "ring-2 ring-primary ring-offset-1" : ""}`}
      // T8: soltar o mouse depois de arrastar-selecionar texto (nome/REF) dispara `click` no card — sem a guarda abriria o Sheet.
      onClick={onClickSemSelecao(onOpen)}
      {...handlers}
    >
      <div className="relative aspect-[4/5] bg-muted flex items-center justify-center overflow-hidden">
        {/* STATUS como badge TEXTUAL (não só a cor da borda — acessibilidade/daltônicos, laudo
            jul/2026). A mão de obra saiu daqui (era uma bolinha da MESMA paleta do status, que
            confundia os dois eixos) e virou um badge PRÓPRIO no corpo. */}
        <StatusBadge tone={meta.tone} title={meta.label} className={`absolute top-1.5 right-1.5 z-10 rounded-full px-2 py-0.5 shadow-sm normal-case tracking-normal ${meta.className ?? ""}`}>
          {meta.label}
        </StatusBadge>
        {!url ? (
          <ImageIcon className="h-10 w-10 text-muted-foreground" />
        ) : selectionActive ? (
          // Modo seleção ativo: a foto NÃO dá zoom — o clique borbulha p/ o <Card onClick> e alterna
          // a seleção (facilita marcar vários). Sem seleção, volta ao zoom (ImagePreview abaixo).
          <img src={url} alt={modelo.nome ?? ""} className="w-full h-full object-cover" />
        ) : (
          // Zoom ao clicar (padrão do sistema). O ImagePreview faz stopPropagation → NÃO dispara o
          // onClick do <Card> (abrir o Sheet); mesmo padrão do CardCover do Desenvolvimento.
          <ImagePreview src={url} alt={modelo.nome ?? ""} className="h-full w-full">
            <img src={url} alt={modelo.nome ?? ""} className="w-full h-full object-cover" />
          </ImagePreview>
        )}
      </div>
      {compact ? (
        // Compacto (mobile / desktop c/ muitas colunas): só o essencial — nome · REF · preço de
        // venda · markup (decisão do dono set/2026) · etapa (selo pequeno, B1 23/set). Toque abre o Sheet com o resto. Status por
        // badge (não só a cor da borda — acessibilidade/daltônicos).
        <div className="p-2 space-y-1">
          <div className="flex items-center gap-1">
            <h3 className="font-medium text-xs leading-tight truncate">{modelo.nome || "Sem nome"}</h3>
            {ehOrigemComprada(modelo.origem) && (
              <StatusBadge tone="info" className="text-[10px] normal-case tracking-normal shrink-0">{rotuloOrigemLane(modelo.origem)}</StatusBadge>
            )}
            <button type="button" title="Abrir card" aria-label="Abrir card"
              className="ml-auto shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={(e) => { e.stopPropagation(); onAbrir(); }}>
              <ExternalLink className="h-3.5 w-3.5" />
            </button>
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" aria-label="Mais ações"
                  className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={(e) => e.stopPropagation()}>
                  <MoreHorizontal className="h-3.5 w-3.5" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-56 p-1" onClick={(e) => e.stopPropagation()}>
                {/* O motivo do botão desabilitado também sai num "i" ao lado (como o Excluir do Sheet): botão desabilitado não recebe foco por teclado e `title` não aparece no toque. */}
                <div className="flex items-center gap-1">
                  <PopoverClose asChild>
                    <button type="button" onClick={onExcluir} disabled={!!excluirTravado} title={excluirTravado ?? undefined}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-40">
                      <Trash2 className="h-4 w-4" /> Excluir
                    </button>
                  </PopoverClose>
                  {excluirTravado && <InfoHover ariaLabel="Por que não exclui" className="mr-1">{excluirTravado}</InfoHover>}
                </div>
              </PopoverContent>
            </Popover>
          </div>
          <div className="flex items-center gap-1">
            <StatusBadge tone={meta.tone} className={`rounded-full px-1.5 py-0.5 ${meta.className ?? ""}`}>{meta.label}</StatusBadge>
            {refModelo && <span className="ml-auto truncate font-mono text-[10px] text-muted-foreground">{refModelo}</span>}
          </div>
          {/* Selo da etapa no COMPACTO (B1, dono 23/set): linha própria abaixo do status/REF, só o rótulo (+ no máximo
              o ícone Zap/Pin com a chave ligada); trunca em vez de alargar o card (360/390 px). */}
          <div className="flex min-w-0"><EtapaKanbanBadge selo={etapa} compacto /></div>
          {podeVerCustos && (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-medium tabular-nums">{preco != null ? brl(preco) : "—"}</span>
              <span className="tabular-nums text-muted-foreground">{markup != null ? `${Number(markup).toLocaleString("pt-BR",{maximumFractionDigits:2})}×` : "—"}</span>
            </div>
          )}
        </div>
      ) : (
        // Corpo cheio TABULADO (redesenho set/2026): tabela título · valor, uma linha por info.
        // Mesmos dados de antes + REF, preço editável, total de peças (est/real) e custo total.
        // Status segue na borda esquerda do card (sem badge, poupa linha). Ações do item no header.
        <div className="text-xs">
          {/* header: nome + origem + versão + abrir/⋯ (ações do ITEM, §L) */}
          <div className="flex items-start justify-between gap-2 px-2.5 pt-2.5 pb-1">
            <h3 className="font-semibold text-sm leading-tight truncate">{modelo.nome || "Sem nome"}</h3>
            {ehOrigemComprada(modelo.origem) && (
              <StatusBadge tone="info" className="normal-case tracking-normal shrink-0">{rotuloOrigemLane(modelo.origem)}</StatusBadge>
            )}
            <VersaoBadge versao={modelo.versao} />
            <button type="button" title="Abrir card" aria-label="Abrir card"
              className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={(e) => { e.stopPropagation(); onAbrir(); }}>
              <ExternalLink className="h-4 w-4" />
            </button>
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" aria-label="Mais ações"
                  className="shrink-0 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  onClick={(e) => e.stopPropagation()}>
                  <MoreHorizontal className="h-4 w-4" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-56 p-1" onClick={(e) => e.stopPropagation()}>
                {/* O motivo do botão desabilitado também sai num "i" ao lado (como o Excluir do Sheet): botão desabilitado não recebe foco por teclado e `title` não aparece no toque. */}
                <div className="flex items-center gap-1">
                  <PopoverClose asChild>
                    <button type="button" onClick={onExcluir} disabled={!!excluirTravado} title={excluirTravado ?? undefined}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-40">
                      <Trash2 className="h-4 w-4" /> Excluir
                    </button>
                  </PopoverClose>
                  {excluirTravado && <InfoHover ariaLabel="Por que não exclui" className="mr-1">{excluirTravado}</InfoHover>}
                </div>
              </PopoverContent>
            </Popover>
          </div>
          {/* REF (mono, só quando há) */}
          {refModelo && <div className="px-2.5 pb-1 font-mono text-[11px] text-muted-foreground truncate">{refModelo}</div>}
          {/* Selo da etapa do kanban (F2, decisão 5): Planejamento antes da Ordem de Criação; Lançado; senão a
              coluna do Dev (+ automática/fixado com a chave ligada). O compacto tem a versão pequena (B1). */}
          <div className="px-2.5 pb-1.5"><EtapaKanbanBadge selo={etapa} /></div>
          {/* tabela título · valor (layout fixo p/ não extrapolar o card) */}
          <table className="w-full table-fixed border-collapse [&_td]:border-t [&_td]:border-dashed [&_td]:border-border/70 [&_td]:px-2.5 [&_td]:py-[5px] [&_td]:overflow-hidden">
            <tbody className="align-middle">
              {/* Preço de venda — editável inline quando podeEditarPreco; senão read-only (gated ver custos) */}
              <tr>
                <td className="w-[44%] text-muted-foreground whitespace-nowrap">Preço de venda</td>
                <td className="w-[56%] text-right" onClick={(e) => e.stopPropagation()}>
                  {!podeVerCustos ? <span className="text-muted-foreground">—</span>
                    : podeEditarPreco && !precoTravado ? (
                      // Rascunho por card: digitar/Enter/blur NÃO gravam; ✓ grava (interno/revenda/importado pela
                      // mutation certa em `onPrecoVenda`) e ↺ desfaz. Vale para TODAS as origens.
                      <PrecoVendaCell precoVenda={precoVenda} placeholder={preco != null ? brl(preco) : "ex. 0,00"}
                        colabPath={`card-preco:${modelo.id}`} onSave={onPrecoVenda} />
                    ) : (
                      <span className="inline-flex items-center justify-end gap-1">
                        <span className="font-medium tabular-nums">{precoVenda != null && precoVenda > 0 ? brl(precoVenda) : preco != null ? brl(preco) : "—"}</span>
                        {precoTravado && <InfoHover ariaLabel="Preço travado">{precoTravado}</InfoHover>}
                      </span>
                    )}
                </td>
              </tr>
              {/* Coleção | Subcoleção */}
              <tr><td colSpan={2} className="text-muted-foreground">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="truncate">{colecaoNome ?? "—"}</span>
                  <span className="truncate text-right shrink-0 max-w-[50%]">{modelo.subcolecao || "—"}</span>
                </div>
              </td></tr>
              {/* Lançamento planejado — acima do Lançamento real (somente leitura no card; edição no Sheet / Definir em massa) */}
              <tr><td colSpan={2}>
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-muted-foreground truncate">Lançamento planejado</span>
                  <span className="shrink-0 tabular-nums text-right">{fmtDataBR((modelo as any).data_lancamento ?? null) ?? "—"}</span>
                </div>
              </td></tr>
              {/* Lançamento real — data editável + foguete (mesma lógica de antes). DateField compacto: desde a L1 a altura
                  mora no div DE DENTRO ([&>div]); 28px no desktop, 40px no celular (= foguete), input e botão do
                  calendário preenchem essa altura. */}
              <tr>
                <td className="text-muted-foreground whitespace-nowrap">Lançamento real</td>
                <td className="text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1.5 min-w-0">
                    <DateField value={dtLanc} onChange={(e) => setDtLanc(e.target.value)}
                      data-colab-path={`card-data-lanc:${modelo.id}`}
                      className="w-[7.75rem] shrink-0 [&>div]:h-7 max-md:[&>div]:h-10 [&_input]:h-full [&_input]:pl-2 [&_input]:pr-7 max-md:[&_input]:pr-9 [&_input]:text-xs [&_button]:w-7 max-md:[&_button]:w-9 [&_svg]:h-3.5 [&_svg]:w-3.5" />
                    {/* [modularidade F3 I1] "pronto" sem Data de Lançamento não lança (o servidor recusa): foguete travado com o motivo. */}
                    <button type="button" disabled={lancStatus == null || (lancStatus === "pronto" && !dtLanc)}
                      aria-label={lancStatus === "lancado" ? "Cancelar lançamento" : "Lançar"}
                      title={lancStatus === "lancado" ? "Cancelar lançamento" : lancStatus === "pronto" ? (dtLanc ? "Lançar este modelo" : TEXTO_LANCAR_DATA) : textoLancarExige(cqExigido)}
                      onClick={() => onLancar(dtLanc || null, lancStatus !== "lancado")}
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border max-md:h-10 max-md:w-10 ${
                        lancStatus === "lancado" ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700"
                        : lancStatus === "pronto" && dtLanc ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                        : "cursor-not-allowed border-input text-muted-foreground/60"}`}>
                      <Rocket className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
              {/* Linha */}
              <tr><td className="text-muted-foreground whitespace-nowrap">Linha</td>
                <td className="text-right truncate" title={linhaNome ?? undefined}>{linhaNome ?? "—"}</td></tr>
              {/* Total de peças — laranja = estimativa (grade planejada) · preto = real (Grade Real do CQ confirmada) */}
              <tr><td className="text-muted-foreground whitespace-nowrap">Total peças</td>
                <td className="text-right tabular-nums">
                  {pecasReal != null
                    ? <span className="font-semibold text-foreground" title="Real — Grade Real do CQ confirmada">{pecasReal.toLocaleString("pt-BR")}</span>
                    : pecasEst != null
                    ? <span className="font-semibold text-[var(--warning)]" title="Estimativa — grade planejada">{pecasEst.toLocaleString("pt-BR")}</span>
                    : <span className="text-muted-foreground">—</span>}
                </td></tr>
              {/* Markup real (gated) */}
              <tr><td className="text-muted-foreground whitespace-nowrap">Markup</td>
                <td className="text-right tabular-nums">{podeVerCustos ? (markup != null ? `${Number(markup).toLocaleString("pt-BR",{maximumFractionDigits:2})}×` : "—") : <span className="text-muted-foreground">—</span>}</td></tr>
              {/* Materiais (= custo − M.O. embutida; rótulo previsto/real via selo no title) (gated) */}
              <tr><td className="text-muted-foreground whitespace-nowrap">Materiais</td>
                <td className="text-right tabular-nums" title={custoReal ? "real (do BOM)" : "previsto"}>{podeVerCustos ? (custoMat != null ? brl(custoMat) : "—") : <span className="text-muted-foreground">—</span>}</td></tr>
              {/* Mão de obra — valor + ✓/✗; estado = botão aceso (multi-serviço vira sub-lista). Gated.
                  Revenda/importado (set/2026): a MO é a MESMA fonte `modelo_servico_mo` — a sub-lista
                  com aprovar/reprovar aparece igual ao manufaturado (antes um gate `!ehOrigemComprada`
                  a escondia, deixando só o valor read-only sem botões). */}
              {(podeVerCustos || podeAprovarMaoObra) && moEstado !== "sem_servico" ? (
                <tr><td colSpan={2} className="!p-0">
                  <MoListaSection
                    linhas={linhasMO}
                    podeVerCustos={podeVerCustos}
                    podeAprovarMaoObra={podeAprovarMaoObra}
                    onAprovar={onAprovarMO}
                    onReprovar={onReprovarMO}
                    pendingLinhaId={pendingLinhaMO}
                  />
                </td></tr>
              ) : (
                <tr><td className="text-muted-foreground whitespace-nowrap">Mão de obra</td>
                  <td className="text-right tabular-nums">{podeVerCustos ? (moEstado === "sem_servico" ? "—" : maoObra != null ? brl(maoObra) : "—") : <span className="text-muted-foreground">—</span>}</td></tr>
              )}
              {/* Custo total (linha destacada) (gated) */}
              <tr className="font-semibold [&>td]:bg-muted/40">
                <td className="text-foreground whitespace-nowrap">Custo total</td>
                <td className="text-right tabular-nums">{podeVerCustos ? (custo != null ? brl(custo) : "—") : <span className="text-muted-foreground font-normal">—</span>}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Card>
    {node}
    </>
  );
}


/* ============ BATCH — criar vários cards ============ */

type CatRow = {
  categoria_id: string | null;
  quantidade: string; // mantido como texto p/ permitir apagar/digitar livremente
};

// Quantidade digitada → inteiro (vazio/invalid = 0).
const parseQtd = (s: string) => {
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const emptyCatRow = (): CatRow => ({
  categoria_id: null,
  quantidade: "1",
});

function BatchCardsDialog({
  meses, anos, grupos, categorias, linhas, onClose, onSaved,
}: {
  meses: Opt[]; anos: Opt[]; grupos: Opt[]; categorias: CatOpt[]; linhas: LinhaOpt[];
  onClose: () => void; onSaved: () => void;
}) {
  const { lista: lancamentos, pronto: lancPronto, erro: lancErro, refetch: lancRefetch } = useLancamentoOpcoes();
  const grupoMap = Object.fromEntries(grupos.map((g) => [g.id, g.nome]));
  // Rótulo "Grupo › Categoria" (a lista é plana; sem o grupo, categorias homônimas confundem).
  const catLabel = (c: CatOpt) => (c.grupo_id && grupoMap[c.grupo_id] ? `${grupoMap[c.grupo_id]} › ${c.nome}` : c.nome);
  // Campos compartilhados por todos os cards (mesmo "core" do Novo Modelo,
  // sem nome/estilista/tecido/fotos).
  const { isModuleEnabled: batchIsModuleEnabled } = useTenantModules();
  const otbOn = batchIsModuleEnabled("otb");
  const orc = useOrcamento();
  const { data: colecoesBatch = [] } = useQuery({
    queryKey: ["otb-colecoes-opts"],
    enabled: otbOn,
    queryFn: async () => {
      const { data } = await supabase.from("colecoes").select("id, nome, mes_id, ano_id").order("nome");
      return (data ?? []) as { id: string; nome: string; mes_id: string | null; ano_id: string | null }[];
    },
  });
  const [colecao, setColecao] = useState("");
  const [colecaoId, setColecaoId] = useState<string | null>(null);
  const [subcolecao, setSubcolecao] = useState("");
  const [linhaId, setLinhaId] = useState<string | null>(null);
  const { data: subOpts = [] } = useQuery({
    queryKey: ["batch-subcolecoes", colecaoId],
    enabled: otbOn && !!colecaoId,
    queryFn: async () => (await supabase.from("colecao_subcolecoes").select("nome").eq("colecao_id", colecaoId!).order("ordem")).data?.map((r: any) => r.nome as string) ?? [],
  });
  const [status, setStatus] = useState("em_planejamento");
  const [semana, setSemana] = useState("");
  const [mesId, setMesId] = useState<string | null>(null);
  const [anoId, setAnoId] = useState<string | null>(null);
  const [rows, setRows] = useState<CatRow[]>([emptyCatRow()]);
  // urg R2 T12 (P-306 B) — os cards criados aqui são sempre INTERNOS (o payload não traz `origem`; default do banco): nascem com os
  // insumos padrão da loja. A lista carrega junto; enquanto carrega ou se a rede falhar o Criar espera (P-57), com "Tentar de novo".
  const insumosPadrao = useInsumosPadrao(true);
  // loss-geral T9 — % Loss padrão da loja: os insumos padrão de cada card criado em lote nascem com ele. O Criar NÃO trava por ele: o lote espera a leitura
  // (`garantir`) na hora de aplicar; padrão desconhecido (erro) = o lote omite `loss_percent` e o servidor aplica o padrão da loja.
  const lossEstado = useLossPadraoEstado();

  const { dirty } = useDirtySnapshot({ colecao, colecaoId, subcolecao, linhaId, status, semana, mesId, anoId, rows });
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose });

  const total = rows.reduce(
    (sum, r) => sum + (r.categoria_id ? parseQtd(r.quantidade) : 0),
    0,
  );

  const setRow = (i: number, patch: Partial<CatRow>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const addRow = () => setRows((rs) => [...rs, emptyCatRow()]);
  const removeRow = (i: number) => setRows((rs) => rs.filter((_, j) => j !== i));

  // Cada categoria só pode aparecer uma vez (sem subcategoria no Planejamento).
  const usedCats = (exceptIdx: number) =>
    new Set(
      rows
        .filter((r, j) => j !== exceptIdx && r.categoria_id)
        .map((r) => r.categoria_id as string),
    );

  const create = useMutation({
    mutationFn: async () => {
      const payloads: any[] = [];
      const combos = new Set<string>();
      for (const r of rows) {
        if (!r.categoria_id) continue;
        const qtd = parseQtd(r.quantidade);
        if (qtd < 1)
          throw new Error("A quantidade de cada categoria deve ser ao menos 1.");
        if (combos.has(r.categoria_id))
          throw new Error("Há categorias repetidas. Some as quantidades.");
        combos.add(r.categoria_id);
        for (let n = 0; n < qtd; n++) {
          payloads.push({
            nome: "",
            estilista_id: null,
            colecao,
            colecao_id: colecaoId,
            subcolecao,
            linha_id: linhaId,
            semana,
            mes_id: mesId,
            ano_id: anoId,
            categoria_principal_id: r.categoria_id,
            tecidos_planejados: [],
            status_planejamento: status,
            fotos_modelo: [],
            fotos_referencia: [],
            observacoes_gerais: "",
            versao: 1,
            modelo_base_id: null,
          });
        }
      }
      if (payloads.length === 0) throw new Error("Selecione ao menos uma categoria.");
      // Campos obrigatórios (Task 9, item B): o % Loss padrão é resolvido ANTES do INSERT — o marcador de criação vale 10 minutos, e os insumos vão logo depois do INSERT, sem leitura no meio.
      const lossPadrao = await lerLossPadraoAntesDoInsert(insumosPadrao.linhas.length > 0, lossEstado.garantir);
      // tenant_id é preenchido pelo trigger set_tenant_id.
      const { data: criados, error } = await supabase.from("modelos").insert(payloads).select("id");
      if (error) throw error;
      // Os cards JÁ existem: daqui em diante nada pode derrubar a criação (falha de insumos vira aviso no toast, por card).
      const ids = ((criados ?? []) as { id: string }[]).map((c) => c.id);
      const insumos = await aplicarInsumosPadraoEmLote(ids, insumosPadrao.linhas, (nome, args) => supabase.rpc(nome as any, args as any), lossPadrao);
      return { n: payloads.length, aplicados: insumos.aplicados, falhas: insumos.falhas.length, comInsumos: insumosPadrao.linhas.length > 0, orfaos: insumosPadrao.orfaos };
    },
    onSuccess: ({ n, aplicados, falhas, comInsumos, orfaos }) => {
      const r = resumoToastLote(n, aplicados, falhas, comInsumos, orfaos);
      if (r.tipo === "warning") toast.warning(r.texto);
      else toast.success(r.texto);
      onSaved();
      onClose();
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao criar cards")),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o) requestClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto max-sm:[&>button]:hidden max-sm:!inset-0 max-sm:!h-[100dvh] max-sm:!max-h-[100dvh] max-sm:!w-full max-sm:!max-w-none max-sm:!translate-x-0 max-sm:!translate-y-0 max-sm:!rounded-none max-sm:!border-0 max-sm:!grid-rows-[auto_minmax(0,1fr)_auto] max-sm:!overflow-hidden">
        <DialogHeader className="max-sm:shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <span>Criar vários cards</span>
            <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5 max-sm:min-h-0 max-sm:min-w-0 max-sm:overflow-y-auto">
          <div>
            <p className="text-sm font-medium mb-2">Campos compartilhados</p>
            <p className="text-xs text-muted-foreground mb-3">Aplicados a todos os cards criados.</p>
            <div className="grid sm:grid-cols-2 gap-3">
              {otbOn ? (
                <FieldSelect
                  label="Coleção"
                  value={colecaoId ?? null}
                  onChange={(v) => {
                    const col = colecoesBatch.find((c) => c.id === v);
                    setColecaoId(v);
                    setColecao(col?.nome ?? colecao);
                    if (!mesId && col?.mes_id) setMesId(col.mes_id);
                    if (!anoId && col?.ano_id) setAnoId(col.ano_id);
                    setSubcolecao("");
                    setLinhaId(null);
                  }}
                  options={colecoesBatch.map((c) => ({ id: c.id, nome: orcLabel(c.nome, orc.colecao(c.id)) }))}
                />
              ) : (
                <FieldText label="Coleção" value={colecao} onChange={setColecao} />
              )}
              <div className="grid gap-1">
                <Label>Status</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {otbOn && (
                <div className="grid gap-1">
                  <Label>Subcoleção</Label>
                  <Select value={subcolecao || "__none__"} onValueChange={(v) => setSubcolecao(v === "__none__" ? "" : v)} disabled={!colecaoId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">—</SelectItem>
                      {subOpts.map((s) => (
                        <SelectItem key={s} value={s}>{orcLabel(s, orc.subcolecao(colecaoId, s))}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="grid gap-1">
                <Label>Lançamento</Label>
                {/* M2: sem a lista da loja (carregando / 1ª carga com erro) não oferece o padrão 1..5 — gravaria um número que a loja removeu */}
                <Select value={semana || ""} onValueChange={setSemana} disabled={!lancPronto}>
                  <SelectTrigger><SelectValue placeholder={lancPronto ? "Selecione…" : "Carregando…"} /></SelectTrigger>
                  <SelectContent>
                    {opcoesLancamento(lancamentos, semana).map((o) => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
                {lancErro && (
                  <p className="text-xs text-destructive">
                    Não foi possível carregar os lançamentos.{" "}
                    <button type="button" className="underline" onClick={() => void lancRefetch()}>Tentar de novo</button>
                  </p>
                )}
              </div>
              <FieldSelect label="Mês de Planejamento" value={mesId} onChange={(v) => setMesId(v)} options={meses} />
              <FieldSelect label="Ano" value={anoId} onChange={(v) => setAnoId(v)} options={anos} />
              {otbOn && (
                <div className="grid gap-1">
                  <Label>Linha</Label>
                  <Select value={linhaId ?? "__none__"} onValueChange={(v) => setLinhaId(v === "__none__" ? null : v)} disabled={!colecaoId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">—</SelectItem>
                      {linhas.map((l) => (
                        <SelectItem key={l.id} value={l.id}>{orcLabel(l.nome, orc.nivel3(colecaoId, subcolecao, l.id))}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
          </div>

          <div>
            <p className="text-sm font-medium mb-2">Categorias</p>
            <p className="text-xs text-muted-foreground mb-3">
              Selecione a categoria e a quantidade de cards.
            </p>
            <div className="space-y-2">
              {rows.map((r, i) => {
                const used = usedCats(i);
                const opts = categorias.filter(
                  (c) => !used.has(c.id) || c.id === r.categoria_id,
                );
                return (
                  <div key={i} className="flex flex-wrap items-end gap-2 rounded-md border p-2">
                    <div className="grid gap-1 flex-1 min-w-[150px]">
                      <Label className="text-xs">Categoria</Label>
                      <Select
                        value={r.categoria_id ?? ""}
                        onValueChange={(v) => setRow(i, { categoria_id: v })}
                      >
                        <SelectTrigger><SelectValue placeholder="Selecione…" /></SelectTrigger>
                        <SelectContent>
                          {opts.map((c) => <SelectItem key={c.id} value={c.id}>{catLabel(c)}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="grid gap-1 w-20">
                      <Label className="text-xs">Qtd</Label>
                      <Input
                        type="text"
                        inputMode="numeric"
                        value={r.quantidade}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === "" || /^\d+$/.test(v)) setRow(i, { quantidade: v });
                        }}
                        onBlur={() => {
                          const n = parseQtd(r.quantidade);
                          setRow(i, { quantidade: String(n > 0 ? n : 1) });
                        }}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => removeRow(i)}
                      disabled={rows.length === 1}
                      aria-label="Remover categoria"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                );
              })}
            </div>
            <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={addRow}>
              <Plus className="h-4 w-4 mr-1" /> Adicionar categoria
            </Button>
          </div>

          <p className="text-sm text-muted-foreground">
            Total: <span className="font-medium text-foreground">{total}</span>{" "}
            {total === 1 ? "card" : "cards"} serão criados.
          </p>
          {insumosPadrao.erro && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Não foi possível carregar os insumos padrão da loja. O Criar fica travado até carregar.</span>
              <Button type="button" variant="outline" size="sm" onClick={insumosPadrao.tentarDeNovo}>Tentar de novo</Button>
            </div>
          )}
          {/* Por que "Total 0" com Qtd 1? A linha só conta com categoria escolhida (laudo jul/2026). */}
          {total === 0 && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />Escolha a categoria em cada linha para os cards serem contados.
            </p>
          )}
          {otbOn && colecaoId && (() => {
            const cb = orc.colecao(colecaoId);
            if (!cb) return null;
            const sb = subcolecao ? orc.subcolecao(colecaoId, subcolecao) : null;
            const nb = (linhaId && subcolecao) ? orc.nivel3(colecaoId, subcolecao, linhaId) : null;
            const proj = (b: { total: number; realizado: number } | null) => b ? `${b.realizado + total}/${b.total}` : null;
            return (
              <p className="text-xs text-muted-foreground">
                Com esse planejamento: <b>{proj(cb)}</b> nesta coleção
                {sb && <> · <b>{proj(sb)}</b> nesta subcoleção</>}
                {nb && <> · <b>{proj(nb)}</b> nesta linha</>}
              </p>
            );
          })()}
        </div>

        <DialogFooter className="gap-2 max-sm:shrink-0 max-sm:flex-row max-sm:items-center max-sm:border-t max-sm:bg-background max-sm:-mx-4 max-sm:-mb-4 max-sm:px-4 max-sm:py-3">
          <Button variant="outline" onClick={requestClose} aria-label="Voltar" className="shrink-0 max-sm:aspect-square max-sm:px-0">
            <ArrowLeft className="h-4 w-4 sm:mr-1" />
            <span className="max-sm:sr-only">Voltar</span>
          </Button>
          <Button className="max-sm:ml-auto" onClick={() => create.mutate()} disabled={create.isPending || total === 0 || insumosPadrao.carregando || insumosPadrao.erro}>
            {create.isPending ? "Criando…" : `Criar ${total} ${total === 1 ? "card" : "cards"}`}
          </Button>
        </DialogFooter>

        <UnsavedChangesGuard confirm={confirm} message="Há dados não salvos na criação de cards." />
      </DialogContent>
    </Dialog>
  );
}

