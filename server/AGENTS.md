# PressãoViva, contexto do servidor

API em Node.js 24 (mínimo 22.13), Express 4 e `sqlite3`, em JavaScript (CommonJS), sem compilação. Regras gerais em [../AGENTS.md](../AGENTS.md); variáveis, rotas, backup e restauração em [../README.md](../README.md).

## Estrutura

- `src/index.js`: monta o app, a ordem dos middlewares e o desligamento. Só abre a porta quando executado direto; os testes importam o app.
- `src/config.js`: lê e valida as variáveis de ambiente. A exceção é `DATA_DIR`, lida em `src/db/database.js`.
- `src/routes`: HTTP. `src/db`: SQL e regras de dados. `src/utils`: validação, datas e protocolo de sync.
- `src/scripts`: `npm run backup` e `npm run contas`. Abrem conexão própria, sem criar nem migrar bancos, porque rodam com o servidor ligado.

## Dados

- **Um banco por pessoa** (`pessoas/ID/readings.db`) e um de contas (`contas.db`). As rotas chegam aos dados da pessoa só por `req.db`, criado em `requireSession`. A única leitura do banco de outra conta é o resumo em `src/db/family.js`, que confere o convite antes e depois de ler.
- `personDb(id)` recebe só o `id` vindo de `contas.db`, nunca um valor do cliente: ele vira nome de pasta.
- **Use sempre `read()` ou `write()`**, nunca a conexão direta: ela é uma só por banco, e um comando fora da fila cairia dentro da transação de outra requisição. `write()` já abre a transação. Não chame `read()` nem `write()` do mesmo banco dentro de um deles: trava.
- Responda ao cliente só depois que `write()` resolver.
- **Revisão**: toda gravação de medição ou item usa `nextRevision()`, um contador único por banco. Sem isso, os outros aparelhos não veem a mudança. O que já está igual não ganha revisão nova.
- Excluir uma medição grava `deleted_at`; excluir um item deixa a linha com `data` nulo. Não apague essas linhas: é assim que os outros aparelhos ficam sabendo.
- **Migrações** (`src/db/migrations.js`): a posição na lista é a versão. Acrescente ao fim de `MIGRATIONS` ou `ACCOUNT_MIGRATIONS` e nunca altere as publicadas. A cópia antes da migração e a transação já são feitas por `migrate()`. Um servidor antigo não abre um banco migrado: explique a volta no README.
- As cópias trocam o `database_id`, para os aparelhos reenviarem o que falta depois de uma restauração. A de `contas.db` sai sem sessões nem vínculos de família.
- **Itens** (`src/utils/item-validation.js`): todo campo é obrigatório e nenhum outro é aceito. Os tipos publicados não mudam.

## Rotas

- Todo handler assíncrono vai dentro de `asyncRoute()`: o Express 4 não captura rejeições.
- Erro para o cliente é `HttpError(status, mensagem, code)`, com mensagem em português pronta para mostrar. O app decide pelo `code`: não mude os que existem.
- Rota nova em `/api` entra depois de `requireSession`. Na família, quem não é parte do vínculo recebe 404, igual a um id que não existe.
- `/api/sync` e `/api/items` são a sincronização do app. `/api/readings` é a API REST de medições, que o app não usa, mas precisa gravar do mesmo jeito.

## Privacidade

- Nada de valor de pressão, nome de remédio, e-mail, token ou query string no log. O log de requisições já corta o IP e a query.
- Do token de sessão, só o SHA-256 é gravado. O erro da biblioteca do Google traz o token inteiro: não o registre.
- Quem sai de `ALLOWED_EMAILS` perde o acesso ao reiniciar: confira `isAllowed` também em caminhos novos.

## Testes

- `npm test` roda os `*.test.js` ao lado do código, em `src/`. O CI usa `npm run test:coverage`, que falha abaixo do mínimo de `jest.config.js`.
- Use `loadApp()`, `signIn()` e `cleanup()` de `test/helpers.js`: app real, pasta temporária e sessão sem o Google.
- Sem `DATA_DIR`, o servidor e os scripts usam `../data`, que pode ser a de verdade. Para rodar à mão, defina uma pasta temporária; `test/create-session.js` cria a sessão.
