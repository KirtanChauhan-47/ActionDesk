import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronRight,
  Circle,
  CircleCheck,
  Clock3,
  FileText,
  Flag,
  LayoutDashboard,
  ListTodo,
  LoaderCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
  Pencil,
  TriangleAlert,
  PanelsTopLeft,
} from "lucide-react";
import "./styles.css";
import { Recorder, ParticipantAllocation } from "./enhancements.jsx";

const today = () => new Date().toLocaleDateString("en-CA");
const emptyTask = () => ({
  description: "",
  assignee: null,
  due_date: null,
  priority: null,
});
const sample = `Product launch sync\n\nPriya will finalize the landing page copy by December 22, 2026. This is high priority.\nAlex committed to reviewing the onboarding flow by December 24, 2026.\nWe discussed potentially adding a referral program next quarter, but made no commitments.\nSam will send the updated launch checklist. No deadline was agreed.\nThe team agreed to prepare the customer interview questions by December 23, 2026; an owner has not been assigned.`;

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new Error(
      "Cannot reach ActionDesk. Check that the server is running and try again.",
    );
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : Array.isArray(data.detail)
          ? data.detail
              .map((e) => `${e.loc.slice(1).join(" ")}: ${e.msg}`)
              .join(". ")
          : "Something went wrong. Please try again.",
    );
  }
  return response.status === 204 ? null : response.json();
}
const dateLabel = (date) =>
  date
    ? new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "Not specified";
function Missing({ value, date = false }) {
  return value ? (
    <span>{date ? dateLabel(value) : value}</span>
  ) : (
    <span className="missing">
      <TriangleAlert size={12} />
      Not specified
    </span>
  );
}
function Priority({ value }) {
  return (
    <span className={`badge ${value || "unspecified"}`}>
      <span className="dot" />
      {value ? value[0].toUpperCase() + value.slice(1) : "Not specified"}
    </span>
  );
}
function Modal({ title, children, onClose, error }) {
  const ref = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    ref.current.showModal();
    return () => previous?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="modal">
        <div className="modal-heading">
          <h2>{title}</h2>
          <button
            className="icon-button"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <X size={20} />
          </button>
        </div>
        {error && (
          <div className="error" role="alert">
            <TriangleAlert size={16} />
            {error}
          </div>
        )}
        {children}
      </div>
    </dialog>
  );
}
function TaskFields({ value, onChange, disabled = false }) {
  const change = (field, v) =>
    onChange({ ...value, [field]: field === "description" ? v : v || null });
  return (
    <fieldset className="task-fields" disabled={disabled}>
      <label className="description-field">
        Action item
        <textarea
          required
          maxLength={2000}
          rows={2}
          value={value.description}
          onChange={(e) => change("description", e.target.value)}
          placeholder="What needs to be done?"
        />
      </label>
      <label>
        Assignee
        <input
          maxLength={120}
          value={value.assignee || ""}
          onChange={(e) => change("assignee", e.target.value)}
          placeholder="Not specified"
        />
      </label>
      <label>
        Deadline
        <input
          type="date"
          value={value.due_date || ""}
          onChange={(e) => change("due_date", e.target.value)}
        />
      </label>
      <label>
        Priority
        <select
          value={value.priority || ""}
          onChange={(e) => change("priority", e.target.value)}
        >
          <option value="">Not specified</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
      </label>
    </fieldset>
  );
}

function App() {
  const [route, setRoute] = useState(location.pathname);
  const [meetings, setMeetings] = useState([]),
    [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [newMeeting, setNewMeeting] = useState(false),
    [editingTask, setEditingTask] = useState(null),
    [deletingTask, setDeletingTask] = useState(null);
  const [busy, setBusy] = useState(false),
    [query, setQuery] = useState("");
  const [filters, setFilters] = useState({
    status: "",
    priority: "",
    assignee: "",
  });
  const actionLock = useRef(false);
  const unsaved = useRef(false);
  const meetingId = /^\/meetings\/(\d+)$/.exec(route)?.[1];
  const isTasks = route === "/tasks";
  const activeMeeting = meetings.find((m) => m.id === Number(meetingId));
  useEffect(() => {
    const pop = () => {
      if (
        unsaved.current &&
        !window.confirm(
          "Leave this meeting? Unsaved notes and drafts will be discarded.",
        )
      ) {
        history.pushState({}, "", route);
        return;
      }
      unsaved.current = false;
      setRoute(location.pathname);
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [route]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 4500);
    return () => clearTimeout(timeout);
  }, [notice]);
  const navigate = (path) => {
    if (
      unsaved.current &&
      !window.confirm(
        "Leave this meeting? Unsaved notes and drafts will be discarded.",
      )
    )
      return;
    unsaved.current = false;
    history.pushState({}, "", path);
    setRoute(path);
    setQuery("");
    setError("");
  };
  async function refresh() {
    const [m, t] = await Promise.all([api("/meetings"), api("/tasks")]);
    setMeetings(m);
    setTasks(t);
  }
  useEffect(() => {
    refresh()
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  async function action(fn) {
    if (actionLock.current) return;
    actionLock.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }
  const pending = tasks.filter((t) => t.status === "pending").length;
  const completed = tasks.length - pending;
  const overdue = tasks.filter(t => t.status !== "completed" && t.due_date && t.due_date < today()).length;
  const unassigned = tasks.filter(t => !t.assignee?.trim()).length;
  const high = tasks.filter(
    (t) => t.priority === "high" && t.status === "pending",
  ).length;
  const visibleTasks = tasks.filter(
    (t) =>
      (!filters.status || t.status === filters.status) &&
      (!filters.priority || t.priority === filters.priority) &&
      (!filters.assignee || t.assignee === filters.assignee) &&
      `${t.description} ${t.assignee || ""}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const matchedMeetings = meetings.filter((m) =>
    m.title.toLowerCase().includes(query.toLowerCase()),
  );
  const taskTable = (items, compact = false) => (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th className="check-column" />
            <th>Action item</th>
            {!compact && <th>Meeting</th>}
            <th>Assignee</th>
            <th>Deadline</th>
            <th>Priority</th>
            <th>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((t) => (
            <tr key={t.id}>
              <td>
                <button
                  className={`status-button ${t.status}`}
                  disabled={busy}
                  aria-label={`Mark task ${t.status === "pending" ? "completed" : "pending"}`}
                  onClick={() =>
                    action(async () => {
                      const updated = await api(`/tasks/${t.id}`, {
                        method: "PATCH",
                        body: {
                          status:
                            t.status === "pending" ? "completed" : "pending",
                        },
                      });
                      setTasks((old) =>
                        old.map((x) => (x.id === t.id ? updated : x)),
                      );
                    })
                  }
                >
                  {t.status === "completed" ? (
                    <CircleCheck size={20} />
                  ) : (
                    <Circle size={20} />
                  )}
                </button>
              </td>
              <td>
                <span
                  className={`task-description ${t.status === "completed" ? "done" : ""}`}
                >
                  {t.description}
                </span>
                <span className={`status-text ${t.status}`}>
                  {t.status === "completed" ? "Completed" : "Pending"}
                </span>
              </td>
              {!compact && (
                <td>
                  <button
                    className="text-button meeting-link"
                    onClick={() => navigate(`/meetings/${t.meeting_id}`)}
                  >
                    {meetings.find((m) => m.id === t.meeting_id)?.title ||
                      "Meeting"}
                  </button>
                </td>
              )}
              <td>
                <Missing value={t.assignee} />
              </td>
              <td>
                <Missing value={t.due_date} date />
                {t.status !== "completed" && t.due_date && t.due_date < today() && <span className="overdue-label">Overdue</span>}
              </td>
              <td>
                <Priority value={t.priority} />
              </td>
              <td>
                <div className="row-actions">
                  <button
                    className="icon-button"
                    aria-label="Edit task"
                    onClick={() => setEditingTask({ ...t })}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    className="icon-button danger"
                    aria-label="Delete task"
                    onClick={() => setDeletingTask(t)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!items.length && (
        <div className="empty">
          <ListTodo size={28} />
          <h3>No tasks here yet</h3>
          <p>
            {isTasks && (query || Object.values(filters).some(Boolean))
              ? "Try adjusting your search or filters."
              : "Open a meeting to extract action items or add your own."}
          </p>
        </div>
      )}
    </div>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate("/");
          }}
        >
          <span className="brand-mark">
            <CheckCheck size={23} />
          </span>
          ActionDesk<span className="brand-period">.</span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav>
          <button
            className={!isTasks ? "active" : ""}
            onClick={() => navigate("/")}
          >
            <LayoutDashboard size={18} />
            Dashboard
          </button>
          <button
            className={isTasks ? "active" : ""}
            onClick={() => navigate("/tasks")}
          >
            <ListTodo size={18} />
            All tasks<span className="nav-count">{tasks.length}</span>
          </button>
        </nav>
        <div className="sidebar-tip">
          <span className="tip-icon">
            <Sparkles size={19} />
          </span>
          <h4>
            Less follow-up.
            <br />
            More follow-through.
          </h4>
          <p>Turn your meeting notes into a clear plan of action.</p>
          <span className="tip-line" />
        </div>
        <div className="sidebar-footer">
          <span className="avatar">PM</span>
          <div>
            <strong>My workspace</strong>
            <span>Project manager</span>
          </div>
          <span className="online-dot" />
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace
            <ChevronRight size={14} />
            <strong>
              {meetingId
                ? "Meeting workspace"
                : isTasks
                  ? "All tasks"
                  : "Dashboard"}
            </strong>
          </div>
          <span className="topbar-note">
            <span className="online-dot" /> A little clarity goes a long way
          </span>
        </header>
        <main>
          <div aria-live="polite">
            {notice && (
              <div className="notice">
                <CircleCheck size={17} />
                {notice}
              </div>
            )}
          </div>
          {error && (
            <div className="error" role="alert">
              <TriangleAlert size={18} />
              <span>{error}</span>
              <button
                className="icon-button"
                aria-label="Dismiss error"
                onClick={() => setError("")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {loading ? (
            <div className="page-loading">
              <LoaderCircle className="spin" size={26} />
              Loading your workspace…
            </div>
          ) : meetingId ? (
            activeMeeting ? (
              <MeetingWorkspace
                key={meetingId}
                meeting={activeMeeting}
                tasks={tasks.filter((t) => t.meeting_id === Number(meetingId))}
                taskTable={taskTable}
                action={action}
                busy={busy}
                refresh={refresh}
                navigate={navigate}
                notify={setNotice}
                unsaved={unsaved}
              />
            ) : (
              <div className="empty">
                <FileText size={30} />
                <h2>Meeting not found</h2>
                <button className="button" onClick={() => navigate("/")}>
                  Back to dashboard
                </button>
              </div>
            )
          ) : (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">
                    {isTasks
                      ? "FROM CONVERSATION TO COMPLETION"
                      : "YOUR MEETINGS, MOVING FORWARD"}
                  </div>
                  <h1>{isTasks ? "All tasks" : "Make meetings matter."}</h1>
                  <p>
                    {isTasks
                      ? "A clear view of what needs to happen next."
                      : "Capture the conversation. Keep the commitments."}
                  </p>
                </div>
                <button
                  className="button primary"
                  onClick={() => setNewMeeting(true)}
                >
                  <Plus size={18} />
                  New meeting
                </button>
              </div>
              {!isTasks && (
                <>
                  <div className="stats-grid">
                    {[
                      {
                        label: "Pending tasks",
                        count: pending,
                        icon: Clock3,
                        tone: "amber",
                        note: "Ready for the next step",
                      },
                      {
                        label: "Completed tasks",
                        count: completed,
                        icon: CircleCheck,
                        tone: "green",
                        note: "Commitments delivered",
                      },
                      {
                        label: "High priority",
                        count: high,
                        icon: Flag,
                        tone: "rose",
                        note: "Needs your attention",
                      },
                      { label: "Overdue tasks", count: overdue, icon: TriangleAlert, tone: "rose", note: "Pending past their deadline" },
                      { label: "Unassigned tasks", count: unassigned, icon: ListTodo, tone: "amber", note: "An owner has not been specified" },
                    ].map(({ label, count, icon: Icon, tone, note }) => (
                      <div className="stat-card" key={label}>
                        <div className="stat-top">
                          <span>{label}</span>
                          <span className={`stat-icon ${tone}`}>
                            <Icon size={18} />
                          </span>
                        </div>
                        <strong>{count.toString().padStart(2, "0")}</strong>
                        <p>{note}</p>
                      </div>
                    ))}
                  </div>
                  <div className="intro-banner">
                    <div className="banner-icon">
                      <Sparkles size={24} />
                    </div>
                    <div>
                      <h3>Good notes are just the beginning.</h3>
                      <p>
                        Let AI find the action items. You decide what happens
                        next.
                      </p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => setNewMeeting(true)}
                    >
                      Start a meeting
                      <ArrowRight size={16} />
                    </button>
                  </div>
                </>
              )}
              <section className="section-card">
                <div className="section-heading">
                  <div className="section-title">
                    <h2>{isTasks ? "Your action items" : "Meetings"}</h2>
                    <span className="count-badge">
                      {isTasks ? visibleTasks.length : meetings.length}
                    </span>
                  </div>
                  <label className="search">
                    <Search size={16} />
                    <input
                      aria-label={isTasks ? "Search tasks" : "Search meetings"}
                      placeholder={
                        isTasks ? "Search tasks…" : "Search meetings…"
                      }
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </label>
                </div>
                {isTasks ? (
                  <>
                    <div className="filters">
                      <span>Filter by</span>
                      <select
                        aria-label="Filter by status"
                        value={filters.status}
                        onChange={(e) =>
                          setFilters({ ...filters, status: e.target.value })
                        }
                      >
                        <option value="">All statuses</option>
                        <option value="pending">Pending</option>
                        <option value="completed">Completed</option>
                      </select>
                      <select
                        aria-label="Filter by priority"
                        value={filters.priority}
                        onChange={(e) =>
                          setFilters({ ...filters, priority: e.target.value })
                        }
                      >
                        <option value="">All priorities</option>
                        {["high", "medium", "low"].map((p) => (
                          <option key={p} value={p}>
                            {p[0].toUpperCase() + p.slice(1)}
                          </option>
                        ))}
                      </select>
                      <select
                        aria-label="Filter by assignee"
                        value={filters.assignee}
                        onChange={(e) =>
                          setFilters({ ...filters, assignee: e.target.value })
                        }
                      >
                        <option value="">All assignees</option>
                        {[
                          ...new Set(
                            tasks.map((t) => t.assignee).filter(Boolean),
                          ),
                        ]
                          .sort()
                          .map((a) => (
                            <option key={a}>{a}</option>
                          ))}
                      </select>
                      {Object.values(filters).some(Boolean) && (
                        <button
                          className="text-button"
                          onClick={() =>
                            setFilters({
                              status: "",
                              priority: "",
                              assignee: "",
                            })
                          }
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                    {taskTable(visibleTasks)}
                  </>
                ) : matchedMeetings.length ? (
                  <div className="meeting-list">
                    {matchedMeetings.map((m) => {
                      const mt = tasks.filter((t) => t.meeting_id === m.id);
                      const done = mt.filter(
                        (t) => t.status === "completed",
                      ).length;
                      return (
                        <button
                          className="meeting-row"
                          key={m.id}
                          onClick={() => navigate(`/meetings/${m.id}`)}
                        >
                          <span className="meeting-icon">
                            <FileText size={21} />
                          </span>
                          <div className="meeting-info">
                            <h3>{m.title}</h3>
                            <span>
                              <CalendarDays size={13} />
                              {dateLabel(m.meeting_date)}
                              <span className="separator">·</span>
                              {mt.length} action{" "}
                              {mt.length === 1 ? "item" : "items"}
                            </span>
                          </div>
                          <div className="meeting-progress">
                            <span>
                              {done} of {mt.length} completed
                            </span>
                            <div className="progress-track">
                              <div
                                style={{
                                  width: `${mt.length ? (done / mt.length) * 100 : 0}%`,
                                }}
                              />
                            </div>
                          </div>
                          <ChevronRight size={18} className="row-chevron" />
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="empty">
                    <div className="empty-icon">
                      <FileText size={28} />
                    </div>
                    <h3>
                      {query
                        ? "No matching meetings"
                        : "Your next great meeting starts here"}
                    </h3>
                    <p>
                      {query
                        ? "Try a different meeting title."
                        : "Add your notes, find the action items, and keep things moving."}
                    </p>
                    {!query && (
                      <button
                        className="button"
                        onClick={() => setNewMeeting(true)}
                      >
                        <Plus size={16} />
                        Create your first meeting
                      </button>
                    )}
                  </div>
                )}
                <div className="section-footer">
                  <span>
                    {isTasks
                      ? "Small steps. Real progress."
                      : "Every meeting is a chance to move something forward."}
                  </span>
                  <span>
                    <PanelsTopLeft size={13} />
                    ActionDesk
                  </span>
                </div>
              </section>
              <footer className="page-footer">
                A clearer path from said to done.
              </footer>
            </>
          )}
        </main>
      </div>
      {newMeeting && (
        <Modal
          error={error}
          title="Create a meeting"
          onClose={() => !busy && setNewMeeting(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              action(async () => {
                const meeting = await api("/meetings", {
                  method: "POST",
                  body: Object.fromEntries(data),
                });
                setMeetings((old) => [meeting, ...old]);
                setNewMeeting(false);
                navigate(`/meetings/${meeting.id}`);
                setNotice("Meeting created. Add your notes to get started.");
              });
            }}
          >
            <p className="form-intro">
              Give your conversation a home. Add notes now or come back later.
            </p>
            <label>
              Meeting title
              <input
                name="title"
                required
                maxLength={200}
                placeholder="e.g. Product launch sync"
                autoFocus
              />
            </label>
            <label>
              Meeting date
              <input
                name="meeting_date"
                type="date"
                required
                defaultValue={today()}
              />
            </label>
            <label>
              Meeting notes <span className="optional">Optional</span>
              <textarea
                name="raw_notes"
                maxLength={30000}
                rows={5}
                placeholder="Paste the conversation, decisions, and commitments…"
              />
            </label>
            <div className="modal-footer">
              <button
                type="button"
                className="button"
                disabled={busy}
                onClick={() => setNewMeeting(false)}
              >
                Cancel
              </button>
              <button className="button primary" disabled={busy}>
                {busy && <LoaderCircle size={16} className="spin" />}Create
                meeting
                <ArrowRight size={16} />
              </button>
            </div>
          </form>
        </Modal>
      )}
      {editingTask && (
        <Modal
          error={error}
          title="Edit action item"
          onClose={() => !busy && setEditingTask(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                const { description, assignee, due_date, priority, status } =
                  editingTask;
                const updated = await api(`/tasks/${editingTask.id}`, {
                  method: "PATCH",
                  body: { description, assignee, due_date, priority, status },
                });
                setTasks((old) =>
                  old.map((t) => (t.id === updated.id ? updated : t)),
                );
                setEditingTask(null);
                setNotice("Task updated.");
              });
            }}
          >
            <TaskFields
              value={editingTask}
              onChange={setEditingTask}
              disabled={busy}
            />
            <label>
              Status
              <select
                value={editingTask.status}
                onChange={(e) =>
                  setEditingTask({ ...editingTask, status: e.target.value })
                }
              >
                <option value="pending">Pending</option>
                <option value="completed">Completed</option>
              </select>
            </label>
            <div className="modal-footer">
              <button
                className="button"
                type="button"
                disabled={busy}
                onClick={() => setEditingTask(null)}
              >
                Cancel
              </button>
              <button className="button primary" disabled={busy}>
                Save changes
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deletingTask && (
        <Modal
          error={error}
          title="Delete action item?"
          onClose={() => !busy && setDeletingTask(null)}
        >
          <p className="form-intro">
            “{deletingTask.description}” will be permanently removed.
          </p>
          <div className="modal-footer">
            <button
              className="button"
              disabled={busy}
              onClick={() => setDeletingTask(null)}
            >
              Cancel
            </button>
            <button
              className="button destructive"
              disabled={busy}
              onClick={() =>
                action(async () => {
                  await api(`/tasks/${deletingTask.id}`, { method: "DELETE" });
                  setTasks((old) =>
                    old.filter((t) => t.id !== deletingTask.id),
                  );
                  setDeletingTask(null);
                  setNotice("Task deleted.");
                })
              }
            >
              Delete task
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function MeetingWorkspace({
  meeting,
  tasks,
  taskTable,
  action,
  busy,
  refresh,
  navigate,
  notify,
  unsaved,
}) {
  const [notes, setNotes] = useState(meeting.raw_notes),
    [title, setTitle] = useState(meeting.title),
    [date, setDate] = useState(meeting.meeting_date);
  const [drafts, setDrafts] = useState([]),
    [extracted, setExtracted] = useState(false);
  const [transcriptOverflow, setTranscriptOverflow] = useState("");
  const dirty =
    notes !== meeting.raw_notes ||
    title !== meeting.title ||
    date !== meeting.meeting_date;
  unsaved.current = dirty || drafts.length > 0;
  useEffect(
    () => () => {
      unsaved.current = false;
    },
    [unsaved],
  );
  useEffect(() => {
    const guard = (e) => {
      if (dirty || drafts.length) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, drafts.length]);
  async function saveNotes() {
    await api(`/meetings/${meeting.id}`, {
      method: "PATCH",
      body: { title, meeting_date: date, raw_notes: notes },
    });
    await refresh();
  }
  const leave = () => navigate("/");
  return (
    <>
      <button className="text-button back-link" onClick={leave}>
        <ArrowLeft size={15} />
        All meetings
      </button>
      <div className="page-heading">
        <div>
          <div className="eyebrow">MEETING WORKSPACE</div>
          <h1>{meeting.title}</h1>
          <p>
            <CalendarDays size={14} />
            {dateLabel(meeting.meeting_date)}
            <span className="separator">·</span>
            {tasks.length} saved action items
          </p>
        </div>
        <span className="badge neutral">
          <FileText size={13} />
          {dirty ? "Unsaved changes" : "Notes saved"}
        </span>
      </div>
      <div className="workspace-grid">
        <section className="section-card notes-card">
          <div className="section-heading">
            <div className="section-title">
              <FileText size={18} />
              <h2>Meeting notes</h2>
            </div>
            <button
              className="text-button"
              disabled={busy || !!notes.trim()}
              onClick={() => {
                setNotes(sample);
                setDate("2026-12-19");
              }}
            >
              Use sample notes
            </button>
          </div>
          <div className="notes-body">
            <div className="meeting-meta">
              <label>
                Title
                <input
                  required
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <label>
                Date
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
            </div>
            <label className="notes-label">
              The conversation
              <textarea
                maxLength={30000}
                rows={17}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="What was discussed? Paste your notes here. Include commitments, owners, and deadlines where you have them."
              />
            </label>
            <div className="notes-caption">
              <span>{notes.length.toLocaleString()} / 30,000 characters</span>
              <span>Changes are saved when you extract.</span>
            </div>
            <Recorder disabled={busy} onText={text => setNotes(current => {
              const appended = `${current}${current ? "\n\n" : ""}${text}`;
              if (appended.length > 30000) { setTranscriptOverflow(text); return current; }
              return appended;
            })} />
            {transcriptOverflow && <label>Transcription exceeds the notes limit. Copy this text before leaving.<textarea readOnly value={transcriptOverflow} /></label>}
            <div className="notes-actions">
              <button
                className="button"
                disabled={busy || !dirty || !title.trim() || !date}
                onClick={() =>
                  action(async () => {
                    await saveNotes();
                    notify("Meeting notes saved.");
                  })
                }
              >
                Save notes
              </button>
              <button
                className="button primary"
                disabled={
                  busy ||
                  !notes.trim() ||
                  !title.trim() ||
                  !date ||
                  drafts.length > 0
                }
                onClick={() =>
                  action(async () => {
                    await saveNotes();
                    const result = await api(
                      `/meetings/${meeting.id}/extract`,
                      { method: "POST" },
                    );
                    setDrafts(result.tasks);
                    setExtracted(true);
                    notify(
                      result.tasks.length
                        ? "Action items extracted. Review them before saving."
                        : "No actionable commitments found. You can add tasks manually.",
                    );
                  })
                }
              >
                {busy ? (
                  <LoaderCircle className="spin" size={16} />
                ) : (
                  <Sparkles size={16} />
                )}
                Extract action items
              </button>
            </div>
          </div>
        </section>
        <section className="section-card draft-card">
          <div className="section-heading">
            <div className="section-title">
              <Sparkles size={18} />
              <h2>Review action items</h2>
              <span className="count-badge">{drafts.length}</span>
            </div>
          </div>
          <div className="draft-intro">
            <span className="badge neutral">DRAFTS</span>
            <p>
              You're in control. Review and edit each item before adding it to
              your task list.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              action(async () => {
                await api(`/meetings/${meeting.id}/tasks`, {
                  method: "POST",
                  body: { tasks: drafts },
                });
                setDrafts([]);
                setExtracted(false);
                await refresh();
                notify("Approved action items saved.");
              });
            }}
          >
            {drafts.length ? (
              <div className="draft-list">
                {drafts.map((draft, i) => (
                  <article className="draft-item" key={i}>
                    <div className="draft-item-heading">
                      <span>ACTION ITEM {String(i + 1).padStart(2, "0")}</span>
                      <button
                        type="button"
                        className="icon-button danger"
                        disabled={busy}
                        aria-label={`Remove draft ${i + 1}`}
                        onClick={() =>
                          setDrafts((old) =>
                            old.filter((_, index) => index !== i),
                          )
                        }
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <TaskFields
                      disabled={busy}
                      value={draft}
                      onChange={(value) =>
                        setDrafts((old) =>
                          old.map((t, index) => (index === i ? value : t)),
                        )
                      }
                    />
                    {(!draft.assignee || !draft.due_date) && (
                      <p className="missing">
                        <TriangleAlert size={12} />
                        Some details are not specified. You can fill them in
                        later.
                      </p>
                    )}
                  </article>
                ))}
              </div>
            ) : (
              <div className="empty draft-empty">
                <span className="empty-icon">
                  <ListTodo size={26} />
                </span>
                <h3>
                  {extracted
                    ? "No commitments found"
                    : "Give your notes a next step"}
                </h3>
                <p>
                  {extracted
                    ? "Add an action item manually, or update your notes and extract again."
                    : "Extract action items from your notes, or add one yourself."}
                </p>
              </div>
            )}
            <div className="draft-actions">
              <button
                className="button"
                type="button"
                disabled={busy || drafts.length >= 100}
                onClick={() => setDrafts((old) => [...old, emptyTask()])}
              >
                <Plus size={16} />
                Add manually
              </button>
              <button
                className="button primary"
                disabled={busy || !drafts.length}
              >
                {busy ? (
                  <LoaderCircle className="spin" size={16} />
                ) : (
                  <Check size={16} />
                )}
                Approve & save{drafts.length ? ` (${drafts.length})` : ""}
              </button>
            </div>
          </form>
        </section>
      </div>
      <ParticipantAllocation meetingId={meeting.id} tasks={tasks} api={api} action={action} busy={busy} taskTable={taskTable} />
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
