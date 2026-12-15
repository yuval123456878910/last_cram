# 🔥 Last Cram

Upload your study material (PDF, Word, TXT, Markdown, or pasted text). A **free OpenRouter model** turns it into:

1. **Explanation**: big picture, key ideas with examples, a terms table, exam traps, memory hooks, and a 60-second review.
2. **Worksheet**: multiple choice, fill-in-the-blank, and short-answer questions with automatic checking, AI feedback on short answers, and a printable answer key.
3. **Memory games** for ages 13–20, based on research-backed study methods:
   - 🃏 **Recall Cards**: spaced retrieval (Leitner boxes with expanding gaps)
   - ⚡ **Speed Quiz**: adaptive time limit with instant feedback
   - 🧩 **Memory Match**: working-memory levels that add cards and cut peek time
   - 🔥 **True/False Blitz**: 60-second mixed-topic round with streaks
   - 🗣 **Teach It Back**: self-explanation graded by AI
   - 🎯 **Weak-Spot Drill**: repeats everything you missed until you get it right

The sources are listed in the app's **Why it works** tab.

## Shared key (server)

`server.js` serves the app and forwards AI requests using the **`OPENROUTER_API_KEY`** environment variable, so visitors can use the app without their own key. The key never reaches the browser.

- Only free models are allowed (`:free` and `openrouter/free`), so the key can't spend paid credits.
- Each visitor (IP address) can make up to `RATE_LIMIT_PER_HOUR` AI requests per hour (default 30). Each study kit uses 2.
- Visitors who add their own key call OpenRouter directly and skip the limit.

```
set OPENROUTER_API_KEY=sk-or-v1-...
npm start
```

## Run it

1. Get a free API key at https://openrouter.ai/keys
2. Start a local server in this folder:
   ```
   python -m http.server 8765
   ```
   Then open http://localhost:8765. Opening `index.html` directly also works.
3. Click **⚙ Settings**, paste your key, choose your files, and click **Build my study kit**.

The model list shows only free models, loaded live from OpenRouter. "⚡ Auto" (`openrouter/free`) picks one for you. If a model is busy or rate-limited, the app tries the next one automatically.

Your API key and study kits are saved only in your browser's localStorage. Scanned PDFs (images with no selectable text) can't be read.
