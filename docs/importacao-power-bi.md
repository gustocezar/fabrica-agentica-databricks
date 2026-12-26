# Importação de relatórios Power BI

A Fábrica recebe um link de relatório Power BI ou um arquivo de projeto, inventaria as definições acessíveis e registra as lacunas. O objetivo da migração é reproduzir estrutura, comportamento, números e regras de acesso com evidência de equivalência para cada requisito.

## Piloto de inventário

No painel local, abra **Times → Importar Power BI**. O [roteiro de homologação](homologacao-power-bi.md) inclui um projeto sintético, comandos para macOS e Windows e os critérios de validação para um relatório corporativo.

A partir da raiz do repositório, use Python 3.10 ou superior.

```bash
python3 scripts/inspecionar-power-bi.py /caminho/Relatorio.pbix
python3 scripts/inspecionar-power-bi.py /caminho/Projeto.pbip
python3 scripts/inspecionar-power-bi.py 'https://app.powerbi.com/groups/<workspace>/reports/<relatorio>'
```

Para links, forneça `FABRICA_FABRIC_TOKEN` no ambiente do processo com um token OAuth para a API do Fabric. A identidade precisa dos escopos e permissões de item exigidos pelos endpoints Get Definition. O CLI aceita URLs com IDs de workspace e relatório, consulta as definições e tenta obter o modelo semântico no mesmo workspace. Se o serviço negar acesso ao modelo, o JSON registra a lacuna. [Definição de relatório](https://learn.microsoft.com/en-us/rest/api/fabric/report/items/get-report-definition) · [Definição de modelo](https://learn.microsoft.com/en-us/rest/api/fabric/semanticmodel/items/get-semantic-model-definition)

| Entrada | O que o piloto consegue ler |
| --- | --- |
| PBIX ou PBIT compatível | Páginas, tipos e posições dos visuais. Lê também o esquema TMSL quando o arquivo inclui `DataModelSchema`. O PBIXRay opcional extrai metadados de modelos binários compatíveis. |
| PBIP ou diretório `.Report` | Definições PBIR, vínculos identificáveis entre visuais e campos, marcadores e modelo local quando existe um `model.bim` referenciado dentro do projeto. |
| Link do Power BI ou Fabric | Layout PBIR ou legado, conforme a definição retornada pelo serviço. Quando a referência identifica um modelo no mesmo workspace, solicita também a definição TMSL. |

Quando há TMSL, o inventário inclui tabelas, colunas, medidas por nome, relacionamentos, papéis e ocorrências conhecidas de conectores M do Databricks. O inventário registra referências textuais de DAX e etapas literais de navegação M em partições compatíveis. Essas pistas indicam onde procurar o objeto de origem. A confirmação de catálogo, esquema, tabela e coluna exige a resolução de partições, parâmetros e consultas M. A inspeção atual lê metadados e preserva o arquivo de entrada. O painel gera uma matriz por destino e a prévia do cartão sintético. O relatório corporativo permanece na etapa de inventário até que sua semântica e suas fontes sejam confirmadas.

## Verificação no Unity Catalog

O painel aceita um arquivo TMDL ou um ZIP com as definições do modelo. Para cruzar a medida com um visual, use também uma entrada que inclua o relatório. Selecione uma medida `SUM` e uma fonte configurada para homologação. O fluxo registra a visibilidade da coluna, a linhagem recente e a execução sob a identidade configurada. O [roteiro de homologação](homologacao-power-bi.md#validar-uma-medida-no-unity-catalog-pelo-painel) inclui a comparação de valores e o registro de teste de acesso por destino.

## Matriz de reconstrução

O [kit de reconstrução do exemplo](matriz-fidelidade-power-bi.md) gera os três destinos e inclui a matriz de fidelidade, os totais de referência e os passos de validação.

| Critério | Databricks AI/BI | React com backend | HTML offline |
| --- | --- | --- | --- |
| Layout e visual | Componentes e layout nativos. Visuais customizados podem exigir adaptação. | Maior controle sobre layout, gráficos e interações. Cada visual ou interação especial exige implementação e teste. | Gráficos e apresentação embutidos. Interatividade limitada aos dados exportados. |
| Modelo e atualização | SQL Warehouse, Unity Catalog e metric views para semântica compatível. | Backend consulta as fontes governadas e aplica o contrato semântico compartilhado. Exige hospedagem, autenticação e operação. | Retrato de uma execução. Atualizar implica gerar outro arquivo. |
| Acesso aos dados | A configuração de identidade e permissões de publicação define o acesso efetivo. | O backend precisa aplicar a identidade e as políticas efetivas de cada usuário. | O arquivo carrega o recorte autorizado para exportação. As regras de acesso dinâmico deixam de ser aplicáveis depois que o arquivo é distribuído. |
| Melhor encaixe | Relatório mantido no Databricks com governança e atualização. | Recriação que precisa preservar layout, fluxos e interações específicos. | Material de apresentação ou análise de um recorte aprovado. |

O Genie Code oferece `/importBI` para formatos documentados como PBIT e TMDL, conforme a configuração do workspace. O PBIT pode dar origem a um dashboard e a metric views. O TMDL serve como entrada de modelo. A Fábrica pode recomendar essa rota quando disponível. A automação de publicação depende de uma interface suportada e das permissões do workspace. [Importar relatórios e modelos no Databricks](https://docs.databricks.com/aws/en/dashboards/manage/import-bi)

## Fluxo proposto para a Fábrica

1. Identificar o tipo de entrada, autenticar para o link e inventariar páginas, visuais, ordem, filtros, marcadores, drill-through, tema, modelo e papéis. Registrar cada recurso ausente ou inacessível.
2. Normalizar um manifesto com vínculo de visual a medida, coluna, tabela lógica e fonte física. Resolver dependências DAX e Power Query M, parâmetros, relações, granularidade, calendários, RLS e OLS. Classificar cada vínculo pela evidência coletada.
3. Produzir a matriz por requisito e destino, com status equivalente, adaptado ou pendente. Encaminhar ao gerador da galeria React ou HTML, ou à rota nativa AI/BI, conforme compatibilidade e permissões.
4. Comparar com o relatório original sob os mesmos filtros e perfis autorizados. Incluir totais, linhas, nulos, ordenação, datas, navegação, filtros cruzados e testes de acesso negado por papel. Registrar a evidência e exigir resolução das lacunas que afetam o resultado ou a segurança antes de publicar.

## Evoluir o Power BI após a leitura

O assessment lista as consultas por partição e registra assinaturas para comparar versões. Para adicionar um indicador, use o PBIP completo, inclusive as pastas de modelo semântico TMDL e relatório PBIR. O fluxo de edição gera uma cópia, o ZIP e os patches de aplicação e reversão. A reconstrução React e HTML do exemplo e a homologação no serviço são verificações separadas. [Consultas por partição](homologacao-power-bi.md#consultas-por-partição) · [Edição e reversão](matriz-fidelidade-power-bi.md#alterar-um-pbip-completo-em-uma-cópia-local)

## Componentes avaliados

A [triagem dos repositórios e a matriz ampliada](alternativas-power-bi.md) incluem Power BI preservado, AI/BI incorporado em React e entregas estáticas.

| Componente | Uso na Fábrica |
| --- | --- |
| [Power BI Analyzer](https://github.com/databricks-solutions/powerbi-analyzer) | Referência para auditoria de relatórios e modelos Power BI e avaliação de desempenho. |
| [Power BI on Databricks Migration Accelerator](https://github.com/databricks-solutions/powerbi-on-databricks-migration-accelerator) | Referência para remapeamento de origens e consultas M quando o Power BI continua conectado ao Databricks. |
| [Databricks Forge](https://github.com/databricks-solutions/databricks-forge) | Referência para autoria e validação de dashboards nativos. |
| [AI/BI Design First Accelerator](https://github.com/databricks-solutions/databricks-aibi-design-first-accelerator) | Referência para definir KPIs governados antes de gerar a visualização. |
| [PBIXRay](https://github.com/Hugoberry/pbixray) e [pbi-tools](https://github.com/pbi-tools/pbi-tools) | PBIXRay é o adaptador opcional do piloto. pbi-tools é uma alternativa para casos que exijam outra rota de extração. |
| [Galeria da Fábrica](../README.md) | Base para reutilizar os layouts React, o HTML offline e o modo apresentação. |

A validação ponta a ponta requer um PBIX autorizado ou um link acessível a um relatório ligado ao Databricks, com resultados esperados sob pelo menos dois recortes e perfis de acesso quando houver RLS ou OLS.
