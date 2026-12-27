import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ArrowLeft, BrushCleaning, ChevronRight, ClipboardList, CopyPlus, PanelLeft, Plus, ShoppingCart, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { AgrupamentoButton, FilterButton } from "@/components/shared/filters";
import { LupaProduto } from "@/components/shared/LupaProduto";
import { CLASSE_LINHA_CARDS, classeWrapperCard, comItem, itensLupaDosDrafts, reprovadosCardDosDrafts, semItem } from "@/lib/produto-foco";
import { useFocoProduto } from "@/hooks/useFocoProduto";
import { produtoPassaFiltroStatus } from "@/lib/kanban-card-selo";
import { RecolherMenu } from "@/components/plan-tecido/RecolherMenu";
import { useAgrupamentoState } from "@/hooks/useAgrupamentoState";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { ColabPresenceOverlay } from "@/components/shared/ColabPresenceOverlay";
import { ColabBanner } from "@/components/shared/ColabBanner";
import { useColabRegistro } from "@/hooks/useColabRegistro";
import { mergeDraft, type Conflito } from "@/lib/colab/merge";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import { useOrcamento } from "@/components/otb/orcamento";
import { DEFAULT_TAMANHOS } from "@/components/oc-p-acabado/shared";
import { ehRecusaExcluirProdutoComOcOuGradeReal, mensagemErro, mensagemLacrado } from "@/lib/erro-mensagem";
import { lacreDaLinha } from "@/lib/lacrado";
import { aplicarLacreNoMerge, ehRecusaExcluirCardLacrado, falhasMistasDoLote, textoGradeDesfeitaPeloLacre } from "@/lib/lacrado-telas";
import { aplicarOcNoMerge, textoGradeDesfeitaPelaOc } from "@/lib/grade-comprado-produto";
import { erroValidacao, produtosParaSalvar, baselinePatchDoServidor, elegiveisParaCriarCard, textoAvisoReprovadosPulados } from "@/components/produto-acabado/shared";
import type { EmpresaFornecedor } from "@/components/shared/FornecedorSelect";
import type { Opt, CatOpt, SubOpt, CorApelidoOpt } from "@/components/produto-acabado/shared";
import { ProdutoImportadoCard } from "./ProdutoImportadoCard";
import { fazerPedidoImportado, lerOcsDosProdutosImportados } from "./pedido";
import { PedidoOcLoteWizard } from "@/components/shared/PedidoOcLoteWizard";
import { TEXTO_CONFLITO_PEDIDO, type OcCriadaLote, type PedidoOc, type ProdutoPedido } from "@/lib/pedido-oc-lote";
import { EMBED_OC_ITEM_PI, nomeDoFornecedor, ocInfoDeItens, type OcItemEmbedRow } from "@/lib/oc-produto-vinculo";
import { useAuth } from "@/hooks/useAuth";
import { podeVerCustosServidor } from "@/lib/mao-obra";
import { podeVerPrecoVarejo, podeVerPrecoAtacado } from "@/lib/preco-permissao";
import { ResumoImportadoPanel } from "./ResumoImportadoPanel";
import { NovoProdutoImportadoDialog } from "./NovoProdutoImportadoDialog";
import { EditarMixDialog } from "@/components/plan-tecido/EditarMixDialog";
import { ReplicarImportadoDialog } from "./ReplicarImportadoDialog";
import {
  chaveDirty, emptyDraft, montarPayload, validarDraft, etapasComCotacaoRef, resolverTravaImportado, toastTravaImportado, aplicarResolucaoTrava,
  produtoPedidoImportado,
  acoplarParVarejo, acoplarParAtacado,
  aplicarResolucaoConflito, linhaResumoDeProduto,
  type ProdutoImportadoDraft, type VarianteImportadoDraft, type EtapaImportadoDraft, type StatusProduto,
} from "./shared";
import { resumoProduto } from "@/lib/produto-resumo";
import { ResumoVendaDuplo } from "@/components/shared/ResumoVendaDuplo";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { espelhoFotoDoModelo } from "@/lib/foto-principal";
import { useIntegracaoEstados } from "@/hooks/useIntegracaoEstado";
import { colunasTravadas, ehErroIntegracaoTravado, estadoIntegracaoFresco, invalidarEstadoSeTravado } from "@/lib/integracao/trava";
// Campos obrigatórios em 2 níveis (Deploy E, Task 10, PARTE II): a PRÉVIA do Salvar do produto (a conta pura mora em `./obrigatorios-pi` e `@/lib/obrigatorios/previa-produto`).
import { AvisoObrigatorios } from "@/components/shared/AvisoObrigatorios";
import { useObrigConfig } from "@/hooks/useObrigConfig";
import { ProdutoFaltamObrigatoriosError, ehProdutoFaltamObrigatorios, faltasDaRecusaDoProduto, linhasDoAvisoProduto } from "@/lib/obrigatorios/previa-produto";
import { criarLeitorFresco, exigidosDoProduto, portaoDaPrevia, previaComLeituraFresca, type ClienteFresco } from "@/lib/obrigatorios/leitura-fresca-card";
import { previaDoProdutoPi, unidadesDoSalvarPi, type ConfigObrigPi } from "./obrigatorios-pi";

type SubRow = { id: string; nome: string; ordem: number };

// F4a T4 — mapa de condições vazio ESTÁVEL (referência fixa: não invalida memos dos cards enquanto carrega).
const KANBAN_COND_VAZIO: Record<string, Record<string, boolean>> = {};
/** A recusa do último Salvar de um produto por campo obrigatório vazio. `origem "previa"`: o aviso se refaz AO VIVO (`exigidos`/`cond` = o que a prévia usou); `"banco"`: vale enquanto o produto não muda (`chave`). */
type RecusaObrig = { nome: string; faltam: string[]; origem: "previa" | "banco"; chave: string; exigidos?: string[]; cond?: Record<string, boolean> };
// Campos do draft que são ESPELHO só-leitura do card (não entram no `chaveDirty` nem no aviso de colab): o kanban (etapa) e a foto do espelho (`espelhoFoto`: anexar
// a foto do produto muda `modelos.fotos_modelo` pelo gatilho `_sync_foto_modelo_do_produto` — o rascunho adota o valor novo, mas isso NÃO é "outra pessoa mudou").
const CAMPOS_ESPELHO_SO_LEITURA: ReadonlySet<string> = new Set([
  "modeloStatusDev", "modeloStatusPlan", "modeloOrdemEnviada", "modeloOrigem", "modeloLancado", "modeloLacre", "espelhoFoto",
]);

// BUG-1 fix (colab Fase 3, achado QA task-25): `_salvar_produto_importado_core` APAGA e
// REINSERE `produto_importado_variantes`/`produto_importado_etapas` a cada save (estado
// completo — ver comentário na migration) — os `id`s de linha SEMPRE mudam, mesmo quando o
// CONTEÚDO é idêntico. `chaveDirty`/o merge colaborativo (`shared.ts`) comparam
// `variantes`/`etapas` como VALOR (array inteiro) — se o `select` trouxer `id` (via `(*)`), o
// pós-save (`salvarUmProduto`) e o refetch seguinte comparariam ids DIFERENTES para o MESMO
// conteúdo e o merge acusaria "outra pessoa mudou" no próprio save do usuário (banner +
// "alterações não salvas" perpétuos, nunca "Salvo"). Fix: o SELECT só traz os campos que o
// DRAFT de fato usa (nunca `id`/`tenant_id`/`produto_importado_id`/`created_at`) — mesmo
// padrão já usado por `produto-acabado/ProdutoAcabadoSheet.tsx` (`SELECT_PRODUTO`, variantes
// SEM `id`), que por isso NUNCA teve este bug. Usado nos 3 pontos que leem a linha completa
// (query da lista, resync do Limpar, reconciliação de P0409) — não duplicar a string.
// Tarefa 6 ("Tamanho em"): `tamanho_tipo` do PRODUTO já vem pelo `"*"` (coluna real de
// `produtos_importados`) — só o embed do modelo precisa da coluna nova + `modelo_skus(count)`
// (SKUs já gerados, aviso âmbar do card) — espelha `SELECT_PRODUTO` do Produto Acabado.
const SELECT_PRODUTO_IMPORTADO =
  "*, modelo_id, " +
  "variantes:produto_importado_variantes(ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao), " +
  "etapas:produto_importado_etapas(ordem, rotulo, base, percentual, data_vencimento, cotacao), " +
  // F4a T4: + os 5 campos do kanban do card (selo da etapa + "Mover para…"; espelho só-leitura, fora do `chaveDirty`).
  // + as 4 colunas de foto do card (espelho SÓ-LEITURA da foto do produto; `fontesDeProduto`, hierarquia de foto — fora do `chaveDirty`).
  "modelo:modelo_id(preco_venda, tamanho_tipo, linha_id, modelo_skus(count), status_desenvolvimento, status_planejamento, ordem_criacao_enviada, origem, lancado, lacrado, lacrado_em, lacrado_por_nome, fotos_modelo, croqui_url, desenho_tecnico_url, fotos_referencia)" +
  // [urg R13 T6] OC do produto = o ITEM dele (`oc_item`) + o cabeçalho + o nº de produtos da OC: o card mostra o chip e o assistente
  // sabe quem já tem OC. Fora do `chaveDirty`.
  ", " + EMBED_OC_ITEM_PI;

// Agrupamento das lanes do canvas — MESMO padrão combinável do Produto Acabado
// (`ProdutoAcabadoSheet.tsx`): "Grupo" e "Categoria" marcáveis juntos → lane por Grupo com
// sub-seções por Categoria dentro (aninhado, "Sem categoria" sempre por último); só um dos
// dois → lanes daquele nível; nenhum → lista plana "Todos". Persistido POR USUÁRIO no banco
// via `useAgrupamentoState` (segue o dispositivo).
type AgruparEstado = { grupo: boolean; categoria: boolean };

function useOpt(table: string) {
  return useQuery({
    queryKey: ["opt-produto-importado", table],
    queryFn: async () => {
      const { data, error } = await supabase.from(table as any).select("id, nome").order("nome");
      if (error) throw error;
      return (data ?? []) as unknown as Opt[];
    },
  });
}
function useOptCat(table: string, fk: string) {
  return useQuery({
    queryKey: ["opt-produto-importado-cat", table, fk],
    queryFn: async () => {
      const { data, error } = await supabase.from(table as any).select(`id, nome, ${fk}`).order("nome");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
}

/** Linha crua de `produtos_importados` — TODOS os escalares + variantes/etapas embedadas
 *  (`produto_importado_variantes`/`produto_importado_etapas`, FK `produto_importado_id`).
 *  A query tolera erro/tabela ausente e cai em lista vazia (empty-state "nenhum produto"
 *  em vez de travar a tela). */
type ProdutoImportadoRow = {
  id: string;
  rev: number;
  modelo_id: string | null;
  mix_id: string | null;
  nome: string;
  grupo_id: string | null;
  categoria_id: string | null;
  subcategoria1_id: string | null;
  subcategoria2_id: string | null;
  categoria_tecido_id?: string | null;
  material_aviamento_id?: string | null;
  colecao_id: string | null;
  subcolecao: string | null;
  semana: string | null;
  empresa_id: string | null;
  representante_id: string | null;
  ref_fornecedor: string | null;
  ref: string | null;
  composicao: string | null;
  foto_url: string | null;
  data_pedido: string | null;
  data_prevista: string | null;
  data_entrega: string | null;
  grade_proporcao: Record<string, number> | null;
  qtd_total: number | null;
  moeda_compra: string | null;
  moeda_intermediaria: string | null;
  valor_unitario_m1: number | null;
  cotacao_ref: number | null;
  peso_kg: number | null;
  transporte_m2: number | null;
  desconto_pct: number | null;
  cotacao_final: number | null;
  markup_atacado: number | null;
  markup_varejo: number | null;
  preco_atacado_fixo?: number | string | null;
  preco_varejo_fixo?: number | string | null;
  /** Tarefa 6 — "Tamanho em" do PRÓPRIO produto (coluna real, vem pelo `"*"`); null até tocado ou
   *  até o card nascer com ele (P-119 A). */
  tamanho_tipo?: string | null;
  /** Paridade PA/PI (Task 4) — status Pendente/Reprovado do produto SEM card (coluna nova, vem pelo `"*"`; types.ts ainda sem ela). */
  status?: string | null;
  /** Complemento "Linha sem card" — `produtos_importados.linha_id` (coluna nova, vem pelo `"*"`). */
  linha_id?: string | null;
  /** M-1 (Integração, Fix round 1) — embed `modelo:modelo_id(preco_venda, tamanho_tipo, modelo_skus(count))`
   *  (SELECT acima; os 2 campos novos são da Tarefa 6). */
  modelo?: {
    preco_venda: number | string | null; tamanho_tipo?: string | null; linha_id?: string | null; modelo_skus?: { count: number }[] | null;
    /** F4a T4 — kanban do card (só-leitura). */
    status_desenvolvimento?: string | null; status_planejamento?: string | null; ordem_criacao_enviada?: boolean | null;
    origem?: string | null; lancado?: boolean | null;
    /** Lacrado (dez/2026). */
    lacrado?: boolean | null; lacrado_em?: string | null; lacrado_por_nome?: string | null;
    /** Foto do card (hierarquia de foto) — só leitura. */
    fotos_modelo?: string[] | null; croqui_url?: string | null; desenho_tecnico_url?: string | null; fotos_referencia?: string[] | null;
  } | null;
  /** [urg R13 T6] embed `oc_item` — o item deste produto na OC (no máximo 1: gatilho de 1 OC por produto). */
  oc_item?: OcItemEmbedRow[] | null;
  variantes: (VarianteImportadoDraft & { ordem: number })[] | null;
  etapas: (EtapaImportadoDraft & { ordem: number })[] | null;
};

/** Mapeia uma linha crua do banco (com embeds) pro `ProdutoImportadoDraft` completo —
 *  variantes/etapas ordenadas por `ordem`; falta de variante/etapa cai no default do
 *  `emptyDraft` (nunca deixa o card sem nenhuma linha pra editar). */
function draftDeRow(r: ProdutoImportadoRow): ProdutoImportadoDraft {
  const base = emptyDraft(r.colecao_id, r.subcolecao);
  const variantes = [...(r.variantes ?? [])].sort((a, b) => a.ordem - b.ordem);
  const etapas = [...(r.etapas ?? [])].sort((a, b) => a.ordem - b.ordem);
  // "Tamanho em" (Tarefa 6): fonte de verdade = `modelos.tamanho_tipo` QUANDO o produto tem card
  // (P-119 A) — SEM card, cai no valor do próprio produto (`r.tamanho_tipo`, guardado até o card
  // nascer com ele). `tamanho_tipo_base` guarda o MESMO valor lido agora (nunca editado pela UI).
  const tamanhoTipo = ((r.modelo_id ? r.modelo?.tamanho_tipo : r.tamanho_tipo) ?? null) as "letra" | "numero" | null;
  const skusRow = Array.isArray(r.modelo?.modelo_skus) ? r.modelo.modelo_skus[0] : null;
  // Complemento "Linha também sem card": `produtos_importados.linha_id` (vem pelo `"*"`; fora do types.ts) é espelhado com `modelos.linha_id`.
  const linhaId: string | null = (r.linha_id ?? (r.modelo_id ? r.modelo?.linha_id : null)) ?? null;
  // Valor fora do CHECK (`pendente`/`reprovado`) vira null — nunca "inventa" um status.
  const statusProduto: StatusProduto | null = r.status === "pendente" || r.status === "reprovado" ? r.status : null;
  return {
    ...base,
    id: r.id,
    rev: Number(r.rev) || 0,
    modelo_id: r.modelo_id,
    mix_id: r.mix_id ?? null,
    nome: r.nome,
    grupo_id: r.grupo_id,
    categoria_id: r.categoria_id,
    subcategoria1_id: r.subcategoria1_id,
    subcategoria2_id: r.subcategoria2_id,
    categoria_tecido_id: r.categoria_tecido_id ?? null,
    material_aviamento_id: r.material_aviamento_id ?? null,
    colecao_id: r.colecao_id,
    subcolecao: r.subcolecao,
    semana: r.semana,
    empresa_id: r.empresa_id,
    representante_id: r.representante_id,
    ref_fornecedor: r.ref_fornecedor ?? "",
    ref: r.ref,
    composicao: r.composicao ?? "",
    foto_url: r.foto_url,
    data_pedido: r.data_pedido,
    data_prevista: r.data_prevista,
    data_entrega: r.data_entrega,
    grade_proporcao: r.grade_proporcao ?? {},
    qtd_total: Number(r.qtd_total) || 0,
    moeda_compra: r.moeda_compra ?? "RMB",
    moeda_intermediaria: r.moeda_intermediaria,
    valor_unitario_m1: Number(r.valor_unitario_m1) || 0,
    cotacao_ref: Number(r.cotacao_ref) || 0,
    peso_kg: Number(r.peso_kg) || 0,
    transporte_m2: Number(r.transporte_m2) || 0,
    desconto_pct: Number(r.desconto_pct) || 0,
    cotacao_final: Number(r.cotacao_final) || 0,
    markup_atacado: r.markup_atacado,
    markup_varejo: r.markup_varejo,
    preco_atacado_fixo: r.preco_atacado_fixo != null ? Number(r.preco_atacado_fixo) : null,
    preco_varejo_fixo: r.preco_varejo_fixo != null ? Number(r.preco_varejo_fixo) : null,
    modeloPrecoVenda: r.modelo?.preco_venda != null ? Number(r.modelo.preco_venda) : null,
    tamanho_tipo: tamanhoTipo,
    tamanho_tipo_base: tamanhoTipo,
    // Paridade PA/PI (Task 4): Linha = `produtos_importados.linha_id`, espelhada produto↔modelo (vale com ou sem card; o card herda a linha do produto), status = coluna do PRÓPRIO produto (só vale
    // sem card). A `*Base` guarda o MESMO valor lido agora (nunca editado pela UI) — o Salvar só manda a chave se mudou.
    linhaId,
    linhaIdBase: linhaId,
    statusProduto,
    statusProdutoBase: statusProduto,
    modeloSkusCount: skusRow ? Number(skusRow.count) || 0 : 0,
    // F4a T4 — kanban do espelho (só-leitura; fora do `chaveDirty`). Sem card (`modelo` null) = null/false.
    modeloStatusDev: r.modelo?.status_desenvolvimento ?? null,
    modeloStatusPlan: r.modelo?.status_planejamento ?? null,
    modeloOrdemEnviada: r.modelo?.ordem_criacao_enviada === true,
    modeloOrigem: r.modelo?.origem ?? null,
    modeloLancado: r.modelo?.lancado === true,
    modeloLacre: lacreDaLinha(r.modelo), // Lacrado (dez/2026): espelho só-leitura; trava SÓ a grade
    // Foto do espelho (as 4 colunas; só leitura, fora do `chaveDirty`/payload): a foto do card é `fontesDeProduto(foto_url, espelhoFoto)`.
    espelhoFoto: espelhoFotoDoModelo(r.modelo),
    oc: ocInfoDeItens(r.oc_item, "importado"),
    variantes: variantes.length > 0 ? variantes.map((v) => ({ ...v, _touched: false })) : base.variantes,
    // B2 (L8, P-207 A): produto sem etapas no banco (criado pelo Planejamento com `_etapas: []`, "Limpar", novo) recebe
    // as etapas PADRÃO — as de mercadoria já com a cotação de referência gravada (se houver), como uma etapa nova.
    etapas: etapas.length > 0 ? etapas : etapasComCotacaoRef(base.etapas, Number(r.cotacao_ref) || 0),
  };
}

let idSeq = 0;
const novoIdLocal = () => `novo-${Date.now()}-${idSeq++}`;

// Rótulo PT de cada campo de `chaveDirty` — consumido pelo `rotulo` do ColabBanner (colab Fase
// 3) pra formatar "Nome do produto · Campo" em cada linha de conflito pendente. Espelha
// `ROTULO_CAMPO_PA` (`ProdutoAcabadoSheet.tsx`), adaptado aos campos do Importado (moeda/
// cotação/frete/etapas em vez de valor_unitario/desconto/insumos).
const ROTULO_CAMPO_PI: Record<string, string> = {
  nome: "Nome", grupo_id: "Grupo", categoria_id: "Categoria", subcategoria1_id: "Subcategoria 1",
  subcategoria2_id: "Subcategoria 2", categoria_tecido_id: "Categoria do tecido", material_aviamento_id: "Material do aviamento", empresa_id: "Fornecedor", representante_id: "Representante",
  ref_fornecedor: "Ref. Fornecedor", ref: "REF", composicao: "Composição", foto_url: "Foto",
  data_pedido: "Data do pedido", data_prevista: "Data prevista", data_entrega: "Data de entrega",
  grade_proporcao: "Proporção da grade", qtd_total: "Quantidade total",
  moeda_compra: "Moeda de compra", moeda_intermediaria: "Moeda intermediária",
  valor_unitario_m1: "Valor unitário (M1)", cotacao_ref: "Cotação de referência",
  peso_kg: "Peso (kg)", transporte_m2: "Transporte (M2)", desconto_pct: "Desconto (%)",
  cotacao_final: "Cotação final", markup_atacado: "Markup Atacado", markup_varejo: "Markup Varejo",
  preco_atacado_fixo: "Valor atacado", preco_varejo_fixo: "Valor varejo",
  variantes: "Variantes", etapas: "Etapas de pagamento", tamanho_tipo: "Tamanho em", linhaId: "Linha", statusProduto: "Status",
};

/**
 * Sheet do planejador Produto Importado. Layout REFATORADO (set/2026) pra bater FIELMENTE
 * com `ProdutoAcabadoSheet.tsx`: canvas em 3 colunas (rail + aside de resumo fixo no desktop
 * + main), cards compactos de 420px em lanes por categoria/grupo (agrupamento combinável via
 * `AgrupamentoButton`), vagas do OTB (bloco único enxuto, ver `renderVagas` abaixo).
 * PERSISTÊNCIA REAL (Fase 1 backend): carrega `produtos_importados` com variantes+etapas
 * embedadas; Salvar chama `salvar_produto_importado` por produto; excluir chama
 * `excluir_produto_importado`. Ainda sem colab/DnD/multi-seleção/OC (Fase 2/3 — Produto
 * Importado não tem OC na Fase 1; rodapé só tem Subcoleções + Salvar).
 */
export function ProdutoImportadoSheet({ colecaoId, subInicial = null, focoProduto = null, onSubChange, onClose }: {
  colecaoId: string;
  subInicial?: string | null;
  /** `?focoProduto=<id>` da URL (lupa da lista de coleções): depois que os produtos carregam, abre a sub dele e destaca o card (1× por id). */
  focoProduto?: string | null;
  onSubChange?: (subId: string | null) => void;
  onClose: () => void;
}) {
  const [view, setView] = useState<"subcolecoes" | "canvas">("subcolecoes");
  const [subAtual, setSubAtual] = useState<{ id: string | null; nome: string | null } | null>(null);
  // F4a T5 — filtro "Status" do canvas (mesmo descritor do Plan. Tecido/Produto Acabado): default OCULTA reprovados (Dev OU
  // Planejamento); "todos" revela. Só decide o que RENDERIZA — o Salvar segue sobre `drafts`, nada é apagado.
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "sem_reprovado">("sem_reprovado");
  const [drafts, setDrafts] = useState<ProdutoImportadoDraft[]>([]);
  const [openCards, setOpenCards] = useState<Set<string>>(new Set());
  const [novoOpen, setNovoOpen] = useState(false);
  const [mixDialogOpen, setMixDialogOpen] = useState(false);
  const [resumoAberto, setResumoAberto] = useState(true);
  const [resumoMobileOpen, setResumoMobileOpen] = useState(false);
  // Seleção múltipla (por `d.id`) — barra de seleção sticky com a ação "Replicar card(s)"
  // (espelha `PlanTecidoSheet`, Plan. Tecido). `replicarPayload` guarda os ids ELEGÍVEIS
  // (já persistidos e com modelo_id) + o nº ignorados até o dialog confirmar o destino.
  const [selecao, setSelecao] = useState<Set<string>>(new Set());
  // [urg R13 T6] Assistente "Fazer pedido" (`PedidoOcLoteWizard`): `null` = fechado. A lista de produtos é um retrato do momento da
  // abertura (o assistente a congela); o que vale na hora de criar é o estado VIVO (`draftsRef`/`baselineRef`/`temConflitoRef`).
  const [pedidoLote, setPedidoLote] = useState<{ origem: "rodape" | "selecionados" | "card"; produtos: ProdutoPedido[]; jaTemOc: number } | null>(null);
  const { canView } = useAuth();
  const podeVerValores = podeVerCustosServidor(canView);
  // Permissão de preço (19/nov): varejo (`modeloPrecoVenda`) e atacado SEPARADOS e independentes de custos — o resumo de vendas mostra "—" SÓ no
  // canal sem permissão; o cálculo e o embed `modelo:modelo_id(preco_venda…)` NÃO mudam (leitura não trancada).
  const veVarejo = podeVerPrecoVarejo(canView);
  const veAtacado = podeVerPrecoAtacado(canView);
  const [replicarPayload, setReplicarPayload] = useState<{ produtoIds: string[]; modeloIds: string[]; nIgnorados: number } | null>(null);
  const [replicando, setReplicando] = useState(false);
  // Baseline de dirty POR PRODUTO (id → snapshot serializado dos campos de `chaveDirty`) —
  // espelha `ProdutoAcabadoSheet.tsx` (não é mais o `useDirtySnapshot` de 1 blob só).
  const [baseline, setBaseline] = useState<Record<string, string>>({});
  const [carregado, setCarregado] = useState(false);
  // Campos obrigatórios (Task 10): por produto, a recusa do último Salvar (prévia ou banco) — o aviso acima do rodapé é DERIVADO daqui no render (nada de efeito).
  const [recusasObrig, setRecusasObrig] = useState<Record<string, RecusaObrig>>({});
  const resolvedInicialRef = useRef({ done: false });
  const qc = useQueryClient();
  const navigate = useNavigate();
  // Presença por campo NO CANVAS (ring nos campos inline dos N cards abertos — molde do canvas do
  // Planejamento). Canal único por COLEÇÃO (colecaoId é prop deste Sheet); o `campoFocado` codifica
  // `card:<idDoCard>:<campo>` — namespaced pelo id do card, já que N cards editáveis ao mesmo tempo.
  const [campoFocadoCanvas, setCampoFocadoCanvas] = useState<string | null>(null);
  const colabScopeRef = useRef<HTMLElement>(null);
  // Merge de conflito colaborativo (Fase 3, set/2026 — molde = ProdutoAcabadoSheet.tsx, merge POR
  // PRODUTO num array). `baseServidorRef` guarda o último snapshot visto do servidor POR PRODUTO
  // (id → ProdutoImportadoDraft) — o "base" do merge 3-vias; `touched` é DERIVADO comparando
  // `chaveDirty(draft atual)` vs `chaveDirty(base)` no momento do merge. `conflitosPorProduto`
  // guarda os conflitos pendentes por produto — consumido pelo guard síncrono do save e pelo
  // `ColabBanner`.
  const baseServidorRef = useRef<Record<string, ProdutoImportadoDraft>>({});
  const [conflitosPorProduto, setConflitosPorProduto] = useState<Record<string, Conflito[]>>({});
  const [ultimoMergeColab, setUltimoMergeColab] = useState<{ atualizados: number; conflitos: number } | null>(null);
  const { presentes: presentesCanvas } = useColabRegistro({
    canal: `colab-prod-importado:${colecaoId}`,
    tabela: "produtos_importados",
    registroId: colecaoId,
    filtroColuna: "colecao_id",
    onMudancaServidor: () => qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] }),
    campoFocado: campoFocadoCanvas,
  });
  // Integração (F4) — Fix round 1 (I-1): UMA consulta por loja (mesma de useIntegracaoEstado, staleTime
  // 30s), indexada por modelo_id — usada pra resolver a trava DE CADA produto no momento do save (abaixo,
  // `salvarUmProduto`), nunca no render (a tela já usa isto no CARD, `ProdutoImportadoCard`, via o hook
  // singular — aqui é o mapa inteiro porque o Sheet salva N produtos de uma vez).
  const estadosIntegracao = useIntegracaoEstados();
  const agrup = useAgrupamentoState("produto-importado", ["categoria"]);
  const agrupar: AgruparEstado = { grupo: agrup.isOn("grupo"), categoria: agrup.isOn("categoria") };
  const setAgrupar = (patch: Partial<AgruparEstado>) => {
    const next = { ...agrupar, ...patch };
    agrup.set([next.grupo && "grupo", next.categoria && "categoria"].filter(Boolean) as string[]);
  };

  const { data: colecao } = useQuery({
    queryKey: ["colecao-nome", colecaoId],
    queryFn: async () => {
      const { data, error } = await supabase.from("colecoes").select("id, nome").eq("id", colecaoId).maybeSingle();
      if (error) throw error;
      return data as { id: string; nome: string } | null;
    },
  });

  const { data: subList = [], isSuccess: subListOk } = useQuery({
    queryKey: ["colecao-subcolecoes", colecaoId],
    queryFn: async () => {
      const { data, error } = await supabase.from("colecao_subcolecoes" as any).select("id, nome, ordem").eq("colecao_id", colecaoId).order("ordem");
      if (error) throw error;
      return (data ?? []) as unknown as SubRow[];
    },
  });

  // Vagas do OTB — mesmo bucket/queryKey compartilhado do Produto Acabado (`useOrcamento()`
  // + `orc.subcolecao`); "vagas = max(0, total-realizado)". `realizado` conta `modelos` da
  // subcoleção INTEIRA (todos os planejadores), não só os produtos deste.
  const orc = useOrcamento({ staleTime: 0, refetchOnWindowFocus: true, refetchOnMount: "always" });
  const bucketDe = (nome: string | null) => (nome ? orc.subcolecao(colecaoId, nome) : null);
  const vagasDe = (nome: string | null): number => {
    const b = bucketDe(nome);
    return b ? Math.max(0, b.total - b.realizado) : 0;
  };

  // Carrega os produtos COMPLETOS da coleção — escalares + variantes/etapas embedadas.
  // `as any` porque `produtos_importados` está fora do types.ts (igual ao padrão de
  // `ocs_p_acabado`/`produtos_acabados`). `retry:false` + tolerância a erro: se a tabela/RPC
  // ainda não estiver pronta em alguma loja, cai em lista vazia sem travar a tela.
  const produtosQuery = useQuery({
    queryKey: ["produtos-importados", colecaoId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("produtos_importados" as any)
        .select(SELECT_PRODUTO_IMPORTADO)
        .eq("colecao_id", colecaoId);
      if (error) throw error;
      return (data ?? []) as unknown as ProdutoImportadoRow[];
    },
    retry: false,
  });

  // F4a T4 — selo da etapa do kanban + "Mover para…" no card. Config da loja e condições em LOTE (1 chamada
  // `avaliar_condicoes_kanban` por coleção, NÃO uma por card) carregadas AQUI, sob queryKeys PRÓPRIAS desta tela
  // (nada de `tenant-plan-ficha-config`/`plan-kanban-cond`, que são por-modelo e do Planejamento). Cada
  // `ProdutoImportadoCard` só recebe o recorte e monta o selo (`useSeloMoverLote`) — zero fetch por card.
  const tenantIdKanban = useActiveTenantId();
  const { data: kanbanCfgRow, isSuccess: kanbanCfgOk, isError: kanbanCfgErro } = useQuery({
    queryKey: ["pi-kanban-config", tenantIdKanban],
    enabled: !!tenantIdKanban,
    queryFn: async () => {
      const { data, error } = await supabase.from("tenant_config").select("*").eq("tenant_id", tenantIdKanban).maybeSingle();
      if (error) throw error;
      return (data ?? null) as Record<string, unknown> | null;
    },
  });
  const kanbanCfg = useMemo(() => lerKanbanAutoConfig(kanbanCfgRow ?? null), [kanbanCfgRow]);
  // Só modelos COM card, enviados ao kanban e não lançados (os demais não têm posição no board: sem condição).
  const modeloIdsKanban = useMemo(
    () => [...new Set((produtosQuery.data ?? [])
      .filter((r) => r.modelo_id && r.modelo?.ordem_criacao_enviada === true && r.modelo?.lancado !== true)
      .map((r) => r.modelo_id as string))].sort(),
    [produtosQuery.data],
  );
  const { data: kanbanCondMapa, isSuccess: kanbanCondOk, isError: kanbanCondErro } = useQuery({
    queryKey: ["pi-kanban-cond", colecaoId, modeloIdsKanban],
    enabled: modeloIdsKanban.length > 0,
    // F4a L2: a chave inclui a lista de ids — sem isto, cada mudança da lista (criar card, mover, lançar) zerava o mapa e os
    // cards piscavam "Carregando regras". Mantém o mapa anterior até o novo chegar.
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
  // Campos obrigatórios (Task 10): config da loja para a PRÉVIA do Salvar. Lida por REF na hora do clique (o "Fazer pedido" salva depois de vários awaits: o closure do render que abriu o assistente estaria velho).
  // Só decide com a config PRONTA e sem erro (`exigidosDoProduto`); carregando ou com erro de leitura NÃO bloqueia — o banco decide.
  // O mapa `pi-kanban-cond` é só o PORTÃO (há algo exigido?): a conta decisiva lê o card AGORA (`leitura-fresca-card`), UMA ida para todos os produtos do lote.
  const obrigCfg = useObrigConfig(tenantIdKanban);
  const obrigRef = useRef<{ config: ConfigObrigPi; condMap: Record<string, Record<string, boolean>>; tenantId: string | null }>({ config: { pronto: false, erro: false, cfg: obrigCfg.cfg, kanbanCfg, kanbanCfgPronta: false }, condMap: KANBAN_COND_VAZIO, tenantId: null });
  obrigRef.current = { config: { pronto: obrigCfg.pronto, erro: obrigCfg.erro, cfg: obrigCfg.cfg, kanbanCfg, kanbanCfgPronta: kanbanCfgOk }, condMap: kanbanCondMap, tenantId: tenantIdKanban ?? null };
  const leitorFrescoRef = useRef<ReturnType<typeof criarLeitorFresco> | null>(null);
  if (!leitorFrescoRef.current) leitorFrescoRef.current = criarLeitorFresco(supabase as unknown as ClienteFresco, () => obrigRef.current.tenantId);

  const marcarProdutoLimpo = (d: ProdutoImportadoDraft) =>
    setBaseline((b) => (d.id ? { ...b, [d.id]: JSON.stringify(chaveDirty(d)) } : b));

  // Load inicial: seed normal (sem merge, sem conflito) — mesmo shape que alimenta `baseline`.
  // Refetch subsequente (Realtime, `onMudancaServidor` acima, OU invalidação "de fundo" após
  // criar/salvar): MERGE POR PRODUTO em vez de sobrescrever às cegas — espelha
  // `ProdutoAcabadoSheet.tsx` (ver comentário lá para o raciocínio completo). Rascunhos LOCAIS
  // (`id` null/"novo-...", nunca persistidos) nunca têm `base`/`fresh` — ficam de fora do merge,
  // sempre preservados como estão (o servidor não os conhece ainda).
  useEffect(() => {
    // Sucesso OU erro (tabela/RPC ainda não pronta): resolve como "sem produtos" e libera a
    // tela — nunca trava a navegação por causa disso.
    if (!produtosQuery.isSuccess && !produtosQuery.isError) return;
    const linhas = produtosQuery.data ?? [];
    const fresh: ProdutoImportadoDraft[] = linhas.map(draftDeRow);
    if (!carregado) {
      setDrafts(fresh);
      setBaseline(Object.fromEntries(fresh.filter((d) => d.id).map((d) => [d.id as string, JSON.stringify(chaveDirty(d))])));
      baseServidorRef.current = Object.fromEntries(fresh.filter((d) => d.id).map((d) => [d.id as string, d]));
      setCarregado(true);
      return;
    }
    const freshById = new Map(fresh.filter((d) => d.id).map((d) => [d.id as string, d]));
    let totalAtualizados = 0;
    let espelhoMudou = false;
    const novosConflitos: Record<string, Conflito[]> = {};
    // IDs que PASSARAM pelo merge nesta rodada — só esses podem ter o conflito RECONSTRUÍDO.
    const idsProcessados = new Set<string>();
    const proximosDrafts: ProdutoImportadoDraft[] = [];
    for (const draft of drafts) {
      if (!draft.id || draft.id.startsWith("novo-")) { proximosDrafts.push(draft); continue; } // rascunho local — fora do merge
      const base = baseServidorRef.current[draft.id];
      const fr = freshById.get(draft.id);
      if (!base || !fr) {
        if (fr) proximosDrafts.push(draft); // base ainda não seedada (produto nasceu agora)
        else if (JSON.stringify(chaveDirty(draft)) === baseline[draft.id]) continue; // limpo → some
        else {
          // Tinha edição pendente num produto que sumiu no servidor — sinaliza e MANTÉM o card.
          idsProcessados.add(draft.id);
          novosConflitos[draft.id] = [{ path: "__produto__", meu: "suas edições", dele: null }];
          proximosDrafts.push(draft);
        }
        continue;
      }
      idsProcessados.add(draft.id);
      const touched = new Set(
        (Object.keys(chaveDirty(draft)) as (keyof ReturnType<typeof chaveDirty>)[]).filter(
          (k) => JSON.stringify((chaveDirty(draft) as any)[k]) !== JSON.stringify((chaveDirty(base) as any)[k]),
        ),
      );
      const m0 = mergeDraft({ base: base as any, draft: draft as any, fresh: fr as any, touched });
      // M-3 (Fix round 1)/N-2 (Fix round 2): o merge genérico trata preco_varejo_fixo/markup_varejo (e
      // o par do atacado) como campos independentes — acopla os 2 pares AQUI, no MESMO ponto que decide
      // o conjunto de conflitos deste produto (ver comentário completo em `acoplarParVarejo`, shared.ts).
      // N-2: passa `draft`/`fr` explícitos (não só `m0.valor` pós-merge) — o campo espelhado do par usa
      // meu=draft[campo]/dele=fresh[campo], nunca o valor/campo do OUTRO lado do par.
      const mVarejo = acoplarParVarejo({ valor: m0.valor as any, conflitos: m0.conflitos, draft: draft as any, fresh: fr as any });
      const mFinal = acoplarParAtacado({ valor: mVarejo.valor, conflitos: mVarejo.conflitos, draft: draft as any, fresh: fr as any });
      const m = { ...m0, valor: mFinal.valor, conflitos: mFinal.conflitos };
      // LACRADO (dez/2026), achado I1: outra pessoa FECHOU o produto enquanto a grade dele estava em edição aqui — o lacre chega pela releitura. A GRADE volta ao valor salvo (qtd total, proporção, qtd e
      // distribuição por cor; só isso) e o resto da edição continua; 1 aviso com o nome de quem fechou. Os conflitos que esses campos dariam somem (o rascunho passou a ser o do servidor neles).
      const lac = aplicarLacreNoMerge(m as { valor: ProdutoImportadoDraft; conflitos: Conflito[] }, base as ProdutoImportadoDraft, fr as ProdutoImportadoDraft);
      if (lac.aviso) {
        m.valor = lac.valor as typeof m.valor;
        m.conflitos = lac.conflitos;
        toast.warning(textoGradeDesfeitaPeloLacre({ produto: draft.nome, porNome: lac.aviso.porNome }));
      }
      // E2 (grade em mão dupla), achado I-3: outra pessoa VINCULOU a OC (ou o item foi recebido) enquanto a grade estava em edição aqui — mesmo molde do lacre: a grade volta ao valor salvo e o resto da edição continua; 1 aviso.
      const ocm = aplicarOcNoMerge(m as { valor: ProdutoImportadoDraft; conflitos: Conflito[] }, base as ProdutoImportadoDraft, fr as ProdutoImportadoDraft);
      if (ocm.aviso) {
        m.valor = ocm.valor as typeof m.valor;
        m.conflitos = ocm.conflitos;
        toast.warning(textoGradeDesfeitaPelaOc({ produto: draft.nome, dono: ocm.aviso.dono }));
      }
      // F4a T4 — o espelho do card (etapa do kanban e foto) é só-leitura e muda quando EU movo o card ou anexo a foto (ou outra pessoa/o motor):
      // o rascunho adota o valor novo (selo/foto certos), mas NÃO conta como "atualizado por outra pessoa" (sem o aviso do banner).
      const atualizadosReais = m.atualizados.filter((k) => !CAMPOS_ESPELHO_SO_LEITURA.has(k));
      if (atualizadosReais.length > 0) totalAtualizados++;
      else if (m.atualizados.length > 0) espelhoMudou = true;
      if (m.conflitos.length > 0) novosConflitos[draft.id] = m.conflitos; // ausência = convergiu → poda
      // rev nunca é "tocado" (não está em chaveDirty) — sempre adota o do fresh.
      proximosDrafts.push({ ...(m.valor as ProdutoImportadoDraft), rev: fr.rev });
    }
    // Produtos novos no servidor (criado por outra aba) que eu ainda não tenho localmente.
    const idsNovosDoServidor: string[] = [];
    for (const fr of fresh) {
      if (fr.id && !drafts.some((d) => d.id === fr.id)) { proximosDrafts.push(fr); idsNovosDoServidor.push(fr.id); }
    }
    baseServidorRef.current = Object.fromEntries(fresh.filter((d) => d.id).map((d) => [d.id as string, d]));

    // Fix round 1 (review Opus, M1 — mesmo padrão do ProdutoAcabadoSheet.tsx): re-baseline pelo
    // SERVIDOR para todo id processado + os novos que apareceram agora. Sem isto, um produto sem
    // edição minha (ex.: `_touched` de uma variante volta a `false` pós-save, achado do review)
    // ficava "phantom dirty" contra o baseline velho e era reenviado no próximo Salvar.
    setBaseline((b) => ({
      ...b,
      ...baselinePatchDoServidor(idsProcessados, freshById, chaveDirty),
      ...baselinePatchDoServidor(idsNovosDoServidor, freshById, chaveDirty),
    }));

    // Conflitos: RECONSTRÓI o conjunto p/ os produtos processados — mantém quem ainda conflita,
    // REMOVE quem convergiu (o servidor passou a coincidir com o meu draft SEM eu ter clicado
    // "resolver"). ⚠️ Isto roda SEMPRE, fora do early-return abaixo — espelha EXATAMENTE
    // `ProdutoAcabadoSheet.tsx` (comentário "Conflitos: RECONSTRÓI o conjunto" lá): um
    // conflito-fantasma faz `temConflitoPendente` travar o Salvar mesmo quando `drafts` não mudou
    // nesta passada. NÃO usar spread-merge (`{...prev, ...novos}`) — isso nunca remove a chave
    // convergida. Produtos NÃO processados (rascunho local/outra subcoleção) preservam o conflito
    // que já tinham.
    setConflitosPorProduto((prev) => {
      const next = { ...prev };
      let mudou = false;
      for (const id of idsProcessados) {
        const cs = novosConflitos[id];
        if (cs && cs.length > 0) {
          if (next[id] !== cs) { next[id] = cs; mudou = true; }
        } else if (next[id]) {
          delete next[id]; mudou = true;
        }
      }
      return mudou ? next : prev;
    });

    const totalConflitos = Object.values(novosConflitos).reduce((a, c) => a + c.length, 0);
    if (totalAtualizados === 0 && totalConflitos === 0 && !espelhoMudou) return; // sem mudança em drafts — não perturba
    setDrafts(proximosDrafts);
    if (totalAtualizados === 0 && totalConflitos === 0) return; // só o ESPELHO do card mudou (etapa do kanban e/ou foto): sem aviso de colaboração
    setUltimoMergeColab({ atualizados: totalAtualizados, conflitos: totalConflitos });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produtosQuery.isSuccess, produtosQuery.isError, produtosQuery.data]);

  // Resolve a subcoleção da URL (deep-link) uma vez, assim que a lista carregar — mesmo
  // padrão do Produto Acabado (`ProdutoAcabadoSheet.tsx`).
  useEffect(() => {
    if (subInicial == null || resolvedInicialRef.current.done) return;
    if (subInicial === "none") {
      resolvedInicialRef.current.done = true;
      setSubAtual({ id: null, nome: null });
      setView("canvas");
      return;
    }
    const found = subList.find((s) => s.id === subInicial);
    if (found) {
      resolvedInicialRef.current.done = true;
      setSubAtual({ id: found.id, nome: found.nome });
      setView("canvas");
    }
  }, [subInicial, subList]);

  // ── Opções (taxonomia, cores, fornecedores, tamanhos) — mesmas tabelas do Produto Acabado. ──
  const { data: grupos = [] } = useOpt("grupos_produto");
  const { data: categorias = [] } = useOptCat("categorias_produto", "grupo_id") as { data: CatOpt[] };
  const { data: subcats1 = [] } = useOptCat("subcategorias1_produto", "categoria_id") as { data: SubOpt[] };
  const { data: subcats2 = [] } = useOptCat("subcategorias2_produto", "categoria_id") as { data: SubOpt[] };
  const { data: categoriasTecido = [] } = useOpt("categorias_tecido");
  const { data: materiaisAviamento = [] } = useOpt("materiais_aviamento");
  const { data: cores = [] } = useOpt("cores");
  const { data: coresApelido = [] } = useOptCat("cores_apelido", "cor_base_id") as { data: CorApelidoOpt[] };
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-options", "produto-importado-planner"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id, nome_fantasia, representantes(id, nome)").eq("tipo", "material").order("nome_fantasia");
      if (error) throw error;
      return (data ?? []) as EmpresaFornecedor[];
    },
  });
  const { data: tamanhos = DEFAULT_TAMANHOS } = useQuery({
    queryKey: ["tenant-config-tamanhos-produto-importado"],
    queryFn: async () => {
      const { data } = await supabase.rpc("get_user_tenant_id" as any);
      if (!data) return DEFAULT_TAMANHOS;
      const { data: cfg } = await supabase.from("tenant_config").select("tamanhos_grade").eq("tenant_id", data as string).maybeSingle();
      const raw = (cfg as any)?.tamanhos_grade;
      return Array.isArray(raw) && raw.length > 0 ? raw.map(String) : DEFAULT_TAMANHOS;
    },
  });
  const categoriaNome = useCallback((id: string | null) => categorias.find((c) => c.id === id)?.nome ?? "?", [categorias]);
  const grupoNome = useCallback((id: string | null) => grupos.find((g) => g.id === id)?.nome ?? "?", [grupos]);
  // Estado combinável: NENHUM marcado → lista plana "Todos"; os dois marcados → Grupo ›
  // Categoria aninhado (lane de TOPO = Grupo, sub-seção = Categoria).
  const semAgrupamento = !agrupar.grupo && !agrupar.categoria;
  const agrupamentoAninhado = agrupar.grupo && agrupar.categoria;
  const nivelMacro: "categoria" | "grupo" = agrupar.grupo ? "grupo" : "categoria";
  const macroNome = nivelMacro === "grupo" ? grupoNome : categoriaNome;
  const macroFallback = nivelMacro === "grupo" ? "Sem grupo" : "Sem categoria";
  const macroCampo = useCallback(
    (p: ProdutoImportadoDraft) => (nivelMacro === "grupo" ? p.grupo_id : p.categoria_id),
    [nivelMacro],
  );

  // dirty: qualquer draft (local ou persistido) cujo `chaveDirty` diverge do baseline daquele
  // id — rascunho local ("novo-...") nunca tem baseline (`undefined`), então qualquer rascunho
  // recém-criado já é dirty (mesma semântica de antes: um card novo pede salvamento).
  const dirty = drafts.some((d) => JSON.stringify(chaveDirty(d)) !== (d.id ? baseline[d.id] : undefined));
  // Item 7 (espelha P.Acabado): QUALQUER produto com conflito pendente barra Salvar/Fazer pedido.
  const temConflitoPendente = Object.values(conflitosPorProduto).some((cs) => cs.length > 0);
  // [urg R13] leituras VIVAS para o laço do pedido em lote (vários awaits depois do clique): o closure do render que abriu o
  // diálogo ficaria velho. Atribuídas a cada render.
  const draftsRef = useRef<ProdutoImportadoDraft[]>([]);
  draftsRef.current = drafts;
  const baselineRef = useRef<Record<string, string>>({});
  baselineRef.current = baseline;
  const temConflitoRef = useRef(false);
  temConflitoRef.current = temConflitoPendente;
  const fecharDeVez = () => {
    setBaseline((b) => ({ ...b, ...Object.fromEntries(drafts.filter((d) => d.id).map((d) => [d.id as string, JSON.stringify(chaveDirty(d))])) }));
    onClose();
  };
  // Só o fechar do Sheet pergunta "Descartar alterações?" aqui (`requestClose`/`confirm`). Trocar de subcoleção NUNCA perguntou — nem pelo clique no card da
  // subcoleção nem pela lupa (R20 da revisão final do lote 61): os rascunhos de várias subs ficam até o Salvar, então este Sheet não tem "reverter rascunhos".
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose: fecharDeVez });

  const patchDraft = (id: string, patch: Partial<ProdutoImportadoDraft>) =>
    setDrafts((ds) => ds.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  // Excluir: rascunho local (id "novo-...", nunca salvo) só sai do estado; produto que JÁ
  // existe no banco passa pela RPC com guarda antes de sair da tela.
  const excluirMut = useMutation({
    mutationFn: async (id: string) => {
      if (!id.startsWith("novo-")) {
        const { error } = await supabase.rpc("excluir_produto_importado" as any, { _produto_id: id });
        if (error) throw error;
      }
      return id;
    },
    onSuccess: (id) => {
      setDrafts((ds) => ds.filter((d) => d.id !== id));
      qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
    },
    onError: (e: any) => {
      toast.error(mensagemErro(e, "Falha ao excluir.")); // `erro-mensagem.ts` traduz `lacrado_card_excluir` (quem fechou + o produto)
      // O lacre chegou DEPOIS de a tela abrir: relê a lista (o lacre vem junto e "Excluir produto" passa a vir desabilitado); nada some.
      // Mesma coisa para a OC e a grade real (tela velha: a OC chegou ou o item foi recebido depois de a tela abrir): a recusa é do banco (`produto_com_grade_real` / "Desvincule a OC …"), a lista é relida.
      if (ehRecusaExcluirCardLacrado(e) || ehRecusaExcluirProdutoComOcOuGradeReal(e)) void qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
    },
  });
  const removeDraft = (id: string) => excluirMut.mutate(id);

  // "Limpar card" (#4c): zera o rascunho mantendo o card na lista. Rascunho LOCAL ("novo-") =
  // reset só no estado (nada no banco); PERSISTIDO = RPC dedicada (o save usa COALESCE e não
  // zeraria o nome). Preserva id/colecao/subcolecao/modelo_id(null)/mix_id/ref.
  const limparMut = useMutation({
    mutationFn: async (d: ProdutoImportadoDraft) => {
      if (d.id && !d.id.startsWith("novo-")) {
        const { error } = await supabase.rpc("limpar_produto_importado" as any, { _produto_id: d.id });
        if (error) throw error;
        // D35: "Limpar card" (ação confirmada, imediata) também tira o preço FIXO dos 2 canais — senão ele sobreviveria.
        const { error: fixoErr } = await supabase.rpc("salvar_precos_fixo_produto_importado" as any, {
          _produto_id: d.id, _tocar_atacado: true, _preco_atacado_fixo: null, _tocar_varejo: true, _preco_varejo_fixo: null,
        });
        if (fixoErr) {
          // Fix round 1 (M-2, ruling da revisão): a 1ª RPC (`limpar_produto_importado`) JÁ COMITOU —
          // o banco está limpo e o `rev` já bumpou. Se pararmos aqui, o rascunho/rev locais ficam
          // desatualizados e o PRÓXIMO Salvar deste produto compara `_rev_base` contra um valor velho
          // → P0409 FALSO (não é conflito de outra pessoa, é o meu próprio "Limpar" que o UPDATE local
          // não viu). Marca o erro com um id de resync — o `onError` abaixo refaz a leitura E o rev
          // ANTES de mostrar o toast, então o card nunca fica "meio limpo" sem eco na tela.
          (fixoErr as any).idParaResync = d.id;
          throw fixoErr;
        }
      }
      return d;
    },
    onSuccess: (d) => {
      // Estado zerado = card recém-criado (emptyDraft: 1 variante + 3 etapas default), preservando
      // a identidade (id/modelo_id/mix_id/ref). A RPC zera as moedas p/ RMB/USD (default do emptyDraft),
      // então banco e front ficam COERENTES (achado D2).
      // Colab (Fase 3): `limpar_produto_importado` bumpa `rev` no servidor por fora do
      // `salvar_produto_importado` (RPC dedicada, sem `_rev_base`) — sem resincronizar
      // `baseServidorRef`/`rev` aqui, o PRÓXIMO save deste produto mandaria um `rev` local
      // velho e tomaria um P0409 FALSO (não é conflito de outra pessoa, é o meu próprio bump
      // do Limpar). SELECT pontual do rev novo, mesmo padrão de `salvarUmProduto` (espelha
      // o `onLimpo` do `ProdutoAcabadoSheet.tsx`).
      const vazio = emptyDraft(d.colecao_id, d.subcolecao);
      const persistido = !!d.id && !d.id.startsWith("novo-");
      // Linha/Status: `_limpar_produto_importado_core` (migration 20261118140000) ZERA `produtos_importados.linha_id` — `vazio` já traz
      // `linhaId`/`linhaIdBase` = null (rebaseline dos dois lados, senão a tela mostraria a Linha antiga com o banco em null).
      // O status Pendente/Reprovado o banco NÃO limpa: preserva draft + base.
      const limpo: ProdutoImportadoDraft = {
        ...vazio, id: d.id, rev: d.rev, modelo_id: d.modelo_id ?? null, mix_id: d.mix_id ?? null, ref: d.ref ?? null,
        linhaId: null, linhaIdBase: null, statusProduto: d.statusProduto, statusProdutoBase: d.statusProdutoBase,
      };
      setDrafts((ds) => ds.map((x) => (x.id === d.id ? limpo : x)));
      // Persistido: o produto já está limpo no banco → rebaseline p/ o Sheet não ficar "sujo"
      // por um estado já salvo (achado C4/D2). Local ("novo-"): segue como rascunho não salvo.
      if (persistido) {
        marcarProdutoLimpo(limpo);
        void supabase.from("produtos_importados" as any).select("rev").eq("id", d.id as string).maybeSingle().then(({ data }) => {
          const revNovo = data ? Number((data as any).rev) || 0 : limpo.rev;
          const sincronizado = { ...limpo, rev: revNovo };
          baseServidorRef.current = { ...baseServidorRef.current, [d.id as string]: sincronizado };
          setDrafts((ds) => ds.map((x) => (x.id === d.id ? { ...x, rev: revNovo } : x)));
        });
        qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
      }
      toast.success("Card limpo.");
    },
    onError: async (e: any) => {
      const idParaResync = e?.idParaResync as string | undefined;
      if (idParaResync) {
        // M-2: `limpar_produto_importado` já comitou (o card está limpo no banco) — resincroniza o
        // rascunho local, `rev` E `baseServidorRef` a partir do servidor (mesmo SELECT+embed da tela)
        // ANTES de avisar, pra o próximo Salvar não bater P0409 contra um rev velho nem a tela ficar
        // "meio limpa" sem eco. Mensagem específica (não a genérica "Falha ao limpar" — o card FOI
        // limpo, só o preço fixo não).
        try {
          const { data } = await supabase
            .from("produtos_importados" as any)
            .select(SELECT_PRODUTO_IMPORTADO)
            .eq("id", idParaResync)
            .maybeSingle();
          if (data) {
            const fresh = draftDeRow(data as unknown as ProdutoImportadoRow);
            baseServidorRef.current = { ...baseServidorRef.current, [idParaResync]: fresh };
            marcarProdutoLimpo(fresh);
            setDrafts((ds) => ds.map((x) => (x.id === idParaResync ? fresh : x)));
          }
        } catch {
          // resync melhor-esforço — se falhar também, o próximo merge/refetch geral ainda corrige.
        }
        toast.error("Card limpo, mas o preço fixo não foi apagado — tente de novo.");
        return;
      }
      toast.error(mensagemErro(e, "Falha ao limpar."));
    },
  });
  const limparDraft = (d: ProdutoImportadoDraft) => limparMut.mutate(d);
  // Um card aberto por vez (feedback do dono: cards abertos ficavam gigantes empilhados). Abrir
  // um fecha os demais — o card fechado é compacto (só o header-resumo).
  // Abre/fecha um card. Permite VÁRIOS abertos (necessário p/ o "Expandir todos" do RecolherMenu).
  const toggleCard = (id: string) => setOpenCards((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // Lanes (agrupamentos) recolhidas — Set de laneKey ("__sem__" p/ null). Vazio = todas expandidas.
  const [lanesRecolhidas, setLanesRecolhidas] = useState<Set<string>>(new Set());
  const laneRecolhida = (laneKey: string | null) => lanesRecolhidas.has(laneKey ?? "__sem__");
  const toggleLane = (laneKey: string | null) => setLanesRecolhidas((s) => { const k = laneKey ?? "__sem__"; const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const toggleSel = (id: string) => setSelecao((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  // "Replicar card(s)" — só produtos JÁ PERSISTIDOS (id não-local) e MATERIALIZADOS (modelo_id
  // preenchido) são elegíveis; a RPC ignora silenciosamente quem não tem card, mas contamos
  // aqui pra avisar ANTES (nIgnorados). Abre o dialog de destino (coleção/subcoleção).
  function handleReplicarClick() {
    const selecionados = drafts.filter((d) => d.id && selecao.has(d.id));
    const elegiveis = selecionados.filter((d) => d.id && !d.id.startsWith("novo-") && !!d.modelo_id);
    const produtoIds = elegiveis.map((d) => d.id as string);
    const nIgnorados = selecionados.length - elegiveis.length; // rascunho local não-salvo OU sem card no Planejamento
    if (produtoIds.length === 0) {
      toast.error("Selecione ao menos um produto materializado (com card no Planejamento) para replicar.");
      return;
    }
    setReplicarPayload({ produtoIds, modeloIds: elegiveis.map((d) => d.modelo_id as string), nIgnorados });
  }

  async function confirmarReplicar(destinoColId: string, destinoSubId: string | null) {
    const payload = replicarPayload;
    if (!payload) return;
    setReplicando(true);
    try {
      const { data, error } = await supabase.rpc("replicar_produtos_importados" as any, {
        _destino_colecao_id: destinoColId,
        _destino_subcolecao_id: destinoSubId,
        _produto_ids: payload.produtoIds,
      });
      if (error) throw error;
      const res = (data ?? []) as { origem_produto_id: string; novo_produto_id: string; novo_modelo_id: string }[];
      for (const cid of new Set([destinoColId, colecaoId])) {
        void qc.invalidateQueries({ queryKey: ["produtos-importados", cid] });
        void qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
      }
      qc.invalidateQueries({ queryKey: ["versoes-familia"] }); // P-152: a lista de versões mudou
      setReplicarPayload(null);
      setSelecao(new Set());
      toast.success(`${res.length} card(s) replicado(s).`);
    } catch (e) {
      toast.error(mensagemErro(e, "Falha ao replicar"));
    } finally {
      setReplicando(false);
    }
  }

  // "Criar card(s) no Planejamento" (ação em massa) — materializa o espelho `modelos` dos
  // selecionados JÁ PERSISTIDOS que ainda NÃO têm card (modelo_id nulo). Só depois de virar card o
  // produto pode ser replicado (versionamento) e aparece no Planejamento de Produto.
  // Tarefa 5/6: `_criar_card_produto_importado_core`/`_lote_core` materializam o modelo a partir da
  // linha SALVA do produto (`tamanho_tipo` inclusive, P-119 A) — um rascunho JÁ PERSISTIDO mas sujo
  // (ex.: "Tamanho em" trocado sem clicar Salvar) nasceria o card com o valor VELHO. Salva os
  // selecionados sujos ANTES, mesmo precedente do "Fazer pedido" (ProdutoAcabadoSheet, item 4a).
  // Rascunhos LOCAIS ("novo-...", nunca persistidos) continuam de fora — seguem pedindo Salvar antes
  // (comportamento de sempre, `nLocais`).
  async function criarCardsClick() {
    const selecionados = drafts.filter((d) => d.id && selecao.has(d.id));
    // Paridade PA/PI: reprovado NÃO vira card (gate no servidor, P0001 `produto_reprovado_sem_card:`) e o lote é TUDO-OU-NADA —
    // então os reprovados saem ANTES do RPC e a pessoa é avisada (o P0001 fica de rede de segurança). Rascunho local ("novo-…") fica de fora.
    const { elegiveis: idsSemCard, reprovados: idsReprovados } = elegiveisParaCriarCard(
      selecionados.filter((d) => d.id && !d.id.startsWith("novo-")),
    );
    const nLocais = selecionados.filter((d) => !d.id || d.id.startsWith("novo-")).length;
    if (idsSemCard.length === 0) {
      if (idsReprovados.length > 0) toast.warning(textoAvisoReprovadosPulados(idsReprovados.length));
      else toast.info(nLocais > 0 ? "Salve os rascunhos antes de criar o card." : "Os selecionados já têm card no Planejamento.");
      return;
    }
    // Fix round (I-1): guard SÍNCRONO — QUALQUER selecionado com conflito pendente bloqueia o
    // lote inteiro ANTES de qualquer RPC (mesma classe de risco do Salvar em lote).
    if (selecionados.some((d) => d.id && (conflitosPorProduto[d.id]?.length ?? 0) > 0)) {
      toast.error("Há conflitos de edição pendentes nos selecionados — resolva-os antes de criar o(s) card(s).");
      return;
    }
    setReplicando(true);
    try {
      const sujos = selecionados.filter(
        (d) => d.id && idsSemCard.includes(d.id) && JSON.stringify(chaveDirty(d)) !== baseline[d.id as string],
      );
      for (const d of sujos) await salvarUmProduto(d);
      const { data, error } = await supabase.rpc("criar_cards_produto_importado" as any, { _produto_ids: idsSemCard });
      if (error) throw error;
      const res = (data ?? []) as { produto_id: string; modelo_id: string }[];
      void qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
      void qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
      setSelecao(new Set());
      toast.success(`${res.length} card(s) criado(s) no Planejamento.`);
      if (idsReprovados.length > 0) toast.warning(textoAvisoReprovadosPulados(idsReprovados.length));
    } catch (e) {
      toast.error(mensagemErro(e, "Falha ao criar card(s)"));
    } finally {
      setReplicando(false);
    }
  }

  const produtosDeSub = (nome: string | null) => drafts.filter((d) => (d.subcolecao ?? null) === nome);

  // ── Fazer pedido ([urg R13 T6]) ──────────────────────────────────────────────────────────────────────────────────────
  // UM assistente para os 3 caminhos (rodapé = compra total da subcoleção, barra de selecionados e o botão do card = 1 produto,
  // P-363). Agrupa por fornecedor E moeda, mostra a prévia e cria TODAS as OCs numa transação (`fazer_pedido_importado`); moeda,
  // cotações e etapas vêm do 1º produto de cada OC. O servidor monta o item a partir do produto SALVO — por isso o produto com edição
  // pendente (ou ainda rascunho local "novo-…") é salvo ANTES (`salvarUmProduto`, a mesma função do Salvar).
  const grupoNomeDe = (grupoId: string | null) => grupos.find((g) => g.id === grupoId)?.nome ?? "";
  const abrirPedidoLote = (origem: "rodape" | "selecionados" | "card", idDoCard?: string) => {
    const base = origem === "rodape"
      ? produtosSub.filter((d) => !d.oc)
      : origem === "card" ? drafts.filter((d) => d.id === idDoCard) : drafts.filter((d) => d.id && selecao.has(d.id));
    const produtos = base.map((d) => {
      const forn = nomeDoFornecedor(empresas, d.empresa_id, d.representante_id);
      return produtoPedidoImportado(d, {
        grupoNome: grupoNomeDe(d.grupo_id),
        categoriaNome: categorias.find((c) => c.id === d.categoria_id)?.nome ?? "",
        fornecedorNome: forn.fornecedorNome,
        empresaNome: forn.empresaNome,
        cores: d.variantes.map((v) => cores.find((c) => c.id === v.cor_id)?.nome).filter((n): n is string => !!n),
        sujo: !d.id || d.id.startsWith("novo-") || JSON.stringify(chaveDirty(d)) !== baselineRef.current[d.id],
        conflitoDoProduto: !!d.id && (conflitosPorProduto[d.id]?.length ?? 0) > 0,
      });
    });
    setPedidoLote({ origem, produtos, jaTemOc: origem === "rodape" ? produtosSub.length - base.length : 0 });
  };
  // Aviso "já tem a OC X encomendada" do passo 0 — select leve, só com o assistente aberto.
  const { data: ocsEncomendadas = [] } = useQuery({
    queryKey: ["ocs-encomendadas-aviso-pi", colecaoId],
    enabled: !!pedidoLote,
    queryFn: async () => {
      const { data, error } = await supabase.from("ocs_importado" as any).select("id, numero, empresa_id").eq("status", "encomendado");
      if (error) throw error;
      return ((data ?? []) as unknown as Array<{ id: string; numero: string | null; empresa_id: string | null }>)
        .filter((o) => !!o.numero && !!o.empresa_id)
        .map((o) => ({ id: o.id, numero: o.numero as string, empresaId: o.empresa_id as string }));
    },
  });
  // Rascunho local ("novo-…") ganha id de verdade ao ser salvo: o assistente segue falando o id LOCAL, o servidor o id REAL.
  const idRealDoLocalRef = useRef<Record<string, string>>({});
  /** Salva o produto com edição pendente (ou ainda local) — a MESMA função do Salvar. */
  const salvarProdutoDoPedido = async (pp: ProdutoPedido) => {
    const d = draftsRef.current.find((x) => x.id === pp.id);
    if (!d) throw erroValidacao("Este produto não está mais na lista.");
    if (temConflitoRef.current) throw erroValidacao(TEXTO_CONFLITO_PEDIDO);
    const idReal = await salvarUmProduto(d);
    if (idReal && idReal !== pp.id) idRealDoLocalRef.current[pp.id] = idReal;
  };
  /** UMA chamada cria todas as OCs (tudo ou nada). Depois, relê a OC dos produtos para o card mostrar o chip na hora. */
  const criarPedidosDoLote = async (pedidos: PedidoOc[]): Promise<OcCriadaLote[]> => {
    if (temConflitoRef.current) throw erroValidacao(TEXTO_CONFLITO_PEDIDO); // o conflito pode ter nascido depois da abertura
    const real = idRealDoLocalRef.current;
    const localDoReal = Object.fromEntries(Object.entries(real).map(([local, idReal]) => [idReal, local]));
    const criadas = await fazerPedidoImportado(pedidos.map((p) => ({ ...p, produto_ids: p.produto_ids.map((id) => real[id] ?? id) })));
    try {
      const lidos = await lerOcsDosProdutosImportados(criadas.flatMap((c) => c.produto_ids));
      for (const l of lidos) {
        patchDraft(l.id, { oc: l.oc, rev: l.rev }); // o servidor mexeu no produto (rev sobe): o próximo Salvar não dá P0409
        const base = baseServidorRef.current[l.id];
        if (base) baseServidorRef.current = { ...baseServidorRef.current, [l.id]: { ...base, oc: l.oc, rev: l.rev } };
      }
    } catch { /* o refetch (invalidate do assistente) cobre */ }
    // o assistente conhece os ids LOCAIS (nomes no resultado, seleção): devolve no mesmo idioma
    return criadas.map((c) => ({ ...c, produto_ids: c.produto_ids.map((id) => localDoReal[id] ?? id) }));
  };
  const concluirPedidoLote = (criadas: OcCriadaLote[]) => {
    const ids = new Set(criadas.flatMap((c) => c.produto_ids));
    if (ids.size > 0) setSelecao((s) => new Set([...s].filter((id) => !ids.has(id))));
  };

  const irParaSubcolecoes = () => { setView("subcolecoes"); onSubChange?.(null); };
  const abrirCanvasDe = (sub: { id: string | null; nome: string | null }) => {
    setSubAtual(sub);
    setView("canvas");
    onSubChange?.(sub.id ?? "none");
  };

  // ── Lupa de produto / `?focoProduto=` ── (orquestração no hook `useFocoProduto`). Diferente do Produto Acabado, aqui a lupa NÃO pergunta "Descartar
  // alterações?" nem reverte rascunhos ao trocar de sub (R20): igual ao clique no card da subcoleção, a edição das outras subs fica pendente até o Salvar.
  // Rascunho local sem `id` não tem âncora.
  const itensLupa = useMemo(() => itensLupaDosDrafts(drafts, reprovadosCardDosDrafts(drafts)), [drafts]);
  const { focoDestaque, focarProduto } = useFocoProduto<ProdutoImportadoDraft>({
    focoProduto,
    pronto: carregado && subListOk,
    achar: (id) => {
      const d = drafts.find((x) => x.id === id);
      return d && d.id ? (d as ProdutoImportadoDraft & { id: string }) : undefined;
    },
    subList, view, subAtual, filtroStatus, abrirCanvasDe,
    soltarStatus: () => setFiltroStatus("todos"),
    abrirSecao: (d) => setLanesRecolhidas((s) => semItem(s, macroCampo(d) ?? "__sem__")),
    abrirCard: (id) => setOpenCards((s) => comItem(s, id)),
  });

  const criarDraft = (dados: { nome: string; grupo_id: string | null; categoria_id: string | null; subcategoria1_id: string | null; subcategoria2_id: string | null }) => {
    const novo: ProdutoImportadoDraft = { ...emptyDraft(colecaoId, subAtual?.nome ?? null), id: novoIdLocal(), ...dados };
    setDrafts((ds) => [...ds, novo]);
    setOpenCards(new Set([novo.id!]));
  };

  // ── Campos obrigatórios (Task 10): a PRÉVIA do Salvar de UM produto ───────────────────────────────────────────────────────────────────────────────
  /**
   * Os campos exigidos que este Salvar deixaria vazios (prévia), com o que a conta usou (para o aviso ao vivo). `null` = pode enviar OU não dá para decidir (o banco decide). Só produto JÁ salvo e ligado a card.
   * Ordem: (1) portão síncrono — o mapa da tela (pode estar velho) diz SE há algo exigido e este Salvar mudou alguma unidade; fora disso, zero ida ao servidor e zero `await`;
   * (2) leitura fresca da condição E da posição do card (UMA ida para o lote todo); (3) a conta decisiva com o que veio dela. Leitura que falha = não decide.
   */
  const previaDoSalvarPi = (d: ProdutoImportadoDraft, dados: Record<string, unknown>, servidor: ProdutoImportadoDraft | undefined) => {
    if (!servidor || !d.id || d.id.startsWith("novo-") || !d.modelo_id) return null;
    const modeloId = d.modelo_id;
    const { config, condMap } = obrigRef.current;
    const doMapa = exigidosDoProduto(config, d, Object.hasOwn(condMap, modeloId) ? condMap[modeloId] : null);
    if (!portaoDaPrevia(doMapa, unidadesDoSalvarPi({ d, dados, servidor }))) return null;
    return previaComLeituraFresca({
      lerFresco: () => leitorFrescoRef.current!(modeloId),
      exigidosCom: (f) => exigidosDoProduto(config, d, f.cond, f.posicao),
      conta: (exigidos, cond) => previaDoProdutoPi({ d, dados, servidor, exigidos, cond }),
    });
  };
  const limparRecusaObrig = (...ids: Array<string | null | undefined>) =>
    setRecusasObrig((m) => {
      const sai = ids.filter((i): i is string => !!i && Object.hasOwn(m, i));
      if (sai.length === 0) return m;
      const n = { ...m };
      for (const i of sai) delete n[i];
      return n;
    });

  // Reconcilia um P0409 de UM produto (alguém salvou aquele card no meio): recarrega SÓ ele do
  // servidor (mesmo select da query da tela, com variantes+etapas) e funde com a edição local —
  // espelha `reconciliarProdutoP0409` do `ProdutoAcabadoSheet.tsx`. base = último snapshot visto
  // (`baseServidorRef`) · meu = `d` (o que eu tentava salvar) · fresh = recarregado · touched =
  // diff local vs base. Campos que só o servidor mudou são adotados; campos que EU editei E o
  // servidor também mudou viram conflito (bloqueia o PRÓXIMO save até resolver).
  const reconciliarProdutoP0409 = async (d: ProdutoImportadoDraft) => {
    if (!d.id) return;
    const { data, error } = await supabase
      .from("produtos_importados" as any)
      .select(SELECT_PRODUTO_IMPORTADO)
      .eq("id", d.id)
      .maybeSingle();
    if (error || !data) return; // produto sumiu (excluído por outra aba) — o merge do refetch geral cuida do aviso
    const fresh = draftDeRow(data as unknown as ProdutoImportadoRow);
    const base = baseServidorRef.current[d.id] ?? fresh;
    const touched = new Set(
      (Object.keys(chaveDirty(d)) as (keyof ReturnType<typeof chaveDirty>)[]).filter(
        (k) => JSON.stringify((chaveDirty(d) as any)[k]) !== JSON.stringify((chaveDirty(base) as any)[k]),
      ),
    );
    const m0 = mergeDraft({ base: base as any, draft: d as any, fresh: fresh as any, touched });
    // M-3 (Fix round 1)/N-2 (Fix round 2) — mesmo acoplamento do par preço-fixo/markup por canal do
    // merge periódico (ver comentário completo lá) — a reconciliação do P0409 é outro ponto onde
    // `mergeDraft` cru rodaria e poderia deixar o par dessincronizado ou usar os valores errados.
    const mVarejo = acoplarParVarejo({ valor: m0.valor as any, conflitos: m0.conflitos, draft: d as any, fresh: fresh as any });
    const m = acoplarParAtacado({ valor: mVarejo.valor, conflitos: mVarejo.conflitos, draft: d as any, fresh: fresh as any });
    // LACRADO (dez/2026), achado I2 da revisão: a pessoa que salvou no meio pode ter FECHADO o produto. Sem passar pelo gancho aqui, o `fresh` (já lacrado) virava a base e a grade que eu digitei ficava suja para
    // sempre (o merge periódico olha "a base já era lacrada" e nunca restaura): campos travados, todo Salvar recusado. Mesmo gancho e mesmo aviso do merge periódico.
    const lac = aplicarLacreNoMerge(m as { valor: ProdutoImportadoDraft; conflitos: Conflito[] }, base as ProdutoImportadoDraft, fresh as ProdutoImportadoDraft);
    if (lac.aviso) {
      m.valor = lac.valor as typeof m.valor;
      m.conflitos = lac.conflitos;
      toast.warning(textoGradeDesfeitaPeloLacre({ produto: d.nome, porNome: lac.aviso.porNome }));
    }
    // E2, achado I-3: a pessoa que salvou no meio pode ter VINCULADO a OC — mesmo gancho do merge periódico (sem ele a grade digitada ficaria presa, travada e suja).
    const ocm = aplicarOcNoMerge(m as { valor: ProdutoImportadoDraft; conflitos: Conflito[] }, base as ProdutoImportadoDraft, fresh as ProdutoImportadoDraft);
    if (ocm.aviso) {
      m.valor = ocm.valor as typeof m.valor;
      m.conflitos = ocm.conflitos;
      toast.warning(textoGradeDesfeitaPelaOc({ produto: d.nome, dono: ocm.aviso.dono }));
    }
    const fundido: ProdutoImportadoDraft = { ...(m.valor as ProdutoImportadoDraft), rev: fresh.rev };
    baseServidorRef.current = { ...baseServidorRef.current, [d.id]: fresh };
    setDrafts((ds) => ds.map((x) => (x.id === d.id ? fundido : x)));
    if (m.conflitos.length > 0) {
      setConflitosPorProduto((prev) => ({ ...prev, [d.id as string]: m.conflitos }));
    } else {
      // Fix round 1 (review Opus, H1 — mesmo padrão do ProdutoAcabadoSheet.tsx): NÃO
      // `marcarProdutoLimpo(fundido)`. `fundido` preserva os campos que EU toquei e a RPC
      // nunca persistiu (deu P0409) — marcar isso como "limpo" fazia o produto desaparecer do
      // PRÓXIMO Salvar (`produtosParaSalvar`) mesmo com edição pendente de verdade. O baseline
      // vem do SERVIDOR (`fresh`), nunca do merge.
      setBaseline((b) => ({ ...b, ...baselinePatchDoServidor([d.id as string], new Map([[d.id as string, fresh]]), chaveDirty) }));
    }
  };

  // Salva UM produto — fonte ÚNICA reusada pelo Salvar em lote (abaixo) E pelo "Fazer pedido" de
  // cada card (persiste a Compra ANTES de gerar a OC). Colab (Fase 3): manda `_rev_base: d.rev`
  // (null p/ rascunho local, sem base a checar) — a RPC dá P0409 se outra pessoa salvou ESTE
  // produto desde que eu o carreguei; reconciliado por `reconciliarProdutoP0409` (acima).
  const salvarUmProduto = async (d0: ProdutoImportadoDraft): Promise<string> => {
    const erro = validarDraft(d0);
    if (erro) throw erroValidacao(erro);
    const isLocal = !d0.id || d0.id.startsWith("novo-");
    // Integração (F4) — Fix round 1 (I-1/M-3, ruling da revisão): NUNCA reenviar um campo travado
    // como o usuário o deixou. `travaAtual` é o lock LIDO AGORA (o mesmo `estadosIntegracao` do
    // render, pode ter mudado desde que o card carregou); `servidor` é a última leitura confiável
    // (`baseServidorRef`, seedada no load/merge/save anterior); `touched` é o diff local vs essa
    // MESMA base — os únicos campos que "esta sessão editou". `resolverTravaImportado` devolve o
    // patch que reverte CADA campo travado ao valor do servidor (o par preço-fixo/markup do varejo
    // sempre junto, M-3) e os avisos PT (só os tocados que de fato divergiam). Sem isto, um nome/ref/
    // foto/preço editado ANTES do lock chegar derruba com 42501 o save do produto INTEIRO (nome/ref/foto) ou
    // reescreve silenciosamente o preço fixo travado (markup varejo digitado: D12 deixa passar).
    const travaAtual = !isLocal && d0.modelo_id ? colunasTravadas(estadosIntegracao[d0.modelo_id] ?? null) : new Set<string>();
    const servidorAtual = d0.id ? baseServidorRef.current[d0.id] : undefined;
    const touchedAgora = new Set(
      (Object.keys(chaveDirty(d0)) as (keyof ReturnType<typeof chaveDirty>)[]).filter(
        (k) => servidorAtual && JSON.stringify((chaveDirty(d0) as any)[k]) !== JSON.stringify((chaveDirty(servidorAtual) as any)[k]),
      ),
    );
    const resolucao = resolverTravaImportado({ enviado: d0, servidor: servidorAtual, travaAtual, touched: touchedAgora });
    const d = aplicarResolucaoTrava(d0, resolucao);
    // N-1 (Fix round 2): `variantesParaServidor` é um patch SEPARADO (array, não escalar) — precisa
    // entrar no mesmo revert do draft vivo, senão as cores do card continuam mostrando o que o
    // usuário editou (e nunca foi enviado) mesmo depois do Salvar reverter no payload. R2-2 (Fix
    // round 3): `qtdTotalParaServidor` idem — reverte junto pra não deixar o total exibido
    // desalinhado da soma das variantes revertidas.
    if (Object.keys(resolucao.paraServidor).length > 0 || resolucao.variantesParaServidor) {
      // Reverte o rascunho VIVO pro mesmo valor que vai no payload (nunca deixa a tela mostrando um
      // valor diferente do que foi (não) enviado) — o próximo merge/baseline também adota esse valor
      // (I-1: base do merge = SEMPRE o valor real do servidor pro campo travado, ver `marcarProdutoLimpo`
      // logo abaixo, que já usa `salvo` derivado de `d`).
      const idAlvo = d0.id!;
      setDrafts((ds) => ds.map((x) => (x.id === idAlvo
        ? {
            ...x, ...resolucao.paraServidor,
            ...(resolucao.variantesParaServidor ? { variantes: resolucao.variantesParaServidor } : {}),
            ...(resolucao.qtdTotalParaServidor != null ? { qtd_total: resolucao.qtdTotalParaServidor } : {}),
          }
        : x)) as ProdutoImportadoDraft[]);
      if (resolucao.avisos.length > 0) toast.warning(`"${d0.nome}": ${toastTravaImportado(resolucao.avisos)}`);
    }
    const { dados, variantes, etapas } = montarPayload(d);
    // Campos obrigatórios (Task 10): a PRÉVIA, depois do revert da trava (julga o que VAI ao servidor). Bloqueado = NADA é enviado, o produto segue "editado" e o aviso diz os campos; os demais do lote gravam.
    const previaPendente = previaDoSalvarPi(d, dados, servidorAtual); // `null` = nem passou do portão: nenhum `await`, nenhuma ida ao servidor
    const previa = previaPendente ? await previaPendente : null;
    if (previa) {
      setRecusasObrig((m) => ({ ...m, [d.id as string]: { nome: d.nome, faltam: previa.faltam, origem: "previa", chave: JSON.stringify(chaveDirty(d)), exigidos: previa.exigidos, cond: previa.cond } }));
      throw new ProdutoFaltamObrigatoriosError("pi", d.id as string, d.nome, previa.faltam, "previa");
    }
    const { data, error } = await supabase.rpc("salvar_produto_importado" as any, {
      _id: isLocal ? null : d.id,
      _dados: dados,
      _variantes: variantes,
      _etapas: etapas,
      _rev_base: isLocal ? null : d.rev,
    });
    if (error) {
      // Campos obrigatórios (Task 10): a recusa do BANCO (P0001 `obrigatorios_faltando`) vira o MESMO aviso — antes do P0409/trava e sem cair no toast genérico. Valores e produto ficam como estão.
      const faltasDoBanco = faltasDaRecusaDoProduto(error, d.modelo_id);
      if (faltasDoBanco && faltasDoBanco.length > 0) {
        if (d.id) setRecusasObrig((m) => ({ ...m, [d.id as string]: { nome: d.nome, faltam: faltasDoBanco, origem: "banco", chave: JSON.stringify(chaveDirty(d)) } }));
        throw new ProdutoFaltamObrigatoriosError("pi", d.id ?? "", d.nome, faltasDoBanco, "banco");
      }
      if ((error as any).code === "P0409") {
        toast.warning(`Alguém salvou "${d.nome}" agora — o card foi recarregado e fundido com suas edições.`);
        await reconciliarProdutoP0409(d);
      }
      // Fix round pós-QA (F3) — espelha ProdutoAcabadoSheet.tsx: card travado DEPOIS que o Sheet abriu
      // (`travaAtual` acima veio vazio/velho) só revertia no 2º Salvar. Busca o estado FRESCO agora
      // (refetch de verdade) e roda `resolverTravaImportado` de novo com ele, revertendo já no 1º erro.
      // `isLocal` (produto ainda sem id no servidor) nunca teve `servidorAtual`/trava — `resolverTravaImportado`
      // já no-opa sem servidor (mesma guarda de sempre), então não precisa de checagem extra aqui.
      // Fix round 1 (L-3, review) — `aplicarResolucaoTrava` (a mesma função pura do revert pré-save, linhas
      // acima) em vez do spread duplicado à mão.
      if (ehErroIntegracaoTravado(error)) {
        const travaFresca = !isLocal && d0.modelo_id ? colunasTravadas((await estadoIntegracaoFresco(qc))[d0.modelo_id] ?? null) : new Set<string>();
        const resolucao2 = resolverTravaImportado({ enviado: d0, servidor: servidorAtual, travaAtual: travaFresca, touched: touchedAgora });
        if (Object.keys(resolucao2.paraServidor).length > 0 || resolucao2.variantesParaServidor) {
          const idAlvo = d0.id!;
          setDrafts((ds) => ds.map((x) => (x.id === idAlvo ? aplicarResolucaoTrava(x, resolucao2) : x)) as ProdutoImportadoDraft[]);
          // Fix round 1 (L-4, review) — espelha ProdutoAcabadoSheet.tsx: marca o erro quando este toast já
          // avisou algo, pro onError do salvarMut (abaixo) pular o `toast.error` genérico e evitar 2 toasts
          // pra 1 refusal (mesmo comportamento do Plan. Tecido, que já mostra só 1).
          if (resolucao2.avisos.length > 0) {
            toast.warning(`"${d0.nome}": ${toastTravaImportado(resolucao2.avisos)}`);
            (error as any).revertidoLocal = true;
          }
        }
      }
      throw error;
    }
    const novoId = data as string;
    // rev pós-save (espelha `salvarUmProduto` do P.Acabado): a RPC só retorna o `uuid` do
    // produto, não o rev novo — busca ele pontualmente (1 SELECT leve) e faz um PATCH local
    // IMEDIATO. Mais seguro que esperar o `invalidateQueries`/refetch geral: a janela até o
    // refetch terminar deixaria um 2º Salvar comparar `d.rev` contra um valor velho.
    // Fix round 1 (F4, achado pré-existente): busca `ref` JUNTO com `rev` — o trigger
    // `fn_produto_importado_ref` (BEFORE INSERT) gera a REF no servidor quando o produto nasce
    // sem uma (caso normal de "Novo produto importado", `emptyDraft().ref === null`); `d.ref`
    // aqui ainda é o valor local (`null`) que foi ENVIADO, não o que o servidor gravou. Sem
    // reler, `salvo.ref` ficava `null` enquanto o servidor tinha a REF gerada — `ref` está em
    // `chaveDirty` (produto-importado/shared.ts:166), então o PRÓXIMO refetch/merge via
    // `fresh.ref` (preenchida) contra o `base.ref` (null, do baseline gravado aqui) marcava
    // `touched`/"atualizado" — o banner falso "Alguém salvou agora — 1 campo(s) atualizado(s)"
    // e o card ficava "alterações não salvas" mesmo recém-criado e persistido com sucesso.
    const { data: pos } = await supabase.from("produtos_importados" as any).select("rev, ref").eq("id", novoId).maybeSingle();
    const revNovo = pos ? Number((pos as any).rev) || 0 : d.rev + 1; // fallback otimista
    const refNovo = pos ? ((pos as any).ref ?? null) : d.ref;
    // Fix round (L-1, tamanho-em): rebaseline de tamanho_tipo_base pro valor recém-salvo — sem isto, o próximo
    // Salvar reenviaria a mesma troca como se fosse edição nova (montarPayload manda a chave sempre que tipo!==base).
    // Task 4: idem p/ Linha/Status — a base vira o que acabou de ir, senão um 2º Salvar reenviaria a mesma Linha (last-write-wins no
    // `modelos.linha_id`) como se fosse edição nova.
    const salvo: ProdutoImportadoDraft = { ...d, id: novoId, rev: revNovo, ref: refNovo, tamanho_tipo_base: d.tamanho_tipo, linhaIdBase: d.linhaId, statusProdutoBase: d.statusProduto };
    baseServidorRef.current = { ...baseServidorRef.current, [novoId]: salvo };
    if (isLocal) {
      const idAntigo = d.id!;
      setDrafts((ds) => ds.map((x) => (x.id === idAntigo ? salvo : x)));
      // Mantém o card aberto/selecionado sob o NOVO id (senão "Fazer pedido" fecharia o card
      // visualmente — `openCards` rastreia por id, e o id local "novo-..." deixou de existir).
      setOpenCards((s) => (s.has(idAntigo) ? new Set([novoId]) : s));
    } else {
      setDrafts((ds) => ds.map((x) => (x.id === novoId ? salvo : x)));
    }
    marcarProdutoLimpo(salvo); // baseline por produto
    limparRecusaObrig(novoId, d0.id); // gravou: a recusa anterior (prévia ou banco) deste produto não vale mais
    // O card pode ter ganhado o campo que faltava: o mapa de condições refaz (SÓ para o selo "Mover para…"; a prévia não decide por ele, lê o card na hora).
    if (d.modelo_id) qc.invalidateQueries({ queryKey: ["pi-kanban-cond"] });
    qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
    return novoId;
  };

  // Salva TODOS os drafts — cada um via `salvarUmProduto` (fonte única). `allSettled` (não
  // `all`): um P0409 isolado num produto não deve abortar o save dos DEMAIS — `salvarUmProduto`
  // já reconcilia o card em conflito sozinho; os outros produtos do lote salvam normalmente.
  // Erros que NÃO são P0409 (ex.: validação/rede) também não devem derrubar o lote inteiro —
  // propaga o 1º pro onError (espelha `ProdutoAcabadoSheet.tsx`).
  const salvarMut = useMutation({
    mutationFn: async () => {
      // Guard SÍNCRONO (item 4/7, colab Fase 3): há QUALQUER conflito pendente em QUALQUER
      // produto → bloqueia ANTES de qualquer RPC. O `disabled` do botão (rodapé) é um segundo
      // freio, mas é async.
      const produtosEmConflito = Object.entries(conflitosPorProduto).filter(([, cs]) => cs.length > 0);
      if (produtosEmConflito.length > 0) {
        throw erroValidacao("Resolva os conflitos indicados nos cards destacados antes de salvar.");
      }
      // P-135 B (fix, mesmo padrão do ProdutoAcabadoSheet.tsx — verificado que tinha o MESMO
      // defeito): o Salvar em lote mandava TODOS os drafts, editados ou não — sem filtro de
      // sujo. Corte por `chaveDirty` vs `baseline` (mesmo predicado que já alimenta `dirty`).
      const lista = produtosParaSalvar(drafts, baseline, chaveDirty);
      // Valida só os drafts que VÃO ser enviados — um produto intocado (fora do lote) não deve
      // bloquear o Salvar por uma invalidez que já existia antes desta sessão.
      for (const d of lista) {
        const erro = validarDraft(d);
        if (erro) throw new Error(`${d.nome || "Produto sem nome"}: ${erro}`);
      }
      const resultados = await Promise.allSettled(lista.map((d) => salvarUmProduto(d)));
      const todasFalhas = resultados.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      // Campos obrigatórios (Task 10): o produto BLOQUEADO (prévia ou banco) não é falha do lote — fica "editado" com o aviso; conta à parte (como o P0409), sem toast genérico nem "salvos".
      const bloqueados = todasFalhas.filter((r) => ehProdutoFaltamObrigatorios(r.reason));
      const falhas = todasFalhas.filter((r) => !ehProdutoFaltamObrigatorios(r.reason));
      const falhasP0409 = falhas.filter((r) => (r.reason as any)?.code === "P0409");
      const outrasFalhas = falhas.filter((r) => (r.reason as any)?.code !== "P0409");
      // Fix round 2 (R1-M1, re-revisão) — espelha ProdutoAcabadoSheet.tsx: prioriza o 1º erro do lote que
      // NÃO foi revertido localmente (revertidoLocal) — um erro real de outro produto (P0001/rede/RLS) não
      // pode perder o toast só porque um produto ANTERIOR na lista já foi travado+revertido+avisado.
      const realFalha = outrasFalhas.find((r) => !(r.reason as any)?.revertidoLocal) ?? outrasFalhas[0];
      // Lacrado (M3 da revisão): um produto recusado por LACRE e OUTRO com erro de verdade no mesmo lote — o `onError` só mostra um; o do lacre sai aqui (e a lista é relida), o outro segue pelo `onError`.
      const mista = falhasMistasDoLote(outrasFalhas.map((r) => r.reason), (e) => !!mensagemLacrado(e));
      if (mista) {
        toast.error(mensagemErro(mista.lacre, "Falha ao salvar"));
        void qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
        throw mista.outra;
      }
      if (outrasFalhas.length > 0) throw realFalha.reason;
      return { totalConflitos: falhasP0409.length, bloqueados: bloqueados.length, salvos: lista.length - todasFalhas.length };
    },
    onSuccess: ({ totalConflitos, bloqueados, salvos }) => {
      if (bloqueados > 0) toast.warning(`${bloqueados} produto(s) não foram salvos: faltam campos obrigatórios (veja o aviso).`);
      if (totalConflitos > 0) {
        toast.warning(`${totalConflitos} produto(s) tiveram conflito e foram recarregados — confira antes de salvar de novo.`);
      } else if (bloqueados === 0 || salvos > 0) {
        toast.success("Produtos importados salvos.");
      }
      qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
      // E2 (grade em mão dupla): a grade do card (Planejamento) é a mesma do produto comprado — depois do Salvar ela é relida (chave de `useGradeComprado`: ["modelo-grades-revenda", modeloId]).
      qc.invalidateQueries({ queryKey: ["modelo-grades-revenda"] });
    },
    onError: (e: any) => {
      // m1 (final-review) — espelha o guard de `ProdutoAcabadoSheet.tsx`/`usePlanejamentoSave.ts`: um
      // 42501 `integracao_travado:*` invalida `["integracao-estado", tenantId]` pra o PRÓXIMO Salvar
      // já vir com a trava certa.
      invalidarEstadoSeTravado(qc, e);
      // Lacrado (dez/2026): o BANCO recusou a grade (`lacrado_grade_travada`) — o produto foi lacrado depois que a tela abriu. Mostra o texto (de quem é o lacre) e relê os produtos: o lacre chega, a
      // tela trava a grade e a grade que sobrou do rascunho volta ao valor salvo (sem prender a tela).
      if (mensagemLacrado(e)) {
        toast.error(mensagemErro(e, "Falha ao salvar"));
        void qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
        return;
      }
      // Fix round 1 (L-4, review) — espelha ProdutoAcabadoSheet.tsx: pula o toast genérico quando o revert
      // imediato (dentro de salvarUmProduto) já avisou com o texto certo — evita 2 toasts pra 1 refusal.
      if (e?.revertidoLocal) return;
      toast.error(mensagemErro(e, "Falha ao salvar"));
    },
  });
  const salvar = () => salvarMut.mutate();

  // Campos obrigatórios (Task 10): as linhas do aviso, derivadas das recusas. Produto que saiu da lista não tem aviso; a recusa do BANCO some quando o produto muda (a conta velha não vale mais); a da PRÉVIA se
  // recalcula com a MESMA conta do Salvar (`previaDoProdutoPi`, contra as condições que ela usou) e some quando o rascunho já resolve. Sem base do servidor para recalcular, a recusa fica como veio.
  const linhasAvisoObrig = Object.entries(recusasObrig).flatMap(([id, r]) => {
    const d = drafts.find((x) => x.id === id);
    if (!d) return [];
    let faltam = r.faltam;
    if (r.origem === "banco") {
      if (JSON.stringify(chaveDirty(d)) !== r.chave) return [];
    } else {
      const servidor = baseServidorRef.current[id];
      if (servidor && r.exigidos && r.cond) {
        faltam = previaDoProdutoPi({ d, dados: montarPayload(d).dados, servidor, exigidos: r.exigidos, cond: r.cond });
        if (faltam.length === 0) return [];
      }
    }
    return linhasDoAvisoProduto("pi", d.nome, faltam).map((l) => ({ ...l, id }));
  });

  // Todos os produtos da subcoleção (sem poda) e a vista PODADA pelo filtro Status. Status: com card vale o status do modelo; sem
  // card vale `statusProduto` (Pendente/Reprovado do próprio produto). Tudo que desenha o canvas (lanes, cards, contagens, recolher, pedido do rodapé) lê a vista
  // podada; o Resumo lê a lista COMPLETA (o que foi planejado/comprado não muda por um filtro de tela).
  const produtosSubTodos = subAtual ? produtosDeSub(subAtual.nome) : [];
  const produtosSub = produtosSubTodos.filter((p) => produtoPassaFiltroStatus(p, filtroStatus));
  const nReprovadosOcultos = produtosSubTodos.length - produtosSub.length;
  const pecasSub = produtosSub.reduce((a, p) => a + (Number(p.qtd_total) || 0), 0);
  // F4b (nov/2026) — resumo de vendas da subcoleção aberta (poder de venda + markups médios), no
  // cabeçalho sticky. Fonte única `resumoProduto` (mesma do Produto Acabado). Custo = landed BRL.
  const resumoVenda = resumoProduto(produtosSub.map((p) => linhaResumoDeProduto(p, p.modelo_id ? estadosIntegracao[p.modelo_id] : null)));

  // Lanes do canvas: chaves distintas do campo MACRO ativo (categoria_id OU grupo_id), `null`
  // sempre por último (vira a lane de fallback "Sem categoria"/"Sem grupo").
  const laneKeys = useMemo(() => {
    const set = [...new Set(produtosSub.map(macroCampo))];
    return set.sort((a, b) => {
      if (a === b) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return macroNome(a).localeCompare(macroNome(b), "pt-BR", { sensitivity: "base" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produtosSub, categorias, grupos, nivelMacro]);

  // Recolher/expandir TODOS os cards (RecolherMenu). `todosRecolhidos` = nenhum aberto.
  const idsSub = produtosSub.map((d) => d.id!).filter(Boolean);
  // F4a: um card SELECIONADO que vira reprovado (pelo selo, ou por outra pessoa via Realtime) some da vista podada — mas
  // continuaria em `selecao`, entrando por engano em "Fazer pedido"/"Replicar"/"Criar card" dos selecionados (fura a regra
  // "reprovado oculto não entra na compra"). Poda a seleção pelos visíveis quando a vista muda (mesmo fix do Produto Acabado).
  useEffect(() => {
    const visiveis = new Set(idsSub);
    setSelecao((atual) => {
      if ([...atual].every((id) => visiveis.has(id))) return atual; // nada a podar — mantém a referência
      return new Set([...atual].filter((id) => visiveis.has(id)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsSub.join("|")]);
  const todosRecolhidos = idsSub.every((id) => !openCards.has(id));
  const toggleTodos = () => setOpenCards(todosRecolhidos ? new Set(idsSub) : new Set());
  // Recolher/expandir TODAS as lanes (agrupamentos). `todasSecoesRecolhidas` = todas recolhidas.
  const todasSecoesRecolhidas = laneKeys.length > 0 && laneKeys.every((k) => laneRecolhida(k));
  const toggleSecoes = () => setLanesRecolhidas(todasSecoesRecolhidas ? new Set() : new Set(laneKeys.map((k) => k ?? "__sem__")));

  // Ordena as sub-lanes de categoria DENTRO de um grupo (modo aninhado) — mesma regra de
  // ordenação das lanes macro (alfabética PT-BR, `null`/"Sem categoria" por último).
  const subLaneKeysDe = useCallback(
    (itensDoGrupo: ProdutoImportadoDraft[]) =>
      [...new Set(itensDoGrupo.map((p) => p.categoria_id))].sort((a, b) => {
        if (a === b) return 0;
        if (a === null) return 1;
        if (b === null) return -1;
        return categoriaNome(a).localeCompare(categoriaNome(b), "pt-BR", { sensitivity: "base" });
      }),
    [categoriaNome],
  );

  // Linha de cards (mesmo card, mesmas props) — extraído p/ ser reusado tanto na lane simples
  // (categoria/grupo) quanto na sub-seção do modo aninhado (grupo-categoria), sem duplicar o
  // JSX do `ProdutoImportadoCard`.
  const renderCardsRow = (itens: ProdutoImportadoDraft[]) => (
    <div className={CLASSE_LINHA_CARDS}>
      {itens.map((d) => {
        const conflitosDoCard = (d.id && conflitosPorProduto[d.id]) || [];
        return (
        <div
          key={d.id}
          // T8/R3: o wrapper do card leva o id (alvo da lupa/`?focoProduto=`) — mesmo nível do Produto Acabado; nunca no card também.
          id={d.id ? `produto-card-${d.id}` : undefined}
          className={classeWrapperCard({ foco: !!d.id && focoDestaque?.id === d.id, conflito: conflitosDoCard.length > 0 })}
        >
          <ProdutoImportadoCard
            draft={d}
            ordensVariantesServidor={baseServidorRef.current[d.id!]?.variantes.map((v) => v.ordem)}
            onChange={(patch) => patchDraft(d.id!, patch)}
            open={openCards.has(d.id!) || conflitosDoCard.length > 0}
            onToggleOpen={() => toggleCard(d.id!)}
            selected={selecao.has(d.id!)}
            onToggleSelect={() => toggleSel(d.id!)}
            grupos={grupos}
            categorias={categorias}
            subcats1={subcats1}
            subcats2={subcats2}
            categoriasTecido={categoriasTecido}
            materiaisAviamento={materiaisAviamento}
            cores={cores}
            coresApelido={coresApelido}
            empresas={empresas}
            tamanhos={tamanhos}
            onExcluir={() => removeDraft(d.id!)}
            onLimpar={() => limparDraft(d)}
            onSalvarProduto={salvarUmProduto}
            // Item 7 (espelha P.Acabado): "Fazer pedido" (dentro do card) chama `onSalvarProduto`
            // — bloqueia enquanto ESTE produto (ou qualquer outro) tiver conflito pendente.
            conflitoPendente={temConflitoPendente}
            onFazerPedido={() => abrirPedidoLote("card", d.id!)}
            dirty={JSON.stringify(chaveDirty(d)) !== (d.id ? baseline[d.id] : undefined)}
            kanban={{ cfg: kanbanCfg, condMap: kanbanCondMap, prontas: kanbanProntas, carregando: kanbanCarregando, tenantId: tenantIdKanban }}
          />
        </div>
        );
      })}
    </div>
  );

  const bucketAtual = subAtual ? bucketDe(subAtual.nome) : null;
  const vagasAtual = subAtual ? vagasDe(subAtual.nome) : 0;

  return (
    <Sheet open onOpenChange={(o) => { if (!o) requestClose(); }}>
      <SheetContent side="right" size="full" className="flex flex-col p-0 gap-0 max-sm:[&>button]:hidden">
        <div className="sticky top-0 z-10 flex flex-col gap-1.5 border-b bg-background p-3">
          <div className="flex items-center gap-2">
            <Breadcrumb items={[
              { label: "Estilo & Engenharia" },
              { label: "Produto Importado", onClick: requestClose },
              { label: colecao?.nome ?? "…", onClick: view === "canvas" ? irParaSubcolecoes : undefined },
              ...(view === "canvas" && subAtual ? [{ label: subAtual.nome ?? "Sem subcoleção" }] : []),
            ]} />
            <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />
          </div>
          {/* F4b: resumo de vendas da subcoleção aberta (poder de venda + markups médios). */}
          {view === "canvas" && subAtual && (
            <ResumoVendaDuplo
              poderVarejo={resumoVenda.poderVarejo}
              poderAtacado={resumoVenda.poderAtacado}
              markupVarejo={resumoVenda.markupVarejo}
              markupAtacado={resumoVenda.markupAtacado}
              qtd={resumoVenda.qtd}
              veVarejo={veVarejo}
              veAtacado={veAtacado}
            />
          )}
          {/* Colab (Fase 3): presença + resultado do último merge + resolução dos conflitos
              pendentes — espelha `ProdutoAcabadoSheet.tsx` (ver comentário lá). Conflitos são POR
              PRODUTO (`conflitosPorProduto`) — achatados aqui numa lista única com path
              `${produtoId}::${campo}` p/ reusar o `ColabBanner` genérico. */}
          {view === "canvas" && (
            <ColabBanner
              presentes={presentesCanvas}
              ultimoMerge={ultimoMergeColab ? { atualizados: ultimoMergeColab.atualizados, conflitos: [] } : null}
              conflitos={Object.entries(conflitosPorProduto).flatMap(([produtoId, cs]) => cs.map((c) => ({ ...c, path: `${produtoId}::${c.path}` })))}
              onResolver={(path, escolha) => {
                const [produtoId, campo] = path.split("::");
                // Fix round 4 (R3-3) — a lógica do clique mora em `aplicarResolucaoConflito` (PURA,
                // `shared.ts`): aplica a escolha, e SÓ quando o par fixo/markup DESTE campo ficou 100%
                // resolvido normaliza ESSE par ("última edição manda" do servidor). Histórico:
                // M-3 (round 2) normalizava a cada clique; R2-1 (round 3) passou a esperar os 2 campos
                // do par; R3-1 (round 4) normaliza só o par fechado — o round 3 normalizava os 2 canais
                // juntos e, com conflito em varejo E atacado, apagava o markup salvo por B no canal
                // ainda meio-resolvido. O teste clique-a-clique chama ESTA mesma função.
                const conflitosDoProduto = conflitosPorProduto[produtoId] ?? [];
                setDrafts((ds) => ds.flatMap((d) => {
                  if (d.id !== produtoId) return [d];
                  const r = aplicarResolucaoConflito(d, conflitosDoProduto, campo, escolha);
                  return r.draft ? [r.draft] : [];
                }));
                setConflitosPorProduto((prev) => {
                  const restantes = (prev[produtoId] ?? []).filter((x) => x.path !== campo);
                  const next = { ...prev, [produtoId]: restantes };
                  if (restantes.length === 0) delete next[produtoId];
                  return next;
                });
              }}
              rotulo={(path) => {
                const [produtoId, campo] = path.split("::");
                const nomeProduto = drafts.find((d) => d.id === produtoId)?.nome || "Produto";
                if (campo === "__produto__") return `${nomeProduto} (excluído no servidor)`;
                return `${nomeProduto} · ${ROTULO_CAMPO_PI[campo] ?? campo}`;
              }}
            />
          )}
        </div>

        {!carregado ? (
          <div className="p-6 text-sm text-muted-foreground">Carregando…</div>
        ) : view === "subcolecoes" ? (
          <div className="flex-1 overflow-y-auto p-4">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold tracking-tight">Subcoleções</h2>
                <p className="text-sm text-muted-foreground">Escolha uma subcoleção para planejar os produtos importados.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[...subList.map((s) => ({ id: s.id as string | null, nome: s.nome as string | null })), { id: null, nome: null }].map((sub, i) => {
                const itens = produtosDeSub(sub.nome);
                const pecas = itens.reduce((a, p) => a + (Number(p.qtd_total) || 0), 0);
                const bucket = bucketDe(sub.nome);
                const vagas = vagasDe(sub.nome);
                return (
                  <button key={sub.id ?? `__sem__${i}`} type="button"
                    className="flex flex-col gap-2 rounded-lg border bg-background p-4 text-left shadow-sm transition-shadow hover:border-primary hover:shadow-md"
                    onClick={() => abrirCanvasDe(sub)}>
                    <div className="font-medium">{sub.nome ?? "Sem subcoleção"}</div>
                    <div className="text-xs text-muted-foreground">
                      <b className="text-foreground">{itens.length}</b> produto(s) · {pecas} pç
                      {bucket && bucket.total > 0 && ` · ${bucket.realizado} de ${bucket.total} modelos`}
                      {vagas > 0 && <span className="ml-1 font-medium text-primary">· {vagas} vaga{vagas === 1 ? "" : "s"}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Barra de seleção múltipla (só no canvas, quando há seleção) — mesmo padrão do
                Plan. Tecido (`PlanTecidoSheet`): sticky, âmbar, ação principal "Replicar". */}
            {selecao.size > 0 && (
              <div className="flex flex-row flex-wrap items-center gap-2 border-b bg-amber-50 px-3 py-2 max-sm:gap-1.5">
                <span className="font-medium max-sm:text-xs sm:text-sm">{selecao.size} selecionado(s)</span>
                <div className="ml-auto flex flex-wrap items-center gap-2 max-sm:gap-1.5">
                  <Button size="sm" variant="outline" aria-label={`Fazer pedido dos ${selecao.size} selecionado${selecao.size === 1 ? "" : "s"}`} className="gap-1 text-xs max-sm:aspect-square max-sm:px-0" disabled={replicando} onClick={() => abrirPedidoLote("selecionados")}>
                    <ShoppingCart className="h-4 w-4" /><span className="max-sm:sr-only"> Fazer pedido dos {selecao.size} selecionado{selecao.size === 1 ? "" : "s"}</span>
                  </Button>
                  <Button size="sm" variant="outline" aria-label="Criar card(s) no Planejamento" className="gap-1 text-xs max-sm:aspect-square max-sm:px-0" disabled={replicando} onClick={criarCardsClick}>
                    <ClipboardList className="h-4 w-4" /><span className="max-sm:sr-only"> Criar card</span>
                  </Button>
                  <Button size="sm" variant="outline" aria-label="Replicar em outra coleção/subcoleção" className="gap-1 text-xs max-sm:aspect-square max-sm:px-0" disabled={replicando} onClick={handleReplicarClick}>
                    <CopyPlus className="h-4 w-4" /><span className="max-sm:sr-only"> Replicar</span>
                  </Button>
                  <Button size="sm" variant="ghost" aria-label="Limpar seleção" className="gap-1 text-xs text-muted-foreground max-sm:aspect-square max-sm:px-0" onClick={() => setSelecao(new Set())}>
                    <BrushCleaning className="h-4 w-4" /><span className="max-sm:sr-only"> Limpar</span>
                  </Button>
                </div>
              </div>
            )}
            <div className="flex flex-1 overflow-hidden">
              <div className="hidden w-[46px] shrink-0 flex-col items-center gap-1.5 border-r pt-3 md:flex">
                <button type="button" onClick={() => setResumoAberto((v) => !v)} title="Resumo"
                  className={`flex flex-col items-center gap-1 rounded-md border px-1 py-2 text-[9px] font-semibold uppercase tracking-wide ${resumoAberto ? "border-primary/40 bg-primary/10 text-primary" : "border-transparent text-muted-foreground hover:bg-muted"}`}>
                  <PanelLeft className="h-4 w-4" />
                  <span className="[writing-mode:vertical-rl] rotate-180">Resumo</span>
                </button>
              </div>
              {resumoAberto && (
                <aside className="hidden w-80 shrink-0 flex-col overflow-hidden border-r md:flex lg:w-96">
                  <div className="flex-1 overflow-y-auto p-3">
                    <ResumoImportadoPanel
                      produtos={produtosSubTodos}
                      bucket={bucketAtual}
                      nivelMacro={nivelMacro}
                      categorias={categorias}
                      grupos={grupos}
                    />
                  </div>
                </aside>
              )}
              <main
                ref={colabScopeRef}
                className="flex-1 overflow-y-auto p-3"
                onFocusCapture={(e) => {
                  const scope = colabScopeRef.current;
                  setCampoFocadoCanvas(scope ? pathDoElemento(e.target as HTMLElement, scope) : null);
                }}
                onBlurCapture={() => setCampoFocadoCanvas(null)}
              >
                {/* Ring de presença colaborativa nos campos inline dos cards do canvas. */}
                <ColabPresenceOverlay presentes={presentesCanvas} scopeRef={colabScopeRef} />
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  {/* Resumo no MOBILE: rail/aside somem (`hidden md:flex`) — este botão abre o
                      mesmo painel num Sheet lateral esquerdo (só existe < md). */}
                  <div className="flex items-center gap-2 md:hidden">
                    <span className="text-sm text-muted-foreground">{produtosSub.length} produto(s) · {pecasSub} pç{nReprovadosOcultos > 0 ? ` · ${nReprovadosOcultos} reprovado(s) oculto(s)` : ""}</span>
                    <Button size="sm" variant="outline" className="gap-1" onClick={() => setResumoMobileOpen(true)}>
                      <PanelLeft className="h-3.5 w-3.5" /> Resumo
                    </Button>
                  </div>
                  <span className="hidden text-sm text-muted-foreground md:inline">{produtosSub.length} produto(s) · {pecasSub} pç{nReprovadosOcultos > 0 ? ` · ${nReprovadosOcultos} reprovado(s) oculto(s)` : ""}</span>
                  <div className="flex items-center gap-2">
                    {produtosSub.length > 0 && (
                      <RecolherMenu
                        todasSecoesRecolhidas={todasSecoesRecolhidas}
                        todosRecolhidos={todosRecolhidos}
                        onToggleSecoes={toggleSecoes}
                        onToggleCards={toggleTodos}
                      />
                    )}
                    <LupaProduto itens={itensLupa} onEscolher={(i) => focarProduto(i.id)} />
                    <FilterButton
                      screen="produto-importado-canvas"
                      filters={[{
                        label: "Status",
                        single: true,
                        value: filtroStatus,
                        emptyValue: "sem_reprovado",
                        // Trocar o filtro limpa a seleção: um card marcado e agora oculto não pode entrar em "Fazer pedido"/"Replicar".
                        onChange: (v) => { setFiltroStatus(v as "todos" | "sem_reprovado"); setSelecao(new Set()); },
                        options: [
                          { id: "sem_reprovado", nome: "Todos menos reprovado" },
                          { id: "todos", nome: "Todos" },
                        ],
                      }]}
                    />
                    <AgrupamentoButton groups={[
                      { label: "Grupo", active: agrupar.grupo, onToggle: () => setAgrupar({ grupo: !agrupar.grupo }) },
                      { label: "Categoria", active: agrupar.categoria, onToggle: () => setAgrupar({ categoria: !agrupar.categoria }) },
                    ]} />
                    {subAtual?.nome && (
                      <Button size="sm" variant="outline" className="gap-1" onClick={() => setMixDialogOpen(true)}>
                        <Users className="h-3.5 w-3.5" /> Editar Fam.
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="gap-1" onClick={() => setNovoOpen(true)}>
                      <Plus className="h-3.5 w-3.5" /> Novo produto
                    </Button>
                  </div>
                </div>

                <div className="space-y-4">
                  {produtosSub.length === 0 && (
                    <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                      {produtosSubTodos.length > 0
                        ? `Todos os ${produtosSubTodos.length} produto(s) desta subcoleção estão reprovados e ocultos — use o filtro Status › Todos para vê-los.`
                        : 'Nenhum produto importado nesta subcoleção ainda — clique em "Novo produto".'}
                    </div>
                  )}
                  {/* Nenhum checkbox marcado → lista plana "Todos", sem lanes. */}
                  {semAgrupamento && produtosSub.length > 0 && (
                    <section>
                      <div className="mb-1.5 flex items-center gap-2">
                        <span className="text-sm font-semibold">Todos</span>
                        <span className="rounded-full border px-2 text-[11px] text-muted-foreground">
                          {produtosSub.length} produtos · {pecasSub} pç
                        </span>
                      </div>
                      {renderCardsRow(produtosSub)}
                    </section>
                  )}
                  {!semAgrupamento && laneKeys.map((laneKey) => {
                    const itens = produtosSub.filter((p) => macroCampo(p) === laneKey);
                    if (itens.length === 0) return null;
                    const pecas = itens.reduce((a, p) => a + (Number(p.qtd_total) || 0), 0);
                    const recolhida = laneRecolhida(laneKey);
                    const header = (
                      <button type="button" onClick={() => toggleLane(laneKey)} title={recolhida ? "Expandir" : "Recolher"}
                        className="mb-1.5 flex items-center gap-2 rounded p-0.5 text-left hover:bg-muted">
                        <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${recolhida ? "" : "rotate-90"}`} />
                        <span className={`text-sm font-semibold ${laneKey ? "" : "text-muted-foreground"}`}>{laneKey ? macroNome(laneKey) : macroFallback}</span>
                        <span className="rounded-full border px-2 text-[11px] text-muted-foreground">{itens.length} produtos · {pecas} pç</span>
                      </button>
                    );
                    if (!agrupamentoAninhado) {
                      return (
                        <section key={laneKey ?? "__sem__"}>
                          {header}
                          {!recolhida && renderCardsRow(itens)}
                        </section>
                      );
                    }
                    const subKeys = subLaneKeysDe(itens);
                    return (
                      <section key={laneKey ?? "__sem__"}>
                        {header}
                        {!recolhida && <div className="space-y-3 border-l-2 pl-3">
                          {subKeys.map((subKey) => {
                            const subItens = itens.filter((p) => p.categoria_id === subKey);
                            const subPecas = subItens.reduce((a, p) => a + (Number(p.qtd_total) || 0), 0);
                            return (
                              <div key={subKey ?? "__sem_cat__"}>
                                <div className="mb-1 flex items-center gap-1.5">
                                  <span className={`text-xs font-semibold ${subKey ? "text-muted-foreground" : "text-muted-foreground/70"}`}>{subKey ? categoriaNome(subKey) : "Sem categoria"}</span>
                                  <span className="rounded-full border px-1.5 text-[10px] text-muted-foreground">{subItens.length} · {subPecas} pç</span>
                                </div>
                                {renderCardsRow(subItens)}
                              </div>
                            );
                          })}
                        </div>}
                      </section>
                    );
                  })}
                  {/* Vagas do OTB — ENXUTO (mudança do dono): UM bloco tracejado só, com
                      subtexto "de N vagas" — não repete N blocos como o Produto Acabado. */}
                  {vagasAtual > 0 && (
                    <section>
                      <div className="mb-1.5 flex items-center gap-2">
                        <span className="text-sm font-semibold text-muted-foreground">Disponíveis para criar</span>
                        <span className="rounded-full border px-2 text-[11px] text-muted-foreground">{vagasAtual} vaga(s)</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNovoOpen(true)}
                        title="Criar um novo produto nesta vaga"
                        className="flex h-24 w-[420px] max-md:w-[90vw] flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-muted-foreground transition-colors hover:border-primary hover:bg-primary/5 hover:text-primary"
                      >
                        <Plus className="h-5 w-5" />
                        <span className="text-xs font-medium">Novo produto</span>
                        <span className="text-[10px] text-muted-foreground/80">de {vagasAtual} vaga{vagasAtual === 1 ? "" : "s"}</span>
                      </button>
                    </section>
                  )}
                </div>
              </main>
            </div>
          </div>
        )}

        {/* Campos obrigatórios (Task 10): a recusa do último Salvar, UMA linha por produto, logo acima da barra de ações. Derivada no render: a da prévia se refaz ao vivo (some quando o rascunho resolve); a do banco
            vale enquanto o produto não muda. Várias linhas rolam dentro do contêiner (não engolem o canvas). */}
        {linhasAvisoObrig.length > 0 && (
          <div className="max-h-32 shrink-0 overflow-y-auto" data-testid="avisos-obrigatorios-produtos">
            {linhasAvisoObrig.map((l, i) => <AvisoObrigatorios key={`${l.id}-${i}`} faltam={l.faltam} titulo={l.titulo} recusa />)}
          </div>
        )}
        <div className="shrink-0 border-t bg-background p-3 flex items-center gap-2">
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={() => (view === "canvas" ? irParaSubcolecoes() : requestClose())}>
            <ArrowLeft className="mr-1 h-4 w-4" />
            {view === "canvas" ? "Subcoleções" : "Voltar"}
          </Button>
          <div className="ml-auto" />
          {view === "canvas" && (
            <Button variant="outline" size="sm" className="max-sm:h-11" onClick={() => abrirPedidoLote("rodape")}>
              <ShoppingCart className="mr-1 h-4 w-4" />
              <span className="hidden sm:inline">Fazer pedido</span>
              <span className="sm:hidden">Pedido</span>
            </Button>
          )}
          <Button
            disabled={!dirty || salvarMut.isPending || temConflitoPendente}
            title={temConflitoPendente ? "Resolva os conflitos de edição pendentes antes de salvar." : undefined}
            onClick={salvar}
          >
            {salvarMut.isPending ? "Salvando…" : temConflitoPendente ? "Conflito pendente" : dirty ? "Salvar" : "Salvo"}
          </Button>
        </div>

        <UnsavedChangesGuard confirm={confirm} message="Há alterações não salvas no planejador de Produto Importado." />

        {/* Fazer pedido (rodapé / selecionados / card) — [urg R13 T6]: o assistente cria UMA OC por fornecedor e moeda com VÁRIOS
            produtos. Monta só aberto, pra nascer limpo a cada abertura. */}
        {pedidoLote && (
          <PedidoOcLoteWizard
            familia="importado"
            origem={pedidoLote.origem}
            contexto={subAtual?.nome ?? null}
            produtos={pedidoLote.produtos}
            conflitoPendente={temConflitoPendente}
            jaTemOc={pedidoLote.jaTemOc}
            mostrarValor={podeVerValores}
            ocsEncomendadas={ocsEncomendadas}
            onCriar={criarPedidosDoLote}
            onSalvarProduto={salvarProdutoDoPedido}
            onAbrirOc={(ocId) => navigate({ to: "/entrada-saida/oc-p-importado", search: { oc: ocId } as any })}
            onConcluido={concluirPedidoLote}
            onFechar={() => setPedidoLote(null)}
          />
        )}

        <NovoProdutoImportadoDialog
          open={novoOpen}
          onClose={() => setNovoOpen(false)}
          grupos={grupos}
          categorias={categorias}
          subcats1={subcats1}
          subcats2={subcats2}
          onCriar={criarDraft}
        />

        {/* Editar Família de Produtos (#4b) — reusa o EditarMixDialog. Materializados entram pela
            query `modelos` do dialog; RASCUNHOS persistidos (modelo_id null, id não-"novo-") entram
            como "vagas" e o callback grava `produtos_importados.mix_id`. Rascunho local ("novo-",
            não salvo) NÃO entra — sem linha no banco. */}
        {mixDialogOpen && subAtual?.nome && (
          <EditarMixDialog
            colecaoId={colecaoId}
            colecaoNome={colecao?.nome ?? ""}
            subcolecao={subAtual.nome}
            breadcrumbBase={["Estilo & Engenharia", "Produto Importado"]}
            onClose={() => {
              setMixDialogOpen(false);
              // Excluir família zera produtos_importados.mix_id (on delete set null) — re-sincroniza
              // só o mix_id dos drafts (leve; read-only, nunca dirty).
              void supabase.from("produtos_importados" as any).select("id, mix_id").eq("colecao_id", colecaoId)
                .then(({ data }) => {
                  if (!data) return;
                  const map = new Map((data as any[]).map((r) => [r.id, r.mix_id ?? null]));
                  setDrafts((ds) => ds.map((d) => (d.id && map.has(d.id) ? { ...d, mix_id: map.get(d.id)! } : d)));
                });
              qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
            }}
            vagas={produtosDeSub(subAtual.nome)
              .filter((d) => d.id && !d.id.startsWith("novo-") && !d.modelo_id)
              .map((d) => ({ slotId: d.id as string, ref: d.ref, nome: d.nome, mixId: d.mix_id ?? null }))}
            onMoverVagas={async (produtoIds, mixId) => {
              const { error } = await supabase.from("produtos_importados" as any).update({ mix_id: mixId }).in("id", produtoIds);
              if (error) { toast.error(mensagemErro(error, "Erro ao mover para a família.")); return; }
              setDrafts((ds) => ds.map((d) => (d.id && produtoIds.includes(d.id) ? { ...d, mix_id: mixId } : d)));
              qc.invalidateQueries({ queryKey: ["produtos-importados", colecaoId] });
            }}
          />
        )}

        {/* Replicar card(s) → dialog de (coleção, subcoleção) destino. Monta só quando há
            payload (nasce limpo). A RPC replica materializando + versionando + ocupando
            vaga no destino; produtos sem card (modelo_id nulo) já foram filtrados como
            ignorados antes de abrir o dialog. */}
        {replicarPayload && (
          <ReplicarImportadoDialog
            open={!!replicarPayload}
            onOpenChange={(o) => { if (!o && !replicando) setReplicarPayload(null); }}
            nEleg={replicarPayload.produtoIds.length}
            nIgnorados={replicarPayload.nIgnorados}
            modeloIds={replicarPayload.modeloIds}
            colecaoAtualId={colecaoId}
            replicando={replicando}
            onConfirmar={confirmarReplicar}
          />
        )}

        {/* Resumo MOBILE — Sheet lateral esquerdo (só existe < md; no desktop o aside fixo
            acima já cobre o mesmo painel). */}
        <Sheet open={resumoMobileOpen} onOpenChange={setResumoMobileOpen}>
          <SheetContent side="left" className="w-80 p-0 md:hidden">
            <div className="border-b p-4">
              <h2 className="font-display text-base font-semibold">Resumo da subcoleção</h2>
              <p className="text-xs text-muted-foreground">{colecao?.nome ?? ""}{subAtual ? ` · ${subAtual.nome ?? "Sem subcoleção"}` : ""}</p>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              <ResumoImportadoPanel
                produtos={produtosSubTodos}
                bucket={bucketAtual}
                nivelMacro={nivelMacro}
                categorias={categorias}
                grupos={grupos}
              />
            </div>
          </SheetContent>
        </Sheet>
      </SheetContent>
    </Sheet>
  );
}
