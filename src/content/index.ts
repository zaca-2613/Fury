import { loadContent } from './loader';
const files = import.meta.glob('/content/*/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
export const content = loadContent(files);
