import { z } from 'zod';
import { type Extra, type Link, linkList } from './network';

/** Systems and planets that players sent in. Only approved ones are in the game. See `community/README.md`. */
export const HOME_REPO = 'jameztinkez/uniting-space';

const entry = z.strictObject({
  /** Who sent it, by their GitHub name. Only they can take it down. */
  owner: z.string().regex(/^[A-Za-z0-9-]{1,39}$/, 'must be a GitHub name'),
  /** The day it was approved. */
  on: z.iso.date(),
  /** A fingerprint of what was approved. Any change to the file gives another one. */
  print: z.string().regex(/^[0-9a-f]{64}$/, 'must be 64 letters and digits'),
});
export const approvals = z.strictObject({ systems: z.record(z.string(), entry), planets: z.record(z.string(), entry), links: linkList });
export type Approvals = z.infer<typeof approvals>;

const systemFiles = import.meta.glob('../../community/systems/*.json', { eager: true, import: 'default' });
const planetFiles = import.meta.glob('../../community/planets/*.json', { eager: true, import: 'default' });
const approvedFile = import.meta.glob('../../community/approved.json', { eager: true, import: 'default' });

const byId = (files: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(files).map(([path, file]) => [path.replace(/^.*\/|\.json$/g, ''), file]));

/** Everything in the folder, whether or not it has been approved. */
export const COMMUNITY = { systems: byId(systemFiles), planets: byId(planetFiles), approved: Object.values(approvedFile)[0] };

const pickApproved = (files: Record<string, unknown>, list: Record<string, unknown>): Extra[] =>
  Object.keys(list).filter((id) => Object.hasOwn(files, id)).map((id) => ({ from: id, file: files[id] }));

export const approvedSystems = (): { extras: Extra[]; links: { from: string; link: Link }[] } => {
  const read = approvals.safeParse(COMMUNITY.approved);
  if (!read.success) return { extras: [], links: [] };
  return { extras: pickApproved(COMMUNITY.systems, read.data.systems), links: read.data.links.map((link) => ({ from: 'community links', link })) };
};

export const approvedPlanets = (): Extra[] => {
  const read = approvals.safeParse(COMMUNITY.approved);
  return read.success ? pickApproved(COMMUNITY.planets, read.data.planets) : [];
};
