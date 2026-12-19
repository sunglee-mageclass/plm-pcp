// O que muda a BAIXA DE ESTOQUE quando se salva a Explosão de um produto JÁ ENVIADO (Deploy B; plano docs/superpowers/plans/2026-12-18-baixa-salvar-explosao-enviada.md, D1–D5).
// Puro e sem React: a tela só usa isto para ANTECIPAR a pergunta "isto muda a baixa de estoque?" — quem decide de verdade é o banco (`salvar_explosao`, migration 700000).
// Anti-drift TS ⇄ SQL: tests/fixtures/explosao-baixa-casos.ts (mesmos casos nos dois lados). Mexeu na regra? Mexe no TS, no SQL e na fixture.
//
// A regra (a mesma do banco):
//   1. "Mudou" = GRAVADO antes × o que ficaria gravado DEPOIS do Salvar. Folhas não contam (nem fazem parte da entrada).
//   2. VAZIO ≠ 0, sempre: a comparação é por igualdade de valor com `null` à parte (como `IS DISTINCT FROM`); nunca `?? 0` nem `|| 0`.
//      null → 0 muda, 0 → null muda (e é recusado pelo banco: ver `esvazia`), null → null não muda.
//   3. PRECISÃO = a das colunas: numeric(10,2) (`cad_tecido_variantes.metragem_enviada`, migration 20260611163739 l.182; `cad_aviamentos.quantidade_separar` e
//      `cad_etiquetas.quantidade_enviar`, l.203–204 e 20260617190000 l.13; os gravadores fazem `ROUND(…, 2)`, migration 20261231420000). O valor do rascunho é
//      arredondado a 2 casas, meio para CIMA (afastando do zero, como o cast/ROUND do Postgres), PELO TEXTO decimal — `toFixed`/`roundTo` erram o empate (1,005).
//      Diferença menor que meio centavo e ponto flutuante (0,1 + 0,2 × 0,3) NÃO são mudança. A comparação é em CENTAVOS INTEIROS.
//   4. A chave de cada linha é o ID estável (id da variante do CAD; par aviamento × variante; id da linha de insumo), NUNCA a posição.
//   5. Linha gravada que não vai no rascunho conserva; chave do rascunho sem linha gravada é ignorada (os gravadores só fazem UPDATE das linhas que casam).
//   6. Metragem: valor ausente, `undefined`, `null` ou não finito no rascunho = "a tela não informou" → o banco conserva o gravado (COALESCE) → não muda.
//      Aviamento e insumo: `null` = VAZIO (a linha fica vazia); `undefined` = a chave nem vai no JSON → conserva; número negativo vira 0 (GREATEST(x, 0)).
//   7. Insumo com "por tamanho" preenchido: compara o `quantidade_enviar` GRAVADO como qualquer outro (o estoque lê o mapa, mas a regra é a do gravado: conservadora).
import type { Conferido } from "@/lib/explosao-conferencia";

/** O que o banco ou a tela entrega: número, numeric em texto ("100.00") ou vazio. */
export type Cru = number | string | null | undefined;

/** Uma linha GRAVADA (a base da comparação). `valor` vem CRU do CAD: `null` = vazio. Aviamento = valor do GRUPO (aviamento × variante: vazio só se TODAS as linhas são vazias, senão a soma). */
export type LinhaBase = { chave: string; rotulo: string; valor: Cru };
export type BaixaBase = {
  /** `cad_tecido_variantes`: chave = id da variante do CAD; valor = `metragem_enviada` GRAVADA (NULL possível na coluna — a tela a coage a 0, o gravado cru é o que vale aqui). */
  tecido: ReadonlyArray<LinhaBase>;
  /** par aviamento × variante: chave = `chaveVarianteAviamento(aviamento_id, variante_aviamento_id)`; valor = `valorDoGrupo` das linhas do CAD. */
  aviamentos: ReadonlyArray<LinhaBase>;
  /** `cad_etiquetas`: chave = id da linha; valor = `quantidade_enviar` GRAVADO. */
  insumos: ReadonlyArray<LinhaBase>;
};
/** O rascunho = o que o Salvar MANDARIA (chave → valor; chave ausente = a linha nem vai). Cada bloco é opcional. */
export type BaixaRascunho = {
  tecido?: Readonly<Record<string, Cru>>;
  aviamentos?: Readonly<Record<string, Cru>>;
  insumos?: Readonly<Record<string, Cru>>;
};

export type MudancaLinha = {
  chave: string;
  rotulo: string;
  /** o gravado (2 casas); `null` = vazio */
  de: Conferido;
  /** o que ficaria gravado (2 casas); `null` = vazio */
  para: Conferido;
  /** passou de NÚMERO (inclusive 0) para VAZIO: depois de enviado o banco RECUSA (só aviamento e insumo; metragem nunca esvazia) */
  esvazia: boolean;
};
export type MudancaDeEstoque = { tecido: MudancaLinha[]; aviamentos: MudancaLinha[]; insumos: MudancaLinha[] };

const temChave = (o: object | undefined, k: string): boolean => !!o && Object.prototype.hasOwnProperty.call(o, k);

/**
 * Valor em CENTAVOS INTEIROS, como o banco o grava em numeric(10,2); `null` = vazio (ou não é um número). `naoNegativo` = a trava dos gravadores de aviamento e insumo
 * (`GREATEST(x, 0)` ANTES do `ROUND`); a metragem não a tem. Arredonda PELO TEXTO decimal (o empate de meio centavo sobe, afastando do zero).
 */
export function emCentavos(v: Cru, naoNegativo: boolean): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" && v.trim() === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return null;
  const x = naoNegativo && n < 0 ? 0 : n;
  const a = Math.abs(x);
  const texto = String(a);
  // notação exponencial (1e-9, 1.5e-7): não dá para emendar "e2"; é minúsculo demais para o empate importar
  const c = /e/i.test(texto) ? Math.round(a * 100) : Math.round(Number(`${texto}e2`));
  return x < 0 && c !== 0 ? -c : c;
}
const deCentavos = (c: number | null): Conferido => (c === null ? null : c / 100);

function bloco(base: ReadonlyArray<LinhaBase>, rascunho: Readonly<Record<string, Cru>> | undefined, ehTecido: boolean): MudancaLinha[] {
  const out: MudancaLinha[] = [];
  for (const l of base) {
    if (!temChave(rascunho, l.chave)) continue; // a linha nem vai no payload: conserva
    const r = (rascunho as Readonly<Record<string, Cru>>)[l.chave];
    if (r === undefined) continue; // `undefined` some no JSON: conserva (aviamento e insumo também)
    const depois = emCentavos(r, !ehTecido);
    if (ehTecido && depois === null) continue; // metragem null/não finita = a tela não informou: o banco conserva o gravado
    const antes = emCentavos(l.valor, false); // o gravado nunca é "corrigido": null continua vazio
    if (antes === depois) continue;
    out.push({ chave: l.chave, rotulo: l.rotulo, de: deCentavos(antes), para: deCentavos(depois), esvazia: antes !== null && depois === null });
  }
  return out;
}

/** O que o Salvar mudaria na baixa de estoque, nos 3 blocos (tecido, aviamentos, insumos), na ORDEM da base. Vazio em todos = salvar como hoje, sem pergunta. */
export function mudancaDeEstoque(base: BaixaBase, rascunho: BaixaRascunho): MudancaDeEstoque {
  return {
    tecido: bloco(base.tecido, rascunho.tecido, true),
    aviamentos: bloco(base.aviamentos, rascunho.aviamentos, false),
    insumos: bloco(base.insumos, rascunho.insumos, false),
  };
}

/** Alguma linha mexe no estoque? (a janela só abre se sim) */
export function mudaEstoque(m: MudancaDeEstoque): boolean {
  return m.tecido.length > 0 || m.aviamentos.length > 0 || m.insumos.length > 0;
}

/** As linhas que passariam de número para vazio (aviamentos e depois insumos): o banco recusa, a janela não deve confirmar. */
export function linhasQueEsvaziam(m: MudancaDeEstoque): MudancaLinha[] {
  return [...m.aviamentos, ...m.insumos].filter((l) => l.esvazia);
}

// ── Textos da confirmação ("Isto muda a baixa de estoque") ───────────────────────────────────────────────────────────────────────────────────────

/** Quantidade escrita para a pessoa: vazio = "vazio" (NUNCA "0,00" — o `fmtNum(null)` devolveria isso); 0 = "0"; até 2 casas, vírgula decimal. `unidade` (ex.: " m") só vai em número. */
export function textoQtd(v: Conferido, unidade = ""): string {
  if (v === null) return "vazio";
  return `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}${unidade}`;
}

export type BlocoResumo = {
  bloco: "tecido" | "aviamentos" | "insumos";
  titulo: string;
  /** frase extra do bloco (ou `null`) */
  nota: string | null;
  /** "Rótulo — de X para Y" */
  linhas: string[];
};

/** As linhas "de X para Y" da janela, SÓ dos blocos que mudaram, na ordem tecido, aviamentos, insumos. Vazio escrito "vazio". */
export function resumoConfirmacao(m: MudancaDeEstoque): BlocoResumo[] {
  const linha = (l: MudancaLinha, un: string) => `${l.rotulo} — de ${textoQtd(l.de, un)} para ${textoQtd(l.para, un)}`;
  const out: BlocoResumo[] = [];
  if (m.tecido.length > 0) {
    out.push({ bloco: "tecido", titulo: "Tecido", nota: "A baixa de tecido será refeita.", linhas: m.tecido.map((l) => linha(l, " m")) });
  }
  if (m.aviamentos.length > 0) {
    out.push({ bloco: "aviamentos", titulo: "Aviamentos", nota: null, linhas: m.aviamentos.map((l) => linha(l, "")) });
  }
  if (m.insumos.length > 0) {
    out.push({ bloco: "insumos", titulo: "Insumos", nota: null, linhas: m.insumos.map((l) => linha(l, "")) });
  }
  return out;
}

/** A situação do produto na hora de mexer na baixa (RF-8: passou do corte pode, "com um aviso em destaque e o registro de quem mudou"). */
export type SituacaoDoProduto = { servico?: boolean | null; cqPre?: boolean | null; cqPos?: boolean | null; lancado?: boolean | null };

/** Os avisos em destaque da janela; lista vazia = produto que ainda não passou do corte (sem aviso). */
export function avisosDaSituacao(s: SituacaoDoProduto): string[] {
  const out: string[] = [];
  if (s.servico === true) out.push("Este produto já tem serviço lançado.");
  if (s.cqPre === true) out.push("O CQ Pré deste produto já está confirmado.");
  if (s.cqPos === true) out.push("O CQ Pós deste produto já está confirmado.");
  if (s.lancado === true) out.push("Este produto já foi lançado.");
  return out;
}

// ── Rótulos do registro na Auditoria ─────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Os 2 verbos que o registro da baixa grava (`_audit_acao`, plano D6): `alterou_baixa` (a quantidade mudou) e `refez_baixa` (nada mudou: Reenviar). Chegam com `acao = 'editar'`,
 * então `ACAO_META` não os distingue; o texto da coluna `verbo` sai daqui até a Auditoria global (`src/lib/auditoria/verbos.ts`, VERBOS fechado) listá-los.
 */
export const ROTULO_VERBO_BAIXA = { alterou_baixa: "Alterou a baixa de estoque", refez_baixa: "Refez a baixa de estoque" } as const;

// As linhas do registro têm o RÓTULO como chave (plano D6): "<aviamento> · <variante> — a separar", "<insumo> · <cor> — a enviar" (par repetido ganha " (2)", do 64º),
// "<tecido> · <cor> — enviada (m)" / "— baixada (m)" / "— falta (m)". Os valores vão em número (vazio = null).
const RE_CONFERIDA = / — a (?:separar|enviar)(?: \(\d+\))?$/;
const RE_METROS = / — (?:enviada|baixada|falta) \(m\)$/;

/**
 * O valor de uma linha do registro da baixa, escrito para a pessoa — ou `null` se a linha NÃO é dessas (quem chama segue o caminho de sempre). Aviamento e insumo: vazio
 * = "vazio" (não "—": vazio é diferente de 0), 0 = "0". Tecido sem valor devolve `null` (cai no "—" de sempre). Número com vírgula, até 2 casas.
 */
export function valorDoRegistroDaBaixa(campo: string, v: unknown): string | null {
  const conferida = RE_CONFERIDA.test(campo);
  if (!conferida && !RE_METROS.test(campo)) return null;
  if (v === null || v === undefined || v === "") return conferida ? "vazio" : null;
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  return Number.isFinite(n) ? textoQtd(n) : null;
}
