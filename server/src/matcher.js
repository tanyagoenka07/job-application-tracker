import { config } from './config.js';
import { matchWithAi } from './ai.js';
import { matchByKeywords } from './keywordMatcher.js';
import { fixedByChanges, scoreOf } from '../../shared/scoring.js';

export async function analyse(resumeText, jobDescription) {
  let result;
  let engine = 'keywords';
  let notice = '';
  if (config.ai.enabled) {
    try {
      result = await matchWithAi(resumeText, jobDescription);
      engine = 'ai';
    } catch (err) {
      console.error('AI matching failed:', err.message);
      notice = 'AI matching was not available, so this result compares skill names only. Try again in a few minutes.';
    }
  }
  result ??= matchByKeywords(resumeText, jobDescription);
  const { requirements, changes } = result;
  return {
    ...result,
    engine,
    notice,
    score: scoreOf(requirements),
    potentialScore: scoreOf(requirements, fixedByChanges(requirements, changes)),
  };
}
