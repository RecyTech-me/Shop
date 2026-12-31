function askDecision(title, action, { message = '', danger = false, cancel = 'Annuler', copy } = {}) {
  const dialog = document.createElement('dialog')
  dialog.className = 'decision'
  dialog.setAttribute('aria-labelledby', 'decisionTitle')
  dialog.innerHTML = `<h2 id="decisionTitle"></h2>
    <p id="decisionMessage"></p>
    <div class="decision-actions">
      <button type="button" class="decision-cancel" autofocus></button>
      <button type="button" class="decision-accept"></button>
    </div>`
  dialog.querySelector('h2').textContent = title
  const detail = dialog.querySelector('p')
  detail.textContent = message
  detail.hidden = !message
  if (message) dialog.setAttribute('aria-describedby', detail.id)
  const back = dialog.querySelector('.decision-cancel')
  const accept = dialog.querySelector('.decision-accept')
  back.textContent = cancel
  back.onclick = () => dialog.close()
  accept.textContent = action
  accept.classList.toggle('danger', danger)
  accept.onclick = () => dialog.close('accept')
  if (copy) {
    const field = document.createElement('input')
    field.readOnly = true
    field.value = copy
    field.setAttribute('aria-label', title)
    field.onfocus = () => field.select()
    field.autofocus = true
    detail.after(field)
    back.remove()
  }
  const dismiss = () => dialog.close()
  return new Promise((resolve) => {
    dialog.onclose = () => {
      window.removeEventListener('hashchange', dismiss)
      dialog.remove()
      resolve(dialog.returnValue === 'accept')
    }
    window.addEventListener('hashchange', dismiss)
    document.body.append(dialog)
    dialog.showModal()
  })
}
