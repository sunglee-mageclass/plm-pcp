/**
 * corvo T1 — `alvoDaCondicao` (src/lib/corvo/alvos.ts): para onde o corvo leva o usuário em cada condição do catálogo
 * (campo/seção do Sheet, botão do rodapé, outra tela ou só texto). A tabela mora em `ALVO_DA_CONDICAO`; aqui o anti-drift
 * contra o catálogo (`CONDICAO_KEYS`) e contra os 2 mapas condição→seção do Sheet (`CONDICOES_SECAO_SHEET` ∪ `CONDICOES_SECAO_BOM`).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CONDICAO_KEYS } from "@/lib/kanban-condicoes";
import { CONDICOES_SECAO_SHEET } from "@/components/planejamento/planejamento-detail/ficha/selos-secoes";
import { CONDICOES_SECAO_BOM } from "@/components/planejamento/planejamento-detail/ficha/selos-bom";
import { ALVO_DA_CONDICAO, alvoDaCondicao } from "@/lib/corvo/alvos";

/** Os 4 campos da Integração (999600): estão no mapa de alvos mas NÃO são condição do catálogo do kanban. */
const OBRIG4 = ["ref_sku_definidos", "preco_custo_calculado", "cor_base_definida", "cor_apelido_definida"];

/**
 * Tabela ESPERADA, copiada à mão da seção (c) do `t0-baseline.md` (37/37 chaves; NÃO derivada de `ALVO_DA_CONDICAO`): cada linha =
 * [tipo, secao, alvo] (`campo`/`secao`/`botao`) ou [`outra_tela`, tela, rota para o modelo "m1"].
 * O `tipo` importa: a T4 só põe `data-corvo-alvo` nos `campo`; num `secao` o corvo voa para o cabeçalho da seção em vez de ao campo.
 */
const ESPERADO_T0: Record<string, [string, string | null, string]> = {
  categoria_definida: ["campo", "info", "categoria_definida"],
  subcategoria1_definida: ["campo", "info", "subcategoria1_definida"],
  subcategoria2_definida: ["campo", "info", "subcategoria2_definida"],
  estilista_definido: ["campo", "info", "estilista_definido"],
  linha_definida: ["campo", "info", "linha_definida"],
  colecao_preenchida: ["campo", "info", "colecao_preenchida"],
  subcolecao_preenchida: ["campo", "info", "subcolecao_preenchida"],
  lancamento_semana_preenchido: ["campo", "info", "lancamento_semana_preenchido"],
  mes_definido: ["campo", "info", "mes_definido"],
  ano_definido: ["campo", "info", "ano_definido"],
  ncm_preenchido: ["campo", "info", "ncm_preenchido"],
  titulo_pagina_preenchido: ["campo", "info", "titulo_pagina_preenchido"],
  keywords_preenchidas: ["campo", "info", "keywords_preenchidas"],
  descricao_produto_preenchida: ["campo", "info", "descricao_produto_preenchida"],
  peso_preenchido: ["campo", "info", "peso_preenchido"],
  dimensoes_preenchidas: ["campo", "info", "dimensoes_preenchidas"],
  lacrado_fechado: ["botao", "info", "lacrado_fechado"],
  fornecedor_definido: ["texto", null, ""],
  ref_preenchida: ["campo", "codigos", "ref_preenchida"],
  skus_gerados: ["secao", "codigos", "skus_gerados"],
  tecido_planejado: ["secao", "tecidos", "tecido_planejado"],
  ordem_criacao_enviada: ["botao", null, "enviar_ordem"],
  preco_venda_preenchido: ["campo", "preco", "preco_venda_preenchido"],
  preco_atacado_preenchido: ["campo", "preco", "preco_atacado_preenchido"],
  preco_anterior_preenchido: ["campo", "preco", "preco_anterior_preenchido"],
  custo_fechado: ["botao", "preco", "custo_fechado"],
  preco_varejo_fechado: ["botao", "preco", "preco_varejo_fechado"],
  preco_atacado_fechado: ["botao", "preco", "preco_atacado_fechado"],
  data_lancamento_preenchida: ["campo", "lancamento", "data_lancamento_preenchida"],
  data_lancamento_real_preenchida: ["campo", "lancamento", "data_lancamento_real_preenchida"],
  lancado: ["botao", "lancamento", "lancado"],
  servico_aprovado: ["botao", "preco", "servico_aprovado"],
  servico_mo_decidido: ["botao", "preco", "servico_mo_decidido"],
  servico_mo_preenchido: ["campo", "preco", "servico_mo_preenchido"],
  peca_teste_aprovada: ["secao", "peca_teste", "peca_teste_aprovada"],
  modelista_definido: ["campo", "modelista", "modelista_definido"],
  molde_preenchido: ["campo", "modelista", "molde_preenchido"],
  piloteiro_definido: ["campo", "desenvolvimento", "piloteiro_definido"],
  data_desenho_tecnico: ["campo", "desenvolvimento", "data_desenho_tecnico"],
  data_aprovacao: ["campo", "desenvolvimento", "data_aprovacao"],
  grade_preenchida: ["secao", "grade", "grade_preenchida"],
  grade_todas_variantes: ["secao", "grade", "grade_todas_variantes"],
  tecido_com_variante: ["secao", "tecidos", "tecido_com_variante"],
  aviamento_definido: ["secao", "aviamentos", "aviamento_definido"],
  insumo_definido: ["secao", "insumos", "insumo_definido"],
  anexo_croqui: ["campo", "anexos", "anexo_croqui"],
  desenho_tecnico_anexado: ["campo", "anexos", "desenho_tecnico_anexado"],
  anexo_modelo: ["campo", "anexos", "anexo_modelo"],
  fotos_referencia_anexadas: ["campo", "anexos", "fotos_referencia_anexadas"],
  ficha_medida_anexada: ["campo", "anexos", "ficha_medida_anexada"],
  shooting_feito: ["campo", "anexos", "shooting_feito"],
  cad_preenchido: ["secao", "cad", "cad_preenchido"],
  enviado_cad: ["botao", null, "enviar_explosao"],
  ajustes_prova_resolvidos: ["secao", "prova", "ajustes_prova_resolvidos"],
  enviado_para_pcp: ["outra_tela", "Explosão", "/entrada-saida/explosao"],
  separar_enviar_preenchido: ["outra_tela", "Explosão", "/entrada-saida/explosao"],
  servico_finalizado: ["outra_tela", "Serviços", "/pcp/servicos/m1"],
  grade_cortada_lancada: ["outra_tela", "Serviços", "/pcp/servicos/m1"],
  cq_confirmado: ["outra_tela", "Expedição", "/expedicao/cq/m1"],
  cq_pos_confirmado: ["outra_tela", "Expedição", "/expedicao/cq/m1"],
  cq_liberado: ["outra_tela", "Expedição", "/expedicao/cq/m1"],
  direcionamento_feito: ["outra_tela", "Direcionamento", "/expedicao/direcionamento/m1"],
};

describe("alvoDaCondicao — anti-drift com o catálogo e com os selos de seção", () => {
  it("toda condição do catálogo tem alvo (condição nova sem alvo quebra aqui)", () => {
    for (const k of CONDICAO_KEYS) expect(ALVO_DA_CONDICAO[k], k).toBeDefined();
  });

  it("e toda chave do mapa de alvos existe no catálogo (alvo órfão de condição removida quebra aqui)", () => {
    // o catálogo do kanban + os 4 campos da Integração (999600, Task 16; o mapa deles vive junto: `ALVO_DOS_OBRIG_DA_INTEGRACAO` deixou de existir)
    const catalogo = new Set([...CONDICAO_KEYS, ...OBRIG4]);
    for (const k of Object.keys(ALVO_DA_CONDICAO)) expect(catalogo.has(k), k).toBe(true);
    expect(Object.keys(ALVO_DA_CONDICAO).length).toBe(CONDICAO_KEYS.length + OBRIG4.length);
  });

  it("os 4 campos da Integração: REF / SKU leva ao campo da REF (data-corvo-alvo=ref, seção Códigos), Preço de custo à seção Preço e Custos, as cores só dizem o texto", () => {
    expect(alvoDaCondicao("ref_sku_definidos")).toEqual({ tipo: "campo", secao: "codigos", alvo: "ref" });
    expect(alvoDaCondicao("ref_sku_definidos", { comprado: true })).toEqual({ tipo: "campo", secao: "codigos", alvo: "ref" });
    expect(alvoDaCondicao("preco_custo_calculado")).toEqual({ tipo: "secao", secao: "preco", alvo: "preco_custo_calculado" });
    expect(alvoDaCondicao("cor_base_definida")).toEqual({ tipo: "texto" });
    expect(alvoDaCondicao("cor_apelido_definida")).toEqual({ tipo: "texto" });
    // o campo da REF existe no Sheet
    expect(readFileSync("src/components/planejamento/planejamento-detail/codigos/CodigosSecao.tsx", "utf-8")).toContain('data-corvo-alvo="ref"');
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
    // 62 condições − 12 sem seção nos mapas = 50 com seção (pós-F: + `ajustes_prova_resolvidos` na seção `prova`)
    expect(conferidas).toBe(50);
  });

  it("Ajustes resolvidos leva à seção prova, sem marca de campo", () => {
    // pós-F: o requisito mora na seção "Ajustes na Prova"; o voo cai na seção (não há campo marcável: o fio de comentários é uma lista).
    expect(alvoDaCondicao("ajustes_prova_resolvidos")).toEqual({ tipo: "secao", secao: "prova", alvo: "ajustes_prova_resolvidos" });
    expect(CONDICOES_SECAO_SHEET.prova).toEqual(["ajustes_prova_resolvidos"]);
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

  it("tipo/seção/alvo/rota EXATOS de cada uma das 37 condições = a tabela do t0 (trocar campo↔secao↔botao em qualquer uma falha)", () => {
    expect(Object.keys(ESPERADO_T0).sort()).toEqual([...CONDICAO_KEYS].sort()); // a tabela esperada cobre o catálogo inteiro
    for (const [k, [tipo, secaoOuTela, alvoOuRota]] of Object.entries(ESPERADO_T0)) {
      const a = alvoDaCondicao(k);
      expect(a.tipo, `${k} · tipo`).toBe(tipo);
      if (a.tipo === "outra_tela") {
        expect(a.tela, `${k} · tela`).toBe(secaoOuTela);
        expect(a.rota("m1"), `${k} · rota`).toBe(alvoOuRota);
      } else if (a.tipo !== "texto") {
        expect(a.secao, `${k} · secao`).toBe(secaoOuTela);
        expect(a.alvo, `${k} · alvo`).toBe(alvoOuRota);
      }
    }
  });
});
