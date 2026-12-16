import { decidirBanco } from "./integration/db";

// Uma linha por EXECUÇÃO (não por arquivo): onde os testes de integração vão conectar. Só host:porta — nunca credenciais.
// Banco não liberado (DATABASE_URL remota sem ALLOW_REMOTE_DB=1): o aviso já saiu do próprio db.ts, importado acima.
export default function setup(): void {
  const d = decidirBanco(process.env);
  if (d.roda) console.info(`[tests/integration] ${d.motivo}`);
}
