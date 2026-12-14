// Burger Queen — servidor sem dependências (só módulos nativos do Node: http, fs, path)
// Start: node server.js
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;

// Arquivos do site (lista fechada, igual ao jogo)
const FILES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/style.css': 'style.css',
  '/app.js': 'app.js',
  '/favicon.svg': 'favicon.svg',
};
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

// ---------- Cardápio ----------
const INGREDIENTS = [
  { id: 'pao', name: 'Pão', emoji: '🍞', required: true },
  { id: 'salada', name: 'Salada', emoji: '🥬' },
  { id: 'ovo', name: 'Ovo', emoji: '🍳' },
  { id: 'bacon', name: 'Bacon', emoji: '🥓' },
  { id: 'hamburguer', name: 'Hambúrguer', emoji: '🍔', required: true, options: ['Mal passado', 'Ao ponto', 'Bem passado'] },
  { id: 'batata-palha', name: 'Batata palha', emoji: '🥔' },
  { id: 'calabresa', name: 'Calabresa', emoji: '🌭' },
  { id: 'maionese', name: 'Maionese', emoji: '🥚' },
  { id: 'ketchup', name: 'Ketchup', emoji: '🍅' },
  { id: 'mostarda', name: 'Mostarda', emoji: '🟡' },
  { id: 'picles', name: 'Picles', emoji: '🥒' },
];

// Lanches prontos (os ids devem existir em INGREDIENTS)
const COMBOS = [
  { id: 'classico', name: 'Clássico', desc: 'O básico bem feito.', items: ['pao', 'hamburguer', 'salada', 'ketchup', 'maionese'], doneness: 'Ao ponto' },
  { id: 'rainha', name: 'Rainha', desc: 'Bacon, ovo e muito sabor.', items: ['pao', 'hamburguer', 'bacon', 'ovo', 'salada', 'maionese'], doneness: 'Ao ponto' },
  { id: 'caipira', name: 'Caipira', desc: 'Calabresa e batata palha.', items: ['pao', 'hamburguer', 'calabresa', 'batata-palha', 'ketchup', 'mostarda'], doneness: 'Bem passado' },
  { id: 'picante', name: 'Picles & Mostarda', desc: 'Para quem gosta de azedinho.', items: ['pao', 'hamburguer', 'picles', 'mostarda', 'salada'], doneness: 'Mal passado' },
  { id: 'bacon-duplo', name: 'Bacon Lover', desc: 'Bacon, maionese e ketchup.', items: ['pao', 'hamburguer', 'bacon', 'maionese', 'ketchup'], doneness: 'Ao ponto' },
];

const DESSERTS = [
  { id: 'magali', name: 'Picolé Magali', emoji: '🍉' },
  { id: 'mini-saia', name: 'Picolé Mini Saia', emoji: '🍧' },
  { id: 'morango', name: 'Picolé Morango', emoji: '🍓' },
  { id: 'doce-de-leite', name: 'Picolé Doce de leite', emoji: '🍮' },
];

// Docinhos: servidos no prato ou na caneca. "unique" = item único (só existe 1;
// depois que alguém pede, fica esgotado até a cozinha liberar de novo).
const DOCINHOS = [
  { id: 'bola-de-neve', name: 'Bola de neve', emoji: '❄️' },
  { id: 'casadinho', name: 'Casadinho', emoji: '🍪' },
  { id: 'ovo-dino-mordido', name: 'Ovo de dinossauro mordido', emoji: '🦖', unique: true },
  { id: 'ovo-dino', name: 'Ovo de dinossauro', emoji: '🥚' },
  { id: 'sakura', name: 'Sakura', emoji: '🌸' },
  { id: 'teia-miranha', name: 'Teia do Miranha', emoji: '🕸️' },
  { id: 'coracao-goiabinha', name: 'Coração de goiabinha', emoji: '💗' },
  { id: 'brigadeiro', name: 'Brigadeiro', emoji: '🍫' },
];

// ---------- Estado em memória ----------
// rooms[code] = { code, orders: [], soldOut: Set, counter, clients: Set(res), lastActivity }
const rooms = new Map();
const ROOM_TTL_MS = 1000 * 60 * 60 * 12; // salas inativas por 12h são apagadas

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  for (let tries = 0; tries < 50; tries++) {
    let c = '';
    for (let i = 0; i < 4; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}

function cleanCode(c) {
  return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function cleanText(s, max) {
  return String(s || '').replace(/[<>]/g, '').trim().slice(0, max);
}

function publicState(room) {
  return {
    code: room.code,
    orders: room.orders,
    soldOut: [...room.soldOut],
  };
}

function broadcast(room) {
  room.lastActivity = Date.now();
  const data = `event: state\ndata: ${JSON.stringify(publicState(room))}\n\n`;
  for (const res of room.clients) {
    try { res.write(data); } catch (_) { /* conexão caiu */ }
  }
}

// ---------- Helpers HTTP ----------
function sendJSON(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 20000) { reject(new Error('too large')); req.destroy(); }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  const name = FILES[pathname];
  if (!name) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('404 - Não encontrado');
  }
  fs.readFile(path.join(__dirname, name), (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Erro ao ler o arquivo');
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(name)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

// ---------- Validação de pedido ----------
function buildOrder(room, body) {
  const name = cleanText(body.name, 24);
  if (!name) return { error: 'Digite seu nome.' };

  const burgers = [];
  const rawBurgers = Array.isArray(body.burgers) ? body.burgers.slice(0, 10) : [];
  for (const b of rawBurgers) {
    const label = cleanText(b.label, 40) || 'Personalizado';
    const items = (Array.isArray(b.items) ? b.items : []).filter((id) => INGREDIENTS.some((i) => i.id === id));
    const unique = [...new Set(items)];
    if (!unique.includes('pao') || !unique.includes('hamburguer')) {
      return { error: `O lanche "${label}" precisa de pão e hambúrguer.` };
    }
    const bad = unique.find((id) => room.soldOut.has(id));
    if (bad) {
      const ing = INGREDIENTS.find((i) => i.id === bad);
      return { error: `${ing.name} está esgotado.` };
    }
    const doneness = ['Mal passado', 'Ao ponto', 'Bem passado'].includes(b.doneness) ? b.doneness : 'Ao ponto';
    burgers.push({
      label,
      doneness,
      items: unique,
      itemNames: unique.map((id) => INGREDIENTS.find((i) => i.id === id).name),
    });
  }

  const desserts = [];
  const rawDesserts = Array.isArray(body.desserts) ? body.desserts.slice(0, 10) : [];
  for (const id of rawDesserts) {
    const d = DESSERTS.find((x) => x.id === id);
    if (!d) continue;
    if (room.soldOut.has('d:' + d.id)) return { error: `${d.name} está esgotado.` };
    desserts.push({ id: d.id, name: d.name });
  }

  const docinhos = [];
  const rawDocinhos = Array.isArray(body.docinhos) ? body.docinhos.slice(0, 10) : [];
  const uniqueTaken = [];
  for (const raw of rawDocinhos) {
    const d = DOCINHOS.find((x) => x.id === (raw && raw.id));
    if (!d) continue;
    if (room.soldOut.has('c:' + d.id)) return { error: `${d.name} está esgotado.` };
    if (d.unique) {
      if (uniqueTaken.includes(d.id)) return { error: `${d.name} é item único: só dá pra pedir 1.` };
      uniqueTaken.push(d.id);
    }
    const serve = raw.serve === 'caneca' ? 'caneca' : 'prato';
    const mug = serve === 'caneca' ? cleanText(raw.mug, 40) : '';
    if (serve === 'caneca' && !mug) return { error: `Escreva qual caneca você quer para: ${d.name}.` };
    docinhos.push({ id: d.id, name: d.name, serve, mug });
  }

  if (!burgers.length && !desserts.length && !docinhos.length) return { error: 'Seu pedido está vazio.' };

  // item único: some do cardápio assim que o pedido é aceito
  uniqueTaken.forEach((id) => room.soldOut.add('c:' + id));

  room.counter += 1;
  return {
    order: {
      id: room.counter,
      number: room.counter,
      name,
      burgers,
      desserts,
      docinhos,
      status: 'preparing', // preparing -> ready -> delivered
      createdAt: Date.now(),
    },
  };
}

// ---------- Rotas ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  try {
    // Saúde (útil pro Render)
    if (pathname === '/health') return sendJSON(res, 200, { ok: true });

    // Cardápio
    if (pathname === '/api/menu' && req.method === 'GET') {
      return sendJSON(res, 200, { ingredients: INGREDIENTS, combos: COMBOS, desserts: DESSERTS, docinhos: DOCINHOS });
    }

    // Criar sala
    if (pathname === '/api/rooms' && req.method === 'POST') {
      const code = newCode();
      if (!code) return sendJSON(res, 503, { error: 'Sem códigos livres agora.' });
      rooms.set(code, { code, orders: [], soldOut: new Set(), counter: 0, clients: new Set(), lastActivity: Date.now() });
      return sendJSON(res, 201, { code });
    }

    // Verificar sala
    let m = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]+)$/);
    if (m && req.method === 'GET') {
      const room = rooms.get(cleanCode(m[1]));
      if (!room) return sendJSON(res, 404, { error: 'Sala não encontrada.' });
      return sendJSON(res, 200, publicState(room));
    }

    // Stream em tempo real (SSE)
    m = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]+)\/events$/);
    if (m && req.method === 'GET') {
      const room = rooms.get(cleanCode(m[1]));
      if (!room) return sendJSON(res, 404, { error: 'Sala não encontrada.' });
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`retry: 2000\nevent: state\ndata: ${JSON.stringify(publicState(room))}\n\n`);
      room.clients.add(res);
      room.lastActivity = Date.now();
      req.on('close', () => room.clients.delete(res));
      return;
    }

    // Criar pedido
    m = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]+)\/orders$/);
    if (m && req.method === 'POST') {
      const room = rooms.get(cleanCode(m[1]));
      if (!room) return sendJSON(res, 404, { error: 'Sala não encontrada.' });
      const body = await readBody(req);
      const r = buildOrder(room, body);
      if (r.error) return sendJSON(res, 400, { error: r.error });
      room.orders.push(r.order);
      if (room.orders.length > 200) room.orders.splice(0, room.orders.length - 200);
      broadcast(room);
      return sendJSON(res, 201, { order: r.order });
    }

    // Atualizar status do pedido
    m = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]+)\/orders\/(\d+)$/);
    if (m && req.method === 'PATCH') {
      const room = rooms.get(cleanCode(m[1]));
      if (!room) return sendJSON(res, 404, { error: 'Sala não encontrada.' });
      const order = room.orders.find((o) => o.id === Number(m[2]));
      if (!order) return sendJSON(res, 404, { error: 'Pedido não encontrado.' });
      const body = await readBody(req);
      if (!['preparing', 'ready', 'delivered'].includes(body.status)) return sendJSON(res, 400, { error: 'Status inválido.' });
      order.status = body.status;
      broadcast(room);
      return sendJSON(res, 200, { order });
    }

    // Esgotar / liberar item
    m = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]+)\/stock$/);
    if (m && req.method === 'POST') {
      const room = rooms.get(cleanCode(m[1]));
      if (!room) return sendJSON(res, 404, { error: 'Sala não encontrada.' });
      const body = await readBody(req);
      const key = String(body.item || '');
      const valid = INGREDIENTS.some((i) => i.id === key)
        || DESSERTS.some((d) => 'd:' + d.id === key)
        || DOCINHOS.some((d) => 'c:' + d.id === key);
      if (!valid) return sendJSON(res, 400, { error: 'Item inválido.' });
      if (body.soldOut) room.soldOut.add(key); else room.soldOut.delete(key);
      broadcast(room);
      return sendJSON(res, 200, publicState(room));
    }

    if (pathname.startsWith('/api/')) return sendJSON(res, 404, { error: 'Rota não encontrada.' });

    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return serveStatic(req, res, pathname);
  } catch (err) {
    sendJSON(res, 400, { error: 'Requisição inválida.' });
  }
});

// Mantém o SSE vivo (proxies fecham conexões ociosas) e limpa salas velhas
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    for (const res of room.clients) { try { res.write(': ping\n\n'); } catch (_) { /* ignore */ } }
    if (room.clients.size === 0 && now - room.lastActivity > ROOM_TTL_MS) rooms.delete(code);
  }
}, 25000);

server.listen(PORT, () => console.log('Burger Queen rodando na porta ' + PORT));
