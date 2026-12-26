/* global document, window, location, history, localStorage, navigator, URLSearchParams, setTimeout, clearTimeout, IntersectionObserver, requestAnimationFrame, MutationObserver, Node, Element, HTMLInputElement, HTMLTextAreaElement, Audio, CSS */

// Runtime data is split: a tiny meta.json plus one JSON file per category.
// Only the category being shown is fetched before first paint; the others are
// prefetched while the browser is idle and cached in memory / HTTP cache.
const META_URL = 'data/meta.json';
const CATEGORY_URL = (cat) => `data/categories/${cat}.json`;
const THEME_KEY = 'sdgb-theme';
const PAGE_SIZE = 24;

const TYPE_LABELS = {
  title: '称号',
  icon: '头像',
  plate: '姓名框',
  frame: '背景',
  chara: '旅行伙伴',
  partner: '搭档',
};
const state = {
  catalog: null,
  meta: null,
  metaById: {},
  catOrder: [],
  cats: {},
  catMap: {},
  allItems: [],
  loaded: {},
  loading: {},
  routeSeq: 0,
  prefetchStarted: false,
  view: { type: 'title', q: '', filter: 'all', limit: PAGE_SIZE },
  currentView: null,
  currentItem: null,
  itemContext: null,
  pendingFocusSearch: false,
  searchDebounce: null,
  observer: null,
  snackbarTimer: null,
  snackbarHideTimer: null,
  voiceAudio: null,
  voiceItem: null,
  voiceFile: null,
};

const dom = {};

const ESCAPE_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
const norm = (value) => String(value ?? '').normalize('NFKC').toLowerCase();
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const icon = (name, extraClass = '') =>
  `<span class="material-icons${extraClass ? ' ' + extraClass : ''}" aria-hidden="true">${name}</span>`;
const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const titleColorKey = (rare) => {
  const key = String(rare || '').toLowerCase();
  return ['bronze', 'silver', 'gold', 'rainbow'].includes(key) ? key : 'normal';
};

/* --------------------------------------------------------------------------
   Per-line display fonts (Japanese / Chinese)
   -------------------------------------------------------------------------- */

const FONT_JP_RE = /[\u3040-\u309f\u30a0-\u30ff\u31f0-\u31ff\uff65-\uff9f]/;
const FONT_CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const FONT_SKIP_SELECTOR = '.material-icons, script, style, noscript, code, pre';
let fontScanFrame = null;

function fontKindForText(text) {
  const value = String(text || '').trim();
  if (!value) return '';
  if (FONT_JP_RE.test(value)) return 'jp';
  // A line containing Chinese Hanzi (even mixed with Latin letters/digits,
  // e.g. the site title "舞萌DX 收藏品查询") uses MO-UD; lines without Hanzi
  // and without kana (pure digits, Latin letters, symbols) use SEGA.
  if (FONT_CJK_RE.test(value)) return 'cn';
  return 'jp';
}

function applyFontToElement(el) {
  if (!(el instanceof Element)) return;
  if (el.closest(FONT_SKIP_SELECTOR)) return;
  let text = '';
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    text = el.value || el.placeholder || '';
  } else {
    for (const node of el.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue || '';
    }
  }
  const kind = fontKindForText(text);
  if (kind) {
    if (el.dataset.font !== kind) el.dataset.font = kind;
  } else if (el.dataset.font) {
    delete el.dataset.font;
  }
}

function applyLineFonts(root = document.body) {
  if (!root || root.nodeType !== Node.ELEMENT_NODE) return;
  applyFontToElement(root);
  for (const el of root.querySelectorAll('*')) applyFontToElement(el);
  // Apply the same line-language rule explicitly to the bottom navigation bar
  // (labels select the font; Material Icons keep their own icon font).
  for (const tab of root.querySelectorAll(".category-tab")) {
    const label = tab.querySelector(".tab-label")?.textContent || "";
    const kind = fontKindForText(label);
    if (kind) {
      if (tab.dataset.font !== kind) tab.dataset.font = kind;
    } else if (tab.dataset.font) {
      delete tab.dataset.font;
    }
  }
  for (const bar of root.querySelectorAll(".category-tabs")) {
    const labels = Array.from(bar.querySelectorAll(".tab-label")).map((el) => el.textContent || "").join(" ");
    const kind = fontKindForText(labels);
    if (kind) {
      if (bar.dataset.font !== kind) bar.dataset.font = kind;
    } else if (bar.dataset.font) {
      delete bar.dataset.font;
    }
  }
}

function scheduleFontScan() {
  if (fontScanFrame !== null) return;
  fontScanFrame = requestAnimationFrame(() => {
    fontScanFrame = null;
    applyLineFonts(document.body);
  });
}

function observeFonts() {
  if (typeof MutationObserver === 'function') {
    new MutationObserver(scheduleFontScan).observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }
  document.addEventListener(
    'input',
    (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) applyFontToElement(target);
    },
    { passive: true },
  );
  scheduleFontScan();
}

function displayName(item) {
  return String(item?.name ?? '');
}

/* --------------------------------------------------------------------------
   Snackbar, modal lock, ripple
   -------------------------------------------------------------------------- */

const TOPBAR_HIDE_OFFSET = 56;
const TOPBAR_SCROLL_DELTA = 4;
let lastScrollY = 0;
let topbarScrollTicking = false;

function setTopbarHidden(hidden) {
  const next = Boolean(hidden);
  if (next && typeof isFilterMenuOpen === 'function' && isFilterMenuOpen()) {
    closeFilterMenu();
  }
  document.documentElement.classList.toggle('topbar-hidden', next);
}

function resetTopbar() {
  setTopbarHidden(false);
  lastScrollY = Math.max(0, window.scrollY || 0);
}

function updateTopbarOnScroll() {
  topbarScrollTicking = false;
  const y = Math.max(0, window.scrollY || 0);
  if (y <= 8) {
    setTopbarHidden(false);
    lastScrollY = y;
    return;
  }
  const delta = y - lastScrollY;
  if (Math.abs(delta) < TOPBAR_SCROLL_DELTA) return;
  if (delta > 0 && y > TOPBAR_HIDE_OFFSET) {
    setTopbarHidden(true);
  } else if (delta < 0) {
    setTopbarHidden(false);
  }
  lastScrollY = y;
}

function handleWindowScroll() {
  if (topbarScrollTicking) return;
  topbarScrollTicking = true;
  requestAnimationFrame(updateTopbarOnScroll);
}

function raiseSnackbarToTopLayer(forceOpen = false) {
  if (!dom.snackbar || typeof dom.snackbar.showPopover !== 'function') return;
  if (!forceOpen && !dom.snackbar.classList.contains('is-visible')) return;
  try {
    // Manual popovers live in the browser top layer. Re-showing moves the
    // toast above a modal <dialog> that was opened after it.
    if (dom.snackbar.matches(':popover-open')) dom.snackbar.hidePopover();
    dom.snackbar.showPopover();
  } catch (_) {
    /* Popover API unavailable or blocked: fixed z-index remains the fallback. */
  }
}

function showSnackbar(message) {
  if (!dom.snackbar) return;
  dom.snackbar.textContent = message;
  clearTimeout(state.snackbarTimer);
  clearTimeout(state.snackbarHideTimer);
  raiseSnackbarToTopLayer(true);
  dom.snackbar.classList.remove('is-visible');
  void dom.snackbar.offsetWidth;
  dom.snackbar.classList.add('is-visible');
  state.snackbarTimer = setTimeout(() => {
    dom.snackbar.classList.remove('is-visible');
    state.snackbarHideTimer = setTimeout(() => {
      if (typeof dom.snackbar.hidePopover === 'function' && dom.snackbar.matches(':popover-open')) {
        try {
          dom.snackbar.hidePopover();
        } catch (_) {
          /* best effort */
        }
      }
    }, 220);
  }, 2600);
}

function syncModalLock() {
  document.documentElement.classList.toggle('modal-open', Boolean(dom.detailDialog?.open));
}

function handleRipple(event) {
  if (prefersReducedMotion()) return;
  if (!(event.target instanceof Element)) return;
  const target = event.target.closest(
    '.collection-card, .mdui-button, .icon-button, .text-button, .category-tab, .mdui-select-trigger, .mdui-menu-item',
  );
  if (!target || target.disabled) return;
  const rect = target.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const size = Math.max(rect.width, rect.height) * 2.1;
  const ripple = document.createElement('span');
  ripple.className = 'ripple';
  ripple.style.width = `${size}px`;
  ripple.style.height = `${size}px`;
  ripple.style.left = `${event.clientX - rect.left - size / 2}px`;
  ripple.style.top = `${event.clientY - rect.top - size / 2}px`;
  target.appendChild(ripple);
  ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
}

/* --------------------------------------------------------------------------
   CollectionTitle horizontal marquee for overflowing titles
   -------------------------------------------------------------------------- */

const TITLE_SCROLL_SPEED = 32;
const titleScrollStates = new WeakMap();
let titleMarqueeFrame = null;
let titleMarqueeLastTime = 0;

function titleOverflows(el) {
  return el.scrollWidth - el.clientWidth > 1;
}

function bindTitleScrollPause(el) {
  if (el.dataset.titleScrollBound) return;
  el.dataset.titleScrollBound = '1';
  const pause = () => {
    let s = titleScrollStates.get(el);
    if (!s) {
      s = { dir: 1, waitUntil: 0, manualUntil: 0, pos: el.scrollLeft };
      titleScrollStates.set(el, s);
    }
    s.manualUntil = performance.now() + 1200;
  };
  el.addEventListener('wheel', pause, { passive: true });
  el.addEventListener('touchstart', pause, { passive: true });
  el.addEventListener('pointerdown', pause, { passive: true });
}

function refreshTitleMarquees() {
  if (!dom.view) return;
  const now = performance.now();
  let anyOverflow = false;
  for (const el of $$('.title-name')) {
    bindTitleScrollPause(el);
    const overflow = titleOverflows(el);
    el.classList.toggle('is-scrollable', overflow);
    if (!overflow) {
      el.scrollLeft = 0;
      continue;
    }
    anyOverflow = true;
    if (!titleScrollStates.has(el)) {
      titleScrollStates.set(el, { dir: 1, waitUntil: now + 900, manualUntil: 0, pos: el.scrollLeft });
    }
  }
  if (anyOverflow && !prefersReducedMotion()) {
    if (titleMarqueeFrame == null) {
      titleMarqueeLastTime = now;
      titleMarqueeFrame = requestAnimationFrame(stepTitleMarquees);
    }
  } else if (!anyOverflow && titleMarqueeFrame != null) {
    cancelAnimationFrame(titleMarqueeFrame);
    titleMarqueeFrame = null;
  }
}

function stepTitleMarquees(now) {
  titleMarqueeFrame = null;
  if (prefersReducedMotion()) return;
  const elapsed = Math.min(0.05, Math.max(0, (now - titleMarqueeLastTime) / 1000) || 0.016);
  titleMarqueeLastTime = now;
  let active = false;
  for (const el of $$('.title-name')) {
    const overflow = titleOverflows(el);
    el.classList.toggle('is-scrollable', overflow);
    if (!overflow) {
      el.scrollLeft = 0;
      continue;
    }
    active = true;
    let s = titleScrollStates.get(el);
    if (!s) {
      s = { dir: 1, waitUntil: now + 700, manualUntil: 0, pos: el.scrollLeft };
      titleScrollStates.set(el, s);
    }
    if (typeof s.pos !== 'number' || Math.abs(el.scrollLeft - s.pos) > 2) {
      s.pos = el.scrollLeft;
    }
    if (el.matches(':hover') || now < s.manualUntil || now < s.waitUntil) continue;
    const max = el.scrollWidth - el.clientWidth;
    if (s.dir === 1) {
      s.pos = Math.min(max, s.pos + TITLE_SCROLL_SPEED * elapsed);
      if (s.pos >= max) {
        s.dir = -1;
        s.waitUntil = now + 1100;
      }
    } else {
      s.pos = Math.max(0, s.pos - TITLE_SCROLL_SPEED * elapsed);
      if (s.pos <= 0) {
        s.dir = 1;
        s.waitUntil = now + 800;
      }
    }
    el.scrollLeft = s.pos;
  }
  if (active) titleMarqueeFrame = requestAnimationFrame(stepTitleMarquees);
}

/* --------------------------------------------------------------------------
   Bootstrap & catalog
   -------------------------------------------------------------------------- */

async function init() {
  cacheDom();
  bindStaticEvents();
  updateThemeButton();
  try {
    const meta = await fetchJSON(META_URL);
    prepareMeta(meta);
    syncModalLock();
    if (!location.hash || location.hash === '#' || location.hash === '#/') {
      history.replaceState(null, '', '#/collections');
    }
    const initialRoute = parseHash();
    const initialCategory = initialRoute.name === 'item' ? initialRoute.cat : initialRoute.type;
    if (state.catOrder.includes(initialCategory)) await ensureCategory(initialCategory);
    await handleLocationChange({ initial: true });
    scheduleCategoryPrefetch();
  } catch (error) {
    console.error('[SDGB Collections] Failed to load catalog:', error);
    dom.view.innerHTML = `
      <div class="error-card" role="alert">
        ${icon('info')}
        <h1>无法读取收藏品数据</h1>
        <p>请通过本地服务器访问本站，而不是直接打开 HTML 文件。可双击项目目录中的 <code>start.bat</code>，或运行 <code>node server.mjs</code>。</p>
        <p>数据文件位置：<code>data/meta.json</code>、<code>data/categories/*.json</code></p>
      </div>`;
  }
}

async function fetchJSON(url) {
  const response = await fetch(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status} (${url})`);
  return response.json();
}

function cacheDom() {
  dom.view = $('#view');
  dom.main = $('#main');
  dom.detailDialog = $('#detail-dialog');
  dom.snackbar = $('#snackbar');
  dom.themeToggle = $('#theme-toggle');
  dom.themeIcon = $('#theme-icon');
}

function prepareMeta(meta) {
  state.meta = meta;
  state.catOrder = (meta.categoryOrder || []).filter(Boolean);
  state.metaById = {};
  for (const category of meta.categories || []) state.metaById[category.id] = category;
  state.cats = {};
  state.catMap = {};
  state.allItems = [];
  state.loaded = {};
  state.loading = {};
  state.prefetchStarted = false;
  state.catalog = { meta, items: state.cats };
}

function prepareCategory(cat, items) {
  const map = new Map();
  for (const item of items) {
    item._cat = cat;
    item._key = `${cat}:${item.id}`;
    item._name = displayName(item);
    item._search = norm(
      [
        item._name,
        item.name,
        item.code,
        `#${item.code}`,
        TYPE_LABELS[cat],
        item.genre,
        item.genreRaw,
        item.version || '',
        item.versionShort || '',
        item.rare || '',
        item.condRaw || item.cond || '',
        item.color || '',
      ].join(' '),
    );
    item._order = state.allItems.length;
    map.set(item.id, item);
    state.allItems.push(item);
  }
  state.cats[cat] = items;
  state.catMap[cat] = map;
  state.loaded[cat] = true;
}

async function ensureCategory(cat) {
  if (state.loaded[cat]) return state.cats[cat];
  if (state.loading[cat]) return state.loading[cat];
  const pending = fetchJSON(CATEGORY_URL(cat))
    .then((items) => {
      if (!Array.isArray(items)) throw new Error(`invalid payload for ${cat}`);
      prepareCategory(cat, items);
      delete state.loading[cat];
      return items;
    })
    .catch((error) => {
      delete state.loading[cat];
      throw error;
    });
  state.loading[cat] = pending;
  return pending;
}

function scheduleCategoryPrefetch() {
  if (state.prefetchStarted) return;
  state.prefetchStarted = true;
  const run = async () => {
    if (navigator.connection?.saveData) return;
    for (const cat of state.catOrder) {
      if (state.loaded[cat]) continue;
      try {
        await ensureCategory(cat);
      } catch (error) {
        // Ignore: the category is retried when the user actually opens it.
        console.warn(`[SDGB Collections] Prefetch ${cat} failed:`, error);
      }
    }
  };
  const start = () => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 2500 });
    else setTimeout(run, 600);
  };
  if (document.readyState === 'complete') start();
  else window.addEventListener('load', start, { once: true });
}

// Kept for tools/tests that still hold one combined catalog object.
function prepareCatalog(data) {
  prepareMeta(data.meta);
  for (const cat of state.catOrder) prepareCategory(cat, data.items[cat] || []);
}

/* --------------------------------------------------------------------------
   Theme
   -------------------------------------------------------------------------- */

function updateThemeButton() {
  if (!dom.themeToggle || !dom.themeIcon) return;
  const dark = document.documentElement.dataset.theme === 'dark';
  dom.themeIcon.textContent = dark ? 'light_mode' : 'dark_mode';
  const label = dark ? '切换到浅色主题' : '切换到深色主题';
  dom.themeToggle.setAttribute('aria-label', label);
  dom.themeToggle.title = label;
  const metaTheme = $('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', dark ? '#1d1216' : '#fff8fa');
}

function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (_) {
    /* theme still applies for this session */
  }
  updateThemeButton();
}

/* --------------------------------------------------------------------------
   Routing
   -------------------------------------------------------------------------- */

function safeDecode(segment) {
  try {
    return decodeURIComponent(segment);
  } catch (_) {
    return segment;
  }
}

function parseHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  if (!raw) return { name: 'collections', type: 'title', params: new URLSearchParams(), alias: false };
  const [pathPart, queryPart = ''] = raw.split('?');
  const params = new URLSearchParams(queryPart);
  const segments = pathPart.split('/').filter(Boolean).map(safeDecode);
  const head = segments[0];
  if (head === 'collections') {
    return { name: 'collections', type: params.get('type') || 'title', params, alias: false };
  }
  if (head === 'home' || head === 'search') {
    return { name: 'collections', type: params.get('type') || 'title', params, alias: true };
  }
  if (head === 'category' && state.catOrder.includes(segments[1])) {
    const nextParams = new URLSearchParams(params);
    if (nextParams.has('genre') && !nextParams.has('filter')) {
      nextParams.set('filter', `genre:${nextParams.get('genre')}`);
    }
    nextParams.delete('genre');
    nextParams.set('type', segments[1]);
    return { name: 'collections', type: segments[1], params: nextParams, alias: true };
  }
  if (head === 'item' && state.catOrder.includes(segments[1])) {
    return { name: 'item', cat: segments[1], id: Number(segments[2]), params };
  }
  return { name: 'collections', type: 'title', params: new URLSearchParams(), alias: true };
}

function collectionsStateFromRoute(route) {
  const type = state.catOrder.includes(route.type) ? route.type : 'title';
  const meta = state.metaById[type];
  const q = (route.params.get('q') || '').slice(0, 160);
  let filter = route.params.get('filter') || 'all';
  if (filter.startsWith('genre:')) {
    const genre = filter.slice(6);
    if (!meta.genres.some((entry) => entry.name === genre)) filter = 'all';
  } else {
    filter = 'all';
  }
  const parsedLimit = Number.parseInt(route.params.get('limit') || '', 10);
  const limit =
    Number.isFinite(parsedLimit) && parsedLimit > PAGE_SIZE ? Math.min(parsedLimit, meta.count) : PAGE_SIZE;
  return { type, q, filter, limit };
}

function collectionsHash(view = state.view) {
  const params = new URLSearchParams();
  if (view.type !== 'title') params.set('type', view.type);
  if (view.q) params.set('q', view.q);
  if (view.filter !== 'all') params.set('filter', view.filter);
  if (view.limit > PAGE_SIZE) params.set('limit', String(view.limit));
  const query = params.toString();
  return `#/collections${query ? `?${query}` : ''}`;
}

function writeCollectionsHash() {
  const hash = collectionsHash(state.view);
  history.replaceState(null, '', hash);
  if (state.currentView?.name === 'collections') state.currentView.hash = hash;
}

async function handleLocationChange() {
  if (!state.catalog) return;
  const seq = ++state.routeSeq;
  let route = parseHash();
  if (route.name === 'collections') {
    const view = collectionsStateFromRoute(route);
    const canonical = collectionsHash(view);
    if (location.hash !== canonical) history.replaceState(null, '', canonical);
    route = {
      name: 'collections',
      type: view.type,
      params: new URLSearchParams(canonical.split('?')[1] || ''),
    };
  }
  if (route.name === 'item') {
    await handleItemRoute(route, seq);
    return;
  }
  if (route.name === 'collections' && !state.loaded[route.type]) {
    try {
      await ensureCategory(route.type);
    } catch (error) {
      console.error(`[SDGB Collections] Failed to load ${route.type}:`, error);
      if (seq === state.routeSeq) showSnackbar('收藏品数据加载失败，请稍后重试');
      return;
    }
    if (seq !== state.routeSeq) return;
  }
  if (dom.detailDialog.open) {
    dom.detailDialog.close();
    state.currentItem = null;
    state.itemContext = null;
  }
  if (state.currentView && state.currentView.hash === location.hash) {
    syncModalLock();
    return;
  }
  renderRoute(route);
}

function renderRoute(route) {
  window.scrollTo(0, 0);
  resetTopbar();
  if (route.name === 'collections') {
    state.view = collectionsStateFromRoute(route);
    state.currentView = { name: 'collections', hash: '' };
    renderCollectionsView();
    state.currentView.hash = collectionsHash(state.view);
  }
  syncModalLock();
  try {
    dom.main.focus({ preventScroll: true });
  } catch (_) {
    /* best-effort */
  }
}

/* --------------------------------------------------------------------------
   Collections view
   -------------------------------------------------------------------------- */

function renderCollectionsView() {
  disconnectCollectionObserver();
  clearTimeout(state.searchDebounce);
  const view = state.view;
  const tabs = state.catOrder
    .map((cat) => {
      const meta = state.metaById[cat];
      const tabIcon = meta.icon || 'category';
      const tabLabel = TYPE_LABELS[cat] || meta.label;
      return `<button class="category-tab${cat === view.type ? ' is-active' : ''}" id="tab-${cat}" type="button" role="tab" aria-selected="${cat === view.type}" aria-controls="collections-grid" tabindex="${cat === view.type ? '0' : '-1'}" data-type-tab="${cat}"><span class="tab-icon material-icons" aria-hidden="true">${esc(tabIcon)}</span><span class="tab-label">${esc(tabLabel)}</span></button>`;
    })
    .join('');
  dom.view.innerHTML = `
    <div class="collections-page">
      <div class="filter-bar">
        <div class="mdui-select" id="collection-select">
          <button class="mdui-select-trigger" id="collection-filter" type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="collection-filter-menu" aria-label="筛选收藏品">
            <span class="select-value" id="collection-filter-label">所有</span>
            <span class="select-arrow material-icons" aria-hidden="true">arrow_drop_down</span>
          </button>
          <div class="mdui-menu" id="collection-filter-menu" role="listbox" aria-label="收藏品分类" tabindex="-1" hidden></div>
        </div>
        <div class="mdui-text-field">
          <span class="field-icon material-icons" aria-hidden="true">search</span>
          <label class="field-label" for="collection-search">搜索</label>
          <input id="collection-search" type="search" value="${esc(view.q)}" placeholder="名称 类型 描述 ID" autocomplete="off" spellcheck="false">
          <button class="field-clear" id="collection-search-clear" type="button" aria-label="清空搜索" title="清空搜索"${view.q ? '' : ' hidden'}>${icon('close')}</button>
        </div>
      </div>
      <div class="collections-container">
        <p class="sr-only" id="collection-count" aria-live="polite"></p>
        <div class="collections-grid" id="collections-grid" role="tabpanel" aria-labelledby="tab-${view.type}"></div>
        <div id="load-more-wrap"></div>
      </div>
      <div class="category-tabs" id="category-tabs" role="tablist" aria-label="收藏品类别">${tabs}</div>
    </div>`;

  const tabsEl = $('#category-tabs');
  tabsEl.addEventListener('click', (event) => {
    const tab = event.target instanceof Element ? event.target.closest('[data-type-tab]') : null;
    if (!tab) return;
    switchCollectionType(tab.dataset.typeTab, false);
  });
  tabsEl.addEventListener('keydown', (event) => {
    const tab = event.target instanceof Element ? event.target.closest('[data-type-tab]') : null;
    if (!tab) return;
    const currentIndex = state.catOrder.indexOf(tab.dataset.typeTab);
    let nextIndex = null;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % state.catOrder.length;
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + state.catOrder.length) % state.catOrder.length;
    if (event.key === 'Home') nextIndex = 0;
    if (event.key === 'End') nextIndex = state.catOrder.length - 1;
    if (nextIndex == null) return;
    event.preventDefault();
    switchCollectionType(state.catOrder[nextIndex], true);
  });

  bindFilterMenu();
  fillFilterSelect();

  const searchInput = $('#collection-search');
  const clearButton = $('#collection-search-clear');
  searchInput.addEventListener('input', () => {
    const value = searchInput.value;
    clearButton.hidden = !value;
    clearTimeout(state.searchDebounce);
    state.searchDebounce = setTimeout(() => {
      if (state.currentView?.name !== 'collections') return;
      state.view.q = value;
      state.view.limit = PAGE_SIZE;
      writeCollectionsHash();
      refreshCollectionsGrid();
    }, 140);
  });
  clearButton.addEventListener('click', () => {
    clearTimeout(state.searchDebounce);
    searchInput.value = '';
    clearButton.hidden = true;
    state.view.q = '';
    state.view.limit = PAGE_SIZE;
    writeCollectionsHash();
    refreshCollectionsGrid();
    searchInput.focus();
  });

  refreshCollectionsGrid();

  if (state.pendingFocusSearch) {
    state.pendingFocusSearch = false;
    requestAnimationFrame(() => searchInput.focus());
  }
}

function filterLabel(value) {
  if (value === 'all') return '所有';
  return value.startsWith('genre:') ? value.slice(6) : '所有';
}

function filterOptionHTML(value, label, selected) {
  return `
    <button class="mdui-menu-item" type="button" role="option" data-filter-value="${esc(value)}" aria-selected="${selected}" tabindex="-1">
      <span class="mdui-menu-item-label">${esc(label)}</span>${icon('check', 'mdui-menu-check')}
    </button>`;
}

function getFilterMenuParts() {
  const trigger = $('#collection-filter');
  const menu = $('#collection-filter-menu');
  const wrap = trigger?.closest('.mdui-select');
  return { trigger, menu, wrap };
}

function isFilterMenuOpen() {
  const { trigger, menu } = getFilterMenuParts();
  return Boolean(trigger && menu && !menu.hidden && trigger.getAttribute('aria-expanded') === 'true');
}

function filterMenuItems(menu = $('#collection-filter-menu')) {
  return menu ? $$('.mdui-menu-item', menu) : [];
}

function openFilterMenu(focusTarget = 'selected') {
  const { trigger, menu, wrap } = getFilterMenuParts();
  if (!trigger || !menu) return;
  menu.hidden = false;
  trigger.setAttribute('aria-expanded', 'true');
  wrap?.classList.add('is-open');
  const items = filterMenuItems(menu);
  if (!items.length) return;
  let target = items.find((item) => item.getAttribute('aria-selected') === 'true') || items[0];
  if (focusTarget === 'first') target = items[0];
  else if (focusTarget === 'last') target = items[items.length - 1];
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'nearest' });
}

function closeFilterMenu({ focusTrigger = false } = {}) {
  const { trigger, menu, wrap } = getFilterMenuParts();
  if (!trigger || !menu) return;
  menu.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
  wrap?.classList.remove('is-open');
  if (focusTrigger) trigger.focus({ preventScroll: true });
}

function toggleFilterMenu() {
  if (isFilterMenuOpen()) closeFilterMenu();
  else openFilterMenu('selected');
}

function handleFilterMenuKeydown(event) {
  const menu = event.currentTarget;
  const items = filterMenuItems(menu);
  if (!items.length) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    closeFilterMenu({ focusTrigger: true });
    return;
  }
  if (event.key === 'Tab') {
    closeFilterMenu();
    return;
  }
  const index = items.indexOf(document.activeElement);
  let nextIndex = null;
  if (event.key === 'ArrowDown') nextIndex = index < 0 ? 0 : (index + 1) % items.length;
  else if (event.key === 'ArrowUp') nextIndex = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = items.length - 1;
  else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    if (index >= 0) items[index].click();
    return;
  }
  if (nextIndex == null) return;
  event.preventDefault();
  items[nextIndex].focus({ preventScroll: true });
  items[nextIndex].scrollIntoView({ block: 'nearest' });
}

function bindFilterMenu() {
  const { trigger, menu } = getFilterMenuParts();
  if (!trigger || !menu) return;
  trigger.addEventListener('click', toggleFilterMenu);
  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openFilterMenu('selected');
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      openFilterMenu(event.key === 'Home' ? 'first' : 'last');
    } else if (event.key === 'Escape' && isFilterMenuOpen()) {
      event.preventDefault();
      closeFilterMenu();
    }
  });
  menu.addEventListener('click', (event) => {
    const option = event.target instanceof Element ? event.target.closest('[data-filter-value]') : null;
    if (!option) return;
    applyCollectionFilter(option.dataset.filterValue || 'all', { focusTrigger: true });
  });
  menu.addEventListener('keydown', handleFilterMenuKeydown);
}

function applyCollectionFilter(value, { focusTrigger = true } = {}) {
  if (!state.currentView || state.currentView.name !== 'collections') return;
  const meta = state.metaById[state.view.type];
  const valid =
    value === 'all' ||
    (value.startsWith('genre:') && meta.genres.some((genre) => genre.name === value.slice(6)));
  if (!valid) return;
  state.view.filter = value;
  state.view.limit = PAGE_SIZE;
  writeCollectionsHash();
  fillFilterSelect();
  refreshCollectionsGrid();
  if (focusTrigger) $('#collection-filter')?.focus({ preventScroll: true });
}

function fillFilterSelect() {
  const trigger = $('#collection-filter');
  const menu = $('#collection-filter-menu');
  const label = $('#collection-filter-label');
  if (!trigger || !menu || !label) return;
  const meta = state.metaById[state.view.type];
  let filter = state.view.filter;
  if (filter.startsWith('genre:')) {
    if (!meta.genres.some((genre) => genre.name === filter.slice(6))) filter = 'all';
  } else {
    filter = 'all';
  }
  state.view.filter = filter;
  const options = [filterOptionHTML('all', '所有', filter === 'all')];
  if (meta.genres.length) {
    options.push('<div class="mdui-menu-divider" role="separator"></div>');
    for (const genre of meta.genres) {
      const value = `genre:${genre.name}`;
      options.push(filterOptionHTML(value, genre.name, filter === value));
    }
  }
  menu.innerHTML = options.join('');
  label.textContent = filterLabel(filter);
  trigger.title = `筛选：${label.textContent}`;
  trigger.setAttribute('aria-label', `筛选收藏品：${label.textContent}`);
  closeFilterMenu();
}

function updateCollectionTabs() {
  const type = state.view.type;
  for (const tab of $$('[data-type-tab]')) {
    const active = tab.dataset.typeTab === type;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  const grid = $('#collections-grid');
  if (grid) grid.setAttribute('aria-labelledby', `tab-${type}`);
}

async function switchCollectionType(type, focusTab = false) {
  if (!state.catOrder.includes(type)) return;
  const seq = state.routeSeq;
  if (!state.loaded[type]) {
    try {
      await ensureCategory(type);
    } catch (error) {
      console.error(`[SDGB Collections] Failed to load ${type}:`, error);
      showSnackbar('收藏品数据加载失败，请稍后重试');
      return;
    }
    if (seq !== state.routeSeq || state.currentView?.name !== 'collections') return;
  }
  const view = state.view;
  view.type = type;
  view.limit = PAGE_SIZE;
  const meta = state.metaById[type];
  if (view.filter.startsWith('genre:')) {
    if (!meta.genres.some((entry) => entry.name === view.filter.slice(6))) {
      view.filter = 'all';
    }
  } else {
    view.filter = 'all';
  }
  writeCollectionsHash();
  updateCollectionTabs();
  fillFilterSelect();
  refreshCollectionsGrid();
  if (focusTab) $(`[data-type-tab="${type}"]`)?.focus();
  window.scrollTo(0, 0);
  resetTopbar();
}

function getFilteredCollectionItems() {
  const view = state.view;
  let items = state.cats[view.type] || [];
  if (view.filter.startsWith('genre:')) {
    const genre = view.filter.slice(6);
    items = items.filter((item) => item.genre === genre);
  }
  const tokens = norm(view.q).split(/\s+/).filter(Boolean);
  if (tokens.length) {
    items = items.filter((item) => tokens.every((token) => item._search.includes(token)));
  }
  return items;
}

function collectionEmptyHTML() {
  return `
    <div class="collection-state">
      ${icon('search')}
      <p>没有找到符合条件的${esc(TYPE_LABELS[state.view.type])}</p>
      <button class="mdui-button tonal" type="button" data-clear-filters>清除筛选</button>
    </div>`;
}

function refreshCollectionsGrid() {
  if (state.currentView?.name !== 'collections') return;
  const view = state.view;
  const meta = state.metaById[view.type];
  const filtered = getFilteredCollectionItems();
  const shown = filtered.slice(0, view.limit);
  const grid = $('#collections-grid');
  const countEl = $('#collection-count');
  if (countEl) countEl.textContent = `${filtered.length} 件${meta.label}`;
  if (grid) {
    grid.setAttribute('aria-labelledby', `tab-${view.type}`);
    grid.innerHTML = shown.length
      ? shown.map((item, index) => collectionCardHTML(item, view.type, index)).join('')
      : collectionEmptyHTML();
  }
  renderLoadMore(filtered.length, shown.length);
  disconnectCollectionObserver();
  if (shown.length < filtered.length) observeLoadMore();
  refreshTitleMarquees();
}

function renderLoadMore(total, shownCount) {
  const wrap = $('#load-more-wrap');
  if (!wrap) return;
  if (shownCount < total) {
    wrap.innerHTML = `
      <div class="loading-indicator" id="load-more-sentinel">
        <span class="loading-text">正在加载更多...</span>
        <button class="text-button" type="button" data-load-more>点击加载</button>
      </div>`;
  } else {
    wrap.innerHTML = '';
  }
}

function loadMoreCollections() {
  if (state.currentView?.name !== 'collections') return;
  const view = state.view;
  const filtered = getFilteredCollectionItems();
  if (view.limit >= filtered.length) {
    renderLoadMore(filtered.length, filtered.length);
    disconnectCollectionObserver();
    return;
  }
  const oldLimit = view.limit;
  view.limit = Math.min(filtered.length, oldLimit + PAGE_SIZE);
  writeCollectionsHash();
  const nextItems = filtered.slice(oldLimit, view.limit);
  const grid = $('#collections-grid');
  if (grid && nextItems.length) {
    grid.insertAdjacentHTML(
      'beforeend',
      nextItems.map((item, index) => collectionCardHTML(item, view.type, oldLimit + index)).join(''),
    );
  }
  renderLoadMore(filtered.length, view.limit);
  disconnectCollectionObserver();
  if (view.limit < filtered.length) observeLoadMore();
  refreshTitleMarquees();
}

function disconnectCollectionObserver() {
  if (state.observer) {
    state.observer.disconnect();
    state.observer = null;
  }
}

function observeLoadMore() {
  if (!('IntersectionObserver' in window)) return;
  const sentinel = $('#load-more-sentinel');
  if (!sentinel) return;
  state.observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting) && state.currentView?.name === 'collections') {
        loadMoreCollections();
      }
    },
    { rootMargin: '220px 0px' },
  );
  state.observer.observe(sentinel);
}

function clearCollectionFilters() {
  if (state.currentView?.name !== 'collections') return;
  clearTimeout(state.searchDebounce);
  state.view.q = '';
  state.view.filter = 'all';
  state.view.limit = PAGE_SIZE;
  const input = $('#collection-search');
  if (input) input.value = '';
  const clearButton = $('#collection-search-clear');
  if (clearButton) clearButton.hidden = true;
  writeCollectionsHash();
  fillFilterSelect();
  refreshCollectionsGrid();
}

function focusCollectionSearch() {
  closeFilterMenu();
  if (state.currentView?.name === 'collections') {
    const input = $('#collection-search');
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
    return;
  }
  state.pendingFocusSearch = true;
  if (location.hash === '#/collections') {
    state.currentView = null;
    handleLocationChange();
  } else {
    location.hash = '#/collections';
  }
}

/* --------------------------------------------------------------------------
   Collection cards (MDUI reference layout)
   -------------------------------------------------------------------------- */

function collectionCardHTML(item, cat, index = 0) {
  const meta = state.metaById[cat];
  let content = '';
  if (cat === 'title') {
    content = `
      <div class="title-content">
        <div class="title-header">${titleBadgeHTML(item)}</div>
        <div class="title-info">
          <p class="collection-description">${esc(item.condRaw || '')}</p>
          <span class="collection-id">#${item.code}</span>
        </div>
      </div>`;
  } else if (cat === 'icon' || cat === 'chara' || cat === 'partner') {
    const img = item.img
      ? `<img class="collection-image square" src="${esc(item.img)}" alt="" loading="lazy" decoding="async">`
      : `<div class="collection-image-placeholder square">${icon('image')}</div>`;
    const description =
      cat === 'partner'
        ? ''
        : `<p class="collection-description">${esc(item.genreRaw || '')}</p>`;
    const inlineId = cat === 'chara' ? `<span class="collection-id-inline">#${item.code}</span>` : '';
    const metaId =
      cat === 'icon' || cat === 'partner' ? `<span class="collection-id">#${item.code}</span>` : '';
    content = `
      <div class="other-content icon-layout">
        ${img}
        <div class="collection-info">
          <div class="collection-header">
            <h3 class="collection-name">${esc(item._name)}</h3>${inlineId}
          </div>
          ${description}
          <div class="collection-meta">${metaId}</div>
        </div>
      </div>`;
  } else {
    const img = item.img
      ? `<img class="collection-image ${cat}" src="${esc(item.img)}" alt="" loading="lazy" decoding="async">`
      : `<div class="collection-image-placeholder ${cat}">${icon('image')}</div>`;
    content = `
      <div class="other-content plate-frame-layout">
        ${img}
        <div class="collection-info">
          <div class="collection-header">
            <h3 class="collection-name">${esc(item._name)}</h3><span class="collection-id-inline">#${item.code}</span>
          </div>
          <p class="collection-description">${esc(item.genreRaw || '')}</p>
          <div class="collection-meta"></div>
        </div>
      </div>`;
  }
  return `
    <article class="collection-card" style="--i:${Math.min(index, 12)}">
      <a class="card-main" href="#/item/${cat}/${item.id}" data-open="${item._key}" aria-label="查看${esc(meta.label)}：${esc(item._name)}">${content}</a>
    </article>`;
}

function titleBadgeHTML(item) {
  return `
    <div class="title-color-wrapper">
      <div class="title-color-indicator title-color-${titleColorKey(item.rare)}"></div>
      <h3 class="title-name" title="${esc(item._name)}">${esc(item._name)}</h3>
    </div>`;
}

/* --------------------------------------------------------------------------
   Detail dialog
   -------------------------------------------------------------------------- */

function detailHeroHTML(item, cat) {
  if (cat === 'title') {
    return titleBadgeHTML(item);
  }
  if (cat === 'icon' || cat === 'chara' || cat === 'partner') {
    const src = cat === 'partner' ? item.art || item.img : item.img;
    if (src) {
      // Copyright partners show a tall navigation-character sprite instead of
      // the square result illustration.
      const portrait = cat === 'partner' && item.isCopyright && item.art ? ' portrait' : '';
      return `<img class="collection-image square detail-hero-image${portrait}" src="${esc(src)}" alt="${esc(item._name)}" decoding="async">`;
    }
    return `<div class="detail-placeholder">${icon('image')}<span>暂无立绘</span></div>`;
  }
  return `<img class="collection-image ${cat} detail-hero-image" src="${esc(item.img)}" alt="${esc(item._name)}" decoding="async">`;
}

function detailRowsHTML(item, cat) {
  const rows = [];
  rows.push(
    `<button class="collection-info-item clickable" type="button" data-detail-copy title="点击复制编号">${icon('numbers', 'info-icon')}<span class="info-text">#${item.code}</span></button>`,
  );
  rows.push(
    (() => {
      const typeId = state.metaById[cat]?.typeId;
      const typeIdBadge =
        typeof typeId === 'number'
          ? `<span class="type-id" data-type-id="${typeId}"> ID: ${typeId}</span>`
          : '';
      return `<div class="collection-info-item">${icon(state.metaById[cat].icon || 'category', 'info-icon')}<span class="info-text">${esc(TYPE_LABELS[cat])}${typeIdBadge}</span></div>`;
    })(),
  );
  if (item.genreRaw) {
    rows.push(
      `<div class="collection-info-item">${icon('category', 'info-icon')}<span class="info-text">${esc(item.genreRaw)}</span></div>`,
    );
  }
  if (item.versionShort) {
    rows.push(
      `<div class="collection-info-item">${icon('history', 'info-icon')}<span class="info-text">Ver ${esc(item.versionShort)}</span></div>`,
    );
  }
  let extra = null;
  if (cat === 'title') {
    extra = { icon: 'star', text: item.rare || '' };
  } else if (cat === 'icon' || cat === 'plate') {
    if (item.isDefault) extra = { icon: 'verified', text: '默认收录' };
  } else if (cat === 'frame') {
    if (item.isEffect) extra = { icon: 'auto_awesome', text: '动态特效' };
    else if (item.isDefault) extra = { icon: 'verified', text: '默认收录' };
  } else if (cat === 'chara') {
    if (item.isDisabled) extra = { icon: 'lock', text: '已停用' };
    else if (item.color) extra = { icon: 'palette', text: `系列：${item.color}` };
  } else if (cat === 'partner') {
    if (item.isCopyright) extra = { icon: 'lock', text: '版权联动' };
    else if (item.isDefault) extra = { icon: 'verified', text: '初始搭档' };
  }
  if (extra) {
    rows.push(
      `<div class="collection-info-item">${icon(extra.icon, 'info-icon')}<span class="info-text">${esc(extra.text)}</span></div>`,
    );
  }
  return rows.join('');
}

function detailNotesHTML(item, cat) {
  const notes = [];
  if (cat === 'chara' && item.isDisabled) {
    notes.push('该条目被标记为停用，当前资源包中没有对应素材。');
  }
  if (cat === 'partner' && item.isCopyright && item.art) {
    /* notes.push('该版权联动搭档在游戏内没有专属结算立绘，此处展示其导航角色（ナビキャラ）的整身立绘。'); */
  } else if (cat === 'partner' && !item.art) {
    notes.push('该版权联动搭档未提供专属全身立绘，当前以搭档图标展示。');
  }
  return notes.map((note) => `<p class="collection-note">${esc(note)}</p>`).join('');
}

/* --------------------------------------------------------------------------
    Partner voice audition (clips decoded from Voice_Partner ACB/AWB banks)
    -------------------------------------------------------------------------- */

function voiceFileList(item) {
  const list = [];
  for (const voice of item.voices || []) {
    for (const file of voice.files || []) {
      list.push({ name: voice.name, file, tags: voice.tags || [] });
    }
  }
  return list;
}

function detailVoicesHTML(item, cat) {
  if (cat !== 'partner' || !item.voices?.length) return '';
  return `
    <section class="partner-voice" aria-label="搭档语音">
      <div class="voice-header">
        <h3>搭档语音</h3>
      </div>
      <div class="voice-controls">
        <button class="mdui-button tonal" type="button" data-voice-random>${icon('casino')}随机播放语音</button>
        <button class="icon-button" type="button" data-voice-stop aria-label="停止播放" title="停止播放">${icon('stop_circle')}</button>
      </div>
    </section>`;
}

function stopVoicePlayback() {
  const audio = state.voiceAudio;
  if (audio) {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
  }
  if (state.voiceItem) {
    state.voiceItem.classList.remove('is-playing');
    state.voiceItem = null;
  }
  state.voiceFile = null;
}

function playVoice(url, name, button = null) {
  if (!state.voiceAudio) state.voiceAudio = new Audio();
  const audio = state.voiceAudio;
  if (button && state.voiceItem === button && !audio.paused) {
    stopVoicePlayback();
    return;
  }
  if (state.voiceItem) state.voiceItem.classList.remove('is-playing');
  state.voiceItem = button;
  state.voiceFile = url;
  if (button) button.classList.add('is-playing');
  audio.pause();
  audio.src = url;
  audio.play().catch(() => {
    showSnackbar('语音播放失败');
    stopVoicePlayback();
    return;
  });
  audio.onended = () => {
    if (state.voiceFile === url) stopVoicePlayback();
  };
  audio.onerror = () => {
    showSnackbar('语音文件不存在或无法播放');
    stopVoicePlayback();
  };
}

function playRandomVoice() {
  const item = state.currentItem?.item;
  if (!item) return;
  const files = voiceFileList(item);
  if (!files.length) return;
  let pick = files[Math.floor(Math.random() * files.length)];
  if (files.length > 1 && pick.file === state.voiceFile) {
    pick = files[(files.indexOf(pick) + 1) % files.length];
  }
  playVoice(pick.file, pick.name);
}

function fillDetail(cat, item) {
  const list = getDetailList(cat, item.id);
  let index = list.findIndex((entry) => entry.id === item.id);
  if (index < 0) {
    list.push(item);
    index = list.length - 1;
  }
  state.currentItem = { cat, item, list, index };
  const rawCond = item.condRaw ?? item.cond ?? '';
  const requirements = rawCond
    ? `<p class="requirement-text">${esc(rawCond)}</p>`
    : `<div class="requirements-empty">暂无获取说明</div>`;
  dom.detailDialog.innerHTML = `
    <div class="dialog-shell">
      <div class="dialog-app-bar">
        <h2 class="dialog-bar-title" id="detail-bar-title">${esc(item._name)}</h2>
        <button class="icon-button" type="button" data-detail-close aria-label="关闭" title="关闭">${icon('close')}</button>
      </div>
      <div class="dialog-content">
        <div class="collection-detail">
          <div class="collection-hero">
            ${detailHeroHTML(item, cat)}
            <div class="collection-summary">${detailRowsHTML(item, cat)}</div>
          </div>
          ${detailNotesHTML(item, cat)}
          ${detailVoicesHTML(item, cat)}
          <section class="requirements" aria-label="获取说明">
            <h3>获取说明</h3>
            ${requirements}
          </section>
        </div>
      </div>
      <div class="dialog-bar-actions">
        <button class="icon-button" type="button" data-detail-prev aria-label="上一件" title="上一件"${index <= 0 ? ' disabled' : ''}>${icon('chevron_left')}</button>
        <button class="icon-button" type="button" data-detail-next aria-label="下一件" title="下一件"${index >= list.length - 1 ? ' disabled' : ''}>${icon('chevron_right')}</button>
      </div>
    </div>`;
  const content = $('.dialog-content', dom.detailDialog);
  if (content) content.scrollTop = 0;
  refreshTitleMarquees();
}

function getDetailList(cat, id) {
  let list = null;
  if (state.currentView?.name === 'collections' && state.view.type === cat) {
    list = getFilteredCollectionItems();
  }
  if (!list || !list.some((item) => item.id === id)) list = state.cats[cat];
  return list;
}

function showDetail(cat, id) {
  const item = state.catMap[cat]?.get(id);
  if (!item) return false;
  closeFilterMenu();
  disconnectCollectionObserver();
  fillDetail(cat, item);
  if (!dom.detailDialog.open) {
    dom.detailDialog.showModal();
    syncModalLock();
    raiseSnackbarToTopLayer();
  }
  refreshTitleMarquees();
  return true;
}

function openItemFromContext(cat, id) {
  const item = state.catMap[cat]?.get(id);
  if (!item) {
    showSnackbar('未找到该收藏品');
    return;
  }
  if (dom.detailDialog.open) return;
  const originHash = state.currentView?.hash || location.hash || collectionsHash(state.view);
  state.itemContext = {
    originHash,
    scrollY: window.scrollY,
  };
  history.pushState({ sdgbItem: true }, '', `#/item/${cat}/${id}`);
  showDetail(cat, id);
}

async function handleItemRoute(route, seq = state.routeSeq) {
  if (!state.catOrder.includes(route.cat)) {
    showSnackbar('未找到该收藏品');
    history.replaceState(null, '', '#/collections');
    handleLocationChange();
    return;
  }
  if (!state.loaded[route.cat]) {
    try {
      await ensureCategory(route.cat);
    } catch (error) {
      console.error(`[SDGB Collections] Failed to load ${route.cat}:`, error);
      if (seq === state.routeSeq) {
        showSnackbar('收藏品数据加载失败，请稍后重试');
        history.replaceState(null, '', '#/collections');
        handleLocationChange();
      }
      return;
    }
    if (seq !== state.routeSeq) return;
  }
  if (!Number.isFinite(route.id) || !state.catMap[route.cat]?.has(route.id)) {
    showSnackbar('未找到该收藏品');
    history.replaceState(null, '', '#/collections');
    handleLocationChange();
    return;
  }
  if (dom.detailDialog.open) {
    showDetail(route.cat, route.id);
    return;
  }
  const suitable =
    state.currentView?.name === 'collections' && state.view.type === route.cat && !dom.detailDialog.open;
  if (!suitable) {
    state.view = { type: route.cat, q: '', filter: 'all', limit: PAGE_SIZE };
    state.currentView = { name: 'collections', hash: '' };
    renderCollectionsView();
    state.currentView.hash = collectionsHash(state.view);
  }
  const originHash = state.currentView?.hash || collectionsHash(state.view);
  state.itemContext = {
    originHash,
    scrollY: suitable ? window.scrollY : 0,
  };
  showDetail(route.cat, route.id);
}

function closeDetail() {
  if (!dom.detailDialog.open) return;
  stopVoicePlayback();
  const context = state.itemContext;
  const target = state.currentView?.hash || context?.originHash || collectionsHash(state.view);
  dom.detailDialog.close();
  state.currentItem = null;
  state.itemContext = null;
  if (location.hash !== target) history.replaceState(null, '', target);
  if (state.currentView && state.currentView.hash === target) {
    if (context && typeof context.scrollY === 'number') window.scrollTo(0, context.scrollY);
  } else {
    handleLocationChange();
  }
  syncModalLock();
}

function stepDetail(delta) {
  if (!state.currentItem) return;
  stopVoicePlayback();
  const { cat, list, index } = state.currentItem;
  const nextIndex = index + delta;
  if (nextIndex < 0 || nextIndex >= list.length) return;
  const nextItem = list[nextIndex];
  history.replaceState({ sdgbItem: true }, '', `#/item/${cat}/${nextItem.id}`);
  fillDetail(cat, nextItem);
}

async function copyDetailId() {
  if (!state.currentItem) return;
  const text = state.currentItem.item.code;
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else throw new Error('clipboard unavailable');
  } catch (_) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      document.execCommand('copy');
    } catch (_) {
      /* best effort */
    }
    textarea.remove();
  }
  showSnackbar(`已复制 ${text}`);
}

/* --------------------------------------------------------------------------
   Global events
   -------------------------------------------------------------------------- */

function handleGlobalClick(event) {
  if (!(event.target instanceof Element)) return;
  const target = event.target;

  if (isFilterMenuOpen() && !target.closest('#collection-select')) {
    closeFilterMenu();
  }

  if (target.closest('[data-detail-close]')) {
    closeDetail();
    return;
  }
  if (target.closest('[data-detail-copy]')) {
    copyDetailId();
    return;
  }
  if (target.closest('[data-voice-random]')) {
    playRandomVoice();
    return;
  }
  if (target.closest('[data-voice-stop]')) {
    stopVoicePlayback();
    return;
  }
  const prevButton = target.closest('[data-detail-prev]');
  if (prevButton) {
    if (!prevButton.disabled) stepDetail(-1);
    return;
  }
  const nextButton = target.closest('[data-detail-next]');
  if (nextButton) {
    if (!nextButton.disabled) stepDetail(1);
    return;
  }

  const openTrigger = target.closest('[data-open]');
  if (openTrigger) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const [cat, rawId] = openTrigger.dataset.open.split(':');
    openItemFromContext(cat, Number(rawId));
    return;
  }

  if (target.closest('[data-load-more]')) {
    loadMoreCollections();
    return;
  }
  if (target.closest('[data-clear-filters]')) {
    clearCollectionFilters();
  }
}

function bindStaticEvents() {
  window.addEventListener('hashchange', () => handleLocationChange());
  window.addEventListener('scroll', handleWindowScroll, { passive: true });
  window.addEventListener('resize', refreshTitleMarquees);
  observeFonts();
  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      scheduleFontScan();
      refreshTitleMarquees();
    });
  }
  if (document.fonts?.addEventListener) {
    document.fonts.addEventListener('loadingdone', () => {
      scheduleFontScan();
      refreshTitleMarquees();
    });
  }
  dom.themeToggle?.addEventListener('click', toggleTheme);

  dom.detailDialog?.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDetail();
  });
  dom.detailDialog?.addEventListener('click', (event) => {
    if (event.target === dom.detailDialog) closeDetail();
  });
  dom.detailDialog?.addEventListener('close', syncModalLock);

  document.addEventListener('click', handleGlobalClick);
  document.addEventListener('pointerdown', handleRipple);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isFilterMenuOpen()) {
      event.preventDefault();
      closeFilterMenu({ focusTrigger: true });
      return;
    }
    const target = event.target;
    const typing =
      target instanceof HTMLElement &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey && !dom.detailDialog.open) {
      event.preventDefault();
      focusCollectionSearch();
    }
  });
}

init();
