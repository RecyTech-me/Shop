const imageAssets = {
  epson585w: 'assets/epson585w.webp',
  hp240c: 'assets/hp240c.webp',
  keyboard: 'assets/keyboard.webp',
  keyboard2: 'assets/keyboard2.webp',
  mouse: 'assets/mouse.webp',
  noel: 'assets/noel.webp',
  optiplex7050: 'assets/optiplex7050.webp',
  optiplex7060: 'assets/optiplex7060.webp',
  p2016: 'assets/p2016.webp',
  p2412h: 'assets/p2412h.webp',
  p2417h: 'assets/p2417h.webp',
  'product-example': 'assets/product-example.webp',
}
const packPhoto = () =>
  '<div class="packshot" data-photo="noel"><span class="pack-badge">OFFRE DE NOËL</span><img src="' +
  imageAssets.noel +
  '" alt="Ordinateur, écran, clavier et souris"></div>'
// Framing boxes measured on the original demo assets. Keep the source pixels intact.
const frames = {
  epson585w: [23, 35, 200, 174],
  hp240c: [28, 30, 189, 151],
  keyboard: [42, 47, 166, 81],
  keyboard2: [13, 33, 219, 144],
  mouse: [35, 50, 178, 118],
  optiplex7050: [60, 9, 127, 205],
  optiplex7060: [14, 8, 220, 206],
  p2016: [12, 9, 223, 205],
  p2412h: [13, 18, 221, 162],
  p2417h: [11, 9, 222, 197],
  'product-example': [28, 95, 745, 412],
}
const originalPhotos = {
  hp240c: 'https://shop.recytech.me/static/uploads/products/1793379009368-ecb3cd8b3d2e8ceb-display.webp',
  optiplex7050: 'https://shop.recytech.me/static/uploads/products/1777726303914-9f3259565c566c3c.png',
  optiplex7060: 'https://shop.recytech.me/static/uploads/products/1777666634406-8802656463c5da5c.png',
  mouse: 'https://shop.recytech.me/static/uploads/products/1777725480247-e478553eda029a07.png',
  keyboard: 'https://shop.recytech.me/static/uploads/products/1777724968213-46ecaa448f551d6b.png',
  keyboard2: 'https://shop.recytech.me/static/uploads/products/1777725218367-bafba4501ac327fb.png',
  'product-example':
    'https://shop.recytech.me/static/uploads/products/1777724935866-c65eae7ae8ddc523.png',
  epson585w: 'https://shop.recytech.me/static/uploads/products/1775931416878-9a702a5269248140.png',
  p2417h: 'https://shop.recytech.me/static/uploads/products/1775929835480-c7025f07ee9caeb5.png',
  p2412h: 'https://shop.recytech.me/static/uploads/products/1775929972977-e83a0e4e899b9f91.png',
  p2016: 'https://shop.recytech.me/static/uploads/products/1775928939917-b5e108935ed34fb4.png',
}
// Share in-flight downloads, but each view owns its image node.
const pendingPhotos = new Map()

function loadOriginal(key, priority) {
  if (!pendingPhotos.has(key)) {
    const request = fetchOriginal(key, priority).finally(() => pendingPhotos.delete(key))
    pendingPhotos.set(key, request)
  }
  return pendingPhotos.get(key).then((image) => image.cloneNode())
}

function fetchOriginal(key, priority) {
  if (key === 'optiplex7060')
    return decodePhoto(
      key,
      priority,
      'https://shop.recytech.me/static/uploads/products/1777666634411-9cf434c190572ca2.png',
    ).catch(() => decodePhoto(key, priority, originalPhotos[key]))
  return decodePhoto(key, priority, originalPhotos[key])
}

function decodePhoto(key, priority, url) {
  const image = new Image()
  image.decoding = 'async'
  image.referrerPolicy = 'no-referrer'
  image.fetchPriority = priority
  image.src = url
  return image.decode().then(() => {
    const [, , width, height] = frames[key]
    if (image.naturalWidth * image.naturalHeight <= width * height) throw Error('Keep embedded photo')
    image.style.setProperty('--native-w', image.naturalWidth + 'px')
    image.style.setProperty('--native-h', image.naturalHeight + 'px')
    return image
  })
}

function improvePhoto(frame, priority) {
  if (!frame.isConnected || frame.dataset.loading || !Image.prototype.decode) return
  frame.dataset.loading = 'true'
  const key = frame.dataset.photo
  if (key === 'noel') {
    const keys = ['p2417h', 'optiplex7060', 'keyboard', 'mouse']
    Promise.all(keys.map((k) => loadOriginal(k, priority)))
      .then((images) => {
        if (!frame.isConnected) return
        const group = document.createElement('span')
        group.className = 'bundle-images'
        group.setAttribute('role', 'img')
        group.setAttribute('aria-label', 'Ordinateur, écran, clavier et souris')
        images.forEach((img, i) => {
          img.alt = ''
          img.className = ['screen', 'tower', 'keyboard', 'mouse'][i]
          group.append(img)
        })
        frame.querySelector('img').replaceWith(group)
      })
      .catch(() => {
        delete frame.dataset.loading
      })
    return
  }
  loadOriginal(key, priority)
    .then((img) => {
      if (!frame.isConnected) return
      img.alt = frame.getAttribute('aria-label') || ''
      img.className = 'original'
      frame.replaceWith(img)
    })
    .catch(() => {
      delete frame.dataset.loading
    })
}
const photoObserver =
  typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(
        (entries) => {
          for (const entry of entries)
            if (entry.isIntersecting) {
              photoObserver.unobserve(entry.target)
              improvePhoto(entry.target, 'low')
            }
        },
        { rootMargin: '200px' },
      )
    : null

function refreshPhotos(root, detail = false) {
  for (const frame of root.querySelectorAll('[data-photo]')) {
    if (!detail && photoObserver) photoObserver.observe(frame)
    else improvePhoto(frame, detail ? 'high' : 'low')
  }
}

function photo(p, detail = false) {
  const cover = typeof getModel === 'function' && getModel(p).cover
  if (cover) {
    if (!detail && typeof isPack === 'function' && isPack(p))
      return (
        '<img class="pack-backdrop" src="' +
        escapeHTML(cover) +
        '" alt="" aria-hidden="true"><img class="pack-front" src="' +
        escapeHTML(cover) +
        '" alt="' +
        escapeHTML(p[0]) +
        '">'
      )
    return '<img src="' + escapeHTML(cover) + '" alt="' + escapeHTML(p[0]) + '">'
  }
  if (p[8]) return packPhoto()
  if (!Object.hasOwn(frames, p[6]) || !Object.hasOwn(imageAssets, p[6]))
    return '<img src="/assets/logo-footer.svg" alt="Photo à venir">'
  const [w, h] = p[7] ? [246, 214] : [800, 600]
  const label = detail ? 'role="img" aria-label="' + escapeHTML(p[0]) + '"' : 'aria-hidden="true"'
  const [, , fw, fh] = frames[p[6]]
  return (
    '<svg class="framed" data-photo="' +
    escapeHTML(p[6]) +
    '" style="--native-w:' +
    fw +
    'px;--native-h:' +
    fh +
    'px" ' +
    label +
    ' viewBox="' +
    frames[p[6]].join(' ') +
    '" preserveAspectRatio="xMidYMid meet"><image width="' +
    w +
    '" height="' +
    h +
    '" class="' +
    (p[7] ? 'audit-photo' : '') +
    '" href="' +
    imageAssets[p[6]] +
    '"/></svg>'
  )
}
