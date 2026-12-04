import { api } from '../../sdk/api'

export function runVirtualShellCommand(rawLine: string): { output: string; clear?: boolean } {
  const line = rawLine.trim()
  if (!line) return { output: '' }
  const [cmd, ...rest] = line.split(/\s+/)
  const arg = rest.join(' ')
  switch (cmd.toLowerCase()) {
    case 'help':
      return {
        output: [
          'Comandos do Shell Virtual Seguro (multiplataforma):',
          '  help           - Lista os comandos disponíveis',
          '  date           - Exibe data e hora atuais',
          '  echo <texto>   - Repete texto na saída',
          '  calc <a+b>     - Operação aritmética básica (+ - * /)',
          '  host <cmd>     - Executa comando local da allowlist (Desktop opt-in)',
          '  clear          - Limpa a tela'
        ].join('\r\n')
      }
    case 'date':
      return { output: new Date().toLocaleString('pt-BR') }
    case 'echo':
      return { output: arg }
    case 'clear':
      return { output: '', clear: true }
    case 'calc': {
      if (!/^[0-9+\-*/().\s]+$/.test(arg)) return { output: 'Uso seguro: apenas números e + - * / ( )' }
      try {
        // Safe arithmetic-only parser via Function after strict regex whitelist
        const val = new Function(`return (${arg})`)() as number
        return { output: String(val) }
      } catch {
        return { output: 'Expressão inválida' }
      }
    }
    default:
      return { output: `Comando virtual desconhecido: "${cmd}". Digite "help" ou use "host <cmd>".` }
  }
}

export function fetchAllowedHostCommands() {
  return api<{ commands: Array<{ command: string; description: string }> }>('/plugin-runtime/terminal/allowed')
}

export function execHostCommand(command: string) {
  return api<{ command: string; exitCode: number; stdout: string; stderr: string }>(
    '/plugin-runtime/terminal/exec',
    { method: 'POST', body: JSON.stringify({ command }) }
  )
}
