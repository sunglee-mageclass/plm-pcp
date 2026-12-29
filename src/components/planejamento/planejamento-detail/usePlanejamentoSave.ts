// Salvar do detalhe do Planejamento (header `modelos` com rev otimista + grade de revenda + MO por
// serviço + auto-criação do Produto Acabado) e o retry/merge do P0409. Extraído na F3.0 (set/2026) de
// `PlanejamentoDetail.tsx` SEM mudança de comportamento: o corpo abaixo é o texto MOVIDO como estava
// (mesmas chamadas, mesma ordem, mesmas queryKeys). Refs e estados continuam sendo do orquestrador e
// chegam por argumento com os MESMOS nomes (refs como OBJETO — o retry lê `.current` na hora). A F3.2
// reescreveu aqui a cadeia de gravação (UPDATE → salvar_modelo_bom → etiquetas → MO → marcar_revisao). SALVAR ÚNICO (Task 3, nov/2026): essa cadeia
// virou UMA chamada atômica — `salvar_card_planejamento` — no card EXISTENTE; o card NOVO continua com o INSERT + passos pós-criação.
import { useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { useMutation, type QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { mensagemErro, mensagemErroAoContinuar, textoErroCriarProdutoNoCard, textoErroSalvarCard, TEXTO_SALVOU_AO_MESMO_TEMPO } from "@/lib/erro-mensagem";
import { textoGradeForaProporcaoDoErro } from "@/components/planejamento/planejamento-detail/grade-comprado-ui";
import { supabase } from "@/integrations/supabase/client";
import { type Conflito } from "@/lib/colab/merge";
import { moLinhasEqual, moLinhaParaPayload } from "@/lib/mao-obra";
import { PECA_TESTE_INERTE, type CapturaPT, type PecaTesteSave, type ResultadoSalvarPT } from "@/components/planejamento/planejamento-detail/usePecaTeste";
import { type MaoObraEditorLinha } from "@/components/planejamento/MaoObraEditor";
import { numOr0, draftFromModeloRow, type CatOpt, type Draft } from "@/components/planejamento/modelo-shared";
import { alinharIdsEquipe, idsEquipeAposSalvar } from "@/lib/equipe/merge-equipe";
import { baseSemAvancarEmConflito } from "@/lib/colab/conflitos-pendentes";
import { ehOrigemComprada } from "@/lib/origem";
import { erroValidacao } from "@/components/produto-acabado/shared";
import { criarProdutoNoCard, outraFamiliaTemProduto, TEXTO_CARD_JA_TEM_PRODUTO } from "@/components/planejamento/planejamento-detail/produto-sem-card";
import {
  compradoTemCadastro, conferirCardDepoisDeCriarCadastro, criarCadastroAntesDoSalvar, decidirCadastroAntesDoSalvar, faltaPreco, lerCardEProdutoDepoisDeCriar, marcarEtapa, textoCadastroCriadoAgora, textoNadaSalvoPedirCategoria, textoPedirCategoria,
  TEXTO_FALHA_CONFERIR_CADASTRO,
} from "@/components/planejamento/planejamento-detail/cadastro-antes-do-preco";
import { payloadRevendaParaSalvar, type MarkupEnviado, type RevendaBase, type RevendaRascunho } from "@/lib/revenda-salvar";
import { argsConferirCategoria, conferirCategoriaAcessorioPedido, RecusaEsperadaError, textoBloqueioCategoriaCard, type ClienteLeitura } from "@/lib/categoria-card-produto";
import { ncmMudouInvalido, MSG_NCM_INVALIDO } from "@/lib/ncm";
import { lerGradeServidorComprado } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import { draftParaSalvar, normalizarDraftSalvo, CAMPOS_DEV_DRAFT, montarHeaderDoSalvar } from "@/components/planejamento/planejamento-detail/helpers";
import {
  FaltamObrigatoriosError, entradaDoSalvar, exigidosDoCard, faltamNoRascunho, faltasDoSalvarParaAviso, headerSoMudancas, moGravaNoSalvar, preverSalvar, textoParaSalvar, type ContextoObrig,
} from "@/components/planejamento/planejamento-detail/ficha/obrigatorios-ficha";
import { previaDoCardComLeituraFresca, type ClienteFresco } from "@/lib/obrigatorios/leitura-fresca-card";
import { precoEsvaziaCanal } from "@/lib/obrigatorios/preco-esvazia";
import { rotuloDaColuna } from "@/lib/integracao/campos";
import { colunasTravadasPorFechamento, estaFechado, fechamentoDaLinha, toastDescartadasPorFechamento } from "@/lib/fechamento";
import { invalidarEstadoSeTravado } from "@/lib/integracao/trava";
import { STAGE_LABEL } from "@/components/desenvolvimento/DownstreamImpactAlert";
import { gravarInsumosIniciaisDoCard, validarInsumosRascunho } from "@/lib/insumos-iniciais";
import type { EstadoLossPadrao } from "@/hooks/useLossPadrao";
import { lossParaOSalvar, type SementeLoss } from "@/lib/loss-padrao-nascimento";
import { erroPosCriacao, executarPassosPosCriacao, falhasDoErro, garantirCardCriado, textoFalhasPosCriacao, type FalhaPosCriacao } from "@/lib/criacao-card-passos";
import type { ModeloEtiquetaRow } from "@/components/desenvolvimento/modelo-detail/types";
import { gravarColaboradoresIniciais, gravarTecidosIniciaisComPadrao, invalidarAposGravarCad, salvarCardPlanejamento, type PrecoComprado } from "@/components/planejamento/planejamento-detail/ficha/persistir-bom";
import { chavesBomServidor } from "@/components/planejamento/planejamento-detail/ficha/useFichaDados";
import { type BomCapturado } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import type { FichaSave } from "@/components/planejamento/planejamento-detail/ficha/useFichaTecnica";
import {
  aplicarColunasFicha, prepararRetryP0409, tocadosAposSalvar, draftEnviadoEfetivo, draftEnviadoComColunasDev,
  retryBloqueadoPorEnvio, bomRecarregando, deveBarrarPorBomRecarregando, CanceladoPeloUsuario, portaoDaSobra, type ResultadoSobra,
} from "@/components/planejamento/planejamento-detail/save-ficha";
import { ErroLeituraRefCard, lerRefDoCard } from "./ref-do-card";
import { fotoPrincipal } from "@/lib/foto-principal";
import type { ItemSobra } from "@/lib/grade-sobra";

// Integração (F4, Task 21) — RULING carregado da revisão: colunas travadas pela Integração são OMITIDAS do
// payload do UPDATE `modelos`, nunca só desabilitadas na tela. O Sheet canoniza valores no Salvar (NCM
// formatado, `titulo_pagina` NULL-vs-calculado, escala numérica das medidas, REF) — reenviar uma coluna
// travada pode divergir byte a byte do valor gravado, disparar 42501 no gatilho `trg_zz_integracao_trava`
// (trava.ts espelha as MESMAS colunas do banco) e derrubar o save do card INTEIRO (as demais seções
// gravariam por cima do UPDATE que falhou). PURA — testada em isolamento, sem mock de Supabase.
export function omitirColunasTravadas(payload: Record<string, unknown>, travaIntegracao: ReadonlySet<string> | undefined): Record<string, unknown> {
  if (!travaIntegracao || travaIntegracao.size === 0) return payload;
  for (const k of Object.keys(payload)) {
    if (travaIntegracao.has(k)) delete payload[k];
  }
  return payload;
}

// Fix round 1 (I2/I-2 das revisões) — RULING: uma coluna travada omitida do payload não pode virar "enviada" no
// baseline. Cenário (ambas as revisões): o usuário edita um campo, a trava chega NO MEIO (foco/refetch de
// `["integracao-estado"]`), o campo trava mas ainda mostra o valor digitado, o Salvar OMITE a coluna (acima) e
// mostra "Modelo salvo" — sem este fix, `resetDraftBaseline`/`baseDoMerge` adotariam o valor digitado (nunca
// enviado ao servidor) como "salvo": o selo "não salvo" apaga, `touched` limpa, e o PRÓXIMO refetch (o eco do
// PRÓPRIO save ou um real de outra pessoa) mostra o valor VELHO do servidor como se "alguém tivesse mudado" —
// a edição perdida é atribuída à pessoa errada. Mesma classe de bug que `draftEnviadoComColunasDev`
// (save-ficha.ts) já resolve para as colunas do Dev omitidas por falta de permissão — aqui a fonte da
// verdade é igual: o valor que o SERVIDOR realmente tem (`servidor`, lido de `baseRef.current.draft` ANTES
// deste save), nunca o que ficou só no rascunho local.
export type ColunaDescartada = { coluna: string; rotulo: string };
// Fix round 3 (R-1/R-3/R-4/R-5 das revisões) — RESUMO do que mudou nesta rodada, e por quê cada peça existe:
//
// R-1 (Important, residual do I-2): o `baseDoMerge` só sobrescrevia as colunas em que `enviado ≠ servidor`
// (as "descartadas"). Uma coluna travada com valor NÃO-CANÔNICO que o usuário NÃO editou (ex.: `titulo_pagina`
// gravado com espaço, `preco_anterior=0` legado, `descricao_produto` só espaços) tem `d[k] === servidor[k]`
// (byte-a-byte, ambos crus) — "descartadas" fica vazia, e a base do merge herdava a forma CANÔNICA de
// `normalizarDraftSalvo(d)` (título aparado, 0→NULL, "   "→""), que diverge do valor cru gravado no banco.
// No próximo refetch, `mergeDraft` compara essa base canônica contra o `fresh` cru do servidor e acusa
// "alguém salvou agora" — falso, sempre, em todo save seguinte do mesmo card. Fix: TODA coluna travada que
// estava no payload (seria enviada, travada ou não) entra em `paraBaseDoMerge` incondicionalmente — não só
// as que divergiram.
//
// R-3 (Minor): o toast "X foi travado... não foi salva" antes disparava sempre que `d[k] ≠ servidor[k]`, o
// que também é verdade para o cenário R-1 acima (canonização) — mas nesse caso a edição FOI salva (em forma
// canônica) em um save ANTERIOR, então o aviso "não foi salva" é falso. Fix: SÓ o aviso exige `touched` (a
// pessoa editou NESTA sessão); a reversão ao valor do servidor e a base do merge (R-1) valem para TODA coluna
// travada que estava no payload (N-1 da re-revisão 3: o comentário anterior dizia que a reversão também exigia `touched`).
//
// R-4(a): o loop iterava `travaIntegracao` (o lock ATUAL, no momento do onSuccess) em vez do conjunto que
// este save de fato omitiu — se o lock cresceu enquanto o save estava em voo, uma coluna que FOI enviada e
// gravada podia ser revertida na tela/baseline por engano. Fix: o `mutationFn` captura `payloadKeys`
// (as colunas que o payload tinha ANTES do omit, o instantâneo real) e devolve isso no resultado;
// `resolverColunasTravadas` usa a INTERSEÇÃO de `travaIntegracao` (o lock de então, também capturado) com
// `payloadKeys` — nunca um lock mais novo lido depois.
// R-4(b): o restore do draft vivo espalhava o objeto INTEIRO (`{...dPrev, ...restaurado.draft}`) — funciona
// na prática (React já processou os updates síncronos), mas é frágil por construção. Fix: `paraBaseDoMerge`
// devolve só as CHAVES a sobrescrever (não um Draft inteiro), e quem chama faz `{...dPrev, ...essasChaves}`
// só com elas — o mesmo padrão que o `tecidos_planejados` já usa 3 linhas abaixo.
//
// R-5: a função abaixo é PURA (sem `Set` compartilhado, sem `Draft` completo — só os campos que interessam)
// e testável sem precisar de `indexOf` em código-fonte: dado `(d, servidor, travaNoMomentoDoSave, payloadKeys,
// touched, rotuloDe)`, devolve tudo que os dois pontos de chamada (mutationFn e onSuccess) precisam. Um teste
// que comente o USO desta função no onSuccess (ou troque por um `if (false && …)`) fica RED nos testes que
// chamam a função diretamente com as mesmas entradas — não depende de checar a ORDEM do texto-fonte.
export type ResolucaoTrava = {
  /** Toda coluna travada que estava no payload (seria enviada) — usada pra sobrescrever a base do merge
   *  INCONDICIONALMENTE (R-1), mesmo quando o valor enviado já era igual ao do servidor. */
  paraBaseDoMerge: Record<string, unknown>;
  /** Só as colunas travadas EDITADAS nesta sessão (`touched`) cujo valor enviado divergia do servidor — a
   *  edição de fato foi perdida (nunca chegou ao banco); usada pro toast e pra reverter o draft vivo (R-3). */
  avisos: ColunaDescartada[];
  /** Fechamento (Task 4): as colunas de PREÇO travadas SÓ por fechamento e editadas nesta sessão — aviso próprio ("foi fechado enquanto você editava"). */
  avisosFechamento?: ColunaDescartada[];
};
export function resolverColunasTravadas<T extends Record<string, unknown>>(o: {
  enviado: T; servidor: T | null | undefined; travaNoMomentoDoSave: ReadonlySet<string> | undefined;
  payloadKeys: ReadonlySet<string>; touched: ReadonlySet<string>; rotuloDe: (coluna: string) => string;
}): ResolucaoTrava {
  const { enviado, servidor, travaNoMomentoDoSave, payloadKeys, touched, rotuloDe } = o;
  if (!travaNoMomentoDoSave || travaNoMomentoDoSave.size === 0 || !servidor) return { paraBaseDoMerge: {}, avisos: [] };
  const paraBaseDoMerge: Record<string, unknown> = {};
  const avisos: ColunaDescartada[] = [];
  for (const coluna of travaNoMomentoDoSave) {
    // R-4(a) — só colunas que ESTE save de fato levava no payload (travadas SEMPRE, tipo sku/variantes/excluir,
    // não são chaves do Draft e nunca aparecem aqui de qualquer forma — `in` abaixo já as filtra).
    if (!payloadKeys.has(coluna)) continue;
    if (!(coluna in enviado) || !(coluna in servidor)) continue;
    const valorServidor = servidor[coluna];
    // R-1 — SEMPRE entra na base do merge, divergindo ou não do enviado (a base tem que ser o valor REAL do
    // banco, que nunca recebeu esta coluna — omitida pelo omit — então é sempre o valor do servidor).
    paraBaseDoMerge[coluna] = valorServidor;
    if (!touched.has(coluna)) continue; // R-3 — sem edição nesta sessão, não há "alteração perdida" a avisar
    const valorEnviado = enviado[coluna];
    if (valorEnviado === valorServidor) continue;
    if (Array.isArray(valorEnviado) && Array.isArray(valorServidor) && valorEnviado.length === valorServidor.length
        && valorEnviado.every((v, i) => v === valorServidor[i])) continue; // fotos_modelo: array — compara por valor
    avisos.push({ coluna, rotulo: rotuloDe(coluna) });
  }
  return { paraBaseDoMerge, avisos };
}
/** PT — "Nome foi travado…"/"Nome e NCM foram travados…" (junta os rótulos quando são vários). */
export function toastDescartadasPelaIntegracao(descartadas: readonly ColunaDescartada[]): string {
  const rotulos = descartadas.map((d) => d.rotulo);
  const lista = rotulos.length <= 1 ? (rotulos[0] ?? "") : `${rotulos.slice(0, -1).join(", ")} e ${rotulos[rotulos.length - 1]}`;
  const verbo = rotulos.length <= 1 ? "foi travado" : "foram travados";
  return `${lista} ${verbo} pela Integração enquanto você editava — essa alteração não foi salva.`;
}

/** T9 (nada some em silêncio): a criação AUTOMÁTICA do produto (Salvar do card de revenda/importado) falhou depois de o card ser salvo. O card continua salvo; a pessoa precisa saber que o produto não nasceu. */
export const TEXTO_CARD_SALVO_PRODUTO_NAO_CRIADO = "O card foi salvo, mas o produto não foi criado.";

/**
 * O aviso (toast de atenção) da falha da criação automática do produto. A leitura da REF tem texto próprio (`ErroLeituraRefCard`); o card que já tem produto (`card_ja_tem_produto`, a recusa de `criar_produto_no_card`)
 * mostra o texto de sempre (`TEXTO_CARD_JA_TEM_PRODUTO`); qualquer outra falha (`criar_produto_no_card` inteira — o produto NÃO nasce, não há mais produto sem card —, a leitura da outra família
 * `outraFamiliaTemProduto`, as leituras de conferência) sai com o erro traduzido (`textoErroCriarProdutoNoCard` ou `mensagemErro`) depois da frase de que o card foi salvo e o produto não.
 */
export function avisoDaAutoCriacaoDoProduto(e: unknown, tela: "Produto Acabado" | "Produto Importado"): string {
  if (e instanceof ErroLeituraRefCard) return e.message;
  const texto = textoErroCriarProdutoNoCard(e) ?? mensagemErro(e, `Crie o produto na tela de ${tela}.`);
  return texto === TEXTO_CARD_JA_TEM_PRODUTO ? texto : `${TEXTO_CARD_SALVO_PRODUTO_NAO_CRIADO} ${texto}`;
}

/** Ruling 85 / P-57 — o Salvar espera a distribuição por loja do plano (com PT acentuado: passa pelo `mensagemErro`). */
export const TEXTO_DISTRIBUICAO_PENDENTE = "A distribuição por loja ainda não carregou — aguarde um instante (ou use “Tentar de novo” no aviso) e salve de novo.";

export type UsePlanejamentoSaveArgs = {
  modeloId: string | null;
  isEdit: boolean;
  isRevenda: boolean;
  paOn: boolean;
  /** F3.4 — módulo `produto_importado` ligado (auto-criação do Produto Importado ao salvar — D1). */
  piOn: boolean;
  /** = EDITAR preço de venda (VAREJO: `criacao_planejamento:preco_venda` E editar o Planejamento). `preco_anterior` fica colado a ele (S5). */
  podeEditarPreco: boolean;
  /** Permissão de preço (19/nov, Task 5): EDITAR preço de ATACADO (`criacao_planejamento:preco_atacado`) — chave INDEPENDENTE do varejo. */
  podeEditarPrecoAtacado: boolean;
  podeVerCustos: boolean;
  /** Reforço de segurança S3c (P-244 = B): pode mudar o VALOR de M.O. (EDITA o Planejamento E vê custos — `podeEditarValorMO`). */
  podeEditarMO: boolean;
  /** F3.1: pode editar o Desenvolvimento? Sem isso os campos do Dev saem do payload (decisão F3 #8). */
  podeEditarDev: boolean;
  /** P-53 A: pode editar o Planejamento? Sem isso os campos SÓ do Planejamento saem do payload
   *  (`aplicarRegrasCamposPlanejamento`, espelho de `aplicarRegrasCamposDev`). */
  podeEditarPlanejamento: boolean;
  /** F3.6: o campo REF está editável na seção "Códigos" (saiu de "Desenvolvimento" na F3.6)? Só então a REF vai no payload. */
  refEditavel: boolean;
  /** Integração (F4, Task 21) — colunas travadas pelo produto integrável/integrado (`colunasTravadas`, trava.ts):
   *  OMITIDAS do payload do UPDATE (nunca reenviadas) — ver `omitirColunasTravadas` acima. `undefined`/vazio no
   *  card NOVO (nunca travado ainda) e sempre que a RPC de estado não existir/não tiver carregado. */
  travaIntegracao?: ReadonlySet<string>;
  categorias: CatOpt[];
  draft: Draft;
  setDraft: Dispatch<SetStateAction<Draft>>;
  draftLiveRef: RefObject<Draft>;
  touchedRef: RefObject<Set<string>>;
  /** Equipe (Task 6): ids das LINHAS da equipe que EU mexi (editei/adicionei/removi) — o `touchedIds` do merge por linha. */
  touchedEquipeRef?: RefObject<Set<string>>;
  baseRef: RefObject<{ draft: Draft } | null>;
  revRef: RefObject<number | null>;
  retryRef: RefObject<boolean>;
  savingRef: RefObject<boolean>;
  conflitosRef: RefObject<Conflito[]>;
  setConflitos: Dispatch<SetStateAction<Conflito[]>>;
  setUltimoMerge: Dispatch<SetStateAction<{ atualizados: number; conflitos: Conflito[] } | null>>;
  setEnviada: Dispatch<SetStateAction<boolean>>;
  setLancado: Dispatch<SetStateAction<boolean>>;
  moLinhasRef: RefObject<MaoObraEditorLinha[]>;
  moBaseRef: RefObject<MaoObraEditorLinha[]>;
  setMoLinhasBase: Dispatch<SetStateAction<MaoObraEditorLinha[]>>;
  gradeRevenda: Record<number, Record<string, number>>;
  setGradeRevenda: Dispatch<SetStateAction<Record<number, Record<string, number>>>>;
  gradeRevendaDirty: boolean;
  gradeRevendaBaseRef: RefObject<string>;
  gradeRevendaRevRef: RefObject<number | null>;
  buildLinhasGradeRevenda: () => { variante_numero: number; grades: Record<string, number>; grade_total: number }[];
  /** F3.4 — a grade cor × tamanho deste card grava pelo BOM (`salvar_modelo_bom`)? = card IMPORTADO salvo (a revenda grava
   *  por `salvar_grade_revenda`, que recusa origem ≠ revenda — plano F3.4 §3). */
  gradeCompradoPeloBom: boolean;
  qc: QueryClient;
  /** SKU em prévia: aguardado no onSuccess — o Salvar fica "salvando" até os SKUs "a gravar" terminarem (aoSalvar). */
  onSaved: () => void | Promise<void>;
  /** F3.1 — card NOVO: chamado com o id depois do INSERT (o `PlanejamentoDetail` remonta como Sheet dele). */
  onCreated?: (id: string) => void;
  /** F3.2 — API de gravação do BOM (inerte quando a ficha está desligada: card novo, comprado, sem permissão). */
  ficha: FichaSave;
  /** F3.2 — re-baseia o "não salvo" do draft no valor ENVIADO (fix do save-em-voo, receita 2419d0f). */
  resetDraftBaseline: (next?: Draft) => void;
  /** urg R2 T12 — rascunho da seção "Insumos" do Dialog "Novo Modelo" (pré-preenchido com os insumos padrão da loja). Lido SÓ no INSERT real
   *  do card novo interno; espelho SÍNCRONO (o mutationFn não fecha sobre render velho). Ausente/vazio => nada a gravar. */
  insumosIniciaisRef?: RefObject<ModeloEtiquetaRow[]>;
  /** loss-geral T9 — estado do % Loss padrão da loja (`useLossPadraoEstado`; espelho SÍNCRONO, lido NA HORA do Salvar): o BOM inicial dos tecidos do card NOVO
   *  nasce com ele — com o padrão ainda carregando o passo ESPERA a leitura (`garantir`) em vez de gravar 0 calado (e sem travar o botão) — e o "+ insumo" vazio
   *  que nasceu com ele (`valor`) não conta como "valor digitado sem insumo" na conferência do rascunho. Ausente = 0 (como antes). Só o INSERT do card novo lê. */
  lossPadraoRef?: RefObject<Pick<EstadoLossPadrao, "valor" | "garantir" | "vistos"> | undefined>;
  /** loss-geral T9 (revisão M1) — a resposta do padrão com que a semente dos insumos do "+ Novo" nasceu (`useInsumosNovosRascunho`): os tecidos iniciais do MESMO Salvar
   *  usam a MESMA resposta (nunca metade com o padrão e metade com 0). Sem semente, o passo espera a leitura (`garantir`, com teto de ~3 s). */
  lossSementeRef?: RefObject<SementeLoss | undefined>;
  /** R9 (Peça Teste) — API da seção para o Salvar: etapa NOVA logo depois da M.O. (antes do `marcar_revisao_por_mudanca`). Ausente = inerte
   *  (o Salvar fica idêntico ao de antes). */
  pecaTeste?: PecaTesteSave;
  /** R9 (Ruling 11) — quem só edita a seção (`sheetSomenteLeitura && podeEditarPT`): o `mutationFn` NÃO toca header/BOM/CAD/M.O./PA/PI, só a Peça Teste. */
  somentePecaTeste?: boolean;
  /** C7 — rascunho de preço/markup da revenda lido NO INSTANTE do Salvar (via ref, não closure de render velho).
   *  Ausente/null = card não é revenda, sem produto espelho ou sem permissão de preço ⇒ o bloco revenda não roda. */
  revendaSaveRef?: RefObject<{
    produtoId: string;
    base: RevendaBase;
    rascunho: RevendaRascunho;
    enviadoAtacado: MarkupEnviado;
    enviadoVarejo: MarkupEnviado;
  } | null>;
  /** Campos obrigatórios em 2 níveis (Deploy E, Task 9) — o card SALVO e a config da loja, lidos NO INSTANTE do Salvar (ref atualizada a cada render; o `mutationFn` não fecha sobre render velho).
   *  Ausente/null ou com a config/condições ainda não prontas = a prévia não confere e o banco decide. */
  obrigRef?: RefObject<ContextoObrig | null>;
  /** E2 (grade PA/PI ↔ card) — confere ANTES de qualquer gravação se alguma cor da grade do comprado ficou fora da proporção do produto. Devolve a frase do aviso ("Verifique a proporção. …") ou null.
   *  Lido NO INSTANTE do Salvar (ref atualizada a cada render). Ausente = não confere e o banco decide (`grade_fora_proporcao`). */
  conferirGradeRef?: RefObject<() => string | null>;
  /** E2 (T9-c) — o nome da cor do PRODUTO comprado pela `ordem` (`nomeDaCor` de `useGradeComprado`), para a recusa `grade_fora_proporcao` do servidor dizer a cor em vez do número. */
  nomeCorCompradoRef?: RefObject<(ordem: number) => string>;
};

/** O que `montarPrecoComprado` precisa do ponto síncrono do `mutationFn` (tudo congelado ali, antes de qualquer `await`). */
export type EntradaPrecoComprado = {
  savedId: string | null;
  d: Draft;
  piOn: boolean;
  podeEditarPreco: boolean;
  podeEditarAtacadoImportado: boolean;
  travaIntegracao?: ReadonlySet<string>;
  travaFechamento: ReadonlySet<string>;
  /** Preço do servidor congelado junto de `d`/`revCongelado` (fix M-2). */
  precoBase: { venda: unknown; atacado: unknown };
  revendaCongelada: {
    produtoId: string;
    base: RevendaBase;
    rascunho: RevendaRascunho;
    enviadoAtacado: MarkupEnviado;
    enviadoVarejo: MarkupEnviado;
  } | null;
};

/** R9 — as queries que mudam quando a Peça Teste grava (a trava do fornecedor sobe o `rev` do card, reabre a M.O. e pode mover o card no kanban
 *  automático; o quadro PCP › Etapas lê a seção). */
export function invalidarAposPecaTeste(qc: QueryClient, modeloId: string | null) {
  for (const k of [
    ["peca-teste", modeloId], ["mo-resumo", modeloId], ["mo-resumo-list"], ["modelo-mo-resumo"], ["plan-kanban-cond", modeloId],
    ["modelo-condicoes-kanban", modeloId], ["modelo"], ["etapas-cards"], ["etapas-peca-teste"],
    // R11 — a baixa/estorno da mini mexe no estoque: o saldo da própria mini, o extrato (prefixo) e as 3 abas do Estoque (+ a reserva/dashboard)
    ["peca-teste-mini-estoque", modeloId], ["estoque-extrato"], ["estoque-tecidos"], ["estoque-aviamentos"], ["estoque-insumos"],
    ["estoque-tecido-por-artigo"], ["dash-estoque"],
  ] as const) qc.invalidateQueries({ queryKey: [...k] });
}

/** R9 — o que o `mutationFn` devolve da etapa da Peça Teste (o `onSuccess` decide aviso e rebase por ele). */
type EtapaPT = { captura: CapturaPT; resultado: ResultadoSalvarPT } | null;

export function usePlanejamentoSave({
  modeloId, isEdit, isRevenda, paOn, piOn, podeEditarPreco, podeEditarPrecoAtacado, podeVerCustos, podeEditarMO, podeEditarDev, podeEditarPlanejamento, refEditavel, travaIntegracao, categorias,
  draft, setDraft, draftLiveRef,
  touchedRef, touchedEquipeRef: touchedEquipeRefProp, baseRef, revRef, retryRef, savingRef, conflitosRef, setConflitos, setUltimoMerge,
  setEnviada, setLancado,
  moLinhasRef, moBaseRef, setMoLinhasBase,
  gradeRevenda, setGradeRevenda, gradeRevendaDirty, gradeRevendaBaseRef, gradeRevendaRevRef, buildLinhasGradeRevenda, gradeCompradoPeloBom,
  qc, onSaved, onCreated, ficha, resetDraftBaseline, insumosIniciaisRef, lossPadraoRef, lossSementeRef, pecaTeste, somentePecaTeste, revendaSaveRef, obrigRef, conferirGradeRef, nomeCorCompradoRef,
}: UsePlanejamentoSaveArgs) {
  // Permissão de preço (Task 5): atacado do IMPORTADO (grava como preço FIXO pela RPC) = chave de atacado E editar o Planejamento (espelho do `podeEditarPreco`).
  // Equipe por linha (Task 6): sem a ref (chamador antigo/teste) cai num conjunto próprio — o merge por linha simplesmente não vê toques.
  const touchedEquipeFallbackRef = useRef<Set<string>>(new Set());
  const touchedEquipeRef = touchedEquipeRefProp ?? touchedEquipeFallbackRef;
  const podeEditarAtacadoImportado = !!podeEditarPrecoAtacado && podeEditarPlanejamento;
  // R9 — espelhos SÍNCRONOS (o mutationFn/onSuccess não fecham sobre um render velho; mesma razão do `fichaRef`).
  const pecaTesteRef = useRef<PecaTesteSave>(pecaTeste ?? PECA_TESTE_INERTE);
  pecaTesteRef.current = pecaTeste ?? PECA_TESTE_INERTE;
  const somentePecaTesteRef = useRef(!!somentePecaTeste);
  somentePecaTesteRef.current = !!somentePecaTeste;
  // F3.1 — card NOVO: id do INSERT já feito neste detalhe. Um 2º Salvar (ou o retry depois de um erro nas
  // gravações seguintes) NUNCA insere de novo; o detalhe vira o Sheet desse id (`onCreated`).
  const criadoIdRef = useRef<string | null>(null);
  // F3.2 — espelho SÍNCRONO do argumento `ficha` (nota do controlador, revisão T7): `FichaSave` é recriado a
  // cada render de `PlanejamentoDetail`. O `mutationFn`/`onError` do retry do P0409 rodam fora do ciclo normal
  // de render (dentro de um `onError` que já correu um `await`) e fechariam sobre uma versão VELHA de `ficha`
  // (mesma classe de bug que `draftLiveRef` resolve pro draft) — por isso todo acesso interno usa `fichaRef.current`.
  const fichaRef = useRef(ficha);
  fichaRef.current = ficha;
  // E1 (delta da sobra §13.3) — o DIÁLOGO da confirmação da sobra pela proporção: estado aqui, render no `PlanejamentoDetail` (`ConfirmarSobraDialog`). `perguntaRef` guarda a Promise aberta do Salvar que
  // está esperando a pessoa (Confirmar resolve, Cancelar rejeita `CanceladoPeloUsuario`); `confirmadasRef` = número da cor → a "foto" da linha NO MOMENTO de confirmar (`assinaturaSobra`) — o payload só
  // manda `confirma_sobra: true` se a linha de agora ainda tem a mesma foto (retry do P0409 incluso). Zerada quando o núcleo grava e no Cancelar.
  const [itensSobra, setItensSobra] = useState<ItemSobra[] | null>(null);
  // Campos obrigatórios (Deploy E, Task 9) — as CHAVES que a última recusa do Salvar (a prévia daqui OU o banco) mandou preencher. O aviso do Sheet mostra a lista enquanto o rascunho ainda
  // deixa o campo vazio; limpa quando um Salvar dá certo.
  const [recusaObrig, setRecusaObrig] = useState<string[] | null>(null);
  // Correção 2 do Deploy E (comprado sem cadastro × Preço exigido): a dica que acompanha a recusa do Salvar ("escolha a Categoria…" / "o cadastro foi criado, digite o Preço…"). O ref guarda o que o último Salvar
  // decidiu (`soComPreco`: só vale se a recusa trouxer o Preço; `criou`: o cadastro nasceu NESTE Salvar, então o card mudou no banco); o state é o que o aviso do Sheet mostra. Limpos quando um Salvar dá certo.
  const dicaCadastroRef = useRef<{ texto: string; soComPreco: boolean; criou: boolean } | null>(null);
  const [dicaCadastro, setDicaCadastro] = useState<string | null>(null);
  const perguntaRef = useRef<{ resolve: (r: ResultadoSobra) => void; reject: (e: unknown) => void } | null>(null);
  const confirmadasRef = useRef<Map<number, string>>(new Map());
  const perguntarSobra = (itens: ItemSobra[]) => new Promise<ResultadoSobra>((resolve, reject) => {
    perguntaRef.current = { resolve, reject };
    setItensSobra(itens);
  });
  const confirmarSobra = (r: ResultadoSobra) => {
    const p = perguntaRef.current;
    perguntaRef.current = null;
    setItensSobra(null);
    p?.resolve(r);
  };
  const cancelarSobra = () => {
    const p = perguntaRef.current;
    perguntaRef.current = null;
    confirmadasRef.current.clear();
    setItensSobra(null);
    p?.reject(new CanceladoPeloUsuario());
  };
  /** Os itens do diálogo para ESTE Salvar (foto/nome/REF do rascunho vivo; [] = nada a perguntar). Card novo não tem grade ainda. */
  const sobraPendente = (): ItemSobra[] => {
    if (!isEdit || !modeloId) return [];
    const d = draftLiveRef.current;
    return fichaRef.current.sobraPendente({ fotoPath: fotoPrincipal(d), nome: d.nome ?? "", ref: d.ref ?? null }, confirmadasRef.current);
  };
  /** Confirmar: aplica os totais editados no diálogo (pela conta do campo) e guarda a foto da linha de cada cor confirmada. */
  const aplicarConfirmacaoSobra = (r: ResultadoSobra) => {
    const totais: Record<number, number> = {};
    for (const [k, v] of Object.entries(r.totais)) totais[Number(k)] = v;
    fichaRef.current.aplicarTotaisSobra(totais);
    for (const k of r.confirmadas) {
      const assinatura = fichaRef.current.assinaturaSobra(Number(k));
      if (assinatura) confirmadasRef.current.set(Number(k), assinatura);
    }
  };
  // F3.2 — o que ESTE save enviou (draft + MO + BOM), congelado no início do mutationFn. O onSuccess re-baseia
  // NISTO, nunca no estado ao vivo: tecla digitada durante o voo segue "não salva" (receita 2419d0f do Dev).
  // Item C (fix round 3) — `enviadoCadNaCaptura`/`podeGravarColunasDevNaCaptura`: o valor REAL de
  // `modelos.enviado_cad` (lido do cache já populado pelo orquestrador, sem query nova) e a permissão de
  // gravar colunas do Dev, ambos no INSTANTE da captura (antes de qualquer `await` — vale também no retry,
  // que reentra no `mutationFn` do zero). Usados por `retryBloqueadoPorEnvio` no onError do P0409.
  // Fix round 4 (item 10, acréscimo do controlador) — `temCamposDevNoPayloadNaCaptura`: "esta captura ia
  // gravar algo do Dev" precisa cobrir também os CAMPOS SIMPLES do Dev da F3.1 (modelista, pilotos, datas,
  // obs. técnicas — `CAMPOS_DEV_DRAFT`, helpers.ts), não só o BOM/colunas derivadas. Eles entram no payload
  // via `aplicarRegrasCamposDev` (só com `podeEditarDev`) — capturado do PRÓPRIO `payload` já montado, no
  // mesmo instante síncrono, sem lista paralela.
  // Fix round 1 (I1) — `bom`/`moLinhas` viraram OPCIONAIS: a captura dos 3 campos síncronos (linhas abaixo)
  // acontece ANTES do `await lerGradeServidorComprado`, então um erro lançado ali (P0409 da leitura da grade)
  // ou logo depois (`bom.gradeConflito`) já encontra `enviadoRef.current` preenchido com uma captura VÁLIDA
  // desses 3 campos — sem isso, o `onError` caía nos fallbacks `?? false` de `retryBloqueadoPorEnvio`, que são
  // OTIMISTAS (tratam "não sei" como "nada do Dev seria gravado" e liberam o retry) quando deveriam ser
  // CONSERVADORES (bloquear quando não sabe — cenário: outra pessoa envia o comprado à Explosão e eu salvo
  // antes do Realtime chegar ⇒ o 1º Salvar precisa bloquear, com o toast da F3.2, mesmo tendo falhado ANTES de
  // capturar o BOM).
  const enviadoRef = useRef<{
    draft: Draft; moLinhas: MaoObraEditorLinha[] | null; bom: BomCapturado | null;
    enviadoCadNaCaptura: boolean; podeGravarColunasDevNaCaptura: boolean; podeGravarCustosAdicionaisNaCaptura: boolean; temCamposDevNoPayloadNaCaptura: boolean;
  } | null>(null);
  const avisarPecaTeste = (etapa: NonNullable<EtapaPT>, cardSalvo: boolean) => {
    const r = etapa.resultado;
    if ("ok" in r) {
      pecaTesteRef.current.aposSalvar(etapa.captura);
      if (!cardSalvo) toast.success("Peça teste salva");
    } else if ("conflito" in r) {
      toast.warning(cardSalvo
        ? "Card salvo. A Peça Teste foi alterada por outra pessoa — confira a seção."
        : "A Peça Teste foi alterada por outra pessoa — confira a seção.");
    } else {
      toast.error(cardSalvo
        ? `Card salvo, mas a Peça Teste não: ${mensagemErro(r.erro, "erro desconhecido")}`
        : `Não foi possível salvar a Peça Teste: ${mensagemErro(r.erro, "erro desconhecido")}`);
    }
  };
  const save = useMutation({
    mutationFn: async () => {
      // Fix round 3 (R-1/R-4) — resultado de `resolverColunasTravadas`, populado logo antes de
      // `omitirColunasTravadas` (que ainda usa o SET de trava, não este resultado): `paraBaseDoMerge` (TODA
      // coluna travada que estava no payload, R-1) e `avisos` (só as editadas nesta sessão, R-3) — devolvidos
      // no resultado da mutation e usados no onSuccess. `travaCapturada`/`payloadKeysCapturadas` (R-4a) são o
      // SET de trava e as chaves do payload NO INSTANTE deste save — nunca um lock mais novo lido depois.
      let resolucaoTrava: ResolucaoTrava = { paraBaseDoMerge: {}, avisos: [] };
      // Fix round 1 (M-1) — populado (mais abaixo) quando o preço fixo do IMPORTADO foi gravado — junto do núcleo (a releitura `lerPrecosPosRpc`) ou pelo passo separado (card novo / caminho de volta, `gravarPrecoSeparado`):
      // os valores REAIS que `modelos.preco_venda`/`preco_atacado` ficaram após o recompute do servidor
      // (pode divergir do enviado — ver `lerPrecosPosRpc`). `onSuccess` usa isto como base/baseline REAL desses
      // 2 campos em vez do `savedDraft` (que só ecoa o que foi TENTADO gravar).
      let precosServidorPosRpc: { preco_venda: number | null; preco_atacado: number | null } | null = null;
      // Fix round 1 (I1) — zera a captura anterior LOGO NO INÍCIO de todo ciclo (1ª tentativa OU retry, que
      // reentra aqui do zero): sem isto, um erro lançado ANTES da captura síncrona abaixo (onde `enviadoRef.current`
      // é atribuído pela 1ª vez neste ciclo, logo depois de montar `payload`/`temCamposDevNoPayloadNaCaptura`)
      // reaproveitaria `enviadoRef.current` de um ciclo ANTERIOR (ex.: o retry do P0409 herdando a captura da
      // 1ª tentativa, já desatualizada) em vez de cair nos fallbacks conservadores do `onError`.
      enviadoRef.current = null;
      // Item G (T11, I1; CONTADOR — fix round 3) — marca "save em voo" já no início (inclusive no retry do
      // P0409, que chama `mutationFn` de novo): enquanto em voo (contador > 0 — ver useFichaTecnica.ts), o
      // eco do UPDATE do header (bump de `rev`) do PRÓPRIO save não confere/acende "Tecidos & BOM" contra o
      // BOM tocado. `onSettled` (nível da mutation, abaixo) desmarca (−1) ao fim de QUALQUER ciclo (sucesso
      // ou erro) — inclusive o ciclo intermediário que termina em P0409 ANTES do retry, que remarca (+1) de
      // novo ao reentrar aqui. Com CONTADOR (não mais um booleano): no TanStack Query 5.x, o `mutationFn` do
      // retry roda ANTES do `onSettled` do 1º ciclo, então a sequência real é +1 (1ª tentativa) → +1 (retry,
      // reentra aqui ANTES do onSettled de baixo rodar) → −1 (onSettled do 1º ciclo, sobra 1 — ainda em voo,
      // o retry segue protegido) → −1 (onSettled do retry, chega a 0). Um booleano simples zerava no meio do
      // retry (o `onSettled` do 1º ciclo desligava a flag enquanto o retry ainda rodava `persistirBom`/MO).
      fichaRef.current.marcarSaveEmVoo(true);
      // R9 (Ruling 11) — quem SÓ edita a Peça Teste: este Salvar grava SÓ a seção (nada de header/BOM/CAD/M.O./PA/PI; o `onSuccess` é mínimo).
      // Fica DEPOIS do `marcarSaveEmVoo(true)` para o contador do `onSettled` fechar certo.
      if (somentePecaTesteRef.current) {
        if (pecaTesteRef.current.conflitos() > 0) throw new Error("Resolva os conflitos da Peça Teste listados na seção antes de salvar.");
        const capturaPT = pecaTesteRef.current.capturar();
        const etapaPT: EtapaPT = capturaPT ? { captura: capturaPT, resultado: await pecaTesteRef.current.salvar(capturaPT) } : null;
        return { somentePecaTeste: true as const, pecaTeste: etapaPT };
      }
      // Colab (Task 2): com conflitos pendentes na tela, o save NÃO pode passar — mesmo que
      // o rev já bata, o usuário precisa resolver ("manter meu"/"usar o novo") primeiro. Mesmo
      // guard do piloto OC Tecido/Desenvolvimento (sem isto, um 2º clique sobrescreveria a
      // versão da outra pessoa em silêncio). F3.2: soma o conflito de SEÇÃO "Tecidos & BOM".
      if (conflitosRef.current.length > 0 || fichaRef.current.conflitoBomRef.current)
        throw new Error("Resolva os conflitos listados no aviso no topo antes de salvar.");
      // R9 — conflito PENDENTE da Peça Teste (aviso inline na seção) também segura o Salvar, como os demais (nada é gravado antes).
      if (pecaTesteRef.current.conflitos() > 0) throw new Error("Resolva os conflitos da Peça Teste listados na seção antes de salvar.");
      // R5 — rev novo com o BOM tocado: a ficha está conferindo se o BOM do SERVIDOR mudou. Salvar agora poderia passar
      // o `.eq("rev")` e sobrescrever um BOM alheio ainda não detectado.
      // Item F (fix round 2): a mensagem original ("Conferindo se outra pessoa mudou o BOM deste card — salve
      // de novo em instantes.") não tinha acento nem palavra da lista `PARECE_PT` (erro-mensagem.ts) — o
      // `mensagemErro` a trocava pelo fallback genérico "Erro". Reescrita em PT com acento.
      if (fichaRef.current.verificandoBomRef.current)
        throw new Error("O BOM ainda está sendo conferido com o servidor — aguarde um instante e salve de novo.");
      // Fix final I1 (IMPORTANTE) — o prefill sobrescreve o BOM de outra pessoa sem P0409 (ver save-ficha.ts,
      // `bomRecarregando`): o ramo SEM toque do `aoMudarNoServidor` invalida as 5 queries do BOM mas não
      // espera o refetch chegar — um Salvar disparado nessa janela passaria o `.eq("rev")` (já atualizado
      // pelo merge) com `capturar().gravar=true` (prefill pendente) e gravaria o esqueleto Tecido 1..N por
      // cima do BOM que outra pessoa completou nesse meio-tempo. Mesma mensagem PT do guard acima (já passa
      // no `mensagemErro`) — as queries só rodam quando a ficha está habilitada (`enabled`), então checar as
      // keys sozinho já cobre "habilitada e em refetch" sem precisar de um sinal extra.
      // Fix final ROUND 2, item 2 — o guard barrava TAMBÉM um Salvar que nunca gravaria o BOM (refetch de
      // foco/abertura do card) e transformava em `toast.error` o retry do P0409 que devia retentar. Agora só
      // barra quando ESTE save IA GRAVAR o BOM (`bomPendenteDeGravar()` — mesma condição de `capturar().gravar`)
      // E as queries do BOM estão em refetch (`deveBarrarPorBomRecarregando`, save-ficha.ts).
      // Fix round 1 (I2) — `bomPendenteDeGravar()` sozinho só cobre o BOM MANUFATURADO (tocado/prefill); o
      // IMPORTADO grava a grade cor × tamanho POR ESTE BOM (`gradeCompradoPeloBom`, decisão F3 #4/§3), então
      // uma grade editada (`gradeRevendaDirty`) SEM nenhum outro campo do BOM tocado também faz este Salvar
      // GRAVAR o BOM (via `gravaPelaGrade` em `capturar()`) — sem somar essa condição aqui, um Salvar do
      // importado com só a grade editada passava DESPROTEGIDO por cima de um BOM em refetch. `barradoPorBom`
      // isola o resultado da chamada de `deveBarrarPorBomRecarregando(fichaRef.current.bomPendenteDeGravar(),
      // ...)` — a chamada em si fica INTOCADA, linha a linha (preserva a âncora checada pelo gate
      // F3.2/anti-drift, `gate-f32.sh`); `barradoPorGradeComprado` aplica a MESMA fórmula (`pendente &&
      // recarregando`) para a grade, com sua própria checagem de `isFetching` (barato/sem efeito colateral
      // repetir; `chavesBomServidor` é pura). O `if` final soma os dois com OR.
      const barradoPorBom = !!modeloId
        && deveBarrarPorBomRecarregando(
          fichaRef.current.bomPendenteDeGravar(),
          bomRecarregando(chavesBomServidor(modeloId).map((k) => qc.isFetching({ queryKey: k }))),
        );
      const barradoPorGradeComprado = !!modeloId && gradeCompradoPeloBom && gradeRevendaDirty
        && bomRecarregando(chavesBomServidor(modeloId).map((k) => qc.isFetching({ queryKey: k })));
      if (barradoPorBom || barradoPorGradeComprado)
        throw new Error("O BOM ainda está sendo conferido com o servidor — aguarde um instante e salve de novo.");
      // Fonte do payload = o ESPELHO ao vivo do draft (bug-fix, receita do Dev — ver
      // `draftParaSalvar` em helpers.ts para o porquê e o teste da semântica). A F3.2 usa este MESMO `d`
      // (rascunho vivo) pra capturar o BOM/MO — não reimplementa o fix do retry (ruling do controlador).
      const d = draftParaSalvar(draftLiveRef.current, draft);
      dicaCadastroRef.current = null; // cada tentativa decide de novo (correção 2: cadastro antes do Preço)
      // E2 — grade do COMPRADO com cor fora da proporção do produto: o aviso sai AQUI, antes de qualquer gravação (nenhuma chamada ao servidor). Vale para a revenda e para o importado (que grava a grade pelo BOM).
      const gradeForaProporcao = isEdit && ehOrigemComprada(d.origem) ? (conferirGradeRef?.current?.() ?? null) : null;
      if (gradeForaProporcao) throw erroValidacao(gradeForaProporcao);
      // NCM só com 8 números (dono, 11/12/2026): preenchido e MUDADO precisa fechar 8 — recusa ANTES de qualquer gravação (o gatilho do banco
      // também recusa, mas só depois de outras etapas do núcleo já terem entrado na fila). Só confere quando o NCM MUDOU em relação ao do
      // servidor (`baseRef`; null no card novo = INSERT, que o banco confere sempre): salvar OUTRO campo de um card com NCM antigo curto
      // ("111111") continua funcionando. Coluna que NÃO vai no payload (trava da Integração, ou sem permissão do Planejamento) nem é conferida.
      if (podeEditarPlanejamento && !travaIntegracao?.has("ncm") && ncmMudouInvalido(d.ncm, baseRef.current?.draft.ncm))
        throw new RecusaEsperadaError(MSG_NCM_INVALIDO);
      // Fix round 1 (C1, CRÍTICO) — `revCongelado` no MESMO ponto síncrono em que `d` é congelado. Antes, o
      // `rev` só era lido dentro de `lerGradeServidorComprado` (`revDoCard()`, chamado DEPOIS do próprio await
      // do SELECT) e de novo em `revParaHeader = revRef.current` (mais abaixo, também depois desse await). No
      // meio desse GET, o merge do colab (`PlanejamentoDetail.tsx`, efeito de `[modeloData]`) pode avançar
      // `revRef.current` para o rev de uma edição de OUTRA pessoa (B) que chegou por Realtime — sem isto, o
      // header passaria com o rev de B (`.eq("rev", revDeB)` bate) mas gravaria o `d` congelado ANTES do GET,
      // que não tem as mudanças de B: os campos dela voltariam ao valor antigo, SEM aviso (nem P0409, porque o
      // rev bateu) — e, com a ficha tocada, o BOM de B também seria sobrescrito. `revCongelado` fixa o rev do
      // INSTANTE em que `d` foi congelado; a leitura da grade e o header conferem esse MESMO rev — se B salvou
      // no meio, `data.rev !== revCongelado` ⇒ P0409 de verdade (o retry existente relê tudo e faz o merge).
      // No interno (sem await entre os dois pontos) `revRef.current === revCongelado` sempre — comportamento
      // idêntico ao de antes. O retry (onError) continua funcionando: ele avança `revRef`/`draftLiveRef` e só
      // então chama `save.mutate` de novo, que reentra no `mutationFn` e congela um `revCongelado` NOVO.
      const revCongelado = revRef.current;
      // Campos obrigatórios (Task 9) — a base da PRÉVIA, congelada no MESMO ponto síncrono que `d`/`revCongelado` (mesma razão do C1): entre aqui e o `await` da leitura da grade o merge do colab pode
      // avançar `baseRef`, e a prévia compararia o rascunho de agora com uma base que ele não viu.
      const baseCongelada = baseRef.current?.draft ?? null;
      // Fix round 1 (M-2, review Task 22) — o preço-base do importado (n1, mais abaixo) tem que ser congelado
      // no MESMO ponto síncrono que `d`/`revCongelado`, pela MESMA razão do C1 acima: entre este ponto e o `await
      // lerGradeServidorComprado`/RPCs de auto-criação, o efeito de merge do colab em `PlanejamentoDetail.tsx`
      // pode avançar `baseRef.current` (ex.: outra pessoa fixou um preço novo pela tela do Produto Importado,
      // chegou por Realtime). Sem congelar aqui, n1 compararia `d.preco_venda` contra uma base MAIS NOVA lida
      // DEPOIS do await e poderia (a) reenviar como fixo um valor que na verdade não mudou (falso `tocarVarejo`),
      // sobrescrevendo a edição alheia, ou (b) deixar de detectar uma edição real do usuário. `precoBaseCongelado`
      // é lido AQUI, antes de qualquer `await` neste ciclo (1ª tentativa OU retry, que reentra no mutationFn do
      // zero e recongela um novo).
      const precoBaseCongelado = { venda: baseRef.current?.draft.preco_venda, atacado: baseRef.current?.draft.preco_atacado };
      // Fechamento de custo/preço (dez/2026, Task 4) — lido do cache do card no MESMO ponto síncrono (nunca de uma closure de render velho, e vale também no
      // retry do P0409, que reentra aqui do zero). PREÇO fechado = coluna travada IGUAL à da Integração: OMITIDA do payload (senão `salvar_card_planejamento`
      // recebe `preco_fechado` do gate e o Salvar INTEIRO falha) e passada pelo MESMO `resolverColunasTravadas` (2ª passada, abaixo: restaura o rascunho ao valor
      // do servidor + base do merge), e o n1 do importado e o preço da revenda também a respeitam. CUSTO fechado = nada da composição vai (BOM/CAD/M.O./custos
      // adicionais; ver abaixo).
      const estadoFechamento = fechamentoDaLinha(isEdit && modeloId ? qc.getQueryData<any>(["modelo", modeloId]) : null);
      const travaFechamento: ReadonlySet<string> = colunasTravadasPorFechamento(estadoFechamento);
      const custoFechadoNaCaptura = estaFechado(estadoFechamento.custo);
      // C7 (Camada, revenda no Salvar) — o rascunho de markup/preço da REVENDA e a base dele são congelados AQUI, no MESMO ponto
      // síncrono (antes de qualquer `await`), pela mesma razão do `precoBaseCongelado`: o bloco "revenda" mais abaixo roda DEPOIS dos
      // awaits do header/BOM e não pode comparar contra uma base que o refetch/Realtime avançou nesse meio-tempo (fix M-2).
      const revendaCongelada = revendaSaveRef?.current ?? null;
      // Fix round 1 (I1) — os 3 campos do Item C (fix round 3/4) são SÍNCRONOS (não dependem de `bom`/
      // `gradeServidor`) e passam a ser capturados AQUI, ANTES do `await lerGradeServidorComprado` abaixo —
      // não mais só depois dele. `enviadoRef.current` já fica com uma captura VÁLIDA (mesmo com `bom`/
      // `moLinhas` ainda `null`) antes de qualquer `await`: um erro lançado DURANTE a leitura da grade (P0409)
      // ou logo depois (`bom.gradeConflito`, abaixo) encontra esses 3 campos corretos no `onError`, em vez dos
      // fallbacks `?? false` de `retryBloqueadoPorEnvio` — que são OTIMISTAS (liberam o retry por "não sei") e
      // não CONSERVADORES (bloquear quando não sabe, cenário do Item C).
      // Item C (fix round 3, (a)) — `enviado_cad` REAL lido do cache da query `["modelo", modeloId]` (a
      // MESMA que o PD já mantém populada — `PlanejamentoDetail.tsx:145-152`, `select("*")`), não da trava
      // DERIVADA (`motivoSomenteLeitura`/`travaDev`), que colapsa "permissao"/"carregando"/"enviado" e perde se o
      // card JÁ estava enviado quando "permissao" tem precedência ou o usuário está em "Editar". Sem query
      // nova: `qc` já é o QueryClient do orquestrador, e a key já é lida do mesmo jeito no retry (linha ~551
      // abaixo, `getQueryData<any>(["modelo", modeloId])`).
      const enviadoCadNaCaptura = !!qc.getQueryData<any>(["modelo", modeloId])?.enviado_cad;
      const podeGravarColunasDevNaCaptura = fichaRef.current.podeGravarColunasDev;
      // I-2 (Tarefa 3, rodada 1): os custos adicionais seguem livres com a trava do recebimento confirmado — valor do MESMO instante da captura.
      const podeGravarCustosAdicionaisNaCaptura = fichaRef.current.podeGravarCustosAdicionais;
      // F3.1: os campos vindos do Dev e a REF passam por `aplicarRegrasCamposDev` (helpers.ts): vazios → NULL,
      // sem permissão do Dev → saem do payload, REF só quando editável (senão sai, como antes — a REF é do
      // trigger fn_modelo_ref_auto, invariante #11). A etapa (`status_desenvolvimento`) não está no Draft.
      // Depende só de `d`/`podeEditarDev`/`refEditavel` — nada de `bom`/`gradeServidor` — por isso já pode ser
      // montado aqui, antes do await (fix round 1, I1).
      // O cabeçalho do Salvar (cadeia de regras do rascunho: campos do Dev, 7 campos novos, preço por canal, Preço anterior, campos só do Planejamento) vem de `montarHeaderDoSalvar` (helpers.ts) — a MESMA
      // cadeia que a prévia dos campos obrigatórios usa. Comprado: preço derivado no servidor (`aplicarRegrasPrecoNoPayload`); sem `podeEditarPlanejamento` saem as chaves só do Planejamento.
      const payload: any = montarHeaderDoSalvar(d, {
        podeEditarDev, refEditavel, podeEditarPlanejamento, origemComprada: ehOrigemComprada(d.origem),
        editaVarejo: podeEditarPreco, // = podeEditarPrecoVarejo (criacao_planejamento:preco_venda)
        editaAtacado: podeEditarPrecoAtacado, // chave nova, independente
      });
      // Fix round 4 (item 10, acréscimo do controlador) — "esta captura ia gravar algo do Dev" também cobre os
      // CAMPOS SIMPLES do Dev da F3.1 (modelista, pilotos, datas, obs. técnicas…), que vão no payload por
      // `podeEditarDev` via `aplicarRegrasCamposDev` acima — não só o BOM/colunas derivadas. Lê o PRÓPRIO
      // `payload` já montado contra a lista ÚNICA `CAMPOS_DEV_DRAFT` (helpers.ts), sem lista paralela:
      // `aplicarRegrasCamposDev` já fez o `delete` de cada chave sem `podeEditarDev`, então `in` reflete
      // exatamente o que vai (ou não) ao servidor nesta captura.
      const temCamposDevNoPayloadNaCaptura = CAMPOS_DEV_DRAFT.some((k) => k in payload);
      // Fix round 1 (I1) — captura PARCIAL (bom/moLinhas ainda não existem): já é "válida" para o `onError`
      // ler os 3 campos síncronos acima. Completada abaixo assim que `bom`/`moLinhasEnviadas` existirem.
      enviadoRef.current = { draft: d, moLinhas: null, bom: null, enviadoCadNaCaptura, podeGravarColunasDevNaCaptura, podeGravarCustosAdicionaisNaCaptura, temCamposDevNoPayloadNaCaptura };
      // F3.3 — a captura do CAD precisa saber se é o retry do P0409 (sem toque, o CAD local pode estar velho) e das
      // proporções ENVIADAS (o `salvar_cad_completo` grava `modelos.proporcoes`).
      // F3.4 — R1 do G-plano F3.4: num comprado, a grade do SERVIDOR que vai no BOM é LIDA AGORA, com o `rev`, numa
      // requisição só (`lerGradeServidorComprado`) — nunca o cache `plan-ficha-grades`: uma mudança alheia sem toque só
      // INVALIDA o cache e o merge já avançou o `revRef`; um Salvar nessa janela passaria no `.eq("rev")` e o
      // `salvar_modelo_bom` (APAGA todas as grades) regravaria a grade VELHA. `rev` lido ≠ o `revCongelado` ⇒ P0409 (o
      // retry que já existe, abaixo no onError, relê o modelo e o BOM); erro ⇒ lança (nada grava). Origem do RASCUNHO =
      // a que a ficha usa p/ projetar (com a trava R7, só difere da salva com a ficha intocada). `d`/`revCongelado`
      // foram congelados antes do await: edição feita durante a leitura fica "não salva" (paridade F3.2).
      const gradeServidor = isEdit && modeloId && ehOrigemComprada(d.origem)
        ? await lerGradeServidorComprado(modeloId, () => revCongelado)
        : null;
      const bom = fichaRef.current.capturar(d.custos_adicionais, {
        retry: retryRef.current, proporcoes: d.proporcoes,
        // E1 (delta da sobra): as cores confirmadas no diálogo (a foto da linha na confirmação) — `confirma_sobra: true` só nelas, e só se a linha de agora ainda é a mesma.
        sobraConfirmadas: confirmadasRef.current,
        // F3.4 — comprado: a grade cor × tamanho entra no BOM (fonte única — decisão F3 #4). A ficha só a usa num comprado.
        gradeExterna: {
          rascunho: buildLinhasGradeRevenda(),
          editada: gradeRevendaDirty,
          estadoJson: JSON.stringify(gradeRevenda),
          baseJson: gradeRevendaBaseRef.current,
          gravaPeloBom: gradeCompradoPeloBom,
          servidor: gradeServidor,
        },
      });
      // F3.4 — importado: a grade editada grava pelo BOM; se a grade do SERVIDOR mudou desde que este card abriu (outra
      // pessoa), NÃO sobrescreve — mesmo tratamento da revenda (P0409 + recarga da grade: ramo `gradeConflict` do onError).
      // Lançado ANTES de qualquer escrita.
      if (bom.gradeConflito) {
        const conflito: any = new Error("conflito_versao: a grade foi salva por outra pessoa");
        conflito.code = "P0409";
        conflito.gradeConflict = true;
        throw conflito;
      }
      const moLinhasEnviadas = moLinhasRef.current;
      // R9 — captura da Peça Teste SÍNCRONA, junto da da M.O. (nada digitado depois entra neste Salvar; fica "não salvo"). null = nada a gravar.
      const capturaPT = isEdit ? pecaTesteRef.current.capturar() : null;
      // Fix round 1 (I1) — completa a captura (síncrona, sem `await` desde a linha acima) com `bom`/`moLinhas`
      // agora disponíveis. Os 3 campos do Item C já estavam corretos desde ANTES do await — só reafirma o
      // objeto inteiro (mesmos valores, `enviadoCadNaCaptura`/`podeGravarColunasDevNaCaptura`/
      // `temCamposDevNoPayloadNaCaptura` não podem ter mudado: nada os reatribui entre os dois pontos).
      enviadoRef.current = { draft: d, moLinhas: moLinhasEnviadas, bom, enviadoCadNaCaptura, podeGravarColunasDevNaCaptura, podeGravarCustosAdicionaisNaCaptura, temCamposDevNoPayloadNaCaptura };
      // F3.2 — colunas do Desenvolvimento no UPDATE: proporções/custos adicionais (só com permissão) e
      // `tecidos_planejados` DERIVADO (só quando o BOM grava). Os custos derivados (custo_*_total,
      // custo_peca_previsto) NÃO vão do navegador: o servidor os deriva. Regras: save-ficha.ts.
      aplicarColunasFicha(payload, {
        isEdit,
        podeGravarColunasDev: fichaRef.current.podeGravarColunasDev,
        podeGravarCustosAdicionais: podeGravarCustosAdicionaisNaCaptura,
        gravaBom: bom.gravar,
        tecidosPlanejados: bom.tecidosPlanejados,
      });
      // P-137 A (R6 do G-plano) — PRÉ-CHECAGEM SÓ-LEITURA, ANTES de QUALQUER gravação deste save (agora o núcleo é atômico, então
      // uma recusa do gatilho desfaria tudo; a pré-checagem só dá o texto próprio da família): o gatilho `fn_modelo_espelho_categoria` recusa (P0001) trocar
      // a Categoria de um card comprado cujo produto TEM pedido quando o grupo mudaria entre Acessórios e outro grupo —
      // recusado dentro da RPC do núcleo, nada seria gravado (atômico) — mas só com um texto genérico. Mesma regra do banco
      // (`src/lib/categoria-card-produto.ts`); só consulta o servidor quando ESTE save troca a categoria de um comprado
      // já salvo (argumentos montados pela função PURA `argsConferirCategoria`, testada). Recusa = texto PT próprio deste
      // caminho (nada foi gravado) → o `onError` mostra via mensagemErro.
      // A recusa do banco continua valendo como rede de segurança (corrida com uma OC criada neste meio-tempo).
      {
        const conferir = argsConferirCategoria({
          isEdit, modeloId, payload,
          servidorModelo: isEdit && modeloId ? qc.getQueryData<any>(["modelo", modeloId]) : null,
          baseCategoria: baseRef.current?.draft.categoria_principal_id,
          draftOrigem: d.origem,
        });
        if (modeloId && conferir.precisa) {
          const bloqueados = await conferirCategoriaAcessorioPedido(supabase as unknown as ClienteLeitura, {
            modeloIds: [modeloId], categoriaNova: conferir.categoriaNova, origemNova: conferir.origem,
          });
          // Pré-checagem = ANTES de qualquer gravação: aqui "nada foi salvo" é verdade (texto próprio, com a dica da família).
          if (bloqueados.length > 0) throw new RecusaEsperadaError(textoBloqueioCategoriaCard(bloqueados[0]));
        }
      }
      let savedId: string | null = isEdit ? modeloId : null;
      // O preço do comprado deste Salvar (montado no ramo do card existente, mais abaixo; vazio no card novo, que grava o preço pelo passo separado depois da criação).
      let montagemPreco: MontagemPreco = SEM_PRECO;
      // CAMINHO DE VOLTA (Task 9B-fix): o banco recusou a função do preço porque o card ainda não tem o cadastro do produto comprado (`card_sem_produto_comprado`, as 2 formas) — o núcleo salvou SEM o `_preco` e o preço
      // grava DEPOIS da auto-criação do produto, pelo passo separado (`gravarPrecoSeparado`), como antes da 9B. Vale também no card existente.
      let precoPeloCaminhoAntigo = false;
      // Correção 2 do Deploy E: o cadastro do produto que ESTE Salvar criou ANTES do núcleo (card comprado sem cadastro com o Preço exigido); vira o `autoProduto` do aviso de sucesso.
      let criouCadastroAntes: { tela: "Produto Acabado" | "Produto Importado"; cardTinhaRef: boolean } | null = null;
      // Card NOVO: falhas dos passos pós-INSERT (tecidos/insumos/grade/M.O.), juntadas e lançadas UMA vez no fim (M1/M2).
      const falhasCriacao: FalhaPosCriacao[] = [];
      // #Erro marcado nas etapas seguintes: vem do retorno da RPC do núcleo (`revisao_marcada`); card novo nunca marca.
      let etapasMarcadas: string[] = [];
      if (isEdit && modeloId) {
        // Integração (F4, Task 21, RULING) — colunas travadas OMITIDAS do payload aqui, no ÚLTIMO instante
        // antes do UPDATE (depois de TODAS as regras acima já terem montado/normalizado o payload inteiro):
        // reenviar o valor canonizado do Sheet (NCM formatado, título NULL-vs-calculado, medidas, REF) pode
        // divergir byte a byte do valor gravado e disparar 42501 no gatilho do banco, derrubando o save do
        // card INTEIRO. Omitir (não apenas desabilitar o input) faz o UPDATE nem tentar tocar a coluna.
        // Fix round 3 (R-1/R-3/R-4) — ANTES de omitir: `payloadKeysAntes` é o instantâneo REAL das colunas que
        // este save levaria (R-4a — nunca um lock mais novo lido depois, só o que ESTE payload de fato tinha),
        // `touchedRef.current` são as colunas editadas NESTA sessão (R-3 — só elas viram "alteração perdida"),
        // e o resultado tem `paraBaseDoMerge` com TODA coluna travada presente no payload (R-1 — incondicional,
        // não só as que divergiram do servidor).
        const payloadKeysAntes = new Set(Object.keys(payload));
        // Fix round 1 (I-1, review Task 22) — `preco_venda`/`preco_atacado` do IMPORTADO são removidos do
        // payload (n1, acima) ANTES deste ponto, então nunca entrariam em `payloadKeysAntes` e o mecanismo do
        // Task 21 (restore/toast/base do merge) nunca os veria — uma trava que chega NO MEIO da edição faria
        // n1 (mais abaixo) tentar gravar um preço novo pela RPC fixa, que o gatilho `fn_integracao_trava_espelho`
        // recusaria com 42501 DEPOIS do header já ter COMITADO (card "meio salvo": o resto do card grava, o
        // preço não, sem aviso PT nem reversão do rascunho — e todo Salvar seguinte repete o erro, porque
        // `d.preco_venda` nunca volta a bater com a base). Contar estas 2 colunas como "estariam no payload" aqui
        // (só quando `podeEditarPreco` — sem a permissão, `preco_venda`/`preco_atacado` já não vêm do usuário de
        // qualquer forma) faz `resolverColunasTravadas` tratá-las como QUALQUER outra coluna travada: restaura o
        // valor do servidor no draft vivo e na base do merge (R-1), avisa em PT só se `touched` (R-3), e — o que
        // importa aqui — o n1 abaixo passa a SABER que o varejo está travado e pula a chamada da RPC pra esse
        // canal (não é o `omitirColunasTravadas` que impede a RPC — ele só afeta o UPDATE de `modelos` — quem
        // barra a RPC é a checagem explícita em n1, usando o MESMO `travaIntegracao` lido aqui).
        // Permissão de preço (Task 5): cada canal conta SÓ com a SUA chave (varejo × atacado independentes).
        if (d.origem === "importado" && podeEditarPreco) payloadKeysAntes.add("preco_venda");
        if (d.origem === "importado" && podeEditarAtacadoImportado) payloadKeysAntes.add("preco_atacado");
        resolucaoTrava = resolverColunasTravadas({
          enviado: d, servidor: baseRef.current?.draft, travaNoMomentoDoSave: travaIntegracao,
          payloadKeys: payloadKeysAntes, touched: touchedRef.current, rotuloDe: rotuloDaColuna as (c: string) => string,
        });
        omitirColunasTravadas(payload, travaIntegracao);
        // Fechamento de PREÇO (Task 4) — 2ª passada, mesmas regras: o que ficou travado SÓ por fechamento (a Integração já foi tratada acima) restaura o
        // rascunho/base do merge e avisa com texto próprio; TODA coluna de preço fechada sai do payload (idempotente com a omissão acima).
        const soFechamento = new Set([...travaFechamento].filter((c) => !travaIntegracao?.has(c)));
        if (soFechamento.size > 0) {
          const rf = resolverColunasTravadas({
            enviado: d, servidor: baseRef.current?.draft, travaNoMomentoDoSave: soFechamento,
            payloadKeys: payloadKeysAntes, touched: touchedRef.current, rotuloDe: rotuloDaColuna as (c: string) => string,
          });
          resolucaoTrava = {
            paraBaseDoMerge: { ...resolucaoTrava.paraBaseDoMerge, ...rf.paraBaseDoMerge },
            avisos: resolucaoTrava.avisos,
            avisosFechamento: rf.avisos,
          };
        }
        omitirColunasTravadas(payload, travaFechamento);
        // SALVAR ÚNICO (Task 3): o NÚCLEO do Salvar do card existente — cabeçalho `modelos`, BOM, insumos, CAD, M.O. por serviço, grade
        // da revenda e #Erro nas etapas seguintes — vai numa ÚNICA chamada, `salvar_card_planejamento`, uma transação atômica (tudo ou
        // nada: o que falhar desfaz o resto, não há mais card "meio salvo"). Cada bloco só vai se for gravar (dirty/aplicável); senão
        // NULL e o servidor não mexe. A trava otimista é UMA só, a do card (`_rev_base` = `revCongelado`, congelado no MESMO ponto
        // síncrono que o rascunho `d` — fix C1): quem salvou no meio dá P0409 `conflito_versao: card` e o retry (onError) re-monta TUDO
        // do zero e chama a RPC de novo. Os passos de FORA (Peça Teste, auto-criação PA/PI, SKU no onSuccess, uploads) continuam DEPOIS, best-effort — uma falha neles não desfaz o núcleo já salvo. O PREÇO do card
        // comprado NÃO é um deles: vai DENTRO do núcleo (`salvar_card_comprado_com_preco`, ver `montagemPreco` abaixo); só o caminho de volta (o banco recusou por falta do cadastro do produto) o grava depois, pelo passo separado.
        // `revCongelado` null = nada para conferir: o servidor trataria `_rev_base` NULL como "sem trava" (bypass de manutenção). O
        // UPDATE antigo (`.eq("rev", null)`) nunca casava linha; aqui vira o mesmo P0409 sintético (o retry relê o card e recomeça).
        if (revCongelado === null) {
          const conflito: any = new Error("conflito_versao: o registro foi salvo por outra pessoa");
          conflito.code = "P0409";
          throw conflito;
        }
        // M.O. por serviço (spec 2026-08-06): persiste os VALORES das linhas (estado COMPLETO; aprovação já foi imediata via RPC própria,
        // não entra aqui). Só quando o rascunho de MO divergiu do baseline — assim um Salvar disparado ANTES de `moResumo` semear não manda
        // um estado vazio que apagaria as linhas existentes no servidor. `moLinhasRef` = leitura síncrona (nenhuma edição feita durante
        // o `await` acima se perde). Gated por `podeVerCustos`: quem não vê custos tem os valores MASCARADOS (null) e não deve reescrevê-los.
        // Fix pós-rebase (item 6 — paridade com o Dev): QUALQUER uma das 2 permissões de custos — `podeVerCustos` (page-level,
        // `criacao_planejamento:custos`) OU `fichaRef.current.podeVerCustos` (a união com `criacao_desenvolvimento:custos`). S3c (P-244 = B):
        // e só quem pode mudar o VALOR (o servidor recusa com 42501 mao_obra_sem_permissao; o editor já fica só leitura).
        // Custo FECHADO: a M.O. compõe o custo — nunca vai no Salvar (o servidor recusa `custo_fechado`; a tela já a deixa só-leitura).
        const moParaRpc = moGravaNoSalvar({ custoFechado: custoFechadoNaCaptura, podeEditarMO, veCustos: podeVerCustos || fichaRef.current.podeVerCustos, enviadas: moLinhasEnviadas, base: moBaseRef.current })
          ? moLinhasEnviadas.map((l) => moLinhaParaPayload(l, moBaseRef.current))
          : null;
        const gradeRevendaParaRpc = isRevenda && gradeRevendaDirty ? buildLinhasGradeRevenda() : null;
        // CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, Task 9) — PRÉVIA do que o banco (`_obrig_antes`/`_obrig_depois`) julgará, SÓ-LEITURA; antes de RECUSAR relê o card (leitura fresca, revisão final C) e só recusa se a releitura confirmar: poupa a ida e deixa o rascunho intacto. Fica
        // depois das omissões de trava e antes do núcleo (o único `await` no meio é essa releitura, só no caminho de recusa; Salvar que esvazia um canal de preço = a prévia não decide, `precoEsvaziaCanal`). Só confere o card JÁ salvo e só com a config e as condições prontas (`exigidosDoCard`; senão o banco decide); no card
        // novo o banco isenta pelo marcador de criação. Roda SEMPRE que o card exige algo na posição dele (não só quando falta algo no salvo): apagar um obrigatório que já estava cumprido também é recusado
        // — `condicoesDepois` devolve o valor salvo para o que o Salvar não tocou. Com exigido AINDA vazio depois do Salvar, o cabeçalho que vai ao núcleo passa a ser SÓ o que mudou (`headerSoMudancas`): a RPC
        // só grava as chaves presentes e um valor legado que o Salvar apenas canoniza (NCM antigo, medida de 3 casas) não conta como mudança de campo para o banco. Sem exigido vazio depois, o cabeçalho segue inteiro.
        // PREÇO do card COMPRADO (Deploy E, Task 9B): montado AQUI, síncrono (a mesma decisão que antes ia num passo pós-núcleo), e vai NA MESMA transação do núcleo — `salvar_card_comprado_com_preco` no lugar de `salvar_card_planejamento`.
        // Assim o preço já está gravado quando o banco julga os obrigatórios (o preço pode ser um deles) e, se o núcleo recusar (outro obrigatório vazio, P0409 de verdade), o preço NÃO fica salvo. Sem preço a gravar: o núcleo, como sempre.
        montagemPreco = ehOrigemComprada(d.origem)
          ? montarPrecoComprado({ savedId: modeloId, d, piOn, podeEditarPreco, podeEditarAtacadoImportado, travaIntegracao, travaFechamento, precoBase: precoBaseCongelado, revendaCongelada })
          : SEM_PRECO;
        let headerNucleo: Record<string, unknown> = payload;
        // O cabeçalho do CAMINHO DE VOLTA (sem o `_preco`): decidido contando o preço como NÃO cumprido, igual a antes da 9B — com Preço exigido ainda vazio o núcleo recebe só o que mudou, e um Salvar só de preço não vira "outra mudança".
        let headerNucleoSemPreco: Record<string, unknown> = payload;
        // N6 (revisão final, regra 12): o `_preco` que ESVAZIA o preço fixo de um canal pode fazer o card voltar de coluna DEPOIS que o preço grava (o banco fotografa a posição depois do `_preco`), e a prévia lê a
        // posição de antes: ela recusaria o que o banco aceita. Nesse Salvar a prévia NÃO decide (`exigidos = null`, como config ainda carregando) e o banco julga.
        const ctxObrig = obrigRef?.current ?? null;
        const exigidosObrig = precoEsvaziaCanal(montagemPreco.preco) ? null : exigidosDoCard(ctxObrig);
        // CORREÇÃO 2 (Deploy E, achado da revisão final) — card COMPRADO sem cadastro do produto, com o PREÇO exigido na coluna e ainda vazio: o banco recusa `card_sem_produto_comprado` e o caminho de volta
        // (núcleo sem `_preco`) recusa o Preço, então a auto-criação de DEPOIS do núcleo nunca era alcançada e a pessoa não saía do "preencha: Preço". Aqui o cadastro é criado ANTES, com o grupo e a Categoria
        // do rascunho (`criar_produto_no_card`, o mesmo do botão e da auto-criação), e o Salvar segue como sempre — com preço, no Importado. No Produto Acabado os campos de preço só aparecem COM o cadastro: este Salvar
        // cria o cadastro, o Sheet fica aberto com o rascunho, e a prévia logo abaixo recusa o Preço com a dica de digitá-lo e salvar de novo. Sem grupo/Categoria no rascunho só se avisa o que fazer.
        // Decisão e guardas em `decidirCadastroAntesDoSalvar` (pura, testada). Leitura que falha ou criação que falha PARA (nada se decide por "vazio" de consulta que pode ter falhado); o cadastro, se nasceu, fica ligado ao card.
        let revBaseSalvar = revCongelado;
        {
          const cat = categorias.find((c) => c.id === d.categoria_principal_id);
          const decisao = decidirCadastroAntesDoSalvar({
            origem: d.origem, origemSalva: baseCongelada?.origem, exigidos: exigidosObrig, condSalva: ctxObrig?.cond,
            gravaGrade: gradeRevendaParaRpc !== null || bom.gradeExterna !== null,
            grupoId: cat?.grupo_id, categoriaId: d.categoria_principal_id, categoriaConhecida: !!cat, nome: d.nome, paOn, piOn, podeEditarPlanejamento,
          });
          if (decisao.acao !== "nao") {
            const tela = decisao.familia === "acabado" ? "Produto Acabado" : "Produto Importado";
            // quem salva só digita o Preço se tem a permissão de preço (varejo OU atacado: a mesma que o Salvar do comprado usa) — a dica não manda digitar o que a pessoa não pode
            const podeDigitarPreco = podeEditarPreco || !!podeEditarPrecoAtacado;
            let pararSemCategoria: string | null = null;
            let temCadastro: boolean;
            try { temCadastro = await compradoTemCadastro(decisao.familia, modeloId); } catch (eLer) { throw marcarEtapa(eLer, "cadastro-leitura"); } // leitura que falha NUNCA vira "não tem" (criaria o 2º espelho)
            try {
              if (!temCadastro) {
                if (decisao.acao === "pedir_categoria") {
                  dicaCadastroRef.current = { texto: textoPedirCategoria(decisao.motivo, podeDigitarPreco), soComPreco: true, criou: false };
                  // Preço DIGITADO mas sem como criar o cadastro: se fosse ao servidor, a RPC recusaria `card_sem_produto_comprado` e o caminho de volta mostraria "o card foi salvo, mas o preço NÃO" (enganoso: nada foi gravado,
                  // e escolher a Categoria já cria o cadastro). A tela PARA aqui, antes de chamar o servidor, com a dica. Sem preço digitado a prévia logo abaixo recusa o Preço (e leva a mesma dica).
                  if (montagemPreco.preco) pararSemCategoria = textoNadaSalvoPedirCategoria(decisao.motivo, podeDigitarPreco);
                } else {
                  const refDigitada = podeEditarDev && refEditavel ? (d.ref ?? "").trim() : "";
                  const criado = await criarCadastroAntesDoSalvar({ familia: decisao.familia, modeloId, grupoId: decisao.grupoId, d, refDigitada });
                  if (criado.resultado === "criado") {
                    criouCadastroAntes = { tela, cardTinhaRef: !!criado.refDoCard };
                    dicaCadastroRef.current = { texto: textoCadastroCriadoAgora(tela, faltaPreco(exigidosObrig ?? []), podeDigitarPreco), soComPreco: false, criou: true };
                    // o produto e o card mudaram no banco: as telas que os leem se refazem (o `onSuccess` pode não rodar se o Salvar for recusado logo abaixo)
                    for (const k of [["pa-produto-modelo", modeloId], ["plan-comprado-produto", modeloId], ["plan-kanban-cond", modeloId]]) void qc.invalidateQueries({ queryKey: k });
                    // REF: o produto novo gerou a dele e o vínculo a copiou para o card. Sem REF digitada, o cabeçalho NÃO leva a `ref` vazia do rascunho (ela apagaria a que acabou de nascer).
                    if (!refDigitada) delete payload.ref;
                  }
                }
              }
            } catch (eCad) {
              // `criarCadastroAntesDoSalvar` já marcou a etapa (leitura de conferência × RPC); o que vier sem marca é falha de criar
              throw (eCad as any)?.etapaFalha ? eCad : marcarEtapa(eCad, "cadastro");
            }
            if (pararSemCategoria) throw new RecusaEsperadaError(pararSemCategoria);
            if (criouCadastroAntes) {
              // Depois de criar, o card tem que estar EXATAMENTE como a criação o deixaria (`conferirCardDepoisDeCriarCadastro`: REF do card = REF do produto E `rev` = congelado + 0 se o card já tinha REF, + 1 se não). Outra coisa =
              // alguém gravou o card no meio (ou a REF não foi copiada: Integração, `enviado_cad`) e o Salvar NÃO segue por cima: P0409 de verdade. No Salvar seguinte (o retry automático ou o clique) o card já tem cadastro e sai pelo caminho normal.
              let relido: Awaited<ReturnType<typeof lerCardEProdutoDepoisDeCriar>> | null = null;
              try { relido = await lerCardEProdutoDepoisDeCriar(decisao.familia, modeloId); } catch { relido = null; }
              const revOk = relido
                ? conferirCardDepoisDeCriarCadastro({ revCongelado, revRelido: relido.rev, cardTinhaRef: criouCadastroAntes.cardTinhaRef, refCard: relido.refCard, refProduto: relido.refProduto })
                : null;
              if (revOk === null) {
                const conflito: any = new Error("conflito_versao: o registro foi salvo por outra pessoa");
                conflito.code = "P0409";
                throw conflito;
              }
              revBaseSalvar = revOk;
            }
          }
        }
        if (exigidosObrig && exigidosObrig.length > 0 && baseCongelada && ctxObrig) {
          const comprado = ehOrigemComprada(d.origem);
          // A entrada da prévia para um par (exigidos, condições salvas): a conta de agora (cache da tela) e, se ela recusar, a refeita com o card relido.
          const entradaCom = (exigidos: string[], condSalva: Record<string, boolean>) => entradaDoSalvar({
            exigidos, condSalva, header: payload, base: baseCongelada as unknown as Record<string, unknown>,
            bom: { gravar: bom.gravar, snapshot: bom.snapshot, snapshotBase: bom.snapshotBase, estado: bom.estado },
            colaboradores: { enviados: podeEditarDev ? d.colaboradores : null, base: baseCongelada.colaboradores },
            mo: { enviadas: moLinhasEnviadas, grava: moParaRpc !== null },
            gradeComprado: comprado
              ? { grava: gradeRevendaParaRpc !== null || bom.gradeExterna !== null, total: buildLinhasGradeRevenda().reduce((t, g) => t + (Number(g.grade_total) || 0), 0) }
              : null,
            comprado,
            precoNoSalvar: precoNoSalvarDe(montagemPreco),
          });
          const entrada = entradaCom(exigidosObrig, ctxObrig.cond ?? {});
          const faltam = preverSalvar(entrada);
          if (faltam.length > 0) {
            // C (revisão final, regra 12): a conta acima usou o card em CACHE (`["plan-kanban-cond", id]`), que pode estar velho (outra pessoa preencheu o campo por um caminho que não grava em `modelos`). ANTES de recusar, lê o card
            // AGORA e refaz a conta com a condição e a posição frescas (como o Produto Acabado, o Importado e o quadro). Leitura que falha ou card fora dela = não decide, e o banco julga. O cache é invalidado: o aviso ao vivo se refaz.
            qc.invalidateQueries({ queryKey: ["plan-kanban-cond", modeloId] });
            const fresca = await previaDoCardComLeituraFresca({ cliente: supabase as unknown as ClienteFresco, ctx: ctxObrig, modeloId, conta: (exigidos, cond) => preverSalvar(entradaCom(exigidos, cond)) });
            if (fresca) throw new FaltamObrigatoriosError(fresca.faltam);
          }
          if (faltamNoRascunho(entrada).length > 0) headerNucleo = headerSoMudancas(payload, baseCongelada as unknown as Record<string, unknown>);
          // Caminho de volta: a MESMA entrada sem o preço (não vai no `_preco`, então não conta como cumprido). Não refaz a prévia (nada é lançado aqui): só escolhe o cabeçalho; quem recusa, se for o caso, é o banco.
          if (montagemPreco.preco) {
            const { precoNoSalvar: _semPreco, ...entradaSemPreco } = entrada;
            if (faltamNoRascunho(entradaSemPreco).length > 0) headerNucleoSemPreco = headerSoMudancas(payload, baseCongelada as unknown as Record<string, unknown>);
          }
        }
        let retornoNucleo: Awaited<ReturnType<typeof salvarCardPlanejamento>>;
        try {
          retornoNucleo = await salvarCardPlanejamento({
            modeloId, header: headerNucleo, revBase: revBaseSalvar, bom, gradeRevenda: gradeRevendaParaRpc, mo: moParaRpc,
            // Equipe (Cronograma & Pilotos dinâmico): estado completo da lista, só com permissão do Dev (sem ela o servidor mantém). Salvar
            // sem mudança não escreve nada no banco (o `_core` compara) — não sobe o `rev` nem recria as linhas.
            colaboradores: podeEditarDev ? d.colaboradores : null,
            // Preço do comprado na MESMA transação (ver `montagemPreco` acima); `null` = o núcleo sozinho.
            preco: montagemPreco.preco,
          });
        } catch (eNucleo) {
          if (montagemPreco.preco && ehRecusaCardSemProdutoComprado(eNucleo)) {
            // CAMINHO DE VOLTA — o banco recusou ANTES de gravar qualquer coisa (a função do preço confere o produto antes do passo que grava; a chamada é uma transação só): refazer não duplica nada. O núcleo salva SEM o
            // `_preco` (mesmo `revCongelado`) e o preço grava no fim, depois da auto-criação do produto (`gravarPrecoSeparado`). Outra recusa qualquer (preço inválido/fechado, faltas, P0409) NÃO entra aqui.
            precoPeloCaminhoAntigo = true;
            try {
              retornoNucleo = await salvarCardPlanejamento({
                modeloId, header: headerNucleoSemPreco, revBase: revBaseSalvar, bom, gradeRevenda: gradeRevendaParaRpc, mo: moParaRpc,
                colaboradores: podeEditarDev ? d.colaboradores : null,
                preco: null,
              });
            } catch (eVolta) {
              if (eVolta && typeof eVolta === "object") (eVolta as any).etapaFalha = "nucleo";
              throw eVolta;
            }
          } else {
            // Falha do núcleo = NADA foi gravado (transação atômica). O `onError` mostra uma mensagem só; P0409 segue pro merge/retry.
            if (eNucleo && typeof eNucleo === "object") (eNucleo as any).etapaFalha = "nucleo";
            throw eNucleo;
          }
        }
        etapasMarcadas = Object.keys(retornoNucleo.revisao_marcada);
        // E1 (delta da sobra): o núcleo gravou — as confirmações foram usadas (o servidor guardou quem/quando); a próxima edição pergunta de novo.
        confirmadasRef.current.clear();
        // O núcleo gravou: as referências do "não salvo" avançam JÁ aqui (não esperam o onSuccess, que pode não rodar se um passo de
        // FORA falhar depois) — um retry/2º Salvar não regrava o mesmo BOM/CAD/grade como "editado".
        if (bom.gravar) {
          fichaRef.current.bomGravado(bom);
          // F3.4 — importado: a grade cor × tamanho gravou junto com o BOM ⇒ o enviado vira o baseline do rascunho da grade.
          if (bom.gradeExterna) gradeRevendaBaseRef.current = bom.gradeExterna.estadoJson;
        }
        if (gradeRevendaParaRpc) gradeRevendaBaseRef.current = JSON.stringify(gradeRevenda);
        if (bom.cad.gravar) fichaRef.current.cadGravado(bom.cad);
      } else {
        // Card novo: sem concorrência possível (linha ainda não existe) — insert direto, UMA vez só (F3.1).
        // L4 (fix round 1) — `garantirCardCriado`: o INSERT acontece UMA vez só; retry/2º clique pegam o id guardado (`criadoAgora=false`)
        // e NÃO rodam de novo os passos de "card recém-criado" (tecidos/insumos).
        // CAMPOS OBRIGATÓRIOS (Task 9, item B) — o marcador de criação do banco vale 10 minutos e só para quem criou o card: as portas têm de vir LOGO depois do INSERT, sem outra chamada ao servidor no meio. A única
        // leitura que ainda podia haver ali é a do % Loss padrão dos tecidos (`garantir`): resolve-se AQUI, antes do INSERT, e só quando este Salvar vai de fato inserir (retry/2º clique pegam o id guardado) e há tecido a gravar.
        const lossDosTecidos = !criadoIdRef.current && !ehOrigemComprada(d.origem) && d.tecidos_planejados.length > 0
          ? await lossParaOSalvar(lossSementeRef?.current, lossPadraoRef?.current?.garantir)
          : undefined;
        const criado = await garantirCardCriado(criadoIdRef, async () => {
          const { data: inserted, error } = await supabase.from("modelos").insert(payload).select("id").single();
          if (error) throw error;
          return inserted?.id ?? null;
        });
        savedId = criado.id;
        if (criado.criadoAgora && savedId) {
          // F3.2 / G-mockup R3 — o seletor "Tecidos" do Dialog grava o BOM como Tecido 1..N (só o artigo) logo após o INSERT REAL
          // (BOM vazio; salvar_modelo_bom não apaga nada). Card comprado (revenda/importado) nunca tem a seção "Tecidos" no Dialog
          // e não usa o BOM manufaturado (F3 #4) — gravar criaria um Tecido 1..N fantasma que a Ficha do comprado nunca mostra.
          // urg R2 T12 (P-306 B) — insumos do rascunho (pré-preenchidos com os padrão da loja): UMA chamada de `salvar_insumos_iniciais`.
          // M1/M2 (fix round 1): os passos são INDEPENDENTES — todos são tentados (um que falha não impede o seguinte nem a M.O. mais
          // abaixo); as falhas são juntadas em `falhasCriacao` e avisadas JUNTAS no fim (o card fica criado, nunca um 2º INSERT).
          const idCriado = savedId;
          falhasCriacao.push(
            ...(await executarPassosPosCriacao([
              ...(ehOrigemComprada(d.origem)
                ? []
                : [{ etapa: "tecidos" as const, run: () => gravarTecidosIniciaisComPadrao(idCriado, d.tecidos_planejados, async () => lossDosTecidos) }]),
              {
                etapa: "insumos" as const,
                run: () =>
                  gravarInsumosIniciaisDoCard({
                    modeloId: idCriado, origem: d.origem, linhas: insumosIniciaisRef?.current ?? [],
                    rpc: (nome, args) => supabase.rpc(nome as any, args as any),
                  }),
              },
              // Equipe (modelista/piloteiro…): só com permissão do Dev (sem ela o card nasce sem equipe, como os demais campos do Dev).
              ...(podeEditarDev && d.colaboradores.length > 0
                ? [{ etapa: "equipe" as const, run: () => gravarColaboradoresIniciais(idCriado, d.colaboradores) }]
                : []),
            ])),
          );
        }
        // Grade cor×tamanho: hoje inatingível na criação — o editor da grade só renderiza com `isEdit` (`PlanejamentoDetail`: `vis.grade_revenda`) e
        // `useGradeComprado` só liga a query que a semeia com `isEdit` (`on`), então `gradeRevendaDirty` nunca é true com `!isEdit`. Mantido para o
        // E4 (card nasce no Desenvolvimento), pela PORTA de criação (`salvar_grade_revenda_inicial`: não confere obrigatório com o marcador válido).
        // Linha nova = sem concorrência possível, `_rev_base: null` (bypass), igual ao resto do fluxo de criação acima.
        if (isRevenda && savedId && gradeRevendaDirty) {
          const { error: gradeErr } = await supabase.rpc("salvar_grade_revenda_inicial" as any, {
            _modelo_id: savedId,
            _grades: buildLinhasGradeRevenda(),
            _rev_base: null,
          });
          // Ajuste (set/2026): marca a etapa que falhou — o onError do card NOVO usa isto pra
          // avisar especificamente que a grade/tecido não foi salvo (o card em si já foi criado).
          if (gradeErr) falhasCriacao.push({ etapa: "grade", erro: gradeErr });
        }
      }
      // Card NOVO: M.O. por serviço logo depois do INSERT (fora da RPC do núcleo — ruling do plano: card novo continua como antes), pela PORTA de criação
      // `salvar_modelo_servico_mo_inicial` (Task 9, item B: de uso ÚNICO — `mo_inicial_ja_existe` se o card já tem M.O.; um 2º Salvar em `!isEdit` depois de
      // criar não existe: `onCreated` remonta o detalhe como o Sheet do card, com `isEdit`). Mesmas
      // condições do ramo existente; a falha entra na lista e segue (M1). Card EXISTENTE: a M.O. já foi no núcleo (`_mo`).
      if (!isEdit && podeEditarMO && (podeVerCustos || fichaRef.current.podeVerCustos) && savedId && !moLinhasEqual(moLinhasEnviadas, moBaseRef.current)) {
        const { error: moErr } = await supabase.rpc("salvar_modelo_servico_mo_inicial" as any, {
          _modelo_id: savedId,
          _linhas: moLinhasEnviadas.map((l) => moLinhaParaPayload(l, moBaseRef.current)),
        });
        // Ajuste (set/2026): marca a etapa que falhou (mão de obra) — o onError do card NOVO nomeia o passo.
        if (moErr) falhasCriacao.push({ etapa: "mo", erro: moErr });
      }
      // R9 — PEÇA TESTE: etapa NOVA, logo DEPOIS da M.O. (a troca de fornecedor pode ter sido gravada por ela — o servidor da Peça Teste é
      // compare-and-set idempotente) e DEPOIS do cabeçalho (a troca sobe o `modelos.rev`). NUNCA lança: P0409 é tratado dentro (relê, merge 3 vias,
      // re-tenta 1x; com conflito devolve `{ conflito }`) e qualquer erro vira `{ erro }` — o resto do card JÁ gravou.
      let etapaPT: EtapaPT = null;
      if (isEdit && savedId && capturaPT) etapaPT = { captura: capturaPT, resultado: await pecaTesteRef.current.salvar(capturaPT) };
      // FIX WAVE (B3-fix): card criado (ou editado pra) origem='revenda' sem produto
      // vinculado ganha o espelho AUTOMATICAMENTE — reusa exatamente a lógica do botão
      // manual `criarProdutoAcabado` abaixo (grupo via categorias_produto.grupo_id +
      // colecao_id/subcolecao/semana herdados do modelo). O botão manual continua existindo
      // pros modelos antigos sem produto (ex.: cards revenda de antes desta mudança).
      // Best-effort: qualquer erro aqui (inclusive a trava 1:1 `enforce_unique_fk` numa
      // corrida de save duplo) é capturado e NUNCA quebra o save do card — o "Modelo salvo"
      // já é verdade nesse ponto (header + MO já persistiram).
      // P-53 A (fix 1, m-1) — a auto-criação do espelho é a MESMA ação do botão manual "Criar produto
      // acabado" (ação de ciclo do Planejamento, gated por `perm.podeAcoesPlanejamento` na UI) — sem
      // `podeEditarPlanejamento` aqui, quem só edita o Dev criaria o espelho pelo save de um campo
      // do Dev (ex.: trocar a origem não é nem preciso; qualquer Salvar dispara este passo).
      let autoProduto: { criou: boolean; semColecao: boolean; tela?: string } | null = criouCadastroAntes
        ? { criou: true, semColecao: !d.colecao_id, ...(criouCadastroAntes.tela === "Produto Importado" ? { tela: "Produto Importado" } : {}) }
        : null;
      if (savedId && d.origem === "revenda" && paOn && podeEditarPlanejamento) {
        try {
          const { data: existente, error: existenteErr } = await supabase
            .from("produtos_acabados" as any)
            .select("id")
            .eq("modelo_id", savedId)
            .maybeSingle();
          // T7 M-1 (T18): leitura que falhou NUNCA vira "não existe" (criaria o 2º espelho). Lança → o catch abaixo mantém o save do card, avisa e NÃO cria.
          if (existenteErr) throw existenteErr;
          // F3.4 — R3 do G-plano F3.4 (invariante #13): nunca o 2º espelho. E2 (T6-f1d): confere o Produto Importado SEMPRE, com o módulo ligado ou não (módulo desligado: a RLS devolve vazio e o banco
          // recusa a criação depois — `criar_produto_no_card` cria e liga numa transação só, então nada fica sem card). Leitura com erro ⇒ lança (o catch abaixo mantém o save do card e NÃO cria).
          const outroImp = existente ? false : await outraFamiliaTemProduto("acabado", savedId);
          if (outroImp) toast.warning(TEXTO_CARD_JA_TEM_PRODUTO);
          if (!existente && !outroImp) {
            const cat = categorias.find((c) => c.id === d.categoria_principal_id);
            const grupoId = cat?.grupo_id ?? null;
            if (grupoId && d.categoria_principal_id) {
              // I-1 (correção 1 do Deploy E c): leitura com erro PARA (lança → o catch abaixo avisa e NÃO cria o produto com outra REF).
              const refDoCard = await lerRefDoCard(savedId);
              await criarProdutoNoCard("acabado", savedId, {
                nome: d.nome,
                ...(refDoCard ? { ref: refDoCard } : {}),
                grupo_id: grupoId,
                categoria_id: d.categoria_principal_id,
                subcategoria1_id: d.subcategoria1_id,
                subcategoria2_id: d.subcategoria2_id,
                colecao_id: d.colecao_id,
                subcolecao: d.subcolecao || null,
                semana: d.semana || null,
              });
              autoProduto = { criou: true, semColecao: !d.colecao_id };
            }
          }
        } catch (autoErr) {
          console.error("Auto-criação do produto acabado (revenda) falhou — save do card mantido:", autoErr);
          toast.warning(avisoDaAutoCriacaoDoProduto(autoErr, "Produto Acabado"));
        }
      }
      // F3.4 — decisão F3 #3 + D1 (ii): card criado (ou editado pra) origem='importado' sem produto vinculado ganha o espelho no
      // Produto Importado AUTOMATICAMENTE — mesma receita da revenda acima (`criar_produto_no_card`: o produto nasce já ligado ao card, com variantes e etapas
      // vazias; câmbio/etapas/variantes se completam na tela do Produto Importado). Best-effort: erro
      // aqui NUNCA quebra o save do card.
      // R3 do G-plano F3.4 (invariante #13): confere os DOIS espelhos NA HORA — leitura com erro ⇒ lança ⇒ o catch mantém o
      // save do card e NÃO cria; produto acabado vinculado (card que já foi revenda) ⇒ não cria o 2º espelho.
      // P-53 A (fix 1, m-1) — mesma trava da revenda acima: só quem edita o Planejamento cria o espelho.
      if (savedId && d.origem === "importado" && piOn && podeEditarPlanejamento) {
        try {
          const { data: existenteImp, error: existenteImpErr } = await supabase
            .from("produtos_importados" as any)
            .select("id")
            .eq("modelo_id", savedId)
            .maybeSingle();
          if (existenteImpErr) throw existenteImpErr;
          // Fix round 1 (I3) — premissa errada corrigida: `produtos_acabados` tem `modgate_sel` RESTRICTIVE (módulo
          // `produto_acabado`); sem `paOn`, este SELECT volta vazio SEM ERRO — `outroPa` daria `null` mesmo que exista
          // um Produto Acabado vinculado de verdade, e o código abaixo criaria o 2º espelho (violação da invariante
          // #13). Só lê (e só confia no resultado) com `paOn` ligado; sem ele, o espelho acabado é INDETERMINADO —
          // NÃO auto-cria o Produto Importado (falha fechada, mesmo espírito de `motivoTrocaOrigem`/`opcoesOrigem` em
          // `comprado.ts`) e avisa o usuário em PT (best-effort: nunca quebra o save do card, mesmo padrão do catch
          // abaixo — só que aqui a "falha" é decidida ANTES do try interno, não por uma exceção).
          let outroPa: unknown = null;
          if (paOn) {
            const { data, error: outroPaErr } = await supabase
              .from("produtos_acabados" as any)
              .select("id")
              .eq("modelo_id", savedId)
              .maybeSingle();
            if (outroPaErr) throw outroPaErr;
            outroPa = data;
          } else if (!existenteImp) {
            toast.warning("Não foi possível conferir o Produto Acabado deste card — o módulo Produto Acabado está desligado nesta loja. O Produto Importado não foi criado automaticamente; peça a um administrador para ligar o módulo ou crie manualmente depois de confirmar que não há duplicidade.");
          }
          // `&& paOn` é o guard REAL (não só decorativo): sem `paOn`, `outroPa` fica `null` só por construção
          // (nunca lido acima), então precisa da condição explícita para não criar no escuro.
          if (!existenteImp && !outroPa && paOn) {
            const catImp = categorias.find((c) => c.id === d.categoria_principal_id);
            const grupoImp = catImp?.grupo_id ?? null;
            if (grupoImp && d.categoria_principal_id && d.nome.trim()) {
              // I-1 (correção 1 do Deploy E c): idem — leitura com erro PARA e avisa, nunca segue com `ref` vazia.
              const refDoCardImp = await lerRefDoCard(savedId);
              await criarProdutoNoCard("importado", savedId, {
                nome: d.nome,
                ...(refDoCardImp ? { ref: refDoCardImp } : {}),
                grupo_id: grupoImp,
                categoria_id: d.categoria_principal_id,
                subcategoria1_id: d.subcategoria1_id,
                subcategoria2_id: d.subcategoria2_id,
                colecao_id: d.colecao_id,
                subcolecao: d.subcolecao || null,
                semana: d.semana || null,
              });
              autoProduto = { criou: true, semColecao: !d.colecao_id, tela: "Produto Importado" };
            }
          }
        } catch (autoErr) {
          console.error("Auto-criação do produto importado falhou — save do card mantido:", autoErr);
          toast.warning(avisoDaAutoCriacaoDoProduto(autoErr, "Produto Importado"));
        }
      }
      // PREÇO do card COMPRADO. Card EXISTENTE: o preço JÁ foi gravado junto do núcleo (`salvar_card_comprado_com_preco`, acima — Task 9B); aqui só se RELÊ o preço que o servidor deixou no importado
      // (o recompute pode devolver outro valor que o enviado; `precosServidorPosRpc` rebaseia o rascunho no `onSuccess`). Card NOVO (`!isEdit`) OU caminho de volta (`precoPeloCaminhoAntigo`: o banco recusou a função do preço
      // por falta do cadastro do produto e o núcleo salvou sem o `_preco`): o preço grava DEPOIS (da criação do card e da auto-criação do Produto, que acabaram de rodar), pelo passo separado das RPCs de hoje; erro lança
      // (o card já foi salvo; o `onError` nomeia o passo pelo `etapaFalha`).
      if (isEdit && !precoPeloCaminhoAntigo) {
        if (savedId && d.origem === "importado" && montagemPreco.preco) precosServidorPosRpc = await lerPrecosPosRpc(savedId);
      } else {
        const passoPreco = await gravarPrecoSeparado({
          savedId, d, piOn, podeEditarPreco, podeEditarAtacadoImportado, travaIntegracao, travaFechamento, precoBase: precoBaseCongelado, revendaCongelada,
        });
        precosServidorPosRpc = passoPreco.precosServidorPosRpc;
      }
      // `savedDraft` (bug-fix): devolve o MESMO `d` que foi de fato enviado ao servidor —
      // o `onSuccess` abaixo usa este (não o `draft` do closure do render que chamou
      // `save.mutate`) pra fixar `baseRef`/decidir invalidations, mesma razão do `d` acima.
      // Fix final (F3.1, item 2): passa por `normalizarDraftSalvo` — o payload real mandou
      // `ref` aparada e `descricao_produto` trim-ou-NULL (via `aplicarRegrasCamposDev`/
      // `textoOuNull` acima), mas `d` cru ainda guarda os valores DIGITADOS (com espaço).
      // Sem isto, `baseRef` (o "base" do próximo merge) divergia do que o banco de fato tem,
      // e o refetch seguinte via Realtime mostrava o eco do PRÓPRIO Salvar como conflito.
      // `savedId` (F3.1): id do card — usado no onSuccess pra disparar `onCreated` no card NOVO.
      // M1/M2 — card NOVO: se algum passo pós-INSERT falhou, avisa tudo junto agora (o `onError` mostra um toast que nomeia cada passo).
      if (falhasCriacao.length > 0) throw erroPosCriacao(falhasCriacao);
      return {
        // F3.6 (ruling R-b) — sem `podeEditarPreco` o payload OMITE `preco_anterior` (acima, `aplicarPrecoAnterior`);
        // o `savedDraft` tem que ecoar o valor CRU que já estava (não normalizar), senão o próximo merge acha
        // "alguém salvou agora".
        autoProduto, savedDraft: normalizarDraftSalvo(d, podeEditarPreco), savedId, etapasMarcadas,
        consumoOuAviamento: bom.gravar && (bom.flags.consumo || bom.flags.aviamentos),
        resolucaoTrava, precosServidorPosRpc, pecaTeste: etapaPT,
      };
    },
    onSuccess: async (result) => {
      // Campos obrigatórios (Task 9): um Salvar que deu certo apaga a recusa do anterior (o aviso fixo volta a ser a conta ao vivo).
      setRecusaObrig(null);
      setDicaCadastro(null);
      // R9 (Ruling 11) — Salvar da Peça Teste SOZINHA: onSuccess mínimo (não re-baseia o draft do card nem chama o `onSaved` do host).
      if (result && "somentePecaTeste" in result) {
        const etapa = result.pecaTeste;
        if (!etapa) { toast.info("Nenhuma alteração da Peça Teste para salvar."); return; }
        avisarPecaTeste(etapa, false);
        invalidarAposPecaTeste(qc, modeloId);
        return;
      }
      const etapasMarcadas = result?.etapasMarcadas ?? [];
      if (etapasMarcadas.length > 0) {
        const nomes = etapasMarcadas.map((k) => STAGE_LABEL[k] ?? k).join(", ");
        const corteMsg = fichaRef.current.etapas.corte && (fichaRef.current.etapas.baixa_total ?? 0) > 0 ? " O corte/baixa de estoque também foi afetado — reveja a Explosão." : "";
        toast.info(`Salvo. Etapas posteriores marcadas para verificação (#Erro): ${nomes}.${corteMsg}`);
      } else if (result?.consumoOuAviamento && fichaRef.current.etapas.corte) {
        toast.info("Salvo. A metragem/baixa do corte mudou — reveja a Explosão (reenvie se necessário).");
      } else {
        toast.success("Modelo salvo");
      }
      if (result?.autoProduto?.criou) {
        const tela = result.autoProduto.tela ?? "Produto Acabado";
        if (result.autoProduto.semColecao) {
          toast.success(`Produto criado no ${tela} — defina a coleção do modelo pra ele aparecer no canvas.`);
        } else {
          toast.success(`Produto criado no ${tela}.`);
        }
      }
      // Item 3 (bônus, refino ago/2026): QUALQUER save de um card revenda invalida o cache do
      // Produto Acabado — antes só cobria o auto-criar do espelho (acima); editar um campo que
      // o PA lê por embed (ex.: Linha → "Markup da linha (sugestão)" no card, ou preço
      // varejo/atacado) num produto JÁ vinculado não invalidava nada aqui. Na prática o
      // `ProdutoAcabadoSheet` já busca fresco a cada montagem (`["produtos-acabados", colecaoId]`
      // sem staleTime — default 0), mas isto fecha o buraco se o Sheet permanecer montado
      // durante o save (reabertura rápida) e mantém paridade com `invalidarVizinhos` do sentido
      // inverso (`ProdutoCard.tsx`, PA → Planejamento).
      // `savedDraft` = o rascunho REALMENTE enviado ao servidor (bug-fix acima) — usar o
      // `draft` do closure aqui reabriria a mesma janela (onSuccess roda depois de um
      // possível novo render durante o `await`, então `draft` já pode ter avançado de novo).
      const savedDraft = result?.savedDraft ?? draft;
      if (savedDraft.origem === "revenda") {
        qc.invalidateQueries({ predicate: (q) => typeof q.queryKey?.[0] === "string" && (q.queryKey[0] as string).startsWith("produtos-acabados") });
        qc.invalidateQueries({ queryKey: ["pa-produto-modelo", modeloId] });
        // C7 — o preço/markup da revenda agora grava no Salvar (antes: onBlur, que invalidava a lista do planejador). `["modelo"]` (todos
        // os saves, mais abaixo) e `produtos-acabados*` (acima) já cobrem os outros 2; falta a lista do Planejamento.
        qc.invalidateQueries({ queryKey: ["modelos-planejamento"] });
      }
      // F3.4 — o comprado lê o produto (vínculo, variantes) e a troca de Origem olha os tecidos e os DOIS espelhos (R3) do
      // servidor (`plan-origem-espelhos` tem `piOn` na key — prefixo).
      qc.invalidateQueries({ queryKey: ["plan-comprado-produto", modeloId] });
      qc.invalidateQueries({ queryKey: ["plan-origem-tem-tecidos", modeloId] });
      qc.invalidateQueries({ queryKey: ["plan-origem-espelhos", modeloId] });
      if (savedDraft.origem === "importado") {
        qc.invalidateQueries({ predicate: (q) => typeof q.queryKey?.[0] === "string"
          && ((q.queryKey[0] as string).startsWith("produtos-importados") || q.queryKey[0] === "produto-importado-contagem-por-colecao") });
        // Fix round 1 (M-5, review Task 22) — o mapa `["plan-importado-produtos", modeloIdsAll]` do card do Plan.
        // Produto (n2, criacao.planejamento.tsx) não é coberto pelo predicate acima (não começa com
        // "produtos-importados" nem é a key de contagem) e `modeloIdsAll` não muda quando a auto-criação do
        // Produto Importado acontece NESTE Sheet (este `onSuccess`) — sem isto, editar o preço no card logo após
        // trocar a origem pra "importado" (auto-criação neste MESMO save) caía em "Aguarde o produto importado
        // carregar…" até um refetch por foco/remonte. `invalidateQueries` casa por PREFIXO de queryKey por
        // padrão (TanStack Query) — `["plan-importado-produtos"]` sozinho já invalida
        // `["plan-importado-produtos", modeloIdsAll]` sem precisar saber o array. Mesmo destino de
        // `["plan-revenda-markups"]`, que a revenda invalida do PRÓPRIO mutation da tela (`criacao.planejamento.tsx`,
        // `salvarPrecoVarejoRevenda.onSuccess`) — aqui a invalidação tem que sair do Sheet (é ele quem AUTO-CRIA
        // o Produto Importado, não a mutation de preço do card).
        qc.invalidateQueries({ queryKey: ["plan-importado-produtos"] });
      }
      // Fix T10 I1 — o UPDATE do header manda `tecidos_planejados` DERIVADO do BOM quando `bom.gravar`
      // (aplicarColunasFicha), mas `savedDraft` (congelado ANTES do payload ser montado) ainda carrega o
      // valor de origem. Sem isto, `baseRef`/`resetDraftBaseline`/`tocadosAposSalvar` comparam com um
      // baseline desatualizado e o refetch de `["modelo"]` (já com a lista NOVA) soa como "alguém salvou
      // agora — 1 campo atualizado" contra o PRÓPRIO write.
      // Fix I2 (revisão Opus, rodada 1) — `savedDraft` passa por `normalizarDraftSalvo` (fusão com a F3.1
      // final: `ref.trim()`/`descricao_produto` trim-ou-NULL, ver acima), mas o rascunho VIVO segue CRU
      // ("  ABC  " digitado). Se `enviadoEfetivo` (baseline de "não salvo" + `tocadosAposSalvar`) nascesse
      // do normalizado, `ref`/`descricao_produto` ficariam PARA SEMPRE em `touchedRef` (o vivo nunca bate
      // com o normalizado) — "não salvo" aceso pra sempre e o guard de saída pedindo pra descartar. Ruling
      // do controlador (ver o brief da rodada 1): o baseline do "não salvo"/`tocadosAposSalvar` usa o
      // rascunho CRU enviado (`enviadoRef.current.draft`, o MESMO `d` que gerou o payload) — paridade com
      // a F3.1 final sozinha (que fazia `markClean()` + `touchedRef=new Set()`, sem qualquer normalização
      // no vivo). `baseRef.current` (a base do MERGE de colab, mais abaixo) CONTINUA usando `savedDraft`
      // normalizado — essa é a intenção original da F3.1: o merge não pode confundir o eco do PRÓPRIO
      // Salvar com "alguém mudou a REF" só porque o servidor devolveu ela aparada.
      // Fix round 1 (I1, F3.4) — `enviadoRef.current.bom` é `BomCapturado | null` (a captura PARCIAL, sem
      // `bom`, só existe ANTES do await de `lerGradeServidorComprado` — ver mutationFn); aqui em `onSuccess`
      // o `mutationFn` só chega a `return` DEPOIS de completar a captura com `bom` (linha ~268) — na prática
      // nunca é `null` neste ponto. `enviadoRef.current?.bom` no lugar de `enviadoRef.current!.bom` mantém o
      // guard explícito (união com o fix I2: a fonte do draft muda de `savedDraft` pra `draftCruEnviado`, o
      // guard do `bom` continua o mesmo).
      const draftCruEnviado = enviadoRef.current?.draft ?? savedDraft;
      let enviadoEfetivo = enviadoRef.current?.bom ? draftEnviadoEfetivo(draftCruEnviado, enviadoRef.current.bom) : draftCruEnviado;
      // Fix final M1 (2ª parte) — `proporcoes`/`custos_adicionais` fora do payload (ficha travada no
      // meio do caminho — `podeGravarColunasDev=false`, ver `aplicarColunasFicha`) NÃO podem virar
      // "enviado" no baseline: o servidor NUNCA os recebeu, mas `savedDraft`/`draftCruEnviado` ainda
      // carrega o valor editado localmente. `baseRef.current?.draft` (o "draft do servidor" ANTES deste
      // save, LIDO ANTES de ser sobrescrito abaixo) é a fonte de verdade a preservar. Usa
      // `podeGravarColunasDevNaCaptura` (não `fichaRef.current.podeGravarColunasDev` — o valor de AGORA,
      // que pode já ter mudado durante o `await`): o que decide se o payload levou os 2 campos é o valor
      // do INSTANTE da captura, síncrono, mesmo já usado por `retryBloqueadoPorEnvio` acima.
      if (baseRef.current && enviadoRef.current) {
        enviadoEfetivo = draftEnviadoComColunasDev(enviadoEfetivo, baseRef.current.draft, enviadoRef.current.podeGravarColunasDevNaCaptura, enviadoRef.current.podeGravarCustosAdicionaisNaCaptura);
      }
      // Fix round 3 (R-1/R-3/R-4, RULING original I-2) — `resolucaoTrava` já veio PRONTA do mutationFn (a
      // interseção do lock e do payload NO INSTANTE do save — R-4a; nada é recalculado aqui contra um lock
      // mais novo). `paraBaseDoMerge` (TODA coluna travada que estava no payload — R-1, incondicional) entra
      // direto no `enviadoEfetivo`/draft vivo e na base do merge, abaixo; `avisos` (só as EDITADAS nesta
      // sessão — R-3) é o que veste o toast "não foi salva" — uma coluna canonizada mas não tocada não gera
      // aviso nenhum (o valor está certo, só a FORMA canônica≠crua mudou, e isso é normal).
      const { paraBaseDoMerge, avisos } = result?.resolucaoTrava ?? { paraBaseDoMerge: {}, avisos: [] };
      const temColunasTravadasNoSave = Object.keys(paraBaseDoMerge).length > 0;
      if (temColunasTravadasNoSave) {
        enviadoEfetivo = { ...enviadoEfetivo, ...paraBaseDoMerge };
        // R-4(b) — só as chaves de `paraBaseDoMerge` entram no draft vivo (nunca o objeto inteiro por cima do
        // `dPrev`), o mesmo padrão que `tecidos_planejados` já usa umas linhas abaixo.
        draftLiveRef.current = { ...draftLiveRef.current, ...paraBaseDoMerge };
        setDraft((dPrev) => ({ ...dPrev, ...paraBaseDoMerge }));
      }
      if (avisos.length > 0) toast.warning(toastDescartadasPelaIntegracao(avisos));
      // Preço travado SÓ por fechamento e editado nesta sessão: aviso próprio ("foi fechado enquanto você editava").
      const avisosFechamento = result?.resolucaoTrava?.avisosFechamento ?? [];
      if (avisosFechamento.length > 0) toast.warning(toastDescartadasPorFechamento(avisosFechamento.map((a) => a.coluna)));
      // Fix round 1 (M-1, review Task 22) — `precosServidorPosRpc` (só não-null quando a RPC de preço fixo do
      // IMPORTADO rodou nesta captura, n1 no mutationFn): os valores REAIS que ficaram em `modelos.preco_venda`/
      // `preco_atacado` depois do recompute do servidor, lidos de volta na MESMA linha logo após a RPC. Entra
      // por cima de `enviadoEfetivo` ANTES do `resetDraftBaseline`/`tocadosAposSalvar` abaixo — essa é a
      // baseline REAL do "não salvo" (sem isto, limpar um preço que cai de volta pro markup deixaria o campo
      // "sujo" pra sempre, porque o servidor nunca bateria com o `null` enviado). Fix round 2 (N-1): se o valor
      // na tela ainda é o ENVIADO (ninguém digitou durante o save), o draft VIVO adota o valor do servidor ANTES
      // de `tocadosAposSalvar` (P-91 A: apagar = volta ao cálculo); se digitaram no meio, o valor digitado fica marcado.
      if (result?.precosServidorPosRpc) {
        enviadoEfetivo = { ...enviadoEfetivo, ...result.precosServidorPosRpc };
      }
      // Fix round 2 (N-1, task-22-rereview.md) — RULING (regra do dono P-91 A: limpar o preço do importado
      // significa "volta a calcular", não "fica em branco pra sempre"). O round 1 corrigiu a BASE do merge
      // (acima) mas deixava o CARD permanentemente sujo quando o servidor recalcula um valor diferente do que
      // foi enviado (limpar → cai pro markup): `tocadosAposSalvar` (abaixo) compara o draft VIVO (ainda com o
      // `null` digitado) contra `enviadoEfetivo` (agora 200, o real) e ficam DIFERENTES, então a coluna nunca
      // sai de `touched` — o selo "não salvo" trava pra sempre e o PRÓXIMO Salvar reenvia o `null` de novo
      // (loop de "limpar" infinito; risco extra: sobrescreve o preço fixo de outra pessoa se ela mexeu nesse
      // meio-tempo — mesma classe de stale overwrite que M-2 fechou).
      // FIX: decide a adoção contra o que foi de fato ENVIADO (`draftCruEnviado`, o `d` cru deste save), não
      // contra o valor do servidor. Se o draft VIVO ainda é IGUAL ao que foi enviado (ninguém digitou nada
      // durante o `await` da RPC/read-back), não houve edição nova — adota o valor REAL do servidor no draft
      // vivo ANTES de `tocadosAposSalvar` rodar, então a chave nunca entra em `touched` e o card fecha "limpo"
      // (sem selo, sem RPC no próximo Salvar). Se o usuário DIGITOU algo novo nesse meio-tempo (vivo ≠
      // enviado), a edição em voo tem prioridade — não mexe, `tocadosAposSalvar` mantém tocado normalmente
      // (mesma prioridade que todo o resto do arquivo já dá a edições em voo, ex. `tecidos_planejados`).
      // `precoOuNull` (não `!==` cru) porque `0` e `null` são equivalentes aqui (campo "vazio" pro usuário).
      if (result?.precosServidorPosRpc) {
        const precoOuNull = (v: unknown) => (numOr0(v) > 0 ? numOr0(v) : null);
        const adocaoPrecoServidor: Record<string, unknown> = {};
        for (const k of ["preco_venda", "preco_atacado"] as const) {
          if (precoOuNull((draftLiveRef.current as any)[k]) === precoOuNull((draftCruEnviado as any)[k])) {
            adocaoPrecoServidor[k] = (enviadoEfetivo as any)[k];
          }
        }
        if (Object.keys(adocaoPrecoServidor).length > 0) {
          draftLiveRef.current = { ...draftLiveRef.current, ...adocaoPrecoServidor };
          setDraft((dPrev) => ({ ...dPrev, ...adocaoPrecoServidor }));
        }
      }
      // F3.2 — FIX do save-em-voo (receita 2419d0f): base e baseline do "não salvo" = o que FOI ENVIADO
      // (`enviadoEfetivo` — o `d` CRU congelado no mutationFn, com `tecidos_planejados` corrigido pelo fix
      // I1 acima); campo editado durante o voo SEGUE tocado e o selo segue aceso até o próximo Salvar (o
      // eco do meu UPDATE não reverte nem vira conflito comigo mesmo). Mesmo tick síncrono do
      // `ficha.aposSalvar` abaixo — sem `await` entre o rebase do draft e o rebase do BOM (nota do
      // controlador, revisão T7).
      resetDraftBaseline(enviadoEfetivo);
      touchedRef.current = tocadosAposSalvar({ touched: touchedRef.current, live: draftLiveRef.current, enviado: enviadoEfetivo });
      // Equipe por linha: o que foi ENVIADO deixa de ser tocado; segue tocada só a linha mexida DEPOIS do envio (em voo).
      touchedEquipeRef.current = idsEquipeAposSalvar({
        touchedIds: touchedEquipeRef.current, live: draftLiveRef.current.colaboradores, enviado: enviadoEfetivo.colaboradores,
      });
      // Colab: o que acabei de salvar já É o "base" atual — evita que o eco do Realtime (meu
      // próprio UPDATE) apareça como "alguém atualizou N campos" no banner. O rev real
      // (bumpado no servidor) chega no próximo refetch — o merge effect processa em silêncio
      // (base≈fresh, sem conflitos) e avança `revRef`. Fix I2 — AQUI (só aqui) usa `savedDraft`
      // NORMALIZADO (não `enviadoEfetivo`/cru): é a intenção original da F3.1 final — o merge compara
      // contra o que o BANCO de fato guarda (ref aparada, descrição trim-ou-NULL), senão o refetch
      // seguinte via Realtime mostraria o eco do PRÓPRIO Salvar como "alguém salvou agora" nesses 2
      // campos. `tecidos_planejados`/colunas do Dev do `enviadoEfetivo` entram por cima (mesma correção
      // dos fixes acima), já que `savedDraft` sozinho não passa por elas.
      // Fix round 3 (R-1) — `paraBaseDoMerge` entra por cima INCONDICIONALMENTE (não só quando `avisos` tem
      // algo — R-1 é sobre TODA coluna travada no payload, editada ou não): `savedDraft` é o `d` CRU
      // normalizado (ainda carrega a forma canônica calculada por `normalizarDraftSalvo`, nunca gravada
      // quando a coluna está travada); a base do merge tem que refletir o valor REAL do banco, senão o
      // próximo refetch (mesmo sem NENHUMA edição do usuário) acusaria "alguém mudou" nesse campo — o
      // residual do I-2 que a revisão chamou de Failure B.
      const baseDoMerge: Draft = {
        ...savedDraft,
        tecidos_planejados: enviadoEfetivo.tecidos_planejados,
        proporcoes: enviadoEfetivo.proporcoes,
        custos_adicionais: enviadoEfetivo.custos_adicionais,
        // Fix round 1 (M-1) — mesma razão de `tecidos_planejados` acima: `savedDraft.preco_venda`/`preco_atacado`
        // são o valor ENVIADO (`d`), não o que o servidor de fato guardou após o recompute do importado — a base
        // do merge tem que ser o real, senão o próximo refetch (mesmo sem edição nova) acusaria "alguém mudou".
        ...(result?.precosServidorPosRpc ?? {}),
        ...paraBaseDoMerge,
      };
      baseRef.current = { draft: baseDoMerge };
      // Fix T10 I1 — o draft VIVO também adota a lista derivada do BOM, SEM marcar como tocado: senão o
      // campo "Tecido Planejado" na tela mostraria o valor VELHO enquanto o baseline (acima) já é o novo,
      // o que acenderia o selo "não salvo" sozinho logo após o Salvar. Só quando o usuário NÃO editou a
      // lista em voo (`touchedRef` já recalculado por `tocadosAposSalvar` acima) — edição em voo tem
      // prioridade e seria sobrescrita se adotássemos incondicionalmente.
      if (enviadoEfetivo.tecidos_planejados !== savedDraft.tecidos_planejados && !touchedRef.current.has("tecidos_planejados")) {
        setDraft((d) => (d.tecidos_planejados === enviadoEfetivo.tecidos_planejados ? d : { ...d, tecidos_planejados: enviadoEfetivo.tecidos_planejados }));
        draftLiveRef.current = { ...draftLiveRef.current, tecidos_planejados: enviadoEfetivo.tecidos_planejados };
      }
      // Fix round 2 (N-1) — o bloco que existia aqui (adoção do preço servidor DEPOIS de `tocadosAposSalvar`,
      // só quando o campo já não estava mais touched) ficou REDUNDANTE: a adoção agora acontece ANTES de
      // `tocadosAposSalvar` (bloco acima, decidido contra `draftCruEnviado`) — quando não houve edição em voo,
      // a chave já nem chega a entrar em `touched`. Removido para não duplicar a lógica com 2 critérios
      // ligeiramente diferentes (o velho comparava contra `savedDraft`, o novo contra `draftCruEnviado`).
      if (enviadoRef.current?.bom) {
        const { edicoesPerdidas } = fichaRef.current.aposSalvar({ bomEnviado: enviadoRef.current.bom });
        // Fix pós-T9 (item 1) — a ficha (Tecidos/Aviamentos/Insumos/Grade/CAD) estava tocada mas este Salvar não
        // gravou nem o BOM nem o CAD (a permissão/carga caiu no meio do caminho): o "não salvo" segue aceso
        // (useFichaTecnica.aposSalvar já NÃO limpou), mas sem este aviso o usuário só veria "Modelo salvo" e
        // achar que tudo foi. `toast.warning` (mesmo padrão dos avisos "#Erro"/conflito deste arquivo).
        if (edicoesPerdidas) {
          toast.warning("As alterações da Ficha (Tecidos/Aviamentos/Insumos/Grade/CAD) NÃO foram salvas — a ficha está travada ou o CAD não carregou. Recarregue o card e tente de novo.");
        }
      }
      conflitosRef.current = [];
      setConflitos([]);
      setUltimoMerge(null);
      // R9 — Peça Teste: re-baseia SÓ quando gravou (conflito/erro deixam a seção suja, com o aviso); o resto do card já está salvo.
      if (result?.pecaTeste) {
        avisarPecaTeste(result.pecaTeste, true);
        invalidarAposPecaTeste(qc, modeloId);
      }
      // MO por serviço: o que acabei de persistir vira o novo baseline (limpa o indicador de
      // "não salvo" das linhas de MO). F3.2 — usa o ENVIADO (mesma razão do draft acima: uma edição em
      // voo durante o save não pode ser confundida com o que já foi persistido).
      setMoLinhasBase(enviadoRef.current?.moLinhas ?? moLinhasRef.current);
      qc.invalidateQueries({ queryKey: ["modelo"] });
      // Ficha Técnica (PrintFicha montado depois do 1º clique, antes ou depois da Explosão): o cabeçalho (nome, REF, coleção, linha, categoria, fotos,
      // equipe) e a grade são do que está SALVO — o Salvar que não toca o BOM também os muda (as demais leituras `ft-*` se invalidam abaixo, quando o
      // BOM/CAD grava). Barato: sem a ficha montada não há observador e isto só marca a leitura como velha.
      qc.invalidateQueries({ queryKey: ["ft-modelo", modeloId] });
      qc.invalidateQueries({ queryKey: ["ft-grades", modeloId] });
      qc.invalidateQueries({ queryKey: ["modelo-tecidos"] });
      qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
      qc.invalidateQueries({ queryKey: ["mo-resumo", modeloId] });
      qc.invalidateQueries({ queryKey: ["mo-resumo-list"] });
      qc.invalidateQueries({ queryKey: ["plan-custo-unit", modeloId] });
      // Cross-invalidation (bidirecionalidade c/ o Desenvolvimento, spec 2026-08-11): sem
      // isto o Dev não ficava sabendo de edições de MO salvas aqui sem refetch manual.
      qc.invalidateQueries({ queryKey: ["modelo-mo-resumo"] });
      // Identidade/classificação (Nome, taxonomia, coleção, linha, datas) é a MESMA ficha
      // `modelos` editada no Dev (seção "1. Geral") — o Dev já invalida `modelos-planejamento`
      // no seu save (reflexo Dev→Plan.); este espelha o sentido Plan.→Dev pra o card do kanban
      // do Desenvolvimento refletir sem refetch manual (§K, decisão do dono ago/2026).
      qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
      qc.invalidateQueries({ queryKey: ["plan-grade-total"] });
      qc.invalidateQueries({ queryKey: ["modelo-grades-revenda", modeloId] });
      // F3.1: o save muda as condições do kanban (datas/pilotos/anexos…) — refresca o gate da REF com a chave
      // ligada e a dica do "Mover para…".
      qc.invalidateQueries({ queryKey: ["plan-kanban-cond", modeloId] });
      // F3.1: a "Composição" das Observações lê `modelo_tecidos`, que o Salvar grava.
      qc.invalidateQueries({ queryKey: ["modelo-composicao", modeloId] });
      // F3.2 — o BOM é o MESMO do Desenvolvimento: refresca o Sheet do Dev (mesma aba) e quem lê o BOM.
      qc.invalidateQueries({ queryKey: ["modelo-detail", modeloId] });
      // F3.3 — o CAD gravado: Explosão, Ficha Técnica, Sheet do Dev e o CQ/Lançar deste card relêem.
      // Fix round 1 (I1) — `?.bom?.` (optional chaining duplo): `bom` é `BomCapturado | null` no tipo agora,
      // embora em `onSuccess` sempre esteja preenchido (mesma nota da linha ~647).
      if (enviadoRef.current?.bom?.cad.gravar) invalidarAposGravarCad(qc, modeloId);
      if (enviadoRef.current?.bom?.gravar) {
        for (const k of ["modelo-tecidos-consumo", "modelo-tecido-oc-links", "modelo-aviamentos", "modelo-etiquetas", "modelo-grades", "modelo-condicoes-kanban", "etapas-afetadas"])
          qc.invalidateQueries({ queryKey: [k, modeloId] });
        for (const k of ["estoque-tecidos", "estoque-tecido-por-artigo", "producao-terc-list", "producao-cq-list", "dir-list"])
          qc.invalidateQueries({ queryKey: [k] });
        qc.invalidateQueries({ predicate: (q) => typeof q.queryKey?.[0] === "string" && (q.queryKey[0] as string).startsWith("ft-") });
      }
      // Salvar MANTÉM o Sheet aberto (decisão do dono set/2026 — antes fechava): `onSaved()`
      // atualiza os cards do container por baixo; o card fica aberto pra continuar conferindo
      // (ex.: o preço/custo recalculado). `resetDraftBaseline` + `setMoLinhasBase` acima já apagaram o
      // selo "não salvo". Fechar é só pelo Voltar (`requestClose`). Não chamar `onClose()` aqui.
      // SKU em prévia (spec 2026-09-25-sku-previa-regerar §4.2.5): AGUARDADO — o aoSalvar grava os SKUs "a gravar" DEPOIS do modelo.
      await onSaved();
      // F3.1 — card NOVO: vira o Sheet do id criado (o `PlanejamentoDetail` remonta com a key nova).
      if (!isEdit && result?.savedId) onCreated?.(result.savedId);
    },
    onError: async (e: any) => {
      // Fix round 1 (m2/M-1 das revisões) — 42501 `integracao_travado:` significa que o estado local de
      // `["integracao-estado", tenantId]` estava desatualizado (stale até 30s, ou o produto foi marcado DEPOIS
      // que esta tela abriu — refetchOnMount cobre a abertura, não o meio da sessão): invalida a query pra o
      // PRÓXIMO clique em Salvar já vir com a trava certa e omitir a coluna, em vez de repetir o mesmo 42501.
      // m1 (final-review) — virou o helper compartilhado `invalidarEstadoSeTravado` (trava.ts), reusado por
      // PA/PI/Plan.Produto (o code-review achou 3 telas sem este guard).
      invalidarEstadoSeTravado(qc, e);
      // Correção 2 do Deploy E: o cadastro nasceu neste Salvar (o `rev` e a REF do card mudaram no banco) e o Salvar não passou: o card se relê para o próximo Salvar sair pelo caminho com cadastro.
      if (dicaCadastroRef.current?.criou) void qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
      // CAMPOS OBRIGATÓRIOS (Deploy E, Task 9) — recusa por campo obrigatório vazio: a da PRÉVIA (`FaltamObrigatoriosError`, nada foi ao servidor) ou a do BANCO (P0001 `obrigatorios_faltando:`). Aviso fixo com a
      // lista + um toast; SEM merge/retry de conflito (não é conflito: o rascunho fica intacto) e SEM o toast genérico. Vem ANTES de todo outro caminho. O card novo já inserido (falha numa porta de criação
      // fora da janela do marcador) segue o ramo logo abaixo, que traduz o erro por `mensagemErro`.
      // A do BANCO só conta quando veio do NÚCLEO (`etapaFalha === "nucleo"`, nada foi gravado): um P0001 de um passo de FORA do núcleo (que roda depois dele) não diz "Para salvar…" de um card que já salvou.
      const faltasObrig = e instanceof FaltamObrigatoriosError || e?.etapaFalha === "nucleo" ? faltasDoSalvarParaAviso(e, modeloId) : null;
      if (faltasObrig !== null) {
        setRecusaObrig(faltasObrig);
        // a dica do cadastro (escolher a Categoria / o cadastro foi criado): a de "escolher a Categoria" só quando a falta é o Preço
        const dicaCad = dicaCadastroRef.current && (!dicaCadastroRef.current.soComPreco || faltaPreco(faltasObrig)) ? dicaCadastroRef.current.texto : null;
        setDicaCadastro(dicaCad);
        toast.error(dicaCad ? `${textoParaSalvar(faltasObrig)} ${dicaCad}` : textoParaSalvar(faltasObrig));
        // Recusa do banco = o servidor foi acionado: um BOM alheio que chegou em voo pode ter deixado o cache velho (mesma razão do ramo genérico abaixo). A da prévia não saiu daqui.
        if (!(e instanceof FaltamObrigatoriosError)) fichaRef.current.invalidarBom();
        return;
      }
      // F3.1 — card NOVO já INSERIDO que falhou numa gravação seguinte (tecidos/grade/MO): mostra o erro, atualiza
      // a lista e abre o Sheet do card criado — o usuário confere e salva de lá (UPDATE). Nunca um 2º INSERT.
      if (!isEdit && criadoIdRef.current) {
        // Ajuste (set/2026): mensagem específica por etapa quando dá pra identificar (marcada em
        // `e.etapaFalha` no mutationFn acima) — a mão de obra digitada some na remontagem do Sheet
        // (o MaoObraEditor reseta com o baseline do servidor), então o aviso precisa dizer isso.
        const idCriado = criadoIdRef.current;
        // M1/M2 (fix round 1) — os passos pós-INSERT (tecidos/insumos/grade/M.O.) são independentes: o `mutationFn` tentou TODOS e juntou
        // as falhas em `e.falhasCriacao`; UM toast nomeia cada passo que falhou (e o motivo, quando há mais de um). Textos de uma etapa só
        // em `textoFalhasPosCriacao` (src/lib/criacao-card-passos.ts) — tecidos: ao reabrir o Sheet, a carga (useFichaBom) vê o BOM vazio e
        // pré-preenche Tecido 1..N a partir de `tecidos_planejados` (item E, `prefillPendenteRef`); sem `podeEditarDev` o "salve de novo"
        // não seria cumprível (decisão F3 #8), então o texto muda (round 4, item 8).
        const falhasPos = falhasDoErro(e);
        if (falhasPos.length > 0) {
          toast.error(textoFalhasPosCriacao(falhasPos, { podeEditarDev, motivo: (x) => mensagemErro(x, "erro desconhecido") }));
        } else {
          toast.error(`O card foi criado, mas algo não foi salvo: ${mensagemErro(e, "erro desconhecido")}`);
        }
        // Mesmas invalidações do onSuccess (o card existe no servidor desde o INSERT — sem isto a
        // lista do Planejamento e o orçamento do OTB ficavam com o card fantasma até um refetch manual).
        qc.invalidateQueries({ queryKey: ["modelo"] });
        qc.invalidateQueries({ queryKey: ["modelo-tecidos"] });
        qc.invalidateQueries({ queryKey: ["otb-orcamento"] });
        qc.invalidateQueries({ queryKey: ["mo-resumo", idCriado] });
        qc.invalidateQueries({ queryKey: ["mo-resumo-list"] });
        qc.invalidateQueries({ queryKey: ["plan-custo-unit", idCriado] });
        qc.invalidateQueries({ queryKey: ["modelo-mo-resumo"] });
        qc.invalidateQueries({ queryKey: ["modelos-desenvolvimento"] });
        qc.invalidateQueries({ queryKey: ["plan-grade-total"] });
        qc.invalidateQueries({ queryKey: ["modelo-grades-revenda", idCriado] });
        qc.invalidateQueries({ queryKey: ["plan-kanban-cond", idCriado] });
        qc.invalidateQueries({ queryKey: ["modelo-composicao", idCriado] });
        onSaved();
        onCreated?.(idCriado);
        return;
      }
      // Salvar único (Task 3): a trava otimista agora é UMA, a do card (`conflito_versao: card`) — a grade da revenda não tem mais o
      // `_rev_base` próprio que a marcava como `gradeConflict`. Para NÃO regravar uma grade PARADA por cima da que outra pessoa salvou
      // (o retry do header só mescla campos escalares e nunca soube de `gradeRevenda`), num P0409 com a grade da revenda editada
      // relê-se a grade do servidor: se difere da base com que a tela abriu, é conflito de GRADE (recarga, abaixo); se igual, segue o
      // merge/retry normal. Falha na releitura = conservador (trata como conflito de grade: recarrega, nada se perde).
      if (e?.code === "P0409" && !e?.gradeConflict && isRevenda && gradeRevendaDirty && modeloId) {
        try {
          await qc.refetchQueries({ queryKey: ["modelo-grades-revenda", modeloId] });
          const g = qc.getQueryData<{ variante_numero: number; grades: Record<string, number> | null }[]>(["modelo-grades-revenda", modeloId]);
          if (!g) e.gradeConflict = true;
          else {
            const doServidor: Record<number, Record<string, number>> = {};
            for (const r of g) doServidor[r.variante_numero] = { ...(r.grades ?? {}) };
            if (JSON.stringify(doServidor) !== gradeRevendaBaseRef.current) e.gradeConflict = true;
          }
        } catch {
          e.gradeConflict = true;
        }
      }
      // Grade cor×tamanho (revenda, fast-follow): conflito tratado por RECARGA, NÃO por merge
      // — refaz o fetch da grade e deixa o usuário reaplicar (política "conflito → recarrega",
      // limitação consciente; ver comentário no `mutationFn`). Fica ANTES do branch de P0409
      // do header abaixo (que este marcador `gradeConflict` desvia) — não entra no
      // merge/retry dele, que não sabe nada de `gradeRevenda`.
      if (e?.code === "P0409" && e?.gradeConflict) {
        await qc.refetchQueries({ queryKey: ["modelo-grades-revenda", modeloId] });
        const freshGrade = qc.getQueryData<{ variante_numero: number; grades: Record<string, number> | null; grade_total: number }[]>(["modelo-grades-revenda", modeloId]) ?? [];
        const seeded: Record<number, Record<string, number>> = {};
        for (const r of freshGrade) seeded[r.variante_numero] = { ...(r.grades ?? {}) };
        setGradeRevenda(seeded);
        gradeRevendaBaseRef.current = JSON.stringify(seeded);
        // Resincroniza o rev PRÓPRIO da grade — sem isto o PRÓXIMO Salvar compararia com um
        // `_rev_base` velho e cairia em P0409 de novo, mesmo já com os dados certos na tela.
        // Não mexe em `revRef`/draft — o merge effect existente (useEffect de `[modeloData]`)
        // resolve isso sozinho a partir deste mesmo refetch.
        await qc.refetchQueries({ queryKey: ["modelo", modeloId] });
        const freshModelo = qc.getQueryData<any>(["modelo", modeloId]);
        gradeRevendaRevRef.current = freshModelo?.rev ?? null;
        toast.error(mensagemErro(e, "Erro ao salvar"));
        return;
      }
      // Colab (Task 2, mesma armadilha documentada no piloto/Desenvolvimento): ler o cache
      // DIRETO (getQueryData) + refs-espelho DENTRO do onError — NUNCA delegar ao useEffect
      // (só roda no próximo passive-effect commit; o retry leria `revRef.current` VELHO e
      // cairia em P0409 de novo). `draftLiveRef` (não o `draft` da closure) garante que
      // nenhuma tecla digitada durante o `await` (campos não ficam disabled) se perca.
      if (e?.code === "P0409" && !retryRef.current) {
        retryRef.current = true;
        savingRef.current = true;
        // F3.2 / R5 — BOM tocado: só é conflito de SEÇÃO se o BOM do SERVIDOR mudou de verdade (o P0409 pode ter vindo de
        // uma ação MINHA que só subiu o `rev` — Mover para…, Ordem de Criação, Lançar, aprovar MO). Confere ANTES do
        // refetch do modelo: o trecho abaixo (merge + avanço de base/rev) continua síncrono, como antes.
        // Item E (fix round 3, (a)) — antes só conferia com `colecoesTouchadasRef` (BOM tocado pelo usuário).
        // Cenário do bug: B salva o BOM completo pelo Dev; A tem PREFILL pendente (BOM do servidor chegou
        // vazio na carga de A, pré-preencheu Tecido 1..N sem marcar tocado) e salva o preço antes do eco
        // chegar; dá P0409. `colecoesTouchadasRef=false` ⇒ `bomConflito` ficava sempre `false` ⇒ o retry
        // gravava o esqueleto Tecido 1..N por cima do BOM que B acabou de completar. `bomPendenteDeGravar()`
        // soma o prefill à condição de conferir (mesma fonte usada por `capturar().gravar`).
        // Fix round 1 (I2) — mesma soma do guard acima (`barradoPorGradeComprado`, início do `mutationFn`): `gradeCompradoPeloBom && gradeRevendaDirty`
        // também faz ESTE Salvar gravar o BOM (a grade do importado, sem nenhum outro campo do BOM tocado). Este
        // ramo só é alcançado quando o P0409 NÃO era de `gradeConflict` (esse já retornou antes, acima) — ou
        // seja, o rev mudou por OUTRO motivo (campo escalar do draft, MO, etc.); se a grade do importado estava
        // pendente de gravar, o retry vai tentar regravá-la junto do BOM e precisa saber se o BOM do servidor
        // mudou de verdade antes de decidir se é conflito de SEÇÃO.
        const bomConflito = (fichaRef.current.bomPendenteDeGravar() || (gradeCompradoPeloBom && gradeRevendaDirty))
          ? await fichaRef.current.bomMudouNoServidor() : false;
        await qc.refetchQueries({ queryKey: ["modelo", modeloId] });
        const fresh = qc.getQueryData<any>(["modelo", modeloId]);
        if (fresh) {
          // Item C (fix round 3, (b)) — outra pessoa enviou o card à Explosão (`enviado_cad=true`) NO MEIO
          // deste Salvar: o retry automático abaixo ainda leria `podeEditar`/`podeGravarColunasDev` do
          // MOMENTO da captura (antes do envio) — `_salvar_modelo_bom_core` não tem guarda própria no servidor,
          // então gravaria o BOM/colunas do Dev num card já enviado. Bloqueia ANTES de decidir `podeRetentar`,
          // e SÓ quando esta captura IA gravar algo do Dev (`bom.gravar || podeGravarColunasDev || campos
          // simples do Dev no payload` — fix round 4, item 10) — senão o payload já saiu sem nada do Dev e o
          // retry é seguro (não é este bug).
          // Fix round 1 (I1) — os fallbacks NÃO são todos `?? false`: com a captura dos 3 campos síncronos
          // agora ANTES do `await lerGradeServidorComprado` (fix round 1 acima), `enviadoRef.current` só fica
          // `null`/incompleto quando o P0409 que trouxe a execução até AQUI veio dessa leitura da grade — o
          // ÚNICO ponto, antes da captura síncrona, que lança um erro com `code === "P0409"` (os guards do
          // INÍCIO do mutationFn — conflito de seção, `verificandoBomRef`, `barradoPorBom`/
          // `barradoPorGradeComprado` — lançam `new Error(...)` PLANO, sem `code`, então nunca chegam a este
          // ramo `e?.code === "P0409"`). Nesse "não sei" o `onError` precisa ser CONSERVADOR, e
          // conservador tem sentido DIFERENTE por campo:
          //  • `enviadoCadNaCaptura` — conservador = `false` ("eu não sabia que já tinha sido enviado"), porque
          //    é isso que faz `passouAEnviado` poder ficar `true` (bloquear) quando `fresh.enviado_cad` é `true`.
          //  • `gravaBom`/`podeGravarColunasDev`/`temCamposDevNoPayload` — conservador = `true` ("assuma que
          //    esta captura IA gravar algo do Dev"), porque é isso que faz `iaGravarDoDev` (um OR dos três)
          //    ficar `true` e permitir o bloqueio. Usar `?? false` aqui (como antes) fazia o "não sei" LIBERAR
          //    o retry — o oposto de conservador.
          const bloqueadoPorEnvio = retryBloqueadoPorEnvio(fresh, {
            enviadoCadNaCaptura: enviadoRef.current?.enviadoCadNaCaptura ?? false,
            gravaBom: enviadoRef.current?.bom?.gravar ?? true,
            podeGravarColunasDev: enviadoRef.current?.podeGravarColunasDevNaCaptura ?? true,
            temCamposDevNoPayload: enviadoRef.current?.temCamposDevNoPayloadNaCaptura ?? true,
          });
          if (bloqueadoPorEnvio) {
            savingRef.current = false;
            retryRef.current = false;
            // Item C (fix round 3, (c)) — toast honesto: NADA foi salvo (nem o retry, nem a 1ª tentativa
            // deste ciclo — o UPDATE do header já tinha falhado com P0409 antes de chegar aqui).
            toast.error("Este card foi enviado à Explosão por outra pessoa enquanto você salvava — nada foi salvo. Os campos do Desenvolvimento agora estão travados; confira o card e salve de novo o que for do Planejamento.");
            qc.invalidateQueries({ queryKey: ["modelo", modeloId] });
            fichaRef.current.invalidarBom();
            return;
          }
          const freshDraft = draftFromModeloRow(fresh);
          // Equipe: o servidor recria as linhas a cada Salvar (ids novos) — o `fresh` volta a casar com a base por conteúdo/posição
          // (`alinharIdsEquipe` = `reconciliarIdsEquipe` + inserção/remoção no meio) ANTES do merge por linha (`mergeLinhas`).
          freshDraft.colaboradores = alinharIdsEquipe(freshDraft.colaboradores, baseRef.current?.draft.colaboradores);
          const liveDraft = draftLiveRef.current;
          const base = baseRef.current ?? { draft: freshDraft };
          const r = prepararRetryP0409({ base: base.draft, live: liveDraft, fresh: freshDraft, touched: touchedRef.current, touchedIdsEquipe: touchedEquipeRef.current, bomConflito });
          setDraft(r.proximoDraft);
          // F3.2 — FIX: espelho SÍNCRONO antes do retry (o save.mutate abaixo roda ANTES do re-render e o
          // mutationFn lê draftLiveRef). Sem isto o retry reenviava o draft velho da closure.
          draftLiveRef.current = r.proximoDraft;
          conflitosRef.current = r.conflitos;
          setConflitos(r.conflitos);
          setUltimoMerge({ atualizados: r.atualizados, conflitos: r.conflitos });
          // BOM tocado E o BOM do servidor mudou ⇒ conflito de SEÇÃO (Dev :2306-2307); o retry não acontece. BOM tocado
          // com o do servidor IGUAL ⇒ retry normal (grava o BOM).
          if (bomConflito) fichaRef.current.setConflitoBom(true);
          // Avança base/rev AQUI — o merge effect (dispara em seguida pelo mesmo refetch) vai
          // ver base===fresh e virar no-op: nada é reaplicado em dobro.
          // Linha da equipe em conflito NÃO avança a base (o próximo merge recalcula o conflito com o valor mais novo).
          baseRef.current = { draft: { ...freshDraft, colaboradores: baseSemAvancarEmConflito(base.draft.colaboradores ?? [], freshDraft.colaboradores ?? [], r.conflitos) } };
          revRef.current = (fresh as any).rev ?? null;
          setEnviada(!!(fresh as any).ordem_criacao_enviada);
          setLancado(!!(fresh as any).lancado);
          if (r.podeRetentar) {
            save.mutate(undefined, { onSettled: () => { savingRef.current = false; retryRef.current = false; } });
            return;
          }
          // Item H (T11, m2) — SEM retry (conflito de campo escalar do draft, não do BOM): o `rev` já avançou
          // aqui, mas o BOM local pode ter ficado desatualizado frente ao servidor. Sem invalidar, um Salvar
          // seguinte com o BOM ainda tocado sobrescreveria um BOM alheio sem passar pela conferência R5 (que só
          // roda quando o `rev` muda DE NOVO). `bomConflito` já cobre o próprio caso do BOM via o banner de
          // seção (o usuário resolve e a invalidação vem de lá); aqui cobre o caso GERAL.
          if (!bomConflito) fichaRef.current.invalidarBom();
        }
        savingRef.current = false;
        retryRef.current = false;
        toast.error(mensagemErro(e, "Erro ao salvar"));
        return;
      }
      // Fix final ROUND 2, item 3 (M2) — ramo GENÉRICO (não-P0409: erro de rede, RLS, validação do
      // servidor…). Um BOM alheio que chegou em voo (outra pessoa salvou o consumo enquanto ESTE save
      // rodava e falhou) pode ter deixado o cache do BOM desatualizado frente ao servidor — sem invalidar,
      // o PRÓXIMO Salvar (com o BOM local ainda tocado) sobrescreveria esse BOM alheio sem passar pela
      // conferência R5 (que só roda quando o `rev` muda DE NOVO — e aqui o UPDATE do header nem chegou a
      // avançar o `rev`, então nada dispara essa conferência sozinho). Mesmo padrão do item H (m2) acima,
      // que já cobre o ramo do P0409 sem retry.
      fichaRef.current.invalidarBom();
      // E1 (T10) — dois erros do banco que pedem contexto da tela: `grade_nao_fecha: vN …` (o `vN` é o NÚMERO da cor do Tecido 1 DESTE card → o texto leva o NOME
      // dela, tirado da seção Grade) e 40P01 (Ruling 30: a mesma coleção salva ao mesmo tempo pelo Plan. Tecido — o banco desfez tudo, nada se perde, é só salvar de novo).
      // E2 (T9-c) — `grade_fora_proporcao: v<n> …` do servidor: a cor pelo NOME do produto comprado (a pré-conferência já nomeia; aqui é a corrida em que outra pessoa mudou a proporção).
      const textoCard = textoErroSalvarCard(e, (n) => fichaRef.current.nomeDaCor(n)) ?? textoGradeForaProporcaoDoErro(e, (o) => nomeCorCompradoRef?.current?.(o));
      // E2 (T9-A-5) — o servidor diz que a OC / o recebimento manda na grade: a tela ainda não sabia. Relê quem manda (`plan-comprado-produto`, `plan-cq`) para os campos travarem e o rascunho da grade voltar ao salvo.
      if (e?.code === "P0001" && /^(grade_pela_oc|grade_real_existe)(:|\s|$)/.test(String(e?.message ?? ""))) {
        void qc.invalidateQueries({ queryKey: ["plan-comprado-produto", modeloId] });
        void qc.invalidateQueries({ queryKey: ["plan-cq", modeloId] });
      }
      // Salvar único (Task 3): o núcleo (cabeçalho, BOM, insumos, CAD, M.O., grade da revenda, #Erro) é UMA transação — falhou, NADA foi
      // gravado (não existem mais os estados "os tecidos foram salvos, mas o CAD não" / "M.O. não"). O selo "não salvo" segue aceso (o
      // onSuccess não rodou) e o próximo Salvar manda tudo de novo. P0409 de card NÃO chega aqui no 1º ciclo (vai pro merge/retry acima);
      // só o 2º P0409 (o retry também perdeu a corrida) cai neste ramo, com o texto genérico de conflito.
      if (e?.etapaFalha === "nucleo") {
        // 40P01: o texto já diz que nada se perdeu e que é só salvar de novo — sem o prefixo (diria "nada foi gravado" duas vezes).
        // `mensagemErroAoContinuar`: o Salvar que troca a origem (ou outro campo que reposiciona o card) pode ser recusado pelo banco com `obrigatorios_faltando_mover`; a pessoa está salvando, não movendo ("Para continuar, preencha: …").
        toast.error(textoCard === TEXTO_SALVOU_AO_MESMO_TEMPO ? textoCard : `Não foi possível salvar o card — nada foi gravado. ${textoCard ?? mensagemErroAoContinuar(e, "Tente de novo.")}`);
        return;
      }
      // Fix round 1 (M-3, review Task 22) — n1 (preço fixo do importado) é o ÚLTIMO passo do mutationFn: quando
      // falha, o header/BOM/MO do resto do card JÁ comitaram. Mesmo padrão do `etapaFalha === "cad"` acima —
      // mensagem específica em vez do fallback genérico "Erro", pra o usuário saber que só o PREÇO ficou de fora
      // (e não precisa refazer o resto do card, só salvar de novo pra regravar o preço).
      // Correção 2 do Deploy E: falha ao criar o cadastro do produto ANTES do núcleo (leitura de conferência, REF, a RPC) — o Salvar parou ali, NADA do card foi gravado e o rascunho segue na tela.
      if (e?.etapaFalha === "cadastro-leitura") {
        // a CONFERÊNCIA falhou (o card já tem cadastro? a REF? a outra família?): nada foi criado nem salvo; o texto não diz "criar" (o card pode até já ter cadastro)
        toast.error(e instanceof ErroLeituraRefCard ? `Nada foi salvo. ${e.message}` : TEXTO_FALHA_CONFERIR_CADASTRO);
        return;
      }
      if (e?.etapaFalha === "cadastro") {
        toast.error(`Não foi possível criar o cadastro do produto — nada foi salvo. ${textoErroCriarProdutoNoCard(e) ?? mensagemErro(e, "Tente de novo.")}`);
        return;
      }
      if (e?.etapaFalha === "preco") {
        const detalhe = mensagemErro(e, "erro desconhecido");
        toast.error(`O card foi salvo, mas o preço NÃO — salve de novo antes de fechar. (${detalhe})`);
        return;
      }
      // Fix round 2 (N-2) — a RPC de preço fixo JÁ teve sucesso quando este erro acontece (só a RELEITURA
      // pós-RPC falhou) — mensagem distinta de `etapaFalha==="preco"` pra não dizer que o preço não foi salvo
      // quando ele FOI. `mensagemErro` some pra propósito: o texto é fixo, sem detalhe técnico (a falha é
      // sempre transitória — rede/timeout na releitura — e o próximo Salvar resolve sozinho, mesmo sem toque).
      if (e?.etapaFalha === "preco-leitura") {
        toast.error("O preço foi salvo, mas não consegui reler o valor — recarregue para conferir.");
        return;
      }
      toast.error(textoCard ?? mensagemErroAoContinuar(e, "Erro"));
    },
    // Item G (CONTADOR — fix round 3) — desmarca "save em voo" (−1) ao fim de QUALQUER ciclo (sucesso, erro,
    // ou o ciclo intermediário do P0409 antes de um retry — que remarca +1 de novo ao reentrar no
    // `mutationFn`, ANTES deste onSettled do ciclo anterior rodar — daí o contador, não mais um booleano).
    onSettled: () => { fichaRef.current.marcarSaveEmVoo(false); },
  });

  const handleSave = () => {
    if (savingRef.current || save.isPending || perguntaRef.current) return;
    // Ruling 85 / P-57: a distribuição por loja do plano ainda não chegou — o botão já está travado; aqui é a rede de segurança (atalho/duplo disparo).
    if (fichaRef.current.distribuicaoPendente()) { toast.info(TEXTO_DISTRIBUICAO_PENDENTE); return; }
    // M3 (fix round 1) — card NOVO interno: confere os insumos do rascunho ANTES do INSERT (valor que a RPC recusaria só seria
    // descoberto com o card já criado). Nenhum INSERT sai se algo estiver fora da faixa.
    if (!isEdit && !criadoIdRef.current && !ehOrigemComprada(draftLiveRef.current?.origem)) {
      const { problemas } = validarInsumosRascunho(insumosIniciaisRef?.current ?? [], lossPadraoRef?.current?.vistos);
      if (problemas.length > 0) {
        toast.error(problemas.length > 1 ? `${problemas[0]} (e mais ${problemas.length - 1} problema${problemas.length - 1 === 1 ? "" : "s"} nos insumos)` : problemas[0]);
        return;
      }
    }
    const iniciar = () => {
      savingRef.current = true;
      save.mutate(undefined, { onSettled: () => { savingRef.current = false; } });
    };
    // E1 (delta da sobra): PORTÃO ANTES de capturar/montar o payload. Sem nada a confirmar segue na hora (síncrono, como sempre); com cor em "sobra" abre o diálogo — Confirmar aplica os totais editados e salva,
    // Cancelar não faz NADA (nenhuma RPC sai, nada muda na tela).
    const itens = sobraPendente();
    if (itens.length === 0) { iniciar(); return; }
    void portaoDaSobra({ pendentes: () => itens, perguntar: perguntarSobra, aplicar: aplicarConfirmacaoSobra }).then(iniciar, (e) => {
      if (!(e instanceof CanceladoPeloUsuario)) toast.error(mensagemErro(e, "Erro ao salvar"));
    });
  };

  /**
   * F3.3 — Salvar "por dentro" do Enviar à Explosão (Dev :2404-2405 `persistModelo()`): mesma guarda anti-duplo-clique do
   * `handleSave`. Rejeita (marcando `salvarFalhou`) se já há Salvar em voo ou se o Salvar falhar; no P0409 o retry
   * automático segue sozinho (onError) e quem chamou aborta. E1: o mesmo PORTÃO da sobra — Cancelar rejeita com `CanceladoPeloUsuario`
   * (`salvarFalhou`: o Enviar só aborta, sem erro) e nada é salvo nem enviado.
   */
  const salvarAntes = async (): Promise<void> => {
    // Fix T9 M1 — a mensagem original não tinha acento nem palavra da lista `PARECE_PT` (erro-mensagem.ts) —
    // caía no fallback genérico "Erro ao enviar" em vez de mostrar o motivo real. Mesma classe do Item F
    // (fix round 2, linha ~124 acima: "Conferindo se outra pessoa mudou o BOM...").
    if (savingRef.current || save.isPending || perguntaRef.current) throw new Error("Há um salvamento em andamento — aguarde terminar e tente de novo.");
    if (fichaRef.current.distribuicaoPendente()) throw new Error(TEXTO_DISTRIBUICAO_PENDENTE);
    // Sem nada a confirmar NÃO há `await` antes do `savingRef = true` (a guarda anti-duplo-clique segue síncrona, como sempre).
    const itens = sobraPendente();
    if (itens.length > 0) {
      try {
        await portaoDaSobra({ pendentes: () => itens, perguntar: perguntarSobra, aplicar: aplicarConfirmacaoSobra });
      } catch (e) {
        if (e && typeof e === "object") (e as any).salvarFalhou = true;
        throw e;
      }
      // Durante o diálogo outro Salvar pode ter começado: a mesma guarda de antes.
      if (savingRef.current || save.isPending) throw new Error("Há um salvamento em andamento — aguarde terminar e tente de novo.");
    }
    savingRef.current = true;
    try {
      await save.mutateAsync(undefined);
    } catch (e) {
      if (e && typeof e === "object") (e as any).salvarFalhou = true;
      throw e;
    } finally {
      // No P0409 o onError já disparou o retry, que segura `savingRef` até o fim dele.
      if (!retryRef.current) savingRef.current = false;
    }
  };

  return { save, handleSave, salvarAntes, dialogoSobra: { itens: itensSobra, confirmar: confirmarSobra, cancelar: cancelarSobra }, recusaObrig, dicaCadastro };
}


/** O que `montarPrecoComprado` decidiu para o card comprado neste Salvar. `preco` null = nada de preço a gravar. */
export type MontagemPreco = {
  preco: PrecoComprado | null;
  /** Os canais que o `preco` toca (varejo = `preco_venda`, atacado = `preco_atacado`): a prévia dos obrigatórios os conta como cumpridos. */
  canais: { venda: boolean; atacado: boolean };
};
const SEM_PRECO: MontagemPreco = { preco: null, canais: { venda: false, atacado: false } };

/** Os canais de preço que o Salvar manda no `_preco` (`null` = nada de preço a gravar): a conta que a PRÉVIA do Salvar e o AVISO ao vivo do card usam, para os dois nunca discordarem (Task 9B-3). */
export function precoNoSalvarDe(m: MontagemPreco): { venda: boolean; atacado: boolean } | null {
  return m.preco ? m.canais : null;
}

/**
 * Esta recusa é a do banco por FALTA DO CADASTRO do produto comprado? Casa pelo PREFIXO `card_sem_produto_comprado` — as DUAS formas que a função do preço devolve ("o card nao tem produto comprado ligado" e "o card nao e de
 * produto comprado", esta na troca de origem interno → importado/revenda no mesmo Salvar) — nunca pelo texto inteiro. Qualquer outra recusa (preco_invalido, preco_fechado, faltas, P0409…) é `false`.
 */
export function ehRecusaCardSemProdutoComprado(e: unknown): boolean {
  const msg = e && typeof e === "object" ? (e as { message?: unknown }).message : null;
  return typeof msg === "string" && msg.startsWith("card_sem_produto_comprado");
}

/**
 * O MONTADOR do `_preco` do card comprado (Deploy E, Task 9B) — PURO e SÍNCRONO (nenhum `await`: roda no mesmo ponto do `mutationFn` que congelou `d`/`revCongelado`, antes da prévia dos obrigatórios e da chamada).
 * É a decisão que antes ficava dentro do passo de preço pós-núcleo, sem mudar uma linha da regra: só o que MUDOU vs a base congelada, o canal NÃO fechado nem travado pela Integração, com a permissão de preço
 * (varejo e atacado, cada canal pela SUA chave). Devolve o objeto que `salvar_card_comprado_com_preco` recebe: com `tocar_*: true` o valor vai SEMPRE junto (`null` explícito ao esvaziar; chave ausente do valor
 * esvaziaria o preço no banco). Importado: só preço fixo (markup do importado só pela tela do Produto Importado). Revenda: preço fixo e markups no mesmo objeto; o markup vai SÓ do canal que MUDOU (9B-4: o canal sem mudança fica sem chave
 * e o banco o completa com o valor atual da linha — mandar o do canal intocado, vindo de uma base velha, derrubaria o Salvar com `preco_fechado` num canal fechado que ninguém mexeu). `opts.completarMarkups` devolve os DOIS markups, como o gravador
 * solto de hoje exige (`salvar_markups_produto_acabado` recebe os dois): é o que `gravarPrecoSeparado` usa.
 *
 * Fix round 1 (M-2) — a base é `precoBaseCongelado` (lida no MESMO ponto síncrono que `d`/`revCongelado`), não a que o merge do colab avançou depois: comparar contra uma base mais nova reenviaria como "fixo" um
 * valor que não mudou, sobrescrevendo edição alheia. Fix round 1 (I-1) — `travaVarejo` = a coluna "preco_venda" travada pela Integração OU pelo fechamento do preço varejo neste Salvar: o canal nunca é tocado
 * (o gatilho `fn_integracao_trava_espelho` recusaria com 42501). Fix round 1 (I-2) — sem `piOn` o preço do importado fica só-leitura na tela; o gate segue explícito por clareza/defesa.
 */
export function montarPrecoComprado(i: EntradaPrecoComprado, opts?: { completarMarkups?: boolean }): MontagemPreco {
  const { d, piOn, podeEditarPreco, podeEditarAtacadoImportado, travaIntegracao, travaFechamento, revendaCongelada } = i;
  const precoBaseCongelado = i.precoBase;
  // IMPORTADO — o preço digitado grava como preço FIXO (espelho do da revenda; "última edição manda"), nunca pelo UPDATE (o recálculo do servidor o sobrescreveria). Cada canal conta SÓ com a SUA chave:
  // o gate passa com varejo OU atacado, senão "editar atacado" sozinho seria permissão morta também no importado.
  if (d.origem === "importado" && piOn && (podeEditarPreco || podeEditarAtacadoImportado)) {
    const precoOuNull = (v: unknown) => (numOr0(v) > 0 ? numOr0(v) : null);
    const varejo = precoOuNull(d.preco_venda);
    const atacado = precoOuNull(d.preco_atacado);
    const travaVarejo = !!travaIntegracao?.has("preco_venda") || travaFechamento.has("preco_venda");
    const tocarVarejo = podeEditarPreco && !travaVarejo && varejo !== precoOuNull(precoBaseCongelado.venda);
    // Atacado: não há trava da Integração; só o fechamento do preço atacado trava.
    const tocarAtacado = podeEditarAtacadoImportado && !travaFechamento.has("preco_atacado") && atacado !== precoOuNull(precoBaseCongelado.atacado);
    if (!tocarVarejo && !tocarAtacado) return SEM_PRECO;
    return {
      preco: {
        ...(tocarAtacado ? { tocar_atacado: true, preco_atacado_fixo: atacado } : {}),
        ...(tocarVarejo ? { tocar_varejo: true, preco_varejo_fixo: varejo } : {}),
      },
      canais: { venda: tocarVarejo, atacado: tocarAtacado },
    };
  }
  // REVENDA — markups/preços fixos gravam no Salvar (C7), não mais no onBlur. O helper puro decide o que mudou vs a base e devolve `null` no grupo intocado. SEM `podeEditarPreco` aqui de propósito: a permissão
  // do comprado é o OU `podeEditarPrecoComprado` (PA OU seção de preço, S3d), já aplicada na montagem do ref (null sem ela).
  if (d.origem === "revenda" && revendaCongelada) {
    const travaVarejoRev = !!travaIntegracao?.has("preco_venda") || travaFechamento.has("preco_venda"); // Integração OU preço varejo fechado (o atacado fechado já sai do rascunho — PlanejamentoDetail)
    const pay = payloadRevendaParaSalvar(
      revendaCongelada.base, revendaCongelada.rascunho, travaVarejoRev,
      revendaCongelada.enviadoAtacado, revendaCongelada.enviadoVarejo,
    );
    if (!pay.markups && !pay.fixos) return SEM_PRECO;
    const rasc = revendaCongelada.rascunho;
    const base = revendaCongelada.base;
    // as MESMAS expressões do helper (`atacadoMudou`/`varejoMudou`): decidem as chaves de markup e os canais que a prévia conta
    const mkAtacadoMudou = rasc.markupAtacado !== base.markup_atacado;
    const mkVarejoMudou = !travaVarejoRev && rasc.markupVarejo !== base.markup_varejo;
    return {
      preco: {
        ...(pay.markups ? markupsDoPreco(pay.markups, { atacado: mkAtacadoMudou, varejo: mkVarejoMudou }, !!opts?.completarMarkups) : {}),
        ...(pay.fixos?.tocarAtacado ? { tocar_atacado: true, preco_atacado_fixo: pay.fixos.precoAtacado } : {}),
        ...(pay.fixos?.tocarVarejo ? { tocar_varejo: true, preco_varejo_fixo: pay.fixos.precoVarejo } : {}),
      },
      // o canal conta quando o fixo OU o markup DELE mudou
      canais: {
        venda: !!pay.fixos?.tocarVarejo || mkVarejoMudou,
        atacado: !!pay.fixos?.tocarAtacado || mkAtacadoMudou,
      },
    };
  }
  return SEM_PRECO;
}

/** As chaves de markup do `_preco` da revenda (9B-4): só a do canal que mudou; `completo` (o passo separado, cuja RPC solta recebe os dois) leva as duas. */
function markupsDoPreco(
  m: { markup_atacado: number | null; markup_varejo: number | null },
  mudou: { atacado: boolean; varejo: boolean },
  completo: boolean,
): { markup_atacado?: number | null; markup_varejo?: number | null } {
  if (completo) return { markup_atacado: m.markup_atacado, markup_varejo: m.markup_varejo };
  return { ...(mudou.atacado ? { markup_atacado: m.markup_atacado } : {}), ...(mudou.varejo ? { markup_varejo: m.markup_varejo } : {}) };
}

/**
 * Os preços REAIS que ficaram em `modelos` depois do recompute do servidor (só o importado, com preço fixo gravado). O recompute (`_imp_recomputar_precos_modelo`) pode devolver um preço DIFERENTE do enviado: limpar um
 * canal faz o servidor recair no markup — sem esta releitura `savedDraft.preco_venda` (o `null` enviado) divergiria do `fresh` no próximo refetch e acusaria "alguém mudou" por engano (fix round 1, M-1).
 * Fix round 2 (N-2) — etapa PRÓPRIA (`preco-leitura`): a gravação JÁ teve sucesso, então uma falha só desta releitura não pode dizer "o preço NÃO foi salvo". Erro lança com `etapaFalha`.
 */
async function lerPrecosPosRpc(savedId: string): Promise<{ preco_venda: number | null; preco_atacado: number | null }> {
  try {
    const { data: precoRow, error: precoRowErr } = await (supabase.from("modelos") as any)
      .select("preco_venda, preco_atacado").eq("id", savedId).single();
    if (precoRowErr) throw precoRowErr;
    return { preco_venda: (precoRow as any)?.preco_venda ?? null, preco_atacado: (precoRow as any)?.preco_atacado ?? null };
  } catch (eLeitura) {
    (eLeitura as any).etapaFalha = "preco-leitura";
    throw eLeitura;
  }
}

/**
 * O passo SEPARADO do preço do card comprado (as 3 RPCs de hoje, DEPOIS do que já gravou). Roda em 2 casos: (1) card NOVO (`!isEdit`): o INSERT do card não passa pelo núcleo, então não há `salvar_card_comprado_com_preco`
 * a chamar, e o card nasce com o marcador de criação que isenta os obrigatórios; (2) CAMINHO DE VOLTA do card EXISTENTE (Task 9B-fix): o banco recusou a função do preço por falta do cadastro do produto (`card_sem_produto_comprado`),
 * o núcleo salvou sem o `_preco` e o preço grava aqui, depois da auto-criação do produto. Fora desses 2 casos o card existente grava o preço pela função nova, junto do núcleo, e NÃO chama isto.
 * Usa a MESMA decisão de `montarPrecoComprado` (com os dois markups da revenda, que a RPC solta exige). Erro lança com `etapaFalha` ("preco" ou "preco-leitura"): o resto do card já comitou, o `onError` nomeia o passo.
 */
export async function gravarPrecoSeparado(i: EntradaPrecoComprado): Promise<{ precosServidorPosRpc: { preco_venda: number | null; preco_atacado: number | null } | null }> {
  const { savedId, d } = i;
  // `completarMarkups`: a RPC solta de markups recebe os DOIS canais (o canal sem mudança vai com o último valor enviado, não `null`)
  const { preco } = montarPrecoComprado(i, { completarMarkups: true });
  if (!savedId || !preco) return { precosServidorPosRpc: null };
  if (d.origem === "importado") {
    try {
      const { data: piFixo, error: piFixoErr } = await supabase.from("produtos_importados" as any).select("id").eq("modelo_id", savedId).maybeSingle();
      if (piFixoErr) throw piFixoErr;
      if (!piFixo) throw Object.assign(new Error("Crie o cadastro no Produto Importado antes de definir o preço."), { code: "P0001" });
      const { error: fixoErr } = await supabase.rpc("salvar_precos_fixo_produto_importado" as any, {
        _produto_id: (piFixo as unknown as { id: string }).id,
        _tocar_atacado: !!preco.tocar_atacado, _preco_atacado_fixo: preco.preco_atacado_fixo ?? null,
        _tocar_varejo: !!preco.tocar_varejo, _preco_varejo_fixo: preco.preco_varejo_fixo ?? null,
      });
      if (fixoErr) throw fixoErr;
    } catch (ePreco) {
      // etapa própria: o resto do card (header/BOM/MO) já comitou — sem isto o erro caía no ramo genérico e a pessoa não saberia que só o PREÇO ficou de fora.
      (ePreco as any).etapaFalha = "preco";
      throw ePreco;
    }
    return { precosServidorPosRpc: await lerPrecosPosRpc(savedId) };
  }
  if (d.origem === "revenda" && i.revendaCongelada) {
    try {
      if ("markup_atacado" in preco || "markup_varejo" in preco) {
        const { error } = await supabase.rpc("salvar_markups_produto_acabado" as any, {
          _produto_id: i.revendaCongelada.produtoId, _markup_atacado: preco.markup_atacado ?? null, _markup_varejo: preco.markup_varejo ?? null,
        });
        if (error) throw error;
      }
      if (preco.tocar_atacado || preco.tocar_varejo) {
        const { error } = await supabase.rpc("salvar_precos_fixo_produto_acabado" as any, {
          _produto_id: i.revendaCongelada.produtoId,
          _tocar_atacado: !!preco.tocar_atacado, _preco_atacado_fixo: preco.preco_atacado_fixo ?? null,
          _tocar_varejo: !!preco.tocar_varejo, _preco_varejo_fixo: preco.preco_varejo_fixo ?? null,
        });
        if (error) throw error;
      }
    } catch (eRev) {
      (eRev as any).etapaFalha = "preco";
      throw eRev;
    }
  }
  return { precosServidorPosRpc: null };
}
