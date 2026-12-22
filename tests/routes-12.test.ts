import { expect, it } from 'vitest';
import { checkRoutes, systems } from './routes';

it.each(systems.map((s) => [s.name, s] as const))('the autopilot reaches every place in %s, part 12', (_, def) => {
  expect(() => checkRoutes(def, 11)).not.toThrow();
}, 60_000);
