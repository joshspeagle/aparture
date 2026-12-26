// The text-to-speech models for podcast episodes, kept apart from MODEL_REGISTRY
// because they can't fill any of the pipeline's text-model slots. Each Google
// key is also the id Google's API takes. Prices are USD per million tokens from
// Google's pricing page (aistudio.google.com/docs/pricing), checked 2026-12-25,
// in the shape effectivePricing() reads.

// Any service that takes OpenAI's speech requests, set up in .env.local
// (lib/podcast/speechService.js).
export const OWN_SERVICE_ID = 'own-service';

export const SPEECH_MODELS = {
  'gemini-3.8-flash-tts': {
    provider: 'google',
    name: 'Gemini 3.8 Flash TTS',
    inputPerMTok: 1,
    outputPerMTok: 18,
    promo: { inputPerMTok: 0.5, outputPerMTok: 9, until: '2026-12-31' },
  },
  'gemini-3.8-flash-lite-tts': {
    provider: 'google',
    name: 'Gemini 3.8 Flash-Lite TTS',
    inputPerMTok: 1,
    outputPerMTok: 12,
    promo: { inputPerMTok: 0.5, outputPerMTok: 6, until: '2026-12-31' },
  },
  // Its price is unknown, so costs cover the script alone.
  [OWN_SERVICE_ID]: {
    provider: 'speech-service',
    name: 'Your own speech service',
    inputPerMTok: 0,
    outputPerMTok: 0,
  },
};

export const DEFAULT_SPEECH_MODEL_ID = 'gemini-3.8-flash-tts';

// Google bills generated speech at 25 output tokens per second of audio.
export const AUDIO_TOKENS_PER_SECOND = 25;

// Google's prebuilt studio voices. Two-host requests accept only these.
export const SPEECH_VOICES = [
  'Achernar',
  'Achird',
  'Algenib',
  'Algieba',
  'Alnilam',
  'Aoede',
  'Autonoe',
  'Callirrhoe',
  'Charon',
  'Despina',
  'Enceladus',
  'Erinome',
  'Fenrir',
  'Gacrux',
  'Iapetus',
  'Kore',
  'Laomedeia',
  'Leda',
  'Orus',
  'Puck',
  'Pulcherrima',
  'Rasalgethi',
  'Sadachbia',
  'Sadaltager',
  'Schedar',
  'Sulafat',
  'Umbriel',
  'Vindemiatrix',
  'Zephyr',
  'Zubenelgenubi',
];

export const DEFAULT_VOICES = { A: 'Kore', B: 'Charon' };
