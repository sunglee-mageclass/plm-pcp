// Importar dados - Fase B, Task 5: PONTA A PONTA na copia local (txn revertida). O ciclo inteiro da Fase B, sem mocks do banco:
//   produto cadastrado -> `_exportar_produtos_core` REAL (a planilha do Exportar) -> workbook (.xlsx em memoria, lido como o navegador le)
//   -> `lerPlanilha` (detector de formato) + `adaptarExportProduto` -> `carregarLookups` -> `agregar` -> `produtoDescriptor.analisarBanco`
//   (identificacao por REF + valor ATUAL/EFETIVO) -> `compararComAlvo` (antes -> depois) -> `importar` (motor) -> `importar_produto_linha` REAL.
// O "cliente Supabase" e `sbSobrePg` (importar-pg-sb.ts): consultas/RPCs rodam como o papel `authenticated`, com RLS da loja.
// Cobre o Review Focus da Fase B que os testes unitarios (T0..T4) nao fecham juntos:
//   (a) casa por REF e COMPLEMENTA: preco do comprado vira preco FIXO; dimensoes/peso/titulo/descricao/preco anterior gravam; nome nao muda;
//   (b) P1 (Ruling R3): reimportar SEM editar nao muda NADA - titulo/preco anterior/keywords HERDADOS seguem NULL no card, `rev` nao sobe;
//   (c) o que a comparacao lista == o que e enviado == o que o banco grava; campos "nao alteraveis" do Export nao vao.
import { describe, it, expect, vi } from "vitest";
import * as XLSX from "xlsx";
import type { Client } from "pg";
import { withTx, um, semJwt, ehBancoLocal, TENANT_TESTE } from "./db";
import { sbSobrePg, type ChamadaPg } from "./importar-pg-sb";
import { CAMPOS_EXPORT } from "@/lib/integracao/campos-export";
import { montarMatriz, type CelulaExport } from "@/lib/integracao/export";
import { rotulosDoTipo } from "@/lib/exportar/campos-por-tipo";
import { lerPlanilha, linhasDoDescritor } from "@/lib/import/leitura-planilha";
import { carregarLookups } from "@/lib/import/lookup";
import { agregar } from "@/lib/import/aggregate";
import { importar } from "@/lib/import/engine";
import { cabecalhoParaRpc } from "@/lib/import/decisao";
import { camposParaEnviar, compararComAlvo, semAlteracao } from "@/lib/import/comparar";
import { produtoDescriptor } from "@/lib/import/entities/produto.descriptor";
import type { EntidadeAgregada } from "@/lib/import/types";

vi.mock("@/lib/storage-tenant", () => ({ uploadToBucket: vi.fn(async () => "x/y.jpg") }));

const T = TENANT_TESTE;
const U = "b1e00000-0000-4000-8000-0000000000e1"; // usuario COMUM com Importar + preco de venda/atacado
const P_VAREJO = "criacao_planejamento:preco_venda";
const P_ATAC = "criacao_planejamento:preco_atacado";
const NOME = "IMP-E2E Vestido Teste";
const ROT = rotulosDoTipo("produto");
// Exclui campos de recurso desligado (ex.: `preco_conjunto`), que `_exportar_produtos_core` nao aceita.
const CAMPOS = CAMPOS_EXPORT.filter((c) => !c.recurso).map((c) => c.key);

async function jwt(c: Client, uid: string): Promise<void> {
  await c.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
}
const id = async (c: Client, sql: string, p: unknown[] = []) => (await um<{ id: string }>(c, sql, p)).id;

type Fx = { grupo: string; cat: string; cor: string; produto: string; modelo: string };

/** Loja Teste: grupo/categoria/cor, Keywords padrao da loja, usuario comum e UM produto revenda COM card e 1 cor (preco de venda 129,90; sem
 *  titulo/preco anterior/keywords proprios - todos HERDADOS). */
async function prepara(c: Client, comPreco = true): Promise<Fx> {
  await c.query("SET LOCAL lock_timeout = '3s'");
  const base = await semJwt(c, async () => {
    const grupo = await id(c, "INSERT INTO public.grupos_produto (tenant_id, nome) VALUES ($1, 'IMP-E2E grupo') RETURNING id", [T]);
    const cat = await id(c, "INSERT INTO public.categorias_produto (tenant_id, nome, grupo_id) VALUES ($1, 'IMP-E2E cat', $2) RETURNING id", [T, grupo]);
    const cor = await id(c, "INSERT INTO public.cores (tenant_id, nome) VALUES ($1, 'IMP-E2E cor') RETURNING id", [T]);
    await c.query(
      `UPDATE public.tenant_config SET modules = coalesce(modules, '{}'::jsonb) || '{"criacao":true,"produto_acabado":true,"produto_importado":true}'::jsonb,
              keywords = 'moda, estilo' WHERE tenant_id = $1`,
      [T],
    );
    await c.query(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`, [U, `${U}@teste`]);
    await c.query(
      `INSERT INTO public.users (id, tenant_id, email, nome, role) VALUES ($1, $2, $3, 'IMP-E2E', 'user')
       ON CONFLICT (id) DO UPDATE SET tenant_id = excluded.tenant_id`,
      [U, T, `${U}@teste`],
    );
    await c.query(`DELETE FROM public.user_permissions WHERE user_id = $1`, [U]);
    await c.query(
      `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar)
       SELECT $1, $2, p, true, true FROM unnest($3::text[]) p`,
      [U, T, ["importar", P_VAREJO, P_ATAC]],
    );
    return { grupo, cat, cor };
  });
  await jwt(c, U);
  // o produto nasce PELA RPC de importacao (a mesma que a Fase B reusa): revenda + 1 variante de cor
  const cab = { nome: NOME, grupo_id: base.grupo, categoria_id: base.cat, ...(comPreco ? { preco_varejo: "129.9" } : {}) };
  await c.query("SET LOCAL ROLE authenticated");
  const r = (
    await c.query(
      "SELECT public.importar_produto_linha($1::jsonb, $2::jsonb, 'revenda', NULL::uuid, false) AS r",
      [JSON.stringify(cab), JSON.stringify([{ cor_id: base.cor }])],
    )
  ).rows[0].r as { produto_id: string; modelo_id: string; acao: string };
  await c.query("RESET ROLE");
  expect(r.acao).toBe("criado");
  return { ...base, produto: r.produto_id, modelo: r.modelo_id };
}

type Card = {
  preco_venda: string | null; preco_atacado: string | null; preco_anterior: string | null; peso_kg: string | null; comprimento_cm: string | null;
  largura_cm: string | null; altura_cm: string | null; titulo_pagina: string | null; descricao_produto: string | null; keywords: string | null;
  nome: string; ref: string | null; rev: number;
};
const card = (c: Client, m: string) =>
  um<Card>(
    c,
    `SELECT preco_venda::float8::text preco_venda, preco_atacado::float8::text preco_atacado, preco_anterior::float8::text preco_anterior,
            peso_kg::float8::text peso_kg, comprimento_cm::float8::text comprimento_cm, largura_cm::float8::text largura_cm,
            altura_cm::float8::text altura_cm, titulo_pagina, descricao_produto, keywords, nome, ref, rev FROM public.modelos WHERE id = $1`,
    [m],
  );
const fixos = (c: Client, p: string) =>
  um<{ v: string | null; a: string | null }>(c, "SELECT preco_varejo_fixo::float8::text v, preco_atacado_fixo::float8::text a FROM public.produtos_acabados WHERE id = $1", [p]);

/** A planilha do Exportar do produto: o `_exportar_produtos_core` REAL (nivel 2 = "Ate cor") -> matriz com os rotulos do arquivo. */
async function exportarMatriz(c: Client): Promise<CelulaExport[][]> {
  const ret = await semJwt(c, async () =>
    (
      await um<{ j: { colunas: string[]; niveis: Record<string, Record<string, unknown>[]> } }>(
        c,
        "SELECT public._exportar_produtos_core($1::uuid, NULL, NULL, $2::text[], ARRAY['2']::text[], NULL, 0) AS j",
        [T, CAMPOS],
      )
    ).j,
  );
  const linhas = (ret.niveis["2"] ?? []).filter((l) => l.nome === NOME);
  expect(linhas.length).toBeGreaterThanOrEqual(1); // a linha-pai (o produto sem grade nao ganha linha por cor no Export)
  const m = montarMatriz(linhas, ret.colunas, ROT);
  return m;
}

/** Planilha editada: troca a celula `campo` (chave de CAMPOS_EXPORT) em TODAS as linhas de dados (o produto se repete por cor). */
function editar(matriz: CelulaExport[][], mudancas: Record<string, string>): CelulaExport[][] {
  const out = matriz.map((l) => [...l]);
  for (const [key, valor] of Object.entries(mudancas)) {
    const col = out[0].indexOf(ROT.get(key) ?? key);
    expect(col, `coluna ${key} no arquivo`).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < out.length; i++) out[i][col] = valor;
  }
  return out;
}

/** Matriz -> .xlsx em memoria (aba "Ate cor", como o Exportar baixa) lido de volta pelo SheetJS - o mesmo caminho do navegador. */
function workbook(matriz: CelulaExport[][]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(matriz), "Até cor");
  return XLSX.read(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }), { type: "buffer" });
}

/** O fluxo da tela, ate a ANALISE (sem gravar): ler -> lookups -> agregar -> analisarBanco. */
async function analisar(c: Client, matriz: CelulaExport[][], chamadas: ChamadaPg[]) {
  const sb = sbSobrePg(c, chamadas);
  const wb = workbook(matriz);
  const leitura = lerPlanilha(wb);
  expect(leitura.formato).toBe("export");
  const parsed = linhasDoDescritor(leitura, wb, produtoDescriptor);
  const maps = await carregarLookups(sb, produtoDescriptor.lookups);
  const ag = agregar(produtoDescriptor, parsed.linhas, maps);
  await produtoDescriptor.analisarBanco!(sb, ag.entidades);
  const ent = ag.entidades[0]; // a planilha traz UM produto (o nome pode ter sido editado: a identidade e a REF)
  expect(ag.entidades).toHaveLength(1);
  expect(ent, "entidade do produto na analise").toBeTruthy();
  return { sb, ent, entidades: ag.entidades };
}
const alvoDe = (ent: EntidadeAgregada) => {
  expect(ent.decisao?.tipo).toBe("complementar");
  return ent.itensCitados!.find((i) => i.id === (ent.decisao as { alvoId: string }).alvoId)!;
};
const rpcsDeProduto = (ch: ChamadaPg[]) => ch.filter((x) => x.fn === "importar_produto_linha");

describe.skipIf(!ehBancoLocal())("importar Fase B - ponta a ponta (Exportar -> reimportar -> comparar -> gravar)", () => {
  it("(b) P1: reimportar a planilha SEM editar nao muda NADA - titulo/preco anterior/keywords herdados continuam NULL e o rev nao sobe", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const antes = await card(c, fx.modelo);
      expect(antes).toMatchObject({ titulo_pagina: null, preco_anterior: null, keywords: null, preco_venda: "129.9" });

      const matriz = await exportarMatriz(c);
      // o Export traz o EFETIVO (resolvido), nao o NULL gravado: titulo automatico, preco anterior = o proprio preco, keywords = padrao da loja
      const cel = (k: string) => String(matriz[1][matriz[0].indexOf(ROT.get(k)!)] ?? "");
      expect(cel("titulo")).toMatch(/ \| Loja Teste$/);
      expect(Number(cel("preco_anterior"))).toBe(129.9);
      expect(cel("keywords")).toBe("moda, estilo");

      const chamadas: ChamadaPg[] = [];
      const { sb, ent } = await analisar(c, matriz, chamadas);
      // casou o produto JA cadastrado (decisao padrao = complementar com o alvo) e a comparacao diz "nenhuma alteracao"
      const alvo = alvoDe(ent);
      expect(alvo.id).toBe(fx.produto);
      // o EFETIVO foi calculado de verdade (nao caiu no "indisponivel"): titulo = o automatico que o Export trouxe, preco anterior = o preco
      expect(alvo.atual!.titulo_pagina).toEqual({ valor: cel("titulo") });
      expect(Number(alvo.atual!.preco_anterior.valor)).toBe(129.9);
      expect(alvo.atual!.keywords).toEqual({ valor: "moda, estilo" });
      // controle negativo: SEM a regra R3 o cabecalho levaria o valor resolvido (e viraria literal no card) - e' o filtro que protege
      // (keywords igual ao padrao da loja o proprio `resolve` ja neutraliza - `_keywords_padrao`; titulo/preco anterior dependem do filtro R3)
      expect(cabecalhoParaRpc(ent.cabecalho)).toMatchObject({ titulo_pagina: cel("titulo") });
      expect(cabecalhoParaRpc(ent.cabecalho)).toHaveProperty("preco_anterior");
      expect(semAlteracao(compararComAlvo(ent, alvo, produtoDescriptor))).toBe(true);
      expect(camposParaEnviar(compararComAlvo(ent, alvo, produtoDescriptor))).toEqual([]);

      const rep = await importar(sb, produtoDescriptor, [ent], new Map());
      expect(rep.erros).toBe(0);
      // a RPC nao recebeu NENHUMA chave de heranca (so o que e identidade/taxonomia, que nao diverge)
      const env = rpcsDeProduto(chamadas)[0].args._cabecalho as Record<string, unknown>;
      for (const k of ["titulo_pagina", "preco_anterior", "keywords", "descricao_produto", "preco_varejo", "preco_atacado"]) expect(env, k).not.toHaveProperty(k);

      // e o banco ficou IDENTICO: herdados seguem NULL, rev nao subiu, preco fixo intacto
      expect(await card(c, fx.modelo)).toEqual(antes);
      expect(await fixos(c, fx.produto)).toMatchObject({ v: "129.9" });
    });
  });

  it("(a) casa por REF (nome diferente na planilha) e COMPLEMENTA: preco vira FIXO, dims/peso/titulo/descricao/preco anterior gravam, nome nao muda; nao-alteraveis nao vao; reimportar de novo = nada", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c, false); // sem preco: o import traz o primeiro
      const antes = await card(c, fx.modelo);
      expect(antes.ref).toBeTruthy();

      const base = await exportarMatriz(c);
      // a pessoa edita no Excel: preco/atacado/anterior, peso/dimensoes, titulo, descricao - e MEXE no NOME e em colunas SO-LEITURA do Export
      const editada = editar(base, {
        nome: "NOME DIGITADO DIFERENTE", preco_venda: "149,90", preco_atacado: "89,90", preco_anterior: "199,90", peso: "0,45",
        comprimento: "30", largura: "20", altura: "10", titulo: "Titulo Novo | Loja", descricao: "Descricao longa do vestido",
        preco_custo: "5,00", metatag: "metatag nova", custo_previsto: "1,00",
      });

      const chamadas: ChamadaPg[] = [];
      const { sb, ent } = await analisar(c, editada, chamadas);
      const alvo = alvoDe(ent);
      expect(alvo.id).toBe(fx.produto); // casou pela REF, apesar do nome diferente

      // comparacao antes -> depois: so os campos que MUDAM; so-leitura aparecem como "nao alteravel"
      const diff = compararComAlvo(ent, alvo, produtoDescriptor);
      expect(camposParaEnviar(diff).sort()).toEqual(
        ["altura_cm", "comprimento_cm", "descricao_produto", "largura_cm", "modelo_peso_kg", "preco_anterior", "preco_atacado", "preco_varejo", "titulo_pagina"].sort(),
      );
      expect(diff.find((d) => d.campo === "preco_varejo")).toMatchObject({ de: null, para: "149,90", alteravel: true });
      const naoAlt = diff.filter((d) => !d.alteravel).map((d) => d.rotulo);
      expect(naoAlt).toEqual(expect.arrayContaining(["Preço de custo", "Metatag Description", "Custo previsto (peça)"]));
      expect(diff.map((d) => d.campo)).not.toContain("nome");

      const rep = await importar(sb, produtoDescriptor, [ent], new Map());
      expect(rep.erros).toBe(0);
      expect(rep.complementados).toBe(1);

      // banco: preco do COMPRADO = preco FIXO do produto (e o card reflete); demais campos gravados; NOME e REF intactos
      expect(await fixos(c, fx.produto)).toMatchObject({ v: "149.9", a: "89.9" });
      expect(await card(c, fx.modelo)).toMatchObject({
        nome: NOME, ref: antes.ref, preco_venda: "149.9", preco_atacado: "89.9", preco_anterior: "199.9", peso_kg: "0.45",
        comprimento_cm: "30", largura_cm: "20", altura_cm: "10", titulo_pagina: "Titulo Novo | Loja", descricao_produto: "Descricao longa do vestido",
      });
      // so-leitura NUNCA grava: nenhuma chave de custo/metatag foi ao banco
      const env = rpcsDeProduto(chamadas)[0].args._cabecalho as Record<string, unknown>;
      expect(Object.keys(env).filter((k) => /custo|metatag/i.test(k))).toEqual([]);

      // ida-e-volta: exporta de novo (agora com valores PROPRIOS) e reimporta sem editar = nada muda (rev incluso)
      const depois = await card(c, fx.modelo);
      const m2 = await exportarMatriz(c);
      const ch2: ChamadaPg[] = [];
      const a2 = await analisar(c, m2, ch2);
      expect(semAlteracao(compararComAlvo(a2.ent, alvoDe(a2.ent), produtoDescriptor))).toBe(true);
      expect((await importar(a2.sb, produtoDescriptor, [a2.ent], new Map())).erros).toBe(0);
      expect(await card(c, fx.modelo)).toEqual(depois);
      expect(await fixos(c, fx.produto)).toMatchObject({ v: "149.9", a: "89.9" });
    });
  });

  it("(c) edicao parcial: so o campo editado muda; o herdado que NAO foi tocado continua NULL (titulo editado nao arrasta preco anterior/keywords)", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      const { rev: _rev, ...antes } = await card(c, fx.modelo);
      void _rev;
      const editada = editar(await exportarMatriz(c), { descricao: "So a descricao mudou", altura: "12" });
      const chamadas: ChamadaPg[] = [];
      const { sb, ent } = await analisar(c, editada, chamadas);
      expect(camposParaEnviar(compararComAlvo(ent, alvoDe(ent), produtoDescriptor)).sort()).toEqual(["altura_cm", "descricao_produto"]);
      const rep = await importar(sb, produtoDescriptor, [ent], new Map());
      expect(rep.erros).toBe(0);
      expect(await card(c, fx.modelo)).toMatchObject({
        ...antes, descricao_produto: "So a descricao mudou", altura_cm: "12", titulo_pagina: null, preco_anterior: null, keywords: null,
      });
    });
  });

  // ───────────── Fase C, Task 3: shooting por COR gravado pelo canal `shooting_definir` (2º canal do motor) ─────────────
  /** Concede ao usuario do teste o portao de `shooting_definir` (editar `criacao_planejamento` OU `producao_lancamentos`). */
  async function concedePlanejamento(c: Client): Promise<void> {
    await semJwt(c, async () => {
      await c.query(
        `INSERT INTO public.user_permissions (user_id, tenant_id, pagina, pode_ver, pode_editar) VALUES ($1, $2, 'criacao_planejamento', true, true)
         ON CONFLICT DO NOTHING`,
        [U, T],
      );
    });
  }
  /** O Export so emite a linha de COR (onde mora o shooting) quando a variante tem grade: semeia 1 tamanho com quantidade. */
  const comGrade = async (c: Client, modelo: string, ordem: number) =>
    semJwt(c, () => c.query("INSERT INTO public.modelo_grades (modelo_id, variante_numero, grades, grade_total) VALUES ($1, $2, '{\"P\": 5}'::jsonb, 5)", [modelo, ordem]));
  /** `importar_produto_linha` numera a 1a variante com ordem 0 (max+1 sobre -1), mas o cadastro normal (tela do produto) e o `shooting_definir`
   *  (1..1000) usam ordem 1-based: leva o produto semeado ao estado normal antes de exercitar o canal de shooting. */
  const ordemDaCor = async (c: Client, produto: string) => {
    await semJwt(c, () => c.query("UPDATE public.produto_acabado_variantes SET ordem = ordem + 1 WHERE produto_acabado_id = $1 AND ordem = 0", [produto]));
    return ordemDaCorBanco(c, produto);
  };
  const ordemDaCorBanco = async (c: Client, produto: string) =>
    Number((await um<{ o: string }>(c, "SELECT ordem::text o FROM public.produto_acabado_variantes WHERE produto_acabado_id = $1 ORDER BY ordem LIMIT 1", [produto])).o);
  const shootingDoModelo = (c: Client, modelo: string) =>
    um<{ sv: Record<string, { foto?: boolean; data?: string | null }> | null; n: string }>(
      c,
      `SELECT (SELECT q.shooting_variantes FROM public.controle_qualidade q JOIN public.cad d ON d.id = q.cad_id WHERE d.modelo_id = $1 LIMIT 1) AS sv,
              (SELECT count(*)::text FROM public.cad WHERE modelo_id = $1) AS n`,
      [modelo],
    );
  const defineCalls = (ch: ChamadaPg[]) => ch.filter((x) => x.fn === "shooting_definir");

  it("(d) Fase C: produto COM CQ - reimportar o Export com Shooting/Data grava `shooting_variantes` por cor (pela ordem do cadastro); depois, sem editar, NAO chama de novo", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      await concedePlanejamento(c);
      const ordem = await ordemDaCor(c, fx.produto);
      await comGrade(c, fx.modelo, ordem);
      // o card ja tem CAD + CQ (seed como o fluxo real: CQ pendente, sem shooting)
      await semJwt(c, async () => {
        const cad = await id(c, "INSERT INTO public.cad (tenant_id, modelo_id) VALUES ($1, $2) RETURNING id", [T, fx.modelo]);
        await c.query("INSERT INTO public.controle_qualidade (cad_id, tenant_id) VALUES ($1, $2)", [cad, T]);
      });
      expect((await shootingDoModelo(c, fx.modelo)).sv).toEqual({});

      const base = await exportarMatriz(c);
      const editada = editar(base, { shooting_status: "Sim", shooting_data: "05/12/2026" });
      const chamadas: ChamadaPg[] = [];
      const { sb, ent } = await analisar(c, editada, chamadas);
      const rep = await importar(sb, produtoDescriptor, [ent], new Map());
      expect(rep.erros).toBe(0);
      expect(rep.itens[0].avisoShooting).toBeUndefined();
      expect(rep.itens[0].shootingCores).toBe(1);
      // o shooting vai pelo canal proprio (e NAO pelo cabecalho do produto)
      expect(defineCalls(chamadas)).toHaveLength(1);
      expect(defineCalls(chamadas)[0].args).toEqual({ _modelo_id: fx.modelo, _por_variante: { [ordem]: { foto: true, data: "2026-12-05" } } });
      expect(JSON.stringify(rpcsDeProduto(chamadas)[0].args._cabecalho)).not.toMatch(/shooting/i);
      // banco: gravado por cor, pela ordem do cadastro
      expect((await shootingDoModelo(c, fx.modelo)).sv).toEqual({ [ordem]: { foto: true, data: "2026-12-05" } });

      // ida-e-volta: exporta de novo (agora com o shooting gravado) e reimporta sem editar = shooting_definir NAO e chamado; banco igual
      const m2 = await exportarMatriz(c);
      const ch2: ChamadaPg[] = [];
      const a2 = await analisar(c, m2, ch2);
      const rep2 = await importar(a2.sb, produtoDescriptor, [a2.ent], new Map());
      expect(rep2.erros).toBe(0);
      expect(defineCalls(ch2)).toHaveLength(0);
      expect(rep2.itens[0].avisoShooting).toBeUndefined();
      expect((await shootingDoModelo(c, fx.modelo)).sv).toEqual({ [ordem]: { foto: true, data: "2026-12-05" } });
    });
  });

  it("(e) Fase C: produto SEM CQ - o item e GRAVADO (produto complementado) + aviso do shooting; nada de shooting_definir; nenhum CAD/CQ criado", async () => {
    await withTx(async (c) => {
      const fx = await prepara(c);
      await concedePlanejamento(c);
      await comGrade(c, fx.modelo, await ordemDaCor(c, fx.produto));
      const base = await exportarMatriz(c);
      const editada = editar(base, { shooting_status: "Sim", shooting_data: "05/12/2026", descricao: "Descricao com shooting sem CQ" });
      const chamadas: ChamadaPg[] = [];
      const { sb, ent } = await analisar(c, editada, chamadas);
      const rep = await importar(sb, produtoDescriptor, [ent], new Map());
      expect(rep.erros).toBe(0);
      expect(rep.itens[0].status).toBe("complementado"); // o produto gravou
      expect(rep.itens[0].avisoShooting).toBe("shooting ignorado: sem Controle de Qualidade");
      expect(rep.itens[0].shootingCores).toBeUndefined();
      expect(defineCalls(chamadas)).toHaveLength(0);
      expect(await card(c, fx.modelo)).toMatchObject({ descricao_produto: "Descricao com shooting sem CQ" });
      const s = await shootingDoModelo(c, fx.modelo);
      expect(s).toEqual({ sv: null, n: "0" }); // sem CAD/CQ: nada criado pelo canal de shooting
    });
  });
});
