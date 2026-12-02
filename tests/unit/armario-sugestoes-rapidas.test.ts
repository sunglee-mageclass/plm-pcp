import { describe, it, expect } from "vitest";
import {
  sugestoesDisponiveis,
  filtrarPorSugestoes,
  type SugestaoKey,
  type VarianteItem,
  type EntradaDialog,
} from "@/components/armario/VariantesDialog";

// Produto de referência completo (interno, com cor base, apelido, categoria e grupo).
const REF: VarianteItem = {
  chave: "ref",
  modelo_id: "m-ref",
  nome: "Vestido Kayla",
  ref: "VEKA10000000",
  foto_path: null,
  origem: "interno",
  variante_tecido_id: "vt-ref",
  produto_variante_id: null,
  cor_id: "cor-azul",
  cor_apelido_id: "ape-indigo",
  cor_nome: "Azul",
  cor_apelido_nome: "Indigo",
  ja_em_outro: false,
  armarios_com: [],
  categoria_principal_id: "cat-vestido",
  categoria_nome: "Vestido",
  grupo_id: "gru-fem",
  grupo_nome: "Feminino",
};

function item(over: Partial<VarianteItem>): VarianteItem {
  return { ...REF, chave: `c-${Math.random()}`, ...over };
}
function entradaVar(over: Partial<VarianteItem>): EntradaDialog {
  const it = item(over);
  return { tipo: "variante", chave: it.chave, item: it };
}
const entradaDev: EntradaDialog = {
  tipo: "em_desenvolvimento",
  chave: "dev",
  modelo: {
    modelo_id: "m-dev", nome: "Sem cor", ref: null, foto_path: null, origem: "interno",
    em_desenvolvimento: true, categoria_principal_id: "cat-vestido", grupo_id: "gru-fem",
  } as EntradaDialog extends { tipo: "em_desenvolvimento"; modelo: infer M } ? M : never,
};

describe("sugestoesDisponiveis", () => {
  it("sem referência → nenhuma sugestão (barra oculta)", () => {
    expect(sugestoesDisponiveis(null, true)).toEqual<SugestaoKey[]>([]);
    expect(sugestoesDisponiveis(null, false)).toEqual<SugestaoKey[]>([]);
  });

  it("loja SEM apelido → sem 'cor_apelido' mesmo que a ref tenha apelido", () => {
    expect(sugestoesDisponiveis(REF, false)).toEqual<SugestaoKey[]>(["cor_base", "categoria", "grupo"]);
  });

  it("loja COM apelido mas ref sem apelido → sem 'cor_apelido'", () => {
    const semApelido = item({ cor_apelido_id: null, cor_apelido_nome: null });
    expect(sugestoesDisponiveis(semApelido, true)).toEqual<SugestaoKey[]>(["cor_base", "categoria", "grupo"]);
  });

  it("loja COM apelido e ref com apelido → os 4", () => {
    expect(sugestoesDisponiveis(REF, true)).toEqual<SugestaoKey[]>(["cor_base", "cor_apelido", "categoria", "grupo"]);
  });

  it("ref sem categoria / sem grupo / sem cor base → some cada botão respectivo", () => {
    const semCatGrupo = item({ categoria_principal_id: null, grupo_id: null });
    expect(sugestoesDisponiveis(semCatGrupo, true)).toEqual<SugestaoKey[]>(["cor_base", "cor_apelido"]);
    const semCorBase = item({ cor_id: null, cor_nome: null });
    expect(sugestoesDisponiveis(semCorBase, true)).toEqual<SugestaoKey[]>(["cor_apelido", "categoria", "grupo"]);
  });
});

describe("filtrarPorSugestoes", () => {
  const mesmoGrupoOutraCat = entradaVar({ categoria_principal_id: "cat-saia", grupo_id: "gru-fem", cor_id: "cor-rosa", cor_apelido_id: null });
  const mesmaCatMesmoGrupo = entradaVar({ categoria_principal_id: "cat-vestido", grupo_id: "gru-fem", cor_id: "cor-azul", cor_apelido_id: "ape-indigo" });
  const outroGrupo = entradaVar({ categoria_principal_id: "cat-bolsa", grupo_id: "gru-acess", cor_id: "cor-azul", cor_apelido_id: "ape-indigo" });
  const entradas: EntradaDialog[] = [mesmoGrupoOutraCat, mesmaCatMesmoGrupo, outroGrupo, entradaDev];

  it("sem toggles ativos → lista inalterada", () => {
    expect(filtrarPorSugestoes(entradas, REF, [])).toEqual(entradas);
  });

  it("sem referência → lista inalterada mesmo com toggles", () => {
    expect(filtrarPorSugestoes(entradas, null, ["grupo"])).toEqual(entradas);
  });

  it("['grupo'] → só entradas do mesmo grupo_id da ref (dev do mesmo grupo passa)", () => {
    const r = filtrarPorSugestoes(entradas, REF, ["grupo"]);
    expect(r).toContain(mesmoGrupoOutraCat);
    expect(r).toContain(mesmaCatMesmoGrupo);
    expect(r).toContain(entradaDev); // dev tem grupo_id = gru-fem
    expect(r).not.toContain(outroGrupo);
  });

  it("['categoria','cor_base'] → E entre as duas", () => {
    const r = filtrarPorSugestoes(entradas, REF, ["categoria", "cor_base"]);
    expect(r).toEqual([mesmaCatMesmoGrupo]); // única com cat-vestido E cor-azul
  });

  it("toggle de cor exclui entrada em_desenvolvimento (sem cor)", () => {
    const rBase = filtrarPorSugestoes(entradas, REF, ["cor_base"]);
    expect(rBase).not.toContain(entradaDev);
    expect(rBase).not.toContain(mesmoGrupoOutraCat); // cor-rosa ≠ cor-azul
    expect(rBase).toContain(mesmaCatMesmoGrupo);
    expect(rBase).toContain(outroGrupo); // cor-azul, grupo não importa aqui
  });

  it("['cor_apelido'] → compara cor_apelido_id; entrada com apelido null não casa", () => {
    const r = filtrarPorSugestoes(entradas, REF, ["cor_apelido"]);
    expect(r).toContain(mesmaCatMesmoGrupo);
    expect(r).toContain(outroGrupo);
    expect(r).not.toContain(mesmoGrupoOutraCat); // apelido null
    expect(r).not.toContain(entradaDev);
  });
});
