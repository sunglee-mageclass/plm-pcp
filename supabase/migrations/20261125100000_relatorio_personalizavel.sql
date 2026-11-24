-- Relatorio personalizavel (Dashboard > Relatorio, 24/nov/2026): CATALOGO de dimensoes/medidas/filtros (WHITELIST de seguranca).
-- Desenho: docs/superpowers/specs/2026-11-24-relatorio-personalizavel-design.md (secao 4 e 7.1). Plano: .superpowers/sdd/2026-11-24-relatorio-personalizavel/.
--
--   public._relatorio_catalogo() -> jsonb  {dimensoes:[{key,rotulo,tipo,card}], medidas:[{key,rotulo,gate}], filtros:[...]}
--       (IMMUTABLE; EXECUTE revogado de PUBLIC/anon/authenticated; so service_role). Lista SO chave/rotulo/tipo/gate/card;
--       os fragmentos SQL de join de cada chave ficam embutidos no motor (_relatorio_executar_core), acrescentado nesta
--       MESMA migration pelas Tasks 3-4 (o COMMIT unico fica no fim do arquivo; o motor entra antes dele).
--
-- Fonte unica do lado TS: src/lib/relatorio/catalogo.ts. O teste tests/integration/relatorio-catalogo.test.ts garante
-- catalogo SQL == TS (anti-drift). Seguranca: nenhuma string do cliente vira SQL; so a CHAVE (whitelist) escolhe um fragmento fixo.
-- Trava: so catalogo (CREATE OR REPLACE FUNCTION + GRANT/REVOKE). Nada em tabelas, policies, auth/storage/realtime. Idempotente.
-- Volta: DROP FUNCTION public._relatorio_catalogo(); (e, se aplicado, as demais funcoes _relatorio_*/relatorio_* desta migration).
-- Banco ANTES do site. Aplicar fora de transacao de teste: psql -v ON_ERROR_STOP=1 -f <arquivo>. NUNCA \i dentro de BEGIN...ROLLBACK (o COMMIT vaza).
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
SET LOCAL transaction_timeout = '30s';

CREATE OR REPLACE FUNCTION public._relatorio_catalogo() RETURNS jsonb
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $fn$
  SELECT jsonb_build_object(
    'dimensoes', $dims$
    [
      {"key":"grupo","rotulo":"Grupo","tipo":"produto","card":1},
      {"key":"categoria","rotulo":"Categoria","tipo":"produto","card":1},
      {"key":"subcategoria1","rotulo":"Subcategoria 1","tipo":"produto","card":1},
      {"key":"subcategoria2","rotulo":"Subcategoria 2","tipo":"produto","card":1},
      {"key":"linha","rotulo":"Linha","tipo":"produto","card":1},
      {"key":"colecao","rotulo":"Coleção","tipo":"produto","card":1},
      {"key":"subcolecao","rotulo":"Subcoleção","tipo":"produto","card":1},
      {"key":"semana","rotulo":"Semana","tipo":"tempo","card":1},
      {"key":"mes","rotulo":"Mês","tipo":"tempo","card":1},
      {"key":"ano","rotulo":"Ano","tipo":"tempo","card":1},
      {"key":"estilista","rotulo":"Estilista","tipo":"processo","card":1},
      {"key":"modelista","rotulo":"Modelista","tipo":"processo","card":1},
      {"key":"origem","rotulo":"Origem","tipo":"produto","card":1},
      {"key":"etapa_kanban","rotulo":"Etapa (Desenvolvimento)","tipo":"processo","card":1},
      {"key":"etapa_planejamento","rotulo":"Etapa (Planejamento)","tipo":"processo","card":1},
      {"key":"lancado","rotulo":"Lançado","tipo":"processo","card":1},
      {"key":"mes_lancamento","rotulo":"Mês de lançamento","tipo":"tempo","card":1},
      {"key":"tamanho_tipo","rotulo":"Tamanho em","tipo":"produto","card":1},
      {"key":"versao","rotulo":"Versão","tipo":"produto","card":1},
      {"key":"tecido_principal","rotulo":"Tecido principal","tipo":"material","card":1},
      {"key":"tecido_qualquer","rotulo":"Tecido/Forro/Entretela","tipo":"material","card":2},
      {"key":"categoria_tecido","rotulo":"Categoria do tecido","tipo":"material","card":1},
      {"key":"subcategoria_tecido","rotulo":"Subcategoria do tecido","tipo":"material","card":1},
      {"key":"fornecedor_tecido","rotulo":"Fornecedor do tecido","tipo":"material","card":1},
      {"key":"aviamento","rotulo":"Aviamento","tipo":"material","card":2},
      {"key":"categoria_aviamento","rotulo":"Categoria do aviamento","tipo":"material","card":2},
      {"key":"material_aviamento","rotulo":"Material do aviamento","tipo":"material","card":2},
      {"key":"cor_aviamento","rotulo":"Cor do aviamento","tipo":"cor","card":2},
      {"key":"insumo","rotulo":"Insumo","tipo":"material","card":2},
      {"key":"tipo_insumo","rotulo":"Tipo de insumo","tipo":"material","card":2},
      {"key":"cor","rotulo":"Cor do produto","tipo":"cor","card":2},
      {"key":"cor_base","rotulo":"Cor base","tipo":"cor","card":2},
      {"key":"cor_apelido","rotulo":"Cor apelido","tipo":"cor","card":2},
      {"key":"loja_direcionamento","rotulo":"Loja (direcionamento)","tipo":"processo","card":2}
    ]
    $dims$::jsonb,
    'medidas', $meds$
    [
      {"key":"n_produtos","rotulo":"Nº de produtos","gate":"nenhum"},
      {"key":"n_familias","rotulo":"Nº de produtos (famílias)","gate":"nenhum"},
      {"key":"pecas_planejadas","rotulo":"Peças planejadas","gate":"nenhum"},
      {"key":"pecas_reais","rotulo":"Peças reais (CQ liberado)","gate":"nenhum"},
      {"key":"pecas_direcionadas","rotulo":"Peças direcionadas","gate":"nenhum"},
      {"key":"n_cores_medio","rotulo":"Cores por produto (média)","gate":"nenhum"},
      {"key":"n_versoes_medio","rotulo":"Versões por família (média)","gate":"nenhum"},
      {"key":"consumo_tecido_previsto_m","rotulo":"Consumo previsto de tecido (m)","gate":"nenhum"},
      {"key":"custo_previsto_medio","rotulo":"Custo previsto (média)","gate":"custo"},
      {"key":"custo_real_medio","rotulo":"Custo real (média)","gate":"custo"},
      {"key":"custo_previsto_total","rotulo":"Custo previsto (total)","gate":"custo"},
      {"key":"custo_real_total","rotulo":"Custo real (total)","gate":"custo"},
      {"key":"desvio_custo","rotulo":"Desvio real − previsto","gate":"custo"},
      {"key":"custo_tecido_medio","rotulo":"Custo de tecido (média)","gate":"custo"},
      {"key":"custo_aviamento_medio","rotulo":"Custo de aviamento (média)","gate":"custo"},
      {"key":"custo_mo_medio","rotulo":"Custo de mão de obra (média)","gate":"custo"},
      {"key":"preco_varejo_medio","rotulo":"Preço de venda (média)","gate":"preco_varejo"},
      {"key":"preco_atacado_medio","rotulo":"Preço de atacado (média)","gate":"preco_atacado"},
      {"key":"preco_sobre_custo","rotulo":"Preço ÷ custo","gate":"preco_ambos"},
      {"key":"leadtime_planejamento_dias","rotulo":"Dias em Planejamento (média)","gate":"nenhum"},
      {"key":"leadtime_kanban_dias","rotulo":"Dias em Desenvolvimento (média)","gate":"nenhum"},
      {"key":"leadtime_cad_corte_dias","rotulo":"Dias em CAD/Corte (média)","gate":"nenhum"},
      {"key":"leadtime_servicos_dias","rotulo":"Dias em Serviços (média)","gate":"nenhum"},
      {"key":"leadtime_cq_dias","rotulo":"Dias em CQ (média)","gate":"nenhum"},
      {"key":"leadtime_direcionamento_dias","rotulo":"Dias em Direcionamento (média)","gate":"nenhum"},
      {"key":"leadtime_lancamento_dias","rotulo":"Dias em Lançamento (média)","gate":"nenhum"},
      {"key":"leadtime_compra_dias","rotulo":"Dias em Compra (média)","gate":"nenhum"},
      {"key":"leadtime_total_dias","rotulo":"Lead time total (média)","gate":"nenhum"},
      {"key":"pct_reprovados","rotulo":"% reprovados","gate":"nenhum"},
      {"key":"pct_lancados","rotulo":"% lançados","gate":"nenhum"}
    ]
    $meds$::jsonb,
    'filtros', $fils$["periodo","colecoes","subcolecoes","origens","linhas","grupos","categorias","estilistas","etapas","lancado","incluir_reprovados","versoes"]$fils$::jsonb
  );
$fn$;

REVOKE EXECUTE ON FUNCTION public._relatorio_catalogo() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._relatorio_catalogo() TO service_role;

-- Pos-condicao de ACL: so o dono e o service_role executam o catalogo.
DO $pos$
BEGIN
  IF has_function_privilege('anon', 'public._relatorio_catalogo()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public._relatorio_catalogo()', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: _relatorio_catalogo ainda executavel por anon/authenticated' USING ERRCODE = 'P0001';
  END IF;
  IF NOT has_function_privilege('service_role', 'public._relatorio_catalogo()', 'EXECUTE') THEN
    RAISE EXCEPTION 'relatorio_acl: service_role sem EXECUTE em _relatorio_catalogo' USING ERRCODE = 'P0001';
  END IF;
END
$pos$;

-- [Tasks 3-4: o motor (_relatorio_executar_core, relatorio_executar, relatorio_opcoes) entra AQUI, antes do COMMIT.]

COMMIT;
