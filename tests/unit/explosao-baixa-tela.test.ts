// @vitest-environment happy-dom
// [Deploy B · Task 3] A TELA da Explosão quando o produto JÁ foi enviado: "Salvar" com mudança de estoque pede UMA confirmação ("Isto muda a baixa de estoque") e manda `_enviar: true`;
// sem mudança de estoque salva como hoje (`_enviar: false`, sem janela); o aviso "Baixa diferente da metragem" (chip na lista e no card, faixa no card com o botão Reenviar).
// Plano docs/superpowers/plans/2026-12-18-baixa-salvar-explosao-enviada.md (D1–D7, RF-4/RF-8); desenho .../specs/2026-12-18-baixa-salvar-explosao-enviada-design.md §4.2, §4.4, §5.2.
// Explosão REAL em happy-dom, Supabase falso e RPC falso. O RPC falso aqui ALÉM DISSO recusa (`explosao_muda_baixa`) o Salvar de produto enviado que muda número sem confirmar,
// como o banco: assim o teste prova que a tela nunca manda uma mudança sem a janela, e não só que ela abre a janela quando acha que deve.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";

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
        if (nome === "salvar_explosao" && mudaBaixa(args)) {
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

describe("produto JÁ enviado: o botão e o Salvar sem mudança de estoque", () => {
  it("o botão do rodapé é 'Salvar' (desktop e celular), não 'Salvar rascunho'", async () => {
    await abrir();
    expect(salvarBtn()).toHaveLength(2);
    expect(rascunhoBtn()).toHaveLength(0);
    expect(salvarBtn().map((b) => b.getAttribute("aria-label") ?? "").filter(Boolean)).toEqual(["Salvar"]); // o do celular só tem ícone
  });

  it("sem mudança de estoque: Salvar manda `_enviar: false`, sem janela, com 'Salvo'", async () => {
    await abrir();
    await clicar(salvarBtn()[0]);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    await esperar(50);
    expect(dialogo()).toBeNull();
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: false, _cad_id: "c1" });
    expect(toastMock.success).toHaveBeenCalledWith("Salvo");
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(onEnviado).not.toHaveBeenCalled();
  });

  it("linha de aviamento VAZIA que ninguém tocou + Salvar sem mexer em estoque: passa direto (a conferência só é cobrada quando o estoque muda)", async () => {
    FAKE.linhas.cad_aviamentos[0].quantidade_separar = null;
    await abrir();
    await clicar(salvarBtn()[0]);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(dialogo()).toBeNull();
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: false });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("produto NÃO enviado: tudo igual a hoje — 'Salvar rascunho' salva sem janela (mesmo com número mudado) e 'Enviar para PCP' abre a janela de sempre", async () => {
    await abrir({ enviado: false });
    expect(salvarBtn()).toHaveLength(0);
    await digitar(campoMetragem()!, "5");
    await clicar(rascunhoBtn()[0]);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(dialogo()).toBeNull();
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: false });
    await clicar(botoes().find((b) => foraDoDialogo(b) && (b.textContent ?? "").includes("Enviar para PCP"))!);
    await aguardar(() => !!dialogo(), "janela do Enviar", 3000);
    expect(textoDialogo()).toContain("Enviar para PCP — dar baixa de estoque?");
    expect(textoDialogo()).not.toContain("Isto muda a baixa de estoque");
  });
});

describe("produto JÁ enviado: Salvar com mudança de estoque abre a janela 'Isto muda a baixa de estoque'", () => {
  it("metragem: a janela mostra SÓ o bloco do tecido (de X m para Y m + a nota da baixa refeita); só confirmando manda `_enviar: true`; o painel fica aberto", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela de confirmação");
    expect(gravacoes()).toHaveLength(0); // nada mandado antes de confirmar
    const t = textoDialogo();
    expect(t).toContain("Isto muda a baixa de estoque");
    expect(t).toContain("Tecido");
    expect(t).toContain("Linho — de 3 m para 5 m");
    expect(t).toContain("A baixa de tecido será refeita.");
    expect(t).not.toContain("Aviamentos");
    expect(t).not.toContain("Insumos");
    expect(cancelar()).not.toBeNull();
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
    expect((rpcs("salvar_explosao")[0].payload as any)._variantes).toEqual([{ id: "v1", metragem_enviada: 5, quantidade_folhas: 2 }]);
    await aguardar(() => toastMock.success.mock.calls.length > 0, "toast de sucesso", 3000);
    expect(toastMock.success.mock.calls[0][0]).toContain("baixa");
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(onEnviado).not.toHaveBeenCalled(); // Salvar não fecha o painel
    await aguardar(() => !dialogo() && editarBtn().length > 0, "janela fechada e tela travada de novo (lápis)", 3000);
  });

  it("Cancelar: nada é mandado e o valor digitado continua na tela", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela");
    await clicar(cancelar()!);
    await aguardar(() => !dialogo(), "janela fechada", 3000);
    expect(gravacoes()).toHaveLength(0);
    expect(campoMetragem()!.value).toContain("5");
  });

  it("SÓ o aviamento mudou: só o bloco Aviamentos — e NADA de 'baixa de tecido será refeita' (a nota é só do bloco do tecido)", async () => {
    await abrir();
    await digitar(campoAvi()!, "90");
    await abrirJanelaDeSalvar("janela");
    const t = textoDialogo();
    expect(t).toContain("Aviamentos");
    expect(t).toContain("Botao — de 105 para 90");
    expect(t).not.toContain("Tecido");
    expect(t).not.toContain("Insumos");
    expect(t).not.toContain("refeita");
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
  });

  it("SÓ o insumo mudou: só o bloco Insumos", async () => {
    await abrir();
    await digitar(campoEti()!, "80");
    await abrirJanelaDeSalvar("janela");
    const t = textoDialogo();
    expect(t).toContain("Insumos");
    expect(t).toContain("Marca — de 100 para 80");
    expect(t).not.toContain("Tecido");
    expect(t).not.toContain("Aviamentos");
  });

  it("vários blocos mudaram: aparecem só os que mudaram, na ordem tecido, aviamentos, insumos", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    await digitar(campoEti()!, "80");
    await abrirJanelaDeSalvar("janela");
    const t = textoDialogo();
    expect(t).toContain("Tecido");
    expect(t).toContain("Insumos");
    expect(t).not.toContain("Aviamentos");
    expect(t.indexOf("Tecido")).toBeLessThan(t.indexOf("Insumos"));
  });

  it("o botão do CELULAR (só ícone) faz o mesmo que o do desktop: abre a janela, nunca manda `_enviar: false` com mudança", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    const celular = salvarBtn().find((b) => b.getAttribute("aria-label") === "Salvar" && (b.textContent ?? "").trim() === "")!;
    expect(celular).toBeTruthy();
    await clicar(celular);
    await aguardar(() => !!dialogo(), "janela pelo botão do celular", 3000);
    expect(textoDialogo()).toContain("Isto muda a baixa de estoque");
    expect(gravacoes()).toHaveLength(0);
  });

  it("tecido: metragem gravada VAZIA vale 0, como no banco (`coalesce(metragem, 0)`): Salvar sem mexer em número NÃO abre a janela e manda `_enviar: false`", async () => {
    FAKE.linhas.cad_tecidos[0].cad_tecido_variantes[0].metragem_enviada = null;
    await abrir();
    await clicar(salvarBtn()[0]);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(dialogo()).toBeNull();
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: false });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("tecido com metragem gravada vazia + a pessoa digita 5: a janela diz 'de 0 m para 5 m' (nunca 'de vazio')", async () => {
    FAKE.linhas.cad_tecidos[0].cad_tecido_variantes[0].metragem_enviada = null;
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela");
    expect(textoDialogo()).toContain("Linho — de 0 m para 5 m");
    expect(textoDialogo()).not.toContain("de vazio");
  });

  it("cor sem `variante_tecido_id` não conta (o banco só olha a cor com variante): mexer nela salva direto, sem janela", async () => {
    FAKE.linhas.cad_tecidos[0].cad_tecido_variantes.push({ id: "v2", variante_tecido_id: null, ordem: 2, multiplicador: 1, quantidade_folhas: 1, metragem_planejada: 4, metragem_enviada: 7 });
    await abrir();
    await digitar(document.querySelector<HTMLInputElement>('input[data-colab-path="expl-metragem:v2"]')!, "9");
    await clicar(salvarBtn()[0]);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(dialogo()).toBeNull();
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: false });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("a tela estava velha (outra pessoa mudou a metragem e ainda não chegou): o banco recusa `explosao_muda_baixa`, a tela avisa e relê o CAD — o campo adota o valor novo e o Salvar seguinte passa", async () => {
    await abrir();
    FAKE.linhas.cad_tecidos[0].cad_tecido_variantes[0].metragem_enviada = 9; // gravado por outra pessoa, sem eco na tela
    await clicar(salvarBtn()[0]); // a tela não vê mudança (3 = 3): manda `_enviar: false`, e o banco enxerga 3 ≠ 9
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast da recusa", 3000);
    expect(toastMock.error).toHaveBeenCalledWith(TEXTO_EXPLOSAO_MUDA_BAIXA);
    expect(rpcs("salvar_explosao")).toHaveLength(1);
    expect(dialogo()).toBeNull();
    expect(onEnviado).not.toHaveBeenCalled();
    await aguardar(() => (campoMetragem()?.value ?? "").includes("9"), "o campo adotou o valor novo do CAD", 3000);
    await aguardar(() => !salvarBtn().every((b) => b.disabled), "Salvar liberado", 3000);
    toastMock.error.mockClear();
    await clicar(salvarBtn()[0]); // agora a tela e o banco concordam (9 = 9): salva como sempre
    await aguardar(() => rpcs("salvar_explosao").length === 2, "2º salvar_explosao", 3000);
    expect(rpcs("salvar_explosao")[1].payload).toMatchObject({ _enviar: false });
    await aguardar(() => toastMock.success.mock.calls.some((c) => c[0] === "Salvo"), "toast Salvo", 3000);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("quem mexeu na metragem com a tela desatualizada vê a janela com o valor que a TELA conhece e o banco aceita a confirmação", async () => {
    await abrir();
    await digitar(campoMetragem()!, "4");
    FAKE.linhas.cad_tecidos[0].cad_tecido_variantes[0].metragem_enviada = 9; // outra pessoa mexeu no CAD depois que a tela abriu
    await abrirJanelaDeSalvar("janela");
    expect(textoDialogo()).toContain("Linho — de 3 m para 4 m");
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("depois da recusa `explosao_muda_baixa` o texto NÃO manda recarregar a página (apagaria o rascunho) e o Salvar seguinte, sem recarregar, abre a confirmação com o valor novo", async () => {
    await abrir();
    await digitar(campoMetragem()!, "4");
    await digitar(campoMetragem()!, "3"); // a pessoa mexeu e voltou ao 3: a tela vê "sem mudança" (3 = 3)
    FAKE.linhas.cad_tecidos[0].cad_tecido_variantes[0].metragem_enviada = 9; // outra pessoa gravou 9 sem eco na tela: o banco vê 9 → 3 e recusa
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast da recusa", 3000);
    expect(toastMock.error).toHaveBeenCalledWith(TEXTO_EXPLOSAO_MUDA_BAIXA);
    expect(TEXTO_EXPLOSAO_MUDA_BAIXA).not.toMatch(/Recarregue/i);
    expect(TEXTO_EXPLOSAO_MUDA_BAIXA).toContain("Salve de novo para confirmar");
    expect(rpcs("salvar_explosao")).toHaveLength(1);
    // sem recarregar: o rascunho (3) continua na tela e a leitura nova do CAD chega; se a tela pedir para resolver um aviso de conflito, a pessoa mantém o dela
    expect(campoMetragem()!.value).toContain("3");
    await esperar(100);
    const manter = botoes().find((b) => /manter meu/i.test(b.textContent ?? ""));
    if (manter) await clicar(manter);
    await aguardar(() => !salvarBtn().every((b) => b.disabled), "Salvar liberado", 3000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "a janela de confirmação abriu sem recarregar", 3000);
    expect(textoDialogo()).toContain("Isto muda a baixa de estoque");
    expect(textoDialogo()).toContain("Linho — de 9 m para 3 m");
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 2, "2º salvar_explosao", 3000);
    expect(rpcs("salvar_explosao")[1].payload).toMatchObject({ _enviar: true });
  });
});

describe("produto JÁ enviado: a conferência do 'a separar / a enviar' (RF-4)", () => {
  it("linha vazia que ninguém tocou + outra linha mudou: a janela lista 'Falta conferir 1 linha' com o nome e NÃO tem o botão de confirmar; nada é mandado", async () => {
    FAKE.linhas.cad_aviamentos[0].quantidade_separar = null;
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela");
    const t = textoDialogo();
    expect(t).toContain("Falta conferir 1 linha");
    expect(t).toContain("Botao");
    expect(confirmarSalvar()).toBeNull();
    expect(cancelar()).not.toBeNull();
    expect(gravacoes()).toHaveLength(0);
    // depois da tentativa a linha vazia fica marcada (âmbar + aria-invalid), como no Enviar
    expect(campoAvi()!.getAttribute("aria-invalid")).toBe("true");
  });

  it("apagar um número de uma linha conferida (vira vazio) mostra a linha e não deixa confirmar; digitar 0 é conferido e deixa", async () => {
    await abrir();
    await digitar(campoEti()!, "");
    await abrirJanelaDeSalvar("janela");
    expect(textoDialogo()).toContain("Falta conferir 1 linha");
    expect(textoDialogo()).toContain("Marca");
    expect(confirmarSalvar()).toBeNull();
    await clicar(cancelar()!);
    await aguardar(() => !dialogo(), "janela fechada", 3000);
    await digitar(campoEti()!, "0");
    await abrirJanelaDeSalvar("janela de novo");
    expect(textoDialogo()).not.toContain("Falta conferir");
    expect(textoDialogo()).toContain("Marca — de 100 para 0");
    expect(confirmarSalvar()).not.toBeNull();
  });

  it("no modo travado (antes do lápis) a linha vazia de um produto enviado já aparece marcada 'falta conferir'", async () => {
    FAKE.linhas.cad_aviamentos[0].quantidade_separar = null;
    await montarDetalhe();
    await aguardar(() => editarBtn().some((b) => !b.disabled), "card enviado carregado", 5000);
    await esperar(50);
    expect(texto()).toContain("falta conferir");
    // produto que ainda NÃO foi enviado: não cobra nada antes da 1ª tentativa de envio
    await desmontar?.(); desmontar = null; document.body.innerHTML = "";
    FAKE.linhas.cad[0].enviado_corte = false;
    await montarDetalhe();
    await aguardar(() => !!campoMetragem(), "card não enviado carregado", 5000);
    await esperar(50);
    expect(texto()).not.toContain("falta conferir");
  });
});

describe("produto JÁ enviado: total zero e revenda (regra `nadaASeparar` intocada)", () => {
  it("tecido, aviamento e insumo todos zerados: a janela avisa 'Nada a separar' e NÃO confirma", async () => {
    await abrir();
    await digitar(campoMetragem()!, "0");
    await digitar(campoAvi()!, "0");
    await digitar(campoEti()!, "0");
    await abrirJanelaDeSalvar("janela");
    expect(textoDialogo()).toContain("Nada a separar");
    expect(confirmarSalvar()).toBeNull();
    expect(gravacoes()).toHaveLength(0);
  });

  it("REVENDA com tudo zerado passa: a janela deixa confirmar e manda `_enviar: true`", async () => {
    FAKE.linhas.modelos[0].origem = "revenda";
    await abrir();
    await digitar(campoMetragem()!, "0");
    await digitar(campoAvi()!, "0");
    await digitar(campoEti()!, "0");
    await abrirJanelaDeSalvar("janela");
    expect(textoDialogo()).not.toContain("Nada a separar");
    expect(confirmarSalvar()).not.toBeNull();
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true });
  });
});

describe("Deploy E, Task 9: o botão Enviar/Reenviar tem a SUA porta (`enviar_explosao_pcp`); o Salvar segue em `salvar_explosao` (R5)", () => {
  const CINCO_ARGS = ["_aviamentos", "_cad_id", "_etiquetas", "_rev_base", "_variantes"];
  const enviarRodape = () => botoes().find((b) => foraDoDialogo(b) && (b.textContent ?? "").includes("Enviar para PCP") && !(b.textContent ?? "").includes("Reenviar"))!;

  it("botao_chama_enviar_explosao_pcp — 1º ENVIO: chama enviar_explosao_pcp (5 argumentos, sem `_enviar`), nunca salvar_explosao", async () => {
    await abrir({ enviado: false });
    await digitar(campoMetragem()!, "5");
    await clicar(enviarRodape());
    await aguardar(() => !!dialogo(), "janela do Enviar", 3000);
    expect(gravacoes()).toHaveLength(0); // nada antes de confirmar
    await clicar(confirmarEnvio()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length === 1, "enviar_explosao_pcp chamado", 3000);
    expect(Object.keys(rpcs("enviar_explosao_pcp")[0].payload as object).sort()).toEqual(CINCO_ARGS);
    expect(rpcs("enviar_explosao_pcp")[0].payload).toMatchObject({ _cad_id: "c1", _rev_base: 1 });
    expect((rpcs("enviar_explosao_pcp")[0].payload as any)._variantes).toEqual([{ id: "v1", metragem_enviada: 5, quantidade_folhas: 2 }]);
    expect(rpcs("salvar_explosao")).toHaveLength(0);
    await aguardar(() => onEnviado.mock.calls.length > 0, "envio concluído", 3000);
    expect(toastMock.success).toHaveBeenCalledWith("Enviado para PCP");
  });

  it("botao_chama_enviar_explosao_pcp — REENVIO: a mesma porta, nunca salvar_explosao", async () => {
    await abrir(); // produto já enviado
    await esperar(50);
    await clicar(reenviarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela do Reenviar", 3000);
    await clicar(confirmarEnvio()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length === 1, "enviar_explosao_pcp chamado", 3000);
    expect(Object.keys(rpcs("enviar_explosao_pcp")[0].payload as object).sort()).toEqual(CINCO_ARGS);
    expect(rpcs("salvar_explosao")).toHaveLength(0);
  });

  it("salvar_refaz_baixa_nao_avisa (R5) — produto já enviado, regra do envio LIGADA e NCM exigido VAZIO: Salvar mudando a metragem abre a janela da baixa, confirma e GRAVA em `salvar_explosao` (`_enviar:true`), sem aviso de obrigatório e sem ler as condições", async () => {
    ligarObrigatoriosNaLoja({ exigeEnvio: true, ncmPreenchido: false });
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela da baixa");
    expect(textoDialogo()).toContain("Isto muda a baixa de estoque");
    expect(document.querySelector('[data-testid="aviso-envio-pcp"]')).toBeNull();
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
    expect(rpcs("salvar_explosao")[0].payload).toMatchObject({ _enviar: true, _cad_id: "c1" });
    expect(rpcs("enviar_explosao_pcp")).toHaveLength(0);
    await aguardar(() => toastMock.success.mock.calls.length > 0, "toast de sucesso", 3000);
    expect(toastMock.success.mock.calls[0][0]).toContain("baixa");
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(document.querySelector('[data-testid="aviso-envio-pcp"]')).toBeNull();
    expect(rpcs("avaliar_condicoes_kanban")).toHaveLength(0); // o Salvar nunca confere os campos do card
  });
});

describe("produto JÁ enviado: o aviso em destaque de quem já passou do corte (RF-8)", () => {
  // Deploy F (71º): interno com o CQ Pré (recebimento) CONFIRMADO tem a Explosão travada — o lápis "Editar" nem liga. Por isso os avisos abaixo
  // (que só aparecem na janela do Salvar) são conferidos com o CQ Pré ainda pendente; o caso do CQ Pré confirmado vem logo depois (travado e, na janela, só para revenda).
  it("serviço lançado, CQ Pós e produto lançado: os 3 avisos aparecem; mesmo assim dá para confirmar (CQ Pré ainda pendente)", async () => {
    FAKE.linhas.modelos[0].lancado = true;
    FAKE.linhas.producao_terceirizados = [{ id: "p1", cad_id: "c1" }];
    FAKE.linhas.controle_qualidade = [{ id: "q1", cad_id: "c1", status: "pendente", status_pos: "confirmado" }];
    await abrir();
    await digitar(campoMetragem()!, "5");
    await esperar(50);
    await abrirJanelaDeSalvar("janela");
    const t = textoDialogo();
    expect(t).toContain("Este produto já tem serviço lançado.");
    expect(t).not.toContain("O CQ Pré deste produto já está confirmado.");
    expect(t).toContain("O CQ Pós deste produto já está confirmado.");
    expect(t).toContain("Este produto já foi lançado.");
    expect(dialogo()!.querySelector('[role="alert"]')).not.toBeNull();
    expect(confirmarSalvar()).not.toBeNull();
  });

  it("(Deploy F) INTERNO com o recebimento confirmado: a Explosão abre TRAVADA — aviso da trava na tela, lápis, Reenviar e Devolver desligados, nada vai ao banco", async () => {
    FAKE.linhas.modelos[0].lancado = true;
    FAKE.linhas.producao_terceirizados = [{ id: "p1", cad_id: "c1" }];
    FAKE.linhas.controle_qualidade = [{ id: "q1", cad_id: "c1", status: "confirmado", status_pos: "confirmado" }];
    await montarDetalhe();
    await aguardar(() => !!document.querySelector('[data-testid="aviso-exp-trava"]'), "aviso da trava da Expedição", 5000);
    expect(texto()).toContain("O recebimento deste produto já foi confirmado na Expedição.");
    await esperar(50);
    expect(editarBtn().length).toBeGreaterThan(0);
    expect(editarBtn().every((b) => b.disabled)).toBe(true);
    expect(reenviarBtn().length).toBeGreaterThan(0);
    expect(reenviarBtn().every((b) => b.disabled)).toBe(true);
    const devolver = botoes().filter((b) => foraDoDialogo(b) && (b.textContent ?? "").includes("Devolver ao Desenvolvimento"));
    expect(devolver.length).toBeGreaterThan(0);
    expect(devolver.every((b) => b.disabled)).toBe(true);
    expect(gravacoes()).toHaveLength(0);
  });

  it("a janela do Salvar ainda sabe dizer 'O CQ Pré … já está confirmado' (REVENDA: a trava da Expedição só vale para interno; os 4 avisos juntos)", async () => {
    FAKE.linhas.modelos[0].origem = "revenda";
    FAKE.linhas.modelos[0].lancado = true;
    FAKE.linhas.producao_terceirizados = [{ id: "p1", cad_id: "c1" }];
    FAKE.linhas.controle_qualidade = [{ id: "q1", cad_id: "c1", status: "confirmado", status_pos: "confirmado" }];
    await abrir();
    await digitar(campoMetragem()!, "5");
    await esperar(50);
    await abrirJanelaDeSalvar("janela");
    const t = textoDialogo();
    expect(t).toContain("Este produto já tem serviço lançado.");
    expect(t).toContain("O CQ Pré deste produto já está confirmado.");
    expect(t).toContain("O CQ Pós deste produto já está confirmado.");
    expect(t).toContain("Este produto já foi lançado.");
    expect(dialogo()!.querySelector('[role="alert"]')).not.toBeNull();
    expect(confirmarSalvar()).not.toBeNull();
  });

  it("produto que ainda não passou do corte: nenhum aviso", async () => {
    FAKE.linhas.controle_qualidade = [{ id: "q1", cad_id: "c1", status: "pendente", status_pos: "pendente" }];
    await abrir();
    await digitar(campoMetragem()!, "5");
    await esperar(50);
    await abrirJanelaDeSalvar("janela");
    const t = textoDialogo();
    expect(t).not.toContain("já tem serviço");
    expect(t).not.toContain("CQ");
    expect(t).not.toContain("já foi lançado");
  });

  it("o Reenviar também mostra o aviso (é a mesma janela)", async () => {
    FAKE.linhas.producao_terceirizados = [{ id: "p1", cad_id: "c1" }];
    await abrir();
    await esperar(50);
    await clicar(reenviarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela do Reenviar", 3000);
    expect(textoDialogo()).toContain("Reenviar para PCP — dar baixa de estoque?");
    expect(textoDialogo()).toContain("Este produto já tem serviço lançado.");
  });

  it("Reenviar SEM mudança ainda não salva: a janela é a de sempre, sem nenhum 'de … para …'", async () => {
    await abrir();
    await esperar(50);
    await clicar(reenviarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela do Reenviar", 3000);
    expect(textoDialogo()).toContain("Reenviar para PCP — dar baixa de estoque?");
    expect(textoDialogo()).not.toContain("de 3 m para");
    expect(textoDialogo()).not.toContain("ainda não foram salvas");
    expect(dialogo()!.querySelector('[data-testid="baixa-blocos"]')).toBeNull();
  });

  it("Reenviar COM mudança ainda não salva (digitou 5): a mesma janela mostra 'de 3 m para 5 m' e o aviso de que o envio também grava; confirmar chama `enviar_explosao_pcp` com o 5", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    await esperar(50);
    await clicar(reenviarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela do Reenviar", 3000);
    const t = textoDialogo();
    expect(t).toContain("Reenviar para PCP — dar baixa de estoque?");
    expect(t).toContain("Mudanças que ainda não foram salvas e que este envio também grava:");
    expect(t).toContain("Linho — de 3 m para 5 m");
    expect(gravacoes()).toHaveLength(0);
    await clicar(confirmarEnvio()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length === 1, "enviar_explosao_pcp do Reenviar", 3000);
    expect(rpcs("salvar_explosao")).toHaveLength(0); // o Reenviar usa a porta do BOTÃO, nunca o Salvar
    expect(rpcs("enviar_explosao_pcp")[0].payload).toMatchObject({ _cad_id: "c1" });
    expect(rpcs("enviar_explosao_pcp")[0].payload).not.toHaveProperty("_enviar");
    expect((rpcs("enviar_explosao_pcp")[0].payload as any)._variantes).toEqual([{ id: "v1", metragem_enviada: 5, quantidade_folhas: 2 }]);
  });

  it("Reenviar com a leitura da situação FALHADA: a janela também diz que não conseguiu conferir (nunca 'sem aviso' calado), e o Reenviar continua possível", async () => {
    FAKE.falhar("producao_terceirizados", 4);
    await abrir();
    await esperar(50);
    await clicar(reenviarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela do Reenviar", 3000);
    await aguardar(() => textoDialogo().includes("Não foi possível conferir se este produto já passou do corte"), "aviso de leitura falhada no Reenviar", 3000);
    expect(dialogo()!.querySelector('[role="alert"]')).not.toBeNull();
    expect(confirmarEnvio()).not.toBeNull(); // o Reenviar não depende desta leitura: só avisa
  });

  it("a leitura da situação FALHOU: a janela diz que não conseguiu conferir e NÃO deixa confirmar (nunca 'sem aviso' calado)", async () => {
    FAKE.falhar("producao_terceirizados", 4);
    await abrir();
    await digitar(campoMetragem()!, "5");
    await esperar(50);
    await abrirJanelaDeSalvar("janela");
    expect(textoDialogo()).toContain("Não foi possível conferir se este produto já passou do corte");
    expect(confirmarSalvar()).toBeNull();
    expect(gravacoes()).toHaveLength(0);
  });
});

describe("produto JÁ enviado: depois de confirmar", () => {
  it("faltou saldo: o aviso mostra a falta por cor (e não o 'Salvo' simples); a tela segue aberta e travada", async () => {
    CTL.deficit = [{ variante: "Preto", deficit: 4.5 }];
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela");
    await clicar(confirmarSalvar()!);
    await aguardar(() => toastMock.warning.mock.calls.length > 0, "aviso de falta", 3000);
    const msg = String(toastMock.warning.mock.calls[0][0]);
    expect(msg).toContain("faltou estoque");
    expect(msg).toContain("Preto: faltaram 4,5 m");
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(onEnviado).not.toHaveBeenCalled();
  });

  it("clique duplo em 'Salvar e mudar a baixa' manda UMA `salvar_explosao`; editar de novo e confirmar outra vez manda a segunda", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela");
    const botao = confirmarSalvar()!;
    await act(async () => { botao.click(); botao.click(); });
    await aguardar(() => !dialogo() && editarBtn().length > 0, "salvou e travou de novo", 3000);
    await esperar(100);
    expect(rpcs("salvar_explosao")).toHaveLength(1);
    expect(toastMock.warning.mock.calls.filter((c) => String(c[0]).includes("Alguém salvou esta Explosão"))).toHaveLength(0);
    // 2ª rodada: o lápis, outra mudança, Salvar, confirmar
    await clicar(editarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!campoMetragem() && !salvarBtn().every((b) => b.disabled), "editável de novo", 3000);
    await digitar(campoMetragem()!, "6");
    await abrirJanelaDeSalvar("2ª janela");
    expect(textoDialogo()).toContain("de 5 m para 6 m"); // a base é o que acabou de ser salvo
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 2, "2ª confirmação mandou", 3000);
    expect(rpcs("salvar_explosao")[1].payload).toMatchObject({ _enviar: true });
  });

  it("erro do servidor na confirmação: a trava solta, o Salvar seguinte reabre a janela e manda de novo", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    CTL.falhas.salvar_explosao = { message: "falha de rede qualquer" };
    await abrirJanelaDeSalvar("janela");
    await clicar(confirmarSalvar()!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro", 3000);
    CTL.falhas.salvar_explosao = null;
    await aguardar(() => !dialogo() && !salvarBtn().every((b) => b.disabled), "Salvar liberado", 3000);
    await esperar(50);
    await abrirJanelaDeSalvar("janela de novo");
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 2, "mandou de novo", 3000);
  });
});

describe("produto JÁ enviado: o registro crítico da Auditoria (migration 700000)", () => {
  it("o registro não pôde ser gravado (`auditoria_obrigatoria: cad`): nada foi salvo, a tela diz isso em português e deixa tentar de novo", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    CTL.falhas.salvar_explosao = { code: "P0001", message: "auditoria_obrigatoria: cad" };
    await abrirJanelaDeSalvar("janela");
    await clicar(confirmarSalvar()!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro", 3000);
    expect(toastMock.error).toHaveBeenCalledWith(TEXTO_AUDITORIA_OBRIGATORIA);
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(onEnviado).not.toHaveBeenCalled();
    CTL.falhas.salvar_explosao = null;
    await aguardar(() => !dialogo() && !salvarBtn().every((b) => b.disabled), "Salvar liberado", 3000);
    expect(campoMetragem()!.value).toContain("5"); // o que a pessoa digitou continua na tela
    await abrirJanelaDeSalvar("janela de novo");
    await clicar(confirmarSalvar()!);
    await aguardar(() => rpcs("salvar_explosao").length === 2, "mandou de novo", 3000);
  });

  it("os textos das recusas novas do banco chegam em português, sem o nome técnico", () => {
    for (const msg of ["auditoria_obrigatoria: cad", "auditoria_obrigatoria"]) {
      expect(mensagemErro({ code: "P0001", message: msg })).toBe(TEXTO_AUDITORIA_OBRIGATORIA);
    }
    expect(mensagemErro({ code: "P0001", message: "auditoria_sem_autor: cad" })).toBe(TEXTO_AUDITORIA_SEM_AUTOR);
    expect(mensagemErro({ code: "P0001", message: "explosao_muda_baixa: recarregue a pagina e confirme a mudanca" })).toBe(TEXTO_EXPLOSAO_MUDA_BAIXA);
    // nome mais comprido NÃO casa (nenhum outro erro de auditoria é engolido por este texto)
    expect(mensagemErro({ code: "P0001", message: "auditoria_obrigatoria_x: cad" })).not.toBe(TEXTO_AUDITORIA_OBRIGATORIA);
  });
});

describe("'Baixa diferente da metragem': chip e faixa no card", () => {
  it("com divergência: chip no cabeçalho + faixa com a linha por cor e o botão Reenviar, que abre a MESMA janela do Reenviar", async () => {
    DIV.resposta = { data: DIVERGENCIA_PRETO, error: null };
    await abrir();
    await aguardar(() => !!faixa(), "faixa da divergência", 3000);
    expect(texto()).toContain("Baixa diferente da metragem");
    expect(faixa()!.textContent).toContain("Preto: metragem 100 m, baixada 80 m, falta 10 m");
    const noFaixa = Array.from(faixa()!.querySelectorAll<HTMLButtonElement>("button"));
    expect(noFaixa).toHaveLength(1);
    expect(noFaixa[0].textContent).toContain("Reenviar para PCP");
    // o chip do cabeçalho fica fora da faixa
    const chips = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="baixa-diferente-chip"]'));
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.every((c) => !faixa()!.contains(c))).toBe(true);
    await clicar(noFaixa[0]);
    await aguardar(() => !!dialogo(), "janela do Reenviar", 3000);
    expect(textoDialogo()).toContain("Reenviar para PCP — dar baixa de estoque?");
    await clicar(confirmarEnvio()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length === 1, "reenvio", 3000);
    expect(rpcs("salvar_explosao")).toHaveLength(0);
    expect(rpcs("enviar_explosao_pcp")[0].payload).toMatchObject({ _cad_id: "c1" });
  });

  it("o rótulo da cor vem pronto do banco e é impresso como veio; duas cores com o MESMO rótulo (ids diferentes) viram 2 linhas, sem aviso de chave repetida; banco velho (sem id) segue igual", async () => {
    const erros = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      DIV.resposta = {
        data: [{ cad_id: "c1", modelo_id: "m1", cores: [
          { variante: "Verde Musgo (Escuro)", variante_tecido_id: "vt-1", enviada: 100, baixada: 80, falta: 10, diferenca: 10 },
          { variante: "Verde Musgo (Escuro)", variante_tecido_id: "vt-2", enviada: 50, baixada: 40, falta: 0, diferenca: 10 },
          { variante: "Preto", enviada: 20, baixada: 10, falta: 0, diferenca: 10 }, // sem `variante_tecido_id` (banco velho)
        ] }],
        error: null,
      };
      await abrir();
      await aguardar(() => !!faixa(), "faixa da divergência", 3000);
      const linhas = Array.from(faixa()!.querySelectorAll("li")).map((li) => li.textContent);
      expect(linhas).toEqual([
        "Verde Musgo (Escuro): metragem 100 m, baixada 80 m, falta 10 m",
        "Verde Musgo (Escuro): metragem 50 m, baixada 40 m, falta 0 m",
        "Preto: metragem 20 m, baixada 10 m, falta 0 m",
      ]);
      expect(erros.mock.calls.some((c) => String(c[0]).includes("same key") || String(c[0]).includes("unique \"key\""))).toBe(false);
    } finally {
      erros.mockRestore();
    }
  });

  it("quem só LÊ vê o chip e a faixa, SEM o botão Reenviar", async () => {
    DIV.resposta = { data: DIVERGENCIA_PRETO, error: null };
    await montarDetalhe(true);
    await aguardar(() => !!faixa(), "faixa da divergência para o leitor", 5000);
    expect(texto()).toContain("Baixa diferente da metragem");
    expect(faixa()!.textContent).toContain("Preto: metragem 100 m, baixada 80 m, falta 10 m");
    expect(faixa()!.querySelectorAll("button, [role='button'], a[href]")).toHaveLength(0);
    expect(document.querySelectorAll('[data-testid="baixa-diferente-chip"]').length).toBeGreaterThan(0);
  });

  it("sem divergência (ou diferença menor que 1 centavo): nenhum chip, nenhuma faixa", async () => {
    DIV.resposta = { data: [{ cad_id: "c1", modelo_id: "m1", cores: [{ variante: "Preto", enviada: 100, baixada: 100, falta: 0, diferenca: 0.004 }] }], error: null };
    await abrir();
    await esperar(100);
    expect(faixa()).toBeNull();
    expect(texto()).not.toContain("Baixa diferente da metragem");
  });

  it("a consulta FALHOU (erro ou função que não existe no banco): a tela segue como hoje, sem chip, sem faixa e sem aviso de erro", async () => {
    DIV.resposta = { data: null, error: { code: "42883", message: "function public.explosao_baixa_divergencias() does not exist" } };
    await abrir();
    await esperar(100);
    expect(faixa()).toBeNull();
    expect(texto()).not.toContain("Baixa diferente da metragem");
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(texto()).not.toContain("Não foi possível carregar os dados");
    expect(salvarBtn().some((b) => !b.disabled)).toBe(true);
    // e continua salvando normalmente
    await clicar(salvarBtn()[0]);
    await aguardar(() => rpcs("salvar_explosao").length === 1, "salvar_explosao chamado", 3000);
  });

  it("produto que ainda NÃO foi enviado não mostra o aviso (não há baixa para comparar)", async () => {
    DIV.resposta = { data: DIVERGENCIA_PRETO, error: null };
    await abrir({ enviado: false });
    await esperar(100);
    expect(faixa()).toBeNull();
    expect(texto()).not.toContain("Baixa diferente da metragem");
  });
});

describe("'Baixa diferente da metragem': chip na lista", () => {
  async function abrirLista(leitor: boolean) {
    const pagina = createElement(Pagina);
    const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, createElement(SidebarProvider, null,
      leitor ? createElement(ReadOnlyScope, { value: true }, pagina) : pagina)));
    desmontar = m.desmontar;
    await aguardar(() => Array.from(document.querySelectorAll("tr")).some((r) => (r.textContent ?? "").includes("BLUSA")), "linha do modelo na lista", 5000);
    await esperar(100);
  }
  const linha = () => Array.from(document.querySelectorAll<HTMLElement>("tr")).find((r) => (r.textContent ?? "").includes("BLUSA"))!;

  it("a linha do produto com divergência ganha o chip ao lado da situação; quem só lê também o vê", async () => {
    DIV.resposta = { data: DIVERGENCIA_PRETO, error: null };
    await abrirLista(false);
    expect(linha().textContent).toContain("Baixa diferente da metragem");
    await desmontar?.(); desmontar = null; document.body.innerHTML = "";
    await abrirLista(true);
    expect(linha().textContent).toContain("Baixa diferente da metragem");
  });

  it("sem divergência, ou com a consulta falhando: a lista segue como hoje (sem chip, sem erro)", async () => {
    await abrirLista(false);
    expect(linha().textContent).not.toContain("Baixa diferente da metragem");
    await desmontar?.(); desmontar = null; document.body.innerHTML = "";
    DIV.resposta = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    await abrirLista(false);
    expect(linha().textContent).not.toContain("Baixa diferente da metragem");
    expect(toastMock.error).not.toHaveBeenCalled();
  });
});

describe("rodada de revisão 1/5: trava, janela, contraste, conexão e divergência no refetch", () => {
  it("Salvar SEM janela: dois cliques seguidos (antes de a tela re-renderizar) mandam UMA `salvar_explosao`", async () => {
    await abrir();
    const btn = salvarBtn().find((b) => !b.disabled)!;
    await act(async () => { btn.click(); btn.click(); });
    await aguardar(() => rpcs("salvar_explosao").length >= 1, "salvar_explosao chamado", 3000);
    await esperar(150);
    expect(rpcs("salvar_explosao")).toHaveLength(1);
    expect(toastMock.error).not.toHaveBeenCalled();
    expect(toastMock.warning).not.toHaveBeenCalled();
  });

  it("Salvar SEM janela: a trava solta no fim (também com erro) e o Salvar seguinte manda de novo", async () => {
    await abrir();
    CTL.falhas.salvar_explosao = { code: "P0001", message: "erro qualquer do servidor" };
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast do erro", 3000);
    expect(rpcs("salvar_explosao")).toHaveLength(1);
    CTL.falhas.salvar_explosao = null;
    await aguardar(() => !salvarBtn().every((b) => b.disabled), "Salvar liberado", 3000);
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => rpcs("salvar_explosao").length === 2, "2º salvar_explosao", 3000);
  });

  it("a janela de confirmação cabe em tela baixa (360 px): altura máxima, título e botões fora da rolagem, a lista dentro dela", async () => {
    FAKE.linhas.producao_terceirizados = [{ id: "p1", cad_id: "c1" }];
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela");
    const d = dialogo()!;
    expect(d.className).toMatch(/max-h-\[/);
    const rolagem = d.querySelector<HTMLElement>('[data-testid="janela-rolagem"]')!;
    expect(rolagem).not.toBeNull();
    expect(rolagem.className).toContain("overflow-y-auto");
    expect(rolagem.textContent).toContain("Linho — de 3 m para 5 m");
    expect(rolagem.textContent).toContain("Este produto já tem serviço lançado.");
    expect(rolagem.textContent).not.toContain("Isto muda a baixa de estoque"); // o título fica fora da rolagem
    expect(rolagem.contains(cancelar()!)).toBe(false); // os botões também
    expect(rolagem.contains(confirmarSalvar()!)).toBe(false);
  });

  it("a janela do Reenviar também rola por dentro, com título e botões fora", async () => {
    await abrir();
    await esperar(50);
    await clicar(reenviarBtn().find((b) => !b.disabled)!);
    await aguardar(() => !!dialogo(), "janela do Reenviar", 3000);
    const d = dialogo()!;
    expect(d.className).toMatch(/max-h-\[/);
    const rolagem = d.querySelector<HTMLElement>('[data-testid="janela-rolagem"]')!;
    expect(rolagem).not.toBeNull();
    expect(rolagem.contains(confirmarEnvio()!)).toBe(false);
  });

  it("os avisos novos usam a cor de aviso legível no tema claro (`--tone-warning-fg`), não `text-warning` sobre fundo de aviso", async () => {
    FAKE.linhas.producao_terceirizados = [{ id: "p1", cad_id: "c1" }];
    DIV.resposta = { data: DIVERGENCIA_PRETO, error: null };
    await abrir();
    await aguardar(() => !!faixa(), "faixa", 3000);
    expect(faixa()!.innerHTML).toContain("--tone-warning-fg");
    expect(faixa()!.innerHTML).not.toMatch(/(^|[\s"])text-warning([\s"]|$)/);
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela");
    const aviso = dialogo()!.querySelector<HTMLElement>('[role="alert"]')!;
    expect(aviso.innerHTML).toContain("--tone-warning-fg");
    expect(aviso.innerHTML).not.toMatch(/(^|[\s"])text-warning([\s"]|$)/);
  });

  it("falha de CONEXÃO ao confirmar o Salvar: o aviso diz que a mudança pode ter sido gravada e manda recarregar e conferir antes de tentar de novo (não o 'Falha de conexão' solto)", async () => {
    await abrir();
    await digitar(campoMetragem()!, "5");
    await abrirJanelaDeSalvar("janela");
    CTL.falhas.salvar_explosao = { message: "TypeError: Failed to fetch" };
    await clicar(confirmarSalvar()!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast da falha de conexão", 3000);
    expect(toastMock.error).toHaveBeenCalledWith(TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA, expect.anything());
    expect(TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA).toMatch(/pode ter sido (salv|grav)/);
    expect(TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA).toMatch(/[Rr]ecarregue/);
    expect(TEXTO_CONEXAO_AO_CONFIRMAR_BAIXA).toMatch(/confira/i);
  });

  it("falha de conexão num Salvar SEM confirmação segue com o texto de sempre ('Falha de conexão…')", async () => {
    await abrir();
    CTL.falhas.salvar_explosao = { message: "TypeError: Failed to fetch" };
    await clicar(salvarBtn().find((b) => !b.disabled)!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast", 3000);
    expect(String(toastMock.error.mock.calls[0][0])).toContain("Falha de conexão");
  });

  it("uma falha NO REFETCH do detector mantém a faixa e o chip do último dado bom (não vira 'sem divergência')", async () => {
    DIV.resposta = { data: DIVERGENCIA_PRETO, error: null };
    await abrir();
    await aguardar(() => !!faixa(), "faixa da divergência", 3000);
    DIV.resposta = { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
    await act(async () => { await qcAtual!.invalidateQueries({ queryKey: ["producao-explosao-baixa-diferente"] }); });
    await esperar(150);
    expect(rpcs("explosao_baixa_divergencias").length).toBeGreaterThanOrEqual(2); // o refetch rodou e falhou
    expect(faixa()).not.toBeNull();
    expect(document.querySelectorAll('[data-testid="baixa-diferente-chip"]').length).toBeGreaterThan(0);
    // e quando o detector volta, o aviso acompanha o banco (sumiu a divergência = some a faixa)
    DIV.resposta = { data: [], error: null };
    await act(async () => { await qcAtual!.invalidateQueries({ queryKey: ["producao-explosao-baixa-diferente"] }); });
    await aguardar(() => !faixa(), "faixa some quando o detector volta sem divergência", 3000);
  });
});

describe("fonte: a nova lista entra no mapa de invalidação ao vivo", () => {
  it("a chave da divergência está no mapa (junto da lista da Explosão) e existe literalmente no site", () => {
    expect(BUSINESS_KEY_TOKENS.modelos).toContain("producao-explosao-baixa-diferente");
    expect(BUSINESS_KEY_TOKENS.modelos).toContain("producao-explosao-list");
    expect(readFileSync("src/components/producao/explosao/useBaixaDiferente.ts", "utf8")).toContain('"producao-explosao-baixa-diferente"');
  });
});
