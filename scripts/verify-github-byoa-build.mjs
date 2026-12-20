import { rmSync, readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function verifyGitHubByoaBuild(root) {
  const dist = resolve(root,'server/dist/modules/github-sync')
  // tsc preserves removed modules. Remove the old shared App module from
  // incremental builds so previously embedded identifiers cannot be packaged.
  for (const suffix of ['.js','.js.map','.d.ts']) rmSync(join(dist,`public-config${suffix}`),{force:true})
  for (const entry of readdirSync(dist)) {
    if (!entry.endsWith('.js') || entry.endsWith('.test.js')) continue
    const source = readFileSync(join(dist,entry),'utf8')
    if (/publicGitHubApp|github-app\.public\.json|CATHUB_GITHUB_CLIENT_ID|CATHUB_GITHUB_APP_SLUG/.test(source)) throw Error('Shared GitHub App configuration must not be distributed')
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  verifyGitHubByoaBuild(resolve(import.meta.dirname,'..'))
  console.log('GitHub BYOA build: no shared App metadata or environment configuration.')
}
