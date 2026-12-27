// Deploy E (b) segurança, Tarefa 10 — anti-drift dos canais de Realtime (leitura do FONTE, pela árvore sintática do TypeScript; comentário não conta).
//  · `.channel(` só nos 5 arquivos de hoje, e o 1º argumento sempre vem de `topicoDaLoja`/`topicoGlobal`/`resolverTopico` (nunca nome montado à mão);
//  · nenhum hook de presença anuncia nome nem e-mail (`track({ nome`, `user.email`, queryKey `colab-meu-nome`);
//  · nenhum arquivo de `src/` monta tópico `t:...` à mão nem guarda o nome de canal público antigo da Identidade.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const RAIZ = process.cwd();
const SRC = join(RAIZ, "src");

function arquivos(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) arquivos(p, out);
    else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}
const rel = (p: string) => relative(RAIZ, p).split("\\").join("/");

/** Os 5 únicos arquivos que abrem canal de Realtime. */
const CANAIS = [
  "src/hooks/useColabRegistro.ts",
  "src/hooks/useColabPresencaPagina.ts",
  "src/hooks/useCursoresAoVivo.ts",
  "src/hooks/useRealtimeInvalidation.ts",
  "src/components/integracao/useIntegracao.ts",
];
const DOS_PRESENCA = CANAIS.slice(0, 3);
const MONTADORES = /\b(topicoDaLoja|topicoGlobal|resolverTopico)\(/;

function ler(arq: string): ts.SourceFile {
  const abs = join(RAIZ, arq);
  return ts.createSourceFile(abs, readFileSync(abs, "utf8"), ts.ScriptTarget.Latest, true, arq.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}
/** Chamadas `<algo>.channel(<arg0>, ...)` (nome do método `channel`; comentário nunca entra na árvore). */
function chamadasChannel(sf: ts.SourceFile): ts.CallExpression[] {
  const achadas: ts.CallExpression[] = [];
  const visita = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "channel") achadas.push(n);
    ts.forEachChild(n, visita);
  };
  visita(sf);
  return achadas;
}
/** O texto do que inicializa a variável `nome` neste arquivo (todas as declarações com esse nome). */
function inicializadores(sf: ts.SourceFile, nome: string): string[] {
  const out: string[] = [];
  const visita = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === nome && n.initializer) out.push(n.initializer.getText(sf));
    ts.forEachChild(n, visita);
  };
  visita(sf);
  return out;
}
/** O código sem comentários (para regex de texto): tira `/* ... *\/` e `// ...` (o `//` de uma URL `https://` fica). */
function semComentarios(arq: string): string {
  return readFileSync(join(RAIZ, arq), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

describe("`.channel(` só nos 5 arquivos de canal", () => {
  it("nenhum outro arquivo de src/ abre canal", () => {
    const fora: string[] = [];
    for (const f of arquivos(SRC)) {
      if (CANAIS.includes(rel(f))) continue;
      if (chamadasChannel(ts.createSourceFile(f, readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)).length > 0) fora.push(rel(f));
    }
    expect(fora).toEqual([]);
  });

  it.each(CANAIS)("%s: abre canal e o 1º argumento vem de topicoDaLoja/topicoGlobal/resolverTopico", (arq) => {
    const sf = ler(arq);
    const chamadas = chamadasChannel(sf);
    expect(chamadas.length, "o arquivo deveria abrir canal").toBeGreaterThan(0);
    for (const c of chamadas) {
      const a0 = c.arguments[0];
      expect(a0, "channel() sem argumento").toBeTruthy();
      const origem = ts.isIdentifier(a0) ? inicializadores(sf, a0.text).join(" | ") : a0.getText(sf);
      expect(origem, `${arq}: 1º argumento de channel() = ${a0.getText(sf)}`).toMatch(MONTADORES);
    }
  });
});

describe("a presença nunca anuncia nome nem e-mail", () => {
  it.each(DOS_PRESENCA)("%s: sem user.email, sem track({ nome, sem a consulta do próprio nome", (arq) => {
    const cod = semComentarios(arq);
    expect(cod).not.toMatch(/user\s*\??\.\s*email/);
    expect(cod).not.toMatch(/track\s*\(\s*\{\s*nome/);
    expect(cod).not.toMatch(/colab-meu-nome/);
    expect(cod).toMatch(/\.track\s*\(\s*\{\s*\}\s*\)/);   // o payload da presença é vazio
  });
  it("a queryKey `colab-meu-nome` não existe em lugar nenhum de src/", () => {
    const com = arquivos(SRC).filter((f) => /colab-meu-nome/.test(semComentarios(rel(f))));
    expect(com.map(rel)).toEqual([]);
  });
});

describe("nenhum tópico montado à mão", () => {
  it("só `src/lib/realtime/topico.ts` escreve o formato `t:<loja>:` (literal de texto ou template)", () => {
    const feios: string[] = [];
    for (const f of arquivos(SRC)) {
      if (rel(f) === "src/lib/realtime/topico.ts") continue;
      const texto = readFileSync(f, "utf8");
      // só olha quem mexe com canal de Realtime (outros arquivos usam chaves `t:...` para outra coisa, ex.: `peca-teste-mini.ts`)
      if (!/getChannels|\.channel\(|realtime:|t:global:/.test(texto)) continue;
      const sf = ts.createSourceFile(f, texto, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
      const visita = (n: ts.Node) => {
        if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && /^t:/.test(n.text)) feios.push(`${rel(f)}: ${n.text}`);
        if (ts.isTemplateHead(n) && /^t:/.test(n.text)) feios.push(`${rel(f)}: ${n.text}…`);
        ts.forEachChild(n, visita);
      };
      visita(sf);
    }
    expect(feios).toEqual([]);
  });
  it("o nome público antigo da Identidade sumiu de src/", () => {
    const com = arquivos(SRC).filter((f) => readFileSync(f, "utf8").includes("colab-canvas:admin-identidade:global"));
    expect(com.map(rel)).toEqual([]);
  });
  it("o montador usa topicoDaLoja e topicoGlobal e a presença é sempre privada", () => {
    const cod = semComentarios("src/lib/realtime/topico.ts");
    expect(cod).toMatch(/`t:\$\{tenantId\}:\$\{canal\}`/);
    expect(cod).toMatch(/`t:global:\$\{canal\}`/);
    expect(cod).toMatch(/private\s*:\s*true/);
  });
});

describe("envio só com o canal entrado (M-1, rodada 1)", () => {
  /** Chamadas `<algo>.send(...)` (método `send`; comentário nunca entra na árvore). */
  function chamadasSend(sf: ts.SourceFile): ts.CallExpression[] {
    const achadas: ts.CallExpression[] = [];
    const visita = (n: ts.Node) => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "send") achadas.push(n);
      ts.forEachChild(n, visita);
    };
    visita(sf);
    return achadas;
  }
  // `ch.send(` cru só onde o estado já é conhecido: o aviso de SUBSCRIBED (a presença acabou de entrar) e o aviso de saída da coedição (o canal pode já estar 'leaving'; é 1 mensagem).
  // Todo o resto (foco, "acordei", heartbeat, lock, valor ao vivo, resposta de eco) passa por `enviarSeEntrado`, que só envia com o canal em `joined`.
  const CRUS: Record<string, number> = {
    "src/hooks/useColabRegistro.ts": 1,
    "src/hooks/useColabPresencaPagina.ts": 1,
    "src/hooks/useCoedicaoAoVivo.ts": 1,
  };
  it.each(Object.entries(CRUS))("%s: no máximo %i `.send(` cru (o resto vai por `enviarSeEntrado`)", (arq, max) => {
    expect(chamadasSend(ler(arq)).length).toBeLessThanOrEqual(max);
  });
  it.each(Object.keys(CRUS))("%s usa `enviarSeEntrado`", (arq) => {
    expect(semComentarios(arq)).toMatch(/enviarSeEntrado\(/);
  });
});
