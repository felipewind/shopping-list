const $ = s => document.querySelector(s);
const KEY = 'compras.v1';
const loadLocal = () => JSON.parse(localStorage.getItem(KEY) || '{"groups":[]}');
let data = loadLocal();
// Cada tipo de lista tem seu cadastro: itens sugeridos (prods) e categorias escolhidas pelo usuário (cats, por nome normalizado)
const TIPOS = {
  compra: { pkey: 'compras.produtos.v1', ckey: 'compras.categorias.v1', padrao: DEFAULT_PRODUCTS, CATS, rx: CAT_RX, prods: [], cats: {} },
  lembrete: { pkey: 'compras.lembretes.v1', ckey: 'compras.lembretes.categorias.v1', padrao: DEFAULT_LEMBRETES, CATS: LEMB_CATS, rx: LEMB_RX, prods: [], cats: {} },
};
function loadCadastros() {
  for (const t of Object.values(TIPOS)) {
    t.prods = JSON.parse(localStorage.getItem(t.pkey) || 'null') || [...t.padrao];
    t.cats = JSON.parse(localStorage.getItem(t.ckey) || '{}');
  }
}
loadCadastros();
let current = null;
let cloud = null; // definido por firebase.js quando o usuário está num grupo
let homeTitle = '🛒 Minhas Listas';

const save = () => cloud ? cloud.save(data) : localStorage.setItem(KEY, JSON.stringify(data));
const saveProd = tipo => cloud ? cloud.saveProd(TIPOS[tipo].prods, tipo) : localStorage.setItem(TIPOS[tipo].pkey, JSON.stringify(TIPOS[tipo].prods));
const saveCats = tipo => cloud ? cloud.saveCats(TIPOS[tipo].cats, tipo) : localStorage.setItem(TIPOS[tipo].ckey, JSON.stringify(TIPOS[tipo].cats));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const norm = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const esc = s => s.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const grp = () => data.groups.find(g => g.id === current);
const tipoDe = g => g && (g.type === 'lembrete' || g.type === 'pendencia') ? g.type : 'compra'; // lista sem tipo é de compras; pendência não tem cadastro em TIPOS
const tipoAtual = () => tipoDe(grp());
const catOf = (name, tipo = 'compra') => TIPOS[tipo].cats[norm(name)] || guessCat(name, TIPOS[tipo].rx);
const setCat = (name, cat, tipo) => { TIPOS[tipo].cats[norm(name)] = cat; saveCats(tipo); };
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

function learn(name, tipo = 'compra') {
  const { prods } = TIPOS[tipo];
  if (prods.some(p => norm(p) === norm(name))) return false;
  prods.push(cap(name)); saveProd(tipo); return true;
}

/* ---------- Listas ---------- */
function renderGroups() {
  const uls = { compra: $('#groups'), lembrete: $('#lembretes'), pendencia: $('#pendencias') };
  Object.values(uls).forEach(ul => { ul.innerHTML = ''; });
  data.groups.forEach(g => {
    const pend = g.items.filter(i => !i.done).length;
    const badge = tipoDe(g) !== 'pendencia' ? `${pend}/${g.items.length}` : pend ? `${pend} pendência${pend === 1 ? '' : 's'}` : 'Nada pendente';
    const li = document.createElement('li');
    li.innerHTML = `<span class="name">${esc(g.name)}</span><span class="badge">${badge}</span>
      <button class="edit" title="Editar nome e tipo">✏️</button><button class="del" title="Excluir">🗑️</button>`;
    li.onclick = e => {
      if (e.target.closest('.del')) {
        if (confirm(`Excluir a lista "${g.name}"?`)) { data.groups = data.groups.filter(x => x !== g); save(); renderGroups(); }
      } else if (e.target.closest('.edit')) {
        editList(g);
      } else openGroup(g.id);
    };
    uls[tipoDe(g)].append(li);
  });
  $('#noGroups').classList.toggle('hidden', uls.compra.children.length > 0);
  $('#noLembretes').classList.toggle('hidden', uls.lembrete.children.length > 0);
  $('#noPendencias').classList.toggle('hidden', uls.pendencia.children.length > 0);
}

$('#groupForm').onsubmit = e => {
  e.preventDefault();
  const name = $('#groupName').value.trim(); if (!name) return;
  data.groups.push({ id: uid(), name, type: segVal($('#groupTipo')), items: [] }); save();
  $('#groupName').value = ''; renderGroups();
};

/* Seletor 🛒 Compras / 🎒 Lembretes / ✅ Pendências */
const segVal = seg => seg.querySelector('.on').dataset.t;
const setSeg = (seg, tipo) => [...seg.children].forEach(b => b.classList.toggle('on', b.dataset.t === tipo));
document.querySelectorAll('.tipo').forEach(seg => seg.addEventListener('click', e => {
  const b = e.target.closest('button'); if (b) setSeg(seg, b.dataset.t);
}));

/* Editar lista: nome e tipo */
let editId = null;
function editList(g) {
  editId = g.id; $('#listName').value = g.name; setSeg($('#listTipo'), tipoDe(g)); $('#listDlg').showModal();
}
$('#listCancel').onclick = () => $('#listDlg').close();
$('#listDlg form').onsubmit = () => {
  const g = data.groups.find(x => x.id === editId), name = $('#listName').value.trim(); if (!g || !name) return;
  const de = tipoDe(g), para = segVal($('#listTipo'));
  g.name = name; g.type = para; save();
  if (de !== para) moveCadastro(g, de, para);
  renderGroups();
};
// Ao trocar o tipo da lista, os itens dela passam para as sugestões do novo tipo e saem das do antigo
// (menos os do cadastro padrão, os já comprados e os usados em outra lista do tipo antigo). Pendências não têm sugestões.
function moveCadastro(g, de, para) {
  const nomes = new Set(g.items.map(i => norm(i.name))), a = TIPOS[de], b = TIPOS[para];
  if (b) {
    const tem = new Set(b.prods.map(norm)), novos = g.items.map(i => i.name).filter(n => !tem.has(norm(n)));
    if (novos.length) { b.prods = [...b.prods, ...novos]; saveProd(para); }
  }
  if (a) {
    const manter = new Set([...a.padrao, ...data.groups.filter(x => tipoDe(x) === de).flatMap(x => x.items.map(i => i.name))].map(norm));
    const ficam = a.prods.filter(p => !nomes.has(norm(p)) || manter.has(norm(p)) || (de === 'compra' && priceOf(p)));
    if (ficam.length < a.prods.length) { a.prods = ficam; saveProd(de); }
  }
}

function openGroup(id) {
  current = id; location.hash = id;
  $('#groupsView').classList.add('hidden'); $('#itemsView').classList.remove('hidden');
  $('#back').classList.remove('hidden'); $('#title').textContent = grp().name; $('#catPick').classList.add('hidden');
  $('#itemName').value = $('#itemQty').value = $('#itemNote').value = '';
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
  const tipo = tipoDe(g), lemb = tipo === 'lembrete', pd = tipo === 'pendencia';
  $('#itemName').placeholder = pd ? 'O que fazer' : lemb ? 'Item' : 'Produto';
  $('#itemQty').classList.toggle('hidden', pd); $('#itemNote').classList.toggle('hidden', !pd); $('#catBtn').classList.toggle('hidden', pd);
  $('#clearDone').title = pd ? 'Remover as pendências concluídas' : 'Remover os itens já comprados';
  $('#catBtn').textContent = lemb ? '🗂️ Sugestões' : '🗂️ Catálogo';
  $('#resetBtn').classList.toggle('hidden', !lemb); $('#clearDone').classList.toggle('hidden', lemb);
  const pend = g.items.filter(i => !i.done), done = g.items.filter(i => i.done);
  // pendências não têm categoria: uma seção só, sem título
  const secoes = list => pd ? (list.length ? [['', list]] : []) : TIPOS[tipo].CATS.map(c => [c, list.filter(i => catOf(i.name, tipo) === c)]).filter(x => x[1].length);
  secoes(pend).forEach(([c, list]) => {
    if (c) { const h = document.createElement('li'); h.className = 'cat'; h.textContent = c; ul.append(h); }
    list.forEach(it => ul.append(itemLi(g, it, c)));
  });
  if (done.length) {
    const feitos = pd ? 'Concluídas' : lemb ? 'Prontos' : 'Comprados', show = localStorage.getItem('showDone') !== '0';
    const h = document.createElement('li'); h.className = 'cat toggle';
    h.textContent = `${show ? '▾' : '▸'} ✅ ${feitos} (${done.length}) · ${show ? 'ocultar' : 'mostrar'}`;
    h.onclick = () => { localStorage.setItem('showDone', show ? '0' : '1'); renderItems(); };
    ul.append(h);
    if (show) secoes(done).forEach(([c, list]) => {
      if (c) { const s = document.createElement('li'); s.className = 'cat sub'; s.textContent = c; ul.append(s); }
      list.forEach(it => ul.append(itemLi(g, it, c)));
    });
  }
  $('#progress').textContent = g.items.length ? `${done.length} de ${g.items.length} ${pd ? 'concluídas' : lemb ? 'prontos' : 'comprados'}` : '';
  $('#noItems').classList.toggle('hidden', g.items.length > 0);
}
function itemLi(g, it, cat) {
  const pd = tipoDe(g) === 'pendencia', preco = tipoDe(g) === 'compra' && priceOf(it.name);
  const li = document.createElement('li'); li.dataset.id = it.id; li.dataset.cat = it.done ? 'feito' : cat;
  if (it.done) li.className = 'done';
  li.innerHTML = `${it.done ? '' : '<span class="grip" title="Arraste para reordenar">⠿</span>'}<input type="checkbox" ${it.done ? 'checked' : ''}><span class="name">${esc(it.name)}${pd && it.note ? `<small class="note">${esc(it.note)}</small>` : ''}</span>
    ${preco || (!pd && it.qty) ? `<span class="info">${preco ? `<small class="price" title="${esc(priceTitle(preco))}">${priceTxt(preco)}</small>` : ''}${!pd && it.qty ? `<span class="q" title="Editar quantidade">${esc(it.qty)}</span>` : ''}</span>` : ''}<button class="edit" title="Editar">✏️</button><button class="del" title="Remover">✕</button>`;
  li.querySelector('input').onchange = () => { it.done = !it.done; save(); renderItems(); };
  li.querySelector('.name').onclick = () => { it.done = !it.done; save(); renderItems(); };
  li.querySelector('.edit').onclick = () => pd ? editPend(it) : editItem(it);
  const qt = li.querySelector('.q'); if (qt) qt.onclick = () => editItem(it);
  const pr = li.querySelector('.price'); if (pr) pr.onclick = () => window.app.priceTap?.(it.name);
  li.querySelector('.del').onclick = () => { g.items = g.items.filter(x => x !== it); save(); renderItems(); };
  const grip = li.querySelector('.grip'); if (grip) grip.onpointerdown = e => drag(e, li);
  return li;
}

/* Editar item: nome e quantidade.
   Produto com registros (preço, compras, recorrência): o novo nome vale para tudo, e os registros vão junto.
   Sem registros: muda só o item desta lista. Se os dois nomes têm registros, a pessoa escolhe trocar ou juntar. */
let edId = null;
const temReg = name => !!window.app.temRegistro?.(name);
function edModo(it, name) {
  if (tipoAtual() !== 'compra' || it.name === name || !temReg(it.name)) return 'troca';
  return pkey(name) !== pkey(it.name) && temReg(name) ? 'conflito' : 'renomear';
}
const edItem = () => grp()?.items.find(x => x.id === edId);
function edHint() {
  const it = edItem(), name = cap($('#edName').value.trim()), modo = it && name ? edModo(it, name) : 'troca';
  $('#edJuntar').classList.toggle('hidden', modo !== 'conflito');
  $('#edHint').textContent = modo === 'conflito' ? `"${name}" já tem preços ou compras registradas. O que fazer?`
    : modo === 'renomear' ? `Os preços e as compras de "${it.name}" passam para "${name}", em todas as listas.` : '';
}
function editItem(it) {
  edId = it.id; $('#edName').value = it.name; $('#edQty').value = it.qty || ''; $('#edOk').disabled = false;
  $('[name=edModo][value=troca]').checked = true; edHint(); $('#itemDlg').showModal();
}
$('#edName').oninput = edHint;
// − e + mudam o número e mantêm a unidade ("2 kg" → "3 kg"); g e ml andam de 100 em 100; abaixo de zero fica sem quantidade
function edPasso(sinal) {
  const el = $('#edQty'), m = el.value.trim().match(/^(\d+(?:[.,]\d+)?)?(.*)$/), un = m[2];
  const n = +(m[1] || '0').replace(',', '.') + sinal * (/^\s*(g|ml|gramas?)\b/i.test(un) ? 100 : 1);
  el.value = n > 0 ? String(+n.toFixed(3)).replace('.', ',') + (m[1] || !un ? un : ' ' + un) : '';
}
$('#edMenos').onclick = () => edPasso(-1);
$('#edMais').onclick = () => edPasso(1);
$('#edCancel').onclick = () => $('#itemDlg').close();
$('#itemDlg form').onsubmit = async e => {
  e.preventDefault();
  let it = edItem(); const name = cap($('#edName').value.trim()), qty = $('#edQty').value.trim(), tipo = tipoAtual();
  if (!it || !name || $('#edOk').disabled) return;
  if (tipo === 'compra' && !pkey(name)) return toast('Use letras ou números no nome');
  const old = it.name; let modo = edModo(it, name);
  if (modo === 'conflito') modo = $('[name=edModo]:checked').value;
  if (modo !== 'troca') {
    let gravar;
    $('#edOk').disabled = true; $('#edHint').textContent = '⏳ Buscando as compras registradas...';
    try { gravar = await window.app.renomearRegistros(old, name); }
    catch (err) { console.error(err); edHint(); return toast('Sem conexão: tente renomear de novo com internet'); }
    finally { $('#edOk').disabled = false; }
    it = edItem(); // as listas podem ter sincronizado durante a espera
    if (!$('#itemDlg').open || !it) return;
    gravar();
  }
  it.qty = qty;
  if (name !== old) {
    // o item editado absorve um igual que já esteja na lista
    const troca = (g, x) => {
      const dup = g.items.find(y => y !== x && pkey(y.name) === pkey(name));
      if (dup) { x.qty = x.qty || dup.qty; if (x !== it) x.done = x.done && dup.done; g.items = g.items.filter(y => y !== dup); }
      x.name = name;
    };
    troca(grp(), it);
    if (modo !== 'troca') data.groups.filter(g => tipoDe(g) === 'compra').forEach(g => {
      const x = g.items.find(y => y !== it && pkey(y.name) === pkey(old)); if (x) troca(g, x);
    });
    renomearCadastro(old, name, tipo, modo !== 'troca');
  }
  save(); $('#itemDlg').close(); renderItems();
};
// Leva a categoria escolhida para o novo nome. O nome antigo sai do cadastro se foi renomeado de vez, ou se era só um nome digitado que nenhuma lista usa mais
function renomearCadastro(old, name, tipo, tudo) {
  const t = TIPOS[tipo], a = norm(old), b = norm(name);
  const sai = tudo || a === b || (!t.padrao.some(p => norm(p) === a) && !temReg(old)
    && !data.groups.some(g => tipoDe(g) === tipo && g.items.some(i => norm(i.name) === a)));
  if (a !== b && t.cats[a]) {
    const cats = { ...t.cats, [b]: t.cats[b] || t.cats[a] }; if (sai) delete cats[a];
    t.cats = cats; saveCats(tipo);
  }
  t.prods = [...t.prods.filter(p => norm(p) !== b && !(sai && norm(p) === a)), name]; saveProd(tipo);
}

/* Editar pendência: o que fazer e observação */
let pendId = null;
function editPend(it) {
  pendId = it.id; $('#pendName').value = it.name; $('#pendNote').value = it.note || ''; $('#pendDlg').showModal();
}
$('#pendCancel').onclick = () => $('#pendDlg').close();
$('#pendDlg form').onsubmit = () => {
  const it = grp()?.items.find(x => x.id === pendId), name = $('#pendName').value.trim(); if (!it || !name) return;
  it.name = cap(name); it.note = $('#pendNote').value.trim(); save(); renderItems();
};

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

function addItem(name, qty = '', note = '') {
  name = cap(name.trim()); if (!name) return;
  const g = grp(), ex = g.items.find(i => norm(i.name) === norm(name));
  if (ex) { ex.qty = qty || ex.qty; ex.note = note || ex.note || ''; ex.done = false; }
  else g.items.push({ id: uid(), name, qty, note, done: false });
  if (tipoDe(g) === 'pendencia') return null;
  return learn(name, tipoDe(g)) ? name : null; // devolve o nome se for produto novo
}

/* Produto novo: sugere escolher a categoria (opcional; se ignorar, fica a adivinhada) */
let catTimer;
function askCat(name) {
  const tipo = tipoAtual(), box = $('#catPick'), now = catOf(name, tipo); clearTimeout(catTimer);
  box.innerHTML = `<span class="muted">${tipo === 'lembrete' ? 'Item' : 'Produto'} novo! Categoria de <b>${esc(name)}</b>:</span>` +
    TIPOS[tipo].CATS.map(c => `<button type="button" class="${c === now ? 'on' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('') +
    `<button type="button" class="x" title="Fechar">✕</button>`;
  box.classList.remove('hidden');
  box.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.c) { setCat(name, b.dataset.c, tipo); renderItems(); }
    box.classList.add('hidden');
  };
  catTimer = setTimeout(() => box.classList.add('hidden'), 15000);
}

$('#itemForm').onsubmit = e => {
  e.preventDefault();
  const novo = addItem($('#itemName').value, $('#itemQty').value.trim(), $('#itemNote').value.trim()); save();
  $('#itemName').value = ''; $('#itemQty').value = ''; $('#itemNote').value = ''; hideSuggest();
  if (novo) askCat(novo); else $('#catPick').classList.add('hidden');
  renderItems(); $('#itemName').focus();
};

$('#clearDone').onclick = () => {
  const g = grp(), pd = tipoDe(g) === 'pendencia'; if (!g.items.some(i => i.done)) return toast(pd ? 'Nada concluído' : 'Nada marcado como comprado');
  if (confirm(pd ? 'Remover as pendências concluídas?' : 'Remover os itens já comprados?')) { g.items = g.items.filter(i => !i.done); save(); renderItems(); }
};

// Lembretes: desmarca tudo para usar a mesma lista de novo
$('#resetBtn').onclick = () => {
  const g = grp(); if (!g.items.some(i => i.done)) return toast('Nada marcado');
  if (confirm('Desmarcar todos os itens e recomeçar?')) { g.items.forEach(i => { i.done = false; }); save(); renderItems(); }
};

$('#shareBtn').onclick = async () => {
  const g = grp(), extra = i => tipoDe(g) === 'pendencia' ? i.note : i.qty;
  const txt = `*${g.name}*\n` + g.items.filter(i => !i.done).map(i => `- ${i.name}${extra(i) ? ' (' + extra(i) + ')' : ''}`).join('\n');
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
  const tipo = tipoAtual();
  if (!q || !TIPOS[tipo]) return hideSuggest();
  const preco = p => tipo === 'compra' && priceOf(p);
  const list = TIPOS[tipo].prods.filter(p => norm(p).includes(q))
    .sort((a, b) => norm(b).startsWith(q) - norm(a).startsWith(q) || a.localeCompare(b)).slice(0, 8);
  if (!list.length) return hideSuggest();
  ul.innerHTML = list.map(p => `<li data-p="${esc(p)}">${esc(p)}${preco(p) ? ` <small class="muted">${esc(priceTitle(preco(p)))}</small>` : ''}</li>`).join(''); sel = -1;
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
const semMarcador = line => line.replace(/^\s*(\[[^\]]*\]\s*)?([-*•·▪►✓✔☐☑+]|\d+[.)]\s)\s*/, '').replace(/[*_~]/g, '').trim();
function parseLine(line) {
  let s = semMarcador(line);
  if (!s) return null;
  let qty = '', m;
  const unit = '(?:(?:kg|g|gr|l|lt|ml|un|und|unid|dz|duzias?|pct|pacotes?|cx|caixas?|latas?|garrafas?)\\.?(?![a-zà-ú]))';
  if ((m = s.match(new RegExp(`^(\\d+(?:[.,]\\d+)?\\s*${unit}?)\\s*(?:x\\s+|de\\s+)?(.+)$`, 'i')))) { qty = m[1]; s = m[2]; }
  else if ((m = s.match(new RegExp(`^(.+?)\\s*[-:=(]?\\s*x?\\s*(\\d+(?:[.,]\\d+)?\\s*${unit}?)\\)?$`, 'i')))) { s = m[1]; qty = m[2]; }
  s = s.replace(/\s*[-:=]\s*$/, '').trim();
  return s ? { name: s, qty: qty.replace(/\s+/g, ' ').trim() } : null;
}
$('#importBtn').onclick = () => {
  const pd = tipoAtual() === 'pendencia';
  $('#importHelp').textContent = 'Cole o texto (ex: do WhatsApp). ' + (pd ? 'Cada linha vira uma pendência.'
    : 'Cada linha vira um item. Quantidades como "2 ovos", "banana x6" ou "leite - 3" são reconhecidas.');
  $('#importText').placeholder = pd ? 'comprar lâmpada\ntrocar o chuveiro' : 'ovos 12\nbanana\n2 abacates';
  $('#importText').value = ''; $('#importDlg').showModal();
};
$('#importDlg').onclose = () => {
  if ($('#importDlg').returnValue !== 'ok') return;
  const parse = tipoAtual() === 'pendencia' ? l => { const name = semMarcador(l); return name && { name }; } : parseLine; // em pendência, número não é quantidade
  const lines = $('#importText').value.split(/\r?\n/).map(parse).filter(Boolean);
  lines.forEach(l => addItem(l.name, l.qty)); save(); renderItems();
  toast(`${lines.length} ite${lines.length === 1 ? 'm importado' : 'ns importados'}`);
};

/* ---------- Adicionar do catálogo (seleção múltipla) ---------- */
let pickSel = new Set(), pickF = '';
function renderPick() {
  const q = norm($('#pickQ').value), c = $('#pickCat').value, g = grp(), tipo = tipoDe(g);
  const usados = new Set(data.groups.filter(x => tipoDe(x) === tipo).flatMap(x => x.items.map(i => norm(i.name))));
  const pend = new Set(g.items.filter(i => !i.done).map(i => norm(i.name)));
  const list = TIPOS[tipo].prods.filter(p => norm(p).includes(q) && (!c || catOf(p, tipo) === c)
    && (pickF !== 'comprado' || priceOf(p)) && (pickF !== 'usado' || usados.has(norm(p))))
    .sort((a, b) => a.localeCompare(b));
  $('#pickList').innerHTML = list.map(p => {
    const pr = tipo === 'compra' && priceOf(p), na = pend.has(norm(p));
    return `<li><label${na ? ' class="na"' : ''}><input type="checkbox" data-p="${esc(p)}" ${na ? 'checked disabled' : pickSel.has(p) ? 'checked' : ''}>
      <span>${esc(p)}${c ? '' : ` <small class="muted">${esc(catOf(p, tipo))}</small>`}${na ? ' <small class="muted">· já na lista</small>' : ''}</span>
      ${pr ? `<small class="price">${esc(priceTitle(pr))}</small>` : ''}</label></li>`;
  }).join('') || `<li class="muted">Nenhum ${tipo === 'lembrete' ? 'item' : 'produto'} aqui.</li>`;
  $('#pickOk').textContent = pickSel.size ? `Adicionar (${pickSel.size})` : 'Adicionar';
}
const catOptions = tipo => '<option value="">Todas as categorias</option>' + TIPOS[tipo].CATS.map(c => `<option>${esc(c)}</option>`).join('');
$('#pickCat').onchange = renderPick;
$('#pickQ').oninput = renderPick;
$('#pickFil').onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  setPickF(b.dataset.f); renderPick();
};
function setPickF(f) { pickF = f; [...$('#pickFil').children].forEach(x => x.classList.toggle('on', x.dataset.f === f)); }
$('#pickList').onchange = e => { const p = e.target.dataset.p; if (!p) return; e.target.checked ? pickSel.add(p) : pickSel.delete(p); $('#pickOk').textContent = pickSel.size ? `Adicionar (${pickSel.size})` : 'Adicionar'; };
let pickTipo = null;
$('#catBtn').onclick = () => {
  const tipo = tipoAtual(), lemb = tipo === 'lembrete';
  if (tipo !== pickTipo) { pickTipo = tipo; $('#pickCat').innerHTML = catOptions(tipo); setPickF(''); } // cada tipo tem suas categorias
  $('#pickDlg h2').textContent = lemb ? 'Adicionar das sugestões' : 'Adicionar do catálogo';
  $('#pickFil [data-f="comprado"]').classList.toggle('hidden', lemb);
  pickSel = new Set(); $('#pickQ').value = ''; renderPick(); $('#pickDlg').showModal();
};
$('#pickDlg').onclose = () => {
  if ($('#pickDlg').returnValue !== 'ok' || !pickSel.size) return;
  pickSel.forEach(p => addItem(p)); save(); renderItems();
  toast(`${pickSel.size} ite${pickSel.size === 1 ? 'm adicionado' : 'ns adicionados'}`);
};

/* ---------- Cadastro de produtos ---------- */
let prodTipo = 'compra';
function renderProd() {
  const q = norm($('#prodFilter').value), c = $('#prodCat').value;
  $('#prodList').innerHTML = TIPOS[prodTipo].prods.filter(p => norm(p).includes(q) && (!c || catOf(p, prodTipo) === c)).sort((a, b) => a.localeCompare(b))
    .map(p => `<li><span class="pname" data-p="${esc(p)}">${esc(p)} <small class="muted">${esc(catOf(p, prodTipo))}</small></span><button type="button" class="del" data-p="${esc(p)}">✕</button></li>`).join('');
}
function setProdTipo(tipo) {
  prodTipo = tipo; setSeg($('#prodTipo'), tipo); $('#prodCat').innerHTML = catOptions(tipo); $('#prodFilter').value = '';
  $('#prodNew').placeholder = tipo === 'lembrete' ? 'Novo item' : 'Novo produto'; renderProd();
}
$('#prodTipo').onclick = e => { const b = e.target.closest('button'); if (b) setProdTipo(b.dataset.t); };
$('#prodCat').onchange = renderProd;
$('#menuBtn').onclick = () => { const t = tipoAtual(); setProdTipo(TIPOS[t] ? t : 'compra'); $('#prodDlg').showModal(); };
$('#prodFilter').oninput = renderProd;
$('#prodList').onclick = e => {
  const b = e.target.closest('.del'); if (b) { const t = TIPOS[prodTipo]; t.prods = t.prods.filter(p => p !== b.dataset.p); saveProd(prodTipo); renderProd(); return; }
  const n = e.target.closest('.pname'); if (!n) return;
  const p = n.dataset.p, cur = catOf(p, prodTipo);
  $('#catProd').textContent = p; $('#catDlg').dataset.p = p;
  $('#catList').innerHTML = TIPOS[prodTipo].CATS.map(c => `<li><button type="button" data-c="${esc(c)}"${c === cur ? ' class="sel"' : ''}>${esc(c)}${c === cur ? '<span>✓</span>' : ''}</button></li>`).join('');
  $('#catDlg').showModal();
};
$('#catList').onclick = e => {
  const b = e.target.closest('button[data-c]'); if (!b) return;
  setCat($('#catDlg').dataset.p, b.dataset.c, prodTipo); $('#catDlg').close(); renderProd(); if (current) renderItems();
};
const addProd = () => {
  const v = $('#prodNew').value.trim(), c = $('#prodCat').value; if (!v) return;
  learn(v, prodTipo); if (c) setCat(v, c, prodTipo);
  $('#prodNew').value = ''; renderProd();
};
$('#prodAdd').onclick = addProd;
$('#prodNew').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addProd(); } };
$('#prodReset').onclick = () => { if (confirm(`Restaurar a lista padrão de ${prodTipo === 'lembrete' ? 'lembretes' : 'produtos'}?`)) { TIPOS[prodTipo].prods = [...TIPOS[prodTipo].padrao]; saveProd(prodTipo); renderProd(); } };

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
    if (!c) { data = loadLocal(); loadCadastros(); }
    refresh();
  },
  setData(d) { data = d; refresh(); window.app.afterData?.(); },
  setCats(c, tipo = 'compra') { TIPOS[tipo].cats = c || {}; if (current) renderItems(); },
  setProducts(p, tipo = 'compra') { const t = TIPOS[tipo]; t.prods = p && p.length ? p : [...t.padrao]; if ($('#prodDlg').open) renderProd(); },
  toast, learn, pkey, catOf,
  get listasCompra() { return data.groups.filter(g => tipoDe(g) === 'compra'); },
  get current() { return current; },
  // põe um produto numa lista (usado pelos recorrentes); false se já estava pendente
  addTo(gid, name) {
    const g = data.groups.find(x => x.id === gid); if (!g) return false;
    const ex = g.items.find(i => norm(i.name) === norm(name));
    if (ex && !ex.done) return false;
    if (ex) ex.done = false; else g.items.push({ id: uid(), name, qty: '', done: false });
    save(); refresh(); return true;
  },
  get products() { return TIPOS.compra.prods; },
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
