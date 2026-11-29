// Daily reminder notifications.
//
// GitHub Pages can't run code on a schedule, so a Cloudflare Worker (see
// /worker) stores each browser's push subscription with the chosen time,
// weekdays, time zone and language, and sends a Web Push at that time. The
// service worker (sw.js) then shows the title of the day's reflection.
(() => {
  const API = 'https://aa-daily-notify.aa-daily-notify.workers.dev';
  const STORAGE_KEY = 'aa-notify';
  const DEFAULT_PREFS = { enabled: false, time: '08:00', days: [0, 1, 2, 3, 4, 5, 6] };
  const SUNDAY_FIRST = ['en', 'ja', 'pt-br']; // the other languages start the week on Monday

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isInstalled = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  // iPhone and iPad only offer Web Push to apps added to the Home Screen.
  const needsInstall = isIOS && !isInstalled && !pushSupported;
  if (!pushSupported && !needsInstall) return;

  const $ = (id) => document.getElementById(id);
  const label = (key) => (window.currentLabels || {})[key] || '';
  const lang = () => document.documentElement.lang;
  const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

  const loadPrefs = () => ({ ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(STORAGE_KEY)) });
  const savePrefs = (prefs) => localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  const isOn = () => loadPrefs().enabled && pushSupported && Notification.permission === 'granted';

  // ------------------------------------------------------------ worker + push

  async function api(method, path, body) {
    const res = await fetch(API + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status}`);
    return res.json();
  }

  let vapidKey = null;
  async function getVapidKey() {
    vapidKey ??= (await api('GET', '/vapid-public-key')).key;
    return vapidKey;
  }

  function b64urlToBytes(s) {
    return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  }

  async function currentSubscription() {
    return (await navigator.serviceWorker.ready).pushManager.getSubscription();
  }

  // This browser's push subscription for the worker's key. Subscribes if
  // needed, and again if the worker's key has changed.
  async function subscribe() {
    const key = b64urlToBytes(await getVapidKey());
    const { pushManager } = await navigator.serviceWorker.ready;
    const sub = await pushManager.getSubscription();
    if (sub && String(new Uint8Array(sub.options.applicationServerKey)) === String(key)) return sub;
    await sub?.unsubscribe();
    return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  }

  // Tells the worker when and in which language to remind this browser.
  async function register(prefs) {
    const sub = await subscribe();
    const saved = { ...prefs, enabled: true, tz: timeZone(), lang: lang(), endpoint: sub.endpoint };
    await api('POST', '/subscriptions', {
      subscription: sub.toJSON(), time: saved.time, days: saved.days, tz: saved.tz, lang: saved.lang,
    });
    savePrefs(saved);
  }

  // Updates the worker if the language, time zone or push subscription has
  // changed since the reminder was saved.
  let syncing = false;
  async function sync() {
    const prefs = loadPrefs();
    if (!isOn() || syncing) return;
    syncing = true;
    try {
      const sub = await currentSubscription();
      if (sub?.endpoint !== prefs.endpoint || prefs.tz !== timeZone() || prefs.lang !== lang()) {
        await register(prefs);
      }
    } catch (err) {
      console.error('Reminder sync failed:', err);
    } finally {
      syncing = false;
    }
  }

  // ---------------------------------------------------------------------- UI

  function createBell() {
    const btn = document.createElement('button');
    btn.id = 'notify-toggle';
    btn.type = 'button';
    btn.className = 'lang-btn';
    btn.innerHTML = '<span class="icon icon-bell" aria-hidden="true"></span>';
    btn.addEventListener('click', openModal);
    $('lang-toggle').insertBefore(btn, $('music-toggle')); // before the music button, if it's there yet
    checkBrandAbbr(); // the bell widens the navbar's button row
  }

  function updateBell() {
    const btn = $('notify-toggle');
    const on = isOn();
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on);
    btn.setAttribute('aria-label', label('notifyButton'));
    btn.title = label('notifyButton');
    btn.firstChild.className = on ? 'icon icon-bell-fill' : 'icon icon-bell';
  }

  function renderDays(selected) {
    const first = SUNDAY_FIRST.includes(lang()) ? 0 : 1;
    // 2026-11-29 is a Sunday, so day 0–6 maps to Sunday–Saturday.
    const name = (day, weekday) => new Date(2026, 10, 29 + day).toLocaleDateString(lang(), { weekday });
    $('notify-days').innerHTML = [0, 1, 2, 3, 4, 5, 6].map((i) => {
      const day = (first + i) % 7;
      return `<input type="checkbox" class="btn-check" id="notify-day-${day}" value="${day}"
                autocomplete="off" ${selected.includes(day) ? 'checked' : ''}>
              <label class="btn btn-outline-secondary btn-sm" for="notify-day-${day}" data-day="${day}"
                title="${name(day, 'long')}">${name(day, 'short')}</label>`;
    }).join('');
  }

  const selectedDays = () =>
    [...document.querySelectorAll('#notify-days input:checked')].map((input) => Number(input.value));

  // `color` is a Bootstrap text colour: body-secondary, success or danger.
  function setStatus(key, color = 'body-secondary') {
    $('notify-status').textContent = key ? label(key) : '';
    $('notify-status').className = `small mt-3 text-${color}`;
  }

  function setBusy(busy) {
    ['notifySave', 'notifyDisable', 'notifyTest'].forEach((id) => { $(id).disabled = busy; });
  }

  function refreshModal() {
    const prefs = loadPrefs();
    $('notify-time').value = prefs.time;
    renderDays(prefs.days);
    $('notifyDisable').hidden = !isOn();
    $('notifyTest').hidden = !isOn();
    $('notify-fields').hidden = needsInstall;
    $('notifySave').hidden = needsInstall;
    if (needsInstall) setStatus('notifyMsgIosInstall');
    else if (Notification.permission === 'denied') setStatus('notifyMsgDenied', 'danger');
    else setStatus(null);
  }

  function openModal() {
    refreshModal();
    if (pushSupported) getVapidKey().catch(() => {}); // fetch it now so Save is quicker
    bootstrap.Modal.getOrCreateInstance($('notify-modal')).show();
  }

  async function onSave(event) {
    event.preventDefault();
    const time = $('notify-time').value;
    const days = selectedDays();
    if (!time) return $('notify-time').focus();
    if (!days.length) return setStatus('notifyMsgNoDays', 'danger');

    setBusy(true);
    setStatus(null);
    try {
      // Ask first, while still handling the click: browsers require that.
      const permission = await Notification.requestPermission();
      if (permission === 'denied') return setStatus('notifyMsgDenied', 'danger');
      if (permission !== 'granted') return; // the prompt was dismissed

      await register({ ...loadPrefs(), time, days });
      updateBell();
      refreshModal();
      setStatus('notifyMsgSaved', 'success');
    } catch (err) {
      console.error('Saving reminder failed:', err);
      setStatus('notifyMsgError', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function onDisable() {
    setBusy(true);
    try {
      const sub = await currentSubscription();
      if (sub) {
        await api('DELETE', '/subscriptions', { endpoint: sub.endpoint });
        await sub.unsubscribe();
      }
      savePrefs({ ...loadPrefs(), enabled: false, endpoint: null });
      updateBell();
      refreshModal();
      setStatus('notifyMsgOff');
    } catch (err) {
      console.error('Turning off reminder failed:', err);
      setStatus('notifyMsgError', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function onTest() {
    setBusy(true);
    try {
      const sub = await currentSubscription();
      await api('POST', '/test', { endpoint: sub.endpoint });
      setStatus('notifyMsgTestSent', 'success');
    } catch (err) {
      console.error('Test reminder failed:', err);
      setStatus('notifyMsgError', 'danger');
    } finally {
      setBusy(false);
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('notify-form').addEventListener('submit', onSave);
    $('notifyDisable').addEventListener('click', onDisable);
    $('notifyTest').addEventListener('click', onTest);
  });

  // Fires on first load and on every language switch. The first one adds the
  // bell: it can come before this script's DOMContentLoaded handler, but
  // always after script.js has added the language buttons.
  document.addEventListener('labelschange', () => {
    if (!$('notify-toggle')) createBell();
    updateBell();
    if ($('notify-modal').classList.contains('show')) renderDays(selectedDays());
    sync();
  });
})();
