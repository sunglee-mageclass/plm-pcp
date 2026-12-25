// @vitest-environment happy-dom
// [loss-geral T15 · decisões E2/E3] Explosão REAL em happy-dom: "Usar planejada" nos aviamentos e nos insumos + o Enviar BLOQUEADO enquanto houver linha sem conferência.
//   - "Usar planejada" por linha muda SÓ aquela linha; "em tudo" sobrescreve todas as linhas conferíveis do bloco (como o tecido); grupo sem linha no CAD nunca;
//   - as duas marcam a seção como tocada (o 3-vias trata como edição minha);
//   - Enviar com linha vazia: o diálogo lista QUAIS faltam (até 8 + "e mais N"), SEM o botão de enviar; as linhas vazias ficam âmbar + aria-invalid depois da 1ª tentativa; o Salvar NÃO bloqueia;
//   - 0 digitado conta como conferido; insumo com "por tamanho" preenchido não é cobrado (o servidor também deixa passar); revenda também é bloqueada;
//   - erro do servidor (`explosao_sem_conferencia`, `explosao_versao_antiga`, `explosao_esvaziar_enviado`): toast em PT + as 2 leituras do CAD são refeitas.
// O RPC falso (explosao-fake.ts) tem a semântica do servidor NOVO: null grava NULL.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), message: vi.fn() }));

vi.mock("@/integrations/supabase/client", async () => {
  const { FAKE } = await import("./fake-supabase");
  const { rpcExplosao } = await import("./explosao-fake");
  return { supabase: { ...FAKE.supabase, rpc: (nome: string, args: unknown) => rpcExplosao(nome, args) } };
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
    Link: (p: any) => createElement("a", { href: String(p.to ?? "") }, p.children),
    Navigate: () => null,
    useNavigate: () => () => {},
    useBlocker: () => ({ status: "idle", proceed() {}, reset() {} }),
  };
});
vi.mock("sonner", () => ({ toast: Object.assign((..._a: unknown[]) => {}, toastMock), Toaster: () => null }));

import { createElement } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FAKE } from "./fake-supabase";
import { CTL, resetCtl } from "./explosao-fake";
import { montar, esperar, aguardar, digitar, clicar, botaoPorTexto } from "./dom-helpers";
import { ExplosaoDetail } from "@/components/producao/explosao/ExplosaoDetail";
import { ReadOnlyScope } from "@/components/RequirePermission";
import { SidebarProvider } from "@/components/ui/sidebar";

let desmontar: (() => Promise<void>) | null = null;
beforeEach(() => {
  FAKE.reset();
  resetCtl();
  FAKE.linhas.users = [{ id: "u1", tenant_id: "t1" }];
  FAKE.linhas.modelos = [{ id: "m1", nome: "BLUSA", ref: "R1", colecao: "C", origem: "interno", tenant_id: "t1" }];
  FAKE.linhas.cad = [{ id: "c1", modelo_id: "m1", rev: 1, enviado_corte: false }];
  FAKE.linhas.cad_tecidos = [{
    id: "t1", cad_id: "c1", numero: 1, tipo: "tecido", artigo_id: "a1", consumo_cad: 1, loss_percent_cad: 0, tamanho_folha: 1,
    artigos: { nome: "Linho", preco_por_metro: 5, unidade_medida: "m" },
    cad_tecido_variantes: [{ id: "v1", variante_tecido_id: "vt1", ordem: 1, multiplicador: 1, quantidade_folhas: 2, metragem_planejada: 10, metragem_enviada: 3 }],
  }];
  // grade total 100: o consumo 1 com perda de 5% dá necessária 105 (base 100)
  FAKE.linhas.cad_grades = [{ cad_id: "c1", variante_numero: 1, grades_planejadas: { P: 100 }, grade_total_planejada: 100 }];
  FAKE.linhas.modelo_aviamentos = [
    { id: "ma1", modelo_id: "m1", numero: 1, consumo: 1, loss_percent: 5, aviamento_id: "av1", variante_aviamento_id: null, aviamentos: { codigo_nome: "Botao" } },
    { id: "ma2", modelo_id: "m1", numero: 2, consumo: 1, loss_percent: 0, aviamento_id: "av2", variante_aviamento_id: null, aviamentos: { codigo_nome: "Ziper" } },
    { id: "ma3", modelo_id: "m1", numero: 3, consumo: 1, loss_percent: 0, aviamento_id: "av3", variante_aviamento_id: null, aviamentos: { codigo_nome: "Linha" } },
    { id: "ma4", modelo_id: "m1", numero: 4, consumo: 1, loss_percent: 0, aviamento_id: "av4", variante_aviamento_id: null, aviamentos: { codigo_nome: "Fita" } },
  ];
  FAKE.linhas.cad_aviamentos = [
    { id: "ca1", cad_id: "c1", aviamento_id: "av1", variante_aviamento_id: null, quantidade_separar: null }, // vazio (necessária 105)
    { id: "ca2", cad_id: "c1", aviamento_id: "av2", variante_aviamento_id: null, quantidade_separar: 164.32 }, // conferido (necessária 100)
    // av3 (Linha): SEM linha no CAD
    { id: "ca4", cad_id: "c1", aviamento_id: "av4", variante_aviamento_id: null, quantidade_separar: 0 }, // conferido 0 (necessária 100)
  ];
  FAKE.linhas.cad_etiquetas = [
    { id: "ce1", cad_id: "c1", etiqueta_id: "e1", consumo: 1, quantidade_planejada: 100, quantidade_enviar: null, etiquetas: { nome: "Marca" } },
    { id: "ce2", cad_id: "c1", etiqueta_id: "e2", consumo: 1, quantidade_planejada: 100, quantidade_enviar: 5, etiquetas: { nome: "Lavagem" } },
    { id: "ce3", cad_id: "c1", etiqueta_id: "e3", consumo: 1, quantidade_planejada: 100, quantidade_enviar: 0, etiquetas: { nome: "Cartela" } },
  ];
  FAKE.linhas.tenant_config = [{ tenant_id: "t1", tamanhos_grade: ["P"] }];
  Object.values(toastMock).forEach((f) => f.mockClear());
});
afterEach(async () => { await desmontar?.(); desmontar = null; document.body.innerHTML = ""; });

const novoQc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const texto = () => document.body.textContent ?? "";
const salvarBtn = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter((b) => (b.textContent ?? "").includes("Salvar rascunho") || b.getAttribute("aria-label") === "Salvar rascunho");
const enviarBtn = () => Array.from(document.querySelectorAll<HTMLButtonElement>("button")).filter((b) => (b.textContent ?? "").includes("para PCP") && !b.closest('[role="alertdialog"]'));
const dialogo = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const confirmar = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) => (b.textContent ?? "").includes("para PCP")) ?? null;
const avi = (id: string) => document.querySelector<HTMLInputElement>(`input[data-colab-path="expl-avi-sep:${id}:__sem__"]`);
const eti = (id: string) => document.querySelector<HTMLInputElement>(`input[data-colab-path="expl-eti-env:${id}"]`);
const rpcs = (nome: string) => FAKE.chamadas.filter((c) => c.tabela === `rpc:${nome}`);
const leituras = (tabela: string) => FAKE.chamadas.filter((c) => c.tabela === tabela && c.op === "select").length;
/** O botão "Usar planejada" da MESMA linha do campo. */
const botaoDaLinha = (campo: HTMLInputElement | null) =>
  Array.from(campo?.closest("tr")?.querySelectorAll<HTMLButtonElement>("button") ?? []).find((b) => (b.textContent ?? "").trim() === "Usar planejada") ?? null;
/** O botão "Usar planejada em tudo" do bloco (aviamentos ou insumos) — achado pelo título do bloco. */
const botaoTudoDe = (tituloDoBloco: string) => {
  const bloco = Array.from(document.querySelectorAll<HTMLElement>("div.border")).find((d) => (d.querySelector("b.font-display")?.textContent ?? "") === tituloDoBloco);
  return Array.from(bloco?.querySelectorAll<HTMLButtonElement>("button") ?? []).find((b) => (b.textContent ?? "").trim() === "Usar planejada em tudo") ?? null;
};
const invalidos = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[aria-invalid="true"]')).map((i) => i.getAttribute("data-colab-path"));

/** `somenteLeitura` monta a tela dentro do mesmo contexto que a página usa para quem só VÊ (`ReadOnlyScope`). */
async function montarTela(somenteLeitura = false) {
  const tela = createElement(ExplosaoDetail, { modeloId: "m1", onEnviado: () => {}, onClose: () => {} });
  const m = await montar(createElement(QueryClientProvider, { client: novoQc() }, createElement(SidebarProvider, null,
    somenteLeitura ? createElement(ReadOnlyScope, { value: true }, tela) : tela)));
  desmontar = m.desmontar;
}
async function abrir(primeiraEtiqueta = "ce1", somenteLeitura = false) {
  await montarTela(somenteLeitura);
  await aguardar(() => !!avi("av1") && !!eti(primeiraEtiqueta) && !salvarBtn().every((b) => b.disabled), "Explosão carregada e editável", 5000);
}
const botaoEditar = () => botaoPorTexto("Editar");
/** Card TRAVADO (já enviado): sem campos, com o lápis "Editar"; espera o carregamento acabar (Enviar liberado). */
async function abrirTravado() {
  await montarTela();
  await aguardar(() => !!botaoEditar() && enviarBtn().some((b) => !b.disabled), "Explosão carregada e travada", 5000);
}
const cancelarDialogo = async () => {
  await clicar(Array.from(document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')).find((b) => (b.textContent ?? "").trim() === "Cancelar")!);
  await aguardar(() => !dialogo(), "diálogo fechado");
};
async function salvar() { await clicar(salvarBtn().find((b) => !b.disabled)!); await aguardar(() => rpcs("salvar_explosao").length > 0, "salvar_explosao chamado", 4000); }
async function clicarEnviar() {
  await clicar(enviarBtn().find((b) => !b.disabled)!);
  await aguardar(() => !!dialogo(), "diálogo do envio");
}
// Deploy E, Task 9: o SALVAR chama `salvar_explosao` e o BOTÃO Enviar/Reenviar chama `enviar_explosao_pcp` (sem `_enviar`). As negativas ("nada foi mandado") contam as DUAS portas — contar só uma ficaria vazia sem falhar.
const gravacoes = () => FAKE.chamadas.filter((c) => c.tabela === "rpc:salvar_explosao" || c.tabela === "rpc:enviar_explosao_pcp");
const ultimoPayload = () => gravacoes().at(-1)!.payload as { _aviamentos: any[]; _etiquetas: any[]; _enviar?: boolean };
const doAvi = (p: { _aviamentos: any[] }, id: string) => p._aviamentos.find((x) => x.aviamento_id === id);
const doEti = (p: { _etiquetas: any[] }, id: string) => p._etiquetas.find((x) => x.id === id);

describe("[loss-geral T15] 'Usar planejada' — por linha e em tudo", () => {
  it("por linha (aviamento): só a linha clicada recebe a planejada (a necessária COM perda, 2 casas); as outras ficam como estavam; o 'não salvo' acende", async () => {
    await abrir();
    expect(texto()).not.toContain("alterações não salvas");
    await clicar(botaoDaLinha(avi("av1"))!);
    expect(avi("av1")!.value).toBe("105,00"); // 1 × 100 × 1,05
    expect(avi("av2")!.value).toBe("164,32"); // conferido: intocado
    expect(avi("av4")!.value).toBe("0,00");
    expect(eti("ce1")!.value).toBe(""); // o outro bloco não mexe
    expect(texto()).toContain("alterações não salvas");
    await salvar();
    const p = ultimoPayload();
    expect(doAvi(p, "av1")).toMatchObject({ quantidade_separar: 105, fmt: 2 });
    expect(doAvi(p, "av2")).toMatchObject({ quantidade_separar: 164.32 });
    expect(doEti(p, "ce1")).toMatchObject({ quantidade_enviar: null });
  });

  it("por linha (insumo): só a linha clicada; o servidor grava exatamente o número que a tela mostrou", async () => {
    await abrir();
    await clicar(botaoDaLinha(eti("ce1"))!);
    expect(eti("ce1")!.value).toBe("100,00");
    expect(eti("ce2")!.value).toBe("5,00");
    await salvar();
    expect(doEti(ultimoPayload(), "ce1")).toMatchObject({ quantidade_enviar: 100, fmt: 2 });
    await aguardar(() => FAKE.linhas.cad_etiquetas.find((r) => r.id === "ce1")!.quantidade_enviar === 100, "gravou 100", 2000);
  });

  it("a necessária com mais de 2 casas entra arredondada (172,536 → 172,54)", async () => {
    FAKE.linhas.cad_grades = [{ cad_id: "c1", variante_numero: 1, grades_planejadas: { P: 172.536 }, grade_total_planejada: 172.536 }];
    await abrir();
    await clicar(botaoDaLinha(eti("ce1"))!);
    expect(eti("ce1")!.value).toBe("172,54");
    await salvar();
    expect(doEti(ultimoPayload(), "ce1")!.quantidade_enviar).toBe(172.54);
  });

  it("'Usar planejada em tudo' nos aviamentos: sobrescreve TODAS as linhas conferíveis (inclusive 164,32 e 0); o grupo sem linha no CAD segue vazio e fora do payload; os insumos não mudam", async () => {
    await abrir();
    await clicar(botaoTudoDe("Aviamentos necessários")!);
    expect(avi("av1")!.value).toBe("105,00");
    expect(avi("av2")!.value).toBe("100,00"); // sobrescreveu o 164,32 (como o tecido)
    expect(avi("av4")!.value).toBe("100,00"); // sobrescreveu o 0
    expect(avi("av3")).toBeNull(); // sem linha no CAD: sem campo editável
    const semLinha = document.querySelector<HTMLInputElement>('td[data-label="A separar/enviar"] input:disabled')!;
    expect(semLinha.value).toBe("");
    expect(botaoDaLinha(semLinha)!.disabled).toBe(true);
    expect(eti("ce1")!.value).toBe("");
    expect(eti("ce2")!.value).toBe("5,00");
    await salvar();
    const p = ultimoPayload();
    expect(doAvi(p, "av3")).toBeUndefined();
    expect(p._aviamentos.map((x) => x.quantidade_separar).sort()).toEqual([100, 100, 105]);
    expect(doEti(p, "ce2")!.quantidade_enviar).toBe(5);
  });

  it("'Usar planejada em tudo' nos insumos: todas as linhas; os aviamentos não mudam", async () => {
    await abrir();
    await clicar(botaoTudoDe("Insumos / Etiquetas")!);
    expect([eti("ce1")!.value, eti("ce2")!.value, eti("ce3")!.value]).toEqual(["100,00", "100,00", "100,00"]);
    expect(avi("av1")!.value).toBe("");
    expect(avi("av2")!.value).toBe("164,32");
  });

  it("o botão do TECIDO não mudou (continua copiando a planejada para a metragem)", async () => {
    await abrir();
    const tudo = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((b) => (b.textContent ?? "").trim() === "Usar planejada em tudo" && b.closest("div.border")?.textContent?.includes("Quanto separar"));
    expect(tudo).toBeTruthy();
    await clicar(tudo!);
    expect(document.querySelector<HTMLInputElement>('input[data-colab-path="expl-metragem:v1"]')!.value).toBe("10,00");
  });

  it("a ação marca a SEÇÃO como tocada: se OUTRA pessoa grava na mesma seção depois, vira conflito (sem a ação, a tela adotaria o dado dela)", async () => {
    await abrir();
    await clicar(botaoDaLinha(avi("av1"))!);
    FAKE.linhas.cad_aviamentos[1].quantidade_separar = 7; // outra pessoa mexe no Ziper
    FAKE.linhas.cad[0].rev += 1;
    FAKE.emitirRealtime("cad");
    await esperar(200);
    await aguardar(() => texto().includes("em conflito"), "banner de conflito na seção de aviamentos", 3000);
    expect(avi("av1")!.value).toBe("105,00"); // o meu valor fica
  });
});

describe("[loss-geral T15] Enviar bloqueado enquanto houver linha sem conferência", () => {
  it("Enviar com linhas vazias: o diálogo diz QUAIS faltam (aviamentos e depois insumos), explica o que fazer e NÃO tem o botão de enviar", async () => {
    await abrir();
    await clicarEnviar();
    const d = dialogo()!.textContent ?? "";
    expect(d).toContain("Faltam conferir 2 linhas");
    const itens = Array.from(dialogo()!.querySelectorAll("li")).map((l) => l.textContent);
    expect(itens).toEqual(["Botao", "Marca"]); // o grupo sem linha no CAD (Linha) e as linhas já conferidas NÃO entram
    expect(d).toContain("Digite a quantidade de cada uma");
    expect(d).toContain("0 se não vai");
    expect(d).toContain("Usar planejada");
    expect(confirmar()).toBeNull();
    expect(d).not.toContain("Nada a separar");
    expect(gravacoes()).toHaveLength(0);
  });

  it("depois da 1ª tentativa as linhas vazias ficam âmbar com aria-invalid (as conferidas, inclusive 0, e a sem linha no CAD, não); antes dela nada é destacado", async () => {
    await abrir();
    expect(invalidos()).toEqual([]);
    await clicarEnviar();
    expect(invalidos().sort()).toEqual(["expl-avi-sep:av1:__sem__", "expl-eti-env:ce1"]);
    expect(avi("av1")!.className).toContain("border-warning");
    expect(avi("av2")!.className).not.toContain("border-warning");
    expect(avi("av4")!.getAttribute("aria-invalid")).toBeNull();
    // ao preencher, o destaque some sozinho
    await digitar(avi("av1")!, "3");
    expect(invalidos()).toEqual(["expl-eti-env:ce1"]);
  });

  it("o SALVAR não bloqueia: conferência parcial grava (a linha vazia segue vazia)", async () => {
    await abrir();
    await salvar();
    expect(ultimoPayload()._enviar).toBe(false);
    expect(doAvi(ultimoPayload(), "av1")).toMatchObject({ quantidade_separar: null });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("'Usar planejada em tudo' nos dois blocos + Enviar: o diálogo libera o botão e o envio vai (_enviar: true) com os números", async () => {
    await abrir();
    await clicar(botaoTudoDe("Aviamentos necessários")!);
    await clicar(botaoTudoDe("Insumos / Etiquetas")!);
    await clicarEnviar();
    expect(dialogo()!.textContent).not.toContain("Faltam conferir");
    expect(confirmar()).not.toBeNull();
    await clicar(confirmar()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length > 0, "envio", 3000);
    const p = ultimoPayload();
    expect(rpcs("salvar_explosao")).toHaveLength(0); // o botão tem a SUA porta; o Salvar não foi chamado
    expect(p).not.toHaveProperty("_enviar");
    expect(p._aviamentos.every((x) => x.quantidade_separar !== null)).toBe(true);
    expect(p._etiquetas.every((x) => x.quantidade_enviar !== null)).toBe(true);
  });

  it("0 digitado é aceito: conta como conferido, aparece '0,00' e libera o envio", async () => {
    await abrir();
    await digitar(avi("av1")!, "0");
    await digitar(eti("ce1")!, "0");
    await clicarEnviar();
    expect(dialogo()!.textContent).not.toContain("Faltam conferir");
    expect(avi("av1")!.value === "0" || avi("av1")!.value === "0,00").toBe(true);
    expect(confirmar()).not.toBeNull();
    await clicar(confirmar()!);
    await aguardar(() => rpcs("enviar_explosao_pcp").length > 0, "envio", 3000);
    expect(doAvi(ultimoPayload(), "av1")!.quantidade_separar).toBe(0);
    expect(doEti(ultimoPayload(), "ce1")!.quantidade_enviar).toBe(0);
  });

  it("apagar um campo já conferido volta a bloquear (vazio ≠ 0)", async () => {
    await abrir();
    await clicar(botaoTudoDe("Aviamentos necessários")!);
    await clicar(botaoTudoDe("Insumos / Etiquetas")!);
    await digitar(eti("ce2")!, "");
    await clicarEnviar();
    expect(dialogo()!.textContent).toContain("Falta conferir 1 linha");
    expect(Array.from(dialogo()!.querySelectorAll("li")).map((l) => l.textContent)).toEqual(["Lavagem"]);
    expect(confirmar()).toBeNull();
  });

  it("acima de 8 linhas: mostra 8 e 'e mais N'", async () => {
    FAKE.linhas.cad_etiquetas = Array.from({ length: 11 }, (_, i) => ({
      id: `cx${i + 1}`, cad_id: "c1", etiqueta_id: `ex${i + 1}`, consumo: 1, quantidade_planejada: 10, quantidade_enviar: null, etiquetas: { nome: `Etq${String(i + 1).padStart(2, "0")}` },
    }));
    await abrir("cx1");
    await clicarEnviar();
    expect(dialogo()!.textContent).toContain("Faltam conferir 12 linhas"); // Botao + 11 insumos
    const itens = Array.from(dialogo()!.querySelectorAll("li")).map((l) => l.textContent);
    expect(itens).toHaveLength(9); // 8 nomes + a linha "e mais 4"
    expect(itens.slice(0, 8)).toEqual(["Botao", "Etq01", "Etq02", "Etq03", "Etq04", "Etq05", "Etq06", "Etq07"]);
    expect(itens[8]).toBe("e mais 4");
  });

  it("insumo com 'por tamanho' preenchido e total vazio: o servidor deixa passar, então a tela não o cobra nem o destaca", async () => {
    FAKE.linhas.cad_etiquetas = [
      { id: "ce1", cad_id: "c1", etiqueta_id: "e1", consumo: 1, quantidade_planejada: 100, quantidade_enviar: null, enviar_por_tamanho: { P: 100 }, etiquetas: { nome: "Marca" } },
    ];
    FAKE.linhas.cad_aviamentos = FAKE.linhas.cad_aviamentos.map((r) => ({ ...r, quantidade_separar: 1 }));
    await abrir();
    await clicarEnviar();
    expect(dialogo()!.textContent).not.toContain("Faltam conferir");
    expect(invalidos()).toEqual([]);
    expect(confirmar()).not.toBeNull();
  });

  it("revenda também é bloqueada (o servidor não isenta nenhuma origem)", async () => {
    FAKE.linhas.modelos[0].origem = "revenda";
    await abrir();
    await clicarEnviar();
    expect(dialogo()!.textContent).toContain("Faltam conferir 2 linhas");
    expect(confirmar()).toBeNull();
  });

  it("tudo conferido em 0 (e tecido 0): segue o aviso de sempre 'Nada a separar', sem o texto de linhas faltando", async () => {
    FAKE.linhas.cad_tecidos[0].cad_tecido_variantes[0].metragem_enviada = 0;
    FAKE.linhas.cad_aviamentos = FAKE.linhas.cad_aviamentos.map((r) => ({ ...r, quantidade_separar: 0 }));
    FAKE.linhas.cad_etiquetas = FAKE.linhas.cad_etiquetas.map((r) => ({ ...r, quantidade_enviar: 0 }));
    await abrir();
    await clicarEnviar();
    expect(dialogo()!.textContent).toContain("Nada a separar");
    expect(dialogo()!.textContent).not.toContain("Faltam conferir");
    expect(confirmar()).toBeNull();
  });
});

describe("[loss-geral T15] erro do servidor — texto em PT e as leituras do CAD são refeitas", () => {
  const preencherTudoEEnviar = async () => {
    await clicar(botaoTudoDe("Aviamentos necessários")!);
    await clicar(botaoTudoDe("Insumos / Etiquetas")!);
    await clicarEnviar();
    await clicar(confirmar()!);
  };

  it("explosao_sem_conferencia (outra pessoa esvaziou uma linha): toast 'Faltam conferir …' e as leituras de aviamentos e de etiquetas são refeitas", async () => {
    await abrir();
    CTL.falhas["enviar_explosao_pcp"] = {
      code: "P0001", message: "explosao_sem_conferencia: aviamentos=1 insumos=1",
      details: JSON.stringify({ aviamentos: [{ aviamento_id: "av1", variante_aviamento_id: null }], insumos: ["ce1"] }),
    };
    const antesAvi = leituras("cad_aviamentos");
    const antesEti = leituras("cad_etiquetas");
    await preencherTudoEEnviar();
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro", 3000);
    expect(toastMock.error.mock.calls[0][0]).toBe(
      "Faltam conferir 1 aviamento e 1 insumo. Preencha o 'a separar/a enviar' de cada linha (0 = não vai) e envie de novo.",
    );
    await aguardar(() => leituras("cad_aviamentos") > antesAvi && leituras("cad_etiquetas") > antesEti, "releitura dos aviamentos e das etiquetas", 3000);
  });

  it("explosao_versao_antiga: toast 'Esta tela está desatualizada…'", async () => {
    await abrir();
    CTL.falhas["salvar_explosao"] = { code: "P0001", message: "explosao_versao_antiga: recarregue a pagina para conferir as quantidades desta Explosao" };
    await digitar(avi("av1")!, "4");
    await salvar();
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro", 3000);
    expect(toastMock.error.mock.calls[0][0]).toBe("Esta tela está desatualizada. Recarregue a página para conferir as quantidades.");
  });

  it("explosao_esvaziar_enviado (Salvar de card já enviado): o toast diz QUAIS linhas, pelos nomes (o DETAIL traz só ids)", async () => {
    await abrir();
    CTL.falhas["salvar_explosao"] = {
      code: "P0001", message: "explosao_esvaziar_enviado: aviamentos=1 insumos=1",
      details: JSON.stringify({ aviamentos: [{ aviamento_id: "av2", variante_aviamento_id: null }], insumos: ["ce2"] }),
    };
    await digitar(avi("av2")!, "");
    await digitar(eti("ce2")!, "");
    await salvar();
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro", 3000);
    const t = String(toastMock.error.mock.calls[0][0]);
    expect(t).toContain("Esta Explosão já foi enviada");
    expect(t).toContain("(Ziper; Lavagem)");
    expect(t).not.toContain("explosao_esvaziar_enviado");
  });

  it("explosao_esvaziar_enviado com DETAIL que a tela não reconhece (ids de outra loja, JSON ruim): cai na contagem, nunca quebra", async () => {
    await abrir();
    CTL.falhas["salvar_explosao"] = { code: "P0001", message: "explosao_esvaziar_enviado: aviamentos=1 insumos=0", details: "isto não é json" };
    await digitar(avi("av2")!, "");
    await salvar();
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro", 3000);
    expect(String(toastMock.error.mock.calls[0][0])).toContain("(1 aviamento)");
  });
});

// ── Correções da revisão (task-15-review.md): I1, M1, M2, M3 e os testes de tela que faltavam (M5) ───────────────────────────────────────────────────────
describe("[loss-geral T15 · revisão] texto do diálogo (I1)", () => {
  it("a dica do diálogo é a frase simples, sem travessão", async () => {
    await abrir();
    await clicarEnviar();
    expect(dialogo()!.textContent).toContain('Digite a quantidade de cada uma (0 se não vai) ou use "Usar planejada".');
    const dica = Array.from(dialogo()!.querySelectorAll("p")).find((p) => (p.textContent ?? "").startsWith("Digite a quantidade"))!;
    expect(dica.textContent).not.toMatch(/[—–]/);
  });
});

describe("[loss-geral T15 · revisão] Enviar com linha vazia volta à edição, só quando dá (M1)", () => {
  it("PODE editar (card não enviado, depois de Salvar a tela fica travada): o Enviar com linha vazia já religa a edição, com as linhas âmbar, e o botão 'Usar planejada' está lá quando o diálogo fecha", async () => {
    await abrir();
    await salvar();
    await aguardar(() => !!botaoEditar(), "tela travada depois do Salvar", 3000);
    expect(avi("av1")).toBeNull(); // travada: só texto, sem campo e sem botão
    await clicarEnviar();
    expect(botaoEditar()).toBeNull(); // já voltou à edição (o lápis sumiu, o Salvar voltou)
    expect(salvarBtn().length).toBeGreaterThan(0);
    expect(invalidos().sort()).toEqual(["expl-avi-sep:av1:__sem__", "expl-eti-env:ce1"]);
    await cancelarDialogo();
    expect(botaoDaLinha(avi("av1"))).not.toBeNull();
    await clicar(botaoDaLinha(avi("av1"))!);
    expect(avi("av1")!.value).toBe("105,00");
  });

  it("PODE editar mas NADA falta: Enviar não mexe no modo (a tela segue travada)", async () => {
    FAKE.linhas.cad_aviamentos = FAKE.linhas.cad_aviamentos.map((r) => ({ ...r, quantidade_separar: 1 }));
    FAKE.linhas.cad_etiquetas = FAKE.linhas.cad_etiquetas.map((r) => ({ ...r, quantidade_enviar: 1 }));
    await abrir();
    await salvar();
    await aguardar(() => !!botaoEditar(), "tela travada depois do Salvar", 3000);
    await clicarEnviar();
    expect(botaoEditar()).not.toBeNull();
    expect(confirmar()).not.toBeNull();
  });

  it("card JÁ ENVIADO (travado): Reenviar com linha vazia lista as linhas, mas NÃO liga a edição (o lápis segue sendo o caminho)", async () => {
    FAKE.linhas.cad[0].enviado_corte = true;
    await abrirTravado();
    await clicarEnviar();
    expect(dialogo()!.textContent).toContain("Faltam conferir 2 linhas");
    expect(confirmar()).toBeNull();
    expect(botaoEditar()).not.toBeNull();
    expect(avi("av1")).toBeNull();
    expect(invalidos()).toEqual([]);
  });

  it("quem SÓ LÊ: Enviar com linha vazia lista as linhas, mas NÃO liga a edição (o teste salva antes só para chegar à tela travada)", async () => {
    await abrir("ce1", true);
    await salvar();
    await aguardar(() => !!botaoEditar(), "tela travada depois do Salvar", 3000);
    await clicarEnviar();
    expect(dialogo()!.textContent).toContain("Faltam conferir 2 linhas");
    expect(botaoEditar()).not.toBeNull();
    expect(avi("av1")).toBeNull();
    expect(invalidos()).toEqual([]);
  });
});

describe("[loss-geral T15 · revisão] insumo 'por tamanho' e necessária zero (M2)", () => {
  beforeEach(() => {
    FAKE.linhas.cad_etiquetas = [
      { id: "ce1", cad_id: "c1", etiqueta_id: "e1", consumo: 1, quantidade_planejada: 100, quantidade_enviar: null, etiquetas: { nome: "Marca" } },
      { id: "ce5", cad_id: "c1", etiqueta_id: "e5", consumo: 1, quantidade_planejada: 100, quantidade_enviar: null, enviar_por_tamanho: { P: 3 }, etiquetas: { nome: "Cartela P" } },
      { id: "ce6", cad_id: "c1", etiqueta_id: "e6", consumo: 0, quantidade_planejada: 0, quantidade_enviar: null, etiquetas: { nome: "Zero" } },
    ];
  });

  it("'em tudo' nos insumos preenche as linhas conferíveis (a de necessária 0 vira 0 conferido) e NÃO preenche a linha 'por tamanho' (a baixa vale o mapa)", async () => {
    await abrir();
    await clicar(botaoTudoDe("Insumos / Etiquetas")!);
    expect(eti("ce1")!.value).toBe("100,00");
    expect(eti("ce6")!.value).toBe("0,00");
    expect(eti("ce5")!.value).toBe(""); // fica como estava
    await salvar();
    const p = ultimoPayload();
    expect(doEti(p, "ce1")!.quantidade_enviar).toBe(100);
    expect(doEti(p, "ce6")!.quantidade_enviar).toBe(0);
    expect(doEti(p, "ce5")!.quantidade_enviar).toBeNull();
  });

  it("o botão da linha 'por tamanho' fica desabilitado (não promete o que não faz) e clicar nele não muda o campo", async () => {
    await abrir();
    const b = botaoDaLinha(eti("ce5"))!;
    expect(b.disabled).toBe(true);
    await clicar(b);
    expect(eti("ce5")!.value).toBe("");
    expect(botaoDaLinha(eti("ce1"))!.disabled).toBe(false);
  });
});

describe("[loss-geral T15 · revisão] testes de tela que faltavam (M5)", () => {
  it("'Usar planejada' do INSUMO também marca a seção como tocada: se outra pessoa grava na mesma seção depois, vira conflito (não é adotado)", async () => {
    await abrir();
    await clicar(botaoDaLinha(eti("ce1"))!);
    FAKE.linhas.cad_etiquetas[1].quantidade_enviar = 9; // outra pessoa mexe na Lavagem
    FAKE.linhas.cad[0].rev += 1;
    FAKE.emitirRealtime("cad");
    await esperar(200);
    await aguardar(() => texto().includes("em conflito"), "banner de conflito na seção de insumos", 3000);
    expect(eti("ce1")!.value).toBe("100,00"); // o meu valor fica
  });

  it("necessária ainda desconhecida (o BOM dos insumos ainda não chegou): o botão da linha e o 'em tudo' ficam desabilitados e nada é preenchido", async () => {
    const soltar = FAKE.segurar("modelo_etiquetas");
    try {
      await abrir();
      expect(botaoDaLinha(eti("ce1"))!.disabled).toBe(true);
      expect(botaoTudoDe("Insumos / Etiquetas")!.disabled).toBe(true);
      await clicar(botaoDaLinha(eti("ce1"))!);
      await clicar(botaoTudoDe("Insumos / Etiquetas")!);
      expect([eti("ce1")!.value, eti("ce2")!.value, eti("ce3")!.value]).toEqual(["", "5,00", "0,00"]);
    } finally {
      soltar();
    }
  });

  it("nada grava antes do Salvar: clicar em 'Usar planejada' (linha e em tudo) só muda o rascunho", async () => {
    await abrir();
    const escritas = () => FAKE.chamadas.filter((c) => ["insert", "update", "upsert", "delete"].includes(c.op) || c.tabela.startsWith("rpc:salvar") || c.tabela.startsWith("rpc:enviar")).length;
    const antes = escritas();
    await clicar(botaoDaLinha(avi("av1"))!);
    await clicar(botaoTudoDe("Aviamentos necessários")!);
    await clicar(botaoDaLinha(eti("ce1"))!);
    await clicar(botaoTudoDe("Insumos / Etiquetas")!);
    expect(gravacoes()).toHaveLength(0);
    expect(escritas()).toBe(antes);
    expect(FAKE.linhas.cad_aviamentos.find((r) => r.id === "ca1")!.quantidade_separar).toBeNull();
    expect(FAKE.linhas.cad_etiquetas.find((r) => r.id === "ce1")!.quantidade_enviar).toBeNull();
  });
});

describe("[loss-geral T15 · revisão] explosao_sem_conferencia também refaz a lista de aviamentos do produto (M3)", () => {
  it("o erro refaz a leitura do BOM de aviamentos (a tela lista pelo BOM, o servidor cobra pelo CAD)", async () => {
    await abrir();
    CTL.falhas["enviar_explosao_pcp"] = {
      code: "P0001", message: "explosao_sem_conferencia: aviamentos=1 insumos=0",
      details: JSON.stringify({ aviamentos: [{ aviamento_id: "av1", variante_aviamento_id: null }], insumos: [] }),
    };
    const antes = leituras("modelo_aviamentos");
    await clicar(botaoTudoDe("Aviamentos necessários")!);
    await clicar(botaoTudoDe("Insumos / Etiquetas")!);
    await clicarEnviar();
    await clicar(confirmar()!);
    await aguardar(() => toastMock.error.mock.calls.length > 0, "toast de erro", 3000);
    await aguardar(() => leituras("modelo_aviamentos") > antes, "releitura do BOM de aviamentos", 3000);
  });
});
