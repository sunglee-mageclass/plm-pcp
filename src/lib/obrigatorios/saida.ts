/**
 * CAMPOS OBRIGATÓRIOS EM 2 NÍVEIS (Deploy E, item a) — D9: o LIMITE da saída de coluna. ESPELHO PURO do banco.
 *
 * ⚠️ `limiteObrig` ≡ `_obrig_limite_puro`, `destinoOk` ≡ `_obrig_destino_ok`, `caparDerivacao` ≡ `_obrig_capar_derivacao` (migration 20261231994000).
 * A fixture `tests/fixtures/obrigatorios-casos.json` (lista `saida`) roda dos dois lados: tests/integration/obrig-regua.test.ts (SQL) e
 * tests/unit/obrigatorios-saida.test.ts (aqui). Ao mudar um lado, mude o outro.
 *
 * O card não passa da coluna do campo obrigatório que ainda está vazio: o TETO é a primeira coluna (no fluxo) entre as dos campos vazios; o LIMITE é o teto, ou a coluna
 * em que o card JÁ ESTÁ se for mais adiante (a saída nunca recua um card). Voltar e ir para o Reprovado são sempre livres.
 * Zero React, zero Supabase. Todas as colunas daqui já são as do fluxo do card, na ordem.
 */
import { colunaManual, normKey, type Derivacao } from "../kanban-auto";
import { OBRIG_CAMPOS } from "./catalogo";

export type LimiteObrig = { limite: string | null; faltam: string[] };

const POSICAO_NO_CATALOGO: ReadonlyMap<string, number> = new Map(OBRIG_CAMPOS.map((c, i) => [c.key, i]));
const temPropria = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/**
 * ≡ `_obrig_limite_puro`. `colunas` = `{ condição: coluna }` das condições EFETIVAS (`colunasEfetivas`); `cond` = o mapa de condições do card (só `true` conta como cumprida);
 * `status` = a coluna em que o card está ANTES da mudança (vazio, Reprovado ou fora do fluxo = conta como a 1ª coluna). `faltam` = os campos vazios cuja coluna é até o limite,
 * na ordem do catálogo. Sem campo vazio com coluna no fluxo: `{ limite: null, faltam: [] }`.
 */
export function limiteObrig(fluxo: string[], colunas: Record<string, string>, cond: Record<string, boolean>, status: string | null | undefined): LimiteObrig {
  const cols = colunas && typeof colunas === "object" && !Array.isArray(colunas) ? colunas : {};
  const cd: Record<string, unknown> = cond && typeof cond === "object" ? cond : {};
  const vazio = (k: string): boolean => !(temPropria(cd, k) && cd[k] === true);
  // (chave, posição da coluna no fluxo) dos campos ainda vazios; coluna fora do fluxo não conta
  const vazios: { k: string; pos: number }[] = [];
  for (const k of Object.keys(cols)) {
    if (typeof cols[k] !== "string" || !vazio(k)) continue;
    const pos = fluxo.indexOf(cols[k]);
    if (pos >= 0) vazios.push({ k, pos });
  }
  if (vazios.length === 0) return { limite: null, faltam: [] };
  const teto = Math.min(...vazios.map((v) => v.pos));
  const st = normKey(status);
  const atual = st === "" || st === "reprovado" ? 0 : Math.max(fluxo.indexOf(st), 0);
  const lim = Math.max(teto, atual);
  const ordem = (k: string): number => POSICAO_NO_CATALOGO.get(k) ?? Number.POSITIVE_INFINITY;
  const faltam = vazios
    .filter((v) => v.pos <= lim)
    .map((v) => v.k)
    .sort((a, b) => ordem(a) - ordem(b) || (a < b ? -1 : a > b ? 1 : 0));
  return { limite: fluxo[lim], faltam };
}

/**
 * ≡ `_obrig_destino_ok`: o destino cabe até o limite? Sem limite, destino vazio, Reprovado, ou destino/limite fora do fluxo: sim (outras guardas cuidam). Voltar cabe sempre.
 */
export function destinoOk(fluxo: string[], limite: string | null, para: string): boolean {
  const p = normKey(para);
  if (limite === null || limite === undefined || p === "" || p === "reprovado") return true;
  const pp = fluxo.indexOf(p);
  const pl = fluxo.indexOf(normKey(limite));
  if (pp < 0 || pl < 0) return true;
  return pp <= pl;
}

/**
 * ≡ `_obrig_capar_derivacao`: recorta a derivação do kanban no limite. `reqs` = os requisitos da DERIVAÇÃO (os da config do kanban que `entradaParaDerivacao` usa; coluna manual =
 * `colunaManual(col, reqs)`), nunca os do obrigatório. Só mexe numa derivação derivável cujo alvo passa da PARADA do motor; senão devolve a mesma.
 *  - parada = o próprio limite; mas se o limite é coluna MANUAL e o card não está preso nela, é a última coluna AUTOMÁTICA antes dele (sem nenhuma, a 1ª coluna) — o motor nunca
 *    "anda" para dentro de coluna manual (R6);
 *  - `alvo` = a parada, `primeiraFalha` = a 1ª coluna depois do limite que não é o Reprovado (null se não houver), `faltando` = o que falta até o limite;
 *  - `resultado` = a parada, salvo card fixado (continua onde está).
 */
export function caparDerivacao(d: Derivacao, fluxo: string[], lim: LimiteObrig, reqs: Record<string, string[]>): Derivacao {
  const limite = lim?.limite ?? null;
  if (!d || d.derivavel !== true || limite === null) return d;
  const pl = fluxo.indexOf(limite);
  if (pl < 0) return d;
  const fixado = d.fixado === true;
  let parada: string | null;
  if (colunaManual(limite, reqs) && !(fixado && normKey(d.resultado) === limite)) {
    parada = null;
    for (let i = pl - 1; i >= 0; i--) {
      if (!colunaManual(fluxo[i], reqs)) {
        parada = fluxo[i];
        break;
      }
    }
    parada = parada ?? d.entrada;
  } else {
    parada = limite;
  }
  const pa = d.alvo === null ? -1 : fluxo.indexOf(d.alvo);
  const pp = parada === null ? -1 : fluxo.indexOf(parada);
  if (pa < 0 || pp < 0 || pa <= pp) return d;
  const primeiraFalha = fluxo.slice(pl + 1).find((c) => normKey(c) !== "reprovado") ?? null;
  const out: Derivacao = { ...d, alvo: parada, primeiraFalha, faltando: [...lim.faltam] };
  if (!fixado) out.resultado = parada;
  return out;
}
