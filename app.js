/* Last Cram – main app: files, OpenRouter, explanation, worksheet, saved kits */
(() => {
  'use strict';

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = (s) => DOMPurify.sanitize(marked.parse(String(s ?? '')));
  const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  const API = 'https://openrouter.ai/api/v1';
  const LS_KEY = 'lc_api_key', LS_MODEL = 'lc_model', LS_KITS = 'lc_kits';

  const state = { docs: [], models: [], kit: null };

  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  }

  /* ---------------- helpers ---------------- */
  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 1800);
  }
  function setStatus(msg, { err = false, busy = false } = {}) {
    const el = $('#status');
    el.className = 'status' + (err ? ' err' : '');
    el.innerHTML = (busy ? '<span class="spinner"></span>' : '') + esc(msg);
  }
  function showTab(name) {
    $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + name));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function enableKitTabs(on) {
    ['explain', 'worksheet', 'games'].forEach((n) => { $(`.tab[data-tab="${n}"]`).disabled = !on; });
  }
  /* ---------------- API key: storage, UI, OAuth ---------------- */
  const LS_SESSION = 'lc_key_session';
  const sessionOnly = () => localStorage.getItem(LS_SESSION) === '1';
  const getKey = () => sessionStorage.getItem(LS_KEY) || localStorage.getItem(LS_KEY) || '';
  function setKey(k) {
    localStorage.removeItem(LS_KEY); sessionStorage.removeItem(LS_KEY);
    if (k) (sessionOnly() ? sessionStorage : localStorage).setItem(LS_KEY, k);
    renderKey();
  }
  async function loadConfig() {
    try {
      const r = await fetch('/api/config');
      if (r.ok) {
        const c = await r.json();
        state.sharedKey = !!c.sharedKey;
        $('#keySharedHint').textContent = `Shared use is limited to ${c.limitPerHour} AI requests per hour per person (each study kit uses 2). For unlimited use, add your own free key.`;
      }
    } catch { /* static hosting: no server */ }
    renderKey();
  }
  const canUseAI = () => !!getKey() || state.sharedKey;

  function renderKey(showOwnForm = false) {
    const k = getKey();
    const shared = !k && state.sharedKey && !showOwnForm;
    $('#keyShared').hidden = !shared;
    $('#keyMissing').hidden = !!k || shared;
    $('#keyPresent').hidden = !k;
    $('#keyMask').textContent = k ? k.slice(0, 9) + '…' + k.slice(-4) : '';
    $('#keyMsg').textContent = '';
    if (k && /Add your free OpenRouter API key/.test($('#status').textContent)) setStatus('');
  }

  $('#keyInlineSave').addEventListener('click', () => {
    const k = $('#keyInline').value.trim();
    if (!k) return toast('Paste your key first');
    if (!/^sk-or-/.test(k) && !confirm("This doesn't look like an OpenRouter key (they start with sk-or-). Save anyway?")) return;
    $('#keyInline').value = '';
    setKey(k); toast('API key saved');
  });
  $('#keyOwn').addEventListener('click', () => { renderKey(true); $('#keyInline').focus(); });
  $('#keyInline').addEventListener('keydown', (e) => e.key === 'Enter' && $('#keyInlineSave').click());
  $('#keyChange').addEventListener('click', () => { $('#keyMissing').hidden = false; $('#keyPresent').hidden = true; $('#keyInline').focus(); });
  $('#keyRemove').addEventListener('click', () => { if (confirm('Remove the saved API key from this browser?')) { setKey(''); toast('Key removed'); } });
  $('#keyTest').addEventListener('click', async () => {
    const msg = $('#keyMsg');
    msg.innerHTML = '<span class="spinner"></span>Checking…';
    try {
      const r = await fetch(API + '/key', { headers: { Authorization: 'Bearer ' + getKey() } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(r.status === 401 ? 'Key not valid.' : (j.error?.message || 'HTTP ' + r.status));
      const d = j.data || {};
      msg.textContent = '✅ Key works' + (d.label ? ` (${d.label})` : '') + (d.is_free_tier ? ' · free tier: about 50 free requests a day' : '') + '.';
    } catch (e) { msg.textContent = '❌ ' + e.message; }
  });

  // OpenRouter OAuth (PKCE): the user signs in at openrouter.ai and comes back with a code that we exchange for a key.
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const callbackUrl = () => location.origin + location.pathname;
  $('#oauthBtn').addEventListener('click', async () => {
    if (!crypto.subtle) return toast('Sign-in needs https or localhost. Paste a key instead.');
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    sessionStorage.setItem('lc_pkce', verifier);
    location.href = 'https://openrouter.ai/auth?callback_url=' + encodeURIComponent(callbackUrl())
      + '&code_challenge=' + challenge + '&code_challenge_method=S256';
  });
  async function finishOAuth() {
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    if (!code) return;
    history.replaceState(null, '', callbackUrl());
    const verifier = sessionStorage.getItem('lc_pkce');
    sessionStorage.removeItem('lc_pkce');
    if (!verifier) return setStatus('Sign-in expired. Please try again.', { err: true });
    setStatus('Finishing OpenRouter sign-in…', { busy: true });
    try {
      const r = await fetch(API + '/auth/keys', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.key) throw new Error(j.error?.message || 'HTTP ' + r.status);
      setKey(j.key);
      setStatus('Connected to OpenRouter! Now add your material.');
    } catch (e) {
      setStatus('OpenRouter sign-in failed: ' + e.message, { err: true });
    }
  }

  /* ---------------- tabs + settings ---------------- */
  $$('.tab').forEach((t) => t.addEventListener('click', () => !t.disabled && showTab(t.dataset.tab)));
  $('#settingsBtn').addEventListener('click', () => {
    $('#apiKey').value = getKey(); $('#keySession').checked = sessionOnly(); $('#settingsDlg').showModal();
  });
  $('#saveKeyBtn').addEventListener('click', () => {
    localStorage.setItem(LS_SESSION, $('#keySession').checked ? '1' : '0');
    setKey($('#apiKey').value.trim());
    toast('Settings saved');
  });

  /* ---------------- file reading ---------------- */
  async function readFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf')) {
      if (!window.pdfjsLib) throw new Error('PDF reader did not load (check your internet connection).');
      const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      let out = '';
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const tc = await page.getTextContent();
        out += tc.items.map((it) => it.str + (it.hasEOL ? '\n' : ' ')).join('') + '\n\n';
      }
      if (out.trim().length < 20) throw new Error(`"${file.name}" has no selectable text (it may be a scanned image).`);
      return out;
    }
    if (name.endsWith('.docx')) {
      if (!window.mammoth) throw new Error('Word reader did not load (check your internet connection).');
      const r = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
      return r.value;
    }
    if (name.endsWith('.html') || name.endsWith('.htm')) {
      const doc = new DOMParser().parseFromString(await file.text(), 'text/html');
      return doc.body.innerText || doc.body.textContent || '';
    }
    return await file.text();
  }

  async function addFiles(files) {
    for (const f of files) {
      try {
        setStatus(`Reading ${f.name}…`, { busy: true });
        const text = await readFile(f);
        state.docs.push({ name: f.name, text });
        setStatus('');
      } catch (e) {
        setStatus(e.message || String(e), { err: true });
      }
    }
    renderFiles();
  }
  function renderFiles() {
    $('#fileList').innerHTML = state.docs.map((d, i) =>
      `<li><span>📄 ${esc(d.name)} <small class="hint" style="display:inline">· ${Math.round(d.text.length / 1000)}k chars</small></span>
       <button data-rm="${i}" title="Remove">✕</button></li>`).join('');
  }
  $('#fileList').addEventListener('click', (e) => {
    const i = e.target.dataset.rm; if (i == null) return;
    state.docs.splice(+i, 1); renderFiles();
  });
  $('#fileInput').addEventListener('change', (e) => { addFiles([...e.target.files]); e.target.value = ''; });
  const dz = $('#dropzone');
  ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', (e) => addFiles([...e.dataTransfer.files]));

  /* ---------------- models ---------------- */
  const PREFERRED = /deepseek|llama-3\.3|llama-4|gemini|gemma-4|qwen3|gpt-oss|mistral|kimi|glm|nemotron-3-ultra|nemotron-3\.5-super/i;
  const SKIP = /lyria|toolcall|lfm|nano|-1\.7b|-3b\b|tts|audio|image|embed|guard/i;
  async function loadModels() {
    const sel = $('#modelSelect');
    try {
      const r = await fetch(API + '/models');
      const j = await r.json();
      state.models = (j.data || [])
        .filter((m) => (m.id.endsWith(':free') || m.id === 'openrouter/free')
          && !SKIP.test(m.id)
          && (m.context_length || 0) >= 8000
          && (!m.architecture || !m.architecture.output_modalities || m.architecture.output_modalities.includes('text')))
        .sort((a, b) => ((b.id === 'openrouter/free') - (a.id === 'openrouter/free'))
          || (PREFERRED.test(b.id) - PREFERRED.test(a.id)) || (b.context_length - a.context_length));
      const router = state.models.find((m) => m.id === 'openrouter/free');
      if (router) router.name = '⚡ Auto – best available free model';
    } catch (e) {
      state.models = [];
    }
    if (!state.models.length) {
      // offline fallback list (may change over time on OpenRouter)
      state.models = ['openrouter/free', 'deepseek/deepseek-chat-v3-0324:free', 'meta-llama/llama-3.3-70b-instruct:free', 'google/gemini-2.0-flash-exp:free', 'mistralai/mistral-small-3.1-24b-instruct:free']
        .map((id) => ({ id, name: id, context_length: 32000 }));
    }
    const saved = localStorage.getItem(LS_MODEL);
    sel.innerHTML = state.models.map((m) =>
      `<option value="${esc(m.id)}">${esc((m.name || m.id).replace(/\s*\(free\)\s*/i, ''))} · ${Math.round(m.context_length / 1000)}k</option>`).join('');
    if (saved && state.models.some((m) => m.id === saved)) sel.value = saved;
  }
  $('#modelSelect').addEventListener('change', (e) => localStorage.setItem(LS_MODEL, e.target.value));

  function candidateModels() {
    const chosen = $('#modelSelect').value;
    const rest = state.models.map((m) => m.id).filter((id) => id !== chosen);
    return [chosen, ...rest].slice(0, 5);
  }
  const ctxOf = (id) => (state.models.find((m) => m.id === id) || {}).context_length || 32000;

  /* ---------------- OpenRouter call with fallback ---------------- */
  class FatalError extends Error {}

  // Streams the reply so long generations keep the connection alive. onProgress(charsSoFar) is called as text arrives.
  async function chatOnce(model, messages, maxTokens, onProgress = () => {}) {
    const key = getKey();
    if (!key && !state.sharedKey) throw new FatalError('Connect your OpenRouter API key first (top of the Upload page).');
    const body = JSON.stringify({
      model, messages, temperature: 0.4, max_tokens: maxTokens, stream: true,
      reasoning: { effort: 'low', exclude: true },   // "thinking" models: think briefly, don't send the thoughts
    });
    // Own key → straight to OpenRouter. No own key → the site's server, which adds OPENROUTER_API_KEY.
    let r;
    try {
      r = key
        ? await fetch(API + '/chat/completions', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json', 'X-Title': 'Last Cram' },
          body,
        })
        : await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    } catch (e) {
      throw new Error('network error (' + e.message + ')');
    }
    if (!r.ok) {
      let j = {};
      try { j = await r.json(); } catch { /* ignore */ }
      if (r.status === 401) throw new FatalError('OpenRouter rejected the API key. Check it at the top of the Upload page.');
      if (!key && ['shared_limit', 'no_shared_key', 'bad_shared_key'].includes(j.error?.code)) throw new FatalError(j.error.message);
      throw new Error((j.error && j.error.message) || `HTTP ${r.status}`);
    }

    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '', text = '', finish = null;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;           // skips ": OPENROUTER PROCESSING" keep-alives
          const data = line.slice(5).trim();
          if (data === '[DONE]') continue;
          let j; try { j = JSON.parse(data); } catch { continue; }
          if (j.error) throw new Error(j.error.message || 'model error');
          const c = j.choices?.[0];
          if (c?.delta?.content) { text += c.delta.content; onProgress(text.length); }
          if (c?.finish_reason) finish = c.finish_reason;
        }
      }
    } catch (e) {
      if (!text) throw new Error(e.message.startsWith('network') ? e.message : 'connection dropped (' + e.message + ')');
    }
    if (!text.trim()) throw new Error(finish === 'length' ? 'model spent its whole budget thinking' : 'empty reply');
    return text;
  }

  /** Calls the AI, trying the chosen model first and then other free models. `validate` may throw to force a retry. */
  async function callAI(messages, { maxTokens = 4000, validate = (t) => t, onTry = () => {} } = {}) {
    let lastErr;
    for (const model of candidateModels()) {
      try {
        onTry(model);
        const text = await chatOnce(model, messages, maxTokens);
        return { model, result: validate(text) };
      } catch (e) {
        if (e instanceof FatalError) throw e;
        lastErr = e;
        console.warn('Model failed:', model, e);
      }
    }
    throw new Error('All free models failed or are busy. Try again in a minute. (' + (lastErr?.message || '') + ')');
  }

  function parseJSON(text) {
    let t = text.replace(/```(?:json)?/gi, '');
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a < 0 || b < 0) throw new Error('no JSON in reply');
    t = t.slice(a, b + 1).replace(/,\s*([}\]])/g, '$1');
    return JSON.parse(t);
  }

  function validateKit(text) {
    const d = parseJSON(text);
    const arr = (x) => (Array.isArray(x) ? x : []);
    d.flashcards = arr(d.flashcards).filter((c) => c && c.term && c.definition);
    d.quiz = arr(d.quiz).filter((q) => q && q.q && Array.isArray(q.options) && q.options.length >= 2)
      .map((q) => ({ ...q, answer: Math.max(0, Math.min(q.options.length - 1, parseInt(q.answer, 10) || 0)) }));
    d.trueFalse = arr(d.trueFalse).filter((s) => s && s.s != null)
      .map((s) => ({ ...s, answer: s.answer === true || String(s.answer).toLowerCase() === 'true' }));
    d.worksheet = arr(d.worksheet).filter((q) => q && q.q && q.type);
    d.concepts = arr(d.concepts).filter((c) => c && c.name);
    if (d.flashcards.length < 4 || d.quiz.length < 3 || d.worksheet.length < 3) throw new Error('reply was incomplete');
    return d;
  }

  /* ---------------- prompts ---------------- */
  function sourceText(model) {
    let text = state.docs.map((d) => `=== ${d.name} ===\n${d.text}`).join('\n\n');
    const pasted = $('#pasteBox').value.trim();
    if (pasted) text += (text ? '\n\n' : '') + '=== Pasted notes ===\n' + pasted;
    text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    const maxChars = Math.min(Math.floor(ctxOf(model) * 3 * 0.55), 120000);
    const truncated = text.length > maxChars;
    return { text: truncated ? text.slice(0, maxChars) : text, truncated };
  }

  function opts() {
    return { subject: $('#subject').value.trim(), level: $('#level').value, language: $('#language').value };
  }

  function explainMessages(src) {
    const o = opts();
    return [
      { role: 'system', content: `You are a brilliant, friendly tutor for students at ${o.level} level who have an exam very soon. Explain clearly, concretely and accurately, using ONLY the source material (you may add short everyday analogies). Write in ${o.language}. Output Markdown only.` },
      { role: 'user', content:
`Create a last-minute study explanation${o.subject ? ` for "${o.subject}"` : ''} from the material below.

Use exactly this structure:
# <short title>
## 🧭 The big picture
3–4 sentences: what this topic is about and why it matters.
## 🔑 Key ideas
One ### subsection per main idea. For each: a simple explanation, one concrete example, and (if it helps) an analogy. Bold the key words.
## 📖 Must-know terms
A Markdown table: Term | Meaning (short) | Example
## ⚠️ Common mistakes & exam traps
Bulleted list.
## 🧠 Memory hooks
Mnemonics, acronyms, vivid images or stories that make the hardest facts stick.
## ⏱ 60-second review
5–8 bullet points with the most important facts.

SOURCE MATERIAL:
"""
${src}
"""` },
    ];
  }

  function kitMessages(src) {
    const o = opts();
    return [
      { role: 'system', content: `You create exam practice material for students at ${o.level} level. Use ONLY facts from the source material. Write all text in ${o.language}. Reply with ONE valid JSON object and nothing else (no markdown fences, no comments).` },
      { role: 'user', content:
`From the material below, produce JSON with exactly these keys:

{
  "title": "short title of the topic",
  "flashcards": [ {"term": "key term or question", "definition": "answer, max 25 words"} ],   // 14-20 items, cover all main ideas
  "quiz": [ {"q": "question", "options": ["A","B","C","D"], "answer": 0, "why": "one-sentence explanation"} ],   // 12 items; answer = index of correct option; plausible distractors; mix of recall and understanding
  "trueFalse": [ {"s": "statement", "answer": true, "fix": "if false: the correct fact; if true: why"} ],   // 16 items, about half false
  "worksheet": [
     {"type": "mcq", "q": "...", "options": ["...","...","...","..."], "answer": 0, "explain": "..."},
     {"type": "fill", "q": "sentence with ____ for the missing word", "answer": "missing word(s)", "explain": "..."},
     {"type": "short", "q": "open question (explain / compare / apply)", "answer": "model answer, 1-3 sentences", "explain": "what a good answer must include"}
  ],   // 12 items in total: 4 mcq, 4 fill, 4 short; go from easy to harder
  "concepts": [ {"name": "core concept", "keyPoints": ["point a full answer must mention", "..."]} ]   // 5 items
}

SOURCE MATERIAL:
"""
${src}
"""` },
    ];
  }

  /* ---------------- generate ---------------- */
  $('#generateBtn').addEventListener('click', generate);

  async function generate() {
    const btn = $('#generateBtn');
    const hasInput = state.docs.length || $('#pasteBox').value.trim();
    if (!hasInput) return setStatus('Add a document or paste some text first.', { err: true });
    if (!canUseAI()) {
      setStatus('Connect your OpenRouter API key first (top of this page).', { err: true });
      $('#keyCard').scrollIntoView({ behavior: 'smooth' }); return;
    }

    btn.disabled = true;
    try {
      const short = (m) => m.split('/').pop().replace(':free', '');
      let truncatedNote = false;
      const mk = (builder) => (model) => {
        const s = sourceText(model); truncatedNote ||= s.truncated; return builder(s.text);
      };

      // The fallback loop rebuilds messages per model so long documents fit each model's context.
      const run = async (label, builder, o) => {
        const errors = [];
        for (const model of candidateModels()) {
          try {
            const name = model === 'openrouter/free' ? 'a free model' : short(model);
            setStatus(`${label} with ${name}…`, { busy: true });
            const text = await chatOnce(model, mk(builder)(model), o.maxTokens,
              (n) => setStatus(`${label} with ${name}… ${(n / 1000).toFixed(1)}k characters`, { busy: true }));
            return o.validate ? o.validate(text) : text;
          } catch (e) {
            if (e instanceof FatalError) throw e;
            errors.push(`${short(model)}: ${e.message}`); console.warn(model, e);
          }
        }
        throw new Error('All free models failed or are busy. Try again in a minute. Details: ' + errors.join(' · '));
      };

      const explain = await run('Writing the explanation', explainMessages, { maxTokens: 8000 });
      const data = await run('Making the worksheet & games', kitMessages, { maxTokens: 16000, validate: validateKit });

      const kit = {
        id: Date.now().toString(36),
        date: new Date().toISOString(),
        title: data.title || opts().subject || 'Study kit',
        explain, data, weak: {}, xp: 0, truncated: truncatedNote,
      };
      saveKit(kit);
      openKit(kit);
      setStatus(truncatedNote ? 'Done. Your material was long, so only the first part was used. Split it into parts for full coverage.' : 'Done!');
    } catch (e) {
      setStatus(e.message || String(e), { err: true });
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------------- saved kits ---------------- */
  const loadKits = () => { try { return JSON.parse(localStorage.getItem(LS_KITS)) || []; } catch { return []; } };
  function saveKit(kit) {
    const kits = loadKits().filter((k) => k.id !== kit.id);
    kits.unshift(kit);
    try { localStorage.setItem(LS_KITS, JSON.stringify(kits.slice(0, 12))); } catch { /* quota */ }
    renderSaved();
  }
  function renderSaved() {
    const kits = loadKits();
    $('#savedCard').hidden = !kits.length;
    $('#savedList').innerHTML = kits.map((k) =>
      `<li><button class="open" data-open="${k.id}">📚 ${esc(k.title)} <small class="hint" style="display:inline">· ${new Date(k.date).toLocaleDateString()} · ⭐ ${k.xp || 0} XP</small></button>
       <button data-del="${k.id}" title="Delete">✕</button></li>`).join('');
  }
  $('#savedList').addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.open) { const k = loadKits().find((x) => x.id === t.dataset.open); if (k) openKit(k); }
    if (t.dataset.del && confirm('Delete this study kit?')) {
      localStorage.setItem(LS_KITS, JSON.stringify(loadKits().filter((x) => x.id !== t.dataset.del)));
      renderSaved();
    }
  });

  function openKit(kit) {
    state.kit = kit;
    $('#kitTitle').textContent = kit.title;
    $('#explainBody').innerHTML = md(kit.explain);
    renderWorksheet();
    $('#xp').textContent = kit.xp || 0;
    enableKitTabs(true);
    window.LC.onKitOpened && window.LC.onKitOpened(kit);
    showTab('explain');
  }

  /* ---------------- worksheet ---------------- */
  const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-֑ͯ-ׇ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  function fillCorrect(given, answer) {
    const g = norm(given), a = norm(answer);
    if (!g) return false;
    if (g === a) return true;
    const alts = String(answer).split(/\s*(?:\/|;|\bor\b|\|)\s*/i).map(norm).filter(Boolean);
    if (alts.includes(g)) return true;
    return (a.includes(g) || g.includes(a)) && Math.min(g.length, a.length) / Math.max(g.length, a.length) > 0.6;
  }

  function renderWorksheet() {
    const ws = state.kit.data.worksheet;
    const groups = { mcq: 'Part A · Multiple choice', fill: 'Part B · Fill in the blank', short: 'Part C · Short answer' };
    let html = '', n = 0, key = '<div class="card answer-key"><h2>Answer key</h2><ol>';
    for (const type of ['mcq', 'fill', 'short']) {
      const items = ws.map((q, i) => ({ ...q, i })).filter((q) => q.type === type);
      if (!items.length) continue;
      html += `<div class="ws-section"><h2>${groups[type]}</h2>`;
      for (const q of items) {
        n++;
        html += `<div class="q" data-i="${q.i}" data-type="${type}"><div><span class="qn">${n}.</span>${esc(q.q)}<span class="badge"></span></div>`;
        if (type === 'mcq') {
          html += '<div class="opts">' + (q.options || []).map((o, k) =>
            `<label><input type="radio" name="ws${q.i}" value="${k}"> <span>${String.fromCharCode(65 + k)}. ${esc(o)}</span></label>`).join('') + '</div>';
        } else if (type === 'fill') {
          html += `<input type="text" placeholder="Your answer" dir="auto">`;
        } else {
          html += `<textarea rows="3" placeholder="Write your answer in your own words" dir="auto"></textarea>
            <div class="selfgrade" hidden><span class="hint" style="display:inline">How did you do?</span>
              <button class="ghost" data-sg="1">✓ Got it</button><button class="ghost" data-sg="0.5">◐ Partly</button><button class="ghost" data-sg="0">✗ Missed</button>
              <button class="ghost" data-ai="1">🤖 AI feedback</button></div><div class="aifb"></div>`;
        }
        const ans = type === 'mcq' ? `${String.fromCharCode(65 + q.answer)}. ${(q.options || [])[q.answer] ?? ''}` : q.answer;
        html += `<div class="key"><b>Answer:</b> ${esc(ans)}${q.explain ? `<br><small>${esc(q.explain)}</small>` : ''}</div></div>`;
        key += `<li>${esc(ans)}</li>`;
      }
      html += '</div>';
    }
    $('#worksheetBody').innerHTML = html + key + '</ol></div>';
    $('#wsScore').hidden = true;
  }

  $('#checkWsBtn').addEventListener('click', () => {
    const ws = state.kit.data.worksheet;
    $$('#worksheetBody .q').forEach((el) => {
      const q = ws[+el.dataset.i], type = el.dataset.type, badge = $('.badge', el);
      el.classList.add('checked');
      el.classList.remove('right', 'wrong');
      if (type === 'mcq' || type === 'fill') {
        const ok = type === 'mcq'
          ? (($('input:checked', el) || {}).value | 0) === q.answer && !!$('input:checked', el)
          : fillCorrect($('input', el).value, q.answer);
        el.dataset.score = ok ? 1 : 0;
        el.classList.add(ok ? 'right' : 'wrong');
        badge.className = 'badge ' + (ok ? 'ok' : 'no'); badge.textContent = ok ? '✓' : '✗';
        if (!ok) LC.recordMiss(q.q, type === 'mcq' ? q.options[q.answer] : q.answer);
      } else {
        $('.selfgrade', el).hidden = false;
      }
    });
    updateWsScore();
    toast('Checked. Read the explanation for every one you missed.');
  });

  function updateWsScore() {
    const qs = $$('#worksheetBody .q');
    const graded = qs.filter((q) => q.dataset.score != null);
    const score = graded.reduce((s, q) => s + +q.dataset.score, 0);
    const pending = qs.length - graded.length;
    const b = $('#wsScore');
    b.hidden = false;
    b.textContent = `Score: ${score} / ${qs.length}` + (pending ? `  ·  grade your ${pending} short answer(s)` : `  ·  ${Math.round(score / qs.length * 100)}%`);
    if (!pending && !b.dataset.awarded) { b.dataset.awarded = 1; LC.addXP(Math.round(score * 10)); }
  }

  $('#worksheetBody').addEventListener('click', async (e) => {
    const el = e.target.closest('.q'); if (!el) return;
    const q = state.kit.data.worksheet[+el.dataset.i];
    if (e.target.dataset.sg != null) {
      el.dataset.score = e.target.dataset.sg;
      el.classList.remove('right', 'wrong');
      el.classList.add(+e.target.dataset.sg >= 0.5 ? 'right' : 'wrong');
      $$('.selfgrade button[data-sg]', el).forEach((b) => b.classList.toggle('primary', b === e.target));
      if (+e.target.dataset.sg < 1) LC.recordMiss(q.q, q.answer);
      updateWsScore();
    }
    if (e.target.dataset.ai) {
      const answer = $('textarea', el).value.trim();
      const box = $('.aifb', el);
      if (!answer) { box.innerHTML = '<p class="hint">Write an answer first.</p>'; return; }
      box.innerHTML = '<p><span class="spinner"></span>Checking…</p>';
      try {
        box.innerHTML = '<div class="feedback prose">' + md(await LC.gradeAnswer(q.q, q.answer + (q.explain ? ' (' + q.explain + ')' : ''), answer)) + '</div>';
      } catch (err) { box.innerHTML = `<p class="status err">${esc(err.message)}</p>`; }
    }
  });
  $('#resetWsBtn').addEventListener('click', () => { renderWorksheet(); $('#wsScore').removeAttribute('data-awarded'); });

  /* ---------------- shared API for games.js ---------------- */
  window.LC = {
    get kit() { return state.kit; },
    esc, md, shuffle, toast, norm, fillCorrect,
    addXP(n) {
      if (!state.kit || !n) return;
      state.kit.xp = (state.kit.xp || 0) + n;
      $('#xp').textContent = state.kit.xp;
      saveKit(state.kit);
    },
    recordMiss(front, back) {
      if (!state.kit || !front) return;
      state.kit.weak[front] = { back: String(back ?? ''), n: ((state.kit.weak[front] || {}).n || 0) + 1 };
      saveKit(state.kit);
    },
    clearMiss(front) {
      if (!state.kit) return;
      delete state.kit.weak[front];
      saveKit(state.kit);
    },
    async gradeAnswer(question, modelAnswer, studentAnswer) {
      const o = opts();
      const { result } = await callAI([
        { role: 'system', content: `You are an encouraging tutor for a ${o.level} student. Reply in ${o.language === 'the same language as the source material' ? 'the language of the question' : o.language}, in short Markdown (max 120 words).` },
        { role: 'user', content: `Question: ${question}\nModel answer: ${modelAnswer}\nStudent's answer: ${studentAnswer}\n\nGive: a score out of 10 on the first line ("**Score: X/10**"), then ✅ what is correct, ❌ what is missing or wrong, and 💡 one tip to remember it.` },
      ], { maxTokens: 3000 });
      return result;
    },
  };

  /* ---------------- init ---------------- */
  renderSaved();
  loadModels();
  renderKey();
  loadConfig();
  finishOAuth();
})();
