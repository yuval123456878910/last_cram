/* Last Cram – memory games.
   Built on: retrieval practice, spaced (expanding) re-tests, immediate feedback,
   adaptive difficulty/speed, working memory load, interleaving, self-explanation. */
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const { esc, shuffle, toast } = window.LC;
  const area = $('#gameArea');
  const menu = $('#gameMenu');
  let cleanup = () => {};

  function stop() { cleanup(); cleanup = () => {}; }
  function close() { stop(); area.hidden = true; area.innerHTML = ''; menu.hidden = false; }
  function open(html) {
    stop();
    menu.hidden = true; area.hidden = false; area.innerHTML = html;
    $('[data-back]', area)?.addEventListener('click', close);
    area.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  const head = (title, stats = '') =>
    `<div class="game-head"><button class="ghost" data-back>← Games</button><h2 style="margin:0">${title}</h2><div class="stats">${stats}</div></div>`;
  const kitData = () => LC.kit.data;

  window.LC.onKitOpened = () => close();

  menu.addEventListener('click', (e) => {
    const t = e.target.closest('[data-game]'); if (!t || !LC.kit) return;
    ({ flash: () => flashGame(), speed: speedGame, match: () => matchGame(0), tf: tfGame, teach: teachGame, weak: weakGame })[t.dataset.game]();
  });

  /* ======================================================
     1. RECALL CARDS – Leitner-style spaced retrieval
     ====================================================== */
  function flashGame(cards, { drill = false } = {}) {
    cards = cards || kitData().flashcards.map((c) => ({ front: c.term, back: c.definition }));
    const MASTER = drill ? 2 : 3;          // correct recalls in a row needed to retire a card
    const GAPS = [3, 6, 10];               // expanding gaps: re-test after 3, then 6, then 10 other cards
    const deck = shuffle(cards).map((c) => ({ ...c, box: 0, seen: 0 }));
    let queue = [...deck], mastered = 0, knew = 0, missed = 0;

    open(head(drill ? '🎯 Weak-Spot Drill' : '🃏 Recall Cards', '<span>Mastered <b id="fcM">0</b>/' + deck.length + '</span>') +
      `<p class="hint center">Say or type the answer <b>before</b> flipping. Trying to recall is what makes it stick.</p>
       <div class="flashcard" id="fc"><div class="inner"><div class="face front" id="fcF"></div><div class="face back" id="fcB"></div></div></div>
       <div class="center"><input type="text" id="fcGuess" placeholder="Your answer (optional)" style="max-width:560px" dir="auto"></div>
       <div class="btnrow" id="fcBtns"></div>
       <div class="boxes" id="fcBoxes"></div>`);

    const fc = $('#fc');
    function boxes() {
      const c = [0, 0, 0];
      queue.forEach((x) => c[Math.min(2, x.box)]++);
      $('#fcBoxes').innerHTML = `<span>🔴 New/missed: ${c[0]}</span><span>🟠 Learning: ${c[1] + c[2]}</span><span>⭐ Mastered: ${mastered}</span>`;
      $('#fcM').textContent = mastered;
    }
    function show() {
      if (!queue.length) return finish();
      const c = queue[0];
      fc.classList.remove('flipped');
      $('#fcF').textContent = c.front;
      setTimeout(() => { const b = $('#fcB'); if (b) b.textContent = c.back; }, 200);
      $('#fcGuess').value = '';
      $('#fcBtns').innerHTML = '<button class="primary" id="fcFlip">Show answer (space)</button>';
      $('#fcFlip').onclick = flip;
      boxes();
    }
    function flip() {
      if (fc.classList.contains('flipped')) return;
      $('#fcB').textContent = queue[0].back;
      fc.classList.add('flipped');
      $('#fcBtns').innerHTML = '<button class="ghost" id="fcNo">✗ Didn\'t know (1)</button><button class="primary" id="fcYes">✓ Knew it (2)</button>';
      $('#fcNo').onclick = () => grade(false);
      $('#fcYes').onclick = () => grade(true);
    }
    function grade(ok) {
      const c = queue.shift();
      c.seen++;
      if (ok) {
        knew++; c.box++;
        LC.addXP(c.seen === 1 ? 6 : 4);
        if (c.box >= MASTER) { mastered++; if (drill) LC.clearMiss(c.front); }
        else queue.splice(Math.min(queue.length, GAPS[c.box - 1]), 0, c);
      } else {
        missed++; c.box = 0;
        if (!drill) LC.recordMiss(c.front, c.back);
        queue.splice(Math.min(queue.length, 2), 0, c);   // comes back soon
      }
      show();
    }
    function finish() {
      $('#fcBoxes').innerHTML = '';
      area.querySelector('.flashcard').outerHTML = `<div class="results"><div class="big">⭐ ${mastered}/${deck.length}</div>
        <p>All cards mastered. ${knew} correct recalls, ${missed} misses.</p>
        <p class="hint">Come back in a few hours for one more round. A spaced re-test helps the memory last until the exam.</p></div>`;
      $('#fcGuess').remove();
      $('#fcBtns').innerHTML = '<button class="primary" id="again">Play again</button>';
      $('#again').onclick = () => (drill ? weakGame() : flashGame(cards));
      toast('Deck complete! 🔥');
    }
    fc.addEventListener('click', flip);
    const key = (e) => {
      if (e.target.tagName === 'INPUT' && e.key !== 'Enter') return;
      if ((e.key === ' ' || e.key === 'Enter') && !fc.classList.contains('flipped')) { e.preventDefault(); flip(); }
      else if (fc.classList.contains('flipped') && e.key === '1') grade(false);
      else if (fc.classList.contains('flipped') && e.key === '2') grade(true);
    };
    document.addEventListener('keydown', key);
    cleanup = () => document.removeEventListener('keydown', key);
    show();
  }

  /* ======================================================
     2. SPEED QUIZ – adaptive time limit (speed + attention)
     ====================================================== */
  function speedGame() {
    let queue = shuffle(kitData().quiz).map((q) => ({ ...q, tries: 0 }));
    const total = queue.length;
    let limit = 20, score = 0, streak = 0, best = 0, right = 0, answered = 0, timer = null;

    open(head('⚡ Speed Quiz', '<span>Score <b id="sqS">0</b></span><span>Streak <b id="sqK">0</b></span><span>Time limit <b id="sqL">20s</b></span>') +
      '<div class="timerbar"><div id="sqBar" style="width:100%"></div></div><div id="sqBody"></div>');

    function stats() {
      $('#sqS').textContent = score; $('#sqK').textContent = streak; $('#sqL').textContent = limit.toFixed(1) + 's';
    }
    function next() {
      clearInterval(timer);
      if (!queue.length) return finish();
      const q = queue[0];
      const order = shuffle(q.options.map((o, i) => i));
      $('#sqBody').innerHTML = `<div class="question">${esc(q.q)}</div>
        <div class="choices">${order.map((i, k) => `<button class="choice" data-i="${i}">${k + 1}. ${esc(q.options[i])}</button>`).join('')}</div>
        <div id="sqFb"></div>`;
      $$('.choice', area).forEach((b) => (b.onclick = () => answer(+b.dataset.i)));
      const start = performance.now();
      timer = setInterval(() => {
        const left = limit - (performance.now() - start) / 1000;
        $('#sqBar').style.width = Math.max(0, left / limit * 100) + '%';
        if (left <= 0) answer(-1, 0);
      }, 50);
      q._start = start;
    }
    function answer(i) {
      clearInterval(timer);
      const q = queue.shift();
      const left = Math.max(0, limit - (performance.now() - q._start) / 1000);
      const ok = i === q.answer;
      answered++;
      $$('.choice', area).forEach((b) => {
        b.disabled = true;
        if (+b.dataset.i === q.answer) b.classList.add('ok');
        else if (+b.dataset.i === i) b.classList.add('no');
      });
      if (ok) {
        right++; streak++; best = Math.max(best, streak);
        const pts = 10 + Math.ceil(left) + Math.min(streak, 10);
        score += pts;
        limit = Math.max(5, limit * 0.85);            // getting good → faster
      } else {
        streak = 0;
        limit = Math.min(30, limit * 1.2);            // struggling → more time
        LC.recordMiss(q.q, q.options[q.answer]);
        if (q.tries++ < 1) queue.push(q);             // retry once at the end
      }
      stats();
      $('#sqFb').innerHTML = `<div class="feedback">${ok ? '✓ Correct!' : i < 0 ? '⏱ Time\'s up.' : '✗ Not quite.'} ${q.why ? esc(q.why) : ''}</div>
        <div class="btnrow"><button class="primary" id="sqNext">Next →</button></div>`;
      $('#sqNext').onclick = next;
      $('#sqNext').focus();
      if (ok) { timer = setTimeout(next, 1600); }
    }
    function finish() {
      LC.addXP(Math.round(score / 3));
      $('.timerbar', area).remove();
      $('#sqBody').innerHTML = `<div class="results"><div class="big">${score} pts</div>
        <p>${right}/${answered} correct · best streak ${best} · final time limit ${limit.toFixed(1)}s (from ${total} questions)</p>
        <p class="hint">The time limit adapts to you. A shorter final limit means faster, surer recall.</p>
        <div class="btnrow"><button class="primary" id="again">Play again</button></div></div>`;
      $('#again').onclick = speedGame;
    }
    const key = (e) => { const b = $$('.choice:not(:disabled)', area)[+e.key - 1]; if (b) b.click(); };
    document.addEventListener('keydown', key);
    cleanup = () => { clearInterval(timer); clearTimeout(timer); document.removeEventListener('keydown', key); };
    next();
  }

  /* ======================================================
     3. MEMORY MATCH – working memory, adaptive levels
     ====================================================== */
  const LEVELS = [{ pairs: 3, peek: 5 }, { pairs: 4, peek: 4 }, { pairs: 6, peek: 4 }, { pairs: 8, peek: 3 }, { pairs: 10, peek: 3 }];
  function matchGame(level) {
    const fcs = kitData().flashcards;
    const L = LEVELS[Math.min(level, LEVELS.length - 1)];
    const n = Math.min(L.pairs, fcs.length);
    const pairs = shuffle(fcs).slice(0, n);
    const cards = shuffle(pairs.flatMap((p, id) => [{ id, text: p.term, kind: 't' }, { id, text: p.definition, kind: 'd' }]));
    let sel = [], found = 0, misses = 0, lock = true, peekTimer;

    open(head(`🧩 Memory Match · Level ${level + 1}`, `<span>Pairs <b id="mmF">0</b>/${n}</span><span>Misses <b id="mmX">0</b></span>`) +
      `<p class="hint center" id="mmHint">Memorize the positions! Cards hide in <b id="mmT">${L.peek}</b>s…</p>
       <div class="match-grid">${cards.map((c, i) => `<button class="mcard" data-i="${i}">${esc(c.text)}</button>`).join('')}</div>`);

    let t = L.peek;
    peekTimer = setInterval(() => {
      t--; if ($('#mmT')) $('#mmT').textContent = t;
      if (t <= 0) {
        clearInterval(peekTimer);
        $$('.mcard', area).forEach((b) => b.classList.add('hidden'));
        $('#mmHint').textContent = 'Match each term with its meaning.';
        lock = false;
      }
    }, 1000);

    area.querySelector('.match-grid').addEventListener('click', (e) => {
      const b = e.target.closest('.mcard');
      if (!b || lock || b.classList.contains('done') || sel.includes(b)) return;
      b.classList.remove('hidden'); b.classList.add('sel');
      sel.push(b);
      if (sel.length < 2) return;
      const [a, c] = sel.map((x) => cards[+x.dataset.i]);
      if (a.id === c.id && a.kind !== c.kind) {
        sel.forEach((x) => { x.classList.remove('sel'); x.classList.add('done'); });
        sel = []; found++;
        $('#mmF').textContent = found;
        if (found === n) win();
      } else {
        lock = true; misses++;
        $('#mmX').textContent = misses;
        sel.forEach((x) => x.classList.add('miss'));
        const term = a.kind === 't' ? a : c;
        if (misses > n) LC.recordMiss(pairs[term.id].term, pairs[term.id].definition);
        setTimeout(() => {
          sel.forEach((x) => { x.classList.remove('sel', 'miss'); x.classList.add('hidden'); });
          sel = []; lock = false;
        }, 900);
      }
    });

    function win() {
      const xp = Math.max(5, n * 8 - misses * 2);
      LC.addXP(xp);
      const perfect = misses <= Math.ceil(n / 2);
      const nextLevel = perfect ? level + 1 : level;
      $('#mmHint').innerHTML = `🎉 Level cleared with ${misses} misses (+${xp} XP). ${perfect ? 'Next level: more cards, less peek time.' : 'Replay this level with fewer misses to level up.'}
        <span class="btnrow"><button class="primary" id="mmNext">${perfect && level + 1 < LEVELS.length ? 'Next level →' : 'Play again'}</button></span>`;
      $('#mmNext').onclick = () => matchGame(Math.min(nextLevel, LEVELS.length - 1));
    }
    cleanup = () => clearInterval(peekTimer);
  }

  /* ======================================================
     4. TRUE/FALSE BLITZ – 60 s, interleaved, streak multiplier
     ====================================================== */
  function tfGame() {
    const items = kitData().trueFalse.length ? kitData().trueFalse
      : kitData().quiz.map((q) => { const wrong = Math.random() < 0.5; const k = wrong ? (q.answer + 1) % q.options.length : q.answer; return { s: `${q.q} → ${q.options[k]}`, answer: !wrong, fix: q.options[q.answer] }; });
    let pool = shuffle(items), cur = null, score = 0, streak = 0, best = 0, misses = [], timeLeft = 60, timer, busy = false;

    open(head('🔥 True/False Blitz', '<span>Score <b id="tfS">0</b></span><span>Streak <b id="tfK" class="streak">0</b></span><span>⏱ <b id="tfT">60</b>s</span>') +
      `<div class="timerbar"><div id="tfBar" style="width:100%"></div></div>
       <div class="tf-statement" id="tfSt"></div>
       <div class="btnrow tf-btns"><button class="ghost" id="tfF">✗ False (←)</button><button class="primary" id="tfTr">✓ True (→)</button></div>
       <p class="hint center">Every 3 in a row raises your multiplier.</p>`);

    function nextStmt() {
      if (!pool.length) pool = shuffle(items);
      cur = pool.pop();
      $('#tfSt').textContent = cur.s;
      $('#tfSt').style.color = '';
    }
    function answer(v) {
      if (busy || !cur || timeLeft <= 0) return;
      const ok = v === cur.answer;
      if (ok) { streak++; best = Math.max(best, streak); score += 1 + Math.floor(streak / 3); }
      else { streak = 0; misses.push(cur); LC.recordMiss(cur.s, (cur.answer ? 'TRUE. ' : 'FALSE. ') + (cur.fix || '')); }
      $('#tfS').textContent = score; $('#tfK').textContent = streak + (streak >= 3 ? ` ×${1 + Math.floor(streak / 3)}` : '');
      $('#tfSt').style.color = ok ? 'var(--gold)' : '#ff6b5b';
      busy = true;
      setTimeout(() => { busy = false; nextStmt(); }, ok ? 250 : 700);
    }
    function finish() {
      clearInterval(timer);
      LC.addXP(score * 2);
      area.innerHTML = head('🔥 True/False Blitz') + `<div class="results"><div class="big">${score} pts</div><p>Best streak: ${best}</p>
        ${misses.length ? `<h3>Review your misses</h3><ul class="misslist">${misses.map((m) =>
          `<li><b>${esc(m.s)}</b><br>→ ${m.answer ? 'True' : 'False'}${m.fix ? ': ' + esc(m.fix) : ''}</li>`).join('')}</ul>` : '<p>No misses. Perfect! 🔥</p>'}
        <div class="btnrow"><button class="primary" id="again">Play again</button></div></div>`;
      $('[data-back]', area).onclick = close;
      $('#again').onclick = tfGame;
    }
    $('#tfTr').onclick = () => answer(true);
    $('#tfF').onclick = () => answer(false);
    const key = (e) => {
      if (e.key === 'ArrowRight' || e.key.toLowerCase() === 't') answer(true);
      if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'f') answer(false);
    };
    document.addEventListener('keydown', key);
    timer = setInterval(() => {
      timeLeft -= 0.1;
      if ($('#tfT')) { $('#tfT').textContent = Math.ceil(timeLeft); $('#tfBar').style.width = (timeLeft / 60 * 100) + '%'; }
      if (timeLeft <= 0) finish();
    }, 100);
    cleanup = () => { clearInterval(timer); document.removeEventListener('keydown', key); };
    nextStmt();
  }

  /* ======================================================
     5. TEACH IT BACK – self-explanation with AI feedback
     ====================================================== */
  function teachGame() {
    const concepts = kitData().concepts.length ? kitData().concepts
      : kitData().flashcards.slice(0, 5).map((f) => ({ name: f.term, keyPoints: [f.definition] }));
    open(head('🗣 Teach It Back') +
      `<p class="hint">Pick a concept and explain it as if teaching a friend who missed class. Don't look at your notes. AI feedback will show what's missing.</p>
       <div class="btnrow" style="justify-content:flex-start" id="tbPick">${concepts.map((c, i) => `<button class="ghost" data-c="${i}">${esc(c.name)}</button>`).join('')}</div>
       <div id="tbBody"></div>`);
    $('#tbPick').addEventListener('click', (e) => {
      const i = e.target.dataset.c; if (i == null) return;
      $$('[data-c]', area).forEach((b) => b.classList.toggle('primary', b === e.target));
      const c = concepts[+i];
      $('#tbBody').innerHTML = `<h3 style="margin-top:1rem">Explain: ${esc(c.name)}</h3>
        <textarea id="tbText" rows="6" placeholder="In my own words…" dir="auto"></textarea>
        <div class="btnrow" style="justify-content:flex-start"><button class="primary" id="tbGo">🤖 Get feedback</button></div><div id="tbFb"></div>`;
      $('#tbText').focus();
      $('#tbGo').onclick = async () => {
        const txt = $('#tbText').value.trim();
        if (txt.length < 15) return toast('Write a bit more first');
        $('#tbFb').innerHTML = '<p><span class="spinner"></span>Reading your explanation…</p>';
        try {
          const fb = await LC.gradeAnswer(`Explain "${c.name}" in your own words.`, 'A complete answer mentions: ' + (c.keyPoints || []).join('; '), txt);
          $('#tbFb').innerHTML = `<div class="feedback prose">${LC.md(fb)}</div>
            <details style="margin-top:.6rem"><summary>Key points to remember</summary><ul>${(c.keyPoints || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul></details>`;
          LC.addXP(15);
        } catch (err) { $('#tbFb').innerHTML = `<p class="status err">${esc(err.message)}</p>`; }
      };
    });
  }

  /* ======================================================
     6. WEAK-SPOT DRILL – only what you missed
     ====================================================== */
  function weakGame() {
    const weak = Object.entries(LC.kit.weak || {}).sort((a, b) => b[1].n - a[1].n)
      .map(([front, v]) => ({ front, back: v.back }));
    if (!weak.length) {
      open(head('🎯 Weak-Spot Drill') + '<div class="results"><div class="big">🎉</div><p>No weak spots yet. Play other games (or check the worksheet) first. Anything you miss lands here.</p></div>');
      return;
    }
    flashGame(weak, { drill: true });
  }
})();
