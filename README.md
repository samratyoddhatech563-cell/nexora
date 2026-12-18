# NEXORA

**One Platform. Every Organization.**
संस्थाओं के लिए डिजिटल प्लेटफॉर्म: संस्था रजिस्ट्रेशन, सदस्यता, डिजिटल ID कार्ड, नियुक्ति पत्र और QR सत्यापन।

## चरण 1 में क्या है (Phase 1)

- **लॉगिन / रजिस्ट्रेशन**: ईमेल + पासवर्ड, मोबाइल नंबर प्रोफाइल में (OTP लॉगिन SMS provider जुड़ने पर)
- **संस्था रजिस्ट्रेशन**: दस्तावेज़ सहित या बिना; स्थायी Organization ID (`NEX-2026-000001`); स्थितियाँ: Pending Review, Verified, Unverified, More Info Required, Rejected, Suspended
- **जुड़ना**: Organization ID या आमंत्रण लिंक/QR से (समय-सीमा, अधिकतम उपयोग, बंद करना, नया कोड); हर आवेदन एडमिन की मंज़ूरी से
- **संस्था एडमिन पैनल**: डैशबोर्ड, आवेदन (स्वीकार / अस्वीकार / और जानकारी), सदस्य (पद, विभाग, क्षेत्र, निलंबन, हटाना, CSV), एडमिन अधिकार (permission-based), सेटिंग्स, QR कोड, गतिविधि लॉग
- **डिजिटल ID कार्ड**: 6 प्रकार, बल्क जारी, PDF/PNG, QR सत्यापन, इतिहास, रद्द करना
- **पत्र**: 14 प्रकार (नियुक्ति पत्र, पद पत्र, प्रमाण पत्र…), संपादन योग्य टेम्पलेट, लेटरहेड, हस्ताक्षर, यूनिक दस्तावेज़ नंबर, QR, PDF
- **सदस्य पैनल**: मेरा ID कार्ड, मेरे पत्र, संस्था की जानकारी
- **सुपर एडमिन पैनल**: आँकड़े, संस्था समीक्षा, दस्तावेज़ देखना, स्वीकृति/निलंबन
- **सार्वजनिक सत्यापन पेज**: `/#/verify/<code>`
- **हिंदी / English**, मोबाइल-फ़र्स्ट, Android ऐप (APK + AAB)
- कोई भुगतान / लेन-देन मॉड्यूल नहीं (केवल QR प्रदर्शन)

## चरण 2: ग्रुप और चैट (Phase 2)

- **आधिकारिक ग्रुप**: केवल `groups` अधिकार वाले एडमिन बनाते हैं, सदस्य सीधे जोड़े जाते हैं, "केवल एडमिन संदेश" विकल्प
- **निजी ग्रुप**: कोई भी सदस्य बनाता है; बाकी लोग आमंत्रण स्वीकार करके जुड़ते हैं; ग्रुप एडमिन, छोड़ना
- **पर्सनल चैट**: उसी संस्था के सदस्यों के बीच; ब्लॉक
- **लाइव**: तुरंत संदेश, typing, ऑनलाइन / आख़िरी बार देखे गए, ✓ ✓✓ और नीले ✓✓
- जवाब, रिएक्शन, बदलना (15 मिनट), मेरे लिए / सबके लिए हटाना (1 घंटा), आगे भेजना, पिन, स्टार, खोज
- फोटो, वीडियो, PDF/दस्तावेज़, वॉइस नोट, पोल; मीडिया गैलरी; म्यूट / आर्काइव
- रिपोर्ट → संस्था के `chat` अधिकार वाले एडमिन; निजी चैट की सामग्री किसी एडमिन या सुपर एडमिन को API से नहीं दिखती

अगले चरण: ऑडियो/वीडियो कॉल, push सूचनाएँ, मीटिंग, कार्य, स्वयंसेवक, नोटिस, वेबसाइट बिल्डर, iOS ऐप।

## चरण 3: संस्था का पूरा काम-काज (Phase 3)

- **सूचना पटल** — सूचना/घोषणा/परिपत्र, ज़रूरी सूचना, पिन, फ़ाइलें, समाप्ति तिथि, स्तर/राज्य/जिले के हिसाब से भेजना, किसने पढ़ा की गिनती, WhatsApp पर शेयर।
- **सर्वे / राय** — एक विकल्प, कई विकल्प, रेटिंग, लिखित जवाब; गुमनाम सर्वे; नतीजे ग्राफ के साथ।
- **सुझाव / शिकायत** — टिकट नंबर, गुमनाम विकल्प, एडमिन का जवाब और स्थिति।
- **बैठक और कार्यक्रम** — ऑनलाइन/स्थल पर, आएँगे/नहीं जवाब, सीट सीमा, QR या कोड से उपस्थिति, उपस्थिति सूची (Excel), कार्यवृत्त, फोटो, रद्द करना, 1 दिन और 1 घंटा पहले याद दिलाना।
- **कार्य प्रबंधन** — सदस्यों को (स्तर/राज्य/जिले से चुनकर) कार्य देना, प्राथमिकता, अंतिम तिथि, फोटो/PDF रिपोर्ट, स्वीकार या सुधार माँगना।
- **स्वयंसेवक** — पंजीकरण (हुनर, समय, क्षेत्र), मंज़ूरी, सेवा-घंटे दर्ज करना और मंज़ूर करना, कुल घंटे/दिन, स्वयंसेवक नीति, प्रमाण पत्र (घंटे अपने-आप भरे)।
- **संस्था की वेबसाइट** — `/#/s/<पता>` पर हर संस्था की अपनी वेबसाइट: परिचय, उद्देश्य, टीम, समाचार, कार्यक्रम, गैलरी, संपर्क, "सदस्य बनें" बटन।
- **टीम ढाँचा** — राष्ट्रीय → प्रदेश → जिला → ब्लॉक → ग्राम।
- **Excel से सदस्य** — Excel/CSV सूची से एक साथ सैकड़ों निजी लिंक; मोबाइल नंबर मिलने पर पद सहित तुरंत सदस्यता; WhatsApp पर भेजना।
- **खाता हटाना, गोपनीयता नीति, उपयोग की शर्तें** — `/#/delete-account`, `/#/privacy`, `/#/terms` (Play Store और DPDP के लिए)। मुख्य एडमिन पद किसी और को सौंपना।
- Push सूचना के लिए `push_tokens` तालिका तैयार है; Firebase जुड़ने पर चालू होगी।

## Tech

React + Vite + Tailwind · Supabase (Postgres, Auth, Storage, RLS) · Capacitor (Android) · GitHub Actions + GitHub Pages

## Setup

1. **Database** — apply `supabase/migrations/*.sql` to the Supabase project, in order.
2. **Auth** — Supabase → Authentication → Sign In / Providers → Email: turn **Confirm email** off (or configure custom SMTP first; the built-in mailer only sends to team members).
3. **App config** — `.env.production` holds the public Supabase URL and anon (publishable) key.
4. **Super admin** — sign up in the app, open `/#/claim`, enter the one-time code stored as a hash in `super_admin_claims`.
5. **GitHub** — Settings → Pages → Source: *GitHub Actions*. Secrets for Android release signing:
   `NEXORA_KEYSTORE_BASE64`, `NEXORA_KEYSTORE_PASSWORD`, `NEXORA_KEY_ALIAS`, `NEXORA_KEY_PASSWORD`.
   Without them the workflow builds a test APK only.
6. Every push to `main` deploys the website and publishes a Release with the APK and AAB.

## Develop

```bash
npm install
npm run dev          # web app
npm run test:db      # 63 database permission tests (local Postgres via PGlite)
node supabase/tests/chat.test.mjs
node supabase/tests/phase3.test.mjs  # 52 chat permission tests
npm run android:sync # build web + copy into android/
```

## Security model

All data access goes through Postgres Row Level Security and `security definer` RPCs. Members cannot change their own designation or Member ID; only the owner can appoint admins; admins act only within the permissions they were given; organizations never see each other's data; verification pages expose only the holder's name, photo, designation and area.
