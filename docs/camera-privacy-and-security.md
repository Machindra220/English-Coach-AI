# Camera privacy and security (AI Presentation Coach)

## What happens to your camera
- The camera is requested **only after you press Start camera**. Before that the page explains what will happen.
- Only **video** is requested for the camera. Free (camera-only) practice never uses the microphone.
- **Voice modes** (interview, presentation, meeting) also use the microphone. Your voice goes to the AI provider selected in Settings (OpenAI or Google Gemini), exactly as in Voice Practice, and the transcript is saved locally. The setup page says this before you start. The **camera video is not part of that**: it still never leaves the browser.
- Each frame is analysed **in your browser** by open-source MediaPipe models (WebAssembly/WebGL) and then discarded. Nothing is recorded.
- **No video, image or face data is sent** to OpenAI, Google Gemini, the backend or anyone else. The model files are served by your own app, so the browser doesn't even contact a CDN while you practise.
- Face expression outputs (blendshapes) are switched off in the model. The app never estimates emotion, age, gender, ethnicity or any other attribute of your appearance. The male/female choice only changes the illustrated coach.

## What is sent to the AI provider in voice modes
- During the session: your microphone audio (live conversation), as in Voice Practice.
- After the session: the transcript for the communication report (as in Voice Practice), and for the improvement plan the stored camera **numbers** (e.g. `head.looking_down_pct: 12`), the report's scores and corrections, and your transcript. No image or video.

## What is stored
Only the session summary, in the local SQLite database (`presentation_sessions`): scenario, topic, durations, percentages and counts (e.g. "head tilted down 12% of the time", "left the frame 2 times"), the strengths/suggestions text built from those numbers, and the data quality flag. No images, landmarks or video. In voice modes the linked conversation (transcript, report) is stored like any Voice Practice session, and the improvement plan text is stored with the summary. You can delete any session under Past sessions (the conversation stays in Practice History and can be deleted there).

## Visible controls
- A red **Camera on** indicator is shown whenever the camera is live.
- **Camera off** stops it immediately and shows the summary of what was measured so far.
- In voice modes a **Mic on** indicator is shown too, and **End practice** stops both the camera and the microphone.
- The camera is also released when you press End practice, when the time is up, when you leave the page or close the tab, when the camera disconnects, if the tab stays hidden for 2 minutes, and if anything fails while starting. All video tracks are stopped and the models are closed.
- While the tab is hidden, analysis pauses.

## If this changes later
If a future phase sends any image or video to an AI provider (for example a still frame for a richer report), it will be **off by default**, ask for explicit consent first, and say clearly which provider receives what. The app will never call the camera feed private while it is being sent somewhere.

## Security notes
- The API accepts only the fixed summary shape: unknown fields are dropped, percentages must be 0–100, and text is length-limited.
- The backend is still single-user and bound to localhost (see the main README); add authentication before exposing it on a network.
