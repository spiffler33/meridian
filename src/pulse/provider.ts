/** One device preference for all Pulse AI. No sync, no key copying, no failover on request errors. */
import { getMeta, setMeta } from '../lib/db';

export type PulseAI = 'openai' | 'claude';
export type Selection = PulseAI | 'off';
export type PulseSetup = { openai: boolean; claude: boolean; active: Selection; paused: boolean; resume: PulseAI };
const CHOICE = 'pulse:provider';

export async function choosePulseAI(value: Selection): Promise<void> {
  if (value === 'off' && (await pulseSetup()).active === 'claude') {
    return setMeta(CHOICE, 'paused:claude');
  }
  return setMeta(CHOICE, value);
}

export async function pulseSetup(): Promise<PulseSetup> {
  const [voice, text, preference] = await Promise.all([
    getMeta<unknown>('openaiApiKey'), getMeta<unknown>('claudeApiKey'), getMeta<unknown>(CHOICE),
  ]);
  const openai = typeof voice === 'string' && voice.trim().length > 0;
  const claude = typeof text === 'string' && text.trim().length > 0;
  const paused = preference === 'off' || preference === 'paused:claude';
  // The old settings could point to two different companies at once. Prefer
  // the only voice-capable choice until the owner makes a unified choice.
  const preferClaude = preference === 'claude' || preference === 'paused:claude';
  const resume = claude && (!openai || preferClaude) ? 'claude' : 'openai';
  const active = paused || (!openai && !claude) ? 'off' : resume;
  return { openai, claude, active, paused, resume };
}
