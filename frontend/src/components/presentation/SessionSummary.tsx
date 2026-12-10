import type { ReactNode } from "react";
import { CheckCircle2, Dumbbell, Target } from "lucide-react";
import { Alert } from "@/components/Alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDuration } from "@/utils/format";
import { limitations } from "@/services/vision/summary";
import type { PresentationArea, PresentationDataQuality, PresentationSessionIn } from "@/types/api";
import { SCENARIO_BY_KEY } from "./scenarios";

const QUALITY: Record<PresentationDataQuality, { label: string; variant: "success" | "warning" | "danger" }> = {
  good: { label: "Good data", variant: "success" },
  limited: { label: "Limited data", variant: "warning" },
  insufficient: { label: "Not enough data", variant: "danger" },
};

const AREA_LABEL: Record<PresentationArea, string> = {
  framing: "Camera framing",
  head: "Head position",
  posture: "Posture",
  movement: "Movement",
  hands: "Hands",
  lighting: "Lighting",
};

const pct = (v: number | null | undefined) => (v == null ? "Not measured" : `${Math.round(v)}%`);

/** The post-practice report. Every number comes from what the camera measured. */
export function SessionSummary({ data, footer }: { data: PresentationSessionIn; footer?: ReactNode }) {
  const m = data.metrics;
  const notes = limitations(m, data.analysed_sec, data.data_quality);
  const q = QUALITY[data.data_quality];
  const scenario = SCENARIO_BY_KEY[data.scenario];

  return (
    <div className="space-y-5">
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{scenario?.title ?? "Practice"}{data.topic ? `: ${data.topic}` : ""}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {formatDuration(data.duration_sec)} practised · {formatDuration(Math.round(data.analysed_sec))} analysed · {data.posture_mode === "standing" ? "Standing" : "Sitting"} · {data.tips_shown} live tip{data.tips_shown === 1 ? "" : "s"}
            </p>
          </div>
          <Badge variant={q.variant}>{q.label}</Badge>
        </div>
        {data.data_quality !== "good" && (
          <Alert tone={data.data_quality === "insufficient" ? "warning" : "info"} title="This assessment is limited" className="mt-4">
            <ul className="list-disc space-y-0.5 pl-4">
              {notes.slice(0, -1).map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </Alert>
        )}
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><CheckCircle2 className="size-4 text-success" /> What went well</CardTitle>
          </CardHeader>
          <CardContent>
            {data.highlights.length ? (
              <ul className="space-y-2 text-sm">
                {data.highlights.map((h) => <li key={h}>{h}</li>)}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Not enough measured data to point out strengths this time.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Target className="size-4 text-primary" /> To work on</CardTitle>
          </CardHeader>
          <CardContent>
            {data.improvements.length ? (
              <ul className="space-y-3 text-sm">
                {data.improvements.map((i) => (
                  <li key={i.observation}>
                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{AREA_LABEL[i.area]}</div>
                    <div className="mt-0.5">{i.observation}</div>
                    <div className="mt-0.5 text-muted-foreground">{i.suggestion}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                {data.data_quality === "insufficient" ? "No suggestions without enough camera data." : "Nothing stood out as needing work in what the camera measured."}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>What the camera measured</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <Metrics title="Camera framing" rows={[
            ["Face visible", pct(m.framing.face_visible_pct)],
            ["Centred in frame", pct(m.framing.centered_pct)],
            ["Too close", pct(m.framing.too_close_pct)],
            ["Left the frame", `${m.framing.out_of_frame_events} time${m.framing.out_of_frame_events === 1 ? "" : "s"}`],
            ["Low light", pct(m.framing.low_light_pct)],
          ]} />
          <Metrics title="Head position" unavailable={!m.head.available} rows={[
            ["Facing the camera", pct(m.head.facing_camera_pct)],
            ["Head tilted down", pct(m.head.looking_down_pct)],
            ["Head tilted sideways", pct(m.head.head_tilt_pct)],
            ["Turned away", pct(m.head.looking_away_pct)],
          ]} />
          <Metrics title="Posture" unavailable={!m.posture.available} rows={[
            ["Shoulders level", pct(m.posture.shoulders_level_pct)],
            ["Slumped", pct(m.posture.slumped_pct)],
            ["Leaning in", pct(m.posture.leaning_in_pct)],
            ["Leaning sideways", pct(m.posture.leaning_side_pct)],
            ["Stance", m.posture.stance === "unknown" ? "Not visible" : m.posture.stance === "standing" ? "Standing" : "Sitting"],
          ]} />
          <Metrics title="Movement" unavailable={!m.movement.available} rows={[
            ["Overall", m.movement.level == null ? "Not measured" : { still: "Very still", natural: "Natural", restless: "A lot of movement" }[m.movement.level]],
            ["Lots of movement", pct(m.movement.restless_pct)],
          ]} />
          <Metrics title="Hands" unavailable={!m.hands.available} experimental rows={[
            ["Hands visible", pct(m.hands.visible_pct)],
            ["Gestures", m.hands.gesture_level == null ? "Not assessed" : { limited: "Limited", natural: "Natural", a_lot: "A lot" }[m.hands.gesture_level]],
            ["Hand to face", `${m.hands.hand_on_face_events} time${m.hands.hand_on_face_events === 1 ? "" : "s"}`],
          ]} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Dumbbell className="size-4 text-primary" /> Recommended exercises</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            {data.exercises.map((e) => <li key={e}>{e}</li>)}
          </ul>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">
        These are observable movement indicators from your camera, not measurements of confidence, personality or emotion. Head direction is not eye contact.
      </p>
      {footer}
    </div>
  );
}

function Metrics({ title, rows, unavailable, experimental }: { title: string; rows: [string, string][]; unavailable?: boolean; experimental?: boolean }) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-sm font-medium">
        {title}
        {experimental && <Badge>Experimental</Badge>}
      </div>
      {unavailable ? (
        <p className="text-sm text-muted-foreground">Not visible enough to measure.</p>
      ) : (
        <dl className="space-y-1 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{k}</dt>
              <dd className="tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
