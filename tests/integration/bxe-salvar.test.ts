// "Salvar a Explosão depois de enviada refaz a baixa" — Task 1, migration 20261231700000 (Deploy B; plano docs/superpowers/plans/2026-12-18-baixa-salvar-explosao-enviada.md, D1–D8, RF-1…RF-10).
// Tudo em BEGIN…ROLLBACK (withTx), SÓ na cópia local; a migration entra pelo `aplicaBxe` (Auditoria até a 620000 → loss ≤ 440000 → 700000; mig-txn: sem BEGIN/COMMIT, NUNCA \i).
// Rodar UM arquivo por vez (banco-b5.sh). `BXE_VERMELHO=1` deixa a 700000 de fora (os testes de comportamento têm de FALHAR com o texto do 64º).
// Usuário COMUM com editar `producao_explosao` (papel authenticated, como o PostgREST). Os casos da fixture compartilhada (tests/fixtures/explosao-baixa-casos.ts) rodam contra `salvar_explosao` de verdade.
import { describe, it, expect } from "vitest";
import { hasDb, ehBancoLocal, withTx, um, TENANT_TESTE as T } from "./db";
import { aplicaBxe } from "./bxe-helpers";
import {
  chama, falha, ok, preparo, usuarios, comoQuem, montaProduto, payloadDe, salva, estado, rev, foto, conta, baixadoPorVariante,
  auditoriaExplosao, soBaixa, enviadoDeVerdade, G_TEC, P_ESTAVEL, U_COMUM, U_LEITOR, type Prod,
} from "./bxe-fixture";
import { CASOS_BAIXA, ANTES_PADRAO, IGUAL_AO_PADRAO, type CasoBaixa, type Gravado } from "../fixtures/explosao-baixa-casos";

const RODA = hasDb && ehBancoLocal();

/** Prepara a txn: a migration (e o que ela exige) + os 2 usuários + o JWT do COMUM. */
async function pronto(c: import("pg").Client) {
  await aplicaBxe(c);
  await usuarios(c);
}
const semDiferenca = (cores: any[]) => cores.every((x) => Math.abs(Number(x.diferenca)) < 0.001);

// ======================================================================================================================================
// 1 · A fixture compartilhada contra o banco (RF-1, RF-2, RF-4): o veredito "muda a baixa?" é o do SQL
// ======================================================================================================================================
// Os casos que mudam o MAPA por tamanho pelo payload NÃO se aplicam à `salvar_explosao`: o gravador de insumo (`_salvar_explosao_etiqueta_enviar_core`) não escreve `enviar_por_tamanho` (decisão do coordenador:
// a Explosão NÃO passa a gravar o mapa e as `_core` não mudam). Para eles a comparação é provada DIRETO na foto (`_explosao_baixa_foto`), sem passar por `salvar_explosao` — ver o bloco "mapa por tamanho" mais abaixo.
const comMapaNoPayload = (c: CasoBaixa) => c.rascunho.insumosPorTamanho !== undefined;
// M-2 (rodada 1 da revisão): na METRAGEM vazio e 0 são iguais (a tela coage vazio a 0; salvar sem mexer não pode pedir confirmação). O caso "tecido: gravado NULL e payload 0" da fixture já diz `muda: false`
// (o coordenador a atualizou junto com a 700000); o laço abaixo prova esse veredito no banco, como o de todos os outros casos.
const CASOS_SALVAR = CASOS_BAIXA.filter((c) => !comMapaNoPayload(c));
const CASOS_MAPA = CASOS_BAIXA.filter(comMapaNoPayload);

describe.skipIf(!RODA)("700000 — a fixture (CASOS_BAIXA) contra salvar_explosao em produto JÁ enviado", () => {
  for (const caso of CASOS_SALVAR) {
    it(caso.nome, async () => {
      await withTx(async (c) => {
        await pronto(c);
        const p = await montaProduto(c, caso.antes);
        const pay = payloadDe(p, caso.rascunho);
        const antes = await estado(c, p);

        // (1) _enviar = false
        const r1 = await salva(c, p, pay, false);
        if (!caso.muda) {
          const r = ok(r1)[0].r;
          expect(r.baixa, "sem mudança: nada refeito").toEqual({ refeita: false, mudou: false });
          expect((await estado(c, p)).livro, "SEM refazer a baixa: o livro fica como estava").toEqual(antes.livro);
          expect(soBaixa(await auditoriaExplosao(c, p)), "SEM registro de baixa").toHaveLength(0);
        } else {
          const f = falha(r1);
          expect(f.code).toBe("P0001");
          // número → vazio: o 64º (I3) diz `explosao_esvaziar_enviado`; qualquer outra mudança de estoque: `explosao_muda_baixa`
          expect(f.msg).toMatch(caso.esvazia.length ? /^(explosao_esvaziar_enviado|explosao_muda_baixa)/ : /^explosao_muda_baixa/);
          expect(await estado(c, p), "a recusa não deixa NADA gravado (nem o que as 3 `_core` já tinham escrito)").toEqual(antes);
          expect(soBaixa(await auditoriaExplosao(c, p))).toHaveLength(0);
        }

        // (2) _enviar = true (a confirmação)
        const meio = await estado(c, p);
        const r2 = await salva(c, p, pay, true);
        if (!caso.confirmaPassa) {
          const f = falha(r2);
          expect(f.code).toBe("P0001");
          // linha que JÁ estava vazia e ninguém tocou (esvazia = []) também é recusada: o portão olha o estado DEPOIS, não o que mudou
          expect(f.msg).toMatch(caso.esvazia.length ? /^(explosao_sem_conferencia|explosao_esvaziar_enviado)/ : /^explosao_sem_conferencia/);
          expect(await estado(c, p), "sem conferência a txn inteira volta").toEqual(meio);
          expect(soBaixa(await auditoriaExplosao(c, p))).toHaveLength(0);
          return;
        }
        const r = ok(r2)[0].r;
        expect(r.baixa).toEqual({ refeita: true, mudou: caso.muda });
        expect(Object.keys(r).sort(), "as chaves de hoje seguem + baixa").toEqual(["baixa", "cad_id", "deficit", "rev"]);
        expect(semDiferenca(await conta(c, p.cad)), "depois de confirmar, a metragem enviada fecha com baixa + falta").toBe(true);
        const aud = await auditoriaExplosao(c, p);
        const nossos = soBaixa(aud);
        expect(nossos, "UM registro da baixa").toHaveLength(1);
        expect(nossos[0].verbo).toBe(caso.muda ? "alterou_baixa" : "refez_baixa");
        expect(aud, "UM registro, não dois: o 'Editou Explosão' do 64º some em produto já enviado").toHaveLength(1);
      });
    });
  }

  it("a fixture tem os casos que o plano pede (nada, tecido, aviamento, insumo, por tamanho, vazio × 0, só folhas, vários blocos)", () => {
    expect(CASOS_BAIXA.length).toBeGreaterThanOrEqual(60);
    expect(CASOS_SALVAR.length + CASOS_MAPA.length).toBe(CASOS_BAIXA.length);
    expect(CASOS_MAPA.length, "casos com mapa no payload").toBeGreaterThan(0);
  });
});

// ======================================================================================================================================
// 1b · O mapa por tamanho (D3: "a enviar por linha de insumo E por tamanho") — provado na FOTO, sem passar pelo gravador
// ======================================================================================================================================
describe.skipIf(!RODA)("700000 — mapa por tamanho: a foto (`_explosao_baixa_foto`) muda quando o total OU o mapa muda (os gravadores não escrevem o mapa)", () => {
  it("o gravador de insumo NÃO escreve `enviar_por_tamanho` (a Explosão não passa a gravar o mapa): mandar a chave no payload não muda nada", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await montaProduto(c, ANTES_PADRAO);
      const antes = await estado(c, p);
      const pay = payloadDe(p, IGUAL_AO_PADRAO);
      pay.etiquetas = pay.etiquetas.map((e: any) => ({ ...e, enviar_por_tamanho: { P: 1, M: 2 } }));
      ok(await salva(c, p, pay, false));
      expect((await estado(c, p)).insumos, "o mapa gravado segue o mesmo").toEqual(antes.insumos);
    });
  });

  for (const caso of CASOS_MAPA) {
    it(caso.nome, async () => {
      await withTx(async (c) => {
        await pronto(c);
        const p = await montaProduto(c, caso.antes);
        const f0 = await foto(c, p.cad);
        // o que um gravador do mapa faria: grava o total (regra das 2 casas, negativo = 0) e o MAPA do rascunho (null/{} limpa; o mapa vira o novo mapa INTEIRO; só vale se vier)
        for (const [chave, row] of Object.entries(p.e)) {
          const total = caso.rascunho.insumos[chave];
          const temTotal = chave in caso.rascunho.insumos;
          const mapa = caso.rascunho.insumosPorTamanho?.[chave];
          const temMapa = caso.rascunho.insumosPorTamanho !== undefined && chave in caso.rascunho.insumosPorTamanho;
          await preparo(c, async () => {
            if (temTotal) {
              await c.query(`update public.cad_etiquetas set quantidade_enviar = case when $2::numeric is null then null else round(greatest($2::numeric, 0), 2) end where id = $1`, [row.id, total]);
            }
            if (temMapa) {
              await c.query(
                `update public.cad_etiquetas set enviar_por_tamanho = coalesce((select jsonb_object_agg(k, round(v::numeric, 2)) from jsonb_each_text($2::jsonb) as t(k, v)), '{}'::jsonb) where id = $1`,
                [row.id, JSON.stringify(mapa ?? {})]);
            }
          });
        }
        const f1 = await foto(c, p.cad);
        const mudouFoto = JSON.stringify(f0) !== JSON.stringify(f1);
        // jsonb: a comparação de verdade é a do banco (`IS DISTINCT FROM`: numeric por valor, ordem das chaves não conta)
        const distinto = (await um<{ d: boolean }>(c, `select $1::jsonb is distinct from $2::jsonb d`, [JSON.stringify(f0), JSON.stringify(f1)])).d;
        expect(distinto, `a foto antes × depois tem de dizer muda = ${caso.muda}`).toBe(caso.muda);
        void mudouFoto;
        // só os insumos mudam nestes casos (o resto do produto é o padrão)
        const mexidas = Object.keys(f1).filter((k) => JSON.stringify(f0[k]) !== JSON.stringify(f1[k]) && JSON.stringify(f0[k]?.m ?? f0[k]) !== JSON.stringify(f1[k]?.m ?? f1[k]));
        for (const k of mexidas) expect(k.startsWith("i:"), `só chaves de insumo podem mudar (mudou ${k})`).toBe(true);
      });
    });
  }

  it("a foto: vazio ≠ 0, tecido só da cor, aviamento por GRUPO (soma), insumo = {v, m}; folhas e linha sem cor não entram", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await montaProduto(c, ANTES_PADRAO);
      const f = await foto(c, p.cad);
      expect(Object.keys(f).filter((k) => k.startsWith("t:")).sort()).toEqual([`t:${p.v.v1.ctv}`, `t:${p.v.v2.ctv}`].sort());
      expect(Number(f[`t:${p.v.v1.ctv}`])).toBe(100);
      const kA2 = `a:${p.a.a2.avi}|`;
      expect(Number(f[kA2]), "par repetido [10, 0] = grupo 10").toBe(10);
      expect(Number(f[`a:${p.a.a4.avi}|`]), "par repetido [5, 5] = grupo 10").toBe(10);
      expect(f[`i:${p.e.e3.id}`]).toEqual({ v: 200, m: { P: 50, M: 100, G: 50 } });
      expect(f[`i:${p.e.e1.id}`]).toEqual({ v: 300, m: {} });
      // vazio ≠ 0
      await preparo(c, () => c.query(`update public.cad_etiquetas set quantidade_enviar = null where id = $1`, [p.e.e2.id]));
      expect((await foto(c, p.cad))[`i:${p.e.e2.id}`]).toEqual({ v: null, m: {} });
      // folhas não contam; grupo todo NULL = null
      await preparo(c, async () => {
        await c.query(`update public.cad_tecido_variantes set quantidade_folhas = 99 where id = $1`, [p.v.v1.ctv]);
        await c.query(`update public.cad_aviamentos set quantidade_separar = null where id = any($1::uuid[])`, [p.a.a2.rows]);
      });
      const f2 = await foto(c, p.cad);
      expect(Number(f2[`t:${p.v.v1.ctv}`])).toBe(100);
      expect(f2[kA2]).toBeNull();
    });
  });
});

describe.skipIf(!RODA)("700000 — mapa por tamanho com valor nulo (`{\"P\": null}`): a foto normaliza, o portão do 64º conta como conferência", () => {
  it("a foto guarda só tamanho com valor NUMÉRICO, em centavos: `{P: null}` = `{}`, `{P: 0}` ≠ `{}`, texto some, 10,004 = 10; a ordem das chaves não conta", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await montaProduto(c, ANTES_PADRAO);
      const k = `i:${p.e.e1.id}`;
      const com = async (mapa: unknown) => {
        await preparo(c, () => c.query(`update public.cad_etiquetas set enviar_por_tamanho = $2::jsonb where id = $1`, [p.e.e1.id, JSON.stringify(mapa)]));
        return (await foto(c, p.cad))[k];
      };
      expect((await com({})).m).toEqual({});
      expect((await com({ P: null })).m, "valor nulo = tamanho que não existe").toEqual({});
      expect((await com({ P: "abc", M: null })).m, "texto também").toEqual({});
      expect((await com({ P: 0 })).m, "tamanho 0 existe: é diferente de ausente").toEqual({ P: 0 });
      expect((await com({ P: 10.004, M: 5 })).m, "centavos: 10,004 vira 10").toEqual({ P: 10, M: 5 });
      const distinto = async (a: unknown, b: unknown) => {
        await com(a);
        const fa = await foto(c, p.cad);
        await com(b);
        const fb = await foto(c, p.cad);
        return (await um<{ d: boolean }>(c, `select $1::jsonb is distinct from $2::jsonb d`, [JSON.stringify(fa), JSON.stringify(fb)])).d;
      };
      expect(await distinto({ P: null }, {}), "`{P: null}` e `{}` NÃO são mudança").toBe(false);
      expect(await distinto({ P: 0 }, {}), "tamanho 0 × sem tamanho é mudança").toBe(true);
      expect(await distinto({ P: 10, M: 5 }, { M: 5.0, P: 10.001 }), "ordem das chaves e meio milésimo não contam").toBe(false);
    });
  });

  it("o portão do 64º (`_explosao_exige_conferencia`): o insumo sem total com mapa `{P: null}` JÁ é conferência (o envio passa); com mapa `{}` (nenhuma chave) é vazio e o envio é recusado", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const g: Gravado = { ...G_TEC, insumos: [{ chave: "e1", enviar: null, porTamanho: null }] };
      const p = await montaProduto(c, g);
      const pay = payloadDe(p, { ...P_ESTAVEL, insumos: { e1: null } });
      expect(falha(await salva(c, p, pay, true)).msg, "mapa sem nenhuma chave = vazio").toMatch(/^explosao_sem_conferencia/);
      await preparo(c, () => c.query(`update public.cad_etiquetas set enviar_por_tamanho = '{"P": null}'::jsonb where id = $1`, [p.e.e1.id]));
      const r = ok(await salva(c, p, pay, true))[0].r;
      expect(r.baixa, "a foto vê o mesmo mapa antes e depois: não é mudança de quantidade").toEqual({ refeita: true, mudou: false });
      expect((await estado(c, p)).insumos[0].m, "a Explosão não grava o mapa: segue `{P: null}`").toEqual({ P: null });
    });
  });
});

// ======================================================================================================================================
// 2 · RF-1/RF-2/RF-4/RF-5/RF-6/RF-9: comportamento ponta a ponta com o livro de verdade
// ======================================================================================================================================
const mudaV1 = (p: Prod, m: number) => payloadDe(p, { ...P_ESTAVEL, tecido: { v1: { metragem: m, folhas: 10 } } });
const mudaA1 = (p: Prod, q: number | null, fmt = true) => payloadDe(p, { ...P_ESTAVEL, aviamentos: { a1: q } }, fmt);
const mudaE1 = (p: Prod, q: number | null) => payloadDe(p, { ...P_ESTAVEL, insumos: { e1: q } });
describe.skipIf(!RODA)("700000 — RF-1 sem mudança = nada", () => {
  it("Salvar igual com `_enviar = false`: nenhuma linha nova no livro (os MESMOS ids), nenhum registro, `baixa = {refeita:false, mudou:false}`", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const antes = await estado(c, p);
      expect(antes.livro.length).toBeGreaterThan(0);
      const r = ok(await salva(c, p, mudaV1(p, 100), false))[0].r;
      expect(r.baixa).toEqual({ refeita: false, mudou: false });
      expect((await estado(c, p)).livro).toEqual(antes.livro);
      expect(soBaixa(await auditoriaExplosao(c, p))).toHaveLength(0);
    });
  });

  it("Salvar igual com `_enviar = true`: o livro é REFEITO (ids novos, mesma soma), UM registro `refez_baixa` (sem mudança de quantidade)", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const antes = await estado(c, p);
      const r = ok(await salva(c, p, mudaV1(p, 100), true))[0].r;
      expect(r.baixa).toEqual({ refeita: true, mudou: false });
      const depois = await estado(c, p);
      expect(depois.livro.map((x: any) => x.id)).not.toEqual(antes.livro.map((x: any) => x.id));
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 100, [p.v.v2.variante]: 50 });
      const nossos = soBaixa(await auditoriaExplosao(c, p));
      expect(nossos.map((x) => x.verbo)).toEqual(["refez_baixa"]);
      expect(nossos[0].descricao).toBe("Refez a baixa de estoque");
    });
  });

  it("produto NÃO enviado: tudo igual a hoje — `_enviar = false` salva qualquer mudança, o 1º envio não ganha registro novo, o retorno traz `baixa` (refeita só no 1º envio)", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await montaProduto(c, G_TEC, { enviado: false });
      // o "Editou Explosão" do 64º registra o que muda em "a separar/a enviar" (a foto `_explosao_foto` não vê a metragem): por isso o aviamento
      const r1 = ok(await salva(c, p, mudaA1(p, 25), false))[0].r;
      expect(r1.baixa).toEqual({ refeita: false, mudou: false });
      expect((await estado(c, p)).aviamentos[0].q).toBe("25.00");
      const aud = await auditoriaExplosao(c, p);
      expect(soBaixa(aud), "nenhum registro de baixa").toHaveLength(0);
      expect(aud, "o 'Editou Explosão' do 64º segue (1 registro)").toHaveLength(1);
      const r2 = ok(await salva(c, p, mudaV1(p, 120), true))[0].r;
      expect(r2.baixa).toEqual({ refeita: true, mudou: false });
      expect(soBaixa(await auditoriaExplosao(c, p)), "o 1º envio: 'Enviou para PCP' já sai do gatilho, sem registro novo").toHaveLength(0);
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 120, [p.v.v2.variante]: 50 });
    });
  });
});

describe.skipIf(!RODA)("700000 — RF-2 porta fechada (metragem, aviamento, insumo) e as 3 estreitas", () => {
  for (const [nome, mk] of [["metragem", (p: Prod) => mudaV1(p, 130)], ["aviamento", (p: Prod) => mudaA1(p, 26)], ["insumo", (p: Prod) => mudaE1(p, 350)]] as const) {
    it(`mudar ${nome} em produto enviado com \`_enviar = false\` → P0001 explosao_muda_baixa e NADA grava (nem registro)`, async () => {
      await withTx(async (c) => {
        await pronto(c);
        const p = await enviadoDeVerdade(c);
        const antes = await estado(c, p);
        const f = falha(await salva(c, p, mk(p), false));
        expect(f.code).toBe("P0001");
        expect(f.msg).toMatch(/^explosao_muda_baixa/);
        expect(f.msg).toMatch(/^[\x20-\x7e]*$/);
        expect(await estado(c, p)).toEqual(antes);
        expect((await auditoriaExplosao(c, p)).length).toBe(0);
      });
    });
  }

  it("a confirmação (`_enviar = true`) com mudança: grava, refaz o livro e registra `alterou_baixa`", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const r = ok(await salva(c, p, mudaV1(p, 130), true))[0].r;
      expect(r.baixa).toEqual({ refeita: true, mudou: true });
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 130, [p.v.v2.variante]: 50 });
      expect(soBaixa(await auditoriaExplosao(c, p)).map((x) => x.verbo)).toEqual(["alterou_baixa"]);
    });
  });

  const NARROW = [
    ["salvar_explosao_metragem", (p: Prod) => `select public.salvar_explosao_metragem($1::uuid, '[]'::jsonb, $2::integer)`],
    ["salvar_explosao_aviamento_separar", (p: Prod) => `select public.salvar_explosao_aviamento_separar($1::uuid, '[]'::jsonb, $2::integer)`],
    ["salvar_explosao_etiqueta_enviar", (p: Prod) => `select public.salvar_explosao_etiqueta_enviar($1::uuid, '[]'::jsonb, $2::integer)`],
  ] as const;
  for (const [nome, sql] of NARROW) {
    it(`${nome}: produto JÁ enviado → P0001 explosao_use_salvar (com ou sem versão); produto não enviado segue como hoje`, async () => {
      await withTx(async (c) => {
        await pronto(c);
        const env = await enviadoDeVerdade(c);
        const antes = await estado(c, env);
        // role null: duas das 3 têm EXECUTE fechado desde a 420000 (só service_role); o que importa aqui é o corpo
        for (const rb of [await rev(c, env.cad), null]) {
          const f = falha(await chama(c, sql(env), [env.cad, rb], null));
          expect(f.code).toBe("P0001");
          expect(f.msg).toMatch(/^explosao_use_salvar/);
          expect(f.msg).toMatch(/^[\x20-\x7e]*$/);
        }
        expect(await estado(c, env)).toEqual(antes);
        const novo = await montaProduto(c, G_TEC, { enviado: false });
        ok(await chama(c, sql(novo), [novo.cad, null], null));
      });
    });

    it(`${nome}: a recusa vem DEPOIS da checagem de existência/loja (D8) — outra loja e produto inexistente dão a mensagem de sempre, não 'explosao_use_salvar'`, async () => {
      await withTx(async (c) => {
        await pronto(c);
        // produto ENVIADO de outra loja
        const outro = await preparo(c, async () => {
          const t = (await um<{ id: string }>(c, `select id from public.tenants where id <> $1 order by id limit 1`, [T])).id;
          const m = (await um<{ id: string }>(c, `insert into public.modelos (tenant_id, nome) values ($1, 'ITEST-BXE outra loja') returning id`, [t])).id;
          const k = (await um<{ id: string }>(c, `insert into public.cad (tenant_id, modelo_id, enviado_corte, status_corte) values ($1, $2, true, 'enviado') returning id`, [t, m])).id;
          return k;
        });
        const f1 = falha(await chama(c, sql({} as Prod), [outro, null], null));
        expect(f1.msg).not.toMatch(/explosao_use_salvar/);
        expect(f1.msg).toMatch(/Sem permiss/);
        const f2 = falha(await chama(c, sql({} as Prod), ["00000000-0000-4000-8000-00000000f00d", null], null));
        expect(f2.msg).not.toMatch(/explosao_use_salvar/);
        expect(f2.msg).toMatch(/CAD n/);
      });
    });
  }
});

describe.skipIf(!RODA)("700000 — RF-3 falta: aumentar além do saldo, diminuir, falta completada pelo sistema não dobra", () => {
  it("aumentar além do saldo baixa o que há e anota a falta; diminuir recalcula (falta some); completar pelo sistema e reenviar NÃO dobra a baixa", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const g: Gravado = { tecido: [{ chave: "v1", metragem: 50, folhas: 5 }], aviamentos: [{ chave: "a1", linhas: [20] }], insumos: [{ chave: "e1", enviar: 300, porTamanho: null }] };
      const p = await enviadoDeVerdade(c, g, { estoque: { v1: 60 } });
      const deficit = async () => (await um<{ d: any }>(c, `select deficit_corte d from public.cad where id = $1`, [p.cad])).d;
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 50 });
      expect(await deficit()).toBeNull();
      // aumenta para 100 com saldo 60: baixa 60, falta 40
      const r1 = ok(await salva(c, p, mudaV1(p, 100), true))[0].r;
      expect(r1.baixa).toEqual({ refeita: true, mudou: true });
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 60 });
      expect(Number((await deficit())[0].deficit)).toBe(40);
      expect(semDiferenca(await conta(c, p.cad))).toBe(true);
      // diminui para 55: baixa 55, sem falta (o déficit é recalculado)
      ok(await salva(c, p, mudaV1(p, 55), true));
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 55 });
      expect(await deficit()).toBeNull();
      // volta a 100 (falta 40) e chega mais tecido: o sistema COMPLETA a falta
      ok(await salva(c, p, mudaV1(p, 100), true));
      expect(Number((await deficit())[0].deficit)).toBe(40);
      await preparo(c, async () => {
        await c.query(`update public.ocs_tecido_itens set quantidade_recebida = 200, quantidade_pedida = 200 where variante_tecido_id = $1`, [p.v.v1.variante]);
        await c.query(`select public._completar_deficit_corte_variante($1::uuid, $2::uuid)`, [T, p.v.v1.variante]);
      });
      expect(await deficit()).toBeNull();
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 100 });
      // reenviar (Salvar confirmado sem mudar nada): NÃO dobra
      const r3 = ok(await salva(c, p, mudaV1(p, 100), true))[0].r;
      expect(r3.baixa).toEqual({ refeita: true, mudou: false });
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 100 });
      expect(semDiferenca(await conta(c, p.cad))).toBe(true);
    });
  });
});

describe.skipIf(!RODA)("700000 — RF-5 duas pessoas (versão) e a versão obrigatória em produto enviado", () => {
  it("dois Salvar com a MESMA versão: o segundo recebe P0409 (conflito_versao) e nada grava", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const r0 = await rev(c, p.cad);
      ok(await salva(c, p, mudaV1(p, 130), true, r0));
      expect(await rev(c, p.cad), "o 1º Salvar subiu a versão").toBeGreaterThan(r0);
      const antes = await estado(c, p);
      const f = falha(await salva(c, p, mudaV1(p, 140), true, r0));
      expect(f.code).toBe("P0409");
      expect(f.msg).toMatch(/conflito_versao/);
      expect(await estado(c, p)).toEqual(antes);
    });
  });

  it("produto enviado SEM versão (`_rev_base` nulo): P0001 explosao_rev_obrigatoria e nada grava; produto não enviado com versão nula segue como hoje", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const antes = await estado(c, p);
      const f = falha(await salva(c, p, mudaV1(p, 100), false, null));
      expect(f.code).toBe("P0001");
      expect(f.msg).toMatch(/^explosao_rev_obrigatoria/);
      expect(f.msg).toMatch(/^[\x20-\x7e]*$/);
      expect(await estado(c, p)).toEqual(antes);
      const novo = await montaProduto(c, G_TEC, { enviado: false });
      ok(await salva(c, novo, mudaV1(novo, 110), false, null));
    });
  });

  it("a trava do corte da loja é tomada JÁ no Salvar de produto enviado (mesmo sem confirmar) — e NÃO em produto que nunca foi enviado (D4)", async () => {
    const chaveTomada = async (c: import("pg").Client) =>
      (await um<{ t: boolean }>(c,
        `select exists(select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
                        and (((classid::bigint << 32) | objid::bigint) = hashtext('corte_tenant:' || $1::text)::bigint)) t`, [T])).t;
    await withTx(async (c) => {
      await pronto(c);
      const novo = await montaProduto(c, G_TEC, { enviado: false });
      ok(await salva(c, novo, mudaV1(novo, 110), false));
      expect(await chaveTomada(c), "não enviado e sem confirmar: sem a trava do corte").toBe(false);
    });
    await withTx(async (c) => {
      await pronto(c);
      const env = await montaProduto(c, G_TEC, { enviado: true });
      ok(await salva(c, env, mudaV1(env, 100), false));
      expect(await chaveTomada(c), "enviado: a trava do corte vem antes da versão do produto (a ordem do Reverter)").toBe(true);
    });
  });
});

describe.skipIf(!RODA)("700000 — RF-6 a peça teste do mesmo tecido não muda com o refazer", () => {
  it("linhas `peca_teste` (sem cad_id) ficam intactas quando o Salvar refaz a baixa", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const item = (await um<{ id: string }>(c, `select id from public.ocs_tecido_itens where variante_tecido_id = $1`, [p.v.v1.variante])).id;
      const pt = await preparo(c, async () =>
        (await um<{ id: string }>(c,
          `insert into public.estoque_tecido_baixas (tenant_id, cad_id, variante_tecido_id, oc_tecido_item_id, quantidade, origem) values ($1, null, $2, $3, 7, 'peca_teste') returning id`,
          [T, p.v.v1.variante, item])).id);
      const linha = async () => (await c.query(`select id, quantidade::text q, variante_tecido_id v, oc_tecido_item_id i, created_at from public.estoque_tecido_baixas where id = $1`, [pt])).rows;
      const antes = await linha();
      ok(await salva(c, p, mudaV1(p, 120), true));
      expect(await linha()).toEqual(antes);
      ok(await salva(c, p, mudaV1(p, 120), true));
      expect(await linha()).toEqual(antes);
      expect(Number((await um<{ n: string }>(c, `select count(*)::text n from public.estoque_tecido_baixas where origem = 'peca_teste' and variante_tecido_id = $1`, [p.v.v1.variante])).n)).toBe(1);
    });
  });
});

describe.skipIf(!RODA)("700000 — RF-7 registro obrigatório: se o registro falhar, a baixa não muda", () => {
  const trava = (c: import("pg").Client) =>
    preparo(c, () => c.query(`alter table public.audit_log add constraint bxe_so_teste check (verbo is null or verbo not in ('alterou_baixa', 'refez_baixa'))`));

  it("erro forçado SÓ no registro `alterou_baixa`/`refez_baixa`: P0001 auditoria_obrigatoria e a baixa fica como estava", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      await trava(c);
      const antes = await estado(c, p);
      const f = falha(await salva(c, p, mudaV1(p, 130), true));
      expect(f.code).toBe("P0001");
      expect(f.msg).toMatch(/^auditoria_obrigatoria: cad/);
      expect(await estado(c, p), "nem o livro, nem a metragem, nem a versão mudam").toEqual(antes);
      // só reenviar (sem mudar quantidade) também é registrado e também falha
      const f2 = falha(await salva(c, p, mudaV1(p, 100), true));
      expect(f2.msg).toMatch(/^auditoria_obrigatoria: cad/);
      expect(await estado(c, p)).toEqual(antes);
    });
  });

  it("o Salvar que NÃO mexe na baixa (`_enviar = false`, sem mudança) e o 1º envio (sem registro novo) seguem passando com o defeito no registro", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const env = await enviadoDeVerdade(c);
      const novo = await montaProduto(c, G_TEC, { enviado: false });
      await trava(c);
      ok(await salva(c, env, mudaV1(env, 100), false));
      ok(await salva(c, novo, mudaV1(novo, 100), true));
    });
  });

  it("o Reenviar antigo (`baixar_estoque_tecido_corte`) em produto enviado também registra de forma crítica", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      await trava(c);
      const antes = await estado(c, p);
      const f = falha(await chama(c, `select public.baixar_estoque_tecido_corte($1::uuid, $2::integer)`, [p.cad, await rev(c, p.cad)]));
      expect(f.msg).toMatch(/^auditoria_obrigatoria: cad/);
      expect(await estado(c, p)).toEqual(antes);
    });
  });
});

describe.skipIf(!RODA)("700000 — RF-8 passou do corte: passa e o registro guarda a situação do produto", () => {
  it("serviço lançado + CQ Pré e Pós confirmados + produto lançado: o Salvar confirmado passa e 'Situação do produto' lista tudo", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      await preparo(c, async () => {
        await c.query(`insert into public.producao_terceirizados (cad_id, tenant_id) values ($1, $2)`, [p.cad, T]);
        await c.query(`insert into public.controle_qualidade (cad_id, tenant_id, status, status_pos) values ($1, $2, 'confirmado', 'confirmado')`, [p.cad, T]);
        await c.query(`update public.modelos set lancado = true where id = $1`, [p.modelo]);
      });
      ok(await salva(c, p, mudaV1(p, 130), true));
      const [reg] = soBaixa(await auditoriaExplosao(c, p));
      expect(reg.dados["Situação do produto"]).toEqual({ de: null, para: "serviço lançado, CQ Pré confirmado, CQ Pós confirmado, produto lançado" });
    });
  });

  it("só o que é verdade entra; produto sem nada disso não ganha a linha", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      ok(await salva(c, p, mudaV1(p, 130), true));
      expect(soBaixa(await auditoriaExplosao(c, p))[0].dados["Situação do produto"]).toBeUndefined();
      await preparo(c, () => c.query(`insert into public.controle_qualidade (cad_id, tenant_id, status, status_pos) values ($1, $2, 'confirmado', 'pendente')`, [p.cad, T]));
      ok(await salva(c, p, mudaV1(p, 140), true));
      const regs = soBaixa(await auditoriaExplosao(c, p));
      expect(regs).toHaveLength(2);
      // (os 2 registros têm o MESMO created_at: now() é o início da txn; a ordem entre eles não vale — procura pelo conteúdo)
      expect(regs.filter((r) => r.dados["Situação do produto"]).map((r) => r.dados["Situação do produto"].para)).toEqual(["CQ Pré confirmado"]);
    });
  });
});

describe.skipIf(!RODA)("700000 — RF-9 aba velha (site antigo, sem `fmt`) e o Reenviar antigo", () => {
  it("payload SEM `fmt` com mudança em produto enviado e `_enviar = false`: recusa legível (explosao_muda_baixa) e nada grava", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const antes = await estado(c, p);
      const f = falha(await salva(c, p, mudaA1(p, 25, false), false));
      expect(f.code).toBe("P0001");
      expect(f.msg).toMatch(/^explosao_muda_baixa/);
      expect(await estado(c, p)).toEqual(antes);
    });
  });

  it("aba velha tentando conferir linha VAZIA (sem `fmt`): segue o `explosao_versao_antiga` do 64º (a recusa mais antiga ganha)", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const g: Gravado = { ...G_TEC, aviamentos: [{ chave: "a1", linhas: [null] }] };
      const p = await montaProduto(c, g);
      const antes = await estado(c, p);
      const f = falha(await salva(c, p, mudaA1(p, 5, false), false));
      expect(f.code).toBe("P0001");
      expect(f.msg).toMatch(/^explosao_versao_antiga/);
      expect(await estado(c, p)).toEqual(antes);
    });
  });

  it("Reenviar antigo (`baixar_estoque_tecido_corte`, com ou sem versão) em produto enviado: funciona, refaz o livro e REGISTRA `refez_baixa`", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const antes = await estado(c, p);
      ok(await chama(c, `select public.baixar_estoque_tecido_corte($1::uuid, null::integer)`, [p.cad]));
      ok(await chama(c, `select public.baixar_estoque_tecido_corte($1::uuid, $2::integer)`, [p.cad, await rev(c, p.cad)]));
      const depois = await estado(c, p);
      expect(depois.livro.map((x: any) => x.id)).not.toEqual(antes.livro.map((x: any) => x.id));
      expect(await baixadoPorVariante(c, p)).toEqual({ [p.v.v1.variante]: 100, [p.v.v2.variante]: 50 });
      expect(soBaixa(await auditoriaExplosao(c, p)).map((x) => x.verbo)).toEqual(["refez_baixa", "refez_baixa"]);
    });
  });

  it("Reenviar antigo no 1º envio (produto NÃO enviado): envia sem registro novo, como hoje", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await montaProduto(c, G_TEC, { enviado: false });
      ok(await chama(c, `select public.baixar_estoque_tecido_corte($1::uuid, null::integer)`, [p.cad]));
      expect((await estado(c, p)).cad.enviado_corte).toBe(true);
      expect(soBaixa(await auditoriaExplosao(c, p))).toHaveLength(0);
    });
  });
});

describe.skipIf(!RODA)("700000 — RF-10 quem pode / módulo (como hoje)", () => {
  it("sem EDITAR a página (só ver): 42501 em salvar_explosao e nas 3 estreitas — e a recusa de permissão vem ANTES de qualquer coisa de baixa", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      await comoQuem(c, U_LEITOR);
      const antes = await estado(c, p);
      expect(falha(await salva(c, p, mudaV1(p, 130), true)).code).toBe("42501");
      expect(falha(await salva(c, p, mudaV1(p, 130), false)).code).toBe("42501");
      expect(falha(await chama(c, `select public.salvar_explosao_metragem($1::uuid, '[]'::jsonb, null::integer)`, [p.cad])).code).toBe("42501");
      expect(falha(await chama(c, `select public.baixar_estoque_tecido_corte($1::uuid, null::integer)`, [p.cad])).code).toBe("42501");
      expect(await estado(c, p)).toEqual(antes);
    });
  });

  it("loja SEM o módulo Entrada e Saída (ou Criação): 42501; sem login: 42501", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      await preparo(c, () => c.query(`update public.tenant_config set modules = modules || jsonb_build_object('entrada_saida', false) where tenant_id = $1`, [T]));
      expect(falha(await salva(c, p, mudaV1(p, 130), true)).code).toBe("42501");
      await preparo(c, () => c.query(`update public.tenant_config set modules = modules || jsonb_build_object('entrada_saida', true, 'criacao', false) where tenant_id = $1`, [T]));
      expect(falha(await salva(c, p, mudaV1(p, 130), true)).code).toBe("42501");
      await preparo(c, () => c.query(`update public.tenant_config set modules = modules || jsonb_build_object('criacao', true) where tenant_id = $1`, [T]));
      await comoQuem(c, null);
      expect(falha(await salva(c, p, mudaV1(p, 130), true)).code).toBe("42501");
    });
  });

  it("produto de OUTRA loja: a recusa de sempre (42501), sem vazar nada de baixa", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const outro = await preparo(c, async () => {
        const t = (await um<{ id: string }>(c, `select id from public.tenants where id <> $1 order by id limit 1`, [T])).id;
        const m = (await um<{ id: string }>(c, `insert into public.modelos (tenant_id, nome) values ($1, 'ITEST-BXE outra') returning id`, [t])).id;
        return (await um<{ id: string }>(c, `insert into public.cad (tenant_id, modelo_id, enviado_corte, status_corte) values ($1, $2, true, 'enviado') returning id`, [t, m])).id;
      });
      const f = falha(await chama(c, SQL, [outro, "[]", "[]", "[]", null, false]));
      expect(f.code).toBe("42501");
      expect(f.msg).not.toMatch(/baixa|use_salvar|rev_obrigatoria/);
    });
  });
});
const SQL = `select public.salvar_explosao($1::uuid, $2::jsonb, $3::jsonb, $4::jsonb, $5::integer, $6::boolean)`;

// ======================================================================================================================================
// 3 · o REGISTRO (D6): conteúdo, um só, e aparece no histórico do produto
// ======================================================================================================================================
describe.skipIf(!RODA)("700000 — o registro da baixa (D6)", () => {
  it("`alterou_baixa`: quem, produto, por cor (enviada/baixada), aviamento e insumo no formato PLANO {rótulo:{de,para}}; só o que mudou", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      const pay = payloadDe(p, { tecido: { v1: { metragem: 120, folhas: 10 } }, aviamentos: { a1: 25 }, insumos: { e1: 350 } });
      ok(await salva(c, p, pay, true));
      const aud = await auditoriaExplosao(c, p);
      expect(aud, "UM registro (o do 64º não aparece junto)").toHaveLength(1);
      const [reg] = aud;
      expect(reg.verbo).toBe("alterou_baixa");
      expect(reg.user_id).toBe(U_COMUM);
      expect(reg.entidade).toBe("Explosão");
      expect(reg.tabela).toBe("cad");
      expect(reg.registro_id).toBe(p.modelo);
      expect(reg.descricao).toBe("Alterou a baixa de estoque");
      expect(reg.dados).toEqual({
        [`${p.artigoNome} · ${p.v.v1.nome} — enviada (m)`]: { de: 100, para: 120 },
        [`${p.artigoNome} · ${p.v.v1.nome} — baixada (m)`]: { de: 100, para: 120 },
        [`${p.a.a1.nome} · Sem variante — a separar`]: { de: 20, para: 25 },
        [`${p.e.e1.nome} — a enviar`]: { de: 300, para: 350 },
      });
    });
  });

  it("falta: a linha `— falta (m)` aparece quando a falta muda (de 0 para 40)", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const g: Gravado = { ...G_TEC, tecido: [{ chave: "v1", metragem: 50, folhas: 5 }] };
      const p = await enviadoDeVerdade(c, g, { estoque: { v1: 60 } });
      ok(await salva(c, p, mudaV1(p, 100), true));
      const [reg] = soBaixa(await auditoriaExplosao(c, p));
      const k = `${p.artigoNome} · ${p.v.v1.nome}`;
      expect(reg.dados[`${k} — enviada (m)`]).toEqual({ de: 50, para: 100 });
      expect(reg.dados[`${k} — baixada (m)`]).toEqual({ de: 50, para: 60 });
      expect(reg.dados[`${k} — falta (m)`]).toEqual({ de: 0, para: 40 });
    });
  });

  it("`refez_baixa` sem nada mudado: registro com dados vazios; descrição própria", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      ok(await salva(c, p, mudaV1(p, 100), true));
      const aud = await auditoriaExplosao(c, p);
      expect(aud).toHaveLength(1);
      expect(aud[0].verbo).toBe("refez_baixa");
      expect(aud[0].dados).toEqual({});
    });
  });

  it("o histórico do produto (`historico_modelo`) mostra o registro novo, com os mesmos rótulos", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c);
      ok(await salva(c, p, mudaV1(p, 120), true));
      const h = ok(await chama(c, `select public.historico_modelo($1::uuid) h`, [p.modelo]))[0].h as any[];
      const ev = h.filter((e) => e.entidade === "Explosão");
      expect(ev).toHaveLength(1);
      expect(ev[0].quem).toBeTruthy();
      expect(ev[0].dados[`${p.artigoNome} · ${p.v.v1.nome} — enviada (m)`]).toEqual({ de: 100, para: 120 });
    });
  });

  it("revenda / tecido zero: salva, reenvia e registra (o total zero não trava nada)", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const g: Gravado = { tecido: [{ chave: "v1", metragem: 0, folhas: 0 }], aviamentos: [{ chave: "a1", linhas: [3] }], insumos: [] };
      const p = await enviadoDeVerdade(c, g);
      expect(Object.keys(await baixadoPorVariante(c, p))).toEqual([]);
      const r = ok(await salva(c, p, mudaA1(p, 4), true))[0].r;
      expect(r.baixa).toEqual({ refeita: true, mudou: true });
      ok(await salva(c, p, mudaA1(p, 4), false));
      ok(await chama(c, `select public.baixar_estoque_tecido_corte($1::uuid, null::integer)`, [p.cad]));
      expect(soBaixa(await auditoriaExplosao(c, p)).map((x) => x.verbo).sort(), "os 2 registros da txn têm o MESMO created_at: a ordem física não conta").toEqual(["alterou_baixa", "refez_baixa"]);
      // sem tecido nenhum (revenda de verdade)
      const g2: Gravado = { tecido: [], aviamentos: [{ chave: "a1", linhas: [3] }], insumos: [{ chave: "e1", enviar: 1, porTamanho: null }] };
      const q = await montaProduto(c, g2);
      expect(ok(await salva(c, q, mudaA1(q, 9), true))[0].r.baixa).toEqual({ refeita: true, mudou: true });
    });
  });
});

// ======================================================================================================================================
// 4 · RODADA 1 da revisão (Opus, 19/dez): I-1 nome da cor, M-1 cores de mesmo rótulo, M-2 metragem vazia = 0
// ======================================================================================================================================
describe.skipIf(!RODA)("700000 · rodada 1 — o nome da cor no registro e no aviso (I-1), cores de mesmo rótulo (M-1), metragem vazia = 0 (M-2)", () => {
  const UUID_EM_TEXTO = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
  const G3: Gravado = { ...G_TEC, tecido: [{ chave: "v1", metragem: 100, folhas: 10 }, { chave: "v2", metragem: 50, folhas: 5 }, { chave: "v3", metragem: 30, folhas: 3 }] };
  // como a cópia real é: `nome_variante` VAZIO (1431 das 1449 cores) — o nome vem da cor e do apelido; a v3 não tem nem cor
  const SEM_NOME = { v1: { nome: null, cor: "BXE Azul", apelido: "Marinho" }, v2: { nome: null, cor: "BXE Verde" }, v3: { nome: null } };
  const tecido3 = (p: Prod, m1: number, m2: number, m3: number) => payloadDe(p, { ...P_ESTAVEL, tecido: { v1: { metragem: m1, folhas: 10 }, v2: { metragem: m2, folhas: 5 }, v3: { metragem: m3, folhas: 3 } } });
  const divergencia = async (c: import("pg").Client, p: Prod) => (await um<{ d: any }>(c, `select public._explosao_baixa_divergencia($1::uuid) d`, [p.cad])).d;

  it("I-1: cor com `nome_variante` vazio — o REGISTRO usa o nome pela cor e apelido (nunca o UUID) e o AVISO (conta, detector e RPC da loja) traz o mesmo rótulo e o id da cor", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c, G3, { variantes: SEM_NOME });
      expect(p.v.v1.nome).toBe("BXE Azul - Marinho");
      expect(p.v.v2.nome).toBe("BXE Verde");
      expect(p.v.v3.nome).toBe("Sem cor");

      ok(await salva(c, p, tecido3(p, 120, 70, 40), true));
      const [reg] = soBaixa(await auditoriaExplosao(c, p));
      expect(reg.verbo).toBe("alterou_baixa");
      for (const [k, de, para] of [["v1", 100, 120], ["v2", 50, 70], ["v3", 30, 40]] as const) {
        expect(reg.dados[`${p.artigoNome} · ${p.v[k].nome} — enviada (m)`], `enviada ${k}`).toEqual({ de, para });
        expect(reg.dados[`${p.artigoNome} · ${p.v[k].nome} — baixada (m)`], `baixada ${k}`).toEqual({ de, para });
      }
      expect(Object.keys(reg.dados).filter((k) => UUID_EM_TEXTO.test(k)), "nenhum rótulo do registro é um UUID").toEqual([]);

      // a conta (interna): rótulo legível e o id da cor ao lado
      const cores = await conta(c, p.cad);
      expect(cores.map((x) => x.variante).sort()).toEqual(["BXE Azul - Marinho", "BXE Verde", "Sem cor"]);
      for (const x of cores) expect(x.variante_tecido_id, "a conta devolve o id da cor").toBe(Object.values(p.v).find((v) => v.nome === x.variante)!.variante);

      // o AVISO: a metragem mexida por fora (a Sheet antiga) deixa as 3 divergentes
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = metragem_enviada + 10 where id = any($1::uuid[])`, [[p.v.v1.ctv, p.v.v2.ctv, p.v.v3.ctv]]));
      const d = await divergencia(c, p);
      expect(d.cores.map((x: any) => x.variante).sort()).toEqual(["BXE Azul - Marinho", "BXE Verde", "Sem cor"]);
      for (const x of d.cores) {
        expect(Object.keys(x).sort(), "as chaves do aviso: as de antes + o id da cor").toEqual(["baixada", "diferenca", "enviada", "falta", "variante", "variante_tecido_id"]);
        expect(x.variante_tecido_id).toBe(Object.values(p.v).find((v) => v.nome === x.variante)!.variante);
        expect(Number(x.diferenca)).toBe(10);
      }
      const lista = ok(await chama(c, `select public.explosao_baixa_divergencias() r`))[0].r as any[];
      const meu = lista.find((x) => x.cad_id === p.cad);
      expect(meu, "a RPC da loja lista o produto").toBeTruthy();
      expect(meu.cores.map((x: any) => x.variante).sort()).toEqual(["BXE Azul - Marinho", "BXE Verde", "Sem cor"]);
      for (const x of meu.cores) expect(x.variante_tecido_id).toBe(Object.values(p.v).find((v) => v.nome === x.variante)!.variante);
      expect(JSON.stringify(meu), "nenhum texto do aviso é um UUID").not.toMatch(new RegExp(`"variante":"${UUID_EM_TEXTO.source}"`));
    });
  });

  it("I-1: cor COM `nome_variante` e sem cor: o rótulo é o nome (como antes); nome + cor + apelido = os três ligados por ' - ' (a mesma regra do aviamento)", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c, G3, { variantes: { v1: { nome: "Fosco" }, v2: { nome: "Fosco", cor: "BXE Preto", apelido: "Noite" }, v3: { nome: "  ", cor: "BXE Cinza" } } });
      expect(p.v.v1.nome).toBe("Fosco");
      expect(p.v.v2.nome).toBe("Fosco - BXE Preto - Noite");
      expect(p.v.v3.nome).toBe("BXE Cinza");
      expect((await conta(c, p.cad)).map((x) => x.variante).sort()).toEqual(["BXE Cinza", "Fosco", "Fosco - BXE Preto - Noite"]);
    });
  });

  it("M-1: duas cores com o MESMO rótulo — o registro guarda as DUAS (a 2ª ganha ' (2)', como na foto do aviamento) e o aviso as separa", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await enviadoDeVerdade(c, G_TEC, { variantes: { v1: { nome: "IGUAL" }, v2: { nome: "IGUAL" } } });
      ok(await salva(c, p, payloadDe(p, { ...P_ESTAVEL, tecido: { v1: { metragem: 120, folhas: 10 }, v2: { metragem: 70, folhas: 5 } } }), true));
      const [reg] = soBaixa(await auditoriaExplosao(c, p));
      // a ordem estável é a do id da cor (como o `row_number` da foto do aviamento, que ordena por id)
      const [primeira, segunda] = [p.v.v1, p.v.v2].sort((a, b) => (a.variante < b.variante ? -1 : 1));
      const valores = (v: (typeof p.v)[string]) => (v === p.v.v1 ? { de: 100, para: 120 } : { de: 50, para: 70 });
      const base = `${p.artigoNome} · IGUAL`;
      expect(reg.dados[`${base} — enviada (m)`], "1ª cor").toEqual(valores(primeira));
      expect(reg.dados[`${base} (2) — enviada (m)`], "2ª cor").toEqual(valores(segunda));
      expect(reg.dados[`${base} — baixada (m)`]).toEqual(valores(primeira));
      expect(reg.dados[`${base} (2) — baixada (m)`]).toEqual(valores(segunda));
      expect(Object.keys(reg.dados).filter((k) => /— (enviada|baixada) \(m\)$/.test(k)), "nenhuma cor sumiu: 2 cores × (enviada, baixada)").toHaveLength(4);

      // o aviso: as duas divergem e os rótulos são diferentes entre si
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = metragem_enviada + 10 where id = any($1::uuid[])`, [[p.v.v1.ctv, p.v.v2.ctv]]));
      const d = await divergencia(c, p);
      expect(d.cores.map((x: any) => x.variante)).toEqual(["IGUAL", "IGUAL (2)"]);
      expect(d.cores.map((x: any) => x.variante_tecido_id)).toEqual([primeira.variante, segunda.variante]);
    });
  });

  it("M-1: com 3 cores de mesmo rótulo o sufixo segue (2), (3) pela ordem do id; a cor que só existe DEPOIS (metragem 0 → 31, sem baixa antes) não embaralha os rótulos das outras", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const g: Gravado = { ...G_TEC, tecido: [{ chave: "v1", metragem: 10, folhas: 1 }, { chave: "v2", metragem: 20, folhas: 1 }, { chave: "v3", metragem: 0, folhas: 1 }] };
      const p = await enviadoDeVerdade(c, g, { variantes: { v1: { nome: "IGUAL" }, v2: { nome: "IGUAL" }, v3: { nome: "IGUAL" } } });
      ok(await salva(c, p, tecido3(p, 11, 21, 31), true));
      const [reg] = soBaixa(await auditoriaExplosao(c, p));
      const base = `${p.artigoNome} · IGUAL`;
      const ordem = [p.v.v1, p.v.v2, p.v.v3].sort((a, b) => (a.variante < b.variante ? -1 : 1));
      const valores = (v: (typeof p.v)[string]) => (v === p.v.v1 ? { de: 10, para: 11 } : v === p.v.v2 ? { de: 20, para: 21 } : { de: 0, para: 31 });
      ["", " (2)", " (3)"].forEach((suf, i) => {
        expect(reg.dados[`${base}${suf} — enviada (m)`], `enviada${suf}`).toEqual(valores(ordem[i]));
        expect(reg.dados[`${base}${suf} — baixada (m)`], `baixada${suf}`).toEqual(valores(ordem[i]));
      });
      expect(Object.keys(reg.dados).filter((k) => /— (enviada|baixada) \(m\)$/.test(k))).toHaveLength(6);
    });
  });

  it("M-2: metragem vazia e 0 são IGUAIS na foto; o Salvar sem mexer (vazio → 0, como a tela manda) passa sem confirmar e confirmar vira `refez_baixa` sem linhas", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const g: Gravado = { ...G_TEC, tecido: [{ chave: "v1", metragem: 100, folhas: 10 }, { chave: "v3", metragem: null, folhas: 4 }] };
      const p = await enviadoDeVerdade(c, g);
      const k = `t:${p.v.v3.ctv}`;
      const f0 = await foto(c, p.cad);
      expect(Number(f0[k]), "a foto guarda 0 onde a metragem é vazia (nunca null)").toBe(0);
      const distinto = async () => (await um<{ d: boolean }>(c, `select $1::jsonb is distinct from $2::jsonb d`, [JSON.stringify(f0), JSON.stringify(await foto(c, p.cad))])).d;
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = 0 where id = $1`, [p.v.v3.ctv]));
      expect(await distinto(), "NULL → 0 não é mudança").toBe(false);
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = null where id = $1`, [p.v.v3.ctv]));
      expect(await distinto(), "0 → NULL também não").toBe(false);
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = 0.01 where id = $1`, [p.v.v3.ctv]));
      expect(await distinto(), "um centavo é mudança").toBe(true);
      await preparo(c, () => c.query(`update public.cad_tecido_variantes set metragem_enviada = null where id = $1`, [p.v.v3.ctv]));

      // o Salvar de hoje da tela: a v3 vazia vai como 0
      const pay = payloadDe(p, { ...P_ESTAVEL, tecido: { v1: { metragem: 100, folhas: 10 }, v3: { metragem: 0, folhas: 4 } } });
      const livro0 = (await estado(c, p)).livro;
      const r1 = ok(await salva(c, p, pay, false))[0].r;
      expect(r1.baixa, "sem mudança de quantidade: nada refeito, nada pedido").toEqual({ refeita: false, mudou: false });
      expect((await estado(c, p)).livro).toEqual(livro0);
      expect(soBaixa(await auditoriaExplosao(c, p))).toHaveLength(0);
      const r2 = ok(await salva(c, p, pay, true))[0].r;
      expect(r2.baixa).toEqual({ refeita: true, mudou: false });
      const aud = soBaixa(await auditoriaExplosao(c, p));
      expect(aud).toHaveLength(1);
      expect(aud[0].verbo).toBe("refez_baixa");
      expect(aud[0].dados, "nenhuma linha: nada mudou na baixa").toEqual({});
    });
  });

  it("M-2: aviamento e insumo seguem com vazio ≠ 0 (só a metragem trata vazio como 0)", async () => {
    await withTx(async (c) => {
      await pronto(c);
      const p = await montaProduto(c, { ...G_TEC, aviamentos: [{ chave: "a1", linhas: [20] }], insumos: [{ chave: "e1", enviar: 300, porTamanho: null }] });
      const f0 = await foto(c, p.cad);
      await preparo(c, async () => {
        await c.query(`update public.cad_aviamentos set quantidade_separar = null where id = any($1::uuid[])`, [p.a.a1.rows]);
        await c.query(`update public.cad_etiquetas set quantidade_enviar = null where id = $1`, [p.e.e1.id]);
      });
      const fNull = await foto(c, p.cad);
      await preparo(c, async () => {
        await c.query(`update public.cad_aviamentos set quantidade_separar = 0 where id = any($1::uuid[])`, [p.a.a1.rows]);
        await c.query(`update public.cad_etiquetas set quantidade_enviar = 0 where id = $1`, [p.e.e1.id]);
      });
      const fZero = await foto(c, p.cad);
      const dif = async (a: unknown, b: unknown) => (await um<{ d: boolean }>(c, `select $1::jsonb is distinct from $2::jsonb d`, [JSON.stringify(a), JSON.stringify(b)])).d;
      expect(await dif(fNull, fZero), "vazio ≠ 0 em aviamento/insumo").toBe(true);
      expect(await dif(f0, fNull)).toBe(true);
    });
  });
});
