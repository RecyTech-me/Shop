let photoEpoch = 0,
  photoBusy = false,
  dragIndex = null
function releasePhoto(img) {
  if (!img || img === 'original') return
  for (const url of new Set([img.source, img.display, img.thumbnail])) URL.revokeObjectURL(url)
}
function releasePhotoDraft() {
  photoEpoch++
  for (const img of imageDraft)
    if (![...catalog.values()].some((item) => item.images.includes(img))) releasePhoto(img)
  imageDraft = []
  dragIndex = null
  setPhotoBusy(false)
  if ($('photoView').open) $('photoView').close()
}
function setPhotoBusy(busy, message = '') {
  photoBusy = busy
  $('saveProduct').disabled = $('uploadPhotos').disabled = busy
  $('photoPanel').setAttribute('aria-busy', String(busy))
  $('photoStatus').textContent = message
}
function framedWebP(image, limit) {
  const w = image.naturalWidth,
    h = image.naturalHeight
  const canvas = document.createElement('canvas')
  const side = Math.min(limit, Math.ceil(Math.max(w, h) / 0.9))
  canvas.width = canvas.height = side
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, side, side)
  const scale = Math.min(1, (side * 0.9) / Math.max(w, h))
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, (side - w * scale) / 2, (side - h * scale) / 2, w * scale, h * scale)
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        canvas.width = canvas.height = 1
        if (blob?.type === 'image/webp') resolve(blob)
        else reject(Error('WebP indisponible'))
      },
      'image/webp',
      0.9,
    ),
  )
}
async function preparePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('Format non pris en charge')
  if (file.size > 16 * 1024 * 1024) throw Error('16 Mo maximum par image')
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const marker = String.fromCharCode(...header)
  const valid = {
    'image/jpeg': marker.startsWith('\xff\xd8\xff'),
    'image/png': marker.startsWith('\x89PNG\r\n\x1a\n'),
    'image/webp': marker.startsWith('RIFF') && marker.slice(8) === 'WEBP',
  }
  if (!valid[file.type]) throw Error('Format incorrect')
  const source = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = source
    await image.decode()
    if (image.naturalWidth * image.naturalHeight > 40000000) throw Error('40 mégapixels maximum')
    const display = await framedWebP(image, 1600)
    const thumbnail =
      Math.max(image.naturalHeight, image.naturalWidth) <= 432 ? display : await framedWebP(image, 480)
    const fullURL = URL.createObjectURL(display)
    return {
      file,
      source,
      display: fullURL,
      thumbnail: thumbnail === display ? fullURL : URL.createObjectURL(thumbnail),
    }
  } catch (err) {
    URL.revokeObjectURL(source)
    throw err
  }
}
async function importPhotos(files) {
  if (!files.length || photoBusy) return
  const epoch = photoEpoch,
    failed = []
  $('photoError').textContent = ''
  for (const [i, file] of files.entries()) {
    if (epoch !== photoEpoch) return
    setPhotoBusy(true, 'Traitement de la photo ' + (i + 1) + ' sur ' + files.length + '…')
    try {
      const img = await preparePhoto(file)
      if (epoch !== photoEpoch) {
        releasePhoto(img)
        return
      }
      imageDraft.push(img)
      dirty = true
    } catch (e) {
      if (epoch !== photoEpoch) return
      failed.push(file.name + ' (' + (e instanceof Error ? e.message : 'image illisible') + ')')
    }
  }
  showPhotos()
  setPhotoBusy(false)
  if (failed.length)
    $('photoError').textContent =
      'Import impossible · ' + failed.join(', ') + '. Utilisez des images JPEG, PNG ou WebP lisibles.'
}
$('uploadPhotos').onchange = (e) => {
  const files = Array.from(e.target.files)
  e.target.value = ''
  return importPhotos(files)
}
function movePhoto(from, to) {
  if (from === to || from < 0 || to < 0 || to >= imageDraft.length) return
  imageDraft.splice(to, 0, imageDraft.splice(from, 1)[0])
  dirty = true
  showPhotos()
  const moved = $('itemPhotos').children[to]
  moved.querySelector('.photo-preview').focus({ preventScroll: true })
  $('photoStatus').textContent =
    to === 0 ? 'Photo principale mise à jour.' : 'Photo déplacée en position ' + (to + 1) + '.'
}
function previewPhoto(img) {
  const box = $('largePhoto')
  if (img === 'original') {
    box.innerHTML = productPicture(edited, img)
    refreshPhotos(box, true)
  } else {
    const picture = new Image()
    picture.src = img.display
    picture.alt = img.file.name
    box.replaceChildren(picture)
    $('downloadOriginal').href = img.source
    $('downloadOriginal').download = img.file.name
  }
  $('downloadOriginal').hidden = img === 'original'
  $('photoView').showModal()
}
$('closePhoto').onclick = () => $('photoView').close()
$('photoView').onclose = () => {
  $('largePhoto').replaceChildren()
  $('downloadOriginal').removeAttribute('href')
}
function clearPhotoDrag() {
  dragIndex = null
  $('photoDrop').classList.remove('file-over')
  for (const row of $('itemPhotos').children) row.classList.remove('moving', 'drop-before', 'drop-after')
}
function showPhotos() {
  const panel = $('itemPhotos')
  panel.replaceChildren()
  $('photoCount').textContent = imageDraft.length || ''
  imageDraft.forEach((img, i) => {
    const row = makeText('div', '', 'photo-row')
    row.draggable = true
    const preview = actionButton('', () => previewPhoto(img))
    preview.className = 'photo-preview basket-image'
    preview.setAttribute('aria-label', 'Agrandir la photo ' + (i + 1))
    preview.innerHTML = productPicture(edited, img)
    for (const pic of preview.querySelectorAll('img')) pic.draggable = false
    const controls = makeText('div', '', 'photo-controls')
    const title =
      i === 0 ? makeText('strong', 'Principale') : actionButton('En premier', () => movePhoto(i, 0))
    title.className = 'primary-photo'
    const actions = makeText('div', '', 'photo-buttons')
    for (const [delta, label] of [
      [-1, 'Monter'],
      [1, 'Descendre'],
    ]) {
      const b = actionButton('', () => movePhoto(i, i + delta))
      b.innerHTML = '<svg aria-hidden="true"><use href="#chev"/></svg>'
      b.disabled = i + delta < 0 || i + delta >= imageDraft.length
      b.title = label
      b.setAttribute('aria-label', label + ' la photo ' + (i + 1))
      actions.append(b)
    }
    const remove = actionButton('Retirer', () => {
      imageDraft.splice(i, 1)
      if (![...catalog.values()].some((item) => item.images.includes(img))) releasePhoto(img)
      dirty = true
      showPhotos()
      $('photoStatus').textContent = 'Photo retirée.'
    })
    remove.setAttribute('aria-label', 'Retirer la photo ' + (i + 1))
    actions.append(remove)
    controls.append(title, actions)
    row.append(preview, controls)
    row.ondragstart = (e) => {
      dragIndex = i
      e.dataTransfer.setData('text/plain', String(i))
      e.dataTransfer.effectAllowed = 'move'
      row.classList.add('moving')
    }
    row.ondragover = (e) => {
      if (dragIndex === null || dragIndex === i) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      row.classList.add(dragIndex < i ? 'drop-after' : 'drop-before')
    }
    row.ondragleave = (e) => {
      if (!row.contains(e.relatedTarget)) row.classList.remove('drop-before', 'drop-after')
    }
    row.ondrop = (e) => {
      if (dragIndex === null) return
      e.preventDefault()
      const from = dragIndex
      clearPhotoDrag()
      movePhoto(from, i)
    }
    row.ondragend = clearPhotoDrag
    panel.append(row)
  })
  refreshPhotos(panel, true)
}
const dropZone = $('photoDrop')
dropZone.ondragover = (e) => {
  e.preventDefault()
  if (dragIndex !== null || photoBusy) return
  e.dataTransfer.dropEffect = 'copy'
  dropZone.classList.add('file-over')
}
dropZone.ondragleave = (e) => {
  if (!dropZone.contains(e.relatedTarget)) dropZone.classList.remove('file-over')
}
dropZone.ondrop = (e) => {
  e.preventDefault()
  dropZone.classList.remove('file-over')
  if (dragIndex === null) importPhotos(Array.from(e.dataTransfer.files))
}
for (const type of ['drop', 'dragover'])
  document.addEventListener(type, (e) => {
    if (
      !$('productEditor').hidden &&
      !$('productAdmin').hidden &&
      e.dataTransfer?.types.includes('Files')
    )
      e.preventDefault()
  })
