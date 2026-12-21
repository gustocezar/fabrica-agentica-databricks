# Bot de relatórios no Microsoft Teams

Em um chat pessoal, escreva o pedido em português. A Fábrica devolve um cartão com **Abrir dashboard autenticado**. O Databricks faz o login. A galeria recupera o pedido, mostra a revisão e só consulta a fonte quando a pessoa autoriza. O cartão não contém o pedido em texto aberto, totais ou credenciais. O link expira em 30 minutos e não concede acesso a tabelas ou relatórios de outra pessoa.

## Configurar e publicar

1. [Registre um Azure Bot single-tenant e habilite o canal Microsoft Teams](https://learn.microsoft.com/en-us/microsoftteams/platform/teams-sdk/teams/azure-configuration). No app do Teams, associe o ID do bot e habilite o escopo **Personal**. Instale o app no tenant conforme a política da organização.
2. Crie uma chave aleatória de 32 bytes codificada em base64url. Guarde o mesmo valor no cofre que injeta as variáveis do bot e em um [escopo dedicado de secrets do Databricks](https://docs.databricks.com/aws/en/dev-tools/databricks-apps/secrets).
3. Na configuração do ambiente da Fábrica, mantenha `fontesRelatorio` e `warehouseId` e indique a referência do secret, por exemplo `"teamsHandoff": {"escopo": "fabrica-teams", "chave": "handoff"}`. O setup liga o secret como recurso de leitura. O usuário que abre o cartão precisa de acesso ao App, ao warehouse e à fonte do Unity Catalog.
4. Execute o bot a partir do checkout em um serviço Node com HTTPS público. No Azure Bot, aponte o **Messaging endpoint** para `https://<host-do-bot>/api/messages`. O SDK oficial autentica as requisições. O bot restringe o atendimento ao tenant configurado e aos chats pessoais.

| Variável | Valor |
|---|---|
| `CLIENT_ID` | ID do aplicativo Entra do bot |
| `TENANT_ID` | ID do tenant da organização |
| `CLIENT_SECRET` | Segredo do registro, entregue pelo cofre do serviço |
| `FABRICA_TEAMS_DASHBOARD_URL` | URL raiz HTTPS do Databricks App, sob `databricksapps.com` |
| `FABRICA_TEAMS_HANDOFF_KEY` | Chave base64url compartilhada com o destino |
| `PORT` | Porta do serviço do bot, com padrão 3978 |

```sh
npm ci --prefix integrations/teams
npm start --prefix integrations/teams
```

O SDK valida o canal de entrada. O bot não usa credenciais do warehouse. A autorização Databricks acontece no destino, com a identidade da pessoa. Guarde um secret diferente para cada ambiente.
