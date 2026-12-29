# Slow connections and noise reduction

## What the app does by itself on a slow connection

| Area | What happens |
| --- | --- |
| First visit | Only the page you open is downloaded. The main script went from 442 kB to 126 kB (gzip); browsers that support Brotli get 107 kB. Charts, the Presentation Coach and other pages load when you open them |
| Later visits | Files with a content hash are kept for a year and the camera models for 30 days. Only small data is fetched again |
| Data from the backend | Compressed, usually to a quarter or less. Sign-in and voice-session answers are left out on purpose, because they carry secrets |
| Waiting | Time limits are three times longer when the browser reports a slow connection, and uploads get time according to their size |
| Lost replies | Reading is repeated automatically. A question, a text to check and an exercise answer carry an id or are recognised, so sending them again returns the saved answer and **doesn't pay the AI twice** |
| No connection | A notice at the top says so and disappears when the connection is back. What you typed stays |
| Voice drops | The app reconnects by itself, up to 5 times in about 40 seconds. Transcript, timer and mute stay, and the coach continues from the last messages |
| After an update of the app | A page part that can't be found is requested again, then a message offers to reload |

### Voice: OpenAI or Gemini?

| | Bandwidth while you speak | When the line is too slow |
| --- | --- | --- |
| **OpenAI** (recommended on slow lines) | At most 32 kbit/s for your voice, 20 kbit/s on a slow line, with error correction | Short gaps are repaired |
| **Gemini** | About 360 kbit/s, because Google accepts only uncompressed audio. Nothing is sent while you are silent | Microphone audio is skipped instead of piling up, and "Connection unstable" is shown |

Gemini voice needs about 0.5 Mbit/s **upload**. Reading, writing practice and the Learning Studio work on much less.

### Measured

Chrome limited to 400 kbit/s down, 100 kbit/s up and 400 ms delay, with a local stand-in for the AI provider (so without the AI's own thinking time):

| Step | Time | Downloaded |
| --- | --- | --- |
| First visit until you can sign in | 3.3 s | 120 kB |
| Sign in until the dashboard | 0.9 s | 3 kB |
| Dashboard on a later visit | 1.8 s | 5 kB |
| Upload and read a small PDF | 5.9 s | 91 kB |

In the same run the first answer to a question was lost on the way. The app asked again and showed one answer, and the AI was called once.

## Noise reduction

**Automatic** is the default (Settings, Microphone). The app looks at the name of the microphone the browser uses:

- **Headset, earbuds, Bluetooth:** noise reduction for a close microphone.
- **Everything else:** noise reduction for a laptop or desk microphone.

Only one stage of noise reduction works at a time, because two in a row cut off quiet syllables:

| | Where noise is removed |
| --- | --- |
| Voice practice with OpenAI | At OpenAI, matched to your microphone |
| Voice practice with Gemini | In your browser, plus a filter for rumble and a gate that sends nothing during background noise |
| Sentence practice recordings | In your browser |

Echo cancellation and automatic volume stay on. In a very noisy room speech can't be told apart from noise by loudness; then the gate stays open and everything is sent.

You can still choose Headset, Laptop or Off yourself. **Existing accounts that had "Laptop" (the old default) are moved to Automatic**; "Headset" and "Off" stay.

## Limits

- Firefox and Safari don't tell pages how fast the connection is. There the app only notices when it is offline, slow or lost while working.
- The files are cached and compressed with Brotli by `npm run build` plus `npm run preview`. The development server (`npm run dev`) sends far more and is not for slow connections.
- The noise reduction and reconnecting were tested with a simulated microphone and a stand-in for Gemini, not with the real services.
