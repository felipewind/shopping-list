// Login Google + listas compartilhadas (Casas) via Firebase.
// Sem firebaseConfig preenchido, o app continua só no modo local.
const V = '13.5.0', CDN = `https://www.gstatic.com/firebasejs/${V}/`;

// Config web do Firebase (pública; os dados são protegidos por firestore.rules)
const firebaseConfig = {
  apiKey: 'AIzaSyCjyB8Rhx6tAdsO3sbVWPBBYiV5pJMQHsw',
  authDomain: 'shopping-list-c69c3.firebaseapp.com',
  projectId: 'shopping-list-c69c3',
  storageBucket: 'shopping-list-c69c3.firebasestorage.app',
  messagingSenderId: '779516441796',
  appId: '1:779516441796:web:c2b23b70213f80c7dd0591',
};
const ADMIN_EMAIL = 'felipewind@gmail.com';
const CASA_KEY = 'compras.casa', MIG_KEY = 'compras.migrado', AUTH_KEY = 'compras.autorizado.';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const app = window.app;

if (!firebaseConfig.apiKey.startsWith('COLE')) start();

async function start() {
  const { initializeApp } = await import(CDN + 'firebase-app.js');
  const { initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithRedirect, signOut } =
    await import(CDN + 'firebase-auth.js');
  const fs = await import(CDN + 'firebase-firestore.js');
  const { doc, collection, query, where, onSnapshot, getDoc, setDoc, updateDoc, deleteDoc, writeBatch,
    arrayUnion, arrayRemove, serverTimestamp } = fs;

  const fb = initializeApp(firebaseConfig);
  // sessão salva no aparelho (IndexedDB, com localStorage de reserva): continua logado ao reabrir o app
  const auth = initializeAuth(fb, { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  const db = fs.initializeFirestore(fb, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });

  const { initCompras } = await import('./compras.js');
  let user = null, email = '', isAdmin = false, authorized = false, authReady = false;
  let casas = [], casaId = null, casaLoaded = false, allow = [];
  let unsubs = [], casaUnsubs = [], itemUnsubs = {}, gmeta = {}, gitems = {}, last = { groups: [] };

  const compras = initCompras({ fs, db, fb, cdn: CDN, app, fail: e => fail(e), email: () => email, casa: () => casa(), casaId: () => casaId });
  $('#accountBtn').classList.remove('hidden'); $('#accountBtn').textContent = '⏳';
  $('#accountBtn').onclick = () => { render(); $('#acctDlg').showModal(); };

  const clone = o => JSON.parse(JSON.stringify(o));
  const casa = () => casas.find(c => c.id === casaId);
  const gref = gid => doc(db, 'casas', casaId, 'grupos', gid);
  const iref = (gid, iid) => doc(db, 'casas', casaId, 'grupos', gid, 'itens', iid);
  const fail = e => { console.error(e); app.toast('Erro: ' + (e.code || e.message)); };

  // Executa operações em lotes (limite do Firestore: 500 por lote)
  function commit(ops) {
    for (let i = 0; i < ops.length; i += 450) {
      const b = writeBatch(db);
      ops.slice(i, i + 450).forEach(([op, ref, val]) => op === 'del' ? b.delete(ref) : b.set(ref, val, { merge: true }));
      b.commit().catch(fail);
    }
  }
  const itemDoc = (it, ordem) => ({ nome: it.name, qtd: it.qty || '', feito: !!it.done, ordem, por: email });

  // Store usado pelo app.js: compara com o último estado sincronizado e grava só o que mudou
  const store = {
    save(d) {
      const ops = [], old = new Map(last.groups.map(g => [g.id, g]));
      for (const g of d.groups) {
        const o = old.get(g.id); old.delete(g.id);
        if (!o || o.name !== g.name) ops.push(['set', gref(g.id), { nome: g.name }]);
        const oi = new Map((o ? o.items : []).map((i, k) => [i.id, [i, k]]));
        g.items.forEach((it, k) => {
          const [x, ok] = oi.get(it.id) || []; oi.delete(it.id);
          if (!x || ok !== k || x.name !== it.name || x.qty !== it.qty || x.done !== it.done) ops.push(['set', iref(g.id, it.id), itemDoc(it, k)]);
        });
        for (const id of oi.keys()) ops.push(['del', iref(g.id, id)]);
      }
      for (const o of old.values()) { o.items.forEach(i => ops.push(['del', iref(o.id, i.id)])); ops.push(['del', gref(o.id)]); }
      last = clone(d); commit(ops);
    },
    saveProd(p) { updateDoc(doc(db, 'casas', casaId), { produtos: p }).catch(fail); },
    saveCats(c) { updateDoc(doc(db, 'casas', casaId), { categorias: c }).catch(fail); },
  };

  function emit() {
    const d = { groups: Object.keys(gmeta).sort().map(gid => ({
      id: gid, name: gmeta[gid].nome,
      items: Object.values(gitems[gid] || {}).sort((a, b) => (a.ordem ?? 1e9) - (b.ordem ?? 1e9) || (a.id < b.id ? -1 : 1))
        .map(({ ordem, ...i }) => i),
    })) };
    last = clone(d); app.setData(d); app.openHash();
  }

  function stopCasa() {
    casaUnsubs.forEach(u => u()); Object.values(itemUnsubs).forEach(u => u());
    casaUnsubs = []; itemUnsubs = {}; gmeta = {}; gitems = {}; last = { groups: [] }; casaId = null; compras.onCasa(null);
  }
  function stopAll() { stopCasa(); unsubs.forEach(u => u()); unsubs = []; casas = []; allow = []; casaLoaded = false; }

  function selectCasa(id) {
    stopCasa(); casaId = id; localStorage.setItem(CASA_KEY, id);
    const c = casa(); compras.onCasa(id);
    app.use(store, '🏠 ' + (c ? c.nome : 'Casa')); app.setData({ groups: [] }); app.setProducts(c && c.produtos); app.setCats(c && c.categorias);
    casaUnsubs.push(onSnapshot(collection(db, 'casas', id, 'grupos'), snap => {
      const seen = new Set();
      snap.docs.forEach(d => {
        seen.add(d.id); gmeta[d.id] = d.data();
        if (!itemUnsubs[d.id]) itemUnsubs[d.id] = onSnapshot(collection(db, 'casas', id, 'grupos', d.id, 'itens'), s => {
          gitems[d.id] = Object.fromEntries(s.docs.map(x => { const v = x.data(); return [x.id, { id: x.id, name: v.nome, qty: v.qtd || '', done: !!v.feito, ordem: v.ordem }]; }));
          emit();
        }, fail);
      });
      for (const gid of Object.keys(gmeta)) if (!seen.has(gid)) { delete gmeta[gid]; delete gitems[gid]; itemUnsubs[gid]?.(); delete itemUnsubs[gid]; }
      emit();
      offerMigration();
    }, fail));
  }

  function createCasa(nome) {
    const ref = doc(collection(db, 'casas'));
    setDoc(ref, { nome, ownerEmail: email, membros: [email], createdAt: serverTimestamp() }).catch(fail);
    return ref.id;
  }

  // Copia as listas do localStorage para a casa atual (mesmos ids: copiar de novo não duplica)
  function migrate() {
    const local = app.loadLocal(), ops = [];
    local.groups.forEach(g => {
      ops.push(['set', gref(g.id), { nome: g.name }]);
      g.items.forEach((it, k) => ops.push(['set', iref(g.id, it.id), itemDoc(it, k)]));
    });
    commit(ops); localStorage.setItem(MIG_KEY, '1');
    app.toast(`${local.groups.length} lista(s) copiada(s)`);
  }
  function offerMigration() {
    if (localStorage.getItem(MIG_KEY) || !casaId) return;
    const n = app.loadLocal().groups.length; localStorage.setItem(MIG_KEY, '1');
    if (n && confirm(`Copiar suas ${n} lista(s) deste aparelho para a casa "${casa()?.nome}"?`)) migrate();
  }

  async function checkAllowed() {
    if (isAdmin) return true;
    const check = getDoc(doc(db, 'allowlist', email)).then(d => { localStorage.setItem(AUTH_KEY + email, d.exists() ? '1' : ''); return d.exists(); });
    // já autorizado antes: entra na hora e confere em segundo plano (rede lenta no mercado não trava)
    if (localStorage.getItem(AUTH_KEY + email)) { check.catch(() => {}); return true; }
    try { return await check; } catch { return false; }
  }

  onAuthStateChanged(auth, async u => {
    stopAll(); user = u; authorized = false; authReady = true;
    if (!u) { app.use(null); $('#accountBtn').textContent = '👤'; return render(); }
    email = u.email.toLowerCase(); isAdmin = email === ADMIN_EMAIL;
    authorized = await checkAllowed();
    if (!authorized) { app.use(null); app.toast('Conta sem acesso: usando modo local'); return render(); }
    $('#accountBtn').textContent = '☁️';
    unsubs.push(onSnapshot(query(collection(db, 'casas'), where('membros', 'array-contains', email)), snap => {
      casas = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => a.nome.localeCompare(b.nome));
      casaLoaded = true;
      if (!casas.length) {
        if (!snap.metadata.fromCache) selectCasa(createCasa('Minha casa'));
        return render();
      }
      const c = casa() || casas.find(x => x.id === localStorage.getItem(CASA_KEY)) || casas[0];
      if (c.id !== casaId) selectCasa(c.id);
      else { app.use(store, '🏠 ' + c.nome); app.setProducts(c.produtos); app.setCats(c.categorias); }
      render();
    }, fail));
    if (isAdmin) unsubs.push(onSnapshot(collection(db, 'allowlist'), s => { allow = s.docs.map(d => d.id).sort(); render(); }, fail));
  });

  /* ---------- Tela de conta ---------- */
  const ver = () => `<p class="muted" style="margin-top:12px">Versão ${APP_VERSION}</p>`;
  function render() {
    const body = $('#acctBody'), a = document.activeElement;
    if (a && a.tagName === 'INPUT' && body.contains(a) && a.value) return; // não apaga o que está sendo digitado
    if (!authReady) { body.innerHTML = '<p class="muted">Conectando...</p>' + ver(); return; }
    if (!user) {
      body.innerHTML = `<p class="muted">Entre com Google para compartilhar listas com sua casa. Sem login, as listas ficam só neste aparelho.</p>
        <button type="button" class="primary" data-act="login">Entrar com Google</button>` + ver();
      return;
    }
    let h = `<p>${esc(email)}${isAdmin ? ' <b>(admin)</b>' : ''}</p>`;
    if (!authorized) {
      h += `<p class="muted">Sua conta ainda não foi autorizada pelo administrador. Você está no modo local (só neste aparelho).</p>`;
    } else {
      const c = casa(), owner = c && c.ownerEmail === email;
      h += `<h3>Casa</h3>`;
      if (c) h += `<select data-act="casa">${casas.map(x => `<option value="${x.id}" ${x.id === casaId ? 'selected' : ''}>${esc(x.nome)}</option>`).join('')}</select>`;
      else h += `<p class="muted">${casaLoaded ? 'Criando sua casa...' : 'Carregando...'}</p>`;
      h += `<div class="btns"><button type="button" data-act="newCasa">+ Nova casa</button>`;
      if (c) h += `<button type="button" data-act="renCasa">✏️ Renomear</button>` +
        (owner ? `<button type="button" class="danger" data-act="delCasa">🗑️ Excluir</button>` : `<button type="button" class="danger" data-act="leaveCasa">Sair da casa</button>`);
      h += `</div>`;
      if (c) {
        h += `<h3>Membros</h3><ul class="prodlist">${c.membros.map(m => `<li><span>${esc(m)}${m === c.ownerEmail ? ' (dono)' : ''}</span>${m !== c.ownerEmail ? `<button type="button" class="del" data-act="rmMembro" data-e="${esc(m)}">✕</button>` : ''}</li>`).join('')}</ul>
          <div class="row" style="margin-top:8px"><input id="novoMembro" type="email" placeholder="email@gmail.com" autocomplete="off"><button type="button" class="primary" data-act="addMembro">Convidar</button></div>
          <p class="muted">A pessoa também precisa estar autorizada pelo administrador.</p>`;
        if (app.loadLocal().groups.length) h += `<div class="btns"><button type="button" data-act="migrar">📥 Copiar listas deste aparelho para a casa</button></div>`;
      }
      if (isAdmin) {
        h += `<h3>Usuários autorizados</h3><ul class="prodlist">${allow.map(e => `<li><span>${esc(e)}</span><button type="button" class="del" data-act="rmUser" data-e="${esc(e)}">✕</button></li>`).join('') || '<li><span class="muted">Ninguém além de você</span></li>'}</ul>
          <div class="row" style="margin-top:8px"><input id="novoUser" type="email" placeholder="email@gmail.com" autocomplete="off"><button type="button" class="primary" data-act="addUser">Autorizar</button></div>`;
      }
    }
    h += `<div class="btns" style="margin-top:12px"><button type="button" data-act="logout">Sair da conta</button></div>` + ver();
    body.innerHTML = h;
  }

  const val = id => { const i = $(id), v = i.value.trim().toLowerCase(); i.value = ''; return /^\S+@\S+\.\S+$/.test(v) ? v : (v && app.toast('E-mail inválido'), ''); };
  const casaRef = () => doc(db, 'casas', casaId);

  $('#acctBody').onchange = e => { if (e.target.dataset.act === 'casa') { selectCasa(e.target.value); render(); } };
  $('#acctBody').onclick = async e => {
    const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'SELECT') return;
    const c = casa();
    switch (b.dataset.act) {
      case 'login':
        try { await signInWithPopup(auth, new GoogleAuthProvider()); }
        catch (err) { if (err.code === 'auth/popup-blocked') signInWithRedirect(auth, new GoogleAuthProvider()); else if (err.code !== 'auth/popup-closed-by-user') fail(err); }
        break;
      case 'logout': if (confirm('Sair da conta? As listas locais deste aparelho voltam a aparecer.')) signOut(auth); break;
      case 'newCasa': { const n = prompt('Nome da nova casa:'); if (n && n.trim()) { selectCasa(createCasa(n.trim())); } break; }
      case 'renCasa': { const n = prompt('Novo nome da casa:', c.nome); if (n && n.trim()) updateDoc(casaRef(), { nome: n.trim() }).catch(fail); break; }
      case 'delCasa':
        if (prompt(`Para excluir a casa "${c.nome}" e todas as listas dela, digite o nome da casa:`) !== c.nome) break;
        { const ops = []; last.groups.forEach(g => { g.items.forEach(i => ops.push(['del', iref(g.id, i.id)])); ops.push(['del', gref(g.id)]); });
          ops.push(['del', casaRef()]); commit(ops); stopCasa(); localStorage.removeItem(CASA_KEY); }
        break;
      case 'leaveCasa': if (confirm(`Sair da casa "${c.nome}"?`)) { updateDoc(casaRef(), { membros: arrayRemove(email) }).catch(fail); stopCasa(); } break;
      case 'addMembro': { const m = val('#novoMembro'); if (m) updateDoc(casaRef(), { membros: arrayUnion(m) }).catch(fail); break; }
      case 'rmMembro': if (confirm(`Remover ${b.dataset.e} da casa?`)) updateDoc(casaRef(), { membros: arrayRemove(b.dataset.e) }).catch(fail); break;
      case 'migrar': if (confirm(`Copiar as listas deste aparelho para "${c.nome}"?`)) migrate(); break;
      case 'addUser': { const m = val('#novoUser'); if (m) setDoc(doc(db, 'allowlist', m), { addedAt: serverTimestamp(), addedBy: email }).catch(fail); break; }
      case 'rmUser': if (confirm(`Remover o acesso de ${b.dataset.e}?`)) deleteDoc(doc(db, 'allowlist', b.dataset.e)).catch(fail); break;
    }
  };
  render();
}
