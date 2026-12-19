// Nomes por trás dos UUIDs que a Auditoria mostra (cor, fornecedor, pessoa…): quais pares `{campo, id}` perguntar ao banco (RPC `audit_resolver_referencias`).
// Puro: sem React, sem Supabase.
import { coletarPares } from "@/lib/audit-legivel";
import type { LinhaAuditoria } from "@/lib/auditoria/leitor";

/** Quantos pares vão por chamada (a RPC aceita listas grandes, mas o corpo da chamada fica pequeno e a falha de um bloco não perde os outros). */
export const TAMANHO_BLOCO_REFERENCIAS = 500;

export interface ParReferencia {
  campo: string;
  id: string;
}

/** Os pares `{campo, id}` de UUID (escalar ou em lista) de um conjunto de linhas, sem repetir. Valor escondido não entra (nada a resolver). */
export function paresDeReferencia(linhas: ReadonlyArray<Pick<LinhaAuditoria, "dados">>): ParReferencia[] {
  const vistos = new Set<string>();
  const out: ParReferencia[] = [];
  for (const linha of linhas) {
    const simples: Record<string, { de: unknown; para: unknown }> = {};
    for (const [campo, d] of Object.entries(linha.dados)) {
      if (d.tipo === "troca") simples[campo] = { de: d.de, para: d.para };
      else if (d.tipo === "valor") simples[campo] = { de: null, para: d.valor };
    }
    for (const p of coletarPares(simples)) {
      const k = `${p.campo}|${p.id}`;
      if (vistos.has(k)) continue;
      vistos.add(k);
      out.push(p);
    }
  }
  return out;
}

/** Quebra a lista em blocos de no máximo `tamanho` pares. */
export function emBlocos<T>(itens: readonly T[], tamanho: number = TAMANHO_BLOCO_REFERENCIAS): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < itens.length; i += tamanho) out.push(itens.slice(i, i + tamanho));
  return out;
}
