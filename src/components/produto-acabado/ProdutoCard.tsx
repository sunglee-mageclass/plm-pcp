import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { textoGradeLacrada } from "@/lib/lacrado";
import { desfazerGradeCompradaLacrada, ehRecusaExcluirCardLacrado, variantePodeSairNoLacrado } from "@/lib/lacrado-telas";
import { motivoExcluirTravado, TEXTO_SO_LEITURA } from "@/lib/lacrado-excluir";
import { donoDoProduto, gradeTravadaPelaOc, manterGradeDoProduto, ocDifereDoProduto, planejadaXRealPorCor, textoGradeTravada } from "@/lib/grade-comprado-produto";
import { useCustoFechadoModelo, CUSTO_FECHADO_MODELO_KEY } from "@/hooks/useCustoFechadoModelo";
import { GradeCompradoAvisos } from "@/components/shared/GradeCompradoAvisos";
import { useReadOnly } from "@/components/RequirePermission";
import { ChevronRight, MoreHorizontal, ExternalLink, RefreshCw, Plus, Trash2, Eraser, ImagePlus, Loader2, Paperclip, X, Store, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { TEXTO_ITEM_RECEBIDO_PRODUTO, TEXTO_PRODUTO_COM_GRADE_REAL, ehRecusaExcluirProdutoComOcOuGradeReal, mensagemErro } from "@/lib/erro-mensagem";
import { cn } from "@/lib/utils";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/shared/NumberInput";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { InfoStrip } from "@/components/shared/InfoStrip";
import { FornecedorSelect, type EmpresaFornecedor } from "@/components/shared/FornecedorSelect";
import { CategoriaTecidoField } from "./CategoriaTecidoField";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { useAuth } from "@/hooks/useAuth";
import { useMaoObraModelo } from "@/hooks/useMaoObraModelo";
import { MaoObraCardMini } from "@/components/planejamento/MaoObraCardMini";
import { podeEditarValorMO, podeVerCustosServidor } from "@/lib/mao-obra";
import { podeVerPrecoVarejo, podeVerPrecoAtacado, podeEditarPrecoVarejo, podeEditarPrecoAtacado } from "@/lib/preco-permissao";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { OcChipProduto, OcVinculadaSecao } from "@/components/shared/OcVinculadaProduto";
import { itemDaOcRecebido } from "@/lib/oc-produto-vinculo";
import { varianteLabel } from "@/lib/variante";
import { ehGrupoAcessorio, cadeiaValores } from "@/lib/produto-acabado";
import { precoAtacado, precoVarejo, markupDePreco } from "@/lib/preco-revenda";
import { SeloIntegracao } from "@/components/integracao/SeloIntegracao";
import { MoverEtapaMenu } from "@/components/shared/MoverEtapaMenu";
import { ProdutoLinhaStatusBloco, useLinhasOpts } from "@/components/shared/ProdutoLinhaStatusBloco";
import { useSeloMoverLote } from "@/hooks/useSeloMover";
import { modeloKanbanDoEmbed } from "@/lib/kanban-card-selo";
import { lerKanbanAutoConfig, type KanbanAutoConfig } from "@/lib/kanban-auto";
import { useIntegracaoEstado } from "@/hooks/useIntegracaoEstado";
import { colunasTravadas, textoExcluirTravado, TEXTO_SKU_TRAVADO } from "@/lib/integracao/trava";
import { InfoHover } from "@/components/shared/InfoHover";
import { brlOuTraco, fmtNum } from "@/lib/format";
import { VarianteSwatch } from "@/components/shared/VarianteSwatch";
import { ModeloResumoFoto } from "@/components/shared/ModeloResumoFoto";
import { fontesDeProduto } from "@/lib/foto-principal";
import { uploadToBucket } from "@/lib/storage-tenant";
import { useSignedUrl } from "@/hooks/useSignedUrl";
import {
  redistribuirVariantesPorPeso, ehDistribuicaoProporcional, somaPecas, fmtMoney,
  variantesBatemComTotal, erroValidacao, proximaOrdemVariante,
  type ProdutoDraft, type VarianteDraft, type Opt, type CatOpt, type SubOpt, type CorApelidoOpt, type OcVinculadaInfo,
} from "./shared";
import { TamanhoEmToggle } from "@/components/shared/TamanhoEmToggle";
import { tipoEfetivo, tamanhosVisiveis } from "@/lib/tamanho-exibicao";
import { useTenantModules } from "@/hooks/useTenantModules";
import { onClickSemSelecao, onKeyToggle } from "@/lib/selecao-texto";
import { DistribuirPorLojaDialog, type FonteDistribuicao, type ResultadoDistribuicao } from "@/components/plan-tecido/DistribuirPorLojaDialog";
import { type CorDist } from "@/components/plan-tecido/DistribuicaoTabelas";
import {
  temDistribuicao, totaisDaDistribuicao, resolverGradeDistribuicaoComprado, motivoDesabilitarDistribuir, tipoDoProduto,
} from "@/lib/distribuicao-produto";
import { useDistribuicaoComprado } from "@/components/shared/useDistribuicaoComprado";

/** F4a T2 — o que o Sheet entrega ao card p/ montar o selo da etapa + "Mover para…" (config e condições em LOTE,
 *  carregadas 1× por coleção; o card não busca nada). */
export type KanbanDoCard = {
  cfg: KanbanAutoConfig;
  condMap: Record<string, Record<string, boolean>>;
  /** config da loja carregada E (se há card no kanban) condições em lote carregadas. */
  prontas: boolean;
  carregando: "carregando" | "erro" | false;
  tenantId?: string | null;
};
// Referências ESTÁVEIS (LOW (b) da revisão do T1): sem `kanban` (uso sem Sheet) o hook roda com estes vazios, e
// um card sem condição própria usa `COND_VAZIA` — nunca um `{}` novo a cada render (invalidaria os memos do hook).
const KANBAN_SEM_TELA: KanbanDoCard = { cfg: lerKanbanAutoConfig(null), condMap: {}, prontas: false, carregando: false };
const COND_VAZIA: Record<string, boolean> = {};

export function ProdutoCard({
  produto,
  onChange: onChangeProduto,
  open,
  onToggleOpen,
  selected,
  onToggleSelect,
  grupos,
  categorias,
  subcats1,
  subcats2,
  categoriasTecido,
  materiaisAviamento,
  cores,
  coresApelido,
  empresas,
  tamanhos,
  colecaoNome,
  linhasMarkup,
  onSalvarProduto,
  conflitoPendente,
  onCardCriado,
  onOcVinculada,
  onFazerPedido,
  onExcluido,
  onLimpo,
  onAbrirPlanejamento,
  ordensVariantesServidor,
  dirty,
  kanban,
}: {
  produto: ProdutoDraft;
  onChange: (next: ProdutoDraft) => void;
  open: boolean;
  onToggleOpen: () => void;
  /** Seleção múltipla (barra de ações do Sheet, #2.2) — opcional; sem `onToggleSelect` não renderiza o checkbox. */
  selected?: boolean;
  onToggleSelect?: () => void;
  grupos: Opt[];
  categorias: CatOpt[];
  subcats1: SubOpt[];
  subcats2: SubOpt[];
  categoriasTecido: Opt[];
  materiaisAviamento: Opt[];
  cores: Opt[];
  coresApelido: CorApelidoOpt[];
  empresas: EmpresaFornecedor[];
  tamanhos: string[];
  colecaoNome: string | null;
  /** id da linha → markup do cadastro (Cadastro > Linhas) — §N "markup da linha do cadastro
   *  = sugestão". A Linha é espelhada produto↔modelo: o card herda a linha do produto
   *  (`criar_card_produto_acabado`); mostra "—" só se o produto não tem linha. */
  linhasMarkup: Record<string, number>;
  /** Save de UM produto (RPC `salvar_produto_acabado`), reusado do `ProdutoAcabadoSheet` — o
   *  "Fazer pedido" chama isto ANTES de gerar a OC, pra nunca criar um pedido em cima de um
   *  rascunho de Compra ainda não persistido (fix round 1 item 4a). Lança em caso de erro. */
  onSalvarProduto: (p: ProdutoDraft) => Promise<void>;
  /** Colab (Fase 3, set/2026): TRUE quando há conflito de merge pendente em QUALQUER produto do
   *  canvas (não só este card) — barra "Fazer pedido" (chama `onSalvarProduto` por baixo, mesma
   *  classe de risco do Salvar em lote). Opcional/retrocompatível — ausente = nunca bloqueia. */
  conflitoPendente?: boolean;
  /** Patch local imediato (sem esperar refetch) após criar o card espelho — preserva edições
   *  não salvas de OUTROS cards (a tela não tem colab/merge — Fora de escopo, ver design spec). */
  onCardCriado: (modeloId: string) => void;
  /** A OC do produto mudou (vincular/desvincular): a OC relida do servidor (item + cabeçalho + nº de produtos; `null` = sem OC). */
  onOcVinculada: (oc: OcVinculadaInfo | null) => void;
  /** "Fazer pedido deste produto" — o Sheet abre o assistente (`PedidoOcLoteWizard`) com 1 produto (P-363, [urg R13 T6]). */
  onFazerPedido: () => void;
  onExcluido: () => void;
  /** Após limpar (#4c): o Sheet zera o draft no estado E rebaseline (produto já limpo no banco). */
  onLimpo: () => void;
  /** Abre o `PlanejamentoDetail` INLINE no sheet-pai (ProdutoAcabadoSheet) em vez de navegar
   *  pra `/criacao/planejamento` — ausente (outros usos futuros do ProdutoCard) cai no navigate
   *  antigo como fallback. */
  onAbrirPlanejamento?: (modeloId: string) => void;
  /** sku #22 (L8) — ordens das variantes GRAVADAS (última leitura do servidor, `baseServidorRef` do Sheet): a variante
   *  nova nunca reusa a ordem de uma apagada nesta edição (senão herdaria a grade dela). Ausente = só o rascunho. */
  ordensVariantesServidor?: readonly number[];
  /** Tarefa 5: TRUE quando ESTE produto tem edição não salva (baseline por produto do Sheet) —
   *  "Criar card em Planejamento" precisa persistir a Compra ANTES de materializar o modelo
   *  (`_criar_card_produto_acabado_core` lê a linha SALVA, "Tamanho em" inclusive — P-119 A),
   *  mesmo precedente do "Fazer pedido" (item 4a). Opcional/retrocompatível — ausente = nunca
   *  salva antes (comportamento de sempre). */
  dirty?: boolean;
  /** F4a T2 — config/condições do kanban em lote (do Sheet). Ausente = sem selo (retrocompatível). */
  kanban?: KanbanDoCard;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  // LACRADO (dez/2026): o produto fechado trava SÓ a grade — Qtd total, proporção (peso por tamanho), qtd e distribuição por loja de cada cor, e tirar/trocar a cor que tem qtd. Fornecedor, preço, peso,
  // composição etc. seguem livres. `onChange` abaixo é a rede de segurança do funil único: o que mexeu na grade volta ao que o card tinha (o campo já vem desabilitado; isto cobre os caminhos indiretos).
  const lacre = produto.modeloLacre;
  const lacrado = lacre?.lacrado === true;
  const textoLacre = lacrado ? textoGradeLacrada({ porNome: lacre?.porNome ?? null }) : null;
  // E2 (grade em mão dupla): quem manda na grade. Com OC (encomendada) manda a OC; recebido existe a grade real — nos 2 casos a grade planejada deste produto fica SÓ LEITURA (quantidade total, proporção, cores, peso e
  // quantidade por cor: tudo o que o servidor confere ao Salvar). Nome, preço, foto e distribuição por loja seguem livres. O custo fechado só decide o aviso "OC diferente" (leitura própria, só com card E OC).
  // `custoFechado` só passa adiante (nunca muda o estado): por isso `gradeOc`/`ocDifere` saem ANTES da leitura, e ela só roda com o card ABERTO e a OC diferente do produto (nos outros casos a resposta nunca é lida — sem N consultas na lista).
  const gradeOc = gradeTravadaPelaOc(donoDoProduto(produto.oc));
  const ocDifere = gradeOc && ocDifereDoProduto(produto.oc, produto);
  const custoFechadoQ = useCustoFechadoModelo(produto.modelo_id, open && ocDifere);
  const dono = donoDoProduto(produto.oc, custoFechadoQ.data === true);
  const textoGradeOc = textoGradeTravada(dono);
  const motivoGrade = textoLacre ?? textoGradeOc ?? undefined; // precedência: Lacrado > grade real > OC
  const onChange = (proposto: ProdutoDraft) => {
    let next = proposto;
    let avisou = false; // o texto de `motivoGrade` (Lacrado > grade real > OC) sai uma vez só por mudança
    if (gradeOc) {
      const g = manterGradeDoProduto(next, produto);
      if (g.mudou) { toast.warning(motivoGrade ?? ""); avisou = true; next = g.draft; }
    }
    if (lacrado) {
      const g = desfazerGradeCompradaLacrada(next, produto);
      if (g.mudou) { if (!avisou) toast.warning(textoLacre ?? ""); onChangeProduto(g.draft); return; }
    }
    onChangeProduto(next);
  };
  const { canView, canEdit } = useAuth();
  // Quem só LÊ a página: o popover "Mais ações" abre num Portal, FORA do fieldset de leitura — os botões que gravam se desabilitam aqui (o servidor já recusa: `_seg_exige_pagina`).
  const somenteLeitura = useReadOnly();
  // Mão de obra POR SERVIÇO — mesma fonte `modelo_servico_mo` do card do Planejamento (editar aqui
  // reflete lá). Só quando o produto já tem espelho (`modelo_id`). Ver `useMaoObraModelo`.
  // Reforço de segurança S3c (P-244 = B): VER os valores = ver custos (`_pode_ver_custos` do servidor, que também mascara o resumo);
  // MUDAR o valor = EDITAR o Planejamento E ver custos (quem só edita este card perde). Aprovar segue com a permissão própria.
  const podeVerCustosMO = podeVerCustosServidor(canView);
  const podeEditarMO = podeEditarValorMO(canEdit, canView);
  const podeAprovarMO = canEdit("producao_servico_aprovacao");
  // Permissão de preço (19/nov): varejo e atacado são chaves PRÓPRIAS, independentes entre si E de custos. Sem VER uma delas, SÓ aquela parte
  // mostra "—" (título "Varejo … · Atacado …" e inputs); o bloco "2 · Preço" e o custo/pç NUNCA somem inteiros por isso.
  // EDITAR: atacado = `criacao_planejamento:preco_atacado`; varejo-comprado = `criacao_planejamento:preco_venda` (a trava da Integração segue SÓ no varejo).
  const veVarejo = podeVerPrecoVarejo(canView);
  const veAtacado = podeVerPrecoAtacado(canView);
  const editaVarejo = podeEditarPrecoVarejo(canEdit);
  const editaAtacado = podeEditarPrecoAtacado(canEdit);
  const mo = useMaoObraModelo(produto.modelo_id, podeVerCustosMO);
  // Integração (F4): produto integrável/integrado — Nome, Foto e o VAREJO (preço + markup) travam quando o campo está marcado,
  // e o Excluir some (o banco recusa: trg_zz_integracao_trava em produtos_acabados; a tela só espelha). Atacado fica livre
  // (D34/R8). Sem card no Planejamento = sem trava. Movido pra CIMA (Fix round 1, M-1) — `precoVarejoLive`/`pillVarejo`
  // (abaixo) precisam saber se o varejo está travado ANTES de decidir a fonte do preço mostrado.
  const estadoIntegracao = useIntegracaoEstado(produto.modelo_id);
  const travaIntegracao = colunasTravadas(estadoIntegracao);
  // F4a T2 — selo da etapa do kanban + "Mover para…" (só-leitura do espelho; mover vai por RPC, FORA do Salvar).
  // `modeloKanbanDoEmbed` memoizado nos 4 primitivos (LOW (b)): referência estável entre renders → os memos do
  // `useSeloMoverLote` (selo/opções) não recalculam à toa.
  const kn = kanban ?? KANBAN_SEM_TELA;
  // Paridade PA/PI (Task 6): opções do seletor de Linha (só aparece com card).
  const { data: linhasOpts = [] } = useLinhasOpts();
  const modeloKanban = useMemo(
    () => modeloKanbanDoEmbed({
      origem: produto.modeloOrigem,
      status_desenvolvimento: produto.modeloStatusDev,
      ordem_criacao_enviada: produto.modeloOrdemEnviada,
      lancado: produto.modeloLancado,
    }),
    [produto.modeloOrigem, produto.modeloStatusDev, produto.modeloOrdemEnviada, produto.modeloLancado],
  );
  const seloMover = useSeloMoverLote({
    modeloId: produto.modelo_id,
    modelo: modeloKanban,
    cfg: kn.cfg,
    cond: (produto.modelo_id ? kn.condMap[produto.modelo_id] : undefined) ?? COND_VAZIA,
    prontas: kn.prontas,
    tenantId: kn.tenantId,
  });
  const [confirmExcluir, setConfirmExcluir] = useState(false);
  const [confirmLimpar, setConfirmLimpar] = useState(false);
  const [criandoCard, setCriandoCard] = useState(false);
  // Foto do produto = FOTO DO MODELO (set/2026): sobe no bucket "modelos" (prefixo fotos_modelo) e
  // vira a capa de `modelos.fotos_modelo` do espelho via trigger `_sync_foto_modelo_do_produto`
  // (migração 20260915120000). Assim aparece no Planejamento sem re-upload. A URL assinada (bucket
  // "modelos") dá o preview imediato; o thumb do card usa esta foto (fallback pra do modelo espelho).
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  // Camada intermediária (P-393, nov/2026): markup e preço fixo NÃO gravam mais no blur — são RASCUNHO (`onChange` → `produto`)
  // e gravam no Salvar em LOTE do `ProdutoAcabadoSheet` (markup vai em `salvar_produto_acabado`; o preço fixo logo depois, na
  // MESMA passada do produto, por `salvar_precos_fixo_produto_acabado`). Mesmo molde do Produto Importado. Os valores vêm do
  // `onChange` dos inputs (já CANÔNICOS: `MoneyInput`/`NumberInput` reconstroem `e.target.value`) — nunca do texto mascarado do DOM.
  const fotoUrl = useSignedUrl(produto.foto_url, "modelos"); // só o preview do campo "Foto" (a própria do produto); a imagem do cabeçalho é `fotoDoCard`
  // A foto do CARD (cabeçalho + thumb da distribuição): a própria do produto vence; sem ela (ou legada), a hierarquia do espelho (modelo > croqui > desenho técnico > referência).
  const fotoDoCard = fontesDeProduto(produto.foto_url, produto.espelhoFoto);
  const anexarFoto = async (file: File | undefined) => {
    if (!file) return;
    setEnviandoFoto(true);
    try {
      const path = await uploadToBucket("modelos", "fotos_modelo", file);
      onChange({ ...produto, foto_url: path });
    } catch (e) {
      toast.error(mensagemErro(e, "Falha ao anexar a foto."));
    } finally {
      setEnviandoFoto(false);
    }
  };

  const grupoNome = grupos.find((g) => g.id === produto.grupo_id)?.nome ?? "";
  const categoriaNome = categorias.find((c) => c.id === produto.categoria_id)?.nome ?? "";
  const sub1Nome = subcats1.find((s) => s.id === produto.subcategoria1_id)?.nome ?? "";
  const sub2Nome = subcats2.find((s) => s.id === produto.subcategoria2_id)?.nome ?? "";
  const acessorio = ehGrupoAcessorio(grupoNome);
  const empresaNome = empresas.find((e) => e.id === produto.empresa_id)?.nome_fantasia ?? "";
  const pecas = somaPecas(produto);
  const taxonomia = [grupoNome, categoriaNome, !acessorio ? sub1Nome : null, !acessorio ? sub2Nome : null].filter(Boolean).join(" › ");

  // "Tamanho em" (Tarefa 5) — tipo EFETIVO de exibição: `produto.tamanho_tipo` já É o valor certo
  // (card com modelo → `rowToDraft` leu de `modelos.tamanho_tipo`; sem card → do próprio produto,
  // P-119 A) — `tipoEfetivo` só cobre o fallback pra Letra (NULL/legado, P-25). `comValor` =
  // tamanhos SOLTOS do lado oposto que já têm peso lançado na Proporção — nunca somem da grade
  // (ficam esmaecidos, ver `tamanhosVisiveis`).
  const tipoTamanho = tipoEfetivo(produto.tamanho_tipo);
  const comValorTamanho = new Set(tamanhos.filter((t) => (produto.grade_proporcao[t] ?? 0) > 0));
  const tamanhosGrade = tamanhosVisiveis(tamanhos, tipoTamanho, comValorTamanho);
  // Aviso âmbar (Tarefa 5): SKU(s) já gerado(s) p/ este card E o valor foi TROCADO nesta edição
  // (rascunho ≠ o lido do servidor) — "Tamanho em" não regera SKU sozinho (Regerar é ação
  // explícita no Planejamento).
  const tamanhoTrocadoNestaEdicao = produto.tamanho_tipo !== produto.tamanho_tipo_base;
  const avisarSkuTamanho = produto.modeloSkusCount > 0 && tamanhoTrocadoNestaEdicao;

  // ── "Distribuir por loja" (T3) ──────────────────────────────────────────
  // Mesmo dialog agnóstico do Plan. Tecido (`DistribuirPorLojaDialog`), gated pelo módulo `distribuicao`.
  // A grade cor×tamanho do comprado mora no modelo espelho (`modelo_grades`) — lida pelo hook focado
  // `useDistribuicaoComprado` (NÃO reusamos `useGradeComprado`, acoplado ao Sheet do Planejamento). Só
  // consulta com o módulo ligado E o card aberto (evita busca à toa). Dialog só-leitura quando o CAD já
  // foi enviado à Explosão.
  const { isModuleEnabled } = useTenantModules();
  const distribuicaoLigada = isModuleEnabled("distribuicao");
  const [distOpen, setDistOpen] = useState(false);
  const dist = useDistribuicaoComprado({
    modeloId: produto.modelo_id,
    tamanhoTipo: produto.tamanho_tipo,
    acessorio,
    enabled: distribuicaoLigada && open,
  });
  const temCores = produto.variantes.length > 0;
  // Tamanhos do dialog: os da grade do card quando há; SENÃO derivados da proporção (>0) — a grade é derivável de
  // proporção × qtd, o card (`modelo_id`) NÃO é requisito. `gradeVazia` = sem proporção (Σ=0) e sem grade no card.
  const distGrade = resolverGradeDistribuicaoComprado({
    tamanhosCard: dist.tamanhosGrade, tamanhosCadastro: tamanhos, proporcao: produto.grade_proporcao,
    acessorio, tipo: tipoDoProduto(produto.tamanho_tipo),
  });
  const distMotivoDesabilitado = motivoDesabilitarDistribuir({
    erro: dist.erro, temCores, pronto: dist.pronto, gradeVazia: distGrade.gradeVazia,
  });
  const distHabilitado = distMotivoDesabilitado == null;
  // Monta a FONTE abstrata do dialog a partir das variantes do produto + a grade do comprado (modelo
  // espelho). `pcCard` = total da grade daquela cor (`useDistribuicaoComprado`); `distInicial`/`rotulos`
  // de TODAS as variantes (inclui distribuição já salva na coluna nova). `linhaId` = a linha reflexiva do
  // card (`modeloLinhaId`/`linhaId`) p/ a base-auto; null = sem base-auto (não quebra).
  const montarFonteDist = (): FonteDistribuicao => {
    const cores: CorDist[] = produto.variantes.map((v) => ({
      key: String(v.ordem),
      cor: corNome(v.cor_id) ?? "—",
      apelido: apelidoNome(v.cor_apelido_id),
      swatch: corNome(v.cor_id) ?? null,
      pcCard: dist.pcCardPorOrdem[v.ordem] ?? (Number(v.qtd) || 0),
    }));
    const distInicial: Record<string, import("@/lib/distribuicao-produto").Distribuicao> = {};
    const rotulos: Record<string, string> = {};
    for (const v of produto.variantes) {
      const k = String(v.ordem);
      if (v.distribuicao) distInicial[k] = v.distribuicao;
      const c = corNome(v.cor_id) ?? "—";
      const a = apelidoNome(v.cor_apelido_id);
      rotulos[k] = a ? `${c} · ${a}` : c;
    }
    return {
      chave: produto.id,
      nome: produto.nome ?? null,
      ref: produto.ref ?? null,
      thumbPath: fotoDoCard,
      tecido1Nome: null,
      cores,
      distInicial,
      rotulos,
      proporcoes: produto.grade_proporcao,
      tamanhoTipo: produto.tamanho_tipo,
      tamanhosGrade: distGrade.tamanhosGrade,
      linhaId: produto.modeloLinhaId ?? produto.linhaId ?? null,
    };
  };
  // `onSalvar` do dialog: grava a distribuição por ORDEM nas variantes do rascunho (chave = `String(ordem)`,
  // o INVERSO de `montarFonteDist`). Entra no `chaveDirty` (acende "não salvo") e viaja no `_variantes` do
  // Salvar em lote do Sheet (`salvar_produto_acabado`; chave `distribuicao` ausente na variante = MANTÉM).
  const aplicarDistribuicao = ({ distPorCor }: ResultadoDistribuicao) => {
    const variantes = produto.variantes.map((v) => {
      const k = String(v.ordem);
      if (!(k in distPorCor)) return v;
      const d = distPorCor[k];
      // Com OC/recebimento a quantidade da cor NÃO muda por aqui (o servidor recusa): grava só a distribuição.
      if (temDistribuicao(d)) {
        const tot = totaisDaDistribuicao(d);
        return gradeOc ? { ...v, distribuicao: d } : { ...v, distribuicao: d, qtd: tot.total };
      }
      if (temDistribuicao(v.distribuicao)) return gradeOc ? { ...v, distribuicao: {} } : { ...v, distribuicao: {}, qtd: 0 };
      return v;
    });
    onChange({ ...produto, variantes });
    setDistOpen(false);
  };

  const corNome = (id: string | null) => cores.find((c) => c.id === id)?.nome ?? null;
  const apelidoNome = (id: string | null) => coresApelido.find((c) => c.id === id)?.nome ?? null;
  // E2: "Planejada × Real" (grade recebida) e o aviso "OC diferente" (custo fechado), do item da OC que o card já carrega.
  const planejadaXReal = (() => {
    if (dono.estado !== "real") return null;
    const r = planejadaXRealPorCor(produto.oc?.grade_detalhe, produto.variantes.map((v) => v.ordem));
    return { ...r, linhas: r.linhas.map((l, i) => ({ ...l, rotulo: varianteLabel({ cor: corNome(produto.variantes[i].cor_id), apelido: apelidoNome(produto.variantes[i].cor_apelido_id) }) })) };
  })();

  // ── Compra & variantes (editável) ──
  const setVariante = (ordem: number, patch: Partial<VarianteDraft>) =>
    onChange({ ...produto, variantes: produto.variantes.map((v) => (v.ordem === ordem ? { ...v, ...patch } : v)) });
  const addVariante = () => {
    const proximaOrdem = proximaOrdemVariante(produto.variantes, ordensVariantesServidor);
    onChange({ ...produto, variantes: [...produto.variantes, { ordem: proximaOrdem, cor_id: null, cor_apelido_id: null, peso: 1, qtd: 0 }] });
  };
  const removeVariante = (ordem: number) => onChange({ ...produto, variantes: produto.variantes.filter((v) => v.ordem !== ordem) });
  const setPeso = (tam: string, peso: number) => onChange({ ...produto, grade_proporcao: { ...produto.grade_proporcao, [tam]: peso } });
  const redistribuir = () => onChange({ ...produto, variantes: redistribuirVariantesPorPeso(produto.variantes, produto.qtd_total) });

  // Valor unitário/desconto: quando há OC vinculada, ela é a fonte da verdade da compra
  // real (pedido do dono, ago/2026) — o servidor já mantém `produto.valor_unitario`/
  // `desconto_pct` sincronizados com a OC a cada save/vincular (migração
  // 20260812100000_ocpa_sync_valores_produto.sql), mas lemos de `produto.oc` aqui pra
  // refletir na hora um vínculo/pedido recém-feito (patch local de `onOcVinculada`), sem
  // esperar o refetch de `["produtos-acabados"]`. Sem OC, segue o campo próprio (editável).
  const temOc = !!produto.oc;
  const valorUnitEfetivo = produto.oc ? produto.oc.valor_unitario : produto.valor_unitario;
  const descontoEfetivo = produto.oc ? produto.oc.desconto_pct : produto.desconto_pct;
  const { bruto, totalDesc, unitReal } = cadeiaValores(produto.qtd_total, valorUnitEfetivo, descontoEfetivo);
  const somaPeso = produto.variantes.reduce((s, v) => s + (Number(v.peso) || 0), 0);
  // Base do markup = custo total da peça: valor unit. real + insumos + M.O. (Σ modelo_servico_mo, ao
  // vivo via `mo.total`). A M.O. entra na base p/ ESPELHAR o banco (`_pa_recomputar_precos_modelo`
  // soma a MO em v_custo). Sem isto o preço do preview divergiria do que o servidor persiste.
  // L8 (preço M1/M2): `insumos_total` = Σ `modelo_etiquetas.custo_previsto` UMA vez (a linha já é preço × consumo ×
  // (1 + perda)) — o MESMO número que `_pa_recomputar_precos_modelo` e `_custo_unitario_modelos_core` somam (antes o
  // servidor gravava Σ consumo × custo_previsto, consumo contado 2×); e acompanha a edição do insumo no card espelho
  // (gatilho `fn_preco_comprado_por_insumo` atualiza a coluna e o preço juntos).
  const base = unitReal + produto.insumos_total + (mo.total || 0);
  const markupLinha = produto.modeloLinhaId ? linhasMarkup[produto.modeloLinhaId] ?? null : null;

  // Markups digitáveis — atacado e varejo INDEPENDENTES sobre a MESMA base (custo total da peça):
  // PREÇO ATACADO = base × markup_atacado; PREÇO VAREJO = base × markup_varejo (não mais encadeado
  // no atacado). Espelha `_pa_recomputar_precos_modelo` (set/2026) pra preview AO VIVO — só o Salvar
  // persiste. Fonte única em `@/lib/preco-revenda`. Markup ausente → aquele preço fica "—".
  // Preço EFETIVO (set/2026, espelha o Planejamento e `_pa_recomputar_precos_modelo`): preço FIXO
  // manda; senão deriva do markup (base × markup). Markup EXIBIDO = markup gravado OU, quando há preço
  // fixo, o derivado (preço ÷ base) — assim digitar preço "preenche" o markup em vez de deixá-lo vazio.
  const precoAtacadoLive = produto.preco_atacado_fixo ?? precoAtacado(base, produto.markup_atacado) ?? produto.modeloPrecoAtacado;
  // M-1 (Fix round 1, Integração): com o varejo TRAVADO, mostra o preço CONGELADO (`modeloPrecoVenda`, o
  // que a API de fato lê — B1 freeze), NUNCA um preço derivado ao vivo do custo/markup — o disabled do
  // campo (abaixo) já impede editar, mas o VALOR teria mentido sobre o que está de fato integrado se
  // continuasse derivando (custo/insumos/MO podem mudar depois da marcação, mesmo com o produto travado).
  const precoVarejoLive = travaIntegracao.has("preco_venda")
    ? (produto.modeloPrecoVenda ?? produto.preco_varejo_fixo ?? precoVarejo(base, produto.markup_varejo))
    : (produto.preco_varejo_fixo ?? precoVarejo(base, produto.markup_varejo) ?? produto.modeloPrecoVenda);
  const markupAtacadoExib = produto.markup_atacado ?? (produto.preco_atacado_fixo != null ? markupDePreco(base, produto.preco_atacado_fixo) : null);
  const markupVarejoExib = produto.markup_varejo ?? (produto.preco_varejo_fixo != null ? markupDePreco(base, produto.preco_varejo_fixo) : null);
  const pillAtacado = precoAtacadoLive;
  const pillVarejo = precoVarejoLive;

  // ── ⋯ menu: criar card / limpar / excluir (o "Aplicar ao modelo" saiu na E2: a grade do produto e a do card se acompanham a cada Salvar) ──
  // Invalidação ampla é segura aqui (não sobrescreve os `drafts` em memória do Sheet — a
  // re-hidratação só acontece no 1º load, ver ProdutoAcabadoSheet), então cuida da higiene de
  // cache das telas VIZINHAS (Planejamento, OTB) enquanto o patch local dá o feedback imediato.
  const invalidarVizinhos = () => {
    qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
    qc.invalidateQueries({ queryKey: ["modelo"] });
    qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
    // FIX WAVE (higiene ao investigar B2): faltava aqui — o Planejamento (`criacao.
    // planejamento.tsx`) lista via `["modelos-planejamento"]`; sem esta invalidation, uma
    // aba/janela já aberta na lista (não pelo deep-link `?modelo=`, que busca por ID à parte)
    // só pega o card recém-criado no próximo refetch espontâneo.
    qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
    // E2: a grade do produto e a do card se acompanham — quem já leu a grade do card (Sheet do Planejamento) relê, e o aviso de custo fechado também.
    qc.invalidateQueries({ queryKey: ["modelo-grades-revenda"] });
    qc.invalidateQueries({ queryKey: [CUSTO_FECHADO_MODELO_KEY] });
  };

  const criarCardMut = useMutation({
    mutationFn: async () => {
      // Fix round (I-1): mesmo guard síncrono do "Fazer pedido" (item 7, abaixo) — "Criar card"
      // também pode salvar a Compra por baixo quando sujo (`onSalvarProduto`), a mesma classe de
      // risco do Salvar em lote. Bloqueia ANTES de qualquer RPC.
      if (conflitoPendente) {
        throw erroValidacao("Há conflitos de edição pendentes nesta coleção — resolva-os antes de criar o card.");
      }
      setCriandoCard(true);
      // Tarefa 5 — mesmo precedente de "Fazer pedido" (item 4a, abaixo): salva a Compra ANTES de
      // materializar o modelo se o rascunho estiver sujo, senão o card nasceria com dado velho
      // (inclusive "Tamanho em" — a RPC lê a linha SALVA do produto, P-119 A).
      if (dirty) await onSalvarProduto(produto);
      const { data, error } = await supabase.rpc("criar_card_produto_acabado" as any, { _produto_id: produto.id });
      if (error) throw error;
      return data as string;
    },
    onSuccess: (modeloId) => { toast.success("Card criado no Planejamento."); onCardCriado(modeloId); invalidarVizinhos(); },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao criar card.")),
    onSettled: () => setCriandoCard(false),
  });

  const excluirMut = useMutation({
    mutationFn: async () => {
      // RPC com guarda no servidor (não `.delete()` cru) — fix round 1 item 1: a guarda "só
      // mostra Excluir se sem OC vinculada" abaixo é só a 1ª camada, redundante de propósito;
      // a real é `_excluir_produto_acabado_core` (RAISE P0001 se existir OC vinculada,
      // qualquer status — mesmo padrão de `excluir_oc_p_acabado`, Task 5 fix round 1).
      const { error } = await supabase.rpc("excluir_produto_acabado" as any, { _produto_id: produto.id });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Produto excluído."); setConfirmExcluir(false); onExcluido(); invalidarVizinhos(); },
    onError: (e: any) => {
      toast.error(mensagemErro(e, "Erro ao excluir.")); // `erro-mensagem.ts` traduz `lacrado_card_excluir` (quem fechou + o produto)
      // O lacre chegou DEPOIS de a tela abrir: fecha o diálogo e relê a lista (o lacre vem junto e "Excluir produto" passa a vir desabilitado); nada some.
      if (ehRecusaExcluirCardLacrado(e)) { setConfirmExcluir(false); void qc.invalidateQueries({ queryKey: ["produtos-acabados"] }); }
      // Tela velha (a OC chegou ou o item foi recebido depois de a tela abrir): o banco recusa (`produto_com_grade_real` / "Desvincule a OC …"); a lista é relida (a OC chega à tela) e, ao reabrir o diálogo, ele já traz a frase certa.
      else if (ehRecusaExcluirProdutoComOcOuGradeReal(e)) void qc.invalidateQueries({ queryKey: ["produtos-acabados"] });
    },
  });

  // "Limpar card" (#4c): zera os campos do RASCUNHO (mantém o card vazio na lista). RPC dedicada
  // (o save normal usa COALESCE e não zeraria o nome). Preserva id/colecao/subcolecao/ref/mix.
  const limparMut = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("limpar_produto_acabado" as any, { _produto_id: produto.id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Card limpo.");
      setConfirmLimpar(false);
      // O Sheet reflete o estado zerado no draft E rebaseline (o produto já está limpo no banco —
      // sem isto o Sheet ficaria "sujo" p/ um estado já persistido, achado C4 da revisão).
      onLimpo();
      invalidarVizinhos();
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Erro ao limpar.")),
  });


  // Refino imediato (decisão do dono, ago/2026): produto COM OC vinculada não pode editar
  // identidade — o nº da OC deriva de fornecedor+grupo+categoria, então mudar depois divergiria
  // do pedido já feito/numerado. Espelha `temOc` (mesma fonte, `produto.oc`); campos de Compra
  // (valor/desconto/variantes/qtd) CONTINUAM livres — só a UI trava aqui. A guarda de verdade é
  // no servidor (`_salvar_produto_acabado_core`, migration 20260812130000) — isto é só o
  // affordance visual, redundante de propósito (mesmo padrão do bloco "1 · Compra", `temOc`).
  const identidadeTravada = temOc;

  return (
    // O `id="produto-card-<id>"` mora no WRAPPER do canvas (ProdutoAcabadoSheet) — nunca 2 elementos com o mesmo id (R3, T8).
    <div className="relative scroll-mt-3 rounded-lg border bg-card">
      {/* Checkbox de seleção múltipla (#2.2) — só quando o Sheet passa onToggleSelect. */}
      {onToggleSelect && (
        <div className="absolute left-1 top-1 z-10">
          <Checkbox
            checked={selected ?? false}
            onCheckedChange={onToggleSelect}
            className="h-4 w-4 max-md:h-6 max-md:w-6 bg-background/80 shadow-sm"
            onClick={(e: React.MouseEvent) => e.stopPropagation()}
          />
        </div>
      )}
      {/* Cabeçalho = `div role="button"` (não <button>): o navegador não seleciona texto dentro de <button> e o dono precisa
          copiar nome/REF com o mouse (T8). Clique ignorado com texto selecionado; Enter/Espaço alternam. */}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={onClickSemSelecao(onToggleOpen)}
        onKeyDown={onKeyToggle(onToggleOpen)}
        className={`flex w-full cursor-pointer items-start gap-2 p-3 text-left ${onToggleSelect ? "pl-8" : ""}`}
      >
        <ChevronRight className={`mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} />
        {/* Thumb (#2.4): foto PRÓPRIA do produto tem prioridade; sem ela, cai na hierarquia do modelo espelho (`fotoDoCard`; PDF = imagem-irmã).
            Clicar amplia (zoom via <ImagePreview>, mesmo lightbox das outras telas) sem abrir o card
            (o ImagePreview já bloqueia o bubbling do clique pro botão ancestral). */}
        <ModeloResumoFoto fonte={fotoDoCard} nome={produto.nome} className="h-16 w-16" zoom />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold leading-tight"><span className="select-text cursor-text">{produto.nome}</span></div>
          {estadoIntegracao && <SeloIntegracao estado={estadoIntegracao} className="mt-1" />}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
            <span className="select-text cursor-text tabular-nums">{produto.ref ?? "REF —"}</span>
            <span>{empresaNome || "sem fornecedor"}</span>
            <span className="tabular-nums">{pecas} pç</span>
          </div>
          {open && (
            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground">
              <span className="truncate">{taxonomia || "sem taxonomia"}{colecaoNome ? ` › ${colecaoNome}` : ""}</span>
              {produto.modelo_id && (
                <button
                  type="button"
                  title="Abrir card no Plan. Produto"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onAbrirPlanejamento) onAbrirPlanejamento(produto.modelo_id!);
                    else navigate({ to: "/criacao/planejamento", search: { modelo: produto.modelo_id } as any });
                  }}
                  className="shrink-0 rounded p-0.5 text-primary hover:bg-primary/10"
                >
                  <ExternalLink className="h-3 w-3" />
                </button>
              )}
            </div>
          )}
        </div>
        <Popover>
          <PopoverTrigger asChild>
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => e.stopPropagation()}
              className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Mais ações"
            >
              <MoreHorizontal className="h-4 w-4" />
            </span>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56 p-1" onClick={(e) => e.stopPropagation()}>
            <PopoverClose asChild>
              <button
                type="button"
                disabled={somenteLeitura || !!produto.modelo_id || criandoCard || conflitoPendente}
                title={somenteLeitura ? TEXTO_SO_LEITURA : produto.modelo_id ? "Este produto já tem card" : conflitoPendente ? "Há conflitos de edição pendentes nesta coleção" : undefined}
                onClick={() => criarCardMut.mutate()}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-2.5 text-left text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Plus className="h-4 w-4 shrink-0" /> Criar card em Planejamento
              </button>
            </PopoverClose>
            <div className="my-1 border-t" />
            {/* Limpar card (#4c): zera o rascunho mantendo o card vazio. Só em rascunho (sem card)
                e sem OC vinculada — a RPC também barra no servidor. */}
            <PopoverClose asChild>
              <button
                type="button"
                disabled={somenteLeitura || !!produto.modelo_id || temOc}
                title={somenteLeitura ? TEXTO_SO_LEITURA : produto.modelo_id ? "Este produto já tem card" : temOc ? (itemDaOcRecebido(produto.oc) ? TEXTO_ITEM_RECEBIDO_PRODUTO : "Desvincule a OC antes de limpar") : "Zera os campos, mantendo o card vazio"}
                onClick={() => setConfirmLimpar(true)}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-2.5 text-left text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Eraser className="h-4 w-4 shrink-0" /> Limpar card
              </button>
            </PopoverClose>
            <button
              type="button"
              onClick={() => setConfirmExcluir(true)}
              disabled={!!estadoIntegracao || lacrado || somenteLeitura}
              title={motivoExcluirTravado({ integracao: estadoIntegracao ? textoExcluirTravado(estadoIntegracao.estado) : null, fechado: lacrado, leitura: somenteLeitura }) ?? undefined}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2.5 text-left text-sm text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4 shrink-0" /> Excluir produto
            </button>
          </PopoverContent>
        </Popover>
      </div>

      {/* F4a T2 — selo da etapa do kanban + "Mover para…". FORA do botão do cabeçalho (o gatilho do `MoverEtapaMenu` é um
          <button>: botão dentro de botão não existe em HTML — mesmo motivo do chip da OC abaixo). O card abre por
          `onClick` do botão do cabeçalho (nenhum `onClick`/`onKeyDown` no wrapper do card), então o gatilho, estando
          fora dele, nem sobe o clique; `dentroDeCard` fica ligado por garantia (o PopoverContent sobe pela árvore do
          React). Sem `modelo_id` (ainda não virou card) = nada no kanban = sem selo. */}
      <ProdutoLinhaStatusBloco
        temCard={!!produto.modelo_id}
        recuado={!!onToggleSelect}
        linhaId={produto.linhaId}
        statusProduto={produto.statusProduto}
        linhasOpts={linhasOpts}
        onLinha={(v) => onChange({ ...produto, linhaId: v })}
        onStatus={(v) => onChange({ ...produto, statusProduto: v })}
        selo={kanban && produto.modelo_id ? (
          <MoverEtapaMenu
            selo={seloMover.selo}
            podeMover={seloMover.podeMover}
            opcoes={seloMover.opcoes}
            onMover={seloMover.onMover}
            movendo={seloMover.movendo}
            sujo={dirty}
            carregando={kn.carregando}
            compacto
            testIdPrefix="pa"
            dentroDeCard
          />
        ) : null}
      />

      {/* [urg R13 T6] chip "Na OC BELDIV-00123 (com 3 produtos)" — FORA do botão do cabeçalho (botão dentro de botão não existe em HTML). */}
      {produto.oc && (
        <div className={`px-3 pb-2 ${onToggleSelect ? "pl-8" : ""}`}>
          <OcChipProduto oc={produto.oc} familia="acabado" />
        </div>
      )}

      {open && (
        <div className="border-t px-3 pb-3">
          <Accordion type="multiple" defaultValue={["compra"]} className="[&>div]:border-b-0">
            {/* ── 1 · Compra & variantes ────────────────────────────── */}
            <AccordionItem value="compra">
              <AccordionTrigger className="text-xs font-semibold">1 · Compra &amp; variantes</AccordionTrigger>
              <AccordionContent>
                <div className="space-y-4">
                  {/* Identidade (refino ago/2026, "já que é possível criar item por lá") — mesmos
                      dropdowns/cascata do NovoProdutoDialog, reusando os MESMOS arrays de opções
                      (props `grupos`/`categorias`/`subcats1`/`subcats2`, já sem staleTime longo —
                      lição do bug B1, ver `ProdutoAcabadoSheet.useOpt`/`useOptCat`). O header
                      continua mostrando o resumo read-only; isto edita o rascunho em memória —
                      só persiste no Salvar. Trocar Grupo/Categoria reseta os filhos (mesma regra
                      do dialog: subcategoria pertence à categoria, categoria pertence ao grupo).
                      Quando o produto TEM espelho (`modelo_id`), o Salvar propaga nome/categoria/
                      subs pro modelo na MESMA transação (`_salvar_produto_acabado_core`, migration
                      20260812120000) — a REF do modelo NÃO regenera (só o fluxo `ordem_criacao_
                      enviada=true` de Desenvolvimento mexe nela; cards de revenda nunca passam
                      por lá). Trocar o Grupo de/para Acessórios já reflete na hora (a seção
                      "Proporção de grade" abaixo depende de `acessorio`, derivado de
                      `produto.grupo_id` a cada render) — os pesos antigos ficam GRAVADOS em
                      `grade_proporcao`, só somem da tela; a grade real da OC/modelo já ignora
                      esse campo pra Acessório (`_pa_grade_variante` sempre manda célula única
                      "UN"), então nada corrompe ao alternar de volta.
                      Refino imediato (decisão do dono, ago/2026): com OC vinculada
                      (`identidadeTravada` = `temOc`), os 5 campos ficam DISABLED com hint — o nº
                      da OC deriva de fornecedor+grupo+categoria, mudar depois divergiria do
                      pedido já feito/numerado. Isto é só o affordance visual; a guarda de
                      verdade é no servidor (`_salvar_produto_acabado_core`, migration
                      20260812130000, RAISE P0001 se o payload mudar identidade com OC presente).
                      Campos de Compra (valor/desconto/variantes/qtd) CONTINUAM livres mesmo com
                      OC — não fazem parte desta trava. */}
                  <div className="max-w-sm space-y-2 rounded-md border p-3">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Identidade</p>
                    {/* Foto própria do produto (#2.4) — upload/preview/trocar/remover. */}
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Foto</Label>
                      <input ref={fileInputRef} type="file" accept="image/*" className="hidden"
                        onChange={(e) => { anexarFoto(e.target.files?.[0]); e.target.value = ""; }} />
                      {produto.foto_url ? (
                        <div className="flex items-center gap-2">
                          {fotoUrl ? (
                            <img src={fotoUrl} alt="Foto do produto" className="h-10 w-10 rounded-md border object-cover" />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-md border bg-muted text-muted-foreground"><ImagePlus className="h-4 w-4" /></div>
                          )}
                          <Button type="button" variant="outline" size="sm" className="gap-1" disabled={enviandoFoto || travaIntegracao.has("fotos_modelo")} onClick={() => fileInputRef.current?.click()}>
                            {enviandoFoto ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />} Trocar
                          </Button>
                          <Button type="button" variant="ghost" size="iconSm" title="Remover foto" disabled={travaIntegracao.has("fotos_modelo")} onClick={() => onChange({ ...produto, foto_url: null })}>
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      ) : (
                        <Button type="button" variant="outline" size="sm" className="gap-1" disabled={enviandoFoto || travaIntegracao.has("fotos_modelo")} onClick={() => fileInputRef.current?.click()}>
                          {enviandoFoto ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />} Anexar
                        </Button>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Nome</Label>
                      <Input data-colab-path={`card:${produto.id}:nome`} className="flex-1" disabled={identidadeTravada || travaIntegracao.has("nome")} value={produto.nome} onChange={(e) => onChange({ ...produto, nome: e.target.value })} />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Grupo</Label>
                      <div className="flex-1">
                        <Select
                          value={produto.grupo_id ?? ""}
                          onValueChange={(v) => onChange({ ...produto, grupo_id: v || null, categoria_id: null, subcategoria1_id: null, subcategoria2_id: null })}
                          disabled={identidadeTravada}
                        >
                          <SelectTrigger data-colab-path={`card:${produto.id}:grupo`}><SelectValue placeholder="Selecione…" /></SelectTrigger>
                          <SelectContent>{grupos.map((g) => <SelectItem key={g.id} value={g.id}>{g.nome}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Categoria</Label>
                      <div className="flex-1">
                        <Select
                          value={produto.categoria_id ?? ""}
                          onValueChange={(v) => onChange({ ...produto, categoria_id: v || null, subcategoria1_id: null, subcategoria2_id: null })}
                          disabled={identidadeTravada || !produto.grupo_id}
                        >
                          <SelectTrigger data-colab-path={`card:${produto.id}:categoria`}><SelectValue placeholder="Selecione…" /></SelectTrigger>
                          <SelectContent>{categorias.filter((c) => c.grupo_id === produto.grupo_id).map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
                        </Select>
                      </div>
                    </div>
                    {!acessorio && (
                      <>
                        <div className="flex items-center gap-3">
                          <Label className="w-[150px] shrink-0 text-sm">Subcategoria 1</Label>
                          <div className="flex-1">
                            <Select
                              value={produto.subcategoria1_id ?? ""}
                              onValueChange={(v) => onChange({ ...produto, subcategoria1_id: v || null })}
                              disabled={identidadeTravada || !produto.categoria_id}
                            >
                              <SelectTrigger data-colab-path={`card:${produto.id}:sub1`}><SelectValue placeholder="Selecione…" /></SelectTrigger>
                              <SelectContent>{subcats1.filter((s) => s.categoria_id === produto.categoria_id).map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <Label className="w-[150px] shrink-0 text-sm">Subcategoria 2</Label>
                          <div className="flex-1">
                            <Select
                              value={produto.subcategoria2_id ?? ""}
                              onValueChange={(v) => onChange({ ...produto, subcategoria2_id: v || null })}
                              disabled={identidadeTravada || !produto.categoria_id}
                            >
                              <SelectTrigger data-colab-path={`card:${produto.id}:sub2`}><SelectValue placeholder="Selecione…" /></SelectTrigger>
                              <SelectContent>{subcats2.filter((s) => s.categoria_id === produto.categoria_id).map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                        </div>
                      </>
                    )}
                    {/* Release I3 — informativo p/ a Integração; NÃO usa identidadeTravada (não é identidade do pedido). */}
                    <CategoriaTecidoField
                      acessorio={acessorio}
                      categoriaTecidoId={produto.categoria_tecido_id}
                      materialAviamentoId={produto.material_aviamento_id}
                      categoriasTecido={categoriasTecido}
                      materiaisAviamento={materiaisAviamento}
                      onChange={(patch) => onChange({ ...produto, ...patch })}
                      labelClass="w-[150px] shrink-0 text-sm"
                      colabPath={`card:${produto.id}`}
                    />
                    {identidadeTravada && (
                      <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                        Produto com pedido{" "}
                        <button
                          type="button"
                          className="inline-flex items-center gap-0.5 text-primary hover:underline"
                          onClick={() => navigate({ to: "/entrada-saida/oc-p-acabado", search: { oc: produto.oc!.id } as any })}
                        >
                          {produto.oc!.numero ?? "—"} <ExternalLink className="h-3 w-3" />
                        </button>
                        {/* Item JÁ RECEBIDO (999808) não se desliga: não há "desvincule"/"tire o produto" a sugerir, a frase é a do recebido. Encomendado segue como sempre. */}
                        {itemDaOcRecebido(produto.oc)
                          ? <>{" "}— identidade travada. <span data-testid="identidade-travada-recebido">{TEXTO_ITEM_RECEBIDO_PRODUTO}</span></>
                          : <>{" "}— identidade travada ({(produto.oc?.nProdutos ?? 1) > 1 ? "abra a OC e tire o produto dela para editar" : "desvincule a OC para editar"}).</>}
                      </p>
                    )}
                  </div>

                  {textoLacre && (
                    <div data-testid="aviso-grade-lacrada" className="flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-500/40">
                      <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                      <span>{textoLacre}</span>
                    </div>
                  )}
                  <GradeCompradoAvisos
                    dono={dono}
                    lacrado={lacrado}
                    ocDifereCustoFechado={ocDifere && custoFechadoQ.data === true}
                    custoFechadoNaoCarregou={ocDifere && custoFechadoQ.isError}
                    planejadaXReal={planejadaXReal}
                  />
                  <div className="max-w-sm space-y-2 rounded-md border p-3">
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Fornecedor</Label>
                      <div className="flex-1">
                        <FornecedorSelect empresas={empresas} empresaId={produto.empresa_id} representanteId={produto.representante_id}
                          onChange={(empresa_id, representante_id) => onChange({ ...produto, empresa_id, representante_id })} />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">REF Fornecedor</Label>
                      <Input data-colab-path={`card:${produto.id}:ref-forn`} className="flex-1" value={produto.ref_fornecedor} onChange={(e) => onChange({ ...produto, ref_fornecedor: e.target.value })} />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Qtd total</Label>
                      <NumberInput
                        data-colab-path={`card:${produto.id}:qtd-total`}
                        integer
                        blankZero
                        placeholder="ex. 0"
                        className="flex-1"
                        disabled={lacrado || gradeOc}
                        title={motivoGrade}
                        value={produto.qtd_total}
                        onChange={(e) => {
                          // Item 7: alterar o TOTAL redistribui as variantes por peso na hora
                          // (mesma conta de "Redistribuir por peso", só que automática aqui —
                          // as células continuam editáveis depois; o botão explícito segue existindo
                          // p/ redistribuir de novo sem tocar no total). Review R1 (fix round 2):
                          // SÓ auto-redistribui se a distribuição atual ainda é a "por peso" do
                          // total anterior — se o usuário editou uma célula de qtd manualmente,
                          // preserva a edição em vez de descartá-la silenciosamente; a Qtd total
                          // muda, as qtds ficam como estavam, e "Redistribuir por peso" (sempre
                          // visível, abaixo) vira a ação explícita pra quem quiser recalcular.
                          const novoTotal = Math.max(0, Math.trunc(Number(e.target.value)) || 0);
                          const podeAutoRedistribuir = ehDistribuicaoProporcional(produto.variantes, produto.qtd_total);
                          onChange({
                            ...produto,
                            qtd_total: novoTotal,
                            variantes: podeAutoRedistribuir ? redistribuirVariantesPorPeso(produto.variantes, novoTotal) : produto.variantes,
                          });
                        }}
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Valor unitário</Label>
                      <div className="relative flex-1">
                        <MoneyInput
                          data-colab-path={`card:${produto.id}:valor-unit`}
                          className="pl-7"
                          placeholder="ex. 0,00"
                          disabled={temOc}
                          value={valorUnitEfetivo || ""}
                          onChange={(e) => onChange({ ...produto, valor_unitario: Number(e.target.value) || 0 })}
                        />
                        <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">R$</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Desconto (%)</Label>
                      <NumberInput data-colab-path={`card:${produto.id}:desconto`} blankZero placeholder="ex. 0" className="flex-1" disabled={temOc} value={descontoEfetivo} onChange={(e) => onChange({ ...produto, desconto_pct: Math.max(0, Number(e.target.value) || 0) })} />
                    </div>
                    {temOc && (
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        Definido pela OC vinculada
                        <button
                          type="button"
                          className="inline-flex items-center gap-0.5 text-primary hover:underline"
                          onClick={() => navigate({ to: "/entrada-saida/oc-p-acabado", search: { oc: produto.oc!.id } as any })}
                        >
                          {produto.oc!.numero ?? "abrir OC"} <ExternalLink className="h-3 w-3" />
                        </button>
                        — edite por lá.
                      </p>
                    )}
                  </div>

                  {!acessorio && (
                    <TamanhoEmToggle
                      value={tipoTamanho}
                      onChange={(v) => onChange({ ...produto, tamanho_tipo: v })}
                      disabled={travaIntegracao.has("tamanho_tipo")}
                      motivoDesabilitado={travaIntegracao.has("tamanho_tipo") ? TEXTO_SKU_TRAVADO : undefined}
                      colabPath={`card:${produto.id}:tamanho_tipo`}
                    />
                  )}
                  {!acessorio && avisarSkuTamanho && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      SKUs já gerados não mudam — use Regerar no Planejamento.
                    </p>
                  )}
                  {!acessorio && (
                    <div className="space-y-1.5">
                      <Label className="text-sm">Proporção de grade (peso)</Label>
                      {/* Densidade espelhada de GradeSection.tsx (Plan. Tecido) — célula 30px,
                          label 8px ABAIXO do campo, sem tabela larga (item 2 do refino). Tarefa 5:
                          `tamanhosGrade` filtra pelo lado escolhido em "Tamanho em" (par sempre
                          entra; solto só do lado certo; com valor no lado errado fica esmaecido,
                          nunca some — `tamanhosVisiveis`, `@/lib/tamanho-exibicao`). */}
                      <div className="flex flex-wrap gap-1">
                        {tamanhosGrade.map(({ chave: t, rotulo, esmaecido }) => {
                          const peso = produto.grade_proporcao[t] ?? 0;
                          return (
                            <div key={t} className={`flex w-[30px] max-md:w-11 flex-col items-center overflow-hidden rounded border bg-background ${esmaecido ? "opacity-50" : ""} ${peso > 0 ? "border-amber-300 dark:border-amber-500/40" : ""}`}>
                              <NumberInput
                                data-colab-path={`card:${produto.id}:grade-prop:${t}`}
                                integer
                                blankZero
                                placeholder="0"
                                className="h-6 w-full rounded-none border-0 bg-transparent px-0 text-center text-xs shadow-none focus-visible:ring-0 max-md:h-9 max-md:text-base"
                                value={peso}
                                disabled={lacrado || gradeOc}
                                title={motivoGrade}
                                onChange={(e) => setPeso(t, Math.max(0, Math.trunc(Number(e.target.value)) || 0))}
                              />
                              <span className="pb-0.5 text-[8px] uppercase tracking-tight text-muted-foreground">{rotulo}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1">
                        <Label className="text-sm">Variantes (cor)</Label>
                        {/* Integração (F4) — Fix round 1 (I-3): "variantes" trava SEMPRE (SEMPRE_TRAVADO em
                            trava.ts) — o gatilho fn_integracao_trava_variantes compara o conjunto DISTINCT de
                            cores contra o congelado na marcação; mudar/add/remover cor derruba com 42501 o Salvar do
                            produto INTEIRO. Qtd/peso ficam livres (D11: a trava só olha o conjunto de cores). */}
                        {travaIntegracao.has("variantes") && (
                          <InfoHover ariaLabel="Por que as cores estão travadas">
                            Cores travadas pela Integração — só o super admin desfaz.
                          </InfoHover>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={lacrado || gradeOc} title={motivoGrade} onClick={redistribuir}><RefreshCw className="mr-1 h-3.5 w-3.5" /> Redistribuir por peso</Button>
                        <Button type="button" variant="outline" size="sm" disabled={travaIntegracao.has("variantes") || gradeOc} title={gradeOc ? textoGradeOc ?? undefined : undefined} onClick={addVariante}><Plus className="mr-1 h-3.5 w-3.5" /> Adicionar variante</Button>
                      </div>
                    </div>
                    {/* Review R1: agora que a Qtd total pode deixar de bater com a soma das
                        variantes (edição manual preservada, não redistribui sozinho), avisa
                        em vez de deixar a discrepância muda até o Salvar/Fazer pedido rejeitar. */}
                    {!variantesBatemComTotal(produto) && (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        Σ variantes ({somaPecas(produto)}) ≠ Qtd total ({produto.qtd_total}){lacrado ? ". Produto lacrado: reabra o lacrado para acertar a grade." : gradeOc ? `. ${textoGradeOc}` : ' — use "Redistribuir por peso" ou ajuste manualmente.'}
                      </p>
                    )}
                    {produto.variantes.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Nenhuma variante ainda.</p>
                    ) : (
                      <div className="space-y-2">
                        {produto.variantes.map((v) => (
                          <div key={v.ordem} className="flex flex-wrap items-center gap-2 rounded-md border p-2 max-md:flex-col max-md:items-start">
                            <span className="w-6 shrink-0 text-center text-xs tabular-nums text-muted-foreground max-md:hidden">{v.ordem}</span>
                            <Select value={v.cor_id ?? ""} disabled={travaIntegracao.has("variantes") || gradeOc || (lacrado && !variantePodeSairNoLacrado(v))} onValueChange={(cid) => setVariante(v.ordem, { cor_id: cid || null, cor_apelido_id: null })}>
                              <SelectTrigger data-colab-path={`card:${produto.id}:var-cor:${v.ordem}`} className="w-40 max-md:w-full"><SelectValue placeholder="Cor base" /></SelectTrigger>
                              <SelectContent>{cores.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
                            </Select>
                            <Select value={v.cor_apelido_id ?? ""} disabled={travaIntegracao.has("variantes") || gradeOc || (lacrado && !variantePodeSairNoLacrado(v))} onValueChange={(aid) => setVariante(v.ordem, { cor_apelido_id: aid || null })}>
                              <SelectTrigger data-colab-path={`card:${produto.id}:var-apelido:${v.ordem}`} className="w-40 max-md:w-full"><SelectValue placeholder="Cor apelido" /></SelectTrigger>
                              <SelectContent>{coresApelido.filter((a) => !v.cor_id || a.cor_base_id === v.cor_id).map((a) => <SelectItem key={a.id} value={a.id}>{a.nome}</SelectItem>)}</SelectContent>
                            </Select>
                            <VarianteSwatch nome={corNome(v.cor_id) ?? undefined} label={varianteLabel({ cor: corNome(v.cor_id), apelido: apelidoNome(v.cor_apelido_id) })} className="max-md:w-full" />
                            <div className="ml-auto flex items-center gap-2 max-md:ml-0 max-md:w-full">
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-muted-foreground">peso</span>
                                <NumberInput data-colab-path={`card:${produto.id}:var-peso:${v.ordem}`} integer className="h-8 w-16 text-center" disabled={gradeOc} title={textoGradeOc ?? undefined} value={v.peso} onChange={(e) => setVariante(v.ordem, { peso: Math.max(0, Number(e.target.value) || 0) })} />
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-muted-foreground">qtd</span>
                                <NumberInput data-colab-path={`card:${produto.id}:var-qtd:${v.ordem}`} integer className="h-8 w-20 text-center" disabled={lacrado || gradeOc} title={motivoGrade} value={v.qtd} onChange={(e) => setVariante(v.ordem, { qtd: Math.max(0, Math.trunc(Number(e.target.value)) || 0) })} />
                              </div>
                              <Button type="button" size="iconSm" variant="ghost" className="ml-auto text-muted-foreground hover:text-destructive" disabled={travaIntegracao.has("variantes") || gradeOc || (lacrado && !variantePodeSairNoLacrado(v))} title={lacrado && !variantePodeSairNoLacrado(v) ? "Esta cor tem quantidade lacrada. Para tirar a cor, reabra o lacrado." : textoGradeOc ?? undefined} onClick={() => removeVariante(v.ordem)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <InfoStrip itens={[
                    { label: "Bruto", valor: fmtMoney(bruto) },
                    { label: "Total c/ desconto", valor: fmtMoney(totalDesc) },
                    { label: "V. unit. real", valor: fmtMoney(unitReal), hi: true },
                    { label: "Σ peso", valor: somaPeso },
                  ]} />

                  {/* "Distribuir por loja" (T3) — gated pelo módulo `distribuicao`. `<span role="button">`
                      (não <button> nativo) pelo MESMO padrão do ModelCard do Plan. Tecido: escapa de um
                      fieldset ancestral (disabled=readOnly) sem herdar o disabled, e deixa o `title`
                      aparecer no hover mesmo quando o próprio gatilho está "desabilitado" (handler barra o
                      clique/tecla). Visual via `buttonVariants` (mesma altura dos botões vizinhos). */}
                  {distribuicaoLigada && (
                    <div
                      role="button"
                      tabIndex={0}
                      aria-disabled={!distHabilitado}
                      onClick={() => { if (distHabilitado) setDistOpen(true); }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (distHabilitado) setDistOpen(true); }
                      }}
                      title={distMotivoDesabilitado ?? undefined}
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-1 text-[11px]", !distHabilitado && "cursor-not-allowed text-muted-foreground hover:!bg-transparent hover:!text-muted-foreground")}
                    >
                      <Store className="h-4 w-4" />Distribuir por loja
                    </div>
                  )}
                </div>
              </AccordionContent>
            </AccordionItem>

            {/* ── 2 · Preço — markups digitáveis, preços DERIVADOS (item 3 do refino) ── */}
            <AccordionItem value="preco">
              <AccordionTrigger className="text-xs font-semibold">
                <span className="flex flex-1 items-center justify-between pr-2">
                  <span>2 · Preço</span>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium normal-case text-muted-foreground">
                    {produto.modelo_id
                      ? `Varejo ${veVarejo ? brlOuTraco(pillVarejo) : "—"} · Atacado ${veAtacado ? brlOuTraco(pillAtacado) : "—"} · custo/pç ${fmtMoney(base)}`
                      : "sem espelho — crie o card"}
                  </span>
                </span>
              </AccordionTrigger>
              <AccordionContent>
                {produto.modelo_id ? (
                  <div className="space-y-3">
                    <InfoStrip itens={[
                      { label: "V. unit. real", valor: fmtMoney(unitReal) },
                      { label: "Σ insumos", valor: fmtMoney(produto.insumos_total) },
                      { label: "Custo total da peça", hint: "(v. unit. real + insumos)", valor: fmtMoney(base), hi: true },
                      { label: "Markup da linha", valor: markupLinha != null ? `${fmtNum(markupLinha)}×` : "—" },
                    ]} />
                    <div className="grid grid-cols-2 gap-3 rounded-md border p-3">
                      <div className="space-y-1">
                        <Label className="text-sm">Markup atacado</Label>
                        {!veAtacado ? <p className="flex h-9 items-center text-sm text-muted-foreground">—</p> : (<>
                        <div className="relative">
                          {/* value = markup EFETIVO (gravado OU derivado do preço fixo). RASCUNHO: grava no SALVAR da tela
                              (camada intermediária, P-393) — nada de RPC no blur. Markup digitado LIMPA o preço fixo do canal
                              ("última edição manda", D14/R1); vazio/zero só limpa o markup. Molde: ProdutoImportadoCard. */}
                          <NumberInput
                            data-colab-path={`card:${produto.id}:markup-atac`}
                            blankZero
                            placeholder="ex. 2,50"
                            className="pr-6"
                            value={markupAtacadoExib ?? 0}
                            disabled={!editaAtacado}
                            onChange={(e) => onChange({
                              ...produto,
                              ...(Number(e.target.value) > 0 ? { markup_atacado: Number(e.target.value), preco_atacado_fixo: null } : { markup_atacado: null }),
                            })}
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">×</span>
                        </div>
                        {markupLinha != null && <p className="text-[10px] text-muted-foreground">sugestão da linha: {fmtNum(markupLinha)}×</p>}
                        </>)}
                      </div>
                      <div className="space-y-1">
                        <Label className="text-sm">Markup varejo</Label>
                        {!veVarejo ? <p className="flex h-9 items-center text-sm text-muted-foreground">—</p> : (<>
                        <div className="relative">
                          <NumberInput
                            data-colab-path={`card:${produto.id}:markup-var`}
                            disabled={travaIntegracao.has("preco_venda") || !editaVarejo}
                            blankZero
                            placeholder="ex. 2,50"
                            className="pr-6"
                            value={markupVarejoExib ?? 0}
                            onChange={(e) => onChange({
                              ...produto,
                              ...(Number(e.target.value) > 0 ? { markup_varejo: Number(e.target.value), preco_varejo_fixo: null } : { markup_varejo: null }),
                            })}
                          />
                          <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">×</span>
                        </div>
                        {markupLinha != null && <p className="text-[10px] text-muted-foreground">sugestão da linha: {fmtNum(markupLinha)}×</p>}
                        </>)}
                      </div>
                      {/* Preços EDITÁVEIS = preço FIXO EXATO (set/2026, espelha o Planejamento; sem derivar do markup
                          arredondado — fim do "298"→"297,84"). RASCUNHO: digitar grava o fixo no draft e LIMPA o markup do
                          canal; o SALVAR da tela persiste (`salvar_precos_fixo_produto_acabado`, após o `salvar_produto_acabado`
                          do lote, ver ProdutoAcabadoSheet). Funciona com base 0. fixedDecimals p/ sempre 2 casas. */}
                      <div className="col-span-2 grid grid-cols-2 gap-3 border-t pt-3">
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Preço atacado</Label>
                          {!veAtacado ? <p className="flex h-9 items-center text-sm text-muted-foreground">—</p> : (
                          <MoneyInput
                            fixedDecimals
                            value={precoAtacadoLive ?? ""}
                            placeholder="ex. 0,00"
                            disabled={!editaAtacado}
                            onChange={(e) => onChange({
                              ...produto,
                              ...(Number(e.target.value) > 0 ? { preco_atacado_fixo: Number(e.target.value), markup_atacado: null } : { preco_atacado_fixo: null }),
                            })}
                          />
                          )}
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">Preço varejo</Label>
                          {!veVarejo ? <p className="flex h-9 items-center text-sm text-muted-foreground">—</p> : (
                          <MoneyInput
                            fixedDecimals
                            value={precoVarejoLive ?? ""}
                            placeholder="ex. 0,00"
                            disabled={travaIntegracao.has("preco_venda") || !editaVarejo}
                            onChange={(e) => onChange({
                              ...produto,
                              ...(Number(e.target.value) > 0 ? { preco_varejo_fixo: Number(e.target.value), markup_varejo: null } : { preco_varejo_fixo: null }),
                            })}
                          />
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">Preço e markup aparecem quando este produto tiver um card no Planejamento — crie o card no menu ⋯.</p>
                )}
              </AccordionContent>
            </AccordionItem>

            {/* ── Mão de obra — mesma fonte do card do Planejamento (modelo_servico_mo). Só quando
                   há espelho (modelo_id) e o usuário pode ver custos ou aprovar. ── */}
            {produto.modelo_id && (podeVerCustosMO || podeAprovarMO) && (
              <AccordionItem value="maoobra">
                <AccordionTrigger className="text-xs font-semibold">Mão de obra</AccordionTrigger>
                <AccordionContent className="space-y-2">
                  <MaoObraCardMini
                    linhas={mo.linhas}
                    categorias={mo.catsServico}
                    podeVerCustos={podeVerCustosMO}
                    podeAprovar={podeAprovarMO}
                    onChangeLinhas={mo.setLinhas}
                    onAprovar={(linhaId) => mo.aprovar.mutate({ linhaId, aprovado: true })}
                    onReprovar={(linhaId, motivo) => mo.aprovar.mutate({ linhaId, aprovado: false, motivo })}
                    pendingLinhaId={mo.aprovar.isPending ? mo.aprovar.variables?.linhaId : undefined}
                    linhasPersistidas={mo.linhasPersistidas}
                    linhasBase={mo.linhasBase}
                    podeEditarValor={podeEditarMO}
                  />
                  {podeEditarMO && mo.dirty && (
                    <div className="flex justify-end">
                      <Button type="button" size="sm" disabled={mo.salvar.isPending} onClick={() => mo.salvar.mutate()}>
                        {mo.salvar.isPending ? "Salvando…" : "Salvar mão de obra"}
                      </Button>
                    </div>
                  )}
                </AccordionContent>
              </AccordionItem>
            )}

            {/* ── 3 · OC vinculada ──────────────────────────────────── */}
            <AccordionItem value="oc">
              <AccordionTrigger className="text-xs font-semibold">3 · OC vinculada</AccordionTrigger>
              <AccordionContent>
                {/* [urg R13 T6] seção 3 do mockup aprovado: status/pedida/recebida DO ITEM, "divide a OC com N", identidade travada,
                    vincular (só encomendadas do mesmo fornecedor) e desvincular (só OC de 1 produto). */}
                <OcVinculadaSecao
                  familia="acabado"
                  produto={{ id: produto.id, empresaId: produto.empresa_id }}
                  oc={produto.oc}
                  podeVerValor={podeVerCustosMO}
                  conflitoPendente={conflitoPendente}
                  lacre={produto.modeloLacre}
                  dirty={dirty}
                  onFazerPedido={onFazerPedido}
                  onVinculada={(oc) => onOcVinculada(oc)}
                />
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </div>
      )}

      {/* Excluir produto */}
      <AlertDialog open={confirmExcluir} onOpenChange={setConfirmExcluir}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir produto?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                {produto.oc ? (
                  // Item já recebido (999808): não existe "desvincular" para ele, então o diálogo não manda desvincular; diz que o produto tem grade real e não se exclui. Sem botão Excluir nos 2 casos.
                  itemDaOcRecebido(produto.oc)
                    ? <p data-testid="excluir-produto-recebido">{TEXTO_PRODUTO_COM_GRADE_REAL}</p>
                    : <p>Este produto tem a OC {produto.oc.numero ?? ""} vinculada — desvincule antes (aba "3 · OC vinculada" → Desvincular OC; numa OC com vários produtos, abra a OC para tirar o produto) para poder excluir.</p>
                ) : (
                  <>
                    <p>Esta ação não pode ser desfeita. O produto e suas variantes serão removidos.</p>
                    {produto.modelo_id && (
                      <p className="font-medium text-amber-700 dark:text-amber-400">
                        O card no Planejamento ({produto.ref ?? "sem REF"}) NÃO é apagado — ele continua existindo, agora como um modelo independente (sem vínculo com este produto de revenda).
                      </p>
                    )}
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            {!produto.oc && (
              <AlertDialogAction variant="destructive" onClick={() => excluirMut.mutate()}>
                Excluir
              </AlertDialogAction>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Limpar card (#4c) — zera o rascunho, mantém o card vazio na lista */}
      <AlertDialog open={confirmLimpar} onOpenChange={setConfirmLimpar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Limpar card?</AlertDialogTitle>
            <AlertDialogDescription>
              Os campos deste rascunho (nome, categoria, variantes, valores…) serão zerados. O card
              continua na lista, vazio, na mesma posição — a REF é preservada. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => limparMut.mutate()}>
              Limpar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Distribuir por loja (T3) — montado só aberto ({distOpen && …}) p/ nascer limpo. Só-leitura quando
          o CAD foi enviado à Explosão. Sem colab de presença neste card (presentes=[]). */}
      {distOpen && (
        <DistribuirPorLojaDialog
          fonte={montarFonteDist()}
          readOnly={dist.enviadoExplosao || lacrado}
          motivoSoLeitura={dist.enviadoExplosao ? "Enviado à Explosão — só leitura (ver e imprimir)." : textoLacre ?? "Só leitura (ver e imprimir)."}
          presentes={[]}
          onSalvar={aplicarDistribuicao}
          onClose={() => setDistOpen(false)}
        />
      )}
    </div>
  );
}
