// The server renders both links only for an authenticated administrator.
function enhanceAdminNav() {
  const links = document.querySelector('.tools')
  const dashboard = links?.querySelector('a[href="/admin"]')
  const documents = links?.querySelector('a[href="/association-documents/committee"]')
  const token = document.querySelector('meta[name="csrf-token"]')?.content
  if (!dashboard || !documents || !token) return

  const nav = document.createElement('nav')
  nav.className = 'staff'
  nav.setAttribute('aria-label', 'Administration')
  nav.innerHTML = `
    <div class="shell staff-row">
      <span class="staff-label"><span></span>Administration</span>
      <button class="staff-toggle" aria-controls="staff-links" aria-expanded="false">Menu <svg aria-hidden="true"><use href="#chev"/></svg></button>
      <div id="staff-links">
        <a href="/admin"><svg aria-hidden="true"><use href="#grid"/></svg>Tableau de bord</a>
        <a href="/admin/orders"><svg aria-hidden="true"><use href="#bag"/></svg>Commandes</a>
        <a href="/admin/analytics"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 20V10h3v10zm7 0V4h3v16zm7 0V8h3v12z"/></svg>Statistiques</a>
        <a href="/association-documents/committee" aria-label="Documents de l’association"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 6a2 2 0 0 1 2-2h6l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20"/></svg>Documents</a>
        <a href="/admin/settings"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 7h4m6 0h8M3 17h8m6 0h4"/><circle cx="10" cy="7" r="3"/><circle cx="14" cy="17" r="3"/></svg>Paramètres</a>
        <a class="staff-mobile-account" href="/admin/account"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/></svg>Mon compte</a>
        <div class="staff-more">
          <button class="staff-plus" aria-expanded="false" aria-controls="staff-extra">Plus <svg aria-hidden="true"><use href="#chev"/></svg></button>
          <div id="staff-extra" class="staff-extra">
            <a href="/admin/products/new">Ajouter un produit</a>
            <a href="/admin/orders/new">Créer une commande</a>
            <a href="/admin/categories">Catégories</a>
            <a href="/admin/promo-codes">Codes promo</a>
            <a href="/admin#reviews">Avis</a>
            <a href="/" aria-current="page">Voir la boutique</a>
            <a href="/admin/account">Mon compte</a>
          </div>
        </div>
        <form action="/admin/logout" method="post">
          <input type="hidden" name="_csrf">
          <button type="submit"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5"/></svg>Déconnexion</button>
        </form>
      </div>
    </div>`
  nav.querySelector('input').value = token
  const toggle = nav.querySelector('.staff-toggle')
  const more = nav.querySelector('.staff-more')
  const plus = nav.querySelector('.staff-plus')
  const closeMore = () => plus.setAttribute('aria-expanded', 'false')
  plus.onclick = () =>
    plus.setAttribute('aria-expanded', String(plus.getAttribute('aria-expanded') !== 'true'))
  const mobile = matchMedia('(max-width: 1210px)')
  function collapse() {
    toggle.setAttribute('aria-expanded', 'false')
    closeMore()
  }
  collapse()
  mobile.addEventListener('change', collapse)
  toggle.onclick = () =>
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'))
  nav.onkeydown = (e) => {
    if (e.key !== 'Escape') return
    if (mobile.matches) {
      collapse()
      toggle.focus()
    } else if (plus.getAttribute('aria-expanded') === 'true') {
      closeMore()
      plus.focus()
    }
  }
  function dismiss(event) {
    if (!nav.contains(event.target)) collapse()
    else if (!mobile.matches && !more.contains(event.target)) closeMore()
  }
  document.addEventListener('click', dismiss)
  document.addEventListener('focusin', dismiss)
  document.querySelector('header').before(nav)
  dashboard.remove()
  documents.remove()
  if (!links.childElementCount) links.remove()
}
enhanceAdminNav()
