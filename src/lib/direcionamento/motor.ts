// Reforma do Direcionamento — T2, parte B: MOTOR DE DISTRIBUIÇÃO. Lib PURA (sem banco, sem React): recebe a grade REAL recebida,
// as regras da loja e as lojas e devolve o `PlanoModelo` que `preencherComPlano` (src/lib/direcionamento-plano.ts) já consome.
//
// INVARIANTE: para cada variante × tamanho, Σ das células de todas as lojas === grade real. O motor só MOVE peças do "restante"
// para as lojas (nunca cria nem perde); o que nenhuma regra pegar vai para a loja de SOBRA (ver `escolherLojaSobra`). Sem isso o
// `preencherComPlano` deixaria a célula vazia (pendente) e o operador perderia o preenchimento.
//
// Nunca lança: regra inválida/tipo desconhecido é descartada (`normalizarRegras`); loja que não está em `lojas` (órfã, apagada,
// recriada) ou está inativa é IGNORADA em silêncio; um grupo de regras que falhar por bug é desfeito e pulado.
//
// Como as regras se combinam (ver o mapa em tipos.ts):
//   • a LISTA é a prioridade; cada regra de QUANTIDADE vira um grupo e tira peças do que ainda sobra;
//   • limites/condicao/ajustes modificam o grupo da regra de quantidade anterior que cobre as mesmas lojas;
//   • tudo é por COR (variante).
//
// Pontos assumidos (validam na prévia 5190 — cada um com o default descrito):
//   P1 `minimo` ("guarda N"): a loja RESERVA N peças por cor, escolhidas na proporção da grade; o resto segue para as próximas
//      regras e a SOBRA FINAL volta à loja principal (a 1ª loja da 1ª regra `minimo`; sem ela: a loja default; sem ela: a 1ª ativa).
//   P2 `proporcao` (grade cheia ou nada): k × proporção; se qualquer tamanho não fecha (nem pela cadeia `substtam`), a loja não recebe NADA.
//   P3 `umportam` (1/tam): `qtd` peça(s) por tamanho que veio, para CADA loja do grupo; `soSeTodas` (default true) = ou todas recebem, ou ninguém.
//   P4 `cresce` (encher): GRADES INTEIRAS da sobra, nunca grade quebrada, até `teto` peças por cor (sem `teto` = todas que couberem).
//   P5 `percent`: P% do RECEBIDO da cor (não do que sobra), arredondado em peças inteiras, distribuído na proporção do recebido.
//   P6 `grademin`: manda TODA a sobra da cor, mas só se ela formar ao menos `qtd` (default 1) grade(s) completa(s); senão nada.
//   P7 `minenviar`/`maxtotal`/`maxmais` contam por cor, sobre o que o GRUPO alocou (a sobra final não é limitada: Σ = recebido).
//   P8 condição: lista avaliada esquerda→direita (`conect` E/OU, sem precedência); várias `condicao` no mesmo grupo = todas precisam valer;
//      é avaliada ANTES de alocar (`sobra` = o que sobra naquele ponto; `total`/`peca_tamanho` = o recebido da cor).
//   P10 `percent_lojas` (Task 7, decisão do dono 08/dez): reparte, TAMANHO A TAMANHO, o que ainda sobra entre N lojas por pesos %
//      (modo `simples` = um % por loja; `detalhado` = matriz loja×tamanho). Arredondamento = MAIOR RESTO (`splitMaiorResto`); empate de fração →
//      a loja que vem PRIMEIRO em `lojas` da regra (a ordem é a prioridade). Pesos RELATIVOS (÷ Σ dos pesos ATIVOS que valem no tamanho): loja
//      inativa/órfã sai e as outras repartem. Tamanho em que nenhuma loja tem peso > 0 NÃO é repartido (fica para as próximas regras / a sobra
//      final) — nunca vira divisão igual. Σ = real vale (só move peças do `restante`).
//   P9 acessório (grade "UN"): `umportam`, `substtam`, `maxtam`, `central` e `arredonda` não se aplicam; condição `peca_tamanho` é descartada;
//      a leitura da proporção não roda (a grade é 1 só: proporção = [1]). Vale só a lógica de quantidade total.

import type {
  PlanoCelula,
  PlanoLoja,
  PlanoModelo,
  PlanoVariante,
} from "@/lib/direcionamento-plano";
import { splitMaiorResto } from "@/lib/produto-acabado";
import { lerProporcaoVetor, type ResultadoLeitura } from "./leitura-proporcao";
import {
  CAMPOS_BOOLEANO,
  CAMPOS_TEXTO,
  ehTipoAjuste,
  ehTipoLimite,
  ehTipoQuantidade,
  normalizarLeitura,
  normalizarRegras,
  type Condicao,
  type ParamsLeitura,
  type ParamsPercentLojas,
  type Regra,
  type RegraAjuste,
  type RegraLimite,
  type RegraQuantidade,
} from "./tipos";

export type ProdutoContexto = {
  num_cores?: number;
  categoria?: string;
  linha?: string;
  colecao?: string;
  tipo_produto?: string;
  /** o produto é REPETIÇÃO (versão > 1). Ausente = versão desconhecida: a condição `eh_repeticao` não vale (nem sim nem não). */
  eh_repeticao?: boolean;
  preco?: number;
};

export type EntradaDistribuir = {
  /** variante_numero → tamanho → peças RECEBIDAS (`cad_grades.grades_reais`). */
  gradeReal: Record<number, Record<string, number>>;
  variantes: PlanoVariante[];
  lojas: PlanoLoja[];
  /** tamanhos do lado do produto, NA ORDEM da grade (as regras falam da posição). */
  tamanhos: string[];
  tamanho_tipo: "letra" | "numero";
  ehAcessorio: boolean;
  /** regras da loja (jsonb cru ou já normalizado — o motor sempre re-filtra). */
  regras: readonly unknown[];
  leitura: ParamsLeitura;
  produto?: ProdutoContexto;
  /** proporção escolhida pelo operador por variante (ex.: a opção 1-1-4-4-1-1 da leitura fora do padrão). */
  proporcaoEscolhida?: Record<number, number[]>;
};

export type AvisoDistribuicao = {
  variante_numero: number;
  tipo: "fora_do_padrao";
  opcoes: number[][];
};
export type ResultadoDistribuicao = {
  plano: PlanoModelo;
  /** leitura da proporção por variante (vazio no acessório). */
  leituras: Record<number, ResultadoLeitura>;
  avisos: AvisoDistribuicao[];
};

type Vec = number[];
const soma = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0);
const zeros = (n: number): Vec => new Array(n).fill(0);
const inteiro = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
};
const semAcento = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

// ─── escolha de peças ─────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Escolhe `qtd` peças (no máximo Σcaps) sem passar de `caps` por tamanho.
 *  - "proporcional": maior déficit em relação ao alvo `qtd × peso/Σpesos` (desempate: maior peso, menor posição);
 *  - "central": uma peça por vez, em rodadas, dos tamanhos mais próximos do centro para fora ("priorizar tamanho central").
 */
export function escolherPecas(
  qtd: number,
  pesos: readonly number[],
  caps: readonly number[],
  modo: "proporcional" | "central",
): Vec {
  const n = caps.length;
  const res = zeros(n);
  let falta = Math.min(Math.max(0, Math.floor(qtd)), soma(caps));
  if (falta <= 0) return res;
  if (modo === "central") {
    const centro = (n - 1) / 2;
    const ordem = [...Array(n).keys()]
      .filter((i) => caps[i] > 0)
      .sort((a, b) => Math.abs(a - centro) - Math.abs(b - centro) || a - b);
    while (falta > 0) {
      let andou = false;
      for (const i of ordem) {
        if (falta <= 0) break;
        if (res[i] < caps[i]) {
          res[i]++;
          falta--;
          andou = true;
        }
      }
      if (!andou) break;
    }
    return res;
  }
  let w = pesos.map((p, i) => (caps[i] > 0 ? Math.max(0, p) : 0));
  if (soma(w) === 0) w = caps.map((c) => (c > 0 ? 1 : 0));
  const W = soma(w);
  const alvo = w.map((p) => (falta * p) / W);
  for (let i = 0; i < n; i++) {
    res[i] = Math.min(Math.floor(alvo[i]), caps[i]);
    falta -= res[i];
  }
  while (falta > 0) {
    let melhor = -1;
    for (let i = 0; i < n; i++) {
      if (res[i] >= caps[i]) continue;
      if (melhor < 0) {
        melhor = i;
        continue;
      }
      const di = alvo[i] - res[i];
      const dm = alvo[melhor] - res[melhor];
      if (di > dm + 1e-12 || (Math.abs(di - dm) <= 1e-12 && w[i] > w[melhor])) melhor = i;
    }
    if (melhor < 0) break;
    res[melhor]++;
    falta--;
  }
  return res;
}

/** Atende `want` a partir de `disp`; o que faltar num tamanho vem do que `cadeia` indica (em cadeia). `null` = tudo-ou-nada que não fechou. */
function atender(
  want: readonly number[],
  disp: readonly number[],
  cadeia: Map<number, number[]>,
  tudoOuNada: boolean,
): Vec | null {
  const n = want.length;
  const dar = zeros(n);
  const livre = disp.slice();
  for (let i = 0; i < n; i++) {
    dar[i] = Math.min(want[i], livre[i]);
    livre[i] -= dar[i];
  }
  let faltaTotal = 0;
  for (let i = 0; i < n; i++) {
    let falta = want[i] - dar[i];
    if (falta > 0 && cadeia.size > 0) {
      const vis = new Set<number>([i]);
      const visita = (t: number): void => {
        for (const p of cadeia.get(t) ?? []) {
          if (falta <= 0) return;
          if (vis.has(p) || p < 0 || p >= n) continue;
          vis.add(p);
          const tira = Math.min(falta, livre[p]);
          dar[p] += tira;
          livre[p] -= tira;
          falta -= tira;
          if (falta > 0) visita(p);
        }
      };
      visita(i);
    }
    faltaTotal += Math.max(0, falta);
  }
  if (tudoOuNada && faltaTotal > 0) return null;
  return dar;
}

// ─── grupos (quantidade + modificadoras) ──────────────────────────────────────────────────────────────────────────────────

type Grupo = {
  lojas: string[];
  q: RegraQuantidade;
  limites: RegraLimite[];
  condicoes: Condicao[][];
  ajustes: RegraAjuste[];
};

function montarGrupos(regras: Regra[]): Grupo[] {
  const grupos: Grupo[] = [];
  const globais: Pick<Grupo, "limites" | "condicoes" | "ajustes"> = {
    limites: [],
    condicoes: [],
    ajustes: [],
  };
  const acharAlvo = (lojas: string[]): Grupo | null => {
    if (grupos.length === 0) return null;
    if (lojas.length === 0) return grupos[grupos.length - 1];
    for (let i = grupos.length - 1; i >= 0; i--)
      if (grupos[i].lojas.some((l) => lojas.includes(l))) return grupos[i];
    return null;
  };
  for (const r of regras) {
    if (r.pausada) continue;
    if (r.tipo === "blocos") {
      grupos.push({
        lojas: r.lojas,
        q: { ...r.quantidade, lojas: r.lojas },
        limites: r.limites,
        condicoes: r.condicoes.length ? [r.condicoes] : [],
        ajustes: [],
      });
    } else if (ehTipoQuantidade(r.tipo)) {
      grupos.push({
        lojas: r.lojas,
        q: r as RegraQuantidade,
        limites: [],
        condicoes: [],
        ajustes: [],
      });
    } else {
      const destino = grupos.length === 0 ? globais : acharAlvo(r.lojas);
      if (!destino) continue;
      if (ehTipoLimite(r.tipo)) destino.limites.push(r as RegraLimite);
      else if (ehTipoAjuste(r.tipo)) destino.ajustes.push(r as RegraAjuste);
      else if (r.tipo === "condicao") destino.condicoes.push(r.params.condicoes);
    }
  }
  for (const g of grupos) {
    g.limites = [...globais.limites, ...g.limites];
    g.condicoes = [...globais.condicoes, ...g.condicoes];
    g.ajustes = [...globais.ajustes, ...g.ajustes];
  }
  return grupos;
}

// ─── contexto / estado por variante ───────────────────────────────────────────────────────────────────────────────────────

type CtxVariante = {
  real: Vec;
  prop: Vec;
  acessorio: boolean;
  produto: ProdutoContexto;
  numCores: number;
  /** nomes dos tamanhos, na ordem de `real` (o `percent_lojas` detalhado casa o peso pelo NOME do tamanho). */
  tamanhos: string[];
  /** id (minúsculo) → true, só lojas ATIVAS. */
  ativas: Set<string>;
};
type Estado = { restante: Vec; aloc: Map<string, Vec> };

function cmpNum(x: number, c: Condicao): boolean {
  const v = typeof c.valor === "number" ? c.valor : Number(c.valor);
  if (!Number.isFinite(v)) return false;
  const m = c.margem ?? 0;
  switch (c.op) {
    case ">":
      return x > v;
    case ">=":
      return x >= v;
    case "<":
      return x < v;
    case "<=":
      return x <= v;
    case "=":
      return Math.abs(x - v) <= m;
    case "entre":
      return c.valor2 !== undefined && x >= v - m && x <= c.valor2 + m;
  }
}

function avaliarCondicao(c: Condicao, ctx: CtxVariante, est: Estado): boolean {
  if (CAMPOS_BOOLEANO.includes(c.campo)) {
    const atual = ctx.produto.eh_repeticao;
    if (typeof atual !== "boolean" || c.op !== "=" || typeof c.valor !== "boolean") return false;
    return atual === c.valor;
  }
  if (CAMPOS_TEXTO.includes(c.campo)) {
    const atual = ctx.produto[c.campo as "categoria" | "linha" | "colecao" | "tipo_produto"];
    if (atual === undefined || atual === null || c.op !== "=") return false;
    return semAcento(String(atual)) === semAcento(String(c.valor));
  }
  let x: number | undefined;
  switch (c.campo) {
    case "total":
      x = soma(ctx.real);
      break;
    case "sobra":
      x = soma(est.restante);
      break;
    case "peca_tamanho":
      x = c.tamanho === undefined ? undefined : (ctx.real[c.tamanho] ?? 0);
      break;
    case "num_cores":
      x = ctx.numCores;
      break;
    case "faixa_preco":
      x = ctx.produto.preco;
      break;
  }
  if (x === undefined || !Number.isFinite(x)) return false;
  return cmpNum(x, c);
}

function avaliarLista(lista: Condicao[], ctx: CtxVariante, est: Estado): boolean {
  const itens = ctx.acessorio ? lista.filter((c) => c.campo !== "peca_tamanho") : lista;
  let acc: boolean | null = null;
  for (const c of itens) {
    const v = avaliarCondicao(c, ctx, est);
    acc = acc === null ? v : c.conect === "OU" ? acc || v : acc && v;
  }
  return acc ?? true;
}

// ─── quantidade ───────────────────────────────────────────────────────────────────────────────────────────────────────────

type Ajustes = {
  cadeia: Map<number, number[]>;
  central: boolean;
  arredonda: { multiplo: number; modo: "baixo" | "cima" | "perto" } | null;
};

function ajustesDoGrupo(g: Grupo, acessorio: boolean): Ajustes {
  const aj: Ajustes = { cadeia: new Map(), central: false, arredonda: null };
  if (acessorio) return aj; // ajustes de tamanho não se aplicam ao acessório
  for (const a of g.ajustes) {
    if (a.tipo === "substtam") {
      for (const [de, para] of a.params.trocas)
        aj.cadeia.set(de, [...(aj.cadeia.get(de) ?? []), para]);
    } else if (a.tipo === "central") {
      aj.central = true;
    } else if (a.tipo === "arredonda") {
      const multiplo = Math.max(1, Math.floor(a.params.multiplo ?? 1));
      aj.arredonda = { multiplo, modo: a.params.modo ?? "baixo" };
    }
  }
  return aj;
}

/** Chave CANÔNICA de um nome de tamanho (trim + caixa baixa) — a mesma régua do `percent_lojas` detalhado; a UI de regras a reusa (sem duplicar). */
export const chaveTamanho = (t: string): string => t.trim().toLowerCase();

/**
 * `percent_lojas`: reparte `disp[i]` de cada tamanho entre as lojas de `alvo` (ATIVAS, na ordem de prioridade) pelos pesos da regra, com o
 * MAIOR RESTO de `splitMaiorResto` (Σ = disp[i]). Desempate de fração: `splitMaiorResto` ordena empates pela CHAVE em ordem crescente, então as
 * chaves são o índice de prioridade com zeros à esquerda ("0000", "0001"…): a loja de maior prioridade tem a menor chave e leva o extra.
 * Pesos viram INTEIROS (percent × 100, 2 casas) antes da chamada. Desde a E1 (T7) o `splitMaiorResto` é aritmética INTEIRA EXATA (BigInt): a fração de
 * cada loja é (total × peso) mod Σpesos sobre o MESMO Σpesos, então um empate matemático entre frações é um empate de verdade (antes, em ponto
 * flutuante, `5,6−5` saía 0,5999999999999996 e `1,6−1` 0,6000000000000001, e o empate era decidido pelo ruído) e a sobra vai para a loja de MAIOR
 * PRIORIDADE (a menor chave). Ex.: 70/20/10 com 8 peças = 6/1/1 (antes 5/2/1); com 2 peças = 2/0/0 (antes 1/1/0).
 */
function repartirPorPercentual(
  params: ParamsPercentLojas,
  alvo: string[],
  disp: readonly number[],
  ctx: CtxVariante,
): Map<string, Vec> {
  const n = disp.length;
  const out = new Map<string, Vec>(alvo.map((id) => [id, zeros(n)]));
  // peso de cada loja do alvo por tamanho (0 quando a loja não está em `pesos` ou não tem % naquele tamanho)
  const pesoDe = new Map<string, (i: number) => number>();
  for (const p of params.pesos) {
    if (params.modo === "simples") {
      const w = "percent" in p ? p.percent : 0;
      pesoDe.set(p.loja, () => w);
    } else if ("porTamanho" in p) {
      const norm = new Map<string, number>();
      for (const [t, v] of Object.entries(p.porTamanho)) norm.set(chaveTamanho(t), v);
      pesoDe.set(p.loja, (i) => {
        const nome = ctx.tamanhos[i] ?? "";
        // acessório: o único "tamanho" é o UN, mesmo que a grade o chame de outro nome
        return norm.get(chaveTamanho(nome)) ?? (ctx.acessorio ? (norm.get("un") ?? 0) : 0);
      });
    }
  }
  const chaves = alvo.map((_, k) => String(k).padStart(4, "0"));
  for (let i = 0; i < n; i++) {
    const total = Math.floor(disp[i]);
    if (total <= 0) continue;
    const pesos: Record<string, number> = {};
    let algum = false;
    alvo.forEach((id, k) => {
      const w = Math.max(0, Math.round((pesoDe.get(id)?.(i) ?? 0) * 100));
      pesos[chaves[k]] = w;
      if (w > 0) algum = true;
    });
    if (!algum) continue; // ninguém tem peso neste tamanho: não reparte (splitMaiorResto dividiria por igual)
    const cotas = splitMaiorResto(total, pesos);
    alvo.forEach((id, k) => {
      out.get(id)![i] = cotas[chaves[k]] ?? 0;
    });
  }
  return out;
}

function calcularQuantidade(
  q: RegraQuantidade,
  alvo: string[],
  est: Estado,
  ctx: CtxVariante,
  aj: Ajustes,
): Map<string, Vec> {
  const props = new Map<string, Vec>();
  const n = ctx.real.length;
  const disp = est.restante.slice();
  const modo = aj.central ? "central" : "proporcional";
  const tira = (id: string, v: Vec) => {
    props.set(id, v);
    for (let i = 0; i < n; i++) disp[i] -= v[i];
  };
  switch (q.tipo) {
    case "minimo": {
      const min = Math.floor(q.params.min ?? 0);
      for (const id of alvo) tira(id, escolherPecas(min, ctx.prop, disp, modo));
      break;
    }
    case "proporcao": {
      const k = Math.floor(q.params.qtd ?? 1);
      if (k <= 0 || soma(ctx.prop) === 0) break;
      for (const id of alvo) {
        const v = atender(
          ctx.prop.map((p) => p * k),
          disp,
          aj.cadeia,
          true,
        );
        if (v) tira(id, v);
      }
      break;
    }
    case "umportam": {
      if (ctx.acessorio) break;
      const qtd = Math.floor(q.params.qtd ?? 1);
      if (qtd <= 0) break;
      const todas = q.params.soSeTodas !== false;
      const want = ctx.prop.map((p) => (p > 0 ? qtd : 0));
      const trial = disp.slice();
      const parcial = new Map<string, Vec>();
      let falhou = false;
      for (const id of alvo) {
        const v = atender(want, trial, aj.cadeia, todas);
        if (!v) {
          falhou = true;
          break;
        }
        parcial.set(id, v);
        for (let i = 0; i < n; i++) trial[i] -= v[i];
      }
      if (todas && falhou) break;
      for (const [id, v] of parcial) tira(id, v);
      break;
    }
    case "cresce": {
      const tetoPecas = q.params.teto;
      const sp = soma(ctx.prop);
      if (sp === 0) break;
      for (const id of alvo) {
        let g = Infinity;
        for (let i = 0; i < n; i++)
          if (ctx.prop[i] > 0) g = Math.min(g, Math.floor(disp[i] / ctx.prop[i]));
        if (tetoPecas !== undefined) g = Math.min(g, Math.floor(tetoPecas / sp));
        if (!Number.isFinite(g) || g <= 0) continue;
        tira(
          id,
          ctx.prop.map((p) => p * g),
        );
      }
      break;
    }
    case "percent": {
      const p = Math.min(100, Math.max(0, q.params.percent ?? 0));
      const total = Math.floor((soma(ctx.real) * p) / 100 + 0.5 + 1e-9);
      if (total <= 0) break;
      for (const id of alvo) tira(id, escolherPecas(total, ctx.real, disp, modo));
      break;
    }
    case "percent_lojas": {
      for (const [id, v] of repartirPorPercentual(q.params, alvo, disp, ctx)) tira(id, v);
      break;
    }
    case "espelhar": {
      const ref = q.params.ref;
      if (!ref || !ctx.ativas.has(ref)) break;
      for (const id of alvo) {
        if (id === ref) continue;
        const origem = est.aloc.get(ref);
        if (!origem) continue;
        tira(
          id,
          origem.map((x, i) => Math.min(x, Math.max(0, disp[i]))),
        );
      }
      break;
    }
    case "grademin": {
      const k = Math.max(1, Math.floor(q.params.qtd ?? 1));
      const sp = soma(ctx.prop);
      if (sp === 0 || alvo.length === 0) break;
      let g = Infinity;
      for (let i = 0; i < n; i++)
        if (ctx.prop[i] > 0) g = Math.min(g, Math.floor(disp[i] / ctx.prop[i]));
      if (Number.isFinite(g) && g >= k)
        tira(
          alvo[0],
          disp.map((x) => Math.max(0, x)),
        );
      break;
    }
  }
  return props;
}

function arredondar(
  props: Map<string, Vec>,
  est: Estado,
  ajuste: NonNullable<Ajustes["arredonda"]>,
): void {
  const { multiplo: m, modo } = ajuste;
  const n = est.restante.length;
  const livre = est.restante.slice();
  for (const v of props.values()) for (let i = 0; i < n; i++) livre[i] -= v[i];
  for (const v of props.values()) {
    for (let i = 0; i < n; i++) {
      const x = v[i];
      let novo = Math.floor(x / m) * m;
      if (modo === "cima") novo = Math.ceil(x / m) * m;
      else if (modo === "perto") novo = Math.round(x / m) * m;
      novo = Math.min(novo, x + Math.max(0, livre[i]));
      livre[i] += x - novo;
      v[i] = novo;
    }
  }
}

function aplicarLimite(
  l: RegraLimite,
  props: Map<string, Vec>,
  alvo: string[],
  est: Estado,
  ctx: CtxVariante,
  aj: Ajustes,
): void {
  const lojas = l.lojas.length ? alvo.filter((id) => l.lojas.includes(id)) : alvo;
  const modo = aj.central ? "central" : "proporcional";
  for (const id of lojas) {
    const v = props.get(id);
    if (!v) continue;
    switch (l.tipo) {
      case "maxtotal": {
        const t = l.params.teto;
        if (t !== undefined && soma(v) > t) props.set(id, escolherPecas(t, v, v, modo));
        break;
      }
      case "maxtam": {
        if (ctx.acessorio) break;
        const t = l.params.teto;
        if (t !== undefined)
          props.set(
            id,
            v.map((x) => Math.min(x, Math.floor(t))),
          );
        break;
      }
      case "maxmais": {
        const ref = l.params.ref;
        if (!ref || ref === id || !ctx.ativas.has(ref)) break;
        const totalRef = soma(est.aloc.get(ref) ?? []) + soma(props.get(ref) ?? []);
        const permitido = totalRef + (l.params.margem ?? 0);
        if (soma(v) > permitido) props.set(id, escolherPecas(permitido, v, v, modo));
        break;
      }
      case "minenviar": {
        const m = l.params.min;
        if (m !== undefined && soma(v) < m) props.set(id, zeros(v.length));
        break;
      }
    }
  }
}

function aplicarGrupo(g: Grupo, est: Estado, ctx: CtxVariante): void {
  const alvo = g.lojas.filter((id, i) => ctx.ativas.has(id) && g.lojas.indexOf(id) === i);
  if (alvo.length === 0) return;
  if (ctx.acessorio && g.q.tipo === "umportam") return;
  for (const lista of g.condicoes) if (!avaliarLista(lista, ctx, est)) return;
  const aj = ajustesDoGrupo(g, ctx.acessorio);
  const props = calcularQuantidade(g.q, alvo, est, ctx, aj);
  if (aj.arredonda) arredondar(props, est, aj.arredonda);
  for (const l of g.limites) aplicarLimite(l, props, alvo, est, ctx, aj);
  const n = est.restante.length;
  for (const [id, v] of props) {
    const acc = est.aloc.get(id);
    if (!acc) continue;
    for (let i = 0; i < n; i++) {
      const x = Math.max(0, Math.min(Math.floor(v[i]), est.restante[i]));
      est.restante[i] -= x;
      acc[i] += x;
    }
  }
}

function clonar(est: Estado): Estado {
  return {
    restante: est.restante.slice(),
    aloc: new Map([...est.aloc].map(([k, v]) => [k, v.slice()])),
  };
}

// ─── API ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Loja que fica com a SOBRA final: 1ª loja ativa da 1ª regra `minimo`; senão a loja default; senão a 1ª ativa (por `ordem`, depois posição). */
function escolherLojaSobra(
  regras: Regra[],
  lojas: PlanoLoja[],
  ativas: Set<string>,
): string | null {
  for (const r of regras) {
    if (r.pausada || r.tipo !== "minimo") continue;
    const id = r.lojas.find((l) => ativas.has(l));
    if (id) return id;
  }
  const lista = lojas.filter((l) => ativas.has(l.loja_id.toLowerCase()));
  const def = lista.find((l) => l.is_default);
  if (def) return def.loja_id.toLowerCase();
  const ordenadas = lista
    .map((l, i) => ({ l, i }))
    .sort((a, b) => (a.l.ordem ?? Infinity) - (b.l.ordem ?? Infinity) || a.i - b.i);
  return ordenadas[0]?.l.loja_id.toLowerCase() ?? null;
}

export function distribuirComDetalhes(entrada: EntradaDistribuir): ResultadoDistribuicao {
  const leitura = normalizarLeitura(entrada.leitura);
  const regras = normalizarRegras(entrada.regras);
  const gradeReal = entrada.gradeReal ?? {};

  // tamanhos de trabalho: os da tela + qualquer outro que a grade real traga (Σ = real vale para TODO tamanho recebido)
  const tamanhos = [...(entrada.tamanhos ?? [])];
  const vistos = new Set(tamanhos);
  for (const g of Object.values(gradeReal))
    for (const t of Object.keys(g ?? {}))
      if (!vistos.has(t)) {
        vistos.add(t);
        tamanhos.push(t);
      }
  const acessorio =
    !!entrada.ehAcessorio || (tamanhos.length === 1 && tamanhos[0].trim().toUpperCase() === "UN");

  const variantes = [...(entrada.variantes ?? [])];
  const numeros: number[] = [];
  for (const v of variantes)
    if (v.variante_numero != null && !numeros.includes(v.variante_numero))
      numeros.push(v.variante_numero);
  for (const k of Object.keys(gradeReal)) {
    const nk = Number(k);
    if (Number.isFinite(nk) && !numeros.includes(nk)) {
      numeros.push(nk);
      variantes.push({
        variante_numero: nk,
        variante_tecido_id: null,
        cor_nome: null,
        apelido_nome: null,
      });
    }
  }

  const lojas = entrada.lojas ?? [];
  const ativas = new Set<string>();
  for (const l of lojas) if (l.ativo !== false) ativas.add(l.loja_id.toLowerCase());
  const lojaSobra = escolherLojaSobra(regras, lojas, ativas);
  const grupos = montarGrupos(regras);
  const numCores = entrada.produto?.num_cores ?? numeros.length;

  const celulas: PlanoCelula[] = [];
  const leituras: Record<number, ResultadoLeitura> = {};
  const avisos: AvisoDistribuicao[] = [];

  for (const vnum of numeros) {
    const real = tamanhos.map((t) => inteiro(gradeReal[vnum]?.[t]));
    let prop: Vec;
    const escolhida = entrada.proporcaoEscolhida?.[vnum];
    if (acessorio) {
      prop = real.map((x) => (x > 0 ? 1 : 0));
    } else {
      const lido = lerProporcaoVetor(real, leitura);
      leituras[vnum] = lido;
      if (lido.foraDoPadrao && lido.opcoes)
        avisos.push({ variante_numero: vnum, tipo: "fora_do_padrao", opcoes: lido.opcoes });
      prop =
        escolhida && escolhida.length === real.length ? escolhida.map(inteiro) : lido.proporcao;
    }
    const ctx: CtxVariante = {
      real,
      prop,
      acessorio,
      produto: entrada.produto ?? {},
      numCores,
      tamanhos,
      ativas,
    };
    let est: Estado = {
      restante: real.slice(),
      aloc: new Map([...ativas].map((id) => [id, zeros(real.length)])),
    };
    for (const g of grupos) {
      const antes = clonar(est);
      try {
        aplicarGrupo(g, est, ctx);
      } catch {
        est = antes; // grupo defeituoso: desfaz e segue (nunca derruba a distribuição)
      }
    }
    if (lojaSobra) {
      const acc = est.aloc.get(lojaSobra)!;
      for (let i = 0; i < real.length; i++) {
        acc[i] += est.restante[i];
        est.restante[i] = 0;
      }
    }
    for (const l of lojas) {
      const id = l.loja_id.toLowerCase();
      const v = est.aloc.get(id);
      if (!v || celulas.some((c) => c.loja_id === l.loja_id && c.variante_numero === vnum))
        continue;
      celulas.push({
        loja_id: l.loja_id,
        variante_numero: vnum,
        grades: Object.fromEntries(tamanhos.map((t, i) => [t, v[i]])),
      });
    }
  }

  const plano: PlanoModelo = {
    tamanho_tipo: entrada.tamanho_tipo,
    tamanhos,
    lojas,
    variantes,
    celulas,
    sem_correspondencia: [],
  };
  return { plano, leituras, avisos };
}

/** Distribui a grade real entre as lojas pelas regras e devolve o `PlanoModelo` (Σ por variante × tamanho = grade real). */
export function distribuir(entrada: EntradaDistribuir): PlanoModelo {
  return distribuirComDetalhes(entrada).plano;
}
