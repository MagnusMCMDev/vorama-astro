import { describe, it, expect } from 'vitest';
import { assertValidRequest, isValidEmail, validateCustomer, type CustomerInput } from './validation.ts';

const ok: CustomerInput = { name: 'Ana Prueba', email: 'ana@example.com', phone: '600 00 00 00', health: 'no', consent: true };

describe('validación del cliente', () => {
  it.each(['ana@example.com', ' ana@example.com ', 'a.b+c@sub.example.es', "o'neil@example.com"])('acepta %s', (e) => {
    expect(isValidEmail(e)).toBe(true);
  });
  it.each(['josé@example.com', 'ana@example', 'ana example@x.es', 'ana..b@example.com', '.ana@example.com', 'ana@', ''])('rechaza %s', (e) => {
    expect(isValidEmail(e)).toBe(false);
  });

  it('acepta un teléfono con prefijo y una nota', () => {
    expect(validateCustomer({ ...ok, phone: '+34 600 00 00 00 (tardes)' })).toEqual({});
  });

  it('todo límite de longitud da un mensaje en su campo', () => {
    const errors = validateCustomer({
      ...ok, name: 'a'.repeat(81), phone: '6'.repeat(41), notes: 'a'.repeat(501), health: 'yes', healthNotes: 'a'.repeat(501), healthConsent: true,
    });
    expect(Object.keys(errors).sort()).toEqual(['healthNotes', 'name', 'notes', 'phone']);
  });

  it('el envío aplica las mismas reglas y corta los bots', () => {
    const { consent, ...customer } = ok;
    const request = { serviceId: 'californiano-90', startISO: '2026-10-05T18:00:00+02:00', customer: { ...customer, health: 'no', consentRgpd: true }, hp_website: '' } as const;
    expect(() => assertValidRequest(request)).not.toThrow();
    expect(() => assertValidRequest({ ...request, hp_website: 'x' })).toThrow('BOT');
    expect(() => assertValidRequest({ ...request, startISO: '2026-10-05T18:00' })).toThrow('INVALID_REQUEST');
    expect(() => assertValidRequest({ ...request, customer: { ...request.customer, email: 'josé@example.com' } })).toThrow('INVALID_REQUEST');
  });
});
