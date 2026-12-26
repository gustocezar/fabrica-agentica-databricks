# Fábrica Agêntica · RC1 · revisão 2 para teste final

Este roteiro registra o pacote histórico RC1 revisão 2. Para testar a revisão atual do PR #58, siga o [harness do piloto](harness-power-bi.md#bootstrap-local-copilot-e-ci), a [matriz de evolução PBIP](matriz-fidelidade-power-bi.md#evolução-sintética-do-indicador-de-mês-anterior) e o [playbook](playbook-v1.md#alterar-e-homologar-um-pbip).

No ZIP de teste, o manifesto em `validacao/manifesto-sintetico.json` registra nove gates aprovados na cópia limpa. O ambiente local pulou dois grupos de testes que dependem de tmux.

## 1. Executar a prova sintética

Pré-requisitos: Git, Node.js 24 LTS, npm e Python 3.10+ com SQLite. No Linux, use `npm run bootstrap -- --with-browser-deps` se as bibliotecas do Chromium ainda precisarem ser instaladas.

```sh
npm run bootstrap
npm run doctor
npm run verify
```

No VS Code, a tarefa **Fábrica: pagamentos em checkout limpo** executa a mesma sequência. Se a porta padrão estiver em uso, o doctor informa outra porta candidata. `npm run verify` inicia uma instância isolada e gera um manifesto em `.fabrica/evidencias/`.

No ZIP de teste, a pasta `demo/` contém a demonstração com pagamentos fictícios. No checkout Git, `npm run verify` gera a demonstração de filtros em `.fabrica/evidencias/`.

- Abra `demo/painel-offline.html` com a rede desativada.
- Para abrir o build React, entre em `demo/react`, execute `python3 -m http.server 0 --bind 127.0.0.1` e use o endereço mostrado no terminal.
- Confirme **20 BRL** e **25,05 BRL**, diferença de **5,05 BRL** e variação de **25,25%**.
- Alterne os dois períodos e os modelos Executivo, Operacional, Reconciliação e Linhagem.
- Abra **Apresentação** e use **Modelo de apresentação** para alternar entre Executiva, Mista, Técnica, Storytelling do indicador e Diagnóstico e exceções.
- No storytelling, informe meta de 24 BRL para o segundo recorte e confira **Meta atingida**. Em seguida, use 30 BRL e confira **Meta não atingida**. Alterne o foco entre resultado e risco.
- Em Diagnóstico e exceções, o limiar de 20% sinaliza a variação de 25,25%. Com limiar de 30%, o caso sai da lista. Essa sinalização compara dois recortes. Uma análise estatística de outliers exige histórico.
- Abra também `demo/galeria-filtros-cruzados.html` para selecionar um grupo no gráfico e observar a tabela e os indicadores. A prova automatizada usa essa segunda fixture com mais de um grupo e confirma que clicar no ECharts filtra os indicadores e a tabela em React e HTML.

## 2. Homologar no ambiente de trabalho

1. Execute com a conta corporativa e confirme o perfil do Databricks e o warehouse autorizados. Mantenha PBIX, PBIT, plano e evidências fora desta pasta e de qualquer repositório.
2. Escolha uma medida e dois recortes. Registre versão da fórmula, filtros, identidade, unidade e atualização do Power BI. Confirme fonte, coluna e transformações de Power Query no Unity Catalog.
3. Use uma consulta de leitura no warehouse para cada recorte aprovado. Registre a evidência de linhagem e compare com o valor de referência do Power BI no mesmo contexto.
4. Use `npm run homologar` para registrar os casos. Ele reconcilia as evidências coletadas e mantém os casos pendentes ou divergentes na matriz. O comando não abre conexões.
5. Quando ambos estiverem homologados, use `npm run exportar-galeria` conforme o [guia do harness](harness-power-bi.md#galeria-html-e-react). Exporte apenas recortes autorizados. Teste os filtros e os valores no HTML e no React e registre o aceite localmente.

## Critérios de aceite

| Critério | Evidência esperada |
| --- | --- |
| Bootstrap, doctor e verify | Manifesto sintético com os nove gates aprovados. |
| Identidade e Unity Catalog | Perfil, warehouse, coluna e linhagem confirmados no ambiente autorizado. |
| Paridade dos dois recortes | Duas referências Power BI e dois resultados Databricks concordantes no mesmo contexto. |
| HTML e React | Mesmo valor, diferença e filtros. HTML executa sem rede. |
| Proteção da entrega | PBIT, valores reais, consultas e evidências permanecem na pasta corporativa privada. |

O aceite corporativo permanece pendente até a execução no ambiente autorizado.
