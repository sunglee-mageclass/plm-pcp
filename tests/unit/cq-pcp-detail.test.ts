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
// Rodada 1 da correção (revisão da T14): o Voltar do NAVEGADOR com medida não salva pergunta "Descartar alterações?" (`useBlocker` capturado: `shouldBlockFn` + `status`/`proceed`/`reset`
// controláveis, e o `onClose` do teste faz o papel do roteador); coluna extra que não some; cabeçalho completo; varredura exata do leitor; toast de erro; acessibilidade (descrição da célula inválida,
// rótulo estável da linha renomeável).
// Rodada 1 da Tarefa 16: o caminho da célula da linha MANUAL é por posição (`cq:m<n>:<tamanho>`: o nome digitado nunca vai no caminho) e a ficha avisa e trava o gravar quando o produto SAI da lista
// (`saiuDaLista`, prop da rota; o digitado fica; Cancelar fecha, com "Descartar alterações?" se houver digitação).
// Tarefa 15 (presença e setas ao vivo): `useColabRegistro`, `ColabPresenceOverlay` e `CursoresDoRegistro` são SIMULADOS (o de verdade abre canal no Supabase); o teste confere o que o Sheet passa a eles
// (canal, tabela, filtro, registro, scope = o corpo que rola, campo focado), o que mostra de quem está junto e que o aviso "outra pessoa salvou" convive com o digitado.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CHAVE_LISTA_CQ_PCP } from "@/hooks/useCqPcpLista";
import { TEXTOS_CQ_PCP } from "@/lib/erro-mensagem";
import { canalDoRegistro, MAX_CHAVE, PREFIXO_CAMPO } from "@/lib/colab/ancora-dom";
import { elementoDoPath } from "@/lib/colab/colab-field-path";
import { CQ_PCP_LIMITES } from "@/lib/cq-pcp";
import { lerAncora } from "@/lib/mural/cursor";
import { resolverTopico } from "@/lib/realtime/topico";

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
  /** A URL da foto que `useFotoUrl` devolve (`null` = sem foto: o zoom não existe). */
  foto: null as string | null,
  /** O `useBlocker` simulado: guarda o ÚLTIMO argumento (o `shouldBlockFn` troca quando `dirty` muda) e o `status` que o roteador diria; `proceed`/`reset` o devolvem a "idle" como o roteador. */
  blocker: { arg: null as any, status: "idle" as "idle" | "blocked", proceeds: 0, resets: 0 },
  /** Presença ao vivo simulada (Tarefa 15): as chamadas ao `useColabRegistro`, quem está junto, e as props do overlay e das setas a cada desenho. */
  colab: { chamadas: [] as any[], presentes: [] as { userId: string; nome: string; campoFocado: string | null }[], overlays: [] as any[], cursores: [] as any[], ordem: [] as string[] },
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
vi.mock("@/hooks/useColabRegistro", () => ({
  useColabRegistro: (o: any) => { m.colab.chamadas.push(o); return { presentes: m.colab.presentes, presenceKey: "u1::aba" }; },
}));
vi.mock("@/components/shared/ColabPresenceOverlay", () => ({ ColabPresenceOverlay: (p: any) => { m.colab.overlays.push(p); m.colab.ordem.push("anel"); return null; } }));
vi.mock("@/components/shared/CursoresDoRegistro", () => ({ CursoresDoRegistro: (p: any) => { m.colab.cursores.push(p); m.colab.ordem.push("setas"); return null; } }));
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: () => null }));
vi.mock("@/hooks/useFotoUrl", () => ({ useFotoUrl: () => ({ url: m.foto, carregando: false }) }));
vi.mock("sonner", () => ({ toast: { success: (t: string) => m.toasts.push(t), error: (t: string) => m.toasts.push(`erro: ${t}`), info: () => {}, message: () => {} } }));
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  const { createElement: h, useReducer } = await import("react");
  return {
    ...actual,
    Link: (p: { to?: string; children?: unknown }) => h("a", { href: p.to }, p.children as never),
    useBlocker: (arg: unknown) => {
      const [, redesenhar] = useReducer((n: number) => n + 1, 0); // o roteador de verdade redesenha quem usa o blocker quando o status muda
      m.blocker.arg = arg;
      return {
        status: m.blocker.status,
        proceed: () => { m.blocker.proceeds += 1; m.blocker.status = "idle"; redesenhar(); },
        reset: () => { m.blocker.resets += 1; m.blocker.status = "idle"; redesenhar(); },
      };
    },
  };
});

const { CqPcpDetail } = await import("@/components/pcp/CqPcpDetail");
const { TEXTO_CONFIRMAR_SEM_MEDIDA, TEXTO_CORRIJA_MEDIDAS, TEXTO_SAIU_DA_LISTA } = await import("@/components/pcp/cq-pcp-detail/Rodape");
const { TEXTO_LIMITE_DE_LINHAS, TEXTO_CELULA_INVALIDA, caminhoColabDaCelula: caminhoColab } = await import("@/components/pcp/cq-pcp-detail/TabelaMedidas");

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
type Sobre = { item?: any; modelo?: any; onClose?: () => void; saiuDaLista?: boolean };
const props = (over: Sobre = {}) => ({ item: over.item ?? item(), modelo: over.modelo ?? modelo(), onClose: over.onClose ?? aoFechar, saiuDaLista: over.saiuDaLista ?? false });
const flush = async (n = 8) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function montar(over: Sobre = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  const render = (el: ReactElement) => act(async () => { root!.render(createElement(QueryClientProvider, { client: qc }, el)); });
  await render(createElement(CqPcpDetail, props(over)));
  await flush();
  return { rerender: async (novo: Sobre) => { await render(createElement(CqPcpDetail, props(novo))); await flush(); } };
}

const dialogo = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const alerta = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const tabela = () => dialogo().querySelector<HTMLElement>('section[aria-label="Medidas da Peça"]')!;
const linhasDaTabela = () => Array.from(tabela().querySelectorAll<HTMLElement>("tbody tr[data-linha]"));
const rotuloDaLinha = (tr: HTMLElement) => tr.querySelector<HTMLInputElement>('input[aria-label^="Nome da linha"]')?.value ?? tr.querySelector("th")!.textContent!.trim();
const rotulos = () => linhasDaTabela().map(rotuloDaLinha);
const colunas = () => Array.from(tabela().querySelectorAll("thead th")).map((t) => t.textContent!.trim()).filter((t) => t !== "Medida" && t !== "Remover");
const celula = (rotulo: string, tam: string) => dialogo().querySelector<HTMLInputElement>(`input[aria-label="${rotulo} — ${tam}"]`);
/** O campo do nome de uma linha MANUAL, pela CHAVE da linha (o rótulo do campo é estável: "Nome da linha manual N", pela posição entre as manuais — não muda a cada tecla). */
const campoNome = (chave: string) => dialogo().querySelector<HTMLInputElement>(`tr[data-linha="${chave}"] input[aria-label^="Nome da linha manual"]`);
const travado = (el: Element) => /^(BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && ((el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null);
const botoes = (escopo: ParentNode = dialogo()) => Array.from(escopo.querySelectorAll<HTMLElement>('button, [role="button"]'));
const botao = (texto: string, escopo: ParentNode = dialogo()) => botoes(escopo).find((b) => (b.textContent ?? "").trim() === texto) ?? null;
/** O nome do controle: `aria-label`, senão o texto, senão o `data-testid` (o zoom da foto não tem texto). */
const nomeDe = (el: Element) => el.getAttribute("aria-label") || (el.textContent ?? "").trim() || el.getAttribute("data-testid") || "";
/** Os controles HABILITADOS na ficha agora (a varredura do leitor, no padrão de `planejamento-leitor-navega`): form-controls não travados (`disabled` ou dentro de `fieldset[disabled]`) + todo `[role="button"]` sem `aria-disabled`. */
const habilitados = (escopo: ParentNode = document): string[] =>
  [
    ...Array.from(escopo.querySelectorAll("button, input, select, textarea, [role='combobox'], [contenteditable='true'], a[href]")).filter((e) => !travado(e)),
    ...Array.from(escopo.querySelectorAll('[role="button"]:not([aria-disabled="true"])')),
  ].map(nomeDe);
const desligado = (el: HTMLElement | null) => !!el && (travado(el) || el.getAttribute("aria-disabled") === "true");
const clicar = (el: Element | null) => act(async () => { (el as HTMLElement).click(); });
const digitar = async (el: HTMLInputElement | null, valor: string) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => { set.call(el, valor); el!.dispatchEvent(new Event("input", { bubbles: true })); });
};
const motivo = () => document.getElementById("cq-pcp-motivo")?.textContent ?? null;
/** O valor (`dd`) do campo `rotulo` (`dt`) do cabeçalho da ficha; `null` se o campo não existe. */
const valorDe = (rotulo: string): string | null => {
  const dt = Array.from(dialogo().querySelectorAll("dt")).find((e) => (e.textContent ?? "").trim() === rotulo);
  return dt?.nextElementSibling?.tagName === "DD" ? dt.nextElementSibling.textContent : null;
};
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
  m.foto = null;
  m.blocker.arg = null; m.blocker.status = "idle"; m.blocker.proceeds = 0; m.blocker.resets = 0;
  m.colab.chamadas = []; m.colab.presentes = []; m.colab.overlays = []; m.colab.cursores = []; m.colab.ordem = [];
  fechou = 0;
});
afterEach(() => {
  act(() => { root?.unmount(); });
  root = null; container?.remove(); container = null;
  document.body.textContent = "";
});

// ═══════════════════════════ 1. Pendente (quem edita) ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: pendente_editor", () => {
  it("cabecalho: o dd de 'Referência do molde' traz o molde; a 'Proporção' NÃO é mais um campo do bloco de cima (mora na Grade Real)", async () => {
    await montar();
    expect(valorDe("Referência do molde")).toBe("MOLDE-77");
    expect(valorDe("Proporção")).toBeNull();
    expect(dialogo().querySelectorAll("dt")).toHaveLength(3); // Nome, REF, Referência do molde
  });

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

  it("cabecalho: nome, REF, referência do molde e a Grade Real por cor × tamanho com os totais", async () => {
    await montar();
    const t = dialogo().textContent!;
    expect(t).toContain("Vestido Longo");
    expect(t).toContain("R-001");
    expect(t).toContain("Referência do molde");
    expect(t).toContain("MOLDE-77");
    expect(t).not.toContain("P:1 · M:2"); // o texto pronto "P:1 · M:2" saiu: a proporção é uma linha da Grade Real (abaixo)
    const grade = dialogo().querySelector('table[aria-label="Grade Real por cor e tamanho"]')!;
    expect(grade).not.toBeNull();
    expect(grade.textContent).toContain("1 - Azul");
    const linhaCor = Array.from(grade.querySelectorAll("tbody tr"))[0];
    expect(Array.from(linhaCor.querySelectorAll("td")).map((c) => c.textContent)).toEqual(["1 - Azul", "—", "—", "10", "20", "—", "—", "30"]);
    expect(grade.querySelector("[data-total-geral]")!.textContent).toBe("30");
  });

  it("cabecalho: sem grade real e sem molde → 'Sem grade real registrada.' e '—'; sem grade não há linha de proporção (nem o campo antigo)", async () => {
    await montar({ modelo: modelo({ cad: [], molde: null }) }); // a proporção do produto existe, mas não há tabela para mostrá-la: só leitura, caso raro
    expect(dialogo().textContent).toContain("Sem grade real registrada.");
    expect(dialogo().textContent).not.toContain("MOLDE-77");
    expect(valorDe("Referência do molde")).toBe("—"); // o campo existe e diz que está vazio
    expect(valorDe("Proporção")).toBeNull();
    expect(dialogo().querySelector("[data-proporcao]")).toBeNull();
    expect(dialogo().textContent).not.toContain("P:1 · M:2");
  });

  it("cabecalho: molde só com espaços também é '—'", async () => {
    await montar({ modelo: modelo({ molde: "   " }) });
    expect(valorDe("Referência do molde")).toBe("—");
  });

  // Ajuste da prévia (29/dez): a proporção por tamanho vira a 1ª linha da Grade Real, entre os títulos e as variantes (cores).
  describe("proporção na Grade Real", () => {
    const gradeReal = () => dialogo().querySelector<HTMLTableElement>('table[aria-label="Grade Real por cor e tamanho"]')!;
    const linhaProporcao = () => gradeReal().querySelector<HTMLTableRowElement>("tr[data-proporcao]");
    const textos = (tr: Element | null) => Array.from(tr?.querySelectorAll("td, th") ?? []).map((c) => c.textContent!.trim());

    it("a linha 'Proporção' fica DEPOIS dos títulos e ANTES das cores, com o peso na coluna do tamanho e '—' onde não há peso (e no Total)", async () => {
      await montar();
      const tr = linhaProporcao();
      expect(tr).not.toBeNull();
      const linhas = Array.from(gradeReal().querySelectorAll("tr"));
      const titulos = linhas.find((l) => l.querySelector("th") !== null)!;
      const cor1 = gradeReal().querySelector("tbody tr")!;
      expect(linhas.indexOf(titulos)).toBeLessThan(linhas.indexOf(tr!)); // abaixo dos títulos
      expect(linhas.indexOf(tr!)).toBeLessThan(linhas.indexOf(cor1)); // acima da 1ª variante
      expect(linhas.indexOf(tr!)).toBe(linhas.indexOf(titulos) + 1); // colada nos títulos
      expect(textos(tr)).toEqual(["Proporção", "—", "—", "1", "2", "—", "—", "—"]); // PPP PP P M G GG | Total
      expect(textos(titulos)).toEqual(["Cor", "PPP", "PP", "P", "M", "G", "GG", "Total"]); // os títulos seguem iguais
    });

    it("não vira variante nem muda a conta: a 1ª linha do corpo continua sendo a 1ª cor e o Total geral segue 30", async () => {
      await montar();
      expect(gradeReal().querySelectorAll("tbody tr")).toHaveLength(1);
      expect(textos(gradeReal().querySelector("tbody tr"))[0]).toBe("1 - Azul");
      expect(gradeReal().querySelector("tbody [data-proporcao]")).toBeNull();
      expect(gradeReal().querySelector("[data-total-geral]")!.textContent).toBe("30");
      expect(dialogo().querySelectorAll("dt")).toHaveLength(3); // o campo antigo não voltou ao bloco de cima
    });

    it("alinhamento: 'Proporção' à esquerda como 'Cor', pesos centralizados; mesma quantidade de células que as colunas (nada desalinha)", async () => {
      await montar();
      const tr = linhaProporcao()!;
      const [primeira, ...demais] = Array.from(tr.querySelectorAll("td"));
      expect(primeira.classList.contains("text-left")).toBe(true);
      expect(primeira.classList.contains("text-center")).toBe(false);
      expect(demais).toHaveLength(7); // 6 tamanhos + Total
      for (const td of demais) {
        expect(td.classList.contains("text-center")).toBe(true);
        expect(td.classList.contains("tabular-nums")).toBe(true);
      }
      expect(tr.querySelectorAll("td")).toHaveLength(gradeReal().querySelectorAll("colgroup > col").length);
      expect(tr.className).toContain("bg-muted"); // fundo leve: não parece uma variante
    });

    it("peso fracionário aparece com vírgula (como os outros números da tela)", async () => {
      await montar({ modelo: modelo({ proporcoes: { "38|P": 1.5, "40|M": 2 } }) });
      expect(textos(linhaProporcao())).toEqual(["Proporção", "—", "—", "1,5", "2", "—", "—", "—"]);
    });

    it("produto sem nenhuma proporção: a linha aparece com '—' em todas as colunas", async () => {
      await montar({ modelo: modelo({ proporcoes: null }) });
      expect(textos(linhaProporcao())).toEqual(["Proporção", "—", "—", "—", "—", "—", "—", "—"]);
    });

    it("só peso zero ou negativo também é 'sem proporção': a linha aparece com '—' em todas as colunas", async () => {
      await montar({ modelo: modelo({ proporcoes: { "38|P": 0, "40|M": -1 } }) });
      expect(textos(linhaProporcao())).toEqual(["Proporção", "—", "—", "—", "—", "—", "—", "—"]);
    });

    it("tamanho com peça fora da grade da loja ganha a coluna e o peso dele, na mesma coluna da Grade Real", async () => {
      const grades = { "38|P": 10, "50|XGG": 4 };
      await montar({ modelo: modelo({ proporcoes: { "38|P": 1, "50|XGG": 3 }, cad: [{ ...modelo().cad[0], cad_grades: [{ variante_numero: 1, grades_reais: grades, grade_total_real: 14 }] }] }) });
      const titulos = textos(gradeReal().querySelector("thead tr"));
      const pesos = textos(linhaProporcao());
      expect(pesos).toHaveLength(titulos.length);
      expect(pesos[titulos.indexOf("XGG")]).toBe("3");
      expect(pesos[titulos.indexOf("P")]).toBe("1");
    });

    it("acessório (tamanho único): NÃO mostra a linha de proporção, mesmo com grade real", async () => {
      await montar({ item: item({ grupoNome: "Acessórios" }) });
      expect(gradeReal()).not.toBeNull(); // há grade real (cad padrão)
      expect(linhaProporcao()).toBeNull();
      expect(dialogo().textContent).not.toContain("Proporção");
    });
  });

  // Ajuste da prévia do dono ("tanto a grade real tanto as medidas estão todas desalinhadas"): títulos, campos e números dos tamanhos CENTRALIZADOS e as duas tabelas com as MESMAS larguras de coluna.
  // O happy-dom não faz layout: o que se confere são as classes de alinhamento e as larguras declaradas no `<colgroup>` (o que o navegador usa com `table-fixed`).
  const gradeRealTabela = () => dialogo().querySelector<HTMLTableElement>('table[aria-label="Grade Real por cor e tamanho"]')!;
  const medidasTabela = () => tabela().querySelector<HTMLTableElement>("table")!;
  const larguras = (t: HTMLTableElement) => Array.from(t.querySelectorAll<HTMLElement>("colgroup > col")).map((c) => c.style.width);
  const centraliza = (el: Element) => el.classList.contains("text-center") && !el.classList.contains("text-right") && !el.classList.contains("text-left");

  it("alinhamento (Medidas): título do tamanho, célula e número do campo CENTRALIZADOS; 'Medida' e o nome da linha seguem à esquerda", async () => {
    await montar();
    const ths = Array.from(medidasTabela().querySelectorAll("thead th"));
    const tamanhos = ths.filter((t) => !["Medida", "Remover"].includes(t.textContent!.trim()));
    expect(tamanhos.map((t) => t.textContent!.trim())).toEqual(["PPP", "PP", "P", "M", "G", "GG"]);
    for (const th of tamanhos) expect(centraliza(th)).toBe(true);
    const medida = ths.find((t) => t.textContent!.trim() === "Medida")!;
    expect(medida.classList.contains("text-center")).toBe(false);
    expect(medida.classList.contains("text-left")).toBe(true);
    const campo = celula("BUSTO", "P")!;
    expect(centraliza(campo.closest("td")!)).toBe(true); // a célula centraliza o campo...
    expect(campo.classList.contains("mx-auto")).toBe(true); // ...e o campo se põe no meio dela
    // o campo ocupa a célula (`w-full`, 80 px) com respiro curto (`px-1`): "9.999,99" mede 58 px (letra 14) / 67 px (letra 16 do celular) e com o `px-3` do Input sobravam só 54 px (cortava); com `px-1` sobram 70 px
    expect(campo.classList.contains("w-full")).toBe(true);
    expect(campo.classList.contains("px-1")).toBe(true);
    expect(campo.classList.contains("px-3")).toBe(false);
    expect(campo.classList.contains("w-20")).toBe(false);
    expect(campo.classList.contains("text-center")).toBe(true); // ...e o número fica no meio do campo
    expect(campo.classList.contains("text-right")).toBe(false);
    const nomeDaLinha = tabela().querySelector<HTMLElement>("tbody tr[data-linha] th")!;
    expect(nomeDaLinha.classList.contains("text-left")).toBe(true);
    expect(nomeDaLinha.classList.contains("text-center")).toBe(false);
  });

  it("alinhamento (Grade Real): títulos dos tamanhos e 'Total', números e totais CENTRALIZADOS; 'Cor' à esquerda", async () => {
    await montar();
    const ths = Array.from(gradeRealTabela().querySelectorAll("thead th"));
    const cor = ths.find((t) => t.textContent!.trim() === "Cor")!;
    expect(cor.classList.contains("text-center")).toBe(false);
    expect(cor.classList.contains("text-left")).toBe(true);
    const demais = ths.filter((t) => t !== cor);
    expect(demais.length).toBe(7); // 6 tamanhos + Total
    for (const th of demais) expect(centraliza(th)).toBe(true);
    const linha = gradeRealTabela().querySelector("tbody tr")!;
    const [primeira, ...numeros] = Array.from(linha.querySelectorAll("td"));
    expect(primeira.classList.contains("text-center")).toBe(false);
    for (const td of numeros) expect(centraliza(td)).toBe(true);
    const rodape = Array.from(gradeRealTabela().querySelectorAll("tfoot td"));
    expect(rodape[0].classList.contains("text-center")).toBe(false);
    for (const td of rodape.slice(1)) expect(centraliza(td)).toBe(true);
  });

  it("alinhamento: as duas tabelas usam a MESMA largura na 1ª coluna e a mesma, igual entre si, em cada coluna de tamanho (o PPP da Grade Real fica em cima do PPP das Medidas)", async () => {
    await montar();
    for (const t of [gradeRealTabela(), medidasTabela()]) expect(t.classList.contains("table-fixed")).toBe(true);
    const grade = larguras(gradeRealTabela());
    const medidas = larguras(medidasTabela());
    expect(grade.length).toBe(1 + 6 + 1); // Cor + 6 tamanhos + Total
    expect(medidas.length).toBe(1 + 6 + 1); // Medida + 6 tamanhos + remover (quem edita)
    expect(grade[0]).not.toBe("");
    expect(medidas[0]).toBe(grade[0]); // 1ª coluna igual nas duas
    const tamGrade = grade.slice(1, 7);
    const tamMedidas = medidas.slice(1, 7);
    expect(new Set([...tamGrade, ...tamMedidas]).size).toBe(1); // as 12 colunas de tamanho têm UMA largura só
    expect(tamGrade[0]).not.toBe("");
    // a largura da tabela é a soma das colunas (sem `w-full`, que repartiria a sobra de cada tabela de um jeito)
    const soma = (ls: string[]) => ls.reduce((s, l) => s + parseFloat(l), 0);
    expect(parseFloat(gradeRealTabela().style.width)).toBeCloseTo(soma(grade), 5);
    expect(parseFloat(medidasTabela().style.width)).toBeCloseTo(soma(medidas), 5);
    expect(gradeRealTabela().classList.contains("w-full")).toBe(false);
    expect(medidasTabela().classList.contains("w-full")).toBe(false);
    // no celular a caixa continua rolando na horizontal e a 1ª coluna das Medidas segue fixa
    expect(medidasTabela().parentElement!.classList.contains("overflow-x-auto")).toBe(true);
    expect(gradeRealTabela().parentElement!.classList.contains("overflow-x-auto")).toBe(true);
    expect(tabela().querySelector("tbody tr[data-linha] th")!.classList.contains("sticky")).toBe(true);
  });

  // Ajuste da prévia (dono, 29/dez): "os campos deveriam aceitar digitar . ou , para os decimais, mas por padrão exibir , para decimais e . para milhares". Ao SAIR do campo, o texto válido passa para o padrão
  // brasileiro (o mesmo que a ficha mostra para o valor salvo, para o texto não mudar depois do Salvar); inválido fica como foi digitado; formatar NÃO suja a ficha.
  const sairDoCampo = (el: HTMLElement | null) => act(async () => { el!.focus(); el!.blur(); el!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });
  it.each([
    ["92.5", "92,5"],
    ["92,5", "92,5"],
    ["92,50", "92,5"],
    ["92.50", "92,5"],
    ["92", "92"],
    ["1234.5", "1.234,5"],
    ["1234,5", "1.234,5"],
    ["1.234,5", "1.234,5"],
    ["1234", "1.234"],
    [" 38,5 ", "38,5"],
  ])("sair do campo: %j passa a aparecer como %j", async (digitado, aparece) => {
    await montar();
    await digitar(celula("BUSTO", "P"), digitado);
    expect(celula("BUSTO", "P")!.value).toBe(digitado); // enquanto digita, fica como foi digitado
    await sairDoCampo(celula("BUSTO", "P"));
    expect(celula("BUSTO", "P")!.value).toBe(aparece);
    expect(celula("BUSTO", "P")!.getAttribute("aria-invalid")).toBeNull();
  });

  it("sair do campo: texto inválido (ou vazio) fica EXATAMENTE como foi digitado, em vermelho, com o aviso", async () => {
    await montar();
    for (const invalido of ["1.234.5", "12,345", "abc", "10000"]) {
      await digitar(celula("BUSTO", "P"), invalido);
      await sairDoCampo(celula("BUSTO", "P"));
      expect(celula("BUSTO", "P")!.value).toBe(invalido);
      expect(celula("BUSTO", "P")!.getAttribute("aria-invalid")).toBe("true");
      expect(dialogo().textContent).toContain(TEXTO_CELULA_INVALIDA);
    }
    await digitar(celula("BUSTO", "P"), "");
    await sairDoCampo(celula("BUSTO", "P"));
    expect(celula("BUSTO", "P")!.value).toBe("");
  });

  it("sair do campo só pelo FORMATO não suja a ficha: sem 'não salvo', Salvar parado e Cancelar fecha sem perguntar 'Descartar alterações?'", async () => {
    await montar({ item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "38|P", cm: 1234.5 }]) }) }) });
    expect(celula("BUSTO", "P")!.value).toBe("1.234,5"); // o valor salvo já aparece no padrão (o texto não muda depois do Salvar)
    await sairDoCampo(celula("BUSTO", "P")); // sem mexer
    expect(dialogo().textContent).not.toContain(NAO_SALVO);
    // digita o MESMO número de outro jeito e sai: o texto vira o padrão e continua sem 'não salvo'
    await digitar(celula("BUSTO", "P"), "1234.50");
    expect(dialogo().textContent).not.toContain(NAO_SALVO); // já era por valor
    await sairDoCampo(celula("BUSTO", "P"));
    expect(celula("BUSTO", "P")!.value).toBe("1.234,5");
    expect(dialogo().textContent).not.toContain(NAO_SALVO);
    expect(desligado(botao("Salvar"))).toBe(true);
    await clicar(botao("Cancelar")!);
    expect(alerta()).toBeNull();
    expect(fechou).toBe(1);
  });

  it("digitar de verdade (valor novo) continua sujando: 'não salvo' liga ao digitar, e o que vai na RPC é o NÚMERO (1.234,5 → 1234.5)", async () => {
    m.respostas = { salvar_cq_pcp: { data: retorno({ linhas: cincoPadrao([{ tam: "38|P", cm: 1234.5 }]), rev: 2 }) } };
    await montar();
    await digitar(celula("BUSTO", "P"), "1.234,5");
    expect(dialogo().textContent).toContain(NAO_SALVO);
    await sairDoCampo(celula("BUSTO", "P"));
    expect(celula("BUSTO", "P")!.value).toBe("1.234,5");
    expect(dialogo().textContent).toContain(NAO_SALVO);
    await clicar(botao("Salvar")!);
    const g = gravacoes();
    expect(g).toHaveLength(1);
    const busto = (g[0].args._linhas as any[]).find((l) => l.chave === "busto");
    expect(busto.medidas).toEqual([{ tam: "38|P", cm: 1234.5 }]);
    expect(celula("BUSTO", "P")!.value).toBe("1.234,5"); // depois do Salvar o texto é o mesmo
  });

  it("alinhamento (leitor): sem a coluna de remover, as colunas de tamanho das Medidas seguem com a mesma largura e no mesmo ponto da Grade Real", async () => {
    m.edita = false;
    await montar();
    const grade = larguras(gradeRealTabela());
    const medidas = larguras(medidasTabela());
    expect(medidas.length).toBe(1 + 6); // sem remover
    expect(medidas.slice(0, 7)).toEqual(grade.slice(0, 7));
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

  // A varredura: o leitor só pode ter VIVOS os controles que NAVEGAM, relêem ou ampliam — Fechar (o × do Sheet, "Close"), Voltar, o "CQ" do breadcrumb, o zoom da foto, "Tentar de novo"/"Recarregar".
  // Casa por IGUALDADE EXATA da lista (um controle novo, de qualquer tipo, derruba o teste) e prova que a varredura não é vazia (há células travadas e, para o editor, controles de escrita vivos).
  it("leitor (pendente): a varredura acha SÓ Close, CQ e Voltar habilitados — nenhuma célula, nada de Salvar/Confirmar/Cancelar/Adicionar", async () => {
    m.edita = false;
    await montar({ item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]) }) }) });
    const celulas = Array.from(dialogo().querySelectorAll("input"));
    expect(celulas.length).toBeGreaterThanOrEqual(30); // 5 linhas × 6 tamanhos: a varredura passa por elas
    expect(celulas.every(travado)).toBe(true);
    expect(habilitados().sort()).toEqual(["CQ", "Close", "Voltar"]);
  });

  it("leitor (com foto): o zoom da foto (abre o lightbox, só lê) é o único a mais", async () => {
    m.edita = false;
    m.foto = "https://exemplo.test/foto.jpg";
    await montar({ item: item({ registro: registro() }) });
    expect(dialogo().querySelector('[data-testid="zoom-abrir"]')).not.toBeNull();
    expect(habilitados().sort()).toEqual(["CQ", "Close", "Voltar", "zoom-abrir"]);
  });

  it("leitor (confirmado): só Close, CQ e Voltar", async () => {
    m.edita = false;
    await montar({ item: item({ status: "confirmado", registro: confirmado() }) });
    expect(Array.from(dialogo().querySelectorAll("input")).every(travado)).toBe(true);
    expect(habilitados().sort()).toEqual(["CQ", "Close", "Voltar"]);
  });

  it("leitor (conflito): o aviso traz 'Recarregar' (só relê) e mais nada de escrita", async () => {
    m.edita = false;
    const t = await montar({ item: item({ registro: registro({ rev: 1 }) }) });
    await t.rerender({ item: item({ registro: registro({ rev: 3 }) }) });
    expect(botao("Recarregar")).not.toBeNull();
    expect(habilitados().sort()).toEqual(["CQ", "Close", "Recarregar", "Voltar"]);
  });

  it("leitor (tamanhos da loja com erro): o 'Tentar de novo' (só relê) é o único a mais", async () => {
    m.edita = false;
    m.tamanhos.erro = { code: "08006", message: "connection failure" };
    await montar({ item: item({ registro: registro() }) });
    await flush(20);
    expect(botao("Tentar de novo")).not.toBeNull();
    expect(habilitados().sort()).toEqual(["CQ", "Close", "Tentar de novo", "Voltar"]);
  });

  it("a varredura não é vazia: para quem edita, ela enxerga as células, Cancelar, Salvar, Confirmar e + Adicionar linha (e some o 'Voltar' do leitor)", async () => {
    await montar({ item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]) }) }) });
    const vivos = habilitados();
    expect(vivos).toEqual(expect.arrayContaining(["CQ", "Close", "Cancelar", "+ Adicionar linha", "BUSTO — P"]));
    expect(vivos.filter((n) => / — /.test(n))).toHaveLength(30);
    expect(vivos).not.toContain("Voltar");
  });

  it("leitor: confirmado também só lê (sem Reabrir) e mostra o selo", async () => {
    m.edita = false;
    await montar({ item: item({ status: "confirmado", registro: confirmado() }) });
    expect(botao("Reabrir")).toBeNull();
    expect(dialogo().querySelector("[data-selo]")).not.toBeNull();
    expect(botao("Voltar")).not.toBeNull();
  });

  it("acessorio: sem as 5 linhas padrão e com uma única coluna, UN; sem proporção no cabeçalho", async () => {
    await montar({ item: item({ grupoNome: "Acessórios" }), modelo: modelo({ proporcoes: null, cad: [] }) });
    expect(rotulos()).toEqual([]);
    expect(colunas()).toEqual(["UN"]);
    expect(valorDe("Proporção")).toBeNull();
    expect(dialogo().querySelector("[data-proporcao]")).toBeNull();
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

  it("coluna_extra_nao_some: a coluna de um tamanho FORA da grade fica enquanto o registro SALVO tem medida nela — apagar a única célula não a tira; salvar e o retorno vir sem a medida, ela sai", async () => {
    await montar({ item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "50|XXG", cm: 120 }]) }) }) });
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG", "XXG"]);
    await digitar(celula("BUSTO", "XXG"), "");
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG", "XXG"]); // a pessoa apagou a única célula: a coluna continua (senão a tabela mexe sob o dedo)
    expect(celula("BUSTO", "XXG")!.value).toBe("");
    expect(dialogo().textContent).toContain(NAO_SALVO);
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 2, linhas: cincoPadrao() }) }; // o servidor devolve sem a medida do XXG
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()[0].args._linhas).toEqual(cincoPadrao()); // a célula apagada não vai
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG"]); // agora o registro SALVO não tem o tamanho: a coluna sai
    expect(celula("BUSTO", "XXG")).toBeNull();
  });

  it("tamanho_fora_da_grade: medida salva num tamanho que a grade da loja não tem ganha a coluna (e o rótulo no tipo do produto)", async () => {
    await montar({ item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "50|XXG", cm: 120 }]) }) }) });
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG", "XXG"]);
    expect(celula("BUSTO", "XXG")!.value).toBe("120");
  });
});

// ═══════════════════════════ 2b. Tamanho com peça que a grade da loja não tem mais (decisão do dono, 29/dez: A) ═══════════════════════════
// A Grade Real do cabeçalho mostrava a coluna do tamanho (46…52) e a tabela de medidas não (a loja tirou esses tamanhos do cadastro depois de produzir): agora as Medidas têm uma coluna para TODO tamanho
// com peça, as mesmas colunas e na mesma ordem da Grade Real (uma em cima da outra), e dá para digitar, salvar e confirmar nelas.
describe("CQ do PCP › Sheet Medidas da Peça: tamanho com peça fora da grade da loja", () => {
  const FORA = { "46|XGG": 4, "48|XXG": 3, "50|EXG": 2, "52|EXXG": 1 };
  const DENTRO = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 4, "42|G": 5, "44|GG": 6 };
  const modeloCom = (grades: Record<string, number>, over: Record<string, unknown> = {}): any => {
    const base = modelo();
    return modelo({ proporcoes: null, cad: [{ ...base.cad[0], cad_grades: [{ variante_numero: 1, grades_reais: grades, grade_total_real: 0 }] }], ...over });
  };
  const colunasDaGradeReal = () => Array.from(dialogo().querySelectorAll<HTMLElement>('table[aria-label="Grade Real por cor e tamanho"] thead th')).map((t) => t.textContent!.trim()).filter((t) => t !== "Cor" && t !== "Total");

  it("10 tamanhos com peça e a grade da loja com 6: as Medidas têm as 10 colunas, iguais e na mesma ordem da Grade Real", async () => {
    await montar({ modelo: modeloCom({ ...DENTRO, ...FORA }) });
    const esperado = ["PPP", "PP", "P", "M", "G", "GG", "XGG", "XXG", "EXG", "EXXG"];
    expect(colunasDaGradeReal()).toEqual(esperado);
    expect(colunas()).toEqual(esperado);
    expect(colunas()).toEqual(colunasDaGradeReal());
    expect(celula("BUSTO", "XGG")).not.toBeNull(); // a célula do tamanho extra existe e é digitável
    expect(travado(celula("BUSTO", "XGG")!)).toBe(false);
  });

  it("digitar no tamanho de fora da grade e Salvar manda a chave cheia ('46|XGG') na RPC; o valor volta na mesma coluna", async () => {
    await montar({ modelo: modeloCom({ ...DENTRO, ...FORA }) });
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 2, linhas: cincoPadrao([{ tam: "46|XGG", cm: 98.5 }]) }) };
    await digitar(celula("BUSTO", "XGG"), "98.5");
    expect(dialogo().textContent).toContain(NAO_SALVO);
    await clicar(botao("Salvar"));
    await flush();
    expect(gravacoes()).toHaveLength(1);
    expect(gravacoes()[0].args._linhas).toEqual(cincoPadrao([{ tam: "46|XGG", cm: 98.5 }]));
    expect(celula("BUSTO", "XGG")!.value).toBe("98,5");
    expect(colunas()).toHaveLength(10);
  });

  it("a medida só no tamanho de fora da grade já basta para Confirmar (vai com `_confirmar: true` e a chave cheia)", async () => {
    await montar({ modelo: modeloCom({ ...DENTRO, ...FORA }) });
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 2, status: "confirmado", confirmado_em: "2026-12-29T12:00:00Z", confirmado_por_nome: "Ana", linhas: cincoPadrao([{ tam: "52|EXXG", cm: 70 }]) }) };
    expect(desligado(botao("Confirmar"))).toBe(true);
    await digitar(celula("BUSTO", "EXXG"), "70");
    expect(desligado(botao("Confirmar"))).toBe(false);
    await clicar(botao("Confirmar"));
    await flush();
    expect(gravacoes()[0].args._confirmar).toBe(true);
    expect(gravacoes()[0].args._linhas).toEqual(cincoPadrao([{ tam: "52|EXXG", cm: 70 }]));
  });

  it("produto em Número ('Tamanho em'): o rótulo do tamanho de fora da grade é o mesmo nas duas tabelas (46, 48…)", async () => {
    await montar({ modelo: modeloCom({ ...DENTRO, "46|XGG": 4, "48|XXG": 3 }, { tamanho_tipo: "numero" }) });
    expect(colunasDaGradeReal()).toEqual(["34", "36", "38", "40", "42", "44", "46", "48"]);
    expect(colunas()).toEqual(colunasDaGradeReal());
  });

  it("só tamanhos dentro da grade: nenhuma coluna nova (as 6 da loja, iguais às da Grade Real)", async () => {
    await montar({ modelo: modeloCom({ ...DENTRO }) });
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG"]);
    expect(colunasDaGradeReal()).toEqual(colunas());
  });

  it("ordem: os de fora da grade com peça vêm antes dos que só existem na medida SALVA (esses seguem no fim, como antes)", async () => {
    await montar({
      modelo: modeloCom({ ...DENTRO, "46|XGG": 4 }),
      item: item({ registro: registro({ linhas: cincoPadrao([{ tam: "60|EXXXG", cm: 120 }]) }) }),
    });
    expect(colunasDaGradeReal()).toEqual(["PPP", "PP", "P", "M", "G", "GG", "XGG"]);
    expect(colunas()).toEqual(["PPP", "PP", "P", "M", "G", "GG", "XGG", "EXXXG"]);
    expect(celula("BUSTO", "EXXXG")!.value).toBe("120");
  });

  it("acessório segue com a coluna 'UN' nas Medidas, mesmo que a Grade Real tenha peça em outro tamanho", async () => {
    await montar({ item: item({ grupoNome: "Acessórios" }), modelo: modeloCom({ UN: 5, "46|XGG": 2 }) });
    expect(colunas()).toEqual(["UN"]);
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
    expect(motivo()).toBe(TEXTO_CORRIJA_MEDIDAS);
    await digitar(celula("BUSTO", "P"), "38,555"); // 3 casas
    expect(celula("BUSTO", "P")!.getAttribute("aria-invalid")).toBe("true");
    await digitar(celula("BUSTO", "P"), "38,5");
    expect(celula("BUSTO", "P")!.getAttribute("aria-invalid")).toBeNull();
    expect(desligado(botao("Salvar"))).toBe(false);
    expect(motivo()).toBeNull();
    expect(gravacoes()).toHaveLength(0);
  });

  it("a11y: a célula inválida aponta (`aria-describedby`) para o TEXTO do motivo, que está na tela; a válida não aponta; o rodapé nomeia o problema (não só a cor)", async () => {
    await montar();
    expect(celula("BUSTO", "P")!.getAttribute("aria-describedby")).toBeNull();
    expect(dialogo().querySelector("#cq-pcp-celula-invalida")).toBeNull(); // sem célula inválida não há o que explicar
    await digitar(celula("BUSTO", "P"), "abc");
    await digitar(celula("CINTURA", "M"), "12,345");
    const id = celula("BUSTO", "P")!.getAttribute("aria-describedby");
    expect(id).toBeTruthy();
    expect(celula("CINTURA", "M")!.getAttribute("aria-describedby")).toBe(id);
    expect(celula("BUSTO", "M")!.getAttribute("aria-describedby")).toBeNull(); // a célula válida não aponta
    const texto = document.getElementById(id!)!;
    expect(texto.textContent).toBe(TEXTO_CELULA_INVALIDA);
    expect(dialogo().contains(texto)).toBe(true);
    // o rodapé diz QUAL é o problema e como achar a célula (cor + aviso), sem depender só do vermelho
    expect(TEXTO_CORRIJA_MEDIDAS).toMatch(/inválida/);
    expect(TEXTO_CORRIJA_MEDIDAS).toMatch(/aviso/);
    expect(motivo()).toBe(TEXTO_CORRIJA_MEDIDAS);
    await digitar(celula("BUSTO", "P"), "38");
    await digitar(celula("CINTURA", "M"), "70");
    expect(document.getElementById(id!)).toBeNull(); // corrigidas: o texto some junto
    expect(celula("BUSTO", "P")!.getAttribute("aria-describedby")).toBeNull();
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

// ═══════════════════════════ 3b. Duplo clique (Debugger E1) ═══════════════════════════
// Dois cliques no MESMO tick (sem `await` entre eles) não podem mandar 2 gravações: o `isPending` só chega no render seguinte, então a trava é um ref síncrono (precedente: `enviandoRef` da Explosão, `savingRef` do Planejamento).
// Antes: a 2ª RPC saía com o mesmo `_rev_base`, voltava P0409 e a tela mostrava "Medidas salvas." JUNTO do aviso "Outra pessoa alterou este CQ" contra a própria pessoa.
describe("CQ do PCP › Sheet Medidas da Peça: duplo clique (trava síncrona)", () => {
  const doisCliques = (el: Element | null) => act(async () => { (el as HTMLElement).click(); (el as HTMLElement).click(); });
  const chamadasDe = (nome: string) => m.chamadas.filter((c) => c.nome === nome);

  it("salvar: 2 cliques no mesmo tick = 1 RPC e nenhum aviso de 'outra pessoa'; terminando, o botão grava de novo", async () => {
    await montar({ item: item({ registro: registro({ rev: 1 }) }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    const seg = segurada({ data: retorno({ rev: 2, linhas: cincoPadrao([{ tam: "38|P", cm: 38.5 }]) }) });
    m.respostas.salvar_cq_pcp = seg.resposta as any;
    await doisCliques(botao("Salvar"));
    expect(chamadasDe("salvar_cq_pcp")).toHaveLength(1);
    seg.soltar();
    await flush();
    expect(chamadasDe("salvar_cq_pcp")).toHaveLength(1);
    expect(m.toasts).toEqual(["Medidas salvas."]);
    expect(aviso()).toEqual([]);
    // a trava soltou no fim: uma nova edição grava normalmente, com o `rev` do retorno
    await digitar(celula("BUSTO", "P"), "39");
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 3, linhas: cincoPadrao([{ tam: "38|P", cm: 39 }]) }) };
    await clicar(botao("Salvar"));
    await flush();
    expect(chamadasDe("salvar_cq_pcp")).toHaveLength(2);
    expect(chamadasDe("salvar_cq_pcp")[1].args._rev_base).toBe(2);
  });

  it("salvar com ERRO: a trava também solta no erro (a pessoa tenta de novo e a 2ª RPC sai)", async () => {
    await montar({ item: item({ registro: registro({ rev: 1 }) }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "08006", message: "connection failure" } };
    await doisCliques(botao("Salvar"));
    await flush();
    expect(chamadasDe("salvar_cq_pcp")).toHaveLength(1);
    expect(desligado(botao("Salvar"))).toBe(false);
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 2, linhas: cincoPadrao([{ tam: "38|P", cm: 38.5 }]) }) };
    await clicar(botao("Salvar"));
    await flush();
    expect(chamadasDe("salvar_cq_pcp")).toHaveLength(2);
  });

  it("confirmar: 2 cliques no mesmo tick = 1 RPC com _confirmar true", async () => {
    await montar({ item: item({ registro: registro({ rev: 1 }) }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    const seg = segurada({ data: retorno({ rev: 2, status: "confirmado", linhas: cincoPadrao([{ tam: "38|P", cm: 38.5 }]), confirmado_em: "2026-12-28T10:00:00Z", confirmado_por_nome: "Ana" }) });
    m.respostas.salvar_cq_pcp = seg.resposta as any;
    await doisCliques(botao("Confirmar"));
    expect(chamadasDe("salvar_cq_pcp")).toHaveLength(1);
    expect(chamadasDe("salvar_cq_pcp")[0].args._confirmar).toBe(true);
    seg.soltar();
    await flush();
    expect(chamadasDe("salvar_cq_pcp")).toHaveLength(1);
    expect(m.toasts).toEqual(["CQ confirmado."]);
    expect(aviso()).toEqual([]);
  });

  it("reabrir: 2 cliques no mesmo tick = 1 RPC `reabrir_cq_pcp`", async () => {
    await montar({ item: item({ status: "confirmado", registro: registro({ status: "confirmado", rev: 3, linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]), confirmado_em: "2026-12-28T10:00:00Z", confirmado_por_nome: "Ana" }) }) });
    const seg = segurada({ data: retorno({ rev: 4, status: "pendente", linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]), reaberto_em: "2026-12-28T12:30:00Z", reaberto_por_nome: "Bia" }) });
    m.respostas.reabrir_cq_pcp = seg.resposta as any;
    await doisCliques(botao("Reabrir"));
    expect(chamadasDe("reabrir_cq_pcp")).toHaveLength(1);
    seg.soltar();
    await flush();
    expect(chamadasDe("reabrir_cq_pcp")).toHaveLength(1);
    expect(m.toasts).toEqual(["CQ reaberto."]);
    expect(aviso()).toEqual([]);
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
    expect(m.toasts).toEqual([`erro: ${TEXTOS_CQ_PCP.conflito}`]); // M-4: o aviso fica no topo do corpo que rola; o toast chega à vista de quem está com a tabela rolada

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
    expect(m.toasts).toEqual([`erro: ${TEXTOS_CQ_PCP.conflito}`]); // só o do Salvar: quem clica em "Recarregar" está olhando o aviso (o botão mora nele), sem toast novo
  });

  it("expedicao_pendente_mantem_o_digitado: o produto saiu da Expedição com a ficha aberta → a mensagem, o digitado fica, a lista é relida", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "P0001", message: "cq_pcp_expedicao_pendente" } };
    const invalida = vi.spyOn(qc, "invalidateQueries");
    await clicar(botao("Salvar"));
    await flush();
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.expedicao_pendente);
    expect(m.toasts).toEqual([`erro: ${TEXTOS_CQ_PCP.expedicao_pendente}`]);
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
    expect(m.toasts).toEqual([`erro: ${TEXTOS_CQ_PCP.ja_confirmado}`]);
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
    expect(m.toasts).toEqual([`erro: ${TEXTOS_CQ_PCP.duplicado}`]);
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
    expect(m.toasts).toEqual([`erro: ${TEXTOS_CQ_PCP.rotulo_repetido}`]);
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
    expect(m.toasts).toEqual(["erro: Não foi possível salvar o CQ. Tente de novo."]); // o MESMO texto do aviso, nunca o cru
    expect(m.toasts.join(" ")).not.toContain("does not exist");
  });

  it("retorno que não é um registro vira erro (nunca estado inventado): o digitado fica e não há toast de sucesso", async () => {
    await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { data: null };
    await clicar(botao("Salvar"));
    await flush();
    expect(m.toasts).toEqual(["erro: Não foi possível salvar o CQ. Tente de novo."]); // só o toast de ERRO (nada de "Medidas salvas.")
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    expect(aviso().length).toBe(1);
  });

  it("reabrir com erro: o aviso (com Recarregar) e o toast de erro; o confirmado segue travado", async () => {
    await montar({ item: item({ status: "confirmado", registro: registro({ status: "confirmado", rev: 3, linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]), confirmado_em: "2026-12-28T10:00:00Z", confirmado_por_nome: "Ana" }) }) });
    m.respostas.reabrir_cq_pcp = { error: { code: "P0409", message: "conflito_versao: cq_pcp" } };
    await clicar(botao("Reabrir"));
    await flush();
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.conflito);
    expect(botao("Recarregar")).not.toBeNull();
    expect(m.toasts).toEqual([`erro: ${TEXTOS_CQ_PCP.conflito}`]);
    expect(dialogo().querySelector("[data-selo]")).not.toBeNull();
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
    expect(dialogo().querySelector('tr[data-linha="busto"] input[aria-label^="Nome da linha"]')).toBeNull(); // nem se renomeia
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

  it("a11y: o campo do nome da linha manual tem rótulo ESTÁVEL ('Nome da linha manual N', pela posição entre as manuais) — não muda a cada tecla", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao([{ tam: "38|P", cm: 90 }]), { chave: "cos", rotulo: "Cós", manual: true, medidas: [] }, { chave: "barra", rotulo: "Barra", manual: true, medidas: [] }] }) }) });
    expect(campoNome("cos")!.getAttribute("aria-label")).toBe("Nome da linha manual 1");
    expect(campoNome("barra")!.getAttribute("aria-label")).toBe("Nome da linha manual 2");
    const campo = campoNome("barra")!;
    for (const texto of ["B", "Ba", "Bar", "Barr", "Barra nova"]) {
      await digitar(campoNome("barra"), texto);
      expect(campoNome("barra")).toBe(campo); // o mesmo elemento (o foco não se perde)
      expect(campo.getAttribute("aria-label")).toBe("Nome da linha manual 2");
    }
    // o nome em si segue dizendo QUAL linha é: o botão de remover leva o nome atual
    expect(dialogo().querySelector('button[aria-label="Remover linha Barra nova"]')).not.toBeNull();
    // o campo "Nome da nova linha" (adicionar) é outro controle e não entra na contagem
    await clicar(botao("+ Adicionar linha"));
    expect(dialogo().querySelector('input[aria-label="Nome da nova linha"]')).not.toBeNull();
    expect(dialogo().querySelectorAll('input[aria-label^="Nome da linha manual"]')).toHaveLength(2);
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
    await digitar(campoNome("barra"), "cós");
    const marcadas = linhasDaTabela().filter((tr) => tr.hasAttribute("data-repetida")).map((tr) => tr.getAttribute("data-linha"));
    expect(marcadas.sort()).toEqual(["barra", "cos"]);
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(desligado(botao("Confirmar"))).toBe(true);
    expect(motivo()).toBe(TEXTOS_CQ_PCP.rotulo_repetido);
    await digitar(campoNome("barra"), "Barra");
    expect(linhasDaTabela().some((tr) => tr.hasAttribute("data-repetida"))).toBe(false);
    expect(motivo()).toBeNull();
  });

  it("coluna_fixa_opaca (Debugger E4): a 1ª coluna fixa tem fundo OPACO em todo estado — normal, nome repetido e célula inválida; o tom vermelho da linha repetida não é só um alfa (/5), que deixaria as células passarem por baixo ao rolar", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao([{ tam: "38|P", cm: 90 }]), { chave: "cos", rotulo: "Cós", manual: true, medidas: [] }] }) }) });
    const fixa = (chave: string) => dialogo().querySelector(`tr[data-linha="${chave}"] th[scope="row"]`)!.className;
    const opaco = (cls: string) => {
      // um fundo "bg-…/NN" (alfa) sozinho é translúcido; só vale `bg-background` ou o tom misturado COM o `--background` (opaco)
      expect(cls, cls).not.toMatch(/(^|\s)bg-[a-z-]+\/\d+/);
      expect(/(^|\s)bg-background(\s|$)/.test(cls) || /bg-\[color-mix\([^\]]*var\(--background\)\)\]/.test(cls), cls).toBe(true);
    };
    opaco(fixa("busto")); // normal
    await digitar(celula("BUSTO", "P"), "9x"); // célula inválida numa linha normal: a coluna fixa segue opaca
    expect(dialogo().querySelector('input[aria-label="BUSTO — P"]')!.getAttribute("aria-invalid")).toBe("true");
    opaco(fixa("busto"));
    await digitar(celula("BUSTO", "P"), "90");
    await digitar(campoNome("cos"), "busto"); // nome repetido: a linha MANUAL fica marcada (a padrão "BUSTO" não)
    expect(linhasDaTabela().filter((tr) => tr.hasAttribute("data-repetida"))).toHaveLength(1);
    opaco(fixa("cos"));
    // o vermelho continua à vista (a linha repetida é distinguível da normal)
    expect(fixa("cos")).not.toBe(fixa("ombro_a_ombro"));
  });

  it("rotulo_repetido (peça comum): uma linha MANUAL com o nome de uma linha padrão (sem caixa) é marcada — a manual, não a padrão — e desliga Salvar/Confirmar", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao([{ tam: "38|P", cm: 90 }]), { chave: "cos", rotulo: "Cós", manual: true, medidas: [] }] }) }) });
    await digitar(campoNome("cos"), "  busto ");
    expect(linhasDaTabela().filter((tr) => tr.hasAttribute("data-repetida")).map((tr) => tr.getAttribute("data-linha"))).toEqual(["cos"]);
    expect(motivo()).toBe(TEXTOS_CQ_PCP.rotulo_repetido);
    expect(desligado(botao("Salvar"))).toBe(true);
  });

  it("rotulo_repetido (acessório): como no servidor, a manual só conta contra OUTRA manual — 'busto' manual ao lado do BUSTO padrão que ficou salvo NÃO é repetido, e esse pacote pode ser salvo", async () => {
    await montar({ item: item({ grupoNome: "Acessórios", registro: registro({ linhas: [linhaPadrao("busto", "BUSTO", [{ tam: "38|P", cm: 90 }]), { chave: "m-cos", rotulo: "Cós", manual: true, medidas: [] }, { chave: "m-barra", rotulo: "Barra", manual: true, medidas: [] }] }) }) });
    await digitar(campoNome("m-cos"), "busto");
    expect(linhasDaTabela().some((tr) => tr.hasAttribute("data-repetida"))).toBe(false);
    expect(motivo()).toBeNull();
    expect(desligado(botao("Salvar"))).toBe(false);
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 1, linhas: [linhaPadrao("busto", "BUSTO", [{ tam: "38|P", cm: 90 }]), { chave: "m-cos", rotulo: "busto", manual: true, medidas: [] }, { chave: "m-barra", rotulo: "Barra", manual: true, medidas: [] }] }) };
    await clicar(botao("Salvar"));
    await flush();
    // o pacote vai inteiro (a padrão salva continua, com a medida em 38|P; a manual com o nome novo) — o servidor aceita padrão em acessório
    expect(gravacoes()[0].args._linhas.map((l: any) => [l.chave, l.rotulo, l.manual])).toEqual([["busto", "BUSTO", false], ["m-cos", "busto", true], ["m-barra", "Barra", true]]);
    // e duas manuais iguais continuam repetidas no acessório
    await digitar(campoNome("m-barra"), "BUSTO");
    expect(linhasDaTabela().filter((tr) => tr.hasAttribute("data-repetida")).map((tr) => tr.getAttribute("data-linha")).sort()).toEqual(["m-barra", "m-cos"]);
  });

  it("rotulo_vazio: apagar o nome de uma linha manual avisa ANTES do Salvar e desliga os botões", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao([{ tam: "38|P", cm: 90 }]), { chave: "cos", rotulo: "Cós", manual: true, medidas: [] }] }) }) });
    await digitar(campoNome("cos"), "   ");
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

// ═══════════════════════════ 5b. Voltar do NAVEGADOR (I-1 da revisão) ═══════════════════════════
// A ficha abre empilhando `?modelo=` na URL: o "Voltar" do navegador desmonta o Sheet. Com medida não salva o guarda tem de perguntar (`blockNav`), e a navegação que o PRÓPRIO fechar dispara
// (o `onClose` da rota limpa `?modelo=`) passa sem 2º diálogo (`navPermitida`, 1 leitura). O `onClose` destes testes faz o papel do roteador: pergunta ao `shouldBlockFn` e, se ele bloquear, põe o status em "blocked".
describe("CQ do PCP › Sheet Medidas da Peça: Voltar do navegador com medida não salva", () => {
  const PROXIMA = { pathname: "/pcp/cq/", search: {} };
  /** O que o roteador faria ao NAVEGAR a partir do `onClose` da ficha: pergunta ao `shouldBlockFn` (o mais recente) e, se bloqueia, fica "blocked" (abriria o diálogo). */
  const respostas: boolean[] = [];
  const comoRoteador = () => { fechou += 1; const bloqueia = m.blocker.arg.shouldBlockFn({ next: PROXIMA }) as boolean; respostas.push(bloqueia); if (bloqueia) m.blocker.status = "blocked"; };
  beforeEach(() => { respostas.length = 0; });

  it("blockNav: com medida não salva o `shouldBlockFn` BLOQUEIA a navegação; limpa (nada digitado, ou depois de salvar) deixa passar", async () => {
    await montar();
    expect(m.blocker.arg.shouldBlockFn({ next: PROXIMA })).toBe(false); // nada digitado
    await digitar(celula("BUSTO", "P"), "38,5");
    expect(m.blocker.arg.shouldBlockFn({ next: PROXIMA })).toBe(true);
    expect(m.blocker.arg.enableBeforeUnload()).toBe(true); // F5/fechar a aba também avisa (já era assim)
    m.respostas.salvar_cq_pcp = { data: retorno({ rev: 1, linhas: cincoPadrao([{ tam: "38|P", cm: 38.5 }]) }) };
    await clicar(botao("Salvar"));
    await flush();
    expect(m.blocker.arg.shouldBlockFn({ next: PROXIMA })).toBe(false); // a linha de base é o retorno da RPC
    expect(m.blocker.arg.enableBeforeUnload()).toBe(false);
  });

  it("voltar_do_navegador: o roteador bloqueou → aparece 'Descartar alterações?'; 'Continuar editando' chama `reset`, NÃO fecha e mantém o digitado", async () => {
    const t = await montar({ onClose: comoRoteador });
    await digitar(celula("BUSTO", "P"), "38,5");
    m.blocker.status = "blocked"; // o roteador barrou o Voltar do navegador
    await t.rerender({ onClose: comoRoteador });
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    await clicar(botao("Continuar editando", alerta()!));
    await flush();
    expect(m.blocker.resets).toBeGreaterThan(0); // `reset` é idempotente no roteador (o botão e o fechar do AlertDialog o chamam)
    expect(m.blocker.proceeds).toBe(0);
    expect(fechou).toBe(0);
    expect(alerta()).toBeNull();
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
  });

  it("voltar_do_navegador: 'Descartar' deixa o roteador SEGUIR (`proceed` 1 vez) e não chama o `onClose` da ficha", async () => {
    const t = await montar({ onClose: comoRoteador });
    await digitar(celula("BUSTO", "P"), "38,5");
    m.blocker.status = "blocked";
    await t.rerender({ onClose: comoRoteador });
    await clicar(botao("Descartar", alerta()!));
    await flush();
    expect(m.blocker.proceeds).toBe(1);
    expect(fechou).toBe(0); // quem fecha é a navegação que o roteador completa (a rota desmonta o Sheet)
    expect(respostas).toEqual([]);
  });

  it("cancelar → Descartar: fecha 1 vez só e a navegação do próprio fechar PASSA (sem 2º 'Descartar alterações?'); a flag é de 1 leitura: a próxima navegação suja volta a ser barrada", async () => {
    await montar({ onClose: comoRoteador });
    await digitar(celula("BUSTO", "P"), "38,5");
    await clicar(botao("Cancelar"));
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    await clicar(botao("Descartar", alerta()!));
    await flush();
    expect(fechou).toBe(1);
    expect(respostas).toEqual([false]); // a navegação do próprio fechar passou
    expect(m.blocker.status).toBe("idle"); // o roteador não abriu um 2º diálogo
    expect(alerta()).toBeNull();
    // a flag foi consumida: uma navegação de verdade (ainda sujo) é barrada de novo
    expect(m.blocker.arg.shouldBlockFn({ next: PROXIMA })).toBe(true);
  });

  it("Continuar editando (pelo Cancelar) não fecha nem navega", async () => {
    await montar({ onClose: comoRoteador });
    await digitar(celula("BUSTO", "P"), "38,5");
    await clicar(botao("Cancelar"));
    await clicar(botao("Continuar editando", alerta()!));
    await flush();
    expect(fechou).toBe(0);
    expect(respostas).toEqual([]);
    expect(m.blocker.resets).toBe(0); // não houve navegação barrada: nada a resetar
    expect(m.blocker.arg.shouldBlockFn({ next: PROXIMA })).toBe(true); // e a flag NÃO ficou armada
  });

  it("Cancelar sem alteração fecha direto; a navegação do fechar passa", async () => {
    await montar({ onClose: comoRoteador });
    await clicar(botao("Cancelar"));
    expect(alerta()).toBeNull();
    expect(fechou).toBe(1);
    expect(respostas).toEqual([false]);
  });

  it("fonte: o guarda liga o `blockNav` com `navPermitida` de 1 leitura (`consumirFlag`) e o onClose embrulhado arma a flag", () => {
    const t = fs.readFileSync(path.join(process.cwd(), "src/components/pcp/CqPcpDetail.tsx"), "utf8");
    expect(t).toMatch(/useUnsavedGuard\(\{[^}]*blockNav: true[^}]*navPermitida[^}]*\}\)/);
    expect(t).toContain("consumirFlag(fechandoRef)");
    expect(t).toMatch(/fechandoRef\.current = true/);
    expect(t).not.toMatch(/useEffect/);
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

// ═══════════════════════════ 6b. Presença e setas ao vivo (Tarefa 15) ═══════════════════════════
describe("CQ do PCP › Sheet Medidas da Peça: presença e setas ao vivo", () => {
  const corpo = () => dialogo().querySelector<HTMLElement>('[data-testid="cq-pcp-corpo"]')!;
  const ultima = () => m.colab.chamadas[m.colab.chamadas.length - 1];
  const focar = (el: HTMLElement | null) => act(async () => { el!.focus(); el!.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); });
  const desfocar = (el: HTMLElement | null) => act(async () => { el!.blur(); el!.dispatchEvent(new FocusEvent("focusout", { bubbles: true })); });

  it("colab_canal: o Sheet escuta `producao_cq_pcp` filtrada por `modelo_id` do produto (o id existe antes do 1º gravar), no canal próprio da tela", async () => {
    await montar();
    expect(m.colab.chamadas.length).toBeGreaterThan(0);
    expect(ultima()).toMatchObject({ canal: "colab:cq-pcp:m1", tabela: "producao_cq_pcp", filtroColuna: "modelo_id", registroId: "m1" });
    expect(typeof ultima().onMudancaServidor).toBe("function");
  });

  it("colab_campos: toda célula de medida tem `data-colab-path=\"cq:<chave da linha>:<tamanho>\"`, único na tela", async () => {
    await montar();
    const celulas = Array.from(tabela().querySelectorAll<HTMLInputElement>("tbody tr[data-linha] td input[inputmode='decimal']"));
    expect(celulas).toHaveLength(CHAVES.length * 6);
    const caminhos = celulas.map((c) => c.getAttribute("data-colab-path"));
    expect(new Set(caminhos).size).toBe(caminhos.length);
    expect(caminhos).toContain("cq:busto:38|P");
    expect(caminhos).toContain("cq:ombro_a_ombro:44|GG");
    for (const c of celulas) {
      const chave = c.closest("tr")!.getAttribute("data-linha")!;
      expect(c.getAttribute("data-colab-path")!.startsWith(`cq:${chave}:`)).toBe(true);
    }
  });

  it("colab_campos: a linha manual marca as células pela POSIÇÃO entre as manuais (`cq:m<n>:<tamanho>`), nunca pelo nome: nada do que a pessoa digitou entra em `data-colab-path`, nem ao renomear", async () => {
    await montar();
    await clicar(botao("+ Adicionar linha"));
    await digitar(dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da nova linha"]'), "Cós");
    await clicar(botao("Adicionar"));
    const manual = () => linhasDaTabela().find((l) => !CHAVES.includes(l.getAttribute("data-linha")!))!;
    const chave = manual().getAttribute("data-linha")!;
    expect(chave).toBe("m-cos");   // a chave GRAVADA da linha continua `m-<slug>` (só o caminho da seta e do anel mudou)
    const caminhos = () => Array.from(manual().querySelectorAll<HTMLInputElement>("td input[inputmode='decimal']")).map((c) => c.getAttribute("data-colab-path"));
    const antes = caminhos();
    expect(antes).toHaveLength(6);
    expect(antes[0]).toBe("cq:m1:34|PPP");
    for (const c of antes) expect(c!.startsWith("cq:m1:")).toBe(true);
    const todosOsCaminhos = () => Array.from(dialogo().querySelectorAll("[data-colab-path]")).map((e) => e.getAttribute("data-colab-path")!);
    for (const c of todosOsCaminhos()) expect(c, c).not.toMatch(/cos|m-/);
    await digitar(campoNome(chave), "Cintura alta");   // renomear
    expect(rotuloDaLinha(manual())).toBe("Cintura alta");
    expect(manual().getAttribute("data-linha")).toBe("m-cos");
    expect(caminhos()).toEqual(antes);   // o caminho é o de antes
    for (const c of caminhos()) expect(c, c).not.toMatch(/cintura|alta|cos/i);   // (a linha PADRÃO "cintura" tem a chave fixa dela no caminho: só a manual não pode ter o nome)
    expect(todosOsCaminhos().filter((c) => /alta|cos|m-/i.test(c))).toEqual([]);
  });

  it("colab_campos: duas linhas manuais = `m1` e `m2` na ordem em que aparecem; as padrão seguem com a chave fixa (`cq:busto:…`)", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao(), { chave: "m-cos", rotulo: "Cós", manual: true, medidas: [] }, { chave: "m-barra", rotulo: "Barra", manual: true, medidas: [] }] }) }) });
    const doTipo = (chave: string) => Array.from(dialogo().querySelectorAll(`tr[data-linha="${chave}"] input[data-colab-path]`)).map((e) => e.getAttribute("data-colab-path"));
    expect(doTipo("m-cos")[0]).toBe("cq:m1:34|PPP");
    expect(doTipo("m-barra")[0]).toBe("cq:m2:34|PPP");
    expect(doTipo("busto")[0]).toBe("cq:busto:34|PPP");
    const todos = Array.from(dialogo().querySelectorAll("[data-colab-path]")).map((e) => e.getAttribute("data-colab-path"));
    expect(new Set(todos).size).toBe(todos.length);   // continua único na tela
  });

  it("colab_campos (limite aceito): remover uma linha manual SEM salvar desloca as seguintes (a `m2` vira `m1` só nesta tela) — só visual, o anel/seta pode cair na vizinha", async () => {
    await montar({ item: item({ registro: registro({ linhas: [...cincoPadrao(), { chave: "m-cos", rotulo: "Cós", manual: true, medidas: [] }, { chave: "m-barra", rotulo: "Barra", manual: true, medidas: [] }] }) }) });
    await clicar(dialogo().querySelector('button[aria-label="Remover linha Cós"]'));
    const barra = Array.from(dialogo().querySelectorAll('tr[data-linha="m-barra"] input[data-colab-path]')).map((e) => e.getAttribute("data-colab-path"));
    expect(barra[0]).toBe("cq:m1:34|PPP");
  });

  it("colab_foco: focar uma célula manda o caminho dela como campo focado; sair do campo manda null", async () => {
    await montar();
    expect(ultima().campoFocado ?? null).toBeNull();
    await focar(celula("BUSTO", "P"));
    expect(ultima().campoFocado).toBe("cq:busto:38|P");
    await desfocar(celula("BUSTO", "P"));
    expect(ultima().campoFocado ?? null).toBeNull();
  });

  it("colab_setas: monta o anel e as setas, as setas logo depois do anel, as duas no CORPO que rola (o mesmo `scopeRef`) e `registroId` = o produto", async () => {
    await montar();
    const ov = m.colab.overlays[m.colab.overlays.length - 1];
    const cu = m.colab.cursores[m.colab.cursores.length - 1];
    expect(cu).toMatchObject({ tela: "cq-pcp", registroId: "m1" });
    expect(ov.scopeRef).toBe(cu.scopeRef);
    expect(cu.scopeRef.current).toBe(corpo());
    // as setas vêm logo depois do anel, em todo desenho (o teste de fonte `cursores-do-registro-telas` confere a mesma ordem no código)
    expect(m.colab.ordem.slice(0, 2)).toEqual(["anel", "setas"]);
    m.colab.ordem.forEach((v, i, todos) => expect(v === "anel" ? todos[i + 1] : todos[i - 1], `posição ${i}`).toBe(v === "anel" ? "setas" : "anel"));
  });

  it("colab_ida_e_volta: o caminho que SAI do foco de uma célula (`pathDoElemento`) é o que `elementoDoPath` (o do anel de presença de quem recebe) ACHA — a mesma célula, também na linha manual e no nome dela", async () => {
    await montar();
    await clicar(botao("+ Adicionar linha"));
    await digitar(dialogo().querySelector<HTMLInputElement>('input[aria-label="Nome da nova linha"]'), "Cós");
    await clicar(botao("Adicionar"));
    const alvos: Array<[string, HTMLInputElement | null]> = [
      ["cq:busto:38|P", celula("BUSTO", "P")],
      ["cq:ombro_a_ombro:44|GG", celula("OMBRO A OMBRO", "GG")],
      ["cq:m1:34|PPP", celula("Cós", "PPP")],
    ];
    for (const [esperado, el] of alvos) {
      expect(el, esperado).not.toBeNull();
      await focar(el);
      expect(ultima().campoFocado).toBe(esperado);
      expect(elementoDoPath(ultima().campoFocado, corpo())).toBe(el);
      await desfocar(el);
    }
    const nome = campoNome("m-cos")!;   // o nome da linha manual não tem `data-colab-path`: vai pelo rótulo estável
    await focar(nome);
    expect(ultima().campoFocado).toBe("lbl:nome da linha manual 1");
    expect(elementoDoPath(ultima().campoFocado, corpo())).toBe(nome);
  });

  it("colab_leitor: quem só vê também aparece e vê as setas (sem condição de leitura)", async () => {
    m.edita = false;
    await montar();
    expect(m.colab.cursores[m.colab.cursores.length - 1]).toMatchObject({ tela: "cq-pcp", registroId: "m1" });
    expect(m.colab.overlays.length).toBeGreaterThan(0);
  });

  it("colab_banner: sozinho, sem faixa de presença", async () => {
    await montar();
    expect(dialogo().textContent).not.toContain("nesta tela");
  });

  it("colab_banner: quem está junto aparece como 'X também está nesta tela', no topo (fora do corpo que rola)", async () => {
    m.colab.presentes = [{ userId: "u2", nome: "Ana", campoFocado: null }];
    await montar();
    expect(dialogo().textContent).toContain("Ana");
    expect(dialogo().textContent).toContain("também está nesta tela");
    expect(corpo().textContent).not.toContain("também está nesta tela");
  });

  it("colab_aviso: outra pessoa salvou → a lista é relida e o aviso com Recarregar convive com o banner; o digitado fica e NADA grava nem relê a tabela sozinho", async () => {
    m.colab.presentes = [{ userId: "u2", nome: "Ana", campoFocado: "cq:busto:38|P" }];
    const t = await montar({ item: item({ registro: registro({ rev: 1 }) }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    const invalida = vi.spyOn(qc, "invalidateQueries");
    const leiturasAntes = m.leituras.length;
    await act(async () => { ultima().onMudancaServidor(); });
    expect(invalida).toHaveBeenCalledWith({ queryKey: CHAVE_LISTA_CQ_PCP });
    // a lista chega com o `rev` novo (é o que a relida traria): o aviso de sempre, com o botão
    await t.rerender({ item: item({ registro: registro({ rev: 2, linhas: cincoPadrao([{ tam: "38|P", cm: 77 }]) }) }) });
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.conflito);
    expect(botao("Recarregar")).not.toBeNull();
    expect(dialogo().textContent).toContain("também está nesta tela");
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    expect(gravacoes()).toHaveLength(0);
    expect(m.leituras.length).toBe(leiturasAntes);
  });

  it("colab_valida_na_rede: os nomes desta tela passam pelos validadores REAIS (não simulados): tópico do canal, canal das setas e âncora `c:cq:<chave ou m<n>>:<tamanho>` até no pior caso (tamanho de 40; linha manual na posição 80)", () => {
    const uuid = "0b7c3a52-1d2e-4f6a-9c10-5a1d2e3f4a5b";
    expect(resolverTopico({ canal: `colab:cq-pcp:${uuid}`, tenantId: "loja-1" })).toBe(`t:loja-1:colab:cq-pcp:${uuid}`);
    expect(resolverTopico({ canal: `dados:colab:cq-pcp:${uuid}`, tenantId: "loja-1" })).toBe(`t:loja-1:dados:colab:cq-pcp:${uuid}`);
    expect(canalDoRegistro("cq-pcp", uuid)).toBe(`colab-cursor:cq-pcp:${uuid}`);
    // O pior caso agora: a linha padrão de chave mais longa, ou a manual na posição 80 (`m80`); o nome digitado não entra no caminho.
    expect(CQ_PCP_LIMITES.linhas).toBe(80);
    for (const [chave, tam, posicao] of [["busto", "38|P", null], ["ombro_a_ombro", "UN", null], ["comprimento_total", "x".repeat(CQ_PCP_LIMITES.tam), null], ["m-qualquer-nome-longo", "x".repeat(CQ_PCP_LIMITES.tam), 80]] as const) {
      const caminho = caminhoColab(chave, tam, posicao);
      if (posicao) expect(caminho).toBe(`cq:m${posicao}:${tam}`);
      const ancora = { chave: `${PREFIXO_CAMPO}${caminho}`, dx: 0.5, dy: 0.5 };
      expect(ancora.chave.length).toBeLessThanOrEqual(MAX_CHAVE);
      expect(lerAncora(ancora), ancora.chave).toEqual(ancora);
    }
  });

  it("colab_1o_gravar: sem registro salvo (null), a outra pessoa gravar a 1ª vez (a lista traz `rev` 1) é 'alguém salvou' também", async () => {
    const t = await montar({ item: item({ registro: null }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    await t.rerender({ item: item({ registro: registro({ rev: 1 }) }) });
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.conflito);
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
  });
});

// ═══════════════════════════ 6c. O produto saiu da lista (Expedição desfeita ou CQ do tipo desligado) ═══════════════════════════
// A rota diz `saiuDaLista` (o produto ESTAVA na lista, a lista foi relida COM SUCESSO e ele não está mais nela; o teste da rota está em `cq-pcp-lista.test.ts`); a ficha só desenha.
describe("CQ do PCP › Sheet Medidas da Peça: o produto saiu da lista", () => {
  const confirmadoReg = () => registro({ status: "confirmado", rev: 3, linhas: cincoPadrao([{ tam: "38|P", cm: 90 }]), confirmado_em: "2026-12-28T10:00:00Z", confirmado_por_nome: "Ana" });

  it("o_texto: avisa que a Expedição foi desfeita ou o CQ do tipo foi desligado, e pede para fechar a ficha", () => {
    expect(TEXTO_SAIU_DA_LISTA).toBe("Este produto saiu da lista do CQ: a Expedição foi desfeita ou o CQ deste tipo de produto foi desligado na Config da Loja. Feche a ficha.");
  });

  it("saiu_da_lista: aviso âmbar (sem Recarregar), Salvar e Confirmar travados com o MOTIVO no rodapé, o digitado FICA, nada grava; voltando para a lista tudo volta ao normal", async () => {
    const t = await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    expect(aviso()).toEqual([]);                                        // ainda na lista: normal
    expect(desligado(botao("Salvar"))).toBe(false);
    expect(desligado(botao("Confirmar"))).toBe(false);
    await t.rerender({ saiuDaLista: true });
    expect(aviso()).toEqual([TEXTO_SAIU_DA_LISTA]);
    expect(dialogo().querySelector('[role="alert"]')!.className).toContain("amber");   // o mesmo âmbar dos outros avisos da ficha
    expect(botao("Recarregar")).toBeNull();                              // reler a tabela não traz o produto de volta
    expect(desligado(botao("Salvar"))).toBe(true);
    expect(desligado(botao("Confirmar"))).toBe(true);
    expect(motivo()).toBe(TEXTO_SAIU_DA_LISTA);
    expect(botao("Confirmar")!.getAttribute("aria-describedby")).toBe("cq-pcp-motivo");
    expect(celula("BUSTO", "P")!.value).toBe("38,5");                   // o que foi digitado continua na tela
    expect(dialogo().textContent).toContain(NAO_SALVO);
    await clicar(botao("Salvar"));
    await clicar(botao("Confirmar"));
    expect(m.chamadas).toEqual([]);                                      // nenhuma gravação foi tentada
    await t.rerender({ saiuDaLista: false });                            // a Expedição foi refeita: o produto voltou
    expect(aviso()).toEqual([]);
    expect(motivo()).toBeNull();
    expect(desligado(botao("Salvar"))).toBe(false);
    expect(desligado(botao("Confirmar"))).toBe(false);
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
  });

  it("saiu_da_lista: com digitação, Cancelar continua valendo e pergunta 'Descartar alterações?' (Continuar editando mantém; Descartar fecha)", async () => {
    const t = await montar();
    await digitar(celula("BUSTO", "P"), "38,5");
    await t.rerender({ saiuDaLista: true });
    expect(desligado(botao("Cancelar"))).toBe(false);
    await clicar(botao("Cancelar"));
    expect(alerta()!.textContent).toContain("Descartar alterações?");
    expect(fechou).toBe(0);
    await clicar(botao("Continuar editando", alerta()!));
    await flush();
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
    await clicar(botao("Cancelar"));
    await clicar(botao("Descartar", alerta()!));
    await flush();
    expect(fechou).toBe(1);
  });

  it("saiu_da_lista: sem digitação, Cancelar fecha direto (fechar nunca fica preso)", async () => {
    await montar({ saiuDaLista: true });
    expect(aviso()).toEqual([TEXTO_SAIU_DA_LISTA]);
    await clicar(botao("Cancelar"));
    expect(alerta()).toBeNull();
    expect(fechou).toBe(1);
  });

  it("saiu_da_lista (confirmado): o Reabrir também trava e o motivo aparece no rodapé; com o produto de volta o Reabrir volta", async () => {
    const t = await montar({ item: item({ status: "confirmado", registro: confirmadoReg() }) });
    expect(desligado(botao("Reabrir"))).toBe(false);
    expect(motivo()).toBeNull();
    await t.rerender({ item: item({ status: "confirmado", registro: confirmadoReg() }), saiuDaLista: true });
    expect(aviso()).toEqual([TEXTO_SAIU_DA_LISTA]);
    expect(desligado(botao("Reabrir"))).toBe(true);
    expect(motivo()).toBe(TEXTO_SAIU_DA_LISTA);
    expect(botao("Reabrir")!.getAttribute("aria-describedby")).toBe("cq-pcp-motivo");
    await clicar(botao("Reabrir"));
    expect(m.chamadas).toEqual([]);
    await t.rerender({ item: item({ status: "confirmado", registro: confirmadoReg() }), saiuDaLista: false });
    expect(aviso()).toEqual([]);
    expect(desligado(botao("Reabrir"))).toBe(false);
  });

  it("saiu_da_lista (leitor): vê o aviso, o Voltar navega e não aparece o motivo do botão (esse é de quem edita)", async () => {
    m.edita = false;
    await montar({ saiuDaLista: true });
    expect(aviso()).toEqual([TEXTO_SAIU_DA_LISTA]);
    expect(motivo()).toBeNull();
    await clicar(botao("Voltar"));
    expect(fechou).toBe(1);
  });

  it("saiu_da_lista: o aviso de sumiço vale mais que o de um erro de gravação anterior (sem o 'Recarregar' que não adianta); ao voltar, o `defasado`/Recarregar de sempre segue", async () => {
    const t = await montar({ item: item({ registro: registro({ rev: 1 }) }) });
    await digitar(celula("BUSTO", "P"), "38,5");
    m.respostas.salvar_cq_pcp = { error: { code: "P0409", message: "conflito_versao: cq_pcp" } };
    await clicar(botao("Salvar"));
    await flush();
    expect(botao("Recarregar")).not.toBeNull();
    await t.rerender({ item: item({ registro: registro({ rev: 2, linhas: cincoPadrao([{ tam: "38|P", cm: 77 }]) }) }), saiuDaLista: true });
    expect(aviso()).toEqual([TEXTO_SAIU_DA_LISTA]);
    expect(botao("Recarregar")).toBeNull();
    expect(motivo()).toBe(TEXTO_SAIU_DA_LISTA);
    await t.rerender({ item: item({ registro: registro({ rev: 2, linhas: cincoPadrao([{ tam: "38|P", cm: 77 }]) }) }), saiuDaLista: false });
    expect(aviso()[0]).toContain(TEXTOS_CQ_PCP.conflito);
    expect(botao("Recarregar")).not.toBeNull();
    expect(celula("BUSTO", "P")!.value).toBe("38,5");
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

  it("colab_tabela: `ColabTabela` inclui 'producao_cq_pcp' e o Sheet chama useColabRegistro com tabela 'producao_cq_pcp' e filtroColuna 'modelo_id' (sem efeito novo no Sheet)", () => {
    const hook = ler("src/hooks/useColabRegistro.ts");
    const tipo = hook.match(/export type ColabTabela\s*=([^;]*);/)?.[1] ?? "";
    expect(tipo).toContain('"producao_cq_pcp"');
    const t = ler("src/components/pcp/CqPcpDetail.tsx");
    const chamada = t.match(/useColabRegistro\(\{[\s\S]*?\n  \}\);/)?.[0] ?? "";
    expect(chamada).toContain('tabela: "producao_cq_pcp"');
    expect(chamada).toContain('filtroColuna: "modelo_id"');
    expect(t).toMatch(/import \{ useColabRegistro \} from "@\/hooks\/useColabRegistro"/);
    expect(t).not.toMatch(/useEffect|useLayoutEffect/);
    expect(ler("src/components/pcp/cq-pcp-detail/TabelaMedidas.tsx")).toContain("data-colab-path");
  });
});
