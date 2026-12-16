// Ecran d'accueil ORVION : icones deplacables, dock (favoris), Store avec installation.
import { saveLayout } from './supabase.js'

const GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4ZM13 15.5A3.5 3.5 0 1 1 16.5 12 3.5 3.5 0 0 1 13 15.5Z" transform="translate(-1 0)"/></svg>'

export const APPS = {
  store: { name: 'Store', img: '/appstore.jpg', system: true },
  settings: { name: 'Réglages', gear: true, system: true },
  orbit: {
    name: "L'Orbit",
    img: '/orbit.svg',
    cls: 'orbit',
    sub: 'Maison de nuit · New Santos',
    desc: "L'espace tablette de L'Orbit : soirées, carte, calendrier et cartes membres.",
    category: 'Divertissement',
    size: '4,2 Mo',
  },
}

const DOCK_MAX = 6
const DEFAULT_LAYOUT = { grid: ['settings'], dock: ['store'] }
const INSTALL_MS = 6000

const $ = (s, r = document) => r.querySelector(s)
const gridEl = $('#grid')
const dockEl = $('#dock')
const home = $('#home')

let layout = structuredClone(DEFAULT_LAYOUT)
let owner = ''
let onLaunch = () => {}
const installing = new Map() // id -> { raf, p }
const nodes = new Map() // id -> element de l'ecran d'accueil

/* ---------------- Disposition ---------------- */
function sanitize(l) {
  const seen = new Set()
  const keep = (arr) => (Array.isArray(arr) ? arr : []).filter((id) => APPS[id] && !seen.has(id) && seen.add(id))
  const out = { grid: [], dock: [] }
  out.dock = keep(l?.dock).slice(0, DOCK_MAX)
  out.grid = keep(l?.grid)
  for (const id of Object.keys(APPS)) if (APPS[id].system && !seen.has(id)) out.grid.push(id)
  return out
}
const lsKey = () => `orvion_layout_${owner.toLowerCase()}`
let saveTimer
function persist() {
  localStorage.setItem(lsKey(), JSON.stringify(layout))
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => saveLayout(layout).catch(() => {}), 700)
}
const isInstalled = (id) => layout.grid.includes(id) || layout.dock.includes(id)
const where = (id) => (layout.dock.includes(id) ? 'dock' : 'grid')

/* ---------------- Rendu + animation FLIP ---------------- */
function makeNode(id) {
  const a = APPS[id]
  const b = document.createElement('button')
  b.className = 'app'
  b.dataset.app = id
  b.setAttribute('aria-label', a.name)
  b.innerHTML = `
    <span class="icon ${a.gear ? 'gear' : 'img'} ${a.cls || ''}" ${a.img ? `style="background-image:url(${a.img})"` : ''}>
      ${a.gear ? GEAR : ''}
      <span class="prog" data-prog="${id}"><i></i></span>
    </span>
    ${a.system ? '' : '<span class="del" aria-label="Supprimer">−</span>'}
    <span class="label">${a.name}</span>`
  nodes.set(id, b)
  return b
}

function render({ animate = true, except } = {}) {
  const before = new Map()
  if (animate) for (const [id, n] of nodes) if (n.isConnected) before.set(id, n.getBoundingClientRect())

  for (const [id, n] of nodes) if (!isInstalled(id) && !installing.has(id)) { n.remove(); nodes.delete(id) }
  for (const [key, el] of [['grid', gridEl], ['dock', dockEl]]) {
    layout[key].forEach((id, i) => {
      const n = nodes.get(id) || makeNode(id)
      if (el.children[i] !== n) el.insertBefore(n, el.children[i] || null)
    })
  }
  for (const [id, n] of nodes) {
    n.classList.toggle('installing', installing.has(id))
    n.classList.toggle('waiting', installing.has(id) && installing.get(id).p === 0)
    const lbl = $('.label', n)
    lbl.textContent = installing.has(id) ? (installing.get(id).p > 0 ? 'Installation…' : 'En attente…') : APPS[id].name
  }
  dockEl.classList.toggle('empty', layout.dock.length === 0)

  if (!animate) return
  for (const [id, n] of nodes) {
    const r0 = before.get(id)
    if (!r0 || id === except) continue
    const r1 = n.getBoundingClientRect()
    const dx = r0.left - r1.left, dy = r0.top - r1.top
    if (Math.abs(dx) + Math.abs(dy) < 1) continue
    n.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
      duration: 420, easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
    })
  }
}

/* ---------------- Mode edition (icones qui tremblent) ---------------- */
let editing = false
function enterEdit() {
  if (editing) return
  editing = true
  document.body.classList.add('editing')
  nodes.forEach((n) => n.style.setProperty('--jd', `${(Math.random() * -0.3).toFixed(2)}s`))
  navigator.vibrate?.(12)
}
export function exitEdit() {
  if (!editing) return
  editing = false
  document.body.classList.remove('editing')
}
$('#edit-done').addEventListener('click', exitEdit)

/* ---------------- Glisser-deposer ---------------- */
let press = null // { id, node, x0, y0, timer, pointerId }
let drag = null // { id, ghost, offX, offY }

home.addEventListener('contextmenu', (e) => e.preventDefault())

home.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || press) return
  const node = e.target.closest('.app')
  if (!node) {
    if (editing && !e.target.closest('#edit-done')) exitEdit()
    else if (!editing && e.target.closest('.grid, #home') && e.pointerType !== 'mouse') {
      // appui long sur le fond : passe aussi en mode edition
      const t = setTimeout(enterEdit, 600)
      const cancel = () => { clearTimeout(t); window.removeEventListener('pointerup', cancel); window.removeEventListener('pointermove', mv) }
      const mv = (ev) => { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 8) cancel() }
      window.addEventListener('pointerup', cancel)
      window.addEventListener('pointermove', mv)
    }
    return
  }
  const id = node.dataset.app
  if (editing && e.target.closest('.del')) { askUninstall(id); return }
  press = { id, node, x0: e.clientX, y0: e.clientY, pointerId: e.pointerId, long: false }
  press.timer = setTimeout(() => {
    if (!press) return
    press.long = true
    enterEdit()
  }, 480)
})

window.addEventListener('pointermove', (e) => {
  if (!press || e.pointerId !== press.pointerId) return
  const moved = Math.hypot(e.clientX - press.x0, e.clientY - press.y0)
  if (!drag) {
    if (!editing) { if (moved > 10) { clearTimeout(press.timer); press = null } return }
    if (moved < 6 || installing.has(press.id)) return
    startDrag(e)
  }
  moveDrag(e)
})

window.addEventListener('pointerup', (e) => {
  if (!press || e.pointerId !== press.pointerId) return
  clearTimeout(press.timer)
  const p = press
  press = null
  if (drag) { endDrag(); return }
  if (!editing && !p.long && !installing.has(p.id)) onLaunch(p.id, $('.icon', p.node))
})
window.addEventListener('pointercancel', () => {
  if (press) clearTimeout(press.timer)
  press = null
  if (drag) endDrag()
})

function startDrag(e) {
  const node = press.node
  const icon = $('.icon', node)
  const r = icon.getBoundingClientRect()
  const ghost = icon.cloneNode(true)
  ghost.classList.add('ghost')
  Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
  document.body.appendChild(ghost)
  node.classList.add('drag-src')
  drag = { id: press.id, ghost, offX: e.clientX - r.left, offY: e.clientY - r.top, last: 0 }
}

function moveDrag(e) {
  const { ghost, offX, offY, id } = drag
  ghost.style.translate = `${e.clientX - offX - parseFloat(ghost.style.left)}px ${e.clientY - offY - parseFloat(ghost.style.top)}px`

  const now = performance.now()
  if (now - drag.last < 90) return
  const hit = document.elementFromPoint(e.clientX, e.clientY)
  if (!hit) return
  const targetApp = hit.closest('#home .app')
  const inDock = !!hit.closest('.dock-shell')
  const inGrid = !inDock && !!hit.closest('#home') && e.clientY < dockEl.getBoundingClientRect().top - 10
  if (!targetApp && !inDock && !inGrid) return
  if (targetApp && targetApp.dataset.app === id) return

  const from = where(id)
  const to = targetApp ? (targetApp.closest('.dock') ? 'dock' : 'grid') : inDock ? 'dock' : 'grid'
  if (to === 'dock' && from !== 'dock' && layout.dock.length >= DOCK_MAX) return

  if (!targetApp && from === to) return // deja dans ce conteneur, rien a faire sur le vide
  const fromArr = layout[from], toArr = layout[to]
  const srcIdx = fromArr.indexOf(id)
  const tgtIdx = targetApp ? toArr.indexOf(targetApp.dataset.app) : toArr.length
  fromArr.splice(srcIdx, 1)
  // prend la place de l'icone survolee (apres elle si on avance dans la meme rangee)
  let idx = targetApp ? toArr.indexOf(targetApp.dataset.app) : toArr.length
  if (targetApp && from === to && srcIdx < tgtIdx) idx += 1
  toArr.splice(Math.min(idx, toArr.length), 0, id)
  drag.last = now
  render()
}

function endDrag() {
  const { ghost, id } = drag
  const node = nodes.get(id)
  drag = null
  const r = $('.icon', node).getBoundingClientRect()
  ghost.style.transition = 'translate .45s cubic-bezier(0.32,0.72,0,1), scale .45s cubic-bezier(0.32,0.72,0,1)'
  ghost.style.translate = `${r.left - parseFloat(ghost.style.left)}px ${r.top - parseFloat(ghost.style.top)}px`
  ghost.style.scale = '1'
  setTimeout(() => { ghost.remove(); node.classList.remove('drag-src') }, 430)
  persist()
}

/* ---------------- Installation ---------------- */
// Progression non lineaire : attente, demarrage lent, accelerations, petite pause, fin.
const CURVE = [[0, 0], [0.12, 0], [0.22, 0.06], [0.4, 0.3], [0.52, 0.38], [0.58, 0.4], [0.75, 0.74], [0.9, 0.95], [1, 1]]
function curve(t) {
  for (let i = 1; i < CURVE.length; i++) {
    const [t1, p1] = CURVE[i]
    if (t <= t1) {
      const [t0, p0] = CURVE[i - 1]
      const k = (t - t0) / (t1 - t0 || 1)
      return p0 + (p1 - p0) * (k * k * (3 - 2 * k))
    }
  }
  return 1
}

function setProgress(id, p) {
  document.querySelectorAll(`[data-prog="${id}"]`).forEach((el) => el.style.setProperty('--p', p.toFixed(4)))
}

export function install(id) {
  if (isInstalled(id) || installing.has(id)) return
  const job = { p: 0, start: performance.now() }
  installing.set(id, job)
  layout.grid.push(id)
  render()
  renderStore()
  const node = nodes.get(id)
  node.animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }], { duration: 500, easing: 'cubic-bezier(0.34,1.56,0.64,1)' })

  const step = (now) => {
    const t = Math.min(1, (now - job.start) / INSTALL_MS)
    const waiting = job.p === 0
    job.p = curve(t)
    setProgress(id, job.p)
    if (waiting !== (job.p === 0)) { render({ animate: false }); renderStore() }
    if (t < 1) { job.raf = requestAnimationFrame(step); return }
    installing.delete(id)
    render({ animate: false })
    renderStore()
    const n = nodes.get(id)
    n.classList.add('just-installed')
    setTimeout(() => n.classList.remove('just-installed'), 900)
    persist()
  }
  job.raf = requestAnimationFrame(step)
}

function cancelInstall(id) {
  const job = installing.get(id)
  if (!job) return
  cancelAnimationFrame(job.raf)
  installing.delete(id)
  layout.grid = layout.grid.filter((x) => x !== id)
  render()
  renderStore()
}

function uninstall(id) {
  const n = nodes.get(id)
  const finish = () => {
    layout.grid = layout.grid.filter((x) => x !== id)
    layout.dock = layout.dock.filter((x) => x !== id)
    render()
    renderStore()
    persist()
  }
  if (n) n.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.2)', opacity: 0 }], { duration: 260, easing: 'cubic-bezier(0.32,0.72,0,1)', fill: 'forwards' }).onfinish = finish
  else finish()
}

/* Alerte de confirmation (style systeme) */
const alertEl = $('#alert')
function askUninstall(id) {
  $('#alert-title').textContent = `Supprimer « ${APPS[id].name} » ?`
  alertEl.classList.add('open')
  const close = () => { alertEl.classList.remove('open'); ok.onclick = ko.onclick = null }
  const ok = $('#alert-ok'), ko = $('#alert-cancel')
  ok.onclick = () => { close(); uninstall(id) }
  ko.onclick = close
}

/* ---------------- Store ---------------- */
const storeList = $('#store-list')
export function renderStore() {
  storeList.innerHTML = ''
  for (const [id, a] of Object.entries(APPS)) {
    if (a.system) continue
    const state = installing.has(id) ? 'installing' : isInstalled(id) ? 'installed' : 'get'
    const card = document.createElement('article')
    card.className = 'store-card'
    card.innerHTML = `
      <span class="icon img ${a.cls || ''}" style="background-image:url(${a.img})"></span>
      <div class="store-meta">
        <h3>${a.name}</h3>
        <p class="muted">${a.sub || ''}</p>
        <p class="store-desc">${a.desc || ''}</p>
        <p class="store-tags"><span>${a.category || ''}</span><span>${a.size || ''}</span></p>
      </div>
      <button class="store-btn ${state} ${state === 'installing' && installing.get(id).p === 0 ? 'waiting' : ''}" type="button" data-id="${id}" aria-label="${state === 'get' ? 'Obtenir' : state === 'installing' ? 'Annuler' : 'Ouvrir'}">
        <span class="txt">${state === 'installed' ? 'Ouvrir' : 'Obtenir'}</span>
        <svg class="ring" viewBox="0 0 36 36" data-prog="${id}" aria-hidden="true">
          <circle cx="18" cy="18" r="15" class="track"/><circle cx="18" cy="18" r="15" class="bar" pathLength="1"/>
          <rect x="14" y="14" width="8" height="8" rx="1.5" class="stop"/>
        </svg>
      </button>`
    storeList.appendChild(card)
    if (state === 'installing') setProgress(id, installing.get(id).p)
  }
}
storeList.addEventListener('click', (e) => {
  const b = e.target.closest('.store-btn')
  if (!b) return
  const id = b.dataset.id
  if (b.classList.contains('get')) install(id)
  else if (b.classList.contains('installing')) cancelInstall(id)
  else onLaunch(id, $('.icon', b.closest('.store-card')))
})

/* ---------------- Initialisation ---------------- */
export function initSpringboard(user, launch) {
  onLaunch = launch
  owner = user?.pseudo || 'invite'
  let saved = user?.layout
  if (!saved) try { saved = JSON.parse(localStorage.getItem(lsKey()) || 'null') } catch { saved = null }
  layout = sanitize(saved || DEFAULT_LAYOUT)
  for (const job of installing.values()) cancelAnimationFrame(job.raf)
  installing.clear()
  nodes.forEach((n) => n.remove())
  nodes.clear()
  exitEdit()
  render({ animate: false })
  renderStore()
}
