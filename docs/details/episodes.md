# Episodes voiced in the app

The app can write a script, compare it with the papers, and voice it, without Gemini Notebook. This costs money for the script and for the voices. [Make a podcast](/use/podcast) describes the default way, which uses Gemini Notebook's own hosts.

You need a provider's key for the script, and one of the [speech services](#voices) below.

::: warning Tried in part
The present prompts for the script have not been run on a live model from the app. No episode has been voiced with ElevenLabs.
:::

## Make an episode

1. Open a briefing, click <span class="ui-action">Podcast</span>, and choose a length and a model.
2. Open **Made by Aparture** at the bottom of the card, and choose a speech model and the voices. The card estimates the cost.
3. Click <span class="ui-action">Make episode</span>, and keep the page open until the last chapter is done.
4. Play the episode on the card, or download it as a WAV file (about 29 MB for ten minutes).

## How the script is written

The model gets your profile, the briefing, and the notes on its papers for each of these steps:

1. **Plan:** It chooses the papers, their order, and the time for each.
2. **Write:** It writes a conversation. Host A explains how each paper works. Host B has read the papers too, explains what the results imply, and questions how much they matter.
3. **Edit:** It lists the lines that are wrong, dense, or hard to follow by ear, and rewrites them.

A script then checks that every paper belongs to the briefing and that a voice can read the text. One more call compares every claim with the abstracts and notes, because a listener cannot see a source.

Aparture voices the script at once when this check finds no unsupported claim and the length is right. It lists claims that the check could not settle with the transcript. Otherwise, or when the edit or the check failed, it keeps the script on the card. Read it, then click <span class="ui-action">Voice this script</span> or make a new one.

## Voices {#voices}

The text of the script goes to the service that you choose.

### Google

Google's voices are the default and need `GOOGLE_AI_API_KEY`, whichever model writes the script. They read a whole chapter as a conversation. `gemini-3.8-flash-tts` costs about \$0.027 a minute from January 1, 2027, and `gemini-3.8-flash-lite-tts` about \$0.018. Both cost half of that until then.

### ElevenLabs

Create a key at [elevenlabs.io](https://elevenlabs.io), add it to `.env.local`, and choose **ElevenLabs Eleven v3** as the speech model:

```bash
ELEVENLABS_API_KEY=your-key
```

It costs \$0.08 for 1,000 characters, which is about \$0.07 a minute. [`APARTURE_ELEVENLABS_VOICES`](/details/environment#podcast-voices) changes the two voices.

### Your own speech service

Any service works that takes requests in the form of [OpenAI's speech API](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create) and returns raw PCM audio (24 kHz, 16-bit, mono). [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), a small open model, runs on a computer without a graphics card:

```bash
docker run -p 8880:8880 ghcr.io/remsky/kokoro-fastapi-cpu:latest
```

Add its address to `.env.local`, and choose **Your own speech service**:

```bash
APARTURE_SPEECH_URL=http://localhost:8880/v1
```

Another service also needs the [names of its model and voices](/details/environment#podcast-voices). These services read one line at a time in one voice, so the conversation sounds less natural, and pauses and laughs are left out.

_Prices checked on 2026-12-25._

## Saved work

Aparture saves the script and each finished chapter. After a failure or a closed page, open the briefing again and click <span class="ui-action">Voice this script</span>. Finished chapters are not billed again.

Each episode is in `reports/episodes/<briefing id>/` as `episode.wav` and `episode.json`. Making it again replaces the old one. Aparture deletes no episodes otherwise.

## Next

- [Change Aparture's instructions](/details/prompts#podcasts)
- [Troubleshooting](/details/troubleshooting#podcasts)
