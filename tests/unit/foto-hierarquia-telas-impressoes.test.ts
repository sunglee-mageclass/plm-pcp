// Hierarquia de foto · T5 — as telas/impressões que sobravam passam a escolher a foto pela fonte única: Ficha Técnica, Oficina, Explosão, Lançamentos, Produto relacionado, cards do
// Planejamento e do Desenvolvimento, cabeçalho do Sheet. O anti-drift (`foto-hierarquia-antidrift.test.ts`) pega a escolha à mão; ESTE arquivo pega o oposto: o select que PERDE uma das
// 4 colunas (a foto some em silêncio), o <iframe> de PDF que volta, a cópia local do hook de assinatura que reaparece e a prop legada `fontes`. Asserção de FONTE (telas com hidratação
// própria); a Ficha tem render real em `ficha-tecnica-foto.test.ts` e os componentes compartilhados em `foto-url-pdf-irma.test.ts`.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const ler = (p: string) => readFileSync(p, "utf8");
/** O código sem as linhas de comentário inteiras (`//`, `*`): o COMENTÁRIO pode citar "<iframe>" para explicar que ele saiu. */
const codigo = (p: string) => ler(p).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
const QUATRO = ["fotos_modelo", "desenho_tecnico_url", "croqui_url", "fotos_referencia"];

/** Todos os literais `.select("…")` do arquivo que citam `fotos_modelo` (um select de foto). */
function selectsDeFoto(src: string): string[] {
  return Array.from(src.matchAll(/\.select\(\s*"([^"]+)"/g)).map((m) => m[1]).filter((s) => /\bfotos_modelo\b/.test(s));
}
function exigeAs4(src: string, quantos: number, rotulo: string) {
  const sels = selectsDeFoto(src);
  expect(sels.length, `${rotulo}: selects de foto achados`).toBe(quantos);
  for (const s of sels) {
    for (const c of QUATRO) expect(s, `${rotulo}: select sem ${c}`).toContain(c);
    expect(s, `${rotulo}: fotos_referencia logo após croqui_url`).toMatch(/\bcroqui_url, fotos_referencia(,|$)/);
  }
}

describe("hierarquia de foto · T5 — selects com as 4 colunas", () => {
  it("Ficha Técnica (useFichaData), Oficina, Lançamentos (cards + relacionados), Produto relacionado (3), Desenvolvimento (kanban)", () => {
    exigeAs4(ler("src/components/producao/cad/useFichaData.ts"), 1, "useFichaData");
    exigeAs4(ler("src/routes/_authenticated/pcp.oficina.$modeloId.tsx"), 1, "Oficina");
    exigeAs4(ler("src/routes/_authenticated/expedicao.lancamentos.tsx"), 2, "Lançamentos");
    exigeAs4(ler("src/components/planejamento/ProdutoRelacionadoSetor.tsx"), 3, "Produto relacionado");
    exigeAs4(ler("src/routes/_authenticated/criacao.desenvolvimento.tsx"), 1, "Desenvolvimento");
  });
  it("criacao.planejamento: o select do kanban do Planejamento já pedia as 4 (não pode perder)", () => {
    const sels = selectsDeFoto(ler("src/routes/_authenticated/criacao.planejamento.tsx"));
    expect(sels.length).toBeGreaterThanOrEqual(1);
    for (const c of QUATRO) expect(sels.some((s) => s.includes(c)), c).toBe(true);
  });
  it("Explosão: o select do modelo é `*` (as 4 colunas já vêm — por isso NÃO ganhou lista) e escolhe por fotoPrincipal", () => {
    const src = ler("src/components/producao/explosao/ExplosaoDetail.tsx");
    expect(src).toMatch(/\.from\("modelos"\)\s*\.select\(\s*"\*, colecoes\(nome\)/);
    expect(src).toContain("const capaDoModelo = modelo ? fotoPrincipal(modelo) : null;");
    expect(src).toMatch(/<ModeloPhoto path=\{capaDoModelo\} expandable \/>/);
  });
  it("tipos: LancCard, Membro (Produto relacionado) e Modelo (Desenvolvimento) carregam as 4 colunas", () => {
    const lanc = ler("src/routes/_authenticated/expedicao.lancamentos.tsx");
    const tipoLanc = lanc.slice(lanc.indexOf("type LancCard = {"), lanc.indexOf("};", lanc.indexOf("type LancCard = {")));
    for (const c of QUATRO) expect(tipoLanc, `LancCard sem ${c}`).toContain(c);
    // o mapa da linha preenche as 4 (sem `??`/`||` à mão: o anti-drift ficaria vermelho)
    for (const c of ["croqui_url:", "desenho_tecnico_url:", "fotos_referencia:"]) expect(lanc).toContain(`          ${c}`);
    expect(ler("src/components/planejamento/ProdutoRelacionadoSetor.tsx")).toMatch(/type Membro = \{[^}]*\} & FontesFoto;/);
    const dev = ler("src/routes/_authenticated/criacao.desenvolvimento.tsx");
    expect(dev).toMatch(/croqui_url: string \| null;\s*fotos_referencia: string\[\] \| null;/);
  });
});

describe("hierarquia de foto · T5 — a escolha e a assinatura pela fonte única", () => {
  it("Oficina: a foto da ficha impressa é `fotoPrincipal(modelo ?? {})` (modelo ainda carregando não quebra) e vai ao ModeloPhotoPrint", () => {
    const src = ler("src/routes/_authenticated/pcp.oficina.$modeloId.tsx");
    expect(src).toContain("const capa = fotoPrincipal(modelo ?? {});");
    expect(src).toMatch(/\{capa && <ModeloPhotoPrint path=\{capa\}/);
    expect(src).not.toMatch(/fotos\[0\]/);
  });
  it("ModeloPhoto (Explosão) assina por `useFotoUrl` (PDF = irmã) — não mais `createSignedUrl` à mão", () => {
    const src = ler("src/components/producao/cad/shared.tsx");
    const corpo = src.slice(src.indexOf("export function ModeloPhoto({"), src.indexOf("export function ModeloPhotoPrint("));
    expect(corpo).toContain("useFotoUrl(path)");
    expect(corpo).not.toContain("createSignedUrl");
  });
  it("Lançamentos: capa do card e RelThumb por `useFotoUrl` (sem a query/assinatura à mão de antes); relacionados por fotoPrincipal [F6]", () => {
    const src = ler("src/routes/_authenticated/expedicao.lancamentos.tsx");
    expect(src).not.toContain("createSignedUrl");
    expect(src).not.toContain('"modelo-foto"');
    expect(src).not.toContain("useSignedUrl");
    expect(src).toContain("const { url: img } = useFotoUrl(card);");
    expect(src).toMatch(/function RelThumb[\s\S]{0,200}?useFotoUrl\(path\)/);
    expect(src).toContain("<RelThumb key={m.id} path={fotoPrincipal(m)} refLabel={m.ref} />");
  });
  it("Produto relacionado: `Thumb` por `useFotoUrl` e as 2 miniaturas por `fotoPrincipal`", () => {
    const src = ler("src/components/planejamento/ProdutoRelacionadoSetor.tsx");
    expect(src).not.toContain("useSignedUrl");
    expect(src).toMatch(/function Thumb[\s\S]{0,300}?useFotoUrl\(path\)/);
    expect(src.match(/<Thumb path=\{fotoPrincipal\((r|m)\)\}/g)?.length).toBe(2);
  });
  it("Sheet do Planejamento: cabeçalho `fonte={draft}` (nunca lista) e a capa da Foto por cor = `fotoPrincipal(draft)`", () => {
    const src = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    expect(src).toMatch(/<ModeloResumoFoto[\s\S]{0,80}?\bfonte=\{draft\}/);
    expect(src).toContain("capaModelo={fotoPrincipal(draft)}");
  });
});

describe("hierarquia de foto · T5 — capas dos cards do Planejamento e do Desenvolvimento (PDF pela irmã, sem <iframe>)", () => {
  const plan = codigo("src/routes/_authenticated/criacao.planejamento.tsx");
  const dev = codigo("src/routes/_authenticated/criacao.desenvolvimento.tsx");
  it("nenhum <iframe> de PDF nas capas; nenhum `coverIsPdf`/`isPdf`", () => {
    for (const [n, src] of [["Planejamento", plan], ["Desenvolvimento", dev]] as const) {
      expect(src, `${n}: <iframe>`).not.toContain("<iframe");
      expect(src, `${n}: coverIsPdf`).not.toContain("coverIsPdf");
      expect(src, `${n}: isPdf`).not.toMatch(/\bisPdf\b/);
    }
  });
  it("as 3 capas assinam por `useFotoUrl(modelo)`", () => {
    expect(plan.match(/const \{ url \} = useFotoUrl\(modelo\);/g)?.length, "ModeloCard").toBe(1);
    expect(dev.match(/const \{ url \} = useFotoUrl\(modelo\);/g)?.length, "os 2 cards do Desenvolvimento").toBe(2);
  });
  it("[F6] a cópia local do hook de assinatura do Desenvolvimento (+ `const BUCKET`) foi APAGADA; o Planejamento não importa mais `useSignedUrlBucket`", () => {
    expect(dev).not.toContain("useSignedUrlBucket");
    expect(dev).not.toContain("const _cache");
    expect(dev).not.toMatch(/const BUCKET\b/);
    expect(dev).not.toContain("createSignedUrl");
    expect(plan).not.toContain("useSignedUrlBucket");
  });
  it("o lightbox da capa segue: `CardCover` mantém o ImagePreview (zoom) e o ícone sem foto; o card do Planejamento mantém o zoom/seleção", () => {
    const corpo = dev.slice(dev.indexOf("function CardCover("), dev.indexOf("// Badge da MO por serviço"));
    expect(corpo).toContain("<ImagePreview");
    expect(corpo).toContain("<ImageIcon");
    expect(corpo).toMatch(/function CardCover\(\{ url, nome \}/);
    expect(plan).toMatch(/selectionActive \? \([\s\S]{0,900}?<ImagePreview src=\{url\}/);
  });
});

describe("hierarquia de foto · T5 — a prop legada `fontes` saiu e `fonte` é obrigatória [F11]", () => {
  it("ModeloResumoFoto/ModeloFotoHoverRow/ModeloResumoLinhaMobile: `fonte: FonteFoto` (sem `?`), sem `fontes`", () => {
    const a = ler("src/components/shared/ModeloResumoFoto.tsx");
    const b = ler("src/components/shared/ModeloFotoHover.tsx");
    expect(a).toMatch(/^\s*fonte: FonteFoto;/m);
    expect(b.match(/^\s*fonte: FonteFoto;/gm)?.length, "os 2 componentes do hover").toBe(2);
    for (const src of [a, b]) {
      expect(src).not.toMatch(/\bfonte\?:/);
      expect(src).not.toMatch(/\bfontes\b\??:/);
      expect(src).not.toContain("fontes={");
    }
  });
  it("`fonteDeFontesLegado` foi apagada da fonte única e ninguém a importa", () => {
    expect(ler("src/lib/foto-principal.ts")).not.toContain("fonteDeFontesLegado");
    expect(ler("src/components/shared/ModeloResumoFoto.tsx")).not.toContain("fonteDeFontesLegado");
  });
});
