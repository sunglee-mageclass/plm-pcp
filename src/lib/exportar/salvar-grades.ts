/* eslint-disable @typescript-eslint/no-explicit-any -- `exportar_salvar_grades` fora do types.ts (regen pendente): `as any` no rpc */
// Visão Geral (Exportar dados editável) — Salvar da GRADE planejada (canal próprio, separado do escalar).
//   ehChaveGradeSuja → a chave de `sujas` é de grade? (`gplan__<variante_ordem>__<tam>`; `greal__*` NUNCA é escrita)
//   separarSujas → divide `sujas` em escalar × grade × shooting, sem mutar (cada canal só recebe as suas chaves)
//   montarItensGrade → payload de `exportar_salvar_grades` ([{modelo_id, rev, grades:[{variante_numero, grades:{tam:qtd}}]}])
//   salvarGrades → RPC (fatia em blocos de 50, como `salvarProdutos`)
//   somarResultados → relato único dos 2 canais (por produto, pior status vence)
//   nomesDasCores → o nome da cor de cada linha de cor da prévia (para o aviso "Verifique a proporção" dizer QUAL cor; E2)
import { supabase } from "@/integrations/supabase/client";
import { lerGradeForaProporcao, mensagemErro, textoRecusaLacrado } from "@/lib/erro-mensagem";
import { ehMotivoGradePeloDono } from "@/lib/grade-dono-recusa";
import { varianteLabel } from "@/lib/variante";
import { ehChaveShootingSuja } from "./salvar-shooting";
import {
  MAX_ITENS_POR_CHAMADA,
  normalizarNumerico,
  type RespostaItem,
  type ResultadoExport,
} from "./salvar-produtos";

const PREFIXO_GRADE_PLAN = "gplan__";

/** A chave de `sujas` é de grade planejada (`gplan__<variante_ordem>__<tam>`)? `greal__*` e escalares → false. */
export function ehChaveGradeSuja(k: string): boolean {
  return k.startsWith(PREFIXO_GRADE_PLAN);
}

export type ItemGrade = {
  modelo_id: string;
  rev: unknown;
  grades: { variante_numero: number; grades: Record<string, number> }[];
};

/**
 * Divide `sujas` em três visões (sem mutar): escalar × grade (`gplan__*`) × status do shooting (`shooting__*`). Registro que fica vazio some da visão.
 * ⚠️ `shooting__*` NUNCA pode ir ao escalar: `exportar_salvar_produtos` rejeita chave fora da lista fechada. (A data de shooting também é por cor: `shooting__*` com valor `{foto?,data?}`; não há data escalar.)
 */
export function separarSujas(sujas: Map<string, Record<string, unknown>>): {
  escalar: Map<string, Record<string, unknown>>;
  grade: Map<string, Record<string, unknown>>;
  shooting: Map<string, Record<string, unknown>>;
} {
  const escalar = new Map<string, Record<string, unknown>>();
  const grade = new Map<string, Record<string, unknown>>();
  const shooting = new Map<string, Record<string, unknown>>();
  for (const [id, campos] of sujas) {
    const e: Record<string, unknown> = {};
    const g: Record<string, unknown> = {};
    const s: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(campos)) (ehChaveGradeSuja(k) ? g : ehChaveShootingSuja(k) ? s : e)[k] = v;
    if (Object.keys(e).length > 0) escalar.set(id, e);
    if (Object.keys(g).length > 0) grade.set(id, g);
    if (Object.keys(s).length > 0) shooting.set(id, s);
  }
  return { escalar, grade, shooting };
}

/** Valor da célula de grade → quantidade inteira ≥ 0. Vazio/null/inválido → 0 (a RPC zera/remove aquele tamanho). */
function quantidade(v: unknown): number {
  const n = normalizarNumerico(v);
  if (typeof n !== "number" || !Number.isFinite(n)) return 0;
  return Math.max(0, Math.trunc(n));
}

/** Parse da chave de `sujas` `gplan__<variante_ordem>__<tam>` → `{ordem, tam}`; malformada → null (nunca manda lixo). */
function lerChaveGrade(k: string): { ordem: number; tam: string } | null {
  if (!ehChaveGradeSuja(k)) return null;
  const resto = k.slice(PREFIXO_GRADE_PLAN.length);
  const i = resto.indexOf("__");
  if (i <= 0) return null;
  const ordem = resto.slice(0, i);
  const tam = resto.slice(i + 2);
  if (!/^\d+$/.test(ordem) || tam === "") return null;
  return { ordem: Number(ordem), tam };
}

/**
 * Payload de `exportar_salvar_grades`. ⚠️ A RPC trata o payload como ESTADO COMPLETO da grade do modelo (apaga e reinsere só o que veio),
 * então o front NUNCA manda só as células tocadas: para cada produto com ≥1 célula `gplan__*` tocada manda a grade COMPLETA — TODAS as
 * variantes (1 entrada por linha de COR da prévia, `linhasCor` = `previa.niveis["2"]`, cada uma com `_modelo_id`/`_variante_ordem`/`gplan__<tam>`)
 * e TODOS os tamanhos (o valor planejado atual de cada coluna `gplan__<tam>`), sobrescrevendo só as células editadas em `sujas`.
 *
 * Quantidade: inteiro ≥ 0; vazio/null/inválido → 0 (a RPC remove o tamanho com 0 = zera SÓ ele). `greal__*` nunca entra.
 * Parse da chave editada: tira `gplan__`, divide no PRIMEIRO `__` → `<variante_ordem>` (só dígitos) + `<tam>` (tem `|`, nunca `__`);
 * chave malformada é PULADA. Fail-safe: produto tocado cujas linhas de cor não estão em `linhasCor` (ou cuja variante editada não está)
 * NÃO vai no payload (mandar parcial apagaria o resto) — a edição fica em `sujas` sem ser gravada.
 */
export function montarItensGrade(
  sujas: Map<string, Record<string, unknown>>,
  revPorId: Map<string, { rev: unknown }>,
  linhasCor: Record<string, unknown>[],
): ItemGrade[] {
  // Grade atual por produto → variante → tamanho (de TODAS as linhas de cor; linha sem `_variante_ordem` = pai, ignorada).
  const atual = new Map<string, Map<number, Record<string, number>>>();
  for (const l of linhasCor) {
    if (l._modelo_id == null || l._variante_ordem == null) continue;
    const ordem = Number(l._variante_ordem);
    if (!Number.isInteger(ordem)) continue;
    const id = String(l._modelo_id);
    const variantes = atual.get(id) ?? new Map<number, Record<string, number>>();
    const g = variantes.get(ordem) ?? {};
    for (const [k, v] of Object.entries(l)) {
      if (!ehChaveGradeSuja(k)) continue;
      const tam = k.slice(PREFIXO_GRADE_PLAN.length);
      if (tam === "") continue;
      g[tam] = quantidade(v);
    }
    variantes.set(ordem, g);
    atual.set(id, variantes);
  }

  const itens: ItemGrade[] = [];
  for (const [modeloId, campos] of sujas) {
    const editadas: { ordem: number; tam: string; v: unknown }[] = [];
    for (const [k, v] of Object.entries(campos)) {
      const c = lerChaveGrade(k);
      if (c) editadas.push({ ...c, v });
    }
    if (editadas.length === 0) continue; // sem grade tocada: não entra
    const variantes = atual.get(modeloId);
    if (!variantes || editadas.some((e) => !variantes.has(e.ordem))) continue; // sem a grade completa: não manda parcial
    const grades = [...variantes].map(([variante_numero, g]) => ({ variante_numero, grades: { ...g } }));
    for (const e of editadas) grades.find((x) => x.variante_numero === e.ordem)!.grades[e.tam] = quantidade(e.v);
    itens.push({ modelo_id: modeloId, rev: revPorId.get(modeloId)?.rev ?? null, grades });
  }
  return itens;
}

/** Nome (cor base + apelido) do `modelo_id` + `variante_ordem` da linha de cor da prévia; sem nome na linha = "Cor <posição>" (a posição dela entre as cores do produto, de 1 em diante). */
export type NomeDaCor = (modeloId: string, ordem: number) => string;

export function nomesDasCores(linhasCor: readonly Record<string, unknown>[]): NomeDaCor {
  const txt = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
  const ordens = new Map<string, Set<number>>();
  const nomes = new Map<string, string>();
  for (const l of linhasCor) {
    if (l._modelo_id == null || l._variante_ordem == null) continue;
    const ordem = Number(l._variante_ordem);
    if (!Number.isInteger(ordem)) continue;
    const id = String(l._modelo_id);
    ordens.set(id, (ordens.get(id) ?? new Set<number>()).add(ordem));
    const nome = varianteLabel({ cor: txt(l.cor_base), apelido: txt(l.cor_apelido) });
    if (nome && nome !== "—") nomes.set(`${id}|${ordem}`, nome);
  }
  return (modeloId, ordem) => {
    const nome = nomes.get(`${modeloId}|${ordem}`);
    if (nome) return nome;
    const pos = [...(ordens.get(modeloId) ?? [])].sort((a, b) => a - b).indexOf(ordem);
    return `Cor ${pos >= 0 ? pos + 1 : ordem + 1}`;
  };
}

function lerResposta(data: unknown, nomeDaCor?: NomeDaCor): { modelo_id: string; r: RespostaItem }[] {
  if (!Array.isArray(data)) return [];
  const out: { modelo_id: string; r: RespostaItem }[] = [];
  for (const x of data) {
    if (x && typeof x === "object" && typeof (x as any).modelo_id === "string") {
      const { modelo_id, status, rev_novo, motivo } = x as any;
      // Lacrado: o item recusado pela trava da grade volta com o texto CRU do banco (`lacrado_grade_travada`, sem o DETAIL com o nome) — vira a frase PT.
      const textoLacre = typeof motivo === "string" ? textoRecusaLacrado("42501", motivo) : null;
      // Proporção (E2): a recusa `grade_fora_proporcao: v<n> …` leva o nome da cor, para o aviso dizer qual.
      const f = status === "erro" && typeof motivo === "string" ? lerGradeForaProporcao(motivo) : null;
      const cor = f && nomeDaCor ? nomeDaCor(modelo_id, f.varianteNumero) : null;
      // Dono (E2): `grade_pela_oc` / `grade_real_existe` — a prévia não sabe a OC; a recusa marca o item para a célula voltar ao valor salvo (como no lacre).
      const donoGrade = status === "erro" && ehMotivoGradePeloDono(motivo);
      out.push({ modelo_id, r: { status, rev_novo, motivo: textoLacre ?? motivo, ...(textoLacre ? { lacrado: true } : {}), ...(donoGrade ? { donoGrade: true } : {}), ...(cor ? { cor } : {}) } });
    }
  }
  return out;
}

function contar(porLinha: Map<string, RespostaItem>): ResultadoExport {
  let salvos = 0;
  let conflito = 0;
  let erro = 0;
  for (const r of porLinha.values()) {
    if (r.status === "salvo") salvos++;
    else if (r.status === "conflito") conflito++;
    else erro++;
  }
  return { salvos, conflito, erro, porLinha };
}

/**
 * Grava as grades (blocos de 50) e conta por status. Lista vazia não chama a RPC. Bloco que falha vira `erro` nos seus itens.
 * Um produto recusado NÃO derruba os outros do bloco: a RPC responde item a item (salvo/conflito/erro) e cada um entra no relato do seu jeito.
 * `nomeDaCor` (opcional): dá o nome da cor à recusa por proporção.
 */
export async function salvarGrades(itens: ItemGrade[], nomeDaCor?: NomeDaCor): Promise<ResultadoExport> {
  const porLinha = new Map<string, RespostaItem>();
  for (let i = 0; i < itens.length; i += MAX_ITENS_POR_CHAMADA) {
    const bloco = itens.slice(i, i + MAX_ITENS_POR_CHAMADA);
    try {
      const { data, error } = await supabase.rpc("exportar_salvar_grades" as any, { _itens: bloco } as any);
      if (error) throw error;
      for (const { modelo_id, r } of lerResposta(data, nomeDaCor)) porLinha.set(modelo_id, r);
      for (const it of bloco) {
        if (!porLinha.has(it.modelo_id)) porLinha.set(it.modelo_id, { status: "erro", motivo: "sem_resposta" });
      }
    } catch (e) {
      const motivo = mensagemErro(e, "Não foi possível salvar.");
      for (const it of bloco) porLinha.set(it.modelo_id, { status: "erro", motivo });
    }
  }
  return contar(porLinha);
}

const PESO: Record<string, number> = { salvo: 0, conflito: 1, erro: 2 };

/**
 * Relato único dos 2 canais. Conta POR PRODUTO (um produto com escalar + grade é 1, não 2): o pior status vence
 * (erro > conflito > salvo). Com canais disjuntos é igual à soma dos contadores.
 */
export function somarResultados(a: ResultadoExport, b: ResultadoExport): ResultadoExport {
  const porLinha = new Map<string, RespostaItem>(a.porLinha);
  for (const [id, rb] of b.porLinha) {
    const ra = porLinha.get(id);
    if (!ra || (PESO[String(rb.status)] ?? 2) > (PESO[String(ra.status)] ?? 2)) porLinha.set(id, rb);
  }
  return contar(porLinha);
}
