import { describe, it, expect } from 'vitest';
import services from '../content/booking/services.json';
import rules from '../content/booking/availability-rules.json';
import { SITE_CONFIG } from './site.ts';

// Los precios y el horario están escritos en varios sitios. Si se cambia uno y se olvida otro,
// la web enseñaría un precio distinto del que llega en la reserva: que falle aquí, no en producción.
const sources = import.meta.glob(
  ['../pages/**/*.astro', '!../pages/_dev/**', '../components/interactive/ContactForm.astro', '../content/services/*.md'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

describe('coherencia de los datos del negocio', () => {
  it('cada «N min — P€» publicado existe en services.json', () => {
    const valid = new Set(services.map((s) => `${s.durationMin}-${s.priceEur}`));
    const found = Object.entries(sources).flatMap(([file, text]) =>
      [...text.matchAll(/(\d{2,3}) min(?:utos)?\s*—\s*(\d+) ?€/g)].map((m) => ({ file, pair: `${m[1]}-${m[2]}` })));
    expect(found.length).toBeGreaterThan(10);
    expect(found.filter((f) => !valid.has(f.pair))).toEqual([]);
  });

  it('cada tarjeta de reserva muestra el precio y la duración de su servicio', () => {
    const cards = Object.values(sources).flatMap((text) => text.match(/<ReservaCard[\s\S]*?\/>/g) ?? []);
    expect(cards.length).toBeGreaterThanOrEqual(6);
    for (const card of cards) {
      const service = services.find((s) => card.includes(`"${s.id}"`));
      expect(service, card).toBeDefined();
      expect(card).toContain(`price="${service!.priceEur}€"`);
      expect(card).toContain(`{${service!.durationMin}}`);
    }
  });

  it('el horario para Google coincide con las reglas de reserva', () => {
    const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const weekly = rules.find((r) => r.serviceId === 'californiano-90')!.weekly as Record<string, { start: string; end: string }[]>;
    const published = SITE_CONFIG.openingHours.flatMap((h) => h.days.map((d) => `${d} ${h.opens}-${h.closes}`)).sort();
    const bookable = Object.entries(weekly).flatMap(([d, ranges]) => ranges.map((r) => `${DAYS[Number(d)]} ${r.start}-${r.end}`)).sort();
    expect(published).toEqual(bookable);
  });
});
