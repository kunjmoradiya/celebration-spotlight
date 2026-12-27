/* The public wall never requests an owner's private list. Code access is POST-only. */
(() => {
  'use strict'
  const byId = id => document.getElementById(id)
  const api = (path, data) => window.Memory.api(path, data)
  const codePage = location.pathname.replace(/\/$/, '') === '/private-memory'
  const offline = location.protocol === 'file:'
  const invalid = 'Invalid access code. Please check your code and try again.'
  const symbols = ['✦', '♡', '❀', '✧', '★', '❦', '☀', '✴']
  const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
  const prettyDate = day => {
    const d = new Date(day + 'T00:00:00Z')
    return Number.isFinite(d.getTime()) ? dateFormat.format(d) : day
  }
  const node = (tag, style, value) => {
    const el = document.createElement(tag)
    if (style) el.className = style
    if (value != null) el.textContent = value
    return el
  }
  function action(label, listener, css = '') {
    const el = node('button', css, label)
    el.type = 'button'
    el.addEventListener('click', async () => {
      try { await listener() }
      catch (error) {
        const out = byId('box')?.open ? byId('err') : byId('mwFeedback')
        if (out) out.textContent = error.message || 'Unable to complete your request. Please try again.'
      }
    })
    return el
  }
  let currentPage = 1, request = 0, searchTimer, viewerRequest = 0
  const theme = m => Math.max(0, window.Memory.categories.indexOf(m.category))
  function badge(m) {
    const mark = node('span', 'mw-mark', symbols[theme(m)])
    mark.setAttribute('aria-hidden', 'true')
    const label = node('span', 'mw-category')
    label.append(mark, document.createTextNode(m.category))
    return label
  }
  function asset(m, file, full, index) {
    const isVideo = file.type.startsWith('video/')
    const item = node(isVideo ? 'video' : 'img', 'mw-asset')
    if (isVideo) {
      item.controls = full
      item.playsInline = true
      item.preload = 'metadata'
      item.setAttribute('aria-label', 'Video ' + (index + 1) + ' for ' + m.person)
      if (!full) item.muted = true
    } else {
      item.alt = full ? m.person + ' · Photo ' + (index + 1) : ''
      item.loading = full ? 'eager' : 'lazy'
      item.decoding = 'async'
    }
    item.addEventListener('error', () => {
      item.replaceWith(node('span', 'mw-missing', 'Media unavailable'))
    }, { once: true })
    item.src = window.Memory.media(m.id, file.n)
    return item
  }
  function card(m) {
    const el = action('', () => view(m.id), 'mw-card')
    el.dataset.template = theme(m)
    el.setAttribute('aria-label', 'Read ' + m.title + ' for ' + m.person)
    const cover = node('span', 'mw-cover')
    const lead = m.media.find(f => f.type.startsWith('image/')) || m.media[0]
    if (lead) cover.append(asset(m, lead, false, m.media.indexOf(lead)))
    else cover.append(node('span', 'mw-monogram', symbols[theme(m)]))
    if (m.media.length > 1) cover.append(node('span', 'mw-count', '+ ' + (m.media.length - 1)))
    else if (lead?.type.startsWith('video/')) cover.append(node('span', 'mw-count', '▶ Video'))
    const caption = node('span', 'mw-caption')
    const top = node('span', 'mw-card-meta')
    top.append(badge(m), node('span', '', prettyDate(m.day)))
    caption.append(top, node('span', 'mw-card-title', m.title), node('span', 'mw-person', 'For ' + m.person),
      node('span', 'mw-excerpt', m.story))
    const foot = node('span', 'mw-card-foot')
    foot.append(node('span', '', 'Shared by ' + m.owner), node('span', 'mw-arrow', '↗'))
    el.append(cover, caption, foot)
    return el
  }
  function gallery(m) {
    const gallery = node('div', 'mw-gallery')
    if (!m.media.length) return gallery
    const holder = node('div', 'mw-stage')
    const controls = node('div', 'mw-slide-controls')
    const position = node('span', 'mw-position')
    position.setAttribute('aria-live', 'polite')
    let current = 0
    function select(i) {
      current = (i + m.media.length) % m.media.length
      holder.querySelector('video')?.pause()
      holder.replaceChildren(asset(m, m.media[current], true, current))
      position.textContent = (current + 1) + ' / ' + m.media.length
    }
    select(0)
    gallery.append(holder)
    if (m.media.length > 1) {
      controls.append(action('← Previous', () => select(current - 1)), position, action('Next →', () => select(current + 1)))
      gallery.append(controls)
    }
    return gallery
  }
  function template(m) {
    const viewer = node('div', 'mw-reader')
    viewer.dataset.template = theme(m)
    const top = node('div', 'mw-reader-top')
    const date = node('span', '', prettyDate(m.day))
    top.append(badge(m), date)
    const body = node('div', 'mw-story')
    body.append(node('h3', '', 'For ' + m.person), node('p', '', m.story), node('div', 'mw-owner', 'Shared by ' + m.owner))
    const tools = node('div', 'mw-reader-tools')
    if (m.mine && !codePage) tools.append(action('Edit memory', () => window.Memory.edit(m.id), 'outline'))
    if (m.privacy === 'public' && !m.mine) tools.append(action('Report memory', () => window.Memory.report(m.id)))
    viewer.append(top, gallery(m), body, tools)
    return viewer
  }
  function disposeMedia(root) {
    root?.querySelectorAll('.mw-reader video').forEach(el => {
      el.pause()
      el.removeAttribute('src')
      el.load()
    })
  }
  async function view(id) {
    const seq = ++viewerRequest
    const m = await api('view', { id })
    if (seq !== viewerRequest) return
    window.Memory.viewDialog(m.title, '')
    byId('content').append(template(m))
    const box = byId('box')
    box.addEventListener('close', () => {
      const reader = box.querySelector('.mw-reader')
      if (reader && !box.open) {
        disposeMedia(reader)
        byId('content').replaceChildren()
        byId('heading').textContent = ''
      }
    }, {once:true})
  }
  function clearFilters() {
    clearTimeout(searchTimer)
    byId('mwSearch').value = ''
    byId('mwFilter').value = ''
    return refresh(1)
  }
  function pageButton(label, page) {
    return action(label, async () => {
      await refresh(page)
      byId('mwFeedback').scrollIntoView({block:'start'})
      byId('mwFeedback').focus({preventScroll:true})
    }, 'outline')
  }
  async function refresh(page = currentPage) {
    if (codePage || offline || !byId('mwGrid')) return
    clearTimeout(searchTimer)
    const seq = ++request
    const feedback = byId('mwFeedback'), items = byId('mwGrid'), pages = byId('mwPages')
    const search = byId('mwSearch').value.trim(), category = byId('mwFilter').value
    items.setAttribute('aria-busy', 'true')
    try {
      const result = await api('wall', {search, category, page})
      if (seq !== request) return
      if (!result.items.length && page > 1) return refresh(1)
      currentPage = result.page
      items.replaceChildren(...result.items.map(card))
      pages.replaceChildren()
      const number = result.total
      feedback.textContent = number ? number.toLocaleString('en-IN') + (number === 1 ? ' public memory' : ' public memories') : ''
      if (!number) {
        const filtered = Boolean(search || category)
        const empty = node('div', 'mw-empty')
        const text = node('div')
        text.append(node('h3', '', filtered ? 'No matching memories' : 'What moment would you keep?'),
          node('p', '', filtered ? 'Try a different name, phrase or category.' : 'Start the wall with a favourite photo and the story behind it.'))
        empty.append(node('span', 'mw-empty-icon', '❀'), text,
          filtered ? action('Clear filters', clearFilters, 'outline') : action('Share a memory', () => window.Memory.edit(), 'outline'))
        items.append(empty)
      }
      if (result.pages > 1) {
        if (currentPage > 1) pages.append(pageButton('← Previous', currentPage - 1))
        pages.append(node('span', '', 'Page ' + currentPage + ' of ' + result.pages))
        if (currentPage < result.pages) pages.append(pageButton('Next →', currentPage + 1))
      }
    } catch (error) {
      if (seq !== request) return
      feedback.textContent = 'The wall could not load. '
      feedback.append(action('Try again', () => refresh(page), 'outline'))
      items.replaceChildren()
      pages.replaceChildren()
    } finally {
      if (seq === request) items.removeAttribute('aria-busy')
    }
  }
  function wall() {
    const root = byId('memoryWall')
    root.innerHTML = `
      <div class="mw-intro">
        <small>✦ &nbsp; Digital Memory Wall</small>
        <h2>Memories That Last <i>Forever</i></h2>
        <p>Preserve your beautiful moments and let your memories live forever.</p>
        <div id="mwActions"></div>
      </div>
      <form class="mw-filters" role="search">
        <input type="search" id="mwSearch" placeholder="Search by name, title or story" aria-label="Search public memories" maxlength="90">
        <select id="mwFilter" aria-label="Filter by memory category"><option value="">All categories</option></select>
        <button class="outline">Search</button>
      </form>
      <div role="status" tabindex="-1" id="mwFeedback"></div>
      <div id="mwGrid"></div>
      <div id="mwPages" aria-label="Memory wall pages"></div>`
    if (offline) {
      root.querySelector('.mw-filters').remove()
      byId('mwFeedback').textContent='Please open the deployed website over HTTPS.'
      return
    }
    const privateLink = node('a', 'mw-link', 'Access a private memory')
    privateLink.href = '/private-memory'
    byId('mwActions').append(action('＋ Add a memory', () => window.Memory.edit(), 'primary'),
      action('My memories', () => window.Memory.mine(), 'outline'), privateLink)
    const filter = byId('mwFilter')
    for (const name of window.Memory.categories) filter.add(new Option(name, name))
    byId('mwSearch').oninput = () => {
      ++request
      clearTimeout(searchTimer)
      searchTimer = setTimeout(() => refresh(1), 450)
    }
    filter.onchange = () => refresh(1)
    root.querySelector('form').onsubmit = e => { e.preventDefault(); refresh(1) }
    return refresh(1)
  }
  function privatePage() {
    document.body.classList.add('private-access')
    document.title = 'Access a Private Memory · Celebration Spotlight'
    const brand = document.querySelector('header .brand')
    if (brand) brand.onclick = () => location.assign('/')
    const access = byId('privateAccess')
    access.hidden = false
    access.innerHTML = `
      <div class="mw-access-panel">
        <span class="mw-seal" aria-hidden="true">❦</span>
        <h1>Access a <i>Private Memory</i></h1>
        <p>Enter the code shared with you by the memory owner.</p>
        <form id="mwAccessForm" method="post" autocomplete="off">
          <label>Enter Private Memory Code
            <input id="mwCode" type="password" required maxlength="180" autocomplete="off" autocapitalize="off" spellcheck="false">
          </label>
          <button type="submit" class="primary">Access Memory</button>
          <div id="mwCodeError" role="alert"></div>
        </form>
      </div>
      <div id="mwPrivateReader" hidden></div>
      <a class="mw-link" href="/#memoryWall">Back to the public wall</a>`
    const panel = access.querySelector('.mw-access-panel')
    const privateReader = byId('mwPrivateReader')
    const input = byId('mwCode')
    const feedback = byId('mwCodeError')
    let sequence = 0, deadline, expiryTimer, checking = false, watch
    async function closeReader(reason = '') {
      ++sequence
      clearTimeout(expiryTimer)
      clearInterval(watch)
      const revoke = !privateReader.hidden
      disposeMedia(privateReader)
      privateReader.replaceChildren()
      privateReader.hidden = true
      panel.hidden = false
      input.value = ''
      feedback.textContent = reason
      if (!revoke) return
      const submit = byId('mwAccessForm').querySelector('button')
      submit.disabled = true
      try { await api('lock', {}) }
      catch { feedback.textContent = 'The viewer is closed. We could not confirm sign-out. Close this browser if you are on a shared device.' }
      finally { submit.disabled = false }
    }
    window.addEventListener('pagehide', () => closeReader())
    const expired = 'This access session has ended. Please request the current code from the owner.'
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && !privateReader.hidden && Date.now() >= deadline) closeReader(expired)
    })
    byId('mwAccessForm').onsubmit = async e => {
      e.preventDefault()
      const seq = ++sequence
      const button = e.currentTarget.querySelector('button')
      button.disabled = true
      feedback.textContent = ''
      try {
        const m = await api('access', { code: input.value.trim() })
        if (seq !== sequence) return
        input.value = ''
        const title = node('h2', '', m.title)
        title.tabIndex = -1
        privateReader.replaceChildren(title, template(m),
          action('Close memory', () => { closeReader(); input.focus() }, 'outline'))
        privateReader.hidden = false
        panel.hidden = true
        deadline = m.grantExpires || Date.now() + 30 * 60000
        expiryTimer = setTimeout(() => closeReader(expired), Math.max(0, deadline - Date.now()))
        // Drop the open viewer when a code is rotated or the owner removes access.
        watch = setInterval(async () => {
          if (checking || document.hidden || seq !== sequence) return
          checking = true
          try {
            const fresh = await api('view', {id: m.id})
            if (seq === sequence && fresh.privacy !== 'private') closeReader(expired)
          } catch {
            if (seq === sequence) closeReader(expired)
          } finally { checking = false }
        }, 30000)
        title.focus()
      } catch (error) {
        if (seq !== sequence) return
        feedback.textContent = /wait|minute|too many|try again later/i.test(error.message)
          ? 'Too many attempts. Please wait before trying again.'
          : error instanceof TypeError ? 'Unable to connect. Please try again.' : invalid
        input.focus()
        input.select()
      } finally { button.disabled = false }
    }
  }
  window.MemoryWall = { init: codePage ? privatePage : wall, refresh, view }
})()
