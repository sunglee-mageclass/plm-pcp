-- Inverso de 20261125105000_relatorio_personalizavel (Relatorio personalizavel: catalogo + MOTOR).
-- So DROP FUNCTION IF EXISTS das funcoes NOVAS desta migration (nenhuma funcao antiga do projeto foi redefinida; nenhum dado/tabela).
-- LIFO pela ordem de aplicacao: SITE antes (o site novo chama relatorio_executar); depois, quando existirem, os inversos das migrations
-- POSTERIORES da mesma frente (20261125110000_relatorios_salvos_down, e a relatorio_opcoes da Task 4 que entra NESTA migration:
-- acrescente aqui, ANTES do DROP do wrapper, o DROP de public.relatorio_opcoes()/_relatorio_opcoes_core(uuid)).
-- Nao ha dependencia de pg_depend entre as funcoes (corpos plpgsql/sql nao registram), a ordem abaixo e so por clareza.
SET client_encoding = 'UTF8';
BEGIN;
SET LOCAL lock_timeout = '1500ms';
DROP FUNCTION IF EXISTS public.relatorio_opcoes();
DROP FUNCTION IF EXISTS public._relatorio_opcoes_core(uuid);
DROP FUNCTION IF EXISTS public.relatorio_executar(jsonb);
DROP FUNCTION IF EXISTS public._relatorio_executar_core(uuid, jsonb);
DROP FUNCTION IF EXISTS public._relatorio_base_sql(text);
DROP FUNCTION IF EXISTS public._relatorio_medida_sql(text);
DROP FUNCTION IF EXISTS public._relatorio_dim_sql(text);
DROP FUNCTION IF EXISTS public._relatorio_filtro_lista(jsonb, text);
DROP FUNCTION IF EXISTS public._relatorio_data(jsonb, text);
DROP FUNCTION IF EXISTS public._relatorio_catalogo();
COMMIT;
