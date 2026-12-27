// @vitest-environment happy-dom
// E2 (Deploy E parte d, Task 12 — P2): a TELA da Explosão de um card COMPRADO já "Enviado para PCP" e não recebido, quando a grade planejada da Explosão difere da do card (`modelo_grades`):
// avisa (`TEXTO_EXPLOSAO_DIFERE_CARD`), deixa o Salvar ao alcance sem outra edição, antecipa "isto muda a baixa?" (a diferença de grade entra na regra) e só o Confirmar manda `_enviar: true`.
// Harness copiado de `explosao-baixa-tela.test.ts`, com o banco falso recusando `explosao_muda_baixa` também quando só a grade difere e `_enviar` é falso (como o banco).
// Explosão REAL em happy-dom, Supabase falso e RPC falso. O RPC falso aqui ALÉM DISSO recusa (`explosao_muda_baixa`) o Salvar de produto enviado que muda número sem confirmar,
// como o banco: assim o teste prova que a tela nunca manda uma mudança sem a janela, e não só que ela abre a janela quando acha que deve.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { linhasDaDiferenca, rotuloDaCor } from "@/components/producao/explosao/grade-card";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));
/** O que `explosao_baixa_divergencias()` devolve neste teste (ou o erro). */
const DIV = vi.hoisted(() => ({ resposta: { data: [] as unknown, error: null as unknown } }));

vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./_fix_hidratacao/fake-supabase");
  const { rpcExplosao, numeric2 } = await import("./_fix_hidratacao/explosao-fake");
  // O que o banco decide: produto ENVIADO + `_enviar = false` + algum número que mexe no estoque diferente do gravado (vazio ≠ 0; só cor com `variante_tecido_id`).
  const mudaBaixa = (args: any): boolean => {
    const cad = (FAKE.linhas.cad ?? []).find((c) => c.id === args._cad_id);
    if (!cad?.enviado_corte || args._enviar) return false;
    const difere = (gravado: number | null, vem: unknown) => (gravado === null ? vem != null : vem == null || numeric2(Number(vem)) !== gravado);
    for (const it of (args._variantes ?? []) as any[]) {
      for (const t of FAKE.linhas.cad_tecidos ?? []) {
        const v = (t.cad_tecido_variantes ?? []).find((x: any) => x.id === it.id);
        // No tecido a metragem vazia vale 0 (`coalesce(metragem_enviada, 0)` no banco corrigido); em aviamento e insumo vazio segue ≠ 0.
        if (v && v.variante_tecido_id && difere(Number(v.metragem_enviada ?? 0), it.metragem_enviada)) return true;
      }
    }
    for (const it of (args._aviamentos ?? []) as any[]) {
      const linhas = (FAKE.linhas.cad_aviamentos ?? []).filter((x) => x.cad_id === cad.id && x.aviamento_id === it.aviamento_id && (x.variante_aviamento_id ?? null) === (it.variante_aviamento_id ?? null));
      const soma = linhas.every((x) => x.quantidade_separar == null) ? null : numeric2(linhas.reduce((s, x) => s + Number(x.quantidade_separar ?? 0), 0));
      if (linhas.length > 0 && difere(soma, it.quantidade_separar)) return true;
    }
    for (const it of (args._etiquetas ?? []) as any[]) {
      const e = (FAKE.linhas.cad_etiquetas ?? []).find((x) => x.id === it.id);
      if (e && difere(e.quantidade_enviar == null ? null : Number(e.quantidade_enviar), it.quantidade_enviar)) return true;
    }
    return false;
  };
  return {
    supabase: {
      ...FAKE.supabase,
      rpc: (nome: string, args: any) => {
        if (nome === "explosao_baixa_divergencias") {
          FAKE.chamadas.push({ tabela: `rpc:${nome}`, op: "rpc", filtros: [], payload: args });
          return Promise.resolve({ ...DIV.resposta });
        }
        if (nome === "salvar_explosao" && (mudaBaixa(args) || ((globalThis as any).__gradeDifere === true && !args._enviar))) {
          FAKE.chamadas.push({ tabela: `rpc:${nome}`, op: "rpc", filtros: [], payload: args });
          return Promise.resolve({ data: null, error: { code: "P0001", message: "explosao_muda_baixa: recarregue a pagina e confirme a mudanca" } });
        }
        return rpcExplosao(nome, args);
      },
    },
  };
});
vi.mock("@/hooks/useAuth", () => {
  const AUTH = {
    user: { id: "u1", email: "qa@teste" }, session: null, isAdmin: true, isSuperAdmin: false, isTenantAdmin: true, permissions: [],
    canView: () => true, canEdit: () => true, loading: false, signOut: async () => {},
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
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement, act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./_fix_hidratacao/fake-supabase";
import { CTL, resetCtl, ligarObrigatoriosNaLoja } from "./_fix_hidratacao/explosao-fake";
import { montar, esperar, aguardar, digitar, clicar } from "./_fix_hidratacao/dom-helpers";
import { ExplosaoDetail } from "@/components/producao/explosao/ExplosaoDetail";
import { Route } from "@/routes/_authenticated/entrada-saida.explosao.index";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { SidebarProvider } from "@/components/ui/sidebar";
import { BUSINESS_KEY_TOKENS } from "@/lib/realtime-invalidation-map";
import { TEXTO_AUDITORIA_OBRIGATORIA, TEXTO_AUDITORIA_SEM_AUTOR, TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA, TEXTO_EXPLOSAO_MUDA_BAIXA, mensagemErro } from "@/lib/erro-mensagem";

const Pagina = (Route as any).options.component as () => any;

let desmontar: (() => Promise<void>) | null = null;
let qcAtual: QueryClient | null = null;
const onEnviado = vi.fn();
const DIVERGENCIA_PRETO = [{ cad_id: "c1", modelo_id: "m1", cores: [{ variante: "Preto", enviada: 100, baixada: 80, falta: 10, diferenca: 10 }] }];

beforeEach(() => {
  (globalThis as any).__gradeDifere = false;
  FAKE.reset();
  resetCtl();
  onEnviado.mockReset();
  DIV.resposta = { data: [], error: null };
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{
    id: "m1", nome: "BLUSA", ref: "R1", versao: 1, colecao: "C", origem: "interno", tenant_id: "t1", lancado: false,
    cad: [{ id: "c1", enviado_corte: true, deficit_corte: null }],
  }];
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1", rev: 1, enviado_corte: true }]; // produto JÁ enviado (cada teste muda o que precisa)
  FAKE.linhas.cad_tecidos = [{
    id: "t1", cad_id: "c1", numero: 1, tipo: "tecido", artigo_id: "a1", consumo_cad: 1, loss_percent_cad: 0, tamanho_folha: 1,
    artigos: { nome: "Linho", preco_por_metro: 5, unidade_medida: "m" },
    cad_tecido_variantes: [{ id: "v1", variante_tecido_id: "vt1", ordem: 1, multiplicador: 1, quantidade_folhas: 2, metragem_planejada: 10, metragem_enviada: 3 }],
  }];
  FAKE.linhas.cad_grades = [{ cad_id: "c1", variante_numero: 1, grades_planejadas: { P: 100 }, grade_total_planejada: 100 }];
  FAKE.linhas.modelo_aviamentos = [
    { id: "ma1", modelo_id: "m1", numero: 1, consumo: 1, loss_percent: 5, aviamento_id: "av1", variante_aviamento_id: null, aviamentos: { codigo_nome: "Botao" } },
  ];
  // tudo CONFERIDO (nenhuma linha vazia)
  FAKE.linhas.cad_aviamentos = [{ id: "ca1", cad_id: "c1", aviamento_id: "av1", variante_aviamento_id: null, quantidade_separar: 105 }];
  FAKE.linhas.cad_etiquetas = [{ id: "ce1", cad_id: "c1", etiqueta_id: "e1", consumo: 1, quantidade_planejada: 100, quantidade_enviar: 100, etiquetas: { nome: "Marca" } }];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: ["P"] }];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const rpcs = (nome: string) => FAKE.chamadas.filter((c) => c.tabela === `rpc:${nome}`);
/** As DUAS portas de gravação da Explosão (Deploy E, Task 9): o SALVAR chama `salvar_explosao`; o BOTÃO Enviar/Reenviar chama `enviar_explosao_pcp` (sem `_enviar`). As negativas ("nada foi mandado") contam as duas — contar só uma ficaria vazia sem falhar. */
const gravacoes = () => FAKE.chamadas.filter((c) => c.tabela === "rpc:salvar_explosao" || c.tabela === "rpc:enviar_explosao_pcp");
const texto = () => (document.body.textContent ?? "").replace(/\u00a0/g, " ");
const dialogo = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const textoDialogo = () => (dialogo()?.textContent ?? "").replace(/\u00a0/g, " ");
const botoes = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button"));
const foraDoDialogo = (b: HTMLElement) => !b.closest('[role="alertdialog"]');
/** Os 2 botões "Salvar" do rodapé (desktop com texto, celular só com ícone e rótulo) — nunca os "Salvar e mudar a baixa" da janela. */
const salvarBtn = () => botoes().filter((b) => foraDoDialogo(b) && ((b.textContent ?? "").trim() === "Salvar" || b.getAttribute("aria-label") === "Salvar"));
const rascunhoBtn = () => botoes().filter((b) => foraDoDialogo(b) && ((b.textContent ?? "").includes("Salvar rascunho") || b.getAttribute("aria-label") === "Salvar rascunho"));
const editarBtn = () => botoes().filter((b) => foraDoDialogo(b) && ((b.textContent ?? "").trim() === "Editar" || b.getAttribute("aria-label") === "Editar"));
const reenviarBtn = () => botoes().filter((b) => foraDoDialogo(b) && (b.textContent ?? "").includes("Reenviar para PCP"));
const confirmarSalvar = () => botoes().find((b) => !!b.closest('[role="alertdialog"]') && (b.textContent ?? "").includes("Salvar e mudar a baixa")) ?? null;
const confirmarEnvio = () => botoes().find((b) => !!b.closest('[role="alertdialog"]') && (b.textContent ?? "").includes("para PCP")) ?? null;
const cancelar = () => botoes().find((b) => !!b.closest('[role="alertdialog"]') && (b.textContent ?? "").trim() === "Cancelar") ?? null;
const campoMetragem = () => document.querySelector<HTMLInputElement>('input[data-colab-path="expl-metragem:v1"]');
const campoAvi = () => document.querySelector<HTMLInputElement>('input[data-colab-path="expl-avi-sep:av1:__sem__"]');
const campoEti = () => document.querySelector<HTMLInputElement>('input[data-colab-path="expl-eti-env:ce1"]');
const faixa = () => document.querySelector<HTMLElement>('[data-testid="baixa-diferente-faixa"]');

async function montarDetalhe(leitor = false) {
  qcAtual = novoQc();
  const detalhe = createElement(ExplosaoDetail, { modeloId: "m1", onEnviado, onClose: () => {} });
  const m = await montar(createElement(QueryClientProvider, { client: qcAtual }, createElement(SidebarProvider, null,
    leitor ? createElement(ReadOnlyScope, { value: true }, detalhe) : detalhe)));
  desmontar = m.desmontar;
}
/** Abre o card do produto e o deixa EDITÁVEL: o enviado abre travado (lápis "Editar"); o não enviado já abre editável. */
async function abrir(opcoes: { enviado?: boolean } = {}) {
  const enviado = opcoes.enviado ?? true;
  FAKE.linhas.cad[0].enviado_corte = enviado;
  FAKE.linhas.modelos[0].cad[0].enviado_corte = enviado;
  await montarDetalhe();
  if (enviado) {
    await aguardar(() => editarBtn().some((b) => !b.disabled), "card enviado carregado (lápis Editar)", 5000);
    await esperar(50);
    await clicar(editarBtn().find((b) => !b.disabled)!);
  }
  await aguardar(() => !!campoMetragem() && !(enviado ? salvarBtn() : rascunhoBtn()).every((b) => b.disabled), "Explosão carregada e editável", 5000);
}
const abrirJanelaDeSalvar = async (rotulo: string) => {
  await clicar(salvarBtn().find((b) => !b.disabled)!);
  await aguardar(() => !!dialogo(), rotulo, 3000);
};


const aviso = () => document.querySelector<HTMLElement>('[data-testid="aviso-explosao-difere-card"]');
// `variante_numero` começa em 0 nos dados reais (é a `ordem` da cor do produto): a janela mostra a cor 0 como "Cor 1" (ou pelo nome da cor), nunca "Cor 0".
const comprado = (origem: "revenda" | "importado" | "interno", cardP: number, extra: { recebido?: boolean; variantes?: unknown[] } = {}) => {
  FAKE.linhas.modelos[0].origem = origem;
  FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 0, grades: { P: cardP } }];
  FAKE.linhas.cad_grades[0].variante_numero = 0;
  const pa = origem === "revenda";
  FAKE.linhas[pa ? "produtos_acabados" : "produtos_importados"] = [{ id: "p1", modelo_id: "m1", ...(extra.variantes ? { variantes: extra.variantes } : {}) }];
  FAKE.linhas[pa ? "ocs_p_acabado_itens" : "ocs_importado_itens"] = [{ id: "i1", [pa ? "produto_acabado_id" : "produto_importado_id"]: "p1", status: extra.recebido ? "recebido" : "encomendado" }];
  (globalThis as any).__gradeDifere = cardP !== 100;
};

describe("Explosão: card comprado enviado, não recebido, planejada ≠ grade do card", () => {
  it("avisa, deixa o Salvar sem outra edição, abre a janela com a diferença e o Confirmar manda `_enviar: true` (nunca `false`)", async () => {
    comprado("revenda", 80);
    await montarDetalhe();
    await aguardar(() => !!aviso(), "aviso da grade diferente", 5000);
    expect(aviso()!.textContent).toContain("A grade planejada desta Explosão está diferente do card. Salve para atualizar.");
    expect(editarBtn().length).toBeGreaterThan(0);                       // o lápis segue lá
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar habilitado sem editar nada", 5000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela Isto muda a baixa de estoque", 3000);
    expect(textoDialogo()).toContain("Isto muda a baixa de estoque");
    expect(textoDialogo()).toContain("Cor 1: P 100 → P 80");   // variante_numero 0 → "Cor 1"
    expect(textoDialogo()).not.toContain("Cor 0");
    expect(rpcs("salvar_explosao")).toHaveLength(0);                     // antes do Confirmar nada foi mandado
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
    expect(toastMock.error).not.toHaveBeenCalled();
  });
  it("Importado também; card interno, comprado sem diferença e produto recebido: a tela é a de sempre", async () => {
    for (const [origem, cardP, rec] of [["importado", 80, false], ["interno", 80, false], ["revenda", 100, false], ["revenda", 80, true]] as const) {
      FAKE.reset(); (globalThis as any).__gradeDifere = false;
      FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
      FAKE.linhas.modelos = [{ id: "m1", nome: "BLUSA", ref: "R1", versao: 1, colecao: "C", origem: "interno", tenant_id: "t1", lancado: false, cad: [{ id: "c1", enviado_corte: true, deficit_corte: null }] }];
      FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1", rev: 1, enviado_corte: true }];
      FAKE.linhas.cad_tecidos = [{ id: "t1", cad_id: "c1", numero: 1, tipo: "tecido", artigo_id: "a1", consumo_cad: 1, loss_percent_cad: 0, tamanho_folha: 1, artigos: { nome: "Linho", preco_por_metro: 5, unidade_medida: "m" },
        cad_tecido_variantes: [{ id: "v1", variante_tecido_id: "vt1", ordem: 1, multiplicador: 1, quantidade_folhas: 2, metragem_planejada: 10, metragem_enviada: 3 }] }];
      FAKE.linhas.cad_grades = [{ cad_id: "c1", variante_numero: 1, grades_planejadas: { P: 100 }, grade_total_planejada: 100 }];
      FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: ["P"] }];
      comprado(origem === "interno" ? "revenda" : origem, cardP, { recebido: rec });
      if (origem === "interno") FAKE.linhas.modelos[0].origem = "interno";
      (globalThis as any).__gradeDifere = false;
      await montarDetalhe();
      await aguardar(() => editarBtn().some((b) => !b.disabled), "card carregado", 5000);
      await esperar(80);
      if (origem === "importado") { expect(aviso()).not.toBeNull(); await desmontar?.(); desmontar = null; continue; }
      expect(aviso()).toBeNull();
      expect(salvarBtn()).toHaveLength(0);
      await desmontar?.(); desmontar = null; document.body.innerHTML = "";
    }
  });
  it("leitura da grade do card com erro NÃO vira 'igual': a tela diz que não conferiu e não oferece o Salvar", async () => {
    comprado("revenda", 80);
    (FAKE as any).falhar("modelo_grades", 5);
    await montarDetalhe();
    await aguardar(() => (texto().includes("Não foi possível conferir se a grade planejada está igual à do card.")), "aviso de leitura sem conferir", 5000);
    expect(aviso()).toBeNull();
    expect(salvarBtn()).toHaveLength(0);
  });
  it("a janela mostra o NOME da cor do produto (cor − apelido) quando ele vem na leitura", async () => {
    comprado("revenda", 80, { variantes: [{ ordem: 0, cor: { nome: "Preto" }, apelido: { nome: "Fosco" } }] });
    await montarDetalhe();
    await aguardar(() => !!aviso(), "aviso da grade diferente", 5000);
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar habilitado", 5000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela Isto muda a baixa de estoque", 3000);
    expect(textoDialogo()).toContain("Preto - Fosco: P 100 → P 80");
    expect(textoDialogo()).not.toContain("Cor 0");
    expect(textoDialogo()).not.toContain("Cor 1:");
  });
  it("o card mudou enquanto a janela estava aberta: avisa, NÃO manda nada, mostra a diferença nova e só o próximo Confirmar manda `_enviar: true`", async () => {
    comprado("revenda", 80);
    await montarDetalhe();
    await aguardar(() => !!aviso(), "aviso da grade diferente", 5000);
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar habilitado", 5000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela Isto muda a baixa de estoque", 3000);
    expect(textoDialogo()).toContain("Cor 1: P 100 → P 80");
    // Outra pessoa muda a grade do card com a janela aberta (80 → 60).
    FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 0, grades: { P: 60 } }];
    await clicar(confirmarSalvar()!);
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso de que o card mudou", 3000);
    expect(String(toastMock.warning.mock.calls[0][0])).toContain("A grade do card mudou enquanto esta janela estava aberta.");
    expect(gravacoes()).toHaveLength(0);                                  // nada foi mandado
    await aguardar(() => textoDialogo().includes("Cor 1: P 100 → P 60"), "a janela mostra a diferença nova", 3000);
    await clicar(confirmarSalvar()!);                                      // agora a pessoa viu a diferença nova
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
  });
  it("a releitura do card FALHA ao confirmar: diz que não conferiu (não 'a grade mudou'), não manda nada e deixa tentar de novo", async () => {
    comprado("revenda", 80);
    await montarDetalhe();
    await aguardar(() => !!aviso(), "aviso da grade diferente", 5000);
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar habilitado", 5000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela Isto muda a baixa de estoque", 3000);
    (FAKE as any).falhar("modelo_grades", 2);                   // a leitura do card tem `retry: 1` (m-2) = 2 tentativas: só falha de vez se as duas falham
    await clicar(confirmarSalvar()!);
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso de que não conferiu", 5000);
    expect(String(toastMock.warning.mock.calls[0][0])).toBe("Não foi possível conferir a grade do card.");
    expect(String(toastMock.warning.mock.calls[0][0])).not.toContain("mudou");
    expect(gravacoes()).toHaveLength(0);
    expect(dialogo()).not.toBeNull();                                      // a janela segue aberta
    await clicar(confirmarSalvar()!);                                      // leitura voltou: o Confirmar passa
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
  });

  // Revisão final (d) · I1 — o laço do `explosao_muda_baixa`: a tela achava a grade igual (cache velho), outra pessoa mudou o card, o banco recusou o Salvar. A recusa tem de reler a grade do card
  // (e a planejada do CAD) para o PRÓXIMO Salvar abrir a janela; antes, só o foco da aba ou o F5 destravavam e o Salvar recusava de novo, sem janela.
  it("I1: o card muda com a tela aberta e o Salvar é recusado — a tela relê o card e o PRÓXIMO Salvar abre a janela com a diferença nova (sem laço)", async () => {
    comprado("revenda", 100);                                  // a tela carrega com a grade igual: nada a confirmar
    await abrir();
    expect(aviso()).toBeNull();
    FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 0, grades: { P: 80 } }];   // outra pessoa muda o card; nada avisa esta aba
    (globalThis as any).__gradeDifere = true;                                                    // o banco já vê a diferença
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "1º Salvar mandado (a tela achava que era igual)", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: false });
    expect(dialogo()).toBeNull();                              // a tela não sabia da diferença: sem janela
    await aguardar(() => toastMock.error.mock.calls.length > 0, "recusa explosao_muda_baixa traduzida", 3000);
    await aguardar(() => !!aviso(), "a faixa da grade diferente aparece depois da recusa (a releitura do card)", 3000);
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar de novo habilitado", 3000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "o 2º Salvar abre a janela (antes: recusava de novo, sem janela)", 3000);
    expect(textoDialogo()).toContain("Cor 1: P 100 → P 80");
    expect(rpcs("salvar_explosao")).toHaveLength(1);           // o 2º Salvar ainda só abriu a janela
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 2, "Confirmar manda", 3000);
    expect(rpcs("salvar_explosao")[1].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
  });

  // Revisão final (d) · M1 + T12-e — o Confirmar do Salvar SEMPRE relê o card (também quando a janela não mostrou diferença) e a janela repete "Não foi possível conferir a grade do card.".
  const abrirJanelaComMetragemMudada = async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");                      // mexe na baixa de tecido: abre a janela mesmo sem diferença de grade
    await abrirJanelaDeSalvar("janela Isto muda a baixa de estoque");
  };
  const leiturasDoCard = () => FAKE.chamadas.filter((c) => c.tabela === "modelo_grades").length;
  it("M1 (a): a janela não mostrou diferença de grade e a releitura do Confirmar ACHA uma — não manda, a janela mostra a diferença nova e só o próximo Confirmar manda", async () => {
    comprado("revenda", 100);
    await abrirJanelaComMetragemMudada();
    expect(textoDialogo()).not.toContain("Grade planejada da Explosão");
    FAKE.linhas.modelo_grades = [{ modelo_id: "m1", variante_numero: 0, grades: { P: 80 } }];   // o card mudou sem a tela saber (sem Realtime)
    await clicar(confirmarSalvar()!);
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso de que o card mudou", 3000);
    expect(String(toastMock.warning.mock.calls[0][0])).toContain("A grade do card mudou enquanto esta janela estava aberta.");
    expect(gravacoes()).toHaveLength(0);                       // nada foi mandado
    expect(dialogo()).not.toBeNull();
    await aguardar(() => textoDialogo().includes("Cor 1: P 100 → P 80"), "a janela mostra a diferença nova", 3000);
    await clicar(confirmarSalvar()!);                          // agora a pessoa viu a diferença
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
  });
  it("T12-e (b): a releitura do Confirmar FALHA — a JANELA diz \"Não foi possível conferir a grade do card.\", não manda e só um novo Confirmar (leitura voltou) manda", async () => {
    comprado("revenda", 100);
    await abrirJanelaComMetragemMudada();
    expect(textoDialogo()).not.toContain("Não foi possível conferir a grade do card.");
    (FAKE as any).falhar("modelo_grades", 2);                   // `retry: 1` (m-2) = 2 tentativas
    await clicar(confirmarSalvar()!);
    await aguardar(() => textoDialogo().includes("Não foi possível conferir a grade do card."), "a janela repete o texto", 5000);
    expect(gravacoes()).toHaveLength(0);
    expect(dialogo()).not.toBeNull();
    expect(toastMock.warning.mock.calls.map((c) => String(c[0]))).toContain("Não foi possível conferir a grade do card.");
    await clicar(confirmarSalvar()!);                          // leitura voltou, grade igual: manda
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
  });
  it("T12-e (b2): a tela NUNCA conseguiu conferir o card (leitura inicial falhou) — a janela já diz que não conferiu; o Confirmar tenta de novo e, conferido e igual, manda uma vez", async () => {
    comprado("revenda", 100);
    (FAKE as any).falhar("modelo_grades", 2);                  // a 1ª leitura do card (a da tela) falha nas 2 tentativas (`retry: 1`, m-2)
    await abrirJanelaComMetragemMudada();
    await aguardar(() => textoDialogo().includes("Não foi possível conferir a grade do card."), "a janela já diz que não conferiu", 5000);
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
  });
  it("(c) caminho feliz: sem diferença antes e depois, o Confirmar relê o card e manda `_enviar: true` UMA vez (o 2º clique não manda de novo)", async () => {
    comprado("revenda", 100);
    await abrirJanelaComMetragemMudada();
    const antes = leiturasDoCard();
    const botao = confirmarSalvar()!;
    await clicar(botao);
    await clicar(botao);                                       // clique duplo na mesma confirmação
    await aguardar(() => rpcs("salvar_explosao").length >= 1, "salvar_explosao chamado", 3000);
    await esperar(200);
    expect(rpcs("salvar_explosao")).toHaveLength(1);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
    expect(leiturasDoCard(), "o Confirmar releu a grade do card antes de mandar").toBeGreaterThan(antes);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  // Re-revisão (d) · I-B — clique duplo no Confirmar com a releitura do card no ar. O 2º clique saía sem `preventDefault` e o `AlertDialogAction` fechava a janela sozinho: o número da janela subia, a releitura
  // do 1º clique, ao voltar, achava que a pessoa cancelou e não mandava nada, sem aviso. Os 2 cliques aqui chegam no MESMO instante (antes do re-render), como o clique duplo mais rápido que a tela.
  it("I-B: clique duplo no Confirmar com a releitura do card segurada — a janela segue aberta, nada é mandado antes de a releitura voltar e depois vai UMA gravação", async () => {
    comprado("revenda", 100);
    await abrirJanelaComMetragemMudada();
    const soltar = FAKE.segurar("modelo_grades");              // a releitura do card fica no meio do caminho
    const botao = confirmarSalvar()!;
    await act(async () => { botao.click(); botao.click(); });  // os 2 cliques antes do re-render
    await esperar(50);
    expect(dialogo(), "o 2º clique não pode fechar a janela").not.toBeNull();
    expect(gravacoes()).toHaveLength(0);                       // ainda esperando a releitura: nada sem a confirmação
    soltar();
    await aguardar(() => rpcs("salvar_explosao").length >= 1, "salvar_explosao chamado depois da releitura", 3000);
    await esperar(200);
    expect(rpcs("salvar_explosao")).toHaveLength(1);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.warning).not.toHaveBeenCalled();          // o Salvar não foi "descartado em silêncio" nem avisou de nada
  });
  it("I-B: clique duplo com a releitura segurada e Cancelar depois — nada é mandado e o Salvar fica livre", async () => {
    comprado("revenda", 100);
    await abrirJanelaComMetragemMudada();
    const soltar = FAKE.segurar("modelo_grades");
    const botao = confirmarSalvar()!;
    await act(async () => { botao.click(); botao.click(); });
    await esperar(50);
    expect(dialogo()).not.toBeNull();
    await clicar(cancelar()!);
    await aguardar(() => !dialogo(), "janela fechada pelo Cancelar", 3000);
    soltar();
    await esperar(300);
    expect(gravacoes()).toHaveLength(0);
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar de novo habilitado", 3000);
  });

  // Re-revisão (d) · m-2 — a releitura do Confirmar tem retorno visual e 1 nova tentativa (não as 3 do padrão, ~7 s): enquanto relê, a janela diz "Conferindo a grade do card…" e o botão fica desabilitado.
  it("m-2: enquanto o Confirmar relê o card a janela diz 'Conferindo a grade do card…' com o botão desabilitado; ao voltar o texto some e manda uma vez", async () => {
    comprado("revenda", 100);
    await abrirJanelaComMetragemMudada();
    expect(textoDialogo()).not.toContain("Conferindo a grade do card…");
    expect(confirmarSalvar()!.disabled).toBe(false);
    const soltar = FAKE.segurar("modelo_grades");
    await clicar(confirmarSalvar()!);
    await aguardar(() => textoDialogo().includes("Conferindo a grade do card…"), "a janela diz que está conferindo", 3000);
    expect(confirmarSalvar()!.disabled, "o botão fica desabilitado enquanto confere").toBe(true);
    expect(gravacoes()).toHaveLength(0);
    soltar();
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado depois da conferência", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
    await aguardar(() => !dialogo(), "janela fechada depois de mandar", 3000);
  });
  it("m-2: a releitura que falha e volta com Cancelar/erro solta o botão e o texto 'Conferindo…' some", async () => {
    comprado("revenda", 100);
    await abrirJanelaComMetragemMudada();
    (FAKE as any).falhar("modelo_grades", 2);
    await clicar(confirmarSalvar()!);
    await aguardar(() => textoDialogo().includes("Conferindo a grade do card…"), "conferindo", 3000);
    await aguardar(() => !textoDialogo().includes("Conferindo a grade do card…"), "a conferência terminou (falhou)", 6000);
    expect(textoDialogo()).toContain("Não foi possível conferir a grade do card.");
    expect(confirmarSalvar()!.disabled).toBe(false);           // dá para tentar de novo
    expect(gravacoes()).toHaveLength(0);
  });
  it("m-2: UMA falha só da releitura é recuperada pela 2ª tentativa (`retry: 1`): confere e manda uma vez, sem aviso de 'não conferiu'", async () => {
    comprado("revenda", 100);
    await abrirJanelaComMetragemMudada();
    (FAKE as any).falhar("modelo_grades", 1);
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado depois da 2ª tentativa", 5000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  // Re-revisão (d) · m-1 — a leitura da PLANEJADA (`explosao-cad-grades`) falhou depois de já carregada (com o dado antigo no cache): a tela não afirma diferença e a janela diz "não conferiu". O Confirmar relia
  // só o card e dizia "A grade do card mudou…" sem a janela mostrar a diferença, em laço. Agora relê TAMBÉM a planejada; se ela falhar, vale o "não conferiu"; se voltar, a janela mostra a diferença de verdade.
  const abrirJanelaComPlanejadaComErro = async () => {
    comprado("revenda", 80);                                   // card 80 ≠ planejada 100
    await abrir();
    await aguardar(() => !!aviso(), "aviso da grade diferente", 5000);
    await digitar(campoMetragem()!, "5");                      // mexe na baixa de tecido: o Salvar abre a janela mesmo sem a diferença de grade
    (FAKE as any).falhar("cad_grades", 1);                     // a releitura da tela (sem nova tentativa neste teste) falha, com o dado antigo no cache
    await act(async () => { void qcAtual!.refetchQueries({ queryKey: ["explosao-cad-grades", "c1"] }); });
    await aguardar(() => !aviso(), "sem a leitura da planejada a tela não afirma a diferença", 6000);
    await abrirJanelaDeSalvar("janela Isto muda a baixa de estoque");
    expect(textoDialogo()).toContain("Não foi possível conferir a grade do card.");
    expect(textoDialogo()).not.toContain("Grade planejada da Explosão");
  };
  const leiturasDaPlanejada = () => FAKE.chamadas.filter((c) => c.tabela === "cad_grades").length;
  it("m-1 (a): a planejada falhou e continua falhando no Confirmar — a janela diz 'não conferiu' (não 'a grade mudou'), não manda nada e deixa tentar de novo", async () => {
    await abrirJanelaComPlanejadaComErro();
    const antes = leiturasDaPlanejada();
    (FAKE as any).falhar("cad_grades", 2);                     // o Confirmar relê a planejada e ela segue falhando
    await clicar(confirmarSalvar()!);
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso de que não conferiu", 6000);
    expect(leiturasDaPlanejada(), "o Confirmar releu a planejada").toBeGreaterThan(antes);
    expect(toastMock.warning.mock.calls.map((c) => String(c[0]))).toEqual(["Não foi possível conferir a grade do card."]);
    expect(textoDialogo()).toContain("Não foi possível conferir a grade do card.");
    expect(textoDialogo()).not.toContain("A grade do card mudou");
    expect(gravacoes()).toHaveLength(0);
    expect(dialogo()).not.toBeNull();
    await aguardar(() => !confirmarSalvar()!.disabled, "botão solto depois da conferência", 3000);
  });
  it("m-1 (b): a planejada volta no Confirmar — a janela passa a MOSTRAR a diferença (o aviso 'mudou' é verdadeiro) e só o próximo Confirmar manda", async () => {
    await abrirJanelaComPlanejadaComErro();
    (FAKE as any).falhar("cad_grades", 1);                     // 1 falha só na releitura: a 2ª tentativa do Confirmar (`retry: 1` da planejada, m-2) a recupera
    await clicar(confirmarSalvar()!);                          // a planejada volta (grade 100) e o card segue 80: a diferença existe
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso de que a grade mudou", 6000);
    expect(String(toastMock.warning.mock.calls[0][0])).toContain("A grade do card mudou enquanto esta janela estava aberta.");
    expect(gravacoes()).toHaveLength(0);
    await aguardar(() => textoDialogo().includes("Cor 1: P 100 → P 80"), "a janela mostra a diferença", 3000);
    expect(textoDialogo()).not.toContain("Não foi possível conferir a grade do card.");
    await aguardar(() => !confirmarSalvar()!.disabled, "botão solto", 3000);
    await clicar(confirmarSalvar()!);                          // a pessoa viu a diferença
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
  });

  // Uma confirmação só (regra do Deploy B, `manual-baixa-salvar-explosao.test.ts`): com a grade diferente o Confirmar RELÊ o card antes de mandar, e nessa espera a janela segue aberta. Quem
  // clica em Cancelar (ou Esc) nesse intervalo cancelou: a releitura, ao voltar, NÃO manda nada, e o Salvar continua livre (as travas do clique duplo se soltam).
  it("Confirmar e, DURANTE a releitura do card, Cancelar: nada é mandado quando a releitura volta e o Salvar fica livre para outra tentativa", async () => {
    comprado("revenda", 80);
    await montarDetalhe();
    await aguardar(() => !!aviso(), "aviso da grade diferente", 5000);
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar habilitado", 5000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela Isto muda a baixa de estoque", 3000);
    const soltar = FAKE.segurar("modelo_grades");              // a releitura do card fica no meio do caminho
    await clicar(confirmarSalvar()!);
    await esperar(50);
    expect(gravacoes()).toHaveLength(0);                       // ainda esperando a releitura
    await clicar(cancelar()!);                                 // a pessoa desiste com a releitura no ar
    await aguardar(() => !dialogo(), "janela fechada pelo Cancelar", 3000);
    soltar();                                                  // a releitura volta (a mesma grade que a janela mostrou)
    await esperar(300);
    expect(gravacoes()).toHaveLength(0);                       // cancelou: nada é mandado
    // e o Salvar não ficou travado pelas travas do clique duplo: abre a janela de novo e o Confirmar manda
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar de novo habilitado", 3000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela de novo", 3000);
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado só agora", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
  });

  // Corrida da revisão de segurança: Confirmar o Salvar, Cancelar e abrir OUTRA janela (Reenviar para PCP) com a releitura ainda no ar. Quando ela volta, "tem janela aberta" é verdade, mas a janela é
  // a NOVA, que não foi confirmada para o Salvar: nada pode ser mandado (nem `salvar_explosao`, nem `enviar_explosao_pcp`). Quando a releitura acaba, o Reenviar abre de novo normalmente.
  it("Confirmar o Salvar, Cancelar, abrir o Reenviar com a releitura no ar: a releitura antiga volta e NÃO manda nada pela janela nova; depois o Reenviar abre", async () => {
    comprado("revenda", 80);
    await montarDetalhe();
    await aguardar(() => !!aviso(), "aviso da grade diferente", 5000);
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar habilitado", 5000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela Isto muda a baixa de estoque", 3000);
    const soltar = FAKE.segurar("modelo_grades");              // a releitura do card fica no meio do caminho
    await clicar(confirmarSalvar()!);
    await esperar(50);
    await clicar(cancelar()!);
    await aguardar(() => !dialogo(), "janela fechada pelo Cancelar", 3000);
    const reenviar = reenviarBtn().find((b) => !b.disabled);
    expect(reenviar, "o Reenviar para PCP está ao alcance").toBeTruthy();
    await clicar(reenviar!);                                   // outra janela, com a releitura antiga ainda no ar
    await esperar(50);
    expect(dialogo(), "um Salvar no ar não deixa abrir a janela do Reenviar").toBeNull();
    soltar();
    await esperar(300);
    expect(gravacoes()).toHaveLength(0);                       // nada foi mandado, por nenhuma das janelas
    // a releitura acabou: as travas se soltaram e o Reenviar abre
    await aguardar(() => reenviarBtn().some((b) => !b.disabled), "Reenviar de novo habilitado", 3000);
    await clicar(reenviarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela do Reenviar", 3000);
    expect(textoDialogo()).toContain("para PCP");
    expect(gravacoes()).toHaveLength(0);                       // só abriu: ninguém confirmou
  });

  // E2 (Task 12, rodada 2 · T12-c): a cor SEM nome é "Cor <posição da cor na lista do produto, de 1 em diante>" (a regra do Exportar), nunca a `ordem` crua nem `ordem + 1`.
  // A diferença só cai numa cor por teste, para a janela provar o número de cada uma.
  const abrirJanelaComCores = async (cores: Array<{ ordem: number; plan: number; card: number }>) => {
    comprado("revenda", 80, { variantes: cores.map((c) => ({ ordem: c.ordem })) });   // sem `cor`/`apelido` = cor sem nome
    FAKE.linhas.modelo_grades = cores.map((c) => ({ modelo_id: "m1", variante_numero: c.ordem, grades: { P: c.card } }));
    FAKE.linhas.cad_grades = cores.map((c) => ({ cad_id: "c1", variante_numero: c.ordem, grades_planejadas: { P: c.plan }, grade_total_planejada: c.plan }));
    await montarDetalhe();
    await aguardar(() => !!aviso(), "aviso da grade diferente", 5000);
    await aguardar(() => salvarBtn().some((b) => !b.disabled), "Salvar habilitado", 5000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela Isto muda a baixa de estoque", 3000);
  };
  it("sem nome, ordem das cores começando em 1: a cor 1 é 'Cor 1' (não 'Cor 2' = ordem + 1) e só as cores que diferem entram", async () => {
    await abrirJanelaComCores([{ ordem: 1, plan: 100, card: 80 }, { ordem: 2, plan: 50, card: 50 }]);
    expect(textoDialogo()).toContain("Cor 1: P 100 → P 80");
    expect(textoDialogo()).not.toContain("Cor 2:");
    expect(textoDialogo()).not.toContain("Cor 0");
  });
  it("sem nome, ordem das cores começando em 0: 'Cor 1' e 'Cor 2' (nunca 'Cor 0')", async () => {
    await abrirJanelaComCores([{ ordem: 0, plan: 100, card: 80 }, { ordem: 1, plan: 50, card: 40 }]);
    expect(textoDialogo()).toContain("Cor 1: P 100 → P 80");
    expect(textoDialogo()).toContain("Cor 2: P 50 → P 40");
    expect(textoDialogo()).not.toContain("Cor 0");
  });
  it("sem nome, ordens com falha (3 e 5): a posição na lista do produto, não a ordem crua nem a ordem + 1", async () => {
    await abrirJanelaComCores([{ ordem: 3, plan: 100, card: 80 }, { ordem: 5, plan: 50, card: 40 }]);
    expect(textoDialogo()).toContain("Cor 1: P 100 → P 80");
    expect(textoDialogo()).toContain("Cor 2: P 50 → P 40");
    for (const errado of ["Cor 3", "Cor 4", "Cor 5", "Cor 6"]) expect(textoDialogo(), errado).not.toContain(errado);
  });
});

// A regra pura do rótulo (`grade-card.ts`), sem a tela: o que o Exportar (`nomesDasCores`) faz, mais o caso da cor que o produto não tem.
describe("rótulo da cor sem nome na janela da Explosão (regra pura)", () => {
  const dif = (ordens: number[], plan: Record<string, number>, card: Record<string, number>, nomes: Record<string, string> = {}) => {
    const g = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([c, q]) => [c, { P: q }]));
    return linhasDaDiferenca(g(plan), g(card), (n) => nomes[n], ordens);
  };
  it("posição na lista do produto, de 1 em diante, com a ordem começando em 0 ou em 1", () => {
    expect(dif([0, 1, 2], { 0: 10, 1: 10, 2: 10 }, { 0: 1, 1: 1, 2: 1 })).toEqual(["Cor 1: P 10 → P 1", "Cor 2: P 10 → P 1", "Cor 3: P 10 → P 1"]);
    expect(dif([1, 2, 3], { 1: 10, 2: 10, 3: 10 }, { 1: 1, 2: 1, 3: 1 })).toEqual(["Cor 1: P 10 → P 1", "Cor 2: P 10 → P 1", "Cor 3: P 10 → P 1"]);
  });
  it("o nome vence a posição; a cor sem nome ao lado de uma com nome conta a posição na lista inteira", () => {
    expect(dif([1, 2], { 1: 10, 2: 10 }, { 1: 1, 2: 1 }, { 1: "Preto" })).toEqual(["Preto: P 10 → P 1", "Cor 2: P 10 → P 1"]);
  });
  it("a cor da grade que o produto não tem entra na lista no lugar dela e não repete o número de outra cor; sem lista, conta só as cores da grade", () => {
    expect(dif([1, 2], { 1: 10, 7: 10 }, { 1: 1, 7: 1 })).toEqual(["Cor 1: P 10 → P 1", "Cor 3: P 10 → P 1"]);
    expect(dif([], { 4: 10, 9: 10 }, { 4: 1, 9: 1 })).toEqual(["Cor 1: P 10 → P 1", "Cor 2: P 10 → P 1"]);
    expect(rotuloDaCor("0", undefined, [0, 1])).toBe("Cor 1");
  });
});
