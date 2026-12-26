-- Valores fictícios em centavos. A projeção funciona sem criar tabelas.
WITH pagamentos AS (
  SELECT '2026-01-10' AS data_pagamento, 1200 AS centavos
  UNION ALL SELECT '2026-01-21', 800
  UNION ALL SELECT '2026-02-03', 1500
  UNION ALL SELECT '2026-02-15', 500
  UNION ALL SELECT '2026-02-24', 505
)
SELECT SUBSTR(data_pagamento, 1, 7) AS periodo, SUM(centavos) AS valor_centavos
FROM pagamentos
GROUP BY SUBSTR(data_pagamento, 1, 7)
ORDER BY periodo
