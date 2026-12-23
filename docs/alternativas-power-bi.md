# Alternativas de migração e entrega Power BI

A triagem usou o catálogo público de 52 repositórios do Databricks Labs e 153 do Databricks Solutions. Foi cruzada com o índice de READMEs anterior. A investigação detalhada concentrou-se nos projetos relacionados a Power BI, semântica, linhagem, dashboards e incorporação.

## Matriz de decisão

| Saída | Vantagem | Limite | Quando testar primeiro |
| --- | --- | --- | --- |
| Databricks AI/BI nativo | Consumo governado com o Unity Catalog e atualização pelo warehouse. | Layout nativo, equivalência de DAX e visuais precisam de testes. | Relatório recorrente mantido no Databricks. [Importar BI no Databricks](https://docs.databricks.com/aws/en/dashboards/manage/import-bi) |
| AI/BI incorporado num portal React | A visualização continua nativa e a equipe mantém o portal corporativo. | Configuração do workspace, autenticação e segurança por usuário precisam ser homologadas. | O portal precisa agrupar dashboards governados. [AI/BI External Embedding](https://github.com/databricks-solutions/aibi-dashboards-external-embedding) |
| React próprio com backend | Controle sobre visual, navegação, filtros e integração com a Fábrica. | Cada interação e medida reconstruídas exigem testes e operação do backend. | A experiência existente precisa ser adaptada à aplicação corporativa. |
| HTML interativo offline | Compartilhamento de um recorte aprovado, com filtros locais e opção de apresentação. | Cada atualização exige nova exportação. Após a distribuição, não há RLS dinâmica. | Apresentação, entrega pontual ou acesso sem rede. |
| Power BI preservado, por link, aplicativo ou incorporação organizacional | Mantém o relatório, o modelo e os comportamentos já publicados. | Depende de Power BI Service, licenciamento, acesso e configuração do Microsoft Entra. | Fidelidade ao original tem prioridade ou os visuais ainda não podem ser migrados. [Incorporação segura](https://learn.microsoft.com/en-us/power-bi/collaborate-share/service-embed-secure) |
| Power BI com origem remapeada para Databricks | Mantém os consumidores no Power BI enquanto a origem muda. | Exige verificar modos de armazenamento, parâmetros M, desempenho e atualização. | O objetivo é migrar a origem e conservar a experiência. [Migration Accelerator](https://github.com/databricks-solutions/powerbi-on-databricks-migration-accelerator) |
| PDF ou PowerPoint | Distribuição estática e apresentação em ferramentas corporativas. | Sem interação de relatório no arquivo. Exporte somente o recorte autorizado. | Reuniões, registros de decisão e entrega executiva. [Distribuição no Power BI](https://learn.microsoft.com/en-us/power-bi/guidance/powerbi-implementation-planning-usage-scenario-content-distribution-sharing) |

## O que aproveitar e em que ordem

| Prioridade | Referência | Trabalho para a Fábrica |
| --- | --- | --- |
| Agora | [PBIXRay](https://github.com/Hugoberry/pbixray), [Power BI Analyzer](https://github.com/databricks-solutions/powerbi-analyzer) | A leitura binária opcional com PBIXRay coleta metadados. O Analyzer serve de referência para auditoria de modelo e diagnóstico de desempenho. |
| Próxima | [Linhagem do Unity Catalog](https://docs.databricks.com/aws/en/data-governance/unity-catalog/data-lineage), [Power BI on Databricks Quickstarts](https://github.com/databricks-solutions/power-bi-on-databricks-quickstarts) | A partir de parâmetros e consultas M, resolver alvos autorizados e correlacionar a linhagem de tabela e coluna. Incluir Import, Dual e DirectQuery no cenário de teste. |
| Próxima | [Databricks Labs LSQL](https://github.com/databrickslabs/lsql), [Databricks Forge](https://github.com/databricks-solutions/databricks-forge), [UC Semantics Patterns](https://github.com/databricks-solutions/uc-semantics-patterns) | Validar artefatos AI/BI e formalizar medidas elegíveis para metric views antes de comparar resultados sob filtros. |
| Próxima | [Galeria atual da Fábrica](../README.md), [AI/BI External Embedding](https://github.com/databricks-solutions/aibi-dashboards-external-embedding) | Reusar filtros, layouts, HTML offline e modo apresentação para dados autorizados. A rota de embed usa um contrato próprio de identidade e de autorização. |
| Depois | [Semantic Link Labs](https://github.com/microsoft/semantic-link-labs), [Lakebridge](https://github.com/databrickslabs/lakebridge) | Avaliar metadados e reconciliação via Fabric. Lakebridge pode apoiar migração de SQL e dados upstream quando isso fizer parte do escopo. |
| Depois | [Power BI on Databricks Migration Accelerator](https://github.com/databricks-solutions/powerbi-on-databricks-migration-accelerator) | Oferecer um plano de remapeamento quando o destino escolhido continuar sendo o Power BI. |

## Critério de aceite para relatório corporativo

Selecione páginas e visuais de referência no original. Compare medidas, granularidade, nulos, formatação, filtros e navegação com os mesmos recortes. Registre se o requisito foi reproduzido, adaptado ou ficou pendente. Para RLS e OLS, use perfis autorizados com acesso diferente e confira os casos de acesso negado. A leitura de nomes de papéis e de referências DAX por si só não valida essas regras.

## Evoluir Power BI por código

O CLI recebe um PBIP completo e uma especificação JSON, adiciona a medida TMDL e o cartão PBIR em uma cópia e exporta ZIP e patches. O ensaio sintético também gera as capturas React e HTML. A escrita em um modelo publicado depende de ambiente autorizado e aprovação da mudança. [Edição local](matriz-fidelidade-power-bi.md#alterar-um-pbip-completo-em-uma-cópia-local)

| Componente | Cobertura na Fábrica | Próximo uso |
| --- | --- | --- |
| [powerbi-reverse-engineer](https://github.com/rafaelolsr/copilot-collection/tree/87a023e/skills/powerbi-reverse-engineer) | O inventário local já cobre partições, assinaturas, medidas e candidatos de origem. | Aproveitar o roteiro de avaliação de origens e as evidências de leitura, adaptando os vínculos ao Unity Catalog. |
| [Power BI Authoring MCP](https://learn.microsoft.com/en-us/power-bi/developer/mcp/power-bi-authoring-mcp) | Integração pendente. | Validar DAX no modelo de homologação e inspecionar metadados com o conector oficial. Usar a opção documentada de leitura no servidor local compatível. |
| [powerbi-tmdl-specialist](https://github.com/rafaelolsr/copilot-collection/tree/87a023e/agents/powerbi-tmdl-specialist) | A prova sintética altera TMDL com uma mudança explícita. Agente dedicado pendente. | Aplicar o roteiro de revisão DAX/TMDL no Copilot e no Codex. Declarar unidade, calendário, filtros, comportamento de vazio e critérios de aceite. |
| [Skills for Fabric](https://github.com/microsoft/skills-for-fabric) | Integração pendente. | Priorizar as skills oficiais de autoria de modelo e relatório como referência para o adaptador de publicação e para validar PBIR. |
| [TrailsBI](https://github.com/trailsbi/trailsbi) | Avaliado offline com o PBIP sintético. O diff detectou a medida e o cartão novos. | Complementar a revisão de impacto com linhagem estática. O teste de números continua no motor DAX. |
| [pbi-tools](https://github.com/pbi-tools/pbi-tools) e [Power BI Analyzer](https://github.com/databricks-solutions/powerbi-analyzer) | Alternativas para extração e diagnóstico. | Avaliar extração de PBIX e achados de performance quando o inventário atual não cobrir o caso. |
| [Archflow](https://github.com/rafaelolsr/copilot-collection/tree/87a023e/skills/archflow) | A galeria da Fábrica já produz React e HTML. | Usar o padrão do Archflow para apresentar o assessment e a linhagem. A fidelidade do dashboard migrado é verificada na matriz de valores, filtros e acesso. |

Aplique mudanças ao PBIP revisado em Git. Em uma publicação real, compare a definição do workspace com a baseline revisada antes de aplicar, teste o modelo e os perfis em homologação e preserve a revisão anterior para reversão. A [integração Git do Fabric](https://learn.microsoft.com/en-us/fabric/cicd/git-integration/intro-to-git-integration) é uma opção para itens e ambientes compatíveis. Use o CI público apenas com exemplos sintéticos.
