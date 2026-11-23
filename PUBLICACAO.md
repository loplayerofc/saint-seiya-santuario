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
