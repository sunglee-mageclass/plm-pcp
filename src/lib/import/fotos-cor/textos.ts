// Textos do Importar fotos por cor (motivos de cada foto que fica de fora, avisos e rótulos da tela). Fonte ÚNICA: a tela
// e o relatório só usam estas funções e constantes. Os textos são os aprovados pelo dono; mudar um deles exige a aprovação
// dele. Não há texto de tela fora deste arquivo. Os da seção "Tela do modo" (rótulos, resumos e plural) são textos do
// controlador que o dono confere na prévia: o dono aprova ou troca aqui, sem mexer nos componentes. A seção "Gravação,
// resultado e relatório" mistura textos do brief (palavra por palavra) e textos do controlador (marcados no comentário).
import { mensagemErro } from "@/lib/erro-mensagem";
import { corApelidoLabel } from "@/lib/variante";
import type { Catalogo } from "./catalogo";
import { LIMITES } from "./plano";
import type { ItemCatalogo, Motivo } from "./tipos";

const MIB = 1024 * 1024;

/** `{c}`: o rótulo da cor como o card mostra em Anexos › Foto por cor ("COR - APELIDO", ou só a cor). */
const rotuloCor = (i: ItemCatalogo): string => corApelidoLabel(i.corNome, i.apelidoNome);

/** `{p} · {c}`: produto e cor. */
const produtoECor = (i: ItemCatalogo): string => `${i.nome} · ${rotuloCor(i)}`;

/** Número no jeito da tela (vírgula decimal): 25 → "25", 20,5 → "20,5". */
const numeroPtBr = (n: number): string => n.toLocaleString("pt-BR");

/** Um produto por `modeloId`, na ordem em que aparece (várias cores do mesmo produto contam uma vez). */
function produtosDistintos(itens: ItemCatalogo[]): ItemCatalogo[] {
  const vistos = new Set<string>();
  const out: ItemCatalogo[] = [];
  for (const i of itens) {
    if (vistos.has(i.modeloId)) continue;
    vistos.add(i.modeloId);
    out.push(i);
  }
  return out;
}

/** `{p} vN` (a versão do produto); sem versão, só o nome. */
const nomeComVersao = (i: ItemCatalogo): string =>
  i.versao == null ? i.nome : `${i.nome} v${i.versao}`;

/** O motivo de um arquivo ficar de fora, em português, para a prévia e o relatório. */
export function textoMotivo(m: Motivo): string {
  switch (m.codigo) {
    case "nao_imagem":
      return "Não é uma imagem.";
    case "formato_nao_suportado":
      return `Formato ${m.extensao.toUpperCase()} não aceito — envie JPG, PNG ou WEBP (foto HEIC do iPhone: exporte como JPG).`;
    case "grande_demais":
      return `Arquivo de ${numeroPtBr(m.mb)} MB — o limite é ${numeroPtBr(LIMITES.maxBytes / MIB)} MB por foto.`;
    case "sem_sku":
      return "Nenhum SKU da loja no começo do nome. O nome precisa começar pelo SKU até a cor do produto.";
    case "ambiguo": {
      // O candidato reprovado vem na lista (ele entra no mesmo casamento dos ativos): marcado, para a loja saber qual é.
      const lista = m.candidatos
        .map((c) => `${c.skuCor} (${produtoECor(c)}${c.reprovado ? " — reprovado" : ""})`)
        .join(", ");
      return `Mais de um SKU serve para este nome: ${lista}. Renomeie deixando só um possível.`;
    }
    case "sku_repetido": {
      const produtos = produtosDistintos(m.itens);
      const sku = m.itens[0]?.skuCor ?? "";
      if (produtos.length >= 2) {
        const lista = produtos.map(nomeComVersao).join(", ");
        return `O SKU ${sku} pertence a ${produtos.length} produtos: ${lista}. Corrija o cadastro para importar.`;
      }
      // Um produto só: duas cores dele (cor ou apelido sem sigla) caem no mesmo SKU.
      const nome = produtos[0]?.nome ?? "";
      return `O SKU ${sku} aparece em mais de uma cor de ${nome} (cor ou apelido sem sigla). Corrija as siglas no cadastro para importar.`;
    }
    case "reprovado":
      return `${produtoECor(m.item)} está reprovado — não recebe foto.`;
    case "cor_nao_encontrada":
      return `A cor ${rotuloCor(m.item)} não está no produto ${m.item.nome} (confira o Tecido 1 ou as cores do produto e salve o card).`;
    case "cor_repetida_no_produto":
      return `A cor ${rotuloCor(m.item)} aparece mais de uma vez no produto ${m.item.nome} — envie pelo card (Anexos › Foto por cor).`;
    case "ja_tinha_foto":
      return `${produtoECor(m.item)} já tem foto — a importação não troca foto. Para trocar, use o card (Anexos › Foto por cor).`;
    case "outra_foto_no_lote":
      return `Outra foto deste lote vai para ${produtoECor(m.item)}: ${m.vencedor}.`;
    case "desmarcada":
      return "Você marcou para não importar.";
    default: {
      const _exaustivo: never = m;
      return _exaustivo;
    }
  }
}

/**
 * Por que a loja não pode usar o modo (aviso âmbar no lugar da seleção). Tipado pelo `bloqueio` do catálogo: um motivo
 * novo lá faz o tsc exigir o texto aqui. `catalogo_vazio` é o caso sem bloqueio, mas sem nenhum produto com SKU até a cor.
 */
export const TEXTO_BLOQUEIO: Record<NonNullable<Catalogo["bloqueio"]> | "catalogo_vazio", string> =
  {
    sem_formato:
      "A loja ainda não tem Formato do SKU. Configure em Config da Loja › Formato do SKU para importar fotos por cor.",
    formato_sem_ref:
      "O Formato do SKU da loja não usa a REF — o SKU até a cor se repete entre produtos e não serve para casar fotos.",
    formato_sem_cor:
      "O Formato do SKU da loja não usa a cor — o SKU até a cor seria só a REF e se repetiria entre as cores do produto.",
    formato_invalido: "O Formato do SKU da loja está inválido. Revise em Config da Loja.",
    catalogo_vazio: "Nenhum produto da loja tem SKU até a cor (faltam REF ou siglas de cor).",
  };

/** Aviso quando o tamanho fica no meio do SKU (o SKU até a cor deixa de ser prefixo do SKU completo). */
export const TEXTO_TAMANHO_NO_MEIO =
  "No formato da loja o tamanho fica no meio do SKU: o nome do arquivo precisa começar pelo SKU até a cor sem o tamanho " +
  "(o mesmo do Exportar dados › nível Cor).";

/** Aviso quando a seleção passa de `LIMITES.maxArquivos`. */
export const TEXTO_LIMITE_LOTE = `Selecione no máximo ${LIMITES.maxArquivos} fotos por vez.`;

// ── Tela do modo (`ImportarFotosPorCor` e `PreviaFotosPorCor`) ───────────────────────────────────────────────────────────

/** Nome do modo: o rótulo da aba no Importar Dados. */
export const TEXTO_ABA_FOTOS_POR_COR = "Fotos por cor";

/** Introdução da fase vazia (do brief, palavra por palavra). */
export const TEXTO_INTRO =
  "Selecione as fotos, sem planilha. Cada foto vai para o produto × cor cujo SKU até a cor está no COMEÇO do nome do arquivo. " +
  "Só cores sem foto recebem; nada é gravado antes de Confirmar.";

/** Aviso quando uma leitura do servidor falha (catálogo ou cores). Do brief, palavra por palavra. */
export const TEXTO_ERRO_LEITURA = "Não foi possível conferir o catálogo/as cores.";

export const TEXTO_SELECIONAR_FOTOS = "Selecionar fotos";
/** Dica junto do botão "Selecionar fotos" (controlador): dá para arrastar as fotos, ou uma pasta, para a tela. */
export const TEXTO_ARRASTE_AQUI = "ou arraste as fotos (ou uma pasta) para esta tela";
/** Sobreposição enquanto um arquivo é arrastado sobre a janela, na fase de escolha das fotos (controlador). */
export const TEXTO_SOLTE_AQUI = "Solte as fotos aqui";
export const TEXTO_RECOMECAR = "Recomeçar";
export const TEXTO_TENTAR_DE_NOVO = "Tentar de novo";
export const TEXTO_CONFERIR_DE_NOVO = "Conferir de novo";
export const TEXTO_LENDO_CATALOGO = "Lendo o catálogo da loja…";
export const TEXTO_CONFERINDO_CATALOGO = "Conferindo o catálogo…";
export const TEXTO_NENHUMA_FOTO = "Nenhuma foto vai ser gravada";

/** Legenda da caixa de cada foto (marcada = vai ser importada). */
export const TEXTO_IMPORTAR = "importar";
/** Legenda do seletor de foto da cor, na linha que tem mais de uma foto para ela. */
export const TEXTO_USAR_OUTRA_FOTO = "Usar outra foto";

/** Nome acessível da caixa "importar" de UM arquivo (leitor de tela e testes). */
export const textoImportarArquivo = (nome: string): string => `${TEXTO_IMPORTAR} ${nome}`;
/** Nome acessível do seletor "Usar outra foto" da cor cuja foto atual é `nome`. */
export const textoUsarOutraFotoPara = (nome: string): string =>
  `${TEXTO_USAR_OUTRA_FOTO} para ${nome}`;

/** Exemplo de nome de arquivo, montado com o SKU até a cor do 1º item do catálogo. */
export const textoExemplo = (skuCor: string): string => `Ex.: ${skuCor}.jpg ou ${skuCor}-P.jpg`;

/** Progresso da leitura das cores no servidor: `k` produtos lidos de `n`. */
export const textoConferindoCores = (feito: number, total: number): string =>
  `Conferindo as cores… ${feito}/${total}`;

/**
 * Número e palavra concordando: 1 usa o singular, qualquer outro valor (0 inclusive) o plural. O número sai no jeito
 * da tela (`numeroPtBr`: 1.000, com ponto), o mesmo dos outros textos deste arquivo.
 */
export function plural(n: number, singular: string, pluralTexto: string): string {
  return `${numeroPtBr(n)} ${n === 1 ? singular : pluralTexto}`;
}

/** Título da lista de cores que recebem foto (`n` > 0; com 0 a tela mostra `TEXTO_NENHUMA_FOTO`). */
export const textoVaoReceberFoto = (n: number): string =>
  plural(n, "vai receber foto", "vão receber foto");
/** Título da lista de arquivos que ficam de fora. */
export const textoFicamDeFora = (m: number): string => plural(m, "fica de fora", "ficam de fora");
/** Resumo na barra de ações da prévia. */
export const textoResumoPrevia = (n: number, m: number): string =>
  `${plural(n, "vai receber", "vão receber")} · ${textoFicamDeFora(m)}`;

/** Linha de informação da prévia: o que o catálogo da loja tem e o que ficou fora dele (e por quê). */
export const textoLinhaCatalogo = (c: {
  nCoresComSku: number;
  semRef: number;
  semSigla: number;
}): string =>
  `Catálogo: ${plural(c.nCoresComSku, "cor com SKU", "cores com SKU")} · ` +
  `${plural(c.semRef, "produto sem REF fora", "produtos sem REF fora")} · ` +
  `${plural(c.semSigla, "cor sem sigla fora", "cores sem sigla fora")}`;

/** Linha de uma cor que vai receber foto: `REF {r} · {cor} · {SKU até a cor}`. */
export const textoRefCorSku = (i: ItemCatalogo): string =>
  `REF ${i.ref} · ${rotuloCor(i)} · ${i.skuCor}`;

/** Complemento da linha de um arquivo desmarcado (o texto do motivo não diz de qual cor ele é). */
export const textoDesmarcadaDe = (i: ItemCatalogo): string => `— ${produtoECor(i)} · ${i.skuCor}`;

// ── Gravação, resultado e relatório (`gravar.ts`, `ResultadoFotosPorCor`, `relatorio.ts`) ───────────────────────────────────

/** Botão que grava as fotos da prévia. Do brief. */
export const TEXTO_CONFIRMAR = "Confirmar";

/** Progresso da gravação: `k` fotos feitas de `n`. Do brief. */
export const textoGravandoFotos = (feito: number, total: number): string =>
  `Gravando fotos… ${feito}/${total}`;

/** Aviso da guarda de saída enquanto grava (a página pergunta antes de trocar de tela). Do brief, palavra por palavra. */
export const TEXTO_SAIR_GRAVANDO =
  "As fotos ainda estão sendo gravadas. Se sair agora, as que faltam não serão gravadas (as já gravadas ficam).";

/** Botão do resultado que baixa a planilha. Do brief. */
export const TEXTO_BAIXAR_RELATORIO = "Baixar relatório";

/** Título da tela de resultado (controlador). */
export const TEXTO_RESULTADO_TITULO = "Resultado da importação";

/** Aviso (toast) quando o navegador não consegue gerar a planilha do relatório (controlador). */
export const TEXTO_FALHA_RELATORIO = "Erro ao gerar o relatório.";

/** Resultado de cada foto: a tela e a coluna "Resultado" do relatório usam os mesmos rótulos. Do brief. */
export const TEXTO_FOTO_GRAVADA = "Gravada";
export const TEXTO_FOTO_JA_TINHA = "Já tinha foto";
export const TEXTO_FOTO_ERRO = "Erro";
export const TEXTO_FOTO_NAO_IMPORTADA = "Não importada";

/** Nome da aba e cabeçalhos do relatório (XLSX). Do brief. */
export const RELATORIO_FOTOS_ABA = TEXTO_ABA_FOTOS_POR_COR;
export const RELATORIO_FOTOS_CABECALHOS: readonly string[] = [
  "Arquivo",
  "Resultado",
  "Produto",
  "REF",
  "Cor",
  "SKU até a cor",
  "Motivo",
];

/** Contagens do resultado (distintivos da tela e toast final). Concordância pelo `plural` (o brief traz "gravada(s)"). */
export const textoGravadas = (n: number): string => plural(n, "gravada", "gravadas");
export const textoJaTinhamFoto = (n: number): string =>
  plural(n, "já tinha foto", "já tinham foto");
export const textoComErro = (n: number): string => plural(n, "com erro", "com erro");
export const textoForaDoResultado = (n: number): string => plural(n, "de fora", "de fora");

/** Toast ao fim da gravação: "X gravada(s), Y já tinham foto, Z com erro, W fora" (do brief). */
export const textoResumoGravacao = (c: {
  gravadas: number;
  jaTinham: number;
  erros: number;
  fora: number;
}): string =>
  `${textoGravadas(c.gravadas)}, ${textoJaTinhamFoto(c.jaTinham)}, ${textoComErro(c.erros)}, ${plural(c.fora, "fora", "fora")}`;

/** Erros de UMA foto na gravação (`mensagemFotoCor` e `gravar.ts`). Os quatro primeiros são do brief, palavra por palavra. */
export const TEXTO_FALHA_GRAVAR = "Falha ao gravar a foto.";
const TEXTO_COR_NAO_PERTENCE = "A cor não pertence mais a este produto.";
const TEXTO_PRODUTO_NAO_ENCONTRADO = "Produto não encontrado nesta loja.";
const TEXTO_SEM_PERMISSAO_FOTO =
  "Você não tem permissão para editar o Planejamento ou o Desenvolvimento.";
const TEXTO_MODULO_CRIACAO_DESLIGADO = "O módulo Criação está desligado nesta loja.";
/** Controlador: a compressão devolveu um tipo que a gravação não aceita (nada é enviado). */
export const TEXTO_FORMATO_NAO_ACEITO_GRAVACAO =
  "Formato não aceito — a foto precisa ser JPG, PNG ou WEBP.";
/** Controlador: o arquivo da linha sumiu do lote (não deveria acontecer; a foto vira erro em vez de derrubar o lote). */
export const TEXTO_ARQUIVO_AUSENTE = "O arquivo desta foto não está mais no lote.";
/**
 * Controlador (R21): a RPC falhou SEM código de erro do servidor (rede caída, tempo esgotado, conexão cortada) OU respondeu
 * 2xx com algo que não é 'gravado' nem 'ja_tinha': em ambos o servidor pode ter gravado ou não. O objeto enviado NÃO é
 * removido (um arquivo solto é inofensivo; uma foto apontando para um arquivo apagado seria um defeito visível), e a pessoa
 * confere a cor antes de tentar de novo. A tela também atualiza o cache quando algum resultado traz exatamente este texto.
 */
export const TEXTO_NAO_CONFIRMOU_GRAVACAO =
  "Não foi possível confirmar se a foto foi gravada. Confira a cor no produto antes de tentar de novo.";

/** A mensagem de um erro, de onde ela vier: texto puro, `Error` ou o `{ code, message }` do PostgREST. */
function textoDoErro(e: unknown): string {
  if (typeof e === "string") return e;
  if (typeof e === "object" && e !== null && "message" in e) {
    const m = (e as { message?: unknown }).message;
    return typeof m === "string" ? m : "";
  }
  return "";
}

/**
 * O texto em português de um erro ao gravar a foto de uma cor. Os 4 prefixos que a RPC `modelo_variante_foto_preencher`
 * devolve (e que o `mensagemErro` traduziria de outro jeito) vêm antes; o resto cai no `mensagemErro`.
 */
export function mensagemFotoCor(e: unknown): string {
  const msg = textoDoErro(e).trim();
  if (msg.startsWith("mvf_variante_invalida")) return TEXTO_COR_NAO_PERTENCE;
  if (msg.startsWith("mvf_modelo_invalido")) return TEXTO_PRODUTO_NAO_ENCONTRADO;
  if (msg.startsWith("sem_permissao_pagina")) return TEXTO_SEM_PERMISSAO_FOTO;
  if (msg.startsWith("modulo_desligado: criacao")) return TEXTO_MODULO_CRIACAO_DESLIGADO;
  return mensagemErro(e, TEXTO_FALHA_GRAVAR);
}
