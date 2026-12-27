# PressãoViva, guia para agentes

App para registrar a pressão medida em casa, com um servidor pequeno para cópia e sincronização. Dados de saúde de pessoas reais: perder ou misturar dados é o pior erro possível aqui.

| Pasta | O que é | Leia antes de mexer |
|---|---|---|
| `mobile/` | App em Expo, React Native e TypeScript, com dois módulos nativos em Kotlin | [mobile/AGENTS.md](mobile/AGENTS.md) |
| `server/` | API em Node.js, Express e SQLite, em JavaScript (CommonJS) | [server/AGENTS.md](server/AGENTS.md) |
| `deploy/cloudflared/` | Compose para publicar a API por um túnel | O início do arquivo |
| `data/` | Bancos de verdade, fora do Git. Pode não existir | Nunca leia, altere nem use em teste |

Instalação, operação e rotas da API: [README.md](README.md). `REVIEW_2026-10-28.md` e `mobile/AUDIT_23_09.md` são históricos e não descrevem o código atual.

Não há `package.json` na raiz: rode cada comando dentro de `mobile/` ou de `server/`.

## Verificar

```bash
(cd server && npm ci && npm test)
(cd mobile && npm ci && npm test && npm run typecheck && npm run lint)
```

- Os testes de contrato (`mobile/src/services/__tests__/contract.test.js`) ligam o app ao servidor real. Sem `npm ci` em `server/`, são pulados fora do CI. Mudou o servidor ou o sync: rode os testes dos dois lados.
- O CI não roda os testes Kotlin de `mobile/modules`. O comando está em `mobile/AGENTS.md`.
- Os módulos nativos são simulados nos testes. Avisos, câmera, login e aparência só se confirmam em um aparelho: diga o que não foi conferido.

## Mudar o que o app e o servidor trocam

O servidor é atualizado antes do app, e há apps antigos em uso. Os dois lados precisam continuar funcionando com a versão anterior do outro.

- Não mude nem acrescente campos a um tipo de item já publicado: o servidor exige todos os campos e recusa os que não conhece, e um app antigo apagaria o campo novo ao regravar o item. Dado novo vira um tipo novo, como `cycle` ao lado de `plan`.
- Um tipo novo entra em `server/src/utils/item-validation.js`, em `ITEM_KINDS` e `NEWER_KINDS` (`mobile/src/services/local-items.ts`), em `ITEM_RULES` (`mobile/src/services/api.ts`) e no teste de contrato. Se for privado, exclua-o também do `updated_at` do resumo da família (`server/src/db/family.js`).
- Migrações publicadas não mudam, nem no app nem no servidor: acrescente outra.

## Convenções

- Interface, mensagens de erro, comentários e documentação em português do Brasil, com frases curtas. Nomes no código em inglês; as exceções que já existem (nomes de rota, `contas.db`) ficam.
- Commits em inglês, no formato `feat(mobile): ...`, `fix(server): ...`. Trabalhe em um branch, com PR para `main`; título do PR em português.
- Faça commit, push, publicação ou atualização de servidor só quando a pessoa pedir.
- Versão do app: `version` e `versionCode` em `mobile/app.json`, `version` em `mobile/package.json` e no `package-lock.json`, em um commit próprio. A do servidor fica em `server/package.json` e no `package-lock.json`, e não acompanha a do app.
- Nunca coloque no Git `.env`, chaves de assinatura, tokens, e-mails de pessoas ou dados de saúde.
- Mudou um comportamento: atualize no mesmo trabalho o documento que o descreve. Regras de código ficam em `AGENTS.md`, produto em `mobile/PRODUCT.md`, visual em `mobile/DESIGN.md`, instalação e API em `README.md`.
