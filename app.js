const $ = s => document.querySelector(s);
const KEY = 'compras.v1', PKEY = 'compras.produtos.v1';
const loadLocal = () => JSON.parse(localStorage.getItem(KEY) || '{"groups":[]}');
const loadLocalProd = () => JSON.parse(localStorage.getItem(PKEY) || 'null') || [...DEFAULT_PRODUCTS];
let data = loadLocal();
let products = loadLocalProd();
let current = null;
let cloud = null; // definido por firebase.js quando o usuário está numa casa
let homeTitle = '🛒 Minhas Listas';

const save = () => cloud ? cloud.save(data) : localStorage.setItem(KEY, JSON.stringify(data));
const saveProd = () => cloud ? cloud.saveProd(products) : localStorage.setItem(PKEY, JSON.stringify(products));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const grp = () => data.groups.find(g => g.id === current);

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.append(t); setTimeout(() => t.remove(), 1800);
}

function learn(name) {
  if (!products.some(p => norm(p) === norm(name))) { products.push(cap(name)); saveProd(); }
}

/* ---------- Grupos ---------- */
function renderGroups() {
  const ul = $('#groups'); ul.innerHTML = '';
  data.groups.forEach(g => {
    const pend = g.items.filter(i => !i.done).length;
    const li = document.createElement('li');
    li.innerHTML = `<span class="name">${esc(g.name)}</span><span class="badge">${pend}/${g.items.length}</span>
      <button class="edit" title="Renomear">✏️</button><button class="del" title="Excluir">🗑️</button>`;
    li.onclick = e => {
      if (e.target.closest('.del')) {
        if (confirm(`Excluir o grupo "${g.name}"?`)) { data.groups = data.groups.filter(x => x !== g); save(); renderGroups(); }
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
function renderItems() {
  const g = grp(), ul = $('#items'); ul.innerHTML = '';
  const sorted = [...g.items].sort((a, b) => a.done - b.done);
  sorted.forEach(it => {
    const li = document.createElement('li'); if (it.done) li.className = 'done';
    li.innerHTML = `<input type="checkbox" ${it.done ? 'checked' : ''}><span class="name">${esc(it.name)}</span>
      <span class="q" title="Editar quantidade">${esc(it.qty || '')}</span><button class="del" title="Remover">✕</button>`;
    li.querySelector('input').onchange = () => { it.done = !it.done; save(); renderItems(); };
    li.querySelector('.name').onclick = () => { it.done = !it.done; save(); renderItems(); };
    li.querySelector('.q').onclick = () => { const q = prompt(`Quantidade de ${it.name}:`, it.qty || ''); if (q !== null) { it.qty = q.trim(); save(); renderItems(); } };
    li.querySelector('.del').onclick = () => { g.items = g.items.filter(x => x !== it); save(); renderItems(); };
    ul.append(li);
  });
  const done = g.items.filter(i => i.done).length;
  $('#progress').textContent = g.items.length ? `${done} de ${g.items.length} comprados` : '';
  $('#noItems').classList.toggle('hidden', g.items.length > 0);
}

function addItem(name, qty = '') {
  name = cap(name.trim()); if (!name) return;
  const g = grp(), ex = g.items.find(i => norm(i.name) === norm(name));
  if (ex) { ex.qty = qty || ex.qty; ex.done = false; }
  else g.items.push({ id: uid(), name, qty, done: false });
  learn(name);
}

$('#itemForm').onsubmit = e => {
  e.preventDefault();
  addItem($('#itemName').value, $('#itemQty').value.trim()); save();
  $('#itemName').value = ''; $('#itemQty').value = ''; hideSuggest();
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
  ul.innerHTML = list.map(p => `<li>${esc(p)}</li>`).join(''); sel = -1;
  ul.classList.remove('hidden');
};
$('#suggest').onmousedown = e => {
  const li = e.target.closest('li'); if (!li) return;
  e.preventDefault(); $('#itemName').value = li.textContent; hideSuggest(); $('#itemQty').focus();
};
$('#itemName').onkeydown = e => {
  const lis = [...$('#suggest').children]; if ($('#suggest').classList.contains('hidden') || !lis.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + lis.length) % lis.length;
    lis.forEach((l, i) => l.classList.toggle('on', i === sel));
  } else if (e.key === 'Enter' && sel >= 0) {
    e.preventDefault(); $('#itemName').value = lis[sel].textContent; hideSuggest(); $('#itemQty').focus();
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

/* ---------- Cadastro de produtos ---------- */
function renderProd() {
  const q = norm($('#prodFilter').value);
  $('#prodList').innerHTML = products.filter(p => norm(p).includes(q)).sort((a, b) => a.localeCompare(b))
    .map(p => `<li><span>${esc(p)}</span><button type="button" class="del" data-p="${esc(p)}">✕</button></li>`).join('');
}
$('#menuBtn').onclick = () => { $('#prodFilter').value = ''; renderProd(); $('#prodDlg').showModal(); };
$('#prodFilter').oninput = renderProd;
$('#prodList').onclick = e => { const b = e.target.closest('.del'); if (b) { products = products.filter(p => p !== b.dataset.p); saveProd(); renderProd(); } };
const addProd = () => { const v = $('#prodNew').value.trim(); if (v) { learn(v); $('#prodNew').value = ''; renderProd(); } };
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
    if (!c) { data = loadLocal(); products = loadLocalProd(); }
    refresh();
  },
  setData(d) { data = d; refresh(); },
  setProducts(p) { products = p && p.length ? p : [...DEFAULT_PRODUCTS]; if ($('#prodDlg').open) renderProd(); },
  toast,
  openHash() { const id = location.hash.slice(1); if (id && !current && data.groups.some(g => g.id === id)) openGroup(id); },
};

/* ---------- Início ---------- */
const startId = location.hash.slice(1);
if (startId && data.groups.some(g => g.id === startId)) openGroup(startId); else renderGroups();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
