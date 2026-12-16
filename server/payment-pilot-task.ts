/** These files are copied into a credential-free repository created by the local pilot. */
export const paymentPilotSql = 'sql/reconciliar.sql';

export const paymentPilotFiles: Record<string, string> = {
  'AGENTS.md': `# Piloto Databricks da Fábrica

Leia TASK.md e a habilidade .agents/skills/databricks-pagamentos/SKILL.md antes de editar.
Use somente dados sintéticos da especificação e altere apenas sql/reconciliar.sql.
A tarefa é local. A pessoa submete o SHA do commit da entrega no painel.
`,
  '.agents/skills/databricks-pagamentos/SKILL.md': `---
name: databricks-pagamentos
description: Implementar a reconciliação SQL do piloto Databricks da Fábrica com dados sintéticos.
---

Use SQL compatível com Databricks SQL e SQLite para que a Fábrica faça a conferência local.
Considere as chaves dos dois lados e agregue o lote recebido por identificador antes da comparação.
Preserve centavos inteiros e distinga pagamento ausente, inesperado, duplicado e com valor divergente.
Faça um commit Git com o arquivo autorizado e informe seu SHA completo.
`,
  'TASK.md': `# T1 · Reconciliação Databricks SQL

Implemente uma consulta de leitura em sql/reconciliar.sql. Trabalhe somente neste arquivo.
A Fábrica fornece duas tabelas de entrada na verificação:

- esperado(pagamento_id, centavos), com uma linha por identificador.
- recebido(pagamento_id, centavos), com zero ou mais ocorrências por identificador.

Retorne exatamente uma linha por chave presente em qualquer lado, com as colunas pagamento_id e motivo.
Classifique como inesperado quando a chave não estiver em esperado, ausente quando não houver recebimento,
duplicado quando houver mais de um recebimento, valor_divergente quando o valor recebido for diferente
e ok quando houver uma única ocorrência com o valor esperado. Siga essa ordem de precedência.
Os identificadores são texto não nulo e os valores são inteiros em centavos.
Use apenas uma consulta SELECT ou WITH ... SELECT, sem alterações de dados ou configuração.
O total do lote pode coincidir mesmo com valores individuais divergentes.
A Fábrica confronta cada linha com os resultados esperados e só então libera a etapa seguinte.
`,
  '.gitignore': 'FABRICA-ATTEMPT.json\n',
  [paymentPilotSql]: '-- Implementar a consulta descrita em TASK.md.\n',
};
