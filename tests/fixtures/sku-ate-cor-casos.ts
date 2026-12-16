// Casos COMPARTILHADOS do anti-drift do "SKU do PAI por cor" (frente Integração pai por cor, T1): o MESMO arquivo alimenta
//   tests/unit/sku-ate-cor-formato.test.ts               → `formatoAteCor` (src/lib/import/fotos-cor/catalogo.ts) + `resolverSku` (TS)
//   tests/integration/sku-sem-tamanho-antidrift.test.ts  → `public._sku_config_sem_tamanho(jsonb)` + `public._sku_resolver(...)` (SQL, só na cópia local)
//
// REGRA DO DONO (16/dez ~18h30): o SKU do pai = o Formato do SKU COMPLETO MENOS SÓ a parte `tamanho` (e o separador dela); as demais partes
// na MESMA ordem. É o que o Exportar nível "Até cor" (`_exportar_produtos_core`, bloco "SKU ate a cor") e o `formatoAteCor` já fazem; o helper SQL
// novo tem de bater com os dois. O separador anda com a parte que vem DEPOIS dele: com o tamanho no MEIO, o `tamanho|próx` passa a ligar a parte
// anterior à seguinte (`ant|próx`); as chaves antigas (`ant|tamanho`, `tamanho|próx`) ficam INERTES no objeto (só o par de vizinhos de `partes` vale
// na montagem) — por isso o `esperado` abaixo as traz, CRU, e a comparação é `toEqual` nos dois lados (Ruling A3).
//
// TODA `cfg` daqui é CANÔNICA (já passada por `normalizarSkuConfig` não muda): `separadores` sempre objeto (senão o SQL acrescenta `{}`), só chaves de
// vizinhos, sem `""`, sem `tamanho_padrao`. Casos `soSql: true` não passam pelo TS (o TS normaliza o `partes` vazio/nulo para `null` e `formatoAteCor(null)`
// lança; ou usam parte hipotética/chave solta que o normalizador apagaria) — só o SQL os roda.
import type { SkuCor } from "../../src/lib/sku-montar";
import type { TamanhoTipo } from "../../src/lib/tamanho";

export type CasoSkuSemTamanho = { nome: string; cfg: unknown; esperado: unknown; soSql?: boolean };

export const CASOS_SKU_SEM_TAMANHO: CasoSkuSemTamanho[] = [
  // (a) tamanho no FIM: só sai das partes; os separadores ficam iguais (a chave `cor_base|tamanho` fica inerte)
  {
    nome: "(a) ref-cor_base-tamanho (tamanho no FIM)",
    cfg: { partes: ["ref", "cor_base", "tamanho"], separadores: { "ref|cor_base": "-", "cor_base|tamanho": "_" } },
    esperado: { partes: ["ref", "cor_base"], separadores: { "ref|cor_base": "-", "cor_base|tamanho": "_" } },
  },
  // (b) tamanho no MEIO: o `tamanho|cor_base` religa ref e cor_base (`ref|cor_base`); as chaves antigas ficam inertes
  {
    nome: "(b) ref-tamanho-cor_base (tamanho no MEIO)",
    cfg: { partes: ["ref", "tamanho", "cor_base"], separadores: { "ref|tamanho": "-", "tamanho|cor_base": "_" } },
    esperado: { partes: ["ref", "cor_base"], separadores: { "ref|tamanho": "-", "tamanho|cor_base": "_", "ref|cor_base": "_" } },
  },
  // (c) tamanho no INÍCIO: só remove (não há parte anterior para religar)
  {
    nome: "(c) tamanho-ref-cor_base (tamanho no INÍCIO)",
    cfg: { partes: ["tamanho", "ref", "cor_base"], separadores: { "tamanho|ref": "-", "ref|cor_base": "_" } },
    esperado: { partes: ["ref", "cor_base"], separadores: { "tamanho|ref": "-", "ref|cor_base": "_" } },
  },
  // (d) parte DEPOIS da cor (meio): `cor_base|cor_apelido` herda o valor de `tamanho|cor_apelido` (valores distintos de propósito)
  {
    nome: "(d) ref-cor_base-tamanho-cor_apelido (parte depois da cor; meio)",
    cfg: {
      partes: ["ref", "cor_base", "tamanho", "cor_apelido"],
      separadores: { "ref|cor_base": "-", "cor_base|tamanho": "/", "tamanho|cor_apelido": "." },
    },
    esperado: {
      partes: ["ref", "cor_base", "cor_apelido"],
      separadores: { "ref|cor_base": "-", "cor_base|tamanho": "/", "tamanho|cor_apelido": ".", "cor_base|cor_apelido": "." },
    },
  },
  // (e) sem `tamanho` nas partes: devolve o MESMO objeto (sem ganhar chave nenhuma)
  {
    nome: "(e) sem tamanho: igual",
    cfg: { partes: ["ref", "cor_base"], separadores: { "ref|cor_base": "-" } },
    esperado: { partes: ["ref", "cor_base"], separadores: { "ref|cor_base": "-" } },
  },
  // (f) `partes: []` (loja "Sem formato"): igual. soSql: o TS normaliza `partes` vazio para null
  {
    nome: "(f) partes [] (sem formato): igual",
    cfg: { partes: [], separadores: {} },
    esperado: { partes: [], separadores: {} },
    soSql: true,
  },
  // (g) `partes` NULL: igual (a chave segue null; nada a tirar). soSql: idem
  {
    nome: "(g) partes null: igual",
    cfg: { partes: null, separadores: {} },
    esperado: { partes: null, separadores: {} },
    soSql: true,
  },
  // (h) PARTE HIPOTÉTICA (o TS não a conhece: normalizarSkuConfig recusaria) — o SQL é genérico nas partes que não são o tamanho
  {
    nome: "(h1) [ref, cor_base, fornecedor, tamanho] (parte hipotética; tamanho no fim)",
    cfg: { partes: ["ref", "cor_base", "fornecedor", "tamanho"], separadores: { "ref|cor_base": "-", "fornecedor|tamanho": "/" } },
    esperado: { partes: ["ref", "cor_base", "fornecedor"], separadores: { "ref|cor_base": "-", "fornecedor|tamanho": "/" } },
    soSql: true,
  },
  {
    nome: "(h2) [ref, tamanho, cor_base, fornecedor] (parte hipotética; tamanho no meio)",
    cfg: { partes: ["ref", "tamanho", "cor_base", "fornecedor"], separadores: { "ref|tamanho": "-", "tamanho|cor_base": ".", "cor_base|fornecedor": "_" } },
    esperado: {
      partes: ["ref", "cor_base", "fornecedor"],
      separadores: { "ref|tamanho": "-", "tamanho|cor_base": ".", "cor_base|fornecedor": "_", "ref|cor_base": "." },
    },
    soSql: true,
  },
  // (i) `cor_no_nome` (escolha da Integração, no MESMO jsonb) é PRESERVADO — vale nos 3 jeitos de tirar o tamanho
  {
    nome: "(i1) cor_no_nome preservado (tamanho no fim)",
    cfg: { partes: ["ref", "cor_base", "cor_apelido", "tamanho"], separadores: { "ref|cor_base": "-" }, cor_no_nome: "cor_apelido" },
    esperado: { partes: ["ref", "cor_base", "cor_apelido"], separadores: { "ref|cor_base": "-" }, cor_no_nome: "cor_apelido" },
  },
  {
    nome: "(i2) cor_no_nome preservado (tamanho no meio)",
    cfg: { partes: ["ref", "tamanho", "cor_base"], separadores: { "tamanho|cor_base": "_" }, cor_no_nome: "cor_base" },
    esperado: { partes: ["ref", "cor_base"], separadores: { "tamanho|cor_base": "_", "ref|cor_base": "_" }, cor_no_nome: "cor_base" },
  },
  {
    nome: "(i3) cor_no_nome preservado (sem tamanho: igual)",
    cfg: { partes: ["ref", "cor_base"], separadores: {}, cor_no_nome: "cor_apelido" },
    esperado: { partes: ["ref", "cor_base"], separadores: {}, cor_no_nome: "cor_apelido" },
  },
  // (j) tamanho no meio SEM separador `tamanho|próx` configurado: nada a religar (o `ant|próx` não nasce)
  {
    nome: "(j) tamanho no meio sem separador (colado): nada a religar",
    cfg: { partes: ["ref", "tamanho", "cor_base"], separadores: {} },
    esperado: { partes: ["ref", "cor_base"], separadores: {} },
  },
  // (k) só o tamanho: sobram partes [] (= "sem formato")
  {
    nome: "(k) só o tamanho: partes vazio",
    cfg: { partes: ["tamanho"], separadores: {} },
    esperado: { partes: [], separadores: {} },
  },
  // (l) `partes` que não é array / objeto sem `partes`: devolve igual (o helper nunca lança)
  {
    nome: "(l1) partes não-array: igual",
    cfg: { partes: "ref", separadores: {} },
    esperado: { partes: "ref", separadores: {} },
    soSql: true,
  },
  {
    nome: "(l2) objeto sem partes: igual",
    cfg: { separadores: { "ref|cor_base": "-" } },
    esperado: { separadores: { "ref|cor_base": "-" } },
    soSql: true,
  },
  // (m) o `ant|próx` JÁ existente (chave solta, que o normalizador apagaria) é sobrescrito pelo valor do `tamanho|próx` — como o `v_sep || {...}` do Exportar
  {
    nome: "(m) ant|próx antigo é sobrescrito por tamanho|próx (como o Exportar)",
    cfg: { partes: ["ref", "tamanho", "cor_base"], separadores: { "ref|cor_base": ".", "tamanho|cor_base": "_" } },
    esperado: { partes: ["ref", "cor_base"], separadores: { "ref|cor_base": "_", "tamanho|cor_base": "_" } },
    soSql: true,
  },
];

// ─────────────────── SKU do PAI (resolvido com o formato sem tamanho) ───────────────────
export type CasoSkuPai = {
  nome: string;
  cfg: unknown;
  ref: string | null;
  cor: SkuCor | null;
  apelido: SkuCor | null;
  tipo: TamanhoTipo;
  /** `null` = o resolvedor não gera SKU (falta sigla de cor / sem cor / sem formato) */
  esperadoSku: string | null;
  soSql?: boolean;
};

const PRETO: SkuCor = { id: "cor-preto", nome: "Preto", sigla: "PR" };
const NATURAL: SkuCor = { id: "ap-natural", nome: "Natural", sigla: "NT" };

const AVE_RARA = { partes: ["ref", "cor_base", "cor_apelido", "tamanho"], separadores: {}, cor_no_nome: "cor_apelido" };
const LOJA_TESTE = { partes: ["ref", "cor_base", "tamanho"], separadores: {} };

// Valores REAIS do resolvedor (Ruling A2): sem REF o SKU do pai NÃO fica vazio — vira só a sigla da cor ("PR"); cor sem sigla = `null` (falta), nunca "".
export const CASOS_SKU_PAI: CasoSkuPai[] = [
  { nome: "Ave Rara (ref+cor+apelido)", cfg: AVE_RARA, ref: "VESU0012", cor: PRETO, apelido: NATURAL, tipo: "letra", esperadoSku: "VESU0012PRNT" },
  { nome: "Loja Teste (ref+cor, sem apelido)", cfg: LOJA_TESTE, ref: "VESU0012", cor: PRETO, apelido: null, tipo: "letra", esperadoSku: "VESU0012PR" },
  { nome: "Ave Rara sem apelido: a cor base ocupa só a parte cor_base", cfg: AVE_RARA, ref: "VESU0012", cor: PRETO, apelido: null, tipo: "letra", esperadoSku: "VESU0012PR" },
  { nome: "Ave Rara com apelido SEM sigla: cor base", cfg: AVE_RARA, ref: "VESU0012", cor: PRETO, apelido: { id: "ap-x", nome: "Sem sigla", sigla: null }, tipo: "letra", esperadoSku: "VESU0012PR" },
  { nome: "sem REF: só a sigla da cor (A2)", cfg: LOJA_TESTE, ref: null, cor: PRETO, apelido: null, tipo: "letra", esperadoSku: "PR" },
  { nome: "cor sem sigla: falta -> null (A2)", cfg: LOJA_TESTE, ref: "VESU0012", cor: { id: "cor-x", nome: "Sem sigla", sigla: null }, apelido: null, tipo: "letra", esperadoSku: null },
  { nome: "variante sem cor: falta -> null", cfg: LOJA_TESTE, ref: "VESU0012", cor: null, apelido: null, tipo: "letra", esperadoSku: null },
  {
    nome: "tamanho no MEIO religa o separador: VESU0012_PR",
    cfg: { partes: ["ref", "tamanho", "cor_base"], separadores: { "ref|tamanho": "-", "tamanho|cor_base": "_" } },
    ref: "VESU0012",
    cor: PRETO,
    apelido: null,
    tipo: "letra",
    esperadoSku: "VESU0012_PR",
  },
  {
    nome: "tamanho no INÍCIO: VESU0012.PR",
    cfg: { partes: ["tamanho", "ref", "cor_base"], separadores: { "tamanho|ref": "-", "ref|cor_base": "." } },
    ref: "VESU0012",
    cor: PRETO,
    apelido: null,
    tipo: "letra",
    esperadoSku: "VESU0012.PR",
  },
  {
    nome: "parte depois da cor (meio): ref-cor_base-tamanho-cor_apelido -> VESU0012-PR.NT",
    cfg: {
      partes: ["ref", "cor_base", "tamanho", "cor_apelido"],
      separadores: { "ref|cor_base": "-", "cor_base|tamanho": "/", "tamanho|cor_apelido": "." },
    },
    ref: "VESU0012",
    cor: PRETO,
    apelido: NATURAL,
    tipo: "letra",
    esperadoSku: "VESU0012-PR.NT",
  },
  { nome: "formato SEM tamanho (igual): REF-COR", cfg: { partes: ["ref", "cor_base"], separadores: { "ref|cor_base": "-" } }, ref: "VESU0012", cor: PRETO, apelido: null, tipo: "letra", esperadoSku: "VESU0012-PR" },
  { nome: "grade numérica: o lado do tamanho é irrelevante ao pai", cfg: LOJA_TESTE, ref: "VESU0012", cor: PRETO, apelido: null, tipo: "numero", esperadoSku: "VESU0012PR" },
  // loja SEM formato: o SKU do pai é vazio (a falta da decisão A do plano nasce daqui). Só SQL: o TS não tem `formatoAteCor(null)`.
  { nome: "loja sem formato (cfg NULL): sem SKU", cfg: null, ref: "VESU0012", cor: PRETO, apelido: null, tipo: "letra", esperadoSku: null, soSql: true },
  { nome: "loja sem formato (partes []): sem SKU", cfg: { partes: [], separadores: {} }, ref: "VESU0012", cor: PRETO, apelido: null, tipo: "letra", esperadoSku: null, soSql: true },
];
