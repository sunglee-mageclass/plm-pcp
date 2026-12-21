// Mural em Estilo & Engenharia: a coleção "na parede" (peças por lançamento e tecido). Casca da página (Task 1) + o QUADRO (Task 4): cabeçalho com o filtro de coleção
// e os interruptores, e as faixas › painéis › lançamentos › filas › peças, numa janela com zoom e arrastar (Task 5; a vista é guardada por pessoa e por conjunto de coleções).
// O painel lateral entra na Task 6; "Aprovações" fica "Em construção" até a Task 16.
// Sem permissão própria: quem vê o Planejamento de Produto vê o Mural (a rota usa `criacao_planejamento`).
import { useMemo, useState } from "react";
import { MuralCabecalho } from "@/components/mural/MuralCabecalho";
import { MuralQuadro, type EstadoQuadro } from "@/components/mural/MuralQuadro";
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { EmptyState } from "@/components/shared/EmptyState";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMuralColecoes } from "@/hooks/useMuralColecoes";
import { useMuralDados } from "@/hooks/useMuralDados";
import { useUserPref } from "@/hooks/useUiPrefs";
import { filtroDeChaves } from "@/lib/mural/filtro";
import { chaveDaVista } from "@/lib/mural/vista";

export type AbaMural = "quadro" | "aprovacoes";

/**
 * A aba do quadro. O filtro de coleção é guardado por usuário (`filtro:mural:colecoes`, as CHAVES das coleções) e pode ter coleção que não existe mais: só o que está nas
 * opções vai para a leitura, e a pref NUNCA é regravada com o resultado (só quando a própria pessoa muda o filtro).
 */
function AbaQuadro() {
  const colecoes = useMuralColecoes();
  const [guardadas, setGuardadas] = useUserPref("filtro", "mural", "colecoes", []);
  const [mostrarDatas, setMostrarDatas] = useState(true);
  const [mostrarReprovados, setMostrarReprovados] = useState(false);

  const opcoes = colecoes.opcoes;
  const { chaves, filtro } = useMemo(() => filtroDeChaves(guardadas, opcoes ?? []), [guardadas, opcoes]);
  const dados = useMuralDados(filtro, mostrarReprovados);

  // Ordem importa: erro e carregamento vêm ANTES do convite (quem tem filtro guardado nunca vê o convite piscar) e `pronto` só com a leitura concluída (`entrada !== null`).
  const estado: EstadoQuadro =
    colecoes.erro || dados.erro ? "erro"
    : colecoes.carregando ? "carregando"
    : chaves.length === 0 ? "convite"
    : dados.carregando || dados.entrada === null ? "carregando"
    : "pronto";

  const tentarDeNovo = () => {
    if (colecoes.erro) colecoes.tentarDeNovo();
    if (dados.erro) dados.tentarDeNovo();
  };

  return (
    <div className="space-y-4">
      <MuralCabecalho
        opcoes={opcoes ?? []}
        selecionadas={chaves}
        onSelecionar={setGuardadas}
        mostrarDatas={mostrarDatas}
        onMostrarDatas={setMostrarDatas}
        mostrarReprovados={mostrarReprovados}
        onMostrarReprovados={setMostrarReprovados}
      />
      <MuralQuadro estado={estado} faixas={dados.faixas} mostrarDatas={mostrarDatas} chavePref={chaveDaVista(chaves)} onTentarDeNovo={tentarDeNovo} />
    </div>
  );
}

export function MuralPage({ aba, onAba }: { aba: AbaMural; onAba: (aba: AbaMural) => void }) {
  return (
    <div className="space-y-4">
      <Breadcrumb items={[{ label: "Estilo & Engenharia", to: "/criacao" }, { label: "Mural" }]} />
      <div>
        <h1 className="text-2xl font-semibold">Mural</h1>
        <p className="text-sm text-muted-foreground">A coleção como na parede: peças por lançamento e tecido.</p>
      </div>
      <Tabs value={aba} onValueChange={(v) => onAba(v === "aprovacoes" ? "aprovacoes" : "quadro")}>
        <TabsList>
          <TabsTrigger value="quadro">Quadro</TabsTrigger>
          <TabsTrigger value="aprovacoes">Aprovações</TabsTrigger>
        </TabsList>
        <TabsContent value="quadro">
          <AbaQuadro />
        </TabsContent>
        <TabsContent value="aprovacoes">
          <EmptyState title="Em construção" description="As aprovações do Mural chegam em breve." />
        </TabsContent>
      </Tabs>
    </div>
  );
}
