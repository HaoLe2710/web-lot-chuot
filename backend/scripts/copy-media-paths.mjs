import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath, URL } from 'node:url';

const source = new URL('../config/media-paths.json', import.meta.url);
const outputDirectory = new URL('../dist/config/', import.meta.url);
const destination = new URL('media-paths.json', outputDirectory);

await mkdir(fileURLToPath(outputDirectory), { recursive: true });
await copyFile(fileURLToPath(source), fileURLToPath(destination));
