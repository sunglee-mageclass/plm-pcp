// Reforma do Direcionamento — T2: modelo de dados das regras (FONTE CANÔNICA do catálogo).
//
// A validação SQL da T1 (`_dir_regras_motivo`, migration 20261224100000) ESPELHA este arquivo: tipos, campos de condição,
// operadores e conectores TÊM de casar. Mexeu aqui, mexe lá (e nos testes de contrato).
//
// Forma gravada em `tenant_config.direcionamento_regras` (lista ORDENADA; a ordem é a prioridade):
//   { tipo, lojas: string[] (uuids de lojas_direcionamento; ausente ≡ []), params: {...} (ausente ≡ {}) }
//   { tipo: "blocos", lojas, quantidade: {tipo, ...}, limites: [{tipo, ...}], condicoes: [{campo, op, ...}] }
// Itens aceitam chaves EXTRAS (ex.: `id`, `pausada`/`ativo`); `pausada: true` ou `ativo: false` = regra desligada (o seed da
// Ave Rara usa isso no Atacado). Sem FK: `lojas` pode apontar loja apagada/recriada — o motor IGNORA em silêncio.
//
// ─── MAPA tipo → chaves de `params` (CONTRATO I1 com a validação SQL da T1) ──────────────────────────────────────────────
// O SQL valida `params` por REGEX DE NOME de chave: `pct|perc|percent|percentual|porcentagem` = 0..100; demais números =
// 0..9999 (0..99999 nos tipos de LIMITE, em `condicao` e nas listas `limites`/`condicoes` do composto); as chaves
// `min|max|minimo|maximo|teto|qtd|margem` (+ as percentuais) só aceitam número ou null. As chaves abaixo foram escolhidas para
// cair nessas faixas — a T1 pode endurecer a validação POR TIPO usando exatamente este mapa:
//
//   tipo       params                                                  faixa SQL (cap)
//   minimo     { min }            peças reservadas por cor (loja principal) 0..9999
//   proporcao  { qtd }            nº de grades inteiras (tudo-ou-nada)      0..9999
//   umportam   { qtd, soSeTodas } peças por tamanho p/ cada loja do grupo   0..9999 (soSeTodas = boolean, default true)
//   cresce     { teto }           teto de peças por cor (ausente = sem teto) 0..9999
//   percent    { percent }        % do recebido (p/ UMA loja)               0..100
//   espelhar   { ref }            uuid da loja espelhada (string)            —  (SQL não valida uuid em params; o motor ignora órfão)
//   grademin   { qtd }            nº mínimo de grades p/ mandar             0..9999
//   percent_lojas  REPARTE o que sobrou, TAMANHO A TAMANHO, entre VÁRIAS lojas por pesos % (Task 7, decisão do dono 08/dez).
//              { modo: 'simples',    pesos: [{ loja, percent }] }          percent 0..100 (um % por loja, vale p/ todo tamanho)
//              { modo: 'detalhado',  pesos: [{ loja, porTamanho: {tam: percent} }] }   percent 0..100 por tamanho (matriz loja×tam)
//              `loja` = uuid de lojas_direcionamento. Os pesos são RELATIVOS (÷ Σ dos que valem naquele tamanho; a UI pede Σ=100).
//              Arredondamento = MAIOR RESTO (splitMaiorResto); empate de fração → a loja que vem PRIMEIRO em `lojas` da regra
//              (a normalização completa `lojas` com as lojas de `pesos`, na ordem: lojas da regra, depois as de pesos).
//              Faixa SQL: `percent` 0..100 (chave percentual); `porTamanho` é validado 0..100 pelo helper SQL próprio
//              (_dir_percent_lojas_motivo) — as chaves de tamanho (P, M, 38…) não caem na regex de nome, então o cap genérico (9999) não serve.
//   maxtotal   { teto }           teto de peças por cor                     0..99999
//   maxtam     { teto }           teto de peças por tamanho                 0..99999
//   maxmais    { ref, margem }    nunca passar da loja `ref` + margem       0..99999 (ref = uuid string)
//   minenviar  { min }            mínimo de peças por cor para enviar       0..99999
//   condicao   { condicoes: [Condicao] } ou o próprio params = 1 Condicao   0..99999
//   substtam   { trocas: [[de, para], ...] } posições 0-based em `tamanhos`  0..9999
//   arredonda  { multiplo, modo }  múltiplo (inteiro ≥1) e 'baixo'|'cima'|'perto' 0..9999
//   central    {}
//   blocos     { quantidade: {tipo: <um de quantidade>, ...params}, limites: [{tipo: <um de limite>, ...params}],
//                condicoes: [Condicao] }   (params inline no objeto; `params` aninhado também é aceito)
//   Condicao   { campo, op, valor, valor2?, tamanho?, margem?, conect? }
//              valor/valor2/tamanho/margem numéricos ≥ 0; valor de campo textual = string; valor de campo BOOLEANO
//              (`eh_repeticao`) = true|false com op '=' (qualquer outro valor/operador derruba a regra; o SQL recusa igual).
//
// Nenhum valor legítimo precisa passar de 100 numa chave percentual (`percent`, em `percent` e dentro de `pesos` de `percent_lojas`).
//
// ─── Regras do desenho (pontos assumidos — validam na prévia 5190) ──────────────────────────────────────────────────────
// • Quantidade (minimo, proporcao, umportam, cresce, percent, espelhar, grademin) ALOCAM peças para as `lojas` da regra.
// • Limites (maxtotal, maxtam, maxmais, minenviar), condicao e ajustes (substtam, arredonda, central) NÃO alocam: modificam a
//   regra de quantidade ANTERIOR que cobre as mesmas lojas (a mais recente cujo `lojas` cruza o da modificadora; `lojas` vazio =
//   a imediatamente anterior). Modificadora ANTES de qualquer quantidade vale para TODAS (global). `blocos` = o mesmo grupo
//   escrito de uma vez.
// • Tudo é por COR (variante): tetos, mínimos e "grade" são contados por variante.

export const TIPOS_QUANTIDADE = [
  "minimo",
  "proporcao",
  "umportam",
  "cresce",
  "percent",
  "espelhar",
  "grademin",
  "percent_lojas",
] as const;
export const TIPOS_LIMITE = ["maxtotal", "maxtam", "maxmais", "minenviar"] as const;
export const TIPOS_AJUSTE = ["substtam", "arredonda", "central"] as const;
export const TIPOS_REGRA = [
  ...TIPOS_QUANTIDADE,
  ...TIPOS_LIMITE,
  "condicao",
  ...TIPOS_AJUSTE,
  "blocos",
] as const;

export const CAMPOS_CONDICAO = [
  "total",
  "sobra",
  "peca_tamanho",
  "num_cores",
  "categoria",
  "linha",
  "colecao",
  "tipo_produto",
  "faixa_preco",
  "eh_repeticao",
] as const;
export const OPERADORES = [">", ">=", "<", "<=", "=", "entre"] as const;
export const CONECTORES = ["E", "OU"] as const;
export const MODOS_ARREDONDAR = ["baixo", "cima", "perto"] as const;

export type TipoQuantidade = (typeof TIPOS_QUANTIDADE)[number];
export type TipoLimite = (typeof TIPOS_LIMITE)[number];
export type TipoAjuste = (typeof TIPOS_AJUSTE)[number];
export type TipoRegra = (typeof TIPOS_REGRA)[number];
export type CampoCondicao = (typeof CAMPOS_CONDICAO)[number];
export type Operador = (typeof OPERADORES)[number];
export type Conector = (typeof CONECTORES)[number];
export type ModoArredondar = (typeof MODOS_ARREDONDAR)[number];

/** Campos de condição cujo valor é TEXTO (comparam com `=`, sem acento/caixa); os demais são numéricos. */
export const CAMPOS_TEXTO: readonly CampoCondicao[] = [
  "categoria",
  "linha",
  "colecao",
  "tipo_produto",
];

/** Campos de condição cujo valor é BOOLEANO (sim/não): só `=` com `true`/`false`. `eh_repeticao` = o produto é repetição
 *  (versão > 1 — `modelos.versao`, a mesma coluna "Versão" do Exportar). Decisão do dono 08/dez. */
export const CAMPOS_BOOLEANO: readonly CampoCondicao[] = ["eh_repeticao"];

export type Condicao = {
  campo: CampoCondicao;
  op: Operador;
  valor: number | string | boolean;
  valor2?: number;
  /** posição 0-based em `tamanhos` (campo `peca_tamanho`). */
  tamanho?: number;
  /** tolerância (só `=` e `entre`). */
  margem?: number;
  /** liga ESTA condição ao resultado das anteriores (esquerda → direita, sem precedência). Ausente = E. */
  conect?: Conector;
};

/** `percent_lojas` modo simples: um % por loja (vale para TODO tamanho). */
export type PesoSimples = { loja: string; percent: number };
/** `percent_lojas` modo detalhado: matriz loja×tamanho. Tamanho ausente = 0% para essa loja. */
export type PesoDetalhado = { loja: string; porTamanho: Record<string, number> };
export type ParamsPercentLojas =
  | { modo: "simples"; pesos: PesoSimples[] }
  | { modo: "detalhado"; pesos: PesoDetalhado[] };
export const MODOS_PERCENT_LOJAS = ["simples", "detalhado"] as const;

export interface ParamsPorTipo {
  minimo: { min?: number };
  proporcao: { qtd?: number };
  umportam: { qtd?: number; soSeTodas?: boolean };
  cresce: { teto?: number };
  percent: { percent?: number };
  espelhar: { ref?: string };
  percent_lojas: ParamsPercentLojas;
  grademin: { qtd?: number };
  maxtotal: { teto?: number };
  maxtam: { teto?: number };
  maxmais: { ref?: string; margem?: number };
  minenviar: { min?: number };
  condicao: { condicoes: Condicao[] };
  substtam: { trocas: Array<[number, number]> };
  arredonda: { multiplo?: number; modo?: ModoArredondar };
  central: Record<string, never>;
}
export type TipoSimples = keyof ParamsPorTipo;

type Comum = { lojas: string[]; pausada?: boolean };
export type RegraSimples<T extends TipoSimples = TipoSimples> = {
  [K in T]: Comum & { tipo: K; params: ParamsPorTipo[K] };
}[T];
export type RegraQuantidade = RegraSimples<TipoQuantidade>;
export type RegraLimite = RegraSimples<TipoLimite>;
export type RegraAjuste = RegraSimples<TipoAjuste>;
export type RegraCondicao = RegraSimples<"condicao">;
export type RegraBlocos = Comum & {
  tipo: "blocos";
  quantidade: RegraQuantidade;
  limites: RegraLimite[];
  condicoes: Condicao[];
};
/** Regra NORMALIZADA (o que o motor consome). O jsonb cru passa por `normalizarRegra`. */
export type Regra = RegraSimples | RegraBlocos;

/** Parâmetros da LEITURA da proporção (parte A) — `tenant_config.direcionamento_leitura`. */
export type ParamsLeitura = { margem: number; limiar: number; opcao4x: boolean };
export const LEITURA_PADRAO: ParamsLeitura = { margem: 3, limiar: 0.08, opcao4x: true };

// ─── normalização defensiva (todo LEITOR re-filtra: a coluna é gravável crua pela API) ──────────────────────────────────────

type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
const txt = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
const idLoja = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim().toLowerCase() : undefined;
const dentro = <T extends string>(lista: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (lista as readonly string[]).includes(v);

export function normalizarLeitura(raw: unknown): ParamsLeitura {
  const o = ehObj(raw) ? raw : {};
  const margem =
    typeof o.margem === "number" && Number.isFinite(o.margem)
      ? Math.min(50, Math.max(0, Math.round(o.margem)))
      : LEITURA_PADRAO.margem;
  const limiar =
    typeof o.limiar === "number" && Number.isFinite(o.limiar)
      ? Math.min(1, Math.max(0, o.limiar))
      : LEITURA_PADRAO.limiar;
  const opcao4x = typeof o.opcao4x === "boolean" ? o.opcao4x : LEITURA_PADRAO.opcao4x;
  return { margem, limiar, opcao4x };
}

export function normalizarCondicao(raw: unknown): Condicao | null {
  if (!ehObj(raw)) return null;
  if (!dentro(CAMPOS_CONDICAO, raw.campo) || !dentro(OPERADORES, raw.op)) return null;
  let conect: Conector | undefined;
  if (raw.conect !== undefined && raw.conect !== null) {
    if (!dentro(CONECTORES, raw.conect)) return null;
    conect = raw.conect;
  }
  const texto = CAMPOS_TEXTO.includes(raw.campo);
  const booleano = CAMPOS_BOOLEANO.includes(raw.campo);
  // Campo booleano (eh_repeticao): só `=` com true/false — texto "sim", número ou ausente derruba a regra (fail-closed, igual ao SQL).
  if (booleano && (raw.op !== "=" || typeof raw.valor !== "boolean")) return null;
  const valor = booleano
    ? (raw.valor as boolean)
    : texto
      ? typeof raw.valor === "number"
        ? String(raw.valor)
        : txt(raw.valor)
      : num(raw.valor);
  if (valor === undefined) return null;
  const c: Condicao = { campo: raw.campo, op: raw.op, valor };
  if (raw.op === "entre") {
    const v2 = num(raw.valor2);
    if (v2 === undefined || texto || booleano) return null;
    c.valor2 = v2;
  }
  if (raw.campo === "peca_tamanho") {
    const t = num(raw.tamanho);
    if (t === undefined) return null;
    c.tamanho = Math.floor(t);
  }
  const m = num(raw.margem);
  if (m !== undefined) c.margem = m;
  if (conect) c.conect = conect;
  return c;
}

function listaCondicoes(raw: unknown): Condicao[] | null {
  if (!Array.isArray(raw)) return null;
  const out: Condicao[] = [];
  for (const it of raw) {
    const c = normalizarCondicao(it);
    if (!c) return null; // condição inválida derruba a REGRA inteira (fail-closed)
    out.push(c);
  }
  return out;
}

/** Fail-closed: modo desconhecido, lista vazia ou qualquer item malformado derruba a REGRA (valor negativo ou não numérico). Loja repetida: vale a 1ª. */
function parsePercentLojas(p: Obj): ParamsPercentLojas | null {
  if (!dentro(MODOS_PERCENT_LOJAS, p.modo) || !Array.isArray(p.pesos) || p.pesos.length === 0)
    return null;
  const vistas = new Set<string>();
  const pct = (v: unknown): number | undefined => {
    const n = num(v);
    return n === undefined ? undefined : Math.min(100, n);
  };
  if (p.modo === "simples") {
    const pesos: PesoSimples[] = [];
    for (const it of p.pesos) {
      if (!ehObj(it)) return null;
      const loja = idLoja(it.loja);
      const percent = pct(it.percent);
      if (!loja || percent === undefined) return null;
      if (vistas.has(loja)) continue;
      vistas.add(loja);
      pesos.push({ loja, percent });
    }
    return { modo: "simples", pesos };
  }
  const pesos: PesoDetalhado[] = [];
  for (const it of p.pesos) {
    if (!ehObj(it) || !ehObj(it.porTamanho)) return null;
    const loja = idLoja(it.loja);
    if (!loja) return null;
    const porTamanho: Record<string, number> = {};
    for (const [tam, v] of Object.entries(it.porTamanho)) {
      const chave = tam.trim();
      const percent = pct(v);
      if (chave === "" || percent === undefined) return null;
      porTamanho[chave] = percent;
    }
    if (vistas.has(loja)) continue;
    vistas.add(loja);
    pesos.push({ loja, porTamanho });
  }
  return { modo: "detalhado", pesos };
}

/** Lojas citadas em `pesos` (na ordem em que aparecem). */
export function lojasDosPesos(p: ParamsPercentLojas): string[] {
  return p.pesos.map((x) => x.loja);
}

function parseParams(tipo: TipoSimples, p: Obj): ParamsPorTipo[TipoSimples] | null {
  switch (tipo) {
    case "minimo":
      return { min: num(p.min) };
    case "proporcao":
    case "grademin":
      return { qtd: num(p.qtd) };
    case "umportam":
      return {
        qtd: num(p.qtd),
        soSeTodas: typeof p.soSeTodas === "boolean" ? p.soSeTodas : undefined,
      };
    case "cresce":
    case "maxtotal":
    case "maxtam":
      return { teto: num(p.teto) };
    case "percent": {
      const v = num(p.percent);
      return { percent: v === undefined ? undefined : Math.min(100, v) };
    }
    case "espelhar":
      return { ref: idLoja(p.ref) };
    case "percent_lojas":
      return parsePercentLojas(p);
    case "maxmais":
      return { ref: idLoja(p.ref), margem: num(p.margem) };
    case "minenviar":
      return { min: num(p.min) };
    case "condicao": {
      const lista = Array.isArray(p.condicoes)
        ? listaCondicoes(p.condicoes)
        : (() => {
            const c = normalizarCondicao(p);
            return c ? [c] : null;
          })();
      return lista && lista.length > 0 ? { condicoes: lista } : null;
    }
    case "substtam": {
      const trocas: Array<[number, number]> = [];
      if (Array.isArray(p.trocas)) {
        for (const par of p.trocas) {
          if (!Array.isArray(par) || par.length < 2) continue;
          const de = num(par[0]);
          const para = num(par[1]);
          if (de === undefined || para === undefined) continue;
          trocas.push([Math.floor(de), Math.floor(para)]);
        }
      }
      return { trocas };
    }
    case "arredonda":
      return {
        multiplo: num(p.multiplo),
        modo: dentro(MODOS_ARREDONDAR, p.modo) ? p.modo : undefined,
      };
    case "central":
      return {};
  }
}

/** `percent_lojas`: `lojas` da regra = as lojas declaradas (a ORDEM delas é a prioridade) + as de `pesos` que faltarem, na ordem dos pesos. */
function uneLojas(lojas: string[], extras: string[]): void {
  for (const l of extras) if (!lojas.includes(l)) lojas.push(l);
}

function simples(
  tipo: TipoSimples,
  fonte: Obj,
  lojas: string[],
  pausada: boolean | undefined,
): RegraSimples | null {
  const bruto = ehObj(fonte.params) ? fonte.params : {};
  const params = parseParams(tipo, bruto);
  if (params === null) return null;
  if (tipo === "percent_lojas") uneLojas(lojas, lojasDosPesos(params as ParamsPercentLojas));
  const r = { tipo, lojas, params } as RegraSimples;
  if (pausada) r.pausada = true;
  return r;
}

/** Normaliza UMA regra crua. Devolve `null` quando inválida (tipo desconhecido, forma errada, condição fora do catálogo…). Nunca lança. */
export function normalizarRegra(raw: unknown): Regra | null {
  try {
    if (!ehObj(raw)) return null;
    const tipo = raw.tipo;
    if (!dentro(TIPOS_REGRA, tipo)) return null;
    const lojas: string[] = [];
    if (Array.isArray(raw.lojas))
      for (const l of raw.lojas) {
        const id = idLoja(l);
        if (id && !lojas.includes(id)) lojas.push(id);
      }
    const pausada = raw.pausada === true || raw.ativo === false ? true : undefined;

    if (tipo === "blocos") {
      const q = raw.quantidade;
      if (!ehObj(q) || !dentro(TIPOS_QUANTIDADE, q.tipo)) return null;
      const quantidade = simples(
        q.tipo,
        { params: { ...q, ...(ehObj(q.params) ? q.params : {}) } },
        [],
        undefined,
      ) as RegraQuantidade | null;
      if (!quantidade) return null;
      if (quantidade.tipo === "percent_lojas") uneLojas(lojas, lojasDosPesos(quantidade.params));
      const limites: RegraLimite[] = [];
      if (raw.limites !== undefined) {
        if (!Array.isArray(raw.limites)) return null;
        for (const l of raw.limites) {
          if (!ehObj(l) || !dentro(TIPOS_LIMITE, l.tipo)) return null;
          const lim = simples(
            l.tipo,
            { params: { ...l, ...(ehObj(l.params) ? l.params : {}) } },
            [],
            undefined,
          ) as RegraLimite | null;
          if (!lim) return null;
          limites.push(lim);
        }
      }
      let condicoes: Condicao[] = [];
      if (raw.condicoes !== undefined) {
        const lc = listaCondicoes(raw.condicoes);
        if (!lc) return null;
        condicoes = lc;
      }
      const r: RegraBlocos = { tipo: "blocos", lojas, quantidade, limites, condicoes };
      if (pausada) r.pausada = true;
      return r;
    }
    return simples(tipo, raw, lojas, pausada);
  } catch {
    return null;
  }
}

/** Normaliza a lista crua descartando o que for inválido (nunca lança). */
export function normalizarRegras(raw: unknown): Regra[] {
  if (!Array.isArray(raw)) return [];
  const out: Regra[] = [];
  for (const it of raw) {
    const r = normalizarRegra(it);
    if (r) out.push(r);
  }
  return out;
}

export const ehTipoQuantidade = (t: string): t is TipoQuantidade =>
  (TIPOS_QUANTIDADE as readonly string[]).includes(t);
export const ehTipoLimite = (t: string): t is TipoLimite =>
  (TIPOS_LIMITE as readonly string[]).includes(t);
export const ehTipoAjuste = (t: string): t is TipoAjuste =>
  (TIPOS_AJUSTE as readonly string[]).includes(t);
