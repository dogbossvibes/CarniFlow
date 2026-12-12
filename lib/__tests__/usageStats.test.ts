import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import {
  __resetUsageStatsForTests, buildUsageItem, flushUsage, getUsageConsent, localDay,
  setUsageConsent, trackUsage,
} from '@/lib/usageStats';

jest.mock('@/i18n', () => ({ getLocale: () => 'gsw' }));
jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.9' }));

// flushUsage liest die Werte erst beim Senden.
process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://example.invalid';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';

const okFetch = () => jest.fn(async () => ({ ok: true })) as unknown as jest.Mock & typeof fetch;
const queue = async () => JSON.parse((await AsyncStorage.getItem('usage_stats_queue')) ?? '[]');

beforeEach(async () => {
  jest.useRealTimers();
  __resetUsageStatsForTests();
  await AsyncStorage.clear();
  (Platform as { OS: string }).OS = 'ios';
});

describe('Nutzungsstatistik', () => {
  it('ein Ereignis enthält nur Name, Kennwort, Plattform, Version, Sprache und Tag', () => {
    const item = buildUsageItem('area_opened', 'training', new Date(2026, 11, 12, 23, 30));
    expect(item).toEqual({ event: 'area_opened', detail: 'training', platform: 'ios', app_version: '1.0.9', locale: 'gsw', day: '2026-12-12' });
    expect(Object.keys(item!).sort()).toEqual(['app_version', 'day', 'detail', 'event', 'locale', 'platform']);
  });

  it('lässt nur bekannte Bereiche, Funktionen und kurze Kennwörter zu', () => {
    expect(buildUsageItem('area_opened', 'geheim')).toBeNull();
    expect(buildUsageItem('feature_used', 'notiz')).toBeNull();
    expect(buildUsageItem('paywall_viewed', 'Bello war super')).toBeNull();
    expect(buildUsageItem('feature_used', 'track_lay')).not.toBeNull();
  });

  it('sendet in der Browser-Version nichts', () => {
    (Platform as { OS: string }).OS = 'web';
    expect(buildUsageItem('app_opened')).toBeNull();
  });

  it('ohne Antwort wird nichts gespeichert oder gesendet', async () => {
    const f = okFetch();
    await trackUsage('app_opened');
    await trackUsage('area_opened', 'home');
    expect(await getUsageConsent()).toBeNull();
    expect(await queue()).toEqual([]);
    await flushUsage(f);
    expect(f).not.toHaveBeenCalled();
  });

  it('bei «Nein» wird nichts gesendet und Einführungsschritte werden verworfen', async () => {
    const f = okFetch();
    await trackUsage('onboarding_step', '1');
    await setUsageConsent(false);
    await trackUsage('app_opened');
    await flushUsage(f);
    expect(f).not.toHaveBeenCalled();
    expect(await queue()).toEqual([]);
    expect(await AsyncStorage.getItem('usage_stats_consent')).toBe('no');
  });

  it('nach «Ja» kommen die Einführungsschritte mit und werden ohne Anmeldung gesendet', async () => {
    const f = okFetch();
    await trackUsage('onboarding_step', '1');
    await trackUsage('onboarding_step', '2');
    await setUsageConsent(true);
    await flushUsage(f);
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://example.invalid/rest/v1/rpc/log_usage_events');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer anon-key');
    const body = JSON.parse(String(init.body));
    expect(body.p_events.map((e: { detail: string }) => e.detail)).toEqual(['1', '2']);
    expect(await queue()).toEqual([]);
  });

  it('«App geöffnet» höchstens einmal pro Tag', async () => {
    await setUsageConsent(true);
    await trackUsage('app_opened', undefined, { oncePerDay: true });
    await trackUsage('app_opened', undefined, { oncePerDay: true });
    await trackUsage('area_opened', 'dogs', { oncePerDay: true });
    expect((await queue()).map((e: { event: string }) => e.event)).toEqual(['app_opened', 'area_opened']);
  });

  it('offline bleiben Ereignisse liegen und werden später gesendet', async () => {
    await setUsageConsent(true);
    await trackUsage('app_opened');
    const offline = jest.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    await flushUsage(offline);
    expect((await queue()).length).toBe(1);
    const f = okFetch();
    await flushUsage(f);
    expect(f).toHaveBeenCalledTimes(1);
    expect(await queue()).toEqual([]);
  });

  it('Abschalten löscht noch nicht Gesendetes', async () => {
    await setUsageConsent(true);
    await trackUsage('app_opened');
    await setUsageConsent(false);
    expect(await queue()).toEqual([]);
  });

  it('sendet in Paketen zu höchstens 50', async () => {
    await setUsageConsent(true);
    const items = Array.from({ length: 120 }, () => buildUsageItem('app_opened'));
    await AsyncStorage.setItem('usage_stats_queue', JSON.stringify(items));
    const f = okFetch();
    await flushUsage(f);
    expect(f.mock.calls.map(c => JSON.parse(String((c[1] as RequestInit).body)).p_events.length)).toEqual([50, 50, 20]);
  });

  it('localDay nutzt den Tag auf dem Gerät', () => {
    expect(localDay(new Date(2026, 0, 5, 0, 10))).toBe('2026-01-05');
  });
});
