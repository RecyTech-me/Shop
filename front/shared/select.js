// Progressive enhancement for single-choice fields, including dynamically added ones.
;(() => {
  if (typeof HTMLElement === 'undefined' || !HTMLElement.prototype.showPopover) return
  const icons = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    sort: '<path d="M7 4v16m-4-4 4 4 4-4M17 20V4m-4 4 4-4 4 4"/>',
    pay: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1"/>',
  }
  const svg = (path) => '<svg aria-hidden="true" viewBox="0 0 24 24">' + path + '</svg>'
  const fields = new WeakMap()
  let active = null,
    seq = 0
  function dismiss() {
    if (!active) return
    const { panel, trigger } = active
    active = null
    trigger.setAttribute('aria-expanded', 'false')
    trigger.removeAttribute('aria-activedescendant')
    trigger.removeAttribute('aria-controls')
    panel.remove()
  }
  function place() {
    if (!active) return
    const { trigger, panel } = active,
      r = trigger.getBoundingClientRect()
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) return dismiss()
    const width = Math.min(innerWidth - 24, Math.max(228, r.width))
    panel.style.width = width + 'px'
    panel.style.left = Math.max(12, Math.min(r.left, innerWidth - width - 12)) + 'px'
    const below = innerHeight - r.bottom - 18,
      above = r.top - 18
    const up = below < Math.min(300, panel.scrollHeight) && above > below
    panel.style.maxHeight = Math.max(60, Math.min(340, up ? above : below)) + 'px'
    panel.style.top = (up ? r.top - panel.offsetHeight - 7 : r.bottom + 7) + 'px'
  }
  function highlight(option) {
    if (!option || !active) return
    const { panel, trigger } = active
    panel.querySelector('.rt-current')?.classList.remove('rt-current')
    option.classList.add('rt-current')
    trigger.setAttribute('aria-activedescendant', option.id)
    option.scrollIntoView({ block: 'nearest' })
  }
  function show(field, last = false) {
    dismiss()
    const { select, trigger, id } = field
    if (select.matches(':disabled')) return
    const panel = document.createElement('div')
    panel.className = 'rt-list'
    panel.popover = 'manual'
    panel.id = select.dataset.panel || id + '-list'
    panel.setAttribute('role', 'listbox')
    panel.setAttribute('aria-label', field.label)
    for (const option of select.options) {
      if (option.hidden) continue
      const b = document.createElement('button')
      b.type = 'button'
      b.tabIndex = -1
      b.className = 'rt-option'
      b.textContent = option.label
      b.id = id + '-' + option.index
      b.disabled = option.matches(':disabled')
      b.setAttribute('role', 'option')
      b.setAttribute('aria-selected', String(option.selected))
      b.onmousedown = (e) => e.preventDefault()
      b.onclick = () => {
        dismiss()
        trigger.focus({ preventScroll: true })
        if (option.selected) return
        select.selectedIndex = option.index
        select.dispatchEvent(new Event('input', { bubbles: true }))
        select.dispatchEvent(new Event('change', { bubbles: true }))
        field.sync()
      }
      panel.append(b)
    }
    const choices = [...panel.children].filter((b) => !b.disabled)
    if (!choices.length) return
    active = { ...field, panel, choices, query: '', typed: 0 }
    ;(trigger.closest('dialog') || document.body).append(panel)
    panel.showPopover()
    trigger.setAttribute('aria-expanded', 'true')
    trigger.setAttribute('aria-controls', panel.id)
    place()
    highlight(
      last
        ? choices.at(-1)
        : choices.find((b) => b.getAttribute('aria-selected') === 'true') || choices[0],
    )
  }
  function enhance(select) {
    if (fields.has(select) || select.multiple || select.size > 1) return
    const wrapper = document.createElement('span'),
      trigger = document.createElement('button')
    const id = 'rt-field-' + ++seq
    const label =
      select.getAttribute('aria-label') || select.labels?.[0]?.firstChild?.textContent.trim() || 'Choix'
    wrapper.className = 'rt-select'
    trigger.type = 'button'
    trigger.className = 'rt-trigger'
    trigger.id = select.dataset.trigger || id
    trigger.setAttribute('role', 'combobox')
    trigger.setAttribute('aria-expanded', 'false')
    trigger.setAttribute('aria-label', label)
    trigger.setAttribute('aria-haspopup', 'listbox')
    const icon = select.dataset.icon || { productType: 'grid', salePay: 'pay' }[select.id] || 'list'
    trigger.innerHTML =
      svg(icons[icon] || icons.list) + '<span></span>' + svg('<path d="m6 9 6 6 6-6"/>')
    const caption = trigger.querySelector('span')
    if (select.dataset.caption) caption.id = select.dataset.caption
    select.before(wrapper)
    wrapper.append(select, trigger)
    select.classList.add('rt-native')
    select.tabIndex = -1
    select.setAttribute('aria-hidden', 'true')
    const field = {
      select,
      trigger,
      id,
      label,
      sync() {
        const value = select.selectedOptions[0]?.label || 'Choisir'
        if (caption.textContent !== value) caption.textContent = value
        trigger.title = value
        if (trigger.disabled !== select.matches(':disabled'))
          trigger.disabled = select.matches(':disabled')
        trigger.classList.toggle(
          'rt-filtered',
          select.hasAttribute('data-filter') && !!select.selectedIndex,
        )
        trigger.setAttribute('aria-required', String(select.required))
      },
    }
    fields.set(select, field)
    field.sync()
    select.addEventListener('focus', () => trigger.focus())
    select.addEventListener('change', field.sync)
    trigger.onclick = () => (active?.trigger === trigger ? dismiss() : show(field))
    trigger.onkeydown = (e) => {
      const opened = active?.trigger === trigger
      if (e.key === 'Tab') {
        dismiss()
        return
      }
      if (e.key === 'Escape' && opened) {
        e.preventDefault()
        e.stopPropagation()
        dismiss()
        return
      }
      if (!opened && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault()
        show(field, e.key === 'ArrowUp')
        return
      }
      if (!opened) return
      const { choices } = active,
        index = choices.findIndex((b) => b.classList.contains('rt-current'))
      const next = {
        Home: 0,
        End: choices.length - 1,
        ArrowDown: (index + 1) % choices.length,
        ArrowUp: (index + choices.length - 1) % choices.length,
      }
      if (Object.hasOwn(next, e.key)) {
        e.preventDefault()
        highlight(choices[next[e.key]])
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        choices[index]?.click()
      } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault()
        const now = Date.now()
        active.query = (now - active.typed < 700 ? active.query : '') + e.key.toLowerCase()
        active.typed = now
        highlight(choices.find((b) => b.textContent.toLowerCase().startsWith(active.query)))
      }
    }
  }
  function refresh() {
    if (active && !active.trigger.isConnected) dismiss()
    for (const select of document.querySelectorAll('select')) {
      enhance(select)
      fields.get(select)?.sync()
    }
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (active && !active.trigger.contains(e.target) && !active.panel.contains(e.target)) dismiss()
    },
    true,
  )
  document.addEventListener('focusin', (e) => {
    if (active && active.trigger !== e.target && !active.panel.contains(e.target)) dismiss()
  })
  document.addEventListener('close', dismiss, true)
  document.addEventListener('reset', () => queueMicrotask(refresh), true)
  window.addEventListener('hashchange', dismiss)
  window.addEventListener('resize', place)
  window.addEventListener(
    'scroll',
    (e) => {
      if (active && e.target !== active.panel) place()
    },
    true,
  )
  new MutationObserver(refresh).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['selected', 'required', 'disabled'],
  })
  refresh()
})()
