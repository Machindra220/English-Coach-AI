# Voice Learning

Open **AI Learning Studio → Voice Learning**, choose a topic, then **Teach me** or **Let me explain**. The same buttons are in the header of every topic.

## Which voice does what

| Step | How | Cost |
| --- | --- | --- |
| Reading a lesson aloud | The voice of your browser | Free |
| Natural voice (optional, off by default) | OpenAI: a short live connection that reads the text. Gemini: its speech model | Paid once per section, then kept in `backend/data/tts_cache/` |
| Writing down what you say | The speech-to-text model from Settings (`gpt-transcribe`), or Gemini | Per minute (OpenAI) or per token (Gemini) |
| Checking an explanation | One call to your analysis model | See below |
| Talk about it live (optional) | The app's existing live voice connection, with a tutor who knows the topic. At most 5 minutes at a time | The most expensive option |

There is no second voice engine and no continuous analysis while you speak. One evaluation after you finish is cheaper, and you can correct what was heard wrongly first.

## Let me explain

1. Record in one or more parts, or type. A recording ends by itself after 5 minutes (2.5 with Gemini) and when you switch to another tab.
2. Correct words that were heard wrongly. The text is saved while you type.
3. **Check my explanation**. Below 40 words, or without any word of the topic, the app asks you to tell more. That costs nothing and gives no score.
4. The result shows each key point as explained, partly, not mentioned or not right, with the reason and the section to read again.
5. **Try again** before you open **Show a complete explanation**. Missing ideas are hidden behind a hint first.

All attempts are kept and compared when they were judged against the same key points. An attempt made after reading the complete explanation is marked.

### Where the key points come from

- With a saved lesson: its takeaways. The complete explanation is the lesson's own text, so it needs no AI.
- Without a lesson: the AI chooses 5 to 8 ideas from passages of your material on the first attempt. Later attempts use the same ideas again.
- For a goal without material: general knowledge, from the subtopics of the roadmap.

What you say beyond the material is listed separately as general knowledge.

### Scores

| Score | Weight | Made by |
| --- | --- | --- |
| Completeness | 30% | Counted by code: explained = 1, partly = half |
| Technical accuracy | 30% | AI, 0 to 5 |
| Understanding of the ideas | 20% | AI, 0 to 5 |
| Practical use | 10% | AI, 0 to 5 |
| Clear order | 10% | AI, 0 to 5 |

The total can't be more than 40 points above completeness, so fluent speech doesn't hide missing knowledge. The AI is told never to lower a score for grammar, accent or fillers, and never to raise one for fluent speech. This is an assessment, not an exam; it can be wrong.

**Your English** is a separate block: up to 3 corrections, one tip on structure, and measured filler words, repeated words and speed. It never changes the scores. There is no score for accent or confidence.

If the AI finds the text too unclear, there is no score, and the session stays open.

## Teach me

The saved lesson is read section by section, with the text beside it. Controls: Start, Pause, Resume, Continue (next section), Repeat, Stop, Explain more simply, Another example, More depth, Ask a question, Talk about it live. A section that is a question waits for your answer: say the letter or the words, or press it. The browser compares the answer; if it isn't clear, the app asks again and doesn't guess.

The position is saved with each section, so you can go on another day. Extra explanations use the ones already saved for the topic.

## Connection problems

| Problem | What happens |
| --- | --- |
| Recording can't be sent | Tried three times, then it stays in the page with **Send it again**. The same recording is never written down twice |
| The page is closed | Text that arrived is saved. A recording that wasn't sent is lost; the browser warns first |
| The reply of an evaluation is lost | The same text returns the saved result and isn't paid for twice |
| The AI's answer is incomplete | No score, the text stays, try again |
| Natural voice fails or changes the words | The browser's voice reads the section |
| Live conversation drops | It reconnects by itself, as in Voice Practice |

## Privacy

- You are asked once per AI provider before the first recording. Take it back in **Settings → Recordings in Voice Learning**.
- Recordings go through the backend to the provider and are never written to disk. Only text, length and results are stored.
- Below each result you can delete your words and the quotes from them; the scores stay.
- The live conversation goes directly to the provider, like Voice Practice, and its text is in Practice History.

## Tokens and cost

Measured with a stand-in provider: characters divided by 4, so these are estimates. Topic of about 20,000 characters, explanation of 2,000 characters (about 2.5 minutes).

| One evaluation, tokens in | |
| --- | --- |
| Simple design: send the whole topic each time | about 6,700 |
| Built, with a saved lesson | **about 1,900** |
| Built, without a lesson, first attempt | about 3,100 |
| Built, without a lesson, later attempts | **about 1,600** |
| Longest text allowed (8,000 characters), with a lesson | about 3,400 |

These figures are for one sample text; [BENCHMARK_REPORT.md](BENCHMARK_REPORT.md) has another one with about 2,300 and 2,800. The target was 2,500. It is met with a lesson and for later attempts, but not for the first attempt without a lesson or for very long explanations. The answer is limited to 3,000 tokens including the model's thinking; the target of 1,000 can only be checked with a real provider. The real numbers are shown below each result.

With OpenAI's [prices of 29 December 2026](https://developers.openai.com/api/docs/pricing) and `gpt-6.1-terra` ($1 in, $5 out per million): about $0.007 for a typical check with 1,000 tokens out. Writing down 2.5 minutes costs about $0.011 at the $0.0045 per minute in the app's price table; that price was not on the page checked that day. The natural voice is estimated at $0.02 to $0.03 per minute. Audio is shown in minutes, never as text tokens.

## A recording that wasn't sent

If sending fails, or you leave the page while speaking, the recording stays in the memory of the app. Come back to the topic and press **Write it down** or **Discard it**. Nothing is sent without your click. Closing or reloading the app, or signing out, removes it.

## Limits

- The checks used stand-ins and a simulated microphone. Real recognition quality, the real natural voice and the quality of real evaluations are not verified.
- The browser's voice sounds different on each computer. Code is not read aloud.
- Recordings with Gemini are sent as uncompressed WAV, so they are several times larger than with OpenAI.
- If the live tutor is used, the normal feedback report for conversations follows when it is switched on in Settings.
