// Mural em Estilo & Engenharia: a coleção "na parede" (peças por lançamento e tecido). Casca da página (Task 1):
// cabeçalho + abas. O quadro entra na Task 4 e o painel lateral na Task 6; "Aprovações" fica "Em construção" até a Task 16.
// Sem permissão própria: quem vê o Planejamento de Produto vê o Mural (a rota usa `criacao_planejamento`).
import { Breadcrumb } from "@/components/shared/Breadcrumb";
import { EmptyState } from "@/components/shared/EmptyState";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type AbaMural = "quadro" | "aprovacoes";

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
          <div data-testid="mural-quadro" className="min-h-[50vh] rounded-lg border border-dashed" />
        </TabsContent>
        <TabsContent value="aprovacoes">
          <EmptyState title="Em construção" description="As aprovações do Mural chegam em breve." />
        </TabsContent>
      </Tabs>
    </div>
  );
}
