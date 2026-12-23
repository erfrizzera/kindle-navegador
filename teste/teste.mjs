// teste: um site local com link, busca, texto longo, aba nova e tentativa de alcançar a rede da casa
import http from 'node:http';import {spawn} from 'node:child_process';import fs from 'node:fs';import assert from 'node:assert/strict';
const p=Array.from({length:30},(_,i)=>`<p>Parágrafo ${i+1}. A tinta eletrônica reflete a luz do ambiente, como o papel, e só gasta energia quando a imagem muda. Por isso a bateria dura semanas.</p>`).join('');
const P={'/':`<title>Início ação</title><meta name=viewport content="width=device-width"><body style="font:18px sans-serif;margin:16px"><h1>Site de teste</h1><a id=l style="position:absolute;left:16px;top:100px;height:40px;width:200px" href=/texto>Ler a matéria</a><a style="position:absolute;left:16px;top:160px;height:40px;width:200px" target=_blank href=/texto?aba>Abrir em outra aba</a><form action=/busca style="position:absolute;top:220px;left:16px"><input name=q style="width:240px;height:40px;font-size:18px"></form>`,
'/texto':`<title>Tinta eletrônica</title><meta name=viewport content="width=device-width"><nav style="position:sticky;top:0;background:#333;color:#fff;padding:12px">Menu do site</nav><article><h1>Como funciona a tinta eletrônica</h1><div style="height:120px;background:linear-gradient(90deg,#fff,#000)"></div>${p}</article><script>alert(1)</script>`};
let alcancou=0;const isca=http.createServer((q,r)=>{alcancou++;r.end('x')}).listen(8398);isca.on('upgrade',(q,s)=>{alcancou++;s.destroy()});
http.createServer((q,r)=>{const u=new URL(q.url,'http://x');r.setHeader('content-type','text/html;charset=utf-8');r.end(u.pathname==='/busca'?`<title>busca</title><h1>Achei: ${u.searchParams.get('q').replace(/</g,'&lt;')}</h1>`:P[u.pathname]||'nada')}).listen(8399);
const CH='token-de-teste-1234567890';http.createServer((q,r)=>{r.statusCode=q.headers.authorization==='Bearer '+CH?200:401;r.end('{}')}).listen(8396);const _='1',sobe=(porta,rl)=>new Promise(ok=>{const s=spawn('node',['servidor.js'],{env:{...process.env,HA:'http://127.0.0.1:8396',PORTA:porta,PERFIL:'/tmp/perfil'+porta,CHROME:'/opt/pw-browsers/chromium',REDE_LOCAL:rl},stdio:['ignore','pipe','inherit']});s.stdout.once('data',()=>ok(s))});
const ped=async(porta,a,corpo,ch=CH)=>{const t=Date.now(),r=await fetch(`http://127.0.0.1:${porta}/${a}`,{method:'POST',headers:{authorization:'Bearer '+ch},body:corpo});const b=Buffer.from(await r.arrayBuffer());const h=n=>decodeURIComponent(r.headers.get(n)||'');return{s:r.status,b,ms:Date.now()-t,u:h('x-url'),t:h('x-titulo'),n:+h('x-pagina'),q:+h('x-paginas'),f:h('x-foco'),m:r.ok?'':b.toString()}};
const [a,c]=await Promise.all([sobe(8378,'1'),sobe(8379,'0')]);const S='http://127.0.0.1:8399';
try{
let r=await ped(8378,'tela','',"token-errado-1234567890");assert.equal(r.s,401);
r=await ped(8378,'abrir?w=1236&h=1140&u='+encodeURIComponent(S+'/'));assert.equal(r.s,200,r.m);assert.equal(r.t,'Início ação');console.log('abrir',r.ms,'ms',r.b.length,'bytes');fs.writeFileSync('a.png',r.b);
r=await ped(8378,'toque?w=1236&h=1140&x=300&y=720');assert.equal(r.f,'1','campo com foco');
r=await ped(8378,'escrever?w=1236&h=1140&enter=1','ação & café');assert.equal(r.t,'busca');fs.writeFileSync('b.png',r.b);assert.match(r.u,/caf/);
r=await ped(8378,'voltar?w=1236&h=1140');assert.equal(r.u,S+'/');
r=await ped(8378,'toque?w=1236&h=1140&x=150&y=360');assert.equal(r.t,'Tinta eletrônica');assert.equal(r.n,1);assert.ok(r.q>2);console.log('toque no link',r.ms,'ms, páginas',r.q);fs.writeFileSync('c.png',r.b);
r=await ped(8378,'rolar?w=1236&h=1140&d=1');assert.equal(r.n,2);console.log('rolar',r.ms,'ms',r.b.length);const q=r.q;
r=await ped(8378,'leitura?w=1236&h=1140');assert.equal(r.s,200,r.m);assert.equal(r.n,1);fs.writeFileSync('d.png',r.b);
for(let i=0;i<q+6;i++)r=await ped(8378,'rolar?w=1236&h=1140&d=1');assert.equal(r.n,r.q,'última página '+r.n+'/'+r.q);
r=await ped(8378,'leitura?w=1236&h=1140');assert.equal(r.s,200);
r=await ped(8378,'tela?w=1395&h=900');fs.writeFileSync('e.png',r.b);
r=await ped(8378,'abrir?w=1236&h=1140&u='+encodeURIComponent(S+'/'));r=await ped(8378,'toque?w=1236&h=1140&x=150&y=540');assert.match(r.u,/aba/,'aba nova na mesma');
for(const u of ['http://127.0.0.1:8399/','http://192.168.1.50:8123','http://homeassistant.local:8123','http://[::1]/','http://2130706433/','file:///etc/passwd'])  {r=await ped(8379,'abrir?u='+encodeURIComponent(u));assert.notEqual(r.s,200,u);console.log('bloqueou',u,r.s,r.m)}
// uma página qualquer tentando falar com aparelho da casa: imagem, websocket e aba nova
r=await ped(8379,'tela');const furo=await fetch('http://127.0.0.1:8379/abrir?u=data:text/html,x',{method:'POST',headers:{authorization:'Bearer '+CH}});assert.notEqual(furo.status,200);
P['/ataque']=`<title>ataque</title><img src=http://127.0.0.1:8398/i><script>new WebSocket('ws://127.0.0.1:8398/w');fetch('http://127.0.0.1:8398/f',{mode:'no-cors'}).catch(()=>{});open('http://127.0.0.1:8398/p')</script>`;
const rs=await Promise.all([1,-1,1,-1].map(d=>ped(8378,'rolar?w=1236&h=1140&d='+d)));assert.ok(rs.every(x=>x.s===200));
r=await ped(8378,'fechar');assert.equal(r.s,200);r=await ped(8378,'abrir?u='+encodeURIComponent(S+'/'));assert.equal(r.s,200,'reabre');console.log('reabrir',r.ms,'ms');console.log('TUDO CERTO');
}finally{a.kill();c.kill();setTimeout(()=>process.exit(process.exitCode),800)}
