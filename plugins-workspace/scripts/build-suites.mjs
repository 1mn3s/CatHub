import { build } from 'esbuild'
import { register } from 'tsx/esm/api'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

register()
const { SUITE_PLUGINS } = await import('../../server/src/modules/plugins/registry.ts')
const root = resolve(import.meta.dirname, '..')
const require = createRequire(join(root, 'package.json'))

export async function buildOfficialSuites() {
  const targets = []
  for (const suite of SUITE_PLUGINS) {
    const dir = join(root, 'build-suites', suite.id)
    mkdirSync(dir, { recursive: true })
    const loaders = suite.modules.map(module => `${JSON.stringify(module.id)}: () => import(${JSON.stringify(join(root, 'catalog', module.id, 'view.tsx').replaceAll('\\', '/'))})`).join(',\n')
    const result = await build({
      stdin: { contents: `import {mountSuite} from './sdk/runtime'; mountSuite({${loaders}});`, resolveDir: root, loader: 'tsx' },
      bundle: true, write: false, outdir: dir, entryNames: 'main', platform: 'browser', format: 'iife', target: 'es2022', jsx: 'automatic', minify: true,
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [{ name: 'cathub-plugin-adapters', setup(builder) {
        builder.onResolve({ filter: /features\/ocr\/ocrEngine$/ }, () => ({ path: resolve(root, '../web/src/features/ocr/ocrEngine.ts') }))
        builder.onResolve({ filter: /^\.\.\/\.\.\/\.\.\/api$/ }, args => args.importer.includes('plugins-workspace') ? { path: join(root, 'sdk/api.ts') } : undefined)
        builder.onResolve({ filter: /\?url$/ }, args => ({ path: require.resolve(args.path.slice(0, -4), { paths: [args.resolveDir] }), namespace: 'cathub-asset' }))
        builder.onLoad({ filter: /.*/, namespace: 'cathub-asset' }, args => {
          const data = readFileSync(args.path)
          if (args.path.endsWith('.wasm')) return { contents: `export default ${JSON.stringify('data:application/wasm;base64,' + data.toString('base64'))}`, loader: 'js' }
          return { contents: `export default URL.createObjectURL(new Blob([${JSON.stringify(data.toString('utf8'))}],{type:'application/javascript'}))`, loader: 'js' }
        })
      }}]
    })
    for (const output of result.outputFiles) writeFileSync(output.path, output.contents)
    const css = readFileSync(resolve(root, '../web/src/tokens.css'), 'utf8') + '\n' + readFileSync(resolve(root, '../web/src/hub-plugins.css'), 'utf8') + `
      *{box-sizing:border-box}body{margin:0;padding:12px;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,sans-serif}button,input,select,textarea{font:inherit}input,select,textarea{max-width:100%;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:8px}button{cursor:pointer}a{color:var(--accent)}pre{overflow:auto}.plugin-suite-tabs{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}.eco-split{grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}.eco-stack{min-width:0}.hub-card{min-width:0}svg{flex-shrink:0}@media(max-width:600px){body{padding:6px}.hub-actions{flex-wrap:wrap}}`
    writeFileSync(join(dir, 'theme.css'), css)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...suite, entry: 'index.html', defaultEnabled: true }, null, 2))
    writeFileSync(join(dir, 'index.html'), `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="theme.css">${result.outputFiles.some(file => file.path.endsWith('.css')) ? '<link rel="stylesheet" href="main.css">' : ''}</head><body><div id="root"></div><script src="cathub-bridge.js"></script><script src="main.js"></script></body></html>`)
    targets.push(dir)
  }
  return targets
}
