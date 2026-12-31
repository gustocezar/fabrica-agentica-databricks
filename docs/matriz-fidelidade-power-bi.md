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

No Chromium, React e HTML exibiram 45,05 no total, 20,00 em janeiro e 25,05 em fevereiro. A execução offline foi verificada com a rede desativada. O SQL sintético do AI/BI é testado separadamente em SQLite.

## Contrato semântico do piloto

O [contrato versionado de pagamentos](exemplos/power-bi-pagamentos/contrato-semantico.json) registra definição, dependência entre medidas, moeda, calendário, granularidade, destinos e valores esperados por recorte. A reconstrução confere as fórmulas e os cartões do PBIP e os resultados SQL antes de gerar as saídas. O navegador e o verificador DAX usam os mesmos recortes, com diferença explícita entre valor em branco e zero.

Cada kit inclui `evidencia-semantica.json` com a versão, o SHA-256 do contrato e os indicadores ativos. O gate de reconstrução confere o registro na baseline, na mudança e na reversão. O contrato cobre a fixture e continua exigindo evidência de execução no Power BI Service para homologar DAX. O cartão AI/BI do kit cobre o total do indicador original.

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

A homologação em um warehouse autorizado deve registrar separadamente a visibilidade da coluna, a linhagem, a identidade da consulta e o valor em cada destino.


## Reteste AI/BI e comparação de perfis

A matriz separa a autorização do dashboard da autorização da consulta. Registre o resultado com as duas identidades do ensaio.

| Verificação | Perfil autorizado | Perfil restrito |
| --- | --- | --- |
| AI/BI · abertura e leitura no Unity Catalog | Confira a abertura e o valor do mesmo cartão. | Registre o resultado de acesso e confirme se o dado restrito é omitido. |
| React · valor da prévia | Confira o agregado e a identidade efetiva da consulta. | Teste o acesso à mesma fonte com a credencial restrita. |
| HTML offline · distribuição | Gere a captura somente com a autorização do recorte. | Avalie a política de distribuição, pois o arquivo aberto offline conserva os dados exportados. |

## Validação com o original e reconsulta

A matriz do painel apresenta três critérios por destino. O indicador usa o nome da medida do modelo, e a descrição é preservada quando fornecida. A linha de valor compara o agregado reconstruído com uma referência do Power BI, obtida pela API quando o contexto padrão é aplicável ou informada a partir de uma captura. Uma matriz sem referência ou sem observação de um destino mantém a respectiva célula pendente. O resultado de permissões continua separado.

Se o valor divergir, a reconsulta mostra se o resultado mudou e registra contagem de linhas e nulos. Uma diferença de escala entre reais e centavos é indicada como hipótese. Para repetir com o recorte ou a fonte corrigida, use o mesmo painel e baixe a evidência da nova execução. [Roteiro de revalidação](homologacao-power-bi.md#comparar-com-o-original-e-revisar-divergências)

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

### Linhagem por partição

A fixture do PBIP liga o cartão **Valor Pago** à medida de pagamentos e a duas partições. O gate `baseline` do `npm run verify` confere o inventário exportado e a tabela do assessment no navegador. A suíte Node valida cada fonte autorizada com respostas simuladas do Unity Catalog, incluindo a coluna em `information_schema.columns`, um evento em `system.access.column_lineage` e os parâmetros do agregado. A validação comprova o percurso no teste sintético. A confirmação em um warehouse real depende da identidade e das permissões do ambiente.

| Partição sintética | Armazenamento | Objeto candidato |
| --- | --- | --- |
| Atual | DirectQuery | `exemplo.piloto.pagamentos_atuais` |
| Historico | Import | `exemplo.piloto.pagamentos_historicos` |

## Baseline de desempenho

Compare pelo menos três amostras por versão sob o mesmo recorte, perfil, método e estado de cache. Registre separadamente a duração da consulta e o tempo até o valor aparecer no navegador. Guarde as amostras do ambiente autorizado junto da evidência local. [Roteiro de benchmark](homologacao-power-bi.md#planejar-melhorias-confirmar-a-origem-e-medir-ganho)

## Rotas Fábrica e Genie Code

Use a mesma baseline em ambas as rotas. Compare quantidade de páginas, visuais e datasets, valor por recorte, filtros e identidade de acesso. Marque a linha como pendente quando o rascunho ou a consulta ainda precisar ser observado. [Roteiro das duas rotas](homologacao-power-bi.md#gerar-rascunho-com-genie-code)

## Aceite dos dois recortes no painel

O painel permite marcar que a referência está em branco. Um resultado SQL `NULL` só conta como branco quando o warehouse confirma a consulta e devolve a linha agregada. Uma linha ausente, inclusive quando suprimida pelo mínimo de registros, fica pendente. Zero é um valor distinto.

Depois de homologar os dois recortes, **Baixar aceite da homologação** entrega um registro privado com a impressão digital da intenção e das evidências. Alterar filtros, fonte, medida ou referência exige nova conferência e oculta o aceite anterior na tela. O manifesto de diagnóstico continua disponível quando há divergência.

## Paridade entre Power BI, Databricks SQL, Genie Code e Genie Agent

O comando `npm run verify:genie` usa o contrato sintético como referência e grava uma matriz privada de quatro rotas, dois recortes e duas medidas. A comparação normaliza o DAX em reais para centavos inteiros. Valor em branco é representado por `null` e diverge de zero.

| Recorte | Valor Pago | Valor Pago no Mês Anterior |
| --- | ---: | ---: |
| Janeiro de 2026 | R$ 20,00 | Em branco |
| Fevereiro de 2026 | R$ 25,05 | R$ 20,00 |

| Rota | Verificação no CI | Aceite nos serviços |
| --- | --- | --- |
| Power BI | Resposta sintética no formato do DAX e normalização de moeda. | Execute no modelo PBIP sintético alterado e publicado. |
| Databricks SQL | A consulta dos dois recortes é executada localmente em SQLite sobre a fixture. | Execute no warehouse autorizado e confira o resultado da mesma consulta. |
| Genie Code | Captura sintética do rascunho compara o valor de ambos os indicadores. | Execute a importação, aplique os recortes no rascunho AI/BI e registre os valores realmente observados. |
| Genie Agent | API simulada cobre pergunta, consulta de status, resultado tabular e rejeição de retorno truncado. | Configure o agente no workspace autorizado e execute as perguntas reais sobre os mesmos dados sintéticos. |

### Rodar no ambiente autorizado

1. Use o modelo sintético alterado no Power BI de homologação. Configure `FABRICA_POWERBI_WORKSPACE_ID`, `FABRICA_POWERBI_DATASET_ID` e `FABRICA_POWERBI_QUERY_TOKEN` na sessão privada.
2. Configure `FABRICA_PILOTO_SQL_HOST`, `FABRICA_PILOTO_SQL_WAREHOUSE` e `FABRICA_PILOTO_SQL_TOKEN`. Associe ao Genie Agent de teste uma view autorizada que materialize os mesmos pagamentos sintéticos. Use as definições de Valor Pago, mês civil anterior e unidade do contrato. Configure `FABRICA_GENIE_AGENT_ID`. Se a identidade do Genie usar outra credencial, configure `FABRICA_GENIE_TOKEN`. O teste consulta o agente em modo Chat, com uma conversa independente por recorte. [API do Genie Agent](https://docs.databricks.com/aws/en/genie-agents/conversation-api)
3. Do rascunho criado pelo Genie Code, registre as duas linhas observadas em um JSON privado. Use as chaves `fixture` com valor `pagamentos-sinteticos`, `referenciaRascunho` com a referência do rascunho ou consulta e `recortes` com linhas no formato `[período AAAA-MM, valor pago em centavos, valor do mês anterior em centavos ou null]`. Essa rota fica identificada como captura manual.
4. Execute o comando abaixo. A matriz inclui o estado por célula, as pendências por rota e as referências das consultas ou das mensagens disponíveis. Ela guarda a impressão digital do SQL enviado pelo Genie para a consulta, sem copiar o texto SQL. O processo retorna erro quando houver divergência ou pendência. A matriz inclui o recibo de paridade apenas quando as 16 comparações coincidem e todas as rotas têm referências de evidência.

```sh
npm run verify:genie -- /pasta-privada/paridade /pasta-privada/captura-genie-code.json
```

`Coincide` indica paridade numérica nos dois recortes. Para homologar o produto, registre também o filtro visual e os perfis autorizado e restrito. Guarde capturas, resultados e credenciais no ambiente autorizado, fora do Git.

## Evolução sintética do indicador de mês anterior

Execute `python3 scripts/evoluir-power-bi.py /pasta-local/nova` para gerar cópias PBIP antes e depois, o diff, a reversão, a consulta DAX de homologação e os kits React e HTML. O kit usa os pagamentos de janeiro e fevereiro. A atualização da medida usa o calendário do modelo e preserva o cartão original.

| Recorte | Valor Pago antes, depois e após reverter | Valor Pago no Mês Anterior |
| --- | ---: | ---: |
| Janeiro de 2026 | R$ 20,00 | Em branco, pois dezembro não tem pagamentos |
| Fevereiro de 2026 | R$ 25,05 | R$ 20,00 |

O `npm run verify` confere que o diff muda apenas a medida TMDL e o cartão PBIR, que a reversão restaura os arquivos originais byte a byte e que os dois recortes mantêm a paridade entre React e HTML offline. Os valores esperados são calculados sobre a fixture sintética. Em Power BI de homologação, execute `validar-base.dax` antes, depois e após reverter. Execute também `validar.dax` na versão alterada para conferir o indicador novo no motor DAX.


### Evidência no Docker

A revisão `f9ef071` passou nos nove gates de `npm run verify` em Docker Linux ARM64 com rede externa desabilitada. O manifesto confirmou a fixture de pagamentos, a igualdade entre a baseline e a versão revertida e os resultados da versão alterada em React e HTML offline. O indicador original continuou em R$ 20,00 em janeiro e R$ 25,05 em fevereiro. O mês anterior ficou em branco em janeiro e retornou R$ 20,00 em fevereiro.

A execução no Power BI Service segue pendente. A sessão de teste continua sem uma credencial válida e sem um workspace de homologação identificado. [Roteiro para repetir o teste no Docker](harness-power-bi.md#ambiente-isolado-com-docker)

### Preparar a publicação do piloto

O preparador local gera as definições REST da baseline, da alteração e da reversão, com as consultas DAX e um manifesto de integridade. Os corpos da baseline são para criação. Os corpos de alteração e reversão são para atualização das definições dos mesmos itens sintéticos. [Modelo semântico no Fabric](https://learn.microsoft.com/rest/api/fabric/articles/item-management/definitions/semantic-model-definition) · [Relatório PBIR no Fabric](https://learn.microsoft.com/rest/api/fabric/articles/item-management/definitions/report-definition)

```sh
python3 scripts/preparar-homologacao-power-bi.py /pasta-privada/piloto-modelo
python3 scripts/preparar-homologacao-power-bi.py /pasta-privada/piloto-com-relatorio --modelo-id "$FABRICA_POWERBI_DATASET_ID"
```

O primeiro comando gera o corpo de criação do modelo. Depois de criar o modelo sintético no workspace de homologação, use seu ID no segundo comando para vincular os relatórios PBIR. As páginas e os visuais existentes são copiados sem alterações de layout. O preparador opera sem rede e a publicação, atualização dos dados e conferência no serviço são etapas de homologação.

### Conferir os dois recortes no motor DAX

Carregue a fixture sintética em um workspace de homologação do Power BI. Use `pbip` para a baseline e para a reversão, e `pbip-alterado` para a mudança. Atualize os dados após aplicar cada versão. Configure na sessão privada `FABRICA_POWERBI_WORKSPACE_ID`, `FABRICA_POWERBI_DATASET_ID` e `FABRICA_POWERBI_QUERY_TOKEN` para o modelo sintético. A API precisa estar habilitada no tenant e a identidade precisa de acesso de leitura e permissão Build no modelo. [Power BI Execute Queries](https://learn.microsoft.com/en-us/rest/api/power-bi/datasets/execute-queries)

Rode `npm run verify:powerbi-dax -- baseline`, `npm run verify:powerbi-dax -- alterado` e `npm run verify:powerbi-dax -- revertido` após carregar a versão correspondente. O comando consulta o modelo publicado, compara os dois recortes e imprime a fase e o estado do teste. O diff e a inspeção PBIR/TMDL verificam a estrutura da reversão. O CI valida o cliente com respostas simuladas, sem conectar ao Power BI Service.


| Gate no Power BI de homologação | Evidência exigida | Estado |
| --- | --- | --- |
| Baseline no motor DAX | Carregar a versão original, atualizar o modelo sintético e confirmar R$ 20,00 em janeiro e R$ 25,05 em fevereiro. | Pendente no Power BI Service. |
| Cartão e regressão | Carregar a versão alterada e atualizar o mesmo modelo sintético. Aplicar o filtro de `Calendario[Data]` para cada mês e conferir o cartão novo e o original no relatório. No DAX, confirmar em branco em janeiro e R$ 20,00 em fevereiro para o novo indicador. Os valores originais devem coincidir com a baseline. | Vínculo PBIR/TMDL e regressão local aprovados. Renderização e DAX no serviço pendentes. |
| Reversão | Reaplicar a definição original no mesmo destino, atualizar o modelo, verificar a ausência do cartão e da medida e repetir a consulta base nos dois recortes. | Reversão dos arquivos aprovada byte a byte. DAX e reversão no serviço pendentes. |

O pacote sintético está disponível e o CI passou. Na tentativa de conexão por código de dispositivo, a aprovação foi informada, mas o Azure CLI continuava sem uma conta autenticada ao consultar a API. A conexão com o workspace e a execução dos três gates no Power BI Service continuam pendentes. Os resultados estruturais e simulados acima continuam separados da homologação do serviço. Registre em pasta privada a revisão aplicada, o filtro observado e os resultados de cada fase.

### Extrair e montar a cópia PBIP

O teste sintético empacota a definição PBIR de pagamentos e um modelo TMSL com as partições de janeiro e fevereiro. A extração via TOM gera TMDL, vincula a cópia PBIP ao modelo local e preserva os arquivos das páginas, visuais e recursos. O teste reabre o inventário do projeto e aplica uma alteração apenas no modelo. O aceite no Power BI Desktop e a execução DAX no Power BI Service continuam separados do teste de estrutura.

### Alterar um PBIP completo em uma cópia local

Use um projeto com o arquivo `.pbip` e as pastas irmãs `.Report` em PBIR aprimorado e `.SemanticModel` em TMDL. Crie a especificação JSON em uma pasta privada, a partir do [exemplo sintético](exemplos/power-bi-pagamentos/evolucao/mudanca-exemplo.json). Informe o nome da tabela, o nome inédito da medida, a fórmula DAX em uma linha e o formato. O relatório é preservado byte a byte nesse modo. Para acrescentar um cartão, informe também o ID da página, um ID inédito para o cartão e uma posição livre. O ID da página é o nome da pasta que contém `page.json`.

```sh
python3 scripts/evoluir-power-bi.py /pasta-privada/entrega-nova \
  --pbip /pasta-privada/exportacao/relatorio.pbip \
  --mudanca /pasta-privada/mudanca.json
```

A pasta pai da saída precisa existir e ficar fora do projeto e de qualquer repositório Git. A saída contém `pbip-alterado/`, `pbip-alterado.zip`, `mudanca.diff` e `reversao.diff`. O ZIP inclui o PBIP e os dois patches. O fluxo usa arquivos locais, preserva a entrada e exclui o cache `.pbi`. O conteúdo exportado e os patches podem conter definições corporativas e devem permanecer no ambiente autorizado.

Revise o diff e abra o `.pbip` da cópia alterada. A inspeção local confirma a medida declarada e seu vínculo com o cartão. A confirmação dos valores e das permissões ocorre no Power BI de homologação. Para reverter em uma cópia da versão alterada, execute `git apply -p0 --check ../reversao.diff` a partir de `pbip-alterado/`. Se o patch ainda corresponder ao projeto, execute `git apply -p0 ../reversao.diff`. O teste sintético reaplica os dois patches e confere a restauração byte a byte.
