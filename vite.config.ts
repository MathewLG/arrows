import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

/** Files under public/ are copied as-is and never pass through the bundle. */
function publicFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).split('\\').join('/'));
}

/**
 * Emits sw.js next to index.html with the exact list of files to precache: every file in
 * the bundle (hashed JS and CSS, index.html) plus everything copied from public/ (icons,
 * manifest). The version is a hash of all those files, so any change to the game yields
 * a new worker and a fresh cache.
 */
function serviceWorker(): Plugin {
  return {
    name: 'flechas-service-worker',
    apply: 'build',
    // writeBundle runs after every plugin has emitted its files, index.html included.
    writeBundle(options, bundle) {
      const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
      const fromPublic = publicFiles(publicDir);
      const files = [...Object.keys(bundle).filter((f) => !f.endsWith('.map')), ...fromPublic];
      const hash = createHash('sha256');
      for (const name of [...files].sort()) {
        const item = bundle[name];
        hash.update(name);
        if (item) hash.update(item.type === 'chunk' ? item.code : item.source);
        else hash.update(readFileSync(join(publicDir, name)));
      }
      const version = hash.digest('hex').slice(0, 12);
      const precache = ['./', ...files.map((f) => `./${f}`)];
      const source = readFileSync(new URL('./src/sw.js', import.meta.url), 'utf8')
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace("/** @type {any} */ ('__PRECACHE__')", JSON.stringify(precache));
      if (source.includes('__PRECACHE__') || source.includes('__VERSION__')) {
        throw new Error('sw.js placeholders were not replaced; the template changed shape');
      }
      writeFileSync(join(options.dir ?? 'dist', 'sw.js'), source);
    },
  };
}

export default defineConfig({
  // Relative paths, so the same build works at a domain root and under a subpath such as
  // GitHub Pages' /arrows/. The service worker and manifest scopes follow from this.
  base: './',
  plugins: [serviceWorker()],
  build: {
    target: 'es2022',
  },
});
