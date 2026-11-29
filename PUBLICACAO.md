# Publicação do Saint Seiya Idle MMORPG 2D

O jogo roda em **um único processo Node.js** (`node backend/server.js`): o backend
autoritativo (contas, save, anti-trapaça, mundo compartilhado, ranking e chat)
também serve o cliente de `web-export/`. A publicação oficial é pela **Render**
(`render.yaml`).

---

## Parte 1 — Rodar localmente

```bash
cd backend && npm install   # só precisa do driver "pg" se usar PostgreSQL
node server.js              # http://localhost:8080
```

---

## Parte 2 — Configuração do backend (`backend/`)

O backend controla autenticação (`scrypt` + token assinado HMAC), persistência em nuvem, ranking/presença MMO, **mundo compartilhado com 5 instâncias por mapa (3 PvE + 2 PvP)** via `POST /api/world/sync` e cálculo autoritativo de progresso offline.

1. Entre na pasta `backend/`:
   ```bash
   cd backend
   cp .env.example .env
   ```
2. Edite `.env` definindo um `TOKEN_SECRET` forte e `ALLOWED_ORIGIN=https://meujogo.com`.
   - **`TOKEN_SECRET` é obrigatório em produção**: com `NODE_ENV=production` o servidor não inicia sem ele (ou com o valor de exemplo). Gere com `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. No Render ele já é gerado sozinho (`render.yaml`).
   - Trocar o `TOKEN_SECRET` desconecta todos os jogadores (eles só precisam entrar de novo).
   - Sem proxy na frente (Node exposto direto), defina `TRUST_PROXY=false`. Veja `docs/ANTI_CHEAT.md`.
   - `SERVE_STATIC=false` só se o cliente for servido por outro domínio (o padrão é o próprio backend servir `web-export/`).
3. Inicie o servidor:
   ```bash
   npm start
   ```
4. Para banco de dados relacional em produção (PostgreSQL ou SQLite), aplique `backend/schema.sql`.

---

## Parte 3 — Atualizar o servidor online (deploy + reload automático dos jogadores)

O jogo **não é publicado por FTP nem por cópia manual**: ele roda a partir do repositório git e serve os arquivos de `web-export/` com `no-store`. Publicar = **colocar os arquivos novos no servidor e reiniciar o processo**. Quem estiver jogando é reconectado sozinho na versão nova.

### Como funciona o reload automático

1. O backend calcula no boot um **`version`** (hash de `backend/**/*.js`, `web-export/index.html`, `web-export/portal.html`, `web-export/js/*.js`, `web-export/css/*.css`) e guarda o **`startedAt`** do processo.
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

### Render (render.yaml, deploy automático)

O repositório já tem `render.yaml`. Fluxo:

1. **Merge do PR na branch configurada na Render** (normalmente `main`) → a Render **builda e publica sozinha** (`npm install` + `node backend/server.js`).
   - **Atenção**: se o código novo ainda está em um PR/branch, a Render continua publicando a `main` antiga — e aí **restart nenhum** faz o cliente recarregar (a build nem tem `/api/version`). O `curl` do checklist acima mostra isso na hora.
2. Sem merge? Na dashboard: **Manual Deploy → Deploy latest commit** (ou **Restart service** para só reiniciar).
3. O restart já aplica o reload nos jogadores conectados, sem precisar de nada no cliente.

> Plano free hiberna por inatividade; o primeiro acesso depois disso demora alguns segundos e o próprio cliente reconecta.

### Depois do deploy — checklist rápido

| Passo | Comando/checagem |
| --- | --- |
| Versão subiu | `curl -s https://seudominio.com/api/version` (o `version`/`startedAt` muda) |
| Servidor no ar | `curl -s https://seudominio.com/api/health` |
| Jogador conectado | passa pelo aviso “Servidor atualizado” e volta na instância anterior |
| Sem cache velho | HTML/JS/CSS saem com `no-store` direto do backend |

> Importante: **nada de cache agressivo em `.js`/`.css`**. O backend já responde `no-store`; se colocar um CDN na frente, crie *bypass* para `/api/*` e não guarde `.js`/`.css`.

### Persistência de progresso e recuperação

O progresso da nuvem da conta é sempre carregado antes do primeiro salvamento automático, sem usar o relógio do navegador para substituí-lo. O cache local é separado por conta e por endereço do servidor; dados antigos sem identificação do servidor não são importados automaticamente. Uma cópia local anterior compatível com a conta é preservada para exportação em **Conta → Exportar cópia local anterior**. Se a leitura da nuvem falhar, o cliente não envia o estado inicial para o servidor; exporte o progresso local e recarregue quando a conexão voltar. Quando outra sessão alterar o save, o cliente atualizado bloqueia a sobrescrita e pede que o jogador exporte uma cópia antes de recarregar. Não existe mesclagem automática entre saves divergentes.

Os novos clientes incluem a revisão recebida do servidor ao salvar. Clientes antigos não enviam revisão e não estão cobertos por essa proteção: atualize ou feche todas as abas antes de usar mais de um navegador. A comparação de revisão é feita na memória de um único processo; múltiplas réplicas de servidor exigem controle transacional no banco para proteção equivalente.

Para produção, configure `DATABASE_URL` em um PostgreSQL persistente com backups independentes. Sem isso, o backend usa `backend/data/db.json` (ou `DATA_DIR`); em sistemas com disco efêmero, como uma implantação gratuita típica no Render, o arquivo pode desaparecer após reinício ou deploy. A resposta positiva para uma gravação JSON confirma o arquivo local, **não** sua durabilidade em disco efêmero. Se PostgreSQL for configurado e não inicializar, o servidor para em vez de usar silenciosamente um banco temporário. Um salvamento já sobrescrito antes desta correção não pode ser reconstruído automaticamente: verifique backup do banco ou exporte o save do navegador original sem limpar seus dados.

### Conta de teste com tudo no máximo

Use `scripts/create_test_account.js` para testar o fim de jogo antes de publicar. Ele roda no mesmo ambiente do servidor, com o mesmo `DATABASE_URL` ou `DATA_DIR`:

1. **Pare o servidor**, pelo mesmo motivo do reset abaixo.
2. Simule: `node scripts/create_test_account.js`. Mostra o que seria criado e não grava nada.
3. Crie: `node scripts/create_test_account.js --confirm CRIAR-CONTA-TESTE`. Cria a conta `teste_max` com a senha `Santuario600`.
   - `--usuario` e `--senha` trocam o login e a senha.
   - `--sobrescrever` refaz uma conta que já existe.
4. Inicie o servidor e entre com a conta.

O que a conta recebe:
- Os 5 Cavaleiros no Nv. 600, com 21 estrelas e treinos no máximo.
- Despertar 20/20 e 30 pontos de talento livres por Cavaleiro.
- Armadura de Fênix Lendária +5.
- Atlas, 12 Casas, Grande Mestre e Sagas completos.
- Todas as Relíquias da Torre no nível 5.
- 5 bilhões de ouro, poções e materiais.

No servidor oficial, use uma senha própria e apague a conta depois dos testes.

### Reset geral do mundo (contas e personagens do zero)

Use `scripts/reset_world.js` no mesmo ambiente do servidor (com o mesmo `DATABASE_URL` ou `DATA_DIR`):

1. **Pare o servidor.** Ele mantém tudo em memória e regravaria o que foi apagado.
2. Simule: `node scripts/reset_world.js`. Mostra quantas contas, saves e mensagens existem e não apaga nada.
3. Execute: `node scripts/reset_world.js --confirm RESETAR-TUDO`. Faz backup em `backend/data/reset-backups/` e apaga contas, saves (personagens e ranking) e chat. Com `--so-personagens`, mantém as contas e senhas.
4. Inicie o servidor de novo.

No disco efêmero do Render, copie o arquivo de backup para fora antes de reiniciar. No PostgreSQL, faça também um backup pelo painel do provedor. Os jogadores que tiverem um save antigo no navegador não o reenviam: ao recriar a conta, o cliente percebe que o save local é mais antigo que a conta, guarda uma cópia e começa do zero.

#### Sem terminal (Render gratuito): reset pela variável `RESET_MUNDO`

1. No painel do Render → **Environment** → **Add Environment Variable**, preencha os **dois campos separados**:
   - **Key:** `RESET_MUNDO`
   - **Value:** `RESETAR-TUDO` (apaga contas, personagens/ranking e chat) ou `RESETAR-PERSONAGENS` (mantém contas e senhas). Para um reset novo, acrescente um número: `RESETAR-PERSONAGENS-2`, `-3`…

   O servidor aceita a chave em minúsculas (`reset_mundo`), o valor em minúsculas e até a linha inteira `RESET_MUNDO=RESETAR-PERSONAGENS-2` colada num dos campos. Nos **Logs** aparece `[Reset do mundo] Pedido encontrado na variável …` mostrando o que foi lido.
2. Salve: o Render reinicia o serviço (ou use **Manual Deploy → Deploy latest commit**). O reset roda na inicialização, **antes** de o servidor atender qualquer jogador.
3. Confira nos **Logs** a linha `[Reset do mundo] "RESETAR-TUDO" APLICADO: …` ou abra `/api/health` (campo `worldReset`).
4. Remova a variável. Mesmo que fique, o mesmo valor **não roda de novo** (fica registrado no banco). Para um novo reset no futuro, use outro valor, por exemplo `RESETAR-TUDO-2`.

Backup automático antes de apagar: no PostgreSQL vai para a tabela `world_resets` (coluna `backup`) do próprio banco; no JSON vai para `DATA_DIR/reset-backups/`. Se algo falhar no meio, a transação é desfeita e nada é apagado. Valores diferentes dos dois acima são ignorados com um aviso no log.

Saves antigos guardados no navegador: o servidor informa a data do último reset (carregada do banco em todo boot, mesmo depois de remover a variável) e o jogo descarta automaticamente o save local anterior a ela (fica só uma cópia para exportação). Se um cliente desatualizado reenviar mesmo assim, o anti-trapaça conta o tempo a partir do reset/da primeira carga — o progresso aceito é o de uma conta nova. Isso vale também para `RESETAR-PERSONAGENS`, em que as contas são antigas.

