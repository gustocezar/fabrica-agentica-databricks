# Entregas e gates da Fábrica Agêntica

Escolha a saída no início da tarefa. A mesma revisão pode alimentar mais de um destino. Cada destino tem seu próprio aceite de valores, interação, acesso e operação.

## O que a equipe pode receber

| Entrega | Quando escolher | Como sai e o que falta para usar |
| --- | --- | --- |
| **React interativo** | Operação e análise com filtros e atualização da fonte | A galeria aplica o modelo aos agregados. Atualizar dados no painel exige fonte e consulta autorizadas. A prévia da migração cobre a medida homologada. |
| **HTML offline** | Compartilhar uma captura interativa ou apresentar sem rede | Exporta o agregado verificado com gráficos, filtros e slides. A distribuição da captura precisa ser autorizada. Ela conserva os dados do momento da extração. |
| **Apresentação de resultados** | Comunicar a decisão, defender um indicador ou investigar uma exceção | A galeria tem cinco roteiros HTML com os mesmos dados filtrados. O PowerPoint editável neste repositório apresenta o framework com exemplos sintéticos. |
| **Power BI editável** | Evoluir um relatório e revisar a mudança por código | Gera uma cópia PBIP compatível com TMDL, PBIR, diff e reversão. Valide cartão, DAX, filtros e permissões no destino antes de distribuir. |
| **Databricks AI/BI** | Consumir o dashboard dentro do workspace | A reconstrução exporta um rascunho de dashboard. Homologue o cartão, o SQL, os filtros e os perfis de acesso no workspace alvo. |
| **Genie** | Explorar indicadores governados por perguntas em linguagem natural | Genie Code é uma rota opcional para rascunho. Genie Agent é uma rota de consulta e paridade. A homologação real das quatro rotas continua pendente. |
| **Databricks App / Teams** | Hospedar a interface ou iniciar um pedido pelo chat | A implantação do App depende da configuração e das permissões do ambiente. O bot entrega um link autenticado. O aceite em chat real segue pendente. |
| **Pipeline ou mudança de engenharia** | Construir ou evoluir ingestão, transformação e qualidade | Um time de agentes pode entregar código, testes, documentação e PR a partir de uma tarefa aprovada. O pipeline é uma implementação por projeto e exige validação de esquema, qualidade, reprocessamento e operação antes do deploy. |
| **Kit de aceite** | Auditar, reproduzir ou transferir a entrega | Baseline, inventário, matriz, evidência Markdown, manifesto, diff e reversão conforme o fluxo. Preserve referências de versão, recorte e identidade. |

## Fluxo agêntico da intenção à entrega

```mermaid
flowchart TB
  P["Intenção · pedido, visual ou tarefa"] --> G1{"G1 · escopo e aceite claros?"}
  G1 -->|Rever| P
  G1 -->|Sim| C["Contexto · baseline, métrica, linhagem e skills"]
  C --> G2{"G2 · fonte, identidade e ambiente autorizados?"}
  G2 -->|Ajustar| C
  G2 -->|Sim| H["Harness · ferramentas, limites, plano e checkpoint"]
  H --> X["Execução · agentes, SQL ou PBIP"]
  X --> E["Evals · evidência por recorte e destino"]
  E --> G3{"G3 · resultado e comportamento conferidos?"}
  G3 -->|Divergiu| X
  G3 -->|Sim| G4{"G4 · destino e distribuição aprovados?"}
  G4 -->|Pendente| A["Guardar evidência e resolver a pendência"]
  A --> G4
  G4 -->|Sim| D["Entregar painel, apresentação, código ou kit de aceite"]
  O["Transversal · governança, observabilidade, custo e segurança"] -.-> H
  O -.-> E
  O -.-> G4
```

| Etapa e camadas | Módulo ou skill no melhor momento | Saída que libera o próximo gate |
| --- | --- | --- |
| **1. Intenção e contexto** | Painel, roteiro Copilot CLI ou Codex para descrever decisão, indicador, público e recorte. Na migração, use inventário Power BI antes de propor equivalência. | **G1** aprova o pedido verificável, a unidade e a definição de pronto. Mudanças no pedido exigem nova revisão. |
| **2. Contexto, governança e harness** | Baseline PBIR/TMDL, mapeamento Unity Catalog, bootstrap e doctor. Use instruções SQL/Databricks para fontes permitidas e ferramentas com escopo compatível. | **G2** confirma ambiente, identidade, fonte, limites e plano. Sem permissão ou evidência suficiente, registre a pendência. |
| **3. Loop e grafo de execução** | Use Times e papéis para dependências. Escolha consulta SQL de leitura, edição PBIP em cópia ou execução de tarefas conforme o plano. Skills dão instruções ao agente. O harness executa e verifica. | Registre revisão, consulta ou artefato e ponto de retomada. Preserve o recorte já aprovado quando só o outro divergir. |
| **4. Evals, observabilidade e custo** | Verify, Playwright, matriz de fidelidade, tracing e comparação financeira. Use testes de navegador após gerar React/HTML e validação DAX quando o destino for Power BI. | **G3** exige evidências de valor, filtro, acesso e execução conforme o destino. Classifique divergência, ausência e falha antes de corrigir. |
| **5. Experiência, distribuição e integração** | Galeria, roteiros, exportadores, App e canais. Use skills de entrega depois do aceite. Copilot e Codex podem executar o roteiro. Teams é um canal de entrada em homologação. | **G4** confirma público, destino e permissões. Entregue o artefato com evidência. A publicação depende da aprovação no ambiente alvo. |

Os nomes G1–G4 organizam a apresentação. O código implementa verificações específicas por fluxo e os dez gates do harness sintético. Skills externas e A2A constam como opções de estudo, com adoção condicionada a um caso e aceite próprios. [Harness](harness-power-bi.md) · [Camadas e backlog](backlog-arquitetura-agentica.md)

## Como apresentar ao time

| Público | Onde entra | O que precisa conferir para avançar |
| --- | --- | --- |
| Engenharia de dados | Contexto e execução | Objeto, grão, joins, unidade, qualidade e custo da consulta. Registre o contrato da saída e a forma de reprocessar. |
| Análise de dados | Intenção e validação | Definição do KPI, comparabilidade, filtros e equivalência com a referência. Escolha o visual e o formato de comunicação. |
| Engenharia de IA | Harness, loop e evals | Ferramentas autorizadas, uso de skills, trace, critérios de parada, retomada e comparação de resultados entre agentes. |
| FDE | Escopo, integração e distribuição | Requisitos do ambiente alvo, decisão por destino, identidade, dependências, aceite do usuário e evidência para o handoff. |
