// Alerta SÓ DO SUPER ADMIN: o sistema não conseguiu gravar o registro de alguma ação na Auditoria (RPC `auditoria_falhas_listar`, tabela `audit_falhas`).
// Nunca finge que "não há falhas": se a leitura falhar, o alerta diz isso e oferece "Tentar de novo".
import { useState } from "react";
import { AlertTriangle } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fmtDataHoraFuso } from "@/lib/audit-legivel";
import type { FalhasAuditoria } from "@/lib/auditoria/leitor";

export function AuditoriaFalhasAviso({ dados, erro, tentarDeNovo, fuso }: {
  dados: FalhasAuditoria | undefined;
  erro: boolean;
  tentarDeNovo: () => void;
  fuso: string;
}) {
  const [aberto, setAberto] = useState(false);
  if (erro && !dados) {
    return (
      <Alert variant="destructive" role="alert">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Não foi possível carregar o alerta de falhas do registro</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center gap-2">
          <span>Não dá para dizer se houve falhas ao gravar na Auditoria.</span>
          <Button type="button" variant="outline" size="sm" onClick={tentarDeNovo}>Tentar de novo</Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!dados || dados.qtd24h === 0) return null; // falha antiga (fora das 24 h) não é alerta
  const n = dados.qtd24h;
  return (
    <Alert role="status">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>{n.toLocaleString("pt-BR")} {n === 1 ? "falha" : "falhas"} de registro nas últimas 24 horas</AlertTitle>
      <AlertDescription className="space-y-2">
        <p>O sistema não conseguiu gravar na Auditoria o registro de alguma ação. Se continuar, avise o suporte.</p>
        <Button type="button" variant="outline" size="sm" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
          {aberto ? "Esconder as falhas" : "Ver as falhas"}
        </Button>
        {aberto && (
          <ul className="space-y-2 text-xs">
            {dados.falhas.map((f, i) => (
              <li key={`${f.id ?? "sem-id"}-${i}`} className="space-y-0.5 rounded-md border p-2">
                <p className="font-medium break-words">
                  {fmtDataHoraFuso(f.quando ?? "", fuso)} · {f.tabela ?? "tabela desconhecida"} · {f.operacao ?? "operação desconhecida"}{f.sqlstate ? ` · código ${f.sqlstate}` : ""}
                </p>
                {f.mensagem && <p className="break-words text-muted-foreground">{f.mensagem}</p>}
                <p className="text-muted-foreground">
                  {f.userNome ?? "Pessoa não identificada"}{f.lojaNome ? ` · ${f.lojaNome}` : ""}
                </p>
              </li>
            ))}
          </ul>
        )}
      </AlertDescription>
    </Alert>
  );
}
