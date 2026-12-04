export type ChemicalElement = {
  z: number
  symbol: string
  name: string
  mass: number
  group: number
  period: number
  category: string
}

// Compact IUPAC 118-element dataset [Z, Symbol, Name, AtomicMass, Group, Period, Category]
const RAW_ELEMENTS: ReadonlyArray<[number, string, string, number, number, number, string]> = [
  [1,'H','Hidrogênio',1.008,1,1,'Não-metal'],[2,'He','Hélio',4.0026,18,1,'Gás nobre'],
  [3,'Li','Lítio',6.94,1,2,'Metal alcalino'],[4,'Be','Berílio',9.0122,2,2,'Alcalinoterroso'],[5,'B','Boro',10.81,13,2,'Semimetal'],[6,'C','Carbono',12.011,14,2,'Não-metal'],[7,'N','Nitrogênio',14.007,15,2,'Não-metal'],[8,'O','Oxigênio',15.999,16,2,'Não-metal'],[9,'F','Flúor',18.998,17,2,'Halogênio'],[10,'Ne','Neônio',20.18,18,2,'Gás nobre'],
  [11,'Na','Sódio',22.99,1,3,'Metal alcalino'],[12,'Mg','Magnésio',24.305,2,3,'Alcalinoterroso'],[13,'Al','Alumínio',26.982,13,3,'Outro metal'],[14,'Si','Silício',28.085,14,3,'Semimetal'],[15,'P','Fósforo',30.974,15,3,'Não-metal'],[16,'S','Enxofre',32.06,16,3,'Não-metal'],[17,'Cl','Cloro',35.45,17,3,'Halogênio'],[18,'Ar','Argônio',39.948,18,3,'Gás nobre'],
  [19,'K','Potássio',39.098,1,4,'Metal alcalino'],[20,'Ca','Cálcio',40.078,2,4,'Alcalinoterroso'],[21,'Sc','Escândio',44.956,3,4,'Metal de transição'],[22,'Ti','Titânio',47.867,4,4,'Metal de transição'],[23,'V','Vanádio',50.942,5,4,'Metal de transição'],[24,'Cr','Cromo',51.996,6,4,'Metal de transição'],[25,'Mn','Manganês',54.938,7,4,'Metal de transição'],[26,'Fe','Ferro',55.845,8,4,'Metal de transição'],[27,'Co','Cobalto',58.933,9,4,'Metal de transição'],[28,'Ni','Níquel',58.693,10,4,'Metal de transição'],[29,'Cu','Cobre',63.546,11,4,'Metal de transição'],[30,'Zn','Zinco',65.38,12,4,'Metal de transição'],[31,'Ga','Gálio',69.723,13,4,'Outro metal'],[32,'Ge','Germânio',72.63,14,4,'Semimetal'],[33,'As','Arsênio',74.922,15,4,'Semimetal'],[34,'Se','Selênio',78.971,16,4,'Não-metal'],[35,'Br','Bromo',79.904,17,4,'Halogênio'],[36,'Kr','Criptônio',83.798,18,4,'Gás nobre'],
  [37,'Rb','Rubídio',85.468,1,5,'Metal alcalino'],[38,'Sr','Estrôncio',87.62,2,5,'Alcalinoterroso'],[39,'Y','Ítrio',88.906,3,5,'Metal de transição'],[40,'Zr','Zircônio',91.224,4,5,'Metal de transição'],[41,'Nb','Nióbio',92.906,5,5,'Metal de transição'],[42,'Mo','Molibdênio',95.95,6,5,'Metal de transição'],[43,'Tc','Tecnécio',98,7,5,'Metal de transição'],[44,'Ru','Rutênio',101.07,8,5,'Metal de transição'],[45,'Rh','Ródio',102.91,9,5,'Metal de transição'],[46,'Pd','Paládio',106.42,10,5,'Metal de transição'],[47,'Ag','Prata',107.87,11,5,'Metal de transição'],[48,'Cd','Cádmio',112.41,12,5,'Metal de transição'],[49,'In','Índio',114.82,13,5,'Outro metal'],[50,'Sn','Estanho',118.71,14,5,'Outro metal'],[51,'Sb','Antimônio',121.76,15,5,'Semimetal'],[52,'Te','Telúrio',127.6,16,5,'Semimetal'],[53,'I','Iodo',126.9,17,5,'Halogênio'],[54,'Xe','Xenônio',131.29,18,5,'Gás nobre'],
  [55,'Cs','Césio',132.91,1,6,'Metal alcalino'],[56,'Ba','Bário',137.33,2,6,'Alcalinoterroso'],[57,'La','Lantânio',138.91,3,9,'Lantanídeo'],[58,'Ce','Cério',140.12,4,9,'Lantanídeo'],[59,'Pr','Praseodímio',140.91,5,9,'Lantanídeo'],[60,'Nd','Neodímio',144.24,6,9,'Lantanídeo'],[61,'Pm','Promécio',145,7,9,'Lantanídeo'],[62,'Sm','Samário',150.36,8,9,'Lantanídeo'],[63,'Eu','Európio',151.96,9,9,'Lantanídeo'],[64,'Gd','Gadolínio',157.25,10,9,'Lantanídeo'],[65,'Tb','Térbio',158.93,11,9,'Lantanídeo'],[66,'Dy','Disprósio',162.5,12,9,'Lantanídeo'],[67,'Ho','Hólmio',164.93,13,9,'Lantanídeo'],[68,'Er','Érbio',167.26,14,9,'Lantanídeo'],[69,'Tm','Túlio',168.93,15,9,'Lantanídeo'],[70,'Yb','Itérbio',173.05,16,9,'Lantanídeo'],[71,'Lu','Lutécio',174.97,17,9,'Lantanídeo'],[72,'Hf','Háfnio',178.49,4,6,'Metal de transição'],[73,'Ta','Tântalo',180.95,5,6,'Metal de transição'],[74,'W','Tungstênio',183.84,6,6,'Metal de transição'],[75,'Re','Rênio',186.21,7,6,'Metal de transição'],[76,'Os','Ósmio',190.23,8,6,'Metal de transição'],[77,'Ir','Irídio',192.22,9,6,'Metal de transição'],[78,'Pt','Platina',195.08,10,6,'Metal de transição'],[79,'Au','Ouro',196.97,11,6,'Metal de transição'],[80,'Hg','Mercúrio',200.59,12,6,'Metal de transição'],[81,'Tl','Tálio',204.38,13,6,'Outro metal'],[82,'Pb','Chumbo',207.2,14,6,'Outro metal'],[83,'Bi','Bismuto',208.98,15,6,'Outro metal'],[84,'Po','Polônio',209,16,6,'Outro metal'],[85,'At','Astato',210,17,6,'Halogênio'],[86,'Rn','Radônio',222,18,6,'Gás nobre'],
  [87,'Fr','Frâncio',223,1,7,'Metal alcalino'],[88,'Ra','Rádio',226,2,7,'Alcalinoterroso'],[89,'Ac','Actínio',227,3,10,'Actinídeo'],[90,'Th','Tório',232.04,4,10,'Actinídeo'],[91,'Pa','Protactínio',231.04,5,10,'Actinídeo'],[92,'U','Urânio',238.03,6,10,'Actinídeo'],[93,'Np','Netúnio',237,7,10,'Actinídeo'],[94,'Pu','Plutônio',244,8,10,'Actinídeo'],[95,'Am','Amerício',243,9,10,'Actinídeo'],[96,'Cm','Cúrio',247,10,10,'Actinídeo'],[97,'Bk','Berquélio',247,11,10,'Actinídeo'],[98,'Cf','Califórnio',251,12,10,'Actinídeo'],[99,'Es','Einstênio',252,13,10,'Actinídeo'],[100,'Fm','Férmio',257,14,10,'Actinídeo'],[101,'Md','Mendelévio',258,15,10,'Actinídeo'],[102,'No','Nobélio',259,16,10,'Actinídeo'],[103,'Lr','Laurêncio',266,17,10,'Actinídeo'],[104,'Rf','Rutherfórdio',267,4,7,'Metal de transição'],[105,'Db','Dúbnio',268,5,7,'Metal de transição'],[106,'Sg','Seabórgio',269,6,7,'Metal de transição'],[107,'Bh','Bóhrio',270,7,7,'Metal de transição'],[108,'Hs','Hássio',277,8,7,'Metal de transição'],[109,'Mt','Meitnério',278,9,7,'Metal de transição'],[110,'Ds','Darmstádtio',281,10,7,'Metal de transição'],[111,'Rg','Roentgênio',282,11,7,'Metal de transição'],[112,'Cn','Copernício',285,12,7,'Metal de transição'],[113,'Nh','Nihônio',286,13,7,'Outro metal'],[114,'Fl','Fleróvio',289,14,7,'Outro metal'],[115,'Mc','Moscóvio',290,15,7,'Outro metal'],[116,'Lv','Livermório',293,16,7,'Outro metal'],[117,'Ts','Tenessino',294,17,7,'Halogênio'],[118,'Og','Oganessônio',294,18,7,'Gás nobre']
]

export const ELEMENTS_118: readonly ChemicalElement[] = RAW_ELEMENTS.map(
  ([z, symbol, name, mass, group, period, category]) => ({ z, symbol, name, mass, group, period, category })
)

const ELEMENT_BY_SYMBOL = new Map(ELEMENTS_118.map((el) => [el.symbol, el]))

export function calculateMolarMass(formula: string): {
  formula: string
  totalMass: number
  composition: Array<{ symbol: string; name: string; count: number; subtotal: number; percent: number }>
} {
  const clean = formula.replace(/\s+/g, '')
  if (!clean) throw new Error('Informe uma fórmula química (ex.: H2O, Ca(OH)2, C6H12O6).')

  const stack: Array<Record<string, number>> = [{}]
  let i = 0
  while (i < clean.length) {
    const ch = clean[i]
    if (ch === '(' || ch === '[') {
      stack.push({})
      i++
    } else if (ch === ')' || ch === ']') {
      if (stack.length < 2) throw new Error('Parênteses desbalanceados na fórmula.')
      i++
      let numStr = ''
      while (i < clean.length && /\d/.test(clean[i])) numStr += clean[i++]
      const mult = numStr ? Number(numStr) : 1
      const group = stack.pop()!
      const top = stack[stack.length - 1]
      for (const [sym, cnt] of Object.entries(group)) {
        top[sym] = (top[sym] || 0) + cnt * mult
      }
    } else if (/[A-Z]/.test(ch)) {
      let sym = clean[i++]
      while (i < clean.length && /[a-z]/.test(clean[i])) sym += clean[i++]
      if (!ELEMENT_BY_SYMBOL.has(sym)) throw new Error(`Elemento desconhecido: "${sym}"`)
      let numStr = ''
      while (i < clean.length && /\d/.test(clean[i])) numStr += clean[i++]
      const count = numStr ? Number(numStr) : 1
      const top = stack[stack.length - 1]
      top[sym] = (top[sym] || 0) + count
    } else {
      throw new Error(`Caractere inválido na fórmula: "${ch}"`)
    }
  }
  if (stack.length !== 1) throw new Error('Parênteses não fechados na fórmula.')

  const counts = stack[0]
  let totalMass = 0
  const items = Object.entries(counts).map(([symbol, count]) => {
    const el = ELEMENT_BY_SYMBOL.get(symbol)!
    const subtotal = el.mass * count
    totalMass += subtotal
    return { symbol, name: el.name, count, subtotal, percent: 0 }
  })
  for (const item of items) {
    item.percent = totalMass > 0 ? (item.subtotal / totalMass) * 100 : 0
  }
  return { formula: clean, totalMass, composition: items }
}
