import { useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronRight, Eraser, ExternalLink, ImagePlus, Loader2, Lock, MoreHorizontal, Paperclip, Plus, Store, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { uploadToBucket } from "@/lib/storage-tenant";
import { useSignedUrl } from "@/hooks/useSignedUrl";
import { useFotoUrl } from "@/hooks/useFotoUrl";
import { fontesDeProduto } from "@/lib/foto-principal";
import { TEXTO_ITEM_RECEBIDO_PRODUTO, TEXTO_PRODUTO_COM_GRADE_REAL, mensagemErro } from "@/lib/erro-mensagem";
import { proximaOrdemVariante } from "@/components/produto-acabado/shared";
import { CategoriaTecidoField } from "@/components/produto-acabado/CategoriaTecidoField";
import { ehGrupoAcessorio } from "@/lib/produto-acabado";
import { textoGradeLacrada } from "@/lib/lacrado";
import { desfazerGradeCompradaLacrada, variantePodeSairNoLacrado } from "@/lib/lacrado-telas";
import { motivoExcluirTravado, TEXTO_SO_LEITURA } from "@/lib/lacrado-excluir";
import { donoDoProduto, gradeTravadaPelaOc, manterGradeDoProduto, ocDifereDoProduto, planejadaXRealPorCor, textoGradeTravada } from "@/lib/grade-comprado-produto";
import { useCustoFechadoModelo } from "@/hooks/useCustoFechadoModelo";
import { GradeCompradoAvisos } from "@/components/shared/GradeCompradoAvisos";
import { useReadOnly } from "@/components/RequirePermission";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/shared/NumberInput";
import { InfoStrip } from "@/components/shared/InfoStrip";
import { OcChipProduto, OcVinculadaSecao } from "@/components/shared/OcVinculadaProduto";
import { itemDaOcRecebido } from "@/lib/oc-produto-vinculo";
import { ImagePreview } from "@/components/shared/ImagePreview";
import { DateField } from "@/components/shared/DateField";
import { FornecedorSelect, type EmpresaFornecedor } from "@/components/shared/FornecedorSelect";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { useAuth } from "@/hooks/useAuth";
import { useMaoObraModelo } from "@/hooks/useMaoObraModelo";
import { MaoObraCardMini } from "@/components/planejamento/MaoObraCardMini";
import { podeEditarValorMO, podeVerCustosServidor } from "@/lib/mao-obra";
import { podeVerPrecoVarejo, podeVerPrecoAtacado, podeEditarPrecoVarejo, podeEditarPrecoAtacado } from "@/lib/preco-permissao";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { varianteLabel } from "@/lib/variante";
import { VarianteSwatch } from "@/components/shared/VarianteSwatch";
import { MOEDAS, cadeiaMarkup, fmtMoeda, m1ParaM2, simboloMoeda } from "@/lib/moeda";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { SeloIntegracao } from "@/components/integracao/SeloIntegracao";
import { MoverEtapaMenu } from "@/components/shared/MoverEtapaMenu";
import { ProdutoLinhaStatusBloco, useLinhasOpts } from "@/components/shared/ProdutoLinhaStatusBloco";
import { useSeloMoverLote } from "@/hooks/useSeloMover";
import { modeloKanbanDoEmbed } from "@/lib/kanban-card-selo";
import { lerKanbanAutoConfig } from "@/lib/kanban-auto";
import type { KanbanDoCard } from "@/components/produto-acabado/ProdutoCard";
import { useIntegracaoEstado } from "@/hooks/useIntegracaoEstado";
import { colunasTravadas, textoExcluirTravado, TEXTO_SKU_TRAVADO } from "@/lib/integracao/trava";
import { InfoHover } from "@/components/shared/InfoHover";
import type { Opt, CatOpt, SubOpt, CorApelidoOpt } from "@/components/produto-acabado/shared";
import {
  custoDoDraft, qtdTotalDeVariantes, recalcVariantesPorPeso, somaPercentualPorBase,
  markupVarejoExibido, markupAtacadoExibido, novaEtapaImportado, etapasComCotacaoRef, etapaSemCotacao, patchTrocaBase,
  type ProdutoImportadoDraft, type VarianteImportadoDraft, type EtapaImportadoDraft,
} from "./shared";
import { TamanhoEmToggle } from "@/components/shared/TamanhoEmToggle";
import { tipoEfetivo, tamanhosVisiveis } from "@/lib/tamanho-exibicao";
import { useTenantModules } from "@/hooks/useTenantModules";
import { onClickSemSelecao, onKeyToggle } from "@/lib/selecao-texto";
import { DistribuirPorLojaDialog, type FonteDistribuicao, type ResultadoDistribuicao } from "@/components/plan-tecido/DistribuirPorLojaDialog";
import { type CorDist } from "@/components/plan-tecido/DistribuicaoTabelas";
import {
  temDistribuicao, totaisDaDistribuicao, resolverGradeDistribuicaoComprado, motivoDesabilitarDistribuir, tipoDoProduto, type Distribuicao,
} from "@/lib/distribuicao-produto";
import { useDistribuicaoComprado } from "@/components/shared/useDistribuicaoComprado";

const OUTRA_MOEDA = "__outra__";
const DIRETA = "__direta__";

/** Select de moeda: lista fixa (MOEDAS) + "Adicionar moeda…" (código livre) — e, opcionalmente,
 *  a opção "Direta (sem M2)" para a moeda intermediária. Uma moeda livre já escolhida entra como
 *  opção própria no dropdown (o Select consegue exibi-la); "Adicionar moeda…" abre um input de
 *  código ao lado para digitar/trocar. */
function MoedaSelect({ value, onChange, permitirDireta, dataColabPath }: { value: string | null; onChange: (v: string | null) => void; permitirDireta?: boolean; dataColabPath?: string }) {
  const ehDireta = permitirDireta && value === null;
  const naLista = value != null && value !== "" && MOEDAS.some((m) => m.code === value);
  const ehLivre = value != null && value !== "" && !naLista; // moeda livre já com código
  const [adicionando, setAdicionando] = useState(false);
  // O valor selecionado no Select: direta / código livre existente / código fixo / (adicionando).
  const selectValue = adicionando ? OUTRA_MOEDA : ehDireta ? DIRETA : (value ?? "");
  return (
    <div className="flex items-center gap-2">
      <Select
        value={selectValue}
        onValueChange={(v) => {
          if (v === DIRETA) { setAdicionando(false); onChange(null); }
          else if (v === OUTRA_MOEDA) { setAdicionando(true); onChange(""); }
          else { setAdicionando(false); onChange(v); }
        }}
      >
        <SelectTrigger className={adicionando ? "w-32" : "w-full"} data-colab-path={dataColabPath}><SelectValue placeholder="Moeda" /></SelectTrigger>
        <SelectContent>
          {permitirDireta && <SelectItem value={DIRETA}>Direta (sem M2)</SelectItem>}
          {MOEDAS.map((m) => <SelectItem key={m.code} value={m.code}>{m.nome} ({m.code})</SelectItem>)}
          {/* moeda livre já escolhida aparece como opção selecionável (senão o Select fica em branco) */}
          {ehLivre && <SelectItem value={value!}>{value} (outra)</SelectItem>}
          <SelectItem value={OUTRA_MOEDA}>Adicionar moeda…</SelectItem>
        </SelectContent>
      </Select>
      {adicionando && (
        <Input
          autoFocus
          className="w-24"
          placeholder="Código"
          maxLength={6}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
          onBlur={() => { if (value) setAdicionando(false); }}
          title="Código da moeda (ex.: JPY, MXN) — Enter/sair para confirmar"
        />
      )}
    </div>
  );
}

// F4a T4 — referências ESTÁVEIS: sem `kanban` (uso sem Sheet) o hook roda com estes vazios, e um card sem condição
// própria usa `COND_VAZIA` — nunca um `{}` novo a cada render (invalidaria os memos do hook). Espelha `ProdutoCard` (PA).
const KANBAN_SEM_TELA: KanbanDoCard = { cfg: lerKanbanAutoConfig(null), condMap: {}, prontas: false, carregando: false };
const COND_VAZIA: Record<string, boolean> = {};

export function ProdutoImportadoCard({
  draft,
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
  onExcluir,
  onLimpar,
  onSalvarProduto,
  conflitoPendente,
  onFazerPedido,
  ordensVariantesServidor,
  dirty,
  kanban,
}: {
  draft: ProdutoImportadoDraft;
  onChange: (patch: Partial<ProdutoImportadoDraft>) => void;
  open: boolean;
  onToggleOpen: () => void;
  /** Seleção múltipla (barra de seleção do Sheet) — opcional; sem `onToggleSelect` não renderiza o checkbox. */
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
  onExcluir: () => void;
  /** Limpar card (#4c): zera o rascunho mantendo o card vazio. O Sheet decide local vs RPC. */
  onLimpar?: () => void;
  /** Save de UM produto (RPC `salvar_produto_importado`), reusado do `ProdutoImportadoSheet` —
   *  "Fazer pedido" chama isto ANTES de gerar a OC, pra nunca criar um pedido em cima de um
   *  rascunho ainda não persistido (espelha `ProdutoCard.onSalvarProduto`, revenda). Opcional:
   *  ausente (usos futuros deste card sem fluxo de OC) esconde o botão "Fazer pedido". */
  onSalvarProduto?: (p: ProdutoImportadoDraft) => Promise<string>;
  /** Colab (Fase 3, set/2026): TRUE quando há conflito de merge pendente em QUALQUER produto do
   *  canvas (não só este card) — barra "Fazer pedido" (chama `onSalvarProduto` por baixo, mesma
   *  classe de risco do Salvar em lote). Espelha `ProdutoCard.conflitoPendente` (revenda).
   *  Opcional/retrocompatível — ausente = nunca bloqueia. */
  conflitoPendente?: boolean;
  /** "Fazer pedido deste produto" — o Sheet abre o assistente (`PedidoOcLoteWizard`) com 1 produto (P-363, [urg R13 T6]).
   *  Ausente (usos futuros deste card sem fluxo de OC) esconde o bloco "OC vinculada". */
  onFazerPedido?: () => void;
  /** sku #22 (L8) — ordens das variantes GRAVADAS (última leitura do servidor, `baseServidorRef` do Sheet): a variante
   *  nova nunca reusa a ordem de uma apagada nesta edição (senão herdaria a grade dela). Ausente = só o rascunho. */
  ordensVariantesServidor?: readonly number[];
  /** F4a T4 — este produto tem edição não salva (`chaveDirty` ≠ baseline): o "Mover para…" avisa que mover vai por RPC,
   *  FORA do Salvar. Opcional — ausente = sem aviso. */
  dirty?: boolean;
  /** F4a T4 — config/condições do kanban em lote (do Sheet). Ausente = sem selo (retrocompatível). */
  kanban?: KanbanDoCard;
}) {
  const navigate = useNavigate();
  // LACRADO (dez/2026): o produto fechado trava SÓ a grade — Quantidade total, proporção (peso por tamanho), peso e qtd de cada cor (o rateio por peso mexeria na qtd) e distribuição por loja, e tirar/trocar a cor
  // que tem qtd. Fornecedor, moeda, preço, composição etc. seguem livres. `onChange` abaixo é a rede de segurança do funil único: o que mexeu na grade volta ao que o card tinha.
  const lacre = draft.modeloLacre;
  const lacrado = lacre?.lacrado === true;
  const textoLacre = lacrado ? textoGradeLacrada({ porNome: lacre?.porNome ?? null }) : null;
  // E2 (grade em mão dupla): quem manda na grade. Com OC (encomendada) manda a OC; recebido existe a grade real — nos 2 casos a grade planejada deste produto fica SÓ LEITURA (quantidade total, proporção, cores, peso e
  // quantidade por cor: tudo o que o servidor confere ao Salvar; o rateio por peso também não roda). Nome, preço, foto e distribuição por loja seguem livres. O custo fechado só decide o aviso "OC diferente".
  // `custoFechado` só passa adiante (nunca muda o estado): por isso `gradeOc`/`ocDifere` saem ANTES da leitura, e ela só roda com o card ABERTO e a OC diferente do produto (nos outros casos a resposta nunca é lida — sem N consultas na lista).
  const gradeOc = gradeTravadaPelaOc(donoDoProduto(draft.oc));
  const ocDifere = gradeOc && ocDifereDoProduto(draft.oc, draft);
  const custoFechadoQ = useCustoFechadoModelo(draft.modelo_id, open && ocDifere);
  const dono = donoDoProduto(draft.oc, custoFechadoQ.data === true);
  const textoGradeOc = textoGradeTravada(dono);
  const motivoGrade = textoLacre ?? textoGradeOc ?? undefined; // precedência: Lacrado > grade real > OC
  const onChange = (proposto: Partial<ProdutoImportadoDraft>) => {
    let patch = proposto;
    let avisou = false; // o texto de `motivoGrade` (Lacrado > grade real > OC) sai uma vez só por mudança
    if (gradeOc) {
      const g = manterGradeDoProduto({ ...draft, ...patch }, draft);
      if (g.mudou) { toast.warning(motivoGrade ?? ""); avisou = true; patch = { ...patch, grade_proporcao: g.draft.grade_proporcao, qtd_total: g.draft.qtd_total, variantes: g.draft.variantes }; }
    }
    if (lacrado) {
      const g = desfazerGradeCompradaLacrada({ ...draft, ...patch }, draft);
      if (g.mudou) {
        if (!avisou) toast.warning(textoLacre ?? "");
        onChangeProduto({ ...patch, grade_proporcao: g.draft.grade_proporcao, qtd_total: g.draft.qtd_total, variantes: g.draft.variantes });
        return;
      }
    }
    onChangeProduto(patch);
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
  // mostra "—"; o bloco de preço e o Valor final (custo) NUNCA somem por isso. EDITAR: atacado = `criacao_planejamento:preco_atacado`; varejo =
  // `criacao_planejamento:preco_venda`. A trava da Integração segue SÓ no varejo (atacado livre, D34/R8).
  const veVarejo = podeVerPrecoVarejo(canView);
  const veAtacado = podeVerPrecoAtacado(canView);
  const editaVarejo = podeEditarPrecoVarejo(canEdit);
  const editaAtacado = podeEditarPrecoAtacado(canEdit);
  const mo = useMaoObraModelo(draft.modelo_id, podeVerCustosMO);
  // F4a T4 — selo da etapa do kanban + "Mover para…" (só-leitura do espelho; mover vai por RPC, FORA do Salvar).
  // `modeloKanbanDoEmbed` memoizado nos 4 primitivos: referência estável entre renders → os memos do `useSeloMoverLote`
  // (selo/opções) não recalculam à toa.
  const kn = kanban ?? KANBAN_SEM_TELA;
  // Paridade PA/PI (Task 6): opções do seletor de Linha (só aparece com card).
  const { data: linhasOpts = [] } = useLinhasOpts();
  const modeloKanban = useMemo(
    () => modeloKanbanDoEmbed({
      origem: draft.modeloOrigem,
      status_desenvolvimento: draft.modeloStatusDev,
      ordem_criacao_enviada: draft.modeloOrdemEnviada,
      lancado: draft.modeloLancado,
    }),
    [draft.modeloOrigem, draft.modeloStatusDev, draft.modeloOrdemEnviada, draft.modeloLancado],
  );
  const seloMover = useSeloMoverLote({
    modeloId: draft.modelo_id ?? null,
    modelo: modeloKanban,
    cfg: kn.cfg,
    cond: (draft.modelo_id ? kn.condMap[draft.modelo_id] : undefined) ?? COND_VAZIA,
    prontas: kn.prontas,
    tenantId: kn.tenantId,
  });
  const [confirmExcluir, setConfirmExcluir] = useState(false);
  const [confirmLimpar, setConfirmLimpar] = useState(false);
  // Accordion CONTROLADO (state próprio) — com `defaultValue` (uncontrolled) a seção fechava
  // ao editar um campo (re-render do card resetava o estado interno do Radix). Controlar aqui
  // fixa quais seções estão abertas independentemente de re-renders do draft.
  // Começa com TODAS fechadas: o card aberto mostra só os 7 títulos (compacto, tamanho de bloco),
  // e o usuário abre a seção que quer — senão o card fica gigante com as 7 seções empilhadas.
  const [secoesAbertas, setSecoesAbertas] = useState<string[]>([]);
  // Foto do produto = FOTO DO MODELO (set/2026): sobe no bucket "modelos" (prefixo fotos_modelo) e
  // vira a capa de `modelos.fotos_modelo` do espelho via trigger `_sync_foto_modelo_do_produto`
  // (migração 20260915120000). Aparece no Planejamento sem re-upload. A URL assinada (bucket
  // "modelos") dá o preview; a RPC de salvar persiste foto_url (o trigger propaga).
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const fotoUrl = useSignedUrl(draft.foto_url, "modelos"); // só o preview do campo "Foto" (a própria do produto); a imagem do cabeçalho é `fotoDoCard`
  // A foto do CARD (cabeçalho + thumb da distribuição): a própria do produto vence; sem ela (ou legada), a hierarquia do espelho (modelo > croqui > desenho técnico > referência).
  const fotoDoCard = fontesDeProduto(draft.foto_url, draft.espelhoFoto);
  const { url: fotoDoCardUrl } = useFotoUrl(fotoDoCard);
  const anexarFoto = async (file: File | undefined) => {
    if (!file) return;
    setEnviandoFoto(true);
    try {
      const path = await uploadToBucket("modelos", "fotos_modelo", file);
      onChange({ foto_url: path });
    } catch (e) {
      toast.error(mensagemErro(e, "Falha ao anexar a foto."));
    } finally {
      setEnviandoFoto(false);
    }
  };

  const grupoNome = grupos.find((g) => g.id === draft.grupo_id)?.nome ?? "";
  const acessorio = ehGrupoAcessorio(grupoNome);
  const categoriaNome = categorias.find((c) => c.id === draft.categoria_id)?.nome ?? "";
  const empresaNome = empresas.find((e) => e.id === draft.empresa_id)?.nome_fantasia ?? "";
  const corNome = (id: string | null) => cores.find((c) => c.id === id)?.nome ?? null;
  const apelidoNome = (id: string | null) => coresApelido.find((c) => c.id === id)?.nome ?? null;
  // E2: "Planejada × Real" (grade recebida) e o aviso "OC diferente" (custo fechado), do item da OC que o card já carrega.
  const planejadaXReal = (() => {
    if (dono.estado !== "real") return null;
    const r = planejadaXRealPorCor(draft.oc?.grade_detalhe, draft.variantes.map((v) => v.ordem));
    return { ...r, linhas: r.linhas.map((l, i) => ({ ...l, rotulo: varianteLabel({ cor: corNome(draft.variantes[i].cor_id), apelido: apelidoNome(draft.variantes[i].cor_apelido_id) }) })) };
  })();
  const taxonomia = [grupoNome, categoriaNome].filter(Boolean).join(" › ");

  // Ring de presença colaborativa: cada campo editável do card carrega um `data-colab-path`
  // EXPLÍCITO namespaced pelo id do card — N cards editáveis ao mesmo tempo no canvas, e os
  // rótulos (Label) se repetem entre eles, então o namespace por id é obrigatório p/ o overlay
  // reencontrar o campo certo. Prefixo `card:<id>:` + a chave do campo.
  const cp = (campo: string) => `card:${draft.id ?? "?"}:${campo}`;

  // ── Cálculos AO VIVO — só chamam moeda.ts/shared.ts, nunca reimplementam aritmética aqui. ──
  const resultado = useMemo(() => custoDoDraft(draft), [draft]);
  // Base do markup = custo landed + M.O. (Σ modelo_servico_mo, ao vivo via `mo.total`) — ESPELHA o
  // banco (`_imp_recomputar_precos_modelo` soma a MO em v_custo). Os previews de preço e o caminho
  // inverso usam ESTA base (não só o landed), senão o preview divergiria do que o servidor persiste.
  const baseImp = resultado.unitarioBrl + (mo.total || 0);
  // Integração (F4): REF, Nome, Foto e o VAREJO (valor + markup) travam quando o campo está marcado; atacado LIVRE (D34/R8).
  // O banco recusa (§8); a tela só espelha.
  const estadoIntegracao = useIntegracaoEstado(draft.modelo_id);
  // m6 (final-review): `colunasTravadas` devolve um Set NOVO a cada chamada — sem memo, o
  // `precos` useMemo abaixo (que lista `travaIntegracao` nas deps) recomputa em TODO render,
  // não só quando o estado de integração muda. `estadoIntegracao` já é estável entre renders
  // (mesma referência do cache do TanStack Query até o próximo refetch).
  const travaIntegracao = useMemo(() => colunasTravadas(estadoIntegracao), [estadoIntegracao]);
  const precos = useMemo(() => {
    const c = cadeiaMarkup(baseImp, draft.markup_atacado ?? 0, draft.markup_varejo ?? 0);
    // D14/R1: o preço FIXO manda ("última edição manda" — mesma regra do servidor e do precosDoDraft).
    // M-1 (Fix round 1): com o varejo TRAVADO, a tela mostra o preço CONGELADO (`modeloPrecoVenda`,
    // o que a API de fato lê — B1 freeze), não um preço derivado ao vivo do custo/markup (que pode
    // ter mudado desde a marcação — o disabled do campo já impede editar, mas o VALOR exibido sem
    // isto mentiria sobre o que está integrado).
    const varejo = travaIntegracao.has("preco_venda") ? (draft.modeloPrecoVenda ?? c.varejo) : (draft.preco_varejo_fixo ?? c.varejo);
    return { ...c, atacado: draft.preco_atacado_fixo ?? c.atacado, varejo };
  }, [baseImp, draft.markup_atacado, draft.markup_varejo, draft.preco_atacado_fixo, draft.preco_varejo_fixo, draft.modeloPrecoVenda, travaIntegracao]);
  const valorProdutoM2 = useMemo(() => m1ParaM2(draft.valor_unitario_m1, draft.cotacao_ref), [draft.valor_unitario_m1, draft.cotacao_ref]);
  const valorTranspM2 = (Number(draft.peso_kg) || 0) * (Number(draft.transporte_m2) || 0);
  const moedaM2 = draft.moeda_intermediaria; // null = cadeia direta (mostra na moeda de compra)
  const moedaExibicaoM2 = moedaM2 ?? draft.moeda_compra;
  const somaPercMerc = somaPercentualPorBase(draft.etapas, "mercadoria");
  const somaPercFrete = somaPercentualPorBase(draft.etapas, "frete");

  // ── Pills de resumo (seção FECHADA) — mesmo padrão do Produto Acabado ("2 · Preço"): um
  //    resumo de 1 linha à direita do título quando a seção não está expandida. Sempre
  //    calculados via os helpers já existentes (shared.ts/moeda.ts) — nunca aritmética nova.
  const pillVariantes = draft.variantes.length > 0 ? `${draft.variantes.length} cores · ${draft.qtd_total} pç` : null;
  const pillQuantidade = draft.valor_unitario_m1 > 0 && draft.cotacao_ref > 0 ? `${simboloMoeda(draft.moeda_compra)} ${draft.valor_unitario_m1} ÷ ${draft.cotacao_ref} = ${fmtMoeda(valorProdutoM2, moedaExibicaoM2)}` : null;
  const pillFrete = valorTranspM2 > 0 ? `${fmtMoeda(valorTranspM2, moedaExibicaoM2)}/pç` : null;
  const pillPagamentos = draft.etapas.length > 0 ? draft.etapas.map((e) => `${e.percentual}%`).join(" · ") : null;
  const pillValores = !veVarejo ? "varejo —" : precos.varejo > 0 ? `varejo ${fmtMoeda(precos.varejo, "BRL")}` : null;

  // ── 2 · Grade & proporção ──
  const setPeso = (tam: string, peso: number) => {
    if (gradeOc) return;
    const grade_proporcao = { ...draft.grade_proporcao, [tam]: peso };
    onChange({ grade_proporcao, variantes: recalcVariantesPorPeso({ variantes: draft.variantes, qtd_total: draft.qtd_total }) });
  };
  // "Tamanho em" (Tarefa 6) — tipo EFETIVO de exibição: `draft.tamanho_tipo` já É o valor certo
  // (card com modelo → `draftDeRow` leu de `modelos.tamanho_tipo`; sem card → do próprio produto,
  // P-119 A) — `tipoEfetivo` só cobre o fallback pra Letra (NULL/legado, P-25). `comValor` =
  // tamanhos SOLTOS do lado oposto que já têm peso lançado na Proporção — nunca somem da grade
  // (ficam esmaecidos, ver `tamanhosVisiveis`).
  const tipoTamanho = tipoEfetivo(draft.tamanho_tipo);
  const comValorTamanho = new Set(tamanhos.filter((t) => (draft.grade_proporcao[t] ?? 0) > 0));
  const tamanhosGrade = tamanhosVisiveis(tamanhos, tipoTamanho, comValorTamanho);
  // Aviso âmbar (Tarefa 6): SKU(s) já gerado(s) p/ este card E o valor foi TROCADO nesta edição
  // (rascunho ≠ o lido do servidor) — "Tamanho em" não regera SKU sozinho (Regerar é ação
  // explícita no Planejamento).
  const tamanhoTrocadoNestaEdicao = draft.tamanho_tipo !== draft.tamanho_tipo_base;
  const avisarSkuTamanho = draft.modeloSkusCount > 0 && tamanhoTrocadoNestaEdicao;

  // ── "Distribuir por loja" (T4) ──────────────────────────────────────────
  // Idem ProdutoCard (PA): dialog agnóstico gated pelo módulo `distribuicao`, grade do comprado lida do
  // modelo espelho (`useDistribuicaoComprado`, NÃO o `useGradeComprado` acoplado ao Sheet). Só-leitura
  // quando o CAD foi enviado à Explosão.
  const { isModuleEnabled } = useTenantModules();
  const distribuicaoLigada = isModuleEnabled("distribuicao");
  const [distOpen, setDistOpen] = useState(false);
  const dist = useDistribuicaoComprado({
    modeloId: draft.modelo_id ?? null,
    tamanhoTipo: draft.tamanho_tipo,
    acessorio,
    enabled: distribuicaoLigada && open,
  });
  const temCores = draft.variantes.length > 0;
  // Tamanhos do dialog: os da grade do card quando há; SENÃO derivados da proporção (>0) — a grade é derivável de
  // proporção × qtd, o card (`modelo_id`) NÃO é requisito. `gradeVazia` = sem proporção (Σ=0) e sem grade no card.
  const distGrade = resolverGradeDistribuicaoComprado({
    tamanhosCard: dist.tamanhosGrade, tamanhosCadastro: tamanhos, proporcao: draft.grade_proporcao,
    acessorio, tipo: tipoDoProduto(draft.tamanho_tipo),
  });
  const distMotivoDesabilitado = motivoDesabilitarDistribuir({
    erro: dist.erro, temCores, pronto: dist.pronto, gradeVazia: distGrade.gradeVazia,
  });
  const distHabilitado = distMotivoDesabilitado == null;
  const montarFonteDist = (): FonteDistribuicao => {
    const cores2: CorDist[] = draft.variantes.map((v) => ({
      key: String(v.ordem),
      cor: corNome(v.cor_id) ?? "—",
      apelido: apelidoNome(v.cor_apelido_id),
      swatch: corNome(v.cor_id) ?? null,
      pcCard: dist.pcCardPorOrdem[v.ordem] ?? (Number(v.qtd) || 0),
    }));
    const distInicial: Record<string, Distribuicao> = {};
    const rotulos: Record<string, string> = {};
    for (const v of draft.variantes) {
      const k = String(v.ordem);
      if (v.distribuicao) distInicial[k] = v.distribuicao;
      const c = corNome(v.cor_id) ?? "—";
      const a = apelidoNome(v.cor_apelido_id);
      rotulos[k] = a ? `${c} · ${a}` : c;
    }
    return {
      chave: draft.id ?? "x",
      nome: draft.nome ?? null,
      ref: draft.ref ?? null,
      thumbPath: fotoDoCard,
      tecido1Nome: null,
      cores: cores2,
      distInicial,
      rotulos,
      proporcoes: draft.grade_proporcao,
      tamanhoTipo: draft.tamanho_tipo,
      tamanhosGrade: distGrade.tamanhosGrade,
      // Linha reflexiva (`produtos_importados.linha_id`, espelhada com `modelos.linha_id`) p/ a base-auto;
      // null = sem base-auto (não quebra).
      linhaId: draft.linhaId ?? null,
    };
  };
  const aplicarDistribuicao = ({ distPorCor }: ResultadoDistribuicao) => {
    const variantes = draft.variantes.map((v) => {
      const k = String(v.ordem);
      if (!(k in distPorCor)) return v;
      const d = distPorCor[k];
      // Com OC/recebimento a quantidade da cor (e o total) NÃO muda por aqui — o servidor recusa: grava só a distribuição.
      if (temDistribuicao(d)) {
        const tot = totaisDaDistribuicao(d);
        return gradeOc ? { ...v, distribuicao: d } : { ...v, distribuicao: d, qtd: tot.total, _touched: true };
      }
      if (temDistribuicao(v.distribuicao)) return gradeOc ? { ...v, distribuicao: {} } : { ...v, distribuicao: {}, qtd: 0, _touched: true };
      return v;
    });
    onChange(gradeOc ? { variantes } : { variantes, qtd_total: qtdTotalDeVariantes(variantes) });
    setDistOpen(false);
  };

  // ── 3 · Variantes — BIDIRECIONAL (qtd_total ↔ Σ variantes; peso → rateio automático nas
  //     não-touched; editar a qtd de 1 variante marca _touched e recalcula qtd_total). ──
  const setVariante = (ordem: number, patch: Partial<VarianteImportadoDraft>) => {
    if (gradeOc) return;
    const variantes = draft.variantes.map((v) => (v.ordem === ordem ? { ...v, ...patch } : v));
    if ("qtd" in patch) {
      // Edição manual de qtd: trava esta variante e reajusta o total = Σ variantes.
      onChange({ variantes, qtd_total: qtdTotalDeVariantes(variantes) });
    } else if ("peso" in patch) {
      // Peso mudou: reaplica o rateio nas não-touched, mantendo o total atual.
      onChange({ variantes: recalcVariantesPorPeso({ variantes, qtd_total: draft.qtd_total }) });
    } else {
      onChange({ variantes });
    }
  };
  const addVariante = () => {
    if (gradeOc) return;
    const proximaOrdem = proximaOrdemVariante(draft.variantes, ordensVariantesServidor); // sku #22 (L8)
    const variantes = [...draft.variantes, { ordem: proximaOrdem, cor_id: null, cor_apelido_id: null, peso: 1, qtd: 0, _touched: false }];
    // Lacrado: a cor nova entra com qtd 0 e NÃO refaz o rateio (o rateio mudaria a qtd das cores lacradas).
    onChange({ variantes: lacrado ? variantes : recalcVariantesPorPeso({ variantes, qtd_total: draft.qtd_total }) });
  };
  const removeVariante = (ordem: number) => {
    if (gradeOc) return;
    const variantes = draft.variantes.filter((v) => v.ordem !== ordem);
    // Lacrado: só sai a cor sem qtd, e o rateio não é refeito (mudaria a qtd das cores lacradas).
    onChange({ variantes: lacrado ? variantes : recalcVariantesPorPeso({ variantes, qtd_total: draft.qtd_total }) });
  };
  const setQtdTotal = (novoTotal: number) => {
    if (gradeOc) return;
    // Muda o total → reaplica o rateio nas não-touched (mesma ideia do Produto Acabado: só
    // redistribui o que ainda não foi editado manualmente).
    onChange({ qtd_total: novoTotal, variantes: recalcVariantesPorPeso({ variantes: draft.variantes, qtd_total: novoTotal }) });
  };

  // ── 6 · Pagamentos — etapas (até 5) ──
  const setEtapa = (ordem: number, patch: Partial<EtapaImportadoDraft>) =>
    onChange({ etapas: draft.etapas.map((e) => (e.ordem === ordem ? { ...e, ...patch } : e)) });
  // P-207 A (L8): a etapa nova nasce com a cotação de referência (antes: 0 — a mercadoria não convertia).
  const addEtapa = () => {
    const nova = novaEtapaImportado(draft.etapas, draft.cotacao_ref);
    if (nova) onChange({ etapas: [...draft.etapas, nova] });
  };
  const removeEtapa = (ordem: number) => onChange({ etapas: draft.etapas.filter((e) => e.ordem !== ordem) });

  return (
    // O `id="produto-card-<id>"` mora no WRAPPER do canvas (ProdutoImportadoSheet), igual ao Produto Acabado (R3, T8).
    <div className="relative scroll-mt-3 rounded-lg border bg-card">
      {/* Checkbox de seleção múltipla (barra de seleção do Sheet) — canto sup. esquerdo,
          absoluto (mesmo padrão do ModelCard, Plan. Tecido). Só renderiza com onToggleSelect. */}
      {onToggleSelect && (
        <div className="absolute left-1 top-1 z-10">
          <Checkbox
            checked={selected ?? false}
            onCheckedChange={onToggleSelect}
            className="h-4 w-4 max-md:h-6 max-md:w-6 bg-background/80 shadow-sm"
            onClick={(e) => e.stopPropagation()}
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
        {/* Thumb (hierarquia de foto): a foto PRÓPRIA do produto vence; sem ela, o modelo espelho (`fotoDoCard`; PDF = imagem-irmã). Clicar amplia (zoom via <ImagePreview>, mesmo lightbox das outras telas) sem abrir
            o card — o ImagePreview bloqueia o bubbling do clique pro botão ancestral. */}
        {fotoDoCardUrl ? (
          <ImagePreview src={fotoDoCardUrl} alt={draft.nome || "Produto"} className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/40">
            <img src={fotoDoCardUrl} alt={draft.nome || "Produto"} className="h-full w-full object-cover" />
          </ImagePreview>
        ) : (
          <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/40 text-muted-foreground">
            <ImagePlus className="h-6 w-6" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold leading-tight"><span className="select-text cursor-text">{draft.nome || "Sem nome"}</span></div>
          {estadoIntegracao && <SeloIntegracao estado={estadoIntegracao} className="mt-1" />}
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
            <span className="select-text cursor-text tabular-nums">{draft.ref ?? "REF —"}</span>
            <span>{empresaNome || "sem fornecedor"}</span>
            <span className="tabular-nums">{draft.qtd_total} pç</span>
          </div>
          {open && <div className="mt-0.5 truncate text-[11px] text-muted-foreground">{taxonomia || "sem taxonomia"}</div>}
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
          <PopoverContent align="end" className="w-48 p-1" onClick={(e) => e.stopPropagation()}>
            {/* Limpar card (#4c): zera o rascunho mantendo o card vazio. Só em rascunho (sem card) e sem OC vinculada (`draft.oc`, a mesma guarda do Produto Acabado; a RPC também barra no servidor).
                Item da OC já RECEBIDO: a frase do recebido (nunca manda desvincular, não existe desvincular para ele); encomendado: "Desvincule a OC antes de limpar". */}
            {onLimpar && (
              <PopoverClose asChild>
                <button
                  type="button"
                  disabled={somenteLeitura || !!draft.modelo_id || !!draft.oc}
                  title={somenteLeitura ? TEXTO_SO_LEITURA : draft.modelo_id ? "Este produto já tem card" : draft.oc ? (itemDaOcRecebido(draft.oc) ? TEXTO_ITEM_RECEBIDO_PRODUTO : "Desvincule a OC antes de limpar") : "Zera os campos, mantendo o card vazio"}
                  onClick={() => setConfirmLimpar(true)}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-2.5 text-left text-sm hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Eraser className="h-4 w-4 shrink-0" /> Limpar card
                </button>
              </PopoverClose>
            )}
            <PopoverClose asChild>
              <button
                type="button"
                onClick={() => setConfirmExcluir(true)}
                disabled={!!estadoIntegracao || lacrado || somenteLeitura}
                title={motivoExcluirTravado({ integracao: estadoIntegracao ? textoExcluirTravado(estadoIntegracao.estado) : null, fechado: lacrado, leitura: somenteLeitura }) ?? undefined}
                className="flex w-full items-center gap-2 rounded-sm px-2 py-2.5 text-left text-sm text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4 shrink-0" /> Excluir produto
              </button>
            </PopoverClose>
          </PopoverContent>
        </Popover>
      </div>

      {/* F4a T4 — selo da etapa do kanban + "Mover para…". FORA do botão do cabeçalho (o gatilho do `MoverEtapaMenu` é um
          <button>: botão dentro de botão não existe em HTML — mesmo motivo do chip da OC abaixo). Sem `modelo_id` (ainda não
          virou card) = nada no kanban = sem selo. Espelha o Produto Acabado. */}
      <ProdutoLinhaStatusBloco
        temCard={!!draft.modelo_id}
        recuado={!!onToggleSelect}
        linhaId={draft.linhaId}
        statusProduto={draft.statusProduto}
        linhasOpts={linhasOpts}
        onLinha={(v) => onChange({ linhaId: v })}
        onStatus={(v) => onChange({ statusProduto: v })}
        selo={kanban && draft.modelo_id ? (
          <MoverEtapaMenu
            selo={seloMover.selo}
            podeMover={seloMover.podeMover}
            opcoes={seloMover.opcoes}
            onMover={seloMover.onMover}
            movendo={seloMover.movendo}
            sujo={dirty}
            carregando={kn.carregando}
            compacto
            testIdPrefix="pi"
            dentroDeCard
          />
        ) : null}
      />

      {/* [urg R13 T6] chip "Na OC BELDIV-00123 (com 3 produtos)" — FORA do botão do cabeçalho (botão dentro de botão não existe em HTML). */}
      {draft.oc && (
        <div className={`px-3 pb-2 ${onToggleSelect ? "pl-8" : ""}`}>
          <OcChipProduto oc={draft.oc} familia="importado" />
        </div>
      )}

      {open && (
        <div className="border-t px-3 pb-3">
          {textoLacre && (
            <div data-testid="aviso-grade-lacrada" className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-500/40">
              <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
              <span>{textoLacre}</span>
            </div>
          )}
          <div className="mt-2 space-y-2 empty:hidden">
            <GradeCompradoAvisos
              dono={dono}
              lacrado={lacrado}
              ocDifereCustoFechado={ocDifere && custoFechadoQ.data === true}
              custoFechadoNaoCarregou={ocDifere && custoFechadoQ.isError}
              planejadaXReal={planejadaXReal}
            />
          </div>
          <Accordion type="multiple" value={secoesAbertas} onValueChange={setSecoesAbertas} className="[&>div]:border-b-0">
            {/* ── 1 · Identificação ────────────────────────────── */}
            {/* Trigger igual às outras 6 seções: linha INTEIRA clicável (não envolver num flex com
                outro elemento, senão o trigger encolhe pro tamanho do texto). A foto (clipe) vai
                POR DENTRO do conteúdo, como um campo normal. */}
            <AccordionItem value="identificacao">
              <AccordionTrigger className="text-xs font-semibold">1 · Identificação</AccordionTrigger>
              <AccordionContent>
                <div className="space-y-3">
                  <div className="max-w-sm space-y-2 rounded-md border p-3">
                    <div className="flex items-center gap-3">
                      <Label className="w-[130px] shrink-0 text-sm">Foto</Label>
                      {/* Anexo real: input escondido → uploadFile → path em draft.foto_url. */}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => { anexarFoto(e.target.files?.[0]); e.target.value = ""; }}
                      />
                      {draft.foto_url ? (
                        <div className="flex items-center gap-2">
                          {fotoUrl ? (
                            <img src={fotoUrl} alt="Foto do produto" className="h-10 w-10 rounded-md border object-cover" />
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-md border bg-muted text-muted-foreground"><ImagePlus className="h-4 w-4" /></div>
                          )}
                          <Button type="button" variant="outline" size="sm" className="gap-1" disabled={enviandoFoto || travaIntegracao.has("fotos_modelo")} onClick={() => fileInputRef.current?.click()}>
                            {enviandoFoto ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />} Trocar
                          </Button>
                          <Button type="button" variant="ghost" size="iconSm" className="text-muted-foreground hover:text-destructive" title="Remover foto" disabled={travaIntegracao.has("fotos_modelo")} onClick={() => onChange({ foto_url: null })}>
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
                      <Label className="w-[130px] shrink-0 text-sm">REF</Label>
                      <Input
                        className="flex-1"
                        data-colab-path={cp("ref")}
                        disabled={travaIntegracao.has("ref")}
                        value={draft.ref ?? ""}
                        placeholder="Gerada ao salvar (ou digite manual)"
                        title="Deixe em branco para a REF automática ao salvar, ou digite uma REF manual."
                        onChange={(e) => onChange({ ref: e.target.value || null })}
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[130px] shrink-0 text-sm">Nome</Label>
                      <Input className="flex-1" data-colab-path={cp("nome")} disabled={travaIntegracao.has("nome")} value={draft.nome} onChange={(e) => onChange({ nome: e.target.value })} />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[130px] shrink-0 text-sm">Fornecedor</Label>
                      <div className="flex-1">
                        <FornecedorSelect empresas={empresas} empresaId={draft.empresa_id} representanteId={draft.representante_id}
                          onChange={(empresa_id, representante_id) => onChange({ empresa_id, representante_id })} />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[130px] shrink-0 text-sm">REF Fornecedor</Label>
                      <Input className="flex-1" data-colab-path={cp("ref-forn")} value={draft.ref_fornecedor} onChange={(e) => onChange({ ref_fornecedor: e.target.value })} />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[130px] shrink-0 text-sm">Composição</Label>
                      <Input className="flex-1" data-colab-path={cp("composicao")} value={draft.composicao} onChange={(e) => onChange({ composicao: e.target.value })} />
                    </div>
                    {/* Release I3 — informativo p/ a Integração (opcional, não trava nada). */}
                    <CategoriaTecidoField
                      acessorio={acessorio}
                      categoriaTecidoId={draft.categoria_tecido_id}
                      materialAviamentoId={draft.material_aviamento_id}
                      categoriasTecido={categoriasTecido}
                      materiaisAviamento={materiaisAviamento}
                      onChange={(patch) => onChange(patch)}
                      labelClass="w-[130px] shrink-0 text-sm"
                      colabPath={`card:${draft.id ?? "?"}`}
                    />
                  </div>
                  <div className="max-w-sm space-y-2 rounded-md border p-3">
                    <div className="flex items-center gap-3">
                      <Label className="w-[130px] shrink-0 text-sm">Data do pedido</Label>
                      <DateField className="flex-1" data-colab-path={cp("data-pedido")} value={draft.data_pedido ?? ""} onChange={(e) => onChange({ data_pedido: e.target.value || null })} />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[130px] shrink-0 text-sm">Previsão</Label>
                      <DateField className="flex-1" data-colab-path={cp("data-prev")} value={draft.data_prevista ?? ""} onChange={(e) => onChange({ data_prevista: e.target.value || null })} />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[130px] shrink-0 text-sm">Entrega</Label>
                      <DateField className="flex-1" data-colab-path={cp("data-entrega")} value={draft.data_entrega ?? ""} onChange={(e) => onChange({ data_entrega: e.target.value || null })} />
                    </div>
                  </div>
                </div>
              </AccordionContent>
            </AccordionItem>

            {/* ── 2 · Grade & proporção ────────────────────────── */}
            <AccordionItem value="grade">
              <AccordionTrigger className="text-xs font-semibold">2 · Grade &amp; proporção</AccordionTrigger>
              <AccordionContent>
                <div className="space-y-3">
                  {/* Fix round (M-1): escondido em Acessórios (grade única "UN", sem lado
                      Letra/Número — mesmo gate do Produto Acabado, `acessorio` computado acima). */}
                  {!acessorio && (
                    <TamanhoEmToggle
                      value={tipoTamanho}
                      onChange={(v) => onChange({ tamanho_tipo: v })}
                      disabled={travaIntegracao.has("tamanho_tipo")}
                      motivoDesabilitado={travaIntegracao.has("tamanho_tipo") ? TEXTO_SKU_TRAVADO : undefined}
                      colabPath={cp("tamanho_tipo")}
                    />
                  )}
                  {!acessorio && avisarSkuTamanho && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">
                      SKUs já gerados não mudam — use Regerar no Planejamento.
                    </p>
                  )}
                  <div className="space-y-1.5">
                    <Label className="text-sm">Proporção de grade</Label>
                    {/* Tarefa 6: `tamanhosGrade` filtra pelo lado escolhido em "Tamanho em" (par
                        sempre entra; solto só do lado certo; com valor no lado errado fica
                        esmaecido, nunca some — `tamanhosVisiveis`, `@/lib/tamanho-exibicao`). */}
                    <div className="flex flex-wrap gap-1">
                      {tamanhosGrade.map(({ chave: t, rotulo, esmaecido }) => {
                        const peso = draft.grade_proporcao[t] ?? 0;
                        return (
                          <div key={t} className={`flex w-[30px] max-md:w-11 flex-col items-center overflow-hidden rounded border bg-background ${esmaecido ? "opacity-50" : ""} ${peso > 0 ? "border-amber-300 dark:border-amber-500/40" : ""}`}>
                            <NumberInput
                              integer
                              blankZero
                              placeholder="0"
                              data-colab-path={cp(`grade-prop:${t}`)}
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
                </div>
              </AccordionContent>
            </AccordionItem>

            {/* ── 3 · Variantes ─────────────────────────────────── */}
            <AccordionItem value="variantes">
              <AccordionTrigger className="text-xs font-semibold">
                <span className="flex flex-1 items-center justify-between pr-2">
                  <span>3 · Variantes</span>
                  {pillVariantes && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium normal-case text-muted-foreground">{pillVariantes}</span>
                  )}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="space-y-2">
                  {/* Qtd total ANTES das variantes (feedback do dono): o usuário digita a total
                      primeiro; o rateio por peso distribui automaticamente ao adicionar variantes.
                      Bidirecional: editar a qtd de uma variante recalcula a total = Σ variantes. */}
                  <div className="flex items-center gap-3 rounded-md border bg-muted/30 p-2">
                    <Label className="shrink-0 text-sm font-medium">Quantidade total</Label>
                    <NumberInput
                      integer
                      blankZero
                      placeholder="ex. 0"
                      data-colab-path={cp("qtd-total")}
                      className="h-8 w-28"
                      disabled={lacrado || gradeOc}
                      title={motivoGrade}
                      value={draft.qtd_total}
                      onChange={(e) => setQtdTotal(Math.max(0, Math.trunc(Number(e.target.value)) || 0))}
                    />
                    <span className="text-xs text-muted-foreground">distribuída por peso nas variantes abaixo</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1">
                      <Label className="text-sm">Cor, peso e quantidade</Label>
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
                    <Button type="button" variant="outline" size="sm" disabled={travaIntegracao.has("variantes") || gradeOc} title={gradeOc ? textoGradeOc ?? undefined : undefined} onClick={addVariante}><Plus className="mr-1 h-3.5 w-3.5" /> Adicionar variante</Button>
                  </div>
                  {/* E2: o servidor passou a exigir Σ das cores = Qtd total também no Importado (como no Acabado) — o mesmo aviso do Produto Acabado, ANTES de salvar. */}
                  {qtdTotalDeVariantes(draft.variantes) !== (Number(draft.qtd_total) || 0) && (
                    <p data-testid="aviso-soma-variantes" className="text-xs text-amber-600 dark:text-amber-400">
                      Σ variantes ({qtdTotalDeVariantes(draft.variantes)}) ≠ Qtd total ({draft.qtd_total}){lacrado ? ". Produto lacrado: reabra o lacrado para acertar a grade." : gradeOc ? `. ${textoGradeOc}` : " — ajuste a quantidade das cores ou a Qtd total."}
                    </p>
                  )}
                  {draft.variantes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhuma variante ainda.</p>
                  ) : (
                    <div className="space-y-2">
                      {draft.variantes.map((v) => {
                        const consumo = draft.valor_unitario_m1;
                        const total = (Number(v.qtd) || 0) * consumo;
                        return (
                          <div key={v.ordem} className="flex flex-wrap items-center gap-2 rounded-md border p-2 max-md:flex-col max-md:items-start">
                            <span className="w-6 shrink-0 text-center text-xs tabular-nums text-muted-foreground max-md:hidden">{v.ordem}</span>
                            <Select value={v.cor_id ?? ""} disabled={travaIntegracao.has("variantes") || gradeOc || (lacrado && !variantePodeSairNoLacrado(v))} onValueChange={(cid) => setVariante(v.ordem, { cor_id: cid || null, cor_apelido_id: null })}>
                              <SelectTrigger className="w-36 max-md:w-full" data-colab-path={cp(`var-cor:${v.ordem}`)}><SelectValue placeholder="Cor base" /></SelectTrigger>
                              <SelectContent>{cores.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}</SelectContent>
                            </Select>
                            <Select value={v.cor_apelido_id ?? ""} disabled={travaIntegracao.has("variantes") || gradeOc || (lacrado && !variantePodeSairNoLacrado(v))} onValueChange={(aid) => setVariante(v.ordem, { cor_apelido_id: aid || null })}>
                              <SelectTrigger className="w-36 max-md:w-full" data-colab-path={cp(`var-apelido:${v.ordem}`)}><SelectValue placeholder="Cor apelido" /></SelectTrigger>
                              <SelectContent>{coresApelido.filter((a) => !v.cor_id || a.cor_base_id === v.cor_id).map((a) => <SelectItem key={a.id} value={a.id}>{a.nome}</SelectItem>)}</SelectContent>
                            </Select>
                            <VarianteSwatch nome={corNome(v.cor_id) ?? undefined} label={varianteLabel({ cor: corNome(v.cor_id), apelido: apelidoNome(v.cor_apelido_id) })} className="max-md:w-full" />
                            <div className="ml-auto flex flex-wrap items-center gap-2 max-md:ml-0 max-md:w-full">
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-muted-foreground">peso</span>
                                <NumberInput integer data-colab-path={cp(`var-peso:${v.ordem}`)} className="h-8 w-14 text-center" disabled={lacrado || gradeOc} title={motivoGrade} value={v.peso} onChange={(e) => setVariante(v.ordem, { peso: Math.max(0, Number(e.target.value) || 0) })} />
                              </div>
                              <div className="flex items-center gap-1">
                                <span className="text-xs text-muted-foreground">qtd</span>
                                <NumberInput
                                  integer
                                  data-colab-path={cp(`var-qtd:${v.ordem}`)}
                                  className="h-8 w-16 text-center"
                                  disabled={lacrado || gradeOc}
                                  title={motivoGrade}
                                  value={v.qtd}
                                  onChange={(e) => setVariante(v.ordem, { qtd: Math.max(0, Math.trunc(Number(e.target.value)) || 0), _touched: true })}
                                />
                              </div>
                              <div className="text-[11px] tabular-nums text-muted-foreground">
                                {fmtMoeda(consumo, draft.moeda_compra)} · <b className="text-foreground">{fmtMoeda(total, draft.moeda_compra)}</b>
                              </div>
                              <Button type="button" size="iconSm" variant="ghost" className="text-muted-foreground hover:text-destructive" disabled={travaIntegracao.has("variantes") || gradeOc || (lacrado && !variantePodeSairNoLacrado(v))} title={lacrado && !variantePodeSairNoLacrado(v) ? "Esta cor tem quantidade lacrada. Para tirar a cor, reabra o lacrado." : textoGradeOc ?? undefined} onClick={() => removeVariante(v.ordem)}>
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* "Distribuir por loja" (T4) — gated pelo módulo `distribuicao`. MESMO padrão do PA/ModelCard:
                      `<span role="button">` escapa de um fieldset ancestral sem herdar o disabled; o handler
                      barra o clique quando o gatilho está "desabilitado" (grade vazia/sem cores/sem card). */}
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
                      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-2 gap-1 text-[11px]", !distHabilitado && "cursor-not-allowed text-muted-foreground hover:!bg-transparent hover:!text-muted-foreground")}
                    >
                      <Store className="h-4 w-4" />Distribuir por loja
                    </div>
                  )}
                </div>
              </AccordionContent>
            </AccordionItem>

            {/* ── 4 · Moedas & previsão (câmbio) ─────────────────── */}
            <AccordionItem value="quantidade">
              <AccordionTrigger className="text-xs font-semibold">
                <span className="flex flex-1 items-center justify-between pr-2">
                  <span>4 · Moedas &amp; previsão</span>
                  {pillQuantidade && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium normal-case text-muted-foreground">{pillQuantidade}</span>
                  )}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="max-w-sm space-y-2 rounded-md border p-3">
                  {/* Qtd total mora na seção Variantes (o usuário a digita antes das cores). Aqui
                      só a previsão de valor/moeda/cotação. */}
                  <div className="flex items-center gap-3">
                    <Label className="w-[150px] shrink-0 text-sm">Valor unit. ({simboloMoeda(draft.moeda_compra)})</Label>
                    <NumberInput blankZero data-colab-path={cp("valor-m1")} className="flex-1" placeholder="ex. 0,00" value={draft.valor_unitario_m1} onChange={(e) => onChange({ valor_unitario_m1: Number(e.target.value) || 0 })} />
                  </div>
                  <div className="flex items-center gap-3">
                    <Label className="w-[150px] shrink-0 text-sm">Moeda de compra</Label>
                    <div className="flex-1">
                      <MoedaSelect value={draft.moeda_compra} onChange={(v) => onChange({ moeda_compra: v ?? "" })} dataColabPath={cp("moeda-compra")} />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Label className="w-[150px] shrink-0 text-sm">Moeda intermediária</Label>
                    <div className="flex-1">
                      <MoedaSelect value={draft.moeda_intermediaria} onChange={(v) => onChange({ moeda_intermediaria: v })} permitirDireta dataColabPath={cp("moeda-interm")} />
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <Label className="w-[150px] shrink-0 text-sm">Cotação de ref.</Label>
                    <NumberInput blankZero data-colab-path={cp("cotacao-ref")} className="flex-1" placeholder="ex. 0,00" value={draft.cotacao_ref} onChange={(e) => onChange({ cotacao_ref: Number(e.target.value) || 0 })}
                      onBlur={() => {
                        // P-207 A (L8): ao sair do campo (valor FINAL, não a cada tecla), as etapas de mercadoria ainda
                        // SEM cotação (0) recebem a referência; etapa com cotação própria não muda.
                        const etapas = etapasComCotacaoRef(draft.etapas, draft.cotacao_ref);
                        if (etapas !== draft.etapas) onChange({ etapas });
                      }} />
                  </div>
                </div>
                <InfoStrip className="mt-3" itens={[
                  { label: "Valor produto", hint: `(unit. ÷ cotação de ref.)`, valor: fmtMoeda(valorProdutoM2, moedaExibicaoM2), hi: true },
                ]} />
              </AccordionContent>
            </AccordionItem>

            {/* ── 5 · Frete ──────────────────────────────────────── */}
            <AccordionItem value="frete">
              <AccordionTrigger className="text-xs font-semibold">
                <span className="flex flex-1 items-center justify-between pr-2">
                  <span>5 · Frete</span>
                  {pillFrete && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium normal-case text-muted-foreground">{pillFrete}</span>
                  )}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="max-w-sm space-y-2 rounded-md border p-3">
                  <div className="flex items-center gap-3">
                    <Label className="w-[150px] shrink-0 text-sm">Peso (kg)</Label>
                    <NumberInput blankZero data-colab-path={cp("peso-kg")} className="flex-1" placeholder="ex. 0,00" value={draft.peso_kg} onChange={(e) => onChange({ peso_kg: Number(e.target.value) || 0 })} />
                  </div>
                  <div className="flex items-center gap-3">
                    <Label className="w-[150px] shrink-0 text-sm">Transporte ({simboloMoeda(moedaExibicaoM2)}/kg)</Label>
                    <NumberInput blankZero data-colab-path={cp("transporte")} className="flex-1" placeholder="ex. 0,00" value={draft.transporte_m2} onChange={(e) => onChange({ transporte_m2: Number(e.target.value) || 0 })} />
                  </div>
                </div>
                <InfoStrip className="mt-3" itens={[
                  { label: "Valor transp.", hint: "(peso × transporte)", valor: fmtMoeda(valorTranspM2, moedaExibicaoM2), hi: true },
                ]} />
              </AccordionContent>
            </AccordionItem>

            {/* ── 6 · Pagamentos ─────────────────────────────────── */}
            <AccordionItem value="pagamentos">
              <AccordionTrigger className="text-xs font-semibold">
                <span className="flex flex-1 items-center justify-between pr-2">
                  <span>6 · Pagamentos</span>
                  {pillPagamentos && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium normal-case text-muted-foreground">{pillPagamentos}</span>
                  )}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="space-y-3">
                  <div className="flex max-w-sm items-center gap-3 rounded-md border p-3">
                    <Label className="w-[150px] shrink-0 text-sm">Desconto (%)</Label>
                    <NumberInput blankZero placeholder="ex. 0" data-colab-path={cp("desconto")} className="flex-1" value={draft.desconto_pct} onChange={(e) => onChange({ desconto_pct: Math.max(0, Number(e.target.value) || 0) })} />
                  </div>

                  <div className="flex items-center justify-between">
                    <Label className="text-sm">Etapas de pagamento</Label>
                    <Button type="button" variant="outline" size="sm" disabled={draft.etapas.length >= 5} onClick={addEtapa}>
                      <Plus className="mr-1 h-3.5 w-3.5" /> Adicionar etapa
                    </Button>
                  </div>
                  <div className="space-y-2">
                    {draft.etapas.map((e) => (
                      <div key={e.ordem} className="flex flex-wrap items-center gap-2 rounded-md border p-2 max-md:flex-col max-md:items-start">
                        <Input className="w-32 max-md:w-full" data-colab-path={cp(`etapa-rotulo:${e.ordem}`)} placeholder="Rótulo" value={e.rotulo} onChange={(ev) => setEtapa(e.ordem, { rotulo: ev.target.value })} />
                        <Select value={e.base} onValueChange={(v) => setEtapa(e.ordem, patchTrocaBase(e, v as "mercadoria" | "frete", draft.cotacao_ref))}>
                          <SelectTrigger className="w-32 max-md:w-full" data-colab-path={cp(`etapa-base:${e.ordem}`)}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="mercadoria">Mercadoria</SelectItem>
                            <SelectItem value="frete">Frete</SelectItem>
                          </SelectContent>
                        </Select>
                        <div className="flex items-center gap-1">
                          <NumberInput blankZero placeholder="ex. 0" data-colab-path={cp(`etapa-pct:${e.ordem}`)} className="h-8 w-16 text-center" value={e.percentual} onChange={(ev) => setEtapa(e.ordem, { percentual: Math.max(0, Number(ev.target.value) || 0) })} />
                          <span className="text-xs text-muted-foreground">%</span>
                        </div>
                        <DateField className="w-36 max-md:w-full" data-colab-path={cp(`etapa-venc:${e.ordem}`)} value={e.data_vencimento ?? ""} onChange={(ev) => setEtapa(e.ordem, { data_vencimento: ev.target.value || null })} />
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-xs text-muted-foreground">cotação</span>
                          <NumberInput
                            blankZero
                            placeholder="ex. 0,00"
                            data-colab-path={cp(`etapa-cot:${e.ordem}`)}
                            className={`h-8 w-20 max-md:w-24 text-center ${etapaSemCotacao(e, draft.valor_unitario_m1) ? "border-destructive" : ""}`}
                            title={e.base === "frete" ? "Deixe 1 se o frete já está em R$" : undefined}
                            value={e.cotacao}
                            onChange={(ev) => setEtapa(e.ordem, { cotacao: Number(ev.target.value) || 0 })}
                          />
                          {/* P-207 A (L8): dica do dono no campo cotação do FRETE */}
                          {e.base === "frete" && <span className="basis-full text-[11px] text-muted-foreground md:basis-auto">deixe 1 se o frete já está em R$</span>}
                        </div>
                        <Button type="button" size="iconSm" variant="ghost" className="ml-auto text-muted-foreground hover:text-destructive max-md:ml-0" onClick={() => removeEtapa(e.ordem)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                  {somaPercMerc !== 100 && draft.etapas.some((e) => e.base === "mercadoria") && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">Σ% mercadoria = {somaPercMerc}% — precisa fechar 100%.</p>
                  )}
                  {somaPercFrete !== 100 && draft.etapas.some((e) => e.base === "frete") && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">Σ% frete = {somaPercFrete}% — precisa fechar 100%.</p>
                  )}
                  {/* Valor bruto em BRL = valor final (landed unit.) × quantidade total. */}
                  <InfoStrip itens={[
                    { label: "Valor bruto (BRL)", hint: "(valor final × qtd)", valor: fmtMoeda(resultado.totalBrl, "BRL"), hi: true },
                  ]} />
                  {/* [urg R13 T6] OC do produto (mesmo bloco da seção 3 do Produto Acabado): status/pedida/recebida DO ITEM, "divide a OC com
                      N", Abrir a OC, Vincular a uma OC existente (encomendadas do mesmo fornecedor E moeda), Desvincular (só OC de 1
                      produto) e Fazer pedido deste produto (assistente com 1 produto). */}
                  {onFazerPedido && (
                    <div className="space-y-2 rounded-md border p-3" data-testid="pi-oc-bloco">
                      <div className="text-xs font-semibold">OC vinculada</div>
                      <OcVinculadaSecao
                        familia="importado"
                        produto={{
                          id: draft.id ?? "",
                          empresaId: draft.empresa_id,
                          moedaCompra: draft.moeda_compra,
                          moedaIntermediaria: draft.moeda_intermediaria,
                        }}
                        oc={draft.oc ? { ...draft.oc, status: draft.oc.status === "recebido" ? "recebido" : "encomendado", valor_unitario_real: draft.oc.valor_unitario_real ?? 0 } : null}
                        podeVerValor={podeVerCustosMO}
                        conflitoPendente={conflitoPendente}
                        lacre={draft.modeloLacre}
                        dirty={dirty}
                        mostrarIdentidadeTravada={false}
                        onFazerPedido={onFazerPedido}
                        onVinculada={(oc) => onChange({ oc })}
                      />
                    </div>
                  )}
                </div>
              </AccordionContent>
            </AccordionItem>

            {/* ── 7 · Valores ────────────────────────────────────── */}
            <AccordionItem value="valores">
              <AccordionTrigger className="text-xs font-semibold">
                <span className="flex flex-1 items-center justify-between pr-2">
                  <span>7 · Valores</span>
                  {pillValores && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium normal-case text-muted-foreground">{pillValores}</span>
                  )}
                </span>
              </AccordionTrigger>
              <AccordionContent>
                <div className="space-y-3">
                  <div className="max-w-sm space-y-2 rounded-md border p-3">
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Moeda da cotação</Label>
                      <div className="flex-1">
                        {/* Moeda de ORIGEM da cotação final (converte → BRL). É a intermediária (M2);
                            editável aqui também para o dono não precisar voltar à seção 4. */}
                        <MoedaSelect value={draft.moeda_intermediaria} onChange={(v) => onChange({ moeda_intermediaria: v })} permitirDireta dataColabPath={cp("moeda-cotacao")} />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Cotação {simboloMoeda(moedaExibicaoM2)}→R$</Label>
                      <NumberInput blankZero data-colab-path={cp("cotacao-final")} className="flex-1" placeholder="ex. 0,00" value={draft.cotacao_final} onChange={(e) => onChange({ cotacao_final: Number(e.target.value) || 0 })} />
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Markup atacado</Label>
                      {!veAtacado ? <p className="flex-1 text-sm text-muted-foreground">—</p> : (
                      <div className="relative flex-1">
                        <NumberInput
                          blankZero
                          placeholder="ex. 2,50"
                          data-colab-path={cp("markup-atacado")}
                          className="pr-6"
                          // M-4 (Fix round 1): mostra o markup GRAVADO ou, com preço fixo, o DERIVADO (preço÷base) —
                          // espelha `markupVarejoExib` do Produto Acabado ("digitar preço preenche o markup").
                          value={markupAtacadoExibido(draft, baseImp) ?? 0}
                          disabled={!editaAtacado}
                          // D14/R1: markup digitado LIMPA o preço fixo do canal ("última edição manda") — grava no Salvar.
                          onChange={(e) => onChange(Number(e.target.value) > 0 ? { markup_atacado: Number(e.target.value), preco_atacado_fixo: null } : { markup_atacado: null })}
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">×</span>
                      </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <Label className="w-[150px] shrink-0 text-sm">Markup varejo</Label>
                      {!veVarejo ? <p className="flex-1 text-sm text-muted-foreground">—</p> : (
                      <div className="relative flex-1">
                        <NumberInput
                          blankZero
                          placeholder="ex. 2,50"
                          data-colab-path={cp("markup-varejo")}
                          className="pr-6"
                          value={markupVarejoExibido(draft, baseImp) ?? 0}
                          disabled={travaIntegracao.has("preco_venda") || !editaVarejo}
                          onChange={(e) => onChange(Number(e.target.value) > 0 ? { markup_varejo: Number(e.target.value), preco_varejo_fixo: null } : { markup_varejo: null })}
                        />
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">×</span>
                      </div>
                      )}
                    </div>
                  </div>
                  <InfoStrip itens={[
                    { label: "Valor final (BRL)", valor: fmtMoeda(resultado.unitarioBrl, "BRL"), hi: true },
                  ]} />
                  {/* Preços EDITÁVEIS = preço FIXO exato (D14/R1, espelho da revenda — fim do "298 → 297,84"): digitar vira
                      rascunho do fixo do canal e LIMPA o markup dele; grava no SALVAR da tela (salvar_produto_importado, na
                      transação do _rev_base). Vazio (e markup vazio) = nada muda no banco; para voltar ao markup, digite o
                      markup. Funciona com base 0. */}
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <div className="grid min-w-0 gap-1">
                      <Label className="text-sm">Valor atacado</Label>
                      {!veAtacado ? <p className="flex h-9 items-center text-sm text-muted-foreground">—</p> : (
                      <MoneyInput
                        className="w-full min-w-0"
                        fixedDecimals
                        data-colab-path={cp("preco-atacado-fixo")}
                        value={precos.atacado > 0 ? precos.atacado : ""}
                        placeholder="ex. 0,00"
                        disabled={!editaAtacado}
                        onChange={(e) => {
                          const n = Number(e.target.value) || 0;
                          onChange(n > 0 ? { preco_atacado_fixo: n, markup_atacado: null } : { preco_atacado_fixo: null });
                        }}
                      />
                      )}
                    </div>
                    <div className="grid min-w-0 gap-1">
                      <Label className="text-sm">Valor varejo</Label>
                      {!veVarejo ? <p className="flex h-9 items-center text-sm text-muted-foreground">—</p> : (
                      <MoneyInput
                        className="w-full min-w-0"
                        fixedDecimals
                        data-colab-path={cp("preco-varejo-fixo")}
                        value={precos.varejo > 0 ? precos.varejo : ""}
                        placeholder="ex. 0,00"
                        disabled={travaIntegracao.has("preco_venda") || !editaVarejo}
                        onChange={(e) => {
                          const n = Number(e.target.value) || 0;
                          onChange(n > 0 ? { preco_varejo_fixo: n, markup_varejo: null } : { preco_varejo_fixo: null });
                        }}
                      />
                      )}
                    </div>
                  </div>
                </div>
              </AccordionContent>
            </AccordionItem>

            {/* ── Mão de obra — mesma fonte do card do Planejamento (modelo_servico_mo). Só quando
                   há espelho (modelo_id) e o usuário pode ver custos ou aprovar. ── */}
            {draft.modelo_id && (podeVerCustosMO || podeAprovarMO) && (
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
          </Accordion>
        </div>
      )}

      <AlertDialog open={confirmExcluir} onOpenChange={setConfirmExcluir}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir produto?</AlertDialogTitle>
            {/* Item já recebido (999808): o produto tem grade real e não se exclui, e não existe "desvincular" para ele. O diálogo diz isso e não oferece o Excluir
                (a frase crua do banco, "Desvincule a OC…", não chega à pessoa). Encomendado ou sem OC: como sempre (o banco confere de novo). */}
            <AlertDialogDescription data-testid="excluir-produto-descricao">
              {itemDaOcRecebido(draft.oc) ? TEXTO_PRODUTO_COM_GRADE_REAL : "Esta ação remove o produto e suas variantes/etapas. Não pode ser desfeita."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            {!itemDaOcRecebido(draft.oc) && (
              <AlertDialogAction variant="destructive" onClick={() => { setConfirmExcluir(false); onExcluir(); }}>Excluir</AlertDialogAction>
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
              Os campos deste rascunho (nome, categoria, variantes, etapas, câmbio…) serão zerados. O
              card continua na lista, vazio, na mesma posição — a REF é preservada. Não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { setConfirmLimpar(false); onLimpar?.(); }}>Limpar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Distribuir por loja (T4) — montado só aberto p/ nascer limpo; só-leitura após a Explosão; sem colab. */}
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
