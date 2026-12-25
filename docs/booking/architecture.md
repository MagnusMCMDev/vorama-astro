# Architecture — Sistema de Reservas Voramà

> Módulo de reservas propio. **100 % client-side, sin backend, sin base de datos.** Forma parte del proyecto `vorama-astro` y respeta sus convenciones generales (ver `docs/architecture.md`, `docs/conventions.md`, `docs/project-rules.md`).

---

## 1. Visión general

El cliente abre el widget desde cualquier botón "Reservar" del sitio, ve los huecos libres reales del calendario de Miguel (calculados con sus reglas semanales + lectura "free/busy" del calendario), elige hora, rellena sus datos, y envía la solicitud. Miguel recibe un email con todos los datos. Toda confirmación, cancelación y pago se gestionan manualmente fuera del sistema (contacto directo + pago presencial).

**Decisiones que definen este diseño:**

- Hosting: **GitHub Pages** (estático). No se monta backend propio.
- Storage: **ninguno**. Las reservas no se persisten en el sistema; el email es el registro.
- Lectura de disponibilidad: **Google Calendar API en el navegador**, con calendario compartido en modo "Ver libre/ocupado" y API key restringida por dominio.
- Reglas de franjas horarias: **JSON en el repo** (`src/content/booking/availability-rules.json`), embebidas en el bundle.
- Envío de la solicitud: **Web3Forms** (form-to-email, plan free 250/mes, sin backend).
- 1 solo terapeuta (Miguel) → 1 solo calendario.
- Sin pago online, sin auto-cancelación cliente, solo español.

---

## 2. Diagrama de componentes y flujo

```
┌──────────────────────────────────────────────────────┐
│  Astro static (GitHub Pages)                         │
│                                                      │
│  ┌────────────────┐    ┌──────────────────────────┐  │
│  │ BookingWidget  │ →  │ availability.ts          │  │
│  │ (vanilla TS)   │    │  • lee rules JSON        │  │
│  │                │    │  • genera slots          │  │
│  │                │    │  • llama GCal freebusy   │──┼──→ Google Calendar API
│  │                │    │  • filtra ocupados+buffer│  │   (freebusy.query)
│  │                │    └──────────────────────────┘  │   API key restringida
│  │                │                                  │   Calendario "free/busy"
│  │                │    ┌──────────────────────────┐  │
│  │                │ →  │ submit.ts                │──┼──→ Web3Forms
│  │                │    │  • POST a Web3Forms      │  │   (access key)
│  └────────────────┘    └──────────────────────────┘  │
└──────────────────────────────────────────────────────┘
                                                       └→ email a Miguel
```

**No hay** servidor propio, **no hay** endpoints API en `src/pages/api/*`, **no hay** variables de entorno de servidor. Las claves usadas (Google API key, Web3Forms access key) son **públicas en el bundle**, protegidas por restricciones del proveedor.

---

## 3. Capas

### 3.1. Datos en repo (build-time)

- `src/content/booking/services.json` — catálogo de servicios reservables.
- `src/content/booking/availability-rules.json` — franjas semanales por servicio.
- Validados con Zod en `src/content.config.ts`. Tipos generados automáticamente via Content Collections.

### 3.2. Lib (`src/lib/booking/`)

| Módulo | Responsabilidad |
|---|---|
| `types.ts` | Tipos TS compartidos (`Service`, `AvailabilityRule`, `Slot`, `BookingRequest`, …) |
| `validation.ts` | **Única** fuente de reglas de los datos del cliente: la usan el formulario y `submit.ts`. Sin Zod, para no llevarlo al navegador |
| `config.ts` | Constantes: buffer (20 min), max días (60), antelación (24 h), step de slots (15 min). La zona horaria es fija: `Europe/Madrid` |
| `availability.ts` | Generador de slots desde rules + fusión con `busy[]` + buffer |
| `gcal.ts` | Wrapper de `freeBusy.query` (fetch a `googleapis.com`) con caché en `sessionStorage` (TTL 60 s) |
| `submit.ts` | POST a `api.web3forms.com/submit`: honeypot, límite de 1 envío/minuto, 20 s de margen |
| `widget-state.ts` | Estado y pasos del widget (el único que toca el DOM) |
| `widget-render.ts` | Funciones puras que devuelven el HTML de cada paso |

### 3.3. Componentes (`src/components/booking/`)

Solo `BookingDialog.astro`: contenedor, estilos y carga diferida del widget. Los pasos no son componentes Astro: los pinta `widget-render.ts`.

### 3.4. Integración con el chasis del sitio

- Reutiliza `src/components/interactive/Dialog.astro` (focus trap, ESC, backdrop click) **sin modificarlo**.
- `BookingDialog.astro` se incluye una sola vez en `src/layouts/BaseLayout.astro`.
- Un botón abre la reserva con `data-dialog="booking"`; con `data-service-id` + `data-duration-min` va directo al calendario.

---

## 4. Flujo end-to-end

1. Usuario clica un botón "Reservar" → `Dialog.astro` dispara `vrm:dialog-open` con `detail: { dialogId: 'booking', serviceId, durationMin }`.
2. `BookingDialog` recibe el evento, abre el `<dialog>` y monta el widget en estado `step=calendar`.
3. `CalendarPicker` pide a `availability.ts` los días disponibles del mes actual:
   - Lee la `AvailabilityRule` del `serviceId` (ya en bundle).
   - Genera slots cada 15 min dentro de las franjas.
   - Llama a `gcal.ts → freeBusy.query` con `timeMin/timeMax` del mes (usa caché si la hay).
   - Filtra slots que solapen con `busy[]` extendido por `BUFFER_MIN`.
   - Devuelve `{ days: Map<YYYY-MM-DD, Slot[]> }`.
   - Al abrir, si el mes no tiene huecos salta al primero que los tenga; si no hay en los 60 días, lo dice. No se puede navegar fuera de ese plazo.
4. Usuario navega el calendario, elige día → `TimeSlotList` muestra los slots libres → elige hora.
5. `BookingForm` recoge nombre, email, teléfono, salud (con consentimiento explícito), notas y consent RGPD. Honeypot oculto `botcheck`.
6. `BookingSummary` muestra el resumen. Botón "Solicitar".
7. Se vuelve a consultar el calendario sin caché. Si el hueco ya no está libre → `INVALID_SLOT` y «Elegir otra hora», conservando los datos. Si la consulta falla, se envía igual. Después `submit.ts` valida → POST a Web3Forms.
8. Éxito → `BookingSuccess` ("Hemos recibido tu solicitud. Miguel se pondrá en contacto contigo en breve.").
9. Miguel recibe el email → decide:
   - Aceptar: crea evento en su Google Calendar manualmente y avisa al cliente (teléfono o email que dejó en la solicitud).
   - Rechazar/proponer otra hora: contacta al cliente.

> **No hay confirmación automática al cliente.** El primer contacto post-solicitud lo hace Miguel a mano.

---

## 5. Modelo de dominio (resumen)

- **Service**: `{ id, name, durationMin, priceEur }`. Identificadores: `californiano-90`, `californiano-120`, `cuatro-manos-60`, `cuatro-manos-90`, `para-dos-60`, `para-dos-90`.
- **AvailabilityRule**: `{ serviceId, weekly: { [weekday: 0..6]: TimeRange[] } }`.
- **Slot** (runtime): `{ startISO, endISO, serviceId }`.
- **BookingRequest** (runtime): `{ serviceId, startISO, customer, hp_website }`.
- No hay entidad `Booking` persistida.

Tipos en `types.ts`; reglas del cliente en `validation.ts`.

---

## 6. Variables de entorno (todas `PUBLIC_`, build-time)

```
PUBLIC_GCAL_API_KEY=
PUBLIC_GCAL_CALENDAR_ID=
PUBLIC_WEB3FORMS_KEY=
PUBLIC_BOOKING_BUFFER_MIN=20
PUBLIC_BOOKING_MAX_DAYS_AHEAD=60
PUBLIC_BOOKING_MIN_ADVANCE_HOURS=24
PUBLIC_BOOKING_SLOT_STEP_MIN=15
```

Inyectadas en build via `import.meta.env.PUBLIC_*`. Las restricciones de seguridad están en el lado del proveedor:

- Google API key: restringida por **HTTP referrer** al dominio del sitio + restringida a **Calendar API**.
- Web3Forms access key: protegida por honeypot nativo + límite del plan (250/mes).
- Calendario Google: compartido solo en modo "Ver libre/ocupado", nunca con detalles.

---

## 7. Performance y caché

- Disponibilidad cacheada en `sessionStorage` con TTL **60 s** por mes. Reduce llamadas en navegación rápida del calendario.
- Bundle del widget: target < 15 KB (gzip). Sin frameworks. Carga lazy: el módulo TS se importa dinámicamente al primer `vrm:dialog-open` con `dialogId='booking'`.
- Lighthouse mobile target: ≥ 90 Performance, ≥ 95 Accessibility, SEO 100 (igual que el resto del sitio).

---

## 8. Accesibilidad

- Focus trap heredado del `Dialog.astro` existente.
- `CalendarPicker`: `role="grid"`, celdas con `aria-disabled` cuando no hay slots, navegación por flechas.
- Horarios: lista de botones con `aria-pressed`.
- Cambios de paso anunciados con `aria-live="polite"`.
- Errores de validación con `aria-describedby` y mensajes textuales.
- Mobile: dialog full-screen, slots como botones ≥ 44 × 44 px.
- `prefers-reduced-motion` respetado en transiciones.

---

## 9. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| API key Google scrapeable | Restringida por HTTP referrer al dominio + a Calendar API. Alertas de quota en Google Cloud al 50 % y 80 % del free tier (1 M req/día). |
| Web3Forms 250/mes insuficiente | Volumen actual lo cubre; si se llega al límite, plan paid o swap a Formspree. |
| Dos solicitudes para el mismo hueco | El calendario se vuelve a consultar al enviar. Si Miguel aún no lo ha apuntado, es aceptable: la segunda verá el slot libre porque Miguel aún no creó el evento. Miguel lo resuelve contactando al cliente. |
| URL del calendario filtrada | Solo expone busy times opacos, no detalles. Riesgo bajo. |
| Dominio propio (`https://vorama.es`, `base: '/'`) | Tener en cuenta en URLs internas y en el referrer de la API key. |
| GCal o Web3Forms caídos | El widget muestra el error con el email como alternativa. `health.yml` vigila GCal cada día; Web3Forms no se puede probar sin enviar un email. |

---

## 10. Documentos relacionados

- `conventions.md` — naming, schemas, errores, i18n.
- `project-rules.md` — reglas duras del módulo.
- `migration-roadmap.md`, `component-inventory.md` — históricos.
- `booking-system-spec.md` — especificación funcional + setup paso a paso.
- `../architecture.md` — arquitectura general del sitio.
