// Shooting POR COR — sub-seção "Shooting por cor" ao lado da vitrine ("Foto por cor") na seção ANEXOS do Sheet do
// Planejamento. Por cor (`ordem`): toggle "foto feita" + data de shooting. Fonte = `controle_qualidade.shooting_variantes`
// (jsonb `{"<ordem>":{"foto":bool,"data":"yyyy-mm-dd"}}`), escrita pela RPC `shooting_definir` (merge por cor no servidor).
//
// Grava NA HORA (fora do Salvar, como a vitrine e as Observações) e manda SÓ a cor alterada — a RPC preserva as outras.
// A lista de cores é a MESMA da vitrine (`modelo_variante_fotos_listar`, 3 origens), mas com queryKey PRÓPRIA.
// Card NOVO (sem `modeloId`): as cores só existem depois do BOM/produto salvo — "Salve o card primeiro".
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { DateField } from "@/components/shared/DateField";
import { corApelidoLabel } from "@/lib/variante";
import { mensagemErro } from "@/lib/erro-mensagem";
import { BotaoLeitura } from "@/components/shared/leitura-navegavel";

/** Cor do produto, vinda de `modelo_variante_fotos_listar` (só o que o shooting usa). */
interface CorRpc {
  ordem: number | null;
  cor_nome: string | null;
  cor_apelido_nome: string | null;
}

export type ShootingPorCor = Record<string, { foto?: boolean; data?: string | null }>;
type EstadoCor = { foto: boolean; data: string | null };

const MOTIVOS: Record<string, string> = {
  sem_cq: "Sem Controle de Qualidade para este modelo.",
  nao_encontrado_nesta_loja: "Modelo não encontrado nesta loja.",
};

export function ShootingPorCorSecao({
  modeloId,
  shootingVariantes,
  somenteLeitura = false,
}: {
  /** null = card novo (ainda sem cores salvas). */
  modeloId: string | null;
  /** `controle_qualidade.shooting_variantes` do CAD do modelo (null = sem CQ / nada marcado). */
  shootingVariantes: ShootingPorCor | null;
  somenteLeitura?: boolean;
}) {
  const qc = useQueryClient();
  // Valor otimista por cor enquanto a gravação/recarga não termina (evita o toggle "voltar" por um instante).
  const [otimista, setOtimista] = useState<Record<string, EstadoCor>>({});

  const { data: cores, isLoading, isError, refetch } = useQuery({
    queryKey: ["shooting-cores", modeloId],
    enabled: !!modeloId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("modelo_variante_fotos_listar" as any, { _modelo_id: modeloId } as any);
      if (error) throw error;
      return (data ?? []) as CorRpc[];
    },
  });

  const atual = (ordem: number): EstadoCor => {
    const k = String(ordem);
    if (otimista[k]) return otimista[k];
    const s = shootingVariantes?.[k];
    return { foto: s?.foto === true, data: s?.data || null };
  };

  const gravar = useMutation({
    mutationFn: async ({ ordem, estado }: { ordem: number; estado: EstadoCor }) => {
      const { data, error } = await supabase.rpc(
        "shooting_definir" as any,
        { _modelo_id: modeloId, _por_variante: { [String(ordem)]: { foto: estado.foto, data: estado.data } } } as any,
      );
      if (error) throw error;
      const r = data as { status?: string; motivo?: string } | null;
      if (r?.status !== "ok") throw new Error(MOTIVOS[r?.motivo ?? ""] ?? "Não foi possível gravar o shooting desta cor.");
      return r;
    },
    onMutate: ({ ordem, estado }) => setOtimista((o) => ({ ...o, [String(ordem)]: estado })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["plan-cq", modeloId] });
    },
    onError: (e: any) => toast.error(mensagemErro(e, "Não foi possível gravar o shooting desta cor.")),
    onSettled: (_d, _e, { ordem }) =>
      setOtimista((o) => {
        const { [String(ordem)]: _drop, ...resto } = o;
        return resto;
      }),
  });

  if (!modeloId) {
    return (
      <div className="grid gap-2">
        <Label>Shooting por cor</Label>
        <p className="text-sm text-muted-foreground">Salve o card primeiro para definir o shooting por cor.</p>
      </div>
    );
  }

  return (
    <div className="grid gap-2" data-testid="shooting-por-cor" data-corvo-alvo="shooting_feito">
      <Label>Shooting por cor</Label>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando cores…</p>
      ) : isError ? (
        <div className="flex items-center gap-2">
          <p className="text-sm text-amber-700 dark:text-amber-300">Não foi possível carregar as cores.</p>
          <BotaoLeitura variant="outline" size="sm" onAtivar={() => refetch()}>Tentar de novo</BotaoLeitura>
        </div>
      ) : !cores || cores.length === 0 ? (
        <p className="text-sm text-muted-foreground">Este produto ainda não tem cores (variantes) para definir o shooting.</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {cores.map((c, i) => {
            const ordem = c.ordem ?? i + 1;
            const rotulo = corApelidoLabel(c.cor_nome, c.cor_apelido_nome) || `Cor ${ordem}`;
            const est = atual(ordem);
            const pendente = gravar.isPending && gravar.variables?.ordem === ordem;
            return (
              <li key={ordem} className="flex flex-wrap items-center gap-3 rounded-md border p-2">
                <p className="min-w-0 flex-1 basis-24 truncate text-sm font-medium" title={rotulo}>{rotulo}</p>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch
                    checked={est.foto}
                    disabled={somenteLeitura || pendente}
                    aria-label={`Foto feita — ${rotulo}`}
                    onCheckedChange={(v) => gravar.mutate({ ordem, estado: { foto: v, data: est.data } })}
                  />
                  Foto feita
                </label>
                <DateField
                  value={est.data ?? ""}
                  disabled={somenteLeitura || pendente}
                  aria-label={`Data de shooting — ${rotulo}`}
                  className="w-40"
                  onCommit={(iso) => {
                    const nova = iso || null;
                    if (nova === (est.data ?? null)) return;
                    gravar.mutate({ ordem, estado: { foto: est.foto, data: nova } });
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
