# Aplicabilidade do harness ao piloto Power BI

O primeiro incremento deve tornar uma migração sintética reproduzível em um checkout limpo, pelo terminal, pelo Copilot no VS Code e pelo Codex. Cada interface aciona os mesmos comandos. O resultado é uma evidência versionada que conecta intenção, baseline, execução, divergências e destino.

## Entrada disponível no PR #58

| Entrada na pasta local | Estado verificado | Cobertura |
| --- | --- | --- |
| PBIX e PBIT avulsos | O lote aceita os arquivos | O layout e o modelo dependem do conteúdo disponível. O modelo binário PBIX exige o adaptador PBIXRay habilitado. PBIT pode conter valores em metadados, por exemplo em filtros. |
| PBIP com pastas .Report e .SemanticModel | O lote aceita o projeto aberto na pasta | Preservar a estrutura e os caminhos relativos. PBIR permite examinar o vínculo entre visual e medida. |
| TMDL avulso ou ZIP de TMDL | O leitor aceita até 1.000 definições e 16 MiB descompactados no ZIP | Cobre o modelo semântico. O formato TMDL sozinho não traz o layout. |
| ZIP externo contendo PBIX, PBIT ou PBIP | Lacuna | O leitor atual procura membros .tmdl. Um ZIP misto pode importar só a parte TMDL. Um ZIP de vários modelos pode combinar suas definições, então mantenha um modelo por ZIP até existir isolamento por projeto. |
| Link autenticado | O piloto recupera definições via API Fabric usando identidade autorizada | Escopos delegados dependem do tenant. As permissões, valores e comportamento do original precisam de evidências no recorte de homologação. |

Para o piloto atual, descompacte a entrega corporativa em uma pasta local aprovada e selecione **Times → Importar Power BI → Pasta de relatórios**. Para adicionar ZIP genérico, implemente prévia do manifesto, agrupamento por projeto, recusa de caminhos externos e links, limites por arquivo e lote, controle de duplicidade e teste de arquivos aninhados. Registre falha por item e preserve a baseline por arquivo e versão. [Roteiro do piloto](homologacao-power-bi.md#importar-uma-pasta-e-comparar-versões)

## Gates e autonomia

O GitHub Actions chama o mesmo `npm run verify` usado no terminal. O job instala Node, Python, tmux e Chromium, executa os gates em sequência e conserva o manifesto. O piloto sintético cobre a baseline, a reconstrução em AI/BI, React e HTML, a homologação local e a entrega dos arquivos. Power BI corporativo, Unity Catalog, perfis de acesso e publicação ficam com estado pendente no manifesto. A tabela descreve os critérios do fluxo completo. [Workflow](../.github/workflows/ci.yml)

| Gate | Prova produzida | Condição para seguir |
| --- | --- | --- |
| G1 · Ambiente e entrada | Versões, dependências, porta livre, arquivos reconhecidos e cobertura por formato | Pré-requisitos mínimos satisfeitos e cada arquivo com resultado explícito. |
| G2 · Assessment e baseline | Páginas, visuais, tabelas, relacionamentos, medidas, filtros, papéis e lacunas | Identificador imutável, unidade, contexto e versões confirmados. DAX/M dinâmicos permanecem com cobertura parcial quando não resolvidos. |
| G3 · Unity Catalog | Fonte e coluna identificadas, ligação lógica → objeto UC, evidência de acesso e perfis | Origem configurada e autorizada. A ausência de evento de linhagem fica explícita. Um teste positivo não substitui o negativo. |
| G4 · Reconstrução | Artefatos por destino, mapeamento visual e regras adaptadas | Só gerar com fonte permitida. Rascunhos indexados por execução para retomar sem duplicar. |
| G5 · Homologação | Valor, nome, descrição, unidade, contexto de filtro, permissões, funcionamento visual e tempos | Valor comparável no mesmo recorte, unidade e perfil. Sem evidência do original, estado pendente. |
| G6 · Entrega | Artefato, matriz, decisões, roteiro de reversão e apresentação | Dados sensíveis fora do Git e da apresentação. A promoção ou exportação corporativa usa a autorização do ambiente. |

Autonomia proposta: retry com limite para falha temporária, checkpoint por etapa e reexecução só das etapas afetadas por uma mudança de entrada. Para divergência numérica, consultar contagem, nulos, unidade, filtro, join e atualização. Se houver correção verificável, reaplicar e comparar com a referência original. Sem evidência ou após esgotar o limite, registrar a causa e pendência. Usar comparação determinística para moeda, permissões, cobertura e gates. Usar IA para sugerir mapeamentos e causas, com a decisão ligada a provas.

## Bootstrap local, Copilot e CI

No checkout do PR #58, use Node.js 24 LTS, npm, Git e Python 3.10+ com SQLite.

```bash
npm run bootstrap
npm run doctor
npm run verify
```

- **Bootstrap** instala as versões do lockfile e o Chromium do Playwright no checkout. Em Linux, `npm run bootstrap -- --with-browser-deps` também instala as bibliotecas de sistema do navegador. O CI usa essa opção.
- **Doctor** valida o executável Python, inicia o Chromium e testa a porta local. Se 4777 estiver ocupada, configure `FABRICA_PORT` com uma porta livre. Use `FABRICA_POWERBI_PYTHON` se o Python não estiver disponível pelo nome padrão. A ausência de tmux é indicada no relatório. No CI, o tmux é obrigatório.
- **Verify** passa por ambiente, typecheck, build, suites Node e Python, baseline no painel, reconstrução, conferência do total e dos dois períodos no navegador, e entrega local. O teste SQLite da suíte Python executa a consulta do artefato AI/BI. Cada execução abre o painel local numa porta temporária e em diretórios isolados. Se um gate falhar, os seguintes ficam pendentes e o processo retorna erro. O manifesto fica em `.fabrica/evidencias/verify-*/manifesto.json`, ao lado dos artefatos sintéticos.

No VS Code, execute a tarefa **Fábrica: pagamentos em checkout limpo** pelo menu **Tasks: Run Task**, ou peça ao Copilot em modo agente para executar a mesma sequência. No Codex, use a mesma solicitação. Para comparar execuções, use a mesma revisão e compare `baseline.resultado`, `reconstrucao.resultado` e `homologacaoLocal.resultado` no manifesto. A assinatura estrutural exclui o ID e o horário gerados em cada importação. [Agent Skills no VS Code](https://code.visualstudio.com/docs/agent-customization/agent-skills)

## O que aproveitar dos projetos

| Origem | Aplicação na Fábrica | Prioridade |
| --- | --- | --- |
| [Copilot Collection](https://github.com/rafaelolsr/copilot-collection) e [AgentSpec](https://github.com/luanmorenommaciel/agentspec) | Regras e instruções reutilizáveis para Power BI/TMDL, avaliação e observabilidade. Validar a skill com a mesma tarefa e artefatos no Copilot e Codex. | P0 |
| [Intentwise](https://github.com/rafaelolsr/intentwise), [Brief Spec](https://github.com/luanmorenommaciel/brief-spec) e [Task Spec](https://github.com/malungodigital/task-spec) · [fork](https://github.com/gustocezar/task-spec) | Contrato único com intenção, decisões, ações delegadas, fora de escopo e evidência de aceite. | P0 |
| [Delivery Graph](https://github.com/rafaelolsr/delivery-graph), [Seamwise](https://github.com/luanmorenommaciel/seamwise) e [Converge](https://github.com/niltontac/converge) · [fork](https://github.com/gustocezar/converge) | Dependências e fronteiras entre etapas, políticas de retry e retomada. Guardar o estado da execução da Fábrica em um manifesto. | P0 |
| [Northwind Pay EDP](https://github.com/luanmorenommaciel/uc-northwind-pay-edp) e [databricks_estudo](https://github.com/gustocezar/databricks_estudo) | Referências para ampliar fixtures de pagamentos com reconciliação, cenários de acesso e fontes UC. Usar dados sintéticos próprios e decidir a reutilização de código após verificar licença. | P0 |
| [AgentDash](https://github.com/rafaelolsr/agentdash), [Langfuse Observability](https://github.com/gustocezar/ws-5-langfuse-observability) e [OTel on Databricks](https://github.com/databricks-solutions/otel-on-databricks) | Correlacionar execução, sessão e worktree. Registrar traces sanitizados e tempos de cada etapa com exportadores opcionais aprovados pela empresa. | P1 |
| [Whyloom](https://github.com/rafaelolsr/whyloom) · [fork](https://github.com/gustocezar/whyloom), [Archflow](https://github.com/rafaelolsr/archflow), [Graphify](https://github.com/Graphify-Labs/graphify) e [GSD Graph](https://github.com/open-gsd/gsd-graph) | Combinar registro de decisão com grafo navegável de código e apresentação HTML. Marcar arestas do repositório como inferidas e linhagem real como evidência do Unity Catalog. Começar pela exportação do manifesto para Mermaid. | P1 |
| [ECC](https://github.com/affaan-m/ECC), [GSD Core](https://github.com/open-gsd/gsd-core) e [GSD Pi](https://github.com/open-gsd/gsd-pi) | Aproveitar padrões de contexto curto, checkpoint e verificação de tarefa. Ensaiar com interrupção entre dois gates, preservando o estado. | P1 |
| [REA](https://github.com/morluto/rea) e [Scroll World](https://github.com/oso95/scroll-world) | Aplicar a ideia de inventariar comportamento observado à migração feita com formatos e APIs documentados. Reservar a apresentação imersiva para peças demonstrativas, depois da versão HTML acessível. | P2 |

## Databricks e opções de entrega

A triagem de metadados cobriu 52 repositórios públicos em Databricks Labs e 153 em Databricks Solutions. A leitura detalhada priorizou as referências de Power BI e embedding. [Databricks Labs](https://github.com/orgs/databrickslabs/repositories) · [Databricks Solutions](https://github.com/orgs/databricks-solutions/repositories)

| Destino ou melhoria | Onde aplicar | Limite para homologação |
| --- | --- | --- |
| AI/BI nativo, com Genie Code como gerador opcional | Fonte e semântica no Databricks. Comparar rascunho da Fábrica com o do Genie pela mesma baseline. | Validar measure, semântica de filtros e identidade do consumidor. O teste do PBIT sintético ainda não completou a geração nativa. [Import BI](https://docs.databricks.com/aws/en/dashboards/manage/import-bi) |
| React com backend autenticado | Interação customizada, galeria e atualização a partir da fonte. | Exige operação de backend e teste de segregação. A prévia Power BI atual é um agregado do piloto. |
| AI/BI incorporado em React | Entrega da UI própria com o dashboard Databricks incorporado. | Validar o modo de identidade, acesso individual e incorporação corporativa. [Template de embedding](https://github.com/databricks-solutions/aibi-dashboards-external-embedding) |
| HTML offline | Evidência, apresentação e distribuição de recortes já autorizados. | O arquivo é um snapshot, sem reavaliação de permissões após a distribuição. |
| Manter Power BI otimizado | Melhor opção quando layout, visuais ou DAX críticos dependem da plataforma. O acelerador redireciona modelos em lote para Databricks SQL quando for preciso trocar de origem. | Executar reconciliação no original, controle de versão e dry run da troca de origem. [Migration Accelerator](https://github.com/databricks-solutions/powerbi-on-databricks-migration-accelerator) |
| Assessment e governança | Integrar a saída das regras do powerbi-analyzer como recomendações com prova. Avaliar DQX para contratos de dados, UCX para inventário de permissões/metastore e Lakebridge para migração de SQL. | DQX, UCX e Lakebridge tratam camadas diferentes da conversão de visuais. Registrar cobertura e licença antes da adoção. [Power BI Analyzer](https://github.com/databricks-solutions/powerbi-analyzer) · [DQX](https://github.com/databrickslabs/dqx) · [UCX](https://github.com/databrickslabs/ucx) · [Lakebridge](https://github.com/databrickslabs/lakebridge) |
| FinOps e performance | Medir p50/p95 de consulta, p50 de abertura, consumo de compute quando observável, tokens e tentativas por gate. Versionar as condições de cache, filtros, identidade e volume. | Custo fica indisponível quando a fonte de billing não for autorizada. Usar parâmetros de ambiente, modo de armazenamento e pushdown como hipóteses a testar. [Quickstarts](https://github.com/databricks-solutions/power-bi-on-databricks-quickstarts) · [Guia Power BI](https://learn.microsoft.com/pt-br/azure/databricks/cheat-sheet/power-bi) · [System tables de custo](https://docs.databricks.com/aws/en/admin/usage/system-tables) |

Os relatos de comunidade servem para criar cenários de teste de cobertura. O artigo de julho também apresenta opções de governança e operação para backlog. A implantação deve exigir suporte documentado e verificação no workspace alvo. [Databricks Community](https://community.databricks.com/t5/genie-hub/how-good-is-the-new-importbi-genie-skill/td-p/162083) · [Artigo de julho](https://medium.com/databrickscommunity/databricks-news-dabs-indexes-ltap-genie-last-update-25-july-ffac8533774f) · [Discussão da comunidade](https://www.reddit.com/r/databricks/comments/1vwfng9/migrate_powerbi_to_databricks/)

## Skills a adaptar

O catálogo é usado para descoberta. A skill versionada da Fábrica deve limitar ferramentas e referências ao necessário e ser validada com fixtures sintéticas. Escolher uma versão e inspecionar scripts e licenças antes de instalar dependências. [Catálogo MCP Servers](https://mcpservers.org/pt-BR/agent-skills)

| Finalidade | Origem e adaptação | Prova de aceite |
| --- | --- | --- |
| Entrega e depuração de UI | [GitHub webapp-testing](https://mcpservers.org/agent-skills/github/webapp-testing) e [Anthropic webapp-testing](https://mcpservers.org/agent-skills/anthropic/webapp-testing). Aproveitar os asserts de estado e captura de logs. | Abrir o painel, importar fixture, verificar a matriz, exportar e abrir HTML sem rede. Guardar artefatos de falhas. |
| Resiliência no CI | [PostHog playwright-test](https://mcpservers.org/agent-skills/posthog/playwright-test) e [Microsoft playwright-test-results](https://mcpservers.org/agent-skills/microsoft/playwright-test-results). Adaptar estabilidade e análise de flakiness por SHA. | Simular timeout e retomar o fluxo no mesmo identificador. Um teste intermitente fica visível no relatório de CI. |
| DataOps e FinOps | Usar as categorias Banco de dados, DevOps e Análise de dados para descoberta. Manter os comandos SQL e perfis compatíveis com UC, DQX e tabelas de sistema como instruções internas. | Registrar linhagem, qualidade e custo disponível por execução, com checagens de acesso separadas. |
| Eval e observabilidade | Usar os especialistas da Copilot Collection como referência. Conjunto de casos com medidas, filtros e permissões; OTel para latência, retries, tokens e correlação. | Comparar Copilot e Codex com a mesma revisão, dataset e regra. Exigir tolerância objetiva no valor e registrar avaliação qualitativa em campo próprio. |

## Sequência de implementação

1. Publicar o contrato do manifesto, o bootstrap cross-platform e os gates de CI que não requerem conta corporativa. Validar em checkout limpo com a fixture de pagamentos.
2. Adicionar prévia de ZIP de entrega com agrupamento e fixtures. Usar o Power BI Analyzer como fonte opcional de achados e registrar a cobertura real de cada leitura.
3. Encadear validação e rascunhos idempotentes. Rodar homologação do Power BI Desktop ou Serviço, do Unity Catalog e do destino escolhido sob dois perfis. Repetir em Copilot no VS Code e no Codex.
4. Correlacionar a execução com traces, consultas e custo. Gerar apresentação HTML com fluxograma, baseline, matriz e comparativo por versão. Aceite do piloto exige que a apresentação reflita os mesmos estados do manifesto.
