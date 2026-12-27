// E2 (grade do Produto Acabado/Importado <-> card em mão dupla, Deploy E parte d) — a regra PURA das telas do PRODUTO (sem React, sem supabase).
// Complementa `grade-comprado.ts` (quem manda na grade, proporção, textos) com o que só os 2 cards de produto precisam:
//   - `donoDoProduto`          quem manda na grade, a partir da OC do produto que o card já carrega (`produto.oc`);
//   - `textoGradeTravada`      o aviso da grade travada, na precedência do plano: Lacrado > grade real (recebido) > OC;
//   - `manterGradeDoProduto`   a rede de segurança do funil único `onChange`: com OC ou recebimento a grade NÃO muda por aqui (o servidor recusa `grade_pela_oc` / `grade_real_existe`);
//   - `planejadaXRealPorCor`   o bloco "Planejada × Real" (estado `real`), do `grade_detalhe` do item da OC: planejada = pedida, real = max(0, recebida − defeito) — a conta do recebimento no banco;
//   - `ocDifereDoProduto`      com o custo fechado a OC pode mudar sem chegar ao produto (E-d3): a OC está diferente do produto?
//   - `aplicarOcNoMerge`       a OC (ou o recebimento) chegou por OUTRA pessoa com a grade em edição aqui: a grade do rascunho volta ao valor salvo (molde do `aplicarLacreNoMerge` do lacre).
// O que entra no "retrato" da grade do servidor (`_grade_comprado_produto_foto`): quantidade total, proporção e, por cor: cor, apelido, PESO e quantidade. Por isso o peso da cor também fica só leitura
// com OC/recebimento — mudar o peso faria o Salvar do produto ser recusado. A distribuição por loja NÃO entra no retrato e segue editável.

import { donoDaGrade, textoAvisoGradePelaOc, TEXTO_GRADE_REAL_EXISTE, type DonoGrade } from "@/lib/grade-comprado";
import type { OcProdutoInfo } from "@/lib/oc-produto-vinculo";
import type { Conflito } from "@/lib/colab/merge";

export const TEXTO_PLANEJADA_X_REAL = "Planejada × Real";
export const TEXTO_CUSTO_FECHADO_NAO_CARREGOU = "Não foi possível carregar se o custo está fechado. A grade segue só leitura.";

/** A OC do produto como os 2 cards a têm (`OcVinculadaInfo` do Acabado, `OcImportadoInfo` do Importado): só o que esta regra lê. */
export type OcDoProduto = {
  status?: string | null;
  numero?: string | null;
  qtd_total?: number | null;
  grade_detalhe?: unknown;
} | null | undefined;

/** Quem manda na grade deste produto. Vale o status do ITEM do produto (`oc.status`); `custoFechado` só passa adiante. */
export function donoDoProduto(oc: OcDoProduto, custoFechado = false): DonoGrade {
  if (!oc) return donoDaGrade(null, custoFechado);
  // `donoDaGrade` lê só `status` e `numero`; o resto do `OcProdutoInfo` não entra na decisão.
  return donoDaGrade({ status: oc.status === "recebido" ? "recebido" : "encomendado", numero: oc.numero ?? null } as OcProdutoInfo, custoFechado);
}

/** A grade está nas mãos da OC ou da grade real (nem produto nem card mudam)? */
export const gradeTravadaPelaOc = (dono: DonoGrade): boolean => dono.estado !== "livre";

/** O aviso da grade travada: `real` → "Este produto já foi recebido…"; `oc` → "Ajuste pela OC nº X."; `livre` → nada. (O Lacrado vem antes: quem chama põe o texto dele primeiro.) */
export function textoGradeTravada(dono: DonoGrade): string | null {
  if (dono.estado === "real") return TEXTO_GRADE_REAL_EXISTE;
  if (dono.estado === "oc") return textoAvisoGradePelaOc(dono.ocNumero);
  return null;
}

// ── Rede de segurança do `onChange` ─────────────────────────────────────────────────────────────────────────────────────

type VarianteGrade = { ordem: number; cor_id: string | null; cor_apelido_id: string | null; peso: number; qtd: number; distribuicao?: unknown };
export type ProdutoComGrade = { grade_proporcao: Record<string, number>; qtd_total: number; variantes: VarianteGrade[] };

const n0 = (v: unknown): number => Number(v) || 0;

function proporcaoIgual(a: Record<string, number> | null | undefined, b: Record<string, number> | null | undefined): boolean {
  const x = a ?? {}; const y = b ?? {};
  const chaves = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of chaves) if (n0(x[k]) !== n0(y[k])) return false;
  return true;
}

/**
 * Com OC ou recebimento a grade planejada não muda pelo produto: devolve `proposto` com a grade (quantidade total, proporção e, por cor: cor, apelido, peso, quantidade, e a lista de cores) igual à de `atual`.
 * A distribuição por loja da cor (`distribuicao`) e todo o resto (nome, preço, foto, fornecedor…) ficam como a pessoa deixou. Sem diferença: devolve o MESMO objeto e `mudou: false`.
 */
export function manterGradeDoProduto<P extends ProdutoComGrade>(proposto: P, atual: P): { draft: P; mudou: boolean } {
  let mudou = false;
  let out: P = proposto;
  if (!proporcaoIgual(proposto.grade_proporcao, atual.grade_proporcao)) { out = { ...out, grade_proporcao: atual.grade_proporcao }; mudou = true; }
  if (n0(proposto.qtd_total) !== n0(atual.qtd_total)) { out = { ...out, qtd_total: atual.qtd_total }; mudou = true; }

  const propostas = new Map(proposto.variantes.map((v) => [n0(v.ordem), v]));
  let mudouVar = proposto.variantes.length !== atual.variantes.length;
  const lista = atual.variantes.map((a) => {
    const v = propostas.get(n0(a.ordem));
    if (!v) { mudouVar = true; return a; } // a cor saiu do rascunho: volta
    const igual = (v.cor_id ?? null) === (a.cor_id ?? null) && (v.cor_apelido_id ?? null) === (a.cor_apelido_id ?? null) && n0(v.peso) === n0(a.peso) && n0(v.qtd) === n0(a.qtd);
    if (igual) return v;
    mudouVar = true;
    // volta tudo o que é da grade; a marca interna `_touched` (Importado) volta junto e a distribuição fica a da pessoa
    return { ...v, cor_id: a.cor_id ?? null, cor_apelido_id: a.cor_apelido_id ?? null, peso: a.peso, qtd: a.qtd, ...("_touched" in a ? { _touched: (a as { _touched?: unknown })._touched } : {}) };
  });
  if (mudouVar) { out = { ...out, variantes: lista as P["variantes"] }; mudou = true; }
  return { draft: mudou ? out : proposto, mudou };
}

// ── "Planejada × Real" (estado `real`) ──────────────────────────────────────────────────────────────────────────────────

export type LinhaPlanejadaXReal = { ordem: number; planejada: number; real: number };

/**
 * Por cor (pela `ordem` da variante): planejada = Σ pedida e real = Σ max(0, recebida − defeito), do `grade_detalhe` do item da OC (`{"<ordem>":{"<tamanho>":{pedida,recebida,defeito}}}`).
 * A conta do real é a do recebimento no banco (`grades_reais`). Dado malformado conta 0; cor sem linha na OC fica 0 × 0.
 */
export function planejadaXRealPorCor(gradeDetalhe: unknown, ordens: readonly number[]): { linhas: LinhaPlanejadaXReal[]; planejada: number; real: number } {
  const g = gradeDetalhe && typeof gradeDetalhe === "object" ? (gradeDetalhe as Record<string, unknown>) : {};
  const linhas = ordens.map((ordem) => {
    const porTam = g[String(ordem)];
    let planejada = 0; let real = 0;
    if (porTam && typeof porTam === "object") {
      for (const c of Object.values(porTam as Record<string, unknown>)) {
        const cel = (c && typeof c === "object" ? c : {}) as { pedida?: unknown; recebida?: unknown; defeito?: unknown };
        planejada += Math.max(0, n0(cel.pedida));
        real += Math.max(0, n0(cel.recebida) - n0(cel.defeito));
      }
    }
    return { ordem, planejada, real };
  });
  return { linhas, planejada: linhas.reduce((s, l) => s + l.planejada, 0), real: linhas.reduce((s, l) => s + l.real, 0) };
}

// ── Custo fechado × OC (E-d3) ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * A OC está diferente do produto? Com o custo fechado a OC segue editável mas a mudança NÃO chega ao produto nem ao card (E-d3): a tela avisa. Compara a quantidade total e, quando a OC tem
 * grade, a soma por cor (pela `ordem`). OC sem produto = não há o que comparar (`false`).
 */
export function ocDifereDoProduto(
  oc: OcDoProduto,
  produto: { qtd_total: number; variantes: ReadonlyArray<{ ordem: number; qtd: number }> },
): boolean {
  if (!oc) return false;
  if (n0(oc.qtd_total) !== n0(produto.qtd_total)) return true;
  const g = oc.grade_detalhe && typeof oc.grade_detalhe === "object" ? (oc.grade_detalhe as Record<string, unknown>) : {};
  if (Object.keys(g).length === 0) return false;
  const ordens = new Set<number>([...produto.variantes.map((v) => n0(v.ordem)), ...Object.keys(g).map((k) => n0(k))]);
  const { linhas } = planejadaXRealPorCor(g, [...ordens]);
  return linhas.some((l) => l.planejada !== n0(produto.variantes.find((v) => n0(v.ordem) === l.ordem)?.qtd));
}

// ── A OC chegou com a grade em edição (achado I-3 da revisão) ───────────────────────────────────────────────────────────

/** Aviso (1 por produto) quando a OC (ou o recebimento) chega com a tela aberta: a grade que a pessoa tinha mexido sem salvar volta ao valor salvo, o resto continua. (Texto novo da Task 11 — mesmo molde do aviso do lacre.) */
export function textoGradeDesfeitaPelaOc(a: { produto?: string | null; dono: DonoGrade }): string {
  const nome = (a.produto ?? "").trim();
  const n = (a.dono.ocNumero ?? "").trim();
  const oc = n && !n.includes("?") ? `na OC nº ${n}` : "numa OC";
  const fato = a.dono.estado === "real" ? "já foi recebido" : `entrou ${oc}`;
  const sujeito = nome ? `${nome} ${fato}` : `Este produto ${fato}`;
  return `${sujeito}: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.`;
}

/** JSON com as chaves em ordem (e sem `undefined`), para comparar a lista de cores sem depender da ordem de montagem. */
function chave(x: unknown): string {
  if (x === null || typeof x !== "object") return JSON.stringify(x ?? null);
  if (Array.isArray(x)) return `[${x.map(chave).join(",")}]`;
  const o = x as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${chave(o[k])}`).join(",")}}`;
}

/**
 * Depois do `mergeDraft`, se a OC (ou o recebimento) do produto CHEGOU por outra pessoa desde a base (`base` livre, `fresh` com OC), a grade do rascunho volta ao valor do servidor — só ela (quantidade total, proporção
 * e, por cor: cor, apelido, peso, quantidade e a lista de cores; a distribuição por loja e o resto da edição continuam) — e somem os conflitos que a grade daria (o rascunho passou a ser o do servidor nela).
 * Sem isto os campos travam com a edição dentro e todo Salvar é recusado (`grade_pela_oc`). Devolve `aviso` (com o dono da grade) quando desfez algo; senão o mesmo `m`.
 */
export function aplicarOcNoMerge<P extends ProdutoComGrade & { oc?: OcDoProduto }>(
  m: { valor: P; conflitos: Conflito[] },
  base: P,
  fresh: P,
): { valor: P; conflitos: Conflito[]; aviso: { dono: DonoGrade } | null } {
  const donoFresh = donoDoProduto(fresh.oc);
  if (!gradeTravadaPelaOc(donoFresh) || gradeTravadaPelaOc(donoDoProduto(base.oc))) return { valor: m.valor, conflitos: m.conflitos, aviso: null };
  const r = manterGradeDoProduto(m.valor, fresh);
  if (!r.mudou) return { valor: m.valor, conflitos: m.conflitos, aviso: null };
  const varDoRascunho = chave(r.draft.variantes.map((v) => ({ ...v })));
  const varDoServidor = chave(fresh.variantes.map((v) => ({ ...v })));
  return {
    valor: r.draft,
    // `variantes` só deixa de ser conflito se o rascunho ficou IGUAL ao servidor (a distribuição por loja que a pessoa mexeu e o servidor também mexeu segue em disputa — e `meu` passa a ser o valor já revertido)
    conflitos: m.conflitos
      .filter((c) => c.path !== "qtd_total" && c.path !== "grade_proporcao" && !(c.path === "variantes" && varDoRascunho === varDoServidor))
      .map((c) => (c.path === "variantes" ? { ...c, meu: r.draft.variantes } : c)),
    aviso: { dono: donoFresh },
  };
}
