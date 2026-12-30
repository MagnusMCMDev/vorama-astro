import { describe, it, expect } from 'vitest';
import services from '../content/booking/services.json';
import rules from '../content/booking/availability-rules.json';
import faqs from '../content/faqs/faqs.json';
import { SITE_CONFIG } from './site.ts';

// Los precios y el horario están escritos en varios sitios. Si se cambia uno y se olvida otro,
// la web enseñaría un precio distinto del que llega en la reserva: que falle aquí, no en producción.
const sources = import.meta.glob(
  ['../pages/**/*.astro', '../components/interactive/ContactForm.astro'],
  { query: '?raw', import: 'default', eager: true },
) as Record<string, string>;

describe('coherencia de los datos del negocio', () => {
  it('ninguna página anuncia masajes en la ubicación anterior', () => {
    // Menciones correctas: dónde estudió Miguel y el aviso de que ya no atiende allí.
    const allowed = [/en 2013 en Barcelona/, /Ya no atiendo en Barcelona/];
    const texts = [...Object.entries(sources), ['faqs.json', JSON.stringify(faqs)], ['site.ts', JSON.stringify(SITE_CONFIG)]];
    const found = texts.filter(([, text]) => /barcelona/i.test(allowed.reduce((t, ok) => t.replace(ok, ''), text!)));
    expect(found.map(([file]) => file)).toEqual([]);
  });

  it('la descripción y la FAQ dicen la misma dirección que site.ts', () => {
    const { venue, street, locality } = SITE_CONFIG.address;
    const answer = faqs.find((f) => f.id === 'pareja-3')!.answer;
    for (const part of [venue, street, locality]) expect(answer).toContain(part);
    expect(SITE_CONFIG.description).toContain(locality);
  });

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
