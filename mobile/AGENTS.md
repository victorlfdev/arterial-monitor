# PressãoViva, contexto do app (Expo SDK 57)

App para registrar a pressão medida em casa e gerar um relatório para o médico. Produto em `PRODUCT.md`, visual em `DESIGN.md`, comandos em `README.md`. Regras gerais e as de compatibilidade com o servidor em `../AGENTS.md`. `AUDIT_23_09.md` e `../REVIEW_2026-10-28.md` são históricos: não descrevem o código atual.

## Regras que não se negociam

- Nunca premiar valor de pressão, sugerir remédio ou dose, nem diagnosticar.
- Nenhum dado fictício, "em breve" ou promessa de privacidade que o código não cumpre.
- Notificações nunca mostram valores de pressão.
- Interface em português do Brasil, simples. Plurais certos ("1 medição", "2 medições").

## Estrutura

- `src/app`: rotas do Expo Router. 4 abas, definidas em `src/components/tabs.ts`: Hoje `(home)`, Remédios `(remedios)`, Histórico `(graficos)`, Ajustes `(profile)`. Só `(home)` tem `index`: as outras telas iniciais têm nome próprio (`/remedios`, `/historico`, `/ajustes`), senão duas abas disputam a rota `/`.
- `src/components/ui`: componentes compartilhados. Os de uma só área ficam em `src/components/<área>`.
- `src/store/useAppStore.ts`: estado e ações (Zustand). As ações rejeitam com mensagem em português pronta para mostrar.
- `src/services`: contas, banco local, sync, API, notificações, app de saúde, foto e relatório.
- `src/lib`: regras puras, sem React nem acesso a disco.
- `modules/alarme`: módulo nativo Android (Kotlin) do alarme em tela cheia e do widget. `core/` é a lógica pura, com testes JUnit.
- `modules/visor`: módulo nativo Android que lê a foto do visor. O ML Kit acha os rótulos SYS/DIA/PUL; os dígitos são lidos por dois caminhos independentes, os segmentos um a um e uma rede (PP-OCRv5, no próprio app, sem internet). `core/` é a lógica pura, com testes JUnit. `src/services/ocr.ts` lê a mesma foto várias vezes e `combineReadings()` só aceita o número que se repete. Na dúvida, o campo fica vazio.
- `index.js`: entrada do app. Define as tarefas de segundo plano (enviar os dados e conferir a família) antes do Expo Router.
- `src/theme`: tokens. `src/types.ts`: tipos do domínio.

Todo o código do app é TypeScript, sem `any` gratuito. Arquivos novos em `kebab-case`, componentes em `PascalCase`, constantes em `UPPER_SNAKE_CASE`.

## Testes

- Ficam em pastas `__tests__`, com nome `*.test.js`: o Jest só coleta esse padrão.
- **Nunca dentro de `src/app`**: o Expo Router trataria o arquivo como rota. Testes de tela vão em `src/__tests__`.
- Os de dados usam SQLite real em memória (`src/services/__tests__/support`).
- Antes de entregar: `npm test`, `npm run typecheck`, `npm run lint`. O CI não roda os testes Kotlin: se mudou `modules/`, rode também `./gradlew :alarme:testReleaseUnitTest :visor:testReleaseUnitTest` em `android/`. Precisa do JDK 17 e do Android SDK; se a pasta não existir, crie-a com `npx expo prebuild --platform android`.
- Teste de uso em um aparelho: `scripts/device.py`, e como fazê-lo depressa em `README.md`, "Testar em um aparelho". Só no app de teste, e só quando a pessoa pedir.

## Dados

- **Local primeiro.** A medição é gravada no SQLite do aparelho e só então confirmada na tela; o sync roda em segundo plano. As ações do store que gravam já o disparam.
- **Um arquivo SQLite por conta.** `src/services/account-files.ts` guarda no AsyncStorage qual arquivo é de quem e qual está em uso; o visitante começa em `bp-monitor.db`. O próprio arquivo também anota a dona (`meta.account`). Os dados de uma conta nunca passam para outra; só o arquivo do visitante pode virar o de uma conta, e só se a pessoa disser que é dela.
- **Troca de conta** (`src/store/useAppStore.ts`, `src/services/account.ts`): para o sync, espera o que está em curso e só então troca. Todo código que lê ou grava dados fora de `localDB` roda dentro de `usingData()` (`src/services/data-gate.ts`), inteiro, da primeira leitura ao último `set`. Estado novo em memória que seja de uma pessoa precisa ser zerado em `clearData()` ou `stopSync()`.
- Tela que recebe um `id` usa `useOwnerChanged()`: os ids locais se repetem entre contas.
- **Sessão** (`src/services/session.ts`): endereço, token e conta em um só valor no SecureStore. O token só vai ao endereço que o criou, e o sync só roda se a conta da sessão for a dona do arquivo. Falha ao ler não apaga nada nem troca de arquivo.
- **Esquema por `PRAGMA user_version`**, em `src/services/local-schema.ts`. Para mudar, aumente `SCHEMA_VERSION` e acrescente uma migração em `migrateLocalDatabase()`. Cada uma tem o seu `if (version < N)`, inclusive a última. Tudo roda em uma transação e não pode perder dados. Não altere migrações já publicadas.
- **Sync por revisão** (`src/services/sync.ts`): baixa o que mudou depois do cursor e então envia as pendências com a `base_revision`. Conflitos são mesclados por campo, e exclusões também sincronizam.
- **Sync com o app fechado** (`src/services/background-sync.ts`): a tarefa grava a fila do alarme, sincroniza e refaz os avisos, sem telas nem store. Roda de tempos em tempos e, no Android, logo depois de um "Tomei" no alarme (`EnviarWorker`, em `modules/alarme`), assim que houver internet. `keepSyncing()` a liga só para quem tem conta. Sem isto, a dose só chegaria à família quando o app fosse aberto.
- **Itens** (`src/services/local-items.ts`): lembretes, planos (`plan`), ciclos (`cycle`), doses, pulos (`skip`), remédios sem horário (`as_needed`) e suas tomadas (`intake`), semanas, pausas, nome, dados da pessoa (`about`) e sexo (`sex`) sincronizam por `/api/items` como `{ kind, key, data }`, item inteiro, depois das medições e com cursor próprio (`items_cursor`). `item_base` guarda a última versão que o servidor tem; a pendência é a diferença entre ela e a tabela local, não uma marca. Ao excluir, chame `markItemDeleted`, mesmo o que nunca subiu.
- `key` identifica lembretes e semanas em todos os aparelhos; o `id` do lembrete é local e dá nome ao aviso agendado. Doses apontam para a `key` e podem ser de um lembrete que não existe aqui.
- Itens iguais criados em dois aparelhos só são unidos se o daqui nunca subiu (`settleDuplicates`). Um servidor sem `/api/items` (404) não é erro, e um anterior ao 2.2.0 recusa `about`, `plan` e `skip`, um anterior ao 2.3.0, `sex`, e um anterior ao 2.4.0, `cycle`, `as_needed` e `intake`: eles esperam a atualização, sem parecer erro (`NEWER_KINDS`). Atualize o servidor antes do app.
- **Tratamento** (`src/lib/treatments.ts`): cada horário é um lembrete. "De 8 em 8 horas" só preenche os horários, e o remédio com todos eles é um grupo calculado por `groupReminders()`, nunca gravado. Grave pelo grupo com `saveTreatment` e `deleteTreatment`, tudo ou nada.
- **Estoque é do tratamento**: use `treatmentStock()` ou `DoseToday.left`, nunca o `stock` de um lembrete só.
- **Ciclo** ("a cada N dias"): `everyDays` e `cycleStart`, os dois nulos ou os dois preenchidos; com ciclo, `weekdays` não conta. Pergunte a `isScheduledOn()` se há dose no dia, e a `describeSchedule()` como dizer isso.
- **Se necessário** (`asNeeded`, `intakes`): sem horário, não toca, não entra em adesão nem no que a família vê. `minHours` é o intervalo que a pessoa anotou: mostre os fatos, sem conselho e sem impedir.
- **Corrigir dose**: `markDose` aceita hoje e os 7 dias anteriores. A tela mostra o dia e a hora que vai gravar e os passa em `at`; `resolveTaken()` escolhe o dia da hora digitada (a das 23h tomada à 0h10 é do dia seguinte).
- **Avisos**: um só caminho, `updateAlerts()` em `src/services/notifications.ts`, chamado pelo store depois de qualquer mudança. `src/lib/alarm-plan.ts` monta o plano inteiro; no Android ele vai para o módulo nativo (`setPlan`), e sem o módulo vira `expo-notifications`. Repetir o mesmo plano não faz nada. O sync nunca pede permissão; sem ela, mostre `BlockedNotice`.
- **Alarme nativo** (`modules/alarme`): `Central` é o dono do estado: grava, rearma o AlarmManager e só depois mostra. Só um disparo do AlarmManager faz tocar, nunca `setPlan`. As doses marcadas na tela do alarme ficam em uma fila durável, com a conta dona; `takeDoses` grava no banco e só então as apaga da fila. Sem registrar nomes de remédio em log.
- **Voz do alarme**: `VoiceClips` grava as falas em arquivo quando o plano chega, só com voz que não usa a internet; `Speaker` as toca, e `Ringer` cala o som enquanto isso. É um extra: nenhuma falha dela pode impedir o toque. Falas com nome de remédio ficam no armazenamento protegido pela senha e somem com o plano.
- **Ajustes dos avisos** (horários de medir, adiar, esconder nomes, voz) e o bloqueio do app são do aparelho, no AsyncStorage, não da conta.
- Marcar dose ou pausa grava o estado que a pessoa escolheu na tela, nunca o inverso do que estiver no banco.
- `client_id` identifica a medição em todos os aparelhos; `id` é só local. `database_id` identifica o banco do servidor: se mudar, os vínculos são refeitos sem apagar dados, e o app reenvia o que há no arquivo da conta.
- `sync_error` guarda o motivo da recusa; a pessoa corrige em Ajustes, Mais opções, Conta.
- `medication_used` nulo significa "não informado", não "não tomou".
- Datas gravadas em UTC ISO. Contas por dia usam o horário local (`src/lib/dates.ts`); a madrugada, até 4h, conta como noite do dia anterior.
- Endereço do servidor: `src/constants/server.ts`. Só muda com a pessoa fora da conta.

## Classificação

`src/lib/bpClassification.ts` segue a Diretriz Brasileira de Hipertensão 2025 (SBC): faixas de consultório por medição e 130/80 como referência para a média de casa. Não espalhe limites pelas telas.

## Interface

- Cores, texto e espaço só por tokens (`useAppColors()`, `useType()`, `spacing`, `radius`). Sem hexadecimal nem `fontSize` solto, sem `Color.ios`, sem concatenar alfa.
- O `<Text>` nativo já aplica a escala do sistema: não multiplique por `PixelRatio.getFontScale()`.
- Gráfico próprio em `react-native-svg` (`pressure-trend-chart.tsx`). Não há `victory-native`.
- `Alert.alert` não funciona na web: use `confirm()` de `@/lib/confirm`.
- Alvo de toque de 48 ou mais, rótulo acessível e nenhum estado só por cor. Use `aria-*`.
- Conteúdo com até 640 de largura por coluna; confira em 320px, em tablet em pé e deitado e com fonte a 200%.
- `NativeTabs` vem de `expo-router/unstable-native-tabs` e só vale no celular; tablet e web usam `adaptive-tabs.tsx`. Duas colunas: `useTwoColumns()` de `@/components/use-layout`.
- O que é para agora sai de `dueDoses()` (`src/lib/due-doses.ts`): não decida isso na tela.

## Nativo

- `android/` e `ios/` são gerados (CNG): mude `app.json`, não eles. Depois de mudar `app.json` ou uma dependência nativa, compile de novo com `npx expo run:android` ou `run:ios`.
- `APP_VARIANT=teste` (`app.config.js`) gera "PressãoViva Teste", com outro pacote, para testar ao lado do app real. O login do Google não funciona nela.
- Módulos nativos podem faltar (web, Expo Go): os serviços os carregam sob demanda e degradam sem erro. Mantenha assim.
- Consulte os tipos em `node_modules` e a [documentação do SDK 57](https://docs.expo.dev/versions/v57.0.0/) antes de usar uma API. Instale com `npx expo install` e não atualize `expo` ou `react-native` isoladamente.
- `EXPO_PUBLIC_SERVER_URL` e `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` são lidas na compilação.
- Login do Google só no Android, sem Firebase. Não acrescente o plugin de `@react-native-google-signin/google-signin` ao `app.json`: no Android sem Firebase ele não faz nada.
