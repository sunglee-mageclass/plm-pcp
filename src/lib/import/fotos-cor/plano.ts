// Plano puro do Importar fotos por cor: separa o que vai ser gravado (casadas) do que fica de fora (com motivo).
// Sem rede, sem tela, sem relógio: a mesma entrada dá sempre o mesmo plano. Quem lê o servidor é o `estado-cores.ts`.
//
// Ordem por arquivo (a ordem das checagens é a precedência dos motivos):
//   1. o arquivo em si, pelo nome e pelo mime: `nao_imagem` → `formato_nao_suportado` → `grande_demais`;
//   2. o casamento do nome com o SKU até a cor (`casarNomeArquivo`): sem SKU, ambíguo, SKU repetido e reprovado
//      nunca viram foto gravada;
//   3. a cor no estado do servidor: `cor_nao_encontrada` → `cor_repetida_no_produto` → `ja_tinha_foto`. Produto que não
//      está no estado conta como "cor não encontrada": uma leitura que não veio NUNCA vira "cor sem foto" (P-57);
//   4. só as fotos de cores livres entram nos grupos por `chaveAlvo` (modelo + variante + cor + apelido), e cada grupo
//      elege um vencedor: o de nome mais limpo (resto menor depois do SKU), ou o que o usuário escolheu;
//   5. `desmarcados`: se o vencedor foi desmarcado, a cor fica sem foto e NENHUM outro arquivo é promovido.
import { chaveVariante } from "@/lib/armario/variante-chave";
import { casarNomeArquivo, EXTENSOES_IMAGEM, type IndiceSku } from "./casar";
import type {
  AlvoCor,
  ArquivoEntrada,
  ItemCatalogo,
  LinhaAGravar,
  Motivo,
  PlanoFotos,
  VarianteServidor,
} from "./tipos";

/** Limites do lote (decisão 5): quantidade, tamanho por foto e extensões que a gravação aceita. */
export const LIMITES: { maxArquivos: number; maxBytes: number; extensoes: readonly string[] } = {
  maxArquivos: 500,
  maxBytes: 20 * 1024 * 1024,
  extensoes: ["jpg", "jpeg", "png", "webp"],
};

const MIB = 1024 * 1024;
const PREFIXO_MIME_IMAGEM = "image/";

/** Extensão do nome em minúsculas e sem o ponto (`""` se não há ponto). */
function extensaoDoNome(nome: string): string {
  const t = nome.trim();
  const i = t.lastIndexOf(".");
  return i < 0
    ? ""
    : t
        .slice(i + 1)
        .trim()
        .toLowerCase();
}

/**
 * Rótulo (só de exibição) do formato recusado, a partir do subtipo do mime: `svg+xml` → `SVG`, `+xml` → `XML`,
 * `png+zip` → `PNG+ZIP` (a parte antes do `+` seria `PNG`, que a loja aceita: "Formato PNG não aceito" não faria sentido).
 * Vazio = não há o que mostrar; quem chama trata como "não é imagem".
 */
function rotuloDoSubtipo(subtipo: string): string {
  const [base, ...sufixos] = subtipo.split("+");
  const antes = base.trim();
  if (sufixos.length === 0) return antes.toUpperCase();
  if (antes === "") return sufixos.join("+").trim().toUpperCase();
  if (LIMITES.extensoes.includes(antes)) return subtipo.trim().toUpperCase();
  return antes.toUpperCase();
}

/**
 * Checa o arquivo em si, antes de qualquer casamento. FECHA POR PADRÃO: só passa o que é claramente JPG, PNG ou
 * WEBP. A precedência é a ordem das regras:
 *  - `nao_imagem`: arquivo vazio (0 bytes: não há o que gravar, qualquer que seja o nome e o mime); com mime informado,
 *    não é `image/<subtipo>` (sem `image/`, ou com o subtipo vazio: `image/`, `image/;q=1`); sem mime, a extensão não
 *    é de imagem. Só os parâmetros `;…` do mime são descartados;
 *  - `formato_nao_suportado`: a extensão é de imagem, mas fora da lista (HEIC, GIF…), OU o subtipo COMPLETO do mime não
 *    está na lista (`svg+xml`, `png+zip`, `heic`, `pjpeg`: um sufixo `+…` nunca é cortado para "parecer" aceito).
 *    Nome sem extensão ou com extensão desconhecida passa se o mime for de um formato aceito;
 *  - `grande_demais`: acima de `maxBytes` (exatamente 20 MB passa). O `mb` do aviso arredonda PARA CIMA, para nunca
 *    ler "Arquivo de 20 MB — o limite é 20 MB".
 * Aceito de propósito (ruling): um `.exe` ou `.pdf` com mime `image/png|jpeg|webp` forjado passa por aqui. O navegador
 * deriva o mime da extensão, então isso só acontece com arquivo forjado. Esta checagem não lê os bytes: a barreira
 * contra o arquivo que não é imagem de verdade (HEIC renomeado para .jpg, JPEG corrompido, forjado) é a checagem da
 * ASSINATURA do arquivo (JPEG, PNG ou WEBP) em `gravar.ts`, que roda antes do upload.
 */
function checarArquivo(a: ArquivoEntrada): Motivo | null {
  if (a.bytes <= 0) return { codigo: "nao_imagem" };
  const ext = extensaoDoNome(a.nome);
  const mime = (a.mime ?? "").trim().toLowerCase();
  const extEhImagem = EXTENSOES_IMAGEM.includes(ext);

  let subtipo = "";
  if (mime !== "") {
    const essencia = mime.split(";")[0].trim();
    if (!essencia.startsWith(PREFIXO_MIME_IMAGEM)) return { codigo: "nao_imagem" };
    subtipo = essencia.slice(PREFIXO_MIME_IMAGEM.length);
    if (subtipo === "") return { codigo: "nao_imagem" };
  } else if (!extEhImagem) {
    return { codigo: "nao_imagem" };
  }

  if (extEhImagem && !LIMITES.extensoes.includes(ext)) {
    return { codigo: "formato_nao_suportado", extensao: ext.toUpperCase() };
  }
  if (subtipo !== "" && !LIMITES.extensoes.includes(subtipo)) {
    const rotulo = rotuloDoSubtipo(subtipo);
    if (rotulo === "") return { codigo: "nao_imagem" };
    return { codigo: "formato_nao_suportado", extensao: rotulo };
  }

  if (a.bytes > LIMITES.maxBytes) return { codigo: "grande_demais", mb: Math.ceil(a.bytes / MIB) };
  return null;
}

type Classificado =
  | { tipo: "fora"; motivo: Motivo }
  | { tipo: "casou"; item: ItemCatalogo; resto: string };

/** Etapas 1 e 2 de um arquivo: a checagem do arquivo e o casamento do nome. Fonte única de `montarPlano` e `modelosCasados`. */
function classificar(a: ArquivoEntrada, indice: IndiceSku): Classificado {
  const recusa = checarArquivo(a);
  if (recusa) return { tipo: "fora", motivo: recusa };

  const r = casarNomeArquivo(a.nome, indice);
  switch (r.tipo) {
    case "casou":
      return { tipo: "casou", item: r.item, resto: r.resto };
    case "sem_sku":
      return { tipo: "fora", motivo: { codigo: "sem_sku" } };
    case "ambiguo":
      return { tipo: "fora", motivo: { codigo: "ambiguo", candidatos: r.candidatos } };
    case "sku_repetido":
      return { tipo: "fora", motivo: { codigo: "sku_repetido", itens: r.itens } };
    case "reprovado":
      return { tipo: "fora", motivo: { codigo: "reprovado", item: r.item } };
    default: {
      const _exaustivo: never = r;
      return _exaustivo;
    }
  }
}

/**
 * Ids dos produtos (sem repetir, na ordem em que aparecem no lote) dos arquivos que passam na checagem do arquivo E
 * casam com um SKU ativo. São exatamente os produtos cujo estado `montarPlano` consulta: é o que a tela manda ler.
 */
export function modelosCasados(arquivos: ArquivoEntrada[], indice: IndiceSku): string[] {
  const ids = new Set<string>();
  for (const a of arquivos) {
    const c = classificar(a, indice);
    if (c.tipo === "casou") ids.add(c.item.modeloId);
  }
  return [...ids];
}

const temFoto = (v: VarianteServidor): boolean =>
  typeof v.foto_path === "string" && v.foto_path.trim() !== "";

/** Ordem alfabética do português, com números pelo valor (IMG_9 antes de IMG_10) e sem diferenciar caixa nem acento. */
const compararNomes = (a: string, b: string): number =>
  a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
const compararTexto = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

type NoGrupo = { id: string; nome: string; item: ItemCatalogo; resto: string };
type Grupo = { alvo: AlvoCor; arquivos: NoGrupo[] };

/** Quem fica com a cor: o resto menor depois do SKU (o nome mais limpo); empate pelo nome em ordem alfabética, depois pelo id. */
const comparaVencedor = (x: NoGrupo, y: NoGrupo): number =>
  x.resto.length - y.resto.length || compararNomes(x.nome, y.nome) || compararTexto(x.id, y.id);

/**
 * Monta o plano do lote. `estado` é o que `carregarEstadoCores` leu (um item por produto de `modelosCasados`).
 *  - `escolhas.escolhido`: `chaveAlvo → id do arquivo` que o usuário prefere para aquela cor (id que não é da cor é ignorado);
 *  - `escolhas.desmarcados`: ids que o usuário mandou não importar; vale só para quem seria gravado.
 *
 * Ordem do resultado: `aGravar` segue a ordem em que cada cor apareceu pela 1ª vez no lote (não muda quando o
 * usuário troca o vencedor); `deFora` sai ordenado por código do motivo, depois por nome, depois por id.
 */
export function montarPlano(
  arquivos: ArquivoEntrada[],
  indice: IndiceSku,
  estado: Map<string, VarianteServidor[]>,
  escolhas: { escolhido?: Map<string, string>; desmarcados?: Set<string> } = {},
): PlanoFotos {
  const deFora: PlanoFotos["deFora"] = [];
  const grupos = new Map<string, Grupo>();

  for (const a of arquivos) {
    const c = classificar(a, indice);
    if (c.tipo === "fora") {
      deFora.push({ arquivoId: a.id, nome: a.nome, motivo: c.motivo });
      continue;
    }
    const { item, resto } = c;

    // A cor do produto no servidor: casa por cor E apelido (AZUL e AZUL/INDIGO são cores diferentes).
    const candidatas = (estado.get(item.modeloId) ?? []).filter(
      (v) => v.cor_id === item.corId && (v.cor_apelido_id ?? null) === (item.corApelidoId ?? null),
    );
    if (candidatas.length === 0) {
      deFora.push({
        arquivoId: a.id,
        nome: a.nome,
        motivo: { codigo: "cor_nao_encontrada", item },
      });
      continue;
    }
    if (candidatas.length >= 2) {
      deFora.push({
        arquivoId: a.id,
        nome: a.nome,
        motivo: { codigo: "cor_repetida_no_produto", item },
      });
      continue;
    }
    const v = candidatas[0];
    if (temFoto(v)) {
      deFora.push({ arquivoId: a.id, nome: a.nome, motivo: { codigo: "ja_tinha_foto", item } });
      continue;
    }

    // O alvo e a chave saem da linha do SERVIDOR (é o ponteiro que a gravação manda), com o produto do catálogo.
    const alvo: AlvoCor = {
      modeloId: item.modeloId,
      varianteTecidoId: v.variante_tecido_id,
      produtoVarianteId: v.produto_variante_id,
      corId: v.cor_id,
      corApelidoId: v.cor_apelido_id,
    };
    const chaveAlvo = chaveVariante({
      modelo_id: alvo.modeloId,
      variante_tecido_id: alvo.varianteTecidoId,
      produto_variante_id: alvo.produtoVarianteId,
      cor_id: alvo.corId,
      cor_apelido_id: alvo.corApelidoId,
    });
    const grupo = grupos.get(chaveAlvo);
    const noGrupo: NoGrupo = { id: a.id, nome: a.nome, item, resto };
    if (grupo) grupo.arquivos.push(noGrupo);
    else grupos.set(chaveAlvo, { alvo, arquivos: [noGrupo] });
  }

  const aGravar: LinhaAGravar[] = [];
  for (const [chaveAlvo, grupo] of grupos) {
    const ranque = [...grupo.arquivos].sort(comparaVencedor);
    const preferido = escolhas.escolhido?.get(chaveAlvo);
    const vencedor = ranque.find((x) => x.id === preferido) ?? ranque[0];
    const outros = ranque.filter((x) => x !== vencedor);

    for (const o of outros) {
      deFora.push({
        arquivoId: o.id,
        nome: o.nome,
        motivo: { codigo: "outra_foto_no_lote", item: o.item, vencedor: vencedor.nome },
      });
    }
    if (escolhas.desmarcados?.has(vencedor.id)) {
      deFora.push({
        arquivoId: vencedor.id,
        nome: vencedor.nome,
        motivo: { codigo: "desmarcada", item: vencedor.item },
      });
      continue;
    }
    aGravar.push({
      arquivoId: vencedor.id,
      nome: vencedor.nome,
      item: vencedor.item,
      alvo: grupo.alvo,
      chaveAlvo,
      alternativas: outros.map((o) => ({ arquivoId: o.id, nome: o.nome })),
    });
  }

  deFora.sort(
    (x, y) =>
      compararTexto(x.motivo.codigo, y.motivo.codigo) ||
      compararNomes(x.nome, y.nome) ||
      compararTexto(x.arquivoId, y.arquivoId),
  );
  return { aGravar, deFora };
}
