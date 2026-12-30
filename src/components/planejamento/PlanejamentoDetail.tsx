// Detalhe (Sheet/Dialog) do card do Planejamento — extraído (refactor 2026-08-25) da
// função privada `ModeloDialog` da rota `criacao.planejamento.tsx`, renomeada p/
// `PlanejamentoDetail` e exportada. Comportamento IDÊNTICO ao anterior — código MOVIDO,
// sem alteração de campo/query/guarda. Única adição: a prop `contexto` (default
// "planejamento") que muda os 2 pontos de navegação p/ o Produto Acabado (ver abaixo),
// pra o detalhe poder ser reusado inline dentro do planejador Produto Acabado (Task 2 da
// spec) sem "sair" da tela em que já está.
//
// O componente é AUTOSSUFICIENTE quanto às 7 listas de opção: chama
// `usePlanejamentoOpts()` internamente (o caller passa só modeloId/onClose/onSaved/contexto).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, ArrowLeft, Save, Pencil, Send, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { mensagemErro, mensagemErroAoContinuar } from "@/lib/erro-mensagem";
import { fotoPrincipal } from "@/lib/foto-principal";
import { podeVerPrecoVarejo, podeVerPrecoAtacado, podeEditarPrecoVarejo, podeEditarPrecoAtacado, podeFecharCusto, podeFecharPreco, podeFecharLacrado } from "@/lib/preco-permissao";
import { VersoesExistentesAviso, useVersoesFamilia } from "@/components/planejamento/VersoesExistentesAviso";
import { buscarVersoesFamilia } from "@/lib/versoes-familia-query";
import { agruparPorFamilia, precisaConfirmar } from "@/lib/versoes-familia";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet } from "@/components/ui/sheet";
import { BotaoNavegacao, SheetContentNavegavel } from "@/components/shared/leitura-navegavel";
import { CONTEXTO_PADRAO, mostraMedidasCq, rotuloTelaBreadcrumb, type ContextoDetalhe } from "@/components/planejamento/planejamento-detail/contexto";
import { consumirFlag } from "@/lib/cq-status-tela";
import { UnsavedChangesGuard, useUnsavedGuard } from "@/components/shared/UnsavedChangesGuard";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { useConfirmacao } from "@/components/shared/ConfirmarAcaoDialog";
import { textoCancelarLancamento, textoRegerarRefConflitos, textoReabrirCusto } from "@/lib/confirmacoes-textos";
import { useDirtySnapshot } from "@/hooks/useDirtySnapshot";
import { ColabBanner } from "@/components/shared/ColabBanner";
import { ColabPresenceOverlay } from "@/components/shared/ColabPresenceOverlay";
import { CursoresDoRegistro } from "@/components/shared/CursoresDoRegistro";
import { pathDoElemento } from "@/lib/colab/colab-field-path";
import { useColabRegistro } from "@/hooks/useColabRegistro";
import { useExpTrava, invalidarExpTrava } from "@/hooks/useExpTrava";
import { AvisoExpTrava } from "@/components/shared/AvisoExpTrava";
import { useCoedicaoAoVivo } from "@/hooks/useCoedicaoAoVivo";
import { aplicarCoedicao } from "@/lib/colab/coedicao";
import { type Conflito } from "@/lib/colab/merge";
import { baseComLinhaResolvida, baseSemAvancarEmConflito } from "@/lib/colab/conflitos-pendentes";
import { useAuth } from "@/hooks/useAuth";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { ObsMaoObraField } from "@/components/shared/ObsMaoObraField";
import { MaoObraEditor, type MaoObraEditorLinha } from "@/components/planejamento/MaoObraEditor";
import { ModeloResumoFoto } from "@/components/shared/ModeloResumoFoto";
import { InfoHover } from "@/components/shared/InfoHover";
import { AjudaContextual } from "@/components/shared/manual/AjudaContextual";
import { SeloIntegracao } from "@/components/integracao/SeloIntegracao";
import { useIntegracaoEstado } from "@/hooks/useIntegracaoEstado";
import { TEXTO_SKU_TRAVADO, TEXTO_TRAVA_SHEET, colunasTravadas, textoExcluirTravado } from "@/lib/integracao/trava";
import { estadoMO, moLinhasEqual, moLinhaVaiReabrir, moLiberadaPorCustoAuto, podeEditarValorMO, type MoLinha } from "@/lib/mao-obra";
import { DateField } from "@/components/shared/DateField";
import { precoInfo, custoSimulado, moPorFaixa, statusMoFaixa, type CustoSimInput } from "@/lib/preco";
import { cqLiberado } from "@/lib/cq-status";
import { bloqueiosLancar } from "@/lib/lancar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useGridCols } from "@/hooks/useGridCols";
import { useFieldLabels } from "@/hooks/useFieldLabels";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { useTenantModules } from "@/hooks/useTenantModules";
import { useRequerModulo } from "@/hooks/useRequerModulo";
import { VersaoBadge } from "@/components/shared/VersaoBadge";
import { ProdutoRelacionadoSetor } from "@/components/planejamento/ProdutoRelacionadoSetor";
import { useOrcamento } from "@/components/otb/orcamento";
import { ehOrigemComprada } from "@/lib/origem";
import { useActiveTenantId } from "@/hooks/useActiveTenantId";
import { useLossPadraoEstado } from "@/hooks/useLossPadrao";
import { useKeywordsLoja } from "@/hooks/useKeywordsLoja";
import { useInsumosNovosRascunho } from "@/components/planejamento/planejamento-detail/useInsumosPadrao";
import { estadoSecaoInsumosNovo, LIMITE_INSUMOS_INICIAIS, textoOrfaosInsumosPadrao } from "@/lib/insumos-iniciais";
import { ModeloEtiquetasSection as InsumosNovoEditor } from "@/components/desenvolvimento/modelo-detail/ModeloEtiquetasSection";
import { useTenantBranding } from "@/hooks/useTenantBranding";

import { usePlanejamentoOpts } from "@/hooks/usePlanejamentoOpts";
import { useLancamentoOpcoes } from "@/hooks/useLancamentoOpcoes";
import {
  uploadFile,
  numOr0,
  emptyDraft, draftFromModeloRow,
  type ArtigoOpt, type SubOpt, type Draft,
} from "@/components/planejamento/modelo-shared";
import {
  Secao, MultiArtigosField, PhotoList, SingleFileField,
  type EstoqueArtigo,
} from "@/components/planejamento/planejamento-detail/campos";
import { PrecoTabela } from "@/components/planejamento/planejamento-detail/PrecoTabela";
import { useSugestaoMarkup } from "@/components/planejamento/planejamento-detail/useSugestaoMarkup";
import { useMarkupModo } from "@/components/cadastro/markup/markup-data";
import { sugestaoInteligente } from "@/lib/markup/sugestao";
import { FechamentoBarra, FechamentoResumoSelo } from "@/components/planejamento/planejamento-detail/FechamentoBarra";
import { useFechamento } from "@/components/planejamento/planejamento-detail/useFechamento";
import { LacradoBotao } from "@/components/planejamento/planejamento-detail/LacradoBotao";
import { aoRecusarCardComOc, ehRecusaCardComOc, motivoExcluirTravado, portaoConferenciaOc, textoCardComOc } from "@/lib/lacrado-excluir";
import { useCardsComOc } from "@/hooks/useCardsComOc";
import { useLacrado } from "@/components/planejamento/planejamento-detail/useLacrado";
import {
  algumaCorTemGrade, estadoBotaoLacrado, gradeCompradaTemPeca, lacreDaLinha, proporcoesIguais, textoDesfeitoPeloLacre, textoGateOrdemLacrado, textoGradeLacrada, TEXTO_FECHAR_LACRADO,
  TEXTO_REABRIR_LACRADO, type AcaoLacrado,
} from "@/lib/lacrado";
import { ehReprovadoNoGate } from "@/lib/reprovado";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { TravasSheet } from "@/lib/corvo/permissao";
import { corvoAtivoDe, fonteExplosaoDe, useCorvo } from "@/components/planejamento/planejamento-detail/corvo/useCorvo";
import { useVooDoCorvo } from "@/components/planejamento/planejamento-detail/corvo/useVooDoCorvo";
import { CorvoMascote } from "@/components/planejamento/planejamento-detail/corvo/CorvoMascote";
import { CorvoJanela } from "@/components/planejamento/planejamento-detail/corvo/CorvoJanela";
import { useStoreTimezone } from "@/hooks/useStoreTimezone";
import { colunasTravadasPorFechamento, estaFechado, fechamentoDaLinha, qtdPrecosFechados, type AcaoFechamento } from "@/lib/fechamento";
import { rotuloConflitoPlan, invalidarAposAprovarMO, montarHeaderDoSalvar } from "@/components/planejamento/planejamento-detail/helpers";
import { AvisoObrigatorios } from "@/components/shared/AvisoObrigatorios";
import { useObrigConfig } from "@/hooks/useObrigConfig";
import { avisoDoSalvar, condicoesRecalculadas, entradaDoSalvar, faltamAoVivoNoCard, moGravaNoSalvar, type ContextoObrig, type EntradaPrevisao } from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { snapshotBom } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import { statusLiberaOrdem, statusAoEnviarOrdem, rotuloStatusPlanejamento, TEXTO_GATE_ORDEM } from "@/lib/status-planejamento";
import { resolverPermissoesSheet } from "@/components/planejamento/planejamento-detail/permissoes-sheet";
import { InfoGeraisSecao } from "@/components/planejamento/planejamento-detail/InfoGeraisSecao";
import { CqMedidasBloco } from "@/components/planejamento/planejamento-detail/CqMedidasBloco";
import { ColecaoCampos } from "@/components/planejamento/planejamento-detail/ColecaoCampos";
import { criarAoTrocarDestino } from "@/components/planejamento/planejamento-detail/dataAoTrocarDestino";
import { ncmParaDuplicar } from "@/lib/ncm";
import { useVersaoAnterior } from "@/hooks/useVersaoAnterior";
import { useRevendaPlanejamento } from "@/components/planejamento/planejamento-detail/useRevendaPlanejamento";
import { useGradeComprado } from "@/components/planejamento/planejamento-detail/useGradeComprado";
import { conferirProporcaoParaSalvar, gradeRealDoCad, textoGradeDescartadaPeloDono, TEXTO_NAO_CARREGOU_GRADE, TEXTO_ORIGEM_COM_OC } from "@/components/planejamento/planejamento-detail/grade-comprado-ui";
import { FotoPorCorSecao } from "@/components/planejamento/planejamento-detail/FotoPorCorSecao";
import { ShootingPorCorSecao } from "@/components/planejamento/planejamento-detail/ShootingPorCorSecao";
import { PrecoRevendaBloco, ProdutoAcabadoSecao, GradeRevendaSecao, ProdutoImportadoSecao } from "@/components/planejamento/planejamento-detail/RevendaSetores";
import { montarPrecoComprado, precoNoSalvarDe, usePlanejamentoSave } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";
import { ConfirmarSobraDialog } from "@/components/shared/ConfirmarSobraDialog";
import { payloadRevendaParaSalvar, filtrarRevendaPorPermissao, type MarkupEnviado, type RevendaBase, type RevendaRascunho } from "@/lib/revenda-salvar";
import { PERM_PECA_TESTE, salvarComConfirmacaoEstorno, usePecaTeste } from "@/components/planejamento/planejamento-detail/usePecaTeste";
import { PecaTesteSecao } from "@/components/planejamento/planejamento-detail/PecaTesteSecao";
import { useMiniExplosao } from "@/components/planejamento/planejamento-detail/useMiniExplosao";
import { requisitoDoEstado } from "@/lib/peca-teste";
import { useFichaTecnica } from "@/components/planejamento/planejamento-detail/ficha/useFichaTecnica";
import { oQueVoltouPeloLacre, type FichaDevolvidaPeloLacre } from "@/components/planejamento/planejamento-detail/ficha/lacre-desfazer";
import { useFichaKanban } from "@/components/planejamento/planejamento-detail/ficha/useFichaKanban";
import { opcoesMoverHoje } from "@/components/planejamento/planejamento-detail/ficha/etapa-kanban";
import { opcoesMoverAuto, proximaEtapa } from "@/components/planejamento/planejamento-detail/ficha/etapa-mover";
import { obrigDecidivel } from "@/lib/obrigatorios/gate";
import { useMoverEtapa } from "@/components/planejamento/planejamento-detail/ficha/useMoverEtapa";
import { EtapaHeader } from "@/components/planejamento/planejamento-detail/ficha/EtapaHeader";
import { etapaDoModelo } from "@/lib/kanban-auto-ui";
import { PrintFicha } from "@/components/producao/PrintFicha";
import { useFichaTecnicaDoSheet } from "@/components/planejamento/planejamento-detail/useFichaTecnicaDoSheet";
import { gateEnvioExplosao, pendenciasEnvioExplosao } from "@/components/planejamento/planejamento-detail/ficha/envio-explosao";
import { PedidoSecaoContext, pedidoInicial, proximoPedido, type PedidoSecao } from "@/components/planejamento/planejamento-detail/secoes-abertas";
import { MenuMaisAcoes } from "@/components/planejamento/planejamento-detail/MenuMaisAcoes";
import { HistoricoProdutoSheet } from "@/components/planejamento/HistoricoProdutoSheet";
import { useEnviarExplosao } from "@/components/planejamento/planejamento-detail/useEnviarExplosao";
import { useImportarDados } from "@/components/planejamento/planejamento-detail/useImportarDados";
import { ImportarDadosDialog } from "@/components/desenvolvimento/importar/ImportarDadosDialog";
import { numerarSecoes, selosSecoesSheet, type SecaoSheetKey } from "@/components/planejamento/planejamento-detail/ficha/selos-secoes";
import { requisitosUniao } from "@/components/planejamento/planejamento-detail/ficha/selos-bom";
import { SeloBadge } from "@/components/planejamento/planejamento-detail/ficha/secoes/SeloBadge";
import { SeloObservacoesBadge, SeloProvaBadge, SeloRelacionadoBadge } from "@/components/planejamento/planejamento-detail/SelosAuxiliares";
import { BomSecoes, AvisoDistribuicao } from "@/components/planejamento/planejamento-detail/ficha/secoes/BomSecoes";
import { baseCustoPlanejamento, baseMarkupComMO, estimativaComCustosAdicionais, moEmbutidaDoCusto, previstoDaFicha } from "@/components/planejamento/planejamento-detail/custo-base";
import { somaCustosAdicionais } from "@/lib/custo";
import { artigosTecidoPrincipais, insumoNovo } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import { duplicarCard } from "@/lib/duplicar-card";
import { camposDaRecusaDaPorta, textoBomNaoGravadoNaCopia } from "@/lib/criacao-card-passos";
import { ehLinhaModelista, equipeTemPessoa, equipeVazia, equipeVisivel, TIPO_MODELISTA, TIPOS_COLABORADOR_FIXOS } from "@/lib/equipe/colaboradores";
import {
  alinharIdsEquipe, idsTocadosEquipe, mergeDraftComEquipe, resolverConflitoEquipe, resumoLinhaEquipe, rotuloConflitoEquipe,
} from "@/lib/equipe/merge-equipe";
import { DevEquipeSection, useColaboradoresTodos } from "@/components/planejamento/planejamento-detail/ficha/secoes/DevEquipeSection";
import { ModelistaSecao } from "@/components/planejamento/planejamento-detail/ficha/secoes/ModelistaSecao";
import { CodigosSecao } from "@/components/planejamento/planejamento-detail/codigos/CodigosSecao";
import { useSkusAGravar, useSkusModelo } from "@/components/planejamento/planejamento-detail/codigos/useSkusModelo";
import { useRegerarRef } from "@/components/planejamento/planejamento-detail/codigos/useRegerarRef";
import { seloCodigos } from "@/components/planejamento/planejamento-detail/codigos/sku-card";
import { nadaAGravar, refParaPrevia } from "@/components/planejamento/planejamento-detail/codigos/sku-previa";
import { MotivoCancelamento } from "@/components/planejamento/planejamento-detail/ficha/secoes/MotivoCancelamento";
import { AvisoCamposDev, type MotivoTravaDev } from "@/components/planejamento/planejamento-detail/ficha/secoes/AvisoCamposDev";
import { revendaCampoVisivel } from "@/lib/revenda-config";
import {
  desenvolvimentoCompleto, espelhosDoCard, opcoesOrigem, requeridasPorOrigem, secoesFicha, seloGradeComprado, type EspelhosCard,
} from "@/components/planejamento/planejamento-detail/comprado";
import { AnexosDevCampos } from "@/components/planejamento/planejamento-detail/ficha/secoes/AnexosDevCampos";
// Reuso DIRETO (sem modificar — decisão travada 8): fio de comentários da Prova e bloco de Observações do Dev.
import { ModeloAjustesProvaSection } from "@/components/desenvolvimento/modelo-detail/ModeloAjustesProvaSection";
import { ModeloObservacoes } from "@/components/shared/ModeloObservacoes";
// API pública mantida: a rota `criacao.planejamento.tsx` importa FieldText/FieldSelect DAQUI.
export { FieldText, FieldSelect } from "@/components/planejamento/planejamento-detail/campos";

/* ============ DETALHE (Sheet/Dialog) ============ */

// API pública INALTERADA: `{ modeloId, onClose, onSaved, contexto? }`. Fix do bug do card NOVO (F3.1; R15 da
// F3.0): no 1º Salvar do Dialog "Novo Modelo" o card ganha id e o detalhe REMONTA (key nova) como o Sheet desse
// id — estado limpo, semeado do servidor como qualquer card existente, já com as seções do Dev. Antes o Dialog
// ficava aberto sem id e um 2º Salvar INSERIA de novo (card duplicado). Fica AQUI, não na rota, p/ valer em
// todo caller sem mexer em `criacao.planejamento.tsx` (arquivo da F2). Bônus: se o caller trocar `modeloId`
// sem desmontar, o detalhe remonta em vez de mesclar o card novo no rascunho do anterior.
export function PlanejamentoDetail(props: {
  modeloId: string | null;
  onClose: () => void;
  onSaved: () => void;
  contexto?: ContextoDetalhe;
  /** R14 L3: o host já tem guarda de navegação suja própria (ex.: Integração com campos sujos)? Então o Sheet NÃO
   *  bloqueia a navegação de rota (evita prompt em dobro). Default false: o Sheet bloqueia (`blockNav: dirty`). */
  hostGuardaNavegacao?: boolean;
  /** PR-GRADE-2 — seção que o Sheet abre (e rola até) ao nascer: `grade` (interno) / `grade_revenda` (comprado). Ausente = abertura normal. */
  secaoInicial?: string | null;
}) {
  const [idCriado, setIdCriado] = useState<string | null>(null);
  const id = props.modeloId ?? idCriado;
  return <PlanejamentoDetailConteudo key={id ?? "novo"} {...props} modeloId={id} onCreated={setIdCriado} />;
}

function PlanejamentoDetailConteudo({
  modeloId, onClose: onCloseProp, onSaved, contexto = CONTEXTO_PADRAO, onCreated, hostGuardaNavegacao = false, secaoInicial = null,
}: {
  modeloId: string | null;
  onClose: () => void;
  onSaved: () => void;
  contexto?: ContextoDetalhe;
  hostGuardaNavegacao?: boolean;
  secaoInicial?: string | null;
  /** Card NOVO: chamado com o id depois do INSERT (o wrapper remonta como Sheet desse id). */
  onCreated?: (id: string) => void;
}) {
  // R14 L3: com `blockNav`, o `onClose` do host pode NAVEGAR (ex.: limpa ?modelo= da URL) enquanto `dirty` ainda é true
  // (Descartar, ou fechar após salvar/excluir) — o blocker pediria confirmação DE NOVO. Ao fechar, a navegação passa.
  const fechandoRef = useRef(false);
  const onClose = useCallback(() => { fechandoRef.current = true; onCloseProp(); }, [onCloseProp]);
  // Consome-se sozinho (1 leitura, como o `justClosingRef` do ProdutoAcabadoSheet): nunca vira bypass permanente (B6).
  const navPermitida = useCallback(() => consumirFlag(fechandoRef), []);
  // "Criar produto acabado" fecha pelo MESMO caminho do Voltar/X (pede confirmação se sujo) — o hook é chamado antes do guarda.
  const requestCloseRef = useRef<() => void>(() => {});
  // As 7 listas de opção vêm do hook (cache compartilhado com a página, sem refetch duplo).
  // `artigos` do hook traz a forma completa (com categoria_tecido_id/categorias_tecido, campos
  // que este detalhe não usa) — o antigo `ModeloDialog` recebia `ArtigoOpt[]` na prop, então
  // tratamos igual aqui (ArtigoOpt é subconjunto estrutural; cast preserva o comportamento).
  const { estilistas, linhas, meses, anos, grupos, categorias, artigos: artigosFull } = usePlanejamentoOpts();
  // Lançamento configurável (Cadastro › Atributos): o card guarda o NÚMERO; o select (`ColecaoCampos`, na seção 1) mostra o NOME.
  const { lista: lancamentos, pronto: lancPronto, erro: lancErro, refetch: lancRefetch } = useLancamentoOpcoes();
  const artigos = artigosFull as ArtigoOpt[];

  const isEdit = !!modeloId;
  const qc = useQueryClient();
  const fl = useFieldLabels();
  // Equipe por linha (Task 6): rótulos/resumos do banner de conflito (mesma query do bloco da Equipe — cache compartilhado).
  const { data: colabsEquipe = [] } = useColaboradoresTodos();
  const rotuloDoTipoEquipe = (tipo: string) => ((TIPOS_COLABORADOR_FIXOS as readonly string[]).includes(tipo) ? fl(tipo as "estilista" | "modelista" | "piloteiro") : tipo);
  const nomeColabEquipe = (id: string | null) => colabsEquipe.find((c) => c.id === id)?.nome ?? "(colaborador removido)";
  const { canView, canEdit } = useAuth();
  // Reforço de segurança S3c (P-244 = B): VALOR de M.O. só quem EDITA o Planejamento E vê custos (a mesma regra do servidor).
  const podeEditarMO = podeEditarValorMO(canEdit, canView);
  const podeVerCustos = canView("criacao_planejamento:custos");
  const podeEditarCustos = canEdit("criacao_planejamento:custos");
  // Permissão à parte SÓ p/ editar o preço de venda (banco enforça via trigger fn_modelo_preco_venda_gate).
  // VER o VALOR do preço de venda (varejo) = permissão PRÓPRIA (`veVarejo`, decisão do dono 19/nov), INDEPENDENTE de custos; editar o preço
  // exige a section `editaVarejo`. Custo/estimativa da PrecoTabela FICA em `veCustos`/`podeVerCustos` (o custo NÃO migra).
  const veVarejo = podeVerPrecoVarejo(canView);
  const editaVarejo = podeEditarPrecoVarejo(canEdit); // = criacao_planejamento:preco_venda (o mesmo de antes)
  // ATACADO (produto comprado) = chaves PRÓPRIAS, separadas do varejo (decisão do dono 19/nov): VER atacado e EDITAR atacado. O bloco do comprado
  // (`PrecoRevendaBloco`) mostra "—" SÓ na parte sem permissão (varejo × atacado independentes — o bloco NUNCA some inteiro).
  const veAtacado = podeVerPrecoAtacado(canView);
  const editaAtacado = podeEditarPrecoAtacado(canEdit); // = criacao_planejamento:preco_atacado (tranca no banco, T1)
  const podeAprovarMaoObra = canEdit("producao_servico_aprovacao");
  // F3.1 — campos vindos do Desenvolvimento (decisão F3 #8): EDITAR exige canEdit da página do Dev; sem ela o
  // Salvar OMITE esses campos (`aplicarRegrasCamposDev`). VER (canView) entra com as seções (Task 5).
  const podeEditarDev = canEdit("criacao_desenvolvimento");
  const podeVerDev = canView("criacao_desenvolvimento");
  // F3.6 (seção "4. Códigos" — F3.5b do SKU): SKUs = ver/editar o Planejamento (spec SKU §4.4; o servidor confere no wrapper).
  const podeVerPlanejamento = canView("criacao_planejamento");
  // R9 (Peça Teste): seção com permissão PRÓPRIA — Leitor vê, Editor lança tentativas/datas/aprovação/fornecedor (o servidor confere: portão S3).
  const podeVerPT = canView(PERM_PECA_TESTE);
  const podeEditarPT = canEdit(PERM_PECA_TESTE);
  const podeEditarPlanejamento = canEdit("criacao_planejamento");
  // P-53 A (fix 1, m-3) — a permissão de preço (`criacao_planejamento:preco_venda`) é uma seção À PARTE,
  // mas o Salvar do Planejamento é quem grava o valor digitado — sem TAMBÉM exigir `podeEditarPlanejamento`,
  // quem tem só a seção de preço (mas não edita o Planejamento) via a UI destravada e o Salvar descarta o
  // valor em silêncio (`aplicarRegrasCamposPlanejamento` apaga `preco_venda`/`preco_atacado`/`preco_anterior`
  // do payload) — campo editável que nunca salva. Variável ÚNICA usada na UI (PrecoTabela/PrecoRevendaBloco)
  // E no hook de save (mesmo nome que antes, para não espalhar o `&&` em vários pontos).
  const podeEditarPreco = editaVarejo && podeEditarPlanejamento;
  // Permissão de preço (19/nov, decisão do dono — UNIFORMIZADA nas duas telas): EDITAR o VAREJO do comprado (markup/preço fixo varejo) é SÓ
  // `criacao_planejamento:preco_venda` (= `editaVarejo`, igual ao ProdutoCard). O OU antigo com `criacao_produto_acabado` (S3d C-14/C-15) saiu:
  // quem só tem a página do produto deixa de editar o varejo. O ATACADO tem chave própria (`editaAtacado`). Nome da variável mantido (props/testes);
  // a trava do Planejamento (planBloqueado) segue por fora. O gate de salvar do atacado (payload) é o Task 5.
  const podeEditarPrecoComprado = editaVarejo;
  // RULING T4-D (Task 5): o bloco de preço do comprado SALVA quando a pessoa edita o varejo OU o atacado (não só o varejo) — dentro do save cada canal é
  // filtrado pela sua própria chave (`filtrarRevendaPorPermissao`). Sem o OU, "editar atacado" sozinho seria permissão morta no Sheet do Planejamento.
  const podeSalvarPrecoComprado = editaVarejo || editaAtacado;

  // Colab (spec 2026-08-03, Task 2): o queryFn agora só BUSCA (sem side-effects de setState —
  // roda em TODO refetch, não só na 1ª carga). Seed/merge acontecem no useEffect mais abaixo.
  // F3.1: SUBIU para cá (antes vinha logo antes do merge) — a trava dos campos do Dev, logo abaixo, lê
  // `enviado_cad`, e a F3.2 passa essa trava ao `useFichaTecnica`, chamado ANTES do cálculo de preço e do
  // "não salvo". Mesma queryKey, mesmo queryFn; só a posição (e a ordem dos hooks) mudou.
  const { data: modeloData, isError: modeloErrored, isFetching: modeloFetching, refetch: refetchModelo } = useQuery({
    queryKey: ["modelo", modeloId],
    enabled: !!modeloId,
    queryFn: async () => {
      if (!modeloId) return null;
      // Equipe do card (Cronograma & Pilotos dinâmico): o embed `modelo_colaboradores` vem NA MESMA requisição do card — `rev` e linhas do
      // MESMO instante (a filha sobe o `rev` por gatilho; ler em 2 requisições deixaria `rev` velho com equipe nova). A tabela ainda não está
      // no types.ts gerado (regenera depois) — por isso o `as any`.
      const { data, error } = await (supabase.from("modelos") as any)
        .select("*, modelo_colaboradores(id, tipo, colaborador_id, data, ordem, created_at)")
        .eq("id", modeloId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  // Fechamento de custo/preço (dez/2026, Task 4): os 3 pares `*_fechado_*` vêm no `select("*")` do card (`modeloData`). "Fechado" = `*_fechado_em`
  // não nulo. CUSTO fechado trava a composição (ficha/BOM/CAD/grade/M.O.: ver `useFichaTecnica`, `editorMaoObra`, `PrecoTabela`); PREÇO fechado trava o
  // input daquele preço e o Salvar OMITE a coluna (`usePlanejamentoSave`, junto da trava da Integração). O servidor recusa o resto (gatilhos da Task 3).
  const fechamento = useMemo(() => fechamentoDaLinha(modeloData as Record<string, unknown> | null | undefined), [modeloData]);
  const custoFechado = estaFechado(fechamento.custo);
  // Recebimento confirmado na Expedição (Deploy F / 71º): `trava` = produto INTERNO confirmado (material e grade planejada só-leitura, o Salvar leva só o cabeçalho); `congelada` = confirmado em QUALQUER origem
  // (a Origem não troca). Origem e status do CQ LIDOS DO SERVIDOR por consulta própria (nunca a origem do rascunho): refeita ao voltar o foco e no aviso do canal colab. Só no card existente.
  const expTravaCard = useExpTrava("card", modeloId);
  const varejoFechado = estaFechado(fechamento.preco_varejo);
  const atacadoFechado = estaFechado(fechamento.preco_atacado);
  // Lacrado (dez/2026, Task 6): `modelos.lacrado` (+ `lacrado_em`/`lacrado_por_nome`) vêm no `select("*")` do card (`modeloData`) e NÃO fazem parte do Draft — o botão Fechar/Reabrir (RPC própria) é o único
  // caminho de escrita, o Salvar nunca leva a chave. Card lacrado trava a grade PLANEJADA na tela (`useFichaTecnica`, `GradeRevendaSecao`); o servidor recusa de qualquer jeito.
  const lacre = useMemo(() => lacreDaLinha(modeloData as Record<string, unknown> | null | undefined), [modeloData]);
  const gradeLacrada = isEdit && lacre.lacrado;
  // ── F3.1 — trava dos campos vindos do Desenvolvimento ──────────────────────────────────────────────
  // Pós-Explosão (decisão F3 #1): SÓ nas seções vindas do Dev (Info Gerais/Coleção/Preço/MO/Lançamento seguem
  // livres). "Editar" destrava; Salvar re-trava (paridade com o Dev, ModeloDetailPanel.tsx:1600, :2273,
  // :3191-3194). Sem canEdit do Dev = sempre só-leitura (decisão F3 #8). É a trava ÚNICA da campanha: a F3.2
  // deriva dela a trava do BOM (`motivoTravaDev` → `useFichaTecnica`).
  const enviadoCad = !!(modeloData as any)?.enviado_cad;
  const [editandoDev, setEditandoDev] = useState(false);
  const devBloqueado = !podeEditarDev || (enviadoCad && !editandoDev);
  const motivoTravaDev: MotivoTravaDev = !podeEditarDev ? "sem_permissao" : enviadoCad && !editandoDev ? "enviado" : null;
  // P-53 A (revisão da parte 1, dono 26/set): o Sheet decide POR SEÇÃO pelas DUAS permissões — não herda mais a
  // trava da PÁGINA onde foi aberto (ex.: kanban do Dev). "Nem ganha, nem perde": editável se algum dos 2 Sheets
  // antigos deixava editar. Ver src/components/planejamento/planejamento-detail/permissoes-sheet.ts.
  const perm = resolverPermissoesSheet({ podeEditarPlanejamento, podeEditarDev, devBloqueado });
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  // Fix hidratação (P-57 A): true depois que a 1ª carga de ["modelo", modeloId] semeou o
  // draft (ramo `!baseRef.current` do efeito abaixo). Enquanto false E isEdit, mostra
  // "Carregando o card…" no lugar do corpo e trava o Salvar — sem isso, o usuário edita em
  // cima do `emptyDraft()` e o seed sobrescreve/zera o touched (investigação 26/set, §1.2).
  const [semeado, setSemeado] = useState(false);
  // Corvo (T5): sobe a cada Salvar (início do `aoSalvar`); o corvo só volta a falar depois de um Salvar (e quando as condições do card foram relidas).
  const [salvouEm, setSalvouEm] = useState(0);
  // MO por serviço (spec 2026-08-06): rascunho LOCAL das linhas (VALOR editável) — fora do
  // `draft` principal; persiste no Salvar da página via RPC `salvar_modelo_servico_mo`. O
  // baseline (`moLinhasBase`) é o estado do servidor semeado do resumo; a divergência acende
  // o indicador de "não salvo". Refs p/ leitura síncrona (seed guardada + save mutationFn).
  const [moLinhas, setMoLinhas] = useState<MaoObraEditorLinha[]>([]);
  const [moLinhasBase, setMoLinhasBase] = useState<MaoObraEditorLinha[]>([]);
  const moLinhasRef = useRef(moLinhas); moLinhasRef.current = moLinhas;
  const moBaseRef = useRef(moLinhasBase); moBaseRef.current = moLinhasBase;
  // SKU em PRÉVIA (spec 2026-09-25-sku-previa-regerar §4.2.1 — P-46): o Regerar e o SKU à mão ficam "a gravar" FORA do Draft
  // (como as linhas de MO) — declarado AQUI, antes do `dirty`, que depende dele. Só o Salvar grava (aoSalvar).
  const skusAGravar = useSkusAGravar();
  // "Regerar REF" por card: o estado "REF a gravar" (FORA do Draft, como o `skusAGravar`). Ao iniciar liga o Regerar da prévia de SKUs — então o `dirty` abaixo
  // (`!nadaAGravar(skusAGravar.aGravar)`) já o enxerga. Mudar REF/categoria/sub1 no rascunho CANCELA a prévia (ela é calculada sobre o estado SALVO).
  const regerarRef = useRegerarRef({
    modeloId, aGravar: skusAGravar,
    entrada: { ref: draft.ref, categoria: draft.categoria_principal_id, sub1: draft.subcategoria1_id },
  });
  // Serviços de M.O. JÁ PERSISTIDOS (baseline do servidor) — aprovar/reprovar (RPC imediata) só
  // vale nesses; linha recém-adicionada (só no rascunho) pede Salvar antes (senão "linha não
  // encontrada"). Deriva do baseline, não de `moLinhas`, pra uma linha nova não se auto-habilitar.
  const moLinhasPersistidas = useMemo(
    // Ids das linhas JÁ salvas no banco (multi-instância: aprovar é por id). Linha nova (sem id) fica de fora.
    () => new Set(moLinhasBase.map((l) => l.id).filter((x): x is string => !!x)),
    [moLinhasBase],
  );
  const { dirty: draftDirty, reset: resetDraftBaseline } = useDirtySnapshot(draft);
  // Grupo é transiente (não é coluna do modelo) — filtra as Categorias na cascata.
  const [grupoSel, setGrupoSel] = useState<string | null>(null);

  // Colab (spec 2026-08-03, Task 2 — adoção Plan. Produto; mesmo padrão do piloto OC Tecido
  // e da adoção do Desenvolvimento). Contrato desta tela: UPDATE DIRETO em `modelos` com
  // `.eq("rev", revBase)` — 0 linhas devolvidas = conflito (P0409 sintético).
  // touchedRef: campos ESCALARES do draft que EU editei (diff via setDraftTracked).
  // baseRef/revRef: último "fresh" visto do servidor e o rev otimista da linha.
  const touchedRef = useRef<Set<string>>(new Set());
  // Equipe (Task 6): ids das LINHAS da equipe que EU mexi (editei/adicionei/removi) — `touchedIds`/`removidasIds` do merge por linha
  // (`mergeLinhas`). `touchedRef` guarda só a chave coarse "colaboradores" (selo/guarda de não-salvo).
  const touchedEquipeRef = useRef<Set<string>>(new Set());
  const baseRef = useRef<{ draft: Draft } | null>(null);
  const revRef = useRef<number | null>(null);
  const retryRef = useRef(false);
  // Guarda anti-duplo-clique do save — ref SÍNCRONO (isPending só atualiza no re-render).
  const savingRef = useRef(false);
  // Ajuste (set/2026): mesma guarda pro Duplicar — `duplicate.isPending` só atualiza no
  // próximo render, então um clique duplo rápido dispara 2 `mutate()` antes do 1º re-render
  // marcar `isPending=true` e cria 2 cópias.
  const duplicandoRef = useRef(false);
  const [conflitos, setConflitos] = useState<Conflito[]>([]);
  // Espelho síncrono de `conflitos` p/ o retry do save (roda fora do ciclo de render).
  const conflitosRef = useRef<Conflito[]>([]);
  const [ultimoMerge, setUltimoMerge] = useState<{ atualizados: number; conflitos: Conflito[] } | null>(null);
  const [campoFocado, setCampoFocado] = useState<string | null>(null);
  // Scope do ring de presença auto-instrumentado (cobre todos os campos do sheet — set/2026).
  const colabScopeRef = useRef<HTMLDivElement>(null);
  // Espelho SEMPRE atualizado de `draft` p/ o merge síncrono dentro do onError do save (roda
  // depois de um `await` — nenhuma tecla digitada nessa janela pode se perder; mesma técnica
  // do piloto/Desenvolvimento).
  const draftLiveRef = useRef(draft);
  draftLiveRef.current = draft;

  // Wrapper que DIFERE prev→next e marca o que mudou — os filhos continuam recebendo a mesma
  // assinatura de `setDraft` (mesma técnica do piloto OC Tecido/Desenvolvimento).
  const setDraftTracked: typeof setDraft = (upd) =>
    setDraft((prev) => {
      const next = typeof upd === "function" ? (upd as (p: Draft) => Draft)(prev) : upd;
      for (const k of Object.keys(next) as (keyof Draft)[])
        if (next[k] !== prev[k]) touchedRef.current.add(String(k));
      if (next.colaboradores !== prev.colaboradores) for (const id of idsTocadosEquipe(prev.colaboradores, next.colaboradores)) touchedEquipeRef.current.add(id);
      return next;
    });
  const [confirmDel, setConfirmDel] = useState(false);
  // F3.3 — o "Ver no Desenvolvimento" SAIU (abria um 2º editor do mesmo BOM por cima do card; o Sheet já tem as seções do
  // Dev). Estado dos links "Para enviar, falta…" e da confirmação do envio (a Ficha Técnica do ⋯ tem o hook próprio, abaixo do `dirty`).
  const [pedidoSecao, setPedidoSecao] = useState<PedidoSecao>(() => pedidoInicial(secaoInicial));
  const abrirSecao = (chave: string) => setPedidoSecao((p) => proximoPedido(p, chave));
  // F5-3 — Histórico do produto (Sheet só leitura aberto pelo ⋯). Montado só aberto → nasce limpo a cada abertura.
  const [historicoAberto, setHistoricoAberto] = useState(false);
  const [confirmEnviarExplosao, setConfirmEnviarExplosao] = useState(false);
  // "Cancelar Ordem de Criação" é NEUTRO no menu ⋯ (R7, mockup — sem vermelho), mas é ação sensível:
  // confirma por AlertDialog antes de reverter `ordem_criacao_enviada` (instrução do orquestrador da T9).
  const [confirmCancelarOrdem, setConfirmCancelarOrdem] = useState(false);
  const { isModuleEnabled } = useTenantModules();
  const otbOn = isModuleEnabled("otb");
  // Revenda (Produto Acabado, Task 7): card revenda ganha campo de preço atacado + grade
  // cor×tamanho + atalhos pro planejador Produto Acabado — só quando o módulo está ligado.
  const paOn = isModuleEnabled("produto_acabado");
  // F3.4 — Produto Importado (opt-in, `produto_importado`): Origem "Importado" no Select e a grade/seção do importado.
  const piOn = isModuleEnabled("produto_importado");
  // [modularidade F2, F4a] Explosão = Entrada e Saída (T1: o servidor recusa `enviar_modelo_para_cad` sem E&S): o botão avisa ANTES.
  const requerEs = useRequerModulo("entrada_saida");
  // isRevenda = ESPECÍFICO de revenda (edição de preço atacado/grade via `produtos_acabados`).
  // isComprado = revenda OU importado — a semântica "comprado vs fabricado" (esconder tecido/
  // custo/MO). Importado tem tela própria de edição (`criacao.produto-importado`), então aqui
  // só herda o ESCONDER; nunca entra nos blocos de edição de revenda (`produtos_acabados`).
  // Fix final M4 — card comprado dispara ~14 queries `plan-ficha-*` e pisca "Carregando…" por um instante.
  // Causa: no 1º render o draft é `emptyDraft()` (origem "interno" — modelo-shared.ts), então `isComprado`
  // saía `false` até o `useEffect` de seed (~:603-621) semear `draft` a partir de `modeloData`. `useFichaTecnica`
  // já roda com esse `isComprado` errado ANTES do seed — `habilitada=true` dispara as 5 queries do BOM
  // (`plan-ficha-*`) para um card que É comprado, pisando o "Carregando…" das seções do BOM. Fix: enquanto o
  // draft ainda não foi semeado (`!baseRef.current` — a MESMA flag que o efeito de seed usa pra saber se é a
  // 1ª carga), deriva `isComprado` direto de `modeloData?.origem` (já disponível, sem query nova); depois do
  // seed, `draft.origem` já É o do servidor e os dois caminhos coincidem.
  const isRevenda = draft.origem === "revenda";
  const isComprado = ehOrigemComprada(baseRef.current ? draft.origem : ((modeloData as any)?.origem ?? draft.origem));
  // Fix final ROUND 2, item 4 — M4 sobrou pra quando o cache de `["modelo", id]` está FRIO: com
  // `!baseRef.current` E `modeloData` ainda `undefined` (query em voo, sem dado nenhum no cache),
  // o fallback acima cai em `draft.origem` = `"interno"` (o `emptyDraft()`) — `isComprado=false` por
  // engano, mesmo sendo um card de revenda/importado. `isComprado` (acima) continua servindo o resto
  // do componente (JSX/gate do Duplicar) sem mudar; SÓ o valor que vai para `useFichaTecnica` fica
  // mais estrito: "comprado OU indefinido (1ª carga, cache frio) ⇒ trata como comprado" — a ficha só
  // usa o comportamento INTERNO (grade/CAD do Tecido 1) quando já dá pra confirmar que o modelo é
  // interno (draft semeado OU `modeloData` já chegado).
  // Fix round 1 (M1) — comentário CORRIGIDO: o texto antigo dizia "⇒ NÃO habilita", mas isso ficou
  // FALSO desde a Task 4/F3.4 (`useFichaTecnica.habilitada` não exclui mais `isComprado` — a ficha
  // agora ABRE para o comprado, sem grade própria e sem CAD, conforme decisão F3 #4). `isCompradoParaFicha`
  // não decide "habilita ou não"; decide se `useFichaTecnica` PROJETA o card como comprado (sem grade
  // do Tecido 1, sem CAD gravável) mesmo antes do seed — evita um flash com o comportamento INTERNO
  // (ex.: pré-preenchimento de Tecido 1..N) para um card que É comprado.
  // Card novo (Dialog, sem `modeloId`) não quebra: `useFichaTecnica.habilitada` já exige `isEdit`.
  const isCompradoParaFicha = isComprado || (isEdit && !baseRef.current && !modeloData);
  const navigate = useNavigate();
  const orc = useOrcamento();
  const { data: colecoes = [] } = useQuery({
    queryKey: ["otb-colecoes-opts"],
    enabled: otbOn,
    queryFn: async () => {
      const { data } = await supabase.from("colecoes").select("id, nome, mes_id, ano_id").order("nome");
      return (data ?? []) as { id: string; nome: string; mes_id: string | null; ano_id: string | null }[];
    },
  });
  // Subcoleções da coleção escolhida — viram o dropdown de Subcoleção (OTB ligado).
  const { data: subcolecoesOpts = [] } = useQuery({
    queryKey: ["subcolecoes-opts", draft.colecao_id],
    enabled: otbOn && !!draft.colecao_id,
    queryFn: async () => {
      const { data } = await supabase.from("colecao_subcolecoes").select("nome").eq("colecao_id", draft.colecao_id!).order("ordem");
      return (data ?? []).map((r: any) => r.nome as string);
    },
  });
  // Task 21 (dono, 23/dez: "a data deve mudar sozinha"): trocar a Coleção, a Subcoleção OU o Lançamento troca a Data de Lançamento (planejada) do rascunho pela data
  // do DESTINO inteiro, a mesma regra do Mural; travada (`planBloqueado`) ela não muda. Só pelos Selects de `ColecaoCampos` (com OTB), nunca por efeito.
  const aoTrocarDestino = criarAoTrocarDestino({ draftLiveRef, setDraftTracked, dataTravada: perm.planBloqueado, lancamentos });

  // Estoque por artigo (físico/disponível) para mostrar ao selecionar o tecido.
  const { data: estoqueArr = [] } = useQuery({
    queryKey: ["estoque-tecido-por-artigo"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("estoque_tecido_por_artigo" as any);
      if (error) throw error;
      return (data ?? []) as Array<{ artigo_id: string; fisico_m: number; reservado_m: number; disponivel_m: number }>;
    },
  });
  const estoqueMap = useMemo(
    () => Object.fromEntries(estoqueArr.map((e) => [e.artigo_id, e])),
    [estoqueArr],
  ) as Record<string, EstoqueArtigo>;

  // Subcategorias 1 e 2 (filhas da Categoria) — Setor "Informações Gerais".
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

  // Custo total unitário do modelo (real de Serviços senão previsto de Desenvolvimento).
  const { data: custoData } = useQuery({
    queryKey: ["plan-custo-unit", modeloId],
    enabled: !!modeloId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("custo_unitario_modelos" as any, { _ids: [modeloId] });
      if (error) throw error;
      // null (não undefined): o TanStack recusa `undefined` ("Query data cannot be undefined") — vem sem permissão de custos / modelo apagado.
      return (((data ?? {}) as any)[modeloId as string] ?? null) as { previsto: number; real: number; confirmado: boolean } | null;
    },
  });

  // Categorias de serviço ATIVAS — dropdown "Adicionar serviço" do editor de MO (linhas
  // históricas de categoria já desativada seguem visíveis como linhas, mas não no dropdown).
  const { data: catsServico = [] } = useQuery({
    queryKey: ["cats-servico-ativas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("categorias_terceirizado")
        .select("id, nome, ativo, valor_padrao, exige_peca_teste").order("ordem").order("nome");
      if (error) throw error;
      return (data ?? []) as { id: string; nome: string; ativo: boolean; valor_padrao: number | null; exige_peca_teste: boolean }[];
    },
  });
  // Resumo da MO por serviço (RPC mascara valor/total p/ quem não vê custos; {} p/ quem não vê
  // nem aprova). Semeia `moLinhas` (VALORES + estado por linha) e o gate do botão Lançar.
  const { data: moResumo } = useQuery({
    queryKey: ["mo-resumo", modeloId],
    enabled: !!modeloId,
    queryFn: async () => {
      if (!modeloId) return null;
      const { data, error } = await supabase.rpc("modelo_mo_resumo" as any, { _ids: [modeloId] });
      if (error) throw error;
      return ((data as any)?.[modeloId] ?? null) as
        { estado: string; total: number | null; total_aprovado: number | null; linhas: (MoLinha & { valor: number | null })[] } | null;
    },
  });

  // Cálculo de preço (seção "Preço e Custos"). F3.2 (decisão F3 #6): o `precoInfo` foi para DEPOIS da estimativa
  // — o custo-base agora é real › previsto do BOM › estimativa (ver `custoBase` mais abaixo).
  const custoReal = !!custoData?.confirmado;

  // Composição do custo — MESMA régua do card da lista (criacao.planejamento.tsx:548-567).
  //  • maoObraPlanejada = SEMPRE a M.O. PLANEJADA (Σ modelo_servico_mo = mao_obra_previsto). É o que
  //    o produto REALMENTE tem de M.O.; usada na exibição "M.O. real" da Fase B e no semáforo.
  //    NUNCA mao_obra_real — essa é só serviço EXTERNO ÷ grade e fica 0 quando a M.O. é toda INTERNA
  //    (modelo confirmado), fazendo a M.O. "sumir" (R$ 0,00) apesar de existir — o bug que o dono
  //    pegou no bloco "M.O. que cabe". Ver memória project_custo_calculo_bugs.
  //  • maoObraSetor = a M.O. EMBUTIDA no `.real` (confirmado → mao_obra_real; senão a prevista). Só
  //    esta fecha a soma Materiais + M.O. = Custo total exibido na tabela de Preço (por isso segue aqui).
  const maoObraSetor = Number(custoReal ? (custoData as any)?.mao_obra_real : (custoData as any)?.mao_obra_previsto) || 0;
  // M.O. planejada AO VIVO = Σ do rascunho `moLinhas` (o que se digitou agora, antes de salvar);
  // fallback pro valor salvo do banco (`mao_obra_previsto`) quando o rascunho não tem valores
  // visíveis (só-aprovador mascarado) ou ainda não semeou. Faz a Parte 3 (faixas) e as Obs da M.O.
  // reagirem à edição sem exigir 2 saves (pedido do dono set/2026). 0 é valor válido → `!= null`.
  const maoObraDevLive = moLinhas.some((l) => l.valor != null)
    ? moLinhas.reduce((s, l) => s + (Number(l.valor) || 0), 0)
    : Number((custoData as any)?.mao_obra_previsto) || 0;
  const maoObraPlanejada = maoObraDevLive;

  // loss-geral T9 — % Loss padrão da loja: a linha NOVA (+ aviamento, + insumo, 1º artigo do bloco, "+ Novo") nasce com ele. Lido UMA vez aqui e passado por
  // parâmetro a quem cria linha; `undefined` (carregando/erro) = nasce 0, como antes, onde a pessoa VÊ a linha nascer. Onde a linha nasce sem ela ver
  // ("+ Novo": semente dos insumos padrão e BOM inicial dos tecidos no Salvar) o estado traz `resolvido`/`garantir`: espera a leitura em vez de gravar 0 calado.
  // O espelho em ref é para o Salvar do card novo ler o estado NA HORA (mutationFn).
  const lossEstado = useLossPadraoEstado();
  const lossPadrao = lossEstado.valor;
  const lossPadraoRef = useRef(lossEstado);
  lossPadraoRef.current = lossEstado;
  // F3.2 — BOM do Desenvolvimento no Sheet (Tecidos/Aviamentos/Insumos/Grade + custos do BOM). Hook SEMPRE
  // chamado (regra dos hooks); inerte no card novo, no comprado e sem `canView("criacao_desenvolvimento")`.
  // Trava ÚNICA (R2 do G-plano conjunto): `motivoTravaDev` vem da F3.1 (declarado logo depois das permissões, antes
  // daqui — por isso a query do modelo subiu lá) e já considera o "Editar".
  const ficha = useFichaTecnica({
    modeloId, isEdit, isComprado: isCompradoParaFicha,
    tecidosPlanejados: draft.tecidos_planejados,
    proporcoes: draft.proporcoes,
    custosAdicionais: draft.custos_adicionais,
    setDraftTracked,
    maoObraVivo: maoObraDevLive,
    travaDev: motivoTravaDev,
    // Custo FECHADO trava a composição inteira (Tecidos/Aviamentos/Insumos/Grade/CAD) — decisão do dono (03/dez): nem o CAD mexe no consumo.
    custoFechado,
    // Recebimento CONFIRMADO na Expedição (interno): o mesmo efeito na ficha (BOM, CAD, insumos e grade planejada), MESMO no modo "Editar"; `_bom`, `_etiquetas` e `_cad` vão nulos no Salvar (R2).
    expedicaoTrava: expTravaCard.trava,
    // F3.3 — D2: o CAD só nasce depois da Ordem de Criação. Lê o SERVIDOR (o `enviada` local é declarado mais abaixo).
    ordemEnviada: !!(modeloData as any)?.ordem_criacao_enviada,
    // Fix I-1 (review T3+T7) — a Grade Total sem proporção reparte só entre os tamanhos visíveis do "Tamanho em".
    tamanhoTipo: draft.tamanho_tipo,
    // E1 (delta da sobra) — a proporção do card como o SERVIDOR a tem: a confirmação da sobra só vale com a MESMA proporção.
    proporcoesBase: baseRef.current?.draft.proporcoes ?? null,
    lossPadrao,
    // Lacrado: a grade planejada (interno) e o que a muda no Tecido 1 ficam travados; o comprado tem a trava própria (GradeRevendaSecao).
    gradeLacrada,
  });
  // F3.2 (Task 13) — espelho SÍNCRONO de `ficha` p/ o Duplicar: a `mutationFn` faz um `await` (busca da
  // versão máxima) ANTES de ler `ficha.carregado`/`ficha.estado` — mesma classe de risco que o `fichaRef`
  // do `usePlanejamentoSave.ts` documenta (closure de um render que pode ficar velho durante o `await`,
  // se o componente renderizar de novo nesse meio-tempo). `ficha` some render; a ref garante que o
  // `mutationFn` sempre leia o estado do BOM mais recente na hora de montar a cópia.
  const fichaRef = useRef(ficha);
  fichaRef.current = ficha;
  // Fix round 4 (itens 1 e 2) — decisão F3 #2: qualquer uma das duas permissões de custo libera a
  // visão de custo derivado (sugerido/markup/faixas/"Materiais do BOM"/"Custos do BOM"/MO na Parte 3).
  // `podeVerCustos` = page-level do Planejamento (`criacao_planejamento:custos`); `ficha.podeVerCustos` =
  // `criacao_planejamento:custos` OU `criacao_desenvolvimento:custos` (já é união — ver useFichaTecnica.ts).
  // Usar SEMPRE `veCustos` (não `podeVerCustos` sozinho) onde a tabela/seção decide MOSTRAR custo derivado.
  const veCustos = podeVerCustos || ficha.podeVerCustos;
  const linhaSetor = linhas.find((l) => l.id === draft.linha_id) ?? null;
  // Faixas de markup da Linha (Fase A — só leitura no Sheet). Ideal = `markup`.
  const linhaFaixas = linhaSetor
    ? { min: linhaSetor.markup_min, ideal: linhaSetor.markup, max: linhaSetor.markup_max }
    : null;

  // Custo ESTIMADO (alimenta a seção Preço enquanto o BOM não tem materiais — a antiga "Simulação de
  // custo" foi absorvida ali, set/2026). Deploy C (decisão do dono): a linha "Consumo de tecido" saiu
  // inteira de Preço e Custos; o custo de tecido vem sempre da soma dos tecidos da ficha (previsto) ou
  // do CAD (real). No estimado entram aviamento manual (`custo_simulado.aviamento`), M.O. ao vivo e
  // custos adicionais (`estimativaBase` abaixo).
  const maoObraUsado = maoObraDevLive > 0 ? maoObraDevLive : null;
  const simCalc = custoSimulado({
    aviamento: draft.custo_simulado.aviamento,
    mao_obra: maoObraUsado,
  });

  // F3.2 — decisão F3 #6: o markup e a tabela usam o MESMO custo-base, com selo de 3 estados. Previsto = o do BOM
  // AO VIVO quando a ficha está carregada (e o BOM tem material); senão o salvo (custo_peca_previsto do Dev).
  // Fix round 4 (item 1, IMPORTANTE — vazamento de informação): `custoData` já vem mascarado (`{}`) do RPC
  // `custo_unitario_modelos` sem permissão (invariante #12), mas `ficha.totais`/`simCalc` são calculados NO
  // CLIENTE a partir do BOM/rascunho — sem gate, vazavam sugerido/markup/faixas mesmo sem `veCustos`. Sem
  // `veCustos`: previsto e estimativa caem a 0 ⇒ `custoBase.valor` = 0 (real já vem mascarado do servidor) ⇒
  // `precoInfo` devolve custo/sugerido/markup = 0 ⇒ a tabela mostra "—" em tudo, exatamente como antes da T12.
  // F3.4 — comprado: o previsto é o do SERVIDOR (revenda = unit real + insumos; importado = landed —
  // `_custo_unitario_modelos_core`), nunca o total do BOM da ficha (que agora carrega também p/ comprado).
  // Preço M6: no IMPORTADO a base do markup soma a M.O. ao vivo (real ‖ previsto + M.O.), igual à revenda e ao banco.
  const ehImportadoBase = draft.origem === "importado";
  const previstoCompradoBase = ehImportadoBase ? baseMarkupComMO(custoData?.previsto, maoObraDevLive) : Number(custoData?.previsto) || 0;
  const realServidorBase = ehImportadoBase ? baseMarkupComMO(custoData?.real, maoObraDevLive) : custoData?.real;
  const previstoBase = !veCustos ? 0 : ficha.carregado && !isComprado ? previstoDaFicha(ficha.totais) : previstoCompradoBase;
  // Fix pós-rebase (item 7 — paridade com o Dev): a estimativa SOMA os custos adicionais (`estimativaComCustosAdicionais`,
  // custo-base.ts — `preco.ts`/`custoSimulado` intocados, invariante #8). A tabela mostra as linhas "Custos adicionais"
  // no estimado, então o Custo total fecha.
  const estimativaBase = veCustos ? estimativaComCustosAdicionais(simCalc.total, draft.custos_adicionais) : 0;
  const custoBase = baseCustoPlanejamento({ confirmado: custoReal, realServidor: realServidorBase, previsto: previstoBase, estimativa: estimativaBase });
  const { custo, markupLinha: markup, preco, sugerido: precoSug, efetivo: precoEfetivo, markupReal } =
    precoInfo(custoBase.valor, linhas.find((l) => l.id === draft.linha_id)?.markup, draft.preco_venda, draft.markup_editado);

  // ── Markup AVANÇADO (T8) — sugestão inteligente da MATRIZ no lugar da ,90. SÓ no modo avançado da loja
  // (`tenant_config.markup_modo`): no simples, `sugestao.ativo === false` e NADA abaixo muda (a seção de Preço
  // segue com `precoSug`/placeholder ,90 de hoje, byte a byte). A combinação do card é casada pela coleção do
  // modelo (linha/grupo/categoria/sub1 — cat.tecido é derivada do Tecido 1 e fica de fora, ver o hook); sem
  // combinação salva cai no markup da LINHA (mas a ,90 some mesmo assim no avançado). Custo mascarado (sem
  // permissão) ⇒ `custoBase.valor` 0 ⇒ `sugestaoInteligente` devolve null ⇒ sem faixas (tratado gracioso).
  const { modo: markupModo } = useMarkupModo();
  const sugestaoMk = useSugestaoMarkup({
    modo: markupModo,
    colecaoId: draft.colecao_id ?? null,
    dims: {
      linhaId: draft.linha_id ?? null,
      grupoId: categorias.find((c) => c.id === draft.categoria_principal_id)?.grupo_id ?? null,
      categoriaId: draft.categoria_principal_id ?? null,
      subcategoria1Id: draft.subcategoria1_id ?? null,
    },
  });
  // markup efetivo da sugestão = o da combinação, senão o markup da LINHA (fallback) — a mesma base da ,90.
  const markupSugestao = sugestaoMk.markupCombinacao ?? markup;
  const sugestaoAvancada =
    sugestaoMk.ativo && !isComprado && custoBase.valor > 0
      ? sugestaoInteligente(custoBase.valor, markupSugestao, sugestaoMk.faixas)
      : null;
  // M.O. embutida no custo-base: a real (Serviços ÷ grade) quando confirmado; senão a planejada ao vivo.
  const moEmbutida = moEmbutidaDoCusto({ selo: custoBase.selo, importado: ehImportadoBase, maoObraSetor, maoObraDevLive });
  const materiaisSetor = custo > 0 ? Math.max(0, custo - moEmbutida) : 0;

  // Fase B — M.O. que ainda CABE por faixa = precoBase/markup − materiais. Responde "quanto posso
  // pagar de mão de obra?". BASE = preço EFETIVO (`precoInfo.efetivo`): o preço de venda digitado
  // se houver, SENÃO o sugerido (custo×markup). Decisão do dono (set/2026): a coluna Preço de
  // venda já promete "vazio usa o sugerido" — a M.O. por faixa tem que HONRAR isso e calcular na
  // mesma base, senão fica "—" à toa. (Substitui a decisão antiga de usar só o digitado.) `preco
  // Digitado` fica só p/ a Obs distinguir "usando o sugerido" de "usando o seu preço". Se a base
  // é 0 (sem custo/markup) OU a faixa não tem markup cadastrado, `moPorFaixa` devolve inatingível.
  // MATERIAIS da faixa = tudo que não é M.O.: no REAL, `materiaisSetor` (custo−M.O. embutida); no
  // ESTIMADO, `simCalc.total − M.O.` (= tecido+aviamento AO VIVO) — assim a Parte 3 reage a editar
  // aviamento/consumo/M.O. sem salvar (P4, set/2026), em vez de ficar presa no 0 do custo real.
  const precoVendaDigitado = Number(draft.preco_venda) > 0 ? Number(draft.preco_venda) : 0;
  const precoBaseMO = precoEfetivo;
  const materiaisParaFaixa = materiaisSetor; // F3.2 #6: mesma base do markup (real / previsto / estimado)
  const moMin = moPorFaixa(precoBaseMO, materiaisParaFaixa, linhaFaixas?.min);
  const moIdeal = moPorFaixa(precoBaseMO, materiaisParaFaixa, linhaFaixas?.ideal);
  const moMax = moPorFaixa(precoBaseMO, materiaisParaFaixa, linhaFaixas?.max);
  // Semáforo da M.O. planejada contra os tetos das faixas — 4 estados (até que faixa de markup a
  // M.O. cabe). Compara a M.O. PLANEJADA (o que o produto tem), NÃO a embutida no real (que zera
  // com M.O. interna e daria "0" enganoso).
  const moStatusFaixa = statusMoFaixa(
    maoObraPlanejada,
    moMin.atingivel, moMin.moMax,
    moIdeal.atingivel, moIdeal.moMax,
    moMax.atingivel, moMax.moMax,
  );
  // Custo previsto (p/ o histórico "antes (previsto)" quando o real assume). Só mostra quando o
  // real diverge do previsto (senão é ruído).
  // M6: no importado o previsto comparado com a base JÁ inclui a M.O. (senão 'antes (previsto)' aparece falso).
  const custoPrevisto = ehImportadoBase ? previstoCompradoBase : Number(custoData?.previsto) || 0;

  // Preço ATACADO (revenda, Task 7): mesma função `precoInfo` (intocada), mas com a base
  // sempre em "previsto" — o custo_unitario_modelos.previsto já traz insumos+desconto p/
  // revenda (Task 4) e fica disponível MESMO antes da OC ser recebida (ao contrário de
  // `.real`, que fica null até `oc.status='recebido'` — ver _custo_unitario_modelos_core).
  const custoPrevistoRevenda = Number(custoData?.previsto) || 0;
  // Base do MARKUP de revenda (set/2026): custo material + M.O. (Σ modelo_servico_mo, ao vivo).
  // Espelha o banco (`_pa_recomputar_precos_modelo` soma a MO em v_custo). `custoData.previsto`
  // NÃO inclui a MO (mantém a separação materiais×MO); a MO entra AQUI, só p/ a base do markup.
  const baseRevendaMarkup = custoPrevistoRevenda + (maoObraDevLive || 0);
  // Integridade dos 4 campos de topo (Custo→Preço→Sugerido) da REVENDA (set/2026, pedido do dono):
  // reusa `precoInfo` com a BASE de revenda (previsto+MO, sempre disponível) em vez de `custoData.real`
  // (que fica null até a OC chegar). Cadeia: custo = base; preço = custo × markup da linha; sugerido =
  // arredonda do preço; efetivo = preço de venda se houver, senão o sugerido. Só ilustrativo/read-only
  // — os markups atacado/varejo digitáveis abaixo é que gravam (via a RPC de markup).
  const piRevenda = precoInfo(
    baseRevendaMarkup,
    linhas.find((l) => l.id === draft.linha_id)?.markup,
    draft.preco_venda,
    draft.markup_editado,
  );

  const tenantIdAtivo = useActiveTenantId();
  const keywordsLoja = useKeywordsLoja(tenantIdAtivo); // Keywords (SEO): padrão da loja (o campo só destrava com ele carregado)
  // F3.6 (ruling 1) — a MARCA da loja (`tenants.nome`, não o WISH360) p/ o Título automático da seção 1; mesma query cacheada
  // dos relatórios (useTenantBranding).
  const { nome: nomeLoja } = useTenantBranding();
  // P-146..P-158 + R4 — a VERSÃO ANTERIOR do card (fonte única no SQL, RPC `modelos_versao_anterior`). Só na v2+ SALVA (a v1
  // nunca tem anterior — sem consulta na maioria dos cards); uma Versão digitada e ainda não salva só vale depois do Salvar.
  const versaoSalva = Number((modeloData as { versao?: number } | undefined)?.versao ?? 1);
  const temVersaoAnterior = isEdit && !!modeloId && versaoSalva > 1;
  const versaoAnt = useVersaoAnterior(modeloId && temVersaoAnterior ? [modeloId] : [], temVersaoAnterior);
  const versaoAnterior = temVersaoAnterior && modeloId ? versaoAnt.mapa.get(modeloId) ?? null : null;
  // I1 (revisão front): "carregando" = pedido e ainda sem dado; "erro" = falhou SEM dado em cache (mostra a falha com
  // "Tentar de novo"). Um refetch em segundo plano que falha com dado em cache segue o dado anterior — campo editável.
  const versaoAnteriorCarregando = temVersaoAnterior && versaoAnt.carregando;
  const versaoAnteriorErro = temVersaoAnterior && versaoAnt.erro;
  const tentarVersaoAnterior = versaoAnt.tentarDeNovo;
  // Toggle opt-in (Config da Loja): mostra os 2 blocos de análise de markup por faixa. Default OFF.
  // Reflete no próximo refetch/reabrir do Sheet (config muda raro). Ver [[project_markup_min_ideal_max]].
  const { data: markupFaixaOn = false } = useQuery({
    queryKey: ["tenant-config-markup-analise", tenantIdAtivo],
    enabled: !!tenantIdAtivo,
    queryFn: async () => {
      const { data } = await supabase.from("tenant_config").select("markup_analise_faixa").eq("tenant_id", tenantIdAtivo).maybeSingle();
      return !!data?.markup_analise_faixa;
    },
  });
  // Revenda (Produto Acabado): estado, queries e mutations extraídos na F3.0 para
  // `planejamento-detail/useRevendaPlanejamento.ts` (texto movido). Chamado AQUI — antes dos effects
  // de seed de MO e de merge do colab, como antes (o seed da grade lê `revRef.current`).
  const revenda = useRevendaPlanejamento({
    modeloId, isEdit, isRevenda, paOn, draft, baseRevendaMarkup, categorias,
    qc, navigate, contexto, onClose: () => requestCloseRef.current(),
  });
  const { produtoRevenda } = revenda;
  // C7 (Camada, revenda no Salvar) — espelho SÍNCRONO a cada render (mesmo padrão do `fichaRef`): o `mutationFn` do Salvar lê
  // `revendaSaveRef.current` no ponto síncrono inicial (base congelada) e grava markup/preço fixo da revenda pelas 2 RPCs, só do
  // canal que mudou (`payloadRevendaParaSalvar`). Null = não é revenda / sem produto espelho / sem permissão de preço do comprado.
  // O markup do rascunho só vale como "editado" se DIFERE do efetivo exibido (`markupXBaseRef` = markup do servidor OU o derivado
  // do preço fixo): senão vai o markup do servidor (null com preço fixo) e o helper vê "não mudou" — mandar o derivado como markup
  // limparia o preço fixo do canal (última edição manda).
  const revendaSaveRef = useRef<{
    produtoId: string; base: RevendaBase; rascunho: RevendaRascunho; enviadoAtacado: MarkupEnviado | null; enviadoVarejo: MarkupEnviado | null;
  } | null>(null);
  revendaSaveRef.current =
    isRevenda && revenda.produtoRevenda && podeSalvarPrecoComprado
      ? {
          produtoId: revenda.produtoRevenda.id,
          base: {
            markup_atacado: revenda.produtoRevenda.markup_atacado ?? null,
            markup_varejo: revenda.produtoRevenda.markup_varejo ?? null,
            // 0 = "sem preço" (o servidor grava round(custo×markup,2) = 0 com custo 0): normaliza 0→null como o n1 do importado, senão
            // `0 !== null` (rascunho vazio) vira falso "preço fixo mudou" e a RPC de preço fixo roda em TODO Salvar (sobe o `rev` do produto).
            preco_atacado: (draft.preco_atacado ?? 0) > 0 ? draft.preco_atacado : null,
            preco_venda: (draft.preco_venda ?? 0) > 0 ? draft.preco_venda : null,
          },
          // RULING T4-D: cada canal é filtrado pela SUA chave (varejo × atacado) — o rascunho do canal sem permissão volta à base ("não mudou").
          rascunho: filtrarRevendaPorPermissao(
            {
              markup_atacado: revenda.produtoRevenda.markup_atacado ?? null,
              markup_varejo: revenda.produtoRevenda.markup_varejo ?? null,
              preco_atacado: (draft.preco_atacado ?? 0) > 0 ? draft.preco_atacado : null,
              preco_venda: (draft.preco_venda ?? 0) > 0 ? draft.preco_venda : null,
            },
            {
              markupAtacado: revenda.markupAtacadoInput === revenda.markupAtacadoBaseRef.current
                ? (revenda.produtoRevenda.markup_atacado ?? null) : revenda.markupAtacadoInput,
              markupVarejo: revenda.markupVarejoInput === revenda.markupVarejoBaseRef.current
                ? (revenda.produtoRevenda.markup_varejo ?? null) : revenda.markupVarejoInput,
              precoAtacadoFixo: revenda.precoAtacadoDraft ? Number(revenda.precoAtacadoDraft) || null : null,
              precoVarejoFixo: revenda.precoVarejoDraft ? Number(revenda.precoVarejoDraft) || null : null,
            },
            // Preço FECHADO = canal só-leitura: o rascunho dele volta à base (nunca é enviado; o servidor também recusaria).
            { editaVarejo: podeEditarPrecoComprado && !varejoFechado, editaAtacado: editaAtacado && !atacadoFechado },
          ),
          enviadoAtacado: revenda.enviadoAtacadoRef.current,
          enviadoVarejo: revenda.enviadoVarejoRef.current,
        }
      : null;
  // Integração (F4, spec §6/§8): produto integrável/integrado = campos marcados travados. O BANCO recusa (gatilhos
  // trg_zz_integracao_trava); a tela só espelha — selo no cabeçalho, campos desabilitados, Excluir travado.
  // Fix round 3 (R-6 da re-revisão) — `sempreAoAbrir: true`: SÓ o Sheet do Planejamento (que de fato trava
  // campos e bloqueia Salvar) força o refetch a cada abertura de card EXISTENTE (`isEdit`; o Dialog "Novo card" usa
  // este mesmo componente e não precisa — NF-2 da re-revisão 3) — os outros consumidores futuros
  // (card do Plan. Produto, Produto Acabado/Importado, slot do Plan.Tecido, Dialog "Novo card") usam o
  // default (staleTime 30s) e não pagam um RPC cheio por montagem.
  const estadoIntegracao = useIntegracaoEstado(isEdit ? modeloId : null, { sempreAoAbrir: isEdit });
  const travaIntegracao = colunasTravadas(estadoIntegracao);
  // Deploy E (b): card cujo produto (Acabado/Importado) está em pedido de compra NÃO se exclui (o banco recusa `card_com_oc`). `ocDoCard` = nº da OC (`""` = há OC sem número; `null` = sem OC)
  // e só vale com a leitura em dia: carregando ou com erro, o diálogo de excluir fica travado (`portaoOc`) — a leitura que falha nunca vira "sem OC".
  const cardsComOc = useCardsComOc(isEdit && modeloId ? [modeloId] : []);
  const ocDoCard = modeloId ? (cardsComOc.porId.get(modeloId) ?? null) : null;
  const portaoOc = portaoConferenciaOc(cardsComOc);
  // Task 3 (Salvar por card da revenda): os 4 campos de preço/markup viraram RASCUNHO (sem onBlur→grava); o que difere da base conta como
  // "não salvo" (selo + guarda). Derivado do MESMO ref/helper que o Salvar usa (`payloadRevendaParaSalvar`): sujo = algum grupo (markup/fixo) a gravar.
  // `revendaSaveRef.current` é null fora de revenda/sem produto espelho/sem permissão de preço do comprado → não sujo.
  const revendaDirty = (() => {
    const s = revendaSaveRef.current;
    if (!s) return false;
    const p = payloadRevendaParaSalvar(s.base, s.rascunho, travaIntegracao.has("preco_venda"), s.enviadoAtacado, s.enviadoVarejo);
    return !!(p.markups || p.fixos);
  })();
  // F3.4 — grade cor × tamanho do COMPRADO (revenda E importado), fonte ÚNICA da grade do comprado (decisão F3 #4). Lê o
  // produto da origem SALVA (a do servidor — a troca no Select só vale depois do Salvar). MESMA posição de antes (a grade
  // saiu do `useRevendaPlanejamento`): antes dos effects de seed de MO e do merge do colab (o seed copia `revRef.current`).
  // Nome `origemComprado` (não `origemSalva`) — rebase-cadeia F3.1 FINAL: evita colidir com o `origemSalva` do bloco
  // "Mover para…" do kanban (F3.1 final, mais abaixo neste componente — mesmo nome, escopo/semântica diferentes).
  const origemComprado = String((modeloData as any)?.origem ?? "interno");
  // CAD + status do CQ do modelo — habilita a Data de Lançamento / botão Lançar. E2: declarado AQUI (antes do `useGradeComprado`) porque o servidor também diz grade `real`
  // com o CQ confirmado e nenhum item recebido — `_grade_comprado_dono` não tem EXECUTE para a tela, então a tela lê o mesmo CQ por esta consulta.
  const { data: cqInfo, isLoading: cqInfoCarregando, isError: cqInfoErro } = useQuery({
    queryKey: ["plan-cq", modeloId],
    enabled: !!modeloId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("cad")
        .select("id, controle_qualidade(id, status, status_pos, shooting_variantes), producao_terceirizados(ativo, categorias_terceirizado(etapa)), cad_grades(variante_numero, grades_reais, grade_total_real)")
        .eq("modelo_id", modeloId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  // O MESMO critério do servidor para `real` (`controle_qualidade.status = 'confirmado'`) — não o `cqLiberado` (que ainda exige o Pós, quando há serviço pós-costura).
  const cqBrutoGrade = (cqInfo as any)?.controle_qualidade;
  const cqPreConfirmadoGrade = ((Array.isArray(cqBrutoGrade) ? cqBrutoGrade[0] : cqBrutoGrade)?.status ?? "pendente") === "confirmado";
  // A grade REAL do CAD (`cad_grades.grades_reais`), lida junto do `plan-cq` (uma consulta só): a coluna Real de "Planejada × Real".
  const gradeRealCad = useMemo(() => gradeRealDoCad((cqInfo as any)?.cad_grades), [cqInfo]);
  const gradeComprado = useGradeComprado({
    modeloId, isEdit, origem: origemComprado, moduloOn: origemComprado === "importado" ? piOn : paOn,
    grupos, tenantIdAtivo, revRef,
    // Importado: a célula editada marca a ficha (a grade grava pelo BOM — conferência R5/R5a protege o Salvar).
    aoEditar: origemComprado === "importado" ? () => ficha.marcarGradeExternaEditada() : undefined,
    // E2 — quem manda na grade: custo fechado (só passa adiante) e a leitura do CQ (carregando/erro = só leitura, nunca `livre`).
    custoFechado, cq: { carregando: !!modeloId && cqInfoCarregando, erro: cqInfoErro, confirmado: cqPreConfirmadoGrade, real: gradeRealCad },
  });
  // E2 — ANTES de salvar: cor com a linha fora da proporção do produto não vai ao servidor (ele recusaria `grade_fora_proporcao`). Lido NO INSTANTE do Salvar (ref atualizada a cada
  // render). Só quando a grade foi editada e é a pessoa que manda nela; só as cores cuja linha mudou (as outras seguem como estão, como no servidor).
  const conferirGradeRef = useRef<() => string | null>(() => null);
  conferirGradeRef.current = () => {
    if (!gradeComprado.gradeRevendaDirty || gradeComprado.dono.estado !== "livre") return null;
    let base: Record<number, Record<string, number>> = {};
    try { base = JSON.parse(gradeComprado.gradeRevendaBaseRef.current || "{}"); } catch { base = {}; }
    return conferirProporcaoParaSalvar({
      acessorio: gradeComprado.acessorio, proporcao: gradeComprado.proporcao, base, atual: gradeComprado.gradeRevenda, nomeDaCor: gradeComprado.nomeDaCor,
    });
  };
  // E2 (T9-c) — o NOME da cor na recusa `grade_fora_proporcao` que vem do servidor (a `ordem` da cor do PRODUTO comprado; a ficha do Tecido 1 tem outra numeração). Lido na hora do erro.
  const nomeCorCompradoRef = useRef<(ordem: number) => string>(gradeComprado.nomeDaCor);
  nomeCorCompradoRef.current = gradeComprado.nomeDaCor;
  const {
    gradeRevenda, setGradeRevenda, gradeRevendaBaseRef, gradeRevendaRevRef, gradeRevendaDirty, buildLinhasGradeRevenda,
  } = gradeComprado;
  // ── F3.4 — Origem (decisão F3 #3 + D1; R3/R7 do G-plano F3.4): "Importado" com o módulo; a troca olha o que o card JÁ
  // TEM no servidor. Tecido no BOM (servidor OU já na ficha carregada): tecido reserva estoque — num comprado ficaria
  // escondido reservando.
  const { data: temTecidosServidor = false } = useQuery({
    queryKey: ["plan-origem-tem-tecidos", modeloId],
    enabled: isEdit && !!modeloId,
    queryFn: async () => {
      const { data, error } = await supabase.from("modelo_tecidos").select("id").eq("modelo_id", modeloId as string).limit(1);
      if (error) throw error;
      return (data ?? []).length > 0;
    },
  });
  // R3 — os DOIS espelhos do card (invariante #13), QUALQUER que seja a origem (um card interno pode já ter sido comprado —
  // o produto continua vinculado na tela dele).
  // Fix round 1 (I3) — premissa errada corrigida: `produtos_acabados` TAMBÉM tem `modgate_sel` RESTRICTIVE (módulo
  // `produto_acabado`; `savepoints/.../policies.csv:559`) — sem `paOn`, o SELECT volta vazio SEM erro, exatamente como
  // `produtos_importados`. Lida SÓ com `paOn` (mesmo padrão do `piOn` abaixo); sem `paOn`, `acabado` fica INDETERMINADO
  // (null) — `espelhosDoCard` já trata os dois lados assim. Key ganha `paOn` (prefixo de `piOn`, mesma convenção).
  const qEspelhos = useQuery({
    queryKey: ["plan-origem-espelhos", modeloId, paOn, piOn],
    enabled: isEdit && !!modeloId,
    queryFn: async (): Promise<EspelhosCard> => {
      let acabados: { ocs: { id: string }[] | null }[] | null = null;
      if (paOn) {
        const pa = await (supabase.from("produtos_acabados" as any) as any)
          .select("id, ocs:ocs_p_acabado_itens(id)")
          .eq("modelo_id", modeloId);
        if (pa.error) throw pa.error;
        acabados = pa.data ?? [];
      }
      let pi: { ocs: { id: string }[] | null }[] | null = null;
      if (piOn) {
        const r = await (supabase.from("produtos_importados" as any) as any)
          .select("id, ocs:ocs_importado_itens(id)")
          .eq("modelo_id", modeloId);
        if (r.error) throw r.error;
        pi = r.data ?? [];
      }
      return espelhosDoCard({ acabados, importados: pi });
    },
  });
  const origemOpcoesBase = opcoesOrigem({
    isEdit, salva: origemComprado, atual: draft.origem, piOn,
    temTecidos: temTecidosServidor || (ficha.carregado && ficha.estado.blocks.some((b) => !!b.artigo_id)),
    // Carregando ou com erro ⇒ null ⇒ nenhuma troca no escuro (falha fechada).
    espelhos: qEspelhos.data ?? null,
    // R7 — a ficha projeta pela origem do RASCUNHO e a grade segue a SALVA: trocar com edição pendente deixaria a referência
    // do BOM calculada com a OUTRA projeção ("Tecidos & BOM" falso). Sem edição, a referência re-baseia sozinha.
    edicaoPendente: ficha.tocado || gradeComprado.gradeRevendaDirty,
    // R1 — recebimento confirmado na Expedição: a origem não troca (a salva segue valendo).
    congelada: expTravaCard.congelada,
  });
  // E2 (T3-n1) — com OC encomendada OU grade recebida (item recebido, ou CQ confirmado) a Origem não troca mais; a leitura que falhou ou ainda carrega também segura a troca (nunca `livre`).
  // O motivo é o do servidor (`origem_com_oc`). Só as opções DIFERENTES da salva e da atual: o valor atual nunca trava.
  const origemOpcoesLista = isEdit && ["revenda", "importado"].includes(origemComprado) && gradeComprado.dono.estado !== "livre"
    ? origemOpcoesBase.map((o) => (o.value === origemComprado || o.value === draft.origem ? o : {
      ...o, disabled: true,
      motivo: gradeComprado.dono.estado === "erro" ? TEXTO_NAO_CARREGOU_GRADE : gradeComprado.dono.estado === "carregando" ? "Conferindo o produto vinculado…" : TEXTO_ORIGEM_COM_OC,
    }))
    : origemOpcoesBase;
  // urg R2 T12 (P-306 B) — Dialog "Novo Modelo": seção "Insumos" pré-preenchida com os insumos padrão da loja. É um RASCUNHO (nada grava
  // antes do Salvar): `insumosNovos` guarda as linhas editáveis; a semente é a base do "não salvo", que só acende
  // quando a pessoa mexe. Só origem interna; o Salvar espera a lista carregar (P-57) e erro de rede trava com "Tentar de novo".
  // H1 (fix round 1): o rascunho só nasce de uma leitura FEITA DEPOIS de abrir (nunca do cache da abertura anterior).
  const {
    padrao: insumosPadrao, rows: insumosNovos, setRows: setInsumosNovos, rowsRef: insumosNovosRef,
    dirty: insumosNovosDirty0, mudarLinha: mudarInsumoNovo, lossSementeRef,
  } = useInsumosNovosRascunho(!isEdit, lossEstado);
  const secaoInsumosNovo = estadoSecaoInsumosNovo({
    isEdit, origem: draft.origem, carregando: insumosPadrao.carregando, erro: insumosPadrao.erro, lojaPronta: !!tenantIdAtivo,
  });
  const insumosNovosDirty = secaoInsumosNovo.visivel && insumosNovosDirty0;
  // Dirty combinado: draft OU linhas de MO OU grade revenda divergem do baseline (mantidos em
  // baselines INDEPENDENTES — cada um re-semeia no seu próprio momento, sem corrida de ordem
  // entre os carregamentos assíncronos).
  // F3.6 (Parte A — spec §5.1): a Mão de obra deixa de ser seção no Sheet e vira o bloco da linha "Mão de obra" DENTRO de
  // "Preço e Custos"; a condição de exibir é a MESMA de antes (ver custos OU aprovar; comprado só com o card salvo).
  const moBlocoVisivel = (!isComprado ? true : isEdit) && (veCustos || (isEdit && podeAprovarMaoObra));
  // R9 (reforma por TIPO) — o fornecedor da peça teste é da TENTATIVA: o editor da M.O. e a seção não se espelham mais.
  const exigePecaTestePorTipo = new Map(catsServico.map((c) => [c.id, !!c.exige_peca_teste]));
  // Peça Teste (R9): o rascunho da seção vive aqui (nada grava antes do Salvar); `pt.pecaTesteSave` entra na cadeia do Salvar do card.
  // R11 — mini explosão (1 peça) de cada tentativa: o cálculo nasce da FICHA do Sheet; `pt` usa o mesmo cálculo para o `confere` do Salvar.
  // A mini só carrega (RPC de estoque + variantes) quando há Peça Teste de fato: algum serviço da M.O. (salva ou no rascunho) exige peça teste, ou o
  // servidor já devolveu trilha. Sem isso, abrir qualquer card varreria o estoque da loja à toa. `ptTemTrilha` espelha `pt.estado` (declarado abaixo,
  // pois o `pt` consome a `miniEx`): a trilha que passa a existir no meio da sessão religa o `enabled`.
  const [ptTemTrilha, setPtTemTrilha] = useState(false);
  const algumServicoExigePT = [...moLinhas, ...moLinhasBase].some((l) => !!l.categoria_terceirizado_id && exigePecaTestePorTipo.get(l.categoria_terceirizado_id));
  const miniEx = useMiniExplosao({ modeloId, habilitado: isEdit && podeVerPT && (ptTemTrilha || algumServicoExigePT), ficha, tamanhoTipo: draft.tamanho_tipo });
  const pt = usePecaTeste({ modeloId, habilitado: isEdit, podeEditar: podeEditarPT, mini: miniEx });
  // linhas de M.O. do RASCUNHO cujo tipo exige peça teste mas que o servidor ainda não conhece como trilha (linha NOVA ou de tipo trocado e ainda
  // não salvo): "Salve o card para lançar…". Um nome por tipo (2 linhas do mesmo tipo = 1 trilha).
  const ptLinhasNovas: string[] = [];
  if (isEdit && podeVerPT && pt.estado) {
    const jaTem = new Set(pt.estado.trilhas.map((t) => t.categoria_id));
    const vistos = new Set<string>();
    for (const l of moLinhas) {
      const c = l.categoria_terceirizado_id;
      if (!c || !exigePecaTestePorTipo.get(c) || jaTem.has(c) || vistos.has(c)) continue;
      vistos.add(c);
      ptLinhasNovas.push(catsServico.find((x) => x.id === c)?.nome ?? l.nome ?? "serviço");
    }
  }
  const ptTrilhasN = pt.estado?.trilhas.length ?? 0;
  useEffect(() => { setPtTemTrilha(ptTrilhasN > 0); }, [ptTrilhasN]);
  const dirty = draftDirty || !moLinhasEqual(moLinhas, moLinhasBase) || gradeRevendaDirty || ficha.dirty || !nadaAGravar(skusAGravar.aGravar) || insumosNovosDirty || revendaDirty || pt.dirty;
  const { requestClose, confirm } = useUnsavedGuard({ dirty, onClose, blockNav: !hostGuardaNavegacao, navPermitida });
  requestCloseRef.current = requestClose;
  // Ficha Técnica (menu ⋯): vale p/ todo card SALVO; ANTES da Explosão lê o que está SALVO, então com alteração não salva (o MESMO `dirty` do selo
  // e do guard, mais o pré-preenchimento do Tecido Planejado que o próximo Salvar grava — `bomPrefillPendente`, lido no clique) o clique avisa e não imprime; o `PrintFicha` só monta no 1º clique (card não enviado). Depois da Explosão nada muda (lê o CAD).
  const fichaTecnica = useFichaTecnicaDoSheet({
    isEdit, modeloId, enviadoCad, dirty,
    pendenteDeGravar: () => fichaRef.current.save.bomPrefillPendente(),
  });
  const setSim = (patch: Partial<CustoSimInput>) =>
    setDraftTracked((d) => ({ ...d, custo_simulado: { ...d.custo_simulado, ...patch } }));

  // Preço para venda é PLACEHOLDER (mostra o sugerido); só vira valor real se o usuário
  // digitar. Não auto-preenche o draft (isso causava o flip-flop preenchido↔placeholder).
  // O preço efetivo já cai no sugerido via precoInfo quando o campo está vazio.

  // "Ordem de Criação enviada" = gate p/ o Desenvolvimento (botão, não mais o status).
  const [enviada, setEnviada] = useState(false);
  // "Lançado" = gate p/ Lançamentos (botão, após CAD + CQ confirmado).
  const [lancado, setLancado] = useState(false);

  // CAD + status do CQ do modelo (`cqInfo`, query `plan-cq`) — declarado MAIS ACIMA, junto do `useGradeComprado` (E2: o CQ confirmado também faz a grade do comprado ser `real`).
  // Lançar exige Pré confirmado E (se há serviço pós-costura) Pós confirmado — mesmo
  // gate do Direcionamento (predicado único em @/lib/cq-status).
  const cqConfirmado = cqLiberado(cqInfo as any);
  // [modularidade P-252 A] o CQ só é exigido para Lançar se a loja tem o módulo Produção (o servidor decide igual:
  // `lancar_modelo`); sem Produção basta a mão de obra aprovada e a data.
  const cqExigido = isModuleEnabled("producao");

  // MO por serviço (spec 2026-08-06): semeia `moLinhas` do resumo do servidor. GUARDADA — se o
  // usuário tem edições locais de VALOR não salvas (moLinhas ≠ moLinhasBase), um refetch em
  // background (foco de janela / invalidação pós-aprovação) NÃO sobrescreve o rascunho; só
  // (re)semeia quando o rascunho de MO está limpo. Mesma proteção do merge do draft colab.
  useEffect(() => {
    if (!moResumo) return;
    const seed = (moResumo.linhas ?? []).map((l) => ({
      id: (l as any).id ?? null,
      categoria_terceirizado_id: l.categoria_terceirizado_id ?? null,
      nome: l.nome, valor: l.valor ?? null, aprovado: l.aprovado ?? null, motivo_reprovacao: l.motivo_reprovacao ?? null,
      empresa_id: l.empresa_id ?? null, empresa_nome: l.empresa_nome ?? null, // [urg R4] fornecedor de serviço da linha
    })) as MaoObraEditorLinha[];
    if (!moLinhasEqual(moLinhasRef.current, moBaseRef.current)) return; // preserva edições não salvas
    setMoLinhas(seed); setMoLinhasBase(seed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moResumo]);

  // Gate do botão Lançar: liberada = sem serviço OU todas as linhas aprovadas. Derivado das
  // linhas LOCAIS (`estadoMO`) — reflete aprovações imediatas sem esperar o refetch do resumo.
  const moEstadoLocal = estadoMO(moLinhas);
  // Contas certas item 8 (P-163 A): linha aprovada com valor/serviço mudado e AINDA NÃO salvo conta como pendente — o
  // Salvar a reabre no servidor; sem isto o Lançar (que não passa pelo Salvar) lançaria com a M.O. antiga aprovada.
  const moReabreAoSalvar = moLinhas.some((l) => l.id != null && moLinhaVaiReabrir(l, moLinhasBase.find((b) => b.id === l.id)));
  // [R12 Sheet] O servidor já libera o card quando a versão não ficou mais cara (`custo_terceirizados_aprovado` = true com linha de
  // M.O. ainda pendente) e `lancar_modelo`/kanban leem esse flag. O gate daqui olha as linhas; sem isto o Lançar continuaria pedindo M.O.
  // Só vale sobre o estado SALVO: com M.O. editada e não salva (ou reprovação recém-feita) o flag está velho e NÃO libera.
  const custoLiberadoAuto = moLiberadaPorCustoAuto({
    flagServidor: (modeloData as any)?.custo_terceirizados_aprovado, linhas: moLinhas, linhasBase: moLinhasBase, reabreAoSalvar: moReabreAoSalvar,
  });
  const maoObraPendente = (!(moEstadoLocal === "sem_servico" || moEstadoLocal === "aprovada") || moReabreAoSalvar) && !custoLiberadoAuto;

  // Aprovar/reprovar POR SERVIÇO (RPC `aprovar_servico_mo`, gated no servidor por
  // `producao_servico_aprovacao`). Ação imediata (não entra no Salvar da página). Patch LOCAL
  // das linhas (preserva os VALORES não salvos; atualiza aprovado/motivo) + re-sync da rev do
  // colab (o rollup no banco bumpa `modelos.rev` — sem re-hidratar `revRef`, o próximo Salvar
  // do card daria P0409 falso).
  const aprovarServicoMO = useMutation({
    mutationFn: async ({ linhaId, aprovado, motivo }: { linhaId: string; aprovado: boolean; motivo?: string }) => {
      const { error } = await supabase.rpc("aprovar_servico_mo" as any, {
        _modelo_id: modeloId, _linha_id: linhaId, _aprovado: aprovado, _motivo: motivo ?? null,
      });
      if (error) throw error;
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.aprovado ? "Mão de obra aprovada." : "Mão de obra reprovada.");
      const patch = (ls: MaoObraEditorLinha[]) => ls.map((l) =>
        l.id === vars.linhaId
          ? { ...l, aprovado: vars.aprovado, motivo_reprovacao: vars.aprovado ? null : (vars.motivo ?? null) }
          : l);
      setMoLinhas(patch); setMoLinhasBase(patch);
      // Invalidations compartilhadas c/ a mutation da lista (`aprovarServicoMOLista`, spec
      // 2026-08-11 Task 2) — mesma função, não duplicar a lista de queryKeys.
      invalidarAposAprovarMO(qc, modeloId!);
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Não foi possível atualizar a mão de obra.")),
  });

  // ── F3.1 — etapa do kanban + campos vindos do Desenvolvimento ──────────────────────────────────────
  // Etapa do kanban (estado SALVO) + config da loja: coluna efetiva, gate do campo REF (refCampoVisivel, com
  // a posição DERIVADA quando a chave está ligada — decisão 10) e Reprovado (Motivo do Cancelamento).
  const kanbanCard = useFichaKanban({ modeloId, modeloData, enviada, lancado });
  // REF editável = a seção "Códigos" (F3.6) mostra o campo (etapa configurada) e os campos do Dev estão livres.
  const refEditavel = isEdit && !devBloqueado && kanbanCard.refNaEtapa && !travaIntegracao.has("ref");
  // Comprado (revenda/importado) segue a config "Fluxo de Revenda" da loja (decisão F3 #8; paridade com
  // ModeloDetailPanel.tsx:1574). Interno vê tudo.
  const campoVisivelDev = (key: string) => !isComprado || revendaCampoVisivel(kanbanCard.revendaCfg, key);
  // "Mover para…" do selo (a etapa fica FORA do Salvar — decisão 13).
  const moverEtapa = useMoverEtapa(modeloId, tenantIdAtivo);
  // F3.6 — matriz de SKUs do card (RPC `skus_modelo`, F3.5a) + 1ª geração pós-Salvar (R12). SKU em PRÉVIA: a prévia usa a REF que
  // o Salvar vai gravar (a do rascunho só quando ela vai no payload — refEditavel) e o "Tamanho em" do rascunho (vai sempre).
  const skus = useSkusModelo(modeloId, isEdit && !!modeloId && podeVerPlanejamento, podeEditarPlanejamento && !travaIntegracao.has("sku"), {
    refPrevia: regerarRef.pendente?.refNova ?? refParaPrevia({ refVaiNoSalvar: refEditavel, refRascunho: draft.ref, refSalva: (modeloData as any)?.ref ?? "" }),
    tamanhoTipo: draft.tamanho_tipo,
    aGravar: skusAGravar,
  });

  // Colab (spec 2026-08-03, Task 2): 1ª carga semeia como sempre; refetch (Realtime/foco de
  // janela invalidando ["modelo", modeloId]) faz MERGE 3-vias em vez de sobrescrever o
  // rascunho às cegas — mesmo padrão do piloto OC Tecido / adoção do Desenvolvimento.
  useEffect(() => {
    if (!modeloData) return;
    const freshDraft = draftFromModeloRow(modeloData);
    // Equipe: o servidor recria as linhas a cada Salvar (ids novos) — o `fresh` volta a casar com a base (`alinharIdsEquipe` =
    // `reconciliarIdsEquipe` + inserção/remoção no meio), senão o refetch do PRÓPRIO Salvar apareceria como "alguém mudou a Equipe" e o
    // merge por linha (`mergeLinhas`, por id) veria "tudo removido + tudo novo". Só quando já há base (a 1ª carga semeia com os ids do servidor).
    if (baseRef.current) freshDraft.colaboradores = alinharIdsEquipe(freshDraft.colaboradores, baseRef.current.draft.colaboradores);
    const freshRev = (modeloData as any).rev ?? null;

    if (!baseRef.current) {
      // 1ª carga: seed normal (mesmo comportamento de antes do piloto).
      baseRef.current = { draft: freshDraft };
      revRef.current = freshRev;
      setDraft(freshDraft);
      setSemeado(true);
      resetDraftBaseline(freshDraft);
      // Pré-seleciona o Grupo da categoria carregada (deriva de categorias_produto.grupo_id).
      setGrupoSel(categorias.find((c) => c.id === (modeloData as any).categoria_principal_id)?.grupo_id ?? null);
      setEnviada(!!(modeloData as any).ordem_criacao_enviada);
      setLancado(!!(modeloData as any).lancado);
      touchedRef.current = new Set();
      touchedEquipeRef.current = new Set();
      conflitosRef.current = [];
      setConflitos([]);
      return;
    }

    // Rev igual ao último que processei = nada aconteceu desde então (refetch duplicado/foco
    // de janela sem UPDATE real) — no-op, nem olha o draft.
    if (freshRev === revRef.current) return;

    // `ordem_criacao_enviada`/`lancado` são geridos por mutations PRÓPRIAS (`enviar`/`lancar`,
    // classe b — ver comentário nelas) fora do touched/merge do Draft; sempre adotam o valor do
    // servidor (idempotente, sem conflito a resolver aqui).
    setEnviada(!!(modeloData as any).ordem_criacao_enviada);
    setLancado(!!(modeloData as any).lancado);

    const baseAntiga = baseRef.current.draft;
    const md = mergeDraftComEquipe({ base: baseAntiga, draft, fresh: freshDraft, touched: touchedRef.current, touchedIdsEquipe: touchedEquipeRef.current });
    const draftMudou = md.atualizados.length > 0 || md.conflitos.length > 0;
    // Linha da equipe em conflito NÃO avança a base: o próximo merge recalcula o conflito com o valor mais novo (conflitos-pendentes.ts).
    baseRef.current = { draft: { ...freshDraft, colaboradores: baseSemAvancarEmConflito(baseAntiga.colaboradores ?? [], freshDraft.colaboradores, md.conflitos) } };
    revRef.current = freshRev;

    // ⚠️ Um save do OUTRO USUÁRIO pode disparar mais de 1 evento UPDATE em sequência; passadas
    // SEGUINTES à que achou o conflito comparam `base` (já avançado) com o MESMO `fresh` → 0
    // diffs nessa passada (`draftMudou=false`) — NÃO sobrescreve `conflitos`/`ultimoMerge` aqui
    // (senão apagaria em silêncio um conflito real ainda não resolvido pelo usuário; mesmo
    // guard `semResultado` do piloto).
    // F3.2 — o rev mudou (save de outra pessoa, eco do meu, ou ação MINHA que mexe em `modelos` — Mover para…, Ordem,
    // Lançar, aprovar MO): sem BOM tocado ⇒ recarrega o BOM (o baseline acompanha); com BOM tocado ⇒ a ficha CONFERE se
    // o BOM do servidor mudou de verdade e só então acende "Tecidos & BOM" (R5 — o eco das próprias ações é ignorado).
    // Vale mesmo se o draft escalar não mudou (Dev :838-843).
    ficha.colab.aoMudarNoServidor();
    if (!draftMudou) return;

    setDraft(md.valor);
    conflitosRef.current = md.conflitos;
    setConflitos(md.conflitos);
    setUltimoMerge({ atualizados: md.atualizados.length, conflitos: md.conflitos });
    // Categoria pode ter sido adotada em silêncio (não tocada) ou mantida "minha" (conflito) —
    // `md.valor` já reflete a decisão certa; recomputa o Grupo (filtro transiente) a partir dela.
    if (md.valor.categoria_principal_id !== draft.categoria_principal_id) {
      setGrupoSel(categorias.find((c) => c.id === md.valor.categoria_principal_id)?.grupo_id ?? null);
    }
    // Nada tocado pelo usuário: seguro re-baselinar o guarda de "não salvo" (o draft inteiro
    // acabou de virar o estado do servidor, então não há nada "não salvo" de verdade) — sem
    // isso, um espectador que não editou nada veria "alterações não salvas" por um merge
    // silencioso. Com algo tocado, NÃO re-baseliza (o indicador precisa continuar apontando
    // que ainda falta Salvar).
    if (touchedRef.current.size === 0) resetDraftBaseline(md.valor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeloData]);

  // Lacrado (I1) — OUTRA pessoa fechou o produto enquanto esta tela tinha grade, proporção ou cores do Tecido 1 NÃO salvas. Sem isto a célula digitada fica presa (travada), o Salvar INTEIRO é
  // recusado pelo servidor (`lacrado_grade_travada`) e o Reabrir pede "salve antes". Devolve SÓ essa parte ao servidor; consumo, aviamentos e o resto do rascunho ficam. Declarado DEPOIS do efeito
  // do merge (acima: ele já adotou o `rev` novo e conferiu o BOM) e separado dele de propósito — o merge sai cedo quando o `rev` não mudou; esta volta olha só a virada aberto → lacrado.
  const lacreVistoRef = useRef<{ id: string | null; lacrado: boolean } | null>(null);
  // O lacre de AGORA (M-f): a devolução espera releituras; se o produto foi reaberto no meio, as partes que ainda não voltaram desistem.
  const lacreAgoraRef = useRef(lacre.lacrado);
  lacreAgoraRef.current = lacre.lacrado;
  useEffect(() => {
    if (!isEdit || !semeado) return;
    const visto = lacreVistoRef.current;
    lacreVistoRef.current = { id: modeloId, lacrado: lacre.lacrado };
    // 1ª leitura deste card (ou o Sheet abriu JÁ lacrado): é o ponto de partida, não há o que desfazer.
    if (!visto || visto.id !== modeloId || visto.lacrado || !lacre.lacrado) return;
    const f0 = fichaRef.current;
    const proporcaoMexida = touchedRef.current.has("proporcoes");
    const gradeCompradoMexida = isComprado && gradeRevendaDirty;
    if (!f0.tocado && !f0.confirmGrade && !proporcaoMexida && !gradeCompradoMexida) return;

    const porNome = lacre.porNome;
    // N-3: o nome do produto vai no aviso (a devolução espera releituras e o Sheet pode fechar antes dela acabar) — lido AGORA, não depois da espera.
    const nomeProduto = draftLiveRef.current.nome;
    // Proporção mora no rascunho do card (não na ficha): volta ao que o servidor tem, sai do "mexido por mim" e do conflito, e o "não salvo" acompanha quando nada mais foi mexido.
    let proporcaoDesfeita = false;
    if (proporcaoMexida && modeloData) {
      const servidorProp = draftFromModeloRow(modeloData).proporcoes;
      proporcaoDesfeita = !proporcoesIguais(draftLiveRef.current.proporcoes, servidorProp);
      touchedRef.current.delete("proporcoes");
      if (conflitosRef.current.some((c) => c.path === "proporcoes")) {
        conflitosRef.current = conflitosRef.current.filter((c) => c.path !== "proporcoes");
        setConflitos(conflitosRef.current);
      }
      if (proporcaoDesfeita) {
        setDraft((d) => ({ ...d, proporcoes: servidorProp }));
        draftLiveRef.current = { ...draftLiveRef.current, proporcoes: servidorProp };
      }
      if (touchedRef.current.size === 0) resetDraftBaseline({ ...draftLiveRef.current, proporcoes: servidorProp });
    }
    void (async () => {
      // M-i: uma falha aqui não pode virar rejeição sem tratamento (a tela já fez a parte síncrona e o resto continua como a pessoa digitou).
      try {
        let ficha1: FichaDevolvidaPeloLacre = { grade: false, cores: false, dialogoCancelado: false, digitadoGrade: false, digitadoCores: false };
        if (!isComprado && (f0.tocado || f0.confirmGrade)) ficha1 = await f0.colab.reverterPeloLacre();
        // A marca "grade mexida" do #Erro era desta proporção (a grade da ficha, quando mudou, já limpou a sua).
        if (proporcaoDesfeita && !ficha1.grade) fichaRef.current.colab.limparMarcaGrade();
        // M-f: a grade do comprado só volta se o produto SEGUE fechado depois da espera (a ficha já confere o mesmo). A proporção, acima, é síncrona: não espera nada.
        const compradoDesfeito = gradeCompradoMexida && lacreAgoraRef.current ? await gradeComprado.recarregarDoServidor(() => lacreAgoraRef.current) : false;
        const voltou = oQueVoltouPeloLacre({ proporcaoDesfeita, ficha: ficha1, compradoDesfeito });
        if (voltou) toast.warning(textoDesfeitoPeloLacre(porNome, { ...voltou, nome: nomeProduto }));
      } catch (e) {
        console.error("[lacrado] não deu para devolver o que estava na tela ao que está salvo", e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lacre.lacrado, semeado, modeloId]);

  const uploadMutation = useMutation({
    mutationFn: async ({ file, key }: { file: File; key: "fotos_modelo" | "fotos_referencia" }) => {
      const path = await uploadFile(file, key);
      return { path, key };
    },
    onSuccess: ({ path, key }) => setDraftTracked((d) => ({ ...d, [key]: [...d[key], path] })),
    onError: (e: any) => toast.error(mensagemErro(e)),
  });

  const uploadDesenho = useMutation({
    mutationFn: async (file: File) => uploadFile(file, "desenho_tecnico"),
    onSuccess: (path) => setDraftTracked((d) => ({ ...d, desenho_tecnico_url: path })),
    onError: (e: any) => toast.error(mensagemErro(e)),
  });

  const uploadCroqui = useMutation({
    mutationFn: async (file: File) => uploadFile(file, "croqui"),
    onSuccess: (path) => setDraftTracked((d) => ({ ...d, croqui_url: path })),
    onError: (e: any) => toast.error(mensagemErro(e)),
  });

  // Ficha de Medida (veio do Dev — F3.1): MESMO caminho do Dev, `<tenant>/fichas/<modeloId>/<uuid>-<nome>`
  // (ModeloDetailPanel.tsx:2654-2659). Só no card existente (a seção só aparece com isEdit).
  const uploadFicha = useMutation({
    mutationFn: async (file: File) => uploadFile(file, `fichas/${modeloId}`),
    onSuccess: (path) => { setDraftTracked((d) => ({ ...d, ficha_medida_url: path })); toast.success("Ficha enviada"); },
    onError: (e: any) => toast.error(mensagemErro(e)),
  });

  // Salvar re-trava os campos do Dev quando o card já foi enviado à Explosão (paridade com o Dev,
  // ModeloDetailPanel.tsx:2273) e avisa o container (lista por baixo). SKU em PRÉVIA (spec 2026-09-25-sku-previa-regerar §4.2.5
  // e §6): o modelo JÁ foi gravado; agora os SKUs "a gravar" (`aplicarAGravar` — a prévia vista, assinatura conferida no
  // servidor) e, se não falharem, a 1ª geração automática (`gerarSeFaltar`, só num card que continua sem NENHUM SKU — P-50 A).
  // Fix 1 (T5, revisão Opus C1) — a suspeita do adendo original (inverter a ordem porque um digitado num card virgem
  // "roubava" a 1ª geração das outras linhas) tinha uma saída MELHOR do que inverter a ordem: card VIRGEM com algo "a
  // gravar" usa modo 'criar' na prévia E no aplicar (useSkusModelo.ts) — um plano só, automáticas + digitado, sem
  // depender de duas chamadas separadas. Com isso a ordem aplicarAGravar → gerarSeFaltar (a do spec) volta a ser
  // correta: card virgem SEM nada "a gravar" continua caindo no `gerarSeFaltar` (P-50 A); card virgem COM algo "a
  // gravar" já sai gerado por inteiro do `aplicarAGravar` (modo 'criar'), e o `gerarSeFaltar` que roda depois não
  // encontra mais nada pendente (não repete trabalho, `deveGerarPrimeiraVez` já dá false). Erro no `aplicarAGravar`
  // (`"falhou"`) NÃO tenta a 1ª geração — evita rodar sobre um estado que a prévia não confirmou. Aguardado pelo
  // usePlanejamentoSave: o Salvar segue "salvando" até os dois passos terminarem.
  const aoSalvar = async () => {
    setSalvouEm((n) => n + 1);
    setEditandoDev(false);
    onSaved();
    // P-146/P-155 B: a Versão (ou o preço/título que as versões seguintes herdam) pode ter mudado neste Salvar.
    void qc.invalidateQueries({ queryKey: ["versao-anterior"] });
    if (!isEdit) return;
    // "Regerar REF" pendente: UMA RPC atômica (REF + SKUs no mesmo passo) NO LUGAR de `aplicarAGravar`. Falha = nada do Regerar REF foi gravado e a prévia fica
    // (com o erro em PT); sucesso = limpa o pendente e deixa o merge 3-vias/retry do Salvar absorver o `rev` novo.
    const pendente = regerarRef.atual();
    if (pendente) {
      regerarRef.marcarGravando(true);
      try {
        const rr = await skus.aplicarRegerarRef({ refNova: pendente.refNova, confirmaManual: pendente.confirmaManual });
        if (rr === "ok") {
          regerarRef.limpar();
          await skus.gerarSeFaltar();
        }
      } finally {
        regerarRef.marcarGravando(false);
      }
      return;
    }
    const r = await skus.aplicarAGravar();
    if (r !== "falhou") await skus.gerarSeFaltar();
  };

  // Salvar (+ retry/merge do P0409) — extraído na F3.0 para `planejamento-detail/usePlanejamentoSave.ts`
  // (texto movido; os refs/estados abaixo continuam daqui e vão com os MESMOS nomes).
  // CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 9) — o card SALVO + a config da loja para a PRÉVIA do Salvar (lido na hora do clique, por ref) e o aviso fixo da etapa (conta ao vivo, pelo rascunho).
  // Só decide com a config e as condições PRONTAS (`exigidosDoCard`); carregando ou com erro de leitura NÃO bloqueia nem avisa — o banco decide.
  const obrigCfg = useObrigConfig(tenantIdAtivo);
  const obrigRef = useRef<ContextoObrig | null>(null);
  obrigRef.current = isEdit && modeloId
    ? {
      pronto: obrigCfg.pronto, erro: obrigCfg.erro, cfg: obrigCfg.cfg, kanbanCfg: kanbanCard.kanbanCfg,
      modelo: { ...kanbanCard.modeloKanban, status_planejamento: kanbanCard.statusPlanejamento },
      cond: kanbanCard.cond, condProntas: kanbanCard.condProntas, tenantId: tenantIdAtivo,
    }
    : null;
  // A entrada da prévia (o rascunho contra o card salvo) é montada UMA vez por cálculo, só quando alguma das duas contas precisa (o aviso fixo do Salvar e a lista "Para enviar, falta"); as duas diferem só nos `exigidos`.
  // O cálculo (serializa o BOM, monta o cabeçalho, compara a M.O.) fica num `useMemo`: só refaz quando algo que ele lê muda, não a cada render (digitação, popover…). `obrigRef.current` acima é montado dos MESMOS
  // campos listados aqui (`obrigCfg`, `kanbanCard`); a base do rascunho e a referência do BOM vêm de refs, então entram pelo VALOR lido neste render (`baseDraft`, `bomBaseObrig`).
  const baseDraft = baseRef.current?.draft;
  const bomBaseObrig = ficha.save.bomBaseline?.() ?? null;
  // O PREÇO do card comprado conta no aviso ao vivo do mesmo jeito que na prévia do Salvar (Task 9B-3): quem digitou o preço e ele vai no `_preco` do Salvar não fica com o aviso "falta Preço" aceso enquanto o Salvar passa. É a MESMA
  // decisão (`montarPrecoComprado`) e a MESMA tradução (`precoNoSalvarDe`) que o Salvar usa, com o rascunho de agora; entra no `useMemo` abaixo só como 2 booleanos (o objeto do ref muda a cada render). O mesmo valor serve a lista do
  // envio: o Enviar salva antes, e o preço digitado já vai nesse Salvar.
  const precoAoVivo = isEdit && ehOrigemComprada(draft.origem)
    ? precoNoSalvarDe(montarPrecoComprado({
      savedId: modeloId, d: draft, piOn, podeEditarPreco, podeEditarAtacadoImportado: !!editaAtacado && podeEditarPlanejamento, travaIntegracao,
      travaFechamento: colunasTravadasPorFechamento(fechamento), precoBase: { venda: baseDraft?.preco_venda, atacado: baseDraft?.preco_atacado }, revendaCongelada: revendaSaveRef.current,
    }))
    : null;
  const precoVendaAoVivo = !!precoAoVivo?.venda;
  const precoAtacadoAoVivo = !!precoAoVivo?.atacado;
  const { faltamAoVivo, obrigFaltandoEnvio, decididasAoVivo } = useMemo(() => {
    let entradaObrigCache: EntradaPrevisao | null | undefined;
    const montarEntradaObrig = (exigidos: string[], condSalva: Record<string, boolean>): EntradaPrevisao | null => {
      if (entradaObrigCache === undefined) {
        if (!baseDraft || !ficha.carregado) entradaObrigCache = null;
        else {
          const comprado = ehOrigemComprada(draft.origem);
          entradaObrigCache = entradaDoSalvar({
            exigidos, condSalva,
            header: montarHeaderDoSalvar(draft, {
              podeEditarDev, refEditavel, podeEditarPlanejamento, origemComprada: comprado, editaVarejo: podeEditarPreco, editaAtacado,
            }),
            base: baseDraft as unknown as Record<string, unknown>,
            bom: { gravar: ficha.podeEditar, snapshot: snapshotBom(ficha.estado), snapshotBase: bomBaseObrig, estado: ficha.estado },
            colaboradores: { enviados: podeEditarDev ? draft.colaboradores : null, base: baseDraft.colaboradores },
            // a M.O. conta pela MESMA função do Salvar (`moGravaNoSalvar`): quem não vê custos não a grava, então ela não conta como mudança
            mo: { enviadas: moLinhas, grava: moGravaNoSalvar({ custoFechado, podeEditarMO, veCustos, enviadas: moLinhas, base: moLinhasBase }) },
            gradeComprado: comprado ? { grava: gradeRevendaDirty, total: buildLinhasGradeRevenda().reduce((t, g) => t + (Number(g.grade_total) || 0), 0) } : null,
            comprado,
            precoNoSalvar: precoVendaAoVivo || precoAtacadoAoVivo ? { venda: precoVendaAoVivo, atacado: precoAtacadoAoVivo } : null,
          });
        }
      }
      return entradaObrigCache ? { ...entradaObrigCache, exigidos, condSalva } : null;
    };
    const faltamSalvar = faltamAoVivoNoCard(obrigRef.current, "salvar", montarEntradaObrig) as string[] | null;
    const faltamEnvio = faltamAoVivoNoCard(obrigRef.current, "envio", montarEntradaObrig) ?? [];
    // O que o RASCUNHO decide agora (uma unidade dele difere do card salvo): a recusa do Salvar lembra isso para só sair quando o rascunho assumir o campo, nunca por herdar a `cond` salva (M-5)
    const entradaAoVivo = entradaObrigCache as EntradaPrevisao | null | undefined;
    return {
      faltamAoVivo: faltamSalvar,
      // Os campos que o ENVIO à Explosão cobra e o rascunho ainda deixa vazios (só com "Exigir também ao enviar" ligado): entram na lista "Para enviar, falta". Conta AO VIVO, não a `cond` salva (o Enviar salva primeiro).
      obrigFaltandoEnvio: faltamEnvio,
      decididasAoVivo: entradaAoVivo ? condicoesRecalculadas(entradaAoVivo) : ([] as string[]),
    };
  // `buildLinhasGradeRevenda` é só `linhasGradeComprado(gradeRevenda)` (função nova a cada render): a dependência de verdade é `gradeRevenda`, que está na lista.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isEdit, modeloId, obrigCfg.pronto, obrigCfg.erro, obrigCfg.cfg, kanbanCard.kanbanCfg, kanbanCard.cond, kanbanCard.condProntas, kanbanCard.statusPlanejamento,
    kanbanCard.modeloKanban.origem, kanbanCard.modeloKanban.status_desenvolvimento, kanbanCard.modeloKanban.ordem_criacao_enviada, kanbanCard.modeloKanban.lancado,
    draft, baseDraft, bomBaseObrig, ficha.carregado, ficha.podeEditar, ficha.estado, podeEditarDev, refEditavel, podeEditarPlanejamento, podeEditarPreco, editaAtacado,
    moLinhas, moLinhasBase, podeEditarMO, veCustos, custoFechado, gradeRevenda, gradeRevendaDirty, precoVendaAoVivo, precoAtacadoAoVivo,
  ]);
  const { save, handleSave, salvarAntes, dialogoSobra, recusaObrig, dicaCadastro } = usePlanejamentoSave({
    conferirGradeRef, nomeCorCompradoRef,
    modeloId, isEdit, isRevenda, paOn, piOn, podeEditarPreco, podeEditarPrecoAtacado: editaAtacado, podeVerCustos, podeEditarMO, podeEditarDev, podeEditarPlanejamento, categorias,
    refEditavel, travaIntegracao, revendaSaveRef,
    draft, setDraft, draftLiveRef,
    touchedRef, touchedEquipeRef, baseRef, revRef, retryRef, savingRef, conflitosRef, setConflitos, setUltimoMerge,
    setEnviada, setLancado,
    moLinhasRef, moBaseRef, setMoLinhasBase,
    gradeRevenda, setGradeRevenda, gradeRevendaDirty, gradeRevendaBaseRef, gradeRevendaRevRef, buildLinhasGradeRevenda,
    // F3.4 — a grade do IMPORTADO grava pelo BOM (a da revenda por `salvar_grade_revenda`). Origem SALVA (a da grade).
    gradeCompradoPeloBom: origemComprado === "importado",
    qc, onSaved: aoSalvar, onCreated, ficha: ficha.save, resetDraftBaseline, obrigRef,
    insumosIniciaisRef: insumosNovosRef,
    lossPadraoRef,
    lossSementeRef,
    // R9 — Peça Teste: etapa do Salvar logo DEPOIS da M.O.; `somentePecaTeste` = quem só edita a seção (grava SÓ ela, sem tocar o resto do card).
    pecaTeste: pt.pecaTesteSave,
    somentePecaTeste: perm.sheetSomenteLeitura && podeEditarPT,
  });
  // E2 (T9-A-5) — a OC (ou o recebimento) chegou AO VIVO com a grade desta tela editada e NÃO salva: o servidor passa a mandar na grade, os campos travam e o Salvar do card seria recusado inteiro
  // (`grade_pela_oc` / `grade_real_existe`, "tudo ou nada"). Mesma saída do lacre: SÓ a grade volta ao que o servidor tem e a pessoa é avisada (o resto do rascunho fica). Um Salvar em voo espera terminar
  // (descartar no meio diria "desfeito" de um Salvar que ia dar certo; se ele for recusado, `save.isPending` volta a false e este efeito roda de novo). Depois do descarte `gradeRevendaDirty` é false: uma vez só.
  const donoAoVivo = gradeComprado.dono.estado;
  const donoOcNumeroAoVivo = gradeComprado.dono.ocNumero;
  // T9-M-2: o dono pode mudar DURANTE a releitura (a OC é desligada de novo). Como o lacre, confere depois da espera: se o dono já não é `oc`/`real`, a grade digitada fica (não desfaz nada).
  const donoAgoraRef = useRef({ estado: donoAoVivo, ocNumero: donoOcNumeroAoVivo });
  donoAgoraRef.current = { estado: donoAoVivo, ocNumero: donoOcNumeroAoVivo };
  useEffect(() => {
    if ((donoAoVivo !== "oc" && donoAoVivo !== "real") || !gradeRevendaDirty || save.isPending) return;
    const nome = draftLiveRef.current.nome;
    void (async () => {
      try {
        const mudou = await gradeComprado.recarregarDoServidor(() => donoAgoraRef.current.estado === "oc" || donoAgoraRef.current.estado === "real");
        // O aviso nomeia o dono de DEPOIS da espera (pode ter passado de `oc` para `real`).
        const dono = donoAgoraRef.current;
        if (mudou && (dono.estado === "oc" || dono.estado === "real")) toast.warning(textoGradeDescartadaPeloDono(dono.estado, nome, dono.ocNumero));
      } catch (e) {
        console.error("[grade do comprado] não deu para devolver a grade ao que está salvo", e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [donoAoVivo, gradeRevendaDirty, save.isPending]);
  // A recusa do Salvar lembra o que o rascunho decidia QUANDO ela chegou (o render em que `recusaObrig` muda): sai do aviso só quando o rascunho assumiu o campo (ver `avisoDoSalvar`), nunca por herdar a `cond` salva.
  const recusaObrigMemoriaRef = useRef<{ recusa: string[]; decididas: string[] } | null>(null);
  if (recusaObrig === null) recusaObrigMemoriaRef.current = null;
  else if (recusaObrigMemoriaRef.current?.recusa !== recusaObrig) recusaObrigMemoriaRef.current = { recusa: recusaObrig, decididas: decididasAoVivo };
  // F3.3 — Enviar à Explosão (Dev :2402-2433): Salvar + `enviar_modelo_para_cad`; pós-envio re-trava e avisa a lista.
  const enviarExplosao = useEnviarExplosao({
    modeloId, qc,
    // R11 — o "Salvar por dentro" do Enviar não pergunta: se esse Salvar estornaria a baixa da peça teste, recusa e manda usar o Salvar (com a confirmação).
    salvarAntes: async () => {
      if (pt.pecaTesteSave.estornosPendentes().length > 0) throw new Error("Há um estorno de baixa da peça teste pendente — clique em Salvar e confirme antes de enviar à Explosão.");
      await salvarAntes();
    },
    draftLiveRef,
    bloqueioModulo: requerEs.ok ? null : requerEs.motivo,
    onEnviado: () => { setEditandoDev(false); onSaved(); },
  });
  // F3.3 — Importar dados (Dev :2328-2400): staging no rascunho/BOM/CAD (só o Salvar grava); obs. do bloco grava na hora.
  const importar = useImportarDados({ modeloId, ficha, draft, setDraftTracked, qc, gradeLacrada });

  // Fix final (F3.1, item 3) — card NOVO: entre o clique em Salvar e o Sheet remontar com o id
  // criado (`onCreated`, key nova no `PlanejamentoDetail` acima), o que se digita no formulário
  // é perdido — o componente inteiro desmonta/remonta. Trava o formulário com `<fieldset
  // disabled>` SÓ nesta janela (card NOVO + 1º save em voo) e mostra "Salvando…" — evita a
  // digitação perdida em vez de tentar preservá-la através da remontagem. Não afeta o card
  // existente: `isEdit` já é `true` ali, então `salvandoNovo` nunca liga.
  const salvandoNovo = !isEdit && save.isPending;

  // Resolve um conflito de campo escalar: "usar o novo" aplica `dele` no rascunho e tira o
  // campo do `touched` (senão o próximo merge o trataria como editado por mim de novo);
  // "manter meu" só descarta o aviso — o valor local prevalece e SEGUE touched.
  const resolverConflito = (c: Conflito, useDele: boolean) => {
    // Conflito de LINHA da equipe (`linha:<id>`): "usar o novo" troca/remove/restaura só ESSA linha; "manter meu" não mexe no rascunho.
    // Nos dois casos a base da linha passa a ser o que o servidor tem (senão o próximo merge recriaria o mesmo conflito).
    if (c.path.startsWith("linha:")) {
      const id = c.path.slice("linha:".length);
      const r = resolverConflitoEquipe({ linhas: draftLiveRef.current.colaboradores ?? [], conflito: c, usarNovo: useDele });
      if (useDele) {
        setDraft((d) => ({ ...d, colaboradores: resolverConflitoEquipe({ linhas: d.colaboradores ?? [], conflito: c, usarNovo: true }).linhas }));
        draftLiveRef.current = { ...draftLiveRef.current, colaboradores: r.linhas };
        if (r.destocar) touchedEquipeRef.current.delete(id);
      }
      if (baseRef.current) {
        baseRef.current = { draft: { ...baseRef.current.draft, colaboradores: baseComLinhaResolvida(baseRef.current.draft.colaboradores ?? [], id, c.dele as any) } };
      }
    } else if (useDele) {
      setDraft((d) => ({ ...d, [c.path]: c.dele }));
      touchedRef.current.delete(c.path);
    }
    setConflitos((prev) => {
      const next = prev.filter((x) => x.path !== c.path);
      conflitosRef.current = next;
      return next;
    });
    setUltimoMerge((prev) => {
      if (!prev) return prev;
      const conflitosRestantes = prev.conflitos.filter((x) => x.path !== c.path);
      if (conflitosRestantes.length === 0 && prev.atualizados === 0) return null;
      return { ...prev, conflitos: conflitosRestantes };
    });
  };
  // Resolução GENÉRICA a partir do ColabBanner (mesmo padrão do piloto/Desenvolvimento): todo
  // conflito ganha "manter meu · usar o novo" — sem isso o guard do save deadlockaria em
  // campos sem UI de resolução inline.
  const resolverPorPath = (path: string, escolha: "meu" | "dele") => {
    // F3.2 — conflito de SEÇÃO do BOM: "manter meu" fecha o aviso (o próximo Salvar sobrescreve); "usar o novo"
    // descarta as edições do BOM e recarrega do servidor (Dev :1819-1838).
    if (path === "secao:bom") { ficha.colab.resolverConflitoBom(escolha === "meu"); return; }
    const c = conflitos.find((x) => x.path === path);
    if (c) resolverConflito(c, escolha === "dele");
  };

  // Colab: canal por modelo — o registroId vai DENTRO do canal (nunca ler old_record).
  // Qualquer UPDATE na linha `modelos` (inclusive um save de outro usuário) dispara
  // `onMudancaServidor`, que invalida a query e deixa o useEffect de merge acima reconciliar.
  // Fix final (F3.1): também invalida `["plan-kanban-cond", modeloId]` (key do
  // `useFichaKanban.ts:65`) — sem isso, as condições do "Mover para…" e o gate da REF ficavam
  // com o cache velho até um refetch manual quando OUTRA pessoa salvava o modelo.
  const { presentes, presenceKey } = useColabRegistro({
    canal: modeloId ? `colab:modelo:${modeloId}` : null,
    tabela: "modelos",
    registroId: modeloId,
    // + o CQ do CAD: confirmar/desmarcar o recebimento na Expedição trava/destrava o card ao vivo.
    tabelasExtra: (cqInfo as { id?: string } | null | undefined)?.id ? [{ tabela: "controle_qualidade", filtroColuna: "cad_id", valor: (cqInfo as { id: string }).id }] : undefined,
    onMudancaServidor: () => {
      invalidarExpTrava(qc, modeloId);
      qc.invalidateQueries({ queryKey: ["plan-cq", modeloId] });
      qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
      qc.invalidateQueries({ queryKey: ["plan-kanban-cond", modeloId] });
      // F3.6 — REF/grade/variantes mudaram no servidor ⇒ a matriz de SKUs relê.
      qc.invalidateQueries({ queryKey: ["plan-skus", modeloId] });
      // SKU em prévia — a prévia relê com o que a outra pessoa salvou (REF/"Tamanho em"/grade).
      qc.invalidateQueries({ queryKey: ["plan-skus-previa", modeloId] });
    },
    campoFocado,
  });
  // Co-edição ao vivo (Onda 3): lock por campo + espelho do valor digitado, no MESMO canal do useColabRegistro
  // (nenhum canal novo). O overlay é só DOM/visual — nunca entra no rascunho nem no que o Salvar grava
  // (teste-guarda tests/unit/planejamento-coedicao-salvar.test.ts).
  const { locks, valorAoVivoPorPath, anunciarLock, emitirValor } = useCoedicaoAoVivo({
    chave: modeloId ? `colab:modelo:${modeloId}` : null,
    meuKey: presenceKey,
  });
  useEffect(() => {
    const scope = colabScopeRef.current;
    if (scope) aplicarCoedicao(scope, locks, valorAoVivoPorPath, presenceKey, Date.now());
  }, [locks, valorAoVivoPorPath, presenceKey]);
  // Presença por campo com NOME + COR (estilo Sheets, set/2026): o anel/rótulo sai do
  // <ColabPresenceOverlay> montado no fim do sheet — auto-instrumentado, cobre TODOS os campos
  // (o foco vira `campoFocado` via `pathDoElemento` no onFocusCapture do container).

  // Enviar/Cancelar Ordem de Criação: gate explícito pro Desenvolvimento (independe do Salvar).
  // Colab (Task 2): classe b — ação pontual de 1 campo (2, atômicos no mesmo payload), singular
  // e idempotente (enviar de novo com o mesmo `send` não muda nada); não compete com edições de
  // outros campos do rascunho. SEM trava de `rev`.
  const enviar = useMutation({
    mutationFn: async (send: boolean) => {
      if (!modeloId) throw new Error("Salve o modelo primeiro.");
      const payload = send
        // Status ao enviar: `aprovado` FICA `aprovado` (não rebaixa); qualquer outro vira `planejado` (o gate já exigiu planejado/aprovado).
        ? { ordem_criacao_enviada: true, ordem_criacao_enviada_at: new Date().toISOString(), status_planejamento: statusAoEnviarOrdem(draft.status_planejamento) }
        : { ordem_criacao_enviada: false, ordem_criacao_enviada_at: null };
      // Fix m1 (corrida no Cancelar Ordem) — o AlertDialog já re-checa `enviado_cad` no CLIQUE (acima), mas
      // sobra a janela ENTRE esse re-check e este UPDATE (outra pessoa envia à Explosão bem no meio). Sem
      // `.eq("enviado_cad", false)`, o UPDATE cancelaria a Ordem de um card que acabou de sair pro Desenvolvimento
      // via Explosão — mesma classe de corrida que o P0409 cobre no Salvar, mas esta mutation não tem `rev`.
      let query = supabase.from("modelos").update(payload).eq("id", modeloId);
      if (!send) query = query.eq("enviado_cad", false);
      const { data, error } = await query.select("id");
      if (error) throw error;
      if (!send && (data ?? []).length === 0) {
        // 0 linhas = o `.eq("enviado_cad", false)` não bateu: o card foi enviado à Explosão no meio do caminho.
        // MESMO toast PT que o re-check do "Sim, cancelar" já usa (não duplicar mensagem).
        throw new Error("ENVIADO_NO_MEIO");
      }
    },
    onMutate: (send: boolean) => setEnviada(send),
    onError: (e: any, send: boolean) => {
      setEnviada(!send);
      // Fix m1 — 0 linhas afetadas pelo `.eq("enviado_cad", false)`: mesmo toast PT do re-check do "Sim,
      // cancelar" + invalida o modelo (o card já está enviado; o card/menu precisam refletir isso).
      if (e?.message === "ENVIADO_NO_MEIO") {
        toast.error("Este card já foi enviado à Explosão — a Ordem de Criação não pode mais ser cancelada.");
        qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
        return;
      }
      // Religar a Ordem de Criação não move o card: se o banco recusa por campo obrigatório (`obrigatorios_faltando_mover`, julgado no commit), a frase é "Para continuar, preencha: …", não "Para sair desta etapa".
      toast.error(mensagemErroAoContinuar(e, "Erro"));
    },
    onSuccess: (_d, send: boolean) => {
      toast.success(send ? "Ordem de Criação enviada" : "Envio cancelado");
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
    },
  });

  // Lançar/Cancelar: gate explícito pro Lançamentos (independe do Salvar). Persiste a
  // Data de Lançamento junto (o usuário pode não ter clicado em Salvar).
  const lancar = useMutation({
    mutationFn: async (send: boolean) => {
      if (!modeloId) throw new Error("Salve o modelo primeiro.");
      // Pré-checagens de UX (mensagem imediata); o SERVIDOR re-valida em lancar_modelo.
      if (send) {
        const faltas = bloqueiosLancar({ cqExigido, cqLiberado: cqConfirmado, moAprovada: !maoObraPendente, temData: !!draft.data_lancamento_real, moReabreAoSalvar });
        if (faltas.length > 0) throw new Error(faltas[0]);
      }
      // Gate REAL no servidor (CQ liberado + valor de serviço aprovado + data). Ao lançar,
      // a RPC também limpa o #Erro de 'lancamentos' (setado quando o CQ foi desmarcado antes).
      const { error } = await supabase.rpc("lancar_modelo" as any, {
        _modelo_id: modeloId,
        _data_lancamento: send ? draft.data_lancamento_real : null,
        _send: send,
      });
      if (error) throw error;
    },
    onMutate: (send: boolean) => setLancado(send),
    onError: (e: any, send: boolean) => { setLancado(!send); toast.error(mensagemErro(e, "Erro")); },
    onSuccess: (_d, send: boolean) => {
      toast.success(send ? "Modelo lançado" : "Lançamento cancelado");
      qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
      qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      qc.invalidateQueries({ queryKey: ["lancamentos-cards"] });
      qc.invalidateQueries({ queryKey: ["sidebar-badges"] });
    },
  });
  // [camada C2 · P-263 A] "Cancelar Lançamento" desfaz: pede "Tem certeza?" antes. "Lançar" segue direto (Seção 2 não implementada).
  const { pedir: pedirConfirmacao, dialog: dialogConfirmacao } = useConfirmacao(lancar.isPending);
  // [R11 · estorno da baixa da Peça Teste] o clique do Salvar pergunta ANTES de enviar qualquer coisa quando o Salvar vai estornar a baixa de
  // estoque de uma mini (Data de saída apagada, ou mini mudada com a data = estorna e refaz). Cancelar = nada é enviado; Confirmar = o Salvar normal.
  const { pedir: pedirEstorno, dialog: dialogEstorno } = useConfirmacao();
  const salvarComConfirmacaoPT = () => salvarComConfirmacaoEstorno(pt.pecaTesteSave, pedirEstorno, handleSave);
  // [Regerar REF] com SKUs em conflito na prévia, o clique do Salvar pergunta ANTES de enviar qualquer coisa (o conflito não é regerado — fica como está).
  const { pedir: pedirRegerarRef, dialog: dialogRegerarRef } = useConfirmacao();
  // Fechamento de custo/preço (Task 4): 4 ações numa mutation só; REABRIR O CUSTO pergunta antes (reabre também os preços fechados). Reabrir um preço
  // e fechar não perguntam. O diálogo renderiza FORA de qualquer <fieldset disabled> (junto dos outros, no fim do conteúdo).
  const fechamentoMut = useFechamento(modeloId);
  const tzLoja = useStoreTimezone();
  const { pedir: pedirReabrirCusto, dialog: dialogReabrirCusto } = useConfirmacao(fechamentoMut.isPending);
  const aoAcaoFechamento = (a: AcaoFechamento) => {
    if (a.tipo === "reabrir_custo") {
      pedirReabrirCusto({ ...textoReabrirCusto({ precosFechados: qtdPrecosFechados(fechamento) }), onConfirmar: () => fechamentoMut.mutate(a) });
      return;
    }
    fechamentoMut.mutate(a);
  };
  // Quem pode fechar/reabrir: a permissão nova E editar o Planejamento (o servidor confere as duas: `_seg_exige_pagina` + `_pode_editar_preco`).
  const permiteFecharCusto = isEdit && podeEditarPlanejamento && podeFecharCusto(canEdit);
  const permiteFecharPreco = isEdit && podeEditarPlanejamento && podeFecharPreco(canEdit);
  // Lacrado (Task 6): Fechar e Reabrir PERGUNTAM antes (o diálogo renderiza FORA dos fieldsets, junto do `dialogReabrirCusto`). `_rev_base` = o `rev` que a tela mostra (outra pessoa salvou = P0409).
  const lacradoMut = useLacrado(modeloId);
  const { pedir: pedirLacrado, dialog: dialogLacrado } = useConfirmacao(lacradoMut.isPending);
  const aoAcaoLacrado = (acao: AcaoLacrado) => {
    const rev = revRef.current ?? Number((modeloData as { rev?: number } | null | undefined)?.rev ?? 0);
    pedirLacrado({ ...(acao === "fechar" ? TEXTO_FECHAR_LACRADO : TEXTO_REABRIR_LACRADO), onConfirmar: () => lacradoMut.mutate({ acao, rev }) });
  };
  const salvarComConfirmacaoRegerar = () => {
    const nConflitos = regerarRef.pendente && skus.previa ? skus.previa.nConflitos : 0;
    if (nConflitos > 0) pedirRegerarRef({ ...textoRegerarRefConflitos(nConflitos), onConfirmar: () => salvarComConfirmacaoPT() });
    else salvarComConfirmacaoPT();
  };

  const duplicate = useMutation({
    mutationFn: async () => {
      if (!modeloId) return;
      // O corpo do Duplicar (cabeçalho por `camposParaDuplicar`, raiz da família, versão = maior + 1, BOM completo) mora em `@/lib/duplicar-card`,
      // compartilhado com o Mural (card branco); aqui fica só o que depende do estado da tela. `tecidosDaCopia` = a coluna DERIVADA/legada
      // `tecidos_planejados` (artigos principais da ficha, ou a lista salva): ainda alimenta o Plan. Tecido e serve de rede p/ o
      // `etapaFalha === "tecidos"` (o próximo Salvar regrava ao menos os tecidos a partir dela). Comprado (revenda/importado) não tem BOM
      // manufaturado (F3 #4): leva a lista INTEIRA, sem truncar (T13 m1).
      const tecidosDaCopia = isComprado
        ? draft.tecidos_planejados
        : fichaRef.current.carregado
          ? artigosTecidoPrincipais(fichaRef.current.estado.blocks)
          : draft.tecidos_planejados.slice(0, 3);
      await duplicarCard({ modeloId, draft, isComprado, tecidosDaCopia });
    },
    onSuccess: () => {
      toast.success("Card duplicado");
      // NCM de origem que não fecha 8 números: o card novo nasceu sem NCM — a pessoa precisa saber para preencher (aviso âmbar, junto do sucesso).
      const avisoNcm = ncmParaDuplicar(draft.ncm).aviso;
      if (avisoNcm) toast.warning(avisoNcm);
      qc.invalidateQueries({ queryKey: ["otb-orcamento"] }); qc.invalidateQueries({ queryKey: ["versoes-familia"] }); onSaved(); onClose();
    },
    onError: (e: any) => {
      // Acréscimo do controlador (item b) — o INSERT já criou a cópia mesmo quando a gravação do BOM
      // (`duplicarCard`, `etapaFalha === "tecidos"`) falha depois dele: não desfazer. Mesmo padrão do card NOVO no Salvar (usePlanejamentoSave.ts,
      // `etapaFalha === "tecidos"`) — o `prefillPendenteRef` (useFichaBom.ts) faz o PRÓXIMO Salvar, já na
      // nova versão, regravar o BOM sozinho a partir de `tecidos_planejados` (gravado no INSERT acima).
      if (e?.etapaFalha === "tecidos") {
        // Fix round 4 (item 8, T13 m3) — toast honesto: quem NÃO edita o Dev não vai conseguir "salvar de
        // novo" (o Salvar do Planejamento sem `canEdit("criacao_desenvolvimento")` OMITE as colunas do Dev —
        // decisão F3 #8 —, então o BOM nunca seria regravado por essa pessoa). Mesma condição/mesma mensagem
        // em `usePlanejamentoSave.ts` (card novo, `etapaFalha === "tecidos"`).
        // Campos obrigatórios (Task 9, B2): se a PORTA de criação recusou por obrigatório (a janela do marcador venceu), o aviso LISTA os campos que faltam.
        const camposObrig = camposDaRecusaDaPorta(e);
        toast.error(
          camposObrig
            ? textoBomNaoGravadoNaCopia(camposObrig, podeEditarDev)
            : podeEditarDev
              ? "A nova versão foi criada, mas os tecidos NÃO foram para a Ficha (BOM). Abra a nova versão e salve de novo para gravá-los."
              : "A nova versão foi criada, mas os tecidos NÃO foram para a Ficha (BOM). Peça a quem edita o Desenvolvimento para salvar a nova versão.",
        );
        // a cópia JÁ foi criada (sem NCM, se o de origem não fechava 8 números): o aviso do NCM também vale aqui
        const avisoNcm = ncmParaDuplicar(draft.ncm).aviso;
        if (avisoNcm) toast.warning(avisoNcm);
        qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
        qc.invalidateQueries({ queryKey: ["versoes-familia"] });
        onSaved();
        onClose();
        return;
      }
      toast.error(mensagemErro(e));
    },
  });

  const iniciarDuplicar = () => {
    if (duplicandoRef.current || duplicate.isPending) return;
    duplicandoRef.current = true;
    duplicate.mutate(undefined, { onSettled: () => { duplicandoRef.current = false; } });
  };
  // P-152 — antes de duplicar, confere as outras versões da família (leitura pela RLS). Sem outras versões
  // duplica direto, como sempre; com outras (ou se a conferência falhar — falha FECHADA) abre o AlertDialog.
  const [dupChecando, setDupChecando] = useState(false);
  const [dupAviso, setDupAviso] = useState(false);
  const versoesDup = useVersoesFamilia(modeloId ? [modeloId] : [], dupAviso, { colecaoId: draft.colecao_id ?? null, subcolecao: draft.subcolecao ?? null });
  // Fechou o Sheet durante a conferência assíncrona → NÃO duplica depois.
  const montadoRef = useRef(true);
  useEffect(() => { montadoRef.current = true; return () => { montadoRef.current = false; }; }, []);
  const handleDuplicate = async () => {
    if (!modeloId || dupChecando || duplicandoRef.current || duplicate.isPending) return;
    setDupChecando(true);
    try {
      const linhas = await qc.fetchQuery({
        queryKey: ["versoes-familia", modeloId],
        staleTime: 0,
        queryFn: () => buscarVersoesFamilia(supabase, [modeloId]),
      });
      if (!montadoRef.current) return;
      if (precisaConfirmar(agruparPorFamilia(linhas, [modeloId]))) setDupAviso(true);
      else iniciarDuplicar();
    } catch {
      if (montadoRef.current) setDupAviso(true); // o diálogo mostra o erro + "Tentar de novo"
    } finally {
      if (montadoRef.current) setDupChecando(false);
    }
  };

  const del = useMutation({
    mutationFn: async () => {
      if (!modeloId) return;
      const { error } = await supabase.from("modelos").delete().eq("id", modeloId);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Modelo excluído"); qc.invalidateQueries({ queryKey: ["otb-orcamento"] }); onSaved(); onClose(); },
    // Recusou (ex.: o lacre ou o pedido de compra chegou no meio e o banco barrou): relê o card, a lista e os pedidos de compra — o Excluir passa a vir desabilitado com o motivo.
    onError: (e: any) => {
      toast.error(mensagemErro(e));
      if (ehRecusaCardComOc(e)) aoRecusarCardComOc(qc);
      void qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
      void qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
    },
  });

  // Condições que faltam p/ Enviar a Ordem de Criação (mostradas no tooltip do botão).
  const enviarBloqueios: string[] = [];
  // Lacrado: a tela mostra o Status "Lacrado" em caixa de leitura (não há onde "definir o Status") — o gate é o MESMO (vale o Status gravado), só o texto aponta o caminho que a pessoa consegue seguir.
  if (!statusLiberaOrdem(draft.status_planejamento)) {
    enviarBloqueios.push(isEdit && lacre.lacrado ? textoGateOrdemLacrado(rotuloStatusPlanejamento(draft.status_planejamento)) : TEXTO_GATE_ORDEM);
  }

  // O que falta p/ poder Lançar (mesmo gate da mutation `lancar`) — alimenta o tooltip
  // do botão desabilitado no setor Lançamento.
  const lancarBloqueios = bloqueiosLancar({ cqExigido, cqLiberado: cqConfirmado, moAprovada: !maoObraPendente, temData: !!draft.data_lancamento_real, moReabreAoSalvar });

  // Selo da etapa no HEADER (decisão 5: Nome → REF → selo). "Planejamento" antes da Ordem de Criação, "Lançado"
  // depois de lançar, senão a coluna (+ automática/fixado c/ a chave ligada). Mover exige editar o Dev (a RPC
  // também exige — kanban_auto_4_rpcs.sql:49-51) e as condições carregadas (a dica não pode mentir).
  const selo = etapaDoModelo(kanbanCard.modeloKanban, kanbanCard.kanbanCfg);
  const podeMover = isEdit && !!modeloId && podeEditarDev && selo.fase === "kanban" && kanbanCard.condProntas;
  // M6 (fix round 1→2, item 5 opcional): quando o card ESTÁ no kanban e o usuário poderia editar
  // o Dev, mas ainda não pode mover porque as duas queries (config da loja + condições) não
  // chegaram, o selo ganha um texto de "carregando"/"erro" em vez de parecer indistinguível de
  // "sem permissão"/"fora do kanban". Round 2 expôs `regrasComErro` (`useFichaKanban.ts`,
  // `isError` das 2 queries) — "erro" quando alguma falhou de verdade; "carregando" senão.
  const seloCarregando: "carregando" | "erro" | false =
    !(isEdit && !!modeloId && podeEditarDev && selo.fase === "kanban" && !kanbanCard.condProntas)
      ? false
      : kanbanCard.regrasComErro ? "erro" : "carregando";
  const origemSalva = kanbanCard.modeloKanban.origem ?? null;
  // Campos obrigatórios (Deploy E, Task 10B, D9): o "Mover para…" do Sheet usa o limite do card — destino além dele sai DESABILITADO com o campo que falta.
  // Só decide com a config pronta e sem erro (`obrigDecidivel`); senão a lista de sempre e o banco decide.
  const obrigMover = obrigDecidivel({ cfg: kanbanCard.obrig, pronto: kanbanCard.obrigPronto, erro: kanbanCard.obrigErro });
  const modeloMover = { ...kanbanCard.modeloKanban, status_planejamento: kanbanCard.statusPlanejamento };
  const opcoesMover = !podeMover
    ? []
    : kanbanCard.kanbanCfg.kanban_automatico
      ? opcoesMoverAuto({ modelo: modeloMover, statusEfetivo: kanbanCard.statusEfetivo, cfg: kanbanCard.kanbanCfg, cond: kanbanCard.cond, obrig: obrigMover })
      : opcoesMoverHoje({ origem: origemSalva, statusEfetivo: kanbanCard.statusEfetivo, cfg: kanbanCard.kanbanCfg, cond: kanbanCard.cond, modelo: modeloMover, obrig: obrigMover });
  // "Próxima: X — falta: Y" só com a chave ligada (card automático) — igual ao "próx.: falta X" do board da F2.
  const proxima = kanbanCard.kanbanCfg.kanban_automatico ? proximaEtapa(kanbanCard.derivacao, kanbanCard.kanbanCfg, kanbanCard.limite) : null;
  const moverPara = (para: string) => moverEtapa.mutate({
    para, origem: origemSalva, statusAntes: kanbanCard.statusSalvo, fixadoAntes: !!kanbanCard.derivacao?.fixado,
    cfg: kanbanCard.kanbanCfg, cond: kanbanCard.cond,
  });

  // ── F3.3 — numeração "N." e selos de TODAS as seções (adiados da F3.1 — plano F3.1 §7 T2) ─────────────────────────
  // `vis` é a fonte ÚNICA de "a seção aparece?": o JSX abaixo usa ESTES booleanos, então a numeração nunca descola do
  // que está na tela. Ordem/numeração: selos-secoes.ts (mockup gen_main.py:31-106; Dialog "Novo Modelo": gen_novo.py).
  const fichaVisivel = isEdit && !!modeloId && ficha.habilitada;
  // ── F3.4 — seções da ficha por ORIGEM (decisões F3 #4/#8): comprado pelo "Fluxo de Revenda"; grade do Tecido 1 só interno.
  const secFicha = secoesFicha(isComprado, campoVisivelDev);
  // Grade cor × tamanho: a da origem SALVA. Só-leitura com a troca de Origem ainda não salva, ou no importado sem a ficha
  // editável (a grade dele grava pelo BOM — D3 (A)). Revenda: editável como hoje.
  const origemTrocadaPendente = draft.origem !== origemComprado;
  // P-53 A (fix 1, m-2) — a grade do comprado é COMPARTILHADA (paridade com o `locked` do Dev antigo): sem
  // `perm.compartilhadoBloqueado` livre (nenhum dos 2 Sheets destrava), a trava pós-Explosão sozinha
  // (`ficha.podeEditar`) era contornável por quem só edita o DEV com o card já enviado à Explosão (fix 2,
  // item 7 — o comentário da rodada 1 dizia "Planejamento" por engano).
  // Fix 2 (item 4, N-1) — mensagem mais específica: se a pessoa AINDA edita o Dev (só não tem a
  // permissão de Planejamento que faltava aqui — cenário raro, já que quem edita só o Dev normalmente
  // passa pelo ramo `compartilhadoBloqueado=false`), reaproveita o texto "use o botão Editar" (é o
  // mesmo mecanismo do card enviado à Explosão); senão, mensagem genérica de falta de permissão.
  const motivoGradeSomenteLeitura: string | null = origemTrocadaPendente
    ? "Salve a troca de Origem antes de editar a grade."
    // Custo fechado trava a grade junto com a ficha (a grade do comprado também é dado da composição — decisão do dono, 03/dez).
    : custoFechado
      ? "Custo fechado — reabra o custo (em Preço e Custos) para alterar a grade."
      : perm.compartilhadoBloqueado
      ? (podeEditarDev
        ? "Card enviado à Explosão: para alterar a grade, use o botão Editar."
        : "Sem permissão para editar esta grade.")
      : origemComprado === "importado" && !ficha.podeEditar
        ? ficha.motivoSomenteLeitura === "enviado"
          // D3 (informado ao dono): depois de enviado à Explosão, a grade do importado trava JUNTO com a ficha.
          // (texto antigo do importado — segue alcançável quando compartilhadoBloqueado=false, ou seja,
          // quem edita o Planejamento OU o Dev sem trava pós-Explosão, mas a ficha do importado específica
          // está travada por outro motivo, ex.: sem canEdit do Dev mas com podeEditarPlanejamento)
          ? "Card enviado à Explosão: a grade do importado trava junto com a ficha — para mudar, use o botão Editar."
          : "A grade do importado grava junto com a ficha do Desenvolvimento — só quem edita o Desenvolvimento a altera aqui (com a ficha carregada)."
        : null;
  // Fix minors (M1) — o texto de "sem produto vinculado" ("salve para criar") só faz sentido quando é O SALVAR do
  // Planejamento que resolve. Com `origemTrocadaPendente`, é exatamente esse Salvar que cria o produto (não exige o
  // Dev) — mantém o genérico. Já com a ficha travada no importado (`motivoGradeSomenteLeitura` do outro ramo), o
  // Salvar do Planejamento sozinho NÃO cria nada (precisa do Dev) — nesse caso o texto de "sem produto" mostra o
  // motivo REAL (`motivoGradeSomenteLeitura`) em vez do "salve para criar" enganoso.
  // Fix 2 (item 5, N-2) — desde o fix 1 (m-1), a auto-criação do espelho no Salvar exige `podeEditarPlanejamento`
  // (não só `paOn`/`piOn`). Sem essa permissão, o texto genérico "Salve o card… para o sistema criá-lo" ficaria
  // enganoso (o Salvar dessa pessoa não cria nada) — mesmo no ramo `origemTrocadaPendente`, onde antes o motivo
  // ficava `null` (texto genérico). Prioridade MÁXIMA: falta de permissão de Planejamento explica por si só por
  // que "sem produto" persiste, então checa ANTES de `origemTrocadaPendente`.
  const motivoSemProdutoComprado: string | null = !podeEditarPlanejamento
    ? "Este card ainda não tem produto vinculado — quem edita o Planejamento o cria ao salvar."
    : origemTrocadaPendente ? null : motivoGradeSomenteLeitura;
  // [urg R4] fornecedores de serviço do Select por linha de M.O.: TODAS as empresas tipo 'servico' da loja (P-289 C — não só as
  // vinculadas à categoria do serviço). Só carrega quando o bloco de M.O. aparece; a loja entra na key (super admin troca de loja).
  const { data: empresasServicoMO = [] } = useQuery({
    queryKey: ["empresas-servico-mo", tenantIdAtivo],
    enabled: moBlocoVisivel && !!tenantIdAtivo,
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id, nome_fantasia").eq("tipo", "servico").order("nome_fantasia");
      if (error) throw error;
      return (data ?? []) as { id: string; nome_fantasia: string }[];
    },
  });
  // Quem SÓ edita a Peça Teste: o `disabled` do fieldset não impede o Radix (Select/Menu/Popover) de abrir no `pointerdown` (lição R1) — as
  // áreas FORA da seção levam `pointer-events-none` nesse modo (herdado pelos filhos, inclusive através de `contents`).
  const barraPonteiroFora = perm.sheetSomenteLeitura && podeEditarPT ? "pointer-events-none" : undefined;
  // Desenvolvimento visível: também é o pré-requisito da seção "Modelista" (que nasce logo depois dele).
  const visDesenvolvimento = isEdit && podeVerDev && secFicha.equipe;
  const vis: Record<SecaoSheetKey, boolean> = {
    info: true,
    // F3.4 (acréscimo do controlador, comparação Dev × Planejamento) — paridade com `s1` (esconde "Informações
    // Básicas" no Dev): hoje sempre true (`revendaCampoVisivel("s1")` sempre devolve true), sem efeito visível.
    desenvolvimento: visDesenvolvimento,
    // Dez/2026 — seção "Modelista" (lista de modelistas + Molde): a MESMA visibilidade da Equipe (interno sempre; comprado segue a chave `equipe` do
    // Fluxo de Revenda), logo só aparece com o Desenvolvimento visível.
    modelista: visDesenvolvimento && equipeVisivel(campoVisivelDev),
    codigos: isEdit && !!modeloId,
    prova: isEdit && !!modeloId && podeVerDev && campoVisivelDev("prova"),
    tecidos: fichaVisivel && secFicha.tecidos, aviamentos: fichaVisivel && secFicha.aviamentos,
    insumos: fichaVisivel && secFicha.insumos, grade: fichaVisivel && secFicha.gradeTecido, cad: fichaVisivel && secFicha.cad,
    tecidos_novo: !isEdit && !isComprado,
    // urg R2 T12 — Insumos do Dialog Novo (sem número, entre Tecidos e Mão de obra): só card novo INTERNO.
    insumos_novo: secaoInsumosNovo.visivel,
    // F3.6 (R1) — Dialog "Novo Modelo" (sem a seção Preço): a MO segue como seção SEM número (mockup gen_novo.py), chave
    // própria como `tecidos_novo`. No Sheet ela mora dentro de "Preço e Custos" (`moBlocoVisivel`).
    mao_obra_novo: !isEdit && moBlocoVisivel,
    preco: isEdit,
    // R9 — "Peça Teste": logo depois de "Preço e Custos"; SOME quando nenhum serviço da M.O. exige peça teste (nem trilha salva, nem linha nova do rascunho).
    // (erro de leitura NÃO esconde a seção — "nunca decidir vazio de uma query que falhou": ela mostra "Não foi possível carregar · Tentar de novo")
    peca_teste: isEdit && !!modeloId && podeVerPT && ((pt.estado?.trilhas.length ?? 0) > 0 || ptLinhasNovas.length > 0 || pt.erro),
    // F3.4 — a mesma chave serve à seção do produto do IMPORTADO ("Produto Importado").
    produto_acabado: isEdit && ((isRevenda && paOn) || (draft.origem === "importado" && piOn)),
    // F3.4 — decisão F3 #4: a grade cor × tamanho é A grade do comprado (revenda E importado), pela seção "s4".
    grade_revenda: isEdit && !!modeloId && isComprado && (isRevenda ? paOn : piOn) && secFicha.gradeComprado,
    anexos: true,
    observacoes: isEdit && !!modeloId && podeVerDev,
    lancamento: isEdit,
    relacionado: isEdit && !!modeloId,
  };
  // R7 do G-plano F3.3 — segue o mockup: no Dialog "Novo Modelo" só "1. Informações" é numerada (gen_novo.py:13-20; a Coleção, que era a "2.", entrou na seção 1 em 11/dez/2026).
  const numeros = numerarSecoes(new Set((Object.keys(vis) as SecaoSheetKey[]).filter((k) => vis[k])), { dialogNovo: !isEdit });
  // F3.4 — requisitos POR ORIGEM nos selos (comprado = `revenda_kanban_requisitos`, sem os impossíveis p/ comprado).
  const requeridasCard = requeridasPorOrigem(
    isComprado,
    requisitosUniao(isComprado ? kanbanCard.revendaCfg.requisitos : kanbanCard.kanbanCfg.kanban_requisitos),
  );
  const selos = selosSecoesSheet({
    requeridas: requeridasCard,
    satisfeitas: ficha.habilitada && ficha.dados.condicoesProntas ? ficha.dados.condicoes : null,
    // Lote B (revisão do commit 6fac668, I3) — mesmo `veCustos` do item I2 acima: o campo continua se chamando
    // `podeVerCustos` (nome inalterado no shape de `selosSecoesSheet`), só o VALOR passado muda (união das 2
    // permissões, não só a page-level do Planejamento).
    podeVerCustos: veCustos,
    infoCompleta: !!draft.nome.trim() && !!draft.estilista_id && !!draft.categoria_principal_id,
    // Brief 25/set — "vazia" (nome, estilista E categoria vazios) ≠ "incompleta" (`infoCompleta` já usa AND).
    infoVazia: !draft.nome.trim() && !draft.estilista_id && !draft.categoria_principal_id,
    desenvolvimentoCompleto: desenvolvimentoCompleto(draft, campoVisivelDev),
    // Brief 25/set — nenhuma linha de equipe (a lista `colaboradores`: tipo/pessoa/data), desenho técnico, aprovação,
    // obs. técnicas preenchido (sem nova query — os campos já vêm do `draft`). Linha com tipo já conta como preenchida.
    desenvolvimentoVazia: equipeVazia((draft.colaboradores ?? []).filter((l) => !ehLinhaModelista(l))) && !draft.data_desenho_tecnico
      && !draft.data_aprovacao && !draft.observacoes_tecnicas.trim(),
    // Dez/2026 — seção "Modelista": completa = alguma linha de modelista COM pessoa; vazia = nenhuma linha de modelista E Molde vazio.
    modelistaCompleto: equipeTemPessoa(draft.colaboradores, TIPO_MODELISTA),
    modelistaVazia: !(draft.colaboradores ?? []).some(ehLinhaModelista) && !(draft.molde ?? "").trim(),
    preco: isRevenda ? { efetivo: piRevenda.efetivo, markup: piRevenda.markupReal } : { efetivo: precoEfetivo, markup: markupReal },
    // F3.6 (R15 — item 13 do G-plano): MO pendente/reprovada no selo de Preço, p/ interno E comprado; o estado já está
    // carregado aqui (`moLinhas` → `moEstadoLocal`); só quando o bloco de MO é visível p/ este usuário.
    maoObraAviso: moBlocoVisivel && !custoLiberadoAuto && (moEstadoLocal === "pendente" || moEstadoLocal === "reprovada") ? moEstadoLocal : null, // [R12] liberado pelo custo: sem "MO pendente"
    anexos: { fotoModelo: draft.fotos_modelo.length > 0, fotoReferencia: draft.fotos_referencia.length > 0, desenho: !!draft.desenho_tecnico_url, croqui: !!draft.croqui_url },
    lancamento: { lancado, data: draft.data_lancamento, dataReal: draft.data_lancamento_real },
    // R9 — "N de M aprovadas" (requisito local do rascunho); sem trilha nenhuma, sem selo.
    pecaTeste: pt.estado && pt.estado.trilhas.length > 0 ? (() => {
      const r = requisitoDoEstado(pt.estado);
      return { aprovadas: r.aprovadas, total: r.exigem, ok: r.ok };
    })() : null,
  });
  // F3.4 — selo da grade cor × tamanho (comprado): requisito `grade_preenchida` do fluxo de comprado, senão informativo.
  selos.grade_revenda = seloGradeComprado({
    requeridas: requeridasCard,
    satisfeitas: ficha.habilitada && ficha.dados.condicoesProntas ? ficha.dados.condicoes : null,
    totalGeral: gradeComprado.totalGeralRevenda,
    nVariantes: gradeComprado.variantesRevenda.length,
  });
  const seloCodigosInf = seloCodigos(skus.matriz, skus.temPrevia);
  selos.codigos = selos.codigos?.tone === "warn" ? selos.codigos : seloCodigosInf ?? selos.codigos;
  const seloDe = (k: SecaoSheetKey) => {
    const s = selos[k];
    return s ? <SeloBadge selo={s} /> : undefined;
  };

  // ── F3.3 — Enviar à Explosão: gate pela ETAPA (posição DERIVADA com a chave ligada — decisão 10; Dev :1405-1413) +
  // "Para enviar, falta" (Dev :1576-1598). Só produto interno com a ficha (comprado = F3.4), Ordem enviada, não enviado.
  const gateEnvio = gateEnvioExplosao({
    cfg: kanbanCard.kanbanCfg, explosaoEnvioStatus: kanbanCard.explosaoEnvioStatus,
    statusCru: enviada ? kanbanCard.statusSalvo : null, derivacao: kanbanCard.derivacao, condProntas: kanbanCard.condProntas,
    // Junção L2+L3 (B10, P-213 A): reprovado no Planejamento também não vai à Explosão (≡ SQL _enviar_modelo_para_cad_core).
    statusPlanejamento: kanbanCard.statusPlanejamento,
  });
  // F3.4 — D2 (A): comprado também envia à Explosão, como no Desenvolvimento (ModeloDetailPanel.tsx:1577-1598): a lista
  // "Para enviar, falta" só exige o que a loja deixou VISÍVEL p/ comprado, e a grade é a cor × tamanho.
  const mostraEnviarExplosao = fichaVisivel && enviada && !enviadoCad;
  // Fix round T7 (Important, RULING do controlador) — o card é comprado, "s4" está visível no Fluxo de Revenda, mas o
  // módulo da FAMÍLIA está desligado (Produto Acabado p/ revenda, Produto Importado p/ importado): a seção
  // `grade_revenda` NUNCA aparece nesse caso (`vis.grade_revenda` exige `paOn`/`piOn` além de `secFicha.gradeComprado`),
  // então a grade jamais "preenche" e o Enviar travaria pra sempre com um link morto. Texto honesto, sem link.
  const gradeIndisponivel = isComprado && secFicha.gradeComprado && !(isRevenda ? paOn : piOn)
    ? `Grade cor × tamanho indisponível — o módulo ${isRevenda ? "Produto Acabado" : "Produto Importado"} está desligado nesta loja; peça ao administrador.`
    : undefined;
  // Fix T9 M2 — só calcula/mostra pendências com a ficha CARREGADA: `ficha.estado.blocks`/`.grades` podem estar
  // vazios/parciais enquanto a carga do BOM/CAD roda, e sem este gate "Falta: tecido / grade" piscava durante a
  // carga (mesmo com `gateEnvio.ok`, que só confere a ETAPA do card, não se a ficha já hidratou).
  // Fix round T7 (M2) — comprado: a grade cor × tamanho não vem da ficha (BOM), vem de `gradeComprado`
  // (`useGradeComprado`) — sua PRÓPRIA carga (produto vinculado + `modelo_grades`). Sem esperar por ela também,
  // "Falta: grade preenchida" piscava (Σ=0 durante a carga) mesmo com o card já tendo grade preenchida no servidor.
  // Interno: `gradeComprado.produtoLoading`/`gradeSeeded` são sempre `false`/`true` (a query nem dispara, `on=false`
  // dentro do hook) — sem efeito no caminho de sempre.
  const gradeCompradoPronta = !gradeComprado.produtoLoading && gradeComprado.gradeSeeded;
  // Lacrado (Task 6): o botão Fechar/Reabrir. `temGrade` = alguma cor com peça na grade PLANEJADA (interno: a da ficha; comprado: a cor × tamanho do produto); enquanto a grade não carregou (ficha sem permissão de ver,
  // ainda carregando) a tela NÃO diz "preencha a grade" — deixa o servidor responder (`lacrado_sem_grade`). Fechar/reabrir valem o que está SALVO: card com alteração não salva fica desabilitado (card novo nem mostra a célula).
  const temGradeParaLacrar = isComprado
    ? (gradeCompradoPronta ? gradeCompradaTemPeca(gradeComprado.gradeRevenda) : true)
    : (ficha.habilitada && ficha.carregado ? algumaCorTemGrade(ficha.estado.grades) : true);
  const estadoLacrado = estadoBotaoLacrado({
    lacre,
    // Duas coisas diferentes: sem a CHAVE de fechar/reabrir × tem a chave mas só lê o Planejamento (motivos diferentes no botão).
    podeFechar: isEdit && podeFecharLacrado(canEdit), podeEditarPagina: podeEditarPlanejamento,
    sujo: dirty,
    // Logo depois do Salvar o `rev` que a tela mostra ainda é o velho até o card ser lido de novo: Fechar agora daria "Outra pessoa salvou" falso.
    atualizando: modeloFetching,
    ocupado: lacradoMut.isPending || save.isPending,
    reprovado: ehReprovadoNoGate((modeloData as any)?.status_desenvolvimento, (modeloData as any)?.status_planejamento),
    temGrade: temGradeParaLacrar,
  });
  // Fix minors (M2) — a query de `modelo_grades` falhou (`gradeModeloError`): `gradeCompradoPronta` já vira `true`
  // (senão "Carregando a ficha…" travaria pra sempre — ver `useGradeComprado.ts`), então some do guard de
  // `pendenciasEnvio` como "pronta"; sem este `!gradeModeloError` aqui, `pendenciasEnvioExplosao` rodaria sobre um
  // rascunho de grade NUNCA semeado (sempre vazio) e devolveria "falta grade" — um motivo de bloqueio que parece
  // pedir preenchimento, quando na verdade é falha de carga (precisa recarregar, não editar).
  // F6 Fluxo 2 — com requisitos configurados (opt-in), as pendências só são confiáveis depois que as
  // condições do card carregaram (`condicoesProntas`); sem este gate, no kanban MANUAL haveria um
  // flicker de "Falta: <cond>" (satisfeitas={}) até a 1ª avaliação chegar. Config vazia = sem efeito.
  const requisitosExplosaoProntos = kanbanCard.explosaoRequisitos.length === 0
    || (ficha.habilitada && ficha.dados.condicoesProntas);
  const pendenciasEnvio = mostraEnviarExplosao && gateEnvio.ok && ficha.carregado && gradeCompradoPronta && !gradeComprado.gradeModeloError && requisitosExplosaoProntos
    ? pendenciasEnvioExplosao({
      draft, blocks: ficha.estado.blocks,
      grades: isComprado ? buildLinhasGradeRevenda() : ficha.estado.grades,
      rotuloRef: fl("ref"),
      campoVisivel: campoVisivelDev,
      secaoGrade: isComprado ? "grade_revenda" : "grade",
      gradeIndisponivel,
      // F6 Fluxo 2 — soma os requisitos configurados pela loja (opt-in: [] = nada muda). `satisfeitas` =
      // as condições avaliadas do card (as mesmas dos selos); null até carregar → {} (nada some por engano).
      explosaoRequisitos: kanbanCard.explosaoRequisitos,
      satisfeitas: (ficha.habilitada && ficha.dados.condicoesProntas ? ficha.dados.condicoes : null) ?? {},
      // Campos obrigatórios do envio (Task 9, item C): as chaves que o rascunho ainda deixa vazios (já `[]` sem o liga/desliga do envio).
      obrigFaltando: obrigFaltandoEnvio,
    })
    : [];
  const mostraFaltas = pendenciasEnvio.length > 0;
  // Fix round T7 (M2) — `!gradeCompradoPronta` some do `motivoEnvioBloqueado` da MESMA forma que `!ficha.carregado`:
  // sem esta checagem, `pendenciasEnvio` ficava `[]` (o guard zera a lista durante a carga da grade do comprado) ⇒
  // `mostraFaltas=false` ⇒ o botão "Enviar à Explosão" ficava DESTRAVADO na janela entre `ficha.carregado=true` e a
  // grade do comprado terminar de carregar — exatamente o clique precoce que o M2 original pretendia evitar.
  // Fix minors (M2) — `gradeComprado.gradeModeloError` ganha um ramo PRÓPRIO, antes de `!gradeCompradoPronta`
  // (que já é `true` nesse caso): mensagem PT de erro em vez de "Carregando a ficha…" (que ficaria mostrando
  // "carregando" pra sempre — o guard antigo nunca saía desse estado com a query falhada) e NUNCA destrava o
  // envio sem a grade (mesma trava de antes, só troca o texto).
  const motivoEnvioBloqueado: string | null = !mostraEnviarExplosao ? null
    : !requerEs.ok ? requerEs.motivo
    // Custo fechado: o CAD não grava (o servidor recusa `custo_fechado` em `enviar_modelo_para_cad`) — a ficha fica só-leitura e o envio espera a reabertura.
    : custoFechado ? "Custo fechado — reabra o custo (em Preço e Custos) para enviar à Explosão."
    : gradeComprado.gradeModeloError ? "Não foi possível carregar a grade — recarregue a página."
      : !ficha.carregado || !gradeCompradoPronta ? "Carregando a ficha…"
        // Ruling 85 / P-57 — o Salvar por dentro do Enviar espera a distribuição por loja do plano.
        : ficha.distribuicao.pendente ? (ficha.distribuicao.erro ? "Não foi possível carregar a distribuição por loja — use “Tentar de novo”." : "Carregando a distribuição por loja…")
        // F6 Fluxo 2 — com requisitos configurados, não destrava o botão antes de as condições do card
        // carregarem (senão, no kanban manual, o Enviar apareceria liberado na janela de carga).
        : !requisitosExplosaoProntos ? "Conferindo os requisitos…"
        : !podeEditarDev ? "Sem permissão para editar o Desenvolvimento."
          : gateEnvio.carregando ? "Conferindo a etapa do card…"
            : !gateEnvio.ok ? gateEnvio.motivo
              : mostraFaltas ? "Preencha os itens pendentes para enviar."
                : null;
  const podeEnviarExplosaoAgora = mostraEnviarExplosao && motivoEnvioBloqueado === null && ficha.podeEditar
    && !enviarExplosao.isPending && !save.isPending;

  // ── CORVO (mascote do Sheet; plano fase 1 T5) ────────────────────────────────────────────────────────────────────────────────────────────────
  // Só consome o que o Sheet JÁ calcula (pendências da Explosão, bloqueios da Ordem/Lançar, `vis`, permissões, travas): nenhum requisito é refeito aqui.
  // `corvoAtivo`: card EXISTENTE e semeado (`enviada`/`lancado` são `false` até o seed) — o `isEdit &&` mantém o Dialog do card novo sem corvo.
  // A permissão é por ITEM, não pelo card: quem NÃO vê o Desenvolvimento também tem o corvo (a ficha nunca carrega para essa pessoa, então não se espera por ela).
  // Quem vê espera a ficha carregar — ou falhar: aí o corvo aparece dizendo que não conseguiu conferir (`fichaFalhou`), em vez de sumir calado.
  // Card lançado: o `corvoVisivel` tira o mascote e a janela (o hook segue montado, sem falar).
  const fichaFalhou = ficha.habilitada && !ficha.carregado && ficha.dados.cargaErro;
  const corvoAtivo = corvoAtivoDe({ isEdit, modeloId: modeloId ?? null, semeado, fichaVisivel, fichaCarregada: ficha.carregado, fichaFalhou });
  const corvoVisivel = corvoAtivo && !lancado;
  // De onde vem a lista do "Para enviar à Explosão" e se ela é confiável: sem ficha (quem não vê o Desenvolvimento) a lista vazia NÃO prova que nada falta.
  const fonteExplosao = fonteExplosaoDe({
    enviada, enviadoCad, fichaVisivel,
    gateOk: gateEnvio.ok, gateCarregando: gateEnvio.carregando,
    listaCalculada: ficha.carregado && gradeCompradoPronta && requisitosExplosaoProntos,
    falhou: gradeComprado.gradeModeloError || (kanbanCard.explosaoRequisitos.length > 0 && ficha.dados.condicoesErro) || fichaFalhou,
  });
  // ONDE o corvo mora (pedido do dono: na área escura, para não poluir a ficha nem cobrir dados). O Sheet tem 70vw a partir de `sm` (40rem = 640 px) e deixa uma área escura à
  // esquerda; abaixo disso a ficha ocupa a tela toda. A troca de lugar usa o MESMO corte do Sheet (não os 768 px do `useIsMobile`), com valor inicial síncrono (≥ 640 sem matchMedia).
  const corvoLugar: "fora" | "cabecalho" = useMediaQuery("(min-width: 40rem)", true) ? "fora" : "cabecalho";
  // As travas do MOMENTO, espelho das que a tela aplica (`itemEditavelAgora`). `reprovado` = o CRU do banco (`ehReprovadoNoGate`, o mesmo do gate do servidor), NÃO o
  // "reprovado" do kanban (que olha o status EFETIVO e some com a etapa derivada). O lacre trava só a grade, com o texto que a própria tela mostra.
  const travasCorvo: TravasSheet = {
    sheetSomenteLeitura: perm.sheetSomenteLeitura,
    planBloqueado: perm.planBloqueado,
    devBloqueado,
    compartilhadoBloqueado: perm.compartilhadoBloqueado,
    podeEditarDev,
    enviadoCad,
    reprovado: ehReprovadoNoGate((modeloData as any)?.status_desenvolvimento, (modeloData as any)?.status_planejamento),
    custoFechado,
    varejoFechado,
    travaIntegracao,
    motivoGradeLacrada: gradeLacrada ? textoGradeLacrada(lacre) : null,
  };
  const corvo = useCorvo({
    modeloId: modeloId ?? null,
    isEdit,
    enviada,
    lancado,
    kanban: kanbanCard,
    isComprado,
    pendenciasEnvio,
    enviarBloqueios,
    lancarBloqueios,
    mostraEnviarExplosao,
    canEdit,
    canView,
    otb: otbOn,
    travas: travasCorvo,
    secaoVisivel: (s) => vis[s],
    lacrado: lacre.lacrado,
    refJaGravada: !!((modeloData as any)?.ref),
    campoFocado,
    salvouEm,
    ativo: corvoAtivo,
    fichaVisivel,
    fonteExplosao,
    gradeIndisponivel,
    // depois do Salvar o corvo espera o card e a ficha serem relidos (além das condições, que o hook já observa)
    relendo: modeloFetching || (ficha.habilitada && (ficha.dados.bomFetching || ficha.dados.condicoesFetching)),
  });
  // O voo só roda no CLIQUE de um item da janela (que já se fechou antes de chamar `onIrAte`).
  const { voarAte } = useVooDoCorvo({ scopeRef: colabScopeRef, abrirSecao });
  // O mascote é UM elemento só, montado UMA vez e posto num de dois lugares do `conteudo` (`corvoLugar`): "fora" = irmão do rolador, na área escura à esquerda da ficha;
  // "cabecalho" = na coluna da foto, abaixo dela. Nunca os dois ao mesmo tempo (o `foco.ts` conta com 1 botão). Fora de todo `fieldset` no "fora"; no "cabecalho" ele mora no
  // fieldset do cabeçalho, e quem só VÊ o card segue clicando porque o botão é `BotaoNavegacao` (span role=button, `pointer-events-auto`), que nenhum fieldset desabilita.
  const mascoteCorvo = corvoVisivel ? (
    <CorvoMascote
      lugar={corvoLugar}
      contador={corvo.fala.contador}
      balao={corvo.balaoVisivel}
      silenciado={corvo.silenciado}
      onAbrir={corvo.abrirJanela}
      onBalaoFechado={corvo.fecharBalao}
      segurarBalao={corvo.segurarBalao}
      conferencia={corvo.fala.conferencia}
    />
  ) : null;

  // F3.6 (R16) — o editor de M.O. POR SERVIÇO (spec 2026-08-06) e a Obs. de M.O., montados UMA vez e encaixados: na tabela
  // de "Preço e Custos" (manufaturado e importado), no bloco de preço da revenda, ou na seção sem número do Dialog "Novo
  // Modelo". VALOR = rascunho `moLinhas` (grava no Salvar); aprovar/reprovar = RPC imediata gated por
  // `producao_servico_aprovacao` (invariante #12); ver/digitar valor = `veCustos` (união das 2 permissões, decisão F3 #2).
  // P-53 A (fix 1, m-2) — M.O. (valores + observação) é COMPARTILHADA: o Dev antigo também editava
  // (payload :1878-1945). A trava pós-Explosão (`devBloqueado`) sozinha era contornável por quem só
  // edita o DEV com o card já pós-Explosão (fix 2, item 7: o comentário original dizia "Planejamento"
  // por engano) — agora exige `perm.compartilhadoBloqueado` (livre se qualquer um dos 2 Sheets deixava editar).
  // Custo fechado trava a M.O. (valores, adicionar/remover o TIPO de serviço, fornecedor e aprovar/reprovar — a M.O. forma o custo).
  // ⚠️ O `fieldset disabled` NÃO desabilita os Radix <Select> (tipo a adicionar, fornecedor) — eles renderizam em portal e ignoram
  // o fieldset. Por isso a trava real é a prop `readOnly` do MaoObraEditor: com ela, `editaValor=false`, o bloco "Adicionar serviço"
  // some, o fornecedor vira texto e o valor vira leitura (bug da prévia: dava p/ trocar o tipo com custo fechado). O servidor já
  // recusava (`_custo_fechado_barra` no `_salvar_modelo_servico_mo_core` + gatilho trg_aab_custo_fechado); aqui a UI acompanha.
  const moReadOnly = perm.sheetSomenteLeitura || custoFechado || perm.compartilhadoBloqueado;
  const editorMaoObra = (
    <ReadOnlyScope value={perm.sheetSomenteLeitura || custoFechado}>
    <fieldset disabled={custoFechado} className="contents">
    <fieldset disabled={perm.compartilhadoBloqueado} className="contents">
      <MaoObraEditor
        linhas={moLinhas}
        categorias={catsServico}
        podeVerCustos={veCustos}
        podeAprovar={isEdit && podeAprovarMaoObra}
        onChangeLinhas={setMoLinhas}
        onAprovar={(linhaId) => aprovarServicoMO.mutate({ linhaId, aprovado: true })}
        onReprovar={(linhaId, motivo) => aprovarServicoMO.mutate({ linhaId, aprovado: false, motivo })}
        pendingLinhaId={aprovarServicoMO.isPending ? aprovarServicoMO.variables?.linhaId : undefined}
        linhasPersistidas={moLinhasPersistidas}
        linhasBase={moLinhasBase}
        podeEditarValor={podeEditarMO}
        readOnly={moReadOnly}
        fornecedores={empresasServicoMO}
        custoLiberadoAuto={custoLiberadoAuto}
      />
    </fieldset>
    </fieldset>
    </ReadOnlyScope>
  );
  // F3.6 (mockup v3; R34): "Observação de mão de obra" pelo `label` que o ObsMaoObraField JÁ aceita (o Dev segue com o dele).
  const obsMaoObra = veCustos ? (
    <fieldset disabled={perm.compartilhadoBloqueado} className="contents">
      <ObsMaoObraField
        label="Observação de mão de obra"
        value={draft.observacoes_mao_obra}
        onChange={(v) => setDraftTracked((d) => ({ ...d, observacoes_mao_obra: v }))}
      />
    </fieldset>
  ) : null;
  // Conteúdo interno idêntico p/ os dois containers (header / corpo rolável / rodapé
  // sticky / diálogos / guarda). EDITAR abre num Sheet lateral (side=right, ~70vw);
  // NOVO num Dialog central. O container é escolhido por `isEdit` logo abaixo.
  const conteudo = (
    <PedidoSecaoContext.Provider value={pedidoSecao}>
        {/* R9 (Ruling 11) — SÓ-LEITURA POR SEÇÃO: o `ReadOnlyScope` do Sheet passa a `sheetSomenteLeitura && !podeEditarPT` (quem só edita a
            Peça Teste não fica com o Sheet inteiro desabilitado); TODO o resto (cabeçalho, seções antes e depois da Peça Teste, ações do rodapé)
            volta a ser desabilitado aqui, pelo `sheetSomenteLeitura` de sempre. Sem a permissão da seção os dois valores são iguais (nada muda). */}
        <ReadOnlyScope value={perm.sheetSomenteLeitura}>
        <fieldset disabled={perm.sheetSomenteLeitura} className={cn("contents", barraPonteiroFora)} data-testid="sheet-fora-peca-teste-cabecalho">
        <div className="shrink-0 px-6 pt-4 pb-0">
          <Breadcrumb items={[{ label: "Estilo & Engenharia" }, { label: rotuloTelaBreadcrumb(contexto) }, { label: draft.nome || "Novo modelo" }]} />
        </div>
        <DialogHeader className="shrink-0 px-6 pt-6 pb-2 text-left">
          {/* Miniatura da foto do modelo à ESQUERDA do nome/REF (padrão dos headers de Serviços/CQ/
              Direcionamento). Quadrada (h-14 w-14); `ModeloResumoFoto` resolve a signed URL sozinho.
              Só no card existente (isEdit) — no "Novo Modelo" ainda não há foto. */}
          <div className="flex items-start gap-3">
            {isEdit && (
              // Coluna da esquerda: a foto e, abaixo dela, o corvo (só em tela < 640 px, onde não há área escura — ver `corvoLugar`). Centralizados, no fluxo: nada fica por cima.
              <div className="flex shrink-0 flex-col items-center gap-2">
                <ModeloResumoFoto
                  fonte={draft}
                  nome={draft.nome}
                  className="h-14 w-14"
                  zoom
                />
                {corvoLugar === "cabecalho" && mascoteCorvo}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <DialogTitle className="flex flex-wrap items-center gap-2">
                <span>{isEdit ? draft.nome || "Modelo" : "Novo Modelo"}</span>
                {draft.versao > 1 && <VersaoBadge versao={draft.versao} />}
                {/* Ajuda contextual (A5): "?" discreto ao lado do título — abre o Manual na tela do Planejamento. O cabeçalho está dentro de um
                    `fieldset disabled` quando o Sheet é só leitura, e um `<fieldset disabled={false}>` aninhado NÃO reabilita o <button> de dentro
                    (o HTML desabilita o controle se QUALQUER fieldset ancestral estiver desabilitado — o wrapper que existia aqui era um no-op e a Ajuda
                    ficava morta para quem só VÊ; C-056). Por isso o "?" é `BotaoLeitura` (div role="button"), que nenhum fieldset desabilita. */}
                <AjudaContextual pageKey="criacao_planejamento" />
                {/* Fix final (F3.1, item 3): indicador discreto do 1º Salvar do card NOVO — o
                    formulário está travado (fieldset abaixo) enquanto isto aparece. */}
                {salvandoNovo && (
                  <span className="ml-auto shrink-0 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    Salvando…
                  </span>
                )}
                {!salvandoNovo && <UnsavedIndicator show={dirty} className="ml-auto shrink-0" />}
              </DialogTitle>
              {/* REF logo abaixo do nome — read-only, discreta. Só aparece quando já existe (gerada no
                  Desenvolvimento, invariante #11); vazia no Planejamento pré-Dev fica oculta (mais clean). */}
              {isEdit && draft.ref && (
                <span className="text-xs font-mono text-muted-foreground">REF {draft.ref}</span>
              )}
              {isEdit && estadoIntegracao && (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <SeloIntegracao estado={estadoIntegracao} />
                  <InfoHover ariaLabel="O que fica travado pela Integração">{TEXTO_TRAVA_SHEET}</InfoHover>
                </div>
              )}
              {isEdit && (
                <EtapaHeader
                  selo={selo}
                  podeMover={podeMover}
                  opcoes={opcoesMover}
                  onMover={moverPara}
                  movendo={moverEtapa.isPending}
                  proxima={proxima}
                  sujo={dirty}
                  carregando={seloCarregando}
                />
              )}
              {/* Motivo do Cancelamento (veio do Dev — F3.1): só com a etapa em Reprovado. Sair de Reprovado NÃO
                  apaga o motivo (dono, 23/set) — ele só some da tela. Trava/permissão = fieldset.
                  Fix hidratação rodada 1 (achado M7 da revisão): + `&& semeado` — este campo vive
                  no HEADER, fora do placeholder "Carregando o card…" (que só cobre o `fieldset`
                  principal mais abaixo); sem o gate, dava para digitar um motivo antes do seed, e
                  o texto sumia quando o servidor chegava (sem gravação no servidor, mas perda de
                  digitação visível ao usuário). */}
              {isEdit && podeVerDev && kanbanCard.isReprovado && semeado && (
                <fieldset disabled={devBloqueado} className="contents">
                  <MotivoCancelamento
                    value={draft.motivo_cancelamento}
                    onChange={(v) => setDraftTracked((d) => ({ ...d, motivo_cancelamento: v }))}
                  />
                </fieldset>
              )}
            </div>
          </div>
          <ColabBanner
            presentes={presentes}
            ultimoMerge={ultimoMerge}
            conflitos={ficha.colab.conflitoBom ? [...conflitos, { path: "secao:bom", meu: "minhas edições não salvas", dele: "recarregar do servidor" }] : conflitos}
            onResolver={resolverPorPath}
            rotulo={(p) => (p.startsWith("linha:")
              ? rotuloConflitoEquipe(conflitos.find((c) => c.path === p) ?? { path: p, meu: null, dele: null }, draft.colaboradores ?? [], rotuloDoTipoEquipe)
              : rotuloConflitoPlan(p))}
            resumir={(p, v) => (p.startsWith("linha:") ? resumoLinhaEquipe(v as any, nomeColabEquipe, rotuloDoTipoEquipe) : undefined)}
          />
        </DialogHeader>
        </fieldset>
        </ReadOnlyScope>

        <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={colabScopeRef}
          className={cn(
            "flex-1 min-h-0 overflow-y-auto px-6 pb-4",
            // R1 (guardião): o `disabled` do fieldset não impede o Radix (Select/Combobox/Popover)
            // de abrir — ele abre no `pointerdown`, antes do React re-renderizar como bloqueado.
            // `pointer-events-none` no container barra esse pointerdown; o teclado já é coberto
            // pelo `disabled` do fieldset. Só liga durante o 1º Salvar do card NOVO (`salvandoNovo`
            // exige `!isEdit` — nunca afeta o card existente). O indicador "Salvando…" (no header)
            // continua visível pois vive FORA deste container.
            salvandoNovo && "pointer-events-none",
          )}
          aria-busy={salvandoNovo}
          onFocusCapture={(e) => {
            const scope = colabScopeRef.current;
            const path = scope ? pathDoElemento(e.target as HTMLElement, scope) : null;
            setCampoFocado(path);
            anunciarLock(path);
          }}
          onBlurCapture={() => {
            setCampoFocado(null);
            anunciarLock(null);
          }}
          onInputCapture={(e) => {
            const scope = colabScopeRef.current;
            const alvo = e.target as HTMLElement;
            const path = scope ? pathDoElemento(alvo, scope) : null;
            if (path && "value" in alvo) emitirValor(path, (alvo as HTMLInputElement).value);
          }}
        >
        {/* Fix final (F3.1, item 3): card NOVO + 1º Salvar em voo — trava TODO o formulário.
            B1 (guardião): o `space-y-6` mora AQUI (no próprio fieldset, não mais no container
            acima) — como este fieldset é o ÚNICO filho direto do container, um `className="contents"`
            fazia o seletor `:where(.space-y-6>:not(:last-child))` não achar nenhum filho direto
            de verdade (as seções viravam netas), zerando o espaço entre elas. `min-w-0 border-0
            p-0 m-0` zera o default de UA do <fieldset> (min-width/border/padding/margin) para não
            mudar nada visual além de devolver os 24px. Não mexe no card EXISTENTE: `salvandoNovo`
            exige `!isEdit`. */}
        {/* P-53 A (fix 1, sugestão barata) — aviso discreto quando o Sheet está aberto (não é
            `sheetSomenteLeitura` — o usuário edita ALGUMA coisa aqui) mas os campos SÓ do Planejamento
            estão travados: quem só edita o Dev (aberto pelo kanban, por ex.) vê por que Status/Origem/
            NCM/Título/medidas/preços/etc. não respondem. Mesmo padrão visual do `AvisoCamposDev`
            (tokens — border-dashed + text-muted-foreground —, sem cor solta). */}
        {perm.planBloqueado && !perm.sheetSomenteLeitura && (
          <p className="mx-6 mt-3 rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
            Sem permissão para editar o Planejamento — os campos só do Planejamento estão travados.
          </p>
        )}
        {/* Fix hidratação (P-57 A): antes do seed (isEdit && !semeado), placeholder em vez do
            corpo — um `<fieldset disabled>` NÃO bastaria (o Radix Select/Combobox/Popover abre
            no pointerdown antes do React re-renderizar como bloqueado; mesma lição registrada em
            tests/unit/planejamento-dev-equipe-disabled.test.ts). Com cache quente dura 1 frame.
            Fix hidratação rodada 1 (achado M1 da revisão): "Carregando o card…" ficava preso pra
            sempre se `["modelo", modeloId]` desse ERRO (o effect de seed só roda com `modeloData`
            truthy/null-checked — nunca com `undefined` de erro) ou voltasse `null` (card excluído
            por outra pessoa, ou sem acesso — o efeito sai em `!modeloData`). Distingue os 3
            estados; "Voltar" já funciona nos 3 (fica na barra de rodapé, fora deste placeholder). */}
        {isEdit && !semeado ? (
          modeloErrored ? (
            <div className="p-6 space-y-3 text-sm">
              <p className="text-destructive font-medium">Não foi possível carregar o card.</p>
              <Button type="button" variant="outline" size="sm" onClick={() => refetchModelo()}>
                Tentar de novo
              </Button>
            </div>
          ) : modeloData === null ? (
            <p className="p-6 text-sm text-muted-foreground">Card não encontrado.</p>
          ) : (
            <p className="p-6 text-sm text-muted-foreground">Carregando o card…</p>
          )
        ) : (
        <fieldset disabled={salvandoNovo} aria-busy={salvandoNovo} className="flex flex-col gap-6 min-w-0 border-0 p-0 m-0">
          {/* Fix visual (prévia R13): o container usa `flex flex-col gap-6` e NÃO `space-y-6` — os grupos A/B abaixo são <fieldset> com `m-0`,
              e no Tailwind v4 o `space-y-*` (`:where(...)`, especificidade 0) perdia para o `m-0` e a Peça Teste colava na seção anterior; o `gap` não é margem. */}
          {/* Distribuição por loja do plano (Ruling 85 / P-57): "Carregando…" ou o erro com "Tentar de novo". FORA do grupo A de propósito — o grupo A é `fieldset disabled` (e `pointer-events-none`) para quem só
              edita a Peça Teste, e o botão dentro dele ficava desabilitado justo para quem precisa dele (o Salvar da Peça Teste espera a distribuição). Fica no topo do corpo, sem herdar nenhum fieldset de só leitura. */}
          {fichaVisivel && <AvisoDistribuicao d={ficha.distribuicao} />}
          {/* R9 — grupo A (do início até "Preço e Custos"): trava por `sheetSomenteLeitura` (a Peça Teste, logo depois, tem a própria permissão).
              `space-y-6` no próprio grupo (um `contents` perderia o espaçamento entre as seções — lição B1). */}
          <ReadOnlyScope value={perm.sheetSomenteLeitura}>
          <fieldset disabled={perm.sheetSomenteLeitura} className={cn("space-y-6 min-w-0 border-0 p-0 m-0", barraPonteiroFora)} data-testid="sheet-grupo-antes-peca-teste">
          {/* SETOR 1 — Informações Gerais do Produto (inclui Coleção · Subcoleção · Linha · Lançamento · Mês · Ano, pelo slot `colecaoCampos`) */}
          <InfoGeraisSecao numero={numeros.info} selo={seloDe("info")} travaIntegracao={travaIntegracao}
            ncmServidor={baseRef.current?.draft.ncm ?? null}
            draft={draft} setDraftTracked={setDraftTracked}
            grupoSel={grupoSel} setGrupoSel={setGrupoSel}
            grupos={grupos} categorias={categorias} estilistas={estilistas}
            sub1Opts={sub1Opts} sub2Opts={sub2Opts} fl={fl} origemOpcoes={origemOpcoesLista}
            avisoExpTrava={isEdit && expTravaCard.congelada ? <AvisoExpTrava modeloId={modeloId} /> : null}
            // Pós-F: as medidas do CQ do PCP (só leitura) no fim da seção 1 — só com card SALVO e só no Sheet aberto pela página do Planejamento (`mostraMedidasCq`).
            cqMedidas={isEdit && mostraMedidasCq(contexto) ? <CqMedidasBloco modeloId={modeloId} tamanhoTipo={draft.tamanho_tipo} /> : null}
            nomeLoja={nomeLoja}
            planBloqueado={perm.planBloqueado}
            compartilhadoBloqueado={perm.compartilhadoBloqueado}
            lacrado={lacre.lacrado}
            statusDesenvolvimento={(modeloData as any)?.status_desenvolvimento ?? null}
            // Card NOVO (Dialog): não há o que fechar antes do 1º Salvar — a célula não aparece (o card nasce aberto; o DEFAULT da coluna).
            lacradoCelula={isEdit ? <LacradoBotao lacre={lacre} tz={tzLoja} estado={estadoLacrado} onClick={() => aoAcaoLacrado(lacre.lacrado ? "reabrir" : "fechar")} /> : undefined}
            versaoAnterior={versaoAnterior} versaoAnteriorCarregando={versaoAnteriorCarregando}
            versaoAnteriorErro={versaoAnteriorErro} onTentarVersaoAnterior={tentarVersaoAnterior}
            keywordsLoja={keywordsLoja.valor} keywordsLojaPronto={keywordsLoja.pronto} keywordsLojaErro={keywordsLoja.erro} keywordsLojaTentando={keywordsLoja.tentando}
            onRecarregarKeywordsLoja={keywordsLoja.recarregar}
            colecaoCampos={(
              // 11/dez/2026 (dono): a antiga seção "Coleção" virou parte da seção 1 — os 6 campos entram por este slot,
              // entre as Subcategorias e o Título para a página (Sheet E Dialog "Novo Modelo": o mesmo JSX atende os dois).
              <ColecaoCampos
                draft={draft} setDraftTracked={setDraftTracked} fl={fl}
                otbOn={otbOn} colecoes={colecoes} orc={orc} subcolecoesOpts={subcolecoesOpts}
                linhas={linhas} meses={meses} anos={anos}
                lancamentos={lancamentos} lancPronto={lancPronto} lancErro={lancErro} lancRefetch={lancRefetch} onTrocarDestino={aoTrocarDestino}
                compartilhadoBloqueado={perm.compartilhadoBloqueado} planBloqueado={perm.planBloqueado}
              />
            )}
          />

          {/* Desenvolvimento (veio do Dev, F3.1; F3.6: título sem "— equipe e cronograma" e SEM a REF, que foi para "Códigos").
              Sempre visível — independe da etapa — p/ quem vê o Desenvolvimento (decisão F3 #8); recolhida (decisão 6); só no
              card existente. O <fieldset> fica DENTRO da seção (o cabeçalho continua abrindo/fechando com o card travado). */}
          {vis.desenvolvimento && (
            <Secao id="desenvolvimento" titulo="Desenvolvimento" numero={numeros.desenvolvimento} selo={seloDe("desenvolvimento")} defaultOpen={false}>
              <AvisoCamposDev motivo={motivoTravaDev} />
              <fieldset disabled={devBloqueado} className="contents">
                <DevEquipeSection
                  draft={draft}
                  setDraftTracked={setDraftTracked}
                  campoVisivel={campoVisivelDev}
                  bloqueado={devBloqueado}
                  camposCopiados={ficha.camposCopiados}
                  onCampoEditado={ficha.onCampoEditado}
                  linhasEmConflito={new Set(conflitos.filter((c) => c.path.startsWith("linha:")).map((c) => c.path.slice("linha:".length)))}
                />
              </fieldset>
            </Secao>
          )}

          {/* Modelista (dez/2026): logo depois de Desenvolvimento — a lista dos modelistas + o Molde (texto livre). As MESMAS linhas de
              `draft.colaboradores` da Equipe (só outra visão por tipo; nada migra). Mesma visibilidade (`equipeVisivel`) e mesma trava do
              Desenvolvimento (`devBloqueado`): quem edita a Equipe edita a Modelista e o Molde. */}
          {vis.modelista && (
            <Secao id="modelista" titulo="Modelista" numero={numeros.modelista} selo={seloDe("modelista")} defaultOpen={false}>
              <AvisoCamposDev motivo={motivoTravaDev} />
              <fieldset disabled={devBloqueado} className="contents">
                <ModelistaSecao
                  draft={draft}
                  setDraftTracked={setDraftTracked}
                  bloqueado={devBloqueado}
                  linhasEmConflito={new Set(conflitos.filter((c) => c.path.startsWith("linha:")).map((c) => c.path.slice("linha:".length)))}
                />
              </fieldset>
            </Secao>
          )}

          {/* F3.6 — "4. Códigos" (spec 2026-09-25 §5.1; F3.5b do SKU): a REF que saiu da seção 3 (mesma exibição/trava) +
              "Tamanho em" + SKUs por variante × tamanho. Só no card existente. */}
          {vis.codigos && modeloId && (
            <Secao id="codigos" titulo="Códigos" numero={numeros.codigos} selo={seloDe("codigos")} defaultOpen={false}>
              {travaIntegracao.has("sku") && <p className="text-xs text-muted-foreground">{TEXTO_SKU_TRAVADO}</p>}
              <CodigosSecao
                draft={draft}
                setDraftTracked={setDraftTracked}
                rotuloRef={fl("ref")}
                refVisivel={kanbanCard.refVisivel}
                refEditavel={refEditavel}
                refPrevia={regerarRef.pendente?.refNova ?? refParaPrevia({ refVaiNoSalvar: refEditavel, refRascunho: draft.ref, refSalva: (modeloData as any)?.ref ?? "" })}
                skus={skus}
                aGravar={skusAGravar}
                regerarRef={regerarRef}
                // origem GRAVADA (nunca o rascunho): revenda/importado têm REF própria e espelho — o botão nem aparece
                origemInterno={((modeloData as any)?.origem ?? "interno") === "interno"}
                // a prévia da REF é calculada sobre o estado SALVO: REF/categoria/sub1 do rascunho = as salvas
                rascunhoLimpo={draft.ref === ((modeloData as any)?.ref ?? "")
                  && draft.categoria_principal_id === ((modeloData as any)?.categoria_principal_id ?? null)
                  && draft.subcategoria1_id === ((modeloData as any)?.subcategoria1_id ?? null)}
                // R4 — grade/tecidos do rascunho ainda não salvos: a prévia usa a grade SALVA (só um aviso).
                bomSujo={ficha.dirty || gradeRevendaDirty}
                podeVerSkus={podeVerPlanejamento}
                podeEditarSkus={podeEditarPlanejamento && !travaIntegracao.has("sku")}
              />
            </Secao>
          )}

          {/* Ajustes na Prova (veio do Dev — F3.1): fio de comentários que grava NA HORA (fora do Salvar). Comprado
              segue a seção "prova" do Fluxo de Revenda (default: escondida). Trava = fieldset, como no Dev. */}
          {vis.prova && modeloId && (
            <Secao id="prova" titulo="Ajustes na Prova" numero={numeros.prova} selo={<SeloProvaBadge modeloId={modeloId} />} defaultOpen={false}>
              <AvisoCamposDev motivo={motivoTravaDev} />
              <fieldset disabled={devBloqueado} className="contents">
                <ModeloAjustesProvaSection modeloId={modeloId} />
              </fieldset>
            </Secao>
          )}

          {/* F3.2 — seções vindas do Desenvolvimento: Tecidos/Forros/Entretelas · Aviamentos · Insumos · Grade (ordem
              do mockup aprovado). SEMPRE visíveis (recolhidas) p/ quem vê o Desenvolvimento; editáveis p/ quem o
              edita (decisão F3 #8); só produto interno (comprado = F3.4). Substituem o "Tecido Planejado". */}
          {fichaVisivel && modeloId && (
            // Custo FECHADO: a composição (Tecidos/Aviamentos/Insumos/Grade/CAD) fica só-leitura — a ficha já trava (`custoFechado` em `useFichaTecnica`);
            // o `ReadOnlyScope` cobre também o que abre por cima (seletores/diálogos). O servidor recusa `custo_fechado` de qualquer jeito.
            <ReadOnlyScope value={perm.sheetSomenteLeitura || custoFechado}>
              <BomSecoes
                ficha={ficha}
                numeros={numeros}
                visiveis={secFicha}
                modeloId={modeloId}
                estoque={estoqueMap}
                ordemEnviada={enviada}
                proporcoes={draft.proporcoes ?? {}}
                // P-120 A (plano tamanho-em, Tarefa 7) — a Grade do card INTERNO mostra só o lado escolhido.
                tamanhoTipo={draft.tamanho_tipo}
                avisoGradeLacrada={gradeLacrada ? textoGradeLacrada(lacre) : null}
              />
            </ReadOnlyScope>
          )}

          {/* F3.2 / G-mockup R3 — só no Dialog "Novo Modelo", ANTES da Mão de obra (gen_novo.py): o mesmo seletor do
              antigo "Tecido Planejado" (preço/m + estoque) GRAVA o BOM como Tecido 1..N (só o artigo) logo após o
              INSERT. No card existente os tecidos moram na seção "Tecidos / Forros / Entretelas" (BOM, logo acima) e a
              lista `tecidos_planejados` é derivada. */}
          {vis.tecidos_novo && (
          <Secao id="tecidos_novo" titulo="Tecidos" numero={numeros.tecidos_novo} defaultOpen>
            <MultiArtigosField
              label=""
              value={draft.tecidos_planejados}
              onChange={(v) => setDraftTracked((d) => ({ ...d, tecidos_planejados: v }))}
              artigos={artigos}
              estoque={estoqueMap}
              max={3}
            />
            <p className="text-xs text-muted-foreground">Ao salvar, cada tecido vira Tecido 1, 2 e 3 do BOM (só o tecido — cores, consumo e grade você completa no card).</p>
          </Secao>
          )}

          {/* urg R2 T12 (P-306 B) — só no Dialog "Novo Modelo" interno: Insumos pré-preenchidos com o padrão da loja. Rascunho — só grava
              ao Salvar (`salvar_insumos_iniciais` logo após o INSERT). Carregando/erro de rede: o Salvar espera (P-57). */}
          {vis.insumos_novo && (
            <Secao id="insumos_novo" titulo="Insumos" numero={numeros.insumos_novo} defaultOpen>
              {insumosPadrao.carregando ? (
                <p className="text-sm text-muted-foreground">Carregando insumos padrão…</p>
              ) : insumosPadrao.erro ? (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300">
                  <span>Não foi possível carregar os insumos padrão da loja. O Salvar fica travado até carregar.</span>
                  <Button type="button" variant="outline" size="sm" onClick={insumosPadrao.tentarDeNovo}>Tentar de novo</Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">Pré-preenchido com os insumos padrão da loja (Config da Loja). Ajuste à vontade — só grava ao Salvar.</p>
                  {insumosPadrao.orfaos > 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-300">{textoOrfaosInsumosPadrao(insumosPadrao.orfaos)}</p>
                  )}
                  <InsumosNovoEditor
                    rows={insumosNovos}
                    etiquetas={insumosPadrao.etiquetaOpts}
                    etiquetaMap={insumosPadrao.etiquetaMap}
                    onChangeRow={mudarInsumoNovo}
                    onAdd={() => setInsumosNovos((rs) => (rs.length >= LIMITE_INSUMOS_INICIAIS ? rs : [...rs, insumoNovo(lossPadrao)]))}
                    onRemove={(idx) => setInsumosNovos((rs) => rs.filter((_, i) => i !== idx))}
                  />
                </div>
              )}
            </Secao>
          )}

          {/* F3.6 (R1) — só no Dialog "Novo Modelo" (a seção Preço não existe nele): a MESMA M.O. da tabela do Sheet. */}
          {vis.mao_obra_novo && (
            <Secao id="mao_obra_novo" titulo="Mão de obra" numero={numeros.mao_obra_novo} defaultOpen={false}>
              {editorMaoObra}
              {obsMaoObra && <div className="mt-3">{obsMaoObra}</div>}
            </Secao>
          )}

          {/* SETOR 3 — Preço (só na edição; na criação o custo vem do BOM depois) */}
          {vis.preco && (
          <Secao id="preco" titulo="Preço e Custos" numero={numeros.preco}
            selo={<>{seloDe("preco")}<FechamentoResumoSelo estado={fechamento} tz={tzLoja} /></>} defaultOpen={false}>
            {/* Fechamento (Task 4): 3 selos (Custo · Preço varejo · Preço atacado — verde quando fechado) + Fechar/Reabrir. Vale p/ TODA origem (interno e comprado). */}
            <FechamentoBarra
              estado={fechamento} tz={tzLoja}
              podeFecharCusto={permiteFecharCusto} podeFecharPreco={permiteFecharPreco}
              sujo={dirty} ocupado={fechamentoMut.isPending || save.isPending}
              onAcao={aoAcaoFechamento}
            />
            {!isRevenda ? (
              // MANUFATURADO — §K: custo/markup/preço vêm de OUTRA etapa (BOM/CAD +
              // Serviços; linha do Cadastro; cálculo de preco.ts) → tira de resumo + atalho
              // ⧉ pra etapa dona, NUNCA campo travado. Só "Preço para venda" é campo desta
              // tela (nasce vazio, placeholder = sugerido — §D). Nada de dado/RPC muda: são
              // os MESMOS valores (custo/markup/preco/precoSug/markupReal), só a apresentação.
              // Seção Preço TABULADA + FUNDIDA (set/2026): tabela em 3 partes (Preços · M.O. por faixa ·
              // Custos), colunas Descrição · Markup · Valores · Obs. Coluna Valores = só NÚMEROS; todo
              // contexto (selo estimado/previsto/real, badge de faixa da M.O., histórico, fórmula) vai na
              // Obs. Deploy C: a linha "Consumo de tecido" saiu; o custo de tecido vem sempre da soma dos
              // tecidos da ficha/CAD. F3.6: a Mão de obra (MaoObraEditor) mora DENTRO desta tabela
              // (slots `blocoMaoObra`/`obsMaoObra`, logo abaixo da linha "Mão de obra"/"Custo total").
              <PrecoTabela
                markupReal={markupReal} precoSug={precoSug} precoBase={precoBaseMO} precoDigitado={precoVendaDigitado}
                draftPrecoVenda={draft.preco_venda}
                onPrecoVenda={(v) => setDraftTracked((d) => ({ ...d, preco_venda: numOr0(v) > 0 ? Number(v) : null }))}
                seloCusto={custoBase.selo} custoBase={custo}
                aviamento={draft.custo_simulado.aviamento ?? null} maoObraDev={maoObraDevLive}
                onAviamento={(v) => setSim({ aviamento: numOr0(v) > 0 ? Number(v) : null })}
                materiaisBase={materiaisSetor} custoPrevisto={custoPrevisto}
                // Fix pós-rebase (item 7) — Σ dos custos adicionais (entra no estimado): linha só-leitura quando não há a ficha.
                custosAdicionaisSoma={veCustos ? somaCustosAdicionais(draft.custos_adicionais) : 0}
                linhaFaixas={linhaFaixas}
                moMin={moMin} moIdeal={moIdeal} moMax={moMax} moStatusFaixa={moStatusFaixa}
                // Fix round 4 (item 2) — `veCustos` (união das 2 permissões, decisão F3 #2) no lugar de
                // `podeVerCustos` sozinho: a Parte 3 (M.O. por faixa) da tabela é gated por esta prop.
                // Custo FECHADO: a estimativa editável (aviamento → `custo_simulado`) também trava.
                podeVerCustos={veCustos} podeVerPreco={veVarejo} podeEditarCustos={podeEditarCustos && !custoFechado} podeEditarPreco={podeEditarPreco} markupFaixaOn={markupFaixaOn}
                travaPrecoVenda={travaIntegracao.has("preco_venda")} travaPrecoAnterior={travaIntegracao.has("preco_anterior")}
                precoVendaFechado={varejoFechado}
                // Task 7 — Preço de ATACADO do interno: digitado direto (sem markup), chave própria e independente do varejo. Também exige
                // `podeEditarPlanejamento` (como o varejo, `podeEditarPreco`): sem ele `aplicarRegrasCamposPlanejamento` apaga `preco_atacado` do payload em silêncio.
                draftPrecoAtacado={draft.preco_atacado}
                onPrecoAtacado={(v) => setDraftTracked((d) => ({ ...d, preco_atacado: numOr0(v) > 0 ? Number(v) : null }))}
                podeVerPrecoAtacado={veAtacado} podeEditarPrecoAtacado={editaAtacado && podeEditarPlanejamento} atacadoFechado={atacadoFechado}
                // Só o INTERNO ganha esta linha; o importado mantém o atacado próprio (preço fixo/n1) e a revenda o `PrecoRevendaBloco`.
                origemInterna={!isComprado}
                // Fix round 1 (I-2, review Task 22) — sem `piOn`, o gravador de preço fixo do importado
                // (usePlanejamentoSave.ts, n1) nunca roda: editar aqui seria descartado em silêncio. `!isComprado`
                // já garante que `draft.origem` só pode ser "importado" (não "revenda", que usa o outro ramo/
                // `PrecoRevendaBloco` — `!isRevenda` acima) ou "interno" (para quem `piOn` é irrelevante).
                precoImportadoOff={draft.origem === "importado" && !piOn}
                planBloqueado={perm.planBloqueado}
                // F3.2 — decisão F3 #2 + mockup (R9c): custos do BOM como LINHAS desta tabela, p/ quem vê custos no
                // Planejamento OU no Desenvolvimento; custos adicionais editáveis só sem trava (`ficha.podeEditarCustosAdicionais` = `podeEditar` SEM a trava do recebimento confirmado: o dono travou só material, grade e origem — Tarefa 3, rodada 1, I-2).
                // F3.4 — linhas "Custos do BOM" e custos adicionais só no INTERNO: no comprado não entram no custo
                // (`_custo_unitario_modelos_core` ramos revenda/importado) — mostrar confundiria a tabela do importado.
                custosBom={!isComprado && ficha.habilitada && ficha.carregado && veCustos ? {
                  totais: ficha.totais,
                  custosAdicionais: draft.custos_adicionais,
                  onChange: (v) => setDraftTracked((d) => ({ ...d, custos_adicionais: v })),
                  editavel: ficha.podeEditarCustosAdicionais,
                  copiados: ficha.camposCopiados,
                  onEditado: ficha.onCampoEditado,
                } : null}
                // F3.6 (R16) — a M.O. entra na tabela (linha "Mão de obra" + Obs. abaixo do "Custo total").
                blocoMaoObra={moBlocoVisivel ? editorMaoObra : null}
                obsMaoObra={moBlocoVisivel ? obsMaoObra : null}
                // F3.6 (ruling 11) — Preço anterior (grava no Salvar; payload só com podeEditarPreco — usePlanejamentoSave).
                precoAnterior={draft.preco_anterior}
                onPrecoAnterior={(v) => setDraftTracked((d) => ({ ...d, preco_anterior: v }))}
                versaoAnterior={versaoAnterior} versaoAnteriorCarregando={versaoAnteriorCarregando}
            versaoAnteriorErro={versaoAnteriorErro} onTentarVersaoAnterior={tentarVersaoAnterior}
                // T8 — modo Markup avançado: troca a ,90 pela sugestão inteligente da matriz (faixas clicáveis).
                // No modo simples `sugestaoMarkupAtivo=false` e a tabela ignora tudo isto (comportamento de hoje).
                sugestaoMarkupAtivo={sugestaoMk.ativo && !isComprado}
                sugestaoMarkup={sugestaoAvancada}
                sugestaoMarkupCarregando={sugestaoMk.carregando}
                sugestaoAlvoMin={sugestaoMk.precoMin} sugestaoAlvoMax={sugestaoMk.precoMax}
              />
            ) : (
              // REVENDA — fora do escopo aprovado do §K: segue como CampoRO + os 2 markups
              // digitáveis (mesma fonte de ProdutoCard.tsx no planejador Produto Acabado,
              // bidirecional) + Preço atacado/varejo FIXO (preço exato digitado, sem derivar do markup).
              <PrecoRevendaBloco rv={revenda} custoReal={custoReal} piRevenda={piRevenda} draft={draft}
                blocoMaoObra={moBlocoVisivel ? editorMaoObra : null} obsMaoObra={moBlocoVisivel ? obsMaoObra : null}
                podeEditarPreco={podeEditarPreco}
                podeEditarPrecoComprado={podeEditarPrecoComprado}
                podeEditarAtacado={editaAtacado}
                veVarejo={veVarejo} veAtacado={veAtacado}
                planBloqueado={perm.planBloqueado}
                varejoFechado={varejoFechado} atacadoFechado={atacadoFechado}
                travaVarejo={travaIntegracao.has("preco_venda")} travaPrecoAnterior={travaIntegracao.has("preco_anterior")}
                precoAnterior={draft.preco_anterior}
                onPrecoAnterior={(v) => setDraftTracked((d) => ({ ...d, preco_anterior: v }))}
                versaoAnterior={versaoAnterior} versaoAnteriorCarregando={versaoAnteriorCarregando}
            versaoAnteriorErro={versaoAnteriorErro} onTentarVersaoAnterior={tentarVersaoAnterior} />
            )}
          </Secao>
          )}

          </fieldset>
          </ReadOnlyScope>

          {/* R9 — Peça Teste (logo depois de "Preço e Custos"): permissão PRÓPRIA; some quando nenhum serviço da M.O. exige peça teste. */}
          {vis.peca_teste && (
            // C-056 — o `fieldset` do SheetContent deixou de cobrir a seção para quem só VÊ (ele travava também o cabeçalho): a MESMA condição de antes (`sheetSomenteLeitura && !podeEditarPT`)
            // é reposta aqui, só em volta da seção. O cabeçalho (`BotaoNavegacao`) e o "Tentar de novo" (`span role="button"`) não são <button> e seguem vivos; quem edita a seção não é afetado.
            <fieldset disabled={perm.sheetSomenteLeitura && !podeEditarPT} className="contents" data-testid="sheet-peca-teste-leitor">
              <PecaTesteSecao
                numero={numeros.peca_teste}
                selo={seloDe("peca_teste")}
                estado={pt.estado}
                base={pt.base}
                somenteLeitura={!podeEditarPT}
                carregando={pt.carregando}
                erro={pt.erro}
                onTentarDeNovo={pt.tentarDeNovo}
                linhasNovas={ptLinhasNovas}
                conflitos={pt.conflitos}
                onResolverConflito={pt.resolverConflito}
                onEditarAtual={pt.editarAtual}
                onAprovar={pt.aprovarAtual}
                onDesfazer={pt.desfazerAtual}
                onReprovar={pt.reprovarAtual}
                onTrocarFornecedor={pt.trocarFornecedor}
                onAdicionarTrilha={pt.adicionarTrilha}
                onCorrigir={pt.corrigirTentativa}
                onExcluir={pt.excluirTentativa}
                onMudarDecisao={pt.mudarDecisaoTentativa}
                mini={miniEx}
                onEditarMini={pt.editarMini}
                onEditarMiniTentativa={pt.editarMiniTentativa}
                avisos={pt.avisos}
              />
            </fieldset>
          )}

          {/* R9 — grupo B (depois da Peça Teste até o fim): mesma trava do grupo A. */}
          <ReadOnlyScope value={perm.sheetSomenteLeitura}>
          <fieldset disabled={perm.sheetSomenteLeitura} className={cn("space-y-6 min-w-0 border-0 p-0 m-0", barraPonteiroFora)} data-testid="sheet-grupo-depois-peca-teste">
          {/* Revenda (Task 7): produto vinculado (Produto Acabado) — atalho ⧉ ou criar. */}
          {vis.produto_acabado && (isRevenda ? (
            <ProdutoAcabadoSecao rv={revenda} contexto={contexto} modeloId={modeloId} navigate={navigate} numero={numeros.produto_acabado} podeAcoesPlanejamento={perm.podeAcoesPlanejamento} />
          ) : (
            <ProdutoImportadoSecao gc={gradeComprado} navigate={navigate} numero={numeros.produto_acabado} />
          ))}

          {/* Revenda (Task 7): grade cor×tamanho editável — por variante do produto (rótulo
              cor·apelido) × tamanhos ativos da proporção (grupo Acessórios = coluna única
              "UN"); lê/grava `modelo_grades` (variante_numero=ordem). */}
          {vis.grade_revenda && (
            <GradeRevendaSecao gc={gradeComprado} numero={numeros.grade_revenda} selo={seloDe("grade_revenda")} motivoSomenteLeitura={motivoGradeSomenteLeitura} motivoSemProduto={motivoSemProdutoComprado} tamanhoTipo={draft.tamanho_tipo} avisoGradeLacrada={gradeLacrada ? textoGradeLacrada(lacre) : null} />
          )}

          {/* SETOR 5 — Anexos. P-53 A (fix 1, m-2): croqui/desenho/fotos são COMPARTILHADOS (o Dev antigo também
              gravava — payload :1878-1945); a trava pós-Explosão (devBloqueado, abaixo) sozinha era contornável
              por quem só edita o DEV com o card já pós-Explosão (fix 2, item 7: comentário original dizia
              "Planejamento" por engano) — agora exige perm.compartilhadoBloqueado também. */}
          <Secao id="anexos" titulo="Anexos e Shooting" numero={numeros.anexos} selo={seloDe("anexos")} defaultOpen={false}>
            <fieldset disabled={perm.compartilhadoBloqueado} className="contents">
            <div className="grid sm:grid-cols-2 gap-4">
              <SingleFileField
                label="Foto do Croqui"
                corvoAlvo="anexo_croqui"
                path={draft.croqui_url}
                onUpload={(f) => uploadCroqui.mutate(f)}
                onRemove={() => setDraftTracked((d) => ({ ...d, croqui_url: "" }))}
              />
              <SingleFileField
                label="Desenho Técnico"
                corvoAlvo="desenho_tecnico_anexado"
                path={draft.desenho_tecnico_url}
                onUpload={(f) => uploadDesenho.mutate(f)}
                onRemove={() => setDraftTracked((d) => ({ ...d, desenho_tecnico_url: "" }))}
              />
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <fieldset disabled={travaIntegracao.has("fotos_modelo")} className="contents">
                <PhotoList label="Foto do Modelo" corvoAlvo="anexo_modelo" paths={draft.fotos_modelo}
                  onAdd={(f) => uploadMutation.mutate({ file: f, key: "fotos_modelo" })}
                  onRemove={(i) => setDraftTracked((d) => ({ ...d, fotos_modelo: d.fotos_modelo.filter((_, j) => j !== i) }))} />
              </fieldset>
              <PhotoList label="Foto de Referência" corvoAlvo="fotos_referencia_anexadas" paths={draft.fotos_referencia}
                onAdd={(f) => uploadMutation.mutate({ file: f, key: "fotos_referencia" })}
                onRemove={(i) => setDraftTracked((d) => ({ ...d, fotos_referencia: d.fotos_referencia.filter((_, j) => j !== i) }))} />
            </div>
            </fieldset>
            {/* F7 Armário — "Foto por cor" (vitrine): 1 foto por variante (modelo×cor), para as 3 origens.
                Grava NA HORA pela RPC `modelo_variante_foto_salvar` (fora do Salvar, como as Observações);
                sem foto da variante, o Armário usa a capa do modelo. Card novo = "Salve o card primeiro". */}
            <FotoPorCorSecao
              modeloId={modeloId}
              capaModelo={fotoPrincipal(draft)}
              somenteLeitura={perm.compartilhadoBloqueado}
            />
            {/* Shooting por cor: foto feita + data por cor (`controle_qualidade.shooting_variantes`), grava NA HORA pela RPC
                `shooting_definir` (só a cor alterada; fora do Salvar). Card novo = "Salve o card primeiro". */}
            <ShootingPorCorSecao
              modeloId={modeloId}
              shootingVariantes={(() => {
                const cq = (cqInfo as any)?.controle_qualidade;
                return (Array.isArray(cq) ? cq[0] : cq)?.shooting_variantes ?? null;
              })()}
              somenteLeitura={perm.compartilhadoBloqueado}
            />
            {/* Ficha de Medida + Observações Gerais (vieram do Dev — F3.1): card existente, quem vê o Dev e (comprado)
                seção "s6" ligada no Fluxo de Revenda. Travam com `devBloqueado` (regra própria — Observações Gerais
                E Ficha de Medida são compartilhadas também, mas mantidas na trava do Dev como já era, ver AvisoCamposDev). */}
            {isEdit && modeloId && podeVerDev && campoVisivelDev("s6") && (
              <>
                <AvisoCamposDev motivo={motivoTravaDev} />
                <fieldset disabled={devBloqueado} className="contents">
                  <AnexosDevCampos
                    fichaMedidaUrl={draft.ficha_medida_url}
                    onUploadFicha={(f) => uploadFicha.mutate(f)}
                    onRemoverFicha={() => setDraftTracked((d) => ({ ...d, ficha_medida_url: "" }))}
                    observacoesGerais={draft.observacoes_gerais}
                    onObservacoesGerais={(v) => setDraftTracked((d) => ({ ...d, observacoes_gerais: v }))}
                  />
                </fieldset>
              </>
            )}
          </Secao>

          {/* Observações (veio do Dev — F3.1): blocos com a Composição automática, gravam NA HORA (fora do Salvar).
              Reuso DIRETO de `ModeloObservacoes` (o card dele tem título próprio "Observações" — aceito: o
              componente é compartilhado com o Sheet do Dev e não muda até a F5). */}
          {vis.observacoes && modeloId && (
            <Secao id="observacoes" titulo="Observações" numero={numeros.observacoes} selo={<SeloObservacoesBadge modeloId={modeloId} />} defaultOpen={false}>
              <AvisoCamposDev motivo={motivoTravaDev} />
              <fieldset disabled={devBloqueado} className="contents">
                <ModeloObservacoes modeloId={modeloId} readOnly={devBloqueado} />
              </fieldset>
            </Secao>
          )}

          {/* SETOR 6 — Lançamento (gate: valor de serviços aprovado + data; CQ liberado só com o módulo Produção — P-252 A) */}
          {vis.lancamento && (
            <Secao id="lancamento" titulo="Lançamento" numero={numeros.lancamento} selo={seloDe("lancamento")} defaultOpen={false}>
              <div className="flex flex-wrap items-end gap-3">
                {/* P-53 A: Data de Lançamento (planejada e real) é SÓ do Planejamento. */}
                <fieldset disabled={perm.planBloqueado} className="contents">
                <div className="grid gap-1 flex-1 min-w-[180px]" data-corvo-alvo="data_lancamento_preenchida">
                  <Label>Data de Lançamento (planejada)</Label>
                  <DateField
                    value={draft.data_lancamento ?? ""}
                    onChange={(e) => setDraftTracked((d) => ({ ...d, data_lancamento: e.target.value || null }))}
                    data-colab-path="data_lancamento"
                  />
                </div>
                <div className="grid gap-1 flex-1 min-w-[180px]" data-corvo-alvo="data_lancamento_real_preenchida">
                  <Label>Data de Lançamento Real</Label>
                  {/* Sempre preenchida manualmente; exigida pelo botão Lançar (nunca preenche automático). */}
                  <DateField
                    value={draft.data_lancamento_real ?? ""}
                    onChange={(e) => setDraftTracked((d) => ({ ...d, data_lancamento_real: e.target.value || null }))}
                    data-colab-path="data_lancamento_real"
                  />
                </div>
                </fieldset>
                {/* P-53 A: Lançar/Cancelar Lançamento é ação de ciclo do Planejamento — só perm.podeAcoesPlanejamento. */}
                {perm.podeAcoesPlanejamento && (lancado ? (
                  <Button
                    variant="outline"
                    // [camada C2 · P-263 A] cancelar o lançamento desfaz: "Tem certeza?" antes (o servidor só recebe ao confirmar).
                    onClick={() => pedirConfirmacao({
                      ...textoCancelarLancamento({ nome: draft.nome, ref: draft.ref, dataLancamento: draft.data_lancamento_real }),
                      onConfirmar: () => lancar.mutate(false),
                    })}
                    disabled={lancar.isPending}
                  >
                    Cancelar Lançamento
                  </Button>
                ) : (
                  <TooltipProvider>
                    <Tooltip>
                      {/* Botão desabilitado não dispara title nativo — o span recebe o
                          hover e o tooltip lista o que falta para lançar. */}
                      <TooltipTrigger asChild>
                        <span className="inline-flex" data-corvo-alvo="lancado">
                          <Button
                            onClick={() => lancar.mutate(true)}
                            disabled={lancar.isPending || lancarBloqueios.length > 0}
                          >
                            Lançar
                          </Button>
                        </span>
                      </TooltipTrigger>
                      {lancarBloqueios.length > 0 && (
                        <TooltipContent className="max-w-[260px]">
                          <p className="font-medium">Para lançar, falta:</p>
                          <ul className="mt-1 list-disc pl-4">
                            {lancarBloqueios.map((b) => <li key={b}>{b}</li>)}
                          </ul>
                        </TooltipContent>
                      )}
                    </Tooltip>
                  </TooltipProvider>
                ))}
              </div>
              {/* A página Lançamentos é do módulo Produção e só lista card com CQ liberado: sem Produção não promete que aparece lá. */}
              {lancado && <p className="mt-2 text-xs text-emerald-600">{cqExigido ? "✓ Lançado — aparece em Lançamentos." : "✓ Lançado."}</p>}
            </Secao>
          )}
          {vis.relacionado && modeloId && (
            <Secao id="relacionado" titulo="Produto Relacionado" numero={numeros.relacionado} selo={<SeloRelacionadoBadge modeloId={modeloId} />} defaultOpen={false}>
              {/* P-53 A: adicionar/remover Produto Relacionado é ação de ciclo do Planejamento. */}
              <fieldset disabled={!perm.podeAcoesPlanejamento} className="contents">
                <ProdutoRelacionadoSetor modeloId={modeloId} />
              </fieldset>
            </Secao>
          )}

          {/* F3.3 — "Para enviar, falta…" no MOBILE (Dev :3107-3119); no desktop fica no rodapé. */}
          {mostraFaltas && (
            <p className="sm:hidden text-xs text-amber-700 dark:text-amber-300" data-testid="para-enviar-falta-mobile">
              Para enviar, falta:{" "}
              {pendenciasEnvio.map((p, i) => (
                <span key={p.label}>
                  {i > 0 && " · "}
                  {/* Fix round T7 (Important) — `p.secao` ausente = pendência SEM seção pra abrir (ex.: grade indisponível
                      por módulo desligado): texto puro, sem link/onClick, não o `<button>` de sempre.
                      C-056 (rodada 3, M-7): o link só NAVEGA (abre a seção onde se resolve) e mora num fieldset de somente leitura — por isso `BotaoNavegacao` (span role="button"),
                      NÃO `<button>` (que ficava morto para quem só VÊ o card). `como="span"`: o pai é um `<p>`. */}
                  {p.secao ? (
                    <BotaoNavegacao como="span" className="font-medium underline underline-offset-2" onAtivar={() => abrirSecao(p.secao as string)}>{p.label}</BotaoNavegacao>
                  ) : (
                    <span className="font-medium">{p.label}</span>
                  )}
                </span>
              ))}
            </p>
          )}
          </fieldset>
          </ReadOnlyScope>
        </fieldset>
        )}
        </div>
        {/* Corvo (T5), lugar "fora" (tela ≥ 640 px): IRMÃO do container rolável, DENTRO do invólucro `relative` e ANTES do rodapé — fica acima da barra de ações, não rola com o conteúdo e
            mora FORA da borda esquerda da ficha, na área escura (continua dentro do Sheet no DOM: o Sheet é modal e um corvo de fora faria o clique FECHAR a ficha).
            Fora de todo `fieldset`/`ReadOnlyScope`: quem só VÊ o card também clica o corvo. (O lugar "cabecalho" é o da coluna da foto, lá em cima.) */}
        {corvoLugar === "fora" && mascoteCorvo}
        </div>

        {/* F3.3 — rodapé do mockup (gen_main.py:118-124): Voltar · Excluir · [Para enviar, falta…] · ⋯ · [Enviar Ordem de
            Criação | Enviar à Explosão] · [Editar] · Salvar. Duplicar / Importar dados / Ficha Técnica / Cancelar Ordem de
            Criação moram no ⋯ (§L). */}
        {/* Campos obrigatórios (Deploy E, Task 9): o aviso fixo da etapa logo acima da barra de ações — o botão Salvar continua no lugar (preencher só o obrigatório tem de poder salvar); depois de uma recusa do
            Salvar vira "Para salvar, preencha: …" enquanto o rascunho ainda deixa o campo vazio. Quem só LÊ o card não vê (não pode preencher nem salvar). */}
        {!perm.sheetSomenteLeitura && (() => {
          const aviso = avisoDoSalvar({ recusa: recusaObrig, fixo: faltamAoVivo, decididasNaRecusa: recusaObrigMemoriaRef.current?.decididas ?? [], decididasAgora: decididasAoVivo });
          // só a RECUSA do Salvar (a que traz o título "Para salvar, preencha") é alerta para o leitor de tela; o aviso fixo da etapa é só um status
          return <AvisoObrigatorios faltam={aviso.faltam} titulo={aviso.titulo} recusa={aviso.titulo !== undefined} dica={aviso.titulo !== undefined ? dicaCadastro : null} />;
        })()}
        <div className="shrink-0 border-t bg-background px-4 py-3 flex flex-wrap items-center gap-2">
          {/* Voltar: ESQUERDA — ícone no mobile, texto no desktop. */}
          <Button variant="outline" onClick={requestClose} aria-label="Voltar" className="shrink-0 max-sm:aspect-square max-sm:px-0">
            <ArrowLeft className="h-4 w-4 mr-1 max-sm:mr-0" />
            <span className="max-sm:sr-only">Voltar</span>
          </Button>
          {/* R9 — o resto do rodapé (Excluir, ⋯, Enviar…, Editar) segue a trava de sempre; Voltar e Salvar ficam FORA (quem só edita a Peça Teste usa os dois). */}
          <ReadOnlyScope value={perm.sheetSomenteLeitura}>
          <fieldset disabled={perm.sheetSomenteLeitura} className={cn("contents", barraPonteiroFora)} data-testid="sheet-rodape-acoes">
          {/* Excluir: logo ao lado do Voltar (só no modo edição). P-53 A: ação de ciclo do Planejamento. */}
          {isEdit && perm.podeAcoesPlanejamento && (
            <Button variant="destructive" disabled={!!estadoIntegracao || lacre.lacrado || ocDoCard !== null} onClick={() => setConfirmDel(true)} aria-label="Excluir" className="shrink-0 max-sm:aspect-square max-sm:px-0">
              <Trash2 className="h-4 w-4 sm:mr-1" />
              <span className="max-sm:sr-only">Excluir</span>
            </Button>
          )}
          {/* Por que não exclui: a Integração vem PRIMEIRO; produto fechado (lacrado) e produto em pedido de compra são os outros motivos (o banco também recusa). */}
          {isEdit && perm.podeAcoesPlanejamento && (estadoIntegracao || lacre.lacrado || ocDoCard !== null) && (
            <InfoHover ariaLabel="Por que não exclui">{motivoExcluirTravado({ integracao: estadoIntegracao ? textoExcluirTravado(estadoIntegracao.estado) : null, fechado: lacre.lacrado, comOc: ocDoCard })}</InfoHover>
          )}
          {/* "Para enviar, falta…" (Dev :3136-3147): cada item abre a seção onde se resolve. Trunca (1 linha). */}
          {mostraFaltas && (
            <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground max-sm:hidden" data-testid="para-enviar-falta">
              Para enviar, falta:{" "}
              {pendenciasEnvio.map((p, i) => (
                <span key={p.label}>
                  {i > 0 && ", "}
                  {/* Fix round T7 (Important) — mesmo tratamento do bloco mobile acima: sem `secao`, texto puro; com `secao`, `BotaoNavegacao` (só navega — C-056, M-7). */}
                  {p.secao ? (
                    <BotaoNavegacao como="span" className="underline underline-offset-2 hover:text-foreground" onAtivar={() => abrirSecao(p.secao as string)}>{p.label}</BotaoNavegacao>
                  ) : (
                    <span>{p.label}</span>
                  )}
                </span>
              ))}
            </span>
          )}
          </fieldset>
          </ReadOnlyScope>
          {/* C-056 — o ⋯ mora FORA dos fieldsets das ações: quem só VÊ (ou só edita a Peça Teste) abre o menu e usa Ficha Técnica e Histórico (só leitura; "todos veem tudo").
              Nenhum item de escrita depende do fieldset (o menu renderiza em portal; ele nunca os travou): Duplicar/Importar/Cancelar Ordem só existem com o handler — que
              exige `podeAcoesPlanejamento` / `!sheetSomenteLeitura && ficha.podeEditar` / `podeAcoesPlanejamento`. Mesma ordem visual (os fieldsets são `contents`). */}
          {isEdit && (
            <MenuMaisAcoes
              className={mostraFaltas ? "max-sm:ml-auto" : "ml-auto"}
              // P-53 A (fix 1, m-5) — Duplicar é ação de ciclo do Planejamento: sem `perm.podeAcoesPlanejamento`
              // o item nem aparece (paridade com Importar/Cancelar Ordem, que já somem sem a condição deles) —
              // em vez de ficar preso em "carregando…" pra sempre.
              onDuplicar={perm.podeAcoesPlanejamento ? handleDuplicate : undefined}
              // Fix T9 I1 — devolve a condição do round 4 da F3.2 (item 7, 67e363f ~:1387-1388), perdida quando
              // o Duplicar saiu do rodapé (solto) e virou item do MenuMaisAcoes (Task 9): a `mutationFn` do
              // Duplicar lê `fichaRef.current.carregado`/`.estado.blocks` — clicar ANTES de carregar caía no
              // fallback `tecidos_planejados.slice(0,3)` em vez dos artigos reais do BOM.
              // Rebase F3.3→3adfbd3 — + a condição do micro-fix M1 da F3.2 (3adfbd3): `isEdit && !modeloData` (cache FRIO:
              // `isCompradoParaFicha` desabilita a ficha por precaução e destravaria o Duplicar antes do seed, copiando o
              // `emptyDraft()`), no `duplicando` e na dica.
              duplicando={duplicate.isPending || dupChecando || (ficha.habilitada && !ficha.carregado) || (isEdit && !modeloData)}
              duplicandoTitle={(ficha.habilitada && !ficha.carregado) || (isEdit && !modeloData) ? "Carregando a ficha…" : undefined}
              // F3.4 — só interno: o diálogo do Dev copia a grade por variante do Tecido 1, que o comprado não tem.
              onImportar={!perm.sheetSomenteLeitura && ficha.podeEditar && !isComprado ? () => importar.setAberto(true) : undefined}
              onFichaTecnica={fichaTecnica.aoClicar}
              // F5-3 — sem gate de permissão novo: a RPC `historico_modelo` é DEFINER sem portão de página (decisão do dono: todos veem tudo).
              onHistorico={() => setHistoricoAberto(true)}
              // Fix T9 I3 (ruling do controlador) — com `enviado_cad=true` o card já foi p/ a Explosão (CQ/
              // Direcionamento podem ter avançado por cima do CAD); "Cancelar Ordem" volta o card pro
              // Planejamento mas NÃO desfaz nada da Explosão — some do menu pra não sugerir uma reversão que
              // não existe. P-53 A: Cancelar Ordem é ação de ciclo do Planejamento.
              onCancelarOrdem={perm.podeAcoesPlanejamento && enviada && !enviadoCad ? () => setConfirmCancelarOrdem(true) : undefined}
              cancelandoOrdem={enviar.isPending}
            />
          )}
          <ReadOnlyScope value={perm.sheetSomenteLeitura}>
          <fieldset disabled={perm.sheetSomenteLeitura} className={cn("contents", barraPonteiroFora)} data-testid="sheet-rodape-acoes-enviar">
          {/* P-53 A: Enviar Ordem de Criação é ação de ciclo do Planejamento. */}
          {isEdit && !enviada && perm.podeAcoesPlanejamento && (
            <TooltipProvider>
              <Tooltip>
                {/* Botão desabilitado não dispara title nativo — o span recebe o hover e o tooltip lista o que falta. */}
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0" data-corvo-alvo="enviar_ordem">
                    <Button variant="secondary" onClick={() => enviar.mutate(true)} disabled={enviar.isPending || enviarBloqueios.length > 0}>
                      <span className="sm:hidden">Enviar Ordem</span>
                      <span className="hidden sm:inline">Enviar Ordem de Criação</span>
                    </Button>
                  </span>
                </TooltipTrigger>
                {enviarBloqueios.length > 0 && (
                  <TooltipContent className="max-w-[260px]">
                    <p className="font-medium">Para enviar a Ordem de Criação, falta:</p>
                    <ul className="mt-1 list-disc pl-4">
                      {enviarBloqueios.map((b) => <li key={b}>{b}</li>)}
                    </ul>
                  </TooltipContent>
                )}
              </Tooltip>
            </TooltipProvider>
          )}
          {mostraEnviarExplosao && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0" data-corvo-alvo="enviar_explosao">
                    <Button
                      variant="secondary"
                      onClick={() => setConfirmEnviarExplosao(true)}
                      disabled={!podeEnviarExplosaoAgora}
                      aria-label="Enviar à Explosão"
                      className="max-sm:aspect-square max-sm:px-0"
                    >
                      {enviarExplosao.isPending ? <Loader2 className="h-4 w-4 animate-spin sm:mr-1" /> : <Send className="h-4 w-4 sm:mr-1" />}
                      <span className="max-sm:sr-only">Enviar à Explosão</span>
                    </Button>
                  </span>
                </TooltipTrigger>
                {motivoEnvioBloqueado && <TooltipContent className="max-w-[260px]">{motivoEnvioBloqueado}</TooltipContent>}
              </Tooltip>
            </TooltipProvider>
          )}
          {/* [modularidade F2] Toque no celular não tem hover: o motivo do módulo também sai num InfoHover ao lado do botão. */}
          {mostraEnviarExplosao && !requerEs.ok && requerEs.faltam.length > 0 && (
            <InfoHover ariaLabel="Por que não envia à Explosão">{requerEs.motivo}</InfoHover>
          )}
          {/* Trava pós-Explosão (decisão F3 #1): "Editar" destrava os campos vindos do Dev (BOM e CAD incluídos); o Salvar re-trava. */}
          {isEdit && enviadoCad && !editandoDev && podeEditarDev && (
            <Button
              variant="secondary"
              onClick={() => setEditandoDev(true)}
              aria-label="Editar"
              title="Enviado à Explosão — destrava os campos vindos do Desenvolvimento"
              className="shrink-0 max-sm:aspect-square max-sm:px-0"
            >
              <Pencil className="h-4 w-4 sm:mr-1" />
              <span className="max-sm:sr-only">Editar</span>
            </Button>
          )}
          </fieldset>
          </ReadOnlyScope>
          {/* P-53 A: Salvar habilitado com !perm.sheetSomenteLeitura (antes dependia só da trava da página).
              Fix hidratação (P-57 A): + trava até o seed (isEdit && !semeado) — sem isso o Salvar fica
              habilitado em cima do emptyDraft() e grava vazio por cima do servidor. */}
          <Button className={`shrink-0 max-sm:aspect-square max-sm:px-0${!isEdit ? " ml-auto" : ""}`} aria-label="Salvar" onClick={salvarComConfirmacaoRegerar} disabled={(perm.sheetSomenteLeitura && !(podeEditarPT && pt.dirty)) || save.isPending || enviarExplosao.isPending || (isEdit && !semeado) || secaoInsumosNovo.bloqueiaSalvar || ficha.distribuicao.pendente}>
            <Save className="h-4 w-4 sm:mr-1" />
            <span className="max-sm:sr-only">Salvar</span>
          </Button>
        </div>

        {dialogConfirmacao}
        {dialogEstorno}
        {dialogRegerarRef}
        {/* E1 (delta da sobra §13.3) — confirmação da sobra pela proporção, ANTES de salvar (handleSave e o Salvar do Enviar à Explosão): Confirmar grava, Cancelar não faz nada. */}
        <ConfirmarSobraDialog itens={dialogoSobra.itens} onConfirmar={dialogoSobra.confirmar} onCancelar={dialogoSobra.cancelar} />
        {dialogReabrirCusto}
        {dialogLacrado}

        <AlertDialog open={confirmDel} onOpenChange={setConfirmDel}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir modelo?</AlertDialogTitle>
              <AlertDialogDescription>Esta ação não pode ser desfeita.</AlertDialogDescription>
              {/* A leitura dos pedidos de compra chegou com o diálogo já aberto e trouxe OC: o Excluir desabilita e a frase do dono explica (o banco recusaria de qualquer jeito). */}
              {ocDoCard !== null && (
                <p role="status" data-testid="aviso-excluir-card-com-oc" className="text-sm text-amber-800 dark:text-amber-200">{textoCardComOc(ocDoCard)}</p>
              )}
              {/* Pedidos de compra ainda não conferidos (carregando ou erro de leitura): não oferece o Excluir às cegas. */}
              {portaoOc.aviso && (
                <p role="status" data-testid="aviso-excluir-card-oc" className="text-sm text-amber-800 dark:text-amber-200">
                  {portaoOc.aviso}
                  {portaoOc.tentarDeNovo && <> <Button type="button" variant="outline" size="sm" className="ml-1" onClick={() => void cardsComOc.recarregar()}>Tentar de novo</Button></>}
                </p>
              )}
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction variant="destructive" disabled={del.isPending || !portaoOc.liberado || ocDoCard !== null} onClick={(e) => { if (!portaoOc.liberado || ocDoCard !== null) { e.preventDefault(); return; } del.mutate(); }}>Excluir</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* P-152 — Duplicar quando já existem outras versões da família (ou a conferência falhou). */}
        <AlertDialog open={dupAviso} onOpenChange={(o) => { setDupAviso(o); if (!o) versoesDup.reset(); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {versoesDup.erro ? "Não foi possível conferir as versões" : versoesDup.precisa ? "Duplicar — já existem outras versões" : "Duplicar esta versão"}
              </AlertDialogTitle>
              <AlertDialogDescription>
                A cópia vira uma nova versão desta família. Confira as versões que já existem antes de continuar.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <VersoesExistentesAviso
              estado={versoesDup}
              destino={{ colecaoId: draft.colecao_id ?? null, subcolecao: draft.subcolecao ?? null }}
            />
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                disabled={!versoesDup.pronto}
                onClick={() => { setDupAviso(false); versoesDup.reset(); iniciarDuplicar(); }}
              >
                Duplicar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* F3.3 — confirmação do envio (Dev :3202-3219). */}
        <AlertDialog open={confirmEnviarExplosao} onOpenChange={setConfirmEnviarExplosao}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Enviar modelo para a Explosão?</AlertDialogTitle>
              <AlertDialogDescription>
                {isComprado
                  ? "O card é salvo e vai para a Explosão (próxima etapa) com a grade e os insumos atuais."
                  : "O card é salvo e vai para a Explosão (próxima etapa) com os tecidos, variantes, grade e CAD atuais."} Na Explosão
                você define a quantidade a enviar e autoriza a baixa do estoque. Depois de enviado, os campos vindos do
                Desenvolvimento ficam travados — use "Editar" para alterá-los.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Não, quero revisar antes</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  setConfirmEnviarExplosao(false);
                  // Fix T9 M5 — re-checa `podeEnviarExplosaoAgora` no clique (não só no `disabled` do botão que abriu
                  // o diálogo): o AlertDialog pode ficar aberto um tempo antes da confirmação, e o gate pode ter
                  // mudado nesse meio-tempo (etapa avançou/regrediu, outra pessoa salvou, ficha ficou indisponível).
                  // Sem esta checagem, "Sim, enviar" dispararia a mutation mesmo sem mais poder enviar.
                  if (!podeEnviarExplosaoAgora) {
                    toast.error(motivoEnvioBloqueado ?? "Não é mais possível enviar à Explosão — confira o card.");
                    return;
                  }
                  enviarExplosao.mutate();
                }}
              >
                Sim, enviar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Cancelar Ordem de Criação (menu ⋯, NEUTRO — R7): ação sensível, confirma antes de reverter.
            Fix T9 I3 (ruling do controlador) — com CAD existente e o card ainda NÃO enviado à Explosão (o item só
            aparece nesse caso — `enviadoCad` esconde o item por completo, ver MenuMaisAcoes acima), o texto avisa que
            o CAD sobrevive ao cancelamento; sem CAD, mantém o texto de sempre.
            Fix pós-rebase (item 3) — "tem CAD?" não pode depender só da ficha: sem a ficha habilitada (sem `canView` do
            Dev) `ficha.dados.cadExiste` é sempre false. Fonte extra SEM query nova: `cqInfo` (["plan-cq", modeloId],
            ~:562) já lê `cad.id` do modelo para o Lançar, com `enabled: !!modeloId` — independe da ficha.
            Fix m3 — enquanto `cqInfo` ainda não chegou (`cqInfoCarregando`), NÃO mostra a versão "sem CAD" do texto:
            com CAD já existente mas a query ainda em voo, o texto errado prometia "pode enviar de novo depois" sem
            avisar que o CAD sobrevive. Mostra um texto neutro ("Verificando o CAD…") e desabilita "Sim, cancelar"
            até carregar — a ação sensível espera ter certeza do que vai avisar. */}
        <AlertDialog open={confirmCancelarOrdem} onOpenChange={setConfirmCancelarOrdem}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cancelar a Ordem de Criação?</AlertDialogTitle>
              <AlertDialogDescription>
                {cqInfoCarregando
                  ? "Verificando o CAD…"
                  : ficha.dados.cadExiste || !!(cqInfo as { id?: string } | null | undefined)?.id
                    ? 'Este card já tem CAD: ao cancelar a Ordem, o CAD continua existindo e o card não poderá ser excluído. Ele sai do kanban do Desenvolvimento e poderá ser enviado de novo.'
                    : 'O card volta para o Planejamento e sai do Desenvolvimento. Você pode enviar a Ordem de Criação de novo depois.'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Voltar</AlertDialogCancel>
              <AlertDialogAction
                disabled={cqInfoCarregando}
                onClick={() => {
                  setConfirmCancelarOrdem(false);
                  // Fix pós-rebase (item 2) — re-checa o envio à Explosão no CLIQUE (mesma ideia do "Sim, enviar", Fix T9
                  // M5): o diálogo pode ficar aberto enquanto outra pessoa envia o card à Explosão (o Realtime atualiza
                  // `["modelo", modeloId]`). Com `enviado_cad=true` o item nem aparece no menu (Fix T9 I3) — cancelar
                  // agora voltaria o card ao Planejamento sem desfazer nada da Explosão. Lê o render atual E o cache.
                  const enviadoAgora = enviadoCad || !!(qc.getQueryData(["modelo", modeloId]) as { enviado_cad?: boolean } | null | undefined)?.enviado_cad;
                  if (enviadoAgora) {
                    toast.error("Este card já foi enviado à Explosão — a Ordem de Criação não pode mais ser cancelada.");
                    return;
                  }
                  enviar.mutate(false);
                }}
              >
                Sim, cancelar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* F3.3 — Importar dados (Dev :3239-3259): o diálogo do Dev SEM modificar; só existe aberto (nasce limpo). */}
        {isEdit && modeloId && importar.aberto && (
          <ImportarDadosDialog
            open={importar.aberto}
            onOpenChange={importar.setAberto}
            modeloDestinoId={modeloId}
            destinoBlocks={ficha.estado.blocks}
            onCopiar={(r, origem, sel) => importar.onCopiar(r, origem, sel)}
            travas={gradeLacrada ? { grade: true, tecido1: true } : undefined}
          />
        )}
        <AlertDialog open={!!importar.confirmacao} onOpenChange={(o) => { if (!o) importar.setConfirmacao(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Sobrescrever dados existentes?</AlertDialogTitle>
              <AlertDialogDescription>
                A importação vai substituir: {importar.confirmacao?.itens.join(" · ")}. Os campos entram para revisão (só o
                Salvar grava); as Observações (bloco), se marcadas, são aplicadas na hora.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction onClick={() => importar.confirmacao?.aplicar()}>Substituir</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <UnsavedChangesGuard confirm={confirm} message="Há alterações não salvas neste card." />
        {/* Corvo (T5): a janela "Precisa de ajuda?" mora DEPOIS do rodapé, ao lado do guard, fora de todo `fieldset` (ela se reabilita sozinha com `ReadOnlyScope`). */}
        {corvoVisivel && modeloId && (
          <CorvoJanela
            aberta={corvo.janelaAberta}
            onFechar={corvo.fecharJanela}
            fala={corvo.fala}
            destinos={corvo.destinos}
            destinoEscolhido={corvo.estado.destinoEscolhido}
            onEscolherDestino={corvo.escolherDestino}
            silenciado={corvo.silenciado}
            onSilenciar={corvo.setSilenciado}
            onIrAte={(item) => voarAte(item.alvo)}
            modeloId={modeloId}
          />
        )}
        {/* F3.3 — Ficha Técnica (menu ⋯): a MESMA do Dev (PrintFicha — PrintArea em portal), montada oculta e disparada pelo token (Dev
            :3261-3265). Card enviado: sempre montada (como sempre foi). Card ainda não enviado: só no 1º clique (abrir o Sheet não dispara as
            leituras da ficha) — montada com token ≥ 1 ela imprime UMA vez quando os dados chegam, e depois não desmonta (o CAD que nasce com
            o Sheet aberto troca os dados, não o token). */}
        {modeloId && fichaTecnica.montar && <PrintFicha modeloId={modeloId} kind="tecnica" token={fichaTecnica.token} />}
        {/* F5-3 — Histórico do produto (menu ⋯): timeline única só leitura (auditoria da ficha + etapas do kanban). */}
        {historicoAberto && modeloId && <HistoricoProdutoSheet modeloId={modeloId} open onOpenChange={setHistoricoAberto} />}
        {/* Ring de presença por campo AUTO-instrumentado (cobre todos os campos do sheet). */}
        <ColabPresenceOverlay presentes={presentes} scopeRef={colabScopeRef} />
        <CursoresDoRegistro tela="modelo" registroId={modeloId} scopeRef={colabScopeRef} />
    </PedidoSecaoContext.Provider>
  );

  // Regra 3: EDITAR registro existente = Sheet lateral (side=right, ~70vw); NOVO = Dialog
  // central. Mesmo conteúdo interno nos dois; classes max-sm:* mantêm o fullscreen mobile.
  return (
    <>
      {isEdit ? (
        // P-53 A: a trava de leitura vem das 2 permissões deste Sheet (`sheetSomenteLeitura && !podeEditarPT`) — NÃO herda a trava da PÁGINA onde foi aberto
        // (RequirePermission/useReadOnly da rota). C-056/C-057: o `fieldset` do SheetContent NÃO cobre mais o Sheet inteiro (`SheetContentNavegavel`, ver
        // `shared/leitura-navegavel.tsx`) — quem só VÊ precisa do Voltar (no celular o × some) e do "Tentar de novo". A trava de escrita vive nos fieldsets
        // de DENTRO (cabeçalho, grupos A/B, ações do rodapé, rede da Peça Teste); o valor abaixo segue sendo o que `useReadOnly()` devolve a tudo que renderiza dentro.
        <Sheet open onOpenChange={(o) => { if (!o) requestClose(); }}>
          <SheetContentNavegavel
            somenteLeitura={perm.sheetSomenteLeitura && !podeEditarPT}
            side="right"
            size="editor"
            className="flex flex-col gap-0 p-0 max-sm:[&>button]:hidden max-sm:!inset-0 max-sm:!h-[100dvh] max-sm:!max-h-[100dvh] max-sm:!w-full max-sm:!max-w-none max-sm:!rounded-none max-sm:!border-0 max-sm:!overflow-hidden"
          >
            {conteudo}
          </SheetContentNavegavel>
        </Sheet>
      ) : (
        // Criar card NOVO é ação de Planejamento — só `podeEditarPlanejamento` decide (o Dev não cria
        // cards no Planejamento).
        <ReadOnlyScope value={!podeEditarPlanejamento}>
          <Dialog open onOpenChange={(o) => { if (!o) requestClose(); }}>
            <DialogContent className="flex flex-col gap-0 p-0 sm:max-w-[70vw] max-h-[90vh] max-sm:[&>button]:hidden max-sm:!inset-0 max-sm:!h-[100dvh] max-sm:!max-h-[100dvh] max-sm:!w-full max-sm:!max-w-none max-sm:!translate-x-0 max-sm:!translate-y-0 max-sm:!rounded-none max-sm:!border-0 max-sm:!overflow-hidden">
              {conteudo}
            </DialogContent>
          </Dialog>
        </ReadOnlyScope>
      )}
    </>
  );
}
