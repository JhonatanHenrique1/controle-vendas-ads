# Controle de Vendas e Ads

Eu administro lojas de calçados em mais de um marketplace. Cada um tem o seu painel, com nomes e períodos diferentes, e eu juntava tudo à mão para responder perguntas simples: quanto cada loja vendeu, quanto gastou em anúncio e se sobrou lucro.

Fiz este programa para ter essas respostas em um lugar só. Eu lanço os totais de cada loja, por mês ou por dia, e ele calcula os indicadores, compara com o período anterior e gera o relatório em PDF que eu mando para o cliente. Também tem um precificador, que mostra para onde vai o preço de cada produto: custo, comissão, imposto, frete, anúncio e lucro.

Os dados ficam no computador. O programa não acessa a internet nem se conecta às contas dos marketplaces.

Desenvolvi este projeto para uso próprio, com apoio de IA.

**[Abrir a demonstração no navegador](https://jhonatanhenrique1.github.io/controle-vendas-ads/)**. Ela usa dados inventados e a data fixa de 31/12/2026. Fica melhor no computador.

## Telas

As lojas, os produtos e os valores dos prints são inventados.

![Tela inicial com o resumo de duas lojas](docs/prints/inicio.png)

![Mês de uma loja, com indicadores e projeção](docs/prints/mensal.png)

![Gráfico de faturamento e Ads por par nos últimos 12 meses](docs/prints/grafico.png)

![Precificador com a divisão do preço de cada produto](docs/prints/precificador.png)

## O que ele calcula

| Indicador | Conta |
| --- | --- |
| Pares por dia | pares ÷ dias encerrados do mês |
| Ticket médio por par | faturamento ÷ pares |
| Ads por par | gasto em Ads ÷ pares |
| Retorno s/ Ads (ROAS geral) | faturamento ÷ gasto em Ads |
| Ads em % do faturamento (TACOS) | gasto em Ads ÷ faturamento |
| Lucro estimado | faturamento × margem média do Precificador − gasto em Ads |

O retorno usa todo o faturamento da loja, e não só as vendas que vieram de anúncio. Por isso o programa não calcula ACOS.

No mês em andamento, a comparação usa a parte proporcional do mês anterior e aparece com o sinal ≈, porque é uma estimativa.

## Tecnologias

- React e TypeScript nas telas, com Vite
- Tauri (Rust) para virar programa de Windows, gravar os backups e salvar os PDFs
- JavaScript puro no Precificador, que nasceu como um projeto separado e roda dentro do programa
- jsPDF nos relatórios
- Vitest, o test runner do Node e `cargo test` nos testes

Os valores em dinheiro das vendas são guardados em centavos, como números inteiros, e as divisões usam frações exatas. O arredondamento só acontece na hora de mostrar.

## Como rodar

Precisa do Node 24.

```
npm install
npm run dev
```

Abra http://127.0.0.1:5186. O programa começa vazio. Para ver com dados inventados:

1. No menu Backup, importe `docs/exemplo/vendas.json` e escolha dezembro de 2026.
2. No Precificador, abra Backup e restaure `docs/exemplo/precificador.json`.

A demonstração é gerada com `npm run demo`, na pasta `dist-demo`.

Para gerar o instalador do Windows, instale também o Rust e rode:

```
npm run installer
```

Os testes rodam com `npm run check`. Sem o Rust, use `npm test` e `npm run test:pricing`.

## Pastas

```
src/domain        contas e regras, sem tela
src/storage       gravação, backup e importação
src/reports       relatórios em PDF
src/components    telas
src/ui            hooks e textos das telas
precificador      página do Precificador e seus testes
src-tauri         parte em Rust: arquivos, backups e janela
docs/exemplo      dados inventados para testar
```

## O que ainda falta

- Importar o relatório de vendas direto dos marketplaces. Hoje eu digito os totais.
- Dividir `worksheet.js` e `WorkspaceApp.tsx`, que ainda são grandes.
- Passar o Precificador para React, como o resto do programa.
- Assinar o instalador. Sem assinatura, o Windows mostra um aviso ao instalar.
- Testar fora do Windows.
