const $ = s => document.querySelector(s);
const KEY = 'compras.v1', PKEY = 'compras.produtos.v1', CKEY = 'compras.categorias.v1';
const loadLocal = () => JSON.parse(localStorage.getItem(KEY) || '{"groups":[]}');
const loadLocalProd = () => JSON.parse(localStorage.getItem(PKEY) || 'null') || [...DEFAULT_PRODUCTS];
let data = loadLocal();
let products = loadLocalProd();
const loadLocalCats = () => JSON.parse(localStorage.getItem(CKEY) || '{}');
let cats = loadLocalCats(); // categoria escolhida pelo usuário, por produto (nome normalizado)
let current = null;
let cloud = null; // definido por firebase.js quando o usuário está num grupo
let homeTitle = '🛒 Minhas Listas';

const save = () => cloud ? cloud.save(data) : localStorage.setItem(KEY, JSON.stringify(data));
const saveProd = () => cloud ? cloud.saveProd(products) : localStorage.setItem(PKEY, JSON.stringify(products));
const saveCats = () => cloud ? cloud.saveCats(cats) : localStorage.setItem(CKEY, JSON.stringify(cats));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const grp = () => data.groups.find(g => g.id === current);
const catOf = name => cats[norm(name)] || guessCat(name);
// último preço pago por produto (vem de compras.js); chave sem pontuação para o Firestore
const pkey = s => norm(s || '').replace(/[^a-z0-9]+/g, ' ').trim();
let prices = {};
const priceOf = name => prices[pkey(name)];
const priceTxt = p => 'R$ ' + (+p.preco).toFixed(2).replace('.', ',') + (/kg/i.test(p.unidade) ? '/kg' : '');
const priceTitle = p => `${priceTxt(p)} em ${p.mercado}, ${p.data.slice(8, 10)}/${p.data.slice(5, 7)}`;

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.append(t); setTimeout(() => t.remove(), 1800);
}

function learn(name) {
  if (products.some(p => norm(p) === norm(name))) return false;
  products.push(cap(name)); saveProd(); return true;
}

/* ---------- Listas ---------- */
function renderGroups() {
  const ul = $('#groups'); ul.innerHTML = '';
  data.groups.forEach(g => {
    const pend = g.items.filter(i => !i.done).length;
    const li = document.createElement('li');
    li.innerHTML = `<span class="name">${esc(g.name)}</span><span class="badge">${pend}/${g.items.length}</span>
      <button class="edit" title="Renomear">✏️</button><button class="del" title="Excluir">🗑️</button>`;
    li.onclick = e => {
      if (e.target.closest('.del')) {
        if (confirm(`Excluir a lista "${g.name}"?`)) { data.groups = data.groups.filter(x => x !== g); save(); renderGroups(); }
      } else if (e.target.closest('.edit')) {
        const n = prompt('Novo nome:', g.name); if (n && n.trim()) { g.name = n.trim(); save(); renderGroups(); }
      } else openGroup(g.id);
    };
    ul.append(li);
  });
  $('#noGroups').classList.toggle('hidden', data.groups.length > 0);
}

$('#groupForm').onsubmit = e => {
  e.preventDefault();
  const name = $('#groupName').value.trim(); if (!name) return;
  data.groups.push({ id: uid(), name, items: [] }); save();
  $('#groupName').value = ''; renderGroups();
};

function openGroup(id) {
  current = id; location.hash = id;
  $('#groupsView').classList.add('hidden'); $('#itemsView').classList.remove('hidden');
  $('#back').classList.remove('hidden'); $('#title').textContent = grp().name;
  renderItems();
}
function home() {
  current = null; history.replaceState(null, '', location.pathname);
  $('#itemsView').classList.add('hidden'); $('#groupsView').classList.remove('hidden');
  $('#back').classList.add('hidden'); $('#title').textContent = homeTitle;
  renderGroups();
}
$('#back').onclick = home;
window.onhashchange = () => { const id = location.hash.slice(1); if (!id && current) home(); };

/* ---------- Itens ---------- */
let dragging = false;
function renderItems() {
  if (dragging) return; // não redesenha no meio de um arraste
  const g = grp(), ul = $('#items'); ul.innerHTML = '';
  const pend = g.items.filter(i => !i.done), done = g.items.filter(i => i.done);
  const sections = CATS.map(c => [c, pend.filter(i => catOf(i.name) === c)]).filter(x => x[1].length);
  sections.forEach(([c, list]) => {
    const h = document.createElement('li'); h.className = 'cat'; h.textContent = c; ul.append(h);
    list.forEach(it => ul.append(itemLi(g, it, c)));
  });
  if (done.length) {
    const show = localStorage.getItem('showDone') !== '0';
    const h = document.createElement('li'); h.className = 'cat toggle';
    h.textContent = `${show ? '▾' : '▸'} ✅ Comprados (${done.length}) · ${show ? 'ocultar' : 'mostrar'}`;
    h.onclick = () => { localStorage.setItem('showDone', show ? '0' : '1'); renderItems(); };
    ul.append(h);
    if (show) CATS.map(c => [c, done.filter(i => catOf(i.name) === c)]).filter(x => x[1].length).forEach(([c, list]) => {
      const s = document.createElement('li'); s.className = 'cat sub'; s.textContent = c; ul.append(s);
      list.forEach(it => ul.append(itemLi(g, it, c)));
    });
  }
  $('#progress').textContent = g.items.length ? `${done.length} de ${g.items.length} comprados` : '';
  $('#noItems').classList.toggle('hidden', g.items.length > 0);
}
function itemLi(g, it, cat) {
  const li = document.createElement('li'); li.dataset.id = it.id; li.dataset.cat = it.done ? '' : cat;
  if (it.done) li.className = 'done';
  li.innerHTML = `${it.done ? '' : '<span class="grip" title="Arraste para reordenar">⠿</span>'}<input type="checkbox" ${it.done ? 'checked' : ''}><span class="name">${esc(it.name)}</span>
    ${priceOf(it.name) ? `<small class="price" title="${esc(priceTitle(priceOf(it.name)))}">${priceTxt(priceOf(it.name))}</small>` : ''}<span class="q" title="Editar quantidade">${esc(it.qty || '')}</span><button class="del" title="Remover">✕</button>`;
  li.querySelector('input').onchange = () => { it.done = !it.done; save(); renderItems(); };
  li.querySelector('.name').onclick = () => { it.done = !it.done; save(); renderItems(); };
  li.querySelector('.q').onclick = () => { const q = prompt(`Quantidade de ${it.name}:`, it.qty || ''); if (q !== null) { it.qty = q.trim(); save(); renderItems(); } };
  const pr = li.querySelector('.price'); if (pr) pr.onclick = () => window.app.priceTap?.(it.name);
  li.querySelector('.del').onclick = () => { g.items = g.items.filter(x => x !== it); save(); renderItems(); };
  const grip = li.querySelector('.grip'); if (grip) grip.onpointerdown = e => drag(e, li);
  return li;
}

/* Arrastar para reordenar (dentro da mesma categoria; funciona com toque) */
function drag(e, li) {
  e.preventDefault(); dragging = true;
  const ul = $('#items'), cat = li.dataset.cat;
  const same = () => [...ul.children].filter(x => x.dataset.cat === cat);
  li.classList.add('dragging');
  const move = ev => {
    const y = ev.clientY, sibs = same().filter(x => x !== li);
    const before = sibs.find(s => { const r = s.getBoundingClientRect(); return y < r.top + r.height / 2; });
    if (before) { if (li.nextElementSibling !== before) ul.insertBefore(li, before); }
    else if (sibs.length) sibs[sibs.length - 1].after(li);
    if (y < 80) scrollBy(0, -10); else if (y > innerHeight - 80) scrollBy(0, 10);
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    li.classList.remove('dragging'); dragging = false;
    const g = grp(), ids = same().map(x => x.dataset.id);
    const pos = g.items.map((it, i) => ids.includes(it.id) ? i : -1).filter(i => i >= 0);
    const moved = ids.map(id => g.items.find(it => it.id === id));
    pos.forEach((p, k) => { g.items[p] = moved[k]; });
    save(); renderItems();
  };
  // ouvintes na janela: mover o <li> no DOM cancela a captura do ponteiro
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}

function addItem(name, qty = '') {
  name = cap(name.trim()); if (!name) return;
  const g = grp(), ex = g.items.find(i => norm(i.name) === norm(name));
  if (ex) { ex.qty = qty || ex.qty; ex.done = false; }
  else g.items.push({ id: uid(), name, qty, done: false });
  return learn(name) ? name : null; // devolve o nome se for produto novo
}

/* Produto novo: sugere escolher a categoria (opcional; se ignorar, fica a adivinhada) */
let catTimer;
function askCat(name) {
  const box = $('#catPick'), now = catOf(name); clearTimeout(catTimer);
  box.innerHTML = `<span class="muted">Produto novo! Categoria de <b>${esc(name)}</b>:</span>` +
    CATS.map(c => `<button type="button" class="${c === now ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('') +
    `<button type="button" class="x" title="Fechar">✕</button>`;
  box.classList.remove('hidden');
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c) { cats[norm(name)] = b.dataset.c; saveCats(); renderItems(); }
    box.classList.add('hidden');
  };
  catTimer = setTimeout(() => box.classList.add('hidden'), 15000);
}

$('#itemForm').onsubmit = e => {
  e.preventDefault();
  const novo = addItem($('#itemName').value, $('#itemQty').value.trim()); save();
  $('#itemName').value = ''; $('#itemQty').value = ''; hideSuggest();
  if (novo) askCat(novo); else $('#catPick').classList.add('hidden');
  renderItems(); $('#itemName').focus();
};

$('#clearDone').onclick = () => {
  const g = grp(); if (!g.items.some(i => i.done)) return toast('Nada marcado como comprado');
  if (confirm('Remover os itens já comprados?')) { g.items = g.items.filter(i => !i.done); save(); renderItems(); }
};

$('#shareBtn').onclick = async () => {
  const g = grp();
  const txt = `*${g.name}*\n` + g.items.filter(i => !i.done).map(i => `- ${i.name}${i.qty ? ' (' + i.qty + ')' : ''}`).join('\n');
  try {
    if (navigator.share) await navigator.share({ text: txt });
    else { await navigator.clipboard.writeText(txt); toast('Lista copiada!'); }
  } catch {}
};

/* ---------- Autocompletar ---------- */
let sel = -1;
function hideSuggest() { $('#suggest').classList.add('hidden'); sel = -1; }
$('#itemName').oninput = () => {
  const q = norm($('#itemName').value), ul = $('#suggest');
  if (!q) return hideSuggest();
  const list = products.filter(p => norm(p).includes(q))
    .sort((a, b) => norm(b).startsWith(q) - norm(a).startsWith(q) || a.localeCompare(b)).slice(0, 8);
  if (!list.length) return hideSuggest();
  ul.innerHTML = list.map(p => `<li data-p="${esc(p)}">${esc(p)}${priceOf(p) ? ` <small class="muted">${esc(priceTitle(priceOf(p)))}</small>` : ''}</li>`).join(''); sel = -1;
  ul.classList.remove('hidden');
};
$('#suggest').onmousedown = e => {
  const li = e.target.closest('li'); if (!li) return;
  e.preventDefault(); $('#itemName').value = li.dataset.p; hideSuggest(); $('#itemForm').requestSubmit();
};
$('#itemName').onkeydown = e => {
  const lis = [...$('#suggest').children]; if ($('#suggest').classList.contains('hidden') || !lis.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + lis.length) % lis.length;
    lis.forEach((l, i) => l.classList.toggle('on', i === sel));
  } else if (e.key === 'Enter' && sel >= 0) {
    e.preventDefault(); $('#itemName').value = lis[sel].dataset.p; hideSuggest(); $('#itemForm').requestSubmit();
  } else if (e.key === 'Escape') hideSuggest();
};
$('#itemName').onblur = () => setTimeout(hideSuggest, 150);

/* ---------- Importar ---------- */
function parseLine(line) {
  let s = line.replace(/^\s*(\[[^\]]*\]\s*)?([-*•·▪►✓✔☐☑+]|\d+[.)]\s)\s*/, '').replace(/[*_~]/g, '').trim();
  if (!s) return null;
  let qty = '', m;
  const unit = '(?:(?:kg|g|gr|l|lt|ml|un|und|unid|dz|duzias?|pct|pacotes?|cx|caixas?|latas?|garrafas?)\\.?(?![a-zà-ú]))';
  if ((m = s.match(new RegExp(`^(\\d+(?:[.,]\\d+)?\\s*${unit}?)\\s*(?:x\\s+|de\\s+)?(.+)$`, 'i')))) { qty = m[1]; s = m[2]; }
  else if ((m = s.match(new RegExp(`^(.+?)\\s*[-:=(]?\\s*x?\\s*(\\d+(?:[.,]\\d+)?\\s*${unit}?)\\)?$`, 'i')))) { s = m[1]; qty = m[2]; }
  s = s.replace(/\s*[-:=]\s*$/, '').trim();
  return s ? { name: s, qty: qty.replace(/\s+/g, ' ').trim() } : null;
}
$('#importBtn').onclick = () => { $('#importText').value = ''; $('#importDlg').showModal(); };
$('#importDlg').onclose = () => {
  if ($('#importDlg').returnValue !== 'ok') return;
  const lines = $('#importText').value.split(/\r?\n/).map(parseLine).filter(Boolean);
  lines.forEach(l => addItem(l.name, l.qty)); save(); renderItems();
  toast(`${lines.length} ite${lines.length === 1 ? 'm importado' : 'ns importados'}`);
};

/* ---------- Adicionar do catálogo (seleção múltipla) ---------- */
let pickSel = new Set(), pickF = '';
function renderPick() {
  const q = norm($('#pickQ').value), c = $('#pickCat').value, g = grp();
  const usados = new Set(data.groups.flatMap(x => x.items.map(i => norm(i.name))));
  const pend = new Set(g.items.filter(i => !i.done).map(i => norm(i.name)));
  const list = products.filter(p => norm(p).includes(q) && (!c || catOf(p) === c)
    && (pickF !== 'comprado' || priceOf(p)) && (pickF !== 'usado' || usados.has(norm(p))))
    .sort((a, b) => a.localeCompare(b));
  $('#pickList').innerHTML = list.map(p => {
    const pr = priceOf(p), na = pend.has(norm(p));
    return `<li><label${na ? ' class="na"' : ''}><input type="checkbox" data-p="${esc(p)}" ${na ? 'checked disabled' : pickSel.has(p) ? 'checked' : ''}>
      <span>${esc(p)}${c ? '' : ` <small class="muted">${esc(catOf(p))}</small>`}${na ? ' <small class="muted">· já na lista</small>' : ''}</span>
      ${pr ? `<small class="price">${esc(priceTitle(pr))}</small>` : ''}</label></li>`;
  }).join('') || '<li class="muted">Nenhum produto aqui.</li>';
  $('#pickOk').textContent = pickSel.size ? `Adicionar (${pickSel.size})` : 'Adicionar';
}
$('#pickCat').innerHTML = '<option value="">Todas as categorias</option>' + CATS.map(c => `<option>${esc(c)}</option>`).join('');
$('#pickCat').onchange = renderPick;
$('#pickQ').oninput = renderPick;
$('#pickFil').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  pickF = b.dataset.f; [...$('#pickFil').children].forEach(x => x.classList.toggle('on', x === b)); renderPick();
};
$('#pickList').onchange = e => { const p = e.target.dataset.p; if (!p) return; e.target.checked ? pickSel.add(p) : pickSel.delete(p); $('#pickOk').textContent = pickSel.size ? `Adicionar (${pickSel.size})` : 'Adicionar'; };
$('#catBtn').onclick = () => { pickSel = new Set(); $('#pickQ').value = ''; renderPick(); $('#pickDlg').showModal(); };
$('#pickDlg').onclose = () => {
  if ($('#pickDlg').returnValue !== 'ok' || !pickSel.size) return;
  pickSel.forEach(p => addItem(p)); save(); renderItems();
  toast(`${pickSel.size} ite${pickSel.size === 1 ? 'm adicionado' : 'ns adicionados'}`);
};

/* ---------- Cadastro de produtos ---------- */
function renderProd() {
  const q = norm($('#prodFilter').value), c = $('#prodCat').value;
  $('#prodList').innerHTML = products.filter(p => norm(p).includes(q) && (!c || catOf(p) === c)).sort((a, b) => a.localeCompare(b))
    .map(p => `<li><span class="pname" data-p="${esc(p)}">${esc(p)} <small class="muted">${esc(catOf(p))}</small></span><button type="button" class="del" data-p="${esc(p)}">✕</button></li>`).join('');
}
$('#prodCat').innerHTML = '<option value="">Todas as categorias</option>' + CATS.map(c => `<option>${esc(c)}</option>`).join('');
$('#prodCat').onchange = renderProd;
$('#menuBtn').onclick = () => { $('#prodFilter').value = ''; $('#prodCat').value = ''; renderProd(); $('#prodDlg').showModal(); };
$('#prodFilter').oninput = renderProd;
$('#prodList').onclick = e => {
  const b = e.target.closest('.del'); if (b) { products = products.filter(p => p !== b.dataset.p); saveProd(); renderProd(); return; }
  const n = e.target.closest('.pname'); if (!n) return;
  const p = n.dataset.p, cur = catOf(p);
  $('#catProd').textContent = p; $('#catDlg').dataset.p = p;
  $('#catList').innerHTML = CATS.map(c => `<li><button type="button" data-c="${esc(c)}"${c === cur ? ' class="sel"' : ''}>${esc(c)}${c === cur ? '<span>✓</span>' : ''}</button></li>`).join('');
  $('#catDlg').showModal();
};
$('#catList').onclick = e => {
  const b = e.target.closest('button[data-c]'); if (!b) return;
  cats[norm($('#catDlg').dataset.p)] = b.dataset.c; saveCats(); $('#catDlg').close(); renderProd(); if (current) renderItems();
};
const addProd = () => {
  const v = $('#prodNew').value.trim(), c = $('#prodCat').value; if (!v) return;
  learn(v); if (c) { cats[norm(v)] = c; saveCats(); }
  $('#prodNew').value = ''; renderProd();
};
$('#prodAdd').onclick = addProd;
$('#prodNew').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addProd(); } };
$('#prodReset').onclick = () => { if (confirm('Restaurar a lista padrão de produtos?')) { products = [...DEFAULT_PRODUCTS]; saveProd(); renderProd(); } };

/* ---------- Ponte com firebase.js ---------- */
function refresh() {
  if (current && grp()) { $('#title').textContent = grp().name; renderItems(); }
  else if (current) home();
  else { $('#title').textContent = homeTitle; renderGroups(); }
  if ($('#prodDlg').open) renderProd();
}
window.app = {
  get data() { return data; },
  loadLocal,
  // c = null volta para o modo local
  use(c, title) {
    cloud = c; homeTitle = title || '🛒 Minhas Listas';
    if (!c) { data = loadLocal(); products = loadLocalProd(); cats = loadLocalCats(); }
    refresh();
  },
  setData(d) { data = d; refresh(); window.app.afterData?.(); },
  setCats(c) { cats = c || {}; if (current) renderItems(); },
  setProducts(p) { products = p && p.length ? p : [...DEFAULT_PRODUCTS]; if ($('#prodDlg').open) renderProd(); },
  toast, learn, pkey, catOf,
  get current() { return current; },
  // põe um produto numa lista (usado pelos recorrentes); false se já estava pendente
  addTo(gid, name) {
    const g = data.groups.find(x => x.id === gid); if (!g) return false;
    const ex = g.items.find(i => norm(i.name) === norm(name));
    if (ex && !ex.done) return false;
    if (ex) ex.done = false; else g.items.push({ id: uid(), name, qty: '', done: false });
    save(); refresh(); return true;
  },
  get products() { return products; },
  setPrices(p) { prices = p || {}; if (current) renderItems(); if ($('#pickDlg').open) renderPick(); },
  openHash() { const id = location.hash.slice(1); if (id && !current && data.groups.some(g => g.id === id)) openGroup(id); },
};

/* ---------- Início ---------- */
const headerH = () => document.documentElement.style.setProperty('--hh', $('header').offsetHeight + 'px');
headerH(); addEventListener('resize', headerH);
$('#appVersion').textContent = 'v' + APP_VERSION;
const startId = location.hash.slice(1);
if (startId && data.groups.some(g => g.id === startId)) openGroup(startId); else renderGroups();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
