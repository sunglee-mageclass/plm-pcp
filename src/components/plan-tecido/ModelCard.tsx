import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { mensagemErro } from "@/lib/erro-mensagem";
import type { PtSlot, PtMaterial, PtVariante } from "@/lib/plan-tecido/types";
import { ChevronRight, GripVertical, Link2, Lock, Plus, ShoppingCart, MoreHorizontal, Eraser, Store, AlertTriangle, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { OcHoverResumo } from "./OcHoverResumo";
import type { SituacaoOcRow } from "@/lib/plan-tecido/useSituacaoOcs";
import type { DragHandle } from "./dnd";
import { necessidadePorTecido, fmtMetros, tecido1Do } from "@/lib/plan-tecido/calc";
import { comProporcao } from "@/lib/plan-tecido/grade-cor";
import { ehTecido1 } from "@/lib/plan-tecido/atendimento";
import { motivoTravado, rotuloTravado } from "@/lib/plan-tecido/salvar-cards";
import { textoGradeLacrada, type Lacre } from "@/lib/lacrado";
import { DICA_EXCLUIR_CARD_LACRADO, ehRecusaExcluirCardLacrado } from "@/lib/lacrado-telas";
import { aoRecusarCardComOc, ehRecusaCardComOc, portaoConferenciaOc, textoCardComOc } from "@/lib/lacrado-excluir";
import type { CardsComOc } from "@/hooks/useCardsComOc";
import { InfoHover } from "@/components/shared/InfoHover";
import { varKey } from "@/lib/plan-tecido/calc";
import { temDistribuicao, totaisDaDistribuicao, type Distribuicao } from "@/lib/distribuicao-produto";
import type { CorDist } from "./DistribuicaoTabelas";
import type { FonteDistribuicao, ResultadoDistribuicao } from "./DistribuirPorLojaDialog";
import { vagaComMateriaisDeCardQueSaiu, limparMateriaisDaVaga } from "@/lib/plan-tecido/engine";
import type { PresencaColab } from "@/hooks/useColabRegistro";
import { fmtInt } from "@/lib/format";
import { ehOrigemComprada, rotuloOrigem } from "@/lib/origem";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { onClickSemSelecao, onKeyToggle } from "@/lib/selecao-texto";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { MaterialBlock, type EstadoCorUi } from "./MaterialBlock";
import { GradeSection } from "./GradeSection";
import { CustoSection } from "./CustoSection";
import type { CustoCardDetalhe } from "@/lib/plan-tecido/preco-vaga";
import type { PrecoInfo } from "@/lib/preco";
import { ModeloThumb } from "./ModeloThumb";
import { fontesDaVaga } from "@/lib/foto-principal";
import { SlotOcHint } from "./SlotOcHint";
import { OcRoloCombobox } from "./OcRoloCombobox";
import { ReferenciaDialog } from "./ReferenciaDialog";
import { VarianteSwatch } from "@/components/shared/VarianteSwatch";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { MoverEtapaMenu } from "@/components/shared/MoverEtapaMenu";
import { useSeloMoverLote } from "@/hooks/useSeloMover";
import { lerKanbanAutoConfig, type KanbanAutoConfig, type ModeloKanban } from "@/lib/kanban-auto";
import { modeloKanbanDoEmbed } from "@/lib/kanban-card-selo";
import { ehReprovadoStatus } from "@/lib/reprovado";
import { useReadOnly } from "@/components/RequirePermission";
import { DistribuirPorLojaDialog } from "./DistribuirPorLojaDialog";
import { SeloIntegracao } from "@/components/integracao/SeloIntegracao";
import { useIntegracaoEstado } from "@/hooks/useIntegracaoEstado";
import { TEXTO_PRECO_TRAVADO, TEXTO_SKU_TRAVADO, colunasTravadas, textoExcluirTravado } from "@/lib/integracao/trava";
import { TamanhoEmToggle } from "@/components/shared/TamanhoEmToggle";
import { tipoEfetivo } from "@/lib/tamanho-exibicao";
import { lossInicial } from "@/lib/loss-qtd";

// loss-geral T9: `lossPadrao` = % Loss padrão da loja (o Plan. Tecido lê UMA vez e passa ao card): o material NOVO nasce com ele; ausente (carregando/erro/loja sem padrão) = 0.
export function novoMaterial(existentes: PtMaterial[], tipo: "tecido" | "forro", lossPadrao?: number): PtMaterial {
  // numero = MAX(numero do mesmo tipo) + 1 — NUNCA por CONTAGEM. O material vindo do BOM (partição
  // por artigo real em PlanTecidoSheet.modelosReais) pode chegar com numero NÃO-contíguo por tipo
  // (ex.: dois blocos do MESMO forro colapsam num material só que herda o numero do 1º bloco na
  // ordem do PostgREST — pode ser 2, sem que exista forro#1). Contagem+1 recalculava um numero já
  // existente → colisão em uq_plan_mat (slot_id,tipo,numero) → 23505 "valor duplicado" ao Salvar/
  // Aplicar ao modelo (regressão ago/2026 — o renumMateriais anterior só cobria remover-e-readicionar,
  // NÃO o load-com-buraco). max+1 é seguro para qualquer configuração de numero (contígua ou com buraco).
  const maxNum = existentes.reduce((mx, m) => (m.tipo === tipo ? Math.max(mx, Number(m.numero) || 0) : mx), 0);
  const numero = maxNum + 1;
  return { artigo_id: null, tipo, numero, consumo: 0, loss_percent: lossInicial(lossPadrao), ordem: existentes.length, variantes: [] };
}

// Renumera `numero` 1..n POR TIPO (tecido/forro), preservando a ordem relativa — mesmo padrão já
// usado p/ variantes (MaterialBlock.tsx `renum`, ordem 1..n em uq_plan_var). Mantém os numeros
// contíguos ao remover um material do meio (complementa o max+1 do novoMaterial acima; ambos
// protegem uq_plan_mat (slot_id,tipo,numero) do 23505 "valor duplicado").
function renumMateriais(materiais: PtMaterial[]): PtMaterial[] {
  const porTipo: Partial<Record<PtMaterial["tipo"], number>> = {};
  return materiais.map((m) => {
    const n = (porTipo[m.tipo] = (porTipo[m.tipo] ?? 0) + 1);
    return m.numero === n ? m : { ...m, numero: n };
  });
}

// ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Distribuir por loja — ADAPTADOR (T2): o DistribuirPorLojaDialog é agnóstico à fonte. Aqui o Plan. Tecido monta a
// FONTE a partir do slot (t1.variantes→CorDist, slot.proporcoes/linha_id/…) e, no Salvar, reconstrói o PtSlot EXATAMENTE
// como antes. Tudo que o dialog calcula (base, manuais, totais, base-auto, só-leitura, colab) continua lá dentro.

/** "Marrom" + "Canela" a partir da variante (a cor planejada guarda "Cor - Apelido" no label). */
function partesCor(v: PtVariante): { cor: string; apelido: string | null } {
  const cor = v.cor_nome || v.label || "—";
  const apelido = v.label && v.cor_nome && v.label.startsWith(`${v.cor_nome} - `) ? v.label.slice(v.cor_nome.length + 3) : null;
  return { cor, apelido: apelido || null };
}

/** T6 fix1 · m9: rótulo completo (cor + apelido) da variante — a confirmação de zerar não pode mostrar só a
 *  cor base quando há apelido (2 cores "Marrom" de apelidos diferentes ficariam indistinguíveis no aviso). */
const rotuloCor = (v: PtVariante): string => {
  const { cor, apelido } = partesCor(v);
  return apelido ? `${cor} · ${apelido}` : cor;
};

/** Monta a FONTE abstrata do dialog a partir do slot do Plan. Tecido (Tecido 1 = fonte das cores). As variantes ocultas
 *  (POR SLOT) ficam de fora, igual a antes. `chave` = `slot.id ?? slot.modelo_id ?? "x"` (os paths de presença). */
function fonteDoSlot(slot: PtSlot, tamanhosGrade: string[]): FonteDistribuicao {
  const t1 = slot.materiais.find(ehTecido1);
  // `cores` (a TABELA) é só o não-oculto (igual a antes); `distInicial`/`rotulos` cobrem TODAS as variantes do Tecido 1
  // — assim uma variante OCULTA com distribuição salva é normalizada pela proporção junto das visíveis e preservada no
  // Salvar, byte a byte como o `montar()` antigo (que iterava `t1.variantes` inteiro).
  const todas = t1?.variantes ?? [];
  const cores: CorDist[] = todas.filter((v) => !v.oculta).map((v) => {
    const { cor, apelido } = partesCor(v);
    return { key: varKey(v), cor, apelido, swatch: v.cor_nome ?? v.label ?? null, pcCard: Number(v.grade_total) || 0 };
  });
  const distInicial: Record<string, Distribuicao> = {};
  const rotulos: Record<string, string> = {};
  for (const v of todas) {
    const k = varKey(v);
    if (v.distribuicao) distInicial[k] = v.distribuicao;
    rotulos[k] = rotuloCor(v);
  }
  return {
    chave: slot.id ?? slot.modelo_id ?? "x",
    nome: slot.nome ?? null,
    ref: slot.ref ?? null,
    thumbPath: slot.thumb_path ?? fontesDaVaga(slot, null),
    tecido1Nome: t1?.artigo_nome ?? null,
    cores,
    distInicial,
    rotulos,
    proporcoes: slot.proporcoes,
    tamanhoTipo: slot.tamanho_tipo,
    tamanhosGrade,
    linhaId: slot.linha_id ?? null,
  };
}

/** Reconstrói o PtSlot a partir do resultado do dialog (PR5/R10: só o Tecido 1 do rascunho e a proporção, se mudou).
 *  É o INVERSO do `fonteDoSlot` — mantém o comportamento byte-a-byte do Salvar antigo (que ficava dentro do dialog).
 *  E1 (rodada 1, I2): o dialog é a 2ª via de mudar a proporção do card (linha "Proporção por tamanho"); as cores distribuídas já acompanham pela
 *  normalização da distribuição, e as NÃO distribuídas do Tecido 1 passam por `comProporcao` (a mesma da `GradeSection`: refaz os tamanhos pela
 *  conta única; proporção com os mesmos pesos não refaz nada). `tamanhos` = a grade da loja. Exportada para o teste. */
export function aplicarDistribuicaoNoSlot(slot: PtSlot, { distPorCor, proporcoes, propMudou }: ResultadoDistribuicao, tamanhos: string[]): PtSlot {
  const materiais = slot.materiais.map((m) => {
    if (!ehTecido1(m)) return m;
    return {
      ...m,
      variantes: m.variantes.map((v) => {
        const k = varKey(v);
        if (!(k in distPorCor)) return v;
        const d = distPorCor[k];
        if (temDistribuicao(d)) {
          const tot = totaisDaDistribuicao(d);
          return { ...v, distribuicao: d, grades: tot.grades, grade_total: tot.total };
        }
        if (temDistribuicao(v.distribuicao)) return { ...v, distribuicao: {}, grades: {}, grade_total: 0 }; // tinha e perdeu todas as linhas → 0 (R10)
        return v;
      }),
    };
  });
  const proporcaoNova = { ...(slot.proporcoes ?? {}), ...proporcoes };
  if (!propMudou) return { ...slot, materiais };
  // o "antes" da comparação é a proporção que o card tinha ao abrir o dialog (`slot.proporcoes`): só refaz se os pesos da conta mudaram
  return comProporcao({ ...slot, proporcoes: slot.proporcoes, materiais }, proporcaoNova, tamanhos);
}

/** F4a T6 — o que o Sheet entrega ao card p/ montar o selo do kanban + "Mover para…" na vaga COM card (config e condições
 *  em LOTE, carregadas 1× por coleção; o card não busca nada). */
export type KanbanDoCard = {
  cfg: KanbanAutoConfig;
  /** modelo_id → condições da loja (`avaliar_condicoes_kanban`, em lote). */
  condMap: Record<string, Record<string, boolean>>;
  /** modelo_id → `ModeloKanban` (memo estável por `modelosDb`). */
  modelos: Record<string, ModeloKanban>;
  /** config da loja carregada E (se há card no kanban) condições em lote carregadas. */
  prontas: boolean;
  carregando: "carregando" | "erro" | false;
  tenantId?: string | null;
  /** Há alteração não salva no plano — as regras olham o estado SALVO. */
  sujo?: boolean;
};
// Referências ESTÁVEIS: vaga sem card / uso sem Sheet roda o hook com estes vazios (nunca um `{}` novo a cada render).
const KANBAN_SEM_TELA: KanbanDoCard = { cfg: lerKanbanAutoConfig(null), condMap: {}, modelos: {}, prontas: false, carregando: false };
const COND_VAZIA: Record<string, boolean> = {};
const TITULO_CUSTO_FECHADO = "Custo fechado — reabra em Preço e Custos";
const MODELO_KANBAN_VAZIO: ModeloKanban = modeloKanbanDoEmbed(null);

export function ModelCard({
  slot,
  onChange,
  selected,
  onToggleSelect,
  colecaoId,
  subcolecaoId,
  paleta,
  tamanhos,
  ocsAplicadas,
  slotOcIds,
  vinculos,
  lancado,
  travado,
  custoFechado,
  lacre,
  reprovado,
  reprovadoContando,
  maoObraEstado,
  maoObraServico,
  precoCard,
  custoCardDetalhe,
  versao,
  origem,
  kanban,
  onEnsureSaved,
  defaultOpen,
  open: openProp,
  onToggleOpen,
  fornecCom,
  fornecTotal,
  dragHandle,
  variantesGrupoT1,
  situacaoRows,
  onAbrirOcDialog,
  distribuicaoLigada,
  presentesColab,
  onFocoDistribuicao,
  avisoSkuTamanho,
  statusEfetivo,
  onStatus,
  estadoUi,
  lossPadrao,
  cardsComOc,
}: {
  slot: PtSlot;
  onChange: (s: PtSlot) => void;
  selected?: boolean;
  onToggleSelect?: () => void;
  colecaoId?: string;
  subcolecaoId?: string | null;
  paleta?: { artigo_id: string; papel: string }[];
  tamanhos?: string[];
  ocsAplicadas?: { id: string; numero_pedido: string | null; is_rolo?: boolean; tecidos: string[]; categorias?: string[]; artigos?: string[]; fornecedor?: string | null; owned?: boolean }[];
  slotOcIds?: string[];
  vinculos?: { oc_id: string; numero_pedido: string | null; tecidos: string | null }[];
  lancado?: boolean;
  /** Modelo já enviado ao CAD (Explosão). Com `lancado` e `custoFechado` é um dos 3 motivos de TRAVA (E1 T9): o card fica SÓ LEITURA aqui, com o motivo. */
  travado?: boolean;
  /** Custo do modelo FECHADO (`custo_fechado_em`): a trava do banco recusa escrita de composição — o card fica só leitura e o vínculo de OC fica desabilitado. */
  custoFechado?: boolean;
  /** LACRADO (dez/2026): o produto está fechado. NÃO deixa o card só leitura (não é um `motivoTravado`): trava SÓ a grade — pç e tamanhos por cor, proporção, "Distribuir por loja" e as cores do
   *  Tecido 1 que têm grade. Tecido, forro, consumo, loss, preço e status seguem editáveis. Ausente/`lacrado: false` = aberto. */
  lacre?: Lacre;
  /** P-198 A: card em `reprovado` — fica na vaga com o selo "Reprovado", mas NÃO entra na necessidade da coleção
   *  nem na Demanda/Sobra das OCs (os metros do card aparecem riscados). Saindo de Reprovado volta a contar. */
  reprovado?: boolean;
  /** Reprovado JÁ enviado ao corte (fix1 M2): o selo aparece, mas os metros CONTINUAM contando (consumo físico real). */
  reprovadoContando?: boolean;
  /** Estado da MO por serviço (aprovada|pendente|reprovada|sem_servico) — READ-ONLY; undefined = sem custo/mascarado. */
  maoObraEstado?: string;
  maoObraServico?: number | null;
  /** D4: preço/custo/markup do CARD (vaga COM card; só leitura). */
  precoCard?: PrecoInfo | null;
  custoCardDetalhe?: CustoCardDetalhe | null;
  versao?: number | null;
  /** `modelos.origem` ("interno"|"revenda"|"importado") — espelho de comprado: badge + esconde controles de tecido. */
  origem?: string | null;
  /** F4a T6 — status COMPLETO do kanban da vaga COM card (selo + "Mover para…"). Ausente (vaga sem card) = sem selo:
   *  a vaga sem card não tem kanban e segue com o pendente/reprovado próprio (F2). */
  kanban?: KanbanDoCard;
  onEnsureSaved?: () => Promise<boolean>;
  defaultOpen?: boolean;
  /** Controle externo do aberto/recolhido (para "recolher/expandir todos"). Se ausente, usa estado local. */
  open?: boolean;
  onToggleOpen?: () => void;
  /** Status de fornecedor: nº de materiais com fornecedor / total (selo no header). */
  fornecCom?: number;
  fornecTotal?: number;
  /** Alça de arraste (o header vira handle do drag-n-drop entre lanes). */
  dragHandle?: DragHandle;
  /** Modo Plano: união VISUAL das variantes do Tecido 1 do grupo (nome de tecido). O bloco do
      Tecido 1 exibe as faltantes com qtd 0 (fantasma, editável — digitar promove p/ real).
      NÃO grava por exibir. undefined fora do Modo Plano (comportamento normal). */
  variantesGrupoT1?: PtVariante[];
  /** Modo Plano: as OCs do dropdown do Dev viram clicáveis (→ dialog da OC) + popover no hover
      (Cor·Pedido·Reserva·Sobra). `situacaoRows` alimenta o popover; `onAbrirOcDialog` abre o dialog. */
  situacaoRows?: SituacaoOcRow[];
  onAbrirOcDialog?: (ocId: string) => void;
  /** Distribuição por produto (módulo `distribuicao`): pç derivado, "atende a" e o botão "Distribuir por loja". */
  distribuicaoLigada?: boolean;
  /** Presença do canal do Plan. Tecido — o dialog mostra quem está neste produto (R19). */
  presentesColab?: PresencaColab[];
  /** Marcador de presença de página do dialog aberto (`dist:{slot}:aberto`) — o PlanTecidoSheet o usa como campoFocado. */
  onFocoDistribuicao?: (path: string | null) => void;
  /** "Tamanho em" (N-2 da revisão T4, mesmo aviso da T5): o modelo já tem SKU gerado E o valor foi trocado nesta edição
   *  (rascunho ≠ valor do modelo no servidor) — SKU já gerado não muda sozinho. */
  avisoSkuTamanho?: boolean;
  /** F2 C — status efetivo da VAGA (pendente/reprovado): sem card = da vaga; com card = DERIVADO do card
   *  (`statusEfetivoDaVaga`). Alimenta o controle de status no cabeçalho. */
  statusEfetivo?: "pendente" | "reprovado";
  /** F2 C — editar o status na vaga. Sem card: grava na vaga (via onChange do slot). Com card: grava no
   *  `modelos.status_planejamento` (mesmo caminho do BulkEditDialog). undefined = controle não aparece. */
  onStatus?: (s: "pendente" | "reprovado") => void;
  /** E1 delta da sobra (§13.3/§13.7): a base do servidor + os nomes de quem confirmou a sobra / colocou o total (`useNomesUsuarios` sobre todos os `*_por` da árvore, 1 consulta no Sheet) + a data no fuso da loja — as mensagens
   *  da cor ("Sobram X peças…", "Confirmado por …", "… não se encaixa …") nascem daqui. Ausente = sem base nem nomes. */
  estadoUi?: EstadoCorUi;
  /** loss-geral T9 — % Loss padrão da loja (lido uma vez pela Sheet): "+ tecido"/"+ forro" criam o material com ele. Ausente = 0 (como antes). */
  lossPadrao?: number;
  /**
   * Deploy E (b) segurança — pedidos de compra (OC) dos cards, lidos UMA vez no `PlanTecidoSheet` (ids = os `modelo_id` dos slots da árvore) e entregues a cada card: nunca uma consulta por card.
   * OBRIGATÓRIA: sem ela o card não sabe se o produto está em OC. `pronto: false` (carregando) e `erro: true` travam o "Apagar e voltar para vaga"; "sem OC" só vale com `pronto` e o id fora de `porId`.
   */
  cardsComOc: CardsComOc;
}) {
  const qc = useQueryClient();
  const [openLocal, setOpenLocal] = useState(defaultOpen ?? false);
  const open = openProp ?? openLocal;
  const toggleOpen = onToggleOpen ?? (() => setOpenLocal((o) => !o));
  // Índice (no array original `slot.materiais`) do "Tecido 1" — o que dá nome à faixa no Modo Plano.
  // MESMO critério do ModoPlanoView (`tecido1Do`, calc.ts): o tecido COM artigo de menor numero (o nº 1 do BOM — E1, Ruling 25, não o que
  // chegou primeiro); nenhum com artigo: o nº 1 / o 1º tecido. Só esse bloco recebe a união de variantes do grupo
  // (`variantesGrupoT1`) — casar o critério evita aplicar a união de um material a outro (desalinhamento).
  // -1 se não houver material de tecido → nenhuma fantasma.
  const tec1Idx = slot.materiais.indexOf(tecido1Do(slot.materiais) as PtMaterial);
  const [confirmLimpar, setConfirmLimpar] = useState(false);
  // E1 T9 — card TRAVADO = só leitura aqui, com o motivo (lançado > na Explosão > custo fechado, a precedência do banco). O Salvar único não manda o
  // card travado ao banco (que o pularia); a tela já não deixa editar. Não trava o "Tamanho em", o vínculo de OC, o status nem o preço — cada um tem a regra dele.
  const motivo = motivoTravado({ lancado, enviado_cad: travado, custo_fechado_em: custoFechado ? "sim" : null });
  const soLeitura = motivo !== null;
  // Lacrado: a grade fica travada, o resto do card não. Produto comprado (revenda/importado) tem a grade nas telas PA/PI, não aqui.
  const gradeLacrada = lacre?.lacrado === true;
  const textoLacre = gradeLacrada ? textoGradeLacrada({ porNome: lacre?.porNome ?? null }) : null;

  // "Limpar slot" (#4c): zera o rascunho do slot MANTENDO a vaga (id/slot_index). Só p/ slot SEM
  // modelo (vaga). É estado LOCAL da árvore (persiste no Save do Plan.Tecido — delete+reinsert),
  // sem RPC. Preserva id/slot_index; limpa materiais/BOM/categoria/mix/proporções/custos/nome/ref.
  const limparSlot = () => {
    onChange({
      id: slot.id, slot_index: slot.slot_index, modelo_id: null,
      ref: null, nome: null, thumb_path: null, referencia_paths: [],
      proporcoes: null, categoria_id: null, categoria_tecido_id: null, mix_id: null,
      linha_id: null, markup_editado: null, preco_venda: null,
      custo_simulado: null, custo_terceirizados_previsto: null, custos_adicionais: [],
      usar_estoque: slot.usar_estoque, materiais: [], tamanho_tipo: null,
    });
    setConfirmLimpar(false);
    toast.success("Slot limpo.");
  };


  // "Criar card no Planejamento" (que ficava aqui, por card) SAIU pra barra de seleção do
  // PlanTecidoSheet (G6 — criação em massa). `podeCriarCard`/`criarCard` foram removidos deste
  // componente; o predicado equivalente (`podeCriarCard`) foi replicado em PlanTecidoSheet.tsx
  // pra uso da ação em massa — ver comentário lá.

  const invalidarModelo = () => {
    void qc.invalidateQueries({ queryKey: ["modelo"] });
    void qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
    void qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
    void qc.invalidateQueries({ queryKey: ["dash-estoque"] });
    // Chaves do DESENVOLVIMENTO afetadas por criar card / vínculo de OC (BOM, grade, proporção e VÍNCULO de OC):
    // sem isto, o card do Dev, se já montado/cacheado, mostra dado velho e a OC vinculada não aparece selecionada. (["cad-grades"] era alvo errado — aplicar mexe em
    // modelo_grades, não cad_grades — e ["modelo"] casa só o Planejamento, não o Dev.)
    const mid = slot.modelo_id;
    if (mid) {
      void qc.invalidateQueries({ queryKey: ["modelo-detail", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-tecidos", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-grades", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-tecido-oc-links", mid] });
      void qc.invalidateQueries({ queryKey: ["modelo-precos-congelado", mid] });
      void qc.invalidateQueries({ queryKey: ["dev-cad-precos-congelado", mid] });
    }
    // Chips "OC do Desenvolvimento" no card do plano refletem na hora (senão só ao refocar a janela).
    if (colecaoId) {
      void qc.invalidateQueries({ queryKey: ["plan-tecido-vinculos", colecaoId] });
      void qc.invalidateQueries({ queryKey: ["plan-tecido-custo-cards", colecaoId] });
      void qc.invalidateQueries({ queryKey: ["plan-tecido-vinculos-detalhe", colecaoId] });
    }
    // Aplicar/Criar SINCRONIZA os hints de slot em modelo_tecido_oc_links, fonte de COBERTURA da
    // prévia (has_card=true) → o "a comprar" do Resumo muda. Sem isto só atualizava ao refocar (bug #2).
    if (colecaoId) void qc.invalidateQueries({ queryKey: ["plan-tecido-previa", colecaoId] });
  };

  // F1 C (dono 06/nov): o vínculo de OC do Desenvolvimento deixa de ser só-leitura — dá pra TROCAR/ADICIONAR (seletor
  // "OC +") e REMOVER (X por OC, uma de cada vez) direto no card, inclusive após o corte (aviso, sem bloquear). A RPC recebe o
  // CONJUNTO DESEJADO de OCs; remover uma = a lista atual sem ela (vazio só quando era a última). Recalcula custo congelado
  // (inv. 15) e reserva; sincroniza o hint de OC do card (senão o próximo Salvar re-vincularia a removida).
  const [vinculoPend, setVinculoPend] = useState<{ ocIds: string[]; acao: "remover" | "adicionar"; rotulo: string } | null>(null);
  const reescreverVinculo = useMutation({
    mutationFn: async (ocIds: string[]) => {
      if (!slot.modelo_id) return;
      const { error } = await supabase.rpc("plan_tecido_reescrever_vinculo_oc" as any, { _modelo_id: slot.modelo_id, _oc_ids: ocIds });
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarModelo();
      if (colecaoId) {
        void qc.invalidateQueries({ queryKey: ["plan-tecido-slot-oc", colecaoId] });
        void qc.invalidateQueries({ queryKey: ["plan-tecido-situacao-ocs", colecaoId] });
        void qc.invalidateQueries({ queryKey: ["plan-tecido-oc-aplicada-lista", colecaoId] });
      }
      toast.success("Vínculo de OC atualizado.");
    },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível atualizar o vínculo de OC.")),
    onSettled: () => setVinculoPend(null),
  });

  const { data: categorias = [] } = useQuery({
    queryKey: ["plan-tecido-categorias"],
    queryFn: async () =>
      ((await supabase.from("categorias_produto").select("id, nome").order("nome")).data ?? []) as {
        id: string;
        nome: string;
      }[],
  });

  // F2 E — opções do seletor de LINHA (a tabela `linhas` não tem coluna `ativo`: traz todas, por nome).
  const { data: linhasOpts = [] } = useQuery({
    queryKey: ["plan-tecido-linhas"],
    queryFn: async () => {
      const { data, error } = await (supabase.from("linhas" as any) as any).select("id, nome").order("nome");
      if (error) throw error;
      return ((data ?? []) as unknown) as { id: string; nome: string }[];
    },
  });

  const necTecidos = necessidadePorTecido({
    colecao_id: "",
    subcolecoes: [
      {
        subcolecao_id: null,
        ordem: 0,
        linhas: [{ linha_id: null, categoria_id: null, ordem: 0, slots: [slot] }],
      },
    ],
  });
  const total = necTecidos.reduce((s, t) => s + t.totalMetros, 0);
  const temGrade = slot.materiais.some((m) => m.variantes.some((v) => v.grade_total > 0));
  // Flag "Usar estoque existente" APOSENTADO (decisão do dono 17/ago/2026): a coluna
  // plan_tecido_slots.usar_estoque fica INERTE — o save segue preservando o valor existente (round-trip
  // do arvore), mas a UI não expõe mais o checkbox nem sinaliza o card (borda/selo). Régua única agora:
  // vinculou OC/rolo = consome o físico daquela fonte; não vinculou = compra.
  // Espelho de comprado (revenda/importado): NÃO planeja tecido (card informativo, ocupa a vaga
  // do bucket — não filtrar/esconder o card em si, só os controles de tecido dentro dele).
  const isComprado = ehOrigemComprada(origem);
  // peças = grade total do Tecido 1 (base do modelo)
  const pieces = (slot.materiais.find((m) => m.tipo === "tecido" && m.numero === 1)?.variantes ?? []).reduce((s, v) => s + (v.grade_total || 0), 0);
  // Cores do Tecido 1 (base do "atende a" dos demais blocos — Distribuição por produto).
  const t1Variantes = slot.materiais.find(ehTecido1)?.variantes;
  // Dialog "Distribuir por loja" (montado só aberto — nasce limpo). Só leitura: enviado à Explosão (P-22) ou sem permissão.
  const [distOpen, setDistOpen] = useState(false);
  const paginaSoLeitura = useReadOnly();
  const distSoLeitura = soLeitura || paginaSoLeitura || gradeLacrada;
  // F4a T6 — selo do kanban + "Mover para…" (só vaga COM card; mover vai por RPC, FORA do Salvar). Hook SEMPRE chamado (regra
  // dos hooks): vaga sem card/uso sem Sheet roda com entradas vazias estáveis e o resultado nem é renderizado.
  const kn = kanban ?? KANBAN_SEM_TELA;
  const seloMover = useSeloMoverLote({
    modeloId: slot.modelo_id ?? null,
    modelo: (slot.modelo_id ? kn.modelos[slot.modelo_id] : undefined) ?? MODELO_KANBAN_VAZIO,
    cfg: kn.cfg,
    cond: (slot.modelo_id ? kn.condMap[slot.modelo_id] : undefined) ?? COND_VAZIA,
    prontas: kn.prontas,
    tenantId: kn.tenantId,
  });
  // Card na coluna Reprovado do kanban: o selo JÁ diz "Reprovado" → o selo vermelho de baixo não repete (mesma regra de antes
  // p/ a fase 'dev'); o aviso do efeito na demanda passa p/ o `title` do wrapper do selo. Predicado = `ehReprovadoStatus`.
  const seloKanbanReprovado = !!kanban && !!slot.modelo_id && seloMover.selo.fase === "kanban" && ehReprovadoStatus(seloMover.selo.key);
  const tituloReprovado = reprovadoContando
    ? "Reprovado depois do corte — o tecido já foi consumido, então o card continua contando na Demanda das OCs."
    : "Reprovado — o card fica na vaga, mas não entra na necessidade da coleção nem na Demanda das OCs. Volta a contar ao sair de Reprovado.";
  // F1 C: vínculo de OC editável no card (X por OC + "OC +"). Libera SEMPRE — inclusive pós-corte (`travado`), só com aviso —;
  // fecha para modelo LANÇADO (o servidor do aplicar também barra) e para página só-leitura.
  const podeEditarVinculo = !!colecaoId && !!slot.modelo_id && !lancado && !custoFechado && !paginaSoLeitura && (vinculos?.length ?? 0) > 0;
  const slotArtigosOc = (slot.materiais ?? []).map((m) => m.artigo_id).filter((a): a is string => !!a);
  // Candidatas a ADICIONAR/TROCAR: OCs da coleção ainda NÃO vinculadas; com tecido escolhido, só as do MESMO tecido (como o SlotOcHint).
  const opcoesAdicionarOc = (ocsAplicadas ?? []).filter(
    (o) => !(vinculos ?? []).some((v) => v.oc_id === o.id) && (slotArtigosOc.length === 0 || (!!o.artigos && o.artigos.some((a) => slotArtigosOc.includes(a)))),
  );
  // Remover SEMPRE confirma; adicionar só confirma quando o modelo já foi ao corte (aviso de recálculo).
  const pedirVinculo = (ocIds: string[], acao: "remover" | "adicionar", rotulo: string) => {
    if (acao === "remover" || travado) setVinculoPend({ ocIds, acao, rotulo });
    else reescreverVinculo.mutate(ocIds);
  };
  const borderClass = open ? "border-primary" : "";
  // Integração (F4): produto integrável/integrado — selo no card; "Limpar slot" (apaga nome/REF/preço) e o preço travados.
  const estadoIntegracao = useIntegracaoEstado(slot.modelo_id);
  const travaIntegracao = colunasTravadas(estadoIntegracao);
  // Deploy E (b): card cujo produto (Acabado/Importado) está em pedido de compra NÃO vira vaga (o banco recusa `card_com_oc`). `ocDoCard` = nº da OC (`""` = há OC sem número; `null` = sem OC), só vale com a
  // leitura em dia: carregando ou com erro, o diálogo de apagar fica travado (`portaoOc`) — a leitura que falha nunca vira "sem OC". A leitura vem POR PROP (uma só no `PlanTecidoSheet`), não deste card.
  const ocDoCard = slot.modelo_id ? (cardsComOc.porId.get(slot.modelo_id) ?? null) : null;
  const portaoOc = portaoConferenciaOc(cardsComOc);

  // "Limpar slot" num card JÁ MATERIALIZADO = esvaziar e VIRAR VAGA de novo: apaga o modelo pela
  // MESMA via do Planejamento (DELETE cru em `modelos`), o que traz de graça as guardas do banco
  // (Integração/serviço pago/permissão/M.O.). O FK `plan_tecido_slots.modelo_id ON DELETE SET NULL`
  // + o re-seed/`limparSlotsOrfaos` do Plan. Tecido devolvem a vaga vazia SEM criar vaga-fantasma
  // (não gravamos modelo_id=null à mão). Depois limpamos o rascunho LOCAL e invalidamos a árvore.
  const virarVaga = useMutation({
    mutationFn: async () => {
      const mid = slot.modelo_id;
      if (!mid) return;
      const { error } = await supabase.from("modelos").delete().eq("id", mid);
      if (error) throw error;
    },
    onSuccess: () => {
      // Zera o rascunho local do slot (mesmos campos de `limparSlot`, sem o toast "Slot limpo"),
      // + `status: null` para a vaga voltar 100% PURA (sem resíduo que a tiraria do "+"). O modelo
      // já foi apagado; o FK nulou o `plan_tecido_slots.modelo_id` no servidor. A persistência do
      // slot vazio vai no próximo Salvar do plano (delete+reinsert); aqui só antecipamos na tela.
      onChange({
        id: slot.id, slot_index: slot.slot_index, modelo_id: null,
        ref: null, nome: null, thumb_path: null, referencia_paths: [],
        proporcoes: null, categoria_id: null, categoria_tecido_id: null, mix_id: null,
        linha_id: null, markup_editado: null, preco_venda: null,
        custo_simulado: null, custo_terceirizados_previsto: null, custos_adicionais: [],
        usar_estoque: slot.usar_estoque, materiais: [], tamanho_tipo: null, status: null,
      });
      setConfirmLimpar(false);
      invalidarModelo();            // OTB + chaves do modelo/vínculos (o slot local já está vazio; a
                                    // árvore persiste no próximo Salvar — mesmo padrão dos fluxos irmãos).
      toast.success("Card apagado — a vaga voltou para a lista.");
    },
    onError: (e) => {
      setConfirmLimpar(false);
      // Lacrado (dez/2026): o produto foi fechado DEPOIS de o diálogo abrir — o banco recusa (`lacrado_card_excluir`). Mostra a frase e relê a lista de cards: o lacre chega, "Limpar slot" passa a vir
      // desabilitado. O slot e tudo o que a pessoa digitou ficam como estão (`onChange` só roda no sucesso).
      if (ehRecusaExcluirCardLacrado(e)) {
        toast.error(mensagemErro(e, "Nao foi possivel apagar o card."));   // `erro-mensagem.ts` traduz `lacrado_card_excluir` (com quem fechou e o nome do produto)
        if (colecaoId) void qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] });
        return;
      }
      // Pedido de compra (Deploy E b): o produto entrou numa OC DEPOIS de o diálogo abrir — o banco recusa (`card_com_oc`, nº da OC no DETAIL). Mostra a frase, relê os pedidos de compra e a lista de cards:
      // "Limpar slot" passa a vir desabilitado com o motivo. O slot e o que a pessoa digitou ficam como estão.
      if (ehRecusaCardComOc(e)) {
        toast.error(mensagemErro(e, "Nao foi possivel apagar o card."));   // `erro-mensagem.ts` traduz `card_com_oc` (com o nº da OC)
        aoRecusarCardComOc(qc);
        if (colecaoId) void qc.invalidateQueries({ queryKey: ["plan-tecido-modelos", colecaoId] });
        return;
      }
      toast.error(mensagemErro(e, "Nao foi possivel apagar o card."));
    },
  });

  // Guardas de UX do "virar vaga" (espelham as travas do banco + a regra do dono de bloquear com OC
  // vinculada). `estadoIntegracao` cobre integravel/integrado; `lancado` e `vinculos` vêm por prop.
  const temOcVinculada = (vinculos?.length ?? 0) > 0;
  const motivoNaoVirarVaga: string | null =
    estadoIntegracao ? "Produto integravel/integrado — nao pode virar vaga."
    : lancado ? "Produto lancado — nao pode virar vaga."
    : gradeLacrada ? DICA_EXCLUIR_CARD_LACRADO
    : ocDoCard !== null ? textoCardComOc(ocDoCard)
    // T5 N1 (T18): card COM modelo e a leitura dos pedidos de compra ainda carregando (ou que falhou): o "Limpar slot" fica desabilitado com o motivo (carregando = "Conferindo…"; erro = "Não foi possível conferir…").
    // `porId` vazio nesses estados NÃO quer dizer "sem OC"; só a leitura em dia libera. Fica DEPOIS dos motivos que já se sabem (Integração, Lançado, Lacrado, OC já lida) e antes da OC de tecido.
    : slot.modelo_id && portaoOc.aviso ? portaoOc.aviso
    : temOcVinculada ? "Ha OC de tecido vinculada — desvincule a OC antes."
    : null;
  // "Tamanho em" (frente Tamanho em, Tarefa 4 — P-118/P-119 A): só no card INTERNO e na vaga sem card (o comprado não
  // mostra a faixa). Trava SÓ por página só-leitura ou pela Integração (invariante #14: a trava cobre SEMPRE
  // `tamanho_tipo`); Explosão/Lançado NÃO travam (é dado do produto, não do BOM — R29).
  const tamanhoTravado = travaIntegracao.has("tamanho_tipo");

  // G5: carrinho — o card já foi COMPRADO (pedido feito) quando tem hint de OC do plano
  // (plan_tecido_slot_oc, gravado pelo "Fazer pedido" da seleção) OU vínculo real do Dev
  // (modelo_tecido_oc_links). Ícone no canto sup. direito; o nome reserva espaço (pr-6) pra
  // truncar ANTES dele em vez de passar por baixo.
  const comprado = (slotOcIds?.length ?? 0) > 0 || (vinculos?.length ?? 0) > 0;

  return (
    <>
      <div className={`rounded-lg border ${borderClass} relative`}>
        {/* Checkbox de seleção múltipla */}
        {onToggleSelect && (
          <div className="absolute left-1 top-1 z-10">
            <Checkbox
              checked={selected ?? false}
              onCheckedChange={onToggleSelect}
              className="h-4 w-4 max-md:h-6 max-md:w-6"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}
        {/* Foto FORA do <button> (não aninhar interativos): clicar abre o lightbox (item 12); o resto
            do header segue sendo o toggle/handle de arraste. Referência (G4) também fica fora —
            é um Dialog próprio, não pode aninhar num <button>. */}
        {/* Header (redesenho set/2026 — pedido do dono): FOTO grande à esquerda · info empilhada no
            meio (nome+v, REF, pç·m, badges numa linha própria) · ações à direita no topo (anexar
            foto + recolher/expandir). O clique no MIOLO (info) recolhe/expande; o ARRASTE é o botão "Arrastar" (à direita, T8). */}
        <div className="flex w-full gap-2 p-2">
          {/* Hierarquia da imagem do card (fonte única `foto-principal.ts`): o `thumb_path` (já pela hierarquia do dono) vence; sem ele, a 1ª foto de referência da vaga. */}
          <ModeloThumb path={slot.thumb_path ?? fontesDaVaga(slot, null)} className="h-24 w-[72px] shrink-0" zoom alt={slot.nome ?? "Modelo"} />
          {/* Coluna de INFO: dois toggles (recolher/expandir) — o `div role="button"` do nome/REF e o <button> de pç·m/badges; a
              Categoria fica FORA do button (select é inválido dentro de button e o clique conflitaria
              com o toggle) mas na MESMA coluna — no header, logo abaixo da REF/badges (dono set/2026). */}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* Nome + REF = toggle de recolher/expandir. Sai antes da Categoria p/ ela ficar logo abaixo da REF
              (dono set/2026) — o select é inválido dentro de <button> e o clique conflitaria.
              T8 (dez/2026, "não consigo selecionar o nome ou o SKU para copiar"): NÃO é mais um <button> (o navegador não
              inicia seleção de texto dentro de <button>) — é `div role="button"` (Enter/Espaço), com nome e REF em
              `span.select-text`; o clique é ignorado com texto selecionado (`onClickSemSelecao`). A ALÇA de arraste saiu
              daqui: é o botão `Arrastar` (GripVertical) na coluna de ações — o dnd-kit apaga a seleção ao arrastar. */}
          <div
            role="button"
            tabIndex={0}
            aria-expanded={open}
            className="flex min-w-0 cursor-pointer flex-col items-start gap-0.5 text-left"
            onClick={onClickSemSelecao(toggleOpen)}
            onKeyDown={onKeyToggle(toggleOpen)}
          >
            <div className="flex w-full items-start gap-1.5">
              {/* Nome reserva SEMPRE 2 linhas de altura (min-h = 2×leading-tight = 2.5em), mesmo quando
                  cabe em 1 — mantém a altura do topo idêntica entre cards p/ o alinhamento no Modo Plano.
                  line-clamp-2 corta em 2 linhas; title mostra o nome completo ao passar o mouse. */}
              <span className="line-clamp-2 min-h-[2.5em] min-w-0 flex-1 select-text cursor-text text-[13px] font-semibold leading-tight" title={slot.nome ?? "Modelo"}>{slot.nome ?? "Modelo"}</span>
              {versao != null && <span className="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-[9px] font-bold text-primary" title="Versão do modelo (Planejamento de Produto)">v{versao}</span>}
              {isComprado && (
                <span title={`Espelho de produto ${rotuloOrigem(origem).toLowerCase()} — sem tecido a planejar`}>
                  <StatusBadge tone="info" className="shrink-0">{rotuloOrigem(origem)}</StatusBadge>
                </span>
              )}
            </div>
            {/* REF na PRÓPRIA linha e "N pç · N m" numa linha separada (.num), tipografia consistente. */}
            {slot.ref && (
              <div className="w-full truncate text-[11px] leading-tight text-muted-foreground tabular-nums" title={slot.ref}>
                <span className="select-text cursor-text">{slot.ref}</span>
              </div>
            )}
            {estadoIntegracao && <SeloIntegracao estado={estadoIntegracao} />}
          </div>
          {/* Categoria — logo ABAIXO da REF (dono set/2026). Fora do <button> do toggle. Usa o Select
              ESTILIZADO do sistema (Radix), não o <select> nativo — dropdown consistente com o resto.
              Radix não aceita SelectItem value="" → sentinela "__none__" p/ "sem categoria". */}
          <div className="flex items-center gap-1">
            <span className="shrink-0 text-[10px] text-muted-foreground">Categoria</span>
            <Select
              value={slot.categoria_id ?? "__none__"}
              onValueChange={(v) => onChange({ ...slot, categoria_id: v === "__none__" ? null : v })}
            >
              <SelectTrigger className="h-7 min-w-0 flex-1 text-[11px] max-md:h-11 max-md:text-base">
                <SelectValue placeholder="—" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">—</SelectItem>
                {categorias.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* F2 E — Linha do card (eixo da Base por linha x quantidade). Espelha a Categoria: mesmo funil onChange→patch→
              salvar_plan_tecido. PODER-DE-VENDA: o PAI detecta a troca de linha_id e MOVE o slot para a lane (PtLinha) daquela linha
              (`moverParaLinha`; o seed força slot.linha_id = lane.linha_id). ORÇAMENTO (lane por categoria): o slot fica na lane e
              o `slot.linha_id` vai no payload; o servidor grava modelos.linha_id a partir dele (fix-linha-orcamento). */}
          <div className="flex items-center gap-1">
            <span className="shrink-0 text-[10px] text-muted-foreground">Linha</span>
            <Select
              value={slot.linha_id ?? "__none__"}
              onValueChange={(v) => onChange({ ...slot, linha_id: v === "__none__" ? null : v })}
            >
              <SelectTrigger aria-label="Linha" className="h-7 min-w-0 flex-1 text-[11px] max-md:h-11 max-md:text-base">
                <SelectValue placeholder="—" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">—</SelectItem>
                {linhasOpts.map((l) => (
                  <SelectItem key={l.id} value={l.id}>{l.nome}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {/* F2 C — Status da VAGA (pendente/reprovado). Fora do <button> do toggle (igual à Categoria). Sem card:
              grava na vaga; com card: reflete/edita o status do produto no Planejamento (status_planejamento). */}
          {onStatus && (
            <div className="flex items-center gap-1">
              <span className="shrink-0 text-[10px] text-muted-foreground">Status</span>
              <Select
                value={statusEfetivo ?? "pendente"}
                disabled={paginaSoLeitura}
                onValueChange={(v) => { if (v === "pendente" || v === "reprovado") onStatus(v); }}
              >
                <SelectTrigger className="h-7 min-w-0 flex-1 text-[11px] max-md:h-11 max-md:text-base"
                  title={slot.modelo_id ? "Reflete/edita o status do produto no Planejamento" : "Status da vaga"}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pendente">Pendente</SelectItem>
                  <SelectItem value="reprovado">Reprovado</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          {/* F4a T6 — status COMPLETO do kanban (vaga COM card). FORA do <button> do toggle (o gatilho do `MoverEtapaMenu` é um
              <button>: botão dentro de botão não existe em HTML). Vaga SEM card não tem kanban: nada aqui (o Select acima, da F2,
              é o status dela). Só leitura (sem permissão de editar) = selo sem seletor; o servidor também recusa. */}
          {kanban && slot.modelo_id && (
            <div className="flex min-w-0 items-center" data-testid="pt-kanban-card" title={seloKanbanReprovado ? tituloReprovado : undefined}>
              <MoverEtapaMenu
                selo={seloMover.selo}
                podeMover={seloMover.podeMover && !paginaSoLeitura}
                opcoes={seloMover.opcoes}
                onMover={seloMover.onMover}
                movendo={seloMover.movendo}
                sujo={kn.sujo}
                carregando={kn.carregando}
                compacto
                testIdPrefix="pt"
                dentroDeCard
              />
            </div>
          )}
          {/* pç·m + badges = 2ª área clicável do toggle. */}
          <button
            type="button"
            className="flex min-w-0 flex-col items-start gap-0.5 text-left"
            onClick={toggleOpen}
          >
            {!isComprado && (
              <div className="flex items-center gap-1.5 text-[11px] leading-tight text-muted-foreground">
                <span><span className="num">{pieces}</span> pç</span>
                <span aria-hidden className="opacity-60">·</span>
                <span className={reprovado && !reprovadoContando ? "line-through" : undefined} title={reprovado ? (reprovadoContando ? "Card reprovado já enviado ao corte — o consumo é real e continua contando" : "Card reprovado — estes metros não entram na necessidade da coleção nem na Demanda das OCs") : undefined}><span className="num">{total ? fmtInt(total) : "0"}</span> m</span>
              </div>
            )}
            {/* Badges numa ÚNICA linha (fase + fornecedor + sem peças) — SEM flex-wrap: quebrar a
                "sem peças" pra 2ª linha variava a altura do topo entre cards e desalinhava o Modo
                Plano (dono set/2026). Truncagem CORRETA da fase: `min-w-0` no BADGE (item da linha,
                encolhe só quando falta espaço) + `truncate` num SPAN interno — text-overflow não
                funciona direto em container flex (o Badge é inline-flex; truncate nele só CLIPAVA
                sem "…" e o max-w-full percentual colapsava a largura mesmo com espaço sobrando). */}
            <div className="mt-0.5 flex w-full items-center gap-0.5">
              {/* Sem prefixos "✓ "/"⚠ " nas curtas (dono set/2026): a COR do badge (verde/âmbar) já
                  comunica o estado, e os ~24px poupados são o que deixa a FASE caber INTEIRA no card
                  estreito do Modo Plano. O truncate da fase fica só como última defesa (fase longa
                  em card muito apertado), com o rótulo completo no tooltip. */}
              {slot.modelo_id && reprovado && !seloKanbanReprovado && (
                <StatusBadge tone="danger" title={tituloReprovado} className="shrink-0 px-1 normal-case tracking-normal">
                  Reprovado
                </StatusBadge>
              )}
              {!isComprado && fornecTotal ? (
                fornecCom === fornecTotal
                  ? <StatusBadge tone="success" title="Todos os materiais têm fornecedor" className="shrink-0 px-1 py-0.5 normal-case tracking-normal">fornec.</StatusBadge>
                  : <StatusBadge tone="warning" title="Materiais com fornecedor" className="shrink-0 px-1 py-0.5 normal-case tracking-normal">{fornecCom}/{fornecTotal}</StatusBadge>
              ) : null}
              {!isComprado && !temGrade && <StatusBadge tone="warning" title="Falta a grade: informe as PEÇAS (campo 'pç' de cada cor) em 'Tecidos & Forros'. A 'Proporção por tamanho' só distribui essa quantidade — não substitui o 'pç'." className="shrink-0 px-1 py-0.5 normal-case tracking-normal">s/ peças</StatusBadge>}
              {/* Carrinho (G5) MOVIDO p/ o fim da linha do dropdown das OCs (dono set/2026) — na linha
                  das badges ele quebrava para uma 2ª linha e variava a altura do topo entre cards. */}
            </div>
          </button>
          </div>
          {/* Ações à direita, no topo: anexar foto (ReferenciaDialog) + recolher/expandir; e alça de arraste + ⋯ p/ vaga. */}
          <div className="flex shrink-0 flex-col items-end gap-1">
            <div className="flex items-center gap-1">
              <ReferenciaDialog slot={slot} onChange={onChange} />
              <button type="button" onClick={toggleOpen} aria-label={open ? "Recolher card" : "Expandir card"}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                <ChevronRight className={`h-4 w-4 transition-transform ${open ? "rotate-90" : ""}`} />
              </button>
            </div>
            {/* Alça de arraste (T8): botão PRÓPRIO — o nome/REF viraram texto selecionável e não iniciam mais o arrasto.
                Só existe quando o card é arrastável (`dragHandle` vem do DraggableCard do canvas). Mesma largura da linha de
                cima (2 ícones), então não aperta o nome. */}
            <div className="flex items-center gap-1">
              {dragHandle && (
                <button
                  type="button"
                  {...dragHandle.attributes}
                  {...dragHandle.listeners}
                  aria-label="Arrastar"
                  title="Arraste para outra categoria"
                  className="cursor-grab rounded-md p-1 text-muted-foreground touch-none hover:bg-muted hover:text-foreground active:cursor-grabbing"
                >
                  <GripVertical className="h-4 w-4" />
                </button>
              )}
              {/* Limpar slot: em VAGA (slot sem modelo) zera o rascunho local; em CARD materializado
                  APAGA o modelo e a vaga vazia volta (F8+). As guardas (integracao/lancado/OC vinculada)
                  desabilitam o item no card; a recusa do banco vira toast. Em vaga, só a trava da
                  Integracao vale (a vaga pura nunca está integrada, mas o predicado fica por simetria). */}
              {(() => {
                const ehCard = !!slot.modelo_id;
                const bloqueado = ehCard ? !!motivoNaoVirarVaga : !!estadoIntegracao;
                const motivoTitulo = ehCard
                  ? motivoNaoVirarVaga ?? undefined
                  : (estadoIntegracao ? textoExcluirTravado(estadoIntegracao.estado).replace("Excluir", "Limpar") : undefined);
                return (
                <Popover>
                  <PopoverTrigger asChild>
                    <span role="button" tabIndex={0} onClick={(e) => e.stopPropagation()}
                      className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Mais ações">
                      <MoreHorizontal className="h-4 w-4" />
                    </span>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-52 p-1" onClick={(e) => e.stopPropagation()}>
                    {/* O motivo do botão desabilitado também sai num "i" ao lado (como o Excluir do Sheet): botão desabilitado não recebe foco por teclado e `title` não aparece no toque. */}
                    <div className="flex items-center gap-1">
                      <button type="button" disabled={bloqueado || virarVaga.isPending} onClick={() => setConfirmLimpar(true)}
                        title={motivoTitulo}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-sm px-2 py-2.5 text-left text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40">
                        <Eraser className="h-4 w-4 shrink-0" /> Limpar slot
                      </button>
                      {bloqueado && motivoTitulo && <InfoHover ariaLabel="Por que não limpa o slot" className="mr-1">{motivoTitulo}</InfoHover>}
                    </div>
                    {/* Leitura dos pedidos de compra com ERRO: sem o diálogo (o botão acima está em cinza), o "Tentar de novo" mora aqui, em linha PRÓPRIA (o popover é estreito: ao lado do "i" ele o sobrepunha).
                        Só quando o motivo que está valendo é o da leitura (`motivoNaoVirarVaga === portaoOc.aviso`): com lacre/lançado/integrado/OC já lida o motivo é outro e reler os pedidos não destrava nada. */}
                    {ehCard && portaoOc.tentarDeNovo && motivoNaoVirarVaga === portaoOc.aviso && (
                      <div className="px-2 pb-1.5">
                        <Button type="button" variant="outline" size="sm" className="h-7 w-full px-2 text-xs" data-testid="limpar-slot-tentar-de-novo" onClick={() => void cardsComOc.recarregar()}>Tentar de novo</Button>
                      </div>
                    )}
                  </PopoverContent>
                </Popover>
                );
              })()}
            </div>
          </div>
        </div>
        {!open && necTecidos.length > 0 && (
          <div className="space-y-1.5 border-t px-2 py-1.5">
            {necTecidos.map((t, ti) => (
              <div key={ti} className="space-y-0.5">
                <div className="truncate text-[10px] font-semibold uppercase tracking-tight text-muted-foreground">{t.artigo_nome}</div>
                {/* variantes do preview do card recolhido em ordem alfabética (dono, jul/2026) — exibição só */}
                {[...t.variantes].sort((a, b) => (a.label ?? "").localeCompare(b.label ?? "", "pt-BR", { sensitivity: "base" })).map((v, i) => (
                  <div key={i} className="flex items-center gap-2 pl-1 text-[11px]">
                    <VarianteSwatch nome={v.cor_nome ?? undefined} />
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{v.label}</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{fmtMetros(v.metros)} m</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        {open && (
          <>
            {/* Card TRAVADO (E1 T9): lançado, na Explosão (o CAD já explodiu o BOM) ou custo fechado — o card fica SÓ LEITURA aqui, com o motivo.
                A régua do dono: até a Explosão o card manda; depois, ajuste no Planejamento/PCP/CAD. O banco também PULA o card travado no Salvar
                único (aqui é o aviso + inputs off). */}
            {!isComprado && motivo && (
              <div
                className="flex items-start gap-1.5 border-t bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                title="Este card não recebe mais mudanças do Plan. Tecido — o plano acompanha o que está no card."
              >
                <Lock className="mt-0.5 h-3 w-3 shrink-0" />
                <span><b>Só leitura</b> — {rotuloTravado(motivo)}</span>
              </div>
            )}
            {/* Lacrado (dez/2026): só a GRADE trava — o resto do card segue editável, por isso é uma faixa própria e não o "Só leitura" acima. */}
            {!isComprado && textoLacre && (
              <div data-testid="aviso-grade-lacrada" className="flex items-start gap-1.5 border-t bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                <span>{textoLacre}</span>
              </div>
            )}
            {/* Proporção por tamanho (fixa no topo, não colapsável) — só a DISTRIBUIÇÃO; a quantidade
                (peças) é o 'pç' por cor no bloco do tecido. Antes chamava "Grade" e colidia com a badge.
                Revenda: não há tecido a planejar — controle escondido (card informativo). */}
            {!isComprado && (
              <div className="border-t bg-muted/20 pb-1">
                <div className="px-2 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground" title="Distribui as peças (pç) entre os tamanhos. A quantidade é o 'pç' de cada cor, abaixo em Tecidos & Forros.">Proporção por tamanho</div>
                <div className="px-2 pb-1 pt-1 text-xs">
                  <TamanhoEmToggle
                    value={tipoEfetivo(slot.tamanho_tipo)}
                    onChange={(v) => onChange({ ...slot, tamanho_tipo: v })}
                    disabled={paginaSoLeitura || tamanhoTravado}
                    // Fix round pós-QA (F2) — path POR CARD/SLOT (mesma convenção de `pt-prop`/`pt-consumo`/`pt-grade`
                    // deste módulo: `slot.id ?? slot.modelo_id ?? "x"`); sem isto, TODOS os cards caíam no default
                    // "tamanho_tipo" do componente compartilhado e compartilhavam o MESMO path — com N cards abertos
                    // no canvas, o anel de presença aparecia no card errado (ou em todos ao mesmo tempo).
                    colabPath={`pt-tamtipo:${slot.id ?? slot.modelo_id ?? "x"}`}
                    motivoDesabilitado={tamanhoTravado ? (
                      <span className="inline-flex items-center gap-1"><Lock className="h-3 w-3 shrink-0" aria-hidden />Travado pela Integração</span>
                    ) : undefined}
                    tituloDesabilitado={tamanhoTravado ? TEXTO_SKU_TRAVADO : undefined}
                  />
                  {avisoSkuTamanho && (
                    <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                      SKUs já gerados não mudam — use Regerar no Planejamento.
                    </p>
                  )}
                </div>
                <GradeSection slot={slot} onChange={onChange} tamanhos={tamanhos} readOnly={soLeitura || gradeLacrada} />
              </div>
            )}
            {/* Categoria MOVIDA para o header (abaixo da REF/badges) — dono set/2026. */}
            {/* Flag "Usar estoque existente" APOSENTADO (dono 17/ago/2026) — checkbox removido. A régua
                única agora é por VÍNCULO (OC/rolo abaixo, no hint), não por um flag de card. */}
            {/* O "Aplicar ao modelo" SAIU (E1 T9): o Salvar do Plan. Tecido já grava o plano E o card numa gravação só. O hint de OC de tecido
                não se aplica a um espelho de revenda (sem BOM de tecido). */}
            {colecaoId && !isComprado && (
              <div className="border-t px-2 py-1">
                {/* "Criar card no Planejamento" saiu do card — agora é ação em massa na barra de
                    seleção do PlanTecidoSheet (G6). */}
                {/* OC vinculada no Desenvolvimento (read-only, congela custo) — ou hint do plano */}
                {colecaoId && (
                  <div>
                    {(vinculos?.length ?? 0) > 0 ? (
                      <div>
                        <div className="mb-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                          <Link2 className="h-3 w-3" /> OC do Desenvolvimento
                          {/* F1 C: o seletor "OC +" aparece SEMPRE (trocar/adicionar), além do X por OC no popover. */}
                          {podeEditarVinculo && (
                            <OcRoloCombobox
                              options={opcoesAdicionarOc}
                              onSelect={(id) =>
                                pedirVinculo([...vinculos!.map((x) => x.oc_id), id], "adicionar", ocsAplicadas?.find((o) => o.id === id)?.numero_pedido || "OC s/ nº")
                              }
                              disabled={reescreverVinculo.isPending}
                              placeholder="Adicionar OC / Rolo…"
                              emptyMessage={slotArtigosOc.length > 0 ? "Nenhuma OC deste tecido" : "Nenhuma OC disponível"}
                              trigger={
                                <button
                                  type="button"
                                  disabled={reescreverVinculo.isPending || opcoesAdicionarOc.length === 0}
                                  aria-label="Adicionar OC"
                                  title={opcoesAdicionarOc.length === 0 ? (slotArtigosOc.length > 0 ? "Nenhuma OC deste tecido" : "Nenhuma OC disponível") : "Adicionar OC / Rolo"}
                                  className="flex h-4 w-4 items-center justify-center rounded border text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                                >
                                  <Plus className="h-3 w-3" />
                                </button>
                              }
                            />
                          )}
                        </div>
                        {/* Modo Plano: as OCs vinculadas viram UM chip de altura FIXA (1 linha), com a
                            lista completa no popover. Empilhar N badges dava altura variável por card e
                            desalinhava as variantes do Tecido 1 com o resumo (decisão do dono set/2026).
                            O carrinho (pedido feito) fica no FIM desta linha (dono set/2026). */}
                        <div className="flex items-center justify-between gap-2">
                          <Popover>
                            <PopoverTrigger asChild>
                              <button type="button" className="inline-flex min-w-0 items-center gap-1 whitespace-nowrap rounded-full border bg-muted px-2 py-0.5 text-[10px] text-muted-foreground hover:bg-muted/70">
                                <Link2 className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">
                                  {vinculos!.length === 1
                                    ? (vinculos![0].numero_pedido || "OC s/ nº")
                                    : `${vinculos!.length} OCs vinculadas`}
                                </span>
                                <ChevronRight className="h-2.5 w-2.5 shrink-0 rotate-90" />
                              </button>
                            </PopoverTrigger>
                            <PopoverContent align="start" className="w-64 p-2">
                              <div className="mb-1 flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                <Link2 className="h-3 w-3" /> Vínculos do Desenvolvimento — congelam o custo
                              </div>
                              {!podeEditarVinculo && (lancado || custoFechado || paginaSoLeitura) && (
                                <p className="mb-1 text-[10px] text-muted-foreground">
                                  {lancado ? "Modelo lançado — o vínculo não pode ser alterado aqui." : custoFechado ? TITULO_CUSTO_FECHADO : "Só leitura."}
                                </p>
                              )}
                              <div className="max-h-48 space-y-1 overflow-y-auto">
                                {vinculos!.map((v) => {
                                  // Cada OC do Dev vira clicável (→ dialog completo) + popover no hover (só no
                                  // Modo Plano, quando o pai passa situacaoRows/onAbrirOcDialog). Fora do Modo
                                  // Plano segue como linha estática (sem dialog nem situacaoRows disponíveis).
                                  const linha = (
                                    <div className="flex items-start gap-1.5 rounded border bg-muted/40 px-2 py-1 text-[11px]">
                                      <Link2 className="mt-0.5 h-2.5 w-2.5 shrink-0 text-muted-foreground" />
                                      <span className="min-w-0">
                                        <span className="block font-medium tabular-nums">{v.numero_pedido || "OC s/ nº"}</span>
                                        {v.tecidos && <span className="block truncate text-[10px] text-muted-foreground">{v.tecidos}</span>}
                                      </span>
                                    </div>
                                  );
                                  // F1 C: X por OC (uma de cada vez) — manda a lista atual SEM esta OC (vazio só se era a última).
                                  const comX = (corpo: ReactNode) =>
                                    !podeEditarVinculo ? corpo : (
                                      <div className="flex items-start gap-1">
                                        <div className="min-w-0 flex-1">{corpo}</div>
                                        <button
                                          type="button"
                                          className="mt-1 shrink-0 text-muted-foreground hover:text-destructive disabled:opacity-50"
                                          disabled={reescreverVinculo.isPending}
                                          aria-label={`Remover o vínculo da OC ${v.numero_pedido || "s/ nº"}`}
                                          title="Remover este vínculo"
                                          onClick={() => pedirVinculo(vinculos!.filter((x) => x.oc_id !== v.oc_id).map((x) => x.oc_id), "remover", v.numero_pedido || "OC s/ nº")}
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </div>
                                    );
                                  // Só torna interativa se a OC EXISTE em situacaoRows — o vínculo do Dev
                                  // (`plan_tecido_vinculos_modelo`) pode apontar p/ OC ausente da situação (rolo /
                                  // item cancelado / sem variante — a RPC de situação filtra esses). Sem isto,
                                  // o clique caía no `return null` do dialog (dead-click) e o popover ficava vazio
                                  // (achado C da revisão). Nesse caso deixa a linha estática.
                                  const naSituacao = !!situacaoRows && situacaoRows.some((r) => r.oc_tecido_id === v.oc_id);
                                  if (!onAbrirOcDialog || !situacaoRows || !naSituacao) return <div key={v.oc_id}>{comX(linha)}</div>;
                                  return (
                                    <div key={v.oc_id}>
                                      {comX(
                                        <OcHoverResumo situacaoRows={situacaoRows} ocId={v.oc_id}>
                                          <button type="button" onClick={() => onAbrirOcDialog(v.oc_id)} className="block w-full text-left hover:brightness-95">
                                            {linha}
                                          </button>
                                        </OcHoverResumo>,
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </PopoverContent>
                          </Popover>
                          {comprado && <ShoppingCart className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Comprado (pedido feito)" />}
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <SlotOcHint colecaoId={colecaoId} slotId={slot.id} ocsAplicadas={ocsAplicadas ?? []} selected={slotOcIds ?? []} categoriaLane={slot.categoria_tecido_id ?? null} slotArtigos={(slot.materiais ?? []).map((m) => m.artigo_id).filter((a): a is string => !!a)} onEnsureSaved={onEnsureSaved} />
                        </div>
                        {comprado && <ShoppingCart className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Comprado (pedido feito)" />}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <Accordion type="multiple" defaultValue={["mat"]} className="border-t px-2">
              {/* Materiais de TECIDO/FORRO — não existem num espelho de revenda. */}
              {!isComprado && (
                <AccordionItem value="mat">
                  <AccordionTrigger className="py-2 text-xs">1. Tecidos &amp; Forros</AccordionTrigger>
                  <AccordionContent>
                    {/* Exibição: TECIDO antes de FORRO (dono, ago/2026) — sort estável só na
                        renderização; o array (e os índices dos callbacks) não muda. */}
                    {[...slot.materiais.entries()]
                      .sort(([, a], [, b]) => (a.tipo === b.tipo ? 0 : a.tipo === "tecido" ? -1 : 1))
                      .map(([i, m]) => (
                      <MaterialBlock
                        key={m.id ?? i}
                        material={m}
                        comCard={!!slot.modelo_id}
                        grade={{ proporcoes: slot.proporcoes, tamanho_tipo: slot.tamanho_tipo, tamanhos: tamanhos ?? [] }}
                        estadoUi={estadoUi}
                        readOnly={soLeitura}
                        lacre={gradeLacrada ? lacre : undefined}
                        laneCategoriaId={slot.categoria_tecido_id ?? null}
                        paleta={paleta}
                        variantesGrupo={i === tec1Idx ? variantesGrupoT1 : undefined}
                        dist={distribuicaoLigada ? { ligado: true, t1: t1Variantes ?? [] } : undefined}
                        acaoExtra={distribuicaoLigada && ehTecido1(m) ? (
                          // Ruling do controlador (revisão T5/M1, fix1 · m2, fix2 · N3): este bloco vive dentro do
                          // fieldset (disabled=readOnly de página) do SheetContent — um <button> nativo aqui seria
                          // desabilitado mesmo sem `disabled` explícito, e a spec exige "ver e imprimir sem
                          // permissão". Mesmo padrão já usado em ImagePreview.tsx para escapar de um fieldset
                          // ancestral: `role="button"` (não elemento nativo) + tabIndex + Enter/Espaço. O visual
                          // usa `buttonVariants` (não classes copiadas à mão) — MESMA chamada (`outline`/`sm`) dos
                          // botões "+ tecido"/"+ forro" vizinhos, então a altura já bate (inclui `max-md:h-11` de
                          // toque). NÃO trava o ponteiro à força quando não há cores: o handler bloqueia o
                          // clique/tecla, e o `title` continua aparecendo no hover/foco; sem cor de hover no estado
                          // `aria-disabled` (`hover:!bg-transparent`/`hover:!text-muted-foreground` com `!important`
                          // — mesma convenção de cadastro.colaboradores.tsx — para vencer o `hover:bg-accent` do
                          // outline não-`!important` independente da ordem de fonte do Tailwind, lição do N2).
                          <div
                            role="button"
                            tabIndex={0}
                            aria-disabled={m.variantes.filter((v) => !v.oculta).length === 0}
                            onClick={() => { if (m.variantes.filter((v) => !v.oculta).length > 0) setDistOpen(true); }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                if (m.variantes.filter((v) => !v.oculta).length > 0) setDistOpen(true);
                              }
                            }}
                            title={m.variantes.filter((v) => !v.oculta).length === 0 ? "Adicione as cores do Tecido 1 antes de distribuir" : undefined}
                            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1 text-[11px]", m.variantes.filter((v) => !v.oculta).length === 0 && "cursor-not-allowed text-muted-foreground hover:!bg-transparent hover:!text-muted-foreground")}
                          >
                            <Store className="h-4 w-4" />Distribuir por loja
                          </div>
                        ) : undefined}
                        onChange={(nm) => {
                          const materiais = slot.materiais.slice();
                          materiais[i] = nm;
                          onChange({ ...slot, materiais });
                        }}
                        onRemove={() =>
                          onChange({ ...slot, materiais: renumMateriais(slot.materiais.filter((_, j) => j !== i)) })
                        }
                      />
                    ))}
                    {/* Adicionar tecido/forro some quando travado (lançado / na Explosão / custo fechado) — o card não recebe mais
                        o BOM do plano; qualquer novo material teria que ir pelo Planejamento/PCP/CAD. */}
                    {!soLeitura && (
                      <div className="mt-2 flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            onChange({
                              ...slot,
                              materiais: [...slot.materiais, novoMaterial(slot.materiais, "tecido", lossPadrao)],
                            })
                          }
                        >
                          + tecido
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            onChange({
                              ...slot,
                              materiais: [...slot.materiais, novoMaterial(slot.materiais, "forro", lossPadrao)],
                            })
                          }
                        >
                          + forro
                        </Button>
                      </div>
                    )}
                  </AccordionContent>
                </AccordionItem>
              )}
              <AccordionItem value="custo">
                <AccordionTrigger className="py-2 text-xs">2. Custo &amp; Preço</AccordionTrigger>
                <AccordionContent>
                  <CustoSection slot={slot} onChange={onChange} maoObraEstado={maoObraEstado} maoObraServico={maoObraServico} precoCard={precoCard} custoCardDetalhe={custoCardDetalhe}
                    precoTravado={travaIntegracao.has("preco_venda")} motivoPrecoTravado={TEXTO_PRECO_TRAVADO} />
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </>
        )}
        {/* est #14 (L7, P-135 B): o card saiu da coleção (ou foi excluído) e a vaga ficou com os materiais dele — nada
            some sozinho. O atalho tira só os materiais do RASCUNHO; grava no Salvar (Descartar volta). No FIM do card
            (fix round 1, B8): no topo ele empurrava as variantes e desalinhava o Modo Plano (linhas de altura fixa). */}
        {vagaComMateriaisDeCardQueSaiu(slot) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t px-2 py-1.5">
            <StatusBadge tone="warning" className="min-w-0 gap-1 whitespace-normal px-1.5 normal-case tracking-normal"
              title="Esta vaga era de um card que saiu desta coleção (ou foi excluído). Os materiais dele continuam aqui e contam na necessidade até você limpar.">
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
              <span>o card saiu desta coleção — vaga com materiais</span>
            </StatusBadge>
            {!paginaSoLeitura && (
              <Button type="button" variant="outline" size="sm" className="h-7 gap-1 px-2 text-[11px] max-md:h-11 max-md:text-sm"
                onClick={() => { onChange(limparMateriaisDaVaga(slot)); toast.info("Materiais tirados da vaga — grava ao Salvar."); }}>
                <Eraser className="h-3 w-3" /> limpar materiais
              </Button>
            )}
          </div>
        )}
      </div>

      {/* F1 C — trocar/remover o vínculo de OC do Desenvolvimento. Recalcula custo congelado (inv. 15) e reserva; após o corte
          (enviado_cad = `travado`) o aviso é explícito — o dono liberou, então só avisa (não bloqueia). */}
      <AlertDialog open={!!vinculoPend} onOpenChange={(o) => { if (!o && !reescreverVinculo.isPending) setVinculoPend(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {vinculoPend?.acao === "remover" ? `Remover o vínculo da ${vinculoPend.rotulo}?` : `Vincular a ${vinculoPend?.rotulo ?? "OC"}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {vinculoPend?.acao === "remover"
                ? "O custo do tecido deixa de ser congelado por esta OC e a reserva de metros é liberada e recalculada. As demais OCs vinculadas continuam."
                : "O custo do tecido passa a seguir esta OC e a reserva de metros é recalculada."}
              {travado && (
                <span className="mt-2 block font-medium text-amber-600 dark:text-amber-400">
                  Atenção: este modelo já foi enviado à Explosão (corte). Trocar/remover o vínculo vai recalcular o custo já congelado.
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reescreverVinculo.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant={vinculoPend?.acao === "remover" ? "destructive" : undefined}
              disabled={reescreverVinculo.isPending}
              onClick={() => { if (vinculoPend) reescreverVinculo.mutate(vinculoPend.ocIds); }}
            >
              {vinculoPend?.acao === "remover" ? "Remover" : "Vincular"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Limpar slot — VAGA: zera o rascunho local (mantém a vaga). CARD materializado: APAGA o
          modelo e a vaga vazia volta (aviso forte, pois é destrutivo de verdade). */}
      <AlertDialog open={confirmLimpar} onOpenChange={setConfirmLimpar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{slot.modelo_id ? "Apagar este card e voltar para vaga?" : "Limpar slot?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {slot.modelo_id
                ? "Isto APAGA o modelo deste card em definitivo — BOM, grade, SKU, custos e vínculos de OC são perdidos. A vaga vazia volta para a lista, na mesma posição. Não dá para desfazer."
                : "Zera os dados deste slot (tecidos, categoria, família, custos, nome…). A vaga continua na lista, vazia, na mesma posição. A limpeza é aplicada ao salvar o plano."}
            </AlertDialogDescription>
            {slot.modelo_id && ocDoCard !== null && (
              // A leitura dos pedidos de compra chegou com o diálogo já aberto e trouxe OC: o botão de apagar desabilita e a frase do dono explica (o banco recusaria de qualquer jeito).
              <p role="status" data-testid="aviso-excluir-card-com-oc" className="text-xs text-amber-800 dark:text-amber-200">{textoCardComOc(ocDoCard)}</p>
            )}
            {slot.modelo_id && portaoOc.aviso && (
              // Pedidos de compra ainda não conferidos (carregando ou erro de leitura): não oferece o apagar às cegas.
              <p role="status" data-testid="aviso-excluir-card-oc" className="text-xs text-amber-800 dark:text-amber-200">
                {portaoOc.aviso}
                {portaoOc.tentarDeNovo && <> <Button type="button" variant="outline" size="sm" className="ml-1" onClick={() => void cardsComOc.recarregar()}>Tentar de novo</Button></>}
              </p>
            )}
            {slot.modelo_id && gradeLacrada && (
              // O lacre chegou com o diálogo já aberto: o botão de apagar fica desabilitado e a frase explica (o banco recusaria de qualquer jeito).
              <p data-testid="aviso-excluir-card-lacrado" className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-500/40">
                <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                <span>{DICA_EXCLUIR_CARD_LACRADO}.</span>
              </p>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={virarVaga.isPending}>Cancelar</AlertDialogCancel>
            {slot.modelo_id ? (
              <AlertDialogAction variant="destructive" disabled={virarVaga.isPending || gradeLacrada || !portaoOc.liberado || ocDoCard !== null} title={gradeLacrada ? DICA_EXCLUIR_CARD_LACRADO : ocDoCard !== null ? textoCardComOc(ocDoCard) : (portaoOc.aviso ?? undefined)} onClick={(e) => { e.preventDefault(); if (gradeLacrada || !portaoOc.liberado || ocDoCard !== null) return; virarVaga.mutate(); }}>
                {virarVaga.isPending ? "Apagando…" : "Apagar e voltar para vaga"}
              </AlertDialogAction>
            ) : (
              <AlertDialogAction variant="destructive" onClick={limparSlot}>Limpar</AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {distOpen && (
        <DistribuirPorLojaDialog
          fonte={fonteDoSlot(slot, tamanhos ?? [])}
          readOnly={distSoLeitura}
          motivoSoLeitura={motivo ? `Card ${rotuloTravado(motivo)} — só leitura (ver e imprimir).` : textoLacre ?? "Só leitura (ver e imprimir)."}
          presentes={presentesColab ?? []}
          onFoco={onFocoDistribuicao}
          onSalvar={(resultado) => { onChange(aplicarDistribuicaoNoSlot(slot, resultado, tamanhos ?? [])); setDistOpen(false); }}
          onClose={() => setDistOpen(false)}
        />
      )}
    </>
  );
}
