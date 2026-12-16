/**
 * Ruling 58 (incidente 16/dez) — o harness de integração é FAIL-CLOSED: nunca lê /tmp/dburl.txt (produção), sem
 * DATABASE_URL usa a cópia local (127.0.0.1:54422) e banco remoto só roda com ALLOW_REMOTE_DB=1 (decisão do dono).
 * Teste puro, SEM banco: nenhuma conexão é aberta (o `withTx` recusa ANTES de conectar).
 *
 * As senhas abaixo são fictícias; as mensagens do harness só mostram host:porta (conferido aqui).
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { urlDeTeste, decidirBanco, ehUrlLocal, URL_COPIA_LOCAL } from "../integration/db";

const LOCAL = "postgresql://postgres:postgres@127.0.0.1:54422/postgres";
const POOLER = "postgresql://postgres.abc:SENHA-FICTICIA-123@aws-0-sa-east-1.pooler.supabase.com:5432/postgres";
const LOCAL_COM_HOST_NA_QUERY = `${LOCAL}?host=aws-0-sa-east-1.pooler.supabase.com`;

describe("urlDeTeste — sem DATABASE_URL é a cópia local; nunca arquivo", () => {
  it("sem DATABASE_URL → a cópia local", () => {
    expect(urlDeTeste({})).toBe(URL_COPIA_LOCAL);
    expect(URL_COPIA_LOCAL).toBe(LOCAL);
  });
  it("DATABASE_URL vazia ou só espaços → a cópia local", () => {
    expect(urlDeTeste({ DATABASE_URL: "" })).toBe(LOCAL);
    expect(urlDeTeste({ DATABASE_URL: "   " })).toBe(LOCAL);
  });
  it("DATABASE_URL definida → ela mesma (aparada)", () => {
    expect(urlDeTeste({ DATABASE_URL: `  ${POOLER}\n` })).toBe(POOLER);
  });
});

describe("decidirBanco — só a cópia local roda; remoto exige ALLOW_REMOTE_DB=1", () => {
  it("sem DATABASE_URL → roda, destino = 127.0.0.1:54422 (cópia local)", () => {
    const d = decidirBanco({});
    expect(d.roda).toBe(true);
    expect(d.local).toBe(true);
    expect(d.destino).toBe("127.0.0.1:54422");
    expect(d.motivo).toContain("cópia local");
  });

  it("DATABASE_URL local → roda", () => {
    const d = decidirBanco({ DATABASE_URL: LOCAL });
    expect(d.roda).toBe(true);
    expect(d.remotoLiberado).toBe(false);
  });

  it("DATABASE_URL remota SEM ALLOW_REMOTE_DB → NÃO roda, com motivo claro (só host:porta, sem senha/usuário)", () => {
    const d = decidirBanco({ DATABASE_URL: POOLER });
    expect(d.roda).toBe(false);
    expect(d.local).toBe(false);
    expect(d.destino).toBe("aws-0-sa-east-1.pooler.supabase.com:5432");
    expect(d.motivo).toContain("PULADOS");
    expect(d.motivo).toContain("ALLOW_REMOTE_DB=1");
    expect(d.motivo).toContain("aws-0-sa-east-1.pooler.supabase.com");
    expect(d.motivo).not.toContain("SENHA-FICTICIA-123");
    expect(d.motivo).not.toContain("postgres.abc");
  });

  it("ALLOW_REMOTE_DB só vale com o valor exato \"1\" (outros valores não liberam)", () => {
    for (const v of ["", "0", "true", "sim", "yes", " 1", "1 "]) {
      expect(decidirBanco({ DATABASE_URL: POOLER, ALLOW_REMOTE_DB: v }).roda, `ALLOW_REMOTE_DB=${JSON.stringify(v)}`).toBe(false);
    }
  });

  it("DATABASE_URL remota + ALLOW_REMOTE_DB=1 → roda (liberação explícita do dono), mas continua NÃO sendo 'local'", () => {
    const d = decidirBanco({ DATABASE_URL: POOLER, ALLOW_REMOTE_DB: "1" });
    expect(d.roda).toBe(true);
    expect(d.remotoLiberado).toBe(true);
    expect(d.local).toBe(false); // DDL/migration (ehBancoLocal) segue só na cópia local
    expect(d.motivo).not.toContain("SENHA-FICTICIA-123");
  });

  it("host local na autoridade + ?host=<pooler> na query → NÃO é local (pg/libpq honram o ?host=) → não roda", () => {
    const d = decidirBanco({ DATABASE_URL: LOCAL_COM_HOST_NA_QUERY });
    expect(d.local).toBe(false);
    expect(d.roda).toBe(false);
    expect(d.destino).toContain("pooler.supabase.com");
  });

  it("host local mas porta ≠ 54422 → remoto (não roda sem liberação)", () => {
    const d = decidirBanco({ DATABASE_URL: "postgresql://postgres:postgres@127.0.0.1:5432/postgres" });
    expect(d.roda).toBe(false);
  });

  it("URL ilegível → fail-closed (não roda; destino '(ilegível)'; sem vazar o texto)", () => {
    const d = decidirBanco({ DATABASE_URL: "isto-nao-e-uma-url:%%%SENHA-FICTICIA-123" });
    expect(d.roda).toBe(false);
    expect(d.motivo).not.toContain("SENHA-FICTICIA-123");
  });

  it("localhost e ::1 na porta 54422 também são a cópia local", () => {
    expect(ehUrlLocal("postgresql://postgres:postgres@localhost:54422/postgres")).toBe(true);
    expect(ehUrlLocal("postgresql://postgres:postgres@[::1]:54422/postgres")).toBe(true);
  });
});

describe("hasDb / withTx do db.ts — o gate de verdade, com o env simulado", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function carregaDb(env: { DATABASE_URL?: string; ALLOW_REMOTE_DB?: string }) {
    vi.stubEnv("DATABASE_URL", env.DATABASE_URL);
    vi.stubEnv("ALLOW_REMOTE_DB", env.ALLOW_REMOTE_DB);
    vi.resetModules();
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const m = await import("../integration/db");
      return { m, avisos: aviso.mock.calls.map((c) => String(c[0])) };
    } finally {
      aviso.mockRestore();
    }
  }

  it("sem DATABASE_URL: hasDb=true, dbUrl()=cópia local, ehBancoLocal()=true, sem aviso", async () => {
    const { m, avisos } = await carregaDb({});
    expect(m.hasDb).toBe(true);
    expect(m.dbUrl()).toBe(LOCAL);
    expect(m.ehBancoLocal()).toBe(true);
    expect(avisos).toEqual([]);
  });

  it("DATABASE_URL remota: hasDb=false, ehBancoLocal()=false, 1 aviso com o host (sem senha) e withTx RECUSA antes de conectar", async () => {
    const { m, avisos } = await carregaDb({ DATABASE_URL: POOLER });
    expect(m.hasDb).toBe(false);
    expect(m.ehBancoLocal()).toBe(false);
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("aws-0-sa-east-1.pooler.supabase.com");
    expect(avisos[0]).not.toContain("SENHA-FICTICIA-123");
    await expect(m.withTx(async () => {})).rejects.toThrow(/withTx recusado/);
  });

  it("DATABASE_URL remota + ALLOW_REMOTE_DB=1: hasDb=true, mas ehBancoLocal()=false (DDL segue só na cópia local)", async () => {
    const { m, avisos } = await carregaDb({ DATABASE_URL: POOLER, ALLOW_REMOTE_DB: "1" });
    expect(m.hasDb).toBe(true);
    expect(m.ehBancoLocal()).toBe(false);
    expect(avisos).toEqual([]);
  });
});

describe("db.ts não lê /tmp/dburl.txt (código, fora dos comentários)", () => {
  it("sem readFileSync/existsSync e sem 'dburl.txt'/'/tmp/' em código", () => {
    const fonte = readFileSync(fileURLToPath(new URL("../integration/db.ts", import.meta.url)), "utf8");
    const semComentarios = fonte
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split("\n")
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n");
    expect(semComentarios).not.toMatch(/dburl\.txt|\/tmp\//);
    expect(semComentarios).not.toMatch(/readFileSync|existsSync|node:fs/);
  });
});
