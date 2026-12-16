// E1 — REVISÃO FINAL, I2 (16/dez): as 2 perdas "em silêncio" do Salvar do Plan. Tecido que o dono mandou consertar ANTES da prévia (T9-M2 e T9-M3 do 1º ledger):
//   (a) a edição feita DURANTE o Salvar sumia (`onSuccess` zerava `dirty` e os slots tocados sempre);
//   (b) Criar vaga vazia / Replicar / assistente de pedido / SlotOcHint (todos via `ensureSaved`) morriam calados quando o Salvar prévio parava no diálogo da sobra (ou no "tirar todas as cores").
// O núcleo é PURO (`src/lib/plan-tecido/salvar-em-voo.ts`); a fiação do Sheet é conferida por asserções de fonte (como o resto do Plan. Tecido).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import {
  criarPortaoDoDialogo, desfechoDoSalvar, garantirSalvoComPortao, novoSalvarEmVoo, registrarEdicaoEmVoo, salvarAposConfirmar, type PortaoDoDialogo,
} from "@/lib/plan-tecido/salvar-em-voo";

const ler = (r: string) => readFileSync(resolve(__dirname, "../..", r), "utf8");
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

// ───────────────────────────────────────────── (a) edição durante o Salvar ─────────────────────────────────────────────
describe("desfechoDoSalvar — o que o onSuccess faz com `dirty` e com os slots tocados", () => {
  it("ninguém editou depois do payload: limpo (dirty cai; tocados e removidos zeram — o que foi gravado JÁ É a base)", () => {
    const voo = novoSalvarEmVoo(7);
    expect(desfechoDoSalvar(voo, 7)).toEqual({ limpo: true, tocados: new Set(), removidos: new Set() });
  });

  it("editou DURANTE o Salvar: dirty FICA e só o que foi mexido em voo segue tocado (o slot gravado antes não); removidos idem", () => {
    const voo = novoSalvarEmVoo(7);
    registrarEdicaoEmVoo(voo, { tocou: "slot-b" });
    registrarEdicaoEmVoo(voo, { removeu: "slot-c" });
    const r = desfechoDoSalvar(voo, 9); // o `patch` já subiu o contador (2 edições)
    expect(r.limpo).toBe(false);
    expect([...r.tocados]).toEqual(["slot-b"]);
    expect([...r.removidos]).toEqual(["slot-c"]);
  });

  it("slot removido em voo e que VOLTA em voo deixa de contar como removido; o mesmo slot mexido 2× conta 1×", () => {
    const voo = novoSalvarEmVoo(0);
    registrarEdicaoEmVoo(voo, { removeu: "x" });
    registrarEdicaoEmVoo(voo, { voltou: "x" });
    registrarEdicaoEmVoo(voo, { tocou: "y" });
    registrarEdicaoEmVoo(voo, { tocou: "y" });
    const r = desfechoDoSalvar(voo, 3);
    expect([...r.removidos]).toEqual([]);
    expect([...r.tocados]).toEqual(["y"]);
  });

  it("sem Salvar no ar (`voo` null) o registro é um no-op; o resultado devolvido é uma CÓPIA (zerar os refs depois não mexe nele)", () => {
    expect(() => registrarEdicaoEmVoo(null, { tocou: "a" })).not.toThrow();
    const voo = novoSalvarEmVoo(1);
    registrarEdicaoEmVoo(voo, { tocou: "a" });
    const r = desfechoDoSalvar(voo, 2);
    voo.tocados.clear();
    expect([...r.tocados]).toEqual(["a"]);
  });
});

// ───────────────────────────────────────────── (b) o portão da pergunta ─────────────────────────────────────────────
function cenario(o: { sujo?: boolean; salvar?: () => Promise<unknown>; pergunta?: () => boolean } = {}) {
  const portao = criarPortaoDoDialogo();
  const estado = { perguntaAberta: false, salvou: 0 };
  const salvar = o.salvar ?? (async () => { estado.salvou += 1; });
  return {
    portao, estado,
    garantir: () => garantirSalvoComPortao({ sujo: () => o.sujo ?? true, salvar, perguntaDoSalvar: o.pergunta ?? (() => estado.perguntaAberta), portao }),
    confirmar: (salvarNovo?: () => Promise<unknown>) => salvarAposConfirmar({ salvar: salvarNovo ?? (async () => { estado.salvou += 1; }), perguntaDoSalvar: o.pergunta ?? (() => estado.perguntaAberta), portao }),
  };
}
const aguardando = async (p: Promise<boolean>) => {
  let resolvido = false;
  void p.then(() => { resolvido = true; });
  await tick();
  return !resolvido;
};

describe("garantirSalvoComPortao — o `ensureSaved` que espera a pergunta", () => {
  it("plano limpo: true sem salvar; salvou: true", async () => {
    const limpo = cenario({ sujo: false });
    expect(await limpo.garantir()).toBe(true);
    expect(limpo.estado.salvou).toBe(0);
    const c = cenario();
    expect(await c.garantir()).toBe(true);
    expect(c.estado.salvou).toBe(1);
  });

  it("o Salvar falha por OUTRO motivo (nenhuma pergunta aberta): false, como sempre — sem esperar nada", async () => {
    const c = cenario({ salvar: async () => { throw new Error("rede"); } });
    expect(await c.garantir()).toBe(false);
    expect(c.portao.pendente()).toBe(false);
  });

  it("o Salvar PARA no diálogo da sobra: ESPERA; Confirmar salva e a ação SEGUE (true) — o bug era devolver false e a ação morrer calada", async () => {
    const c = cenario({ salvar: async () => { c.estado.perguntaAberta = true; throw new Error("SobraPendenteError"); } });
    const acao = c.garantir();
    expect(await aguardando(acao)).toBe(true); // ainda esperando a pessoa
    expect(c.portao.pendente()).toBe(true);
    c.estado.perguntaAberta = false;            // o diálogo fecha ao Confirmar
    await c.confirmar();
    expect(await acao).toBe(true);
    expect(c.estado.salvou).toBe(1);             // o Confirmar salvou de novo
    expect(c.portao.pendente()).toBe(false);
  });

  it("Cancelar o diálogo: a ação NÃO acontece (false) e nada é salvo", async () => {
    const c = cenario({ salvar: async () => { c.estado.perguntaAberta = true; throw new Error("SobraPendenteError"); } });
    const acao = c.garantir();
    await tick();
    c.estado.perguntaAberta = false;
    c.portao.resolver(false);                    // o `cancelarSobra`
    expect(await acao).toBe(false);
    expect(c.estado.salvou).toBe(0);
  });

  it("o Confirmar salva mas abre OUTRA pergunta (mais uma vaga com sobra): continua esperando; só o desfecho da 2ª resolve", async () => {
    const c = cenario({ salvar: async () => { c.estado.perguntaAberta = true; throw new Error("SobraPendenteError"); } });
    const acao = c.garantir();
    await tick();
    await c.confirmar(async () => { c.estado.perguntaAberta = true; throw new Error("SobraPendenteError (2ª)"); });
    expect(await aguardando(acao)).toBe(true);
    expect(c.portao.pendente()).toBe(true);
    c.estado.perguntaAberta = false;
    await c.confirmar();
    expect(await acao).toBe(true);
  });

  it("o Confirmar falha por outro motivo (rede, conflito): o desfecho é false — a ação não segue sobre um plano que não salvou", async () => {
    const c = cenario({ salvar: async () => { c.estado.perguntaAberta = true; throw new Error("SobraPendenteError"); } });
    const acao = c.garantir();
    await tick();
    c.estado.perguntaAberta = false;
    await c.confirmar(async () => { throw new Error("P0409"); });
    expect(await acao).toBe(false);
  });

  it("a pergunta que NÃO é do `ensureSaved` (o diálogo do 'Criar card(s)', origem criar) não é esperada: false na hora, como antes (o `conduzirCriarCards` cuida dela)", async () => {
    const c = cenario({ salvar: async () => { throw new Error("SobraPendenteError"); }, pergunta: () => false });
    expect(await c.garantir()).toBe(false);
    expect(c.portao.pendente()).toBe(false);
  });
});

describe("salvarAposConfirmar — sem ninguém esperando é o 'salva e segue' de sempre (nunca rejeita)", () => {
  it("salva uma vez; falha engolida (o `onError` do Salvar já mostrou o toast / abriu a pergunta)", async () => {
    const c = cenario();
    await c.confirmar();
    expect(c.estado.salvou).toBe(1);
    await expect(c.confirmar(async () => { throw new Error("x"); })).resolves.toBeUndefined();
  });

  it("vários esperando o mesmo portão recebem o MESMO desfecho", async () => {
    const portao: PortaoDoDialogo = criarPortaoDoDialogo();
    const a = portao.esperar();
    const b = portao.esperar();
    expect(portao.pendente()).toBe(true);
    portao.resolver(false);
    expect(await Promise.all([a, b])).toEqual([false, false]);
    expect(portao.pendente()).toBe(false);
    portao.resolver(true); // sem ninguém: no-op
  });
});

// ───────────────────────────────────────────── a fiação do Sheet (asserções de fonte) ─────────────────────────────────────────────
describe("PlanTecidoSheet — a fiação de (a) e (b)", () => {
  const sheet = ler("src/components/plan-tecido/PlanTecidoSheet.tsx");
  const sucesso = sheet.slice(sheet.indexOf("onSuccess: (res) => {"), sheet.indexOf("onError: async (e: any) => {"));
  const patch = sheet.slice(sheet.indexOf("const patch = (next0: PtArvore) => {"), sheet.indexOf("// solta o card numa lane"));

  it("(a) o mutationFn abre o Salvar em voo ANTES de ler a árvore do payload e o devolve ao onSuccess", () => {
    const mf = sheet.slice(sheet.indexOf("mutationFn: async () => {"), sheet.indexOf("onSuccess: (res) => {"));
    expect(mf).toContain("const voo = novoSalvarEmVoo(editSeqRef.current);");
    expect(mf).toContain("emVooRef.current = voo;");
    expect(mf.indexOf("emVooRef.current = voo;")).toBeLessThan(mf.indexOf("const arvoreAtual = arvoreLiveRef.current ?? arvore!;"));
    expect(mf).toContain("modeloIds: cards.map((c) => c.modelo_id), voo }");
  });

  it("(a) o onSuccess só derruba `dirty`/tocados quando NADA foi editado durante o Salvar; senão `dirty` fica e só o que foi mexido em voo segue tocado", () => {
    expect(sucesso).toContain("const desfecho = desfechoDoSalvar(res.voo, editSeqRef.current);");
    expect(sucesso).toContain("if (desfecho.limpo) {");
    // `setDirty(false)` aparece UMA vez e DENTRO do `if (desfecho.limpo)` (nunca incondicional, como antes)
    expect(sucesso.split("setDirty(false)").length - 1).toBe(1);
    expect(sucesso.indexOf("setDirty(false)")).toBeGreaterThan(sucesso.indexOf("if (desfecho.limpo) {"));
    expect(sucesso.indexOf("setDirty(false)")).toBeLessThan(sucesso.indexOf("confirmadosRef.current = new Set();"));
    expect(sucesso).toContain("touchedSlotIdsRef.current = desfecho.tocados;");
    expect(sucesso).toContain("removidasSlotIdsRef.current = desfecho.removidos;");
    expect(sucesso).toContain("if (emVooRef.current === res.voo) emVooRef.current = null;");
  });

  it("(a) o `patch` (único funil de edição local) conta a edição e avisa o Salvar em voo", () => {
    expect(patch).toContain("editSeqRef.current += 1;");
    expect(patch).toContain("registrarEdicaoEmVoo(emVooRef.current, { tocou: s.id });");
    expect(patch).toContain("registrarEdicaoEmVoo(emVooRef.current, { voltou: id });");
    expect(patch).toContain("registrarEdicaoEmVoo(emVooRef.current, { removeu: id });");
  });

  it("(b) o `ensureSaved` espera a pergunta do Salvar (sobra de origem 'salvar' ou 'tirar todas as cores') pelo portão", () => {
    const e = sheet.slice(sheet.indexOf("const ensureSaved = (): Promise<boolean> =>"), sheet.indexOf("// Guarda por-subcoleção (ago/2026)"));
    expect(e).toContain("garantirSalvoComPortao({");
    expect(e).toContain("sujo: () => dirtyRef.current,");
    expect(e).toContain("salvar: () => salvarMut.mutateAsync(),");
    expect(e).toContain("perguntaDoSalvar,");
    expect(e).toContain("portao: portaoDaPergunta,");
    expect(sheet).toContain('const perguntaDoSalvar = () => sobraDialogoRef.current?.origem === "salvar" || sobrescritaAbertaRef.current !== null;');
  });

  it("(b) Confirmar (sobra e 'tirar todas as cores') e Cancelar resolvem o portão; a pergunta do 'Criar card(s)' segue pelo `conduzirCriarCards`", () => {
    const c = sheet.slice(sheet.indexOf("const confirmarSobra = "), sheet.indexOf("// F8: \"vaga vazia PURA\""));
    expect(c).toContain("else if (portaoDaPergunta.pendente()) void salvarAposConfirmar({ salvar: () => salvarMut.mutateAsync(), perguntaDoSalvar, portao: portaoDaPergunta });");
    expect(c).toContain("else salvarMut.mutate();");
    expect(c.slice(c.indexOf("const cancelarSobra"))).toContain("portaoDaPergunta.resolver(false);");
    const esv = sheet.slice(sheet.indexOf("const confirmarEsvaziar = () => {"), sheet.indexOf("// Quem trava o card"));
    expect(esv).toContain("else salvarMut.mutate();");
    expect(esv).toContain("salvarAposConfirmar({ salvar: () => salvarMut.mutateAsync(), perguntaDoSalvar, portao: portaoDaPergunta })");
    // abrir/fechar a pergunta passa por UM setter que espelha o ref (`sobrescritaAbertaRef`); fechar por Cancelar/Esc (ref ainda cheia) = desfecho false; um `onOpenChange` depois do Confirmar (ref já limpa) não faz nada
    expect(sheet).toContain("const setSobrescritaPendentes = (v: { slotId: string; nome: string }[] | null) => { sobrescritaAbertaRef.current = v; setSobrescritaPendentesEstado(v); };");
    expect(sheet).toContain("if (e instanceof SobrescritaPendenteError) { setSobrescritaPendentes(e.lista); return; }");
    expect(sheet).toContain("onOpenChange={(o) => { if (!o) cancelarEsvaziar(); }}");
    expect(sheet).toContain("const cancelarEsvaziar = () => {");
    expect(esv).toContain("if (sobrescritaAbertaRef.current === null) return;");
  });

  it("(b) as 4 ações do §I2b seguem chamando `ensureSaved` (um ponto só cobre as 4): Criar vaga vazia, Replicar, assistente de pedido e o SlotOcHint", () => {
    expect(sheet.slice(sheet.indexOf("async function criarUmaVagaVazia"))).toContain("if (!(await ensureSaved())) return;");
    expect(sheet.slice(sheet.indexOf("async function confirmarReplicar"))).toContain("if (!(await ensureSaved())) return; // salva a ORIGEM antes");
    expect(sheet.slice(sheet.indexOf("prosseguirPedidoSelecao"))).toContain("if (!(await ensureSaved())) return;");
    expect(sheet).toContain("onEnsureSaved={ensureSaved}");
    expect(ler("src/components/plan-tecido/SlotOcHint.tsx")).toContain("onEnsureSaved");
  });
});
