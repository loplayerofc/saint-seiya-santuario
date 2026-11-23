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

### Opção A — Render (render.yaml, deploy automático)

O repositório já tem `render.yaml`. Fluxo:

1. **Merge do PR na branch configurada na Render** (normalmente `main`) → a Render **builda e publica sozinha** (`npm install` + `node backend/server.js`).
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
