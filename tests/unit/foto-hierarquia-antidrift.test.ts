// Hierarquia de foto — anti-drift (desenho `docs/superpowers/specs/2026-12-17-foto-hierarquia-design.md` §6; molde: `r13-sem-ponteiro-cabecalho.test.ts`).
//
// A foto de um produto/modelo é escolhida SÓ por `src/lib/foto-principal.ts` (modelo > croqui > desenho técnico > referência) e pelos componentes
// que recebem `FontesFoto` (`ModeloResumoFoto`, `ModeloThumb`, `EtapaPlCard`…). Tela nova NÃO monta a ordem à mão: este teste varre `src/**/*.{ts,tsx}`
// e falha se achar, fora da fonte única e das listas abaixo, qualquer dos LITERAIS que denunciam "escolher foto à mão".
//
//  • Comentário é IGNORADO, LINHA a LINHA e SEM estado entre linhas (um `/*` perdido nunca engole as seguintes): linha que começa com `//`; miolo de JSDoc (linha que
//    começa com `*`); `/* … */` no meio da linha (inclusive no começo, com código depois); e o fim de linha depois de ` //` — mas `//` DENTRO de aspas/crase fica (URL em
//    string não corta o código depois). Comentário que descreve a ordem ANTIGA também é drift: cada tarefa reescreve os que toca (engine.ts:53, markup-data.ts:168,
//    ProdutoAcabadoPicker.tsx:19, FotoPorCorSecao.tsx:57 ficam como lembrete de T3/T4/T5; os de ModeloFotoHover.tsx/foto-principal.ts já foram reescritos na T1).
//    LIMITES CONHECIDOS (o scanner pode ERRAR nos dois sentidos, raro): (a) linha de CÓDIGO que começa com `*` (continuação de multiplicação) é ignorada = falso negativo;
//    (b) aspas dentro de regex literal podem desalinhar o rastreio de string; (c) miolo de bloco que NÃO começa com `*` é lido como código = falso positivo (visível, e a
//    correção é reescrever o comentário). A guarda de cobertura (arquivos varridos) e os casos sintéticos abaixo fixam o que o scanner promete.
//  • LISTA BRANCA (decisão A do dono, 17/dez): Integração/API/Gerar JSON/Exportar = SÓ a foto do modelo → os prefixos abaixo; e os TRECHOS que COPIAM/GRAVAM
//    a coluna sem escolher foto (por trecho, não por arquivo: lista por arquivo esconderia a próxima tela que escolhesse foto ali dentro).
//    Exceção nova = justificar POR ESCRITO aqui (`porque`), nunca crescer sem razão.
//  • PENDENTES = arquivos que ainda escolhem foto à mão e são migrados pelas T2–T5 do plano. Cada entrada vira `it.todo`; a lista TEM DE FICAR VAZIA
//    ao fim da T5 (o teste "toda entrada ainda tem acerto" obriga a tirar o arquivo da lista assim que ele migra).

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** O que denuncia "escolher a foto à mão". Os 11 primeiros = desenho §6/T1; os 4 últimos fecham furos que os 11 não pegam (t0-baseline §5.5b). */
const LITERAIS = [
  "fotos_modelo?.[0]",
  "fotos_modelo[0]",
  "fotos_modelo)[1]",
  "fontes={[",
  "fotoFontes: [",
  ".desenho_tecnico_url ||",
  ".desenho_tecnico_url ??",
  ".croqui_url ||",
  ".croqui_url ??",
  "modeloThumbFontes",
  'useSignedUrl(path, "oc-tecido")',
  // furos (ModelCard, ExplosaoDetail, FichaTecnica, pcp.oficina)
  "referencia_paths?.[0]",
  "firstPhoto",
  "fotos_modelo as string[]",
  "fotos[0]",
];

/** A fonte única (a regra mora aqui; é o único lugar que pode mexer nas colunas à vontade). */
const FONTE_UNICA = "src/lib/foto-principal.ts";

/** Decisão A do dono (17/dez): Integração/API/Gerar JSON/Exportar/Importar = só a foto do MODELO (hoje 0 acertos de escolha; `lib/import/foto-match.ts:94` = `fotos[0]` do match por nome). */
const LISTA_BRANCA_PREFIXOS = [
  "src/lib/integracao/",
  "src/components/integracao/",
  "src/lib/import/",
  "src/components/exportar/",
  "src/lib/exportar/",
];

/** Trechos que COPIAM (semear o rascunho) ou GRAVAM (payload) a coluna — não escolhem foto. Arquivo → trechos exatos (a linha só passa se, tirado o trecho, nada mais acertar). */
const LISTA_BRANCA_TRECHOS: Record<string, { trecho: string; porque: string }[]> = {
  "src/components/planejamento/modelo-shared.ts": [
    { trecho: 'croqui_url: data.croqui_url ?? ""', porque: "semeia o Draft do Sheet (copia a coluna do banco)" },
    { trecho: 'desenho_tecnico_url: data.desenho_tecnico_url ?? ""', porque: "idem" },
  ],
  "src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts": [
    { trecho: "croqui_url: d.croqui_url || null", porque: "payload de GRAVAÇÃO do anexo (escreve a coluna)" },
    { trecho: "desenho_tecnico_url: d.desenho_tecnico_url || null", porque: "idem" },
  ],
  "src/components/desenvolvimento/ModeloDetailPanel.tsx": [
    { trecho: 'desenho_tecnico_url: modelo.desenho_tecnico_url ?? ""', porque: "semeia o rascunho do Sheet ANTIGO do Dev (oculto: SHEET_DEV_SOMENTE_LEITURA = false)" },
    { trecho: 'croqui_url: modelo.croqui_url ?? ""', porque: "idem" },
    { trecho: "desenho_tecnico_url: d.desenho_tecnico_url || null", porque: "payload de GRAVAÇÃO (Sheet antigo do Dev)" },
    { trecho: "croqui_url: d.croqui_url || null", porque: "idem" },
  ],
  "src/components/plan-tecido/OcPreview.tsx": [
    { trecho: 'useSignedUrl(path, "oc-tecido")', porque: "ANEXO do pedido da OC de tecido (NF/PDF no bucket oc-tecido) — não é foto de produto" },
  ],
};

/**
 * Arquivos que ainda escolhem foto à mão — a tarefa dona migra e TIRA da lista. (T0 §5.4 + furos §5.5b, sem os que a T1 já migrou e sem os que só têm
 * COMENTÁRIO: engine.ts, FotoPorCorSecao.tsx.) VAZIA ao fim da T5.
 */
const PENDENTES: ReadonlyArray<readonly [arquivo: string, tarefa: string]> = [
  // T2 — telas de produção/expedição que passam `fontes={[…]}` aos componentes compartilhados
  ["src/routes/_authenticated/expedicao.cq.index.tsx", "T2"],
  ["src/routes/_authenticated/pcp.servicos.index.tsx", "T2"],
  ["src/routes/_authenticated/entrada-saida.explosao.index.tsx", "T2"],
  ["src/routes/_authenticated/expedicao.cq.$modeloId.tsx", "T2"],
  ["src/routes/_authenticated/pcp.servicos.$modeloId.tsx", "T2"],
  ["src/routes/_authenticated/expedicao.direcionamento.$modeloId.tsx", "T2"],
  ["src/components/direcionamento/DirecionamentoLupa.tsx", "T2"],
  // T3 — Plan. Tecido (vaga/mix), Markup, Armário
  ["src/lib/plan-tecido/modelos-reais.ts", "T3"],
  ["src/components/plan-tecido/EditarMixDialog.tsx", "T3"],
  ["src/components/plan-tecido/ModelCard.tsx", "T3"],
  ["src/components/cadastro/markup/markup-data.ts", "T3"],
  ["src/components/armario/ArmarioMontagem.tsx", "T3"],
  // T4 — Produto Acabado/Importado (card, picker e OC) + bucket da OC de PI
  ["src/components/produto-acabado/ProdutoCard.tsx", "T4"],
  ["src/components/produto-acabado/ProdutoAcabadoSheet.tsx", "T4"],
  ["src/components/produto-acabado/shared.ts", "T4"],
  ["src/components/oc-p-acabado/itens.ts", "T4"],
  ["src/components/oc-p-acabado/ProdutoAcabadoPicker.tsx", "T4"],
  ["src/components/oc-p-importado/ProdutoImportadoPicker.tsx", "T4"],
  ["src/components/oc-p-importado/OcImpDialog.tsx", "T4"],
  // T5 — Sheet do Planejamento, kanbans, Lançamentos, Produto relacionado e as impressões (Ficha, Oficina, Explosão)
  ["src/components/planejamento/PlanejamentoDetail.tsx", "T5"],
  ["src/components/planejamento/ProdutoRelacionadoSetor.tsx", "T5"],
  ["src/routes/_authenticated/criacao.planejamento.tsx", "T5"],
  ["src/routes/_authenticated/criacao.desenvolvimento.tsx", "T5"],
  ["src/routes/_authenticated/expedicao.lancamentos.tsx", "T5"],
  ["src/components/producao/explosao/ExplosaoDetail.tsx", "T5"],
  ["src/components/producao/FichaTecnica.tsx", "T5"],
  ["src/routes/_authenticated/pcp.oficina.$modeloId.tsx", "T5"],
];

// ───────────────────────── scanner ─────────────────────────

/** Uma linha sem o COMENTÁRIO (ver o cabeçalho). Rastreia aspas/crase só para não cortar `//` de dentro de string; sem estado entre linhas. */
function semComentarioDeLinha(l: string): string {
  const t = l.trimStart();
  if (t.startsWith("//")) return "";
  let i = 0;
  if (t.startsWith("*/")) i = l.indexOf("*/") + 2; // fim de bloco com código depois
  else if (t.startsWith("*")) return ""; // miolo de JSDoc
  let out = "";
  let q: string | null = null;
  while (i < l.length) {
    const c = l[i];
    const n = l[i + 1];
    if (q) {
      out += c;
      if (c === "\\" && n !== undefined) { out += n; i += 2; continue; }
      if (c === q) q = null;
      i++;
      continue;
    }
    if (c === "/" && n === "*") {
      const fim = l.indexOf("*/", i + 2);
      if (fim < 0) break; // bloco que não fecha na linha: o resto da linha é comentário
      i = fim + 2;
      continue;
    }
    if (c === "/" && n === "/" && (i === 0 || /\s/.test(l[i - 1]))) break; // comentário de fim de linha
    if (c === '"' || c === "'" || c === "`") q = c;
    out += c;
    i++;
  }
  return out;
}

/** O texto sem comentários, linha a linha (mesmo índice de linha do arquivo). */
function semComentarios(txt: string): string[] {
  return txt.split("\n").map(semComentarioDeLinha);
}

function listarFontes(dir: string, out: string[]): void {
  for (const nome of readdirSync(dir)) {
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) {
      if (nome === "node_modules" || nome === "dist" || nome.startsWith(".")) continue;
      listarFontes(p, out);
    } else if (/\.(ts|tsx)$/.test(nome) && !/\.test\./.test(nome)) out.push(p);
  }
}

type Acerto = { arquivo: string; linha: number; literal: string; texto: string };
/** Um arquivo de `src/**` que o scanner LEU. `ignoradoPor` = a regra que o tira da conta (`fonte-unica` | `prefixo` da decisão A); o arquivo é lido MESMO ASSIM (controle de cobertura). */
type Varrido = { arquivo: string; lido: boolean; ignoradoPor: "fonte-unica" | "prefixo" | null; acertos: Acerto[] };

let varreduraCache: Varrido[] | null = null;

/** Lê TODO `src/**` (comentário fora; trechos da lista branca tirados da linha ANTES de procurar). A fonte única e os prefixos são lidos e ficam marcados `ignoradoPor`. */
function varrer(): Varrido[] {
  if (varreduraCache) return varreduraCache;
  const arquivos: string[] = [];
  listarFontes(join(ROOT, "src"), arquivos);
  varreduraCache = arquivos.map((abs) => {
    const arquivo = abs.slice(ROOT.length);
    const txt = readFileSync(abs, "utf8");
    const trechos = (LISTA_BRANCA_TRECHOS[arquivo] ?? []).map((t) => t.trecho);
    const achados: Acerto[] = [];
    semComentarios(txt).forEach((linha, i) => {
      let resto = linha;
      for (const t of trechos) resto = resto.split(t).join("");
      for (const literal of LITERAIS) if (resto.includes(literal)) achados.push({ arquivo, linha: i + 1, literal, texto: linha.trim().slice(0, 120) });
    });
    const ignoradoPor = arquivo === FONTE_UNICA ? "fonte-unica" : LISTA_BRANCA_PREFIXOS.some((p) => arquivo.startsWith(p)) ? "prefixo" : null;
    return { arquivo, lido: txt.length > 0, ignoradoPor, acertos: achados };
  });
  return varreduraCache;
}

/** Todo acerto dos LITERAIS que CONTA (fora a fonte única e os prefixos da decisão A). */
const acertos = (): Acerto[] => varrer().filter((v) => v.ignoradoPor === null).flatMap((v) => v.acertos);

const pendentesSet = new Set(PENDENTES.map(([a]) => a));

// ───────────────────────── testes ─────────────────────────

describe("anti-drift da foto — nenhuma tela escolhe foto à mão", () => {
  it("fora da fonte única, da lista branca e de PENDENTES não há acerto (use `fotoPrincipal`/`fontesDeProduto`/`fontesDaVaga` ou os componentes com `fonte`)", () => {
    const novos = acertos().filter((a) => !pendentesSet.has(a.arquivo));
    expect(novos.map((a) => `${a.arquivo}:${a.linha} [${a.literal}] ${a.texto}`), "escolha de foto à mão — migre para src/lib/foto-principal.ts").toEqual([]);
  });

  it("PENDENTES não repete arquivo, não colide com a lista branca e só cita T2–T5", () => {
    const arqs = PENDENTES.map(([a]) => a);
    expect(new Set(arqs).size).toBe(arqs.length);
    for (const a of arqs) {
      expect(LISTA_BRANCA_PREFIXOS.some((p) => a.startsWith(p)), a).toBe(false);
      expect(LISTA_BRANCA_TRECHOS[a], a).toBeUndefined();
    }
    for (const [, t] of PENDENTES) expect(["T2", "T3", "T4", "T5"]).toContain(t);
  });

  it("a lista branca por trecho: todo trecho ainda existe no arquivo (senão apague a linha) e traz a razão por escrito", () => {
    for (const [arquivo, trechos] of Object.entries(LISTA_BRANCA_TRECHOS)) {
      const txt = semComentarios(readFileSync(join(ROOT, arquivo), "utf8")).join("\n");
      for (const { trecho, porque } of trechos) {
        expect(txt.includes(trecho), `${arquivo}: trecho sumiu — ${trecho}`).toBe(true);
        expect(porque.length, `${arquivo}: ${trecho}`).toBeGreaterThan(3);
      }
    }
  });

  it("a fonte única existe e é onde a ordem do dono mora (modelo > croqui > desenho técnico > referência)", () => {
    const fonte = readFileSync(join(ROOT, FONTE_UNICA), "utf8");
    expect(fonte).toMatch(/export function fotoPrincipal/);
    expect(fonte).toMatch(/export const fontesDeProduto/);
    expect(fonte).toMatch(/export const fontesDaVaga/);
    expect(fonte).toMatch(/export const fonteParaCaminho/);
  });
});

describe("anti-drift da foto — cobertura do scanner (ele LEU o código)", () => {
  it("varreu centenas de arquivos de `src/**` (hoje ~930): sem isso, `acertos = 0` com PENDENTES vazia passaria no escuro", () => {
    const v = varrer();
    expect(v.length, "arquivos varridos").toBeGreaterThan(300);
    expect(v.every((x) => x.arquivo.startsWith("src/")), "só src/**").toBe(true);
    expect(v.filter((x) => x.lido).length, "arquivos com conteúdo lido").toBeGreaterThan(300);
  });

  it("CONTROLE: a fonte única entra na varredura (lida) e é ignorada pela REGRA de fonte única — não por falta de leitura; os prefixos da decisão A idem", () => {
    const fonte = varrer().find((x) => x.arquivo === FONTE_UNICA);
    expect(fonte, "src/lib/foto-principal.ts tem de estar entre os arquivos varridos").toBeDefined();
    expect(fonte!.lido).toBe(true);
    expect(fonte!.ignoradoPor).toBe("fonte-unica");
    expect(acertos().some((a) => a.arquivo === FONTE_UNICA)).toBe(false);
    const dosPrefixos = varrer().filter((x) => x.ignoradoPor === "prefixo");
    expect(dosPrefixos.length, "arquivos sob os prefixos da decisão A lidos e ignorados").toBeGreaterThan(0);
    expect(dosPrefixos.every((x) => x.lido)).toBe(true);
    // o resto da árvore NÃO é ignorado por regra (só a lista de PENDENTES decide o que ainda falta)
    expect(varrer().filter((x) => x.ignoradoPor === null).length).toBeGreaterThan(300);
  });
});

describe("anti-drift da foto — o scanner (comentário ignorado, código não)", () => {
  it("ignora comentário de linha, de bloco (`*`, `/*`, inline) e o fim de linha depois de ` //`", () => {
    const l = semComentarios(
      [
        "// fotos_modelo?.[0] ?? croqui",
        " * fotos_modelo[0] (JSDoc)",
        "/* fotos_modelo?.[0] */ const a = 1;",
        "const b = 2; /* .croqui_url || x */ const c = 3;",
        "const d = 4; // fotos_modelo?.[0]",
        "thumb_path?: string | null;     // 1ª foto do modelo (fotos_modelo[0]) p/ a miniatura",
      ].join("\n"),
    );
    expect(l.join("\n")).not.toMatch(/fotos_modelo|croqui_url/);
  });

  it("[M2] NÃO esconde código depois de `/* … */` no começo da linha, depois de `*/`, nem depois de `//` dentro de string", () => {
    const l = semComentarios(
      [
        "/* eslint-disable-next-line */ const a = m.fotos_modelo?.[0];",
        ' */ const b = m.fotos_modelo[0];',
        'const t = "a // b"; const c = m.fotos_modelo?.[0];',
        "const u = `http://x/${m.fotos_modelo?.[0]}`; // depois do ` // ` é comentário",
        "const d = 1; /* sem fim na linha m.croqui_url || x",
      ].join("\n"),
    );
    expect(l[0]).toContain("fotos_modelo?.[0]");
    expect(l[1]).toContain("fotos_modelo[0]");
    expect(l[2]).toContain("fotos_modelo?.[0]");
    expect(l[3]).toContain("fotos_modelo?.[0]");
    expect(l[3]).not.toContain("depois do");
    expect(l[4]).not.toContain("croqui_url"); // bloco que não fecha na linha: o resto é comentário
  });

  it("NÃO ignora código: `//` dentro de URL, JSX e uma expressão de verdade", () => {
    const l = semComentarios(
      [
        'const u = "https://x.test/" + modelo.fotos_modelo?.[0];',
        "{/* ok */}<img src={m.fotos_modelo[0]} />",
        "const cover = modelo.croqui_url || modelo.desenho_tecnico_url || null;",
      ].join("\n"),
    );
    expect(l[0]).toContain("fotos_modelo?.[0]");
    expect(l[1]).toContain("fotos_modelo[0]");
    expect(l[2]).toContain(".croqui_url ||");
  });

  it("a lista branca por trecho tira os acertos de cópia/gravação (modelo-shared, usePlanejamentoSave, ModeloDetailPanel, OcPreview) e os acertos restantes são exatamente os arquivos de PENDENTES (vale com a lista cheia E vazia)", () => {
    const todos = acertos();
    expect(new Set(todos.map((a) => a.arquivo)).size).toBe(pendentesSet.size); // 1 arquivo de PENDENTES = pelo menos 1 acerto (e nenhum fora da lista)
    expect(todos.some((a) => a.arquivo.endsWith("modelo-shared.ts"))).toBe(false);
    expect(todos.some((a) => a.arquivo.endsWith("usePlanejamentoSave.ts"))).toBe(false);
    expect(todos.some((a) => a.arquivo.endsWith("ModeloDetailPanel.tsx"))).toBe(false);
    expect(todos.some((a) => a.arquivo.endsWith("OcPreview.tsx"))).toBe(false);
  });
});

describe("anti-drift da foto — cada literal é pego (vale mesmo com PENDENTES vazia)", () => {
  it("todo literal da lista acerta numa linha de código sintética (e some se virar comentário)", () => {
    for (const literal of LITERAIS) {
      const codigo = `const x = foo.${literal} ?? null;`;
      expect(semComentarios(codigo).some((l) => l.includes(literal)), literal).toBe(true);
      expect(semComentarios(`// ${codigo}`).some((l) => l.includes(literal)), `${literal} (comentário)`).toBe(false);
    }
    expect(LITERAIS.length).toBe(15);
  });
});

describe("PENDENTES — a migrar nas T2–T5 (cada entrada sai da lista quando o arquivo migra; a lista chega VAZIA ao fim da T5)", () => {
  // 1 `it` REAL que vale com a lista cheia E vazia: com PENDENTES = [] o `describe` continua tendo teste (senão o vitest falha com "No test found in suite").
  it("toda entrada de PENDENTES existe e ainda tem acerto (migrou? tire da lista) — com a lista VAZIA passa: frente concluída", () => {
    const comAcerto = new Set(acertos().map((a) => a.arquivo));
    const sobrando = PENDENTES.filter(([a]) => !comAcerto.has(a)).map(([a, t]) => `${t}: ${a}`);
    expect(sobrando, "arquivo sem acerto (ou inexistente): tire de PENDENTES").toEqual([]);
  });
  for (const [arquivo, tarefa] of PENDENTES) it.todo(`${tarefa}: migrar ${arquivo.replace("src/", "")} para a fonte única de foto`);
});
