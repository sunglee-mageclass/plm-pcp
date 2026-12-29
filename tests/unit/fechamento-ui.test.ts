// @vitest-environment happy-dom
// Fechamento de custo/preço — UI do Sheet do Planejamento (dez/2026, Task 4).
//  - `@/lib/fechamento` (puro): "fechado" = `*_fechado_em`; hover "fechado por X em dd/mm/aa"; retorno da RPC mesclado na linha; botões (permissão, ordem
//    custo→preço, rascunho limpo); colunas travadas por preço fechado.
//  - Traduções PT dos erros do servidor (`mensagemFechamento`), texto aprovado de "Reabrir o custo", editor de permissões (admin não fura as 2 chaves novas).
//  - Render de `FechamentoBarra` (selos + botões) e a trava do Salvar (`omitirColunasTravadas`/`resolverColunasTravadas` com a união Integração + fechamento).
//  - Âncoras de fonte: a fiação no `PlanejamentoDetail`/`usePlanejamentoSave`/`useFichaTecnica` não pode ser apagada sem este teste cair.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  aplicarRetornoNaLinha, colunasTravadasPorFechamento, ddmm, estaFechado, estadoBotaoCusto, estadoBotaoPreco, fechamentoDaLinha, qtdPrecosFechados,
  rpcDaAcao, textoHoverFechamento, textoSeloFechamento, textoSucessoAcao, toastDescartadasPorFechamento, tomSeloFechamento,
  MOTIVO_FECHE_O_CUSTO_PRIMEIRO, MOTIVO_SALVE_ANTES_DE_FECHAR, type EstadoFechamento,
} from "@/lib/fechamento";
import { MENSAGENS_FECHAMENTO, mensagemErro, mensagemFechamento } from "@/lib/erro-mensagem";
import { textoReabrirCusto } from "@/lib/confirmacoes-textos";
import {
  CHAVE_FECHAR_CUSTO, CHAVE_FECHAR_PRECO, ehChaveFechamento, ehChavePreco, podeFecharCusto, podeFecharPreco, precoTravadoNoEditor, textoDelegacaoTravada,
} from "@/lib/preco-permissao";
import { CHAVE_FECHAR_LACRADO } from "@/lib/lacrado";
import { omitirColunasTravadas, resolverColunasTravadas } from "@/components/planejamento/planejamento-detail/usePlanejamentoSave";
import { FechamentoBarra, FechamentoResumoSelo } from "@/components/planejamento/planejamento-detail/FechamentoBarra";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const ler = (p: string) => readFileSync(p, "utf8");

async function montar(el: ReturnType<typeof createElement>) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  await act(async () => { root.render(el); });
  return { container, root, unmount: () => { act(() => { root.unmount(); }); container.remove(); } };
}

const EM = "2026-12-03T15:30:00.000Z"; // 12:30 em São Paulo (03/12)
const aberto: EstadoFechamento = {
  custo: { em: null, por_nome: null }, preco_varejo: { em: null, por_nome: null }, preco_atacado: { em: null, por_nome: null },
};
const tudoFechado: EstadoFechamento = {
  custo: { em: EM, por_nome: "Ana" }, preco_varejo: { em: EM, por_nome: "Bia" }, preco_atacado: { em: EM, por_nome: "Caio" },
};
const soCusto: EstadoFechamento = { ...aberto, custo: { em: EM, por_nome: "Ana" } };

describe("fechamento — predicado do selo e leitura da linha", () => {
  it("fechado = *_fechado_em preenchido (o nome não decide)", () => {
    expect(estaFechado({ em: EM, por_nome: "Ana" })).toBe(true);
    expect(estaFechado({ em: EM, por_nome: null })).toBe(true); // nome ausente (usuário excluído/legado) NÃO reabre
    expect(estaFechado({ em: null, por_nome: "Ana" })).toBe(false);
    expect(estaFechado({ em: "  ", por_nome: "Ana" })).toBe(false);
    expect(estaFechado(null)).toBe(false);
    expect(estaFechado(undefined)).toBe(false);
  });
  it("tom e texto do selo: verde 'Fechado' / neutro 'Aberto'", () => {
    expect(tomSeloFechamento({ em: EM, por_nome: "Ana" })).toBe("success");
    expect(textoSeloFechamento({ em: EM, por_nome: "Ana" })).toBe("Fechado");
    expect(tomSeloFechamento({ em: null, por_nome: null })).toBe("neutral");
    expect(textoSeloFechamento({ em: null, por_nome: null })).toBe("Aberto");
  });
  it("hover: 'fechado por Fulano em dd/mm/aa' (fuso da loja); sem nome; sem data; aberto", () => {
    expect(textoHoverFechamento({ em: EM, por_nome: "Ana" })).toBe("fechado por Ana em 03/12/26");
    expect(textoHoverFechamento({ em: EM, por_nome: null })).toBe("fechado em 03/12/26");
    expect(textoHoverFechamento({ em: "lixo", por_nome: "Ana" })).toBe("fechado por Ana");
    expect(textoHoverFechamento({ em: null, por_nome: null })).toBe("aberto");
    // virada de dia pelo fuso: 02:00Z de 04/12 é 23:00 de 03/12 em São Paulo e 02:00 de 04/12 em UTC (ano 2 dígitos)
    expect(ddmm("2026-12-04T02:00:00.000Z", "America/Sao_Paulo")).toBe("03/12/26");
    expect(ddmm("2026-12-04T02:00:00.000Z", "UTC")).toBe("04/12/26");
    expect(ddmm(null)).toBeNull();
  });
  it("fechamentoDaLinha lê os 3 pares da linha do card; linha ausente = tudo aberto", () => {
    const e = fechamentoDaLinha({
      custo_fechado_em: EM, custo_fechado_por_nome: " Ana ", preco_varejo_fechado_em: null, preco_varejo_fechado_por_nome: null,
      preco_atacado_fechado_em: EM, preco_atacado_fechado_por_nome: "Caio", nome: "qualquer coisa",
    });
    expect(e.custo).toEqual({ em: EM, por_nome: "Ana" });
    expect(estaFechado(e.preco_varejo)).toBe(false);
    expect(estaFechado(e.preco_atacado)).toBe(true);
    expect(fechamentoDaLinha(null)).toEqual(aberto);
    expect(fechamentoDaLinha({})).toEqual(aberto);
  });
  it("aplicarRetornoNaLinha mescla o jsonb da RPC nas colunas (sem reler) e não mexe no resto", () => {
    const linha = { id: "m1", nome: "Vestido", rev: 4, custo_fechado_em: null, custo_fechado_por_nome: null };
    const out = aplicarRetornoNaLinha(linha, { custo: { em: EM, por_nome: "Ana" }, preco_varejo: { em: null, por_nome: null }, preco_atacado: { em: null, por_nome: null } });
    expect(out).toMatchObject({ id: "m1", nome: "Vestido", rev: 4, custo_fechado_em: EM, custo_fechado_por_nome: "Ana", preco_varejo_fechado_em: null });
    expect(linha.custo_fechado_em).toBeNull(); // não muta a entrada
    expect(aplicarRetornoNaLinha(linha, null)).toBe(linha);
    // reabrir custo: o retorno traz os 3 pares zerados → a linha reabre tudo
    const reaberta = aplicarRetornoNaLinha(out, aberto);
    expect(fechamentoDaLinha(reaberta)).toEqual(aberto);
  });
  it("preço fechado → colunas travadas (preco_venda / preco_atacado); custo fechado sozinho não trava coluna de preço", () => {
    expect([...colunasTravadasPorFechamento(aberto)]).toEqual([]);
    expect([...colunasTravadasPorFechamento(soCusto)]).toEqual([]);
    expect([...colunasTravadasPorFechamento({ ...soCusto, preco_varejo: { em: EM, por_nome: "Bia" } })]).toEqual(["preco_venda"]);
    expect([...colunasTravadasPorFechamento(tudoFechado)].sort()).toEqual(["preco_atacado", "preco_venda"]);
    expect(qtdPrecosFechados(tudoFechado)).toBe(2);
    expect(qtdPrecosFechados(soCusto)).toBe(0);
  });
});

describe("fechamento — estado dos botões", () => {
  const base = { permitido: true, sujo: false, ocupado: false };
  it("sem a permissão nova o botão NEM aparece (custo e preço)", () => {
    expect(estadoBotaoCusto({ ...base, permitido: false, fechado: false }).visivel).toBe(false);
    expect(estadoBotaoCusto({ ...base, permitido: false, fechado: true }).visivel).toBe(false);
    expect(estadoBotaoPreco({ ...base, permitido: false, fechado: false, custoFechado: true }).visivel).toBe(false);
  });
  it("custo: aberto → Fechar; fechado → Reabrir; sujo só bloqueia o FECHAR (reabrir é livre)", () => {
    expect(estadoBotaoCusto({ ...base, fechado: false })).toMatchObject({ visivel: true, rotulo: "Fechar", desabilitado: false, motivo: null });
    expect(estadoBotaoCusto({ ...base, fechado: true })).toMatchObject({ rotulo: "Reabrir", desabilitado: false });
    expect(estadoBotaoCusto({ ...base, fechado: false, sujo: true })).toMatchObject({ rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_SALVE_ANTES_DE_FECHAR });
    expect(estadoBotaoCusto({ ...base, fechado: true, sujo: true }).desabilitado).toBe(false);
    expect(estadoBotaoCusto({ ...base, fechado: false, ocupado: true }).desabilitado).toBe(true);
  });
  it("preço: fechar fica DESABILITADO com o custo aberto (tooltip 'feche o custo primeiro'); com o custo fechado habilita", () => {
    expect(estadoBotaoPreco({ ...base, fechado: false, custoFechado: false })).toMatchObject({ rotulo: "Fechar", desabilitado: true, motivo: MOTIVO_FECHE_O_CUSTO_PRIMEIRO });
    expect(estadoBotaoPreco({ ...base, fechado: false, custoFechado: true })).toMatchObject({ rotulo: "Fechar", desabilitado: false, motivo: null });
    expect(estadoBotaoPreco({ ...base, fechado: false, custoFechado: true, sujo: true })).toMatchObject({ desabilitado: true, motivo: MOTIVO_SALVE_ANTES_DE_FECHAR });
    expect(MOTIVO_FECHE_O_CUSTO_PRIMEIRO.toLowerCase()).toContain("feche o custo primeiro");
  });
  it("preço já fechado: Reabrir sempre habilitado (não depende do custo)", () => {
    expect(estadoBotaoPreco({ ...base, fechado: true, custoFechado: false })).toMatchObject({ rotulo: "Reabrir", desabilitado: false });
  });
});

describe("fechamento — ação → RPC", () => {
  it("nome e argumentos de cada RPC; textos de sucesso", () => {
    expect(rpcDaAcao({ tipo: "fechar_custo" }, "m1")).toEqual({ nome: "fechar_custo", args: { _modelo_id: "m1" } });
    expect(rpcDaAcao({ tipo: "reabrir_custo" }, "m1")).toEqual({ nome: "reabrir_custo", args: { _modelo_id: "m1" } });
    expect(rpcDaAcao({ tipo: "fechar_preco", canal: "atacado" }, "m1")).toEqual({ nome: "fechar_preco", args: { _modelo_id: "m1", _canal: "atacado" } });
    expect(rpcDaAcao({ tipo: "reabrir_preco", canal: "varejo" }, "m1")).toEqual({ nome: "reabrir_preco", args: { _modelo_id: "m1", _canal: "varejo" } });
    expect(textoSucessoAcao({ tipo: "fechar_custo" })).toBe("Custo fechado");
    expect(textoSucessoAcao({ tipo: "reabrir_custo" })).toMatch(/preços também/);
    expect(textoSucessoAcao({ tipo: "fechar_preco", canal: "varejo" })).toBe("Preço varejo fechado");
  });
});

describe("fechamento — tradução PT dos erros do servidor", () => {
  const casos: [string, string, keyof typeof MENSAGENS_FECHAMENTO][] = [
    ["42501", "custo_fechado", "custo_fechado"],
    ["42501", "fechamento_so_por_rpc", "fechamento_so_por_rpc"],
    ["42501", "preco_fechado", "preco_fechado"],
    ["P0001", "custo_nao_fechado", "custo_nao_fechado"],
    ["P0001", "custo_pendente", "custo_pendente"],
    ["P0001", "canal_invalido", "canal_invalido"],
    ["42501", "fechar_sem_permissao: custo", "fechar_sem_permissao_custo"],
    ["42501", "fechar_sem_permissao: preco", "fechar_sem_permissao_preco"],
    ["42501", "fechar_sem_permissao", "fechar_sem_permissao"],
  ];
  it.each(casos)("%s %s → texto PT (nunca o código cru)", (code, msg, chave) => {
    expect(mensagemFechamento(code, msg)).toBe(MENSAGENS_FECHAMENTO[chave]);
    const final = mensagemErro({ code, message: msg });
    expect(final).toBe(MENSAGENS_FECHAMENTO[chave]);
    expect(final).not.toMatch(/^[a-z_]+(:|$)/); // não é o identificador ASCII
  });
  it("custo_pendente orienta: salvar o card e tentar de novo", () => {
    const t = MENSAGENS_FECHAMENTO.custo_pendente.toLowerCase();
    expect(t).toContain("recalculado");
    expect(t).toContain("salve o card");
    expect(t).toContain("tente de novo");
  });
  it("não captura erro de outra família (mesmo prefixo parecido, código diferente)", () => {
    expect(mensagemFechamento("P0001", "custo_fechado")).toBeNull(); // custo_fechado é 42501
    expect(mensagemFechamento("42501", "custo_pendente")).toBeNull();
    expect(mensagemFechamento("42501", "custo_fechado_outra_coisa_x")).toBeNull(); // `\b` após o identificador: `_` é caractere de palavra → NÃO casa
  });
  it("modulo_desligado (portão das RPCs) segue traduzido pelo texto da Modularidade", () => {
    const t = mensagemErro({ code: "42501", message: "modulo_desligado: criacao" });
    expect(t).not.toBe("modulo_desligado: criacao");
    expect(t).toMatch(/módulo|Módulo|ligad|ativ/);
  });
});

describe("fechamento — texto aprovado de Reabrir o custo", () => {
  it("avisa que os preços fechados reabrem (neutro, não destrutivo)", () => {
    const t2 = textoReabrirCusto({ precosFechados: 2 });
    expect(t2.titulo).toBe("Reabrir o custo?");
    expect(t2.confirmar).toBe("Reabrir custo");
    expect(t2.cancelar).toBe("Cancelar");
    expect(t2.destrutivo).toBe(false);
    expect(t2.descricao).toMatch(/preços fechados \(varejo e atacado\) também serão reabertos|Os dois preços fechados/);
    expect(textoReabrirCusto({ precosFechados: 1 }).descricao).toMatch(/também será reaberto/);
    expect(textoReabrirCusto({ precosFechados: 0 }).descricao).toMatch(/Nenhum preço está fechado/);
    expect(textoReabrirCusto().descricao).toMatch(/também serão reabertos/);
  });
});

describe("fechamento — editor de permissões (admin não fura as 2 chaves novas)", () => {
  it("fechar_custo/fechar_preco entram no regime das chaves de preço (célula travada p/ quem não tem EDITAR)", () => {
    expect(ehChaveFechamento(CHAVE_FECHAR_CUSTO)).toBe(true);
    expect(ehChaveFechamento(CHAVE_FECHAR_PRECO)).toBe(true);
    expect(ehChavePreco(CHAVE_FECHAR_CUSTO)).toBe(true);
    expect(ehChavePreco(CHAVE_FECHAR_PRECO)).toBe(true);
    // Lacrado (dez/2026): a 3ª chave de fechamento tem o mesmo regime (admin não fura, delegação condicional).
    expect(ehChaveFechamento(CHAVE_FECHAR_LACRADO)).toBe(true);
    expect(ehChavePreco(CHAVE_FECHAR_LACRADO)).toBe(true);
    expect(ehChavePreco("criacao_planejamento:custos")).toBe(false);
    const tem = (...ks: string[]) => (k: string) => ks.includes(k);
    expect(precoTravadoNoEditor(CHAVE_FECHAR_CUSTO, tem())).toBe(true);
    expect(precoTravadoNoEditor(CHAVE_FECHAR_CUSTO, tem(CHAVE_FECHAR_PRECO))).toBe(true); // editar OUTRA chave não libera esta
    expect(precoTravadoNoEditor(CHAVE_FECHAR_CUSTO, tem(CHAVE_FECHAR_CUSTO))).toBe(false);
    expect(precoTravadoNoEditor(CHAVE_FECHAR_PRECO, () => true)).toBe(false); // super admin
    expect(podeFecharCusto(tem(CHAVE_FECHAR_CUSTO))).toBe(true);
    expect(podeFecharCusto(tem(CHAVE_FECHAR_PRECO))).toBe(false);
    expect(podeFecharPreco(tem(CHAVE_FECHAR_PRECO))).toBe(true);
  });
  it("o aviso da célula travada: preço mantém o texto de sempre; fechamento usa texto próprio", () => {
    expect(textoDelegacaoTravada("criacao_planejamento:preco_venda")).toContain("Só quem tem EDITAR deste preço");
    expect(textoDelegacaoTravada(CHAVE_FECHAR_CUSTO)).toContain("desta permissão");
    expect(textoDelegacaoTravada(CHAVE_FECHAR_CUSTO)).not.toContain("deste preço");
  });
  it("PermissoesModal usa o helper (nenhum texto fixo de preço sobrou nas 2 grades)", () => {
    const f = ler("src/components/admin/PermissoesModal.tsx");
    expect(f.match(/textoDelegacaoTravada\(s\.key\)/g)?.length).toBe(2);
    expect(f).toMatch(/const ehChaveSemBypassAlvo = \(key: string\) => ehChaveSemBypassDeAdmin\(key\) \|\| ehChavePreco\(key\)/);
  });
});

describe("fechamento — o Salvar omite o preço fechado (igual à trava da Integração)", () => {
  const servidor = { nome: "Vestido", preco_venda: 100, preco_atacado: 70, ncm: "6204" } as Record<string, unknown>;
  const rotuloDe = (c: string) => c;
  it("preço varejo fechado: a coluna SAI do payload; o resto segue; a base do merge adota o valor do servidor", () => {
    const enviado = { ...servidor, preco_venda: 120 }; // a pessoa digitou 120 antes de o preço ser fechado
    const trava = colunasTravadasPorFechamento({ ...soCusto, preco_varejo: { em: EM, por_nome: "Bia" } });
    const payload: Record<string, unknown> = { ...enviado };
    const res = resolverColunasTravadas({
      enviado, servidor, travaNoMomentoDoSave: trava, payloadKeys: new Set(Object.keys(payload)), touched: new Set(["preco_venda"]), rotuloDe,
    });
    omitirColunasTravadas(payload, new Set(["ncm"])); // trava da Integração (1ª passada)
    omitirColunasTravadas(payload, trava); // fechamento (2ª passada) — o que o Salvar faz`
    expect(payload).not.toHaveProperty("preco_venda");
    expect(payload).not.toHaveProperty("ncm"); // a trava da Integração segue valendo junto
    expect(payload).toHaveProperty("nome", "Vestido");
    expect(payload).toHaveProperty("preco_atacado", 70); // atacado aberto: segue no payload
    expect(res.paraBaseDoMerge).toMatchObject({ preco_venda: 100 });
    expect(res.avisos).toEqual([{ coluna: "preco_venda", rotulo: "preco_venda" }]); // editado nesta sessão e perdido → avisa
  });
  it("preço NÃO editado nesta sessão: omite e restaura em silêncio (sem aviso)", () => {
    const trava = colunasTravadasPorFechamento(tudoFechado);
    const res = resolverColunasTravadas({
      enviado: servidor, servidor, travaNoMomentoDoSave: trava, payloadKeys: new Set(Object.keys(servidor)), touched: new Set(), rotuloDe,
    });
    expect(res.avisos).toEqual([]);
    expect(Object.keys(res.paraBaseDoMerge).sort()).toEqual(["preco_atacado", "preco_venda"]);
  });
  it("sem fechamento nem trava: o payload não muda", () => {
    const payload: Record<string, unknown> = { ...servidor };
    omitirColunasTravadas(payload, colunasTravadasPorFechamento(aberto));
    expect(payload).toEqual(servidor);
  });
  it("aviso de fechamento no meio da edição: texto próprio (não fala da Integração)", () => {
    expect(toastDescartadasPorFechamento(["preco_venda"])).toBe("O preço de venda foi fechado enquanto você editava — essa alteração não foi salva.");
    expect(toastDescartadasPorFechamento(["preco_venda", "preco_atacado"])).toMatch(/foram fechados/);
    expect(toastDescartadasPorFechamento(["preco_atacado"])).not.toMatch(/Integra/);
  });
});

describe("FechamentoBarra — selos e botões (render)", () => {
  const props = { podeFecharCusto: true, podeFecharPreco: true, sujo: false, ocupado: false };
  const q = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  it("tudo aberto: 3 selos neutros 'Aberto', Fechar custo habilitado, Fechar preço DESABILITADO (custo aberto) com tooltip", async () => {
    const v = await montar(createElement(FechamentoBarra, { ...props, estado: aberto, onAcao: vi.fn() }));
    for (const k of ["custo", "preco_varejo", "preco_atacado"]) {
      expect(q(v.container, `fechamento-${k}`)?.getAttribute("data-fechado")).toBe("nao");
      expect(q(v.container, `selo-${k}`)?.textContent).toContain("Aberto");
    }
    expect((q(v.container, "btn-custo") as HTMLButtonElement).disabled).toBe(false);
    expect(q(v.container, "btn-custo")?.textContent).toBe("Fechar custo");
    for (const k of ["preco_varejo", "preco_atacado"]) {
      const b = q(v.container, `btn-${k}`) as HTMLButtonElement;
      expect(b.disabled).toBe(true);
      expect(b.parentElement?.getAttribute("title")).toBe(MOTIVO_FECHE_O_CUSTO_PRIMEIRO);
    }
    v.unmount();
  });

  it("custo fechado: selo verde com 'fechado por … em dd/mm' no hover; botão vira Reabrir; Fechar preço habilita e dispara a RPC certa por canal", async () => {
    const onAcao = vi.fn();
    const v = await montar(createElement(FechamentoBarra, { ...props, estado: soCusto, tz: "America/Sao_Paulo", onAcao }));
    const selo = q(v.container, "selo-custo")!;
    expect(selo.textContent).toContain("Fechado");
    expect(selo.getAttribute("title")).toBe("fechado por Ana em 03/12/26");
    expect(q(v.container, "btn-custo")?.textContent).toBe("Reabrir custo");
    const btnV = q(v.container, "btn-preco_varejo") as HTMLButtonElement;
    const btnA = q(v.container, "btn-preco_atacado") as HTMLButtonElement;
    expect(btnV.disabled).toBe(false);
    await act(async () => { btnV.click(); });
    await act(async () => { btnA.click(); });
    await act(async () => { (q(v.container, "btn-custo") as HTMLButtonElement).click(); });
    expect(onAcao.mock.calls.map((c) => c[0])).toEqual([
      { tipo: "fechar_preco", canal: "varejo" },
      { tipo: "fechar_preco", canal: "atacado" },
      { tipo: "reabrir_custo" },
    ]);
    v.unmount();
  });

  it("os 3 fechados: 3 selos verdes, 3 botões Reabrir (preço reabre sem depender do custo)", async () => {
    const onAcao = vi.fn();
    const v = await montar(createElement(FechamentoBarra, { ...props, estado: tudoFechado, onAcao }));
    for (const k of ["custo", "preco_varejo", "preco_atacado"]) {
      expect(q(v.container, `fechamento-${k}`)?.getAttribute("data-fechado")).toBe("sim");
      expect(q(v.container, `btn-${k}`)?.textContent).toMatch(/^Reabrir/);
    }
    expect(q(v.container, "selo-preco_atacado")?.getAttribute("title")).toBe("fechado por Caio em 03/12/26");
    await act(async () => { (q(v.container, "btn-preco_atacado") as HTMLButtonElement).click(); });
    expect(onAcao).toHaveBeenCalledWith({ tipo: "reabrir_preco", canal: "atacado" });
    v.unmount();
  });

  it("sem a permissão: os selos aparecem, os botões NÃO (cada um pela sua chave)", async () => {
    const v = await montar(createElement(FechamentoBarra, { ...props, estado: soCusto, podeFecharCusto: false, podeFecharPreco: false, onAcao: vi.fn() }));
    expect(q(v.container, "selo-custo")?.textContent).toContain("Fechado");
    expect(q(v.container, "btn-custo")).toBeNull();
    expect(q(v.container, "btn-preco_varejo")).toBeNull();
    expect(q(v.container, "btn-preco_atacado")).toBeNull();
    v.unmount();
    const so = await montar(createElement(FechamentoBarra, { ...props, estado: soCusto, podeFecharCusto: false, podeFecharPreco: true, onAcao: vi.fn() }));
    expect(q(so.container, "btn-custo")).toBeNull();
    expect(q(so.container, "btn-preco_varejo")).not.toBeNull();
    so.unmount();
  });

  it("alteração não salva ou chamada em voo: Fechar fica desabilitado; Reabrir custo segue livre", async () => {
    const sujo = await montar(createElement(FechamentoBarra, { ...props, estado: aberto, sujo: true, onAcao: vi.fn() }));
    expect((q(sujo.container, "btn-custo") as HTMLButtonElement).disabled).toBe(true);
    expect(q(sujo.container, "btn-custo")?.parentElement?.getAttribute("title")).toBe(MOTIVO_SALVE_ANTES_DE_FECHAR);
    sujo.unmount();
    const ocupado = await montar(createElement(FechamentoBarra, { ...props, estado: soCusto, ocupado: true, onAcao: vi.fn() }));
    expect((q(ocupado.container, "btn-custo") as HTMLButtonElement).disabled).toBe(true);
    ocupado.unmount();
    const reabrir = await montar(createElement(FechamentoBarra, { ...props, estado: soCusto, sujo: true, onAcao: vi.fn() }));
    expect((q(reabrir.container, "btn-custo") as HTMLButtonElement).disabled).toBe(false);
    reabrir.unmount();
  });

  it("resumo do cabeçalho: uma bolinha por fechamento, verde só nos fechados", async () => {
    const v = await montar(createElement(FechamentoResumoSelo, { estado: { ...soCusto, preco_atacado: { em: EM, por_nome: "Caio" } } }));
    expect(q(v.container, "bolinha-custo")?.getAttribute("data-fechado")).toBe("sim");
    expect(q(v.container, "bolinha-preco_varejo")?.getAttribute("data-fechado")).toBe("nao");
    expect(q(v.container, "bolinha-preco_atacado")?.getAttribute("data-fechado")).toBe("sim");
    expect(q(v.container, "bolinha-custo")?.getAttribute("aria-label")).toBe("Custo: fechado por Ana em 03/12/26");
    v.unmount();
  });
});

describe("fechamento — âncoras de fonte da fiação (a trava não pode sumir calada)", () => {
  const detalhe = ler("src/components/planejamento/PlanejamentoDetail.tsx");
  const salvar = ler("src/components/planejamento/planejamento-detail/usePlanejamentoSave.ts");
  const ficha = ler("src/components/planejamento/planejamento-detail/ficha/useFichaTecnica.ts");

  it("PlanejamentoDetail: flags do card, barra na seção Preço, ficha travada, M.O. e BOM em ReadOnlyScope, reabrir custo confirma", () => {
    expect(detalhe).toMatch(/const fechamento = useMemo\(\(\) => fechamentoDaLinha\(modeloData/);
    expect(detalhe).toMatch(/const custoFechado = estaFechado\(fechamento\.custo\)/);
    expect(detalhe).toMatch(/<FechamentoBarra[\s\S]{0,400}onAcao=\{aoAcaoFechamento\}/);
    expect(detalhe).toMatch(/useFichaTecnica\(\{[\s\S]{0,900}custoFechado,/);
    expect(detalhe).toMatch(/<ReadOnlyScope value=\{perm\.sheetSomenteLeitura \|\| custoFechado\}>\s*<BomSecoes/);
    expect(detalhe).toMatch(/<fieldset disabled=\{custoFechado\} className="contents">\s*<fieldset disabled=\{perm\.compartilhadoBloqueado\} className="contents">\s*<MaoObraEditor/);
    expect(detalhe).toMatch(/<ReadOnlyScope value=\{perm\.sheetSomenteLeitura \|\| custoFechado\}>\s*<fieldset disabled=\{custoFechado\}/);
    // custo fechado também trava as 2 estimativas (consumo/aviamento → custo_simulado) e o envio à Explosão
    expect(detalhe).toMatch(/podeEditarCustos=\{podeEditarCustos && !custoFechado\}/);
    expect(detalhe).toMatch(/: custoFechado \? "Custo fechado — reabra o custo/);
    expect(detalhe).toMatch(/a\.tipo === "reabrir_custo"[\s\S]{0,200}pedirReabrirCusto\(\{ \.\.\.textoReabrirCusto\(/);
    expect(detalhe).toMatch(/\{dialogReabrirCusto\}/);
    // permissão: a chave nova E editar o Planejamento (o servidor exige as duas)
    expect(detalhe).toMatch(/permiteFecharCusto = isEdit && podeEditarPlanejamento && podeFecharCusto\(canEdit\)/);
    expect(detalhe).toMatch(/permiteFecharPreco = isEdit && podeEditarPlanejamento && podeFecharPreco\(canEdit\)/);
    // preço fechado: input só-leitura (tabela e revenda) e o rascunho do canal volta à base no Salvar da revenda
    expect(detalhe).toMatch(/precoVendaFechado=\{varejoFechado\}/);
    expect(detalhe).toMatch(/varejoFechado=\{varejoFechado\} atacadoFechado=\{atacadoFechado\}/);
    expect(detalhe).toMatch(/editaVarejo: podeEditarPrecoComprado && !varejoFechado, editaAtacado: editaAtacado && !atacadoFechado/);
  });
  it("usePlanejamentoSave: preço fechado entra na trava efetiva (omitida do payload) e a composição não vai com o custo fechado", () => {
    // 2ª passada do MESMO `resolverColunasTravadas` (só o que ficou travado por fechamento) + omissão da coluna de preço fechada
    expect(salvar).toMatch(/const travaFechamento: ReadonlySet<string> = colunasTravadasPorFechamento\(estadoFechamento\)/);
    expect(salvar).toMatch(/travaNoMomentoDoSave: soFechamento/);
    expect(salvar).toMatch(/omitirColunasTravadas\(payload, travaFechamento\)/);
    expect(salvar.indexOf("omitirColunasTravadas(payload, travaIntegracao)")).toBeLessThan(salvar.indexOf("omitirColunasTravadas(payload, travaFechamento)"));
    expect(salvar.indexOf("omitirColunasTravadas(payload, travaFechamento)")).toBeLessThan(salvar.indexOf("await salvarCardPlanejamento("));
    // custo fechado: a M.O. nunca vai no Salvar (a conta mora em `moGravaNoSalvar`, a mesma do aviso fixo dos obrigatórios — teste em obrigatorios-ficha.test.ts)
    expect(salvar).toMatch(/const moParaRpc = moGravaNoSalvar\(\{ custoFechado: custoFechadoNaCaptura, podeEditarMO/);
    expect(salvar).toMatch(/const travaVarejo = !!travaIntegracao\?\.has\("preco_venda"\) \|\| travaFechamento\.has\("preco_venda"\)/);
    expect(salvar).toMatch(/const travaVarejoRev = !!travaIntegracao\?\.has\("preco_venda"\) \|\| travaFechamento\.has\("preco_venda"\)/);
    expect(salvar).toMatch(/!travaFechamento\.has\("preco_atacado"\)/);
    expect(salvar).toMatch(/avisosFechamento\.map\(\(a\) => a\.coluna\)/);
    // lido do cache do card no ponto síncrono (não de uma closure velha)
    expect(salvar).toMatch(/fechamentoDaLinha\(isEdit && modeloId \? qc\.getQueryData<any>\(\["modelo", modeloId\]\) : null\)/);
  });
  it("useFichaTecnica: custo fechado = só-leitura com precedência (BOM/CAD/grade e colunas do Dev não gravam)", () => {
    expect(ficha).toMatch(/a\.custoFechado \? "custo_fechado"/);
    expect(ficha).toMatch(/MotivoSomenteLeitura = "permissao" \| "enviado" \| "custo_fechado" \| "exp_trava" \| "carregando" \| null/);
  });
});
