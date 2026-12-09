// Prévia do Importar fotos por cor: o que vai receber foto (uma linha por cor, com miniatura) e o que fica de fora
// (agrupado pelo motivo). É só apresentação: o plano vem pronto de `montarPlano` e toda ação sobe por callback, então
// quem guarda o estado (`escolhido`, `desmarcados`) e recalcula o plano é a tela (`ImportarFotosPorCor`).
// Os textos dos motivos vêm de `textoMotivo` (fonte única, aprovada pelo dono): nada de texto de motivo escrito aqui.
import { useEffect, useMemo, useState, type JSX } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import type { Catalogo } from "@/lib/import/fotos-cor/catalogo";
import { textoMotivo } from "@/lib/import/fotos-cor/textos";
import type { ItemCatalogo, PlanoFotos } from "@/lib/import/fotos-cor/tipos";
import { corApelidoLabel } from "@/lib/variante";

export type PreviaFotosPorCorProps = {
  plano: PlanoFotos;
  /** Os arquivos do lote por id (o mesmo `arquivoId` do plano): as miniaturas saem daqui. */
  arquivos: Map<string, File>;
  contagem: Catalogo["contagem"];
  /** Cores com SKU até a cor no catálogo (`catalogo.itens.length`); `contagem.produtos` conta produtos, não cores. */
  nCoresComSku: number;
  /** Ids que a pessoa mandou não importar: define o estado da caixa "importar". */
  desmarcados: Set<string>;
  onEscolher: (chaveAlvo: string, arquivoId: string) => void;
  onAlternarImportar: (arquivoId: string) => void;
};

type ArquivoDeFora = PlanoFotos["deFora"][number];
type Grupo = {
  chave: string;
  codigo: ArquivoDeFora["motivo"]["codigo"];
  texto: string;
  arquivos: ArquivoDeFora[];
};

/** Ordem alfabética do português, com números pelo valor (a mesma do plano, para o select não mudar de ordem). */
const compararNomes = (a: string, b: string): number =>
  a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });

/** `COR - APELIDO`, ou só a cor (o mesmo rótulo dos textos dos motivos e do card). */
const rotuloCor = (i: ItemCatalogo): string => corApelidoLabel(i.corNome, i.apelidoNome);

/**
 * Agrupa os arquivos de fora pelo motivo: o texto do motivo aparece UMA vez e os arquivos ficam embaixo dele. O plano já
 * vem ordenado por código do motivo (depois nome), então os grupos saem na mesma ordem. Motivos cujo texto depende do
 * produto (já tinha foto, outra foto no lote…) formam um grupo por texto.
 */
function agruparPorMotivo(deFora: ArquivoDeFora[]): Grupo[] {
  const grupos = new Map<string, Grupo>();
  for (const f of deFora) {
    const texto = textoMotivo(f.motivo);
    const chave = `${f.motivo.codigo}|${texto}`;
    const g = grupos.get(chave);
    if (g) g.arquivos.push(f);
    else grupos.set(chave, { chave, codigo: f.motivo.codigo, texto, arquivos: [f] });
  }
  return [...grupos.values()];
}

/**
 * Miniatura de 56 px feita do próprio arquivo escolhido (sem subir nada). A URL é criada ao montar e revogada ao
 * desmontar (ou quando o arquivo da linha muda), então nenhuma fica presa na memória.
 */
function Miniatura({ arquivo, nome }: { arquivo: File | undefined; nome: string }): JSX.Element {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!arquivo) {
      setUrl(null);
      return;
    }
    const nova = URL.createObjectURL(arquivo);
    setUrl(nova);
    return () => URL.revokeObjectURL(nova);
  }, [arquivo]);
  return (
    <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md border bg-muted">
      {url && (
        <img
          src={url}
          alt={nome}
          loading="lazy"
          decoding="async"
          className="h-14 w-14 object-cover"
        />
      )}
    </div>
  );
}

export function PreviaFotosPorCor({
  plano,
  arquivos,
  contagem,
  nCoresComSku,
  desmarcados,
  onEscolher,
  onAlternarImportar,
}: PreviaFotosPorCorProps): JSX.Element {
  const { aGravar, deFora } = plano;
  const grupos = useMemo(() => agruparPorMotivo(deFora), [deFora]);

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground" data-info-catalogo>
        {`Catálogo: ${nCoresComSku} cores com SKU · ${contagem.semRef} produtos sem REF fora · ${contagem.semSigla} cores sem sigla fora`}
      </p>

      <section className="space-y-2" data-secao="a-gravar">
        <h3 className="text-sm font-semibold">
          {aGravar.length > 0
            ? `${aGravar.length} vão receber foto`
            : "Nenhuma foto vai ser gravada"}
        </h3>
        {aGravar.length > 0 && (
          <ul className="space-y-2">
            {aGravar.map((l) => {
              // A vencedora e as outras do mesmo lote que casaram com a MESMA cor, em ordem alfabética estável.
              const opcoes = [{ arquivoId: l.arquivoId, nome: l.nome }, ...l.alternativas].sort(
                (a, b) => compararNomes(a.nome, b.nome),
              );
              return (
                <li
                  key={l.chaveAlvo}
                  data-linha-a-gravar={l.arquivoId}
                  className="flex flex-wrap items-center gap-3 rounded-md border p-2"
                >
                  <Miniatura key={l.arquivoId} arquivo={arquivos.get(l.arquivoId)} nome={l.nome} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{l.item.nome}</p>
                    <p className="text-xs text-muted-foreground">
                      {`REF ${l.item.ref} · ${rotuloCor(l.item)} · `}
                      <span className="font-mono">{l.item.skuCor}</span>
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{l.nome}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-3">
                    {l.alternativas.length > 0 && (
                      <label className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span>Usar outra foto</span>
                        <select
                          aria-label="Usar outra foto"
                          className="h-8 max-w-56 rounded-md border bg-card px-2 text-xs text-foreground"
                          value={l.arquivoId}
                          onChange={(e) => onEscolher(l.chaveAlvo, e.target.value)}
                        >
                          {opcoes.map((o) => (
                            <option key={o.arquivoId} value={o.arquivoId}>
                              {o.nome}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox
                        aria-label="importar"
                        checked={!desmarcados.has(l.arquivoId)}
                        onCheckedChange={() => onAlternarImportar(l.arquivoId)}
                      />
                      importar
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {deFora.length > 0 && (
        <section className="space-y-2" data-secao="de-fora">
          <h3 className="text-sm font-semibold">{`${deFora.length} ficam de fora`}</h3>
          <div className="space-y-3">
            {grupos.map((g) => (
              <div key={g.chave} data-motivo={g.codigo} className="rounded-md border p-3">
                <p className="text-sm">{g.texto}</p>
                <ul className="mt-2 space-y-1">
                  {g.arquivos.map((f) => {
                    const m = f.motivo;
                    return (
                      <li
                        key={f.arquivoId}
                        className="flex items-center gap-2 text-xs text-muted-foreground"
                      >
                        {m.codigo === "desmarcada" && (
                          // R15: quem foi desmarcado volta pela mesma caixa (marcar de novo devolve a cor à lista de cima).
                          <Checkbox
                            aria-label="importar"
                            checked={!desmarcados.has(f.arquivoId)}
                            onCheckedChange={() => onAlternarImportar(f.arquivoId)}
                          />
                        )}
                        <span className="truncate">{f.nome}</span>
                        {m.codigo === "desmarcada" && (
                          <span className="truncate">
                            {`— ${m.item.nome} · ${rotuloCor(m.item)} · ${m.item.skuCor}`}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
