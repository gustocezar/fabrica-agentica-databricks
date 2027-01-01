# Especificação da Fábrica Agêntica v1

## Objetivo

Um operador descreve uma análise, confere a revisão proposta e autoriza a consulta de leitura. A Fábrica entrega os agregados verificados em um dashboard React ou em um HTML interativo que abre offline. No fluxo do Microsoft Teams, o operador começa em um chat privado e continua no dashboard autenticado.

A [apresentação executiva](apresentacao-executiva.html) resume a jornada, o propósito dos módulos e os ganhos esperados para liderança e áreas de negócio com pagamentos fictícios. A [apresentação técnica](apresentacao-v1.html) detalha os módulos, os comandos e as evidências de aceite.

O [catálogo de entregas e gates](entregas-e-gates.md) descreve quando usar cada destino, a evidência esperada e as responsabilidades por perfil.

## Estado das entregas

| Componente | Estado |
|---|---|
| Painel completo | A `main` contém o painel de agentes no Mac e o código de implantação no Databricks Apps. A execução de agentes no workspace exige Claude no Unity AI Gateway. |
| Galeria de relatórios | Comparação por períodos, seis modelos, gráficos selecionáveis, filtros cruzados, fechamento financeiro, HTML offline e modo apresentação integrados à `main`. |
| Galeria publicada | A galeria de homologação opera sem Claude. A consulta por OAuth, a exportação e a abertura do pedido cifrado foram verificadas. O empacotamento da galeria isolada ainda precisa ser reproduzível a partir do Git. |
| Entrega por canal | A adaptação para Databricks Apps, a recomendação de destino, a seleção de porta local e o bot estão nos PRs [#53](https://github.com/gustocezar/fabrica-agentica-databricks/pull/53), [#54](https://github.com/gustocezar/fabrica-agentica-databricks/pull/54) e [#55](https://github.com/gustocezar/fabrica-agentica-databricks/pull/55). O bot foi testado com mensagem simulada. |
| Aceite de tarefas na galeria local | O PR #58 vincula a tarefa ao pedido exato e exige relatório Markdown, revisão verificada, HTML e documentação gerados. Codex CLI e Copilot Chat no VS Code passaram no ensaio sintético. |
| Importação Power BI | Piloto no painel local em homologação no [PR #58](https://github.com/gustocezar/fabrica-agentica-databricks/pull/58). A retomada seletiva após reinício foi verificada com a fixture de pagamentos. |
| Edição Power BI por código | No PR #58, a extração de PBIX/PBIT compatíveis prepara um PBIP editável. A edição adiciona medida TMDL e cartão PBIR opcional em uma cópia com ZIP e patches. Testes sintéticos aprovados. Cartão e DAX no Power BI Service pendentes. |
| CI do piloto Power BI | GitHub Actions executa os gates sintéticos. O YAML do Azure Pipelines reaproveita o harness e publica somente o manifesto. Execução em projeto Azure DevOps pendente. |
| Registro e teste em Teams real | Pendentes. A v1 e a integração dos três PRs dependem desse teste. |

## Requisitos e critérios de aceite

| Requisito | Como verificar |
|---|---|
| Fonte, métrica, agrupamento e datas | A revisão exibe a tabela autorizada, a dimensão, as medidas, o warehouse e as datas inclusivas. O operador revisa e autoriza antes da consulta. |
| Identidade e limites | O Databricks aplica as permissões do operador em consultas da galeria publicada. O servidor usa SQL parametrizado, aplica o mínimo de registros a cada grupo e bloqueia a exportação de resultados truncados ou sem evidência verificada. |
| Comparação | As duas consultas de referência conferem com a galeria. Variação é `(comparação - base) / abs(base)`; base zero ou grupo indisponível gera variação indisponível. |
| Interação e exportação | Os seis modelos, os gráficos ECharts, a busca e a seleção de métrica funcionam. O HTML exportado abre offline, conserva a captura e permite navegar em modo apresentação. |
| Aceite de tarefa | Para uma tarefa com aceite de pagamentos sintéticos, somente o papel responsável conclui com um Markdown e o ID da entrega do pedido aprovado. Antes da verificação ou sem documentação, a tentativa falha e as dependências ficam pendentes. HTML, Markdown e aceite devem ter as mesmas referências. |
| Teams | Em chat privado com o bot instalado, a mensagem gera um cartão. O botão abre a galeria autenticada, preenche o pedido e aguarda autorização antes de consultar. A pessoa recebe o mesmo resultado usando a fonte de homologação. |
| Release | Guarde a evidência do chat, da consulta e da exportação. Depois do aceite, integre #53, #54 e #55, nessa ordem, confira a `main` e publique a release. |

## Piloto de importação Power BI

| Requisito | Critério de aceite |
|---|---|
| Entrada e inventário | Aceitar link autenticado, PBIX, PBIT, TMDL e ZIP de TMDL no painel local. Inventariar páginas e visuais quando a definição de relatório estiver disponível. O TMDL contém o modelo. Para PBIX binário compatível, usar o adaptador opcional PBIXRay. |
| Extração e cópia editável | A partir de PBIX/PBIT compatível, extrair PBIR e serializar o modelo em TMDL. Preservar páginas, visuais e recursos byte a byte e vincular o relatório ao modelo local. Entregar manifesto quando a entrada for incompleta ou legada. |
| Importação em lote | Selecionar uma pasta e processar PBIX, PBIT, PBIP, TMDL e ZIP de TMDL. Sugerir versões pelo caminho e nome, manter as baselines de cada arquivo e registrar falhas por item. |
| Assessment e baseline | Gerar um snapshot JSON ao importar. Mostrar volumes por área e distinguir cobertura declarada, parcial e indisponível. Comparar com uma baseline carregada e destacar alterações de assinatura, inclusive com totais iguais. Associar a evidência de homologação ao identificador da baseline. |
| Inventário por partição | Registrar partição, modo, tipo de fonte, conector, assinatura da expressão e candidato UC quando disponível. A baseline exportada omite os textos de M/SQL. Conferir os candidatos com a fonte autorizada. |
| Plano de melhoria e benchmark | Priorizar propostas com base no inventário. Comparar medianas de execução e abertura somente para o mesmo cenário, método e cache. Registrar candidatos físicos do Power Query M e cruzá-los com as fontes autorizadas na validação. |
| Rota Genie Code | Exportar o comando e o manifesto vinculados à baseline. Importar a definição AI/BI gerada, comparar sua estrutura com a rota da Fábrica e registrar o valor observado em cada rascunho. |
| Paridade com Genie Agent | Comparar Valor Pago e Mês Anterior em dois recortes nas quatro rotas. Distinguir branco, zero e resultado ausente. Emitir recibo apenas quando as 16 comparações coincidirem e as rotas tiverem referência de evidência. Aceite nos serviços reais pendente. |
| Mapeamento e linhagem | O operador confirma o vínculo entre uma medida DAX `SUM` de uma coluna e uma coluna numérica de uma fonte autorizada. A evidência informa a visibilidade no `information_schema` e se há um evento de coluna nos 90 dias anteriores. O histórico do Unity Catalog informa atividade sobre o objeto físico. O vínculo com o visual do Power BI depende da definição disponível e do mapeamento conferido. |
| Paridade numérica | Executar a soma sobre a tabela ou view autorizada, respeitando o mínimo configurado de linhas. Usar o mesmo recorte e a mesma unidade do Power BI. Obter ou informar o valor de referência e registrar coincidência, divergência ou pendência por destino. Comparar o indicador e a descrição do modelo. Reconsultar uma vez em caso de divergência e registrar valores, contagem e nulos no diagnóstico. |
| Evolução e reversão do PBIP | Criar a medida e, se solicitado, o cartão numa cópia, preservar o original, exportar ZIP e patches. Reaplicar e reverter o diff. No Power BI Service, confirmar o cartão nos dois recortes, regressão do indicador original e ausência do novo cartão após a reversão. |
| Fidelidade visual | Conferir o cartão no rascunho AI/BI, a prévia React e o HTML autorizado aberto offline. Marcar o layout como adaptado enquanto a reconstrução abranger apenas um cartão. |
| Identidade e publicação | Registrar a identidade efetiva do warehouse e o resultado de acesso em cada destino. Testar perfis autorizado e restrito para avaliar RLS, OLS e políticas Databricks. O painel exporta o rascunho AI/BI e exige autorização explícita para gerar o HTML com o agregado. |

O ensaio local cobre soma simples, retomada seletiva em dois recortes e paridade React e HTML offline. O cartão AI/BI no workspace e os perfis de acesso exigem homologação própria. [Matriz de fidelidade](matriz-fidelidade-power-bi.md#matriz-por-medida-no-painel)

## Dados de referência

Use uma fonte sintética configurada no workspace de homologação. No exemplo abaixo, o grupo A tem quatro lançamentos fictícios, com valores de 5,00 e 7,00 em janeiro e 6,00 e 9,00 em fevereiro.

| Medida | Janeiro | Fevereiro | Variação relativa a janeiro |
|---|---:|---:|---:|
| Quantidade | 2 | 2 | 0% |
| Soma de valor pago | 12,00 | 15,00 | +25% |

O [playbook](playbook-v1.md) descreve o teste e a evidência esperada.
