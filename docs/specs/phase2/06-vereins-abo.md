# Spec 6 · Vereins-Abo «Verein»

Stand: 2026-11-30 · Status: **Entwurf, Freigabe der Nutzerin offen**
Testweg: **Vorher** (Abo, Rechte, Gruppendaten)
Konzept und Mockup: Projektordner `marketing/vereine/05-vereins-abo-konzept.md`, `05-vereins-abo-mockup.png`

## Entscheide der Nutzerin (2026-11-30)

- Eigenes Abo «Verein», **Active ist enthalten**. Niemand braucht vorher Active.
- Die Käufer:in hat Platz 1. Bis zu **5 Plätze** gehen an Mitglieder der Gruppe.
  Ein Platz = Active für dieses Konto, solange das Abo läuft. Mitglieder zahlen nichts.
- Das Abo hängt an einer **bestehenden Gruppe** (Verein = Gruppe, wie Spec 4).
  Keine Daten werden kopiert oder verschoben.
- Wer schon Active hat, wechselt per Store-Upgrade (gleiche Abo-Gruppe), ohne doppelt zu zahlen.
- Verkauf **immer als In-App-Abo** (iOS + Android). Rechnung höchstens zusätzlich und nur
  ausserhalb der App beworben (Store-Regeln geprüft 30.11., siehe Konzept).
- Prüfungsplaner PR 2 (Vereinsprüfungen) nutzt `gd_active()` und zählt Vereinsplätze automatisch.

Offen: Preis (Vorschlag CHF 29/Mt. oder 249/Jahr), Gratis-Aktion (6 Monate für die ersten 10 Vereine).

## Warum

Heute braucht jede Organisator:in eines Vereins ein eigenes ACTIVE. Vereine zahlen lieber
einmal für mehrere Leute. Mitglieder bleiben gratis.

## Was die Funktion kann

1. **Abo-Seite** (`app/premium.tsx`): Karte «Verein» neben Newbie, Active, Trainer.
   Kauf startet aus der **Gruppe** («Vereins-Abo starten»), damit klar ist, zu welcher Gruppe es gehört.
   Ohne eigene Gruppe: Hinweis «Erstelle zuerst eine Gruppe».
2. **Platzverwaltung in der Gruppe** (nur Käufer:in): «3 von 5 belegt», bei Mitgliedern
   «Platz geben» / «Platz entziehen». Bestehende Organisator:innen bekommen beim Start
   automatisch Plätze (bis 5).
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
- Keine zusätzlichen Plätze über 5 (später möglich).
- Kein eigenes Objekt «Verein», keine Vereinsverwaltung (Beiträge, Kasse).
- Keine Änderung an Aufzeichnung, Fährtenlogik, Gruppenrechten ausser «hat ACTIVE».
- Vereinslogo (Upload) erst in einer späteren Version.

## Datenmodell (nur additiv)

Alle Tabellen für die App gesperrt (RLS ohne Client-Policies), Zugriff nur über geprüfte RPCs
wie bei `training_private_*`.

- `club_plans`: `id`, `group_id` (FK `training_private_groups`, unique solange aktiv),
  `owner_user_id`, `source` (`store` | `grant`), `seat_limit` (Standard 5),
  `active_until` (aus Store-Abo bzw. Grant), `created_at`, `ended_at`.
- `club_seats`: `club_plan_id`, `user_id`, `granted_at`, `revoked_at`.
  Ein Konto hat höchstens einen aktiven Platz. Platz 1 = Käufer:in, nicht entziehbar.
- Helfer `public.club_seat_active(user uuid) returns boolean` (security definer):
  aktiver Platz in einem `club_plans` mit `active_until > now()` und Mitgliedschaft in der Gruppe.

## Server-Änderungen

- `tracking_private_active_initiator()` → `subscription_verified_initiator_v1() or club_seat_active(auth.uid())`.
  `subscription_verified_initiator_v1` bleibt unverändert (Definition nur in Production).
- `is_pro_member(uuid)` (Quotas) erkennt zusätzlich `club_seat_active`.
- RPC `club_plan_v1(action, request)`: `status`, `seat_grant`, `seat_revoke`, `start_grant`
  (nur service_role, für die Gratis-Aktion). Rechte: nur Owner verteilt Plätze; Ziel muss aktives
  Gruppenmitglied sein; Limit serverseitig.
- Store: Produkt-IDs `anyvo_club_monthly`, `anyvo_club_yearly` (Namen vorläufig) im Normalizer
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
| A | Tabellen, `club_seat_active`, Erkennung in `gd_active`-Kette und `is_pro_member`, RPC inkl. `start_grant`, Client-Capability, Platzverwaltung in der Gruppe | ja | ja | Vorher |
| B | Store-Abo: Plan `club`, Normalizer/Webhook, Kauf aus der Gruppe, Karte auf der Abo-Seite | evtl. klein | ja, nach Store-Einrichtung | Vorher |

PR A ist allein nützlich: Die Gratis-Aktion läuft über `start_grant` (MASTER II, Freigabe),
ohne Store. PR B erst nach Store-Produkten und nach Klärung von Issue #7.

## Abhängigkeiten und Risiken

- **Issue #7** (bezahltes Abo wird nicht freigeschaltet): PR B baut auf derselben
  Server-Autorität auf. PR B erst nach Ursache und Fix von #7.
- `subscription_verified_initiator_v1` ist nur in Production definiert; lokale Tests stubben ihn
  (wie bestehende `supabase/local/*_cases.sql`).
- Migrationsreihenfolge: Vereins-Abo `20261130…`, Prüfungsplaner PR 2 ab `20261201120000`.
- Store-Upgrade-Verhalten (Abo-Gruppe Founder/Active/Trainer/Verein, Google-Ersetzungsmodus)
  vor PR B prüfen.

## Abnahmekriterien

- Platz geben → Mitglied kann sofort Gruppe erstellen, Gruppentraining starten, Trainingstag
  planen und hat ACTIVE-Quotas; Platz entziehen → wieder Newbie, alle Daten unverändert.
- Höchstens 5 aktive Plätze, auch bei gleichzeitigen Anfragen (serverseitig).
- Nur Owner verteilt Plätze; Nicht-Mitglieder bekommen keinen Platz; verlässt ein Mitglied die
  Gruppe, endet sein Platz.
- Abo abgelaufen → alle Plätze wirkungslos, keine Daten gelöscht.
- Eigenes Active / Founder / Lifetime eines Platzinhabers bleibt unberührt.
- Tests: Unit (Capabilities, Plan-Meta), SQL-Fälle lokal (Rechte, Limit, Ablauf, Austritt),
  TypeScript, ESLint, `git diff --check`.
