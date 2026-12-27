// [urg R13 T7] Colaboração em tempo real da OC de Produto Acabado COM ITENS — merge 3-vias PURO (sem React/supabase).
//
// Compõe SÓ o que já existe em `src/lib/colab/*` (não reinventa o merge):
//   - cabeçalho ........ `mergeDraft` (por campo tocado);
//   - itens ............ `mergeLinhas({removidasIds})` (por LINHA/id; opt-in: linha que EU removi e o servidor não mexeu SEGUE removida;
//                         o servidor mexeu depois da base → conflito de linha `linha:<id>`);
//   - grade de cada item `mergeGradeGenerico` por CÉLULA (campos pedida/recebida/defeito), caminho do conflito
//                         `item:<id>:grade:<ordem>:<tam>:<campo>`.
// A linha que o `mergeLinhas` compara NÃO leva a grade (ver `ItemLinha`): senão mexer em UMA célula marcaria o produto inteiro como
// "mudado" e o merge por célula perderia o sentido. O `status` do item (e o da OC) não é do rascunho: segue SEMPRE o servidor.
import { igual, mergeDraft, mergeLinhas, type Conflito } from "@/lib/colab/merge";
import { mergeGradeGenerico, type GradeGenerica } from "@/lib/colab/merge-grade-generico";
import { baseSemAvancarEmConflito } from "@/lib/colab/conflitos-pendentes";
import { devolverPedidaAoServidor, estruturaVoltaAoServidor, gradeComPedidaDaBase } from "@/lib/lacrado-oc";
import { CAMPOS_GRADE_PA, linhaDeItem, type ItemLinha, type ItemOcPa } from "./itens";
import type { CabecalhoDraft, GradeDetalhe, OcPaStatus } from "./shared";

/** O último estado visto do servidor, no formato que o merge consome. */
export type BaseOc = { draft: CabecalhoDraft; linhas: ItemLinha[]; grades: Record<string, GradeDetalhe> };

export function baseDe(draft: CabecalhoDraft, items: ReadonlyArray<ItemOcPa>): BaseOc {
  const salvos = items.filter((i) => i.id);
  return {
    draft,
    linhas: salvos.map(linhaDeItem),
    grades: Object.fromEntries(salvos.map((i) => [i.id as string, i.grade])),
  };
}

/** Base depois de um merge: o cabeçalho e as grades AVANÇAM para o fresh; as linhas em conflito mantêm a base antiga (ver conflitos-pendentes). */
export function baseAposMerge(
  antiga: BaseOc, fresh: { draft: CabecalhoDraft; items: ReadonlyArray<ItemOcPa> }, conflitos: ReadonlyArray<Conflito>,
): BaseOc {
  const nova = baseDe(fresh.draft, fresh.items);
  return { draft: nova.draft, linhas: baseSemAvancarEmConflito(antiga.linhas, nova.linhas, conflitos), grades: nova.grades };
}

/** Paths de célula tocados DESTE item, no formato `grade:<ordem>:<tam>:<campo>` que o `mergeGradeGenerico` espera. */
export function tocadasDoItem(touchedGrade: ReadonlySet<string>, id: string): Set<string> {
  const prefixo = `item:${id}:`;
  const out = new Set<string>();
  for (const p of touchedGrade) if (p.startsWith(prefixo)) out.add(p.slice(prefixo.length));
  return out;
}

export type EstadoOc = { draft: CabecalhoDraft; items: ItemOcPa[] };

export type ResultadoMergeOc = {
  draft: CabecalhoDraft;
  items: ItemOcPa[];
  conflitos: Conflito[];
  /** Nº de campos/linhas/células que mudaram por causa da outra pessoa (banner "Alguém salvou agora"). */
  atualizados: number;
  mudouDraft: boolean;
  mudouItens: boolean;
  /** Lacrado (I1): produtos que ficaram lacrados com a tela aberta e cuja pedida/quantidade digitadas voltaram ao servidor — 1 aviso por produto. */
  desfeitos: { id: string; nome: string; porNome: string | null }[];
  /** Marcas de "célula que eu editei" a tirar (só as da PEDIDA que voltaram; a da recebida continua). */
  limparCelulas: string[];
  /** Ids de item a tirar de "item que eu editei" (a linha voltou a ser igual à do servidor). */
  limparIds: string[];
  /** Itens de produto lacrado (pedida e quantidade = as do servidor): a tela tira dos conflitos PENDENTES os da célula da pedida desses itens (`semConflitosDaPedidaDeLacrados`). */
  pedidaDevolvidaIds: string[];
};

export function mesclarOcItens(o: {
  base: BaseOc;
  live: EstadoOc;
  fresh: EstadoOc;
  touched: ReadonlySet<string>;
  touchedIds: ReadonlySet<string>;
  touchedGrade: ReadonlySet<string>;
}): ResultadoMergeOc {
  const md = mergeDraft({ base: o.base.draft, draft: o.live.draft, fresh: o.fresh.draft, touched: o.touched });

  const linhasLive = o.live.items.map(linhaDeItem);
  const linhasFresh = o.fresh.items.map(linhaDeItem);
  // `removidasIds = touchedIds`: id tocado que NÃO está mais no rascunho = removido por mim (mesmo idioma da OC Tecido).
  const ml = mergeLinhas({ base: o.base.linhas, draft: linhasLive, fresh: linhasFresh, touchedIds: o.touchedIds, removidasIds: o.touchedIds });

  // O mergeLinhas devolve as MESMAS referências que recebeu: dá para voltar da linha ao item completo.
  const deLive = new Map<ItemLinha, ItemOcPa>(linhasLive.map((l, i) => [l, o.live.items[i]]));
  const deFresh = new Map<ItemLinha, ItemOcPa>(linhasFresh.map((l, i) => [l, o.fresh.items[i]]));
  const liveId = new Map(o.live.items.filter((i) => i.id).map((i) => [i.id as string, i]));
  const freshId = new Map(o.fresh.items.filter((i) => i.id).map((i) => [i.id as string, i]));

  const conflitos: Conflito[] = [...md.conflitos, ...ml.conflitos];
  let celulasAtualizadas = 0;
  let celulasEmConflito = 0;
  let statusMudou = false;
  let lacreMudou = false;
  const desfeitos: ResultadoMergeOc["desfeitos"] = [];
  const limparCelulas: string[] = [];
  const limparIds: string[] = [];
  const pedidaDevolvidaIds: string[] = [];
  const linhasSemConflito = new Set<string>();   // conflito de linha que só existia pela pedida/quantidade (voltaram ao servidor)

  const items = ml.linhas.map((l): ItemOcPa => {
    const fonte = (deLive.get(l) ?? deFresh.get(l)) as ItemOcPa;
    if (!fonte.id) return fonte; // minha linha nova: fica como está
    const lv = liveId.get(fonte.id);
    const fr = freshId.get(fonte.id);
    if (!lv || !fr) return fonte; // linha nova do servidor (grade = a dele) ou linha que o servidor apagou e eu tinha tocado (a minha)
    const mg = mergeGradeGenerico({
      base: (o.base.grades[fonte.id] ?? {}) as unknown as GradeGenerica,
      meu: lv.grade as unknown as GradeGenerica,
      fresh: fr.grade as unknown as GradeGenerica,
      tocadas: tocadasDoItem(o.touchedGrade, fonte.id),
      campos: CAMPOS_GRADE_PA,
    });
    // Produto lacrado no servidor: a pedida e a quantidade total valem o que o servidor tem (um conflito na pedida deixa de existir).
    const lacrou = fr.lacre.lacrado;
    const conflitosDaGrade = lacrou ? mg.conflitos.filter((c) => !c.path.endsWith(":pedida")) : mg.conflitos;
    celulasAtualizadas += mg.atualizados.length;
    celulasEmConflito += conflitosDaGrade.length;
    for (const c of conflitosDaGrade) conflitos.push({ ...c, path: `item:${fonte.id}:${c.path}` });
    if (fonte.status !== fr.status) statusMudou = true;
    if (lv.lacre.lacrado !== fr.lacre.lacrado || lv.lacre.porNome !== fr.lacre.porNome) lacreMudou = true;
    // Custo fechado ou grade do PRODUTO mudaram no servidor: conta como mudança de itens, senão o diálogo cai no "Merge NO-OP" (não adota nada) e o aviso de custo fechado/peso fica velho.
    if ((lv.custoFechado === true) !== (fr.custoFechado === true) || !igual(lv.produtoGrade ?? null, fr.produtoGrade ?? null)) lacreMudou = true;
    // status/REF/foto/lacre/custo fechado/grade do produto: SEMPRE do servidor (os avisos de custo fechado e do peso acompanham o que o servidor tem agora).
    let item: ItemOcPa = { ...fonte, grade: mg.valor as unknown as GradeDetalhe, status: fr.status, produtoRef: fr.produtoRef, fotoPath: fr.fotoPath, lacre: fr.lacre, custoFechado: fr.custoFechado, produtoGrade: fr.produtoGrade };
    if (lacrou) {
      pedidaDevolvidaIds.push(fonte.id);
      // Item JÁ RECEBIDO: cor, apelido, peso, quantidade por cor e proporção seguem livres (o banco só trava a pedida e a quantidade); só elas voltam.
      const d = devolverPedidaAoServidor(item, fr, { estrutura: estruturaVoltaAoServidor(fr) });
      if (d.desfeito) {
        item = d.item;
        lacreMudou = true;
        limparCelulas.push(...d.celulas);
        // A linha voltou a ser igual à do servidor: não há mais o que decidir (o conflito de linha só existia pela pedida/quantidade).
        const igualAoServidor = igual(linhaDeItem(item), linhaDeItem(fr));
        if (igualAoServidor) linhasSemConflito.add(fonte.id);
        if (!lv.lacre.lacrado) {
          desfeitos.push({ id: fonte.id, nome: item.nome_produto, porNome: fr.lacre.porNome });
          if (igualAoServidor) limparIds.push(fonte.id);
        }
      }
    }
    return item;
  });

  return {
    draft: md.valor,
    items,
    conflitos: linhasSemConflito.size ? conflitos.filter((c) => !(c.path.startsWith("linha:") && linhasSemConflito.has(c.path.slice("linha:".length)))) : conflitos,
    atualizados: md.atualizados.length + ml.atualizadas.length + celulasAtualizadas,
    mudouDraft: md.atualizados.length > 0 || md.conflitos.length > 0,
    mudouItens: ml.atualizadas.length > 0 || ml.conflitos.length > 0 || celulasAtualizadas > 0 || celulasEmConflito > 0 || statusMudou || lacreMudou,
    desfeitos,
    limparCelulas,
    limparIds,
    pedidaDevolvidaIds,
  };
}

/**
 * Merge do RETRY do P0409 (receita 2419d0f): meus campos/linhas/células tocados ficam, os que só o outro mexeu chegam e o `status` da OC é o
 * do servidor. Quem chama grava `estado` nos refs ao vivo ANTES do `mutate` (o retry roda antes do re-render).
 */
export function mesclarParaRetryP0409Pa(o: {
  base: BaseOc;
  live: EstadoOc;
  fresh: EstadoOc & { status: OcPaStatus };
  touched: ReadonlySet<string>;
  touchedIds: ReadonlySet<string>;
  touchedGrade: ReadonlySet<string>;
}): ResultadoMergeOc & { estado: EstadoOc & { status: OcPaStatus } } {
  const r = mesclarOcItens(o);
  return { ...r, estado: { draft: r.draft, items: r.items, status: o.fresh.status } };
}

/** Rótulo curto de um conflito para o banner ("manter meu · usar o novo"). `nomeDoItem` resolve o nome pelo id (rascunho ou servidor). */
export function rotuloConflitoOc(
  path: string, rotulosCabecalho: Readonly<Record<string, string>>, nomeDoItem: (id: string) => string,
): string {
  const celula = /^item:([^:]+):grade:([^:]+):(.+):([^:]+)$/.exec(path);
  if (celula) {
    const campo = { pedida: "Pedida", recebida: "Recebida", defeito: "Defeito" }[celula[4] as "pedida"] ?? celula[4];
    return `${nomeDoItem(celula[1])} · ${campo} · ${celula[3]} (var ${celula[2]})`;
  }
  if (path.startsWith("linha:")) return `Produto “${nomeDoItem(path.slice("linha:".length))}”`;
  return rotulosCabecalho[path] ?? path;
}

/**
 * Resolução de UM conflito de LINHA (`linha:<id>`), pura. `fresh` = o item como o servidor o tem agora (`null` = o servidor o apagou).
 *  - "manter meu": o servidor APAGOU o item que eu editei → o meu vira linha NOVA (sem id: mandar o id de uma linha que não existe daria
 *    `nao_encontrado: item`); nos demais casos nada muda no rascunho (a base da linha avança para o servidor, quem chama cuida).
 *  - "usar o novo": o item do servidor ocupa o lugar do meu (a GRADE continua a minha: ela funde por célula, à parte); se o servidor o
 *    apagou, sai do rascunho; se EU o removera, ele volta (e substitui a linha nova do MESMO produto, sem duplicar).
 * `limparToque` = tirar o id de `touchedIds` (o rascunho voltou a bater com o servidor naquela linha).
 */
export function resolverConflitoLinha(o: {
  items: ReadonlyArray<ItemOcPa>; id: string; escolha: "meu" | "dele"; fresh: ItemOcPa | null;
}): { items: ItemOcPa[]; limparToque: boolean } {
  const { items, id, escolha, fresh } = o;
  const local = items.find((i) => i.id === id);
  if (escolha === "meu") {
    if (local && !fresh) return { items: items.map((i) => (i.id === id ? { ...i, id: null, status: "encomendado" } : i)), limparToque: true };
    return { items: [...items], limparToque: false };
  }
  if (!fresh) return { items: items.filter((i) => i.id !== id), limparToque: true };
  // Servidor lacrado: a pedida (e a quantidade, que vem da linha do servidor) valem o que o servidor tem; recebida e defeito seguem os meus.
  if (local) return { items: items.map((i) => (i.id === id ? { ...fresh, grade: fresh.lacre.lacrado ? gradeComPedidaDaBase(i.grade, fresh.grade) : i.grade } : i)), limparToque: true };
  const dup = items.findIndex((i) => !i.id && !!fresh.produto_acabado_id && i.produto_acabado_id === fresh.produto_acabado_id);
  return { items: dup >= 0 ? items.map((r, k) => (k === dup ? { ...fresh, tempId: r.tempId } : r)) : [...items, fresh], limparToque: true };
}
