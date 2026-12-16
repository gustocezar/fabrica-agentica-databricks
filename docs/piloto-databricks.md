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


## Relatório HTML de pagamentos

No painel local, abra **Times → Relatório HTML de pagamentos** e descreva a análise. Exemplo: “Compare todos os lotes de pagamentos e destaque onde o total bate mas os valores divergem”. A receita interpreta pedidos em português sobre os cinco cenários sintéticos do piloto. Ela aceita seleção por cenário e usa métricas fixas. Para pedidos com datas, fontes externas ou métricas fora do recorte, o painel explica como reformular.

Confira a revisão proposta e use **Autorizar e conferir**. A prévia e o download ficam disponíveis após a verificação. No HTML, filtre por lote ou decisão e use **Modo apresentação** para navegar pelas quatro seções. **Tela cheia** funciona nos navegadores que permitem essa ação. O arquivo abre offline e incorpora apenas a captura dos resultados sintéticos da revisão.

Para conferir no Databricks SQL, configure o destino de desenvolvimento com as variáveis do piloto SQL descritas acima. O painel mostra o host e o warehouse antes da autorização. A consulta fixa em modo leitura usa parâmetros de cenário e o relatório só é liberado quando o resultado remoto completo coincide com a referência local. Uma falha de autenticação, divergência ou truncamento bloqueia a exportação.

## Relatórios a partir de tabelas do Unity Catalog

No painel local, **Times → Relatório HTML de dados → Tabelas autorizadas** oferece um resumo por dimensão com contagem e soma. Configure o mesmo host, warehouse e OAuth do piloto SQL. Defina a variável `FABRICA_RELATORIO_UC_FONTES` no servidor com uma lista JSON de tabelas aprovadas. Inclua apenas dimensões próprias para exportação agregada.

```json
[
  {
    "table": "pos_venda.gold.fact_movimento_financeiro",
    "label": "Movimentos financeiros",
    "dimensions": [{"column": "tipo_movimento", "label": "tipo de movimento"}],
    "amount": {"column": "valor_pago", "label": "Soma de valor pago"},
    "minimumGroup": 5,
    "dateKey": {"column": "data_movimento_sk", "label": "Data do movimento"}
  }
]
```

Experimente “Mostre a quantidade e a soma de valor pago de movimentos financeiros por tipo de movimento”. A prévia da revisão informa tabela, dimensão, medida, limite mínimo e warehouse antes da execução. O SQL usa identificadores parametrizados e o Unity Catalog aplica as permissões da identidade OAuth. O relatório traz apenas agregados dos grupos que atingem o mínimo configurado. SQL livre e junções ficam fora deste recorte. Para permitir o filtro de período do dashboard, configure `dateKey` com uma coluna numérica de datas no formato YYYYMMDD. Consultas truncadas ficam bloqueadas.

O dashboard React permite buscar e ordenar os grupos da captura. O HTML baixado conserva a busca, a tabela, o gráfico, a evidência SQL e o modo apresentação para uso offline. **Atualizar dados** autoriza uma nova consulta e cria uma revisão. O intervalo selecionado inclui as duas datas. Com as datas em branco, a consulta abrange toda a fonte. O HTML conserva o período da captura e os controles offline.

No dashboard React, marque **Comparar com outro período**, selecione as datas dos dois intervalos e clique em **Atualizar dados**. A comparação permite alternar entre quantidade e valor agregado e buscar grupos tanto no painel quanto no HTML offline. A variação é a diferença dividida pelo valor absoluto do período base. Quando o valor base é zero ou o grupo não aparece em um período, a variação aparece como indisponível. O mínimo configurado é aplicado a cada período.

Na fonte Unity Catalog com filtro por data, inclua os intervalos no pedido usando datas ISO. Exemplo: “Mostre a quantidade e a soma de valor pago de movimentos financeiros por tipo de movimento, de 2026-10-01 a 2026-10-31, comparando com 2026-11-01 a 2026-11-30.” As datas são inclusivas e podem ser ajustadas no painel após a primeira consulta.

A galeria oferece **Visão executiva**, **Análise por grupo** e **Apresentação**. Nos três layouts, escolha entre barras e pontos e alterne entre quantidade e valor sem consultar novamente o warehouse. A prévia e o HTML baixado abrem com o layout, gráfico e métrica escolhidos. O arquivo usa os agregados da revisão verificada e mantém os controles de visualização e os slides offline.


### Habilitar a galeria no Databricks Apps

No JSON do ambiente, defina `warehouseId` e preencha `fontesRelatorio` com a mesma lista de fontes aprovada para `FABRICA_RELATORIO_UC_FONTES`. Use a configuração de fonte acima como exemplo, com `dateKey` para habilitar a comparação por período. Confirme que o usuário do app pode usar o warehouse e consultar a tabela. O setup habilita o escopo `sql` por padrão.

No Databricks Apps, o servidor usa a credencial OAuth encaminhada pelo proxy para a própria pessoa em cada requisição. O relatório só aparece no menu quando a sessão tem acesso à configuração de fontes. Depois do deploy, abra o endereço impresso pelo setup, aceite a autorização solicitada pelo Databricks e repita o pedido de comparação.

### Escolher o destino do relatório

Antes de interpretar o pedido, escolha **Navegador** ou **Microsoft Teams**. A Fábrica recomenda o Databricks Apps quando a sessão tem OAuth e uma fonte configurada. No navegador, a alternativa é React com o servidor local. Para o Teams sem um App disponível, a alternativa é React com um backend autenticado em HTTPS, a provisionar. A recomendação informa o que está configurado. A consulta autorizada é que confirma o acesso ao warehouse e à tabela.

Para abrir o painel com seleção automática de porta, execute `npm run start:local`. A busca começa em 4777, ou em `FABRICA_PORT` quando definido. Se o endereço estiver ocupado, o lançador tenta outra porta em loopback. Use a URL exibida no terminal. O HTML baixado abre como arquivo offline e dispensa servidor.

O Databricks Apps permite copiar o link de uma revisão verificada e abrir o relatório após autenticação. A revisão pertence à sessão de quem a gerou. Cada pessoa que tem acesso à fonte pode gerar sua própria revisão. Colar um link em um chat não concede acesso a uma revisão de outra pessoa.

A integração com um bot do Teams pode abrir um pedido pré-preenchido via `#teams?pedido=<texto codificado com URLSearchParams>`. O fragmento é lido na interface; a consulta só começa após a autorização no painel. Esse caminho é para chat privado. O bot deve oferecer um botão para a página autenticada e evitar incluir dados sensíveis no cartão ou no endereço. Ligar a recepção de mensagens ao Teams depende do registro e da instalação do app no tenant. Uma aba incorporada também depende de HTTPS, configuração de domínios e autenticação aceitas pelo Teams.

- [Receber mensagens de texto de um agente do Teams](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/how-to/conversations/conversation-messages)
- [Autenticação OAuth em abas do Teams](https://learn.microsoft.com/en-us/microsoftteams/platform/concepts/authentication/auth-flow-tab)
