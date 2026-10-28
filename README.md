# Arterial Monitor

**PressãoViva** — Monitoramento de pressão arterial domiciliar com gamificação para aumentar a consistência do paciente nas medições.

## Visão Geral

Sistema completo para monitoramento de hipertensão em casa, composto por uma API REST para armazenamento de dados e um aplicativo mobile para registro e acompanhamento de medições.

## Stack

| Componente | Tecnologia |
|------------|------------|
| Mobile | Expo SDK 57, React Native 0.86, TypeScript |
| Backend | Node.js 22.13+ (recomendado: 24 LTS), Express, SQLite |
| Deploy | Docker Compose |

## Estrutura do Projeto

```
arterial-monitor/
├── mobile/          # App Expo (PressãoViva)
├── server/          # API REST (bp-api)
├── data/            # Banco SQLite (readings.db)
├── reports/         # Testes e relatórios
└── docker-compose.yml
```

## Configuração do Servidor

### Via Docker (Recomendado)

```bash
docker compose up -d
```

A API estará disponível em `http://localhost:3001`.

### Localmente

```bash
cd server
npm ci
npm start
```

## Configuração do Mobile

```bash
cd mobile
npm ci
npm start
```

### Plataformas

```bash
npm run android    # Android
npm run ios        # iOS
npm run web        # Web
```

## URL do Servidor

O app mobile conecta-se ao servidor por padrão em `http://100.109.39.19:3001` (Tailscale IP). Para alterar:

1. **Configurações do aplicativo**: chave AsyncStorage `@pressao_arterial_server_url` (persistente no dispositivo)
2. **Variável de ambiente**: `EXPO_PUBLIC_SERVER_URL` no build, aceita URL HTTP ou HTTPS completa
3. **Padrão**: `http://100.109.39.19:3001`

O valor salvo no aplicativo tem prioridade sobre o padrão do build. Restaurar o padrão remove a configuração local. Em um celular físico, use o endereço da máquina que executa a API; `localhost` aponta para o próprio celular. Há exemplos em `mobile/.env.example` e `server/.env.example`.

## Funcionalidades

- Registro de medições de pressão sistólica/diastólica e frequência cardíaca
- Classificação AHA/ACC 2017 (Normal, Elevada, Alta 1, Alta 2)
- Gráficos de tendência
- Lembretes por push notifications
- Tracking de medicamentos
- Gamificação: streaks e challenges semanais
- Sincronização local/servidor (offline-first)

Medições são confirmadas na interface depois de persistidas no SQLite. Edições e exclusões offline permanecem pendentes até a sincronização. IDs locais e IDs do servidor são independentes; `client_id` evita duplicatas ao repetir um envio cuja resposta foi perdida. A importação percorre páginas por cursor e não apaga dados locais por ausência em uma resposta limitada.

Lembretes locais podem ser ativados no Perfil às 08:00 e 20:00, no horário do dispositivo, mediante permissão do sistema. As estatísticas funcionam offline e as conquistas de sequência contam dias distintos e consecutivos.

## Testes

```bash
# Server
cd server && npm test

# Mobile
cd mobile && npm test

# Verificações adicionais no diretório mobile
npm run typecheck
npm run lint
npx expo install --check
npx expo export --platform android --output-dir dist
```

Os arquivos `package-lock.json` são versionados para instalações reproduzíveis. O workflow `.github/workflows/ci.yml` verifica API e mobile em Node 24 em pushes e pull requests.

O app ainda não possui autenticação e a camada de amigos/família usa dados demonstrativos. A sincronização associa os registros a uma única API; não oferece isolamento de contas ou migração automática entre servidores independentes.

Veja [o relatório de revisão](REVIEW_2026-10-28.md) para correções, verificações e limitações conhecidas.

## Licença

MIT
