import { supabase, PSEUDO_RE, signUp, signIn, currentAccount, signOut } from './supabase.js'
import { initSpringboard, exitEdit } from './springboard.js'

const $ = (s) => document.querySelector(s)
const screens = { boot: $('#boot'), setup: $('#setup'), home: $('#home') }
let current = 'boot'
let user = null

function show(name) {
  if (name === current) return
  screens[current].classList.remove('active')
  screens[name].classList.add('active')
  current = name
  const os = name !== 'boot'
  $('#statusbar').classList.toggle('hidden', !os)
  $('#home-indicator').classList.toggle('hidden', name !== 'home')
  document.body.dataset.screen = name
}

/* ---------- Barre d'etat / horloge ---------- */
const fmtTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit' })
const fmtDate = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
function tick() {
  const now = new Date()
  $('#sb-time').textContent = fmtTime.format(now)
  $('#w-time').textContent = fmtTime.format(now)
  $('#w-date').textContent = fmtDate.format(now)
}
tick()
setInterval(tick, 10_000)

if (navigator.getBattery) {
  navigator.getBattery().then((b) => {
    const upd = () => {
      const pct = Math.round(b.level * 100)
      $('#sb-batt').textContent = `${pct} %`
      document.documentElement.style.setProperty('--batt', `${pct}%`)
    }
    upd()
    b.addEventListener('levelchange', upd)
  }).catch(() => {})
}

/* ---------- 1. Demarrage ---------- */
const sessionPromise = currentAccount()

function afterBoot() {
  sessionPromise.then((u) => {
    user = u
    // dev uniquement : ?demo ouvre l'accueil sans compte (retire du build de prod)
    if (import.meta.env.DEV && location.search.includes('demo')) user = { pseudo: 'demo', created_at: new Date().toISOString() }
    if (user) enterHome()
    else enterSetup()
  })
}

const video = $('#boot-video')
let booted = false
function finishBoot() {
  if (booted) return
  booted = true
  $('#boot').classList.add('fade')
  setTimeout(afterBoot, 450)
}
video.addEventListener('ended', finishBoot)
video.addEventListener('error', finishBoot, true)
setTimeout(finishBoot, 7000) // filet de securite
video.play().catch(() => setTimeout(finishBoot, 600))

/* ---------- 2. Bonjour / compte ---------- */
let mode = 'signup'
const form = $('#auth-form')
const shell = $('#auth-shell')
const err = $('#auth-error')
const submit = $('#auth-submit')

function setMode(m) {
  mode = m
  const signup = m === 'signup'
  $('#auth-title').textContent = signup ? 'Créer ton compte' : 'Connexion'
  $('#auth-sub').textContent = signup
    ? 'Choisis un pseudo et un mot de passe pour ta tablette ORVION.'
    : 'Entre ton pseudo et ton mot de passe.'
  $('#auth-switch').textContent = signup ? "J'ai déjà un compte" : 'Créer un compte'
  $('#password').autocomplete = signup ? 'new-password' : 'current-password'
  err.textContent = ''
}
$('#auth-switch').addEventListener('click', () => setMode(mode === 'signup' ? 'login' : 'signup'))

function enterSetup() {
  show('setup')
  const hello = $('#hello')
  hello.classList.remove('play')
  void hello.offsetWidth
  hello.classList.add('play')
  setTimeout(() => shell.classList.add('in'), 1500)
}

const MSG = {
  PSEUDO_PRIS: 'Ce pseudo est déjà pris.',
  IDENTIFIANTS_INCORRECTS: 'Pseudo ou mot de passe incorrect.',
  PSEUDO_INVALIDE: 'Pseudo : 3 à 20 caractères (lettres, chiffres, . _ -).',
  MDP_TROP_COURT: 'Mot de passe : 6 caractères minimum.',
  NON_CONFIGURE: 'Service indisponible : Supabase pas encore configuré.',
}
const friendly = (m = '') =>
  MSG[m] ||
  (/tablet_(signup|login)/.test(m) ? 'Base pas prête : exécute supabase/schema.sql dans Supabase.' : '') ||
  (/fetch/i.test(m) ? 'Connexion impossible, vérifie ta connexion internet.' : '') ||
  m || 'Erreur inconnue.'

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  err.textContent = ''
  const pseudo = $('#pseudo').value.trim()
  const password = $('#password').value

  if (!PSEUDO_RE.test(pseudo)) {
    err.textContent = 'Pseudo : 3 à 20 caractères (lettres, chiffres, . _ -).'
    return
  }
  if (password.length < 6) {
    err.textContent = 'Mot de passe : 6 caractères minimum.'
    return
  }
  if (!supabase) {
    err.textContent = 'Service indisponible : Supabase pas encore configuré.'
    return
  }

  submit.disabled = true
  submit.classList.add('loading')
  try {
    user = mode === 'signup' ? await signUp(pseudo, password) : await signIn(pseudo, password)
    shell.classList.remove('in')
    setTimeout(enterHome, 350)
  } catch (e2) {
    err.textContent = friendly(e2.message)
    shell.classList.add('shake')
    setTimeout(() => shell.classList.remove('shake'), 500)
  } finally {
    submit.disabled = false
    submit.classList.remove('loading')
  }
})

/* ---------- 3. Accueil ---------- */
function enterHome() {
  const pseudo = user?.pseudo || ''
  $('#w-hello').textContent = pseudo ? `Bienvenue, ${pseudo}` : ''
  $('#set-pseudo').textContent = pseudo
  $('#set-since').textContent = user?.created_at
    ? new Date(user.created_at).toLocaleDateString('fr-FR')
    : '-'
  initSpringboard(user, launch)
  show('home')
}

let openApp = null
function launch(name, fromEl) {
  const win = $(`#app-${name}`)
  if (!win) return
  exitEdit()
  if (openApp && openApp !== win) { openApp.classList.remove('open'); openApp = null }
  const r = fromEl.getBoundingClientRect()
  win.style.setProperty('--ox', `${r.left + r.width / 2}px`)
  win.style.setProperty('--oy', `${r.top + r.height / 2}px`)
  const frame = win.querySelector('iframe')
  if (frame && !frame.src) {
    frame.addEventListener('load', () => win.classList.add('loaded'), { once: true })
    frame.src = win.dataset.src
  }
  win.classList.add('open')
  document.body.classList.add('app-open')
  openApp = win
}
function closeApp() {
  if (!openApp) return
  openApp.classList.remove('open')
  document.body.classList.remove('app-open')
  openApp = null
}
$('#home-indicator').addEventListener('click', closeApp)

// Toucher en dehors de la fenetre d'une app = fermer l'app (sans declencher l'ecran d'accueil dessous)
window.addEventListener('pointerdown', (e) => {
  if (!openApp || openApp.contains(e.target) || e.target.closest('#alert, #home-indicator')) return
  e.stopPropagation()
  e.preventDefault()
  closeApp()
}, true)

// Glisser vers le haut depuis le bas de l'ecran = retour accueil
let y0 = null
window.addEventListener('pointerdown', (e) => {
  y0 = e.clientY > window.innerHeight - 60 ? e.clientY : null
})
window.addEventListener('pointerup', (e) => {
  if (y0 !== null && y0 - e.clientY > 50) closeApp()
  y0 = null
})
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeApp(); exitEdit() } })

$('#logout').addEventListener('click', async () => {
  closeApp()
  await signOut()
  user = null
  $('#password').value = ''
  setMode('login')
  enterSetup()
})

// Une page dans une iframe (scrollIntoView, focus...) peut faire defiler les conteneurs
// de la tablette : on les remet en place immediatement.
for (const el of [document.documentElement, document.body, $('#device'), ...document.querySelectorAll('.screen, .appwin')]) {
  el.addEventListener('scroll', () => { if (el.scrollTop || el.scrollLeft) el.scrollTo(0, 0) }, { passive: true })
}
window.addEventListener('scroll', () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0) }, { passive: true })
