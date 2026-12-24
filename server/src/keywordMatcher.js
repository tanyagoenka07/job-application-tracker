import { SKILLS, findSkills } from './skills.js';

const NICE = /\b(nice to have|good to have|preferred|prefer|bonus|a plus|is a plus|plus|desirable|advantage|optional)\b/i;
const NICE_HEADING = /^(nice|good|bonus|preferred|desirable|optional|brownie|plus)\b.{0,40}$/i;
const HEADING = /^[^.]{2,60}:?$/;
const BASIC = /\(\s*(basic|beginner|familiar|learning)\s*\)/i;
const SKILL_SECTION = /^(technical |key |core )?(skills|technologies|tech stack|tools)\b/i;
const SECTION = /^(summary|profile|objective|education|experience|work experience|internships?|projects?|achievements?|certifications?|(technical |key |core )?skills|technologies|tech stack|positions? of responsibility|activities)\b.{0,40}$/i;

/** Splits the resume into its skills list and everything that shows skills in use. */
function sections(text) {
  let inSkills = false;
  const list = [];
  const proof = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    if (SECTION.test(line)) { inSkills = SKILL_SECTION.test(line); continue; }
    (inSkills ? list : proof).push(line);
  }
  return { list, proof };
}

function importanceBySkill(jobDescription) {
  const found = new Map();
  let niceBlock = false;
  for (const raw of jobDescription.split('\n')) {
    const line = raw.replace(/^[\s•*\-–·\d.)]+/, '').trim();
    if (!line) continue;
    if (NICE_HEADING.test(line)) niceBlock = true;
    else if (HEADING.test(line) && line.endsWith(':')) niceBlock = false;
    for (const part of line.split(/(?<=[.;])\s+/)) {
      const nice = niceBlock || NICE.test(part);
      for (const s of findSkills(part)) {
        if (!nice || !found.has(s.name)) found.set(s.name, nice ? 'nice' : 'must');
      }
    }
  }
  return found;
}

/** Compares a resume with a job description by skill names. Free, instant and offline. */
export function matchByKeywords(resumeText, jobDescription) {
  const { list, proof } = sections(resumeText);
  const requirements = [];
  const changes = [];
  const listed = list.join('\n');
  const inUse = proof.join('\n');

  for (const [name, importance] of importanceBySkill(jobDescription)) {
    const skill = SKILLS.find((s) => s.name === name);
    const used = proof.find((l) => skill.pattern.test(l));
    const entry = listed.match(skill.pattern);
    const basic = entry && BASIC.test(listed.slice(entry.index, entry.index + entry[0].length + 14));
    const related = skill.related.find((r) => {
      const other = SKILLS.find((s) => s.name === r)?.pattern;
      return other && (other.test(listed) || other.test(inUse));
    });
    const index = requirements.length;

    if (used) {
      requirements.push({ text: name, importance, status: 'met', evidence: used.replace(/^[•*\-–\s]+/, '').slice(0, 200) });
      if (listed && !entry) {
        changes.push({
          section: 'Skills', before: '', after: `Add ${name} to your skills list`,
          why: `Your resume shows ${name} in use, but your skills list leaves it out. Automatic filters often read that list first.`,
          requirements: [index],
        });
      }
    } else if (entry) {
      requirements.push({ text: name, importance, status: 'partial', evidence: basic ? `Listed as basic in your skills` : 'Only in your skills list' });
      changes.push({
        section: 'Experience or projects', before: '', after: `Name ${name} in a bullet about work where you used it`,
        why: `${name} is in your skills list, but no bullet shows you using it.`,
        requirements: [index],
      });
    } else if (related) {
      requirements.push({ text: name, importance, status: 'partial', evidence: `You have ${related}, which is related` });
    } else {
      requirements.push({ text: name, importance, status: 'missing', evidence: '' });
    }
  }
  return { requirements, changes, ...guessTitle(jobDescription), summary: '' };
}

function guessTitle(jd) {
  const get = (re) => jd.match(re)?.[1]?.trim().slice(0, 90) || '';
  return {
    company: get(/^(?:company|company name|organi[sz]ation)\s*[:\-–]\s*(.+)$/im) || get(/^about ((?!us\b|the\b|you\b|this\b)[A-Z][\w&. ]{1,40})$/m),
    role: get(/^(?:job title|role|position|title|designation)\s*[:\-–]\s*(.+)$/im),
  };
}
