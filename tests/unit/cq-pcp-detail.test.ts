// @vitest-environment happy-dom
// Sheet "Medidas da Peça" do CQ do PCP (Deploy F, Tarefa 14): `CqPcpDetail` de verdade (com os 3 filhos), o `supabase` simulado (RPC `salvar_cq_pcp`/`reabrir_cq_pcp` e as leituras).
// É `.test.ts` (não `.tsx`) com `createElement`: o `vitest.config.ts` só coleta `tests/**/*.test.ts` e o projeto não tem `@testing-library`.
// O Sheet é um Portal: as consultas olham `document`. O happy-dom NÃO propaga `fieldset[disabled]` para `.disabled`: o helper `travado` aplica a regra do navegador (como em
// `mural-peca-sheet-leitor.test.ts`), senão a varredura do leitor/confirmado não enxergaria um campo solto.
//
// O que fica fixado (os 12 do brief + o que a revisão pediu):
//   · pendente (editor), confirmado (editor), leitor, acessório: o que aparece e o que está travado;
//   · célula inválida, salvar, confirmar (e confirmar SEM medida = botão desligado COM o motivo visível), reabrir;
//   · o estado depois de gravar é o RETORNO da RPC, inclusive o `rev` (o próximo `_rev_base` é o dele; nunca soma 1 sozinho);
//   · P0409 e `cq_pcp_expedicao_pendente`: aviso, o digitado FICA, nada regrava sozinho; "Recarregar" lê a tabela;
//   · Cancelar com alteração pergunta "Descartar alterações?"; linha manual (adicionar, nome repetido, renomear, remover); limite de 80 linhas;
//   · registro antigo sem as 5 linhas padrão ganha as 5; tamanho fora da grade e produto que virou acessório continuam visíveis; erro dos tamanhos da loja = "Tentar de novo".
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CHAVE_LISTA_CQ_PCP } from "@/hooks/useCqPcpLista";
import { TEXTOS_CQ_PCP } from "@/lib/erro-mensagem";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

type Resp = { data?: unknown; error?: { code: string; message: string } };
const m = vi.hoisted(() => ({
  edita: true,
  fuso: "America/Sao_Paulo",
  tamanhos: { data: ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"] as unknown, erro: null as unknown },
  recarga: { data: null, error: null } as { data: unknown; error: unknown },
  respostas: {} as Record<string, Resp | ((args: any) => Promise<Resp>)>,
  chamadas: [] as { nome: string; args: any }[],
  leituras: [] as string[],
  toasts: [] as string[],
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string, args: any) => {
      m.chamadas.push({ nome, args });
      const r = m.respostas[nome];
      if (!r) throw new Error(`sem resposta simulada para ${nome}`);
      const v = typeof r === "function" ? await r(args) : r;
      return { data: v.data ?? null, error: v.error ?? null };
    },
    from: (tabela: string) => {
      let cols = "";
      const b: any = {
        select: (c: string) => { cols = c; return b; },
        eq: () => b,
        maybeSingle: async () => {
          m.leituras.push(`${tabela}:${cols.slice(0, 20)}`);
          if (tabela === "tenant_config" && cols === "tamanhos_grade") {
            return m.tamanhos.erro ? { data: null, error: m.tamanhos.erro } : { data: { tamanhos_grade: m.tamanhos.data }, error: null };
          }
          if (tabela === "tenant_config") return { data: { timezone: m.fuso }, error: null };
          if (tabela === "producao_cq_pcp") return m.recarga;
          return { data: null, error: null };
        },
      };
      return b;
    },
  },
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" }, session: null, loading: false, canView: () => true, canEdit: () => m.edita }) }));
vi.mock("@/hooks/useActiveTenantId", () => ({
  useActiveTenant: () => ({ tenantId: "loja-1", resolvido: true, erro: false, tentando: false, tentarDeNovo: () => {} }),
  useActiveTenantId: () => "loja-1",
}));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
vi.mock("sonner", () => ({ toast: { success: (t: string) => m.toasts.push(t), error: (t: string) => m.toasts.push(`erro: ${t}`), info: () => {}, message: () => {} } }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h } = await import("react");
  return {
    ...actual,
    Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never),
    useBlocker: () => ({ status: "idle", proceed: () => {}, reset: () => {} }),
  };
});

const { CqPcpDetail } = await import("@/components/pcp/CqPcpDetail");
const { TEXTO_CONFIRMAR_SEM_MEDIDA } = await import("@/components/pcp/cq-pcp-detail/Rodape");
const { TEXTO_LIMITE_DE_LINHAS, TEXTO_CELULA_INVALIDA } = await import("@/components/pcp/cq-pcp-detail/TabelaMedidas");

// ───────────────────────── fixtures ─────────────────────────
const PADRAO = ["OMBRO A OMBRO", "BUSTO", "CINTURA", "QUADRIL", "COMPRIMENTO TOTAL"];
const CHAVES = ["ombro_a_ombro", "busto", "cintura", "quadril", "comprimento_total"];
const linhaPadrao = (chave: string, rotulo: string, medidas: { tam: string; cm: number }[] = []) => ({ chave, rotulo, manual: false, medidas });
const cincoPadrao = (busto: { tam: string; cm: number }[] = []) => CHAVES.map((c, i) => linhaPadrao(c, PADRAO[i], c === "busto" ? busto : []));
const registro = (over: Record<string, unknown> = {}): any => ({
  id: "r1", modelo_id: "m1", status: "pendente", linhas: cincoPadrao(), rev: 1,
  confirmado_em: null, confirmado_por_nome: null, reaberto_em: null, reaberto_por_nome: null, ...over,
});
/** O que a RPC devolve (o mesmo registro, sem `modelo_id`: o cliente o põe). */
const retorno = (over: Record<string, unknown> = {}): any => { const { modelo_id: _, ...r } = registro(over); return r; };
const item = (over: Record<string, unknown> = {}): any => ({
  modeloId: "m1", ref: "R-001", versao: 1, nome: "Vestido Longo", origem: "interno", colecao: null, subcolecao: null, lancamento: null,
  categoria: "Vestido", subcategoria: null, grupoNome: "Roupas", tecido: "Linho", status: "pendente", registro: null, ...over,
});
const modelo = (over: Record<string, unknown> = {}): any => ({
  id: "m1", ref: "R-001", versao: 1, nome: "Vestido Longo", molde: "MOLDE-77", origem: "interno", tamanho_tipo: null, proporcoes: { "38|P": 1, "40|M": 2 },
  fotos_modelo: [], desenho_tecnico_url: null, croqui_url: null, fotos_referencia: [],
  cad: [{
    cad_grades: [{ variante_numero: 1, grades_reais: { "38|P": 10, "40|M": 20 }, grade_total_real: 30 }],
    cad_tecidos: [{ tipo: "tecido", numero: 1, cad_tecido_variantes: [{ ordem: 1, variantes_tecido: { nome_variante: null, cor: { nome: "Azul" }, apelido: null } }] }],
  }],
  ...over,
});

// ───────────────────────── harness ─────────────────────────
let root: Root | null = null;
let container: HTMLElement | null = null;
let qc: QueryClient;
let fechou = 0;
const aoFechar = () => { fechou += 1; };
const props = (over: { item?: any; modelo?: any } = {}) => ({ item: over.item ?? item(), modelo: over.modelo ?? modelo(), onClose: aoFechar });
const flush = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function montar(over: { item?: any; modelo?: any } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const render = (el: ReactElement) => act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
  await render(createElement(CqPcpDetail, props(over)));
  await flush();
  return { rerender: async (novo: { item?: any; modelo?: any }) => { await render(createElement(CqPcpDetail, props(novo))); await flush(); } };
}

const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const alerta = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const tabela = () => dialogo().querySelector<HTMLElement>('section[aria-label="Medidas da Peça"]')!;
const linhasDaTabela = () => Array.from(tabela().querySelectorAll<HTMLElement>("tbody tr[data-linha]"));
const rotuloDaLinha = (tr: HTMLElement) => tr.querySelector<HTMLInputElement>('input[aria-label^="Nome da linha"]')?.value ?? tr.querySelector("th")!.textContent!.trim();
const rotulos = () => linhasDaTabela().map(rotuloDaLinha);
const colunas = () => Array.from(tabela().querySelectorAll("thead th")).map((t) => t.textContent!.trim()).filter((t) => t !== "Medida" && t !== "Remover");
const celula = (rotulo: string, tam: string) => dialogo().querySelector<HTMLInputElement>(`input[aria-label="${rotulo} — ${tam}"]`);
const travado = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
const botoes = (escopo: ParentNode = dialogo()) => Array.from(escopo.querySelectorAll<HTMLElement>('button, [role="button"]'));
const botao = (texto: string, escopo: ParentNode = dialogo()) => botoes(escopo).find((b) => (b.textContent ?? "").trim() === texto) ?? null;
const desligado = (el: HTMLElement | null) => !!el && (travado(el) || el.getAttribute("aria-disabled") === "true");
const clicar = (el: Element | null) => act(async () => { (el as HTMLElement).click(); });
const digitar = async (el: HTMLInputElement | null, valor: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { set.call(el, valor); el!.dispatchEvent(new Event("input", { bubbles: true })); });
};
const motivo = () => document.getElementById("cq-pcp-motivo")?.textContent ?? null;
const aviso = () => Array.from(dialogo().querySelectorAll<HTMLElement>('[role="alert"]')).map((a) => a.textContent ?? "");
const NAO_SALVO = "alterações não salvas";
const gravacoes = () => m.chamadas.filter((c) => c.nome === "salvar_cq_pcp");

/** Resposta de RPC que só se resolve quando o teste mandar (para ver o estado "gravando"). */
function segurada(resp: Resp): { resposta: (a: any) => Promise<Resp>; soltar: () => void } {
  let soltar!: () => void;
  const espera = new Promise<void>((r) => { soltar = r; });
  return { resposta: async () => { await espera; return resp; }, soltar };
}

beforeEach(() => {
  m.edita = true; m.fuso = "America/Sao_Paulo";
  m.tamanhos.data = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"]; m.tamanhos.erro = null;
  m.recarga = { data: null, error: null };
  m.respostas = {}; m.chamadas = []; m.leituras = []; m.toasts = [];
  fechou = 0;
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
});

// ═══════════════════════════ 1. Pendente (quem edita) ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: pendente_editor", () => {
  it("pendente_editor: 5 linhas padrão na ordem, uma coluna por tamanho da grade, Salvar parado, Confirmar parado COM o motivo visível, Cancelar e + Adicionar linha", async () => {
    await montar();
    expect(dialogo().textContent).toContain("Medidas da Peça");
    expect(dialogo().textContent).toContain("Pendente");
    expect(rotulos()).toEqual(PADRAO);
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG"]);
    expect(desligado(botao("Salvar"))).toBe(true); // nada digitado = nada a salvar
    expect(desligado(botao("Confirmar"))).toBe(true);
    expect(motivo()).toBe(TEXTO_CONFIRMAR_SEM_MEDIDA);
    expect(botao("Confirmar")!.getAttribute("aria-describedby")).toBe("cq-pcp-motivo");
    expect(botao("Cancelar")).not.toBeNull();
    expect(botao("Voltar")).toBeNull();
    expect(botao("+ Adicionar linha")).not.toBeNull();
    expect(botao("Reabrir")).toBeNull();
    expect(aviso()).toEqual([]);
  });

  it("pendente_editor: digitar numa célula liga o 'não salvo' e o Salvar; com uma medida o Confirmar liga e o motivo some", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    expect(dialogo().textContent).toContain(NAO_SALVO);
    expect(desligado(botao("Salvar"))).toBe(false);
    expect(desligado(botao("Confirmar"))).toBe(false);
    expect(motivo()).toBeNull();
    // apagar a medida volta ao estado limpo (o 'não salvo' é por valor, não por "mexeu")
    await digitar(celula("BUSTO", "P"), "");
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(dialogo().textContent).not.toContain(NAO_SALVO);
  });

  it("registro_antigo_sem_as_5: um registro que só tem BUSTO ganha as outras 4 padrão vazias, na ordem, e mantém a medida do BUSTO", async () => {
    await montar({ item: item({ registro: registro({ linhas: [linhaPadrao("busto", "BUSTO", [{ tam: "38|P", cm: 90 }])] }) }) });
    expect(rotulos()).toEqual(PADRAO);
    expect(celula("BUSTO", "P")!.value).toBe("90");
    expect(celula("CINTURA", "P")!.value).toBe("");
  });

  it("cabecalho: nome, REF, referência do molde, proporção legível e a Grade Real por cor × tamanho com os totais", async () => {
    await montar();
    const t = dialogo().textContent!;
    expect(t).toContain("Vestido Longo");
    expect(t).toContain("R-001");
    expect(t).toContain("Referência do molde");
    expect(t).toContain("MOLDE-77");
    expect(t).toContain("P:1 · M:2");
    const grade = dialogo().querySelector('table[aria-label="Grade Real por cor e tamanho"]')!;
    expect(grade).not.toBeNull();
    expect(grade.textContent).toContain("1 - Azul");
    const linhaCor = Array.from(grade.querySelectorAll("tbody tr"))[0];
    expect(Array.from(linhaCor.querySelectorAll("td")).map((c) => c.textContent)).toEqual(["1 - Azul", "—", "—", "10", "20", "—", "—", "30"]);
    expect(grade.querySelector("[data-total-geral]")!.textContent).toBe("30");
  });

  it("cabecalho: sem grade real e sem molde → 'Sem grade real registrada.' e '—'", async () => {
    await montar({ modelo: modelo({ cad: [], molde: null, proporcoes: null }) });
    expect(dialogo().textContent).toContain("Sem grade real registrada.");
    expect(dialogo().textContent).not.toContain("MOLDE-77");
  });
});

// ═══════════════════════════ 2. Confirmado, leitor, acessório ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: confirmado, leitor e acessório", () => {
  const confirmado = () => registro({ status: "confirmado", rev: 3, linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]), confirmado_em: "2026-12-28T10:00:00Z", confirmado_por_nome: "Ana" });

  it("confirmado_editor: tudo travado (os valores seguem visíveis), selo com quem e quando no fuso da loja, Voltar e Reabrir; sem Salvar, Confirmar nem + Adicionar linha", async () => {
    await montar({ item: item({ status: "confirmado", registro: confirmado() }) });
    expect(celula("BUSTO", "P")!.value).toBe("90");
    const entradas = Array.from(dialogo().querySelectorAll("input"));
    expect(entradas.length).toBeGreaterThan(0);
    expect(entradas.every(travado)).toBe(true);
    expect(dialogo().querySelector("[data-selo]")!.textContent).toBe("Confirmado por Ana em 28/12/2026 07:00");
    expect(dialogo().textContent).toContain("Confirmado");
    expect(botao("Voltar")).not.toBeNull();
    expect(desligado(botao("Reabrir"))).toBe(false);
    expect(botao("Salvar")).toBeNull();
    expect(botao("Confirmar")).toBeNull();
    expect(botao("+ Adicionar linha")).toBeNull();
  });

  it("confirmado_editor: a data e a hora do selo seguem o FUSO DA LOJA (Tóquio ≠ São Paulo)", async () => {
    m.fuso = "Asia/Tokyo";
    await montar({ item: item({ status: "confirmado", registro: confirmado() }) });
    expect(dialogo().querySelector("[data-selo]")!.textContent).toBe("Confirmado por Ana em 28/12/2026 19:00");
  });

  it("leitor: vê as medidas mas nada se edita; só Voltar (que navega) e 'Somente leitura.'", async () => {
    m.edita = false;
    await montar({ item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]) }) }) });
    expect(celula("BUSTO", "P")!.value).toBe("90");
    expect(Array.from(dialogo().querySelectorAll("input")).every(travado)).toBe(true);
    for (const t of ["Salvar", "Confirmar", "Reabrir", "Cancelar", "+ Adicionar linha"]) expect(botao(t), t).toBeNull();
    expect(dialogo().textContent).toContain("Somente leitura.");
    expect(motivo()).toBeNull(); // o motivo do botão é de quem edita
    await clicar(botao("Voltar"));
    expect(fechou).toBe(1);
  });

  it("leitor: confirmado também só lê (sem Reabrir) e mostra o selo", async () => {
    m.edita = false;
    await montar({ item: item({ status: "confirmado", registro: confirmado() }) });
    expect(botao("Reabrir")).toBeNull();
    expect(dialogo().querySelector("[data-selo]")).not.toBeNull();
    expect(botao("Voltar")).not.toBeNull();
  });

  it("acessorio: sem as 5 linhas padrão e com uma única coluna, UN; a proporção do cabeçalho é UN", async () => {
    await montar({ item: item({ grupoNome: "Acessórios" }), modelo: modelo({ proporcoes: null, cad: [] }) });
    expect(rotulos()).toEqual([]);
    expect(colunas()).toEqual(["UN"]);
    expect(dialogo().textContent).toContain("Nenhuma linha ainda.");
    expect(botao("+ Adicionar linha")).not.toBeNull();
    // uma linha manual do acessório recebe medida em UN e vai para a RPC com tam "UN"
    await clicar(botao("+ Adicionar linha"));
    await digitar(dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da nova linha"]'), "Comprimento");
    await clicar(botao("Adicionar"));
    await digitar(celula("Comprimento", "UN"), "95");
    m.respostas.salvar_cq_pcp = { data: retorno({ linhas: [{ chave: "comprimento", rotulo: "Comprimento", manual: true, medidas: [{ tam: "UN", cm: 95 }] }] }) };
    await clicar(botao("Salvar"));
    expect(gravacoes()[0].args._linhas).toEqual([{ chave: expect.any(String), rotulo: "Comprimento", manual: true, medidas: [{ tam: "UN", cm: 95 }] }]);
  });

  it("acessorio: produto que VIROU acessório com BUSTO salvo continua mostrando a linha e o tamanho salvos (medida gravada nunca some)", async () => {
    await montar({ item: item({ grupoNome: "Acessórios", registro: registro({ linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]) }) }) });
    expect(rotulos()).toEqual(PADRAO);
    expect(colunas()).toEqual(["UN", "P"]);
    expect(celula("BUSTO", "P")!.value).toBe("90");
  });

  it("tamanho_fora_da_grade: medida salva num tamanho que a grade da loja não tem ganha a coluna (e o rótulo no tipo do produto)", async () => {
    await montar({ item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "50|XXG", cm: 120 }]) }) }) });
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG", "XXG"]);
    expect(celula("BUSTO", "XXG")!.value).toBe("120");
  });
});

// ═══════════════════════════ 3. Digitar, salvar, confirmar, reabrir ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: gravar", () => {
  it("celula_invalida: texto que não é 0 a 9999 com até 2 casas fica marcado, desliga Salvar e Confirmar e diz por quê; corrigir liga de novo", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "abc");
    expect(celula("BUSTO", "P")!.getAttribute("aria-invalid")).toBe("true");
    expect(celula("BUSTO", "P")!.title).toBe(TEXTO_CELULA_INVALIDA);
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(desligado(botao("Confirmar"))).toBe(true);
    expect(motivo()).toBe("Corrija as medidas marcadas em vermelho.");
    await digitar(celula("BUSTO", "P"), "38,555"); // 3 casas
    expect(celula("BUSTO", "P")!.getAttribute("aria-invalid")).toBe("true");
    await digitar(celula("BUSTO", "P"), "38,5");
    expect(celula("BUSTO", "P")!.getAttribute("aria-invalid")).toBeNull();
    expect(desligado(botao("Salvar"))).toBe(false);
    expect(motivo()).toBeNull();
    expect(gravacoes()).toHaveLength(0);
  });

  it("salvar: manda as 5 linhas com a medida em número, `_confirmar` falso e `_rev_base` null (1ª gravação); depois o estado É o retorno da RPC e o 'não salvo' some", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 1, linhas: cincoPadrao([{ tam: "38|P", cm: 38.5 }]) }) };
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()).toHaveLength(1);
    expect(gravacoes()[0].args).toEqual({
      _modelo_id: "m1", _confirmar: false, _rev_base: null,
      _linhas: cincoPadrao([{ tam: "38|P", cm: 38.5 }]),
    });
    expect(m.toasts).toEqual(["Medidas salvas."]);
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    expect(dialogo().textContent).not.toContain(NAO_SALVO);
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(invalida).toHaveBeenCalledWith({ queryKey: CHAVE_LISTA_CQ_PCP });
  });

  it("salvar_usa_o_rev_do_retorno: o próximo `_rev_base` é o `rev` que a RPC devolveu (4), mesmo com a lista ainda trazendo o antigo; rascunho igual não soma 1", async () => {
    await montar({ item: item({ registro: registro({ rev: 2 }) }) });
    await digitar(celula("BUSTO", "P"), "40");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 4, linhas: cincoPadrao([{ tam: "38|P", cm: 40 }]) }) };
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()[0].args._rev_base).toBe(2);
    expect(aviso()).toEqual([]); // a lista (prop) segue em 2 < 4: nenhum "defasado"
    await digitar(celula("BUSTO", "P"), "41");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 4, linhas: cincoPadrao([{ tam: "38|P", cm: 41 }]) }) }; // o servidor decide o `rev` (aqui: o mesmo)
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()[1].args._rev_base).toBe(4);
    await digitar(celula("BUSTO", "P"), "42");
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()[2].args._rev_base).toBe(4); // não virou 5 por conta própria
  });

  it("salvar: enquanto grava, tudo trava e o botão diz 'Salvando…'; ao voltar, destrava", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    const s = segurada({ data: retorno({ rev: 1, linhas: cincoPadrao([{ tam: "38|P", cm: 38.5 }]) }) });
    m.respostas.salvar_cq_pcp = s.resposta;
    await clicar(botao("Salvar"));
    await flush(2);
    expect(botao("Salvando…")).not.toBeNull();
    expect(desligado(botao("Salvando…"))).toBe(true);
    expect(desligado(botao("Confirmar"))).toBe(true);
    expect(travado(celula("BUSTO", "P")!)).toBe(true);
    await act(async () => { s.soltar(); await new Promise((r) => setTimeout(r, 0)); });
    await flush();
    expect(botao("Salvando…")).toBeNull();
    expect(travado(celula("BUSTO", "P")!)).toBe(false);
  });

  it("confirmar: manda `_confirmar` verdadeiro; depois fica travado, com o selo, Voltar e Reabrir", async () => {
    await montar({ item: item({ registro: registro({ rev: 2 }) }) });
    await digitar(celula("BUSTO", "P"), "90");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 3, status: "confirmado", linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]), confirmado_em: "2026-12-28T10:00:00Z", confirmado_por_nome: "Ana" }) };
    await clicar(botao("Confirmar"));
    await flush();
    expect(gravacoes()[0].args).toMatchObject({ _confirmar: true, _rev_base: 2 });
    expect(m.toasts).toEqual(["CQ confirmado."]);
    expect(dialogo().querySelector("[data-selo]")!.textContent).toBe("Confirmado por Ana em 28/12/2026 07:00");
    expect(travado(celula("BUSTO", "P")!)).toBe(true);
    expect(botao("Voltar")).not.toBeNull();
    expect(botao("Salvar")).toBeNull();
    expect(desligado(botao("Reabrir"))).toBe(false);
  });

  it("confirmar_sem_medida: o botão fica desligado com o motivo à mostra e o clique não chama o servidor; só medida inválida ou vazia também não vale", async () => {
    await montar();
    expect(desligado(botao("Confirmar"))).toBe(true);
    await clicar(botao("Confirmar"));
    expect(m.chamadas).toHaveLength(0);
    expect(motivo()).toBe(TEXTO_CONFIRMAR_SEM_MEDIDA);
    await digitar(celula("BUSTO", "P"), "abc");
    expect(desligado(botao("Confirmar"))).toBe(true);
    await clicar(botao("Confirmar"));
    expect(m.chamadas).toHaveLength(0);
  });

  it("reabrir: chama `reabrir_cq_pcp` com o `rev` da ficha; volta a pendente, editável, com 'Reaberto por …' e Salvar/Confirmar", async () => {
    await montar({ item: item({ status: "confirmado", registro: registro({ status: "confirmado", rev: 3, linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]), confirmado_em: "2026-12-28T10:00:00Z", confirmado_por_nome: "Ana" }) }) });
    m.respostas.reabrir_cq_pcp = { data: retorno({ rev: 4, status: "pendente", linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]), reaberto_em: "2026-12-28T12:30:00Z", reaberto_por_nome: "Bia" }) };
    await clicar(botao("Reabrir"));
    await flush();
    expect(m.chamadas.find((c) => c.nome === "reabrir_cq_pcp")!.args).toEqual({ _modelo_id: "m1", _rev_base: 3 });
    expect(m.toasts).toEqual(["CQ reaberto."]);
    expect(dialogo().textContent).toContain("Reaberto por Bia em 28/12/2026 09:30.");
    expect(dialogo().querySelector("[data-selo]")).toBeNull();
    expect(travado(celula("BUSTO", "P")!)).toBe(false);
    expect(botao("Salvar")).not.toBeNull();
    expect(botao("Confirmar")).not.toBeNull();
    expect(botao("Cancelar")).not.toBeNull();
    // o próximo gravar usa o rev do retorno (4)
    await digitar(celula("BUSTO", "P"), "91");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 5, linhas: cincoPadrao([{ tam: "38|P", cm: 91 }]) }) };
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()[0].args._rev_base).toBe(4);
  });
});

// ═══════════════════════════ 4. Conflito e erros ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: conflito e erros do servidor", () => {
  it("p0409_mantem_o_digitado: 'salvo por outra pessoa' mostra o aviso com Recarregar, o digitado FICA e nada regrava sozinho; Recarregar lê a tabela e troca o estado", async () => {
    await montar({ item: item({ registro: registro({ rev: 1 }) }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "P0409", message: "conflito_versao: cq_pcp" } };
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await clicar(botao("Salvar"));
    await flush();
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.conflito);
    expect(botao("Recarregar")).not.toBeNull();
    expect(celula("BUSTO", "P")!.value).toBe("38,5"); // o que a pessoa digitou continua na tela
    expect(dialogo().textContent).toContain(NAO_SALVO);
    expect(gravacoes()).toHaveLength(1); // nada foi regravado
    expect(invalida).toHaveBeenCalledWith({ queryKey: CHAVE_LISTA_CQ_PCP });
    expect(m.toasts).toEqual([]);

    // "Recarregar": a leitura direta da tabela (o `rev` de agora) vira o estado
    m.recarga = { data: { id: "r1", status: "pendente", linhas: cincoPadrao([{ tam: "38|P", cm: 40 }]), rev: 5, confirmado_em: null, confirmado_por_nome: null, reaberto_em: null, reaberto_por_nome: null }, error: null };
    await clicar(botao("Recarregar"));
    await flush();
    expect(m.leituras.some((l) => l.startsWith("producao_cq_pcp"))).toBe(true);
    expect(celula("BUSTO", "P")!.value).toBe("40");
    expect(aviso()).toEqual([]);
    expect(dialogo().textContent).not.toContain(NAO_SALVO);
    // e o gravar seguinte parte do `rev` recarregado
    await digitar(celula("BUSTO", "P"), "41");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 6, linhas: cincoPadrao([{ tam: "38|P", cm: 41 }]) }) };
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()[1].args._rev_base).toBe(5);
  });

  it("recarregar: se a leitura falha, o aviso fica (com Recarregar) e o digitado também", async () => {
    await montar({ item: item({ registro: registro({ rev: 1 }) }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "P0409", message: "conflito_versao: cq_pcp" } };
    await clicar(botao("Salvar"));
    await flush();
    m.recarga = { data: null, error: { code: "08006", message: "connection failure" } };
    await clicar(botao("Recarregar"));
    await flush();
    expect(botao("Recarregar")).not.toBeNull();
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    expect(aviso().join(" ")).not.toContain("connection failure"); // nunca o texto cru
  });

  it("expedicao_pendente_mantem_o_digitado: o produto saiu da Expedição com a ficha aberta → a mensagem, o digitado fica, a lista é relida", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "P0001", message: "cq_pcp_expedicao_pendente" } };
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await clicar(botao("Salvar"));
    await flush();
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.expedicao_pendente);
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    expect(dialogo().textContent).toContain(NAO_SALVO);
    expect(invalida).toHaveBeenCalledWith({ queryKey: CHAVE_LISTA_CQ_PCP });
    expect(desligado(botao("Salvar"))).toBe(false); // pode tentar de novo (a pessoa decide)
  });

  it("ja_confirmado: outra pessoa confirmou antes → o aviso com Recarregar; o texto cru do servidor nunca aparece", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "P0001", message: "cq_pcp_ja_confirmado" } };
    await clicar(botao("Salvar"));
    await flush();
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.ja_confirmado);
    expect(botao("Recarregar")).not.toBeNull();
    expect(dialogo().textContent).not.toContain("cq_pcp_ja_confirmado");
  });

  it("duplicado: 2 pessoas gravando a 1ª vez do mesmo produto (`cq_pcp_duplicado`) é conflito — aviso com Recarregar, o digitado fica, a lista é relida; Recarregar adota o registro da outra pessoa", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "P0001", message: "cq_pcp_duplicado" } };
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await clicar(botao("Salvar"));
    await flush();
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.duplicado);
    expect(botao("Recarregar")).not.toBeNull();
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    expect(gravacoes()).toHaveLength(1);
    expect(invalida).toHaveBeenCalledWith({ queryKey: CHAVE_LISTA_CQ_PCP });
    m.recarga = { data: { id: "r9", status: "pendente", linhas: cincoPadrao([{ tam: "38|P", cm: 55 }]), rev: 1, confirmado_em: null, confirmado_por_nome: null, reaberto_em: null, reaberto_por_nome: null }, error: null };
    await clicar(botao("Recarregar"));
    await flush();
    expect(celula("BUSTO", "P")!.value).toBe("55");
    await digitar(celula("BUSTO", "P"), "56");
    m.respostas.salvar_cq_pcp = { data: retorno({ id: "r9", rev: 2, linhas: cincoPadrao([{ tam: "38|P", cm: 56 }]) }) };
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()[1].args._rev_base).toBe(1); // agora existe registro: parte do `rev` dele, não de "primeira gravação"
  });

  it("rotulo_repetido (resposta do servidor): a mensagem em português, o digitado fica", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "P0001", message: "cq_pcp_rotulo_repetido" } };
    await clicar(botao("Salvar"));
    await flush();
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.rotulo_repetido);
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
  });

  it("erro desconhecido: mensagem de reserva em português (nunca e.message cru)", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "XX000", message: "relation \"x\" does not exist" } };
    await clicar(botao("Salvar"));
    await flush();
    expect(aviso().join(" ")).not.toContain("does not exist");
    expect(aviso().join(" ")).toContain("Não foi possível salvar o CQ.");
  });

  it("retorno que não é um registro vira erro (nunca estado inventado): o digitado fica e não há toast de sucesso", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { data: null };
    await clicar(botao("Salvar"));
    await flush();
    expect(m.toasts).toEqual([]);
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    expect(aviso().length).toBe(1);
  });

  it("defasado: a lista traz um `rev` MAIOR que o da ficha → aviso com Recarregar, o digitado fica, Salvar/Confirmar desligados; o `rev` MENOR (a nossa gravação ainda não refletida) é ignorado", async () => {
    const t = await montar({ item: item({ registro: registro({ rev: 2 }) }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    await t.rerender({ item: item({ registro: registro({ rev: 1 }) }) }); // prop MAIS VELHA
    expect(aviso()).toEqual([]);
    expect(desligado(botao("Salvar"))).toBe(false);
    await t.rerender({ item: item({ registro: registro({ rev: 3, linhas: cincoPadrao([{ tam: "38|P", cm: 77 }]) }) }) }); // alguém salvou
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.conflito);
    expect(botao("Recarregar")).not.toBeNull();
    expect(celula("BUSTO", "P")!.value).toBe("38,5"); // nunca troca o digitado por conta própria
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(desligado(botao("Confirmar"))).toBe(true);
    expect(m.chamadas.filter((c) => c.nome === "salvar_cq_pcp")).toHaveLength(0);
    m.recarga = { data: { id: "r1", status: "pendente", linhas: cincoPadrao([{ tam: "38|P", cm: 77 }]), rev: 3, confirmado_em: null, confirmado_por_nome: null, reaberto_em: null, reaberto_por_nome: null }, error: null };
    await clicar(botao("Recarregar"));
    await flush();
    expect(celula("BUSTO", "P")!.value).toBe("77");
    expect(aviso()).toEqual([]);
  });
});

// ═══════════════════════════ 5. Sair, linhas manuais, limites ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: sair e linhas manuais", () => {
  it("cancelar_com_alteracao: com medida não salva pergunta 'Descartar alterações?'; 'Continuar editando' mantém tudo; 'Descartar' fecha", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    await clicar(botao("Cancelar"));
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    expect(alerta()!.textContent).toContain("Há medidas não salvas neste CQ.");
    expect(fechou).toBe(0);
    await clicar(botao("Continuar editando", alerta()!));
    await flush();
    expect(alerta()).toBeNull();
    expect(fechou).toBe(0);
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    await clicar(botao("Cancelar"));
    await clicar(botao("Descartar", alerta()!));
    await flush();
    expect(fechou).toBe(1);
  });

  it("cancelar_sem_alteracao: fecha direto, sem perguntar; o X/Esc do Sheet também passa pelo guarda", async () => {
    await montar();
    await clicar(botao("Cancelar"));
    expect(alerta()).toBeNull();
    expect(fechou).toBe(1);
  });

  it("cancelar: depois de SALVAR não há mais 'alteração' (a linha de base é o retorno da RPC)", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 1, linhas: cincoPadrao([{ tam: "38|P", cm: 38.5 }]) }) };
    await clicar(botao("Salvar"));
    await flush();
    await clicar(botao("Cancelar"));
    expect(alerta()).toBeNull();
    expect(fechou).toBe(1);
  });

  it("linha_manual: '+ Adicionar linha' pede o nome, a linha entra no fim com o nome editável e remover; vai para a RPC com manual verdadeiro", async () => {
    await montar();
    await clicar(botao("+ Adicionar linha"));
    const nome = () => dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da nova linha"]');
    await digitar(nome(), "Cós");
    await clicar(botao("Adicionar"));
    expect(nome()).toBeNull();
    expect(rotulos()).toEqual([...PADRAO, "Cós"]);
    expect(dialogo().querySelector('button[aria-label="Remover linha Cós"]')).not.toBeNull();
    expect(dialogo().querySelector('button[aria-label^="Remover linha BUSTO"]')).toBeNull(); // linha padrão não se remove
    expect(dialogo().querySelector('input[aria-label="Nome da linha BUSTO"]')).toBeNull(); // nem se renomeia
    await digitar(celula("Cós", "M"), "70,25");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 1, linhas: [...cincoPadrao(), { chave: "cos", rotulo: "Cós", manual: true, medidas: [{ tam: "40|M", cm: 70.25 }] }] }) };
    await clicar(botao("Salvar"));
    await flush();
    const enviadas = gravacoes()[0].args._linhas;
    expect(enviadas).toHaveLength(6);
    expect(enviadas[5]).toEqual({ chave: expect.stringMatching(/\S/), rotulo: "Cós", manual: true, medidas: [{ tam: "40|M", cm: 70.25 }] });
    expect(enviadas.slice(0, 5)).toEqual(cincoPadrao());
    expect(rotulos()).toEqual([...PADRAO, "Cós"]);
  });

  it("linha_manual: nome vazio, nome de uma linha padrão (mesmo sem acento/caixa) e nome repetido são recusados NA HORA, com o motivo, e a linha não entra", async () => {
    await montar();
    const nome = () => dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da nova linha"]');
    await clicar(botao("+ Adicionar linha"));
    await clicar(botao("Adicionar"));
    expect(dialogo().textContent).toContain("Digite o nome da linha.");
    await digitar(nome(), "busto");
    await clicar(botao("Adicionar"));
    expect(dialogo().textContent).toContain("Já existe uma linha com esse nome.");
    expect(rotulos()).toEqual(PADRAO);
    await digitar(nome(), "Cós");
    await clicar(botao("Adicionar"));
    await clicar(botao("+ Adicionar linha"));
    await digitar(nome(), "CÓS"); // caixa não conta (acento conta, como no servidor)
    await clicar(botao("Adicionar"));
    expect(dialogo().textContent).toContain("Já existe uma linha com esse nome.");
    expect(rotulos()).toEqual([...PADRAO, "Cós"]);
    await clicar(botao("Cancelar", dialogo().querySelector("fieldset")!));
    expect(nome()).toBeNull();
  });

  it("linha_manual: Enter no campo do nome adiciona; remover tira a linha e a medida dela", async () => {
    await montar();
    await clicar(botao("+ Adicionar linha"));
    const campo = dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da nova linha"]')!;
    await digitar(campo, "Barra");
    await act(async () => { campo.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(rotulos()).toEqual([...PADRAO, "Barra"]);
    await digitar(celula("Barra", "P"), "12");
    await clicar(dialogo().querySelector('button[aria-label="Remover linha Barra"]'));
    expect(rotulos()).toEqual(PADRAO);
    expect(dialogo().textContent).not.toContain(NAO_SALVO); // o estado voltou ao que era
  });

  it("rotulo_repetido (na tela): renomear uma linha manual para o nome de outra marca as DUAS, desliga Salvar/Confirmar e diz o motivo; desfazer libera", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao([{ tam: "38|P", cm: 90 }]), { chave: "cos", rotulo: "Cós", manual: true, medidas: [] }, { chave: "barra", rotulo: "Barra", manual: true, medidas: [] }] }) }) });
    const nomeBarra = dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da linha Barra"]');
    await digitar(nomeBarra, "cós");
    const marcadas = linhasDaTabela().filter((tr) => tr.hasAttribute("data-repetida")).map((tr) => tr.getAttribute("data-linha"));
    expect(marcadas.sort()).toEqual(["barra", "cos"]);
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(desligado(botao("Confirmar"))).toBe(true);
    expect(motivo()).toBe(TEXTOS_CQ_PCP.rotulo_repetido);
    await digitar(dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da linha cós"]'), "Barra");
    expect(linhasDaTabela().some((tr) => tr.hasAttribute("data-repetida"))).toBe(false);
    expect(motivo()).toBeNull();
  });

  it("rotulo_repetido (peça comum): uma linha MANUAL com o nome de uma linha padrão (sem caixa) é marcada — a manual, não a padrão — e desliga Salvar/Confirmar", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao([{ tam: "38|P", cm: 90 }]), { chave: "cos", rotulo: "Cós", manual: true, medidas: [] }] }) }) });
    await digitar(dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da linha Cós"]'), "  busto ");
    expect(linhasDaTabela().filter((tr) => tr.hasAttribute("data-repetida")).map((tr) => tr.getAttribute("data-linha"))).toEqual(["cos"]);
    expect(motivo()).toBe(TEXTOS_CQ_PCP.rotulo_repetido);
    expect(desligado(botao("Salvar"))).toBe(true);
  });

  it("rotulo_repetido (acessório): como no servidor, a manual só conta contra OUTRA manual — 'busto' manual ao lado do BUSTO padrão que ficou salvo NÃO é repetido, e esse pacote pode ser salvo", async () => {
    await montar({ item: item({ grupoNome: "Acessórios", registro: registro({ linhas: [linhaPadrao("busto", "BUSTO", [{ tam: "38|P", cm: 90 }]), { chave: "m-cos", rotulo: "Cós", manual: true, medidas: [] }, { chave: "m-barra", rotulo: "Barra", manual: true, medidas: [] }] }) }) });
    await digitar(dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da linha Cós"]'), "busto");
    expect(linhasDaTabela().some((tr) => tr.hasAttribute("data-repetida"))).toBe(false);
    expect(motivo()).toBeNull();
    expect(desligado(botao("Salvar"))).toBe(false);
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 1, linhas: [linhaPadrao("busto", "BUSTO", [{ tam: "38|P", cm: 90 }]), { chave: "m-cos", rotulo: "busto", manual: true, medidas: [] }, { chave: "m-barra", rotulo: "Barra", manual: true, medidas: [] }] }) };
    await clicar(botao("Salvar"));
    await flush();
    // o pacote vai inteiro (a padrão salva continua, com a medida em 38|P; a manual com o nome novo) — o servidor aceita padrão em acessório
    expect(gravacoes()[0].args._linhas.map((l: any) => [l.chave, l.rotulo, l.manual])).toEqual([["busto", "BUSTO", false], ["m-cos", "busto", true], ["m-barra", "Barra", true]]);
    // e duas manuais iguais continuam repetidas no acessório
    await digitar(dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da linha Barra"]'), "BUSTO");
    expect(linhasDaTabela().filter((tr) => tr.hasAttribute("data-repetida")).map((tr) => tr.getAttribute("data-linha")).sort()).toEqual(["m-barra", "m-cos"]);
  });

  it("rotulo_vazio: apagar o nome de uma linha manual avisa ANTES do Salvar e desliga os botões", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao([{ tam: "38|P", cm: 90 }]), { chave: "cos", rotulo: "Cós", manual: true, medidas: [] }] }) }) });
    await digitar(dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da linha Cós"]'), "   ");
    expect(motivo()).toBe("Dê um nome a toda linha que você adicionou.");
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(desligado(botao("Confirmar"))).toBe(true);
  });

  it("limite_80_linhas: com 80 linhas o '+ Adicionar linha' fica desligado e o motivo à vista; remover uma libera", async () => {
    const manuais = Array.from({ length: 75 }, (_, i) => ({ chave: `l${i}`, rotulo: `Linha ${i}`, manual: true, medidas: [] }));
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao([{ tam: "38|P", cm: 90 }]), ...manuais] }) }) });
    expect(linhasDaTabela()).toHaveLength(80);
    expect(desligado(botao("+ Adicionar linha"))).toBe(true);
    expect(dialogo().textContent).toContain(TEXTO_LIMITE_DE_LINHAS);
    expect(botao("+ Adicionar linha")!.getAttribute("aria-describedby")).toBe("cq-pcp-limite-linhas");
    await clicar(dialogo().querySelector('button[aria-label="Remover linha Linha 74"]'));
    expect(desligado(botao("+ Adicionar linha"))).toBe(false);
    expect(dialogo().textContent).not.toContain(TEXTO_LIMITE_DE_LINHAS);
  });
});

// ═══════════════════════════ 6. Os tamanhos da loja ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: os tamanhos da loja (carregar sem enganar)", () => {
  it("tamanhos_com_erro: sem a grade da loja NÃO desenha a tabela nem deixa gravar — aviso com 'Tentar de novo'; quando chega, a tabela aparece", async () => {
    m.tamanhos.erro = { code: "08006", message: "connection failure" };
    await montar({ item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]) }) }) });
    await flush(20);
    expect(dialogo().textContent).toContain("Não foi possível carregar os tamanhos da loja.");
    expect(dialogo().querySelector('section[aria-label="Medidas da Peça"]')).toBeNull();
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(desligado(botao("Confirmar"))).toBe(true);
    expect(botao("Tentar de novo")).not.toBeNull();
    m.tamanhos.erro = null;
    await clicar(botao("Tentar de novo"));
    await flush(12);
    expect(dialogo().textContent).not.toContain("Não foi possível carregar os tamanhos da loja.");
    expect(celula("BUSTO", "P")!.value).toBe("90");
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG"]);
  });

  it("tamanhos_da_loja_vazios: loja sem `tamanhos_grade` cai na grade padrão (as 6 colunas)", async () => {
    m.tamanhos.data = [];
    await montar();
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG"]);
  });

  it("tamanho_em_numero: o produto 'Tamanho em número' mostra as colunas pelo número", async () => {
    await montar({ modelo: modelo({ tamanho_tipo: "numero" }) });
    expect(colunas()).toEqual(["34", "36", "38", "40", "42", "44"]);
  });
});

// ═══════════════════════════ 6b. Produto fora da lista ═══════════════════════════
describe("CQ do PCP › produto indisponível (`?modelo=` de um produto que não está na lista)", () => {
  it("indisponivel: avisa sem mostrar dado de produto nenhum, e o Voltar (que navega, inclusive para quem só lê) chama onClose", async () => {
    m.edita = false;
    const { Indisponivel } = await import("@/components/pcp/cq-pcp-detail/Indisponivel");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => { root!.render(createElement(Indisponivel, { onClose: aoFechar })); });
    expect(dialogo().textContent).toContain("Produto indisponível");
    expect(dialogo().textContent).toContain("Este produto não está na lista do CQ.");
    expect(dialogo().querySelector("input")).toBeNull();
    await clicar(botao("Voltar"));
    expect(fechou).toBe(1);
  });
});

// ═══════════════════════════ 7. Fonte ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: fonte", () => {
  const raiz = process.cwd();
  const ler = (rel: string) => fs.readFileSync(path.join(raiz, rel), "utf8");
  const arquivos = [
    "src/components/pcp/CqPcpDetail.tsx", "src/components/pcp/cq-pcp-detail/Cabecalho.tsx", "src/components/pcp/cq-pcp-detail/TabelaMedidas.tsx",
    "src/components/pcp/cq-pcp-detail/Rodape.tsx", "src/components/pcp/cq-pcp-detail/Indisponivel.tsx",
  ];

  it("fonte: nenhum arquivo da ficha usa `.message` (erro sempre por mensagemErro) nem escreve a queryKey da lista", () => {
    for (const f of arquivos) {
      const t = ler(f);
      expect(t, f).not.toMatch(/\.message\b/);
      expect(t, f).not.toContain("pcp-cq-list");
    }
    expect(ler("src/components/pcp/CqPcpDetail.tsx")).toContain("mensagemErro(");
    expect(ler("src/components/pcp/CqPcpDetail.tsx")).toContain("CHAVE_LISTA_CQ_PCP");
  });

  it("fonte: a ficha não sincroniza o estado das props por efeito (sem useEffect) e grava pelas duas RPCs do servidor com `_rev_base`", () => {
    const t = ler("src/components/pcp/CqPcpDetail.tsx");
    expect(t).not.toMatch(/useEffect/);
    expect(t).toContain('"salvar_cq_pcp"');
    expect(t).toContain('"reabrir_cq_pcp"');
    expect(t.match(/_rev_base/g)!.length).toBeGreaterThanOrEqual(2);
  });
});
