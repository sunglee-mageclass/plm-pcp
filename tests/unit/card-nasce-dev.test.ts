// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { act, createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { COLUNAS_NASCE_DEV, normalizarNasceDev, primeiraColunaNasceDev } from "@/lib/card-nasce-dev";
import { COLUNAS_PAGINA, montarMudancas, rotuloColuna, serializarColuna, type ConfigLojaColab } from "@/lib/config-loja-colab";
import { pickKanban } from "@/lib/kanban-auto-config";
import { campoLabel, valLegivel } from "@/lib/audit-legivel";
import { mensagemErro } from "@/lib/erro-mensagem";
import { CardNasceDesenvolvimentoCard } from "@/components/admin/CardNasceDesenvolvimentoCard";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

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

describe("card-nasce-dev — normalização e 1ª coluna por tipo", () => {
  it("normalizarNasceDev: só true explícito liga; qualquer outro valor vira false", () => {
    expect(normalizarNasceDev(true)).toBe(true);
    expect(normalizarNasceDev(false)).toBe(false);
    expect(normalizarNasceDev(undefined)).toBe(false);
    expect(normalizarNasceDev(null)).toBe(false);
    expect(normalizarNasceDev("true")).toBe(false);
    expect(normalizarNasceDev(1)).toBe(false);
  });

  it("primeiraColunaNasceDev: respeita status_kanban para PP e revenda_kanban_colunas para PA/PI, pulando Reprovado", () => {
    const cfg = {
      kanban_automatico: false,
      status_kanban: ["Reprovado", "Ficha Criada", "Compra", "Aprovado"],
      kanban_requisitos: {},
      kanban_requisitos_excecoes: {},
      revenda_kanban_colunas: ["reprovado", "compra", "aprovado"],
      revenda_kanban_requisitos: {},
    };
    expect(primeiraColunaNasceDev("interno", cfg)).toEqual({ key: "ficha_criada", label: "Ficha Criada" });
    expect(primeiraColunaNasceDev("revenda", cfg)).toEqual({ key: "compra", label: "Compra" });
    expect(primeiraColunaNasceDev("importado", cfg)).toEqual({ key: "compra", label: "Compra" });
  });

  it("primeiraColunaNasceDev: quando revenda_kanban_colunas está vazio, PA/PI usa a 1ª coluna do quadro geral", () => {
    const cfg = {
      kanban_automatico: false,
      status_kanban: ["Desenho Técnico", "Aprovado"],
      kanban_requisitos: {},
      kanban_requisitos_excecoes: {},
      revenda_kanban_colunas: [],
      revenda_kanban_requisitos: {},
    };
    expect(primeiraColunaNasceDev("revenda", cfg)).toEqual({ key: "desenho_tecnico", label: "Desenho Técnico" });
    expect(primeiraColunaNasceDev("importado", cfg)).toEqual({ key: "desenho_tecnico", label: "Desenho Técnico" });
  });
});

describe("config-loja-colab, Auditoria e erros — nasce_dev_pp / nasce_dev_pa / nasce_dev_pi", () => {
  it("as 3 chaves estão em COLUNAS_PAGINA, serializam como booleano e só enviam a chave alterada", () => {
    for (const k of COLUNAS_NASCE_DEV) {
      expect(COLUNAS_PAGINA).toContain(k);
      expect(serializarColuna(k, undefined)).toBe(false);
      expect(serializarColuna(k, true)).toBe(true);
      expect(rotuloColuna(k)).toContain("Nascer no Desenvolvimento");
    }
    const baseUi = cfgMinima();
    const cfg = cfgMinima({ nasce_dev_pa: true });
    const res = montarMudancas({
      cfg,
      baseUi,
      baseRaw: { nasce_dev_pa: false },
      kanbanBaseCfg: pickKanban(baseUi),
    });
    expect(res.mudancas).toEqual({ nasce_dev_pa: true });
    expect(res.base).toEqual({ nasce_dev_pa: false });
  });

  it("Auditoria exibe rótulo amigável e Sim/Não; erro P0001 é traduzido", () => {
    expect(campoLabel("nasce_dev_pp")).toBe("Nascer no Desenvolvimento — PP (Produção Própria)");
    expect(campoLabel("nasce_dev_pa")).toBe("Nascer no Desenvolvimento — PA (Produto Acabado)");
    expect(campoLabel("nasce_dev_pi")).toBe("Nascer no Desenvolvimento — PI (Produto Importado)");
    expect(valLegivel("nasce_dev_pp", true, {})).toBe("Sim");
    expect(valLegivel("nasce_dev_pp", false, {})).toBe("Não");
    expect(mensagemErro({ code: "P0001", message: "nasce_dev_config_invalida: nasce_dev_pp" }, "Erro")).toContain(
      "Configuração inválida para nascer no Desenvolvimento",
    );
  });
});

describe("CardNasceDesenvolvimentoCard — render por módulos e interação", () => {
  it("mostra só PP quando PA e PI estão desligados; mostra PA e PI independentemente conforme os módulos", () => {
    const onChange = vi.fn();
    const div = document.createElement("div");
    document.body.appendChild(div);
    const root = createRoot(div);
    try {
      act(() => {
        root.render(
          h(CardNasceDesenvolvimentoCard, {
            pp: false,
            pa: false,
            pi: true,
            mostrarPa: false,
            mostrarPi: true,
            colunaPp: "Ficha Criada",
            colunaComprado: "Compra",
            onChange,
          }),
        );
      });
      expect(div.querySelector('[data-testid="linha-nasce_dev_pp"]')).not.toBeNull();
      expect(div.querySelector('[data-testid="linha-nasce_dev_pa"]')).toBeNull();
      expect(div.querySelector('[data-testid="linha-nasce_dev_pi"]')).not.toBeNull();
      expect(div.textContent).toContain('Ligado — nasce em "Compra"');

      const swPp = div.querySelector("#switch-nasce_dev_pp") as HTMLButtonElement;
      act(() => swPp.click());
      expect(onChange).toHaveBeenCalledWith("nasce_dev_pp", true);

      act(() => {
        root.render(
          h(CardNasceDesenvolvimentoCard, {
            pp: true,
            pa: false,
            pi: false,
            mostrarPa: true,
            mostrarPi: false,
            colunaPp: "Ficha Criada",
            colunaComprado: "Compra",
            disabled: true,
            onChange,
          }),
        );
      });
      expect(div.querySelector('[data-testid="linha-nasce_dev_pa"]')).not.toBeNull();
      expect(div.querySelector('[data-testid="linha-nasce_dev_pi"]')).toBeNull();
      expect((div.querySelector("#switch-nasce_dev_pp") as HTMLButtonElement).disabled).toBe(true);
    } finally {
      act(() => root.unmount());
      div.remove();
    }
  });
});
