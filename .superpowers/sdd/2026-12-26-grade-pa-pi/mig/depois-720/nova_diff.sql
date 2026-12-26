CREATE OR REPLACE FUNCTION public._grade_comprado_diff(_antes jsonb, _depois jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- diferenca entre duas fotos da grade ({numero da cor: {"g": {tamanho: quantidade}}}) no formato do registro de auditoria da casa: 'Grade v<n> <tamanho>' -> {de, para}; so o que mudou.
  -- A chave segue o padrao que a Auditoria mostra a quem nao ve custo (quantidade de grade nao e dado de custo): nada de nome de cor na chave.
  RETURN coalesce((
    WITH a AS (
      SELECT e.key::integer AS vn, g.key AS tam, g.value AS n
        FROM jsonb_each(coalesce(_antes, '{}'::jsonb)) e CROSS JOIN LATERAL jsonb_each(public._grade_comprado_canon(e.value -> 'g')) g),
    d AS (
      SELECT e.key::integer AS vn, g.key AS tam, g.value AS n
        FROM jsonb_each(coalesce(_depois, '{}'::jsonb)) e CROSS JOIN LATERAL jsonb_each(public._grade_comprado_canon(e.value -> 'g')) g),
    u AS (
      SELECT coalesce(d.vn, a.vn) AS vn, coalesce(d.tam, a.tam) AS tam, a.n AS de, d.n AS para
        FROM a FULL JOIN d ON d.vn = a.vn AND d.tam = a.tam)
    SELECT jsonb_object_agg(
             'Grade v' || u.vn || ' ' || CASE WHEN position('|' in u.tam) > 0 THEN split_part(u.tam, '|', 2) ELSE u.tam END,
             jsonb_strip_nulls(jsonb_build_object('de', u.de, 'para', u.para)))
      FROM u WHERE u.de IS DISTINCT FROM u.para), '{}'::jsonb);
END
$function$
