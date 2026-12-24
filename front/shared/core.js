const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escapeHTML = (value) => String(value).replace(/[&<>"']/g, (ch) => entities[ch])
const $ = (id) => document.getElementById(id)
const format = (price) => price.toFixed(2) + ' CHF'
const normalizeText = (value) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr').trim()
const svg = (id) => '<svg aria-hidden="true"><use href="#' + escapeHTML(id) + '"/></svg>'
let visiblePage = null

function transitionTo(page) {
  if (visiblePage === page) return
  if (visiblePage) {
    visiblePage.classList.toggle('page-enter', false)
    page.classList.toggle('page-enter', true)
  }
  visiblePage = page
}
let savedTimer

function notifySaved(message) {
  clearTimeout(savedTimer)
  $('savedNotice').textContent = message
  savedTimer = setTimeout(() => ($('savedNotice').textContent = ''), 2400)
}
window.addEventListener('hashchange', () => {
  $('savedNotice').textContent = ''
})
if (window.ResizeObserver) {
  for (const rail of document.querySelectorAll(
    '#categoryNav,#stockOptions,#stockSummary,#orderFilters,#stockFilters,#catalogFilters',
  )) {
    function edges() {
      const end = rail.scrollWidth - rail.clientWidth
      rail.classList.toggle('rail-more', end > 2)
      rail.style.setProperty('--left-edge', rail.scrollLeft > 2 ? '32px' : '0px')
      rail.style.setProperty('--right-edge', rail.scrollLeft < end - 2 ? '32px' : '0px')
    }
    rail.addEventListener('scroll', edges, { passive: true })
    new ResizeObserver(edges).observe(rail)
    new MutationObserver(edges).observe(rail, { childList: true, subtree: true })
  }
}
document.querySelector('.jump').onclick = (e) => {
  e.preventDefault()
  const main = document.querySelector('main:not([hidden])')
  if (main) {
    main.tabIndex = -1
    main.focus()
  }
}

function setPageTitle() {
  const main = document.querySelector('main:not([hidden])')
  const title = main && [...main.querySelectorAll('h1')].find((h) => !h.closest('[hidden]'))
  document.title = (title?.textContent.trim() || 'Boutique') + ' · RecyTech'
}
