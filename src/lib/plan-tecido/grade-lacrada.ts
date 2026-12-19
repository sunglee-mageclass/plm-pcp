// Lacrado (dez/2026) × Plan. Tecido — funções PURAS. O produto lacrado trava SÓ a grade: o pç e os tamanhos de cada cor do Tecido 1, a distribuição por loja,
// a proporção do card e as cores do Tecido 1 que têm grade (ou que, se saíssem, mudariam a posição de uma que tem). Tecido, forro, consumo, loss, preço e status
// seguem editáveis. O banco recusa a grade mexida (`lacrado_grade_travada`); aqui está o espelho que a tela usa para DESABILITAR o campo e para VOLTAR a grade ao valor
// salvo quando o lacre chega com a tela aberta (achado I1 da revisão das telas) — sem prender a tela e sem perder o resto do que a pessoa digitou.
import { linhaTemPeca, motivoCorLacrada, type LinhaGradeLacre, type MotivoCorLacrada } from "@/lib/lacrado";
import { temDistribuicao } from "@/lib/distribuicao-produto";
import { ehTecido1 } from "./atendimento";
import { varKey } from "./calc";
import type { PtArvore, PtMaterial, PtSlot, PtVariante } from "./types";

const n0 = (x: unknown): number => Number(x) || 0;

/** JSON com as chaves em ordem — para comparar objetos de grade/distribuição sem depender da ordem em que foram montados. */
function chave(x: unknown): string {
  if (x === null || typeof x !== "object") return JSON.stringify(x ?? null);
  if (Array.isArray(x)) return `[${x.map(chave).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${chave(o[k])}`).join(",")}}`;
}

const temPeca = (v: PtVariante): boolean => linhaTemPeca({ variante_numero: v.ordem, grades: v.grades, grade_total: v.grade_total });

/** Só as células com peça (> 0), como o gatilho do banco compara: ausente, 0 e null são a mesma coisa. */
const celulas = (g: Record<string, number> | null | undefined): string =>
  chave(Object.fromEntries(Object.entries(g ?? {}).filter(([, v]) => n0(v) > 0).map(([k, v]) => [k, n0(v)])));

/** A proporção do card é a mesma? Tamanho ausente = 0; vazio e nulo são a mesma coisa. */
function proporcoesPtIguais(a: Record<string, number> | null | undefined, b: Record<string, number> | null | undefined): boolean {
  const ks = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const k of ks) if (n0(a?.[k]) !== n0(b?.[k])) return false;
  return true;
}

const distIguais = (a: PtVariante["distribuicao"], b: PtVariante["distribuicao"]): boolean =>
  (!temDistribuicao(a) && !temDistribuicao(b)) || chave(a) === chave(b);

/** A "fatia da grade" da cor é a mesma? (pç, tamanhos e distribuição por loja.) */
const fatiaIgual = (a: PtVariante, b: PtVariante): boolean =>
  n0(a.grade_total) === n0(b.grade_total) && celulas(a.grades) === celulas(b.grades) && distIguais(a.distribuicao, b.distribuicao);

// As marcas "quem/quando colocou o total / confirmou a sobra" andam junto com o total: voltando o total, voltam elas.
const MARCAS = ["sobra_confirmada_por", "sobra_confirmada_em", "grade_total_por", "grade_total_em"] as const;

/** A cor `d` com a fatia da grade da cor `r` (o que o servidor tem); identidade da cor, label e o resto ficam os da tela. */
function comFatiaDe(d: PtVariante, r: PtVariante): PtVariante {
  const { distribuicao: _drop, ...resto } = d;
  const out: PtVariante = { ...resto, grade_total: r.grade_total, grades: r.grades };
  if (temDistribuicao(r.distribuicao)) out.distribuicao = r.distribuicao;
  for (const k of MARCAS) {
    if (k in r) (out as Record<string, unknown>)[k] = r[k];
    else delete (out as Record<string, unknown>)[k];
  }
  if (temPeca(r) && d.oculta) out.oculta = false; // cor com peça não fica oculta
  return out;
}

/** A cor `d` sem nenhuma peça (cor nova que alguém encheu de peças num produto lacrado). */
function zerada(d: PtVariante): PtVariante {
  const { distribuicao: _drop, ...resto } = d;
  return { ...resto, grade_total: 0, grades: {} };
}

/**
 * Por que a cor `v` do bloco `material` não pode ser trocada/tirada num produto lacrado — a MESMA regra de `motivoCorLacrada` (src/lib/lacrado.ts), com as cores do Plan. Tecido
 * (`ordem` = posição da cor): `grade` (a cor tem peça) ou `ordem` (não tem, mas tirá-la mudaria a posição de uma cor que tem). Só o Tecido 1; cor nova (sem posição) sai livre.
 */
export function motivoCorTecido1Pt(material: PtMaterial, v: PtVariante): MotivoCorLacrada | null {
  if (!ehTecido1(material) || !(n0(v.ordem) >= 1)) return null;
  const posicoes = material.variantes.filter((x) => n0(x.ordem) >= 1);
  const max = Math.max(n0(v.ordem), ...posicoes.map((x) => n0(x.ordem)));
  const variantes: (string | null)[] = Array.from({ length: max }, () => null);
  const grades: LinhaGradeLacre[] = [];
  for (const x of posicoes) {
    variantes[n0(x.ordem) - 1] = varKey(x);
    grades.push({ variante_numero: n0(x.ordem), grades: x.grades, grade_total: x.grade_total });
  }
  return motivoCorLacrada({
    bloco: { tipo: material.tipo, numero: Number(material.numero), artigo_id: material.artigo_id, variantes },
    vIdx: n0(v.ordem) - 1, value: null, grades,
  });
}

/** Tirar várias cores de uma vez (remover substituto, "remover divergentes"): o motivo mais forte — `grade` vence `ordem`; nenhuma com motivo = livre. */
export function motivoRemoverCoresPt(material: PtMaterial, removidas: readonly PtVariante[]): MotivoCorLacrada | null {
  let achou: MotivoCorLacrada | null = null;
  for (const v of removidas) {
    const m = motivoCorTecido1Pt(material, v);
    if (m === "grade") return "grade";
    if (m === "ordem") achou = "ordem";
  }
  return achou;
}

/**
 * As cores do Tecido 1 do rascunho (`draft`) voltam ao que o servidor tem (`ref`) SÓ na grade: pç/tamanhos/distribuição de cada cor, cor com peça que saiu volta (e a sem peça
 * que saiu antes de uma com peça também, senão a de depois mudaria de posição), cor nova não leva peça. A cor é reconhecida pela identidade (`varKey`) e, se o tecido
 * remapeou a cor (outra variante na MESMA posição), pela posição.
 */
function restaurarCores(draft: readonly PtVariante[], ref: readonly PtVariante[]): { variantes: PtVariante[]; mudou: boolean } {
  const usados = new Set<number>();
  const par = new Map<number, number>(); // índice na ref → índice no rascunho
  ref.forEach((r, ri) => {
    const di = draft.findIndex((d, i) => !usados.has(i) && varKey(d) === varKey(r));
    if (di >= 0) { par.set(ri, di); usados.add(di); }
  });
  ref.forEach((r, ri) => {
    if (par.has(ri)) return;
    const di = draft.findIndex((d, i) => !usados.has(i) && n0(d.ordem) === n0(r.ordem));
    if (di >= 0) { par.set(ri, di); usados.add(di); }
  });

  let mudou = false;
  const saida: PtVariante[] = [];
  ref.forEach((r, ri) => {
    const di = par.get(ri);
    if (di !== undefined) {
      let d = draft[di];
      if (!fatiaIgual(d, r)) { d = comFatiaDe(d, r); mudou = true; }
      if (temPeca(r) && n0(d.ordem) !== n0(r.ordem)) { d = { ...d, ordem: r.ordem }; mudou = true; }
      saida.push(d);
      return;
    }
    // A cor saiu do rascunho: só volta se tirá-la mexe na grade (ela tem peça, ou uma cor com peça vem depois dela).
    if (temPeca(r) || ref.some((o) => n0(o.ordem) > n0(r.ordem) && temPeca(o))) { saida.push(r); mudou = true; }
  });
  draft.forEach((d, di) => {
    if (usados.has(di)) return;
    if (temPeca(d) || temDistribuicao(d.distribuicao)) { saida.push(zerada(d)); mudou = true; } else saida.push(d);
  });

  if (!mudou) return { variantes: draft as PtVariante[], mudou: false };
  const ordenadas = saida.map((v, i) => ({ v, i })).sort((a, b) => n0(a.v.ordem) - n0(b.v.ordem) || a.i - b.i).map(({ v }, i) => ({ ...v, ordem: i + 1 }));
  return { variantes: ordenadas, mudou: true };
}

/**
 * O card lacrado: devolve o `slot` com a GRADE igual à do `ref` (o que o servidor tem) e o resto como a pessoa deixou. A grade = a proporção do card + as cores do Tecido 1
 * (pç, tamanhos, distribuição por loja, quais cores existem). Forro, Tecido 2/3, consumo, loss, artigo, nome, preço e status NÃO são tocados. Sem diferença nenhuma: devolve o MESMO
 * objeto e `mudou: false`.
 */
export function restaurarGradeLacrada(slot: PtSlot, ref: PtSlot): { slot: PtSlot; mudou: boolean } {
  let out = slot;
  let mudou = false;
  if (!proporcoesPtIguais(slot.proporcoes, ref.proporcoes)) { out = { ...out, proporcoes: ref.proporcoes ?? null }; mudou = true; }

  const refT1 = ref.materiais.find(ehTecido1);
  const iT1 = slot.materiais.findIndex(ehTecido1);
  if (iT1 < 0) {
    // O Tecido 1 foi tirado do rascunho: volta inteiro se tinha grade para proteger.
    if (refT1 && refT1.variantes.some(temPeca)) {
      const at = Math.min(Math.max(ref.materiais.indexOf(refT1), 0), slot.materiais.length);
      out = { ...out, materiais: [...slot.materiais.slice(0, at), refT1, ...slot.materiais.slice(at)] };
      mudou = true;
    }
  } else {
    const r = restaurarCores(slot.materiais[iT1].variantes, refT1?.variantes ?? []);
    if (r.mudou) {
      out = { ...out, materiais: slot.materiais.map((m, i) => (i === iT1 ? { ...m, variantes: r.variantes } : m)) };
      mudou = true;
    }
  }
  return { slot: out, mudou };
}

/**
 * `restaurarGradeLacrada` em toda a árvore, só nos cards cujo `modelo_id` está em `idsLacrados`, cada um contra o card de mesmo `modelo_id` de `ref`. Cards que não mudam
 * mantêm o mesmo objeto; sem nada a restaurar devolve a MESMA árvore. `restaurados` = os cards (já corrigidos) que mudaram — para o aviso.
 */
export function restaurarGradeLacradaNaArvore(arvore: PtArvore, ref: PtArvore, idsLacrados: ReadonlySet<string>): { arvore: PtArvore; restaurados: PtSlot[] } {
  if (idsLacrados.size === 0) return { arvore, restaurados: [] };
  const refPorModelo = new Map<string, PtSlot>();
  for (const sub of ref.subcolecoes) for (const lin of sub.linhas) for (const s of lin.slots) {
    if (s.modelo_id && idsLacrados.has(s.modelo_id)) refPorModelo.set(s.modelo_id, s);
  }
  const restaurados: PtSlot[] = [];
  let mudou = false;
  const subcolecoes = arvore.subcolecoes.map((sub) => {
    let mudouSub = false;
    const linhas = sub.linhas.map((lin) => {
      let mudouLin = false;
      const slots = lin.slots.map((s) => {
        const r = s.modelo_id ? refPorModelo.get(s.modelo_id) : undefined;
        if (!r) return s;
        const res = restaurarGradeLacrada(s, r);
        if (!res.mudou) return s;
        mudouLin = true;
        restaurados.push(res.slot);
        return res.slot;
      });
      if (!mudouLin) return lin;
      mudouSub = true;
      return { ...lin, slots };
    });
    if (!mudouSub) return sub;
    mudou = true;
    return { ...sub, linhas };
  });
  return mudou ? { arvore: { ...arvore, subcolecoes }, restaurados } : { arvore, restaurados: [] };
}

/** Quem PASSOU a estar lacrado entre duas leituras. `antes` nulo = 1ª leitura (não há "passou a"): ninguém. */
export function lacradosNovos(antes: ReadonlySet<string> | null, agora: ReadonlySet<string>): string[] {
  if (!antes) return [];
  return Array.from(agora).filter((id) => !antes.has(id));
}
