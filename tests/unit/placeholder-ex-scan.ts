// Scanner de placeholders (frente "placeholders claros", Tarefa 1). NÃO é teste: é a ferramenta que
// `placeholder-ex-scan.test.ts` exercita e que a Tarefa 4 liga sobre `src/` inteiro.
//
// CRITÉRIO (leia antes de mexer): o scanner lê SÓ os literais da EXPRESSÃO do placeholder, nunca a linha
// inteira. As cinco formas que ele reconhece:
//   1. o valor de `placeholder="…"` / `placeholder='…'` (atributo JSX, `=` colado ao nome);
//   2. o conteúdo de `placeholder={…}` até fechar a chave (pontas de `??`, `||` e de ternário, em várias linhas);
//   3. o valor da chave `placeholder: …` (objeto) até a vírgula / chave de fechamento;
//   4. o valor de constante `PLACEHOLDER_* = …`;
//   5. o default de prop (ou atribuição) `placeholder = …`, com espaço antes do `=`.
// Comentário e declaração de tipo (`placeholder?: string`) ficam fora. Outro atributo na MESMA linha
// (`step="0.01"`, `min="0"`) nunca é lido: o valor do atributo JSX termina no fecha-aspas / fecha-chave.
//
// "PONTA" = o literal que PODE ser o texto mostrado: início da expressão, resultado de ternário (depois de `?`
// ou `:`), operando direito de `??` / `||` / `&&`, corpo de `=>`, ou item de parênteses de agrupamento.
// NÃO é ponta: operando de comparação (`x === "0" ? …`), argumento de chamada (`t("0,00")`), parte de
// concatenação (`"R$ " + x`) nem condição de ternário (`"a" ? …`).
//
// REGRAS (as duas valem só para a ponta):
//   - "forma-antiga": o literal COMEÇA com `Ex:`, `ex:`, `Ex.` (inclui `Ex.:`) ou `ex.:`. A forma certa é `ex. `.
//   - "exemplo-sem-ex": o literal é só número/máscara (`/^[\d(][\d.,\/\-() ]*$/`: "0,00", "0", "2,50", "(00) 0000-0000").
// Texto de instrução, rótulo, estado, valor real e traço ("Selecione…", "—", "Sem fornecedor", "dd/mm/aaaa",
// "8 números, ex.: 61091000") nunca é achado.
//
// EXCEÇÕES (`varrer`): `{ arquivo, texto, motivo, contexto?, quantidade? }`. `arquivo` é relativo à raiz do repo
// (`src/components/…`). Uma exceção libera NO MÁXIMO `quantidade` achados (padrão 1) do mesmo `arquivo` + `texto`
// e, se tiver `contexto`, só os cuja LINHA de código contém esse trecho: exceção sem `quantidade`/`contexto`
// nunca libera "todos os 0 do arquivo" (o que passar do limite continua como achado).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Achado = { arquivo: string; linha: number; texto: string; regra: "forma-antiga" | "exemplo-sem-ex" };
export type Excecao = { arquivo: string; texto: string; motivo: string; contexto?: string; quantidade?: number };
type AchadoComTrecho = Achado & { trecho: string };

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));

// ───────────────────────── mini-léxico (strings, templates, chaves) ─────────────────────────

/** `src[i]` é `"` ou `'`: devolve o índice DEPOIS da aspa que fecha (ou da quebra de linha, se a string não fecha). */
export function fimDaString(src: string, i: number): number {
  const q = src[i];
  let k = i + 1;
  while (k < src.length && src[k] !== q && src[k] !== "\n") {
    if (src[k] === "\\") k++;
    k++;
  }
  return src[k] === q ? k + 1 : k;
}

/** `src[i]` é "`": devolve o índice DEPOIS da crase que fecha. O conteúdo de `${…}` é opaco (só se pula). */
export function fimDoTemplate(src: string, i: number): number {
  let k = i + 1;
  while (k < src.length) {
    const c = src[k];
    if (c === "\\") { k += 2; continue; }
    if (c === "`") return k + 1;
    if (c === "$" && src[k + 1] === "{") { k = fimDaChave(src, k + 2) + 1; continue; }
    k++;
  }
  return k;
}

/** `i` aponta logo DEPOIS de um "{": devolve o índice do "}" que o fecha (pulando strings e templates). */
export function fimDaChave(src: string, i: number): number {
  let prof = 0;
  let k = i;
  while (k < src.length) {
    const c = src[k];
    if (c === '"' || c === "'") { k = fimDaString(src, k); continue; }
    if (c === "`") { k = fimDoTemplate(src, k); continue; }
    if (c === "{") prof++;
    else if (c === "}") { if (prof === 0) return k; prof--; }
    k++;
  }
  return k;
}

// Troca por espaço o que é comentário (de linha e de bloco), mantendo o tamanho e as quebras de linha: os números de linha não mudam.
export function mascararComentarios(src: string): string {
  const out = src.split("");
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < src.length && src[i] !== "\n") { out[i] = " "; i++; }
    } else if (c === "/" && d === "*") {
      const f = src.indexOf("*/", i + 2);
      const fim = f < 0 ? src.length : f + 2;
      for (let k = i; k < fim; k++) if (src[k] !== "\n") out[k] = " ";
      i = fim;
    } else if (c === '"' || c === "'") {
      i = fimDaString(src, i);
    } else if (c === "`") {
      i = fimDoTemplate(src, i);
    } else {
      i++;
    }
  }
  return out.join("");
}

/**
 * Fim (índice exclusivo) da expressão que começa em `i`: para na vírgula / ponto-e-vírgula / fechamento sem par
 * no nível 0; a quebra de linha só encerra se a expressão não continua (operador no fim da linha ou no começo da próxima).
 */
function fimDaExpressao(src: string, i: number): number {
  let k = i;
  let prof = 0;
  while (k < src.length) {
    const c = src[k];
    if (c === '"' || c === "'") { k = fimDaString(src, k); continue; }
    if (c === "`") { k = fimDoTemplate(src, k); continue; }
    if (c === "(" || c === "[" || c === "{") prof++;
    else if (c === ")" || c === "]" || c === "}") { if (prof === 0) return k; prof--; }
    else if (prof === 0 && (c === "," || c === ";")) return k;
    else if (prof === 0 && c === "\n") {
      const antes = src.slice(i, k).trimEnd();
      const depois = src.slice(k).trimStart();
      if (!/[?:&|+>(,=-]$/.test(antes) && !/^[?:&|+.]/.test(depois)) return k;
    }
    k++;
  }
  return k;
}

// ───────────────────────── pontas e regras ─────────────────────────

/** O literal (entre `antes` e `depois`, já sem espaços nas pontas) é um dos valores que a expressão pode devolver? */
function ehPonta(antes: string, depois: string): boolean {
  const vemDeValor =
    antes === "" ||
    /(\?\?|\|\||&&|\?|:|=>)$/.test(antes) ||
    (antes.endsWith("(") && !/[\w$)\]]\s*\($/.test(antes)); // "(" de agrupamento sim; "(" de chamada não
  const eOperando = /^(===|!==|==|!=|\.|\[|\+|-|\*|\/|<|>|\?(?!\?)|\(|in\b|instanceof\b)/.test(depois);
  return vemDeValor && !eOperando;
}

/** Texto estático do literal (de um template: só o que vem antes do primeiro `${`). */
function textoDoLiteral(src: string, ini: number, fim: number): string {
  const miolo = src.slice(ini + 1, Math.max(ini + 1, fim - 1));
  return src[ini] === "`" ? miolo.split("${")[0] : miolo;
}

type Ponta = { texto: string; pos: number };

function pontasDaExpressao(expr: string, base: number): Ponta[] {
  const out: Ponta[] = [];
  let k = 0;
  while (k < expr.length) {
    const c = expr[k];
    if (c === '"' || c === "'" || c === "`") {
      const fim = c === "`" ? fimDoTemplate(expr, k) : fimDaString(expr, k);
      const antes = expr.slice(0, k).trimEnd();
      const depois = expr.slice(fim).trimStart();
      const texto = textoDoLiteral(expr, k, fim);
      if (texto && ehPonta(antes, depois)) out.push({ texto, pos: base + k });
      k = fim;
    } else {
      k++;
    }
  }
  return out;
}

const FORMA_ANTIGA = /^(?:[Ee]x:|Ex\.|ex\.:)/;
const EXEMPLO_SEM_EX = /^[\d(][\d.,/\-() ]*$/;

function classificar(texto: string): Achado["regra"] | null {
  if (FORMA_ANTIGA.test(texto)) return "forma-antiga";
  if (EXEMPLO_SEM_EX.test(texto)) return "exemplo-sem-ex";
  return null;
}

// ───────────────────────── varredura ─────────────────────────

// `placeholder` como nome inteiro (não `data-placeholder`, `x.placeholder`, `placeholderText`), seguido de `=` (não `==`/`=>`) ou `:`.
const ANCORA = /(?<![\w$.-])placeholder(?![\w$-])\s*(=(?![=>])|:(?!:))/g;
// Constante `PLACEHOLDER_X = …` (com anotação de tipo opcional), sem pegar `CLASSE_PLACEHOLDER_…`.
const ANCORA_CONSTANTE = /(?<![\w$])PLACEHOLDER_[A-Z0-9_]*(?:\s*:\s*[^=;\n]+?)?\s*=(?![=>])/g;

function linhaDe(texto: string, pos: number): number {
  let n = 1;
  for (let i = 0; i < pos; i++) if (texto.charCodeAt(i) === 10) n++;
  return n;
}

function varrerComTrecho(fonte: string, arquivo: string): AchadoComTrecho[] {
  if (!/placeholder/i.test(fonte)) return [];
  const src = mascararComentarios(fonte);
  const linhas = fonte.split("\n");
  const vistos = new Set<number>();
  const achados: AchadoComTrecho[] = [];
  const registrar = (expr: string, base: number) => {
    for (const p of pontasDaExpressao(expr, base)) {
      if (vistos.has(p.pos)) continue;
      vistos.add(p.pos);
      const regra = classificar(p.texto);
      if (!regra) continue;
      const linha = linhaDe(fonte, p.pos);
      achados.push({ arquivo, linha, texto: p.texto, regra, trecho: (linhas[linha - 1] ?? "").trim() });
    }
  };
  const pularEspacos = (k: number) => { while (k < src.length && /\s/.test(src[k])) k++; return k; };

  for (const m of src.matchAll(ANCORA)) {
    const ini = m.index!;
    const op = m[1];
    if (op === ":") {
      // Chave de objeto: o que vem antes é `{`, `,` ou o começo do arquivo (não `a ? placeholder : "x"`).
      const antes = src.slice(0, ini).trimEnd().slice(-1);
      if (antes !== "{" && antes !== "," && antes !== "") continue;
    }
    const k = pularEspacos(ini + m[0].length);
    const colado = op === "=" && src[ini + "placeholder".length] === "="; // atributo JSX: `placeholder=…` sem espaço
    if (colado) {
      if (src[k] === "{") {
        const fim = fimDaChave(src, k + 1);
        registrar(src.slice(k + 1, fim), k + 1);
      } else if (src[k] === '"' || src[k] === "'") {
        registrar(src.slice(k, fimDaString(src, k)), k);
      } else if (src[k] === "`") {
        registrar(src.slice(k, fimDoTemplate(src, k)), k);
      }
    } else {
      registrar(src.slice(k, fimDaExpressao(src, k)), k);
    }
  }
  for (const m of src.matchAll(ANCORA_CONSTANTE)) {
    const k = pularEspacos(m.index! + m[0].length);
    registrar(src.slice(k, fimDaExpressao(src, k)), k);
  }
  return achados.sort((a, b) => a.linha - b.linha);
}

/** Varre UM texto de fonte. A forma de uso nos testes: `varrerTexto('<Input placeholder="0,00" />', "x.tsx")`. */
export function varrerTexto(fonte: string, arquivo: string): Achado[] {
  return varrerComTrecho(fonte, arquivo).map(({ trecho: _trecho, ...achado }) => achado);
}

function listar(alvo: string): string[] {
  const st = fs.statSync(alvo);
  if (st.isFile()) return /\.(ts|tsx)$/.test(alvo) ? [alvo] : [];
  return fs.readdirSync(alvo).flatMap((nome) => (nome === "node_modules" ? [] : listar(path.join(alvo, nome))));
}

/** Tira dos achados os liberados pelas exceções (cada exceção libera no máximo `quantidade`, padrão 1). */
export function aplicarExcecoes<T extends Achado & { trecho?: string }>(achados: T[], excecoes: Excecao[]): T[] {
  const usados = excecoes.map(() => 0);
  return achados.filter((a) => {
    const i = excecoes.findIndex(
      (e, idx) =>
        e.arquivo === a.arquivo &&
        e.texto === a.texto &&
        (!e.contexto || (a.trecho ?? "").includes(e.contexto)) &&
        usados[idx] < (e.quantidade ?? 1),
    );
    if (i < 0) return true;
    usados[i]++;
    return false;
  });
}

/** Varre arquivos/pastas (relativos à raiz do repo, ex.: `["src"]`), `.ts` e `.tsx`, e descontadas as exceções. */
export function varrer(pastas: string[], excecoes: Excecao[] = []): Achado[] {
  const todos = pastas
    .flatMap((p) => listar(path.resolve(RAIZ, p)))
    .flatMap((arq) => varrerComTrecho(fs.readFileSync(arq, "utf8"), path.relative(RAIZ, arq).split(path.sep).join("/")));
  return aplicarExcecoes(todos, excecoes).map(({ trecho: _trecho, ...achado }) => achado);
}
