# PressãoViva, contexto do app (Expo SDK 57)

App para registrar a pressão medida em casa e gerar um relatório para o médico. Produto em `PRODUCT.md`, visual em `DESIGN.md`, comandos em `README.md`. `AUDIT_23_09.md` e `../REVIEW_2026-10-28.md` são históricos: não descrevem o código atual.

## Regras que não se negociam

- Nunca premiar valor de pressão, sugerir remédio ou dose, nem diagnosticar.
- Nenhum dado fictício, "em breve" ou promessa de privacidade que o código não cumpre.
- Notificações nunca mostram valores de pressão.
- Interface em português do Brasil, simples. Plurais certos ("1 medição", "2 medições").

## Estrutura

- `src/app`: rotas do Expo Router. 4 abas, definidas em `src/components/tabs.ts`: Início `(home)`, Histórico `(graficos)`, Conquistas `(conquistas)`, Ajustes `(profile)`. Só `(home)` tem `index`: as outras telas iniciais têm nome próprio (`/historico`, `/conquistas`, `/ajustes`), senão duas abas disputam a rota `/`.
- `src/components/ui`: componentes compartilhados. Os de uma só área ficam em `src/components/<área>`.
- `src/store/useAppStore.ts`: estado e ações (Zustand). As ações rejeitam com mensagem em português pronta para mostrar.
- `src/services`: banco local, sync, API, notificações, app de saúde, foto e relatório.
- `src/lib`: regras puras, sem React nem acesso a disco.
- `src/theme`: tokens. `src/types.ts`: tipos do domínio.

Todo o código do app é TypeScript, sem `any` gratuito. Arquivos novos em `kebab-case`, componentes em `PascalCase`, constantes em `UPPER_SNAKE_CASE`.

## Testes

- Ficam em pastas `__tests__`, com nome `*.test.js`: o Jest só coleta esse padrão.
- **Nunca dentro de `src/app`**: o Expo Router trataria o arquivo como rota. Testes de tela vão em `src/__tests__`.
- Os de dados usam SQLite real em memória (`src/services/__tests__/support`).
- Antes de entregar: `npm test`, `npm run typecheck`, `npm run lint`.

## Dados

- **Local primeiro.** A medição é gravada no SQLite do aparelho e só então confirmada na tela; o sync roda em segundo plano. `addReading`, `updateReading` e `deleteReading` já o disparam.
- **Esquema por `PRAGMA user_version`**, em `src/services/local-schema.ts`. Para mudar, aumente `SCHEMA_VERSION` e acrescente uma migração. Ela roda em uma transação e não pode perder medições. Não altere migrações já publicadas.
- **Sync por revisão** (`src/services/sync.ts`): baixa o que mudou depois do cursor e então envia as pendências com a `base_revision`. Conflitos são mesclados por campo, e exclusões também sincronizam.
- `client_id` identifica a medição em todos os aparelhos; `id` é só local. `database_id` identifica o banco do servidor: se mudar, os vínculos são refeitos sem apagar medições.
- `sync_error` guarda o motivo da recusa; a pessoa corrige em Ajustes.
- `medication_used` nulo significa "não informado", não "não tomou".
- Datas gravadas em UTC ISO. Contas por dia usam o horário local (`src/lib/dates.ts`); a madrugada, até 4h, conta como noite do dia anterior.
- Endereço e código do servidor: `src/constants/server.ts`.

## Classificação

`src/lib/bpClassification.ts` segue a Diretriz Brasileira de Hipertensão 2025 (SBC): faixas de consultório por medição e 130/80 como referência para a média de casa. Não espalhe limites pelas telas.

## Interface

- Cores, texto e espaço só por tokens (`useAppColors()`, `useType()`, `spacing`, `radius`). Sem hexadecimal nem `fontSize` solto, sem `Color.ios`, sem concatenar alfa.
- O `<Text>` nativo já aplica a escala do sistema: não multiplique por `PixelRatio.getFontScale()`.
- Gráfico próprio em `react-native-svg` (`pressure-trend-chart.tsx`). Não há `victory-native`.
- `Alert.alert` não funciona na web: use `confirm()` de `@/lib/confirm`.
- Alvo de toque de 48 ou mais, rótulo acessível e nenhum estado só por cor. Use `aria-*`.
- Conteúdo com até 640 de largura; confira em 320px, em tablet e com fonte a 200%.
- `NativeTabs` vem de `expo-router/unstable-native-tabs`; a web usa `app-tabs.web.tsx`.

## Nativo

- `android/` e `ios/` são gerados (CNG): mude `app.json`, não eles. Depois de mudar `app.json` ou uma dependência nativa, compile de novo com `npx expo run:android` ou `run:ios`.
- Módulos nativos podem faltar (web, Expo Go): os serviços os carregam sob demanda e degradam sem erro. Mantenha assim.
- Consulte os tipos em `node_modules` e a [documentação do SDK 57](https://docs.expo.dev/versions/v57.0.0/) antes de usar uma API. Instale com `npx expo install` e não atualize `expo` ou `react-native` isoladamente.
- `EXPO_PUBLIC_SERVER_URL` é lida na compilação.
