const { check } = require('./db.cjs')
const { operate } = require('./admin.cjs')
const { issue, token } = require('./account.cjs')

function prepare(db) {
  db.transaction(() => {
    db.run(
      'CREATE TABLE IF NOT EXISTS checkout(attempt INTEGER PRIMARY KEY REFERENCES attempts,session TEXT UNIQUE,url TEXT) STRICT',
    )
    db.run(
      'CREATE TABLE IF NOT EXISTS stripe_events(id TEXT PRIMARY KEY,session TEXT,decision TEXT NOT NULL,created INTEGER NOT NULL) STRICT',
    )
    db.run(
      'CREATE TABLE IF NOT EXISTS delivery(id INTEGER PRIMARY KEY REFERENCES mail,tries INTEGER DEFAULT 0,due INTEGER,sent INTEGER,lease TEXT) STRICT',
    )
    db.run(`CREATE TRIGGER IF NOT EXISTS queue_mail AFTER INSERT ON mail BEGIN
      INSERT INTO delivery(id,due) VALUES(new.id,new.created); END`)
    require('./payment-resolution.cjs').prepare(db)
    require('./mail-safety.cjs').prepare(db)
    prepareNotices(db)
  })
}

function prepareNotices(db) {
  // Upgrade existing triggers under the same write lock as the historical import.
  for (const [name, when, title] of [
    ['created', 'INSERT ON orders', 'Commande enregistrée'],
    ['paid', 'UPDATE OF payment ON orders', 'Paiement reçu'],
  ]) {
    db.run('DROP TRIGGER IF EXISTS notify_' + name)
    const changed = name === 'paid' ? " AND new.payment='paid' AND old.payment<>'paid'" : ''
    db.run(`CREATE TRIGGER notify_${name} AFTER ${when} WHEN new.owner!='legacy'${changed} BEGIN
        INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(new.id,'notice',unixepoch()*1000,json_extract(new.contact,'$.contactEmail'),
        '${title} · '||new.ref,printf('Commande %s · %.2f CHF',new.ref,new.total/100.0)); END`)
  }
}

const stripeCheckoutOpts = {
  adaptive_pricing: { enabled: false },
  wallet_options: { link: { display: 'never' } },
}
const stripeHostedBrand = {
  branding_settings: {
    display_name: 'RecyTech',
    background_color: '#ffffff',
    button_color: '#0c7548',
    border_style: 'rounded',
    font_family: 'inter',
  },
}

async function checkout(db, provider, owner, ref) {
  const row = db.transaction(() => {
    const r = db.one(
      `SELECT o.*,a.id attempt,c.session,c.url FROM orders o JOIN attempts a ON a.sale=o.id AND a.state='due'
      LEFT JOIN checkout c ON c.attempt=a.id WHERE o.owner=? AND o.ref=? AND o.method='card' AND o.payment='due' AND o.cancelled=0`,
      owner,
      ref,
    )
    check(r && r.expires > db.now(), 'Réservation indisponible.', 409)
    if (!r.url && !r.session) {
      check(
        r.expires - db.now() > 1810000,
        'Délai de paiement trop court. Annulez puis renouvelez la commande.',
        409,
      )
      db.run('INSERT OR IGNORE INTO checkout(attempt) VALUES(?)', r.attempt)
    }
    return r
  })
  if (row.url) return { url: row.url }
  const embedded = !!provider.publishableKey
  if (row.session && embedded) {
    const existing = await provider.stripe.checkout.sessions.retrieve(row.session)
    if (existing.status === 'complete') return { complete: true }
    if (
      existing.status === 'open' &&
      (!existing.ui_mode || existing.ui_mode === 'elements') &&
      existing.client_secret
    ) {
      return { clientSecret: existing.client_secret }
    }
  }
  check(
    row.expires - db.now() > 1810000,
    'Délai de paiement trop court. Annulez puis renouvelez la commande.',
    409,
  )
  const back = provider.origin + '/#suivi/' + ref
  let email
  try {
    email = JSON.parse(row.contact).contactEmail || undefined
  } catch {}
  const params = {
    mode: 'payment',
    allowed_payment_method_types: ['card'],
    client_reference_id: ref,
    expires_at: Math.floor(row.expires / 1000),
    locale: 'fr',
    ...stripeCheckoutOpts,
    ...(email ? { customer_email: email } : {}),
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'chf',
          unit_amount: row.total,
          product_data: { name: 'RecyTech · ' + ref },
        },
      },
    ],
    ...(embedded
      ? { ui_mode: 'elements', return_url: back }
      : { ...stripeHostedBrand, success_url: back, cancel_url: back }),
  }
  const session = await provider.stripe.checkout.sessions.create(params, {
    idempotencyKey:
      'recytech-v4-' + (embedded ? 'elements-' : 'session-') + ref + '-' + row.attempt,
  })
  if (embedded) {
    check(
      typeof session.client_secret === 'string' && session.client_secret.includes('_secret_'),
      'Paiement indisponible.',
      502,
    )
    db.run('UPDATE checkout SET session=?,url=NULL WHERE attempt=?', session.id, row.attempt)
  } else {
    check(session.url?.startsWith('https://checkout.stripe.com/'), 'Paiement indisponible.', 502)
    db.run(
      'UPDATE checkout SET session=?,url=? WHERE attempt=?',
      session.id,
      session.url,
      row.attempt,
    )
  }
  check(
    db.one(
      "SELECT 1 FROM orders WHERE id=? AND cancelled=0 AND payment='due' AND expires>?",
      row.id,
      db.now(),
    ),
    'Réservation indisponible.',
    409,
  )
  return embedded ? { clientSecret: session.client_secret } : { url: session.url }
}

async function rentalCheckout(db, provider, tok) {
  check(typeof tok === 'string' && tok.length >= 16 && tok.length <= 64, 'Lien invalide.', 400)
  const embedded = !!provider.publishableKey
  const info = db.transaction(() => {
    const row = db.one('SELECT * FROM rentals WHERE token=?', tok)
    check(row, 'Dossier introuvable.', 404)
    const r = JSON.parse(row.body)
    check(
      row.status === 'due' && r.method === 'card' && row.expires > db.now(),
      'Paiement par carte indisponible pour ce dossier.',
      409,
    )
    const dueAmount = (r.upfront || r.total) - (r.paid || 0)
    check(dueAmount >= 50, 'Montant inférieur au minimum accepté par carte (0.50 CHF).', 409)
    const existing = db.one(
      'SELECT session,url FROM rental_checkout WHERE rental=? AND version=? AND amount=? AND expires>? ORDER BY created DESC LIMIT 1',
      row.id,
      row.version,
      dueAmount,
      db.now() + 60000,
    )
    if (existing?.url) return { url: existing.url }
    if (!existing?.session) {
      check(
        row.expires - db.now() > 1810000,
        'Délai de paiement trop court. Contactez RecyTech pour prolonger l’échéance.',
        409,
      )
    }
    return {
      id: row.id,
      ref: r.ref || 'L-' + row.id,
      session: existing?.session || null,
      version: row.version,
      expires: row.expires,
      dueAmount,
      email: r.contact?.email || undefined,
    }
  })
  if (info.url) return { url: info.url }
  if (info.session && embedded) {
    const existing = await provider.stripe.checkout.sessions.retrieve(info.session)
    if (existing.status === 'complete') return { complete: true }
    if (
      existing.status === 'open' &&
      (!existing.ui_mode || existing.ui_mode === 'elements') &&
      existing.client_secret
    ) {
      return { clientSecret: existing.client_secret }
    }
  }
  check(
    info.expires - db.now() > 1810000,
    'Délai de paiement trop court. Contactez RecyTech pour prolonger l’échéance.',
    409,
  )
  const ref = info.ref
  const back = provider.origin + '/#devis/' + encodeURIComponent(tok)
  const expiresAt = Math.min(Math.floor(info.expires / 1000), Math.floor(db.now() / 1000) + 86000)
  const session = await provider.stripe.checkout.sessions.create(
    {
      mode: 'payment',
      allowed_payment_method_types: ['card'],
      client_reference_id: ref,
      expires_at: expiresAt,
      locale: 'fr',
      ...stripeCheckoutOpts,
      ...(info.email ? { customer_email: info.email } : {}),
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: 'chf',
            unit_amount: info.dueAmount,
            product_data: { name: 'RecyTech · Location ' + ref },
          },
        },
      ],
      ...(embedded
        ? { ui_mode: 'elements', return_url: back }
        : { ...stripeHostedBrand, success_url: back, cancel_url: back }),
    },
    {
      idempotencyKey:
        'recytech-rental-v4-' +
        (embedded ? 'elements-' : '') +
        ref +
        '-v' +
        info.version +
        '-' +
        info.dueAmount +
        '-' +
        Math.floor(expiresAt / 3600),
    },
  )
  if (embedded) {
    check(
      typeof session.client_secret === 'string' && session.client_secret.includes('_secret_'),
      'Paiement indisponible.',
      502,
    )
  } else {
    check(session.url?.startsWith('https://checkout.stripe.com/'), 'Paiement indisponible.', 502)
  }
  db.transaction(() => {
    check(
      db.one("SELECT 1 FROM rentals WHERE id=? AND status='due' AND expires>?", info.id, db.now()),
      'Réservation indisponible.',
      409,
    )
    db.run(
      'INSERT OR REPLACE INTO rental_checkout(session,rental,url,amount,version,expires,created) VALUES(?,?,?,?,?,?,?)',
      session.id,
      info.id,
      embedded ? '' : session.url,
      info.dueAmount,
      info.version,
      expiresAt * 1000,
      db.now(),
    )
  })
  return embedded ? { clientSecret: session.client_secret } : { url: session.url }
}

async function stripeFee(provider, session) {
  if (!session?.payment_intent || typeof provider?.stripe?.paymentIntents?.retrieve !== 'function')
    return null
  try {
    const pi = await provider.stripe.paymentIntents.retrieve(session.payment_intent, {
      expand: ['latest_charge.balance_transaction'],
    })
    const bt = pi?.latest_charge?.balance_transaction
    if (
      bt &&
      typeof bt === 'object' &&
      Number.isSafeInteger(bt.fee) &&
      bt.fee >= 0 &&
      (!bt.currency || String(bt.currency).toLowerCase() === 'chf')
    )
      return bt.fee
  } catch {}
  return null
}

function settleWebhook(db, provider, event, s, fee) {
  db.transaction(() => {
    if (db.one('SELECT 1 FROM stripe_events WHERE id=?', event.id)) return
    const row = db.one(
      `SELECT o.*,a.state,a.id attempt,a.amount attemptAmount,a.method attemptMethod FROM checkout c JOIN attempts a ON a.id=c.attempt JOIN orders o ON o.id=a.sale WHERE c.session=?`,
      s.id,
    )
    if (!row && db.one("SELECT 1 FROM sqlite_master WHERE name='rental_checkout'")) {
      const rrow = db.one(
        "SELECT c.*, json_extract(r.body,'$.ref') ref FROM rental_checkout c JOIN rentals r ON r.id=c.rental WHERE c.session=?",
        s.id,
      )
      if (rrow) {
        const expectedRef = rrow.ref || 'L-' + rrow.rental
        let decision = 'review'
        if (
          s.payment_status === 'paid' &&
          s.mode === 'payment' &&
          s.currency === 'chf' &&
          s.amount_total === rrow.amount &&
          s.client_reference_id === expectedRef &&
          event.livemode === provider.live
        ) {
          decision = require('./rentals.cjs').settleOnline(
            db,
            rrow.rental,
            'card',
            rrow.amount,
            s.id,
            { origin: provider.origin, external: true, ...(fee != null ? { fee } : {}) },
          )
        }
        db.run('INSERT INTO stripe_events VALUES(?,?,?,?)', event.id, s.id, decision, db.now())
        db.event('stripe', 'rental-' + decision, rrow.rental)
        return
      }
    }
    check(row, 'Session non rapprochée.', 409)
    let decision = 'review'
    if (
      s.payment_status === 'paid' &&
      s.mode === 'payment' &&
      s.currency === 'chf' &&
      s.amount_total === row.attemptAmount &&
      s.client_reference_id === row.ref &&
      row.attemptMethod === 'card' &&
      event.livemode === provider.live
    ) {
      const resolutions = require('./payment-resolution.cjs')
      resolutions.receipt(db, row.attempt, row.attemptAmount)
      if (['paid', 'refunded'].includes(row.state)) decision = 'duplicate'
      else if (row.state === 'due' && row.method === 'card' && row.payment === 'due' && !row.cancelled && row.expires > db.now()) {
        operate(db, 'stripe', { action: 'paid', version: row.version, ref: row.ref })
        if (fee != null) {
          db.run(
            'CREATE TABLE IF NOT EXISTS order_stripe_fees(sale INTEGER PRIMARY KEY REFERENCES orders ON DELETE CASCADE,cents INTEGER NOT NULL) STRICT',
          )
          db.run('INSERT OR REPLACE INTO order_stripe_fees(sale,cents) VALUES(?,?)', row.id, fee)
        }
        decision = 'paid'
        db.run("UPDATE stripe_events SET decision='resolved' WHERE session=? AND decision='review'", s.id)
      } else {
        resolutions.markLate(db, row, row.attempt, row.attemptAmount)
      }
    }
    db.run('INSERT INTO stripe_events VALUES(?,?,?,?)', event.id, s.id, decision, db.now())
    db.event('stripe', decision, row.id)
  })
}

function webhook(db, provider, raw, signature) {
  let event
  try {
    event = provider.stripe.webhooks.constructEvent(raw, signature, provider.secret)
  } catch {
    check(false, 'Signature invalide.', 400)
  }
  if (event.type !== 'checkout.session.completed') return
  const s = event.data.object
  if (
    s.payment_status === 'paid' &&
    s.payment_intent &&
    typeof provider?.stripe?.paymentIntents?.retrieve === 'function'
  ) {
    return stripeFee(provider, s).then((fee) => settleWebhook(db, provider, event, s, fee))
  }
  settleWebhook(db, provider, event, s, null)
}

async function sendNext(db, provider) {
  const safety = require('./mail-safety.cjs')
  const lease = token()
  const msg = db.transaction(() => {
    if (!db.one("SELECT 1 FROM sqlite_master WHERE name='delivery'")) return null
    const row = db.one(
      `SELECT m.*,o.ref,o.contact FROM delivery d JOIN mail m ON d.id=m.id JOIN orders o ON o.id=m.sale
       WHERE d.sent IS NULL AND d.due<=? AND d.tries<8 AND NOT EXISTS(SELECT 1 FROM mail_active a WHERE a.id=m.id) ORDER BY d.due LIMIT 1`,
      db.now(),
    )
    if (!row || !safety.maySend(db, row)) return
    db.run(
      'UPDATE delivery SET tries=tries+1,due=?,lease=? WHERE id=?',
      db.now() + 300000,
      lease,
      row.id,
    )
    if (row.kind === 'request') {
      const key = issue(db, row.ref, row.recipient)
      if (!key) {
        db.run('UPDATE delivery SET due=NULL,lease=NULL WHERE id=?', row.id)
        return
      }
      row.subject = 'Accéder à la commande ' + row.ref
      row.body =
        'Lien personnel à usage unique valable 15 minutes\n' + provider.origin + '/#acces/' + key
    }
    return row
  })
  if (!msg) {
    const rmsg = db.transaction(() => {
      if (!db.one("SELECT 1 FROM sqlite_master WHERE name='rental_mail_delivery'")) return null
      const row = db.one(
        `SELECT m.id,m.recipient,m.subject,m.body FROM rental_mail_delivery d JOIN rental_mail m ON d.id=m.id
         WHERE d.sent IS NULL AND d.due<=? AND d.tries<8 ORDER BY d.due LIMIT 1`,
        db.now(),
      )
      if (!row) return null
      db.run(
        'UPDATE rental_mail_delivery SET tries=tries+1,due=?,lease=? WHERE id=?',
        db.now() + 300000,
        lease,
        row.id,
      )
      return row
    })
    if (!rmsg) return
    try {
      check(
        /^[^\s<>,;@"\\]+@[^\s<>,;@"\\]+$/.test(rmsg.recipient) && !/[\r\n]/.test(rmsg.subject),
      )
      const name = require('./notifications.cjs').options(db).fromName
      const refMatch = String(rmsg.subject || '').match(/L-[A-Z0-9]+/)
      const html = require('./email-layout.cjs').renderHtml(
        db,
        { ...rmsg, kind: 'rental', ref: refMatch ? refMatch[0] : '' },
        provider.origin,
      )
      await provider.transport.sendMail({
        from: name ? { name, address: provider.from } : provider.from,
        to: { address: rmsg.recipient },
        subject: rmsg.subject,
        text: rmsg.body,
        html,
      })
      db.transaction(() => {
        db.run(
          'UPDATE rental_mail_delivery SET sent=?,due=NULL,lease=NULL WHERE id=? AND lease=?',
          db.now(),
          rmsg.id,
          lease,
        )
        db.event('smtp', 'rental-sent', rmsg.id)
      })
    } catch {
      db.event('smtp', 'rental-failed', rmsg.id)
    }
    return
  }
  try {
    check(/^[^\s<>,;@"\\]+@[^\s<>,;@"\\]+$/.test(msg.recipient) && !/[\r\n]/.test(msg.subject))
    const name = require('./notifications.cjs').options(db).fromName
    const attachments = await require('./order-files.cjs').files(db, msg.id)
    const html = require('./email-layout.cjs').renderHtml(db, msg, provider.origin)
    // Attachment generation yields to other requests. Recheck the lease and recipient
    // under the write lock immediately before handing the message to SMTP.
    const ready = db.transaction(() => {
      if (!db.one('SELECT 1 FROM delivery WHERE id=? AND lease=? AND sent IS NULL', msg.id, lease)) return false
      if (!safety.maySend(db, msg)) return false
      db.run('INSERT INTO mail_active VALUES(?,?)', msg.id, lease)
      return true
    })
    if (!ready) return
    const result = await provider.transport.sendMail({
      from: name ? { name, address: provider.from } : provider.from,
      to: { address: msg.recipient },
      subject: msg.subject,
      text: msg.body,
      html, attachments,
    })
    check(result.accepted?.length === 1)
    db.run('UPDATE delivery SET sent=?,lease=NULL WHERE id=? AND lease=?', db.now(), msg.id, lease)
  } finally {
    db.transaction(() => {
      db.run('DELETE FROM mail_active WHERE id=? AND lease=?', msg.id, lease)
      db.run('UPDATE delivery SET lease=NULL WHERE id=? AND lease=?', msg.id, lease)
    })
  }
}
module.exports = { prepareNotices, prepare, checkout, rentalCheckout, webhook, sendNext }
