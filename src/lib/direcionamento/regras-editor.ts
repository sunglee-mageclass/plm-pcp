// Reforma do Direcionamento — T5: LÓGICA PURA do drawer de configuração das regras (zero React, zero Supabase).
//
// O drawer (`src/components/direcionamento/RegrasDrawer.tsx`) só desenha; tudo que precisa ser testado e NÃO pode derivar mora aqui:
//   • o catálogo AGRUPADO da tela (Quantidade / Limites / Condição / Ajustes) — deriva de `tipos.ts` (a fonte canônica; o SQL da T1
//     espelha o mesmo arquivo). Os `Record<…>` abaixo são tipados pelas uniões de `tipos.ts`: tipo ou campo novo lá = erro de
//     compilação aqui, nunca um buraco silencioso;
//   • a natureza de cada campo de condição (texto / booleano / número) — DERIVADA de `CAMPOS_TEXTO` / `CAMPOS_BOOLEANO`;
//   • a FRASE gerada da composição ("como fica"), determinística;
//   • a validação do cliente (loja obrigatória, referência, Σ=100% do percent_lojas detalhado);
//   • a SERIALIZAÇÃO exata que o servidor valida (`_dir_regras_motivo`): blocos com quantidade/limites INLINE, loja órfã retirada,
//     chaves de tamanho canônicas, eh_repeticao booleano;
//   • a montagem de `{mudancas, base}` para `salvar_config_loja` (CAS por coluna — base = valor CRU do servidor).

import { igual } from "@/lib/colab/merge";
import { serializarColuna } from "@/lib/config-loja-colab";
import { chaveTamanho } from "./motor";
import {
  CAMPOS_BOOLEANO,
  CAMPOS_CONDICAO,
  CAMPOS_TEXTO,
  OPERADORES,
  TIPOS_AJUSTE,
  TIPOS_LIMITE,
  TIPOS_QUANTIDADE,
  normalizarCondicao,
  normalizarLeitura,
  normalizarRegra,
  type CampoCondicao,
  type Condicao,
  type Conector,
  type ModoArredondar,
  type Operador,
  type ParamsLeitura,
  type ParamsPercentLojas,
  type ParamsPorTipo,
  type PesoDetalhado,
  type Regra,
  type RegraBlocos,
  type RegraLimite,
  type RegraQuantidade,
  type RegraSimples,
  type TipoSimples,
} from "./tipos";

// ─── catálogo da tela ────────────────────────────────────────────────────────────────────────────────────────────────────────

export type GrupoCatalogo = "quantidade" | "limites" | "condicao" | "ajustes";

export const GRUPOS_CATALOGO: ReadonlyArray<{
  id: GrupoCatalogo;
  rotulo: string;
  descricao: string;
  tipos: readonly TipoSimples[];
}> = [
  {
    id: "quantidade",
    rotulo: "Quantidade",
    descricao: "Quem recebe peças e quantas.",
    tipos: TIPOS_QUANTIDADE,
  },
  {
    id: "limites",
    rotulo: "Limites",
    descricao: "Seguram a regra de quantidade anterior.",
    tipos: TIPOS_LIMITE,
  },
  { id: "condicao", rotulo: "Condição", descricao: "Só vale quando…", tipos: ["condicao"] },
  {
    id: "ajustes",
    rotulo: "Ajustes de tamanho",
    descricao: "Acertam tamanhos antes de repartir.",
    tipos: TIPOS_AJUSTE,
  },
];

export const TIPO_META: Record<
  TipoSimples,
  { rotulo: string; descricao: string; exigeLojas: boolean }
> = {
  minimo: {
    rotulo: "Loja principal (mínimo + resto)",
    descricao: "Guarda um mínimo de peças por cor e fica com a sobra final.",
    exigeLojas: true,
  },
  proporcao: {
    rotulo: "Grade cheia ou nada",
    descricao: "Recebe grades inteiras na proporção; se não fechar, não recebe nada.",
    exigeLojas: true,
  },
  umportam: {
    rotulo: "Peça por tamanho para o grupo",
    descricao: "Cada loja do grupo recebe N peças de cada tamanho que veio.",
    exigeLojas: true,
  },
  cresce: {
    rotulo: "Encher com grades inteiras",
    descricao: "Pega grades inteiras da sobra, até um teto (nunca grade quebrada).",
    exigeLojas: true,
  },
  percent: {
    rotulo: "% do recebido",
    descricao: "Uma porcentagem do que foi recebido da cor.",
    exigeLojas: true,
  },
  espelhar: {
    rotulo: "Espelhar outra loja",
    descricao: "Recebe o mesmo que outra loja.",
    exigeLojas: true,
  },
  grademin: {
    rotulo: "Só manda se formar grade completa",
    descricao: "Manda toda a sobra, mas só se formar o mínimo de grades completas.",
    exigeLojas: true,
  },
  percent_lojas: {
    rotulo: "Repartir por % entre lojas",
    descricao: "Reparte a sobra entre várias lojas por pesos (um % por loja ou por tamanho).",
    exigeLojas: false,
  },
  maxtotal: { rotulo: "Teto total", descricao: "No máximo N peças por cor.", exigeLojas: false },
  maxtam: {
    rotulo: "Teto por tamanho",
    descricao: "No máximo N peças por tamanho.",
    exigeLojas: false,
  },
  maxmais: {
    rotulo: "Nunca passar de outra loja",
    descricao: "Não passa do que outra loja recebe (+ uma margem).",
    exigeLojas: false,
  },
  minenviar: {
    rotulo: "Mínimo para enviar",
    descricao: "Só envia se chegar a N peças por cor.",
    exigeLojas: false,
  },
  condicao: {
    rotulo: "Só quando…",
    descricao: "A regra de quantidade anterior só vale se a condição for verdadeira.",
    exigeLojas: false,
  },
  substtam: {
    rotulo: "Completar tamanho faltante",
    descricao: "Troca um tamanho que falta por outro, em cadeia.",
    exigeLojas: false,
  },
  arredonda: {
    rotulo: "Arredondamento",
    descricao: "Arredonda as quantidades para múltiplos.",
    exigeLojas: false,
  },
  central: {
    rotulo: "Priorizar tamanho central",
    descricao: "Os tamanhos do meio da grade têm preferência.",
    exigeLojas: false,
  },
};

export type NaturezaCampo = "numero" | "texto" | "booleano";
export type GrupoCampo = "grade" | "produto" | "preco";

export const CAMPO_META: Record<
  CampoCondicao,
  { rotulo: string; grupo: GrupoCampo; natureza: NaturezaCampo }
> = (() => {
  const base: Record<CampoCondicao, { rotulo: string; grupo: GrupoCampo }> = {
    total: { rotulo: "Total recebido (da cor)", grupo: "grade" },
    sobra: { rotulo: "Sobra (da cor)", grupo: "grade" },
    peca_tamanho: { rotulo: "Peças num tamanho", grupo: "grade" },
    num_cores: { rotulo: "Número de cores", grupo: "produto" },
    categoria: { rotulo: "Categoria", grupo: "produto" },
    linha: { rotulo: "Linha", grupo: "produto" },
    colecao: { rotulo: "Coleção", grupo: "produto" },
    tipo_produto: { rotulo: "Tipo do produto", grupo: "produto" },
    eh_repeticao: { rotulo: "É repetição?", grupo: "produto" },
    faixa_preco: { rotulo: "Faixa de preço", grupo: "preco" },
  };
  const out = {} as Record<
    CampoCondicao,
    { rotulo: string; grupo: GrupoCampo; natureza: NaturezaCampo }
  >;
  for (const c of CAMPOS_CONDICAO) {
    out[c] = {
      ...base[c],
      natureza: CAMPOS_BOOLEANO.includes(c)
        ? "booleano"
        : CAMPOS_TEXTO.includes(c)
          ? "texto"
          : "numero",
    };
  }
  return out;
})();

export const GRUPOS_CAMPOS: ReadonlyArray<{
  id: GrupoCampo;
  rotulo: string;
  campos: readonly CampoCondicao[];
}> = [
  {
    id: "grade",
    rotulo: "Da grade recebida",
    campos: CAMPOS_CONDICAO.filter((c) => CAMPO_META[c].grupo === "grade"),
  },
  {
    id: "produto",
    rotulo: "Do produto",
    campos: CAMPOS_CONDICAO.filter((c) => CAMPO_META[c].grupo === "produto"),
  },
  {
    id: "preco",
    rotulo: "Do preço",
    campos: CAMPOS_CONDICAO.filter((c) => CAMPO_META[c].grupo === "preco"),
  },
];

/** Valores do campo `tipo_produto` (os mesmos de `tipoProdutoDaOrigem`, detalhe.ts). */
export const TIPOS_PRODUTO = [
  { id: "interno", rotulo: "Interno" },
  { id: "revenda", rotulo: "Revenda" },
  { id: "importado", rotulo: "Importado" },
] as const;

export const OP_ROTULO: Record<Operador, string> = {
  ">": "maior que",
  ">=": "pelo menos",
  "<": "menor que",
  "<=": "no máximo",
  "=": "igual a",
  entre: "entre",
};
export const MODO_ARREDONDAR_ROTULO: Record<ModoArredondar, string> = {
  baixo: "para baixo",
  cima: "para cima",
  perto: "para o mais próximo",
};

/** Operadores que o campo aceita: texto e sim/não só `=` (o motor só compara `=` nesses; qualquer outro nunca bate). */
export function operadoresDoCampo(campo: CampoCondicao): readonly Operador[] {
  return CAMPO_META[campo].natureza === "numero" ? OPERADORES : ["="];
}

/** Margem (±) só faz sentido em campo numérico com `=` ou `entre`. */
export const margemAplica = (c: Condicao): boolean =>
  CAMPO_META[c.campo].natureza === "numero" && (c.op === "=" || c.op === "entre");

// ─── condição ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const condicaoNova = (): Condicao => ({ campo: "total", op: ">=", valor: 1 });

/** Troca o CAMPO de uma condição reajustando operador/valor à natureza do novo campo (sem sobras do campo anterior). */
export function trocarCampoCondicao(c: Condicao, campo: CampoCondicao): Condicao {
  const antes = CAMPO_META[c.campo].natureza;
  const nat = CAMPO_META[campo].natureza;
  let out: Condicao;
  if (nat === "booleano") out = { campo, op: "=", valor: true };
  else if (nat === "texto")
    out = { campo, op: "=", valor: campo === "tipo_produto" ? "interno" : "" };
  else if (antes === "numero") {
    out = { campo, op: c.op, valor: typeof c.valor === "number" ? c.valor : 0 };
    if (c.op === "entre" && c.valor2 !== undefined) out.valor2 = c.valor2;
    if (c.margem !== undefined && (c.op === "=" || c.op === "entre")) out.margem = c.margem;
  } else out = { campo, op: ">=", valor: 0 };
  if (campo === "peca_tamanho")
    out.tamanho = antes === "numero" && c.campo === "peca_tamanho" ? (c.tamanho ?? 0) : 0;
  if (c.conect) out.conect = c.conect;
  return out;
}

/** Condição como vai para o banco: só as chaves que valem, booleano de verdade, texto aparado. */
export function serializarCondicao(c: Condicao, primeira = false): Record<string, unknown> {
  const nat = CAMPO_META[c.campo].natureza;
  const o: Record<string, unknown> = { campo: c.campo, op: nat === "numero" ? c.op : "=" };
  o.valor =
    nat === "booleano"
      ? c.valor === true
      : nat === "texto"
        ? String(c.valor ?? "").trim()
        : c.valor;
  if (nat === "numero") {
    if (c.op === "entre" && c.valor2 !== undefined) o.valor2 = c.valor2;
    if (c.campo === "peca_tamanho") o.tamanho = c.tamanho ?? 0;
    if ((c.op === "=" || c.op === "entre") && c.margem !== undefined) o.margem = c.margem;
  }
  if (!primeira && c.conect) o.conect = c.conect;
  return o;
}

export const condicaoCompleta = (c: Condicao): boolean =>
  normalizarCondicao(serializarCondicao(c)) !== null;

/** Troca o OPERADOR: "entre" nasce com o 2º valor preenchido (= o 1º); os outros descartam `valor2` e a margem que não se aplica. */
export function trocarOperador(c: Condicao, op: Operador): Condicao {
  const out: Condicao = { ...c, op };
  if (op === "entre") out.valor2 = c.valor2 ?? (typeof c.valor === "number" ? c.valor : 0);
  else delete out.valor2;
  if (op !== "=" && op !== "entre") delete out.margem;
  return out;
}

/** Motivo de uma condição não poder ser salva (null = ok): incompleta, ou "entre" com os valores em ordem invertida (o motor nunca casa). */
export function erroCondicao(c: Condicao): string | null {
  if (!condicaoCompleta(c)) return "Complete a condição (há um valor em branco).";
  if (
    c.op === "entre" &&
    typeof c.valor === "number" &&
    c.valor2 !== undefined &&
    c.valor > c.valor2
  )
    return 'Condição "entre": o primeiro valor tem de ser menor ou igual ao segundo.';
  return null;
}

// ─── frase gerada ("como fica") ──────────────────────────────────────────────────────────────────────────────────────────────

export type CtxFrase = { nomeLoja: (id: string) => string; tamanhos: readonly string[] };

const fmt = (n: unknown): string =>
  typeof n === "number" && Number.isFinite(n)
    ? String(Math.round(n * 100) / 100).replace(".", ",")
    : "?";
const pecas = (n: unknown) => `${fmt(n)} ${n === 1 ? "peça" : "peças"}`;
const grades = (n: unknown) => `${fmt(n)} ${n === 1 ? "grade" : "grades"}`;
const listaPt = (xs: string[]): string =>
  xs.length <= 1 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;

const SUJEITO: Record<CampoCondicao, string> = {
  total: "o total recebido da cor",
  sobra: "a sobra da cor",
  peca_tamanho: "as peças do tamanho",
  num_cores: "o número de cores",
  categoria: "a categoria",
  linha: "a linha",
  colecao: "a coleção",
  tipo_produto: "o tipo do produto",
  faixa_preco: "o preço do produto",
  eh_repeticao: "o produto",
};

/** Uma condição em frase: "o total recebido da cor for pelo menos 24". */
export function fraseCondicao(c: Condicao, _tamanhos: readonly string[] = []): string {
  if (c.campo === "eh_repeticao")
    return c.valor === false ? "o produto não for repetição" : "o produto for repetição";
  let suj = SUJEITO[c.campo];
  if (c.campo === "peca_tamanho") {
    const i = c.tamanho ?? 0;
    // Posição na GRADE DO PRODUTO (só os tamanhos que ele tem) — NÃO o nome do cadastro, que enganaria em grade parcial.
    suj = `as peças do ${i + 1}º tamanho da grade do produto`;
  }
  if (CAMPO_META[c.campo].natureza === "texto") {
    const nome =
      c.campo === "tipo_produto"
        ? (TIPOS_PRODUTO.find((t) => t.id === c.valor)?.rotulo ?? String(c.valor))
        : String(c.valor ?? "");
    return `${suj} for "${nome}"`;
  }
  const m = c.margem ? ` (folga de ±${fmt(c.margem)})` : "";
  switch (c.op) {
    case ">":
      return `${suj} for maior que ${fmt(c.valor)}`;
    case ">=":
      return `${suj} for pelo menos ${fmt(c.valor)}`;
    case "<":
      return `${suj} for menor que ${fmt(c.valor)}`;
    case "<=":
      return `${suj} for no máximo ${fmt(c.valor)}`;
    case "=":
      return `${suj} for igual a ${fmt(c.valor)}${m}`;
    case "entre":
      return `${suj} estiver entre ${fmt(c.valor)} e ${fmt(c.valor2)}${m}`;
  }
}

/** A lista de condições em frase, ligada pelos conectores (esquerda → direita, sem precedência — igual ao motor). */
export function fraseCondicoes(cs: readonly Condicao[], tamanhos: readonly string[] = []): string {
  return cs
    .map((c, i) => (i === 0 ? "" : c.conect === "OU" ? " ou " : " e ") + fraseCondicao(c, tamanhos))
    .join("");
}

function fraseQuantidade(r: RegraQuantidade, lojas: string[], f: CtxFrase): string {
  const nomes = listaPt(lojas.map(f.nomeLoja));
  const quem = nomes || "(escolha as lojas)";
  const p = r.params as Record<string, any>;
  switch (r.tipo) {
    case "minimo":
      return `${quem} guarda ${pecas(p.min)} por cor (o resto segue para as próximas regras)`;
    case "proporcao":
      return `${quem} recebe ${grades(p.qtd)} inteira${p.qtd === 1 ? "" : "s"} de cada cor — ou nada, se a grade não fechar`;
    case "umportam":
      return `${quem}: ${pecas(p.qtd)} de cada tamanho para cada loja${p.soSeTodas === false ? "" : ", só se todas puderem receber"}`;
    case "cresce":
      return `${quem} recebe grades inteiras da sobra${p.teto !== undefined ? `, até ${pecas(p.teto)} por cor` : ""}`;
    case "percent":
      return `${quem} recebe ${fmt(p.percent)}% do recebido`;
    case "espelhar":
      return `${quem} espelha ${p.ref ? f.nomeLoja(p.ref) : "(escolha a loja)"}`;
    case "grademin":
      return `${quem} recebe toda a sobra, mas só se formar ${grades(p.qtd)} completa${p.qtd === 1 ? "" : "s"}`;
    case "percent_lojas": {
      const pp = r.params as ParamsPercentLojas;
      if (pp.pesos.length === 0) return "Reparte a sobra entre várias lojas (adicione as lojas)";
      if (pp.modo === "simples")
        return `Reparte a sobra entre ${listaPt(pp.pesos.map((x) => `${f.nomeLoja(x.loja)} ${fmt("percent" in x ? x.percent : 0)}%`))}`;
      return `Reparte a sobra tamanho a tamanho entre ${listaPt(pp.pesos.map((x) => f.nomeLoja(x.loja)))} (% por tamanho)`;
    }
  }
}

function fraseLimite(r: RegraLimite, f: CtxFrase): string {
  const p = r.params as Record<string, any>;
  switch (r.tipo) {
    case "maxtotal":
      return `no máximo ${pecas(p.teto)} por cor`;
    case "maxtam":
      return `no máximo ${pecas(p.teto)} por tamanho`;
    case "maxmais":
      return `nunca mais do que ${p.ref ? f.nomeLoja(p.ref) : "(escolha a loja)"}${p.margem ? ` + ${pecas(p.margem)}` : ""}`;
    case "minenviar":
      return `só envia se chegar a ${pecas(p.min)} por cor`;
  }
}

function fraseAjuste(tipo: "substtam" | "arredonda" | "central", params: any, f: CtxFrase): string {
  switch (tipo) {
    case "substtam": {
      const trocas = (params.trocas ?? []) as Array<[number, number]>;
      const nome = (i: number) => `${i + 1}º`; // posição na grade do produto, nunca o nome do cadastro
      return trocas.length === 0
        ? "completa tamanho faltante com outro (sem trocas definidas)"
        : `completa tamanho faltante: ${trocas.map(([d, p]) => `${nome(d)} → ${nome(p)}`).join(", ")}`;
    }
    case "arredonda":
      return `arredonda para múltiplos de ${fmt(params.multiplo)} (${MODO_ARREDONDAR_ROTULO[params.modo as ModoArredondar] ?? "para o mais próximo"})`;
    case "central":
      return "prioriza o tamanho central da grade";
  }
}

const maiuscula = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** A frase da regra INTEIRA — determinística (mesma composição → mesma frase). */
export function fraseRegra(r: Regra, f: CtxFrase): string {
  if (r.tipo === "blocos") {
    const partes = [
      fraseQuantidade(r.quantidade, r.quantidade.tipo === "percent_lojas" ? [] : r.lojas, f),
      ...r.limites.map((l) => fraseLimite(l, f)),
    ];
    const cond =
      r.condicoes.length > 0 ? `, só quando ${fraseCondicoes(r.condicoes, f.tamanhos)}` : "";
    return `${maiuscula(partes.join(", "))}${cond}.`;
  }
  const para = r.lojas.length > 0 ? ` para ${listaPt(r.lojas.map(f.nomeLoja))}` : "";
  if ((TIPOS_QUANTIDADE as readonly string[]).includes(r.tipo))
    return `${maiuscula(fraseQuantidade(r as RegraQuantidade, r.lojas, f))}.`;
  if ((TIPOS_LIMITE as readonly string[]).includes(r.tipo))
    return `Limite${para}: ${fraseLimite(r as RegraLimite, f)}.`;
  if (r.tipo === "condicao")
    return `Só quando ${fraseCondicoes((r.params as ParamsPorTipo["condicao"]).condicoes, f.tamanhos)}${para ? ` (${para.trim()})` : ""}.`;
  return `Ajuste${para}: ${fraseAjuste(r.tipo as "substtam" | "arredonda" | "central", r.params, f)}.`;
}

// ─── construção ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

const PARAMS_PADRAO: { [K in TipoSimples]: () => ParamsPorTipo[K] } = {
  minimo: () => ({ min: 8 }),
  proporcao: () => ({ qtd: 1 }),
  umportam: () => ({ qtd: 1, soSeTodas: true }),
  cresce: () => ({ teto: 16 }),
  percent: () => ({ percent: 50 }),
  espelhar: () => ({}),
  grademin: () => ({ qtd: 1 }),
  percent_lojas: () => ({ modo: "simples", pesos: [] }),
  maxtotal: () => ({ teto: 16 }),
  maxtam: () => ({ teto: 4 }),
  maxmais: () => ({ margem: 0 }),
  minenviar: () => ({ min: 1 }),
  condicao: () => ({ condicoes: [condicaoNova()] }),
  substtam: () => ({ trocas: [] }),
  arredonda: () => ({ multiplo: 2, modo: "perto" }),
  central: () => ({}),
};

export function regraNova(tipo: TipoSimples, lojas: string[] = []): RegraSimples {
  return { tipo, lojas: [...lojas], params: PARAMS_PADRAO[tipo]() } as RegraSimples;
}

export function blocoNovo(): RegraBlocos {
  return {
    tipo: "blocos",
    lojas: [],
    quantidade: regraNova("minimo") as RegraQuantidade,
    limites: [],
    condicoes: [],
  };
}

/** Troca o tipo de uma regra de LIMITE/QUANTIDADE do composto (params voltam ao padrão do tipo novo). */
export const quantidadeNova = (tipo: RegraQuantidade["tipo"]): RegraQuantidade =>
  regraNova(tipo) as RegraQuantidade;
export const limiteNovo = (tipo: RegraLimite["tipo"]): RegraLimite =>
  regraNova(tipo) as RegraLimite;

// ─── percent_lojas: tamanhos canônicos e Σ=100 ───────────────────────────────────────────────────────────────────────────────

/** Colunas da matriz loja×tamanho: os tamanhos do cadastro (ordem dele) + os que só existem no dado, SEM duplicata por trim/caixa. */
export function colunasTamanho(
  tamanhos: readonly string[],
  pesos: readonly PesoDetalhado[],
): string[] {
  const out: string[] = [];
  const vistas = new Set<string>();
  const add = (t: string) => {
    const nome = t.trim();
    const k = chaveTamanho(nome);
    if (nome === "" || vistas.has(k)) return;
    vistas.add(k);
    out.push(nome);
  };
  tamanhos.forEach(add);
  for (const p of pesos) Object.keys(p.porTamanho).forEach(add);
  return out;
}

/** Reescreve `porTamanho` só com as chaves canônicas (a coluna do cadastro); duas grafias do mesmo tamanho viram uma (a ÚLTIMA vence, como no motor). */
export function canonicalizarPesosDetalhados(
  pesos: readonly PesoDetalhado[],
  colunas: readonly string[],
): PesoDetalhado[] {
  const nomePor = new Map(colunas.map((c) => [chaveTamanho(c), c]));
  return pesos.map((p) => {
    const por: Record<string, number> = {};
    for (const [t, v] of Object.entries(p.porTamanho)) {
      const nome = nomePor.get(chaveTamanho(t)) ?? t.trim();
      if (nome !== "") por[nome] = v;
    }
    return { loja: p.loja, porTamanho: por };
  });
}

const arred2 = (n: number) => Math.round(n * 100) / 100;

export type CtxValidacao = { lojaExiste: (id: string) => boolean; tamanhos: readonly string[] };

/** Σ dos % por tamanho, só das lojas que existem. */
export function somaPorTamanho(
  pesos: readonly PesoDetalhado[],
  colunas: readonly string[],
  lojaExiste: (id: string) => boolean,
): Record<string, number> {
  const por = canonicalizarPesosDetalhados(
    pesos.filter((p) => lojaExiste(p.loja)),
    colunas,
  );
  const out: Record<string, number> = {};
  for (const c of colunas) out[c] = arred2(por.reduce((s, p) => s + (p.porTamanho[c] ?? 0), 0));
  return out;
}

export function errosPercentLojas(params: ParamsPercentLojas, ctx: CtxValidacao): string[] {
  if (params.pesos.length === 0) return ["Repartir por %: adicione ao menos uma loja."];
  const vivos = params.pesos.filter((p) => ctx.lojaExiste(p.loja));
  if (vivos.length === 0)
    return ["Repartir por %: todas as lojas foram removidas — adicione outra."];
  if (params.modo === "simples") {
    const soma = (vivos as Array<{ percent?: number }>).reduce((s, p) => s + (p.percent ?? 0), 0);
    return soma > 0 ? [] : ["Repartir por %: informe o % de pelo menos uma loja."];
  }
  const pesos = params.pesos as PesoDetalhado[];
  const colunas = colunasTamanho(ctx.tamanhos, pesos);
  if (colunas.length === 0)
    return ["Repartir por % por tamanho: cadastre os tamanhos da grade primeiro."];
  const somas = somaPorTamanho(pesos, colunas, ctx.lojaExiste);
  return colunas
    .filter((c) => somas[c] !== 100)
    .map((c) => `Tamanho ${c}: a soma dos % é ${fmt(somas[c])}% — precisa fechar 100%.`);
}

// ─── validação ───────────────────────────────────────────────────────────────────────────────────────────────────────────────

function errosParams(tipo: TipoSimples, params: any, ctx: CtxValidacao): string[] {
  switch (tipo) {
    case "espelhar":
    case "maxmais":
      return params.ref ? [] : ["Escolha a loja de referência."];
    case "condicao": {
      const cs = (params.condicoes ?? []) as Condicao[];
      if (cs.length === 0) return ["Adicione ao menos uma condição."];
      const e = cs.map(erroCondicao).find((m) => m !== null);
      return e ? [e] : [];
    }
    case "percent_lojas":
      return errosPercentLojas(params as ParamsPercentLojas, ctx);
    case "substtam":
      return ((params.trocas ?? []) as Array<[number, number]>).some(([d, p]) => d === p)
        ? ["Troca de tamanho: origem e destino não podem ser o mesmo."]
        : [];
    case "arredonda":
      return Number.isInteger(params.multiplo) && params.multiplo >= 1
        ? []
        : ["Arredondamento: informe o múltiplo (inteiro, 1 ou mais)."];
    default:
      return [];
  }
}

/** Motivos que impedem o Salvar desta regra (lista vazia = ok). Loja removida NÃO é erro (é retirada ao salvar). */
export function errosRegra(r: Regra, ctx: CtxValidacao): string[] {
  const vivas = (lojas: readonly string[]) => lojas.filter(ctx.lojaExiste);
  if (r.tipo === "blocos") {
    const out: string[] = [];
    if (r.quantidade.tipo !== "percent_lojas" && vivas(r.lojas).length === 0)
      out.push("Escolha ao menos uma loja para a quantidade.");
    out.push(...errosParams(r.quantidade.tipo, r.quantidade.params, ctx));
    for (const l of r.limites) out.push(...errosParams(l.tipo, l.params, ctx));
    const ec = r.condicoes.map(erroCondicao).find((m) => m !== null);
    if (ec) out.push(ec);
    return out;
  }
  const out: string[] = [];
  if (TIPO_META[r.tipo].exigeLojas && vivas(r.lojas).length === 0)
    out.push("Escolha ao menos uma loja.");
  // Modificadora (limite/condição/ajuste) cuja(s) loja(s) todas foram removidas: limpar viraria `lojas: []` e a regra passaria a valer
  // sobre a quantidade ANTERIOR de outra loja — mudança silenciosa. Bloqueia até a pessoa escolher outra loja ou remover a regra.
  // (percent_lojas deriva as lojas dos pesos, então fica de fora.)
  if (
    !TIPO_META[r.tipo].exigeLojas &&
    r.tipo !== "percent_lojas" &&
    r.lojas.length > 0 &&
    vivas(r.lojas).length === 0
  )
    out.push("Esta regra era só para uma loja removida — escolha outra loja ou remova a regra.");
  out.push(...errosParams(r.tipo, r.params, ctx));
  return out;
}

// ─── itens do editor, carga e serialização ──────────────────────────────────────────────────────────────────────────────────

/** Uma linha da lista. `regra === null` = item que o catálogo não reconhece (guardado CRU em `raw`, preservado ao salvar). */
export type ItemEditor = { key: string; regra: Regra | null; raw: unknown };

/** Detalhado: reescreve os pesos com as colunas canônicas (uma só carga, antes de editar). */
function prepararRegra(r: Regra, tamanhos: readonly string[]): Regra {
  const ajusta = (q: RegraQuantidade): RegraQuantidade => {
    if (q.tipo !== "percent_lojas" || q.params.modo !== "detalhado") return q;
    const pesos = q.params.pesos as PesoDetalhado[];
    return {
      ...q,
      params: {
        modo: "detalhado",
        pesos: canonicalizarPesosDetalhados(pesos, colunasTamanho(tamanhos, pesos)),
      },
    };
  };
  if (r.tipo === "blocos") return { ...r, quantidade: ajusta(r.quantidade) };
  return ajusta(r as RegraQuantidade) as Regra;
}

export function carregarItens(
  raw: unknown,
  tamanhos: readonly string[],
  novaChave: () => string,
): ItemEditor[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((it) => {
    const r = normalizarRegra(it);
    return { key: novaChave(), regra: r ? prepararRegra(r, tamanhos) : null, raw: it };
  });
}

const semUndefined = (o: Record<string, unknown>): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out;
};

const minusc = (id: string) => id.trim().toLowerCase();
const uniq = (xs: string[]) => xs.filter((x, i) => xs.indexOf(x) === i);

/** `params` de UM tipo como vai para o banco (percent_lojas: loja órfã fora e chaves canônicas). */
function paramsSerial(
  tipo: TipoSimples,
  params: any,
  existe: (id: string) => boolean,
  tamanhos: readonly string[],
): Record<string, unknown> {
  switch (tipo) {
    case "percent_lojas": {
      const p = params as ParamsPercentLojas;
      if (p.modo === "simples") {
        return {
          modo: "simples",
          pesos: p.pesos
            .filter((x) => existe(x.loja))
            .map((x) => ({ loja: minusc(x.loja), percent: "percent" in x ? x.percent : 0 })),
        };
      }
      const pesos = p.pesos as PesoDetalhado[];
      const canon = canonicalizarPesosDetalhados(
        pesos.filter((x) => existe(x.loja)),
        colunasTamanho(tamanhos, pesos),
      );
      return {
        modo: "detalhado",
        pesos: canon.map((x) => ({ loja: minusc(x.loja), porTamanho: x.porTamanho })),
      };
    }
    case "condicao":
      return {
        condicoes: (params.condicoes as Condicao[]).map((c, i) => serializarCondicao(c, i === 0)),
      };
    case "substtam":
      return { trocas: (params.trocas as Array<[number, number]>).map(([d, p]) => [d, p]) };
    case "espelhar":
    case "maxmais":
      return semUndefined({ ...params, ref: params.ref ? minusc(params.ref) : undefined });
    default:
      return semUndefined({ ...params });
  }
}

const lojasDosPesos = (
  tipo: TipoSimples,
  params: any,
  existe: (id: string) => boolean,
): string[] | null =>
  tipo === "percent_lojas"
    ? uniq(
        (params as ParamsPercentLojas).pesos
          .filter((p) => existe(p.loja))
          .map((p) => minusc(p.loja)),
      )
    : null;

/** Uma regra como o SERVIDOR valida e grava (ver `_dir_regras_motivo`): blocos com quantidade/limites INLINE; loja removida retirada. */
export function serializarRegra(
  r: Regra,
  existe: (id: string) => boolean,
  tamanhos: readonly string[],
): Record<string, unknown> {
  const pausada = r.pausada ? { pausada: true } : {};
  if (r.tipo === "blocos") {
    const q = r.quantidade;
    const lojas =
      lojasDosPesos(q.tipo, q.params, existe) ?? uniq(r.lojas.filter(existe).map(minusc));
    return {
      tipo: "blocos",
      lojas,
      quantidade: { tipo: q.tipo, ...paramsSerial(q.tipo, q.params, existe, tamanhos) },
      limites: r.limites.map((l) => ({
        tipo: l.tipo,
        ...paramsSerial(l.tipo, l.params, existe, tamanhos),
      })),
      condicoes: r.condicoes.map((c, i) => serializarCondicao(c, i === 0)),
      ...pausada,
    };
  }
  const lojas = lojasDosPesos(r.tipo, r.params, existe) ?? uniq(r.lojas.filter(existe).map(minusc));
  return {
    tipo: r.tipo,
    lojas,
    params: paramsSerial(r.tipo, r.params, existe, tamanhos),
    ...pausada,
  };
}

export function serializarItens(
  itens: readonly ItemEditor[],
  existe: (id: string) => boolean,
  tamanhos: readonly string[],
): unknown[] {
  return itens.map((i) => (i.regra ? serializarRegra(i.regra, existe, tamanhos) : i.raw));
}

/** Quantas REGRAS citam loja removida (o Salvar as retira — o servidor recusa loja inexistente). */
export function contarReferenciasOrfas(
  itens: readonly ItemEditor[],
  existe: (id: string) => boolean,
): number {
  let n = 0;
  for (const i of itens) {
    const r = i.regra;
    if (!r) continue;
    const ids = [...r.lojas];
    const q = r.tipo === "blocos" ? r.quantidade : (r as RegraSimples);
    if (q.tipo === "percent_lojas")
      ids.push(...(q.params as ParamsPercentLojas).pesos.map((p) => p.loja));
    if (ids.some((id) => !existe(id))) n++;
  }
  return n;
}

/** Limite do servidor (`_dir_regras_motivo`): no máximo 50 regras. */
export const MAX_REGRAS = 50;

// ─── leitura da proporção e payload CAS ─────────────────────────────────────────────────────────────────────────────────────

export const serializarLeitura = (l: ParamsLeitura): ParamsLeitura => normalizarLeitura(l);

export const COL_REGRAS = "direcionamento_regras";
export const COL_LEITURA = "direcionamento_leitura";

/**
 * `_mudancas`/`_base` do `salvar_config_loja` (CAS por coluna): só as colunas TOCADAS (serializadas × serializadas do estado inicial);
 * `base[col]` = valor CRU do servidor (`baseRaw`, nunca o normalizado). Toda chave de `mudancas` tem par em `base`.
 */
export function montarPayloadRegras(a: {
  regras: unknown[];
  regrasInicial: unknown[];
  leitura: ParamsLeitura;
  leituraInicial: ParamsLeitura;
  baseRaw: Record<string, unknown>;
}): { mudancas: Record<string, unknown>; base: Record<string, unknown> } {
  const mudancas: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  if (!igual(a.regras, a.regrasInicial)) {
    mudancas[COL_REGRAS] = serializarColuna(COL_REGRAS, a.regras);
    base[COL_REGRAS] = a.baseRaw[COL_REGRAS] ?? null;
  }
  if (!igual(serializarLeitura(a.leitura), serializarLeitura(a.leituraInicial))) {
    mudancas[COL_LEITURA] = serializarColuna(COL_LEITURA, serializarLeitura(a.leitura));
    base[COL_LEITURA] = a.baseRaw[COL_LEITURA] ?? null;
  }
  return { mudancas, base };
}

export type { Conector };
