# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Stack

Expo SDK 57, React Native 0.86.3, TypeScript, Expo Router (NativeTabs), Zustand, expo-sqlite, victory-native

## Users

Pacientes hipertensos ou pré-hipertensos que monitoram pressão arterial em casa. O usuário primário é o paciente Victor (nome real no app), que precisa registrar medições regulares de pressão sistólica/diastólica e frequência cardíaca, com lembretes e gamificação para manter consistência.

## Product Purpose

Aumentar a consistência do paciente nas medições de pressão arterial em casa, facilitando o acompanhamento médico. O sucesso é medido pela quantidade de dias seguidos que o usuário realiza medições (streaks), não pela qualidade clínica dos dados.

## Positioning

Gamificação aplicada a monitoramento médico doméstico: streaks de consistência, challenges semanais e conquistas transformam uma tarefa médica rotineira em um hábito sustentável. Nenhuma ferramenta de pressão arterial concorrente oferece gamificação como motor de consistência.

## Operating Context

- Dispositivo móvel (iOS 16.4+, Android API 36+) com acesso intermitente à internet
- Usuário abre o app para registrar medições (2-3x ao dia, manhã e noite)
- Dados são salvos localmente primeiro (offline-first), sincronizados quando disponível
- App roda em modo retrato, linguagem pt-BR
- Notificações push diárias (matinal e noturno) como lembretes de medição
- Backend: Express + SQLite em Docker Compose, acessível via Tailscale IP

## Capabilities and Constraints

**Implemented:**
- Registro de medições (sistólica, diastólica, frequência cardíaca, medicamento, sintomas, notas, braço)
- Classificação AHA/ACC 2017 (Normal, Elevada, Alta 1, Alta 2)
- Histórico com filtros (medicada, alta, normal) e ordenação
- Gráficos de tendência com victory-native
- Streaks de consistência (dias seguidos) e challenges semanais (7 dias)
- Notificações push diárias (desenvolvimento build required)
- Sincronização bidirecional local↔servidor (offline-first)
- Tracking de medicamentos (seleção de lista do servidor)
- 5 abas nativas: Início, Gráficos, Conquistas, Amigos, Perfil

**Planned (per AGENTS.md):**
- Autenticação de usuários
- Gráfico de conexões sociais (família/amigos)
- Visibilidade compartilhada de medições
- Gamificação avançada (badges, conquistas)

**Constraints:**
- Sem sistema de autenticação ou contas de usuário
- Dados ficam locais no device do usuário
- Recursos sociais (família/amigos) são hardcoded com dados fictícios
- Sincronização requer servidor Express rodando (default: Tailscale IP 100.109.39.19:3001)
- Notificações push exigem development build (não disponíveis no Expo Go)
- Banco de dados local: expo-sqlite (bp-monitor.db), migrations inline

**Undecided:**
- Estratégia de autenticação (quando implementada)
- Modelo de compartilhamento de dados com familiares/médicos

## Brand Commitments

- Nome do app: "PressãoViva" (app.json), "Pressão Arterial Monitor" (tela de perfil)
- Paleta: coral (#FF6B6B) e teal (#2EC4B6) como cores primárias; gradiente coral→teal em CTAs
- Cores de classificação: verde #06D6A0 (normal), amarelo #FFD166 (elevada), vermelho #EF476F (alta)
- Tipografia: escala iOS-style (largeTitle→caption2) com tokens de pressão (pressureLarge 52px)
- Espaçamento: tokens xs(4)→xxxl(32)
- Modo claro/escuro automático (userInterfaceStyle: automatic)
- Todo texto de UI em Português (Brasil)

## Evidence on Hand

- Nome real do usuário: "Victor" (greeting na home screen)
- Nomes de familiares hardcoded: Francisco Fernandes (Pai), Nanci Lima (Mãe), Jonatha (Irmão)
- IP do servidor real: 100.109.39.19:3001 (Tailscale)
- Arquivos de teste para: useAppStore, sync, notifications, api, server, bpClassification
- Ausente: nenhum conteúdo de usuário real, dados sociais fictícios, imagens de marca

## Product Principles

1. **Offline-first:** dados sempre salvos localmente primeiro; sincronização é secundária
2. **Consistência sobre perfeição:** qualquer medição conta; gamificação recompensa regularidade, não precisão clínica
3. **Acessibilidade médica:** classificação AHA/ACC 2017, linguagem clara em pt-BR, disclaimer médico em todas as telas
4. **Simplicidade nativa:** 5 abas, fluxo de medição em um tap, zero autenticação, zero fricção

## Accessibility & Inclusion

- Fonte escalável dinâmica via `scaleFont(base, fontScale)` com `PixelRatio.getFontScale()`
- Todos os elementos interativos possuem `accessibilityLabel` e `accessibilityHint`
- Suporte a modo claro/escuro automático com tokens nativos iOS + fallback Android manual
