import { pathToFileURL } from 'node:url';
import path from 'node:path';
export const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
export const fileUrl = (rel) => pathToFileURL(path.join(root, rel)).href;
export const canvasSize = (handle) => handle.evaluate((c) => c.toDataURL().length);
