/**
 * Campos obrigatórios em 2 níveis (Deploy E, item a) — Task 10B: a TELA do "o card não sai da coluna com obrigatório vazio" (D9).
 * Aqui só a conta pura das telas: textos da faixa/nota/toast, o selo "o que falta", o "Mover para…" (chave ligada e desligada) e o plano de mover direto.
 * A conta do limite em si é a da Task 7 (`obrigatorios-saida-kanban.test.ts`); o banco, tests/integration/obrig-anti-drift.test.ts.
 */
import { describe, it, expect } from "vitest";
import { lerKanbanAutoConfig, type KanbanAutoConfig } from "@/lib/kanban-auto";
import {
  dropBloqueado, labelsCondicoes, notaMoverPara, proximaFalta, textoCardRestauracao, textoFaixaDrop, textoParaSairDaEtapa, textoPreenchaAntes, toastDoMover,
  type RestauracaoCard,
} from "@/lib/kanban-auto-ui";
import { mensagemErro } from "@/lib/erro-mensagem";
import { lerObrigConfig, type ObrigConfig } from "@/lib/obrigatorios/regra";
import { derivarComObrig, destinoDropComObrig, limiteDoModelo, type ModeloObrig } from "@/lib/obrigatorios/saida-kanban";
import { gateDaDerivacao, OBRIG_VAZIA, obrigDecidivel } from "@/lib/obrigatorios/gate";
import { opcoesMoverAuto, planoMoverEtapa } from "@/components/planejamento/planejamento-detail/ficha/etapa-mover";
import { opcoesMoverHoje } from "@/components/planejamento/planejamento-detail/ficha/etapa-kanban";
import { GATE_CASOS, FLUXO_GATE, REQS_GATE } from "../fixtures/kanban-auto-casos";

// ───────────────────────── montagem (a mesma da Task 7) ─────────────────────────
function kanban(fluxo: string[], reqs: Record<string, string[]>, extra: Record<string, unknown> = {}): KanbanAutoConfig {
  return lerKanbanAutoConfig({
    kanban_automatico: true,
    status_kanban: fluxo.map((k) => ({ key: k, label: k })),
    kanban_requisitos: reqs,
    kanban_requisitos_excecoes: {},
    revenda_kanban_colunas: [],
    revenda_kanban_requisitos: {},
    ...extra,
  });
}
/** a..e, todas automáticas (exigem a condição `x`), menos as de `manuais`. */
function fluxoAE(manuais: string[] = [], extra: Record<string, unknown> = {}): KanbanAutoConfig {
  const fl = ["a", "b", "c", "d", "e"];
  return kanban(fl, Object.fromEntries(fl.filter((k) => !manuais.includes(k)).map((k) => [k, ["x"]])), extra);
}
const obrig = (colunas: Record<string, string>): ObrigConfig => lerObrigConfig({ obrig_colunas: { proprio: colunas, comprado: {} } }, Object.keys(colunas));
const card = (status: string | null, extra: Partial<ModeloObrig> = {}): ModeloObrig => ({ origem: "interno", status_desenvolvimento: status, ordem_criacao_enviada: true, lancado: false, ...extra });
const NCM_VAZIO = { x: true, ncm_preenchido: false };
const NCM_OK = { x: true, ncm_preenchido: true };
const cols = (cfg: KanbanAutoConfig) => cfg.status_kanban;
const FALTAM = ["ncm_preenchido", "categoria_definida"];
const bloqueio = (faltando: string[], status: string | null = "b") => ({ acao: "bloquear_obrigatorio" as const, status, faltando });

describe("obrigatórios × tela do kanban — textos", () => {
  const cfg = fluxoAE();
  it("textos: a faixa, a nota do 'Mover para…' e o toast dizem o campo; dropBloqueado = true", () => {
    const d = bloqueio(FALTAM);
    expect(dropBloqueado(d)).toBe(true);
    expect(textoFaixaDrop(d, "d", cols(cfg))).toBe("Para sair desta etapa, preencha: NCM, Categoria.");
    expect(notaMoverPara(d)).toEqual({ texto: "Preencha antes: NCM, Categoria.", bloqueada: true, desabilitada: true });
    expect(toastDoMover(d, "d", cols(cfg), "b", false)).toEqual({ tipo: "error", texto: "Para sair desta etapa, preencha: NCM, Categoria." });
  });
  it("o texto é o MESMO da recusa do banco (mensagemErro de obrigatorios_faltando_mover): faixa, toast e erro nunca discordam", () => {
    const erro = { code: "P0001", message: "obrigatorios_faltando_mover: 00000000-0000-0000-0000-000000000001=ncm_preenchido,categoria_definida" };
    expect(mensagemErro(erro, "Erro ao mover o card")).toBe(textoParaSairDaEtapa(FALTAM));
  });
  it("sem campo na lista não inventa nome (e os outros bloqueios seguem escolhíveis, sem 'desabilitada')", () => {
    expect(textoParaSairDaEtapa([])).toBe("Há campos obrigatórios vazios. Nada foi movido.");
    expect(textoPreenchaAntes([])).toBe("Preencha antes os campos obrigatórios.");
    expect(notaMoverPara({ acao: "bloquear_faltando", status: null, faltando: ["x"] })).toEqual({ texto: "falta 1 dado", bloqueada: true });
    expect(notaMoverPara({ acao: "bloquear_ja_cumprida", status: null, faltando: [] }).desabilitada).toBeUndefined();
  });
});

describe("obrigatórios × tela do kanban — selo 'o que falta'", () => {
  it("proxima_falta_no_limite: card parado no limite mostra o campo obrigatório que falta (a conta de hoje, sobre a derivação COM o teto)", () => {
    const cfg = fluxoAE();
    const d = derivarComObrig(card("a"), cfg, obrig({ ncm_preenchido: "c" }), NCM_VAZIO);
    expect(d).toMatchObject({ alvo: "c", faltando: ["ncm_preenchido"] });
    // com o limite, o MESMO rótulo curto da faixa e do toast ("NCM", não "NCM preenchido" do catálogo do kanban)
    const lim = limiteDoModelo(card("a"), cfg, obrig({ ncm_preenchido: "c" }), NCM_VAZIO);
    expect(proximaFalta(d, lim)).toBe("falta NCM");
    expect(textoParaSairDaEtapa(d.faltando)).toContain("NCM");
    // sem o limite (quem não o tem) a conta de hoje segue igual: rótulo do catálogo do kanban
    expect(proximaFalta(d)).toBe(`falta ${labelsCondicoes(["ncm_preenchido"])[0]}`);
    // preenchido: sem teto, sem falta
    const ok = derivarComObrig(card("a"), cfg, obrig({ ncm_preenchido: "c" }), NCM_OK);
    expect(proximaFalta(ok, limiteDoModelo(card("a"), cfg, obrig({ ncm_preenchido: "c" }), NCM_OK))).toBeNull();
  });
  it("selo_limite_na_ultima_coluna (preocupação 5): o limite é a ÚLTIMA coluna, a derivação não é recortada e o campo só vem do limite: o selo mostra o campo, com o rótulo curto", () => {
    const cfg = fluxoAE();
    const ob = obrig({ ncm_preenchido: "e" });
    for (const st of ["a", "e"]) {
      const m = card(st);
      const d = derivarComObrig(m, cfg, ob, NCM_VAZIO);
      // a derivação não carrega o campo (nada a recortar): é por isso que `proximaFalta` precisa do limite
      expect(d, st).toMatchObject({ alvo: "e", primeiraFalha: null, faltando: [] });
      expect(proximaFalta(d), `${st} sem o limite`).toBeNull();
      const lim = limiteDoModelo(m, cfg, ob, NCM_VAZIO);
      expect(lim).toEqual({ limite: "e", faltam: ["ncm_preenchido"] });
      expect(proximaFalta(d, lim), st).toBe("falta NCM");
    }
    // preenchido: nada
    const m = card("e");
    expect(proximaFalta(derivarComObrig(m, cfg, ob, NCM_OK), limiteDoModelo(m, cfg, ob, NCM_OK))).toBeNull();
    // 2 campos: na ordem do catálogo (Categoria vem antes de NCM), "+N" como no selo de sempre
    const ob2 = obrig({ ncm_preenchido: "e", categoria_definida: "e" });
    const c2 = { x: true, ncm_preenchido: false, categoria_definida: false };
    expect(proximaFalta(derivarComObrig(m, cfg, ob2, c2), limiteDoModelo(m, cfg, ob2, c2))).toBe("falta Categoria +1");
  });
  it("selo_limite: a última coluna MANUAL não é 'parado no limite' (o card para antes dela), e o card fixado segue com o selo de fixado", () => {
    const cfg = fluxoAE(["e"]); // e manual e última
    const ob = obrig({ ncm_preenchido: "e" });
    const m = card("d");
    const d = derivarComObrig(m, cfg, ob, NCM_VAZIO);
    expect(d).toMatchObject({ alvo: "d", primeiraFalha: null, fixado: false });
    expect(proximaFalta(d, limiteDoModelo(m, cfg, ob, NCM_VAZIO))).toBeNull();
    const fx = card("e");
    const dfx = derivarComObrig(fx, cfg, ob, NCM_VAZIO);
    expect(dfx.fixado).toBe(true);
    expect(proximaFalta(dfx, limiteDoModelo(fx, cfg, ob, NCM_VAZIO))).toBeNull();
  });
  it("selo_limite: falta de REQUISITO do kanban continua com o rótulo do catálogo, mesmo com o limite na mão", () => {
    const cfg = fluxoAE();
    const ob = obrig({ ncm_preenchido: "e" });
    const m = card("a");
    const c = { x: false, ncm_preenchido: false };
    const d = derivarComObrig(m, cfg, ob, c);
    expect(d.primeiraFalha).toBe("a");
    expect(proximaFalta(d, limiteDoModelo(m, cfg, ob, c))).toBe(`falta ${labelsCondicoes(["x"])[0]}`);
    expect(proximaFalta(d, limiteDoModelo(m, cfg, ob, c))).toBe(proximaFalta(d));
  });
  it("o quadro do Desenvolvimento passa o limite do card ao selo", () => {
    const quadro = readFileSync("src/routes/_authenticated/criacao.desenvolvimento.tsx", "utf-8");
    expect(quadro).toMatch(/proximaFalta\(d, limiteDoModelo\(modeloKanban\(m\), kanbanCfg, obrigQuadro, condDe\(m\.id\)\)\)/);
  });
  it("sem config (ou ainda carregando/com erro) o selo é o de hoje", () => {
    const cfg = fluxoAE();
    const d = derivarComObrig(card("a"), cfg, obrigDecidivel({ cfg: obrig({ ncm_preenchido: "c" }), pronto: false, erro: false }), NCM_VAZIO);
    expect(d.alvo).toBe("e");
    expect(obrigDecidivel({ cfg: obrig({ ncm_preenchido: "c" }), pronto: true, erro: true })).toBe(OBRIG_VAZIA);
  });
});

describe("obrigatórios × tela do kanban — o 'Mover para…' e o arraste", () => {
  it("soltar_no_teto_mostra_o_campo (I-1): card fixado NO teto ou DEPOIS dele, soltar sobre automática = texto do campo; coluna manual anterior = livre", () => {
    // fluxo a, m(manual), b(manual), c, d, e — o card fica fixado em b (manual) com o NCM exigido a partir de b
    const cfg = kanban(["a", "m", "b", "c", "d", "e"], { a: ["x"], c: ["x"], d: ["x"], e: ["x"] });
    const ob = obrig({ ncm_preenchido: "b" });
    for (const fixadoEm of ["b", "d"]) {
      // card fixado em d (depois do teto b): d é automática no fluxo, então use uma coluna manual de verdade depois do teto
      const cfgM = fixadoEm === "b" ? cfg : kanban(["a", "m", "b", "c", "d", "e"], { a: ["x"], c: ["x"], e: ["x"] });
      const m = card(fixadoEm);
      const d = destinoDropComObrig(m, cfgM, ob, NCM_VAZIO, "a");
      expect(d, `fixado em ${fixadoEm}`).toEqual(bloqueio(["ncm_preenchido"], fixadoEm));
      expect(dropBloqueado(d)).toBe(true);
      expect(textoFaixaDrop(d, "a", cols(cfgM))).toBe("Para sair desta etapa, preencha: NCM.");
      expect(toastDoMover(d, "a", cols(cfgM), fixadoEm, true)?.texto).toBe("Para sair desta etapa, preencha: NCM.");
      expect(notaMoverPara(d)).toEqual({ texto: "Preencha antes: NCM.", bloqueada: true, desabilitada: true });
      const op = opcoesMoverAuto({ modelo: m, statusEfetivo: fixadoEm, cfg: cfgM, cond: NCM_VAZIO, obrig: ob }).find((o) => o.key === "a")!;
      expect(op).toMatchObject({ nota: "Preencha antes: NCM.", bloqueada: true, desabilitada: true });
      // voltar para a coluna MANUAL anterior segue livre (é `fixar`)
      expect(destinoDropComObrig(m, cfgM, ob, NCM_VAZIO, "m").acao).toBe("fixar");
      const opM = opcoesMoverAuto({ modelo: m, statusEfetivo: fixadoEm, cfg: cfgM, cond: NCM_VAZIO, obrig: ob }).find((o) => o.key === "m")!;
      expect(opM.bloqueada).toBe(false);
      expect(opM.desabilitada).toBeUndefined();
      // nenhuma coluna do fluxo cai num `nada` calado enquanto falta o campo
      for (const c of cols(cfgM)) {
        if (c.key === fixadoEm) continue;
        const dd = destinoDropComObrig(m, cfgM, ob, NCM_VAZIO, c.key);
        expect(dd.acao, `${fixadoEm} → ${c.key}`).not.toBe("nada");
      }
    }
    // preenchido o NCM, o mesmo gesto solta o card
    expect(destinoDropComObrig(card("b"), cfg, ob, NCM_OK, "a").acao).toBe("soltar");
  });

  it("teto_manual_selo_e_mover (R6): para na automática antes da manual exigida; a manual livre; as depois dela bloqueadas com o campo", () => {
    const cfg = fluxoAE(["c"]); // c manual
    const ob = obrig({ ncm_preenchido: "c" });
    const m = card("b");
    const d = derivarComObrig(m, cfg, ob, NCM_VAZIO);
    expect(d).toMatchObject({ alvo: "b", fixado: false, faltando: ["ncm_preenchido"] });
    expect(proximaFalta(d, limiteDoModelo(m, cfg, ob, NCM_VAZIO))).toBe("falta NCM");
    const op = (k: string) => opcoesMoverAuto({ modelo: m, statusEfetivo: "b", cfg, cond: NCM_VAZIO, obrig: ob }).find((o) => o.key === k)!;
    expect(destinoDropComObrig(m, cfg, ob, NCM_VAZIO, "c").acao).toBe("fixar");
    expect(op("c").bloqueada).toBe(false);
    expect(op("c").desabilitada).toBeUndefined();
    for (const k of ["d", "e"]) {
      const dd = destinoDropComObrig(m, cfg, ob, NCM_VAZIO, k);
      expect(textoFaixaDrop(dd, k, cols(cfg))).toBe("Para sair desta etapa, preencha: NCM.");
      expect(op(k)).toMatchObject({ nota: "Preencha antes: NCM.", bloqueada: true, desabilitada: true });
    }
  });

  it("em_reprovado_alem_do_teto_desabilitada (MENOR 1): card em Reprovado escolhe coluna além do teto = desabilitada com a nota; até o teto = livre", () => {
    const cfg = kanban(["a", "b", "c", "mm", "reprovado"], { a: ["x"], b: ["x"], c: ["x"] }); // mm manual
    const ob = obrig({ ncm_preenchido: "b" });
    const m = card("reprovado");
    const ops = opcoesMoverAuto({ modelo: m, statusEfetivo: "reprovado", cfg, cond: NCM_VAZIO, obrig: ob });
    const op = (k: string) => ops.find((o) => o.key === k)!;
    for (const k of ["c", "mm"]) expect(op(k), k).toMatchObject({ nota: "Preencha antes: NCM.", bloqueada: true, desabilitada: true });
    for (const k of ["a", "b"]) expect(op(k).desabilitada, k).toBeUndefined();
    // com o campo preenchido nada fica desabilitado
    expect(opcoesMoverAuto({ modelo: m, statusEfetivo: "reprovado", cfg, cond: NCM_OK, obrig: ob }).some((o) => o.desabilitada)).toBe(false);
  });

  it("sem obrig (ainda carregando, com erro ou chave sem lista) as opções são as de hoje", () => {
    const cfg = fluxoAE();
    const sem = opcoesMoverAuto({ modelo: card("a"), statusEfetivo: "a", cfg, cond: NCM_VAZIO });
    const vazio = opcoesMoverAuto({ modelo: card("a"), statusEfetivo: "a", cfg, cond: NCM_VAZIO, obrig: OBRIG_VAZIA });
    expect(sem).toEqual(vazio);
    expect(sem.some((o) => o.desabilitada)).toBe(false);
  });
});

describe("obrigatórios × tela do kanban — chave DESLIGADA (mover direto)", () => {
  const off = fluxoAE([], { kanban_automatico: false });
  const ob = obrig({ ncm_preenchido: "c" });
  const base = { modeloId: "m1", origem: "interno", cfg: off, cond: NCM_VAZIO };

  it("plano_mover_direto_bloqueado: além do limite não devolve plano de update; até o limite, voltar e Reprovado seguem", () => {
    const m = card("b");
    expect(planoMoverEtapa({ ...base, para: "d", modelo: m, obrig: ob })).toEqual({ tipo: "bloqueado_obrig", faltando: ["ncm_preenchido"] });
    expect(planoMoverEtapa({ ...base, para: "c", modelo: m, obrig: ob }).tipo).toBe("update");
    expect(planoMoverEtapa({ ...base, para: "a", modelo: m, obrig: ob }).tipo).toBe("update");
    // sem a config pronta (modelo/obrig ausentes) = o plano de hoje; o campo preenchido também
    expect(planoMoverEtapa({ ...base, para: "d" }).tipo).toBe("update");
    expect(planoMoverEtapa({ ...base, para: "d", cond: NCM_OK, modelo: m, obrig: ob }).tipo).toBe("update");
  });
  it("chave ligada: o plano segue sendo a RPC (o servidor decide); a trava local é só da chave desligada", () => {
    expect(planoMoverEtapa({ ...base, cfg: fluxoAE(), para: "e", modelo: card("b"), obrig: ob }).tipo).toBe("rpc");
  });
  it("opcoesMoverHoje: o destino além do limite sai desabilitado com a nota; sem modelo/obrig, a lista de hoje", () => {
    const ops = opcoesMoverHoje({ origem: "interno", statusEfetivo: "b", cfg: off, cond: NCM_VAZIO, modelo: card("b"), obrig: ob });
    expect(ops.find((o) => o.key === "d")).toMatchObject({ nota: "Preencha antes: NCM.", bloqueada: true, desabilitada: true });
    expect(ops.find((o) => o.key === "c")!.desabilitada).toBeUndefined();
    expect(ops.find((o) => o.key === "a")!.desabilitada).toBeUndefined();
    expect(opcoesMoverHoje({ origem: "interno", statusEfetivo: "b", cfg: off, cond: NCM_VAZIO }).some((o) => o.desabilitada)).toBe(false);
  });
});

describe("obrigatórios × tela do kanban — o gate por posição (REF, Enviar à Explosão) continua o de hoje", () => {
  for (const g of GATE_CASOS) {
    it(`${g.nome}: sem config = o gate de hoje`, () => {
      const cfg = kanban(FLUXO_GATE, REQS_GATE, { kanban_automatico: g.ligado });
      const m = card(g.status, { status_planejamento: g.plan ?? null });
      expect(gateDaDerivacao(g.ligado, derivarComObrig(m, cfg, OBRIG_VAZIA, g.cond), g.status, g.plan ?? null)).toBe(g.esperado);
    });
  }
  it("com o limite, o gate é o do banco (herda o teto): o card que o campo vazio segura em c não 'está' em e", () => {
    const cfg = fluxoAE();
    const ob = obrig({ ncm_preenchido: "c" });
    expect(gateDaDerivacao(true, derivarComObrig(card("a"), cfg, OBRIG_VAZIA, NCM_VAZIO), "a")).toBe("e");
    expect(gateDaDerivacao(true, derivarComObrig(card("a"), cfg, ob, NCM_VAZIO), "a")).toBe("c");
  });
});

// ───────────────────────── anti-drift: nenhuma tela chama a derivação SEM o teto ─────────────────────────
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** As CHAMADAS (não menções) a `derivarModelo(`, `destinoDrop(` e `statusParaGate(`: tira os comentários de linha e de bloco (inclusive as linhas de JSDoc que começam com `*`) e as linhas de `import`. */
function chamadasSemTeto(texto: string): string[] {
  const semBloco = texto.replace(/\/\*[\s\S]*?\*\//g, " ");
  const achados: string[] = [];
  for (const linha of semBloco.split("\n")) {
    if (/^\s*\*/.test(linha) || /^\s*import\b/.test(linha)) continue;
    const codigo = linha.replace(/\/\/.*$/, "");
    for (const m of codigo.matchAll(/\b(derivarModelo|destinoDrop|statusParaGate)\s*\(/g)) achados.push(m[1]);
  }
  return achados;
}
function arquivosSrc(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...arquivosSrc(p));
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
describe("obrigatórios × tela do kanban — o diálogo da restauração (card capado pelo teto)", () => {
  const cfg = fluxoAE();
  const base: RestauracaoCard = { modelo_id: "m1", nome: "Vestido", ref: "R1", de: "e", para: "c", movido_manual_depois: false };
  it("capado: 'fica em <coluna> — falta: <campos>' no lugar de 'de → para' (o `para` já vem capado do banco)", () => {
    const c: RestauracaoCard = { ...base, capado: true, faltam: ["ncm_preenchido", "categoria_definida"] };
    expect(textoCardRestauracao(c, cols(cfg), "a")).toBe("fica em c — falta: NCM, Categoria");
  });
  it("capado com 'movido à mão depois': o sufixo se mantém", () => {
    const c: RestauracaoCard = { ...base, capado: true, faltam: ["ncm_preenchido"], movido_manual_depois: true };
    expect(textoCardRestauracao(c, cols(cfg), "a")).toBe("fica em c — falta: NCM (movido à mão depois)");
  });
  it("capado sem a lista (null, [] ou ausente): diz que faltam campos, sem '— falta:' pendurado", () => {
    for (const faltam of [null, [], undefined]) {
      const t = textoCardRestauracao({ ...base, capado: true, faltam }, cols(cfg), "a");
      expect(t, String(faltam)).toBe("fica em c — faltam campos obrigatórios");
      expect(t).not.toMatch(/falta:\s*$/);
    }
  });
  it("sem `capado` (payload das Etapas PL, de antes, ou capado:false): exatamente o 'de → para' de hoje", () => {
    expect(textoCardRestauracao(base, cols(cfg), "a")).toBe("e → c");
    expect(textoCardRestauracao({ ...base, capado: false, faltam: [] }, cols(cfg), "a")).toBe("e → c");
    expect(textoCardRestauracao({ ...base, capado: false, faltam: ["ncm_preenchido"], movido_manual_depois: true }, cols(cfg), "a")).toBe("e → c (movido à mão depois)");
    // `de`/`para` nulos caem na 1ª coluna, como o diálogo sempre fez
    expect(textoCardRestauracao({ ...base, de: null, para: null }, cols(cfg), "a")).toBe("a → a");
  });
  it("o diálogo usa a função (nenhuma conta de coluna fica solta no JSX)", () => {
    const dlg = readFileSync("src/components/admin/KanbanAutomaticoDialog.tsx", "utf-8");
    expect(dlg).toMatch(/textoCardRestauracao\(c, cols, primeira\)/);
    expect(dlg).not.toMatch(/labelDaColuna\(c\.de/);
  });
});

describe("obrigatórios × tela do kanban — sem_chamador_sem_teto (anti-drift)", () => {
  it("o próprio teste ignora comentário e import e conta código de verdade", () => {
    expect(chamadasSemTeto("// destinoDrop(x)\n")).toEqual([]);
    expect(chamadasSemTeto("/**\n * statusParaGate(\n */\nconst a = 1;\n")).toEqual([]);
    expect(chamadasSemTeto("/* derivarModelo(a) */ const b = 2;\n")).toEqual([]);
    expect(chamadasSemTeto("import { destinoDrop } from \"x\";\n")).toEqual([]);
    expect(chamadasSemTeto("const d = destinoDrop(x);\n")).toEqual(["destinoDrop"]);
    expect(chamadasSemTeto("const g = statusParaGate (a, b);\n")).toEqual(["statusParaGate"]);
    expect(chamadasSemTeto("const g = destinoDropComObrig(x);\n")).toEqual([]);
  });
  it("fora de kanban-auto.ts, src/lib/obrigatorios/, src/lib/corvo/ e etapas-pl-config.ts (outro quadro) nenhum arquivo de src chama as 3 funções sem o teto", () => {
    const livres = (p: string) => p === "src/lib/kanban-auto.ts" || p === "src/lib/etapas-pl-config.ts" || p.startsWith("src/lib/obrigatorios/") || p.startsWith("src/lib/corvo/");
    const maus: string[] = [];
    for (const arq of arquivosSrc("src")) {
      if (livres(arq)) continue;
      const achados = chamadasSemTeto(readFileSync(arq, "utf-8"));
      if (achados.length) maus.push(`${arq}: ${[...new Set(achados)].join(", ")}`);
    }
    expect(maus).toEqual([]);
  });
});

describe("obrigatórios × tela do kanban — a ficha, o 'Mover para…' dos cartões e o quadro leem a MESMA config", () => {
  const ler = (p: string) => readFileSync(p, "utf-8");
  it("useFichaKanban devolve obrig/obrigPronto/obrigErro e deriva COM o teto; useSeloMoverLote e o quadro idem", () => {
    const ficha = ler("src/components/planejamento/planejamento-detail/ficha/useFichaKanban.ts");
    expect(ficha).toMatch(/obrig: obrigEstado\.cfg, obrigPronto: obrigEstado\.pronto, obrigErro: obrigEstado\.erro/);
    expect(ficha).toMatch(/derivarComObrig\(modeloObrig, kanbanCfg, obrigDecidivel\(obrigEstado\), cond\)/);
    expect(ficha).toMatch(/status_planejamento: statusPlanejamento/);
    expect(ler("src/hooks/useSeloMover.ts")).toMatch(/obrigDecidivel\(useObrigConfig\(/);
    const quadro = ler("src/routes/_authenticated/criacao.desenvolvimento.tsx");
    expect(quadro).toMatch(/condicoesProntas \? obrigDecidivel\(obrigEstado\) : OBRIG_VAZIA/);
    expect(quadro).toMatch(/derivarComObrig\(modeloKanban\(m\)/);
    expect(quadro).toMatch(/destinoDropComObrig\(modeloKanban\(m\)/);
  });
});
