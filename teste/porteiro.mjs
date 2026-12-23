// prova direta: Chromium com o porteiro ligado não alcança a rede da casa nem por websocket
import http from 'node:http';import fs from 'node:fs';import puppeteer from 'puppeteer-core';import net from 'node:net';
let n=0;const i=http.createServer((q,r)=>{n++;r.end('x')}).listen(8397);i.on('upgrade',(q,s)=>{n++;s.destroy()});
const src=fs.readFileSync('servidor.js','utf8');const a=src.indexOf('const privado'),b=src.indexOf('// ------------------------------------------------ navegador\n');
fs.writeFileSync('_p.mjs',"import http from 'node:http';import net from 'node:net';import dns from 'node:dns/promises';const REDE_LOCAL=false;\n"+src.slice(a,b)+"export {porteiro,privado};");
const {porteiro,privado}=await import('./_p.mjs');
for(const ip of ['10.1.1.1','192.168.1.50','127.0.0.1','172.30.32.1','100.64.0.1','169.254.1.1','::1','fd00::1','fe80::1','::ffff:192.168.1.50','::'])if(!privado(ip))throw ip;for(const ip of ['8.8.8.8','172.32.0.1','2606:4700::1'])if(privado(ip))throw ip;
const run=async args=>{n=0;const nav=await puppeteer.launch({executablePath:'/opt/pw-browsers/chromium',args:['--no-sandbox',...args]});const p=await nav.newPage();await p.setContent(`<img src=http://127.0.0.1:8397/i><script>new WebSocket('ws://127.0.0.1:8397/w');fetch('http://127.0.0.1:8397/f',{mode:'no-cors'}).catch(()=>{});open('http://127.0.0.1:8397/p')</script>`);await new Promise(r=>setTimeout(r,2500));await nav.close();return n};
const [sem]=[await run([])];const com=await run([`--proxy-server=http://127.0.0.1:${porteiro.address().port}`,'--proxy-bypass-list=<-loopback>']);
console.log('sem porteiro alcançou',sem,'| com porteiro alcançou',com);process.exit(com===0&&sem>0?0:1);
