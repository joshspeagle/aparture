// Minimal WAV reading and writing for 16-bit mono PCM, the format the
// speech services return, so chapters can be joined without an audio library.

const BYTES_PER_SAMPLE = 2;

/**
 * Raw samples from one audio part of a speech response: a WAV file, or bare
 * PCM whose rate is in the MIME type ("audio/L16;rate=24000").
 *
 * @param {{data: string, mimeType?: string}} part
 * @returns {{ pcm: Buffer, sampleRate: number }}
 */
const MAX_SAMPLE_RATE = 192_000;

export function pcmFromAudioPart({ data, mimeType = '' }) {
  const buf = Buffer.from(data, 'base64');
  if (buf.toString('latin1', 0, 4) === 'RIFF') return readWav(buf);
  if (/^audio\/(l16|pcm)/i.test(mimeType)) {
    const rateMatch = mimeType.match(/rate=([^\s;,]+)/i);
    if (rateMatch && !/^\d+$/.test(rateMatch[1])) {
      throw new Error(`invalid audio sample rate: ${rateMatch[1]}`);
    }
    const rate = rateMatch ? Number(rateMatch[1]) : 24000;
    if (!Number.isInteger(rate) || rate <= 0 || rate > MAX_SAMPLE_RATE) {
      throw new Error(`invalid audio sample rate: ${rate}`);
    }
    if (buf.length % BYTES_PER_SAMPLE !== 0) {
      throw new Error('unexpected PCM length: expected 16-bit samples');
    }
    return { pcm: buf, sampleRate: rate };
  }
  throw new Error(`unexpected audio format: ${mimeType || 'unknown'}`);
}

export function readWav(buf) {
  if (
    buf.length < 12 ||
    buf.toString('latin1', 0, 4) !== 'RIFF' ||
    buf.toString('latin1', 8, 12) !== 'WAVE'
  ) {
    throw new Error('invalid WAV header: expected RIFF/WAVE');
  }
  let format = null;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('latin1', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ') {
      if (size < 16 || start + size > buf.length) {
        throw new Error('invalid WAV fmt chunk');
      }
      format = {
        codec: buf.readUInt16LE(start),
        channels: buf.readUInt16LE(start + 2),
        sampleRate: buf.readUInt32LE(start + 4),
        bits: buf.readUInt16LE(start + 14),
      };
    } else if (id === 'data') {
      if (
        !format ||
        format.codec !== 1 ||
        format.channels !== 1 ||
        format.bits !== 16 ||
        format.sampleRate <= 0 ||
        format.sampleRate > MAX_SAMPLE_RATE
      ) {
        throw new Error('unexpected WAV format: expected 16-bit mono PCM');
      }
      // A streamed WAV can carry a placeholder size larger than the file.
      const end = Math.min(start + size, buf.length);
      if (end < start || (end - start) % BYTES_PER_SAMPLE !== 0) {
        throw new Error('unexpected WAV data length: expected 16-bit samples');
      }
      return { pcm: buf.subarray(start, end), sampleRate: format.sampleRate };
    }
    offset = start + size + (size % 2); // chunks are padded to even lengths
  }
  throw new Error('WAV file has no audio data');
}

export function buildWav(pcm, sampleRate) {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8, 'latin1');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * BYTES_PER_SAMPLE, 28);
  header.writeUInt16LE(BYTES_PER_SAMPLE, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'latin1');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export const silence = (seconds, sampleRate) =>
  Buffer.alloc(Math.round(seconds * sampleRate) * BYTES_PER_SAMPLE);

export const pcmSeconds = (pcm, sampleRate) => pcm.length / BYTES_PER_SAMPLE / sampleRate;
