// The text-to-speech models for podcast episodes, kept apart from MODEL_REGISTRY
// because they can't fill any of the pipeline's text-model slots. Each key but
// OWN_SERVICE_ID is also the id the provider's API takes. Prices were checked
// 2026-12-25 and are USD per million: tokens for Google
// (aistudio.google.com/docs/pricing), in the shape effectivePricing() reads, and
// characters for ElevenLabs (elevenlabs.io/pricing/api). `envVoices` names the
// setting in .env.local that holds the two voices, with its default. The voices
// of the other models are chosen on the card.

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
  eleven_v3: {
    provider: 'elevenlabs',
    name: 'ElevenLabs Eleven v3',
    inputPerMTok: 0,
    outputPerMTok: 0,
    inputPerMChar: 80,
    // The voices in ElevenLabs' own dialogue example.
    envVoices: ['APARTURE_ELEVENLABS_VOICES', 'JBFqnCBsd6RMkjVDRZzb,Aw4FAjKCGjjNkVhN1Xmq'],
    note: 'The two voices are set in .env.local. Both hosts are voiced together, with pauses and laughs. Short reactions are left out.',
  },
  // Its price is unknown, so costs cover the script alone.
  [OWN_SERVICE_ID]: {
    provider: 'speech-service',
    name: 'Your own speech service',
    inputPerMTok: 0,
    outputPerMTok: 0,
    // Kokoro's names, so that a local Kokoro server needs only its address.
    envVoices: ['APARTURE_SPEECH_VOICES', 'af_heart,am_michael'],
    note: "The service's address and its two voices are set in .env.local. It reads one line at a time, so pauses, laughs, and reactions are left out.",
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
