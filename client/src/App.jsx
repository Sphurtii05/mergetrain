import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, clearToken, getToken, request, saveToken, tokenExpired } from "./api.js";
import { exampleA, exampleB } from "./examples.js";

const icons = { queued: "◷", merged: "✓", rejected: "!" };
const labels = { queued: "Queued", merged: "Merged", rejected: "Rejected" };

function go(path) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);
  return path;
}

function Message({ error, info }) {
  if (!error && !info) return null;
  return <div className={error ? "notice error-notice" : "notice"} role={error ? "alert" : "status"}>{error || info}</div>;
}

function Loading({ label = "Loading…" }) {
  return <p className="loading" role="status"><span className="spinner" />{label}</p>;
}

function IconStatus({ status }) {
  const icon = icons[status] ?? "•";
  const label = labels[status] ?? status?.[0]?.toUpperCase() + status?.slice(1);
  return <span className={`status status-${status}`}><span aria-hidden="true">{icon}</span>{label}</span>;
}

function AuthPage({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api(`/api/auth/${mode === "login" ? "login" : "register"}`,
        request("POST", { email, password }));
      saveToken(result.token);
      onLogin(result.user);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-mark"><span className="brand-signal">MT</span><span>MergeTrain</span></div>
      <section className="auth-panel">
        <p className="eyebrow">MERGE QUEUE CONTROL</p>
        <h1>{mode === "login" ? "Welcome back" : "Create your account"}</h1>
        <p className="muted">{mode === "login" ? "Sign in to follow your changes to main." : "Join the train and submit your first change."}</p>
        <Message error={error} />
        <form onSubmit={submit} className="form-stack">
          <label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Password<input type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength="8" maxLength="72" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button className="button primary wide" disabled={busy}>{busy ? "Working…" : mode === "login" ? "Sign in" : "Create account"}</button>
        </form>
        <p className="auth-switch">{mode === "login" ? "New to MergeTrain?" : "Already have an account?"}{" "}
          <button className="text-button" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
            {mode === "login" ? "Register" : "Sign in"}
          </button>
        </p>
      </section>
      <p className="auth-caption">One clear track from change to main.</p>
    </main>
  );
}

function Header({ user, active, onLogout, onNew }) {
  const items = [["/", "Queue"], ["/new", "New change"], ["/main", "Main"]];
  return (
    <header className="topbar">
      <button className="brand" onClick={() => go("/")} aria-label="MergeTrain queue home">
        <span className="brand-signal">MT</span><span>MergeTrain</span>
      </button>
      <nav className="nav-links" aria-label="Main navigation">
        {items.map(([href, label]) => <button key={href} className={active === href ? "nav-link active" : "nav-link"} onClick={() => href === "/new" ? onNew() : go(href)}>{label}</button>)}
      </nav>
      <div className="user-area"><span className="user-email">{user?.email}</span><button className="button quiet small" onClick={onLogout}>Sign out</button></div>
    </header>
  );
}

function readableReason(reason = "") {
  if (!reason) {
    return {
      plain: "This change was rejected, but no reason was saved.",
      reference: null
    };
  }

  const ref = reason.match(/Reference target ["']([^"']+)["'] does not exist/i);

  if (ref) {
    return {
      plain: `This change points to a value that is no longer there: ${ref[1]}`,
      reference: ref[1]
    };
  }

  if (/stale edit/i.test(reason)) {
    const target = reason.match(/in (.+?) at (.+?):/);

    return {
      plain: target
        ? `The value at ${target[1]} ${target[2]} changed before this train arrived.`
        : "A value this change edits has changed since its snapshot.",
      reference: null
    };
  }

  return {
    plain: reason || "The configuration did not pass validation.",
    reference: null
  };
}

function QueuePage({ user, onChanged, onNew }) {
  const [changes, setChanges] = useState(null);
  const [error, setError] = useState("");
  const [changedIds, setChangedIds] = useState([]);
  const previousStatuses = useRef({});
  const [lastUpdate, setLastUpdate] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const next = await api("/api/changes");
      setChanges(next);
      setError("");
      setLastUpdate(Date.now());
      setChangedIds(next.filter((change) => previousStatuses.current[change.id] &&
        previousStatuses.current[change.id] !== change.status).map((change) => change.id));
      previousStatuses.current = Object.fromEntries(next.map((change) => [change.id, change.status]));
    } catch (reason) {
      setError(reason.message);
    }
  }, []);
  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  const queued = useMemo(() => (changes ?? []).filter((change) => change.status === "queued").sort((a, b) => a.queuePosition - b.queuePosition), [changes]);
  const merged = useMemo(() => (changes ?? []).filter((change) => change.status === "merged"), [changes]);
  const rejected = useMemo(() => (changes ?? []).filter((change) => change.status === "rejected"), [changes]);

  if (changes === null && !error) return <Loading label="Reading the signal board…" />;
  return (
    <main className="page">
      <div className="page-heading heading-row">
        <div><p className="eyebrow">LIVE QUEUE · refreshes every 3 seconds</p><h1>Signal board</h1><p className="muted">Follow each change from its snapshot to main.</p></div>
        <button className="button primary" onClick={onNew}>＋ New change</button>
      </div>
      <Message error={error} />
      {changes?.length === 0 ? (
        <section className="empty-board">
          <span className="empty-icon" aria-hidden="true">↗</span>
          <h2>The track is clear</h2><p>No changes are moving yet. Load an example to see how a change travels.</p>
          <button className="button primary" onClick={() => { onChanged(exampleA); }}>Load example A</button>
        </section>
      ) : (
        <>
          <section className="track-panel">
            <div className="track-heading"><div><p className="eyebrow">IN MERGE ORDER</p><h2>Next to main</h2></div><span className="updated-note">{lastUpdate ? "Live" : ""} <span className="live-dot" /></span></div>
            <div className="train-track">
              <div className="main-station"><span className="station-mark">M</span><strong>main</strong><small>current</small></div>
              <div className="rail-segment" aria-hidden="true" />
              {queued.length === 0 ? <div className="track-empty">No changes waiting to merge.</div> : queued.map((change, index) => (
                <div className="train-car-wrap" key={change.id}>
                  <div className="rail-segment" aria-hidden="true" />
                  <button className={`train-car ${changedIds.includes(change.id) ? "status-changed" : ""}`} onClick={() => go(`/changes/${change.id}`)}>
                    <span className="car-number">#{change.queuePosition ?? index + 1}</span><strong>{change.title}</strong>
                    <IconStatus status="queued" /><small>revision {change.revision}</small>
                  </button>
                </div>
              ))}
              <div className="rail-end" aria-hidden="true" />
            </div>
          </section>
          <div className="history-sections">
            <HistorySection title="Merged" status="merged" changes={merged} changedIds={changedIds} user={user} onChanged={onChanged} />
            <HistorySection title="Rejected · left the track" status="rejected" changes={rejected} changedIds={changedIds} user={user} onChanged={onChanged} />
          </div>
        </>
      )}
      <p className="polling-note">Board updates automatically · <time>{lastUpdate ? new Date(lastUpdate).toLocaleTimeString() : "waiting"}</time></p>
    </main>
  );
}

function HistorySection({ title, status, changes, changedIds, user, onChanged }) {
  if (!changes.length) return null;
  return (
    <section className={`history-section history-${status}`}>
      <div className="history-heading"><span className="history-icon" aria-hidden="true">{icons[status]}</span><h2>{title}</h2><span className="count">{changes.length}</span></div>
      <div className="history-list">
        {changes.map((change) => {
          const reason = readableReason(change.rejectionReason);
          return (
            <article key={change.id} className={`history-item ${changedIds.includes(change.id) ? "status-changed" : ""}`}>
              <button className="history-title" onClick={() => go(`/changes/${change.id}`)}><IconStatus status={status} /><strong>{change.title}</strong><span className="arrow" aria-hidden="true">→</span></button>
              {status === "rejected" && <div className="reason-callout"><span className="broken-ref-icon" aria-hidden="true">↘</span><div><strong>{reason.plain}</strong>{reason.reference && <code className="broken-reference">{reason.reference}</code>}<details><summary>Raw check error</summary><code className="raw-error">{change.rejectionReason}</code></details></div></div>}
              {status === "rejected" && String(change.owner) === String(user?.id) && <button className="text-button resubmit-link" onClick={() => { onChanged(change); }}>Edit and resubmit <span aria-hidden="true">↗</span></button>}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function changedLines(before, after) {
  const oldLines = JSON.stringify(before, null, 2).split("\n");
  const newLines = JSON.stringify(after, null, 2).split("\n");
  const length = Math.max(oldLines.length, newLines.length);
  return {
    before: Array.from({ length }, (_, index) => ({ text: oldLines[index] ?? "", changed: oldLines[index] !== newLines[index] })),
    after: Array.from({ length }, (_, index) => ({ text: newLines[index] ?? "", changed: oldLines[index] !== newLines[index] })),
  };
}

function Diff({ before, after }) {
  if (before == null || after == null) return null;
  const diff = changedLines(before, after);
  return (
    <div className="diff-grid">
      {[["Before", diff.before], ["After", diff.after]].map(([label, lines]) => (
        <section className="diff-pane" key={label}>
          <h3>{label}</h3>
          <pre>{lines.map((line, index) => <span className={line.changed ? "diff-line changed" : "diff-line"} key={index}><i>{String(index + 1).padStart(2, "0")}</i>{line.text || " "}</span>)}</pre>
        </section>
      ))}
    </div>
  );
}

function EditorPage({ user, initialChange, onSubmitted }) {
  const [changeId, setChangeId] = useState(initialChange?.id ?? null);
  const [title, setTitle] = useState(initialChange?.title ?? "");
  const [editsText, setEditsText] = useState(JSON.stringify(initialChange?.edits ?? [], null, 2));
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [editing, setEditing] = useState(Boolean(initialChange));
  const [existing, setExisting] = useState(initialChange);

  useEffect(() => {
    setChangeId(initialChange?.id ?? null);
    setTitle(initialChange?.title ?? "");
    setEditsText(JSON.stringify(initialChange?.edits ?? [], null, 2));
    setPreview(null);
    setEditing(Boolean(initialChange));
    setExisting(initialChange);
  }, [initialChange]);

  function loadExample(example) {
    setTitle(example.title);
    setEditsText(JSON.stringify(example.edits, null, 2));
    setPreview(null);
    setError("");
    setInfo("Example loaded. Preview it to check the change.");
  }

  async function saveAndPreview(event) {
    event?.preventDefault();
    setError("");
    setInfo("");
    let edits;
    try {
      edits = JSON.parse(editsText);
      if (!Array.isArray(edits)) throw new Error("Edits must be a JSON array.");
    } catch (reason) {
      setError(`Check the JSON edits: ${reason.message}`);
      return;
    }
    setBusy(true);
    try {
      let saved;
      if (changeId) {
        saved = await api(`/api/changes/${changeId}`, request("PUT", { title, edits }));
      } else {
        saved = await api("/api/changes", request("POST", { title, edits }));
        setChangeId(saved.id);
      }
      setExisting(saved);
      setEditing(true);
      const result = await api(`/api/changes/${saved.id}/preview`, request("POST", {}));
      setPreview(result);
      setInfo(result.valid ? "Preview is valid. Ready to add to queue." : "Preview has validation errors.");
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitChange() {
    if (!changeId) return;
    setBusy(true);
    setError("");
    try {
      const submitted = await api(`/api/changes/${changeId}/submit`, request("POST", {}));
      onSubmitted(submitted);
      go("/");
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  const isOwner = existing && String(existing.owner) === String(user?.id);
  return (
    <main className="page">
      <div className="page-heading"><p className="eyebrow">{existing?.status === "rejected" ? "RETURNING TO THE TRACK" : "CHANGE AUTHORING"}</p><h1>{existing?.status === "rejected" ? "Edit rejected change" : editing ? "Edit change" : "New change"}</h1><p className="muted">Make one focused edit, preview it against main, then send it down the line.</p></div>
      <Message error={error} info={info} />
      <div className="editor-layout">
        <form className="editor-form" onSubmit={saveAndPreview}>
          <label>Change title<input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength="200" placeholder="e.g. Update orders service port" /></label>
          <div className="editor-label-row"><label htmlFor="edits-json">Edits <span className="muted">(JSON array)</span></label><div className="example-actions"><button type="button" className="button quiet small" onClick={() => loadExample(exampleA)}>Load example A</button><button type="button" className="button quiet small" onClick={() => loadExample(exampleB)}>Load example B</button></div></div>
          <textarea id="edits-json" className="code-editor" spellCheck="false" value={editsText} onChange={(event) => { setEditsText(event.target.value); setPreview(null); }} />
          <p className="field-hint">Each edit names a file, JSON Pointer path, and JSON value.</p>
          <div className="editor-actions"><button className="button secondary" disabled={busy}>{busy ? "Checking…" : "Preview change"}</button>
            {changeId && <button type="button" className="button primary" disabled={busy || !preview?.valid || !isOwner} onClick={submitChange}>{existing?.status === "rejected" ? "Edit and resubmit" : "Add to queue"}</button>}
          </div>
        </form>
        <aside className="editor-note"><span className="note-icon" aria-hidden="true">i</span><div><strong>Start from a working example</strong><p>Example A updates a database URL and its reference. Example B adds another reference. Try them in sequence to see how the queue catches broken links.</p></div></aside>
      </div>
      {preview && <section className="preview-section">
        <div className="preview-heading"><div><p className="eyebrow">CONFIGURATION CHECK</p><h2>Preview result</h2></div><span className={preview.valid ? "validation-pill valid" : "validation-pill invalid"}>{preview.valid ? "✓ Valid" : "! Needs changes"}</span></div>
        <Diff before={preview.beforeFiles} after={preview.afterFiles} />
        {!preview.valid && <ErrorList errors={preview.errors} />}
      </section>}
    </main>
  );
}

function ErrorList({ errors = [] }) {
  return <div className="validation-errors"><h3>Check details</h3>{errors.length ? errors.map((error, index) => <div key={`${error.code}-${index}`} className="validation-error"><strong>{error.message}</strong>{error.file && <code>{error.file}{error.path}</code>}</div>) : <p>The edit could not be applied.</p>}</div>;
}

function DetailPage({ id, user, onEdit }) {
  const [change, setChange] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    Promise.all([api(`/api/changes/${id}`), api(`/api/changes/${id}/preview`, request("POST", {}))])
      .then(([record, diff]) => { if (alive) { setChange(record); setPreview(diff); } })
      .catch((reason) => { if (alive) setError(reason.message); });
    return () => { alive = false; };
  }, [id]);
  if (error) return <main className="page"><Message error={error} /><button className="button quiet" onClick={() => go("/")}>Back to queue</button></main>;
  if (!change) return <Loading label="Loading change…" />;
  const owner = String(change.owner) === String(user?.id);
  const reason = readableReason(change.rejectionReason);
  return (
    <main className="page">
      <button className="back-link" onClick={() => go("/")}>← Signal board</button>
      <div className="page-heading detail-heading"><div><p className="eyebrow">CHANGE · REVISION {change.revision}</p><h1>{change.title}</h1><div className="detail-meta"><IconStatus status={change.status} /><span>Position {change.queuePosition ?? "—"}</span></div></div>
        {change.status === "rejected" && owner && <button className="button primary" onClick={() => onEdit(change)}>Edit and resubmit</button>}
      </div>
      {change.status === "rejected" && <div className="reason-callout detail-reason"><span className="broken-ref-icon" aria-hidden="true">↘</span><div><strong>{reason.plain}</strong>{reason.reference && <code className="broken-reference">{reason.reference}</code>}<details><summary>Raw check error</summary><code className="raw-error">{change.rejectionReason}</code></details></div></div>}
      <section className="detail-section"><div className="section-title"><h2>Edits</h2><span className="muted">JSON</span></div><pre className="json-block">{JSON.stringify(change.edits, null, 2)}</pre></section>
      {preview && <section className="detail-section"><div className="section-title"><h2>Before and after</h2><span className={preview.valid ? "validation-pill valid" : "validation-pill invalid"}>{preview.valid ? "✓ Valid" : "! Invalid"}</span></div><Diff before={preview.beforeFiles} after={preview.afterFiles} />{!preview.valid && <ErrorList errors={preview.errors} />}</section>}
    </main>
  );
}

function MainPage() {
  const [main, setMain] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api("/api/main").then(setMain).catch((reason) => setError(reason.message));
  }, []);
  if (error) return <main className="page"><Message error={error} /></main>;
  if (!main) return <Loading label="Loading main…" />;
  return <main className="page"><div className="page-heading"><p className="eyebrow">SOURCE OF TRUTH</p><h1>Main configuration</h1><p className="muted">Current merged version</p></div><div className="main-version"><span className="station-mark">M</span><div><span className="eyebrow">CURRENT VERSION</span><strong>v{main.versionNumber}</strong></div><IconStatus status="merged" /></div><div className="main-files">{Object.entries(main.files).map(([name, value]) => <section key={name} className="main-file"><h2><span aria-hidden="true">▤</span>{name}</h2><pre>{JSON.stringify(value, null, 2)}</pre></section>)}</div></main>;
}

export default function App() {
  const path = usePath();
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem("mergetrain-user");
    try { return stored ? JSON.parse(stored) : null; } catch { return null; }
  });
  const [draftToEdit, setDraftToEdit] = useState(null);
  const [forcedAuth, setForcedAuth] = useState(tokenExpired());

  useEffect(() => {
    const expired = () => {
      setUser(null);
      setForcedAuth(true);
      localStorage.removeItem("mergetrain-user");
    };
    window.addEventListener("auth-expired", expired);
    if (tokenExpired()) {
      clearToken();
      setForcedAuth(true);
    }
    return () => window.removeEventListener("auth-expired", expired);
  }, []);

  function login(nextUser) {
    localStorage.setItem("mergetrain-user", JSON.stringify(nextUser));
    setUser(nextUser);
    setForcedAuth(false);
    go("/");
  }
  function logout() {
    clearToken();
    localStorage.removeItem("mergetrain-user");
    setUser(null);
    setForcedAuth(true);
  }
  function editChange(change) {
    setDraftToEdit(change);
    go("/new");
  }
  function newChange() {
    setDraftToEdit(null);
    go("/new");
  }

  if (forcedAuth || !getToken()) return <AuthPage onLogin={login} />;

  let page;
  if (path === "/new") page = <EditorPage key={draftToEdit?.id ?? "new"} user={user} initialChange={draftToEdit} onSubmitted={() => setDraftToEdit(null)} />;
  else if (path.startsWith("/changes/")) page = <DetailPage id={decodeURIComponent(path.split("/")[2])} user={user} onEdit={editChange} />;
  else if (path === "/main") page = <MainPage />;
  else page = <QueuePage user={user} onChanged={editChange} onNew={newChange} />;

  return <div className="app-shell"><Header user={user} active={path === "/new" ? "/new" : path === "/main" ? "/main" : "/"} onLogout={logout} onNew={newChange} />{page}<footer className="footer"><span>MergeTrain</span><span>Changes move forward, safely.</span></footer></div>;
}
