# PressãoViva, aplicativo

App em Expo SDK 57 e React Native 0.86.3. Visão geral, servidor e atualização: [README principal](../README.md).

## Desenvolver

Node 24 (mínimo 22.13):

```bash
npm ci
cp .env.example .env     # EXPO_PUBLIC_SERVER_URL: IP ou nome do computador com a API
npx expo run:android     # ou run:ios; compila com os módulos nativos
npm start                # depois da primeira compilação
npm run web              # versão do navegador
```

Leitura por foto e apps de saúde usam módulos nativos que o Expo Go não tem. Depois de mudar `app.json` ou uma dependência nativa, compile de novo.

A versão web só sincroniza se a origem dela estiver em `CORS_ORIGINS` no servidor.

## Verificar

```bash
npm test
npm run typecheck
npm run lint
npx expo install --check
npx expo export --platform android --output-dir dist
```

Os testes de dados executam SQL real em um SQLite em memória (`node:sqlite`). Notificações e apps de saúde são simulados: permissões, entrega de avisos e aparência precisam ser vistas em um aparelho.

## Onde está cada coisa

| Pasta | Conteúdo |
|---|---|
| `src/app` | Telas e rotas (Expo Router), um grupo por aba |
| `src/components/ui` | Componentes compartilhados |
| `src/store/useAppStore.ts` | Estado da interface e ações |
| `src/services` | Banco local, sync, notificações, app de saúde, foto, relatório |
| `src/lib` | Regras puras: classificação, estatísticas, semana guiada, conquistas |
| `src/theme` | Cores, tipografia e espaçamento |

Regras de código em [AGENTS.md](AGENTS.md), visual em [DESIGN.md](DESIGN.md), produto em [PRODUCT.md](PRODUCT.md).
