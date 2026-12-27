(() => {
  'use strict'

  const contentPane = () => document.getElementById('content')
  const escapeText = value => String(value ?? '').replace(/[&<>"']/g, ch =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch])
  const count = value => Number(value).toLocaleString('en-IN')
  const price = value => '₹' + count(value)
  const storage = bytes => {
    let size = Number(bytes)
    let unit = 0
    while (size >= 1024 && unit < 4) { size /= 1024; unit++ }
    return size.toLocaleString('en-IN', {maximumFractionDigits: 2}) + ' ' + ['B','KB','MB','GB','TB'][unit]
  }
  const button = (label, action, id = 0, style = 'outline') =>
    `<button type="button" class="${style}" data-memory-action="${action}" data-key="${Number(id)}">${label}</button>`

  function summary(data) {
    const figures = [
      ['Public memories', count(data.public)], ['Private memories', count(data.private)],
      ['Paid memories', count(data.paid)], ['Memory revenue', price(data.revenue)],
      ['Active private', count(data.active)], ['Expired', count(data.expired)],
      ['Reported', count(data.reported)], ['Storage used', storage(data.bytes)]
    ]
    return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,155px),1fr));gap:10px;margin:16px 0">
      ${figures.map(([label, value]) => `<div class="panel" style="margin:0"><small>${label}</small>
        <strong style="font:600 23px Georgia,serif">${value}</strong></div>`).join('')}</div>`
  }

  function packageCard(item) {
    return `<div class="panel">
      <div class="row"><strong>${escapeText(item.name)}</strong>
        <span class="chip ${item.enabled ? 'live' : ''}">${item.enabled ? 'Available' : 'Disabled'}</span></div>
      <p>${price(item.price)} · ${count(item.days)} days · ${item.renewable ? 'Renewable' : 'No renewal'}</p>
      <p>${count(item.mb)} MB · ${count(item.photos)} photos · ${count(item.videos)} videos</p>
      ${button('Edit package','edit',item.id)}</div>`
  }

  function reportCard(item) {
    return `<div class="panel">
      <div class="row"><strong>${escapeText(item.title)}</strong><span class="chip">${item.hidden ? 'Hidden' : 'Public'}</span></div>
      <p>${count(item.count)} ${+item.count === 1 ? 'report' : 'reports'} · ${escapeText(item.reason)}</p>
      <div class="market-tools">
        ${item.hidden ? button('Restore to wall','restore',item.id) :
            button('View memory','view',item.id) + button('Hide from wall','hide',item.id)}
        ${item.hidden ? '' : button('Dismiss reports','dismiss',item.id)}
      </div></div>`
  }

  function editPackage(item) {
    const inputs = [
      ['price', 'Price in INR', 1, 100000], ['days', 'Access in days', 1, 3650],
      ['mb', 'Total storage in MB (up to 16)', 1, 16], ['photos', 'Maximum photos', 1, 30],
      ['videos', 'Maximum videos', 0, 5]
    ]
    sheet(item.id ? 'Edit package' : 'New private package',
      `<form>
        <label>Package name<input name="name" required maxlength="50" value="${escapeText(item.name)}"></label>
        <div class="pair">${inputs.map(([key, label, min, max]) =>
          `<label>${label}<input type="number" name="${key}" step="1" min="${min}" max="${max}" required
            placeholder="${min}–${max}" value="${escapeText(item[key])}"></label>`).join('')}</div>
        <label><input type="checkbox" name="renewable" ${item.renewable ? 'checked' : ''}>Allow renewals</label><br>
        <label><input type="checkbox" name="enabled" ${item.enabled ? 'checked' : ''}>Offer this package for new memories</label>
        <div class="row"><button type="submit" class="primary">Save package</button>${button('Cancel','cancel')}</div>
      </form>`,
      async fields => {
        const payload = {id: Number(item.id), name: fields.name.trim(), renewable: !!fields.renewable, enabled: !!fields.enabled}
        if (!payload.name) throw Error('Enter a package name.')
        for (const [key] of inputs) payload[key] = Number(fields[key])
        await window.Memory.api('package', payload)
        await showAdmin('Package saved.')
      })
    contentPane().querySelector('[data-memory-action="cancel"]').onclick = () => showAdmin()
  }

  async function showAdmin(message = '', focusReports = false) {
    try {
      const {stats, packages, reports} = await window.Memory.api('admin', {})
      sheet('Memory management', `<div id="memoryAdminPanel">
        ${message ? '<div class="summary" role="status">' + escapeText(message) + '</div>' : ''}
        ${summary(stats)}
        <div class="row"><h3>Private packages</h3>${button('Add package','add',0,'primary')}</div>
        <div class="pair">${packages.map(packageCard).join('') || '<p>No packages yet.</p>'}</div>
        <h3 id="memoryReportHeading" tabindex="-1">Reported memories</h3>
        ${reports.map(reportCard).join('') || '<p>No reports to review.</p>'}
        <div class="market-tools">${button('Refresh','refresh')}${button('Dashboard','dashboard')}</div>
      </div>`)
      if (focusReports) document.getElementById('memoryReportHeading').focus()
      const panel = document.getElementById('memoryAdminPanel')
      panel.onclick = async event => {
        const control = event.target.closest('button[data-memory-action]')
        if (!control || control.disabled) return
        const action = control.dataset.memoryAction
        const id = Number(control.dataset.key)
        control.disabled = true
        try {
          if (action === 'dashboard') return await dashboard()
          if (action === 'refresh') return await showAdmin()
          if (action === 'add') return editPackage({id:0, enabled:true})
          if (action === 'edit') return editPackage(packages.find(pkg => Number(pkg.id) === id))
          const item = reports.find(report => Number(report.id) === id)
          if (!item) throw Error('Refresh the reports and try again.')
          if (action === 'view' && !item.hidden) {
            await window.MemoryWall.view(id)
            if (!panel.isConnected) {
              const back = document.createElement('button')
              back.type = 'button'
              back.className = 'wide'
              back.textContent = 'Back to reports'
              back.onclick = () => showAdmin('', true)
              contentPane().prepend(back)
            }
            return
          }
          const prompts = {hide:'Hide this memory from the public wall?', restore:'Make this memory visible to everyone again?', dismiss:'Dismiss all reports for this memory?'}
          if (!Object.hasOwn(prompts, action) || !window.confirm(prompts[action])) return
          await window.Memory.api('moderate', {id, action})
          await showAdmin('Moderation saved.', true)
          await window.MemoryWall.refresh()
        } catch (e) {
          error(e)
        } finally {
          control.disabled = false
        }
      }
    } catch (e) {
      error(e)
    }
  }

  window.memoryAdmin = () => showAdmin()
})()
