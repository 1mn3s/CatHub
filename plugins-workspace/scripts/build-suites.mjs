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
          return { contents: `const u=URL.createObjectURL(new Blob([${JSON.stringify(data.toString('utf8'))}],{type:'application/javascript'}));if(typeof window!=='undefined')window.addEventListener('pagehide',()=>URL.revokeObjectURL(u),{once:true});export default u`, loader: 'js' }
        })
      }}]
    })
    for (const output of result.outputFiles) writeFileSync(output.path, output.contents)
    const css = readFileSync(resolve(root, '../web/src/tokens.css'), 'utf8') + '\n' + readFileSync(resolve(root, '../web/src/hub-plugins.css'), 'utf8') + '\n' + readFileSync(resolve(root, '../web/src/polish.css'), 'utf8') + `
      *{box-sizing:border-box}
      body{margin:0;padding:16px;background:var(--bg);color:var(--text);font:14px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
      button,input,select,textarea{font:inherit}
      input,select,textarea{max-width:100%;background:var(--surface);color:var(--text);border:1px solid var(--border);border-radius:10px;padding:8px 11px;transition:border-color 140ms ease,box-shadow 140ms ease}
      input:focus,select:focus,textarea:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-dim)}
      button{cursor:pointer}
      a{color:var(--accent)}
      pre{overflow:auto}
      .plugin-suite-runtime{display:flex;flex-direction:column;gap:14px;min-width:0}
      .plugin-suite-tabs{display:flex;flex-wrap:wrap;gap:5px;padding:5px;border-radius:12px;background:var(--surface2);border:1px solid var(--border)}
      .plugin-suite-tab{display:inline-flex;align-items:center;gap:7px;height:34px;padding:0 12px;border-radius:8px;border:1px solid transparent;background:transparent;color:var(--muted);font-size:0.83rem;font-weight:620;transition:all 140ms ease}
      .plugin-suite-tab:hover{color:var(--text);background:color-mix(in srgb,var(--surface) 70%,transparent)}
      .plugin-suite-tab.active{background:var(--surface);color:var(--accent);border-color:color-mix(in srgb,var(--accent) 36%,var(--border));box-shadow:0 1px 4px rgba(0,0,0,0.08)}
      .plugin-suite-kbd{font-size:0.66rem;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;padding:1px 5px;border-radius:5px;background:var(--surface2);color:var(--muted);border:1px solid var(--border);opacity:0.75}
      .plugin-suite-tab.active .plugin-suite-kbd{background:var(--accent-dim);color:var(--accent);border-color:transparent;opacity:1}
      .plugin-suite-toolhead{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 14px;border-radius:12px;border:1px solid var(--border);background:color-mix(in srgb,var(--surface) 80%,var(--surface2))}
      .plugin-suite-toolhead-info{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 10px;min-width:0}
      .plugin-suite-toolhead-info strong{font-size:0.9rem;color:var(--text)}
      .plugin-suite-toolhead-info span{font-size:0.8rem;color:var(--muted)}
      .plugin-suite-alert{display:flex;align-items:center;justify-content:space-between;gap:10px}
      .plugin-suite-view{min-width:0;animation:pmDialogIn 150ms ease}
      .plugin-suite-skeleton{display:flex;flex-direction:column;gap:14px;padding:20px 8px;align-items:center}
      .plugin-suite-error-card{padding:24px;border-radius:14px;border:1px solid rgba(239,68,68,0.35);background:rgba(239,68,68,0.08);display:flex;flex-direction:column;gap:10px;align-items:flex-start}
      .plugin-suite-error-card h2{margin:0;font-size:1rem}
      .plugin-suite-error-card p{margin:0;font-size:0.86rem;color:var(--muted)}
      .eco-split{grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))}
      .eco-stack{min-width:0}
      .hub-card{min-width:0}
      svg{flex-shrink:0}
      @media(max-width:600px){body{padding:8px}.hub-actions{flex-wrap:wrap}.plugin-suite-kbd{display:none}}`
    writeFileSync(join(dir, 'theme.css'), css)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...suite, entry: 'index.html', defaultEnabled: true }, null, 2))
    writeFileSync(join(dir, 'index.html'), `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="theme.css">${result.outputFiles.some(file => file.path.endsWith('.css')) ? '<link rel="stylesheet" href="main.css">' : ''}</head><body><div id="root"></div><script src="cathub-bridge.js"></script><script src="main.js"></script></body></html>`)
    targets.push(dir)
  }
  return targets
}
