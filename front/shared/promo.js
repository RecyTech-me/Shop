function showPromo(prefix, promo) {
  $(prefix + 'PromoRow').hidden = !promo
  $(prefix + 'PromoLabel').textContent = promo ? 'Code ' + promo.code : ''
  $(prefix + 'PromoAmount').textContent = promo ? '−' + format(promo.cents / 100) : ''
}

function promoControl(prefix, getLines, refresh, lookup, load) {
  let applied = null
  const input = $(prefix + 'Code'),
    toggle = $(prefix + 'Toggle'),
    panel = $(prefix + 'Panel'),
    status = $(prefix + 'Message')
  function display() {
    showPromo(prefix, applied)
    toggle.hidden = !!applied || !panel.hidden
    $(prefix + 'Remove').hidden = !applied
  }
  function reset(message = '') {
    applied = null
    input.value = ''
    status.textContent = message
    panel.hidden = true
    display()
  }
  function validate() {
    if (!applied) return true
    const next = offer(applied.code, getLines(), lookup)
    if (next.error) {
      reset('Code retiré. ' + next.error)
      return false
    }
    applied = next
    display()
    return true
  }
  async function apply() {
    if (load) {
      const code = input.value
      try {
        await load(code)
      } catch (error) {
        if (input.value === code) status.textContent = error.message
        return
      }
      if (input.value !== code) return
    }
    const result = offer(input.value, getLines(), lookup)
    if (result.error) {
      status.textContent = result.error
      input.focus()
      return
    }
    applied = result
    status.textContent = ''
    panel.hidden = true
    display()
    refresh()
    $(prefix + 'Remove').focus({ preventScroll: true })
  }
  toggle.onclick = () => {
    panel.hidden = false
    display()
    input.focus()
  }
  $(prefix + 'Apply').onclick = apply
  $(prefix + 'Remove').onclick = () => {
    reset()
    refresh()
    toggle.focus({ preventScroll: true })
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      apply()
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      reset()
      toggle.focus()
    }
  }
  return {
    get current() {
      return applied
    },
    validate,
    reset,
  }
}
