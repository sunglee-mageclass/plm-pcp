// Exportar dados > Produto: colunas de servico (Task 1 = base; Task 2 = expansao 1 linha por servico). Roda SO na copia local
// (DDL/migration nunca em producao).
import { describe, it, expect } from "vitest";
import type { Client } from "pg";
import { withTx, comoUsuario, semJwt, um, USER_TESTE, TENANT_TESTE, ehBancoLocal } from "./db";

describe.skipIf(!ehBancoLocal())("exportar_produtos — colunas de serviço (base)", () => {
  it("aceita as 4 chaves de serviço no catálogo", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const campos = ["nome", "servico_nome", "servico_fornecedor", "servico_valor", "servico_status"];
      const r = await um<{ j: any }>(c,
        "select exportar_produtos(null, null, $1::text[], $2::text[], 3) as j", [campos, ["1"]]);
      expect(r.j.colunas).toEqual(expect.arrayContaining(campos));
    });
  });
});

describe.skipIf(!ehBancoLocal())("exportar_produtos — 1 linha por serviço", () => {
  const suf = () => Math.random().toString(36).slice(2, 8);
  const CORE = "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j";
  const SVC = ["servico_nome", "servico_fornecedor", "servico_valor", "servico_status"];
  const CAMPOS = ["nome", ...SVC];

  async function novoModelo(c: Client, nome: string): Promise<string> {
    // o modelo nasce num SAVEPOINT; as filhas (modelo_servico_mo) entram FORA dele (txn de teste, revertida no fim)
    await c.query("SAVEPOINT exp_svl_modelo");
    const r = await um<{ id: string }>(
      c,
      "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id",
      [TENANT_TESTE, nome],
    );
    await c.query("RELEASE SAVEPOINT exp_svl_modelo");
    return r.id;
  }
  async function novoServico(c: Client, modelo: string, nomeCat: string, valor: number, aprovado: boolean | null) {
    const cat = (
      await um<{ id: string }>(
        c,
        "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id",
        [TENANT_TESTE, nomeCat],
      )
    ).id;
    await c.query(
      "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor, aprovado) VALUES ($1, $2, $3, $4, $5)",
      [TENANT_TESTE, modelo, cat, valor, aprovado],
    );
  }
  /** semeia: 1 modelo com 2 servicos (A=10 aprovado, B=5 pendente; B inserido ANTES de A) + 1 modelo SEM servico */
  async function semeia(c: Client) {
    const s = suf();
    const nDois = `ZZ SVL dois ${s}`;
    const nSem = `ZZ SVL sem ${s}`;
    const nomeA = `SVL-A ${s}`;
    const nomeB = `SVL-B ${s}`;
    const mDois = await novoModelo(c, nDois);
    await novoModelo(c, nSem);
    await novoServico(c, mDois, nomeB, 5, null);
    await novoServico(c, mDois, nomeA, 10, true);
    return { nDois, nSem, nomeA, nomeB };
  }

  it("produto com 2 serviços vira 2 linhas de pai (dados repetidos, valor por serviço); sem serviço = 1 linha com servico_* null", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const { nDois, nSem, nomeA, nomeB } = await semeia(c);
      expect((await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok).toBe(true);
      const r = await um<{ j: any }>(c, "select exportar_produtos(null, null, $1::text[], $2::text[], null) as j", [CAMPOS, ["1"]]);
      const linhas: any[] = r.j.niveis["1"];
      const dois = linhas.filter((l) => l.nome === nDois);
      expect(dois).toHaveLength(2);
      expect(dois.map((l) => l.servico_nome)).toEqual([nomeA, nomeB]); // ordem por NOME (B foi inserido antes)
      const a = dois.find((l) => l.servico_nome === nomeA);
      const b = dois.find((l) => l.servico_nome === nomeB);
      expect(a.servico_valor).toBe(10);
      expect(a.servico_status).toBe("aprovado");
      expect(a.servico_fornecedor).toBe("—"); // sem empresa => travessao
      expect(b.servico_valor).toBe(5);
      expect(b.servico_status).toBe("pendente");
      const sem = linhas.filter((l) => l.nome === nSem);
      expect(sem).toHaveLength(1);
      for (const k of SVC) {
        expect(Object.prototype.hasOwnProperty.call(sem[0], k)).toBe(true);
        expect(sem[0][k]).toBeNull();
      }
    });
  });

  it("sem nenhuma chave de servico marcada: nao expande (1 linha por produto)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const { nDois } = await semeia(c);
      const r = await um<{ j: any }>(c, "select exportar_produtos(null, null, $1::text[], $2::text[], null) as j", [["nome"], ["1"]]);
      expect(r.j.niveis["1"].filter((l: any) => l.nome === nDois)).toHaveLength(1);
    });
  });

  it("servico_valor mascarado sem permissão (semJwt); servico_nome/status/fornecedor preenchidos", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const { nDois, nomeA, nomeB } = await semeia(c);
      await semJwt(c, async () => {
        expect((await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok).toBe(false);
        const r = await um<{ j: any }>(c, CORE, [TENANT_TESTE, CAMPOS, ["1"]]);
        const dois: any[] = r.j.niveis["1"].filter((l: any) => l.nome === nDois);
        expect(dois).toHaveLength(2);
        expect(dois.map((l) => l.servico_nome)).toEqual([nomeA, nomeB]);
        expect(dois.map((l) => l.servico_status)).toEqual(["aprovado", "pendente"]);
        for (const l of dois) {
          expect(l.servico_fornecedor).toBe("—");
          expect(Object.prototype.hasOwnProperty.call(l, "servico_valor")).toBe(true);
          expect(l.servico_valor).toBeNull();
        }
      });
    });
  });

  it("níveis 2/3 não multiplicam serviço: linhas de cor/tamanho têm servico_* null", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const { nDois, nomeA, nomeB } = await semeia(c);
      const campos = ["nome", "ref_sku", "cor_base", "tamanho", ...SVC];
      const r = await um<{ j: any }>(c, "select exportar_produtos(null, null, $1::text[], $2::text[], null) as j", [campos, ["1", "2", "3"]]);
      // nivel 1 expande; niveis 2/3 trazem o pai UMA vez (servico_* null), sem multiplicar
      expect(r.j.niveis["1"].filter((l: any) => l.nome === nDois).map((l: any) => l.servico_nome)).toEqual([nomeA, nomeB]);
      for (const nv of ["2", "3"]) {
        const linhas: any[] = r.j.niveis[nv];
        expect(linhas.filter((l) => l.nome === nDois)).toHaveLength(1);
        for (const l of linhas) for (const k of SVC) expect(l[k]).toBeNull();
      }
    });
  });
});

describe.skipIf(!ehBancoLocal())("exportar_produtos — sem-custos no serviço (ponta a ponta)", () => {
  const CORE = "select public._exportar_produtos_core($1::uuid, null, null, $2::text[], $3::text[], null) as j";
  const CAMPOS = ["nome", "servico_nome", "servico_fornecedor", "servico_valor", "servico_status", "servicos_total", "mao_obra_total"];

  it("sem _pode_ver_custos(): TODA linha de serviço sai com servico_valor null; nome/status/fornecedor preenchidos (com permissão o mesmo serviço traz valor > 0)", async () => {
    await withTx(async (c) => {
      await comoUsuario(c, USER_TESTE);
      const s = Math.random().toString(36).slice(2, 8);
      const nome = `ZZ SC modelo ${s}`;
      const nomeCat = `SC-serv ${s}`;
      // modelo em SAVEPOINT; categoria e servico (valor 42,5 APROVADO) fora dele
      await c.query("SAVEPOINT exp_sc_modelo");
      const m = (
        await um<{ id: string }>(c, "INSERT INTO public.modelos (tenant_id, nome, origem) VALUES ($1, $2, 'interno') RETURNING id", [
          TENANT_TESTE,
          nome,
        ])
      ).id;
      await c.query("RELEASE SAVEPOINT exp_sc_modelo");
      const cat = (
        await um<{ id: string }>(c, "INSERT INTO public.categorias_terceirizado (tenant_id, nome) VALUES ($1, $2) RETURNING id", [
          TENANT_TESTE,
          nomeCat,
        ])
      ).id;
      await c.query(
        "INSERT INTO public.modelo_servico_mo (tenant_id, modelo_id, categoria_terceirizado_id, valor, aprovado) VALUES ($1, $2, $3, 42.5, true)",
        [TENANT_TESTE, m, cat],
      );

      // referencia COM permissao: o valor existe (senao a mascara nao estaria provando nada)
      expect((await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok).toBe(true);
      const com = (await um<{ j: any }>(c, CORE, [TENANT_TESTE, CAMPOS, ["1"]])).j.niveis["1"].filter((l: any) => l.nome === nome);
      expect(com).toHaveLength(1);
      expect(com[0].servico_valor).toBe(42.5);
      expect(com[0].servico_nome).toBe(nomeCat);

      await semJwt(c, async () => {
        // contexto sem custos garantido: sem JWT => _pode_ver_custos() = false (verificado, nao suposto)
        expect((await um<{ ok: boolean }>(c, "select public._pode_ver_custos() as ok")).ok).toBe(false);
        const todas: any[] = (await um<{ j: any }>(c, CORE, [TENANT_TESTE, CAMPOS, ["1"]])).j.niveis["1"];
        const doModelo = todas.filter((l) => l.nome === nome);
        expect(doModelo).toHaveLength(1);
        expect(doModelo[0].servico_nome).toBe(nomeCat);
        expect(doModelo[0].servico_status).toBe("aprovado");
        expect(doModelo[0].servico_fornecedor).toBe("—");
        // a mascara vale para TODA linha do resultado (qualquer modelo/servico da loja), nao so a semeada
        const comServico = todas.filter((l) => l.servico_nome !== null);
        expect(comServico.length).toBeGreaterThan(0);
        for (const l of todas) {
          expect(Object.prototype.hasOwnProperty.call(l, "servico_valor")).toBe(true);
          expect(l.servico_valor).toBeNull();
          expect(l.servicos_total).toBeNull();
          expect(l.mao_obra_total).toBeNull();
        }
        for (const l of comServico) {
          expect(typeof l.servico_nome).toBe("string");
          expect(typeof l.servico_status).toBe("string");
          expect(typeof l.servico_fornecedor).toBe("string");
        }
      });
    });
  });
});
