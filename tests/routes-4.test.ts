import { expect, it } from 'vitest';
import { checkRoutes, systems } from './routes';

it.each(systems.map((s) => [s.name, s] as const))('the autopilot reaches every place in %s, part 4', (_, def) => {
  expect(() => checkRoutes(def, 3)).not.toThrow();
}, 60_000);
