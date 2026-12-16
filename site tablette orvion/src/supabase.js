import { createClient } from '@supabase/supabase-js'

// Ne garde que l'origine (https://xxxx.supabase.co) : un "/rest/v1/" ou un "/" final
// colle par erreur provoque "Invalid path specified in request URL".
const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim()
let url = ''
try { url = rawUrl ? new URL(rawUrl).origin : '' } catch { url = '' }
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim()

// Un seul projet Supabase pour tous les comptes de la tablette.
export const supabase = url && key ? createClient(url, key) : null

// Supabase Auth exige un e-mail : on le derive du pseudo (aucun mail n'est envoye,
// la confirmation e-mail doit etre desactivee dans Supabase).
const DOMAIN = 'tablette.orvion.app'
export const pseudoToEmail = (pseudo) => `${pseudo.trim().toLowerCase()}@${DOMAIN}`
export const PSEUDO_RE = /^[a-zA-Z0-9_.-]{3,20}$/
