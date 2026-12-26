import { PROVIDERS } from '../providers.js';

/**
 * Build an ElevenLabs dialogue request, which voices the turns of both hosts
 * together. The reply is raw PCM, read like that of an OpenAI-style service
 * (openaiSpeech.js). callModel adds the key.
 *
 * @param {Object} input
 * @param {string} input.model
 * @param {{turns: Array<{speaker: string, text: string}>,
 *          voices: Object<string, string>}} input.speech  voices are ElevenLabs voice IDs
 */
export function buildElevenLabsSpeechRequest({ model, speech }) {
  return {
    url: `${PROVIDERS.elevenlabs.baseUrl}?output_format=pcm_24000`,
    headers: { 'content-type': 'application/json' },
    body: {
      model_id: model,
      inputs: speech.turns.map(({ speaker, text }) => ({ text, voice_id: speech.voices[speaker] })),
    },
  };
}
