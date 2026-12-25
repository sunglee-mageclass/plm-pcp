/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a) — lê o erro do banco que diz "faltam campos obrigatórios". PURO.
 *
 * O banco recusa com `P0001` e uma mensagem em ASCII (`_obrig_recusar`, migration 20261231994000/995000):
 *   `obrigatorios_faltando: <card>=<chave>,<chave>;<card>=<chave>;+3`        — a gravação (Sheet, Editar em massa, Importar, Integração…)
 *   `obrigatorios_faltando_envio: …`                                          — o botão "Enviar para PCP" / "Enviar à Explosão"
 *   `obrigatorios_faltando_mover: …`                                          — mover o card de coluna
 * Cada item é um card (o id) e as chaves dos campos vazios, na ordem do catálogo; vêm no máximo 40 itens e, passando disso, o último é `+N` (os N cards que não couberam).
 * A tela traduz em `mensagemErro` (src/lib/erro-mensagem.ts) com `rotulosDasFaltas`; quem precisa saber QUAIS cards e campos (o aviso da tela) usa `faltasDoErro`.
 *
 * Zero React, zero Supabase. Nunca lança: o que não é esse erro devolve null.
 */
import { CONDICAO_BY_KEY } from "../kanban-condicoes";
import { OBRIG_ROTULO } from "./catalogo";

export type TipoFaltas = "salvar" | "envio" | "mover";
/** `porCard`: id do card → as chaves dos campos obrigatórios vazios (na ordem que o banco mandou); `aMais`: quantos cards o banco não listou (`+N`). */
export type FaltasObrigatorios = { tipo: TipoFaltas; porCard: Record<string, string[]>; aMais: number };

// O prefixo TERMINA em ":" — `obrigatorios_faltando_envio:` também começa com `obrigatorios_faltando`, então só o nome inteiro seguido de ":" vale.
const RE_FALTAS = /^\s*obrigatorios_faltando(_envio|_mover)?:\s*(.*)$/s;

const codigoDe = (e: unknown): string => {
  const x = e as { code?: unknown; error?: { code?: unknown }; cause?: { code?: unknown } } | null | undefined;
  return String(x?.code ?? x?.error?.code ?? x?.cause?.code ?? "");
};
const mensagemDe = (e: unknown): string => {
  if (typeof e === "string") return e;
  const x = e as { message?: unknown; error?: { message?: unknown } } | null | undefined;
  return String(x?.message ?? x?.error?.message ?? "");
};

/** A mensagem do banco → as faltas; null se a mensagem não é de nenhum dos 3 erros. */
export function faltasDaMensagem(msg: string): FaltasObrigatorios | null {
  const g = RE_FALTAS.exec(msg ?? "");
  if (!g) return null;
  const tipo: TipoFaltas = g[1] === "_envio" ? "envio" : g[1] === "_mover" ? "mover" : "salvar";
  // sem protótipo: o id do card vem de texto do servidor, e `__proto__` não pode virar a chave de um objeto comum
  const porCard: Record<string, string[]> = Object.create(null);
  let aMais = 0;
  for (const item of g[2].split(";")) {
    const t = item.trim();
    if (t === "") continue;
    const mais = /^\+(\d+)$/.exec(t);
    if (mais) {
      aMais += Number(mais[1]);
      continue;
    }
    const i = t.indexOf("=");
    if (i <= 0) continue;
    const card = t.slice(0, i).trim();
    const chaves = t.slice(i + 1).split(",").map((k) => k.trim()).filter((k) => k !== "");
    if (card === "") continue;
    porCard[card] = chaves;
  }
  return { tipo, porCard, aMais };
}

/**
 * O erro do banco → as faltas (`tipo`, os campos por card, e quantos cards a mais não foram listados). `null` para qualquer outro erro, inclusive outro `P0001`
 * (como `card_reprovado_pcp:`). Exige `code = P0001`: aceita o erro do PostgREST (`code` + `message`) e o `{ error: { code, message } }`; Error sem código e texto solto = null.
 */
export function faltasDoErro(e: unknown): FaltasObrigatorios | null {
  // Só `P0001` (o mesmo critério do ramo de `mensagemErro` em erro-mensagem.ts): um Error sem código ou um texto solto NÃO vira faltas estruturadas
  // (o aviso da tela e o toast nunca discordam). Task 9, minors m1/m2 da Task 7.
  if (codigoDe(e) !== "P0001") return null;
  return faltasDaMensagem(mensagemDe(e));
}

/** As chaves → os nomes dos campos na tela, na ordem recebida e sem repetir. Chave que o cliente não conhece (catálogo do kanban, senão a própria chave) nunca some do aviso. */
export function rotulosDasFaltas(chaves: string[]): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const k of chaves) {
    if (typeof k !== "string" || vistos.has(k)) continue;
    vistos.add(k);
    out.push(OBRIG_ROTULO.get(k) ?? CONDICAO_BY_KEY.get(k)?.label ?? k);
  }
  return out;
}
