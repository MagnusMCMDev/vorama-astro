// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./gcal.ts', () => ({ fetchBusy: vi.fn() }));
vi.mock('./submit.ts', () => ({ submitBooking: vi.fn().mockResolvedValue({ ok: true }) }));

import { fetchBusy } from './gcal.ts';
import { submitBooking } from './submit.ts';
import { mountWidget } from './widget-state.ts';

const DIRECT = { mode: 'direct', serviceId: 'californiano-90', durationMin: 90 } as const;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function settle() { await tick(); await tick(); }

let container: HTMLElement;

beforeEach(() => {
  // Solo se falsea la fecha (junio 2026, con huecos libres); los temporizadores siguen siendo reales.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-01T08:00:00Z') });
  vi.mocked(fetchBusy).mockReset();
  vi.mocked(submitBooking).mockClear();
  document.body.innerHTML = '<div id="bw-mount"></div>';
  container = document.getElementById('bw-mount')!;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('widget de reservas — recuperación de errores', () => {
  it('«Reintentar» vuelve a pedir la disponibilidad tras un fallo de Google Calendar', async () => {
    vi.mocked(fetchBusy).mockRejectedValueOnce(new Error('GCAL_DOWN')).mockResolvedValueOnce([]);
    mountWidget(container, DIRECT);
    await settle();
    expect(container.querySelector('.bw-end--error')).not.toBeNull();

    container.querySelector<HTMLButtonElement>('[data-bw-retry]')!.click();
    await settle();

    expect(fetchBusy).toHaveBeenCalledTimes(2);
    expect(container.querySelectorAll('.bw-cal__btn').length).toBeGreaterThan(0);
  });

  it('avisa cuando el mes no tiene huecos (agenda bloqueada o completa)', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([{ start: '2026-05-31T22:00:00Z', end: '2026-07-01T00:00:00Z' }]);
    mountWidget(container, DIRECT);
    await settle();
    container.querySelector<HTMLButtonElement>('[data-cal-prev]')!.click(); // arranca en julio, el primero con huecos
    await settle();

    expect(container.querySelectorAll('.bw-cal__btn').length).toBe(0);
    const msg = container.querySelector('.bw-empty--month');
    expect(msg?.textContent).toContain('junio 2026');
    expect(msg?.querySelector('a[href^="mailto:vorama.terapias@gmail.com"]')).not.toBeNull();
    expect(container.querySelector('a[href*="wa.me"]')).toBeNull();
  });
});

describe('widget de reservas — teclado y lectores de pantalla', () => {
  it('mantiene el foco en el día elegido', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    mountWidget(container, DIRECT);
    await settle();

    const day = container.querySelector<HTMLButtonElement>('.bw-cal__btn')!;
    const date = day.dataset.date;
    day.focus();
    day.click();

    const active = document.activeElement as HTMLElement;
    expect(active.dataset.date).toBe(date);
    expect(active.getAttribute('aria-pressed')).toBe('true');
  });

  it('mantiene el foco en «Mes siguiente» al cambiar de mes', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    mountWidget(container, DIRECT);
    await settle();

    const next = container.querySelector<HTMLButtonElement>('[data-cal-next]')!;
    next.focus();
    next.click();
    await settle();

    expect((document.activeElement as HTMLElement).hasAttribute('data-cal-next')).toBe(true);
  });

  it('la rejilla del calendario es una sola parada de tabulación', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    mountWidget(container, DIRECT);
    await settle();

    const tabbable = [...container.querySelectorAll('.bw-cal__btn')].filter((b) => b.getAttribute('tabindex') === '0');
    expect(tabbable.length).toBe(1);
    expect(container.querySelectorAll('.bw-cal__grid td[tabindex]').length).toBe(0);
  });

  it('los horarios son botones con aria-pressed, sin listbox/option', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    mountWidget(container, DIRECT);
    await settle();
    container.querySelector<HTMLButtonElement>('.bw-cal__btn')!.click();

    expect(container.querySelectorAll('.bw-slots[role="listbox"], .bw-slots [role="option"]').length).toBe(0);
    const slots = container.querySelectorAll('.bw-slot__btn');
    expect(slots.length).toBeGreaterThan(0);
    expect(slots[0]!.getAttribute('aria-pressed')).toBe('false');
  });

  it('anuncia el día elegido y no repite el anuncio del paso anterior', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    mountWidget(container, { mode: 'hub' });
    container.querySelector<HTMLButtonElement>('[data-bw-pick-duration="californiano-90"]')!.click();
    await settle();
    await tick(150);
    expect(container.querySelector('.sr-only[aria-live="polite"]')!.textContent).toContain('90 minutos seleccionados');

    container.querySelector<HTMLButtonElement>('.bw-cal__btn')!.click();
    await tick(150);
    expect(container.querySelector('.sr-only[aria-live="polite"]')!.textContent).toMatch(/^martes, 2 de junio: \d+ horarios disponibles$/);
  });

  it('al pasar al formulario, el foco va al campo Nombre (no al honeypot oculto)', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    mountWidget(container, DIRECT);
    await settle();
    container.querySelector<HTMLButtonElement>('.bw-cal__btn')!.click();
    container.querySelector<HTMLButtonElement>('.bw-slot__btn')!.click();
    container.querySelector<HTMLButtonElement>('[data-bw-to-form]')!.click();
    await tick(50); // deja correr el requestAnimationFrame de goToStep

    expect((document.activeElement as HTMLInputElement).name).toBe('name');
  });
});

describe('widget de reservas — pregunta de salud', () => {
  async function goToForm() {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    mountWidget(container, DIRECT);
    await settle();
    container.querySelector<HTMLButtonElement>('.bw-cal__btn')!.click();
    container.querySelector<HTMLButtonElement>('.bw-slot__btn')!.click();
    container.querySelector<HTMLButtonElement>('[data-bw-to-form]')!.click();
    await tick(50);
  }

  function fillContact() {
    const set = (name: string, value: string) => {
      container.querySelector<HTMLInputElement>(`[name="${name}"]`)!.value = value;
    };
    set('name', 'Ana Prueba');
    set('email', 'ana@example.com');
    set('phone', '600000000');
    container.querySelector<HTMLInputElement>('[name="consentRgpd"]')!.checked = true;
  }

  function answerHealth(value: 'no' | 'yes') {
    const radio = container.querySelector<HTMLInputElement>(`[name="health"][value="${value}"]`)!;
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
  }

  const submitForm = () =>
    container.querySelector<HTMLFormElement>('.bw-form')!.dispatchEvent(new Event('submit', { cancelable: true }));

  it('la pregunta de salud es obligatoria y el foco va a ella', async () => {
    await goToForm();
    fillContact();
    submitForm();

    expect(container.querySelector('#err-health')?.textContent).toContain('lesión o problema de salud');
    expect((document.activeElement as HTMLInputElement).name).toBe('health');
    expect(container.querySelector('.bw-summary')).toBeNull();
  });

  it('con «Sí» muestra el detalle y exige detalle y consentimiento explícito', async () => {
    await goToForm();
    fillContact();
    answerHealth('yes');
    expect(container.querySelector<HTMLElement>('[data-health-details]')!.hidden).toBe(false);

    submitForm();

    expect(container.querySelector('#err-healthNotes')).not.toBeNull();
    expect(container.querySelector('#err-healthConsent')).not.toBeNull();
    expect(container.querySelector('.bw-summary')).toBeNull();
  });

  it('con «Sí», detalle y consentimiento, lo muestra en el resumen y lo envía', async () => {
    await goToForm();
    fillContact();
    answerHealth('yes');
    container.querySelector<HTMLTextAreaElement>('[name="healthNotes"]')!.value = 'Ataque de gota en el pie derecho';
    container.querySelector<HTMLInputElement>('[name="healthConsent"]')!.checked = true;
    submitForm();

    expect(container.querySelector('.bw-summary')?.textContent).toContain('Ataque de gota en el pie derecho');
    container.querySelector<HTMLButtonElement>('[data-bw-submit]')!.click();
    await settle();

    expect(submitBooking).toHaveBeenCalledTimes(1);
    expect(vi.mocked(submitBooking).mock.calls[0]![0].customer).toMatchObject({
      health: 'yes',
      healthNotes: 'Ataque de gota en el pie derecho',
      healthConsent: true,
    });
  });

  it('con «No» no envía datos de salud', async () => {
    await goToForm();
    fillContact();
    answerHealth('no');
    submitForm();

    expect(container.querySelector('.bw-summary')?.textContent).toContain('Nada que indicar');
    container.querySelector<HTMLButtonElement>('[data-bw-submit]')!.click();
    await settle();

    const customer = vi.mocked(submitBooking).mock.calls[0]![0].customer;
    expect(customer.health).toBe('no');
    expect(customer.healthNotes).toBeUndefined();
  });
});

describe('widget de reservas — primer mes con huecos', () => {
  const month = () => container.querySelector('.bw-cal__month')!.textContent;

  it('salta al primer mes con horarios si el actual está completo', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([{ start: '2026-05-31T22:00:00Z', end: '2026-07-01T00:00:00Z' }]);
    mountWidget(container, DIRECT);
    await settle();

    expect(month()).toBe('julio 2026');
    expect(container.querySelectorAll('.bw-cal__btn').length).toBeGreaterThan(0);
  });

  it('con la agenda cerrada en todo el plazo lo dice claramente y se queda en el mes actual', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([{ start: '2026-01-01T00:00:00Z', end: '2027-12-31T00:00:00Z' }]);
    mountWidget(container, DIRECT);
    await settle();

    expect(month()).toBe('junio 2026');
    expect(container.querySelector('.bw-empty--closed')?.textContent).toContain('próximos 60 días');
    expect(container.querySelector('.bw-empty--month')).toBeNull();
  });

  it('no deja navegar fuera del plazo reservable', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    mountWidget(container, DIRECT);
    await settle();
    const go = async (sel: string) => { container.querySelector<HTMLButtonElement>(sel)!.click(); await settle(); };

    await go('[data-cal-prev]');
    expect(month()).toBe('junio 2026');
    for (let i = 0; i < 4; i++) await go('[data-cal-next]');
    expect(month()).toBe('julio 2026'); // 1 de junio + 60 días = 31 de julio
    expect(container.querySelector('[data-cal-next]')!.getAttribute('aria-disabled')).toBe('true');
  });
});

describe('widget de reservas — envío', () => {
  const OCCUPIED = [{ start: '2026-06-01T00:00:00Z', end: '2026-06-30T00:00:00Z' }];

  function pickFirstSlot() {
    container.querySelector<HTMLButtonElement>('.bw-cal__btn')!.click();
    container.querySelector<HTMLButtonElement>('.bw-slot__btn')!.click();
    container.querySelector<HTMLButtonElement>('[data-bw-to-form]')!.click();
  }

  async function book(values: Record<string, string> = {}) {
    mountWidget(container, DIRECT);
    await settle();
    pickFirstSlot();
    await tick(50);
    const all = { name: 'Ana Prueba', email: 'ana@example.com', phone: '600000000', ...values };
    for (const [name, value] of Object.entries(all)) container.querySelector<HTMLInputElement>(`[name="${name}"]`)!.value = value;
    container.querySelector<HTMLInputElement>('[name="consentRgpd"]')!.checked = true;
    container.querySelector<HTMLInputElement>('[name="health"][value="no"]')!.checked = true;
    container.querySelector('.bw-form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    container.querySelector<HTMLButtonElement>('[data-bw-submit]')?.click();
    await tick(50);
  }

  it('un email con tilde se avisa en el campo, no al final', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    await book({ email: 'josé@example.com' });
    expect(container.querySelector('#err-email')?.textContent).toContain('sin tildes');
    expect(submitBooking).not.toHaveBeenCalled();
  });

  it('pasa el honeypot al envío aunque el formulario ya no esté en pantalla', async () => {
    vi.mocked(fetchBusy).mockResolvedValue([]);
    await book({ botcheck: 'spam' });
    expect(vi.mocked(submitBooking).mock.calls[0]![0].hp_website).toBe('spam');
  });

  it('si el hueco se ocupa mientras tanto, no envía y deja elegir otra hora sin perder los datos', async () => {
    vi.mocked(fetchBusy).mockResolvedValueOnce([]).mockResolvedValue(OCCUPIED);
    await book();
    expect(submitBooking).not.toHaveBeenCalled();
    expect(container.querySelector('.bw-end__text')?.textContent).toContain('se acaba de ocupar');
    expect(vi.mocked(fetchBusy).mock.calls.at(-1)![2]).toEqual({ fresh: true });

    container.querySelector<HTMLButtonElement>('[data-bw-retry]')!.click();
    await settle();
    pickFirstSlot();
    expect(container.querySelector<HTMLInputElement>('[name="email"]')!.value).toBe('ana@example.com');
  });

  it('si no se puede volver a comprobar el calendario, envía la solicitud igualmente', async () => {
    vi.mocked(fetchBusy).mockResolvedValueOnce([]).mockRejectedValue(new Error('GCAL_DOWN'));
    await book();
    expect(submitBooking).toHaveBeenCalledTimes(1);
  });
});
