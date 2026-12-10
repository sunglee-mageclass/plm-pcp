// Relatório do Importar fotos por cor (XLSX gerado no navegador): uma aba, uma linha por foto — as que a gravação tentou
// (`Gravada` / `Já tinha foto` / `Erro`) e as que ficaram de fora desde a prévia (`Não importada`, com o motivo da prévia).
// Puro: sem rede, sem DOM, sem relógio (o nome do arquivo recebe a data). Quem baixa é `baixarAbasXlsx`.
import type { AbaPlanilha } from "@/lib/import/template";
import { corApelidoLabel } from "@/lib/variante";
import {
  RELATORIO_FOTOS_ABA,
  RELATORIO_FOTOS_CABECALHOS,
  TEXTO_FOTO_ERRO,
  TEXTO_FOTO_GRAVADA,
  TEXTO_FOTO_JA_TINHA,
  TEXTO_FOTO_NAO_IMPORTADA,
  textoMotivo,
} from "./textos";
import type { ItemCatalogo, Motivo, PlanoFotos, ResultadoFoto } from "./tipos";

type Celula = string | number | null;

/** Mesma ordem das duas listas: Arquivo, Resultado, Produto, REF, Cor, SKU até a cor, Motivo. */
type LinhaRelatorio = { arquivoId: string; arquivo: string; resultado: string; celulas: Celula[] };

/** Produto, REF, cor e SKU até a cor de um item (4 células); sem item, 4 vazias. */
const dadosDoItem = (i: ItemCatalogo | null): Celula[] =>
  i ? [i.nome, i.ref, corApelidoLabel(i.corNome, i.apelidoNome), i.skuCor] : ["", "", "", ""];

/**
 * O item do motivo, quando o motivo fala de UM produto e UMA cor. `ambiguo` e `sku_repetido` trazem vários candidatos (o
 * texto do motivo os nomeia) e os motivos do arquivo em si (não é imagem, formato, tamanho, sem SKU) não têm item.
 */
function itemDoMotivo(m: Motivo): ItemCatalogo | null {
  switch (m.codigo) {
    case "reprovado":
    case "cor_nao_encontrada":
    case "cor_repetida_no_produto":
    case "ja_tinha_foto":
    case "outra_foto_no_lote":
    case "desmarcada":
      return m.item;
    case "nao_imagem":
    case "formato_nao_suportado":
    case "grande_demais":
    case "sem_sku":
    case "ambiguo":
    case "sku_repetido":
      return null;
    default: {
      const _exaustivo: never = m;
      return _exaustivo;
    }
  }
}

const compararNomes = (a: string, b: string): number =>
  a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
const compararTexto = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function linhaDeResultado(r: ResultadoFoto): LinhaRelatorio {
  let resultado: string;
  let motivo: string;
  switch (r.status) {
    case "gravada":
      resultado = TEXTO_FOTO_GRAVADA;
      motivo = "";
      break;
    case "ja_tinha":
      resultado = TEXTO_FOTO_JA_TINHA;
      motivo = textoMotivo({ codigo: "ja_tinha_foto", item: r.item });
      break;
    case "erro":
      resultado = TEXTO_FOTO_ERRO;
      motivo = r.mensagem ?? "";
      break;
    default: {
      const _exaustivo: never = r.status;
      return _exaustivo;
    }
  }
  return {
    arquivoId: r.arquivoId,
    arquivo: r.nome,
    resultado,
    celulas: [r.nome, resultado, ...dadosDoItem(r.item), motivo],
  };
}

function linhaDeFora(f: PlanoFotos["deFora"][number]): LinhaRelatorio {
  return {
    arquivoId: f.arquivoId,
    arquivo: f.nome,
    resultado: TEXTO_FOTO_NAO_IMPORTADA,
    celulas: [
      f.nome,
      TEXTO_FOTO_NAO_IMPORTADA,
      ...dadosDoItem(itemDoMotivo(f.motivo)),
      textoMotivo(f.motivo),
    ],
  };
}

/**
 * Monta a planilha do resultado: as fotos que a gravação tentou (`resultados`) e as que ficaram de fora (`plano.deFora`),
 * ordenadas por Resultado, depois por Arquivo (ordem alfabética do português, números pelo valor) e, no empate, pelo id do
 * arquivo — a mesma entrada dá sempre a mesma planilha. Não altera as listas recebidas.
 */
export function montarRelatorioFotos(
  plano: PlanoFotos,
  resultados: ResultadoFoto[],
): AbaPlanilha[] {
  const linhas = [...resultados.map(linhaDeResultado), ...plano.deFora.map(linhaDeFora)];
  linhas.sort(
    (x, y) =>
      compararNomes(x.resultado, y.resultado) ||
      compararNomes(x.arquivo, y.arquivo) ||
      compararTexto(x.arquivoId, y.arquivoId),
  );
  return [
    {
      nome: RELATORIO_FOTOS_ABA,
      cabecalhos: [...RELATORIO_FOTOS_CABECALHOS],
      linhas: linhas.map((l) => l.celulas),
    },
  ];
}

const doisDigitos = (n: number): string => String(n).padStart(2, "0");

/** `importacao-fotos-por-cor-AAAA-MM-DD-HHmm.xlsx`, com a data e a hora LOCAIS de `agora`. */
export function nomeArquivoRelatorioFotos(agora: Date = new Date()): string {
  const data = `${agora.getFullYear()}-${doisDigitos(agora.getMonth() + 1)}-${doisDigitos(agora.getDate())}`;
  const hora = `${doisDigitos(agora.getHours())}${doisDigitos(agora.getMinutes())}`;
  return `importacao-fotos-por-cor-${data}-${hora}.xlsx`;
}
