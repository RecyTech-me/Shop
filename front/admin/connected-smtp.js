function smtpSettings(box, prefs) {
  const config = prefs.smtp
  const section = el('section', '', 'smtp-settings')
  const fields = el('div', '', 'co-fields')
  const host = accountFields(fields, 'Serveur SMTP', 'text', config.host)
  const port = accountFields(fields, 'Port', 'number', config.port)
  port.min = 1
  port.max = 65535
  port.parentElement.className = ''
  const security = el('label', 'Sécurité'),
    tls = el('select')
  tls.add(new Option('STARTTLS', 'STARTTLS'))
  tls.add(new Option('TLS', 'TLS'))
  tls.value = config.tls
  security.append(tls)
  fields.append(security)
  const user = accountFields(fields, 'Identifiant SMTP', 'text', config.user)
  const password = accountFields(fields, 'Mot de passe SMTP', 'password')
  password.autocomplete = 'new-password'
  password.required = false
  password.placeholder = 'Vide pour conserver l’actuel'
  password.maxLength = 1024
  const from = accountFields(fields, 'Adresse d’expédition', 'email', config.from)
  const status = el('p', '', 'smtp-status')
  status.setAttribute('role', 'status')
  const controls = el('div', '', 'smtp-actions')
  const test = button('Tester la connexion', () => submit('test'))
  const save = button('Vérifier et enregistrer', () => submit('save'), 'basket-save')
  controls.append(test, save)
  section.append(
    el('h3', 'Serveur SMTP'),
    el(
      'p',
      'Un changement de serveur, de port, de sécurité ou d’identifiant demande le mot de passe. Le test vérifie la connexion sans envoyer de message.',
    ),
    fields,
    controls,
    status,
  )
  box.append(section)
  fields.oninput = () => {
    status.textContent = ''
  }
  async function submit(action) {
    if (busy) return
    for (const field of [host, port, user, password, from]) if (!field.reportValidity()) return
    busy = true
    const inputs = [host, port, tls, user, password, from, test, save]
    for (const field of inputs) field.disabled = true
    status.textContent = 'Vérification en cours…'
    status.classList.remove('smtp-error')
    try {
      const response = await fetch('/api/admin/smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          host: host.value.trim(),
          port: port.valueAsNumber,
          tls: tls.value,
          user: user.value.trim(),
          password: password.value,
          from: from.value.trim(),
          revision: config.revision,
        }),
      })
      if (response.status === 401) return lock('Session expirée. Reconnectez-vous.')
      const result = await response.json()
      if (!response.ok) throw Error(result.error || 'Échec de la vérification.')
      if (action === 'save') {
        Object.assign(config, result.smtp)
        prefs.from = config.from
        password.value = ''
        const sender = $('currentSender')
        if (sender) sender.textContent = 'Envoi actif via ' + prefs.from
        showNotice('Paramètres SMTP enregistrés.')
      }
      status.textContent =
        action === 'save'
          ? 'Connexion vérifiée et paramètres enregistrés.'
          : 'Connexion et authentification réussies. Aucun message envoyé.'
    } catch (err) {
      status.classList.add('smtp-error')
      status.textContent = err instanceof TypeError ? 'Serveur inaccessible. Réessayez.' : err.message
    } finally {
      busy = false
      for (const field of inputs) field.disabled = false
    }
  }
}
