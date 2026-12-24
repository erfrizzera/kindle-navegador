// Navegador do Kindle: a página abre aqui, num Chromium sem tela, e o Kindle recebe só a imagem em 16 cinzas.
// Toda ação devolve a tela atual em PNG. Endereço, título e página vão nos cabeçalhos X-*.
import http from 'node:http';
import fs from 'node:fs';
import dns from 'node:dns/promises';
import net from 'node:net';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import puppeteer from 'puppeteer-core';
import sharp from 'sharp';

const lerOpcoes = () => { try { return JSON.parse(fs.readFileSync('/data/options.json', 'utf8')); } catch { return {}; } };
const op = lerOpcoes();
const HA = process.env.HA || 'http://homeassistant:8123';
const PORTA = +(process.env.PORTA || 8377);
const PARADO = (op.minutos_parado || 10) * 60000;
const PERFIL = process.env.PERFIL || '/data/perfil';
const CHROME = process.env.CHROME || ['/usr/bin/chromium-browser', '/usr/bin/chromium'].find(f => fs.existsSync(f));
const REDE_LOCAL = process.env.REDE_LOCAL === '1';   // só para teste
const ESCALA = 3;                                      // 3 pontos do Kindle por ponto da página

const LEITURA = fs.readFileSync(createRequire(import.meta.url).resolve('@mozilla/readability/Readability.js'), 'utf8');
const ANUNCIO = /(^|\.)(doubleclick\.net|googlesyndication\.com|google-analytics\.com|googletagmanager\.com|adnxs\.com|taboola\.com|outbrain\.com|criteo\.(com|net)|scorecardresearch\.com|amazon-adsystem\.com|hotjar\.com|navdmp\.com|teads\.tv)$/;

// ------------------------------------------------ a página não pode alcançar os aparelhos da casa
const privado = ip => {
  if (net.isIPv6(ip)) { const m = ip.match(/^::ffff:([\d.]+)$/i); return m ? privado(m[1]) : /^(::1?$|f[cd]|fe[89ab])/i.test(ip); }
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b < 128);
};
async function ipDe(host) {
  host = host.replace(/^\[|\]$/g, '').toLowerCase();
  if (REDE_LOCAL) return host;
  if (net.isIP(host)) return privado(host) ? null : host;
  if (host === 'localhost' || !host.includes('.') || /\.(local|localhost|internal|lan|home|arpa)$/.test(host)) return null;
  const l = await dns.lookup(host, { all: true });
  return l.some(e => privado(e.address)) ? null : (l.find(e => e.family === 4) || l[0]).address;
}
const proibido = async h => { try { return !(await ipDe(h)); } catch { return false; } };
// Porteiro: tudo o que o Chromium pede (página, aba nova, websocket) sai por aqui, já com o endereço conferido.
const porteiro = http.createServer(async (q, r) => {
  try {
    const u = new URL(q.url), ip = await ipDe(u.hostname);
    if (!ip || u.protocol !== 'http:') { r.writeHead(403); return r.end(); }
    const s = http.request({ host: ip, port: u.port || 80, method: q.method, path: u.pathname + u.search, headers: q.headers }, x => { r.writeHead(x.statusCode, x.headers); x.pipe(r); });
    s.on('error', () => { r.headersSent ? r.destroy() : (r.writeHead(502), r.end()); });
    r.on('close', () => s.destroy());
    q.pipe(s);
  } catch { r.writeHead(502); r.end(); }
});
porteiro.on('connect', async (q, c, sobra) => {
  c.on('error', () => {});
  try {
    const u = new URL('http://' + q.url), ip = await ipDe(u.hostname);
    if (!ip) return c.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    const s = net.connect(+u.port || 80, ip, () => { c.write('HTTP/1.1 200 OK\r\n\r\n'); if (sobra.length) s.write(sobra); s.pipe(c); c.pipe(s); });
    s.on('error', () => c.destroy()); s.on('close', () => c.destroy()); c.on('close', () => s.destroy());
  } catch { c.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); }
});
await new Promise(ok => porteiro.listen(0, '127.0.0.1', ok));

// ------------------------------------------------ navegador
let nav = null, pag = null, relogio = null, modoLeitura = false, tam = '';
async function pagina() {
  clearTimeout(relogio);
  relogio = setTimeout(fechar, PARADO);
  if (pag && !pag.isClosed() && nav?.connected) return pag;
  await fechar();
  // trava deixada por um desligamento no meio: sem isto o Chromium se recusa a abrir o perfil
  for (const f of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) fs.rmSync(PERFIL + '/' + f, { force: true });
  nav = await puppeteer.launch({
    executablePath: CHROME, userDataDir: PERFIL, headless: true, acceptInsecureCerts: false,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--disable-extensions', '--mute-audio', `--proxy-server=http://127.0.0.1:${porteiro.address().port}`, '--proxy-bypass-list=<-loopback>', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--disable-component-update', '--disable-background-networking', '--lang=pt-BR', '--js-flags=--max-old-space-size=256', '--renderer-process-limit=2'],
  });
  relogio = setTimeout(fechar, PARADO);
  pag = (await nav.pages())[0] || await nav.newPage();
  // versão de celular dos sites: letra grande e uma coluna só
  const v = (await nav.version()).match(/\d+/)[0];
  await pag.setUserAgent({ userAgent: `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${v}.0.0.0 Mobile Safari/537.36`,
    userAgentMetadata: { brands: [{ brand: 'Chromium', version: v }], platform: 'Android', platformVersion: '10', architecture: '', model: '', mobile: true } });
  await pag.setExtraHTTPHeaders({ 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.6' });
  await pag.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }, { name: 'prefers-color-scheme', value: 'light' }]);
  await pag.setRequestInterception(true);
  pag.on('request', async r => {
    try {
      const u = new URL(r.url());
      if (u.protocol === 'data:' || u.protocol === 'blob:' || u.href === 'about:blank') return await r.continue();
      if (!/^https?:$/.test(u.protocol) || r.resourceType() === 'media' || ANUNCIO.test(u.hostname)) return await r.abort('blockedbyclient');
      await r.continue();
    } catch { /* a página já saiu */ }
  });
  pag.on('dialog', d => d.dismiss().catch(() => {}));
  pag.on('popup', p => p?.close().catch(() => {}));
  await pag.evaluateOnNewDocument(() => {
    // o Kindle tem uma tela só: link de outra aba abre na mesma
    addEventListener('click', e => { const a = e.composedPath().find(n => n.tagName === 'A'); if (a?.target) a.target = '_self'; }, true);
    addEventListener('submit', e => { if (e.target.target) e.target.target = '_self'; }, true);
    window.open = u => { if (u) location.href = u; return window; };
    const css = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition:none!important;caret-color:transparent!important;scroll-behavior:auto!important}::-webkit-scrollbar{display:none}';
    const por = () => { const s = document.createElement('style'); s.textContent = css; (document.head || document.documentElement).append(s); };
    document.documentElement ? por() : addEventListener('DOMContentLoaded', por);
  });
  return pag;
}
async function fechar() {
  clearTimeout(relogio);
  const n = nav; nav = pag = null; tam = ''; modoLeitura = false;
  if (n) await n.close().catch(() => {});
}
async function medida(p, q) {
  const w = Math.min(1700, Math.max(300, +q.get('w') || 1236)), h = Math.min(1700, Math.max(300, +q.get('h') || 1200)), t = w + 'x' + h;
  if (t !== tam) { await p.setViewport({ width: Math.round(w / ESCALA), height: Math.round(h / ESCALA), deviceScaleFactor: ESCALA, isMobile: true, hasTouch: true }); tam = t; }
}
// espera a página assentar, sem ficar presa em site que nunca para de carregar
const assentar = (p, ms) => Promise.race([p.waitForNetworkIdle({ idleTime: 400, concurrency: 2, timeout: ms }).catch(() => {}), new Promise(r => setTimeout(r, ms))]);

const rolador = `(() => { let e = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  for (; e && e !== document.body && e !== document.documentElement; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if (/auto|scroll/.test(o) && e.scrollHeight > e.clientHeight + 40 && e.clientHeight > innerHeight * .5) return e; }
  return document.scrollingElement || document.documentElement; })()`;

function endereco(t) {
  t = t.trim();
  if (/^https?:\/\//i.test(t)) return t;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(t)) return 'https://' + t;
  return 'https://duckduckgo.com/html/?kl=br-pt&q=' + encodeURIComponent(t);
}
// site pesado em computador pequeno: passados 9 s, se já há texto na tela, mostra assim mesmo e ele termina de carregar depois
async function esperar(p, ida) {
  let fim = false, falha = null;
  ida.catch(x => { falha = x; }).finally(() => { fim = true; });
  for (let i = 0; !fim; i++) {
    await new Promise(r => setTimeout(r, 200));
    if (i > 45 && i % 5 === 0) {
      const texto = await Promise.race([p.evaluate('window.__antiga || location.protocol === "about:" ? 0 : (document.body?.innerText || "").trim().length').catch(() => 0), new Promise(r => setTimeout(r, 2000, 0))]);
      if (texto > 300 && !fim) return;
    }
  }
  if (falha) throw falha;
}
async function ir(p, u) {
  modoLeitura = false;
  const alvo = new URL(u);
  if (!/^https?:$/.test(alvo.protocol) || await proibido(alvo.hostname)) throw Object.assign(new Error('Esse endereço não pode ser aberto por aqui.'), { codigo: 403 });
  await p.evaluate(() => { window.__antiga = 1; }).catch(() => {});
  await esperar(p, p.goto(alvo.href, { waitUntil: 'domcontentloaded', timeout: 40000 }));
  await assentar(p, 3000);
}

const ACOES = {
  async abrir(p, q) { await ir(p, endereco(q.get('u') || '')); },
  async tela() {},
  async toque(p, q) {
    const antes = p.url();
    await p.touchscreen.tap((+q.get('x') || 0) / ESCALA, (+q.get('y') || 0) / ESCALA);
    await new Promise(r => setTimeout(r, 350));
    await assentar(p, p.url() !== antes ? 5000 : 1800);
    if (p.url() !== antes) modoLeitura = false;
  },
  async rolar(p, q) { await p.evaluate(`{const e = ${rolador}; e.scrollTop += (${+q.get('d') < 0 ? -1 : 1}) * (e.clientHeight - 48)}`); await assentar(p, 900); },
  async voltar(p) { modoLeitura ? await p.reload({ waitUntil: 'domcontentloaded', timeout: 20000 }) : await p.goBack({ waitUntil: 'domcontentloaded', timeout: 20000 }); modoLeitura = false; await assentar(p, 3000); },
  async recarregar(p) { modoLeitura = false; await p.reload({ waitUntil: 'domcontentloaded', timeout: 25000 }); await assentar(p, 4000); },
  async escrever(p, q, corpo) {
    if (q.get('limpar') === '1') await p.evaluate(() => { const e = document.activeElement; if (e && 'value' in e) { e.select?.(); } });
    if (q.get('limpar') === '1') await p.keyboard.press('Backspace');
    if (corpo) await p.keyboard.type(corpo);
    if (q.get('enter') === '1') { const antes = p.url(); await p.keyboard.press('Enter'); await new Promise(r => setTimeout(r, 400)); await assentar(p, p.url() !== antes ? 5000 : 2500); }
  },
  async leitura(p) {                        // só o texto, em letra de livro
    if (modoLeitura) return ACOES.recarregar(p);
    const a = await p.evaluate(`(() => { ${LEITURA}; const r = new Readability(document.cloneNode(true)).parse(); return r && r.length > 200 ? { t: r.title, c: r.content, s: r.siteName || location.hostname } : null })()`);
    if (!a) throw Object.assign(new Error('Esta página não tem um texto para ler.'), { codigo: 422 });
    await p.evaluate(a => {
      const d = new DOMParser().parseFromString(a.c, 'text/html');
      d.querySelectorAll('script,style,iframe,video,audio,form,button').forEach(e => e.remove());
      d.querySelectorAll('*').forEach(e => { for (const n of [...e.attributes]) if (!/^(href|src|alt)$/.test(n.name) || /^\s*javascript:/i.test(n.value)) e.removeAttribute(n.name); });
      const h = document.createElement('h1'), s = document.createElement('small'), c = document.createElement('main');
      s.textContent = a.s; h.textContent = a.t; c.append(s, h, ...d.body.childNodes);
      document.querySelectorAll('style,link[rel~=stylesheet]').forEach(e => e.remove());
      document.documentElement.removeAttribute('style'); document.documentElement.removeAttribute('class');
      document.body.replaceWith(document.createElement('body')); document.body.append(c);
      const st = document.createElement('style');
      st.textContent = 'body{margin:0;background:#fff;color:#000;font:19px/1.5 "Noto Serif",Georgia,serif}main{padding:14px 18px 40px;overflow-wrap:anywhere}h1{font-size:28px;line-height:1.15;margin:6px 0 16px}h2,h3{line-height:1.2}img{max-width:100%;height:auto}a{color:#000}pre{white-space:pre-wrap}small{font:14px sans-serif}::-webkit-scrollbar{display:none}';
      document.head.append(st); scrollTo(0, 0);
    }, a);
    modoLeitura = true; await assentar(p, 1500);
  },
};

async function foto(p) {
  const e = await p.evaluate(`(() => { const e = ${rolador}, a = document.activeElement, passo = Math.max(1, e.clientHeight - 48);
    return { u: location.href, t: document.title, n: Math.round(e.scrollTop / passo) + 1, q: Math.max(1, Math.ceil((e.scrollHeight - 48) / passo)),
      f: !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(button|submit|checkbox|radio|file|image|reset|range|color)$/.test(a.type))) } })()`);
  const crua = await p.screenshot({ type: 'png', captureBeyondViewport: false, optimizeForSpeed: true });
  const png = await sharp(crua).greyscale().linear(1.12, -8).png({ palette: true, colours: 16, dither: 0.8, compressionLevel: 6 }).toBuffer();
  return { png, e };
}

// ------------------------------------------------ servidor (um pedido por vez)
// Só entra quem o Home Assistant reconhece: o Kindle manda o mesmo token que já usa e quem confere é o próprio HA.
// Nada é guardado em disco; na memória fica só o resumo (hash) por 10 minutos.
const aceitos = new Map();
async function confere(aut) {
  if (!/^Bearer \S{20,}$/.test(aut || '')) return false;
  const h = createHash('sha256').update(aut).digest('hex');
  if (aceitos.get(h) > Date.now()) return true;
  const r = await fetch(HA + '/api/', { headers: { Authorization: aut }, signal: AbortSignal.timeout(6000) });
  await r.body?.cancel();
  if (r.ok) { aceitos.clear(); aceitos.set(h, Date.now() + 600000); }
  return r.ok;
}
let fila = Promise.resolve();
const cab = s => encodeURIComponent(String(s).slice(0, 600));
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), nome = u.pathname.slice(1);
  const erro = (c, m) => { if (!res.headersSent) { res.writeHead(c, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(m); } };
  res.setHeader('X-Navegador', '1');   // pelo endereço de fora, o Kindle sabe se quem respondeu foi este app ou o Home Assistant
  if (nome === '' && req.method === 'GET') return erro(200, 'Este app abre páginas para o Kindle. Use o ícone Navegador no Kindle.');
  let ok;
  try { ok = await confere(req.headers.authorization); } catch { return erro(503, 'O Home Assistant não respondeu.'); }
  if (!ok) return erro(401, 'Acesso negado.');
  if (nome === 'vivo') return erro(200, 'ok');
  if (req.method !== 'POST') return erro(405, 'Use POST.');
  if (nome === 'fechar') { fila = fila.then(fechar); return fila.then(() => erro(200, 'ok')); }
  if (!Object.hasOwn(ACOES, nome)) return erro(404, 'Não existe.');
  let corpo = '';
  req.setEncoding('utf8');
  req.on('data', d => { corpo += d; if (corpo.length > 4000) req.destroy(); });
  req.on('end', () => {
    // o Kindle desiste depois de 8 s sem ouvir nada: um "continue" de tempos em tempos segura a ligação
    // (em casa; de fora, pelo Home Assistant, ele não chega e o Kindle espera calado por mais tempo)
    const pulso = setInterval(() => { if (!res.headersSent && !res.destroyed) res.writeContinue(); }, 3000);
    res.on('close', () => clearInterval(pulso));
    fila = fila.then(async () => {
      if (res.destroyed) return;
      try {
        const p = await pagina(); await medida(p, u.searchParams);
        await ACOES[nome](p, u.searchParams, corpo);
        const { png, e } = await foto(p).catch(async () => { await new Promise(r => setTimeout(r, 900)); return foto(p); });
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': png.length, 'X-Url': cab(e.u), 'X-Titulo': cab(e.t), 'X-Pagina': e.n, 'X-Paginas': e.q, 'X-Foco': e.f ? 1 : 0, 'X-Leitura': modoLeitura ? 1 : 0 });
        res.end(png);
      } catch (x) {
        const m = String(x.message || x);
        if (!x.codigo) console.error(nome, m.split('\n')[0]);
        erro(x.codigo || 502, x.codigo ? m : /ERR_NAME_NOT_RESOLVED/.test(m) ? 'Não achei esse endereço.' : /timeout/i.test(m) ? 'A página demorou demais.' : /BLOCKED|TUNNEL_CONNECTION_FAILED/.test(m) ? 'Esse endereço não pode ser aberto por aqui.' : 'Não consegui abrir a página.');
      }
    });
  });
}).listen(PORTA, () => console.log('Navegador do Kindle na porta', PORTA));
// opção testar_ao_ligar: abre alguns sites e escreve no registro se deu certo, sem precisar do Kindle
async function testar() {
  await fetch(HA + '/manifest.json', { signal: AbortSignal.timeout(6000) }).then(async r => { await r.body?.cancel(); console.log('Teste: Home Assistant respondeu', r.status); }, x => console.log('Teste: Home Assistant não respondeu,', x.message));
  for (const [nome, u] of [['abrir', 'g1.globo.com'], ['rolar', ''], ['abrir', 'www.uol.com.br'], ['abrir', 'pt.wikipedia.org/wiki/Kindle'], ['leitura', ''], ['abrir', 'tempo em Porto Alegre'], ['abrir', 'http://192.168.1.1']]) {
    const t = Date.now(), q = new URLSearchParams({ u, w: 1236, h: 1430, d: 1 });
    try {
      const p = await pagina(); await medida(p, q); await ACOES[nome](p, q); const { png, e } = await foto(p);
      console.log('Teste:', nome, e.u.slice(0, 80), '|', e.t.slice(0, 60), '|', `página ${e.n} de ${e.q}, ${Math.round(png.length / 1024)} KB, ${Date.now() - t} ms`);
    } catch (x) { console.log('Teste:', nome, u, 'recusado ou falhou:', String(x.message).split('\n')[0]); }
  }
  await fechar(); console.log('Teste: fim, memória', Math.round(process.memoryUsage().rss / 1048576), 'MB');
}
if (op.testar_ao_ligar || process.env.TESTAR) fila = fila.then(testar);
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => fechar().then(() => process.exit(0)));
