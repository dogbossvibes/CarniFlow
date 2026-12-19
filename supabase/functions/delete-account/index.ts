import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { purgeAccountFiles } from '../_shared/account-files.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

// Löscht das Konto + alle eigenen Daten des EINGELOGGTEN Users (DSGVO / App-Store 5.1.1(v)).
//
// Reihenfolge: Gruppen übergeben → Konto löschen → Dateien entfernen. Das Löschen des Kontos
// nimmt alle eigenen Zeilen per `on delete cascade` in EINER Datenbank-Transaktion mit: Scheitert
// es, bleibt alles erhalten, und die Person kann es erneut versuchen. Vorher wurden Daten und
// Dateien zuerst gelöscht; ein Fehler am Schluss hinterliess ein leeres, aber noch offenes Konto.
// Voraussetzung: Migration 20270102120000_account_delete_cascade.sql.

const chunks = <T>(list: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

// Alle Zeilen seitenweise lesen; ein Fehler bricht ab (vor dem Löschen des Kontos).
async function readAll(page: (from: number, to: number) => any): Promise<any[]> {
  const rows: any[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < 1000) return rows
  }
}

// Chat-Bilder aus offenen Meldungen bleiben für die Moderation.
async function reportedChatImages(admin: any, userId: string): Promise<Set<string>> {
  const messages = await readAll((from, to) => admin.from('group_chat_messages').select('id, images')
    .eq('sender_id', userId).not('images', 'is', null).order('id').range(from, to))
  const keep = new Set<string>()
  for (const part of chunks(messages, 100)) {
    const { data, error } = await admin.from('community_reports').select('message_id')
      .eq('source', 'group_message').in('message_id', part.map((m: any) => m.id)).or('resolved_at.is.null,keep.is.true')
    if (error) throw error
    const reported = new Set((data ?? []).map((r: any) => r.message_id))
    for (const m of part) if (reported.has(m.id)) for (const img of m.images ?? []) if (img?.path) keep.add(img.path)
  }
  return keep
}

// Termine zu den eigenen Hunden verlieren beim Löschen nur den Hund (on delete set null).
// Darum vorher merken und danach entfernen (wie bisher).
async function dogCalendarEvents(admin: any, userId: string): Promise<string[]> {
  const dogs = await readAll((from, to) => admin.from('dogs').select('id').eq('owner_id', userId).order('id').range(from, to))
  const ids: string[] = []
  for (const part of chunks(dogs.map((d: any) => d.id), 100)) {
    const events = await readAll((from, to) => admin.from('calendar_events').select('id').in('dog_id', part).order('id').range(from, to))
    ids.push(...events.map((e: any) => e.id))
  }
  return ids
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Nicht authentifiziert' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // 1) Aufrufer aus dem JWT bestimmen.
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } },
    )
    const { data: { user } } = await userClient.auth.getUser()
    if (!user) {
      return new Response(JSON.stringify({ error: 'Nicht authentifiziert' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
    }

    // 2) Service-Role für Lösch-Operationen.
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    )

    // 2b) Gruppen der Person an ein Mitglied übergeben, bevor das Konto (und per Fremdschlüssel
    // jede eigene Gruppe) wegfällt. Sonst verlören alle Mitglieder Trainingstage, Prüfungen und
    // Chat. Fehlt die Funktion auf einem älteren Server (PGRST202), läuft die Löschung wie bisher;
    // jeder andere Fehler bricht ab, bevor etwas gelöscht ist.
    const handover = await admin.rpc('training_private_handover_owned_groups', { p_user: user.id })
    if (handover.error && handover.error.code !== 'PGRST202') throw handover.error

    // 3) Vorher lesen, was sich nach dem Löschen nicht mehr zuordnen lässt. Fehler brechen hier
    // ab, solange noch nichts gelöscht ist.
    const keepImages = await reportedChatImages(admin, user.id)
    const calendarEvents = await dogCalendarEvents(admin, user.id)

    // 4) Konto löschen: alle eigenen Zeilen gehen in derselben Transaktion mit.
    const { error } = await admin.auth.admin.deleteUser(user.id)
    if (error) throw error

    // 5) Nacharbeit. Das Konto ist weg; Reste werden gemeldet (nur Namen, keine IDs), aber die
    // Löschung gilt. supabase-js wirft nicht, sondern liefert { error }.
    const leftovers: string[] = []
    const cleanup = async (name: string, run: () => any) => {
      try { const { error } = await run(); if (error) leftovers.push(name) } catch { leftovers.push(name) }
    }
    for (const part of chunks(calendarEvents, 100)) await cleanup('calendar_events', () => admin.from('calendar_events').delete().in('id', part))
    // Alte Tabelle ohne Fremdschlüssel auf das Konto.
    await cleanup('trainings', () => admin.from('trainings').delete().eq('user_id', user.id))
    leftovers.push(...await purgeAccountFiles(admin.storage, user.id, keepImages))
    if (leftovers.length) console.error('[delete-account] Reste nach Löschung', [...new Set(leftovers)].join(', '))

    return new Response(JSON.stringify({ success: true }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  } catch (error: any) {
    console.error('[delete-account]', error?.message ?? error)
    return new Response(JSON.stringify({ error: 'Konto konnte nicht gelöscht werden.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})
