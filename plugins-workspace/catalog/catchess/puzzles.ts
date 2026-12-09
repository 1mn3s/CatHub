import type { Color } from './engine'

export type TacticalMotif =
  | 'mate1'
  | 'mate2'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discovered'
  | 'deflection'
  | 'sacrifice'
  | 'promotion'

export const MOTIF_LABELS: Record<TacticalMotif, string> = {
  mate1: 'Mate em 1',
  mate2: 'Mate em 2',
  fork: 'Garfo / Duplo',
  pin: 'Cravada',
  skewer: 'Espeto (Raio-X)',
  discovered: 'Ataque Descoberto',
  deflection: 'Desvio / Sobrecarga',
  sacrifice: 'Sacrifício Tático',
  promotion: 'Promoção Tática'
}

export type ChessPuzzle = {
  id: string
  title: string
  motif: TacticalMotif
  difficulty: 1 | 2 | 3 | 4
  rating: number
  fen: string
  solutionUci: string[]
  hint: string
  explanation: string
}

export type OpeningStep = {
  san: string
  note: string
}

export type OpeningDrill = {
  id: string
  name: string
  eco: string
  playerColor: Color
  summary: string
  keyIdeas: string[]
  line: OpeningStep[]
}

export type EndgameDrill = {
  id: string
  title: string
  category: string
  difficulty: 1 | 2 | 3
  playerColor: Color
  objective: 'win' | 'draw'
  fen: string
  goalText: string
  tips: string[]
}

export const TACTICAL_PUZZLES: readonly ChessPuzzle[] = [
  // ==================== MATE EM 1 ====================
  {
    id: 'm1-back-rank',
    title: 'Mate do Corredor Clássico',
    motif: 'mate1',
    difficulty: 1,
    rating: 850,
    fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    solutionUci: ['d1d8'],
    hint: 'O rei preto está preso atrás dos próprios peões na 8ª fileira.',
    explanation: 'Td8# é xeque-mate imediato: os peões f7, g7 e h7 bloqueiam a fuga do rei na 7ª fileira.'
  },
  {
    id: 'm1-queen-kiss',
    title: 'Beijo da Morte (Mate Pastor)',
    motif: 'mate1',
    difficulty: 1,
    rating: 900,
    fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    solutionUci: ['h5f7'],
    hint: 'O ponto f7 só está defendido pelo rei preto.',
    explanation: 'Dxf7# é o clássico Beijo da Morte: a dama captura em f7 apoiada pelo bispo em c4.'
  },
  {
    id: 'm1-arabian',
    title: 'Mate Árabe (Torre + Cavalo)',
    motif: 'mate1',
    difficulty: 1,
    rating: 1000,
    fen: '7k/5R2/5N2/8/8/8/8/6K1 w - - 0 1',
    solutionUci: ['f7h7'],
    hint: 'O cavalo em f6 controla g8 e protege a casa h7.',
    explanation: 'Th7# é o Mate Árabe: o cavalo retira a casa de fuga g8 e sustenta a torre no canto.'
  },
  {
    id: 'm1-black-corridor',
    title: 'Contra-Ataque na 1ª Fileira (Pretas)',
    motif: 'mate1',
    difficulty: 1,
    rating: 950,
    fen: '4r1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1',
    solutionUci: ['e8e1'],
    hint: 'O rei branco não tem "respiro" na 2ª fileira.',
    explanation: 'Te1# pune a falta de uma casa de fuga ("luft") para o rei branco na primeira fileira.'
  },

  // ==================== GARFO / DUPLO ====================
  {
    id: 'fork-royal-knight',
    title: 'Garfo Real de Cavalo (Rei e Dama)',
    motif: 'fork',
    difficulty: 1,
    rating: 1100,
    fen: '4q1k1/pp5p/8/3N4/8/8/PP4PP/6K1 w - - 0 1',
    solutionUci: ['d5f6', 'g8f7', 'f6e8'],
    hint: 'Encontre a casa de onde o cavalo dá xeque e ataca a dama preta ao mesmo tempo.',
    explanation: '1.Cf6+! aplica um garfo real em Rei (g8) e Dama (e8). Após 1...Rf7, 2.Cxe8 vence a dama.'
  },
  {
    id: 'fork-knight-c7',
    title: 'Garfo de Cavalo em c7 (Rei e Torre)',
    motif: 'fork',
    difficulty: 1,
    rating: 1050,
    fen: 'r3k2r/ppp2ppp/2n5/1N1p4/8/8/PPP2PPP/R3K2R w KQkq - 0 1',
    solutionUci: ['b5c7', 'e8d7', 'c7a8'],
    hint: 'A casa c7 ataca simultaneamente o rei em e8 e a torre em a8.',
    explanation: '1.Cxc7+! dá duplo no rei e na torre de a8. Após 1...Rd7, 2.Cxa8 ganha uma torre limpa.'
  },
  {
    id: 'fork-queen-double',
    title: 'Duplo de Dama (Xeque + Peça Solta)',
    motif: 'fork',
    difficulty: 2,
    rating: 1200,
    fen: '6k1/5pp1/7p/r7/8/8/5PPP/3Q2K1 w - - 0 1',
    solutionUci: ['d1d8', 'g8h7', 'd8a5'],
    hint: 'A torre preta em a5 está sem defesa. Dê xeque alinhando-se com ela.',
    explanation: '1.Dd8+! força 1...Rh7 e permite 2.Dxa5, capturando a torre desprotegida na 5ª fileira.'
  },
  {
    id: 'fork-pawn-center',
    title: 'Garfo de Peão no Centro',
    motif: 'fork',
    difficulty: 1,
    rating: 1000,
    fen: 'r1bq1rk1/ppp2ppp/3b1n2/8/3PP3/5N2/PPP2PPP/R1BQ1RK1 w - - 0 1',
    solutionUci: ['e4e5'],
    hint: 'Avance um peão central para atacar duas peças menores simultaneamente.',
    explanation: '1.e5! ataca o bispo em d6 e o cavalo em f6 ao mesmo tempo, garantindo ganho de peça.'
  },

  // ==================== CRAVADA (PIN) ====================
  {
    id: 'pin-absolute-rook',
    title: 'Cravada Absoluta na Coluna e',
    motif: 'pin',
    difficulty: 2,
    rating: 1200,
    fen: '4k3/4q3/8/8/8/8/R7/4K3 w - - 0 1',
    solutionUci: ['a2e2', 'e7e2', 'e1e2'],
    hint: 'A dama e o rei pretos estão alinhados na coluna e.',
    explanation: '1.Te2! crava a dama ao rei na coluna e. Sem saída, as pretas perdem a dama pela torre.'
  },
  {
    id: 'pin-bishop-queen',
    title: 'Cravada Diagonal Fatal',
    motif: 'pin',
    difficulty: 2,
    rating: 1250,
    fen: '6k1/5q2/8/8/8/8/8/3BK3 w - - 0 1',
    solutionUci: ['d1b3'],
    hint: 'Coloque seu bispo na diagonal a2-g8 para imobilizar a dama preta.',
    explanation: '1.Bb3! crava a dama em f7 contra o rei em g8 — a dama não pode sair da diagonal.'
  },
  {
    id: 'pin-pile-up',
    title: 'Pressionar a Peça Cravada',
    motif: 'pin',
    difficulty: 2,
    rating: 1300,
    fen: 'r1bqk2r/ppp2ppp/2n5/1B2p3/3P4/8/PPP2PPP/R1BQK1NR w KQkq - 0 1',
    solutionUci: ['d4d5'],
    hint: 'O cavalo em c6 está cravado ao rei em e8 — ataque-o com uma peça de menor valor!',
    explanation: '1.d5! aplica o princípio de atacar uma peça cravada com um peão, ganhando material.'
  },

  // ==================== ESPETO (SKEWER) ====================
  {
    id: 'skewer-rook-king-queen',
    title: 'Espeto de Torre (Rei e Dama)',
    motif: 'skewer',
    difficulty: 2,
    rating: 1200,
    fen: '8/8/8/1k4q1/8/8/8/R6K w - - 0 1',
    solutionUci: ['a1a5', 'b5b6', 'a5g5'],
    hint: 'Dê xeque pela 5ª fileira atravessando o rei em direção à dama.',
    explanation: '1.Ta5+! espeta o rei em b5 e a dama em g5. Quando o rei sai (1...Rb6), 2.Txg5 vence a dama.'
  },
  {
    id: 'skewer-bishop-diagonal',
    title: 'Espeto de Bispo na Grande Diagonal',
    motif: 'skewer',
    difficulty: 2,
    rating: 1250,
    fen: '6r1/8/8/3k4/8/8/8/3B3K w - - 0 1',
    solutionUci: ['d1b3', 'd5e5', 'b3g8'],
    hint: 'O rei em d5 e a torre em g8 estão na mesma diagonal clara.',
    explanation: '1.Bb3+! força o rei a sair da diagonal a2-g8, deixando a torre em g8 indefesa (2.Bxg8).'
  },

  // ==================== ATAQUE DESCOBERTO ====================
  {
    id: 'discovered-check-win-queen',
    title: 'Xeque Descoberto Ganhando a Dama',
    motif: 'discovered',
    difficulty: 2,
    rating: 1350,
    fen: '3q2k1/5ppp/8/3B4/8/8/5PPP/3R2K1 w - - 0 1',
    solutionUci: ['d5f7', 'g8f7', 'd1d8'],
    hint: 'Mova o bispo de d5 dando xeque para descobrir o ataque da torre em d1 contra a dama em d8.',
    explanation: '1.Bxf7+! dá xeque com o bispo enquanto a torre em d1 passa a atacar a dama em d8. Após 1...Rxf7, 2.Txd8 ganha a dama!'
  },
  {
    id: 'discovered-double-check-mate',
    title: 'Xeque Duplo Mortal',
    motif: 'discovered',
    difficulty: 3,
    rating: 1500,
    fen: '3rkb2/3p1p2/4N3/8/8/8/8/4R1K1 w - - 0 1',
    solutionUci: ['e6c7'],
    hint: 'O cavalo pode dar xeque ao mesmo tempo em que descobre o xeque da torre em e1.',
    explanation: '1.Cc7#! É xeque duplo (Cavalo + Torre): nenhuma peça pode capturar ambos os atacantes e o rei não tem fuga.'
  },

  // ==================== DESVIO / SOBRECARGA ====================
  {
    id: 'deflection-back-rank',
    title: 'Desvio na 8ª Fileira',
    motif: 'deflection',
    difficulty: 3,
    rating: 1450,
    fen: '2rr2k1/5ppp/8/8/8/3Q4/5PPP/3R2K1 w - - 0 1',
    solutionUci: ['d3d8', 'c8d8', 'd1d8'],
    hint: 'Sacrifique a dama para eliminar os defensores da última fileira.',
    explanation: '1.Dxd8+! força 1...Txd8, permitindo 2.Txd8# — clássico tema de eliminação/desvio na 8ª fileira.'
  },
  {
    id: 'deflection-overloaded-queen',
    title: 'Dama Sobrecarregada',
    motif: 'deflection',
    difficulty: 3,
    rating: 1550,
    fen: '6k1/2r1qppp/8/8/8/8/3Q1PPP/2R1R1K1 w - - 0 1',
    solutionUci: ['c1c7', 'e7c7', 'e1e8'],
    hint: 'A dama preta em e7 tem duas tarefas: defender c7 e impedir Te8#.',
    explanation: '1.Txc7! sobrecarrega a dama preta. Se 1...Dxc7, 2.Te8# é xeque-mate imediato!'
  },

  // ==================== SACRIFÍCIO TÁTICO ====================
  {
    id: 'sac-smothered-mate',
    title: 'Mate Sufocado (Legado de Philidor)',
    motif: 'sacrifice',
    difficulty: 4,
    rating: 1750,
    fen: '5r1k/6pp/7N/8/8/1Q6/8/6K1 w - - 0 1',
    solutionUci: ['b3g8', 'f8g8', 'h6f7'],
    hint: 'Sacrifique a dama em g8 para trancar o rei preto com sua própria torre!',
    explanation: '1.Dg8+!! Txg8 (forçado, pois Ch6 defende g8) 2.Cf7#! O rei fica sufocado pelas próprias peças.'
  },
  {
    id: 'sac-anastasia',
    title: 'Mate de Anastásia (Sacrifício em h7)',
    motif: 'sacrifice',
    difficulty: 3,
    rating: 1650,
    fen: '7k/4N1pp/8/7Q/8/5R2/8/6K1 w - - 0 1',
    solutionUci: ['h5h7', 'h8h7', 'f3h3'],
    hint: 'O cavalo em e7 controla g8 e g6. Sacrifique a dama para abrir a coluna h!',
    explanation: '1.Dxh7+!! Rxh7 2.Th3#! O cavalo bloqueia todas as saídas pela coluna g enquanto a torre dá mate na coluna h.'
  },

  // ==================== MATE EM 2 ====================
  {
    id: 'm2-opera-mate',
    title: 'Mate da Ópera (Paul Morphy, 1858)',
    motif: 'mate2',
    difficulty: 2,
    rating: 1400,
    fen: '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16',
    solutionUci: ['b3b8', 'd7b8', 'd1d8'],
    hint: 'Sacrifique a dama em b8 para desviar o cavalo que protege d8.',
    explanation: '1.Db8+! Cxb8 2.Td8#! Uma das combinações mais famosas da história do xadrez.'
  },
  {
    id: 'm2-boden',
    title: 'Mate de Boden (Bispos Cruzados)',
    motif: 'mate2',
    difficulty: 3,
    rating: 1600,
    fen: '2kr4/pp1b4/2p5/8/4QB2/3B4/8/6K1 w - - 0 1',
    solutionUci: ['e4c6', 'b7c6', 'd3a6'],
    hint: 'Sacrifique a dama em c6 para abrir a diagonal a6-c8 ao seu bispo.',
    explanation: '1.Dxc6+!! bxc6 2.Ba6#! Os dois bispos cruzados fecham todas as casas ao redor do rei.'
  },

  // ==================== PROMOÇÃO TÁTICA ====================
  {
    id: 'promo-underpromote-knight',
    title: 'Subpromoção para Cavalo com Garfo Real',
    motif: 'promotion',
    difficulty: 4,
    rating: 1800,
    fen: '8/3q1P1k/8/8/8/8/r7/6K1 w - - 0 1',
    solutionUci: ['f7f8n', 'h7g7', 'f8d7'],
    hint: 'Promover para dama não dá xeque — escolha uma peça menor que aplique garfo em Rei e Dama!',
    explanation: '1.f8=C+!! dá xeque no rei em h7 e ataca a dama em d7 simultaneamente. Após 1...Rg7, 2.Cxd7 vence a dama.'
  }
]

export const OPENING_DRILLS: readonly OpeningDrill[] = [
  {
    id: 'italian-giuoco',
    name: 'Abertura Italiana (Giuoco Piano)',
    eco: 'C50',
    playerColor: 'w',
    summary: 'Clássica e direta: controle do centro, desenvolvimento rápido e pressão sobre o ponto fraco f7.',
    keyIdeas: [
      'Desenvolver Bf1-c4 mirando f7 antes de rocar.',
      'Preparar c3 e d4 para dominar o centro com peões.',
      'Manter o rei seguro com roque curto rápido.'
    ],
    line: [
      { san: 'e4', note: 'Ocupa o centro e abre diagonais para a dama e o bispo de casas claras.' },
      { san: 'e5', note: 'As pretas respondem simetricamente disputando o centro.' },
      { san: 'Nf3', note: 'Desenvolve o cavalo atacando o peão de e5 e preparando o roque.' },
      { san: 'Nc6', note: 'Defende e5 naturalmente desenvolvendo uma peça.' },
      { san: 'Bc4', note: 'Lance característico da Italiana: aponta diretamente para a casa sensível f7.' },
      { san: 'Bc5', note: 'As pretas entram no Giuoco Piano ("Jogo Calmo"), mirando f2.' },
      { san: 'c3', note: 'Prepara o avanço central d4 com apoio de peão.' },
      { san: 'Nf6', note: 'Contra-ataca o peão branco em e4.' },
      { san: 'd3', note: 'Protege e4 solidamente (Giuoco Pianissimo) e libera o bispo de c1.' }
    ]
  },
  {
    id: 'ruy-lopez',
    name: 'Abertura Espanhola (Ruy Lopez)',
    eco: 'C65',
    playerColor: 'w',
    summary: 'A rainha das aberturas abertas: pressão estratégica duradoura sobre o centro preto e o cavalo de c6.',
    keyIdeas: [
      'Bb5 pressiona o defensor de e5 desde o 3º lance.',
      'Roque rápido seguido de Te1 e c3-d4.',
      'Evitar ceder o par de bispos cedo sem ganho concreto.'
    ],
    line: [
      { san: 'e4', note: 'Domínio central imediato.' },
      { san: 'e5', note: 'Resposta clássica.' },
      { san: 'Nf3', note: 'Ataca e5 com ganho de tempo.' },
      { san: 'Nc6', note: 'Defende e5.' },
      { san: 'Bb5', note: 'A Ruy Lopez: pressiona o defensor de e5 e prepara luta posicional.' },
      { san: 'a6', note: 'Defesa Morphy: questiona imediatamente o bispo branco.' },
      { san: 'Ba4', note: 'Mantém a pressão na diagonal a4-e8.' },
      { san: 'Nf6', note: 'Ataca e4 e desenvolve.' },
      { san: 'O-O', note: 'Coloca o rei em segurança; e4 é taticamente protegido por Te1.' }
    ]
  },
  {
    id: 'london-system',
    name: 'Sistema Londres',
    eco: 'D02',
    playerColor: 'w',
    summary: 'Estrutura sólida, fácil de memorizar e muito prática para estudo: pirâmide c3-d4-e3 com Bf4 ativo.',
    keyIdeas: [
      'Tirar o bispo de c1 para f4 ANTES de jogar e3.',
      'Construir a pirâmide sólida c3-d4-e3 controlando e5.',
      'Instalar o cavalo em e5 apoiado por f4 ou atacar na ala do rei.'
    ],
    line: [
      { san: 'd4', note: 'Controla o centro e abre caminho para o bispo de casas escuras.' },
      { san: 'd5', note: 'As pretas igualam o espaço central.' },
      { san: 'Bf4', note: 'A marca registrada do Londres: desenvolve o bispo antes de fechar com e3.' },
      { san: 'Nf6', note: 'Desenvolvimento clássico das pretas.' },
      { san: 'e3', note: 'Consolida d4 e abre diagonal para o bispo de f1.' },
      { san: 'e6', note: 'As pretas preparam Be7 e c5.' },
      { san: 'Nd2', note: 'Desenvolve o cavalo sem bloquear o peão de c2.' },
      { san: 'Bd6', note: 'Propõe troca do bispo ativo em f4.' },
      { san: 'Bg3', note: 'Recua mantendo controle de e5; se Bxg3, hxg3 abre a coluna h para a torre!' }
    ]
  },
  {
    id: 'queens-gambit',
    name: 'Gambito da Dama',
    eco: 'D06',
    playerColor: 'w',
    summary: 'Oferece o peão lateral de c4 para desviar o peão central preto de d5 e construir maioria central.',
    keyIdeas: [
      'Pressionar d5 com c4 e Cc3.',
      'Se as pretas aceitarem (dxc4), recuperar o peão com e3/Bxc4 ou Da4+.',
      'Desenvolver peças harmoniosamente com foco na coluna c.'
    ],
    line: [
      { san: 'd4', note: 'Controle central clássico.' },
      { san: 'd5', note: 'Resposta simétrica.' },
      { san: 'c4', note: 'O Gambito da Dama: ataca a base do centro preto em d5.' },
      { san: 'e6', note: 'Gambito da Dama Recusado (QGD): mantém o centro firme.' },
      { san: 'Nc3', note: 'Aumenta a pressão sobre d5 e controla e4.' },
      { san: 'Nf6', note: 'Reforça d5 e desenvolve.' },
      { san: 'Bg5', note: 'Crava o cavalo de f6, aumentando indiretamente a pressão em d5.' }
    ]
  },
  {
    id: 'sicilian-defense',
    name: 'Defesa Siciliana (Aberta)',
    eco: 'B50',
    playerColor: 'b',
    summary: 'A arma mais combativa contra 1.e4: cria luta assimétrica trocando o peão lateral c pelo peão central d.',
    keyIdeas: [
      'Controlar a casa d4 com o peão de c5 desde o 1º lance.',
      'Usar a coluna c semiaberta para contra-ataque na ala da dama.',
      'Desenvolver rápido para punir qualquer ataque precipitado das brancas.'
    ],
    line: [
      { san: 'e4', note: 'As brancas abrem no centro.' },
      { san: 'c5', note: 'Defesa Siciliana: luta assimétrica por d4.' },
      { san: 'Nf3', note: 'Prepara d4.' },
      { san: 'd6', note: 'Controla e5 e abre o bispo de c8.' },
      { san: 'd4', note: 'As brancas abrem o centro (Siciliana Aberta).' },
      { san: 'cxd4', note: 'Troca vantajosa: peão lateral c pelo peão central d.' },
      { san: 'Nxd4', note: 'Recaptura centralizando o cavalo.' },
      { san: 'Nf6', note: 'Ataca e4 imediatamente com desenvolvimento.' },
      { san: 'Nc3', note: 'Defende e4.' },
      { san: 'a6', note: 'Variante Najdorf: controla b5 e prepara expansão com e5 ou b5!' }
    ]
  },
  {
    id: 'french-defense',
    name: 'Defesa Francesa',
    eco: 'C00',
    playerColor: 'b',
    summary: 'Sólida e contra-atacante: prepara d5 seguro e golpeia a cadeia central branca com c5.',
    keyIdeas: [
      'Apoiar d5 com e6 no primeiro lance.',
      'Atacar a base da cadeia branca em d4 com ...c5 e ...Cc6.',
      'Ativar o bispo de c8 após abrir o centro.'
    ],
    line: [
      { san: 'e4', note: 'Abertura de peão do rei.' },
      { san: 'e6', note: 'Defesa Francesa: prepara d5 com apoio.' },
      { san: 'd4', note: 'As brancas ocupam o centro inteiro.' },
      { san: 'd5', note: 'Contesta imediatamente o peão de e4.' },
      { san: 'Nc3', note: 'Variante Clássica defendendo e4.' },
      { san: 'Nf6', note: 'Aumenta a pressão sobre e4.' },
      { san: 'e5', note: 'As brancas ganham espaço fechando o centro.' },
      { san: 'Nfd7', note: 'Recua o cavalo preparando o golpe típico ...c5!' }
    ]
  },
  {
    id: 'caro-kann',
    name: 'Defesa Caro-Kann',
    eco: 'B12',
    playerColor: 'b',
    summary: 'Estruturalmente impecável: prepara d5 mantendo o bispo de c8 livre para sair antes de ...e6.',
    keyIdeas: [
      'Usar c6 para apoiar d5 sem trancar o bispo de casas claras.',
      'Trocar peças rumo a finais superiores com estrutura saudável.',
      'Atacar o centro branco com ...c5 no momento certo.'
    ],
    line: [
      { san: 'e4', note: 'As brancas jogam 1.e4.' },
      { san: 'c6', note: 'Caro-Kann: prepara d5 deixando o bispo de c8 livre.' },
      { san: 'd4', note: 'As brancas tomam o centro.' },
      { san: 'd5', note: 'Pressiona e4 imediatamente.' },
      { san: 'e5', note: 'Variante do Avanço.' },
      { san: 'Bf5', note: 'Desenvolve o bispo de casas claras para fora da cadeia de peões!' },
      { san: 'Nf3', note: 'Desenvolvimento natural.' },
      { san: 'e6', note: 'Solidifica a estrutura sem prender o bispo.' }
    ]
  },
  {
    id: 'kings-indian',
    name: 'Defesa Índia do Rei',
    eco: 'E60',
    playerColor: 'b',
    summary: 'Hipermoderna e dinâmica: permite às brancas ocupar o centro para depois explodi-lo com ...e5 ou ...c5.',
    keyIdeas: [
      'Fianquetar o bispo em g7 controlando toda a grande diagonal.',
      'Rocar rápido e preparar o contragolpe central ...e5.',
      'Lançar ataque de peões na ala do rei (f5-f4) quando o centro fechar.'
    ],
    line: [
      { san: 'd4', note: 'Peão da dama.' },
      { san: 'Nf6', note: 'Controla e4 e mantém flexibilidade.' },
      { san: 'c4', note: 'As brancas expandem na ala da dama.' },
      { san: 'g6', note: 'Prepara o fianqueto do bispo em g7.' },
      { san: 'Nc3', note: 'Prepara e4.' },
      { san: 'Bg7', note: 'O "dragão" da Índia do Rei assume a grande diagonal.' },
      { san: 'e4', note: 'As brancas constroem centro amplo.' },
      { san: 'd6', note: 'Impede e5 e prepara o golpe temático ...e5.' },
      { san: 'Nf3', note: 'Desenvolvimento clássico.' },
      { san: 'O-O', note: 'Rei seguro; as pretas estão prontas para ...e5!' }
    ]
  }
]

export const ENDGAME_DRILLS: readonly EndgameDrill[] = [
  {
    id: 'end-queen-mate',
    title: 'Mate de Dama + Rei vs Rei',
    category: 'Mates Básicos',
    difficulty: 1,
    playerColor: 'w',
    objective: 'win',
    fen: '8/8/4k3/8/8/8/3Q4/4K3 w - - 0 1',
    goalText: 'Empurre o rei adversário para a borda e dê xeque-mate sem afogar.',
    tips: [
      'Use a dama a "distância de salto de cavalo" do rei preto para encurralá-lo rapidamente.',
      'Quando o rei chegar à borda, trave-o na fileira/coluna e aproxime o seu rei.',
      'Atenção ao afogamento (stalemate): deixe sempre ao menos 2 casas até seu rei chegar!'
    ]
  },
  {
    id: 'end-rook-mate',
    title: 'Mate de Torre + Rei vs Rei',
    category: 'Mates Básicos',
    difficulty: 1,
    playerColor: 'w',
    objective: 'win',
    fen: '8/8/4k3/8/8/8/1R6/4K3 w - - 0 1',
    goalText: 'Corte o rei preto com a torre e use a oposição para forçá-lo até a borda.',
    tips: [
      'Use a torre para criar uma "parede" que corta o rei inimigo.',
      'Quando os reis ficarem em oposição (frente a frente com 1 casa entre eles), dê xeque com a torre para empurrá-lo.',
      'Se precisar perder um tempo, mova a torre uma casa ao longo da mesma fileira.'
    ]
  },
  {
    id: 'end-kp-opposition',
    title: 'Oposição e Casas-Chave (Rei + Peão)',
    category: 'Finais de Peões',
    difficulty: 2,
    playerColor: 'w',
    objective: 'win',
    fen: '4k3/8/8/8/4P3/4K3/8/8 w - - 0 1',
    goalText: 'Vença levando seu rei À FRENTE do peão e conquistando a oposição.',
    tips: [
      'Regra de ouro: avance o REI antes do peão! Comece com Rf4 ou Rd4, não e5.',
      'Conquiste as casas-chave (d6, e6, f6) para garantir a promoção.',
      'Se o peão avançar cedo demais, o rei preto consegue segurar o empate por oposição.'
    ]
  },
  {
    id: 'end-lucena',
    title: 'Posição de Lucena (A Ponte)',
    category: 'Finais de Torres',
    difficulty: 3,
    playerColor: 'w',
    objective: 'win',
    fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1',
    goalText: 'O final de torres mais importante do xadrez: construa a "ponte" na 4ª fileira e promova!',
    tips: [
      '1º passo: afaste o rei preto com Tc1-d1+ ou já empurre-o uma coluna.',
      '2º passo: leve sua torre à 4ª fileira (ex: Tc4) antes de tirar seu rei de b8.',
      '3º passo: quando a torre preta der xeques por baixo, bloqueie com sua torre na 4ª fileira ("a ponte")!'
    ]
  },
  {
    id: 'end-philidor',
    title: 'Posição de Philidor (Defesa na 3ª Fileira)',
    category: 'Finais de Torres',
    difficulty: 2,
    playerColor: 'b',
    objective: 'draw',
    fen: '4k3/R7/8/4PK2/8/8/8/r7 b - - 0 1',
    goalText: 'Segure o empate com as pretas mantendo a torre na 6ª fileira e dando xeques por trás após e6.',
    tips: [
      'Mantenha sua torre na 6ª fileira (Ta6!) impedindo o rei branco de avançar.',
      'Assim que as brancas avançarem o peão para e6, leve sua torre para a 1ª fileira (Ta1!).',
      'De lá, dê xeques contínuos por trás — o rei branco não terá abrigo!'
    ]
  },
  {
    id: 'end-two-bishops',
    title: 'Mate dos Dois Bispos',
    category: 'Mates Técnicos',
    difficulty: 3,
    playerColor: 'w',
    objective: 'win',
    fen: '8/8/4k3/8/8/2BB4/8/4K3 w - - 0 1',
    goalText: 'Coordene os dois bispos lado a lado para empurrar o rei preto até um canto e dar mate.',
    tips: [
      'Coloque os dois bispos lado a lado para formar uma barreira diagonal impenetrável.',
      'Aproxime o seu rei para ajudar a reduzir o espaço do rei adversário.',
      'Empurre-o primeiro para a borda e depois para o canto para aplicar o mate.'
    ]
  }
]
