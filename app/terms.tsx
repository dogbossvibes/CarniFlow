import { C } from '@/constants/colors';
import {
  LEGAL_CONTACT_EMAIL, LEGAL_CONTACT_LANGUAGES, LEGAL_EU_POSTAL_ADDRESS,
  LEGAL_PROVIDER_ADDRESS, LEGAL_PROVIDER_NAME,
} from '@/constants/legal';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import {
  ScrollView, StyleSheet, Text,
  TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { openLink } from '@/lib/openLink';
import { useT } from '@/i18n';
import { isEnglishLegal, LEGAL_EN_NOTE, TERMS_EN, TERMS_EN_UPDATED } from '@/features/legal/legalEn';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Nutzungsbedingungen / AGB für ANYVO. Vorlage nach Code-Faktenlage (Schweizer
// Recht, App-Store-Abos). HINWEIS: vor Veröffentlichung anwaltlich prüfen lassen.
const UPDATED = '9. Dezember 2026';

interface Section { title: string; body: string }

const SECTIONS: Section[] = [
  {
    title: '1. Geltungsbereich & Anbieter',
    body:  `Diese Nutzungsbedingungen regeln die Nutzung der ANYVO-App (iOS und Android) und der Browser-Version von ANYVO (planer.anyvo.app). Anbieter:\n${LEGAL_PROVIDER_NAME}, ${LEGAL_PROVIDER_ADDRESS}\nE-Mail: ${LEGAL_CONTACT_EMAIL}\n\nPostanschrift in der EU:\n${LEGAL_EU_POSTAL_ADDRESS}\n\nMit der Registrierung oder Nutzung der App akzeptierst du diese Bedingungen.`,
  },
  {
    title: '2. Leistung',
    body:  `ANYVO ist eine App zur Dokumentation und Auswertung von Hundetraining (u. a. Trainingseinheiten, Fährten-/Streckenaufnahme per GPS, Medien, Notizen) sowie regel- und statistikbasierte Trainingsauswertungen (Smart Coach / Smart Analyse). Funktionsumfang und Verfügbarkeit können sich weiterentwickeln. Die App ersetzt keine tierärztliche oder professionelle Beratung.`,
  },
  {
    title: '3. Konto',
    body:  `Für die Nutzung ist ein Konto erforderlich. Du bist für die Richtigkeit deiner Angaben und die Geheimhaltung deiner Zugangsdaten verantwortlich. Das Mindestalter beträgt 16 Jahre. Du kannst dein Konto jederzeit in der App löschen (Profil → „Konto löschen").`,
  },
  {
    title: '4. Abonnements & Käufe',
    body:  `Kostenpflichtige Funktionen werden als Abonnement oder Einmalkauf über den Apple App Store bzw. Google Play angeboten. Abrechnung, automatische Verlängerung und Kündigung erfolgen über dein Store-Konto gemäss dessen Bedingungen; die Kündigung ist dort jederzeit möglich. Es gelten die zum Kaufzeitpunkt angezeigten Preise. Für digitale Inhalte kann das gesetzliche Widerrufsrecht erlöschen, sobald die Leistung mit deiner Zustimmung beginnt.\n\nVereins-Abo: Das Vereins-Abo kauft die Leitung einer Trainingsgruppe über ihr eigenes Store-Konto. Es schaltet die Vereinsfunktionen der Gruppe und die gekaufte Zahl an Plätzen frei; die Leitung vergibt die Plätze an Mitglieder. Mitglieder mit Platz erhalten zusätzlich ANYVO Active, solange sie einen Platz haben und das Vereins-Abo läuft. Ein Vereins-Abo ersetzt kein persönliches Abo und umgekehrt. Pro Store-Konto ist ein Vereins-Abo möglich. Kündigung, Wechsel der Grösse (Zahl der Plätze) und Erstattungen laufen über Apple bzw. Google. Nach einer Kündigung bleibt das Vereins-Abo bis zum Ende des bezahlten Zeitraums aktiv; danach enden die Vereinsrechte und die Plätze. Die Einträge der Gruppe und ihrer Mitglieder bleiben erhalten.`,
  },
  {
    title: '5. Zulässige Nutzung',
    body:  `Du verpflichtest dich, die App nicht missbräuchlich oder rechtswidrig zu nutzen, keine fremden Rechte zu verletzen, andere nicht zu belästigen oder zu beleidigen, keinen Spam zu versenden und keine schädlichen oder tierschutzwidrigen Inhalte hochzuladen. Wie du Verstösse meldest und wie wir damit umgehen, steht in den Abschnitten 8 und 9. Auf eine Meldung besteht kein Anspruch auf eine bestimmte Massnahme.`,
  },
  {
    title: '6. Deine Inhalte',
    body:  `Die Rechte an deinen Inhalten (Fotos, Videos, Notizen, Sprachnotizen, Trainingsdaten) verbleiben bei dir. Du räumst uns das einfache Recht ein, diese Inhalte ausschliesslich zum Betrieb der App zu speichern und zu verarbeiten. Markierst du eine Einheit als „geteilt", machst du sie für deine verbundene Trainer:in zugänglich.`,
  },
  {
    title: '7. Kontakte, Chat und Profil',
    body:  `ANYVO ist kein öffentliches Netzwerk: Es gibt keine öffentlichen Profile, keine Pinnwand und keinen öffentlichen Feed. Kontakte entstehen nur mit Zustimmung beider Seiten. Du kannst Kontakte jederzeit blockieren; danach kann im gemeinsamen Chat niemand mehr schreiben, der bisherige Verlauf bleibt lesbar. In Trainingsgruppen gibt es einen gemeinsamen Gruppenchat für die Leitung und die aktiven Mitglieder. Eigene Nachrichten kannst du zurückziehen; die Gruppenleitung kann Nachrichten ausblenden. Was dein Profil für Kontakte zeigt, bestimmst du selbst unter «Mein Profil». Für Inhalte, die du anderen schickst oder zeigst, bist du selbst verantwortlich.`,
  },
  {
    title: '8. Meldungen und Moderation',
    body:  `Melden in der App: Chat-Nachrichten, Nachrichten im Gruppenchat, Kontakte und Profile kannst du über «Melden» melden. Die App bestätigt dir den Eingang sofort. Die gemeldete Person erfährt nicht, wer sie gemeldet hat.\n\nMelden ohne Konto: Hinweise auf rechtswidrige Inhalte in ANYVO kann jede Person, auch ohne ANYVO-Konto, per E-Mail an ${LEGAL_CONTACT_EMAIL} senden (Betreff «Meldung»). Bitte gib an:\n• warum der Inhalt aus deiner Sicht rechtswidrig ist,\n• wo genau er zu finden ist (z. B. Benutzername, Gruppe, Datum und Uhrzeit, wenn möglich ein Bildschirmfoto),\n• deinen Namen und deine E-Mail-Adresse (bei Hinweisen auf sexuellen Missbrauch von Kindern freiwillig),\n• dass deine Angaben nach bestem Wissen richtig und vollständig sind.\nWir bestätigen den Eingang per E-Mail und teilen dir unseren Entscheid mit, zusammen mit dem Hinweis, wie du Widerspruch einlegen kannst.\n\nSo prüfen wir: Jede Meldung prüft ein Mensch aus dem ANYVO-Team, sorgfältig, zeitnah und unvoreingenommen, anhand dieser Nutzungsbedingungen und des geltenden Rechts. Wir setzen keine automatisierten Werkzeuge ein, die Inhalte erkennen, bewerten oder entfernen. Selbst kannst du Kontakte blockieren und eigene Nachrichten zurückziehen; die Gruppenleitung kann Nachrichten im Gruppenchat ausblenden.\n\nStraftaten: Erhalten wir Hinweise auf eine Straftat, die das Leben oder die Sicherheit von Personen bedroht, informieren wir die zuständigen Behörden.`,
  },
  {
    title: '9. Massnahmen, Begründung und Widerspruch',
    body:  `Bei einem Verstoss gegen diese Nutzungsbedingungen oder gegen geltendes Recht können wir je nach Schwere Inhalte ausblenden oder entfernen, einzelne Funktionen einschränken (z. B. das Schreiben im Chat), ein Konto vorübergehend sperren oder bei schweren oder wiederholten Verstössen dauerhaft sperren. Wir handeln verhältnismässig und berücksichtigen die Rechte und berechtigten Interessen aller Beteiligten.\n\nBegründung: Treffen wir eine solche Massnahme, informieren wir die betroffene Person spätestens, wenn sie wirksam wird, per E-Mail an die Adresse ihres Kontos. Die Begründung nennt die Massnahme und ihre Dauer, die Tatsachen und Umstände, ob sie auf eine Meldung zurückgeht, die verletzte Regel oder Rechtsgrundlage und wie man Widerspruch einlegt.\n\nWiderspruch: Gegen unseren Entscheid kannst du innert sechs Monaten per E-Mail an ${LEGAL_CONTACT_EMAIL} Widerspruch einlegen (Betreff «Widerspruch»). Das gilt für Betroffene ebenso wie für Personen, die etwas gemeldet haben. Ein Mensch prüft den Entscheid erneut; ist der Widerspruch begründet, heben wir die Massnahme ohne Verzögerung auf. Das Ergebnis teilen wir dir mit Begründung mit. Der Weg an die Gerichte bleibt dir offen.`,
  },
  {
    title: '10. Smart Coach / Smart Analyse',
    body:  `Smart Coach und Smart Analyse sind regel- und statistikbasierte Trainingsauswertungen. Die Hinweise basieren ausschliesslich auf den von dir dokumentierten Trainingsdaten; es werden keine externen KI-/LLM-Dienste eingesetzt und keine Daten an externe KI-Anbieter übermittelt. Sprachnotizen bleiben als Audio möglich, eine automatische externe Transkription findet nicht statt. Die Auswertungen können unvollständig sein und ersetzen keine professionelle, medizinische oder tierärztliche Beratung; Entscheidungen zum Training oder zur Gesundheit deines Hundes triffst du eigenverantwortlich.`,
  },
  {
    title: '11. Haftung',
    body:  `Soweit gesetzlich zulässig, haften wir nicht für leichte Fahrlässigkeit. Unberührt bleibt die Haftung für Vorsatz, grobe Fahrlässigkeit sowie für Personenschäden. Zwingende Verbraucherschutzrechte bleiben unberührt. Für Trainingsentscheidungen und deren Folgen übernehmen wir keine Haftung.`,
  },
  {
    title: '12. Verfügbarkeit & Änderungen',
    body:  `Wir bemühen uns um eine möglichst unterbrechungsfreie Verfügbarkeit, schulden diese aber nicht zu 100 %. Wir dürfen die App weiterentwickeln, Funktionen ändern oder einstellen. Wesentliche Änderungen dieser Bedingungen kündigen wir in der App an.`,
  },
  {
    title: '13. Anwendbares Recht & Gerichtsstand',
    body:  `Es gilt schweizerisches Recht unter Ausschluss der Kollisionsnormen. Gerichtsstand ist – soweit zulässig – der Sitz des Anbieters. Für Verbraucher:innen in der EU/im EWR bleiben die zwingenden Schutzvorschriften und der Gerichtsstand ihres Wohnsitzlandes unberührt.`,
  },
  {
    title: '14. Kontakt und zentrale Kontaktstelle',
    body:  `Fragen zu diesen Bedingungen und alle Anliegen zu ANYVO: ${LEGAL_CONTACT_EMAIL}\n\nDiese E-Mail-Adresse ist auch die zentrale Kontaktstelle nach Art. 11 und 12 des EU-Gesetzes über digitale Dienste (DSA), für Behörden der EU-Mitgliedstaaten, die EU-Kommission und das Europäische Gremium für digitale Dienste ebenso wie für Nutzer:innen. Wir antworten auf ${LEGAL_CONTACT_LANGUAGES}. Deine Nachricht liest und beantwortet ein Mensch, kein automatisches System.\n\nPostanschrift Schweiz: ${LEGAL_PROVIDER_NAME}, ${LEGAL_PROVIDER_ADDRESS}\nPostanschrift in der EU: ${LEGAL_EU_POSTAL_ADDRESS}`,
  },
];

export default function TermsScreen() {
  const router = useRouter();
  const { locale } = useT();
  // Englisch, Französisch, Italienisch: englische Fassung (massgeblich bleibt die deutsche).
  const en = isEnglishLegal(locale);
  const sections = en ? TERMS_EN : SECTIONS;

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} activeOpacity={0.7}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerSub}>{en ? 'LEGAL' : 'LEGAL'}</Text>
          <Text style={s.headerTitle}>{en ? 'Terms of use' : 'Nutzungsbedingungen'}</Text>
        </View>
      </View>

      <ScrollView
        style={s.scroll}
        contentContainerStyle={s.content}
        showsVerticalScrollIndicator={false}
      >
        <Text style={s.updated}>{en ? `Last updated: ${TERMS_EN_UPDATED}` : `Zuletzt aktualisiert: ${UPDATED}`}</Text>
        <Text style={s.intro}>
          {en ? 'These terms of use govern the use of the ANYVO app.' : `Diese Nutzungsbedingungen (AGB) regeln die Nutzung der ANYVO-App.`}
        </Text>

        {en ? <Text style={s.intro}>{LEGAL_EN_NOTE}</Text> : null}

        {sections.map(sec => (
          <View key={sec.title} style={s.section}>
            <Text style={s.sectionTitle}>{sec.title}</Text>
            <Text style={s.sectionBody}>{sec.body}</Text>
          </View>
        ))}

        <TouchableOpacity style={s.webLink} onPress={() => void openLink(en ? 'https://anyvo.app/en/terms' : 'https://anyvo.app/agb')} activeOpacity={0.7}>
          <Ionicons name="globe-outline" size={15} color={C.accent} />
          <Text style={s.webLinkText}>{en ? 'View on the web: anyvo.app/en/terms' : 'Im Web ansehen: anyvo.app/agb'}</Text>
        </TouchableOpacity>

        <View style={{ height: 60 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection:   'row',
    alignItems:      'center',
    paddingHorizontal: 20,
    paddingTop:      12,
    paddingBottom:   16,
    gap:             12,
  },
  backBtn: {
    width: 38, height: 38, borderRadius: 12,
    backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border,
    alignItems: 'center', justifyContent: 'center',
  },
  headerSub:   { fontSize: 9, color: C.muted, fontWeight: '700', letterSpacing: 2, marginBottom: 2 },
  headerTitle: { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },

  scroll:  { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 4 },

  updated: { fontSize: 11, color: C.subtle, marginBottom: 16, fontWeight: '600' },
  intro:   { fontSize: 14, color: C.muted, lineHeight: 22, marginBottom: 28 },

  section: {
    backgroundColor: C.card,
    borderRadius:    16,
    borderWidth:     1,
    borderColor:     C.border,
    padding:         18,
    marginBottom:    12,
  },
  sectionTitle: {
    fontSize:     12,
    color:        C.accent,
    fontWeight:   '800',
    letterSpacing: 0.3,
    marginBottom: 10,
  },
  sectionBody: {
    fontSize:  13,
    color:     'rgba(255,255,255,0.65)',
    lineHeight: 21,
  },
  webLink:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 14, marginTop: 4 },
  webLinkText: { fontSize: 13, color: C.accent, fontWeight: '700' },
});
