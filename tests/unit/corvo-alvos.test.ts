/**
 * corvo T1 — `alvoDaCondicao` (src/lib/corvo/alvos.ts): para onde o corvo leva o usuário em cada condição do catálogo
 * (campo/seção do Sheet, botão do rodapé, outra tela ou só texto). A tabela mora em `ALVO_DA_CONDICAO`; aqui o anti-drift
 * contra o catálogo (`CONDICAO_KEYS`) e contra os 2 mapas condição→seção do Sheet (`CONDICOES_SECAO_SHEET` ∪ `CONDICOES_SECAO_BOM`).
 */
import { describe, expect, it } from "vitest";
import { CONDICAO_KEYS } from "@/lib/kanban-condicoes";
import { CONDICOES_SECAO_SHEET } from "@/components/planejamento/planejamento-detail/ficha/selos-secoes";
import { CONDICOES_SECAO_BOM } from "@/components/planejamento/planejamento-detail/ficha/selos-bom";
import { ALVO_DA_CONDICAO, alvoDaCondicao } from "@/lib/corvo/alvos";

describe("alvoDaCondicao — anti-drift com o catálogo e com os selos de seção", () => {
  it("toda condição do catálogo tem alvo (condição nova sem alvo quebra aqui)", () => {
    for (const k of CONDICAO_KEYS) expect(ALVO_DA_CONDICAO[k], k).toBeDefined();
  });

  it("e toda chave do mapa de alvos existe no catálogo (alvo órfão de condição removida quebra aqui)", () => {
    const catalogo = new Set(CONDICAO_KEYS);
    for (const k of Object.keys(ALVO_DA_CONDICAO)) expect(catalogo.has(k), k).toBe(true);
    expect(Object.keys(ALVO_DA_CONDICAO).length).toBe(CONDICAO_KEYS.length);
  });

  it("alvo com seção = inverso de CONDICOES_SECAO_SHEET ∪ CONDICOES_SECAO_BOM", () => {
    const pares: [string, readonly string[]][] = [
      ...Object.entries(CONDICOES_SECAO_SHEET).map(([s, ks]) => [s, ks ?? []] as [string, readonly string[]]),
      ...Object.entries(CONDICOES_SECAO_BOM).map(([s, ks]) => [s, ks] as [string, readonly string[]]),
    ];
    let conferidas = 0;
    for (const [secao, chaves] of pares) {
      for (const k of chaves) {
        const a = alvoDaCondicao(k);
        expect(a.tipo === "campo" || a.tipo === "secao" || a.tipo === "botao", `${k} tem alvo no Sheet`).toBe(true);
        expect((a as { secao: string | null }).secao, k).toBe(secao);
        conferidas++;
      }
    }
    // 37 condições − 11 sem seção nos mapas (T0) = 26 com seção
    expect(conferidas).toBe(26);
  });

  it("cada condição aparece em NO MÁXIMO uma seção dos 2 mapas (o inverso é função)", () => {
    const vistas = new Map<string, string>();
    for (const [s, ks] of [...Object.entries(CONDICOES_SECAO_SHEET), ...Object.entries(CONDICOES_SECAO_BOM)]) {
      for (const k of ks ?? []) {
        expect(vistas.has(k), `${k} em ${vistas.get(k)} e em ${s}`).toBe(false);
        vistas.set(k, s);
      }
    }
  });

  it("sem seção no Sheet → outra_tela (com rota por modeloId) | botao | texto; desconhecida → texto", () => {
    expect(alvoDaCondicao("cq_liberado")).toMatchObject({ tipo: "outra_tela", tela: "Expedição" });
    expect((alvoDaCondicao("cq_liberado") as any).rota("m1")).toBe("/expedicao/cq/m1");
    expect(alvoDaCondicao("enviado_cad")).toEqual({ tipo: "botao", secao: null, alvo: "enviar_explosao" });
    expect(alvoDaCondicao("ordem_criacao_enviada")).toEqual({ tipo: "botao", secao: null, alvo: "enviar_ordem" });
    expect(alvoDaCondicao("grade_preenchida", { comprado: true }).tipo).toBe("secao");
    expect((alvoDaCondicao("grade_preenchida", { comprado: true }) as any).secao).toBe("grade_revenda");
    expect(alvoDaCondicao("zzz")).toEqual({ tipo: "texto" });
  });

  it("rotas das outras telas: Explosão (só a lista, D8), Serviços, Expedição e Direcionamento", () => {
    const rota = (k: string, id = "m1") => {
      const a = alvoDaCondicao(k);
      expect(a.tipo, k).toBe("outra_tela");
      return (a as { rota: (m: string) => string }).rota(id);
    };
    expect(rota("enviado_para_pcp")).toBe("/entrada-saida/explosao");
    expect(rota("separar_enviar_preenchido", "outro")).toBe("/entrada-saida/explosao");
    expect(rota("servico_finalizado")).toBe("/pcp/servicos/m1");
    expect(rota("grade_cortada_lancada")).toBe("/pcp/servicos/m1");
    for (const k of ["cq_confirmado", "cq_pos_confirmado", "cq_liberado"]) expect(rota(k)).toBe("/expedicao/cq/m1");
    expect(rota("direcionamento_feito")).toBe("/expedicao/direcionamento/m1");
    expect((alvoDaCondicao("servico_finalizado") as any).tela).toBe("Serviços");
    expect((alvoDaCondicao("enviado_para_pcp") as any).tela).toBe("Explosão");
    expect((alvoDaCondicao("direcionamento_feito") as any).tela).toBe("Direcionamento");
  });

  it("o `alvo` de campo/seção/botão é a própria chave da condição (valor do data-corvo-alvo), salvo os 2 botões do rodapé", () => {
    for (const k of CONDICAO_KEYS) {
      const a = alvoDaCondicao(k);
      if (a.tipo !== "campo" && a.tipo !== "secao" && a.tipo !== "botao") continue;
      if (k === "enviado_cad") expect(a.alvo).toBe("enviar_explosao");
      else if (k === "ordem_criacao_enviada") expect(a.alvo).toBe("enviar_ordem");
      else expect(a.alvo, k).toBe(k);
    }
  });

  it("`comprado` só troca a seção da grade do interno (grade → grade_revenda); nenhuma outra condição muda", () => {
    for (const k of CONDICAO_KEYS) {
      const interno = alvoDaCondicao(k);
      const comprado = alvoDaCondicao(k, { comprado: true });
      if (k === "grade_preenchida" || k === "grade_todas_variantes") {
        expect((interno as any).secao, k).toBe("grade");
        expect((comprado as any).secao, k).toBe("grade_revenda");
        expect((comprado as any).alvo, k).toBe((interno as any).alvo);
      } else {
        // outra_tela tem `rota` (função): compara só o que é dado
        expect(JSON.stringify(comprado), k).toBe(JSON.stringify(interno));
      }
    }
    // `grade_cortada_lancada` começa com "grade_" mas é do PCP › Serviços: NÃO vira grade_revenda
    expect(alvoDaCondicao("grade_cortada_lancada", { comprado: true }).tipo).toBe("outra_tela");
    expect(alvoDaCondicao("grade_preenchida", { comprado: false })).toEqual(alvoDaCondicao("grade_preenchida"));
  });

  it("os botões e campos conhecidos do T0 (amostra por tipo)", () => {
    expect(alvoDaCondicao("categoria_definida")).toEqual({ tipo: "campo", secao: "info", alvo: "categoria_definida" });
    expect(alvoDaCondicao("preco_venda_preenchido")).toEqual({ tipo: "campo", secao: "preco", alvo: "preco_venda_preenchido" });
    expect(alvoDaCondicao("tecido_planejado")).toEqual({ tipo: "secao", secao: "tecidos", alvo: "tecido_planejado" });
    expect(alvoDaCondicao("peca_teste_aprovada")).toEqual({ tipo: "secao", secao: "peca_teste", alvo: "peca_teste_aprovada" });
    expect(alvoDaCondicao("servico_aprovado")).toEqual({ tipo: "botao", secao: "preco", alvo: "servico_aprovado" });
    expect(alvoDaCondicao("lancado")).toEqual({ tipo: "botao", secao: "lancamento", alvo: "lancado" });
    expect(alvoDaCondicao("modelista_definido")).toEqual({ tipo: "campo", secao: "modelista", alvo: "modelista_definido" });
    expect(alvoDaCondicao("cad_preenchido")).toEqual({ tipo: "secao", secao: "cad", alvo: "cad_preenchido" });
  });
});
