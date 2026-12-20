import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { verifyGitHubByoaBuild } from './verify-github-byoa-build.mjs'

test('BYOA build removes previously embedded App identifiers and needs no user configuration', t => {
  const root=mkdtempSync(join(tmpdir(),'cathub-byoa-build-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const dist=join(root,'server/dist/modules/github-sync')
  mkdirSync(dist,{recursive:true})
  writeFileSync(join(dist,'public-config.js'),'export const publicGitHubApp = {clientId:"Iv1.oldsynthetic",appSlug:"old-synthetic"}')
  writeFileSync(join(dist,'app-config.js'),'export const mode="byoa"')
  verifyGitHubByoaBuild(root)
  assert.equal(existsSync(join(dist,'public-config.js')),false)
  assert.ok(!readFileSync(resolve('server/package.json'),'utf8').includes('embed-github-public-config'))
  const auth=readFileSync(resolve('server/src/modules/github-sync/auth.ts'),'utf8')
  assert.ok(!auth.includes('client_secret'))
  const config=readFileSync(resolve('server/src/modules/github-sync/app-config.ts'),'utf8')
  assert.ok(!config.includes('process.env'))
  writeFileSync(join(dist,'app-config.js'),'const forbidden = process.env.CATHUB_GITHUB_CLIENT_ID')
  assert.throws(()=>verifyGitHubByoaBuild(root),/Shared GitHub App/)
})
