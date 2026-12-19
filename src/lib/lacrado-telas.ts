// Lacrado (dez/2026) — textos e regras puras que as TELAS de Plan. Tecido e de Produto Acabado/Importado usam. Fica fora de `lacrado.ts` de propósito
// (aquele arquivo é compartilhado com a ficha e com o Sheet do Planejamento); aqui só entra o que é destas telas.
import type { Conflito } from "@/lib/colab/merge";
import type { Lacre } from "@/lib/lacrado";

/** Aviso (1 por produto) quando o lacre chega com a tela aberta: a grade que a pessoa tinha mexido sem salvar volta ao valor salvo, o resto continua. */
export function textoGradeDesfeitaPeloLacre(a: { produto?: string | null; porNome?: string | null }): string {
  const quem = a.porNome ? ` por ${a.porNome}` : "";
  const nome = (a.produto ?? "").trim();
  const sujeito = nome ? `${nome} foi lacrado${quem}` : `Este produto foi lacrado${quem}`;
  return `${sujeito}: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.`;
}

// ── Salvar em LOTE do produto comprado: lacre + outro erro ──────────────────────────────────────────────────────────────────
/**
 * No Salvar em lote, um produto pode ser recusado por LACRE e outro ter um erro de verdade. O `onError` mostra um erro só; se fosse o do lacre, o outro ficava escondido. Devolve os dois quando há
 * os dois (`outra` = o primeiro erro comum que NÃO foi revertido na tela — quem foi revertido já avisou), senão `null` (o fluxo de sempre).
 */
export function falhasMistasDoLote(erros: readonly unknown[], ehLacre: (e: unknown) => boolean): { lacre: unknown; outra: unknown } | null {
  const iLacre = erros.findIndex(ehLacre);
  const iOutra = erros.findIndex((e) => !ehLacre(e) && !(e as { revertidoLocal?: boolean } | null)?.revertidoLocal);
  return iLacre >= 0 && iOutra >= 0 ? { lacre: erros[iLacre], outra: erros[iOutra] } : null;
}

/** Produto lacrado com a soma das variantes diferente da Qtd total (dado antigo): "Redistribuir por peso" e a correção à mão estão travados — a saída é reabrir o lacrado. */
export function textoSomaNaoBateLacrado(a: { nome: string; soma: number; total: number; porNome?: string | null }): string {
  const quem = (a.porNome ?? "").trim() ? ` por ${(a.porNome ?? "").trim()}` : "";
  return `A soma das variantes (${a.soma}) não bate com a Qtd total (${a.total}) de "${a.nome}". O produto está lacrado${quem} e a grade não pode ser alterada: reabra o lacrado para acertar a grade.`;
}

// ── Excluir o card (Plan. Tecido › "Limpar slot" de um card já criado) ─────────────────────────────────────────────────────
// Card de produto lacrado não se exclui (o banco recusa com `lacrado_card_excluir`, 42501). A tela desabilita o caminho com esta dica; se o lacre chegar depois de o diálogo abrir, a recusa
// do banco vira esta mesma frase e nada some da tela.
export const DICA_EXCLUIR_CARD_LACRADO = "Produto fechado: reabra o lacrado para excluir";

/** A recusa do banco é a de excluir card lacrado? (42501 `lacrado_card_excluir`, ASCII; o PostgREST pode devolver `code`/`message` direto ou dentro de `error`.) */
export function ehRecusaExcluirCardLacrado(e: unknown): boolean {
  const x = e as { code?: unknown; message?: unknown; error?: { code?: unknown; message?: unknown } } | null | undefined;
  const code = String(x?.code ?? x?.error?.code ?? "");
  const msg = String(x?.message ?? x?.error?.message ?? "").trim();
  return code === "42501" && /^lacrado_card_excluir\b/.test(msg);
}

// ── Produto COMPRADO (Produto Acabado / Importado) ───────────────────────────────────────────────────────────────────────
// Lacrado trava SÓ a grade do comprado: a quantidade total, a proporção por tamanho, a quantidade de cada cor (e a distribuição por loja dela) e tirar/trocar a cor que
// tem quantidade. Peso, fornecedor, preço, composição, nome etc. seguem livres. (O banco recusa de qualquer jeito: `lacrado_grade_travada`.)

const n0 = (x: unknown): number => Number(x) || 0;

/** JSON com as chaves em ordem (e sem `undefined`), para comparar proporção e distribuição sem depender da ordem de montagem. */
function chave(x: unknown): string {
  if (x === null || typeof x !== "object") return JSON.stringify(x ?? null);
  if (Array.isArray(x)) return `[${x.map(chave).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${chave(o[k])}`).join(",")}}`;
}

const vazia = (d: unknown): boolean => d == null || (typeof d === "object" && Object.keys(d as object).length === 0);
const distIguais = (a: unknown, b: unknown): boolean => (vazia(a) && vazia(b)) || chave(a) === chave(b);

function proporcaoIgual(a: Record<string, number> | null | undefined, b: Record<string, number> | null | undefined): boolean {
  const ks = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for (const k of ks) if (n0(a?.[k]) !== n0(b?.[k])) return false;
  return true;
}

/** O pedaço de uma variante (cor) do produto comprado que a trava olha. PA e PI têm o mesmo shape (o PI tem a marca `_touched`). */
export type VarianteCompradaLacre = {
  ordem: number; cor_id?: string | null; cor_apelido_id?: string | null; peso?: number; qtd: number; distribuicao?: unknown; _touched?: boolean;
};
export type GradeCompradaLacre = { grade_proporcao?: Record<string, number> | null; qtd_total?: number | null; variantes: VarianteCompradaLacre[] };

/** A cor do produto comprado lacrado pode ser tirada ou trocada? Só a que NÃO tem quantidade (tirar uma cor com quantidade tira peças da grade lacrada). */
export const variantePodeSairNoLacrado = (v: { qtd?: number | null }): boolean => n0(v.qtd) <= 0;

/**
 * O produto comprado `draft` (rascunho) volta ao `servidor` SÓ na grade: quantidade total, proporção por tamanho e, por cor (pela `ordem`): quantidade, distribuição por loja e a marca
 * `_touched`; a cor com quantidade que saiu do rascunho volta, a cor nova não leva quantidade, e a cor com quantidade não fica com outra cor. Peso, fornecedor, preço, nome e o resto
 * do rascunho ficam como a pessoa deixou. Sem diferença: devolve o MESMO objeto e `mudou: false`.
 */
export function desfazerGradeCompradaLacrada<P extends GradeCompradaLacre>(draft: P, servidor: P): { draft: P; mudou: boolean } {
  let mudou = false;
  let out: P = draft;

  if (!proporcaoIgual(draft.grade_proporcao, servidor.grade_proporcao)) { out = { ...out, grade_proporcao: servidor.grade_proporcao }; mudou = true; }
  if (n0(draft.qtd_total) !== n0(servidor.qtd_total)) { out = { ...out, qtd_total: servidor.qtd_total }; mudou = true; }

  const porOrdem = new Map(draft.variantes.map((d) => [n0(d.ordem), d]));
  const lista: VarianteCompradaLacre[] = [];
  let mudouVar = false;
  for (const s of servidor.variantes) {
    const d = porOrdem.get(n0(s.ordem));
    if (!d) {
      if (n0(s.qtd) > 0) { lista.push(s); mudouVar = true; } // a cor com quantidade saiu: volta
      continue;
    }
    let x: VarianteCompradaLacre = d;
    if (n0(d.qtd) !== n0(s.qtd)) { x = { ...x, qtd: s.qtd }; if ("_touched" in s || "_touched" in d) x = { ...x, _touched: s._touched }; }
    if (!distIguais(d.distribuicao, s.distribuicao)) { x = { ...x, distribuicao: s.distribuicao }; }
    if (n0(s.qtd) > 0 && ((d.cor_id ?? null) !== (s.cor_id ?? null) || (d.cor_apelido_id ?? null) !== (s.cor_apelido_id ?? null))) {
      x = { ...x, cor_id: s.cor_id ?? null, cor_apelido_id: s.cor_apelido_id ?? null };
    }
    if (x !== d) mudouVar = true;
    lista.push(x);
    porOrdem.delete(n0(s.ordem));
  }
  for (const d of porOrdem.values()) { // cor que o servidor não tem (nova no rascunho)
    if (n0(d.qtd) > 0 || !vazia(d.distribuicao)) {
      const { distribuicao: _drop, ...resto } = d;
      lista.push({ ...resto, qtd: 0, ...("_touched" in d ? { _touched: false } : {}) });
      mudouVar = true;
    } else lista.push(d);
  }

  if (mudouVar) {
    out = { ...out, variantes: lista.sort((a, b) => n0(a.ordem) - n0(b.ordem)) };
    mudou = true;
  }
  return { draft: mudou ? out : draft, mudou };
}

/**
 * Achado I1 nos Sheets do comprado: depois do `mergeDraft`, se o produto FOI LACRADO por outra pessoa desde a base (`fresh` lacrado, `base` aberto), a grade do rascunho volta ao valor do servidor
 * (só ela — o resto da edição continua) e somem os conflitos que a grade daria (o rascunho passou a ser o do servidor nela). Devolve `aviso` (com quem fechou) quando desfez algo; senão o mesmo `m`.
 */
export function aplicarLacreNoMerge<P extends GradeCompradaLacre & { modeloLacre?: Lacre }>(
  m: { valor: P; conflitos: Conflito[] },
  base: P,
  fresh: P,
): { valor: P; conflitos: Conflito[]; aviso: { porNome: string | null } | null } {
  if (!fresh.modeloLacre?.lacrado || base.modeloLacre?.lacrado) return { valor: m.valor, conflitos: m.conflitos, aviso: null };
  const r = desfazerGradeCompradaLacrada(m.valor, fresh);
  if (!r.mudou) return { valor: m.valor, conflitos: m.conflitos, aviso: null };
  const variantesIguaisAoServidor = chave(r.draft.variantes) === chave(fresh.variantes);
  return {
    valor: r.draft,
    conflitos: m.conflitos.filter((c) => c.path !== "qtd_total" && c.path !== "grade_proporcao" && !(c.path === "variantes" && variantesIguaisAoServidor)),
    aviso: { porNome: fresh.modeloLacre.porNome ?? null },
  };
}
