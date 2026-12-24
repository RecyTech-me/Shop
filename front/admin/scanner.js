let cameraStream = null,
  scanSession = 0

function stopScanner() {
  scanSession++
  cameraStream?.getTracks().forEach((t) => t.stop())
  cameraStream = null
  $('saleVideo').srcObject = null
  $('saleVideo').hidden = true
  $('saleCamera').querySelector('span').textContent = 'Scanner'
  $('saleCamera').setAttribute('aria-pressed', 'false')
}

async function startScanner() {
  const status = $('saleStatus'),
    button = $('saleCamera')
  if (cameraStream) {
    stopScanner()
    return
  }
  if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
    status.textContent =
      'Lecture par caméra indisponible sur ce navigateur. Utilisez le champ de saisie ou un lecteur USB.'
    return
  }
  const token = ++scanSession
  try {
    const detector = new BarcodeDetector()
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    })
    if (token !== scanSession) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    cameraStream = stream
    const video = $('saleVideo')
    video.hidden = false
    video.srcObject = stream
    button.querySelector('span').textContent = 'Arrêter'
    button.setAttribute('aria-pressed', 'true')
    await video.play()
    while (token === scanSession) {
      const [result] = await detector.detect(video)
      if (token !== scanSession) break
      if (result?.rawValue) {
        saleScan(result.rawValue)
        return
      }
      await new Promise((r) => setTimeout(r, 350))
    }
  } catch {
    if (token === scanSession) {
      stopScanner()
      status.textContent = 'Caméra inaccessible. Vous pouvez saisir les codes manuellement.'
    }
  }
}
window.addEventListener('pagehide', stopScanner)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopScanner()
})
$('saleCamera').onclick = startScanner
