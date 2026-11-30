# Spec 6 · Vereins-Abo «Verein»

Stand: 2026-11-30 · Status: **Entwurf, Freigabe der Nutzerin offen**
Testweg: **Vorher** (Abo, Rechte, Gruppendaten)
Konzept und Mockup: Projektordner `marketing/vereine/05-vereins-abo-konzept.md`, `05-vereins-abo-mockup.png`

## Entscheide der Nutzerin (2026-11-30)

- Eigenes Abo «Verein», **Active ist enthalten**. Niemand braucht vorher Active.
- Die Käufer:in hat Platz 1. **6 Organisator-Plätze inklusive, mehr gegen Aufpreis** (Nutzerin 30.11.). Umsetzung als Stufen im Store (siehe unten): Jede Person,
  die in der Gruppe Organisator:in ist, hat Active, solange das Abo läuft. Mitglieder zahlen nichts.
- Das Abo hängt an einer **bestehenden Gruppe** (Verein = Gruppe, wie Spec 4).
  Keine Daten werden kopiert oder verschoben.
- Wer schon Active hat, wechselt per Store-Upgrade (gleiche Abo-Gruppe), ohne doppelt zu zahlen.
- Verkauf **immer als In-App-Abo** (iOS + Android). Rechnung höchstens zusätzlich und nur
  ausserhalb der App beworben (Store-Regeln geprüft 30.11., siehe Konzept).
- Prüfungsplaner PR 2 (Vereinsprüfungen) nutzt `gd_active()` und zählt Vereinsplätze automatisch.

Offen: Preis (Vorschlag CHF 29/Mt. oder 249/Jahr, bei unbegrenzten Plätzen evtl. höher), Gratis-Aktion (6 Monate für die ersten 10 Vereine).

## Warum

Heute braucht jede Organisator:in eines Vereins ein eigenes ACTIVE. Vereine zahlen lieber
einmal für mehrere Leute. Mitglieder bleiben gratis.

## Was die Funktion kann

1. **Abo-Seite** (`app/premium.tsx`): Karte «Verein» neben Newbie, Active, Trainer.
   Kauf startet aus der **Gruppe** («Vereins-Abo starten»), damit klar ist, zu welcher Gruppe es gehört.
   Ohne eigene Gruppe: Hinweis «Erstelle zuerst eine Gruppe».
2. **Platzverwaltung in der Gruppe** (nur Käufer:in): Ein Platz = Rolle Organisator:in.
   «Zur Organisator:in machen» gibt Active, «Rolle entfernen» nimmt es. Anzeige «4 Organisator:innen
   mit Active». Bestehende Organisator:innen haben beim Start automatisch Active.
3. **Wirkung eines Platzes:** alle ACTIVE-Funktionen (Client-Capabilities, Quotas, `gd_active`).
4. **Ende:** Abo läuft aus oder Platz wird entzogen → Konto ist wieder Newbie (oder behält
   eigenes Abo / Entitlement). **Keine Daten werden gelöscht oder verändert.**
5. **Hinweise:** Wer einen Platz bekommt und selbst ein Active bezahlt, sieht «Du kannst dein
   eigenes Active kündigen». Founder-Active-Kund:innen werden vor einem Upgrade gewarnt
   (Founder-Preis geht wahrscheinlich verloren).
6. **Gruppe:** Vereinsname und Kennzeichen «Vereins-Abo» oben in der Gruppe.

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
  `owner_user_id`, `source` (`store` | `grant`), `seat_limit` (aus Produkt: 6 / 12 / 20),
  `active_until` (aus Store-Abo bzw. Grant), `created_at`, `ended_at`.
- Keine eigene Platz-Tabelle: Platz = bestehende Rolle Organisator:in bzw. Besitz in
  `training_private_members` der Gruppe.
- Helfer `public.club_seat_active(user uuid) returns boolean` (security definer):
  Konto ist aktive:r Besitzer:in oder Organisator:in einer Gruppe mit `club_plans.active_until > now()`.

## Server-Änderungen

- `tracking_private_active_initiator()` → `subscription_verified_initiator_v1() or club_seat_active(auth.uid())`.
  `subscription_verified_initiator_v1` bleibt unverändert (Definition nur in Production).
- `is_pro_member(uuid)` (Quotas) erkennt zusätzlich `club_seat_active`.
- RPC `club_plan_v1(action, request)`: `status`, `start_grant` (nur service_role, für die
  Gratis-Aktion). Organisator-Rollen laufen über die bestehende Gruppen-RPC (nur Besitzer:in).
- **Platzstufen statt Einzelplätze:** Apple kennt keine Abos mit Stückzahl. Darum drei Stufen in derselben
  Abo-Gruppe wie Active (Upgrade/Downgrade macht der Store): **Verein 6**, **Verein 12**, **Verein 20**
  (Preisvorschlag CHF 29 / 39 / 49 pro Monat, Jahrespreise analog). Über 20 auf Anfrage (Grant durch MASTER II).
  Downgrade unter die belegten Plätze: Store-Wechsel gilt erst zum Periodenende; danach behalten die zuletzt
  ernannten Organisator:innen ihre Rolle, verlieren aber Active, bis die Besitzer:in Plätze neu verteilt. Keine Daten gehen verloren.
- Store: Produkt-IDs je Stufe monatlich/jährlich, z. B. `anyvo_club6_monthly` (Namen vorläufig) im Normalizer
  (`supabase/functions/_shared/normalizer.ts`) als Plan `club` (Rang wie `active`), Webhook setzt
  `club_plans.active_until` für die Gruppe der Käufer:in. Gruppen-Zuordnung beim Kauf über
  RevenueCat-Attribut `club_group_id`, serverseitig gegen Gruppenbesitz geprüft.

## Client-Änderungen

- `features/subscription/plans.ts`: Plan `club`, `PLAN_META.club`, Produkt-IDs.
- `services/capabilityService.ts`: Vereinsplatz → `pro_member` (wie `active_lifetime`).
- `app/premium.tsx`: Karte «Verein»; Kauf übergibt `club_group_id`.
- Gruppe (`features/training-groups`): Bereich «Vereins-Abo», Platzverwaltung, Hinweise.
- i18n de-CH / en.

## Umsetzung in PRs

| PR | Inhalt | Migration | OTA | Testweg |
|---|---|---|---|---|
| A | Tabelle `club_plans`, `club_seat_active`, Erkennung in `gd_active`-Kette und `is_pro_member`, RPC inkl. `start_grant`, Client-Capability, Anzeige in der Gruppe | ja | ja | Vorher |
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
- Store-Upgrade-Verhalten (Abo-Gruppe Founder/Active/Trainer/Verein, Google-Ersetzungsmodus)
  vor PR B prüfen.

## Abnahmekriterien

- Zur Organisator:in machen → Mitglied kann sofort Gruppe erstellen, Gruppentraining starten, Trainingstag
  planen und hat ACTIVE-Quotas; Rolle entfernen → wieder Newbie, alle Daten unverändert.
- Nur die Besitzer:in vergibt die Rolle; Nicht-Mitglieder haben keinen Platz; verlässt ein Mitglied die
  Gruppe, endet sein Platz.
- Abo abgelaufen → alle Plätze wirkungslos, keine Daten gelöscht.
- Eigenes Active / Founder / Lifetime eines Platzinhabers bleibt unberührt.
- Tests: Unit (Capabilities, Plan-Meta), SQL-Fälle lokal (Rechte, Limit, Ablauf, Austritt),
  TypeScript, ESLint, `git diff --check`.
