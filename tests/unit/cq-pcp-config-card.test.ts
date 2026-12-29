// @vitest-environment happy-dom
// Deploy F (Tarefa 11): card "CQ do PCP" na Config da Loja — os 4 interruptores (PP, PA, PI, Acessórios).
// Cobre: as 4 colunas na lista da página (35 → 39), o padrão de fábrica (pp/pa/pi ligados, Acessórios desligado), a normalização da leitura crua,
// o rótulo, o envio SÓ da chave alterada (compare-and-set por coluna), o card (visibilidade por módulo, texto, âncora do bloco colaborativo)
// e a ligação na página (fonte: anel de conflito, resumo do banner, gate do módulo Produção).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import {
  COLUNAS_CQ_PCP,
  COLUNAS_PAGINA,
  CQ_PCP_PADRAO,
  montarMudancas,
  normalizarCqPcp,
  rotuloColuna,
  serializarColuna,
  type ConfigLojaColab,
} from "@/lib/config-loja-colab";
import { pickKanban } from "@/lib/kanban-auto-config";
import { CqPcpConfigCard } from "@/components/admin/CqPcpConfigCard";
import type { CqPcpConfig } from "@/lib/cq-pcp";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const QUATRO = ["cq_pcp_pp", "cq_pcp_pa", "cq_pcp_pi", "cq_pcp_acessorios"] as const;
const DE_FABRICA: CqPcpConfig = { cq_pcp_pp: true, cq_pcp_pa: true, cq_pcp_pi: true, cq_pcp_acessorios: false };

function cfgMinima(extra: Partial<ConfigLojaColab> = {}): ConfigLojaColab {
  return {
    timezone: "America/Sao_Paulo",
    modo_baixa_estoque: "por_oc",
    modo_oc_rolo: "ambos",
    explosao_envio_status: "",
    ref_exibir_status: "",
    markup_analise_faixa: false,
    leadtime: null,
    pcp_etapas: [],
    revenda_campos: {},
    ref_config: null,
    keywords: "",
    status_kanban: ["Ficha Criada", "Em Modelagem", "Aprovado"],
    kanban_requisitos: {},
    kanban_requisitos_excecoes: {},
    revenda_kanban_colunas: [],
    revenda_kanban_requisitos: {},
    insumos_padrao: [],
    aprovar_custo_auto_por_versao: "nenhum",
    plan_tecido_oc_bloqueia_lancado: true,
    markup_modo: "simples",
    explosao_requisitos: [],
    ...extra,
  };
}

/** Desenha o card, devolve o contêiner e um `fim()` que desmonta e limpa o corpo (um teste não vaza para o outro). */
function desenhar(props: Partial<Parameters<typeof CqPcpConfigCard>[0]> = {}) {
  const onChange = vi.fn();
  const div = document.createElement("div");
  document.body.appendChild(div);
  const root = createRoot(div);
  const render = (p: Partial<Parameters<typeof CqPcpConfigCard>[0]> = {}) =>
    act(() => {
      root.render(
        h(CqPcpConfigCard, {
          valor: DE_FABRICA,
          onChange,
          modulos: { produto_acabado: true, produto_importado: true },
          ...props,
          ...p,
        }),
      );
    });
  render();
  return {
    div,
    onChange,
    render,
    fim: () => {
      act(() => root.unmount());
      div.remove();
      document.body.replaceChildren();
    },
  };
}

describe("CQ do PCP — as 4 colunas da página", () => {
  it("colunas: COLUNAS_PAGINA tem 39 e inclui as 4 cq_pcp_*", () => {
    expect(COLUNAS_PAGINA).toHaveLength(39);
    for (const k of QUATRO) expect(COLUNAS_PAGINA).toContain(k);
    expect([...COLUNAS_CQ_PCP]).toEqual([...QUATRO]);
  });

  it("padrao: estado inicial pp/pa/pi true e acessorios false", () => {
    expect({ ...CQ_PCP_PADRAO }).toEqual(DE_FABRICA);
    // Coluna ausente (loja sem linha de config, ou banco ainda sem a coluna) = o padrão da coluna, nunca "tudo desligado".
    for (const k of QUATRO) expect(serializarColuna(k, undefined)).toBe(DE_FABRICA[k]);
  });

  it("normaliza: valor não booleano vindo da leitura crua vira o padrão da coluna", () => {
    for (const k of ["cq_pcp_pp", "cq_pcp_pa", "cq_pcp_pi"] as const) {
      for (const ruim of [undefined, null, "false", "true", 0, 1, {}, []]) expect(normalizarCqPcp(k, ruim), `${k} ${String(ruim)}`).toBe(true);
      expect(normalizarCqPcp(k, false)).toBe(false);
      expect(normalizarCqPcp(k, true)).toBe(true);
    }
    for (const ruim of [undefined, null, "true", "false", 0, 1, {}, []]) expect(normalizarCqPcp("cq_pcp_acessorios", ruim), String(ruim)).toBe(false);
    expect(normalizarCqPcp("cq_pcp_acessorios", true)).toBe(true);
    expect(normalizarCqPcp("cq_pcp_acessorios", false)).toBe(false);
    for (const k of QUATRO) {
      expect(serializarColuna(k, "false")).toBe(DE_FABRICA[k]);
      expect(serializarColuna(k, !DE_FABRICA[k])).toBe(!DE_FABRICA[k]);
    }
  });

  it("rotulo: o banner de conflito e as mensagens dizem o nome legível de cada interruptor", () => {
    expect(rotuloColuna("cq_pcp_pp")).toBe("CQ do PCP — PP (Produção Própria)");
    expect(rotuloColuna("cq_pcp_pa")).toBe("CQ do PCP — PA (Produto Acabado)");
    expect(rotuloColuna("cq_pcp_pi")).toBe("CQ do PCP — PI (Produto Importado)");
    expect(rotuloColuna("cq_pcp_acessorios")).toBe("CQ do PCP — Acessórios");
  });

  it("salvar: só a chave alterada vai no payload, com a base CRUA do servidor (compare-and-set por coluna)", () => {
    const baseUi = cfgMinima({ ...DE_FABRICA });
    const cfg = cfgMinima({ ...DE_FABRICA, cq_pcp_acessorios: true });
    const res = montarMudancas({ cfg, baseUi, baseRaw: { cq_pcp_acessorios: false, cq_pcp_pp: true }, kanbanBaseCfg: pickKanban(baseUi) });
    expect(res.mudancas).toEqual({ cq_pcp_acessorios: true });
    expect(res.base).toEqual({ cq_pcp_acessorios: false });
  });

  it("salvar: loja sem as chaves no rascunho (undefined) = padrão de fábrica; nada a salvar", () => {
    const res = montarMudancas({ cfg: cfgMinima(), baseUi: cfgMinima({ ...DE_FABRICA }), baseRaw: {}, kanbanBaseCfg: pickKanban(cfgMinima()) });
    expect(res.mudancas).toEqual({});
    // E desligar um tipo que veio ligado de fábrica é mudança de verdade.
    const desliga = montarMudancas({
      cfg: cfgMinima({ ...DE_FABRICA, cq_pcp_pi: false }),
      baseUi: cfgMinima({ ...DE_FABRICA }),
      baseRaw: { cq_pcp_pi: true },
      kanbanBaseCfg: pickKanban(cfgMinima()),
    });
    expect(desliga.mudancas).toEqual({ cq_pcp_pi: false });
    expect(desliga.base).toEqual({ cq_pcp_pi: true });
  });
});

describe("CqPcpConfigCard — visibilidade, texto, âncora e interação", () => {
  it("visibilidade: PA só com modules.produto_acabado; PI só com produto_importado; PP e Acessórios sempre", () => {
    const t = desenhar({ modulos: { produto_acabado: false, produto_importado: false } });
    try {
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pp"]')).not.toBeNull();
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pa"]')).toBeNull();
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pi"]')).toBeNull();
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_acessorios"]')).not.toBeNull();

      t.render({ modulos: { produto_acabado: true, produto_importado: false } });
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pa"]')).not.toBeNull();
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pi"]')).toBeNull();

      t.render({ modulos: { produto_acabado: false, produto_importado: true } });
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pa"]')).toBeNull();
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pi"]')).not.toBeNull();

      t.render({ modulos: { produto_acabado: true, produto_importado: true } });
      expect(t.div.querySelectorAll('[data-testid^="linha-cq_pcp_"]')).toHaveLength(4);
    } finally {
      t.fim();
    }
  });

  it("texto: o card diz que desligar só tira da lista e não apaga medida", () => {
    const t = desenhar();
    try {
      const texto = t.div.textContent ?? "";
      expect(texto).toContain("CQ do PCP");
      expect(texto).toContain("Desligar só tira os produtos da lista");
      expect(texto).toContain("não apaga as medidas já gravadas");
    } finally {
      t.fim();
    }
  });

  it("acessorios: a regra (Acessórios E o tipo do produto ligados) fica no \"i\" da linha Acessórios, só nela", () => {
    const t = desenhar();
    try {
      const dicas = t.div.querySelectorAll('[aria-label="Sobre Acessórios no CQ do PCP"]');
      expect(dicas).toHaveLength(1);
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_acessorios"]')!.contains(dicas[0])).toBe(true);
      act(() => (dicas[0] as HTMLElement).click());
      const aberto = document.body.textContent ?? "";
      expect(aberto).toContain("Acessórios");
      expect(aberto).toMatch(/interruptor de Acessórios E o do tipo do produto \(PP, PA ou PI\)/);
    } finally {
      t.fim();
    }
  });

  it("ancora: o card tem data-colab-path='cfg:cq_pcp' (um só)", () => {
    const t = desenhar();
    try {
      expect(t.div.querySelectorAll('[data-colab-path="cfg:cq_pcp"]')).toHaveLength(1);
      expect(t.div.querySelectorAll("[data-colab-path]")).toHaveLength(1);
    } finally {
      t.fim();
    }
  });

  it("estado: cada linha mostra ligado/desligado e o interruptor reflete o valor", () => {
    const t = desenhar({ valor: { cq_pcp_pp: true, cq_pcp_pa: false, cq_pcp_pi: true, cq_pcp_acessorios: true } });
    try {
      const sw = (k: string) => t.div.querySelector(`#switch-${k}`) as HTMLButtonElement;
      expect(sw("cq_pcp_pp").getAttribute("aria-checked")).toBe("true");
      expect(sw("cq_pcp_pa").getAttribute("aria-checked")).toBe("false");
      expect(sw("cq_pcp_acessorios").getAttribute("aria-checked")).toBe("true");
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pa"]')!.textContent).toContain("Desligado");
      expect(t.div.querySelector('[data-testid="linha-cq_pcp_pp"]')!.textContent).toContain("Ligado");
    } finally {
      t.fim();
    }
  });

  it("interacao: clicar chama onChange(chave, novo valor); disabled trava os 4", () => {
    const t = desenhar();
    try {
      act(() => (t.div.querySelector("#switch-cq_pcp_acessorios") as HTMLButtonElement).click());
      expect(t.onChange).toHaveBeenLastCalledWith("cq_pcp_acessorios", true);
      act(() => (t.div.querySelector("#switch-cq_pcp_pp") as HTMLButtonElement).click());
      expect(t.onChange).toHaveBeenLastCalledWith("cq_pcp_pp", false);

      t.render({ disabled: true });
      for (const k of QUATRO) expect((t.div.querySelector(`#switch-${k}`) as HTMLButtonElement).disabled, k).toBe(true);
    } finally {
      t.fim();
    }
  });
});

// Ligação na página (fonte, como config-loja-save-fonte.test.ts: `DEFAULTS`/`BLOCO_DA_COLUNA` não são exportados de configuracoes.tsx).
describe("Config da Loja — o card do CQ do PCP está ligado na página (fonte)", () => {
  const src = readFileSync(join(process.cwd(), "src/routes/_authenticated/admin/configuracoes.tsx"), "utf8");
  const corpo = (nome: string) => {
    const i = src.indexOf(`const ${nome}: Record<string, string> = {`);
    expect(i).toBeGreaterThan(0);
    return src.slice(i, src.indexOf("\n};", i));
  };

  it("BLOCO_DA_COLUNA leva as 4 colunas ao bloco cfg:cq_pcp (sem isso o anel de conflito some calado)", () => {
    const m = corpo("BLOCO_DA_COLUNA");
    for (const k of QUATRO) expect(m).toContain(`${k}: "cfg:cq_pcp"`);
  });

  it("DEFAULTS e a leitura crua usam o padrão e o normalizador da coluna (não `=== true`)", () => {
    for (const k of QUATRO) {
      expect(src).toContain(`${k}: CQ_PCP_PADRAO.${k}`);
      expect(src).toContain(`${k}: normalizarCqPcp("${k}", (r as any).${k})`);
    }
  });

  it("o banner de conflito resume as 4 como ligado/desligado", () => {
    expect(src).toMatch(/COLUNAS_CQ_PCP\.includes\(p as[^)]*\)\) return v === true \? "ligado" : "desligado"/);
  });

  it("o card só aparece com o módulo Produção (e fora do modo só-estoque), travado até a página hidratar e gravando por setCfg funcional", () => {
    const i = src.indexOf("<CqPcpConfigCard");
    expect(i).toBeGreaterThan(0);
    const antes = src.slice(Math.max(0, i - 400), i);
    expect(antes).toMatch(/!isStockOnly && !!modules\.producao/);
    const bloco = src.slice(i, src.indexOf("/>", i));
    expect(bloco).toContain("disabled={!hydrated}");
    expect(bloco).toMatch(/setCfg\(\(c\) => \(\{ \.\.\.c, \[k\]: v \}\)\)/);
    expect(bloco).toContain("produto_acabado");
    expect(bloco).toContain("produto_importado");
  });
});
