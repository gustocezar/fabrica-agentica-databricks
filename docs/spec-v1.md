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

## Dados de referência

Fonte de homologação `exemplo.piloto.pagamentos`, no `workspace-de-homologacao`. É uma captura de `exemplo.piloto.pagamentos` com [VALOR REMOVIDO] linhas e três colunas para os dois períodos de 2026. Os valores a seguir são do grupo `PAGAMENTO`.

| Medida | Outubro | Novembro | Variação relativa a outubro |
|---|---:|---:|---:|
| Quantidade | [VALOR REMOVIDO] | [VALOR REMOVIDO] | �[PERCENTUAL REMOVIDO] |
| Soma de valor pago | [VALOR REMOVIDO] | [VALOR REMOVIDO] | �[PERCENTUAL REMOVIDO] |

O [playbook](playbook-v1.md) descreve o teste e a evidência esperada.
