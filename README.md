# PressãoViva

Aplicativo para registrar a pressão medida em casa e levar ao médico um relatório que ele consiga usar. Acompanha um servidor pequeno, que você mesmo hospeda, para guardar uma cópia das medições e sincronizar aparelhos.

O PressãoViva não é um dispositivo médico, não mede a pressão e não faz diagnóstico.

| Parte | Tecnologia |
|---|---|
| `mobile/` | Expo SDK 57, React Native 0.86, TypeScript, SQLite no aparelho |
| `server/` | Node.js 24 (mínimo 22.13), Express, SQLite |
| `data/` | Criada na instalação: banco `readings.db` e cópias em `backups/` |

## O que faz

- Registra pressão, pulso, braço, remédio, sintomas e observações, com data e hora editáveis. No celular, também lê os números do visor por foto; confira sempre antes de salvar.
- Classifica cada medição pelas faixas de consultório da Diretriz Brasileira de Hipertensão 2025 (SBC) e compara a média de casa com 130/80.
- Guia uma semana de medição: 3 medidas de manhã e 3 à noite, por 4 a 6 dias.
- Mostra histórico e gráfico, e gera um relatório em PDF para a consulta.
- Avisa a hora de medir (8h e 20h) e de tomar os remédios cadastrados, e marca as doses do dia.
- Acompanha metas e conquistas de constância. Nenhuma depende do valor da pressão.
- Grava e importa medições no Apple Saúde ou no Health Connect, se você conectar.
- Funciona sem internet. Grava primeiro no aparelho e sincroniza depois.

## Instalar o servidor

Precisa de Docker com Compose. Na pasta do projeto:

1. Prepare a pasta de dados. O servidor roda como usuário comum (UID 1000), não como root:

   ```bash
   mkdir -p data && sudo chown -R 1000:1000 ./data
   ```

2. Crie um arquivo `.env` ao lado do `docker-compose.yml`:

   ```bash
   BP_BIND_ADDR=192.168.0.10
   API_TOKEN=cole-aqui-o-resultado-de-openssl-rand-hex-24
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
| `API_TOKEN` | **Obrigatória**, com pelo menos 32 caracteres: o servidor não inicia sem ela. Código de acesso, pedido em toda a `/api`. Digite o mesmo código no app, em Ajustes |
| `CORS_ORIGINS` | Só para a versão web do app: origens permitidas, separadas por vírgula. O app no celular não precisa |
| `BACKUP_DAILY`, `BACKUP_KEEP` | Cópia diária (ligada) e quantas manter (14) |
| `TRUST_PROXY` | Use `1` atrás de um proxy ou do `cloudflared`. Sem ela, todos os clientes dividem o mesmo limite, e um estranho pode bloquear o seu acesso. Sem proxy na frente, deixe vazia |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS` | Limite de requisições por endereço IP |

O servidor fala HTTP, sem criptografia. Use pelo Tailscale ou na rede de casa. Para expor à internet, coloque na frente um proxy com HTTPS e defina `TRUST_PROXY=1`.

Com um domínio na Cloudflare, use [deploy/cloudflared/docker-compose.yml](deploy/cloudflared/docker-compose.yml): ele sobe a API e um túnel próprio, sem abrir porta no computador. As instruções estão no início do arquivo. A Cloudflare termina o HTTPS, então tecnicamente consegue ver os dados.

Sem Docker: `cd server && npm ci && npm start`, com as variáveis de `server/.env.example`.

## Atualizar uma instalação existente

**Atualize o servidor antes do app.** O app novo não sincroniza com o servidor antigo: ele avisa e guarda as medições no aparelho até o servidor ser atualizado.

1. Pare o servidor: `docker compose down`
2. Copie a pasta `data` inteira para fora do projeto:

   ```bash
   sudo cp -a data ../data-antes-da-atualizacao
   ```

3. Baixe a versão nova do código.
4. Acerte o dono da pasta: `sudo chown -R 1000:1000 ./data`
5. Crie o `.env`, como na instalação. Sem `BP_BIND_ADDR` e `API_TOKEN`, o Compose não sobe.
6. Suba: `docker compose up -d --build`
7. Confira se o estado chega a `healthy` e se não há erro no log:

   ```bash
   docker compose ps
   docker compose logs bp-api
   ```

8. Instale o app novo. Digite o código de `API_TOKEN` em Ajustes, Sincronização, Servidor (avançado).

A migração do banco é automática na primeira partida. Antes dela, o servidor grava uma cópia em `data/backups/`, com `antes-da-migracao` no nome. Se a migração falhar, o banco fica como estava e o log diz o motivo.

## Backup e restauração

O servidor confere de hora em hora e copia o banco para `data/backups/` quando a última cópia diária tem mais de 24 horas. Para uma cópia na hora, com o servidor ligado:

```bash
docker compose exec bp-api npm run backup
```

As cópias ficam no mesmo disco do banco. Leve algumas para outro lugar.

Para restaurar:

```bash
docker compose down
sudo cp -a data ../data-antes-de-restaurar
sudo rm -f data/readings.db-wal data/readings.db-shm
sudo cp data/backups/NOME-DA-COPIA.db data/readings.db
sudo chown -R 1000:1000 ./data
docker compose up -d
```

No próximo sync, os aparelhos percebem que o banco mudou e reenviam as medições que faltam nele. Uma medição excluída depois da cópia pode reaparecer.

## Instalar o app

```bash
cd mobile
npm ci
cp .env.example .env    # ajuste EXPO_PUBLIC_SERVER_URL
npx expo run:android    # ou run:ios
```

Detalhes em [mobile/README.md](mobile/README.md).

### Endereço do servidor

O app usa, nesta ordem:

1. o endereço salvo em Ajustes, Sincronização, Servidor (avançado);
2. `EXPO_PUBLIC_SERVER_URL`, lida quando o app é compilado;
3. um endereço fixo em `mobile/src/constants/server.ts`, que é particular e não serve para outras instalações.

Defina `EXPO_PUBLIC_SERVER_URL` antes de compilar. No celular, `localhost` é o próprio celular: use o IP ou o nome do computador com a API. Ao trocar de servidor em Ajustes, as medições do aparelho são enviadas ao novo.

## Testes

```bash
cd server && npm test
cd mobile && npm test && npm run typecheck && npm run lint
```

O CI (`.github/workflows/ci.yml`) roda isso em Node 24, monta a imagem Docker e gera o pacote Android do app.

## Limites

- Não há contas. Todos os aparelhos ligados ao mesmo servidor compartilham as mesmas medições; use um servidor por pessoa.
- O nome, os lembretes de remédio, as doses marcadas, as semanas guiadas e as pausas ficam só no aparelho e não são sincronizados.
- No Android 12 ou mais novo, o sistema pode atrasar os lembretes. Para recebê-los na hora, abra Ajustes, "Avisos na hora certa", e permita alarmes para o PressãoViva.
- Uma dose marcada até as 4h conta para o dia anterior, porque pertence à noite que passou.
- O banco não é criptografado pelo app nem pelo servidor. A proteção é a do aparelho, do disco e da rede.
- No navegador não há lembretes, leitura por foto nem app de saúde.
- Sem a permissão de histórico do Health Connect, só os últimos 30 dias podem ser importados.
- Os testes simulam os módulos nativos. Entrega de avisos, câmera e apps de saúde precisam ser conferidos em um aparelho.

A [revisão de outubro de 2026](REVIEW_2026-10-28.md) é um registro histórico da versão anterior.

## Licença

MIT
