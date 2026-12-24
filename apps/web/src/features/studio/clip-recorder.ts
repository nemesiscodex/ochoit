const silenceLevel = 0.02;
const paddingSeconds = 0.01;

export type Clip = { pcm: Float32Array; sampleRate: number };

/** Records the microphone until `stop` resolves the clip. Rejects with a message fit to show. */
export async function startClipRecording(maxSeconds: number): Promise<{ stop: () => void; clip: Promise<Clip> }> {
  if (navigator.mediaDevices === undefined || typeof MediaRecorder === "undefined") {
    throw new Error("This browser cannot record from a microphone.");
  }

  const stream = await navigator.mediaDevices
    .getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false } })
    .catch((error: unknown) => {
      throw new Error(
        error instanceof DOMException && error.name === "NotFoundError"
          ? "No microphone found."
          : "The browser is not allowed to use the microphone.",
      );
    });

  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const stop = () => {
    if (recorder.state === "recording") {
      recorder.stop();
    }
  };
  const clip = new Promise<Clip>((resolve, reject) => {
    recorder.ondataavailable = ({ data }) => chunks.push(data);
    recorder.onerror = () => reject(new Error("The recording stopped working."));
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      new Blob(chunks, { type: recorder.mimeType })
        .arrayBuffer()
        .then(decodeClip)
        .then((decoded) => resolve(trimSilence(decoded)), reject);
    };
  });

  recorder.start();
  setTimeout(stop, maxSeconds * 1000);
  return { stop, clip };
}

export async function decodeClip(data: ArrayBuffer): Promise<Clip> {
  const context = new OfflineAudioContext(1, 1, 44_100);

  try {
    const buffer = await context.decodeAudioData(data);
    const pcm = new Float32Array(buffer.length);

    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      buffer.getChannelData(channel).forEach((value, index) => {
        pcm[index] = pcm[index]! + value / buffer.numberOfChannels;
      });
    }

    return { pcm, sampleRate: buffer.sampleRate };
  } catch {
    throw new Error("The browser could not read that sound.");
  }
}

/** Cuts the quiet before and after, so a clip starts the moment its note does. */
export function trimSilence({ pcm, sampleRate }: Clip): Clip {
  const peak = pcm.reduce((top, value) => Math.max(top, Math.abs(value)), 0);
  const threshold = Math.max(silenceLevel, peak * 0.05);
  const first = pcm.findIndex((value) => Math.abs(value) > threshold);

  if (first === -1) {
    throw new Error("That was silent. Try again, closer to the microphone.");
  }

  const last = pcm.findLastIndex((value) => Math.abs(value) > threshold);
  const padding = Math.round(paddingSeconds * sampleRate);
  return { pcm: pcm.slice(Math.max(0, first - padding), last + padding), sampleRate };
}
