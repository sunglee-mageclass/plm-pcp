import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ArrowLeft, BrushCleaning, ChevronRight, ClipboardList, CopyPlus, PanelLeft, Plus, ShoppingCart, Users } from "lucide-react";
import { mensagemErro, mensagemLacrado, mensagemSalvarProdutoAcabadoComPreco } from "@/lib/erro-mensagem";
import { RecusaEsperadaError } from "@/lib/categoria-card-produto";
import { lacreDaLinha } from "@/lib/lacrado";
import { aplicarLacreNoMerge, falhasMistasDoLote, textoGradeDesfeitaPeloLacre, textoSomaNaoBateLacrado } from "@/lib/lacrado-telas";
import { aplicarOcNoMerge, textoGradeDesfeitaPelaOc } from "@/lib/grade-comprado-produto";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { PedidoOcLoteWizard } from "@/components/shared/PedidoOcLoteWizard";
import { TEXTO_CONFLITO_PEDIDO, type OcCriadaLote, type PedidoOc, type ProdutoPedido } from "@/lib/pedido-oc-lote";
import { EMBED_OC_ITEM_PA, nomeDoFornecedor, ocInfoDeItens } from "@/lib/oc-produto-vinculo";
import { useAuth } from "@/hooks/useAuth";
import { podeVerCustosServidor } from "@/lib/mao-obra";
import { podeVerPrecoVarejo, podeVerPrecoAtacado } from "@/lib/preco-permissao";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { AgrupamentoButton, FilterButton } from "@/components/shared/filters";
import { LupaProduto } from "@/components/shared/LupaProduto";
import { CLASSE_LINHA_CARDS, classeWrapperCard, comItem, itensLupaDosDrafts, reprovadosCardDosDrafts, semItem } from "@/lib/produto-foco";
import { useFocoProduto } from "@/hooks/useFocoProduto";
import { produtoPassaFiltroStatus } from "@/lib/kanban-card-selo";
import { useAgrupamentoState } from "@/hooks/useAgrupamentoState";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { ColabPresenceOverlay } from "@/components/shared/ColabPresenceOverlay";
import { ColabBanner } from "@/components/shared/ColabBanner";
import { useColabRegistro } from "@/hooks/useColabRegistro";
import { mergeDraft, type Conflito } from "@/lib/colab/merge";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import { useOrcamento } from "@/components/otb/orcamento";
import { PlanejamentoDetail } from "@/components/planejamento/PlanejamentoDetail";
import { ProdutoCard } from "./ProdutoCard";
import { fazerPedidoAcabado, lerOcsDosProdutosAcabados } from "./pedido";
import { ResumoRevendaPanel } from "./ResumoRevendaPanel";
import { NovoProdutoDialog } from "./NovoProdutoDialog";
import { EditarMixDialog } from "@/components/plan-tecido/EditarMixDialog";
import { RecolherMenu } from "@/components/plan-tecido/RecolherMenu";
import { ReplicarAcabadoDialog } from "./ReplicarAcabadoDialog";
import {
  chaveDirty, somaPecas, hojeISO, variantesBatemComTotal, erroValidacao,
  produtoPedidoAcabado,
  resolverTravaAcabado, toastTravaAcabado, aplicarResolucaoTravaAcabado, produtosParaSalvar, elegiveisParaCriarCard, textoAvisoReprovadosPulados, precosAposSalvar,
  baselinePatchDoServidor, linhaResumoDeProduto,
  type PrecoPA, type ProdutoDraft, type StatusProduto, type VarianteDraft, type Opt, type CatOpt, type SubOpt, type CorApelidoOpt,
} from "./shared";
import { resumoProduto } from "@/lib/produto-resumo";
import { ResumoVendaDuplo } from "@/components/shared/ResumoVendaDuplo";
import { DEFAULT_TAMANHOS } from "@/components/oc-p-acabado/shared";
import type { EmpresaFornecedor } from "@/components/shared/FornecedorSelect";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import { espelhoFotoDoModelo } from "@/lib/foto-principal";
import { useIntegracaoEstados } from "@/hooks/useIntegracaoEstado";
import { colunasTravadas, ehErroIntegracaoTravado, estadoIntegracaoFresco, invalidarEstadoSeTravado } from "@/lib/integracao/trava";
import { useObrigConfig } from "@/hooks/useObrigConfig";
import { AvisoObrigatorios } from "@/components/shared/AvisoObrigatorios";
import { ehProdutoFaltamObrigatorios, faltasDaRecusaDoProduto, linhasDoAvisoProduto, ProdutoFaltamObrigatoriosError } from "@/lib/obrigatorios/previa-produto";
import { criarLeitorFresco, exigidosDoProduto, portaoDaPrevia, previaComLeituraFresca, type ClienteFresco, type ConfigObrigProduto } from "@/lib/obrigatorios/leitura-fresca-card";
import { dadosDoLotePA, precoEsvaziaCanal, previaDoProdutoPA, unidadesDoSalvarPA } from "./obrigatorios-pa";

type SubRow = { id: string; nome: string; ordem: number };

/**
 * CAMPOS OBRIGATÓRIOS (Deploy E, Task 10A) — a COSTURA do Salvar do Produto Acabado com o PREÇO FIXO na mesma transação: UMA função, chamada de UM ponto (`salvarUmProduto`).
 * Com preço a gravar (`_preco` montado por `montarPrecoPA`) a chamada é `salvar_produto_acabado_com_preco` (preço ANTES do lote, tudo ou nada: se o lote recusa — por exemplo outro obrigatório vazio — o preço também não fica).
 * Sem preço a gravar segue `salvar_produto_acabado`, a chamada de sempre. Todo produto de `salvarUmProduto` JÁ existe (o produto novo nasce no `NovoProdutoDialog`, que não manda preço), então o caminho "produto novo
 * com preço" (`_id` nulo, 2 chamadas) não passa por aqui.
 * Qualquer recusa da função nova quer dizer que NADA foi salvo; as recusas dela viram o texto PT do Produto Acabado e sobem como `RecusaEsperadaError` (o P0409, a trava da Integração, o lacrado e a falta de campo
 * obrigatório NÃO são convertidos: o lote conta cada um pelo `code`/pelo tipo).
 */
async function salvarProdutoAcabadoPA(
  cliente: Pick<typeof supabase, "rpc">,
  i: { id: string; dados: Record<string, unknown>; variantes: ProdutoDraft["variantes"]; revBase: number; preco: PrecoPA | null },
): Promise<{ data: unknown; error: any }> {
  const args = { _id: i.id, _dados: i.dados, _variantes: i.variantes, _rev_base: i.revBase };
  if (!i.preco) return (await cliente.rpc("salvar_produto_acabado" as any, args)) as { data: unknown; error: any };
  const { data, error } = await cliente.rpc("salvar_produto_acabado_com_preco" as any, { ...args, _preco: i.preco } as any);
  if (!error) return { data, error: null };
  const texto = (error as any)?.code === "P0409" ? null : mensagemSalvarProdutoAcabadoComPreco(error);
  return { data: null, error: texto ? new RecusaEsperadaError(texto) : error };
}

// F4a T2 — mapa de condições vazio ESTÁVEL (referência fixa: não invalida memos dos cards enquanto carrega).
const KANBAN_COND_VAZIO: Record<string, Record<string, boolean>> = {};
// Campos do draft que são ESPELHO só-leitura do card (não entram no `chaveDirty` nem no aviso de colab): o kanban (etapa) e a foto do espelho (`espelhoFoto`: anexar
// a foto do produto muda `modelos.fotos_modelo` pelo gatilho `_sync_foto_modelo_do_produto` — o rascunho adota o valor novo, mas isso NÃO é "outra pessoa mudou").
const CAMPOS_ESPELHO_SO_LEITURA: ReadonlySet<string> = new Set([
  "modeloStatusDev", "modeloStatusPlan", "modeloOrdemEnviada", "modeloOrigem", "modeloLancado", "modeloLacre", "espelhoFoto",
]);

// Agrupamento das lanes do canvas — COMBINÁVEL via checkboxes (item 1 do refino, ago/2026;
// padrão do AgrupamentoButton — mesmo componente do Plan. Tecido): "Grupo" e "Categoria" são
// marcáveis juntos → lane por Grupo, com sub-seções por Categoria dentro (Grupo › Categoria
// aninhado, "Sem categoria" sempre por último); só "Grupo" → lanes de grupo; só "Categoria" →
// lanes de categoria (comportamento padrão de sempre); NENHUM marcado → lista plana "Todos".
// Persiste por USUÁRIO no banco (segue o dispositivo) via `useAgrupamentoState` — dimensões
// ativas guardadas como lista ("grupo"/"categoria"). A chave legada de localStorage
// "produto-acabado-agrupar" (incl. os valores antigos exclusivos "grupo"/"categoria"/
// "grupo-categoria") é migrada 1×/usuário pelo `useUiPrefs` (seed idempotente — só se o banco
// ainda não tiver a pref, então não sobrescreve outro dispositivo).
type AgruparEstado = { grupo: boolean; categoria: boolean };

// B1 (FIX WAVE, causa raiz): estas opções são gerenciadas no Cadastro (grupos/categorias/
// subcategorias de produto, cores) — igual a `useOpts`/os `useQuery` de grupos_produto em
// `criacao.planejamento.tsx`/`criacao.desenvolvimento.tsx`, que NÃO fixam staleTime (default
// 0 → sempre stale → refetch a cada mount). Um `staleTime` de 5min aqui fazia um grupo recém
// -criado no Cadastro não aparecer no dropdown do "+ Novo produto" se o Sheet fosse reaberto
// dentro da janela de 5min (cache do QueryClient sobrevive ao fechar/reabrir o Sheet, só não
// refaz o fetch enquanto "fresco") — reproduzido ao vivo, corrigido alinhando ao padrão das
// telas irmãs (sem staleTime) em vez de inventar uma invalidação cruzada Cadastro→aqui.
function useOpt(table: string) {
  return useQuery({
    queryKey: ["opt-produto-acabado", table],
    queryFn: async () => {
      const { data, error } = await supabase.from(table as any).select("id, nome").order("nome");
      if (error) throw error;
      return (data ?? []) as unknown as Opt[];
    },
  });
}
function useOptCat(table: string, fk: string) {
  return useQuery({
    queryKey: ["opt-produto-acabado-cat", table, fk],
    queryFn: async () => {
      const { data, error } = await supabase.from(table as any).select(`id, nome, ${fk}`).order("nome");
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
}

function rowToDraft(row: any): ProdutoDraft {
  const variantes: VarianteDraft[] = ((row.variantes ?? []) as any[])
    // distribuicao: default `{}` (NÃO null) — o _core decide manter/gravar por "chave presente"; `{"distribuicao":null}`
    // gravaria 'null'::jsonb e violaria o CHECK jsonb_typeof='object' (23514), quebrando o Salvar inteiro do PA. Espelha o
    // default do banco (NOT NULL DEFAULT '{}') e o PI. Só viraria null se a variante viesse sem a coluna (embed stale).
    .map((v) => ({ ordem: v.ordem, cor_id: v.cor_id, cor_apelido_id: v.cor_apelido_id, peso: Number(v.peso) || 0, qtd: Number(v.qtd) || 0, distribuicao: (v.distribuicao ?? {}) as any }))
    .sort((a, b) => a.ordem - b.ordem);
  // "Tamanho em" (Tarefa 5): fonte de verdade = `modelos.tamanho_tipo` QUANDO o produto tem card
  // (P-119 A) — SEM card, cai no valor do PRÓPRIO produto (`row.tamanho_tipo`, guardado até o card
  // nascer com ele). `tamanho_tipo_base` guarda o MESMO valor lido agora (nunca editado pela UI).
  const tamanhoTipo = (row.modelo_id ? row.modelo?.tamanho_tipo : row.tamanho_tipo) ?? null;
  const skusRow = Array.isArray(row.modelo?.modelo_skus) ? row.modelo.modelo_skus[0] : null;
  // Complemento "Linha também sem card": `produtos_acabados.linha_id` (coluna nova, fora do types.ts → `any`) é espelhado com `modelos.linha_id`
  // (sempre iguais) — lê o do produto e cai no do modelo (só com card) por segurança.
  const linhaId: string | null = (row.linha_id ?? (row.modelo_id ? row.modelo?.linha_id : null)) ?? null;
  // `status` é coluna nova (types.ts ainda sem ela → lido de `any`); valor fora do CHECK vira null (nunca "inventa" um status).
  const statusProduto: StatusProduto | null = row.status === "pendente" || row.status === "reprovado" ? row.status : null;
  return {
    id: row.id,
    rev: Number(row.rev) || 0,
    nome: row.nome,
    ref: row.ref,
    grupo_id: row.grupo_id,
    categoria_id: row.categoria_id,
    subcategoria1_id: row.subcategoria1_id,
    subcategoria2_id: row.subcategoria2_id,
    categoria_tecido_id: row.categoria_tecido_id ?? null,
    material_aviamento_id: row.material_aviamento_id ?? null,
    colecao_id: row.colecao_id,
    subcolecao: row.subcolecao,
    semana: row.semana,
    empresa_id: row.empresa_id,
    representante_id: row.representante_id,
    ref_fornecedor: row.ref_fornecedor ?? "",
    composicao: row.composicao ?? "",
    grade_proporcao: row.grade_proporcao ?? {},
    qtd_total: row.qtd_total ?? 0,
    valor_unitario: Number(row.valor_unitario) || 0,
    desconto_pct: Number(row.desconto_pct) || 0,
    insumos_total: Number(row.insumos_total) || 0,
    markup_atacado: row.markup_atacado != null ? Number(row.markup_atacado) : null,
    markup_varejo: row.markup_varejo != null ? Number(row.markup_varejo) : null,
    preco_atacado_fixo: row.preco_atacado_fixo != null ? Number(row.preco_atacado_fixo) : null,
    preco_varejo_fixo: row.preco_varejo_fixo != null ? Number(row.preco_varejo_fixo) : null,
    foto_url: row.foto_url ?? null,
    modelo_id: row.modelo_id,
    mix_id: row.mix_id ?? null,
    variantes,
    tamanho_tipo: tamanhoTipo,
    tamanho_tipo_base: tamanhoTipo,
    // Paridade PA/PI (Task 4 + "Linha sem card"): Linha = `produtos_acabados.linha_id` (espelhada em `modelos.linha_id` com card) e status = coluna do PRÓPRIO produto
    // (só vale sem card). A `*Base` guarda o MESMO valor lido agora (nunca editado pela UI) — o Salvar só manda a chave se mudou.
    linhaId,
    linhaIdBase: linhaId,
    statusProduto,
    statusProdutoBase: statusProduto,
    modeloSkusCount: skusRow ? Number(skusRow.count) || 0 : 0,
    modeloPrecoVenda: row.modelo?.preco_venda != null ? Number(row.modelo.preco_venda) : null,
    modeloPrecoAtacado: row.modelo?.preco_atacado != null ? Number(row.modelo.preco_atacado) : null,
    modeloLinhaId: row.modelo?.linha_id ?? null,
    // Foto do espelho (as 4 colunas; SÓ LEITURA, fora do `chaveDirty` e do payload): a foto do produto é `fontesDeProduto(foto_url, espelhoFoto)` — modelo > croqui > desenho
    // técnico > referência (fonte única `@/lib/foto-principal`). Sem card (`modelo` null) = null.
    espelhoFoto: espelhoFotoDoModelo(row.modelo),
    // F4a T2 — kanban do espelho (só-leitura; fora do `chaveDirty`). Sem card (`modelo` null) = null/false.
    modeloStatusDev: row.modelo?.status_desenvolvimento ?? null,
    modeloStatusPlan: row.modelo?.status_planejamento ?? null,
    modeloOrdemEnviada: row.modelo?.ordem_criacao_enviada === true,
    modeloOrigem: row.modelo?.origem ?? null,
    modeloLancado: row.modelo?.lancado === true,
    modeloLacre: lacreDaLinha(row.modelo), // Lacrado (dez/2026): espelho só-leitura; trava SÓ a grade
    // [urg R13 T6] a OC do produto = o ITEM dele (embed `oc_item`) + o cabeçalho + o nº de produtos da OC. Fora do `chaveDirty`.
    oc: ocInfoDeItens(row.oc_item, "acabado"),
  };
}

const SELECT_PRODUTO = `
  id, rev, nome, ref, grupo_id, categoria_id, subcategoria1_id, subcategoria2_id, categoria_tecido_id, material_aviamento_id,
  colecao_id, subcolecao, semana, empresa_id, representante_id, ref_fornecedor, composicao,
  grade_proporcao, qtd_total, valor_unitario, desconto_pct, insumos_total,
  markup_atacado, markup_varejo, preco_atacado_fixo, preco_varejo_fixo, modelo_id, mix_id, foto_url, tamanho_tipo, status, linha_id,
  variantes:produto_acabado_variantes(ordem, cor_id, cor_apelido_id, peso, qtd, distribuicao),
  modelo:modelo_id(preco_venda, preco_atacado, linha_id, fotos_modelo, desenho_tecnico_url, croqui_url, fotos_referencia, tamanho_tipo, modelo_skus(count),
    status_desenvolvimento, status_planejamento, ordem_criacao_enviada, origem, lancado, lacrado, lacrado_em, lacrado_por_nome),
  ${EMBED_OC_ITEM_PA}
`;

// Rótulo PT de cada campo de `chaveDirty` — consumido pelo `rotulo` do ColabBanner (colab Fase
// 3) pra formatar "Nome do produto · Campo" em cada linha de conflito pendente.
const ROTULO_CAMPO_PA: Record<string, string> = {
  nome: "Nome", grupo_id: "Grupo", categoria_id: "Categoria", subcategoria1_id: "Subcategoria 1",
  subcategoria2_id: "Subcategoria 2", categoria_tecido_id: "Categoria do tecido", material_aviamento_id: "Material do aviamento", empresa_id: "Fornecedor", representante_id: "Representante",
  ref_fornecedor: "Ref. Fornecedor", composicao: "Composição", grade_proporcao: "Proporção da grade",
  qtd_total: "Quantidade total", valor_unitario: "Valor unitário", desconto_pct: "Desconto (%)",
  markup_atacado: "Markup Atacado", markup_varejo: "Markup Varejo", preco_atacado_fixo: "Valor atacado", preco_varejo_fixo: "Valor varejo", variantes: "Variantes",
  foto_url: "Foto", tamanho_tipo: "Tamanho em", linhaId: "Linha", statusProduto: "Status",
};

/**
 * Sheet full-screen do planejador Produto Acabado — réplica dos padrões visuais de
 * `PlanTecidoSheet.tsx` (navegação lista→Sheet→grid de subcoleções→canvas, Breadcrumb
 * sticky + UnsavedIndicator, aside de resumo colapsável, lanes por categoria, rodapé
 * fixo) SEM copiar o arquivo. Colab (Fase 3, set/2026): merge de conflito POR PRODUTO
 * (rev+_rev_base+P0409+`mergeDraft`, ver `conflitosPorProduto`/`baseServidorRef` abaixo) —
 * molde = OC P.Acabado, adaptado de 1 registro pra N produtos num array; ring de presença
 * intacto (`ColabPresenceOverlay`).
 */
export function ProdutoAcabadoSheet({ colecaoId, subInicial = null, focoProduto = null, onSubChange, onClose }: {
  colecaoId: string;
  subInicial?: string | null;
  /** `?focoProduto=<id>` da URL (lupa da lista de coleções): depois que os produtos carregam, abre a sub dele e destaca o card (1× por id). */
  focoProduto?: string | null;
  onSubChange?: (subId: string | null) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [view, setView] = useState<"subcolecoes" | "canvas">("subcolecoes");
  const [subAtual, setSubAtual] = useState<{ id: string | null; nome: string | null } | null>(null);
  // F4a T3 — filtro "Status" do canvas (mesmo descritor do Plan. Tecido): default OCULTA reprovados (Dev OU Planejamento);
  // "todos" revela. Só decide o que RENDERIZA — o Salvar segue sobre `drafts`, nada é apagado.
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "sem_reprovado">("sem_reprovado");
  // Ring de presença colaborativa nos campos inline dos cards do canvas (mesmo padrão do
  // canvas do Planejamento — `criacao.planejamento.tsx`). Canal único por COLEÇÃO (o Sheet
  // recebe `colecaoId` por prop); `campoFocadoCanvas` codifica o path do campo focado, que já
  // vem namespaced pelo id do card (`card:<produto.id>:<campo>`, ver `ProdutoCard`), já que há
  // N cards editáveis ao mesmo tempo no canvas.
  const [campoFocadoCanvas, setCampoFocadoCanvas] = useState<string | null>(null);
  const colabScopeRef = useRef<HTMLDivElement>(null);
  // Merge de conflito colaborativo (Fase 3, set/2026 — molde = OC P.Acabado, mas o merge é POR
  // PRODUTO num array, não um registro só). `baseServidorRef` guarda o último snapshot visto do
  // servidor POR PRODUTO (id → ProdutoDraft) — o "base" do merge 3-vias (`mergeDraft`); `touched`
  // é DERIVADO comparando `chaveDirty(draft atual)` vs `chaveDirty(base)` no momento do merge (em
  // vez de rastrear touched via setters — os drafts são tocados de MUITOS pontos: `patchProduto`,
  // `changeProduto`, `onLimpo`, `onCardCriado`, EditarMixDialog etc.; reconstruir do diff evita
  // instrumentar cada um). `conflitosPorProduto` guarda os conflitos pendentes por produto —
  // consumido pelo guard síncrono do save e pelo `ColabBanner`.
  const baseServidorRef = useRef<Record<string, ProdutoDraft>>({});
  const [conflitosPorProduto, setConflitosPorProduto] = useState<Record<string, Conflito[]>>({});
  const [ultimoMergeColab, setUltimoMergeColab] = useState<{ atualizados: number; conflitos: number } | null>(null);
  const { presentes: presentesColab } = useColabRegistro({
    canal: `colab-prod-acabado:${colecaoId}`,
    tabela: "produtos_acabados",
    registroId: colecaoId,
    filtroColuna: "colecao_id",
    onMudancaServidor: () => qc.invalidateQueries({ queryKey: ["produtos-acabados", colecaoId] }),
    campoFocado: campoFocadoCanvas,
  });
  const [drafts, setDrafts] = useState<ProdutoDraft[] | null>(null);
  const [openCards, setOpenCards] = useState<Set<string>>(new Set());
  const [resumoAberto, setResumoAberto] = useState(true);
  const [novoOpen, setNovoOpen] = useState(false);
  const [mixDialogOpen, setMixDialogOpen] = useState(false);
  // Multi-seleção p/ ações em massa (#2.2 Replicar) — espelha o Importado.
  const [selecao, setSelecao] = useState<Set<string>>(new Set());
  const [replicarPayload, setReplicarPayload] = useState<{ produtoIds: string[]; modeloIds: string[]; nIgnorados: number } | null>(null);
  const [replicando, setReplicando] = useState(false);
  // [urg R13 T6] Assistente "Fazer pedido" (`PedidoOcLoteWizard`): `null` = fechado. A lista de produtos é um retrato do momento da
  // abertura (o assistente a congela); o que vale na hora de criar é o estado VIVO (`draftsRef`/`baselineRef`/`temConflitoRef`).
  const [pedidoLote, setPedidoLote] = useState<{ origem: "rodape" | "selecionados" | "card"; produtos: ProdutoPedido[]; jaTemOc: number } | null>(null);
  const { canView } = useAuth();
  const podeVerValores = podeVerCustosServidor(canView);
  // Permissão de preço (19/nov): varejo e atacado SEPARADOS e independentes de custos — o resumo de vendas (Poder de venda + markup) mostra "—"
  // SÓ no canal sem permissão; o cálculo (resumoVenda) e o embed `modelo:modelo_id(preco_venda, preco_atacado…)` NÃO mudam (leitura não trancada).
  const veVarejo = podeVerPrecoVarejo(canView);
  const veAtacado = podeVerPrecoAtacado(canView);
  // Card → "Abrir card no Plan. Produto" abre o `PlanejamentoDetail` INLINE (por cima deste
  // Sheet) em vez de navegar — ele monta seu PRÓPRIO Sheet/guarda de unsaved (não duplicar aqui).
  const [planModeloId, setPlanModeloId] = useState<string | null>(null);
  // Integração (F4) — Fix round 1 (I-1): mapa de estado por modelo_id, mesma fonte do card
  // (`ProdutoCard`, hook singular) — aqui usado no `salvarUmProduto` pra resolver a trava de
  // CADA produto no momento do save (ver comentário completo em `produto-importado/shared.ts`,
  // `resolverTravaImportado` — este espelha `resolverTravaAcabado`).
  const estadosIntegracao = useIntegracaoEstados();
  const agrup = useAgrupamentoState("produto-acabado", ["categoria"]);
  const agrupar: AgruparEstado = { grupo: agrup.isOn("grupo"), categoria: agrup.isOn("categoria") };
  const setAgrupar = (patch: Partial<AgruparEstado>) => {
    const next = { ...agrupar, ...patch };
    agrup.set([next.grupo && "grupo", next.categoria && "categoria"].filter(Boolean) as string[]);
  };
  const resolvedInicialRef = useRef({ done: false });

  // Fix (dono, ago/2026 — "aviso de descarte 2x"): confirmar "Descartar" na saída REAL (fechar o
  // Sheet / breadcrumb / Voltar) passa pelo `open` LOCAL do guarda (não pelo `useBlocker`) e, ao
  // confirmar, chama `onClose` → o pai navega (`navigate({search:{}})`). Nesse instante o Sheet
  // AINDA está montado (React só desmonta depois que o pai re-renderizar sem `colecao` na URL) —
  // o MESMO `useBlocker` intercepta essa navegação de novo (ninguém tinha limpado `dirty`) e
  // mostra um 2º aviso, imediatamente após o 1º já confirmado. `justClosingRef` marca "essa
  // navegação É a consequência da minha própria confirmação, deixa passar" — via REF (não state)
  // porque `navPermitida` roda SÍNCRONO dentro do mesmo clique que dispara `navigate()`, antes de
  // qualquer re-render que um `setState` produziria; consome-se sozinho (1 leitura) pra não virar
  // um bypass permanente do guarda.
  const justClosingRef = useRef(false);

  const navPermitida = useCallback(
    (next: { pathname?: string; search?: Record<string, unknown> }) => {
      if (justClosingRef.current) {
        justClosingRef.current = false;
        return true;
      }
      return String(next?.pathname ?? "").includes("/criacao/produto-acabado") && next?.search?.colecao === colecaoId;
    },
    [colecaoId],
  );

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

  // Item 1 (slots vazios de OTB): {total, realizado} por subcoleção via a MESMA RPC/queryKey
  // (["otb-orcamento"]) que o Plan. Tecido usa p/ vagas — `realizado` conta `modelos` (não
  // `produtos_acabados`), então é o orçamento COMPARTILHADO entre TODOS os planejadores que
  // criam card nesta subcoleção (manufaturados do Plan. Tecido/Produto + revenda daqui), não
  // só os produtos deste planejador. `total` cobre tanto coleção tipo 'orcamento' quanto
  // 'poder_venda' (lido pela própria RPC, sem depender de somar `colecao_semanas` local).
  // Refino (item 1, ago/2026): staleTime 0 + refetch em foco/montagem SEMPRE — o critério do
  // dono é "mudou lá, volto pra cá, número novo". O `staleTime: 30_000` default (herdado pelas
  // outras telas do OTB) deixava "vagas" velhas por até 30s mesmo já invalidado, e não cobre
  // troca de ABA do navegador (QueryClient é por-aba; sem realtime cross-aba de propósito —
  // foco/montagem já resolve o caso real, dentro da mesma aba, que é o critério do dono).
  //
  // FIX (relatado pelo dono, ago/2026 — "8 modelos... deveria mostrar 10-11 de 28, mas marca
  // 2 de 28"): o rail "OTB comprometido" (`ResumoRevendaPanel`) e o grid de subcoleções
  // abaixo usavam ESTE MESMO bucket só pras vagas, mas contavam "comprometido" por
  // `produtos.length`/`itens.length` (só os produtos_acabados deste planejador) — undercounta
  // sempre que a subcoleção também tem cards manufaturados (Plan. Tecido/Produto). Agora os
  // DOIS números do bucket (`total` e `realizado`) alimentam tudo — "vagas = total−realizado"
  // e "comprometido = realizado de total" nunca podem divergir, por construção.
  const orc = useOrcamento({ staleTime: 0, refetchOnWindowFocus: true, refetchOnMount: "always" });
  const bucketDe = (nome: string | null) => (nome ? orc.subcolecao(colecaoId, nome) : null);
  const vagasDe = (nome: string | null): number => {
    const b = bucketDe(nome);
    return b ? Math.max(0, b.total - b.realizado) : 0;
  };

  // ── Opções (taxonomia, cores, fornecedores, tamanhos, markup) — carregadas 1x pra tela toda ──
  const { data: grupos = [] } = useOpt("grupos_produto");
  const { data: categorias = [] } = useOptCat("categorias_produto", "grupo_id") as { data: CatOpt[] };
  const { data: subcats1 = [] } = useOptCat("subcategorias1_produto", "categoria_id") as { data: SubOpt[] };
  const { data: subcats2 = [] } = useOptCat("subcategorias2_produto", "categoria_id") as { data: SubOpt[] };
  const { data: categoriasTecido = [] } = useOpt("categorias_tecido");
  const { data: materiaisAviamento = [] } = useOpt("materiais_aviamento");
  const { data: cores = [] } = useOpt("cores");
  const { data: coresApelido = [] } = useOptCat("cores_apelido", "cor_base_id") as { data: CorApelidoOpt[] };
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-options", "produto-acabado-planner"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id, nome_fantasia, representantes(id, nome)").eq("tipo", "material").order("nome_fantasia");
      if (error) throw error;
      return (data ?? []) as EmpresaFornecedor[];
    },
  });
  const { data: tamanhos = DEFAULT_TAMANHOS } = useQuery({
    queryKey: ["tenant-config-tamanhos-produto-acabado"],
    queryFn: async () => {
      const { data } = await supabase.rpc("get_user_tenant_id" as any);
      if (!data) return DEFAULT_TAMANHOS;
      const { data: cfg } = await supabase.from("tenant_config").select("tamanhos_grade").eq("tenant_id", data as string).maybeSingle();
      const raw = (cfg as any)?.tamanhos_grade;
      return Array.isArray(raw) && raw.length > 0 ? raw.map(String) : DEFAULT_TAMANHOS;
    },
  });
  const { data: linhasMarkup = {} } = useQuery({
    queryKey: ["linhas-markup"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("linhas").select("id, markup");
      if (error) throw error;
      return Object.fromEntries(((data ?? []) as { id: string; markup: number | null }[]).map((r) => [r.id, Number(r.markup) || 0])) as Record<string, number>;
    },
  });
  const categoriaNome = useCallback((id: string | null) => categorias.find((c) => c.id === id)?.nome ?? "?", [categorias]);
  const grupoNome = useCallback((id: string | null) => grupos.find((g) => g.id === id)?.nome ?? "?", [grupos]);
  // Estado combinável (item 1 do refino, ago/2026): NENHUM marcado → lista plana "Todos";
  // os dois marcados → Grupo › Categoria aninhado (lane de TOPO = Grupo, sub-seção = Categoria).
  const semAgrupamento = !agrupar.grupo && !agrupar.categoria;
  const agrupamentoAninhado = agrupar.grupo && agrupar.categoria;
  // Campo/rótulo/fallback do nível MACRO das lanes: Grupo tem precedência quando os dois
  // (ou só Grupo) estão ativos — a lane de TOPO é sempre Grupo no modo aninhado, Categoria
  // vira sub-seção DENTRO dela (ver render abaixo); "nenhum" cai aqui também mas não é
  // consumido pelas lanes (o flat "Todos" não usa `macroCampo`) — só alimenta o fallback do
  // Rail "Tipos de itens" abaixo. Produto sem a taxonomia usada pra agrupar cai numa lane de
  // fallback ("Sem categoria"/"Sem grupo"), NUNCA some (ex. "Cinto Teste": grupo Acessório,
  // categoria NULL — estado válido, vira sub-seção "Sem categoria" dentro da lane "Acessório"
  // no modo aninhado). O Rail "Tipos de itens" (`ResumoRevendaPanel`) recebe esse MESMO nível
  // macro, nunca o modo aninhado cru — mantém o tipo de prop existente (`"categoria" | "grupo"`).
  const nivelMacro: "categoria" | "grupo" = agrupar.grupo ? "grupo" : "categoria";
  const macroNome = nivelMacro === "grupo" ? grupoNome : categoriaNome;
  const macroFallback = nivelMacro === "grupo" ? "Sem grupo" : "Sem categoria";
  const macroCampo = useCallback(
    (p: ProdutoDraft) => (nivelMacro === "grupo" ? p.grupo_id : p.categoria_id),
    [nivelMacro],
  );

  // ── Produtos da coleção inteira — carregados 1x no load inicial (ver effect abaixo). Sem
  //     colab/merge (fora de escopo) — invalidações de cache "de fundo" (após criar/salvar) não
  //     perturbam os `drafts` já em memória, só a query. A ÚNICA re-hidratação fora do load
  //     inicial é `reverterDrafts` (guarda por-subcoleção, abaixo), e só roda no descarte de uma
  //     edição pendente de verdade (gateada por `dirty` no call-site) — nunca ao trocar de
  //     subcoleção "limpo". ──
  const produtosQuery = useQuery({
    queryKey: ["produtos-acabados", colecaoId],
    queryFn: async () => {
      const { data, error } = await supabase.from("produtos_acabados" as any).select(SELECT_PRODUTO).eq("colecao_id", colecaoId).order("nome");
      if (error) throw error;
      return ((data ?? []) as any[]).map(rowToDraft);
    },
  });

  // F4a T2 — selo da etapa do kanban + "Mover para…" no card. Config da loja e condições em LOTE (1 chamada
  // `avaliar_condicoes_kanban` por coleção, NÃO uma por card) carregadas AQUI, sob queryKeys PRÓPRIAS desta tela
  // (nada de `tenant-plan-ficha-config`/`plan-kanban-cond`, que são por-modelo e do Planejamento). Cada
  // `ProdutoCard` só recebe o recorte e monta o selo (`useSeloMoverLote`) — zero fetch por card.
  const tenantIdKanban = useActiveTenantId();
  const { data: kanbanCfgRow, isSuccess: kanbanCfgOk, isError: kanbanCfgErro } = useQuery({
    queryKey: ["pa-kanban-config", tenantIdKanban],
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
      .filter((p) => p.modelo_id && p.modeloOrdemEnviada && !p.modeloLancado)
      .map((p) => p.modelo_id as string))].sort(),
    [produtosQuery.data],
  );
  const { data: kanbanCondMapa, isSuccess: kanbanCondOk, isError: kanbanCondErro } = useQuery({
    queryKey: ["pa-kanban-cond", colecaoId, modeloIdsKanban],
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

  // CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 10, PARTE II) — a PRÉVIA do Salvar de cada produto com card (config da loja + o card como o kanban o vê). Só decide com a config PRONTA e sem erro
  // (`exigidosDoProduto`); carregando ou com erro de leitura NÃO bloqueia — o banco decide. O mapa `pa-kanban-cond` é só o PORTÃO (há algo exigido?): a conta decisiva lê o card AGORA
  // (`leitura-fresca-card`: condição E posição, UMA ida para todos os produtos do lote), igual ao Importado. O Salvar anterior, o merge de um P0409 ou a edição de outra pessoa não geram bloqueio falso.
  // Tudo é lido por REF na hora de salvar: o laço do "Fazer pedido" chama `salvarUmProduto` vários awaits depois do clique.
  const obrigCfg = useObrigConfig(tenantIdKanban);
  const obrigRef = useRef<{ config: ConfigObrigProduto; condMap: Record<string, Record<string, boolean>>; tenantId: string | null }>({ config: { pronto: false, erro: false, cfg: obrigCfg.cfg, kanbanCfg, kanbanCfgPronta: false }, condMap: KANBAN_COND_VAZIO, tenantId: null });
  obrigRef.current = { config: { pronto: obrigCfg.pronto, erro: obrigCfg.erro, cfg: obrigCfg.cfg, kanbanCfg, kanbanCfgPronta: kanbanCfgOk }, condMap: kanbanCondMap, tenantId: tenantIdKanban ?? null };
  const leitorFrescoRef = useRef<ReturnType<typeof criarLeitorFresco> | null>(null);
  if (!leitorFrescoRef.current) leitorFrescoRef.current = criarLeitorFresco(supabase as unknown as ClienteFresco, () => obrigRef.current.tenantId);
  /**
   * Os campos exigidos que este Salvar deixaria vazios (prévia), com o que a conta usou (para o aviso ao vivo). `null` = pode enviar OU não dá para decidir (o banco decide); só produto JÁ salvo e ligado a card.
   * Ordem: (1) portão síncrono — o mapa da tela (pode estar velho) diz SE há algo exigido e este Salvar mudou alguma unidade; fora disso, zero ida ao servidor e zero `await`;
   * (2) leitura fresca da condição E da posição do card; (3) a conta decisiva com o que veio dela. Leitura que falha = não decide.
   */
  const previaDoSalvarPA = (p: ProdutoDraft, dados: Record<string, unknown>, preco: PrecoPA | null, servidor: ProdutoDraft | undefined) => {
    if (!servidor || !p.modelo_id) return null;
    if (precoEsvaziaCanal(preco)) return null; // esvaziar o preço pode fazer o card voltar de coluna depois do `_preco`: a prévia não decide, o banco julga (regra 12)
    const modeloId = p.modelo_id;
    const { config, condMap } = obrigRef.current;
    const doMapa = exigidosDoProduto(config, p, Object.hasOwn(condMap, modeloId) ? condMap[modeloId] : null);
    if (!portaoDaPrevia(doMapa, unidadesDoSalvarPA({ p, servidor, dados, preco }))) return null;
    return previaComLeituraFresca({
      lerFresco: () => leitorFrescoRef.current!(modeloId),
      exigidosCom: (f) => exigidosDoProduto(config, p, f.cond, f.posicao),
      conta: (exigidos, cond) => previaDoProdutoPA({ p, servidor, dados, preco, exigidos, cond }),
    });
  };
  // O Salvar de um produto RECUSADO por obrigatório (pela prévia ou pelo banco): `faltam` = as chaves dos campos; `chave` = o rascunho (`chaveDirty`) no momento da recusa do BANCO; `exigidos`/`cond` = o que a
  // prévia usou (o aviso ao vivo se refaz com eles, sem piscar quando o mapa da tela muda). Nada fica gravado nem marcado como limpo: o produto segue "editado" e o aviso mostra o produto e os campos acima do rodapé.
  const [recusasObrig, setRecusasObrig] = useState<Record<string, { faltam: string[]; origem: "previa" | "banco"; chave: string; exigidos?: string[]; cond?: Record<string, boolean> }>>({});

  // Baseline de dirty POR PRODUTO (id → snapshot serializado dos campos de `chaveDirty`) — não
  // é o `useDirtySnapshot` de 1 blob só. Achado no fix round 1: "Fazer pedido" já persiste o
  // produto via `salvarUmProduto` ANTES de navegar (item 4a), mas um baseline de blob único só
  // zera com `markClean()` do Salvar em LOTE — a navegação subsequente via `useBlocker` via
  // `navigate()` continuava vendo `dirty=true` (achando que a Compra recém-persistida ainda
  // estava suja) e disparava "Descartar alterações?" logo depois do toast de sucesso, uma
  // contradição visual (dado JÁ salvo, prompt dizendo o contrário). Com baseline por produto,
  // `salvarUmProduto` marca SÓ o produto que persistiu, sem esconder edições pendentes dos
  // demais cards abertos ao mesmo tempo.
  const [baseline, setBaseline] = useState<Record<string, string>>({});
  const dirty = (drafts ?? []).some((p) => JSON.stringify(chaveDirty(p)) !== baseline[p.id]);
  // Item 7: QUALQUER produto com conflito pendente barra Salvar/Fazer pedido — via disabled
  // (async, primeiro freio) E o guard síncrono no `mutationFn` de `salvarMut` (item 4, acima).
  const temConflitoPendente = Object.values(conflitosPorProduto).some((cs) => cs.length > 0);
  // O aviso de campo obrigatório de cada produto recusado — DERIVADO a cada render (nada de efeito que apaga estado): some se o produto saiu da lista; na recusa do BANCO, quando o rascunho mudou
  // (a pessoa mexeu e pode tentar de novo); na da PRÉVIA, quando a conta ao vivo (a mesma do Salvar) já dá `[]`. Quem salvou com sucesso foi tirado do estado em `salvarUmProduto`.
  const avisosObrigPA = Object.entries(recusasObrig).flatMap(([id, r]) => {
    const d = (drafts ?? []).find((x) => x.id === id);
    if (!d) return [];
    let faltam = r.faltam;
    if (r.origem === "previa") {
      // a MESMA conta do Salvar, contra as condições que ela usou; sem base do servidor para recalcular, a recusa fica como veio
      const servidor = baseServidorRef.current[id];
      if (servidor && r.exigidos && r.cond) {
        const { dados, preco } = dadosDoLotePA(d, servidor);
        faltam = previaDoProdutoPA({ p: d, servidor, dados, preco, exigidos: r.exigidos, cond: r.cond });
        if (faltam.length === 0) return [];
      }
    } else if (JSON.stringify(chaveDirty(d)) !== r.chave) return [];
    return linhasDoAvisoProduto("pa", d.nome, faltam).map((l, i) => ({ ...l, chave: `${id}-${i}` }));
  });
  // [urg R13] leituras VIVAS para o laço do pedido em lote (que roda vários awaits depois do clique): o closure do render que
  // abriu o diálogo ficaria velho. Atribuídas a cada render.
  const draftsRef = useRef<ProdutoDraft[] | null>(null);
  draftsRef.current = drafts;
  const baselineRef = useRef<Record<string, string>>({});
  baselineRef.current = baseline;
  const temConflitoRef = useRef(false);
  temConflitoRef.current = temConflitoPendente;
  // Saída real confirmada ("Descartar"): arma `justClosingRef` (comentário acima, ao lado de
  // `navPermitida`) ANTES de navegar — sem isso a navegação do próprio `onClose` seria bloqueada
  // de novo pelo mesmo guarda. Também zera o dirty "de verdade" (baseline = estado atual dos
  // drafts) — o Sheet está desmontando de qualquer forma, mas isso evita um flash de "ainda sujo"
  // se por algum motivo o pai não desmontar na hora (ex.: outro guard segurando a navegação).
  const fecharDeVez = useCallback(() => {
    justClosingRef.current = true;
    setBaseline((b) => {
      if (!drafts) return b;
      const limpo = Object.fromEntries(drafts.map((p) => [p.id, JSON.stringify(chaveDirty(p))]));
      return { ...b, ...limpo };
    });
    onClose();
  }, [drafts, onClose]);
  const { requestClose, requestAction, confirm } = useUnsavedGuard({ dirty, onClose: fecharDeVez, blockNav: true, navPermitida });

  const marcarProdutoLimpo = (p: ProdutoDraft) => setBaseline((b) => ({ ...b, [p.id]: JSON.stringify(chaveDirty(p)) }));

  // Load inicial: seed normal (sem merge, sem conflito) — mesmo shape que alimenta `baseline`.
  // Refetch subsequente (Realtime, `onMudancaServidor` acima, OU invalidação "de fundo" após
  // criar/salvar): MERGE POR PRODUTO em vez de sobrescrever às cegas — cada produto tem seu
  // próprio `mergeDraft` (base=`baseServidorRef[id]` · draft=o card local · fresh=a linha nova
  // do servidor · touched=diff local vs base, DERIVADO na hora por `chaveDirty`, ver comentário
  // acima de `baseServidorRef`). Produto sem edição local pendente simplesmente adota o fresh
  // (mergeDraft já faz isso quando `touched` vazio — comportamento idêntico ao antes, "sem
  // colab"). Produto excluído no servidor por outra aba (sumiu do `fresh`) é removido do
  // draft SE eu não tinha edição pendente nele — com edição pendente, um conflito de linha é
  // sinalizado (path `__produto__`) e o card fica (evita apagar trabalho em andamento sem
  // aviso). Espelha o padrão anti-drift de `reverterDrafts` (não mexe em produto sem motivo).
  useEffect(() => {
    if (!produtosQuery.data) return;
    if (drafts === null) {
      setDrafts(produtosQuery.data);
      setBaseline(Object.fromEntries(produtosQuery.data.map((p) => [p.id, JSON.stringify(chaveDirty(p))])));
      baseServidorRef.current = Object.fromEntries(produtosQuery.data.map((p) => [p.id, p]));
      return;
    }
    const freshById = new Map(produtosQuery.data.map((p) => [p.id, p]));
    let totalAtualizados = 0;
    let espelhoMudou = false;
    const novosConflitos: Record<string, Conflito[]> = {};
    // IDs que PASSARAM pelo merge nesta rodada (têm base+fresh, ou o caso __produto__). Só esses
    // podem ter seu conflito RECONSTRUÍDO — os demais (produtos de OUTRA subcoleção não carregados
    // agora) mantêm o conflito que já tinham. Poda de conflito-fantasma: ver setConflitosPorProduto.
    const idsProcessados = new Set<string>();
    const proximosDrafts: ProdutoDraft[] = [];
    for (const draft of drafts) {
      const base = baseServidorRef.current[draft.id];
      const fresh = freshById.get(draft.id);
      if (!base || !fresh) {
        // Produto novo nesta sessão (nasceu localmente via NovoProdutoDialog — já teve seu
        // baseServidorRef seedado no onCreated, então cai aqui só se a query ainda não
        // refletiu) OU produto sumiu do servidor (excluído por outra aba).
        if (fresh) proximosDrafts.push(draft); // ainda existe, base só não foi seedada ainda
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
      const m = mergeDraft({ base: base as any, draft: draft as any, fresh: fresh as any, touched });
      // LACRADO (dez/2026), achado I1: outra pessoa FECHOU o produto enquanto a grade dele estava em edição aqui — o lacre chega pela releitura. A GRADE volta ao valor salvo (qtd total, proporção, qtd e
      // distribuição por cor; só isso) e o resto da edição continua; 1 aviso com o nome de quem fechou. Os conflitos que esses campos dariam somem (o rascunho passou a ser o do servidor neles).
      const lac = aplicarLacreNoMerge(m as { valor: ProdutoDraft; conflitos: Conflito[] }, base as ProdutoDraft, fresh as ProdutoDraft);
      if (lac.aviso) {
        m.valor = lac.valor as typeof m.valor;
        m.conflitos = lac.conflitos;
        toast.warning(textoGradeDesfeitaPeloLacre({ produto: draft.nome, porNome: lac.aviso.porNome }));
      }
      // E2 (grade em mão dupla), achado I-3: outra pessoa VINCULOU a OC (ou o item foi recebido) enquanto a grade estava em edição aqui — mesmo molde do lacre: a grade volta ao valor salvo e o resto da edição continua; 1 aviso.
      const ocm = aplicarOcNoMerge(m as { valor: ProdutoDraft; conflitos: Conflito[] }, base as ProdutoDraft, fresh as ProdutoDraft);
      if (ocm.aviso) {
        m.valor = ocm.valor as typeof m.valor;
        m.conflitos = ocm.conflitos;
        toast.warning(textoGradeDesfeitaPelaOc({ produto: draft.nome, dono: ocm.aviso.dono }));
      }
      // F4a T2 — o espelho do card (etapa do kanban e foto) é só-leitura e muda quando EU movo o card ou anexo a foto (ou outra pessoa/o motor):
      // o rascunho adota o valor novo (selo/foto certos), mas NÃO conta como "atualizado por outra pessoa" (sem o aviso do banner).
      const atualizadosReais = m.atualizados.filter((k) => !CAMPOS_ESPELHO_SO_LEITURA.has(k));
      if (atualizadosReais.length > 0) totalAtualizados++;
      else if (m.atualizados.length > 0) espelhoMudou = true;
      if (m.conflitos.length > 0) novosConflitos[draft.id] = m.conflitos; // ausência = convergiu → poda
      // rev nunca é "tocado" (não está em chaveDirty) — sempre adota o do fresh (senão o save
      // seguinte compararia contra um rev velho e tomaria P0409 falso-positivo do meu próprio save).
      proximosDrafts.push({ ...(m.valor as ProdutoDraft), rev: fresh.rev });
    }
    // Produtos novos no servidor (criado por outra aba) que eu ainda não tenho localmente.
    const idsNovosDoServidor: string[] = [];
    for (const fresh of produtosQuery.data) {
      if (!drafts.some((d) => d.id === fresh.id)) { proximosDrafts.push(fresh); idsNovosDoServidor.push(fresh.id); }
    }
    baseServidorRef.current = Object.fromEntries(produtosQuery.data.map((p) => [p.id, p]));

    // Fix round 1 (review Opus, M1): re-baseline pelo SERVIDOR (`fresh`) para todo id que passou
    // pelo merge (`idsProcessados`) + os novos que apareceram agora (`idsNovosDoServidor`). Sem
    // isto, um produto que adotou valores do fresh sem eu ter tocado aqui (outra aba salvou, ou
    // o `_touched` de uma variante volta a `false` pós-save no Importado) ficava "phantom dirty"
    // contra o baseline VELHO e era reenviado no próximo Salvar sem edição real — reabrindo a
    // causa (a) por outra porta (`baselinePatchDoServidor`, `produto-acabado/shared.ts`).
    setBaseline((b) => ({
      ...b,
      ...baselinePatchDoServidor(idsProcessados, freshById, chaveDirty),
      ...baselinePatchDoServidor(idsNovosDoServidor, freshById, chaveDirty),
    }));

    // Conflitos: RECONSTRÓI o conjunto p/ os produtos processados — mantém quem ainda conflita,
    // REMOVE quem convergiu (o servidor passou a coincidir com o meu draft SEM eu ter clicado
    // "resolver"). ⚠️ Isto roda SEMPRE, fora do early-return abaixo: um conflito-fantasma faz
    // `temConflitoPendente` travar o Salvar mesmo quando `drafts` não mudou nesta passada (achado
    // da revisão adversarial — spread-merge nunca removia a chave convergida). Produtos NÃO
    // processados (outra subcoleção) preservam o conflito que tinham.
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
  }, [produtosQuery.data]);

  // Guarda por-subcoleção (ago/2026): "Descartar" ao trocar/sair de subcoleção precisa REVERTER
  // os drafts ao último SALVO antes de navegar — sem isso o usuário voltaria a ver a MESMA
  // edição pendente (ela mora em `drafts`, que sobrevive à troca de view/sub). Reidrata pelo
  // MESMO caminho do load inicial (efeito acima, `produtosQuery.data` → `setDrafts`/`setBaseline`).
  // Achado de revisão (ago/2026): só CHAMAR isto quando `dirty` — o próprio wrapper (`requestAction`
  // no call-site) gateia, então esta função assume que só roda com edição pendente de verdade.
  // 2 passos: (1) SÍNCRONO — se o cache já tem o snapshot pré-edição (`qc.getQueryData`, o mesmo
  // que alimentou o load inicial), aplica ele a `drafts`/`baseline` NA HORA, sem esperar rede —
  // sem isso a janela do `await` deixava o usuário editar DE NOVO no meio do roundtrip e o
  // `setDrafts(fresh)` tardio apagava essa 2ª edição sem aviso (achado da revisão: "navego limpo →
  // edito durante o refetch → refetch resolve → perde sem dialog"). (2) `refetchQueries` em
  // BACKGROUND pra garantir que o snapshot não está stale (outra aba/usuário pode ter salvo
  // algo diferente) — se vier um resultado diferente do cache, substitui de novo.
  // "Descartar alterações" também descarta CONFLITOS pendentes (o usuário optou por jogar fora
  // toda edição local, inclusive a que gerou o conflito) e resincroniza `baseServidorRef` — sem
  // isso, o próximo merge compararia contra uma base velha e apontaria um conflito fantasma.
  const reverterDrafts = useCallback(async () => {
    const cached = qc.getQueryData<ProdutoDraft[]>(["produtos-acabados", colecaoId]);
    if (cached) {
      setDrafts(cached);
      setBaseline(Object.fromEntries(cached.map((p) => [p.id, JSON.stringify(chaveDirty(p))])));
      baseServidorRef.current = Object.fromEntries(cached.map((p) => [p.id, p]));
      setConflitosPorProduto({});
      setUltimoMergeColab(null);
    }
    await qc.refetchQueries({ queryKey: ["produtos-acabados", colecaoId] });
    const fresh = qc.getQueryData<ProdutoDraft[]>(["produtos-acabados", colecaoId]);
    if (!fresh) return;
    setDrafts(fresh);
    setBaseline(Object.fromEntries(fresh.map((p) => [p.id, JSON.stringify(chaveDirty(p))])));
    baseServidorRef.current = Object.fromEntries(fresh.map((p) => [p.id, p]));
    setConflitosPorProduto({});
    setUltimoMergeColab(null);
  }, [qc, colecaoId]);

  // Resolve a subcoleção da URL (deep-link) uma vez, assim que a lista carregar.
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

  const patchProduto = (id: string, patch: Partial<ProdutoDraft>) =>
    setDrafts((ds) => (ds ? ds.map((p) => (p.id === id ? { ...p, ...patch } : p)) : ds));
  const changeProduto = (next: ProdutoDraft) => setDrafts((ds) => (ds ? ds.map((p) => (p.id === next.id ? next : p)) : ds));
  const removeProduto = (id: string) => setDrafts((ds) => (ds ? ds.filter((p) => p.id !== id) : ds));
  const toggleCard = (id: string) => setOpenCards((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // Recolher/expandir (#2.1 — RecolherMenu, espelha o Importado). Lanes recolhidas: Set de laneKey
  // ("__sem__" p/ null). Vazio = todas expandidas.
  const [lanesRecolhidas, setLanesRecolhidas] = useState<Set<string>>(new Set());
  const laneRecolhida = (laneKey: string | null) => lanesRecolhidas.has(laneKey ?? "__sem__");
  const toggleLane = (laneKey: string | null) => setLanesRecolhidas((s) => { const k = laneKey ?? "__sem__"; const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const toggleSel = (id: string) => setSelecao((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  // Replicar em massa (#2.2, espelha o Importado). Só produtos MATERIALIZADOS (com modelo_id) são
  // elegíveis — a RPC precisa da raiz da família p/ versionar; sem card = ignorado (aviso).
  const handleReplicarClick = () => {
    const selecionados = (drafts ?? []).filter((d) => selecao.has(d.id));
    const elegiveis = selecionados.filter((d) => !!d.modelo_id);
    const produtoIds = elegiveis.map((d) => d.id);
    const nIgnorados = selecionados.length - elegiveis.length;
    if (produtoIds.length === 0) {
      toast.error("Selecione ao menos um produto com card no Planejamento para replicar.");
      return;
    }
    setReplicarPayload({ produtoIds, modeloIds: elegiveis.map((d) => d.modelo_id as string), nIgnorados });
  };
  // Criar card em massa (#2.3, espelha o Importado). Só rascunhos SEM card (modelo_id null).
  // Tarefa 5: `_criar_card_produto_acabado_core`/`_lote_core` materializam o modelo a partir da
  // linha SALVA do produto (`tamanho_tipo` inclusive, P-119 A) — um rascunho sujo (ex.: "Tamanho
  // em" trocado sem clicar Salvar) nasceria o card com o valor VELHO. Salva os sujos ANTES,
  // mesmo precedente do "Fazer pedido" (ProdutoCard, item 4a).
  const criarCardsClick = async () => {
    const selecionados = (drafts ?? []).filter((d) => selecao.has(d.id));
    // Paridade PA/PI: reprovado NÃO vira card (gate no servidor, P0001 `produto_reprovado_sem_card:`) e o lote é TUDO-OU-NADA —
    // então os reprovados saem ANTES do RPC e a pessoa é avisada (o P0001 fica de rede de segurança).
    const { elegiveis: idsSemCard, reprovados: idsReprovados } = elegiveisParaCriarCard(selecionados);
    if (idsSemCard.length === 0) {
      if (idsReprovados.length > 0) toast.warning(textoAvisoReprovadosPulados(idsReprovados.length));
      else toast.info("Os selecionados já têm card no Planejamento.");
      return;
    }
    // Fix round (I-1): guard SÍNCRONO — QUALQUER selecionado com conflito pendente bloqueia o
    // lote inteiro ANTES de qualquer RPC (mesma classe de risco do Salvar em lote/"Fazer pedido").
    if (selecionados.some((d) => (conflitosPorProduto[d.id]?.length ?? 0) > 0)) {
      toast.error("Há conflitos de edição pendentes nos selecionados — resolva-os antes de criar o(s) card(s).");
      return;
    }
    setReplicando(true);
    try {
      const sujos = selecionados.filter((d) => idsSemCard.includes(d.id) && JSON.stringify(chaveDirty(d)) !== baseline[d.id]);
      for (const p of sujos) await salvarUmProduto(p);
      const { data, error } = await supabase.rpc("criar_cards_produto_acabado" as any, { _produto_ids: idsSemCard });
      if (error) throw error;
      const res = (data ?? []) as { produto_id: string; modelo_id: string }[];
      // Patch local: cada produto recém-materializado ganha o modelo_id (habilita Replicar/esconde criar).
      setDrafts((ds) => (ds ? ds.map((p) => {
        const hit = res.find((r) => r.produto_id === p.id);
        return hit ? { ...p, modelo_id: hit.modelo_id } : p;
      }) : ds));
      qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
      qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
      setSelecao(new Set());
      toast.success(`${res.length} card(s) criado(s) no Planejamento.`);
      if (idsReprovados.length > 0) toast.warning(textoAvisoReprovadosPulados(idsReprovados.length));
    } catch (e) {
      toast.error(mensagemErro(e, "Falha ao criar card(s)."));
    } finally {
      setReplicando(false);
    }
  };
  const confirmarReplicar = async (destinoColId: string, destinoSubId: string | null) => {
    const payload = replicarPayload;
    if (!payload) return;
    setReplicando(true);
    try {
      const { data, error } = await supabase.rpc("replicar_produtos_acabados" as any, {
        _destino_colecao_id: destinoColId, _destino_subcolecao_id: destinoSubId, _produto_ids: payload.produtoIds,
      });
      if (error) throw error;
      const res = (data ?? []) as { origem_produto_id: string; novo_produto_id: string; novo_modelo_id: string }[];
      for (const cid of new Set([destinoColId, colecaoId])) {
        qc.invalidateQueries({ queryKey: ["produtos-acabados", cid] });
      }
      qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
      qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
      qc.invalidateQueries({ queryKey: ["versoes-familia"] }); // P-152: a lista de versões mudou
      setReplicarPayload(null);
      setSelecao(new Set());
      toast.success(`${res.length} card(s) replicado(s).`);
    } catch (e) {
      toast.error(mensagemErro(e, "Falha ao replicar."));
    } finally {
      setReplicando(false);
    }
  };

  const produtosDeSub = (nome: string | null) => (drafts ?? []).filter((p) => (p.subcolecao ?? null) === nome);

  // Reconcilia um P0409 de UM produto (alguém salvou aquele card no meio): recarrega SÓ ele do
  // servidor e funde com a edição local (mesmo padrão 3-vias do molde OC P.Acabado — aqui o
  // "registro" é UM produto do array). base = último snapshot visto (`baseServidorRef`) · meu =
  // `p` (o que eu tentava salvar) · fresh = recarregado · touched = diff local vs base. Os
  // campos que só o servidor mudou são adotados; os que EU editei E o servidor também mudou
  // viram conflito (`conflitosPorProduto[p.id]`) — bloqueia o PRÓXIMO save até resolver (item 4).
  // Atualiza `drafts`/`baseline`/`baseServidorRef` daquele produto; não mexe nos demais.
  const reconciliarProdutoP0409 = async (p: ProdutoDraft) => {
    const { data, error } = await supabase.from("produtos_acabados" as any).select(SELECT_PRODUTO).eq("id", p.id).maybeSingle();
    if (error || !data) return; // produto sumiu (excluído por outra aba) — o merge do refetch geral cuida do aviso
    const fresh = rowToDraft(data);
    const base = baseServidorRef.current[p.id] ?? fresh;
    const touched = new Set(
      (Object.keys(chaveDirty(p)) as (keyof ReturnType<typeof chaveDirty>)[]).filter(
        (k) => JSON.stringify((chaveDirty(p) as any)[k]) !== JSON.stringify((chaveDirty(base) as any)[k]),
      ),
    );
    const m = mergeDraft({ base: base as any, draft: p as any, fresh: fresh as any, touched });
    // LACRADO (dez/2026), achado I2 da revisão: a pessoa que salvou no meio pode ter FECHADO o produto. Sem passar pelo gancho aqui, o `fresh` (já lacrado) virava a base e a grade que eu digitei ficava suja para sempre
    // (o merge periódico olha "a base já era lacrada" e nunca restaura): campos travados, todo Salvar recusado. Mesmo gancho e mesmo aviso do merge periódico.
    const lac = aplicarLacreNoMerge(m as { valor: ProdutoDraft; conflitos: Conflito[] }, base as ProdutoDraft, fresh as ProdutoDraft);
    if (lac.aviso) {
      m.valor = lac.valor as typeof m.valor;
      m.conflitos = lac.conflitos;
      toast.warning(textoGradeDesfeitaPeloLacre({ produto: p.nome, porNome: lac.aviso.porNome }));
    }
    // E2, achado I-3: a pessoa que salvou no meio pode ter VINCULADO a OC — mesmo gancho do merge periódico (sem ele a grade digitada ficaria presa, travada e suja).
    const ocm = aplicarOcNoMerge(m as { valor: ProdutoDraft; conflitos: Conflito[] }, base as ProdutoDraft, fresh as ProdutoDraft);
    if (ocm.aviso) {
      m.valor = ocm.valor as typeof m.valor;
      m.conflitos = ocm.conflitos;
      toast.warning(textoGradeDesfeitaPelaOc({ produto: p.nome, dono: ocm.aviso.dono }));
    }
    const fundido: ProdutoDraft = { ...(m.valor as ProdutoDraft), rev: fresh.rev };
    baseServidorRef.current = { ...baseServidorRef.current, [p.id]: fresh };
    setDrafts((ds) => (ds ? ds.map((d) => (d.id === p.id ? fundido : d)) : ds));
    if (m.conflitos.length > 0) {
      setConflitosPorProduto((prev) => ({ ...prev, [p.id]: m.conflitos }));
    } else {
      // Fix round 1 (review Opus, H1): NÃO usar `marcarProdutoLimpo(fundido)` — `fundido`
      // preserva os campos que EU toquei e a RPC nunca persistiu (deu P0409). Marcar como
      // "limpo" o próprio merge fazia o produto desaparecer do PRÓXIMO Salvar
      // (`produtosParaSalvar` o comparava contra si mesmo) mesmo com edição pendente de
      // verdade. O baseline tem que vir do SERVIDOR (`fresh`), nunca do resultado do merge —
      // aí o produto continua dirty exatamente enquanto `fundido` divergir do que o servidor
      // tem (`baselinePatchDoServidor`, `produto-acabado/shared.ts`).
      setBaseline((b) => ({ ...b, ...baselinePatchDoServidor([p.id], new Map([[p.id, fresh]]), chaveDirty) }));
    }
  };

  // Save de UM produto — fonte ÚNICA reusada pelo Salvar em lote (abaixo) E pelo "Fazer
  // pedido" de cada card (`ProdutoCard`, que precisa persistir a Compra ANTES de gerar a OC —
  // fix round 1 item 4). Nunca redistribui sozinho (`redistribuir:"false"` sempre, via
  // `montarDadosProduto`) — bloqueia com mensagem clara em vez de mandar o servidor rejeitar.
  // Colab (Fase 3): manda `_rev_base: p.rev` — a RPC dá P0409 se outra pessoa salvou ESTE
  // produto desde que eu o carreguei; reconciliado por `reconciliarProdutoP0409` (acima).
  const salvarUmProduto = async (p0: ProdutoDraft) => {
    if (!variantesBatemComTotal(p0)) {
      // Lacrado (M5 da revisão): produto fechado não deixa "Redistribuir por peso" nem corrigir à mão — o aviso aponta a saída de verdade (reabrir o lacrado).
      throw erroValidacao(
        p0.modeloLacre?.lacrado
          ? textoSomaNaoBateLacrado({ nome: p0.nome, soma: somaPecas(p0), total: p0.qtd_total, porNome: p0.modeloLacre.porNome })
          : `A soma das variantes (${somaPecas(p0)}) precisa bater com a Qtd total (${p0.qtd_total}) de "${p0.nome}" — use "Redistribuir por peso" ou corrija manualmente.`,
      );
    }
    // Integração (F4) — Fix round 1 (I-1/M-3, ruling da revisão) — espelha `salvarUmProduto` do
    // Importado (`ProdutoImportadoSheet.tsx`, mesmo comentário completo lá): NUNCA reenviar um
    // campo travado (nome/ref/foto/preço-varejo+markup-varejo) como o usuário o deixou — reverte
    // ao valor do servidor ANTES de montar o payload, avisando em PT só se foi editado nesta
    // sessão e de fato divergia.
    const travaAtual = p0.modelo_id ? colunasTravadas(estadosIntegracao[p0.modelo_id] ?? null) : new Set<string>();
    const servidorAtual = baseServidorRef.current[p0.id];
    const touchedAgora = new Set(
      (Object.keys(chaveDirty(p0)) as (keyof ReturnType<typeof chaveDirty>)[]).filter(
        (k) => servidorAtual && JSON.stringify((chaveDirty(p0) as any)[k]) !== JSON.stringify((chaveDirty(servidorAtual) as any)[k]),
      ),
    );
    const resolucao = resolverTravaAcabado({ enviado: p0, servidor: servidorAtual, travaAtual, touched: touchedAgora });
    const p = aplicarResolucaoTravaAcabado(p0, resolucao);
    // N-1 (Fix round 2): `variantesParaServidor` é um patch SEPARADO (array) — precisa entrar no
    // mesmo revert do draft vivo (espelha ProdutoImportadoSheet.tsx).
    // R2-2 (Fix round 3): quando as cores mudaram e `variantes` é revertido pro valor do servidor,
    // `qtd_total` tem que ser revertido junto (senão a soma na tela diverge do que o servidor vai
    // persistir e a próxima gravação dispara P0001 "soma variantes N difere total M").
    if (Object.keys(resolucao.paraServidor).length > 0 || resolucao.variantesParaServidor) {
      const idAlvo = p0.id;
      setDrafts((ds) => (ds ? (ds.map((x) => (x.id === idAlvo
        ? {
            ...x, ...resolucao.paraServidor,
            ...(resolucao.variantesParaServidor ? { variantes: resolucao.variantesParaServidor } : {}),
            ...(resolucao.qtdTotalParaServidor != null ? { qtd_total: resolucao.qtdTotalParaServidor } : {}),
          }
        : x)) as ProdutoDraft[]) : ds));
      if (resolucao.avisos.length > 0) toast.warning(`"${p0.nome}": ${toastTravaAcabado(resolucao.avisos)}`);
    }
    // P-393 / Task 10A — o preço fixo vai no `_preco` de `salvar_produto_acabado_com_preco` (grava ANTES do lote, na MESMA transação) e o canal que o leva manda `markup: null` no `_dados` do lote (`markupsParaLote`).
    // O `_dados` do lote é UM objeto só: o que vai ao RPC é o mesmo que a prévia dos campos obrigatórios confere (`dadosDoLotePA`), e o `_preco` também conta na prévia.
    const { dados: dadosLote, plano, preco } = dadosDoLotePA(p, servidorAtual);
    // CAMPOS OBRIGATÓRIOS (Task 10, PARTE II) — PRÉVIA do que o banco julgará (`_obrig_antes`/`_obrig_depois` em `salvar_produto_acabado`): só-leitura, depois do revert da trava (`p` já revertido) e
    // só com `await` quando passa do portão (algo exigido + unidade mudada). Produto bloqueado NÃO é enviado e fica "editado" (nada o marca limpo); os demais do lote gravam. Sem leitura fresca o banco decide.
    const previaPendente = previaDoSalvarPA(p, dadosLote, preco, servidorAtual); // `null` = nem passou do portão: nenhum `await`, nenhuma ida ao servidor
    const previa = previaPendente ? await previaPendente : null;
    if (previa) {
      setRecusasObrig((r) => ({ ...r, [p.id]: { faltam: previa.faltam, origem: "previa", chave: JSON.stringify(chaveDirty(p)), exigidos: previa.exigidos, cond: previa.cond } }));
      throw new ProdutoFaltamObrigatoriosError("pa", p.id, p.nome, previa.faltam, "previa");
    }
    // UMA chamada (Task 10A): com preço a gravar, `salvar_produto_acabado_com_preco` (tudo ou nada); sem preço, `salvar_produto_acabado` como sempre.
    const { data: novoId, error } = await salvarProdutoAcabadoPA(supabase, { id: p.id, dados: dadosLote, variantes: p.variantes, revBase: p.rev, preco });
    // Integração (F4) — card travado DEPOIS que o Sheet abriu: o 42501 `integracao_travado:*` (do lote OU do preço fixo, que agora é UMA chamada só)
    // busca o estado FRESCO e roda a MESMA `resolverTravaAcabado` de novo — reverte já, sem esperar o 2º Salvar. `p0` (não `p`) porque
    // `p` já passou pelo revert (vazio) da 1ª tentativa; `servidor` = a referência do revert (a base lida: a chamada é tudo ou nada, nada mudou no banco).
    const invalidarPrecoVizinhos = () => {
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["modelo"] });
      qc.invalidateQueries({ queryKey: ["plan-revenda-markups"] });
      qc.invalidateQueries({ queryKey: ["plan-custo-unit"] });
    };
    const reverterSeTravado = async (erro: any, servidor: ProdutoDraft | null | undefined) => {
      if (!ehErroIntegracaoTravado(erro)) return;
      const travaFresca = p0.modelo_id ? colunasTravadas((await estadoIntegracaoFresco(qc))[p0.modelo_id] ?? null) : new Set<string>();
      const resolucao2 = resolverTravaAcabado({ enviado: p0, servidor, travaAtual: travaFresca, touched: touchedAgora });
      if (Object.keys(resolucao2.paraServidor).length > 0 || resolucao2.variantesParaServidor) {
        const idAlvo = p0.id;
        setDrafts((ds) => (ds ? ds.map((x) => (x.id === idAlvo ? aplicarResolucaoTravaAcabado(x, resolucao2) : x)) as ProdutoDraft[] : ds));
        // Fix round 1 (L-4): marca `revertidoLocal` quando o toast ACIMA já avisou — o onError do salvarMut pula o genérico (sem 2 toasts).
        if (resolucao2.avisos.length > 0) {
          toast.warning(`"${p0.nome}": ${toastTravaAcabado(resolucao2.avisos)}`);
          erro.revertidoLocal = true;
        }
      }
    };
    if (error) {
      // CAMPOS OBRIGATÓRIOS: a recusa do BANCO (P0001, só do tipo "salvar") vai ANTES do P0409 e do revert da trava e nunca cai no toast genérico: mesmo aviso da prévia, produto segue "editado".
      const faltasBanco = faltasDaRecusaDoProduto(error, p.modelo_id);
      if (faltasBanco && faltasBanco.length > 0) {
        setRecusasObrig((r) => ({ ...r, [p.id]: { faltam: faltasBanco, origem: "banco", chave: JSON.stringify(chaveDirty(p)) } }));
        throw new ProdutoFaltamObrigatoriosError("pa", p.id, p.nome, faltasBanco, "banco");
      }
      if ((error as any).code === "P0409") {
        toast.warning(`Alguém salvou "${p.nome}" agora — o card foi recarregado e fundido com suas edições.`);
        await reconciliarProdutoP0409(p);
      }
      await reverterSeTravado(error, servidorAtual);
      throw error;
    }
    // P-393 / Task 10A — o preço fixo JÁ gravou junto do lote (mesma transação). O preço mudou: as telas vizinhas (Planejamento, OTB) precisam reler (o `onSuccess` do `salvarMut` só cobre o Salvar em lote).
    if (preco) invalidarPrecoVizinhos();
    // rev pós-save (item 5): a RPC só retorna o `uuid` do produto, não o rev novo — busca ele
    // pontualmente (1 SELECT leve, só a coluna rev) e faz um PATCH local IMEDIATO desse único
    // campo. Mais seguro que esperar o `invalidateQueries`/refetch geral do onSuccess do
    // `salvarMut`: o refetch é assíncrono e compartilhado por TODOS os produtos do lote — nessa
    // janela um 2º Salvar (ou o "Fazer pedido" de outro card) já compararia `p.rev` contra o
    // valor CERTO, sem depender de quando o refetch em background termina.
    const { data: revRow } = await supabase.from("produtos_acabados" as any).select("rev").eq("id", (novoId as string) ?? p.id).maybeSingle();
    // fallback otimista se o SELECT falhar por algum motivo (+1 do lote, +1 do preço fixo quando foi no `_preco`)
    const revNovo = revRow ? Number((revRow as any).rev) || 0 : p.rev + 1 + (preco ? 1 : 0);
    // Fix round (L-1): rebaseline de tamanho_tipo_base pro valor recém-salvo — sem isto, um 2º
    // Salvar (disparado por outro campo) comparava contra a base ANTIGA e reenviava a mesma
    // troca de "Tamanho em" como se fosse edição nova (montarDadosProduto manda a chave sempre
    // que tipo!==base).
    // `noServidor` = o que o banco tem AGORA (markup/preço fixo pelas regras do banco, ver `precosAposSalvar`): a chamada é tudo ou nada, então com sucesso é também o rascunho.
    // Task 4: idem p/ Linha/Status (Linha espelhada produto↔modelo, com ou sem card): a base vira o que acabou de ir, senão um 2º Salvar
    // reenviaria a mesma Linha (last-write-wins no `modelos.linha_id`) como se fosse edição nova. `modeloLinhaId` (markup da linha) acompanha.
    const rebaseLinhaStatus = { linhaIdBase: p.linhaId, statusProdutoBase: p.statusProduto, ...(p.modelo_id ? { modeloLinhaId: p.linhaId } : {}) };
    const noServidor: ProdutoDraft = { ...p, ...precosAposSalvar(p, servidorAtual, plano), rev: revNovo, tamanho_tipo_base: p.tamanho_tipo, ...rebaseLinhaStatus };
    baseServidorRef.current = { ...baseServidorRef.current, [p.id]: noServidor };
    setDrafts((ds) => (ds ? ds.map((d) => (d.id === p.id ? noServidor : d)) : ds));
    marcarProdutoLimpo(noServidor); // baseline por produto — ver comentário acima (fix round 1 item 4b)
    // CAMPOS OBRIGATÓRIOS: o lote JÁ comitou (o card pode ter ganho o campo que faltava): o mapa de condições refaz (SÓ para o selo "Mover para…"; a prévia não decide por ele, lê o card na hora).
    if (p.modelo_id) qc.invalidateQueries({ queryKey: ["pa-kanban-cond"] });
    setRecusasObrig((r) => { if (!(p.id in r)) return r; const { [p.id]: _tirado, ...resto } = r; return resto; });
  };

  const salvarMut = useMutation({
    mutationFn: async () => {
      // Guard SÍNCRONO (item 4): há QUALQUER conflito pendente em QUALQUER produto → bloqueia
      // ANTES de qualquer RPC. O disabled do botão (rodapé) é um segundo freio, mas é async —
      // lição do projeto (OC P.Acabado/OC Tecido): o mutationFn precisa checar de novo.
      const produtosEmConflito = Object.entries(conflitosPorProduto).filter(([, cs]) => cs.length > 0);
      if (produtosEmConflito.length > 0) {
        throw erroValidacao("Resolva os conflitos indicados nos cards destacados antes de salvar.");
      }
      // P-135 B (fix, causa raiz "a", QA 29/set): o Salvar em lote mandava TODOS os produtos da
      // subcoleção pro servidor a cada clique, editados ou não ("Cinto Teste" regravado 7× sem
      // ninguém mexer nele) — sem filtro de sujo, o `rev`/merge colaborativo não distingue "eu
      // toquei" de "só recarreguei". Corte por `chaveDirty` vs `baseline` (mesmo predicado que já
      // acende `dirty`/UnsavedIndicator na tela) — só quem tem edição pendente de verdade entra.
      const lista = produtosParaSalvar(drafts ?? [], baseline, chaveDirty);
      const invalidas = lista.filter((p) => !variantesBatemComTotal(p));
      if (invalidas.length > 0) {
        // Lacrado (M5): o produto FECHADO com a soma errada não tem como ser corrigido na tela — o texto dele vem primeiro e aponta a saída (reabrir o lacrado).
        const fechadas = invalidas.filter((p) => p.modeloLacre?.lacrado);
        if (fechadas.length > 0) {
          throw erroValidacao(fechadas.map((p) => textoSomaNaoBateLacrado({ nome: p.nome, soma: somaPecas(p), total: p.qtd_total, porNome: p.modeloLacre?.porNome })).join(" "));
        }
        throw erroValidacao(
          `A soma das variantes precisa bater com a Qtd total antes de salvar — use "Redistribuir por peso" ou corrija manualmente em: ${invalidas.map((p) => p.nome).join(", ")}.`,
        );
      }
      // allSettled (não all): um P0409 isolado num produto não deve abortar o save dos DEMAIS
      // — `salvarUmProduto` já reconcilia o card em conflito sozinho (acima); os outros
      // produtos do lote salvam normalmente. Erros que NÃO são P0409 (ex.: rede) também não
      // devem derrubar o lote inteiro — reporta quantos falharam no toast.
      const resultados = await Promise.allSettled(lista.map((p) => salvarUmProduto(p)));
      const falhas = resultados.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
      // CAMPOS OBRIGATÓRIOS: o produto recusado (pela prévia ou pelo banco) é um 3º balde — NÃO é falha do lote nem conflito: fica "editado", o aviso da barra diz os campos e os demais gravam. Sai ANTES
      // dos outros baldes (o erro dele não tem `code`: cairia em `outrasFalhas`, no toast genérico e no `falhasMistasDoLote`).
      const falhasObrig = falhas.filter((r) => ehProdutoFaltamObrigatorios(r.reason));
      const restantes = falhas.filter((r) => !ehProdutoFaltamObrigatorios(r.reason));
      const falhasP0409 = restantes.filter((r) => (r.reason as any)?.code === "P0409");
      const outrasFalhas = restantes.filter((r) => (r.reason as any)?.code !== "P0409");
      // Fix round 2 (R1-M1, re-revisão) — um erro DE VERDADE de outro produto do lote não pode perder o
      // toast só porque um produto ANTERIOR na lista já foi revertido pelo F3/L-4 (`revertidoLocal=true`).
      // `outrasFalhas[0]` era sempre o 1º da lista, em ORDEM DE RASCUNHO — se o produto A (travado,
      // já revertido e avisado) vem antes do produto B (erro real: P0001/rede/RLS) no array, o `onError`
      // recebia o erro de A, via `revertidoLocal`, e RETORNAVA sem mostrar nada pro erro de B — B ficava
      // sujo, Salvar habilitado, sem nenhum aviso do porquê. Prioriza o 1º erro que NÃO foi revertido
      // localmente; só cai no `outrasFalhas[0]` (que pode ser um `revertidoLocal`) se TODOS os erros do
      // lote já foram revertidos — nesse caso o toast do revert já avisou algo, então não faz falta o
      // genérico (mesma lógica do L-4, só espalhada por MAIS de um produto agora).
      const realFalha = outrasFalhas.find((r) => !(r.reason as any)?.revertidoLocal) ?? outrasFalhas[0];
      // Lacrado (M3 da revisão): um produto recusado por LACRE e OUTRO com erro de verdade no mesmo lote — o `onError` só mostra um; o do lacre sai aqui (e a lista é relida), o outro segue pelo `onError`.
      const mista = falhasMistasDoLote(outrasFalhas.map((r) => r.reason), (e) => !!mensagemLacrado(e));
      if (mista) {
        toast.error(mensagemErro(mista.lacre, "Erro ao salvar."));
        void qc.invalidateQueries({ queryKey: ["produtos-acabados", colecaoId] });
        throw mista.outra;
      }
      if (outrasFalhas.length > 0) throw realFalha.reason;
      return { totalConflitos: falhasP0409.length, bloqueados: falhasObrig.length, salvos: lista.length - falhas.length };
    },
    onSuccess: ({ totalConflitos, bloqueados, salvos }) => {
      if (bloqueados > 0) toast.warning(`${bloqueados} produto(s) não foram salvos: faltam campos obrigatórios (veja o aviso).`);
      if (totalConflitos > 0) {
        toast.warning(`${totalConflitos} produto(s) tiveram conflito e foram recarregados — confira antes de salvar de novo.`);
      } else if (bloqueados === 0 || salvos > 0) {
        toast.success("Produtos salvos.");
      }
      qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
      // Espelho c/ o Planejamento de Produto (bug do "não espelha", set/2026): o save daqui precisa
      // invalidar as keys que AQUELA tela lê — senão editar preço/markup no Produto Acabado não
      // refletia no Planejamento sem reload. Simétrico ao que o Planejamento já faz p/ cá.
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["modelo"] });
      qc.invalidateQueries({ queryKey: ["plan-revenda-markups"] });
      qc.invalidateQueries({ queryKey: ["plan-custo-unit"] });
      // E2 (grade em mão dupla): a grade do card (Planejamento) é a mesma do produto comprado — depois do Salvar ela é relida (chave de `useGradeComprado`: ["modelo-grades-revenda", modeloId]).
      qc.invalidateQueries({ queryKey: ["modelo-grades-revenda"] });
    },
    onError: (e: any) => {
      // m1 (final-review) — 42501 `integracao_travado:*` (produto marcado DEPOIS que o card abriu, ou
      // o estado local ainda não refetchou) refeta `["integracao-estado", tenantId]` pra o PRÓXIMO
      // Salvar já vir com a trava certa em vez de repetir o mesmo erro (mirror do onError de
      // `usePlanejamentoSave.ts`).
      invalidarEstadoSeTravado(qc, e);
      // Lacrado (dez/2026): o BANCO recusou a grade (`lacrado_grade_travada`) — o produto foi lacrado depois que a tela abriu. Mostra o texto (de quem é o lacre) e relê os produtos: o lacre chega, a
      // tela trava a grade e a grade que sobrou do rascunho volta ao valor salvo (sem prender a tela).
      if (mensagemLacrado(e)) {
        toast.error(mensagemErro(e, "Erro ao salvar."));
        void qc.invalidateQueries({ queryKey: ["produtos-acabados", colecaoId] });
        return;
      }
      // Fix round 1 (L-4, review) — `revertidoLocal` (marcado dentro de `salvarUmProduto`, acima) significa
      // que o revert imediato JÁ mostrou o toast certo (`toastTravaAcabado`) pra esse erro — pula o genérico
      // aqui pra não duplicar (o usuário via os 2, redundantes). Sem a marca (erro que NÃO foi revertido —
      // ex.: nenhuma coluna travada bateu, ou é um 42501 de outra causa), o toast genérico segue mostrando
      // como antes.
      if (e?.revertidoLocal) return;
      // Task 10A: o preço fixo e o lote são UMA chamada (tudo ou nada) — nenhuma recusa deixa "o resto do produto já salvo". As recusas do preço já chegam aqui com o texto PT do Produto Acabado dizendo que nada foi salvo.
      toast.error(mensagemErro(e, "Erro ao salvar."));
    },
  });

  // ── Fazer pedido ([urg R13 T6]) ──────────────────────────────────────────────────────────────────────────────────────
  // UM assistente para os 3 caminhos (rodapé = compra total da subcoleção, barra de selecionados e o botão do card = 1 produto,
  // P-363). Ele agrupa por fornecedor, mostra a prévia, e cria TODAS as OCs numa transação (`fazer_pedido_p_acabado`); o servidor
  // monta o item de cada produto a partir do produto SALVO — por isso o produto com edição pendente é salvo ANTES (`salvarUmProduto`,
  // a mesma função do Salvar e do "Criar card").
  const grupoNomeDe = (grupoId: string | null) => grupos.find((g) => g.id === grupoId)?.nome ?? "";
  const abrirPedidoLote = (origem: "rodape" | "selecionados" | "card", idDoCard?: string) => {
    const todos = drafts ?? [];
    const base = origem === "rodape"
      ? produtosSub.filter((p) => !p.oc)
      : origem === "card" ? todos.filter((d) => d.id === idDoCard) : todos.filter((d) => selecao.has(d.id));
    const produtos = base.map((p) => {
      const forn = nomeDoFornecedor(empresas, p.empresa_id, p.representante_id);
      return produtoPedidoAcabado(p, {
        grupoNome: grupoNomeDe(p.grupo_id),
        categoriaNome: categorias.find((c) => c.id === p.categoria_id)?.nome ?? "",
        fornecedorNome: forn.fornecedorNome,
        empresaNome: forn.empresaNome,
        cores: p.variantes.map((v) => cores.find((c) => c.id === v.cor_id)?.nome).filter((n): n is string => !!n),
        sujo: JSON.stringify(chaveDirty(p)) !== baselineRef.current[p.id],
        conflitoDoProduto: (conflitosPorProduto[p.id]?.length ?? 0) > 0,
      });
    });
    setPedidoLote({ origem, produtos, jaTemOc: origem === "rodape" ? produtosSub.length - base.length : 0 });
  };
  // Aviso "já tem a OC X encomendada" do passo 0 — select leve, só com o assistente aberto.
  const { data: ocsEncomendadas = [] } = useQuery({
    queryKey: ["ocs-encomendadas-aviso-pa", colecaoId],
    enabled: !!pedidoLote,
    queryFn: async () => {
      const { data, error } = await supabase.from("ocs_p_acabado" as any).select("id, numero, empresa_id").eq("status", "encomendado");
      if (error) throw error;
      return ((data ?? []) as unknown as Array<{ id: string; numero: string | null; empresa_id: string | null }>)
        .filter((o) => !!o.numero && !!o.empresa_id)
        .map((o) => ({ id: o.id, numero: o.numero as string, empresaId: o.empresa_id as string }));
    },
  });
  /** Salva o produto com edição pendente — a MESMA função do Salvar (trava da Integração, P0409/merge, baseline por produto). */
  const salvarProdutoDoPedido = async (pp: ProdutoPedido) => {
    const d = draftsRef.current?.find((x) => x.id === pp.id);
    if (!d) throw erroValidacao("Este produto não está mais na lista.");
    if (temConflitoRef.current) throw erroValidacao(TEXTO_CONFLITO_PEDIDO);
    await salvarUmProduto(d);
  };
  /** UMA chamada cria todas as OCs (tudo ou nada). Depois, relê a OC dos produtos para o card mostrar o chip na hora. */
  const criarPedidosDoLote = async (pedidos: PedidoOc[]): Promise<OcCriadaLote[]> => {
    if (temConflitoRef.current) throw erroValidacao(TEXTO_CONFLITO_PEDIDO); // o conflito pode ter nascido depois da abertura
    const criadas = await fazerPedidoAcabado(pedidos);
    try {
      const lidos = await lerOcsDosProdutosAcabados(criadas.flatMap((c) => c.produto_ids));
      for (const l of lidos) {
        patchProduto(l.id, { oc: l.oc, rev: l.rev }); // o servidor sincronizou valor/desconto do produto (rev sobe): o próximo Salvar não dá P0409
        const base = baseServidorRef.current[l.id];
        if (base) baseServidorRef.current = { ...baseServidorRef.current, [l.id]: { ...base, oc: l.oc, rev: l.rev } };
      }
    } catch { /* o refetch (invalidate do assistente) cobre */ }
    return criadas;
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

  // Guarda por-subcoleção (ago/2026): embrulham `irParaSubcolecoes`/`abrirCanvasDe` com
  // `requestAction` — limpo, navega direto (mesmo comportamento de sempre); sujo, mostra o MESMO
  // AlertDialog "Descartar alterações?" já usado ao fechar o Sheet; "Descartar" reverte os drafts
  // ao último salvo (`reverterDrafts`) e SÓ ENTÃO navega. Achado de revisão (ago/2026): `reverterDrafts`
  // só pode rodar quando HÁ edição pendente (`dirty`) — o wrapper é recriado a cada render, então o
  // `dirty` fechado aqui é sempre o do clique. Chamar sempre (mesmo limpo) abria uma janela: navego
  // limpo → começo a editar DENTRO do próprio refetch → o `setDrafts(fresh)` tardio apaga essa edição
  // nova sem aviso nenhum (não passou pelo dialog, porque no clique estava limpo).
  const irParaSubcolecoesGuarded = () => requestAction(() => { if (dirty) void reverterDrafts(); irParaSubcolecoes(); });
  const abrirCanvasDeGuarded = (sub: { id: string | null; nome: string | null }) =>
    requestAction(() => { if (dirty) void reverterDrafts(); abrirCanvasDe(sub); });

  // ── Lupa de produto / `?focoProduto=` ── (orquestração no hook `useFocoProduto`, igual no Produto Importado)
  const itensLupa = useMemo(() => itensLupaDosDrafts(drafts ?? [], reprovadosCardDosDrafts(drafts ?? [])), [drafts]);
  const { focoDestaque, focarProduto } = useFocoProduto<ProdutoDraft>({
    focoProduto,
    pronto: drafts !== null && subListOk,
    achar: (id) => (drafts ?? []).find((x) => x.id === id),
    subList, view, subAtual, filtroStatus, dirty, requestAction, reverterDrafts, abrirCanvasDe,
    soltarStatus: () => setFiltroStatus("todos"),
    abrirSecao: (d) => setLanesRecolhidas((s) => semItem(s, macroCampo(d) ?? "__sem__")),
    abrirCard: (id) => setOpenCards((s) => comItem(s, id)),
  });

  // Todos os produtos da subcoleção (sem poda) e a vista PODADA pelo filtro Status. Status: com card vale o status do modelo; sem
  // card vale `statusProduto` (Pendente/Reprovado do próprio produto). Tudo que desenha o canvas (lanes, cards, contagens, recolher, pedido) lê a vista podada.
  const produtosSubTodos = subAtual ? produtosDeSub(subAtual.nome) : [];
  const produtosSub = produtosSubTodos.filter((p) => produtoPassaFiltroStatus(p, filtroStatus));
  const nReprovadosOcultos = produtosSubTodos.length - produtosSub.length;
  // F4b (nov/2026) — resumo de vendas da subcoleção aberta (poder de venda + markups médios), no
  // cabeçalho sticky. Fonte única `resumoProduto` (compartilhada com Produto Importado). Sem gate de
  // custos (decisão do dono 10/nov). Usa a vista PODADA (produtos reprovados ocultos não entram).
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

  // Recolher/expandir TODOS (#2.1). Cards: todos recolhidos = nenhum id da subcoleção em openCards.
  const idsSub = produtosSub.map((p) => p.id).filter(Boolean);
  // F4a: um card SELECIONADO que vira reprovado (pelo selo, ou por outra pessoa via Realtime) some da vista
  // podada — mas continuava em `selecao`, entrando por engano em "Fazer pedido"/"Replicar" dos selecionados
  // (fura a regra "reprovado oculto nao entra na compra"). Poda a selecao pelos visiveis quando a vista muda.
  useEffect(() => {
    const visiveis = new Set(idsSub);
    setSelecao((atual) => {
      if ([...atual].every((id) => visiveis.has(id))) return atual; // nada a podar — mantem a referencia
      return new Set([...atual].filter((id) => visiveis.has(id)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsSub.join("|")]);
  const todosRecolhidos = idsSub.length > 0 && idsSub.every((id) => !openCards.has(id));
  const toggleTodos = () => setOpenCards(todosRecolhidos ? new Set(idsSub) : new Set());
  // Seções (lanes): todas recolhidas = toda laneKey em lanesRecolhidas. Só faz sentido quando há agrupamento.
  const todasSecoesRecolhidas = !semAgrupamento && laneKeys.length > 0 && laneKeys.every((k) => laneRecolhida(k));
  const toggleSecoes = () => setLanesRecolhidas(todasSecoesRecolhidas ? new Set() : new Set(laneKeys.map((k) => k ?? "__sem__")));

  // Ordena as sub-lanes de categoria DENTRO de um grupo (modo "grupo-categoria" aninhado) —
  // mesma regra de ordenação das lanes macro (alfabética PT-BR, `null`/"Sem categoria" por
  // último). Usada só quando `agruparPor === "grupo-categoria"`.
  const subLaneKeysDe = useCallback(
    (itensDoGrupo: ProdutoDraft[]) =>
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
  // JSX do `ProdutoCard`.
  const renderCardsRow = (itens: ProdutoDraft[]) => (
    <div className={CLASSE_LINHA_CARDS}>
      {itens.map((p) => {
        const conflitosDoCard = conflitosPorProduto[p.id] ?? [];
        return (
        <div
          key={p.id}
          id={`produto-card-${p.id}`}
          className={classeWrapperCard({ foco: focoDestaque?.id === p.id, conflito: conflitosDoCard.length > 0 })}
        >
          <ProdutoCard
            produto={p}
            onChange={changeProduto}
            open={openCards.has(p.id) || conflitosDoCard.length > 0}
            onToggleOpen={() => toggleCard(p.id)}
            selected={selecao.has(p.id)}
            onToggleSelect={() => toggleSel(p.id)}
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
            colecaoNome={colecao?.nome ?? null}
            linhasMarkup={linhasMarkup}
            onSalvarProduto={salvarUmProduto}
            // Tarefa 5: dirty POR PRODUTO (baseline já existe pro guard de unsaved) — "Criar card
            // em Planejamento" salva antes se sujo, mesmo precedente do "Fazer pedido".
            dirty={JSON.stringify(chaveDirty(p)) !== baseline[p.id]}
            // Item 7: "Fazer pedido" (dentro do card) chama `onSalvarProduto` — bloqueia
            // enquanto ESTE produto (ou qualquer outro — mais simples/seguro que só o dele,
            // já que um save em lote pode disparar logo em seguida) tiver conflito pendente.
            conflitoPendente={temConflitoPendente}
            ordensVariantesServidor={baseServidorRef.current[p.id]?.variantes.map((v) => v.ordem)}
            kanban={{ cfg: kanbanCfg, condMap: kanbanCondMap, prontas: kanbanProntas, carregando: kanbanCarregando, tenantId: tenantIdKanban }}
            onCardCriado={(modeloId) => patchProduto(p.id, { modelo_id: modeloId, modeloPrecoVenda: null, modeloPrecoAtacado: null, modeloLinhaId: p.linhaIdBase ?? null })}
            onOcVinculada={(oc) => {
              patchProduto(p.id, { oc });
              const base = baseServidorRef.current[p.id];
              if (base) baseServidorRef.current = { ...baseServidorRef.current, [p.id]: { ...base, oc } };
            }}
            onFazerPedido={() => abrirPedidoLote("card", p.id)}
            onExcluido={() => removeProduto(p.id)}
            onLimpo={() => {
              // RPC já zerou no banco: zera o draft local (mesmos campos; preserva id/col/sub/ref/mix)
              // E rebaseline, senão o Sheet ficaria "sujo" p/ um estado já persistido (achado C4).
              // Colab (Fase 3): `limpar_produto_acabado` bumpa `rev` no servidor por fora do
              // `salvar_produto_acabado` (RPC dedicada, sem `_rev_base`) — sem resincronizar
              // `baseServidorRef`/`rev` aqui, o PRÓXIMO save deste produto mandaria um `rev`
              // local velho e tomaria um P0409 FALSO (não é conflito de outra pessoa, é o meu
              // próprio bump do Limpar). SELECT pontual do rev novo, mesmo padrão de `salvarUmProduto`.
              const limpo: ProdutoDraft = {
                ...p,
                nome: "", grupo_id: null, categoria_id: null, subcategoria1_id: null, subcategoria2_id: null,
                semana: null, empresa_id: null, representante_id: null, ref_fornecedor: "", composicao: "",
                grade_proporcao: {}, qtd_total: 0, valor_unitario: 0, desconto_pct: 0, insumos_total: 0,
                markup_atacado: null, markup_varejo: null, variantes: [],
                // Release I3: `_limpar_produto_acabado_core` também zera as 2 colunas novas (regra do dono).
                categoria_tecido_id: null, material_aviamento_id: null,
                // Fix round (L-2): `_limpar_produto_acabado_core` também zera `tamanho_tipo` no banco
                // (task-1-2-report.md) — espelha aqui os dois lados (tipo + base) senão o draft local
                // ficaria "sujo" pra um estado já persistido (mesmo motivo do rebaseline acima).
                tamanho_tipo: null, tamanho_tipo_base: null,
                // Linha (migration 20261118140000): `_limpar_produto_acabado_core` também zera `produtos_acabados.linha_id` — mesmo
                // rebaseline dos dois lados (draft + base), senão a tela mostraria a Linha antiga com o banco em null. O status
                // Pendente/Reprovado NÃO é zerado pelo banco: `statusProduto` segue como está (vem do spread de `p`).
                linhaId: null, linhaIdBase: null,
              };
              changeProduto(limpo);
              marcarProdutoLimpo(limpo);
              void supabase.from("produtos_acabados" as any).select("rev").eq("id", p.id).maybeSingle().then(({ data }) => {
                const revNovo = data ? Number((data as any).rev) || 0 : limpo.rev;
                const sincronizado = { ...limpo, rev: revNovo };
                baseServidorRef.current = { ...baseServidorRef.current, [p.id]: sincronizado };
                setDrafts((ds) => (ds ? ds.map((d) => (d.id === p.id ? { ...d, rev: revNovo } : d)) : ds));
              });
            }}
            onAbrirPlanejamento={setPlanModeloId}
          />
        </div>
        );
      })}
    </div>
  );

  const bucketAtual = subAtual ? bucketDe(subAtual.nome) : null;
  const vagasAtual = subAtual ? vagasDe(subAtual.nome) : 0;

  return (
    <>
    <Sheet open onOpenChange={(o) => { if (!o) requestClose(); }}>
      <SheetContent side="right" size="full" className="flex flex-col p-0 gap-0 max-sm:[&>button]:hidden">
        <div className="sticky top-0 z-10 flex flex-col gap-1.5 border-b bg-background p-3">
          <div className="flex items-center gap-2">
            <Breadcrumb items={[
              { label: "Estilo & Engenharia" },
              { label: "Produto Acabado", onClick: requestClose },
              { label: colecao?.nome ?? "…", onClick: view === "canvas" ? irParaSubcolecoesGuarded : undefined },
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
              pendentes. Conflitos são POR PRODUTO (`conflitosPorProduto`) — achatados aqui numa
              lista única com path `${produtoId}::${campo}` p/ reusar o `ColabBanner` genérico
              (molde single-record); `rotulo` decodifica de volta p/ "Nome do produto · Campo".
              "manter meu" só descarta o aviso (a edição já está em `drafts`); "usar o novo"
              aplica o valor do servidor naquele campo daquele produto (ou remove o card, se o
              conflito for "produto excluído no servidor"). `ultimoMerge` aqui só alimenta a
              linha "N campo(s) atualizado(s)" do banner — os `conflitos` REAIS (que bloqueiam
              o Salvar) vêm de `conflitosPorProduto` via a prop `conflitos` abaixo, não deste
              objeto (o `ColabBanner` já soma as duas fontes só para o texto informativo). */}
          {view === "canvas" && (
            <ColabBanner
              presentes={presentesColab}
              ultimoMerge={ultimoMergeColab ? { atualizados: ultimoMergeColab.atualizados, conflitos: [] } : null}
              conflitos={Object.entries(conflitosPorProduto).flatMap(([produtoId, cs]) => cs.map((c) => ({ ...c, path: `${produtoId}::${c.path}` })))}
              onResolver={(path, escolha) => {
                const [produtoId, campo] = path.split("::");
                const c = conflitosPorProduto[produtoId]?.find((x) => x.path === campo);
                if (c && escolha === "dele") {
                  if (campo === "__produto__") {
                    removeProduto(produtoId); // servidor não tem mais esse produto — aceita a exclusão
                  } else {
                    patchProduto(produtoId, { [campo]: c.dele } as Partial<ProdutoDraft>);
                  }
                }
                setConflitosPorProduto((prev) => {
                  const restantes = (prev[produtoId] ?? []).filter((x) => x.path !== campo);
                  const next = { ...prev, [produtoId]: restantes };
                  if (restantes.length === 0) delete next[produtoId];
                  return next;
                });
              }}
              rotulo={(path) => {
                const [produtoId, campo] = path.split("::");
                const nomeProduto = (drafts ?? []).find((d) => d.id === produtoId)?.nome || "Produto";
                if (campo === "__produto__") return `${nomeProduto} (excluído no servidor)`;
                return `${nomeProduto} · ${ROTULO_CAMPO_PA[campo] ?? campo}`;
              }}
            />
          )}
        </div>

        {drafts === null ? (
          <div className="p-6 text-sm text-muted-foreground">Carregando…</div>
        ) : view === "subcolecoes" ? (
          <div className="flex-1 overflow-y-auto p-4">
            <div className="mb-3 flex items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold tracking-tight">Subcoleções</h2>
                <p className="text-sm text-muted-foreground">Escolha uma subcoleção para planejar os produtos de revenda.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[...subList.map((s) => ({ id: s.id as string | null, nome: s.nome as string | null })), { id: null, nome: null }].map((sub, i) => {
                const itens = produtosDeSub(sub.nome);
                const pecas = itens.reduce((a, p) => a + somaPecas(p), 0);
                const bucket = bucketDe(sub.nome);
                const vagas = vagasDe(sub.nome);
                return (
                  <button key={sub.id ?? `__sem__${i}`} type="button"
                    className="flex flex-col gap-2 rounded-lg border bg-background p-4 text-left shadow-sm transition-shadow hover:border-primary hover:shadow-md"
                    onClick={() => abrirCanvasDeGuarded(sub)}>
                    <div className="font-medium">{sub.nome ?? "Sem subcoleção"}</div>
                    <div className="text-xs text-muted-foreground">
                      {/* Item 2 do refino (FIX: comprometido é da subcoleção INTEIRA — manufaturados
                          + revenda — não só os produtos deste planejador; `bucket` é o MESMO usado
                          pras vagas abaixo, "realizado de total" e "vagas" nunca divergem). `pecas`
                          aqui é Σ qtd das variantes, outra grandeza — nunca rotular como "pç". */}
                      <b className="text-foreground">{itens.length}</b> produto(s) · {pecas} pç
                      {bucket && bucket.total > 0 && ` · ${bucket.realizado} de ${bucket.total} modelos`}
                      {vagas > 0 && <span className="ml-1 font-medium text-primary">· {vagas} modelo{vagas === 1 ? "" : "s"} disponíve{vagas === 1 ? "l" : "is"}</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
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
                    <ResumoRevendaPanel
                      produtos={produtosSubTodos}
                      agruparPor={nivelMacro}
                      categoriaNome={categoriaNome}
                      grupoNome={grupoNome}
                      otbBucket={bucketAtual}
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
                <ColabPresenceOverlay presentes={presentesColab} scopeRef={colabScopeRef} />
                {/* Barra de ações em massa (#2.2) — aparece com seleção; Replicar + Limpar seleção. */}
                {selecao.size > 0 && (
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md border bg-amber-50 px-3 py-2 dark:bg-amber-950/40">
                    <span className="text-sm font-medium">{selecao.size} selecionado(s)</span>
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                      <Button size="sm" variant="outline" className="gap-1" disabled={replicando} onClick={() => abrirPedidoLote("selecionados")}>
                        <ShoppingCart className="h-3.5 w-3.5" /> Fazer pedido dos {selecao.size} selecionado{selecao.size === 1 ? "" : "s"}
                      </Button>
                      <Button size="sm" variant="outline" className="gap-1" disabled={replicando} onClick={criarCardsClick}>
                        <ClipboardList className="h-3.5 w-3.5" /> Criar card
                      </Button>
                      <Button size="sm" variant="outline" className="gap-1" disabled={replicando} onClick={handleReplicarClick}>
                        <CopyPlus className="h-3.5 w-3.5" /> Replicar
                      </Button>
                      <Button size="sm" variant="ghost" className="gap-1" onClick={() => setSelecao(new Set())}>
                        <BrushCleaning className="h-3.5 w-3.5" /> Limpar seleção
                      </Button>
                    </div>
                  </div>
                )}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-muted-foreground">{produtosSub.length} produto(s) · {produtosSub.reduce((a, p) => a + somaPecas(p), 0)} pç{nReprovadosOcultos > 0 ? ` · ${nReprovadosOcultos} reprovado(s) oculto(s)` : ""}</span>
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
                      screen="produto-acabado-canvas"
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
                        : 'Nenhum produto nesta subcoleção ainda — clique em "Novo produto".'}
                    </div>
                  )}
                  {/* Nenhum checkbox marcado (item 1 do refino) → lista plana "Todos", sem lanes. */}
                  {semAgrupamento && produtosSub.length > 0 && (
                    <section>
                      <div className="mb-1.5 flex items-center gap-2">
                        <span className="text-sm font-semibold">Todos</span>
                        <span className="rounded-full border px-2 text-[11px] text-muted-foreground">
                          {produtosSub.length} produtos · {produtosSub.reduce((a, p) => a + somaPecas(p), 0)} pç
                        </span>
                      </div>
                      {renderCardsRow(produtosSub)}
                    </section>
                  )}
                  {!semAgrupamento && laneKeys.map((laneKey) => {
                    const itens = produtosSub.filter((p) => macroCampo(p) === laneKey);
                    if (itens.length === 0) return null;
                    const pecas = itens.reduce((a, p) => a + somaPecas(p), 0);
                    const recolhida = laneRecolhida(laneKey);
                    // Header CLICÁVEL: recolhe/expande a lane (#2.1, espelha o Importado).
                    const header = (
                      <button
                        type="button"
                        onClick={() => toggleLane(laneKey)}
                        title={recolhida ? "Expandir" : "Recolher"}
                        className="mb-1.5 flex items-center gap-2 rounded p-0.5 text-left hover:bg-muted"
                      >
                        <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${recolhida ? "" : "rotate-90"}`} />
                        <span className={`text-sm font-semibold ${laneKey ? "" : "text-muted-foreground"}`}>{laneKey ? macroNome(laneKey) : macroFallback}</span>
                        <span className="rounded-full border px-2 text-[11px] text-muted-foreground">{itens.length} produtos · {pecas} pç</span>
                      </button>
                    );
                    // Grupo + Categoria combinados (item 1 do refino): lane de grupo com
                    // sub-seções por categoria dentro — "Sem categoria" sempre por último
                    // (`subLaneKeysDe`).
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
                        {!recolhida && (
                        <div className="space-y-3 border-l-2 pl-3">
                          {subKeys.map((subKey) => {
                            const subItens = itens.filter((p) => p.categoria_id === subKey);
                            const subPecas = subItens.reduce((a, p) => a + somaPecas(p), 0);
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
                        </div>
                        )}
                      </section>
                    );
                  })}
                  {/* Item 1: vagas de OTB disponíveis nesta subcoleção (N = alvo − modelos
                      existentes, via `useOrcamento()`/["otb-orcamento"] — mesmo orçamento
                      compartilhado do Plan. Tecido). Cards tracejados clicáveis abrem "+ Novo
                      produto" já contextualizado na subcoleção aberta. */}
                  {vagasAtual > 0 && (
                    <section>
                      <div className="mb-1.5 flex items-center gap-2">
                        <span className="text-sm font-semibold text-muted-foreground">Disponíveis para criar</span>
                        <span className="rounded-full border px-2 text-[11px] text-muted-foreground">{vagasAtual} vaga(s)</span>
                      </div>
                      {/* UM bloco só (feedback do dono): N blocos idênticos eram ruído e nem
                          batiam com o nº real de vagas — o badge "N vaga(s)" já comunica o total. */}
                      <div className="flex items-start gap-3 overflow-x-auto pb-2 max-md:snap-x max-md:snap-mandatory">
                        <button
                          type="button"
                          onClick={() => setNovoOpen(true)}
                          title="Criar um novo produto nesta subcoleção"
                          className="flex h-24 w-[420px] max-md:w-[90vw] shrink-0 max-md:snap-start flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-muted-foreground transition-colors hover:border-primary hover:bg-primary/5 hover:text-primary"
                        >
                          <Plus className="h-5 w-5" />
                          <span className="text-xs font-medium">Novo produto</span>
                          <span className="text-[11px] text-muted-foreground">de {vagasAtual} vaga{vagasAtual === 1 ? "" : "s"}</span>
                        </button>
                      </div>
                    </section>
                  )}
                </div>
              </main>
            </div>
          </div>
        )}

        {/* Campos obrigatórios (Task 10, PARTE II): o produto que o Salvar NÃO enviou (prévia) ou que o banco recusou — o aviso diz o produto e os campos, acima da barra de ações. */}
        {avisosObrigPA.length > 0 && (
          <div className="max-h-32 shrink-0 overflow-y-auto" data-testid="avisos-obrigatorios-produtos">
            {avisosObrigPA.map((a) => <AvisoObrigatorios key={a.chave} faltam={a.faltam} titulo={a.titulo} recusa />)}
          </div>
        )}
        <div className="shrink-0 border-t bg-background p-3 flex items-center gap-2">
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={() => (view === "canvas" ? irParaSubcolecoesGuarded() : requestClose())}>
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
            onClick={() => salvarMut.mutate()}
          >
            {salvarMut.isPending ? "Salvando…" : temConflitoPendente ? "Conflito pendente" : dirty ? "Salvar" : "Salvo"}
          </Button>
        </div>

        <UnsavedChangesGuard confirm={confirm} message="Há alterações não salvas no planejador de Produto Acabado." />

        <NovoProdutoDialog
          open={novoOpen}
          onClose={() => setNovoOpen(false)}
          colecaoId={colecaoId}
          subcolecaoNome={subAtual?.nome ?? null}
          grupos={grupos}
          categorias={categorias}
          subcats1={subcats1}
          subcats2={subcats2}
          empresas={empresas}
          onCreated={async (id) => {
            const { data, error } = await supabase.from("produtos_acabados" as any).select(SELECT_PRODUTO).eq("id", id).maybeSingle();
            if (!error && data) {
              const novo = rowToDraft(data);
              setDrafts((ds) => (ds ? [...ds, novo] : [novo]));
              marcarProdutoLimpo(novo); // já veio fresco do servidor — nasce limpo
              baseServidorRef.current = { ...baseServidorRef.current, [novo.id]: novo }; // seed — evita cair no ramo "produto sem base" do merge
              setOpenCards((s) => new Set([...s, novo.id]));
            }
            qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
          }}
        />

        {/* Editar Família de Produtos (#4b) — reusa o EditarMixDialog do Plan.Tecido. Os produtos
            MATERIALIZADOS (modelo_id != null) entram pela query `modelos` do próprio dialog; os
            RASCUNHOS (modelo_id null, sem espelho) entram como "vagas" — a fonte externa que o
            dialog já suporta — e o callback grava `produtos_acabados.mix_id`. */}
        {mixDialogOpen && subAtual?.nome && (
          <EditarMixDialog
            colecaoId={colecaoId}
            colecaoNome={colecao?.nome ?? ""}
            subcolecao={subAtual.nome}
            breadcrumbBase={["Estilo & Engenharia", "Produto Acabado"]}
            onClose={() => {
              setMixDialogOpen(false);
              // Excluir uma família zera `produtos_*.mix_id` (on delete set null) no banco sem passar
              // pelo meu onMoverVagas — re-sincroniza SÓ o mix_id (leve; mix_id é read-only, nunca dirty).
              void supabase.from("produtos_acabados" as any).select("id, mix_id").eq("colecao_id", colecaoId)
                .then(({ data }) => {
                  if (!data) return;
                  const map = new Map((data as any[]).map((r) => [r.id, r.mix_id ?? null]));
                  setDrafts((ds) => (ds ? ds.map((p) => (map.has(p.id) ? { ...p, mix_id: map.get(p.id)! } : p)) : ds));
                });
              qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
            }}
            vagas={produtosDeSub(subAtual.nome)
              .filter((p) => !p.modelo_id)
              .map((p) => ({ slotId: p.id, ref: p.ref, nome: p.nome, mixId: p.mix_id }))}
            onMoverVagas={async (produtoIds, mixId) => {
              const { error } = await supabase.from("produtos_acabados" as any).update({ mix_id: mixId }).in("id", produtoIds);
              if (error) { toast.error(mensagemErro(error, "Erro ao mover para a família.")); return; }
              setDrafts((ds) => (ds ? ds.map((p) => (produtoIds.includes(p.id) ? { ...p, mix_id: mixId } : p)) : ds));
              qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
            }}
          />
        )}

        {/* Replicar card(s) → dialog de (coleção, subcoleção) destino (#2.2). Monta só quando há
            payload. A RPC replica materializando + versionando; produtos sem card (modelo_id nulo)
            já foram filtrados como ignorados antes de abrir o dialog. */}
        {replicarPayload && (
          <ReplicarAcabadoDialog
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

        {/* Fazer pedido (rodapé / selecionados / card) — [urg R13 T6]: o assistente cria UMA OC por fornecedor com VÁRIOS produtos.
            Monta só aberto, pra nascer limpo a cada abertura. */}
        {pedidoLote && (
          <PedidoOcLoteWizard
            familia="acabado"
            origem={pedidoLote.origem}
            contexto={subAtual?.nome ?? null}
            produtos={pedidoLote.produtos}
            conflitoPendente={temConflitoPendente}
            jaTemOc={pedidoLote.jaTemOc}
            mostrarValor={podeVerValores}
            ocsEncomendadas={ocsEncomendadas}
            onCriar={criarPedidosDoLote}
            onSalvarProduto={salvarProdutoDoPedido}
            onAbrirOc={(ocId) => navigate({ to: "/entrada-saida/oc-p-acabado", search: { oc: ocId } as any })}
            onConcluido={concluirPedidoLote}
            onFechar={() => setPedidoLote(null)}
          />
        )}
      </SheetContent>
    </Sheet>

    {/* Card → "Abrir card no Plan. Produto" (botão ExternalLink em ProdutoCard) — abre o
        PlanejamentoDetail INLINE por cima deste Sheet, sem navegar; o próprio detail monta seu
        Sheet/Dialog e cuida do guarda de unsaved (não duplicar aqui). onSaved invalida a query
        dos cards pra refletir preço/dados espelhados que o Plan. Produto possa ter mudado. */}
    {planModeloId && (
      <PlanejamentoDetail
        modeloId={planModeloId}
        contexto="produto-acabado"
        hostGuardaNavegacao={dirty}
        onClose={() => setPlanModeloId(null)}
        onSaved={() => qc.invalidateQueries({ queryKey: ["produtos-acabados", colecaoId] })}
      />
    )}
    </>
  );
}
