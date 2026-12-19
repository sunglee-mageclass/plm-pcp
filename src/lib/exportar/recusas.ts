// Visão Geral (Exportar dados editável) — o que a pessoa vê quando o banco RECUSA um produto no Salvar, e o que sai das células tocadas.
//   idsRecusadosPorLacre → produtos cuja GRADE o banco recusou por lacre (`lacrado_grade_travada`): o produto foi fechado depois que a prévia abriu
//   tirarGradeRecusadaPorLacre → volta essas células ao valor salvo (sai de `sujas`), para a mesma recusa não se repetir a cada Salvar; as outras células do produto ficam
//   textoRecusas → "Produto: motivo" de cada recusa (até 3, depois "e mais N"), em português; o motivo já vem traduzido pelo `salvar-grades`
//   restamMarcados → sobrou alguma célula marcada que a pessoa ainda precisa resolver? (a recusa por lacre não conta: a célula já voltou)
import { ehChaveGradeSuja } from "./salvar-grades";
import type { ResultadoExport } from "./salvar-produtos";

/** Produtos cuja grade o banco recusou por lacre. */
export function idsRecusadosPorLacre(rg: ResultadoExport): Set<string> {
  const ids = new Set<string>();
  for (const [id, r] of rg.porLinha) if (r.status === "erro" && r.lacrado === true) ids.add(id);
  return ids;
}

/**
 * `sujas` sem as células de GRADE (`gplan__*`) dos produtos recusados por lacre — só as que foram MANDADAS e não foram editadas de novo durante o envio (`Object.is`, como o resto do Salvar).
 * Sem nada a tirar devolve o MESMO Map. Produto que fica sem nenhuma célula sai do Map (e `produtosLimpos` o diz, para quem chama soltar a base de `rev` dele).
 */
export function tirarGradeRecusadaPorLacre(
  sujas: ReadonlyMap<string, Record<string, unknown>>,
  enviados: ReadonlyMap<string, Record<string, unknown>>,
  rg: ResultadoExport,
): { sujas: Map<string, Record<string, unknown>>; produtosLimpos: string[] } {
  const prox = new Map(sujas);
  const produtosLimpos: string[] = [];
  for (const id of idsRecusadosPorLacre(rg)) {
    const mandado = enviados.get(id);
    const atual = sujas.get(id);
    if (!mandado || !atual) continue;
    const resto = { ...atual };
    for (const k of Object.keys(mandado)) if (ehChaveGradeSuja(k) && k in resto && Object.is(resto[k], mandado[k])) delete resto[k];
    if (Object.keys(resto).length === Object.keys(atual).length) continue;
    if (Object.keys(resto).length === 0) { prox.delete(id); produtosLimpos.push(id); } else prox.set(id, resto);
  }
  return { sujas: prox, produtosLimpos };
}

const LIMITE_LINHAS = 3;

/**
 * As recusas do Salvar em português, uma por produto: "Nome: motivo". `canais` = o resultado de cada canal (escalar, grade, shooting). Só entra item com status `erro` e motivo.
 * Recusa por lacre diz que a grade voltou ao valor salvo. `sem_resposta` vira "o servidor não respondeu". Mais de 3: mostra 3 e "e mais N". Sem recusa nenhuma: `null`.
 */
export function textoRecusas(canais: readonly ResultadoExport[], nomeDe: (id: string) => string | null | undefined): string | null {
  const vistos = new Set<string>();
  const linhas: string[] = [];
  for (const res of canais) {
    for (const [id, r] of res.porLinha) {
      if (r.status !== "erro") continue;
      const bruto = String(r.motivo ?? "").trim();
      if (!bruto) continue;
      const motivo = bruto === "sem_resposta" ? "o servidor não respondeu" : bruto;
      const chave = `${id}|${motivo}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      const nome = String(nomeDe(id) ?? "").trim();
      const fim = r.lacrado === true ? " A grade que você digitou voltou ao valor salvo." : "";
      linhas.push(`${nome ? `${nome}: ` : ""}${motivo}${/[.!?]$/.test(motivo) ? "" : "."}${fim}`);
    }
  }
  if (linhas.length === 0) return null;
  const mostradas = linhas.slice(0, LIMITE_LINHAS).join(" ");
  const mais = linhas.length - LIMITE_LINHAS;
  return mais > 0 ? `${mostradas} E mais ${mais} ${mais === 1 ? "recusa" : "recusas"}.` : mostradas;
}

/** Depois do Salvar, ficou alguma célula marcada para a pessoa resolver? Conflito e erro mantêm as marcas; erro de grade por lacre não (a célula voltou ao valor salvo). */
export function restamMarcados(rp: ResultadoExport, rg: ResultadoExport, rs: ResultadoExport): boolean {
  const ruim = (r: { status: string }) => r.status !== "salvo";
  for (const r of rp.porLinha.values()) if (ruim(r)) return true;
  for (const r of rs.porLinha.values()) if (ruim(r)) return true;
  for (const r of rg.porLinha.values()) if (ruim(r) && !(r.status === "erro" && r.lacrado === true)) return true;
  return false;
}
