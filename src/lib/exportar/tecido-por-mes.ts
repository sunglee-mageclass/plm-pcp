// Exportar dados › Tecido POR MÊS (e por pedido) — o lado do ARQUIVO e da PRÉVIA. Funções PURAS (sem React/Supabase), plugadas pelo driver do tecido.
//
// O banco (`_exportar_tecidos_core`, migrations 20261231110000, 111000, 112000 e 900000) é quem monta as linhas de mês e de pedido e marca TODA linha, no modo por
// mês, com a meta `_linha` (artigo | variante | mes | pedido) e `_tipo` (Tecido | Forro | Entretela | Sem uso nas fichas). O servidor não muda; aqui o front monta o formato
// final, "1 linha por variante × mês, sem buraco e sem linha de total" (pos-f, Task 3):
//   - `achatarTecidoPorMes`: cada linha de mês vira uma linha COMPLETA — o cadastro, o Estoque, o CQ e as Compras da variante + o Mês, o Ano, o Recebido e o A receber DAQUELE
//     mês (e o Nº do pedido e a Entrada do mês, quando o servidor manda as linhas de pedido). Saem as linhas de artigo, de variante e de pedido. Não há subtotal, total, cor nem
//     negrito: a Tabela Dinâmica e o filtro do Excel leem a tabela direto, sem linha para excluir. Quem não teve movimento (variante ou tecido sem mês) não some: sai 1 linha
//     com Mês = Ano = "Sem movimento";
//   - a MESMA função monta o arquivo (aba "Até variante", pelo `prepararArquivo` do driver) e a prévia (aba do nível 2, `linhasDaPreviaTecido`): fonte única;
//   - Estoque, CQ e Compras (`COLUNAS_REPETIDAS_TECIDO`) REPETEM o valor da variante em toda linha dela: é o total da cor, não do mês (somá-las na Tabela Dinâmica duplica).
//     `avisoPreviaTecido` avisa isso quando alguma está marcada. Recebido e A receber SOMAM: fecham com os da variante.

type Linha = Record<string, unknown>;

/**
 * As 5 colunas da ENTRADA da OC (20261231260000): texto/mês/ano da OC, só com valor nas linhas de PEDIDO (o servidor as devolve `null` nas de artigo, variante e mês).
 * Lista explícita (não derivada do catálogo) e conferida contra ele no teste; nenhuma soma, nenhuma é gatilho de modo.
 */
export const COLUNAS_ENTRADA_TECIDO = ["oc_entrada", "oc_entrada_colecao", "oc_entrada_subcolecao", "oc_entrada_mes", "oc_entrada_ano"] as const;

/**
 * As colunas que, no modo por mês, REPETEM o valor da variante em toda linha dela: Estoque, CQ e Compras (menos o Nº do pedido e a Entrada, que são os do mês) são o total da
 * cor, não do mês. Recebido e A receber não entram: são os do mês e fecham com os da variante. Lista explícita, conferida contra o catálogo no teste.
 */
export const COLUNAS_REPETIDAS_TECIDO = [
  "est_fisico_m", "est_previsto_m", "est_reservado_m", "cq_ok_m", "cq_pendente_m", "cq_alerta_m", "oc_pedido_m", "oc_qtd", "oc_cancelado_m", "oc_ultima_entrega",
] as const;

/** Mês e Ano de quem não teve movimento nenhum: a variante (ou o tecido sem variante) não some do arquivo. */
export const ROTULO_SEM_MOVIMENTO = "Sem movimento";
/** O que o servidor põe em Mês da linha de diferença de rolo (e `""` em Ano); no arquivo vale Mês = Ano = isto, e o Nº do pedido dela também. */
const ROTULO_AJUSTE_DE_ROLO = "Ajuste de rolo";
/** As colunas que o mês pode trocar na linha da variante: só as que existirem na linha de mês. */
const COLUNAS_DO_MES = ["mes", "ano", "oc_recebido_m", "oc_a_receber_m"] as const;
/** As colunas de pedido: o Nº do pedido e as 5 da Entrada (os valores do MÊS vêm das linhas `pedido` logo depois da linha de mês). */
const COLUNAS_DO_PEDIDO = ["oc_numero_pedido", ...COLUNAS_ENTRADA_TECIDO] as const;

const marcou = (colunas: readonly string[], chave: string) => colunas.includes(chave);
const marcouMedida = (colunas: readonly string[]) => marcou(colunas, "oc_recebido_m") || marcou(colunas, "oc_a_receber_m");
const marcouEntrada = (colunas: readonly string[]) => COLUNAS_ENTRADA_TECIDO.some((k) => marcou(colunas, k));
const marcouRepetida = (colunas: readonly string[]) => COLUNAS_REPETIDAS_TECIDO.some((k) => marcou(colunas, k));
const tem = (l: Linha, k: string) => Object.prototype.hasOwnProperty.call(l, k);

/**
 * MODO POR MÊS — espelho EXATO do gatilho `v_mes` do servidor: nível 2 marcado + Mês + Ano + (Recebido e/ou A receber). Só nele o servidor devolve as linhas de
 * mês, ordena por Tipo e põe a meta `_linha`/`_tipo`; só nele a aba do nível 2 sai achatada (1 linha por variante e mês). (Pedido NÃO é gatilho: ele nem aparece mais na tela.)
 */
export function modoPorMes(colunas: readonly string[], niveis: readonly string[]): boolean {
  return niveis.includes("2") && marcou(colunas, "mes") && marcou(colunas, "ano") && marcouMedida(colunas);
}

/** MODO POR PEDIDO — espelho do gatilho `v_ped` do servidor: nível 2 + Nº do pedido + (Recebido e/ou A receber). Mês e Ano são indiferentes. */
export function modoPorPedido(colunas: readonly string[], niveis: readonly string[]): boolean {
  return niveis.includes("2") && marcou(colunas, "oc_numero_pedido") && marcouMedida(colunas);
}

/** No formato por mês, Estoque, CQ e Compras se repetem em cada linha da variante: o total da cor, não do mês. Aparece quando alguma delas está marcada. */
export const AVISO_MES_VALORES_REPETIDOS =
  "No formato por mês, Estoque, CQ e Compras se repetem em cada linha: são o total da cor, não do mês. Na Tabela Dinâmica, não some essas colunas (use Máximo ou Média).";
/** Nº do pedido marcado e a prévia mostrando um nível em que ele NÃO tem valor (só o Cabeçalho marcado, ou o Cabeçalho junto do modo por pedido). */
export const AVISO_PEDIDO_SO_NIVEL_2 = "O Nº do pedido aparece só no nível “Até variante”.";
/** Nº do pedido marcado com o nível “Até variante”, mas sem Recebido nem A receber: a coluna sairia vazia. */
export const AVISO_PEDIDO_SEM_MEDIDA = "O Nº do pedido só aparece com Recebido e/ou A receber marcados.";
/** Alguma coluna da Entrada marcada FORA do modo por pedido (nível “Até variante” + Nº do pedido + Recebido e/ou A receber): ela só tem valor com os pedidos, então a prévia mostraria a coluna vazia. */
export const AVISO_ENTRADA_SO_PEDIDO = "As colunas de Entrada só têm valor nas linhas de pedido: marque também o Nº do pedido, Recebido e/ou A receber, no nível “Até variante”.";

/**
 * Aviso(s) da prévia do tecido (puro; o driver o pluga em `avisoPrevia`). Vários podem valer juntos e saem em um texto só, na ordem abaixo. A porta não sabe QUAL aba a
 * prévia mostra (só as colunas e os níveis marcados), então cada aviso vale para a montagem inteira:
 * - MODO POR MÊS: `AVISO_MES_VALORES_REPETIDOS`, e só quando alguma coluna de Estoque, CQ ou Compras (`COLUNAS_REPETIDAS_TECIDO`) está marcada. Não há mais cor, total,
 *   “CSV sem cor” nem “a prévia mostra o Cabeçalho” a explicar: a prévia tem uma aba por nível e a do nível 2 é o que o arquivo leva. Nesse modo o Nº do pedido vale (é o do mês) em
 *   “Até variante”; com o “Cabeçalho” marcado junto avisa `AVISO_PEDIDO_SO_NIVEL_2` (a aba do Cabeçalho sai com a coluna em branco).
 * - Nº DO PEDIDO marcado FORA do modo por mês: fora do modo por pedido, por que a coluna sairia vazia; DENTRO dele, com o “Cabeçalho” marcado, a prévia pode mostrar um nível em
 *   que a coluna é sempre vazia.
 * - ENTRADA (qualquer das 5 colunas `oc_entrada*`) marcada sem o Nº do pedido (fora do modo por pedido): sem os pedidos a coluna sairia vazia. Vale também no modo por mês.
 */
export function avisoPreviaTecido(colunas: readonly string[], niveis: readonly string[]): string | null {
  // Base plana ("3") sozinha: tabela 100% plana (sem modo por mês, e Nº do pedido + Entrada sempre têm valor nela).
  if (niveis.length > 0 && niveis.every((n) => n === "3")) return null;
  const partes: string[] = [];
  const porMes = modoPorMes(colunas, niveis);
  if (porMes && marcouRepetida(colunas)) partes.push(AVISO_MES_VALORES_REPETIDOS);
  if (marcou(colunas, "oc_numero_pedido")) {
    // No modo por mês (nível 2 + Mês + Ano + medida) o Nº do pedido TEM valor na aba "Até variante" (é o do mês), então `modoPorPedido` também vale e o único aviso possível é o do
    // "Cabeçalho" marcado junto: a aba dele não tem Nº do pedido, e a porta não sabe qual aba a prévia mostra (o texto vale para qualquer aba: o valor só existe no nível 2).
    if (!modoPorPedido(colunas, niveis)) {
      if (!niveis.includes("3")) partes.push(niveis.includes("2") ? AVISO_PEDIDO_SEM_MEDIDA : AVISO_PEDIDO_SO_NIVEL_2);
    } else if (niveis.includes("1")) partes.push(AVISO_PEDIDO_SO_NIVEL_2);
  }
  if (marcouEntrada(colunas) && !modoPorPedido(colunas, niveis) && !niveis.includes("3")) partes.push(AVISO_ENTRADA_SO_PEDIDO);
  return partes.length > 0 ? partes.join(" ") : null;
}

/** O valor como texto aparado ("" para nulo/vazio): é o que a junção de pedidos do mês compara e junta. */
const texto = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

/** Os valores distintos, não vazios, na ordem em que aparecem, juntos por ", " (`null` se não sobrou nenhum). */
function valoresDistintos(pedidos: readonly Linha[], chave: string): string | null {
  const vistos: string[] = [];
  for (const p of pedidos) {
    const v = texto(p[chave]);
    if (v !== "" && !vistos.includes(v)) vistos.push(v);
  }
  return vistos.length > 0 ? vistos.join(", ") : null;
}

/** Uma linha de mês já completa: a base (variante ou tecido) + o mês + os pedidos dele. Objeto novo; nunca muta a base nem a linha de mês. */
function linhaDoMes(base: Linha, mes: Linha, pedidos: readonly Linha[]): Linha {
  const l: Linha = { ...base };
  // só as 4 chaves do mês, e só as que o servidor mandou na linha de mês: ela vem com TODAS as outras colunas `null` e não pode apagar o cadastro da variante
  for (const k of COLUNAS_DO_MES) if (tem(mes, k)) l[k] = mes[k];
  if (mes.mes === ROTULO_AJUSTE_DE_ROLO) {
    // o servidor manda Ano `""`; no arquivo o Mês e o Ano dizem o mesmo (como "Sem data"), e o Nº do pedido, igual ao modo por pedido (se a coluna foi marcada)
    l.mes = ROTULO_AJUSTE_DE_ROLO;
    l.ano = ROTULO_AJUSTE_DE_ROLO;
    if (tem(base, "oc_numero_pedido")) l.oc_numero_pedido = ROTULO_AJUSTE_DE_ROLO;
  } else if (pedidos.length > 0) {
    for (const k of COLUNAS_DO_PEDIDO) if (pedidos.some((p) => tem(p, k))) l[k] = valoresDistintos(pedidos, k);
  }
  l._linha = "mes";
  return l;
}

/** Quem não teve movimento: a própria base (variante ou tecido) com Mês = Ano = "Sem movimento". */
const linhaSemMovimento = (base: Linha): Linha => ({ ...base, mes: ROTULO_SEM_MOVIMENTO, ano: ROTULO_SEM_MOVIMENTO, _linha: "mes" });

/**
 * ACHATA a aba do nível 2 do modo por mês: as linhas do servidor (artigo, variante, mês e pedido, nessa ordem) viram 1 linha por variante e mês, na mesma ordem.
 * - Cada linha `_linha === "mes"` copia TODAS as chaves da última linha de variante e troca só Mês, Ano, Recebido e A receber (as que existirem na linha de mês).
 *   Estoque, CQ e Compras (`COLUNAS_REPETIDAS_TECIDO`) saem com o valor da variante em toda linha: é o total da cor.
 * - Nº do pedido e as 5 da Entrada: os valores distintos e não vazios das linhas `pedido` que vêm logo depois da linha de mês, juntos por ", " (o `(sem nº)` do servidor entra
 *   como qualquer valor; nenhum valor = `null`). Mês sem linha de pedido: o valor da variante (hoje vazio). Na linha “Ajuste de rolo”, Nº do pedido = “Ajuste de rolo”.
 * - Variante sem nenhuma linha de mês, e tecido sem nenhuma variante, NÃO somem: 1 linha com as chaves deles e Mês = Ano = “Sem movimento”.
 * - Saem as linhas `artigo`, `variante` e `pedido`; não há subtotal nem total; toda linha do resultado leva `_linha: "mes"` (e o `_tipo` da variante).
 * - “Sem data” e “Ajuste de rolo” ficam (Mês e Ano iguais). Nenhuma linha com a meta `_linha` (banco velho, ou o espelho do gatilho divergiu do SQL): as linhas voltam como
 *   vieram. Não muta a entrada (ela vem do cache do React Query).
 */
export function achatarTecidoPorMes(linhas: readonly Linha[]): Linha[] {
  if (!linhas.some((l) => typeof l._linha === "string")) return [...linhas];
  const saida: Linha[] = [];
  let artigo: Linha | null = null;
  let variantesDoArtigo = 0;
  let variante: Linha | null = null;
  let meses: { linha: Linha; pedidos: Linha[] }[] = [];

  const fecharVariante = () => {
    if (variante !== null) {
      if (meses.length === 0) saida.push(linhaSemMovimento(variante));
      else for (const m of meses) saida.push(linhaDoMes(variante, m.linha, m.pedidos));
    }
    variante = null;
    meses = [];
  };
  const fecharArtigo = () => {
    fecharVariante();
    if (artigo !== null && variantesDoArtigo === 0) saida.push(linhaSemMovimento(artigo));
    artigo = null;
    variantesDoArtigo = 0;
  };

  for (const l of linhas) {
    if (l._linha === "artigo") { fecharArtigo(); artigo = l; }
    else if (l._linha === "variante") { fecharVariante(); variante = l; variantesDoArtigo++; }
    else if (l._linha === "mes") {
      if (variante !== null) meses.push({ linha: l, pedidos: [] });
      else saida.push({ ...l, _linha: "mes" }); // mês solto, sem variante antes dele: segue como veio (nada some)
    } else if (l._linha === "pedido") meses[meses.length - 1]?.pedidos.push(l);
  }
  fecharArtigo();
  return saida;
}

/**
 * As linhas que a PRÉVIA do tecido mostra. A aba do nível 2 no modo por mês = `achatarTecidoPorMes` (a MESMA conta do arquivo); qualquer outra aba (Cabeçalho = nível 1,
 * Base plana = nível 3) e qualquer montagem fora do modo por mês = as linhas do servidor, como vieram. `nivel` = o nível da aba que a prévia mostra; `colunas`/`niveis` = a
 * marcação (a mesma que vai à RPC). Não muta a entrada.
 */
export function linhasDaPreviaTecido(ctx: { nivel: string; linhas: Linha[]; colunas: readonly string[]; niveis: readonly string[] }): Linha[] {
  return ctx.nivel === "2" && modoPorMes(ctx.colunas, ctx.niveis) ? achatarTecidoPorMes(ctx.linhas) : ctx.linhas;
}
