# PressãoViva — Mobile Project Context (Expo SDK 57)

## 1. Visão Geral

**PressãoViva** é um aplicativo mobile para monitoramento de pressão arterial em casa. O app permite que pacientes registrem medições de pressão sistólica/diastólica, frequência cardíaca, medicamentos e sintomas, com visualização histórica, gráficos e gamificação de consistência.

### Status das funcionalidades

- **Implementado**: registro de medições, histórico com filtros, gráficos de tendência, classificação de pressão, lembretes por push notifications, sincronização local/servidor, tracking de medicamentos, streaks de consistência (dias seguidos), challenges semanais
- **Em planejamento**: autenticação de usuários, gráfico de conexões sociais, visibilidade compartilhada de leituras, gamificação avançada (badges, conquistas)

### Propósito de negócio

Monitoramento domiciliar de hipertensão com gamificação para aumentar a consistência do paciente nas medições, facilitando o acompanhamento médico.

---

## 4. Comandos Essenciais

### Build de Produção (Android APK via EAS)

```bash
npx eas-cli build --platform android --profile production
```

### Desenvolvimento Builds (para testar native code)

```bash
# Instalar expo-dev-client
npx expo install expo-dev-client

# Build local (Android)
npx expo run:android

# Build local (iOS)
npx expo run:ios

# Com device físico (adicionar --device)
npx expo run:android --device
npx expo run:ios --device

# Rebuild após mudança em native code
npx expo prebuild --clean
```

---

## 5. Convenções de Código

### Nomenclatura

- **Arquivos**: `kebab-case` (ex: `reading-card.tsx`, `new-reading.tsx`, `bpClassification.ts`)
- **Componentes**: `PascalCase` (ex: `GradientButton`, `FamilyMemberRow`, `WeekChallenge`)
- **Funções**: `camelCase` (ex: `classifyPressure`, `fullSync`, `getServerUrl`)
- **Variáveis constantes**: `UPPER_SNAKE_CASE` (ex: `DEFAULT_SERVER_URL`, `LAST_SYNC_KEY`)

### Styling

- `StyleSheet.create()` dentro de funções com `createStyles(colors)` pattern (recebe `useAppColors()` como argumento)
- Cores adaptativas (claro/escuro) via `useAppColors()` hook
- Fonte escalável via `scaleFont(base, fontScale)` para acessibilidade
- Design tokens de spacing: `spacing.xs` (4), `spacing.sm` (8), `spacing.md` (12), `spacing.lg` (16), etc.
- Layouts com Flexbox (React Native padrão)

### Componentes de UI

- Ícones: componente `Icon` do projeto com `name` prop (Material Design) + `@expo/vector-icons`
- Cores de pressão: `pressureNormal` (verde #06D6A0), `pressureElevated` (amarelo #FFD166), `pressureHigh` (vermelho #EF476F)
- Gradientes: `coral (#FF6B6B)` → `teal (#2EC4B6)`
- Componentes reusáveis em `src/components/ui/`
- Componentes de tela no respectivo grupo de rota `src/app/<grupo>/`

### Expo Router

- **Grupos de rotas**: parênteses `(home)`, `(graficos)`, `(conquistas)`, `(amigos)`, `(profile)` — shared layout
- **NativeTabs**: 5 tabs com `NativeTabs.Trigger` (importado de `expo-router/unstable-native-tabs`)
- **Ícones**: `sf` para SF Symbols (iOS), `md` para Material Design (Android)
- **SafeAreaView**: `useSafeAreaInsets()` de `react-native-safe-area-context`

### Idioma

- Todo texto de UI em **Português (Brasil)**
- `date-fns` com `ptBR` locale

---

## 6. Decisões de Design Importantes

### Offline-first

- Leituras sempre salvas localmente (`expo-sqlite`) primeiro, depois sync com servidor
- `server_id` liga registros locais ao ID do servidor
- Validação de inputs no `localDB.js`: sys 20-500, dia 10-300, hr 20-300, sys > dia

### Sincronização Bidirecional

- `syncUp()` — envia leituras locais não sincronizadas (`synced_at IS NULL`) para o servidor
- `syncDown()` — busca leituras do servidor desde último sync (timestamp via AsyncStorage)
- `fullSync()` — executa ambos sequencialmente

### Migrations Inline

- Mobile: `PRAGMA table_info` checks em `initializeDB()` — verifica colunas faltantes e cria/adiciona
- Exemplo: adição da coluna `arm` feita inline se não existir
- **Não apagar nem modificar o `initializeDB()` manualmente** — ele preserva dados existentes via backup table

### Sem Autenticação

- Sem sistema de login
- Dados locais no device do usuário
- Camada social (família/amigos) hardcoded com dados fictícios

---

## 7. Cuidados Especiais

### Não editar

- **`node_modules/`**
- **`ios/`**, **`android/`** — generated pelo CNG (Continuous Native Generation)
- **`.expo/`** — cache do Expo
- **Arquivos nativos gerados automaticamente**

### Dependências sensíveis

- **`expo` (~57.0.34)** — não fazer upgrade sem verificar compatibilidade
- **`expo-router` (~57.0.32)** — file-based routing breaking changes
- **`victory-native`** — biblioteca de gráficos com native code

### Variáveis de ambiente

- `EXPO_PUBLIC_SERVER_URL` (mobile) — URL do servidor no build

### Performance

- Dispositivos antigos: evitar animações pesadas ou efeitos GPU-intensivos
- Usar `useMemo`/`useCallback` para evitar re-renders desnecessários
- `StyleSheet.create` para styles estáticos dentro de funções `createStyles(colors)`

### SDK 57 Requirements

- **Android**: API 7+ (compileSdk/targetSdk 36)
- **iOS**: 16.4+ (Xcode 26.4+)
- **Node.js**: 22.13.x+
- **React Native**: 0.86.3
- **React**: 19.2.3

---

## 8. Documentação Expo SDK 57.0.0

### Referências Oficiais (SDK 57)

Antes de escrever código, consulte a documentação versionada:

- **SDK Reference**: https://docs.expo.dev/versions/v57.0.0/
- **Universal UI**: https://docs.expo.dev/versions/v57.0.0/sdk/ui/universal/
- **Development Builds**: https://docs.expo.dev/develop/development-builds/introduction/

#### Quando Rebuild

Rebuildar o native app quando:
- Instalar/atualizar biblioteca com código nativo
- Alterar `app.json` (config)
- Fazer upgrade do SDK version

#### Upgrade Strategy

- Cada Expo SDK release alinha com uma React Native release
- Não fazer downgrade de React Native com Expo SDK
- Usar `patch-package` ou pré-release para fixes não cherrypicked

