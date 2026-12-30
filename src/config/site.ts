// ============================================================
// site.ts — Single source of truth de datos del negocio
// Usado en los datos estructurados, la cabecera, el pie y las reservas.
// Cambiar aquí si cambia el nombre, el email, la dirección, etc.
// ============================================================

export const SITE_CONFIG = {
  name: 'Voramà Terapias',
  url: 'https://vorama.es',
  description:
    'Masaje californiano en Llorenç del Penedès (Tarragona). Sesiones individuales, a cuatro manos, en pareja y para eventos corporativos.',
  // Sin teléfono público desde 2026-12: el contacto es por email y formulario.
  email: 'vorama.terapias@gmail.com',
  // Único sitio donde se dan masajes (provisional, desde 2026-12-30). Las páginas, el pie, el mapa
  // y las reservas lo leen de aquí. Al cambiarlo, revisar también `description` (arriba), `geo`
  // (abajo) y la respuesta `pareja-3` de faqs.json: hay un test que avisa si no coinciden.
  address: {
    venue: 'Samata Yoga Studio',
    street: 'Carrer de Pompeu Fabra, 38, bajos',
    locality: 'Llorenç del Penedès',
    province: 'Tarragona',
    region: 'Cataluña',
    postalCode: '43712',
    country: 'ES',
  },
  geo: {
    latitude: 41.28224,
    longitude: 1.55311,
  },
  /**
   * Horario de atención publicado en los datos estructurados.
   * Debe coincidir con src/content/booking/availability-rules.json (0=domingo … 6=sábado).
   */
  openingHours: [
    { days: ['Saturday', 'Sunday'], opens: '09:00', closes: '21:00' },
    { days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: '18:00', closes: '21:00' },
  ],
  social: {
    instagram: 'https://www.instagram.com/vorama.terapias/',
    facebook: 'https://www.facebook.com/vorama.terapias',
  },
  googleBusiness: {
    rating: 4.9,
    count: 80,
  },
} as const;
