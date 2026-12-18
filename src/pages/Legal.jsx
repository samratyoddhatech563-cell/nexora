// Privacy policy, terms of use and account deletion (public pages; also needed for Play Store and DPDP).
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/i18n';
import { errText, fmtDate } from '../lib/util';
import { Button, Card, Field, Input, Loading, Notice, Textarea, useAsync, useToast } from '../components/ui';

const UPDATED = '2026-12-18';

function usePlatform() {
  return useAsync(async () => (await supabase.rpc('platform_info')).data || {}, []);
}

function Contact({ p, T }) {
  const email = p.grievance_email || p.contact_email;
  const phone = p.grievance_phone || p.contact_phone;
  return (
    <div className="rounded-2xl bg-canvas p-4 text-[15px] leading-relaxed">
      <p><b>{T('संचालक', 'Operator')}:</b> {p.operator_name || 'Samrat Yodha Foundation'}</p>
      {p.grievance_officer && <p><b>{T('शिकायत अधिकारी', 'Grievance officer')}:</b> {p.grievance_officer}</p>}
      {email && <p><b>{T('ईमेल', 'Email')}:</b> <a className="text-brand underline" href={`mailto:${email}`}>{email}</a></p>}
      {phone && <p><b>{T('फोन', 'Phone')}:</b> {phone}</p>}
      {p.address && <p><b>{T('पता', 'Address')}:</b> {p.address}</p>}
      {!email && !phone && <p>{T('संपर्क: NEXORA ऐप में Super Admin / संस्था के एडमिन के माध्यम से।', 'Contact: through the NEXORA app.')}</p>}
    </div>
  );
}

function Page({ title, children }) {
  const { lang, setLang, T } = useLang();
  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <Link to="/" className="flex items-center gap-2"><img src="./icon-192.png" alt="" width="34" height="34" className="rounded-[9px]" /><span className="text-xl font-extrabold text-brand">NEXORA</span></Link>
        <button onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')} className="h-9 rounded-lg border border-line px-2.5 text-sm font-semibold">{lang === 'hi' ? 'EN' : 'हिं'}</button>
      </div>
      <h1 className="text-3xl font-extrabold">{title}</h1>
      <p className="mb-6 mt-1 text-sm text-muted">{T('अंतिम बदलाव', 'Last updated')}: {fmtDate(UPDATED)}</p>
      <div className="grid gap-6 text-[16px] leading-relaxed">{children}</div>
      <div className="mt-10 flex flex-wrap gap-4 border-t border-line pt-4 text-sm">
        <Link className="text-brand" to="/privacy">{T('गोपनीयता नीति', 'Privacy policy')}</Link>
        <Link className="text-brand" to="/terms">{T('उपयोग की शर्तें', 'Terms of use')}</Link>
        <Link className="text-brand" to="/delete-account">{T('खाता हटाएँ', 'Delete account')}</Link>
      </div>
    </div>
  );
}

const S = ({ h, children }) => <section><h2 className="mb-2 text-xl font-bold">{h}</h2><div className="grid gap-2">{children}</div></section>;
const L = ({ items }) => <ul className="list-disc space-y-1 pl-6">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;

export function Privacy() {
  const { T } = useLang();
  const p = usePlatform().data || {};
  return (
    <Page title={T('गोपनीयता नीति', 'Privacy policy')}>
      <p>{T(`NEXORA एक ऐप और वेबसाइट है जिससे संस्थाएँ अपने सदस्यों, ID कार्ड, पत्र, ग्रुप, चैट, बैठक, कार्य और स्वयंसेवकों का प्रबंधन करती हैं। इसे ${p.operator_name || 'Samrat Yodha Foundation'} चलाता है। यह नीति बताती है कि हम आपकी कौन-सी जानकारी लेते हैं, क्यों लेते हैं, किसे दिखती है और आप उसे कैसे बदल या हटा सकते हैं। यह नीति भारत के डिजिटल व्यक्तिगत डेटा संरक्षण अधिनियम, 2023 (DPDP) को ध्यान में रखकर लिखी गई है।`,
        `NEXORA is an app and website that organizations use to manage members, ID cards, letters, groups, chat, meetings, tasks and volunteers. It is operated by ${p.operator_name || 'Samrat Yodha Foundation'}. This policy explains what we collect, why, who can see it and how you can change or delete it. It is written with India's Digital Personal Data Protection Act, 2023 (DPDP) in mind.`)}</p>

      <S h={T('1. हम कौन-सी जानकारी लेते हैं', '1. What we collect')}>
        <L items={[
          T('खाता: नाम, ईमेल, मोबाइल नंबर, पासवर्ड (सुरक्षित रूप में, हम पढ़ नहीं सकते)।', 'Account: name, email, mobile number, password (stored securely; we cannot read it).'),
          T('प्रोफाइल (आप जो भरें): फोटो, जन्मतिथि, लिंग, पता, राज्य, जिला, शिक्षा, व्यवसाय।', 'Profile (what you fill in): photo, date of birth, gender, address, state, district, education, profession.'),
          T('संस्था में सदस्यता: सदस्य ID, पद, विभाग, स्तर, क्षेत्र, ID कार्ड, नियुक्ति पत्र / प्रमाण पत्र।', 'Membership: member ID, post, department, level, area, ID cards, letters and certificates.'),
          T('आपके द्वारा भेजी सामग्री: चैट संदेश, फोटो, वीडियो, वॉइस, फ़ाइलें, पोल, कार्य-रिपोर्ट, सुझाव/शिकायत, सर्वे के जवाब।', 'Content you send: chat messages, photos, videos, voice notes, files, polls, task reports, suggestions/complaints, survey answers.'),
          T('गतिविधि: बैठक में उपस्थिति, स्वयंसेवा के घंटे, सूचना पढ़ने की स्थिति, आखिरी बार ऑनलाइन का समय।', 'Activity: meeting attendance, volunteer hours, notices read, last-seen time.'),
          T('तकनीकी: लॉगिन का समय और सुरक्षा के लिए ज़रूरी सामान्य तकनीकी लॉग।', 'Technical: sign-in times and basic logs needed for security.'),
        ]} />
        <p>{T('हम आपकी लोकेशन, संपर्क सूची (contacts) या फोन की दूसरी फ़ाइलें नहीं लेते। फोटो/फ़ाइल तभी जाती है जब आप खुद चुनते हैं। माइक्रोफ़ोन केवल वॉइस संदेश रिकॉर्ड करते समय।', 'We do not take your location, contacts or other files. Photos/files are sent only when you choose them. The microphone is used only while you record a voice note.')}</p>
      </S>

      <S h={T('2. जानकारी क्यों ली जाती है', '2. Why we use it')}>
        <L items={[
          T('आपका खाता चलाने और आपको संस्था से जोड़ने के लिए।', 'To run your account and connect you with organizations.'),
          T('संस्था द्वारा ID कार्ड, पत्र, प्रमाण पत्र बनाने और उन्हें QR से जाँचने के लिए।', 'So organizations can issue ID cards, letters and certificates that can be checked by QR.'),
          T('चैट, ग्रुप, सूचना, बैठक, कार्य, सर्वे और स्वयंसेवक सुविधाएँ चलाने के लिए।', 'To run chat, groups, notices, meetings, tasks, surveys and volunteer features.'),
          T('सुरक्षा, धोखाधड़ी रोकने और कानूनी दायित्व निभाने के लिए।', 'For security, fraud prevention and legal obligations.'),
        ]} />
        <p>{T('हम आपकी जानकारी कभी बेचते नहीं हैं, विज्ञापन के लिए इस्तेमाल नहीं करते, और NEXORA पर कोई पैसों का लेन-देन नहीं होता।', 'We never sell your data, never use it for advertising, and there are no money transactions on NEXORA.')}</p>
      </S>

      <S h={T('3. आपकी जानकारी किसे दिखती है', '3. Who can see your data')}>
        <L items={[
          T('जिस संस्था में आप आवेदन करते हैं/सदस्य हैं, उसके अधिकृत एडमिन आपकी प्रोफाइल और सदस्यता की जानकारी देख सकते हैं।', 'Authorized admins of an organization you apply to or belong to can see your profile and membership details.'),
          T('संस्था के बाकी सदस्य केवल आपका नाम, फोटो, पद और क्षेत्र देख सकते हैं — मोबाइल नंबर या ईमेल नहीं।', 'Other members only see your name, photo, post and area — not your mobile number or email.'),
          T('निजी चैट केवल उसमें शामिल लोग पढ़ सकते हैं। संस्था के एडमिन और NEXORA के एडमिन भी आपकी निजी चैट नहीं पढ़ सकते। ग्रुप चैट उस ग्रुप के सदस्य पढ़ते हैं।', 'Private chats can be read only by the people in them — not by organization admins or NEXORA admins. Group chats are read by group members.'),
          T('ID कार्ड/पत्र का QR स्कैन करने वाला कोई भी व्यक्ति केवल सीमित जानकारी (नाम, पद, संस्था, वैधता) देखता है।', 'Anyone scanning an ID card/letter QR sees only limited details (name, post, organization, validity).'),
          T('संस्था की सार्वजनिक वेबसाइट पर केवल वही पदाधिकारी (नाम, फोटो, पद, क्षेत्र) दिखते हैं जिन्हें संस्था चुनती है।', 'An organization’s public website shows only the office-bearers it chooses (name, photo, post, area).'),
          T('गुमनाम सर्वे और गुमनाम शिकायत में आपका नाम एडमिन को नहीं दिखता।', 'In anonymous surveys and complaints your name is not shown to admins.'),
          T('सेवा प्रदाता: डेटा Supabase के सर्वर (मुंबई, भारत क्षेत्र) पर रहता है; वेबसाइट GitHub Pages से चलती है। ये केवल सेवा चलाने के लिए डेटा संभालते हैं।', 'Service providers: data is stored on Supabase servers (Mumbai, India region); the website is served by GitHub Pages. They process data only to run the service.'),
          T('कानून द्वारा माँगे जाने पर ही सरकारी संस्थाओं को जानकारी दी जा सकती है।', 'Data may be shared with authorities only when required by law.'),
        ]} />
      </S>

      <S h={T('4. सुरक्षा', '4. Security')}>
        <p>{T('सारा डेटा इंटरनेट पर एन्क्रिप्टेड (HTTPS) जाता है। डेटाबेस में हर जानकारी पर अलग-अलग अनुमति के नियम (Row Level Security) लगे हैं, ताकि हर व्यक्ति केवल वही देख सके जिसका उसे अधिकार है। निजी फ़ाइलें केवल समय-सीमित लिंक से खुलती हैं। चैट अभी “एंड-टू-एंड एन्क्रिप्टेड” नहीं है; यह आगे जोड़ने की योजना है।', 'All data travels encrypted (HTTPS). The database enforces per-record permission rules (Row Level Security) so people only see what they are allowed to. Private files open only through time-limited links. Chat is not end-to-end encrypted yet; this is planned.')}</p>
      </S>

      <S h={T('5. जानकारी कितने समय रखी जाती है', '5. How long we keep data')}>
        <p>{T('जब तक आपका खाता चालू है। खाता हटाने पर आपकी प्रोफाइल, सदस्यताएँ, ID कार्ड, पत्र, निजी फ़ाइलें और कार्य-रिपोर्ट हटा दी जाती हैं; आपके भेजे चैट संदेश “संदेश हटाया गया” बन जाते हैं। संस्था के रिकॉर्ड (जैसे गतिविधि लॉग) में आपका नाम हटाकर केवल घटना रहती है। केवल यह गिनती रखी जाती है कि एक खाता हटाया गया (बिना पहचान के)।', 'As long as your account is active. When you delete it, your profile, memberships, ID cards, letters, personal files and task reports are removed; chat messages you sent become “message deleted”. Organization records (such as activity logs) keep only the event without your identity. We keep only an anonymous count that an account was deleted.')}</p>
      </S>

      <S h={T('6. आपके अधिकार', '6. Your rights')}>
        <L items={[
          T('अपनी जानकारी देखना और प्रोफाइल में खुद सुधारना।', 'See your data and correct it yourself in your profile.'),
          T('किसी भी समय सहमति वापस लेना और खाता हटाना (“खाता हटाएँ” पेज से)।', 'Withdraw consent and delete your account at any time (from the “Delete account” page).'),
          T('शिकायत दर्ज करना — नीचे दिए शिकायत संपर्क पर। संतोष न होने पर भारत के डेटा संरक्षण बोर्ड से संपर्क कर सकते हैं।', 'Raise a grievance with the contact below. If unresolved, you may approach the Data Protection Board of India.'),
          T('किसी अन्य व्यक्ति को नामित करना, जो आपकी मृत्यु या असमर्थता की स्थिति में आपके अधिकार इस्तेमाल कर सके।', 'Nominate another person to exercise your rights in case of death or incapacity.'),
        ]} />
      </S>

      <S h={T('7. बच्चे', '7. Children')}>
        <p>{T('NEXORA 18 वर्ष या उससे अधिक आयु के लोगों के लिए है। 18 वर्ष से कम आयु के व्यक्ति केवल माता-पिता/अभिभावक की सहमति से और उनकी देखरेख में इस्तेमाल करें। ऐसी जानकारी मिलने पर कि बिना सहमति किसी बच्चे का खाता बना है, हम उसे हटा सकते हैं।', 'NEXORA is meant for people aged 18 or above. Anyone under 18 may use it only with a parent’s/guardian’s consent and supervision. We may delete an account if we learn it belongs to a child without such consent.')}</p>
      </S>

      <S h={T('8. बदलाव', '8. Changes')}>
        <p>{T('नीति में बदलाव होने पर यह पेज अपडेट होगा और ज़रूरी बदलाव की सूचना ऐप में दी जाएगी।', 'When this policy changes we will update this page and announce important changes in the app.')}</p>
      </S>

      <S h={T('9. संपर्क और शिकायत', '9. Contact and grievances')}><Contact p={p} T={T} /></S>
    </Page>
  );
}

export function Terms() {
  const { T } = useLang();
  const p = usePlatform().data || {};
  return (
    <Page title={T('उपयोग की शर्तें', 'Terms of use')}>
      <p>{T('NEXORA का इस्तेमाल करके आप इन शर्तों से सहमत होते हैं।', 'By using NEXORA you agree to these terms.')}</p>
      <S h={T('1. सेवा', '1. The service')}>
        <p>{T(`NEXORA संस्थाओं के प्रबंधन का एक डिजिटल मंच है, जिसे ${p.operator_name || 'Samrat Yodha Foundation'} चलाता है। हम सेवा को बेहतर बनाने के लिए सुविधाएँ बदल, जोड़ या हटा सकते हैं।`, `NEXORA is a digital platform for managing organizations, operated by ${p.operator_name || 'Samrat Yodha Foundation'}. We may change, add or remove features to improve the service.`)}</p>
      </S>
      <S h={T('2. संस्थाओं की ज़िम्मेदारी', '2. Organizations’ responsibility')}>
        <L items={[
          T('हर संस्था अपनी जानकारी, अपने सदस्यों, अपने जारी किए ID कार्ड, नियुक्ति पत्र, प्रमाण पत्र, सूचना और वेबसाइट की सामग्री के लिए खुद ज़िम्मेदार है।', 'Each organization is responsible for its information, its members, and the ID cards, letters, certificates, notices and website content it issues.'),
          T('NEXORA पर “Verified” का अर्थ केवल इतना है कि NEXORA ने दी गई जानकारी/दस्तावेज़ देखे हैं। यह कोई सरकारी पंजीकरण या मान्यता नहीं है।', '“Verified” on NEXORA only means NEXORA reviewed the information/documents provided. It is not government registration or recognition.'),
          T('संस्था किसी को गलत पद, फर्जी पत्र या भ्रामक पहचान जारी नहीं करेगी।', 'Organizations must not issue false posts, fake letters or misleading identities.'),
        ]} />
      </S>
      <S h={T('3. क्या मना है', '3. What is not allowed')}>
        <L items={[
          T('हिंसा, नफरत, किसी जाति/धर्म/समुदाय के विरुद्ध भड़काऊ सामग्री, धमकी या उत्पीड़न।', 'Violence, hate, content inciting against any caste/religion/community, threats or harassment.'),
          T('किसी और की पहचान बनाना, फर्जी दस्तावेज़, किसी सरकारी विभाग की नकल।', 'Impersonation, forged documents, imitating any government body.'),
          T('अश्लील सामग्री, बच्चों से जुड़ी किसी भी तरह की आपत्तिजनक सामग्री।', 'Obscene content, or any objectionable content involving children.'),
          T('गैर-कानूनी काम, स्पैम, धोखाधड़ी, किसी से पैसे ठगना।', 'Illegal activity, spam, fraud, or cheating anyone of money.'),
          T('ऐप/सर्वर को नुकसान पहुँचाने या दूसरों का डेटा चुराने की कोशिश।', 'Attempting to harm the app/servers or steal others’ data.'),
        ]} />
        <p>{T('ऐसा करने पर सामग्री हटाई जा सकती है और खाता या संस्था निलंबित की जा सकती है। ज़रूरत पड़ने पर कानून के अनुसार जानकारी अधिकारियों को दी जा सकती है।', 'Such content may be removed and the account or organization suspended. Where required by law, information may be shared with authorities.')}</p>
      </S>
      <S h={T('4. पैसों का लेन-देन नहीं', '4. No money transactions')}>
        <p>{T('NEXORA पर कोई भुगतान, दान, शुल्क या पैसों का हिसाब नहीं होता। संस्था का UPI QR केवल दिखाने के लिए है; किसी भी भुगतान की पूरी ज़िम्मेदारी देने वाले और संस्था की है।', 'NEXORA handles no payments, donations, fees or accounts. An organization’s UPI QR is display-only; any payment is solely between the payer and the organization.')}</p>
      </S>
      <S h={T('5. आपका खाता', '5. Your account')}>
        <p>{T('अपना पासवर्ड सुरक्षित रखें। सही जानकारी दें। आप कभी भी “खाता हटाएँ” पेज से खाता हटा सकते हैं।', 'Keep your password safe and give correct information. You can delete your account anytime from the “Delete account” page.')}</p>
      </S>
      <S h={T('6. ज़िम्मेदारी की सीमा', '6. Limitation of liability')}>
        <p>{T('सेवा “जैसी है” के आधार पर दी जाती है। हम सेवा लगातार और बिना गड़बड़ी के चलाने का पूरा प्रयास करते हैं, पर किसी संस्था या उपयोगकर्ता द्वारा डाली गई सामग्री, या उनके आपसी व्यवहार के लिए NEXORA ज़िम्मेदार नहीं है।', 'The service is provided “as is”. We try hard to keep it running smoothly, but NEXORA is not responsible for content posted by organizations or users, or for dealings between them.')}</p>
      </S>
      <S h={T('7. कानून', '7. Governing law')}>
        <p>{T('ये शर्तें भारत के कानून के अनुसार हैं।', 'These terms are governed by the laws of India.')}</p>
      </S>
      <S h={T('8. संपर्क', '8. Contact')}><Contact p={p} T={T} /></S>
    </Page>
  );
}

export function DeleteAccount() {
  const { user, signOut } = useAuth();
  const { lang, T } = useLang();
  const toast = useToast();
  const nav = useNavigate();
  const p = usePlatform().data || {};
  const [reason, setReason] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState('');
  const [done, setDone] = useState(false);
  const blockers = useAsync(async () => (user ? (await supabase.rpc('my_deletion_blockers')).data || [] : []), [user?.id]);
  const word = T('हटाएँ', 'DELETE');

  const run = async () => {
    setBusy(T('आपकी फ़ाइलें हटाई जा रही हैं…', 'Removing your files…'));
    try {
      const { data: files } = await supabase.rpc('my_media_paths');
      const byBucket = {};
      (files || []).forEach((f) => (byBucket[f.bucket] = byBucket[f.bucket] || []).push(f.path));
      for (const [b, paths] of Object.entries(byBucket)) {
        for (let i = 0; i < paths.length; i += 100) await supabase.storage.from(b).remove(paths.slice(i, i + 100));
      }
      setBusy(T('खाता हटाया जा रहा है…', 'Deleting account…'));
      const { error } = await supabase.rpc('delete_my_account', { p_reason: reason });
      if (error) throw error;
      try { await signOut(); } catch { /* session already gone */ }
      setDone(true);
    } catch (e) { toast(errText(e, lang)); }
    setBusy('');
  };

  return (
    <Page title={T('खाता हटाएँ', 'Delete account')}>
      {done ? (
        <Notice color="green" title={T('आपका NEXORA खाता हटा दिया गया है।', 'Your NEXORA account has been deleted.')}>{T('धन्यवाद। आप कभी भी नया खाता बना सकते हैं।', 'Thank you. You can create a new account anytime.')}</Notice>
      ) : (
        <>
          <S h={T('खाता हटाने पर क्या होगा', 'What happens when you delete')}>
            <L items={[
              T('आपकी प्रोफाइल, फोटो, सभी संस्थाओं की सदस्यता, ID कार्ड, पत्र और प्रमाण पत्र हमेशा के लिए हट जाएँगे।', 'Your profile, photo, all memberships, ID cards, letters and certificates are removed permanently.'),
              T('आपके भेजे चैट संदेश “संदेश हटाया गया” दिखेंगे; आपकी भेजी फ़ाइलें हट जाएँगी।', 'Chat messages you sent show as “message deleted”; files you sent are removed.'),
              T('जिस संस्था में आप अकेले सदस्य और मुख्य एडमिन हैं, वह संस्था भी हट जाएगी।', 'An organization where you are the only member and main admin is deleted too.'),
              T('अगर आप किसी ऐसी संस्था के मुख्य एडमिन हैं जिसमें और सदस्य हैं, तो पहले “सदस्य” में जाकर किसी को मुख्य एडमिन पद सौंपें।', 'If you are main admin of an organization with other members, first hand the role to someone (in Members).'),
              T('यह काम वापस नहीं हो सकता।', 'This cannot be undone.'),
            ]} />
          </S>
          {!user ? (
            <Card className="grid gap-3">
              <p>{T('खाता हटाने के लिए पहले उसी खाते से लॉगिन करें, फिर इसी पेज पर आएँ (प्रोफाइल → खाता हटाएँ)।', 'To delete your account, log in with it and come back to this page (Profile → Delete account).')}</p>
              <Button onClick={() => { try { sessionStorage.setItem('nexora.after', '/delete-account'); } catch { /* ignore */ } nav('/login'); }}>{T('लॉगिन करें', 'Log in')}</Button>
              <p className="text-sm text-muted">{T('लॉगिन नहीं हो पा रहा? नीचे दिए संपर्क पर अपने खाते का ईमेल लिखकर हटाने का अनुरोध भेजें।', 'Cannot log in? Email a deletion request from your account email to the contact below.')}</p>
              <Contact p={p} T={T} />
            </Card>
          ) : blockers.loading ? <Loading /> : blockers.data?.length ? (
            <Notice color="red" title={T('पहले मुख्य एडमिन पद सौंपें', 'Hand over the main admin role first')}>
              {blockers.data.map((b) => (
                <p key={b.org_id} className="mt-1">• <Link className="font-bold underline" to={`/org/${b.org_id}/members`}>{b.org_name}</Link> — {T(`${b.other_members} और सदस्य`, `${b.other_members} other members`)}</p>
              ))}
              <p className="mt-2">{T('सदस्य खोलें → किसी सदस्य पर टैप करें → “मुख्य एडमिन पद इन्हें सौंपें”।', 'Open Members → tap a member → “Make them the main admin”.')}</p>
            </Notice>
          ) : (
            <Card className="grid gap-4">
              <p>{T('खाता', 'Account')}: <b>{user.email}</b></p>
              <Field label={T('हटाने का कारण (वैकल्पिक)', 'Reason (optional)')}><Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>
              <Field label={T(`पुष्टि के लिए “${word}” लिखें`, `Type “${word}” to confirm`)}><Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} /></Field>
              <Button variant="danger" busy={!!busy} disabled={confirmText.trim().toUpperCase() !== word.toUpperCase()} onClick={run}>{busy || T('मेरा खाता हमेशा के लिए हटाएँ', 'Delete my account permanently')}</Button>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}
