import { ProviderError, unusableReply } from '../ProviderError.js';

/**
 * Build a request in OpenAI's text-to-speech format, which many other speech
 * services accept too. It takes one voice, so `speech` holds a single turn.
 * Raw PCM is asked for because every such service checked offers it, while
 * some do not offer WAV. callModel adds the key.
 *
 * @param {Object} input
 * @param {string} input.baseUrl  the service's address, up to and including /v1, with no
 *   slash at the end
 * @param {string} input.model
 * @param {{turns: Array<{speaker: string, text: string}>,
 *          voices: Object<string, string>}} input.speech
 */
export function buildOpenAISpeechRequest({ baseUrl, model, speech }) {
  const [{ speaker, text }] = speech.turns;
  return {
    url: `${baseUrl}/audio/speech`,
    headers: { 'content-type': 'application/json' },
    body: { model, input: text, voice: speech.voices[speaker], response_format: 'pcm' },
  };
}

/** For a reply that is the audio itself, where the other adapters read JSON. */
export const readRawSpeech = async (response, provider) => ({
  provider,
  data: Buffer.from(await response.arrayBuffer()),
  contentType: response.headers.get('content-type') ?? '',
});

/**
 * @param {{ provider: string, data: Buffer, contentType: string }} reply
 * @returns {{ text: string, audio: Array<{data: string, mimeType: string}>,
 *             tokensIn: number, tokensOut: number }}
 */
export function parseRawSpeech({ provider, data, contentType }) {
  // Services label raw PCM loosely, but a compressed format or an error page
  // would be voiced as noise. The service would send the same again, so this is
  // not worth asking twice.
  const compressed = /^(?:ID3|OggS|fLaC)/.test(data.toString('latin1', 0, 4));
  if (compressed || /mpeg|mp[34]|aac|ogg|opus|flac|webm|json|text|xml/i.test(contentType)) {
    throw new ProviderError({
      provider,
      status: 400,
      message: `${provider}: ${compressed ? 'compressed audio' : contentType} came back where raw PCM was asked for`,
    });
  }
  if (data.length === 0) {
    throw unusableReply(provider, `${provider}: the reply held no audio`);
  }
  // A stray last byte would turn whatever is joined after it into noise.
  const whole = data.subarray(0, data.length - (data.length % 2));
  // The type may name the sample rate, which the reader of `audio` looks for.
  return {
    text: '',
    audio: [{ data: whole.toString('base64'), mimeType: `audio/pcm;${contentType}` }],
    tokensIn: 0,
    tokensOut: 0,
  };
}
