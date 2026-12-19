import React, { useEffect, useRef, useState } from "react";

export function Recorder({ onText, disabled }) {
  const [phase, setPhase] = useState("idle"), [seconds, setSeconds] = useState(0), [error, setError] = useState("");
  const session = useRef(null), alive = useRef(true), upload = useRef(null);
  useEffect(() => { alive.current = true; return () => {
    alive.current = false;
    if (session.current) { session.current.cancelled = true; clearInterval(session.current.timer); if (session.current.recorder.state !== "inactive") session.current.recorder.stop(); session.current.stream.getTracks().forEach(t => t.stop()); }
    upload.current?.abort();
  }; }, []);
  function stop(cancel = false) {
    const s = session.current;
    if (!s) return;
    s.cancelled = cancel; clearInterval(s.timer);
    if (s.recorder.state !== "inactive") s.recorder.stop();
    s.stream.getTracks().forEach(t => t.stop());
    setPhase(cancel ? "idle" : "uploading");
  }
  async function start() {
    if (phase !== "idle") return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("Microphone recording is unavailable. Use a supported browser over HTTPS, or type notes."); return;
    }
    setPhase("requesting");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) { stream.getTracks().forEach(t => t.stop()); return; }
      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find(t => MediaRecorder.isTypeSupported(t));
      if (!mimeType) throw new Error("format");
      const recorder = new MediaRecorder(stream, { mimeType });
      const s = { recorder, stream, cancelled: false, chunks: [], size: 0, timer: null };
      session.current = s;
      recorder.ondataavailable = e => {
        if (e.data.size) { s.chunks.push(e.data); s.size += e.data.size; }
        if (s.size > 10 * 1024 * 1024 && recorder.state !== "inactive") { setError("Recording exceeded 10 MB. Try a shorter recording."); stop(true); }
      };
      recorder.onerror = () => { setError("Recording failed. Please type notes or try again."); stop(true); };
      recorder.onstop = async () => {
        clearInterval(s.timer); stream.getTracks().forEach(t => t.stop());
        if (s.cancelled || !alive.current) return;
        setPhase("uploading");
        const controller = new AbortController(); upload.current = controller;
        const timeout = setTimeout(() => controller.abort(), 50000);
        try {
          const blob = new Blob(s.chunks, { type: mimeType });
          if (!blob.size || blob.size > 10 * 1024 * 1024) throw new Error("Recording is empty or exceeds 10 MB. Please try again.");
          const form = new FormData(); form.append("file", blob, mimeType === "audio/mp4" ? "recording.m4a" : mimeType === "audio/ogg" ? "recording.ogg" : "recording.webm");
          const response = await fetch("/api/transcribe", { method: "POST", body: form, signal: controller.signal });
          const data = await response.json();
          if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Transcription failed. Please type notes or retry.");
          if (typeof data.text !== "string" || !data.text.trim()) throw new Error("No transcription returned. Please type notes or retry.");
          if (alive.current) onText(data.text);
        } catch (e) { if (alive.current) setError(e.name === "AbortError" ? "Transcription timed out. Your notes are retained." : e.message); }
        finally { clearTimeout(timeout); upload.current = null; s.chunks = []; if (alive.current) setPhase("idle"); }
      };
      recorder.start(1000); setSeconds(0); setPhase("recording");
      const started = Date.now();
      s.timer = setInterval(() => { const elapsed = Math.floor((Date.now() - started) / 1000); setSeconds(elapsed); if (elapsed >= 90) stop(); }, 250);
    } catch (e) {
      stream?.getTracks().forEach(t => t.stop());
      if (alive.current) { setPhase("idle"); setError(e.name === "NotAllowedError" ? "Microphone permission denied. You can still type notes." : "Cannot start recording. Check your microphone or type notes."); }
    }
  }
  return <div className="recorder">
    <div className="record-controls">
      {phase === "recording" ? <><strong role="status">● Recording {seconds}s / 90s</strong><button type="button" className="button primary" onClick={() => stop()}>Stop & transcribe</button><button type="button" className="button" onClick={() => stop(true)}>Cancel</button></> : <button type="button" className="button" disabled={disabled || phase !== "idle"} onClick={start}>{phase === "uploading" ? "Transcribing…" : phase === "requesting" ? "Waiting for microphone…" : "Record microphone"}</button>}
    </div>
    <p>Audio is sent to Groq for transcription. Recording stops after 90 seconds.</p>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}

export function ParticipantAllocation({ meetingId, tasks, api, action, busy, taskTable }) {
  const [rows, setRows] = useState([]), [name, setName] = useState(""), [selected, setSelected] = useState("all"), [error, setError] = useState("");
  async function load() { setRows(await api(`/meetings/${meetingId}/allocation`)); setError(""); }
  useEffect(() => { let current = true; api(`/meetings/${meetingId}/allocation`).then(r => { if (current) { setRows(r); setError(""); } }).catch(e => { if (current) setError(e.message); }); return () => { current = false; }; }, [meetingId, tasks]);
  const row = rows.find(r => (r.name === null ? "__unassigned" : `name:${r.name.toLowerCase()}`) === selected);
  const shown = selected === "all" ? tasks : tasks.filter(t => row?.task_ids.includes(t.id));
  return <>
    <section className="section-card saved-tasks">
      <div className="section-heading"><div className="section-title"><h2>Participants & allocation</h2></div></div>
      <div className="allocation-body">
        <p className="allocation-caption">Approved tasks in this meeting only. Select a name to view their tasks.</p>
        <form className="participant-form" onSubmit={e => { e.preventDefault(); action(async () => { await api(`/meetings/${meetingId}/participants`, { method: "POST", body: { name } }); setName(""); await load(); }); }}>
          <label>Participant name<input required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label><button className="button primary" disabled={busy || !name.trim()}>Add participant</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="table-scroll"><table><thead><tr><th>Participant</th><th>Total</th><th>Pending</th><th>Completed</th><th>Overdue</th><th>Share of tasks</th><th>Roster</th></tr></thead><tbody>
          {rows.map(r => <tr key={r.name || "__unassigned"}><td><button className="text-button" aria-pressed={selected === (r.name === null ? "__unassigned" : `name:${r.name.toLowerCase()}`)} onClick={() => setSelected((r.name === null ? "__unassigned" : `name:${r.name.toLowerCase()}`))}>{r.name || "Unassigned"}</button>{!r.total && <span className="status-text">No tasks assigned in this meeting</span>}</td><td>{r.total}</td><td>{r.pending}</td><td>{r.completed}</td><td>{r.overdue}</td><td><progress aria-label={`${r.name || "Unassigned"} share of meeting tasks`} max={Math.max(tasks.length, 1)} value={r.total} /> {tasks.length ? Math.round(100 * r.total / tasks.length) : 0}%</td><td>{r.source === "roster" ? <button className="text-button" disabled={busy} aria-label={`Remove ${r.name} from roster`} onClick={() => action(async () => { await api(`/meetings/${meetingId}/participants/${r.participant_id}`, { method: "DELETE" }); await load(); })}>Remove</button> : r.source === "task" ? "Task assignee · outside roster" : "No assignee"}</td></tr>)}
        </tbody></table></div>
      </div>
    </section>
    <section className="section-card saved-tasks"><div className="section-heading"><div className="section-title"><h2>Saved action items</h2><span className="count-badge">{shown.length}</span></div><button className="text-button" onClick={() => setSelected("all")}>Show all participants</button></div>{taskTable(shown, true)}</section>
  </>;
}
