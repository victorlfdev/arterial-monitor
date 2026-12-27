# PressãoViva

Aplicativo para registrar a pressão medida em casa e levar ao médico um relatório que ele consiga usar. Acompanha um servidor pequeno, que você mesmo hospeda, para guardar uma cópia dos dados e sincronizar aparelhos. Cada pessoa da família entra com a própria conta Google e vê só os próprios dados, mais o resumo de quem escolher compartilhar com ela.

O PressãoViva não é um dispositivo médico, não mede a pressão e não faz diagnóstico.

| Parte | Tecnologia |
|---|---|
| `mobile/` | Expo SDK 57, React Native 0.86, TypeScript, SQLite no aparelho |
| `server/` | Node.js 24 (mínimo 22.13), Express, SQLite |
| `data/` | Criada na instalação: `contas.db`, um banco por pessoa em `pessoas/` e cópias em `backups/` |

## O que faz

- Registra pressão, pulso, braço, remédio, sintomas e observações, com data e hora editáveis. No celular, também lê os números do visor por foto; confira sempre antes de salvar.
- Classifica cada medição pelas faixas de consultório da Diretriz Brasileira de Hipertensão 2025 (SBC) e compara a média de casa com 130/80.
- Guia uma semana de medição: 3 medidas de manhã e 3 à noite, por 4 a 6 dias.
- Mostra histórico e gráfico, e gera um relatório em PDF para a consulta.
- Avisa a hora de medir e de tomar os remédios. No Android, o remédio toca como um despertador, em tela cheia e com o aparelho bloqueado, e a dose pode ser marcada ali mesmo. Cada lembrete pode ter dose, dias da semana, último dia e estoque.
- Deixa alguém da família, convidado pela pessoa, acompanhar as doses marcadas.
- Exporta e restaura uma cópia dos dados, e pode pedir a digital ou a senha do aparelho para abrir.
- Acompanha metas e conquistas de constância. Nenhuma depende do valor da pressão.
- Grava e importa medições no Apple Saúde ou no Health Connect, se você conectar.
- Funciona sem internet. Grava primeiro no aparelho e sincroniza depois: medições, lembretes de remédio, doses marcadas, semanas guiadas, pausas e nome.

## Criar o login no Google

O servidor só aceita contas Google de uma lista que você define. Antes de instalar, crie um projeto no [Google Cloud](https://console.cloud.google.com/). É grátis e não precisa de Firebase.

1. Em **Google Auth Platform** (ou APIs e serviços, Tela de consentimento OAuth), configure a tela de consentimento: público **Externo**, nome do app e e-mail de contato. O app só usa nome e e-mail, que não exigem verificação do Google.
2. Enquanto o projeto estiver em **Teste**, só entra quem estiver em **Usuários de teste**. Inclua as pessoas da família ou publique o app. Isso não substitui a lista `ALLOWED_EMAILS` do servidor.
3. Em **Clientes**, crie um cliente do tipo **Aplicativo da Web**. Não precisa de origens nem de endereços de redirecionamento. O ID dele, que termina em `.apps.googleusercontent.com`, vai em dois lugares: `GOOGLE_CLIENT_ID` no servidor e `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` no app. A chave secreta não é usada.
4. No mesmo projeto, crie um cliente do tipo **Android**, com o pacote `com.pressaoarterial.app` e o SHA-1 do certificado que assina o APK. O ID deste cliente não é copiado para lugar nenhum: ele só autoriza o APK.

Para ver o SHA-1 do certificado de um APK pronto:

```bash
apksigner verify --print-certs app.apk
```

O `apksigner` fica em `build-tools/` do Android SDK. Use o valor de `SHA-1 digest`; se o Google pedir com dois-pontos, separe de dois em dois caracteres. Um APK assinado com outra chave, como o de desenvolvimento, precisa de outro cliente Android com o SHA-1 dela. Se faltar, o login no celular falha com `DEVELOPER_ERROR`.

## Instalar o servidor

Precisa de Docker com Compose e de acesso à internet: o servidor busca no Google as chaves que conferem o login. Na pasta do projeto:

1. Prepare a pasta de dados. O servidor roda como usuário comum (UID 1000), não como root:

   ```bash
   mkdir -p data && sudo chown -R 1000:1000 ./data
   ```

2. Crie um arquivo `.env` ao lado do `docker-compose.yml`:

   ```bash
   BP_BIND_ADDR=192.168.0.10
   GOOGLE_CLIENT_ID=123-abc.apps.googleusercontent.com
   ALLOWED_EMAILS=ana@example.com,bia@example.com
   ```

3. Suba e confira:

   ```bash
   docker compose up -d --build
   docker compose ps
   curl http://192.168.0.10:3001/health
   ```

| Variável | Para que serve |
|---|---|
| `BP_BIND_ADDR` | **Obrigatória.** Endereço deste computador em que a API atende: o IP do Tailscale, o da rede local ou `127.0.0.1`. Evite `0.0.0.0`, que abre a API em todas as redes |
| `GOOGLE_CLIENT_ID` | **Obrigatória.** ID do cliente OAuth do tipo Web. O servidor não inicia sem ela |
| `ALLOWED_EMAILS` | **Obrigatória.** E-mails das contas Google que podem entrar, separados por vírgula. Maiúsculas não importam |
| `CORS_ORIGINS` | Só para a versão web do app: origens permitidas, separadas por vírgula. O app no celular não precisa |
| `BACKUP_DAILY`, `BACKUP_KEEP` | Cópia diária (ligada) e quantas manter de cada conta (14) |
| `TRUST_PROXY` | Use `1` atrás de um proxy ou do `cloudflared`. Sem ela, todos os clientes dividem o mesmo limite, e um estranho pode bloquear o seu acesso. Sem proxy na frente, deixe vazia |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS` | Limite de requisições por endereço IP. O login tem outro, fixo: 20 tentativas a cada 15 minutos |

O servidor fala HTTP, sem criptografia. Use pelo Tailscale ou na rede de casa. Para expor à internet, coloque na frente um proxy com HTTPS e defina `TRUST_PROXY=1`.

Com um domínio na Cloudflare, use [deploy/cloudflared/docker-compose.yml](deploy/cloudflared/docker-compose.yml): ele sobe a API e um túnel próprio, sem abrir porta no computador. As instruções estão no início do arquivo. A Cloudflare termina o HTTPS, então tecnicamente consegue ver os dados.

Sem Docker: `cd server && npm ci && npm start`, com as variáveis de `server/.env.example`.

### Autorizar ou retirar alguém

Edite `ALLOWED_EMAILS` no `.env` e rode `docker compose up -d`. Quem estiver em um projeto do Google em modo de teste também precisa entrar em **Usuários de teste**.

Quem sai da lista perde o acesso na hora em que o servidor reinicia, em todos os aparelhos. Os dados dela continuam no servidor e voltam se ela for autorizada de novo e entrar com a mesma conta Google. Enquanto ela estiver fora da lista, ninguém vê o resumo que ela compartilhava.

Se um celular for perdido, encerre a sessão dele em outro aparelho da mesma conta: Ajustes, Mais opções, Conta, Aparelhos conectados. Para encerrar todas de uma vez, retire o e-mail, rode `docker compose up -d`, coloque de volta e rode outra vez. A pessoa entra de novo nos aparelhos que ainda usa.

### Excluir uma conta

A própria pessoa exclui, em Ajustes, Mais opções, no fim de "Conta e sincronização". O servidor apaga na hora `data/pessoas/ID`, `data/backups/ID`, a conta, as sessões e os compartilhamentos, e não há como desfazer. Se ela entrar de novo, ganha uma conta nova e vazia.

O e-mail e o nome dela continuam nas cópias antigas de `contas.db`, em `data/backups/contas/`, até o rodízio de cada tipo (`BACKUP_KEEP`). As cópias `antes-da-migracao` não entram no rodízio: apague à mão as que não quiser guardar. O servidor também não alcança cópias que você levou para outro lugar.

### Atualizar

Atualize o servidor antes do app. Pare com `docker compose down`, copie a pasta `data` para fora do projeto, baixe a versão nova e suba com `docker compose up -d --build`. `contas.db` é migrado quando o servidor inicia, e o banco de cada pessoa, no primeiro acesso dela. Antes, o servidor faz uma cópia em `data/backups/contas/` ou `data/backups/ID/`, com `antes-da-migracao` no nome. Se a migração falhar, o banco fica como estava e o log diz o motivo.

A versão 2.1.0 passou a sincronizar lembretes, doses, semanas, pausas e nome. O app 2.0.0 continua sincronizando só as medições com ela, e o app novo faz o mesmo com um servidor antigo até ele ser atualizado.

A versão 2.2.0 acrescentou os planos dos lembretes, as doses puladas, os dados pessoais, a família, a lista de sessões e a exclusão da conta. Ela migra só `contas.db`: ninguém precisa entrar de novo, e os apps 2.0.0 e 2.1.0 continuam sincronizando.

A versão 2.3.0 passou a sincronizar o sexo informado em Meus dados. Ela não migra nenhum banco, e os apps anteriores continuam sincronizando.

A versão 2.4.0 passou a sincronizar os remédios tomados a cada tantos dias e os tomados só se necessário. Ela não migra nenhum banco, e os apps anteriores continuam sincronizando.

### Voltar a uma versão antiga

Para voltar da 2.2.0 para a 2.1.0, com o servidor parado, siga [Restaurar as contas](#restaurar-as-contas) com a cópia `contas-antes-da-migracao-v1` mais recente. Os bancos das pessoas não mudaram e ficam como estão. Quem criou a conta depois da atualização ganha outra, vazia, ao entrar.

Para voltar a uma versão anterior à 2.1.0, é preciso trocar também o banco de cada pessoa. Um servidor antigo não abre um banco já migrado: a pessoa recebe erro até o banco dela ser trocado. Com o servidor parado, siga [Restaurar uma pessoa](#restaurar-uma-pessoa) para cada conta já migrada, usando a cópia `antes-da-migracao` mais recente, e só então suba a versão antiga. Quem entrou pela primeira vez na versão nova não tem essa cópia: mova o `readings.db` dela para fora de `data`, e o servidor cria um banco vazio. Nos dois casos, os celulares reenviam as medições que ainda têm.

### Se você usava a versão com código de acesso

O servidor começa vazio. `API_TOKEN` não existe mais, e o `data/readings.db` antigo é ignorado, mas não é apagado. Cópias antigas soltas em `data/backups/` também ficam como estão. Guarde esses arquivos se quiser o histórico: as medições que estão no celular sobem quando a pessoa entra e confirma que são dela.

## Backup e restauração

O servidor confere de hora em hora e copia cada banco cuja última cópia diária tem mais de 24 horas. Para uma cópia de todos na hora, com o servidor ligado:

```bash
docker compose exec bp-api npm run backup
```

| Pasta | Conteúdo |
|---|---|
| `data/contas.db` | Contas, sessões e compartilhamentos |
| `data/pessoas/ID/readings.db` | Medições, lembretes, planos, ciclos, doses tomadas e puladas, remédios se necessário e suas tomadas, semanas, pausas e dados pessoais de uma pessoa |
| `data/backups/contas/` | Cópias de `contas.db`, sem as sessões nem os compartilhamentos |
| `data/backups/ID/` | Cópias do banco dessa pessoa |

As cópias ficam no mesmo disco dos bancos. Leve algumas para outro lugar. Guarde sempre `contas.db` junto: é ele que diz de quem é cada pasta.

### Restaurar uma pessoa

Descubra o ID dela. O comando mostra ID, e-mail e nome de cada conta:

```bash
docker compose exec bp-api npm run --silent contas
```

Depois, com o ID e o nome da cópia escolhida:

```bash
ID=cole-aqui-o-id
docker compose down
sudo cp -a data ../data-antes-de-restaurar
sudo mkdir -p data/pessoas/$ID
sudo rm -f data/pessoas/$ID/readings.db-wal data/pessoas/$ID/readings.db-shm
sudo cp data/backups/$ID/NOME-DA-COPIA.db data/pessoas/$ID/readings.db
sudo chown -R 1000:1000 ./data
docker compose up -d
```

Confira o ID antes de copiar: a cópia de uma pessoa na pasta de outra mistura os dados das duas. No próximo sync, os aparelhos dela percebem que o banco mudou e reenviam o que falta. O que foi excluído depois da cópia pode reaparecer. As outras pessoas não são afetadas.

### Restaurar as contas

Só é preciso se `contas.db` se perder ou estragar. Sem ele, cada pessoa ganharia uma conta nova e vazia ao entrar. Com o servidor parado, copie `data/backups/contas/NOME-DA-COPIA.db` para `data/contas.db`, apague `data/contas.db-wal` e `data/contas.db-shm`, acerte o dono com `chown` e suba. Todos precisam entrar de novo e refazer os compartilhamentos: a cópia não os guarda, para não devolver um acesso já retirado. Os dados continuam nas pastas. Uma conta excluída depois da cópia reaparece vazia.

## Instalar o app

```bash
cd mobile
npm ci
cp .env.example .env    # ajuste EXPO_PUBLIC_SERVER_URL e EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
npx expo run:android
```

O login com Google funciona só no Android. Sem entrar, o app funciona normalmente e guarda tudo no aparelho. Detalhes em [mobile/README.md](mobile/README.md).

### Endereço do servidor

O app usa, nesta ordem:

1. o endereço salvo em Ajustes, Mais opções, Conta, Servidor (avançado);
2. `EXPO_PUBLIC_SERVER_URL`, lida quando o app é compilado;
3. um endereço fixo em `mobile/src/constants/server.ts`, que é particular e não serve para outras instalações.

Defina `EXPO_PUBLIC_SERVER_URL` antes de compilar. No celular, `localhost` é o próprio celular: use o IP ou o nome do computador com a API. Para trocar de servidor, saia da conta antes.

## API de sincronização

Todas as rotas de `/api`, menos o login, exigem `Authorization: Bearer` com o token da sessão e só alcançam o banco da conta dela. A única exceção é o resumo de `/api/family`, que exige um convite aceito.

| Rota | O que faz |
|---|---|
| `POST /api/auth/google` | Entra: `{ id_token, device_name }` devolve o token da sessão e a conta. A única sem sessão |
| `GET /api/sync`, `POST /api/sync` | Medições. Uma edição feita sobre uma versão antiga volta como conflito |
| `GET /api/items`, `POST /api/items` | Nome, dados pessoais, lembretes com seus planos e ciclos, doses tomadas e puladas, remédios se necessário e suas tomadas, semanas e pausas. Vale a última gravação que chega, e uma exclusão guarda só a marca |
| `GET /api/account`, `DELETE /api/account` | Mostra a conta ou a exclui, com `{ email }` igual ao dela |
| `GET /api/account/sessions`, `DELETE /api/account/sessions/:id` | Lista os aparelhos conectados e encerra um deles. `last_used_at` é atualizado uma vez por dia |
| `POST /api/auth/logout` | Encerra a sessão atual |
| `GET /api/family` | Com quem a pessoa compartilha (`sharing`) e quem ela acompanha (`following`) |
| `POST /api/family` | Convida: `{ email, share_names, share_readings }`. Repetir devolve o convite que existe |
| `PATCH /api/family/:id` | Quem compartilha muda `share_names` ou `share_readings` |
| `POST /api/family/:id/accept` | A pessoa convidada aceita |
| `DELETE /api/family/:id` | Qualquer um dos dois desfaz, e o acesso termina na hora |
| `GET /api/family/:id/summary` | Resumo, só para quem aceitou: lembretes ligados, doses marcadas dos últimos 3 dias e última medição |
| `/api/medications` | Lista de nomes de remédio para escolher: `GET`, `POST`, `PUT` e `DELETE` |
| `/api/readings` | Medições por REST, com filtros e `/stats`. O app não usa: ele sincroniza por `/api/sync` |

`GET /health` fica fora de `/api`, não exige sessão e diz se o banco responde.

O resumo nunca traz motivos, sintomas, observações nem remédios se necessário, e tomar um deles não muda o `updated_at`. Cada lembrete traz `every_days` e `cycle_start`, nulos se ele não for a cada tantos dias. Sem `share_names`, o nome dos remédios vem nulo; sem `share_readings`, os valores da pressão. Como o servidor não sabe o fuso do aparelho, as doses podem incluir um dia a mais.

`/api/sync` e `/api/items` usam o mesmo `database_id` e o mesmo contador de revisão. O `GET` recebe `after` e `limit` (até 500 por página), e o `POST`, até 100 alterações. Se o `database_id` enviado não for o do banco, a resposta é 409 e nada é gravado.

## Testes

```bash
(cd server && npm ci && npm test)
(cd mobile && npm ci && npm test && npm run typecheck && npm run lint)
```

O CI (`.github/workflows/ci.yml`) roda isso em Node 24, monta a imagem Docker e gera o pacote JavaScript do app para Android, sem compilar o APK. Os testes dos módulos em Kotlin não estão no CI: veja [mobile/README.md](mobile/README.md).

Quem altera o código, pessoa ou IA, encontra as regras em [AGENTS.md](AGENTS.md), [mobile/AGENTS.md](mobile/AGENTS.md) e [server/AGENTS.md](server/AGENTS.md).

## Limites

- O login é só com Google e só no Android. Não há senha nem código por e-mail.
- Cada pessoa vê só os próprios dados. Quem ela convidar vê apenas um resumo, sem poder alterar nada. O convite é para um e-mail que já esteja em `ALLOWED_EMAILS`, com até 10 pessoas por conta, e o servidor não avisa ninguém: ele aparece no app da pessoa convidada.
- Quem administra o servidor consegue ler os bancos e as cópias de todos.
- Uma sessão termina ao sair, ao ser encerrada em outro aparelho, ao excluir a conta, ao retirar o e-mail da lista ou após 180 dias sem uso.
- Para entrar, o servidor precisa alcançar o Google. Quem já entrou continua sincronizando sem isso.
- Lembretes de remédio, doses marcadas, semanas guiadas, pausas e nome só sincronizam com app e servidor 2.1.0 ou mais novos. Planos dos lembretes, doses puladas e dados pessoais, só a partir da 2.2.0; o sexo, só com o servidor 2.3.0; os remédios a cada tantos dias e os se necessário, só com o servidor 2.4.0. Se dois aparelhos mudarem o mesmo item, vale a última alteração que chegar ao servidor.
- Ligar ou desligar um lembrete de remédio vale para todos os aparelhos da pessoa. Os lembretes de medir são de cada aparelho.
- No Android 12, se os lembretes atrasarem, abra Ajustes, Mais opções, "Alarmes e avisos", e permita os alarmes na hora exata. Do Android 13 em diante, a permissão já vem concedida (`USE_EXACT_ALARM`). A Play Store restringe essa permissão: reveja isso antes de publicar o app lá. O mesmo vale para a tela cheia (`USE_FULL_SCREEN_INTENT`), que exige declarar o app como despertador, e para o pedido de bateria sem restrição (`REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`).
- Uma dose marcada até as 4h conta para o dia anterior, porque pertence à noite que passou.
- O banco não é criptografado pelo app nem pelo servidor. A proteção é a do aparelho, do disco e da rede.
- No navegador não há lembretes, leitura por foto nem app de saúde.
- Sem a permissão de histórico do Health Connect, só os últimos 30 dias podem ser importados.
- Os testes simulam os módulos nativos. Entrega de avisos, câmera e apps de saúde precisam ser conferidos em um aparelho.

A [revisão de outubro de 2026](REVIEW_2026-10-28.md) é um registro histórico da versão anterior.

## Licença

MIT
