// Reviewed snapshot of local models for personal hardware (Ollama library + vetted HuggingFace GGUF).
export const modelCatalog = [
  {
    name: 'qwen3:8b',
    category: 'Recomendado',
    estimatedBytes: 5200000000,
    license: 'Apache-2.0',
    requirements:
      'Excelente em português, conhecimento geral, escrita e programação (5,2 GB). Ideal para GPUs de 8–12 GB VRAM (ex.: RTX 3060) ou 16+ GB RAM.',
    source: 'https://ollama.com/library/qwen3:8b'
  },
  {
    name: 'hermes3:3b',
    category: 'Livre / Hermes',
    estimatedBytes: 2000000000,
    license: 'Llama 3.2 Community',
    requirements:
      'NousResearch Hermes 3 (Llama 3.2 3B · Q4, ~2,0 GB). Rápido, excelente seguimento de instruções e estilo livre sem filtros extras.',
    source: 'https://ollama.com/library/hermes3:3b'
  },
  {
    name: 'hf.co/NousResearch/Hermes-3-Llama-3.2-3B-GGUF:Q4_K_M',
    category: 'Livre / Hermes',
    estimatedBytes: 2020000000,
    license: 'Llama 3.2 Community',
    requirements:
      'GGUF Q4_K_M oficial da NousResearch direto do HuggingFace (~2,0 GB), o mesmo modelo usado no Locally.',
    source: 'https://huggingface.co/NousResearch/Hermes-3-Llama-3.2-3B-GGUF'
  },
  {
    name: 'hermes3:8b',
    category: 'Livre / Hermes',
    estimatedBytes: 4700000000,
    license: 'Llama 3.1 Community',
    requirements:
      'NousResearch Hermes 3 (Llama 3.1 8B · ~4,7 GB). Muito mais profundo e preciso em GPUs de 8–12 GB VRAM.',
    source: 'https://ollama.com/library/hermes3:8b'
  },
  {
    name: 'dolphin-llama3:8b',
    category: 'Livre / Hermes',
    estimatedBytes: 4700000000,
    license: 'Llama 3 Community',
    requirements:
      'Dolphin Uncensored 8B (~4,7 GB). Modelo aberto sem restrições pré-impostas, ideal para uso com Modo Livre.',
    source: 'https://ollama.com/library/dolphin-llama3:8b'
  },
  {
    name: 'qwen2.5-coder:7b',
    category: 'Código',
    estimatedBytes: 4700000000,
    license: 'Apache-2.0',
    requirements:
      'Especialista local em programação, refatoração e depuração de código (4,7 GB). Ideal para GPUs de 8+ GB VRAM ou 16+ GB RAM.',
    source: 'https://ollama.com/library/qwen2.5-coder:7b'
  },
  {
    name: 'qwen3:4b',
    category: 'Equilibrado',
    estimatedBytes: 2600000000,
    license: 'Apache-2.0',
    requirements:
      'Ótimo equilíbrio entre velocidade e precisão em português e código (2,6 GB). Recomendado para 6+ GB VRAM ou 8+ GB RAM.',
    source: 'https://ollama.com/library/qwen3:4b'
  },
  {
    name: 'qwen2.5vl:3b',
    category: 'Visão / OCR',
    estimatedBytes: 3200000000,
    license: 'Qwen',
    requirements:
      'Modelo multimodal compacto excelente em OCR de livros, fórmulas, tabelas e análise de imagens (3,2 GB).',
    source: 'https://ollama.com/library/qwen2.5vl:3b'
  },
  {
    name: 'qwen2.5vl:7b',
    category: 'Visão / OCR',
    estimatedBytes: 6000000000,
    license: 'Qwen',
    requirements:
      'Alta precisão em leitura de páginas em 2 colunas, gráficos, fórmulas para LaTeX e tabelas complexas (6,0 GB).',
    source: 'https://ollama.com/library/qwen2.5vl:7b'
  },
  {
    name: 'minicpm-v:8b',
    category: 'Visão / OCR',
    estimatedBytes: 5500000000,
    license: 'Apache-2.0',
    requirements:
      'Forte em OCR de documentos densos, fotos de livros e interpretação visual local (5,5 GB).',
    source: 'https://ollama.com/library/minicpm-v:8b'
  },
  {
    name: 'llama3.2-vision:11b',
    category: 'Visão / OCR',
    estimatedBytes: 7900000000,
    license: 'Llama 3.2 Community',
    requirements:
      'Visão multimodal avançada da Meta para diagramas, fotos e documentos (7,9 GB). Ideal para GPUs de 12+ GB VRAM.',
    source: 'https://ollama.com/library/llama3.2-vision:11b'
  },
  {
    name: 'gemma3:4b',
    category: 'Equilibrado',
    estimatedBytes: 3300000000,
    license: 'Gemma',
    requirements:
      'Alta fluência textual em português e suporte multimodal de visão (imagens) integrado (3,3 GB). Recomendado para 8+ GB RAM/VRAM.',
    source: 'https://ollama.com/library/gemma3:4b'
  },
  {
    name: 'deepseek-r1:7b',
    category: 'Raciocínio',
    estimatedBytes: 4700000000,
    license: 'MIT',
    requirements:
      'Forte em raciocínio lógico, matemática e resolução passo a passo (4,7 GB). Recomendado para 8+ GB VRAM ou 16+ GB RAM.',
    source: 'https://ollama.com/library/deepseek-r1:7b'
  },
  {
    name: 'phi4-mini',
    category: 'Raciocínio',
    estimatedBytes: 2500000000,
    license: 'MIT',
    requirements:
      'Compacto e forte em lógica, matemática e código com licença MIT (2,5 GB).',
    source: 'https://ollama.com/library/phi4-mini'
  },
  {
    name: 'llama3.2:3b',
    category: 'Equilibrado',
    estimatedBytes: 2000000000,
    license: 'Llama 3.2 Community',
    requirements:
      'Bom desempenho geral em chat, resumos e traduções (2,0 GB).',
    source: 'https://ollama.com/library/llama3.2:3b'
  },
  {
    name: 'qwen3:1.7b',
    category: 'Ultra-leve',
    estimatedBytes: 1400000000,
    license: 'Apache-2.0',
    requirements:
      'Leve e ágil para máquinas sem GPU dedicada (1,4 GB). Recomendado para 4+ GB RAM livre.',
    source: 'https://ollama.com/library/qwen3:1.7b'
  },
  {
    name: 'llama3.2:1b',
    category: 'Ultra-leve',
    estimatedBytes: 1300000000,
    license: 'Llama 3.2 Community',
    requirements: 'Modelo compacto da Meta (1,3 GB), respostas rápidas em CPU.',
    source: 'https://ollama.com/library/llama3.2:1b'
  },
  {
    name: 'gemma3:1b',
    category: 'Ultra-leve',
    estimatedBytes: 815000000,
    license: 'Gemma',
    requirements: 'Modelo leve do Google (815 MB) para notas rápidas em CPU.',
    source: 'https://ollama.com/library/gemma3:1b'
  },
  {
    name: 'qwen3:0.6b',
    category: 'Ultra-leve',
    estimatedBytes: 523000000,
    license: 'Apache-2.0',
    requirements:
      'Ultra-rápido para testes básicos em CPU (523 MB). Limitado em precisão factual e código complexo.',
    source: 'https://ollama.com/library/qwen3:0.6b'
  }
]

export function catalog(query = '') {
  const q = query.slice(0, 100).toLowerCase()
  return {
    reviewedAt: '2026-11-27',
    models: modelCatalog.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.requirements.toLowerCase().includes(q)
    )
  }
}
