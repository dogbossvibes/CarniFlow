// Synthetische Testdaten: Person A (exportiert) und Person B (fremd). Keine echten Personen.
type Row = Record<string, unknown>;

export const ME = 'aaaaaaaa-0000-4000-8000-000000000001';
export const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';
export const STORAGE = 'https://example.supabase.co/storage/v1/object/public';
/** Heimzone um den Wohnort von A (Testkoordinaten). */
export const HOME = { id: 'z1', lat: 47.0, lng: 8.0, radiusM: 300 };
/** Marker, die im Export nie auftauchen dürfen (Daten von B). */
export const FOREIGN_MARKERS = ['Rex-von-B', 'Geheimnis-von-B', OTHER, 'B-Chat-Text', 'B-Hundename', 'Trainer-B-Name'];

export function sampleTables(): Record<string, Row[]> {
  const dogA = 'd0000000-0000-4000-8000-00000000000a', dogB = 'd0000000-0000-4000-8000-00000000000b';
  const track = 't0000000-0000-4000-8000-00000000000a', trackB = 't0000000-0000-4000-8000-00000000000b';
  const unitA = 'u0000000-0000-4000-8000-00000000000a';
  const at = (i: number) => new Date(Date.UTC(2026, 11, 8, 9, 0, i)).toISOString();
  // Fährte von A: beginnt in der Heimzone (erste 3 Punkte), geht dann nach Norden aus der Zone.
  const points: Row[] = Array.from({ length: 40 }, (_, i) => ({
    id: `p${String(i).padStart(3, '0')}`, session_id: track, latitude: 47.0 + i * 0.0002, longitude: 8.0, accuracy: 4,
    timestamp: at(i), point_type: 'lay',
  }));
  return {
    profiles: [
      { id: ME, full_name: 'Testperson A', locale: 'de-CH', push_token: null },
      { id: OTHER, full_name: 'Geheimnis-von-B', locale: 'de-CH' },
    ],
    community_profiles: [{ user_id: ME, show_dogs: true }, { user_id: OTHER, show_dogs: true }],
    profile_photos: [{ user_id: ME, path: `${ME}/avatar.jpg` }, { user_id: OTHER, path: `${OTHER}/avatar.jpg` }],
    subscriptions: [{ id: 's1', user_id: ME, plan: 'active' }],
    dogs: [
      { id: dogA, owner_id: ME, name: 'Malu', breed: 'Holländischer Schäferhund', birth_date: '2021-04-03', photo_url: `${STORAGE}/dog-avatars/${ME}/malu.jpg` },
      { id: dogB, owner_id: OTHER, name: 'Rex-von-B', breed: 'Malinois', photo_url: `${STORAGE}/dog-avatars/${OTHER}/rex.jpg` },
    ],
    dog_care_profiles: [{ dog_id: dogA, owner_id: ME, feeding: '2× täglich' }, { dog_id: dogB, owner_id: OTHER, feeding: 'B-Hundename' }],
    training_sessions: [
      { id: 's-a1', owner_id: ME, dog_id: dogA, title: 'Unterordnung Platz', category: 'UO', session_date: '2026-12-09', duration_minutes: 20, rating: 4, notes: 'Gut; "Fuss" sauber\nzweite Zeile', type: 'training', photo_urls: [`${STORAGE}/training-photos/${ME}/s-a1/1.jpg`] },
      { id: track, owner_id: ME, dog_id: dogA, title: 'Wiese', type: 'track', session_date: '2026-12-08', latitude: 47.0, longitude: 8.0, distance_meters: 160, notes: 'Wind von links',
        track_data: { start: { lat: 47.0, lng: 8.0 } } },
      { id: trackB, owner_id: OTHER, dog_id: dogB, title: 'Geheimnis-von-B', type: 'track', session_date: '2026-12-08' },
    ],
    training_units: [{ id: unitA, owner_id: ME, dog_id: dogA, session_date: '2026-12-10', duration_sec: 1500, rating: 5, photos: [] }],
    training_exercises: [{ id: 'e1', unit_id: unitA, exercise_name: 'Fuss' }, { id: 'e2', unit_id: 'u-b', exercise_name: 'Geheimnis-von-B' }],
    track_points: [...points, { id: 'pb', session_id: trackB, latitude: 46.5, longitude: 7.5, timestamp: at(1), point_type: 'lay' }],
    track_markers: [
      { id: 'm1', session_id: track, marker_type: 'gegenstand', latitude: 47.0002, longitude: 8.0, material: 'holz', created_at: at(2) },
      { id: 'm2', session_id: track, marker_type: 'gegenstand', latitude: 47.007, longitude: 8.0, material: 'leder', created_at: at(30) },
    ],
    track_runs: [{ id: 'r1', session_id: track, run_points: points.slice(0, 20).map(p => ({ lat: p.latitude, lng: p.longitude, t: p.timestamp })), distance_meters: 150, duration_seconds: 600, created_at: at(50) }],
    dog_health_vaccinations: [{ id: 'v1', owner_id: ME, dog_id: dogA, name: 'Tollwut', given_on: '2026-03-01' }, { id: 'v2', owner_id: OTHER, dog_id: dogB, name: 'Geheimnis-von-B' }],
    dog_health_medications: [{ id: 'med1', owner_id: ME, dog_id: dogA, name: 'Entwurmung =1+1', active: true }],
    dog_documents: [{ id: 'doc1', owner_id: ME, dog_id: dogA, title: 'Impfausweis', file_url: `${ME}/${dogA}/impfausweis.pdf` },
      { id: 'doc2', owner_id: OTHER, dog_id: dogB, title: 'Geheimnis-von-B', file_url: `${OTHER}/${dogB}/x.pdf` }],
    dog_exam_results: [{ id: 'x1', owner_id: ME, dog_id: dogA, exam_date: '2026-10-01', exam_type: 'IGP', exam_level: '1', total_points: 270 }],
    calendar_events: [{ id: 'c1', owner_id: ME, dog_id: dogA, title: 'Tierarzt', starts_at: '2026-12-20T09:00:00Z' }],
    training_private_members: [{ group_id: 'g1', user_id: ME, role: 'member' }, { group_id: 'g1', user_id: OTHER, role: 'owner' }],
    training_private_evaluations: [{ track_id: 'gt1', group_id: 'g1', handler_id: ME, layer_id: OTHER, handler_name: 'Testperson A', layer_name: 'Trainer-B-Name', dog_name: 'Malu' }],
    group_chat_messages: [
      { id: 'gm1', group_id: 'g1', sender_id: ME, sender_name: 'Testperson A', body: 'Bin um 9 da', created_at: at(3), images: [{ path: `g1/${ME}/img1.jpg` }] },
      { id: 'gm2', group_id: 'g1', sender_id: OTHER, sender_name: 'Geheimnis-von-B', body: 'B-Chat-Text', created_at: at(4), images: [{ path: `g1/${OTHER}/img2.jpg` }] },
    ],
    connections: [{ id: 'cn1', owner_user_id: ME, connected_user_id: OTHER, status: 'accepted' }],
    community_reports: [{ id: 'rep1', reporter_id: ME, reason: 'spam', context: { messages: ['B-Chat-Text'] } }],
  };
}

/** Inhalt der Speicher-Dateien (Bucket/Pfad → Bytes). */
export function sampleStorage(): Record<string, Uint8Array> {
  const bytes = (text: string) => new TextEncoder().encode(text);
  return {
    [`dog-avatars/${ME}/malu.jpg`]: bytes('JPEG-MALU'),
    [`dog-avatars/${OTHER}/rex.jpg`]: bytes('Rex-von-B'),
    [`training-photos/${ME}/s-a1/1.jpg`]: bytes('JPEG-TRAINING'),
    [`dog-documents/${ME}/d0000000-0000-4000-8000-00000000000a/impfausweis.pdf`]: bytes('%PDF-1.4 Impfausweis'),
    [`profile-photos/${ME}/avatar.jpg`]: bytes('JPEG-PROFIL'),
    [`group-chat-images/g1/${ME}/img1.jpg`]: bytes('JPEG-CHAT-A'),
    [`group-chat-images/g1/${OTHER}/img2.jpg`]: bytes('B-Chat-Text'),
  };
}
