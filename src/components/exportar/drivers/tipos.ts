// Exportar dados por TIPO — contrato do "driver de recorte" + helpers puros (sem React/Supabase, testáveis).
//
// A tela comum (`ExportarDados.tsx`) cuida do que é IGUAL em todo tipo: seletor de TIPO, colunas (catálogo do tipo), níveis,
// prévia (uma aba por nível marcado, quando são 2 ou mais) e Baixar. O que muda por tipo é o RECORTE (os filtros: produto = coleção+subcoleção; tecido = categoria;
// aviamento = categoria+material; insumo = tipo) e a RPC — isso mora no driver do tipo (`drivers/<tipo>.tsx`).
import type { ReactNode } from "react";
import type { TipoExport, CampoExport } from "@/lib/exportar/campos-por-tipo";
import type { DadosExport } from "@/lib/integracao/export";
import type { EstilosExport } from "@/lib/integracao/export-estilo";
import { nomeArquivoExport } from "@/lib/nome-arquivo-export";

export type { TipoExport };

/** Sentinela "todos" dos filtros novos (tecido/aviamento/insumo). Espelho do `TODAS_COLECOES` do produto
 *  (o produto segue com o próprio valor `"__todas_colecoes__"` guardado nas prefs dos usuários — não mudar). */
export const SENTINELA_TODOS = "__todos__" as const;

/** Resposta da RPC de export: o formato de `baixarExport` + o total de itens do recorte. `rotulosExtras` (opcional): o cabeçalho das colunas que o servidor não conhece e o
 *  driver montou (hoje as colunas por etapa do nível "5. SLA por etapa" do Produto: `sla__<etapa>__<parte>` → "Tempo em produção — dias"); a tela os soma ao mapa de rótulos do tipo
 *  na prévia e no arquivo. */
export type RespostaExport = DadosExport & { total: number; rotulosExtras?: Record<string, string> };

/** Filtro de recorte → o que a RPC recebe: vazio/sentinela = `null` (SQL: "todos"); um id passa como veio. */
export function idParaRpc(v: string | null | undefined): string | null {
  return v && v !== SENTINELA_TODOS ? v : null;
}

/** Lê a resposta de `exportar_tecidos/_aviamentos/_insumos` (jsonb) para o formato de `baixarExport`; campo ausente = vazio. */
export function lerRespostaExport(data: unknown): RespostaExport {
  const d = (data ?? {}) as Partial<RespostaExport>;
  return {
    colunas: Array.isArray(d.colunas) ? d.colunas : [],
    total: typeof d.total === "number" ? d.total : 0,
    niveis: d.niveis && typeof d.niveis === "object" ? d.niveis : {},
  };
}

/** Os 4 tipos do seletor, na ordem em que aparecem. */
export const TIPOS_EXPORT: { valor: TipoExport; rotulo: string }[] = [
  { valor: "produto", rotulo: "Produto" },
  { valor: "tecido", rotulo: "Tecido" },
  { valor: "aviamento", rotulo: "Aviamento" },
  { valor: "insumo", rotulo: "Insumo" },
];

/** Tipo salvo na pref (array de 1) → tipo válido. Vazio/desconhecido = "produto" (o padrão). */
export function tipoValido(pref: string[]): TipoExport {
  const v = pref[0];
  return TIPOS_EXPORT.find((t) => t.valor === v)?.valor ?? "produto";
}

/** Regra (espelho da coleção do produto): vazio = null (nada escolhido); sentinela vale sempre;
 *  um id só vale se ainda está na lista carregada. */
export function valorFiltroValido(pref: string[], opcoes: { id: string }[]): string | null {
  const v = pref[0];
  if (!v) return null;
  if (v === SENTINELA_TODOS) return SENTINELA_TODOS;
  return opcoes.some((o) => o.id === v) ? v : null;
}

const PREFIXO_ARQUIVO_EXPORT: Record<TipoExport, string> = {
  produto: "produtos",
  tecido: "tecidos",
  aviamento: "aviamentos",
  insumo: "insumos",
};

/** Nome-base padronizado (E6) por tipo: `<tipo>-AAAAMMDD-HHMM` no fuso da loja (sem extensão; `baixarExport` acrescenta `.csv`/`.xlsx`). */
export function nomeBaseArquivo(
  tipo: TipoExport,
  _filtros?: {
    colecao?: string | null; subcolecao?: string | null; // produto (mantido na assinatura para compatibilidade dos drivers)
    categoria?: string | null; material?: string | null; // tecido · aviamento
    tipo?: string | null;                                  // insumo
  },
  agora?: Date,
  timeZone?: string,
): string {
  return nomeArquivoExport(PREFIXO_ARQUIVO_EXPORT[tipo], undefined, agora, timeZone);
}

/** Nível do arquivo (1 = cabeçalho/pai). `ajuda` é o texto cinza ao lado do checkbox. `marcaColunasProprias`: nível com colunas só dele (ex.: as `mov_*` do produto
 *  "4. Movimentações"): ao MARCAR o nível no Exportar, a tela marca no mesmo clique essas colunas (`marcacaoAoLigarNivel`) e, se nenhuma delas estiver marcada, a
 *  aba do nível avisa e oferece marcá-las (`nivelSemColunaPropria`). Desmarcar o nível não desmarca coluna. Default: não marca. */
export type NivelExport = { valor: string; rotulo: string; ajuda?: string; marcaColunasProprias?: boolean };

/** O que o Baixar entrega ao `prepararArquivo` do driver: a resposta da RPC sem limite, os níveis marcados e as colunas que foram à RPC. */
export type ContextoArquivo = { dados: RespostaExport; niveisSel: string[]; colunas: string[] };

/** O que a prévia entrega à porta `linhasDaPrevia` do driver: o nível que ela mostra (o da aba escolhida; sem abas, o único marcado), as linhas dele, as colunas que foram à RPC e os níveis marcados. */
export type ContextoPrevia = { nivel: string; linhas: Record<string, unknown>[]; colunas: string[]; niveis: string[] };

/** O que o `prepararArquivo` devolve ao Baixar: os dados que viram arquivo (o driver pode trocá-los) e, se quiser, a porta de estilos do `baixarExport` e
 *  a extensão forçada (`forcarXlsx`: cor só existe em Excel, então com estilo o arquivo sai .xlsx mesmo com 1 aba). Sem nada = o arquivo de sempre. */
export type ArquivoPreparado = { dados: RespostaExport; estilos?: EstilosExport; forcarXlsx?: boolean };

/**
 * O driver NÃO conseguiu preparar o arquivo (ex.: não leu a lista de obrigatórios): o Baixar para ali, NADA é baixado, e o toast usa `fallback` (o texto
 * do passo que falhou, em PT) quando a `causa` não tem tradução própria — `mensagemErro(causa, fallback)`. Falha real do sistema: a `causa` crua continua
 * indo ao console em DEV (por isso NÃO é uma `RecusaEsperadaError`).
 */
export class ArquivoNaoPreparadoError extends Error {
  readonly causa: unknown;
  readonly fallback: string;
  constructor(causa: unknown, fallback: string) {
    super(fallback);
    this.name = "ArquivoNaoPreparadoError";
    this.causa = causa;
    this.fallback = fallback;
  }
}

/** O que o hook `useRecorte()` do driver devolve para a tela comum: o estado do recorte já resolvido (prefs + listas do servidor). */
export type RecorteAtivo = {
  /** Os seletores de filtro (a seção "1. Recorte"). */
  filtros: ReactNode;
  /** Algum recorte escolhido? (vazio NUNCA vira "todos"; "todos" é escolha explícita). Sem isso: Baixar desabilitado e nada é consultado. */
  escolhido: boolean;
  /** Listas dependentes do recorte já chegaram? (a prévia espera, senão consultaria com o filtro errado). */
  pronta: boolean;
  /** Parte da queryKey da prévia que vem do recorte (a tela soma `["exportar-previa", tenantId, …isto, colunas, níveis]`). */
  chave: unknown[];
  /** Texto da prévia enquanto `escolhido` for false. */
  avisoSemRecorte: string;
  /** Se uma lista dependente do recorte falhou: texto no lugar da prévia (senão null). */
  avisoDependenciaErro: string | null;
  /** Chama a RPC do tipo. `limite` conta ITENS do tipo (produtos/tecidos…), `null` = sem limite (Baixar). `offset` (itens a pular, default 0) só vale em driver com `suportaOffset`; os demais o ignoram.
   *  `agrupar` (só driver com `suportaAgrupar`): true = nível SKU com 1 linha por conjunto (o servidor agrupa e pagina por conjunto); os demais o ignoram. */
  chamarRpc: (campos: string[], niveis: string[], limite: number | null, offset?: number, agrupar?: boolean) => Promise<RespostaExport>;
  /** A RPC do tipo aceita `_offset`? (hoje só o produto). Sem isso a prévia NÃO mostra a navegação de páginas. Default false. */
  suportaOffset?: boolean;
  /** A RPC do tipo aceita agrupar por conjunto (Produto Relacionado)? (hoje só o produto). Sem isso a tela NÃO mostra o toggle Separados/Agrupados. Default false. */
  suportaAgrupar?: boolean;
  /** Nome-base do arquivo a baixar (sem extensão). */
  nomeBaseArquivo: (timeZone?: string) => string;
  /** Opções do ARQUIVO do tipo (seção "4. Arquivo" do Configurar; ex.: o checkbox "Destacar em vermelho" do produto). Só é mostrada no modo `exportar` (a
   *  Visão Geral não baixa nada). Sem isso a seção não existe. */
  opcoesArquivo?: ReactNode;
  /** Roda no Baixar com os dados JÁ lidos e ANTES de gerar o arquivo: o tipo pode buscar o que falta, trocar os dados e/ou plugar estilos (`ArquivoPreparado`).
   *  Se falhar, lance `ArquivoNaoPreparadoError`: nada é baixado e o toast explica. Sem isso o arquivo sai como sempre. Genérico de propósito: o tecido por mês
   *  usa a mesma porta. */
  prepararArquivo?: (ctx: ContextoArquivo) => Promise<ArquivoPreparado>;
  /** Aviso curto que a tela mostra ACIMA da tabela da prévia, para as colunas e os níveis marcados (já só as colunas visíveis): o tipo avisa o que ficaria vazio ou o que
   *  não se soma (ex.: o tecido por mês, que repete Estoque, CQ e Compras em cada linha, e o Nº do pedido que sairia vazio). A porta NÃO sabe qual aba a prévia mostra (só as
   *  colunas e os níveis marcados), então o aviso vale para a montagem inteira. `previa` = o recorte da prévia (`total` de itens do recorte × `limite` que ela traz): com
   *  `total > limite` a prévia é CORTADA e o tipo pode avisar o que isso muda. `null` = nenhum aviso. Sem isso a tela não mostra nada. */
  avisoPrevia?: (colunas: string[], niveis: string[], previa?: { total: number; limite: number }) => string | null;
  /** PORTA DA PRÉVIA: o tipo ajusta as linhas que a tabela mostra (ex.: o tecido por mês ACHATA a aba “Até variante” em 1 linha por variante e mês, pela mesma conta do arquivo).
   *  Recebe o nível que a prévia mostra (o da aba escolhida), as linhas dele, as colunas marcadas e os níveis marcados; devolve as linhas finais (sem mutar). Não altera a contagem
   *  “Mostrando N … de M” (conta ITENS do tipo, não linhas). Sem isso a prévia mostra as linhas do servidor como vieram. */
  linhasDaPrevia?: (ctx: ContextoPrevia) => Record<string, unknown>[];
  /** Linhas que a tabela da prévia DESTACA (fundo neutro do tema + negrito). Nenhum tipo usa hoje (as linhas de total do tecido por mês saíram no pos-f); a porta fica no contrato e na
   *  `PreviaTabela`. Aplica-se às linhas finais (as de `linhasDaPrevia`). Sem isso nenhuma linha é destacada. */
  destaqueLinha?: (linha: Record<string, unknown>) => boolean;
};

/** Contrato do driver de recorte: um por tipo (produto na Task 4; tecido/aviamento/insumo na Task 5). */
export type DriverRecorte = {
  tipo: TipoExport;
  /** Colunas marcáveis do tipo (catálogo, na ordem do arquivo). */
  catalogo: readonly CampoExport[];
  /** Níveis do arquivo: produto 3 (pai/cor/tamanho), demais 2 (cabeçalho/variante). */
  niveis: NivelExport[];
  /** Mapa nível → nome da aba do Excel (passado ao `baixarExport`). */
  nomeAba: Record<string, string>;
  /** Tela das prefs de colunas/níveis (`useUserPref("export", prefScreen, …)`). Produto = "integracao" (histórico, não mudar). */
  prefScreen: string;
  /** Legenda da etiqueta "só variante" das colunas de variante (o que o tipo chama de cabeçalho/variante); a tela a mostra só com coluna de variante
   *  VISÍVEL. O produto não usa: tem a legenda das etiquetas SKU/Cor. */
  avisoVariante?: string;
  /** Como a tela chama o item do tipo (prévia, toast, "nenhum … neste recorte"). */
  item: { um: string; varios: string };
  /** Hook do recorte (usa as prefs/queries próprias do tipo). Chamado SEMPRE dentro de um componente com `key={tipo}`. Recebe os níveis marcados (ex.: Tecido exibe o filtro de Entrada só com a Base plana ativa). */
  useRecorte: (niveisSel?: string[]) => RecorteAtivo;
};
