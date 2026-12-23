// Mural — Task 12C (D36): as 6 fontes do título da faixa e do painel são SERVIDAS PELO PRÓPRIO SITE (`public/fonts/mural/`), declaradas em `src/styles.css`; nenhum carregador em JS e nada de Google Fonts.
// Lê `src/styles.css` e `public/fonts/mural` com `node:fs` e confere o sha256 de cada arquivo com a tabela do plano.
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { FONTES_TITULO } from "@/lib/mural/aparencia";

const RAIZ = path.resolve(__dirname, "../..");
const CSS = fs.readFileSync(path.join(RAIZ, "src/styles.css"), "utf8");
const PASTA = path.join(RAIZ, "public/fonts/mural");

/** A tabela do plano (Task 12C, regra 1): família, peso, arquivo, bytes e sha256. */
const TABELA = [
  { familia: "Playfair Display", peso: 600, arquivo: "playfair-display-latin-600-normal.woff2", bytes: 23228, sha256: "5d2286941a6b02a29387efa94809a064f8917598eafa67b938261cf13bb887cd" },
  { familia: "Cormorant Garamond", peso: 600, arquivo: "cormorant-garamond-latin-600-normal.woff2", bytes: 23396, sha256: "ae062b6d5ae308e7edf61b28b07b9984bbb6e961b1f34d9b2c2f4389c33f21ea" },
  { familia: "DM Serif Display", peso: 400, arquivo: "dm-serif-display-latin-400-normal.woff2", bytes: 24744, sha256: "fdf61e20fd2c0108e0ea28da4daca0035205b4b7fc031a3974b865b704de160a" },
  { familia: "Bodoni Moda", peso: 600, arquivo: "bodoni-moda-latin-600-normal.woff2", bytes: 14952, sha256: "a4975772d313f22af5758888ce83dad5001e9a3afb9cf8bde805ad1c5caeaacc" },
  { familia: "Bebas Neue", peso: 400, arquivo: "bebas-neue-latin-400-normal.woff2", bytes: 13768, sha256: "a7c90c89240c134f7fdd33d40c000ec90b79d675ea53e8cc5a6d423c073de412" },
  { familia: "Caveat", peso: 700, arquivo: "caveat-latin-700-normal.woff2", bytes: 51020, sha256: "15f9638095ad5ec9816f93d66805ca1a87e71dc5a76b596bfce1c78d4704c405" },
] as const;

type Bloco = { familia: string; estilo: string | null; peso: number | null; fonte: string; src: string; display: string | null };
/** Os blocos `@font-face` do `styles.css`, lidos pelo texto. */
function blocosFontFace(): Bloco[] {
  return Array.from(CSS.matchAll(/@font-face\s*\{([^}]*)\}/g)).map((m) => {
    const corpo = m[1];
    const campo = (nome: string) => new RegExp(`${nome}\\s*:\\s*([^;]+);`).exec(corpo)?.[1].trim() ?? null;
    const familia = (campo("font-family") ?? "").replace(/^["']|["']$/g, "");
    return { familia, estilo: campo("font-style"), peso: campo("font-weight") === null ? null : Number(campo("font-weight")), fonte: m[0], src: campo("src") ?? "", display: campo("font-display") };
  });
}

describe("as 6 fontes do Mural (D36)", () => {
  it("styles.css declara os 6 @font-face com a familia, o peso e o arquivo da tabela do plano, todos com font-display: swap", () => {
    const blocos = blocosFontFace().filter((b) => TABELA.some((t) => t.familia === b.familia));
    expect(blocos).toHaveLength(6);
    for (const t of TABELA) {
      const b = blocos.filter((x) => x.familia === t.familia);
      expect(b, t.familia).toHaveLength(1);
      expect(b[0].peso, t.familia).toBe(t.peso);
      expect(b[0].estilo, t.familia).toBe("normal");
      expect(b[0].display, t.familia).toBe("swap");
      expect(b[0].src, t.familia).toBe(`url("/fonts/mural/${t.arquivo}") format("woff2")`);
      expect(b[0].fonte, "sem unicode-range: o subconjunto latino ja cobre ã ç õ é").not.toContain("unicode-range");
    }
  });

  it("nenhum dos 6 aponta para fora do site: o src e sempre url(\"/fonts/mural/...\") (nada de http, fonts.googleapis nem fonts.gstatic)", () => {
    for (const b of blocosFontFace().filter((x) => TABELA.some((t) => t.familia === x.familia))) {
      expect(b.src).toMatch(/^url\("\/fonts\/mural\/[a-z0-9-]+\.woff2"\) format\("woff2"\)$/);
      expect(b.src).not.toMatch(/http|googleapis|gstatic/);
    }
    // e o resto do arquivo nao pede nenhuma dessas 6 a outro endereco
    expect(CSS).not.toMatch(/fonts\.gstatic|@import\s+url\(["']?https?:/);
  });

  it("os 6 arquivos existem em public/fonts/mural e o sha256 de cada um e o do plano; LICENCAS.txt existe e cita a OFL", () => {
    for (const t of TABELA) {
      const arquivo = path.join(PASTA, t.arquivo);
      expect(fs.existsSync(arquivo), t.arquivo).toBe(true);
      const bytes = fs.readFileSync(arquivo);
      expect(bytes.length, t.arquivo).toBe(t.bytes);
      expect(crypto.createHash("sha256").update(bytes).digest("hex"), t.arquivo).toBe(t.sha256);
    }
    const licencas = fs.readFileSync(path.join(PASTA, "LICENCAS.txt"), "utf8");
    expect(licencas).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/);
    for (const t of TABELA) expect(licencas, t.familia).toContain(t.familia);
    expect(licencas).toContain("@fontsource/");
    expect(licencas).toContain("5.3.1");
    // a pasta so tem os 6 .woff2 e as licencas
    expect(fs.readdirSync(PASTA).sort()).toEqual([...TABELA.map((t) => t.arquivo), "LICENCAS.txt"].sort());
  });

  it("toda fonte de FONTES_TITULO fora do grupo sistema tem @font-face com o mesmo nome de familia e o mesmo peso", () => {
    const blocos = blocosFontFace();
    const foraDoSistema = FONTES_TITULO.filter((f) => f.grupo !== "sistema");
    expect(foraDoSistema).toHaveLength(6);
    for (const f of foraDoSistema) {
      const b = blocos.find((x) => x.familia === f.nome);
      expect(b, f.chave).toBeDefined();
      expect(b!.peso, f.chave).toBe(f.peso);
      // o nome da familia que o CSS do titulo usa é o do @font-face
      expect(f.familia.startsWith(`"${f.nome}"`), f.chave).toBe(true);
    }
    // as 2 do grupo sistema (Outfit e Figtree) ja vem do `__root.tsx`; nao ganham @font-face novo
    for (const f of FONTES_TITULO.filter((x) => x.grupo === "sistema")) expect(blocos.some((b) => b.familia === f.nome), f.chave).toBe(false);
  });

  it("nenhum carregador em JS: nada em src/ cria <link> de fonte nem usa FontFace/preload para as fontes do Mural", () => {
    const lista: string[] = [];
    const andar = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) andar(p); else if (/\.(ts|tsx)$/.test(e.name)) lista.push(p); } };
    andar(path.join(RAIZ, "src"));
    for (const arquivo of lista) {
      const texto = fs.readFileSync(arquivo, "utf8");
      expect(texto, arquivo).not.toMatch(/new FontFace\(/);
      expect(texto, arquivo).not.toMatch(/\/fonts\/mural/);   // so o styles.css conhece o caminho
    }
  });
});
