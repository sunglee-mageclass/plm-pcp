// PR-GRADE-2 — EDIÇÃO da grade de tamanhos de UM produto REVENDA na Lista tipo Excel (PURO: sem React; o banco entra por parâmetro).
//
// Por que SÓ a revenda edita na lista: o INTERNO (e o IMPORTADO) gravam a grade pelo `salvar_modelo_bom`, que APAGA o BOM inteiro e o
// reinsere (persistir-bom.ts) — editar só a grade pela lista reconstruiria a ficha (frágil: pode apagar o BOM). A REVENDA tem a RPC
// dedicada `salvar_grade_revenda` (a MESMA do Sheet): estado COMPLETO só da grade, não toca o BOM. Interno/importado = só-leitura +
// botão "abrir no Sheet na seção da grade".
//
// Regras (todas as do Sheet, reaproveitando as funções dele — nada de regra de save duplicada):
//  - payload = estado COMPLETO da grade (`linhasGradeComprado`; linha ausente = apagada) montado sobre a grade do SERVIDOR lida AGORA
//    (`lerGradeServidorComprado`: `rev` + grade num SELECT só) com as células EDITADAS por cima — nunca regrava grade velha;
//  - CAS por `rev` (`_rev_base` = o `rev` de quando a grade foi lida) + conferência de CONTEÚDO (`gradeCompradoMudouNoServidor`): a RPC
//    não sobe o `rev`, então duas pessoas salvando só a grade só se enxergam pelo conteúdo. Qualquer diferença = P0409 (a tela recarrega
//    SÓ aquela grade e avisa; o rascunho fica para a pessoa conferir);
//  - trava: sem permissão ou tela só-leitura. PR-3: a REVENDA edita MESMO depois do envio à Explosão, igual ao Sheet (onde o Planejamento
//    ainda edita a grade pós-corte); o envio só tira a vez de quem edita SÓ o Desenvolvimento (`devBloqueado`, como o Sheet).
//    ⚠️ Vale SÓ para a revenda: interno/importado seguem só-leitura + botão do Sheet (gravam pelo BOM).
//  - LACRADO (dez/2026): produto fechado trava a grade planejada — a lista mostra o MESMO texto da faixa do Sheet e do banco (`textoGradeLacrada`).
//    Vem DEPOIS da permissão (quem nem poderia editar vê o motivo da permissão, como no envio à Explosão). O servidor recusa de qualquer jeito.
//  - E2 (dez/2026, mão dupla produto ↔ card): a grade tem um DONO (`donoDaGrade`). `real` (já recebido) e `oc` (a OC manda) deixam a grade só leitura com o aviso do
//    dono — DEPOIS do lacre; o bloco "Planejada × Real" fica no Sheet e na tela do produto (na lista só o texto). Em `livre` a cor editada é conferida na PROPORÇÃO do
//    produto antes de salvar (`coresForaDaProporcao`: a MESMA conta do banco, `_grade_comprado_confere`) e a lista sugere a linha certa; o servidor confere de novo.
import {
  gradeCompradoDoServidor,
  gradeCompradoMudouNoServidor,
  linhasGradeComprado,
} from "@/components/planejamento/planejamento-detail/comprado";
import type { GradeRowDb } from "@/components/planejamento/planejamento-detail/ficha/ficha-calc";
import { resolverPermissoesSheet } from "@/components/planejamento/planejamento-detail/permissoes-sheet";
import { MOTIVO_SEM_PERMISSAO } from "@/lib/grade-bloqueio";
import {
  linhaNaProporcao,
  TEXTO_GRADE_REAL_EXISTE,
  TEXTO_SEM_PROPORCAO,
  TEXTO_VERIFIQUE_PROPORCAO,
  textoAvisoGradePelaOc,
  type DonoGrade,
} from "@/lib/grade-comprado";
import { lerGradeForaProporcao, mensagemGradeComprado } from "@/lib/erro-mensagem";
import { ehMotivoGradePeloDono } from "@/lib/grade-dono-recusa";
import { textoGradeLacrada, type Lacre } from "@/lib/lacrado";
import { ehOrigemComprada, normalizarOrigem } from "@/lib/origem";
import { ConflitoProdutoError } from "./salvar";

export const MOTIVO_ENVIADO_EXPLOSAO =
  "Produto enviado à Explosão: a grade só muda pelo botão Editar do card.";
export const MOTIVO_IMPORTADO =
  "A grade do importado grava junto com a ficha do Desenvolvimento — só quem edita o Desenvolvimento a altera.";
export const MOTIVO_SEM_PERMISSAO_GRADE = "Sem permissão para editar esta grade.";
export const TEXTO_CONFLITO_GRADE =
  "Outra pessoa alterou a grade deste produto agora há pouco. A grade foi atualizada — confira as suas quantidades e salve de novo.";
/** Texto do botão que abre o Sheet já na seção da grade (interno/importado). */
export const TEXTO_ABRIR_SHEET_GRADE = "Editar a grade no Sheet";

/** Seção do Sheet (`Secao id`) que tem a grade: comprado = "grade_revenda"; interno = "grade" (mesma regra de `PlanejamentoDetail`). */
export function secaoGradeDaOrigem(origem: string | null | undefined): "grade_revenda" | "grade" {
  return ehOrigemComprada(normalizarOrigem(origem)) ? "grade_revenda" : "grade";
}

/** A grade deste produto pode ser EDITADA na lista? Só a REVENDA (RPC dedicada); interno/importado abrem o Sheet. */
export function gradeEditavelNaLista(origem: string | null | undefined): boolean {
  return normalizarOrigem(origem) === "revenda";
}

/**
 * Por que a grade da REVENDA não edita (ou `null` = edita). Precedência: tela inteira só-leitura > sem permissão > produto lacrado > já recebido (`real`) > OC manda (`oc`).
 * Permissão = a do Sheet (`compartilhadoBloqueado`): Planejamento edita SEMPRE (inclusive depois da Explosão); o Desenvolvimento só com o
 * card ainda NÃO enviado (`devBloqueado = !podeEditarDev || enviadoCad`, a mesma conta do Sheet). O banco recusa o resto (42501).
 */
export function motivoGradeRevendaSomenteLeitura(i: {
  readOnly: boolean;
  /** Só tira a vez de quem edita apenas o Desenvolvimento — NÃO trava mais a revenda do Planejamento (PR-3). */
  enviadoCad?: boolean | null | undefined;
  canEdit: (chave: string) => boolean;
  /** O lacre do card (`lacreDaLinha(modelo)`): lacrado trava a grade planejada. Ausente/aberto = não trava. */
  lacre?: Pick<Lacre, "lacrado" | "porNome"> | null;
  /** Quem manda na grade (`donoDaGrade`, mais o CQ confirmado que o servidor também conta como `real`). `null`/ausente/`livre` = ninguém: não trava. */
  dono?: DonoGrade | null;
}): string | null {
  if (i.readOnly) return MOTIVO_SEM_PERMISSAO;
  const podeEditarPlanejamento = i.canEdit("criacao_planejamento");
  const podeEditarDev = i.canEdit("criacao_desenvolvimento");
  const perm = resolverPermissoesSheet({
    podeEditarPlanejamento,
    podeEditarDev,
    devBloqueado: !podeEditarDev || !!i.enviadoCad,
  });
  if (perm.compartilhadoBloqueado) {
    // Igual ao Sheet: quem ainda edita o Dev (mas o card já foi à Explosão) é mandado ao botão Editar do card.
    return podeEditarDev && i.enviadoCad ? MOTIVO_ENVIADO_EXPLOSAO : MOTIVO_SEM_PERMISSAO_GRADE;
  }
  if (i.lacre?.lacrado === true) return textoGradeLacrada(i.lacre);
  if (i.dono?.estado === "real") return TEXTO_GRADE_REAL_EXISTE;
  if (i.dono?.estado === "oc") return textoAvisoGradePelaOc(i.dono.ocNumero);
  return null;
}

export type GradePorCor = Record<number, Record<string, number>>;

const SEP = "::";
/** Chave de UMA célula no rascunho (`useCardDraft` é plano): `<variante_numero>::<tamanho>` — o tamanho pode ter "|" ("36|PP"). */
export const chaveCelula = (num: number, tam: string) => `${num}${SEP}${tam}`;
export function separarChave(chave: string): { num: number; tam: string } {
  const i = chave.indexOf(SEP);
  return { num: Number(chave.slice(0, i)), tam: chave.slice(i + SEP.length) };
}

/** A grade do servidor → mapa PLANO de células (cores × tamanhos, vazio = 0): é a `base` do rascunho. */
export function celulasDaGrade(
  grades: GradePorCor,
  nums: readonly number[],
  tamanhos: readonly string[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const num of nums)
    for (const t of tamanhos) out[chaveCelula(num, t)] = Number(grades[num]?.[t]) || 0;
  return out;
}

/** Quantidade digitada → inteiro ≥ 0 (igual ao `setCelulaGradeRevenda` do Sheet). */
export const qtdValida = (v: unknown) => Math.max(0, Math.trunc(Number(v)) || 0);

/** Grade do SERVIDOR (linhas) + células editadas por cima → estado COMPLETO (`{variante_numero: {tamanho: qtd}}`). Linhas órfãs ficam. */
export function aplicarMudancas(
  servidor: readonly GradeRowDb[],
  mudancas: Record<string, number>,
): GradePorCor {
  const out = gradeCompradoDoServidor([...servidor]);
  for (const [k, v] of Object.entries(mudancas)) {
    const { num, tam } = separarChave(k);
    out[num] = { ...(out[num] ?? {}), [tam]: qtdValida(v) };
  }
  return out;
}

export type EntradaSalvarGrade = {
  modeloId: string;
  /** `rev` de `modelos` de quando a grade foi LIDA (ou o que esta própria sessão já subiu). `null` = não sabemos: vira conflito (relê). */
  revBase: number | null | undefined;
  /** A grade como a pessoa a VIU (a última leitura do servidor): se o servidor já não é isto, alguém salvou no meio. */
  conferida: GradePorCor;
  /** SÓ as células editadas (`chave → qtd`). */
  mudancas: Record<string, number>;
  /** `lerGradeServidorComprado` (rev + grade num SELECT; rev ≠ revBase ⇒ P0409; erro ⇒ lança). Injetável nos testes. */
  lerServidor: (modeloId: string, revBase: number) => Promise<GradeRowDb[]>;
  /** `supabase.rpc`. */
  rpc: (nome: string, args: Record<string, unknown>) => PromiseLike<{ error: unknown }>;
};

/**
 * Salva a grade de UM produto REVENDA pela RPC dedicada (a do Sheet). Lança `ConflitoProdutoError` (P0409) se o `rev` ou a grade do
 * servidor já não são os que a pessoa viu — NADA é gravado nesse caso. Devolve o estado COMPLETO que foi enviado.
 */
export async function salvarGradeRevenda(o: EntradaSalvarGrade): Promise<GradePorCor> {
  if (o.revBase == null) throw new ConflitoProdutoError(TEXTO_CONFLITO_GRADE);
  const servidor = await o.lerServidor(o.modeloId, o.revBase);
  if (gradeCompradoMudouNoServidor(JSON.stringify(o.conferida), servidor))
    throw new ConflitoProdutoError(TEXTO_CONFLITO_GRADE);
  const estado = aplicarMudancas(servidor, o.mudancas);
  const { error } = await o.rpc("salvar_grade_revenda", {
    _modelo_id: o.modeloId,
    _grades: linhasGradeComprado(estado),
    _rev_base: o.revBase,
  });
  // Sobe COMO VEM, inclusive a recusa de campos obrigatórios (`obrigatorios_faltando`, P0001; a trava aqui é DURA, R2, sem a regra 3): quem traduz é `textoErroSalvar` (salvar.ts),
  // que acrescenta "Nesta lista é preciso preencher todos de uma vez…". Não vira conflito (P0409) e o rascunho da grade fica para a pessoa preencher no card.
  if (error) throw error;
  return estado;
}

// ── Proporção por cor (E2) ──────────────────────────────────────────────────────────────────────────────────────────────

/** Uma cor cuja linha NÃO está na proporção do produto: a linha como está, a que o produto daria para o mesmo total (`esperado`) e se o produto nem tem proporção. */
export type CorForaProporcao = { num: number; atual: Record<string, number>; esperado: Record<string, number>; semProporcao: boolean };

/**
 * As cores TOCADAS cuja linha não segue a proporção do produto — a conta do banco (`_grade_comprado_confere`, que só olha a linha que MUDOU no Salvar), feita antes de salvar.
 * `linhaDe(num)` = a linha COMPLETA da cor como ficaria (a do servidor com as células editadas por cima). Cor sem peça (soma 0) passa. Acessórios: sempre `{UN: total}`.
 * `proporcao` = o `grade_proporcao` do produto (tamanho → peso); sem proporção (fora Acessórios) com a linha preenchida = fora, `semProporcao` (o conserto é no produto).
 */
export function coresForaDaProporcao(o: {
  acessorio: boolean;
  proporcao: Record<string, number> | null | undefined;
  tocadas: readonly number[];
  linhaDe: (num: number) => Record<string, number>;
}): CorForaProporcao[] {
  const out: CorForaProporcao[] = [];
  for (const num of [...new Set(o.tocadas)].sort((a, b) => a - b)) {
    const atual = o.linhaDe(num);
    const r = linhaNaProporcao(o.acessorio, o.proporcao ?? {}, atual);
    if (!r.ok) out.push({ num, atual, esperado: r.esperado, semProporcao: !o.acessorio && Object.keys(r.esperado).length === 0 });
  }
  return out;
}

/** A linha do servidor de uma cor com as células editadas por cima (chave de célula → qtd; só as da cor `num`). Valor ≤ 0 tira o tamanho. */
export function linhaComEdicoes(servidor: Record<string, number> | undefined, editadas: Record<string, number>, num: number): Record<string, number> {
  const linha: Record<string, number> = { ...(servidor ?? {}) };
  for (const [k, v] of Object.entries(editadas)) {
    const c = separarChave(k);
    if (c.num === num) linha[c.tam] = qtdValida(v);
  }
  return linha;
}

/** "PP 6 · P 6" — a linha certa em palavras (só tamanhos com peça; `rotulo` traduz a chave do tamanho, ex.: "36|PP" → "PP"). */
export function textoLinhaSugerida(esperado: Record<string, number>, rotulo: (tam: string) => string = (t) => t): string {
  return Object.entries(esperado)
    .filter(([, q]) => q > 0)
    .map(([t, q]) => `${rotulo(t)} ${q}`)
    .join(" · ");
}

/** O texto de UMA cor fora da proporção: "A grade da cor Branco não segue a proporção do produto. Para o total 10, a linha certa é: PP 5 · P 5. Verifique a proporção." */
export function textoCorForaProporcao(f: CorForaProporcao, cor: string, rotulo?: (tam: string) => string): string {
  if (f.semProporcao) return `${cor}: ${TEXTO_SEM_PROPORCAO}`;
  const linha = textoLinhaSugerida(f.esperado, rotulo);
  const total = Object.values(f.esperado).reduce((s, x) => s + x, 0);
  const base = `A grade da cor ${cor} não segue a proporção do produto.`;
  return linha ? `${base} Para o total ${total}, a linha certa é: ${linha}. ${TEXTO_VERIFIQUE_PROPORCAO}` : `${base} ${TEXTO_VERIFIQUE_PROPORCAO}`;
}

/**
 * A recusa `grade_fora_proporcao: v<n> esperado …` que o banco devolveu (aba velha: a tela achava que estava na proporção) → o mesmo texto da conferência local, com o NOME
 * da cor (`corDe(n)` — o `v<n>` é a `ordem` da cor) e a linha certa montada AQUI pela proporção atual (`sugestaoDe`), não pela chave de tamanho do servidor (pode vir com '?').
 * Outra recusa → `null` (quem chama usa o texto de sempre).
 */
export function textoRecusaForaProporcao(
  e: unknown,
  o: { corDe: (num: number) => string | null; sugestaoDe: (num: number) => CorForaProporcao | null; rotulo?: (tam: string) => string },
): string | null {
  const msg = (e as { message?: unknown } | null)?.message;
  if (typeof msg !== "string" || !ehRecusaForaProporcao(e)) return null;
  const f = lerGradeForaProporcao(msg);
  // Texto cortado/ilegível: ainda é a recusa da proporção, só não dá para dizer qual cor.
  if (!f) return `Uma cor da grade não segue a proporção do produto. ${TEXTO_VERIFIQUE_PROPORCAO}`;
  const cor = o.corDe(f.varianteNumero) ?? `Cor ${f.varianteNumero}`;
  const local = o.sugestaoDe(f.varianteNumero);
  return local ? textoCorForaProporcao(local, cor, o.rotulo) : `A grade da cor ${cor} não segue a proporção do produto. ${TEXTO_VERIFIQUE_PROPORCAO}`;
}

/** O banco recusou por proporção (`grade_fora_proporcao: …`)? */
export function ehRecusaForaProporcao(e: unknown): boolean {
  const msg = (e as { message?: unknown } | null)?.message;
  return typeof msg === "string" && /^\s*grade_fora_proporcao\b/.test(msg);
}

/** O banco recusou o Salvar porque a grade já tem dono (OC encomendada ou recebido)? A tela relê o dono para a matriz travar na hora. */
export function ehRecusaGradePeloDono(e: unknown): boolean {
  return ehMotivoGradePeloDono((e as { message?: unknown } | null)?.message);
}

/**
 * O dono da grade chegou AO VIVO (outra pessoa vinculou o produto a uma OC, ou o recebimento/CQ foi confirmado) com a grade desta linha em edição: o aviso do descarte.
 * Mesmos textos de quando o banco recusa (`mensagemGradeComprado`) + a frase que o Exportar já usa para a grade que voltou ao valor salvo. `null` = a grade é livre (nada a avisar).
 */
export function textoGradeVoltouPeloDono(dono: Pick<DonoGrade, "estado" | "ocNumero"> | null | undefined, nome?: string | null): string | null {
  if (dono?.estado !== "real" && dono?.estado !== "oc") return null;
  const n = (dono.ocNumero ?? "").trim();
  const motivo =
    dono.estado === "real"
      ? TEXTO_GRADE_REAL_EXISTE
      : (mensagemGradeComprado("P0001", n ? `grade_pela_oc: ${n}` : "grade_pela_oc") ?? textoAvisoGradePelaOc(n));
  const quem = (nome ?? "").trim();
  return `${quem ? `${quem}: ` : ""}${motivo} A grade que você digitou voltou ao valor salvo.`;
}
