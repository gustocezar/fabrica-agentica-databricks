# Backlog de arquitetura agêntica

O caso de referência é a migração Power BI → Databricks. Trabalhe com fixtures sintéticas e compare as saídas AI/BI, React e HTML na mesma baseline. Dados e evidências do ambiente de trabalho ficam em um diretório privado fora do Git.

## Ordem de implementação

| Prioridade | Entrega | Critério de aceite |
| --- | --- | --- |
| Entregue no piloto | Homologar dois recortes pelo painel | Repetir um recorte divergente, conservar a execução do recorte homologado e aprovar o conjunto apenas quando os dois coincidirem e tiverem evidência. |
| Entregue no piloto | Intenção vinculada à entrega na galeria local | Revisão autorizada e resultado verificado abrem o gate do HTML e da evidência Markdown. Edição do pedido exige nova revisão. |
| Entregue no piloto | Relatório de tarefa obrigatório | O papel responsável entrega um Markdown na pasta do time antes de liberar dependências. A presença do relatório é verificada pelo servidor. O aceite do conteúdo depende da evidência do caso. |
| Entregue no piloto | Aceite vinculado à tarefa de pagamentos | Codex e Copilot no VS Code confirmaram o bloqueio antes da verificação e sem documentação. A conclusão registra a revisão entregue. |
| P0 | Ampliar o contrato de intenção e métrica além do piloto | Recorte, unidade, fonte, identidade, atualização e aceite explícitos. Mudança de contexto invalida a evidência correspondente. |
| P0 | Matriz de linhagem e evidência por destino | Registrar vínculo de medida até objeto físico, valor, filtros e permissões para AI/BI, React e HTML. Cobrir um perfil autorizado e um restrito. |
| Entregue no piloto | Checkpoint durável dos dois recortes | Reabrir o mesmo relatório após reiniciar o servidor, recuperar o plano privado e repetir apenas o recorte divergente. |
| Entregue no piloto | Inventário de consultas por partição e edição PBIP | Registrar assinaturas e candidatos por partição. Gerar ZIP com medida e cartão, aplicar os patches e reverter a cópia byte a byte. |
| P0 | Homologação no Power BI Service | Observar o cartão nos dois recortes e confirmar baseline, regressão e reversão por DAX no workspace autorizado. |
| P1 | Telemetria e benchmark reproduzível | Correlacionar execução, consulta, artefato e resultado do gate. Medir tempo, tentativas e custo no mesmo cenário. |
| P0 | Validar as quatro rotas Power BI e Genie | Executar DAX e SQL, capturar o rascunho do Genie Code e consultar o Genie Agent no workspace autorizado. Conferir os dois indicadores e as evidências. |
| P2 | Interoperabilidade e novos destinos | Avaliar A2A a partir de uma necessidade concreta de delegação entre dois runtimes. |

## Camadas do estudo

As camadas 1 a 5 seguem a taxonomia do AI Builder Club. As camadas 6 a 9 são uma extensão adotada para este estudo. Avaliação, segurança e rastreabilidade atravessam a arquitetura. MCP oferece uma interface para ferramentas, recursos e contexto. A2A é relevante quando sistemas de agentes precisam compartilhar tarefas e artefatos entre fronteiras de execução. Os protocolos dão interfaces. A política de acesso e a aprovação continuam no ambiente que executa a operação. [Cinco camadas](https://www.aibuilderclub.com/blog) · [MCP](https://modelcontextprotocol.io/specification/latest/architecture) · [A2A](https://github.com/a2aproject/A2A/blob/main/docs/topics/what-is-a2a.md)

| Camada | Responsabilidade | Situação na Fábrica | Maior lacuna |
| --- | --- | --- | --- |
| 1 · Prompt e intenção | Objetivo, recorte, restrições e aceite | Pedido em texto e formulários para relatórios | Contrato de intenção único para Copilot, Codex e painel, com rejeição de requisito ambíguo que afete o resultado |
| 2 · Contexto e conhecimento | Evidências disponíveis ao agente | Inventário PBIR/TMDL, baseline, candidatos de linhagem, regras e medidas | Resolver o vínculo lógico → objeto físico → evidência por versão, com origem e cobertura explícitas |
| 3 · Harness e ferramentas | Ambiente que executa e verifica as ações | Bootstrap, doctor, verify, inicializador local, fontes autorizadas, CI sintético | Testar instalação Windows, falhas de autorização e contratos entre módulos |
| 4 · Loop | Ação, verificação e nova tentativa com saída explícita | Reconsulta diagnóstica e retomada local de casos do manifesto | Classificar falha transitória, divergência e falta de evidência. Limitar tentativas e invalidar apenas casos afetados |
| 5 · Grafo de execução | Dependências e transições entre etapas ou agentes | Sequência de gates e fluxos no painel | Persistir dependências por etapa e comprovar retomada após queda, deduplicação e bloqueio de etapas downstream |
| 6 · Governança e semântica | Identidade, escopo, métricas, autorização de entrega | Fontes permitidas, normalização decimal, validação de somas e controle local de saída | Definir contrato da métrica com unidade, direção, recorte, versão, atualização, política de distribuição e teste negativo por perfil |
| 7 · Evals, observabilidade e FinOps | Verificações, traces, tempos, custo e alertas | Comparações sintéticas, testes de navegador, manifesto, tracing e benchmarks pontuais | Correlacionar intenção, etapa, consulta e artefato e testar regressão sob o mesmo perfil e recorte |
| 8 · Experiência e entrega | Interface e destinos de consumo | React, HTML, AI/BI, quatro layouts e cinco roteiros. A RC local também tem tela de dois recortes | Proveniência em cada visual, diferença entre snapshot e atualização, fidelidade funcional e publicação após aprovação |
| 9 · Interoperabilidade entre agentes | Delegação entre runtimes, times ou organizações | Copilot e Codex exercitaram a mesma fixture. Teams é um canal de entrada | Testar primeiro a troca de um manifesto sanitizado e o ciclo de vida da tarefa. Avaliar A2A quando houver um segundo runtime com necessidade real |

## Propostas por projeto de engenharia

Cada proposta tem um caso de aceite para reproduzir na Fábrica ou oferecer ao projeto de origem. Original e fork compartilham a proposta inicial.

| Projeto | Camadas principais | Proposta de melhoria e evidência de aceite |
| --- | --- | --- |
| Fábrica Agêntica | 1–8 | Versionar o contrato da medida, fazer a retomada por recorte e usar a mesma evidência nos três destinos. Testar uma divergência intencional que bloqueia a aprovação do recorte afetado. [Fábrica](https://github.com/gustocezar/fabrica-agentica-databricks) |
| Copilot Collection | 1, 2, 3, 7 | Adicionar uma tarefa Power BI portátil com dataset sintético, manifesto esperado e testes no VS Code e Codex. Rodar o mesmo caso e comparar artefatos e critérios de aceite. [Copilot Collection](https://github.com/rafaelolsr/copilot-collection) |
| Intentwise | 1, 6 | Acrescentar unidade, recorte, ação autorizada e condição de conclusão verificável ao contrato de intenção. Provar que uma mudança de filtro pede nova confirmação. [Intentwise](https://github.com/rafaelolsr/intentwise) |
| AgentSpec | 1, 3, 7 | Fornecer exemplo com capacidade requerida, ferramenta autorizada, saída estruturada e referência de teste em dois harnesses. [AgentSpec](https://github.com/luanmorenommaciel/agentspec) |
| Brief Spec | 1, 3, 7 | Adicionar um exemplo de entrega de BI com evidência por destino e lacunas por critério. O handoff deve mostrar explicitamente evidência ausente. [Brief Spec](https://github.com/luanmorenommaciel/brief-spec) |
| Task Spec | 1, 3, 7 | Definir um contrato para plano, estado, saída e critérios executáveis, com fixture que prova equivalência Copilot/Codex. [Task Spec](https://github.com/malungodigital/task-spec) · [Fork](https://github.com/gustocezar/task-spec) |
| Seamwise | 1, 5, 6 | Descrever a fronteira entre inventário, validação e publicação com os campos obrigatórios de entrada e saída. Introduzir uma falha de contrato e comprovar o bloqueio downstream. [Seamwise](https://github.com/luanmorenommaciel/seamwise) |
| Delivery Graph | 5, 7 | Vincular cada transição a evidência e assinatura de entrada. Demonstrar caminho crítico e retomada com mudança isolada de um recorte. [Delivery Graph](https://github.com/rafaelolsr/delivery-graph) |
| Converge | 3, 4, 5 | Demonstrar checkpoint por etapa, limite de tentativas e deduplicação de ações externas. Interromper depois da consulta e provar retomada sem nova consulta. [Converge](https://github.com/niltontac/converge) · [Fork](https://github.com/gustocezar/converge) |
| GSD Core | 1, 3, 4 | Adicionar um exemplo de política de conclusão com validação determinística e caso de gate pendente. [GSD Core](https://github.com/open-gsd/gsd-core) |
| GSD Pi | 2, 4 | Avaliar perda de contexto após interrupção usando a mesma fixture. A nova sessão recupera decisões, pendências e autorizações do checkpoint. [GSD Pi](https://github.com/open-gsd/gsd-pi) |
| GSD Graph | 2 | Propor arestas com tipo, origem e confiança entre medida, coluna e visual. Testar atualização incremental quando o modelo muda. [GSD Graph](https://github.com/open-gsd/gsd-graph) |
| Graphify | 2, 7 | Publicar um adaptador sintético para referências de PBIR/TMDL e SQL. Marcar vínculos extraídos e inferidos com proveniência consultável. [Graphify](https://github.com/Graphify-Labs/graphify) |
| Whyloom | 2, 6 | Ligar decisão de negócio à versão da medida, teste e artefato. Buscar a justificativa de uma alteração e obter a evidência associada. [Whyloom](https://github.com/rafaelolsr/whyloom) · [Fork](https://github.com/gustocezar/whyloom) |
| Archflow | 2, 8 | Renderizar um diagrama do estado observado da execução e links de evidência. Distinguir topologia planejada de transições efetivamente executadas. [Archflow](https://github.com/rafaelolsr/archflow) |
| AgentDash | 7 | Correlacionar sessão e worktree com um identificador de execução e os estados dos gates. Exibir teste falho e etapa de retomada. [AgentDash](https://github.com/rafaelolsr/agentdash) |
| ECC | 2, 3, 7 | Isolar um perfil mínimo de contexto e ferramentas para BI. Comparar resultado, custo e repetibilidade com a configuração de referência. [ECC](https://github.com/affaan-m/ECC) |
| REA | 2, 7 | Adaptar a ideia de inventário de comportamentos a formatos públicos de relatório. Registrar o que foi observado em filtros e visuais para os casos de fidelidade. [REA](https://github.com/morluto/rea) |
| Scroll World | 8 | Experimentar uma narrativa por blocos sincronizada com as evidências e oferecer navegação acessível sem animação. [Scroll World](https://github.com/oso95/scroll-world) |

## Projetos de dados, BI e operação

| Projeto | Camadas | Proposta comparável no estudo |
| --- | --- | --- |
| Northwind Pay EDP | 2, 6, 7 | Usar um cenário sintético de pagamentos com duas identidades e dois recortes. Adicionar caso de nulo, escala e mudança de unidade. [Northwind Pay EDP](https://github.com/luanmorenommaciel/uc-northwind-pay-edp) |
| databricks_estudo | 2, 7 | Catalogar fixtures publicáveis e especificar os agregados esperados com fonte, recorte, unidade e revisão. [databricks_estudo](https://github.com/gustocezar/databricks_estudo) |
| Power BI Analyzer | 2, 6, 7 | Avaliar integração dos achados de performance, governança e layout. Converter um achado em item de verificação com evidência de aceite. [Power BI Analyzer](https://github.com/databricks-solutions/powerbi-analyzer) |
| Power BI Migration Accelerator | 3, 6 | Acrescentar caso de comparação pré e pós troca de origem mantendo Power BI como destino. Usar simulação da troca, referência e plano de reversão. [Migration Accelerator](https://github.com/databricks-solutions/powerbi-on-databricks-migration-accelerator) |
| DQX | 6, 7 | Definir checagens de domínio, nulidade e unicidade para a view autorizada. Guardar resultado junto da execução do recorte. [DQX](https://github.com/databrickslabs/dqx) |
| UCX | 2, 6 | Usar o inventário de governança como referência e registrar separadamente privilégio do objeto, execução da consulta e identidade de consumo. [UCX](https://github.com/databrickslabs/ucx) |
| Lakebridge | 3, 7 | Reusar a abordagem de verificação de SQL para um caso com conversão auditável. Validar a semântica DAX em uma etapa própria. [Lakebridge](https://github.com/databrickslabs/lakebridge) |
| Genie Code | 3, 4, 8 | Executar a importação como rota de rascunho e comparar com a Fábrica na mesma baseline. Medir extração, geração e resultado separadamente. [Import BI](https://docs.databricks.com/aws/en/dashboards/manage/import-bi) |
| Bruin DAC | 3, 6, 8 | Propor um adaptador declarativo a partir da especificação do dashboard. Validar os tipos e os filtros antes do render e reportar visual sem equivalência. [Bruin DAC](https://github.com/bruin-data/dac) |
| anfra | 3, 6, 8 | Testar resolução por identificador de métrica e rejeição de dimensão ou filtro fora do contrato. [anfra](https://github.com/holistics/anfra) |
| nao | 1, 2, 8 | Comparar a interpretação do pedido em texto com e sem catálogo de métricas e decisões versionadas, usando uma suíte de pedidos ambíguos. [nao](https://github.com/getnao/nao) |
| Evidence | 8 | Gerar os cinco roteiros com valores do mesmo manifesto e referência da consulta no detalhe. Validar saída offline. [Evidence](https://docs.evidence.dev/) |
| Rill | 6, 8 | Comparar um painel de operação ao vivo com a entrega React autenticada, preservando a identidade e medindo tempo e custo no mesmo recorte. [Rill](https://docs.rilldata.com/notes/0.87) |
| Lightdash | 6, 8 | Se o time usa dbt como camada semântica, validar um mapeamento de métrica e testar o mesmo filtro nos dois destinos. [Lightdash](https://docs.lightdash.com/workflow/content-as-code) |
| ECharts | 8 | Usar a mesma especificação de evento no React e no HTML. Conferir seleção, limpeza do filtro e valor final no navegador para os dois recortes. [ECharts](https://github.com/apache/echarts) |
| D3 | 2, 8 | Prototipar navegação visual da medida à tabela de origem. Tornar a evidência acessível por teclado e em lista. [D3](https://github.com/d3/d3) |
| Dash | 8 | Usar callbacks para reproduzir seleção cruzada entre tabela e série temporal. Comparar latência do filtro com React. [Dash](https://dash.plotly.com/basic-callbacks) |
| Panel | 8 | Prototipar uma bancada Python de auditoria com a consulta, a divergência e o visual lado a lado. Conferir recorte após navegação. [Panel](https://panel.holoviz.org/) |
| Reflex | 8 | Prototipar o fluxo de dois recortes em Python e medir a complexidade de manter o estado dos filtros e a autorização de atualização. [Reflex](https://github.com/reflex-dev/reflex) |
| NiceGUI | 3, 8 | Testar um formulário local para importar um plano sintético e executar diagnóstico, com mensagem legível para porta ocupada. [NiceGUI](https://github.com/zauberzeug/nicegui) |
| Superset | 6, 8 | Testar o mesmo painel com duas identidades e confrontar o filtro de acesso e a exportação com o contrato da métrica. [Superset](https://superset.apache.org/docs/security/) |
| Metabase | 6, 8 | Comparar criação self-service e vínculo de filtro com o relatório original. Registrar a identidade efetiva da consulta. [Metabase](https://www.metabase.com/docs/latest/databases/connections/databricks) |
| Langfuse workshop e OTel | 7 | Definir esquema de trace com execução, gate, retry, custo e consulta. Filtrar conteúdo sensível antes de exportar. [Workshop](https://github.com/gustocezar/ws-5-langfuse-observability) · [OTel on Databricks](https://github.com/databricks-solutions/otel-on-databricks) |
| Grafana | 7 | Versionar um painel de latência, erro e tentativas por etapa. Confirmar que uma falha sintética aparece no intervalo certo. [Grafana](https://grafana.com/docs/grafana-cloud/learn-and-build/as-code/) |
| Netdata | 7 | Registrar CPU e memória na máquina durante o teste de instalação e abertura. Correlacionar pelo horário e manter valores de negócio fora da telemetria. [Netdata](https://github.com/netdata/netdata) |
