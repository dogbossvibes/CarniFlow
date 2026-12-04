# Spec 7 – Community: Fortschritt teilen, Pinnwand, offene Community

Stand: 2026-12-04 · Status: **Entscheide E1–E6 und E8–E10 von der Nutzerin am
2026-12-04 wie vorgeschlagen bestätigt; E7 klärt die Nutzerin anwaltlich** ·
Auftrag der Nutzerin vom 2026-12-04 («ja, Community-Funktionen planen»).
Zuerst nur Spec und Mockups. Es gibt noch keinen Code und keine Migration.

## 1. Ausgangslage (was es schon gibt)

| Baustein | Wo | Was wir wiederverwenden |
|---|---|---|
| Anyvis (Kontakte, Trainer, Gruppenchats in einer Liste) | `features/anyvo-connect/`, PR #395 | Einstieg und Zähler oben rechts für «Neuigkeiten» |
| Gruppenchat pro Trainingsgruppe | `features/community/`, Migration `20261206140000_group_chat.sql`, PR #382/#394 | Rollen `group_chat_role` (Leitung = owner/organizer), Blockier-Prüfung `group_chat_blocked`, Ausblenden durch die Leitung, Zurückziehen, Mitteilungen über `group_notify_outbox` mit 10-Minuten-Bremse |
| Melden, Blockieren | `community_reports`, `community_report_submit`, `contact_blocks`, PR #380/#384 | Gründe `harassment`, `spam`, `inappropriate`, `animal_welfare`, `other`; 10 Meldungen pro Tag; Push an das Team bei neuer Meldung |
| Aufbewahrung der Meldungen | `20261206130000_community_report_retention.sql`, PR #386 | 1 Monat Inhalt, 6 Monate Eintrag, Ausnahme `keep` |
| «Mein Profil» für Kontakte | `community_profiles`, `community_profile_view` | Schalter pro Bereich, Standard aus; Abzeichen als Momentaufnahme |
| Abzeichen | `features/badges/model.ts` | 14 Abzeichen mit 3 Stufen, rein aus vorhandenen Einträgen berechnet |
| Prüfungsbuch | `features/exam-book/` (Spec 1) | bestandene Prüfungen, Punkte, Prädikat |
| Kontakte und Benutzernamen-Suche | `services/contactService.ts`, `contact_username_search`, PR #403 | Opt-in-Auffindbarkeit, Ratenbremse |
| «Geteilt» | `services/myShares.ts`, PR #399 | Muster «Ich teile» / «Mit mir geteilt», jederzeit widerrufbar |
| Trainingsgruppen und Vereine | `features/training-groups/`, `training_private_groups`, `club_plans` (Spec 6) | Verein = Trainingsgruppe mit Vereins-Abo; Gruppenpläne (Spec 4) |
| Altes CONNECT-Konzept | `CONNECT_SETUP.sql`, `docs/ANYVO_CONNECT_IMPLEMENTATION.md` | Nur als Ideenquelle (Feed, Sichtbarkeit `friends/public`, Whitelist `sanitizeTrainingForShare`). **Nicht ausgeführt, wird nicht wiederbelebt.** Neue Tabellen bauen auf den heute live laufenden Bausteinen auf. |

In `docs/specs/` gab es bisher **keine** Beschreibung von «Fortschritt teilen»,
«Pinnwand» oder «offener Community». Der einzige Vorläufer ist der geplante
Schritt 5 (Feed, Beiträge, Reaktionen, Kommentare, Training teilen) im alten
CONNECT-Dokument.

## 2. Gemeinsame Regeln für alle drei Funktionen

1. **Nur additiv.** Neue Tabellen und Funktionen; bestehende Tabellen bekommen
   höchstens neue Spalten oder erweiterte CHECK-Listen (alle bisherigen Werte
   bleiben erlaubt, wie in #382 gemacht).
2. **Kein direkter Tabellenzugriff aus der App.** Wie beim Gruppenchat: RLS an,
   `revoke all` für `anon`/`authenticated`, Lesen und Schreiben nur über
   `security definer`-Funktionen mit festem `search_path`. Die Funktionen prüfen
   Zugehörigkeit, Blockierung und Ratenbremse an einer Stelle.
3. **Blockieren wirkt überall** (`contact_blocks`, beide Richtungen): Man sieht
   die Inhalte der anderen Person nicht, sie sieht die eigenen nicht, und es gibt
   keine Mitteilungen zwischen den beiden.
4. **Melden überall gleich:** `community_reports` bekommt neue Quellen
   (`share`, `board_post`, `public_post`, `public_answer`) und eine Spalte
   `content_id`. Die Meldung speichert eine Kopie des gemeldeten Inhalts
   (Text, Bildpfad). Aufbewahrung, `keep` und Push an das Team gelten unverändert
   (#384, #386).
5. **Nichts wird beim Zurückziehen oder Ausblenden sofort gelöscht.** Der Inhalt
   wird nicht mehr ausgeliefert. Nach 30 Tagen leert ein täglicher Job Text und
   Bild (Ausnahme: offene Meldung oder `keep`). So bleibt eine Meldung prüfbar, und
   trotzdem wird zurückgezogener Inhalt wirklich entfernt.
6. **Kein Standort, keine Fährte.** Keine Koordinaten, keine Fährtengeometrie,
   kein Ortsname aus Trainings. Ausnahme nur bei ausdrücklicher Wahl im
   Einzelfall, und **in V1 gar nicht** (siehe Nicht-Ziele).
7. **Opt-in.** Nichts wird automatisch geteilt oder veröffentlicht.
8. **Konto löschen:** Eigene Beiträge, geteilte Erfolge, Reaktionen und Bilder
   werden mit dem Konto gelöscht. Ausnahme: Kopien in Meldungen nach #386.
   Pinnwand-Beiträge einer Gruppe: siehe Entscheid E5.
9. **Kosten 0 Fr.:** Kein neuer Anbieter. Push über Expo (gratis), Daten und
   Bilder im bestehenden Supabase-Projekt (privater Bucket, signierte URLs). Keine
   automatische Bildprüfung durch Drittanbieter, keine KI-Moderation.
   Vor PR mit Bildern Speicherkontingent im Supabase-Dashboard prüfen.
10. **Notbremse ohne OTA:** Neue Tabelle `community_switches` (eine Zeile pro
    Funktion, `enabled boolean`). Alle Schreibfunktionen prüfen den Schalter.
    So kann das Team eine Funktion bei Missbrauch sofort stoppen (SQL-Editor,
    `service_role`). Die App blendet dann den Schreib-Knopf aus.
11. **Personendaten:** Keine echten Namen in Tests, Fixtures, Mockups oder im Repo.

---

## 3. Funktion A – Fortschritt teilen

### Ziel
Ein erreichtes Abzeichen, eine bestandene Prüfung oder einen Meilenstein mit
einem Tipp den eigenen Kontakten oder einer Trainingsgruppe zeigen. Die anderen
können mit einer «Pfote» reagieren. Das motiviert und hält Gruppen zusammen,
ohne dass Trainingsdaten offengelegt werden.

### Was geteilt werden kann (V1)
| Art | Quelle | Inhalt der Karte |
|---|---|---|
| Abzeichen | `features/badges` | Abzeichen-ID, Stufe (I–III), Datum |
| Prüfung | Prüfungsbuch, nur `bestanden` | Prüfungsart/-stufe aus dem Katalog, Datum, optional Punkte und Prädikat (eigener Schalter) |
| Meilenstein | neu, rein aus Feed berechnet | z. B. «50. Training», «10 Fährten», «1 Jahr mit ANYVO»; Zahl + Datum |

Dazu immer: Hundename (abschaltbar), optional ein kurzer eigener Text
(höchstens 280 Zeichen). **Nie:** Ort, Fährte, Wetter, Notizen, Richter:in,
Verein der Prüfung, Gesundheit, Fotos aus dem Training.

### Wer sieht was
- Pro Eintrag wählt man genau **eine** Zielgruppe: «Meine Kontakte» (bestätigte
  Verbindungen, nicht blockiert) **oder** eine bestimmte Trainingsgruppe (Leitung
  und aktive Mitglieder). Kein «öffentlich» in Funktion A.
- Standard beim Teilen-Dialog: nichts vorausgewählt, Knopf erst nach Wahl aktiv.
- Wer die Gruppe verlässt oder den Kontakt beendet, sieht die Karte nicht mehr.
- Die eigene Liste «Ich teile» (wie #399) zeigt alle geteilten Erfolge, mit
  «Nicht mehr teilen».

### Wo es erscheint
- Anyvis: neuer Abschnitt **«Neuigkeiten»** oberhalb der Gespräche, höchstens
  3 Karten, «Alle anzeigen» öffnet die Liste.
- Gruppe: Erfolge, die mit der Gruppe geteilt wurden, erscheinen auf der
  Pinnwand der Gruppe (Funktion B) als kleine Karte, nicht im Chat.
- Auslöser zum Teilen: beim Erreichen eines Abzeichens (bestehende
  Feier-Anzeige) ein zusätzlicher Knopf «Teilen …», im Prüfungsbuch beim Eintrag
  «Teilen …». Nie automatisch.

### Datenmodell (Migration, additiv)
```
community_shares
  id uuid pk, author_id uuid → auth.users on delete cascade,
  kind text check in ('badge','exam','milestone'),
  payload jsonb  -- Whitelist, CHECK auf Länge ≤ 1000 und erlaubte Schlüssel
  dog_name text null (≤ 60), note text null (≤ 280),
  audience text check in ('contacts','group'), group_id uuid null → training_private_groups on delete cascade,
  created_at, withdrawn_at, hidden_at, hidden_by
  check ((audience='group') = (group_id is not null))

community_share_reactions
  share_id → community_shares on delete cascade, user_id → auth.users on delete cascade,
  created_at, primary key (share_id, user_id)
```
Funktionen: `community_share_create`, `community_share_withdraw`,
`community_share_list(p_scope, p_group, p_before, p_limit)`,
`community_share_react(p_share, p_on)`, `community_share_report(...)`.
Doppel-Schutz: dieselbe Art + derselbe Schlüssel (z. B. `badge:streakWeeks:2`)
kann pro Person nur einmal aktiv geteilt sein (Unique-Index auf
`author_id, kind, payload->>'key'` wo `withdrawn_at is null`).
Ratenbremse: höchstens 10 Teilungen pro Tag.

### Moderation
- Melden (alle Gründe wie heute), Blockieren aus der Karte heraus.
- Gruppenleitung kann eine Karte in ihrer Gruppe ausblenden (wie Chat).
- Eigener Text wird gegen die Wortliste (siehe Funktion C) geprüft; Treffer →
  Hinweis «Bitte formuliere das anders», nicht speichern.
- Aufbewahrung wie Regel 5 und #386.

### Datenschutz
- Einwilligung pro Eintrag (Teilen-Dialog zeigt «Das sehen: …»).
- Daten sind Momentaufnahmen: Wird ein Prüfungseintrag später geändert oder
  gelöscht, bleibt die geteilte Karte, bis man sie zurückzieht. Beim Löschen
  einer Prüfung fragt die App «Auch die geteilte Karte entfernen?» (Standard: ja).
- Löschen des Kontos löscht alle Karten und Reaktionen (cascade).
- Datenschutzerklärung Abschnitt 2 und 3: neuer Punkt «Geteilte Erfolge».

### Push-Mitteilungen
- Neue geteilte Erfolge: **keine Push** (kein Spam), nur der Zähler in Anyvis.
- Reaktionen: höchstens eine Sammel-Mitteilung pro Tag («3 Pfoten für Bellas
  Abzeichen»), Standard aus, abschaltbar (Entscheid E3).

### Kosten
Keine. Nur Tabellen und Funktionen in der bestehenden Datenbank; keine Bilder.

### Nicht-Ziele (V1)
- Keine Kommentare (dafür gibt es Chat und Gruppenchat).
- Keine Fährtenkarte, kein Ort, keine Trainingsdetails, kein Foto.
- Kein öffentliches Teilen, kein Teilen nach aussen (Instagram usw.); später
  höchstens als Bild ohne Daten über das Teilen-Menü des Geräts.
- Keine Rangliste, kein Vergleich zwischen Personen.

---

## 4. Funktion B – Pinnwand pro Trainingsgruppe / Verein

### Ziel
Ein ruhiger Ort für wichtige Infos einer Gruppe oder eines Vereins:
«Platz am Samstag gesperrt», «Anmeldung Prüfung bis 15.1.», Fotos vom
Vereinsanlass. Anders als im Chat geht nichts im Verlauf unter.

### Wer sieht was
- Lesen: Leitung (owner, organizer) und aktive Mitglieder der Gruppe
  (`left_at is null`). In einer beendeten Gruppe nur noch lesen.
- Schreiben: Standard **nur die Leitung**. Die Leitung kann in den
  Gruppeneinstellungen «Mitglieder dürfen Beiträge schreiben» einschalten
  (Entscheid E2).
- Anheften: nur die Leitung, höchstens 3 angeheftete Beiträge.
- Verein = Trainingsgruppe mit Vereins-Abo. Es gibt keine eigene Vereins-Pinnwand
  über mehrere Gruppen (Nicht-Ziel V1).

### Inhalt eines Beitrags
- Titel (≤ 80), Text (≤ 2000), optional **1 Bild** (V1; mehrere Bilder später).
- Optional **Termin-Hinweis**: Datum + Uhrzeit + kurzer Ort als Freitext
  (z. B. «Vereinsplatz»), **keine Koordinaten**. Knopf «In meinen Kalender»
  legt einen normalen eigenen Termin an (wie Coach PR C, keine Verknüpfung).
  Hat die Gruppe einen veröffentlichten Gruppenplan (Spec 4), kann der Beitrag
  darauf verweisen.
- Optional «Gültig bis»: danach rutscht der Beitrag in «Ältere Beiträge»
  (wird nicht gelöscht).
- Geteilte Erfolge aus Funktion A erscheinen als kleine Karten dazwischen.

### Datenmodell (Migration, additiv)
```
group_board_posts
  id, group_id → training_private_groups on delete cascade,
  author_id → auth.users on delete set null, author_name text (1–60),
  title text, body text, image_path text null,
  event_at timestamptz null, event_place text null (≤ 80),
  plan_id uuid null, valid_until date null,
  pinned_at timestamptz null, pinned_by uuid null,
  created_at, edited_at, withdrawn_at, hidden_at, hidden_by

group_board_reads (group_id, user_id, last_read_at)   -- für «neu»-Punkt
group_notify_settings.board_post boolean default true  -- neue Spalte
training_private_groups: neue Spalte board_members_can_post boolean default false
group_notify_outbox.kind: zusätzlich 'board_post'
community_reports.source: zusätzlich 'board_post'
```
Storage: neuer **privater** Bucket `community-media`, Pfad
`board/<group_id>/<zufall>.jpg`. Lesen per signierter URL, ausgestellt von einer
Funktion, die vorher die Gruppenmitgliedschaft prüft. Hochladen nur durch
Berechtigte in den Pfad der eigenen Gruppe. Bild wird auf dem Gerät auf höchstens
1600 px Kante und JPEG ~0,7 verkleinert, Metadaten (EXIF inkl. GPS) werden dabei
entfernt (`expo-image-manipulator` schreibt keine EXIF-Daten mit; im Test prüfen).
Upload über `services/storageUpload.ts` (XHR-Weg wegen SDK-58-Falle).
Funktionen: `group_board_list`, `group_board_post`, `group_board_edit`
(nur eigener Beitrag, 24 h), `group_board_withdraw`, `group_board_hide`,
`group_board_pin`, `group_board_report`, `group_board_mark_read`.

### Moderation
- Melden durch alle Lesenden; Blockieren der verfassenden Person.
- Leitung: ausblenden, anheften, «Mitglieder dürfen schreiben» abschalten.
- Verfasser:in: bearbeiten (24 h), zurückziehen.
- Bild + Text der Meldungskopie: Aufbewahrung nach #386, gezogene/ausgeblendete
  Beiträge nach Regel 5.

### Datenschutz
- Bilder können Personen zeigen. Hinweis beim Hochladen: «Zeige nur Personen,
  die damit einverstanden sind.» Nutzungsbedingungen ergänzen.
- Keine Koordinaten, EXIF wird entfernt, Bilder nie öffentlich.
- Konto löschen: Text und Bild der eigenen Beiträge werden gelöscht (Entscheid E5).

### Push-Mitteilungen
- Neuer Beitrag: an alle Lesenden ausser der verfassenden Person, über
  `group_notify_outbox` (Art `board_post`), abschaltbar pro Gruppe. Text:
  «Neuer Beitrag in <Gruppe>: <Titel>». Kein Bild, kein Ort im Text.
- Bremse: höchstens 3 Pinnwand-Mitteilungen pro Gruppe und Tag.
- Bearbeiten, Anheften, Reaktionen: keine Push.

### Kosten
Keine neuen Dienste. Speicher: bei ~300 KB pro Bild und Grenze 100 Bilder pro
Gruppe ≈ 30 MB pro Gruppe. Im Supabase-Kontingent; vor PR B3 den aktuellen Plan
und den belegten Speicher im Dashboard prüfen.

### Nicht-Ziele (V1)
- Keine Kommentare unter Beiträgen (Rückfragen im Gruppenchat).
- Keine Umfragen, keine Anmeldelisten (dafür gibt es Gruppenpläne, Spec 4).
- Keine Videos, keine PDFs.
- Keine Pinnwand über mehrere Gruppen, keine öffentliche Vereinsseite.

---

## 5. Funktion C – Offene Community (Fragen an alle)

### Ziel
Fragen und Tipps mit Hundesportlerinnen und Hundesportlern ausserhalb der
eigenen Kontakte austauschen, z. B. «Wie übt ihr Winkel bei Junghunden?». Das ist
der heikelste Teil: Hier sehen sich Fremde. Deshalb klein und streng beginnen.

### Form in V1: «Fragen» statt Feed
- Eine Liste von **Fragen** mit **Antworten**, sortiert nach Sparte
  (IGP, Mantrailing, Obedience, …) und «neu». Kein Algorithmus, keine
  Empfehlungen, keine Reichweitenzahlen.
- Nur **Text** in V1 (Entscheid E4). Bilder erst, wenn Melden und Prüfen im
  Alltag funktionieren.
- Sichtbar **nur in der App für angemeldete Konten** (nicht im Web, nicht für
  Suchmaschinen).
- Teilnahme: Opt-in in «Mein Profil» → «Offene Community», dabei Benutzername
  nötig (PR #403) und Zustimmung zu den Community-Regeln. Wer nicht mitmacht,
  sieht den Bereich nur als Einladung.
- Absender:in wird nur mit **Benutzername** gezeigt, nie mit echtem Namen oder
  Hund (Hundename optional pro Frage).
- Keine Direktnachrichten an Fremde. Wer weiterreden will, nutzt die bestehende
  Kontaktanfrage (Zustimmung beider Seiten).

### Wer sieht was
| Inhalt | sichtbar für |
|---|---|
| Frage, Antworten | alle angemeldeten Konten mit Opt-in, ausser blockierte (beide Richtungen) |
| Benutzername | wie oben |
| Profil der Person | **nicht** über die Community; nur nach Kontaktbestätigung wie heute |
| Ort, Fährten, Hunde-Daten | nie |

### Datenmodell (Migration, additiv)
```
public_participants
  user_id pk → auth.users on delete cascade, joined_at, rules_version text,
  muted_until timestamptz null, banned_at timestamptz null, ban_reason text null

public_posts        -- Fragen
  id, author_id → auth.users on delete cascade, sparte text, title (≤ 120),
  body (≤ 2000), dog_name null, created_at, edited_at,
  withdrawn_at, hidden_at, hidden_reason text null, report_count int default 0

public_answers
  id, post_id → public_posts on delete cascade, author_id on delete cascade,
  body (≤ 2000), created_at, edited_at, withdrawn_at, hidden_at, hidden_reason,
  report_count int default 0

public_helpful (answer_id, user_id, pk)          -- «Hilfreich», eine Art Reaktion
public_word_filter (term text pk, level text check in ('block','review'))
moderation_actions                               -- Begründungen (DSA Art. 17)
  id, content_type, content_id, target_user_id, action text
  check in ('hide','restore','mute','ban','unban'), reason_code, explanation text,
  automated boolean, created_at, created_by
community_reports.source: zusätzlich 'public_post','public_answer'
```
Funktionen: `public_join`, `public_leave`, `public_list`, `public_get`,
`public_ask`, `public_answer`, `public_edit`, `public_withdraw`,
`public_helpful`, `public_report`, `public_my_actions` (eigene
Moderationsentscheide mit Begründung lesen), `public_appeal` (Widerspruch).

### Moderation (Pflichten und wie wir sie erfüllen)
1. **Filter vor dem Speichern:** Wortliste (`block` = nicht speichern, Hinweis an
   die Person; `review` = speichern, aber erst nach Prüfung zeigen). Pflege per
   SQL durch das Team. Keine kostenpflichtige Filter-API.
2. **Melden** bei jeder Frage und Antwort, Gründe wie heute plus «rechtswidrig»
   (neuer Grund `illegal`, mit Pflichtfeld «Warum?» – DSA Art. 16).
3. **Automatisches Ausblenden:** ab 3 Meldungen von verschiedenen Personen
   wird der Inhalt vorläufig ausgeblendet, bis das Team entscheidet
   (`automated = true` in `moderation_actions`).
4. **Blockieren** aus jeder Frage/Antwort; wirkt wie überall (Regel 3).
5. **Team-Prüfung:** Push an das Team bei jeder Meldung (#384). Ziel: Meldungen
   innerhalb von **24 Stunden** bearbeiten (Erwartung der App-Prüfung von Apple).
   Ablauf im Dashboard mit gespeicherten Abfragen; Entscheide werden in
   `moderation_actions` mit Grund festgehalten.
6. **Begründung an die betroffene Person** (DSA Art. 17): In der App unter
   «Mein Profil → Offene Community → Entscheide» mit Grund, Hinweis, ob
   automatisch, und Knopf «Widerspruch einlegen» (DSA Art. 20).
7. **Stummschalten / Sperren** wiederholt auffälliger Konten
   (`muted_until`, `banned_at`), nur für die offene Community, das übrige Konto
   bleibt unberührt.
8. **Neue Konten bremsen:** Teilnahme erst 7 Tage nach Kontoerstellung,
   höchstens 3 Fragen und 20 Antworten pro Tag.
9. **Notbremse:** `community_switches` (Regel 10).

### Pflichten: Apple, Google, Digital Services Act
Hinweis: Das ist eine fachliche Einordnung, keine Rechtsberatung. Vor der
Freischaltung anwaltlich prüfen lassen (steht bereits in `terms.tsx`).

**Apple App Store, Guideline 1.2 (nutzergenerierte Inhalte)** verlangt:
- eine Methode, anstössige Inhalte zu filtern → Wortliste (Punkt 1);
- einen Weg, anstössige Inhalte zu melden, und zeitnahe Reaktion → Melden,
  Push an das Team, Ziel 24 h (Punkte 2, 5);
- die Möglichkeit, missbräuchliche Personen zu blockieren → Blockieren;
- veröffentlichte Kontaktangaben → Kontakt-E-Mail in App, Datenschutz und
  App-Store-Eintrag (vorhanden, sichtbar in der Community verlinken).
- Aus der App-Prüfpraxis: Nutzungsbedingungen mit «keine Toleranz» für
  anstössige Inhalte, denen man vor der Teilnahme zustimmt → Opt-in mit
  Community-Regeln.
- Altersfreigabe: Im App-Store-Fragebogen und in der Play Console
  «nutzergenerierte Inhalte / Kommunikation unter Nutzern» angeben. Klären, ob
  das eine neue Store-Version braucht.

**Google Play (Richtlinie zu nutzergenerierten Inhalten)**: Nutzungsbedingungen
mit Regeln, Melden in der App, Blockieren, laufende Moderation. Gleiche Lösung.

**Digital Services Act (EU)** – ANYVO bietet die App in der EU an und speichert
Inhalte von Nutzerinnen und Nutzern; mit der offenen Community werden Inhalte
einem unbestimmten Kreis gezeigt. Damit gilt ANYVO dort als **Online-Plattform**.
- Für alle Hostingdienste (unabhängig von der Grösse):
  - Art. 11/12: Kontaktstelle für Behörden und für Nutzer:innen (E-Mail genügt,
    Sprache angeben).
  - **Art. 13: Rechtsvertretung in der EU**, weil ANYVO keine Niederlassung in
    der EU hat. Das kann Kosten verursachen → offener Entscheid E7. Gilt streng
    genommen schon für die heutigen Chats; die offene Community macht es
    dringender.
  - Art. 14: klare Nutzungsbedingungen zu Moderation und Werkzeugen (inkl.
    Wortfilter, automatisches Ausblenden).
  - Art. 16: Meldeverfahren für rechtswidrige Inhalte, mit Begründung,
    Bestätigung und Mitteilung des Entscheids an die meldende Person.
  - Art. 17: Begründung jeder Einschränkung an die betroffene Person.
  - Art. 18: Hinweise auf schwere Straftaten (Gefahr für Leib und Leben) an
    Behörden melden → Ablauf im Team festhalten.
- Zusätzlich für Online-Plattformen (Art. 20–28). Kleinst- und Kleinunternehmen
  sind nach Art. 19 davon weitgehend ausgenommen; ANYVO dürfte darunter fallen
  (prüfen). Trotzdem sinnvoll und günstig, weil schon im Modell vorgesehen:
  internes Beschwerdeverfahren (Widerspruch, Art. 20), Schutz vor Missbrauch des
  Meldens (Art. 23), keine manipulativen Muster (Art. 25), kein Profiling für
  Minderjährige (Art. 28; Mindestalter ist 16).
  Angabe der durchschnittlichen monatlich aktiven Nutzer:innen (Art. 24)
  auf Anfrage bereithalten.
- **Schweiz:** Kein DSA. Das geplante Bundesgesetz über Kommunikationsplattformen
  zielt auf sehr grosse Plattformen. Es gilt das revDSG (Einwilligung, Auskunft,
  Löschung) wie heute.

### Datenschutz
- Opt-in mit Zustimmung zu Community-Regeln (Version gespeichert).
- Nur Benutzername sichtbar; kein Profil, kein Ort, keine Hunde-Daten.
- «Offene Community verlassen»: eigene Fragen und Antworten werden gelöscht oder
  bleiben anonym als «Ehemaliges Mitglied» (Entscheid E6). Konto löschen
  löscht alles (cascade), ausser Kopien in Meldungen (#386).
- Moderationsentscheide (`moderation_actions`): 6 Monate nach Entscheid
  löschen, ausser `keep` – gleich wie #386.
- Datenschutzerklärung: neue Punkte in 2, 3 (Zweck: Austausch, Moderation;
  Grundlage: Einwilligung bzw. berechtigtes Interesse für Moderation), 8
  (Speicherdauer). Abschnitt 4 unverändert (kein neuer Anbieter).

### Push-Mitteilungen
- Neue Antwort auf **meine** Frage: Push, abschaltbar, höchstens eine pro Frage
  und Stunde.
- Entscheid zu meiner Meldung oder zu meinem Inhalt: Push «Es gibt einen
  Entscheid zu deiner Meldung» ohne Inhalt.
- Keine Push für neue Fragen anderer.

### Kosten
Keine neuen Dienste. Moderation braucht aber **Zeit** im Team (Ziel 24 h).
Offener Kostenpunkt: EU-Rechtsvertretung (E7).

### Nicht-Ziele (V1)
- Kein Feed mit Algorithmus, keine Follower, keine Likes-Zähler auf Personen.
- Keine Bilder, Videos, Links mit Vorschau.
- Keine Direktnachrichten an Fremde, keine Suche nach Personen in der Community.
- Keine Standorte, keine «Trainingspartner in der Nähe» (wäre ein eigenes
  Thema mit Standortschutz, siehe alte CONNECT-Idee).
- Keine Web-Ansicht, keine öffentlichen Links.

---

## 6. Umsetzung in kleinen PRs

Reihenfolge: zuerst A (risikoarm, nur Bekannte), dann B (Gruppe, Bilder), zuletzt
C (Fremde). Jede Migration zuerst auf Staging; Production nur mit ausdrücklicher
Freigabe. Alle Community-PRs: Testweg **«Vorher»** (Gerätetest mit zwei
Testkonten vor der Production-OTA). Alle nötigen nativen Module
(`expo-image-picker`, `expo-image-manipulator`, `expo-notifications`) sind schon
im Build → **kein nativer Build nötig**.

| PR | Inhalt | Migration | Auslieferung | Testweg |
|---|---|---|---|---|
| **G1** | Grundlage: `community_switches`, `community_reports` neue Quellen + `content_id` + Grund `illegal`, `moderation_actions`, Purge-Job für zurückgezogene Inhalte (Regel 5) | ja | keine (nur DB) | SQL-Fälle auf Staging |
| **A1** | `community_shares`, Reaktionen, Funktionen | ja | keine | SQL-Fälle auf Staging |
| **A2** | App: «Teilen …» bei Abzeichen und Prüfung, Teilen-Dialog, «Neuigkeiten» in Anyvis, «Ich teile», Melden/Blockieren/Ausblenden, Rechtstexte | nein | OTA | Vorher |
| **A3** | Meilensteine (rein berechnet) + optionale Sammel-Push für Pfoten | nein / ja (falls Push) | OTA | Vorher |
| **B1** | `group_board_posts`, Reads, Gruppen-Schalter, Outbox-Art `board_post`, Funktionen | ja | keine | SQL-Fälle auf Staging |
| **B2** | App: Pinnwand in der Gruppe (Text, Termin-Hinweis, anheften, ausblenden, melden), Push | nein | OTA | Vorher |
| **B3** | Bilder: Bucket `community-media`, Storage-Policies, Upload, EXIF weg, signierte URLs; geteilte Erfolge auf der Pinnwand | ja | OTA | Vorher |
| **C0** | Nur Doku: Community-Regeln, AGB/Datenschutz-Entwurf, Moderationsablauf (24 h, Art. 18), Entscheid E7 | nein | – | anwaltliche Prüfung |
| **C1** | `public_*`-Tabellen, Wortfilter, Ratenbremsen, Auto-Ausblenden, Funktionen | ja | keine | SQL-Fälle auf Staging |
| **C2** | App: Opt-in, Fragen/Antworten, Melden mit «rechtswidrig», Blockieren, Entscheide + Widerspruch, Push. **Schalter in `community_switches` bleibt aus.** | nein | OTA | Vorher |
| **C3** | Freischaltung: Rechtstexte live, Altersfreigabe in App Store Connect / Play Console, Schalter an | nein | Store-Angaben (evtl. Version) | Vorher, mit Moderations-Probelauf |

Pro PR wie immer: Tests, TypeScript, ESLint, `git diff --check`; nur
Ausgeführtes melden. Gestapelte PRs vermeiden; jeder PR ab frischem `origin/main`.

## 7. Entscheide

Am 2026-12-04 hat die Nutzerin alle Vorschläge bestätigt («Entscheide wie
vorgeschlagen»), ausser E7: Das klärt sie anwaltlich.

| Nr | Frage | Entscheid |
|---|---|---|
| E1 | Reihenfolge A → B → C? | Ja. C erst nach Rechtsprüfung und wenn A/B einige Wochen ohne Probleme laufen. |
| E2 | Wer darf auf die Pinnwand schreiben? | Standard nur Leitung; Leitung kann Mitglieder freischalten. |
| E3 | Push für Pfoten (Reaktionen)? | Höchstens eine Sammel-Push pro Tag, Standard aus. |
| E4 | Offene Community mit Bildern? | V1 nur Text. |
| E5 | Pinnwand-Beiträge bei Kontolöschung? | Text und Bild löschen, Platzhalter «Gelöschtes Konto · Beitrag entfernt» (wie #394). |
| E6 | Beim Verlassen der offenen Community: eigene Fragen/Antworten? | Fragen und Antworten löschen; Antworten anderer unter einer gelöschten Frage verschwinden mit. Alternative: anonym stehen lassen. |
| E7 | EU-Rechtsvertretung (DSA Art. 13) | **Offen:** Die Nutzerin klärt das anwaltlich (Fragen siehe Abschnitt 8). Ohne Klärung kein Start von C (PR C0–C3). A und B hängen nicht davon ab. |
| E8 | Wer moderiert, wie schnell? | Die Konten aus `community_report_notify_recipients`; Ziel 24 h; Vertretung bei Ferien festlegen, sonst Schalter aus. |
| E9 | Offene Community für alle Abos oder nur bezahlte? | Lesen für alle, Schreiben für alle mit 7-Tage-Frist. Bezahlschranke senkt Spam, aber auch Nutzen. |
| E10 | Prüfungspunkte beim Teilen zeigen? | Eigener Schalter, Standard aus (nur «bestanden»). |

## 8. Fragen für die anwaltliche Prüfung (E7)

Hintergrund: ANYVO wird aus der Schweiz betrieben, hat keine Niederlassung in
der EU, bietet die App aber in der EU an (EU-Stores, Sprache de-DE). Nach dem
Digital Services Act (DSA) muss ein solcher Anbieter für «Vermittlungsdienste»
schriftlich eine **Rechtsvertretung in einem EU-Land** benennen (Art. 13). Die
Behörden wenden sich dann an diese Stelle; sie kann für Verstösse mithaften.
Name, Postadresse, E-Mail und Telefon der Vertretung müssen der Aufsicht im
betreffenden Land gemeldet und öffentlich angegeben werden.

1. Ist ANYVO **heute schon** ein Hostingdienst im Sinne des DSA (gespeicherte
   Trainings, Fotos, Chats, Gruppenchat, geteilte Hunde), oder erst mit der
   offenen Community eine Online-Plattform?
2. Braucht ANYVO deshalb eine **EU-Rechtsvertretung nach DSA Art. 13** –
   schon jetzt oder erst mit Funktion C?
3. Braucht ANYVO zusätzlich eine **EU-Vertretung nach DSGVO Art. 27**
   (Schweizer Verantwortliche, die Daten von Personen in der EU bearbeitet)?
   Kann beides dieselbe Stelle übernehmen?
4. Gilt die Ausnahme für **Klein- und Kleinstunternehmen** (DSA Art. 19) für
   ANYVO, und welche Pflichten bleiben dann (Art. 11–18, Angabe der aktiven
   Nutzer:innen nach Art. 24)?
5. Wo und wie müssen **Kontaktstellen** (Art. 11 für Behörden, Art. 12 für
   Nutzer:innen) angegeben werden – reicht die bestehende Kontakt-E-Mail mit
   Angabe der Sprachen?
6. Reichen die geplanten **Nutzungsbedingungen und Community-Regeln**
   (Art. 14: Moderation, Wortfilter, automatisches Ausblenden) und das
   geplante Meldeverfahren mit Begründung und Widerspruch (Art. 16, 17, 20)?
7. **Art. 18:** An welche Behörde meldet ANYVO Hinweise auf schwere Straftaten
   (Gefahr für Leib und Leben), wenn betroffene Personen in der Schweiz bzw. in
   der EU sind?
8. Welche **Kosten und Vertragspflichten** entstehen mit einer Vertretung
   (Haftung, Vollmacht, Erreichbarkeit)? Gibt es eine günstige Lösung für ein
   kleines Angebot?
