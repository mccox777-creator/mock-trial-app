// The circuit records that ship with the app and the website, one file per level. For the server side (the Worker);
// the app loads these lazily in src/lib/backend.ts so a phone only reads the record someone opens.
import type { Level, PastEvent } from '../lib/types';
import lawSchool from './history-law-school.json';
import collegiate from './history-collegiate.json';
import highSchool from './history-high-school.json';

const BY_LEVEL: Record<Level, PastEvent[]> = {
  law_school: lawSchool as unknown as PastEvent[],
  collegiate: collegiate as unknown as PastEvent[],
  high_school: highSchool as unknown as PastEvent[],
};

export const shippedHistory = (level: Level): PastEvent[] => BY_LEVEL[level] ?? [];
