let rentalOffers = new Map(),
  rentCart = { lines: [] },
  rentSeq = 0
try {
  const saved = JSON.parse(sessionStorage.getItem('rental-basket'))
  if (saved?.lines) rentCart = saved
} catch {}
const rentDays = (days) => days + (days === 1 ? ' jour' : ' jours')
const rentMoney = (n) => format(n / 100)
function rentETA(slug) {
  const d = rentalOffers.get(slug)?.eta
  if (!d || d === 'pending') return 'En location · retour à confirmer'
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(Date.now())
  const n = (Date.parse(d) - Date.parse(now)) / 86400000
  return (
    'En location · retour estimé ' +
    (n > 0 ? 'dans ' + n + ' j' : 'prochainement') +
    ' · ' +
    d.slice(5).split('-').reverse().join('.')
  )
}
function rentalDetail(p) {
  const box = $('rentDetail'),
    slug = p[6],
    offer = rentalOffers.get(slug)
  box.hidden = !offer
  if (!offer) return
  box.innerHTML =
    (!p[4] && offer.eta
      ? `<form class="panel"><strong>${escapeHTML(rentETA(slug))}</strong><p>Recevez un e-mail dès que ce modèle revient en vente.</p><div class="row"><label class="fill">E-mail<input required type="email" name="email" autocomplete="email"></label><button>Me prévenir</button></div><p role="status"></p></form>`
      : '') +
    `<a href="#location/${escapeHTML(slug)}" class="pill">Louer ce modèle · ${rentMoney(offer.dayRate)} / jour ${svg('arrow')}</a>`
  box.onsubmit = async (ev) => {
    ev.preventDefault()
    const f = ev.target
    try {
      await shopRequest('rentals', { action: 'alert', slug, email: f.email.value })
      f.textContent = 'Alerte enregistrée.'
    } catch (err) {
      f.querySelector('[role=status]').textContent = err.message
    }
  }
}
const rentServices = {
  delivery: 'Livraison par RecyTech',
  collection: 'Récupération par RecyTech',
  setup: 'Installation sur place',
}
async function openRental(focus) {
  const root = $('rentalPage'),
    e = escapeHTML,
    cart = rentCart
  root.hidden = false
  root.onclick = null
  window.scrollTo(0, 0)
  document.title = 'Location · RecyTech'
  root.innerHTML = `<a class="back-link" href="#catalogue">${svg('arrow')}Retour à la boutique</a><h1>Location de matériel</h1><p>Choisissez vos dates pour voir les disponibilités. RecyTech confirme votre demande sur devis.</p><div id="rentError" role="alert"></div><div id="rentContent"></div>`
  const box = $('rentContent')
  async function draw() {
    const seq = ++rentSeq
    const next = box.querySelector('[data-next]')
    if (next) next.disabled = true
    const opened = [...box.querySelectorAll('details[open]')].map((d) => d.id)
    try {
      const r = await shopRequest('rentals', { ...cart, action: 'estimate' })
      if (seq !== rentSeq || root.hidden || !box.isConnected) return
      $('rentError').textContent = ''
      Object.assign(cart, { start: r.start, end: r.end })
      try {
        sessionStorage.setItem('rental-basket', JSON.stringify(cart))
      } catch {}
      const add = (o) =>
        cart.lines.push({
          slug: o.slug,
          qty: 1,
          language: 'Français',
          keyboard: 'Français (Suisse)',
          os: r.systems[0]?.name,
          apps: [],
          extra: '',
        })
      if (focus) {
        const o = r.offers.find((p) => p.slug === focus)
        focus = null
        if (o && o.count && !cart.lines.some((g) => g.slug === o.slug)) {
          add(o)
          return draw()
        }
      }
      const used = (slug) => cart.lines.reduce((a, g) => a + (g.slug === slug ? g.qty : 0), 0)
      const cards = r.offers
        .map((o) => {
          const p = products.find((p) => p[6] === o.slug),
            left = o.count - used(o.slug)
          return `<article class="line row"><div class="photo">${p ? photo(p) : ''}</div><div class="fill"><b>${e(o.name)}</b><br><small>${o.count ? o.count + ' disponible' + (o.count > 1 ? 's' : '') : 'Indisponible sur ces dates'}</small><br><strong>${rentMoney(o.price)}</strong> <small>/ ${rentDays(r.days)}</small></div><button data-add="${e(o.slug)}" ${left <= 0 ? 'disabled' : ''}>${left <= 0 ? (o.count ? 'Ajouté' : 'Indisponible') : used(o.slug) ? (o.pc ? '+ Groupe' : '+ 1') : '+ Ajouter'}</button></article>`
        })
        .join('')
      function details(g, i) {
        const o = r.offers.find((p) => p.slug === g.slug),
          line = r.groups[i]
        return `<div class="line" data-index="${i}"><div class="row between"><b>${e(o.name)}${cart.lines.filter((x) => x.slug === g.slug).length > 1 ? ' · Groupe ' + (i + 1) : ''}</b><button data-del="${i}" aria-label="Retirer ${e(o.name)}">Retirer</button></div>
 <div class="row between rentAmounts"><div class="quantity"><button type="button" aria-label="Réduire la quantité" data-step="-1" ${g.qty === 1 ? 'disabled' : ''}>−</button><input aria-label="Quantité de ${e(o.name)}" class="rentQty" type="number" min="1" max="500" value="${g.qty}" data-key="qty"><button type="button" aria-label="Augmenter la quantité" data-step="1" ${used(g.slug) >= o.count ? 'disabled' : ''}>+</button></div><div><strong>${rentMoney(line.price)}</strong><br><small>Caution · ${rentMoney(line.deposit)}</small></div></div>
 ${used(g.slug) > o.count ? `<p class="warning">Seulement ${o.count} disponible(s) à ces dates.</p>` : ''}
 ${
   o.pc
     ? `<details id="config${i}" ${opened.includes('config' + i) ? 'open' : ''}><summary class="control"><span>${e(g.os)} · <span data-language>${e(g.language)}</span> · Personnaliser</span></summary>
 <label>Système<select data-key="os">${r.systems.map((os) => `<option value="${e(os.name)}" ${os.name === g.os ? 'selected' : ''}>${e(os.name)} ${os.price ? ' + ' + rentMoney(os.price) : ''}</option>`).join('')}</select></label>
 <div class="grid"><label>Langue<input data-key="language" maxlength="100" value="${e(g.language)}"></label><label>Clavier (logiciel uniquement)<input data-key="keyboard" maxlength="100" value="${e(g.keyboard)}"></label></div><p>Les inscriptions sur les touches restent inchangées.</p>
 ${r.apps.map((a) => `<label class="line"><input type="checkbox" data-app="${e(a.name)}" ${g.apps.includes(a.name) ? 'checked' : ''} ${a.rules.includes('-' + g.os) ? 'disabled' : ''}> ${e(a.name)} · ${a.rules.includes('-' + g.os) ? 'Incompatible' : a.rules.includes('?' + g.os) ? 'Sur devis' : a.price ? rentMoney(a.price) + ' / appareil' : 'Inclus'}</label>`).join('')}
 <label>Autres logiciels sur devis<textarea maxlength="500" data-key="extra">${e(g.extra)}</textarea></label>
 </details>`
     : ''
 }</div>`
      }
      box.innerHTML = `<div class="panel rentDates"><label>Début<input type="date" min="${r.now}" value="${r.start}" data-date="start"></label><label>Retour inclus<input type="date" min="${r.start}" value="${r.end}" data-date="end"></label><span class="rentDuration">Durée<output aria-live="polite">${rentDays(r.days)}</output></span></div>
 <div class="rentLayout"><section class="panel"><h2>Matériel</h2>${cards || '<p>Aucun matériel proposé en ce moment.</p>'}</section>
 <section class="panel" id="rentBasket"><h2>Votre location</h2>${cart.lines.map(details).join('') || '<p>Ajoutez un article pour obtenir une estimation.</p>'}
 ${
   cart.lines.length
     ? `<details id="rentTransport" ${opened.includes('rentTransport') ? 'open' : ''}><summary class="control">Retrait, retour et installation</summary><p>Par défaut, retrait et retour chez RecyTech.</p>${Object.entries(
         rentServices,
       )
         .map(
           ([k, l]) =>
             `<label><input type="checkbox" data-service="${k}" ${cart[k] ? 'checked' : ''}> <span>${l}</span><span>${r.fees[k] ? rentMoney(r.fees[k]) : "Inclus"}</span></label>`,
         )
         .join('')}</details>
 <div class="line"><div class="row between basket-total"><b>Estimation</b><strong>${rentMoney(r.total)}</strong></div><p data-review ${r.groups.some((g) => g.extra || g.review?.length) ? '' : 'hidden'}>Hors logiciels à chiffrer sur devis.</p><p>Caution remboursable · ${rentMoney(r.deposit)}</p></div>
 <button class="primary basket-next" data-next ${r.valid ? '' : 'disabled'}>Continuer vers le devis ${svg('arrow')}</button>`
     : ''
 }</section></div>`
      refreshPhotos(box)

      box.onclick = (ev) => {
        const btn = ev.target.closest('button')
        if (!btn) return
        const d = btn.dataset
        if (d.step) {
          const line = cart.lines[btn.closest('[data-index]').dataset.index]
          line.qty += Number(d.step)
        } else if (d.add) {
          const o = r.offers.find((o) => o.slug === d.add)
          const line = cart.lines.find((g) => g.slug === d.add)
          if (line && !o.pc) line.qty++
          else if (line) cart.lines.push({ ...line, qty: 1, apps: [...line.apps] })
          else add(o)
        } else if (d.del !== undefined) cart.lines.splice(+d.del, 1)
        else if ('next' in d) return rentRequest(root, r)
        else return
        draw().then(() => {
          if (d.add && innerWidth < 760) $('rentBasket')?.scrollIntoView({ block: 'start' })
        })
      }
      box.oninput = (ev) => {
        const t = ev.target
        if (['text', 'textarea'].includes(t.type) && t.dataset.key)
          cart.lines[t.closest('[data-index]').dataset.index][t.dataset.key] = t.value
      }
      box.onchange = (ev) => {
        const t = ev.target,
          d = t.dataset
        if (d.date) {
          if (!t.value) {
            t.value = cart[d.date]
            return
          }
          cart[d.date] = t.value
          if (cart.end < cart.start) cart.end = cart.start
          const duration = 1 + (Date.parse(cart.end) - Date.parse(cart.start)) / 86400000
          box.querySelector('.rentDuration output').textContent = rentDays(duration)
        } else if (d.service) cart[d.service] = t.checked
        else {
          const g = cart.lines[t.closest('[data-index]').dataset.index]
          if (d.app) g.apps = t.checked ? [...g.apps, d.app] : g.apps.filter((a) => a !== d.app)
          if (d.key === 'qty') g.qty = Math.max(1, Math.min(500, Math.round(+t.value)))
          if (d.key === 'os') {
            g.os = t.value
            const old = g.apps
            g.apps = old.filter(
              (name) => !r.apps.find((a) => a.name === name).rules.includes('-' + g.os),
            )
            if (old.length !== g.apps.length)
              notifySaved('Logiciels incompatibles retirés du groupe.')
          }
          if (['keyboard', 'language', 'extra'].includes(d.key)) {
            if (d.key === 'language')
              t.closest('details').querySelector('[data-language]').textContent = g.language
            if (d.key === 'extra')
              box.querySelector('[data-review]').hidden =
                !cart.lines.some((g) => g.extra.trim()) && !r.groups.some((g) => g.review?.length)
            try {
              sessionStorage.setItem('rental-basket', JSON.stringify(cart))
            } catch {}
            return
          }
        }
        draw()
      }
    } catch (err) {
      if (seq !== rentSeq || !box.isConnected) return
      $('rentError').innerHTML =
        `<p class="warning">${e(err.message)}</p><button>Réinitialiser la sélection</button>`
      $('rentError').querySelector('button').onclick = () => {
        rentCart = { lines: [] }
        openRental()
      }
    }
  }
  await draw()
}

function rentRequest(root, r) {
  const e = escapeHTML,
    box = $('rentContent')
  if (cartMissingLanguage()) {
    notifySaved('Indiquez la langue et le clavier de chaque groupe.')
    return
  }
  function cartMissingLanguage() {
    return r.groups.some(
      (g, i) => g.os && (!rentCart.lines[i].language.trim() || !rentCart.lines[i].keyboard.trim()),
    )
  }
  r.groups.forEach((g, i) => {
    if (g.os)
      Object.assign(g, {
        language: rentCart.lines[i].language,
        keyboard: rentCart.lines[i].keyboard,
        extra: rentCart.lines[i].extra,
      })
  })
  box.innerHTML = `<form class="panel" id="askQuote"><h2>Demander un devis</h2>${rentalSummary({ ...r, status: 'estimate', label: rentDays(r.days) }, e, rentMoney)}
 <div class="grid"><label>Nom ou organisation<input name="name" required autocomplete="name" maxlength="100"></label><label>E-mail<input type="email" name="email" required autocomplete="email" maxlength="240"></label></div>
 ${Object.keys(r.services).length ? '<label>Adresse pour les prestations sur place<textarea name="address" required maxlength="400"></textarea></label>' : ''}
 <label>Précisions (facultatif)<textarea name="note" maxlength="600"></textarea></label>
 <p>Le matériel sera bloqué à l’envoi du devis par RecyTech. Aucun paiement maintenant.</p>
 <div class="row rent-pair-actions"><button type="button" id="rentBack">Modifier ma sélection</button><button class="primary basket-save">Envoyer la demande</button></div><p role="alert"></p></form>`
  box.onclick = box.oninput = box.onchange = null
  $('rentBack').onclick = () => openRental()
  $('askQuote').onsubmit = async (ev) => {
    ev.preventDefault()
    const f = ev.target,
      btn = f.querySelector('.primary')
    btn.disabled = true
    try {
      const out = await shopRequest('rentals', {
        ...rentCart,
        ...Object.fromEntries(new FormData(f)),
        action: 'request',
        total: r.total,
        deposit: r.deposit,
      })
      rentCart = { lines: [] }
      try {
        sessionStorage.removeItem('rental-basket')
      } catch {}
      box.innerHTML = `<section class="panel"><h2>Demande L-${out.id} enregistrée</h2><p>RecyTech va vérifier votre configuration et les disponibilités. Conservez ce lien privé pour suivre votre demande.</p><a class="pill primary" href="#devis/${out.token}">Suivre ma demande</a></section>`
    } catch (err) {
      f.querySelector('[role=alert]').textContent = err.message
      btn.disabled = false
    }
  }
  window.scrollTo(0, 0)
}

async function rentalTracking(token, action = 'view', version, extra = {}) {
  const root = $('rentalPage')
  root.hidden = false
  root.textContent = 'Chargement…'
  try {
    const r = await shopRequest('rentals', { token, action, version, ...extra })
    if (location.hash !== '#devis/' + token) return
    document.title = 'Location L-' + r.id + ' · RecyTech'
    root.innerHTML = `<a class="back-link" href="#catalogue">${svg('arrow')}Retour à la boutique</a><h1>Location L-${r.id}</h1><section class="panel">${rentalSummary(r, escapeHTML, rentMoney)}
 ${r.status === 'quote' ? `<label>Mode de paiement<select id="rentMethod">${r.methods.map((k) => `<option value="${k}">${rentMethods[k]}</option>`).join('')}</select></label><p>Le délai de règlement commence à l’acceptation pour les paiements anticipés.</p>` : ''}
${r.status === 'due' ? '<p>Simulation locale, aucun débit réel. RecyTech vérifiera le règlement.</p><button class="primary" data-answer="submitted">Simuler un paiement</button>' : ''}
${r.status === 'quote' ? '<div class="row rent-pair-actions"><button class="primary" data-answer="accept">Accepter le devis</button><button class="rent-danger" data-answer="decline">Refuser</button></div>' : ''}</section>`
    root.onclick = (ev) => {
      const answer = ev.target.dataset.answer
      if (answer === 'submitted') return rentalTracking(token, answer, r.version)
      if (answer && confirm(answer === 'accept' ? 'Confirmer la location ?' : 'Refuser ce devis ?'))
        rentalTracking(token, answer, r.version, { method: $('rentMethod').value })
    }
  } catch (err) {
    root.textContent = err.message
  }
}
