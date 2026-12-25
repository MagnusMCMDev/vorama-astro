/**
 * Gestión de estado y lógica del widget de reservas.
 * Orquesta los pasos: calendar → form → summary → success/error.
 * Se monta sobre un elemento contenedor inyectado por BookingDialog.astro.
 */

import type { ServiceId, ServiceType, Service, BookingStep, Slot, MountOptions } from './types.ts';
import type { FormState } from './widget-render.ts';
import {
  renderServiceHub, renderDurationPicker,
  renderCalendar, renderSlots, renderForm,
  renderSummary, renderSuccess, renderError, renderEmptyMonth, renderAgendaClosed,
  getService,
} from './widget-render.ts';
import { getMonthAvailability, type MonthAvailability } from './availability.ts';
import { fetchBusy } from './gcal.ts';
import { submitBooking } from './submit.ts';
import { validateCustomer } from './validation.ts';
import { MAX_DAYS_AHEAD } from './config.ts';
import { SITE_CONFIG } from '../../config/site.ts';

// ── Estado ────────────────────────────────────────────────────────────────────

interface WidgetState {
  /**
   * Tipo de masaje. Null cuando el hub muestra los 3 tipos a la vez
   * (botón del header sin data-service-type). Se fija al elegir una opción.
   */
  serviceType: ServiceType | null;
  /** Servicio concreto (tipo + duración), se fija tras el paso 'duration'. */
  serviceId: ServiceId | null;
  durationMin: number | null;
  step: BookingStep;
  year: number;
  month0: number;
  availability: MonthAvailability | null;
  isLoadingCal: boolean;
  /** No hay ningún hueco en todo el plazo reservable. */
  agendaClosed: boolean;
  selectedDate: string | null;
  slotsForDate: Slot[];
  selectedSlot: Slot | null;
  form: FormState;
  /** Valor del campo trampa al enviar el formulario (en el resumen ya no está en el DOM). */
  honeypot: string;
  isSubmitting: boolean;
  errorCode: string | null;
}

function emptyForm(): FormState {
  return { name: '', email: '', phone: '', notes: '', health: '', healthNotes: '', healthConsent: false, errors: {}, consent: false };
}

// ── Foco estable entre renders ────────────────────────────────────────────────

/**
 * Selector del elemento enfocado que sigue existiendo tras re-renderizar el paso
 * (día, horario o flechas de mes). Así el foco no cae al <body> en cada selección.
 */
function focusSelectorFor(el: Element | null): string | null {
  if (!(el instanceof HTMLElement)) return null;
  if (el.matches('.bw-cal__btn') && el.dataset.date) return `.bw-cal__btn[data-date="${el.dataset.date}"]`;
  if (el.matches('.bw-slot__btn') && el.dataset.slotIso) return `.bw-slot__btn[data-slot-iso="${el.dataset.slotIso}"]`;
  if (el.matches('[data-cal-prev]')) return '[data-cal-prev]';
  if (el.matches('[data-cal-next]')) return '[data-cal-next]';
  return null;
}

// ── Montaje del widget ────────────────────────────────────────────────────────

/**
 * Monta el widget de reservas en el contenedor dado.
 *
 * Modo `direct`: el botón ya fija el servicio y la duración → arranca en el calendario.
 * Modo `hub`:    muestra primero el selector de duración → arranca en 'duration'.
 */
export function mountWidget(container: HTMLElement, options: MountOptions): void {
  const now = new Date();

  // Determinar estado inicial según el modo
  const isDirect = options.mode === 'direct';
  // null → hub completo (3 tipos); string → tipo concreto o derivado del serviceId
  const initServiceType: ServiceType | null = isDirect
    ? (options.serviceId.split('-').slice(0, -1).join('-') as ServiceType)
    : (options.serviceType ?? null);

  const state: WidgetState = {
    serviceType: initServiceType,
    serviceId:   isDirect ? options.serviceId   : null,
    durationMin: isDirect ? options.durationMin : null,
    step:        isDirect ? 'calendar'          : 'duration',
    year: now.getFullYear(),
    month0: now.getMonth(),
    availability: null,
    isLoadingCal: false,
    agendaClosed: false,
    selectedDate: null,
    slotsForDate: [],
    selectedSlot: null,
    form: emptyForm(),
    honeypot: '',
    isSubmitting: false,
    errorCode: null,
  };

  // Meses reservables, como índice absoluto (año*12 + mes): del actual al último con días dentro del plazo.
  const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();
  const firstMonth = monthIndex(now);
  const lastMonth = monthIndex(new Date(now.getTime() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000));
  const shownMonth = () => state.year * 12 + state.month0;
  function showMonth(index: number) {
    state.year = Math.floor(index / 12);
    state.month0 = index % 12;
  }

  // Token monótono: cada carga de disponibilidad incrementa el contador.
  // Una respuesta cuyo token ya no es el último se descarta (el usuario
  // navegó a otro mes mientras la petición estaba en vuelo).
  let loadToken = 0;

  // Estructura fija: la región aria-live vive FUERA del contenido que se re-renderiza,
  // para que los anuncios ni se pierdan ni se repitan en cada render.
  container.innerHTML = '<div class="sr-only" aria-live="polite" data-bw-live></div><div class="bw-content" data-bw-content></div>';
  const liveEl = container.querySelector<HTMLElement>('[data-bw-live]')!;
  const contentEl = container.querySelector<HTMLElement>('[data-bw-content]')!;

  function render() {
    let html = '';
    const active = document.activeElement;
    const restoreFocus = active && contentEl.contains(active) ? focusSelectorFor(active) : null;

    if (state.step === 'duration') {
      // Hub completo (header) vs picker de tipo concreto
      html = state.serviceType
        ? renderDurationPicker(state.serviceType)
        : renderServiceHub();
    } else if (state.step === 'calendar') {
      html = renderCalendar({
        serviceId: state.serviceId!,
        durationMin: state.durationMin!,
        year: state.year,
        month0: state.month0,
        selectedDate: state.selectedDate,
        availability: state.availability,
        isLoading: state.isLoadingCal,
        canPrev: shownMonth() > firstMonth,
        canNext: shownMonth() < lastMonth,
      });
      // En modo hub: botón "← Cambiar duración" encima del calendario
      if (!isDirect) {
        html = `<div class="bw-form__actions" style="margin-bottom:var(--vrm-space-sm)">
          <button type="button" class="bw-btn bw-btn--ghost" data-bw-back>← Cambiar duración</button>
        </div>` + html;
      }
      if (!state.isLoadingCal && state.availability && state.availability.days.size === 0) {
        html += state.agendaClosed
          ? renderAgendaClosed(MAX_DAYS_AHEAD, SITE_CONFIG.email)
          : renderEmptyMonth(state.year, state.month0, SITE_CONFIG.email);
      }
      if (state.selectedDate && state.slotsForDate.length) {
        html += `<div class="bw-slots-section">${renderSlots(state.slotsForDate, state.selectedSlot)}</div>`;
        if (state.selectedSlot) {
          html += `<div class="bw-form__actions bw-form__actions--right"><button type="button" class="bw-btn bw-btn--primary" data-bw-to-form>Continuar →</button></div>`;
        }
      }
    } else if (state.step === 'form') {
      html = renderForm(state.selectedSlot!, state.form);
    } else if (state.step === 'summary') {
      html = renderSummary(state.selectedSlot!, state.form, state.isSubmitting);
    } else if (state.step === 'success') {
      html = renderSuccess();
    } else if (state.step === 'error') {
      html = renderError(state.errorCode ?? 'SUBMIT_FAILED', SITE_CONFIG.email);
    }

    contentEl.innerHTML = html;

    attachListeners();
    if (restoreFocus) contentEl.querySelector<HTMLElement>(restoreFocus)?.focus();
  }

  function announce(msg: string) {
    liveEl.textContent = '';
    setTimeout(() => { liveEl.textContent = msg; }, 50);
  }

  async function getAvailability(index: number, fresh = false): Promise<MonthAvailability> {
    const year = Math.floor(index / 12);
    const month0 = index % 12;
    const busy = await fetchBusy(year, month0, { fresh });
    return getMonthAvailability(state.serviceId!, state.durationMin!, year, month0, busy);
  }

  /**
   * Carga la disponibilidad del mes mostrado. Con `findFirst` (al abrir o al reintentar) salta al
   * primer mes con huecos, para que el cliente no tenga que buscarlo pasando meses vacíos.
   */
  async function loadAvailability({ findFirst = false } = {}) {
    if (!state.serviceId || !state.durationMin) return;
    const token = ++loadToken;
    let index = shownMonth();
    if (findFirst) state.agendaClosed = false;
    state.isLoadingCal = true;
    state.availability = null;
    render();

    try {
      let avail = await getAvailability(index);
      if (token !== loadToken) return; // respuesta obsoleta → descartar
      if (findFirst) {
        const requested = { index, avail };
        for (let i = firstMonth; avail.days.size === 0 && i <= lastMonth; i++) {
          if (i === requested.index) continue;
          index = i;
          avail = await getAvailability(i);
          if (token !== loadToken) return;
        }
        if (avail.days.size === 0) {
          state.agendaClosed = true;
          ({ index, avail } = requested);
        } else if (index !== requested.index) {
          showMonth(index);
          const label = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(new Date(state.year, state.month0, 1));
          announce(`Primer mes con horarios disponibles: ${label}`);
        }
      }
      state.availability = avail;
      state.isLoadingCal = false;
      if (state.selectedDate && !avail.days.has(state.selectedDate)) {
        state.selectedDate = null;
        state.selectedSlot = null;
        state.slotsForDate = [];
      }
    } catch (err) {
      if (token !== loadToken) return; // error de una petición ya superada
      const code = err instanceof Error ? err.message : 'GCAL_DOWN';
      state.isLoadingCal = false;
      state.errorCode = code;
      goToStep('error', 'No se pudo cargar la disponibilidad');
      return;
    }

    render();
  }

  /**
   * Vuelve a mirar el calendario justo antes de enviar. Si no se puede comprobar, se envía igual:
   * Miguel confirma cada cita a mano y es peor perder la solicitud.
   */
  async function isSlotStillFree(slot: Slot): Promise<boolean> {
    const [year, month] = slot.startISO.split('-').map(Number);
    try {
      const { days } = await getAvailability(year! * 12 + month! - 1, true);
      return days.get(slot.startISO.slice(0, 10))?.some((s) => s.startISO === slot.startISO) ?? false;
    } catch {
      return true;
    }
  }

  function goToStep(step: BookingStep, announceMsg = '') {
    state.step = step;
    render();
    if (announceMsg) announce(announceMsg);
    // Foco al primer elemento interactivo del nuevo paso
    requestAnimationFrame(() => {
      // Primer control enfocable del paso (salta el honeypot: oculto, aria-hidden y tabindex="-1").
      const first = [...contentEl.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, textarea')]
        .find((el) => el.tabIndex >= 0 && !el.closest('[aria-hidden="true"]'));
      first?.focus();
    });
  }

  function attachListeners() {
    // ── Selección de duración ─────────────────────────────────────────────────
    container.querySelectorAll<HTMLButtonElement>('[data-bw-pick-duration]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const svcId = btn.dataset.bwPickDuration as ServiceId;
        const svc = getService(svcId);
        if (!svc) return;
        state.serviceId   = svcId;
        state.durationMin = svc.durationMin;
        // Derivar serviceType del id (ej. "cuatro-manos-60" → "cuatro-manos")
        state.serviceType = svcId.split('-').slice(0, -1).join('-') as ServiceType;
        // Resetear selección de calendario al cambiar duración
        state.availability = null;
        state.selectedDate = null;
        state.slotsForDate = [];
        state.selectedSlot = null;
        goToStep('calendar', `${svc.durationMin} minutos seleccionados. Elige una fecha.`);
        loadAvailability({ findFirst: true });
      });
    });

    // ── Navegación de calendario ──────────────────────────────────────────────
    const moveMonth = (delta: 1 | -1) => {
      const target = shownMonth() + delta;
      if (target < firstMonth || target > lastMonth) return; // fuera del plazo reservable
      showMonth(target);
      state.selectedDate = null;
      state.slotsForDate = [];
      state.selectedSlot = null;
      loadAvailability();
    };
    container.querySelector('[data-cal-prev]')?.addEventListener('click', () => moveMonth(-1));
    container.querySelector('[data-cal-next]')?.addEventListener('click', () => moveMonth(1));

    // ── Selección de día ──────────────────────────────────────────────────────
    container.querySelectorAll<HTMLButtonElement>('.bw-cal__btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const date = btn.dataset.date!;
        state.selectedDate = date;
        state.slotsForDate = state.availability?.days.get(date) ?? [];
        state.selectedSlot = null;
        render();
        const fecha = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
          .format(new Date(`${date}T12:00:00Z`));
        announce(`${fecha}: ${state.slotsForDate.length} horarios disponibles`);
        // Scroll suave a slots
        setTimeout(() => container.querySelector('.bw-slots-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
      });
    });

    // ── Navegación teclado calendario ─────────────────────────────────────────
    container.querySelector('.bw-cal__grid')?.addEventListener('keydown', (e) => {
      const ev = e as KeyboardEvent;
      const focused = container.querySelector<HTMLButtonElement>('.bw-cal__btn:focus');
      if (!focused) return;
      const date = new Date(focused.dataset.date + 'T12:00:00');
      let delta = 0;
      if (ev.key === 'ArrowRight') delta = 1;
      else if (ev.key === 'ArrowLeft') delta = -1;
      else if (ev.key === 'ArrowDown') delta = 7;
      else if (ev.key === 'ArrowUp') delta = -7;
      else return;
      ev.preventDefault();
      // Salta los días sin huecos en la dirección pulsada, sin salir del mes.
      let target: HTMLButtonElement | null = null;
      for (let i = 0; i < 31 && !target; i++) {
        date.setDate(date.getDate() + delta);
        if (date.getMonth() !== state.month0) break;
        const newKey = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
        target = container.querySelector<HTMLButtonElement>(`.bw-cal__btn[data-date="${newKey}"]`);
      }
      if (target) {
        focused.tabIndex = -1;
        target.tabIndex = 0;
        target.focus();
      }
    });

    // ── Selección de slot ─────────────────────────────────────────────────────
    container.querySelectorAll<HTMLButtonElement>('.bw-slot__btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedSlot = {
          startISO: btn.dataset.slotIso!,
          endISO: btn.dataset.slotEnd!,
          serviceId: state.serviceId!,
        };
        render();
      });
    });

    // ── Slots: navegación teclado ─────────────────────────────────────────────
    container.querySelector('.bw-slots')?.addEventListener('keydown', (e) => {
      const ev = e as KeyboardEvent;
      const items = [...container.querySelectorAll<HTMLButtonElement>('.bw-slot__btn')];
      const idx = items.findIndex((b) => b === document.activeElement);
      if (idx < 0) return;
      let next = idx;
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowRight') next = Math.min(idx + 1, items.length - 1);
      else if (ev.key === 'ArrowUp' || ev.key === 'ArrowLeft') next = Math.max(idx - 1, 0);
      else return;
      ev.preventDefault();
      items[idx]!.tabIndex = -1;
      items[next]!.tabIndex = 0;
      items[next]!.focus();
    });

    // ── Continuar a formulario ────────────────────────────────────────────────
    container.querySelector('[data-bw-to-form]')?.addEventListener('click', () => {
      goToStep('form', 'Formulario de datos personales');
    });

    // ── Formulario: inputs ────────────────────────────────────────────────────
    const form = container.querySelector<HTMLFormElement>('.bw-form');
    if (form) {
      form.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('input,textarea').forEach((inp) => {
        inp.addEventListener('input', () => {
          const n = inp.name as keyof FormState;
          if (n === 'name' || n === 'email' || n === 'phone' || n === 'notes' || n === 'healthNotes') {
            (state.form as any)[n] = inp.value;
          }
        });
      });
      const checkbox = form.querySelector<HTMLInputElement>('[name="consentRgpd"]');
      checkbox?.addEventListener('change', () => { state.form.consent = checkbox.checked; });

      // Pregunta de salud: con «Sí» se muestran el detalle y el consentimiento explícito (sin re-render).
      const healthDetails = form.querySelector<HTMLElement>('[data-health-details]');
      form.querySelectorAll<HTMLInputElement>('[name="health"]').forEach((radio) => {
        radio.addEventListener('change', () => {
          state.form.health = radio.value === 'yes' ? 'yes' : 'no';
          if (healthDetails) healthDetails.hidden = state.form.health !== 'yes';
        });
      });
      const healthConsent = form.querySelector<HTMLInputElement>('[name="healthConsent"]');
      healthConsent?.addEventListener('change', () => { state.form.healthConsent = healthConsent.checked; });

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        // Leer valores actuales del DOM
        ['name','email','phone','notes','healthNotes'].forEach((f) => {
          const el = form.querySelector<HTMLInputElement>(`[name="${f}"]`);
          if (el) (state.form as any)[f] = el.value;
        });
        const health = form.querySelector<HTMLInputElement>('[name="health"]:checked')?.value;
        state.form.health = health === 'yes' || health === 'no' ? health : '';
        state.form.healthConsent = (form.querySelector<HTMLInputElement>('[name="healthConsent"]'))?.checked ?? false;
        state.form.consent = (form.querySelector<HTMLInputElement>('[name="consentRgpd"]'))?.checked ?? false;
        state.honeypot = form.querySelector<HTMLInputElement>('[name="botcheck"]')?.value ?? '';
        state.form.errors = validateCustomer(state.form);
        if (Object.keys(state.form.errors).length === 0) goToStep('summary', 'Resumen de tu reserva');
        else {
          render();
          contentEl.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
        }
      });
    }

    // ── Botón Atrás ───────────────────────────────────────────────────────────
    container.querySelector('[data-bw-back]')?.addEventListener('click', () => {
      if (state.step === 'calendar') {
        // Solo volver al hub si el widget arrancó en modo hub (serviceId era null al inicio)
        if (!isDirect) goToStep('duration', 'Selecciona la duración');
        // En modo directo no hay paso anterior al calendario
      } else if (state.step === 'form') {
        goToStep('calendar', 'Selecciona fecha y hora');
      } else if (state.step === 'summary') {
        goToStep('form', 'Formulario de datos');
      }
    });

    // ── Submit ────────────────────────────────────────────────────────────────
    container.querySelector('[data-bw-submit]')?.addEventListener('click', async () => {
      if (state.isSubmitting || !state.selectedSlot || !state.serviceId) return;
      const svc = getService(state.serviceId);
      if (!svc) return;
      state.isSubmitting = true;
      render();
      try {
        if (!(await isSlotStillFree(state.selectedSlot))) throw new Error('INVALID_SLOT');
        await submitBooking({
          serviceId: state.serviceId,
          startISO: state.selectedSlot.startISO,
          customer: {
            name: state.form.name.trim(),
            email: state.form.email.trim(),
            phone: state.form.phone.trim(),
            notes: state.form.notes.trim() || undefined,
            health: state.form.health === 'yes' ? 'yes' : 'no',
            healthNotes: state.form.health === 'yes' ? state.form.healthNotes.trim() : undefined,
            healthConsent: state.form.health === 'yes' ? state.form.healthConsent : undefined,
            consentRgpd: true,
          },
          hp_website: state.honeypot,
        }, svc as Service);
        goToStep('success', '¡Solicitud enviada correctamente!');
      } catch (err: unknown) {
        const code = err instanceof Error ? err.message : 'SUBMIT_FAILED';
        state.errorCode = code;
        state.isSubmitting = false;
        if (code === 'INVALID_SLOT') {
          // El hueco ya no sirve: «Elegir otra hora» vuelve al calendario con los datos del cliente intactos.
          state.selectedSlot = null;
          state.slotsForDate = [];
          state.selectedDate = null;
        }
        goToStep('error', 'Ha ocurrido un error');
      }
    });

    // ── Reintentar desde error ────────────────────────────────────────────────
    container.querySelector('[data-bw-retry]')?.addEventListener('click', () => {
      state.errorCode = null;
      if (state.selectedSlot) {
        goToStep('summary', 'Reintentar');
      } else {
        // Falló la disponibilidad o el hueco se ocupó: hay que volver a pedirla.
        goToStep('calendar', 'Cargando de nuevo la disponibilidad');
        loadAvailability({ findFirst: true });
      }
    });
  }

  // Arranque
  if (isDirect) {
    // Modo directo: ya tenemos servicio y duración, ir al calendario
    loadAvailability({ findFirst: true });
  } else {
    // Modo hub: mostrar selector de duración
    render();
  }
}
