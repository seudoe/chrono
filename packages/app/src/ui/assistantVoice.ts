/** Voice input: record in the app, let the server write it down, and put the words in the box. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { notify, reportError } from './actions.js';
import { api, unwrap } from './api.js';
import { t } from './i18n.js';

const MAX_SECONDS = 90;

export type VoicePhase = 'idle' | 'starting' | 'recording' | 'writing';

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

export function useVoice(onWords: (words: string) => void): {
  phase: Exclude<VoicePhase, 'starting'>;
  seconds: number;
  toggle: () => void;
} {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  const [seconds, setSeconds] = useState(0);
  const current = useRef<VoicePhase>('idle');
  const recorder = useRef<MediaRecorder | undefined>(undefined);
  const keep = useRef(true);
  const words = useRef(onWords);
  useEffect(() => {
    words.current = onWords;
  });
  const move = useCallback((next: VoicePhase) => {
    current.current = next;
    setPhase(next);
  }, []);

  const finish = useCallback((save: boolean) => {
    keep.current = save;
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }, []);

  const write = useCallback(
    async (sound: Blob) => {
      move('writing');
      try {
        const { text } = await unwrap(
          api.assistant.transcribe({ audio: await base64(sound), mime: 'audio/webm' }),
        );
        if (text === '') notify({ title: t('ai.heardNothing') });
        else words.current(text);
      } catch (e) {
        reportError(e, t('ai.voiceFailed'));
      } finally {
        move('idle');
      }
    },
    [move],
  );

  const start = useCallback(async () => {
    move('starting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const made = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      const parts: Blob[] = [];
      made.ondataavailable = (e) => {
        parts.push(e.data);
      };
      made.onstop = () => {
        for (const track of stream.getTracks()) track.stop();
        if (keep.current) void write(new Blob(parts, { type: 'audio/webm' }));
        else move('idle');
      };
      // Left while the browser was still asking for the microphone.
      if (current.current !== 'starting') {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      keep.current = true;
      recorder.current = made;
      made.start();
      setSeconds(0);
      move('recording');
    } catch {
      move('idle');
      notify({ title: t('ai.voiceFailed'), description: t('ai.noMic'), tone: 'danger' });
    }
  }, [move, write]);

  const toggle = useCallback(() => {
    if (current.current === 'idle') void start();
    else if (current.current === 'recording') finish(true);
  }, [start, finish]);

  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(() => {
      setSeconds((n) => n + 1);
    }, 1000);
    const limit = setTimeout(() => {
      finish(true);
    }, MAX_SECONDS * 1000);
    const escape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') finish(false);
    };
    window.addEventListener('keydown', escape);
    return () => {
      clearInterval(timer);
      clearTimeout(limit);
      window.removeEventListener('keydown', escape);
    };
  }, [phase, finish]);

  // The microphone must not stay on after the tab is closed.
  useEffect(
    () => () => {
      current.current = 'idle';
      finish(false);
    },
    [finish],
  );

  return { phase: phase === 'starting' ? 'idle' : phase, seconds, toggle };
}
