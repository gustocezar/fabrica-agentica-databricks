# Playbook de homologação e release da v1

## Homologar o fluxo principal pelo navegador

1. Em uma janela privativa, abra [Entrar com Databricks](https://fabrica-galeria-7474652013054006.aws.databricksapps.com/#teams) e confira o redirecionamento para o login oficial. Entre com sua conta autorizada no `dtd-workspace`.
2. Confirme que voltou à galeria. Selecione **Tabelas autorizadas · Unity Catalog** e use o pedido abaixo. O acesso direto pelo navegador dispensa o Teams CLI.
3. Use **Interpretar pedido**. Confira a fonte `workspace.fabrica_piloto.fact_movimento_financeiro`, a dimensão e os dois períodos. Clique em **Autorizar e conferir**.
4. Confira os valores da [spec](spec-v1.md#dados-de-referência) e registre o identificador da consulta. Alterne entre **Visão executiva**, **Análise por grupo** e **Apresentação**, e teste a troca de métricas e gráficos.
5. Baixe o HTML, abra com a rede desligada e confira a captura, os filtros e a navegação dos slides.

> Mostre a quantidade e a soma de valor pago de movimentos financeiros por tipo de movimento, de 2026-10-01 a 2026-10-31, comparando com 2026-11-01 a 2026-11-30.

Se a fonte aparecer indisponível, confira a autorização do Databricks App, o warehouse e as permissões da identidade no Unity Catalog. Se o app estiver parado, inicie pela tela de Apps do workspace e espere o estado **Running**. Para o modo local, use o [guia de configuração](piloto-databricks.md#relatórios-a-partir-de-tabelas-do-unity-catalog).

## Validar em um chat privado do Teams

1. Conecte o Teams Developer CLI com a conta Microsoft 365 do tenant de desenvolvimento. Confirme a conta ativa e a permissão para instalar apps personalizados.
2. Registre e instale o bot de teste para uso pessoal no tenant. Siga o [manual da branch do PR #55](https://github.com/gustocezar/fabrica-agentica-databricks/blob/codex/bot-teams-relatorios/integrations/teams/README.md). Configure o destino HTTPS da galeria e use o secret do ambiente pelo mecanismo de segredos. Mantenha credenciais fora do Git, do chat e das evidências.
3. Abra um chat privado com o bot e envie o mesmo pedido acima. Confirme o cartão **Abrir dashboard autenticado**.
4. Abra o botão do cartão. Complete o mesmo login pelo navegador caso o Databricks solicite. Confirme que o pedido foi preenchido, autorize a consulta, compare o resultado com a spec e exporte o HTML.
5. Registre data, ambiente, revisão, saída da consulta, referência do chat e resultado da exportação. Guarde no repositório somente a referência das evidências necessárias.

Se o CLI mostrar `Not logged in` ou `TDP: not connected`, confirme a conta do tenant no terminal e a política de instalação antes de repetir. Se o cartão abrir um link expirado, peça outro no chat. Se a consulta falhar, confira a autorização e a fonte antes de classificar o teste.

## Fechar a v1

- [ ] Validar a mensagem real, o cartão, a autenticação, a consulta e o HTML.
- [ ] Registrar como reproduzir o deploy da galeria isolada, com referência do código e configuração do workspace. A instalação completa exige um Claude compatível com o Unity AI Gateway.
- [ ] Integrar o PR #53. Atualizar a base do #54 para `main`, aguardar o CI e integrá-lo. Repetir com o #55.
- [ ] Atualizar a `main` local por fast-forward, conferir o CI da `main` remota e validar o endpoint da galeria.
- [ ] Revisar README, links e notas de versão. Publicar a release `v1.0.0` apontando para o commit validado.

O teste em chat real é a condição para integrar os PRs #53, #54 e #55 e publicar a release.
