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

Gratis-Aktion entschieden am 2026-12-04: ja, 6 Monate für die ersten 10 Vereine (siehe Teil B, E5).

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
  danach verlieren die zuletzt **beigetretenen** Organisator:innen die Vereinsrechte (Server ordnet nach Beitritt, Entscheid E7 vom 04.12.), bis die Besitzer:in neu verteilt. Keine Daten gehen verloren.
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
| B | Store-Abo: Plan `club`, Normalizer/Webhook, Kauf aus der Gruppe, Karte auf der Abo-Seite | ja (klein, additiv) | ja, nach Store-Einrichtung | Vorher |

Teil A ist live (Staging und Production, geprüft 04.12.). Teil B ist in kleine PRs aufgeteilt,
siehe Abschnitt **«Teil B – Umsetzungsplan»** am Ende.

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

---

## Teil B – Umsetzungsplan

Stand: 2026-12-04 · Status: **Entscheide E1–E8 von der Nutzerin am 2026-12-04 freigegeben** («Ja, so gelten»)
Testweg für alle Teile mit Kauf, Rechten oder Abo: **Vorher**. Noch kein Code, keine Migration,
keine Store-Änderung.

### 1. Was von Teil A gebaut und live ist (geprüft 04.12., nur lesend)

Live auf Staging und Production (alle Funktionen vorhanden, 0 Vereinspläne in beiden Datenbanken):

| Baustein | Wo | Stand |
|---|---|---|
| Tabelle `club_plans` (gesperrt, nur RPC), Platzregel `club_plan_rank`, `club_plan_used` | `20261130180000_club_plans.sql` | live |
| Vereinsrechte `club_rights_active`, Kette `tracking_private_active_initiator()` → `gd_active` | dito | live |
| Verein Plus → `club_plus_member_active` → `is_pro_member` (Quotas) | dito | live |
| `club_plan_v1('my_status' \| 'group_status')` (nur lesen) | dito, `…200000` ergänzt `seatUserIds` | live |
| Freischalten von Hand `club_plan_admin_v1('grant' \| 'end')` (nur service_role) | `20261130180000` | live |
| Gruppe anlegen + freischalten `club_plan_admin_v1('create_group')` | `20261204200000` | live |
| Gruppengrenze bis zur Plus-Stufe `training_private_member_cap` | `20261130190000` | live |
| Browser-Planer nur für Vereine `club_web_access_v1` | `20261208120000` | live |
| Client liest Status: `getMyClubStatus`, `getGroupClub` | `features/subscription/clubPlan.ts` | live |
| Plus → `pro_member`, Verein → nur `clubRights` | `services/capabilityService.ts` | live |
| Anzeige in der Gruppe: Stufe, «x von y», «Läuft bis», «Alle Plätze belegt» | `features/training-groups/GroupClubCard.tsx` | live |
| Mitgliederliste: Zusatz «Vereinsplatz» bzw. «ACTIVE über Verein» | `GroupDetailScreen.tsx` (`seatIds`) | live |
| «Zur Organisator:in machen» / «Rolle entfernen» | `GroupDetailScreen.tsx` `memberActions` → `training_group_join_v1('set_role')` (Spec 4) | live, aber **ohne Platzbezug** |

Was **fehlt**:

- **Kauf:** keine Store-Produkte, kein Plan `club` in `features/subscription/plans.ts`, keine Karte
  «Verein» in `app/premium.tsx`, kein Kauf aus der Gruppe.
- **Server-Autorität:** `normalizer.ts` (`products`), `provider.ts` (`catalog`), `ownership.ts` (`rank`)
  kennen nur Active, Founder und Trainer. Wichtig: Ein **aktives, unbekanntes Store-Abo** lässt die
  Prüfung heute absichtlich scheitern (`UNMAPPED_PROVIDER_AUTHORITY` im Normalizer,
  `PROVIDER_PRODUCT` in `provider.ts`). Ein gekauftes Vereins-Abo würde deshalb heute auch das
  **persönliche** Abo derselben Person blockieren (Freischaltung bleibt «ausstehend»).
- **Client-Kauflogik:** `lib/purchases.ts` `getActiveStoreProductId` nimmt notfalls das erste aktive
  Abo (`subs[0]`). Auf Android würde ein Wechsel Newbie → Active dann das **Vereins-Abo ersetzen**.
  `getCurrentStoreSubscription` meldet «unklar», wenn nur ein Vereins-Abo aktiv ist.
- **Zuordnung zur Gruppe:** kein RevenueCat-Attribut `club_group_id`, keine Bindung Store-Abo ↔ Gruppe.
- **Gratis-Aktion:** Die Spec nennt `club_plan_v1('start_grant')`. Gebaut ist stattdessen
  `club_plan_admin_v1('grant')` bzw. `('create_group')` (nur service_role). Das reicht für die
  Gratis-Aktion; es braucht keinen neuen Code, nur einen Ablauf (PR B5).
- **Platzverwaltung:** Es gibt nur die Anzeige. Die Rollenvergabe kennt keine Plätze:
  - Wer bei vollen Plätzen zur Organisator:in gemacht wird, bekommt die Rolle, aber **keinen Platz**.
    Niemand sieht einen Hinweis dazu.
  - `GroupClubCard` kappt die Zahl (`Math.min(used, limit)`). Bei 7 Organisator:innen und 6 Plätzen
    steht «6 von 6», die siebte Person fehlt in der Rechnung.
  - Es gibt keine Übersicht «mit Platz / ohne Platz» und keinen Knopf «Platz vergeben» in der Karte.
- **Kleiner Widerspruch Spec ↔ Code:** Die Spec sagt, bei zu wenig Plätzen verlieren «die zuletzt
  ernannten» Organisator:innen die Rechte. Der Server ordnet nach **Beitritt zur Gruppe**
  (`joined_at`), nicht nach Ernennung (Entscheid E7).

### 2. Grundsätze für Teil B

1. **Das persönliche Abo bleibt unberührt.** Vereinsprodukte laufen in einem eigenen Zweig der
   Server-Prüfung. Sie zählen nie im Rang-Vergleich Newbie/Active/Founder/Trainer und dürfen die
   Prüfung des persönlichen Abos nie scheitern lassen. Die Funktion `subscription_apply_owned_v1`
   (nur in Production, nicht im Repo versioniert) wird **nicht** geändert.
2. **Gleiche Server-Autorität wie bei Issue #7:** Kauf, Webhook und «Wiederherstellen» lösen nur
   eine Prüfung aus. Massgeblich ist allein der frisch gelesene RevenueCat-Stand (V1 + V2, nur
   Production-Käufe). Kein Client-Flag schaltet etwas frei.
3. **Nur additiv.** Bestehende Gruppen, Mitglieder, Trainings, Fährten und Pläne werden nie
   verändert oder gelöscht. Endet ein Abo, fallen nur Rechte weg.
4. **Fail-closed nur für den Verein:** Ist ein Vereinskauf unklar (falsche Gruppe, fremde Gruppe,
   unbekanntes Produkt), bleibt **nur der Verein** ausstehend. Das persönliche Abo wird trotzdem
   normal geprüft und gespeichert.

### 3. Store-Produkte

Eigene Abo-Gruppe **«Verein»** (Apple). Google kennt keine Abo-Gruppen; dort ist jede Stufe ein
eigenes Abo mit zwei Basisplänen. Vorgeschlagene IDs (endgültig ab Anlage, Apple-IDs können nie
wiederverwendet werden; Entscheid E1):

> **06.12.2026 (Nutzerin): nur 4 Abos im Store-Angebot:** `anyvo_club_6_monthly` (Verein 6, CHF 15, für kleine Vereine), `anyvo_club_12_monthly` (Verein 12, CHF 25), `anyvo_clubplus_30_monthly` (Plus 30, CHF 79), `anyvo_clubplus_60_monthly` (Plus 60, CHF 139). Grund: 6 Abos sind für Vereine unübersichtlich; Verein 6 bleibt für kleine Vereine. Die übrigen IDs bleiben im Code als Reserve und kommen nicht ins Offering `verein`; grössere Vereine per Mail/grant.
>
> **05.12.2026: nur Monatsabos anlegen (E2 geändert).** Die Jahresspalten unten bleiben als Reserve, werden im Store aber nicht angelegt.

| Stufe | Plätze | Apple monatlich | Apple jährlich | Google Abo-ID | Google Basispläne | CHF Monat / Jahr |
|---|---|---|---|---|---|---|
| Verein 6 | 6 Organisator:innen | `anyvo_club_6_monthly` | `anyvo_club_6_yearly` | `anyvo_club_6` | `monthly`, `yearly` | 15 / 150 |
| Verein 12 | 12 | `anyvo_club_12_monthly` | `anyvo_club_12_yearly` | `anyvo_club_12` | `monthly`, `yearly` | 25 / 250 |
| Verein 20 | 20 | `anyvo_club_20_monthly` | `anyvo_club_20_yearly` | `anyvo_club_20` | `monthly`, `yearly` | 35 / 350 |
| Verein Plus 15 | 15 Mitglieder | `anyvo_clubplus_15_monthly` | `anyvo_clubplus_15_yearly` | `anyvo_clubplus_15` | `monthly`, `yearly` | 45 / 450 |
| Verein Plus 30 | 30 | `anyvo_clubplus_30_monthly` | `anyvo_clubplus_30_yearly` | `anyvo_clubplus_30` | `monthly`, `yearly` | 79 / 790 |
| Verein Plus 60 | 60 | `anyvo_clubplus_60_monthly` | `anyvo_clubplus_60_yearly` | `anyvo_clubplus_60` | `monthly`, `yearly` | 139 / 1390 |

In RevenueCat heissen die Google-Produkte dann `anyvo_club_6:monthly` usw. Der Server übersetzt
jede Produkt-ID in **Stufe** (`club` | `club_plus`) und **Plätze** (`seat_limit`). Die Plätze kommen
nur aus dieser Tabelle im Server-Code, nie aus der App.

**Was die Nutzerin selbst anlegt** (erst nach dem Deploy von PR B1, siehe Reihenfolge):

*App Store Connect*
1. App ANYVO → Monetarisierung → Abonnements → **Abo-Gruppe erstellen**, Referenzname «Verein».
   Gruppen-Anzeigename (de, en): «ANYVO Verein».
2. In der Gruppe die 12 Abos aus der Tabelle anlegen: Referenzname (z. B. «Verein 6 monatlich»),
   Produkt-ID genau wie oben, Dauer 1 Monat bzw. 1 Jahr.
3. **Rangfolge** in der Gruppe (oben = höchste Stufe): Plus 60, Plus 30, Plus 15, Verein 20,
   Verein 12, Verein 6 (monatlich und jährlich derselben Stufe auf gleicher Höhe). Daraus leitet
   Apple ab: höhere Stufe = sofort, tiefere Stufe = ab nächster Periode.
4. Preise in CHF (Basisland Schweiz) wie in der Tabelle; andere Länder lässt Apple umrechnen.
5. Lokalisierung de und en: Anzeigename und Beschreibung (Texte liefert PR B6).
6. **Familienfreigabe aus**, **keine** Einführungsangebote/Testphase (Entscheid E4).
7. Prüfungsinfos: Screenshot des Kaufblatts und kurze Notiz «Vereins-Abo für die Besitzer:in einer
   Gruppe, Kauf in Gruppe → Vereins-Abo». Zur Prüfung einreichen erst, wenn B1 und B2 live sind
   und B3 per OTA live ist (Apple prüft den Kauf in der echten App).
8. Falls Apple beim Einreichen eine neue App-Version verlangt: mit dem nächsten ohnehin geplanten
   Build einreichen (kein Build nur dafür; zuerst in App Store Connect prüfen).

*Google Play Console*
1. ANYVO → Monetarisieren → Produkte → **Abos** → 6 Abos mit den Google-IDs aus der Tabelle.
2. Je Abo zwei Basispläne: `monthly` (automatisch verlängernd, 1 Monat) und `yearly` (1 Jahr),
   Preis CHF wie oben, andere Länder umrechnen lassen, aktivieren.
3. Keine Angebote/Testphasen. Kulanzfrist und Kontosperre auf Standard lassen (wie Active).

*RevenueCat*
1. Produkte importieren: 12 Apple-Produkte und 12 Google-Basispläne.
2. Neues Entitlement **`club`** anlegen und **alle** Vereinsprodukte daran hängen.
   **Nicht** an `pro`, `active`, `trainer` oder die bestehenden Entitlements hängen.
3. Neues Offering **`verein`** (nicht als «Current» setzen), 12 Pakete mit eigenen IDs
   (`club_6_monthly` … `clubplus_60_yearly`), je Paket das Apple- und das Google-Produkt.
4. Webhooks bleiben wie sie sind (gleiche Adressen, gleiche Ereignisse).
5. Nichts in «Current» oder in bestehende Pakete einfügen: Die Abo-Seite für Active/Trainer bleibt
   damit unverändert.

### 4. PRs

Reihenfolge: **B0 → B1 → (Store einrichten) → B2 → B3**, parallel möglich **B4**, dann **B5**, **B6**
läuft mit B3 mit. Kein PR ändert Aufzeichnung, Fährtenlogik oder persönliche Abo-Daten.

#### B0 · Dieser Plan (nur Doku)

Migration nein · OTA nein · Build nein.

#### B1 · Vereinsprodukte vom persönlichen Abo trennen (Schutz-PR)

**Stand 05.12.: gemergt als PR #432** (Deploy und OTA durch MASTER II mit Freigabe).

Muss **live sein, bevor** ein Vereinsprodukt in einem Store kaufbar ist.

- `supabase/functions/_shared/normalizer.ts`: Liste `CLUB_PRODUCTS` (alle IDs aus Abschnitt 3,
  inkl. Google `id:basisplan`). Diese Abos und das Entitlement `club` werden im persönlichen
  Durchlauf übersprungen: kein `hasActiveStoreProduct`, kein `UNMAPPED_PROVIDER_*`, kein Rang.
- `provider.ts` `observe`: Vereinsprodukte nicht in die persönlichen `receipts` legen (kein
  `PROVIDER_PRODUCT`-Fehler), sondern getrennt sammeln (für B2; in B1 nur verworfen).
- `lib/purchases.ts`: Vereinsprodukte in `getActiveStoreProductId` nie als «altes Produkt» für den
  Android-Wechsel nehmen (Fallback `subs[0]` nur ohne Vereins-IDs); `getCurrentStoreSubscription`
  wertet ein reines Vereins-Abo als «kein persönliches Abo», nicht als «unklar».
- Tests: Fixtures «Active + Verein aktiv» → Active bleibt Active; «nur Verein» → Newbie ohne Fehler;
  «Verein erstattet» → kein Einfluss; Android-Wechsel nimmt nie ein Vereinsprodukt.

Migration nein · Server: Deploy der drei Funktionen `subscription-sync`, `revenuecat-webhook`,
`revenuecat-webhook-google` (eigene Freigabe) · OTA ja (nur `lib/purchases.ts`) · Build nein ·
Testweg **Vorher** (Abo) · Risiko: berührt den Prüfpfad aller bezahlten Abos. Deshalb nur Filter
vor bestehender Logik, alle bestehenden Abo-Tests unverändert grün, Vergleich mit den
Production-Funktionen vor dem Deploy (wie T-183). Abhängigkeit: keine.

#### B2 · Vereins-Autorität im Server (Normalizer, Webhook, Datenbank)

- **Migration (additiv):**
  - `club_plans`: neue Spalten `store_key text null` (eindeutig, solange gesetzt),
    `store_product_id text null`, `period_ends_at timestamptz null`, `cancel_at_period_end boolean`.
    Bestehende Zeilen bleiben unverändert (alle neuen Spalten leer).
  - Neue Tabelle `club_group_reservations` (nur falls Entscheid E3 = A): reservierte Gruppen-ID,
    Konto, Vereinsname, Anzeigename, Ablauf nach 24 h. Gesperrt, nur RPC.
  - RPC `club_plan_v1('reserve_group')` (nur falls E3 = A) und
    `club_plan_store_apply_v1(owner, receipts)` (nur service_role).
- **Zuordnung:** Die App setzt vor dem Kauf das RevenueCat-Attribut `club_group_id` (nur die ID,
  kein Name). Der Server liest es aus dem frischen V1-Kundenstand und prüft:
  Gruppe existiert und ist nicht beendet, Käufer:in ist **Besitzer:in** (`owner_id`), es gibt keinen
  anderen Store-Plan für diese Gruppe. Beim ersten gültigen Treffer wird das Store-Abo
  (`store_key` = Projekt/App/Store/Abo-ID wie `receiptKey`) **fest an die Gruppe gebunden**. Danach
  wird das Attribut für dieses Abo nie mehr gelesen (späteres Ändern verschiebt nichts).
  Fehlt das Attribut oder passt es nicht: Vereinsplan bleibt «ausstehend», nichts wird freigeschaltet,
  Diagnose ohne Personendaten.
- **Verlängerung:** `active_until` = Periodenende (inkl. Kulanzfrist) aus V2, wie beim persönlichen Abo.
- **Ablauf/Kündigung:** Kündigung ändert nichts bis zum Periodenende (`cancel_at_period_end`
  nur zur Anzeige). Nach Ablauf fallen die Rechte von selbst weg (`active_until < now`); die Zeile
  bleibt, nichts wird gelöscht.
- **Stufenwechsel:** iOS macht Apple in der Gruppe «Verein» (höher sofort, tiefer ab nächster
  Periode). Android wechselt die App mit `oldProductIdentifier` = **aktuelles Vereinsprodukt**
  (nie das persönliche). Der Server übernimmt Stufe und `seat_limit` aus dem Produkt der laufenden
  Periode. Weniger Plätze als belegt: Platzregel wie heute, niemand verliert Daten.
- **Erstattung:** `active_until` = Zeitpunkt der Erstattung, `ended_at` gesetzt. Rechte fallen sofort
  weg, Gruppe und alle Daten bleiben.
- **Gratisplan läuft noch:** Ein Store-Kauf ersetzt einen offenen Grant-Plan derselben Gruppe
  (alter Plan wird beendet, nicht gelöscht). `active_until` = späteres Datum von Grant und Store,
  Stufe aus dem Store.
- **Konto-Wechsel (TRANSFER/Wiederherstellen auf anderem Konto):** Passt der Store-Besitz nicht mehr
  zur Besitzer:in der Gruppe, wird der Plan nicht verlängert (läuft aus). Nichts wird automatisch
  auf eine andere Gruppe umgehängt.
- **Ablauf im Code:** Webhook und `subscription-sync` laufen wie heute. Nach dem persönlichen
  `subscription_apply_owned_v1` folgt **getrennt** `club_plan_store_apply_v1`. Scheitert nur der
  Vereinsteil, liefert der Webhook 503 (RevenueCat wiederholt), das persönliche Ergebnis bleibt
  gespeichert (beide Schritte sind wiederholbar ohne Doppelwirkung).
- `club_plan_v1('my_status')` meldet zusätzlich `pending` (Kauf erkannt, Zuordnung fehlt) und
  `cancelAtPeriodEnd`, damit die App ehrlich «wird geprüft» zeigen kann.
- Tests: Unit (Produkt → Stufe/Plätze, Zuordnung, fremde Gruppe, beendete Gruppe, Attribut fehlt,
  Erstattung, Wechsel, Grant ersetzt), SQL-Fälle lokal mit Stub für
  `subscription_verified_initiator_v1`, bestehende Abo-Tests unverändert.

Migration **ja** (additiv, eigene Freigabe für Staging und Production) · Server-Deploy ja · OTA nein ·
Build nein · Testweg **Vorher** · Risiken: Abo-Prüfpfad (durch B1 getrennt), falsche Zuordnung
(nur Besitzer:in, feste Bindung), Datenverlust keiner (nur neue Spalten/Tabelle, kein Löschen).
Abhängigkeiten: B1 live; Store-Produkte und Entitlement `club` angelegt.
**Testweg-Hinweis:** Die Server-Prüfung ignoriert Sandbox-Käufe absichtlich. Für den Vorher-Test
braucht es auf **Staging** einen Schalter `CLUB_SANDBOX_ALLOWED=true` (nur Staging-Funktionen,
nie Production) oder Tests mit aufgezeichneten Antworten. Staging hat die persönliche Abo-Autorität
nicht (`subscription_apply_owned_v1` fehlt dort); der Vereinsteil muss deshalb auch ohne sie laufen.

**Umsetzung (05.12., PR nach #432), Abweichungen vom Plan oben:**

- Migration `20261213120000_club_store_plans.sql`: Spalten `store_key`, `store_product_id`,
  `store_environment`, `period_ends_at`, `cancel_at_period_end`, `grant_until`; Tabelle
  `club_group_reservations`; RPC `club_plan_store_apply_v1(owner, attribute, receipts)` (nur service_role).
- Reservierung als **eigene** RPC `club_plan_reserve_v1({title, displayName})` statt
  `club_plan_v1('reserve_group')`, weil `club_plan_v1` nur liest. Höchstens 5 pro Tag; eine Reservierung
  bindet bis 7 Tage nach dem Anlegen (verspätete Bestätigung), danach nicht mehr.
- Gratiszeitraum bleibt beim Wechsel auf Store erhalten (`grant_until`), auch nach einer Erstattung.
- `club_plan_v1` liefert zusätzlich `source`, `cancelAtPeriodEnd`, `storeProductId` und für die Leitung
  `lastPlan` (Anzeige «Abgelaufen» im Vereinshub). `pending` liefert die App selbst aus dem Store-Stand
  (aktives Vereinsprodukt ohne Plan = «wird geprüft»), ohne eigene Tabelle.
- **Sandbox statt Staging-Schalter:** Staging hat die persönliche Abo-Autorität nicht, der Ablauf läuft
  dort nicht. Stattdessen Secret `CLUB_SANDBOX_OWNERS` (Komma-Liste von Konto-IDs) in Production:
  Nur für diese Testkonten zählen Sandbox-Käufe (TestFlight, Android-Testkanal), Plan mit Vermerk
  «Sandbox-Testkauf». Persönliche Abos ignorieren Sandbox weiter. Leer = aus. Auch für das
  Prüfkonto von Apple nutzbar (Apple prüft Käufe in der Sandbox).
- Sandbox-Webhooks werden weiter ignoriert; Testkäufe werden über `subscription-sync` erkannt.
- Lokal geprüft: `supabase/local/club_store_plans_cases.sql` (36 Fälle), Unit-Tests
  `supabase/functions/__tests__/club-store.test.ts`.

#### B3 · Kauf in der App

- `features/subscription/plans.ts`: `CLUB_PRODUCTS` (Stufe, Plätze, Laufzeit), `PLAN_META.club`
  nur für Anzeige; **kein** neuer `SubscriptionPlan`-Wert im persönlichen Rang (vermeidet Wechsel-
  und Restore-Fehler).
- `lib/purchases.ts`: `getClubPackages()` liest Offering `verein` (nicht `current`),
  `buyClubPackage(pkg, groupId)` setzt vorher `club_group_id` (`Purchases.setAttributes` +
  `syncAttributesAndOfferingsIfNeeded`), kauft ohne Wechsel-Info (Android: Wechsel nur zwischen
  Vereinsprodukten), danach `subscription-sync` und `club_plan_v1('group_status')` neu laden.
- `app/premium.tsx`: Karte **«Verein»** unter Trainer (Mockup `outputs/mockups/vereins-abo-kauf-2026-12-04.html`):
  - Besitzt das Konto eine Gruppe ohne Vereins-Abo: «Vereins-Abo starten» → Gruppe wählen → Kaufblatt.
  - Hat eine eigene Gruppe schon ein Vereins-Abo: «Dein Verein: Verein 12 · läuft bis …» + «Verwalten».
  - Ohne eigene Gruppe: je nach Entscheid E3 «Verein anlegen und Abo starten» (A) oder Hinweis
    «Erstelle zuerst eine Gruppe» (B). Entschieden: **A**.
- Gruppe (`GroupDetailScreen.tsx`, nur Besitzer:in, Gruppe ohne Plan): Knopf «Vereins-Abo starten»
  über der Mitgliederliste. Kaufblatt: Verein / Verein Plus, Stufe, monatlich/jährlich, Preis aus
  dem Store (`priceString`), Hinweis «Gilt für die Gruppe ‹Name›. Mitglieder zahlen nichts.»
- «Abo verwalten» öffnet die Abo-Verwaltung des Stores (kein eigener Kündigungsweg).
- Tests: Unit (Paketzuordnung, keine Vereins-ID im persönlichen Wechsel), Komponenten-Tests.

Migration nein (B2 enthält alles) · OTA **ja**, erst nach B2 und wenn die Store-Produkte bereit
sind · Build **nein** (RevenueCat-SDK 10.x kann Offerings, Attribute und Kauf schon; neue Store-
Produkte brauchen keinen Build, ausser Apple verlangt für die Prüfung eine App-Version, siehe
Store-Schritt 8) · Testweg **Vorher** (TestFlight-Sandbox gegen Staging, Android-Testkanal) ·
Risiken: falscher Wechsel auf Android (durch B1 abgesichert), Kauf ohne Zuordnung (Server: nur
«ausstehend», kein Recht, Support kann per `grant` helfen). Abhängigkeiten: B1, B2, Store.

#### B4 · Platzverwaltung in der Gruppe

Fehlt heute (siehe 1). Nur Client, Server bleibt gleich (Platzregel unverändert).
Mockup: `outputs/mockups/vereins-platzverwaltung-2026-12-04.html`.

- `GroupClubCard.tsx`: echte Zahl zeigen («7 Organisator:innen, 6 Plätze»), nicht kappen; Liste
  «Mit Platz» / «Ohne Platz» (aus `seatUserIds` und Rolle); Knopf «Plätze verwalten».
- `GroupDetailScreen.tsx` `memberActions` (nur Besitzer:in, Gruppe mit Verein):
  - Text «Zur Organisator:in machen (Platz 5 von 6)».
  - Bei vollen Plätzen Rückfrage: «Alle 6 Plätze sind belegt. Mia wird Organisator:in, bekommt
    aber keine Vereinsrechte, bis ein Platz frei wird.» → «Trotzdem ernennen» / «Abbrechen».
  - Zusatz in der Mitgliederliste «Organisator:in · ohne Platz» (heute fehlt der Hinweis).
- Ohne Verein: alles wie heute (Spec 4).
- Tests: Unit für Zählung und Texte, Komponenten-Test für die Rückfrage.

Migration nein · OTA ja · Build nein · Testweg **Vorher** (Rechte) mit einer per `grant`
freigeschalteten Testgruppe auf Staging · Risiken gering (nur Anzeige und eine Rückfrage, die Rolle
selbst ändert sich wie heute) · Abhängigkeit: keine; kann sofort nach Freigabe und vor B1–B3 kommen,
damit die Gratis-Aktion (B5) sauber nutzbar ist.

#### B5 · Gratis-Aktion

Kein neuer Code: `club_plan_admin_v1('grant')` (bestehende Gruppe) und `('create_group')` (Leitung
ohne Gruppe) sind live. Dieser PR ist nur eine **Doku** mit dem Ablauf für den MASTER:

1. Freigabe der Nutzerin je Verein (Name der Gruppe, Stufe, Dauer).
2. Lesend prüfen: Gruppe aktiv, Besitzer:in stimmt, kein offener Plan.
3. `grant` mit `activeUntil` = heute + Dauer, `notes` = «Gratis-Aktion 2026» (keine Personendaten).
4. Nachkontrolle mit `club_plan_v1('group_status')` aus Sicht der Besitzer:in.
5. Liste der Aktions-Vereine nur privat führen (nicht im Repo, Repo ist zeitweise öffentlich).

Nach Ende der Aktion läuft der Plan von selbst aus. Kauft der Verein vorher im Store, ersetzt der
Store-Plan den Gratisplan ohne Lücke (B2). Hinweis «läuft in 14 Tagen aus» kommt mit B6.
Migration nein · OTA nein · Build nein · Testweg Vorher (eine Testgruppe auf Staging).

#### B6 · Texte und Hinweise

- i18n de-CH, de-DE, gsw-CH, en: Karte «Verein», Kaufblatt, «wird geprüft», «Abo verwalten»,
  «läuft in X Tagen aus», Platzverwaltung, «ohne Platz».
- Hinweis beim **Beenden einer Gruppe** mit laufendem Store-Abo: «Das Vereins-Abo läuft weiter, bis
  du es im App Store / Google Play kündigst.» (Gruppe beenden kündigt das Abo nicht.)
- Hinweis beim **Konto löschen** mit laufendem Vereins-Abo (wie beim persönlichen Abo: im Store
  kündigen).
- Rechtstexte (`app/terms.tsx`, `app/privacy.tsx`): Vereins-Abo, Käufer:in = Besitzer:in, ACTIVE über
  Verein Plus endet mit dem Austritt, RevenueCat-Attribut nur mit Gruppen-ID.
- Store-Beschreibungen (Apple/Google) für die 12/6 Produkte.

Migration nein · OTA ja (mit B3 und B4) · Build nein · Testweg Nachher für reine Texte, Vorher
zusammen mit B3.

### 5. Entscheide der Nutzerin (2026-12-04)

Alle Vorschläge wurden am 2026-12-04 so freigegeben («Ja, so gelten»).

| Nr | Frage | Entscheid |
|---|---|---|
| E1 | Endgültige Produkt-IDs | Wie Tabelle in Abschnitt 3 (`anyvo_club_6_monthly` …, Google `anyvo_club_6` + `monthly`/`yearly`). Apple-IDs sind nach dem Anlegen endgültig. |
| E2 | Monatlich **und** jährlich anbieten? | **Geändert 05.12.2026 (Nutzerin): nur monatlich.** Jahres-IDs werden im Store nicht angelegt; Server und App kennen sie weiter (schadet nicht, Jahresabo später ohne Code-Änderung möglich). Die App zeigt die Laufzeit-Wahl nur, wenn der Store mehr als eine Laufzeit liefert. |
| E3 | Wie kauft eine Leitung **ohne** Gruppe (und ohne ACTIVE, kann heute keine Gruppe erstellen)? | **A:** Im Kaufablauf Vereinsname eingeben; Server reserviert die Gruppe und legt sie erst beim bestätigten Kauf an (keine Gruppe ohne Abo, kein Name bei RevenueCat). B wäre «zuerst Gruppe erstellen», geht ohne ACTIVE aber nicht. |
| E4 | Testphase im Store? | Nein. Die Gratis-Aktion übernimmt das Kennenlernen; eine Store-Testphase pro Verein ist schwer zu begrenzen. |
| E5 | Gratis-Aktion ja/nein und Dauer | Ja, **6 Monate für die ersten 10 Vereine**, Stufe nach Bedarf bis Verein 12 / Plus 30, per `grant`. |
| E6 | Preise | Wie 30.11. freigegeben lassen. Die App zeigt immer den **Store-Preis** (keine festen Preise im Code); Preisänderungen nur im Store. |
| E7 | Wer verliert bei zu wenig Plätzen die Rechte? | Spec an den Code anpassen: **zuletzt beigetretene** Organisator:innen zuerst (Server ordnet nach Beitritt). Keine Migration nötig. |
| E8 | Reihenfolge | B4 (Platzverwaltung) zuerst, dann B1 → Store → B2 → B3 + B6. B5 sofort möglich, sobald E5 entschieden ist. |

### 6. Abnahme Teil B (zusätzlich zu oben)

- Person mit Active kauft Verein 6 → Active bleibt unverändert, Gruppe hat «Verein 6».
- Person mit Verein, Wechsel Newbie → Active auf Android → Vereins-Abo bleibt bestehen.
- Kauf mit fremder oder beendeter Gruppe → nichts freigeschaltet, persönliches Abo normal.
- Verlängerung, Kündigung (läuft bis Periodenende), Ablauf, Erstattung, Stufe höher/tiefer → Stufe,
  Plätze und Datum stimmen; keine Daten gelöscht.
- Gratisplan läuft, Store-Kauf → nahtlos Store-Plan, Datum = später von beiden.
- Volle Plätze → Rückfrage beim Ernennen, Anzeige «ohne Platz».
