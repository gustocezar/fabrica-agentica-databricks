# Fábrica Agêntica no Databricks

A Fábrica reúne **agentes de engenharia, relatórios e homologação de Power BI**. A equipe revisa a intenção, as fontes e as permissões antes da execução. O aceite registra os valores e as evidências da entrega.

- **Orquestrar agentes.** Organize tarefas por papéis, acompanhe a execução no painel e libere as dependências após o aceite aplicável.
- **Criar e explorar relatórios.** Transforme um pedido em texto em uma consulta a uma fonte autorizada do Unity Catalog. Escolha um modelo no React ou exporte HTML com gráficos, filtros e slides que funcionam sem rede.
- **Migrar e homologar Power BI.** Inventarie o relatório de origem, registre uma baseline e compare os valores por visual e recorte. A edição de PBIP gera uma cópia com diff e reversão.

A galeria pode operar sem Claude. No Databricks Apps, o painel completo usa Claude via Unity AI Gateway. A [versão estável v0.2.0](https://github.com/gustocezar/fabrica-agentica-databricks/releases/tag/v0.2.0) e a [candidata v0.2.1-rc.1](https://github.com/gustocezar/fabrica-agentica-databricks/releases/tag/v0.2.1-rc.1) estão disponíveis. O piloto Power BI foi integrado à `main` pelo [PR #58](https://github.com/gustocezar/fabrica-agentica-databricks/pull/58). A v1 aguarda a validação do bot em um chat privado do Microsoft Teams.

## Índice

| Para | Comece por |
| --- | --- |
| Escolher a entrega | [Catálogo de saídas e gates](docs/entregas-e-gates.md) · [Fluxo agêntico](#fluxo-agêntico-e-gates) |
| Entender o projeto | [Macrofluxo](#macrofluxo-do-projeto) · [Arquitetura do MVP](docs/arquitetura-mvp.md) · [Spec da v1](docs/spec-v1.md) |
| Apresentar ao time | [Central de apresentações](#apresentações) · [PowerPoint unificado](docs/fabrica-agentica-apresentacoes.pptx) |
| Instalar e testar | [Candidata de testes](#executar-a-candidata-de-testes) · [Manual do piloto](docs/piloto-databricks.md) · [Harness e CI](docs/harness-power-bi.md) |
| Explorar a galeria | [Conferir a galeria](docs/playbook-v1.md#conferir-a-galeria) · [Teste sintético no React e HTML offline](docs/roteiro-copilot-migracao.md#testar-a-vitrine-no-react-e-no-html-offline) |
| Migrar ou editar Power BI | [Roteiro do Copilot CLI](docs/roteiro-copilot-migracao.md) · [Guia de homologação](docs/homologacao-power-bi.md) · [Matriz de fidelidade](docs/matriz-fidelidade-power-bi.md) |
| Operar e validar a entrega | [Playbook](docs/playbook-v1.md) · [Subir num workspace](#subir-num-workspace) · [Aceite dos agentes](#aceite-da-entrega-dos-agentes) |

## Macrofluxo do projeto

![Fluxo da intenção à entrega. Revise fontes e permissões, execute e valide. Se houver divergência, corrija e reexecute só o necessário.](docs/assets/macro-fluxo.svg)

A execução pode gerar um dashboard, um relatório de tarefa ou uma cópia de Power BI para homologação. Quando há um gate de aceite, a evidência aprovada libera a entrega ou as tarefas dependentes.

Para reproduzir o cenário de pagamentos, use `npm run bootstrap`, `npm run doctor` e `npm run verify`. [Gates e evidências](docs/harness-power-bi.md#bootstrap-local-copilot-e-ci) · [Ensaio em Docker](docs/harness-power-bi.md#ambiente-isolado-com-docker)

## O que a Fábrica entrega

- **Análise e comunicação.** Dashboard React com atualização autorizada, HTML offline com filtros, cinco roteiros de apresentação e evidência do resultado.
- **Migração e autoria de BI.** Baseline, matriz de fidelidade, cópia PBIP com diff e reversão, prévias React/HTML e rascunho Databricks AI/BI. Genie tem rotas de rascunho e consulta em homologação.
- **Engenharia e integração.** Código, testes, documentação e PRs de tarefas de agentes, inclusive para desenvolver pipelines por projeto. O Databricks App hospeda a interface quando configurado. O Teams segue em homologação como canal de entrada.

Veja quando usar cada opção, o que o framework gera e quais verificações ainda dependem do destino. [Catálogo de entregas](docs/entregas-e-gates.md#o-que-a-equipe-pode-receber)

## Fluxo agêntico e gates

```mermaid
flowchart LR
  I["Intenção e contrato"] -->|G1 · escopo claro| C["Contexto · modelo, linhagem e skills"]
  C -->|G2 · acesso aprovado| X["Harness · agentes, SQL e PBIP"]
  X --> E["Evals · valores, filtros e evidências"]
  E -->|Divergência · corrigir e retomar| X
  E -->|G3 · evidência aprovada| D["Escolher formato e público"]
  D -->|G4 · distribuição autorizada| R["Entregar ou liberar dependências"]
  O["Governança, segurança, traces e custo"] -.-> X
  O -.-> E
```

O fluxo detalha o momento de uso, a saída esperada e as responsabilidades de engenharia de dados, análise, engenharia de IA e FDE. [Módulos, skills e critérios por gate](docs/entregas-e-gates.md#fluxo-agêntico-da-intenção-à-entrega)

## Migrar e homologar com Copilot CLI

Siga o [roteiro por relatório](docs/roteiro-copilot-migracao.md) para preparar o ambiente, validar cada visual contra a origem e acompanhar os critérios da versão madura. O [teste sintético da vitrine](docs/roteiro-copilot-migracao.md#testar-a-vitrine-no-react-e-no-html-offline) cobre os modelos, o fechamento financeiro e os filtros no React e no HTML offline.

## Apresentações

Baixe o [PowerPoint unificado e editável](docs/fabrica-agentica-apresentacoes.pptx). O primeiro slide abre a visão executiva ou a trilha de arquitetura e demonstração. Use **Voltar ao índice** em qualquer slide das duas trilhas. O arquivo funciona offline.

No clone, abra [docs/apresentacoes.html](docs/apresentacoes.html) no navegador. O índice central abre a trilha escolhida na mesma página. A central e os slides HTML funcionam offline com a pasta `docs` completa.

| Público | Slides |
| --- | --- |
| Liderança e áreas de negócio | [Trilha executiva em HTML](docs/apresentacao-executiva.html) · [PowerPoint executivo editável](docs/apresentacao-executiva.pptx) |
| Time técnico e de homologação | [Trilha técnica em HTML](docs/apresentacao-v1.html) · [PowerPoint técnico editável](docs/apresentacao-v1.pptx) |

## Executar a candidata de testes

Abra `Iniciar-Fabrica.command` no macOS, `Iniciar-Fabrica.cmd` no Windows ou rode `npm run iniciar`. Use Node.js 24 LTS com npm e Python 3.10+ com SQLite. O inicializador instala as dependências, compila a interface e abre o endereço local. Se a porta padrão estiver ocupada, o painel usa outra disponível no loopback.

Para testar sem configurar um warehouse, abra **Times → Importar Power BI → Testar com pagamentos**. O exemplo sintético permite homologar dois recortes, reiniciar o painel e retomar o recorte divergente. Saiba como reproduzir no [playbook Power BI](docs/homologacao-power-bi.md#homologar-dois-recortes-pelo-painel).

## Fluxo do projeto

<details>
<summary>Ver as etapas e decisões de cada jornada</summary>

```mermaid
flowchart LR
    U["Usuário"] --> E["Escolher o fluxo"]
    E -->|Agentes| A["Painel · Agentes e Times"]
    A --> P["Revisar plano, permissões e limites"]
    P --> G["Claude Code e Unity AI Gateway"]
    G --> R["Relatório Markdown da tarefa"]
    R -->|Tarefa com aceite de pagamentos| AC
    R -->|Demais tarefas| DEP["Liberar tarefas dependentes"]
    E -->|Relatórios| D["Galeria · pedido em texto"]
    T["Microsoft Teams · em validação"] --> C["Cartão com link e pedido cifrado"]
    C --> D
    D --> V["Revisar fonte, métricas e períodos"]
    V --> H{"Autorizar consulta?"}
    H -->|Sim| S["SQL Warehouse · Unity Catalog"]
    H -->|Revisar| V
    H -->|Pagamentos sintéticos| Q
    S --> Q["Revisão verificada"]
    Q --> W["Dashboard React"]
    Q --> O["HTML offline com filtros e slides"]
    Q --> MD["Evidência Markdown da entrega"]
    O --> AC{"Revisão e artefatos conferidos?"}
    MD --> AC
    AC -->|Sim| DEP
    AC -->|Pendente| PEND["Corrigir a pendência de aceite"]
    E -->|Importar Power BI| I["Painel local · link, PBIP, PBIX, PBIT, TMDL ou ZIP de TMDL"]
    I --> M["Inventário e baseline"]
    I -->|PBIX ou PBIT compatível| Z["Extrair PBIR e converter para TMDL"]
    Z --> B
    I -->|Extração parcial| EVID["ZIP de definições e manifesto de lacunas"]
    M --> K["Conferir medida e fonte autorizada"]
    K --> X["Unity Catalog · coluna, histórico e soma"]
    X --> F["Matriz de fidelidade e aceite por recorte"]
    F --> GEN["Paridade sintética · Power BI, SQL e Genie"]
    E -->|Evoluir Power BI| B["PBIP completo + especificação JSON"]
    B --> J["Cópia local · medida TMDL e cartão opcional"]
    J --> L["ZIP do PBIP, diff e patch de reversão"]
    L --> N["Revisão e homologação no Power BI"]
```

</details>

Na galeria, escolha **Tabelas autorizadas · Unity Catalog**, descreva a análise e clique em **Interpretar pedido**. Confira a revisão, use **Autorizar e conferir** e escolha um modelo na vitrine. Para dois períodos, **Fechamento financeiro** mostra quanto cada grupo comparável contribuiu para a variação. O modelo escolhido acompanha a exportação HTML offline. No painel local completo, abra **Times → Relatório HTML de dados** para iniciar o mesmo fluxo.

## Aceite da entrega dos agentes

No painel local, configure o pedido exato em **Aceite de pagamentos sintéticos** no plano da tarefa. Depois de verificar a revisão na galeria, gere o HTML e a evidência Markdown. O agente associa a entrega com `fabrica done ID --report caminho.md --delivery ID_DO_RELATORIO`. A Fábrica confere a revisão e os artefatos antes de liberar as tarefas dependentes. O mesmo fluxo passou com Codex CLI e Copilot Chat em modo Agente no VS Code. [Roteiro e comparação](docs/playbook-v1.md#comparação-com-o-copilot-chat-no-vs-code)

## Homologar uma migração Power BI

Na `main`, abra o painel local em **Times → Importar Power BI**. Escolha **Testar com pagamentos** ou analise um link autenticado, PBIX, PBIT, TMDL ou ZIP de definições TMDL. O assessment gera uma baseline exportável com os totais, a cobertura e as lacunas do inventário. Em **Pasta de relatórios**, analise formatos mistos, incluindo projetos PBIP, e compare as versões sugeridas sem fundir suas baselines. [Importar uma pasta](docs/homologacao-power-bi.md#importar-uma-pasta-e-comparar-versões) Para comparar uma medida `SUM`, selecione a fonte autorizada em **Validar no Unity Catalog** e informe o valor de referência do Power BI.

O assessment propõe melhorias de performance, governança, ontologia e segurança e compara amostras de execução e abertura por versão. A verificação cruza candidatos do Power Query M com as fontes autorizadas e registra a coluna, o histórico de linhagem encontrado e a leitura da soma com a identidade do warehouse. A matriz reúne o SQL do cartão AI/BI, a prévia React e a captura HTML opcional. O ensaio local compara dois recortes sintéticos de pagamentos e valida a retomada seletiva. A renderização do cartão AI/BI e a equivalência de permissões com perfis distintos permanecem em homologação.

[Roteiro de homologação](docs/homologacao-power-bi.md#validar-uma-medida-no-unity-catalog-pelo-painel) · [Matriz de fidelidade](docs/matriz-fidelidade-power-bi.md#matriz-por-medida-no-painel) · [Opções de migração e entrega](docs/alternativas-power-bi.md)

## Alterar um PBIP por código

Em **Times → Importar Power BI → Extrair e preparar PBIP**, selecione um PBIX ou PBIT. Com PBIR aprimorado e um modelo convertível em TMDL, o painel gera a cópia editável e preserva páginas, visuais e recursos. Quando a entrada é parcial, o ZIP inclui as definições disponíveis e explica as lacunas. [Configurar a extração](docs/homologacao-power-bi.md#extrair-definições-a-partir-de-um-pbix-ou-pbit)

Use o PBIP completo e uma especificação JSON para adicionar uma medida DAX. Um cartão novo exige página e posição explícitas. A Fábrica entrega a cópia, o diff e o patch de reversão. A homologação de DAX, do cartão e das quatro rotas com Genie nos serviços reais segue pendente. [Comando e exemplo](docs/matriz-fidelidade-power-bi.md#alterar-um-pbip-completo-em-uma-cópia-local)

## O que é

Times de dados e engenharia querem usar agentes de código como o Claude Code. Do jeito comum, cada pessoa roda o agente na própria máquina, com a própria chave, e nada disso passa pela governança do workspace. A Fábrica leva os agentes para dentro da plataforma:

- **Uma fábrica por pessoa.** Quem abre o app entra pelo SSO do workspace e ganha a própria fábrica, com seus agentes, times, agendados e configurações.
- **Identidade de quem usa.** Os agentes chamam os modelos e os MCP services do Unity AI Gateway com o token OAuth da pessoa (OBO). O service principal do app é só o fallback, e o painel mostra quando ele está em uso.
- **Nada roda sem permissão.** Com o modo padrão, o agente pede antes de executar comandos, e a pessoa aprova no terminal, no navegador. O modo "Sem perguntas" vem desligado.
- **Painel completo.** Lista de agentes com estado, custo e atividade; Chão de fábrica em pixel-art; times por papéis; agendados; retomada de sessões; Mestre de obras e Residente; Configurações.

## Como funciona

- `apps/boot.mjs`: instala o plugin oficial da Databricks no Claude Code (a partir do Volume, com o pacote do app como reserva), sobe a Fábrica de sistema na porta 9000 (diagnóstico em `/apps-diag`) e o roteador na porta pública.
- `apps/router.mjs`: lê `X-Forwarded-Email` e entrega cada requisição (e cada WebSocket) ao `server/main.ts` daquela pessoa, com HOME em `/home/app/users/<pessoa>` e uma porta livre do loopback, a partir da 9100.
- `server/gateway.ts`: guarda o token da pessoa (só com escopo `ai-gateway` ou `all-apis`) e o entrega ao Claude Code por `apiKeyHelper`. O CLI `databricks` dos agentes autentica por `metadata-service`, no loopback. Os MCPs são os `system.ai.*` do gateway que respondem com a identidade atual, mais o `databricks-sql` (só leitura, por padrão).
- `server/ptyhost.ts`: os terminais são PTYs (`@lydell/node-pty` + `@xterm/headless`), porque a imagem do Apps não tem tmux nem zsh.
- `server/lakebase.ts`: o SQLite local continua sendo o banco do dia a dia, e toda escrita vai em lotes para o Lakebase (schema `fabrica`, com o dono em cada linha). Um container novo restaura dali.
- `apps/volume.mjs`: snapshot em tar.gz da pasta de cada pessoa no Volume, restaurado na primeira visita e salvo a cada minuto, se mudou, e no desligamento.
- `server/volumes.ts`: uma pasta do Volume pode ser espelhada no container e usada como pasta de trabalho do agente.
- `apps/config.mjs` e `server/settings.ts`: as Configurações do app (modelos, permissões, MCP, skills, fuso) ficam em `<Volume>/_config/fabrica.json`, e só os administradores salvam.
- `apps/principal.mjs`: só o app com o nome de `FABRICA_APP_PRINCIPAL` grava estado. Uma cópia do mesmo pacote (uma homologação, um app de teste) sobe sem espelho no Lakebase e sem snapshots no Volume.
- Skills: um Job serverless publica no Volume a última release de `databricks/databricks-agent-skills`. A pessoa dispara em Configurações → Skills → "Atualizar agora", e o app reinstala.

## Estrutura

| Pasta | O que tem |
|---|---|
| `apps/` | Entrada no Databricks Apps: boot, roteador por pessoa, Configurações, snapshots no Volume |
| `server/` | Servidor da Fábrica (TypeScript, Node 22.6+): agentes, times, agendados, gateway, Lakebase, Volumes; testes em `server/test/` |
| `web/` | Painel (React + Vite) e o Chão de fábrica em `web/src/palco/` |
| `setup/` | `fabrica_setup.py` e o notebook `Setup da Fabrica`: provisionam e deployam num workspace |
| `ambientes/` | Um arquivo de configuração por cliente; só `exemplo.json` vai para o git |
| `scripts/` | Deploy pelo terminal, smoke e testes de ponta a ponta no app, modo Mac |
| `tests/` | Testes funcionais, de desempenho e de front-end contra um app no ar |
| `shared/`, `bin/`, `hooks/` | Tipos comuns, o CLI `fabrica` dos times e o hook do Claude Code |
| `mac/` | App nativo para o modo local no Mac |

## Subir num workspace

1. Crie o arquivo de ambiente. Os campos estão em [`ambientes/README.md`](ambientes/README.md); vazio usa o padrão (os modelos Claude mais novos do gateway, um warehouse serverless).

   ```bash
   cp ambientes/exemplo.json ambientes/<cliente>.json
   ```

2. Autentique o Databricks CLI com OAuth:

   ```bash
   databricks auth login -p <perfil> --host https://<workspace>
   ```

3. Rode o setup pelo terminal. O script compila o front-end antes:

   ```bash
   zsh scripts/apps-deploy.sh <cliente> <perfil>
   ```

   Também dá para chamar o setup direto (`uv run --with databricks-sdk python setup/fabrica_setup.py --ambiente ambientes/<cliente>.json --perfil <perfil>`) ou rodar o notebook `setup/Setup da Fabrica` em computação serverless; no notebook, o app compila o front-end na subida.

As etapas são `verificar`, `lakebase`, `arquivos`, `skills`, `job`, `pacote`, `enviar`, `app`, `deploy` e `permissoes`. `--etapas` roda só algumas, e rodar de novo atualiza sem recriar o que já existe. O setup confere se o gateway tem modelos Claude, cria o projeto Lakebase, o schema e o Volume, publica as skills, cria o Job, monta o pacote com o `app.yaml` do ambiente e sobe o app standalone, MEDIUM, com os recursos (warehouse, Lakebase, Volume e Job) e os escopos de usuário (`ai-gateway`, `sql`, `genie`, `mcp.*`, `sandbox`, `catalog.*` e `files`).

## Dados compartilhados

- A exportação de traces para o MLflow inclui custo, duração, consumo de tokens, chamadas, resultado e a relação entre spans do mesmo trace. Nomes, e-mails, IDs de sessão, conteúdo de ferramentas e mensagens do destino ficam de fora do payload.
- O resumo opcional do Residente envia ao modelo métricas, horários e categorias de eventos e avisos. Cada agente recebe um número dentro do resumo.
- Na revisão e na síntese, os repasses automáticos usam referências de tarefas, estado e métricas. Durante o desafio, `fabrica review` registra um parecer por tarefa e por revisor. A síntese recebe a contagem de pareceres de cada tarefa. Os relatórios de tarefa seguem disponíveis pelo painel do time.

## Testar

A CI roda em Linux com Node 24 e tmux. Em um checkout limpo, com essas duas dependências disponíveis, reproduza as verificações com:

```bash
npm ci
npm run typecheck
npm run build
(
  test_dir="$(mktemp -d)" || exit 1
  trap 'rm -rf -- "$test_dir"' EXIT
  FABRICA_HOME="$test_dir/fabrica" FABRICA_CLAUDE_DIR="$test_dir/claude" npm test
)
```

O TypeScript confere o servidor e o frontend. A suíte do servidor cobre lógica, contratos HTTP e WebSocket, PTY e sessões tmux. Ela usa fixtures e serviços locais simulados, sem precisar de acesso ao Databricks nem ao Claude.

Contra um app no ar, com um token OAuth da pessoa (o proxy do Apps recusa PAT):

```bash
export DATABRICKS_TOKEN=$(databricks auth token -p <perfil> | python3 -c 'import json,sys;print(json.load(sys.stdin)["access_token"])')
node scripts/apps-smoke.mjs <url-do-app> --create-agent        # smoke, com um agente de verdade
node scripts/apps-persist-test.mjs <url-do-app> antes          # depois: apps stop/start e rode com "depois"
node scripts/apps-sessoes-test.mjs <url-do-app>                # retomada de conversas
```

Os testes de `tests/funcional` e `tests/performance` usam `FABRICA_APP_URL` e o perfil do ambiente testado.

## Edições concorrentes no Volume

Ative a prévia **Files API V3 with Large File Upload Support** no workspace e informe o hostname regional, sem protocolo, em `app.filesV3Host` na configuração do ambiente. Em configuração manual, use `FABRICA_FILES_V3_HOST`. A Fábrica compara o ETag da versão baixada com o ETag remoto e usa a mesma condição no PUT ou DELETE. Para criar um arquivo, exige que o caminho ainda esteja livre. [Files API do Databricks](https://docs.databricks.com/aws/en/volumes/files-api)

No painel do agente, **Tentar novamente** refaz a conferência usando a versão de origem. **Conferir versão remota** guarda uma cópia em `.fabrica-volume-conflitos/` dentro do espelho. Compare e ajuste o arquivo local antes de escolher **Aplicar estado local**. Se outra sessão editar a versão revisada antes da confirmação, a alteração volta a ficar pendente.

A Files API 2.0 permite baixar arquivos e criar arquivos novos sem sobrescrita. Alterações e exclusões de arquivos existentes ficam pendentes até estarem disponíveis a API 3.0 e uma versão verificável. Exclusões de diretórios existentes são conciliadas diretamente no Volume, porque diretórios não têm ETag. Enquanto o espelho local e seu estado estiverem disponíveis, retomar o agente preserva as edições locais pendentes.

Sessões que usam a mesma pasta do Volume compartilham um espelho. Para trabalhar em uma pasta sobreposta, abra a mesma raiz do espelho e navegue até a subpasta.

## Armadilhas

- O app não tem internet em tempo de execução. O npm só roda no build, pelo mirror do workspace.
- O gateway recusa cabeçalhos `anthropic-beta`: a Fábrica exporta `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` para os agentes.
- O aviso "auto mode default?" do Claude Code trava agente headless: a Fábrica marca `hasSeenAutoDefaultNudge` e `hasSeenAutoDefaultNotice` no `~/.claude.json` de cada pessoa.
- O token da pessoa dura cerca de 1 h, e uma sessão do navegador aberta antes de mudar os escopos continua com os antigos: faça logout e login.
- `iam.current-user:read` e `unity-catalog` não são escopos válidos de app. Listar volumes usa `SHOW VOLUMES` pela SQL Statement API, com o escopo `sql` da pessoa.
- App dentro de um App Space fica preso ao menor compute: a Fábrica é standalone, MEDIUM.
- No Apps da AWS há um node exporter do Prometheus na 9100. O roteador só entrega porta livre.
- `PATCH /api/2.0/apps/<nome>` trata `resources` e `user_api_scopes` juntos: mande os dois no mesmo corpo, ou um apaga o outro.

## Limites

- Todas as pessoas dividem o mesmo container e o mesmo usuário Unix. A separação é de dados e de identidade, não é uma barreira contra um agente malicioso. Use com uma equipe confiável e passe por uma revisão de segurança antes de qualquer uso em produção.
- O app não acrescenta controle de acesso a dados: o agente lê o que a identidade da pessoa já pode ler no Unity Catalog.
- Cada agente consome tokens do gateway, cobrados no workspace. O painel mostra o custo por agente; os agendados e o Residente têm teto de gasto.

Em **Configurações → Orçamento por Squad**, os botões de crédito correspondem aos tetos atingidos. Se o crédito resolver apenas um dos dois limites, a squad continua pausada enquanto o outro estiver atingido.

O Lakebase é a fonte principal das definições de orçamento quando está configurado. O Volume recebe uma cópia. Quando a gravação principal funciona e a cópia falha, o painel informa que a alteração está confirmada e a cópia continua pendente. Se o Lakebase estiver indisponível, a cópia pode servir para consulta enquanto as alterações aguardam a recuperação da fonte principal. Instalações que usam apenas o Volume confirmam a gravação nesse destino. Sem esses recursos, o painel identifica o estado como efêmero.

## Também roda no Mac

O mesmo servidor funciona como painel local das sessões do Claude Code, com os agentes em `tmux -L fabrica`:

```bash
npm install && npm run build
npm start               # http://127.0.0.1:4777
npm run mac:install     # LaunchAgent + "Fábrica Agêntica.app" no Dock
npm run hooks:install   # hooks do Claude Code, com backup do ~/.claude/settings.json
```

Desenvolvimento: `npm run dev` (servidor com reload) e `npm run dev:web` (Vite em :5173).

## Chão de fábrica

Um prédio em pixel-art visto de cima: cada projeto ou time ganha uma sala com uma mesa por agente. O monitor mostra o que o agente está fazendo, e um balão por sala diz a atividade. Quem precisa de você faz fila no sino da Recepção, quem está parado vai para a copa, e os times em rodada de desafio ou síntese se reúnem na sala de Reunião.

A arte (personagens, móveis, pisos, paredes, telas, árvores e carros) é gerada em código pelo módulo de arte do [Habblaud](https://github.com/marmottajr/habblaud), licença MIT, adaptado em `web/src/palco/arte/` (veja `NOTICE.md` lá). O layout do prédio, a simulação e o desenho ficam em `web/src/palco/mapa.ts`, `sim.ts` e `desenho.ts`.

Veja o [ROADMAP](ROADMAP.md).

## Licença

As [contribuições originais de gustocezar neste fork](LICENSE) estão sob a licença MIT, dentro do escopo descrito no arquivo. O projeto original não declara uma licença geral. O módulo de arte mantém sua [licença MIT e atribuição próprias](web/src/palco/arte/NOTICE.md).
