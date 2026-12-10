# AI Presentation Coach: feature guide

## One-time setup
From `frontend/` (after `npm install`):

```bash
npm run vision:setup
```

This copies the MediaPipe runtime and downloads three model files (about 17 MB, checked by SHA-256) into `frontend/public/mediapipe/`. Then start the app as usual (`npm run dev`). If you skip this, the page tells you to run it.

## Practice modes
| Mode | What happens | Length |
| --- | --- | --- |
| **Interview practice** | The coach interviews you (general, technical, or behavioural where follow-ups ask for the missing part of a STAR answer: situation, task, action, result), for the role you type, one question at a time with a follow-up. | 5, 10 or 15 min |
| **Presentation practice** | Choose a topic (introduce yourself, technical project, business idea, production incident, status update, client pitch, product demo, short speech). The coach listens silently; press **Take questions** when you finish and it asks 2 or 3 audience questions. | 2, 5 or 10 min talk + 3 min questions |
| **Business meeting practice** | The coach plays a manager, stakeholder, teammate or client: project update, technical issue, delay, stakeholder questions, risks and mitigation, daily stand-up, giving feedback, negotiating a deadline, or a client call. | 5, 10 or 15 min |
| **Free practice (camera only)** | Body-language tips only. No microphone, no AI, no cost. | 2, 5 or 10 min |

Voice modes need an API key for the provider selected in Settings (the same key as Voice Practice). Without one, only Free practice can start. With Gemini, presentation mode may occasionally hear a short "go on" from the coach; OpenAI stays fully silent until you press Take questions.

## Practising
1. Open **AI Presentation Coach** in the menu.
2. Choose a mode and its options. For Free practice, choose a scenario: Self-introduction, Interview answer, Project status update, Explain a technical project, Present a business idea, Explain a production incident, or Free practice (type your own topic).
3. Choose the length, **Sitting** or **Standing**, and a **Female** or **Male** coach (saved in Settings).
4. Press **Start camera** (or **Start camera and coach**) and allow the camera, and the microphone in voice modes. The first start loads the models (a few seconds). In voice modes the coach joins after calibration.
5. **Calibration (5 s)**: sit or stand comfortably upright and look at the camera. The coach learns your neutral position, so a webcam placed low or high doesn't count against you.
6. Speak through the talking points. The coach on the right shows the recommended posture; when a tip appears, it switches to the pose that fixes it.
7. Controls: **Pause** (camera stays on, analysis and timer stop), **Show what the coach sees** (draws the detected skeleton, face box and hands), **Mute tips** (still measured for the summary), **Camera off** (ends the session immediately), **End practice**.
8. In voice modes the coach panel shows the voice status, **Mute**, and the coach's last question in large text; the live transcript is under the camera (Hide/Show). Body-language tips wait while the coach is talking.
9. The report: camera-only practice shows the body-language **summary**. Voice modes show three tabs: **Improvement plan** (AI, ready a minute or so after the communication report; Try again if it fails; **Set it up** fills in the suggested next practice), **Body language** (the summary) and **Communication** (the usual feedback report: grammar, vocabulary, fluency, corrections, exercises).
10. The **summary** shows what went well, up to three things to work on with the measured numbers, everything the camera measured, exercises, and any limitations. It is saved under **Past sessions**.

The **Body language guide** tab shows illustrated good vs needs-work examples (seated posture, head position, gestures, interview posture, standing presentation, shoulders, framing, calm hands). It works without the camera.

## What is detected

| Area | Detected | Notes |
| --- | --- | --- |
| Framing | out of frame, off centre, too close/far, low light | reliable with any webcam |
| Head | looking down, tilted sideways, turned away, facing the camera | head direction, **not** eye contact |
| Posture | uneven shoulders, slumping, leaning in, leaning sideways | needs both shoulders in view |
| Stance | sitting or standing | only when hips and knees are visible; usually "unknown" at a laptop |
| Movement | a lot of movement, very still, natural | from shoulder movement |
| Hands | visible %, hand on face; gesture amount is **experimental** | laptop cameras often don't see hands |

It does **not** detect emotions, confidence, personality, honesty or eye contact, and never analyses appearance. These are observable movement indicators only.

## Getting good results
- Face a window or lamp; avoid a bright window behind you.
- Sit about an arm's length from the screen so your head and shoulders are in view; sit a little further back to include your hands.
- Keep the camera roughly at eye level.

## Progress over time
The **Progress** tab shows your sessions and practice time, this month against last month, and a chart of three measurements per session: facing the camera, shoulders level, and head down (lower is better). Filter by mode and by 30 days, 90 days or all time; **Show as table** lists the numbers. Sessions marked "not enough data" are counted but not drawn, and a measurement the camera couldn't take shows as a gap. The chart appears after 3 usable sessions. "Most frequent things to work on" counts how many sessions listed each area. Progress Analytics links here.

## Light and dark theme
The sun/moon button (bottom of the menu, or top right on a phone) switches the whole app, including the coach illustrations and charts. Settings → Appearance also offers System. The app follows your system theme until you pick one.

## Testing the feature (5-minute checklist)
Run a 2-minute session with **Show what the coach sees** on and do each of these for about 5 seconds, with a 15-second pause between them (tips have a 12-second gap):
1. Sit upright and face the camera → no tips; after a minute a positive note.
2. Look down at your keyboard → "Your head is tilted downward..."
3. Tilt your head towards a shoulder → "Your head is tilted to one side..."
4. Lean towards the screen → "You're leaning towards the screen..."
5. Slump down in the chair → "Try sitting a bit taller..."
6. Drop one shoulder → "One shoulder is higher than the other..."
7. Rest your chin on your hand → "Your hand is near your face..."
8. Move out of the frame → "You've moved out of the camera view..."
9. Turn off the lamp / cover part of the camera → "The picture is quite dark..."
Then end the practice and check the summary numbers roughly match what you did. If a tip fires too easily or not at all, the thresholds are in `frontend/src/services/vision/config.ts`.

### Voice modes (about 10 minutes, uses your API key, a few cents)
1. **Presentation practice**, 2 min, "Explain a technical project". Start, wait for the coach's short greeting after calibration, then present for about a minute. With OpenAI the coach must stay silent. Press **Take questions**: the coach thanks you and asks a question about what you said. Answer it, then **End practice**.
2. Check that the camera light and the browser's microphone indicator both go off.
3. The report opens on **Improvement plan** ("Waiting for the communication report…" then "Writing…"). Within a minute or two it shows strengths and improvements, each with "You said: …" or "Camera measurement: …". Check the quotes are things you really said. **Communication** shows the usual feedback report; **Body language** shows the camera summary.
4. **Interview practice**, 5 min, role "your job". Answer two questions, then click Dashboard in the menu mid-session. Back in AI Presentation Coach → Past sessions, the session is listed with an "Interview" badge and its plan appears after a minute. Practice History lists it as "Presentation Coach: Interview".
5. Optional: repeat 1 with Gemini selected in Settings.

Automated tests: `npm test` (frontend) and `pytest` (backend) include the geometry, feedback, summary, camera, page and API tests.

## Known limitations
- Voice modes: the coach can't see you and never comments on your appearance; body-language feedback comes only from the camera numbers. With Gemini, presentation mode relies on the coach's instructions to stay quiet.
- The improvement plan is AI-written. Unverifiable points are removed, but the remaining wording is still the model's.
- Laptop webcams usually show only head and shoulders: stance and hand feedback will often say "not visible".
- Head pitch uses the depth estimate of the face model; very low or high camera angles are handled by calibration but extreme angles may still be off.
- On slow computers hand tracking pauses automatically ("paused (slow device)").
- Lighting is judged from the whole picture: a dark room is flagged, a backlit face against a bright window may not be.
- Gesture amount is experimental: fast but meaningful gestures and fidgeting look the same to it.
