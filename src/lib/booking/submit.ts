/**
 * Envío de solicitud de reserva a Web3Forms (POST a api.web3forms.com).
 */

import type { BookingRequest, Service } from './types.ts';
import { assertValidRequest } from './validation.ts';
import { WEB3FORMS_URL, WEB3FORMS_KEY } from './config.ts';

/**
 * Margen amplio a propósito: si se corta antes de que Web3Forms responda, el cliente ve un error
 * aunque la solicitud haya llegado, y la envía otra vez.
 */
const SUBMIT_TIMEOUT_MS = 20_000;

// ── Rate-limit simple en sessionStorage ──────────────────────────────────────

const RATE_KEY = 'booking:last-submit';
const RATE_WINDOW_MS = 60_000; // 1 minuto

function checkRateLimit(): void {
  let last: string | null = null;
  try {
    last = sessionStorage.getItem(RATE_KEY);
  } catch {
    // Almacenamiento bloqueado o no disponible: el rate-limit es una ayuda, no debe impedir reservar.
  }
  if (last && Date.now() - Number(last) < RATE_WINDOW_MS) {
    throw new Error('RATE_LIMIT');
  }
}

function markSubmit(): void {
  try {
    sessionStorage.setItem(RATE_KEY, String(Date.now()));
  } catch {
    // La reserva ya se ha enviado: no convertir un fallo de almacenamiento en error.
  }
}

// ── Formateo del email ────────────────────────────────────────────────────────

function formatEmailBody(request: BookingRequest, service: Service): string {
  const { startISO, customer } = request;
  const d = new Date(startISO);
  const fecha = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(d);
  const hora = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);

  const lines = [
    `Servicio: ${service.name} (${service.priceEur}€)`,
    `Fecha:    ${fecha}`,
    `Hora:     ${hora} (Europe/Madrid)`,
    '',
    'Cliente:',
    `  Nombre:    ${customer.name}`,
    `  Email:     ${customer.email}`,
    `  Teléfono:  ${customer.phone}`,
  ];
  if (customer.notes) lines.push(`  Notas:     ${customer.notes}`);
  lines.push('');
  if (customer.health === 'yes') {
    lines.push(
      'Salud: ⚠ INDICA UNA LESIÓN O PROBLEMA DE SALUD — revisar antes de confirmar',
      `  Detalle: ${customer.healthNotes ?? ''}`,
      '  Consentimiento explícito (datos de salud): sí.',
    );
  } else {
    lines.push('Salud: nada que indicar.');
  }
  lines.push('', 'Consentimiento RGPD: aceptado.', '', '— Enviado desde vorama.es');
  return lines.join('\n');
}

// ── API pública ───────────────────────────────────────────────────────────────

export async function submitBooking(
  request: BookingRequest,
  service: Service,
): Promise<{ ok: true }> {
  // Honeypot y datos del cliente
  assertValidRequest(request);

  // Rate-limit
  checkRateLimit();

  // Asunto y cuerpo del email
  const d = new Date(request.startISO);
  const hora = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(d);
  const fecha = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', year: 'numeric',
  }).format(d);

  const payload = {
    access_key: WEB3FORMS_KEY,
    subject:    `[Voramà] Solicitud: ${service.name} — ${fecha} ${hora}${request.customer.health === 'yes' ? ' · ⚠ revisar salud' : ''}`,
    from_name:  request.customer.name,
    replyto:    request.customer.email,
    botcheck:   '',
    message:    formatEmailBody(request, service),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SUBMIT_TIMEOUT_MS);

  try {
    const res = await fetch(WEB3FORMS_URL, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(payload),
      signal:  controller.signal,
    });
    clearTimeout(timer);

    const json = await res.json().catch(() => ({}));
    if (!json.success) {
      console.error('[booking/submit] Web3Forms error', json);
      throw new Error('SUBMIT_FAILED');
    }

    markSubmit();
    return { ok: true };

  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.message === 'SUBMIT_FAILED') throw err;
    if (!navigator.onLine) throw new Error('OFFLINE');
    throw new Error('SUBMIT_FAILED');
  }
}
