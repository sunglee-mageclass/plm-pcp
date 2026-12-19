// Lacrado (dez/2026) × OC do produto COMPRADO (Acabado e Importado): contas PURAS da pedida (sem React nem Supabase).
// O banco (migration 20261231510000) trava a PEDIDA e a quantidade total do item da OC cujo produto tem o card lacrado; recebida, defeito, valores,
// desconto e o resto do item seguem livres. Aqui ficam as contas que as duas famílias usam em comum: quem tem peça pedida, o que "pedido diferente"
// quer dizer, devolver só a pedida ao valor do servidor (o lacre chegou com a tela suja) e o resumo do item na lista de OCs.
import { lacreDaLinha, type Lacre } from "@/lib/lacrado";

type Celula = { pedida?: number | string | null; recebida?: number | string | null; defeito?: number | string | null };
/** `grade_detalhe` do item: {"<ordem da variante>": {"<tamanho>": {pedida, recebida, defeito}}}. */
export type GradeOc = Record<string, Record<string, Celula | null | undefined> | null | undefined>;

const n = (v: unknown): number => Number(v) || 0;

/** O item tem peça pedida: quantidade total > 0 OU alguma célula da grade pedida > 0 (é o que o banco chama de "item com pedida"). */
export function itemTemPecaPedida(i: { qtd_total?: number | string | null; grade?: GradeOc | null }): boolean {
  if (n(i.qtd_total) > 0) return true;
  for (const porTamanho of Object.values(i.grade ?? {})) {
    for (const c of Object.values(porTamanho ?? {})) if (n(c?.pedida) > 0) return true;
  }
  return false;
}

/** A pedida em forma comparável: só as células > 0, em ordem estável (célula zerada não conta — o banco a descarta). */
function pedidaCanonica(grade: GradeOc | null | undefined): string {
  const out: string[] = [];
  for (const [ordem, porTamanho] of Object.entries(grade ?? {})) {
    for (const [tam, c] of Object.entries(porTamanho ?? {})) {
      const p = n(c?.pedida);
      if (p > 0) out.push(`${ordem}|${tam}|${p}`);
    }
  }
  return JSON.stringify(out.sort());
}

/** O pedido (quantidade total + pedida de cada célula) é diferente? Recebida, defeito e célula zerada não contam. */
export function pedidoDifere(
  a: { qtd_total?: number | string | null; grade?: GradeOc | null },
  b: { qtd_total?: number | string | null; grade?: GradeOc | null },
): boolean {
  return n(a.qtd_total) !== n(b.qtd_total) || pedidaCanonica(a.grade) !== pedidaCanonica(b.grade);
}

type VarianteOc = { ordem: number; cor_id?: string | null; cor_apelido_id?: string | null; peso?: number | string | null; qtd?: number | string | null };
/** O que define "quais cores e que proporção" do item: as variantes (cor, apelido, peso, quantidade por cor) e a proporção da grade por tamanho. */
export type EstruturaOc = { variantes?: ReadonlyArray<VarianteOc> | null; grade_proporcao?: Record<string, number | string | null> | null };

function estruturaCanonica(e: EstruturaOc): string {
  const vs = [...(e.variantes ?? [])].sort((a, b) => n(a.ordem) - n(b.ordem)).map((v) => [n(v.ordem), v.cor_id ?? null, v.cor_apelido_id ?? null, n(v.peso), n(v.qtd)]);
  const ps = Object.entries(e.grade_proporcao ?? {}).map(([t, p]) => [t, n(p)] as const).filter(([, p]) => p > 0).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return JSON.stringify([vs, ps]);
}

/** As variantes (cor, apelido, peso, quantidade por cor) ou a proporção da grade são diferentes? Proporção em 0 e tamanho ausente são a mesma coisa. */
export function estruturaDifere(a: EstruturaOc, b: EstruturaOc): boolean {
  return estruturaCanonica(a) !== estruturaCanonica(b);
}

/**
 * As variantes (cor, apelido, peso, quantidade por cor) e a proporção do item de produto LACRADO voltam ao valor do servidor? Só enquanto o item NÃO foi
 * recebido: no item recebido a tela as deixa editar e o banco as aceita (ele só trava a pedida e a quantidade, em qualquer status).
 */
export const estruturaVoltaAoServidor = (i: { status?: string | null }): boolean => i.status !== "recebido";

/** Soma da pedida da linha da variante (`grade[ordem]`): 0 = a cor não tem pedido (sem linha na grade, ou só células zeradas). */
export function pedidaDaVariante(grade: GradeOc | null | undefined, ordem: number | string): number {
  let soma = 0;
  for (const c of Object.values(grade?.[String(ordem)] ?? {})) soma += n(c?.pedida);
  return soma;
}

/**
 * Rede de segurança do item de produto lacrado JÁ RECEBIDO (a tela deixa mexer em cor/peso/proporção, mas a cor COM PEDIDO não sai): a variante do servidor
 * que tem pedida (`gradeServidor`) e sumiu das variantes do rascunho volta, em ordem. A que não tem pedida e foi tirada continua fora. Nada a devolver = a
 * mesma lista (mesma referência).
 */
export function comVariantesDePedida<M extends ReadonlyArray<VarianteOc> | null | undefined>(
  meu: M, servidor: ReadonlyArray<VarianteOc> | null | undefined, gradeServidor: GradeOc | null | undefined,
): M {
  const tenho = new Set((meu ?? []).map((v) => n(v.ordem)));
  const faltam = (servidor ?? []).filter((v) => !tenho.has(n(v.ordem)) && pedidaDaVariante(gradeServidor, v.ordem) > 0);
  if (faltam.length === 0) return meu;
  return [...(meu ?? []), ...faltam].sort((a, b) => n(a.ordem) - n(b.ordem)) as unknown as M;
}

/**
 * A grade do rascunho com a PEDIDA do servidor: recebida e defeito ficam como a pessoa digitou. Célula que a pessoa tirou volta inteira (a do servidor);
 * célula que só existe no rascunho fica com pedida 0. Não muda os objetos de entrada.
 *
 * `ordensComVariante` (as ordens das variantes que o item vai ter): com ela, a LINHA INTEIRA que a pessoa tirou (cor removida) só volta se tinha pedido
 * no servidor ou se a cor segue nas variantes — a cor sem pedido que saiu leva a sua linha junto, como num item sem lacre (nada de linha solta, sem variante).
 */
export function gradeComPedidaDaBase<G extends GradeOc>(
  rascunho: G | null | undefined, base: G | null | undefined, opcoes?: { ordensComVariante?: ReadonlySet<string> },
): G {
  const out: Record<string, Record<string, { pedida: number; recebida: number; defeito: number }>> = {};
  const ordens = new Set([...Object.keys(rascunho ?? {}), ...Object.keys(base ?? {})]);
  for (const ordem of ordens) {
    if (opcoes?.ordensComVariante && rascunho?.[ordem] == null && !opcoes.ordensComVariante.has(ordem) && pedidaDaVariante(base, ordem) === 0) continue;
    const meu = rascunho?.[ordem] ?? {};
    const dele = base?.[ordem] ?? {};
    const tams = new Set([...Object.keys(meu), ...Object.keys(dele)]);
    const linha: Record<string, { pedida: number; recebida: number; defeito: number }> = {};
    for (const tam of tams) {
      const m = meu[tam];
      const d = dele[tam];
      linha[tam] = m
        ? { pedida: d ? n(d.pedida) : 0, recebida: n(m.recebida), defeito: n(m.defeito) }
        : { pedida: n(d?.pedida), recebida: n(d?.recebida), defeito: n(d?.defeito) };
    }
    out[ordem] = linha;
  }
  return out as unknown as G;
}

/**
 * O que o item de produto LACRADO manda ao salvar (`base` = o item como o servidor o tem): a quantidade total e a pedida de cada célula vão como o servidor
 * tem — o banco recusa o Salvar inteiro se mudarem. Variantes e proporção também, SE o item ainda não foi recebido; no recebido elas seguem como a pessoa
 * digitou (como sem lacre), só que a cor COM PEDIDO que sumiu volta (rede de segurança: a tela nem oferece o lixinho para ela). Recebida e defeito, os da pessoa.
 */
export function pedidoEEstruturaDoLacrado<I extends { status?: string | null; qtd_total: number; grade: GradeOc } & EstruturaOc>(
  i: I, base: I,
): { variantes: I["variantes"]; grade_proporcao: I["grade_proporcao"]; qtd_total: number; grade: I["grade"] } {
  const volta = estruturaVoltaAoServidor(i);
  const variantes = (volta ? base.variantes : comVariantesDePedida(i.variantes, base.variantes, base.grade)) as I["variantes"];
  const ordens = new Set((variantes ?? []).map((v) => String(v.ordem)));
  return {
    variantes,
    grade_proporcao: volta ? base.grade_proporcao : i.grade_proporcao,
    qtd_total: base.qtd_total,
    grade: gradeComPedidaDaBase(i.grade, base.grade, { ordensComVariante: ordens }) as I["grade"],
  };
}

/** Caminho (o mesmo de `celulasTocadas`) de cada célula cuja pedida é diferente entre os dois lados. */
function celulasPedidaDiferentes(id: string, a: GradeOc | null | undefined, b: GradeOc | null | undefined): string[] {
  const out: string[] = [];
  const ordens = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const ordem of ordens) {
    const tams = new Set([...Object.keys(a?.[ordem] ?? {}), ...Object.keys(b?.[ordem] ?? {})]);
    for (const tam of tams) {
      if (n(a?.[ordem]?.[tam]?.pedida) !== n(b?.[ordem]?.[tam]?.pedida)) out.push(`item:${id}:grade:${ordem}:${tam}:pedida`);
    }
  }
  return out;
}

/**
 * O lacre chegou com a OC aberta (I1): só o PEDIDO do item volta ao valor do servidor — a quantidade total, a pedida de cada célula e, como a tela também
 * os trava, as variantes (cor, apelido, peso, quantidade por cor) e a proporção da grade. Recebida, defeito, valores, desconto, nome e o recebimento
 * ficam como a pessoa digitou. `desfeito` = alguma coisa voltou; `celulas` = os caminhos das células da pedida que voltaram (a tela os tira de "tocadas").
 *
 * `estrutura: false` = item JÁ RECEBIDO: ali a tela deixa editar cor, apelido, peso, quantidade por cor e proporção (o banco os aceita; só trava a pedida
 * e a quantidade, em qualquer status). Então só a pedida e a quantidade voltam; as variantes e a proporção ficam como a pessoa digitou — menos a cor COM
 * PEDIDO que sumiu do rascunho: essa volta (rede de segurança) e conta como "desfeito", como qualquer outra mudança no pedido.
 */
export function devolverPedidaAoServidor<T extends { id: string | null; qtd_total: number; grade: GradeOc } & EstruturaOc>(
  meu: T, servidor: Pick<T, "qtd_total" | "grade"> & EstruturaOc, opcoes?: { estrutura?: boolean },
): { item: T; desfeito: boolean; celulas: string[] } {
  const estruturaVolta = opcoes?.estrutura !== false;
  const pedido = pedidoDifere(meu, servidor);
  const estrutura = estruturaVolta && estruturaDifere(meu, servidor);
  const variantesComPedido = estruturaVolta ? meu.variantes : comVariantesDePedida(meu.variantes, servidor.variantes, servidor.grade);
  const corVoltou = variantesComPedido !== meu.variantes;
  if (!pedido && !estrutura && !corVoltou) return { item: meu, desfeito: false, celulas: [] };
  const variantes = (estrutura && servidor.variantes ? servidor.variantes : variantesComPedido) as T["variantes"];
  const ordens = new Set((variantes ?? []).map((v) => String(v.ordem)));
  const item: T = { ...meu, qtd_total: servidor.qtd_total, grade: gradeComPedidaDaBase(meu.grade, servidor.grade, { ordensComVariante: ordens }) };
  if (estrutura) {
    if (servidor.variantes) item.variantes = servidor.variantes as T["variantes"];
    if (servidor.grade_proporcao) item.grade_proporcao = servidor.grade_proporcao as T["grade_proporcao"];
  } else if (corVoltou) {
    item.variantes = variantesComPedido;
  }
  return { item, desfeito: true, celulas: meu.id ? celulasPedidaDiferentes(meu.id, meu.grade, servidor.grade) : [] };
}

/**
 * Conflitos pendentes SEM os da célula da PEDIDA (`item:<id>:grade:<ordem>:<tam>:pedida`) dos itens dados — os de produto lacrado, cuja pedida voltou
 * ao valor do servidor (não há mais o que decidir). Recebida, defeito, conflito de linha, de outro item e do cabeçalho ficam.
 */
export function semConflitosDaPedidaDeLacrados<C extends { path: string }>(conflitos: ReadonlyArray<C>, ids: ReadonlyArray<string>): C[] {
  if (ids.length === 0) return [...conflitos];
  const lacrados = new Set(ids);
  return conflitos.filter((c) => {
    const m = /^item:([^:]+):grade:[^:]+:.+:pedida$/.exec(c.path);
    return !(m && lacrados.has(m[1]));
  });
}

/** Resumo de um item na LISTA de OCs: o que `motivoNaoExcluirOc` lê (status, quantidade, lacre do card do produto). Sem produto ou card = aberto. */
export type ItemResumoLista = {
  id: string; ordem: number | null; nome_produto: string | null; status: "encomendado" | "recebido"; qtd_total: number; lacre: Lacre;
};
export function resumoDeItemDaLista(row: any): ItemResumoLista {
  return {
    id: String(row.id),
    ordem: row.ordem ?? null,
    nome_produto: row.nome_produto ?? null,
    status: row.status === "recebido" ? "recebido" : "encomendado",
    qtd_total: n(row.qtd_total),
    lacre: lacreDaLinha(row.produto?.modelo),
  };
}
