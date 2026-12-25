/**
 * Comprueba que la web publicada y la agenda funcionan. Solo lee: no envía formularios ni emails.
 * Lo ejecuta .github/workflows/health.yml cada día y tras cada despliegue; si falla, GitHub avisa por email.
 * En local: `npm run health` (lee .env).
 *
 * No comprueba Web3Forms: la única prueba real sería enviar un email.
 */
import { appendFileSync } from 'node:fs';

const SITE = 'https://vorama.es';
const DAYS = 60; // igual que MAX_DAYS_AHEAD
const TIMEOUT_MS = 15_000;
const ATTEMPTS = 3;

try { process.loadEnvFile('.env'); } catch { /* en CI las claves llegan como variables */ }

/** Reintenta para que un corte de segundos no genere una alarma falsa. */
async function check(name, fn) {
  for (let attempt = 1; ; attempt++) {
    try {
      return { name, ok: true, detail: await fn() };
    } catch (err) {
      if (attempt === ATTEMPTS) return { name, ok: false, detail: err.message };
      await new Promise((r) => setTimeout(r, 5_000));
    }
  }
}

const get = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

async function checkPages() {
  const sitemap = await get(`${SITE}/sitemap-0.xml`);
  if (!sitemap.ok) throw new Error(`sitemap: HTTP ${sitemap.status}`);
  const urls = [...(await sitemap.text()).matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  if (urls.length < 12) throw new Error(`el sitemap solo tiene ${urls.length} páginas`);
  const bad = (await Promise.all(urls.map(async (url) => {
    const res = await get(url);
    const html = await res.text();
    return res.ok && html.includes('Voramà') ? null : `${url} (HTTP ${res.status})`;
  }))).filter(Boolean);
  if (bad.length) throw new Error(`páginas con error: ${bad.join(', ')}`);
  return `${urls.length} páginas correctas`;
}

async function checkBookingScript() {
  const html = await (await get(`${SITE}/`)).text();
  const entry = html.match(/\/_astro\/BookingDialog[^"']+\.js/)?.[0];
  if (!entry) throw new Error('la portada no carga el script de reservas');
  const js = await (await get(SITE + entry)).text();
  const widget = js.match(/widget-state\.[\w-]+\.js/)?.[0];
  if (!widget) throw new Error('el script de reservas no enlaza el widget');
  const res = await get(`${SITE}/_astro/${widget}`);
  if (!res.ok) throw new Error(`widget: HTTP ${res.status}`);
  return 'el widget se descarga';
}

async function checkCalendar() {
  const { PUBLIC_GCAL_API_KEY: key, PUBLIC_GCAL_CALENDAR_ID: id } = process.env;
  if (!key || !id) throw new Error('faltan PUBLIC_GCAL_API_KEY o PUBLIC_GCAL_CALENDAR_ID');
  const from = Date.now();
  const to = from + DAYS * 86_400_000;
  const res = await get(`https://www.googleapis.com/calendar/v3/freeBusy?key=${key}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Referer: `${SITE}/` },
    body: JSON.stringify({ timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: [{ id }] }),
  });
  if (!res.ok) throw new Error(`Google Calendar: HTTP ${res.status}`); // sin el cuerpo: podría repetir la clave
  const calendar = (await res.json()).calendars?.[id];
  if (!calendar || calendar.errors?.length) {
    throw new Error(`Google Calendar no deja leer la agenda (${calendar?.errors?.[0]?.reason ?? 'sin datos'})`);
  }
  const busyMs = calendar.busy.reduce((sum, b) => sum + Math.min(to, Date.parse(b.end)) - Math.max(from, Date.parse(b.start)), 0);
  // Agenda bloqueada: puede ser a propósito, así que avisa pero no falla.
  return busyMs >= to - from - 60_000
    ? `⚠ agenda legible, pero OCUPADA los próximos ${DAYS} días: nadie puede reservar`
    : `agenda legible, ${Math.round((100 * busyMs) / (to - from))} % del tiempo ocupado`;
}

const results = await Promise.all([
  check('Páginas', checkPages),
  check('Widget de reservas', checkBookingScript),
  check('Google Calendar', checkCalendar),
]);

const lines = results.map((r) => `${r.ok ? '✅' : '❌'} **${r.name}**: ${r.detail}`);
console.log(lines.join('\n').replaceAll('**', ''));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n\n')}\n`);
if (process.env.GITHUB_ACTIONS) {
  for (const r of results) {
    if (!r.ok) console.log(`::error title=${r.name}::${r.detail}`);
    else if (r.detail.startsWith('⚠')) console.log(`::warning title=${r.name}::${r.detail}`);
  }
}
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
