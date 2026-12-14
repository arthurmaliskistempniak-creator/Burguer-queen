// Burger Queen — front-end (JS puro, sem dependências)
(() => {
  'use strict';

  const ROLES = {
    telao: { label: 'Telão', icon: '📺', desc: 'Mostra os pedidos para todo mundo.', color: 'ink' },
    cozinha: { label: 'Cozinha', icon: '👨‍🍳', desc: 'Recebe e prepara os pedidos.', color: 'red' },
    cliente: { label: 'Cliente', icon: '🛎️', desc: 'Monte seu lanche e faça o pedido.', color: 'yellow' },
  };
  const DONENESS = ['Mal passado', 'Ao ponto', 'Bem passado'];

  const app = document.getElementById('app');
  const toastEl = document.getElementById('toast');
  let menu = null;
  let cleanup = null;
  let routeId = 0;

  // ---------- Utilidades ----------
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  async function api(path, opts = {}) {
    let res;
    try {
      res = await fetch(path, {
        method: opts.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
      });
    } catch (_) {
      throw new Error('Sem conexão com o servidor.');
    }
    let data = {};
    try { data = await res.json(); } catch (_) { /* sem corpo */ }
    if (!res.ok) throw new Error(data.error || 'Algo deu errado.');
    return data;
  }

  let toastTimer;
  function toast(msg, bad) {
    toastEl.textContent = msg;
    toastEl.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.className = ''; }, 2600);
  }

  const store = {
    get(k, fallback = '') { try { return localStorage.getItem(k) || fallback; } catch (_) { return fallback; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (_) { /* ignore */ } },
  };

  const ingName = (id) => (menu.ingredients.find((i) => i.id === id) || { name: id }).name;
  const ingEmoji = (id) => (menu.ingredients.find((i) => i.id === id) || {}).emoji || '';

  function ago(ts) {
    const min = Math.floor((Date.now() - ts) / 60000);
    return min < 1 ? 'agora' : `${min} min`;
  }

  function logo(big) {
    return h('a', { class: 'logo' + (big ? ' big' : ''), href: '#/', 'aria-label': 'Burger Queen' },
      h('span', { class: 'spade' }, '♠︎'),
      h('span', { class: 'logo-text' }, 'Burger Queen'));
  }

  function header(role, code) {
    const copy = () => {
      try { navigator.clipboard.writeText(code); toast('Código copiado!'); } catch (_) { toast('Código: ' + code); }
    };
    return h('header', { class: 'topbar' },
      logo(false),
      h('div', { class: 'topbar-right' },
        h('span', { class: 'pill' }, `${ROLES[role].icon} ${ROLES[role].label}`),
        code ? h('button', { class: 'pill code', title: 'Copiar código', onclick: copy }, 'Sala ' + code) : null,
        code ? h('span', { id: 'conn', class: 'dot', title: 'Conexão' }) : null,
        h('a', { class: 'btn ghost small', href: '#/' }, 'Sair')));
  }

  // ---------- Som ----------
  let audioCtx;
  function beep() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      [880, 1175].forEach((freq, i) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        const t = audioCtx.currentTime + i * 0.18;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
        osc.start(t);
        osc.stop(t + 0.18);
      });
    } catch (_) { /* sem áudio */ }
  }

  function soundToggle() {
    let on = false;
    const btn = h('button', { class: 'btn ghost small' }, '🔇 Som desligado');
    btn.addEventListener('click', () => {
      on = !on;
      btn.textContent = on ? '🔔 Som ligado' : '🔇 Som desligado';
      if (on) beep();
    });
    return { btn, enabled: () => on };
  }

  // ---------- Conexão em tempo real ----------
  function connect(code, onState) {
    const src = new EventSource('/api/rooms/' + code + '/events');
    const dot = () => document.getElementById('conn');
    src.addEventListener('state', (e) => onState(JSON.parse(e.data)));
    src.onopen = () => { const d = dot(); if (d) d.className = 'dot on'; };
    src.onerror = () => {
      const d = dot();
      if (d) d.className = 'dot off';
      api('/api/rooms/' + code).catch((err) => {
        if (/não encontrada/i.test(err.message)) {
          src.close();
          toast('Essa sala não existe mais. Crie uma nova.', true);
        }
      });
    };
    return () => src.close();
  }

  // ---------- Roteamento ----------
  function parseHash() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    return { role: parts[0], code: parts[1] ? parts[1].toUpperCase() : null };
  }

  async function route() {
    const my = ++routeId;
    if (cleanup) { cleanup(); cleanup = null; }
    const { role, code } = parseHash();
    document.body.className = '';
    window.scrollTo(0, 0);
    if (!ROLES[role]) return renderHome();
    document.body.classList.add('role-' + role);
    if (!code) return renderGate(role);
    try {
      if (!menu) menu = await api('/api/menu');
      const state = await api('/api/rooms/' + code);
      if (my !== routeId) return;
      store.set('bq-last-code', code);
      if (role === 'telao') mountTelao(code, state);
      else if (role === 'cozinha') mountKitchen(code, state);
      else mountClient(code, state);
    } catch (err) {
      if (my === routeId) renderGate(role, err.message, code);
    }
  }

  // ---------- Home ----------
  function renderHome() {
    app.replaceChildren(
      h('main', { class: 'home' },
        h('div', { class: 'hero' },
          logo(true),
          h('p', { class: 'hero-tag' }, 'Escolha o painel para entrar')),
        h('div', { class: 'role-grid' },
          Object.entries(ROLES).map(([key, r]) =>
            h('a', { class: 'role-card c-' + r.color, href: '#/' + key },
              h('span', { class: 'role-icon' }, r.icon),
              h('strong', {}, r.label),
              h('span', {}, r.desc))))));
  }

  // ---------- Entrar / criar sala ----------
  function renderGate(role, error, prefill) {
    const r = ROLES[role];
    const input = h('input', {
      class: 'code-input', maxlength: '8', placeholder: 'CÓDIGO', autocomplete: 'off',
      autocapitalize: 'characters', spellcheck: 'false', value: prefill || store.get('bq-last-code'),
    });
    const err = h('p', { class: 'error' }, error || '');
    const goTo = (code) => {
      const target = `#/${role}/${code}`;
      if (location.hash === target) route(); else location.hash = target;
    };
    const join = () => {
      const c = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!c) { err.textContent = 'Digite o código da sala.'; return; }
      goTo(c);
    };
    const create = async () => {
      try { const { code } = await api('/api/rooms', { method: 'POST' }); goTo(code); }
      catch (e) { err.textContent = e.message; }
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
    app.replaceChildren(
      header(role, null),
      h('main', { class: 'gate' },
        h('div', { class: 'gate-card' },
          h('span', { class: 'role-icon big' }, r.icon),
          h('h1', {}, r.label),
          h('p', { class: 'muted' }, 'Entre em uma sala com o código ou crie uma nova.'),
          input, err,
          h('button', { class: 'btn primary', onclick: join }, 'Entrar na sala'),
          h('div', { class: 'or' }, 'ou'),
          h('button', { class: 'btn dark', onclick: create }, 'Criar nova sala'))));
    input.focus();
  }

  // ---------- TELÃO ----------
  function mountTelao(code, initial) {
    const sound = soundToggle();
    let known = new Map();
    const prepList = h('div', { class: 'tv-list' });
    const readyList = h('div', { class: 'tv-list' });

    app.replaceChildren(
      header('telao', code),
      h('main', { class: 'tv' },
        h('section', { class: 'tv-col' }, h('h2', {}, 'Preparando'), prepList),
        h('section', { class: 'tv-col ready' }, h('h2', {}, 'Pronto! Retire no balcão'), readyList)),
      h('div', { class: 'tv-foot' }, sound.btn));

    function draw(state, first) {
      let chime = false;
      const card = (o) => {
        const changed = !first && known.get(o.id) !== o.status;
        if (changed && o.status === 'ready') chime = true;
        return h('div', { class: 'tv-order' + (changed ? ' pop' : '') },
          h('span', { class: 'num' }, '#' + o.number),
          h('span', { class: 'who' }, o.name));
      };
      const live = state.orders.filter((o) => o.status !== 'delivered');
      const prep = live.filter((o) => o.status === 'preparing');
      const ready = live.filter((o) => o.status === 'ready').reverse();
      prepList.replaceChildren(...(prep.length ? prep.map(card) : [h('p', { class: 'tv-empty' }, 'Nenhum pedido em preparo')]));
      readyList.replaceChildren(...(ready.length ? ready.map(card) : [h('p', { class: 'tv-empty' }, 'Nenhum pedido pronto')]));
      known = new Map(state.orders.map((o) => [o.id, o.status]));
      if (chime && sound.enabled()) beep();
    }

    draw(initial, true);
    cleanup = connect(code, (s) => draw(s, false));
  }

  // ---------- COZINHA ----------
  function mountKitchen(code, initial) {
    const sound = soundToggle();
    let state = initial;
    const seen = new Set(initial.orders.map((o) => o.id));
    const newList = h('div', { class: 'k-list' });
    const readyList = h('div', { class: 'k-list' });
    const newCount = h('span', { class: 'count' }, '0');
    const readyCount = h('span', { class: 'count' }, '0');
    const stock = h('div', { class: 'stock' });

    app.replaceChildren(
      header('cozinha', code),
      h('main', { class: 'kitchen' },
        h('div', { class: 'k-main' },
          h('section', { class: 'panel' }, h('h2', {}, 'Em preparo', newCount), newList),
          h('section', { class: 'panel' }, h('h2', {}, 'Prontos', readyCount), readyList)),
        h('aside', { class: 'panel' },
          h('h2', {}, 'Estoque', sound.btn),
          stock)));

    async function setStatus(id, status) {
      try { await api(`/api/rooms/${code}/orders/${id}`, { method: 'PATCH', body: { status } }); }
      catch (e) { toast(e.message, true); }
    }
    async function setStock(item, soldOut) {
      try { await api(`/api/rooms/${code}/stock`, { method: 'POST', body: { item, soldOut } }); }
      catch (e) { toast(e.message, true); }
    }

    function orderCard(o) {
      return h('article', { class: 'k-card st-' + o.status },
        h('div', { class: 'k-head' },
          h('span', { class: 'num' }, '#' + o.number),
          h('strong', {}, o.name),
          h('span', { class: 'age', dataset: { t: o.createdAt } }, ago(o.createdAt))),
        o.burgers.map((b) =>
          h('div', { class: 'k-burger' },
            h('div', { class: 'k-title' }, '🍔 ' + b.label, h('span', { class: 'tag' }, b.doneness)),
            h('div', { class: 'chips' }, b.itemNames.map((n) => h('span', { class: 'chip' }, n))))),
        o.desserts.length ? h('div', { class: 'k-desserts' }, '🍦 ' + o.desserts.map((d) => d.name).join(', ')) : null,
        (o.docinhos || []).length ? h('div', { class: 'k-docinhos' }, o.docinhos.map((d) => {
          const meta = menu.docinhos.find((x) => x.id === d.id) || {};
          return h('div', { class: 'k-docinho' },
            h('span', { class: 'k-dname' }, `${meta.emoji || '🍬'} ${d.name}`, meta.unique ? h('span', { class: 'tag' }, 'ÚNICO') : null),
            h('span', { class: 'k-serve ' + d.serve }, d.serve === 'caneca' ? `☕ Caneca: ${d.mug}` : '🍽️ No prato'));
        })) : null,
        h('div', { class: 'k-actions' },
          o.status === 'preparing'
            ? h('button', { class: 'btn ok', onclick: () => setStatus(o.id, 'ready') }, '✔ Marcar pronto')
            : [
              h('button', { class: 'btn primary', onclick: () => setStatus(o.id, 'delivered') }, 'Entregue'),
              h('button', { class: 'btn ghost', onclick: () => setStatus(o.id, 'preparing') }, 'Voltar'),
            ]));
    }

    function stockRow(key, label) {
      const out = state.soldOut.includes(key);
      return h('button', { class: 'stock-row' + (out ? ' out' : ''), onclick: () => setStock(key, !out) },
        h('span', {}, label),
        h('span', { class: 'state' }, out ? 'Esgotado' : 'Disponível'));
    }

    function draw() {
      const prep = state.orders.filter((o) => o.status === 'preparing');
      const ready = state.orders.filter((o) => o.status === 'ready');
      newCount.textContent = prep.length;
      readyCount.textContent = ready.length;
      newList.replaceChildren(...(prep.length ? prep.map(orderCard) : [h('p', { class: 'k-empty' }, 'Sem pedidos por enquanto.')]));
      readyList.replaceChildren(...(ready.length ? ready.map(orderCard) : [h('p', { class: 'k-empty' }, 'Nada pronto ainda.')]));
      stock.replaceChildren(
        h('h3', {}, 'Ingredientes'),
        ...menu.ingredients.map((i) => stockRow(i.id, `${i.emoji} ${i.name}`)),
        h('h3', {}, 'Picolés'),
        ...menu.desserts.map((d) => stockRow('d:' + d.id, `${d.emoji} ${d.name}`)),
        h('h3', {}, 'Docinhos'),
        ...menu.docinhos.map((d) => stockRow('c:' + d.id, `${d.emoji} ${d.name}${d.unique ? ' (único)' : ''}`)));
    }

    draw();
    const timer = setInterval(() => {
      document.querySelectorAll('.age[data-t]').forEach((el) => { el.textContent = ago(Number(el.dataset.t)); });
    }, 30000);
    const disconnect = connect(code, (s) => {
      const fresh = s.orders.some((o) => !seen.has(o.id));
      s.orders.forEach((o) => seen.add(o.id));
      state = s;
      draw();
      if (fresh && sound.enabled()) beep();
    });
    cleanup = () => { clearInterval(timer); disconnect(); };
  }

  // ---------- CLIENTE ----------
  function mountClient(code, initial) {
    let state = initial;
    let tab = 'combos';
    const cart = { burgers: [], desserts: [], docinhos: [] };
    const docState = {}; // escolha atual de cada docinho: { serve: 'prato' | 'caneca', mug: '' }
    let lastStock = JSON.stringify(initial.soldOut);
    const custom = { items: new Set(['pao', 'hamburguer']), doneness: 'Ao ponto' };
    const ordersKey = 'bq-orders-' + code;
    const myIds = () => { try { return JSON.parse(sessionStorage.getItem(ordersKey) || '[]'); } catch (_) { return []; } };
    const saveIds = (ids) => { try { sessionStorage.setItem(ordersKey, JSON.stringify(ids)); } catch (_) { /* ignore */ } };
    const isOut = (key) => state.soldOut.includes(key);

    const nameInput = h('input', {
      class: 'text-input', maxlength: '24', placeholder: 'Seu nome (aparece no telão)',
      value: store.get('bq-name'), autocomplete: 'given-name',
    });
    nameInput.addEventListener('input', () => { store.set('bq-name', nameInput.value); renderCart(); });

    const mineBox = h('section', { class: 'mine' });
    const tabsBox = h('div', { class: 'tabs' });
    const menuBox = h('section', {});
    const cartBox = h('aside', { class: 'panel cart', id: 'cart' });
    const cartbar = h('div', { class: 'cartbar' });

    app.replaceChildren(
      header('cliente', code),
      h('main', { class: 'client' },
        h('div', { class: 'stack' },
          h('section', { class: 'panel' }, h('label', { class: 'label' }, 'Seu nome'), nameInput),
          mineBox, tabsBox, menuBox),
        cartBox),
      cartbar);

    // --- Meus pedidos ---
    function renderMine() {
      // pedido entregue some da tela do cliente
      const mine = myIds().map((id) => state.orders.find((o) => o.id === id))
        .filter((o) => o && o.status !== 'delivered').slice(-3).reverse();
      mineBox.replaceChildren(...mine.map((o) => {
        const label = { preparing: 'Preparando…', ready: 'Pronto! Retire no balcão 🎉', delivered: 'Entregue' }[o.status];
        const badge = { preparing: 'Em preparo', ready: 'Pronto', delivered: 'Entregue' }[o.status];
        return h('div', { class: 'mine-card ' + o.status },
          h('span', { class: 'big-num' }, '#' + o.number),
          h('div', { class: 'info' }, h('strong', {}, o.name), h('span', {}, label)),
          h('span', { class: 'badge' }, badge));
      }));
    }

    // --- Abas ---
    function renderTabs() {
      const tabs = [['combos', '🍔 Prontos'], ['custom', '🛠️ Monte o seu'], ['sweets', '🍦 Sobremesas']];
      tabsBox.replaceChildren(...tabs.map(([key, label]) =>
        h('button', { class: 'tab' + (tab === key ? ' active' : ''), onclick: () => { tab = key; renderTabs(); renderMenu(); } }, label)));
    }

    // --- Cardápio ---
    function renderMenu() {
      if (tab === 'combos') return renderCombos();
      if (tab === 'custom') return renderCustom();
      return renderSweets();
    }

    function addBurger(label, items, doneness) {
      cart.burgers.push({ label, items: [...items], doneness });
      renderCart();
      toast(`${label} adicionado ao pedido`);
    }

    function renderCombos() {
      menuBox.replaceChildren(h('div', { class: 'grid' }, menu.combos.map((c) => {
        const missing = c.items.find((id) => isOut(id));
        return h('article', { class: 'item-card' + (missing ? ' out' : '') },
          h('span', { class: 'emoji' }, '🍔'),
          h('h3', {}, c.name),
          h('p', { class: 'muted' }, c.desc),
          h('div', { class: 'chips' }, c.items.map((id) => h('span', { class: 'chip' }, ingName(id)))),
          h('div', { class: 'row' },
            h('span', { class: 'tag' }, c.doneness),
            h('button', {
              class: 'btn primary small', disabled: !!missing,
              onclick: () => addBurger(c.name, c.items, c.doneness),
            }, missing ? `Sem ${ingName(missing)}` : 'Adicionar')));
      })));
    }

    function renderCustom() {
      // remove do lanche o que esgotou
      for (const id of [...custom.items]) {
        const ing = menu.ingredients.find((i) => i.id === id);
        if (isOut(id) && !(ing && ing.required)) custom.items.delete(id);
      }
      const blocked = menu.ingredients.find((i) => i.required && isOut(i.id));
      menuBox.replaceChildren(h('div', { class: 'builder' },
        h('div', {}, h('span', { class: 'label' }, 'Ingredientes'),
          h('div', { class: 'tiles' }, menu.ingredients.map((i) => {
            const out = isOut(i.id);
            const on = custom.items.has(i.id);
            return h('button', {
              class: 'tile' + (on ? ' on' : '') + (out ? ' out' : ''),
              disabled: out || i.required,
              onclick: () => { if (on) custom.items.delete(i.id); else custom.items.add(i.id); renderCustom(); },
            },
              h('span', { class: 'emoji' }, i.emoji),
              i.name,
              h('small', {}, out ? 'Esgotado' : i.required ? 'Obrigatório' : on ? 'Incluído' : 'Toque p/ incluir'));
          }))),
        h('div', {}, h('span', { class: 'label' }, 'Ponto do hambúrguer'),
          h('div', { class: 'seg' }, DONENESS.map((d) =>
            h('button', { class: custom.doneness === d ? 'on' : '', onclick: () => { custom.doneness = d; renderCustom(); } }, d)))),
        h('button', {
          class: 'btn primary', disabled: !!blocked,
          onclick: () => addBurger('Personalizado', custom.items, custom.doneness),
        }, blocked ? `Sem ${blocked.name}` : 'Adicionar ao pedido')));
    }

    function renderSweets() {
      const picoles = menu.desserts.map((d) => {
        const out = isOut('d:' + d.id);
        return h('article', { class: 'item-card' + (out ? ' out' : '') },
          h('span', { class: 'emoji' }, d.emoji),
          h('h3', {}, d.name),
          h('div', { class: 'row' },
            out ? h('span', { class: 'tag' }, 'Esgotado') : h('span', {}),
            h('button', {
              class: 'btn primary small', disabled: out,
              onclick: () => { cart.desserts.push(d.id); renderCart(); toast(`${d.name} adicionado`); },
            }, 'Adicionar')));
      });

      const docinhos = menu.docinhos.map((d) => {
        const out = isOut('c:' + d.id);
        const st = docState[d.id] || (docState[d.id] = { serve: 'prato', mug: '' });
        const inCart = !!d.unique && cart.docinhos.some((x) => x.id === d.id);
        const mugInput = st.serve === 'caneca' ? h('input', {
          class: 'text-input mug-input', maxlength: '40', placeholder: '✏️ Qual caneca você quer?', value: st.mug,
          oninput: (e) => { st.mug = e.target.value; },
        }) : null;
        const add = () => {
          if (st.serve === 'caneca' && !st.mug.trim()) { toast('Escreva qual caneca você quer.', true); if (mugInput) mugInput.focus(); return; }
          cart.docinhos.push({ id: d.id, serve: st.serve, mug: st.serve === 'caneca' ? st.mug.trim() : '' });
          renderCart();
          renderSweets();
          toast(`${d.name} adicionado`);
        };
        return h('article', { class: 'item-card' + (out ? ' out' : '') + (d.unique ? ' unique' : '') },
          h('span', { class: 'emoji' }, d.emoji),
          h('h3', {}, d.name),
          d.unique ? h('span', { class: 'tag' }, '⭐ ITEM ÚNICO: só tem 1!') : null,
          h('div', { class: 'seg' },
            h('button', { class: st.serve === 'prato' ? 'on' : '', onclick: () => { st.serve = 'prato'; renderSweets(); } }, '🍽️ Prato'),
            h('button', { class: st.serve === 'caneca' ? 'on' : '', onclick: () => { st.serve = 'caneca'; renderSweets(); } }, '☕ Caneca')),
          mugInput,
          h('div', { class: 'row' },
            out ? h('span', { class: 'tag' }, d.unique ? 'Já levaram!' : 'Esgotado') : h('span', {}),
            h('button', { class: 'btn primary small', disabled: out || inCart, onclick: add }, inCart ? 'No pedido' : 'Adicionar')));
      });

      menuBox.replaceChildren(
        h('h3', { class: 'section-title' }, '🍦 Picolés'),
        h('div', { class: 'grid' }, picoles),
        h('h3', { class: 'section-title' }, '🍬 Docinhos'),
        h('p', { class: 'muted' }, 'Escolha se vai no prato ou na caneca (e escreva qual caneca você quer).'),
        h('div', { class: 'grid' }, docinhos));
    }

    // --- Carrinho ---
    function cartProblems() {
      let bad = false;
      cart.burgers.forEach((b) => { b.missing = b.items.find((id) => isOut(id)) || null; if (b.missing) bad = true; });
      if (cart.desserts.some((id) => isOut('d:' + id))) bad = true;
      cart.docinhos.forEach((x) => { x.out = isOut('c:' + x.id); if (x.out) bad = true; });
      return bad;
    }

    async function send() {
      const name = nameInput.value.trim();
      if (!name) { toast('Digite seu nome primeiro.', true); nameInput.focus(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      try {
        const { order } = await api(`/api/rooms/${code}/orders`, {
          method: 'POST',
          body: {
            name,
            burgers: cart.burgers.map((b) => ({ label: b.label, items: b.items, doneness: b.doneness })),
            desserts: cart.desserts,
            docinhos: cart.docinhos.map((x) => ({ id: x.id, serve: x.serve, mug: x.mug })),
          },
        });
        saveIds([...myIds(), order.id]);
        cart.burgers = [];
        cart.desserts = [];
        cart.docinhos = [];
        if (tab === 'sweets') renderSweets();
        custom.items = new Set(['pao', 'hamburguer']);
        renderCart();
        renderMine();
        toast(`Pedido #${order.number} enviado, ${order.name}!`);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (e) { toast(e.message, true); }
    }

    function renderCart() {
      const bad = cartProblems();
      const total = cart.burgers.length + cart.desserts.length + cart.docinhos.length;
      const canSend = total > 0 && !bad && nameInput.value.trim().length > 0;

      const rows = [
        ...cart.burgers.map((b, idx) => h('div', { class: 'cart-item' },
          h('div', { class: 'top' }, h('span', {}, '🍔 ' + b.label), h('button', { class: 'x', title: 'Remover', onclick: () => { cart.burgers.splice(idx, 1); renderCart(); } }, '✕')),
          h('div', { class: 'muted' }, b.items.map((id) => ingName(id)).join(', ')),
          h('select', { onchange: (e) => { b.doneness = e.target.value; } },
            DONENESS.map((d) => h('option', { value: d, selected: d === b.doneness }, d))),
          b.missing ? h('span', { class: 'warn' }, `⚠ ${ingName(b.missing)} esgotou — remova este lanche`) : null)),
        ...cart.desserts.map((id, idx) => {
          const d = menu.desserts.find((x) => x.id === id);
          const out = isOut('d:' + id);
          return h('div', { class: 'cart-item' },
            h('div', { class: 'top' }, h('span', {}, `${d.emoji} ${d.name}`), h('button', { class: 'x', title: 'Remover', onclick: () => { cart.desserts.splice(idx, 1); renderCart(); } }, '✕')),
            out ? h('span', { class: 'warn' }, '⚠ Esgotado — remova este item') : null);
        }),
        ...cart.docinhos.map((x, idx) => {
          const d = menu.docinhos.find((m) => m.id === x.id);
          return h('div', { class: 'cart-item' },
            h('div', { class: 'top' }, h('span', {}, `${d.emoji} ${d.name}`),
              h('button', { class: 'x', title: 'Remover', onclick: () => { cart.docinhos.splice(idx, 1); renderCart(); if (tab === 'sweets') renderSweets(); } }, '✕')),
            h('div', { class: 'muted' }, x.serve === 'caneca' ? `☕ Na caneca: ${x.mug}` : '🍽️ No prato'),
            x.out ? h('span', { class: 'warn' }, '⚠ Esgotou — remova este item') : null);
        }),
      ];

      const parts = [
        h('h2', {}, 'Seu pedido', h('span', { class: 'count' }, String(total))),
        rows.length ? h('div', { class: 'cart-list' }, rows) : h('p', { class: 'muted cart-list' }, 'Adicione lanches e sobremesas para começar.'),
        h('button', { class: 'btn primary block', disabled: !canSend, onclick: send }, 'Fazer pedido'),
        !nameInput.value.trim() && total > 0 ? h('p', { class: 'error' }, 'Digite seu nome lá em cima.') : null,
      ].filter(Boolean);
      cartBox.replaceChildren(...parts);

      cartbar.replaceChildren(
        h('strong', {}, `🛒 ${total} ${total === 1 ? 'item' : 'itens'}`),
        h('button', { class: 'btn primary small', onclick: () => cartBox.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, 'Ver pedido'));
    }

    renderMine();
    renderTabs();
    renderMenu();
    renderCart();

    cleanup = connect(code, (s) => {
      state = s;
      renderMine();
      // só redesenha o cardápio se o estoque mudou (assim não perde o que a pessoa está digitando)
      const stock = JSON.stringify(s.soldOut);
      if (stock !== lastStock) { lastStock = stock; renderMenu(); }
      renderCart();
    });
  }

  window.addEventListener('hashchange', route);
  route();
})();
