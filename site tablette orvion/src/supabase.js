import { createClient } from '@supabase/supabase-js'

// Ne garde que l'origine (https://xxxx.supabase.co) : un "/rest/v1/" ou un "/" final
// colle par erreur provoque "Invalid path specified in request URL".
const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim()
let url = ''
try { url = rawUrl ? new URL(rawUrl).origin : '' } catch { url = '' }
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()

// Un seul projet Supabase pour toute la tablette. Pas de Supabase Auth :
// les comptes sont des lignes de la table tablet_accounts, via les fonctions SQL tablet_*.
export const supabase = url && key
  ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  : null

export const PSEUDO_RE = /^[a-zA-Z0-9_.-]{3,20}$/

const TOKEN_KEY = 'orvion_token'

async function rpc(fn, args) {
  if (!supabase) throw new Error('NON_CONFIGURE')
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(error.message)
  return data
}

function keep(acc) {
  localStorage.setItem(TOKEN_KEY, acc.token)
  return { pseudo: acc.pseudo, created_at: acc.created_at, layout: acc.layout ?? null }
}

export const signUp = async (pseudo, password) =>
  keep(await rpc('tablet_signup', { p_pseudo: pseudo, p_password: password }))

export const signIn = async (pseudo, password) =>
  keep(await rpc('tablet_login', { p_pseudo: pseudo, p_password: password }))

export async function currentAccount() {
  const token = localStorage.getItem(TOKEN_KEY)
  if (!token || !supabase) return null
  try {
    const acc = await rpc('tablet_session', { p_token: token })
    if (!acc) localStorage.removeItem(TOKEN_KEY)
    return acc
  } catch {
    return null
  }
}

export async function signOut() {
  const token = localStorage.getItem(TOKEN_KEY)
  localStorage.removeItem(TOKEN_KEY)
  if (token && supabase) await rpc('tablet_logout', { p_token: token }).catch(() => {})
}

// Sauvegarde la disposition de l'ecran d'accueil sur le compte (suit le compte d'une tablette a l'autre).
export async function saveLayout(layout) {
  const token = localStorage.getItem(TOKEN_KEY)
  if (!token || !supabase) return
  await rpc('tablet_save_layout', { p_token: token, p_layout: layout })
}
