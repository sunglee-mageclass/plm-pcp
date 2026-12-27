// E2 (grade do Produto Acabado/Importado <-> card em mão dupla, Deploy E parte d) — Task 9: a regra PURA da seção "Grade" do card comprado (sem React, sem supabase).
//
// QUEM MANDA NA GRADE (`donoEfetivo`): a OC do produto (item encomendado = `oc`, recebido = `real`) + o Controle de Qualidade do card (o servidor,
// em `_grade_comprado_dono`, diz `real` também com o CQ confirmado e nenhum item recebido). Essa função do servidor NÃO tem EXECUTE para a tela, então
// o Sheet lê o MESMO que ela lê por onde já pode: o item da OC pelo embed do produto (`EMBED_OC_ITEM_PA/PI`) e o status do CQ pela consulta `plan-cq`
// que o card já faz. Leitura com erro ou ainda carregando NUNCA vira `livre`: a grade fica só leitura.
// `donoDaGrade` (src/lib/grade-comprado.ts, Task 8) segue sendo a conta da OC; aqui só se soma o CQ e o estado de leitura.
import { donoDaGrade, linhaNaProporcao, refazerLinhaPeloTotal, TEXTO_SEM_PROPORCAO, TEXTO_VERIFIQUE_PROPORCAO } from "@/lib/grade-comprado";
import { lerGradeForaProporcao, mensagemGradeComprado } from "@/lib/erro-mensagem";
import type { OcProdutoInfo } from "@/lib/oc-produto-vinculo";

export const TEXTO_NAO_CARREGOU_GRADE = "Não foi possível carregar a grade deste produto. Recarregue o card e tente de novo.";
/** A Origem não troca mais com OC ou grade recebida (a mesma frase que o banco devolve em `origem_com_oc`, traduzida em `erro-mensagem.ts`). */
export const TEXTO_ORIGEM_COM_OC =
  mensagemGradeComprado("P0001", "origem_com_oc") ?? "Este card já tem OC ou grade recebida: a origem não pode mais ser trocada.";

export type DonoEfetivo = { estado: "real" | "oc" | "livre" | "erro" | "carregando"; ocNumero: string | null; custoFechado: boolean };
export const DONO_LIVRE: DonoEfetivo = { estado: "livre", ocNumero: null, custoFechado: false };

/** A leitura do Controle de Qualidade do card (`plan-cq`): `confirmado` = o CQ (Pré) está confirmado — a MESMA condição do servidor (`q.status = 'confirmado'`),
 *  não o `cqLiberado` (que ainda exige o Pós quando há serviço pós-costura). */
export type LeituraCq = {
  carregando: boolean; erro: boolean; confirmado: boolean;
  /** A grade REAL do card lida do CAD (`gradeRealDoCad`); `null`/ausente = nenhuma cor com real lançada. */
  real?: Record<number, Record<string, number>> | null;
};

export function donoEfetivo(i: {
  /** Só vale para card comprado salvo, com o módulo da origem ligado (o mesmo `on` do `useGradeComprado`). */
  aplicavel: boolean;
  carregandoProduto: boolean;
  erroProduto: boolean;
  oc: OcProdutoInfo | null;
  custoFechado: boolean;
  cq: LeituraCq;
}): DonoEfetivo {
  if (!i.aplicavel) return { ...DONO_LIVRE, custoFechado: i.custoFechado === true };
  if (i.erroProduto || i.cq.erro) return { estado: "erro", ocNumero: null, custoFechado: i.custoFechado === true };
  if (i.carregandoProduto || i.cq.carregando) return { estado: "carregando", ocNumero: null, custoFechado: i.custoFechado === true };
  const base = donoDaGrade(i.oc, i.custoFechado);
  return i.cq.confirmado ? { ...base, estado: "real" } : base;
}

// ── comparações de linha ────────────────────────────────────────────────────────────────────────────────────────────────

type Linhas = Record<number, Record<string, number>>;
/** A linha como o servidor a vê: quantidades arredondadas, só as maiores que 0. */
function canon(linha: Record<string, unknown> | null | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(linha ?? {})) {
    const n = Math.round(Number(v) || 0);
    if (n > 0) out[k] = n;
  }
  return out;
}
const mesmaLinha = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};
const ordensDe = (...mapas: Record<string, unknown>[]): number[] => {
  const s = new Set<number>();
  for (const m of mapas) for (const k of Object.keys(m)) { const n = Number(k); if (Number.isInteger(n)) s.add(n); }
  return [...s].sort((a, b) => a - b);
};

/** As cores (`ordem`) cuja linha MUDOU entre `base` e `atual` — o servidor só confere a proporção dessas (as outras seguem como estão). */
export function coresMudadas(base: Linhas, atual: Linhas): number[] {
  return ordensDe(base, atual).filter((o) => !mesmaLinha(canon(base[o]), canon(atual[o])));
}

/** `null` se tudo certo; senão a frase para o aviso do Salvar (nada é enviado ao servidor). Só olha as cores mudadas. */
export function conferirProporcaoParaSalvar(i: {
  acessorio: boolean;
  proporcao: Record<string, number>;
  base: Linhas;
  atual: Linhas;
  nomeDaCor: (ordem: number) => string;
}): string | null {
  const fora = coresMudadas(i.base, i.atual).filter((o) => !linhaNaProporcao(i.acessorio, i.proporcao, i.atual[o] ?? {}).ok);
  if (fora.length === 0) return null;
  if (!i.acessorio && Object.keys(refazerLinhaPeloTotal(false, i.proporcao, 1)).length === 0) return TEXTO_SEM_PROPORCAO;
  const nomes = fora.map((o) => i.nomeDaCor(o));
  return `${TEXTO_VERIFIQUE_PROPORCAO} ${nomes.length === 1 ? `A cor ${nomes[0]} não segue` : `As cores ${nomes.join(", ")} não seguem`} a proporção do produto.`;
}

/** A OC (o que foi PEDIDO por cor × tamanho) é diferente da grade que o card tem? Só faz sentido com custo fechado (o aviso `TEXTO_OC_DIFERE_CUSTO_FECHADO`). */
export function ocDifereDoCard(oc: OcProdutoInfo | null, card: Linhas): boolean {
  if (!oc) return false;
  const pedidas: Linhas = {};
  for (const [ordem, porTam] of Object.entries(oc.grade_detalhe ?? {})) {
    const linha: Record<string, number> = {};
    for (const [t, c] of Object.entries(porTam ?? {})) linha[t] = Number((c as any)?.pedida) || 0;
    pedidas[Number(ordem)] = linha;
  }
  return ordensDe(pedidas, card).some((o) => !mesmaLinha(canon(pedidas[o]), canon(card[o])));
}

/** A grade REAL do item da OC: recebida − defeito por cor × tamanho (nunca negativa). Chave = `ordem` da cor. */
export function gradeRealDoOc(oc: OcProdutoInfo | null): Linhas {
  const out: Linhas = {};
  for (const [ordem, porTam] of Object.entries(oc?.grade_detalhe ?? {})) {
    const linha: Record<string, number> = {};
    for (const [t, c] of Object.entries(porTam ?? {})) {
      linha[t] = Math.max(0, (Number((c as any)?.recebida) || 0) - (Number((c as any)?.defeito) || 0));
    }
    out[Number(ordem)] = linha;
  }
  return out;
}

/** "G 1 · M 2 · P 1" — na ordem das colunas da tela; `rotulo` troca a chave cheia ("38|P") pelo lado escolhido em "Tamanho em". */
export function textoLinha(linha: Record<string, number>, colunas: { chave: string; rotulo: string }[]): string {
  const ordem = colunas.length > 0 ? colunas : Object.keys(linha).map((k) => ({ chave: k, rotulo: k }));
  return ordem.filter((c) => Number(linha[c.chave]) > 0).map((c) => `${c.rotulo} ${linha[c.chave]}`).join(" · ");
}

/**
 * A grade REAL do card, como o servidor a conta: `cad_grades.grades_reais` por cor (`variante_numero` = `ordem`), só nas cores com `grade_total_real` preenchido (o critério de `_grade_mapa_cad`: sem total real
 * vale a planejada, ou seja, "real ainda não lançada"). Tolera dado malformado (jsonb que não é objeto, número ilegível = 0, cor sem número). `null` = nenhuma cor com real.
 */
export function gradeRealDoCad(cadGrades: unknown): Linhas | null {
  const lista = Array.isArray(cadGrades) ? cadGrades : cadGrades && typeof cadGrades === "object" ? [cadGrades] : [];
  const out: Linhas = {};
  for (const r of lista) {
    const linha = r as { variante_numero?: unknown; grades_reais?: unknown; grade_total_real?: unknown } | null;
    const ordem = Number(linha?.variante_numero);
    if (!linha || !Number.isInteger(ordem) || linha.grade_total_real === null || linha.grade_total_real === undefined) continue;
    const gr = linha.grades_reais && typeof linha.grades_reais === "object" && !Array.isArray(linha.grades_reais) ? (linha.grades_reais as Record<string, unknown>) : {};
    const l: Record<string, number> = {};
    for (const [t, v] of Object.entries(gr)) l[t] = Math.max(0, Math.round(Number(v) || 0));
    out[ordem] = l;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * Recusa `grade_fora_proporcao: v<n> esperado {…}` do SERVIDOR (corrida: a pré-conferência passou e outra pessoa mudou a proporção) com o NOME da cor — `v<n>` é a `ordem` da cor, que `nomeDaCor` traduz.
 * Não repete a linha esperada do servidor (as chaves podem vir com `?`); `esperado {}` = produto sem proporção. `null` = o erro não é desse caso (ou a mensagem é ilegível: vale o texto genérico de `mensagemErro`).
 */
export function textoGradeForaProporcaoDoErro(e: unknown, nomeDaCor: (ordem: number) => string | null | undefined): string | null {
  const x = e as { code?: unknown; message?: unknown } | null;
  if (x?.code !== "P0001" || typeof x.message !== "string") return null;
  const f = lerGradeForaProporcao(x.message);
  if (!f) return null;
  if (Object.keys(f.esperado).length === 0) return TEXTO_SEM_PROPORCAO;
  const nome = nomeDaCor(f.varianteNumero)?.trim() || `Cor ${f.varianteNumero}`;
  return `${TEXTO_VERIFIQUE_PROPORCAO} A cor ${nome} não segue a proporção do produto.`;
}

/** Aviso (toast) quando o produto passou a ter OC ou recebimento COM a grade da tela editada e não salva: o rascunho da grade volta ao que o servidor tem. */
export function textoGradeDescartadaPeloDono(estado: "oc" | "real", nome: string | null | undefined, ocNumero: string | null | undefined): string {
  const n = (nome ?? "").trim();
  const oc = (ocNumero ?? "").trim();
  const motivo = estado === "oc" ? `agora está numa OC${oc ? ` (nº ${oc})` : ""} e é a OC que manda na grade` : "já foi recebido e a grade planejada não muda mais";
  return `Este produto${n ? ` (${n})` : ""} ${motivo}: as mudanças que você não tinha salvo na grade foram desfeitas. O resto do que você digitou continua.`;
}
