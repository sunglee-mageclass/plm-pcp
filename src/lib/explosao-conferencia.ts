// "A separar" (aviamento) e "a enviar" (insumo) da Explosão: VAZIO é vazio, 0 é 0.
//
// Desenho `docs/superpowers/specs/2026-12-18-loss-planejado-e-padrao-design.md` §12 (decisões E1–E4 do dono, 18/dez):
//   • o campo NASCE VAZIO — nada é copiado da necessária (nem da base, nem da com perda); o botão "Usar planejada" é que preenche;
//   • NULL = ninguém conferiu; número, INCLUSIVE 0, = conferido (0 é uma resposta: "não vai nada deste item");
//   • `cad_aviamentos.quantidade_separar` e `cad_etiquetas.quantidade_enviar` guardam esse marcador (NULL = vazio).
//
// Aviamento: o campo é do GRUPO aviamento × variante, mas o CAD pode ter VÁRIAS linhas do mesmo par. Regra única (TS aqui ⇄ SQL
// `_explosao_exige_conferencia`, mesma fixture `tests/fixtures/explosao-conferencia-casos.ts`): o grupo é VAZIO só se TODAS as
// linhas do CAD são NULL; senão vale a SOMA, e a linha vazia dentro de grupo já conferido conta 0.
//
// Puro e sem React → testável isoladamente (tests/unit/explosao-conferencia).
import { roundTo } from "@/lib/num";

/** Valor do campo: `null` = vazio (ninguém conferiu); número (inclusive 0) = conferido. */
export type Conferido = number | null;

type Cru = number | string | null | undefined;

/** O que o banco devolve (numeric em texto, número ou NULL) → valor do campo: NULL/ausente = vazio; número (inclusive 0) = conferido. */
export function conferidoDoBanco(v: Cru): Conferido {
  return v == null ? null : Number(v) || 0;
}

/**
 * Fichas impressas: uma linha por linha do CAD, mas a regra do vazio é a do GRUPO (aviamento × variante). `grupo: null` = linha sem aviamento
 * (vale o que tem). Devolve, na ordem de entrada, o que a ficha imprime em cada linha: vazio (`null`, sai em branco) só quando o grupo INTEIRO
 * é vazio; linha vazia dentro de grupo já conferido conta 0 (o mesmo que o servidor soma); número e 0 ficam como estão.
 */
export function aSepararPorLinha(linhas: ReadonlyArray<{ grupo: string | null; valor: Cru }>): Conferido[] {
  const porGrupo = new Map<string, Cru[]>();
  for (const l of linhas) {
    if (l.grupo == null) continue;
    const g = porGrupo.get(l.grupo);
    if (g) g.push(l.valor);
    else porGrupo.set(l.grupo, [l.valor]);
  }
  return linhas.map((l) => {
    const v = conferidoDoBanco(l.valor);
    if (v !== null || l.grupo == null) return v;
    return valorDoGrupo(porGrupo.get(l.grupo) ?? []) === null ? null : 0;
  });
}

/**
 * Arredonda a 2 casas (meio para cima) PELO TEXTO decimal do número — a mesma conta do `ROUND(x, 2)` do servidor e da exibição (`fmtNum`), inclusive
 * nos empates de meio centavo (1,005 → 1,01), que `toFixed` erra por causa da representação binária. Número em notação exponencial (minúsculo) cai no
 * `roundTo`.
 */
function arredondar2(n: number): number {
  const r = Math.round(Number(`${n}e2`));
  return Number.isFinite(r) ? Number(`${r}e-2`) : roundTo(n, 2);
}

/**
 * Valor do GRUPO a partir das linhas do CAD: vazio só se TODAS são vazias (ou se não há linha); senão a soma, com vazio = 0.
 * A soma sai arredondada em 2 casas (a coluna é numeric(10,2)): `0,10 + 0,20` dá 0,30 e não 0,30000000000000004 (que apareceria no campo ao focar).
 */
export function valorDoGrupo(linhas: ReadonlyArray<Cru>): Conferido {
  let algum = false;
  let soma = 0;
  for (const v of linhas) {
    if (v == null) continue;
    algum = true;
    soma += Number(v) || 0;
  }
  return algum ? arredondar2(soma) : null;
}

/**
 * O que a pessoa digitou → valor do campo. Texto vazio = vazio (NÃO é 0); "0" = conferido 0; vírgula ou ponto decimal; negativo vira 0
 * (o campo nunca guardou negativo); o que não é número (digitação pela metade: "-", ".") = vazio.
 */
export function conferidoDeTexto(texto: string): Conferido {
  const t = texto.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, n);
}

/** Soma dos valores para o TOTAL da seção: vazio conta 0 (o total é só informativo; quem decide "falta conferir" é `semConferencia`). */
export function somaConferidos(valores: ReadonlyArray<Conferido>): number {
  let s = 0;
  for (const v of valores) s += v ?? 0;
  return s;
}

/**
 * As linhas que AINDA estão vazias e que dá para conferir. `conferivel === false` (ex.: grupo de aviamento sem linha no CAD — não há onde
 * gravar até o card ser salvo no Planejamento) não conta como pendente aqui: a tela explica o motivo no próprio campo.
 */
export function semConferencia<T extends { valor: Conferido; conferivel?: boolean }>(linhas: ReadonlyArray<T>): T[] {
  return linhas.filter((l) => l.conferivel !== false && l.valor == null);
}

// ── "Usar planejada" (T15, decisões E2/E3) ────────────────────────────────────────────────────────────────────────────────────────────────
// O botão é o ÚNICO jeito de o "a separar/a enviar" ganhar a necessária (o campo nunca nasce com ela): preenche com a quantidade que a tela já mostra na
// coluna "Qtd necessária" (COM perda), arredondada em 2 casas — o número que o servidor vai gravar (numeric(10,2)), para o blob do 3-vias bater com o salvo.

/**
 * A planejada que o botão "Usar planejada" escreve no campo: a necessária em 2 casas. `null` = a necessária ainda não é conhecida (BOM carregando)
 * ou não é um número: a ação NÃO roda. 0 é um número (vira 0 = conferido). Nunca devolve negativo (o campo nunca guardou).
 */
export function planejadaParaUsar(necessaria: number | null | undefined): number | null {
  if (necessaria == null || !Number.isFinite(necessaria)) return null;
  return arredondar2(Math.max(0, necessaria));
}

/**
 * O que a ação escreve: chave → planejada, só das linhas CONFERÍVEIS (`conferivel !== false`: grupo sem linha no CAD não tem onde gravar) com necessária
 * conhecida. "Por linha" = passar só a linha clicada; "em tudo" = passar o bloco inteiro. Quem usa faz `{...antes, ...isto}` (sobrescreve o que já estava,
 * como o botão do tecido); linha fora do resultado fica como estava.
 */
export function planejadasParaPreencher(
  itens: ReadonlyArray<{ chave: string; necessaria: number | null | undefined; conferivel?: boolean }>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const it of itens) {
    if (it.conferivel === false) continue;
    const p = planejadaParaUsar(it.necessaria);
    if (p !== null) out[it.chave] = p;
  }
  return out;
}

// ── "O que falta conferir" (T15): os nomes das linhas vazias, para o diálogo do Enviar e para o toast do erro do servidor ──────────────────────────

/** Nome da linha de aviamento como a tela e os avisos a chamam: "ELÁSTICO 2CM · Preto" (sem a variante: só o nome). */
export function rotuloLinhaAviamento(aviamentoNome: string, varianteId: string | null | undefined, varianteLabel: string): string {
  return varianteId ? `${aviamentoNome} · ${varianteLabel}` : aviamentoNome;
}

/** Nome da linha de insumo: "ETIQUETA X · Branco" (sem cor: só o nome). */
export function rotuloLinhaInsumo(etiquetaNome: string, corLabel: string | null | undefined): string {
  return corLabel ? `${etiquetaNome} · ${corLabel}` : etiquetaNome;
}

export type GrupoParaConferir = {
  aviamento_nome: string;
  linhas: ReadonlyArray<{ variante_aviamento_id: string | null; label: string; aSeparar: Conferido; semLinhaCad: boolean }>;
};
export type InsumoParaConferir = {
  etiqueta_nome: string;
  cor_label?: string | null;
  aEnviar: Conferido;
  /** "Por tamanho" preenchido: o servidor (`_explosao_exige_conferencia`) NÃO conta o insumo como vazio mesmo com o total em branco. */
  porTamanho?: boolean;
};

/**
 * As linhas que ainda faltam conferir, pelo nome, NA ORDEM DA TELA (aviamentos e depois insumos). Espelha o portão do servidor: grupo de aviamento sem
 * linha no CAD (`semLinhaCad`) e insumo com "por tamanho" preenchido não contam (o servidor deixa passar), e o 0 é conferido.
 */
export function nomesSemConferencia(grupos: ReadonlyArray<GrupoParaConferir>, insumos: ReadonlyArray<InsumoParaConferir>): string[] {
  const linhas = [
    ...grupos.flatMap((g) =>
      g.linhas.map((l) => ({ valor: l.aSeparar, conferivel: !l.semLinhaCad, nome: rotuloLinhaAviamento(g.aviamento_nome, l.variante_aviamento_id, l.label) })),
    ),
    ...insumos.map((i) => ({ valor: i.aEnviar, conferivel: !i.porTamanho, nome: rotuloLinhaInsumo(i.etiqueta_nome, i.cor_label) })),
  ];
  return semConferencia(linhas).map((l) => l.nome);
}

/** "Falta conferir 1 linha" / "Faltam conferir 3 linhas" (plural calculado). */
export function textoFaltamConferir(n: number): string {
  return `${n === 1 ? "Falta" : "Faltam"} conferir ${n} ${n === 1 ? "linha" : "linhas"}`;
}

/** Até `max` nomes à vista; o resto vira "e mais N" (`resto`). */
export function listaFaltam(nomes: ReadonlyArray<string>, max = 8): { itens: string[]; resto: number } {
  return { itens: nomes.slice(0, max), resto: Math.max(0, nomes.length - max) };
}
