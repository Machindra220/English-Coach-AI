# Future enhancements

## AI Presentation Coach

### Planned
- ~~Phase 2~~ implemented 2026-12-10: interview, presentation and meeting practice with the voice coach, combined report and evidence-checked improvement plan.
- ~~Phase 3~~ implemented 2026-12-10: app-wide light/dark theme, improved illustrations, more guidance and scenarios, progress over time.

### Deliberately skipped (not reliable enough today)
- Real-time emotion detection or facial emotion classification.
- Personality analysis or "confidence" scores from facial expressions.
- Accurate eye-contact measurement (needs gaze tracking and per-user calibration; we report head direction only).
- Complex 3D avatar animation and real-time full-body motion reconstruction.
- AI-generated video of the user.
- Automatic psychological assessment.
- Advanced voice/body-language synchronisation (e.g. gestures matched to stressed words).

### Possible improvements
- Gemini presentation mode with true manual turn control once Google's manual activity detection is reliable.
- "Take questions" detected from speech ("that's all", "any questions?") instead of a button.
- Timing of body-language events against the transcript (e.g. "you looked down while answering question 2").
- Repetitive-gesture detection (pattern matching on wrist trajectories) once enough real sessions exist to tune it.
- Running the models in a Web Worker with OffscreenCanvas to free the main thread on slower laptops.
- Per-user threshold tuning from past sessions.
- Optional, consent-based still-frame review by a vision-capable AI model for a richer written report.
- Short looping animations (Lottie/SVG) for more gestures.
- Progress goals ("face the camera 85% of the time") and a weekly body-language streak.
- Exporting the progress table as CSV.
