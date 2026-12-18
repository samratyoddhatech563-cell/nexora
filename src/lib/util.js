import { supabase } from './supabase';
import { isNative, nativeSave } from './native';

// Server error codes → readable messages.
const ERRORS = {
  NOT_AUTHENTICATED: ['कृपया पहले लॉगिन करें।', 'Please log in first.'],
  NAME_AND_TYPE_REQUIRED: ['संस्था का नाम और प्रकार ज़रूरी है।', 'Organization name and type are required.'],
  TOO_MANY_PENDING: ['आपकी 3 संस्थाएँ पहले से समीक्षा में हैं। उनकी समीक्षा पूरी होने दें।', 'You already have 3 organizations waiting for review.'],
  ORG_NOT_FOUND: ['इस ID से कोई संस्था नहीं मिली। ID दोबारा जाँचें।', 'No organization found with this ID.'],
  ORG_NOT_ACCEPTING: ['यह संस्था अभी नए सदस्य नहीं ले रही (समीक्षा बाकी है या रोक लगी है)।', 'This organization is not accepting members right now.'],
  INVITE_NOT_FOUND: ['यह आमंत्रण लिंक सही नहीं है।', 'This invitation is not valid.'],
  INVITE_DISABLED: ['यह आमंत्रण बंद कर दिया गया है।', 'This invitation has been disabled.'],
  INVITE_EXPIRED: ['इस आमंत्रण की समय-सीमा खत्म हो गई है।', 'This invitation has expired.'],
  INVITE_USED_UP: ['यह आमंत्रण अपनी अधिकतम सीमा तक इस्तेमाल हो चुका है।', 'This invitation has reached its limit.'],
  ALREADY_MEMBER: ['आप पहले से इस संस्था के सदस्य हैं।', 'You are already a member.'],
  MEMBERSHIP_SUSPENDED: ['इस संस्था में आपकी सदस्यता निलंबित है।', 'Your membership here is suspended.'],
  ALREADY_APPLIED: ['आपका आवेदन पहले से लंबित है।', 'You already have a pending application.'],
  PROFILE_INCOMPLETE: ['पहले अपनी प्रोफाइल में पूरा नाम भरें।', 'Please add your full name in your profile first.'],
  NOT_ALLOWED: ['यह काम अभी नहीं हो सकता।', 'This action is not allowed now.'],
  FORBIDDEN: ['आपके पास यह करने का अधिकार नहीं है।', 'You do not have permission to do this.'],
  ALREADY_DECIDED: ['इस आवेदन पर पहले ही निर्णय हो चुका है।', 'This application was already decided.'],
  ONLY_OWNER: ['यह काम केवल मुख्य एडमिन कर सकता है।', 'Only the main admin can do this.'],
  ONLY_OWNER_CAN_CHANGE_ADMIN: ['एडमिन की स्थिति केवल मुख्य एडमिन बदल सकता है।', 'Only the main admin can change an admin’s status.'],
  CANNOT_CHANGE_OWNER: ['मुख्य एडमिन की भूमिका नहीं बदली जा सकती।', 'The main admin’s role cannot be changed.'],
  CANNOT_CHANGE_OWNER_STATUS: ['मुख्य एडमिन को निलंबित या हटाया नहीं जा सकता।', 'The main admin cannot be suspended or removed.'],
  MEMBER_NOT_ACTIVE: ['यह सदस्य सक्रिय नहीं है।', 'This member is not active.'],
  ORG_NOT_APPROVED: ['संस्था की स्वीकृति के बाद ही ID कार्ड और पत्र जारी होंगे।', 'ID cards and letters can be issued after the organization is approved.'],
  TITLE_BODY_REQUIRED: ['शीर्षक और विषय-वस्तु ज़रूरी है।', 'Title and body are required.'],
  INVALID_CODE: ['कोड सही नहीं है या पहले इस्तेमाल हो चुका है।', 'Invalid or already-used code.'],
  TITLE_REQUIRED: ['शीर्षक / विषय ज़रूरी है।', 'A title / subject is required.'],
  DATE_REQUIRED: ['तारीख और समय ज़रूरी है।', 'Date and time are required.'],
  NO_QUESTIONS: ['कम से कम एक सवाल जोड़ें।', 'Add at least one question.'],
  TOO_MANY_QUESTIONS: ['अधिकतम 30 सवाल जोड़ सकते हैं।', 'At most 30 questions.'],
  BAD_QUESTION: ['हर सवाल लिखें; विकल्प वाले सवाल में कम से कम 2 विकल्प चाहिए।', 'Write every question; choice questions need at least 2 options.'],
  ANSWER_REQUIRED: ['सभी ज़रूरी सवालों के जवाब दें।', 'Please answer all required questions.'],
  BAD_ANSWER: ['कोई जवाब सही नहीं है, दोबारा देखें।', 'One of the answers is not valid.'],
  ALREADY_RESPONDED: ['आप इस सर्वे में पहले ही जवाब दे चुके हैं।', 'You have already answered this survey.'],
  SURVEY_CLOSED: ['यह सर्वे बंद हो चुका है।', 'This survey is closed.'],
  TOO_MANY_REQUESTS: ['आज के लिए सीमा पूरी हो गई, कल कोशिश करें।', 'Daily limit reached. Try tomorrow.'],
  EVENT_FULL: ['इस कार्यक्रम की सीटें भर चुकी हैं।', 'This event is full.'],
  EVENT_CLOSED: ['यह कार्यक्रम रद्द या बंद है।', 'This event is cancelled or closed.'],
  WRONG_CODE: ['उपस्थिति कोड गलत है।', 'Wrong attendance code.'],
  CHECKIN_CLOSED: ['उपस्थिति अभी दर्ज नहीं हो सकती (समय से बाहर)।', 'Attendance cannot be marked at this time.'],
  NO_ASSIGNEES: ['कम से कम एक सक्रिय सदस्य चुनें।', 'Choose at least one active member.'],
  TASK_CLOSED: ['यह कार्य बंद हो चुका है।', 'This task is closed.'],
  ALREADY_APPROVED: ['यह कार्य पहले ही स्वीकृत हो चुका है।', 'This task is already approved.'],
  EMPTY_SUBMISSION: ['रिपोर्ट में कुछ लिखें या फोटो/फ़ाइल लगाएँ।', 'Write something or attach a photo/file.'],
  BAD_ATTACHMENT: ['यह फ़ाइल यहाँ नहीं लग सकती।', 'This file cannot be attached here.'],
  NOT_ACTIVE_VOLUNTEER: ['स्वयंसेवक पंजीकरण स्वीकृत होने के बाद ही घंटे दर्ज होंगे।', 'Hours can be logged after your volunteer registration is approved.'],
  BAD_DATE: ['तारीख सही नहीं है (भविष्य की या 90 दिन से पुरानी नहीं)।', 'Invalid date (not in the future or older than 90 days).'],
  SLUG_TAKEN: ['यह वेब पता उपलब्ध नहीं है। छोटे अंग्रेज़ी अक्षर, अंक और - इस्तेमाल करें (3-40 अक्षर)।', 'This web address is not available. Use lowercase letters, numbers and - (3-40 characters).'],
  TRANSFER_OWNERSHIP_FIRST: ['आप ऐसी संस्था के मुख्य एडमिन हैं जिसमें और सदस्य हैं। पहले मुख्य एडमिन पद किसी और को सौंपें।', 'You are the main admin of an organization with other members. Hand over the main admin role first.'],
  ALREADY_OWNER: ['यह सदस्य पहले से मुख्य एडमिन है।', 'This member is already the main admin.'],
  BAD_LEVEL: ['स्तर सही नहीं है।', 'Invalid level.'],
  NO_ROWS: ['सूची में कोई पंक्ति नहीं मिली।', 'No rows found in the list.'],
  TOO_MANY_ROWS: ['एक बार में अधिकतम 1000 पंक्तियाँ।', 'At most 1000 rows at a time.'],
  check_constraint: ['भरी गई जानकारी सही नहीं है, दोबारा देखें।', 'Some details are not valid. Please check.'],
  'violates check constraint': ['भरी गई जानकारी सही नहीं है, दोबारा देखें।', 'Some details are not valid. Please check.'],
  'row-level security': ['आपके पास यह करने का अधिकार नहीं है।', 'You do not have permission to do this.'],
  'Invalid login credentials': ['ईमेल या पासवर्ड गलत है।', 'Wrong email or password.'],
  'User already registered': ['यह ईमेल पहले से रजिस्टर है। लॉगिन करें।', 'This email is already registered. Please log in.'],
  ADMINS_ONLY: ['इस ग्रुप में केवल एडमिन संदेश भेज सकते हैं।', 'Only admins can send messages in this group.'],
  BLOCKED: ['आप इस व्यक्ति को संदेश नहीं भेज सकते (ब्लॉक)।', 'You cannot message this person (blocked).'],
  EDIT_TIME_OVER: ['संदेश 15 मिनट के अंदर ही बदला जा सकता है।', 'Messages can be edited within 15 minutes only.'],
  NAME_REQUIRED: ['ग्रुप का नाम ज़रूरी है।', 'Group name is required.'],
  EMPTY_MESSAGE: ['खाली संदेश नहीं भेजा जा सकता।', 'Cannot send an empty message.'],
  BAD_POLL: ['पोल में सवाल और कम से कम 2 विकल्प चाहिए।', 'A poll needs a question and at least 2 options.'],
  FILE_TOO_LARGE: ['फ़ाइल 25 MB से बड़ी है।', 'File is larger than 25 MB.'],
  'Signups not allowed':['अभी नए खाते बनाना बंद है। कृपया NEXORA टीम से संपर्क करें।', 'New sign-ups are turned off right now. Please contact the NEXORA team.'],
  'Email not confirmed': ['पहले अपने ईमेल में आया पुष्टि लिंक खोलें।', 'Please confirm your email first.'],
  'Error sending confirmation email': ['पुष्टि ईमेल नहीं भेजा जा सका। कृपया NEXORA टीम से संपर्क करें।', 'Could not send the confirmation email. Please contact the NEXORA team.'],
};

export function errText(err, lang = 'hi') {
  const msg = err?.message || String(err || '');
  const key = Object.keys(ERRORS).find((k) => msg.includes(k));
  if (key) return ERRORS[key][lang === 'en' ? 1 : 0];
  if (/Password should be/i.test(msg)) return lang === 'en' ? 'Password must be at least 6 characters.' : 'पासवर्ड कम से कम 6 अक्षर का हो।';
  if (/Failed to fetch|NetworkError/i.test(msg)) return lang === 'en' ? 'No internet connection. Please try again.' : 'इंटरनेट कनेक्शन नहीं है। फिर से कोशिश करें।';
  return msg || (lang === 'en' ? 'Something went wrong.' : 'कुछ गड़बड़ हो गई।');
}

export const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(d);
  return isNaN(x) ? '—' : x.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '-');
};
export const todayISO = () => new Date().toISOString().slice(0, 10);
export const addYearsISO = (n) => { const d = new Date(); d.setFullYear(d.getFullYear() + n); return d.toISOString().slice(0, 10); };

// Shrink a photo before upload so cards load fast on mobile data.
// Large camera photos are reduced in halves with high-quality smoothing, so faces stay sharp.
export async function shrinkImage(file, max = 1280, quality = 0.92) {
  if (!file.type.startsWith('image/')) return file;
  const img = await new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i); i.onerror = rej;
    i.src = URL.createObjectURL(file);
  });
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const tw = Math.round(img.width * scale), th = Math.round(img.height * scale);
  const draw = (src, w, h) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    return cv;
  };
  let src = img, w = img.width, h = img.height;
  while (w / 2 >= tw * 1.05) { w = Math.round(w / 2); h = Math.round(h / 2); src = draw(src, w, h); }
  const c = draw(src, tw, th);
  const keepPng = file.type === 'image/png';
  const blob = await new Promise((r) => c.toBlob(r, keepPng ? 'image/png' : 'image/jpeg', quality));
  return new File([blob], file.name.replace(/\.\w+$/, keepPng ? '.png' : '.jpg'), { type: blob.type });
}

export async function uploadPublic(folder, file, name = 'file') {
  const f = await shrinkImage(file);
  const ext = f.type === 'image/png' ? 'png' : f.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${folder}/${name}-${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from('public-assets').upload(path, f, { contentType: f.type, cacheControl: '31536000' });
  if (error) throw error;
  return supabase.storage.from('public-assets').getPublicUrl(path).data.publicUrl;
}

export function downloadBlob(blob, filename) {
  if (isNative) return nativeSave(blob, filename);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function toCSV(rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return '﻿' + rows.map((r) => r.map(esc).join(',')).join('\n');
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

export const fill = (tpl, vars) => tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? '');

export const ORG_TYPES = [
  ['NGO / Foundation', 'NGO / फाउंडेशन'], ['Trust', 'ट्रस्ट'], ['Society', 'सोसाइटी'], ['Social Organization', 'सामाजिक संगठन'],
  ['Political Organization', 'राजनीतिक संगठन'], ['Educational Institution', 'शैक्षणिक संस्थान'], ['School / College', 'स्कूल / कॉलेज'],
  ['Coaching Center', 'कोचिंग सेंटर'], ['Youth Organization', 'युवा संगठन'], ['Women Organization', 'महिला संगठन'],
  ['Trade Union', 'ट्रेड यूनियन'], ['Association / Club', 'एसोसिएशन / क्लब'], ['Business Organization', 'व्यावसायिक संगठन'],
  ['Professional Community', 'पेशेवर समुदाय'], ['Other', 'अन्य'],
];

export const STATES = ['Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chandigarh', 'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand',
  'Karnataka', 'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha',
  'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'];

export const PERMISSIONS = [
  ['members', 'सदस्य प्रबंधन (आवेदन, सदस्य, आमंत्रण, ID कार्ड)', 'Member management (applications, members, invitations, ID cards)'],
  ['documents', 'दस्तावेज़ प्रबंधन (नियुक्ति पत्र, प्रमाण पत्र)', 'Document management (letters, certificates)'],
  ['notices', 'सूचना पटल, सर्वे, सुझाव/शिकायत', 'Notice board, surveys, suggestions/complaints'],
  ['meetings', 'बैठक और कार्यक्रम (उपस्थिति, कार्यवृत्त, फोटो)', 'Meetings & events (attendance, minutes, photos)'],
  ['tasks', 'कार्य प्रबंधन (कार्य देना, रिपोर्ट जाँचना)', 'Task management (assign, review reports)'],
  ['volunteers', 'स्वयंसेवक प्रबंधन (पंजीकरण, घंटे, प्रमाण पत्र)', 'Volunteer management (registration, hours, certificates)'],
  ['website', 'संस्था की वेबसाइट', 'Organization website'],
  ['groups', 'ग्रुप प्रबंधन (आधिकारिक ग्रुप बनाना, सदस्य जोड़ना)', 'Group management (official groups, members)'],
  ['chat', 'चैट मॉडरेशन (रिपोर्ट देखना, आधिकारिक ग्रुप में संदेश हटाना)', 'Chat moderation (reports, removing messages in official groups)'],
  ['settings', 'संस्था सेटिंग्स (प्रोफाइल, लोगो, QR)', 'Organization settings (profile, logo, QR)'],
  ['reports', 'रिपोर्ट और गतिविधि लॉग', 'Reports and activity log'],
];

export const CARD_TYPES = [
  ['member', 'सदस्य', 'Member'], ['office_bearer', 'पदाधिकारी', 'Office Bearer'], ['volunteer', 'स्वयंसेवक', 'Volunteer'],
  ['employee', 'कर्मचारी', 'Employee'], ['teacher', 'शिक्षक', 'Teacher'], ['student', 'छात्र', 'Student'],
];

export const ORG_STATUS = {
  pending_review: ['समीक्षा लंबित', 'Pending review', 'amber'],
  verified: ['Verified (NEXORA द्वारा जाँची गई)', 'Verified by NEXORA', 'green'],
  unverified: ['Unverified', 'Unverified', 'slate'],
  more_info_required: ['और जानकारी चाहिए', 'More info required', 'amber'],
  rejected: ['अस्वीकृत', 'Rejected', 'red'],
  suspended: ['निलंबित', 'Suspended', 'red'],
};

export const APP_STATUS = {
  pending: ['लंबित', 'Pending', 'amber'],
  approved: ['स्वीकृत', 'Approved', 'green'],
  rejected: ['अस्वीकृत', 'Rejected', 'red'],
  more_info_required: ['और जानकारी चाहिए', 'More info required', 'amber'],
  withdrawn: ['वापस लिया', 'Withdrawn', 'slate'],
};

export const MEMBER_STATUS = {
  active: ['सक्रिय', 'Active', 'green'],
  suspended: ['निलंबित', 'Suspended', 'red'],
  removed: ['हटाया गया', 'Removed', 'slate'],
};

export const ROLE = {
  owner: ['मुख्य एडमिन', 'Main admin', 'brand'],
  admin: ['एडमिन', 'Admin', 'brand'],
  member: ['सदस्य', 'Member', 'slate'],
};
