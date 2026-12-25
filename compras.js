// Compras: lê o cupom (foto) ou o pedido online (print/PDF) com Gemini (Firebase AI Logic), confere e grava no grupo.
// O arquivo não é guardado e o CPF não é lido.
// Dados: grupos/{id}/compras, grupos/{id}/meta/{aliases, precos, recorrentes}.
import { renderAnalise } from './analise.js';

const MODEL = 'gemini-3.8-flash';
const FORMAS = ['Débito', 'Crédito', 'Alimentação', 'Outro'];
const CANAIS = ['Loja', 'Internet'];

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const brl = n => 'R$ ' + (+n || 0).toFixed(2).replace('.', ',');
const num = v => +String(v).replace(',', '.') || 0;
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const quemNome = e => (e || '').split('@')[0];
const hoje = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const addDias = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const diasAte = d => Math.round((Date.parse(d) - Date.parse(hoje())) / 864e5);
const formaTxt = f => f === 'Outro' ? 'PIX/Outro' : f;

// d = { fs, db, fb, cdn, app, email(), grupo(), grupoId(), fail, read? (para testes) }
export function initCompras(d) {
  const { fs, db, app } = d;
  const { doc, collection, onSnapshot, getDoc, getDocs, setDoc, deleteDoc, query, orderBy, limit, serverTimestamp, deleteField } = fs;
  const key = app.pkey;
  let aliases = {}, precos = {}, recs = {}, unsubs = [], fotos = [], compra = null, model = null;
  const meta = nome => doc(db, 'grupos', d.grupoId(), 'meta', nome);

  /* ---------- Grupo ativo ---------- */
  function onGrupo(id) {
    unsubs.forEach(u => u()); unsubs = []; aliases = {}; precos = {}; recs = {}; app.setPrices({});
    $('#comprasBar').classList.toggle('hidden', !id); $('#recBox').innerHTML = '';
    if (!id) return;
    unsubs.push(onSnapshot(meta('aliases'), s => { aliases = s.data()?.m || {}; }, d.fail));
    unsubs.push(onSnapshot(meta('precos'), s => { precos = s.data()?.m || {}; app.setPrices(precos); recCheck(); }, d.fail));
    unsubs.push(onSnapshot(meta('recorrentes'), s => { recs = s.data()?.m || {}; recCheck(); }, d.fail));
  }

  /* ---------- Gemini ---------- */
  async function getModel() {
    if (model) return model;
    const { getAI, getGenerativeModel, GoogleAIBackend, Schema: S } = await import(d.cdn + 'firebase-ai.js');
    const item = S.object({ properties: {
      nomeCupom: S.string(), qtd: S.number(), unidade: S.string(), precoUnit: S.number(), total: S.number(), produto: S.string() } });
    const schema = S.object({ properties: {
      mercado: S.string(), cnpj: S.string(), chave: S.string(), data: S.string(), hora: S.string(), total: S.number(),
      canal: S.enumString({ enum: CANAIS }), entrega: S.string(),
      forma: S.enumString({ enum: FORMAS }), itens: S.array({ items: item }) },
      optionalProperties: ['cnpj', 'chave', 'hora', 'entrega'] });
    model = getGenerativeModel(getAI(d.fb, { backend: new GoogleAIBackend() }),
      { model: MODEL, generationConfig: { responseMimeType: 'application/json', responseSchema: schema } });
    return model;
  }
  const prompt = () => `Você lê comprovantes de compra brasileiros: cupom fiscal (NFC-e) de loja física OU pedido de compra pela internet
(print de app/site, e-mail de confirmação ou PDF). Todos os arquivos são partes do MESMO comprovante, em ordem.
Devolva JSON com:
- canal: "Loja" para cupom de loja física; "Internet" para pedido online.
- mercado: nome curto e amigável da loja (ex: "Pães e Vinho", "Oba Hortifruti", "Amazon", "Growth"), não a razão social.
- cnpj do emitente (se houver); chave: os 44 dígitos da chave de acesso da NFC-e, só números (vazio se não houver).
- data (AAAA-MM-DD) e hora (HH:MM) da compra/pedido; entrega (AAAA-MM-DD) se for pedido online com previsão de entrega.
- total: valor total pago (com frete e descontos).
- forma: "Alimentação" se aparecer vale/voucher/ticket/refeição/alimentação ou bandeiras Alelo, VR, Ticket, Sodexo, Pluxee, Ben, Flash, Caju (mesmo que também apareça "débito"); senão "Débito" ou "Crédito"; "Outro" para dinheiro, PIX ou boleto.
- itens: cada produto. nomeCupom = descrição como impressa (sem código de barras). qtd e unidade (UN, KG, L...). precoUnit e total do item (com desconto, se houver).
  Junte linhas repetidas do mesmo produto com o mesmo preço unitário somando qtd e total.
  Frete vira um item com nomeCupom "Frete" e produto "".
  produto = nome genérico em português para a lista de compras. Use, se combinar, um destes nomes do catálogo: ${app.products.join(', ')}.
  Se nenhum servir, crie um nome genérico curto (ex: "Iogurte natural", "Whey protein", "Vitamina D"). Para sacola, taxa ou serviço use produto "".
NÃO inclua CPF, endereço nem dados do consumidor. Números com ponto decimal.`;

  async function read(files) {
    if (d.read) return d.read(files);
    const m = await getModel();
    const r = await m.generateContent([prompt(), ...files.map(f => ({ inlineData: { mimeType: f.mime, data: f.data } }))]);
    return JSON.parse(r.response.text());
  }

  // Foto: reduz (cupom longo: até 2400px no lado maior) para JPEG. PDF: vai como está.
  async function toPart(file) {
    if (file.type === 'application/pdf') {
      const data = await new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.onerror = ko; r.readAsDataURL(file); });
      return { mime: file.type, data };
    }
    const bmp = await createImageBitmap(file), s = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return { mime: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] };
  }

  /* ---------- Entrada: foto/PDF ou à mão ---------- */
  $('#compraDlg form').onsubmit = e => e.preventDefault(); // Enter num campo não fecha a conferência
  $('#compraBtn').onclick = () => {
    fotos = [];
    $('#compraBody').innerHTML = `<p class="muted">Foto do cupom, print ou PDF de um pedido pela internet. Ou lance os dados à mão.</p>
      <div class="btns"><button type="button" class="primary" data-act="mais">📷 Foto, print ou PDF</button><button type="button" data-act="manual">✍️ Lançar à mão</button></div>
      <div class="btns"><button type="button" data-act="cancel">Cancelar</button></div>`;
    $('#compraDlg').showModal();
  };
  $('#compraFoto').onchange = async e => {
    const files = [...e.target.files]; e.target.value = '';
    if (!files.length) return;
    try { fotos.push(...await Promise.all(files.map(toPart))); } catch (err) { return d.fail(err); }
    showFotos();
  };
  function showFotos() {
    $('#compraBody').innerHTML = `<p>${fotos.length} arquivo(s) do comprovante.</p>
      <p class="muted">Cupom comprido? Adicione mais fotos (de cima para baixo) antes de ler. Se der, cubra o CPF.</p>
      <div class="btns"><button type="button" data-act="mais">📷 + Arquivo</button><button type="button" class="primary" data-act="ler">Ler comprovante</button></div>`;
    if (!$('#compraDlg').open) $('#compraDlg').showModal();
  }
  async function ler() {
    $('#compraBody').innerHTML = '<p class="muted">⏳ Lendo... pode levar alguns segundos.</p>';
    try { compra = prepare(await read(fotos)); fotos = []; renderForm(); }
    catch (err) {
      console.error(err);
      $('#compraBody').innerHTML = `<p>Não consegui ler o comprovante.</p><p class="muted">${esc(err.message || err)}</p>
        <div class="btns"><button type="button" data-act="ler">Tentar de novo</button><button type="button" data-act="manual">✍️ Lançar à mão</button></div>`;
    }
  }

  // Aplica o dicionário do grupo e alinha os nomes com o catálogo
  const novoItem = () => ({ nomeCupom: '', qtd: 1, unidade: 'UN', precoUnit: 0, total: 0, produto: '' });
  function prepare(r) {
    const cat = new Map(app.products.map(p => [key(p), p]));
    const itens = (r.itens || []).map(i => {
      let p = aliases[key(i.nomeCupom)] ?? i.produto ?? '';
      p = cat.get(key(p)) || p;
      return { nomeCupom: i.nomeCupom || '', qtd: +i.qtd || 1, unidade: (i.unidade || 'UN').toUpperCase(), precoUnit: +i.precoUnit || 0, total: +i.total || 0, produto: p };
    });
    const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s || '');
    return { canal: CANAIS.includes(r.canal) ? r.canal : 'Loja', mercado: r.mercado || '', cnpj: (r.cnpj || '').replace(/\D/g, ''),
      chave: (r.chave || '').replace(/\D/g, ''), data: isDate(r.data) ? r.data : hoje(), hora: r.hora || '',
      entrega: isDate(r.entrega) ? r.entrega : '', total: +r.total || 0, forma: FORMAS.includes(r.forma) ? r.forma : '', quem: d.email(), itens };
  }

  /* ---------- Conferência ---------- */
  const seg = (attr, opts, cur, txt = x => x) => `<div class="seg">${opts.map(f => `<button type="button" data-${attr}="${f}" class="${f === cur ? 'on' : ''}">${txt(f)}</button>`).join('')}</div>`;
  function renderForm() {
    const c = compra, membros = d.grupo()?.membros || [d.email()];
    const soma = c.itens.reduce((s, i) => s + i.total, 0), diff = c.itens.length && c.total > 0 && Math.abs(soma - c.total) > 0.05;
    $('#compraBody').innerHTML = `
      ${seg('canal', CANAIS, c.canal, x => x === 'Loja' ? '🏪 Loja' : '🌐 Internet')}
      <div class="grid2">
        <label>${c.canal === 'Internet' ? 'Loja/site' : 'Mercado'}<input data-f="mercado" value="${esc(c.mercado)}"></label>
        <label>Data<input data-f="data" type="date" value="${esc(c.data)}"></label>
        <label>Total<input data-f="total" inputmode="decimal" value="${c.total.toFixed(2)}"></label>
        <label>De quem<select data-f="quem">${membros.map(m => `<option value="${esc(m)}" ${m === c.quem ? 'selected' : ''}>${esc(quemNome(m))}</option>`).join('')}</select></label>
        ${c.canal === 'Internet' ? `<label>Entrega<input data-f="entrega" type="date" value="${esc(c.entrega)}"></label>` : ''}
      </div>
      ${seg('forma', FORMAS, c.forma, formaTxt)}
      <p class="muted ${diff ? 'warn' : ''}">${c.itens.length} itens · soma ${brl(soma)}${diff ? ` ≠ total ${brl(c.total)}: confira` : ''}</p>
      <ul class="citens">${c.itens.map((i, k) => `<li data-k="${k}">
        <input data-i="nomeCupom" class="cupom" placeholder="Descrição (como no comprovante)" value="${esc(i.nomeCupom)}">
        <div class="row"><input data-i="produto" list="compraProd" placeholder="Produto (vazio = não ligar)" value="${esc(i.produto)}">
          <button type="button" class="del" data-act="rm" title="Remover">✕</button></div>
        <div class="row nums"><input data-i="qtd" inputmode="decimal" value="${i.qtd}"><input data-i="unidade" class="un" value="${esc(i.unidade)}"><span>×</span>
          <input data-i="precoUnit" inputmode="decimal" value="${i.precoUnit.toFixed(2)}"><span>=</span>
          <input data-i="total" inputmode="decimal" value="${i.total.toFixed(2)}"></div></li>`).join('')}</ul>
      <datalist id="compraProd">${app.products.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
      <div class="btns"><button type="button" data-act="addItem">+ Item</button></div>
      <div class="btns foot"><button type="button" data-act="cancel">Cancelar</button><button type="button" class="primary" data-act="salvar">Salvar compra</button></div>`;
  }
  const TXT = ['produto', 'nomeCupom', 'unidade'];
  $('#compraBody').oninput = e => {
    const t = e.target, li = t.closest('[data-k]');
    if (t.dataset.f) compra[t.dataset.f] = t.dataset.f === 'total' ? num(t.value) : t.value;
    if (li && t.dataset.i) {
      const it = compra.itens[li.dataset.k], f = t.dataset.i;
      it[f] = TXT.includes(f) ? t.value : num(t.value);
      if (f === 'qtd' || f === 'precoUnit') { it.total = +(it.qtd * it.precoUnit).toFixed(2); li.querySelector('[data-i=total]').value = it.total.toFixed(2); }
    }
  };
  $('#compraBody').onchange = $('#compraBody').oninput;
  $('#compraBody').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.forma) { compra.forma = b.dataset.forma; b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); return; }
    if (b.dataset.canal) { compra.canal = b.dataset.canal; renderForm(); return; }
    switch (b.dataset.act) {
      case 'mais': $('#compraFoto').click(); break;
      case 'ler': ler(); break;
      case 'manual': compra = prepare({ itens: [novoItem()] }); renderForm(); break;
      case 'addItem': compra.itens.push(novoItem()); renderForm(); $('#compraBody .citens li:last-child input').focus(); break;
      case 'rm': compra.itens.splice(+b.closest('[data-k]').dataset.k, 1); renderForm(); break;
      case 'cancel': $('#compraDlg').close(); break;
      case 'salvar': salvar(); break;
    }
  };

  async function salvar() {
    const c = compra, grupoId = d.grupoId();
    if (!c.forma) return app.toast('Escolha a forma de pagamento');
    if (!c.mercado.trim()) return app.toast('Informe o mercado ou a loja');
    c.itens = c.itens.filter(i => i.nomeCupom.trim() || i.produto.trim());
    c.itens.forEach(i => { i.produto = i.produto.trim(); i.nomeCupom = i.nomeCupom.trim() || i.produto; });
    if (!c.total) c.total = +c.itens.reduce((s, i) => s + i.total, 0).toFixed(2);
    if (c.canal !== 'Internet') c.entrega = '';
    const ref = c.chave.length === 44 ? doc(db, 'grupos', grupoId, 'compras', c.chave) : doc(collection(db, 'grupos', grupoId, 'compras'));
    try {
      if (c.chave.length === 44 && (await getDoc(ref)).exists() && !confirm('Este cupom já foi registrado. Substituir?')) return;
    } catch { /* offline: grava assim mesmo */ }
    setDoc(ref, { ...c, criadoPor: d.email(), criadoEm: serverTimestamp() }).catch(d.fail);
    // aprende o dicionário (nome do cupom → produto) e o último preço de cada produto
    const al = {}, pr = {};
    for (const i of c.itens) {
      if (i.nomeCupom) al[key(i.nomeCupom)] = i.produto;
      if (!i.produto) continue;
      app.learn(i.produto);
      const k = key(i.produto), old = precos[k];
      if (!old || old.data <= c.data) pr[k] = { produto: i.produto, preco: i.precoUnit, unidade: i.unidade, mercado: c.mercado, data: c.data };
    }
    setDoc(meta('aliases'), { m: al }, { merge: true }).catch(d.fail);
    if (Object.keys(pr).length) setDoc(meta('precos'), { m: pr }, { merge: true }).catch(d.fail);
    $('#compraDlg').close(); app.toast(`Compra salva: ${brl(c.total)}`); compra = null;
  }

  /* ---------- Renomear produto (editar item da lista) ---------- */
  app.temRegistro = name => !!(precos[key(name)] || recs[key(name)]);
  // Lê todas as compras do servidor (o cache pode estar incompleto) e devolve a função que grava a troca de nome:
  // compras, dicionário do cupom, último preço e recorrência. Se o novo nome já tem registros, junta.
  app.renomearRegistros = async (de, para) => {
    const a = key(de), b = key(para), gid = d.grupoId();
    const snap = await fs.getDocsFromServer(collection(db, 'grupos', gid, 'compras'));
    return () => {
      const ops = [];
      snap.docs.forEach(x => {
        const itens = x.data().itens || [];
        if (itens.some(i => key(i.produto) === a)) ops.push([x.ref, { itens: itens.map(i => key(i.produto) === a ? { ...i, produto: para } : i) }]);
      });
      const al = Object.fromEntries(Object.entries(aliases).filter(([, p]) => key(p) === a).map(([k]) => [k, para]));
      if (Object.keys(al).length) ops.push([meta('aliases'), { m: al }]);
      const mover = (nome, m, junta) => {
        if (!m[a]) return;
        const novo = { ...(a !== b && m[b] ? junta(m[a], m[b]) : m[a]), produto: para };
        ops.push([meta(nome), { m: { [b]: novo, ...(a !== b && { [a]: deleteField() }) } }]);
      };
      mover('precos', precos, (x, y) => x.data > y.data ? x : y);
      mover('recorrentes', recs, (x, y) => y);
      for (let i = 0; i < ops.length; i += 450) {
        const lote = fs.writeBatch(db);
        ops.slice(i, i + 450).forEach(([ref, val]) => lote.set(ref, val, { merge: true }));
        lote.commit().catch(d.fail);
      }
    };
  };

  /* ---------- Histórico ---------- */
  let hist = [];
  async function loadHist(titulo, dlg = '#histDlg') {
    if (dlg === '#histDlg') $('#histTitle').textContent = titulo;
    const body = $(dlg + ' .body'); body.innerHTML = '<p class="muted">Carregando...</p>';
    if (!$(dlg).open) $(dlg).showModal();
    const s = await getDocs(query(collection(db, 'grupos', d.grupoId(), 'compras'), orderBy('data', 'desc'), limit(1000)));
    hist = s.docs.map(x => ({ id: x.id, ...x.data() }));
  }
  $('#histBtn').onclick = () => loadHist('Compras').then(renderHist, d.fail);
  $('#anaBtn').onclick = () => loadHist('', '#anaDlg').then(() =>
    renderAnalise($('#anaBody'), hist, { catOf: app.catOf, membros: d.grupo()?.membros || [], quemNome, formaTxt }), d.fail);

  function renderHist() {
    if (!hist.length) { $('#histBody').innerHTML = '<p class="muted">Nenhuma compra registrada ainda.</p>'; return; }
    const mes = {}; hist.forEach(c => { const m = c.data.slice(0, 7); mes[m] = (mes[m] || 0) + c.total; });
    $('#histBody').innerHTML = `<p class="muted">${Object.entries(mes).slice(0, 3).map(([m, v]) => `${m.slice(5)}/${m.slice(0, 4)}: <b>${brl(v)}</b>`).join(' · ')}</p>
      <ul class="hist">${hist.slice(0, 100).map((c, k) => `<li data-k="${k}"><div class="hhead"><span><b>${c.canal === 'Internet' ? '🌐 ' : ''}${esc(c.mercado)}</b><br><small class="muted">${dm(c.data)} · ${esc(formaTxt(c.forma))} · ${esc(quemNome(c.quem))}</small></span>
        <b>${brl(c.total)}</b></div><div class="hdet hidden"><ul>${(c.itens || []).map(i => `<li><span>${esc(i.produto || i.nomeCupom)} <small class="muted">${i.qtd} ${esc(i.unidade)}</small></span><span>${brl(i.total)}</span></li>`).join('')}</ul>
        <button type="button" class="danger" data-act="delCompra">🗑️ Excluir compra</button></div></li>`).join('')}</ul>`;
  }

  // Histórico de preço de um produto (toque no preço do item na lista) + recorrência
  let prodAtual = null;
  app.priceTap = name => loadHist(name).then(() => { prodAtual = name; renderProd(); }, d.fail);
  function renderProd() {
    const name = prodAtual, k = key(name), rows = [];
    hist.forEach(c => (c.itens || []).forEach(i => { if (key(i.produto) === k) rows.push({ ...i, data: c.data, mercado: c.mercado }); }));
    const r = recs[k], ult = precos[k]?.data, grupos = app.listasCompra;
    const gsel = r?.lista || grupos.find(g => g.id === app.current)?.id || grupos[0]?.id;
    let h = `<div class="rec"><label>🔁 Comprar de novo a cada <input id="recDias" inputmode="numeric" value="${r?.dias || ''}" placeholder="—"> dias</label>
      ${grupos.length ? `<label>e pôr na lista <select id="recGrupo">${grupos.map(g => `<option value="${g.id}" ${g.id === gsel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : ''}
      <div class="btns"><button type="button" class="primary" data-act="recSave">Salvar</button>${r ? '<button type="button" data-act="recDel">Parar</button>' : ''}</div>
      ${r && ult ? `<p class="muted">Última compra ${dm(ult)}; próxima por volta de ${dm(addDias(ult, r.dias))}.</p>` : ''}</div>`;
    if (!rows.length) h += '<p class="muted">Nenhuma compra deste produto.</p>';
    else {
      const min = Math.min(...rows.map(r => r.precoUnit)), best = rows.find(r => r.precoUnit === min);
      const un = r => /kg/i.test(r.unidade) ? '/kg' : '';
      h += `<p class="muted">Mais barato: <b>${brl(min)}${un(best)}</b> no ${esc(best.mercado)} (${dm(best.data)})</p>
        <ul class="hdet">${rows.map(r => `<li class="${r === best ? 'best' : ''}"><span>${dm(r.data)} · ${esc(r.mercado)}<br><small class="muted">${esc(r.nomeCupom)}</small></span><b>${brl(r.precoUnit)}${un(r)}</b></li>`).join('')}</ul>`;
    }
    $('#histBody').innerHTML = h;
  }

  $('#histBody').onclick = e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'recSave') {
      const dias = parseInt($('#recDias').value, 10); if (!(dias > 0)) return app.toast('Informe os dias');
      const k = key(prodAtual), r = { produto: prodAtual, dias, lista: $('#recGrupo')?.value || '', addedFor: recs[k]?.addedFor || '' };
      recs[k] = r; setDoc(meta('recorrentes'), { m: { [k]: r } }, { merge: true }).catch(d.fail); renderProd(); recCheck(); return;
    }
    if (act === 'recDel') {
      const k = key(prodAtual); delete recs[k];
      setDoc(meta('recorrentes'), { m: { [k]: deleteField() } }, { merge: true }).catch(d.fail); renderProd(); recCheck(); return;
    }
    const li = e.target.closest('.hist > li'); if (!li) return;
    const c = hist[li.dataset.k];
    if (act === 'delCompra') {
      if (!confirm(`Excluir a compra de ${brl(c.total)} em ${c.mercado}?`)) return;
      deleteDoc(doc(db, 'grupos', d.grupoId(), 'compras', c.id)).catch(d.fail); hist.splice(li.dataset.k, 1); renderHist();
    } else li.querySelector('.hdet').classList.toggle('hidden');
  };

  /* ---------- Recorrentes: aviso na tela inicial e item automático na lista ---------- */
  function recCheck() {
    const box = $('#recBox'), grupos = app.listasCompra, list = [];
    for (const [k, r] of Object.entries(recs)) {
      const ult = precos[k]?.data; if (!ult) continue;
      const prox = addDias(ult, r.dias), falta = diasAte(prox);
      list.push({ k, r, prox, falta });
      // faltando 3 dias ou menos: põe na lista uma vez por ciclo
      if (falta <= 3 && r.addedFor !== ult && grupos.some(g => g.id === r.lista)) {
        if (app.addTo(r.lista, r.produto)) app.toast(`🔁 ${r.produto} entrou na lista`);
        r.addedFor = ult; setDoc(meta('recorrentes'), { m: { [k]: { addedFor: ult } } }, { merge: true }).catch(d.fail);
      }
    }
    list.sort((a, b) => a.falta - b.falta);
    box.innerHTML = list.length ? `<h3>🔁 Recorrentes</h3><ul class="reclist">${list.map(x => `<li data-p="${esc(x.r.produto)}" class="${x.falta <= 7 ? 'soon' : ''}">
      <span>${esc(x.r.produto)}</span><small>${x.falta < 0 ? `atrasado ${-x.falta} d` : x.falta === 0 ? 'hoje' : `em ${x.falta} d`} · ${brl(precos[x.k]?.preco)} no ${esc(precos[x.k]?.mercado)}</small></li>`).join('')}</ul>` : '';
  }
  $('#recBox').onclick = e => { const li = e.target.closest('[data-p]'); if (li) app.priceTap(li.dataset.p); };
  app.afterData = recCheck;

  return { onGrupo };
}
