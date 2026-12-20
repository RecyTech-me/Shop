// Local sample data only. Both builds start from the same catalogue snapshot.
const categories = [
  ['Tous les produits', 'grid'],
  ['Ordinateurs portables', 'laptop'],
  ['Ordinateurs fixes', 'tower'],
  ['Écrans', 'screen'],
  ['Périphériques', 'mouse'],
  ['Vidéoprojecteurs', 'projector'],
  ['Packs', 'grid'],
]
const products = [
  ['Pack de Noël', 'Pack complet', 6, 80, 2, false, 'noel', false, true],
  ['Dell Latitude E5550', 'Ordinateur portable', 1, 20, 7, true, 'product-example', false],
  ['Dell OptiPlex 7060', 'Ordinateur fixe', 2, 50, 13, true, 'optiplex7060', true],
  ['Dell P2417H', 'Écran', 3, 45, 2, true, 'p2417h', true],
  ['Clavier Dell KB522', 'Périphérique', 4, 10, 17, true, 'keyboard', true],
  ['Dell OptiPlex 7050', 'Ordinateur fixe', 2, 40, 6, true, 'optiplex7050', true],
  ['HP EliteDisplay E240c', 'Écran', 3, 35, 1, true, 'hp240c', true],
  ['Dell P2016', 'Écran', 3, 35, 1, true, 'p2016', true],
  ['Souris classique', 'Périphérique', 4, 7.5, 22, false, 'mouse', true],
  ['Dell P2412H', 'Écran', 3, 25, 1, true, 'p2412h', true],
  ['Epson 585W', 'Vidéoprojecteur', 5, 115, 2, true, 'epson585w', true],
  ['Clavier Dell Y-U0003-DEL', 'Périphérique', 4, 10, 1, false, 'keyboard2', true],
]

const productModels = {
  optiplex7060: {
    description: 'Un ordinateur fixe compact pour la bureautique, les études et le quotidien.',
    variants: [
      { id: '8', name: '8 Go de RAM', price: 50, stock: 8 },
      { id: '16', name: '16 Go de RAM', price: 65, stock: 5 },
    ],
    specs: [
      ['Format', 'Ordinateur fixe'],
      ['Mémoire vive', ''],
      ['Câble d’alimentation', 'Inclus'],
    ],
    accessory: true,
  },
  noel: {
    description: 'Un poste complet avec ordinateur, écran, clavier et souris.',
    specs: [
      ['Contenu', 'Ordinateur, écran, clavier et souris'],
      ['Câble d’alimentation', 'Inclus'],
    ],
  },
  p2417h: {
    description: 'Écran Dell pour le travail et le quotidien.',
    specs: [
      ['Type', 'Écran'],
      ['Câble d’alimentation', 'Inclus'],
    ],
    accessory: true,
  },
}
// The demo bundle draws on the same component counts as individual products.
const bundleParts = [
  ['optiplex7060', '8'],
  ['p2417h', 'base'],
  ['keyboard', 'base'],
  ['mouse', 'base'],
]
const demoWeights = {
  optiplex7060: 5300,
  optiplex7050: 5200,
  'product-example': 2300,
  p2417h: 5550,
  p2412h: 5700,
  p2016: 4300,
  hp240c: 6100,
  epson585w: 5500,
  keyboard: 650,
  keyboard2: 620,
  mouse: 100,
}
const campaigns = [
  {
    code: 'RECY10',
    kind: 'percent',
    amount: 1000,
    enabled: true,
    scope: 'all',
    include: [],
    exclude: [],
    minimum: 0,
    uses: 0,
  },
  {
    code: 'ECRAN5',
    kind: 'fixed',
    amount: 500,
    enabled: true,
    scope: 'categories',
    include: ['3'],
    exclude: ['p2016'],
    minimum: 0,
    uses: 0,
    limit: 20,
  },
]

// The local database uses this catalogue only when creating a fresh sandbox.
if (typeof module !== 'undefined') {
  module.exports = { categories, products, productModels, bundleParts, demoWeights, campaigns }
} else {
  productModels.optiplex7060.extraPhotos = [originalPhotos.optiplex7060]
}
