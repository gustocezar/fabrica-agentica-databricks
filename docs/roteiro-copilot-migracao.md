# Roteiro do Copilot CLI para migrar e atualizar relatórios Power BI

Use este roteiro na raiz do clone da Fábrica. Rode a homologação corporativa somente no ambiente de trabalho autorizado. O Git e o CI públicos recebem código genérico, documentação e fixtures sintéticas. Relatórios, definições, nomes internos, credenciais, consultas, extratos e evidências corporativas ficam locais, em pasta autorizada fora de qualquer checkout.

## 1. Conferir a base e o ambiente

```sh
git remote -v
git rev-parse --show-toplevel
git status --short
git rev-parse HEAD
npm run bootstrap
npm run doctor
npm run verify
```

Compare a raiz e o remoto com o clone esperado antes de escrever. Use um checkout separado se houver mudanças locais. Registre o commit testado. O `verify` deve aprovar os dez gates sintéticos. Se falhar, registre o primeiro gate que falhou, corrija-o e repita. Use apenas os exemplos rastreados no repositório. A suíte preserva as verificações externas como pendentes.

- Na primeira instalação, o Chromium pode levar vários minutos para baixar. Aguarde o processo do bootstrap sair antes de rodar o doctor. Se o download falhar, confira o acesso ao CDN do Playwright e repita o bootstrap depois de resolver o bloqueio.
- Se a porta padrão estiver ocupada, use outra porta autorizada em `FABRICA_PORT` antes de repetir o doctor e iniciar o painel. No ambiente de terminal, confirme também a presença de tmux. Sem ele, os testes locais que dependem de tmux ficam pulados, mesmo quando os gates sintéticos passam.
- No manifesto recém-gerado em `.fabrica/evidencias/verify-*/manifesto.json`, confira `revisao`, `fixture: "power-bi-pagamentos"` e os estados dos dez gates. Em `gates.homologacaoLocal.resultado.doisRecortes`, verifique que houve reinício e que a retomada marcou `reutilizado: true` só no primeiro recorte. O arquivo local `homologacao-dois-recortes.json` registra os valores homologados.

No Windows, abra `Iniciar-Fabrica.cmd` ou rode `npm run iniciar`. No macOS, abra `Iniciar-Fabrica.command`. Em **Times → Importar Power BI → Testar com pagamentos**, valide janeiro e fevereiro. O esperado é **R$ 20,00** e **R$ 25,05**. Informe **R$ 25,04** como referência de fevereiro para testar a divergência. Corrija a referência, confirme novamente e retome. Janeiro deve conservar sua evidência. [Instalação e CI](harness-power-bi.md#bootstrap-local-copilot-e-ci)

### Testar gráficos e filtros no React e no HTML offline

1. Rode `npm run verify` com a fixture de pagamentos. No gate `homologacaoLocal`, o Chromium abre a galeria React com respostas simuladas e repete o fluxo no HTML exportado. Ele exercita os gráficos, o filtro cruzado, a troca de período e os layouts da galeria. No manifesto da execução, confira `gates.homologacaoLocal.resultado.galeria.filtroCruzado` e `offline`, ambos com valor `true`.
2. Para acompanhar o teste ou investigar uma falha, use [o cenário da galeria no harness](../scripts/verify-catalog-gallery.mjs). Em **Operacional**, selecione **Valor pago** na métrica, alterne entre **Colunas**, **Barras horizontais**, **Pontos** e **Linhas com área**. Volte a **Colunas** e clique na barra do grupo **A**. O seletor **Grupo**, os indicadores e a tabela devem refletir o filtro. O mesmo filtro pode ser aplicado pelo seletor, sem clicar no gráfico.
3. Com **A** selecionado, o recorte base deve mostrar **R$ 12,00** e o comparado **R$ 15,00**, com variação de **25%**. Em **Reconciliação → Período exibido**, selecione apenas o período comparado e confira que a tabela não mostra o valor base. Use **Limpar filtros** para recuperar todos os grupos e períodos.
4. Abra `galeria-pagamentos.html` na mesma pasta do manifesto, em um navegador com a rede desativada. Repita os passos 2 e 3 e confira os mesmos resultados. Em uma tela estreita, os controles devem permanecer utilizáveis. Para testar o zoom numa captura sintética maior, use mais de oito grupos e confirme que o controle permite chegar aos grupos fora da janela inicial.

Os valores de R$ 12,00 e R$ 15,00 pertencem ao grupo A da galeria. A homologação dos dois recortes no exemplo de importação compara os totais de R$ 20,00 e R$ 25,05. Guarde a saída dos testes localmente e mantenha o Power BI fora da execução.

## 2. Instalar só o que a entrada exige

| Uso | Dependência e condição |
| --- | --- |
| Painel e suíte sintética | Git, Node.js 24 LTS com npm e Python 3.10+ com SQLite. O bootstrap instala as dependências Node e Chromium. O CI Linux instala também tmux para a suíte de terminal. |
| Ler metadados de PBIX binário compatível | `pbixray` no Python usado pelo painel, com `FABRICA_POWERBI_PBIXRAY=1`. Se falhar, registre a incompatibilidade e tente PBIP/PBIT autorizado. |
| Converter TMSL em TMDL e preparar uma cópia PBIP | SDK .NET 10 e conversor TOM do repositório. Para extrair TMDL de PBIX binário compatível, a rota opcional usa pbi-tools Desktop no Windows autorizado. [Instalação do conversor](homologacao-power-bi.md#extrair-definições-a-partir-de-um-pbix-ou-pbit) |
| Ler um link do Power BI/Fabric | `msal` no Python e aplicativo Entra aprovado, ou token fornecido pelo ambiente autorizado. Use arquivo se a política do tenant impedir o acesso às definições. |
| Consultar Databricks | Perfil OAuth autorizado, identidade efetiva, SQL Warehouse e fonte permitida. Use Databricks CLI para configurar o perfil quando essa for a rota aprovada. |
| Testar em ambiente reproduzível | Docker é opcional para as fixtures sintéticas. A configuração Azure Pipelines existe e precisa de execução no projeto Azure DevOps se esse canal for adotado. [Docker e Azure DevOps](harness-power-bi.md#ambiente-isolado-com-docker) |

Use o ambiente Python indicado em `FABRICA_POWERBI_PYTHON` quando instalar adaptadores. Confirme o perfil ativo e as permissões antes de consultar. Obtenha segredos apenas pelo mecanismo aprovado do ambiente.

## 3. Entregar um relatório de cada vez

| Etapa | Ação e evidência de saída |
| --- | --- |
| 1. Fixar a fonte | Confirme com o responsável qual artefato e versão são autoritativos. Registre hash, tipo, origem e versão. Crie cópia de trabalho e mantenha o original intacto. Se houver duas versões candidatas, aguarde a escolha antes de reaproveitar evidências. |
| 2. Inventariar | Extraia definições em modo headless. Baixe a baseline e liste todas as páginas, visuais, medidas, partições, relações ativas e inativas, filtros, bookmarks e papéis. Registre objetos ausentes ou de cobertura parcial. |
| 3. Validar semântica e linhagem | Para cada visual, vincule indicador, grão, relacionamentos e origem. Confirme objetos no Unity Catalog sob a identidade efetiva. Quando houver DAX/M complexo, preserve a definição, isole o caso em uma fixture sintética e marque pendente enquanto o resultado não puder ser provado. |
| 4. Planejar e executar | Comece com um visual, dois recortes e uma consulta de leitura por caso. Registre ID da consulta, status, latência, recorte, unidade, papel e atualização. Distinga planejado, executado, truncado e falho. Só reutilize uma execução quando a versão e o contexto coincidirem. |
| 5. Homologar | Compare com uma referência independente do Power BI, obtida por rota autorizada. Capture o mesmo visual, filtros, datas, grão, unidade, papel e atualização. Use o plano v2 para ligar hash da baseline, página e visual a cada observação. Em divergência, registre causa comprovada ou hipótese, corrija uma variável por vez e retome o caso. |
| 6. Conferir os destinos | Teste HTML offline e React com valores, estados vazios e interações. Confira também os destinos incluídos na entrega, como AI/BI no workspace autorizado. Para mudanças PBIP, revise diff, regressão e reversão da cópia. Valide o perfil restrito junto do autorizado. |
| 7. Entregar | Guarde a baseline, o plano, a matriz, o diff e os artefatos em pasta privada. Registre o que foi fechado, o que está pendente e por quê. Um visual só recebe aceite depois da evidência numérica, visual e de acesso aplicável. |

Para o plano v2, copie `baseline` do ID exportado, calcule `baselineSha256` sobre os bytes do **JSON de baseline** e copie `pagina` e `visual` da chave no inventário. O SHA-256 da entrada no campo `proveniencia` tem outra finalidade. No Windows, use `Get-FileHash -Algorithm SHA256` e passe o hash em minúsculas.

```sh
npm run homologar -- PLANO.json PASTA_LOCAL --baseline baseline-power-bi.json
npm run homologar -- PLANO.json PASTA_LOCAL EVIDENCIAS.json --baseline baseline-power-bi.json
npm run build
npm run exportar-galeria -- MANIFESTO.json PASTA_LOCAL "Nome da medida" "Recorte base" "Recorte comparado"
```

Use caminhos privados nos comandos. O comando `homologar` compara observações coletadas, sem executar consultas. O exportador da galeria entrega uma medida homologada em dois recortes. A entrega de um relatório completo exige a matriz de todos os visuais e interações aplicáveis. [Contrato do plano e da evidência](harness-power-bi.md#vincular-a-evidência-a-um-visual) · [Matriz de fidelidade](matriz-fidelidade-power-bi.md)

## 4. Pendências para considerar a versão madura

| Prioridade | Pacote | Critério para fechar |
| --- | --- | --- |
| P0 | Preflight e execução retomável | Conferir identidade e fontes antes de consultar. Executar lote com timeout, IDs e checkpoint por caso. Cobrir Windows, SQL longo em UTF-8, paginação e truncamento explícito. A retomada de dois recortes já existe. |
| P0 | Homologação por visual em ambiente autorizado | Capturar referência independente, validar os cartões/DAX e a reversão no Power BI de teste quando aplicável, AI/BI e permissões no destino. Registrar falhas e ausências separadamente. |
| P1 | Semântica de migração | Ampliar a cobertura além de soma simples com fixtures para contexto DAX, Top N, tabelas virtuais, relações inativas ou muitos-para-muitos e operações M. Traduzir somente os padrões comprovados. |
| P1 | Fidelidade HTML/React | Testar filtros simultâneos, parâmetros de campo, bookmarks, hierarquias, subtotais, tooltips e navegação por visual. Documentar as adaptações em uma matriz, incluindo a diferença entre versão fiel e redesenho aprovado. |
| P1 | Pacote e desempenho | Provar instalação limpa nas plataformas usadas, build React reproduzível e exportação HTML offline. Medir consulta e abertura com recorte, método e cache equivalentes. Registrar a execução Azure DevOps quando exigida. |
| P1 | Genie e entrega por canal | Registrar paridade real com Genie quando fizer parte da entrega. O teste em chat real no Teams continua condicionando os PRs #53, #54 e #55, nessa ordem, e a publicação da v1. |

## Prompt para colar no Copilot CLI

> Leia este roteiro, o README, a spec, o playbook e a matriz de fidelidade. Confirme a raiz Git, o remoto, o commit e os pré-requisitos. Rode primeiro o verify com pagamentos sintéticos e confira a troca de gráficos, o filtro por grupo e por período no React e no HTML offline. Para cada relatório, fixe o artefato autoritativo e execute as etapas em ordem. Valide um visual em dois recortes antes de ampliar o lote. Use apenas leitura autorizada e trabalhe em cópias. Se faltar acesso, referência do Power BI ou um mapeamento comprovável, registre o bloqueio exato e prossiga com os casos independentes. Para defeitos do framework, reproduza com fixture sintética, corrija, teste e revise o diff. Revalide os critérios afetados e entregue uma lista por visual com estado, evidência, divergência e próxima ação. Preserve os originais. Mantenha tudo do trabalho fora do Git e dos serviços públicos. Não publique no Power BI nem faça deploy.
