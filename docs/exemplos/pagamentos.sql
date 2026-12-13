-- Exemplo de conferência de lotes fictícios, em centavos.
-- Uma chave deve aparecer exatamente uma vez e com o valor esperado.
-- Cada cenário representa um lote recebido, inclusive o lote vazio.
WITH
cenarios AS (
  SELECT 'saudavel' AS lote
  UNION ALL SELECT 'duplicata'
  UNION ALL SELECT 'compensado'
  UNION ALL SELECT 'chave_extra'
  UNION ALL SELECT 'vazio'
),
esperado AS (
  SELECT 'A' AS pagamento_id, 1200 AS centavos
  UNION ALL SELECT 'B', 800
),
recebido AS (
  SELECT 'saudavel' AS lote, 'A' AS pagamento_id, 1200 AS centavos
  UNION ALL SELECT 'saudavel', 'B', 800
  UNION ALL SELECT 'duplicata', 'A', 1200
  UNION ALL SELECT 'duplicata', 'A', 1200
  UNION ALL SELECT 'duplicata', 'B', 800
  UNION ALL SELECT 'compensado', 'A', 1100
  UNION ALL SELECT 'compensado', 'B', 900
  UNION ALL SELECT 'chave_extra', 'A', 1200
  UNION ALL SELECT 'chave_extra', 'C', 800
),
chaves AS (
  SELECT c.lote, e.pagamento_id FROM cenarios c CROSS JOIN esperado e
  UNION
  SELECT lote, pagamento_id FROM recebido
),
por_chave AS (
  SELECT lote, pagamento_id, COUNT(*) AS ocorrencias, SUM(centavos) AS soma
  FROM recebido
  GROUP BY lote, pagamento_id
),
conferencia AS (
  SELECT c.lote, c.pagamento_id, COALESCE(p.ocorrencias, 0) AS ocorrencias,
         e.centavos AS esperado_centavos, p.soma AS recebido_centavos,
         CASE
           WHEN e.pagamento_id IS NULL THEN 'inesperado'
           WHEN p.ocorrencias IS NULL THEN 'ausente'
           WHEN p.ocorrencias > 1 THEN 'duplicado'
           WHEN p.soma IS NULL OR p.soma <> e.centavos THEN 'valor_divergente'
           ELSE 'ok'
         END AS motivo
  FROM chaves c
  LEFT JOIN esperado e ON e.pagamento_id = c.pagamento_id
  LEFT JOIN por_chave p ON p.lote = c.lote AND p.pagamento_id = c.pagamento_id
)
SELECT lote, pagamento_id, ocorrencias, esperado_centavos, recebido_centavos, motivo,
       CASE WHEN MAX(CASE WHEN motivo = 'ok' THEN 0 ELSE 1 END)
                   OVER (PARTITION BY lote) = 0
            THEN 'conforme' ELSE 'bloqueado' END AS decisao_lote
FROM conferencia
ORDER BY lote, pagamento_id;
