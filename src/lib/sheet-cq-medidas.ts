// Bloco "Medidas do CQ do PCP" no fim da seção 1 do Sheet do Planejamento (pós-F, Task 2) — regra PURA: sem React, sem Supabase, sem I/O.
// Plano: docs/superpowers/plans/2026-12-30-cq-medidas-no-sheet.md · Spec: docs/superpowers/specs/2026-12-30-cq-medidas-no-sheet-design.md.
//
// O bloco é SÓ LEITURA: mostra o que o CQ do PCP gravou (`producao_cq_pcp`). Quem mede e corrige continua na ficha "Medidas da Peça" (PCP › CQ); nada daqui grava.
// A forma da tabela é a da ficha do PCP: as linhas na ordem GRAVADA (as 5 padrão e as manuais) e, por tamanho, o mesmo texto da célula (`cmParaTexto`: vírgula decimal, ponto de milhar,
// sem zero sobrando). O que muda: aqui só entra a coluna de tamanho que aparece em alguma medida (a ficha do PCP mostra toda a grade, porque ali se digita).
import { cmParaTexto } from "@/lib/cq-pcp-ficha";
import { fmtDataHoraFuso } from "@/lib/audit-legivel";
import type { CqPcpLinha, CqPcpStatus } from "@/lib/cq-pcp";

/** O título do bloco (texto exato pedido pelo dono). */
export const TITULO_BLOCO_CQ = "Medidas do CQ do PCP";
/** Falha de leitura: NUNCA vira "sem bloco" (regra "carregar sem enganar", `docs/regras/colaboracao-e-carga.md`). */
export const TEXTO_ERRO_CARGA_CQ = "Não consegui carregar as medidas do CQ.";
/** Célula sem medida. */
export const CELULA_SEM_MEDIDA = "—";

/** O que o bloco lê do registro do CQ do PCP (as 4 colunas do SELECT; o resto da ficha não interessa aqui). */
export type RegistroSheetCq = {
  status: CqPcpStatus;
  linhas: CqPcpLinha[];
  confirmado_em: string | null;
  confirmado_por_nome: string | null;
};

/** Medida só existe com cm numérico finito; `0` é medida (igual ao servidor, `cm = 0` conta). */
const temCm = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const medidasDe = (l: CqPcpLinha | null | undefined): CqPcpLinha["medidas"] => (l && Array.isArray(l.medidas) ? l.medidas : []);

/** Há pelo menos 1 medida (cm) em alguma linha? Sem medida nenhuma o bloco inteiro não aparece. Linha sem medida entre linhas com medida NÃO conta contra: ela aparece com "—". */
export function temMedidaNoCq(linhas: CqPcpLinha[] | null | undefined): boolean {
  if (!Array.isArray(linhas)) return false;
  return linhas.some((l) => medidasDe(l).some((m) => temCm(m?.cm)));
}

/** As colunas (tamanhos, chave CHEIA como "38|P" ou "UN") que aparecem em alguma medida: primeiro os da `ordemLoja`, na ordem dela; depois os de fora da grade da loja
 *  (ex.: um "GG" que a loja tirou depois), na ordem da primeira aparição. Medida gravada nunca some da tela. */
export function colunasDasMedidas(linhas: CqPcpLinha[] | null | undefined, ordemLoja: readonly string[]): string[] {
  const aparecem: string[] = [];
  const vistos = new Set<string>();
  for (const l of Array.isArray(linhas) ? linhas : []) {
    for (const m of medidasDe(l)) {
      if (temCm(m?.cm) && typeof m.tam === "string" && !vistos.has(m.tam)) {
        vistos.add(m.tam);
        aparecem.push(m.tam);
      }
    }
  }
  const daLoja = Array.from(new Set(ordemLoja)).filter((t) => vistos.has(t));
  const naLoja = new Set(daLoja);
  return [...daLoja, ...aparecem.filter((t) => !naLoja.has(t))];
}

/** O fuso do navegador (a "hora local" quando quem chama não passa o da loja). */
const fusoLocal = (): string => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; }
};

/** A marca do bloco: "Pendente" ou "Confirmado por {nome} em {dd/MM/yyyy HH:mm}". O que manda é o `status`: registro reaberto (volta a pendente, com o `confirmado_*` de antes guardado)
 *  mostra "Pendente", nunca "Confirmado por…". Confirmado sem nome = "Confirmado em {data}"; sem data = sem o trecho dela. `fuso` = o da LOJA (`useStoreTimezone`, o mesmo do Sheet do CQ do PCP e
 *  do Histórico, para a mesma confirmação mostrar a mesma hora nas duas telas); sem ele, a hora local do navegador. */
export function estadoDoCq(r: { status: CqPcpStatus; confirmado_por_nome: string | null; confirmado_em: string | null }, fuso?: string): string {
  if (r.status !== "confirmado") return "Pendente";
  const nome = typeof r.confirmado_por_nome === "string" ? r.confirmado_por_nome.trim() : "";
  const quando = r.confirmado_em ? fmtDataHoraFuso(r.confirmado_em, fuso || fusoLocal()) : "";
  return `Confirmado${nome ? ` por ${nome}` : ""}${quando ? ` em ${quando}` : ""}`;
}

/** Os textos de uma linha, um por coluna: o número como na ficha do PCP, "—" onde não há medida. */
export function linhaDaMedida(linha: CqPcpLinha, colunas: readonly string[]): string[] {
  const porTam = new Map<string, number>();
  for (const m of medidasDe(linha)) if (temCm(m?.cm) && !porTam.has(m.tam)) porTam.set(m.tam, m.cm);
  return colunas.map((t) => (porTam.has(t) ? cmParaTexto(porTam.get(t) as number) : CELULA_SEM_MEDIDA));
}

/** O resultado cru do SELECT (uma LISTA: a FK `modelo_id` não é UNIQUE, o 1:1 é por gatilho) → o registro, ou `null` quando não há linha (inclusive quando a regra de acesso do banco não deixa ver: a
 *  lista volta vazia, sem erro). Status desconhecido = pendente; `linhas` que não é lista = []. */
export function montarRegistroSheet(rows: unknown): RegistroSheetCq | null {
  const r = Array.isArray(rows) ? (rows[0] as Record<string, unknown> | undefined) : undefined;
  if (!r || typeof r !== "object") return null;
  return {
    status: r.status === "confirmado" ? "confirmado" : "pendente",
    linhas: Array.isArray(r.linhas) ? (r.linhas as CqPcpLinha[]) : [],
    confirmado_em: typeof r.confirmado_em === "string" ? r.confirmado_em : null,
    confirmado_por_nome: typeof r.confirmado_por_nome === "string" ? r.confirmado_por_nome : null,
  };
}
