import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { mensagemErro, mensagemErroAoContinuar, mensagemLacrado, parseSobraNaoConfirmada, TEXTO_SALVOU_AO_MESMO_TEMPO } from "@/lib/erro-mensagem";
import { supabase } from "@/integrations/supabase/client";
import { corApelidoLabel } from "@/lib/variante";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ReplicarCardsDialog } from "@/components/plan-tecido/ReplicarCardsDialog";
import { Checkbox } from "@/components/ui/checkbox";
import { NumberInput } from "@/components/shared/NumberInput";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { VarianteSwatch } from "@/components/shared/VarianteSwatch";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { AgrupamentoButton, FilterButton } from "@/components/shared/filters";
import { useAgrupamentoState } from "@/hooks/useAgrupamentoState";
import { ColabBanner } from "@/components/shared/ColabBanner";
import { ColabPresenceOverlay } from "@/components/shared/ColabPresenceOverlay";
import { CursoresDoRegistro } from "@/components/shared/CursoresDoRegistro";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import { useColabRegistro } from "@/hooks/useColabRegistro";
import type { Conflito } from "@/lib/colab/merge";
import { mergeArvorePorSlot, restaurarSlotNaArvore } from "@/lib/plan-tecido/colab-merge-arvore";
import { ArrowLeft, ShoppingCart, Plus, X, Tag, PanelLeft, Ruler, ChevronDown, ChevronRight, Boxes, BrushCleaning, CopyPlus, LayoutGrid } from "lucide-react";
import { EditarMixDialog } from "@/components/plan-tecido/EditarMixDialog";
import { StatusBadge } from "@/components/shared/StatusBadge";
import {
  semearComModelos, mergeArvore, moverParaFamiliaDoTecido, moverParaLinha, linhasGravadasPeloSave, normalizarCategoriasAuto, semPrecoNasVagasComCard, limparSlotsOrfaos, comOrdemDasVagas, contarVagasCardSaiuComMateriais, textoAvisoCardSaiu, slotOrfaoTemDados, idsDeCardsVivos, cardsForaDaLista, listaDeCardsEmDia, type SeedInput, type ModeloReal,
} from "@/lib/plan-tecido/engine";
import type { PtArvore, PtMaterial, PtVariante, PtSlot, PtSub } from "@/lib/plan-tecido/types";
import { ModelCard } from "@/components/plan-tecido/ModelCard";
import { modelosReaisDe } from "@/lib/plan-tecido/modelos-reais";
import { refazerAteFresco, esperarOciosas } from "@/lib/plan-tecido/buscas-frescas";
import {
  SobrescritaPendenteError, SobraPendenteError, aplicarTotaisSobra, arvoreComConfirmacoes, cardsParaSalvar, cardsSemCorComPecas, comMarcasDoServidor, conduzirCriarCards, criarCardsSeLivre, idsDosAutoresDaSobra, materiaisDoSlot, motivoTravado,
  semMarcasDeSobra, slotParaCriarCard, slotsParaConfirmar, sobraPendentes, textoAvisos, textoErroGradeNaoFecha, textoErroSobraNaoConfirmada, textoPulados,
  type AvisoSalvar, type CardSalvar, type PuladoSalvar, type ResultadoCriarCards,
} from "@/lib/plan-tecido/salvar-cards";
import { criarPortaoDoDialogo, desfechoDoSalvar, garantirSalvoComPortao, novoSalvarEmVoo, registrarEdicaoEmVoo, salvarAposConfirmar, type SalvarEmVoo } from "@/lib/plan-tecido/salvar-em-voo";
import { ConfirmarSobraDialog } from "@/components/shared/ConfirmarSobraDialog";
import type { ItemSobra } from "@/lib/grade-sobra";
import { fontesDaVaga } from "@/lib/foto-principal";
import { useNomesUsuarios } from "@/hooks/useNomesUsuarios";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { fmtDataHoraFuso } from "@/lib/audit-legivel";
import { RecolherMenu } from "@/components/plan-tecido/RecolherMenu";
import { montarFiltrosPlanTecido } from "@/lib/plan-tecido/filtro-painel";
import { ResumoPanel } from "@/components/plan-tecido/ResumoPanel";
import { usePlanTecidoResumoVenda } from "@/lib/plan-tecido/usePlanTecidoResumoVenda";
import { ResumoVenda } from "@/components/shared/ResumoVenda";
import { precoDoCard } from "@/lib/preco";
import { precoCardDoPlano, custoDetalheDoCard, type PrecoCardFn } from "@/lib/plan-tecido/preco-vaga";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useArtigosTecido } from "@/lib/plan-tecido/useArtigosTecido";
import { tecidosDaArvore, tecido1Do, slotMetros, fmtMetros, type VinculoDetalhe, ehReprovado, reprovadoSaiDaDemanda, slotContaNaDemanda, cadEnviadoCorte, statusEfetivoDaVaga, modelosReprovadosDeVagas, slotPassaFiltroStatus, slotPassaFiltroLinha } from "@/lib/plan-tecido/calc";
import { useTenantModules } from "@/hooks/useTenantModules";
import { useRequerModulo } from "@/hooks/useRequerModulo";
import { InfoHover } from "@/components/shared/InfoHover";
import { efeitoDaCarga, igual, normalizarArvoreDistribuicao, type OpcoesDist } from "@/lib/plan-tecido/atendimento";
import { replicarAdicaoNosSlots } from "@/lib/plan-tecido/replicar-variantes";
import { ehOrigemComprada } from "@/lib/origem";
import { lerKanbanAutoConfig, type ModeloKanban } from "@/lib/kanban-auto";
import { modeloKanbanDoEmbed } from "@/lib/kanban-card-selo";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useLossPadrao } from "@/hooks/useLossPadrao";
import { useCardsComOc } from "@/hooks/useCardsComOc";
import { lossInicial } from "@/lib/loss-qtd";
import { materiaisComAplicado } from "@/lib/plan-tecido/aplicar-em-massa";
import type { KanbanDoCard } from "@/components/plan-tecido/ModelCard";
import { FazerPedidoWizard, type PreviaRpc } from "@/components/plan-tecido/FazerPedidoWizard";
import { ModoPlanoView } from "@/components/plan-tecido/ModoPlanoView";
import { LupaProduto } from "@/components/shared/LupaProduto";
import { chaveFocoSlot, itensLupaDaArvore, filtrosQueEscondem, textoFiltrosSoltos, subIndexDoSlot, faixasOutras, type ItemLupaArvore } from "@/lib/plan-tecido/foco";
import { PlanTecidoDrawer, type DrawerState, type DrawerKind } from "@/components/plan-tecido/PlanTecidoDrawer";
import { useSituacaoOcs } from "@/lib/plan-tecido/useSituacaoOcs";
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useSensor, useSensors, pointerWithin, rectIntersection, type DragEndEvent, type CollisionDetection } from "@dnd-kit/core";
import { DroppableLane, DroppableLaneHeader, DraggableCard, type DragHandle } from "@/components/plan-tecido/dnd";
import { marcarTamanhoTocado, slotDaBase, soTamanhoMudou, textoTamanhoRevertido } from "@/lib/plan-tecido/tamanho-tocado";
import { useIntegracaoEstados } from "@/hooks/useIntegracaoEstado";
import { colunasTravadas, ehErroIntegracaoTravado, estadoIntegracaoFresco, invalidarEstadoSeTravado } from "@/lib/integracao/trava";
// Lacrado (dez/2026): o produto lacrado trava SÓ a grade. `grade-lacrada` = o espelho puro da trava (voltar a grade ao valor salvo); o gancho trata o lacre que chega com a tela aberta (e o aviso).
import { restaurarGradeLacradaNaArvore } from "@/lib/plan-tecido/grade-lacrada";
import { useGradeLacradaQueChega } from "@/components/plan-tecido/useGradeLacradaQueChega";
import { lacreDaLinha, textoGradeLacrada, type Lacre } from "@/lib/lacrado";
import { cn } from "@/lib/utils";
import { CLASSE_OPCOES_NORMAIS, CLASSE_PLACEHOLDER } from "@/lib/placeholder";

type Nome = { id: string; nome: string };

// M2 (T5 fix1): default estável do array de tamanhos — um `[]` literal no default do useQuery cria
// uma referência NOVA a cada render; como `tamanhos` entra em `distOpts` (useMemo), isso reentraria o
// memo (e a fonte "mudou") a cada render enquanto a query estiver vazia/erro. Módulo = 1 referência só.
const TAMANHOS_VAZIO: string[] = [];

// F4a T6 — mapa de condições do kanban vazio ESTÁVEL (referência fixa: não invalida os memos dos cards enquanto carrega).
const KANBAN_COND_VAZIO: Record<string, Record<string, boolean>> = {};

// Chave estável por slot (prefere o id do banco, senão usa índices)
function chaveSlot(slotId: string | undefined, si: number, li: number, sli: number): string {
  return slotId ?? `${si}-${li}-${sli}`;
}

// Detecção de colisão do DnD: prioriza `pointerWithin` (resolve pelo PONTO do cursor — preciso com
// lanes ANINHADAS, ex.: família dentro do header de um mix, cujos rects se sobrepõem) e cai em
// `rectIntersection` (o default) quando o ponteiro não está dentro de nenhum droppable (gaps entre
// lanes). Sem isto, o default `rectIntersection` sozinho resolvia o alvo errado no modo aninhado
// (soltar numa família registrava como soltar no mix, e vice-versa).
const dndCollision: CollisionDetection = (args) => {
  const byPointer = pointerWithin(args);
  return byPointer.length > 0 ? byPointer : rectIntersection(args);
};

// Árvore "fresca" = a semeadura (OTB/BOM vivos) mesclada com o que está salvo no servidor —
// MESMO pipeline usado pelo carregamento normal (engine intocado, só consumido).
// C-050/C-051 (Debugger 2ª rodada): `listaEmDia` = a lista de cards (`modelosDb`) foi lida DEPOIS da árvore salva. Fora de dia, um `modelo_id` da árvore que a lista não conhece pode ser um card CRIADO AGORA por outra pessoa
// — não se conclui "o card saiu" (`limparSlotsOrfaos` o desligaria da vaga e o Salvar gravaria o NULL): `idsDeCardsVivos` mantém ligado todo card que a árvore salva liga. Padrão `true` = o de sempre (o retry do P0409 acabou de reler tudo).
function computeFreshArvore(seed: SeedInput, modelos: ModeloReal[], salvo: PtArvore | null, modelosDb: any[], dist: OpcoesDist, listaEmDia = true): PtArvore {
  const validIds = idsDeCardsVivos(modelosDb, salvo, listaEmDia);
  // Distribuição por produto (R6): o pç derivado (distribuição do T1 e forro/T2 amarrado) é re-derivado aqui. Com
  // `SEM_DERIVAR` devolve a árvore CRUA (o que o banco tem) — a carga normal passa por `efeitoDaCarga` (PR12, item f2).
  return normalizarArvoreDistribuicao(limparSlotsOrfaos(mergeArvore(semearComModelos({ ...seed, modelos }), salvo), validIds), dist);
}
const SEM_DERIVAR: OpcoesDist = { ligado: false, tamanhos: [] };

function rotuloConflitoSlot(c: Conflito | undefined): string {
  const s = (c?.meu ?? c?.dele) as PtSlot | null | undefined;
  return s ? `Slot ${s.nome ?? s.ref ?? "sem modelo"}` : "Slot";
}

type VarSimples = { id: string; nome_variante: string | null; cor: { nome: string | null } | null; apelido: { nome: string | null } | null };

function FormAplicarTecido({
  nSelecionados,
  tipo,
  paleta,
  lossPadrao,
  onConfirmar,
  onCancelar,
}: {
  nSelecionados: number;
  tipo: "tecido" | "forro";
  paleta: { artigo_id: string; papel: string }[];
  /** loss-geral T9 — % Loss padrão da loja: o material aplicado nasce com ele (ausente = 0, como antes). */
  lossPadrao?: number;
  onConfirmar: (material: PtMaterial) => void;
  onCancelar: () => void;
}) {
  const [artigoId, setArtigoId] = useState<string>("");
  const [consumo, setConsumo] = useState<number>(0);
  const [varianteIds, setVarianteIds] = useState<string[]>([]);
  const { tecidoArtigos, forroArtigos } = useArtigosTecido();
  const rotulo = tipo === "forro" ? "forro" : "tecido";

  // filtro DURO: só os artigos do papel adicionados em "Insumos da coleção"
  const paletaIds = paleta.filter((p) => p.papel === tipo).map((p) => p.artigo_id);
  const base = tipo === "forro" ? forroArtigos : tecidoArtigos;
  const opcoes = base.filter((a) => paletaIds.includes(a.id));

  const { data: variantes = [] } = useQuery({
    queryKey: ["form-tecido-variantes", artigoId],
    enabled: !!artigoId,
    queryFn: async () =>
      ((await supabase
        .from("variantes_tecido")
        .select("id, nome_variante, cor:cor_id(nome), apelido:cor_apelido_id(nome)")
        .eq("artigo_id", artigoId)
        .order("id")).data ?? []) as unknown as VarSimples[],
  });

  const artigo = opcoes.find((a) => a.id === artigoId) ?? null;

  const toggle = (vid: string) =>
    setVarianteIds((prev) =>
      prev.includes(vid) ? prev.filter((x) => x !== vid) : [...prev, vid],
    );

  const confirmar = () => {
    if (!artigoId) return;
    const variatesPt: PtVariante[] = varianteIds.map((vid, i) => ({
      variante_tecido_id: vid,
      ordem: i + 1,
      multiplicador: 1,
      grades: {},
      grade_total: 0,
    }));
    const material: PtMaterial = {
      artigo_id: artigoId,
      artigo_nome: artigo?.nome ?? null,
      unidade_medida: artigo?.unidade_medida ?? null,
      rendimento: artigo?.rendimento ?? null,
      preco_por_metro: artigo?.preco_por_metro ?? null,
      tipo,
      numero: 1,
      consumo,
      loss_percent: lossInicial(lossPadrao),
      ordem: 0,
      variantes: variatesPt,
    };
    onConfirmar(material);
  };

  return (
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Aplicar {rotulo} a {nSelecionados} selecionado(s)</AlertDialogTitle>
        <AlertDialogDescription>
          Define o {tipo === "forro" ? "Forro 1" : "Tecido 1"} nos slots selecionados (estado local — salve depois para gravar).
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="space-y-3 py-2">
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium">{tipo === "forro" ? "Forro" : "Tecido"}</label>
          {opcoes.length === 0 ? (
            <div className="rounded border border-dashed p-2 text-xs text-muted-foreground">
              {/* a "paleta" do aplicar em massa = tecidos já usados em algum card do plano
                  ("Insumos da coleção" não é mais uma tela — mensagem fantasma corrigida, laudo) */}
              Nenhum {rotulo} no plano ainda — escolha o {rotulo} em um card primeiro; ele passa a aparecer aqui.
            </div>
          ) : (
          <select
            className={cn("rounded border bg-background px-2 py-1.5 text-sm", !artigoId && CLASSE_PLACEHOLDER, !artigoId && CLASSE_OPCOES_NORMAIS)}
            value={artigoId}
            onChange={(e) => { setArtigoId(e.target.value); setVarianteIds([]); }}
          >
            <option value="">Escolher {rotulo}…</option>
            {opcoes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nome}{a.unidade_medida === "kg" ? " [kg]" : ""}
              </option>
            ))}
          </select>
          )}
        </div>
        {artigoId && (
          <>
            <div className="flex items-center gap-2">
              <label className="text-xs font-medium">Consumo</label>
              <NumberInput
                blankZero
                placeholder="ex. 0"
                className="h-8 w-20 text-right"
                value={consumo}
                onChange={(e) => setConsumo(Number(e.target.value) || 0)}
              />
              <span className="text-xs text-muted-foreground">m</span>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium">Variantes</label>
              <div className="max-h-40 overflow-y-auto rounded border p-1 space-y-1">
                {variantes.length === 0 && (
                  <div className="text-xs text-muted-foreground p-1">Nenhuma variante cadastrada.</div>
                )}
                {variantes.map((v) => (
                  <label key={v.id} className="flex cursor-pointer items-center gap-2 py-0.5 text-xs">
                    <Checkbox
                      checked={varianteIds.includes(v.id)}
                      onCheckedChange={() => toggle(v.id)}
                      className="h-4 w-4"
                    />
                    <span>{corApelidoLabel(v.cor?.nome, v.apelido?.nome)}</span>
                  </label>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel onClick={onCancelar}>Cancelar</AlertDialogCancel>
        <AlertDialogAction disabled={!artigoId} onClick={confirmar}>
          Aplicar a {nSelecionados}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  );
}

export function PlanTecidoSheet({ colecaoId, subInicial = null, modoInicial, focoModelo, onSubChange, onClose }: {
  colecaoId: string;
  /** subcolecao_id vindo da URL (?sub=; "none" = sub sem id) — deep-link direto no canvas. */
  subInicial?: string | null;
  /** `"plano"` (do deep-link do dialog da OC) força o Modo Plano ao abrir. */
  modoInicial?: "plano";
  /** modelo_id a DESTACAR no Modo Plano (deep-link): recolhe as outras faixas + realça o card. */
  focoModelo?: string;
  /** Reflete a subcoleção aberta na URL (replace) — F5/Back seguros; null = voltou p/ etapa 2. */
  onSubChange?: (subId: string | null) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [arvore, setArvore] = useState<PtArvore | null>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  // Colab (Task 3, spec 2026-08-04) — piloto: mesmo padrão do OC Tecido/Plan. Produto, adaptado
  // pra árvore aninhada (merge POR SLOT, ver @/lib/plan-tecido/colab-merge-arvore). `planBaseRef` = última
  // árvore fresca conhecida (base do 3-vias); `touchedSlotIdsRef` = ids de slot que EU editei
  // desde então; `salvoConsumidoRef` evita reprocessar o mesmo `salvo` 2x; `revRef` espelha
  // `colecoes.plan_rev` p/ o `_rev_base` do save; `arvoreLiveRef` é o espelho síncrono usado no
  // retry do onError (a janela do `await` pode ter mudanças que a closure do clique não vê).
  const planBaseRef = useRef<PtArvore | null>(null);
  const touchedSlotIdsRef = useRef<Set<string>>(new Set());
  // Realtime Onda 1 (Task 3): ids de slot que EU REMOVI desde a última carga/save — vai ao `mergeArvorePorSlot`
  // (`removidasIds` → `mergeLinhas`) pra remoção não ser ressuscitada pelo `fresh`. Alimentado em `patch` (funil único de
  // escrita local; mesmo papel do `setItemsTracked` das OCs) e zerado onde o `touched` zera (carga/save/descartar).
  const removidasSlotIdsRef = useRef<Set<string>>(new Set());
  const salvoConsumidoRef = useRef<PtArvore | null | undefined>(undefined);
  const revRef = useRef<number | null>(null);
  const retryRef = useRef(false);
  // Fix round pós-QA (F3) — trava PRÓPRIA do retry de 42501 `integracao_travado:*` (abaixo, no onError):
  // não reusa `retryRef` (essa é do retry do P0409, mecanismo separado) — os dois podem, em teoria,
  // acontecer em saves diferentes sem se atrapalhar.
  const retryIntegracaoRef = useRef(false);
  const arvoreLiveRef = useRef<PtArvore | null>(null);
  arvoreLiveRef.current = arvore;
  // "Tamanho em" (frente Tamanho em, Tarefa 4): `arvoreSalvaRef` = a árvore LOCAL efetivamente salva (com o "Tamanho em"
  // de card travado já revertido — `marcarTamanhoTocado`), que vira a nova base no `onSuccess`; `tamanhoSalvoRef` =
  // modelo_ids cujo "Tamanho em" foi gravado no modelo neste Salvar (o eco do save espera os modelos novos chegarem —
  // senão o seed velho repintava o valor antigo por um instante; ver `atualizarDepoisDoSalvar`).
  const arvoreSalvaRef = useRef<PtArvore | null>(null);
  const tamanhoSalvoRef = useRef<Map<string, "letra" | "numero">>(new Map());
  // F2 fix-linha-persist: `modelos.linha_id` gravado pelo Salvar (card real cuja LANE tem linha e difere do cache dos modelos).
  // O seed coloca o card pela `modelos.linha_id` — sem refrescar o cache dos modelos antes de o eco desligar, a re-semeadura
  // devolveria o card à lane antiga por um instante. Consome em `atualizarDepoisDoSalvar` (mesmo mecanismo do `tamanhoSalvoRef`).
  const linhaSalvaRef = useRef<Map<string, string>>(new Map());
  // E1 T9 — Salvar ÚNICO: vagas cujo "tiraria todas as cores" o dono já confirmou (ids de VAGA; valem para o Salvar seguinte e para o retry do
  // P0409) e os cards que o último Salvar mandou (o texto do `grade_nao_fecha` resolve a cor por eles).
  const confirmadosRef = useRef<Set<string>>(new Set());
  const ultimosCardsRef = useRef<CardSalvar[]>([]);
  // E1 delta da SOBRA (§13): as cores (chave `slotId|varKey`) cuja sobra pela proporção a pessoa CONFIRMOU no diálogo — vão ao servidor com `confirma_sobra: true` (vaga com card pelo `_cards`, vaga sem card pelo `_arvore`).
  // Valem para o Salvar seguinte (e o retry do P0409); a chave sai quando a vaga é editada de novo (`patch`: o total pode ter mudado), no Salvar com sucesso e no descartar. Nunca é estado de tela: só o payload.
  const sobraConfirmadasRef = useRef<Set<string>>(new Set());
  // O diálogo da sobra: `origem` diz quem o pediu — o Salvar (confirmado: salva de novo) ou o "Criar card(s)" (confirmado: segue a criação). null = fechado.
  const [sobraDialogo, setSobraDialogo] = useState<{ itens: ItemSobra[]; origem: "salvar" | "criar" } | null>(null);
  // Espelho SÍNCRONO do diálogo (o `onError`/`ensureSaved` precisam saber, no mesmo tique, se a pergunta está na tela e de quem ela é).
  const sobraDialogoRef = useRef<{ itens: ItemSobra[]; origem: "salvar" | "criar" } | null>(null);
  const abrirSobra = (itens: ItemSobra[], origem: "salvar" | "criar") => { const v = { itens, origem }; sobraDialogoRef.current = v; setSobraDialogo(v); };
  const fecharSobra = () => { sobraDialogoRef.current = null; setSobraDialogo(null); };
  // O PEDIDO de "Criar card(s)" em andamento (o que ia ser criado; a seleção fica na tela): guardado ANTES do Salvar prévio — se ele parar no diálogo da sobra (a vaga editada tem sobra), o diálogo abre como "criar" e
  // Confirmar SEGUE a criação; Cancelar solta o pedido (nada criado, seleção mantida). Zerado quando a criação termina ou falha de vez.
  const criarPendenteRef = useRef<{ elegiveis: string[]; pulados: string[]; semDados: number } | null>(null);
  // O Salvar que o "Criar card(s)" dispara ANTES de criar está no ar (SÓ essa janela — não a chamada `plan_tecido_criar_cards`): o `onError` lê ESTE marcador para abrir o diálogo da sobra como "criar". Um Salvar da pessoa durante
  // o RPC do Criar abre como "salvar" (Confirmar só salva) — nunca cria de novo. E `criandoRef` = trava síncrona de execução única do Criar (uma 2ª entrada sai sem efeito).
  const salvarDoCriarRef = useRef(false);
  const criandoRef = useRef(false);
  // E1 revisão final, I2a (T9-M2): a edição feita DURANTE o Salvar não pode sumir. `editSeqRef` = o contador de edições (só o `patch` o sobe, síncrono); `emVooRef` = o Salvar no ar (o contador no instante em que o
  // payload foi montado + os slots que a pessoa mexeu/removeu DEPOIS). O `onSuccess` pergunta `desfechoDoSalvar`: nada mexido = limpo; senão `dirty` fica e só esses slots seguem tocados (o merge colab os protege).
  const editSeqRef = useRef(0);
  const emVooRef = useRef<SalvarEmVoo | null>(null);
  // E1 revisão final, I2b (T9-M3): quem chama `ensureSaved` (Criar vaga vazia, Replicar, assistente de pedido, SlotOcHint) ESPERA o desfecho da pergunta em que o Salvar prévio parou — o diálogo da sobra (origem "salvar") ou o
  // "tirar todas as cores" (`sobrescritaAbertaRef` = as vagas da pergunta aberta; null = fechada). Confirmar salva de novo e libera a ação; Cancelar a descarta. A pergunta do "Criar card(s)" (origem "criar") é do `conduzirCriarCards`.
  const sobrescritaAbertaRef = useRef<{ slotId: string; nome: string }[] | null>(null);
  const [portaoDaPergunta] = useState(criarPortaoDoDialogo);
  useEffect(() => () => portaoDaPergunta.resolver(false), [portaoDaPergunta]); // desmontou com ação esperando: solta (sem efeito) em vez de pendurar
  const [conflitosSlot, setConflitosSlot] = useState<Conflito[]>([]);
  const conflitosSlotRef = useRef<Conflito[]>([]);
  const [ultimoMergeSlot, setUltimoMergeSlot] = useState<{ atualizados: number; conflitos: Conflito[] } | null>(null);
  // Back/rota com plano sujo confirma ("Descartar?"); trocar ?sub= dentro da MESMA coleção
  // passa livre (o Sheet não desmonta — nada se perde). Laudo das 3 lentes, jul/2026.
  // Fix (dono, ago/2026 — "aviso de descarte 2x", espelhado do mesmo fix em ProdutoAcabadoSheet):
  // confirmar "Descartar" na saída REAL (fechar o Sheet/breadcrumb) passa pelo `open` LOCAL do
  // guarda e chama `onClose` → o pai navega. Nesse instante o Sheet ainda está montado (React só
  // desmonta depois do pai re-renderizar sem `colecao` na URL) — o MESMO `useBlocker` intercepta
  // essa navegação de novo (`dirty` ainda true) e mostra um 2º aviso logo após o 1º confirmado.
  // `justClosingRef` marca "essa navegação É a consequência da minha própria confirmação, deixa
  // passar" — via REF (não state) porque `navPermitida` roda SÍNCRONO dentro do mesmo clique que
  // dispara `navigate()`; consome-se sozinho (1 leitura) pra não virar bypass permanente.
  const justClosingRef = useRef(false);
  const navPermitida = useCallback(
    (next: { pathname?: string; search?: Record<string, unknown> }) => {
      if (justClosingRef.current) {
        justClosingRef.current = false;
        return true;
      }
      return String(next?.pathname ?? "").includes("/criacao/plan-tecido") && next?.search?.colecao === colecaoId;
    },
    [colecaoId],
  );
  // Saída real confirmada ("Descartar"): arma `justClosingRef` ANTES de navegar (comentário
  // acima) e zera o dirty de verdade — o Sheet está desmontando de qualquer forma, mas evita um
  // flash de "ainda sujo" se por algum motivo o pai não desmontar na hora.
  const fecharDeVez = useCallback(() => {
    justClosingRef.current = true;
    setDirty(false);
    onClose();
  }, [onClose]);
  const { requestClose, requestAction, confirm } = useUnsavedGuard({ dirty, onClose: fecharDeVez, blockNav: true, navPermitida });
  const [view, setView] = useState<"subcolecoes" | "canvas">("subcolecoes");
  const [subAtiva, setSubAtiva] = useState(0);
  // Set vazio = Todos; `null` no set = "Sem categoria"; ids = categorias. MULTI (dono, ago/2026) —
  // os chips antigos (single) misturavam categorias sem card nenhum e davam lista vazia.
  const [catFilters, setCatFilters] = useState<Set<string | null>>(new Set());
  // F2 D — filtro de status (SÓ da exibição; nada é apagado do estado/rascunho): default "todos menos reprovado".
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "sem_reprovado">("sem_reprovado");
  // Filtro de LINHA (multi, SÓ da exibição como o de status): Set vazio = todas; `null` no set = "Sem linha".
  const [filtroLinhas, setFiltroLinhas] = useState<Set<string | null>>(new Set());
  const { data: linhasLoja = [] } = useQuery({
    queryKey: ["plan-tecido-linhas"],   // mesma query do seletor de Linha do ModelCard (a tabela `linhas` não tem `ativo`)
    queryFn: async () => {
      const { data, error } = await (supabase.from("linhas" as any) as any).select("id, nome").order("nome");
      if (error) throw error;
      return ((data ?? []) as unknown) as { id: string; nome: string }[];
    },
  });
  const [addCatOpen, setAddCatOpen] = useState(false);
  const [aplicarCatOpen, setAplicarCatOpen] = useState(false);
  // G6 (criar em massa) / G5 (pedido por seleção) — confirmação e progresso das 2 ações novas
  // da barra de seleção.
  const [criarCardsConfirm, setCriarCardsConfirm] = useState<{ elegiveis: string[]; pulados: string[]; semDados: number } | null>(null);
  const [criandoCards, setCriandoCards] = useState(false);
  // "Replicar card(s)": payload (modelos elegíveis + nº ignorados) alimenta o dialog de destino.
  const [replicarPayload, setReplicarPayload] = useState<{ modeloIds: string[]; nIgnorados: number } | null>(null);
  const [replicando, setReplicando] = useState(false);
  const [pedidoSelecaoConfirm, setPedidoSelecaoConfirm] = useState<{ compraveis: string[]; comprados: string[] } | null>(null);
  const [preparandoPedidoSelecao, setPreparandoPedidoSelecao] = useState(false);
  const [slotIdsPedido, setSlotIdsPedido] = useState<string[] | null>(null); // slots do pedido POR SELEÇÃO (null = coleção inteira)
  const [selecao, setSelecao] = useState<Set<string>>(new Set());
  const [recolhidos, setRecolhidos] = useState<Set<string>>(new Set()); // chaves de cards recolhidos
  const [resumoAberto, setResumoAberto] = useState(false); // resumo colapsável (trilho) — RECOLHIDO por default (dono set/2026); botão "Resumo" na toolbar abre
  // MOBILE (<md): Resumo/A comprar/OCs viram ABAS full-width — antes os asides eram
  // hidden md:/lg: e a camada analítica + vincular/desvincular OC não existiam no celular.
  const [mobileTab, setMobileTab] = useState<"canvas" | "resumo" | "comprar" | "oc">("canvas");
  const [drawer, setDrawer] = useState<DrawerState | null>(null); // subsheet "detalhar" (extensão)
  const [lanesRecolhidas, setLanesRecolhidas] = useState<Set<string>>(new Set()); // lanes (categorias) colapsáveis
  const toggleLane = (k: string) => setLanesRecolhidas((prev) => { const n = new Set(prev); n.has(k) ? n.delete(k) : n.add(k); return n; });
  // Agrupamento combinável (popover "Agrupar", padrão das outras telas): macro = categoria de tecido
  // (lanes com drag), micro = nome do tecido (2º nível/blocos). DEFAULT = por NOME de tecido, recolhido
  // (pedido do dono, jul/2026): abre agrupado por nome com os grupos colapsados. Categoria (com drag)
  // fica a um clique no botão Agrupar.
  const [groupByCategoria, setGroupByCategoria] = useState(false);
  // "nome" e "mix" persistem por usuário no banco (segue dispositivo); "categoria/Família" fica
  // como estado local porque o useEffect logo abaixo o liga automaticamente quando a subcoleção
  // declara famílias (workaround FIX G3-A) — não migrar p/ não perder esse comportamento.
  const agrup = useAgrupamentoState("plan-tecido-sheet", ["nome"]);
  // Modo Plano (set/2026): view por nome de tecido (resumo + carrossel + cards). Toggle na toolbar,
  // ao lado de Agrupar. NÃO persiste por usuário: abre LIGADO por padrão (ver abaixo). Ao ligar, FORÇA o agrupamento por nome e
  // esconde o trilho lateral (Resumo/A comprar/OC). Ao desligar, restaura o agrupamento anterior.
  // Modo Plano é o DEFAULT ao abrir a subcoleção (dono 10/nov): abre já no Modo Plano. `modoInicial`
  // (deep-link da OC) só tem efeito se vier explícito ("plano" => ligado; qualquer outro valor => canvas);
  // o toggle permite alternar depois.
  const [modoPlano, setModoPlano] = useState(modoInicial !== undefined ? modoInicial === "plano" : true);
  const [modoPlanoRecolhidos, setModoPlanoRecolhidos] = useState<Set<string>>(new Set()); // faixas recolhidas por nome de tecido
  // Foco (lupa de produto + deep-link da OC): `focoDestaque` = alvo realçado (borda laranja + scroll) por 10 s — a chave de
  // `chaveFocoSlot` (modelo_id do card, ou "vaga:<id>"); `focoSeq` sobe a CADA pedido (o MESMO card 2× seguidas rola e destaca
  // de novo); `focoPedido` = pedido PENDENTE até o alvo estar na sub ativa (ver `focarSlot`/efeito de foco, mais abaixo).
  const [focoDestaque, setFocoDestaque] = useState<string | null>(null);
  const [focoSeq, setFocoSeq] = useState(0);
  const [focoPedido, setFocoPedido] = useState<{ chave: string; seq: number } | null>(null);
  const groupByNome = agrup.isOn("nome") || modoPlano;        // Modo Plano força nome
  const groupByMix = agrup.isOn("mix");                       // lanes por MIX (exclui Família)
  const [mixDialogOpen, setMixDialogOpen] = useState(false);  // Editar Mix (escopo = subcoleção ativa)
  const [mixMassaOpen, setMixMassaOpen] = useState(false);    // "Mover p/ mix" (barra de seleção)
  const openDrawer = (kind: DrawerKind, arg?: string) =>
    setDrawer((prev) => (prev && prev.kind === kind && (prev.arg ?? null) === (arg ?? null) ? null : { kind, arg: arg ?? null }));
  const detalharMobile = (kind: DrawerKind, arg?: string) => {
    setDrawer({ kind, arg: arg ?? null });
    setMobileTab(kind === "comprar" ? "comprar" : "oc");
  };
  const { data: situacaoRows = [], isPending: situacaoPendente } = useSituacaoOcs(colecaoId);
  const ocNumeroDe = (id: string) => situacaoRows.find((r) => r.oc_tecido_id === id)?.numero ?? null;
  // arrastar card entre lanes (grip inicia; distância p/ não confundir com clique)
  const dndSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }));
  const [dragId, setDragId] = useState<string | null>(null);
  const nomeDoChave = (chave: string): string | null => {
    if (!arvore) return null;
    const sub = arvore.subcolecoes[subAtiva];
    for (let li = 0; li < (sub?.linhas.length ?? 0); li++)
      for (let sli = 0; sli < sub.linhas[li].slots.length; sli++) {
        const s = sub.linhas[li].slots[sli];
        if (chaveSlot(s.id, subAtiva, li, sli) === chave) return s.nome ?? s.ref ?? "Modelo";
      }
    return null;
  };

  const toggleRecolhido = (chave: string) =>
    setRecolhidos((prev) => { const n = new Set(prev); if (n.has(chave)) n.delete(chave); else n.add(chave); return n; });
  const [formTipo, setFormTipo] = useState<"tecido" | "forro" | null>(null);
  const [previaOpen, setPreviaOpen] = useState(false);
  const [previaData, setPreviaData] = useState<PreviaRpc | null>(null);
  // E1 T9 — "tiraria todas as cores": o card TINHA cor com peças e o Salvar deixa o Tecido 1 sem nenhuma (todas a 0 / "x"). A confirmação vem ANTES
  // do Salvar (o banco recusa sem ela e a recusa não diz de que card é): o `mutationFn` lança `SobrescritaPendenteError`, o `onError` abre o diálogo
  // com os cards e "Salvar mesmo assim" marca `confirmadosRef` e salva de novo. `null` = sem pendência.
  const [sobrescritaPendentes, setSobrescritaPendentesEstado] = useState<{ slotId: string; nome: string }[] | null>(null);
  // I2b: a pergunta aberta também vai para `sobrescritaAbertaRef` (síncrono: `ensureSaved`/`cancelarEsvaziar` leem no mesmo tique) — todo ponto que abre/fecha a pergunta passa por este setter.
  const setSobrescritaPendentes = (v: { slotId: string; nome: string }[] | null) => { sobrescritaAbertaRef.current = v; setSobrescritaPendentesEstado(v); };

  const { data: colecao } = useQuery({
    queryKey: ["plan-tecido-colecao", colecaoId],
    queryFn: async () =>
      // plan_rev (Colab Task 3): trava otimista do salvar_plan_tecido — ver useColabRegistro abaixo.
      (await supabase.from("colecoes").select("id, nome, tipo, plan_rev").eq("id", colecaoId).maybeSingle()).data as any,
  });

  const { data: seed } = useQuery({
    queryKey: ["plan-tecido-seed", colecaoId],
    enabled: !!colecao,
    queryFn: async (): Promise<SeedInput> => {
      const tipo = (colecao.tipo === "poder_venda" ? "poder_venda" : "orcamento") as SeedInput["tipo"];
      // TODAS as subcoleções (em ordem) — p/ a subcoleção sem modelo/bucket (R3) ainda aparecer.
      const subcolecoes = (((await supabase.from("colecao_subcolecoes" as any).select("id, ordem").eq("colecao_id", colecaoId).order("ordem")).data ?? []) as any[])
        .map((s) => ({ subcolecao_id: s.id as string, ordem: Number(s.ordem) || 0 }));
      if (tipo === "poder_venda") {
        const rows = ((await supabase.from("colecao_pv_itens" as any).select("subcolecao_id, linha_id, qtd_semanas").eq("colecao_id", colecaoId)).data ?? []) as any[];
        const buckets = rows.map((r) => ({
          subcolecao_id: r.subcolecao_id,
          linha_id: r.linha_id,
          categoria_id: null,
          qtd: Object.values((r.qtd_semanas ?? {}) as Record<string, number>).reduce((s, n) => s + (Number(n) || 0), 0),
        }));
        return { colecao_id: colecaoId, tipo, buckets, subcolecoes };
      }
      // Split de categoria (colecao_semana_categorias) é PARCIAL; o total planejado (OTB) vem das
      // SEMANAS (colecao_semanas.qtd_planejada). Buckets = split por categoria + RESTANTE "sem
      // categoria" por sub (total OTB − Σ split) — senão o planejado mostrava só o split (ex.: 19 em
      // vez de 43) e a subcoleção só-total (sem split) ficava sem slots.
      const catRows = ((await supabase.from("colecao_semana_categorias" as any).select("subcolecao_id, categoria_id, qtd").eq("colecao_id", colecaoId)).data ?? []) as any[];
      const semanaRows = ((await supabase.from("colecao_semanas" as any).select("subcolecao_id, qtd_planejada").eq("colecao_id", colecaoId)).data ?? []) as any[];
      const buckets = catRows.map((r) => ({ subcolecao_id: r.subcolecao_id, linha_id: null, categoria_id: r.categoria_id, qtd: Number(r.qtd) || 0 }));
      const totalPorSub = new Map<string | null, number>();
      for (const r of semanaRows) { const k = (r.subcolecao_id ?? null) as string | null; totalPorSub.set(k, (totalPorSub.get(k) ?? 0) + (Number(r.qtd_planejada) || 0)); }
      const splitPorSub = new Map<string | null, number>();
      for (const r of catRows) { const k = (r.subcolecao_id ?? null) as string | null; splitPorSub.set(k, (splitPorSub.get(k) ?? 0) + (Number(r.qtd) || 0)); }
      for (const [sub, total] of totalPorSub) {
        const rem = total - (splitPorSub.get(sub) ?? 0);
        if (rem > 0) buckets.push({ subcolecao_id: sub, linha_id: null, categoria_id: null, qtd: rem });
      }
      return { colecao_id: colecaoId, tipo, buckets, subcolecoes };
    },
  });

  const { data: salvo, dataUpdatedAt: salvoEm } = useQuery({
    queryKey: ["plan-tecido-arvore", colecaoId],
    queryFn: async () =>
      ((await supabase.rpc("plan_tecido_arvore" as any, { _colecao_id: colecaoId })).data ?? null) as PtArvore | null,
  });

  const { data: subNomes = [] } = useQuery({
    queryKey: ["plan-tecido-subnomes", colecaoId],
    queryFn: async () =>
      ((await supabase.from("colecao_subcolecoes" as any).select("id, nome, ordem").eq("colecao_id", colecaoId).order("ordem")).data ?? []) as unknown as (Nome & { ordem: number })[],
  });
  const subOrdem = (id: string | null | undefined) => subNomes.find((s) => s.id === id)?.ordem ?? 999;
  // categorias de TECIDO (rótulos das lanes do canvas)
  const { data: catTecidoNomes = [] } = useQuery({
    queryKey: ["plan-tecido-cat-tecido-nomes"],
    queryFn: async () =>
      ((await supabase.from("categorias_tecido").select("id, nome").order("nome")).data ?? []) as Nome[],
  });
  const nameOf = (arr: Nome[], id: string | null | undefined) =>
    id ? arr.find((x) => x.id === id)?.nome ?? null : null;

  const { data: modelosDb, dataUpdatedAt: modelosEm } = useQuery({
    queryKey: ["plan-tecido-modelos", colecaoId],
    // enviado_cad/lancado/BOM mudam FORA do plano (Dev/CAD/produção) → refetcha ao voltar o foco,
    // senão a "Usada" comprometida (laranja) e o BOM ficam defasados.
    refetchOnWindowFocus: true,
    queryFn: async () =>
      ((await supabase
        .from("modelos")
        .select(
          // cad(cad_tecidos(consumo_cad)) — consumo confirmado no CAD (item 3c): fonte MAIS adiantada
          // do consumo. `cad` é to-many (1:1 por trigger, sem UNIQUE — CLAUDE.md invariante #7), lido
          // como m.cad?.[0]. Casa com o material por (tipo, numero), o mesmo par do sync CAD→BOM.
          // LOSS do tecido (17/dez): `cad_tecido_variantes(variante_tecido_id, metragem_enviada)` = a metragem ENVIADA à Explosão por cor — card JÁ cortado conta por ela
          // (`modelosReaisDe` → `metragem_enviada` da variante → `metrosDaVariante`), igual ao ramo (b) do servidor.
          "id, created_at, ref, nome, versao, origem, status_desenvolvimento, status_planejamento, ordem_criacao_enviada, subcolecao, linha_id, markup_editado, preco_venda, categoria_principal_id, proporcoes, tamanho_tipo, lancado, enviado_cad, custo_fechado_em, lacrado, lacrado_em, lacrado_por_nome, fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia, modelo_tecidos(id, tipo, numero, artigo_id, consumo, loss_percent, artigo:artigo_id(nome, unidade_medida, rendimento, preco_por_metro, categoria_tecido_id), modelo_tecido_variantes(variante_tecido_id, ordem, multiplicador, complementa_variante_ids, variante:variante_tecido_id(artigo_id, cor_id, cor_apelido_id, artigo:artigo_id(nome, unidade_medida, rendimento, preco_por_metro), nome_variante, cor:cor_id(nome), apelido:cor_apelido_id(nome)))), modelo_aviamentos(custo_previsto), modelo_grades(variante_numero, grades, grade_total, sobra_confirmada_por, sobra_confirmada_em, grade_total_por, grade_total_em), custo_tecido_total, custo_forro_total, custo_entretela_total, custo_aviamento_total, cad(enviado_corte, cad_tecidos(tipo, numero, consumo_cad, cad_tecido_variantes(variante_tecido_id, metragem_enviada))), modelo_skus(count)",
        )
        .eq("colecao_id", colecaoId)
        // Revenda/importado são COMPRADOS (peça pronta) — não consomem tecido, então não pertencem ao
        // Plan.Tecido (nem card no canvas, nem faixa "Sem tecido" no Modo Plano). Traz só fabricados:
        // interno E origem NULL (modelos antigos sem a coluna preenchida = interno por semântica).
        // `.not(in)` sozinho descartaria os NULL (NULL not-in → UNKNOWN); por isso o OR explícito.
        .or("origem.is.null,origem.eq.interno")
        // D-3 (L7): ordem FIXA — é a ordem das vagas dos cards na linha (seed) e o `slot_index` gravado no Salvar.
        // Sem ORDER BY vinha a ordem física da tabela, que muda quando o modelo é atualizado (o próprio Salvar
        // atualiza modelos): salvar de novo renumerava as vagas.
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })).data ?? []) as any[],
  });

  // tamanhos da grade cadastrados na loja (tenant_config.tamanhos_grade, formato "34|PPP")
  const { data: tamanhos = TAMANHOS_VAZIO, isFetched: tamanhosProntos } = useQuery({
    queryKey: ["plan-tecido-tamanhos"],
    queryFn: async () => {
      const raw = ((await supabase.from("tenant_config").select("tamanhos_grade").maybeSingle()).data as any)?.tamanhos_grade;
      const arr = Array.isArray(raw) && raw.length > 0
        ? raw.map((x: any) => (typeof x === "string" ? x : (x?.nome ?? x?.label ?? String(x))))
        : ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
      return arr as string[];
    },
  });
  // Distribuição por produto (spec R4/R6): gate do módulo + opções da normalização (a grade da loja). PR15: `isFetched` —
  // com a query desabilitada (tenant ainda não resolvido) `isLoading` é FALSE e a 1ª carga leria o módulo "desligado".
  const { isModuleEnabled, isFetched: modulosProntos } = useTenantModules();
  const distribOn = isModuleEnabled("distribuicao");
  // [modularidade F2, F4b] "Fazer pedido" cria OC de tecido = Entrada e Saída (o servidor recusa sem ela): avisa ANTES.
  const requerEsPedido = useRequerModulo("entrada_saida");
  const distOpts = useMemo<OpcoesDist>(() => ({ ligado: distribOn, tamanhos }), [distribOn, tamanhos]);
  // Integração (invariante #14): card integrável/integrado trava SEMPRE o "Tamanho em" — o Salvar não marca o slot dele
  // como tocado e devolve o rascunho ao valor do modelo (o banco recusaria com 42501). Mesma consulta por loja do selo.
  const estadosIntegracao = useIntegracaoEstados();

  // OCs aplicadas (nº + tecidos que contém) — oferecidas como hint de OC por card (#5)
  const { data: ocsAplicadas = [] } = useQuery({
    queryKey: ["plan-tecido-oc-aplicada-lista", colecaoId],
    queryFn: async () => {
      type Art = { id: string | null; nome: string | null; categoria_tecido_id: string | null; cats: { categoria_tecido_id: string }[] | null };
      type Item = { cancelado: boolean | null; artigo: Art | null; variante: { artigo: Art | null } | null };
      // Pool = TODAS as OCs vinculadas à coleção — invariante "união de fontes" (auditoria jul/2026,
      // espelha _plan_tecido_situacao_ocs_core): aplicadas manualmente (plan_tecido_oc_aplicada) +
      // GERADAS pelo Fazer pedido (plan_tecido_ocs) + VÍNCULOS do Desenvolvimento
      // (modelo_tecido_oc_links dos modelos desta coleção) + HINTS já escolhidos em algum card
      // (plan_tecido_slot_oc). Faltando a 3ª fonte, um card SEM vínculo próprio via SlotOcHint não
      // achava a OC do seu tecido quando ela só estava linkada a OUTRO modelo da mesma coleção —
      // "Nenhuma OC deste tecido" falso-negativo (bug ago/2026: Entretela Fina tinha 4 vínculos de
      // Dev e 0 no pool de 2 fontes). Antes desta rodada já cobria só aplicada+gerada (a gerada
      // sozinha foi o fix anterior — comentário histórico mantido pelo contexto).
      const [apl, ger, dev, hint] = await Promise.all([
        supabase.from("plan_tecido_oc_aplicada" as any).select("oc_tecido_id").eq("colecao_id", colecaoId),
        supabase.from("plan_tecido_ocs" as any).select("oc_tecido_id").eq("colecao_id", colecaoId),
        supabase.from("modelo_tecido_oc_links" as any)
          .select("item:oc_tecido_item_id(oc_tecido_id), modelos!inner(colecao_id)")
          .eq("modelos.colecao_id", colecaoId),
        supabase.from("plan_tecido_slot_oc" as any).select("oc_tecido_id").eq("colecao_id", colecaoId),
      ]);
      // COMPRADAS pelo Fazer pedido DESTA coleção (plan_tecido_ocs) → `owned` p/ o selo "comprado" dos
      // seletores (decisão do dono 17/ago/2026). Reusa `ger` (já buscado acima), sem query extra.
      const gerSet = new Set((ger.data ?? []).map((r: any) => r.oc_tecido_id as string));
      const ids = [...new Set([
        ...(apl.data ?? []).map((r: any) => r.oc_tecido_id as string),
        ...(ger.data ?? []).map((r: any) => r.oc_tecido_id as string),
        ...(dev.data ?? []).map((r: any) => r.item?.oc_tecido_id as string | undefined).filter((x): x is string => !!x),
        ...(hint.data ?? []).map((r: any) => r.oc_tecido_id as string),
      ])];
      if (!ids.length) return [] as { id: string; numero_pedido: string | null; is_rolo: boolean; tecidos: string[]; categorias: string[]; artigos: string[]; fornecedor: string | null; owned: boolean }[];
      const rows = (((await supabase.from("ocs_tecido" as any)
        .select("id, numero_pedido, is_rolo, empresa:empresa_id(nome_fantasia), itens:ocs_tecido_itens(cancelado, artigo:artigo_id(id, nome, categoria_tecido_id, cats:artigo_categorias_tecido(categoria_tecido_id)), variante:variante_tecido_id(artigo:artigo_id(id, nome, categoria_tecido_id, cats:artigo_categorias_tecido(categoria_tecido_id))))")
        .in("id", ids)).data ?? []) as unknown as { id: string; numero_pedido: string | null; is_rolo: boolean | null; empresa: { nome_fantasia: string | null } | null; itens: Item[] | null }[]);
      return rows.map((oc) => {
        // ARTIGO REAL da variante vence o artigo do ITEM (que pode estar mislabeled pelo cross-artigo
        // legado) — senão a OC de Malha Tessa era catalogada como Fiore e não casava o card certo.
        const itens = (oc.itens ?? []).filter((i) => !i.cancelado);
        const artigos = new Set<string>();
        const categorias = new Set<string>();
        const nomes = new Set<string>();
        for (const i of itens) {
          const a = i.variante?.artigo ?? i.artigo;
          if (!a?.nome) continue;
          nomes.add(a.nome);
          if (a.id) artigos.add(a.id);
          if (a.categoria_tecido_id) categorias.add(a.categoria_tecido_id);
          for (const c of a.cats ?? []) categorias.add(c.categoria_tecido_id);
        }
        return { id: oc.id, numero_pedido: oc.numero_pedido ?? null, is_rolo: oc.is_rolo ?? false, tecidos: [...nomes], categorias: [...categorias], artigos: [...artigos], fornecedor: oc.empresa?.nome_fantasia ?? null, owned: gerSet.has(oc.id) };
      });
    },
  });

  // OCs VINCULADAS no Desenvolvimento (read-only) → Map<modelo_id, [{oc_id, numero, tecidos}]>
  const { data: vinculosMap = {} } = useQuery({
    queryKey: ["plan-tecido-vinculos", colecaoId],
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const rows = ((await supabase.rpc("plan_tecido_vinculos_modelo" as any, { _colecao_id: colecaoId })).data ?? []) as { modelo_id: string; oc_tecido_id: string; numero_pedido: string | null; tecidos: string | null }[];
      const map: Record<string, { oc_id: string; numero_pedido: string | null; tecidos: string | null }[]> = {};
      for (const r of rows) (map[r.modelo_id] ??= []).push({ oc_id: r.oc_tecido_id, numero_pedido: r.numero_pedido, tecidos: r.tecidos });
      return map;
    },
  });
  // OC REAL vinculada no Dev por modelo_id (só os oc_ids) — fonte da verdade p/ a Reservada do Resumo.
  const vinculoOcMap = useMemo(
    () => Object.fromEntries(Object.entries(vinculosMap).map(([mid, arr]) => [mid, arr.map((v) => v.oc_id)])) as Record<string, string[]>,
    [vinculosMap],
  );

  // Vínculos COM prioridade/quantidade_m (RPC plan_tecido_vinculos_detalhe) → repartição da demanda entre as
  // OCs vinculadas, igual ao corte (P-168 A). Falha SILENCIOSA: se a RPC ainda não existe/erra, sem detalhe →
  // detalheOc reparte em sequência pela ordem do array (nunca N×). Sem toast, sem retry.
  const { data: vinculosDetalhe } = useQuery({
    queryKey: ["plan-tecido-vinculos-detalhe", colecaoId],
    refetchOnWindowFocus: true,
    retry: false,
    queryFn: async (): Promise<VinculoDetalhe[]> => {
      try {
        const { data, error } = await supabase.rpc("plan_tecido_vinculos_detalhe" as any, { _colecao_id: colecaoId });
        if (error || !Array.isArray(data)) return [];
        return (data as any[]).map((r) => ({
          modelo_id: r.modelo_id, tipo: r.tipo, numero: Number(r.numero) || 1, ordem: r.ordem ?? null,
          variante_tecido_id: r.variante_tecido_id ?? null, oc_tecido_item_id: r.oc_tecido_item_id, oc_tecido_id: r.oc_tecido_id,
          artigo_id: r.artigo_id ?? null, prioridade: r.prioridade == null ? null : Number(r.prioridade),
          quantidade_m: r.quantidade_m == null ? null : Number(r.quantidade_m),
        }));
      } catch {
        return [];
      }
    },
  });
  // Capacidade por OC×variante (`oc|vid`) e OC×artigo (`oc|artigo:id`): entregue_m se a OC está recebida,
  // senão pedida_m (mesma regra do corte).
  const capacidadeOc = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of situacaoRows) {
      const cap = r.status === "recebido" ? Number(r.entregue_m) || 0 : Number(r.pedida_m) || 0;
      if (r.variante_tecido_id) {
        const k = `${r.oc_tecido_id}|${r.variante_tecido_id}`;
        m.set(k, (m.get(k) ?? 0) + cap);
      }
      const ka = `${r.oc_tecido_id}|artigo:${r.artigo_id}`;
      m.set(ka, (m.get(ka) ?? 0) + cap);
    }
    return m;
  }, [situacaoRows]);

  // hint OC por SLOT → Map<slot_id, oc_ids[]>
  const { data: slotOcMap = {} } = useQuery({
    queryKey: ["plan-tecido-slot-oc", colecaoId],
    queryFn: async () => {
      const rows = ((await supabase.from("plan_tecido_slot_oc" as any).select("slot_id, oc_tecido_id").eq("colecao_id", colecaoId).order("created_at", { ascending: true }).order("oc_tecido_id", { ascending: true })).data ?? []) as unknown as { slot_id: string; oc_tecido_id: string }[];
      const map: Record<string, string[]> = {};
      for (const r of rows) (map[r.slot_id] ??= []).push(r.oc_tecido_id);
      return map;
    },
  });

  // paleta de insumos da coleção (com PAPEL) → escopa os dropdowns por tecido/forro
  const { data: paletaManual = [] } = useQuery({
    queryKey: ["plan-tecido-paleta-papel", colecaoId],
    queryFn: async () =>
      (((await supabase.from("plan_tecido_paleta" as any).select("artigo_id, papel").eq("colecao_id", colecaoId)).data ?? []) as unknown as { artigo_id: string; papel: string }[]),
  });
  // tecidos/forros JÁ usados pelos cards da coleção (aparecem na paleta automaticamente)
  const paletaEmUso = useMemo(() => (arvore ? tecidosDaArvore(arvore) : []), [arvore]);
  // paleta efetiva = manual (Insumos) ∪ em uso pelos cards → alimenta os dropdowns dos cards
  const paleta = useMemo(() => {
    const seen = new Set<string>(); const out: { artigo_id: string; papel: string }[] = [];
    for (const p of [...paletaManual, ...paletaEmUso]) {
      const k = `${p.artigo_id}|${p.papel}`;
      if (seen.has(k)) continue; seen.add(k); out.push(p);
    }
    return out;
  }, [paletaManual, paletaEmUso]);

  const modelosReais = useMemo<ModeloReal[]>(() => modelosReaisDe(modelosDb, subNomes as Nome[]), [modelosDb, subNomes]);

  // E1 delta da SOBRA (§13.3/§13.7) — o que a tela precisa para dizer "Confirmado por <nome> em <data> · sobram X" e "<nome>, esta cor está com total que não se encaixa…": os NOMES de todos os `*_por` da árvore (1 consulta só — a
  // chave é a lista ordenada de ids; sem nome o texto cai na forma sem nome), a data no FUSO da loja e a BASE do servidor (a marca só vale para a linha igual à base — `estadoDaCorPt`). A base é um ref (não re-renderiza sozinha), mas
  // só muda junto de `setArvore`/`setDirty`/`setUltimoMergeSlot` (carga, Salvar, merge): o card sempre re-renderiza em seguida. O índice da base é refeito só quando a base troca (não 1× por card).
  const nomeDeUsuario = useNomesUsuarios(useMemo(() => idsDosAutoresDaSobra(arvore), [arvore]));
  const fusoDaLoja = useStoreTimezone();
  const fmtDataSobra = useCallback((iso: string) => fmtDataHoraFuso(iso, fusoDaLoja).slice(0, 10), [fusoDaLoja]);
  const baseIdxRef = useRef<{ base: PtArvore | null; porId: Map<string, PtSlot>; porModelo: Map<string, PtSlot> } | null>(null);
  const baseDoSlotMemo = (slot: PtSlot): PtSlot | undefined => {
    const base = planBaseRef.current;
    if (!base) return undefined;
    if (baseIdxRef.current?.base !== base) {
      const porId = new Map<string, PtSlot>(), porModelo = new Map<string, PtSlot>();
      for (const sub of base.subcolecoes) for (const ln of sub.linhas) for (const sl of ln.slots) { if (sl.id) porId.set(sl.id, sl); if (sl.modelo_id) porModelo.set(sl.modelo_id, sl); }
      baseIdxRef.current = { base, porId, porModelo };
    }
    return (slot.id ? baseIdxRef.current.porId.get(slot.id) : undefined) ?? (slot.modelo_id ? baseIdxRef.current.porModelo.get(slot.modelo_id) : undefined);
  };
  // A foto do diálogo pela hierarquia do dono (modelo > croqui > desenho técnico > referência), das 4 colunas CRUAS do card (`modelosDb`; o `thumb_path` do slot pode vir do SQL, em ordem antiga); vaga SEM card: a referência da vaga.
  const fotoDoSlotSobra = (slot: PtSlot): string | null =>
    fontesDaVaga(slot, slot.modelo_id ? ((modelosDb ?? []) as any[]).find((x) => x.id === slot.modelo_id) ?? null : null);

  // Os 3 motivos de TRAVA do card (E1 T9): lançado, enviado à Explosão e custo fechado = o card fica SÓ LEITURA no Plan. Tecido (com o motivo) e o
  // Salvar único não o manda ao banco (que o PULA e devolve o plano dele já como o card — `motivoTravadoDe`, mais abaixo).
  // modelos lançados (BOM imutável)
  const lancadoSet = useMemo(() => new Set(((modelosDb ?? []) as any[]).filter((m) => m.lancado).map((m) => m.id as string)), [modelosDb]);
  // modelos já enviados ao CAD (Explosão) = TRAVADOS p/ edição: o CAD já explodiu o BOM antigo (pedido do dono).
  const enviadoCadSet = useMemo(() => new Set(((modelosDb ?? []) as any[]).filter((m) => m.enviado_cad).map((m) => m.id as string)), [modelosDb]);
  // Custo FECHADO (Task 11.6): a trava estrutural do banco recusa (42501 `custo_fechado`) qualquer escrita de composição do card —
  // inclusive o vínculo de OC. O Salvar único o PULA (nem chama a escrita do card) e o card fica só leitura.
  const custoFechadoSet = useMemo(() => new Set(((modelosDb ?? []) as any[]).filter((m) => m.custo_fechado_em).map((m) => m.id as string)), [modelosDb]);
  // LACRADO (dez/2026): o card lacrado NÃO fica só leitura (não entra em `motivoTravado`): trava SÓ a grade (pç/tamanhos/proporção/distribuição/cores com grade do Tecido 1);
  // tecido, forro, consumo, preço e status seguem editáveis. `lacreMap` = o lacre (quem/quando) por modelo; `lacradoSet` = os ids lacrados.
  const lacreMap = useMemo(() => {
    const m = new Map<string, Lacre>();
    for (const r of ((modelosDb ?? []) as any[])) if (r.lacrado === true) m.set(r.id as string, lacreDaLinha(r));
    return m;
  }, [modelosDb]);
  const lacradoSet = useMemo(() => new Set(lacreMap.keys()), [lacreMap]);
  // P-198 A + P-213 A (R15b): cards reprovados (no Dev OU no Planejamento) — ficam na vaga com o selo "Reprovado" (`reprovadoStatusSet`), mas SAEM da
  // necessidade e da Demanda/Sobra das OCs (`reprovadoSet`: Resumo, Drawer, lanes; o servidor faz o mesmo na prévia/
  // Situação) — SALVO o já enviado ao corte (fix1 M2: consumo físico real, segue contando). Status muda fora do plano
  // (Planejamento/Dev) → a query de modelos refetcha no foco e a conta volta sozinha ao sair de Reprovado.
  type ModeloStatus = { id: string; status_desenvolvimento: string | null; status_planejamento: string | null; cad?: { enviado_corte: boolean | null }[] | null };
  const reprovadoStatusSet = useMemo(
    () => new Set(((modelosDb ?? []) as ModeloStatus[]).filter((m) => ehReprovado(m.status_desenvolvimento, m.status_planejamento)).map((m) => m.id)),
    [modelosDb],
  );
  const reprovadoSet = useMemo(
    () => new Set(((modelosDb ?? []) as ModeloStatus[]).filter((m) => reprovadoSaiDaDemanda(m.status_desenvolvimento, m.status_planejamento, cadEnviadoCorte(m.cad))).map((m) => m.id)),
    [modelosDb],
  );

  // IDs dos modelos reais do plano → base das buscas por-modelo (MO por serviço etc.).
  const modeloIdsDb = useMemo(() => [...new Set(((modelosDb ?? []) as any[]).map((m) => m.id as string))].sort(), [modelosDb]);
  // Deploy E (b) segurança: pedidos de compra (OC) dos cards — UMA leitura para a tela inteira (cada `ModelCard` recebe o resultado por prop; nada de uma consulta por card). Os ids saem dos SLOTS da árvore
  // (únicos, ordenados), NÃO de `modeloIdsDb`: a árvore pode ligar um card criado agora por outra pessoa que `modelosDb` ainda não conhece (C-050/C-051) e ele ficaria "sem OC" com a leitura em dia. Se a árvore
  // ganha ou perde um card a chave muda e, sem `keepPreviousData`, `pronto` volta a falso até a nova leitura (o "Apagar e voltar para vaga" trava, o lado seguro). Erro de leitura = travado + "Tentar de novo".
  const idsCardsDaArvore = useMemo(() => {
    const ids = new Set<string>();
    for (const sub of arvore?.subcolecoes ?? []) for (const ln of sub.linhas) for (const sl of ln.slots) if (sl.modelo_id) ids.add(sl.modelo_id);
    return [...ids].sort();
  }, [arvore]);
  const cardsComOc = useCardsComOc(idsCardsDaArvore);
  // versão do modelo (Planejamento de Produto) → badge no card p/ ver repetição (item 14)
  const versaoMap = useMemo(() => Object.fromEntries(((modelosDb ?? []) as any[]).map((m) => [m.id as string, Number(m.versao) || null])) as Record<string, number | null>, [modelosDb]);
  // origem do modelo (`interno`|`revenda`) → badge "Revenda" no card + esconde controles de
  // tecido (item do refino, ago/2026): espelho de revenda ocupa a vaga do bucket (correto, NÃO
  // filtrar), mas não há tecido a planejar nele. Mesmo padrão de `versaoMap` (map derivado à
  // parte, sem tocar o slot/engine/merge — só apresentação no ModelCard).
  const origemMap = useMemo(() => Object.fromEntries(((modelosDb ?? []) as any[]).map((m) => [m.id as string, (m.origem as string | null) ?? null])) as Record<string, string | null>, [modelosDb]);
  // "Tamanho em" (N-2 da revisão T4): valor SALVO do modelo + nº de SKUs já gerados (embed `modelo_skus(count)`, na
  // mesma consulta dos modelos vivos) → aviso âmbar no card quando o rascunho troca o valor de um modelo com SKU.
  const tamanhoSkuMap = useMemo(() => Object.fromEntries(((modelosDb ?? []) as any[]).map((m) => [m.id as string, {
    tamanho: (m.tamanho_tipo ?? null) as string | null,
    skus: Number((Array.isArray(m.modelo_skus) ? m.modelo_skus[0]?.count : m.modelo_skus?.count) ?? 0) || 0,
  }])) as Record<string, { tamanho: string | null; skus: number }>, [modelosDb]);
  const avisoSkuTamanhoDe = (slot: PtSlot): boolean => {
    const info = slot.modelo_id ? tamanhoSkuMap[slot.modelo_id] : undefined;
    return !!info && info.skus > 0 && (slot.tamanho_tipo ?? null) !== info.tamanho;
  };

  // F4a T6 — STATUS COMPLETO do kanban na vaga COM card (substitui o selo de FASE da RPC `plan_tecido_fases` e o seletor
  // binário pendente/reprovado). Config da loja + condições em LOTE (1 chamada `avaliar_condicoes_kanban` por coleção, NÃO
  // uma por card) sob queryKeys PRÓPRIAS desta tela (nada de `tenant-plan-ficha-config`/`plan-kanban-cond`, que são
  // por-modelo e do Planejamento). Cada `ModelCard` só recebe o recorte e monta o selo/"Mover para…" (`useSeloMoverLote`).
  // A vaga SEM card NÃO tem kanban: segue com o pendente/reprovado PRÓPRIO da F2 (`statusEfetivoDaVaga`/`aplicarStatusVaga`).
  const tenantIdKanban = useActiveTenantId();
  // loss-geral T9 — % Loss padrão da loja: "+ tecido"/"+ forro" (ModelCard) e "Aplicar tecido/forro" criam o material com ele. Lido UMA vez aqui;
  // `undefined` (carregando/erro) = nasce 0, como antes.
  const lossPadrao = useLossPadrao();
  const { data: kanbanCfgRow, isSuccess: kanbanCfgOk, isError: kanbanCfgErro } = useQuery({
    queryKey: ["plan-tecido-kanban-config", tenantIdKanban],
    enabled: !!tenantIdKanban,
    queryFn: async () => {
      const { data, error } = await supabase.from("tenant_config").select("*").eq("tenant_id", tenantIdKanban).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Record<string, unknown> | null;
    },
  });
  const kanbanCfg = useMemo(() => lerKanbanAutoConfig(kanbanCfgRow ?? null), [kanbanCfgRow]);
  // `ModeloKanban` por modelo (memo estável por `modelosDb` — o `useSeloMoverLote` memoiza selo/opções por referência).
  const modeloKanbanMap = useMemo(
    () => Object.fromEntries(((modelosDb ?? []) as any[]).map((m) => [m.id as string, modeloKanbanDoEmbed(m)])) as Record<string, ModeloKanban>,
    [modelosDb],
  );
  // Só modelos enviados ao kanban e não lançados (os demais não têm posição no board: sem condição).
  const modeloIdsKanban = useMemo(
    () => [...new Set(((modelosDb ?? []) as any[]).filter((m) => m.ordem_criacao_enviada === true && m.lancado !== true).map((m) => m.id as string))].sort(),
    [modelosDb],
  );
  const { data: kanbanCondMapa, isSuccess: kanbanCondOk, isError: kanbanCondErro } = useQuery({
    queryKey: ["plan-tecido-kanban-cond", colecaoId, modeloIdsKanban],
    enabled: modeloIdsKanban.length > 0,
    // a chave inclui a lista de ids — sem isto, cada mudança da lista (mover, lançar) zerava o mapa e os cards piscavam
    // "Carregando regras". Mantém o mapa anterior até o novo chegar.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("avaliar_condicoes_kanban" as any, { _ids: modeloIdsKanban });
      if (error) throw error;
      return (data ?? {}) as Record<string, Record<string, boolean>>;
    },
  });
  const kanbanCondMap = kanbanCondMapa ?? KANBAN_COND_VAZIO;
  const kanbanProntas = kanbanCfgOk && (modeloIdsKanban.length === 0 || kanbanCondOk);
  const kanbanCarregando: "carregando" | "erro" | false = kanbanProntas ? false : (kanbanCfgErro || kanbanCondErro ? "erro" : "carregando");
  // Pacote ÚNICO entregue aos cards (referência estável enquanto nada muda — só mexe com cfg/cond/modelos/dirty).
  const kanbanDoCard = useMemo<KanbanDoCard>(
    () => ({ cfg: kanbanCfg, condMap: kanbanCondMap, modelos: modeloKanbanMap, prontas: kanbanProntas, carregando: kanbanCarregando, tenantId: tenantIdKanban, sujo: dirty }),
    [kanbanCfg, kanbanCondMap, modeloKanbanMap, kanbanProntas, kanbanCarregando, tenantIdKanban, dirty],
  );

  // MO por serviço por modelo — READ-ONLY, derivada de `modelo_mo_resumo` (fonte ÚNICA da MO, a
  // mesma do Desenvolvimento). `estado` (aprovada|pendente|reprovada|sem_servico) pinta o badge;
  // `total` (Σ modelo_servico_mo.valor) é a MO prevista que alimenta o custo do card. A aprovação
  // é POR SERVIÇO no Planejamento (MaoObraEditor); o Plan. Tecido NÃO aprova. A RPC mascara p/ quem
  // não vê custos ({} → estado undefined + total null → sem badge, MO 0 — não vaza valor).
  const { data: moResumoMap = {} } = useQuery({
    queryKey: ["plan-tecido-mo-resumo", modeloIdsDb],
    enabled: modeloIdsDb.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("modelo_mo_resumo" as any, { _ids: modeloIdsDb });
      if (error) throw error;
      return (data ?? {}) as Record<string, { estado: string; total: number | null; total_aprovado: number | null }>;
    },
  });
  // D4 (P-167 A): custo/markup/preço do CARD (vaga COM card é só leitura). `custo_unitario_modelos` devolve
  // `{}` sem permissão de custos → custo 0 → a UI mostra "—". queryKey própria desta tela.
  const { data: custoCardMap = {}, isSuccess: custoCardOk, isPending: custoCardPendente } = useQuery({
    queryKey: ["plan-tecido-custo-cards", colecaoId, modeloIdsDb],
    enabled: modeloIdsDb.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("custo_unitario_modelos" as any, { _ids: modeloIdsDb });
      if (error) throw error;
      return (data ?? {}) as Record<string, { previsto: number; real: number; confirmado: boolean }>;
    },
  });
  const { data: linhaMarkupCards = {} } = useQuery({
    queryKey: ["plan-tecido-linhas-markup"],
    queryFn: async () => {
      const rows = ((await supabase.from("linhas").select("id, markup")).data ?? []) as { id: string; markup: number | null }[];
      return Object.fromEntries(rows.map((r) => [r.id, Number(r.markup) || 0])) as Record<string, number>;
    },
  });
  // Custo ainda carregando => null (estimativa); mascarado (sem permissão) => preço digitado ou estimativa.
  const precoCardDe: PrecoCardFn = (modeloId) =>
    precoCardDoPlano(modeloId, (modelosDb ?? []) as any[], custoCardOk ? custoCardMap : undefined, linhaMarkupCards);
  const custoDetalheCardDe = (modeloId: string) => {
    const pc = precoCardDe(modeloId);
    return custoDetalheDoCard(((modelosDb ?? []) as any[]).find((x) => x.id === modeloId), !!pc && pc.custo > 0);
  };
  const maoObraEstadoDe = (modeloId: string): string | undefined => moResumoMap[modeloId]?.estado;
  const maoObraPorServicoDe = (modeloId: string): number | null => {
    const t = moResumoMap[modeloId]?.total;
    return t == null ? null : Number(t);
  };

  // Fontes do merge: seed (OTB) e modelosReais (modelos+BOM+consumo+subcoleção). O react-query dá
  // referência ESTÁVEL quando o dado não muda, então comparar referência distingue "mudou de verdade"
  // (modelo/consumo/subcoleção/OTB novos → re-mergeia; itens 3/6/7/13) de "só salvei o plano" (só o
  // `salvo` refetcha, seed/modelosReais iguais → NÃO re-mergeia, senão reverteria p/ o seed e o
  // auto-upgrade de cor re-sujaria = loop de "alterações não salvas"; item 12).
  const srcRef = useRef<{ seed: unknown; models: unknown; dist?: unknown } | null>(null);
  // C-050/C-051: com que "frescor" da lista de cards a última carga limpa foi calculada (a lista só decide "o card saiu" se foi lida depois da árvore salva)
  const listaEmDiaDaCargaRef = useRef<boolean>(true);

  // N3 (T5 fix2): CONTADOR de gerações — cada Salvar incrementa; o `.finally()` do Salvar só zera `srcRef` (força a re-semeadura com os modelos NOVOS)
  // se a SUA geração ainda for a atual (2 Salvares seguidos não se atrapalham). E1 T9: o "eco do próprio Salvar" (que impedia a carga de sujar a tela
  // com o BOM ainda velho) saiu — a carga NUNCA suja mais (`efeitoDaCarga`): o banco devolve a cópia do plano já derivada do card.
  const ecoGeracaoRef = useRef(0);

  // Colab: `colecoes.plan_rev` espelhado num ref (lido de forma síncrona no save/retry).
  useEffect(() => { if (colecao) revRef.current = (colecao as any).plan_rev ?? null; }, [colecao]);

  useEffect(() => {
    if (!seed || salvo === undefined || modelosDb === undefined) return;
    if (!tamanhosProntos || !modulosProntos) return; // PR3/PR15: normalizar sem a grade/sem o gate daria outro pç
    const listaEmDia = listaDeCardsEmDia(modelosEm, salvoEm); // C-050/C-051: a lista de cards só decide "o card saiu" se foi lida depois da árvore salva
    const fonteMudou = !srcRef.current || srcRef.current.seed !== seed || srcRef.current.models !== modelosReais || srcRef.current.dist !== distOpts; // PR15: grade/módulos que chegam ou mudam RE-SEMEIAM
    const salvoNovo = salvo !== salvoConsumidoRef.current;

    if (dirty) {
      // Não sobrescreve a edição em andamento. OTB/BOM mudando enquanto edito segue FORA do
      // escopo do colab (como antes — a RE-SEMEADURA correspondente fica pausada até `dirty` cair).
      // I-1 (re-revisão C-05x, 17/dez): a pausa vale SÓ para a re-semeadura. Gravação ALHEIA nova (`salvoNovo`) é mesclada SEMPRE, mesmo com a fonte mudada — a lista de cards agora é relida a cada aviso do
      // Realtime e muda quando a outra pessoa mexe/cria um card; com `if (fonteMudou) return` o 2º aviso seguinte NÃO era mesclado enquanto o `revRef` já andava: o Salvar saía com o `_rev_base` em dia e
      // o rascunho VELHO (a vaga ligada ao card criado pela outra pessoa ia com `modelo_id: null` e a 2ª gravação alheia era desfeita calada). O `srcRef` segue sem atualizar (a re-semeadura completa vem quando `dirty` cair).
      if (fonteMudou && !salvoNovo) return;
      if (!salvoNovo) return;
      salvoConsumidoRef.current = salvo;
      // `salvo` mudou por um SAVE ALHEIO (plan_rev bumpou) → merge 3-vias POR SLOT em vez de
      // simplesmente ignorar (era o comportamento pré-colab: qualquer refetch com dirty=true
      // era descartado em silêncio).
      if (!planBaseRef.current || !arvore) return; // segurança: não deveria ficar dirty sem base
      const fresh = computeFreshArvore(seed, modelosReais, salvo, modelosDb as any[], distOpts, listaEmDia);
      const result = mergeArvorePorSlot({ base: planBaseRef.current, draft: arvore, fresh, touchedIds: touchedSlotIdsRef.current, removidasIds: removidasSlotIdsRef.current });
      planBaseRef.current = fresh;
      if (result.atualizados > 0 || result.conflitos.length > 0) {
        // Espelho síncrono junto com o `setArvore`: o gancho do lacre (logo abaixo) pode rodar NO MESMO commit e precisa partir da árvore já mesclada (senão desfaria a edição da outra pessoa).
        arvoreLiveRef.current = result.arvore;
        setArvore(result.arvore);
      }
      conflitosSlotRef.current = result.conflitos;
      setConflitosSlot(result.conflitos);
      setUltimoMergeSlot({ atualizados: result.atualizados, conflitos: result.conflitos });
      return;
    }

    // Limpo: recarrega sempre que a fonte (OTB/BOM) OU o `salvo` mudou — inclui agora o
    // salvo-só-mudou (alguém salvou enquanto eu olhava sem editar; antes do colab isso era
    // ignorado). Reprocessar o eco do MEU PRÓPRIO save aqui é seguro/idempotente (dirty já caiu
    // antes do refetch resolver) e mantém `planBaseRef`/conflitos em dia.
    // C-050/C-051: a lista de cards passar de "fora de dia" para "em dia" (ou o contrário) também refaz a carga — com a lista em dia o card que SAIU da coleção vira vaga sem card (est #14), que a carga protegida deixou ligada
    const listaMudou = listaEmDia !== listaEmDiaDaCargaRef.current;
    if (arvore !== null && !fonteMudou && !salvoNovo && !listaMudou) return;
    listaEmDiaDaCargaRef.current = listaEmDia;
    salvoConsumidoRef.current = salvo;
    srcRef.current = { seed, models: modelosReais, dist: distOpts };
    // E1 T9: a carga NUNCA suja nem toca slot nem avisa "salve para gravar" (`efeitoDaCarga`): o que chega do banco já vem derivado do card; a
    // normalização aqui é só para MOSTRAR (e, ao vivo, no `patch`). A base do merge colab = o que o BANCO tem (a árvore crua).
    const carga = efeitoDaCarga(computeFreshArvore(seed, modelosReais, salvo, modelosDb as any[], SEM_DERIVAR, listaEmDia), distOpts);
    planBaseRef.current = carga.base;
    touchedSlotIdsRef.current = new Set(carga.tocados);
    removidasSlotIdsRef.current = new Set();
    conflitosSlotRef.current = [];
    setConflitosSlot([]);
    setUltimoMergeSlot(null);
    setArvore(carga.arvore);
  }, [seed, salvo, salvoEm, modelosReais, modelosDb, modelosEm, dirty, arvore, tamanhosProntos, modulosProntos, distOpts]);

  // LACRADO (dez/2026) — achado I1 da revisão das telas: outra pessoa FECHA o produto enquanto a grade dele está sendo editada aqui. O lacre chega pela releitura da lista de cards (foco da janela ou a recusa do
  // Salvar); nessa hora a GRADE desse card volta ao valor salvo (SÓ a grade — o resto da edição continua) e sai 1 aviso por card, com o nome de quem fechou. O valor salvo é o "fresco" de agora
  // (`computeFreshArvore`, como o merge do colab), NÃO o `planBaseRef` (que pode estar velho). O gancho vem DEPOIS do efeito de carga de propósito (ordem dos efeitos no mesmo render — ver o gancho).
  useGradeLacradaQueChega({
    listaLida: modelosDb !== undefined,
    lacradoSet, lacreMap, dirty,
    arvoreRef: arvoreLiveRef, baseRef: planBaseRef,
    fresca: () => (!seed || salvo === undefined || !tamanhosProntos || !modulosProntos
      ? null
      : computeFreshArvore(seed, modelosReais, salvo, modelosDb as any[], distOpts, listaDeCardsEmDia(modelosEm, salvoEm))),
    setArvore,
  });

  // C-051 (Debugger 2ª rodada): árvore salva MAIS NOVA que a lista de cards e ligando um card que a lista não conhece = a lista está velha (alguém criou o card) — relê a lista, 1× por versão da árvore.
  // Enquanto isso o card segue LIGADO na vaga (`computeFreshArvore` não conclui "o card saiu"); com a lista nova (em dia) o card que de fato saiu da coleção vira vaga sem card, como sempre (est #14).
  const listaRelidaParaRef = useRef<number>(-1);
  useEffect(() => {
    if (!salvo || modelosDb === undefined || listaDeCardsEmDia(modelosEm, salvoEm)) return;
    if (cardsForaDaLista(modelosDb as any[], salvo).length === 0) return;
    if (listaRelidaParaRef.current === salvoEm) return;
    listaRelidaParaRef.current = salvoEm;
    void qc.refetchQueries({ queryKey: ["plan-tecido-modelos", colecaoId] }, { cancelRefetch: false });
  }, [salvo, salvoEm, modelosDb, modelosEm, colecaoId, qc]);

  // Presença + reage ao UPDATE em `colecoes` (QUALQUER save da árvore bumpa plan_rev — Task 1).
  // Ring por campo (set/2026): o foco é derivado no container (pathDoElemento); as células da árvore
  // (proporção/consumo/grade) carregam data-colab-path keyed por slot/material/variante/tamanho.
  const [campoFocadoColab, setCampoFocadoColab] = useState<string | null>(null);
  const colabScopeRef = useRef<HTMLElement>(null);
  // Distribuição por produto (R19): marcador "dialog aberto" (`dist:{slot}:aberto`) quando nenhum campo está focado.
  const [focoDistribuicao, setFocoDistribuicao] = useState<string | null>(null);
  const { presentes } = useColabRegistro({
    canal: colecaoId ? `colab:plan:${colecaoId}` : null,
    tabela: "colecoes",
    registroId: colecaoId,
    campoFocado: campoFocadoColab ?? focoDistribuicao,
    onMudancaServidor: () => {
      qc.invalidateQueries({ queryKey: ["plan-tecido-arvore", colecaoId] });
      qc.invalidateQueries({ queryKey: ["plan-tecido-colecao", colecaoId] });
      // C-050/C-051 (Debugger 2ª rodada): outra pessoa pode ter CRIADO/mudado um card — a lista de cards (`plan-tecido-modelos`) também é relida, DEPOIS de a árvore chegar (a lição do N1 do eco, como em
      // `invalidarTamanhoNoModelo`: lista nova com a árvore velha re-semearia a tela sem o que acabou de ser salvo). Sem isto a aba só recarregava a lista ao voltar o foco da janela: o card novo aparecia como
      // "o card saiu desta coleção" e o próximo Salvar desligava a vaga.
      void qc.refetchQueries({ queryKey: ["plan-tecido-arvore", colecaoId] }, { cancelRefetch: false })
        .then(() => qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] }));
    },
  });

  // Resolve um conflito de SLOT: "usar o novo" aplica a versão do servidor (ou remove o slot, se
  // ele sumiu de lá) e tira o id do `touched` (senão o próximo merge o trataria como editado por
  // mim de novo); "manter meu" só descarta o aviso — o valor local prevalece e SEGUE touched.
  const resolverConflitoSlot = (c: Conflito, useDele: boolean) => {
    const id = c.path.slice("linha:".length);
    if (useDele && c.meu == null && c.dele) {
      // Slot que EU removi e o servidor mudou (`meu: null`): "usar o novo" o RESTAURA na posição que ele tem no fresco
      // (`planBaseRef` = fresco do último merge) e ele deixa de contar como removido por mim.
      const ref = planBaseRef.current;
      setArvore((prev) => (prev && ref ? restaurarSlotNaArvore(prev, ref, id, c.dele as PtSlot) : prev));
      removidasSlotIdsRef.current.delete(id);
      touchedSlotIdsRef.current.delete(id);
    } else if (useDele) {
      setArvore((prev) => {
        if (!prev) return prev;
        const next = structuredClone(prev) as PtArvore;
        for (const sub of next.subcolecoes) for (const ln of sub.linhas) {
          const i = ln.slots.findIndex((s) => s.id === id);
          if (i < 0) continue;
          if (c.dele) ln.slots[i] = c.dele as PtSlot; else ln.slots.splice(i, 1);
        }
        return next;
      });
      touchedSlotIdsRef.current.delete(id);
    }
    setConflitosSlot((prev) => { const next = prev.filter((x) => x.path !== c.path); conflitosSlotRef.current = next; return next; });
    setUltimoMergeSlot((prev) => {
      if (!prev) return prev;
      const restantes = prev.conflitos.filter((x) => x.path !== c.path);
      if (restantes.length === 0 && prev.atualizados === 0) return null;
      return { ...prev, conflitos: restantes };
    });
  };
  const resolverSlotPorPath = (path: string, escolha: "meu" | "dele") => {
    const c = conflitosSlot.find((x) => x.path === path);
    if (c) resolverConflitoSlot(c, escolha === "dele");
  };
  const rotuloDoConflitoSlot = (path: string): string => rotuloConflitoSlot(conflitosSlot.find((x) => x.path === path));

  // Invalida o BOM VIVO da coleção (é a fonte da EXIBIÇÃO do card via merge) + caches do Dev, p/ o
  // resultado do Salvar único aparecer na hora (senão o card seguiria mostrando o BOM antigo).
  // Devolve a Promise de `["plan-tecido-modelos", colecaoId]` — o `onSuccess` do Salvar ESPERA por ela antes de
  // re-semear (`srcRef = null`): só então os modelos novos chegaram de verdade.
  const invalidarBomVivo = (modeloIds: string[]) => {
    const pModelos = qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] });
    void qc.invalidateQueries({ queryKey: ["plan-tecido-vinculos", colecaoId] });
    void qc.invalidateQueries({ queryKey: ["plan-tecido-custo-cards", colecaoId] });
    void qc.invalidateQueries({ queryKey: ["plan-tecido-vinculos-detalhe", colecaoId] });
    // O Salvar único SINCRONIZA os hints de slot em modelo_tecido_oc_links (o vínculo de OC do card), que
    // É fonte de COBERTURA da prévia (has_card=true): a prévia precisa ser re-invalidada AQUI, junto dos
    // cards relidos, senão o "a comprar" fica defasado até o refoco da janela (suspeita "a" do bug #2).
    void qc.invalidateQueries({ queryKey: ["plan-tecido-previa", colecaoId] });
    for (const mid of new Set(modeloIds)) {
      void qc.invalidateQueries({ queryKey: ["modelo-detail", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-tecidos", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-grades", mid] });
    }
    return pModelos;
  };

  // Depois do Salvar ÚNICO (E1 T9): o plano E os cards mexidos já estão gravados (`salvar_plan_tecido_cards`) — esta função só RELÊ o que a tela
  // mostra do card. Substitui o auto-aplicar (que gravava card a card em chamadas soltas): o Salvar já faz.
  //  · "Tamanho em" e Linha gravados pelo Salvar: o seed (modelos vivos) tem de chegar NOVO antes de a tela re-semear, senão a re-semeadura repinta o
  //    valor antigo do modelo (com card, o seed vence no merge). Consome as 2 listas.
  //  · BOM vivo + caches do Dev dos cards gravados (`invalidarBomVivo`), e ESPERA os modelos novos chegarem.
  //  · SÓ DEPOIS a árvore que o banco devolveu vira o "salvo" (`setQueryData`): com a árvore nova e o BOM vivo ainda velho a tela re-semearia mostrando o
  //    pç ANTIGO dos cards por um instante ("digitei, salvei, reverteu"); assim, enquanto os modelos novos não chegam, o rascunho segue na tela e a
  //    re-semeadura é uma só, com os dois já novos.
  async function atualizarDepoisDoSalvar(modeloIds: string[], arvoreNova: PtArvore | null) {
    const tamanhoNovo = tamanhoSalvoRef.current;
    tamanhoSalvoRef.current = new Map();
    const linhaNova = linhaSalvaRef.current;
    linhaSalvaRef.current = new Map();
    const esperarTamanho = Promise.all([
      tamanhoNovo.size > 0 ? invalidarTamanhoNoModelo(tamanhoNovo) : Promise.resolve(),
      linhaNova.size > 0 ? invalidarLinhaNoModelo(linhaNova) : Promise.resolve(),
    ]).then(() => undefined);
    try {
      if (modeloIds.length > 0) await invalidarBomVivo(modeloIds);
      // o aviso do Realtime (eco do próprio Salvar) invalida a lista e CANCELA a busca em andamento: o `await` acima termina com a lista velha — espera a substituta (C-050)
      await esperarOciosas(qc, [["plan-tecido-modelos", colecaoId]]);
    } finally {
      if (arvoreNova) qc.setQueryData(["plan-tecido-arvore", colecaoId], arvoreNova);
      else void qc.invalidateQueries({ queryKey: ["plan-tecido-arvore", colecaoId] });
    }
    await esperarTamanho;
  }

  // "Tamanho em" gravado no modelo pelo Salvar do Plan. Tecido (frente Tamanho em, Tarefa 4): os modelos vivos desta
  // tela (seed) + o card do Planejamento/Dev e os SKUs ("N a regerar") passam a ver o valor novo. ORDEM importa (lição
  // do N1 do eco): primeiro ESPERA a árvore salva chegar (`cancelRefetch:false` reusa a busca já disparada pelo
  // onSuccess) — modelos novos com a árvore VELHA re-semeariam a tela sem as edições recém-salvas; depois aplica o valor
  // gravado no cache dos modelos (o seed já nasce certo, sem piscar o antigo) e busca de novo. Quem chama espera antes
  // de desligar o eco do save.
  const invalidarTamanhoNoModelo = async (novo: ReadonlyMap<string, "letra" | "numero">) => {
    await qc.refetchQueries({ queryKey: ["plan-tecido-arvore", colecaoId] }, { cancelRefetch: false });
    qc.setQueryData<any[]>(["plan-tecido-modelos", colecaoId], (old) =>
      old?.map((m) => (novo.has(m.id) ? { ...m, tamanho_tipo: novo.get(m.id) } : m)));
    void qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
    for (const mid of novo.keys()) {
      void qc.invalidateQueries({ queryKey: ["modelo", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-detail", mid] });
      void qc.invalidateQueries({ queryKey: ["plan-skus", mid] });
      void qc.invalidateQueries({ queryKey: ["plan-skus-previa", mid] });
    }
    await qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] });
  };

  // F2 fix-linha-persist: `modelos.linha_id` gravado pelo Salvar (a LANE do card real). Mesma ordem do `invalidarTamanhoNoModelo`:
  // espera a árvore salva, aplica o valor no cache dos modelos (o seed já nasce certo) e busca de novo. Quem chama espera
  // antes de desligar o eco do save.
  const invalidarLinhaNoModelo = async (nova: ReadonlyMap<string, string>) => {
    await qc.refetchQueries({ queryKey: ["plan-tecido-arvore", colecaoId] }, { cancelRefetch: false });
    qc.setQueryData<any[]>(["plan-tecido-modelos", colecaoId], (old) =>
      old?.map((m) => (nova.has(m.id) ? { ...m, linha_id: nova.get(m.id) } : m)));
    void qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
    for (const mid of nova.keys()) {
      void qc.invalidateQueries({ queryKey: ["modelo", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-detail", mid] });
    }
    await qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] });
  };

  // "Tiraria todas as cores": o dono confirmou → marca as vagas e salva de novo (o banco só deixa passar com `confirmar` no card).
  const confirmarEsvaziar = () => {
    for (const p of sobrescritaPendentes ?? []) confirmadosRef.current.add(p.slotId);
    setSobrescritaPendentes(null); // a pergunta foi respondida (limpa também o ref: o `onOpenChange` que o Radix dispara DEPOIS do clique não é um Cancelar)
    if (portaoDaPergunta.pendente()) void salvarAposConfirmar({ salvar: () => salvarMut.mutateAsync(), perguntaDoSalvar, portao: portaoDaPergunta }); // há ação esperando (`ensureSaved`): salvou = ela segue
    else salvarMut.mutate();
  };
  // Cancelar/Esc/clique fora do "tirar todas as cores": nada foi gravado; a ação que esperava (Replicar, pedido…) não acontece.
  const cancelarEsvaziar = () => {
    if (sobrescritaAbertaRef.current === null) return; // o fechamento que o Radix faz depois do Confirmar (a pergunta já foi respondida)
    setSobrescritaPendentes(null);
    portaoDaPergunta.resolver(false);
  };
  // O Salvar prévio de uma ação parou numa pergunta que o Confirmar/Cancelar resolvem? (a do "Criar card(s)" não conta: tem o fluxo próprio.)
  const perguntaDoSalvar = () => sobraDialogoRef.current?.origem === "salvar" || sobrescritaAbertaRef.current !== null;

  // Quem trava o card (só leitura no Plan. Tecido): lançado > na Explosão > custo fechado — a MESMA precedência do banco.
  const motivoTravadoDe = (modeloId: string) =>
    motivoTravado({ lancado: lancadoSet.has(modeloId), enviado_cad: enviadoCadSet.has(modeloId), custo_fechado_em: custoFechadoSet.has(modeloId) ? "sim" : null });

  // As vagas que vão aos CARDS neste Salvar: as que EU editei (`touched`), com card interno e tecido escolhido, e só se o card tem o que gravar:
  // M-3 — só o "Tamanho em" mudou ⇒ não reescreve o BOM do card (bumparia `rev`/custo/foto do BOM à toa); L-5 — slot BYTE-IDÊNTICO à base (ex.: depois do
  // revert do "Tamanho em" de card travado pela Integração) idem. O banco ainda reescreve o BOM de todo card que recebe, por isso o filtro é aqui.
  const vagasParaCards = (arv: PtArvore): Set<string> => {
    const out = new Set<string>();
    for (const sub of arv.subcolecoes)
      for (const ln of sub.linhas)
        for (const slot of ln.slots) {
          if (!slot.id || !slot.modelo_id || !touchedSlotIdsRef.current.has(slot.id)) continue;
          if (ehOrigemComprada(origemMap[slot.modelo_id])) continue;        // comprado (revenda/importado): sem BOM de tecido
          if (!slot.materiais.some((m) => m.artigo_id)) continue;           // sem tecido escolhido: nada a gravar
          const baseDoSlot = slotDaBase(planBaseRef.current, slot);
          if (soTamanhoMudou(slot, baseDoSlot)) continue;
          if (baseDoSlot && igual(slot, baseDoSlot)) continue;
          out.add(slot.id);
        }
    return out;
  };

  const salvarMut = useMutation({
    mutationFn: async () => {
      // Colab: com conflitos de slot pendentes na tela, o save NÃO pode passar — mesmo que
      // `_rev_base` já bata (o retry do P0409, abaixo, avança `revRef` p/ QUALQUER resultado de
      // merge, inclusive quando sobra conflito). O usuário resolve ("manter meu"/"usar o novo")
      // em cada slot destacado no banner antes de salvar de novo (mesmo padrão do OC Tecido).
      if (conflitosSlotRef.current.length > 0)
        throw new Error("Resolva os conflitos de slot listados no aviso no topo antes de salvar.");
      // I2a: o Salvar entra "em voo" ANTES de ler a árvore do payload — tudo que o `patch` registrar daqui em diante foi mexido DEPOIS do que vai ao banco.
      const voo = novoSalvarEmVoo(editSeqRef.current);
      emVooRef.current = voo;
      // Fix "lane congelada" (ago/2026): normaliza categoria_tecido_id=NULL no PAYLOAD (nunca no
      // estado local — a tela não deve "piscar" a lane) quando ela bate com a auto do Tecido 1. Um
      // slot salvo com NULL auto-preenche do vivo no próximo merge (comportamento já existente) →
      // a lane passa a SEGUIR o cadastro; arraste manual pra lane DIFERENTE da auto persiste normal.
      // "Tamanho em" (frente Tamanho em, Tarefa 4): slot com card cujo valor difere da base leva
      // `tamanho_tipo_tocado: true` (só então o servidor grava no modelo); card travado pela Integração fica no payload
      // SEM a marca e o rascunho volta ao valor do modelo (ruling #1 do G-plano — tirar o slot apagaria a árvore dele).
      // Fix I-2 (revisão T4, receita 2419d0f): o rascunho vem do espelho SÍNCRONO `arvoreLiveRef` (no retry do P0409 a
      // closure `arvore` ainda é a de ANTES do merge — mandaria o rascunho velho); e só slots que EU toquei são marcados.
      const arvoreAtual = arvoreLiveRef.current ?? arvore!;
      const marca = marcarTamanhoTocado(arvoreAtual, planBaseRef.current, {
        travado: (mid) => colunasTravadas(estadosIntegracao[mid]).has("tamanho_tipo"),
        touchedIds: touchedSlotIdsRef.current,
      });
      if (marca.revertidos.length > 0) {
        setArvore(marca.local);
        toast.warning(textoTamanhoRevertido(marca.revertidos));
      }
      arvoreSalvaRef.current = semPrecoNasVagasComCard(marca.local);
      // D-3 (L7): `slot_index` = a posição na tela (a ordem do cliente, sem renumerar por outra regra). Ruling 34 (T4): a árvore que o banco devolve
      // não garante `slot_index` — por isso o Salvar SEMPRE o regrava pela posição (`comOrdemDasVagas`).
      const arvorePayload = comOrdemDasVagas(semPrecoNasVagasComCard(normalizarCategoriasAuto(marca.arvore, (id) => artigoMap.get(id)?.categoria_tecido_id ?? null)));
      // E1 delta da SOBRA: o `_arvore` enviado leva a confirmação (`confirma_sobra: true`) nas cores das vagas SEM card (a vaga com card confirma pelo `_cards`) e NUNCA as 4 marcas lidas do servidor (`semMarcasDeSobra`).
      const arvoreEnviada = arvoreComConfirmacoes(semMarcasDeSobra(arvorePayload), sobraConfirmadasRef.current);
      // E1 T9 — SALVAR ÚNICO: o plano E os cards mexidos numa chamada só (tudo ou nada). Os cards = as vagas que EU editei, com card, NÃO travadas
      // (lançado / na Explosão / custo fechado: o banco os PULA e o plano deles volta a ser o do card); pç por cor + proporção, sem tamanhos.
      const paraCards = vagasParaCards(marca.local);
      const esvaziam = slotsParaConfirmar(marca.local, planBaseRef.current, paraCards, motivoTravadoDe, confirmadosRef.current);
      if (esvaziam.length > 0) throw new SobrescritaPendenteError(esvaziam); // a pergunta vem ANTES do Salvar; nada foi enviado
      // E1 delta da SOBRA (§13.2): cor com total que NÃO se encaixa na proporção (sobra pela proporção, ex. 74 em 1-2-3-3) só grava com a confirmação do diálogo — vagas tocadas COM card (as que vão ao banco) e SEM card, não travadas.
      // Nada é enviado antes da pergunta; Cancelar = nada é gravado.
      const sobras = sobraPendentes(marca.local, planBaseRef.current, touchedSlotIdsRef.current, motivoTravadoDe, sobraConfirmadasRef.current, { tamanhos, fotoDe: fotoDoSlotSobra, comCardQueVao: paraCards, lacrados: lacradoSet });
      if (sobras.length > 0) throw new SobraPendenteError(sobras);
      const cards = cardsParaSalvar(marca.local, paraCards, motivoTravadoDe, distribOn, confirmadosRef.current, sobraConfirmadasRef.current);
      ultimosCardsRef.current = cards;
      const { data, error } = await supabase.rpc("salvar_plan_tecido_cards" as any, {
        _colecao_id: colecaoId, _arvore: arvoreEnviada, _rev_base: revRef.current, _cards: cards,
      });
      if (error) throw error;
      const res = (data ?? {}) as { plan_rev?: number | null; arvore?: PtArvore | null; pulados?: PuladoSalvar[]; avisos?: AvisoSalvar[] };
      const tocados = new Set(marca.tocados);
      const novo = new Map<string, "letra" | "numero">();
      for (const sub of marca.local.subcolecoes) for (const ln of sub.linhas) for (const sl of ln.slots)
        if (sl.modelo_id && tocados.has(sl.modelo_id) && sl.tamanho_tipo) novo.set(sl.modelo_id, sl.tamanho_tipo);
      tamanhoSalvoRef.current = novo;
      // F2 fix-linha-persist: o servidor grava `modelos.linha_id` (linha da LANE; no orçamento a do SLOT) p/ card real (só se mudou). Espelha aqui
      // só os que diferem do cache dos modelos (o resto não precisa de refetch extra).
      const modelosCache = qc.getQueryData<any[]>(["plan-tecido-modelos", colecaoId]) ?? [];
      const linhaDoCache = new Map<string, string | null>(modelosCache.map((m) => [m.id, m.linha_id ?? null]));
      // F2 fix-linha-orcamento: a linha gravada = a da LANE (poder-de-venda) ou, sem linha na lane (orçamento: lane por
      // categoria), a do SLOT — mesma regra do servidor (`linhasGravadasPeloSave`).
      linhaSalvaRef.current = linhasGravadasPeloSave(marca.local, linhaDoCache);
      return { plan_rev: res.plan_rev ?? null, arvore: res.arvore ?? null, pulados: res.pulados ?? [], avisos: res.avisos ?? [], modeloIds: cards.map((c) => c.modelo_id), voo };
    },
    onSuccess: (res) => {
      // N3 (T5 fix2): CONTADOR de gerações — cada Salvar incrementa; o `finally` só re-semeia (`srcRef = null`) se a SUA geração ainda for a atual
      // (2 Salvares seguidos não se atrapalham: o 1º `finally` que chegar tarde não re-semeia por baixo do 2º).
      const geracao = ++ecoGeracaoRef.current;
      // I2a: a pessoa mexeu na tela ENQUANTO o Salvar corria? Então `dirty` FICA (o botão Salvar segue ligado, o "não salvo" segue aceso) e só o que ela mexeu em voo segue tocado/removido — o merge colab por slot os protege
      // da re-semeadura. Nada mexido = o de sempre (limpo).
      const desfecho = desfechoDoSalvar(res.voo, editSeqRef.current);
      if (emVooRef.current === res.voo) emVooRef.current = null;
      if (desfecho.limpo) {
        setDirty(false);
        dirtyRef.current = false; // sem esperar o re-render (`ensureSaved` lê o ref)
      }
      confirmadosRef.current = new Set(); // as confirmações de "tirar todas as cores" valem para ESTE Salvar
      sobraConfirmadasRef.current = new Set(); // idem as da sobra pela proporção: a marca agora está no servidor
      // O que acabei de salvar já É a base "servidor" — evita que o eco do Realtime (meu próprio
      // UPDATE) apareça como conflito ou "alguém atualizou N slots" no banner.
      // "Tamanho em": a árvore efetivamente salva (com o de card travado revertido) — cai na `arvore` se não houver.
      // E1 delta da SOBRA: a árvore que o banco devolveu traz as MARCAS novas (quem confirmou/colocou o total, agora): elas vão para a base e para a tela já (sem sujar), senão a cor confirmada aparece em
      // vermelho — ou com a marca de OUTRA pessoa — até a re-semeadura chegar. A marca só passa para a cor cuja linha é igual à do servidor.
      planBaseRef.current = arvoreSalvaRef.current ?? arvore;
      if (planBaseRef.current) planBaseRef.current = comMarcasDoServidor(planBaseRef.current, res.arvore);
      setArvore((prev) => (prev ? comMarcasDoServidor(prev, res.arvore) : prev));
      touchedSlotIdsRef.current = desfecho.tocados;
      removidasSlotIdsRef.current = desfecho.removidos;
      conflitosSlotRef.current = [];
      setConflitosSlot([]);
      setUltimoMergeSlot(null);
      toast.success("Planejamento de tecido salvo.");
      // R8: o que o banco refez por conta própria — grade feita à mão refeita pela proporção e distribuição por loja refeita (card · cor, era → agora).
      const avisoTxt = textoAvisos(res.avisos, tamanhos);
      if (avisoTxt) toast.info(avisoTxt, { duration: 15000 });
      // Card que o banco NÃO gravou por estar travado (aba velha/corrida): aviso NEUTRO, não erro — o plano dele volta a ser o do card.
      const nomeDoModelo = (mid: string) => {
        for (const sub of (arvoreLiveRef.current ?? arvore)?.subcolecoes ?? []) for (const ln of sub.linhas) for (const sl of ln.slots) if (sl.modelo_id === mid) return sl.nome ?? sl.ref ?? "Modelo";
        return "Modelo";
      };
      const puladosTxt = textoPulados(res.pulados, nomeDoModelo);
      if (puladosTxt) toast.info(puladosTxt, { duration: 12000 });
      // est #14 (L7, fix round 1, M2 opção b): a marca `card_saiu` é só desta sessão — depois deste Salvar a vaga vira uma
      // vaga comum. Avisa (sem bloquear) que os materiais do card que saiu continuam contando.
      const nCardSaiu = contarVagasCardSaiuComMateriais(arvoreSalvaRef.current ?? arvore);
      if (nCardSaiu > 0) toast.warning(textoAvisoCardSaiu(nCardSaiu), { duration: 10000 });
      // O banco devolveu o `plan_rev` novo e a árvore (a cópia do plano já DERIVADA dos cards): a árvore vira o "salvo" em `atualizarDepoisDoSalvar`
      // (sem nova leitura — o "salve para gravar" acabou); o `plan_rev` vai direto ao `revRef` (o próximo Salvar já sai com a base certa).
      if (res.plan_rev != null) revRef.current = res.plan_rev;
      qc.invalidateQueries({ queryKey: ["plan-tecido-colecao", colecaoId] }); // confere o plan_rev
      qc.invalidateQueries({ queryKey: ["plan-tecido-previa", colecaoId] }); // "a comprar" exato do Resumo
      // Os cards gravados mudaram no banco: relê o BOM vivo (fonte da EXIBIÇÃO do card), troca o "salvo" pela árvore devolvida e SÓ depois re-semeia
      // (`srcRef = null`) com os modelos NOVOS.
      void atualizarDepoisDoSalvar(res.modeloIds, res.arvore).finally(() => {
        if (ecoGeracaoRef.current !== geracao) return; // N3: um Salvar mais novo já assumiu — não re-semeia por baixo dele
        srcRef.current = null; // força a re-semeadura com os modelos NOVOS na próxima passada do effect
      });
    },
    onError: async (e: any) => {
      // E1 T9: "tiraria todas as cores" — não é erro: abre a pergunta com os cards (nada foi enviado ao banco).
      if (e instanceof SobrescritaPendenteError) { setSobrescritaPendentes(e.lista); return; }
      // E1 delta da SOBRA: cores com sobra pela proporção sem confirmação — não é erro: abre o diálogo (nada foi enviado ao banco). Confirmar = salva de novo; Cancelar = nada muda.
      // Se o Salvar foi disparado pelo "Criar card(s)" (`salvarDoCriarRef`, só em volta do Salvar prévio), a pergunta é do pedido de criação: confirmar salva E segue criando.
      if (e instanceof SobraPendenteError) { abrirSobra(e.lista, salvarDoCriarRef.current ? "criar" : "salvar"); return; }
      // Rede de segurança: o BANCO recusou `sobra_nao_confirmada` (o front não previu — a marca que a tela deu por válida o servidor não aceitou, base velha). A MESMA pergunta com todas as cores na forma da sobra
      // das vagas que foram (ignorando as confirmações já dadas); sem nenhuma, o texto com o nome do card/cor.
      if (parseSobraNaoConfirmada(String(e?.message ?? ""))) {
        const arv = arvoreLiveRef.current;
        const revalidar = arv
          ? sobraPendentes(arv, planBaseRef.current, touchedSlotIdsRef.current, motivoTravadoDe, new Set(), { tamanhos, fotoDe: fotoDoSlotSobra, modo: "revalidar", comCardQueVao: vagasParaCards(arv), lacrados: lacradoSet })
          : [];
        if (revalidar.length > 0) { sobraConfirmadasRef.current = new Set(); abrirSobra(revalidar, salvarDoCriarRef.current ? "criar" : "salvar"); return; }
        toast.error(textoErroSobraNaoConfirmada(String(e?.message ?? ""), ultimosCardsRef.current, arv) ?? mensagemErro(e, "Não foi possível salvar."));
        return;
      }
      // Rede de segurança: o BANCO recusou com a guarda "tiraria cores/zeraria a grade" (o front não previu — base velha, cor só com 0 pç). A recusa não diz
      // de que card é: a MESMA pergunta com os cards que foram sem nenhuma cor com peças (nada foi gravado: o Salvar único é tudo ou nada).
      if (e?.hint === "plan_tecido_sobrescrita") {
        const suspeitos = cardsSemCorComPecas(ultimosCardsRef.current, arvoreLiveRef.current);
        if (suspeitos.length > 0) { setSobrescritaPendentes(suspeitos); return; }
      }
      // Integração (invariante #14): 42501 `integracao_travado:*` = o card foi travado depois que a tela abriu (estado
      // local velho) — invalida o estado para o próximo Salvar já omitir a marca do "Tamanho em" desse card.
      invalidarEstadoSeTravado(qc, e);
      // Lacrado (dez/2026): o BANCO recusou a grade (`lacrado_grade_travada`) — outra pessoa lacrou o card depois que a tela abriu. Não é erro de salvar à toa: o texto diz de quem é o lacre e a lista de cards é
      // relida (traz o lacre → a tela trava a grade e a grade que sobrou do rascunho volta ao valor salvo, sem prender a tela).
      const textoLacre = mensagemLacrado(e);
      if (textoLacre) {
        toast.error(textoLacre);
        void qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] });
        return;
      }
      // Fix round pós-QA (F3) — achado do QA: aba desatualizada só revertia o "Tamanho em" do card travado no
      // 2º Salvar (o `marca.revertidos`/toast do mutationFn usava o `estadosIntegracao` VELHO, então não viu a
      // trava nova). Espelha o retry do P0409 abaixo: busca o estado FRESCO da Integração (refetch de verdade),
      // roda `marcarTamanhoTocado` de novo no rascunho ATUAL com essa trava fresca (sem tocar na árvore salva —
      // só o "Tamanho em" pode ter sido recusado, o resto do save nem chegou a gravar por causa do 42501) e, se
      // sobrou algo a reverter, aplica no estado local + avisa (MESMO toast de sempre) e reenvia o Salvar 1 vez
      // já sem o campo recusado — sem esperar a pessoa clicar Salvar de novo.
      if (ehErroIntegracaoTravado(e) && !retryIntegracaoRef.current) {
        retryIntegracaoRef.current = true;
        const estadoFresco = await estadoIntegracaoFresco(qc);
        const draft = arvoreLiveRef.current ?? arvore;
        if (draft) {
          const marca2 = marcarTamanhoTocado(draft, planBaseRef.current, {
            travado: (mid) => colunasTravadas(estadoFresco[mid] ?? null).has("tamanho_tipo"),
            touchedIds: touchedSlotIdsRef.current,
          });
          if (marca2.revertidos.length > 0) {
            setArvore(marca2.local);
            arvoreLiveRef.current = marca2.local;
            toast.warning(textoTamanhoRevertido(marca2.revertidos));
            salvarMut.mutate(undefined, { onSettled: () => { retryIntegracaoRef.current = false; } });
            return;
          }
        }
        retryIntegracaoRef.current = false;
      }
      // 40P01 (deadlock detectado — Ruling 30): a MESMA coleção foi salva pelo Planejamento no mesmo instante. O banco desfaz tudo (nada se perde) e o
      // rascunho continua na tela: só dizer para tentar de novo (sem merge, sem retry automático).
      if (e?.code === "40P01") { toast.error(TEXTO_SALVOU_AO_MESMO_TEMPO); return; }
      // Colab: conflito de versão (P0409) — outra pessoa salvou entre a última carga e agora.
      // Busca o estado novo, faz o merge 3-vias por slot AQUI MESMO (síncrono, ver precedente do
      // piloto OC Tecido) e, se não sobrou conflito de verdade, retenta salvar 1 vez com o rev
      // atualizado. Se sobrou, para e deixa o usuário resolver no banner.
      if (e?.code === "P0409" && !retryRef.current && seed && modelosDb) {
        retryRef.current = true;
        // C-050/C-051 (Debugger 2ª rodada): a árvore, o `plan_rev` E a lista de cards são relidos de verdade antes de decidir qualquer coisa — o retry usava a lista de cards (e o `limparSlotsOrfaos`) do render do clique, e uma leitura
        // que falhava deixava o cache com o dado de antes (o `refetchQueries` engole o erro). `refazerAteFresco` só devolve true com as 3 leituras feitas DEPOIS desta chamada; senão NADA é mesclado com dado velho: cai no
        // "salve de novo" (rascunho intacto).
        const chaveArvore = ["plan-tecido-arvore", colecaoId] as const;
        const chaveColecao = ["plan-tecido-colecao", colecaoId] as const;
        const chaveModelos = ["plan-tecido-modelos", colecaoId] as const;
        const leituraFresca = await refazerAteFresco(qc, [chaveArvore, chaveColecao, chaveModelos]);
        const freshSalvo = leituraFresca ? qc.getQueryData<PtArvore | null>(chaveArvore) : undefined;
        const freshColecao = qc.getQueryData<any>(chaveColecao);
        const freshModelos = leituraFresca ? qc.getQueryData<any[]>(chaveModelos) : undefined;
        const draft = arvoreLiveRef.current; // espelho síncrono: nada editado durante o await se perde
        if (freshSalvo !== undefined && freshModelos !== undefined && draft) {
          const freshSubNomes = qc.getQueryData<Nome[]>(["plan-tecido-subnomes", colecaoId]) ?? (subNomes as Nome[]);
          const fresh = computeFreshArvore(seed, modelosReaisDe(freshModelos, freshSubNomes), freshSalvo ?? null, freshModelos, distOpts);
          const base = planBaseRef.current ?? fresh;
          const result = mergeArvorePorSlot({ base, draft, fresh, touchedIds: touchedSlotIdsRef.current, removidasIds: removidasSlotIdsRef.current });
          planBaseRef.current = fresh;
          salvoConsumidoRef.current = freshSalvo; // o effect não reprocessa o mesmo salvo em dobro
          revRef.current = (freshColecao as any)?.plan_rev ?? revRef.current;
          if (result.atualizados > 0 || result.conflitos.length > 0) setArvore(result.arvore);
          conflitosSlotRef.current = result.conflitos;
          setConflitosSlot(result.conflitos);
          setUltimoMergeSlot({ atualizados: result.atualizados, conflitos: result.conflitos });
          if (result.conflitos.length === 0) {
            // Fix I-2 (revisão T4, receita 2419d0f): o retry salva o rascunho MESCLADO — o `mutationFn` lê o espelho
            // síncrono, que precisa já ter o resultado do merge (o `setArvore` acima só chega no próximo render).
            arvoreLiveRef.current = result.arvore;
            salvarMut.mutate(undefined, { onSettled: () => { retryRef.current = false; } });
            return;
          }
        }
        retryRef.current = false;
        toast.error(mensagemErro(e, "Não foi possível salvar."));
        return;
      }
      // `grade_nao_fecha: vN …`: o banco diz só o NÚMERO da cor — quando o Salvar levou UM card, o texto traz o NOME dela.
      toast.error(textoErroGradeNaoFecha(String(e?.message ?? ""), ultimosCardsRef.current, arvoreLiveRef.current) ?? mensagemErro(e, "Não foi possível salvar."));
    },
  });

  // garante o plano salvo antes de uma ação de servidor (auto-salva se houver mudança pendente)
  // E1 revisão final, I2b: se o Salvar prévio PARA numa pergunta (sobra / "tirar todas as cores"), espera o desfecho dela — Confirmar salva e a ação SEGUE (true); Cancelar = false. Antes devolvia false na hora e a
  // ação (Criar vaga vazia, Replicar, pedido, SlotOcHint) morria calada depois do Confirmar.
  const ensureSaved = (): Promise<boolean> =>
    garantirSalvoComPortao({
      sujo: () => dirtyRef.current, // espelho SÍNCRONO do `dirty`: o diálogo da sobra edita totais e segue na MESMA tacada (o state ainda não re-renderizou)
      salvar: () => salvarMut.mutateAsync(),
      perguntaDoSalvar,
      portao: portaoDaPergunta,
    });

  // Guarda por-subcoleção (ago/2026): "Descartar" ao trocar/sair de subcoleção precisa REVERTER
  // a árvore ao último SALVO antes de navegar. Diferente do Produto Acabado (sem colab), aqui NÃO
  // dá pra simplesmente refetchar `["plan-tecido-arvore", colecaoId]` — a `arvore` em tela não é
  // o dado cru do servidor, é `mergeArvore(semearComModelos(seed), salvo)` (ver `computeFreshArvore`
  // acima); refazer esse merge do zero recomputaria a MESMA coisa que já está em `planBaseRef.current`
  // (mantido em dia pelo effect de reconciliação — L718-757 — a cada `salvo`/seed novo enquanto
  // limpo, e no `onSuccess` do save). `planBaseRef.current` É o "último salvo" já resolvido: reusar
  // ele evita um refetch supérfluo e, mais importante, evita mexer em `revRef`/`plan_rev` (que só
  // deve avançar por um save de verdade ou pela reconciliação P0409 — reverter não é nenhum dos
  // dois). Limpa também `touchedSlotIdsRef`/conflitos de slot pendentes (eram do trecho descartado).
  // No-op quando limpo (`planBaseRef.current` já é igual à `arvore` atual nesse caso).
  const reverterArvore = useCallback(() => {
    if (!planBaseRef.current) return;
    setArvore(planBaseRef.current);
    setDirty(false);
    srcRef.current = null; // PR12: re-deriva na próxima passada (a base é a árvore crua)
    confirmadosRef.current = new Set(); // descartou: as confirmações de "tirar todas as cores" não valem mais
    sobraConfirmadasRef.current = new Set(); // idem as da sobra pela proporção
    touchedSlotIdsRef.current = new Set();
    removidasSlotIdsRef.current = new Set();
    conflitosSlotRef.current = [];
    setConflitosSlot([]);
    setUltimoMergeSlot(null);
  }, []);

  // Colab: rastreia os slots que EU editei (diff por id, mesmo padrão do setItemsTracked do OC
  // Tecido) — `patch` é o ÚNICO funil de escrita local (drag, aplicar em massa, categoria,
  // onChange do card), então instrumentar aqui cobre toda edição sem mudar a assinatura recebida
  // pelos filhos.
  const patch = (next0: PtArvore) => {
    const next = normalizarArvoreDistribuicao(next0, distOpts); // R6: toda edição re-deriva o pç (idempotente)
    // LACRADO (dez/2026): a grade do card lacrado não muda por NENHUM caminho (X da cor, remover tecido/substituto, "remover divergentes", totais do diálogo da sobra, Distribuir por loja, ações em
    // massa…): o que mexeu na grade volta ao que a tela tinha (que é o do servidor) e o resto da edição passa. Os campos já vêm desabilitados; isto é a rede de segurança do funil único.
    // Depois de restaurar, normaliza de novo (o pç do forro/"atende a" deriva da grade do Tecido 1).
    let nextFinal = next;
    if (arvore && lacradoSet.size > 0) {
      const g = restaurarGradeLacradaNaArvore(next, arvore, lacradoSet);
      if (g.restaurados.length > 0) {
        nextFinal = normalizarArvoreDistribuicao(g.arvore, distOpts);
        toast.warning(textoGradeLacrada({ porNome: lacreMap.get(g.restaurados[0].modelo_id ?? "")?.porNome ?? null }));
      }
    }
    editSeqRef.current += 1; // I2a: conta a edição (síncrono) — o `onSuccess` do Salvar compara com o contador do instante do payload
    if (arvore) {
      const prevById = new Map<string, PtSlot>();
      for (const sub of arvore.subcolecoes) for (const ln of sub.linhas) for (const s of ln.slots) if (s.id) prevById.set(s.id, s);
      for (const sub of nextFinal.subcolecoes) for (const ln of sub.linhas) for (const s of ln.slots) {
        if (!s.id) continue;
        const p = prevById.get(s.id);
        if (!p || JSON.stringify(p) !== JSON.stringify(s)) {
          touchedSlotIdsRef.current.add(s.id);
          registrarEdicaoEmVoo(emVooRef.current, { tocou: s.id });
          // E1 delta da SOBRA: a confirmação vale para o total que a pessoa viu no diálogo — editou a vaga de novo, o total pode ter mudado: pergunta de novo no próximo Salvar.
          for (const k of [...sobraConfirmadasRef.current]) if (k.startsWith(`${s.id}|`)) sobraConfirmadasRef.current.delete(k);
        }
      }
      // Realtime Onda 1 (Task 3): slot que estava e SUMIU nesta edição = removido por mim (id que volta deixa de contar).
      const idsNext = new Set<string>();
      for (const sub of nextFinal.subcolecoes) for (const ln of sub.linhas) for (const s of ln.slots) if (s.id) idsNext.add(s.id);
      for (const id of idsNext) { removidasSlotIdsRef.current.delete(id); registrarEdicaoEmVoo(emVooRef.current, { voltou: id }); }
      for (const id of prevById.keys()) if (!idsNext.has(id)) { removidasSlotIdsRef.current.add(id); registrarEdicaoEmVoo(emVooRef.current, { removeu: id }); }
    }
    setArvore(nextFinal);
    setDirty(true);
    dirtyRef.current = true; // sem esperar o re-render (`ensureSaved` lê o ref)
  };

  // solta o card numa lane → muda a categoria de tecido (lane:) OU o mix (mixlane:) do slot.
  // id do drag = chave do slot. Mix: também grava modelos.mix_id p/ modelo real (decisão 9).
  const handleDragEnd = (e: DragEndEvent) => {
    setDragId(null);
    const { active, over } = e;
    if (!over || !arvore) return;
    const chave = String(active.id);
    // O alvo pode ser o CORPO (`lane:`/`mixlane:`) ou o HEADER (`lanehdr:`/`mixlanehdr:`, ids
    // próprios p/ desacoplar o ciclo de vida — ver dnd.tsx). Normaliza o header → id do corpo.
    let laneId = String(over.id);
    if (laneId.startsWith("mixlanehdr:")) laneId = `mixlane:${laneId.slice(11)}`;
    else if (laneId.startsWith("lanehdr:")) laneId = `lane:${laneId.slice(8)}`;
    const ehMix = laneId.startsWith("mixlane:");
    const alvo = laneId === "lane:__sem__" || laneId === "mixlane:__sem__"
      ? null
      : ehMix ? laneId.slice(8) : laneId.startsWith("lane:") ? laneId.slice(5) : undefined;
    if (alvo === undefined) return;

    // Arrastar MÚLTIPLOS: se o card arrastado faz parte da seleção (e há +de 1), move a seleção
    // inteira; senão, só o card arrastado. `campo` = qual atributo a lane de destino define.
    const emMassa = selecao.has(chave) && selecao.size > 1;
    const alvoChaves = emMassa ? selecao : new Set([chave]);
    const campo: "mix_id" | "categoria_tecido_id" = ehMix ? "mix_id" : "categoria_tecido_id";

    // Varre a árvore INTEIRA (a seleção pode cruzar subcoleções, como aplicarCategoria/MixEmMassa):
    // aplica o alvo aos slots cujas chaves estão em `alvoChaves`; coleta os modelo_id p/ o update.
    const next = structuredClone(arvore) as PtArvore;
    const modeloIds: string[] = [];
    let mudou = false;
    for (let si = 0; si < next.subcolecoes.length; si++)
      for (let li = 0; li < next.subcolecoes[si].linhas.length; li++)
        for (let sli = 0; sli < next.subcolecoes[si].linhas[li].slots.length; sli++) {
          const slot = next.subcolecoes[si].linhas[li].slots[sli];
          if (!alvoChaves.has(chaveSlot(slot.id, si, li, sli))) continue;
          if ((slot[campo] ?? null) === alvo) continue;          // já está lá — não conta como mudança
          slot[campo] = alvo;
          mudou = true;
          if (ehMix && slot.modelo_id) modeloIds.push(slot.modelo_id);
        }
    if (!mudou) return;

    // Garante a lane de categoria na subcoleção ativa (espelha aplicarCategoriaEmMassa).
    if (!ehMix && alvo) {
      const sub = next.subcolecoes[subAtiva];
      sub.categorias_tecido = [...new Set([...(sub.categorias_tecido ?? []), alvo])];
    }
    patch(next);

    // Mix vive também em modelos.mix_id (Plan. Produto lê de lá) → update na hora.
    if (ehMix && modeloIds.length > 0) {
      void supabase.from("modelos").update({ mix_id: alvo } as any).in("id", modeloIds).then(({ error }) => {
        if (error) { toast.error(mensagemErro(error, "Erro ao mover.")); return; }
        qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
        qc.invalidateQueries({ queryKey: ["colecao-mixes-nomes"] });
      });
    }
    if (emMassa) setSelecao(new Set());   // lote movido → limpa a seleção (decisão do dono)
  };

  // Aplica um material (Tecido 1) em todos os slots selecionados (estado local)
  function aplicarTecidoEmMassa(material: PtMaterial) {
    if (!arvore) return;
    const n = selecao.size;
    const next = structuredClone(arvore) as PtArvore;
    let movidos = 0;
    for (let si = 0; si < next.subcolecoes.length; si++) {
      for (let li = 0; li < next.subcolecoes[si].linhas.length; li++) {
        for (let sli = 0; sli < next.subcolecoes[si].linhas[li].slots.length; sli++) {
          const slot = next.subcolecoes[si].linhas[li].slots[sli];
          const chave = chaveSlot(slot.id, si, li, sli);
          if (!selecao.has(chave)) continue;
          // Troca o material do MESMO papel (Tecido 1 / Forro 1) pelo novo. O loss: se a vaga já tinha material nesse papel, o dele FICA; só nasce com o
          // padrão da loja quando a linha não existia ou estava sem material (loss-geral T9, revisão I1 — `aplicar-em-massa.ts`).
          const editado: PtSlot = {
            ...slot,
            materiais: materiaisComAplicado(slot.materiais, material),
          };
          // G2: Tecido 1 (material.tipo==="tecido") pode mover o card de família — em massa, silencioso
          // (toast único ao fim); a lane fica garantida na sub do PRÓPRIO slot (nem sempre subAtiva).
          const finalSlot = material.tipo === "tecido"
            ? aplicarMoveFamilia(next.subcolecoes[si], editado, slot, true)
            : editado;
          if (finalSlot !== editado) movidos++;
          next.subcolecoes[si].linhas[li].slots[sli] = finalSlot;
        }
      }
    }
    patch(next);
    setSelecao(new Set());
    setFormTipo(null);
    toast.success(`${material.tipo === "forro" ? "Forro" : "Tecido"} aplicado a ${n} slot(s).${movidos > 0 ? ` ${movidos} card(s) movido(s) de família.` : ""}`);
  }

  const catTecidoNome = (id: string | null | undefined) => nameOf(catTecidoNomes, id);
  const toggleSel = (chave: string) =>
    setSelecao((prev) => { const n = new Set(prev); if (n.has(chave)) n.delete(chave); else n.add(chave); return n; });

  // Aplica a categoria de tecido (lane) nos slots selecionados; garante a lane na subcoleção ativa.
  function aplicarCategoriaEmMassa(catId: string | null) {
    if (!arvore) return;
    const next = structuredClone(arvore) as PtArvore;
    for (let si = 0; si < next.subcolecoes.length; si++)
      for (let li = 0; li < next.subcolecoes[si].linhas.length; li++)
        for (let sli = 0; sli < next.subcolecoes[si].linhas[li].slots.length; sli++) {
          const slot = next.subcolecoes[si].linhas[li].slots[sli];
          if (!selecao.has(chaveSlot(slot.id, si, li, sli))) continue;
          slot.categoria_tecido_id = catId;
        }
    if (catId) {
      const sub = next.subcolecoes[subAtiva];
      sub.categorias_tecido = [...new Set([...(sub.categorias_tecido ?? []), catId])];
    }
    patch(next);
    setSelecao(new Set());
    setAplicarCatOpen(false);
    toast.success(catId ? "Categoria aplicada." : "Modelos sem categoria.");
  }

  // Núcleo: grava mix_id nos slots que casam `matches` (por posição). O mix vive em DOIS lugares
  // (decisão 9): slot.mix_id na árvore (persiste no save) SEMPRE; p/ modelo REAL, também
  // modelos.mix_id na hora (update direto), pro Plan. Produto ver já. `toast` opcional (silencioso
  // quando chamado pelo picker de vagas do EditarMixDialog).
  async function aplicarMixCore(matches: (slot: PtSlot, si: number, li: number, sli: number) => boolean, mixId: string | null, comToast = true) {
    if (!arvore) return;
    const next = structuredClone(arvore) as PtArvore;
    const modeloIds: string[] = [];
    for (let si = 0; si < next.subcolecoes.length; si++)
      for (let li = 0; li < next.subcolecoes[si].linhas.length; li++)
        for (let sli = 0; sli < next.subcolecoes[si].linhas[li].slots.length; sli++) {
          const slot = next.subcolecoes[si].linhas[li].slots[sli];
          if (!matches(slot, si, li, sli)) continue;
          slot.mix_id = mixId;
          if (slot.modelo_id) modeloIds.push(slot.modelo_id);
        }
    patch(next);
    if (modeloIds.length > 0) {
      const { error } = await supabase.from("modelos").update({ mix_id: mixId } as any).in("id", modeloIds);
      if (error) { toast.error(mensagemErro(error, "Erro ao mover modelos.")); return; }
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["colecao-mixes-nomes"] });
    }
    if (comToast) toast.success(mixId ? "Movido para a família." : "Removido da família.");
  }
  // Barra de seleção → mover a seleção.
  async function aplicarMixEmMassa(mixId: string | null) {
    await aplicarMixCore((slot, si, li, sli) => selecao.has(chaveSlot(slot.id, si, li, sli)), mixId);
    setSelecao(new Set());
    setMixMassaOpen(false);
  }
  // Picker de VAGAS do EditarMixDialog → mover vagas por slot.id (sem tocar a seleção).
  async function aplicarMixEmSlots(slotIds: string[], mixId: string | null) {
    const set = new Set(slotIds);
    await aplicarMixCore((slot) => !!slot.id && set.has(slot.id), mixId, false);
  }

  // Predicado equivalente ao antigo `podeCriarCard` do ModelCard (removido de lá — G6, ação em
  // massa): slot ainda não ligado a um modelo, com nome, categoria (produto ou tecido) ou tecido
  // escolhido. Mesma guarda do "Criar card" individual (fallback de nome fica a cargo do servidor).
  const podeCriarCard = (slot: PtSlot): boolean =>
    !slot.modelo_id &&
    (!!slot.nome || !!slot.categoria_id || !!slot.categoria_tecido_id || slot.materiais.some((m) => m.artigo_id));

  // Traduz a seleção (chaves) → slots da árvore inteira (mesmo padrão de aplicarCategoriaEmMassa),
  // pareado com subcolecao_id de cada slot (necessário no payload de criação do card).
  const slotsDaSelecao = (arv: PtArvore | null = arvore): { slot: PtSlot; subcolecaoId: string | null }[] => {
    if (!arv) return [];
    const out: { slot: PtSlot; subcolecaoId: string | null }[] = [];
    for (let si = 0; si < arv.subcolecoes.length; si++) {
      const sub = arv.subcolecoes[si];
      for (let li = 0; li < sub.linhas.length; li++)
        for (let sli = 0; sli < sub.linhas[li].slots.length; sli++) {
          const slot = sub.linhas[li].slots[sli];
          if (selecao.has(chaveSlot(slot.id, si, li, sli))) out.push({ slot, subcolecaoId: sub.subcolecao_id ?? null });
        }
    }
    return out;
  };

  // G6: "Criar cards" na barra de seleção — separa em 3 baldes: elegíveis (podeCriarCard,
  // !modelo_id), já materializados (modelo_id != null) e sem dados suficientes (!modelo_id mas
  // falha podeCriarCard — sem nome/categoria/tecido). Os 3 juntos cobrem a seleção inteira; o
  // 3º balde só entra na contagem do aviso (não bloqueia os elegíveis).
  function handleCriarCardsClick() {
    const itens = slotsDaSelecao();
    const elegiveis = itens.filter((it) => podeCriarCard(it.slot)).map((it) => it.slot.id!).filter(Boolean);
    const pulados = itens.filter((it) => !!it.slot.modelo_id).map((it) => it.slot.nome ?? it.slot.ref ?? "Modelo");
    const semDados = itens.filter((it) => !it.slot.modelo_id && !podeCriarCard(it.slot)).length;
    if (elegiveis.length === 0 && pulados.length === 0) {
      toast.error("Nenhum dos selecionados tem dados suficientes (nome, categoria ou tecido) para criar o card.");
      return;
    }
    setCriarCardsConfirm({ elegiveis, pulados, semDados });
  }

  // Confirmado: monta o payload em lote (mesmo shape que o antigo `criarCard` de 1 montava) →
  // ensureSaved() → RPC batch → ESPELHA os modelo_id retornados no draft via `patch` (senão o
  // próximo save manda modelo_id:null do draft velho e ZERA a materialização recém-criada).
  async function confirmarCriarCards() {
    const conf = criarCardsConfirm;
    setCriarCardsConfirm(null);
    if (!conf || conf.elegiveis.length === 0 || !arvore) { setSelecao(new Set()); return; }
    await executarCriarCards(conf);
  }

  // O "Criar card(s)" de fato (E1 delta da SOBRA: pergunta ANTES do RPC, como o Salvar). `conf` = o que o diálogo "Criar N card(s)?" confirmou. O pedido (`criarPendenteRef`) é guardado ANTES do Salvar prévio: se o plano editado
  // tem sobra, o Salvar PARA no diálogo da sobra (aberto como "criar"), a seleção FICA e Confirmar chama esta função de novo (já com as confirmações) — salva e cria; Cancelar solta o pedido. `conduzirCriarCards` (puro, testado) decide o passo.
  async function executarCriarCards(conf: { elegiveis: string[]; pulados: string[]; semDados: number }) {
    // execução ÚNICA: se já há uma passada em andamento (RPC ainda não voltou, Salvar prévio no ar), esta sai SEM efeito — senão a 2ª passada pediria o mesmo card 2× e o banco (`vaga_ja_tem_card`, E1 revisão final) recusaria o LOTE INTEIRO dela
    await criarCardsSeLivre(criandoRef, () => passadaDoCriarCards(conf));
  }
  async function passadaDoCriarCards(conf: { elegiveis: string[]; pulados: string[]; semDados: number }) {
    let resultado: ResultadoCriarCards = "falhou";
    criarPendenteRef.current = conf;
    setCriandoCards(true);
    try {
      // as confirmações da sobra dadas ATÉ AQUI valem para os cards novos (o `ensureSaved` as zera ao salvar)
      const sobraDoCriar = new Set(sobraConfirmadasRef.current);
      let itens: { slot: PtSlot; subcolecaoId: string | null }[] = [];
      resultado = await conduzirCriarCards({
        // o marcador "este Salvar é do Criar" vale SÓ em volta do Salvar prévio (o `onError` o lê para abrir o diálogo como "criar")
        garantirSalvo: async () => {
          salvarDoCriarRef.current = true;
          try { return await ensureSaved(); } finally { salvarDoCriarRef.current = false; }
        },
        dialogoDaSobraAberto: () => sobraDialogoRef.current?.origem === "criar",
        // E1 delta da SOBRA (§13.2): o card NOVO refaz a conta no servidor — toda cor com sobra pela proporção que a vaga não tem CONFIRMADA (a que o card herdaria) pergunta ANTES do RPC. Nada foi criado ainda.
        sobrasDoCriar: () => {
          const arvAtual = arvoreLiveRef.current ?? arvore;
          if (!arvAtual) return [];
          itens = slotsDaSelecao(arvAtual).filter((it) => it.slot.id && conf.elegiveis.includes(it.slot.id));
          return sobraPendentes(arvAtual, planBaseRef.current, new Set(itens.map((it) => it.slot.id as string)), motivoTravadoDe, sobraDoCriar, { tamanhos, fotoDe: fotoDoSlotSobra, modo: "criar", lacrados: lacradoSet });
        },
        abrirDialogo: (lista) => abrirSobra(lista, "criar"),
        criar: async () => {
          if (itens.length === 0) return;
          // Debugger O-6: o payload sai de `slotParaCriarCard` (leva o `mix_id` da vaga: o card nasce na família que ela já tinha). `materiais`: P3 = B (a cor sem peças não entra no card; o banco a tira), sem tamanhos
          // (a conta única é do banco), `confirma_sobra` nas cores confirmadas no diálogo (E1 delta da sobra).
          const _slots = itens.map(({ slot, subcolecaoId }) => slotParaCriarCard(slot, subcolecaoId, { materiais: materiaisDoSlot(slot, distribOn, sobraDoCriar) }));
          const { data, error } = await supabase.rpc("plan_tecido_criar_cards" as any, { _colecao_id: colecaoId, _slots });
          if (error) throw error;
          const criados = (data ?? []) as { slot_id: string; modelo_id: string }[];
          // F2 C — transição vaga→card migra o status: card nasce 'em_planejamento'; se a VAGA estava reprovada,
          // marca o card reprovado pelo MESMO caminho do Planejamento (modelos.status_planejamento).
          const statusPorSlot: Record<string, "pendente" | "reprovado"> = {};
          for (const { slot } of itens) if (slot.id) statusPorSlot[slot.id] = slot.status === "reprovado" ? "reprovado" : "pendente";
          const idsReprovados = modelosReprovadosDeVagas(criados, statusPorSlot);
          if (idsReprovados.length > 0) {
            const { error: errSt } = await supabase.from("modelos").update({ status_planejamento: "reprovado" }).in("id", idsReprovados);
            if (errSt) throw errSt;
            void qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] }); // vaga re-deriva o status do card
          }
          if (criados.length > 0) {
            // Espelha os modelo_id no draft ATUAL (pode ter avançado durante o await) via `patch` — funil
            // único de escrita local (marca touched); sem isso o próximo save regrediria modelo_id p/ null.
            const arv = arvoreLiveRef.current;
            if (arv) {
              const next = structuredClone(arv) as PtArvore;
              const porSlot = new Map(criados.map((c) => [c.slot_id, c.modelo_id]));
              for (const sub of next.subcolecoes) for (const ln of sub.linhas) for (const s of ln.slots) {
                const mid = s.id ? porSlot.get(s.id) : undefined;
                if (mid) { s.modelo_id = mid; s.referencia_paths = []; } // migrou p/ modelos.fotos_referencia (RPC já migra no servidor)
              }
              patch(next);
            }
          }
          invalidarModeloLote(criados.map((c) => c.modelo_id));
          toast.success(`${criados.length} criado(s)${conf.pulados.length > 0 ? ` · ${conf.pulados.length} pulado(s) (já materializado)` : ""}${conf.semDados > 0 ? ` · ${conf.semDados} sem dados (fora)` : ""}.`);
        },
      });
    } catch (e) {
      toast.error(textoErroSobraNaoConfirmada(String((e as any)?.message ?? ""), [], arvoreLiveRef.current) ?? mensagemErro(e, "Não foi possível criar os cards."));
    } finally {
      setCriandoCards(false);
      // parou na pergunta da sobra: o pedido e a seleção ficam até Confirmar/Cancelar; terminou (ou falhou) de vez: solta os dois
      if (resultado !== "aguardando_sobra") { criarPendenteRef.current = null; setSelecao(new Set()); }
    }
  }

  // O diálogo da SOBRA: Confirmar aplica os totais editados (a MESMA conta do campo pç) na árvore — e no espelho SÍNCRONO que o Salvar lê —, marca as cores que ainda têm sobra e segue (salva de novo / segue a criação). Cancelar = nada é gravado,
  // nada muda na tela (o "Criar card(s)" fica pendente só na seleção).
  const confirmarSobra = (r: { totais: Record<string, number>; confirmadas: string[] }) => {
    if (!sobraDialogoRef.current) return; // clique duplo em Confirmar: o 1º já fechou o diálogo — o 2º não dispara outro Salvar em paralelo
    const origem = sobraDialogoRef.current.origem;
    fecharSobra();
    const atual = arvoreLiveRef.current;
    if (atual && Object.keys(r.totais).length > 0) {
      // Card LACRADO: o total digitado no diálogo não vale (a grade não muda) — a grade dele volta ao que a tela tinha ANTES do `patch` e do espelho que o Salvar lê (senão o payload levava o total e o banco recusava o plano inteiro).
      const aplicada = aplicarTotaisSobra(atual, r.totais, tamanhos);
      const next = lacradoSet.size > 0 ? restaurarGradeLacradaNaArvore(aplicada, atual, lacradoSet).arvore : aplicada;
      patch(next); // marca a vaga como tocada (e tira as confirmações antigas dela — as novas entram logo abaixo)
      arvoreLiveRef.current = normalizarArvoreDistribuicao(next, distOpts); // o `mutationFn` lê o espelho: o `setArvore` só chega no próximo render
    }
    for (const k of r.confirmadas) sobraConfirmadasRef.current.add(k);
    const conf = origem === "criar" ? criarPendenteRef.current : null;
    if (conf) void executarCriarCards(conf); // salva (com as confirmações) E segue criando os cards selecionados
    else if (portaoDaPergunta.pendente()) void salvarAposConfirmar({ salvar: () => salvarMut.mutateAsync(), perguntaDoSalvar, portao: portaoDaPergunta }); // I2b: há ação esperando (`ensureSaved`): salvou = ela segue
    else salvarMut.mutate();
  };
  const cancelarSobra = () => {
    if (sobraDialogoRef.current?.origem === "criar") criarPendenteRef.current = null; // nada foi gravado nem criado; a seleção fica para tentar de novo
    fecharSobra();
    portaoDaPergunta.resolver(false); // I2b: a ação que esperava (Criar vaga vazia, Replicar, pedido…) não acontece
  };

  // F8: "vaga vazia PURA" = slot sem card E sem NENHUM dado do usuário (o inverso de
  // `slotOrfaoTemDados`, o predicado canônico de "este slot tem dado"). Essas vagas saem do canvas
  // (lanes e Modo Plano) e viram UMA seção "+" por subcoleção ("Disponíveis para criar N vaga(s)"),
  // espelhando o Produto Acabado — N cards de abas vazios idênticos eram ruído. Vaga com qualquer
  // dado parcial (nome, categoria, tecido, preço, proporção, mix…) continua card normal no canvas.
  // `slot.status` ("Reprovado"/"Pendente" posto à mão numa vaga sem card, F2 C) é decisão do usuário
  // que `slotOrfaoTemDados` não cobre — uma vaga com status decidido NÃO é pura (senão o "+" a esconde
  // e o clique a materializaria descartando o status em silêncio). Ver [[project_status_pa_pi_sem_card]].
  const vagaVaziaPura = (slot: PtSlot): boolean => !slot.modelo_id && !slotOrfaoTemDados(slot) && !slot.status;

  // F8: clicar no "+" materializa UMA vaga vazia pura (passa o slot_id real de uma dessas vagas) —
  // herda SÓ coleção+subcoleção (o core usa nome padrão, mês/ano da coleção, sem BOM). Mesmo caminho
  // do "Criar cards" em lote: ensureSaved → RPC → espelha o modelo_id no draft (senão o próximo save
  // regride modelo_id:null e zera a materialização recém-criada).
  async function criarUmaVagaVazia(slot: PtSlot, subcolecaoId: string | null) {
    if (!arvore || !slot.id || criandoCards) return;
    setCriandoCards(true);
    try {
      if (!(await ensureSaved())) return;
      const _slots = [slotParaCriarCard(slot, subcolecaoId, { materiais: [], vazio: true })]; // Debugger O-6: leva o `mix_id` da vaga
      const { data, error } = await supabase.rpc("plan_tecido_criar_cards" as any, { _colecao_id: colecaoId, _slots });
      if (error) throw error;
      const criados = (data ?? []) as { slot_id: string; modelo_id: string }[];
      if (criados.length > 0) {
        const arv = arvoreLiveRef.current;
        if (arv) {
          const next = structuredClone(arv) as PtArvore;
          const porSlot = new Map(criados.map((c) => [c.slot_id, c.modelo_id]));
          for (const sub of next.subcolecoes) for (const ln of sub.linhas) for (const s of ln.slots) {
            const mid = s.id ? porSlot.get(s.id) : undefined;
            if (mid) { s.modelo_id = mid; s.referencia_paths = []; }
          }
          patch(next);
        }
        invalidarModeloLote(criados.map((c) => c.modelo_id));
        toast.success("Card criado.");
      }
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível criar o card."));
    } finally {
      setCriandoCards(false);
    }
  }

  // "Replicar" na barra de seleção — copia cards MATERIALIZADOS (com modelo_id) p/ outra (coleção,
  // subcoleção). Só internos: comprado (revenda/importado, que têm replicar próprio) e vagas são
  // ignorados (aviso). Abre o dialog de destino.
  function handleReplicarClick() {
    const itens = slotsDaSelecao();
    const modeloIds = itens
      .filter((it) => it.slot.modelo_id && !ehOrigemComprada(origemMap[it.slot.modelo_id!]))
      .map((it) => it.slot.modelo_id!) as string[];
    const nIgnorados = itens.length - modeloIds.length; // vaga sem modelo OU comprado
    if (modeloIds.length === 0) {
      toast.error("Selecione ao menos um card materializado (interno) para replicar.");
      return;
    }
    setReplicarPayload({ modeloIds, nIgnorados });
  }

  async function confirmarReplicar(destinoColId: string, destinoSubId: string | null) {
    const payload = replicarPayload;
    if (!payload) return;
    setReplicando(true);
    try {
      if (!(await ensureSaved())) return; // salva a ORIGEM antes (evita perder edições / rev velho)
      // Trava do destino só quando é a coleção aberta (temos o rev); senão NULL (RPC só INSERE).
      const revBase = destinoColId === colecaoId ? revRef.current : null;
      const { data, error } = await supabase.rpc("replicar_cards_plan_tecido" as any, {
        _destino_colecao_id: destinoColId,
        _destino_subcolecao_id: destinoSubId,
        _modelo_ids: payload.modeloIds,
        _rev_base: revBase,
      });
      if (error) throw error;
      const res = (data ?? []) as { origem_modelo_id: string; novo_modelo_id: string; slot_id: string }[];
      invalidarModeloLote(res.map((r) => r.novo_modelo_id));
      // Invalida a árvore/coleção do DESTINO (rev novo + slots ocupados) — e a da origem se for a mesma.
      for (const cid of new Set([destinoColId, colecaoId])) {
        void qc.invalidateQueries({ queryKey: ["plan-tecido-arvore", cid] });
        void qc.invalidateQueries({ queryKey: ["plan-tecido-colecao", cid] });
        void qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", cid] });
        void qc.invalidateQueries({ queryKey: ["plan-tecido-previa", cid] });
        void qc.invalidateQueries({ queryKey: ["plan-tecido-vinculos", cid] });
        void qc.invalidateQueries({ queryKey: ["plan-tecido-custo-cards", cid] });
        void qc.invalidateQueries({ queryKey: ["plan-tecido-vinculos-detalhe", cid] });
      }
      qc.invalidateQueries({ queryKey: ["versoes-familia"] }); // P-152: a lista de versões mudou
      setReplicarPayload(null);
      toast.success(`${res.length} card(s) replicado(s).`);
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível replicar os cards."));
    } finally {
      setReplicando(false);
      setSelecao(new Set());
    }
  }

  // Mesmas invalidações do ModelCard.invalidarModelo, agora em lote (N modelo_ids).
  const invalidarModeloLote = (modeloIds: string[]) => {
    void qc.invalidateQueries({ queryKey: ["modelo"] });
    void qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
    void qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
    void qc.invalidateQueries({ queryKey: ["dash-estoque"] });
    for (const mid of new Set(modeloIds)) {
      void qc.invalidateQueries({ queryKey: ["modelo-detail", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-tecidos", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-grades", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-tecido-oc-links", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-precos-congelado", mid] });
      void qc.invalidateQueries({ queryKey: ["dev-cad-precos-congelado", mid] });
    }
    void qc.invalidateQueries({ queryKey: ["plan-tecido-vinculos", colecaoId] });
    void qc.invalidateQueries({ queryKey: ["plan-tecido-custo-cards", colecaoId] });
    void qc.invalidateQueries({ queryKey: ["plan-tecido-vinculos-detalhe", colecaoId] });
    void qc.invalidateQueries({ queryKey: ["plan-tecido-previa", colecaoId] });
  };

  // F2 C — editar o status na vaga do card. SEM card: grava `slot.status` no draft (vai pro Salvar → grava na
  // vaga). COM card: grava direto em `modelos.status_planejamento` (MESMO caminho do BulkEditDialog) e invalida
  // `plan-tecido-modelos` p/ a vaga RE-DERIVAR do card — NUNCA toca o draft do slot (a fonte é o card). No 42501
  // (sem permissão de editar Planejamento/Desenvolvimento, gatilho S3d) traduz por mensagemErro SEM corromper o estado.
  async function aplicarStatusVaga(slot: PtSlot, li: number, sli: number, novo: "pendente" | "reprovado") {
    if (!slot.modelo_id) {
      const next = structuredClone(arvore) as PtArvore;
      const s = next.subcolecoes[subAtiva]?.linhas[li]?.slots[sli];
      if (!s) return;
      s.status = novo;
      patch(next);
      return;
    }
    try {
      const { error } = await supabase
        .from("modelos")
        .update({ status_planejamento: novo === "reprovado" ? "reprovado" : "em_planejamento" })
        .eq("id", slot.modelo_id);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] }); // vaga re-deriva do card
    } catch (e) {
      // Tirar o card do Reprovado (ou mandá-lo para lá) não move de etapa: a recusa por campo obrigatório diz "Para continuar, preencha: …".
      toast.error(mensagemErroAoContinuar(e, "Não foi possível alterar o status do card."));
    }
  }

  // G5: "Fazer pedido" na barra de seleção — separa compráveis × já-comprados (mesma fonte do
  // carrinho: slotOcMap ∪ vinculosMap por slot/modelo). Comprados NÃO bloqueiam — ficam fora do
  // pedido, com aviso.
  function handleFazerPedidoSelecaoClick() {
    if (!requerEsPedido.ok) { toast.error(requerEsPedido.motivo); return; }
    const itens = slotsDaSelecao();
    const comprado = (slot: PtSlot): boolean =>
      ((slot.id ? slotOcMap[slot.id] : undefined)?.length ?? 0) > 0 ||
      ((slot.modelo_id ? vinculosMap[slot.modelo_id] : undefined)?.length ?? 0) > 0;
    const compraveis = itens.filter((it) => !comprado(it.slot)).map((it) => it.slot.id!).filter(Boolean);
    const comprados = itens.filter((it) => comprado(it.slot)).map((it) => it.slot.nome ?? it.slot.ref ?? "Modelo");
    if (compraveis.length === 0) {
      toast.error("Todos os selecionados já foram comprados.");
      return;
    }
    if (comprados.length > 0) { setPedidoSelecaoConfirm({ compraveis, comprados }); return; }
    void prosseguirPedidoSelecao(compraveis);
  }

  // ensureSaved() → prévia filtrada pelos slots compráveis → abre o wizard com `_slot_ids`.
  async function prosseguirPedidoSelecao(slotIds: string[]) {
    setPedidoSelecaoConfirm(null);
    setPreparandoPedidoSelecao(true);
    try {
      if (!(await ensureSaved())) return;
      const { data, error } = await supabase.rpc("plan_tecido_previa_pedido" as any, {
        _colecao_id: colecaoId, _slot_ids: slotIds,
      });
      if (error) throw error;
      setSlotIdsPedido(slotIds);
      setPreviaData(data as PreviaRpc);
      setPreviaOpen(true);
    } catch (e) {
      toast.error(mensagemErro(e, "Não foi possível carregar a prévia do pedido."));
    } finally {
      setPreparandoPedidoSelecao(false);
      setSelecao(new Set());
    }
  }

  // Adiciona uma categoria (lane, mesmo vazia) à subcoleção ativa.
  function addCategoria(catId: string) {
    if (!arvore) return;
    const next = structuredClone(arvore) as PtArvore;
    const sub = next.subcolecoes[subAtiva];
    sub.categorias_tecido = [...new Set([...(sub.categorias_tecido ?? []), catId])];
    patch(next);
    setAddCatOpen(false);
  }

  // Remove a categoria (lane) da subcoleção ativa; os slots dela voltam a "Sem categoria".
  function removeCategoria(catId: string) {
    if (!arvore) return;
    const next = structuredClone(arvore) as PtArvore;
    const sub = next.subcolecoes[subAtiva];
    sub.categorias_tecido = (sub.categorias_tecido ?? []).filter((c) => c !== catId);
    for (const ln of sub.linhas) for (const sl of ln.slots) if (sl.categoria_tecido_id === catId) sl.categoria_tecido_id = null;
    if (catFilters.has(catId)) { const n = new Set(catFilters); n.delete(catId); setCatFilters(n); }
    patch(next);
  }

  // "Fazer pedido" da COLEÇÃO INTEIRA (que usava esta função a partir do rodapé) foi REMOVIDO —
  // pedido agora é SEMPRE por seleção (ver `handleFazerPedidoSelecaoClick`/`prosseguirPedidoSelecao`,
  // que populam os MESMOS `previaData`/`previaOpen` com `_slot_ids`).

  // status por fornecedor (empresa_id do artigo) → selos no card e na subcoleção
  const { fornecedorDe, artigoMap } = useArtigosTecido();
  // (A categorização por categoria de tecido agora é AUTOMÁTICA no seed — ver modelosReais/engine;
  // o antigo botão "Agrupar por tecido" saiu, substituído pelo popover AgrupamentoButton.)
  const matTemFornec = (m: PtMaterial) => !!m.artigo_id && !!fornecedorDe(m.artigo_id);
  const slotFornec = (slot: PtSlot) => ({ com: slot.materiais.filter(matTemFornec).length, total: slot.materiais.length });
  const slotReady = (slot: PtSlot) => { const f = slotFornec(slot); return f.total > 0 && f.com === f.total; };

  const subAtual = arvore ? (arvore.subcolecoes[subAtiva] ?? null) : null;
  // F4b (nov/2026) — resumo de vendas da subcoleção ativa (poder de venda + markup médio) para o
  // cabeçalho, EXIBIDO só no Modo Plano (decisão do dono). Mesma base/função do rail (fonte única).
  // RESPEITA os filtros da tela (status + linha): o PV/markup só somam o que está à MOSTRA (decisão
  // do dono — não somar o filtrado). O MESMO predicado (`slotVisivelPT`) vai ao cabeçalho (hook) E ao
  // rail (ResumoPanel, prop slotVisivel) — os dois nunca divergem. Só o PV/markup filtra; "a comprar" não.
  const subArvoreResumo: PtArvore | null = arvore && subAtual ? { ...arvore, subcolecoes: [subAtual] } : null;
  const slotVisivelPT = (slot: PtSlot) =>
    slotPassaFiltroStatus(slot, slot.modelo_id ? reprovadoStatusSet.has(slot.modelo_id) : false, filtroStatus)
    && slotPassaFiltroLinha(slot, filtroLinhas);
  const resumoVendaPT = usePlanTecidoResumoVenda(subArvoreResumo, precoCardDe, reprovadoStatusSet, slotVisivelPT);
  // Nome-texto da subcoleção ativa (casa com modelos.subcolecao) + mixes dela (p/ "Mover p/ mix").
  const subNomeAtiva = subAtual?.subcolecao_id ? (nameOf(subNomes, subAtual.subcolecao_id) ?? "") : "";
  const { data: mixesSub = [] } = useQuery({
    queryKey: ["colecao-mixes", colecaoId, subNomeAtiva],
    enabled: !!subNomeAtiva,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("colecao_mixes" as any).select("id, nome, ordem")
        .eq("colecao_id", colecaoId).eq("subcolecao", subNomeAtiva).order("ordem");
      if (error) throw error;
      return (data ?? []) as unknown as { id: string; nome: string; ordem: number }[];
    },
  });
  const mixNomeDe = (id: string | null | undefined) => mixesSub.find((m) => m.id === id)?.nome ?? null;

  // FIX G3-A (família vazia invisível ao reabrir): as lanes de família (incl. vazias) só
  // renderizam com `groupByCategoria=true`, mas esse estado não é persistido — reabrir uma
  // subcoleção que JÁ TEM famílias declaradas (`categorias_tecido`) voltava sempre desligado,
  // escondendo lanes (inclusive vazias) que o usuário criou numa sessão anterior. Liga
  // automaticamente quando a subcoleção atual declara ≥1 família; NUNCA desliga sozinho — o
  // usuário segue livre para desligar manualmente depois (só liga, dep = id da sub atual p/
  // não reagir a cada edição de slot e não entrar em loop).
  useEffect(() => {
    if ((subAtual?.categorias_tecido?.length ?? 0) > 0) setGroupByCategoria(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subAtual?.subcolecao_id, subAtiva]);

  // Nome do tecido (Tecido 1) de um slot — SSOT usado no seed de recolhimento E no agrupamento por nome.
  const tecidoNomeDoSlot = (slot: PtSlot): string => {
    const t = tecido1Do(slot.materiais); // E1: Tecido 1 = o nº 1 do BOM (não o 1º que chegou)
    return (t?.artigo_nome ?? (t?.artigo_id ? artigoMap.get(t.artigo_id)?.nome ?? null : null)) ?? "Sem tecido";
  };

  // G2: aplica o move de família (F1) num slot editado (prev→next) e, se moveu, garante a lane
  // em `categorias_tecido` da sub-árvore mutável passada (mesmo padrão de aplicarCategoriaEmMassa)
  // e destrava o subgrupo por nome (chave canônica, F3) pra nascer visível/agrupado — SEM depender
  // do `nomeSeedRef` (que já pode ter travado pra essa sub antes do card mudar de nome). Retorna o
  // slot final (movido ou o `next` original) — quem chama grava no `patch`.
  const aplicarMoveFamilia = (sub: PtSub, next: PtSlot, prev?: PtSlot, silent = false): PtSlot => {
    if (!prev) return next;
    const mov = moverParaFamiliaDoTecido(prev, next, (id) => artigoMap.get(id)?.categoria_tecido_id ?? null);
    if (!mov) return next;
    sub.categorias_tecido = [...new Set([...(sub.categorias_tecido ?? []), mov.lane])];
    const nomeNovo = tecidoNomeDoSlot(mov.slot);
    setLanesRecolhidas((prevSet) => { const n = new Set(prevSet); n.delete(`${subAtiva}:nome:${nomeNovo}`); return n; });
    if (!silent) toast.success(`Card movido para a família ${catTecidoNome(mov.lane) ?? "?"}.`);
    return mov.slot;
  };

  // Grupos por NOME nascem RECOLHIDOS (pedido do dono): ao entrar no canvas de uma subcoleção com
  // agrupamento por nome, semeia os nomeKeys em `lanesRecolhidas` UMA vez por sub (ref guarda as já
  // semeadas), respeitando expand/recolher manual depois. Chave CANÔNICA só por nome (G2/F3, SEM
  // laneId) — antes semeava só `${subAtiva}:__all__:nome:${nome}` (laneId "__all__"), mas o render
  // dentro de uma lane de família lê `${subAtiva}:${cid}:nome:${nome}` — descasamento que deixava o
  // subgrupo nascer expandido/inconsistente quando o MACRO (agrupar por família) estava ligado.
  // Unificando pra `${subAtiva}:nome:${nome}` em TODOS os pontos (seed + render), o mesmo tecido
  // recolhe/expande igual em qualquer lane em que aparecer.
  const nomeSeedRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (view !== "canvas" || !groupByNome || !subAtual) return;
    if (nomeSeedRef.current.has(subAtiva)) return;
    nomeSeedRef.current.add(subAtiva);
    const nomes = new Set<string>();
    for (const ln of subAtual.linhas) for (const s of ln.slots) nomes.add(tecidoNomeDoSlot(s));
    if (nomes.size === 0) return;
    setLanesRecolhidas((prev) => {
      const n = new Set(prev);
      for (const nome of nomes) n.add(`${subAtiva}:nome:${nome}`);
      return n;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, groupByNome, subAtiva, subAtual]);


  // Deep-link ?sub=: quando a árvore chega, abre direto o canvas da subcoleção da URL
  // (uma vez só — depois disso a navegação interna manda). "none" = sub sem subcolecao_id.
  const subInicialAplicada = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    // Aplica quando ainda não aplicou ESTE subInicial (1ª carga) OU quando ele MUDOU (deep-link de foco
    // navegando p/ outra sub da MESMA coleção — o Sheet não remonta, mas a sub tem que trocar).
    if (subInicialAplicada.current === subInicial || !arvore || !subInicial) return;
    subInicialAplicada.current = subInicial;
    const si = arvore.subcolecoes.findIndex((s) => (s.subcolecao_id ?? "none") === subInicial);
    if (si >= 0) { setSubAtiva(si); setView("canvas"); }
    else onSubChange?.(null); // sub não existe (excluída?) → limpa a URL
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arvore, subInicial]);

  const irParaSubcolecoes = () => { setView("subcolecoes"); onSubChange?.(null); };
  // Guarda por-subcoleção (ago/2026): sujo → mesmo AlertDialog "Descartar alterações?" de sempre;
  // "Descartar" reverte a árvore ao último salvo (`reverterArvore`) e SÓ ENTÃO navega. Limpo →
  // `requestAction` chama a navegação direto (comportamento de sempre).
  const irParaSubcolecoesGuarded = () => requestAction(() => { reverterArvore(); irParaSubcolecoes(); });
  // `aposTroca` roda DEPOIS da troca (e só nela): plano sujo → o AlertDialog "Descartar alterações?" decide; se a pessoa mantém
  // a edição, a troca E o que vinha depois (ex.: o pedido de foco da lupa) nem acontecem.
  const abrirSubGuarded = (si: number, subcolecaoId: string | null, aposTroca?: () => void) =>
    requestAction(() => {
      reverterArvore();
      setSubAtiva(si);
      setCatFilters(new Set());
      setFiltroLinhas(new Set());
      setSelecao(new Set());
      setRecolhidos(new Set());
      setView("canvas");
      onSubChange?.(subcolecaoId ?? "none");
      aposTroca?.();
    });

  // ── Foco rearmável (lupa de produto + deep-link ?focoModelo= da OC) ──────────────────────────────────────────
  // A lupa LOCALIZA e DESTACA — não filtra nem esconde nada. `focarSlot` só ABRE o pedido; quem o APLICA é o efeito abaixo, quando
  // o alvo já está na sub ativa, no canvas: aí (e só aí) solta SÓ o filtro de exibição que esconderia o card (com aviso), liga o
  // Modo Plano, abre a faixa do card e acende o destaque com um `seq` novo (rearma o scroll e o timer de 10 s). Calcular os
  // filtros NA HORA DE APLICAR (e não no clique) importa: a troca de sub guardada já zerou Linha/Categoria e a pessoa pode ter
  // mexido nos filtros até confirmar "Descartar alterações?".
  const focoSeqRef = useRef(0);
  const pedirFoco = (chave: string) => { focoSeqRef.current += 1; setFocoPedido({ chave, seq: focoSeqRef.current }); };
  // `guardado: false` = deep-link da URL (OC): troca a sub SEM perguntar, como sempre foi (a árvore inteira segue no rascunho —
  // nada é descartado). A lupa usa o padrão: sub diferente → `abrirSubGuarded` ("Descartar alterações?" se sujo).
  function focarSlot(chave: string, subIndex: number, opts?: { guardado?: boolean }) {
    const alvoSub = arvore?.subcolecoes[subIndex];
    if (!alvoSub) return;
    if (subIndex === subAtiva && view === "canvas") { pedirFoco(chave); return; }
    if (opts?.guardado === false) { setSubAtiva(subIndex); setView("canvas"); pedirFoco(chave); return; }
    abrirSubGuarded(subIndex, alvoSub.subcolecao_id, () => pedirFoco(chave));
  }
  useEffect(() => {
    if (!focoPedido || view !== "canvas" || !subAtual) return;
    const faixas = faixasOutras(subAtual, focoPedido.chave, tecidoNomeDoSlot);
    if (!faixas) { setFocoPedido(null); return; } // o alvo não está (mais) nesta sub — descarta, não fica pendurado
    const alvo = subAtual.linhas.flatMap((l) => l.slots).find((sl) => chaveFocoSlot(sl) === focoPedido.chave);
    if (alvo) {
      const soltos = filtrosQueEscondem(alvo, { filtroStatus, filtroLinhas, catFilters, reprovado: alvo.modelo_id ? reprovadoStatusSet.has(alvo.modelo_id) : false });
      if (soltos.includes("status")) setFiltroStatus("todos");
      if (soltos.includes("linha")) setFiltroLinhas(new Set());
      if (soltos.includes("categoria")) setCatFilters(new Set());
      if (soltos.length > 0) { setSelecao(new Set()); toast.info(textoFiltrosSoltos(soltos)); } // mesmo invariante do `onStatus`/`onFiltroLinhas` da toolbar
    }
    setModoPlano(true);
    setModoPlanoRecolhidos(faixas.outras); // só a faixa do card fica aberta (comportamento do deep-link de sempre)
    setFocoDestaque(focoPedido.chave);
    setFocoSeq(focoPedido.seq);
    setFocoPedido(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focoPedido, view, subAtual]);
  // Timeout do destaque num effect SEPARADO: reagenda a cada destaque NOVO — chave nova OU o mesmo card pedido de novo
  // (`focoSeq`) — e em StrictMode (dev) o timer não fica órfão após o cleanup do 1º run (achado C).
  useEffect(() => {
    if (!focoDestaque) return;
    const t = setTimeout(() => setFocoDestaque(null), 10000); // borda laranja por 10s, depois normal
    return () => clearTimeout(t);
  }, [focoDestaque, focoSeq]);
  // Deep-link ?focoModelo= (dialog da OC → "Ir ao Plan.Tecido"): achou o modelo na árvore → `focarSlot` na sub DELE (mesmo que o
  // `?sub=` da URL falte ou discorde). O foco da URL é CONSUMIDO: limpa ?focoModelo=&modo= (a sub segue) — assim o MESMO link,
  // clicado de novo, muda a URL de novo e rearma (antes era "uma vez só"). Declarado DEPOIS do efeito do `?sub=` para ganhar dele.
  const focoUrlConsumidoRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focoModelo) { focoUrlConsumidoRef.current = undefined; return; }
    if (!arvore || focoUrlConsumidoRef.current === focoModelo) return;
    // O Sheet não remonta ao trocar `?colecao=`: a árvore ainda no estado pode ser a da coleção ANTERIOR — espera a desta (senão o "fora da árvore" abaixo seria falso).
    if (arvore.colecao_id && arvore.colecao_id !== colecaoId) return;
    const si = subIndexDoSlot(arvore, focoModelo);
    focoUrlConsumidoRef.current = focoModelo;
    if (si < 0) {
      // Árvore desta coleção já carregada e o modelo não está nela (apagado, de outra coleção, comprado): avisa como o PA/PI e CONSOME o foco da URL (a sub fica)
      // — antes o link da OC "não fazia nada" e a pessoa ficava sem resposta.
      toast.warning("Este produto não está mais nesta coleção.");
      onSubChange?.(subInicial);
      return;
    }
    focarSlot(focoModelo, si, { guardado: false });
    onSubChange?.(arvore.subcolecoes[si].subcolecao_id ?? "none");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focoModelo, arvore]);
  // Itens da lupa de dentro do Sheet: a coleção aberta INTEIRA (todas as subs), zero consulta nova.
  const itensLupa = useMemo(
    () => (arvore ? itensLupaDaArvore(arvore, reprovadoStatusSet, (sb) => nameOf(subNomes, sb.subcolecao_id)) : []),
    [arvore, reprovadoStatusSet, subNomes],
  );

  return (
    <Sheet open onOpenChange={(o) => { if (!o) requestClose(); }}>
      <SheetContent side="right" size="full" className="flex flex-col p-0 gap-0 max-sm:[&>button]:hidden">
        <div className="sticky top-0 z-10 flex flex-col gap-1.5 border-b bg-background p-3">
          <div className="flex items-center gap-2">
            <Breadcrumb items={[
              { label: "Estilo & Engenharia" },
              { label: "Plan. Tecido", onClick: requestClose },
              { label: colecao?.nome ?? "…", onClick: view === "canvas" ? irParaSubcolecoesGuarded : undefined },
              ...(view === "canvas" && subAtual ? [{ label: nameOf(subNomes, subAtual.subcolecao_id) ?? "Sem subcoleção" }] : []),
            ]} />
            <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />
          </div>
          {/* F4b: resumo de vendas da subcoleção (poder de venda + markup médio) — só no Modo Plano.
              O PT tem preço de venda único (sem atacado) → um canal só, via `ResumoVenda`. */}
          {view === "canvas" && subAtual && modoPlano && (
            <ResumoVenda poder={resumoVendaPT.poder} markupMedio={resumoVendaPT.markupMedio} qtd={resumoVendaPT.qtd} />
          )}
          <ColabBanner
            presentes={presentes}
            ultimoMerge={ultimoMergeSlot}
            conflitos={conflitosSlot}
            onResolver={resolverSlotPorPath}
            rotulo={rotuloDoConflitoSlot}
          />
        </div>


        {/* Barra de seleção múltipla (só no canvas). Desktop: botões de texto numa linha. Mobile:
            "N selecionado(s)" menor no topo + botões compactados em ÍCONES (texto vira sr-only;
            os 3 "Aplicar" viram 1 Popover). Hierarquia (dono): "Aplicar…"/"Mover" = secundárias
            (outline); "Criar cards"/"Fazer pedido" = principais (default/azul); Limpar = ghost. */}
        {view === "canvas" && selecao.size > 0 && (
          <div className="flex flex-row flex-wrap items-center gap-2 border-b bg-amber-50 px-3 py-2 max-sm:gap-1.5">
            <span className="font-medium max-sm:text-xs sm:text-sm">{selecao.size} selecionado(s)</span>
            <div className="ml-auto flex flex-wrap items-center gap-2 max-sm:gap-1.5">
              {/* Aplicar categoria/tecido/forro — DESKTOP: 3 botões separados. */}
              <Button size="sm" variant="outline" className="text-xs max-sm:hidden" onClick={() => setAplicarCatOpen(true)}>Aplicar categoria</Button>
              <Button size="sm" variant="outline" className="text-xs max-sm:hidden" onClick={() => setFormTipo("tecido")}>Aplicar tecido</Button>
              <Button size="sm" variant="outline" className="text-xs max-sm:hidden" onClick={() => setFormTipo("forro")}>Aplicar forro</Button>
              {/* Aplicar — MOBILE: 1 botão (ícone) → Popover com as 3 opções. */}
              <Popover>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="outline" aria-label="Aplicar" className="aspect-square px-0 sm:hidden"><Tag className="h-4 w-4" /></Button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-44 space-y-1 p-1.5">
                  <Button size="sm" variant="ghost" className="w-full justify-start gap-2 text-xs" onClick={() => setAplicarCatOpen(true)}><Tag className="h-3.5 w-3.5" /> Aplicar categoria</Button>
                  <Button size="sm" variant="ghost" className="w-full justify-start gap-2 text-xs" onClick={() => setFormTipo("tecido")}><Ruler className="h-3.5 w-3.5" /> Aplicar tecido</Button>
                  <Button size="sm" variant="ghost" className="w-full justify-start gap-2 text-xs" onClick={() => setFormTipo("forro")}><Ruler className="h-3.5 w-3.5" /> Aplicar forro</Button>
                </PopoverContent>
              </Popover>
              {/* Mover p/ família — responsivo (ícone Boxes no mobile). */}
              {subNomeAtiva && (
                <Button size="sm" variant="outline" aria-label="Mover p/ família" className="gap-1 text-xs max-sm:aspect-square max-sm:px-0" onClick={() => setMixMassaOpen(true)}><Boxes className="h-4 w-4" /><span className="max-sm:sr-only"> Mover p/ família</span></Button>
              )}
              {/* Replicar p/ outra coleção/subcoleção — só cards materializados (com modelo); revenda ignorada. */}
              <Button size="sm" variant="outline" aria-label="Replicar em outra coleção/subcoleção" className="gap-1 text-xs max-sm:aspect-square max-sm:px-0" disabled={replicando} onClick={handleReplicarClick}><CopyPlus className="h-4 w-4" /><span className="max-sm:sr-only"> Replicar</span></Button>
              {/* Criar cards (principal) — ícone + no mobile. G6: pula os já materializados. */}
              <Button size="sm" variant="default" aria-label="Criar cards" className="gap-1 text-xs max-sm:aspect-square max-sm:px-0" disabled={criandoCards} onClick={handleCriarCardsClick}>
                <Plus className="h-4 w-4" /><span className="max-sm:sr-only"> {criandoCards ? "Criando…" : "Criar cards"}</span>
              </Button>
              {/* Fazer pedido (principal) — ícone carrinho no mobile. G5: pula os já comprados. */}
              <Button size="sm" variant="default" aria-label="Fazer pedido" className="gap-1 text-xs max-sm:aspect-square max-sm:px-0" disabled={preparandoPedidoSelecao || !requerEsPedido.ok} onClick={handleFazerPedidoSelecaoClick}>
                <ShoppingCart className="h-4 w-4" /><span className="max-sm:sr-only"> {preparandoPedidoSelecao ? "Carregando…" : "Fazer pedido"}</span>
              </Button>
              {/* [modularidade F2] o motivo (sem Entrada e Saída) abre também com toque no celular. */}
              {!requerEsPedido.ok && requerEsPedido.faltam.length > 0 && (
                <InfoHover ariaLabel="Por que não faz pedido">{requerEsPedido.motivo}</InfoHover>
              )}
              {/* Limpar — ícone vassoura no mobile. */}
              <Button size="sm" variant="ghost" aria-label="Limpar seleção" className="gap-1 text-xs text-muted-foreground max-sm:aspect-square max-sm:px-0" onClick={() => setSelecao(new Set())}><BrushCleaning className="h-4 w-4" /><span className="max-sm:sr-only"> Limpar</span></Button>
            </div>
          </div>
        )}

        {!arvore ? (
          <div className="p-6 text-sm text-muted-foreground">Carregando…</div>
        ) : view === "subcolecoes" ? (
          <div className="flex-1 overflow-y-auto p-4">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold tracking-tight">Subcoleções</h2>
                <p className="text-sm text-muted-foreground">Escolha uma subcoleção para planejar os tecidos por categoria.</p>
              </div>
              {(() => {
                const totalReal = arvore.subcolecoes.reduce((a, s) => a + s.linhas.reduce((b, l) => b + l.slots.filter((x) => x.modelo_id).length, 0), 0);
                const totalPlan = (seed?.buckets ?? []).reduce((a, b) => a + (Number(b.qtd) || 0), 0);
                return (
                  <div className="shrink-0 rounded-lg border bg-muted/40 px-3 py-1.5 text-right text-xs">
                    <div className="font-display text-sm font-semibold"><span className="text-foreground">{totalReal}</span>{totalPlan > 0 ? <span className="text-muted-foreground"> / {totalPlan}</span> : null} modelos</div>
                    <div className="text-[10px] text-muted-foreground">realizado{totalPlan > 0 ? " / planejado (OTB)" : ""}{totalReal > totalPlan && totalPlan > 0 ? ` · +${totalReal - totalPlan} acima do plano` : ""}</div>
                  </div>
                );
              })()}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {arvore.subcolecoes
                .map((sub, si) => ({ sub, si }))
                .sort((a, b) => subOrdem(a.sub.subcolecao_id) - subOrdem(b.sub.subcolecao_id) || a.si - b.si)
                .map(({ sub, si }) => {
                const realizado = sub.linhas.reduce((a, l) => a + l.slots.filter((s) => s.modelo_id).length, 0);
                const planejado = (seed?.buckets ?? []).filter((b) => (b.subcolecao_id ?? null) === (sub.subcolecao_id ?? null)).reduce((a, b) => a + (Number(b.qtd) || 0), 0);
                const cats = sub.categorias_tecido ?? [];
                const semCat = sub.linhas.reduce((a, l) => a + l.slots.filter((s) => !s.categoria_tecido_id).length, 0);
                const allSubSlots = sub.linhas.flatMap((l) => l.slots);
                const readyCats = cats.filter((cid) => { const ms = allSubSlots.filter((s) => s.categoria_tecido_id === cid); return ms.length > 0 && ms.every(slotReady); }).length;
                const status = cats.length === 0 ? null
                  : readyCats === 0 ? { green: false, txt: "sem fornecedor" }
                  : readyCats < cats.length ? { green: false, txt: `${readyCats}/${cats.length} prontas` }
                  : { green: true, txt: "pronto p/ pedido" };
                return (
                  <button key={sub.id ?? si} type="button"
                    className="flex flex-col gap-2 rounded-lg border bg-background p-4 text-left shadow-sm transition-shadow hover:border-primary hover:shadow-md"
                    onClick={() => abrirSubGuarded(si, sub.subcolecao_id)}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium">{nameOf(subNomes, sub.subcolecao_id) ?? "Sem subcoleção"}</div>
                      {status && <StatusBadge tone={status.green ? "success" : "warning"} className="shrink-0 rounded-full px-2 py-0.5 text-[11px] normal-case tracking-normal">{status.txt}</StatusBadge>}
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {/* "nenhuma categoria criada" (lanes da sub) ≠ "N modelos sem categoria" (cards) —
                          os dois rótulos quase iguais lado a lado confundiam (laudo Gestalt). */}
                      {cats.length ? cats.map((cid) => (
                        <span key={cid} className="rounded bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{catTecidoNome(cid) ?? "?"}</span>
                      )) : <span className="text-[11px] text-muted-foreground">nenhuma categoria criada</span>}
                      {semCat > 0 && <StatusBadge tone="warning" className="px-2 py-0.5 text-[11px] normal-case tracking-normal">{semCat} modelos sem categoria</StatusBadge>}
                    </div>
                    <div className="mt-auto text-xs text-muted-foreground"><b className="text-foreground">{realizado}</b>{planejado > 0 ? <> / {planejado}</> : null} modelo(s){realizado > planejado && planejado > 0 ? <StatusBadge tone="warning" title={`${realizado - planejado} modelos acima do planejado no OTB`} className="ml-1 px-1.5 py-0.5 text-[10px] normal-case tracking-normal">+{realizado - planejado} acima do OTB</StatusBadge> : null}</div>
                  </button>
                );
              })}
              {arvore.subcolecoes.length === 0 && <div className="text-sm text-muted-foreground">Nenhuma subcoleção nesta coleção.</div>}
            </div>
          </div>
        ) : subAtual ? (() => {
          const sub = subAtual;
          const subArvore: PtArvore = { ...arvore, subcolecoes: [sub] };
          // F2 D: poda SÓ a exibição (lanes/Modo Plano). `sub`/`subArvore` seguem completos (Resumo, Drawer, save).
          const passaStatus = (slot: PtSlot) => slotPassaFiltroStatus(slot, slot.modelo_id ? reprovadoStatusSet.has(slot.modelo_id) : false, filtroStatus);
          const passaLinha = (slot: PtSlot) => slotPassaFiltroLinha(slot, filtroLinhas);
          const flatStatus = sub.linhas.flatMap((ln, li) => ln.slots.map((slot, sli) => ({ slot, li, sli, chave: chaveSlot(slot.id, subAtiva, li, sli) })))
            .filter((f) => passaStatus(f.slot));
          // Opções do filtro de Linha: só linhas com card na vista (status aplicado, linha NÃO) + as já marcadas.
          const nPorLinha = new Map<string, number>(); let nSemLinha = 0;
          for (const f of flatStatus) { const lid = f.slot.linha_id ?? null; if (lid) nPorLinha.set(lid, (nPorLinha.get(lid) ?? 0) + 1); else nSemLinha++; }
          const linhasOpcoes = linhasLoja.filter((l) => nPorLinha.has(l.id) || filtroLinhas.has(l.id)).map((l) => ({ id: l.id, nome: l.nome, n: nPorLinha.get(l.id) ?? 0 }));
          const flatComLinha = flatStatus.filter((f) => passaLinha(f.slot));
          // F8: as vagas vazias PURAS saem do canvas e viram a seção "+" (abaixo). `flat` (que alimenta
          // TODAS as lanes e os contadores) passa a conter só cards e vagas com dado parcial.
          const vagasVaziasFlat = flatComLinha.filter((f) => vagaVaziaPura(f.slot));
          const flat = flatComLinha.filter((f) => !vagaVaziaPura(f.slot));
          const nVagasVazias = vagasVaziasFlat.length;
          // Lanes = UNIÃO das categorias declaradas (categorias_tecido, incl. lanes vazias criadas à
          // mão) + as categorias AUTO presentes nos slots (Tecido 1). Sem a união, um card
          // auto-categorizado numa categoria fora de categorias_tecido não renderia em lane nenhuma.
          // categorias em ordem ALFABÉTICA (dono, jul/2026); "Sem categoria" (null) sempre por último
          // via laneCats = [...cats, null].
          const cats = [...new Set<string>([
            ...(sub.categorias_tecido ?? []),
            ...flat.map((f) => f.slot.categoria_tecido_id).filter((c): c is string => !!c),
          ])].sort((a, b) => (catTecidoNome(a) ?? "").localeCompare(catTecidoNome(b) ?? "", "pt-BR", { sensitivity: "base" }));
          const slotsOf = (cid: string | null) => flat.filter((f) => (f.slot.categoria_tecido_id ?? null) === cid);
          const laneCats: (string | null)[] =
            catFilters.size === 0 ? [...cats, null] : [...cats, null].filter((c) => catFilters.has(c));
          // Lanes por MIX (eixo alternativo à Família): UNIÃO dos mixes cadastrados na subcoleção
          // (mixesSub) + os mix_id presentes nos slots; "Sem mix" (null) sempre por último.
          const slotsOfMix = (mid: string | null) => flat.filter((f) => (f.slot.mix_id ?? null) === mid);
          const mixIdsPresentes = new Set(flat.map((f) => f.slot.mix_id).filter((x): x is string => !!x));
          const laneMixIds = [...new Set<string>([...mixesSub.map((m) => m.id), ...mixIdsPresentes])]
            .sort((a, b) => (mixNomeDe(a) ?? "").localeCompare(mixNomeDe(b) ?? "", "pt-BR", { sensitivity: "base" }));
          const laneMixes: (string | null)[] = [...laneMixIds, null];
          // 2º nível de agrupamento: nome do tecido (Tecido 1). `porNome` ordena ALFABÉTICO (dono),
          // com "Sem tecido" sempre por último; usado no modo por nome e como sub-grupo nas lanes.
          const tecidoNomeDoSlot = (slot: PtSlot): string => {
            const t = tecido1Do(slot.materiais); // E1: Tecido 1 = o nº 1 do BOM (não o 1º que chegou)
            return (t?.artigo_nome ?? (t?.artigo_id ? artigoMap.get(t.artigo_id)?.nome ?? null : null)) ?? "Sem tecido";
          };
          const porNome = (items: typeof flat): [string, typeof flat][] => {
            const m = new Map<string, typeof flat>();
            for (const f of items) { const n = tecidoNomeDoSlot(f.slot); const arr = m.get(n) ?? (m.set(n, []).get(n)!); arr.push(f); }
            return [...m.entries()].sort(([a], [b]) => {
              const sa = a === "Sem tecido", sb = b === "Sem tecido";
              if (sa !== sb) return sa ? 1 : -1;                 // "Sem tecido" por último
              return a.localeCompare(b, "pt-BR", { sensitivity: "base" });
            });
          };
          // Chaves de TODAS as seções visíveis (lanes de categoria + sub-grupos de nome), p/ o
          // "Recolher/Expandir seções" (2º nível, além do de cards). Formato casa o render.
          const allSectionKeys: string[] = groupByMix
            ? laneMixes.flatMap((mid) => {
                const laneKey = `${subAtiva}:mix:${mid ?? "__sem__"}`;
                const nomeKeys = groupByNome ? porNome(slotsOfMix(mid)).map(([nome]) => `${subAtiva}:nome:${nome}`) : [];
                return [laneKey, ...nomeKeys];
              })
            : groupByCategoria
            ? laneCats.flatMap((cid) => {
                const laneKey = `${subAtiva}:${cid ?? "__sem__"}`;
                // chave canônica só por nome (G2/F3, SEM laneId) — casa com o seed e o laneBody
                const nomeKeys = groupByNome ? porNome(slotsOf(cid)).map(([nome]) => `${subAtiva}:nome:${nome}`) : [];
                return [laneKey, ...nomeKeys];
              })
            : porNome(flat).map(([nome]) => `${subAtiva}:nome:${nome}`);
          // No Modo Plano, as SEÇÕES são as faixas por NOME de tecido (estado próprio
          // `modoPlanoRecolhidos`, chave = nome puro), não as lanes do canvas (`lanesRecolhidas`).
          // O botão "recolher/expandir seções" da toolbar precisa operar no estado do modo ativo —
          // senão, no Modo Plano, ele mexia num estado que a view nem lê (bug: "seção não recolhe").
          const nomesModoPlano = modoPlano ? porNome(flat).map(([nome]) => nome) : [];
          const todasSecoesRecolhidas = modoPlano
            ? nomesModoPlano.length > 0 && nomesModoPlano.every((nm) => modoPlanoRecolhidos.has(nm))
            : allSectionKeys.length > 0 && allSectionKeys.every((k) => lanesRecolhidas.has(k));
          const toggleSecoes = modoPlano
            ? () => setModoPlanoRecolhidos((prev) => {
                if (todasSecoesRecolhidas) { const n = new Set(prev); nomesModoPlano.forEach((nm) => n.delete(nm)); return n; }
                return new Set([...prev, ...nomesModoPlano]);
              })
            : () => setLanesRecolhidas((prev) => {
                if (todasSecoesRecolhidas) { const n = new Set(prev); allSectionKeys.forEach((k) => n.delete(k)); return n; }
                return new Set([...prev, ...allSectionKeys]);
              });
          const allChaves = flat.map((f) => f.chave);
          const todosRecolhidos = allChaves.length > 0 && allChaves.every((c) => recolhidos.has(c));
          const toggleTodos = () => setRecolhidos((prev) => {
            if (todosRecolhidos) { const n = new Set(prev); allChaves.forEach((c) => n.delete(c)); return n; }
            return new Set([...prev, ...allChaves]);
          });
          // Recolher/expandir CADA card via `recolhidos`/`toggleRecolhido` — vale nos DOIS modos (canvas
          // e Modo Plano). No Modo Plano a FAIXA (nome de tecido) também recolhe, pelo ModoPlanoView.
          const cardOf = (slot: PtSlot, li: number, sli: number, chave: string, dragHandle?: DragHandle, variantesGrupoT1?: PtVariante[], onAbrirOcDialog?: (ocId: string) => void) => (
            <ModelCard key={slot.id ?? `${li}-${sli}`} slot={slot} colecaoId={colecaoId} subcolecaoId={sub.subcolecao_id}
              variantesGrupoT1={variantesGrupoT1}
              situacaoRows={onAbrirOcDialog ? situacaoRows : undefined}
              onAbrirOcDialog={onAbrirOcDialog}
              distribuicaoLigada={distribOn}
              presentesColab={presentes}
              onFocoDistribuicao={setFocoDistribuicao}
              avisoSkuTamanho={avisoSkuTamanhoDe(slot)}
              estadoUi={{ baseSlot: baseDoSlotMemo(slot), nomeDe: nomeDeUsuario, fmtData: fmtDataSobra }}
              lossPadrao={lossPadrao}
              cardsComOc={cardsComOc}
              paleta={paleta} tamanhos={tamanhos} ocsAplicadas={ocsAplicadas}
              slotOcIds={slot.id ? (slotOcMap[slot.id] ?? []) : []}
              vinculos={slot.modelo_id ? (vinculosMap[slot.modelo_id] ?? []) : []}
              lancado={slot.modelo_id ? lancadoSet.has(slot.modelo_id) : false}
              travado={slot.modelo_id ? enviadoCadSet.has(slot.modelo_id) : false}
              custoFechado={slot.modelo_id ? custoFechadoSet.has(slot.modelo_id) : false}
              lacre={slot.modelo_id ? lacreMap.get(slot.modelo_id) : undefined}
              reprovado={slot.modelo_id ? reprovadoStatusSet.has(slot.modelo_id) : false}
              reprovadoContando={slot.modelo_id ? reprovadoStatusSet.has(slot.modelo_id) && !reprovadoSet.has(slot.modelo_id) : false}
              maoObraEstado={slot.modelo_id ? maoObraEstadoDe(slot.modelo_id) : undefined}
              maoObraServico={slot.modelo_id ? maoObraPorServicoDe(slot.modelo_id) : null}
              precoCard={slot.modelo_id ? precoCardDe(slot.modelo_id) : null}
              custoCardDetalhe={slot.modelo_id ? custoDetalheCardDe(slot.modelo_id) : null}
              versao={slot.modelo_id ? (versaoMap[slot.modelo_id] ?? null) : null}
              origem={slot.modelo_id ? (origemMap[slot.modelo_id] ?? null) : null}
              // F4a T6 — vaga COM card: status COMPLETO do kanban (selo + "Mover para…"); sem `kanban` o card não mostra selo.
              // O Select pendente/reprovado (F2) é SÓ da vaga SEM card: com card `onStatus` não é passado (o Select some).
              kanban={slot.modelo_id ? kanbanDoCard : undefined}
              statusEfetivo={statusEfetivoDaVaga(slot, slot.modelo_id ? reprovadoStatusSet.has(slot.modelo_id) : false)}
              onStatus={slot.modelo_id ? undefined : (novo) => void aplicarStatusVaga(slot, li, sli, novo)}
              onEnsureSaved={ensureSaved}
              onChange={(ns) => {
                const next = structuredClone(arvore) as PtArvore;
                let subNext = next.subcolecoes[subAtiva];
                subNext.linhas[li].slots[sli] = aplicarMoveFamilia(subNext, ns, slot);
                // F2 fix-linha: a "linha" do card é a LANE (PtLinha) onde ele está — escolher a Linha MOVE o slot de bucket
                // (mesmo princípio de `aplicarMoveFamilia`), senão o re-seed força `slot.linha_id` de volta ao da lane e a escolha
                // "pula" para o card vizinho. Só nas lanes de PV (categoria_id null). No ORÇAMENTO a lane é de categoria: o slot NÃO
                // muda de lane, mas `slot.linha_id` (acima, via `ns`) vai no payload e o servidor grava `modelos.linha_id` a partir
                // dele (fix-linha-orcamento) — sem isso a escolha era descartada no re-seed.
                // `lf`/`sf` = posição FINAL do slot (muda só se moveu), usada pela réplica de variantes logo abaixo.
                let lf = li, sf = sli;
                if ((ns.linha_id ?? null) !== (slot.linha_id ?? null) && (subNext.linhas[li].categoria_id ?? null) === null) {
                  const mv = moverParaLinha(subNext, li, sli, ns.linha_id ?? null);
                  if (mv) { next.subcolecoes[subAtiva] = mv.sub; subNext = mv.sub; lf = mv.li; sf = mv.sli; }
                }
                // Variantes COMPARTILHADAS por nome de tecido (Fase B, set/2026): SÓ quando agrupado por
                // nome. ADICIONAR uma cor num card replica o CONJUNTO (com grade 0) nos outros cards do
                // MESMO nome de tecido na subcoleção ativa. Peças ficam por card. O slot que MUDOU DE nome
                // de tecido (trocou o artigo do Tecido 1) não replica (o nome novo é outro grupo).
                // F1 (dono 06/nov): REMOVER/OCULTAR uma cor vale SÓ no card (não replica), e a réplica NUNCA
                // entra em VAGA VAZIA (slot sem modelo_id) — ver `replicarAdicaoNosSlots`.
                if (groupByNome) {
                  replicarAdicaoNosSlots(subNext.linhas, subNext.linhas[lf].slots[sf], slot, ns, tecidoNomeDoSlot);
                }
                patch(next);
              }}
              open={!recolhidos.has(chave)} onToggleOpen={() => toggleRecolhido(chave)}
              fornecCom={slotFornec(slot).com} fornecTotal={slotFornec(slot).total}
              dragHandle={dragHandle}
              selected={selecao.has(chave)} onToggleSelect={() => toggleSel(chave)} />
          );
          // Arrastando um card que faz parte de uma seleção múltipla → os OUTROS cards da seleção
          // também esmaecem (o card segurado já esmaece via isDragging), pra "todos saírem juntos".
          const arrastandoSelecao = !!dragId && selecao.has(dragId) && selecao.size > 1;
          // Cartões de uma lista (arrastáveis só no modo categoria, onde soltar reatribui a categoria).
          const renderCards = (items: typeof flat, draggable: boolean) =>
            items.map(({ slot, li, sli, chave }) => {
              // esmaece os companheiros de seleção (não o próprio dragId — DraggableCard já cuida dele).
              const esmaecido = arrastandoSelecao && chave !== dragId && selecao.has(chave);
              return draggable
                ? <DraggableCard key={slot.id ?? `${li}-${sli}`} id={chave} esmaecido={esmaecido}>{(handle) => cardOf(slot, li, sli, chave, handle)}</DraggableCard>
                : <div key={slot.id ?? `${li}-${sli}`} className="w-[360px] max-md:w-[85vw] shrink-0 max-md:snap-start">{cardOf(slot, li, sli, chave)}</div>;
            });
          // Corpo de uma lane: vazio → placeholder; 2º nível ligado → sub-grupos por nome do tecido
          // (cada um uma linha horizontal, COLAPSÁVEL como as lanes); senão → cartões direto.
          const laneBody = (slots: typeof flat, draggable: boolean, laneId: string) =>
            slots.length === 0
              ? <div className="min-w-[280px] rounded-lg border border-dashed p-4 text-center text-xs italic text-muted-foreground">Arraste um card aqui, ou defina a categoria de tecido dentro do card.</div>
              : groupByNome
                ? porNome(slots).map(([nome, items]) => {
                    // chave CANÔNICA só por nome (G2/F3, SEM laneId — antes `${subAtiva}:${laneId}:nome:${nome}`
                    // descasava do seed, que só semeava `__all__`). O mesmo tecido recolhe/expande igual em
                    // qualquer lane; aceito por design (é o mesmo nome de tecido — comportamento coerente).
                    const nomeKey = `${subAtiva}:nome:${nome}`;
                    const nomeRecolhido = lanesRecolhidas.has(nomeKey);
                    const nomeMetros = items.reduce((a, { slot }) => a + (slotContaNaDemanda(slot, reprovadoSet) ? slotMetros(slot, "tecido") : 0), 0);
                    return (
                      <div key={nome}>
                        <div className="mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                          {/* nome DENTRO do botão: expandir/recolher clicando no nome também (dono ago/2026) */}
                          <button type="button" onClick={() => toggleLane(nomeKey)} title={nomeRecolhido ? "Expandir" : "Recolher"} className="flex items-center gap-1 rounded p-0.5 text-left hover:bg-muted hover:text-foreground">
                            {nomeRecolhido ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                            <span>{nome}</span>
                          </button>
                          <span className="rounded-full border px-1.5 text-[10px]">{items.length}{nomeMetros > 0 ? ` · ${fmtMetros(nomeMetros)} m` : ""}</span>
                        </div>
                        {!nomeRecolhido && <div className="flex items-start gap-3 overflow-x-auto max-md:snap-x max-md:snap-mandatory">{renderCards(items, draggable)}</div>}
                      </div>
                    );
                  })
                : renderCards(slots, draggable);
          return (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* mobile: abas Canvas · Resumo · A comprar · OCs (nada fica desktop-only) */}
              <div className="flex shrink-0 border-b md:hidden">
                {([["canvas", "Canvas"], ["resumo", "Resumo"], ["comprar", "A comprar"], ["oc", "OCs"]] as const).map(([k, lbl]) => (
                  <button key={k} type="button" onClick={() => setMobileTab(k)}
                    className={`h-11 flex-1 text-[13px] font-medium ${mobileTab === k ? "border-b-2 border-primary text-primary" : "text-muted-foreground"}`}>
                    {lbl}
                  </button>
                ))}
              </div>
            <div className="flex flex-1 overflow-hidden">
              {/* Trilho fixo — Resumo · A comprar · OC (abrem como extensão que empurra). Escondido no
                  MODO PLANO (o resumo por variante vem embutido na própria view). */}
              {!modoPlano && (
              <div className="hidden w-[46px] shrink-0 flex-col items-center gap-1.5 border-r pt-3 md:flex">
                {([
                  { k: "resumo", Icon: PanelLeft, label: "Resumo", on: resumoAberto, act: () => setResumoAberto((v) => !v) },
                  { k: "comprar", Icon: Ruler, label: "A comprar", on: drawer?.kind === "comprar", act: () => openDrawer("comprar") },
                  { k: "oc", Icon: ShoppingCart, label: "OC", on: drawer?.kind === "oc" || drawer?.kind === "ocnum", act: () => openDrawer("oc") },
                ] as const).map(({ k, Icon, label, on, act }) => (
                  <button key={k} type="button" onClick={act} title={label}
                    className={`flex flex-col items-center gap-1 rounded-md border px-1 py-2 text-[9px] font-semibold uppercase tracking-wide ${on ? "border-primary/40 bg-primary/10 text-primary" : "border-transparent text-muted-foreground hover:bg-muted"}`}>
                    <Icon className="h-4 w-4" />
                    <span className="[writing-mode:vertical-rl] rotate-180">{label}</span>
                  </button>
                ))}
              </div>
              )}
              {/* Painel Resumo (322px) — escondido no Modo Plano */}
              {!modoPlano && resumoAberto && (
                <aside className="hidden w-80 shrink-0 flex-col overflow-hidden border-r md:flex lg:w-96">
                  <div className="flex-1 overflow-y-auto p-3">
                    <ResumoPanel arvore={subArvore} colecaoArvore={arvore} colecaoId={colecaoId} slotOcMap={slotOcMap} vinculoOcMap={vinculoOcMap} vinculosDetalhe={vinculosDetalhe} capacidade={capacidadeOc} aguardandoCapacidade={situacaoPendente} enviadoCadSet={enviadoCadSet} reprovadoSet={reprovadoSet} reprovadoStatusSet={reprovadoStatusSet} catTecidoNome={catTecidoNome} onDetalhar={openDrawer} temRascunho={dirty} precoCardDe={precoCardDe} custoCardsPendente={modeloIdsDb.length > 0 && custoCardPendente} slotVisivel={slotVisivelPT} />
                  </div>
                </aside>
              )}
              {/* Drawer/subsheet (420px) — abre por "detalhar" / trilho. `md:flex` (era lg):
                  em tablet os botões do trilho acendiam e NADA abria — ação sem feedback (laudo). */}
              {!modoPlano && drawer && (
                <aside className="hidden w-[420px] shrink-0 overflow-hidden border-r md:flex">
                  <PlanTecidoDrawer state={drawer} subArvore={subArvore} colecaoArvore={arvore} situacao={situacaoRows} slotOcMap={slotOcMap} vinculoOcMap={vinculoOcMap} vinculosDetalhe={vinculosDetalhe} capacidade={capacidadeOc} aguardandoCapacidade={situacaoPendente} enviadoCadSet={enviadoCadSet} reprovadoSet={reprovadoSet} ocNumeroDe={ocNumeroDe} onClose={() => setDrawer(null)} temRascunho={dirty} />
                </aside>
              )}
              {/* mobile: painéis full-width das abas (reusam os MESMOS componentes do desktop) */}
              <div className={`flex-1 overflow-y-auto p-3 md:hidden ${mobileTab === "resumo" ? "" : "hidden"}`}>
                <ResumoPanel arvore={subArvore} colecaoArvore={arvore} colecaoId={colecaoId} slotOcMap={slotOcMap} vinculoOcMap={vinculoOcMap} vinculosDetalhe={vinculosDetalhe} capacidade={capacidadeOc} aguardandoCapacidade={situacaoPendente} enviadoCadSet={enviadoCadSet} reprovadoSet={reprovadoSet} reprovadoStatusSet={reprovadoStatusSet} catTecidoNome={catTecidoNome} onDetalhar={detalharMobile} temRascunho={dirty} precoCardDe={precoCardDe} custoCardsPendente={modeloIdsDb.length > 0 && custoCardPendente} slotVisivel={slotVisivelPT} />
              </div>
              {(mobileTab === "comprar" || mobileTab === "oc") && (
                <div className="flex-1 overflow-hidden md:hidden">
                  <PlanTecidoDrawer
                    state={drawer && (mobileTab === "comprar" ? drawer.kind === "comprar" : drawer.kind !== "comprar") ? drawer : { kind: mobileTab === "comprar" ? "comprar" : "oc", arg: null }}
                    subArvore={subArvore} colecaoArvore={arvore} situacao={situacaoRows} slotOcMap={slotOcMap} vinculoOcMap={vinculoOcMap} vinculosDetalhe={vinculosDetalhe} capacidade={capacidadeOc} aguardandoCapacidade={situacaoPendente} enviadoCadSet={enviadoCadSet} reprovadoSet={reprovadoSet} ocNumeroDe={ocNumeroDe}
                    onClose={() => setMobileTab("canvas")} temRascunho={dirty} />
                </div>
              )}
              <main
                ref={colabScopeRef}
                className={`flex-1 overflow-y-auto p-3 ${mobileTab !== "canvas" ? "max-md:hidden" : ""}`}
                onFocusCapture={(e) => {
                  const scope = colabScopeRef.current;
                  setCampoFocadoColab(scope ? pathDoElemento(e.target as HTMLElement, scope) : null);
                }}
                onBlurCapture={() => setCampoFocadoColab(null)}
              >
                <ColabPresenceOverlay presentes={presentes} scopeRef={colabScopeRef} />
                <CursoresDoRegistro tela="plan-tecido" registroId={colecaoId} scopeRef={colabScopeRef} />
                {/* Toolbar de filtros FIXO (sticky) ao rolar o canvas — dono, nov/2026. É filho DIRETO deste
                    <main overflow-y-auto> (o scroll container), então `sticky` puro basta. `-top-3` (não top-0): o sticky mede
                    a partir da área de CONTEÚDO do scroller, então o `p-3` do main deixaria uma faixa de 12px acima dele. `-mx-3 -mt-3 px-3 pt-3`
                    cancelam o p-3 do main (o fundo cobre a largura toda e gruda rente ao topo); `bg-background` impede a
                    lista de aparecer por trás; z-20 acima dos cards, abaixo dos popovers/modais (portais z-50). */}
                <div className="sticky -top-3 z-20 -mx-3 -mt-3 mb-3 flex flex-wrap items-center gap-2 border-b bg-background px-3 pb-2 pt-3">
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {/* dupla régua explicada: a etapa 2 conta MODELOS reais; o canvas conta ITENS
                        (modelos + vagas do OTB) — sem o rótulo, "58" virava "93" sem explicação (laudo). */}
                    {(() => { const reais = flat.filter((f) => f.slot.modelo_id).length; const vagas = flat.length - reais; const total = flat.length + nVagasVazias;
                      // F8: as vagas vazias PURAS saíram do canvas para o "+"; entram no total e num termo próprio
                      // ("N disponíveis") para o número bater com o que a pessoa vê (canvas + "+").
                      return vagas > 0 || nVagasVazias > 0 ? <span className="hidden text-[11px] text-muted-foreground lg:inline">{total} itens = {reais} modelos{vagas > 0 ? ` + ${vagas} vagas` : ""}{nVagasVazias > 0 ? ` + ${nVagasVazias} disponíveis` : ""}</span> : null; })()}
                    {/* Dois níveis (dono): "Seções" = grupos de nome/categoria; "Cards" = corpos. Fundidos num menu só-ícone (mobile não estoura). */}
                    <RecolherMenu
                      todasSecoesRecolhidas={todasSecoesRecolhidas}
                      todosRecolhidos={todosRecolhidos}
                      onToggleSecoes={toggleSecoes}
                      onToggleCards={toggleTodos}
                    />
                    {/* Lupa de produto (T10): localiza por nome/REF qualquer card ou vaga da COLEÇÃO e o DESTACA — não filtra a tela.
                        Sub diferente → troca pelo caminho guardado; só solta o filtro que esconderia o card (e avisa qual). */}
                    <LupaProduto itens={itensLupa} onEscolher={(it) => { const a = it as ItemLupaArvore; focarSlot(a.chave, a.subIndex); }} />
                    {/* Filtro por categoria de tecido — entre Recolher e Agrupar (dono). Vale no modo
                        Família PURO (sem Mix aninhado) E no MODO PLANO (que agrupa por nome de tecido,
                        cada nome pertence a uma família — o filtro por família continua fazendo sentido). */}
                    {/* Painel de filtros COMPARTILHADO (shared/filters FilterButton; dropdowns "Todos"): Status (F2 D — default "Todos menos reprovado"; reprovados somem da VISTA, sem
                        apagar nada) + famílias de tecido (só nos modos em que o filtro de família faz sentido). Trocar o
                        status limpa a seleção (F2 D fix I1: ações em massa casam por chave na árvore COMPLETA). */}
                    <FilterButton
                      screen="plan-tecido-canvas"
                      filters={montarFiltrosPlanTecido({
                        status: filtroStatus,
                        onStatus: (v) => { setFiltroStatus(v); setSelecao(new Set()); },
                        linhas: linhasOpcoes,
                        semLinha: nSemLinha > 0 || filtroLinhas.has(null) ? { n: nSemLinha } : null,
                        filtroLinhas,
                        onFiltroLinhas: (n) => { setFiltroLinhas(n); setSelecao(new Set()); },
                        mostrarCategorias: (groupByCategoria && !groupByMix) || modoPlano,
                        cats,
                        catNome: (id) => catTecidoNome(id) ?? "?",
                        contagem: (id) => slotsOf(id).length,
                        temSemCategoria: flat.some((f) => !f.slot.categoria_tecido_id),
                        catFilters,
                        onCatFilters: setCatFilters,
                      })}
                    />
                    {/* Modo Plano (set/2026): view por nome de tecido (resumo + carrossel + cards). Ligar
                        força o agrupamento por nome. Fica ao lado de Agrupar (pedido do dono). */}
                    <Button size="sm" variant={modoPlano ? "default" : "outline"} aria-label="Modo Plano"
                      aria-pressed={modoPlano} className="gap-1 max-sm:aspect-square max-sm:px-0"
                      onClick={() => setModoPlano((v) => !v)}>
                      <LayoutGrid className="h-3.5 w-3.5" /><span className="max-sm:sr-only"> Modo Plano</span>
                    </Button>
                    {/* Agrupar · + Família · Editar Fam. — ESCONDIDOS no Modo Plano (agrupamento travado em
                        nome de tecido; não há lanes de família nem edição de mix pra fazer aqui). */}
                    {!modoPlano && (
                      <>
                        {/* "Família" = categoria de tecido (só rótulo de UI). Combináveis e ANINHADOS
                            (amplo→fino): Fam. de Produtos › Família (tecido) › Nome do tecido. */}
                        <AgrupamentoButton groups={[
                          { label: "Fam. de Produtos", active: groupByMix, onToggle: () => agrup.toggle("mix", !groupByMix) },
                          { label: "Família de Tecido", active: groupByCategoria, onToggle: () => setGroupByCategoria((v) => !v) },
                          { label: "Nome do tecido", active: groupByNome, onToggle: () => agrup.toggle("nome", !groupByNome) },
                        ]} />
                        {/* + Família também LIGA o agrupamento por família (a lane nova aparece na hora). */}
                        <Button size="sm" variant="outline" aria-label="Adicionar família de tecido" className="gap-1 max-sm:aspect-square max-sm:px-0" onClick={() => { setGroupByCategoria(true); setAddCatOpen(true); }}><Plus className="h-3.5 w-3.5" /><span className="max-sm:sr-only"> Família de Tecido</span></Button>
                        {/* Editar Fam. — escopo = subcoleção ativa (nome-texto casa com modelos.subcolecao). */}
                        {subNomeAtiva && (
                          <Button size="sm" variant="outline" aria-label="Editar Família de Produtos" className="gap-1 max-sm:aspect-square max-sm:px-0" onClick={() => setMixDialogOpen(true)}><Boxes className="h-3.5 w-3.5" /><span className="max-sm:sr-only"> Editar Fam.</span></Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
                {modoPlano ? (
                  <ModoPlanoView
                    // No Modo Plano o canvas normal (laneCats) não roda — então o filtro por família e o de status
                    // entram via `slotVisivel`, aplicado DENTRO da view DEPOIS de fixar li/sli (a árvore vai COMPLETA:
                    // podar aqui deslocaria o sli e o renderCard gravaria no slot errado — F2 D fix C1). Set vazio = tudo.
                    arvore={subArvore}
                    colecaoArvore={arvore}
                    reprovadoSet={reprovadoSet}
                    slotVisivel={(sl) => passaStatus(sl) && passaLinha(sl) && !vagaVaziaPura(sl) && (catFilters.size === 0 || catFilters.has(sl.categoria_tecido_id ?? null))}
                    colecaoId={colecaoId}
                    recolhidos={modoPlanoRecolhidos}
                    onToggleRecolhido={(nome) => setModoPlanoRecolhidos((prev) => { const n = new Set(prev); n.has(nome) ? n.delete(nome) : n.add(nome); return n; })}
                    renderCard={(slot, li, sli, variantesGrupoT1, onAbrirOcDialog) => cardOf(slot, li, sli, chaveSlot(slot.id, subAtiva, li, sli), undefined, variantesGrupoT1, onAbrirOcDialog)}
                    situacaoRows={situacaoRows}
                    slotOcMap={slotOcMap}
                    vinculoOcMap={vinculoOcMap}
                    focoDestaque={focoDestaque}
                    focoSeq={focoSeq}
                  />
                ) : (
                <DndContext sensors={dndSensors} collisionDetection={dndCollision} onDragStart={(e) => setDragId(String(e.active.id))} onDragCancel={() => setDragId(null)} onDragEnd={handleDragEnd}>
                  <div className="space-y-4">
                    {groupByMix ? laneMixes.map((mid) => {
                      const slots = slotsOfMix(mid);
                      // key técnica de lane — "mix" aqui é identificador interno, não texto visível.
                      const laneKey = `${subAtiva}:mix:${mid ?? "__sem__"}`;
                      const laneRecolhida = lanesRecolhidas.has(laneKey);
                      // Família ANINHADA dentro do mix: sub-lanes por categoria de tecido presentes NESTE mix.
                      const catsNoMix = groupByCategoria
                        ? [...new Set(slots.map((f) => f.slot.categoria_tecido_id).filter((c): c is string => !!c))]
                            .sort((a, b) => (catTecidoNome(a) ?? "").localeCompare(catTecidoNome(b) ?? "", "pt-BR", { sensitivity: "base" }))
                        : [];
                      const laneCatsNoMix: (string | null)[] = [...catsNoMix, ...(slots.some((f) => !f.slot.categoria_tecido_id) ? [null] : [])];
                      return (
                        <section key={mid ?? "__sem__"}>
                          {/* Header droppable (id próprio, derivado do corpo) → aceita soltar card na lane mesmo RECOLHIDA. */}
                          <DroppableLaneHeader idCorpo={`mixlane:${mid ?? "__sem__"}`}>
                            <div className="mb-1 flex items-center gap-2">
                              <button type="button" onClick={() => toggleLane(laneKey)} title={laneRecolhida ? "Expandir" : "Recolher"} className="flex items-center gap-2 rounded p-0.5 text-left text-muted-foreground hover:bg-muted hover:text-foreground">
                                {laneRecolhida ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                <span className={`text-sm font-semibold ${mid ? "text-foreground" : "text-muted-foreground"}`}>{mid ? (mixNomeDe(mid) ?? "Família de produtos") : "Sem família de produtos"}</span>
                              </button>
                              <span className="rounded-full border px-2 text-[11px] text-muted-foreground">{slots.length} card(s)</span>
                            </div>
                          </DroppableLaneHeader>
                          {!laneRecolhida && (
                            groupByCategoria ? (
                              // Mix › Família: sub-lanes de família (droppable de família) dentro do mix.
                              <div className="ml-5 space-y-3 border-l pl-3">
                                {laneCatsNoMix.map((cid) => {
                                  const fam = slots.filter((f) => (f.slot.categoria_tecido_id ?? null) === cid);
                                  const famKey = `${subAtiva}:mix:${mid ?? "__sem__"}:fam:${cid ?? "__sem__"}`;
                                  const famRecolhida = lanesRecolhidas.has(famKey);
                                  return (
                                    <section key={cid ?? "__sem__"}>
                                      {/* Header droppable da família aninhada (id próprio, derivado do corpo). */}
                                      <DroppableLaneHeader idCorpo={`lane:${cid ?? "__sem__"}`}>
                                        <div className="mb-1 flex items-center gap-2">
                                          <button type="button" onClick={() => toggleLane(famKey)} className="flex items-center gap-2 rounded p-0.5 text-left text-muted-foreground hover:bg-muted hover:text-foreground">
                                            {famRecolhida ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                            <span className={`text-[13px] font-semibold ${cid ? "text-foreground" : "text-muted-foreground"}`}>{cid ? (catTecidoNome(cid) ?? "?") : "Sem família de tecido"}</span>
                                          </button>
                                          <span className="rounded-full border px-2 text-[11px] text-muted-foreground">{fam.length}</span>
                                        </div>
                                      </DroppableLaneHeader>
                                      {!famRecolhida && (
                                        <DroppableLane id={`lane:${cid ?? "__sem__"}`} vertical={groupByNome}>
                                          {laneBody(fam, true, `mix:${mid ?? "__sem__"}:fam:${cid ?? "__sem__"}`)}
                                        </DroppableLane>
                                      )}
                                    </section>
                                  );
                                })}
                              </div>
                            ) : (
                              <DroppableLane id={`mixlane:${mid ?? "__sem__"}`} vertical={groupByNome}>
                                {laneBody(slots, true, `mix:${mid ?? "__sem__"}`)}
                              </DroppableLane>
                            )
                          )}
                        </section>
                      );
                    }) : groupByCategoria ? laneCats.map((cid) => {
                      const slots = slotsOf(cid);
                      const laneKey = `${subAtiva}:${cid ?? "__sem__"}`;
                      const laneRecolhida = lanesRecolhidas.has(laneKey);
                      const laneMetros = slots.reduce((a, { slot }) => a + (slotContaNaDemanda(slot, reprovadoSet) ? slotMetros(slot, "tecido") : 0), 0);
                      return (
                        <section key={cid ?? "__sem__"}>
                          {/* Header droppable (id próprio, derivado do corpo) → aceita soltar card na lane mesmo RECOLHIDA. */}
                          <DroppableLaneHeader idCorpo={`lane:${cid ?? "__sem__"}`}>
                            <div className="mb-1 flex items-center gap-2">
                              {/* nome DENTRO do botão: expandir/recolher clicando no nome também (dono ago/2026) */}
                              <button type="button" onClick={() => toggleLane(laneKey)} title={laneRecolhida ? "Expandir" : "Recolher"} className="flex items-center gap-2 rounded p-0.5 text-left text-muted-foreground hover:bg-muted hover:text-foreground">
                                {laneRecolhida ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                <span className={`text-sm font-semibold ${cid ? "text-foreground" : "text-muted-foreground"}`}>{cid ? (catTecidoNome(cid) ?? "?") : "Sem família de tecido"}</span>
                              </button>
                              <span className="rounded-full border px-2 text-[11px] text-muted-foreground">{slots.length} modelo(s){laneMetros > 0 ? ` · ${fmtMetros(laneMetros)} m` : ""}</span>
                              {cid && <button type="button" className="ml-1 rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" title="Remover categoria" onClick={() => removeCategoria(cid)}><X className="h-3.5 w-3.5" /></button>}
                            </div>
                          </DroppableLaneHeader>
                          {!laneRecolhida && (
                            <DroppableLane id={`lane:${cid ?? "__sem__"}`} vertical={groupByNome}>
                              {laneBody(slots, true, cid ?? "__sem__")}
                            </DroppableLane>
                          )}
                        </section>
                      );
                    }) : (
                      // "Categoria de tecido" desligado: bloco único (sem lane/drag); 2º nível por nome
                      // continua valendo se ligado.
                      <section>
                        <div className={groupByNome ? "flex flex-col gap-3" : "flex items-start gap-3 overflow-x-auto max-md:snap-x max-md:snap-mandatory"}>
                          {laneBody(flat, false, "__all__")}
                        </div>
                      </section>
                    )}
                  </div>
                  <DragOverlay dropAnimation={null}>
                    {dragId ? (() => {
                      const emMassa = selecao.has(dragId) && selecao.size > 1;
                      return (
                        <div className="relative w-[300px]">
                          {/* Sensação de "monte": 2 cards fantasma empilhados atrás quando arrasta vários. */}
                          {emMassa && (
                            <>
                              <div aria-hidden className="absolute inset-0 translate-x-2 translate-y-2 rotate-3 rounded-lg border-2 border-primary/50 bg-card shadow" />
                              <div aria-hidden className="absolute inset-0 translate-x-1 translate-y-1 rotate-1 rounded-lg border-2 border-primary/70 bg-card shadow" />
                            </>
                          )}
                          <div className="relative rounded-lg border-2 border-primary bg-card px-3 py-2 text-sm font-semibold shadow-lg">
                            {nomeDoChave(dragId) ?? "Modelo"}
                            {emMassa && (
                              <span className="absolute -right-2 -top-2 flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground shadow">
                                {selecao.size}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })() : null}
                  </DragOverlay>
                </DndContext>
                )}
                {/* F8: vagas vazias PURAS da subcoleção viram UM "+" ("Disponíveis para criar N vaga(s)"),
                    no lugar de N cards de abas vazios idênticos (ruído). Fica EMBAIXO do canvas, padronizado
                    com Produto Acabado/Importado. Clicar materializa UMA dessas vagas (herda só coleção+subcoleção). */}
                {nVagasVazias > 0 && (
                  <section className="mt-4">
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="text-sm font-semibold text-muted-foreground">Disponíveis para criar</span>
                      <span className="rounded-full border px-2 text-[11px] text-muted-foreground">{nVagasVazias} vaga(s)</span>
                    </div>
                    <div className="flex items-start gap-3 overflow-x-auto pb-2 max-md:snap-x max-md:snap-mandatory">
                      <button
                        type="button"
                        disabled={criandoCards}
                        onClick={() => { const alvo = vagasVaziasFlat[0]; if (alvo) void criarUmaVagaVazia(alvo.slot, sub.subcolecao_id ?? null); }}
                        title="Criar um novo card nesta subcoleção"
                        className="flex h-24 w-[360px] max-md:w-[85vw] shrink-0 max-md:snap-start flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-muted-foreground transition-colors hover:border-primary hover:bg-primary/5 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Plus className="h-5 w-5" />
                        <span className="text-xs font-medium">Novo card</span>
                        <span className="text-[11px] text-muted-foreground">de {nVagasVazias} vaga{nVagasVazias === 1 ? "" : "s"}</span>
                      </button>
                    </div>
                  </section>
                )}
              </main>
            </div>
            </div>
          );
        })() : null}

        {/* "Fazer pedido" da COLEÇÃO INTEIRA saiu do rodapé (decisão do dono, G5): pedido passa a
            ser SEMPRE por seleção, via o botão na barra de seleção múltipla (selecionar cards →
            "Fazer pedido"). Único caminho agora; `handleAbrirPrevia`/`previaLoading` (que só esse
            botão usava) foram removidos junto. */}
        <div className="shrink-0 border-t bg-background p-3 flex items-center gap-2">
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={() => (view === "canvas" ? irParaSubcolecoesGuarded() : requestClose())}>
            <ArrowLeft className="mr-1 h-4 w-4" />
            {view === "canvas" ? "Subcoleções" : "Voltar"}
          </Button>
          <Button className="ml-auto" disabled={!dirty || salvarMut.isPending} onClick={() => salvarMut.mutate()}>
            {dirty ? "Salvar" : "Salvo"}
          </Button>
        </div>

        <UnsavedChangesGuard
          confirm={confirm}
          message="Há alterações não salvas no planejamento de tecido."
        />

        {/* Dialog: adicionar categoria (lane) à subcoleção ativa */}
        <Dialog open={addCatOpen} onOpenChange={setAddCatOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>Adicionar família</DialogTitle></DialogHeader>
            <div className="grid grid-cols-2 gap-2">
              {/* FIX G3-B (diálogo barra recriar): antes FILTRAVA fora as já-adicionadas — se a lane
                  ficasse escondida (groupByCategoria desligado ao reabrir), a família parecia não
                  existir e "não deixava criar". Agora MOSTRA todas, desabilitando as já-presentes
                  com indicação — o usuário entende que ela já existe (mesmo se a lane não estiver
                  visível) em vez de achar que pode recriá-la. */}
              {catTecidoNomes.map((c) => {
                const jaAdicionada = (subAtual?.categorias_tecido ?? []).includes(c.id);
                return (
                  <Button
                    key={c.id}
                    variant="outline"
                    size="sm"
                    className="justify-start"
                    disabled={jaAdicionada}
                    title={jaAdicionada ? "Já adicionada a esta subcoleção" : undefined}
                    onClick={() => addCategoria(c.id)}
                  >
                    {c.nome}{jaAdicionada ? " — já adicionada" : ""}
                  </Button>
                );
              })}
              {catTecidoNomes.length === 0 && (
                <div className="col-span-2 text-xs text-muted-foreground">Nenhuma categoria de tecido cadastrada.</div>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Editar Mix — escopo = subcoleção ativa (nome-texto casa com modelos.subcolecao). */}
        {mixDialogOpen && subNomeAtiva && (
          <EditarMixDialog
            colecaoId={colecaoId}
            colecaoNome={colecao?.nome ?? "Coleção"}
            subcolecao={subNomeAtiva}
            breadcrumbBase={["Criação", "Plan. Tecido"]}
            onClose={() => setMixDialogOpen(false)}
            vagas={(subAtual?.linhas ?? []).flatMap((l) =>
              l.slots.filter((sl) => !sl.modelo_id && sl.id).map((sl) => ({
                slotId: sl.id!,
                nome: sl.nome ?? null,
                ref: sl.ref ?? null,
                mixId: sl.mix_id ?? null,
                catTecidoNome: sl.categoria_tecido_id ? (catTecidoNome(sl.categoria_tecido_id) ?? null) : null,
                tecidoNome: (() => { const a = tecido1Do(sl.materiais)?.artigo_id; return a ? (artigoMap.get(a)?.nome ?? null) : null; })(),
              }))
            )}
            onMoverVagas={(slotIds, mixId) => { void aplicarMixEmSlots(slotIds, mixId); }}
          />
        )}

        {/* Dialog: mover a seleção para uma família (ou remover) */}
        <Dialog open={mixMassaOpen} onOpenChange={setMixMassaOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>Mover {selecao.size} card(s) para uma família</DialogTitle></DialogHeader>
            <div className="flex flex-col gap-1.5">
              {mixesSub.length === 0 ? (
                <div className="rounded-md border border-dashed bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                  Nenhuma família nesta subcoleção. Crie uma em <strong>Editar Fam.</strong>.
                </div>
              ) : (
                mixesSub.map((mx) => (
                  <Button key={mx.id} variant="outline" size="sm" className="justify-start gap-2" onClick={() => aplicarMixEmMassa(mx.id)}><Boxes className="h-3.5 w-3.5" /> {mx.nome}</Button>
                ))
              )}
              <Button variant="ghost" size="sm" className="justify-start text-muted-foreground" onClick={() => aplicarMixEmMassa(null)}>Remover da família</Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Dialog: aplicar categoria aos selecionados */}
        <Dialog open={aplicarCatOpen} onOpenChange={setAplicarCatOpen}>
          <DialogContent className="max-w-sm">
            <DialogHeader><DialogTitle>Aplicar categoria a {selecao.size} modelo(s)</DialogTitle></DialogHeader>
            <div className="flex flex-col gap-1.5">
              {(subAtual?.categorias_tecido ?? []).map((cid) => (
                <Button key={cid} variant="outline" size="sm" className="justify-start gap-2" onClick={() => aplicarCategoriaEmMassa(cid)}><Tag className="h-3.5 w-3.5" /> {catTecidoNome(cid) ?? "?"}</Button>
              ))}
              <Button variant="ghost" size="sm" className="justify-start text-muted-foreground" onClick={() => aplicarCategoriaEmMassa(null)}>Sem família de tecido</Button>
              {catTecidoNomes.filter((c) => !(subAtual?.categorias_tecido ?? []).includes(c.id)).length > 0 && (
                <div className="mt-1 border-t pt-2">
                  <div className="mb-1 text-[11px] uppercase tracking-wide text-muted-foreground">Nova categoria</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {catTecidoNomes.filter((c) => !(subAtual?.categorias_tecido ?? []).includes(c.id)).map((c) => (
                      <Button key={c.id} variant="ghost" size="sm" className="justify-start text-primary" onClick={() => aplicarCategoriaEmMassa(c.id)}><Plus className="mr-1 h-3 w-3" />{c.nome}</Button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Mini-form: aplicar tecido/forro em massa (respeita a paleta) */}
        <AlertDialog open={!!formTipo} onOpenChange={(o) => { if (!o) setFormTipo(null); }}>
          {formTipo && (
            <FormAplicarTecido
              nSelecionados={selecao.size}
              tipo={formTipo}
              paleta={paleta}
              lossPadrao={lossPadrao}
              onConfirmar={aplicarTecidoEmMassa}
              onCancelar={() => setFormTipo(null)}
            />
          )}
        </AlertDialog>


        {/* Replicar card(s) → dialog de (coleção, subcoleção) destino. Monta só quando há payload
            (nasce limpo). A RPC replica materializando + versionando + ocupando vagas no destino. */}
        {replicarPayload && (
          <ReplicarCardsDialog
            open={!!replicarPayload}
            onOpenChange={(o) => { if (!o && !replicando) setReplicarPayload(null); }}
            nEleg={replicarPayload.modeloIds.length}
            nIgnorados={replicarPayload.nIgnorados}
            modeloIds={replicarPayload.modeloIds}
            colecaoAtualId={colecaoId}
            replicando={replicando}
            onConfirmar={confirmarReplicar}
          />
        )}

        {/* G6: confirma "Criar cards" da seleção — avisa quantos serão pulados (já materializados)
            e quantos ficam de fora por falta de dados (nem entram nos elegíveis nem nos pulados). */}
        <AlertDialog open={!!criarCardsConfirm} onOpenChange={(o) => { if (!o) setCriarCardsConfirm(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Criar {criarCardsConfirm?.elegiveis.length ?? 0} card(s) no Planejamento?</AlertDialogTitle>
              <AlertDialogDescription>
                {(criarCardsConfirm?.pulados.length ?? 0) > 0 &&
                  <>{criarCardsConfirm?.pulados.length} já criado(s) serão pulados: {criarCardsConfirm?.pulados.join(", ")}. </>}
                {(criarCardsConfirm?.semDados ?? 0) > 0 &&
                  <>{criarCardsConfirm?.semDados} card{(criarCardsConfirm?.semDados ?? 0) > 1 ? "s" : ""} sem dados
                  {" "}(nome, categoria ou tecido) ficará{(criarCardsConfirm?.semDados ?? 0) > 1 ? "ão" : ""} de fora. </>}
                {(criarCardsConfirm?.pulados.length ?? 0) === 0 && (criarCardsConfirm?.semDados ?? 0) === 0 &&
                  "Todos os selecionados serão criados."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction disabled={(criarCardsConfirm?.elegiveis.length ?? 0) === 0} onClick={() => void confirmarCriarCards()}>
                Criar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* G5: confirma "Fazer pedido" da seleção quando há cards já comprados — NÃO bloqueia,
            só avisa que eles ficam fora deste pedido. */}
        <AlertDialog open={!!pedidoSelecaoConfirm} onOpenChange={(o) => { if (!o) setPedidoSelecaoConfirm(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Alguns já foram comprados</AlertDialogTitle>
              <AlertDialogDescription>
                {pedidoSelecaoConfirm?.comprados.length} já comprado(s) ficam FORA deste pedido: {pedidoSelecaoConfirm?.comprados.join(", ")}.
                O pedido sai só dos demais ({pedidoSelecaoConfirm?.compraveis.length}).
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={() => void prosseguirPedidoSelecao(pedidoSelecaoConfirm?.compraveis ?? [])}>
                Continuar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Fazer pedido — wizard paginado (1 página por OC, respeita fornecedores). `slotIdsPedido`
            != null = pedido POR SELEÇÃO (G5): o wizard grava o carrinho (plan_tecido_slot_oc) só
            desses slots; null = rodapé da coleção inteira (comportamento de sempre, sem vínculo). */}
        {previaOpen && previaData && (
          <FazerPedidoWizard
            previa={previaData}
            colecaoId={colecaoId}
            slotIds={slotIdsPedido ?? undefined}
            onClose={() => { setPreviaOpen(false); setSlotIdsPedido(null); }}
          />
        )}

        {/* "Tiraria todas as cores" (E1 T9): o card TINHA cor com peças e o Salvar deixa o Tecido 1 dele sem nenhuma (todas a 0 / "x"). A pergunta vem
            ANTES do Salvar — nada foi gravado; Cancelar volta para a edição, "Salvar mesmo assim" grava o plano e tira as cores do card. */}
        <AlertDialog open={!!sobrescritaPendentes} onOpenChange={(o) => { if (!o) cancelarEsvaziar(); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Tirar todas as cores do card?</AlertDialogTitle>
              <AlertDialogDescription>
                Salvar deixaria{" "}
                {(sobrescritaPendentes?.length ?? 0) === 1
                  ? <b>{sobrescritaPendentes?.[0]?.nome}</b>
                  : <><b>{sobrescritaPendentes?.length}</b> modelo(s) ({sobrescritaPendentes?.map((p) => p.nome).join(", ")})</>}{" "}
                sem nenhuma cor com peças: as cores e a grade já cadastradas no card sairiam dele. Nada foi salvo ainda — Cancelar volta para a edição.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={confirmarEsvaziar}>Salvar mesmo assim</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* E1 delta da SOBRA (§13.3): o diálogo ÚNICO por Salvar (e por "Criar card(s)") com todas as cores cujo total não se encaixa na proporção — foto, nome, SKU, proporção, total editável, grade e a mensagem.
            Confirmar grava (ou segue a criação); Cancelar não grava nada. `pendente` trava os botões enquanto o Salvar está em voo. */}
        <ConfirmarSobraDialog itens={sobraDialogo?.itens ?? null} onConfirmar={confirmarSobra} onCancelar={cancelarSobra} pendente={salvarMut.isPending} />
      </SheetContent>
    </Sheet>
  );
}
