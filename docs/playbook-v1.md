# Playbook de homologação e release da v1

## Apresentar o piloto ao time

1. Abra a [central de apresentações](apresentacoes.html) no navegador e escolha **Visão executiva**. Para apresentar em um único arquivo offline, baixe o [PowerPoint unificado editável](fabrica-agentica-apresentacoes.pptx). Escolha uma trilha no primeiro slide e use **Voltar ao índice** para trocar de visão.
2. Percorra o pedido em texto, o mapa dos módulos e a homologação de dois meses com pagamentos fictícios. Destaque o objetivo e o ganho esperado de cada etapa. Mostre a divergência de fevereiro e a retomada do recorte. Registre tempo até a entrega, reconsultas e divergências para avaliar o ganho do piloto.
3. Volte ao **Índice de apresentações** e abra **Arquitetura e demonstração** para reproduzir os comandos e conferir as evidências. Registre separadamente os aceites que exigem acesso a um ambiente autorizado.

## Conferir a galeria

1. Abra a galeria implantada para o seu teste e autentique-se com a identidade autorizada no workspace.
2. Abra **Tabelas autorizadas · Unity Catalog** e use o pedido abaixo. No painel completo local, entre por **Times → Relatório HTML de dados**.
3. Use **Interpretar pedido**. Confira a fonte `exemplo.piloto.pagamentos`, a dimensão e os dois períodos. Clique em **Autorizar e conferir**.
4. Confira os valores da [spec](spec-v1.md#dados-de-referência) e registre o identificador da consulta. Alterne entre **Visão executiva**, **Operacional** e **Apresentação**. Confira a sugestão de modelo e teste a troca de métricas e gráficos.
5. Abra **Fechamento financeiro** com os dois períodos. Confira se a soma das contribuições é igual à diferença dos subtotais comparáveis. Clique em uma barra ou no grupo da tabela e verifique os subtotais filtrados. Um grupo ausente em um dos períodos fica fora da comparação, inclusive quando a ausência vem da regra de volume mínimo.
6. Baixe o HTML, abra com a rede desligada e confira se ele abre no modelo escolhido. Repita os filtros e a navegação dos slides. O arquivo contém a captura de agregados da revisão verificada. Para mudar o intervalo consultado, volte ao painel e atualize os dados.

**Operação de sinistros** aparece como opção indisponível até que exista uma fonte autorizada com etapa e idade dos sinistros. A recomendação usa palavras do pedido e a disponibilidade dos recortes. Escolher um modelo reaproveita a mesma consulta e as mesmas permissões.

Na galeria local do PR #58, use também **Baixar evidência da entrega**. O Markdown registra a revisão, a fonte, os recortes, a autorização e a verificação. O HTML e a evidência carregam as mesmas impressões digitais da intenção e do resultado. Guarde os dois no ambiente autorizado.

> Mostre a quantidade e a soma de valor pago de movimentos financeiros por tipo de movimento, de 2026-01-01 a 2026-01-31, comparando com 2026-02-01 a 2026-02-28.

Se a fonte aparecer indisponível, confira a autorização do Databricks App, o warehouse e as permissões da identidade no Unity Catalog. Se o app estiver parado, inicie pela tela de Apps do workspace e espere o estado **Running**. Para o modo local, use o [guia de configuração](piloto-databricks.md#relatórios-a-partir-de-tabelas-do-unity-catalog).

## Concluir uma tarefa de time

O papel responsável salva o Markdown na pasta `reports` da execução e usa `fabrica done ID --report caminho.md`. O relatório deve registrar o que foi feito, como conferir, os resultados observados e as pendências. A conclusão libera as tarefas dependentes. Use a rodada de desafio e a síntese para revisar o conteúdo e os critérios de aceite.

Para ligar uma tarefa ao aceite da galeria local, abra **Aceite de pagamentos sintéticos** no plano da tarefa e registre o pedido exato. Depois de autorizar e conferir a execução na galeria, gere o HTML e baixe a evidência Markdown. Use o ID impresso no Markdown em `fabrica done ID --report caminho.md --delivery ID_DO_RELATORIO`. A Fábrica confere o pedido, a revisão vigente, o resultado e a geração dos dois artefatos antes de liberar dependências. O modo apresentação faz parte do HTML offline. Esse gate é opcional no plano e cobre apenas a fonte sintética.

### Evidência do ensaio com agente real

O Codex CLI executou o piloto de pagamentos em um terminal da Fábrica, com banco local isolado e um plano sintético preparado para o ensaio. A API recusou a conclusão antes da consulta verificada e novamente após o HTML, enquanto faltava a evidência Markdown. Nos dois casos, a tarefa dependente permaneceu pendente. Com a consulta verificada e ambos os artefatos gerados, o agente concluiu a tarefa e o servidor registrou o vínculo com a revisão entregue.

No Chromium sem rede, o dashboard exibiu os cinco lotes. O filtro isolou o lote de total correto com pagamentos divergentes, e o gráfico abriu no segundo slide. As referências de intenção e resultado coincidiram no HTML, no Markdown e no registro de aceite. O ensaio cobriu o Codex CLI e o painel local. As evidências e os artefatos ficaram fora do Git.

### Comparação com o Copilot Chat no VS Code

O Copilot Chat em modo Agente executou o mesmo roteiro sintético do Codex CLI em outra instância local da Fábrica. O VS Code solicitou autorizações pontuais para os comandos de terminal. No ensaio, o papel da tarefa usou um terminal local isolado e o agente operou pela API da Fábrica.

| Verificação | Codex CLI | Copilot Chat no VS Code |
| --- | --- | --- |
| Conclusão antes da verificação do pedido | Bloqueada. Dependência pendente. | Bloqueada. Dependência pendente. |
| Conclusão com HTML e sem documentação | Bloqueada. Dependência pendente. | Bloqueada. Dependência pendente. |
| Dashboard offline e apresentação | Cinco lotes, filtro do lote divergente e gráfico no segundo slide. | Cinco lotes, filtro do lote divergente e gráfico no segundo slide. |
| Entrega concluída | HTML, Markdown e aceite apontam para a mesma revisão da execução. | HTML, Markdown e aceite apontam para a mesma revisão da execução. |

As oito ações registradas e a impressão digital do resultado coincidiram. Cada execução teve seu próprio ID de relatório e sua própria impressão digital de intenção. O primeiro ensaio no VS Code foi interrompido quando o terminal temporário do papel expirou. O reteste fez o fluxo completo em uma instância nova. Artefatos e registros brutos ficaram fora do Git.

## Homologar Power BI no painel local

Consulte a [revisão do harness do piloto](harness-power-bi.md) para ver os formatos de entrega, os gates propostos e o roteiro de execução com Copilot no VS Code.

Use a branch do [PR #58](https://github.com/gustocezar/fabrica-agentica-databricks/pull/58). Rode `npm run bootstrap`, `npm run doctor`, `npm run verify` e `npm start`, e abra **Times → Importar Power BI**. O [roteiro do piloto](homologacao-power-bi.md#validar-uma-medida-no-unity-catalog-pelo-painel) detalha a configuração do warehouse, da identidade e das fontes autorizadas.

1. Clique em **Testar com pagamentos** para conferir a prévia React e os downloads. Em seguida, importe um PBIX, PBIT, TMDL, ZIP de TMDL ou link autenticado de um relatório autorizado. Use PBIX, PBIT ou link quando precisar da definição visual. Quando tiver várias versões, escolha **Pasta de relatórios**, abra o assessment do arquivo escolhido e compare com a baseline de referência. Baixe a baseline para validar novamente em outro momento. [Roteiro da baseline](homologacao-power-bi.md#criar-a-baseline-e-acompanhar-a-migração)
2. Em **Validar no Unity Catalog**, selecione uma medida `SUM` e confira a coluna autorizada. O painel consulta a fonte inteira. Se o original tiver filtros, selecione uma view autorizada com o mesmo recorte. Use a mesma unidade ao informar o valor de referência, como centavos ou reais.
3. Revise **Melhorias propostas** e capture a referência no **Benchmark de execução e abertura dos indicadores**. Clique em **Validar no warehouse**. Confira a evidência do catálogo, o histórico de linhagem, o identificador da consulta e a identidade usada. Para uma conferência sintética, use a fixture do painel ou vincule o modelo de pagamentos a uma view fictícia autorizada.
4. Registre na matriz o valor visto no rascunho AI/BI, na prévia React e no HTML aberto offline, se a exportação estiver autorizada. A evidência de SQL do AI/BI fica registrada como tal até a conferência na interface.
5. Repita com perfis autorizado e restrito. Registre em cada destino o resultado esperado e o observado. No AI/BI, verifique também a identidade usada para acessar os dados. Preserve relatório e JSON de evidência no ambiente corporativo.

Se o catálogo não mostrar a coluna, confira a configuração da fonte e a visibilidade da identidade. Se o histórico não estiver acessível ou vier vazio, registre a pendência de linhagem. Se a medida divergir, revise o diagnóstico da reconsulta e confira unidade, filtros, nulos e contexto de cálculo. Corrija a fonte ou o recorte e repita a validação, preservando as duas evidências. [Spec do piloto](spec-v1.md#piloto-de-importação-power-bi) · [Matriz de fidelidade](matriz-fidelidade-power-bi.md#matriz-por-medida-no-painel)

Em **Homologar dois recortes**, use **Baixar aceite da homologação** após os dois passarem. Se o Power BI mostrar um valor em branco, marque essa opção no recorte. Zero deve ser digitado como valor. Para as quatro rotas do piloto sintético, siga o [roteiro Power BI, Databricks SQL e Genie](matriz-fidelidade-power-bi.md#paridade-entre-power-bi-databricks-sql-genie-code-e-genie-agent).

## Alterar e homologar um PBIP

1. Use um PBIP completo de homologação ou gere a cópia com **Extrair e preparar PBIP** a partir de um PBIX/PBIT compatível. Descreva a nova medida no JSON. Para adicionar um cartão, inclua também a página, o identificador e uma posição livre. Gere a cópia e revise os diffs. [Comando e especificação](matriz-fidelidade-power-bi.md#alterar-um-pbip-completo-em-uma-cópia-local)
2. Execute `npm run verify` com a fixture sintética. Confira a edição e a reversão do projeto, os valores em React e HTML offline e o manifesto da execução.
3. No workspace Power BI autorizado, carregue e atualize a versão original, a alterada e a revertida. Execute `verify:powerbi-dax` na fase correspondente e confira o cartão visualmente nos dois recortes. Guarde os resultados fora do Git. [Critérios e estado do teste no motor DAX](matriz-fidelidade-power-bi.md#conferir-os-dois-recortes-no-motor-dax)

4. Para validar a paridade com Genie, execute `npm run verify:genie` no ambiente autorizado depois de preparar o modelo Power BI, o warehouse, o Genie Agent e a captura do rascunho do Genie Code. Arquive a matriz e os recibos em pasta privada fora do Git. [Configuração e formato da captura](matriz-fidelidade-power-bi.md#paridade-entre-power-bi-databricks-sql-genie-code-e-genie-agent)

## Validar em um chat privado do Teams

1. Conecte o Teams Developer CLI com a conta Microsoft 365 do tenant de desenvolvimento. Confirme a conta ativa e a permissão para instalar apps personalizados.
2. Registre e instale o bot de teste para uso pessoal no tenant. Siga o [manual da branch do PR #55](https://github.com/gustocezar/fabrica-agentica-databricks/blob/codex/bot-teams-relatorios/integrations/teams/README.md). Configure o destino HTTPS da galeria e use o secret do ambiente pelo mecanismo de segredos. Mantenha credenciais fora do Git, do chat e das evidências.
3. Abra um chat privado com o bot e envie o mesmo pedido acima. Confirme o cartão **Abrir dashboard autenticado**.
4. Abra o botão do cartão, autentique-se, confirme se o pedido foi preenchido e autorize a consulta. Compare os resultados com a spec e exporte o HTML.
5. Registre data, ambiente, revisão, saída da consulta, referência do chat e resultado da exportação. Guarde o registro e as evidências em uma pasta privada fora do Git.

Se o CLI mostrar `Not logged in` ou `TDP: not connected`, confirme a conta do tenant no terminal e a política de instalação antes de repetir. Se o cartão abrir um link expirado, peça outro no chat. Se a consulta falhar, confira a autorização e a fonte antes de classificar o teste.

## Fechar a v1

- [ ] Validar a mensagem real, o cartão, a autenticação, a consulta e o HTML.
- [ ] Registrar como reproduzir o deploy da galeria isolada, com referência do código e configuração do workspace. A instalação completa exige um Claude compatível com o Unity AI Gateway.
- [ ] Integrar o PR #53. Atualizar a base do #54 para `main`, aguardar o CI e integrá-lo. Repetir com o #55.
- [ ] Atualizar a `main` local por fast-forward, conferir o CI da `main` remota e validar o endpoint da galeria.
- [ ] Revisar README, links e notas de versão. Publicar a release `v1.0.0` apontando para o commit validado.

O teste em chat real é a condição para integrar os PRs #53, #54 e #55 e publicar a release.
