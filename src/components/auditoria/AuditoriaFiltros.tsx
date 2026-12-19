// Filtros da Auditoria num painel recolhível (o botão "Filtros" do padrão do sistema): Pessoa (com as removidas e o "Sistema"), Ação, Área, Loja (só super admin), Período
// (atalhos + datas) e a chave "Mostrar automáticos". Todos os rótulos são ligados ao controle (`label for` ⇄ `id`) para o leitor de tela. A lupa fica fora daqui (é uma só, no cabeçalho).
// Aqui só se monta o painel: a regra do filtro → RPC mora em `@/lib/auditoria/filtros`.
import { useId } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { DateField } from "@/components/shared/DateField";
import { FilterButton, type FilterConfig, type FilterOption } from "@/components/shared/filters";
import { OPCOES_AREA } from "@/lib/auditoria/areas";
import { PESSOA_SISTEMA, periodoPredefinido, type FiltrosTela, type PeriodoPredefinido } from "@/lib/auditoria/filtros";
import type { PessoasAuditoria } from "@/lib/auditoria/leitor";
import { OPCOES_VERBO_FILTRO } from "@/lib/auditoria/verbos";
import type { LojaDoFiltro } from "@/components/auditoria/useAuditoria";

const TODOS = "all";
const ATALHOS_PERIODO: ReadonlyArray<{ tipo: PeriodoPredefinido; rotulo: string }> = [
  { tipo: "hoje", rotulo: "Hoje" },
  { tipo: "7dias", rotulo: "7 dias" },
  { tipo: "30dias", rotulo: "30 dias" },
];

function ErroDeCarga({ texto, onTentar }: { texto: string; onTentar: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-destructive">
      <span>{texto}</span>
      <Button type="button" variant="outline" size="sm" onClick={onTentar}>Tentar de novo</Button>
    </div>
  );
}

export function AuditoriaFiltros({ filtros, onChange, onLimpar, pessoas, lojas, fuso }: {
  filtros: FiltrosTela;
  onChange: (parcial: Partial<FiltrosTela>) => void;
  onLimpar: () => void;
  pessoas: { dados: PessoasAuditoria | undefined; erro: boolean; tentarDeNovo: () => void };
  /** `null` = não é super admin (sem filtro de loja) */
  lojas: { dados: LojaDoFiltro[]; erro: boolean; tentarDeNovo: () => void } | null;
  fuso: string;
}) {
  const idDe = useId();
  const idAte = useId();
  const idAutomaticos = useId();
  const idAutomaticosDica = useId();

  const opcoesPessoa: FilterOption[] = [{ id: TODOS, nome: "Todas as pessoas" }];
  if (pessoas.dados?.sistema || filtros.pessoa === PESSOA_SISTEMA) opcoesPessoa.push({ id: PESSOA_SISTEMA, nome: "Sistema (ações automáticas)" });
  for (const p of pessoas.dados?.pessoas ?? []) {
    const nome = p.nome?.trim() || "Pessoa sem nome";
    opcoesPessoa.push({ id: p.userId, nome: p.removida ? `${nome} (removida)` : nome });
  }
  // a pessoa escolhida por um atalho pode não estar na lista (ainda carregando, ou a lista falhou): o seletor nunca fica em branco
  if (filtros.pessoa && !opcoesPessoa.some((o) => o.id === filtros.pessoa)) opcoesPessoa.push({ id: filtros.pessoa, nome: "Pessoa escolhida" });

  const lista: FilterConfig[] = [
    {
      label: "Pessoa", single: true, value: filtros.pessoa ?? TODOS, emptyValue: TODOS, options: opcoesPessoa,
      onChange: (v) => onChange({ pessoa: v === TODOS ? null : v }),
    },
    { label: "Ação", value: filtros.verbos, options: OPCOES_VERBO_FILTRO.map((o) => ({ id: o.value, nome: o.label })), onChange: (v) => onChange({ verbos: v }) },
    { label: "Área", value: filtros.areas, options: OPCOES_AREA.map((o) => ({ id: o.value, nome: o.label })), onChange: (v) => onChange({ areas: v }) },
  ];
  if (lojas) {
    lista.push({
      label: "Loja", single: true, value: filtros.tenantId ?? TODOS, emptyValue: TODOS,
      options: [{ id: TODOS, nome: "Todas as lojas" }, ...lojas.dados.map((l) => ({ id: l.id, nome: l.nome }))],
      onChange: (v) => onChange({ tenantId: v === TODOS ? null : v, pessoa: null }),
    });
  }

  const ativos = [
    filtros.pessoa !== null, filtros.verbos.length > 0, filtros.areas.length > 0, filtros.deDia !== "" || filtros.ateDia !== "",
    lojas !== null && filtros.tenantId !== null, filtros.mostrarSistema, filtros.modeloId !== null,
  ].filter(Boolean).length;

  return (
    <FilterButton filters={lista} activeCount={ativos} onClear={onLimpar}>
      <fieldset className="space-y-2">
        <legend className="text-xs font-medium">Período</legend>
        <div className="flex flex-wrap gap-1">
          {ATALHOS_PERIODO.map((a) => (
            <Button key={a.tipo} type="button" variant="outline" size="sm" onClick={() => onChange(periodoPredefinido(a.tipo, fuso))}>{a.rotulo}</Button>
          ))}
          {(filtros.deDia !== "" || filtros.ateDia !== "") && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ deDia: "", ateDia: "" })}>Limpar período</Button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <Label htmlFor={idDe} className="text-xs">De</Label>
            <DateField id={idDe} className="text-sm" value={filtros.deDia} onChange={(e) => onChange({ deDia: e.target.value })} />
          </div>
          <div className="grid gap-1">
            <Label htmlFor={idAte} className="text-xs">Até</Label>
            <DateField id={idAte} className="text-sm" value={filtros.ateDia} onChange={(e) => onChange({ ateDia: e.target.value })} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">O dia vale no horário da loja.</p>
      </fieldset>
      <div className="flex items-start gap-2">
        <Switch id={idAutomaticos} aria-describedby={idAutomaticosDica} checked={filtros.mostrarSistema} onCheckedChange={(v) => onChange({ mostrarSistema: v })} />
        <div className="grid gap-0.5">
          <Label htmlFor={idAutomaticos} className="text-sm">Mostrar automáticos</Label>
          <p id={idAutomaticosDica} className="text-xs text-muted-foreground">Inclui o que o sistema fez sozinho (rotinas e manutenção).</p>
        </div>
      </div>
      {pessoas.erro && <ErroDeCarga texto="Não foi possível carregar a lista de pessoas." onTentar={pessoas.tentarDeNovo} />}
      {lojas?.erro && <ErroDeCarga texto="Não foi possível carregar a lista de lojas." onTentar={lojas.tentarDeNovo} />}
    </FilterButton>
  );
}
