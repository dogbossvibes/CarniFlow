import { supabase } from '@/lib/supabase';

/** Wer ist angemeldet? Unterscheidet «keine Verbindung» von «nicht angemeldet»:
 * Ohne Netz liefert Supabase ebenfalls `user: null`, das ist aber keine Abmeldung. */
export type CurrentAccount =
  | { status: 'ok'; userId: string }
  | { status: 'offline' }
  | { status: 'signedOut' };

export async function readCurrentAccount(): Promise<CurrentAccount> {
  try {
    const { data, error } = await supabase.auth.getUser();
    if (data?.user) return { status: 'ok', userId: data.user.id };
    // AuthRetryableFetchError = Netzfehler oder Server kurz nicht erreichbar.
    return { status: error?.name === 'AuthRetryableFetchError' ? 'offline' : 'signedOut' };
  } catch {
    return { status: 'offline' };
  }
}
