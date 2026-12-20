/**
 * Regras do botão Lançar do Planejamento (Modularidade, P-252 A) — função PURA, usada pelo Sheet do Planejamento
 * (pré-checagem da mutation + tooltip do botão) e pelo foguete do card da lista.
 *
 * Espelho do servidor (`lancar_modelo`): o CQ liberado só é exigido quando a LOJA tem o módulo Produção (`cqExigido`
 * = `isModuleEnabled("producao")`). Mão de obra aprovada e Data de Lançamento valem sempre. O servidor re-valida tudo.
 */
export type EntradaLancar = {
  /** A loja tem o módulo Produção (só então o CQ liberado é exigido). */
  cqExigido: boolean;
  /** CQ Pré (e Pós, se houver acabamento) liberado — `cqLiberado()` de `@/lib/cq-status`. Ignorado sem `cqExigido`. */
  cqLiberado: boolean;
  /** Todas as linhas de mão de obra aprovadas (ou sem serviço). */
  moAprovada: boolean;
  /** Há Data de Lançamento preenchida. */
  temData: boolean;
  /** Linha de M.O. aprovada com valor alterado e ainda não salvo (o Salvar a reabre): o texto vira "salve antes". */
  moReabreAoSalvar?: boolean;
};

export const TEXTO_LANCAR_CQ = "Confirme o Controle de Qualidade (Pré e, se houver acabamento, o Pós).";
export const TEXTO_LANCAR_MO_REABRE = "Salve antes: a mão de obra alterada volta para pendente e precisa de nova aprovação.";
export const TEXTO_LANCAR_MO = "Aprove a mão de obra de todos os serviços (na seção Preço e Custos).";
export const TEXTO_LANCAR_DATA = "Preencha a Data de Lançamento Real.";

/** O que falta para poder Lançar (vazio = pode). Mesma ordem de sempre: CQ, mão de obra, data. */
export function bloqueiosLancar(e: EntradaLancar): string[] {
  const b: string[] = [];
  if (e.cqExigido && !e.cqLiberado) b.push(TEXTO_LANCAR_CQ);
  if (e.moReabreAoSalvar) b.push(TEXTO_LANCAR_MO_REABRE);
  else if (!e.moAprovada) b.push(TEXTO_LANCAR_MO);
  if (!e.temData) b.push(TEXTO_LANCAR_DATA);
  return b;
}

/** Texto curto "o que o Lançar exige" (dica do foguete do card): com Produção pede o CQ; sem ela só M.O. e data (P-252 A). */
export function textoLancarExige(cqExigido: boolean): string {
  return cqExigido
    ? "Disponível só com CQ liberado e mão de obra aprovada"
    : "Lançar exige a mão de obra aprovada e a data";
}

/**
 * Card "pronto para lançar" (filtro/foguete da lista): mão de obra aprovada e, só com Produção, o CQ liberado.
 * (A data é do campo ao lado do foguete: o servidor recusa sem ela.)
 */
export function prontoParaLancar(e: { cqExigido: boolean; cqLiberado: boolean; moAprovada: boolean }): boolean {
  return e.moAprovada && (!e.cqExigido || e.cqLiberado);
}

/**
 * "Lançar selecionados" em massa (Planejamento, spec 2026-12-03 parte D) — PURO. Lançar NÃO é update de campo: o front chama
 * `lancar_modelo` card a card, e só os ELEGÍVEIS entram (o servidor re-valida e pode recusar mesmo assim — o loop captura por card).
 * Elegível = `statusDe(m) === "pronto"` (M.O. aprovada e, só com Produção, CQ liberado; ainda não lançado) E tem Data de Lançamento.
 */
export type MotivoPuladoLancar = "ja_lancado" | "sem_requisito" | "sem_data";

export function particionarLancaveis<T>(
  selecionados: ReadonlyArray<T>,
  statusDe: (m: T) => "lancado" | "pronto" | null,
  dataDe: (m: T) => string | null | undefined,
): {
  elegiveis: Array<{ item: T; data: string }>;
  pulados: Array<{ item: T; motivo: MotivoPuladoLancar }>;
} {
  const elegiveis: Array<{ item: T; data: string }> = [];
  const pulados: Array<{ item: T; motivo: MotivoPuladoLancar }> = [];
  for (const item of selecionados) {
    const st = statusDe(item);
    if (st === "lancado") { pulados.push({ item, motivo: "ja_lancado" }); continue; }
    if (st !== "pronto") { pulados.push({ item, motivo: "sem_requisito" }); continue; }
    const data = (dataDe(item) ?? "").trim();
    if (!data) { pulados.push({ item, motivo: "sem_data" }); continue; }
    elegiveis.push({ item, data });
  }
  return { elegiveis, pulados };
}

/** Aviso PT dos selecionados que ficaram de fora do "Lançar selecionados" (molde `textoAvisoReprovadosPulados`). `null` = ninguém pulado. */
export function textoAvisoLancarPulados(
  pulados: ReadonlyArray<{ motivo: MotivoPuladoLancar }>,
  cqExigido: boolean,
): string | null {
  const n = pulados.length;
  if (n === 0) return null;
  const conta = (m: MotivoPuladoLancar) => pulados.filter((p) => p.motivo === m).length;
  const partes: string[] = [];
  const req = conta("sem_requisito");
  const data = conta("sem_data");
  const ja = conta("ja_lancado");
  if (req) partes.push(`${req} sem ${cqExigido ? "CQ liberado / mão de obra aprovada" : "mão de obra aprovada"}`);
  if (data) partes.push(`${data} sem data de lançamento real`);
  if (ja) partes.push(`${ja} já ${ja === 1 ? "lançado" : "lançados"}`);
  return `${n} ${n === 1 ? "produto não é elegível" : "produtos não são elegíveis"} para lançar (${partes.join("; ")}).`;
}

/**
 * Edição em massa (BulkEditDialog): a Data de Lançamento NÃO é dropdown com "Não alterar" — o `DateField` vazio emite "". Por isso só
 * entra no patch com o FLAG ligado (`aplicar`); desligado, NUNCA toca `data_lancamento` (senão zeraria a data dos cards não mexidos).
 * Ligado: data preenchida define, vazia LIMPA (null).
 */
export function aplicarDataLancamentoNoPatch(patch: Record<string, unknown>, aplicar: boolean, data: string): void {
  if (aplicar) patch.data_lancamento = data || null;
}

/** Espelho para a Data de Lançamento Real (`modelos.data_lancamento_real`): só entra no patch com o flag ligado; vazio limpa (null). */
export function aplicarDataLancamentoRealNoPatch(patch: Record<string, unknown>, aplicar: boolean, data: string): void {
  if (aplicar) patch.data_lancamento_real = data || null;
}
