# Homologar a inspeção Power BI

O piloto gera um inventário JSON de um arquivo local ou um link autorizado. Rode em um diretório de trabalho aprovado pela sua empresa. O JSON pode conter nomes internos de relatórios, tabelas, medidas e papéis. Guarde o arquivo de origem e a saída no ambiente corporativo, fora do checkout e do GitHub.

## Teste pelo painel local da Fábrica

Na branch do PR #58, a partir da raiz do repositório, rode os comandos abaixo com Node 23.6+ e Python 3.10+.

```bash
npm ci
npm run build
npm start
```

Abra `http://127.0.0.1:4777` e entre em **Times → Importar Power BI → Testar com pagamentos**. Se a porta estiver ocupada, inicie a Fábrica com outro valor em `FABRICA_PORT` e use o endereço exibido no terminal. No Windows, aponte `FABRICA_POWERBI_PYTHON` para o executável Python se `python3` não estiver no PATH.

1. Compare R$ 45,05 no total, R$ 20,00 em janeiro e R$ 25,05 em fevereiro na prévia React.
2. Baixe o HTML e repita o teste com a rede desligada. Baixe o `.lvdash.json` e importe no Databricks AI/BI como rascunho.
3. Escolha um PBIX/PBIT/TMDL ou ZIP de TMDL autorizado de até 128 MiB ou cole o link do Power BI. Baixe o JSON com o inventário, as lacunas e a matriz de destinos. Para PBIP ou arquivos acima desse limite, use o CLI abaixo.

Para ler links pelo painel, inicie a Fábrica com `FABRICA_FABRIC_TENANT_ID` e `FABRICA_FABRIC_CLIENT_ID` do aplicativo Entra autorizado e instale `msal` no Python usado pelo servidor. Caso a empresa já forneça um token apropriado, disponibilize `FABRICA_FABRIC_TOKEN` ao processo do servidor. Identidade e escopos são descritos na seção de link deste roteiro.

### Extrair definições a partir de um PBIX ou PBIT

O padrão é preservar o layout original. A extração mantém as definições de páginas, visuais, ordem, marcadores e recursos estáticos disponíveis no arquivo. Os modelos Executivo, Operacional, Reconciliação, Linhagem e Apresentação aparecem no painel como opções para HTML e React. Registre qualquer diferença de reprodução na matriz de fidelidade.

Para adicionar apenas uma medida ao PBIP, informe `tabela`, `medida`, `dax` e `formato` no plano de evolução. Os arquivos do relatório permanecem idênticos. Para solicitar um novo cartão, inclua também `pagina`, `cartao` e `posicao`. Escolha uma área livre da página. A mudança gera diff e reversão.

Selecione o PBIX ou PBIT em **Times → Importar Power BI** e escolha **Extrair e preparar PBIP**. Quando o arquivo contém as definições completas em PBIR e o modelo é extraído em TMDL, o download **projeto-power-bi.zip** inclui `projeto/Relatorio.pbip` com as pastas `.Report` e `.SemanticModel`. A cópia mantém as definições de layout e os recursos do relatório byte a byte e recria apenas o vínculo local `definition.pbir` para o modelo da cópia.

Para converter `DataModelSchema` ou `model.bim` em TMDL, prepare uma vez o conversor local com o SDK .NET 10. Ele usa o Tabular Object Model da Microsoft e relê o TMDL após a conversão. O upload e a conversão não enviam o arquivo a serviços externos. [API de serialização TMDL](https://learn.microsoft.com/en-us/dotnet/api/microsoft.analysisservices.tabular.tmdlserializer.serializedatabasetofolder)

```sh
dotnet publish scripts/power-bi/tmdl/Fabrica.Tmdl.csproj -c Release \
  -p:ArtifactsPath=.fabrica/tmdl-build -o .fabrica/tmdl
```

O painel já procura o conversor nessa pasta. Se a equipe centralizar a instalação em outro local, aponte `FABRICA_POWERBI_TOM_DLL` para o caminho de `Fabrica.Tmdl.dll`. O comando `npm run verify` aceita o caminho em `FABRICA_VERIFY_TOM_DLL` para testar também o download do PBIP com conversão real sobre pagamentos sintéticos.

Quando o PBIX tem modelo binário, configure `FABRICA_POWERBI_PBITOOLS` com o caminho do executável Desktop do [pbi-tools](https://pbi.tools/cli/feature-matrix.html) no ambiente Windows autorizado. Se faltar o extrator, o modelo estiver remoto ou o layout estiver em formato legado, o painel entrega **definicoes-power-bi.zip** com o que conseguiu ler e explica a pendência. Para converter um relatório legado sem redesenhar suas páginas, salve uma cópia em PBIP com PBIR aprimorado no Power BI Desktop. [Projetos PBIP](https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-overview)

O pacote omite o cache binário e as linhas importadas. Definições ainda podem conter fórmulas, consultas e dados declarados em código. Mantenha o ZIP na pasta autorizada do trabalho. Abra a cópia PBIP, configure as origens autorizadas quando necessário e homologue a atualização e as métricas. A cópia também pode entrar no editor da Fábrica para gerar diff e reversão.

Pelo terminal, use `python3 scripts/extrair-power-bi.py /pasta-privada/relatorio.pbix /pasta-privada/definicoes.zip`.

Para modelos binários de PBIX, instale `pbixray==0.15.6` no mesmo ambiente Python e inicie a Fábrica ou o CLI com `FABRICA_POWERBI_PBIXRAY=1`. Use somente arquivos autorizados. O adaptador retorna metadados do modelo e indícios de referências DAX. A inspeção não executa fórmulas e não exporta as linhas do PBIX. [PBIXRay](https://github.com/Hugoberry/pbixray)

Esta opção roda no painel local. O kit gera o cartão sintético nos três formatos. Para um relatório corporativo, o painel gera o inventário e a matriz para orientar a reconstrução. A conversão exige confirmar as fontes, as medidas e as permissões desse relatório.

## 1. Confirmar a instalação com o exemplo sintético

Para arquivos locais, você precisa de Git e Python 3.10 ou superior. O exemplo tem só metadados fictícios. Ele funciona offline após clonar o repositório, sem Node, Databricks ou credenciais.

```bash
git clone --branch codex/importacao-power-bi --single-branch https://github.com/gustocezar/fabrica-agentica-databricks.git fabrica-power-bi
cd fabrica-power-bi
python3 scripts/inspecionar-power-bi.py docs/exemplos/power-bi-pagamentos/piloto.pbip
python3 tests/test_inspecionar_power_bi.py -v
```

No Windows, use `py -3` no lugar de `python3`. O exemplo deve mostrar a página **Pagamentos**, o visual `total`, a medida **Valor Pago**, o relacionamento com **Calendario** e o conector `Databricks.Catalogs`. O vínculo com uma tabela física do Unity Catalog deve aparecer como lacuna.

## 2. Rodar com um relatório da empresa

**Arquivo local.** Comece com um PBIX de teste ou exporte uma cópia PBIT/PBIP aprovada. Para um PBIP, preserve a estrutura das pastas `.Report` e `.SemanticModel`. O piloto lê modelos em `model.bim` ou `DataModelSchema`. O piloto inventaria declarações TMDL simples. Um TMDL isolado traz o modelo. Para analisar também os visuais, use o PBIX/PBIT, um link ou um projeto PBIP com PBIR. Se o PBIX incorporar dados, use preferencialmente uma cópia aprovada sem dados, quando disponível. [Formatos de modelo semântico do PBIP](https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-dataset)

```bash
python3 scripts/inspecionar-power-bi.py "/pasta-corporativa/Relatorio.pbix" > "/pasta-corporativa/inventario-power-bi.json"
```

**Link.** Use o endereço do relatório que contém `/groups/<workspace>/reports/<relatorio>`. O navegador abre a sessão com a conta corporativa por meio de um aplicativo público autorizado pela empresa no Microsoft Entra. O aplicativo precisa ter a URI `http://localhost` na plataforma **Aplicativos móveis e da área de trabalho** e as permissões delegadas da API Fabric `Report.ReadWrite.All` e `SemanticModel.ReadWrite.All`. O sistema escolhe uma porta livre para o retorno local. O piloto chama os endpoints Get Definition, que exigem direitos de leitura e escrita no item, apesar de a operação só recuperar a definição. Se seu tenant não aprovar esse aplicativo ou essas permissões, use a entrada por arquivo. [Login interativo MSAL](https://learn.microsoft.com/en-us/entra/msal/python/getting-started/acquiring-tokens) · [Permissões do relatório](https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition) · [Permissões do modelo](https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/get-semantic-model-definition)

macOS ou Linux, a partir da raiz do clone.

```bash
python3 -m venv .venv
.venv/bin/python -m pip install msal
.venv/bin/python scripts/inspecionar-power-bi.py "LINK_DO_RELATORIO" --login-fabric "TENANT_ID" "CLIENT_ID"
```

Windows com PowerShell, a partir da raiz do clone.

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install msal
.\.venv\Scripts\python.exe scripts/inspecionar-power-bi.py "LINK_DO_RELATORIO" --login-fabric "TENANT_ID" "CLIENT_ID"
```

A opção de navegador usa o token em memória durante a execução. Se a empresa já fornece um token de acesso à API do Fabric com os escopos necessários, também é possível executar sem `--login-fabric`, usando `FABRICA_FABRIC_TOKEN` no ambiente do processo.

## Importar uma pasta e comparar versões

Abra **Times → Importar Power BI → Pasta de relatórios** no painel local. Selecione a pasta que contém os arquivos e subpastas e clique em **Analisar pasta**. O lote aceita PBIX, PBIT, PBIP, TMDL e ZIP de TMDL. Se um modelo TMDL avulso tiver múltiplas definições, envie um ZIP com elas.

- **PBIX** pode conter um modelo binário. A presença do modelo é registrada como sinal estrutural, sem afirmar que todos os dados ou valores de referência estão disponíveis.
- **PBIT** é um template com as definições do relatório e do modelo. Metadados como filtros ainda podem conter valores. [Templates Power BI](https://learn.microsoft.com/en-us/power-bi/create-reports/desktop-templates)
- **PBIP** é um projeto. Selecione a pasta que contém o manifesto e as pastas de definições do relatório PBIR e do modelo semântico referenciado. O upload desse formato inclui apenas os metadados selecionados, sem cache local. [Projetos Power BI](https://learn.microsoft.com/en-us/power-bi/developer/projects/projects-overview)

O painel sugere grupos por caminho e nome-base, ignorando a extensão e sufixos de versão como `v2`. Cada arquivo mantém o próprio assessment, baseline e resultado. Quando houver versões no mesmo grupo, escolha a baseline de referência e abra outra versão para comparar. O manifesto do lote registra os caminhos relativos, baselines e erros por arquivo. Um erro individual permite continuar o lote.

O piloto processa até 24 candidatos por lote e 128 MiB por arquivo. Projetos PBIP aceitam até 1.000 arquivos e 16 MiB de definições. Analise um PBIX maior pelo CLI. Guarde o manifesto e as evidências no ambiente corporativo. As análises ficam disponíveis por até 30 minutos para iniciar a validação no servidor local, sujeitas ao limite de 24 análises recentes.

Depois de abrir o assessment escolhido, valide uma medida no Unity Catalog. Se a diferença persistir após a reconsulta, confirme a hipótese, corrija a referência ou a fonte autorizada e execute novamente. A seleção de pasta não executa DAX nem SQL automaticamente.

## Criar a baseline e acompanhar a migração

A importação gera automaticamente **Assessment e baseline** no painel. Confira páginas, visuais, tabelas, colunas, relacionamentos do modelo, indicadores, KPIs nativos, regras de transformação e segurança detectadas, filtros, papéis e vínculos. Os joins contabilizados são os relacionamentos declarados do modelo tabular. Joins internos em SQL ou M exigem análise da respectiva consulta.

1. Baixe **baseline-power-bi.json** e guarde o arquivo no ambiente corporativo. Ele contém identificador, data, origem, cobertura, nomes e assinaturas das definições disponíveis. A seção de proveniência registra o SHA-256 do arquivo importado, do conjunto de definições PBIP recebido ou do inventário observado, conforme a entrada. Para links e exemplos, o hash identifica o inventário, sem atestar a versão remota completa. O formato e o hash não incluem o caminho local nem a URL. A leitura da baseline não executa métricas nem exporta linhas de dados.
2. Em nova importação do mesmo relatório ou modelo, carregue o JSON em **Comparar com baseline anterior**. Confira antes e agora, itens novos, não encontrados e alterados. A comparação distingue cobertura parcial e indisponível. A ausência em uma leitura parcial exige confirmação antes de classificar uma remoção.
3. Em **Validar no Unity Catalog**, compare os valores do Power BI com os reconstruídos. Baixe a evidência JSON e guarde com a baseline. O campo `baselineId` associa a evidência de homologação ao inventário daquela execução.

As assinaturas indicam mudanças de definição, inclusive quando a quantidade não muda. Elas não provam equivalência semântica. A matriz de evolução acompanha versões do inventário Power BI, e a matriz de fidelidade acompanha o que foi validado em AI/BI, React e HTML.

### Consultas por partição

No assessment, abra **Consultas por partição** para conferir o modo de armazenamento, o tipo de fonte, o conector e o candidato físico de cada partição. Por exemplo, uma partição DirectQuery e outra Import da mesma tabela aparecem como dois itens. O JSON de baseline guarda a assinatura da expressão para detectar alterações em outra versão. A expressão M ou SQL e a conexão ficam fora do inventário exportado.

Em **Validar no Unity Catalog**, escolha uma medida e um objeto na lista de fontes autorizadas. O painel identifica as partições cujo candidato coincide com esse objeto. A evidência do Unity Catalog é registrada em separado, por objeto e coluna, e pode ficar pendente quando o catálogo ou o histórico estiver indisponível. Navegação parametrizada, SQL nativo e outras origens sem vínculo estático verificável exigem confirmação adicional.

## Planejar melhorias, confirmar a origem e medir ganho

Abra **Assessment e baseline → Melhorias propostas**. O plano usa os sinais observados para sugerir prioridades, ações e critérios de aceite em performance, governança, ontologia e segurança. Para criar um relatório novo, reutilize o mesmo contrato de indicador, unidade, granularidade, dimensões e política de acesso. Para transformar um relatório, use também a baseline e os valores originais como referência.

Quando o Power Query M expõe uma navegação literal de catálogo, esquema e tabela ou view, a Fábrica registra um candidato físico. Na validação de uma medida, o painel destaca candidatos que também estão na lista de fontes permitidas. Confirme o mapeamento, a coluna e o recorte antes de consultar. A evidência registra os metadados visíveis e os eventos de linhagem da coluna no Unity Catalog. Conexões parametrizadas, SQL nativo, aliases e múltiplas origens podem exigir mapeamento manual. Um candidato não confirma que um evento específico veio do relatório Power BI. [Linhagem no Unity Catalog](https://docs.databricks.com/aws/en/admin/system-tables/lineage)

1. No Power BI original, capture tempos com o **Performance Analyzer**. Escolha o indicador, o perfil, os filtros, o volume e as condições de cache. Para abertura, cronometre da ação até o valor ficar visível. Separe o tempo de consulta do tempo de abrir o indicador. [Power BI Performance Analyzer](https://learn.microsoft.com/en-us/power-bi/create-reports/desktop-performance-analyzer)
2. No assessment, abra **Benchmark de execução e abertura dos indicadores**. Informe de 3 a 30 amostras em milissegundos por indicador, método e cenário. Baixe a baseline com as amostras. A validação do warehouse registra também a latência da API entre o envio e a obtenção do resultado. Para medir somente o motor, obtenha o tempo no histórico de consultas. [Histórico do SQL Warehouse](https://docs.databricks.com/aws/en/compute/sql-warehouse/monitor/queries)
3. Na versão seguinte, carregue a baseline anterior e registre as novas amostras. Use os mesmos identificadores de cenário e indicador, método e regime de cache. A matriz mostra as medianas e a variação em percentual. Um resultado negativo indica regressão. A homogeneidade dos recortes e perfis depende do protocolo usado no teste.
4. Confira a paridade de valores e permissões antes de considerar a versão uma melhoria, mesmo se os tempos caírem.

## Validar uma medida no Unity Catalog pelo painel

Use o painel local. Abra **Times → Importar Power BI**, importe um arquivo ou link e vá até **Validar no Unity Catalog**. O exemplo `docs/exemplos/power-bi-pagamentos/pagamentos.tmdl` permite testar a leitura de um modelo sem layout. Se o Power BI Desktop salvou o modelo em vários TMDL, compacte os arquivos numa pasta ZIP. Um PBIP com PBIR é a melhor entrada para conferir o vínculo entre a medida e o visual.

A conexão usa a configuração existente do SQL Warehouse da Fábrica. Inicie o servidor com `FABRICA_PILOTO_SQL_HOST`, `FABRICA_PILOTO_SQL_WAREHOUSE` e `FABRICA_PILOTO_SQL_TOKEN` de uma identidade autorizada. Defina `FABRICA_RELATORIO_UC_FONTES` com a lista de fontes aprovadas.

```json
[
  {
    "table": "financeiro.piloto.pagamentos",
    "label": "Pagamentos",
    "dimensions": [{ "column": "tipo", "label": "Tipo" }],
    "amount": { "column": "valor_pago", "label": "Valor" },
    "minimumGroup": 10
  }
]
```

1. Escolha uma medida DAX da forma `SUM('Tabela'[coluna])` e confira o mapeamento para a coluna numérica autorizada. O painel calcula sobre a tabela ou view inteira. Para recortes menores, use uma view autorizada com o mesmo filtro do Power BI.
2. Informe o valor do Power BI nesse recorte e confirme o mapeamento. O painel checa a visibilidade em `information_schema`, procura histórico de coluna nos 90 dias anteriores e executa a soma. Um evento registrado no UC prova atividade sobre a coluna. O vínculo com o Power BI depende do mapeamento conferido. A ausência de evento pode refletir permissões, o recorte ou a cobertura do histórico.
3. Compare a prévia React com o rascunho AI/BI importado e, se a exportação foi autorizada, com o cartão HTML. Registre os valores na matriz. O HTML contém apenas o valor agregado e o rótulo. O React é uma prévia do agregado, e o AI/BI consulta a fonte ao abrir.
4. Repita a verificação com um perfil autorizado e outro restrito. Registre os testes de acesso por destino. A consulta prova acesso da credencial em uso. RLS, OLS, máscaras, filtros por usuário e o comportamento de publicação no AI/BI exigem verificações próprias. Baixe a evidência JSON para o ambiente corporativo.

O piloto prepara um cartão de homologação. Medidas DAX complexas, relações que alteram o contexto, layout completo, filtros, sincronização e equivalência de segurança permanecem pendentes. [TMDL](https://learn.microsoft.com/en-us/analysis-services/tmdl/tmdl-overview) · [Linhagem no Unity Catalog](https://docs.databricks.com/aws/en/admin/system-tables/lineage)

## Comparar com o original e revisar divergências

Para uma medida já inventariada, use **Validar no Unity Catalog**. Informe o valor registrado no Power BI para o mesmo recorte, perfil e unidade. Para um link com modelo identificado no mesmo workspace, o painel também pode obter o valor via Power BI Execute Queries. Configure `FABRICA_POWERBI_QUERY_TOKEN` no servidor com um token de usuário para a API do Power BI, com `Dataset.Read.All` ou `Dataset.ReadWrite.All`. O tenant precisa permitir Execute Queries e a identidade precisa de leitura e Build no modelo. Use a opção de consulta automática somente quando o contexto padrão da medida e a fonte Databricks corresponderem. Para um visual com filtros, use o valor capturado sob os filtros do original. [Power BI Execute Queries](https://learn.microsoft.com/en-us/rest/api/power-bi/datasets/execute-queries-in-group)

A matriz compara o nome do indicador e sua descrição, quando disponível no modelo, com o cartão gerado. O valor é comparado como decimal. A coluna de evidência identifica o que foi obtido da consulta e o que foi registrado pelo operador. Para AI/BI, registre o valor exibido no workspace. Se uma referência ou artefato estiver ausente, a checagem permanece pendente.

Uma divergência aciona uma reconsulta com soma, contagem e nulos. A Fábrica preserva a leitura inicial e a reconsulta. Uma diferença exata de fator 100 aparece como pista de unidade. Se o valor persistir divergente, confira os filtros, o perfil, a unidade, a atualização e o mapeamento da fonte. Selecione a view autorizada corrigida ou informe uma referência com o recorte correto e repita a validação. A exportação JSON preserva as últimas dez execuções da análise aberta no painel. O fluxo deixa os testes de visual e acesso corporativo pendentes até que a evidência seja registrada.

## Gerar rascunho com Genie Code

No painel local, importe o Power BI para criar a baseline e abra **Gerar rascunho com Genie Code**. Se você já validou a medida no Unity Catalog, o painel usa o cartão e a evidência numérica da Fábrica na mesma matriz. Use uma view fictícia autorizada para o ensaio de pagamentos.

1. Selecione um **PBIT** autorizado para gerar o relatório e as metric views. Use **TMDL** quando quiser apenas gerar metric views. Informe o caminho no Volume ou anexe o arquivo no Genie Code. Um PBIX ou PBIP inventariado pela Fábrica ainda precisa de uma entrada compatível para essa rota.
2. Baixe o pacote com a baseline e o comando. Abra o Genie Code no workspace, revise o catálogo e o esquema e rode o comando. A importação depende de recursos de IA de parceiros habilitados na conta e no workspace. [Importar BI no Genie Code](https://docs.databricks.com/aws/en/dashboards/manage/import-bi)
3. Exporte a definição do rascunho pela interface do AI/BI e selecione o `.lvdash.json` no painel. Registre o valor realmente observado e a referência da consulta ou do rascunho. A Fábrica lê a estrutura localmente e compara as duas rotas com a baseline. [Exportar dashboards AI/BI](https://docs.databricks.com/aws/en/dashboards/automate/import-export)
4. Baixe a matriz e use o benchmark da baseline para registrar o tempo por rota. Confira filtros, permissões e linhagem no workspace antes de aprovar o resultado. O título e as contagens são evidências estruturais. A fidelidade semântica exige verificar o valor no mesmo recorte.

## 3. Registrar o resultado

| Verificação | Resultado esperado | Evidência a registrar |
| --- | --- | --- |
| Inventário visual | Uma página e um visual conhecidos aparecem com nome, tipo e posição. | Compare com o relatório original e anote divergências. |
| Vínculo com o modelo | Quando há PBIR e a definição do modelo está acessível, campos e medidas aparecem em `linhagem_visual` e no inventário do modelo. | Identifique visual, tabela e medida comparados. |
| Origem Databricks | Quando o conector é reconhecido no TMSL, aparece no inventário. A associação física permanece pendente. | Confirme catálogo, esquema e tabela num ambiente corporativo autorizado. |
| Acesso ao modelo | Se obter a definição do modelo falhar, o relatório continua disponível e o JSON registra a lacuna. Se o acesso ao próprio relatório falhar, o CLI retorna código 2. | Registre o status e a etapa, omitindo tokens, identificadores internos e dados. |
| Restrições de acesso | Quando a definição estiver disponível, compare os nomes de papéis. | A aplicação efetiva de RLS e OLS em um relatório reconstruído requer testes separados com perfis autorizados. |

## 4. Preparar a comparação da próxima etapa

Use a [matriz de destinos](importacao-power-bi.md#matriz-de-reconstrução) para escolher o primeiro candidato. Para um relatório de pagamentos, selecione dois períodos e registre os totais, a contagem de linhas, filtros ativos, uma interação de navegação e os perfis de acesso relevantes. Mantenha os resultados no ambiente corporativo. Esses valores serão a referência para comparar uma futura reconstrução em AI/BI, React ou HTML.

O [kit de reconstrução](matriz-fidelidade-power-bi.md) permite ensaiar os três destinos com o exemplo sintético. A reconstrução de um relatório corporativo depende do mapeamento e da validação próprios desse relatório.


## Editar uma cópia PBIP

Para adicionar uma medida TMDL e um cartão PBIR, use o fluxo local por código. Ele exige a exportação completa em PBIP e gera uma nova pasta com cópia alterada, ZIP e patches. A revisão do diff, o teste visual no Power BI e a conferência DAX ainda são etapas próprias. [Comando de edição](matriz-fidelidade-power-bi.md#alterar-um-pbip-completo-em-uma-cópia-local) · [Homologação DAX](matriz-fidelidade-power-bi.md#conferir-os-dois-recortes-no-motor-dax)

## Homologar dois recortes pelo painel

1. Importe o relatório ou abra **Testar com pagamentos** para exercitar a fixture sem warehouse. Na seção **Homologar dois recortes**, escolha uma medida de soma simples e, para uma fonte real, a tabela autorizada com chave de data.
2. Informe dois intervalos distintos e as referências do Power BI para os mesmos filtros, unidades, perfis e atualizações. Confirme o contexto e selecione **Validar os dois recortes**.
3. Se uma linha divergir ou ficar pendente, revise a evidência e corrija a referência ou o contexto. Confirme novamente se editar um campo. **Retomar homologação** conserva somente as linhas homologadas com o mesmo contexto e reconsulta as demais. Se a fonte, a identidade ou a atualização mudar, use **Consultar os dois recortes novamente**.
4. Após reiniciar o painel, reabra o mesmo relatório ou selecione **Testar com pagamentos** para recuperar o último plano compatível. O aviso **Plano local recuperado** indica que os recortes foram preenchidos. Revise as referências, confirme novamente o contexto e clique em **Retomar homologação**.
5. Exporte a evidência para uma pasta privada fora do Git e valide o comportamento dos destinos na [matriz de fidelidade](matriz-fidelidade-power-bi.md#dois-recortes-e-retomada-seletiva).

O painel salva apenas o último plano, com até duas evidências homologadas, em `FABRICA_HOME/power-bi/homologacao-recortes.json` (por padrão, em `~/.fabrica`). O diretório precisa ficar fora de qualquer repositório. Os arquivos Power BI originais e os tokens ficam fora do checkpoint. Se mudar a conta, a credencial, a fonte, seus dados ou as permissões, confira o contexto e use **Consultar os dois recortes novamente**. Uma nova análise ainda é necessária quando a sessão de importação de 30 minutos expira.
