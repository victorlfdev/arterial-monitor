# PressãoViva, aplicativo

App em Expo SDK 57 e React Native 0.86.3. Visão geral, servidor e atualização: [README principal](../README.md).

## Desenvolver

Node 24 (mínimo 22.13):

```bash
npm ci
cp .env.example .env     # endereço da API e ID do cliente Google (tipo Web)
npx expo run:android     # ou run:ios; compila com os módulos nativos
npm start                # depois da primeira compilação
npm run web              # versão do navegador
```

Leitura por foto e apps de saúde usam módulos nativos que o Expo Go não tem. Depois de mudar `app.json` ou uma dependência nativa, compile de novo.

A versão web só sincroniza se a origem dela estiver em `CORS_ORIGINS` no servidor.

### Versão de teste

`APP_VARIANT=teste npx expo prebuild --platform android` gera o "PressãoViva Teste", que se instala ao lado do app real, com dados separados. O login do Google não funciona nele.

### Login com Google

Opcional e só no Android. Sem entrar, tudo funciona no aparelho e nada é enviado. Com conta, sincronizam medições, lembretes de remédio, doses, remédios se necessário, semanas guiadas, pausas, nome e dados da pessoa; os lembretes de medir são de cada aparelho. Planos dos lembretes, doses puladas, dados da pessoa e família exigem o servidor 2.2.0; o sexo, o 2.3.0; os remédios a cada N dias e os se necessário, o 2.4.0: atualize-o antes do app. A criação dos clientes no Google Cloud está no [README principal](../README.md). No app:

- `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` é lida na compilação e é o ID do cliente do tipo **Web**, não o do Android.
- O cliente do tipo Android precisa do pacote `com.pressaoarterial.app` e do SHA-1 do certificado que assina **este** APK. O de desenvolvimento e o de produção costumam ser diferentes. Um SHA-1 errado aparece como `DEVELOPER_ERROR`.
- Não usa Firebase nem `google-services.json`, por isso o plugin do pacote não está em `app.json`.
- Precisa do Google Play Services e não funciona no Expo Go.

Cada conta tem um arquivo SQLite próprio no aparelho. Sair não apaga: os dados reaparecem quando a mesma conta entra de novo.

## Verificar

```bash
npm test
npm run typecheck
npm run lint
npx expo install --check
npx expo export --platform android --output-dir dist
```

Os testes dos módulos em Kotlin rodam em `android/`, depois do `prebuild` ou da primeira compilação, com o JDK 17. O CI não os roda:

```bash
cd android && ./gradlew :alarme:testReleaseUnitTest :visor:testReleaseUnitTest
```

Os testes de dados executam SQL real em um SQLite em memória (`node:sqlite`). O teste de contrato abre o servidor real e precisa de `npm ci` em `../server`; sem isso, é pulado. Login do Google, cofre de senhas, notificações e apps de saúde são simulados: permissões, entrega de avisos e aparência precisam ser vistas em um aparelho.

## Onde está cada coisa

| Pasta | Conteúdo |
|---|---|
| `src/app` | Telas e rotas (Expo Router), um grupo por aba |
| `src/components/ui` | Componentes compartilhados |
| `src/store/useAppStore.ts` | Estado da interface e ações |
| `src/services` | Contas, banco local, sync, notificações, app de saúde, foto, relatório |
| `src/lib` | Regras puras: classificação, estatísticas, semana guiada, horários e tratamentos, conquistas |
| `modules/alarme` | Alarme em tela cheia e widget do Android, em Kotlin |
| `modules/visor` | Reconhecimento do visor por foto no Android, em Kotlin |
| `src/theme` | Cores, tipografia e espaçamento |

Regras de código em [AGENTS.md](AGENTS.md), visual em [DESIGN.md](DESIGN.md), produto em [PRODUCT.md](PRODUCT.md).
