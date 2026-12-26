// Samdei Check demo page. Uses the samdei-check TypeScript package (compiled ES modules in ./lib).
import { Lexicon, Checker, Session, VERSION } from './lib/index.js';

{
  const $ = (id) => document.getElementById(id);
  const ta = $('ta'), bd = $('bd'), list = $('list');

  const EXAMPLES = [
    { name: 'Sample: everyday sentences', text: 'ចង់ទោលេងអង្គវត្តដែឆ្នាំថ្មីនេះ។ ខ្ញុំទិញសៀវភៅសំរាប់ប្អូន។ សូមអរគុណ ។' },
    { name: 'Typing slips', text: 'ខ្ញុំចង៉រៀនធ្វើម្ហូបខ្មែរ។ ករសួងកំពុងរៀបចំផែនការថ្មី។ យើងត្រូវទៅមន្ទីរពេទយឥឡូវនេះ។' },
    { name: 'Spelling confusions', text: 'ក្រសួងអប់រំបានអនុម័តសំណើរ ដើម្បីសាងសង់អគារសិក្សាថ្មី។ ប្រទេសកាំពុជាមានប្រវត្តិសាស្ត្រដ៏យូរលង់។ អែកសារទាំងនេះត្រូវរក្សាទុកនៅក្នុងទូដែក។' },
    { name: 'Characters typed out of order', text: 'សិស្សរៀនភាសាែខ្មរនៅសាលា។ កម្មវិធីនឹងច់ាបផ្ដើមក្នុងពេលឆាប់ៗនេះ។ សី្របានទិញអាវថ្មីមួយ។' },
    { name: 'Real-word errors (Thorough)', text: 'ខ្ញុំក៏ចូលចិត្តម្ហូបខ្មែរដែល។ ចង់ទោលេងជាមួយមិត្តភក្ដិ។', mode: 'thorough' },
    { name: 'Spacing', text: 'សូមអរគុណ ។  ជួបគ្នាថ្ងៃស្អែក ។' },
  ];
  const TYPE = {
    spelling: { label: 'Spelling', color: 'var(--red)' },
    spacing: { label: 'Spacing', color: 'var(--sp)' },
    text_form: { label: 'Text form', color: 'var(--tf)' },
  };

  let lex = null, ctxPairs = {}, checker = null, session = null;
  let mode = 'standard', suggestions = [], active = -1;
  const ignored = new Set();
  let history = [], hIdx = -1;
  let settings = { live: true, typing: true, ctx: true };
  try { Object.assign(settings, JSON.parse(localStorage.getItem('samdei-check:settings') || '{}')); } catch (e) { /* storage unavailable */ }
  const saveSettings = () => { try { localStorage.setItem('samdei-check:settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } };

  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const toastEl = $('toast');
  let toastT = 0;
  const toast = (msg) => { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), 1600); };
  const keyOf = (s) => s.type + '|' + s.original + '|' + s.replacements[0];

  // ---------- hero graphic: checkered squares along a wave ----------
  {
    const svg = $('wave');
    const cols = 29, rows = 9, size = 11, gap = 2;
    let out = '';
    for (let c = 0; c < cols; c++) {
      const mid = 4 + 2.6 * Math.sin(c / 4.2) + 0.8 * Math.sin(c / 1.7);
      for (let r = 0; r < rows; r++) {
        const d = Math.abs(r - mid);
        if (d > 2.2 || (c + r) % 2) continue;
        const op = (1 - d / 2.6).toFixed(2);
        const red = c === 21 && r === Math.round(mid);
        out += `<rect x="${c * (size + gap) + 2}" y="${r * (size + gap) + 2}" width="${size}" height="${size}" rx="2" fill="${red ? '#e5484d' : 'var(--blue)'}" opacity="${red ? 1 : op}"/>`;
      }
    }
    svg.innerHTML = out;
  }

  // ---------- examples ----------
  $('examples').innerHTML += EXAMPLES.map((e, i) => `<option value="${i}">${esc(e.name)}</option>`).join('');

  // ---------- rendering ----------
  function renderMarks() {
    const t = ta.value;
    let html = '', last = 0;
    suggestions.forEach((s, i) => {
      if (s.start < last) return;
      html += esc(t.slice(last, s.start));
      html += `<mark class="${s.type}${i === active ? ' on' : ''}">${esc(t.slice(s.start, s.end))}</mark>`;
      last = s.end;
    });
    bd.innerHTML = html + esc(t.slice(last)) + '\n ';
    bd.scrollTop = ta.scrollTop;
  }

  function label(s) {
    if (s.type === 'spacing') return s.kind === 'double_space' ? ['Double space', 'Single space'] : ['Space', 'Remove'];
    if (s.kind === 'invisible') return ['Invisible character', 'Remove'];
    if (s.kind === 'order') return [s.original, s.replacements[0]];
    return [s.original, s.replacements[0]];
  }
  const repLabel = (s, r) => (s.type === 'spacing' ? (r === '' ? 'Remove' : 'Single space') : s.kind === 'invisible' ? 'Remove' : r);

  function renderList() {
    $('badge').textContent = suggestions.length;
    $('count').textContent = `${suggestions.length} suggestion${suggestions.length === 1 ? '' : 's'}`;
    $('pos').textContent = suggestions.length ? `${active + 1} / ${suggestions.length}` : '0 / 0';
    $('prev').disabled = $('next').disabled = suggestions.length < 2;
    if (!suggestions.length) {
      list.innerHTML = `<div class="empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg>${ta.value.trim() ? 'No suggestions. Looks good.' : 'Type or paste text to check it.'}</div>`;
      return;
    }
    list.innerHTML = suggestions.map((s, i) => {
      const t = TYPE[s.type];
      const [a, b] = label(s);
      const kindNote = s.type === 'spelling' ? ` · ${esc(s.message)}` : s.kind === 'order' ? ' · Character order' : '';
      const reps = s.replacements.map((r, k) => `<button type="button" class="chip${k === 0 ? ' top' : ''}" data-rep="${k}">${esc(repLabel(s, r))}</button>`).join('');
      return `<div class="item${i === active ? ' on' : ''}" data-i="${i}">
        <button type="button" class="sel" aria-expanded="${i === active}"><div class="kind"><i class="dot-${s.type}"></i>${t.label}${kindNote}</div>
        <div class="pair"><s>${esc(a)}</s><span class="arrow">→</span><b>${esc(b)}</b></div></button>
        <div class="more"><p>Choose a suggestion to replace the highlight.</p><div class="reps">${reps}</div><button type="button" class="ignore">Ignore</button></div>
      </div>`;
    }).join('');
  }

  function setActive(i, scroll) {
    active = i;
    renderMarks();
    renderList();
    if (scroll && i >= 0) {
      const el = list.querySelector(`.item[data-i="${i}"]`);
      if (el) list.scrollTop = el.offsetTop - list.offsetTop - 10;
    }
  }

  function checkNow() {
    if (!checker) return;
    const t = ta.value;
    suggestions = checker.check(t, mode).filter((s) => !ignored.has(keyOf(s)));
    if (active >= suggestions.length) active = suggestions.length - 1;
    if (active < 0 && suggestions.length) active = 0;
    $('chars').textContent = `${Array.from(t).length} characters`;
    renderMarks();
    renderList();
    updateTyping();
  }

  // ---------- history ----------
  function pushHistory() {
    const t = ta.value;
    if (history[hIdx] === t) return;
    history = history.slice(0, hIdx + 1);
    history.push(t);
    if (history.length > 100) history.shift();
    hIdx = history.length - 1;
    updateHistoryButtons();
  }
  function updateHistoryButtons() { $('undo').disabled = hIdx <= 0; $('redo').disabled = hIdx >= history.length - 1; }
  function setText(t, record = true) {
    ta.value = t;
    if (record) pushHistory();
    checkNow();
  }

  // ---------- typing candidates ----------
  function updateTyping() {
    const box = $('typing');
    const hint = (msg) => { box.innerHTML = `<small>While typing</small><span class="status">${esc(msg)}</span>`; };
    if (!settings.typing) { box.hidden = true; return; }
    box.hidden = false;
    if (!session) return hint('Loading dictionary…');
    const pos = ta.selectionStart;
    if (document.activeElement !== ta || pos !== ta.selectionEnd) return hint('Word candidates appear here as you type.');
    session.mode = mode;
    const st = session.setText(ta.value.slice(0, pos));
    if (!st.current || !st.current.candidates.length) return hint('Start typing a Khmer word.');
    const cur = st.current;
    box.innerHTML = '<small>While typing</small>' + cur.candidates.map((c, k) =>
      `<button type="button" class="chip${k === 0 ? ' top' : ''}" data-start="${cur.start}" data-text="${esc(c.text)}" title="${esc(c.tag)}">${esc(c.text)}</button>`).join('');
  }

  $('typing').addEventListener('mousedown', (e) => { if (e.target.closest('.chip')) e.preventDefault(); });
  $('typing').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    const start = +b.dataset.start, pos = ta.selectionStart, text = b.dataset.text;
    const t = ta.value;
    ta.value = t.slice(0, start) + text + t.slice(pos);
    const caret = start + text.length;
    ta.setSelectionRange(caret, caret);
    ta.focus();
    pushHistory();
    checkNow();
  });

  // ---------- events ----------
  let checkT = 0, histT = 0, typeT = 0;
  ta.addEventListener('input', () => {
    $('chars').textContent = `${Array.from(ta.value).length} characters`;
    if (suggestions.length) { suggestions = []; active = -1; renderMarks(); }
    clearTimeout(histT); histT = setTimeout(pushHistory, 700);
    clearTimeout(typeT); typeT = setTimeout(updateTyping, 90);
    if (settings.live) { clearTimeout(checkT); checkT = setTimeout(checkNow, 350); }
  });
  ta.addEventListener('scroll', () => { bd.scrollTop = ta.scrollTop; });
  const caretMoved = () => {
    clearTimeout(typeT); typeT = setTimeout(updateTyping, 60);
    const p = ta.selectionStart;
    const i = suggestions.findIndex((s) => p >= s.start && p <= s.end);
    if (i >= 0 && i !== active) setActive(i, true);
  };
  ta.addEventListener('click', caretMoved);
  ta.addEventListener('keyup', (e) => { if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') caretMoved(); });
  ta.addEventListener('blur', () => setTimeout(updateTyping, 120));

  list.addEventListener('click', (e) => {
    const item = e.target.closest('.item');
    if (!item) return;
    const i = +item.dataset.i;
    const s = suggestions[i];
    const chip = e.target.closest('.chip');
    if (chip) {
      const rep = s.replacements[+chip.dataset.rep];
      ta.value = ta.value.slice(0, s.start) + rep + ta.value.slice(s.end);
      pushHistory();
      checkNow();
      if (suggestions.length) setActive(Math.min(i, suggestions.length - 1), true);
      return;
    }
    if (e.target.closest('.ignore')) {
      ignored.add(keyOf(s));
      checkNow();
      return;
    }
    if (e.target.closest('.sel')) setActive(i === active ? -1 : i, false);
  });

  $('prev').addEventListener('click', () => suggestions.length && setActive((active - 1 + suggestions.length) % suggestions.length, true));
  $('next').addEventListener('click', () => suggestions.length && setActive((active + 1) % suggestions.length, true));

  function setMode(m) {
    mode = m;
    $('mStd').setAttribute('aria-pressed', String(m === 'standard'));
    $('mThr').setAttribute('aria-pressed', String(m === 'thorough'));
    checkNow();
  }
  $('mStd').addEventListener('click', () => setMode('standard'));
  $('mThr').addEventListener('click', () => setMode('thorough'));

  $('examples').addEventListener('change', (e) => {
    const ex = EXAMPLES[+e.target.value];
    e.target.value = '';
    if (!ex) return;
    ignored.clear();
    active = -1;
    if (ex.mode) setMode(ex.mode);
    setText(ex.text);
  });

  $('undo').addEventListener('click', () => { if (hIdx > 0) { hIdx--; ta.value = history[hIdx]; updateHistoryButtons(); checkNow(); } });
  $('redo').addEventListener('click', () => { if (hIdx < history.length - 1) { hIdx++; ta.value = history[hIdx]; updateHistoryButtons(); checkNow(); } });
  $('copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(ta.value); toast('Copied'); } catch (e) { ta.select(); toast('Copy was blocked. The text is selected; press Ctrl+C.'); }
  });
  $('clear').addEventListener('click', () => { ignored.clear(); active = -1; setText(''); ta.focus(); });
  $('checkBtn').addEventListener('click', () => { checkNow(); if (suggestions.length) setActive(0, true); });

  // dialogs
  for (const [btn, dlg] of [['howBtn', 'howDlg'], ['setBtn', 'setDlg'], ['licBtn', 'licDlg']]) {
    $(btn).addEventListener('click', () => $(dlg).showModal());
  }
  document.querySelectorAll('dialog').forEach((d) => {
    d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  });
  $('optLive').checked = settings.live;
  $('optTyping').checked = settings.typing;
  $('optCtx').checked = settings.ctx;
  $('optLive').addEventListener('change', (e) => { settings.live = e.target.checked; saveSettings(); });
  $('optTyping').addEventListener('change', (e) => { settings.typing = e.target.checked; saveSettings(); updateTyping(); });
  $('optCtx').addEventListener('change', (e) => {
    settings.ctx = e.target.checked; saveSettings();
    if (lex) { lex.pairs = settings.ctx ? ctxPairs : {}; makeChecker(); checkNow(); }
  });

  // ---------- loading ----------
  async function fetchJSON(url, onBytes) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    if (!res.body || !res.body.getReader) return res.json();
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onBytes(value.length);
    }
    const buf = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    return JSON.parse(new TextDecoder().decode(buf));
  }

  function makeChecker() {
    checker = new Checker(lex, mode);
    session = new Session(checker, mode, 6);
  }

  async function load() {
    const btn = $('checkBtn');
    let bytes = 0;
    const onBytes = (n) => { bytes += n; btn.textContent = `Loading dictionary… ${(bytes / 1048576).toFixed(1)} MB`; };
    try {
      const [core, ctx] = await Promise.all([fetchJSON('km-core.json', onBytes), fetchJSON('km-context.json', onBytes)]);
      ctxPairs = ctx.pairs;
      lex = new Lexicon(core, ctx);
      if (!settings.ctx) lex.pairs = {};
      makeChecker();
      const L = lex.licenses || [];
      $('licList').innerHTML = L.map(() => '<li><b></b><span></span></li>').join('');
      $('licList').querySelectorAll('li').forEach((li, i) => {
        li.querySelector('b').textContent = L[i].part;
        li.querySelector('span').textContent = `${L[i].source}. ${L[i].terms}.`;
      });
      $('ver').textContent = `v${VERSION} prototype · ${lex.words.length.toLocaleString()} words`;
      btn.textContent = 'Check text';
      btn.disabled = false;
      checkNow();
    } catch (err) {
      btn.textContent = 'Could not load';
      toast(String(err.message || err));
    }
  }

  // ---------- start ----------
  function start(d) {
    const data = d || {};
    ta.value = typeof data.text === 'string' ? data.text : EXAMPLES[0].text;
    if (data.mode === 'thorough' || data.mode === 'standard') setMode(data.mode);
    pushHistory();
    $('chars').textContent = `${Array.from(ta.value).length} characters`;
    renderMarks();
    renderList();
    updateTyping();
    load();
  }
  start();
}
