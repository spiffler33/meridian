/** A single picker above device-local keys. Stored secrets never enter a rendered field. */
import { useEffect, useState } from 'react';
import { choosePulseAI, pulseSetup } from './provider';
import type { PulseAI, PulseSetup, Selection } from './provider';
import { clearVoiceKey, loadVoiceKey, saveVoiceKey } from './voiceKey';
import { clearApiKey, saveApiKey } from '../services/claude';
import { checkKey } from '../lib/openai';
import { openai } from '../services/interpretationOpenAI';
import { interpreter as claude } from '../services/interpretationClaude';
import { chosenInterpreter, relay } from '../services/interpretationProviders';

const labels = { openai: 'OpenAI', claude: 'Claude', off: 'Off' };
const choices: PulseAI[] = ['openai', 'claude'];
const store = { openai: saveVoiceKey, claude: saveApiKey };
const remove = { openai: clearVoiceKey, claude: clearApiKey };

async function verify(id: PulseAI) {
  if (id === 'openai') {
    const result = await checkKey(await loadVoiceKey());
    if (result !== 'ok') return result === 'refused' ? 'OpenAI did not accept the key.' :
      result === 'no-model' ? 'This key cannot access transcription.' : 'Could not check the voice key right now.';
  }
  const result = await (id === 'openai' ? openai : claude).check?.();
  if (result === 'ok') return labels[id] + ' accepted the key. No recording or note was sent.';
  if (result === 'refused') return labels[id] + ' did not accept the key.';
  if (result === 'absent') return 'The note model is unavailable for this key.';
  return 'Could not verify note access right now.';
}

export function CaptureSettings({ onSummary }: { onSummary?: (line: string) => void } = {}) {
  const [state, setState] = useState<PulseSetup | null>(null);
  const [hasRelay, setRelay] = useState(false);
  const [editing, edit] = useState<PulseAI | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, say] = useState('');
  const [deleting, confirm] = useState<PulseAI | null>(null);

  useEffect(() => {
    let live = true;
    const refresh = () => {
      Promise.all([pulseSetup(), chosenInterpreter()]).then(([setup, selected]) => {
        if (live) { setState(setup); setRelay(selected === relay); }
      }, () => { if (live) say('Could not read keys on this device. Reopen Settings.'); });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => { live = false; window.removeEventListener('focus', refresh); };
  }, []);

  const summary = state?.active === 'openai' ? 'OpenAI · Voice and notes' :
    state?.active === 'claude' ? 'Claude · Text only' :
    state?.paused ? 'AI paused' : hasRelay ? 'Connected note service' : 'No key saved';
  useEffect(() => { if (state) onSummary?.(summary); }, [onSummary, state, summary]);

  if (!state) return <p role="status" className="lk-small">{message || 'Reading settings…'}</p>;
  const { openai: haveVoice, claude: haveText, active, paused } = state;
  const both = haveVoice && haveText;
  const change = async (work: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    say('');
    try {
      const result = await work();
      const [setup, chosen] = await Promise.all([pulseSetup(), chosenInterpreter()]);
      setState(setup);
      setRelay(chosen === relay);
      setDraft('');
      edit(null);
      confirm(null);
      say(result);
    } catch {
      say('Could not finish that on this device. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const pick = (id: Selection) => void change(async () => {
    await choosePulseAI(id);
    return '';
  });
  return (
    <div className="pulse-settings">
      <p className="lk-text" aria-live="polite"><strong>{summary}</strong></p>
      {both && (
        <fieldset disabled={busy} className="pulse-pick" aria-label="Use for Pulse">
          {choices.map(id => (
            <label key={id}>
              <input type="radio" name="pulse-provider" checked={active === id} onChange={() => pick(id)} />
              {labels[id]}
            </label>
          ))}
        </fieldset>
      )}
      <p className="lk-small">
        {active === 'openai' ? 'OpenAI transcribes when you stop and reads the note when you save.' :
         active === 'claude' ? 'Claude reads saved text. ' + (haveVoice ? 'Choose OpenAI for voice.' : 'Add an OpenAI key for voice.') :
         paused ? 'You can still save notes by hand.' :
         hasRelay ? 'Your previously connected service reads saved text.' : 'Add one key to start. OpenAI supports voice and text.'}
      </p>
      <details className="pulse-keys" open={(!haveVoice && !haveText && !hasRelay) || undefined}>
        <summary>Manage keys</summary>
        <p className="lk-small">Keys stay on this device. With one key Pulse uses it automatically. With both, choose above. API charges may apply.</p>
        <p className="lk-small">The selected service receives saved words, the time, and relevant goal and morning labels. Only OpenAI receives audio, when selected.</p>
        {choices.map(id => (
          <div className="pulse-key" key={id}>
            <strong>{labels[id]}{state[id] ? ' · Saved' : ''}</strong>
            {editing === id ? (
              <form onSubmit={event => {
                event.preventDefault();
                if (!draft.trim()) return;
                void change(async () => {
                  await store[id](draft.trim());
                  return labels[id] + ' key saved on this device.';
                });
              }}>
                <input type="password" className="lk-field" value={draft} aria-label={labels[id] + ' API key'}
                  onChange={event => setDraft(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
                <button className="lk-link" disabled={busy || !draft.trim()} type="submit">Save key</button>
                <button className="lk-link" disabled={busy} type="button" onClick={() => { edit(null); setDraft(''); }}>Cancel</button>
              </form>
            ) : (
              <div>
                <button className="lk-link" disabled={busy} type="button" aria-label={(state[id] ? 'Replace ' : 'Add ') + labels[id] + ' key'}
                  onClick={() => { edit(id); setDraft(''); confirm(null); say(''); }}>{state[id] ? 'Replace' : 'Add key'}</button>
                {state[id] && <>
                  <button type="button" className="lk-link" disabled={busy} aria-label={'Check ' + labels[id] + ' key'}
                    onClick={() => void change(() => verify(id))}>Check</button>
                  <button type="button" className="lk-link" disabled={busy}
                    aria-label={(deleting === id ? 'Confirm removal of ' : 'Remove ') + labels[id] + ' key'}
                    onClick={() => {
                      if (deleting !== id) { confirm(id); say(''); return; }
                      void change(async () => { await remove[id](); return labels[id] + ' key removed.'; });
                    }}>{deleting === id ? 'Confirm removal' : 'Remove'}</button>
                  {deleting === id && <button type="button" className="lk-link" disabled={busy} onClick={() => confirm(null)}>Cancel</button>}
                </>}
              </div>
            )}
          </div>
        ))}
        {(haveVoice || haveText || hasRelay) && <button className="lk-link" type="button" disabled={busy}
          onClick={() => pick(paused ? state.resume : 'off')}>{paused ? 'Resume Pulse AI' : 'Pause Pulse AI'}</button>}
      </details>
      {message && <p className="lk-small" role="status">{message}</p>}
    </div>
  );
}
