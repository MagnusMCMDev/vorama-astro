/**
 * Validación de los datos del cliente. ÚNICA fuente de reglas: la usan el formulario
 * (mensajes por campo) y `submit.ts` (última barrera antes de enviar).
 * Antes había dos juegos de reglas y lo que el formulario aceptaba podía fallar al enviar,
 * sin decirle al cliente qué corregir. Sin dependencias: va en el bundle del navegador.
 */

import type { BookingRequest } from './types.ts';

/** Longitudes máximas (también en el `maxlength` de cada campo). */
export const MAX_LENGTH = { name: 80, phone: 40, notes: 500, healthNotes: 500 } as const;

const EMAIL_RE = /^(?!\.)(?!.*\.\.)[a-z0-9_'+\-.]*[a-z0-9_+-]@([a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/i;
const ISO_WITH_OFFSET_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}([+-]\d{2}:\d{2}|Z)$/;

/** Email que se puede responder: sin tildes ni espacios interiores. */
export function isValidEmail(value: string): boolean {
  return EMAIL_RE.test(value.trim());
}

export interface CustomerInput {
  name: string;
  email: string;
  phone: string;
  notes?: string;
  /** '' = todavía sin responder. */
  health: '' | 'no' | 'yes';
  healthNotes?: string;
  healthConsent?: boolean;
  consent: boolean;
}

export type CustomerErrors = Partial<Record<keyof CustomerInput, string>>;

/** Devuelve un mensaje por cada campo incorrecto; objeto vacío = todo correcto. */
export function validateCustomer(c: CustomerInput): CustomerErrors {
  const errors: CustomerErrors = {};
  const name = c.name.trim();
  const phone = c.phone.trim();

  if (name.length < 2) errors.name = 'Indica tu nombre (mínimo 2 caracteres)';
  else if (name.length > MAX_LENGTH.name) errors.name = `El nombre no puede superar ${MAX_LENGTH.name} caracteres`;

  if (!isValidEmail(c.email)) errors.email = 'Indica un email válido, sin tildes ni espacios';

  if (phone.replace(/\D/g, '').length < 7) errors.phone = 'Indica un número de teléfono válido';
  else if (phone.length > MAX_LENGTH.phone) errors.phone = `El teléfono no puede superar ${MAX_LENGTH.phone} caracteres`;

  if ((c.notes ?? '').length > MAX_LENGTH.notes) errors.notes = `Las notas no pueden superar ${MAX_LENGTH.notes} caracteres`;

  if (c.health !== 'no' && c.health !== 'yes') {
    errors.health = 'Indica si tienes alguna lesión o problema de salud';
  }
  // Con «Sí» hacen falta el detalle y el consentimiento explícito (art. 9.2.a RGPD).
  if (c.health === 'yes') {
    const detail = (c.healthNotes ?? '').trim();
    if (!detail) errors.healthNotes = 'Cuéntame brevemente qué te ocurre';
    else if (detail.length > MAX_LENGTH.healthNotes) errors.healthNotes = `El detalle no puede superar ${MAX_LENGTH.healthNotes} caracteres`;
    if (!c.healthConsent) errors.healthConsent = 'Necesito tu consentimiento para tratar estos datos de salud';
  }

  if (!c.consent) errors.consent = 'Debes aceptar la política de privacidad';
  return errors;
}

/** Última comprobación antes de enviar. Lanza 'BOT' o 'INVALID_REQUEST'. */
export function assertValidRequest(request: BookingRequest): void {
  if (request.hp_website !== '') throw new Error('BOT');
  const errors = validateCustomer({ ...request.customer, consent: request.customer.consentRgpd });
  if (Object.keys(errors).length || !ISO_WITH_OFFSET_RE.test(request.startISO)) {
    throw new Error('INVALID_REQUEST');
  }
}
