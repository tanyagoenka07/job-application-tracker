/**
 * Turns one email into { status, company, role, source, confident } or null when
 * it is not about an application. Pure text rules: no network, no AI.
 */

/** Senders that carry other companies' mail, so the sender name is not the employer. */
const PLATFORMS = [
  [/linkedin\.com$/, 'LinkedIn'],
  [/naukri\.com$/, 'Naukri'],
  [/indeed(email)?\.com$/, 'Indeed'],
  [/internshala\.com$/, 'Internshala'],
  [/unstop\.(com|events|email)$/, 'Unstop'],
  [/wellfound\.com$|angel\.co$/, 'Wellfound'],
  [/instahyre\.com$/, 'Instahyre'],
  [/cutshort\.io$/, 'Cutshort'],
  [/hirist\.(com|tech)$/, 'Hirist'],
  [/foundit\.(in|com)$|monsterindia\.com$/, 'Foundit'],
  [/glassdoor\.com$/, 'Glassdoor'],
  [/greenhouse(-mail)?\.io$/, 'Company site'],
  [/(hire\.)?lever\.co$/, 'Company site'],
  [/myworkday(jobs)?\.com$|workday\.com$/, 'Company site'],
  [/ashbyhq\.com$|smartrecruiters\.com$|icims\.com$|successfactors\.(com|eu)$|taleo\.net$|jobvite\.com$|workablemail\.com$|workable\.com$|bamboohr\.com$|zohorecruit\.(com|in)$|keka\.com$|darwinbox\.(in|com)$|freshteam\.com$|recruitee\.com$|teamtailor(-mail)?\.com$|oraclecloud\.com$/, 'Company site'],
  [/hackerrank(forwork)?\.com$|hackerearth\.com$|codility\.com$|mettl\.(com|in)$|codesignal\.com$|testgorilla\.com$|hirevue\.com$|calendly\.com$/, ''],
];
const FREEMAIL = /^(gmail|googlemail|outlook|hotmail|yahoo|icloud|proton(mail)?|rediffmail|live)\./;

const NOT_JOBS = [
  /\b(loan|credit card|debit card|visa|passport|insurance|admission|scholarship|rental|mortgage|demat|oauth|patent)\s+(application|request)/i,
  /\b(application|applied|applying)\s+(for|to)\s+(a|an|your|the)?\s*([\w-]+\s+)?(loan|credit card|visa|passport|insurance|scholarship|admission|account)\b/i,
];
const JOB_ADS = [
  /\b(job alert|jobs? (you may|you might|for you|matching|recommend)|recommended jobs?|new jobs?|jobs? similar|similar jobs?|top job picks|jobs? near)\b/i,
  /\b(is|are) (actively )?(hiring|recruiting)\b/i,
  /\b(invit(es?|ed|ation)( you)? to apply|apply (now|today|before)|don'?t miss|last (day|date|chance) to apply|be (among )?the first)\b/i,
  /\b(your|the) (application|profile) (tips|insights)|improve your (application|profile|resume)\b/i,
];

const STATUS_RULES = [
  ['rejected', [
    /\b(not|won'?t|unable to|cannot|can'?t) (be )?(mov(e|ing)|proceed(ing)?|progress(ing)?|tak(e|ing)|go(ing)?) (you |your \w+ |ahead |forward |further|with )/i,
    /\b(decided|chosen|elected) (not )?to (not )?(move|proceed|pursue|go|progress)\b[^.]{0,40}\b(other|another|different)\b/i,
    /\bdecided not to\b/i,
    /\b(regret to (inform|let)|(have|has|was|were|been) not (been )?(selected|shortlisted|successful)|not (selected|shortlisted) for)\b/i,
    /\b(position|role) has (already )?been (filled|closed)\b/i,
    /\b(pursue|moving forward with|proceed(ing)? with|selected) other (candidates|applicants)\b/i,
    /\bno longer (being considered|under consideration)\b/i,
  ]],
  ['offer', [
    /\b(offer letter|letter of (offer|intent)|(pleased|happy|excited|delighted|thrilled) to (offer|extend)|extend(ing)? (you )?an? (job |employment )?offer|(job|employment) offer)\b/i,
  ]],
  ['interview', [
    /\b(schedul\w*|invit\w*|book|confirm\w*|arrang\w*|set up|reschedul\w*)\b[^.]{0,60}\b(interview|call with|chat with|conversation with)\b/i,
    /\binterview\b[^.]{0,40}\b(schedul\w*|invit\w*|confirm\w*|slot|link|details|round)\b/i,
    /\b(technical|hr|managerial|final|first|second|telephonic|virtual|phone)( round| phone| video)? interview\b/i,
    /\bshortlisted for (the |an? )?([\w-]+ )?interview\b/i,
  ]],
  ['assessment', [
    /\b(online|coding|technical|skill|aptitude|hiring) (test|assessment|challenge|round)\b/i,
    /\b(complete|take|start|invit\w+|link)\b[^.]{0,40}\b(assessment|test|coding challenge|assignment)\b/i,
    /\btake[- ]home\b/i,
    /\byou have been (short-?listed|invited to (a |the )?(test|assessment))\b/i,
  ]],
  ['applied', [
    /\bthank(s| you)( so much| very much)? for (applying|your (recent )?(job )?application|submitting your|your interest in)\b/i,
    /\b(your )?application (was|has been|is|have been)?\s*(successfully )?(sent|submitted|received|complete)\b/i,
    /\b(successfully applied|you(’|'|ha)?(ve)? (successfully )?applied (to|for)|you applied)\b/i,
    /\b(we|we've|we’ve|we have) (successfully )?received your (job )?(application|resume|cv)\b/i,
    /\bindeed application:/i,
    /\bapplication (confirmation|received|acknowledg\w+)\b/i,
    /\byour application (to|for|was viewed)\b/i,
  ]],
];

/** "If shortlisted, we will invite you to an interview" is not an interview. */
const CONDITIONAL = /\b(if|should|may|might|in case|once|whether|next steps? (may|could|will) include|only (shortlisted|those))\b/i;

const clean = (s = '') => s
  .replace(/[\u00ad\u034f\u200b-\u200f\u2060\ufeff]/g, '')
  .replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/[ \t\u00a0]+/g, ' ')
  .replace(/ *\n */g, '\n')
  .trim();

export function parseAddress(header = '') {
  const m = header.match(/^\s*"?(.*?)"?\s*<([^>]+)>/);
  const address = (m ? m[2] : header).trim().toLowerCase();
  return { name: m ? m[1].trim() : '', address, domain: address.split('@')[1] || '' };
}

const platformOf = (domain) => PLATFORMS.find(([re]) => re.test(domain));

function statusOf(subject, body) {
  const sentences = body.split(/(?<=[.!?])\s+|\n+/).filter((s) => s.trim() && !CONDITIONAL.test(s));
  const firm = sentences.join('\n').slice(0, 6000);
  const hit = (text) => STATUS_RULES.find(([, rules]) => rules.some((re) => re.test(text)))?.[0];
  const fromSubject = CONDITIONAL.test(subject) ? undefined : hit(subject);
  const fromBody = hit(firm);
  // A rejection is usually only stated in the body, under a neutral subject.
  if (fromBody === 'rejected') return 'rejected';
  if (fromSubject && fromSubject !== 'applied') return fromSubject;
  // "Thank you for applying" mail often describes later rounds, so trust the subject there.
  if (/thank(s| you) for (applying|your (job )?application)|application (was sent|received|submitted)|indeed application/i.test(subject)) return 'applied';
  return fromBody || fromSubject;
}

const STOP = String.raw`(?=\s*(?:[.!,;:|\n(\[]|$|\s[-–—]\s|\s(?:has|have|was|were|is|are|and we|and will|for the|via|through|on (?:linkedin|naukri|indeed)|we|our|your|as an?|in response|team (?:has|will|is)|careers?\b)))`;
const COMPANY = String.raw`(?<company>[A-Z0-9][^\n]{0,60}?)`;
const ROLE = String.raw`(?<role>(?:[^\n.!?]|\.(?=\S)){2,90}?)`;
const KIND = String.raw`(?:\s+(?:role|position|internship|job|opening|vacancy|opportunity|profile))?`;
const AT = String.raw`\s+(?:at|with|@)\s+`;
const re = (s) => new RegExp(s, 'mu');

const DETAIL_RULES = [
  re(String.raw`[Aa]pplication was (?:sent to|viewed by) ${COMPANY}${STOP}`),
  re(String.raw`(?:[Yy]our application|[Aa]pplication|[Aa]pplied|[Aa]pplying|[Ii]nterest(?:ed)?|[Ii]nterview|[Aa]ssessment|[Tt]est|[Ss]hortlisted|[Ss]elected|[Cc]onsidered|[Cc]onsideration)(?: successfully)? (?:to|for|in|as)(?: the| our| an?)?(?: (?:role|position|post|job) (?:of|as))? ${ROLE}${KIND}${AT}${COMPANY}${STOP}`),
  re(String.raw`(?:offer you|offer (?:letter )?for)(?: the)?(?: (?:role|position) of)? ${ROLE}${KIND}${AT}${COMPANY}${STOP}`),
  re(String.raw`(?:the |our |of )${ROLE} (?:role|position|internship|opening)${AT}${COMPANY}${STOP}`),
  re(String.raw`(?:[Aa]pplying|[Aa]pplied|[Aa]pplication|[Ii]nterest) (?:to|at|with|in)(?: joining| working (?:at|with))? ${COMPANY}${STOP}`),
  re(String.raw`(?:items were sent to|interview with|interviewing (?:at|with)|assessment (?:from|by|for)|test (?:from|by)|offer from|career (?:at|with)|joining) ${COMPANY}${STOP}`),
];
const ROLE_RULES = [
  re(String.raw`[Ii]ndeed [Aa]pplication: (?<role>[^\n]{2,90})$`),
  re(String.raw`(?:role|position|post) of (?:an? |the )?${ROLE}(?=\s*(?:[.,!;\n(]|$|\sat\s|\swith\s|\sand\s))`),
  re(String.raw`(?:for|to) (?:the |our |an? )?${ROLE} (?:role|position|internship|opening|job)\b`),
  re(String.raw`(?:[Aa]pplication|[Aa]pplied|[Aa]pplying) for (?:the )?(?:position |role |post )?(?:of )?${ROLE}(?=\s*(?:[.,!;|\n(]|$|\s[-–—]\s))`),
  re(String.raw`^(?:Job [Tt]itle|Position|Role|Job)\s*[:\-–]\s*(?<role>[^\n]{2,90})$`),
];
const BAD_COMPANY = /^(us|the|our|your|this|a|an|you|we|it|any|all|team|company|position|role|job|opportunity|linkedin|naukri|indeed|internshala|unstop|glassdoor|wellfound)\b\.?$/i;
const BAD_ROLE = /^(the|this|a|our|your|us|you|it|job|role|position|open|above|following|mentioned|same|next|opportunity|consideration|applying|review)$|\b(thank|review|your application|we |you )\b/i;

function tidyCompany(value = '') {
  const c = value.trim().replace(/^the\s+/i, '').replace(/['"]/g, '').replace(/[\s,.:;-]+$/, '')
    .replace(/,?\s+(pvt|private)$/i, '');
  return c.length > 1 && c.length <= 60 && !BAD_COMPANY.test(c) ? c : '';
}
function tidyRole(value = '') {
  const r = value.trim()
    .replace(/^.*\bfor (the|our|an?) /i, '')
    .replace(/^(the|our|an?)\s+/i, '')
    .replace(/^(position|role|post) (of|for|as) /i, '')
    .replace(/['"]/g, '')
    .replace(/\s+(role|position|opening|vacancy)$/i, '')
    .replace(/[\s,.:;-]+$/, '');
  return r.length > 1 && r.length <= 90 && !BAD_ROLE.test(r) ? r : '';
}

function companyFromSender({ name, address, domain }) {
  const local = address.split('@')[0] || '';
  const label = name
    .replace(/\b(via|from|at|on) (greenhouse|lever|workday|linkedin|ashby|smartrecruiters).*$/i, '')
    .replace(/^.+\s(?:from|at|@)\s+/i, '')
    .replace(/\b(careers?|recruit(ing|ment|er)s?|talent( acquisition)?|hiring|hr|human resources|jobs?|team|no-?reply|do not reply|notifications?|workday|people( ops)?|university)\b/gi, ' ')
    .replace(/[|\-–_,@]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (platformOf(domain)) {
    // Workday uses acme@myworkday.com
    if (/workday/.test(domain) && !/no-?reply|notif/.test(local)) return tidyCompany(label) || capitalise(local);
    return /greenhouse|lever|ashby|smartrecruiters|workable|teamtailor/.test(domain) ? tidyCompany(label) : '';
  }
  if (FREEMAIL.test(domain)) return '';
  const parts = domain.split('.');
  const sld = parts.at(-2)?.length <= 3 && parts.length > 2 ? parts.at(-3) : parts.at(-2);
  // Prefer the display name only when it matches the domain; otherwise it is probably a person.
  const squashed = label.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (label && sld && (squashed.includes(sld) || sld.includes(squashed))) return tidyCompany(label);
  return capitalise(sld);
}
const capitalise = (s = '') => (s ? s[0].toUpperCase() + s.slice(1) : '');

/** LinkedIn lists role, then "Company · Location", under the headline. */
function linkedInDetails(body) {
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const i = lines.findIndex((l, n) => n > 0 && /^[^·]{2,60} · [^·]{2,80}$/.test(l) && !/https?:|alumni|connection|applicant/i.test(l));
  if (i < 1) return {};
  const [company, location] = lines[i].split(' · ');
  return { role: tidyRole(lines[i - 1]), company: tidyCompany(company), location: location.replace(/\s*\((on-site|hybrid|remote)\)/i, ' ($1)').trim() };
}

export function parseEmail({ from = '', to = '', subject = '', text = '', sent = false }) {
  subject = clean(subject);
  // Drop quoted replies, so an old message below a new one is not read again.
  const body = clean(text).split(/\n(?:On .{5,120} wrote:|-{2,} ?(?:Original|Forwarded) [Mm]essage)/)[0];
  const both = `${subject}\n${body}`;
  const sender = parseAddress(from);

  if (NOT_JOBS.some((r) => r.test(both.slice(0, 1500)))) return null;

  if (sent) return parseSent({ to: parseAddress(to), subject });

  const status = statusOf(subject, body);
  if (!status) return null;
  if (JOB_ADS.some((r) => r.test(subject))) return null;

  const platform = platformOf(sender.domain);
  const linkedin = /linkedin/.test(sender.domain) ? linkedInDetails(body) : {};
  let company = '';
  let role = linkedin.role || '';
  let stated = false;
  for (const source of [subject, body.slice(0, 3000)]) {
    for (const rule of DETAIL_RULES) {
      const g = source.match(rule)?.groups;
      if (!g) continue;
      const c = tidyCompany(g.company);
      const r = tidyRole(g.role);
      if (!company && c) { company = c; stated = true; }
      if (!role && r) role = r;
    }
    for (const rule of ROLE_RULES) role ||= tidyRole(source.match(rule)?.groups?.role);
  }
  company ||= linkedin.company || companyFromSender(sender);

  // A generic "assessment" or "interview" mail must also look like hiring, not a class or a doctor.
  const hiring = Boolean(platform) || status === 'applied' || status === 'rejected' || Boolean(company && role)
    || /\b(candidate|recruit|hiring|position|role|job|career|talent|resume|cv|application|employment|joining)\b/i.test(both);
  if (!hiring || (!company && !role)) return null;
  // "Thank you for your interest in …" alone is common in marketing mail.
  if (status === 'applied' && !platform && !/\b(appl(y|ied|ying|ication)|resume|cv)\b/i.test(both)) return null;

  return {
    status,
    company: company || 'Unknown company',
    role,
    location: linkedin.location || '',
    source: platform ? platform[1] : 'Company site',
    confident: Boolean(company && role && (stated || platform)),
  };
}

/** A resume you emailed to someone directly, such as "Application for SDE role". */
function parseSent({ to, subject }) {
  if (/^(re|fwd?):/i.test(subject)) return null;
  if (!/\b(application|applying|resume|cv)\b/i.test(subject) || platformOf(to.domain)) return null;
  const role = ROLE_RULES.reduce((r, rule) => r || tidyRole(subject.match(rule)?.groups?.role), '');
  const at = DETAIL_RULES.reduce((c, rule) => c || tidyCompany(subject.match(rule)?.groups?.company), '');
  const company = at || companyFromSender({ ...to, name: '' });
  if (!company) return null;
  return { status: 'applied', company, role, location: '', source: 'Email', confident: Boolean(at && role) };
}
