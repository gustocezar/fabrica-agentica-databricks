# Reconstrução e fidelidade do piloto Power BI

O exemplo sintético contém uma página **Pagamentos** e um cartão **Valor Pago**. A definição PBIR liga o cartão à medida DAX `SUM(Pagamentos[valor])`. A reconstrução traduz essa medida para SQL sobre cinco pagamentos fictícios, com valores em centavos. O gerador verifica essa ligação e recusa a emissão se a fórmula de referência mudar. A tradução deste piloto é específica para essa medida e esse exemplo.

## Gerar o kit

Use Python 3.10+ e, para compilar React, Node 23.6+ com as dependências do repositório. Execute na raiz do checkout.

```bash
python3 scripts/reconstruir-power-bi.py "$HOME/pagamentos-homologacao"
npm ci
node scripts/compilar-power-bi-react.mjs "$HOME/pagamentos-homologacao"
```

Escolha um caminho novo para a saída. No Windows, use `py -3` para Python e `"$HOME/pagamentos-homologacao"` também no PowerShell.

| Destino | Como abrir |
| --- | --- |
| Databricks AI/BI | Importe `pagamentos.lvdash.json` pela listagem de dashboards, associe um SQL Warehouse e abra o rascunho. O dataset usa só os valores sintéticos da consulta e não cria tabelas. [Importação AI/BI](https://docs.databricks.com/aws/en/dashboards/automate/import-export) |
| React | Execute `python3 -m http.server 0 --bind 127.0.0.1 --directory "$HOME/pagamentos-homologacao/react-dist"` e abra o endereço com a porta informada no terminal. A porta é escolhida pelo sistema. |
| HTML offline | Abra `pagamentos.html` diretamente no navegador. O arquivo contém os dados agregados, o filtro e os estilos. |

## Valores de referência

| Recorte | Registros sintéticos | Valor pago |
| --- | ---: | ---: |
| Todos | 5 | R$ 45,05 |
| Janeiro de 2026 | 2 | R$ 20,00 |
| Fevereiro de 2026 | 3 | R$ 25,05 |

## Evidência da execução do piloto

O `workspace-de-homologacao` aceitou a definição em rascunho. O SQL do widget retornou 45,05 no Serverless Starter Warehouse. A apresentação do cartão na interface AI/BI ainda precisa ser confirmada. No Chrome, React e HTML exibiram 45,05 no total, 20,00 em janeiro e 25,05 em fevereiro. O HTML passou com a rede desativada. A suíte do Power BI passou com nove testes.

## Matriz de fidelidade

**Reproduzido** indica que a saída mantém o requisito do exemplo. **Adaptado** indica uma mudança de formato ou interação. **Pendente** indica que é necessária validação adicional ou que o recurso ficou fora do recorte.

| Requisito | AI/BI | React | HTML offline |
| --- | --- | --- | --- |
| Página Pagamentos e cartão Valor Pago | Reproduzidos na definição. Abrir o rascunho no workspace para conferir a renderização. | Reproduzidos no navegador. | Reproduzidos no navegador. |
| Valor total, incluindo centavos | SQL soma os centavos e entrega 45,05. Conferir também a formatação do contador no workspace. | Reproduzido, com moeda BRL. | Reproduzido, com moeda BRL. |
| Layout, aparência e posição do cartão | Adaptado à grade de widgets do AI/BI. | Adaptado a um cartão responsivo. | Adaptado a um cartão responsivo. |
| Recorte de janeiro e fevereiro | Pendente na interface deste rascunho. O dataset final do cartão retorna o total. | Adaptado com seletor mensal sobre os agregados. | Adaptado com seletor mensal offline. |
| Semântica e linhagem | Traduz a soma simples do exemplo. Calendário, relações e objetos físicos reais pendentes. | Usa o mesmo resultado agregado de referência. Sem modelo semântico próprio. | Usa o mesmo resultado agregado de referência. Sem modelo semântico próprio. |
| RLS, OLS e identidade | Pendentes em fonte corporativa e publicação. | Pendentes para uma fonte real e um backend autenticado. | O arquivo contém o recorte exportado. Valide a autorização de distribuição antes do uso corporativo. |
| Atualização da fonte | O warehouse executa o SQL sintético. A vinculação a uma tabela autorizada fica pendente. | O kit é um retrato sintético. Atualização da fonte requer o backend. | Regere o arquivo para atualizar o recorte. |

O exemplo não exercita DAX complexo, filtros cruzados, bookmarks, drill-through e visuais customizados. Para um relatório corporativo, capture os resultados do Power BI original nos mesmos filtros e perfis de acesso, e use a matriz acima para registrar o que se manteve, o que mudou e o que ficou pendente. O kit só reconstrói o exemplo sintético. Use o [roteiro de homologação](homologacao-power-bi.md) para inventariar um PBIX ou link real antes de definir seu mapeamento.

## Matriz por medida no painel

O painel **Validar no Unity Catalog** compara uma soma simples do Power BI com a soma da coluna UC mapeada. A matriz aceita as observações do teste de acesso e o valor visto em cada destino.

| Evidência | AI/BI | React | HTML offline |
| --- | --- | --- | --- |
| Valor | Abra o cartão no workspace e registre o valor obtido com a identidade de publicação. | Compare o agregado retornado pela consulta UC na prévia. | Abra a captura autorizada e compare o valor armazenado. |
| Layout | Cartão nativo adaptado. | Cartão de homologação adaptado. | Cartão estático adaptado. |
| Segurança | Confira o modo de publicação e repita com perfis de acesso distintos. | Verifique a credencial da consulta e a identidade do backend antes de publicar um dashboard. | Teste se a exportação foi autorizada para o recorte. O arquivo distribuído não aplica RLS dinâmica. |

[Passos de homologação no Unity Catalog](homologacao-power-bi.md#validar-uma-medida-no-unity-catalog-pelo-painel)

No teste pelo Chrome com um TMDL sintético, o warehouse real do `workspace-de-homologacao` somou **3.529.400 centavos** na view de pagamentos fictícios. O Unity Catalog mostrou a coluna `valor_centavos` como `INT` e um evento de linhagem para ela. O SQL extraído do cartão AI/BI, a prévia React e o HTML aberto sem rede retornaram o mesmo agregado. A interface do cartão AI/BI gerado e os testes de acesso sob perfis diferentes ficam para homologação.


## Reteste AI/BI e comparação de perfis

O rascunho de homologação foi criado no `workspace-de-homologacao` com a definição do cartão **Valor Pago** gerada pelo piloto e a view sintética de pagamentos. Nesta execução, o warehouse voltou a retornar **3.529.400 centavos**. O catálogo confirmou a coluna `valor_centavos` como `INT` e mostrou um evento de linhagem em 16/12/2026. O Lakeview confirmou a criação do rascunho. A consulta à versão publicada indicou que não havia publicação.

| Verificação | Perfil autorizado | Perfil restrito | Estado da evidência |
| --- | --- | --- | --- |
| AI/BI · acesso ao objeto | O CLI autenticado confirmou a ACL do rascunho com `CAN_MANAGE` herdado. | A listagem do workspace retornou um único usuário humano ativo. Nenhuma sessão restrita foi usada no teste. | ACL inspecionada. Comparação entre duas identidades pendente. |
| AI/BI · leitura no Unity Catalog | A consulta autorizada ao warehouse retornou 3.529.400 centavos. | Sem execução sob uma credencial restrita. | Acesso positivo confirmado para a consulta. Negativa de acesso pendente. |
| AI/BI · cartão no navegador | O Chrome chegou à confirmação de identidade do Google antes de carregar o dashboard. | Sem sessão de teste. | Renderização pendente. A tela de login não comprova negativa do Unity Catalog. |
| React · valor da prévia | O teste anterior no Chrome exibiu o mesmo agregado. | Sem teste com um segundo usuário ou backend corporativo. | Valor confirmado para o recorte sintético. Permissões por usuário pendentes. |
| HTML · captura | O teste anterior, com rede desativada, exibiu o mesmo agregado. | A autorização é verificada no momento da exportação. O arquivo distribuído não reavalia o acesso. | Valor offline confirmado. A política de distribuição precisa ser homologada. |

Para isolar a restrição do Unity Catalog, os dois perfis de teste devem conseguir abrir o mesmo dashboard e usar o warehouse. Em modo de permissões individuais, dê acesso à view sintética apenas ao perfil autorizado. Confirme o cartão positivo e o estado de erro ou acesso negado do perfil restrito. Registre os resultados sob cada sessão. [Permissões de dados de dashboards AI/BI](https://docs.databricks.com/aws/en/dashboards/share/share)

## Validação com o original e reconsulta

A matriz do painel apresenta três critérios por destino. O indicador usa o nome da medida do modelo, e a descrição é preservada quando fornecida. A linha de valor compara o agregado reconstruído com uma referência do Power BI, obtida pela API quando o contexto padrão é aplicável ou informada a partir de uma captura. Uma matriz sem referência ou sem observação de um destino mantém a respectiva célula pendente. O resultado de permissões continua separado.

Se o valor divergir, a reconsulta mostra se o resultado mudou e registra contagem de linhas e nulos. Uma diferença de escala entre reais e centavos é indicada como hipótese. Para repetir com o recorte ou a fonte corrigida, use o mesmo painel e baixe a evidência da nova execução. [Roteiro de revalidação](homologacao-power-bi.md#comparar-com-o-original-e-revisar-divergências)

No teste de divergência no warehouse real, a referência sintética em reais (`35294`) foi comparada intencionalmente com o agregado em centavos (`3529400`). A reconsulta retornou o mesmo agregado em 17 registros, com dois nulos, e indicou a diferença de fator 100. A repetição com a referência na unidade correta confirmou a paridade da prévia React e da captura HTML. A execução da API Power BI foi coberta por testes simulados. O valor do cartão AI/BI na interface e o teste de acesso com dois perfis continuam pendentes.

## Dois recortes e retomada seletiva

O gate `homologacaoLocal` usa a fixture **Valor Pago**. Janeiro coincide em **R$ 20,00**. Em fevereiro, a referência sintética **R$ 25,04** diverge do valor consultado **R$ 25,05**. A matriz mantém o aceite do conjunto pendente. O teste encerra o processo do painel, inicia outro e reabre o exemplo em uma nova sessão do navegador. O formulário recupera a referência de R$ 25,04 e pede nova confirmação. Na primeira retomada, fevereiro recebe um novo ID de execução e continua divergente. Após corrigir a referência para **R$ 25,05**, a nova execução homologa fevereiro. Janeiro mantém o mesmo ID nas duas retomadas.

| Verificação | AI/BI | React | HTML offline |
| --- | --- | --- | --- |
| Janeiro e fevereiro | A definição sintética com SQL é verificada em SQLite. Filtro e cartão no navegador do workspace ficam para o aceite. | Seletores da prévia retornam R$ 20,00 e R$ 25,05. | Seletores retornam R$ 20,00 e R$ 25,05 com a rede desativada. |
| Divergência e retomada | O aceite do conjunto vem da matriz do painel. Cartão no workspace sem evidência de retomada. | Matriz bloqueia o aceite com a divergência. Depois de reiniciar o painel, reconsulta fevereiro e preserva a execução de janeiro. | A captura contém os valores do snapshot. O diagnóstico e a nova consulta ocorrem no painel. |
| Permissões | Teste com as identidades autorizada e restrita pendente. | Identidade efetiva do warehouse requer validação no cenário autorizado. | A distribuição do snapshot requer autorização do recorte. |

O painel guarda o último plano e até duas evidências homologadas no diretório privado de `FABRICA_HOME`. A recuperação exige reabrir o mesmo relatório ou a mesma fixture. O checkpoint compara a assinatura da origem, a medida, os recortes e as referências. Para uma fonte real, também compara o objeto, a configuração de leitura, o warehouse e a credencial SQL. `Consultar os dois recortes novamente` substitui as evidências anteriores. O CI registra apenas resultados sintéticos. As evidências reais ficam fora do Git.

## Baseline estrutural

A importação gera uma referência versionada para comparar a estrutura em uma nova leitura e vincular a evidência de homologação. No teste com o PBIX público de RLS do PBIXRay, a API local registrou 3 páginas, 122 visuais, 11 tabelas, 68 colunas, 7 relacionamentos, 66 medidas, 25 regras detectadas, 17 filtros, 4 papéis e 173 vínculos de visuais a campos. A contagem de KPIs nativos ficou indisponível nessa leitura. Foi possível reimportar o mesmo exemplo sintético e confirmar que suas assinaturas permaneceram iguais. [Roteiro da baseline](homologacao-power-bi.md#criar-a-baseline-e-acompanhar-a-migração)

## Baseline de desempenho

O teste de instrumentação no `workspace-de-homologacao` registrou **1.063 ms** entre o envio da consulta e o resultado de **3.529.400 centavos**. É uma observação do caminho da API. Para declarar ganho, compare as medianas de pelo menos três amostras por versão, usando o mesmo cenário e método. Registre a abertura do indicador em uma série própria. Os testes do comparador cobrem ganho, regressão e recusa de comparar cenas incompatíveis. [Roteiro de benchmark](homologacao-power-bi.md#planejar-melhorias-confirmar-a-origem-e-medir-ganho)

## Reteste de consulta, abertura e linhagem

O reteste de **17/12/2026** usou a definição do cartão **Valor Pago** em rascunho no `workspace-de-homologacao`. A consulta extraída do cartão leu `exemplo.piloto.pagamentos` na view sintética, com o limite mínimo de 10 registros da definição. Todas as execuções medidas retornaram **3.529.400 centavos**. O histórico em `system.access.column_lineage` confirmou um evento de leitura para a coluna em 17/12/2026. Esse evento comprova atividade sobre a coluna Databricks. A origem do relatório Power BI correspondente ainda precisa ser verificada.

| Evidência | Baseline anterior | Reteste Databricks AI/BI | Power BI original | Comparação |
| --- | --- | --- | --- | --- |
| Valor do indicador | 3.529.400 centavos na view sintética | 3.529.400 centavos em todas as execuções do SQL extraído do cartão | Relatório correspondente indisponível nesta sessão | O valor Databricks coincide com a baseline sintética. |
| Linhagem | Coluna `valor_centavos` e histórico UC confirmados anteriormente | A definição do cartão referencia a mesma coluna e há evento de leitura recente no UC | Sem PBIX/PBIP ou link autorizado do indicador correspondente | Vínculo do lado Databricks confirmado. Vínculo Power BI → Databricks pendente. |
| API de consulta até o resultado | 1.063 ms em uma execução anterior da API de validação | 771, 692, 697, 692 e 740 ms. **Mediana 697 ms**, após uma execução de aquecimento | Sem amostras | A referência anterior é uma observação isolada e veio de outro percurso de consulta. Ganho entre plataformas pendente. |
| Tempo no motor | Sem série comparável | 252, 253, 196, 202 e 171 ms. **Mediana 202 ms**, via Query History de uma série independente do mesmo SQL | Sem amostras | Tempo de engine registrado para Databricks. O regime de cache não foi confirmado. |
| Abertura até o valor visível | Sem amostras | O Chrome redirecionou para a tela de login antes de renderizar o cartão | Relatório correspondente indisponível | Tempo de abertura pendente em ambos os destinos. |

O reteste executou apenas o SQL de leitura do rascunho, sem publicar o dashboard. Para preencher as células pendentes, use o link ou arquivo autorizado do indicador original. Exporte o Performance Analyzer do Power BI para a parcela de consulta e cronometre a abertura da mesma interação em cada produto, sob o mesmo perfil, recorte e regime de cache. [Performance Analyzer](https://learn.microsoft.com/en-us/power-bi/create-reports/desktop-performance-analyzer) · [Histórico de consultas Databricks](https://docs.databricks.com/aws/en/sql/user/queries/query-history)


## Rotas Fábrica e Genie Code no workspace-de-homologacao

A matriz no painel usa o identificador da baseline selecionada. Para este teste, a estrutura veio do PBIP sintético de pagamentos. A referência numérica foi a soma de **3.529.400 centavos** na view de homologação, com o mesmo recorte do rascunho AI/BI.

| Critério | Baseline | Rota Fábrica | Rota Genie Code |
| --- | --- | --- | --- |
| Estrutura | 1 página e 1 visual | O Lakeview devolveu 1 página, 1 visual de dados e 1 dataset. | Pendente. A interface do workspace solicitou login antes de permitir a geração. |
| Indicador | Valor Pago | Título encontrado na definição do rascunho. | Pendente de exportar o rascunho produzido pelo Genie Code. |
| Valor | 3.529.400 centavos | O SQL do cartão retornou 3.529.400 centavos no warehouse real. | Pendente de executar o cartão gerado sob o mesmo recorte. |
| Tempo e permissões | Mesmo método, recorte, unidade e perfis | Série de consulta registrada no reteste acima. | Pendente. Sem amostras e sem perfil verificado nesta rota. |

Os testes locais cobriram o pacote PBIT/TMDL, o vínculo pela baseline e a matriz com valores coincidentes, divergentes e pendentes. A comparação estrutural pode usar um `.lvdash.json` exportado. A observação do valor do Genie Code vem da execução no workspace. [Roteiro das duas rotas](homologacao-power-bi.md#gerar-rascunho-com-genie-code)

### Nova tentativa de importação PBIT

O reteste reutilizou a mesma referência estrutural `valor-pago-baseline-sintetica`, gerada a partir de `docs/exemplos/power-bi-pagamentos/piloto.pbip`. A impressão SHA-256 do JSON de inventário foi `7ddf7083661267ea1a1fc13fb7d60feb643fefc330524c2a3f2859815cb23abc`. O Lakeview voltou a entregar o rascunho da Fábrica com 1 página, 1 visual e 1 dataset, e o SQL do cartão confirmou **3.529.400 centavos**.

A busca pelo PBIT do cartão não encontrou o arquivo no checkout, em Downloads ou no Volume de homologação `exemplo.piloto.pagamentos`. O Chrome continuou na tela de login do `workspace-de-homologacao`. A execução do `/importBI`, a inspeção do rascunho nativo e sua comparação numérica permanecem pendentes. Para retomar com a mesma referência, forneça o PBIT exportado do relatório correspondente e autentique a sessão no workspace. [Formatos aceitos pelo Genie Code](https://docs.databricks.com/aws/en/dashboards/manage/import-bi)

### Execução com PBIT sintético

O PBIT original não estava disponível nas origens verificadas. O reteste usou `Valor_Pago_baseline_sintetico.pbit`, um pacote de metadados montado para o piloto, sem linhas embutidas e sem exportação pelo Power BI Desktop. O inventário local confirmou uma página, o cartão **Valor Pago** e a referência à view sintética. O arquivo está em `/Volumes/workspace/exemplo_sintetico/carga_pagamentos/` e tem SHA-256 `671c39a66b50e6d55244b68dc9e934d7eb63ff0408a7f61e60fb962b2fd92292`.

A referência foi a mesma baseline `valor-pago-baseline-sintetica`. O Lakeview confirmou que a Fábrica mantém uma página, um contador e um dataset. O SQL extraído do contador, com `HAVING COUNT(*) >= 10`, retornou **3.529.400 centavos** no warehouse do piloto (consulta `[IDENTIFICADOR REMOVIDO]`). O Chrome abriu o rascunho e exibiu **3,53 mi** no cartão **Valor Pago**. O valor exato vem do SQL, pois a interface abrevia a escala. [Rascunho da Fábrica](https://workspace-exemplo.invalid/)

| Critério | Baseline | Fábrica | Genie Code `/importBI` |
| --- | --- | --- | --- |
| Página e indicador | Uma página e um cartão **Valor Pago** | Uma página **Homologação Power BI** e um contador **Valor Pago**. | Inventário do PBIT confirmou uma página **Pagamentos** e um cartão **Valor Pago**. Estrutura do rascunho pendente. |
| Linhagem e medida | Soma de `valor_centavos` na view sintética do Unity Catalog | Definição do dataset aponta para a view e aplica um mínimo de dez linhas. | Inventário confirmou a origem Databricks e mapeou `SUM(Pagamentos[valor])` para a soma de `valor_centavos`. Validação do dataset do rascunho pendente. |
| Valor exato | 3.529.400 centavos | 3.529.400 centavos, diferença zero. | A consulta de controle sem o mínimo retornou 3.529.400 centavos em 17 linhas, com 15 valores preenchidos. Resultado independente da rota Genie, cujo cartão permanece pendente. |
| Permissões e tempos | Mesmo perfil, recorte e método | A abertura do cartão foi confirmada com o perfil autorizado. | Comparativo pendente de rascunho, amostras equivalentes e perfil restrito. |

O `/importBI` carregou a skill, abriu o PBIT e confirmou uma tabela, uma medida, uma página, um cartão e zero relacionamentos. O Genie relatou erro de persistência da saída ao tentar criar a metric view. A retomada repetiu leituras de contexto e foi interrompida. A tentativa com dataset SQL direto também entrou em repetição, sem chegar à criação. A listagem do Lakeview confirmou apenas os rascunhos anteriores. A consulta de controle foi `[IDENTIFICADOR REMOVIDO]`. A fidelidade numérica, a renderização do rascunho Genie e a comparação com o Power BI corporativo permanecem pendentes.
