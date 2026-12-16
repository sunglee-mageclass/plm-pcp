import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Testes do sisTrama. Dois níveis:
//   tests/unit/         → funções TS puras (sem banco). Rodam em qualquer lugar.
//   tests/integration/  → chamam as RPCs/checam invariantes no banco, sempre em BEGIN…ROLLBACK
//                         (não gravam nada). SÓ na CÓPIA LOCAL (127.0.0.1:54422): sem DATABASE_URL
//                         usam a cópia local; DATABASE_URL de banco remoto faz a integração PULAR
//                         (salvo ALLOW_REMOTE_DB=1, decisão do dono). Nunca lê /tmp/dburl.txt
//                         (Ruling 58; ver tests/integration/db.ts e tests/README.md).
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    globalSetup: ["./tests/global-setup.ts"], // 1 linha por execução: em qual banco a integração conecta (só host:porta)
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
