/**
 * Build a request in OpenAI's text-to-speech format, which many other speech
 * services accept too. It takes one voice, so `speech` holds a single turn.
 * Raw PCM is asked for because every such service checked offers it, while
 * some do not offer WAV.
 *
 * @param {Object} input
 * @param {string} input.baseUrl  the service's address, up to and including /v1, with no
 *   slash at the end
 * @param {string} input.model
 * @param {string} [input.apiKey]
 * @param {{turns: Array<{speaker: string, text: string}>,
 *          voices: Object<string, string>}} input.speech
 */
export function buildOpenAISpeechRequest({ baseUrl, model, apiKey, speech }) {
  const [{ speaker, text }] = speech.turns;
  return {
    url: `${baseUrl}/audio/speech`,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: { model, input: text, voice: speech.voices[speaker], response_format: 'pcm' },
  };
}

/**
 * @param {Buffer} data
 * @param {string} contentType
 * @returns {{ text: string, audio: Array<{data: string, mimeType: string}>,
 *             tokensIn: number, tokensOut: number }}
 */
export function parseOpenAISpeechResponse(data, contentType) {
  // Services label raw PCM loosely, but a compressed format or an error page
  // would be voiced as noise.
  if (!/pcm|l16|wav|octet-stream|^$/i.test(contentType)) {
    throw new Error(`the speech service returned ${contentType} where raw PCM was asked for`);
  }
  if (data.length === 0) throw new Error('the speech service returned no audio');
  // A stray last byte would turn whatever is joined after it into noise.
  const whole = data.subarray(0, data.length - (data.length % 2));
  // The type may name the sample rate, which the reader of `audio` looks for.
  const mimeType = `audio/pcm;${contentType}`;
  return {
    text: '',
    audio: [{ data: whole.toString('base64'), mimeType }],
    tokensIn: 0,
    tokensOut: 0,
  };
}
