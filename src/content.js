/*
 * Gmail Code Block
 *
 * Gmail の作成画面にボタンを追加し、エディタで書いたコードを
 * シンタックスハイライト付きのコードブロックとして本文に挿入する。
 *
 * 受信者は拡張機能を持っていないので、見た目はすべて「インラインstyle」で
 * メールHTMLに埋め込む（Gmail は送信時に <style> や class を落とすため）。
 */
(() => {
  'use strict';
  if (window.__gmailCodeBlockLoaded) return;
  window.__gmailCodeBlockLoaded = true;

  // ---------------------------------------------------------------------------
  // 設定
  // ---------------------------------------------------------------------------

  const ALL_LANGS = [
    ['auto', '自動判定'],
    ['plaintext', 'Plain Text'],
    ['javascript', 'JavaScript'],
    ['typescript', 'TypeScript'],
    ['python', 'Python'],
    ['ruby', 'Ruby'],
    ['go', 'Go'],
    ['rust', 'Rust'],
    ['java', 'Java'],
    ['kotlin', 'Kotlin'],
    ['swift', 'Swift'],
    ['c', 'C'],
    ['cpp', 'C++'],
    ['csharp', 'C#'],
    ['php', 'PHP'],
    ['bash', 'Bash'],
    ['shell', 'Shell Session'],
    ['sql', 'SQL'],
    ['xml', 'HTML / XML'],
    ['css', 'CSS'],
    ['scss', 'SCSS'],
    ['json', 'JSON'],
    ['yaml', 'YAML'],
    ['markdown', 'Markdown'],
    ['dockerfile', 'Dockerfile'],
    ['diff', 'Diff'],
    ['graphql', 'GraphQL'],
    ['ini', 'INI / TOML'],
    ['makefile', 'Makefile'],
    ['lua', 'Lua'],
    ['r', 'R'],
    ['perl', 'Perl'],
    ['objectivec', 'Objective-C'],
    ['vbnet', 'VB.NET'],
  ];
  const LANGS = ALL_LANGS.filter(([id]) => id === 'auto' || hljs.getLanguage(id));
  const LANG_NAME = Object.fromEntries(LANGS);
  const AUTO_SUBSET = LANGS.map(([id]) => id).filter((id) => id !== 'auto' && id !== 'plaintext');

  // GitHub 風の配色。メールに埋め込むので CSS 変数は使えず、値を直書きする。
  const THEMES = {
    light: {
      bg: '#f6f8fa', border: '#d0d7de', fg: '#1f2328', caption: '#59636e', captionBg: '#eef1f4',
      selection: 'rgba(84,174,255,.35)',
      roles: {
        keyword: 'color:#cf222e', title: 'color:#8250df', constant: 'color:#0550ae',
        string: 'color:#0a3069', builtin: 'color:#953800', comment: 'color:#6e7781;font-style:italic',
        tag: 'color:#116329', subst: 'color:#1f2328', section: 'color:#0550ae;font-weight:bold',
        bullet: 'color:#953800', emphasis: 'font-style:italic', strong: 'font-weight:bold',
        addition: 'color:#116329;background-color:#dafbe1', deletion: 'color:#82071e;background-color:#ffebe9',
      },
    },
    dark: {
      bg: '#0d1117', border: '#30363d', fg: '#e6edf3', caption: '#9198a1', captionBg: '#161b22',
      selection: 'rgba(56,139,253,.4)',
      roles: {
        keyword: 'color:#ff7b72', title: 'color:#d2a8ff', constant: 'color:#79c0ff',
        string: 'color:#a5d6ff', builtin: 'color:#ffa657', comment: 'color:#8b949e;font-style:italic',
        tag: 'color:#7ee787', subst: 'color:#e6edf3', section: 'color:#1f6feb;font-weight:bold',
        bullet: 'color:#f2cc60', emphasis: 'font-style:italic', strong: 'font-weight:bold',
        addition: 'color:#aff5b4;background-color:#033a16', deletion: 'color:#ffdcd7;background-color:#67060c',
      },
    },
  };

  // highlight.js のスコープ → 配色ロール
  const SCOPE_ROLE = {
    doctag: 'keyword', keyword: 'keyword', 'template-tag': 'keyword', 'template-variable': 'keyword', type: 'keyword',
    title: 'title',
    attr: 'constant', attribute: 'constant', literal: 'constant', meta: 'constant', number: 'constant',
    operator: 'constant', 'selector-attr': 'constant', 'selector-class': 'constant', 'selector-id': 'constant',
    variable: 'constant',
    regexp: 'string', string: 'string',
    built_in: 'builtin', symbol: 'builtin',
    code: 'comment', comment: 'comment', formula: 'comment',
    name: 'tag', quote: 'tag', 'selector-pseudo': 'tag', 'selector-tag': 'tag',
    subst: 'subst', section: 'section', bullet: 'bullet', emphasis: 'emphasis', strong: 'strong',
    addition: 'addition', deletion: 'deletion',
  };

  const MONO = "SFMono-Regular,Consolas,'Liberation Mono',Menlo,Monaco,'Courier New',monospace";
  const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI','Hiragino Sans','Noto Sans JP',Helvetica,Arial,sans-serif";

  const DEFAULTS = { lang: 'auto', theme: 'light', tabSize: 2, showCaption: true };

  const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);
  const MOD = IS_MAC ? '⌘' : 'Ctrl';

  // Gmail の本文エディタ。aria-label は言語ごとに変わるので使わない。
  const EDITOR_SEL = 'div[contenteditable="true"][g_editable="true"], div.Am.Al.editable[contenteditable="true"]';

  // ---------------------------------------------------------------------------
  // 設定の保存
  // ---------------------------------------------------------------------------

  const memoryStore = { ...DEFAULTS };
  const prefs = {
    async get() {
      try {
        return { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
      } catch {
        return { ...memoryStore };
      }
    },
    set(values) {
      Object.assign(memoryStore, values);
      try { chrome.storage.local.set(values); } catch { /* 拡張機能外（テストページ）では無視 */ }
    },
  };

  // ---------------------------------------------------------------------------
  // HTML ユーティリティ
  //
  // Gmail は Trusted Types を強制しているので、文字列 HTML は専用ポリシーを
  // 通してから扱う。パースは描画されない別文書で行い、メイン文書へ取り込む。
  // パース対象は highlight.js の出力（エスケープ済み）と固定テンプレートのみ。
  // ---------------------------------------------------------------------------

  const inertDoc = document.implementation.createHTMLDocument('');

  // execCommand('insertHTML') は Trusted Types 下では TrustedHTML しか受け付けない。
  // 渡す HTML は buildBlock() が DOM API で組み立てたものだけなので素通しでよい。
  let ttPolicy;
  function trustedHTML(str) {
    if (!window.trustedTypes) return str;
    if (ttPolicy === undefined) {
      try {
        ttPolicy = window.trustedTypes.createPolicy('gmail-code-block', { createHTML: (s) => s });
      } catch {
        ttPolicy = null; // ポリシー名が許可されていない場合は insertNode にフォールバック
      }
    }
    return ttPolicy ? ttPolicy.createHTML(str) : str;
  }

  function parseHTML(str) {
    const tpl = inertDoc.createElement('template');
    tpl.innerHTML = trustedHTML(str);
    return document.importNode(tpl.content, true);
  }

  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      el.setAttribute(k, v === true ? '' : v);
    }
    el.append(...children);
    return el;
  }

  function expandTabs(code, size) {
    return code.split('\n').map((line) => {
      let out = '';
      for (const ch of line) {
        if (ch === '\t') out += ' '.repeat(size - (out.length % size));
        else out += ch;
      }
      return out;
    }).join('\n');
  }

  // ---------------------------------------------------------------------------
  // ハイライト
  // ---------------------------------------------------------------------------

  function highlight(code, lang) {
    if (lang === 'plaintext' || !code.trim()) {
      return { html: hljs.highlight(code, { language: 'plaintext' }).value, language: lang === 'auto' ? 'plaintext' : lang };
    }
    if (lang === 'auto' || !hljs.getLanguage(lang)) {
      const r = hljs.highlightAuto(code, AUTO_SUBSET);
      return { html: r.value, language: r.language || 'plaintext' };
    }
    return { html: hljs.highlight(code, { language: lang, ignoreIllegals: true }).value, language: lang };
  }

  function roleFor(el) {
    const scopes = [...el.classList].filter((c) => c.startsWith('hljs-')).map((c) => c.slice(5));
    if (scopes.includes('variable') && el.classList.contains('language_')) return 'keyword';
    for (const s of scopes) if (SCOPE_ROLE[s]) return SCOPE_ROLE[s];
    return null;
  }

  /** ハイライト済みの DocumentFragment（class なし・インラインstyleのみ）を返す */
  function styledFragment(code, lang, theme) {
    const { html, language } = highlight(code, lang);
    const frag = parseHTML(html);
    for (const span of [...frag.querySelectorAll('span')]) {
      const role = roleFor(span);
      if (role) {
        span.removeAttribute('class');
        span.setAttribute('style', theme.roles[role]);
      } else {
        span.replaceWith(...span.childNodes);
      }
    }
    return { frag, language };
  }

  /**
   * メールクライアントで空白が潰れないよう、改行を <br> に、
   * 行頭や連続する空白を &nbsp; に置き換える。
   */
  function emailifyWhitespace(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    let prevIsSpace = true; // 行頭は「直前が空白」とみなす
    for (const node of nodes) {
      const out = document.createDocumentFragment();
      let buf = '';
      for (const ch of node.data) {
        if (ch === '\n') {
          if (buf) { out.append(buf); buf = ''; }
          out.append(document.createElement('br'));
          prevIsSpace = true;
        } else if (ch === ' ') {
          buf += prevIsSpace ? ' ' : ' ';
          prevIsSpace = true;
        } else {
          buf += ch;
          prevIsSpace = false;
        }
      }
      if (buf) out.append(buf);
      node.replaceWith(out);
    }
  }

  function normalizeCode(code, tabSize) {
    return expandTabs(code.replace(/\r\n?/g, '\n'), tabSize).replace(/^\n+|\s+$/g, '');
  }

  /** メールに挿入するコードブロック（table 要素）を作る */
  function buildBlock({ code, lang, theme: themeName, tabSize, showCaption, caption }) {
    const theme = THEMES[themeName] || THEMES.light;
    const { frag, language } = styledFragment(normalizeCode(code, tabSize), lang, theme);
    emailifyWhitespace(frag);

    const table = h('table', {
      role: 'presentation', cellpadding: '0', cellspacing: '0', border: '0',
      'data-gcb': language,
      'data-gcb-theme': themeName,
      style: `border-collapse:separate;border-spacing:0;width:100%;max-width:760px;margin:8px 0;` +
        `background-color:${theme.bg};border:1px solid ${theme.border};border-radius:6px;`,
    });
    const tbody = table.appendChild(h('tbody'));

    if (showCaption) {
      const text = caption.trim() || LANG_NAME[language] || language;
      tbody.append(h('tr', {}, h('td', {
        'data-gcb-caption': caption.trim(),
        style: `padding:6px 14px;background-color:${theme.captionBg};border-bottom:1px solid ${theme.border};` +
          `border-radius:6px 6px 0 0;font-family:${SANS};font-size:12px;line-height:1.4;color:${theme.caption};`,
      }, text)));
    }

    tbody.append(h('tr', {}, h('td', {
      'data-gcb-code': '',
      style: `padding:12px 16px;font-family:${MONO};font-size:13px;line-height:1.6;color:${theme.fg};` +
        `text-align:left;white-space:pre-wrap;word-wrap:break-word;`,
    }, frag)));

    return { table, language };
  }

  /** コードのセルから元のコードを取り出す（<br> は改行、&nbsp; は半角スペースに戻す） */
  function extractCode(cell) {
    let code = '';
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          code += child.data.replace(/ /g, ' ');
        } else if (child.nodeName === 'BR') {
          code += '\n';
        } else if (child.nodeType === Node.ELEMENT_NODE && !child.classList.contains('gcb-copy')) {
          const isBlock = /^(DIV|P)$/.test(child.nodeName);
          if (isBlock && code && !code.endsWith('\n')) code += '\n';
          walk(child);
        }
      }
    };
    walk(cell);
    return code.replace(/\s+$/, '');
  }

  // 既存ブロックからコードを取り出す（編集用）
  function extractBlock(table) {
    const codeCell = table.querySelector('td[data-gcb-code]') || table.querySelector('tr:last-child td');
    const captionCell = table.querySelector('td[data-gcb-caption]');
    return {
      code: codeCell ? extractCode(codeCell) : '',
      lang: table.getAttribute('data-gcb') || 'auto',
      theme: table.getAttribute('data-gcb-theme') || null,
      caption: captionCell ? captionCell.getAttribute('data-gcb-caption') : '',
      showCaption: !!captionCell,
    };
  }

  // ---------------------------------------------------------------------------
  // エディタ（モーダル）。Gmail の CSS と混ざらないよう Shadow DOM に置く。
  // ---------------------------------------------------------------------------

  const MODAL_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .backdrop {
      position: fixed; inset: 0; z-index: 2147483647;
      display: flex; align-items: center; justify-content: center;
      background: rgba(32, 33, 36, .45);
      font-family: ${SANS}; font-size: 13px; color: #1f1f1f;
    }
    .dialog {
      width: min(980px, 94vw); max-height: 92vh;
      display: flex; flex-direction: column;
      background: #fff; border-radius: 12px;
      box-shadow: 0 12px 48px rgba(0,0,0,.28);
      overflow: hidden;
    }
    header {
      display: flex; align-items: center; gap: 8px;
      padding: 14px 18px 10px;
    }
    header .title { font-size: 16px; font-weight: 600; flex: 1; }
    header .title code { font-family: ${MONO}; color: #0b57d0; margin-right: 6px; }
    .icon-btn {
      border: 0; background: none; cursor: pointer; font-size: 20px; line-height: 1;
      width: 32px; height: 32px; border-radius: 50%; color: #444;
    }
    .icon-btn:hover { background: #f1f3f4; }
    .toolbar {
      display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px;
      padding: 0 18px 12px;
    }
    label { display: inline-flex; align-items: center; gap: 6px; color: #444; }
    select, input[type="text"] {
      font: inherit; color: #1f1f1f; height: 30px;
      border: 1px solid #c4c7c5; border-radius: 6px; background: #fff; padding: 0 8px;
    }
    select:focus, input[type="text"]:focus { outline: 2px solid #0b57d0; outline-offset: -1px; border-color: transparent; }
    input[type="text"] { width: 220px; }
    input[type="checkbox"] { margin: 0; accent-color: #0b57d0; }
    .detected { color: #0b57d0; font-size: 12px; }
    .tabs { display: flex; gap: 2px; padding: 0 18px; border-bottom: 1px solid #e3e3e3; }
    .tabs button {
      font: inherit; border: 0; background: none; cursor: pointer;
      padding: 8px 14px; color: #555; border-bottom: 2px solid transparent; margin-bottom: -1px;
    }
    .tabs button[aria-selected="true"] { color: #0b57d0; border-bottom-color: #0b57d0; font-weight: 600; }
    .body { padding: 14px 18px; overflow: auto; flex: 1; min-height: 0; }
    .editor {
      position: relative; height: min(52vh, 520px); min-height: 240px;
      border-radius: 6px; border: 1px solid var(--border); background: var(--bg);
      overflow: hidden;
    }
    .editor pre, .editor textarea {
      position: absolute; inset: 0; margin: 0; border: 0;
      padding: 12px 16px;
      font-family: ${MONO}; font-size: 13px; line-height: 1.6;
      white-space: pre; overflow-wrap: normal; word-break: normal;
      tab-size: var(--tab); -moz-tab-size: var(--tab);
      letter-spacing: 0; font-variant-ligatures: none;
    }
    .editor pre { overflow: hidden; color: var(--fg); pointer-events: none; }
    .editor textarea {
      width: 100%; height: 100%; resize: none; outline: none;
      background: transparent; color: transparent; caret-color: var(--fg);
      overflow: auto;
    }
    .editor textarea::selection { background: var(--selection); color: transparent; }
    .editor textarea::placeholder { color: var(--placeholder); }
    .preview { min-height: 240px; }
    .preview .note { color: #666; font-size: 12px; margin: 0 0 8px; }
    footer {
      display: flex; align-items: center; gap: 8px;
      padding: 12px 18px 16px; border-top: 1px solid #e3e3e3;
    }
    footer .hint { flex: 1; color: #666; font-size: 12px; }
    .btn {
      font: inherit; font-weight: 600; cursor: pointer; height: 36px; padding: 0 18px;
      border-radius: 18px; border: 1px solid #c4c7c5; background: #fff; color: #0b57d0;
    }
    .btn:hover { background: #f3f6fc; }
    .btn.primary { background: #0b57d0; color: #fff; border-color: #0b57d0; }
    .btn.primary:hover { background: #0a4fbd; }
    .btn:disabled { opacity: .5; cursor: default; }
    [hidden] { display: none !important; }
  `;

  const MODAL_HTML = `
    <div class="backdrop">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="gcb-title">
        <header>
          <span class="title" id="gcb-title"><code>&lt;/&gt;</code><span class="title-text">コードブロックを挿入</span></span>
          <button class="icon-btn close" type="button" aria-label="閉じる">×</button>
        </header>
        <div class="toolbar">
          <label>言語 <select class="lang"></select></label>
          <span class="detected"></span>
          <label>テーマ
            <select class="theme"><option value="light">ライト</option><option value="dark">ダーク</option></select>
          </label>
          <label>タブ幅
            <select class="tab"><option value="2">2</option><option value="4">4</option><option value="8">8</option></select>
          </label>
          <label><input type="checkbox" class="show-caption"> 見出し</label>
          <input type="text" class="caption" placeholder="見出し（例: app.js）空欄なら言語名">
        </div>
        <div class="tabs" role="tablist">
          <button type="button" role="tab" data-tab="edit" aria-selected="true">編集</button>
          <button type="button" role="tab" data-tab="preview" aria-selected="false">プレビュー</button>
        </div>
        <div class="body">
          <div class="editor">
            <pre aria-hidden="true"></pre>
            <textarea spellcheck="false" wrap="off" autocomplete="off" autocapitalize="off"
              placeholder="ここにコードを書くか、貼り付けてください"></textarea>
          </div>
          <div class="preview" hidden>
            <p class="note">送信されるメールでの見た目です。</p>
            <div class="preview-target"></div>
          </div>
        </div>
        <footer>
          <span class="hint"></span>
          <button class="btn cancel" type="button">キャンセル</button>
          <button class="btn primary insert" type="button">挿入</button>
        </footer>
      </div>
    </div>
  `;

  class CodeEditorModal {
    constructor() {
      this.host = h('div', { id: 'gmail-code-block-root' });
      this.root = this.host.attachShadow({ mode: 'open' });
      this.root.append(h('style', {}, MODAL_CSS), parseHTML(MODAL_HTML));

      const $ = (s) => this.root.querySelector(s);
      this.els = {
        backdrop: $('.backdrop'), dialog: $('.dialog'), titleText: $('.title-text'),
        lang: $('.lang'), detected: $('.detected'), theme: $('.theme'), tab: $('.tab'),
        showCaption: $('.show-caption'), caption: $('.caption'),
        editor: $('.editor'), pre: $('.editor pre'), textarea: $('.editor textarea'),
        preview: $('.preview'), previewTarget: $('.preview-target'),
        tabs: [...this.root.querySelectorAll('.tabs button')],
        hint: $('.hint'), insert: $('.insert'), cancel: $('.cancel'), close: $('.close'),
      };

      for (const [id, name] of LANGS) this.els.lang.append(h('option', { value: id }, name));
      this.els.hint.textContent = `Tab: インデント ／ Shift+Tab: 戻す ／ ${MOD}+Enter: 挿入 ／ Esc: 閉じる`;

      this.bind();
    }

    bind() {
      const { els } = this;

      // Gmail のキーボードショートカットがモーダル内の入力に反応しないよう遮断する
      for (const type of ['keydown', 'keypress', 'keyup', 'input', 'paste', 'copy', 'cut']) {
        this.host.addEventListener(type, (e) => e.stopPropagation());
      }

      els.textarea.addEventListener('input', () => this.scheduleRender());
      els.textarea.addEventListener('scroll', () => {
        els.pre.scrollTop = els.textarea.scrollTop;
        els.pre.scrollLeft = els.textarea.scrollLeft;
      });
      els.textarea.addEventListener('keydown', (e) => this.onEditorKey(e));

      for (const el of [els.lang, els.theme, els.tab, els.showCaption]) {
        el.addEventListener('change', () => { this.savePrefs(); this.render(); });
      }
      els.caption.addEventListener('input', () => this.renderPreviewIfVisible());
      els.showCaption.addEventListener('change', () => { els.caption.disabled = !els.showCaption.checked; });

      for (const tab of els.tabs) tab.addEventListener('click', () => this.showTab(tab.dataset.tab));

      els.insert.addEventListener('click', () => this.submit());
      els.cancel.addEventListener('click', () => this.close());
      els.close.addEventListener('click', () => this.close());
      els.backdrop.addEventListener('mousedown', (e) => { if (e.target === els.backdrop) this.close(); });

      this.root.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); this.close(); }
        else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); this.submit(); }
      });
    }

    get options() {
      const { els } = this;
      return {
        code: els.textarea.value,
        lang: els.lang.value,
        theme: els.theme.value,
        tabSize: Number(els.tab.value),
        showCaption: els.showCaption.checked,
        caption: els.caption.value,
      };
    }

    savePrefs() {
      const o = this.options;
      prefs.set({ lang: o.lang, theme: o.theme, tabSize: o.tabSize, showCaption: o.showCaption });
    }

    /**
     * @param {object} initial  初期値
     * @param {boolean} isEdit  既存ブロックの編集か
     * @param {(opts) => void} onSubmit
     */
    open(initial, isEdit, onSubmit) {
      const { els } = this;
      this.onSubmit = onSubmit;
      this.returnFocus = document.activeElement;

      els.lang.value = LANG_NAME[initial.lang] ? initial.lang : 'auto';
      els.theme.value = THEMES[initial.theme] ? initial.theme : 'light';
      els.tab.value = String(initial.tabSize || 2);
      els.showCaption.checked = !!initial.showCaption;
      els.caption.disabled = !initial.showCaption;
      els.caption.value = initial.caption || '';
      els.textarea.value = initial.code || '';
      els.titleText.textContent = isEdit ? 'コードブロックを編集' : 'コードブロックを挿入';
      els.insert.textContent = isEdit ? '更新' : '挿入';

      if (!this.host.isConnected) document.documentElement.append(this.host);
      this.showTab('edit');
      this.render();
      requestAnimationFrame(() => {
        els.textarea.focus();
        els.textarea.setSelectionRange(els.textarea.value.length, els.textarea.value.length);
      });
    }

    close() {
      this.host.remove();
      this.onSubmit = null;
    }

    submit() {
      if (!this.els.textarea.value.trim()) { this.els.textarea.focus(); return; }
      const cb = this.onSubmit;
      const opts = this.options;
      this.savePrefs();
      this.close();
      cb?.(opts);
    }

    showTab(name) {
      const { els } = this;
      for (const tab of els.tabs) tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
      els.editor.hidden = name !== 'edit';
      els.preview.hidden = name !== 'preview';
      if (name === 'preview') this.renderPreview();
      else els.textarea.focus();
    }

    scheduleRender() {
      if (this.raf) return;
      this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
    }

    render() {
      const { els } = this;
      const o = this.options;
      const theme = THEMES[o.theme];

      const s = els.editor.style;
      s.setProperty('--bg', theme.bg);
      s.setProperty('--fg', theme.fg);
      s.setProperty('--border', theme.border);
      s.setProperty('--selection', theme.selection);
      s.setProperty('--placeholder', theme.caption);
      s.setProperty('--tab', String(o.tabSize));

      // エディタ背面のハイライト表示（末尾の改行ぶんの高さを確保するため \n を足す）
      const { frag, language } = styledFragment(o.code, o.lang, theme);
      els.pre.replaceChildren(frag, '\n');
      els.pre.scrollTop = els.textarea.scrollTop;
      els.pre.scrollLeft = els.textarea.scrollLeft;

      els.detected.textContent = o.lang === 'auto' && o.code.trim() ? `→ ${LANG_NAME[language] || language}` : '';
      els.insert.disabled = !o.code.trim();
      this.renderPreviewIfVisible();
    }

    renderPreviewIfVisible() {
      if (!this.els.preview.hidden) this.renderPreview();
    }

    renderPreview() {
      const o = this.options;
      const target = this.els.previewTarget;
      if (!o.code.trim()) {
        target.replaceChildren(h('p', { class: 'note' }, 'コードが空です。'));
        return;
      }
      target.replaceChildren(buildBlock(o).table);
    }

    // --- エディタのキー操作 ---------------------------------------------------

    onEditorKey(e) {
      const ta = this.els.textarea;
      if (e.isComposing || e.keyCode === 229) return; // IME 変換中は触らない

      if (e.key === 'Tab') {
        e.preventDefault();
        const multiline = ta.value.slice(ta.selectionStart, ta.selectionEnd).includes('\n');
        if (e.shiftKey || multiline) this.shiftLines(e.shiftKey ? -1 : 1);
        else this.insertText(' '.repeat(Number(this.els.tab.value)));
      } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const before = ta.value.slice(0, ta.selectionStart);
        const line = before.slice(before.lastIndexOf('\n') + 1);
        let indent = line.match(/^[ \t]*/)[0];
        if (/[{[(:]\s*$/.test(line)) indent += ' '.repeat(Number(this.els.tab.value));
        this.insertText('\n' + indent);
      }
    }

    insertText(text) {
      // execCommand を使うと元に戻す（Ctrl+Z）が効く
      const ta = this.els.textarea;
      ta.focus();
      if (!document.execCommand('insertText', false, text)) {
        ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
        this.render();
      }
    }

    shiftLines(dir) {
      const ta = this.els.textarea;
      const size = Number(this.els.tab.value);
      const v = ta.value;
      const selStart = ta.selectionStart;
      let selEnd = ta.selectionEnd;
      if (selEnd > selStart && v[selEnd - 1] === '\n') selEnd -= 1;

      const start = v.lastIndexOf('\n', selStart - 1) + 1;
      let end = v.indexOf('\n', selEnd);
      if (end === -1) end = v.length;

      const lines = v.slice(start, end).split('\n');
      let firstDelta = 0;
      let total = 0;
      const shifted = lines.map((line, i) => {
        let next;
        if (dir > 0) next = line ? ' '.repeat(size) + line : line;
        else {
          const m = line.match(new RegExp(`^( {1,${size}}|\\t)`));
          next = m ? line.slice(m[0].length) : line;
        }
        const d = next.length - line.length;
        if (i === 0) firstDelta = d;
        total += d;
        return next;
      });

      ta.setSelectionRange(start, end);
      this.insertText(shifted.join('\n'));
      const newStart = Math.max(start, selStart + firstDelta);
      ta.setSelectionRange(selStart === selEnd && lines.length === 1 ? newStart : start,
        selStart === selEnd && lines.length === 1 ? newStart : end + total);
    }
  }

  let modal = null;
  const getModal = () => (modal ||= new CodeEditorModal());

  // ---------------------------------------------------------------------------
  // Gmail への組み込み
  // ---------------------------------------------------------------------------

  const lastRange = new WeakMap(); // 本文エディタ → 最後のカーソル位置

  function editorOf(node) {
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    return el?.closest(EDITOR_SEL) || null;
  }

  // ボタンを押すとフォーカスが外れてカーソル位置が消えるので、常に覚えておく
  document.addEventListener('selectionchange', () => {
    const sel = document.getSelection();
    if (!sel || !sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const editor = editorOf(range.startContainer);
    if (editor) lastRange.set(editor, range.cloneRange());
  });

  function blockAt(node, editor) {
    const el = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement;
    const table = el?.closest('table[data-gcb]');
    return table && editor.contains(table) ? table : null;
  }

  async function openFor(editor) {
    let range = lastRange.get(editor);
    if (range && !editor.contains(range.startContainer)) range = null;

    const existing = range ? blockAt(range.startContainer, editor) : null;
    const saved = await prefs.get();
    const initial = existing
      ? { ...saved, ...Object.fromEntries(Object.entries(extractBlock(existing)).filter(([, v]) => v != null)) }
      : { ...saved, code: '', caption: '' };

    getModal().open(initial, !!existing, (opts) => {
      const { table } = buildBlock(opts);
      insertIntoEditor(editor, range, existing, table);
    });
  }

  function insertIntoEditor(editor, range, existing, table) {
    editor.focus();
    const sel = document.getSelection();

    let target;
    if (existing && editor.contains(existing)) {
      target = document.createRange();
      target.selectNode(existing);
    } else if (range && editor.contains(range.startContainer)) {
      target = range;
    } else {
      // カーソル位置が不明なら、署名や引用の手前（なければ末尾）に入れる
      target = document.createRange();
      const anchor = [...editor.children].find((c) =>
        c.matches('.gmail_signature, .gmail_quote, .gmail_extra') ||
        c.querySelector('.gmail_signature, .gmail_quote'));
      if (anchor) target.setStartBefore(anchor);
      else { target.selectNodeContents(editor); target.collapse(false); }
    }
    sel.removeAllRanges();
    sel.addRange(target);

    // 後ろに空行を置いて、ブロックの外へカーソルを出せるようにする
    const html = table.outerHTML + (existing ? '' : '<div><br></div>');

    // insertHTML は Gmail の「元に戻す」と下書き自動保存に乗るので第一候補
    let ok = false;
    try { ok = document.execCommand('insertHTML', false, trustedHTML(html)); } catch { ok = false; }

    if (!ok) {
      target.deleteContents();
      const frag = document.createDocumentFragment();
      const after = h('div', {}, h('br'));
      frag.append(table);
      if (!existing) frag.append(after);
      target.insertNode(frag);
      const caret = document.createRange();
      caret.setStart(existing ? table.parentNode : after, existing ? [...table.parentNode.childNodes].indexOf(table) + 1 : 0);
      caret.collapse(true);
      sel.removeAllRanges();
      sel.addRange(caret);
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));
    }
  }

  // --- ツールバーのボタン ------------------------------------------------------

  function findToolbarRow(editor) {
    let n = editor;
    for (let i = 0; i < 25 && n; i++) {
      n = n.parentElement;
      const row = n?.querySelector('tr.btC');
      if (row) return row;
    }
    return null;
  }

  // ボタンから、同じ作成画面の本文エディタを探す。
  // Gmail は作成画面の展開などで本文要素を作り直すので、押した時点で探し直す。
  function editorForButton(btn) {
    let n = btn;
    for (let i = 0; i < 25 && n; i++) {
      n = n.parentElement;
      const editor = n?.querySelector(EDITOR_SEL);
      if (editor) return editor;
    }
    return null;
  }

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function codeIcon() {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('style', 'display:block;fill:currentColor;pointer-events:none;');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M9.4 16.6 4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0 4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z');
    svg.append(path);
    return svg;
  }

  function makeButton() {
    const label = `コードブロックを挿入（${MOD}+Shift+K）`;
    const btn = h('div', {
      role: 'button',
      tabindex: '0',
      class: 'gcb-button',
      'data-tooltip': label, // Gmail 標準のツールチップで表示される
      'aria-label': label,
      // Gmail の他のアイコン（20px・右余白12px・#444）に合わせる
      style: 'position:relative;display:inline-block;vertical-align:middle;width:20px;height:20px;' +
        'margin:4px 12px 4px 0;color:#444746;cursor:pointer;user-select:none;border-radius:50%;' +
        'transition:background-color .15s,box-shadow .15s;',
    }, codeIcon());

    const hover = (on) => {
      btn.style.backgroundColor = on ? 'rgba(68,71,70,.12)' : '';
      btn.style.boxShadow = on ? '0 0 0 8px rgba(68,71,70,.12)' : '';
    };
    btn.addEventListener('mouseenter', () => hover(true));
    btn.addEventListener('mouseleave', () => hover(false));

    const activate = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const editor = editorForButton(btn);
      if (editor) openFor(editor);
    };
    // mousedown で既定動作を止めて、本文のカーソル位置を失わないようにする。
    // Gmail がツールバーのクリックを横取りしても動くよう、mousedown 以降は自前で処理する。
    btn.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    btn.addEventListener('mouseup', (e) => e.stopPropagation());
    btn.addEventListener('click', activate);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') activate(e);
    });
    return btn;
  }

  function attachButtons() {
    for (const editor of document.querySelectorAll(EDITOR_SEL)) {
      const row = findToolbarRow(editor);
      if (!row || row.querySelector('.gcb-button')) continue;

      // 添付・リンク・絵文字などが並ぶアイコン列の最後に置く
      const icons = row.querySelectorAll('.bAK > [role="button"]');
      const last = icons[icons.length - 1];
      if (last) {
        last.after(makeButton());
        continue;
      }
      // アイコン列が見つからないときは送信ボタンの右隣に置く
      const td = h('td', { class: 'gcb-cell', style: 'padding:0 0 0 12px;vertical-align:middle;' }, makeButton());
      const first = row.firstElementChild;
      if (first?.nextSibling) row.insertBefore(td, first.nextSibling);
      else row.append(td);
    }
  }

  // --- 表示中のメールのコピーボタン --------------------------------------------

  // 受信したメールでは Gmail が data-* 属性を落とすことがあるので、
  // buildBlock() が付けるインライン style でもコードのセルを見分ける。
  function isCodeCell(td) {
    if (td.hasAttribute('data-gcb-code')) return true;
    return td.style.whiteSpace === 'pre-wrap' && td.style.fontFamily.includes('SFMono-Regular');
  }

  function svgIcon(d) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('style', 'display:block;fill:currentColor;pointer-events:none;');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }
  const COPY_ICON = 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z';
  const DONE_ICON = 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2z';

  async function writeClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = h('textarea', { style: 'position:fixed;top:0;left:0;opacity:0;' });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  function makeCopyButton(cell) {
    const label = 'コードをコピー';
    const btn = h('div', {
      role: 'button',
      tabindex: '0',
      class: 'gcb-copy',
      'data-tooltip': label,
      'aria-label': label,
      style: 'position:absolute;top:6px;right:6px;padding:4px;border-radius:4px;cursor:pointer;' +
        'user-select:none;color:inherit;opacity:.55;line-height:0;transition:opacity .15s,background-color .15s;',
    }, svgIcon(COPY_ICON));

    const hover = (on) => {
      btn.style.opacity = on ? '1' : '.55';
      btn.style.backgroundColor = on ? 'rgba(127,127,127,.18)' : '';
    };
    btn.addEventListener('mouseenter', () => hover(true));
    btn.addEventListener('mouseleave', () => hover(false));

    let timer;
    const activate = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const ok = await writeClipboard(extractCode(cell));
      const done = ok ? 'コピーしました' : 'コピーできませんでした';
      btn.replaceChildren(svgIcon(ok ? DONE_ICON : COPY_ICON));
      btn.setAttribute('aria-label', done);
      btn.setAttribute('data-tooltip', done);
      clearTimeout(timer);
      timer = setTimeout(() => {
        btn.replaceChildren(svgIcon(COPY_ICON));
        btn.setAttribute('aria-label', label);
        btn.setAttribute('data-tooltip', label);
      }, 1500);
    };
    // Gmail がメッセージのクリック（折りたたみなど）として扱わないよう止める
    btn.addEventListener('mousedown', (e) => e.stopPropagation());
    btn.addEventListener('click', activate);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') activate(e);
    });
    return btn;
  }

  function attachCopyButtons() {
    for (const cell of document.querySelectorAll('td[data-gcb-code], td[style*="pre-wrap"]')) {
      // 作成中の本文に入れると、ボタンが送信するメールに混ざる
      if (cell.closest('[contenteditable="true"]')) continue;
      if (!isCodeCell(cell) || cell.querySelector(':scope > .gcb-copy')) continue;
      cell.style.position = 'relative';
      cell.append(makeCopyButton(cell));
    }
  }

  let scanQueued = false;
  const observer = new MutationObserver(() => {
    if (scanQueued) return;
    scanQueued = true;
    requestAnimationFrame(() => { scanQueued = false; attachButtons(); attachCopyButtons(); });
  });
  observer.observe(document.body, { childList: true, subtree: true });
  attachButtons();
  attachCopyButtons();

  // --- ショートカット（ツールバーが見つからない場合の保険にもなる） --------------

  document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || e.altKey) return;
    if (e.key !== 'k' && e.key !== 'K') return;
    const editor = editorOf(document.activeElement);
    if (!editor) return;
    e.preventDefault();
    e.stopPropagation();
    openFor(editor);
  }, true);

  // テストページ用に公開（Gmail 上では使わない）
  window.__gmailCodeBlock = { buildBlock, extractBlock, extractCode, openFor };
})();
