// Conteúdo de UMA aba de tipo na tela de Importar Dados (multi-tipo).
// Isola o bloco de análise de um único tipo (Tecido/Aviamento/Insumo/Produto/Modelo): contadores da identificação
// (novos · já existem · conflitos · parecidos · duplicados · não importar) + pendências + tabela de análise editável +
// aviso de fotos órfãs. Toda a interação (patch/decisão, trocar foto, cadastrar) sobe pra página, que guarda o estado POR TIPO.

import { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { StatusBadge, type StatusTone } from "@/components/shared/StatusBadge";
import { TabelaAnalise } from "@/components/importar/TabelaAnalise";
import { alvosDeFoto, casarFotos } from "@/lib/import/foto-match";
import { temPendenciaDeDecisao } from "@/lib/import/decisao";
import { contarAnalise, textosContagem, type ContagemAnalise } from "@/lib/import/identificacao-ui";
import type { OpcoesLookup } from "@/lib/import/lookup";
import type { EntidadeAgregada, EntityImportDescriptor } from "@/lib/import/types";

type Props = {
  descriptor: EntityImportDescriptor;
  entidades: EntidadeAgregada[];
  opcoes: OpcoesLookup;
  fotos: File[];
  onPatch: (chave: string, patch: Partial<EntidadeAgregada>) => void;
  onCadastrar: (tipo: "fornecedor" | "cor" | "categoria" | "apelido", nome: string, chave: string) => void;
  fotosManuais: Map<string, File>;
  onTrocarFoto: (chaveAlvo: string, file: File | null) => void;
};

/**
 * Conta as pendências abertas (campo obrigatório não resolvido ou decisão em aberto). "Não importar" (`decisao: pular`)
 * RESOLVE tudo da entidade: ela não vai ao servidor, então nem o conflito nem os campos em vermelho a bloqueiam.
 */
export function contarPendencias(entidades: EntidadeAgregada[]): number {
  return entidades.filter((e) => {
    if (e.decisao?.tipo === "pular") return false;
    const semForn = e.raw.fornecedor?.trim() && !e.cabecalho.empresa_id;
    // decisão ainda `pendente` (conflito, duplicado na planilha, só código da variante…): a pessoa precisa escolher um botão.
    const conflito = temPendenciaDeDecisao(e);
    // Cor pendente = cor DIGITADA que não casou (erro nos problemas), NÃO "variante sem cor":
    // insumo/aviamento sem cor têm `cor_id: null` LEGÍTIMO (variante só por tamanho). Cada
    // descriptor marca cor não resolvida como problema `erro`/cor_base (tecido: cor obrigatória).
    const corPend = e.problemas.some((p) => p.nivel === "erro" && (p.campo === "cor_base" || p.campo === "cor_apelido"));
    return semForn || conflito || corPend;
  }).length;
}

const TOM_CONTADOR: Record<keyof ContagemAnalise, StatusTone> = {
  novos: "success",
  jaExistem: "info",
  conflitos: "danger",
  parecidos: "warning",
  duplicados: "danger",
  naoImportar: "neutral",
};

export function AbaAnalise({
  descriptor,
  entidades,
  opcoes,
  fotos,
  onPatch,
  onCadastrar,
  fotosManuais,
  onTrocarFoto,
}: Props) {
  // fotos que não casaram com nenhuma cor (aviso; a foto agora é inline na tabela).
  const fotosOrfas = useMemo<string[]>(() => {
    if (!descriptor.temFoto || fotos.length === 0) return [];
    const alvos = alvosDeFoto(descriptor, entidades);
    const { orfas } = casarFotos(alvos.map((a) => ({ chave: a.chave, rotulo: a.rotulo })), fotos.map((f) => f.name));
    return orfas.map((o) => o.arquivo);
  }, [descriptor, entidades, fotos]);

  const pendencias = useMemo(() => contarPendencias(entidades), [entidades]);
  const contagem = useMemo(() => contarAnalise(entidades), [entidades]);

  return (
    <div className="space-y-4">
      {/* contadores da identificação (um balde por item) + pendências abertas */}
      <div className="flex flex-wrap gap-2" data-contadores>
        <Badge variant="secondary">{entidades.length} item(ns)</Badge>
        {textosContagem(contagem).map((c) => (
          <StatusBadge key={c.chave} tone={TOM_CONTADOR[c.chave]} data-contador={c.chave}>{c.texto}</StatusBadge>
        ))}
        {pendencias > 0 && <Badge variant="destructive">{pendencias} pendência(s)</Badge>}
      </div>

      <p className="text-xs text-muted-foreground flex items-center gap-1.5">
        Campos de cadastro são dropdown (vermelho = corrigir; sugestão automática no topo). Role à direita para todos os campos.
      </p>

      <TabelaAnalise
        descriptor={descriptor}
        entidades={entidades}
        opcoes={opcoes}
        arquivos={fotos}
        onPatch={onPatch}
        onCadastrar={onCadastrar}
        fotosManuais={fotosManuais}
        onTrocarFoto={onTrocarFoto}
      />

      {descriptor.temFoto && fotosOrfas.length > 0 && (
        <p className="text-xs text-amber-600">
          {fotosOrfas.length} foto(s) não casaram com nenhuma cor: {fotosOrfas.slice(0, 5).join(", ")}{fotosOrfas.length > 5 ? "…" : ""}
        </p>
      )}
    </div>
  );
}
