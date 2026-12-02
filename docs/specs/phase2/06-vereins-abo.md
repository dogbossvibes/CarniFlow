# Spec 6 · Vereins-Abo «Verein»

Stand: 2026-11-30 · Status: **Freigegeben von der Nutzerin am 2026-11-30** (Verein + Verein Plus, Preise)
Testweg: **Vorher** (Abo, Rechte, Gruppendaten)
Konzept und Mockup: Projektordner `marketing/vereine/05-vereins-abo-konzept.md`, `05-vereins-abo-mockup.png`

## Entscheide der Nutzerin (2026-11-30)

- Zwei Abos in **einer eigenen Store-Abo-Gruppe «Verein»** (Wechsel zwischen Stufen macht der Store),
  persönliches Active läuft unabhängig daneben. Freigegeben 30.11., 18:30: «das passt, bitte so umsetzen».
- **Verein** = Vereinsrechte für die Übungsleitung, **kein persönliches Active**: Gruppe erstellen,
  Gruppentraining starten, Trainingstage/Startliste/Ablauf planen, Vereinsprüfungen (Prüfungsplaner PR 2),
  Organisator-Rolle. Platz = Besitzer:in oder Organisator:in der Vereinsgruppe.
- **Verein Plus** = alles aus Verein **und Active für alle aktiven Mitglieder der Vereinsgruppe**,
  Stufe nach Mitgliederzahl.
- Preise (Active kostet aktuell CHF 5/Monat; Store ist die Quelle der Wahrheit, Jahresabo = 10 Monatspreise):

  | Abo | Grenze | CHF/Monat | CHF/Jahr |
  |---|---|---|---|
  | Verein 6 | 6 Organisator:innen | 15 | 150 |
  | Verein 12 | 12 Organisator:innen | 25 | 250 |
  | Verein 20 | 20 Organisator:innen | 35 | 350 |
  | Verein Plus 15 | 15 Mitglieder | 45 | 450 |
  | Verein Plus 30 | 30 Mitglieder | 79 | 790 |
  | Verein Plus 60 | 60 Mitglieder | 139 | 1390 |

  Grössere Vereine auf Anfrage (Grant durch MASTER II).
- Gruppenlimit: normal 50 Mitglieder. Gruppen mit aktivem Verein Plus dürfen bis zur gekauften
  Mitgliederzahl wachsen (z. B. Plus 60). Endet das Abo, bleibt niemand ausgeschlossen; nur neue Beitritte
  über 50 sind dann gesperrt (Entscheid 30.11.).
- Niemand braucht vorher Active. Mitglieder zahlen nichts. Die Käufer:in ist Besitzer:in der Gruppe.
- Das Abo hängt an einer **bestehenden Gruppe** (Verein = Gruppe, wie Spec 4).
  Keine Daten werden kopiert oder verschoben.
- Verkauf **immer als In-App-Abo** (iOS + Android). Rechnung höchstens zusätzlich und nur
  ausserhalb der App beworben (Store-Regeln geprüft 30.11., siehe Konzept).
- Keine Ausweis- oder Verbandsprüfung für Übungsleiter:innen.
- Prüfungsplaner PR 2 (Vereinsprüfungen) nutzt `gd_active()` und zählt Vereinsplätze automatisch.

Offen: Gratis-Aktion (Vorschlag 6 Monate für die ersten 10 Vereine).

## Warum

Heute braucht jede Organisator:in eines Vereins ein eigenes ACTIVE, nur um Gruppe und Trainingstage
zu führen. Vereine zahlen lieber einmal für die Vereinsfunktionen. Mitglieder bleiben gratis und bleiben
Kund:innen für ihr persönliches Active (kein günstiges Active über den Verein).

## Was die Funktion kann

1. **Abo-Seite** (`app/premium.tsx`): Karte «Verein» neben Newbie, Active, Trainer.
   Kauf startet aus der **Gruppe** («Vereins-Abo starten»), damit klar ist, zu welcher Gruppe es gehört.
   Ohne eigene Gruppe: Hinweis «Erstelle zuerst eine Gruppe».
2. **Platzverwaltung in der Gruppe** (nur Käufer:in): Ein Platz = Rolle Organisator:in.
   «Zur Organisator:in machen» gibt Vereinsrechte, «Rolle entfernen» nimmt sie. Anzeige «4 von 6 Plätzen».
   Bestehende Organisator:innen haben beim Start automatisch einen Platz (bis zum Limit).
3. **Wirkung eines Platzes:** nur die Vereinsrechte (Server: `gd_active`-Kette). **Nicht**:
   `is_pro_member`, Quotas, Client-`pro_member`, Smart Auswertung, Gesundheits-Premium.
4. **Ende:** Abo läuft aus oder Platz wird entzogen → keine Vereinsrechte mehr (ausser die Person hat
   eigenes Active). **Keine Daten werden gelöscht oder verändert**; bestehende Pläne bleiben lesbar.
5. **Verein Plus:** Jedes aktive Mitglied der Vereinsgruppe hat zusätzlich alle ACTIVE-Funktionen
   (Client-`pro_member`, `is_pro_member`/Quotas), bis zur Mitgliedergrenze. Über der Grenze: neue
   Beitritte bekommen kein Active (Besitzer:in sieht «30 von 30»), bestehende behalten es. Austritt → Active endet.
6. **Hinweis in der Gruppe/Abo-Seite:** «Der Vereinsplatz gilt für Vereinsfunktionen. Für deine eigenen
   Hunde gilt dein eigenes Abo.» Persönliches Active, Founder und Lifetime bleiben unberührt.
7. **Gruppe:** Vereinsname und Kennzeichen «Vereins-Abo» oben in der Gruppe.

## Nicht-Ziele (Version 1)

- Kein Kauf per Rechnung in der App, kein Link dorthin.
- Keine Trainer-Funktionen (Kundenverwaltung, Trainer-Code) im Vereins-Abo.
- Kein eigenes Objekt «Verein», keine Vereinsverwaltung (Beiträge, Kasse).
- Keine Änderung an Aufzeichnung, Fährtenlogik, Gruppenrechten ausser «hat ACTIVE».
- Vereinslogo (Upload) erst in einer späteren Version.

## Datenmodell (nur additiv)

Alle Tabellen für die App gesperrt (RLS ohne Client-Policies), Zugriff nur über geprüfte RPCs
wie bei `training_private_*`.

- `club_plans`: `id`, `group_id` (FK `training_private_groups`, unique solange aktiv),
  `owner_user_id`, `tier` (`club` | `club_plus`), `source` (`store` | `grant`),
  `seat_limit` (Organisator:innen bei `club`; Mitglieder bei `club_plus`),
  `active_until` (aus Store-Abo bzw. Grant), `created_at`, `ended_at`.
- Keine eigene Platz-Tabelle: Platz = bestehende Rolle Organisator:in bzw. Besitz in
  `training_private_members` der Gruppe.
- Helfer `public.club_seat_active(user uuid) returns boolean` (security definer):
  Konto ist aktive:r Besitzer:in oder Organisator:in einer Gruppe mit `club_plans.active_until > now()`.

## Server-Änderungen

- `tracking_private_active_initiator()` → `subscription_verified_initiator_v1() or club_seat_active(auth.uid())`.
  `subscription_verified_initiator_v1` bleibt unverändert (Definition nur in Production).
  Vorher prüfen, dass diese Kette **nur** Gruppen-/Vereinsaktionen schützt (Stand 30.11.: `gd_active` in
  `training_group_*` und `training_group_plan_v1`). Version 1: ein Platz gilt für Gruppenfunktionen
  allgemein, nicht nur in der Vereinsgruppe (Untergruppen wie «Fährtengruppe Samstag» möglich).
- `is_pro_member(uuid)` (Quotas) erkennt zusätzlich `club_plus_member_active(uuid)` (nur Verein Plus).
- Helfer `public.club_plus_member_active(user uuid)`: aktives Mitglied einer Gruppe mit `tier='club_plus'`,
  `active_until > now()` und innerhalb `seat_limit` (älteste Beitritte zuerst).
- RPC `club_plan_v1(action, request)`: `status`, `start_grant` (nur service_role, für die
  Gratis-Aktion).
  Für Leitungen ohne ACTIVE: `club_plan_admin_v1('create_group')` legt die Gruppe für das Konto der
  Leitung an und schaltet sie im selben Schritt frei (Entscheid 02.12.). Organisator-Rollen laufen über die bestehende Gruppen-RPC (nur Besitzer:in).
- **Stufen statt Stückzahl:** Apple kennt keine Abos mit Stückzahl. Darum sechs Stufen (siehe Tabelle oben)
  in **einer eigenen** Abo-Gruppe «Verein». Downgrade unter die belegten Plätze: gilt zum Periodenende;
  danach verlieren die zuletzt ernannten Organisator:innen die Vereinsrechte, bis die Besitzer:in neu verteilt. Keine Daten gehen verloren.
- Store: Produkt-IDs je Stufe monatlich/jährlich, z. B. `anyvo_club6_monthly` (Namen vorläufig) im Normalizer
  (`supabase/functions/_shared/normalizer.ts`) als **eigene Vereins-Autorität neben** dem persönlichen Plan
  (nicht im Rang-Vergleich mit Active), Webhook setzt
  `club_plans.active_until` für die Gruppe der Käufer:in. Gruppen-Zuordnung beim Kauf über
  RevenueCat-Attribut `club_group_id`, serverseitig gegen Gruppenbesitz geprüft.

## Client-Änderungen

- `features/subscription/plans.ts`: Plan `club`, `PLAN_META.club`, Produkt-IDs.
- `services/capabilityService.ts`: Verein Plus → `pro_member`; Verein → **kein** `pro_member`, neues Flag `clubSeat` (nur für Gruppen-UI: «Gruppe
  erstellen», «Training starten», «Trainingstag planen» freigeben).
- `app/premium.tsx`: Karte «Verein»; Kauf übergibt `club_group_id`.
- Gruppe (`features/training-groups`): Bereich «Vereins-Abo», Platzverwaltung, Hinweise.
- i18n de-CH / en.

## Umsetzung in PRs

| PR | Inhalt | Migration | OTA | Testweg |
|---|---|---|---|---|
| A | Tabelle `club_plans`, `club_seat_active`, Erkennung in `gd_active`-Kette und (Plus) `is_pro_member`, RPC inkl. `start_grant`, Client-Flag `clubSeat` / Plus → `pro_member`, Anzeige in der Gruppe | ja | ja | Vorher |
| B | Store-Abo: Plan `club`, Normalizer/Webhook, Kauf aus der Gruppe, Karte auf der Abo-Seite | evtl. klein | ja, nach Store-Einrichtung | Vorher |

PR A ist allein nützlich: Die Gratis-Aktion läuft über `start_grant` (MASTER II, Freigabe),
ohne Store. PR B erst nach Store-Produkten und nach Klärung von Issue #7.

## Abhängigkeiten und Risiken

- **Issue #7** (bezahltes Abo wird nicht freigeschaltet): PR B baut auf derselben
  Server-Autorität auf. PR B erst nach Ursache und Fix von #7.
- `subscription_verified_initiator_v1` ist nur in Production definiert; lokale Tests stubben ihn
  (wie bestehende `supabase/local/*_cases.sql`).
- Migrationsreihenfolge: Vereins-Abo `20261130…`, Prüfungsplaner PR 2 ab `20261201120000`.
- **Missbrauch:** durch die Platzstufen begrenzt (`club_plans.seat_limit` serverseitig aus dem gekauften Produkt).
  Keine Ausweis- oder Verbandsprüfung (kein zentrales Register, Datenschutz).
- Store: eigene Abo-Gruppe «Verein» neben Founder/Active/Trainer; Google-Basispläne je Stufe vor PR B prüfen.

## Abnahmekriterien

- Zur Organisator:in machen → Mitglied kann sofort Gruppe erstellen, Gruppentraining starten, Trainingstag
  planen; **Quotas, Hundeanzahl und Smart Auswertung bleiben wie im eigenen Abo** (Newbie bleibt Newbie);
  Rolle entfernen → keine Vereinsrechte, alle Daten unverändert.
- Höchstens `seat_limit` Plätze mit Vereinsrechten (Verein) bzw. Mitglieder mit Active (Plus), serverseitig.
- Verein Plus: Mitglied tritt bei → hat Active; tritt aus → Active endet; Daten bleiben.
- Nur die Besitzer:in vergibt die Rolle; Nicht-Mitglieder haben keinen Platz; verlässt ein Mitglied die
  Gruppe, endet sein Platz.
- Abo abgelaufen → alle Plätze wirkungslos, keine Daten gelöscht.
- Eigenes Active / Founder / Lifetime eines Platzinhabers bleibt unberührt.
- Tests: Unit (Capabilities, Plan-Meta), SQL-Fälle lokal (Rechte, Limit, Ablauf, Austritt),
  TypeScript, ESLint, `git diff --check`.
