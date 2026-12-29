let rentalOffers = new Map(),
  rentCart = { lines: [] },
  rentSeq = 0
try {
  const saved = JSON.parse(sessionStorage.getItem('rental-basket'))
  if (saved?.lines) rentCart = saved
} catch {}
const rentDays = (days) => days + (days === 1 ? ' jour' : ' jours')
const rentMoney = (n) => format(n / 100)
function rentETAShort(slug) {
  const d = rentalOffers.get(slug)?.eta
  if (!d || d === 'pending') return 'Retour à confirmer'
  const now = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(Date.now())
  const n = Math.round((Date.parse(d) - Date.parse(now)) / 86400000)
  return (
    'Retour estimé ' +
    (n > 0 ? 'dans ' + n + ' j' : 'prochainement') +
    ' · ' +
    d.slice(5).split('-').reverse().join('.')
  )
}
function rentETA(slug) {
  return 'En location · ' + rentETAShort(slug).replace(/^R/, 'r')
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
  root.innerHTML = `<a class="back-link" href="#catalogue">${svg('arrow')}Retour à la boutique</a><h1>Location de matériel</h1><p id="rentIntro">Choisissez vos dates pour voir les disponibilités. Les tarifs affichés sont une estimation confirmée ensuite sur devis par RecyTech.</p><div id="rentError" role="alert"></div><div id="rentContent"></div>`
  const box = $('rentContent')
  let latest = null,
    inFlight = null,
    mounted = false

  function mountShell(r) {
    box.innerHTML = `<div class="panel rentDates"><label>Début<input type="date" min="${r.now}" value="${r.start}" data-date="start"></label><label>Retour inclus<input type="date" min="${r.start}" value="${r.end}" data-date="end"></label><span class="rentDuration">Durée<output aria-live="polite">${rentDays(r.days)}</output></span></div>
 <div class="rentLayout"><section class="panel" id="rentOffersPanel"><h2>Matériel</h2><p class="rent-subnote">Tarifs estimatifs pour la période choisie.</p><div id="rentOffersList"></div></section>
 <section class="panel" id="rentBasket"><h2>Votre location</h2><div id="rentBasketLines"></div>
 <div id="rentBasketFooter" hidden>
 <details id="rentTransport"><summary class="control">Retrait, retour et installation</summary><p>Par défaut, retrait et retour chez RecyTech.</p>${Object.entries(
   rentServices,
 )
   .map(
     ([k, l]) =>
       `<label><input type="checkbox" data-service="${k}"> <span>${l}</span><span data-fee="${k}"></span></label>`,
   )
   .join('')}</details>
 <div class="line" id="rentSummaryBox"><div class="row between basket-total"><b>Estimation</b><strong id="rentEstTotal"></strong></div><p class="rent-estimate-note">Prix indicatif : le tarif final sera confirmé sur devis par RecyTech.</p><p data-review hidden>Hors logiciels à chiffrer sur devis.</p><p id="rentEstDeposit"></p></div>
 <button class="primary basket-next" id="rentNextBtn" data-next>Continuer vers le devis ${svg('arrow')}</button>
 </div></section></div>`
    const list = $('rentOffersList')
    if (!r.offers.length) {
      list.innerHTML = '<p>Aucun matériel proposé en ce moment.</p>'
    } else {
      list.innerHTML = r.offers
        .map((o) => {
          const p = products.find((p) => p[6] === o.slug)
          return `<article class="line row" data-offer="${e(o.slug)}"><a class="photo" href="#produit/${e(o.slug)}" aria-label="Voir ${e(o.name)}">${p ? photo(p) : ''}</a><div class="fill"><a class="rent-offer-link" href="#produit/${e(o.slug)}"><b>${e(o.name)}</b></a><br><small data-avail></small><br><strong data-offer-price></strong> <small data-offer-days></small></div><div class="rent-actions"><button data-add="${e(o.slug)}"></button><button data-rent-all="${e(o.slug)}" aria-haspopup="dialog" hidden>Louer tout</button></div></article>`
        })
        .join('')
      refreshPhotos(list)
    }
    mounted = true
  }

  function updateOffers(r) {
    const used = (slug) => cart.lines.reduce((a, g) => a + (g.slug === slug ? g.qty : 0), 0)
    const startInput = box.querySelector('[data-date=start]')
    const endInput = box.querySelector('[data-date=end]')
    if (startInput) {
      startInput.min = r.now
      if (startInput.value !== r.start) startInput.value = r.start
    }
    if (endInput) {
      endInput.min = r.start
      if (endInput.value !== r.end) endInput.value = r.end
    }
    const dur = box.querySelector('.rentDuration output')
    if (dur) dur.textContent = rentDays(r.days)
    for (const o of r.offers) {
      const card = box.querySelector(`[data-offer="${CSS.escape(o.slug)}"]`)
      if (!card) continue
      const left = o.count - used(o.slug)
      card.querySelector('[data-avail]').textContent = o.count
        ? o.count + ' disponible' + (o.count > 1 ? 's' : '')
        : 'Indisponible sur ces dates'
      card.querySelector('[data-offer-price]').textContent = rentMoney(o.price)
      card.querySelector('[data-offer-days]').textContent = '/ ' + rentDays(r.days)
      const btn = card.querySelector('[data-add]')
      card.querySelector('[data-rent-all]').hidden = o.variants.length < 2 || left <= 0 || !o.count
      btn.disabled = left <= 0
      btn.textContent =
        left <= 0
          ? o.count
            ? 'Ajouté'
            : 'Indisponible'
          : used(o.slug)
            ? o.pc
              ? '+ Groupe'
              : '+ 1'
            : '+ Ajouter'
    }
  }

  function updateSummary(r) {
    const footer = $('rentBasketFooter')
    footer.hidden = !cart.lines.length
    if (!cart.lines.length) return
    for (const k of Object.keys(rentServices)) {
      const cb = box.querySelector(`[data-service="${k}"]`)
      if (cb) cb.checked = !!cart[k]
      const fee = box.querySelector(`[data-fee="${k}"]`)
      if (fee) fee.textContent = r.fees[k] ? rentMoney(r.fees[k]) : 'Inclus'
    }
    $('rentEstTotal').textContent = rentMoney(r.total)
    $('rentEstDeposit').textContent = 'Caution remboursable · ' + rentMoney(r.deposit)
    box.querySelector('[data-review]').hidden =
      !cart.lines.some((g) => g.extra?.trim()) && !r.groups.some((g) => g.review?.length)
    $('rentNextBtn').disabled = !r.valid
    r.groups.forEach((line, i) => {
      const row = box.querySelector(`[data-index="${i}"]`)
      if (!row) return
      const lp = row.querySelector('[data-line-price]')
      const ld = row.querySelector('[data-line-deposit]')
      if (lp) lp.textContent = rentMoney(line.price)
      if (ld) ld.textContent = 'Caution · ' + rentMoney(line.deposit)
    })
  }

  function renderLines(r) {
    const container = $('rentBasketLines')
    const opened = [...container.querySelectorAll('details[open]')].map((d) => d.id)
    const used = (slug) => cart.lines.reduce((a, g) => a + (g.slug === slug ? g.qty : 0), 0)
    if (!cart.lines.length) {
      container.innerHTML = '<p>Ajoutez un article pour obtenir une estimation.</p>'
      return
    }
    container.innerHTML = cart.lines
      .map((g, i) => {
        const o = r.offers.find((p) => p.slug === g.slug),
          line = r.groups[i]
        return `<div class="line" data-index="${i}"><div class="row between"><b>${e(o.name)}${cart.lines.filter((x) => x.slug === g.slug).length > 1 ? ' · Groupe ' + (i + 1) : ''}</b><button data-del="${i}" aria-label="Retirer ${e(o.name)}">Retirer</button></div>
 ${
   o.variants?.length > 1
     ? `<label class="rent-variant-pick">Configuration<select data-key="variant"><option value="">Indifférente (auto)</option>${o.variants
         .map(
           (v) =>
             `<option value="${v.id}" ${Number(g.variant) === v.id ? 'selected' : ''}>${e(v.label)} (${v.count} dispo)</option>`,
         )
         .join('')}</select></label>`
     : ''
 }
 <div class="row between rentAmounts"><div class="quantity"><button type="button" aria-label="Réduire la quantité" data-step="-1" ${g.qty === 1 ? 'disabled' : ''}>−</button><input aria-label="Quantité de ${e(o.name)}" class="rentQty" type="number" min="1" max="500" value="${g.qty}" data-key="qty"><button type="button" aria-label="Augmenter la quantité" data-step="1" ${used(g.slug) >= o.count ? 'disabled' : ''}>+</button></div><div><strong data-line-price>${rentMoney(line.price)}</strong><br><small data-line-deposit>Caution · ${rentMoney(line.deposit)}</small></div></div>
 ${used(g.slug) > o.count || (g.variant && g.qty > (o.variants?.find((v) => v.id === Number(g.variant))?.count ?? 0)) ? `<p class="warning">Quantité indisponible pour cette configuration à ces dates.</p>` : ''}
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
      })
      .join('')
  }

  function newGroup(o, qty = 1, variant = null) {
    return {
      slug: o.slug, qty, variant,
      language: 'Français', keyboard: 'Français (Suisse)',
      os: latest.systems[0]?.name, apps: [], extra: '',
    }
  }

  async function rentAll(slug) {
    await inFlight
    if (!box.isConnected || root.hidden || root.querySelector('dialog[open]') || $('rentError').textContent) return
    const o = latest.offers.find((offer) => offer.slug === slug)
    if (!o) return
    const variants = o.variants.filter((v) => v.remaining)
    const additions = variants.map((v) => newGroup(o, v.remaining, v.id))
    const count = additions.reduce((n, g) => n + g.qty, 0)
    if (!count) return
    const dialog = document.createElement('dialog')
    dialog.className = 'rent-all-dialog'
    dialog.setAttribute('aria-labelledby', 'rentAllTitle')
    const date = (d) => d.split('-').reverse().join('.')
    const unitPrice = o.price + (o.pc ? latest.systems[0].price : 0)
    const amount = unitPrice * count
    dialog.innerHTML = `<h2 id="rentAllTitle">Confirmer les configurations</h2>
      <b>${e(o.name)}</b>
      <p>Du ${date(latest.start)} au ${date(latest.end)} · ${rentDays(latest.days)}</p>
      ${o.count > count ? '<p>Les groupes déjà ajoutés restent inchangés.</p>' : ''}
      <ul>${variants.map((v) => `<li><strong>× ${v.remaining}</strong><span>${e(v.label)}</span></li>`).join('')}</ul>
      <div class="row between"><b>Location estimée</b><strong>${rentMoney(amount)}</strong></div>
      <p>Caution remboursable · ${rentMoney(o.deposit * count)}</p>
      ${o.pc ? `<p>Vous pourrez personnaliser le système, la langue et les logiciels de chaque groupe dans le panier.</p>` : ''}
      <div class="row"><button data-cancel>Annuler</button><button class="primary">Ajouter ${count} appareil${count > 1 ? 's' : ''}</button></div>`
    root.append(dialog)
    const close = () => dialog.close()
    window.addEventListener('hashchange', close)
    dialog.onclose = () => {
      window.removeEventListener('hashchange', close)
      dialog.remove()
    }
    dialog.querySelector('[data-cancel]').onclick = close
    dialog.querySelector('.primary').onclick = async () => {
      close()
      const added = await draw('all', { additions, amount, deposit: o.deposit * count })
      if (added && innerWidth < 760)
        $('rentBasket')?.scrollIntoView({ block: 'start' })
    }
    dialog.showModal()
  }

  async function draw(mode = 'all', bulk = null) {
    const seq = ++rentSeq
    const run = (async () => {
      try {
        const lines = bulk ? [...cart.lines, ...bulk.additions] : cart.lines
        const r = await shopRequest('rentals', { ...cart, lines, action: 'estimate' })
        if (seq !== rentSeq || root.hidden || !box.isConnected) return
        if (bulk) {
          if (!r.valid || r.total !== latest.total + bulk.amount || r.deposit !== latest.deposit + bulk.deposit) {
            await draw()
            notifySaved('Vérifiez les disponibilités et les tarifs. Aucun appareil ajouté.')
            return
          }
          cart.lines = lines
        }
        latest = r
        $('rentError').textContent = ''
        Object.assign(cart, { start: r.start, end: r.end })
        try {
          sessionStorage.setItem('rental-basket', JSON.stringify(cart))
        } catch {}
        if (focus) {
          const o = r.offers.find((p) => p.slug === focus)
          focus = null
          if (o && o.count && !cart.lines.some((g) => g.slug === o.slug)) {
            cart.lines.push(newGroup(o))
            return draw('all')
          }
        }
        if (!mounted) mountShell(r)
        if (mode !== 'summary') {
          updateOffers(r)
          renderLines(r)
        }
        updateSummary(r)
        return true
      } catch (err) {
        if (seq !== rentSeq || !box.isConnected) return
        if (bulk) {
          await draw()
          notifySaved(err.message)
          return
        }
        $('rentError').innerHTML =
          `<p class="warning">${e(err.message)}</p><button>Réinitialiser la sélection</button>`
        $('rentError').querySelector('button').onclick = () => {
          rentCart = { lines: [] }
          openRental()
        }
      }
    })()
    inFlight = run
    return run
  }

  box.onclick = async (ev) => {
    const btn = ev.target.closest('button')
    if (!btn || !latest) return
    const d = btn.dataset
    if (d.rentAll) return rentAll(d.rentAll)
    if (d.step) {
      const line = cart.lines[btn.closest('[data-index]').dataset.index]
      line.qty += Number(d.step)
    } else if (d.add) {
      const o = latest.offers.find((o) => o.slug === d.add)
      const line = cart.lines.find((g) => g.slug === d.add)
      if (line && !o.pc) line.qty++
      else if (line) cart.lines.push({ ...line, qty: 1, apps: [...line.apps] })
      else cart.lines.push(newGroup(o))
    } else if (d.del !== undefined) cart.lines.splice(+d.del, 1)
    else if ('next' in d) {
      if (inFlight) await inFlight
      if (latest?.valid) return rentRequest(root, latest)
      return
    } else return
    draw('all').then(() => {
      if (d.add && innerWidth < 760) $('rentBasket')?.scrollIntoView({ block: 'start' })
    })
  }
  box.oninput = (ev) => {
    const t = ev.target
    if (['text', 'textarea'].includes(t.type) && t.dataset.key)
      cart.lines[t.closest('[data-index]').dataset.index][t.dataset.key] = t.value
  }
  box.onchange = (ev) => {
    if (!latest) return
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
      return draw('all')
    }
    if (d.service) {
      cart[d.service] = t.checked
      return draw('summary')
    }
    const g = cart.lines[t.closest('[data-index]').dataset.index]
    if (d.app) {
      g.apps = t.checked ? [...g.apps, d.app] : g.apps.filter((a) => a !== d.app)
      return draw('summary')
    }
    if (d.key === 'qty') {
      g.qty = Math.max(1, Math.min(500, Math.round(+t.value)))
      return draw('all')
    }
    if (d.key === 'variant') {
      g.variant = t.value ? Number(t.value) : null
      return draw('all')
    }
    if (d.key === 'os') {
      g.os = t.value
      const old = g.apps
      g.apps = old.filter(
        (name) => !latest.apps.find((a) => a.name === name).rules.includes('-' + g.os),
      )
      if (old.length !== g.apps.length) notifySaved('Logiciels incompatibles retirés du groupe.')
      return draw('all')
    }
    if (['keyboard', 'language', 'extra'].includes(d.key)) {
      if (d.key === 'language')
        t.closest('details').querySelector('[data-language]').textContent = g.language
      if (d.key === 'extra')
        box.querySelector('[data-review]').hidden =
          !cart.lines.some((g) => g.extra.trim()) && !latest.groups.some((g) => g.review?.length)
      try {
        sessionStorage.setItem('rental-basket', JSON.stringify(cart))
      } catch {}
    }
  }
  await draw('all')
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
  if ($('rentIntro')) $('rentIntro').hidden = true
  box.innerHTML = `<form class="panel" id="askQuote"><h2>Demander un devis</h2>${rentalSummary({ ...r, status: 'estimate', label: rentDays(r.days) }, e, rentMoney)}
 <div class="rent-form-fields"><div class="grid"><label>Nom ou organisation<input name="name" required autocomplete="name" maxlength="100"></label><label>E-mail<input type="email" name="email" required autocomplete="email" maxlength="240"></label><label>Téléphone (facultatif)<input type="tel" name="phone" autocomplete="tel" maxlength="40"></label></div>
 ${Object.keys(r.services).length ? '<label>Adresse pour les prestations sur place<textarea name="address" required maxlength="400"></textarea></label>' : ''}
 <label>Précisions (facultatif)<textarea name="note" maxlength="600"></textarea></label>
 <label class="rent-terms-check"><input type="checkbox" name="acceptTerms" required><span>J’accepte les <a href="#conditions-generales-de-vente" target="_blank" rel="noopener">conditions de location</a> et le principe de caution remboursable.</span></label>
 <p class="rent-form-note">Le matériel sera bloqué à l’envoi du devis par RecyTech. Aucun paiement maintenant.</p></div>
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
      const sentTo = e(f.email.value.trim())
      box.innerHTML = `<section class="panel"><h2>Demande ${e(out.ref || 'L-' + out.id)} enregistrée</h2><p>RecyTech va vérifier votre configuration et les disponibilités. Conservez ce lien privé pour suivre votre demande.</p><div class="rent-mail-notice" role="note"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm0 2 8 5 8-5"/></svg><div><strong>E-mail de confirmation envoyé</strong><p>Un récapitulatif a été envoyé à <strong>${sentTo}</strong>. Si vous ne le recevez pas d’ici quelques minutes, pensez à vérifier vos courriers indésirables (spams).</p></div></div><a class="pill primary" href="#devis/${out.token}">Suivre ma demande</a></section>`
    } catch (err) {
      f.querySelector('[role=alert]').textContent = err.message
      btn.disabled = false
    }
  }
  window.scrollTo(0, 0)
}

let rentStripeEmbedded = null,
  rentStripeSeq = 0,
  rentStripePoll = null

function clearRentStripe() {
  rentStripeSeq++
  clearTimeout(rentStripePoll)
  rentStripePoll = null
  if (rentStripeEmbedded) {
    try {
      rentStripeEmbedded.destroy()
    } catch {}
    rentStripeEmbedded = null
  }
}

window.addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#devis/')) clearRentStripe()
})

function pollRentalPaid(token, attempt = 0) {
  if (location.hash !== '#devis/' + token) return
  clearRentStripe()
  const seq = rentStripeSeq
  const note = $('rentPayNote')
  const box = $('rentStripeWidget')
  if (box) box.hidden = true
  if (note) note.textContent = 'Vérification du paiement en cours…'
  rentStripePoll = setTimeout(
    async () => {
      if (seq !== rentStripeSeq || location.hash !== '#devis/' + token) return
      try {
        const updated = await shopRequest('rentals', { token, action: 'view' })
        if (seq !== rentStripeSeq || location.hash !== '#devis/' + token) return
        if (updated.status !== 'due') {
          rentalTracking(token, 'view')
          return
        }
      } catch {}
      if (seq !== rentStripeSeq || location.hash !== '#devis/' + token) return
      if (attempt < 8) pollRentalPaid(token, attempt + 1)
      else {
        if (note)
          note.textContent =
            'Le paiement n’est pas encore confirmé. Ne réglez pas une seconde fois. Actualisez le statut ou contactez RecyTech.'
        const refresh = document.querySelector('[data-refresh-rental]')
        if (refresh) refresh.hidden = false
      }
    },
    attempt === 0 ? 600 : 1200,
  )
}

async function mountRentalStripe(token) {
  clearRentStripe()
  const seq = ++rentStripeSeq
  const box = $('rentStripeWidget')
  const errBox = $('rentPayError')
  if (!box) return
  const loading = document.createElement('p')
  loading.className = 'stripe-loading'
  loading.textContent = 'Chargement du paiement sécurisé…'
  box.replaceChildren(loading)
  box.hidden = false
  try {
    const out = await shopRequest('rental-pay', { token })
    if (seq !== rentStripeSeq || location.hash !== '#devis/' + token) return
    if (out.complete) {
      pollRentalPaid(token)
      return
    }
    if (out.url) {
      box.hidden = true
      const fallbackBtn = document.querySelector('[data-online-pay=card]')
      if (fallbackBtn) fallbackBtn.hidden = false
      return
    }
    if (typeof out.clientSecret !== 'string' || !out.clientSecret.includes('_secret_'))
      throw Error('Lien de paiement invalide.')
    const stripe = await loadStripeClient(stripePublishableKey)
    if (seq !== rentStripeSeq || location.hash !== '#devis/' + token) return
    const init = stripe.createEmbeddedCheckoutPage || stripe.initEmbeddedCheckout
    if (typeof init !== 'function') throw Error('Paiement intégré indisponible.')
    const instance = await init.call(stripe, {
      fetchClientSecret: async () => out.clientSecret,
      onComplete: () => {
        if (seq === rentStripeSeq) pollRentalPaid(token)
      },
    })
    if (seq !== rentStripeSeq || location.hash !== '#devis/' + token) {
      try {
        instance.destroy()
      } catch {}
      return
    }
    rentStripeEmbedded = instance
    box.replaceChildren()
    instance.mount('#rentStripeWidget')
  } catch (err) {
    if (seq !== rentStripeSeq) return
    box.hidden = true
    if (errBox) errBox.textContent = err.message
    const fallbackBtn = document.querySelector('[data-online-pay=card]')
    if (fallbackBtn) fallbackBtn.hidden = false
  }
}

async function rentalTracking(token, action = 'view', version, extra = {}) {
  clearRentStripe()
  const root = $('rentalPage')
  root.hidden = false
  root.textContent = 'Chargement…'
  try {
    const r = await shopRequest('rentals', { token, action, version, ...extra })
    if (location.hash !== '#devis/' + token) return
    const e = escapeHTML
    const dueAmount = Math.max(0, (r.upfront || r.total) - (r.paid || 0))
    const refCode = r.ref || 'L-' + r.id
    document.title = 'Location ' + refCode + ' · RecyTech'
    const docName = r.method ? 'le contrat' : r.terms ? 'le devis' : 'la demande'
    let dueBlock = ''
    if (r.status === 'due') {
      if (r.method === 'transfer' && shopBank?.iban) {
        const rows = [
          ['Bénéficiaire', shopBank.holder],
          ['IBAN', shopBank.iban],
          ['BIC', shopBank.bic],
          ['Banque', shopBank.bank],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`)
          .join('')
        dueBlock = `<div class="rent-bank-box"><strong>À verser à RecyTech · ${rentMoney(dueAmount)}</strong><dl class="transfer-bank">${rows}</dl><p>Indiquez <strong>${refCode}</strong> comme référence du virement.</p><div class="row"><button type="button" data-copy-iban>Copier l’IBAN</button><button type="button" data-copy-ref="${refCode}">Copier la référence</button></div></div><div class="row rent-pair-actions"><button class="primary" data-answer="submitted">J’ai effectué le virement</button></div>`
      } else if (externalServices && r.method === 'transfer') {
        dueBlock = `<p>Indiquez <strong>${refCode}</strong> comme référence de votre virement (${rentMoney(dueAmount)}). <a href="mailto:contact@recytech.me?subject=${encodeURIComponent('IBAN location ' + refCode)}">Demander l’IBAN par e-mail</a></p><div class="row rent-pair-actions"><button class="primary" data-answer="submitted">J’ai effectué le virement</button></div>`
      } else if (externalServices && ['card', 'bitcoin'].includes(r.method)) {
        const canEmbed = r.method === 'card' && !!stripePublishableKey
        const payLabel =
          r.method === 'bitcoin'
            ? 'Payer en bitcoin · ' + rentMoney(dueAmount)
            : 'Payer par carte · ' + rentMoney(dueAmount)
        const payNote =
          r.method === 'bitcoin'
            ? 'Vous serez redirigé vers la facture Bitcoin sécurisée (sattle.me). Votre dossier passera automatiquement en Confirmée dès réception.'
            : canEmbed
              ? 'Complétez le règlement par carte ci-dessous. Votre dossier passera automatiquement en Confirmée dès validation.'
              : 'Vous serez redirigé vers le paiement sécurisé par carte (Stripe). Votre dossier passera automatiquement en Confirmée dès validation.'
        dueBlock = `<div class="rent-bank-box rent-online-pay"><p id="rentPayNote">${payNote}</p>${canEmbed ? '<div id="rentStripeWidget" hidden></div>' : ''}<div class="row rent-pair-actions"><button class="primary" data-online-pay="${r.method}" ${canEmbed ? 'hidden' : ''}>${payLabel}</button><button type="button" data-refresh-rental ${canEmbed ? 'hidden' : ''}>Actualiser le statut</button></div><p id="rentPayError" role="alert"></p></div>`
      } else if (!externalServices) {
        dueBlock = `<p>Simulation locale, aucun débit réel. RecyTech vérifiera le règlement.</p><div class="row rent-pair-actions"><button class="primary" data-answer="submitted">Simuler un paiement</button></div>`
      }
    }
    const docLink = `<div class="rent-doc-bar"><a class="rent-link" target="_blank" rel="noopener" href="/api/rental-document/${encodeURIComponent(token)}">Télécharger ${docName} (PDF) ↗</a></div>`
    root.innerHTML = `<a class="back-link" href="#catalogue">${svg('arrow')}Retour à la boutique</a><h1>Location ${e(refCode)}</h1><section class="panel">${rentalSummary(r, e, rentMoney)}
 ${r.status === 'request' ? '<div class="row rent-pair-actions"><button class="rent-danger" data-answer="cancel">Annuler ma demande</button></div>' : ''}
 ${r.status === 'quote' ? `<div class="rent-form-fields"><label>Mode de paiement<select id="rentMethod">${r.methods.map((k) => `<option value="${k}">${rentMethods[k]}</option>`).join('')}</select></label><p class="rent-form-note">Le délai de règlement commence à l’acceptation pour les paiements anticipés.</p></div><div class="row rent-pair-actions"><button class="primary" data-answer="accept">Accepter le devis</button><button class="rent-danger" data-answer="decline">Refuser</button></div>` : ''}
 ${dueBlock}${docLink}</section>`
    if (externalServices && stripePublishableKey && r.status === 'due' && r.method === 'card') {
      mountRentalStripe(token)
    }
    root.onclick = async (ev) => {
      const btn = ev.target.closest('button')
      if (!btn) return
      if ('refreshRental' in btn.dataset) return rentalTracking(token, 'view')
      if (btn.dataset.onlinePay) {
        if (btn.dataset.onlinePay === 'card' && stripePublishableKey) {
          btn.hidden = true
          mountRentalStripe(token)
          return
        }
        btn.disabled = true
        const errBox = $('rentPayError')
        if (errBox) errBox.textContent = ''
        try {
          const out = await shopRequest('rental-pay', { token })
          if (out?.complete) return pollRentalPaid(token)
          if (out?.url) location.href = out.url
          else throw Error('Lien de paiement indisponible.')
        } catch (err) {
          if (errBox) errBox.textContent = err.message
          btn.disabled = false
        }
        return
      }
      if ('copyIban' in btn.dataset && shopBank?.iban && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shopBank.iban).catch(() => {})
        btn.textContent = 'IBAN copié'
        return
      }
      if (btn.dataset.copyRef && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(btn.dataset.copyRef).catch(() => {})
        btn.textContent = 'Référence copiée'
        return
      }
      const answer = btn.dataset.answer
      if (answer === 'submitted') return rentalTracking(token, answer, r.version)
      if (answer === 'cancel' && confirm('Annuler cette demande de location ?'))
        return rentalTracking(token, 'cancel', r.version)
      if (
        ['accept', 'decline'].includes(answer) &&
        confirm(answer === 'accept' ? 'Confirmer la location ?' : 'Refuser ce devis ?')
      )
        rentalTracking(token, answer, r.version, { method: $('rentMethod').value })
    }
  } catch (err) {
    root.textContent = err.message
  }
}
