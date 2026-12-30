// @vitest-environment happy-dom
// Lacrado (dez/2026) — Task 6: o Sheet do Planejamento. O Select "Lacrado" Não/Sim virou o botão Fechar/Reabrir (permissão própria, pedido de confirmação,
// P0409 relê o card); fechado, o Status mostra "Lacrado" e a grade PLANEJADA trava na tela (só ela: consumo e aviamentos seguem editáveis).
// Monta o `PlanejamentoDetail` REAL com o Supabase falso do `_fix_hidratacao` (mesmo harness do `planejamento-leitor-navega`).
// Plano: docs/superpowers/plans/2026-12-18-lacrado-fechar-trava-grade.md (Task 6, itens a–h). Spec: docs/superpowers/specs/2026-12-18-lacrado-fechar-trava-grade-design.md.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
// Perfil MUTÁVEL lido pelo mock do `useAuth` (o `vi.mock` é içado: o perfil de cada teste entra por aqui, antes de montar).
const PERFIL = vi.hoisted(() => ({ editar: new Set<string>() }));

vi.mock("@/integrations/supabase/client", async () => ({ supabase: (await import("./_fix_hidratacao/fake-supabase")).FAKE.supabase }));
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: false, isSuperAdmin: false, isTenantAdmin: false, permissions: [],
    canView: () => true, canEdit: (p: string) => PERFIL.editar.has(p), loading: false, signOut: async () => {},
  };
  return { useAuth: () => AUTH };
});
vi.mock("@/hooks/useActiveTenantId", () => ({ useActiveTenantId: () => "t1" }));
vi.mock("@/hooks/useTenantModules", () => {
  const modules = { cadastro: true, criacao: true, entrada_saida: true, producao: true, financeiro: true, dashboard: true, otb: false, produto_acabado: false, produto_importado: false, etapas_pl: false };
  return { useTenantModules: () => ({ modules, isModuleEnabled: (k: string) => !!(modules as any)[k], isStockOnly: false, firstActiveModulePath: "/", isLoading: false }) };
});
vi.mock("@tanstack/react-router", async (orig) => {
  const m: any = await orig();
  const { createElement } = await import("react");
  return {
    ...m,
    createFileRoute: () => (opts: any) => ({ options: opts }),
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => () => {},
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("@/hooks/useSignedUrl", () => ({ useSignedUrl: (path?: string | null) => (path ? `https://img.test/${path}` : null) }));
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { act, createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./_fix_hidratacao/fake-supabase";
import { montar, aguardar, esperar, clicar, digitar, botaoPorTexto } from "./_fix_hidratacao/dom-helpers";
import { PlanejamentoDetail } from "@/components/planejamento/PlanejamentoDetail";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ImportarDadosDialog } from "@/components/desenvolvimento/importar/ImportarDadosDialog";
import { GradeRevendaSecao } from "@/components/planejamento/planejamento-detail/RevendaSetores";
import { camposParaDuplicar } from "@/components/planejamento/planejamento-detail/helpers";
import { draftFromModeloRow, emptyDraft } from "@/components/planejamento/modelo-shared";
import { TEXTO_EXCLUIR_LACRADO } from "@/lib/lacrado-excluir";
import { textoExcluirTravado } from "@/lib/integracao/trava";
import {
  CHAVE_FECHAR_LACRADO, MOTIVO_LACRADO_ATUALIZANDO, MOTIVO_LACRADO_SALVE_ANTES, MOTIVO_LACRADO_SEM_PERMISSAO, MOTIVO_LACRADO_SO_LE, TEXTO_COR_COM_GRADE, TEXTO_COR_MUDARIA_ORDEM,
  TEXTO_LACRADO_OUTRA_PESSOA_SALVOU, textoDesfeitoPeloLacre, textoGateOrdemLacrado, textoGradeLacrada,
} from "@/lib/lacrado";

const PLANEJAMENTO = "criacao_planejamento";
const DESENVOLVIMENTO = "criacao_desenvolvimento";
const ler = (p: string) => readFileSync(p, "utf8");

const TAMANHOS = ["34|PPP", "36|PP", "38|P", "40|M", "42|G", "44|GG"];
const PROP = { "34|PPP": 1, "36|PP": 2, "38|P": 3, "40|M": 3, "42|G": 0, "44|GG": 0 };
const GRADE = { "34|PPP": 10, "36|PP": 20, "38|P": 30, "40|M": 30, "42|G": 0, "44|GG": 0 };
const QUANDO = "2026-12-17T15:00:00.000Z";

const linhaModelo = (extra: Record<string, unknown> = {}) => ({
  id: "m1", tenant_id: "t1", nome: "VESTIDO TESTE", ref: "", origem: "interno", status_planejamento: "planejado", versao: 1,
  titulo_pagina: null, ncm: "6104.4300", peso_kg: null, rev: 5, ordem_criacao_enviada: false, enviado_cad: false, lancado: false,
  lacrado: false, lacrado_em: null, lacrado_por_nome: null,
  tamanho_tipo: "letra", tecidos_planejados: [], fotos_modelo: [], fotos_referencia: [], proporcoes: PROP, ...extra,
});
// N-3: o aviso do Sheet traz o nome do produto (o da tela); o card semeado se chama assim.
const NOME_PRODUTO = "VESTIDO TESTE";
const LACRADO_ANA = { lacrado: true, lacrado_em: QUANDO, lacrado_por_nome: "Ana Lima" };

/** O card com o Tecido 1 (cor Azul com grade 90) e um aviamento ainda vazio — o que o lacre trava (a grade) e o que continua livre (consumo, aviamentos). */
function semearCard(extra: Record<string, unknown> = {}) {
  FAKE.linhas.modelos = [linhaModelo(extra)];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"], tamanhos_grade: TAMANHOS }];
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1", nome: "Editor QA" }];
  FAKE.linhas.artigos = [{ id: "a1", nome: "VISCOSE LISA", preco: 10, unidade_medida: "metro", categoria_tecido_id: null, largura_estimada: 1.5 }];
  FAKE.linhas.variantes_tecido = [{ id: "v1", artigo_id: "a1", nome_variante: "Azul", codigo_variante: "AZ", cor: { nome: "Azul", sigla_sku: "AZ" }, apelido: null }];
  FAKE.linhas.modelo_tecidos = [{ id: "mt1", modelo_id: "m1", artigo_id: "a1", numero: 1, tipo: "tecido", consumo: 1.2, loss_percent: 0, custo_previsto: 12 }];
  FAKE.linhas.modelo_tecido_variantes = [{
    modelo_tecido_id: "mt1", variante_tecido_id: "v1", ordem: 1, multiplicador: 1, complementa_variante_ids: [], variantes_tecido: { artigo_id: "a1" },
  }];
  FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 1, grades: GRADE, grade_total: 90 }];
}

/** Tecido 1 com 4 cores: Azul (tem peça) · Verde (sem peça, ANTES da Rosa) · Rosa (tem peça) · Preto (sem peça, DEPOIS de todas as que têm). */
function semearQuatroCores() {
  const nomes = ["Azul", "Verde", "Rosa", "Preto"];
  FAKE.linhas.variantes_tecido = nomes.map((n, i) => ({ id: `v${i + 1}`, artigo_id: "a1", nome_variante: n, codigo_variante: n.slice(0, 2).toUpperCase(), cor: { nome: n, sigla_sku: n.slice(0, 2).toUpperCase() }, apelido: null }));
  FAKE.linhas.modelo_tecido_variantes = nomes.map((_, i) => ({
    modelo_tecido_id: "mt1", variante_tecido_id: `v${i + 1}`, ordem: i + 1, multiplicador: 1, complementa_variante_ids: [], variantes_tecido: { artigo_id: "a1" },
  }));
  FAKE.linhas.modelo_grades = [
    { modelo_id: "m1", variante_numero: 1, grades: GRADE, grade_total: 90 },
    { modelo_id: "m1", variante_numero: 3, grades: GRADE, grade_total: 90 },
  ];
}

// ── o RPC falso do servidor: fechar/reabrir mexem na linha do card como as RPCs reais (o refetch que vem depois não pode desfazer o lacre) ──────────────────────────
const rpcOriginal = FAKE.supabase.rpc;
type Resposta = { data: unknown; error: unknown };
function servidorLacrado(erroAoFechar: unknown = null) {
  FAKE.supabase.rpc = (nome: string, args?: unknown) => {
    const r = rpcOriginal(nome, args); // registra a chamada em FAKE.chamadas
    if (nome === "fechar_lacrado" || nome === "reabrir_lacrado") {
      return r.then((): Resposta => {
        if (nome === "fechar_lacrado" && erroAoFechar) return { data: null, error: erroAoFechar };
        const linha = FAKE.linhas.modelos[0];
        const fecha = nome === "fechar_lacrado";
        Object.assign(linha, { lacrado: fecha, lacrado_em: fecha ? QUANDO : null, lacrado_por_nome: fecha ? "Editor QA" : null, rev: Number(linha.rev) + 1 });
        return { data: { lacrado: fecha, em: linha.lacrado_em, por_nome: linha.lacrado_por_nome, rev: linha.rev }, error: null };
      });
    }
    return r;
  };
}

// ── consultas na tela ───────────────────────────────────────────────────────────────────────────────────────────────
const campo = (path: string) => document.querySelector<HTMLInputElement>(`[data-colab-path="${path}"]`);
const cabecalho = (id: string) => document.querySelector<HTMLElement>(`[data-secao="${id}"] [aria-expanded]`);
const porTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const botaoLacre = () => document.querySelector<HTMLButtonElement>('[data-testid="lacrado-botao"]');
const botaoSalvar = () => document.querySelector<HTMLButtonElement>('button[aria-label="Salvar"]');
/** Controle desabilitado: pelo próprio `disabled` OU por um `fieldset[disabled]` ancestral (regra do HTML; o happy-dom não propaga). */
const travado = (el: Element) => (el as HTMLButtonElement).disabled === true || el.closest("fieldset[disabled]") !== null;
const getsModelo = () => FAKE.chamadas.filter((c) => c.tabela === "modelos" && c.op === "select" && c.filtros.some((f) => f.col === "id" && f.val === "m1")).length;
const chamadasRpc = (nome: string) => FAKE.chamadas.filter((c) => c.tabela === `rpc:${nome}`);

let desmontar: (() => Promise<void>) | null = null;
/** O QueryClient do Sheet aberto (o teste "faz o tempo real chegar" invalidando o card, o mesmo caminho do Realtime). */
let qcAtual: QueryClient | null = null;
async function abrirSheet() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
  qcAtual = qc;
  const m = await montar(createElement(QueryClientProvider, { client: qc },
    createElement(SidebarProvider, null,
      createElement(PlanejamentoDetail, { modeloId: "m1", onClose: () => {}, onSaved: () => {} }))));
  desmontar = m.desmontar;
  await aguardar(() => campo("ncm")?.value === "6104.4300", "seed do card");
  await aguardar(() => !!cabecalho("grade"), "seção Grade na tela");
  await esperar(50);
}
const abrirSecao = async (id: string) => {
  if (cabecalho(id)!.getAttribute("aria-expanded") !== "true") await clicar(cabecalho(id)!);
  await esperar(30);
};

beforeEach(() => {
  FAKE.reset();
  PERFIL.editar.clear();
  FAKE.linhas.tenants = [{ id: "t1", nome: "Loja Teste" }];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { FAKE.supabase.rpc = rpcOriginal; await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

describe("(a) o Select Não/Sim sumiu; no lugar, o botão Fechar ao lado do Status", () => {
  it("card aberto: botão 'Fechar', sem o Select 'Lacrado' nem o caminho de edição do rascunho; Status segue sendo o Select", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard();
    await abrirSheet();
    const b = botaoLacre()!;
    expect(b).not.toBeNull();
    expect((b.textContent ?? "").trim()).toBe("Fechar");
    expect(document.querySelector('[data-colab-path="lacrado"]')).toBeNull();
    expect(porTestId("status-lacrado-leitura")).toBeNull(); // aberto: Status é o Select de sempre
    expect(porTestId("lacrado-texto")).toBeNull(); // aberto: nada de "Fechado por …"
    // o botão mora na mesma linha (L1) do Status, depois dele
    const l1 = b.closest('[data-testid="lacrado-campo"]')!.parentElement!;
    expect(l1.textContent).toContain("Status");
    expect(l1.textContent!.indexOf("Status")).toBeLessThan(l1.textContent!.indexOf("Lacrado"));
  });

  it("card NOVO (ainda sem Salvar): não há o que fechar — a célula do Lacrado não aparece", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    FAKE.linhas.tenant_config = [{ tenant_id: "t1", status_kanban: ["Em Modelagem", "Aprovado"], tamanhos_grade: TAMANHOS }];
    FAKE.linhas.users = [{ id: "u1", tenant_id: "t1", nome: "Editor QA" }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryDelay: 0 } } });
    const m = await montar(createElement(QueryClientProvider, { client: qc },
      createElement(SidebarProvider, null, createElement(PlanejamentoDetail, { modeloId: null, onClose: () => {}, onSaved: () => {} }))));
    desmontar = m.desmontar;
    await aguardar(() => !!document.querySelector('[data-colab-path="ncm"]'), "formulário do card novo");
    await esperar(50);
    expect(porTestId("lacrado-campo")).toBeNull();
    expect(botaoLacre()).toBeNull();
    expect(chamadasRpc("fechar_lacrado")).toHaveLength(0);
  });

  it("card fechado por Ana: botão 'Reabrir' + 'Fechado por Ana Lima, dd/mm hh:mm'", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard(LACRADO_ANA);
    await abrirSheet();
    expect((botaoLacre()!.textContent ?? "").trim()).toBe("Reabrir");
    expect(porTestId("lacrado-texto")!.textContent).toMatch(/^Fechado por Ana Lima, 17\/12 \d{2}:\d{2}$/);
  });

  it("lacrado ANTIGO (sem nome nem data): só 'Fechado'", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard({ lacrado: true });
    await abrirSheet();
    expect(porTestId("lacrado-texto")!.textContent).toBe("Fechado");
    expect((botaoLacre()!.textContent ?? "").trim()).toBe("Reabrir");
  });
});

describe("(b) clicar abre o pedido de confirmação; confirmar chama fechar_lacrado com o rev do card", () => {
  beforeEach(() => { PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO); semearCard(); servidorLacrado(); });

  it("Fechar → AlertDialog → 'Fechar produto' → RPC fechar_lacrado(_modelo_id, _rev_base = 5); a tela vira Reabrir + Status 'Lacrado'", async () => {
    await abrirSheet();
    await clicar(botaoLacre()!);
    await aguardar(() => (document.body.textContent ?? "").includes("Fechar o produto?"), "pedido de confirmação");
    expect(chamadasRpc("fechar_lacrado")).toHaveLength(0); // abrir o pedido não chama nada
    await clicar(botaoPorTexto("Fechar produto")!);
    await aguardar(() => chamadasRpc("fechar_lacrado").length === 1, "RPC fechar_lacrado");
    expect(chamadasRpc("fechar_lacrado")[0].payload).toEqual({ _modelo_id: "m1", _rev_base: 5 });
    await aguardar(() => (botaoLacre()!.textContent ?? "").trim() === "Reabrir", "botão vira Reabrir");
    expect(toastMock.success).toHaveBeenCalledWith("Produto lacrado");
    expect(porTestId("status-lacrado-leitura")!.textContent).toContain("Lacrado");
    await abrirSecao("grade");
    await aguardar(() => !!porTestId("aviso-grade-lacrada"), "a grade já trava (sem fechar e abrir o Sheet)");
    expect(travado(campo("grade-cell:1:34|PPP")!)).toBe(true);
  });

  it("Cancelar não chama nada", async () => {
    await abrirSheet();
    await clicar(botaoLacre()!);
    await aguardar(() => !!botaoPorTexto("Cancelar"), "botão Cancelar do pedido");
    await clicar(botaoPorTexto("Cancelar")!);
    await esperar(30);
    expect(chamadasRpc("fechar_lacrado")).toHaveLength(0);
    expect((botaoLacre()!.textContent ?? "").trim()).toBe("Fechar");
  });

  it("Reabrir também pergunta; confirmar chama reabrir_lacrado só com o _modelo_id e o Status volta a ser o Select", async () => {
    semearCard(LACRADO_ANA);
    await abrirSheet();
    await clicar(botaoLacre()!);
    await aguardar(() => (document.body.textContent ?? "").includes("Reabrir o lacrado?"), "pedido de reabrir");
    await clicar(botaoPorTexto("Reabrir lacrado")!);
    await aguardar(() => chamadasRpc("reabrir_lacrado").length === 1, "RPC reabrir_lacrado");
    expect(chamadasRpc("reabrir_lacrado")[0].payload).toEqual({ _modelo_id: "m1" });
    await aguardar(() => (botaoLacre()!.textContent ?? "").trim() === "Fechar", "botão volta a Fechar");
    expect(toastMock.success).toHaveBeenCalledWith("Lacrado reaberto");
    expect(porTestId("status-lacrado-leitura")).toBeNull();
    expect(porTestId("aviso-grade-lacrada")).toBeNull();
  });
});

describe("(c) rascunho sujo e falta de permissão: o botão aparece desabilitado COM o motivo (não some)", () => {
  it("com alteração não salva: desabilitado + 'Salve as alterações do card antes.' visível; salvar libera", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard();
    await abrirSheet();
    expect(botaoLacre()!.disabled).toBe(false);
    await digitar(campo("titulo_pagina")!, "Título que ainda não foi salvo");
    await aguardar(() => botaoLacre()!.disabled, "botão desabilita com rascunho sujo");
    expect(porTestId("lacrado-motivo")!.textContent).toBe(MOTIVO_LACRADO_SALVE_ANTES);
    expect(botaoLacre()!.closest("[title]")?.getAttribute("title")).toBe(MOTIVO_LACRADO_SALVE_ANTES); // hover no celular não existe: o texto é VISÍVEL; no desktop vai também no title
  });

  it("sem a permissão Fechar/reabrir lacrado: botão desabilitado com o motivo (quem só edita o Planejamento)", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO);
    semearCard();
    await abrirSheet();
    expect(botaoLacre()).not.toBeNull();
    expect(botaoLacre()!.disabled).toBe(true);
    expect(porTestId("lacrado-motivo")!.textContent).toBe(MOTIVO_LACRADO_SEM_PERMISSAO);
  });

  it("quem só LÊ o Planejamento vê o botão desabilitado (e o RPC nunca é chamado)", async () => {
    semearCard(LACRADO_ANA);
    await abrirSheet();
    expect(travado(botaoLacre()!)).toBe(true);
    await clicar(botaoLacre()!);
    await esperar(30);
    expect(chamadasRpc("fechar_lacrado")).toHaveLength(0);
    expect(chamadasRpc("reabrir_lacrado")).toHaveLength(0);
    expect(document.body.textContent ?? "").not.toContain("Reabrir o lacrado?");
  });

  it("produto reprovado: não fecha ('Produto reprovado não pode ser fechado.')", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard({ status_planejamento: "reprovado" });
    await abrirSheet();
    expect(botaoLacre()!.disabled).toBe(true);
    expect(porTestId("lacrado-motivo")!.textContent).toBe("Produto reprovado não pode ser fechado.");
  });

  it("card sem nenhuma peça na grade: não fecha ('Preencha a grade do produto antes de fechar.')", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard();
    FAKE.linhas.modelo_grades = [];
    await abrirSheet();
    await aguardar(() => botaoLacre()!.disabled, "botão desabilita sem grade");
    expect(porTestId("lacrado-motivo")!.textContent).toBe("Preencha a grade do produto antes de fechar.");
  });
});

describe("(d) fechado: o Status vira leitura com 'Lacrado' (ou 'Reprovado')", () => {
  it("fechado: caixa de leitura 'Lacrado' no lugar do Select de Status", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard(LACRADO_ANA);
    await abrirSheet();
    const caixa = porTestId("status-lacrado-leitura")!;
    expect(caixa).not.toBeNull();
    expect(caixa.textContent).toContain("Lacrado");
    expect(caixa.tagName === "INPUT" ? (caixa as HTMLInputElement).readOnly : true).toBe(true);
  });
  it("fechado e reprovado: 'Reprovado' vence", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard({ ...LACRADO_ANA, status_planejamento: "reprovado" });
    await abrirSheet();
    expect(porTestId("status-lacrado-leitura")!.textContent).toContain("Reprovado");
    expect(porTestId("status-lacrado-leitura")!.textContent).not.toContain("Lacrado");
  });
});

describe("(e) fechado: só a grade trava; consumo e aviamentos seguem editáveis", () => {
  beforeEach(() => { PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO); semearCard(LACRADO_ANA); });

  it("aviso da grade com o nome de quem fechou; proporção, total por cor, células e 'Cálculo automático' desabilitados; digitar não muda nada", async () => {
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => !!campo("grade-total:1"), "grade da cor 1 na tela");
    expect(porTestId("aviso-grade-lacrada")!.textContent).toBe(textoGradeLacrada({ porNome: "Ana Lima" }));
    const secao = document.querySelector<HTMLElement>('[data-secao="grade"]')!;
    const entradas = Array.from(secao.querySelectorAll<HTMLInputElement>("input"));
    expect(entradas.length).toBeGreaterThan(10); // proporções (6) + total + células (6) + a caixa do automático
    for (const el of entradas) expect(travado(el), `${el.type}/${el.getAttribute("data-colab-path") ?? el.placeholder}`).toBe(true);
    expect(secao.querySelector<HTMLInputElement>('input[type="checkbox"]')).not.toBeNull();
    // o handler também é no-op (a trava não depende só do fieldset): um evento de digitação FORÇADO nas células e no total não mexe na grade — nada fica "não salvo"
    // (o campo mostra o que foi digitado, o `NumberInput` guarda o próprio texto; o que vale é o estado da ficha → o botão Reabrir segue habilitado, sem o motivo "Salve antes").
    await digitar(campo("grade-cell:1:34|PPP")!, "99");
    await digitar(campo("grade-total:1")!, "500");
    await esperar(40);
    expect(botaoLacre()!.disabled).toBe(false);
    expect(porTestId("lacrado-motivo")).toBeNull();
  });

  it("consumo do Tecido 1 e 'Adicionar aviamento' continuam editáveis; a cor do Tecido 1 que tem grade não troca nem sai", async () => {
    await abrirSheet();
    await abrirSecao("tecidos");
    await abrirSecao("aviamentos");
    await aguardar(() => !!document.querySelector('[data-secao="tecidos"] input[placeholder="ex. 0,000"]'), "consumo do Tecido 1");
    const consumo = document.querySelector<HTMLInputElement>('[data-secao="tecidos"] input[placeholder="ex. 0,000"]')!;
    expect(travado(consumo)).toBe(false);
    const add = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-secao="aviamentos"] button')).find((b) => (b.textContent ?? "").includes("Adicionar aviamento"));
    expect(add, "botão + Adicionar aviamento").toBeDefined();
    expect(travado(add!)).toBe(false);
    // Tecido 1: o Select da Variante 1 (Azul, com grade) está desabilitado; o da Variante 2 (vazio) segue livre
    const combos = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-secao="tecidos"] button[role="combobox"]'));
    const v1 = combos.find((b) => (b.textContent ?? "").includes("Azul"));
    const v2 = combos.find((b) => (b.textContent ?? "").includes("Variante 2"));
    expect(v1, "Select da Variante 1").toBeDefined();
    expect(v1!.disabled).toBe(true);
    expect(v2, "Select da Variante 2 (vazia)").toBeDefined();
    expect(v2!.disabled).toBe(false);
  });

  it("tirar cor do Tecido 1: com grade = 'grade' (Select travado); sem grade ANTES de cor com grade = 'ordem' ('— Remover —' travado, trocar livre); sem grade DEPOIS de todas = pode sair", async () => {
    semearQuatroCores();
    await abrirSheet();
    await abrirSecao("tecidos");
    const combos = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-secao="tecidos"] button[role="combobox"]'));
    const cor = (nome: string) => combos().find((b) => (b.textContent ?? "").includes(nome));
    await aguardar(() => !!cor("Preto"), "as 4 cores do Tecido 1 na tela");
    // (1) cor com grade: o Select inteiro está travado
    expect(cor("Azul")!.disabled).toBe(true);
    expect(cor("Rosa")!.disabled).toBe(true);
    // (2) Verde (sem grade, antes da Rosa): o Select abre (dá para TROCAR a cor), mas '— Remover —' fica travado
    expect(cor("Verde")!.disabled).toBe(false);
    // (3) Preto (sem grade, depois de todas as que têm): livre
    expect(cor("Preto")!.disabled).toBe(false);
    // cada motivo no seu "i": 2 de 'grade' (Azul, Rosa), 1 de 'ordem' (Verde), nenhum no Preto
    const iGrade = Array.from(document.querySelectorAll<HTMLElement>('[aria-label="Por que esta cor está travada"]'));
    const iOrdem = Array.from(document.querySelectorAll<HTMLElement>('[aria-label="Por que esta cor não pode ser tirada"]'));
    expect(iGrade).toHaveLength(2);
    expect(iOrdem).toHaveLength(1);
    await clicar(iGrade[0]);
    await aguardar(() => !!porTestId("motivo-cor-lacrada"), "motivo da cor com grade");
    expect(porTestId("motivo-cor-lacrada")!.getAttribute("data-motivo")).toBe("grade");
    expect(porTestId("motivo-cor-lacrada")!.textContent).toBe(TEXTO_COR_COM_GRADE);
    await clicar(iGrade[0]); // fecha
    await clicar(iOrdem[0]);
    await aguardar(() => porTestId("motivo-cor-lacrada")?.getAttribute("data-motivo") === "ordem", "motivo da cor que mudaria a ordem");
    expect(porTestId("motivo-cor-lacrada")!.textContent).toBe(TEXTO_COR_MUDARIA_ORDEM);
    await clicar(iOrdem[0]);
    // o menu do Verde: '— Remover —' desabilitado; Enter nele não tira a cor
    const opcao = (t: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((o) => (o.textContent ?? "").includes(t)) ?? null;
    const tecla = async (el: HTMLElement, key: string) => { await esperar(0); el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); await esperar(40); };
    await tecla(cor("Verde")!, "Enter");
    await aguardar(() => !!opcao("Remover"), "menu do Verde aberto");
    expect(opcao("Remover")!.getAttribute("aria-disabled")).toBe("true");
    await tecla(opcao("Remover")!, "Enter");
    expect(cor("Verde"), "Verde continua na grade").toBeDefined();
    await tecla(document.activeElement as HTMLElement ?? document.body, "Escape");
    // o menu do Preto: '— Remover —' livre; tira a cor (fica o espaço "Variante 4") e o card passa a ter alteração não salva
    await aguardar(() => !opcao("Remover"), "menu do Verde fechado");
    await tecla(cor("Preto")!, "Enter");
    await aguardar(() => !!opcao("Remover"), "menu do Preto aberto");
    expect(opcao("Remover")!.getAttribute("aria-disabled")).not.toBe("true");
    await tecla(opcao("Remover")!, "Enter");
    await aguardar(() => !cor("Preto") && !!cor("Variante 4"), "Preto saiu do Tecido 1");
    expect(botaoLacre()!.disabled).toBe(true); // alteração não salva
  });

  it("card ABERTO: nada disso trava (controle) — o aviso não existe e as células editam", async () => {
    FAKE.linhas.modelos = [linhaModelo()];
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => !!campo("grade-total:1"), "grade da cor 1 na tela");
    expect(porTestId("aviso-grade-lacrada")).toBeNull();
    expect(travado(campo("grade-cell:1:34|PPP")!)).toBe(false);
    await digitar(campo("grade-cell:1:34|PPP")!, "11");
    expect(campo("grade-cell:1:34|PPP")!.value).toBe("11");
    await aguardar(() => botaoLacre()!.disabled, "a edição da célula vira 'não salvo' (o botão Fechar desabilita)"); // o controle do teste acima: aqui o handler FUNCIONA
  });
});

describe("(f) o payload do cabeçalho NÃO leva a chave lacrado", () => {
  it("o Draft não tem mais lacrado/lacrado_em/lacrado_por_nome (nem na linha vazia nem na linha lida de um card lacrado)", () => {
    for (const d of [emptyDraft(), draftFromModeloRow({ ...LACRADO_ANA })]) {
      expect(d).not.toHaveProperty("lacrado");
      expect(d).not.toHaveProperty("lacrado_em");
      expect(d).not.toHaveProperty("lacrado_por_nome");
    }
  });
  it("Salvar de um card LACRADO: o `_header` da RPC sai sem lacrado, lacrado_em e lacrado_por_nome", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard(LACRADO_ANA);
    await abrirSheet();
    await digitar(campo("titulo_pagina")!, "Título editado com o card lacrado");
    await aguardar(() => !botaoSalvar()!.disabled, "Salvar habilitado");
    await clicar(botaoSalvar()!);
    await aguardar(() => chamadasRpc("salvar_card_planejamento").length > 0, "RPC salvar_card_planejamento");
    const header = (chamadasRpc("salvar_card_planejamento").at(-1)!.payload as { _header: Record<string, unknown> })._header;
    expect(header.titulo_pagina).toBe("Título editado com o card lacrado");
    for (const k of ["lacrado", "lacrado_em", "lacrado_por_nome"]) expect(header, k).not.toHaveProperty(k);
  });
  it("o orquestrador lê o lacre do card em cache e o Salvar não o menciona (porta de código)", () => {
    expect(ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts")).not.toMatch(/lacrad/i);
    expect(ler("src/components/planejamento/PlanejamentoDetail.tsx")).toContain("lacreDaLinha(modeloData");
  });
});

describe("(g) P0409 no Fechar: relê o card e avisa", () => {
  it("'Outra pessoa salvou; confira a grade e feche de novo' + o card é lido de novo", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard();
    servidorLacrado({ code: "P0409", message: "conflito_versao: modelo" });
    await abrirSheet();
    const antes = getsModelo();
    await clicar(botaoLacre()!);
    await aguardar(() => !!botaoPorTexto("Fechar produto"), "pedido de confirmação");
    await clicar(botaoPorTexto("Fechar produto")!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro");
    expect(toastMock.error).toHaveBeenCalledWith(TEXTO_LACRADO_OUTRA_PESSOA_SALVOU);
    await aguardar(() => getsModelo() > antes, "releitura do card");
    expect((botaoLacre()!.textContent ?? "").trim()).toBe("Fechar"); // nada lacrou
  });
  it("outra recusa (grade travada por outra pessoa): texto PT do servidor, sem o aviso de 'feche de novo'", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard();
    servidorLacrado({ code: "P0001", message: "lacrado_sem_grade" });
    await abrirSheet();
    await clicar(botaoLacre()!);
    await aguardar(() => !!botaoPorTexto("Fechar produto"), "pedido de confirmação");
    await clicar(botaoPorTexto("Fechar produto")!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro");
    expect(toastMock.error).toHaveBeenCalledWith("Preencha a grade do produto antes de fechar.");
  });
});

describe("(h) Duplicar / nova versão nasce sem lacrado, lacrado_em e lacrado_por_nome", () => {
  it("a chave some do payload da cópia, mesmo que o rascunho de origem traga as três", () => {
    const origem = { ...emptyDraft(), lacrado: true, lacrado_em: QUANDO, lacrado_por_nome: "Ana Lima" } as ReturnType<typeof emptyDraft>;
    const cópia = camposParaDuplicar(origem);
    for (const k of ["lacrado", "lacrado_em", "lacrado_por_nome"]) expect(cópia, k).not.toHaveProperty(k);
    expect(camposParaDuplicar(emptyDraft())).not.toHaveProperty("lacrado");
  });
});

describe("Importar dados em card lacrado: a área Grade e o Tecido 1 (artigo/variantes) não são oferecidos", () => {
  async function abrirImportar(travas?: { grade?: boolean; tecido1?: boolean }) {
    FAKE.linhas.modelos = [{ id: "m2", nome: "OUTRO", ref: "R2", versao: 1 }];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const m = await montar(createElement(QueryClientProvider, { client: qc },
      createElement(ImportarDadosDialog, { open: true, onOpenChange: () => {}, modeloDestinoId: "m1", destinoBlocks: [], onCopiar: () => {}, travas })));
    desmontar = m.desmontar;
    await esperar(30);
  }
  const caixa = (rotulo: string) => {
    const label = Array.from(document.querySelectorAll("label")).find((l) => (l.textContent ?? "").includes(rotulo));
    return label?.querySelector<HTMLButtonElement>('button[role="checkbox"]') ?? null;
  };
  it("com a trava: Grade e as caixas Artigo/Variantes do Tecido ficam desabilitadas; Consumo e Aviamentos seguem", async () => {
    await abrirImportar({ grade: true, tecido1: true });
    expect(caixa("Grade")!.hasAttribute("disabled")).toBe(true);
    expect(document.body.textContent).toContain("produto lacrado");
    const tecido = Array.from(document.querySelectorAll<HTMLElement>("div")).find((d) => (d.querySelector(":scope > .font-medium")?.textContent ?? "").trim() === "Tecido");
    expect(tecido, "linha do Tecido").toBeDefined();
    const caixasTecido = Array.from(tecido!.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]'));
    expect(caixasTecido.map((c) => c.hasAttribute("disabled"))).toEqual([true, false, true]); // Artigo, Consumo, Variantes
    expect(caixa("Aviamentos")!.hasAttribute("disabled")).toBe(false);
  });
  it("sem a trava (Desenvolvimento, card aberto): tudo como sempre — o Grade só espera as Variantes", async () => {
    await abrirImportar(undefined);
    const tecido = Array.from(document.querySelectorAll<HTMLElement>("div")).find((d) => (d.querySelector(":scope > .font-medium")?.textContent ?? "").trim() === "Tecido");
    expect(Array.from(tecido!.querySelectorAll<HTMLButtonElement>('button[role="checkbox"]')).map((c) => c.hasAttribute("disabled"))).toEqual([false, false, false]);
    expect(caixa("Aviamentos")!.hasAttribute("disabled")).toBe(false);
    expect(document.body.textContent).not.toContain("produto lacrado");
  });
});

describe("Comprado (revenda/importado): a grade cor × tamanho trava com o produto lacrado", () => {
  const AVISO = textoGradeLacrada({ porNome: "Ana Lima" });
  const gcFalso = (set: (o: number, t: string, v: number) => void) => ({
    origem: "revenda", produto: { id: "p1" }, produtoLoading: false, produtoError: false,
    gradeRevenda: { 1: { "34|PPP": 5 } }, variantesRevenda: [{ ordem: 1, cor: { nome: "Azul" }, apelido: null }], tamanhosRevenda: ["34|PPP"],
    setCelulaGradeRevenda: set, totalLinhaRevenda: () => 5, totalColunaRevenda: () => 5, totalGeralRevenda: 5,
  });
  async function abrirGradeComprada(aviso: string | null, set: (o: number, t: string, v: number) => void) {
    const m = await montar(createElement(GradeRevendaSecao as any, { gc: gcFalso(set), numero: 9, avisoGradeLacrada: aviso }));
    desmontar = m.desmontar;
    await clicar(cabecalho("grade_revenda")!);
    await aguardar(() => !!campo("grade-revenda:1:34|PPP"), "grade do comprado na tela");
  }
  it("lacrado: aviso visível, campo desabilitado e o handler NÃO grava, mesmo com a digitação forçada", async () => {
    const set = vi.fn();
    await abrirGradeComprada(AVISO, set);
    expect(porTestId("aviso-grade-lacrada")!.textContent).toBe(AVISO);
    expect(travado(campo("grade-revenda:1:34|PPP")!)).toBe(true);
    await digitar(campo("grade-revenda:1:34|PPP")!, "77");
    expect(set).not.toHaveBeenCalled();
  });
  it("aberto (controle): sem aviso, campo livre e o handler grava", async () => {
    const set = vi.fn();
    await abrirGradeComprada(null, set);
    expect(porTestId("aviso-grade-lacrada")).toBeNull();
    expect(travado(campo("grade-revenda:1:34|PPP")!)).toBe(false);
    await digitar(campo("grade-revenda:1:34|PPP")!, "77");
    expect(set).toHaveBeenCalledWith(1, "34|PPP", 77);
  });
});

describe("portas de código (anti-regressão do desenho)", () => {
  it("InfoGeraisSecao: o Select Não/Sim do Lacrado saiu", () => {
    const s = ler("src/components/planejamento/planejamento-detail/InfoGeraisSecao.tsx");
    expect(s).not.toContain('value={draft.lacrado ? "sim" : "nao"}');
    expect(s).not.toContain('data-colab-path="lacrado"');
    expect(s).not.toContain("draft.lacrado");
  });
  it("a ficha barra a grade pelos mesmos predicados da lib (handlers, herança de cor e importação)", () => {
    const bom = ler("src/components/planejamento/planejamento-detail/ficha/useFichaBom.ts");
    for (const nome of ["patchBlocoTravadoPeloLacre", "motivoCorLacrada"]) expect(bom, nome).toContain(nome);
    expect(bom).toMatch(/gradeLacrada/);
  });
});


// ── Correções da revisão das telas (19/dez) ──────────────────────────────────────────────────────────────────────────────

/** Bia (outra pessoa) fecha o produto: a linha do servidor vira lacrada (rev + 1) e o Realtime avisa — aqui, invalidando o card em cache (o mesmo caminho). */
async function lacreChegaPorTempoReal(nome = "Bia") {
  const linha = FAKE.linhas.modelos[0];
  Object.assign(linha, { lacrado: true, lacrado_em: QUANDO, lacrado_por_nome: nome, rev: Number(linha.rev) + 1 });
  await act(async () => { await qcAtual!.invalidateQueries({ queryKey: ["modelo", "m1"] }); });
}
type GradePayload = { variante_numero: number; grades: Record<string, number>; grade_total: number };
const mesmaGrade = (a: GradePayload[], b: GradePayload[]) => {
  const canon = (gs: GradePayload[]) => JSON.stringify(gs.filter((g) => g.grade_total > 0 || Object.values(g.grades ?? {}).some((v) => v > 0)).map((g) => [g.variante_numero, g.grade_total, Object.entries(g.grades ?? {}).filter(([, v]) => v > 0).sort()]).sort());
  return canon(a) === canon(b);
};
/**
 * O servidor de verdade RECUSA (42501 `lacrado_grade_travada`, com o nome em details) um Salvar que muda a grade de um card lacrado — o falso do harness aceitaria tudo.
 * Salvar que passa: sobe o `rev` e grava o consumo do Tecido 1 no BOM falso (a releitura traz o que foi salvo).
 */
function servidorQueRecusaGradeAlheia() {
  const anterior = FAKE.supabase.rpc;
  FAKE.supabase.rpc = (nome: string, args?: unknown) => {
    const r = anterior(nome, args);
    if (nome !== "salvar_card_planejamento") return r;
    return r.then((resp: Resposta): Resposta => {
      const linha = FAKE.linhas.modelos[0];
      const bom = (args as { _bom?: { grades: GradePayload[]; tecidos: { numero: number; tipo: string; consumo: number }[] } | null })._bom;
      if (linha.lacrado && bom && !mesmaGrade(bom.grades, FAKE.linhas.modelo_grades as unknown as GradePayload[])) {
        return { data: null, error: { code: "42501", message: "lacrado_grade_travada", details: String(linha.lacrado_por_nome ?? "") } };
      }
      linha.rev = Number(linha.rev) + 1;
      for (const t of bom?.tecidos ?? []) {
        const alvo = FAKE.linhas.modelo_tecidos.find((x) => x.tipo === t.tipo && x.numero === t.numero);
        if (alvo) alvo.consumo = t.consumo;
      }
      return resp;
    });
  };
}
const inputsProporcao = () => Array.from(document.querySelectorAll<HTMLInputElement>('[data-secao="grade"] input[placeholder="0"]'));
const consumoTecido1 = () => document.querySelector<HTMLInputElement>('[data-secao="tecidos"] input[placeholder="ex. 0,000"]')!;
const perfilEditor = () => { PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(DESENVOLVIMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO); };

describe("I1 — o lacre chega por tempo real com grade NÃO salva na tela", () => {
  beforeEach(() => { perfilEditor(); semearCard(); servidorLacrado(); });

  it("célula digitada + consumo alterado: a grade volta ao servidor (na tela também), avisa com o nome, o consumo FICA e o Salvar do resto passa; depois o Reabrir funciona", async () => {
    servidorQueRecusaGradeAlheia();
    await abrirSheet();
    await abrirSecao("grade");
    await abrirSecao("tecidos");
    await aguardar(() => !!campo("grade-cell:1:34|PPP") && !!consumoTecido1(), "grade e consumo na tela");
    await digitar(campo("grade-cell:1:34|PPP")!, "99");
    await digitar(consumoTecido1(), "3.5");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    expect(campo("grade-cell:1:34|PPP")!.value).toBe("99");

    await lacreChegaPorTempoReal("Bia");

    await aguardar(() => !!porTestId("aviso-grade-lacrada"), "o lacre chegou na tela");
    await aguardar(() => campo("grade-cell:1:34|PPP")!.value === "10", "a célula volta ao valor do servidor");
    expect(travado(campo("grade-cell:1:34|PPP")!)).toBe(true);
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    expect(toastMock.warning).toHaveBeenCalledWith(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO }));
    expect(consumoTecido1().value).toBe("3,50"); // o resto do rascunho FICA

    // o Salvar do resto passa: a grade vai igual à do servidor, o consumo vai
    await aguardar(() => !botaoSalvar()!.disabled, "Salvar habilitado (o consumo ainda é alteração não salva)");
    await clicar(botaoSalvar()!);
    await aguardar(() => chamadasRpc("salvar_card_planejamento").length > 0, "RPC salvar_card_planejamento");
    const bom = (chamadasRpc("salvar_card_planejamento").at(-1)!.payload as { _bom: { grades: GradePayload[]; tecidos: { consumo: number; numero: number; tipo: string }[] } })._bom;
    expect(bom).not.toBeNull();
    expect(mesmaGrade(bom.grades, [{ variante_numero: 1, grades: GRADE, grade_total: 90 }])).toBe(true);
    expect(bom.tecidos.find((t) => t.tipo === "tecido" && t.numero === 1)!.consumo).toBe(3.5);
    await esperar(60);
    expect(toastMock.error).not.toHaveBeenCalled(); // o servidor falso recusaria com `lacrado_grade_travada` se a grade fosse a digitada

    // Reabrir funciona (nada mais sujo)
    await aguardar(() => !botaoLacre()!.disabled && (botaoLacre()!.textContent ?? "").trim() === "Reabrir", "Reabrir habilitado depois do Salvar", 5000);
    await clicar(botaoLacre()!);
    await aguardar(() => !!botaoPorTexto("Reabrir lacrado"), "pedido de reabrir");
    await clicar(botaoPorTexto("Reabrir lacrado")!);
    await aguardar(() => chamadasRpc("reabrir_lacrado").length === 1, "RPC reabrir_lacrado");
  });

  it("só a grade foi mexida: sem nada mais sujo, o Reabrir já fica livre (sem 'Salve as alterações do card antes') e funciona", async () => {
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => !!campo("grade-cell:1:36|PP"), "grade na tela");
    await digitar(campo("grade-cell:1:36|PP")!, "77");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => campo("grade-cell:1:36|PP")!.value === "20", "a célula volta ao servidor");
    await aguardar(() => (botaoLacre()!.textContent ?? "").trim() === "Reabrir", "botão vira Reabrir");
    await aguardar(() => !botaoLacre()!.disabled, "Reabrir habilitado");
    expect(porTestId("lacrado-motivo")).toBeNull();
    expect(toastMock.warning).toHaveBeenCalledWith(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO }));
    await clicar(botaoLacre()!);
    await aguardar(() => !!botaoPorTexto("Reabrir lacrado"), "pedido de reabrir");
    await clicar(botaoPorTexto("Reabrir lacrado")!);
    await aguardar(() => chamadasRpc("reabrir_lacrado").length === 1, "RPC reabrir_lacrado");
  });

  it("a OUTRA pessoa salvou uma grade diferente ANTES de fechar: a tela adota a grade dela, nenhum conflito sobra, o Salvar do consumo passa com a grade DELA e o Reabrir fica livre depois", async () => {
    servidorQueRecusaGradeAlheia();
    await abrirSheet();
    await abrirSecao("grade");
    await abrirSecao("tecidos");
    await aguardar(() => !!campo("grade-cell:1:34|PPP") && !!consumoTecido1(), "grade e consumo na tela");
    await digitar(campo("grade-cell:1:34|PPP")!, "99");
    await digitar(consumoTecido1(), "3.5");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    // Bia salvou OUTRA grade (34|PPP = 15, total 95) e só depois fechou o produto
    Object.assign(FAKE.linhas.modelo_grades[0], { grades: { ...GRADE, "34|PPP": 15 }, grade_total: 95 });
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => !!porTestId("aviso-grade-lacrada"), "o lacre chegou na tela");
    await aguardar(() => campo("grade-cell:1:34|PPP")!.value === "15", "a célula adota a grade que a Bia salvou");
    expect(consumoTecido1().value).toBe("3,50");
    await esperar(150);
    expect(document.body.textContent).not.toContain("minhas edições não salvas"); // nenhum conflito de Tecidos & BOM sem o que resolver
    expect(toastMock.warning).toHaveBeenCalledWith(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO }));
    await aguardar(() => !botaoSalvar()!.disabled, "Salvar habilitado (o consumo ainda é alteração não salva)");
    await clicar(botaoSalvar()!);
    await aguardar(() => chamadasRpc("salvar_card_planejamento").length > 0, "RPC salvar_card_planejamento");
    const bom = (chamadasRpc("salvar_card_planejamento").at(-1)!.payload as { _bom: { grades: GradePayload[]; tecidos: { consumo: number; numero: number; tipo: string }[] } })._bom;
    expect(mesmaGrade(bom.grades, [{ variante_numero: 1, grades: { ...GRADE, "34|PPP": 15 }, grade_total: 95 }])).toBe(true);
    expect(bom.tecidos.find((t) => t.tipo === "tecido" && t.numero === 1)!.consumo).toBe(3.5);
    await esperar(60);
    expect(toastMock.error).not.toHaveBeenCalled();
    await aguardar(() => !botaoLacre()!.disabled && (botaoLacre()!.textContent ?? "").trim() === "Reabrir", "Reabrir habilitado depois do Salvar", 5000);
  });

  it("a OUTRA pessoa salvou uma grade diferente e só a grade foi mexida aqui: o Reabrir fica livre (sem 'Salve as alterações') e sem conflito", async () => {
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => !!campo("grade-cell:1:34|PPP"), "grade na tela");
    await digitar(campo("grade-cell:1:34|PPP")!, "99");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    Object.assign(FAKE.linhas.modelo_grades[0], { grades: { ...GRADE, "34|PPP": 15 }, grade_total: 95 });
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => campo("grade-cell:1:34|PPP")!.value === "15", "a célula adota a grade que a Bia salvou");
    await aguardar(() => (botaoLacre()!.textContent ?? "").trim() === "Reabrir" && !botaoLacre()!.disabled, "Reabrir habilitado", 5000);
    expect(porTestId("lacrado-motivo")).toBeNull();
    expect(document.body.textContent).not.toContain("minhas edições não salvas");
  });

  it("a OUTRA pessoa mexeu também no CONSUMO do Tecido 1 que EU alterei: o conflito de verdade continua aceso (a grade volta, o aviso não some)", async () => {
    await abrirSheet();
    await abrirSecao("grade");
    await abrirSecao("tecidos");
    await aguardar(() => !!campo("grade-cell:1:34|PPP") && !!consumoTecido1(), "grade e consumo na tela");
    await digitar(campo("grade-cell:1:34|PPP")!, "99");
    await digitar(consumoTecido1(), "3.5");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    Object.assign(FAKE.linhas.modelo_grades[0], { grades: { ...GRADE, "34|PPP": 15 }, grade_total: 95 });
    FAKE.linhas.modelo_tecidos[0].consumo = 2; // Bia também mudou o consumo (eu: 1,2 → 3,5)
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => campo("grade-cell:1:34|PPP")!.value === "15", "a célula adota a grade que a Bia salvou");
    await esperar(150);
    expect(document.body.textContent).toContain("minhas edições não salvas");
    expect(consumoTecido1().value).toBe("3,50");
  });

  // I-1 (revisão da correção das telas): o lacre devolve só a GRADE (a cor trocada/a OC alocada pela outra pessoa não estavam em cor com peça, então a tela não as adota). O conflito de
  // "Tecidos & BOM" que essa mudança acendeu tem de ficar — senão a referência anda, o `_rev_base` já é o novo e o próximo Salvar apagaria a troca/alocação dela SEM aviso.
  /** O Tecido 1 com 2 cores: Azul (posição 1, com grade) e Verde (posição 2, SEM linha de grade, como no cartão antigo); a Rosa existe no cadastro para a troca. */
  function semearCorSemGrade() {
    FAKE.linhas.variantes_tecido = ["Azul", "Verde", "Rosa"].map((n, i) => ({ id: `v${i + 1}`, artigo_id: "a1", nome_variante: n, codigo_variante: n.slice(0, 2).toUpperCase(), cor: { nome: n, sigla_sku: n.slice(0, 2).toUpperCase() }, apelido: null }));
    FAKE.linhas.modelo_tecido_variantes = ["v1", "v2"].map((v, i) => ({
      modelo_tecido_id: "mt1", variante_tecido_id: v, ordem: i + 1, multiplicador: 1, complementa_variante_ids: [], variantes_tecido: { artigo_id: "a1" },
    }));
  }
  /** Ana digitou a grade da cor 1 (não salvou); a Bia mexeu no BOM (`mexer`), salvou OUTRA grade e fechou. Espera a tela adotar a grade da Bia. */
  async function anaDigitouEBiaMexeuNoTecido1(mexer: () => void) {
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => !!campo("grade-cell:1:34|PPP"), "grade na tela");
    await digitar(campo("grade-cell:1:34|PPP")!, "99");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    mexer();
    Object.assign(FAKE.linhas.modelo_grades[0], { grades: { ...GRADE, "34|PPP": 15 }, grade_total: 95 });
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => campo("grade-cell:1:34|PPP")!.value === "15", "a célula adota a grade que a Bia salvou");
    await esperar(150);
  }
  const salvarFoiBarradoPeloConflito = async () => {
    await aguardar(() => !!botaoSalvar(), "botão Salvar");
    if (!botaoSalvar()!.disabled) await clicar(botaoSalvar()!);
    await esperar(150);
    expect(chamadasRpc("salvar_card_planejamento")).toHaveLength(0); // nada foi gravado por cima da mudança da Bia
  };

  it("I-1 — a OUTRA pessoa TROCOU uma cor do Tecido 1 SEM grade e mudou a grade: a grade vem, o conflito de 'Tecidos & BOM' FICA e o Salvar é barrado", async () => {
    semearCorSemGrade();
    await anaDigitouEBiaMexeuNoTecido1(() => { FAKE.linhas.modelo_tecido_variantes[1].variante_tecido_id = "v3"; }); // Verde → Rosa
    expect(document.body.textContent).toContain("minhas edições não salvas");
    await salvarFoiBarradoPeloConflito();
  });

  it("I-1 — a OUTRA pessoa ALOCOU uma OC a uma cor do Tecido 1 e mudou a grade: a grade vem, o conflito FICA e o Salvar é barrado", async () => {
    await anaDigitouEBiaMexeuNoTecido1(() => {
      FAKE.linhas.modelo_tecido_oc_links = [{ modelo_id: "m1", tipo: "tecido", numero: 1, ordem: 1, oc_tecido_item_id: "oc1", quantidade_m: 10, prioridade: 1 }];
    });
    expect(document.body.textContent).toContain("minhas edições não salvas");
    await salvarFoiBarradoPeloConflito();
  });

  // M-b da revisão das telas: o aviso só diz "desfeitas" quando a pessoa digitou o que voltou. Aqui ela só mexeu no consumo e a grade que a OUTRA pessoa salvou foi adotada: a tela foi ATUALIZADA.
  it("M-b — só o consumo foi mexido e a OUTRA pessoa salvou uma grade diferente: o aviso diz que a grade foi ATUALIZADA (não 'desfeitas') e o consumo fica", async () => {
    await abrirSheet();
    await abrirSecao("grade");
    await abrirSecao("tecidos");
    await aguardar(() => !!campo("grade-cell:1:34|PPP") && !!consumoTecido1(), "grade e consumo na tela");
    await digitar(consumoTecido1(), "3.5");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    Object.assign(FAKE.linhas.modelo_grades[0], { grades: { ...GRADE, "34|PPP": 15 }, grade_total: 95 });
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => campo("grade-cell:1:34|PPP")!.value === "15", "a célula adota a grade que a Bia salvou");
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso do lacre");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    const aviso = String(toastMock.warning.mock.calls[0][0]);
    expect(aviso).toBe(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO, grade: true, cores: false, digitado: false }));
    expect(aviso).toContain("foi atualizada");
    expect(aviso).not.toMatch(/desfeitas|não tinha salvo/);
    expect(consumoTecido1().value).toBe("3,50");
  });

  // M-b nas CORES (advisor): Ana só mexeu no consumo; a Bia trocou a cor do Tecido 1 que tem grade, salvou outra grade e fechou. A tela adota cores e grade da Bia,
  // mas NADA do que a Ana digitou nelas foi desfeito — o aviso diz "atualizadas", não "mudanças que você não tinha salvo foram desfeitas".
  it("M-b (cores) — só o consumo foi mexido e a OUTRA pessoa trocou uma cor COM grade: o aviso diz que grade e cores foram ATUALIZADAS (nada digitado foi desfeito)", async () => {
    semearCorSemGrade();
    await abrirSheet();
    await abrirSecao("grade");
    await abrirSecao("tecidos");
    await aguardar(() => !!campo("grade-cell:1:34|PPP") && !!consumoTecido1(), "grade e consumo na tela");
    await digitar(consumoTecido1(), "3.5");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    FAKE.linhas.modelo_tecido_variantes[0].variante_tecido_id = "v3"; // Azul (com grade) → Rosa
    Object.assign(FAKE.linhas.modelo_grades[0], { grades: { ...GRADE, "34|PPP": 15 }, grade_total: 95 });
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => campo("grade-cell:1:34|PPP")!.value === "15", "a célula adota a grade que a Bia salvou");
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso do lacre");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    const aviso = String(toastMock.warning.mock.calls[0][0]);
    expect(aviso).toBe(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO, grade: true, cores: true, digitado: false }));
    expect(aviso).toContain("foram atualizadas");
    expect(aviso).not.toMatch(/desfeitas|não tinha salvo/);
    expect(consumoTecido1().value).toBe("3,50");
  });

  // O sentido contrário do M-b das cores: a PRÓPRIA pessoa trocou a cor do Tecido 1 que tem grade (permitido enquanto o produto estava aberto) e o lacre chegou. Isso SIM foi desfeito
  // e o aviso tem de dizer "desfeitas" (`pessoaMexeuNasCoresDoTecido1` lê a tela contra o que ela adotou do servidor).
  it("M-b (cores) — a PRÓPRIA pessoa trocou uma cor do Tecido 1 COM grade e o lacre chegou: a cor volta e o aviso diz que as cores dela foram DESFEITAS", async () => {
    semearCorSemGrade();
    await abrirSheet();
    await abrirSecao("tecidos");
    const combos = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-secao="tecidos"] button[role="combobox"]'));
    const cor = (nome: string) => combos().find((b) => (b.textContent ?? "").includes(nome));
    const opcao = (t: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((o) => (o.textContent ?? "").includes(t)) ?? null;
    const tecla = async (el: HTMLElement, key: string) => { await esperar(0); el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); await esperar(40); };
    await aguardar(() => !!cor("Azul") && !!cor("Verde"), "as 2 cores do Tecido 1 na tela");
    await tecla(cor("Azul")!, "Enter");
    await aguardar(() => !!opcao("Rosa"), "menu do Azul aberto");
    await tecla(opcao("Rosa")!, "Enter");
    await aguardar(() => !!cor("Rosa") && !cor("Azul"), "Azul virou Rosa na tela");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => !!cor("Azul") && !cor("Rosa"), "a cor volta ao que está salvo");
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso do lacre");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    const aviso = String(toastMock.warning.mock.calls[0][0]);
    expect(aviso).toBe(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO, grade: false, cores: true, digitado: true }));
    expect(aviso).toMatch(/desfeitas/);
  });

  // N-1: `digitado` por parte. A Ana digitou SÓ a grade; a Bia trocou uma cor COM grade e fechou. Voltam grade e cores, mas só a grade era da Ana: o aviso não pode dizer que desfez a troca de cor "dela".
  it("N-1 — a pessoa digitou a GRADE e a OUTRA trocou uma cor COM grade: o aviso diz 'desfeitas' só da grade e 'atualizadas' das cores", async () => {
    semearCorSemGrade();
    await anaDigitouEBiaMexeuNoTecido1(() => { FAKE.linhas.modelo_tecido_variantes[0].variante_tecido_id = "v3"; }); // Azul (com grade) → Rosa
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso do lacre");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    const aviso = String(toastMock.warning.mock.calls[0][0]);
    expect(aviso).toBe(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO, grade: true, cores: true, digitadoGrade: true, digitadoCores: false }));
    expect(aviso).toContain("na grade foram desfeitas");
    expect(aviso).toContain("as cores e a OC do Tecido 1 desta tela foram atualizadas");
  });

  // N-2: a cor que a Ana ACRESCENTOU num espaço vazio herdou a grade da 1ª (derivada, sem a marca "grade mexida"); o lacre a deixa sem grade — mudança DELA na grade, o aviso tem de dizer.
  it("N-2 — a cor que a pessoa acrescentou herdou a grade e o lacre a deixou zerada: o aviso diz que a mudança dela na grade foi desfeita", async () => {
    semearCorSemGrade();
    await abrirSheet();
    await abrirSecao("grade");
    await abrirSecao("tecidos");
    const combos = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-secao="tecidos"] button[role="combobox"]'));
    const cor = (nome: string) => combos().find((b) => (b.textContent ?? "").includes(nome));
    const opcao = (t: string) => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((o) => (o.textContent ?? "").includes(t)) ?? null;
    const tecla = async (el: HTMLElement, key: string) => { await esperar(0); el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); await esperar(40); };
    await aguardar(() => !!cor("Azul") && !!cor("Variante 3"), "o espaço vazio da 3ª cor na tela");
    await tecla(cor("Variante 3")!, "Enter");
    await aguardar(() => !!opcao("Rosa"), "menu do espaço vazio aberto");
    await tecla(opcao("Rosa")!, "Enter");
    await aguardar(() => !!cor("Rosa"), "Rosa entrou como 3ª cor");
    await aguardar(() => !!campo("grade-cell:3:34|PPP"), "a cor nova herdou a grade da 1ª");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso do lacre");
    expect(toastMock.warning).toHaveBeenCalledTimes(1);
    const aviso = String(toastMock.warning.mock.calls[0][0]);
    expect(aviso).toBe(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO, grade: true, cores: false, digitadoGrade: true, digitadoCores: false }));
    expect(aviso).toMatch(/desfeitas/);
    expect(aviso).not.toMatch(/foi atualizada/);
  });

  it("M-a/M-b — a composição do aviso do Sheet vem de `oQueVoltouPeloLacre` e a devolução tem try/catch, como a ficha confere o lacre de AGORA (âncoras de fonte)", () => {
    const fonte = ler("src/components/planejamento/PlanejamentoDetail.tsx");
    const efeito = fonte.slice(fonte.indexOf("const lacreVistoRef"), fonte.indexOf("const uploadMutation"));
    expect(efeito).toContain("oQueVoltouPeloLacre({ proporcaoDesfeita, ficha: ficha1, compradoDesfeito })");
    // N-3: o nome é lido ANTES da espera (o Sheet pode fechar no meio) e entra no aviso
    expect(efeito).toContain("textoDesfeitoPeloLacre(porNome, { ...voltou, nome: nomeProduto })");
    expect(efeito.indexOf("const nomeProduto")).toBeLessThan(efeito.indexOf("void (async () => {"));
    // M-i: o corpo assíncrono não vira rejeição sem tratamento
    expect(efeito).toMatch(/try \{[\s\S]*reverterPeloLacre\(\)[\s\S]*\} catch \(e\) \{\s*console\.error\(/);
    // M-f: a grade do comprado só volta se o produto SEGUE fechado depois da espera
    expect(efeito).toContain("lacreAgoraRef.current");
    expect(efeito).toContain("gradeComprado.recarregarDoServidor(() => lacreAgoraRef.current)");
  });

  it("M-b (cores) — a ficha só diz que as cores/OC dela foram desfeitas quando a pessoa mexeu nelas: o sinal é lido ANTES da devolução, da referência que a tela adotou (âncora de fonte)", () => {
    const fonte = ler("src/components/planejamento/planejamento-detail/ficha/useFichaTecnica.ts");
    expect(fonte).toContain("coresMexidas: pessoaMexeuNasCoresDoTecido1(referenciaRef.current, b.estadoRef.current)");
    expect(fonte.indexOf("coresMexidas: pessoaMexeuNasCoresDoTecido1")).toBeLessThan(fonte.indexOf("const snapServidor = snapshotBom(servidor)"));
  });

  // M-c: depois do desfazer limpo, a tela está igual ao servidor — o "tocado" sai. Sem isto, quando a outra pessoa REABRE e muda a grade de novo, esta tela (limpa) acende o aviso falso de "Tecidos & BOM".
  it("M-c — lacre devolve a grade digitada; a OUTRA pessoa reabre e muda a grade de novo: a tela limpa ADOTA a grade nova, sem o aviso falso de 'Tecidos & BOM'", async () => {
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => !!campo("grade-cell:1:36|PP"), "grade na tela");
    await digitar(campo("grade-cell:1:36|PP")!, "77");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => campo("grade-cell:1:36|PP")!.value === "20", "a célula volta ao servidor");
    await aguardar(() => (botaoLacre()!.textContent ?? "").trim() === "Reabrir" && !botaoLacre()!.disabled, "Reabrir habilitado", 5000);

    // a Bia reabre e salva OUTRA grade (36|PP = 25, total 95): são 2 mudanças do servidor, como no Realtime
    const linha = FAKE.linhas.modelos[0];
    Object.assign(linha, { lacrado: false, lacrado_em: null, lacrado_por_nome: null, rev: Number(linha.rev) + 1 });
    await act(async () => { await qcAtual!.invalidateQueries({ queryKey: ["modelo", "m1"] }); });
    Object.assign(FAKE.linhas.modelo_grades[0], { grades: { ...GRADE, "36|PP": 25 }, grade_total: 90 + 5 });
    linha.rev = Number(linha.rev) + 1;
    await act(async () => { await qcAtual!.invalidateQueries({ queryKey: ["modelo", "m1"] }); });

    await aguardar(() => campo("grade-cell:1:36|PP")?.value === "25", "a tela limpa adota a grade nova da Bia", 5000);
    await esperar(150);
    expect(document.body.textContent).not.toContain("minhas edições não salvas");
  });

  it("proporção digitada (mora no rascunho do card): volta ao servidor, junto com a grade que ela refez", async () => {
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => inputsProporcao().length >= 6, "proporções na tela");
    expect(inputsProporcao()[4].value).toBe(""); // 42|G = 0
    await digitar(inputsProporcao()[4], "5");
    await aguardar(() => botaoLacre()!.disabled, "card sujo");
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => !!porTestId("aviso-grade-lacrada"), "o lacre chegou na tela");
    await aguardar(() => inputsProporcao()[4].value === "", "a proporção volta ao servidor");
    await aguardar(() => !botaoLacre()!.disabled, "Reabrir habilitado (nada mais sujo)");
    expect(porTestId("lacrado-motivo")).toBeNull();
    expect(toastMock.warning).toHaveBeenCalledWith(textoDesfeitoPeloLacre("Bia", { nome: NOME_PRODUTO }));
  });

  it("tela LIMPA: o lacre chega sem aviso nenhum e sem mexer em nada", async () => {
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => !!campo("grade-cell:1:34|PPP"), "grade na tela");
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => !!porTestId("aviso-grade-lacrada"), "o lacre chegou na tela");
    await esperar(60);
    expect(toastMock.warning).not.toHaveBeenCalled();
    expect(campo("grade-cell:1:34|PPP")!.value).toBe("10");
  });

  it("card aberto JÁ lacrado (abrir o Sheet): nada é desfeito nem avisado", async () => {
    semearCard(LACRADO_ANA);
    await abrirSheet();
    await esperar(60);
    expect(toastMock.warning).not.toHaveBeenCalled();
  });
});

// ── Excluir produto FECHADO (junta, item 5): o banco recusa `lacrado_card_excluir`; a tela deixa o botão desabilitado com o motivo (a Integração vem primeiro) ─────────────
describe("Excluir com o produto fechado", () => {
  const botaoExcluir = () => document.querySelector<HTMLButtonElement>('button[aria-label="Excluir"]');
  const dicaExcluir = () => document.querySelector<HTMLElement>('[aria-label="Por que não exclui"]');
  const textoDaDica = async () => {
    await clicar(dicaExcluir()!);
    await esperar(30);
    return document.body.textContent ?? "";
  };
  /** A Integração trava o produto (integrado): a RPC do estado devolve o card `m1`. */
  function integracaoTravaOCard() {
    const anterior = FAKE.supabase.rpc;
    FAKE.supabase.rpc = (nome: string, args?: unknown) => {
      if (nome === "integracao_estado_modelos") {
        anterior(nome, args);
        return Promise.resolve({ data: { m1: { estado: "integrado", campos: [], marcado_em: null, integrado_em: QUANDO } }, error: null });
      }
      return anterior(nome, args);
    };
  }
  beforeEach(() => { perfilEditor(); servidorLacrado(); });

  it("fechado: o Excluir fica DESABILITADO e o 'i' diz 'Produto fechado: reabra o lacrado para excluir'", async () => {
    semearCard(LACRADO_ANA);
    await abrirSheet();
    await aguardar(() => !!botaoExcluir(), "botão Excluir");
    expect(botaoExcluir()!.disabled).toBe(true);
    expect(dicaExcluir()).not.toBeNull();
    expect(await textoDaDica()).toContain(TEXTO_EXCLUIR_LACRADO);
  });

  it("aberto (controle): o Excluir fica livre e não há 'i' de motivo", async () => {
    semearCard();
    await abrirSheet();
    await aguardar(() => !!botaoExcluir(), "botão Excluir");
    expect(botaoExcluir()!.disabled).toBe(false);
    expect(dicaExcluir()).toBeNull();
  });

  it("o lacre chega por tempo real com o Sheet aberto: o Excluir passa a ficar desabilitado com o motivo", async () => {
    semearCard();
    await abrirSheet();
    await aguardar(() => !!botaoExcluir() && !botaoExcluir()!.disabled, "Excluir livre");
    await lacreChegaPorTempoReal("Bia");
    await aguardar(() => botaoExcluir()!.disabled, "Excluir desabilitado");
    expect(await textoDaDica()).toContain(TEXTO_EXCLUIR_LACRADO);
  });

  it("fechado E travado pela Integração: o motivo da Integração FICA (vem primeiro), sem o do lacre", async () => {
    integracaoTravaOCard();
    semearCard(LACRADO_ANA);
    await abrirSheet();
    await aguardar(() => !!dicaExcluir(), "'i' do Excluir");
    expect(botaoExcluir()!.disabled).toBe(true);
    const t = await textoDaDica();
    expect(t).toContain(textoExcluirTravado("integrado"));
    expect(t).not.toContain(TEXTO_EXCLUIR_LACRADO);
  });

  it("só a Integração trava (produto aberto): continua como antes — desabilitado, motivo da Integração", async () => {
    integracaoTravaOCard();
    semearCard();
    await abrirSheet();
    await aguardar(() => !!dicaExcluir(), "'i' do Excluir");
    expect(botaoExcluir()!.disabled).toBe(true);
    expect(await textoDaDica()).toContain(textoExcluirTravado("integrado"));
  });

  it("o banco recusa o Excluir (o lacre chegou no meio): mostra o erro, o card é lido de novo e o Excluir passa a vir desabilitado", async () => {
    semearCard();
    await abrirSheet();
    await aguardar(() => !!botaoExcluir() && !botaoExcluir()!.disabled, "Excluir livre");
    // o servidor fechou o produto e a tela ainda não sabe: o DELETE é recusado
    Object.assign(FAKE.linhas.modelos[0], { lacrado: true, lacrado_em: QUANDO, lacrado_por_nome: "Bia", rev: Number(FAKE.linhas.modelos[0].rev) + 1 });
    const recusa = { code: "42501", message: "lacrado_card_excluir", details: "Bia", hint: "Modelo QA" };
    const fromOriginal = FAKE.supabase.from;
    FAKE.supabase.from = (t: string) => {
      const b = fromOriginal(t);
      if (t !== "modelos") return b;
      const apagar = b.delete;
      b.delete = () => { apagar(); const r: any = { eq: () => r, then: (ok: any, err: any) => Promise.resolve({ data: null, error: recusa }).then(ok, err) }; return r; };
      return b;
    };
    try {
      await clicar(botaoExcluir()!);
      await aguardar(() => !!Array.from(document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")).find((b) => (b.textContent ?? "").trim() === "Excluir"), "diálogo de excluir");
      const antes = getsModelo();
      await clicar(Array.from(document.querySelectorAll<HTMLButtonElement>("[role=alertdialog] button")).find((b) => (b.textContent ?? "").trim() === "Excluir")!);
      await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro");
      await aguardar(() => getsModelo() > antes, "o card foi lido de novo");
      await aguardar(() => botaoExcluir()!.disabled, "Excluir desabilitado depois da releitura");
    } finally {
      FAKE.supabase.from = fromOriginal;
    }
  });
});

describe("M3 — Fechar logo depois do Salvar espera o card ser lido de novo (nada de 'Outra pessoa salvou' falso)", () => {
  it("enquanto a releitura não chega o botão fica desabilitado com 'Atualizando o card…'; depois sai com o rev NOVO", async () => {
    perfilEditor(); semearCard(); servidorLacrado();
    // o Salvar sobe o rev do card (5 → 6) e a releitura que vem depois dele fica SEGURADA
    let soltar: (() => void) | null = null;
    const anterior = FAKE.supabase.rpc;
    FAKE.supabase.rpc = (nome: string, args?: unknown) => {
      const r = anterior(nome, args);
      if (nome !== "salvar_card_planejamento") return r;
      return r.then((resp: Resposta) => { FAKE.linhas.modelos[0].rev = 6; soltar = FAKE.segurar("modelos"); return resp; });
    };
    await abrirSheet();
    await digitar(campo("titulo_pagina")!, "Título novo");
    await aguardar(() => !botaoSalvar()!.disabled, "Salvar habilitado");
    await clicar(botaoSalvar()!);
    await aguardar(() => chamadasRpc("salvar_card_planejamento").length > 0, "RPC salvar_card_planejamento");
    await aguardar(() => porTestId("lacrado-motivo")?.textContent === MOTIVO_LACRADO_ATUALIZANDO, "botão espera a releitura");
    expect(botaoLacre()!.disabled).toBe(true);
    soltar!();
    await aguardar(() => !botaoLacre()!.disabled, "botão libera quando o card volta");
    expect(porTestId("lacrado-motivo")).toBeNull();
    await clicar(botaoLacre()!);
    await aguardar(() => !!botaoPorTexto("Fechar produto"), "pedido de confirmação");
    await clicar(botaoPorTexto("Fechar produto")!);
    await aguardar(() => chamadasRpc("fechar_lacrado").length === 1, "RPC fechar_lacrado");
    expect(chamadasRpc("fechar_lacrado")[0].payload).toEqual({ _modelo_id: "m1", _rev_base: 6 }); // o rev do PRÓPRIO Salvar, não o 5 velho
  });
});

describe("M2 — quem tem a chave mas só lê o Planejamento vê o motivo certo", () => {
  it("'Você precisa poder editar o Planejamento.' (e não 'sem a permissão')", async () => {
    PERFIL.editar.add(CHAVE_FECHAR_LACRADO);
    semearCard();
    await abrirSheet();
    expect(botaoLacre()!.disabled).toBe(true);
    expect(porTestId("lacrado-motivo")!.textContent).toBe(MOTIVO_LACRADO_SO_LE);
  });
});

describe("M5 — quem só lê não vê 'reabra o lacrado' numa grade que já era só leitura", () => {
  it("leitor do Desenvolvimento: a grade segue travada, sem o aviso; o 'Fechado por…' continua ao lado do botão", async () => {
    PERFIL.editar.add(PLANEJAMENTO); PERFIL.editar.add(CHAVE_FECHAR_LACRADO); // NÃO edita o Desenvolvimento: a grade já é só leitura
    semearCard(LACRADO_ANA);
    await abrirSheet();
    await abrirSecao("grade");
    await aguardar(() => !!campo("grade-total:1"), "grade na tela");
    expect(porTestId("aviso-grade-lacrada")).toBeNull();
    expect(porTestId("lacrado-texto")!.textContent).toMatch(/^Fechado por Ana Lima/);
  });
});

describe("M4 — texto e alvo do 'i' das cores travadas valem também no celular", () => {
  it("o aviso fala em 'toque' e o 'i' ganha respiro (alvo de toque maior)", async () => {
    perfilEditor();
    semearCard(LACRADO_ANA);
    await abrirSheet();
    await abrirSecao("tecidos");
    await aguardar(() => !!porTestId("aviso-tecido1-lacrado"), "aviso do Tecido 1 lacrado");
    expect(porTestId("aviso-tecido1-lacrado")!.textContent).toMatch(/toque ou passe o mouse/);
    const i = document.querySelector<HTMLElement>('[aria-label="Por que esta cor está travada"]')!;
    expect(i.className).toMatch(/\bp-1\b/);
  });
});

describe("M1 — Enviar Ordem com o produto lacrado: o aviso aponta um caminho que dá para seguir", () => {
  it("Status gravado que não libera + lacrado: 'Reabra o lacrado…' (e não 'Defina o Status', que a tela não deixa)", async () => {
    perfilEditor();
    semearCard({ ...LACRADO_ANA, status_planejamento: "em_planejamento" });
    await abrirSheet();
    const gatilho = Array.from(document.querySelectorAll<HTMLElement>("span.inline-flex")).find((x) => (x.textContent ?? "").includes("Enviar Ordem"));
    expect(gatilho, "botão Enviar Ordem de Criação").toBeDefined();
    await act(async () => { gatilho!.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" })); });
    await aguardar(() => (document.body.textContent ?? "").includes("Para enviar a Ordem de Criação, falta:"), "tooltip do que falta", 4000);
    expect(document.body.textContent).toContain(textoGateOrdemLacrado("Em planejamento"));
    expect(document.body.textContent).not.toContain('Defina o Status como "Em desenvolvimento" ou "Aprovado".');
  });
});
