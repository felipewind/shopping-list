// Análise das compras: filtros + barras simples (sem biblioteca). Tudo calculado no aparelho.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const brl = n => 'R$ ' + (+n || 0).toFixed(2).replace('.', ',');
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const mesTxt = m => MESES[+m.slice(5) - 1] + '/' + m.slice(2, 4);
const PERIODOS = [['1', 'Este mês'], ['3', '3 meses'], ['12', '12 meses'], ['0', 'Tudo']];

export function renderAnalise(el, hist, o) {
  const f = { per: '3', forma: '', quem: '', canal: '' };
  const sel = (k, opts) => `<select data-k="${k}">${opts.map(([v, t]) => `<option value="${esc(v)}" ${f[k] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const formas = [...new Set(hist.map(c => c.forma).filter(Boolean))];
  const membros = [...new Set([...o.membros, ...hist.map(c => c.quem).filter(Boolean)])];

  function draw() {
    const now = new Date(), ini = f.per === '0' ? '' :
      new Date(now.getFullYear(), now.getMonth() - (+f.per - 1), 1).toISOString().slice(0, 7);
    const cs = hist.filter(c => (!ini || c.data.slice(0, 7) >= ini) && (!f.forma || c.forma === f.forma)
      && (!f.quem || c.quem === f.quem) && (!f.canal || (c.canal || 'Loja') === f.canal));
    const total = cs.reduce((s, c) => s + c.total, 0);
    const soma = (fn, src = cs, val = c => c.total) => { const m = {}; src.forEach(x => { const k = fn(x); m[k] = (m[k] || 0) + val(x); }); return m; };
    const itens = cs.flatMap(c => (c.itens || []).map(i => ({ ...i, data: c.data, mercado: c.mercado })));
    const catDe = i => i.produto ? o.catOf(i.produto) : /frete/i.test(i.nomeCupom) ? '🚚 Frete' : '📦 Outros';

    // maiores altas: primeira x última compra do mesmo produto e unidade no período
    const porProd = {};
    [...itens].sort((a, b) => a.data < b.data ? -1 : 1).forEach(i => {
      if (!i.produto || !i.precoUnit) return;
      const k = i.produto + '|' + i.unidade; (porProd[k] ||= []).push(i);
    });
    const altas = Object.values(porProd).filter(l => l.length > 1).map(l => ({ p: l[0].produto, de: l[0].precoUnit, para: l[l.length - 1].precoUnit }))
      .map(x => ({ ...x, pct: x.para / x.de - 1 })).filter(x => x.pct > 0.005).sort((a, b) => b.pct - a.pct).slice(0, 8);

    el.innerHTML = `<div class="filtros">${sel('per', PERIODOS)}${sel('canal', [['', 'Loja e internet'], ['Loja', '🏪 Loja'], ['Internet', '🌐 Internet']])}
        ${sel('forma', [['', 'Toda forma'], ...formas.map(x => [x, o.formaTxt(x)])])}${sel('quem', [['', 'Todos'], ...membros.map(m => [m, o.quemNome(m)])])}</div>
      <div class="kpis"><div><b>${brl(total)}</b><small>gasto</small></div><div><b>${cs.length}</b><small>compras</small></div>
        <div><b>${brl(cs.length ? total / cs.length : 0)}</b><small>por compra</small></div></div>
      <div class="anares">${!cs.length ? '<p class="muted">Nenhuma compra neste filtro.</p>' : [
        bars('Por mês', soma(c => c.data.slice(0, 7)), { ordem: 'chave', rot: mesTxt }),
        bars('Por categoria', soma(catDe, itens)),
        bars('Por mercado / loja', soma(c => c.mercado || '?')),
        bars('Por forma de pagamento', soma(c => o.formaTxt(c.forma || '?'))),
        bars('Por pessoa', soma(c => o.quemNome(c.quem))),
        bars('Produtos que mais pesam', soma(i => i.produto, itens.filter(i => i.produto)), { max: 10 }),
        altas.length ? `<h3>Maiores altas de preço</h3><ul class="altas">${altas.map(x => `<li><span>${esc(x.p)}</span>
          <small>${brl(x.de)} → ${brl(x.para)}</small><b class="warn">+${Math.round(x.pct * 100)}%</b></li>`).join('')}</ul>` : '',
      ].join('')}</div>`;
  }

  // barras horizontais com rótulo e valor
  function bars(titulo, m, { ordem, rot = x => x, max = 12 } = {}) {
    let e = Object.entries(m);
    e = ordem === 'chave' ? e.sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-max) : e.sort((a, b) => b[1] - a[1]).slice(0, max);
    if (!e.length) return '';
    const top = Math.max(...e.map(x => x[1])), tot = e.reduce((s, x) => s + x[1], 0);
    return `<h3>${titulo}</h3><ul class="bars">${e.map(([k, v]) => `<li><div><span>${esc(rot(k))}</span><b>${brl(v)}${ordem ? '' : ` <small>${Math.round(v / tot * 100)}%</small>`}</b></div>
      <i style="width:${Math.max(2, v / top * 100)}%"></i></li>`).join('')}</ul>`;
  }

  el.onchange = e => { const k = e.target.dataset.k; if (k) { f[k] = e.target.value; draw(); } };
  draw();
}
