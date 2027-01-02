/** The one choice capture asks for, and the facts that go with it. */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/sync', () => ({ scheduleFlush: vi.fn() }));

const device = vi.hoisted(() => ({ refuses: false }));
vi.mock('../lib/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/db')>();
  return {
    ...actual,
    setMeta: async (...args: Parameters<typeof actual.setMeta>) => {
      if (device.refuses) throw new Error('the device is full');
      return actual.setMeta(...args);
    },
  };
});

import { closeDb, getMeta, outboxSize, setMeta } from '../lib/db';
import { resetSession } from '../lib/entities';
import { CaptureSettings } from './CaptureSettings';
import { FakeRecogniser, installMicrophone, installRecogniser } from './fakes';
import type { Microphone } from './fakes';
import { chosenProvider } from './settings';
import { pulseSetup, choosePulseAI } from './provider';
import { chosenInterpreter } from '../services/interpretationProviders';
import { saveApiKey } from '../services/claude';
import { none, openaiSpeech } from './transcription';
import { loadVoiceKey, saveVoiceKey } from './voiceKey';

let remove: () => void = () => undefined;
let microphone: Microphone;

beforeEach(() => {
  device.refuses = false;
  resetSession();
  remove = installRecogniser();
  microphone = installMicrophone();
});

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  remove();
  microphone.uninstall();
  resetSession();
  await closeDb();
  for (const name of ['meridian', 'meridian-capture']) {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error ?? new Error('deleteDatabase failed'));
      request.onblocked = () => reject(new Error('deleteDatabase was blocked: a test leaked a connection'));
    });
  }
});

const voice = 'synthetic-openai';
const text = 'synthetic-claude';
const tap = (name: string) => fireEvent.click(screen.getByRole('button',{ name }));
const manage = () => fireEvent.click(screen.getByText('Manage keys'));
describe('a single device choice', () => {
  it.each([
    [false,false,'off'],[true,false,'openai'],[false,true,'claude'],[true,true,'openai'],
  ] as const)('OpenAI %s, Claude %s → %s', async (a,b,expected) => {
    if(a) await saveVoiceKey(voice);
    if(b) await saveApiKey(text);
    await setMeta('pulse:interpreter','claude');
    await setMeta('pulse:transcription','browser-speech');
    expect((await pulseSetup()).active).toBe(expected);
    expect((await chosenInterpreter()).id).toBe(expected==='off'?'none':expected);
    expect(await chosenProvider()).toBe(a ? openaiSpeech : none);
    expect(FakeRecogniser.made).toHaveLength(0);
  });
  it('uses a saved key immediately without exposing it on screen or contacting anyone', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch',fetch);
    await saveVoiceKey(voice);
    render(<CaptureSettings/>);
    await screen.findByText('OpenAI · Voice and notes');
    expect(screen.queryByRole('radio')).toBeNull();
    manage();
    expect(screen.queryByDisplayValue(voice)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(await outboxSize()).toBe(0);
  });
  it('one key needs no picker, adding a second gives exactly one and removal selects the survivor',async () => {
    await saveVoiceKey(voice);
    render(<CaptureSettings/>);
    await screen.findByText('OpenAI · Voice and notes');
    manage();
    tap('Add Claude key');
    const input=screen.getByLabelText('Claude API key');
    expect(input).toHaveAttribute('type','password');
    fireEvent.change(input,{target:{value:'  '+text+'  '}});
    tap('Save key');
    expect(await screen.findAllByRole('radio')).toHaveLength(2);
    expect(await getMeta('claudeApiKey')).toBe(text);
    fireEvent.click(screen.getByRole('radio',{name:'Claude'}));
    await screen.findByText('Claude · Text only');
    expect(await chosenProvider()).toBe(none);
    expect((await chosenInterpreter()).id).toBe('claude');
    tap('Pause Pulse AI');
    await screen.findByText('AI paused');
    tap('Resume Pulse AI');
    await screen.findByText('Claude · Text only');
    cleanup();
    render(<CaptureSettings/>);
    await screen.findByText('Claude · Text only');
    manage();
    tap('Remove Claude key');
    expect((await pulseSetup()).active).toBe('claude');
    tap('Confirm removal of Claude key');
    await screen.findByText('OpenAI · Voice and notes');
    expect(screen.queryByRole('radio')).toBeNull();
    expect((await chosenInterpreter()).id).toBe('openai');
    expect(await loadVoiceKey()).toBe(voice);
    expect(await outboxSize()).toBe(0);
  });
  it('keeps an explicit pause, and resume uses the remaining key', async () => {
    await saveVoiceKey(voice);
    await choosePulseAI('off');
    render(<CaptureSettings/>);
    await screen.findByText('AI paused');
    expect(await chosenProvider()).toBe(none);
    expect((await chosenInterpreter()).id).toBe('none');
    manage(); tap('Resume Pulse AI');
    await screen.findByText('OpenAI · Voice and notes');
    expect(await chosenProvider()).toBe(openaiSpeech);
  });
  it('checks both models without audio or text',async () => {
    await saveVoiceKey(voice);
    const fetch=vi.fn<(url: string, options: RequestInit) => Promise<Response>>(async () => Response.json({}));
    vi.stubGlobal('fetch',fetch);
    render(<CaptureSettings/>);
    await screen.findByText('OpenAI · Voice and notes');
    manage(); tap('Check OpenAI key');
    await screen.findByText(/OpenAI accepted the key/);
    expect(fetch.mock.calls).toHaveLength(2);
    for(const [url,init] of fetch.mock.calls){
      expect(url.startsWith('https://api.openai.com/v1/models/')).toBe(true);
      expect(init.method).toBe('GET');
      expect(init.body).toBeUndefined();
    }
  });
  it('does not switch on failed storage',async () => {
    await saveVoiceKey(voice); await saveApiKey(text);
    render(<CaptureSettings/>);
    await screen.findByText('OpenAI · Voice and notes');
    device.refuses=true;
    fireEvent.click(screen.getByRole('radio',{name:'Claude'}));
    await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('Could not finish'));
    expect((await pulseSetup()).active).toBe('openai');
  });
});
