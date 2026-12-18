# Especificação da Fábrica Agêntica v1

## Objetivo

Um operador descreve uma análise, confere a revisão proposta e autoriza a consulta de leitura. A Fábrica entrega os agregados verificados em um dashboard React ou em um HTML interativo que abre offline. No fluxo do Microsoft Teams, o operador começa em um chat privado e continua no dashboard autenticado.

## Estado das entregas

| Componente | Estado |
|---|---|
| Painel completo | A `main` contém o painel de agentes no Mac e o código de implantação no Databricks Apps. A execução de agentes no workspace exige Claude no Unity AI Gateway. |
| Galeria de relatórios | Comparação por períodos, três layouts, gráficos selecionáveis, exportação HTML e modo apresentação integrados na `main` pelos PRs #51 e #52. |
| Galeria publicada | A instância de homologação no `workspace-de-homologacao` opera sem Claude. A consulta por OAuth, a exportação e a abertura do pedido cifrado foram verificadas. O empacotamento da galeria isolada ainda precisa ser reproduzível a partir do Git. |
| Entrega por canal | A adaptação para Databricks Apps, a recomendação de destino, a seleção de porta local e o bot estão nos PRs [#53](https://github.com/gustocezar/fabrica-agentica-databricks/pull/53), [#54](https://github.com/gustocezar/fabrica-agentica-databricks/pull/54) e [#55](https://github.com/gustocezar/fabrica-agentica-databricks/pull/55). O bot foi testado com mensagem simulada. |
| Importação Power BI | Piloto no painel local em homologação no [PR #58](https://github.com/gustocezar/fabrica-agentica-databricks/pull/58). A verificação de uma medida simples já passou no warehouse do `workspace-de-homologacao`. |
| Registro e teste em Teams real | Pendentes. A v1 e a integração dos três PRs dependem desse teste. |

## Requisitos e critérios de aceite

| Requisito | Como verificar |
|---|---|
| Fonte, métrica, agrupamento e datas | A revisão exibe a tabela autorizada, a dimensão, as medidas, o warehouse e as datas inclusivas. O operador revisa e autoriza antes da consulta. |
| Identidade e limites | O Databricks aplica as permissões do operador em consultas da galeria publicada. O servidor usa SQL parametrizado, aplica o mínimo de registros a cada grupo e bloqueia a exportação de resultados truncados ou sem evidência verificada. |
| Comparação | As duas consultas de referência conferem com a galeria. Variação é `(comparação - base) / abs(base)`; base zero ou grupo indisponível gera variação indisponível. |
| Interação e exportação | Os três layouts, barras e pontos, busca e seleção de métrica funcionam. O HTML exportado abre offline, conserva a captura e permite navegar em modo apresentação. |
| Teams | Em chat privado com o bot instalado, a mensagem gera um cartão. O botão abre a galeria autenticada, preenche o pedido e aguarda autorização antes de consultar. A pessoa recebe o mesmo resultado usando a fonte de homologação. |
| Release | Guarde a evidência do chat, da consulta e da exportação. Depois do aceite, integre #53, #54 e #55, nessa ordem, confira a `main` e publique a release. |

## Piloto de importação Power BI

| Requisito | Critério de aceite |
|---|---|
| Entrada e inventário | Aceitar link autenticado, PBIX, PBIT, TMDL e ZIP de TMDL no painel local. Inventariar páginas e visuais quando a definição de relatório estiver disponível. O TMDL contém o modelo. Para PBIX binário compatível, usar o adaptador opcional PBIXRay. |
| Importação em lote | Selecionar uma pasta e processar PBIX, PBIT, PBIP, TMDL e ZIP de TMDL. Sugerir versões pelo caminho e nome, manter as baselines de cada arquivo e registrar falhas por item. |
| Assessment e baseline | Gerar um snapshot JSON ao importar. Mostrar volumes por área e distinguir cobertura declarada, parcial e indisponível. Comparar com uma baseline carregada e destacar alterações de assinatura, inclusive com totais iguais. Associar a evidência de homologação ao identificador da baseline. |
| Plano de melhoria e benchmark | Priorizar propostas com base no inventário. Comparar medianas de execução e abertura somente para o mesmo cenário, método e cache. Registrar candidatos físicos do Power Query M e cruzá-los com as fontes autorizadas na validação. |
| Rota Genie Code | Exportar o comando e o manifesto vinculados à baseline. Importar a definição AI/BI gerada, comparar sua estrutura com a rota da Fábrica e registrar o valor observado em cada rascunho. |
| Mapeamento e linhagem | O operador confirma o vínculo entre uma medida DAX `SUM` de uma coluna e uma coluna numérica de uma fonte autorizada. A evidência informa a visibilidade no `information_schema` e se há um evento de coluna nos 90 dias anteriores. O histórico do Unity Catalog informa atividade sobre o objeto físico. O vínculo com o visual do Power BI depende da definição disponível e do mapeamento conferido. |
| Paridade numérica | Executar a soma sobre a tabela ou view autorizada, respeitando o mínimo configurado de linhas. Usar o mesmo recorte e a mesma unidade do Power BI. Obter ou informar o valor de referência e registrar coincidência, divergência ou pendência por destino. Comparar o indicador e a descrição do modelo. Reconsultar uma vez em caso de divergência e registrar valores, contagem e nulos no diagnóstico. |
| Fidelidade visual | Conferir o cartão no rascunho AI/BI, a prévia React e o HTML autorizado aberto offline. Marcar o layout como adaptado enquanto a reconstrução abranger apenas um cartão. |
| Identidade e publicação | Registrar a identidade efetiva do warehouse e o resultado de acesso em cada destino. Testar perfis autorizado e restrito para avaliar RLS, OLS e políticas Databricks. O painel exporta o rascunho AI/BI e exige autorização explícita para gerar o HTML com o agregado. |

Na view sintética `exemplo.piloto.pagamentos`, o SQL do cartão AI/BI, a prévia React e o HTML offline retornaram **3.529.400 centavos**. O teste confirmou a visibilidade da coluna e um evento de linhagem no Unity Catalog. A validação visual no AI/BI e o teste com perfis corporativos distintos seguem pendentes. O piloto cobre uma soma simples por execução. Fórmulas DAX complexas e a reconstrução completa de páginas e interações permanecem fora do aceite atual. [Matriz de fidelidade](matriz-fidelidade-power-bi.md#matriz-por-medida-no-painel)

## Dados de referência

Fonte de homologação `exemplo.piloto.pagamentos`, no `workspace-de-homologacao`. É uma captura de `exemplo.piloto.pagamentos` com [VALOR REMOVIDO] linhas e três colunas para os dois períodos de 2026. Os valores a seguir são do grupo `PAGAMENTO`.

| Medida | Outubro | Novembro | Variação relativa a outubro |
|---|---:|---:|---:|
| Quantidade | [VALOR REMOVIDO] | [VALOR REMOVIDO] | �[PERCENTUAL REMOVIDO] |
| Soma de valor pago | [VALOR REMOVIDO] | [VALOR REMOVIDO] | �[PERCENTUAL REMOVIDO] |

O [playbook](playbook-v1.md) descreve o teste e a evidência esperada.
