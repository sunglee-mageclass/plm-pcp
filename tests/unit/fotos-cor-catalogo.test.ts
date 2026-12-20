import { describe, it, expect } from "vitest";
import {
  carregarCatalogo,
  formatoAteCor,
  montarCatalogo,
  type DadosCatalogo,
} from "@/lib/import/fotos-cor/catalogo";
import { montarSku, type SkuConfig } from "@/lib/sku-montar";
import { fakeSbTabelas } from "./import-fake-sb";

// Catálogo do Importar fotos por cor: lista os produtos × cor da loja com o SKU "até a cor" (o formato do SKU
// sem a parte `tamanho`), igual ao nível 2 do Exportar. O anti-drift contra o banco fica em
// tests/integration/fotos-cor-catalogo-antidrift.test.ts.

function cfg(partes: SkuConfig["partes"], separadores: Record<string, string> = {}): SkuConfig {
  return { partes, separadores };
}

describe("formatoAteCor", () => {
  it("tira o tamanho do fim e não mexe no resto", () => {
    const r = formatoAteCor(cfg(["ref", "cor_base", "cor_apelido", "tamanho"], {}));
    expect(r.partes).toEqual(["ref", "cor_base", "cor_apelido"]);
    expect(r.separadores).toEqual({});
  });

  it("tamanho no meio: o separador tamanho|próx passa a ligar a parte anterior à seguinte", () => {
    const r = formatoAteCor(
      cfg(["ref", "tamanho", "cor_base"], { "ref|tamanho": "-", "tamanho|cor_base": "_" }),
    );
    expect(r.partes).toEqual(["ref", "cor_base"]);
    expect(r.separadores["ref|cor_base"]).toBe("_");
    expect(montarSku(r, { ref: "REF", cor_base: "AZ" })).toBe("REF_AZ");
  });

  it("tamanho no início: só sai das partes e o separador ref|cor_base é o que a loja já tinha", () => {
    const r = formatoAteCor(
      cfg(["tamanho", "ref", "cor_base"], { "tamanho|ref": "-", "ref|cor_base": "." }),
    );
    expect(r.partes).toEqual(["ref", "cor_base"]);
    expect(montarSku(r, { ref: "REF", cor_base: "AZ" })).toBe("REF.AZ");
  });

  it("sem tamanho: devolve igual", () => {
    const c = cfg(["ref", "cor_base"], { "ref|cor_base": "-" });
    expect(formatoAteCor(c)).toEqual(c);
  });

  it("tamanho no meio sem separador depois dele: a parte anterior fica colada na seguinte", () => {
    const r = formatoAteCor(cfg(["ref", "tamanho", "cor_base"], { "ref|tamanho": "-" }));
    expect(r.partes).toEqual(["ref", "cor_base"]);
    expect(r.separadores).toEqual({ "ref|tamanho": "-" });
    expect(montarSku(r, { ref: "REF", cor_base: "AZ" })).toBe("REFAZ");
  });

  it("mantém os demais separadores e a chave cor_no_nome, sem alterar o objeto de entrada", () => {
    const entrada: SkuConfig = {
      partes: ["ref", "cor_base", "tamanho", "cor_apelido"],
      separadores: { "ref|cor_base": "-", "cor_base|tamanho": "/", "tamanho|cor_apelido": "." },
      cor_no_nome: "cor_apelido",
    };
    const copia = JSON.parse(JSON.stringify(entrada));
    const r = formatoAteCor(entrada);
    expect(r.partes).toEqual(["ref", "cor_base", "cor_apelido"]);
    expect(r.separadores["ref|cor_base"]).toBe("-");
    expect(r.separadores["cor_base|cor_apelido"]).toBe(".");
    expect(r.cor_no_nome).toBe("cor_apelido");
    expect(entrada).toEqual(copia);
  });
});

// ──────────────────────────────── montarCatalogo ────────────────────────────────

type ModeloDado = DadosCatalogo["modelos"][number];

const CFG_COMPLETO = { partes: ["ref", "cor_base", "cor_apelido", "tamanho"], separadores: {} };
const CORES: DadosCatalogo["cores"] = [
  { id: "c-az", nome: "Azul", sigla_sku: "AZ" },
  { id: "c-pt", nome: "Preto", sigla_sku: "PT" },
  { id: "c-sem", nome: "Sem Sigla", sigla_sku: null },
];
const APELIDOS: DadosCatalogo["apelidos"] = [
  { id: "a-mr", nome: "Marinho", sigla_sku: "MR" },
  { id: "a-sem", nome: "Musgo", sigla_sku: null },
];

function modelo(p: Partial<ModeloDado> = {}): ModeloDado {
  return {
    id: "m1",
    nome: "Vestido Suelen",
    ref: "OP1497",
    origem: "interno",
    versao: 1,
    modelo_base_id: null,
    status_planejamento: null,
    status_desenvolvimento: null,
    ...p,
  };
}

function dados(p: Partial<DadosCatalogo> = {}): DadosCatalogo {
  return {
    skuConfig: CFG_COMPLETO,
    tamanhosSku: null,
    modelos: [modelo()],
    tecido1: [{ modelo_id: "m1", cores: [{ cor_id: "c-az", cor_apelido_id: null }] }],
    produtos: [],
    cores: CORES,
    apelidos: APELIDOS,
    ...p,
  };
}

const skus = (d: DadosCatalogo) => montarCatalogo(d).itens.map((i) => i.skuCor);

describe("montarCatalogo — bloqueios", () => {
  it("sem formato: skuConfig nulo, indefinido ou partes vazias", () => {
    for (const skuConfig of [
      null,
      undefined,
      { partes: [], separadores: {} },
      { partes: [], cor_no_nome: "cor_base" },
      {},
    ]) {
      const c = montarCatalogo(dados({ skuConfig }));
      expect(c.bloqueio).toBe("sem_formato");
      expect(c.itens).toEqual([]);
    }
  });

  it("formato sem a parte ref", () => {
    const c = montarCatalogo(
      dados({ skuConfig: { partes: ["cor_base", "tamanho"], separadores: {} } }),
    );
    expect(c.bloqueio).toBe("formato_sem_ref");
    expect(c.itens).toEqual([]);
  });

  it("formato sem cor (nem cor_base nem cor_apelido): o SKU até a cor seria só a REF", () => {
    for (const partes of [["ref", "tamanho"], ["ref"], ["tamanho", "ref"]]) {
      const c = montarCatalogo(dados({ skuConfig: { partes, separadores: {} } }));
      expect(c.bloqueio, partes.join(",")).toBe("formato_sem_cor");
      expect(c.itens).toEqual([]);
      expect(c.contagem).toEqual({ produtos: 0, semRef: 0, semSigla: 0, reprovados: 0 });
      expect(c.tamanhoNoMeio).toBe(false);
    }
  });

  it("formato com REF e uma cor (base ou apelido) não bloqueia", () => {
    for (const skuConfig of [
      { partes: ["ref", "cor_base"], separadores: {} },
      { partes: ["ref", "cor_apelido"], separadores: {} },
      { partes: ["cor_base", "ref"], separadores: {} },
      CFG_COMPLETO, // o formato da Ave Rara
    ]) {
      const c = montarCatalogo(dados({ skuConfig }));
      expect(c.bloqueio, JSON.stringify(skuConfig)).toBeNull();
      expect(c.itens.length).toBeGreaterThan(0);
    }
  });

  it("precedência dos bloqueios: inválido, sem formato, sem REF, sem cor", () => {
    // sem REF vence sem cor: ["tamanho"] não tem REF nem cor
    expect(
      montarCatalogo(dados({ skuConfig: { partes: ["tamanho"], separadores: {} } })).bloqueio,
    ).toBe("formato_sem_ref");
    // sem cor só aparece quando a REF existe
    expect(
      montarCatalogo(dados({ skuConfig: { partes: ["ref", "tamanho"], separadores: {} } }))
        .bloqueio,
    ).toBe("formato_sem_cor");
    // inválido vence tudo, mesmo com partes que bloqueariam por outro motivo
    expect(montarCatalogo(dados({ skuConfig: { partes: ["tamanho", "tamanho"] } })).bloqueio).toBe(
      "formato_invalido",
    );
    // formato vazio vence os de partes
    expect(montarCatalogo(dados({ skuConfig: { partes: [] } })).bloqueio).toBe("sem_formato");
  });

  it("formato inválido: JSON que a regra do servidor recusa", () => {
    for (const skuConfig of [
      "texto",
      42,
      [],
      { partes: ["xx"] },
      { partes: "ref" },
      { partes: ["ref", "ref"] },
      { partes: ["ref"], cor_no_nome: "x" },
    ]) {
      expect(montarCatalogo(dados({ skuConfig })).bloqueio, JSON.stringify(skuConfig)).toBe(
        "formato_invalido",
      );
    }
  });

  it("com bloqueio nada é listado nem contado, mas o mapa de siglas de tamanho continua normalizado", () => {
    const c = montarCatalogo(dados({ skuConfig: null, tamanhosSku: { PPP: "3p" } }));
    expect(c.itens).toEqual([]);
    expect(c.tamanhoNoMeio).toBe(false);
    expect(c.contagem).toEqual({ produtos: 0, semRef: 0, semSigla: 0, reprovados: 0 });
    expect(c.tamanhosSku).toEqual({ PPP: "3P" });
  });

  it("formato válido não tem bloqueio", () => {
    expect(montarCatalogo(dados()).bloqueio).toBeNull();
  });
});

describe("montarCatalogo — itens", () => {
  it("monta o SKU até a cor com REF + cor base + apelido e guarda os dados do produto", () => {
    const c = montarCatalogo(
      dados({
        modelos: [
          modelo({
            id: "m1",
            nome: "Vestido Suelen",
            ref: " op1497 ",
            versao: 3,
            modelo_base_id: "raiz",
          }),
        ],
        tecido1: [{ modelo_id: "m1", cores: [{ cor_id: "c-az", cor_apelido_id: "a-mr" }] }],
      }),
    );
    expect(c.itens).toEqual([
      {
        skuCor: "OP1497AZMR",
        modeloId: "m1",
        familiaId: "raiz",
        versao: 3,
        nome: "Vestido Suelen",
        ref: "op1497",
        origem: "interno",
        corId: "c-az",
        corApelidoId: "a-mr",
        corNome: "Azul",
        apelidoNome: "Marinho",
        reprovado: false,
      },
    ]);
  });

  it("familiaId = modelo_base_id ?? id", () => {
    const c = montarCatalogo(
      dados({
        modelos: [
          modelo({ id: "m1" }),
          modelo({ id: "m2", ref: "OP2", modelo_base_id: "m1", versao: 2 }),
        ],
        tecido1: [
          { modelo_id: "m1", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
          { modelo_id: "m2", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
        ],
      }),
    );
    expect(c.itens.map((i) => [i.modeloId, i.familiaId])).toEqual([
      ["m1", "m1"],
      ["m2", "m1"],
    ]);
  });

  it("modelo com REF só de espaços (ou vazia, nula, ou só de símbolos) fica fora e conta em semRef", () => {
    for (const ref of ["  ", "", null, "***"]) {
      const c = montarCatalogo(dados({ modelos: [modelo({ ref })] }));
      expect(c.itens, String(ref)).toEqual([]);
      expect(c.contagem.semRef, String(ref)).toBe(1);
    }
  });

  it("interno com 2 linhas de Tecido 1 repetindo (cor, apelido) vira 1 item; pares diferentes entram; cor nula sai", () => {
    const d = dados({
      tecido1: [
        {
          modelo_id: "m1",
          cores: [
            { cor_id: "c-az", cor_apelido_id: "a-mr" },
            { cor_id: null, cor_apelido_id: "a-mr" },
          ],
        },
        {
          modelo_id: "m1",
          cores: [
            { cor_id: "c-az", cor_apelido_id: "a-mr" },
            { cor_id: "c-az", cor_apelido_id: null },
            { cor_id: "c-pt", cor_apelido_id: null },
          ],
        },
      ],
    });
    expect(skus(d)).toEqual(["OP1497AZMR", "OP1497AZ", "OP1497PT"]);
  });

  it("origem nula conta como interno", () => {
    expect(skus(dados({ modelos: [modelo({ origem: null })] }))).toEqual(["OP1497AZ"]);
  });

  it("revenda e importado usam os produtos (origem igual) e ignoram o Tecido 1; interno ignora os produtos", () => {
    const d = dados({
      modelos: [
        modelo({ id: "m1", ref: "IN1", origem: "interno" }),
        modelo({ id: "m2", ref: "RE2", origem: "revenda" }),
        modelo({ id: "m3", ref: "IM3", origem: "importado" }),
      ],
      tecido1: [
        { modelo_id: "m1", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
        { modelo_id: "m2", cores: [{ cor_id: "c-pt", cor_apelido_id: null }] }, // revenda não lê Tecido 1
        { modelo_id: "m3", cores: [{ cor_id: "c-pt", cor_apelido_id: null }] },
      ],
      produtos: [
        { modelo_id: "m1", origem: "revenda", cores: [{ cor_id: "c-pt", cor_apelido_id: null }] }, // interno não lê produtos
        { modelo_id: "m2", origem: "revenda", cores: [{ cor_id: "c-az", cor_apelido_id: "a-mr" }] },
        { modelo_id: "m2", origem: "importado", cores: [{ cor_id: "c-pt", cor_apelido_id: null }] }, // origem diferente da do modelo
        { modelo_id: "m3", origem: "importado", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
      ],
    });
    const c = montarCatalogo(d);
    expect(c.itens.map((i) => [i.skuCor, i.origem])).toEqual([
      ["IN1AZ", "interno"],
      ["RE2AZMR", "revenda"],
      ["IM3AZ", "importado"],
    ]);
  });

  it("revenda com 2 linhas de produto: junta as cores sem repetir", () => {
    const d = dados({
      modelos: [modelo({ id: "m2", ref: "RE2", origem: "revenda" })],
      tecido1: [],
      produtos: [
        { modelo_id: "m2", origem: "revenda", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
        {
          modelo_id: "m2",
          origem: "revenda",
          cores: [
            { cor_id: "c-az", cor_apelido_id: null },
            { cor_id: "c-pt", cor_apelido_id: null },
          ],
        },
      ],
    });
    expect(skus(d)).toEqual(["RE2AZ", "RE2PT"]);
  });

  it("modelo sem nenhuma cor não gera item e não conta como produto do catálogo", () => {
    const c = montarCatalogo(dados({ tecido1: [] }));
    expect(c.itens).toEqual([]);
    expect(c.contagem).toEqual({ produtos: 0, semRef: 0, semSigla: 0, reprovados: 0 });
  });

  it("cor sem sigla_sku fica fora e conta em semSigla; as outras cores do produto seguem", () => {
    const c = montarCatalogo(
      dados({
        tecido1: [
          {
            modelo_id: "m1",
            cores: [
              { cor_id: "c-sem", cor_apelido_id: null },
              { cor_id: "c-pt", cor_apelido_id: null },
            ],
          },
        ],
      }),
    );
    expect(c.itens.map((i) => i.skuCor)).toEqual(["OP1497PT"]);
    expect(c.contagem.semSigla).toBe(1);
  });

  it("cor que não está na lista da loja também fica fora (sem sigla para usar)", () => {
    const c = montarCatalogo(
      dados({
        tecido1: [{ modelo_id: "m1", cores: [{ cor_id: "c-fantasma", cor_apelido_id: null }] }],
      }),
    );
    expect(c.itens).toEqual([]);
    expect(c.contagem.semSigla).toBe(1);
  });

  it("apelido sem sigla: o SKU é a REF + a sigla da cor base (regra D4 do resolverSku)", () => {
    const d = dados({
      tecido1: [{ modelo_id: "m1", cores: [{ cor_id: "c-az", cor_apelido_id: "a-sem" }] }],
    });
    const c = montarCatalogo(d);
    expect(c.itens.map((i) => i.skuCor)).toEqual(["OP1497AZ"]);
    expect(c.itens[0].apelidoNome).toBe("Musgo");
    expect(c.contagem.semSigla).toBe(0);
  });

  it("apelido sem sigla e a mesma cor sem apelido no mesmo produto: 2 itens com o mesmo SKU (a conferência da prévia trata)", () => {
    const d = dados({
      tecido1: [
        {
          modelo_id: "m1",
          cores: [
            { cor_id: "c-az", cor_apelido_id: null },
            { cor_id: "c-az", cor_apelido_id: "a-sem" },
          ],
        },
      ],
    });
    expect(skus(d)).toEqual(["OP1497AZ", "OP1497AZ"]);
  });

  it("formato só com cor_apelido: apelido com sigla usa a do apelido, sem apelido usa a da cor", () => {
    const d = dados({
      skuConfig: { partes: ["ref", "cor_apelido"], separadores: { "ref|cor_apelido": "-" } },
      tecido1: [
        {
          modelo_id: "m1",
          cores: [
            { cor_id: "c-az", cor_apelido_id: "a-mr" },
            { cor_id: "c-pt", cor_apelido_id: null },
          ],
        },
      ],
    });
    expect(skus(d)).toEqual(["OP1497-MR", "OP1497-PT"]);
  });

  it("status_desenvolvimento Reprovado: item reprovado e conta 1 produto reprovado", () => {
    const c = montarCatalogo(
      dados({
        modelos: [modelo({ status_desenvolvimento: "Reprovado" })],
        tecido1: [
          {
            modelo_id: "m1",
            cores: [
              { cor_id: "c-az", cor_apelido_id: null },
              { cor_id: "c-pt", cor_apelido_id: null },
            ],
          },
        ],
      }),
    );
    expect(c.itens.map((i) => i.reprovado)).toEqual([true, true]);
    expect(c.contagem.reprovados).toBe(1); // por produto, não por cor
    expect(c.contagem.produtos).toBe(1);
  });

  it("status_planejamento reprovado (minúsculo) também reprova; outro status não", () => {
    const c = montarCatalogo(
      dados({
        modelos: [
          modelo({ id: "m1", status_planejamento: "reprovado" }),
          modelo({ id: "m2", ref: "OP2", status_desenvolvimento: "Em andamento" }),
        ],
        tecido1: [
          { modelo_id: "m1", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
          { modelo_id: "m2", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
        ],
      }),
    );
    expect(c.itens.map((i) => [i.modeloId, i.reprovado])).toEqual([
      ["m1", true],
      ["m2", false],
    ]);
    expect(c.contagem.reprovados).toBe(1);
  });

  it("os itens saem na ordem dos modelos e, dentro do produto, na ordem das cores", () => {
    const d = dados({
      modelos: [modelo({ id: "m1", ref: "B1" }), modelo({ id: "m2", ref: "A2" })],
      tecido1: [
        {
          modelo_id: "m2",
          cores: [
            { cor_id: "c-pt", cor_apelido_id: null },
            { cor_id: "c-az", cor_apelido_id: null },
          ],
        },
        { modelo_id: "m1", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
      ],
    });
    expect(skus(d)).toEqual(["B1AZ", "A2PT", "A2AZ"]);
  });

  it("tamanho no meio do formato: o SKU até a cor usa o separador tamanho|próx entre REF e cor", () => {
    const d = dados({
      skuConfig: {
        partes: ["ref", "tamanho", "cor_base"],
        separadores: { "ref|tamanho": "-", "tamanho|cor_base": "_" },
      },
    });
    expect(skus(d)).toEqual(["OP1497_AZ"]);
  });

  it("tamanhosSku: normaliza o mapa de siglas de tamanho; inválido ou ausente vira null", () => {
    expect(montarCatalogo(dados({ tamanhosSku: { PPP: "3p", P: "p" } })).tamanhosSku).toEqual({
      PPP: "3P",
      P: "P",
    });
    expect(montarCatalogo(dados({ tamanhosSku: null })).tamanhosSku).toBeNull();
    expect(montarCatalogo(dados({ tamanhosSku: "texto" })).tamanhosSku).toBeNull();
    expect(montarCatalogo(dados({ tamanhosSku: {} })).tamanhosSku).toBeNull();
  });
});

describe("montarCatalogo — tamanhoNoMeio", () => {
  const nomeio = (partes: SkuConfig["partes"]) =>
    montarCatalogo(dados({ skuConfig: { partes, separadores: {} } })).tamanhoNoMeio;

  it("é true só quando o tamanho existe e não é a última parte", () => {
    expect(nomeio(["ref", "cor_base", "tamanho"])).toBe(false); // último
    expect(nomeio(["ref", "cor_base", "cor_apelido", "tamanho"])).toBe(false);
    expect(nomeio(["ref", "cor_base"])).toBe(false); // sem tamanho
    expect(nomeio(["ref", "tamanho", "cor_base"])).toBe(true); // no meio
    expect(nomeio(["tamanho", "ref", "cor_base"])).toBe(true); // no início
  });
});

describe("montarCatalogo — contagem", () => {
  it("produtos = produtos com pelo menos 1 cor no catálogo; semRef por produto; semSigla por cor", () => {
    const c = montarCatalogo(
      dados({
        modelos: [
          modelo({ id: "m1", ref: "OP1" }),
          modelo({ id: "m2", ref: "OP2" }), // só cor sem sigla: nenhum item
          modelo({ id: "m3", ref: "  " }),
          modelo({ id: "m4", ref: "OP4", status_desenvolvimento: "Reprovado" }),
          modelo({ id: "m5", ref: "OP5" }), // sem cores
        ],
        tecido1: [
          {
            modelo_id: "m1",
            cores: [
              { cor_id: "c-az", cor_apelido_id: null },
              { cor_id: "c-pt", cor_apelido_id: null },
            ],
          },
          { modelo_id: "m2", cores: [{ cor_id: "c-sem", cor_apelido_id: null }] },
          { modelo_id: "m3", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
          { modelo_id: "m4", cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
        ],
      }),
    );
    expect(c.itens.map((i) => i.skuCor)).toEqual(["OP1AZ", "OP1PT", "OP4AZ"]);
    expect(c.contagem).toEqual({ produtos: 2, semRef: 1, semSigla: 1, reprovados: 1 });
  });
});

// ──────────────────────────────── carregarCatalogo ────────────────────────────────

const TENANT = "11111111-1111-4111-8111-111111111111";

function tabelas(extra: Record<string, unknown[]> = {}): Record<string, unknown[]> {
  return {
    tenant_config: [{ tenant_id: TENANT, sku_config: CFG_COMPLETO, tamanhos_sku: { PPP: "3P" } }],
    modelos: [
      {
        id: "m1",
        nome: "Vestido",
        ref: "OP1",
        origem: "interno",
        versao: 1,
        modelo_base_id: null,
        status_planejamento: null,
        status_desenvolvimento: null,
        tenant_id: TENANT,
      },
      {
        id: "m2",
        nome: "Camisa",
        ref: "RE2",
        origem: "revenda",
        versao: null,
        modelo_base_id: "m1",
        status_planejamento: "reprovado",
        status_desenvolvimento: null,
        tenant_id: TENANT,
      },
      {
        id: "m3",
        nome: "Bolsa",
        ref: "IM3",
        origem: "importado",
        versao: 2,
        modelo_base_id: null,
        status_planejamento: null,
        status_desenvolvimento: "Reprovado",
        tenant_id: TENANT,
      },
    ],
    modelo_tecidos: [
      {
        id: "t1",
        modelo_id: "m1",
        tipo: "tecido",
        numero: 1,
        modelo_tecido_variantes: [
          { variantes_tecido: { cor_id: "c-az", cor_apelido_id: "a-mr" } },
          { variantes_tecido: { cor_id: "c-pt", cor_apelido_id: null } },
          { variantes_tecido: null }, // variante apagada: sem embed
        ],
      },
      {
        id: "t2",
        modelo_id: "m1",
        tipo: "tecido",
        numero: 1,
        modelo_tecido_variantes: [{ variantes_tecido: [{ cor_id: "c-az", cor_apelido_id: null }] }],
      }, // 2ª linha; embed em lista
      {
        id: "t3",
        modelo_id: "m1",
        tipo: "tecido",
        numero: 2,
        modelo_tecido_variantes: [{ variantes_tecido: { cor_id: "c-sem", cor_apelido_id: null } }],
      }, // Tecido 2: fora
      {
        id: "t4",
        modelo_id: "m1",
        tipo: "forro",
        numero: 1,
        modelo_tecido_variantes: [{ variantes_tecido: { cor_id: "c-sem", cor_apelido_id: null } }],
      }, // forro: fora
      {
        id: "t5",
        modelo_id: null,
        tipo: "tecido",
        numero: 1,
        modelo_tecido_variantes: [{ variantes_tecido: { cor_id: "c-az", cor_apelido_id: null } }],
      }, // sem modelo
    ],
    produtos_acabados: [
      {
        id: "pa1",
        tenant_id: TENANT,
        modelo_id: "m2",
        produto_acabado_variantes: [
          { cor_id: "c-az", cor_apelido_id: null },
          { cor_id: "c-pt", cor_apelido_id: "a-mr" },
        ],
      },
      {
        id: "pa2",
        tenant_id: TENANT,
        modelo_id: null,
        produto_acabado_variantes: [{ cor_id: "c-az", cor_apelido_id: null }],
      }, // sem card
    ],
    produtos_importados: [
      {
        id: "pi1",
        tenant_id: TENANT,
        modelo_id: "m3",
        produto_importado_variantes: [{ cor_id: "c-pt", cor_apelido_id: null }],
      },
    ],
    cores: CORES.map((c) => ({ ...c, tenant_id: TENANT })),
    cores_apelido: APELIDOS.map((a) => ({ ...a, tenant_id: TENANT })),
    ...extra,
  };
}

const TODAS = [
  "tenant_config",
  "modelos",
  "modelo_tecidos",
  "produtos_acabados",
  "produtos_importados",
  "cores",
  "cores_apelido",
  "empresas",
];
const COM_TUDO = { tenantId: TENANT, comRevenda: true, comImportado: true };

describe("carregarCatalogo", () => {
  it("lê as 8 tabelas, 1 consulta por página, e achata os embeds no formato DadosCatalogo", async () => {
    const consultas: Record<string, number> = {};
    const d = await carregarCatalogo(fakeSbTabelas(tabelas(), { consultas }), COM_TUDO);
    expect(consultas).toEqual(Object.fromEntries(TODAS.map((t) => [t, 1])));
    expect(d.skuConfig).toEqual(CFG_COMPLETO);
    expect(d.tamanhosSku).toEqual({ PPP: "3P" });
    expect(d.modelos).toEqual([
      {
        id: "m1",
        nome: "Vestido",
        ref: "OP1",
        origem: "interno",
        versao: 1,
        modelo_base_id: null,
        status_planejamento: null,
        status_desenvolvimento: null,
      },
      {
        id: "m2",
        nome: "Camisa",
        ref: "RE2",
        origem: "revenda",
        versao: null,
        modelo_base_id: "m1",
        status_planejamento: "reprovado",
        status_desenvolvimento: null,
      },
      {
        id: "m3",
        nome: "Bolsa",
        ref: "IM3",
        origem: "importado",
        versao: 2,
        modelo_base_id: null,
        status_planejamento: null,
        status_desenvolvimento: "Reprovado",
      },
    ]);
    // só Tecido 1 de linha com modelo; a variante apagada some; o embed pode vir objeto ou lista
    expect(d.tecido1).toEqual([
      {
        modelo_id: "m1",
        empresa_id: null,
        cores: [
          { cor_id: "c-az", cor_apelido_id: "a-mr" },
          { cor_id: "c-pt", cor_apelido_id: null },
        ],
      },
      { modelo_id: "m1", empresa_id: null, cores: [{ cor_id: "c-az", cor_apelido_id: null }] },
    ]);
    expect(d.produtos).toEqual([
      {
        modelo_id: "m2",
        origem: "revenda",
        empresa_id: null,
        cores: [
          { cor_id: "c-az", cor_apelido_id: null },
          { cor_id: "c-pt", cor_apelido_id: "a-mr" },
        ],
      },
      { modelo_id: "m3", origem: "importado", empresa_id: null, cores: [{ cor_id: "c-pt", cor_apelido_id: null }] },
    ]);
    expect(d.cores).toEqual(CORES);
    expect(d.apelidos).toEqual(APELIDOS);
  });

  it("os dados lidos alimentam o montarCatalogo ponta a ponta", async () => {
    const d = await carregarCatalogo(fakeSbTabelas(tabelas()), COM_TUDO);
    const c = montarCatalogo(d);
    expect(c.bloqueio).toBeNull();
    expect(c.itens.map((i) => [i.skuCor, i.origem, i.reprovado])).toEqual([
      ["OP1AZMR", "interno", false],
      ["OP1PT", "interno", false],
      ["OP1AZ", "interno", false],
      ["RE2AZ", "revenda", true],
      ["RE2PTMR", "revenda", true],
      ["IM3PT", "importado", true],
    ]);
  });

  // Registra, por tabela, cada `.eq(coluna, valor)` pedido (o fake aplica o filtro de verdade).
  function comEspiaDeEq(
    base: Record<string, unknown[]>,
    opcoes: Parameters<typeof fakeSbTabelas>[1] = {},
  ) {
    const eqs: Record<string, [string, unknown][]> = {};
    const sb = fakeSbTabelas(base, opcoes) as unknown as {
      from: (t: string) => Record<string, unknown>;
    };
    const from = sb.from.bind(sb);
    sb.from = (t: string) => {
      const q = from(t) as Record<string, (...a: unknown[]) => unknown>;
      const eq = q.eq;
      q.eq = (col: unknown, v: unknown) => {
        (eqs[t] ??= []).push([String(col), v]);
        return eq(col, v);
      };
      return q;
    };
    return { sb: sb as never, eqs };
  }

  it("toda leitura de tabela com tenant_id filtra pela loja; modelo_tecidos filtra só o Tecido 1", async () => {
    const { sb, eqs } = comEspiaDeEq(tabelas());
    await carregarCatalogo(sb, COM_TUDO);
    // as 7 tabelas que têm a coluna `tenant_id`: defesa em profundidade além da RLS
    for (const t of [
      "tenant_config",
      "modelos",
      "produtos_acabados",
      "produtos_importados",
      "cores",
      "cores_apelido",
      "empresas",
    ]) {
      expect(eqs[t], t).toEqual([["tenant_id", TENANT]]);
    }
    // sem a coluna: só o filtro do Tecido 1 (a loja vem da RLS pelo `modelos` pai)
    expect(eqs.modelo_tecidos).toEqual([
      ["tipo", "tecido"],
      ["numero", 1],
    ]);
  });

  it("tabelas sem tenant_id (modelo_tecidos e os embeds) não ganham filtro de loja", async () => {
    const { sb, eqs } = comEspiaDeEq(tabelas());
    await carregarCatalogo(sb, COM_TUDO);
    const filtros = Object.entries(eqs).flatMap(([t, l]) => l.map(([c]) => `${t}.${c}`));
    expect(filtros).not.toContain("modelo_tecidos.tenant_id");
    expect(Object.keys(eqs).sort()).toEqual(
      [
        "cores",
        "cores_apelido",
        "empresas",
        "modelo_tecidos",
        "modelos",
        "produtos_acabados",
        "produtos_importados",
        "tenant_config",
      ].sort(),
    );
  });

  it("linhas de outra loja não entram (modelos, produtos comprados, cores e apelidos)", async () => {
    const OUTRA = "22222222-2222-4222-8222-222222222222";
    const base = tabelas();
    const extra = tabelas({
      modelos: [
        ...(base.modelos as unknown[]),
        {
          id: "x1",
          nome: "De outra loja",
          ref: "XX1",
          origem: "interno",
          versao: 1,
          modelo_base_id: null,
          status_planejamento: null,
          status_desenvolvimento: null,
          tenant_id: OUTRA,
        },
      ],
      produtos_acabados: [
        ...(base.produtos_acabados as unknown[]),
        {
          id: "paX",
          tenant_id: OUTRA,
          modelo_id: "x1",
          produto_acabado_variantes: [{ cor_id: "c-x", cor_apelido_id: null }],
        },
      ],
      produtos_importados: [
        ...(base.produtos_importados as unknown[]),
        {
          id: "piX",
          tenant_id: OUTRA,
          modelo_id: "x1",
          produto_importado_variantes: [{ cor_id: "c-x", cor_apelido_id: null }],
        },
      ],
      cores: [
        ...(base.cores as unknown[]),
        { id: "c-x", nome: "Outra", sigla_sku: "XX", tenant_id: OUTRA },
      ],
      cores_apelido: [
        ...(base.cores_apelido as unknown[]),
        { id: "a-x", nome: "Outro", sigla_sku: "YY", tenant_id: OUTRA },
      ],
      // a leitura do Tecido 1 não filtra por loja (a RLS faz isso): a linha chega, mas o modelo dela não
      modelo_tecidos: [
        ...(base.modelo_tecidos as unknown[]),
        {
          id: "tX",
          modelo_id: "x1",
          tipo: "tecido",
          numero: 1,
          modelo_tecido_variantes: [{ variantes_tecido: { cor_id: "c-x", cor_apelido_id: null } }],
        },
      ],
    });
    const sozinha = await carregarCatalogo(fakeSbTabelas(base), COM_TUDO);
    const comOutra = await carregarCatalogo(fakeSbTabelas(extra), COM_TUDO);
    expect(comOutra.modelos).toEqual(sozinha.modelos);
    expect(comOutra.produtos).toEqual(sozinha.produtos);
    expect(comOutra.cores).toEqual(sozinha.cores);
    expect(comOutra.apelidos).toEqual(sozinha.apelidos);
    // sem o modelo de outra loja, a linha de Tecido 1 dela não vira item
    expect(montarCatalogo(comOutra).itens).toEqual(montarCatalogo(sozinha).itens);
  });

  it("sem comRevenda e/ou comImportado, não lê os produtos comprados", async () => {
    const semRevenda: Record<string, number> = {};
    const a = await carregarCatalogo(fakeSbTabelas(tabelas(), { consultas: semRevenda }), {
      ...COM_TUDO,
      comRevenda: false,
    });
    expect(semRevenda.produtos_acabados).toBeUndefined();
    expect(semRevenda.produtos_importados).toBe(1);
    expect(a.produtos.map((p) => p.origem)).toEqual(["importado"]);

    const semImportado: Record<string, number> = {};
    const b = await carregarCatalogo(fakeSbTabelas(tabelas(), { consultas: semImportado }), {
      ...COM_TUDO,
      comImportado: false,
    });
    expect(semImportado.produtos_importados).toBeUndefined();
    expect(semImportado.produtos_acabados).toBe(1);
    expect(b.produtos.map((p) => p.origem)).toEqual(["revenda"]);

    const nenhum: Record<string, number> = {};
    const c = await carregarCatalogo(fakeSbTabelas(tabelas(), { consultas: nenhum }), {
      ...COM_TUDO,
      comRevenda: false,
      comImportado: false,
    });
    expect(nenhum.produtos_acabados).toBeUndefined();
    expect(nenhum.produtos_importados).toBeUndefined();
    expect(c.produtos).toEqual([]);
  });

  it("loja sem linha em tenant_config: formato e siglas ausentes (o montarCatalogo bloqueia)", async () => {
    const d = await carregarCatalogo(fakeSbTabelas(tabelas({ tenant_config: [] })), COM_TUDO);
    expect(d.skuConfig).toBeNull();
    expect(d.tamanhosSku).toBeNull();
    expect(montarCatalogo(d).bloqueio).toBe("sem_formato");
  });

  it("pagina: mais de 1.000 linhas viram mais de uma consulta e nenhuma se perde", async () => {
    const muitas = Array.from({ length: 1001 }, (_, i) => ({
      id: `c${String(i).padStart(4, "0")}`,
      nome: `Cor ${i}`,
      sigla_sku: `S${i}`,
      tenant_id: TENANT,
    }));
    const consultas: Record<string, number> = {};
    const d = await carregarCatalogo(
      fakeSbTabelas(tabelas({ cores: muitas }), { consultas }),
      COM_TUDO,
    );
    expect(consultas.cores).toBe(2);
    expect(d.cores).toHaveLength(1001);
    expect(d.cores[1000]).toEqual({ id: "c1000", nome: "Cor 1000", sigla_sku: "S1000" });
  });

  // O fake não injeta erro: este envelope troca UMA tabela por uma consulta que falha em qualquer encadeamento.
  function comErroEm(tabela: string) {
    const erro = { message: `falha ao ler ${tabela}` };
    const sb = fakeSbTabelas(tabelas()) as unknown as { from: (t: string) => unknown };
    const from = sb.from.bind(sb);
    sb.from = (t: string) => {
      if (t !== tabela) return from(t);
      const q: Record<string, unknown> = {
        select: () => q,
        eq: () => q,
        order: () => q,
        range: () => q,
        maybeSingle: async () => ({ data: null, error: erro }),
        then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
          Promise.resolve({ data: null, error: erro }).then(res, rej),
      };
      return q;
    };
    return { sb: sb as never, erro };
  }

  it.each(TODAS)("propaga o erro da leitura de %s", async (tabela) => {
    const { sb, erro } = comErroEm(tabela);
    await expect(carregarCatalogo(sb, COM_TUDO)).rejects.toBe(erro);
  });
});
