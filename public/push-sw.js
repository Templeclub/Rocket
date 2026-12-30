// Notifications push (rappel du dimanche), importé par le service worker généré (vite.config.ts).
// Le message reçu est vide : le texte est composé ici, à partir de la base locale `desertusplan`,
// pour qu'aucune donnée d'entraînement ne passe par le service de notification.
// Mêmes règles que l'appli : l'objectif est celui du programme (semaine), le vélo regroupe extérieur et home-trainer.

const ASCESE_ENDURANCE = ['gravel', 'run', 'swim'];
const ASCESE_PHASE = { base: 'Base', development: 'Développement', specific: 'Spécifique', taper: 'Affûtage' };
const ASCESE_MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

function asceseToday(now) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now || new Date());
}
function asceseMonday(d) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return t.toISOString().slice(0, 10);
}
function asceseAddDays(d, n) {
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
/** 3h05, 45 min. */
function asceseHours(h) {
  const m = Math.round(h * 60);
  if (m < 60) return m + ' min';
  return Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0');
}
function asceseDay(d) {
  return +d.slice(8) + ' ' + ASCESE_MONTHS[+d.slice(5, 7) - 1];
}
function asceseReadAll(db, name) {
  return new Promise((res) => {
    try {
      const r = db.transaction(name, 'readonly').objectStore(name).getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => res([]);
    } catch (e) {
      res([]);
    }
  });
}
function asceseOpenDb() {
  return new Promise((res) => {
    const r = indexedDB.open('desertusplan');
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
    // Pas de base : on n'en crée pas une vide.
    r.onupgradeneeded = () => {
      r.transaction.abort();
      res(null);
    };
  });
}

/** Titre et texte de la notification du dimanche, d'après la base locale. */
async function asceseWeeklyText(now) {
  const invite = 'Fais le bilan et planifie ta semaine.';
  const db = await asceseOpenDb();
  if (!db) return { title: 'Bilan de la semaine', body: invite };
  try {
    const monday = asceseMonday(asceseToday(now));
    const end = asceseAddDays(monday, 7);
    const [weeks, acts] = await Promise.all([asceseReadAll(db, 'weeks'), asceseReadAll(db, 'activities')]);
    const w = weeks.find((x) => x.weekStart === monday);
    const next = weeks.find((x) => x.weekStart === end);
    const week = acts.filter((a) => a.date >= monday && a.date < end && ASCESE_ENDURANCE.includes(a.sport));
    const done = week.reduce((t, a) => t + (a.durationSec || 0) / 3600, 0);
    const bike = week.filter((a) => a.sport === 'gravel').reduce((t, a) => t + (a.durationSec || 0) / 3600, 0);
    const title = w ? 'Bilan de la semaine · ' + (ASCESE_PHASE[w.phase] || '') : 'Bilan de la semaine';
    let body = '';
    if (w && w.targetHours > 0) body += asceseHours(done) + ' d’endurance sur ' + asceseHours(w.targetHours) + ' (' + Math.round((done / w.targetHours) * 100) + ' %)';
    else if (done > 0) body += asceseHours(done) + ' d’endurance cette semaine';
    if (body && bike > 0) body += ', dont ' + asceseHours(bike) + ' de vélo';
    if (body) body += '. ';
    if (next) body += 'Planifie ta semaine du ' + asceseDay(end) + ' : ' + asceseHours(next.targetHours) + ' prévues.';
    else body += invite;
    return { title, body };
  } finally {
    db.close();
  }
}
self.asceseWeeklyText = asceseWeeklyText;

/**
 * Nature de la notification : le serveur retient seulement « weekly » ou « session » et l'heure (/api/push?action=last).
 * Sans réponse : le dimanche soir c'est le bilan, sinon une séance récupérée.
 */
async function asceseKind(now = new Date(), f = typeof fetch === 'function' ? fetch : null) {
  try {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 4000) : null;
    const r = await f('/api/push?action=last', { cache: 'no-store', signal: ctrl && ctrl.signal });
    if (timer) clearTimeout(timer);
    const last = await r.json();
    if ((last.kind === 'weekly' || last.kind === 'session') && now - new Date(last.at) < 12 * 3600 * 1000) return last.kind;
  } catch (e) {
    /* hors ligne : on devine */
  }
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const wd = parts.find((p) => p.type === 'weekday').value;
  const h = Number(parts.find((p) => p.type === 'hour').value);
  return wd === 'Sun' && h >= 18 && h <= 21 ? 'weekly' : 'session';
}

/** Texte de la notification « séance récupérée » : rien n'est encore sur le téléphone, on invite au débrief. */
function asceseSessionText() {
  return { title: 'Séance récupérée', body: 'Ouvre Ascèse pour son débrief : qualité par rapport au prévu et mesures à compléter.' };
}

async function asceseNotification(now = new Date(), f) {
  const kind = await asceseKind(now, f);
  if (kind === 'session') return { ...asceseSessionText(), tag: 'ascese-seance', url: '/?debrief=1', kind };
  const t = await asceseWeeklyText(now);
  return { ...t, tag: 'ascese-bilan', url: '/?bilan=1', kind };
}
self.asceseNotification = asceseNotification;

self.addEventListener('push', (event) => {
  event.waitUntil(
    asceseNotification().then((t) =>
      self.registration.showNotification(t.title, {
        body: t.body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: t.tag,
        lang: 'fr',
        data: { url: t.url, kind: t.kind },
      }),
    ),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = data.url || '/?bilan=1';
  const type = data.kind === 'session' ? 'ascese:debrief' : 'ascese:bilan';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).origin === self.location.origin);
      if (open) {
        open.postMessage({ type });
        return open.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
