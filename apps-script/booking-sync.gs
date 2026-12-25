function authorizeAppsScript() {
  const config = getConfig_();
  const cal = CalendarApp.getCalendarById(config.primaryCalendarId);
  const quota = MailApp.getRemainingDailyQuota();
  const token = ScriptApp.getOAuthToken();
  Logger.log('Authorized successfully. Calendar: ' + (cal ? cal.getName() : 'none') + ', Email quota: ' + quota + ', Token length: ' + (token ? token.length : 0));
  return {
    authorized: true,
    calendarFound: !!cal,
    emailQuotaRemaining: quota,
  };
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function isTransientGoogleError_(err) {
  const message = String(err && err.message ? err.message : err || '').toLowerCase();
  return message.indexOf('service is currently unavailable') !== -1 ||
    message.indexOf('server error occurred') !== -1 ||
    message.indexOf('error code internal') !== -1 ||
    message.indexOf('internal error') !== -1 ||
    message.indexOf('backend error') !== -1 ||
    message.indexOf('timed out') !== -1 ||
    message.indexOf('rate limit') !== -1 ||
    message.indexOf('too many requests') !== -1;
}

function isRetryableHttpStatus_(status) {
  return status === 429 || status >= 500;
}

function withGoogleRetry_(label, fn) {
  const delays = [500, 1500, 3500];
  let lastErr = null;
  for (let attempt = 0; attempt <= delays.length; attempt += 1) {
    try {
      return fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientGoogleError_(err) || attempt === delays.length) {
        break;
      }
      Utilities.sleep(delays[attempt]);
    }
  }
  throw new Error(label + ' failed after retry: ' + (lastErr && lastErr.message ? lastErr.message : lastErr));
}

function getScriptProperty_(props, name, fallback) {
  const value = withGoogleRetry_('Read script property ' + name, function () {
    return props.getProperty(name);
  });
  return value || fallback || '';
}

function getDefaultNotificationEmail_() {
  try {
    return normalizeEmail_(Session.getEffectiveUser().getEmail());
  } catch (err) {
    return '';
  }
}

function getConfig_() {
  const props = withGoogleRetry_('Read script properties', function () {
    return PropertiesService.getScriptProperties();
  });
  const preplyRaw = getScriptProperty_(props, 'PREPLY_CALENDAR_ID', '');
  const additionalRaw = getScriptProperty_(props, 'ADDITIONAL_CALENDAR_IDS', '');
  const firebaseTeacherEmail = normalizeEmail_(getScriptProperty_(props, 'FIREBASE_TEACHER_EMAIL', 'jaffer.murtaja@gmail.com'));
  const notificationEmail = normalizeEmail_(
    getScriptProperty_(props, 'NOTIFICATION_EMAIL', '') ||
    getDefaultNotificationEmail_() ||
    firebaseTeacherEmail
  );
  return {
    firebaseApiKey: getScriptProperty_(props, 'FIREBASE_API_KEY', 'AIzaSyCfhVE4hdR5P7YW6JOAnSC5az7s-J8zEsc'),
    firebaseProjectId: getScriptProperty_(props, 'FIREBASE_PROJECT_ID', 'jafferapp'),
    firebaseTeacherEmail: firebaseTeacherEmail,
    primaryCalendarId: getScriptProperty_(props, 'PRIMARY_CALENDAR_ID', 'primary'),
    preplyCalendarId: normalizeCalendarId_(preplyRaw),
    additionalCalendarIds: parseCalendarIds_(additionalRaw),
    defaultTimeZone: getScriptProperty_(props, 'DEFAULT_TIMEZONE', '') || Session.getScriptTimeZone() || 'UTC',
    notificationEmail: notificationEmail,
    siteUrl: getScriptProperty_(props, 'SITE_URL', 'https://jafferbooking.vercel.app/'),
    teacherName: getScriptProperty_(props, 'TEACHER_NAME', 'Jaffer'),
  };
}

const STUDENT_CHANGE_CUTOFF_MS_ = 12 * 60 * 60 * 1000;

function normalizeEmail_(value) {
  return String(value || '').trim().toLowerCase();
}

function isValidEmail_(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail_(value));
}

function sendPlainEmail_(recipient, subject, body) {
  const email = normalizeEmail_(recipient);
  if (!email) return false;
  MailApp.sendEmail(email, subject, body);
  return true;
}

function escapeEmailHtml_(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, function (char) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char];
  });
}

function safeEmailUrl_(value) {
  const url = String(value || '').trim();
  return /^https:\/\//i.test(url) ? url : '';
}

function sendRichEmail_(recipient, subject, textBody, htmlBody, senderName) {
  const email = normalizeEmail_(recipient);
  if (!email) return false;
  MailApp.sendEmail({ to: email, subject: subject, body: textBody, htmlBody: htmlBody, name: senderName || 'Lesson Booking' });
  return true;
}

function getEmailQuotaPayload_() {
  const remaining = MailApp.getRemainingDailyQuota();
  return {
    success: true,
    message: 'Email quota loaded.',
    emailQuotaRemaining: remaining,
    quotaType: 'remaining_daily_recipients',
    resetWindow: 'Google resets quotas about 24 hours after the first send.',
  };
}

function sendBookingNotificationEmail_(recipient, details) {
  const subject = 'New lesson booking: ' + (details.name || 'Student');
  const body = [
    'A new lesson booking was created.',
    '',
    'Student: ' + (details.name || ''),
    'Email: ' + (details.email || ''),
    'Phone: ' + (details.phone || ''),
    'Slot: ' + (details.slotLabel || ''),
    'Duration: ' + (details.durationMinutes || 50) + ' minutes',
    'Lesson type: ' + (details.lessonType || 'Lesson'),
    'Timezone: ' + (details.timeZone || ''),
    'Booking ID: ' + (details.bookingId || ''),
    details.meetingUrl ? 'Google Meet: ' + details.meetingUrl : '',
    '',
    'Notes:',
    details.notes || 'None'
  ].join('\n');
  return sendPlainEmail_(recipient, subject, body);
}

function sendBookingCancellationEmail_(recipient, details) {
  const subject = 'Lesson booking canceled: ' + (details.name || 'Student');
  const body = [
    'A lesson booking was canceled.',
    '',
    'Canceled by: ' + (details.canceledBy || 'Student'),
    'Student: ' + (details.name || ''),
    'Email: ' + (details.email || ''),
    'Phone: ' + (details.phone || ''),
    'Slot: ' + (details.slotLabel || ''),
    'Timezone: ' + (details.timeZone || ''),
    'Booking ID: ' + (details.bookingId || ''),
    '',
    'Notes:',
    details.notes || 'None'
  ].join('\n');
  return sendPlainEmail_(recipient, subject, body);
}

function formatEmailSlot_(slot, timeZone) {
  if (!slot) return '';
  try {
    return Utilities.formatDate(new Date(slot), timeZone || 'UTC', 'EEE, MMM d, yyyy · h:mm a');
  } catch (error) {
    return Utilities.formatDate(new Date(slot), 'UTC', 'EEE, MMM d, yyyy · h:mm a') + ' UTC';
  }
}

function buildGoogleCalendarUrl_(details) {
  const slot = Number(details.slot || 0);
  const durationMinutes = Math.max(1, Number(details.durationMinutes || 50));
  if (!slot) return '';
  const start = Utilities.formatDate(new Date(slot), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const end = Utilities.formatDate(new Date(slot + durationMinutes * 60000), 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  const teacherName = details.teacherName || 'Your teacher';
  const description = ['Your Arabic lesson with ' + teacherName + '.', details.meetingUrl ? 'Join Google Meet: ' + details.meetingUrl : '', details.siteUrl ? 'Open your student account: ' + details.siteUrl : '', details.bookingId ? 'Booking ID: ' + details.bookingId : ''].filter(Boolean).join('\n\n');
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
    '&text=' + encodeURIComponent('Arabic lesson with ' + teacherName) +
    '&dates=' + encodeURIComponent(start + '/' + end) +
    '&details=' + encodeURIComponent(description) +
    (details.meetingUrl ? '&location=' + encodeURIComponent(details.meetingUrl) : '');
}

function sendStudentConfirmationEmailLegacy_(recipient, details) {
  const teacherName = details.teacherName || 'Your teacher';
  const studentName = details.name || 'Student';
  const studentTimeZone = details.studentTimeZone || details.timeZone || 'UTC';
  const studentSlotLabel = details.studentSlotLabel || formatEmailSlot_(details.slot, studentTimeZone);
  const teacherSlotLabel = details.teacherSlotLabel || formatEmailSlot_(details.slot, details.timeZone || 'UTC');
  const calendarUrl = safeEmailUrl_(buildGoogleCalendarUrl_(details));
  const meetingUrl = safeEmailUrl_(details.meetingUrl);
  const siteUrl = safeEmailUrl_(details.siteUrl);
  const subject = 'Your Arabic lesson with ' + teacherName + ' is confirmed';
  const body = ['Hi ' + studentName + ',', '', 'Great news—your Arabic lesson is confirmed!', '', 'Your local date & time: ' + studentSlotLabel, 'Your timezone: ' + studentTimeZone, 'Duration: ' + (details.durationMinutes || 50) + ' minutes', details.timeZone && details.timeZone !== studentTimeZone ? 'Teacher time: ' + teacherSlotLabel + ' (' + details.timeZone + ')' : '', calendarUrl ? 'Add to Google Calendar: ' + calendarUrl : '', meetingUrl ? 'Join lesson: ' + meetingUrl : '', siteUrl ? 'Open your student account: ' + siteUrl : '', '', 'Keep showing up, keep speaking, and enjoy every step of your Arabic journey.', 'See you soon!', teacherName].filter(Boolean).join('\n');
  const button = function (url, label, background) {
    return url ? '<a href="' + escapeEmailHtml_(url) + '" style="display:inline-block;margin:6px 6px 6px 0;padding:14px 20px;border-radius:10px;background:' + background + ';color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-weight:700;">' + label + '</a>' : '';
  };
  const html = '<div style="margin:0;padding:24px;background:#f4f1ea;font-family:Arial,sans-serif;color:#172033;"><div style="max-width:640px;margin:auto;overflow:hidden;border:1px solid #ded8ca;border-radius:20px;background:#ffffff;box-shadow:0 10px 30px rgba(23,32,51,.10);"><div style="padding:34px 28px;background:linear-gradient(145deg,#111827 0%,#0f766e 52%,#15803d 78%,#b91c1c 100%);color:#ffffff;text-align:center;"><div style="font-size:13px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;opacity:.88;">Booking confirmed</div><div style="margin-top:10px;font-size:30px;font-weight:800;line-height:1.2;">Your Arabic lesson is ready</div><div style="width:72px;height:4px;margin:19px auto 0;border-radius:4px;background:#ffffff;"></div></div><div style="padding:30px;"><p style="margin:0 0 15px;font-size:18px;">Hi <strong>' + escapeEmailHtml_(studentName) + '</strong>,</p><p style="margin:0 0 20px;line-height:1.7;color:#475569;">Great news—your lesson with <strong>' + escapeEmailHtml_(teacherName) + '</strong> is confirmed. Every lesson is another step toward speaking Arabic with more confidence.</p><div style="padding:19px;border-radius:14px;background:#f0fdfa;border:1px solid #99f6e4;border-left:5px solid #0f766e;"><div style="font-size:12px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#0f766e;">Your local lesson time</div><div style="margin-top:7px;font-size:21px;font-weight:800;color:#172033;">' + escapeEmailHtml_(studentSlotLabel) + '</div><div style="margin-top:6px;color:#64748b;">' + escapeEmailHtml_(studentTimeZone) + ' · ' + escapeEmailHtml_(String(details.durationMinutes || 50)) + ' minutes</div></div>' + (details.timeZone && details.timeZone !== studentTimeZone ? '<p style="margin:11px 2px 0;color:#64748b;font-size:13px;">Teacher time: ' + escapeEmailHtml_(teacherSlotLabel) + ' (' + escapeEmailHtml_(details.timeZone) + ')</p>' : '') + '<div style="margin-top:22px;">' + button(calendarUrl, 'Add to Google Calendar', '#2563eb') + button(meetingUrl, 'Join Google Meet', '#0f766e') + button(siteUrl, 'Open Student Website', '#c2410c') + '</div><p style="margin:25px 0 0;line-height:1.7;color:#475569;">Keep showing up, keep speaking, and enjoy every step of your Arabic journey. We look forward to seeing you!</p><p style="margin:18px 0 0;color:#475569;">Warmly,<br><strong>' + escapeEmailHtml_(teacherName) + '</strong></p></div><div style="padding:16px 30px;background:#f8fafc;color:#64748b;font-size:12px;text-align:center;">Palestinian Arabic · Real conversations · Learning with confidence</div></div></div>';
  return sendRichEmail_(recipient, subject, body, html, teacherName + ' Arabic Lessons');
}


function sendStudentConfirmationEmail_(recipient, details) {
  const teacherName = details.teacherName || 'Your teacher';
  const studentName = details.name || 'Student';
  const studentTimeZone = details.studentTimeZone || details.timeZone || 'UTC';
  const studentSlotLabel = details.studentSlotLabel || formatEmailSlot_(details.slot, studentTimeZone);
  const teacherSlotLabel = details.teacherSlotLabel || formatEmailSlot_(details.slot, details.timeZone || 'UTC');
  const calendarUrl = safeEmailUrl_(buildGoogleCalendarUrl_(details));
  const meetingUrl = safeEmailUrl_(details.meetingUrl);
  const siteUrl = safeEmailUrl_(details.siteUrl);
  const subject = 'Your Arabic lesson with ' + teacherName + ' is confirmed';
  const body = [
    'Hi ' + studentName + ',', '',
    'Great news - your Arabic lesson is confirmed!', '',
    'Your local date and time: ' + studentSlotLabel,
    'Your timezone: ' + studentTimeZone,
    'Duration: ' + (details.durationMinutes || 50) + ' minutes',
    details.timeZone && details.timeZone !== studentTimeZone ? 'Teacher time: ' + teacherSlotLabel + ' (' + details.timeZone + ')' : '',
    calendarUrl ? 'Google Calendar: ' + calendarUrl : '',
    meetingUrl ? 'Join lesson: ' + meetingUrl : '',
    siteUrl ? 'Student website: ' + siteUrl : '', '',
    'Keep showing up, keep speaking, and enjoy every step of your Arabic journey.',
    'See you soon!', teacherName
  ].filter(Boolean).join('\n');
  const actionButton = function (url, label, background) {
    return url ? '<a href="' + escapeEmailHtml_(url) + '" style="display:inline-block;margin:0 6px 8px 0;padding:13px 18px;border-radius:8px;background-color:' + background + ';color:#ffffff;text-decoration:none;font-family:Arial,sans-serif;font-size:14px;font-weight:bold;">' + label + '</a>' : '';
  };
  const teacherTimeRow = details.timeZone && details.timeZone !== studentTimeZone
    ? '<tr><td style="padding:0 0 18px;color:#64748b;font-family:Arial,sans-serif;font-size:13px;">Teacher time: ' + escapeEmailHtml_(teacherSlotLabel) + ' (' + escapeEmailHtml_(details.timeZone) + ')</td></tr>'
    : '';
  const html = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f1ea" style="width:100%;margin:0;background-color:#f4f1ea;"><tr><td align="center" style="padding:20px 10px;">' +
    '<table role="presentation" width="620" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:620px;background-color:#ffffff;border:1px solid #ded8ca;">' +
    '<tr><td style="height:5px;line-height:5px;font-size:0;background-color:#111827;">&nbsp;</td></tr>' +
    '<tr><td align="center" bgcolor="#0f766e" style="padding:25px 22px;background-color:#0f766e;color:#ffffff;font-family:Arial,sans-serif;">' +
    '<div style="font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;">Booking confirmed</div>' +
    '<div style="padding-top:8px;font-size:27px;font-weight:bold;line-height:1.25;">Your Arabic lesson is ready</div>' +
    '<div style="padding-top:8px;font-size:15px;">Arabic - conversation - confidence</div></td></tr>' +
    '<tr><td style="height:5px;line-height:5px;font-size:0;background-color:#b91c1c;">&nbsp;</td></tr>' +
    '<tr><td style="padding:28px 26px;font-family:Arial,sans-serif;color:#172033;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' +
    '<tr><td style="padding:0 0 14px;font-size:18px;">Hi <strong>' + escapeEmailHtml_(studentName) + '</strong>,</td></tr>' +
    '<tr><td style="padding:0 0 20px;color:#475569;font-size:16px;line-height:1.65;">Great news - your lesson with <strong>' + escapeEmailHtml_(teacherName) + '</strong> is confirmed. Every lesson is another step toward speaking Arabic with more confidence.</td></tr>' +
    '<tr><td bgcolor="#f0fdfa" style="padding:18px;background-color:#f0fdfa;border:1px solid #99f6e4;border-left:5px solid #0f766e;">' +
    '<div style="color:#0f766e;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;">Your local lesson time</div>' +
    '<div style="padding-top:7px;color:#172033;font-size:21px;font-weight:bold;line-height:1.35;">' + escapeEmailHtml_(studentSlotLabel) + '</div>' +
    '<div style="padding-top:6px;color:#64748b;font-size:14px;">' + escapeEmailHtml_(studentTimeZone) + ' | ' + escapeEmailHtml_(String(details.durationMinutes || 50)) + ' minutes</div></td></tr>' +
    '<tr><td style="height:11px;line-height:11px;font-size:0;">&nbsp;</td></tr>' + teacherTimeRow +
    '<tr><td style="padding:0 0 8px;">' + actionButton(calendarUrl, 'Add to Google Calendar', '#2563eb') + actionButton(meetingUrl, 'Join Google Meet', '#0f766e') + actionButton(siteUrl, 'Open Student Website', '#c2410c') + '</td></tr>' +
    '<tr><td style="padding:8px 0 0;color:#475569;font-size:15px;line-height:1.65;">Use <strong>Add to Google Calendar</strong> above if you would like this lesson saved to your calendar.</td></tr>' +
    '<tr><td style="padding:20px 0 0;color:#475569;font-size:15px;line-height:1.65;">Keep showing up, keep speaking, and enjoy every step of your Arabic journey. We look forward to seeing you!</td></tr>' +
    '<tr><td style="padding:17px 0 0;color:#475569;font-size:15px;">Warmly,<br><strong>' + escapeEmailHtml_(teacherName) + '</strong></td></tr>' +
    '</table></td></tr>' +
    '<tr><td align="center" bgcolor="#f8fafc" style="padding:15px 20px;background-color:#f8fafc;color:#64748b;font-family:Arial,sans-serif;font-size:12px;">Palestinian Arabic | Real conversations | Learning with confidence</td></tr>' +
    '</table></td></tr></table>';
  return sendRichEmail_(recipient, subject, body, html, teacherName + ' Arabic Lessons');
}

function sendStudentScheduleUpdateEmail_(recipient, details) {
  const subject = 'Your lesson schedule was updated';
  const body = [
    'Hello ' + (details.name || 'Student') + ',',
    '',
    'Your teacher updated your lesson schedule.',
    '',
    'New date & time: ' + (details.slotLabel || ''),
    'Duration: ' + (details.durationMinutes || 50) + ' minutes',
    'Teacher timezone: ' + (details.timeZone || ''),
    details.meetingUrl ? 'Join lesson: ' + details.meetingUrl : '',
    '',
    'The updated lesson is also visible in your student account.',
    '',
    'Thank you.'
  ].join('\n');
  return sendPlainEmail_(recipient, subject, body);
}

function sendTeacherScheduleUpdateEmail_(recipient, details) {
  return sendPlainEmail_(recipient, 'Lesson schedule updated: ' + (details.name || 'Student'), [
    'A lesson schedule was updated.', '',
    'Updated by: ' + (details.actor || 'Teacher'),
    'Student: ' + (details.name || ''),
    'Email: ' + (details.email || ''),
    'New date & time: ' + (details.slotLabel || ''),
    'Duration: ' + (details.durationMinutes || 50) + ' minutes',
    'Timezone: ' + (details.timeZone || ''),
    'Booking ID: ' + (details.bookingId || ''),
    details.meetingUrl ? 'Google Meet: ' + details.meetingUrl : ''
  ].join('\n'));
}

function sendStudentCancellationEmail_(recipient, details) {
  const actor = details.actor === 'system' ? 'the calendar synchronization system' : 'your teacher';
  return sendPlainEmail_(recipient, 'Your lesson was canceled', [
    'Hello ' + (details.name || 'Student') + ',', '',
    'Your lesson was canceled by ' + actor + '.', '',
    'Date & time: ' + (details.slotLabel || ''),
    'Duration: ' + (details.durationMinutes || 50) + ' minutes',
    'Timezone: ' + (details.timeZone || ''),
    'Booking ID: ' + (details.bookingId || ''), '',
    'The cancellation is also visible in your student account.'
  ].join('\n'));
}

function sendReviewRequestEmail_(recipient, details) {
  const subject = 'Jaffer would appreciate your lesson review';
  const body = [
    'Hello ' + (details.name || 'Student') + ',',
    '',
    'Jaffer has invited you to share feedback about your Arabic lessons.',
    '',
    'Please open the student website, sign in, and complete the teacher review form:',
    details.siteUrl || '',
    '',
    'Your honest feedback helps future students understand the learning experience.',
    '',
    'Thank you.'
  ].join('\n');
  return sendPlainEmail_(recipient, subject, body);
}

function sendNewStudentSignupEmail_(recipient, details) {
  const teacherName = details.teacherName || 'Jaffer';
  const subject = 'New student account: ' + (details.name || 'Student');
  const dashboardUrl = safeEmailUrl_(details.dashboardUrl);
  const body = [
    'Hello ' + teacherName + ',', '',
    'A new student created an account on your lesson website.', '',
    'Student: ' + (details.name || 'Student'),
    'Email: ' + (details.email || ''),
    details.phone ? 'Phone: ' + details.phone : '', '',
    dashboardUrl ? 'Open teacher dashboard: ' + dashboardUrl : ''
  ].filter(Boolean).join('\n');
  const html = '<div style="margin:0;padding:24px;background:#f4f1ea;font-family:Arial,sans-serif;color:#172033;"><div style="max-width:620px;margin:auto;overflow:hidden;border:1px solid #ded8ca;border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.08);"><div style="padding:25px 28px;background:#0f766e;color:#fff;"><div style="font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;opacity:.85;">New student</div><h1 style="margin:8px 0 0;font-size:26px;">A student joined your website</h1></div><div style="padding:28px;"><p style="margin:0 0 18px;line-height:1.6;">Hello <strong>' + escapeEmailHtml_(teacherName) + '</strong>, a new student has successfully created an account.</p><div style="padding:17px;border-radius:12px;background:#f8fafc;border-left:4px solid #0f766e;"><strong style="font-size:18px;">' + escapeEmailHtml_(details.name || 'Student') + '</strong><div style="margin-top:7px;color:#475569;">' + escapeEmailHtml_(details.email || '') + '</div>' + (details.phone ? '<div style="margin-top:5px;color:#475569;">' + escapeEmailHtml_(details.phone) + '</div>' : '') + '</div>' + (dashboardUrl ? '<a href="' + escapeEmailHtml_(dashboardUrl) + '" style="display:inline-block;margin-top:22px;padding:13px 20px;border-radius:10px;background:#0f766e;color:#fff;text-decoration:none;font-weight:700;">Open Teacher Dashboard</a>' : '') + '</div></div></div>';
  return sendRichEmail_(recipient, subject, body, html, teacherName + ' Arabic Lessons');
}

function sendStudentBookingInvitationEmail_(recipient, details) {
  const teacherName = details.teacherName || 'Jaffer';
  const studentName = details.name || 'Student';
  const siteUrl = safeEmailUrl_(details.siteUrl);
  const subject = 'Ready for your next Arabic lesson, ' + studentName + '?';
  const body = [
    'Hi ' + studentName + ',', '',
    'I hope you are doing well. It has been a little while since your last booking, and I would love to continue building on your Arabic progress.',
    'When you are ready, choose a lesson time that works for you using the link below.', '',
    siteUrl, '', 'Hope to see you soon!', teacherName
  ].join('\n');
  const html = '<div style="margin:0;padding:24px;background:#f4f1ea;font-family:Arial,sans-serif;color:#172033;"><div style="max-width:620px;margin:auto;overflow:hidden;border:1px solid #ded8ca;border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.08);"><div style="padding:28px;background:linear-gradient(135deg,#0f766e,#115e59);color:#fff;"><div style="font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;opacity:.85;">Your Arabic journey</div><h1 style="margin:8px 0 0;font-size:27px;line-height:1.25;">Let\'s keep your progress moving</h1></div><div style="padding:30px;"><p style="margin:0 0 15px;font-size:17px;">Hi <strong>' + escapeEmailHtml_(studentName) + '</strong>,</p><p style="margin:0 0 15px;line-height:1.7;color:#475569;">I hope you\'re doing well. It\'s been a little while since your last booking, and I\'d love to continue building on your Arabic progress.</p><p style="margin:0 0 22px;line-height:1.7;color:#475569;">When you\'re ready, choose a time that works for you below. Hope to see you soon!</p>' + (siteUrl ? '<a href="' + escapeEmailHtml_(siteUrl) + '" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#0f766e;color:#fff;text-decoration:none;font-weight:700;">Schedule Your Next Lesson</a>' : '') + '<p style="margin:26px 0 0;line-height:1.6;color:#475569;">Warmly,<br><strong>' + escapeEmailHtml_(teacherName) + '</strong></p></div><div style="padding:15px 30px;background:#f8fafc;color:#64748b;font-size:12px;">You received this personal invitation from your Arabic teacher.</div></div></div>';
  return sendRichEmail_(recipient, subject, body, html, teacherName + ' Arabic Lessons');
}

function sendStudentWelcomeEmail_(recipient, details) {
  const teacherName = details.teacherName || 'Teacher';
  const studentName = details.name || 'Student';
  const siteUrl = safeEmailUrl_(details.siteUrl);
  const subject = 'Welcome to your Arabic learning journey, ' + studentName + '!';
  const body = ['Hi ' + studentName + ',', '', 'Ahlan wa sahlan! I am very happy to welcome you.', 'Learning Palestinian Arabic is more than learning words. It is a way to connect with people, stories, culture, and everyday life.', 'Whenever you are ready, visit the website and choose a lesson time that works for you.', '', siteUrl, '', 'I look forward to meeting you!', teacherName].join('\n');
  const html = '<div style="margin:0;padding:24px;background:#f4f1ea;font-family:Arial,sans-serif;color:#172033;"><div style="max-width:620px;margin:auto;overflow:hidden;border:1px solid #ded8ca;border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.08);"><div style="padding:34px 28px;background:linear-gradient(145deg,#111827 0%,#0f766e 48%,#15803d 75%,#b91c1c 100%);color:#fff;text-align:center;"><div style="font-size:30px;font-weight:800;direction:rtl;">أهلاً وسهلاً</div><div style="margin-top:7px;font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;">Welcome to Palestinian Arabic</div><div style="width:72px;height:4px;margin:18px auto 0;border-radius:4px;background:#fff;"></div></div><div style="padding:30px;"><p style="margin:0 0 15px;font-size:17px;">Hi <strong>' + escapeEmailHtml_(studentName) + '</strong>,</p><p style="margin:0 0 15px;line-height:1.7;color:#475569;"><strong>Ahlan wa sahlan!</strong> I\'m very happy to welcome you. Learning Palestinian Arabic is more than learning words—it\'s a way to connect with people, stories, culture, and everyday life.</p><p style="margin:0 0 22px;line-height:1.7;color:#475569;">Whenever you\'re ready, visit the website and choose a lesson time that works for you. We\'ll take it step by step and build your confidence together.</p>' + (siteUrl ? '<a href="' + escapeEmailHtml_(siteUrl) + '" style="display:inline-block;padding:14px 22px;border-radius:10px;background:#0f766e;color:#fff;text-decoration:none;font-weight:700;">Explore Lessons & Schedule</a>' : '') + '<p style="margin:26px 0 0;line-height:1.6;color:#475569;">I look forward to meeting you!<br><strong>' + escapeEmailHtml_(teacherName) + '</strong></p></div><div style="padding:15px 30px;background:#f8fafc;color:#64748b;font-size:12px;text-align:center;">Palestinian Arabic • Real conversations • Learning with confidence</div></div></div>';
  return sendRichEmail_(recipient, subject, body, html, teacherName + ' Arabic Lessons');
}

function sendLessonReminderEmail_(recipient, details) {
  const teacherName = details.teacherName || 'Jaffer';
  const subject = 'Your Arabic lesson with ' + teacherName + ' starts soon';
  const meetingUrl = safeEmailUrl_(details.meetingUrl);
  const siteUrl = safeEmailUrl_(details.siteUrl);
  const body = [
    'Hello ' + (details.name || 'Student') + ',', '',
    'Your Arabic lesson with ' + teacherName + ' starts in about 15 minutes.',
    'You are making great progress. Get comfortable, bring your questions, and let us make this lesson count!', '',
    'Date & time: ' + (details.slotLabel || ''), 'Timezone: ' + (details.timeZone || ''),
    meetingUrl ? 'Join lesson: ' + meetingUrl : '', siteUrl ? 'Open your student account: ' + siteUrl : '', '',
    'See you in class!', teacherName
  ].filter(Boolean).join('\n');
  const button = function (url, label, background) {
    return url ? '<a href="' + escapeEmailHtml_(url) + '" style="display:inline-block;margin:6px 6px 6px 0;padding:13px 20px;border-radius:10px;background:' + background + ';color:#ffffff;text-decoration:none;font-weight:700;">' + label + '</a>' : '';
  };
  const html = '<div style="margin:0;padding:24px;background:#f4f1ea;font-family:Arial,sans-serif;color:#172033;">' +
    '<div style="max-width:620px;margin:auto;overflow:hidden;border:1px solid #ded8ca;border-radius:18px;background:#ffffff;box-shadow:0 8px 28px rgba(23,32,51,.08);">' +
    '<div style="padding:26px;background:linear-gradient(135deg,#0f766e,#115e59);color:#ffffff;"><div style="font-size:13px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;opacity:.85;">Lesson reminder</div><h1 style="margin:8px 0 0;font-size:27px;line-height:1.2;">Your Arabic lesson starts soon</h1></div>' +
    '<div style="padding:28px;"><p style="margin:0 0 14px;font-size:17px;">Hello <strong>' + escapeEmailHtml_(details.name || 'Student') + '</strong>,</p>' +
    '<p style="margin:0 0 18px;line-height:1.65;color:#475569;">Your lesson with <strong>' + escapeEmailHtml_(teacherName) + '</strong> starts in about 15 minutes. You are making great progress—bring your questions and let\'s make today\'s lesson count!</p>' +
    '<div style="margin:18px 0;padding:16px;border-radius:12px;background:#f8fafc;border-left:4px solid #0f766e;"><strong style="display:block;font-size:17px;">' + escapeEmailHtml_(details.slotLabel || '') + '</strong><span style="display:block;margin-top:5px;color:#64748b;">Timezone: ' + escapeEmailHtml_(details.timeZone || '') + '</span></div>' +
    '<div style="margin-top:20px;">' + button(meetingUrl, 'Join Google Meet', '#0f766e') + button(siteUrl, 'Open Student Website', '#c2410c') + '</div>' +
    '<p style="margin:24px 0 0;color:#475569;line-height:1.6;">Take a breath, get comfortable, and be ready a few minutes early. See you in class!</p></div>' +
    '<div style="padding:16px 28px;background:#f8fafc;color:#64748b;font-size:12px;">This reminder was sent automatically for your scheduled lesson.</div></div></div>';
  return sendRichEmail_(recipient, subject, body, html, teacherName + ' Arabic Lessons');
}

function sendTeacherLessonReminderEmail_(recipient, details) {
  return sendPlainEmail_(recipient, 'Reminder: lesson with ' + (details.name || 'Student') + ' starts soon', [
    'Your lesson starts in about 15 minutes.', '',
    'Student: ' + (details.name || ''),
    'Student email: ' + (details.email || ''),
    'Date & time: ' + (details.slotLabel || ''),
    'Timezone: ' + (details.timeZone || ''),
    'Booking ID: ' + (details.bookingId || ''),
    details.meetingUrl ? 'Join lesson: ' + details.meetingUrl : '', '',
    'Open the teacher dashboard for the current lesson details.'
  ].join('\n'));
}

function normalizeCalendarId_(value) {
  const raw = (value || '').trim();
  if (!raw) return '';
  if (raw.indexOf('calendar.google.com') === -1) return raw;
  const srcMatch = raw.match(/[?&]src=([^&]+)/i);
  return srcMatch && srcMatch[1] ? decodeURIComponent(srcMatch[1]) : raw;
}

function parseEventDetails_(event, config) {
  const description = event.getDescription() || '';
  function pick(label) {
    const match = description.match(new RegExp('^' + label + ':\\s*(.*)$', 'mi'));
    return match && match[1] ? match[1].trim() : '';
  }
  return {
    bookingId: pick('Booking ID'),
    name: pick('Student') || event.getTitle().replace(/^Lesson with\s+/i, ''),
    email: pick('Email'),
    phone: pick('Phone'),
    timeZone: pick('Timezone') || config.defaultTimeZone,
    slotLabel: Utilities.formatDate(event.getStartTime(), pick('Timezone') || config.defaultTimeZone, 'yyyy-MM-dd HH:mm'),
  };
}

function getReminderKey_(event, details) {
  return String(details.bookingId || event.getId());
}

function getReminderHistory_(props) {
  try {
    const parsed = JSON.parse(props.getProperty('LESSON_REMINDER_HISTORY') || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    return {};
  }
}

function saveReminderHistory_(props, history) {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recent = Object.keys(history || {})
    .map(function (key) { return [key, Number(history[key] || 0)]; })
    .filter(function (entry) { return entry[1] >= cutoff; })
    .sort(function (a, b) { return b[1] - a[1]; })
    .slice(0, 250);
  const compact = {};
  recent.forEach(function (entry) { compact[entry[0]] = entry[1]; });
  props.setProperty('LESSON_REMINDER_HISTORY', JSON.stringify(compact));
}

function cleanupLegacyScriptProperties() {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  let removedReminderKeys = 0;
  Object.keys(all).forEach(function (key) {
    if (key.indexOf('lesson_reminder_15_') === 0) {
      props.deleteProperty(key);
      removedReminderKeys += 1;
    }
  });
  // Firebase ID tokens are used for authentication. A teacher password must
  // never be stored in Apps Script properties.
  props.deleteProperty('FIREBASE_TEACHER_PASSWORD');
  saveReminderHistory_(props, getReminderHistory_(props));
  return {
    success: true,
    removedReminderKeys: removedReminderKeys,
    message: 'Legacy reminder properties and the obsolete stored teacher password were removed.'
  };
}

function sendUpcomingLessonReminders() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'sendUpcomingLessonReminders') {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  return {
    success: true,
    message: 'Legacy email reminder trigger removed. Google Calendar sends the built-in 15-minute reminder.',
    sentCount: 0,
    skippedCount: 0,
    failedCount: 0,
    checkedCount: 0,
  };
}

function installLessonReminderTrigger() {
  const calendarResult = installCalendarSyncTrigger();
  return {
    success: calendarResult.success,
    manualSetupRequired: false,
    triggerInstalled: calendarResult.triggerInstalled,
    message: 'Google Calendar handles lesson reminders. ' + calendarResult.message,
  };
}

function reconcileStudentBalancesFromFirestore() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'reconcileStudentBalancesFromFirestore') {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  return {
    success: true,
    skipped: true,
    message: 'Legacy balance reconciliation trigger removed. Balances are managed by authenticated booking transactions.'
  };
}

function getLessonReminderTriggerStatus_() {
  return {
    success: true,
    message: 'Reminder trigger status must be checked from the Apps Script Triggers page.',
    triggerInstalled: null,
    triggerCount: null,
  };
}

function verifyFirebaseCaller_(config, authToken) {
  const token = String(authToken || '').trim();
  if (!token) {
    throw new Error('Authentication required.');
  }
  const response = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(config.firebaseApiKey),
    {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      payload: JSON.stringify({ idToken: token }),
    }
  );
  const data = JSON.parse(response.getContentText() || '{}');
  const account = data.users && data.users[0];
  if (response.getResponseCode() >= 300 || !account || !account.localId) {
    throw new Error('Invalid or expired authentication.');
  }
  return {
    token: token,
    uid: String(account.localId),
    email: normalizeEmail_(account.email || ''),
  };
}

function getCallerRole_(config, caller) {
  try {
    const userDoc = firestoreFetch_(config, caller.token, '/users/' + encodeURIComponent(caller.uid), { method: 'get' });
    return fsString_(userDoc, 'role') || 'student';
  } catch (err) {
    return 'student';
  }
}

function getCallerRoleCheck_(config, caller) {
  try {
    const userDoc = firestoreFetch_(config, caller.token, '/users/' + encodeURIComponent(caller.uid), { method: 'get' });
    return { role: fsString_(userDoc, 'role') || 'student', error: '' };
  } catch (err) {
    return { role: 'student', error: err && err.message ? err.message : String(err) };
  }
}

function requireTeacherCaller_(config, authToken) {
  const caller = verifyFirebaseCaller_(config, authToken);
  const roleCheck = getCallerRoleCheck_(config, caller);
  const hasTeacherRole = roleCheck.role === 'teacher';
  const matchesConfiguredTeacher = !!config.firebaseTeacherEmail &&
    caller.email === config.firebaseTeacherEmail;
  if (!hasTeacherRole && !matchesConfiguredTeacher) {
    throw new Error(
      'Teacher access required. Signed in as "' + caller.email +
      '", configured teacher is "' + (config.firebaseTeacherEmail || 'not configured') +
      '", Firestore role is "' + roleCheck.role + '"' +
      (roleCheck.error ? ', role lookup failed: ' + roleCheck.error : '') + '.'
    );
  }
  return caller;
}

function requireBookingCaller_(config, authToken, bookingId, slot) {
  if (!bookingId) {
    throw new Error('Missing booking ID.');
  }
  const caller = verifyFirebaseCaller_(config, authToken);
  const bookingDoc = firestoreFetch_(
    config,
    caller.token,
    '/bookings/' + encodeURIComponent(bookingId),
    { method: 'get' }
  );
  const bookingSlot = fsNumber_(bookingDoc, 'slot');
  if (slot && bookingSlot && Number(slot) !== bookingSlot) {
    throw new Error('Booking slot does not match.');
  }
  const callerRole = getCallerRole_(config, caller);
  const studentUid = fsString_(bookingDoc, 'studentUid');
  if (callerRole !== 'teacher' && studentUid !== caller.uid) {
    throw new Error('Booking access denied.');
  }
  return { caller: caller, role: callerRole, booking: bookingDoc };
}

function enforceCallerRateLimit_(caller, action, maxRequests, windowSeconds) {
  const cache = CacheService.getScriptCache();
  const key = ['rate', action, caller.uid].join(':');
  const current = Number(cache.get(key) || 0);
  if (current >= maxRequests) {
    throw new Error('Too many requests. Please wait and try again.');
  }
  cache.put(key, String(current + 1), windowSeconds);
}

function firestoreBaseUrl_(projectId) {
  return 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) + '/databases/(default)/documents';
}

function firestoreFetch_(config, token, path, options) {
  const res = withGoogleRetry_('Firestore request ' + path, function () {
    const response = UrlFetchApp.fetch(firestoreBaseUrl_(config.firebaseProjectId) + path, Object.assign({
      muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token },
    }, options || {}));
    if (isRetryableHttpStatus_(response.getResponseCode())) {
      throw new Error('Firestore request returned HTTP ' + response.getResponseCode() + ': ' + response.getContentText());
    }
    return response;
  });
  const text = res.getContentText();
  const data = text ? JSON.parse(text) : {};
  if (res.getResponseCode() >= 300) {
    throw new Error(data.error && data.error.message ? data.error.message : 'Firestore request failed.');
  }
  return data;
}

function fsField_(doc, name) {
  return doc && doc.fields ? doc.fields[name] : null;
}

function fsString_(doc, name) {
  const value = fsField_(doc, name);
  return value ? String(value.stringValue || '') : '';
}

function fsNumber_(doc, name) {
  const value = fsField_(doc, name);
  if (!value) return 0;
  if (value.integerValue !== undefined) return Number(value.integerValue || 0);
  if (value.doubleValue !== undefined) return Number(value.doubleValue || 0);
  return 0;
}

function fsBool_(doc, name) {
  const value = fsField_(doc, name);
  return !!(value && value.booleanValue === true);
}

function fsStringArray_(doc, name) {
  const value = fsField_(doc, name);
  const values = value && value.arrayValue && value.arrayValue.values;
  return (values || []).map(function (item) { return String(item.stringValue || ''); }).filter(String);
}

function firestoreIamRequest_(config, path, options) {
  const response = UrlFetchApp.fetch(firestoreBaseUrl_(config.firebaseProjectId) + path, Object.assign({
    muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
  }, options || {}));
  const text = response.getContentText();
  const data = text ? JSON.parse(text) : {};
  if (response.getResponseCode() >= 300) {
    const status = response.getResponseCode();
    const apiMessage = data.error && (data.error.message || data.error.status)
      ? String(data.error.message || data.error.status)
      : String(text || '').slice(0, 500);
    if (status === 403) {
      const identity = getOAuthIdentityDiagnostic_();
      const executingAccount = identity.email || getDefaultNotificationEmail_() || '(current Apps Script account)';
      throw new Error(
        'Firestore access denied for ' + executingAccount + ' on project ' + config.firebaseProjectId +
        '. Grant this account the Cloud Datastore User IAM role and re-authorize the script datastore scope.' +
        ' OAuth datastore scope: ' + (identity.hasDatastoreScope ? 'present' : 'MISSING') + '.' +
        ' OAuth cloud-platform scope: ' + (identity.hasCloudPlatformScope ? 'present' : 'MISSING') + '.' +
        (apiMessage ? ' Google response: ' + apiMessage : '')
      );
    }
    throw new Error(apiMessage || 'Firestore IAM request failed (' + status + ').');
  }
  return data;
}

function getOAuthIdentityDiagnostic_() {
  try {
    const token = ScriptApp.getOAuthToken();
    const response = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?access_token=' + encodeURIComponent(token), {
      muteHttpExceptions: true,
    });
    const data = JSON.parse(response.getContentText() || '{}');
    const scopes = String(data.scope || '').split(/\s+/).filter(String);
    return {
      email: normalizeEmail_(data.email || ''),
      hasDatastoreScope: scopes.indexOf('https://www.googleapis.com/auth/datastore') !== -1,
      hasCloudPlatformScope: scopes.indexOf('https://www.googleapis.com/auth/cloud-platform') !== -1,
    };
  } catch (err) {
    return { email: '', hasDatastoreScope: false, hasCloudPlatformScope: false };
  }
}

function diagnoseBackendAuthorization() {
  const config = getConfig_();
  const identity = getOAuthIdentityDiagnostic_();
  const result = {
    firebaseProjectId: config.firebaseProjectId,
    oauthEmail: identity.email || '(email unavailable)',
    datastoreScope: identity.hasDatastoreScope ? 'present' : 'MISSING',
    cloudPlatformScope: identity.hasCloudPlatformScope ? 'present' : 'MISSING',
  };
  console.log(JSON.stringify(result));
  return result;
}

function diagnoseFirestoreAccess() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  const config = getConfig_();
  const token = ScriptApp.getOAuthToken();
  const headers = { Authorization: 'Bearer ' + token };
  const databaseName = 'projects/' + config.firebaseProjectId + '/databases/(default)';

  const databaseResponse = UrlFetchApp.fetch('https://firestore.googleapis.com/v1/' + databaseName, {
    method: 'get',
    headers: headers,
    muteHttpExceptions: true,
  });

  const iamResponse = UrlFetchApp.fetch(
    'https://cloudresourcemanager.googleapis.com/v1/projects/' + encodeURIComponent(config.firebaseProjectId) + ':testIamPermissions',
    {
      method: 'post',
      contentType: 'application/json',
      headers: headers,
      payload: JSON.stringify({ permissions: [
        'datastore.databases.get',
        'datastore.entities.get',
        'datastore.entities.list',
        'datastore.entities.create',
        'datastore.entities.update',
        'datastore.entities.delete',
      ] }),
      muteHttpExceptions: true,
    }
  );

  const queryResponse = UrlFetchApp.fetch(firestoreBaseUrl_(config.firebaseProjectId) + ':runQuery', {
    method: 'post',
    contentType: 'application/json',
    headers: headers,
    payload: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'bookings' }],
      limit: 1,
    } }),
    muteHttpExceptions: true,
  });

  function responseSummary_(response) {
    const body = response.getContentText() || '';
    return {
      status: response.getResponseCode(),
      body: response.getResponseCode() >= 300 ? body.slice(0, 1000) : 'OK',
    };
  }

  const result = {
    projectId: config.firebaseProjectId,
    oauth: getOAuthIdentityDiagnostic_(),
    databaseGet: responseSummary_(databaseResponse),
    projectIamPermissions: responseSummary_(iamResponse),
    firestoreRunQuery: responseSummary_(queryResponse),
  };
  console.log(JSON.stringify(result));
  return result;
}

function fsValue_(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(fsValue_) } };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (typeof value === 'object') {
    const fields = {};
    Object.keys(value).forEach(function (key) { fields[key] = fsValue_(value[key]); });
    return { mapValue: { fields: fields } };
  }
  return { stringValue: String(value) };
}

function firestoreIamPatch_(config, collection, docId, values) {
  const fields = {};
  const masks = [];
  Object.keys(values).forEach(function (key) {
    fields[key] = fsValue_(values[key]);
    masks.push('updateMask.fieldPaths=' + encodeURIComponent(key));
  });
  return firestoreIamRequest_(config, '/' + encodeURIComponent(collection) + '/' + encodeURIComponent(docId) + '?' + masks.join('&'), {
    method: 'patch',
    contentType: 'application/json',
    payload: JSON.stringify({ fields: fields }),
  });
}

function firestoreIamDelete_(config, collection, docId) {
  try {
    return firestoreIamRequest_(config, '/' + encodeURIComponent(collection) + '/' + encodeURIComponent(docId), { method: 'delete' });
  } catch (err) {
    if (String(err.message || err).toLowerCase().indexOf('not found') !== -1) return {};
    throw err;
  }
}

function firestoreIamCreateClaim_(config, claimId, values) {
  const fields = {};
  Object.keys(values).forEach(function (key) { fields[key] = fsValue_(values[key]); });
  return firestoreIamRequest_(config, '/bookingSlotClaims/' + encodeURIComponent(claimId) + '?currentDocument.exists=false', {
    method: 'patch',
    contentType: 'application/json',
    payload: JSON.stringify({ fields: fields }),
  });
}

function listFirestoreBookingsIam_(config) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const horizon = Date.now() + 60 * 24 * 60 * 60 * 1000;
  const ranged = firestoreIamRequest_(config, ':runQuery', {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'bookings' }],
      where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'slot' }, op: 'GREATER_THAN_OR_EQUAL', value: fsValue_(cutoff) } },
        { fieldFilter: { field: { fieldPath: 'slot' }, op: 'LESS_THAN_OR_EQUAL', value: fsValue_(horizon) } }
      ] } },
      orderBy: [{ field: { fieldPath: 'slot' }, direction: 'ASCENDING' }],
      limit: 500
    } })
  });
  const pending = firestoreIamRequest_(config, ':runQuery', {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'bookings' }],
      where: { fieldFilter: { field: { fieldPath: 'calendarSynced' }, op: 'EQUAL', value: fsValue_(false) } },
      limit: 100
    } })
  });
  const byId = {};
  [ranged, pending].forEach(function (rows) {
    (rows || []).forEach(function (row) {
      if (row.document) byId[bookingDocId_(row.document)] = row.document;
    });
  });
  return Object.keys(byId).map(function (id) { return byId[id]; });
}

const NOTIFICATION_MAX_ATTEMPTS_ = 8;

function listNotificationJobsIam_(config, onlyBookingId) {
  const filter = onlyBookingId
    ? { fieldFilter: { field: { fieldPath: 'bookingId' }, op: 'EQUAL', value: fsValue_(onlyBookingId) } }
    : { fieldFilter: {
        field: { fieldPath: 'state' }, op: 'IN',
        value: { arrayValue: { values: [fsValue_('pending'), fsValue_('failed'), fsValue_('sending')] } }
      } };
  const result = firestoreIamRequest_(config, ':runQuery', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({ structuredQuery: {
      from: [{ collectionId: 'notificationJobs' }],
      where: filter,
      limit: 250
    } })
  });
  return (result || []).map(function (row) { return row.document; }).filter(Boolean);
}

function firestoreIamGetOptional_(config, collection, docId) {
  try {
    return firestoreIamRequest_(config, '/' + encodeURIComponent(collection) + '/' + encodeURIComponent(docId), { method: 'get' });
  } catch (err) {
    if (/not found/i.test(String(err && err.message || err))) return null;
    throw err;
  }
}

function validLessonPrice_(value) {
  const price = Number(value || 0);
  return isFinite(price) && price > 0 && price <= 10000 ? Math.round(price * 100) / 100 : 0;
}

function ensureBookingAccountingSnapshot_(config, bookingId, booking) {
  if (fsBool_(booking, 'accountingSnapshotReady')) return null;
  const existing = firestoreIamGetOptional_(config, 'bookingAccounting', bookingId);
  if (existing) {
    firestoreIamPatch_(config, 'bookings', bookingId, { accountingSnapshotReady: true });
    return existing;
  }
  const studentUid = fsString_(booking, 'studentUid');
  const studentAccounting = studentUid ? firestoreIamGetOptional_(config, 'studentAccounting', studentUid) : null;
  const teacherPricing = firestoreIamGetOptional_(config, 'teacherAccountingSettings', 'primary');
  const legacyCustom = validLessonPrice_(fsNumber_(booking, 'lessonPrice'));
  const customPrice = validLessonPrice_(fsNumber_(studentAccounting, 'customLessonPrice')) || legacyCustom;
  const defaultPrice = validLessonPrice_(fsNumber_(teacherPricing, 'defaultLessonPrice'));
  const effectivePrice = customPrice || defaultPrice;
  if (!effectivePrice && !fsBool_(booking, 'isFreeTrial')) return null;
  const snapshot = {
    bookingId: bookingId,
    studentUid: studentUid,
    effectivePrice: fsBool_(booking, 'isFreeTrial') ? 0 : effectivePrice,
    currency: 'USD',
    pricingSource: fsBool_(booking, 'isFreeTrial') ? 'free-trial' : (customPrice ? 'custom' : 'default'),
    defaultPriceAtBooking: defaultPrice || 0,
    customPriceAtBooking: customPrice || 0,
    capturedAt: Date.now(),
    legacyPriceSource: legacyCustom > 0
  };
  firestoreIamPatch_(config, 'bookingAccounting', bookingId, snapshot);
  firestoreIamPatch_(config, 'bookings', bookingId, { accountingSnapshotReady: true });
  return firestoreIamGetOptional_(config, 'bookingAccounting', bookingId);
}

function notificationRetryAt_(attempts) {
  return Date.now() + Math.min(1440, Math.pow(2, Math.min(10, Math.max(0, Number(attempts || 0))))) * 60000;
}

function notificationSummaryPrefix_(recipientType, jobId) {
  const reminder = String(jobId || '').indexOf('_reminder_') !== -1;
  if (reminder) return recipientType === 'teacher' ? 'teacherReminderNotification' : 'studentReminderNotification';
  return recipientType === 'teacher' ? 'teacherNotification' : 'studentNotification';
}

function patchNotificationState_(config, jobId, bookingId, recipientType, values) {
  firestoreIamPatch_(config, 'notificationJobs', jobId, values);
  const prefix = notificationSummaryPrefix_(recipientType, jobId);
  const summary = {};
  Object.keys(values).forEach(function (key) {
    const suffixes = { state: 'Status', attempts: 'Attempts', lastAttemptAt: 'LastAttemptAt', nextRetryAt: 'NextRetryAt', lastError: 'LastError', sentAt: 'SentAt' };
    if (suffixes[key]) summary[prefix + suffixes[key]] = values[key];
  });
  if (Object.keys(summary).length) firestoreIamPatch_(config, 'bookings', bookingId, summary);
}

function notificationDetails_(config, bookingId, booking, job) {
  const slot = fsNumber_(booking, 'slot');
  const timeZone = fsString_(booking, 'timezone') || config.defaultTimeZone;
  const studentTimeZone = fsString_(booking, 'studentTimeZone') || timeZone;
  return {
    bookingId: bookingId,
    name: fsString_(booking, 'name') || 'Student',
    email: fsString_(booking, 'email'),
    phone: fsString_(booking, 'phone'),
    notes: fsString_(booking, 'notes'),
    slotLabel: slot ? Utilities.formatDate(new Date(slot), timeZone, 'yyyy-MM-dd HH:mm') : '',
    slot: slot,
    studentTimeZone: studentTimeZone,
    studentSlotLabel: formatEmailSlot_(slot, studentTimeZone),
    teacherSlotLabel: formatEmailSlot_(slot, timeZone),
    durationMinutes: Math.max(1, fsNumber_(booking, 'durationMinutes') || 50),
    timeZone: timeZone,
    meetingUrl: fsString_(booking, 'meetingUrl'),
    siteUrl: config.siteUrl,
    teacherName: config.teacherName,
    lessonType: fsBool_(booking, 'isFreeTrial') ? 'Free trial' : 'Paid lesson',
    actor: fsString_(job, 'actor') || 'system',
    canceledBy: fsString_(job, 'actor') || 'system'
  };
}

function deliverNotificationJob_(config, job, booking) {
  const jobId = bookingDocId_(job);
  const bookingId = fsString_(job, 'bookingId');
  const recipientType = fsString_(job, 'recipientType');
  const recipient = normalizeEmail_(fsString_(job, 'recipientEmail'));
  const type = fsString_(job, 'notificationType');
  const state = fsString_(job, 'state');
  const attempts = fsNumber_(job, 'attempts');
  const now = Date.now();
  if (state === 'sent' || state === 'skipped') return { state: state, attempted: false };
  if (state === 'sending') {
    if (now - fsNumber_(job, 'lastAttemptAt') > 30 * 60 * 1000) {
      patchNotificationState_(config, jobId, bookingId, recipientType, { state: 'failed', nextRetryAt: 0, lastError: 'Delivery outcome is unknown; manual review is required to avoid a duplicate email.' });
    }
    return { state: 'sending', attempted: false };
  }
  if (attempts >= NOTIFICATION_MAX_ATTEMPTS_ || (fsNumber_(job, 'nextRetryAt') && fsNumber_(job, 'nextRetryAt') > now)) return { state: state, attempted: false };
  if (!isValidEmail_(recipient)) {
    patchNotificationState_(config, jobId, bookingId, recipientType, { state: 'skipped', nextRetryAt: 0, lastError: 'Missing or invalid ' + recipientType + ' email.' });
    return { state: 'skipped', attempted: false };
  }
  if (type === 'reschedule' && fsNumber_(booking, 'rescheduledAt') > fsNumber_(job, 'operationVersion')) {
    patchNotificationState_(config, jobId, bookingId, recipientType, { state: 'skipped', nextRetryAt: 0, lastError: 'Superseded by a newer reschedule.' });
    return { state: 'skipped', attempted: false };
  }
  if (type === 'reminder') {
    const bookingStatus = fsString_(booking, 'status') || 'booked';
    if (bookingStatus === 'canceled' || bookingStatus === 'completed' || fsNumber_(booking, 'slot') !== fsNumber_(job, 'operationVersion') || now >= fsNumber_(booking, 'slot')) {
      patchNotificationState_(config, jobId, bookingId, recipientType, { state: 'skipped', nextRetryAt: 0, lastError: 'Lesson was canceled, completed, or rescheduled.' });
      return { state: 'skipped', attempted: false };
    }
    if (recipientType === 'teacher') {
      patchNotificationState_(config, jobId, bookingId, recipientType, { state: 'skipped', nextRetryAt: 0, lastError: 'Teacher reminder is handled by Google Calendar.' });
      return { state: 'skipped', attempted: false };
    }
  }
  if (type === 'created' && !fsString_(booking, 'meetingUrl')) return { state: state, attempted: false, waitingForMeet: true };
  const nextAttempts = attempts + 1;
  patchNotificationState_(config, jobId, bookingId, recipientType, { state: 'sending', attempts: nextAttempts, lastAttemptAt: now, nextRetryAt: 0, lastError: '' });
  try {
    const details = notificationDetails_(config, bookingId, booking, job);
    let sent = false;
    if (type === 'created' && recipientType === 'teacher') sent = sendBookingNotificationEmail_(recipient, details);
    else if (type === 'created') sent = sendStudentConfirmationEmail_(recipient, details);
    else if (type === 'reschedule' && recipientType === 'teacher') sent = sendTeacherScheduleUpdateEmail_(recipient, details);
    else if (type === 'reschedule') sent = sendStudentScheduleUpdateEmail_(recipient, details);
    else if (type === 'cancellation' && recipientType === 'teacher') sent = sendBookingCancellationEmail_(recipient, details);
    else if (type === 'cancellation') sent = sendStudentCancellationEmail_(recipient, details);
    else if (type === 'reminder' && recipientType === 'teacher') sent = sendTeacherLessonReminderEmail_(recipient, details);
    else if (type === 'reminder') sent = sendLessonReminderEmail_(recipient, details);
    else throw new Error('Unsupported notification type: ' + type + '.');
    if (!sent) throw new Error('MailApp did not accept the notification.');
    patchNotificationState_(config, jobId, bookingId, recipientType, { state: 'sent', attempts: nextAttempts, sentAt: Date.now(), lastAttemptAt: now, nextRetryAt: 0, lastError: '' });
    return { state: 'sent', attempted: true };
  } catch (err) {
    const errorText = String(err && err.message ? err.message : err || 'Email delivery failed.').slice(0, 1000);
    patchNotificationState_(config, jobId, bookingId, recipientType, { state: 'failed', attempts: nextAttempts, lastAttemptAt: now, nextRetryAt: nextAttempts >= NOTIFICATION_MAX_ATTEMPTS_ ? 0 : notificationRetryAt_(nextAttempts), lastError: errorText });
    return { state: 'failed', attempted: true, error: errorText };
  }
}

function processPendingNotificationJobs_(config, onlyBookingId) {
  const summary = { checked: 0, sent: 0, failed: 0, skipped: 0, teacherSent: false, studentSent: false, errors: [] };
  listNotificationJobsIam_(config, onlyBookingId).forEach(function (job) {
    const bookingId = fsString_(job, 'bookingId');
    if (onlyBookingId && bookingId !== onlyBookingId) return;
    const state = fsString_(job, 'state');
    if (state === 'sent' || state === 'skipped') {
      if (state === 'sent') summary[fsString_(job, 'recipientType') + 'Sent'] = true;
      return;
    }
    const booking = firestoreIamGetOptional_(config, 'bookings', bookingId);
    if (!booking) return;
    summary.checked += 1;
    const result = deliverNotificationJob_(config, job, booking);
    if (result.state === 'sent') { summary.sent += 1; summary[fsString_(job, 'recipientType') + 'Sent'] = true; }
    if (result.state === 'failed') { summary.failed += 1; if (result.error) summary.errors.push(result.error); }
    if (result.state === 'skipped') summary.skipped += 1;
  });
  return summary;
}

function notificationJobId_(bookingId, type, version, recipientType) {
  return ['booking', bookingId, type, Math.trunc(Number(version || 0)), recipientType].map(function (part) {
    return String(part).replace(/[^a-zA-Z0-9_-]/g, '_');
  }).join('_');
}

function ensureNotificationJobIam_(config, bookingId, type, version, recipientType, recipientEmail, actor, dueAt) {
  const id = notificationJobId_(bookingId, type, version, recipientType);
  if (firestoreIamGetOptional_(config, 'notificationJobs', id)) return id;
  const email = normalizeEmail_(recipientEmail);
  const valid = isValidEmail_(email);
  const fields = {
    bookingId: bookingId, recipientType: recipientType, recipientEmail: email,
    notificationType: type, operationVersion: Number(version || 0), actor: actor || 'system',
    state: valid ? 'pending' : 'skipped', attempts: 0, createdAt: Date.now(), sentAt: 0,
    lastAttemptAt: 0, nextRetryAt: valid ? Math.max(Date.now(), Number(dueAt || Date.now())) : 0,
    lastError: valid ? '' : 'Missing or invalid ' + recipientType + ' email.', idempotencyKey: id
  };
  try {
    const encoded = {};
    Object.keys(fields).forEach(function (key) { encoded[key] = fsValue_(fields[key]); });
    firestoreIamRequest_(config, '/notificationJobs/' + encodeURIComponent(id) + '?currentDocument.exists=false', {
      method: 'patch', contentType: 'application/json', payload: JSON.stringify({ fields: encoded })
    });
  } catch (err) {
    if (!/already exists|condition/i.test(String(err && err.message || err))) throw err;
  }
  return id;
}

function ensureUpcomingReminderJobsIam_(config, bookingId, booking, now) {
  const status = fsString_(booking, 'status') || 'booked';
  const slot = fsNumber_(booking, 'slot');
  if (!slot || status === 'canceled' || status === 'completed') return;
  // The existing worker runs every ten minutes. Creating jobs only near the
  // lesson avoids scanning/storing reminder work for distant bookings.
  if (slot < now + 4 * 60000 || slot > now + 26 * 60000) return;
  const dueAt = slot - 15 * 60000;
  ensureNotificationJobIam_(config, bookingId, 'reminder', slot, 'student', fsString_(booking, 'email'), 'system', dueAt);
}

function bookingDocId_(doc) {
  const parts = String(doc && doc.name || '').split('/');
  return parts[parts.length - 1] || '';
}

function getIntervalClaimIds_(slot, durationMinutes) {
  const bucketMinutes = 5;
  const bucketMs = bucketMinutes * 60 * 1000;
  const start = Number(slot || 0);
  const end = start + Math.max(1, Number(durationMinutes || 50)) * 60 * 1000;
  if (!start) return [];
  const result = ['slot_' + Math.trunc(start)];
  for (let bucket = Math.floor(start / bucketMs); bucket <= Math.floor((end - 1) / bucketMs); bucket += 1) {
    result.push('interval_' + bucketMinutes + '_' + bucket);
  }
  return result;
}

function calendarRetryAt_(attempts) {
  const minutes = Math.min(1440, Math.pow(2, Math.min(8, Math.max(0, Number(attempts || 0)))));
  return Date.now() + minutes * 60 * 1000;
}

function patchCalendarFailure_(config, bookingId, attempts, err, state) {
  firestoreIamPatch_(config, 'bookings', bookingId, {
    calendarSynced: false,
    calendarSyncState: state || 'failed',
    calendarSyncAttempts: attempts,
    calendarSyncLastAttemptAt: Date.now(),
    calendarNextRetryAt: calendarRetryAt_(attempts),
    calendarSyncLastError: String(err && err.message ? err.message : err || '').slice(0, 1000),
    updatedAt: Date.now(),
  });
}

function createOrReuseCalendarEventForWorker_(config, bookingId, booking) {
  const cal = CalendarApp.getCalendarById(config.primaryCalendarId);
  const slot = fsNumber_(booking, 'slot');
  const duration = Math.max(15, fsNumber_(booking, 'durationMinutes') || 50);
  const matchingEvents = findBookingEvents_(cal, bookingId, slot);
  if (matchingEvents.length > 1) {
    throw new Error('Duplicate Calendar events detected for Booking ID ' + bookingId + '; automatic creation stopped for manual cleanup.');
  }
  const existing = findBookingEvent_(cal, fsString_(booking, 'googleCalendarEventId'), bookingId, slot);
  if (existing) {
    let meetingUrl = '';
    try { meetingUrl = existing.getHangoutLink() || ''; } catch (err) {}
    const repaired = meetingUrl ? null : ensureBookingMeetingLink_(config, bookingId, slot);
    return {
      eventId: repaired && repaired.eventId || existing.getId(),
      meetingUrl: repaired && repaired.meetingUrl || meetingUrl,
      reused: true,
    };
  }
  const start = new Date(slot);
  const end = new Date(slot + duration * 60000);
  if (hasConflictingEvent_(getBusyCalendarIds_(config), start, end)) {
    throw new Error('Calendar conflict: that time is occupied.');
  }
  const name = fsString_(booking, 'name') || 'Student';
  const description = [
    'Booked from Jaffer Booking',
    'Booking ID: ' + bookingId,
    'Student: ' + name,
    'Email: ' + fsString_(booking, 'email'),
    'Phone: ' + fsString_(booking, 'phone'),
    'Notes: ' + fsString_(booking, 'notes'),
    'Timezone: ' + (fsString_(booking, 'timezone') || config.defaultTimeZone),
  ].join('\n');
  const event = Calendar.Events.insert({
    summary: 'Lesson with ' + name,
    description: description,
    start: { dateTime: start.toISOString(), timeZone: fsString_(booking, 'timezone') || config.defaultTimeZone },
    end: { dateTime: end.toISOString(), timeZone: fsString_(booking, 'timezone') || config.defaultTimeZone },
    conferenceData: { createRequest: { requestId: 'jaffer-' + bookingId + '-' + slot, conferenceSolutionKey: { type: 'hangoutsMeet' } } },
  }, config.primaryCalendarId, { conferenceDataVersion: 1, sendUpdates: 'none' });
  const meetingUrl = event.hangoutLink || ((((event.conferenceData || {}).entryPoints || []).filter(function (entry) { return entry.entryPointType === 'video'; })[0] || {}).uri || '');
  return { eventId: event.id || event.iCalUID, meetingUrl: meetingUrl, reused: false };
}

function releaseBookingClaimsIam_(config, booking) {
  const claimIds = fsStringArray_(booking, 'slotClaimIds');
  const ids = claimIds.length ? claimIds : ['slot_' + Math.trunc(fsNumber_(booking, 'slot'))];
  ids.forEach(function (claimId) { if (claimId) firestoreIamDelete_(config, 'bookingSlotClaims', claimId); });
  const reservationClaimId = fsString_(booking, 'reservationClaimId');
  if (reservationClaimId) firestoreIamDelete_(config, 'lessonCreditClaims', reservationClaimId);
  if (fsBool_(booking, 'isFreeTrial')) {
    const studentUid = fsString_(booking, 'studentUid');
    if (studentUid) {
      firestoreIamDelete_(config, 'trialClaims', studentUid);
      firestoreIamPatch_(config, 'users', studentUid, { trialUsed: false, updatedAt: Date.now() });
    }
  }
}

function ensureBookingClaimsIam_(config, bookingId, booking) {
  const slot = fsNumber_(booking, 'slot');
  const duration = Math.max(1, fsNumber_(booking, 'durationMinutes') || 50);
  const expected = getIntervalClaimIds_(slot, duration);
  const current = fsStringArray_(booking, 'slotClaimIds');
  if (current.length && expected.every(function (id) { return current.indexOf(id) !== -1; })) return current;
  const created = [];
  try {
    expected.forEach(function (claimId) {
      let owner = '';
      try { owner = fsString_(firestoreIamRequest_(config, '/bookingSlotClaims/' + encodeURIComponent(claimId), { method: 'get' }), 'bookingId'); } catch (err) {}
      if (owner === bookingId) return;
      if (owner) throw new Error('Legacy booking overlaps another platform booking claim.');
      firestoreIamCreateClaim_(config, claimId, {
        bookingId: bookingId,
        studentUid: fsString_(booking, 'studentUid'),
        slot: slot,
        endAt: slot + duration * 60000,
        claimType: claimId.indexOf('interval_') === 0 ? 'interval' : 'anchor',
        createdAt: Date.now(),
        migratedFromLegacy: true,
      });
      created.push(claimId);
    });
  } catch (err) {
    created.forEach(function (claimId) { firestoreIamDelete_(config, 'bookingSlotClaims', claimId); });
    throw err;
  }
  firestoreIamPatch_(config, 'bookings', bookingId, {
    slotClaimIds: expected,
    consumeAfter: slot + duration * 60000,
    updatedAt: Date.now(),
  });
  return expected;
}

function reconcileExternalCalendarChange_(config, bookingId, booking, event) {
  const oldSlot = fsNumber_(booking, 'slot');
  const oldDuration = Math.max(1, fsNumber_(booking, 'durationMinutes') || 50);
  const newSlot = event.getStartTime().getTime();
  const newDuration = Math.max(1, Math.round((event.getEndTime().getTime() - newSlot) / 60000));
  let meetingUrl = '';
  try { meetingUrl = event.getHangoutLink() || ''; } catch (err) {}
  if (oldSlot === newSlot && oldDuration === newDuration && meetingUrl === fsString_(booking, 'meetingUrl')) {
    return 'unchanged';
  }
  const oldClaims = fsStringArray_(booking, 'slotClaimIds');
  const newClaims = getIntervalClaimIds_(newSlot, newDuration);
  newClaims.forEach(function (claimId) {
    try {
      const claim = firestoreIamRequest_(config, '/bookingSlotClaims/' + encodeURIComponent(claimId), { method: 'get' });
      const owner = fsString_(claim, 'bookingId');
      if (owner && owner !== bookingId) throw new Error('Externally moved lesson overlaps another platform booking.');
    } catch (err) {
      if (String(err.message || err).toLowerCase().indexOf('not found') === -1) throw err;
    }
  });
  const createdClaimIds = [];
  try {
    newClaims.forEach(function (claimId) {
      let existingOwner = '';
      try {
        existingOwner = fsString_(firestoreIamRequest_(config, '/bookingSlotClaims/' + encodeURIComponent(claimId), { method: 'get' }), 'bookingId');
      } catch (err) {}
      if (existingOwner === bookingId) return;
      firestoreIamCreateClaim_(config, claimId, {
        bookingId: bookingId,
        studentUid: fsString_(booking, 'studentUid'),
        slot: newSlot,
        endAt: newSlot + newDuration * 60000,
        claimType: claimId.indexOf('interval_') === 0 ? 'interval' : 'anchor',
        createdAt: Date.now(),
      });
      createdClaimIds.push(claimId);
    });
  } catch (claimError) {
    createdClaimIds.forEach(function (claimId) { firestoreIamDelete_(config, 'bookingSlotClaims', claimId); });
    throw claimError;
  }
  oldClaims.forEach(function (claimId) { if (newClaims.indexOf(claimId) === -1) firestoreIamDelete_(config, 'bookingSlotClaims', claimId); });
  const update = {
    slot: newSlot,
    durationMinutes: newDuration,
    consumeAfter: newSlot + newDuration * 60000,
    slotClaimIds: newClaims,
    meetingUrl: meetingUrl,
    googleCalendarEventId: event.getId(),
    calendarSynced: true,
    calendarSyncState: 'externally-modified',
    calendarLastCheckedAt: Date.now(),
    calendarLastSyncedAt: Date.now(),
    calendarSyncLastError: '',
    updatedAt: Date.now(),
  };
  firestoreIamPatch_(config, 'bookings', bookingId, update);
  firestoreIamPatch_(config, 'publicBookings', bookingId, {
    slot: newSlot,
    durationMinutes: newDuration,
    status: fsString_(booking, 'status') || 'booked',
    calendarSynced: true,
    updatedAt: Date.now(),
  });
  return 'updated';
}

function fsTimestampMs_(doc, name) {
  const field = fsField_(doc, name);
  if (!field) return 0;
  if (field.timestampValue) {
    const parsed = Date.parse(field.timestampValue);
    return isNaN(parsed) ? 0 : parsed;
  }
  const num = Number(field.integerValue || field.doubleValue || 0);
  if (num > 0) return num < 1e11 ? num * 1000 : num;
  if (field.stringValue) {
    const parsedStr = Date.parse(field.stringValue);
    return isNaN(parsedStr) ? 0 : parsedStr;
  }
  return 0;
}

function processPendingStudentSignupNotifications_(config, force) {
  const props = PropertiesService.getScriptProperties();
  const now = Date.now();
  const lastRun = Number(props.getProperty('SIGNUP_NOTIFY_SCAN_LAST_RUN_AT') || 0);
  if (!force && now - lastRun < 10 * 60 * 1000) {
    return { checked: 0, sent: 0, skipped: true };
  }
  props.setProperty('SIGNUP_NOTIFY_SCAN_LAST_RUN_AT', String(now));
  const teacherEmail = normalizeEmail_(config.notificationEmail || config.firebaseTeacherEmail);
  if (!isValidEmail_(teacherEmail)) return { checked: 0, sent: 0, skipped: true };
  const result = firestoreIamRequest_(config, ':runQuery', {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'users' }],
        where: { fieldFilter: { field: { fieldPath: 'role' }, op: 'EQUAL', value: { stringValue: 'student' } } },
        limit: 200
      }
    }),
  });
  const docs = Array.isArray(result) ? result.map(function (row) { return row.document; }).filter(Boolean) : [];
  const lookbackMs = 48 * 60 * 60 * 1000;
  let sentCount = 0;
  docs.forEach(function (doc) {
    const studentId = bookingDocId_(doc);
    if (!studentId) return;
    if (fsNumber_(doc, 'teacherSignupNotificationSentAt') > 0) return;
    const createdAtMs = fsTimestampMs_(doc, 'createdAt');
    if (!createdAtMs || (now - createdAtMs) > lookbackMs) return;
    const sent = sendNewStudentSignupEmail_(teacherEmail, {
      name: fsString_(doc, 'name') || 'Student',
      email: fsString_(doc, 'email'),
      phone: fsString_(doc, 'phone'),
      teacherName: config.teacherName,
      dashboardUrl: config.siteUrl + (config.siteUrl.indexOf('?') === -1 ? '?teacher=1' : '&teacher=1')
    });
    if (sent) {
      sentCount += 1;
      try {
        firestoreIamPatch_(config, 'users', studentId, {
          teacherSignupNotificationSentAt: Date.now(),
          updatedAt: Date.now(),
        });
      } catch (patchErr) {}
    }
  });
  return { checked: docs.length, sent: sentCount, skipped: false };
}

function sendPendingStudentSignupNotifications() {
  return processPendingStudentSignupNotifications_(getConfig_(), true);
}

function runCalendarSyncWorker() {
  const config = getConfig_();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { success: true, skipped: true, message: 'Calendar sync worker is already running.' };
  const summary = { success: true, checked: 0, created: 0, reused: 0, deleted: 0, reconciled: 0, externallyDeleted: 0, failed: 0 };
  try {
    const bookings = listFirestoreBookingsIam_(config);
    const cal = CalendarApp.getCalendarById(config.primaryCalendarId);
    const scanStart = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const workerProps = PropertiesService.getScriptProperties();
    const secondMonthLastScanAt = Number(workerProps.getProperty('CALENDAR_SECOND_MONTH_LAST_SCAN_AT') || 0);
    const includeSecondMonth = Date.now() - secondMonthLastScanAt >= 24 * 60 * 60 * 1000;
    const scanEnd = new Date(Date.now() + (includeSecondMonth ? 61 : 31) * 24 * 60 * 60 * 1000);
    if (includeSecondMonth) workerProps.setProperty('CALENDAR_SECOND_MONTH_LAST_SCAN_AT', String(Date.now()));
    const platformEventsByBooking = {};
    cal.getEvents(scanStart, scanEnd).forEach(function (event) {
      const details = parseEventDetails_(event, config);
      if (!details.bookingId) return;
      if (!platformEventsByBooking[details.bookingId]) platformEventsByBooking[details.bookingId] = [];
      platformEventsByBooking[details.bookingId].push(event);
    });
    bookings.forEach(function (booking) {
      const bookingId = bookingDocId_(booking);
      const status = fsString_(booking, 'status') || 'booked';
      const syncState = fsString_(booking, 'calendarSyncState');
      const attempts = fsNumber_(booking, 'calendarSyncAttempts');
      const nextRetryAt = fsNumber_(booking, 'calendarNextRetryAt');
      const lessonEnd = fsNumber_(booking, 'consumeAfter') ||
        (fsNumber_(booking, 'slot') + Math.max(1, fsNumber_(booking, 'durationMinutes') || 50) * 60000);
      summary.checked += 1;
      try {
        ensureUpcomingReminderJobsIam_(config, bookingId, booking, Date.now());
        if (status !== 'canceled') ensureBookingAccountingSnapshot_(config, bookingId, booking);
        if (status !== 'canceled' && lessonEnd > Date.now()) {
          ensureBookingClaimsIam_(config, bookingId, booking);
        }
        if (status === 'canceled' || syncState === 'pending-delete' || fsBool_(booking, 'calendarDeletePending')) {
          if (status === 'canceled' && !fsBool_(booking, 'calendarSynced') && !fsBool_(booking, 'calendarDeletePending') && syncState !== 'pending-delete') {
            return;
          }
          if (nextRetryAt && nextRetryAt > Date.now()) return;
          const event = findBookingEvent_(cal, fsString_(booking, 'googleCalendarEventId'), bookingId, fsNumber_(booking, 'slot'));
          if (event) event.deleteEvent();
          firestoreIamPatch_(config, 'bookings', bookingId, {
            calendarSynced: false,
            calendarDeletePending: false,
            calendarSyncState: 'externally-deleted',
            calendarLastCheckedAt: Date.now(),
            calendarLastSyncedAt: Date.now(),
            calendarNextRetryAt: 0,
            calendarSyncLastError: '',
            updatedAt: Date.now(),
          });
          summary.deleted += 1;
          return;
        }
        if (lessonEnd > Date.now() && (syncState === 'pending-create' || syncState === 'failed' || (!syncState && fsBool_(booking, 'calendarSynced') === false))) {
          if (nextRetryAt && nextRetryAt > Date.now()) return;
          const result = createOrReuseCalendarEventForWorker_(config, bookingId, booking);
          firestoreIamPatch_(config, 'bookings', bookingId, {
            googleCalendarEventId: result.eventId || '',
            meetingUrl: result.meetingUrl || '',
            calendarSynced: true,
            calendarSyncState: 'synced',
            calendarLastSyncedAt: Date.now(),
            calendarLastCheckedAt: Date.now(),
            calendarSyncAttempts: attempts + 1,
            calendarNextRetryAt: 0,
            calendarSyncLastError: '',
            updatedAt: Date.now(),
          });
          firestoreIamPatch_(config, 'publicBookings', bookingId, { calendarSynced: true, updatedAt: Date.now() });
          result.reused ? summary.reused += 1 : summary.created += 1;
          return;
        }
        if (syncState === 'pending-update') {
          if (nextRetryAt && nextRetryAt > Date.now()) return;
          const updateEvent = findBookingEvent_(cal, fsString_(booking, 'googleCalendarEventId'), bookingId, fsNumber_(booking, 'slot'));
          if (!updateEvent) throw new Error('Calendar event was not found for pending update.');
          const updateSlot = fsNumber_(booking, 'slot');
          const updateDuration = Math.max(1, fsNumber_(booking, 'durationMinutes') || 50);
          updateEvent.setTime(new Date(updateSlot), new Date(updateSlot + updateDuration * 60000));
          let updateMeet = '';
          try { updateMeet = updateEvent.getHangoutLink() || ''; } catch (meetErr) {}
          firestoreIamPatch_(config, 'bookings', bookingId, {
            googleCalendarEventId: updateEvent.getId(),
            meetingUrl: updateMeet,
            calendarSynced: true,
            calendarSyncState: 'synced',
            calendarLastSyncedAt: Date.now(),
            calendarLastCheckedAt: Date.now(),
            calendarSyncAttempts: attempts + 1,
            calendarNextRetryAt: 0,
            calendarSyncLastError: '',
            updatedAt: Date.now(),
          });
          summary.reconciled += 1;
          return;
        }
        if (lessonEnd <= Date.now()) return;
        const mappedEvents = platformEventsByBooking[bookingId] || [];
        if (mappedEvents.length > 1) throw new Error('Duplicate Calendar events detected for Booking ID ' + bookingId + '.');
        const event = mappedEvents[0] || null;
        // Month one is reconciled every worker run. Month two is reconciled once
        // daily so distant lessons do not trigger the same Calendar scan all day.
        if (!event && fsNumber_(booking, 'slot') >= scanEnd.getTime()) return;
        if (!event) {
          const canceledAt = Date.now();
          releaseBookingClaimsIam_(config, booking);
          firestoreIamPatch_(config, 'bookings', bookingId, {
            status: 'canceled',
            canceledAt: canceledAt,
            canceledBy: 'system',
            reservationState: fsBool_(booking, 'isFreeTrial') ? 'not-required' : 'released',
            calendarSynced: false,
            calendarDeletePending: false,
            calendarSyncState: 'externally-deleted',
            calendarLastCheckedAt: canceledAt,
            calendarSyncLastError: '',
            updatedAt: canceledAt,
          });
          firestoreIamPatch_(config, 'publicBookings', bookingId, { status: 'canceled', calendarSynced: false, updatedAt: canceledAt });
          ensureNotificationJobIam_(config, bookingId, 'cancellation', canceledAt, 'teacher', '', 'system');
          ensureNotificationJobIam_(config, bookingId, 'cancellation', canceledAt, 'student', fsString_(booking, 'email'), 'system');
          firestoreIamPatch_(config, 'bookings', bookingId, {
            teacherNotificationStatus: 'skipped',
            studentNotificationStatus: isValidEmail_(fsString_(booking, 'email')) ? 'pending' : 'skipped',
            notificationOperationVersion: canceledAt,
          });
          summary.externallyDeleted += 1;
          return;
        }
        if (reconcileExternalCalendarChange_(config, bookingId, booking, event) === 'updated') summary.reconciled += 1;
      } catch (err) {
        summary.failed += 1;
        const failureState = /(overlap|duplicate|conflict)/i.test(String(err.message || err))
          ? 'conflict'
          : (syncState === 'externally-modified' ? 'externally-modified' : 'failed');
        patchCalendarFailure_(config, bookingId, attempts + 1, err, failureState);
      }
    });
    summary.notifications = processPendingNotificationJobs_(config);
    try {
      summary.signupNotifications = processPendingStudentSignupNotifications_(config, false);
    } catch (signupCatchupErr) {
      summary.signupNotifications = { error: String(signupCatchupErr && signupCatchupErr.message || signupCatchupErr) };
    }
    return summary;
  } finally {
    lock.releaseLock();
  }
}

function installCalendarSyncTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'runCalendarSyncWorker') ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger('runCalendarSyncWorker').timeBased().everyMinutes(10).create();
  return { success: true, triggerInstalled: true, message: 'Automatic Calendar/Firestore sync installed (every 10 minutes).' };
}

/**
 * Run once from the Apps Script editor as the Calendar owner. This explicitly
 * authorizes both CalendarApp and the Advanced Calendar service used to create
 * a unique Google Meet link, then reinstalls the durable retry worker.
 */
function authorizeGoogleCalendarIntegration() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  const config = getConfig_();
  const calendarId = config.primaryCalendarId || 'primary';
  const calendar = CalendarApp.getCalendarById(calendarId);
  if (!calendar) {
    throw new Error('Primary calendar not found. Check PRIMARY_CALENDAR_ID in Script Properties.');
  }

  Calendar.Events.list(calendarId, {
    maxResults: 1,
    singleEvents: true,
    timeMin: new Date(Date.now() - 60000).toISOString(),
  });

  if (!calendar.isOwnedByMe()) {
    throw new Error('The executing Google account does not own the primary calendar. Run this setup as Jaffer or use a calendar where that account can edit events.');
  }

  // Verify the same executing account can read the Firestore project used by
  // the background worker. A Firebase in-app teacher role is not an IAM role.
  listFirestoreBookingsIam_(config);

  const triggerResult = installCalendarSyncTrigger();
  return {
    success: true,
    calendarId: calendarId,
    triggerInstalled: triggerResult.triggerInstalled === true,
    message: 'Google Calendar authorization verified. Pending bookings will retry automatically within five minutes.',
  };
}

function parseCalendarIds_(value) {
  return String(value || '')
    .split(/[\n,]+/)
    .map(function (item) {
      return normalizeCalendarId_(item);
    })
    .filter(function (item, index, list) {
      return item && list.indexOf(item) === index;
    });
}

function getBusyCalendarIds_(config) {
  const ids = [config.primaryCalendarId || 'primary'];
  if (config.preplyCalendarId) ids.push(config.preplyCalendarId);
  (config.additionalCalendarIds || []).forEach(function (id) {
    if (ids.indexOf(id) === -1) ids.push(id);
  });
  return ids;
}

function hashCalendarStudent_(value) {
  const normalized = String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return '';
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    normalized,
    Utilities.Charset.UTF_8
  );
  return bytes.map(function (item) {
    const valueByte = item < 0 ? item + 256 : item;
    return ('0' + valueByte.toString(16)).slice(-2);
  }).join('');
}

function extractPreplyStudentKey_(title) {
  let value = String(title || '').trim();
  if (!value) return '';
  if (/^(busy|time off|available|availability|google calendar|holiday|vacation)$/i.test(value)) {
    return '';
  }
  value = value
    .replace(/^(trial\s+)?lesson\s+with\s+/i, '')
    .replace(/^(trial\s+)?lesson\s*[-:]\s*/i, '')
    .replace(/^preply\s*[-:]\s*/i, '')
    .replace(/\s+\|\s+.*$/, '')
    .replace(/\s+\([^)]*\)\s*$/, '')
    .trim();
  if (!value || /^(lesson|trial lesson|busy)$/i.test(value)) return '';
  return hashCalendarStudent_(value);
}

function getPreplyStatistics_(config, days) {
  if (!config.preplyCalendarId) {
    return {
      success: false,
      message: 'PREPLY_CALENDAR_ID is not configured in Apps Script properties.',
    };
  }
  const calendar = CalendarApp.getCalendarById(config.preplyCalendarId);
  if (!calendar) {
    return {
      success: false,
      message: 'The configured Preply calendar could not be opened.',
    };
  }
  const safeDays = Math.max(30, Math.min(1825, Number(days || 730)));
  const end = new Date();
  const start = new Date(end.getTime() - safeDays * 24 * 60 * 60 * 1000);
  const now = Date.now();
  const completedEvents = calendar.getEvents(start, end)
    .filter(function (event) {
      return event.getEndTime().getTime() <= now &&
        !event.isAllDayEvent() &&
        extractPreplyStudentKey_(event.getTitle());
    })
    .map(function (event) {
      return {
        eventId: String(event.getId() || event.getEventSeriesId() || ''),
        studentKey: extractPreplyStudentKey_(event.getTitle()),
        start: event.getStartTime().getTime(),
        end: event.getEndTime().getTime(),
      };
    })
    .filter(function (event) {
      return event.eventId && event.studentKey;
    });
  const uniqueEvents = {};
  completedEvents.forEach(function (event) {
    uniqueEvents[event.eventId] = event;
  });
  const events = Object.keys(uniqueEvents)
    .map(function (eventId) { return uniqueEvents[eventId]; })
    .sort(function (a, b) { return a.start - b.start; })
    .slice(-5000);
  const studentKeys = events.map(function (event) {
    return event.studentKey;
  }).filter(function (studentKey, index, list) {
    return list.indexOf(studentKey) === index;
  });
  return {
    success: true,
    message: 'Preply statistics loaded.',
    eventIds: events.map(function (event) { return event.eventId; }),
    studentKeys: studentKeys,
    completedLessons: events.length,
    uniqueStudents: studentKeys.length,
    rangeDays: safeDays,
    syncedAt: Date.now(),
  };
}

function extractJsonArrayAfterMarker_(text, marker) {
  const start = text.indexOf(marker);
  if (start < 0) throw new Error('Preply reviews data was not found.');
  const arrayStart = start + marker.length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = arrayStart; i < text.length; i += 1) {
    const ch = text.charAt(i);
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return text.substring(arrayStart, i + 1);
    }
  }
  throw new Error('Preply reviews data was incomplete.');
}

function getPreplyReviews_() {
  const profileUrl = 'https://preply.com/en/tutor/6641663';
  const response = UrlFetchApp.fetch(profileUrl, { muteHttpExceptions: true, followRedirects: true });
  if (response.getResponseCode() !== 200) throw new Error('Preply returned HTTP ' + response.getResponseCode() + '.');
  const raw = JSON.parse(extractJsonArrayAfterMarker_(response.getContentText(), '"reviews":['));
  const reviews = raw.map(function (review, index) {
    const createdAt = new Date(review.created || 0).getTime() || 0;
    const name = String((review.user || {}).firstName || 'Preply student').trim();
    return {
      id: 'preply-' + String(review.id),
      preplyReviewId: String(review.id),
      name: name,
      country: 'Verified student',
      rating: Math.max(1, Math.min(5, Number(review.score || 5))),
      tag: 'Preply student',
      date: Utilities.formatDate(new Date(createdAt), 'UTC', 'MMMM d, yyyy') + (review.isEdited ? ' (edited)' : ''),
      text: String(review.content || '').trim(),
      avatar: name.substring(0, 2).toUpperCase(),
      source: 'Preply',
      createdAt: createdAt,
      preplyOrder: index
    };
  }).filter(function (review) { return review.text; });
  return { success: true, message: 'Preply reviews loaded.', reviews: reviews, count: reviews.length };
}

function parseRequest_(e) {
  let body = {};
  try {
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
  } catch (err) {}
  const params = (e && e.parameter) || {};
  return Object.assign({}, params, body);
}

function listEvents_(calendarId, start, end) {
  const cal = CalendarApp.getCalendarById(calendarId);
  if (!cal) return [];
  return cal.getEvents(start, end).map(function (event) {
    const description = event.getDescription() || '';
    const bookingMatch = description.match(/^Booking ID:\s*(.+)$/mi);
    return {
      id: event.getId(),
      title: event.getTitle(),
      start: event.getStartTime().getTime(),
      end: event.getEndTime().getTime(),
      calendarId: calendarId,
      bookingId: bookingMatch && bookingMatch[1] ? bookingMatch[1].trim() : '',
      meetingUrl: (function () { try { return event.getHangoutLink() || ''; } catch (err) { return ''; } })(),
    };
  });
}

function hasConflictingEvent_(calendarIds, start, end) {
  for (var i = 0; i < calendarIds.length; i += 1) {
    const events = listEvents_(calendarIds[i], start, end);
    for (var j = 0; j < events.length; j += 1) {
      const event = events[j];
      if (start.getTime() < Number(event.end || 0) && end.getTime() > Number(event.start || 0)) {
        return true;
      }
    }
  }
  return false;
}

function hasConflictingEventExcept_(calendarIds, start, end, excludedEventId) {
  for (var i = 0; i < calendarIds.length; i += 1) {
    const events = listEvents_(calendarIds[i], start, end);
    for (var j = 0; j < events.length; j += 1) {
      const event = events[j];
      if (excludedEventId && event.id === excludedEventId) continue;
      if (start.getTime() < Number(event.end || 0) && end.getTime() > Number(event.start || 0)) {
        return true;
      }
    }
  }
  return false;
}

function isSameCalendarEventId_(left, right) {
  if (!left || !right) return false;
  return left === right || String(left).split('@')[0] === String(right).split('@')[0];
}

function hasConflictingStudentLesson_(calendar, start, end, excludedEventId) {
  const events = calendar.getEvents(start, end);
  for (var i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (isSameCalendarEventId_(event.getId(), excludedEventId)) continue;
    if ((event.getDescription() || '').indexOf('Booking ID:') === -1) continue;
    if (start.getTime() < event.getEndTime().getTime() && end.getTime() > event.getStartTime().getTime()) {
      return true;
    }
  }
  return false;
}

function findBookingEvent_(cal, eventId, bookingId, slot) {
  if (eventId) {
    try {
      const event = cal.getEventById(eventId);
      if (event) return event;
    } catch (err) {}
  }
  if (!bookingId) return null;

  const center = slot ? new Date(Number(slot)) : new Date();
  const start = new Date(center.getTime() - 14 * 24 * 60 * 60 * 1000);
  const end = new Date(center.getTime() + 180 * 24 * 60 * 60 * 1000);
  const needle = 'Booking ID: ' + bookingId;
  let events = [];
  try {
    events = cal.getEvents(start, end, { search: needle });
  } catch (err) {
    events = cal.getEvents(start, end);
  }

  for (var i = 0; i < events.length; i += 1) {
    const description = events[i].getDescription() || '';
    if (description.indexOf(needle) !== -1) {
      return events[i];
    }
  }
  return null;
}

function findBookingEvents_(cal, bookingId, slot) {
  if (!bookingId) return [];
  const center = slot ? new Date(Number(slot)) : new Date();
  const start = new Date(center.getTime() - 14 * 24 * 60 * 60 * 1000);
  const end = new Date(center.getTime() + 180 * 24 * 60 * 60 * 1000);
  const needle = 'Booking ID: ' + bookingId;
  let events = [];
  try { events = cal.getEvents(start, end, { search: needle }); } catch (err) { events = cal.getEvents(start, end); }
  return events.filter(function (event) {
    return String(event.getDescription() || '').indexOf(needle) !== -1;
  });
}

function ensureBookingMeetingLink_(config, bookingId, slot) {
  if (!bookingId || !slot) return { eventId: '', meetingUrl: '' };
  const center = new Date(Number(slot));
  const options = {
    timeMin: new Date(center.getTime() - 24 * 60 * 60 * 1000).toISOString(),
    timeMax: new Date(center.getTime() + 24 * 60 * 60 * 1000).toISOString(),
    q: 'Booking ID: ' + bookingId,
    singleEvents: true,
    maxResults: 20,
  };
  const response = Calendar.Events.list(config.primaryCalendarId, options);
  const items = (response && response.items) || [];
  const needle = 'Booking ID: ' + bookingId;
  const apiEvent = items.filter(function (item) {
    return String(item.description || '').indexOf(needle) !== -1;
  })[0];
  if (!apiEvent) return { eventId: '', meetingUrl: '' };
  if (apiEvent.hangoutLink) {
    return { eventId: apiEvent.id || apiEvent.iCalUID || '', meetingUrl: apiEvent.hangoutLink };
  }
  const patched = Calendar.Events.patch({
    conferenceData: {
      createRequest: {
        requestId: 'jaffer-recover-' + bookingId + '-' + Date.now(),
        conferenceSolutionKey: { type: 'hangoutsMeet' }
      }
    }
  }, config.primaryCalendarId, apiEvent.id, {
    conferenceDataVersion: 1,
    sendUpdates: 'all'
  });
  const meetingUrl = patched.hangoutLink ||
    ((((patched.conferenceData || {}).entryPoints || []).filter(function (entry) {
      return entry.entryPointType === 'video';
    })[0] || {}).uri || '');
  return { eventId: patched.id || patched.iCalUID || apiEvent.id || '', meetingUrl: meetingUrl };
}

function buildBusyBlocks_(events, timeZone, includeTitles) {
  return events
    .slice()
    .sort(function (a, b) {
      return Number(a.start || 0) - Number(b.start || 0);
    })
    .map(function (event) {
      const start = new Date(event.start);
      const end = new Date(event.end);
      return {
        startMs: start.getTime(),
        endMs: end.getTime(),
        date: Utilities.formatDate(start, timeZone, 'yyyy-MM-dd'),
        start: Utilities.formatDate(start, timeZone, 'HH:mm'),
        end: Utilities.formatDate(end, timeZone, 'HH:mm'),
        note: includeTitles ? (event.title || 'Busy') : 'Busy',
        sourceEventId: event.id || '',
        eventId: event.id || '',
        calendarId: event.calendarId || '',
        bookingId: event.bookingId || '',
        meetingUrl: event.meetingUrl || '',
        sourceType: event.bookingId ? 'platform-calendar' : 'external-calendar',
      };
    });
}

function getBusyCacheKey_(calendarIds, days, timeZone) {
  return [
    'busy',
    String(days || 0),
    String(timeZone || ''),
    calendarIds.join('|')
  ].join('::');
}

function doGet(e) {
  return handleRequest_(e);
}

function doPost(e) {
  return handleRequest_(e);
}

function handleRequest_(e) {
  try {
    const req = parseRequest_(e);
    const action = req.action || 'test';
    const config = getConfig_();

    if (action === 'test') {
      const primary = CalendarApp.getCalendarById(config.primaryCalendarId);
      return jsonOut({
        success: !!primary,
        message: primary ? 'Apps Script backend is reachable.' : 'Primary calendar not found.',
        timeZone: config.defaultTimeZone,
        preplyCalendarId: config.preplyCalendarId || '',
        additionalCalendarCount: (config.additionalCalendarIds || []).length,
        firebaseProjectId: config.firebaseProjectId,
      });
    }

    if (action === 'getEmailQuota') {
      requireTeacherCaller_(config, req.authToken);
      return jsonOut(getEmailQuotaPayload_());
    }

    if (action === 'getBusy') {
      const days = Math.max(1, Math.min(90, Number(req.days || 30)));
      const timeZone = req.timeZone || config.defaultTimeZone;
      const calendarIds = getBusyCalendarIds_(config);
      const cache = CacheService.getScriptCache();
      const cacheKey = getBusyCacheKey_(calendarIds, days, timeZone);
      const cached = String(req.fresh || '').toLowerCase() === 'true' ? null : cache.get(cacheKey);
      if (cached) {
        return ContentService
          .createTextOutput(cached)
          .setMimeType(ContentService.MimeType.JSON);
      }
      const start = new Date();
      const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
      let events = [];
      calendarIds.forEach(function (calendarId) {
        events = events.concat(listEvents_(calendarId, start, end));
      });
      const payload = {
        success: true,
        message: 'Busy times loaded.',
        busyBlocks: buildBusyBlocks_(events, timeZone),
        counts: {
          total: events.length,
          preplyEnabled: !!config.preplyCalendarId,
          calendarsChecked: calendarIds.length,
          additionalCalendars: (config.additionalCalendarIds || []).length,
        }
      };
      // Keep cancellations responsive; the client refreshes availability every minute.
      cache.put(cacheKey, JSON.stringify(payload), 30);
      return jsonOut(payload);
    }

    if (action === 'getTeacherBusy') {
      requireTeacherCaller_(config, req.authToken);
      const days = Math.max(1, Math.min(90, Number(req.days || 30)));
      const timeZone = req.timeZone || config.defaultTimeZone;
      const calendarIds = getBusyCalendarIds_(config);
      // Keep every event from the current local day visible to the teacher,
      // including lessons whose end time has already passed. Yesterday is not
      // included, and student availability still receives future events only.
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
      let events = [];
      calendarIds.forEach(function (calendarId) {
        events = events.concat(listEvents_(calendarId, start, end));
      });
      return jsonOut({
        success: true,
        message: 'Teacher calendar details loaded.',
        busyBlocks: buildBusyBlocks_(events, timeZone, true),
      });
    }

    if (action === 'getPreplyStatistics') {
      const caller = requireTeacherCaller_(config, req.authToken);
      enforceCallerRateLimit_(caller, 'getPreplyStatistics', 30, 3600);
      return jsonOut(getPreplyStatistics_(config, req.days));
    }

    if (action === 'getPreplyReviews') {
      const caller = requireTeacherCaller_(config, req.authToken);
      enforceCallerRateLimit_(caller, 'getPreplyReviews', 12, 3600);
      return jsonOut(getPreplyReviews_());
    }

    if (action === 'createBusyBlock') {
      const caller = requireTeacherCaller_(config, req.authToken);
      enforceCallerRateLimit_(caller, 'createBusyBlock', 120, 3600);
      const slot = Number(req.slot || 0);
      const durationMinutes = Math.max(15, Math.min(720, Number(req.durationMinutes || 60)));
      const title = String(req.title || 'Busy').slice(0, 120);
      if (!slot || slot <= Date.now()) {
        return jsonOut({ success: false, message: 'Choose a future busy time.' });
      }
      const cal = CalendarApp.getCalendarById(config.primaryCalendarId);
      if (!cal) {
        return jsonOut({ success: false, message: 'Primary calendar not found.' });
      }
      const start = new Date(slot);
      const end = new Date(slot + durationMinutes * 60 * 1000);
      if (hasConflictingEvent_(getBusyCalendarIds_(config), start, end)) {
        return jsonOut({ success: false, message: 'That time is already occupied.' });
      }
      const event = cal.createEvent(title, start, end, {
        description: 'Teacher busy block created from the lesson dashboard.'
      });
      return jsonOut({
        success: true,
        message: 'Busy time added to Google Calendar.',
        eventId: event.getId(),
      });
    }

    if (action === 'sendReviewRequest') {
      const caller = requireTeacherCaller_(config, req.authToken);
      enforceCallerRateLimit_(caller, 'sendReviewRequest', 60, 3600);
      const studentId = String(req.studentId || '');
      if (!studentId) {
        return jsonOut({ success: false, message: 'Choose a student first.' });
      }
      const studentDoc = firestoreFetch_(
        config,
        caller.token,
        '/users/' + encodeURIComponent(studentId),
        { method: 'get' }
      );
      const email = fsString_(studentDoc, 'email');
      const name = fsString_(studentDoc, 'name') || 'Student';
      const requestedUrl = String(req.siteUrl || '');
      const siteUrl = /^https?:\/\//i.test(requestedUrl) ? requestedUrl.slice(0, 500) : '';
      if (!isValidEmail_(email)) {
        return jsonOut({ success: false, message: 'The student does not have a valid email.' });
      }
      const sent = sendReviewRequestEmail_(email, {
        name: name,
        siteUrl: siteUrl,
      });
      return jsonOut({
        success: sent,
        message: sent ? 'Review request email sent.' : 'Review request email was not sent.',
      });
    }

    if (action === 'notifyNewStudentSignup') {
      const caller = verifyFirebaseCaller_(config, req.authToken);
      const studentId = String(req.studentId || '');
      if (!studentId || studentId !== caller.uid) {
        return jsonOut({ success: false, message: 'Student account mismatch.' });
      }
      enforceCallerRateLimit_(caller, 'notifyNewStudentSignup', 10, 3600);
      let studentDoc = null;
      try {
        studentDoc = firestoreFetch_(config, caller.token, '/users/' + encodeURIComponent(studentId), { method: 'get' });
      } catch (callerReadErr) {
        studentDoc = null;
      }
      if (studentDoc && (fsString_(studentDoc, 'role') || 'student') !== 'student') {
        return jsonOut({ success: false, message: 'Only a student account can send this notification.' });
      }
      if (studentDoc && fsNumber_(studentDoc, 'teacherSignupNotificationSentAt')) {
        return jsonOut({ success: true, alreadySent: true, message: 'Teacher was already notified.' });
      }
      const email = (studentDoc && fsString_(studentDoc, 'email')) || caller.email || String(req.email || '').trim();
      const name = (studentDoc && fsString_(studentDoc, 'name')) || String(req.name || '').trim() || 'Student';
      const phone = (studentDoc && fsString_(studentDoc, 'phone')) || String(req.phone || '').trim();
      const teacherEmail = normalizeEmail_(config.notificationEmail || config.firebaseTeacherEmail);
      if (!isValidEmail_(teacherEmail)) return jsonOut({ success: false, message: 'Teacher notification email is not configured.' });
      const sent = sendNewStudentSignupEmail_(teacherEmail, {
        name: name, email: email, phone: phone,
        teacherName: config.teacherName,
        dashboardUrl: config.siteUrl + (config.siteUrl.indexOf('?') === -1 ? '?teacher=1' : '&teacher=1')
      });
      if (sent) {
        try {
          firestoreIamPatch_(config, 'users', studentId, { teacherSignupNotificationSentAt: Date.now(), updatedAt: Date.now() });
        } catch (patchErr) {
          // Do not fail the response if the email was already sent.
        }
      }
      return jsonOut({ success: sent, message: sent ? 'Teacher notified about the new account.' : 'Teacher notification was not sent.' });
    }

    if (action === 'sendStudentBookingInvitation') {
      const caller = requireTeacherCaller_(config, req.authToken);
      enforceCallerRateLimit_(caller, 'sendStudentBookingInvitation', 60, 3600);
      const studentId = String(req.studentId || '');
      if (!studentId) return jsonOut({ success: false, message: 'Choose a student first.' });
      const studentDoc = firestoreFetch_(config, caller.token, '/users/' + encodeURIComponent(studentId), { method: 'get' });
      const email = fsString_(studentDoc, 'email');
      const name = fsString_(studentDoc, 'name') || 'Student';
      const template = String(req.template || 'book-more');
      if (template !== 'welcome' && template !== 'book-more') return jsonOut({ success: false, message: 'Unknown email template.' });
      if (!isValidEmail_(email)) return jsonOut({ success: false, message: 'The student does not have a valid email.' });
      const emailDetails = { name: name, teacherName: config.teacherName, siteUrl: config.siteUrl };
      const sent = template === 'welcome'
        ? sendStudentWelcomeEmail_(email, emailDetails)
        : sendStudentBookingInvitationEmail_(email, emailDetails);
      if (sent) firestoreIamPatch_(config, 'users', studentId, {
        lastBookingInvitationEmailAt: Date.now(),
        lastBookingInvitationEmailBy: caller.uid,
        updatedAt: Date.now()
      });
      return jsonOut({ success: sent, message: sent ? (template === 'welcome' ? 'Welcome email sent.' : 'Lesson invitation email sent.') : 'The student email was not sent.' });
    }

    if (action === 'createBooking') {
      const slot = Number(req.slot || 0);
      const durationMinutes = Math.max(15, Math.min(240, Number(req.durationMinutes || 50)));
      let timeZone = req.timeZone || config.defaultTimeZone;
      let name = req.name || 'Student';
      let email = req.email || '';
      let phone = req.phone || '';
      let notes = req.notes || '';
      const bookingId = req.bookingId || '';
      const teacherEmail = normalizeEmail_(config.notificationEmail);
      if (!slot) {
        return jsonOut({ success: false, message: 'Missing slot timestamp.' });
      }
      const bookingAccess = requireBookingCaller_(config, req.authToken, bookingId, slot);
      enforceCallerRateLimit_(
        bookingAccess.caller,
        'createBooking',
        bookingAccess.role === 'teacher' ? 60 : 6,
        3600
      );
      name = fsString_(bookingAccess.booking, 'name') || name;
      email = fsString_(bookingAccess.booking, 'email') || email;
      phone = fsString_(bookingAccess.booking, 'phone') || phone;
      notes = fsString_(bookingAccess.booking, 'notes') || notes;
      timeZone = fsString_(bookingAccess.booking, 'timezone') || timeZone;
      ensureBookingAccountingSnapshot_(config, bookingId, bookingAccess.booking);
      const start = new Date(slot);
      const end = new Date(slot + durationMinutes * 60 * 1000);
      const cal = CalendarApp.getCalendarById(config.primaryCalendarId);
      if (!cal) {
        return jsonOut({ success: false, message: 'Primary calendar not found.' });
      }
      const description = [
        'Booked from Jaffer Booking',
        'Booking ID: ' + bookingId,
        'Student: ' + name,
        'Email: ' + email,
        'Phone: ' + phone,
        'Notes: ' + notes,
        'Timezone: ' + timeZone
      ].join('\n');
      // Send the Meet URL in our own confirmation email, but do not add the
      // student as a Calendar attendee. Calendar guests may be treated as
      // trusted invitees and bypass the teacher's "Ask to join" approval.
      var calendarInviteSent = false;
      var calendarInviteError = '';
      const eventResource = {
        summary: 'Lesson with ' + name,
        description: description,
        start: {
          dateTime: start.toISOString(),
          timeZone: timeZone
        },
        end: {
          dateTime: end.toISOString(),
          timeZone: timeZone
        },
        reminders: {
          useDefault: false,
          overrides: [
            { method: 'popup', minutes: 15 },
            { method: 'email', minutes: 15 }
          ]
        },
        conferenceData: {
          createRequest: {
            requestId: 'jaffer-' + (bookingId || Utilities.getUuid()) + '-' + start.getTime(),
            conferenceSolutionKey: { type: 'hangoutsMeet' }
          }
        }
      };
      const bookingLock = LockService.getScriptLock();
      bookingLock.waitLock(20000);
      let event;
      try {
        const existingEvent = findBookingEvent_(cal, '', bookingId, slot);
        if (existingEvent) {
          let existingMeetingUrl = '';
          try {
            existingMeetingUrl = existingEvent.getHangoutLink() || '';
          } catch (hangoutErr) {}
          let recoveredMeeting = { eventId: existingEvent.getId(), meetingUrl: existingMeetingUrl };
          if (!existingMeetingUrl) {
            recoveredMeeting = ensureBookingMeetingLink_(config, bookingId, slot);
          }
          firestoreIamPatch_(config, 'bookings', bookingId, {
            googleCalendarEventId: recoveredMeeting.eventId || existingEvent.getId(),
            meetingUrl: recoveredMeeting.meetingUrl || '',
            calendarSynced: true,
            calendarSyncState: 'synced',
            calendarLastSyncedAt: Date.now(),
            calendarLastCheckedAt: Date.now(),
            calendarSyncLastError: ''
          });
          const recoveredNotifications = processPendingNotificationJobs_(config, bookingId);
          return jsonOut({
            success: true,
            message: recoveredMeeting.meetingUrl
              ? 'Booking exists in Google Calendar and its Meet link is ready.'
              : 'Booking exists in Google Calendar, but a Meet link could not be created.',
            eventId: recoveredMeeting.eventId || existingEvent.getId(),
            meetingUrl: recoveredMeeting.meetingUrl || '',
            calendarInviteSent: false,
            notificationSent: recoveredNotifications.teacherSent === true,
            studentConfirmationSent: recoveredNotifications.studentSent === true,
            notificationError: recoveredNotifications.errors.join('; '),
          });
        }
        const hasConflict = bookingAccess.role === 'teacher'
          ? hasConflictingStudentLesson_(cal, start, end, '')
          : hasConflictingEvent_(getBusyCalendarIds_(config), start, end);
        if (hasConflict) {
          return jsonOut({
            success: false,
            message: 'That slot is no longer available. Please choose another time.'
          });
        }
        event = Calendar.Events.insert(
          eventResource,
          config.primaryCalendarId,
          {
            conferenceDataVersion: 1,
            sendUpdates: 'none'
          }
        );
      } finally {
        bookingLock.releaseLock();
      }
      const meetingUrl = event.hangoutLink ||
        (((event.conferenceData || {}).entryPoints || []).filter(function (entry) {
          return entry.entryPointType === 'video';
        })[0] || {}).uri || '';
      firestoreIamPatch_(config, 'bookings', bookingId, {
        googleCalendarEventId: event.iCalUID || event.id,
        meetingUrl: meetingUrl,
        calendarSynced: true,
        calendarSyncState: 'synced',
        calendarLastSyncedAt: Date.now(),
        calendarLastCheckedAt: Date.now(),
        calendarSyncLastError: ''
      });
      const notificationResult = processPendingNotificationJobs_(config, bookingId);
      return jsonOut({
        success: true,
        message: 'Booking added to Google Calendar.',
        eventId: event.iCalUID || event.id,
        meetingUrl: meetingUrl,
        calendarInviteSent: calendarInviteSent,
        calendarInviteError: calendarInviteError,
        notificationSent: notificationResult.teacherSent === true,
        studentConfirmationSent: notificationResult.studentSent === true,
        notificationError: notificationResult.errors.join('; '),
        studentConfirmationError: notificationResult.errors.join('; '),
      });
    }

    if (action === 'deleteBooking') {
      const eventId = req.eventId || '';
      const bookingId = req.bookingId || '';
      const slot = Number(req.slot || 0);
      const timeZone = req.timeZone || config.defaultTimeZone;
      const teacherEmail = normalizeEmail_(config.notificationEmail);
      let name = req.name || 'Student';
      let email = req.email || '';
      let phone = req.phone || '';
      let notes = req.notes || '';
      const canceledBy = req.canceledBy || 'Student';
      if (!eventId && !bookingId) {
        return jsonOut({ success: false, message: 'Missing Google Calendar event ID or booking ID.' });
      }
      const bookingAccess = requireBookingCaller_(config, req.authToken, bookingId, slot);
      name = fsString_(bookingAccess.booking, 'name') || name;
      email = fsString_(bookingAccess.booking, 'email') || email;
      phone = fsString_(bookingAccess.booking, 'phone') || phone;
      notes = fsString_(bookingAccess.booking, 'notes') || notes;
      const cal = CalendarApp.getCalendarById(config.primaryCalendarId);
      if (!cal) {
        return jsonOut({ success: false, message: 'Primary calendar not found.' });
      }
      var event = null;
      var alreadyDeleted = false;
      var ignoredError = '';
      try {
        event = findBookingEvent_(cal, eventId, bookingId, slot);
      } catch (eventLookupErr) {
        alreadyDeleted = true;
        ignoredError = eventLookupErr && eventLookupErr.message ? eventLookupErr.message : String(eventLookupErr);
      }
      if (!event) {
        alreadyDeleted = true;
      } else {
        try {
          event.deleteEvent();
        } catch (deleteErr) {
          alreadyDeleted = true;
          ignoredError = deleteErr && deleteErr.message ? deleteErr.message : String(deleteErr);
        }
      }
      const cancellationNotifications = processPendingNotificationJobs_(config, bookingId);
      return jsonOut({
        success: true,
        message: alreadyDeleted ? 'Calendar event was already removed.' : 'Calendar event deleted.',
        alreadyDeleted: alreadyDeleted,
        ignoredError: ignoredError,
        cancellationNotificationSent: cancellationNotifications.teacherSent === true || cancellationNotifications.studentSent === true,
        cancellationNotificationError: cancellationNotifications.errors.join('; ')
      });
    }

    if (action === 'rescheduleBooking') {
      const bookingId = req.bookingId || '';
      const eventId = req.eventId || '';
      const oldSlot = Number(req.oldSlot || 0);
      const newSlot = Number(req.newSlot || 0);
      const requestedDurationMinutes = Number(req.durationMinutes || 0);
      if (!bookingId || !oldSlot || !newSlot || newSlot <= Date.now()) {
        return jsonOut({ success: false, message: 'Invalid reschedule request.' });
      }
      const bookingAccess = requireBookingCaller_(config, req.authToken, bookingId, 0);
      enforceCallerRateLimit_(
        bookingAccess.caller,
        'rescheduleBooking',
        bookingAccess.role === 'teacher' ? 120 : 12,
        3600
      );
      const cal = CalendarApp.getCalendarById(config.primaryCalendarId);
      if (!cal) {
        return jsonOut({ success: false, message: 'Primary calendar not found.' });
      }
      const event = findBookingEvent_(cal, eventId, bookingId, oldSlot);
      if (!event) {
        return jsonOut({ success: false, message: 'Calendar event was not found.' });
      }
      const durationMs = requestedDurationMinutes
        ? Math.max(15, Math.min(240, requestedDurationMinutes)) * 60 * 1000
        : Math.max(
            15 * 60 * 1000,
            event.getEndTime().getTime() - event.getStartTime().getTime()
          );
      const newStart = new Date(newSlot);
      const newEnd = new Date(newSlot + durationMs);
      const eventLock = LockService.getScriptLock();
      eventLock.waitLock(20000);
      try {
        const hasConflict = bookingAccess.role === 'teacher'
          ? hasConflictingStudentLesson_(cal, newStart, newEnd, event.getId())
          : hasConflictingEventExcept_(
            getBusyCalendarIds_(config),
            newStart,
            newEnd,
            event.getId()
          );
        if (hasConflict) {
          return jsonOut({
            success: false,
            message: 'That slot is no longer available. Please choose another time.'
          });
        }
        event.setTime(newStart, newEnd);
      } finally {
        eventLock.releaseLock();
      }
      let meetingUrl = '';
      try {
        meetingUrl = event.getHangoutLink() || '';
      } catch (hangoutErr) {}
      return jsonOut({
        success: true,
        message: 'Google Calendar event rescheduled.',
        eventId: event.getId(),
        meetingUrl: meetingUrl,
        studentNotificationSent: false,
      });
    }

    if (action === 'installReminderTrigger') {
      requireTeacherCaller_(config, req.authToken);
      return jsonOut(installLessonReminderTrigger());
    }

    if (action === 'getReminderTriggerStatus') {
      requireTeacherCaller_(config, req.authToken);
      return jsonOut(getLessonReminderTriggerStatus_());
    }

    if (action === 'sendReminderCheck') {
      requireTeacherCaller_(config, req.authToken);
      return jsonOut(sendUpcomingLessonReminders());
    }

    return jsonOut({ success: false, message: 'Unknown action.' });
  } catch (err) {
    return jsonOut({ success: false, message: err.message || String(err) });
  }
}
