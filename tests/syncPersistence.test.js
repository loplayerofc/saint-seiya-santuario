"use strict";
const assert = require("assert"), fs = require("fs"), os = require("os"), path = require("path"), net = require("net"), vm = require("vm");
const { spawn } = require("child_process");
const script = fs.readFileSync(path.join(__dirname, "../web-export/js/network.js"), "utf8");
async function freePort() { const s = net.createServer(); await new Promise(r=>s.listen(0,"127.0.0.1",r)); const p=s.address().port; await new Promise(r=>s.close(r)); return p; }
function client(base, token, username, initial={}, offline=false) {
  const data = new Map(Object.entries(initial));
  if(token) data.set('token',token); if(username) data.set('ss_idle_username',username);
  const storage = {getItem:k=>data.has(k)?data.get(k):null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
  const window = { location: {href:base+'/play'}, SSConfig: {TOKEN_STORAGE_KEY:'token', SAVE_STORAGE_KEY:'save', BACKEND_URL_KEY:'backend'} };
  const document = {getElementById:()=>null};
  const doFetch=(url,opts)=> offline === 'malformed' ? Promise.resolve({ok:true,json:async()=>({})}) : offline ? Promise.reject(Error('offline')) : fetch(base+url,opts);
  vm.runInNewContext(script,{window,document,localStorage:storage,fetch:doFetch,AbortController,setTimeout,clearTimeout,Date,JSON,URL,console});
  return {net:window.NetworkSync,data};
}
(async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'saint-save-test-')), port=await freePort(), base=`http://127.0.0.1:${port}`;
  let proc, logs='';
  async function start(){const env={...process.env,PORT:String(port),HOST:'127.0.0.1',DATA_DIR:dir};delete env.DATABASE_URL;proc=spawn(process.execPath,[path.join(__dirname,'../backend/server.js')],{env,stdio:['ignore','pipe','pipe']});proc.stdout.on('data',d=>logs+=d);proc.stderr.on('data',d=>logs+=d);for(let i=0;i<100;i++){if(proc.exitCode!==null)throw Error(logs);try{if((await fetch(base+'/api/health')).ok)return}catch(_){}await new Promise(r=>setTimeout(r,40))}throw Error('server did not start '+logs)}
  async function stop(){proc.kill('SIGTERM');await new Promise(r=>proc.once('exit',r))}
  async function register(user){const r=await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:user,password:'test123'})});assert.strictEqual(r.status,201);return r.json()}
  try {
    await start();let a=await register('ContaA'),other=await register('ContaB');
    const fragment=await fetch(base+'/api/characters/drop-validate',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.token},body:JSON.stringify({fragmentId:'frag_pegasus',qty:1})});assert.strictEqual(fragment.status,200);
    let original=client(base,a.token,a.username);assert.strictEqual(await original.net.initializeProgress(),null);
    let s={accountName:'ContaA',playerName:'A',level:12,gold:900,regionId:'sanctuary_athena',lastSavedAt:1};assert.strictEqual((await original.net.saveProgress(s)).saved,'cloud');
    // Troca real de identidades no mesmo armazenamento local.
    let bSameBrowser=client(base,other.token,other.username,Object.fromEntries(original.data));
    assert.strictEqual(await bSameBrowser.net.initializeProgress(),null);
    assert.strictEqual((await bSameBrowser.net.saveProgress({accountName:'ContaB',level:7,gold:77})).saved,'cloud');
    let aAgain=client(base,a.token,a.username,Object.fromEntries(bSameBrowser.data));
    const aResult=await aAgain.net.initializeProgress();
    assert.strictEqual(aResult.level,12);assert.strictEqual(aResult.gold,900);
    let fresh=client(base,a.token,a.username);let recovered=await fresh.net.initializeProgress();assert.strictEqual(recovered.level,12,'navegador novo carrega nuvem em vez do estado inicial');assert.strictEqual(recovered.gold,900);
    let wrong=client(base,other.token,other.username,{'save':JSON.stringify(s)});assert.strictEqual((await wrong.net.initializeProgress()).level,7,'save legado de outra conta não é importado');assert.strictEqual(wrong.net.loadBackup(),null);
    let legacy=client(base,a.token,a.username,{'save':JSON.stringify({...s,level:18})});assert.strictEqual((await legacy.net.initializeProgress()).level,12);assert.strictEqual(legacy.net.loadBackup().level,18,'cópia local antiga preservada');
    // Uma cópia local mais recente nunca substitui silenciosamente a conta.
    let newer=client(base,a.token,a.username,Object.fromEntries(original.data));
    const localKey=[...newer.data.keys()].find(k=>k.includes(':server:')&&k.endsWith(':account:contaa'));
    const modified=JSON.parse(newer.data.get(localKey));modified.level=40;modified.lastSavedAt=Date.now()+100000;
    newer.data.set(localKey,JSON.stringify(modified));
    assert.strictEqual((await newer.net.initializeProgress()).level,12,'nuvem prevalece sobre relógio local');
    assert.strictEqual(newer.net.loadBackup().level,40,'divergência local é preservada');
    assert.strictEqual((await newer.net.saveProgress({accountName:'ContaB',level:1})).saved,'none','estado da outra conta não é salvo');
    newer.net.setBackendUrl('https://servidor-diferente.example/api');
    assert.strictEqual(newer.net.loadLocal(),null,'mesmo usuário em servidor distinto não herda cache');
    assert.strictEqual((await newer.net.saveProgress(s)).saved,'none','trocar servidor bloqueia cache e nuvem até recarregar');assert.strictEqual(newer.net.loadLocal(),null);
    let malformed=client(base,a.token,a.username,{},'malformed');assert.strictEqual(await malformed.net.initializeProgress(),null);assert.strictEqual((await malformed.net.saveProgress({accountName:'ContaA',level:1})).saved,'local','resposta inválida não libera escrita');
    let broken=client(base,a.token,a.username,{},true);assert.strictEqual(await broken.net.initializeProgress(),null);let blocked=await broken.net.saveProgress({level:1});assert.strictEqual(blocked.saved,'local');
    // Sessões partem da mesma revisão; a primeira grava e a outra não a sobrescreve.
    let one=client(base,a.token,a.username), two=client(base,a.token,a.username);let v1=await one.net.initializeProgress(),v2=await two.net.initializeProgress();v1.gold=1200;v2.gold=10;assert.strictEqual((await one.net.saveProgress(v1)).saved,'cloud');let conflict=await two.net.saveProgress(v2);assert.strictEqual(conflict.saved,'local');assert.match(conflict.error,/outra sessão/);
    let final=client(base,a.token,a.username);assert.strictEqual((await final.net.initializeProgress()).gold,1200);
    await stop();await start();let afterRestart=client(base,a.token,a.username);assert.strictEqual((await afterRestart.net.initializeProgress()).gold,1200,'save confirmado persiste após reinício');
    console.log('PASS: navegador novo, isolamento entre contas, backup legado, falha de nuvem, conflito e reinício.');
  } finally { if(proc&&proc.exitCode===null)await stop();fs.rmSync(dir,{recursive:true,force:true}); }
})().catch(e=>{console.error(e);process.exitCode=1});
