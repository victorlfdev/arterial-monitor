# PressãoViva — aplicativo mobile

Aplicativo Expo SDK 57 / React Native 0.86.3 para registrar e acompanhar medições de pressão arterial. A interface está em português e os dados são persistidos primeiro no SQLite local.

## Desenvolvimento

Use Node 24 LTS (mínimo 22.13) e execute neste diretório:

```bash
npm ci
npm start
```

Copie `.env.example` para `.env` para definir `EXPO_PUBLIC_SERVER_URL`. Em um celular, informe o IP ou hostname do computador que executa a API. A URL salva em Perfil tem prioridade sobre o valor do build. O aplicativo aceita URLs HTTP e HTTPS e funciona sem conexão para consultar, criar, editar e excluir medições.

```bash
npm run android
npm run ios
npm run web
```

O fluxo principal é nativo. Notificações locais dependem da permissão do sistema; os controles do Perfil agendam lembretes às 08:00 e 20:00 no horário do dispositivo. Um development build é necessário para recursos nativos que não estejam disponíveis no Expo Go instalado.

## Verificação

```bash
npm test -- --runInBand
npm run typecheck
npm run lint
npx expo install --check
npx expo export --platform android --output-dir dist
```

Jest usa o preset `jest-expo`. Os testes de persistência executam SQL real em SQLite em memória via `node:sqlite`; módulos de notificações são simulados. Isso não substitui testes de permissões, horários de entrega e aparência em aparelhos Android e iOS.

## Organização

- `src/app`: navegação e telas com Expo Router.
- `src/services/local-schema.js`: preparação aditiva e transacional de bancos antigos.
- `src/services/localDB.js`: persistência, fila de alterações e exclusões pendentes.
- `src/services/sync.js`: envio por identidade do servidor, repetição idempotente e download paginado por cursor.
- `src/store/useAppStore.js`: estado da interface; leitura local antes da rede.
- `src/lib/readingStats.js`: estatísticas locais e sequências por dia de calendário.
- `src/theme`: cores e tokens do visual existente.

A migração aditiva roda antes do inicializador legado e mantém os dados existentes. Uma resposta limitada da API não é usada para excluir medições locais. Exclusões feitas diretamente por outro cliente no servidor ainda não são propagadas como eventos de exclusão para este dispositivo.

Veja a [documentação geral](../README.md) e o [relatório de revisão](../REVIEW_2026-10-28.md).
