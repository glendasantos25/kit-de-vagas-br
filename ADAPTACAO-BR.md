# Adaptação BR: dados e negócios, júnior/pleno, só remoto

Esta é uma cópia adaptada, para uso pessoal e sem fins comerciais, do [Kit de Vagas](https://github.com/Decision-Brief/kit-de-vagas) de Felipe Ribeiro (Decision Brief). A licença original (PolyForm Noncommercial 1.0.0) continua valendo e está no arquivo `LICENSE`.

Required Notice: Copyright (c) 2026 Felipe Ribeiro (https://decision-brief.com)

## O que mudou em relação ao original

| Tema | Original | Adaptação |
|---|---|---|
| Júnior | Toda vaga com "júnior", "jr" ou "assistente" no título era descartada | Júnior é um nível como os outros. Só estágio, trainee e aprendiz saem sempre |
| Nível | Um nível só (pleno, sênior ou lead), que apenas somava pontos | Vários níveis (padrão: `junior,pleno`). Se o título informa um nível fora dos escolhidos, a vaga sai. Se o título não informa nível, a vaga entra com o aviso "nível não informado" |
| Área | Dados = engenharia, ciência de dados e análise, e excluía títulos com "customer" ou "marketing" | Nova área `dados-negocio`: análise de dados, BI, governança e qualidade de dados, indicadores, analytics engineering, Analista de Negócios, Business Analyst, planejamento, operações, RevOps, CS Ops e CRM. Ciência de dados e vendas ficam de fora |
| Gupy | 6 buscas de dados | 16 buscas: analista de dados, BI, Power BI, governança, qualidade de dados, indicadores, negócios, planejamento, operações, RevOps, CRM etc. |
| Modalidade | Sem filtro | `modalidade remoto` (padrão): vaga que se declara híbrida ou presencial sai. Sem modalidade informada, entra com -10 pontos e o aviso "confira se é remota" |
| Feeds remotos internacionais (Remotive, RemoteOK, We Work Remotely) | Ligados | Desligados por padrão, para focar no Brasil. Liga com `config-set remotas sim` |
| Windows | Achava só alguns caminhos do Chrome/Edge | Procura também o Chrome instalado só para o usuário e o Edge em `Program Files`, e monta o endereço do arquivo do jeito que o Windows espera |

## Novos ajustes pelo comando

```
node scripts/kit.mjs config-set areas dados-negocio
node scripts/kit.mjs config-set nivel junior,pleno
node scripts/kit.mjs config-set modalidade remoto      (ou: qualquer)
node scripts/kit.mjs config-set remotas nao            (ou: sim)
node scripts/kit.mjs config-set gupy sim               (ou: nao)
```

Tudo isso também dá para fazer pelo menu do `/vagas:inicio`, em "Ver ou ajustar meu perfil".

## Onde mexer para ajustar a busca

`data/areas.json` → bloco `dados-negocio`:
- `titulosAlvo`: os cargos que contam e quantos pontos valem
- `excluir`: palavras que tiram a vaga da lista
- `gupy`: os termos pesquisados na Gupy

Bloco `comum`:
- `niveis`: como cada nível é reconhecido no título
- `estagio`: o que é sempre descartado
- `naoRemoto` e `remoto`: como a modalidade é reconhecida

## Limites que continuam

- O kit só vê as fontes da lista (Gupy, Greenhouse, Lever, Ashby e Workable) e as empresas cadastradas, não o mercado inteiro.
- A Gupy não tem API pública. A rota usada pode mudar, e os termos de uso da Gupy restringem a cópia automatizada. A decisão de deixar essa fonte ligada é sua.
- O nível é lido só do título. "Especialista" conta como sênior.

## Testes

`node --test tests/kit.test.mjs tests/jornadas.test.mjs` → 34 testes passam, inclusive os novos da adaptação.
