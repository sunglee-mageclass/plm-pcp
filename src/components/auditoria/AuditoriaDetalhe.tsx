// O detalhe de um grupo da Auditoria: o que cada linha gravou (antes → depois), a ficha do que foi EXCLUÍDO, os avisos do banco (linhas cortadas, texto resumido,
// valor escondido por falta de permissão) e os atalhos "ver tudo deste produto / desta pessoa neste dia". Valores sempre pelo texto legível de `paresDaLinha`.
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { StatusBadge, type StatusTone } from "@/components/shared/StatusBadge";
import { ACAO_META, TEXTO_VALOR_OCULTO, rotuloDaAcaoCqPcp } from "@/lib/audit-legivel";
import { avisoLinhasNaoMostradas, paresDaLinha, partesDaDescricao, type ParDaLinha } from "@/lib/auditoria/agrupar";
import { modoDaFicha, valorDoPar, type ModoFicha } from "@/lib/auditoria/ficha";
import { PESSOA_SISTEMA, filtroPessoaNoDia, filtroVerTudoDoProduto, type FiltrosTela } from "@/lib/auditoria/filtros";
import type { GrupoAuditoria, LinhaAuditoria } from "@/lib/auditoria/leitor";
import { rotuloVerbo, tomDoVerbo } from "@/lib/auditoria/verbos";
import { useNomesDasLinhas } from "@/components/auditoria/useAuditoria";

function Campo({ modo, par }: { modo: ModoFicha; par: ParDaLinha }) {
  const v = valorDoPar(modo, par);
  return (
    <li className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-1">
      <span className="font-medium">{par.rotulo}:</span>
      {par.oculto ? (
        <span className="italic text-muted-foreground">{TEXTO_VALOR_OCULTO}</span>
      ) : v.antes !== null ? (
        <span className="flex flex-wrap items-baseline gap-1 break-words">
          <span className="text-muted-foreground line-through">{v.antes}</span>
          <span aria-hidden>→</span>
          <span className="sr-only">para</span>
          <span>{v.depois}</span>
        </span>
      ) : (
        <span className="break-words">{v.depois}</span>
      )}
    </li>
  );
}

function Linha({ linha, nomes, fuso }: { linha: LinhaAuditoria; nomes: Record<string, string>; fuso: string }) {
  const modo = modoDaFicha(linha.acao);
  const pares = paresDaLinha(linha, { nomes, fuso });
  const metaBase = (linha.acao ? ACAO_META[linha.acao] : undefined) ?? { label: rotuloVerbo(linha.verbo), tone: tomDoVerbo(linha.verbo) as StatusTone };
  // as 4 ações do CQ do PCP gravam `acao = 'editar'` (selo "Editou"): o selo ganha a frase própria, com o mesmo tom de antes
  const acaoCq = rotuloDaAcaoCqPcp(linha);
  const meta = acaoCq ? { ...metaBase, label: acaoCq } : metaBase;
  const { inicio, detalhe } = partesDaDescricao(linha.descricao);
  // o banco marcou a linha com valor escondido mas nenhum campo veio com a marca: o aviso aparece mesmo assim (falha fechado)
  const ocultoSemCampo = linha.oculto && !pares.some((p) => p.oculto);
  return (
    <li className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone={meta.tone} className="shrink-0">{meta.label}</StatusBadge>
        {inicio && inicio !== acaoCq && <span className="font-medium break-words">{inicio}</span>}
        {detalhe && <span className="text-muted-foreground break-words">— {detalhe}</span>}
        {linha.descricaoResumida && (
          <span className="text-muted-foreground" title="O sistema encurtou a frase para não mostrar valores. Os campos abaixo seguem completos.">
            (texto resumido)
          </span>
        )}
      </div>
      {ocultoSemCampo && <p className="italic text-muted-foreground">Alguns valores desta linha estão escondidos: {TEXTO_VALOR_OCULTO}.</p>}
      {modo === "excluido" && pares.length > 0 && <p className="font-semibold text-muted-foreground">Ficha do que foi excluído</p>}
      {pares.length > 0 && (
        <ul className="space-y-1.5 pl-1">
          {pares.map((p) => <Campo key={p.campo} modo={modo} par={p} />)}
        </ul>
      )}
    </li>
  );
}

export function AuditoriaDetalhe({ grupo, fuso, nomesExtras, onFiltrar }: {
  grupo: GrupoAuditoria;
  fuso: string;
  nomesExtras?: Record<string, string>;
  /** aplica o filtro do atalho (a tela zera os outros filtros) */
  onFiltrar: (parcial: Partial<FiltrosTela>) => void;
}) {
  const { nomes: nomesRef, carregando, erro, tentarDeNovo } = useNomesDasLinhas(grupo.linhas);
  const nomes = useMemo(() => (nomesExtras ? { ...nomesExtras, ...nomesRef } : nomesRef), [nomesExtras, nomesRef]);
  const aviso = avisoLinhasNaoMostradas(grupo);
  const produto = filtroVerTudoDoProduto(grupo);
  const pessoaNoDia = filtroPessoaNoDia(grupo, fuso);
  const doSistema = pessoaNoDia?.pessoa === PESSOA_SISTEMA;
  return (
    <div data-testid="auditoria-detalhe" className="space-y-3 border-t bg-muted/30 px-4 py-3 text-xs">
      {aviso && <p role="status" className="text-muted-foreground">{aviso}</p>}
      {(produto || pessoaNoDia) && (
        <div className="flex flex-wrap gap-2">
          {produto && <Button type="button" variant="outline" size="sm" onClick={() => onFiltrar(produto)}>Ver tudo deste produto</Button>}
          {pessoaNoDia && (
            <Button type="button" variant="outline" size="sm" onClick={() => onFiltrar(pessoaNoDia)}>
              {doSistema ? "Ver tudo do sistema neste dia" : "Ver tudo desta pessoa neste dia"}
            </Button>
          )}
        </div>
      )}
      {erro && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          <span>Não foi possível buscar os nomes (pessoa, cor, fornecedor…). Onde aparecer “(removido)”, pode ser só a falha da busca.</span>
          <Button type="button" variant="outline" size="sm" onClick={tentarDeNovo}>Tentar de novo</Button>
        </div>
      )}
      {carregando ? (
        <p className="text-muted-foreground">Carregando…</p>
      ) : grupo.linhas.length === 0 ? (
        <p className="text-muted-foreground">Esta gravação não traz detalhes.</p>
      ) : (
        <ul className="space-y-3">
          {grupo.linhas.map((l, i) => <Linha key={`${l.id ?? "sem-id"}-${i}`} linha={l} nomes={nomes} fuso={fuso} />)}
        </ul>
      )}
    </div>
  );
}
