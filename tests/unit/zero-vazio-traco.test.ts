// Frente "placeholders claros", Tarefa 4: "—" no lugar de "R$ 0,00" quando o valor está VAZIO (nulo/indefinido/""/NaN).
// `brlOuTraco` (src/lib/format.ts) é a única função nova; `brl`, `fmtNum` e os `fmtMoney` não mudam. Zero gravado continua "R$ 0,00" (R7).
//
// O que este teste trava:
//   (a) nenhuma chamada `brl|brlOuTraco|fmtMoney|fmtMoeda(… ?? 0)` / `(… || 0)` em `src/` fora de EXCLUSOES (arquivo + trecho + quantidade + motivo).
//       A leitura é por parênteses BALANCEADOS (chamada em várias linhas, `reduce` aninhado e `?? 0` de OUTRO atributo da mesma linha não enganam).
//       Exclusão que não casa com nada (ou casa a menos do que declara) FALHA: não vira lixo silencioso.
//   (b) a pílula "Varejo … · Atacado …" do ProdutoCard usa `brlOuTraco` (o `fmtMoney(x)` de produto-acabado/shared.ts esconde `Number(v) || 0`).
//   (c) ResumoVenda, ResumoVendaDuplo e o "Poder:" do ColecaoSheet NÃO usam `brlOuTraco`: o "—" deles é "sem permissão" (ou não existe), nunca "vazio".
//   (d) leitura multilinha das tags `<NumberInput|MoneyInput …/>`: toda tag `blankZero` tem `placeholder=` e nenhuma tem `keepEmpty` (R6a/R6c);
//       e todo campo numérico `value={x || ""}` ("zero = vazio") tem placeholder, salvo as exceções nomeadas (arquivo + trecho + motivo).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fimDaChave, fimDaString, fimDoTemplate, mascararComentarios } from "./placeholder-ex-scan";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const ler = (rel: string) => fs.readFileSync(path.join(RAIZ, rel), "utf8");

function listar(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : listar(p);
    return /\.(ts|tsx)$/.test(e.name) ? [p] : [];
  });
}
const ARQUIVOS_SRC = listar(path.join(RAIZ, "src")).map((p) => path.relative(RAIZ, p).split(path.sep).join("/"));

/** `i` aponta logo DEPOIS de um "(": devolve o índice do ")" que o fecha (pulando strings e templates). */
function fimDoParenteses(src: string, i: number): number {
  let prof = 0;
  let k = i;
  while (k < src.length) {
    const c = src[k];
    if (c === '"' || c === "'") { k = fimDaString(src, k); continue; }
    if (c === "`") { k = fimDoTemplate(src, k); continue; }
    if (c === "(") prof++;
    else if (c === ")") { if (prof === 0) return k; prof--; }
    k++;
  }
  return k;
}

type Chamada = { arquivo: string; linha: number; texto: string };
const linhaDe = (src: string, pos: number) => src.slice(0, pos).split("\n").length;

// ───────────────────────── (a) chamada de formatador de moeda com coerção `?? 0` / `|| 0` ─────────────────────────

const FORMATADORES = /(?<![\w$.])(brl|brlOuTraco|fmtMoney|fmtMoeda)\(/g;
const COERCAO_ZERO = /(\?\?|\|\|)\s*0(?![\w.])/;

/** Toda chamada (não declaração) de um formatador cujos argumentos contêm `?? 0` ou `|| 0` (em qualquer profundidade). */
export function chamadasComCoercaoDeZero(fonte: string, arquivo: string): Chamada[] {
  const src = mascararComentarios(fonte);
  const out: Chamada[] = [];
  for (const m of src.matchAll(FORMATADORES)) {
    const ini = m.index!;
    if (/\bfunction\s+$/.test(src.slice(Math.max(0, ini - 12), ini))) continue; // declaração `function brl(`
    const abre = ini + m[0].length;
    const fecha = fimDoParenteses(src, abre);
    const args = src.slice(abre, fecha);
    if (!COERCAO_ZERO.test(args)) continue;
    out.push({ arquivo, linha: linhaDe(src, ini), texto: src.slice(ini, fecha + 1).replace(/\s+/g, " ") });
  }
  return out;
}

type Exclusao = { arquivo: string; trecho: string; quantidade: number; motivo: string };

// Motivos (R7). Cada um é uma família da classificação do passo 3 (item 3 e item 4 do plano).
const SOMA_DE_LISTA = "valor de OC = SOMA dos itens: OC sem itens continua R$ 0,00 (R7 iii)";
const TOTAL_DE_LISTA = "total/rodapé de lista (fora do escopo, R7)";
const CALCULADO = "valor CALCULADO que dá 0 continua R$ 0,00 (R7 ii)";
const DICA = "dica (title), não é etiqueta de campo (R7)";
const DEFINICAO = "a própria definição do formatador `fmtMoney` (R7: não muda; quem precisa de \"—\" usa brlOuTraco)";
const D2 = "D2 (aguarda o dono): campo \"zero = vazio\" — mão de obra 0 ≡ null (lib/mao-obra.ts:76-80); com a opção A o resumo mostra o que está gravado";

export const EXCLUSOES: Exclusao[] = [
  { arquivo: "src/components/produto-acabado/shared.ts", trecho: "brl(Number(v) || 0)", quantidade: 1, motivo: DEFINICAO },
  { arquivo: "src/components/planejamento/MaoObraEditor.tsx", trecho: "brl(Number(l.valor) || 0)", quantidade: 1, motivo: D2 },
  { arquivo: "src/components/planejamento/MaoObraCardMini.tsx", trecho: "brl(Number(l.valor) || 0)", quantidade: 1, motivo: D2 },
  { arquivo: "src/components/otb/ColecaoSheet.tsx", trecho: "brl(poderPorSub[s.nome.trim()] || 0)", quantidade: 1, motivo: `${CALCULADO} (poder de venda por subcoleção)` },
  { arquivo: "src/components/shared/OcVinculadaProduto.tsx", trecho: "brl(o.valor_total_desconto ?? 0)", quantidade: 1, motivo: SOMA_DE_LISTA },
  { arquivo: "src/components/oc-tecido/OcTecidoList.tsx", trecho: "fmtMoney(o.valor_previsto_total ?? 0)", quantidade: 2, motivo: SOMA_DE_LISTA },
  { arquivo: "src/routes/_authenticated/entrada-saida.oc-aviamento.tsx", trecho: "fmtMoney(itemsByOC[o.id]?.", quantidade: 4, motivo: SOMA_DE_LISTA },
  { arquivo: "src/routes/_authenticated/entrada-saida.oc-insumo.tsx", trecho: "fmtMoney((totals as any)[o.id]?.", quantidade: 3, motivo: SOMA_DE_LISTA },
  { arquivo: "src/routes/_authenticated/pcp.servicos.$modeloId.tsx", trecho: "brl(Number(materiaisPorPeca) || 0)", quantidade: 1, motivo: DICA },
  { arquivo: "src/routes/_authenticated/financeiro.tsx", trecho: "Number(p.valor || 0)", quantidade: 4, motivo: TOTAL_DE_LISTA },
];

describe("zero-vazio-traco (a): coerção `?? 0` / `|| 0` dentro de brl/fmtMoney/fmtMoeda/brlOuTraco", () => {
  const todas = ARQUIVOS_SRC.filter((a) => !a.startsWith("src/lib/manual/")).flatMap((a) => chamadasComCoercaoDeZero(ler(a), a));

  it("o leitor acha chamada em várias linhas, aninhada, e ignora `?? 0` de outro atributo e a declaração da função", () => {
    expect(chamadasComCoercaoDeZero("const x = brl(a ?? 0);", "x.ts")).toHaveLength(1);
    expect(chamadasComCoercaoDeZero("<b>{fmtMoney(\n  Number(l.valor)\n    || 0,\n)}</b>", "x.tsx")).toHaveLength(1);
    expect(chamadasComCoercaoDeZero("brl(filtered.reduce((s, p) => s + Number(p.valor || 0), 0))", "x.tsx")).toHaveLength(1);
    expect(chamadasComCoercaoDeZero("<N placeholder={brl(pi.sugerido)} onChange={(e) => f(Number(e.target.value) || 0)} />", "x.tsx")).toHaveLength(0);
    expect(chamadasComCoercaoDeZero("export function brl(n: number | null) { return Number(n ?? 0); }", "x.ts")).toHaveLength(0);
    expect(chamadasComCoercaoDeZero("x.brl(a ?? 0); // brl(b ?? 0)", "x.ts")).toHaveLength(0);
  });

  it("toda chamada com coerção está classificada em EXCLUSOES (arquivo + trecho + motivo)", () => {
    const usados = EXCLUSOES.map(() => 0);
    const sobra = todas.filter((c) => {
      const i = EXCLUSOES.findIndex((e, idx) => e.arquivo === c.arquivo && c.texto.includes(e.trecho) && usados[idx] < e.quantidade);
      if (i < 0) return true;
      usados[i]++;
      return false;
    });
    expect(sobra, JSON.stringify(sobra, null, 1)).toEqual([]);
  });

  it("toda exclusão casa EXATAMENTE a quantidade que declara (nenhuma sobrando: trecho mudou ou a coerção saiu)", () => {
    for (const e of EXCLUSOES) {
      expect(e.motivo.length, e.arquivo).toBeGreaterThan(20);
      const casadas = todas.filter((c) => c.arquivo === e.arquivo && c.texto.includes(e.trecho)).length;
      expect(casadas, `${e.arquivo} :: ${e.trecho}`).toBe(e.quantidade);
    }
  });
});

// ───────────────────────── (b) pílula do ProdutoCard ─────────────────────────

describe("zero-vazio-traco (b): pílula Varejo/Atacado do ProdutoCard", () => {
  const card = ler("src/components/produto-acabado/ProdutoCard.tsx");
  const linhaPilula = card.split("\n").find((l) => /Varejo \$\{veVarejo/.test(l) && /Atacado \$\{veAtacado/.test(l)) ?? "";

  it("a linha da pílula existe e usa brlOuTraco para Varejo e Atacado (o fmtMoney nu coagiria null para R$ 0,00)", () => {
    expect(linhaPilula, "linha 'Varejo ${veVarejo …} · Atacado ${veAtacado …}' do ProdutoCard").not.toBe("");
    expect(linhaPilula).toContain("brlOuTraco(pillVarejo)");
    expect(linhaPilula).toContain("brlOuTraco(pillAtacado)");
    expect(linhaPilula).not.toMatch(/fmtMoney\(pill(Varejo|Atacado)\)/);
    expect(card).toMatch(/import \{[^}]*\bbrlOuTraco\b[^}]*\} from "@\/lib\/format"/);
  });

  it("o custo/pç da pílula continua com fmtMoney (é calculado: R$ 0,00 quando é zero)", () => {
    expect(linhaPilula).toContain("custo/pç ${fmtMoney(base)}");
  });
});

// ───────────────────────── (c) "—" de permissão não muda de sentido ─────────────────────────

describe("zero-vazio-traco (c): o '—' que quer dizer 'sem permissão' não é tocado", () => {
  for (const rel of [
    "src/components/shared/ResumoVenda.tsx",
    "src/components/shared/ResumoVendaDuplo.tsx",
    "src/components/otb/ColecaoSheet.tsx",
    "src/components/produto-acabado/ResumoRevendaPanel.tsx",
    "src/components/produto-importado/ResumoImportadoPanel.tsx",
  ]) {
    it(`${rel} não usa brlOuTraco`, () => {
      expect(ler(rel)).not.toContain("brlOuTraco");
    });
  }
});

// ───────────────────────── (d) campos "zero = vazio" (blankZero e value={x || ""}) ─────────────────────────

type Tag = { arquivo: string; linha: number; nome: string; texto: string };

/** Fim (índice do ">") da tag JSX que começa em `ini` ("<Nome"): pula strings, templates e `{…}` (onde moram os `=>`). */
function fimDaTag(src: string, ini: number): number {
  let k = ini + 1;
  while (k < src.length) {
    const c = src[k];
    if (c === '"' || c === "'") { k = fimDaString(src, k); continue; }
    if (c === "`") { k = fimDoTemplate(src, k); continue; }
    if (c === "{") { k = fimDaChave(src, k + 1) + 1; continue; }
    if (c === ">") return k;
    k++;
  }
  return k;
}

export function tagsDe(fonte: string, arquivo: string, nomes: string[]): Tag[] {
  const src = mascararComentarios(fonte);
  const re = new RegExp(`<(${nomes.join("|")})(?![\\w.-])`, "g");
  return [...src.matchAll(re)].map((m) => {
    const fim = fimDaTag(src, m.index!);
    return { arquivo, linha: linhaDe(src, m.index!), nome: m[1], texto: src.slice(m.index!, fim + 1).replace(/\s+/g, " ") };
  });
}

const TEM_PLACEHOLDER = /\bplaceholder\s*=/;
/** `value={…}` cuja expressão termina em `|| ""` ("zero = vazio": o 0 gravado aparece como campo em branco). */
function valorZeroVazio(tag: string): boolean {
  const i = tag.search(/\bvalue=\{/);
  if (i < 0) return false;
  const ini = tag.indexOf("{", i) + 1;
  return /\|\|\s*(""|'')\s*$/.test(tag.slice(ini, fimDaChave(tag, ini)));
}
const ehNumerico = (t: Tag) => t.nome === "NumberInput" || t.nome === "MoneyInput" || /\btype="number"/.test(t.texto);

const SEM_PLACEHOLDER_DE_PROPOSITO: Array<{ arquivo: string; trecho: string; motivo: string }> = [
  {
    arquivo: "src/components/otb/ColecaoPVSheet.tsx",
    trecho: "value={meta || \"\"}",
    motivo: "\"Poder de venda meta\": sem placeholder por decisão do plano (ajustes da re-revisão, R6); não é campo de exemplo",
  },
  {
    arquivo: "src/routes/_authenticated/pcp.servicos.$modeloId.tsx",
    trecho: "value={cel(v.id, t)[k] || \"\"}",
    motivo: "célula Cortada/Recebida por tamanho (px-1, w-full): sem placeholder novo por decisão do coordenador (29/dez); a coluna já tem rótulo",
  },
];

describe("zero-vazio-traco (d): campos 'zero = vazio'", () => {
  const todas = ARQUIVOS_SRC
    .filter((a) => !a.startsWith("src/lib/manual/") && a !== "src/components/shared/NumberInput.tsx")
    .flatMap((a) => tagsDe(ler(a), a, ["NumberInput", "MoneyInput", "Input", "input"]));

  it("o leitor de tags acha o fim da tag mesmo com `=>` e `>` dentro das chaves", () => {
    const t = tagsDe('<NumberInput blankZero onChange={(e) => set(Number(e.target.value) > 0 ? 1 : 0)} placeholder="ex. 0" />', "x.tsx", ["NumberInput"]);
    expect(t).toHaveLength(1);
    expect(t[0].texto).toContain('placeholder="ex. 0"');
    expect(valorZeroVazio('<MoneyInput value={l.valor || ""} />')).toBe(true);
    expect(valorZeroVazio('<MoneyInput value={l.valor ?? ""} />')).toBe(false);
  });

  it("toda tag com blankZero tem placeholder e nenhuma tem keepEmpty (R6a/R6c)", () => {
    const blank = todas.filter((t) => /\bblankZero\b/.test(t.texto));
    expect(blank.length, "esperava dezenas de campos blankZero (a leitura multilinha achou poucos)").toBeGreaterThan(50);
    const semPlaceholder = blank.filter((t) => !TEM_PLACEHOLDER.test(t.texto)).map((t) => `${t.arquivo}:${t.linha}`);
    expect(semPlaceholder, "blankZero sem placeholder").toEqual([]);
    const comKeepEmpty = blank.filter((t) => /\bkeepEmpty\b/.test(t.texto)).map((t) => `${t.arquivo}:${t.linha}`);
    expect(comKeepEmpty, "blankZero junto de keepEmpty (campo onde vazio ≠ 0)").toEqual([]);
  });

  it("todo campo numérico `value={x || \"\"}` tem placeholder, salvo as exceções nomeadas", () => {
    const campos = todas.filter((t) => ehNumerico(t) && valorZeroVazio(t.texto));
    expect(campos.length, "esperava dezenas de campos `|| \"\"` numéricos").toBeGreaterThan(20);
    const usados = SEM_PLACEHOLDER_DE_PROPOSITO.map(() => 0);
    const sem = campos.filter((t) => !TEM_PLACEHOLDER.test(t.texto)).filter((t) => {
      const i = SEM_PLACEHOLDER_DE_PROPOSITO.findIndex((e) => e.arquivo === t.arquivo && t.texto.includes(e.trecho));
      if (i < 0) return true;
      usados[i]++;
      return false;
    });
    expect(sem.map((t) => `${t.arquivo}:${t.linha}`), "campo `|| \"\"` sem placeholder e sem exceção nomeada").toEqual([]);
    // exceção nomeada tem de existir de verdade, uma vez cada (se o campo ganhar placeholder ou sumir, a entrada sai)
    SEM_PLACEHOLDER_DE_PROPOSITO.forEach((e, i) => {
      expect(e.motivo.length).toBeGreaterThan(20);
      expect(usados[i], `${e.arquivo} :: ${e.trecho}`).toBe(1);
    });
  });
});
