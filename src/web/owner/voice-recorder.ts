// Live microphone capture for "Your voice" (task 13.1, Requirement 12.3). The
// only source is getUserMedia: there is no file input and no drop target. The
// samples are kept in memory, encoded to WAV in the browser (src/decoy/wav.ts)
// and sent to the server when the owner taps Save.

export interface Recording {
  readonly samples: Float32Array;
  readonly rate: number;
}

export interface ActiveRecorder {
  // Stops now. onDone fires once, whether the owner stopped or the time limit did.
  stop(): void;
}

export async function startRecorder(maxSeconds: number, onDone: (r: Recording) => void): Promise<ActiveRecorder> {
  if (navigator.mediaDevices?.getUserMedia === undefined) throw new Error('This browser cannot use the microphone.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const tap = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  const chunks: Float32Array[] = [];
  let total = 0;
  let finished = false;
  const rate = ctx.sampleRate;
  const limit = Math.floor(maxSeconds * rate);

  function finish(): void {
    if (finished) return;
    finished = true;
    window.clearTimeout(timer);
    tap.onaudioprocess = null;
    source.disconnect();
    tap.disconnect();
    mute.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
    const samples = new Float32Array(Math.min(total, limit));
    let at = 0;
    for (const c of chunks) {
      const room = samples.length - at;
      if (room <= 0) break;
      samples.set(c.subarray(0, room), at);
      at += Math.min(c.length, room);
    }
    onDone({ samples, rate });
  }

  tap.onaudioprocess = (e) => {
    if (finished) return;
    chunks.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    total += e.inputBuffer.length;
    if (total >= limit) finish();
  };
  source.connect(tap);
  tap.connect(mute);
  mute.connect(ctx.destination);
  const timer = window.setTimeout(finish, maxSeconds * 1000 + 250);
  return { stop: finish };
}

// Let the owner hear what they just recorded, from memory (nothing is fetched).
export function playRecording(r: Recording): void {
  const ctx = new AudioContext();
  const buffer = ctx.createBuffer(1, r.samples.length, r.rate);
  buffer.copyToChannel(new Float32Array(r.samples), 0);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.onended = () => void ctx.close();
  src.start();
}
