# Piloto da Fábrica no Databricks

**Decisão proposta em 13/12/2026.** O [MVP](arquitetura-mvp.md) começa localmente. Para uma experiência pessoal e não comercial, avaliar primeiro o workspace Free Edition existente e separar os recursos da Fábrica dentro dele. Uma conta nova não é pré-requisito. A viabilidade do app completo depende dos serviços e permissões disponíveis no workspace escolhido.

## O que validar em cada ambiente

| Etapa | Recurso mínimo | Resultado esperado |
|---|---|---|
| Reconciliação local | Python 3 e SQLite em memória | Reproduzir os cinco lotes do [exemplo](exemplos/pagamentos.sql) sem credenciais. |
| Comparação pelo painel local | Um SQL warehouse existente e um token OAuth de usuário | Comparar a conferência local com a mesma consulta sintética no Databricks, sem criar tabelas. |
| Piloto do aplicativo completo | Apps, modelos compatíveis, autorizações, Lakebase, Unity Catalog, Volume, warehouse e recursos do instalador | Validar isolamento, persistência e retomada com dados fictícios. Requer checagens próprias antes da implantação. |
| Uso corporativo ou comercial | Ambiente autorizado pela organização para essa finalidade | Validar identidade, governança, recuperação, custo e isolamento por pessoa e projeto. |

Segundo os [limites da Free Edition na AWS](https://docs.databricks.com/aws/en/getting-started/free-edition-limitations), a conta tem um workspace, um metastore, um SQL warehouse de tamanho 2X-Small, um projeto Lakebase e até três Apps. Os Apps param automaticamente após até 24 horas de execução. Há cotas de uso, restrições de rede, modelos indisponíveis e limite de cinco tarefas de Jobs simultâneas. A edição é destinada a uso não comercial. Para avaliação empresarial, consultar a [comparação de modalidades](https://docs.databricks.com/aws/en/getting-started/free-trial-vs-free-edition).

## Comparar o resultado do piloto pelo painel local

O piloto usa um warehouse AWS já disponível e os cinco lotes do [exemplo SQL](exemplos/pagamentos.sql). A execução pode iniciar o warehouse e consumir cota. O destino é exibido em **Times → Planos de conferência de pagamentos** antes do envio. A conexão usa a [API de execução de SQL](https://docs.databricks.com/api/statement-execution/v1/execute-statement).

Na máquina local, autentique o perfil com a CLI. Use apenas a origem HTTPS do workspace, sem os parâmetros do link de cadastro. O escopo `sql:read:restricted-query` permite listar os warehouses e executar consultas de leitura. Copie o identificador do warehouse que deve receber o teste. [Escopos OAuth](https://docs.databricks.com/aws/en/dev-tools/auth/scope-modifiers)

```sh
databricks auth login --host "https://dbc-EXEMPLO.cloud.databricks.com" --profile fabrica-piloto --scopes sql:read:restricted-query
databricks warehouses list --profile fabrica-piloto
```

Na raiz do repositório, substitua os valores de exemplo e inicie a Fábrica. O token é passado somente ao processo local. Evite executar com rastreamento de comandos habilitado. Quando a credencial expirar, inicie o processo novamente com um token renovado.

```sh
FABRICA_PILOTO_SQL_HOST="https://dbc-EXEMPLO.cloud.databricks.com" \
FABRICA_PILOTO_SQL_WAREHOUSE="ID_DO_WAREHOUSE" \
FABRICA_PILOTO_SQL_TOKEN="$(
  databricks auth token --profile fabrica-piloto --output json |
    python3 -c 'import json, sys; print(json.load(sys.stdin)["access_token"])'
)" npm start
```

1. Abra **Times → Planos de conferência de pagamentos** e conclua a conferência local de uma das cinco amostras comparáveis.
2. Confira o destino e clique em **Comparar no Databricks SQL**. O servidor envia a consulta fixa com o identificador da amostra. O objetivo e o histórico do pedido ficam na Fábrica.
3. Se a consulta estiver pendente, use **Consultar comparação**. O painel recupera o estado pelo mesmo identificador, inclusive após reiniciar. [Consulta de estado e resultado](https://docs.databricks.com/api/statement-execution/v1/get-statement-result)
4. Confira o resultado SQL junto ao do lote local. Um lote bloqueado pode ter a mesma conclusão nos dois ambientes. Se o envio ficar sem confirmação, verifique o histórico do warehouse antes de criar outra versão.

A consulta é de leitura e compara chave, quantidade de ocorrências, valores, motivo e decisão do lote. O SQLite guarda a associação entre a revisão, a tentativa e o identificador da consulta. Respostas truncadas ou fora do formato aparecem como indisponíveis. A comparação recebe autorização própria no painel e fica disponível apenas na Fábrica local, com as três variáveis configuradas. A implantação do Databricks App continua sendo uma etapa separada.

## Conferência antes de qualquer implantação

1. **Confirmar o destino.** Usar um perfil que aponte para o workspace escolhido. Conferir o usuário e o ambiente antes de consultar recursos. Manter nomes pessoais, perfis, URLs com parâmetros de login e credenciais fora do Git.
2. **Conferir o modelo.** A etapa `Setup.verificar` do [instalador](../setup/fabrica_setup.py) procura em `system.ai` pelo menos um Claude com `anthropic/v1/messages` e lista os serviços MCP. Se essa consulta falhar ou o modelo não existir, interromper o caminho de instalação padrão. A listagem, por si só, não testa a execução do modelo.
3. **Conferir Apps e permissões.** O instalador pede um app independente, por padrão MEDIUM, com uma instância. Confirmar se o tamanho, os recursos e os escopos estão disponíveis. Separar a [identidade do app da identidade do usuário](https://docs.databricks.com/aws/en/dev-tools/databricks-apps/auth). Quando uma tarefa depender dos direitos da pessoa, suspender a operação se essa identidade estiver indisponível.
4. **Reservar nomes e caminhos.** Escolher um nome de app livre, pasta de código exclusiva, Job sem homônimo e um schema e Volume específicos para o piloto em um catálogo permitido. Informar explicitamente o warehouse existente. Manter o acesso SQL de leitura e o agendamento de atualização desativado durante a avaliação inicial.
5. **Proteger o estado.** Verificar o projeto, a branch, o banco e quem controla o schema PostgreSQL `fabrica`. Se o único projeto Lakebase já tiver outro uso, não executar o provisionamento padrão até confirmar que o banco de destino está isolado e acessível. Permanecer no ensaio local ou SQL se essa condição não puder ser verificada.
6. **Testar recuperação antes de ampliar o piloto.** Após uma implantação deliberada, salvar apenas uma amostra sintética, reiniciar o app e confirmar a restauração de histórico e saldo. Simular uma falha de restauração em ambiente descartável e garantir que um estado vazio não substitua a cópia válida.

### Verificação limitada a consultas

Com um perfil OAuth configurado, o SDK Python disponível e uma cópia local de [ambientes/exemplo.json](../ambientes/exemplo.json) com o catálogo preenchido, o comando abaixo seleciona apenas a etapa de consulta. Substituir os dois parâmetros pelos valores locais. A configuração padrão do repositório ignora os arquivos de ambiente locais.

```sh
python3 setup/fabrica_setup.py --ambiente ambientes/piloto.json --perfil meu-perfil --etapas verificar
```

Essa etapa consulta o usuário, os modelos e os serviços MCP. Ela não verifica cotas, nomes ocupados, acesso efetivo aos dados, restauração ou autorização de todos os recursos. A mensagem final genérica de conclusão do instalador não comprova que o app foi implantado.

## Onde o instalador pode alterar um ambiente existente

| Operação no [setup](../setup/fabrica_setup.py) | Efeito a conferir |
|---|---|
| `lakebase` e `app_yaml` | Podem criar um projeto. Se o banco configurado não for encontrado, o código pode selecionar o primeiro disponível. Confirmar o banco exato. |
| `arquivos`, `skills` e `pacote` | Podem criar recursos, publicar no Volume e preparar o acesso ao Lakebase. A etapa de pacote tem efeitos remotos possíveis. |
| `enviar` | Tenta remover recursivamente a subpasta `app` no destino antes de enviar o pacote novo. Não usar uma pasta compartilhada com outro projeto. |
| `app` e `job` | Um app existente de mesmo nome pode ter recursos e escopos substituídos. Um Job homônimo pode ter a configuração redefinida. |

O [modo de cópia](../apps/principal.mjs) desliga o espelho no Lakebase e os snapshots quando o nome real do app difere do principal configurado e os dois estão presentes. Gerar outro pacote com o novo nome também altera o principal configurado. Mudar apenas o nome não garante a separação dos dados. O [modelo atual de execução](../README.md#limites) compartilha o usuário Unix no container. Pastas de trabalho independentes resolvem conflitos de edição, mas o isolamento entre pessoas precisa de validação própria.

## Piloto local com Copilot e Codex

Use uma versão atualizada do Node 24 ou posterior e Git. Em **Times → Planos de conferência de pagamentos**, prepare e autorize uma versão nova. Abra **Piloto Databricks com Copilot e Codex** e prepare a área de trabalho do seu cliente. Prepare as duas para comparar os resultados a partir do mesmo commit-base.

Abra a pasta exibida no cliente escolhido e peça que ele siga `AGENTS.md`, `TASK.md` e a skill de pagamentos. O arquivo `FABRICA-ATTEMPT.json` identifica a tentativa e o escopo autorizado. Depois do commit Git local, informe o SHA completo no painel e clique em **Conferir entrega**. Cada área aceita uma entrega por versão. Para refazer uma entrega reprovada, salve e autorize uma nova versão.

A Fábrica verifica o diff e executa somente a consulta do commit em SQLite, com dados sintéticos. O lote saudável precisa ser reconhecido como conforme e o lote de total igual com valores individuais divergentes precisa ser bloqueado. O primeiro aceite libera a conferência de referência. A segunda tentativa fica registrada no histórico da mesma revisão.

A comparação Databricks SQL já disponível no painel usa a consulta de referência da Fábrica e o warehouse explicitamente escolhido. O SQL entregue pelo agente é avaliado localmente. A validação do piloto não publica jobs, tabelas ou bundles no workspace.
