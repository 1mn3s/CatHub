import { spawn } from 'node:child_process'
import { digest, privateRoot } from './storage.js'

// Native credential helpers receive secrets through stdin, never argv or a
// shell. Missing/locked helpers fall back to the temporary in-memory session.
async function run(command: string, args: string[], input = ''): Promise<string | null> {
  return new Promise(resolve => {
    const child = spawn(command, args, { windowsHide: true, stdio: ['pipe','pipe','pipe'] })
    let output = '', finished = false
    const finish = (value: string | null) => { if (finished) return; finished = true; clearTimeout(timer); resolve(value) }
    const timer = setTimeout(() => { child.kill(); finish(null) }, 10000)
    child.stdout.on('data', chunk => { output += chunk; if (output.length > 64000) { child.kill(); finish(null) } })
    child.stderr.resume()
    child.on('error', () => finish(null))
    child.on('close', code => finish(code === 0 ? output.trim() : null))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}
const account = (userId: string) => digest(privateRoot(userId))
const service = 'com.cathub.github-sync'
export async function readNativeCredentials(userId: string): Promise<string | null> {
  if (process.platform === 'darwin') return run('/usr/bin/security', ['find-generic-password','-a',account(userId),'-s',service,'-w'])
  if (process.platform === 'linux') return run('secret-tool', ['lookup','application',service,'account',account(userId)])
  return null
}
export async function writeNativeCredentials(userId: string, value: string) {
  if (process.platform === 'linux') return (await run('secret-tool', ['store','--label=CatHub GitHub Sync','application',service,'account',account(userId)], value)) !== null
  if (process.platform === 'darwin') {
    // security's interactive command interpreter reads this command on stdin;
    // JSON control characters are escaped before quoting its single argument.
    const quoted = value.replace(/\\/g,'\\\\').replace(/"/g,'\\"')
    await run('/usr/bin/security', ['-i'], `add-generic-password -U -a "${account(userId)}" -s "${service}" -w "${quoted}"\n`)
    // Interactive security can exit zero after a failed subcommand. Confirm
    // persistence before enabling automatic loading on a later session.
    return (await readNativeCredentials(userId)) === value
  }
  return false
}
export async function removeNativeCredentials(userId: string) {
  if (process.platform === 'darwin') await run('/usr/bin/security', ['delete-generic-password','-a',account(userId),'-s',service])
  if (process.platform === 'linux') await run('secret-tool', ['clear','application',service,'account',account(userId)])
}
