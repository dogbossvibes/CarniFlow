import {
  LEGAL_CONTACT_EMAIL, LEGAL_EU_POSTAL_ADDRESS, LEGAL_PROVIDER_ADDRESS, LEGAL_PROVIDER_NAME,
} from '@/constants/legal';

// Englische Fassung der Rechtstexte für alle App-Sprachen ausser Deutsch und Schweizerdeutsch
// (Englisch, Französisch, Italienisch). Massgeblich ist die deutsche Fassung in app/privacy.tsx,
// app/terms.tsx und app/konto-loeschen.tsx; bei jeder Änderung dort hier nachziehen
// (Test: features/legal/__tests__/legalEn.test.ts prüft gleiche Abschnittszahl).
// Website: legal-web/en/*.html führt dieselben Texte.

export interface LegalSection { title: string; body: string }

export const LEGAL_EN_NOTE = 'This English version is provided for your convenience. If the versions differ, the German version applies.';

export const PRIVACY_EN_UPDATED = '12 December 2026';
export const PRIVACY_EN: LegalSection[] = [
  {
    title: '1. Controller',
    body: `${LEGAL_PROVIDER_NAME}\n${LEGAL_PROVIDER_ADDRESS}\nEmail: ${LEGAL_CONTACT_EMAIL}\n\nPostal address in the EU:\n${LEGAL_EU_POSTAL_ADDRESS}\n\nWe answer in German and English.\n\nThis privacy policy applies to the ANYVO app (iOS and Android) and the browser version of ANYVO (planer.anyvo.app). It is based on the revised Swiss Federal Act on Data Protection (revFADP). For users in the EU/EEA, the GDPR applies in addition.`,
  },
  {
    title: '2. Which data we process',
    body: '• Account: email address, optional display name, and with Sign in with Apple the identifier provided by Apple\n• Dogs: name, breed, sex, date of birth, weight, colour, discipline/level/best score, microchip number, Tasso registration, vet, vaccination, food, photo, pedigree\n• Training sessions: date, category, type, trainer, duration, rating, notes, photos, videos, voice notes (audio)\n• Performance metrics: e.g. motivation, concentration, precision, endurance, drive, impulse control\n• Precise location & tracks: during an active tracking or route recording, exact GPS waypoints, markers and the route covered are recorded and stored (only with your location permission; also briefly in the background while a recording is running)\n• Weather: temperature, wind and humidity are retrieved for the position\n• Training and tracking weather (on by default, can be switched off in your profile): approximate location, rounded to about 1 km, without place name, dog or track\n• Reports: if you report a person or a message, we store the reason, your optional note, who reported whom and, for a reported chat message, a copy of that message and of up to 10 messages before it; for a reported shared achievement a copy of the card; for a reported profile photo a reference to the image. If you report by email, also without an account, we store your email address, your name if you give it, and the content of your report\n• Profile for contacts: which details you share in «My profile» (groups, disciplines, dogs, badges, passed exams)\n• Profile photo (optional): the image you upload under «Edit profile». The app first scales it down to 512 × 512 pixels and saves it anew, which removes location and camera data (EXIF)\n• Group chat: messages you write in the chat of a training group (text, display name, time), whether you withdrew a message or the group leader hid it, and when you last read the chat\n• Shared achievements: what you share yourself (badge with level; passed exam with type, level and date, points and grade only if you switch them on; milestones such as «50th training»), plus optionally the dog\'s name and a short text, whom you show it to (contacts or a training group), who gave a «paw» and when you last viewed the news\n• Notifications: push token (device identifier), only if you allow notifications\n• Subscriptions/purchases: purchase and subscription status (via RevenueCat)\n• Club subscription: number of seats, term, cancellation status and store product of the club subscription, and the group name chosen at purchase; for this we additionally transmit the internal identifier of the training group to RevenueCat (no names of members)\n• Crash/error reports: technical diagnostic data for fixing errors (on by default in the app, can be switched off in your profile at any time; not used in the browser version)\n\nWe do NOT use advertising tracking or profiling SDKs for advertising purposes.',
  },
  {
    title: '3. Purposes and legal bases',
    body: '• Providing the app and tracking features — performance of contract\n• Location recording, notifications, microphone/voice notes, shared sessions — based on your consent (revocable at any time)\n• Smart Coach / Smart Analysis — rule- and statistics-based evaluation of your documented training data (e.g. training frequency, duration, distribution of disciplines, ratings, trends, breaks); no data is sent to external AI/LLM providers for this — performance of contract\n• Audio/voice notes — stored via Supabase Storage; there is no automatic external transcription (no transfer to OpenAI or other transcription providers) — based on your consent\n• Voice control while laying a track and while searching, during a dog-powered sports run and during mantrailing (optional, off by default) — short commands such as «angle left», «article found», «pause» or «end» are recognised by the operating system\'s speech recognition. If a German language pack is installed on the device, recognition happens offline on the device; otherwise the audio is sent to Apple (iOS) or Google (Android) while listening. ANYVO does not store, transmit or log audio or recognised text, only the resulting angle, article or find, or the pause or end of the recording. It only listens while a recording is running and ANYVO is open in the foreground — based on your consent (microphone and speech recognition permission, revocable at any time)\n• Head gestures with voice control (optional, off by default) — with compatible earbuds (e.g. AirPods; on Android, head-tracking earbuds from Android 13) you can answer a question such as «End track?» by nodding or shaking your head. For this, ANYVO reads the head movement only while the question is open (at most 5 seconds). It is evaluated only on the device; ANYVO does not store, transmit or log any movement data. No person is recognised or identified — based on your consent («Head gestures» switch, on iOS also the «Motion & Fitness» permission, revocable at any time)\n• Training and tracking weather — assessment of whether the weather suits training, tracking and mantrailing (traffic light and best time window). Whether the tracking or mantrailing part appears is decided by the app on the device from your dog and training data; this data is not transmitted. For this, the location rounded to about 1 km is sent via an ANYVO server to MET Norway; MET receives neither your IP address nor your account. The latest forecast is stored only on your device — based on your consent (location permission; can be switched off in your profile under «Show training weather»)\n• Stability and security (crash reports) — legitimate interest\n• Trainer support: if you mark a session as «shared», your connected trainer can view and comment on it including exercises, notes, media and dog names. Revocable per session; the connection can be ended at any time.\n• Reports and blocking — to check harassment, spam and violations of the terms of use and to protect users. The reported person does not learn who reported them. After blocking, nobody can write in the shared chat any more; the previous history remains readable for both — legitimate interest (safety of users)\n• Decisions after reports — if the ANYVO team takes a measure (e.g. hiding content or suspending an account), we record its type, reason and statement of reasons in order to inform the person concerned and to be able to review an appeal. Decisions are made by a human, not by an automated system — legitimate interest and legal obligations (including the EU Digital Services Act, DSA)\n• Profile for contacts — everything is off by default. What you switch on is visible only to your confirmed contacts and to people in a shared active training group, not to blocked people and not to the public. For dogs this is name, breed, year of birth and discipline; for exams only passed ones (at most 10). Each switch can be turned off at any time — based on your consent\n• Profile photo — none by default. An uploaded image is visible only to you, your confirmed contacts and trainers, and people in a shared active training group, not to blocked people and not to the public; it does not appear in the username search. It is kept in non-public storage and is only loaded via links that expire after one hour. You can change or remove it at any time — based on your consent\n• Group chat — exchange within a training group. Messages are visible only to the group leader and the active members; whoever leaves the group no longer sees the chat. People who have blocked each other do not see each other\'s messages. The group leader can hide messages for everyone. Notifications about new messages contain the group name, the name of the writer and the beginning of the message; they can be switched off in the chat — performance of contract\n• Shared achievements — only what you share yourself, entry by entry. Only the chosen audience can see it: your confirmed contacts or the leader and the active members of a training group, never blocked people and never the public. You can withdraw any card at any time. There is no notification for new cards; a summary of paws at most once a day and only if you switch it on — based on your consent\n• Announcements, polls, cancellations and courses in training groups — the group leader and trainers can send and pin announcements in the group chat, also to several of their groups at once, cancel training days, start date polls and mini polls, and record attendance at courses (present, excused, absent). We store title, text, sender, time, how long something is pinned and to how many groups it went (without group names); for date polls your answers (yes/maybe/no), commitments and your place on the waiting list, for mini polls your vote. How many people have read an announcement is visible only to the sender, the group leader and the trainers, and only as a number, without names. In date polls, other invitees only see numbers; names only if the trainer switches this on, and then only from a shared group. Mini polls are anonymous by default: then nobody sees who voted how; otherwise members only see names from their own group. Your attendance is visible only to you and to the group leader and trainers of your group; you create and share a course confirmation yourself. If the leader sets a reminder for a training day (1 hour to 2 days before), members who have not declined get a push at that time with title, group and time, without meeting point; it can be switched off in the notifications for training days. Leaders and trainers can also edit announcements, training days and attendance in the browser version of ANYVO; there they see the same data as in the app and only for groups they lead or support. Notifications about this come by push and can be switched off in the chat; between 9 pm and 7 am (Swiss time) we hold the push back and deliver it at 7 am — performance of contract',
  },
  {
    title: '4. Third-party providers / processors',
    body: '• Supabase (Supabase Inc., USA) — authentication, database, file storage (photos, videos, voice notes). Encrypted transfer; storage in the EU (region Ireland).\n• MET Norway (Meteorologisk institutt, Norway/EEA) — weather forecast for training and tracking weather and the weather when laying a track or distraction; only the location rounded to about 1 km is transmitted, via an ANYVO server (Supabase), without IP address and account. Weather data: MET Norway, licence CC BY 4.0.\n• RevenueCat (USA) — processing/management of subscriptions and purchases.\n• Sentry (Functional Software Inc., USA; data stored in the EU/Germany) — crash/error diagnostics in the app; can be switched off in the app.\n• Apple — Sign in with Apple, push (APNs), purchases in the App Store, speech recognition for voice control on iOS (unless offline on the device). Google (FCM) for push on Android; speech recognition for voice control on Android (unless offline on the device).\n• Expo (USA) — delivery of push notifications (push token).\n• Vercel (Vercel Inc., USA) — hosting of the website anyvo.app and of the browser version of ANYVO (planer.anyvo.app). When you visit, Vercel processes technically necessary access data (IP address, time, requested address, browser information) in server logs in order to deliver the pages and protect them against abuse. The browser version sets no advertising or analytics cookies; it only keeps your sign-in in your browser\'s storage until you sign out.',
  },
  {
    title: '5. Transfers abroad',
    body: 'Some providers (including Supabase, RevenueCat, Apple, Vercel) are based in the USA or may process data there (Sentry processes the diagnostic data in the EU/Germany, but the company is based in the USA). Transfers are based on appropriate safeguards (EU Standard Contractual Clauses or the Swiss-/EU-US Data Privacy Framework). On request we provide information about the safeguards.',
  },
  {
    title: '6. Location & tracks',
    body: 'Precise location recording only takes place if you grant the permission, and only during an active recording. For training and tracking weather, outside a recording the app only reads the approximate location (rounded to about 1 km) and does not store it on the server. GPS waypoints and markers are stored in order to display and evaluate the route. You can revoke the permission at any time in the device settings; individual recordings can be deleted in the app.',
  },
  {
    title: '7. Maps',
    body: '• Normal map (e.g. tracks, track planner, home zone, group positions): the app shows the operating system\'s map, Apple Maps on iOS and Google Maps on Android. Your device loads the map images directly from Apple or Google. The provider receives your IP address and the map section shown.\n• Offline maps (only if you save an area yourself): the map images come from basemap.de (Federal Agency for Cartography and Geodesy, Germany). When downloading, this provider receives your IP address and the chosen area. After that the app shows the saved images without internet.\n• Browser version of ANYVO (in a web browser): map images from swisstopo (Federal Office of Topography, Switzerland) and basemap.de; the map software Leaflet is loaded from unpkg.com. These providers also receive your IP address and the map section shown. If you search for a place in the tracking ground (in the app and in the browser), only the search term you enter goes to swisstopo; for places outside Switzerland also to OpenStreetMap (Nominatim service of the OpenStreetMap Foundation, United Kingdom).\n\nYour account, your email address, dog names and your recorded tracks, markers and GPS waypoints are not transmitted. Lines, markers and your location are drawn over the map on your device.',
  },
  {
    title: '8. Retention & local data',
    body: 'Your data is stored as long as your account is active. For offline use, the app keeps a local copy (including training and route data) in the protected app storage of your device; photos/videos/voice notes are briefly stored locally before uploading. When you delete a dog or your account, the related data is removed.\n\nWe keep reports while we review them. After completion we delete the copy of the reported messages and your note after one month, and the rest of the report (reason, date, outcome) after six months, so that we can recognise repeated violations and review complaints against decisions. If a report is needed to clarify a serious incident or for proceedings, we keep it longer, as long as necessary. If you delete your account, the link to your account is removed from reports. Reports by email are handled with the same periods. Decisions on measures including the statement of reasons are deleted six months after the decision, unless they are still needed for proceedings.\n\nMessages in the group chat remain stored as long as the group exists, including withdrawn or hidden ones; the app no longer shows these, but their text is kept for reviewing reports. If the group is deleted, its messages are deleted. If you delete your account, the link to your account and your display name are removed from your messages; the group then only sees «Deleted account» and the text for these messages.\n\nShared achievements remain visible until you withdraw them. A card that was withdrawn or hidden by the group leader is no longer shown by the app; we delete the dog name and text 30 days later, unless a report about the card is still open. If you delete your account, your shared achievements and paws are deleted.\n\nAnnouncements, polls and votes of the group leader remain stored like messages in the group chat as long as the group exists; if the group is deleted, they are deleted. Attendance at course dates remains stored as long as the training date exists. If you delete your account, your votes in group polls, your participation in date polls via groups and your attendance entries are deleted.\n\nIf you remove or replace your profile photo, we delete the previous file. If a report about an image is open, it is kept until the review is complete and deleted afterwards. If you delete your account, your profile photo is deleted too.',
  },
  {
    title: '9. Your rights',
    body: 'You have the right to access, rectification, erasure, restriction, data release/portability and to withdraw any consent given. In the app you can delete individual dogs and permanently remove your account including all data (Profile → «Delete account»). You can lodge complaints with the competent supervisory authority — in Switzerland the FDPIC, in the EU your data protection authority.\n\nContact for requests: ' + LEGAL_CONTACT_EMAIL,
  },
  {
    title: '10. Data security',
    body: 'All connections are TLS-encrypted. Passwords are never stored in plain text. Access to data is restricted to your account on the server by Row-Level Security (RLS).',
  },
  {
    title: '11. Children and young people',
    body: 'ANYVO can be used from the age of 16: only people aged 16 or over may create their own account (see terms of use). Younger people do not create their own account; their dog and training can be kept in the account of a parent or another person with parental responsibility, who is then responsible for the information.\n\nYoung people aged 16 and 17 are minors but may use ANYVO themselves. Where we rely on your consent (e.g. location, notifications, profile for contacts, shared achievements), you can give it yourself from 16 and withdraw it at any time: in Switzerland, young people with capacity of judgement decide about their own data, and in the EU/EEA the age for giving your own consent to online services is between 13 and 16 depending on the country (Art. 8 GDPR, e.g. Germany 16, Austria 14). You can exercise your rights under section 9 yourself.\n\nYoung people get the same restrained default settings as everyone: no advertising tracking, no profiling for advertising purposes, the profile for contacts is off by default, and achievements are only shared if you do so yourself. In a training group, the group leader, the trainers and the other members, usually adults, see your messages in the group chat. Trainers and group leaders only see what is necessary for training in their group, and announcements from the group leader do not arrive as push at night.\n\nPaid subscriptions run via the App Store or Google Play; their rules for purchases by minors apply there.\n\nIf you as a parent believe that your child under 16 has their own account, or have questions about your child\'s data, write to us at ' + LEGAL_CONTACT_EMAIL + '. We will then clarify with you how to proceed with the account.',
  },
  {
    title: '12. Changes & contact',
    body: 'We announce material changes to this policy in the app; the date above shows the last update. Questions about data protection: ' + LEGAL_CONTACT_EMAIL,
  },
];

export const TERMS_EN_UPDATED = '9 December 2026';
export const TERMS_EN: LegalSection[] = [
  {
    title: '1. Scope & provider',
    body: `These terms of use govern the use of the ANYVO app (iOS and Android) and the browser version of ANYVO (planer.anyvo.app). Provider:\n${LEGAL_PROVIDER_NAME}, ${LEGAL_PROVIDER_ADDRESS}\nEmail: ${LEGAL_CONTACT_EMAIL}\n\nPostal address in the EU:\n${LEGAL_EU_POSTAL_ADDRESS}\n\nBy registering or using the app you accept these terms.`,
  },
  {
    title: '2. Service',
    body: 'ANYVO is an app for documenting and evaluating dog training (including training sessions, GPS recording of tracks and routes, media, notes) and rule- and statistics-based training evaluations (Smart Coach / Smart Analysis). Features and availability may evolve. The app does not replace veterinary or professional advice.',
  },
  {
    title: '3. Account',
    body: 'An account is required for use. You are responsible for the accuracy of your information and for keeping your login details secret. The minimum age is 16. You can delete your account in the app at any time (Profile → «Delete account»).',
  },
  {
    title: '4. Subscriptions & purchases',
    body: 'Paid features are offered as a subscription or one-time purchase via the Apple App Store or Google Play. Billing, automatic renewal and cancellation are handled through your store account according to its terms; you can cancel there at any time. The prices shown at the time of purchase apply. For digital content, the statutory right of withdrawal may expire as soon as the service begins with your consent.\n\nClub subscription: The club subscription is bought by the leader of a training group through their own store account. It unlocks the club features of the group and the number of seats purchased; the leader assigns the seats to members. Members with a seat additionally receive ANYVO Active for as long as they hold a seat and the club subscription is running. A club subscription does not replace a personal subscription, and vice versa. One club subscription is possible per store account. Cancellation, changes of size (number of seats) and refunds are handled by Apple or Google. After cancellation, the club subscription remains active until the end of the paid period; after that the club rights and the seats end. The entries of the group and its members are kept.',
  },
  {
    title: '5. Permitted use',
    body: 'You agree not to use the app abusively or unlawfully, not to infringe the rights of others, not to harass or insult others, not to send spam and not to upload harmful content or content contrary to animal welfare. Sections 8 and 9 describe how you report violations and how we deal with them. A report does not create a right to any particular measure.',
  },
  {
    title: '6. Your content',
    body: 'The rights to your content (photos, videos, notes, voice notes, training data) remain with you. You grant us the simple right to store and process this content solely for operating the app. If you mark a session as «shared», you make it accessible to your connected trainer.',
  },
  {
    title: '7. Contacts, chat and profile',
    body: 'ANYVO is not a public network: there are no public profiles, no wall and no public feed. Contacts only arise with the consent of both sides. You can block contacts at any time; after that nobody can write in the shared chat any more, and the previous history remains readable. Training groups have a shared group chat for the leader and the active members. You can withdraw your own messages; the group leader can hide messages. You decide yourself what your profile shows to contacts under «My profile». You are responsible for content you send or show to others.',
  },
  {
    title: '8. Reports and moderation',
    body: `Reporting in the app: you can report chat messages, group chat messages, contacts and profiles via «Report». The app confirms receipt immediately. The reported person does not learn who reported them.\n\nReporting without an account: anyone, also without an ANYVO account, can send notices of illegal content in ANYVO by email to ${LEGAL_CONTACT_EMAIL} (subject «Report»). Please state:\n• why you consider the content illegal,\n• exactly where it can be found (e.g. username, group, date and time, a screenshot if possible),\n• your name and email address (optional for notices of child sexual abuse),\n• that your information is accurate and complete to the best of your knowledge.\nWe confirm receipt by email and tell you our decision, together with information on how to appeal.\n\nHow we review: every report is reviewed by a human from the ANYVO team, carefully, promptly and impartially, on the basis of these terms of use and applicable law. We do not use automated tools that detect, assess or remove content. You can block contacts and withdraw your own messages yourself; the group leader can hide messages in the group chat.\n\nCriminal offences: if we receive information about a criminal offence that threatens the life or safety of persons, we inform the competent authorities.`,
  },
  {
    title: '9. Measures, statement of reasons and appeal',
    body: `In the event of a violation of these terms of use or of applicable law, depending on the severity we may hide or remove content, restrict individual features (e.g. writing in the chat), suspend an account temporarily or, for serious or repeated violations, permanently. We act proportionately and take into account the rights and legitimate interests of everyone involved.\n\nStatement of reasons: if we take such a measure, we inform the person concerned at the latest when it takes effect, by email to the address of their account. The statement names the measure and its duration, the facts and circumstances, whether it is based on a report, the rule or legal basis violated and how to appeal.\n\nAppeal: you can appeal against our decision within six months by email to ${LEGAL_CONTACT_EMAIL} (subject «Appeal»). This applies to the persons concerned as well as to people who reported something. A human reviews the decision again; if the appeal is justified, we lift the measure without delay. We tell you the outcome with reasons. The courts remain open to you.`,
  },
  {
    title: '10. Smart Coach / Smart Analysis',
    body: 'Smart Coach and Smart Analysis are rule- and statistics-based training evaluations. The hints are based exclusively on the training data you documented; no external AI/LLM services are used and no data is sent to external AI providers. Voice notes remain possible as audio; there is no automatic external transcription. The evaluations may be incomplete and do not replace professional, medical or veterinary advice; you are responsible for decisions about training or the health of your dog.',
  },
  {
    title: '11. Liability',
    body: 'To the extent permitted by law, we are not liable for slight negligence. Liability for intent, gross negligence and personal injury remains unaffected. Mandatory consumer protection rights remain unaffected. We accept no liability for training decisions and their consequences.',
  },
  {
    title: '12. Availability & changes',
    body: 'We strive for availability that is as uninterrupted as possible but do not owe 100 %. We may develop the app further and change or discontinue features. We announce material changes to these terms in the app.',
  },
  {
    title: '13. Applicable law & place of jurisdiction',
    body: 'Swiss law applies, excluding its conflict-of-law rules. The place of jurisdiction is, where permitted, the registered office of the provider. For consumers in the EU/EEA, the mandatory protective provisions and the place of jurisdiction of their country of residence remain unaffected.',
  },
  {
    title: '14. Contact and single point of contact',
    body: `Questions about these terms and all matters concerning ANYVO: ${LEGAL_CONTACT_EMAIL}\n\nThis email address is also the single point of contact under Articles 11 and 12 of the EU Digital Services Act (DSA), for authorities of the EU Member States, the European Commission and the European Board for Digital Services as well as for users. We answer in German and English. Your message is read and answered by a human, not by an automated system.\n\nPostal address Switzerland: ${LEGAL_PROVIDER_NAME}, ${LEGAL_PROVIDER_ADDRESS}\nPostal address in the EU: ${LEGAL_EU_POSTAL_ADDRESS}`,
  },
];

export const ACCOUNT_DELETION_EN_UPDATED = '9 December 2026';
export const ACCOUNT_DELETION_EN: LegalSection[] = [
  {
    title: '1. Delete in the app',
    body: 'You can delete your account yourself and permanently at any time:\n\n1. Open the ANYVO app\n2. Go to the «Profile» tab\n3. Scroll down and tap «Delete account»\n4. Confirm the security question\n\nYour account and all related data are removed immediately and irrevocably.',
  },
  {
    title: '2. What is deleted',
    body: '• Your account (email address, login data, display name)\n• All dog profiles (name, breed, date of birth, weight, pedigree, photos)\n• All training sessions including ratings, notes, photos, videos and voice notes\n• Tracking/GPS recordings, routes and markers\n• Performance metrics and evaluations\n• The link to your subscription/purchase status\n• Groups without other members. Groups with members are handed over to a member (organizers first) and are kept\n\nThe deletion is final and cannot be undone.',
  },
  {
    title: '3. Retention after deletion',
    body: 'With your confirmation, the data is removed from the active database immediately. Short-term encrypted backups are automatically overwritten within 30 days. After that, no data remains.',
  },
  {
    title: '4. Cancel your subscription separately',
    body: 'A running subscription is managed via your Google Play or App Store account and does NOT end automatically when you delete your account. Please also cancel an active subscription in the settings of your store. This also applies to a club subscription that you bought as the leader of a training group.',
  },
  {
    title: '5. No longer have access to the app?',
    body: `If you can no longer sign in, send us an email from the address registered with ANYVO to ${LEGAL_CONTACT_EMAIL} with the subject «Delete account». After verification we delete your account and all data within 30 days.`,
  },
  {
    title: '6. Contact',
    body: `ANYVO · dog.boss.vibes\nEmail: ${LEGAL_CONTACT_EMAIL}`,
  },
];

/** Deutsch und Schweizerdeutsch lesen die deutsche Fassung, alle anderen App-Sprachen die englische. */
export const isEnglishLegal = (locale: string | null | undefined) => !!locale && !/^(de|gsw)/i.test(locale);
