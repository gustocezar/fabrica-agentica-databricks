# Fábrica Agêntica · Do pedido à entrega verificável

**Proposta de produto e arquitetura** · 13/12/2026 · [Backlog do fork](https://github.com/gustocezar/fabrica-agentica-databricks/issues/20)

Uma pessoa pede ao time que confira um lote de pagamentos. Na mesma tela, ela revisa o plano, autoriza a versão que pode rodar e recebe uma decisão por pagamento. Ao voltar amanhã, consegue ver qual entrada foi avaliada, por que o lote parou e quem pode dar o próximo passo.

**Piloto local.** Abra **Times → Planos de conferência de pagamentos**. Selecione um lote fictício, prepare o plano, autorize a versão e clique em **Conferir lote**. O painel apresenta o resultado de esquema e, quando ele for compatível, os valores e as divergências por pagamento. O SQLite guarda a evidência vinculada à revisão e à tentativa. Salvar uma nova versão leva o resultado anterior ao histórico. O [exemplo SQL](exemplos/pagamentos.sql) pode ser executado isoladamente.

Para os cinco lotes do exemplo, a Fábrica local também oferece uma comparação opcional em um warehouse. O clique de comparação autoriza uma consulta sintética e guarda seu identificador na revisão. [Piloto no Databricks SQL](piloto-databricks.md#comparar-o-resultado-do-piloto-pelo-painel-local)

O desenho abaixo registra o fluxo original de conferência de lotes. Para acompanhar a galeria do Unity Catalog, o Microsoft Teams e os critérios de release, consulte a [spec da v1](spec-v1.md) e o [fluxograma do projeto no README](../README.md#fluxo-do-projeto).

## O que a pessoa verá

1. Em **Times**, escolher “Conferir lote de pagamentos”. O formulário apresenta o objetivo, um contrato e uma amostra fictícia. O primeiro plano vem de um modelo fixo.
2. Revisar as etapas “Conferir esquema” e “Reconciliar pagamentos”. A segunda depende da primeira. Salvar a revisão mantém a execução em espera.
3. Conferir a prévia com os dados, as regras, as permissões e os limites. Autorizar a revisão exata. Um segundo clique retorna a mesma execução.
4. Ver o resultado do esquema, os totais e os motivos por chave. Para repetir a conferência, salvar e autorizar outra revisão. As evidências das versões anteriores ficam disponíveis no histórico.
5. Recuperar o resultado depois de reiniciar o servidor. A síntese local identifica a revisão aceita, os critérios, as divergências e as pendências. Uma publicação externa exigirá decisão própria em uma fase posterior.

O piloto usa um operador local, amostras empacotadas e uma única execução por revisão. Ficam para depois o planejamento por modelo, anexos arbitrários, agentes com escrita, publicação, agendamentos reais e operação entre usuários de diferentes níveis de confiança.

## Arquitetura atual e pontos de extensão

| Componente existente | Comportamento observado | Mudança proposta |
|---|---|---|
| [Times no painel](../web/src/views/Teams.tsx) | `NewTeam.doPlan` obtém um plano editável. `launch` envia o plano completo. `TeamCard` acompanha o time. | Incluir o modelo de pagamentos e distinguir salvar, autorizar e executar. Identificar revisão e impedimentos no cartão. |
| [Contratos compartilhados](../shared/types.ts) | `TeamPlan` guarda critérios do time. As tarefas do plano reutilizam campos de `TeamTask`. | Separar campos editáveis dos produzidos pelo servidor. Descartar estado de execução vindo do cliente. Adicionar critérios por tarefa e modo de execução explícito. |
| [Serviço de Times](../server/teams.ts) | `plan` chama o modelo. `create` prepara pastas e abre agentes. `readyTasks` tolera um identificador inexistente. | Validar antes de qualquer efeito. Para o piloto, montar o plano e chamar uma função de conferência local sem passar por criação de agentes, terminal ou planejamento pago. |
| [Conclusão e síntese](../server/teams.ts) | `done` aceita relatório opcional. `startSynthesis` pode marcar o time como concluído sem líder disponível. | Centralizar o aceite da versão atual. Exigir resultado verificável e bloquear conclusão quando faltar prova ou revisão exigida. |
| [Estado local](../server/db.ts) e [espelho remoto](../server/lakebase.ts) | `kvPut` grava no SQLite e enfileira a réplica. `Teams.save` também tenta atualizar `tasks.json`. | Gravar a transição inteira no SQLite. Identificar réplica pendente ou indisponível quando conectada. Tratar arquivo, evento e trace como representações auxiliares. |
| [Orçamento](../server/residente.ts), [equipes](../apps/squads.mjs) e [fila](../server/scheduler.ts) | Há pausas por teto, medição e agendamentos. A limpeza das observações após oito dias pode reduzir o total do mês. | Consultar os limites antes da primeira ação e em cada retomada. Corrigir o histórico mensal antes de habilitar gasto com modelos no novo fluxo. |
| [Eventos do painel](../server/main.ts) e [traces](../server/tracing.ts) | A API e o WebSocket distribuem o estado de Times. O rastreamento registra custo e duração. | Publicar apenas o resumo necessário. Manter o gabarito fora do plano, de `tasks.json`, dos eventos, dos traces e do contexto do executor. |

## Caminho proposto dentro da Fábrica

```mermaid
flowchart TD
    A["Times · objetivo e amostra"] --> B["Servidor · validar plano e salvar revisão"]
    B --> C{"Revisão autorizada e saldo disponível?"}
    C -->|Não| D["Exibir pendência e aguardar decisão"]
    C -->|Sim| E["Registrar execução única no SQLite"]
    E --> F["T1 · conferir esquema"]
    F -->|Incompatível| G["Bloquear lote e indicar coluna"]
    F -->|Compatível| H["T2 · conferir chaves e valores"]
    H --> I["Validar evidência da tentativa"]
    I -->|Incompleta ou antiga| D
    I -->|Divergência comprovada| J["Exibir chaves e manter lote bloqueado"]
    I -->|Todos os critérios atendidos| K["Registrar conformidade local"]
    G --> L["Cartão do time · resultado e próxima ação"]
    J --> L
    K --> L
```

**Dois resultados independentes.** O time pode identificar corretamente uma duplicata e concluir o diagnóstico. O lote continua bloqueado. Uma etapa de liberação exige tanto o diagnóstico aceito quanto o lote conforme. O MVP termina no parecer local, sem movimentar pagamentos ou publicar dados.

### Dados e transições

O servidor mantém o ciclo de vida. A interface pede transições e exibe o estado confirmado. Os nomes a seguir descrevem a proposta.

| Registro | Dados mínimos | Regra |
|---|---|---|
| Pedido e revisão | `requestId`, projeto, responsável, versão do formato, revisão, objetivo, plano, resumo criptográfico das entradas e do contrato | Alterar entrada, escopo, regra, perfil ou limite cria outra revisão. A anterior fica disponível no histórico. |
| Autorização | Revisão, responsável, instante, escopo, ferramentas e limites concedidos | Vincular à versão armazenada no servidor. Aceitar o desenho do plano e autorizar a execução são decisões distintas. |
| Execução | `runId`, pedido, revisão, estado, pasta, saldo e identificador de repetição | Reservar uma vez por pedido e revisão antes de iniciar trabalho. Repetir a solicitação devolve o registro existente. |
| Tentativa | `taskId`, `attemptId`, papel, início, tempo ativo, tokens, custo e motivo de parada | A retomada conserva consumo e arquivos. Se o uso obrigatório for desconhecido, pausar até recuperar o saldo. |
| Evidência | Execução, revisão, tentativa, critério, versão do verificador, resultado e motivo por chave sintética | Aceitar somente a tentativa ativa e o papel esperado. Uma prova histórica continua consultável sem validar uma nova revisão. |

No piloto, guardar um documento versionado por pedido em um namespace próprio de `kv`. Manter a revisão, a reserva e o resultado no mesmo documento. O código do servidor deve conferir a versão e gravar a reserva numa única operação local, antes de qualquer espera assíncrona. Se for necessário atualizar mais de uma linha, enfileirar o espelho somente após confirmar a transação. Projetar esse registro na lista de Times sem criar outra fila de trabalho.

Ao recuperar uma execução interrompida, conferir a revisão e a tentativa persistidas. Reexecutar somente uma verificação local sem efeitos externos, dentro do saldo restante. Uma ação com resultado desconhecido pede conciliação. O identificador do time atual, baseado em minuto e nome, é insuficiente para distinguir pedidos simultâneos.

### Interface entre painel e servidor

Rotas propostas no serviço de Times. As rotas atuais continuam atendendo os planos existentes. A chave do projeto e o responsável são conferidos no servidor.

| Operação proposta | Efeito esperado |
|---|---|
| `POST /api/teams/requests` | Criar o pedido validado com a primeira revisão. Grafo inválido retorna 400, sem abrir sessão ou criar pasta. |
| `POST /api/teams/requests/:id/revisions` | Comparar a versão de origem e guardar a edição. Retornar 409 se a versão já mudou. |
| `POST /api/teams/requests/:id/authorize` | Registrar a decisão sobre a revisão e os limites apresentados. Uma indicação de aprovação enviada no plano não concede permissão. |
| `POST /api/teams/requests/:id/start` | Conferir autorização, pausa global e versão dos dados. Executar as verificações locais aplicáveis e gravar reserva e evidência na mesma operação. Repetir a solicitação devolve o mesmo resultado. Uma revisão obsoleta retorna 409. |
| `GET /api/teams/requests/:id` | Exibir estado, histórico resumido, validade das evidências e próxima ação. A leitura não muda o estado. |

Usar `Teams.registerRoutes` e compartilhar as regras de validação e aceite entre as entradas do servidor. A rota antiga de criação deve rejeitar o novo modo se faltar a reserva autorizada. Preservar a leitura de times antigos com campos opcionais e testes de compatibilidade. No piloto local, a confirmação documenta uma decisão do operador. Como a CLI e a interface compartilham credenciais da instância, a autenticação independente da pessoa é requisito para a futura operação com agentes reais.

## Ensaio executável sem workspace

O [arquivo SQL](exemplos/pagamentos.sql) contém dados fictícios e uma consulta de leitura. A origem espera um pagamento A de 1.200 centavos e um B de 800. Mesmo com 2.000 centavos no total, um lote pode atribuir o valor errado a cada pagamento. A comparação por chave identifica esse problema.

Na raiz do repositório, executar com Python 3 e SQLite com suporte a funções de janela.

```sh
python3 - <<'PY'
import sqlite3
from pathlib import Path

db = sqlite3.connect(":memory:")
db.execute("PRAGMA query_only = ON")
sql = Path("docs/exemplos/pagamentos.sql").read_text(encoding="utf-8")
rows = db.execute(sql).fetchall()
expected = {
    "saudavel": {},
    "duplicata": {"A": "duplicado"},
    "compensado": {"A": "valor_divergente", "B": "valor_divergente"},
    "chave_extra": {"B": "ausente", "C": "inesperado"},
    "vazio": {"A": "ausente", "B": "ausente"},
}
assert {r[0] for r in rows} == set(expected)
for name, errors in expected.items():
    batch = [r for r in rows if r[0] == name]
    keys = {"A", "B"} | set(errors)
    assert len(batch) == len(keys) and {r[1] for r in batch} == keys
    assert {r[1]: r[5] for r in batch if r[5] != "ok"} == errors
    verdict = "bloqueado" if errors else "conforme"
    assert all(r[6] == verdict for r in batch)
    print(name, verdict, errors)
PY
```

O ensaio SQL cobre cinco amostras com esquema conhecido. Na tela de Times há também amostras de coluna ausente, tipo incompatível, coluna opcional e entrada indisponível. A reconciliação só roda se o esquema passar. Um lote vazio pode ter esquema válido e todos os pagamentos ausentes. Uma entrada indisponível fica sem reconciliação. O piloto usa uma tentativa sem custo por revisão. O gabarito permanece no servidor.

## Plano de implementação

As fases abaixo indicam dependências de entrega. O [backlog](https://github.com/gustocezar/fabrica-agentica-databricks/issues/20) mantém as prioridades originais. O piloto sem gasto pode avançar em paralelo com a correção do orçamento.

| Fase | Itens do backlog | Condição de saída |
|---|---|---|
| 1 · Fundação | #1, #2, #3, #4, #5, #9, #30 | Gasto mensal correto após reinício, falhas de gravação explícitas e plano inválido rejeitado antes de gerar efeitos. Isolamento entre usuários deve ser demonstrado antes de abrir o uso a equipes independentes. |
| 2 · Planejamento | #21, #22, #23, #27 | Pedido sintético com dependências válidas e autorização por revisão. Uma edição exige nova decisão. O catálogo amplo pode evoluir depois. |
| 3 · Execução e acompanhamento | #6, #8, #10, #11, #14, #18, #24, #25, #26 | A tentativa é recuperável e respeita limites. Uma prova inválida bloqueia a próxima etapa. Fila agendada e retomada da mesma execução têm testes distintos. |
| 4 · Engenharia de dados | #7, #12, #13, #29 | Contrato e reconciliação passam nos casos de teste locais. Só depois validar conexão ao Volume e diagnóstico Spark com métricas gravadas. |
| 5 · Revisão e evolução | #15, #16, #17, #19, #28 | Avaliação independente, recuperação de decisões e entrega revisável. Revisão obrigatória indisponível mantém a decisão pendente. |

### Primeira sprint proposta

| Ordem | Mudança pequena | Teste que demonstra a entrega |
|---|---|---|
| A · #4 | Validar o plano bruto e a forma normalizada. Conferir papéis, IDs, referências, autodependências e ciclos. Gerar novo ID no editor sem reutilizar o de uma tarefa ativa. | Excluir T2 de T1, T2 e T3, adicionar outra e verificar unicidade. Um ciclo devolve 400 e cria zero agentes. Um plano válido preserva a ordem. |
| B · #1, em paralelo | Preservar os gastos do mês e o ponto anterior ao início da janela, incluindo sessões encerradas. | Com relógio simulado, US$ 6 no dia 2 e US$ 5 no dia 20 resultam em US$ 11 no mês e US$ 5 no dia, inclusive após recarregar o SQLite. A virada do mês preserva a semana recente. |
| C · #21, #22 e #23, após A | Salvar o plano fixo de pagamentos, registrar a revisão autorizada e reservar o início. | Editar invalida a autorização. Dois pedidos simultâneos para a mesma versão criam uma reserva. Nenhum teste invoca um modelo. |

**Alcance da conferência.** O fluxo implementa a validação local do esquema (#12), a reconciliação por chave (#29) e a prova vinculada à revisão no painel (#10 e #26). A conferência usa dados sintéticos e persiste a tentativa em uma única operação. A retomada de uma reserva anterior reutiliza seu identificador. A comparação opcional usa somente Databricks SQL. Avaliação por agentes, aceite humano de entregas reais, limites para executores externos e implantação no Databricks Apps seguem no roadmap.

**Ativação e reversão.** Oferecer a nova opção de Times apenas em modo local de demonstração. Desativá-la deve impedir novos disparos e manter o histórico legível sem afetar o uso atual. Antes de conectar serviços ou permitir escrita, aplicar a [avaliação do ambiente Databricks](piloto-databricks.md).
