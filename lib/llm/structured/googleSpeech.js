import { PROVIDERS } from '../providers.js';
import { truncatedReply, unusableReply } from '../ProviderError.js';
import { CUT_OFF_FINISH_REASONS, throwIfGoogleRefused } from './google.js';

/**
 * Build a Gemini text-to-speech request for a two-host dialogue: one content
 * part per turn, tagged with its speaker, and one prebuilt voice per speaker.
 * `speech_metadata` is snake_case while its neighbours are camelCase; that is
 * how Google's REST guide spells it.
 *
 * @param {Object} input
 * @param {string} input.model
 * @param {string} input.apiKey
 * @param {{turns: Array<{speaker: string, text: string, style?: string}>,
 *          voices: Object<string, string>}} input.speech
 * @returns {{ url: string, headers: Object, body: Object }}
 */
export function buildGoogleSpeechRequest({ model, apiKey, speech }) {
  const { baseUrl, apiKeyHeader } = PROVIDERS.google;
  return {
    url: `${baseUrl}/${encodeURIComponent(model)}:generateContent`,
    headers: { 'content-type': 'application/json', [apiKeyHeader]: apiKey },
    body: {
      contents: [
        {
          role: 'user',
          parts: speech.turns.map(({ speaker, text, style }) => ({
            text,
            speech_metadata: { speaker, style },
          })),
        },
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: Object.entries(speech.voices).map(([speaker, voiceName]) => ({
              speaker,
              voiceConfig: { prebuiltVoiceConfig: { voiceName } },
            })),
          },
        },
      },
    },
  };
}

/**
 * @param {Object} response Raw Google API response
 * @returns {{ text: string, audio: Array<{data: string, mimeType: string}>,
 *             tokensIn: number, tokensOut: number }}
 */
export function parseGoogleSpeechResponse(response) {
  throwIfGoogleRefused(response);
  const first = response.candidates?.[0];
  const finishReason = first?.finishReason;
  const tokensOut = response.usageMetadata?.candidatesTokenCount ?? 0;
  // A cut-off reply still carries playable audio, so it has to be refused
  // here: otherwise the episode silently loses the end of a chapter.
  if (CUT_OFF_FINISH_REASONS.has(finishReason)) {
    throw truncatedReply('google', `(finishReason: ${finishReason})`, tokensOut);
  }
  if (finishReason && finishReason !== 'STOP') {
    throw unusableReply(
      'google',
      `Google stopped the speech early (finishReason: ${finishReason})`
    );
  }
  const audio = (first?.content?.parts ?? [])
    .filter((p) => p.inlineData?.data)
    .map((p) => p.inlineData);
  if (audio.length === 0) throw unusableReply('google', 'Google returned no audio');
  return {
    text: '',
    audio,
    tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
    tokensOut,
  };
}
