/**
 * CORVO (Fase 2) — "Depois desta coluna, pode ir para…": a lista que a loja configura por coluna do kanban (desenho §5.1/§5.6).
 *
 * PURA (zero React, zero Supabase, nenhum requisito recalculado): lê o valor cru de `tenant_config.kanban_transicoes` /
 * `revenda_kanban_transicoes` (`{ coluna: [colunas] }`), escolhe o mapa do FLUXO do card e filtra pelo que existe hoje no fluxo.
 * O resultado alimenta o parâmetro `transicoes` de `destinosDoCorvo` (`destinos.ts`), que só ORIENTA: nenhuma trava de arraste nem do
 * "Mover para…" (D10). Loja sem configuração = regra padrão da Fase 1.
 *
 * Regras que o resto da frente assume:
 *  - O servidor só confere FORMA e limites (≤ 60 colunas, ≤ 60 destinos, texto ≤ 80); `authenticated` ainda pode gravar a coluna crua,
 *    então TODO leitor passa por aqui: `lerTransicoesCru` (tolerante) e `normalizarTransicoes` (filtra pelo fluxo de hoje). [RF-3]
 *  - Lista que fica vazia depois do filtro = SEM configuração (regra padrão). Sem isso `candidatasDoFluxo` devolveria zero destinos e o
 *    corvo ficaria mudo (coluna de destino renomeada/removida, ou fora do fluxo de revenda). [RF-1]
 *  - O editor mexe SÓ na lista da origem tocada e sempre a deixa na ORDEM do board; lista vazia some a chave. `igual`
 *    (`src/lib/colab/merge.ts`) compara lista por posição e trata `{a: []}` como diferente de `{}`, então marcar+desmarcar tem de voltar
 *    ao mapa de antes para a página não ficar com "alterações não salvas". [RF-4]
 *  - Comprado (`ehOrigemComprada`: revenda e importado) lê SÓ `revenda_kanban_transicoes`; o interno lê SÓ `kanban_transicoes`
 *    (paridade com `reqsDoModelo`: o comprado tem requisitos e fluxo próprios).
 */
import { ehOrigemComprada } from "@/lib/origem";

/** Colunas de origem e destinos por coluna (≡ SQL da `salvar_config_loja`). */
export const TRANSICOES_MAX = 60;
/** Tamanho máximo de cada key de coluna (≡ SQL). */
export const TRANSICOES_MAX_TEXTO = 80;

export type Transicoes = Record<string, string[]>;

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Parse tolerante do valor cru de UMA coluna: não-objeto → `{}`; valor não-lista, destino não-texto/vazio, origem vazia e lista que fica vazia são descartados. Não normaliza o resto (ordem, repetidos, órfãos ficam como vieram). */
export function lerTransicoesCru(raw: unknown): Transicoes {
  if (!ehObjeto(raw)) return {};
  const out: Transicoes = {};
  for (const [origem, lista] of Object.entries(raw)) {
    if (origem.trim() === "" || !Array.isArray(lista)) continue;
    const textos = lista.filter((d): d is string => typeof d === "string" && d.trim() !== "");
    if (textos.length > 0) out[origem] = textos;
  }
  return out;
}

/** Forma canônica: só origens e destinos que estão em `keys`, sem a própria origem, sem repetição, destinos na ORDEM de `keys`, sem lista vazia. */
export function normalizarTransicoes(mapa: Transicoes, keys: readonly string[]): Transicoes {
  const ordem = [...new Set(keys)];
  const out: Transicoes = {};
  for (const origem of ordem) {
    const lista = Object.hasOwn(mapa, origem) ? mapa[origem] : undefined;
    if (!Array.isArray(lista)) continue;
    const queridos = new Set(lista);
    const destinos = ordem.filter((k) => k !== origem && queridos.has(k));
    if (destinos.length > 0) out[origem] = destinos;
  }
  return out;
}

/** O mapa que vale para o card: comprado (`ehOrigemComprada`) lê `revenda_kanban_transicoes`, senão `kanban_transicoes`; já normalizado por `fluxoKeys`. `tc` = a linha crua de `tenant_config` (`select("*")`). */
export function transicoesDoModelo(tc: unknown, origem: string | null | undefined, fluxoKeys: readonly string[]): Transicoes {
  if (!ehObjeto(tc)) return {};
  const campo = ehOrigemComprada(origem) ? "revenda_kanban_transicoes" : "kanban_transicoes";
  return normalizarTransicoes(lerTransicoesCru(tc[campo]), fluxoKeys);
}

/** Editor: marca/desmarca `destino` em `origem`. Canoniza SÓ a lista da origem tocada (ordem de `keys`, vazia some); as outras entradas, inclusive órfãs, ficam como estavam. Origem ou destino fora de `keys`, ou o destino igual à origem, não marca nada. */
export function alternarDestino(mapa: Transicoes, origem: string, destino: string, ligado: boolean, keys: readonly string[]): Transicoes {
  const ordem = [...new Set(keys)];
  if (destino === origem || !ordem.includes(origem)) return mapa;
  if (ligado && !ordem.includes(destino)) return mapa;
  const atual = Object.hasOwn(mapa, origem) && Array.isArray(mapa[origem]) ? mapa[origem] : [];
  const marcados = new Set(atual);
  if (ligado) marcados.add(destino); else marcados.delete(destino);
  const lista = ordem.filter((k) => k !== origem && marcados.has(k));
  const out: Transicoes = { ...mapa };
  if (lista.length > 0) out[origem] = lista; else delete out[origem];
  return out;
}

/** Editor: coluna removida do board sai como origem e de todas as listas (lista que só tinha ela some). NÃO filtra o resto (não apaga órfão alheio). */
export function removerColunaDasTransicoes(mapa: Transicoes, key: string): Transicoes {
  const out: Transicoes = {};
  for (const [origem, lista] of Object.entries(mapa)) {
    if (origem === key) continue;
    if (Array.isArray(lista) && lista.includes(key)) {
      const resto = lista.filter((d) => d !== key);
      if (resto.length > 0) out[origem] = resto;
    } else {
      out[origem] = lista;
    }
  }
  return out;
}
