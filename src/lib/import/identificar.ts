// Motor PURO de identificação de duplicatas da Importação em massa (spec
// docs/superpowers/specs/2026-11-27-importar-duplicatas-design.md §4.1–4.2). Sem React, sem Supabase.
//
// Para cada item da planilha, procura no cadastro da loja (índice montado pelos descritores — Task 4) o item que
// ele JÁ É, por TODO identificador: nome, código (aviamento), REF, Ref. fornecedor, SKU e código da variante.
//
//   novo      nenhum candidato;
//   existe    UM item do cadastro casou (talvez por vários identificadores — `porQuais`);
//   conflito  2+ itens DIFERENTES do cadastro casaram (a pessoa decide);
//   parecido  nenhum casamento exato, mas há nome PARECIDO — ou nome IGUAL com OUTRO fornecedor (só com `fuzzy`).
//
// Regras:
//  - nome: normalizado como o servidor (`normNomeImport` ≡ `_import_nome_norm`). Em tecido/aviamento só vale junto
//    com o MESMO fornecedor: `Identificadores.fornecedorId` `undefined` = a entidade não tem fornecedor (produto,
//    modelo, insumo → nome casa sozinho); `null` = "sem fornecedor" (é um valor, só casa com cadastro sem fornecedor);
//    uuid = só casa com o mesmo uuid. Nome igual + outro fornecedor NÃO é exato: vira candidato de `parecido`.
//  - código da variante: só identifica o item quando aparece em UM ÚNICO item do cadastro (Ruling R5).
//  - código/REF/Ref. fornecedor/SKU/código da variante: aparados e sem distinção de maiúsculas/minúsculas
//    (`normIdent`; NÃO tira acento nem junta espaços internos — é código, não nome).
//  - identificador vazio / só espaços NUNCA casa (nem entre si).
//
// Fuzzy ("parecido"): similaridade = 1 − Levenshtein/maior-comprimento sobre o nome NORMALIZADO, `>= LIMIAR_PARECIDO`.
// Reusa o `levenshtein` de `fuzzy.ts` mas NÃO o `similaridade` dele: aquele dá bônus de prefixo/substring (0,92/0,85),
// bom para "você quis dizer?" de lookup mas liberal demais aqui ("Vestido" × "Vestido Suelen" viraria parecido).
// Conservador: limiar 0,85 + nomes com DÍGITOS diferentes nunca são parecidos ("Malha 1" × "Malha 2").
import { levenshtein } from "@/lib/import/fuzzy";
import { normNomeImport } from "@/lib/import/nome-norm";

// ───────────────────────────── tipos ─────────────────────────────

export type TipoIdentificador = "nome" | "codigo" | "ref" | "ref_fornecedor" | "sku" | "codigo_variante";

/** Ordem canônica (e estável) de `porQuais`. */
const ORDEM: readonly TipoIdentificador[] = ["nome", "codigo", "ref", "ref_fornecedor", "sku", "codigo_variante"];

export type VarianteIdent = {
  codigoVariante?: string;
  corId?: string | null;
  corApelidoId?: string | null;
};

export type Identificadores = {
  nome?: string;
  /** `undefined` = a entidade não tem fornecedor na identidade; `null` = "sem fornecedor" (é um valor). */
  fornecedorId?: string | null;
  codigo?: string;
  ref?: string;
  refFornecedor?: string;
  skus?: string[];
  variantes?: VarianteIdent[];
};

export type ItemCadastro = {
  id: string;
  rotulo: string;
  detalhe?: string;
  /** REFs ALTERNATIVAS que também identificam o item (ex.: `ref_auto` sombra do modelo). Casam como "ref". */
  refsAlternativas?: string[];
} & Identificadores;

export type IndiceCadastro = {
  /** Itens na ordem recebida (a ordem do cadastro desempata candidatos). */
  itens: ItemCadastro[];
  porId: Map<string, ItemCadastro>;
  /** Posição de cada item no cadastro (desempate estável), calculada UMA vez em `montarIndice`. */
  ordem: Map<string, number>;
  porNome: Map<string, string[]>;
  porCodigo: Map<string, string[]>;
  porRef: Map<string, string[]>;
  porRefFornecedor: Map<string, string[]>;
  porSku: Map<string, string[]>;
  porCodigoVariante: Map<string, string[]>;
  /** Para o fuzzy: nome normalizado de cada item (só os com nome). */
  nomes: { id: string; nome: string; fornecedorId: string | null }[];
};

export type EstadoIdentificacao = "novo" | "existe" | "conflito" | "parecido";
export type EstadoVariante = "nova" | "existe" | "conflito";

export type CandidatoIdentificacao = { id: string; porQuais: TipoIdentificador[] };

export type ResultadoIdentificacao = {
  estado: EstadoIdentificacao;
  candidatos: CandidatoIdentificacao[];
  /** ids do cadastro com nome parecido (máx. `MAX_PARECIDOS`, mais próximo primeiro). Só no estado `parecido`. */
  parecidos: string[];
  /** Uma entrada por `item.variantes`. Só é "existe/conflito" quando o estado é `existe`; nos demais é tudo "nova"
   *  (a tela recalcula com `classificarVariantes` depois que a pessoa escolhe o alvo). */
  variantes: EstadoVariante[];
};

// ───────────────────────────── helpers ─────────────────────────────

/** Limiar do "parecido" (similaridade 0..1 sobre o nome normalizado). Conservador: 0,85. */
export const LIMIAR_PARECIDO = 0.85;
export const MAX_PARECIDOS = 3;

/** Código/REF/SKU: aparado e minúsculo; vazio → "" (que nunca casa). */
export function normIdent(s: string | null | undefined): string {
  return (s ?? "").trim().toLowerCase();
}

function digitos(s: string): string {
  return s.replace(/\D+/g, "");
}

/** Similaridade conservadora entre dois nomes JÁ normalizados (ver cabeçalho). */
export function similaridadeNome(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (digitos(a) !== digitos(b)) return 0;
  const maxLen = Math.max(a.length, b.length);
  // atalho: se só o tamanho já impede de passar o limiar, nem calcula a distância.
  if ((maxLen - Math.min(a.length, b.length)) / maxLen > 1 - LIMIAR_PARECIDO) return 0;
  return 1 - levenshtein(a, b) / maxLen;
}

function pushMapa(m: Map<string, string[]>, chave: string, id: string): void {
  if (!chave) return;
  const l = m.get(chave);
  if (!l) m.set(chave, [id]);
  // O(1): os `id` entram item a item (todas as chaves de um item antes do próximo), então um repetido do MESMO item
  // é sempre o último da lista.
  else if (l[l.length - 1] !== id) l.push(id);
}

// ───────────────────────────── índice ─────────────────────────────

export function montarIndice(itens: ItemCadastro[]): IndiceCadastro {
  const ix: IndiceCadastro = {
    itens,
    porId: new Map(),
    ordem: new Map(itens.map((it, i) => [it.id, i] as [string, number])),
    porNome: new Map(),
    porCodigo: new Map(),
    porRef: new Map(),
    porRefFornecedor: new Map(),
    porSku: new Map(),
    porCodigoVariante: new Map(),
    nomes: [],
  };
  for (const it of itens) {
    ix.porId.set(it.id, it);
    const nome = normNomeImport(it.nome);
    if (nome) {
      pushMapa(ix.porNome, nome, it.id);
      ix.nomes.push({ id: it.id, nome, fornecedorId: it.fornecedorId ?? null });
    }
    pushMapa(ix.porCodigo, normIdent(it.codigo), it.id);
    pushMapa(ix.porRef, normIdent(it.ref), it.id);
    for (const r of it.refsAlternativas ?? []) pushMapa(ix.porRef, normIdent(r), it.id);
    pushMapa(ix.porRefFornecedor, normIdent(it.refFornecedor), it.id);
    for (const s of it.skus ?? []) pushMapa(ix.porSku, normIdent(s), it.id);
    for (const v of it.variantes ?? []) pushMapa(ix.porCodigoVariante, normIdent(v.codigoVariante), it.id);
  }
  return ix;
}

// ───────────────────────────── variantes ─────────────────────────────

function temCor(v: VarianteIdent): boolean {
  return !!v.corId || !!v.corApelidoId;
}

/** Mesma cor+apelido (null/ausente = null). Variante SEM nenhuma informação de cor nunca casa por cor. */
function mesmaCor(a: VarianteIdent, b: VarianteIdent): boolean {
  if (!temCor(a) || !temCor(b)) return false;
  return (a.corId ?? null) === (b.corId ?? null) && (a.corApelidoId ?? null) === (b.corApelidoId ?? null);
}

/**
 * Classifica as variantes da planilha contra as do item ALVO do cadastro.
 *  - `existe`: casa cor+apelido OU o código da variante com uma do alvo (o código identifica a mesma cor quando a
 *    planilha não diz outra);
 *  - `conflito`: o código da variante é o de uma variante do alvo com cor/apelido DIFERENTES (planilha com cor
 *    informada que não é a dona do código), ou casa a cor de uma e o código de OUTRA;
 *  - `nova`: nada casa.
 */
export function classificarVariantes(
  variantesPlanilha: VarianteIdent[] | undefined,
  variantesDoAlvo: VarianteIdent[] | undefined,
): EstadoVariante[] {
  const alvo = variantesDoAlvo ?? [];
  return (variantesPlanilha ?? []).map((v): EstadoVariante => {
    const cod = normIdent(v.codigoVariante);
    const porCor = alvo.find((a) => mesmaCor(v, a));
    const porCodigo = cod ? alvo.filter((a) => normIdent(a.codigoVariante) === cod) : [];
    if (porCor) {
      // casou a cor; se o código dela é outro e o código da planilha é o de OUTRA variante, é conflito.
      if (cod && porCodigo.length > 0 && !porCodigo.includes(porCor)) return "conflito";
      return "existe";
    }
    if (porCodigo.length > 0) {
      // sem casar cor: planilha sem cor informada → o código a identifica (mesma cor); com cor diferente → conflito.
      return temCor(v) ? "conflito" : "existe";
    }
    return "nova";
  });
}

// ───────────────────────────── identificação ─────────────────────────────

export function identificar(
  item: Identificadores,
  indice: IndiceCadastro,
  opts: { fuzzy: boolean },
): ResultadoIdentificacao {
  const hits = new Map<string, Set<TipoIdentificador>>(); // id → identificadores que casaram
  const add = (ids: string[] | undefined, tipo: TipoIdentificador) => {
    for (const id of ids ?? []) {
      let s = hits.get(id);
      if (!s) hits.set(id, (s = new Set()));
      s.add(tipo);
    }
  };

  // nome (+ fornecedor quando a entidade o tem)
  const nome = normNomeImport(item.nome);
  const mesmoNomeOutroFornecedor: string[] = [];
  if (nome) {
    for (const id of indice.porNome.get(nome) ?? []) {
      if (item.fornecedorId === undefined) {
        add([id], "nome");
      } else if ((indice.porId.get(id)?.fornecedorId ?? null) === item.fornecedorId) {
        add([id], "nome");
      } else {
        mesmoNomeOutroFornecedor.push(id);
      }
    }
  }
  const ci = normIdent(item.codigo);
  if (ci) add(indice.porCodigo.get(ci), "codigo");
  const rf = normIdent(item.ref);
  if (rf) add(indice.porRef.get(rf), "ref");
  const rfo = normIdent(item.refFornecedor);
  if (rfo) add(indice.porRefFornecedor.get(rfo), "ref_fornecedor");
  for (const s of item.skus ?? []) {
    const k = normIdent(s);
    if (k) add(indice.porSku.get(k), "sku");
  }
  for (const v of item.variantes ?? []) {
    const k = normIdent(v.codigoVariante);
    if (!k) continue;
    // Ruling R5: o código da variante só identifica o ITEM quando é único no cadastro; reusado em 2+ itens é
    // ambíguo (reuso legítimo entre artigos) e NÃO conta — nem gera conflito.
    const donos = indice.porCodigoVariante.get(k);
    if (donos && donos.length === 1) add(donos, "codigo_variante");
  }

  const ordemCadastro = indice.ordem;
  const candidatos: CandidatoIdentificacao[] = [...hits.entries()]
    .map(([id, set]) => ({ id, porQuais: ORDEM.filter((t) => set.has(t)) }))
    .sort(
      (a, b) =>
        ORDEM.indexOf(a.porQuais[0]) - ORDEM.indexOf(b.porQuais[0]) ||
        (ordemCadastro.get(a.id) ?? 0) - (ordemCadastro.get(b.id) ?? 0),
    );

  const todasNovas = (): EstadoVariante[] => (item.variantes ?? []).map(() => "nova");

  if (candidatos.length === 1) {
    return {
      estado: "existe",
      candidatos,
      parecidos: [],
      variantes: classificarVariantes(item.variantes, indice.porId.get(candidatos[0].id)?.variantes),
    };
  }
  if (candidatos.length > 1) {
    return { estado: "conflito", candidatos, parecidos: [], variantes: todasNovas() };
  }

  if (opts.fuzzy && nome) {
    const achados = new Map<string, number>(); // id → score
    for (const id of mesmoNomeOutroFornecedor) achados.set(id, 1);
    for (const n of indice.nomes) {
      if (achados.has(n.id)) continue;
      // com fornecedor na identidade, nome parecido de OUTRO fornecedor também conta como "parecido" (é o aviso);
      // a similaridade decide, o fornecedor não filtra.
      const sc = similaridadeNome(nome, n.nome);
      if (sc >= LIMIAR_PARECIDO) achados.set(n.id, sc);
    }
    const parecidos = [...achados.entries()]
      .sort((a, b) => b[1] - a[1] || (ordemCadastro.get(a[0]) ?? 0) - (ordemCadastro.get(b[0]) ?? 0))
      .slice(0, MAX_PARECIDOS)
      .map(([id]) => id);
    if (parecidos.length > 0) {
      return { estado: "parecido", candidatos: [], parecidos, variantes: todasNovas() };
    }
  }
  return { estado: "novo", candidatos: [], parecidos: [], variantes: todasNovas() };
}

// ───────────────────────────── duplicata dentro da planilha ─────────────────────────────

/**
 * Índices (posição no array) dos itens que compartilham SKU / REF / código com OUTRO item da
 * planilha. Cada posição é um item distinto (o mesmo produto com várias cores já chega agregado em UM item).
 * Namespaces separados: um SKU "x" não colide com uma REF "x". Ref. fornecedor e código da variante NÃO entram
 * (podem repetir de verdade entre artigos diferentes — Ruling R5).
 * O mesmo identificador repetido DENTRO do mesmo item não conta.
 */
export function duplicadosNaPlanilha(itens: Identificadores[]): Set<number> {
  const donos = new Map<string, Set<number>>();
  const marca = (chave: string, i: number) => {
    let s = donos.get(chave);
    if (!s) donos.set(chave, (s = new Set()));
    s.add(i);
  };
  itens.forEach((it, i) => {
    const r = normIdent(it.ref);
    if (r) marca(`ref:${r}`, i);
    const c = normIdent(it.codigo);
    if (c) marca(`codigo:${c}`, i);
    for (const s of it.skus ?? []) {
      const k = normIdent(s);
      if (k) marca(`sku:${k}`, i);
    }
  });
  const out = new Set<number>();
  for (const s of donos.values()) if (s.size > 1) for (const i of s) out.add(i);
  return out;
}
