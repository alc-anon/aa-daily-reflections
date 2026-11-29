// The same as the language buttons in index.html. This script runs in <head>,
// before those exist, so it can't read them.
const LANGUAGES = ['en', 'de', 'es', 'fr', 'ja', 'pt-br', 'ru'];

let currentLang = parseLangParam() || localStorage.getItem('aa-lang') || 'en';
document.documentElement.lang = currentLang;
let currentDate = parseDateParam() || new Date();
let songInURL = parseSongParam(); // 1-based song index; null unless ?song= was in the URL

// Each data file is downloaded and parsed once per visit, then reused, so
// moving between days doesn't fetch the whole year's reflections again.
const jsonFiles = new Map();

function loadJSON(url) {
  if (!jsonFiles.has(url)) {
    jsonFiles.set(url, fetch(url).then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      return response.json();
    }).catch((err) => {
      jsonFiles.delete(url); // try again next time, e.g. once back online
      throw err;
    }));
  }
  return jsonFiles.get(url);
}

// Start downloading what the first render needs straight away, without
// waiting for the rest of the page's scripts.
loadJSON(`data/labels-${currentLang}.json`).catch(() => {});
loadJSON(`data/reflections-${currentLang}.json`).catch(() => {});

document.addEventListener('DOMContentLoaded', () => {
  const datePicker = document.getElementById('date-picker');

  // Language buttons
  showActiveLanguage();
  for (const btn of document.querySelectorAll('#lang-toggle [data-lang]')) {
    btn.addEventListener('click', () => setLanguage(btn.dataset.lang));
  }

  // Hidden date input, opened by the calendar link
  const year = currentDate.getFullYear();
  datePicker.min = `${year}-01-01`;
  datePicker.max = `${year}-12-31`;
  datePicker.value = toInputValue(currentDate);
  datePicker.addEventListener('change', () => {
    if (!datePicker.value) return;
    const [y, m, d] = datePicker.value.split('-').map(Number);
    setCurrentDate(new Date(y, m - 1, d));
  });

  onClick('date-picker-link', () => {
    if (datePicker.showPicker) datePicker.showPicker();
    else datePicker.click();
  });
  onClick('prev-link', () => step(-1));
  onClick('next-link', () => step(1));
  onClick('random-link', () => {
    const daysInYear = new Date(year, 1, 29).getMonth() === 1 ? 366 : 365;
    setCurrentDate(new Date(year, 0, 1 + Math.floor(Math.random() * daysInYear)));
  });

  // Keyboard: left/right arrow keys
  document.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (document.body.classList.contains('modal-open')) return;
    if (e.key === 'ArrowLeft') step(-1);
    else if (e.key === 'ArrowRight') step(1);
  });

  // Touch: horizontal swipes
  let touchStart = null;
  document.addEventListener('touchstart', (e) => {
    // Ignore multi-finger gestures (e.g. pinch-zoom)
    const ignore = e.touches.length > 1 || document.body.classList.contains('modal-open');
    touchStart = ignore ? null : { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!touchStart) return;
    const dx = e.changedTouches[0].clientX - touchStart.x;
    const dy = e.changedTouches[0].clientY - touchStart.y;
    touchStart = null;
    // Only count clearly horizontal swipes, so vertical scrolling with some
    // sideways drift doesn't change the day.
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    step(dx < 0 ? 1 : -1);
  }, { passive: true });

  window.addEventListener('popstate', () => setCurrentDate(parseDateParam() || new Date(), null, false));

  // Theme toggle: shown on any input, fades after MODE_TOGGLE_FADE_MS
  // without any (style.css keeps it shown while its menu is open).
  const MODE_TOGGLE_FADE_MS = 750;
  const modeToggle = document.querySelector('.bd-mode-toggle');
  let fadeTimer = null;
  const showModeToggle = () => {
    modeToggle.classList.remove('faded');
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => modeToggle.classList.add('faded'), MODE_TOGGLE_FADE_MS);
  };
  showModeToggle();
  for (const type of ['pointermove', 'pointerdown', 'keydown']) {
    document.addEventListener(type, showModeToggle, { passive: true });
  }

  // Re-fit the labels whenever their space changes (window size, buttons shown).
  const labelSpace = new ResizeObserver(fitLabels);
  labelSpace.observe(document.querySelector('header'));
  labelSpace.observe(document.getElementById('lang-toggle'));

  loadLabels();
  loadReflection().then(initMusic);
});

function onClick(id, handler) {
  document.getElementById(id).addEventListener('click', (e) => {
    e.preventDefault();
    handler();
  });
}

// ---------------------------------------------------------------- URL + date

function urlParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

function parseLangParam() {
  const lang = urlParam('lang');
  return LANGUAGES.includes(lang) ? lang : null;
}

function parseSongParam() {
  const n = parseInt(urlParam('song'), 10);
  return n >= 1 ? n : null;
}

// ?date=YYYY-MM-DD; the year is always the current one.
function parseDateParam() {
  const [month, day] = (urlParam('date') || '').split('-').slice(1).map(Number);
  const date = new Date(new Date().getFullYear(), month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

function updateURL(push) {
  const params = new URLSearchParams({ lang: currentLang, date: toInputValue(currentDate) });
  if (songInURL !== null) params.set('song', songInURL);
  history[push ? 'pushState' : 'replaceState'](null, '', '?' + params);
}

function setLanguage(lang) {
  if (lang === currentLang) return;
  currentLang = lang;
  localStorage.setItem('aa-lang', lang);
  document.documentElement.lang = lang;
  showActiveLanguage();
  updateURL(false);
  loadLabels();
  loadReflection();
}

function showActiveLanguage() {
  for (const btn of document.querySelectorAll('#lang-toggle [data-lang]')) {
    const active = btn.dataset.lang === currentLang;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active);
  }
}

// `direction` ('next', 'prev' or null) picks which way the reflection slides.
function setCurrentDate(date, direction = null, push = true) {
  currentDate = date;
  document.getElementById('date-picker').value = toInputValue(date);
  updateURL(push);
  loadReflection(direction);
}

// Moves a day forward or back, wrapping around within the year.
function step(delta) {
  const year = currentDate.getFullYear();
  let date = new Date(year, currentDate.getMonth(), currentDate.getDate() + delta);
  if (date.getFullYear() > year) date = new Date(year, 0, 1);
  if (date.getFullYear() < year) date = new Date(year, 11, 31);
  setCurrentDate(date, delta > 0 ? 'next' : 'prev');
}

function toInputValue(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// ---------------------------------------------------------------- reflection

let latestReflectionRequest = 0;

function loadReflection(direction = null) {
  const request = ++latestReflectionRequest;
  const month = currentDate.getMonth() + 1;
  const day = currentDate.getDate();

  return loadJSON(`data/reflections-${currentLang}.json`)
    .then((reflections) => {
      // While a language's file is downloading, the user may have moved on;
      // only the latest request gets shown.
      if (request !== latestReflectionRequest) return;
      const entry = reflections.find((r) => r.month === month && r.day === day);
      if (!entry) throw new Error(`No reflection found for ${month}/${day}`);
      showReflection(entry, direction);
    })
    .catch((err) => console.error('Error loading reflection:', err.message));
}

const CONTENT_FIELDS = ['title', 'dateName', 'quote', 'reference', 'reflection', 'copyright'];

function updateContent(entry) {
  for (const field of CONTENT_FIELDS) document.getElementById(field).textContent = entry[field];
}

function currentContent() {
  return Object.fromEntries(CONTENT_FIELDS.map((field) => [field, document.getElementById(field).textContent]));
}

// The top of <main> and of the footer, measured from the bottom of the header.
function contentEdges() {
  const headerBottom = document.querySelector('header').getBoundingClientRect().bottom;
  return {
    top: document.querySelector('main').getBoundingClientRect().top - headerBottom,
    bottom: document.querySelector('footer').getBoundingClientRect().top - headerBottom,
  };
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// A change of reflection: the article fades out (sliding away from the
// direction of travel), its text is swapped, and it fades back in from the
// other side. With reduced motion, the text is just swapped.
//
// Meanwhile the article never moves vertically: <main>'s top stays where the
// old text is until the swap, then where the new text settles. Its bottom
// reaches down to the footer and eases from the footer's old position to its
// new one over the whole transition. Everything else follows through normal
// layout: the page and its shadow grow or shrink, and if the page gets too
// short for the scroll position, the browser pulls it up along with it.
const ARTICLE_OUT_MS = 200;
const ARTICLE_IN_MS = 500;
const TRANSITION_MS = ARTICLE_OUT_MS + ARTICLE_IN_MS;
let articleAnimation = null; // null until the first reflection is shown
let layoutAnimation = null;

function showReflection(entry, direction) {
  const article = document.querySelector('article');
  if (!articleAnimation) {
    updateContent(entry);
    articleAnimation = fadeArticleIn(0);
    return;
  }
  if (reducedMotion()) return updateContent(entry);

  const container = document.querySelector('.cover-container');
  const main = document.querySelector('main');
  const footer = document.querySelector('footer');
  const old = currentContent();

  // Read what's on screen before stopping a transition that's still running,
  // so a quick second navigation carries on from there.
  const from = contentEdges();
  const scroll = window.scrollY;
  const now = getComputedStyle(article);
  const articleFrom = { opacity: now.opacity, translate: now.translate };
  articleAnimation.cancel();
  if (layoutAnimation) layoutAnimation.cancel();
  container.classList.remove('resizing');

  // Where the new content settles: apply it, measure, and put the old
  // content back. This is synchronous, so it's never painted.
  updateContent(entry);
  const to = contentEdges();
  updateContent(old);

  // While .resizing is set, style.css places <main> from these.
  const swap = ARTICLE_OUT_MS / TRANSITION_MS;
  container.classList.add('resizing');
  const layout = main.animate([
    { '--content-top': from.top + 'px', '--content-bottom': from.bottom + 'px', easing: 'ease-in-out' },
    { '--content-top': from.top + 'px', offset: swap },
    { '--content-top': to.top + 'px', offset: swap },
    { '--content-top': to.top + 'px', '--content-bottom': to.bottom + 'px' },
  ], { duration: TRANSITION_MS, fill: 'forwards' });
  layout.onfinish = () => {
    container.classList.remove('resizing');
    layout.cancel();
  };
  layoutAnimation = layout;

  // Measuring gave the page its natural height for a moment, which may have
  // pulled the scroll position up. The animation holds the old layout again,
  // so put the scroll position back.
  window.scrollTo({ top: scroll, behavior: 'instant' });

  const shift = direction === 'next' ? -100 : direction === 'prev' ? 100 : 0; // % of its width
  articleAnimation = article.animate([articleFrom, { opacity: 0, translate: shift + '%' }],
    { duration: ARTICLE_OUT_MS, easing: 'ease', fill: 'forwards' });
  articleAnimation.finished.then(() => {
    updateContent(entry);
    articleAnimation = fadeArticleIn(-shift);
  }, () => { }); // cancelled by a newer change, which shows its own content

  // The footer text only changes with the language; fade it with the article.
  if (old.copyright !== (entry.copyright || '')) {
    footer.animate([{ opacity: 1 }, { opacity: 0, offset: swap }, { opacity: 1 }], TRANSITION_MS);
  }
}

// style.css hides the article until the first fade-in; `fill` keeps it shown.
function fadeArticleIn(shift) {
  return document.querySelector('article').animate(
    [{ opacity: 0, translate: shift + '%' }, { opacity: 1, translate: '0%' }],
    { duration: reducedMotion() ? 0 : ARTICLE_IN_MS, easing: 'ease', fill: 'forwards' });
}

// -------------------------------------------------------------------- labels

function loadLabels() {
  const lang = currentLang;
  loadJSON(`data/labels-${lang}.json`)
    .catch(() => loadJSON('data/labels-en.json'))
    .then((labels) => {
      if (lang !== currentLang) return; // the language changed again meanwhile
      renderLabels(labels);
      fitLabels();
      // Let other scripts (e.g. notifications.js) pick up the new language.
      window.currentLabels = labels;
      document.dispatchEvent(new Event('labelschange'));
    })
    .catch((err) => console.error('Error loading labels:', err.message));
}

// Each label fills the element with the same id. A label with a short
// version ("<key>-abbr") gets both, and fitLabels() shows one of them.
function renderLabels(labels) {
  const span = (className, text) => Object.assign(document.createElement('span'), { className, textContent: text });
  for (const [key, text] of Object.entries(labels)) {
    const el = document.getElementById(key);
    if (!el) continue;
    const abbr = labels[key + '-abbr'];
    if (abbr) el.replaceChildren(span('label-full', text), span('label-abbr', abbr));
    else el.textContent = text;
  }
}

// The navbar and the date navigation use their short labels when the full
// ones don't fit: they'd run past the edge (the title doesn't wrap) or wrap
// onto another line, making the box taller than the short labels do.
function fitLabels() {
  for (const box of document.querySelectorAll('nav.navbar, ul.nav-date')) {
    box.classList.remove('abbreviated');
    const fullOverflows = box.scrollWidth > box.clientWidth;
    const fullHeight = box.offsetHeight;
    box.classList.add('abbreviated');
    box.classList.toggle('abbreviated', fullOverflows || box.offsetHeight < fullHeight);
  }
}

// --------------------------------------------------------------------- music

const MUSIC_PAUSED_KEY = 'aa-music-paused';
let audioPlayer = null;

function initMusic() {
  return loadJSON('data/music.json').then((files) => {
    if (!files.length) return;

    // A song from the URL (bookmarked), otherwise a random one on each visit;
    // random songs stay out of the URL so a refresh picks a new one.
    if (songInURL > files.length) songInURL = null;
    const index = songInURL ? songInURL - 1 : Math.floor(Math.random() * files.length);

    trackURL = files[index];
    audioPlayer = new Audio();
    audioPlayer.loop = true;
    audioPlayer.volume = 0.3;

    const btn = document.getElementById('music-toggle');
    btn.hidden = false;
    btn.addEventListener('click', () => {
      if (audioPlayer.paused) {
        localStorage.removeItem(MUSIC_PAUSED_KEY);
        playMusic();
      } else {
        localStorage.setItem(MUSIC_PAUSED_KEY, 'true');
        audioPlayer.pause();
        showMusicPlaying(false);
      }
    });

    // Autoplay unless the user paused it last time. If the browser blocks
    // autoplay, start on an interaction instead.
    showMusicPlaying(false);
    if (!musicPausedByUser()) playMusic().catch(playMusicOnInteraction);
  }).catch((err) => console.error('Music unavailable:', err.message));
}

const musicPausedByUser = () => localStorage.getItem(MUSIC_PAUSED_KEY) === 'true';

// The whole track is downloaded before it plays, rather than streamed, so the
// service worker keeps a copy and it plays offline too. Nothing is downloaded
// unless music is meant to play.
let trackURL = null;
let trackLoaded = null;

function playMusic() {
  trackLoaded ??= fetch(trackURL)
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${trackURL}`);
      return response.blob();
    })
    .then((blob) => { audioPlayer.src = URL.createObjectURL(blob); })
    .catch((err) => {
      trackLoaded = null; // try again next time, e.g. once back online
      throw err;
    });
  return trackLoaded.then(() => audioPlayer.play()).then(() => showMusicPlaying(true));
}

// Tries on every interaction until the music plays: the first may come before
// the track has finished downloading, or while offline.
function playMusicOnInteraction() {
  const events = ['click', 'keydown', 'touchstart'];
  const stop = () => events.forEach((type) => document.removeEventListener(type, handler));
  const handler = () => {
    if (!audioPlayer.paused || musicPausedByUser()) return stop();
    playMusic().then(stop, () => { });
  };
  events.forEach((type) => document.addEventListener(type, handler));
}

function showMusicPlaying(playing) {
  const btn = document.getElementById('music-toggle');
  document.getElementById('music-icon').classList.toggle('music-playing', playing);
  btn.setAttribute('aria-label', playing ? 'Pause music' : 'Play music');
  btn.classList.toggle('active', playing);
}

// Register the service worker (needed for the "Install app" / "Add to Home
// screen" option). Relative path so it works under the GitHub Pages subpath.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.error('Service worker registration failed:', err);
    });
  });
}
