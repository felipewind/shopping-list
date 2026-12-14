// Compras: lê a foto do cupom fiscal com Gemini (Firebase AI Logic), confere e grava na casa.
// A foto não é guardada e o CPF não é lido. Dados: casas/{id}/compras, casas/{id}/meta/{aliases,precos}.
const MODEL = 'gemini-3.8-flash';
const FORMAS = ['Débito', 'Crédito', 'Alimentação'];

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const brl = n => 'R$ ' + (+n || 0).toFixed(2).replace('.', ',');
const num = v => +String(v).replace(',', '.') || 0;
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const quemNome = e => (e || '').split('@')[0];

// d = { fs, db, fb, cdn, app, email(), casa(), casaId(), fail, read? (para testes) }
export function initCompras(d) {
  const { fs, db, app } = d;
  const { doc, collection, onSnapshot, getDoc, getDocs, setDoc, deleteDoc, query, orderBy, limit, serverTimestamp } = fs;
  const key = app.pkey;
  let aliases = {}, precos = {}, unsubs = [], fotos = [], compra = null, model = null;

  /* ---------- Casa ativa ---------- */
  function onCasa(id) {
    unsubs.forEach(u => u()); unsubs = []; aliases = {}; precos = {}; app.setPrices({});
    $('#comprasBar').classList.toggle('hidden', !id);
    if (!id) return;
    unsubs.push(onSnapshot(doc(db, 'casas', id, 'meta', 'aliases'), s => { aliases = s.data()?.m || {}; }, d.fail));
    unsubs.push(onSnapshot(doc(db, 'casas', id, 'meta', 'precos'), s => { precos = s.data()?.m || {}; app.setPrices(precos); }, d.fail));
  }

  /* ---------- Gemini ---------- */
  async function getModel() {
    if (model) return model;
    const { getAI, getGenerativeModel, GoogleAIBackend, Schema: S } = await import(d.cdn + 'firebase-ai.js');
    const item = S.object({ properties: {
      nomeCupom: S.string(), qtd: S.number(), unidade: S.string(), precoUnit: S.number(), total: S.number(), produto: S.string() } });
    const schema = S.object({ properties: {
      mercado: S.string(), cnpj: S.string(), chave: S.string(), data: S.string(), hora: S.string(), total: S.number(),
      forma: S.enumString({ enum: [...FORMAS, 'Outro'] }), itens: S.array({ items: item }) },
      optionalProperties: ['cnpj', 'chave', 'hora'] });
    model = getGenerativeModel(getAI(d.fb, { backend: new GoogleAIBackend() }),
      { model: MODEL, generationConfig: { responseMimeType: 'application/json', responseSchema: schema } });
    return model;
  }
  const prompt = () => `Você lê cupons fiscais brasileiros (NFC-e) de mercado. As imagens são partes do MESMO cupom, em ordem.
Devolva JSON com:
- mercado: nome curto e amigável da loja (ex: "Pães e Vinho", "Oba Hortifruti"), não a razão social completa.
- cnpj do emitente; chave: os 44 dígitos da chave de acesso, só números (vazio se ilegível).
- data (AAAA-MM-DD) e hora (HH:MM) da compra; total: valor total pago.
- forma: "Alimentação" se aparecer vale/voucher/ticket/refeição/alimentação ou bandeiras Alelo, VR, Ticket, Sodexo, Pluxee, Ben, Flash, Caju (mesmo que também apareça "débito"); senão "Débito" ou "Crédito"; "Outro" para dinheiro/PIX.
- itens: cada produto do cupom. nomeCupom = descrição como impressa (sem o código de barras). qtd e unidade (UN, KG, L...). precoUnit e total do item (com desconto, se houver).
  Junte linhas repetidas do mesmo produto com o mesmo preço unitário somando qtd e total.
  produto = nome genérico em português para a lista de compras. Use, se combinar, um destes nomes do catálogo: ${app.products.join(', ')}.
  Se nenhum servir, crie um nome genérico curto (ex: "Iogurte natural", "Pilha"). Para sacola, taxa ou serviço use produto "".
NÃO inclua CPF nem dados do consumidor. Números com ponto decimal.`;

  async function read(imgs) {
    if (d.read) return d.read(imgs);
    const m = await getModel();
    const r = await m.generateContent([prompt(), ...imgs.map(b64 => ({ inlineData: { mimeType: 'image/jpeg', data: b64 } }))]);
    return JSON.parse(r.response.text());
  }

  // Reduz a foto (cupom longo: até 2400px no lado maior) e devolve JPEG em base64
  async function shrink(file) {
    const bmp = await createImageBitmap(file), s = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.85).split(',')[1];
  }

  /* ---------- Fotos ---------- */
  $('#compraDlg form').onsubmit = e => e.preventDefault(); // Enter num campo não fecha a conferência
  $('#compraBtn').onclick = () => { fotos = []; $('#compraFoto').click(); };
  $('#compraFoto').onchange = async e => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    try { fotos.push(...await Promise.all(files.map(shrink))); } catch (err) { return d.fail(err); }
    showFotos();
  };
  function showFotos() {
    $('#compraBody').innerHTML = `<p>${fotos.length} foto(s) do cupom.</p>
      <p class="muted">Cupom comprido? Adicione mais fotos (de cima para baixo) antes de ler. Se der, cubra o CPF.</p>
      <div class="btns"><button type="button" data-act="mais">📷 + Foto</button><button type="button" class="primary" data-act="ler">Ler cupom</button></div>`;
    if (!$('#compraDlg').open) $('#compraDlg').showModal();
  }
  async function ler() {
    $('#compraBody').innerHTML = '<p class="muted">⏳ Lendo o cupom... pode levar alguns segundos.</p>';
    try { compra = prepare(await read(fotos)); fotos = []; renderForm(); }
    catch (err) {
      console.error(err);
      $('#compraBody').innerHTML = `<p>Não consegui ler o cupom.</p><p class="muted">${esc(err.message || err)}</p>
        <div class="btns"><button type="button" data-act="ler">Tentar de novo</button></div>`;
    }
  }

  // Aplica o dicionário da casa e alinha os nomes com o catálogo
  function prepare(r) {
    const cat = new Map(app.products.map(p => [key(p), p]));
    const itens = (r.itens || []).map(i => {
      let p = aliases[key(i.nomeCupom)] ?? i.produto ?? '';
      p = cat.get(key(p)) || p;
      return { nomeCupom: i.nomeCupom || '', qtd: +i.qtd || 1, unidade: (i.unidade || 'UN').toUpperCase(), precoUnit: +i.precoUnit || 0, total: +i.total || 0, produto: p };
    });
    const forma = FORMAS.includes(r.forma) ? r.forma : '';
    return { mercado: r.mercado || '', cnpj: (r.cnpj || '').replace(/\D/g, ''), chave: (r.chave || '').replace(/\D/g, ''),
      data: /^\d{4}-\d\d-\d\d$/.test(r.data) ? r.data : new Date().toISOString().slice(0, 10), hora: r.hora || '',
      total: +r.total || 0, forma, quem: d.email(), itens };
  }

  /* ---------- Conferência ---------- */
  function renderForm() {
    const c = compra, membros = d.casa()?.membros || [d.email()];
    const soma = c.itens.reduce((s, i) => s + i.total, 0), diff = Math.abs(soma - c.total) > 0.05;
    $('#compraBody').innerHTML = `
      <div class="grid2">
        <label>Mercado<input data-f="mercado" value="${esc(c.mercado)}"></label>
        <label>Data<input data-f="data" type="date" value="${esc(c.data)}"></label>
        <label>Total<input data-f="total" inputmode="decimal" value="${c.total.toFixed(2)}"></label>
        <label>De quem<select data-f="quem">${membros.map(m => `<option value="${esc(m)}" ${m === c.quem ? 'selected' : ''}>${esc(quemNome(m))}</option>`).join('')}</select></label>
      </div>
      <div class="seg">${FORMAS.map(f => `<button type="button" data-forma="${f}" class="${f === c.forma ? 'on' : ''}">${f}</button>`).join('')}</div>
      <p class="muted ${diff ? 'warn' : ''}">${c.itens.length} itens · soma ${brl(soma)}${diff ? ` ≠ total ${brl(c.total)}: confira` : ''}</p>
      <ul class="citens">${c.itens.map((i, k) => `<li data-k="${k}">
        <small class="muted">${esc(i.nomeCupom)}</small>
        <div class="row"><input data-i="produto" list="compraProd" placeholder="Produto (vazio = não ligar)" value="${esc(i.produto)}">
          <button type="button" class="del" data-act="rm" title="Remover">✕</button></div>
        <div class="row nums"><input data-i="qtd" inputmode="decimal" value="${i.qtd}"><span>${esc(i.unidade)} ×</span>
          <input data-i="precoUnit" inputmode="decimal" value="${i.precoUnit.toFixed(2)}"><span>=</span>
          <input data-i="total" inputmode="decimal" value="${i.total.toFixed(2)}"></div></li>`).join('')}</ul>
      <datalist id="compraProd">${app.products.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
      <div class="btns"><button type="button" data-act="cancel">Cancelar</button><button type="button" class="primary" data-act="salvar">Salvar compra</button></div>`;
  }
  $('#compraBody').oninput = e => {
    const t = e.target, li = t.closest('[data-k]');
    if (t.dataset.f) compra[t.dataset.f] = t.dataset.f === 'total' ? num(t.value) : t.value;
    if (li && t.dataset.i) { const it = compra.itens[li.dataset.k]; it[t.dataset.i] = t.dataset.i === 'produto' ? t.value : num(t.value); }
  };
  $('#compraBody').onchange = $('#compraBody').oninput;
  $('#compraBody').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.forma) { compra.forma = b.dataset.forma; b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); return; }
    switch (b.dataset.act) {
      case 'mais': $('#compraFoto').click(); break;
      case 'ler': ler(); break;
      case 'rm': compra.itens.splice(+b.closest('[data-k]').dataset.k, 1); renderForm(); break;
      case 'cancel': $('#compraDlg').close(); break;
      case 'salvar': salvar(); break;
    }
  };

  async function salvar() {
    const c = compra, casaId = d.casaId();
    if (!c.forma) return app.toast('Escolha a forma de pagamento');
    c.itens.forEach(i => { i.produto = i.produto.trim(); });
    const ref = c.chave.length === 44 ? doc(db, 'casas', casaId, 'compras', c.chave) : doc(collection(db, 'casas', casaId, 'compras'));
    try {
      if (c.chave.length === 44 && (await getDoc(ref)).exists() && !confirm('Este cupom já foi registrado. Substituir?')) return;
    } catch { /* offline: grava assim mesmo */ }
    setDoc(ref, { ...c, criadoPor: d.email(), criadoEm: serverTimestamp() }).catch(d.fail);
    // aprende o dicionário (nome do cupom → produto) e o último preço de cada produto
    const al = {}, pr = {};
    for (const i of c.itens) {
      if (!i.nomeCupom) continue;
      al[key(i.nomeCupom)] = i.produto;
      if (!i.produto) continue;
      app.learn(i.produto);
      const k = key(i.produto), old = precos[k];
      if (!old || old.data <= c.data) pr[k] = { produto: i.produto, preco: i.precoUnit, unidade: i.unidade, mercado: c.mercado, data: c.data };
    }
    setDoc(doc(db, 'casas', casaId, 'meta', 'aliases'), { m: al }, { merge: true }).catch(d.fail);
    if (Object.keys(pr).length) setDoc(doc(db, 'casas', casaId, 'meta', 'precos'), { m: pr }, { merge: true }).catch(d.fail);
    $('#compraDlg').close(); app.toast(`Compra salva: ${brl(c.total)}`); compra = null;
  }

  /* ---------- Histórico ---------- */
  let hist = [];
  async function loadHist(titulo) {
    $('#histTitle').textContent = titulo;
    $('#histBody').innerHTML = '<p class="muted">Carregando...</p>'; if (!$('#histDlg').open) $('#histDlg').showModal();
    const s = await getDocs(query(collection(db, 'casas', d.casaId(), 'compras'), orderBy('data', 'desc'), limit(300)));
    hist = s.docs.map(x => ({ id: x.id, ...x.data() }));
  }
  $('#histBtn').onclick = () => loadHist('Compras').then(renderHist, d.fail);

  // Histórico de preço de um produto (toque no preço do item na lista)
  app.priceTap = name => loadHist(name).then(() => {
    const k = key(name), rows = [];
    hist.forEach(c => (c.itens || []).forEach(i => { if (key(i.produto) === k) rows.push({ ...i, data: c.data, mercado: c.mercado }); }));
    if (!rows.length) { $('#histBody').innerHTML = '<p class="muted">Nenhuma compra deste produto.</p>'; return; }
    const min = Math.min(...rows.map(r => r.precoUnit)), best = rows.find(r => r.precoUnit === min);
    const un = r => /kg/i.test(r.unidade) ? '/kg' : '';
    $('#histBody').innerHTML = `<p class="muted">Mais barato: <b>${brl(min)}${un(best)}</b> no ${esc(best.mercado)} (${dm(best.data)})</p>
      <ul class="hdet">${rows.map(r => `<li class="${r === best ? 'best' : ''}"><span>${dm(r.data)} · ${esc(r.mercado)}<br><small class="muted">${esc(r.nomeCupom)}</small></span><b>${brl(r.precoUnit)}${un(r)}</b></li>`).join('')}</ul>`;
  }, d.fail);
  function renderHist() {
    if (!hist.length) { $('#histBody').innerHTML = '<p class="muted">Nenhuma compra registrada ainda.</p>'; return; }
    const mes = {}; hist.forEach(c => { const m = c.data.slice(0, 7); mes[m] = (mes[m] || 0) + c.total; });
    $('#histBody').innerHTML = `<p class="muted">${Object.entries(mes).slice(0, 3).map(([m, v]) => `${m.slice(5)}/${m.slice(0, 4)}: <b>${brl(v)}</b>`).join(' · ')}</p>
      <ul class="hist">${hist.map((c, k) => `<li data-k="${k}"><div class="hhead"><span><b>${esc(c.mercado)}</b><br><small class="muted">${dm(c.data)} · ${esc(c.forma)} · ${esc(quemNome(c.quem))}</small></span>
        <b>${brl(c.total)}</b></div><div class="hdet hidden"><ul>${(c.itens || []).map(i => `<li><span>${esc(i.produto || i.nomeCupom)} <small class="muted">${i.qtd} ${esc(i.unidade)}</small></span><span>${brl(i.total)}</span></li>`).join('')}</ul>
        <button type="button" class="danger" data-act="delCompra">🗑️ Excluir compra</button></div></li>`).join('')}</ul>`;
  }
  $('#histBody').onclick = e => {
    const li = e.target.closest('[data-k]'); if (!li) return;
    const c = hist[li.dataset.k];
    if (e.target.closest('[data-act=delCompra]')) {
      if (!confirm(`Excluir a compra de ${brl(c.total)} em ${c.mercado}?`)) return;
      deleteDoc(doc(db, 'casas', d.casaId(), 'compras', c.id)).catch(d.fail); hist.splice(li.dataset.k, 1); renderHist();
    } else li.querySelector('.hdet').classList.toggle('hidden');
  };

  return { onCasa };
}
