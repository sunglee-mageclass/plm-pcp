import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { InfoHover } from "@/components/shared/InfoHover";
import { UnsavedIndicator } from "@/components/shared/UnsavedIndicator";
import { chaveObrigPermitidos } from "@/hooks/useObrigConfig";
import { mensagemErro } from "@/lib/erro-mensagem";
import { OBRIG_CAMPOS } from "@/lib/obrigatorios/catalogo";
import { agruparLinhas, grupoDoCampo } from "@/lib/obrigatorios/config-tela";

// NÍVEL 1 dos campos obrigatórios (Config da Loja; SÓ o super admin): quais campos esta loja EXIGE — marcar = obrigatório. É uma lista por loja, guardada em tabela própria e gravada
// SÓ pela RPC `obrig_definir_permitidos` — por isso tem o SEU botão "Salvar lista" (não vai no "Salvar" da página) e nada grava antes dele: marcar caixas só mexe no rascunho local.
// O rascunho é amarrado à loja em que foi começado: trocar de loja (o super admin troca pelo seletor do topo) nunca leva marcações para a outra.
// Desmarcar um campo (ou tudo) desliga a exigência dele na loja, mas a coluna que a loja escolheu continua guardada (o nível 2 não é tocado). Onde os marcados passam a valer: Config da Loja, nas colunas do kanban.

const TEXTO_AJUDA = "Marque os campos que esta loja vai exigir. Onde passam a valer: Config da Loja, nas colunas do kanban.";

type Rascunho = { tenantId: string; campos: ReadonlySet<string> };

const mesmaLista = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((k) => b.has(k));

export function CamposObrigatoriosSuperAdminCard({
  isSuperAdmin,
  tenantId,
  permitidos,
  erro,
  tentando,
  onTentarDeNovo,
  onDirtyChange,
}: {
  /** O card só existe para o super admin (a tela já filtra; aqui é a 2ª trava: o servidor também recusa quem não é). */
  isSuperAdmin: boolean;
  tenantId: string | null;
  /** A lista GRAVADA. `undefined` = carregando ou com erro (os controles ficam fechados: nunca se decide "lista vazia" sem ter lido). */
  permitidos: readonly string[] | undefined;
  erro: boolean;
  tentando: boolean;
  onTentarDeNovo: () => void;
  /** Avisa a página que há marcações não salvas (a guarda de "alterações não salvas" cobre este card também). */
  onDirtyChange?: (sujo: boolean) => void;
}) {
  const qc = useQueryClient();
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const tenantAtualRef = useRef(tenantId);
  tenantAtualRef.current = tenantId;

  const salva = useMemo(() => new Set(permitidos ?? []), [permitidos]);
  // O rascunho só vale para a loja em que nasceu.
  const doRascunho = rascunho && rascunho.tenantId === tenantId ? rascunho.campos : null;
  const marcados = doRascunho ?? salva;
  const sujo = doRascunho !== null && permitidos !== undefined && !mesmaLista(doRascunho, salva);

  useEffect(() => {
    onDirtyChange?.(sujo);
  }, [sujo, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const salvar = useMutation({
    mutationFn: async (v: { tenantId: string; campos: string[] }): Promise<string[]> => {
      const { data, error } = await supabase.rpc("obrig_definir_permitidos" as any, { _tenant_id: v.tenantId, _campos: v.campos } as any);
      if (error) throw error;
      return Array.isArray(data) ? (data as string[]) : v.campos;
    },
    onSuccess: (gravada, v) => {
      // O valor que o servidor DEVOLVEU (limpo, na ordem do catálogo) vira a lista da loja em que se salvou — mesmo que a tela já esteja em outra.
      qc.setQueryData(chaveObrigPermitidos(v.tenantId), gravada);
      void qc.invalidateQueries({ queryKey: chaveObrigPermitidos(v.tenantId) });
      if (v.tenantId === tenantAtualRef.current) {
        setRascunho(null);
        toast.success("Lista de campos salva");
      } else {
        toast.success("Lista de campos salva (na loja anterior).");
      }
    },
    onError: (e, v) => {
      const texto = mensagemErro(e, "Erro ao salvar a lista de campos");
      toast.error(v.tenantId === tenantAtualRef.current ? texto : `${texto} (loja anterior: nada foi gravado)`);
    },
  });

  const alternar = (chave: string, ligado: boolean) => {
    if (!tenantId || permitidos === undefined) return;
    const prox = new Set(marcados);
    if (ligado) prox.add(chave);
    else prox.delete(chave);
    setRascunho({ tenantId, campos: prox });
  };

  if (!isSuperAdmin) return null;
  const grupos = agruparLinhas(OBRIG_CAMPOS.map((c) => ({ ...c, grupo: grupoDoCampo(c.key) })));
  const aberto = permitidos !== undefined && !!tenantId;

  return (
    <Card data-colab-path="cfg:obrig_permitidos">
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>Campos obrigatórios da loja</CardTitle>
          <UnsavedIndicator show={sujo} className="ml-auto shrink-0" />
        </div>
        <CardDescription>{TEXTO_AJUDA}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {erro && (
          <div className="space-y-2 text-sm">
            <p className="text-destructive font-medium">Não foi possível carregar a lista desta loja.</p>
            <Button type="button" variant="outline" size="sm" onClick={onTentarDeNovo} disabled={tentando}>
              {tentando ? "Tentando…" : "Tentar de novo"}
            </Button>
          </div>
        )}
        {!erro && !aberto && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {aberto &&
          grupos.map((g) => (
            <div key={g.grupo} className="space-y-2">
              <div className="text-xs font-medium text-muted-foreground">{g.grupo}</div>
              <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                {g.linhas.map((c) => (
                  <div key={c.key} className="flex items-center gap-2">
                    <Checkbox
                      id={`obrig-perm-${c.key}`}
                      checked={marcados.has(c.key)}
                      disabled={salvar.isPending}
                      onCheckedChange={(v) => alternar(c.key, v === true)}
                    />
                    <Label htmlFor={`obrig-perm-${c.key}`} className="cursor-pointer text-sm font-normal">
                      {c.rotulo}
                    </Label>
                    {/* Selo "Integração": a Integração/API exige este campo para o produto sair (a lista do catálogo, `integracao: true`). A Cor apelido não leva: a Integração não confere o apelido. */}
                    {c.integracao && (
                      <Badge variant="secondary" className="shrink-0 px-1.5 py-0" title="A Integração (API) também exige este campo">
                        Integração
                      </Badge>
                    )}
                    {c.aviso && <InfoHover ariaLabel={`Sobre ${c.rotulo}`}>{c.aviso}</InfoHover>}
                  </div>
                ))}
              </div>
            </div>
          ))}
      </CardContent>
      <CardFooter className="justify-between gap-2">
        <span className="text-xs text-muted-foreground">{aberto ? `${marcados.size} de ${OBRIG_CAMPOS.length} marcados` : ""}</span>
        <Button
          type="button"
          size="sm"
          disabled={!sujo || salvar.isPending || !tenantId}
          onClick={() => {
            if (!tenantId || !doRascunho) return;
            salvar.mutate({ tenantId, campos: [...doRascunho] });
          }}
        >
          {salvar.isPending ? "Salvando…" : "Salvar lista"}
        </Button>
      </CardFooter>
    </Card>
  );
}
