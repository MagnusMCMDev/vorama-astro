// ============================================================
// site.ts — Single source of truth de datos del negocio
// Usado en los datos estructurados, la cabecera, el pie y las reservas.
// Cambiar aquí si cambia el nombre, el email, la dirección, etc.
// ============================================================

export const SITE_CONFIG = {
  name: 'Voramà Terapias',
  url: 'https://vorama.es',
  description:
    'Centro de masaje californiano en Barcelona. Sesiones individuales, a cuatro manos, en pareja y para eventos corporativos.',
  // Sin teléfono público desde 2026-12: el contacto es por email y formulario.
  email: 'vorama.terapias@gmail.com',
  address: {
    street: 'Carrer de Sant Antoni Maria Claret, 51, local 3 Despacho 3',
    locality: 'Barcelona',
    region: 'Cataluña',
    postalCode: '08025',
    country: 'ES',
  },
  geo: {
    latitude: 41.4095,
    longitude: 2.1754,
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
