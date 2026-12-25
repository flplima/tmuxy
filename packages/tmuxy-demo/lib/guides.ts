import { join } from 'node:path';
import { readGuides } from '@/scripts/guides.mjs';

export const { guides, sidebar } = readGuides(join(process.cwd(), '..', '..', 'docs', 'wiki'));
