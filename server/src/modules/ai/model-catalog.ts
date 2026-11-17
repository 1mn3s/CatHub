// Reviewed snapshot, not an automatically fetched registry or a hardware guarantee.
export const modelCatalog = [
  {
    name: 'qwen3:0.6b',
    estimatedBytes: 523000000,
    license: 'Apache-2.0',
    requirements:
      'Espaço para pelo menos 523 MB de pesos, além de cache e memória de execução. RAM/VRAM exatas dependem do contexto e runtime.',
    source: 'https://ollama.com/library/qwen3:0.6b'
  },
  {
    name: 'qwen3:1.7b',
    estimatedBytes: 1400000000,
    license: 'Apache-2.0',
    requirements:
      'Espaço para pelo menos 1,4 GB de pesos, além de cache e memória de execução. RAM/VRAM exatas dependem do contexto e runtime.',
    source: 'https://ollama.com/library/qwen3:1.7b'
  }
]

export function catalog(query = '') {
  return {
    reviewedAt: '2026-11-17',
    models: modelCatalog.filter((item) => item.name.includes(query.slice(0, 100).toLowerCase()))
  }
}
