---
name: PressãoViva
description: Sistema de design do app PressãoViva — monitoramento de pressão arterial com gamificação
colors:
  primary: "#2EC4B6"
  primary-accent: "#FF6B6B"
  pressure-normal: "#06D6A0"
  pressure-elevated: "#FFD166"
  pressure-high: "#EF476F"
  label: "#000000"
  secondary-label: "#636366"
  tertiary-label: "#8E8E93"
  separator: "#C6C6C8"
  system-background: "#FFFFFF"
  secondary-system-background: "#F2F2F7"
  tertiary-system-background: "#E5E5EA"
  system-blue: "#0A84FF"
  system-green: "#34C759"
  system-orange: "#FF9F0A"
  system-red: "#FF3B30"
  on-tint: "#FFFFFF"
typography:
  largeTitle:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 34
    fontWeight: 700
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 22
    fontWeight: 600
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 17
    fontWeight: 600
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 17
    fontWeight: 400
  callout:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 16
    fontWeight: 400
  subhead:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 15
    fontWeight: 400
  footnote:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 13
    fontWeight: 400
  caption1:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 12
    fontWeight: 400
  caption2:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 13
    fontWeight: 600
  pressureLarge:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 52
    fontWeight: 700
    letterSpacing: 1
  pressureMedium:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 32
    fontWeight: 700
  pressureSmall:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 16
    fontWeight: 500
  unit:
    fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: 14
    fontWeight: 400
rounded:
  sm: 6
  md: 10
  lg: 14
  xl: 20
  full: 9999
spacing:
  xs: 4
  sm: 8
  md: 12
  lg: 16
  xl: 20
  xxl: 24
  xxxl: 32
components:
  button-primary:
    backgroundColor: "{colors.system-blue}"
    textColor: "{colors.on-tint}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  button-gradient:
    backgroundColor: "{colors.primary-accent}"
    textColor: "{colors.on-tint}"
    rounded: "{rounded.full}"
    padding: "12px 20px"
  button-destructive:
    backgroundColor: "{colors.system-red}"
    textColor: "{colors.on-tint}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  chip-active:
    backgroundColor: "{colors.system-blue}"
    textColor: "{colors.on-tint}"
    rounded: "{rounded.full}"
    padding: "8px 12px"
  chip-inactive:
    backgroundColor: "{colors.separator}"
    textColor: "{colors.secondary-label}"
    rounded: "{rounded.full}"
    padding: "8px 12px"
  badge-pill:
    textColor: "{colors.primary}"
    rounded: "{rounded.full}"
    padding: "8px 12px"
  card-elevated:
    backgroundColor: "{colors.system-background}"
    rounded: "{rounded.lg}"
    padding: "16px"
  card-flat:
    backgroundColor: "{colors.tertiary-system-background}"
    rounded: "{rounded.md}"
    padding: "16px"
  input:
    backgroundColor: "{colors.system-background}"
    textColor: "{colors.label}"
    rounded: "{rounded.md}"
    padding: "12px"
---

# Design System: PressãoViva

## Overview

**Creative North Star: "O Assistente Pessoal"**

PressãoViva é um assistente pessoal de saúde: direto, funcional, minimalista. A interface recua para que os dados — pressão arterial, frequência cardíaca, consistência — ocupam o centro. A gamificação (streaks, challenges, conquistas) adiciona calor sem comprometer a clareza. O sistema visual equilibra duas personalidades: a frieza clínica dos dados médicos e o calor da consistência recompensada.

O layout é mobile-first, retrato, com cinco abas nativas. Cada tela segue o mesmo padrão: SafeAreaView com scroll, seções com padding consistente (16px), cards elevados com radius 14px, e tipografia hierárquica iOS-style. O gradiente coral→teal aparece apenas em CTAs primários e divisores — sua raridade é o ponto.

**Key Characteristics:**
- Tipografia iOS-style com tokens de pressão dedicados (52px, 32px, 16px)
- Gradiente coral→teal restrito a CTAs e divisores (≤10% de qualquer tela)
- Cores de classificação médica: verde (normal), amarelo (elevada), vermelho (alta)
- Dark mode automático com tokens nativos iOS + fallback Android manual
- Font scaling dinâmico via PixelRatio.getFontScale()
- Sombras sutis em cards (opacity 0.06, radius 3) — flat-by-default

## Colors

A paleta é derivada de tokens do iOS (label, systemBackground, etc.) com acentos personalizados. Cores de pressão são semânticas, não decorativas.

### Primary

- **Teal Fresco** (#2EC4B6): cor primária do app — splash screen, ícone adaptável Android, links "Ver todos", contagem de desafios, barra de progresso. Usado em ≤10% de qualquer tela.

- **Coral Vibrante** (#FF6B6B): gradiente primário (com teal), botão "+ Nova Medição", divisores gradientes. Representa energia e ação.

### Pressure Classification

- **Verde Normal** (#06D6A0): classificação AHA/ACC 2017 "Normal" (sys < 120, dia < 80). Badge, ícone de coração na home, barra de progresso quando streak ≥ 7.
- **Amarelo Elevada** (#FFD166): classificação "Elevada" (sys 120-129, dia < 80). Badge, streak badge de fogo.
- **Vermelho Alta** (#EF476F): classificações "Alta 1" (sys 130-139) e "Alta 2" (sys ≥ 140). Badge, ícone de delete, status de pressão alta.

### Named Rules

**The One Gradient Rule.** O gradiente coral→teal aparece em no máximo dois lugares por tela: um divisor de 4px de altura e/ou um botão CTA. Sua raridade é o ponto.

**The Pressure Color Rule.** Cores de classificação médica são semânticas, nunca decorativas. Verde = normal, amarelo = elevada, vermelho = alta. Nunca inverta ou substitua.

## Typography

**System Font Stack:** -apple-system, BlinkMacSystemFont, sans-serif (SF Pro iOS, Roboto Android, system-ui web)

**Character:** Tipografia iOS-style com hierarquia clara. Display de pressão (52px/700) é o elemento tipográfico mais proeminente — é o dado que importa. Subtítulos e metadados recuam com tertiaryLabel e sizes menores.

### Hierarchy

- **Large Title** (700, 34px): Greeting na home ("Olá, Victor! 👋"), títulos de navegação iOS.
- **Title** (600, 22px): Títulos de seção secundários.
- **Headline** (600, 17px): Labels de input, títulos de card, section headers.
- **Body** (400, 17px): Texto corrido, descrições, timestamps.
- **Callout** (400, 16px): Texto de ajuda, labels secundários.
- **Subhead** (400, 15px): Datas, labels de estatísticas.
- **Footnote** (400, 13px): Labels de estatísticas pequenas, labels de chip.
- **Caption 1** (400, 12px): Labels de ação, texto de botão.
- **Caption 2** (600, 13px): Labels de botão, texto de chip ativo.
- **Pressure Large** (700, 52px, letterSpacing 1): Valor de pressão arterial na home e cards (ex: "120/80 mmHg").
- **Pressure Medium** (700, 32px): Valor de pressão em resumos e badges.
- **Pressure Small** (500, 16px): Labels de pressão em tags e metadados.
- **Unit** (400, 14px): Sufixo "mmHg", labels de braço, texto de timestamp.

### Named Rules

**The Scale Font Rule.** Todo tamanho de fonte passa por `scaleFont(base, fontScale)` para respeitar a configuração de acessibilidade do sistema. Nunca use tamanho fixo sem escalonamento.

## Layout

**Modelo espacial:** Mobile portrait, SafeAreaView com `contentInsetAdjustmentBehavior="automatic"`, ScrollView com padding bottom de 16px no rodapé.

**Ritmo de espaçamento:**

| Token | Valor | Uso |
|-------|-------|-----|
| xs | 4px | Gap entre barras de progresso, padding interno de avatar |
| sm | 8px | Gap entre chips, marginVertical de seções |
| md | 12px | Padding horizontal de badges, padding vertical de input |
| lg | 16px | Padding horizontal de tela, padding de cards, padding de seções |
| xl | 20px | Padding horizontal de botões grandes |
| xxl | 24px | Padding vertical de empty states |
| xxxl | 32px | Padding horizontal de seções grandes |

**Padrão de composição de tela:**
```
SafeAreaView (edges=["top"])
  └── ScrollView (paddingBottom: 16)
      ├── Header (greeting + date + action)
      ├── GradientLine (4px height, coral→teal)
      ├── Section (Card lastReading)
      ├── Section (GradientButton "Nova Medição")
      ├── Section (Progress streak)
      ├── Section (WeekChallenge)
      └── Section (Family list)
```

**Padrão de composição de lista:**
```
SafeAreaView
  └── ScrollView
      ├── StatsPanel (collapsible)
      ├── Horizontal ScrollView (filter chips)
      ├── Horizontal ScrollView (medication filters)
      └── Vertical list (ReadingCard × N)
```

## Elevation & Depth

Flat-by-default. Sombras aparecem apenas em cards elevados (`variant="elevated"`), com opacidade mínima (0.06). Cards flat usam tonal layering (tertiarySystemBackground) em vez de sombras.

### Shadow Vocabulary

- **Card** (`shadowCard`): offset (0,1), opacity 0.06, radius 3, elevation 1 — cards de medição na lista, cards de estatísticas.
- **Raised** (`shadowRaised`): offset (0,2), opacity 0.08, radius 8, elevation 4 — modais, sheets, overlays.
- **Overlay** (`shadowOverlay`): offset (0,4), opacity 0.12, radius 16, elevation 8 — modais full-screen, bottom sheets.

### Named Rules

**The Flat-by-Default Rule.** Superfícies são planas por padrão. Sombras aparecem apenas em resposta a estado (elevação, foco, interação). Nunca aplique sombra em cards flat ou containers de seção.

## Shapes

**Estratégia de radius:** Três escalas de radius + pill completo.

| Token | Valor | Uso |
|-------|-------|-----|
| sm (6px) | 6px | Tags de medicamento, tags de sintoma, badges small |
| md (10px) | 10px | Inputs, botões secundários, chips, badges de conquista |
| lg (14px) | 14px | Cards, panels, seções, containers principais |
| xl (20px) | 20px | Containers grandes, modais |
| full (9999px) | Pill | Badges de classificação, chips de filtro, botões gradientes |

**Bordas:** Inputs e panels usam `borderWidth: 1` com `separator` (#C6C6C8) em modo claro, `#38383A` em modo escuro. Erros usam `systemRed` (#FF3B30).

**Clipping:** GradientButton usa `overflow: hidden` para clipar o LinearGradient ao radius pill. ProgressDay usa `borderRadius: 4` (metade da largura de 8px) para barras arredondadas.

## Components

### Buttons

- **Shape:** `radius.md` (10px) para primário/ secundário/destrutivo; `radius.full` (9999px) para gradientes.
- **Primary:** `systemBlue` (#0A84FF) background, `onTint` (white) text, padding 8px vertical × 12px horizontal. minHeight 44px.
- **Gradient:** Gradiente horizontal coral→teal, text white, padding controlado por children. minHeight 44px.
- **Secondary:** `secondarySystemBackground` background, `systemBlue` text, border implícito via contraste tonal.
- **Destructive:** `systemRed` (#FF3B30) background, white text.
- **Ghost:** Transparent background, `systemBlue` text.
- **States:** Pressed → opacity 0.85; Disabled → opacity 0.4; Loading → opacity 0.4 + ActivityIndicator.

### Chips

- **Style:** Pill shape (`radius.full`), padding 8px × 12px, minHeight 44px.
- **Inactive:** `separator` (#C6C6C8) background, `secondaryLabel` (#636366) text.
- **Active:** `systemBlue` (#0A84FF) background, `onTint` (white) text.
- **Usage:** Filtros horizontais (pressão, medicamento, braço, data), seleção de sort order.

### Cards

- **Corner Style:** `radius.lg` (14px) para elevated, `radius.md` (10px) para flat.
- **Elevated:** `systemBackground` (light) / `tertiarySystemBackground` (dark) background, `shadowCard` elevation, padding 16px.
- **Flat:** `tertiarySystemBackground` (#E5E5EA light / #333335 dark) background, no shadow, padding 16px.
- **ReadingCard:** Card elevated com pressão em `pressureLarge` (52px), badge de classificação no header, tags de medicamento/sintoma com 10% opacity do color semântico, ícones de ação (edit/delete) em 44×44 touch targets.
- **Section:** Container com `radius.lg` (14px), `systemBackground`/`tertiarySystemBackground`, marginVertical 8px, marginHorizontal 16px, title em `secondaryLabel` com padding 16px top × 8px bottom.

### Inputs

- **Style:** `radius.md` (10px), borderWidth 1, `separator` border, `systemBackground` background, paddingVertical 12px, paddingHorizontal 12px.
- **Label:** `secondaryLabel` text, marginBottom 8px.
- **Placeholder:** `tertiaryLabel` text.
- **Focus:** Border mantém `separator` (sem tratamento de focus distinto implementado).
- **Error:** Border `systemRed` (#FF3B30), error message em `systemRed` com marginTop 4px.
- **Suffix:** `tertiaryLabel` text à direita do input.

### Badges

- **Shape:** Pill (`radius.full`), padding 12px horizontal × 8px vertical (md) ou 8px × 4px (sm).
- **Background:** Cor semântica com 16% opacity (tint sutil).
- **Text:** Cor semântica sólida, fontWeight 600.
- **Color map:** `normal` → `pressureNormal` (#06D6A0), `elevated` → `pressureElevated` (#FFD166), `high` → `pressureHigh` (#EF476F), `blue` → `systemBlue`, `green` → `systemGreen`, `orange` → `systemOrange`, `red` → `systemRed`, `darkred` → `pressureHigh`, `gray` → `separator`.
- **Usage:** Classificação de pressão em cards de medição, status de família.

### Navigation

- **Style:** NativeTabs com 5 destinos (Início, Gráficos, Conquistas, Amigos, Perfil).
- **Ícones:** SF Symbols (Ionicons) no iOS, Material Icons no Android — mapeamento via `Icon` component com `name` prop.
- **Label:** Português (Brasil), caption2 weight (600, 13px).
- **Active state:** Cor do label muda para `systemBlue` no iOS nativo.

### ProgressDay

- **Bar:** 8px width × 20px height, `borderRadius: 4` (metade da largura), gap 4px entre elementos.
- **Has measurement:** `teal` (#2EC4B6) background.
- **No measurement:** `separator` at 25% opacity background.
- **Day label:** Bold, 11px (escalonado), `label` color.
- **Date label:** 11px (escalonado), `tertiaryLabel` color.
- **Usage:** Streak visualization na home, 6-7 dias visíveis horizontalmente.

### WeekChallenge

- **Container:** `radius.lg` (14px), `systemBackground`/`tertiarySystemBackground`, padding 16px, marginTop 8px.
- **Progress bar:** 8px height, `radius.sm` (6px) — na verdade 4px no código, `separator` background, `teal` fill.
- **Badge:** `radius.md` (10px), `amarelo` at 13% opacity background, `amarelo` text — aparece apenas quando streak ≥ 7 dias.
- **Count text:** `teal` color, bold.
- **Subtitle:** `secondaryLabel` color.

### StatsPanel

- **Container:** `radius.lg` (14px), padding 16px, marginTop 16px, marginHorizontal 16px.
- **Header:** TouchableOpacity com row (chevron icon + title), gap 8px.
- **Content:** marginTop 12px, paddingTop 12px, borderTopWidth 1, `separator` border.
- **Stat cells:** flex: 1, alignItems center. Main value em `systemBlue`, label em `tertiaryLabel`.
- **States:** Collapsed (apenas header visível) / Expanded (header + content).

### EmptyStateView

- **Container:** Centered vertical, paddingVertical 36px, paddingHorizontal 20px.
- **Icon container:** 80×80 circle, `secondarySystemBackground` background.
- **CTA button:** `radius.lg` (14px), `systemBlue` background, white text, minWidth 200px, paddingHorizontal 20px × paddingVertical 12px.
- **States:** CTA button com animated pulse (opacity 1 → 0.7 → 1, 2 repeats) via react-native-reanimated.

## Do's and Don'ts

### Do:
- **Do** usar `scaleFont(base, fontScale)` em todo tamanho de fonte para acessibilidade.
- **Do** usar `radius.lg` (14px) para cards e panels principais, `radius.md` (10px) para inputs e elementos secundários, `radius.full` (9999px) para badges e chips.
- **Do** usar `spacing.lg` (16px) como padding padrão de cards e seções.
- **Do** usar cores de classificação médica semanticamente: verde = normal, amarelo = elevada, vermelho = alta.
- **Do** usar `shadowCard` (opacity 0.06) apenas em cards elevados, nunca em containers planos.
- **Do** usar o gradiente coral→teal em no máximo dois lugares por tela (CTA + divisor).
- **Do** usar `secondarySystemBackground` (#F2F2F7) como background da tela inteira, `systemBackground` (#FFFFFF) como background de cards.
- **Do** usar touch targets de no mínimo 44px para todos os elementos interativos.
- **Do** usar `systemBackground`/`tertiarySystemBackground` para dark mode em cards, com fallback manual no Android.

### Don't:
- **Don't** usar hex codes diretos no lugar de tokens semânticos (`label`, `systemBackground`, etc.).
- **Don't** inventar novos valores de radius, spacing ou shadow — use a escala existente.
- **Don't** usar sombras em cards flat ou containers de seção.
- **Don't** usar o gradiente coral→teal como background de tela ou container grande.
- **Don't** substituir tokens nativos iOS (label, separator, systemBackground) por hex fixes.
- **Don't** usar tamanhos de fonte fixos sem `scaleFont()` — sempre respeite a configuração de acessibilidade.
- **Don't** criar componentes visuais que não existam no sistema (ex: FAB, segmented control, custom nav bar).
- **Don't** usar hover states em componentes mobile — use pressed (opacity 0.85) e disabled (opacity 0.4).
- **Don't** misturar ícones de plataforma — use `Icon` component com mapeamento iOS/Android automático.
