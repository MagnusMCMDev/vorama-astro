# Arquitectura — Voramà Astro

> Cómo está hecho el sitio **hoy**. Última revisión: 2026-12-25.
> El plan de construcción original está en `migration-roadmap.md` (histórico).

## 1. Visión general

Web estática de Voramà Terapias (masaje californiano, Barcelona). Objetivo: que una visita acabe en una
**solicitud de reserva o de contacto que llegue al email de Miguel**. Todo lo demás (SEO, velocidad,
accesibilidad) está al servicio de eso.

No hay backend, base de datos ni analítica. Tampoco usa ningún modelo de IA en ejecución.

## 2. Stack

| Capa | Elección |
|---|---|
| Framework | Astro 7, `output: 'static'`, TypeScript estricto |
| Estilos | CSS scoped por componente + tokens `--vrm-*` (`src/styles/theme.css`) + `globals.css` |
| Contenido | Content Collections validadas con Zod (`src/content.config.ts`) |
| Imágenes | `astro:assets` (WebP con `srcset`, generadas en build) |
| Fuentes | Inter y Brygada 1918 en `src/assets/fonts/`, con preload en `BaseLayout` |
| JS | Vanilla en `<script>`; el widget de reservas se descarga al abrir el diálogo |
| Tests | Vitest + happy-dom (`src/**/*.test.ts`) |
| Hosting | GitHub Pages, `https://vorama.es`, `base: '/'` |

## 3. Carpetas

```
src/
├── pages/            una carpeta por URL (lista cerrada, ver conventions.md §5); _dev/ no se publica
├── layouts/          BaseLayout.astro: único layout, con todo el <head> (SEO, Open Graph, JSON-LD, preloads)
├── components/       layout/ · sections/ · interactive/ · booking/  (ver component-inventory.md)
├── lib/booking/      sistema de reservas (ver docs/booking/architecture.md)
├── content/          faqs, reviews, legal, booking (+ services: definida pero sin usar)
├── config/site.ts    datos del negocio: nombre, email, dirección, horario, redes, valoración
└── styles/           theme.css (tokens) · globals.css
public/               CNAME, favicon.svg, logo.svg, robots.txt
scripts/              health-check.mjs
```

## 4. Datos del negocio

- `src/config/site.ts` es la fuente única de nombre, email, dirección y horario. **No hay teléfono público**.
- Los precios y duraciones viven en `src/content/booking/services.json`, pero también están escritos en las
  páginas y en `ContactForm.astro`. `src/config/content-consistency.test.ts` falla si dejan de coincidir;
  también compara el horario de `site.ts` con `availability-rules.json`.
- FAQs sin respuesta redactada: `"pending": true` en `faqs.json`. Se ven en la página, pero no van al JSON-LD.

## 5. Formularios

| Formulario | Dónde | Envío |
|---|---|---|
| Reserva | `BookingDialog.astro` + `src/lib/booking/` | Web3Forms (`PUBLIC_WEB3FORMS_KEY`) |
| Contacto y vale regalo | `ContactForm.astro` | Web3Forms (`…_CONTACTO`, `…_REGALA`) |

La regla de email es común: `isValidEmail` en `src/lib/booking/validation.ts`.

## 6. CI, despliegue y vigilancia

- `ci.yml`: check + tests + build en cada PR a `main`.
- `deploy.yml`: lo mismo y publica, en cada push a `main` (salvo si solo cambian `docs/`, `plans/`, `README.md`
  o `CLAUDE.md`).
- `health.yml`: cada día y tras cada despliegue ejecuta `scripts/health-check.mjs` contra producción (páginas,
  widget y lectura de Google Calendar). Si falla, GitHub avisa por email. Una agenda totalmente ocupada solo
  genera un aviso, porque a veces se bloquea a propósito. **No** comprueba la entrega de Web3Forms.
  GitHub desactiva los workflows programados tras 60 días sin actividad en el repo: se reactivan en Actions.
- `dependabot.yml`: PR semanales de npm y mensuales de Actions.

`package.json` tiene `overrides` de `css-select`, `css-what` y `domutils`: `svgo` (dependencia de Astro) aún pide
versiones con vulnerabilidades y Dependabot no podía corregirlas. **Quitarlos** cuando `npm ls svgo` muestre una
versión posterior a la 4.1.0 que ya pida las corregidas.

## 7. Objetivos

Lighthouse móvil: rendimiento ≥ 90, accesibilidad 100, buenas prácticas y SEO 100. Widget de reservas < 15 KB gzip.

## 8. Si algún día hace falta servidor

Astro ya no tiene modo `hybrid`: se mantiene `output: 'static'`, se añade un adapter y se marca cada ruta de servidor
con `export const prerender = false`. Requiere cambiar de hosting (GitHub Pages no ejecuta código) y discutirlo antes.
