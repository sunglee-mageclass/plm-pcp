-- Equipe do modelo DINAMICA (Cronograma & Pilotos) - Task 1: tabela filha modelo_colaboradores + copia dos dados legados + bump de rev.
-- Troca os campos fixos de equipe de `modelos` (modelista_id, piloteiro1/2/3_id, data_piloto1/2/3) por N linhas
-- (colaborador + tipo + data + ordem). As colunas LEGADAS de `modelos` NAO sao tocadas (nem lidas por esta migration alem da copia).
--
-- Padrao de filha de card = modelo_servico_mo: id/tenant_id/modelo_id/.../created_at/updated_at, set_tenant_id_trg, RLS ligada.
--   - SEM UNIQUE (o mesmo tipo repete; a UI numera "Piloteiro 1, 2, ..."), `ordem` define a posicao.
--   - LEITURA: policy tenant_select PERMISSIVE por tenant_id = get_user_tenant_id() (so SELECT; Realtime le como authenticated).
--   - ESCRITA: SO por RPC SECURITY DEFINER (Task 2) - invariante 9: authenticated/anon NAO tem INSERT/UPDATE/DELETE
--     (REVOKE ALL dos dois + GRANT SELECT so a authenticated: anon sem nenhum privilegio, authenticated sem TRUNCATE/REFERENCES/
--     TRIGGER/MAINTAIN - mesma faxina da S5; tabela nova nasce sem ela no default ACL).
--   - REV: trg_colab_bump chama fn_colab_bump_modelo (a MESMA funcao das outras filhas de card; NAO ha funcao nova). A tabela tem `id`
--     (exigencia do 2o criterio do bump).
--
-- Trava: CREATE TABLE com FK (ShareRowExclusive em `modelos`/`colaboradores`/`tenants`, ms) e CREATE POLICY (hook supautils:
-- AccessExclusive nas tabelas de auth/storage ate o COMMIT do statement). Por isso NAO ha BEGIN/COMMIT: cada statement e uma txn
-- curta em psql -f (a policy trava auth/storage so por ms); a copia de dados e UM unico INSERT (atomico). Tudo idempotente
-- (IF NOT EXISTS / DROP IF EXISTS / NOT EXISTS por modelo): se um statement falhar (55P03/40P01), rode o arquivo de novo.
-- HORARIO CALMO na ida. A copia NAO apaga nem altera nada em `modelos`.

SET lock_timeout = '3s';

CREATE TABLE IF NOT EXISTS public.modelo_colaboradores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id),
  modelo_id uuid NOT NULL REFERENCES public.modelos(id) ON DELETE CASCADE,
  colaborador_id uuid REFERENCES public.colaboradores(id),
  tipo text NOT NULL,
  data date,
  ordem int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_modelo_colaboradores_modelo ON public.modelo_colaboradores (modelo_id);
CREATE INDEX IF NOT EXISTS idx_modelo_colaboradores_tenant ON public.modelo_colaboradores (tenant_id);
CREATE INDEX IF NOT EXISTS idx_modelo_colaboradores_colaborador ON public.modelo_colaboradores (colaborador_id) WHERE colaborador_id IS NOT NULL;

ALTER TABLE public.modelo_colaboradores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_select ON public.modelo_colaboradores;
CREATE POLICY tenant_select ON public.modelo_colaboradores
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (tenant_id = public.get_user_tenant_id());

REVOKE ALL ON TABLE public.modelo_colaboradores FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.modelo_colaboradores TO authenticated;
-- service_role e postgres mantem o grant do default ACL (manutencao/RPC DEFINER).

DROP TRIGGER IF EXISTS set_tenant_id_trg ON public.modelo_colaboradores;
CREATE TRIGGER set_tenant_id_trg BEFORE INSERT ON public.modelo_colaboradores
  FOR EACH ROW EXECUTE FUNCTION public.set_tenant_id();

-- Copia dos dados legados (idempotente): Modelista (ordem 0) + Piloteiro 1..3 (ordem 1..3, com a data de cada piloto).
-- So entra posicao com pessoa OU data. O NOT EXISTS por modelo e a guarda de reentrancia (modelo que ja tem linha nao e recopiado,
-- inclusive depois que a equipe passar a ser editada pela tela). `data_piloto*` e lido via ::text para tolerar coluna date OU text
-- (texto vazio/so espaco = sem data).
-- O gatilho de bump de rev e criado DEPOIS da copia, de proposito: a copia nao muda o conteudo do card, entao nao deve subir `rev`
-- (nem disparar fn_audit/filas do kanban e do custo em todo card com equipe).
INSERT INTO public.modelo_colaboradores (tenant_id, modelo_id, colaborador_id, tipo, data, ordem)
SELECT m.tenant_id, m.id, v.cid, v.tipo, v.data, v.ordem
FROM public.modelos m
CROSS JOIN LATERAL (VALUES
  (m.modelista_id,  'modelista', NULL::date,                                       0),
  (m.piloteiro1_id, 'piloteiro', nullif(btrim(m.data_piloto1::text), '')::date,    1),
  (m.piloteiro2_id, 'piloteiro', nullif(btrim(m.data_piloto2::text), '')::date,    2),
  (m.piloteiro3_id, 'piloteiro', nullif(btrim(m.data_piloto3::text), '')::date,    3)
) AS v(cid, tipo, data, ordem)
WHERE (v.cid IS NOT NULL OR v.data IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM public.modelo_colaboradores mc WHERE mc.modelo_id = m.id);

-- Bump de rev do card (mesma funcao das outras filhas; so a partir daqui, com a copia ja feita).
DROP TRIGGER IF EXISTS trg_colab_bump ON public.modelo_colaboradores;
CREATE TRIGGER trg_colab_bump AFTER INSERT OR UPDATE OR DELETE ON public.modelo_colaboradores
  FOR EACH ROW EXECUTE FUNCTION public.fn_colab_bump_modelo();

RESET lock_timeout;
