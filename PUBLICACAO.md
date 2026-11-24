# Guia de Exportação (GDevelop 5) e Publicação HTTPS

Este guia explica como publicar o **Saint Seiya Idle MMORPG 2D** na internet via HTTPS para jogar diretamente no navegador em Desktop e Mobile, sem instalação.

---

## Parte 1 — Exportar HTML5 no GDevelop 5 (Projeto Fonte)

1. Abra o **GDevelop 5** (Desktop ou Web).
2. Clique em **Abrir um projeto** e selecione `gdevelop-project/game.json`.
3. Confira em **Propriedades do Jogo**:
   - `Adaptar resolução do jogo em tempo de execução`: **Ativado** (`adaptWidth`).
   - `Orientação`: **Padrão / Qualquer** (permite vertical e horizontal no mobile).
4. Clique em **Publicar → Exportar para outras plataformas → HTML5 (Web)**.
5. Exporte para uma pasta local (ou utilize diretamente a pasta `web-export/` já entregue pronta e otimizada com a HUD responsiva completa).

---

## Parte 2 — Hospedagem Estática HTTPS do Cliente (`web-export/`)

Você pode hospedar `web-export/` gratuitamente com HTTPS automático em qualquer serviço estático:

### Opção A: Vercel
1. Instale a CLI ou conecte o repositório na Vercel.
2. Defina o diretório raiz como `web-export` e use `config/vercel.json` (ajuste `https://api.meujogo.com` para a URL do seu backend).
3. Execute `vercel --prod`.

### Opção B: Netlify / Cloudflare Pages
1. Aponte a pasta de publicação para `web-export/`.
2. Utilize `config/netlify.toml` (Netlify) ou `web-export/_headers` (Cloudflare Pages).

### Opção C: VPS Próprio com Nginx + Let's Encrypt (HTTPS)
1. Copie `web-export/` para `/var/www/saint-seiya-idle/web-export`.
2. Copie `config/nginx.conf` para `/etc/nginx/sites-available/saint-seiya-idle`.
3. Substitua `meujogo.com` pelo seu domínio real e gere o certificado SSL com Certbot:
   ```bash
   sudo certbot --nginx -d meujogo.com -d www.meujogo.com
   sudo systemctl reload nginx
   ```

---

## Parte 3 — Publicação do Backend Separado (`backend/`)

O backend controla autenticação (`scrypt` + token assinado HMAC), persistência em nuvem, ranking/presença MMO, **mundo compartilhado com 5 instâncias por mapa (3 PvE + 2 PvP)** via `POST /api/world/sync` e cálculo autoritativo de progresso offline.

1. Entre na pasta `backend/`:
   ```bash
   cd backend
   cp .env.example .env
   ```
2. Edite `.env` definindo um `TOKEN_SECRET` forte e `ALLOWED_ORIGIN=https://meujogo.com`.
   - Se o frontend estiver hospedado em um CDN separado (Vercel/Netlify), defina `SERVE_STATIC=false`.
3. Inicie o servidor:
   ```bash
   npm start
   ```
4. Para banco de dados relacional em produção (PostgreSQL ou SQLite), aplique `backend/schema.sql`.
5. No cliente web (botão **Conta** → *URL do Backend*), ou via proxy `/api/` no Nginx/Vercel/Netlify, aponte para o endpoint HTTPS do backend.

---

## Parte 4 — Atualizar o servidor online (deploy + reload automático dos jogadores)

O jogo **não é publicado por FTP nem por cópia manual**: ele roda a partir do repositório git e serve os arquivos de `web-export/` com `no-store`. Publicar = **colocar os arquivos novos no servidor e reiniciar o processo**. Quem estiver jogando é reconectado sozinho na versão nova.

### Como funciona o reload automático

1. O backend calcula no boot um **`version`** (hash de `backend/*.js`, `web-export/index.html`, `web-export/portal.html`, `web-export/js/*.js`, `web-export/css/*.css`) e guarda o **`startedAt`** do processo.
2. O cliente consulta `GET /api/version` a cada 15 s (`web-export/js/versionSync.js`).
3. Ao reiniciar com arquivos novos (ou mesmo sem mudança de código), o cliente:
   - **salva o progresso** na nuvem (flush do save);
   - mostra o aviso **“Servidor atualizado — reconectando seu Cavaleiro…”**;
   - **recarrega a página**, que vem com os arquivos novos;
   - volta autenticado (token no `localStorage` + cookie `ss_session`) e o `WorldSync` reencontra a instância automaticamente.
4. Se o servidor estiver caindo/reiniciando, o cliente **não recarrega no meio da queda**: ele espera o servidor voltar (2 falhas seguidas marcam “offline”) e reconecta.

Conferir a versão publicada:

```bash
curl -s https://seudominio.com/api/version
# {"ok":true,"version":"4f3c9a1b77de","buildId":"4f3c9a1b77de","startedAt":1795460000000,...}
```

Se esse endpoint responder **404**, o servidor está rodando uma **build antiga** (sem este recurso) — é exatamente o que acontece quando o Render publica a `main` e o código novo ainda está em um PR/branch. Nesse caso os jogadores não têm como recarregar sozinhos: publique a build atual primeiro (veja o item 1 do checklist abaixo).

Onde ver a versão jogando: **Configurações → Versão do Jogo** mostra `cliente X • servidor Y` (e “servidor sem /api/version” quando a build é antiga), com o botão **🔄 Verificar atualizações** fazendo uma checagem na hora. No portal, a pílula de status mostra `• v<hash>` quando a build é nova e `• build antiga` quando não é.

### Se o restart não recarrega os jogadores (checklist)

| # | Causa provável | Como confirmar | Correção |
| --- | --- | --- | --- |
| 1 | **A produção não tem este código** (Render publicando `main`, código só no PR/branch) | `curl https://SEU-APP.onrender.com/api/version` → **404** | Faça o **merge do PR** na `main` (o Render publica sozinho) ou mude a branch do serviço na Render para a do PR. Depois do deploy, `curl` deve devolver `{"ok":true,"version":...}` |
| 2 | Restart sem rebuild | deploy antigo continua igual | Use **Manual Deploy → Deploy latest commit** (e não apenas *Restart service*), conferindo o commit mostrado na dashboard |
| 3 | Cliente com a página aberta desde a build antiga | Console (F12) sem mensagens `[VersionSync]` / Configurações sem “Versão do Jogo” | Um **F5** único nesse navegador; daí em diante o reload é automático |
| 3b | Portal aberto durante o deploy | — | O próprio portal avisa “Nova versão do Santuário publicada” e recarrega sozinho em 15 s |
| 4 | Cliente estático em outro domínio/CDN sem proxy de `/api` | Console: `[VersionSync] não foi possível ler a versão do servidor: HTTP 404 em https://site/api/version` | Configure o proxy `/api` no CDN **ou** preencha **Configurações → URL do Backend** (aceita `https://api.seudominio.com/api`) |
| 5 | Proxy/CDN cacheando `/api/version` | `curl -I` mostra `Cache-Control` diferente de `no-store` | O backend já envia `no-store`; se houver CDN na frente, crie regra de *bypass* para `/api/*` |
| 6 | Servidor hibernou (Render free) e voltou com processo novo | `/api/version` responde com `startedAt` novo | É o comportamento esperado: quem estava online volta e recebe o reload; nada a fazer |

### Página de status (sem login): `/status`

Abra `https://SEUDOMINIO/status` em qualquer navegador: mostra **build publicada**, **tempo no ar**, **banco** (postgresql/json), **contas**, **jogadores online** e as **instâncias**. Se aparecer “build antiga (sem /api/version)”, o deploy não subiu; se aparecer `online` com um hash, o servidor está na versão nova.

> O HTML do jogo sai do servidor com o `?v=<BUILD_ID>` injetado em **todo** `.js`/`.css`. Assim, mesmo que algum proxy guarde o HTML, um reload baixa os arquivos da build atual (o cache-busting manual deixou de ser necessário).

Diagnóstico pelo console do navegador (F12):

```
[VersionSync] monitorando atualizações: { version: "4f3c9a1b77de", startedAt: 1795460000000, api: "/api" }
[VersionSync] Atualização detectada: { antes: "4f3c9a1b77de", agora: "9ab21c4f0e11", origem: "version" }
```

Sem nenhuma linha `[VersionSync]` = o navegador está rodando a build antiga (item 1 ou 3).

### Opção A — Render (render.yaml, deploy automático)

O repositório já tem `render.yaml`. Fluxo:

1. **Merge do PR na branch configurada na Render** (normalmente `main`) → a Render **builda e publica sozinha** (`npm install` + `node backend/server.js`).
   - **Atenção**: se o código novo ainda está em um PR/branch, a Render continua publicando a `main` antiga — e aí **restart nenhum** faz o cliente recarregar (a build nem tem `/api/version`). O `curl` do checklist acima mostra isso na hora.
2. Sem merge? Na dashboard: **Manual Deploy → Deploy latest commit** (ou **Restart service** para só reiniciar).
3. O restart já aplica o reload nos jogadores conectados, sem precisar de nada no cliente.

> Plano free hiberna por inatividade; o primeiro acesso depois disso demora alguns segundos e o próprio cliente reconecta.

### Opção B — VPS próprio (git pull + restart) — recomendado

Com o serviço systemd de `config/saint-seiya.service` instalado:

```bash
# no seu PC: manda as atualizações para o GitHub
git push origin arena/1fedfe2d-saint-seiya-santuario   # (ou já mesclado em main)

# no servidor: baixa e reinicia
cd /var/www/saint-seiya
bash scripts/deploy.sh
```

O script faz `git fetch` + `git pull --ff-only` (sem merge no servidor), instala dependências só quando necessário, reinicia via **systemd** (ou **pm2**, se for o caso) e confirma a nova versão em `/api/version`.

Variações:

```bash
BRANCH=main SERVICE=saint-seiya bash scripts/deploy.sh   # branch/serviço diferentes
SKIP_GIT=1 bash scripts/deploy.sh                        # só reiniciar (arquivos já copiados)
SKIP_RESTART=1 bash scripts/deploy.sh                    # só atualizar arquivos
APP_DIR=/var/www/saint-seiya bash scripts/deploy.sh      # pasta diferente
```

Instalação única do serviço (primeira vez):

```bash
sudo cp config/saint-seiya.service /etc/systemd/system/saint-seiya.service
sudo systemctl daemon-reload
sudo systemctl enable --now saint-seiya
journalctl -u saint-seiya -f     # logs
```

Reinício manual, sem script (equivale ao “reload do servidor”):

```bash
cd /var/www/saint-seiya && git pull --ff-only && sudo systemctl restart saint-seiya
```

### Opção C — Enviar arquivos sem git (rsync/scp)

Se o servidor não tem o repositório:

```bash
rsync -avz --delete --exclude 'backend/data/db.json' web-export backend/ usuario@servidor:/var/www/saint-seiya/
ssh usuario@servidor 'sudo systemctl restart saint-seiya'
```

### Depois do deploy — checklist rápido

| Passo | Comando/checagem |
| --- | --- |
| Versão subiu | `curl -s https://seudominio.com/api/version` (o `version`/`startedAt` muda) |
| Servidor no ar | `curl -s https://seudominio.com/api/health` |
| Jogador conectado | passa pelo aviso “Servidor atualizado” e volta na instância anterior |
| Sem cache velho | HTML/JS/CSS saem com `no-cache` (backend, `config/nginx.conf`, `_headers`, `config/vercel.json`) |

> Importante: **nada de cache agressivo em `.js`/`.css`**. O backend já responde `no-store`; nas opções Nginx/Cloudflare/Vercel os arquivos de configuração do repositório já estão ajustados para `no-cache`.

### Persistência de progresso e recuperação

O progresso da nuvem da conta é sempre carregado antes do primeiro salvamento automático, sem usar o relógio do navegador para substituí-lo. O cache local é separado por conta e por endereço do servidor; dados antigos sem identificação do servidor não são importados automaticamente. Uma cópia local anterior compatível com a conta é preservada para exportação em **Conta → Exportar cópia local anterior**. Se a leitura da nuvem falhar, o cliente não envia o estado inicial para o servidor; exporte o progresso local e recarregue quando a conexão voltar. Quando outra sessão alterar o save, o cliente atualizado bloqueia a sobrescrita e pede que o jogador exporte uma cópia antes de recarregar. Não existe mesclagem automática entre saves divergentes.

Os novos clientes incluem a revisão recebida do servidor ao salvar. Clientes antigos não enviam revisão e não estão cobertos por essa proteção: atualize ou feche todas as abas antes de usar mais de um navegador. A comparação de revisão é feita na memória de um único processo; múltiplas réplicas de servidor exigem controle transacional no banco para proteção equivalente.

Para produção, configure `DATABASE_URL` em um PostgreSQL persistente com backups independentes. Sem isso, o backend usa `backend/data/db.json` (ou `DATA_DIR`); em sistemas com disco efêmero, como uma implantação gratuita típica no Render, o arquivo pode desaparecer após reinício ou deploy. A resposta positiva para uma gravação JSON confirma o arquivo local, **não** sua durabilidade em disco efêmero. Se PostgreSQL for configurado e não inicializar, o servidor para em vez de usar silenciosamente um banco temporário. Um salvamento já sobrescrito antes desta correção não pode ser reconstruído automaticamente: verifique backup do banco ou exporte o save do navegador original sem limpar seus dados.
