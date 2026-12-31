import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

const QueueTrain3D = lazy(() => import("./QueueTrain3D.jsx"));
const STORAGE_KEY = "mergetrain-queue-train-v1";
const terminalStatuses = new Set(["merged", "rejected"]);
let memoryState;

function emptyState() {
  return { initialized: false, seen: [], pending: [], lastRun: [], statuses: {}, displayVersion: null };
}

function isOutcome(value) {
  return value && typeof value === "object" && typeof value.id === "string" &&
    typeof value.title === "string" && terminalStatuses.has(value.status);
}

function readState() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (!saved) return memoryState ?? emptyState();
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== "object") return memoryState ?? emptyState();
    const fresh = emptyState();
    memoryState = {
      ...fresh,
      ...parsed,
      initialized: Boolean(parsed.initialized),
      seen: Array.isArray(parsed.seen) ? parsed.seen.map(String) : [],
      pending: Array.isArray(parsed.pending) ? parsed.pending.filter(isOutcome) : [],
      lastRun: Array.isArray(parsed.lastRun) ? parsed.lastRun.filter(isOutcome) : [],
      statuses: parsed.statuses && typeof parsed.statuses === "object" ? parsed.statuses : {},
      displayVersion: Number.isFinite(parsed.displayVersion) ? parsed.displayVersion : null,
    };
    return memoryState;
  } catch {
    return memoryState ?? emptyState();
  }
}

function writeState(state) {
  memoryState = state;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // In-memory playback remains available when browser storage is blocked.
  }
}

function outcomeFor(change) {
  return {
    id: String(change.id),
    title: change.title,
    status: change.status,
    rejectionReason: change.rejectionReason,
    queuePosition: change.queuePosition,
    owner: change.owner,
  };
}

function compareQueueOrder(a, b) {
  const aPosition = Number.isFinite(a.queuePosition) ? a.queuePosition : Number.MAX_SAFE_INTEGER;
  const bPosition = Number.isFinite(b.queuePosition) ? b.queuePosition : Number.MAX_SAFE_INTEGER;
  return aPosition - bPosition;
}

function Engine({ version, reducedMotion }) {
  return (
    <div className="queue-engine" aria-label={`main version ${version ?? "unknown"}`}>
      <svg viewBox="0 0 182 102" role="img" aria-hidden="true">
        {reducedMotion
          ? <><circle className="engine-smoke" cx="43" cy="17" r="7" /><circle className="engine-smoke" cx="61" cy="24" r="5" /></>
          : <><motion.circle className="engine-smoke smoke-one" cx="43" cy="17" r="7" animate={{ y: [0, -9, -16], opacity: [0.35, 0.3, 0] }} transition={{ duration: 2.2, repeat: Infinity, ease: "easeOut" }} />
            <motion.circle className="engine-smoke smoke-two" cx="61" cy="24" r="5" animate={{ y: [0, -7, -13], opacity: [0.28, 0.24, 0] }} transition={{ duration: 2.6, repeat: Infinity, ease: "easeOut", delay: 0.8 }} /></>}
        <path d="M34 39h84l14 18v25H28V49z" className="engine-body" />
        <path d="M40 47h30v17H40zM78 46h33v11H78z" className="engine-window" />
        <path d="M119 57h23l11 11v14h-25z" className="engine-nose" />
        <path d="M28 77h124v8H28z" className="engine-base" />
        {[55, 111].map((cx) => reducedMotion
          ? <g className="engine-wheel" key={cx}><circle cx={cx} cy="82" r="10" /><path d={`M${cx} 73v18M${cx - 9} 82h18`} /></g>
          : <motion.g key={cx} className="engine-wheel" style={{ transformBox: "fill-box", transformOrigin: "center" }} animate={{ rotate: 360 }} transition={{ duration: 1.25, repeat: Infinity, ease: "linear" }}>
            <circle cx={cx} cy="82" r="10" /><path d={`M${cx} 73v18M${cx - 9} 82h18`} />
          </motion.g>)}
        <text x="89" y="36" textAnchor="middle" className="engine-main">main</text>
        <text x="89" y="70" textAnchor="middle" className="engine-version">v{version ?? "—"}</text>
      </svg>
    </div>
  );
}

function Coach({ change, index, onOpen }) {
  return (
    <button type="button" className="queue-coach" onClick={() => onOpen(change)}>
      <span className="coach-position">#{change.queuePosition ?? index + 1}</span>
      <strong title={change.title}>{change.title}</strong>
      <span className="coach-revision">revision {change.revision}</span>
      <svg viewBox="0 0 132 20" aria-hidden="true" className="coach-wheels">
        <circle cx="30" cy="9" r="7" /><circle cx="103" cy="9" r="7" />
        <path d="M30 3v12m-6-6h12m61-6v12m-6-6h12" />
      </svg>
    </button>
  );
}

class SceneErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFailure();
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function QueueTrain2DScene({ active, phase, queued, visibleVersion, reducedMotion, isNarrow, onOpen, onResubmit, userId }) {
  const signal = active ? (phase === "checking" ? "checking" : active.status) : "ready";
  const travel = active?.status === "rejected"
    ? (isNarrow ? { x: [0, 32, 86], y: [0, 17, 68], rotate: [0, 6, 82] } : { x: [0, 56, 170], y: [0, 20, 78], rotate: [0, 6, 82] })
    : isNarrow ? { x: [0, 0, 0], y: [91, -5, 0], rotate: [0, 0, 0] }
      : { x: [210, -7, 0], y: [0, -5, 0], rotate: [0, 0, 0] };
  const startPosition = active?.status === "merged" && !isNarrow
    ? { x: 210, y: 0 }
    : active?.status === "rejected" && isNarrow ? { x: 0, y: 91 } : { x: 0, y: 0 };

  return (
    <div className="queue-train-scene">
      <div className="queue-train-line" aria-hidden="true" />
      <svg className="switch-branch" viewBox="0 0 200 120" aria-hidden="true">
        <path d="M0 40 C60 40 54 102 126 102 H198" />
        <path d="M0 47 C54 47 50 110 126 110 H198" />
        <path d="M19 28v29m21-22v25m20-13v18m20 0v20m20 0v20m22-3v18m23-11v18m21-10v18" className="switch-sleeper" />
      </svg>
      <div className="queue-train-cars">
        <Engine version={visibleVersion} reducedMotion={reducedMotion} />
        {queued.map((change, index) => <Coach key={change.id} change={change} index={index} onOpen={onOpen} />)}
      </div>
      <div className="run-lane" aria-live="polite" aria-atomic="true">
        {active && (
          <>
            <motion.svg className="run-track-art" viewBox="0 0 700 92" preserveAspectRatio="none" aria-hidden="true"
              animate={phase === "outcome" && active.status === "rejected" && !reducedMotion ? { x: [0, -3, 3, 0] } : { x: 0 }}
              transition={{ duration: 0.34, repeat: phase === "outcome" && active.status === "rejected" && !reducedMotion ? 1 : 0 }}>
              <path d="M0 54H700M0 62H700" className="run-rail" />
              <path d="M0 54 C100 54 86 84 190 84 H280" className="run-side-rail" />
              <path d="M18 45v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25m28-25v25" className="run-sleepers" />
            </motion.svg>
            {phase === "checking" && !reducedMotion && <motion.span className="scan-line" initial={{ x: "-20%" }} animate={{ x: "120%" }} transition={{ duration: 0.9, ease: "linear" }} />}
            <motion.div
              className={`outcome-coach outcome-${active.status}`}
              initial={reducedMotion ? false : { ...startPosition, rotate: 0, opacity: 1 }}
              animate={phase === "checking"
                ? { ...startPosition, rotate: 0, opacity: 1 }
                : { ...travel, opacity: 1 }}
              transition={{ duration: reducedMotion ? 0 : 1.1, ease: "easeInOut" }}
            >
              <span className="coach-position">{active.status === "merged" ? "✓ MERGED" : "↘ REJECTED"}</span>
              <strong title={active.title}>{active.title}</strong>
              {active.status === "rejected" && phase === "outcome" && <span className="outcome-reason">{active.rejectionReason || "Validation failed"}</span>}
              {active.status === "rejected" && phase === "outcome" && userId != null &&
                String(active.owner) === String(userId) &&
                <button type="button" className="text-button resubmit-link" onClick={() => onResubmit(active)}>Edit and resubmit</button>}
              {phase === "outcome" && active.status === "rejected" && !reducedMotion && <motion.span className="dust-puff" animate={{ opacity: [0, 0.75, 0], scale: [0.6, 1.2, 1.7] }} transition={{ duration: 1.1 }} />}
            </motion.div>
          </>
        )}
      </div>
    </div>
  );
}

export default function QueueTrain({ changes, submittedChange, onSubmittedConsumed, mainVersion, onOpen, onResubmit, user }) {
  const reducedMotion = useReducedMotion();
  const [stored, setStored] = useState(readState);
  const storedRef = useRef(stored);
  const [pending, setPending] = useState(stored.pending);
  const [active, setActive] = useState(null);
  const [phase, setPhase] = useState("idle");
  const [isNarrow, setIsNarrow] = useState(() => window.matchMedia("(max-width: 740px)").matches);
  const [displayVersion, setDisplayVersion] = useState(stored.displayVersion ?? mainVersion ?? null);
  const [sceneFailed, setSceneFailed] = useState(false);
  const running = useRef(false);
  const pendingRef = useRef(pending);
  const lastHeadId = pending[0]?.id;
  const failScene = useCallback(() => setSceneFailed(true), []);

  function commitState(next) {
    storedRef.current = next;
    setStored(next);
    writeState(next);
  }

  useEffect(() => {
    const query = window.matchMedia("(max-width: 740px)");
    const update = () => setIsNarrow(query.matches);
    update();
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);

  useEffect(() => {
    if (!Array.isArray(changes)) return;
    const snapshot = Object.fromEntries(changes.map((change) => [String(change.id), change.status]));
    const currentStored = storedRef.current;
    const submittedId = submittedChange?.id == null ? null : String(submittedChange.id);
    const candidates = [];
    const seen = new Set(currentStored.seen);
    const firstLoad = !currentStored.initialized;

    for (const change of changes) {
      const id = String(change.id);
      if (!terminalStatuses.has(change.status) || seen.has(id)) continue;
      const priorStatus = currentStored.statuses[id];
      const justSubmitted = submittedId === id;
      const newlyFinished = priorStatus != null && !terminalStatuses.has(priorStatus);
      if ((firstLoad && justSubmitted) || (!firstLoad && (newlyFinished || justSubmitted))) {
        candidates.push(outcomeFor(change));
        seen.add(id);
      } else if (firstLoad) {
        seen.add(id);
      }
    }

    if (submittedId && !changes.some((change) => String(change.id) === submittedId) &&
        terminalStatuses.has(submittedChange.status) && !seen.has(submittedId)) {
      candidates.push(outcomeFor(submittedChange));
      seen.add(submittedId);
    }

    candidates.sort(compareQueueOrder);
    const nextPending = [...pendingRef.current, ...candidates];
    const nextStored = {
      ...currentStored,
      initialized: true,
      seen: [...seen],
      statuses: snapshot,
      pending: nextPending,
      lastRun: candidates.length ? candidates : currentStored.lastRun,
    };
    pendingRef.current = nextPending;
    setPending(nextPending);
    commitState(nextStored);
    if (candidates.some((change) => change.id === submittedId)) onSubmittedConsumed?.();
  }, [changes, submittedChange]);

  useEffect(() => {
    if (mainVersion == null) return;
    const hasMergedWaiting = pending.some((change) => change.status === "merged") ||
      (active?.status === "merged");
    const currentStored = storedRef.current;
    if (currentStored.displayVersion == null) {
      setDisplayVersion(mainVersion);
      commitState({ ...currentStored, displayVersion: mainVersion });
    } else if (!hasMergedWaiting && !active) {
      setDisplayVersion(mainVersion);
      commitState({ ...currentStored, displayVersion: mainVersion });
    }
  }, [mainVersion, pending, active]);

  useEffect(() => {
    const next = pendingRef.current[0];
    if (!next || running.current) return undefined;
    running.current = true;
    setActive(next);
    setPhase("checking");
    const finish = () => {
      const rest = pendingRef.current.slice(1);
      pendingRef.current = rest;
      setPending(rest);
      const nextStored = { ...storedRef.current, pending: rest };
      if (next.status === "merged" && mainVersion != null) {
        nextStored.displayVersion = Math.min(mainVersion, (Number(displayVersion) || 0) + 1);
        setDisplayVersion(nextStored.displayVersion);
      }
      commitState(nextStored);
      setPhase("idle");
      setActive(null);
      running.current = false;
    };

    let outcomeTimer;
    const checkingTimer = window.setTimeout(() => {
      setPhase("outcome");
      outcomeTimer = window.setTimeout(finish, 1500);
    }, 1000);
    return () => {
      window.clearTimeout(checkingTimer);
      if (outcomeTimer) window.clearTimeout(outcomeTimer);
    };
  }, [lastHeadId]);

  function replay() {
    if (pendingRef.current.length || active || !stored.lastRun.length) return;
    const run = stored.lastRun.map((change) => ({ ...change }));
    pendingRef.current = run;
    setPending(run);
    const next = { ...storedRef.current, pending: run };
    commitState(next);
  }

  const visibleVersion = active?.status === "merged" && phase === "checking"
    ? Math.max(0, (Number(displayVersion ?? mainVersion) || 0) - 1)
    : displayVersion ?? mainVersion;
  const queued = [...(changes ?? [])].filter((change) => change.status === "queued")
    .sort((a, b) => (Number.isFinite(a.queuePosition) ? a.queuePosition : Number.MAX_SAFE_INTEGER) -
      (Number.isFinite(b.queuePosition) ? b.queuePosition : Number.MAX_SAFE_INTEGER));
  const activeChange = active && active.owner == null
    ? { ...active, owner: changes?.find((change) => String(change.id) === String(active.id))?.owner }
    : active;
  const signal = active ? (phase === "checking" ? "checking" : active.status) : "ready";
  const use3D = !reducedMotion && !sceneFailed;

  return (
    <section className={`queue-train-panel ${active ? `run-${active.status} phase-${phase}` : ""}`} aria-label="Animated merge train">
      <div className="queue-train-heading">
        <div><p className="eyebrow">LIVE MERGE RUN</p><h2>The train to main</h2></div>
        <div className="signal-cluster">
          <span className={`signal-light signal-${signal}`} aria-label={`Signal ${signal}`} />
          <span>{signal === "checking" ? "Checking" : signal === "ready" ? "Ready" : signal === "merged" ? "Merged" : signal === "rejected" ? "Rejected" : "Signal"}</span>
        </div>
        <button className="button quiet small replay-button" onClick={replay} disabled={!stored.lastRun.length || pending.length > 0 || Boolean(active)}>Replay last run</button>
      </div>

      {use3D && <SceneErrorBoundary
        onFailure={failScene}
        fallback={<QueueTrain2DScene active={activeChange} phase={phase} queued={queued} visibleVersion={visibleVersion} reducedMotion={reducedMotion} isNarrow={isNarrow} onOpen={onOpen} onResubmit={onResubmit} userId={user?.id} />}
      >
        <Suspense fallback={<div className="queue-train-3d queue-train-loading" role="status">Loading 3D railway…</div>}>
          <QueueTrain3D
            changes={changes}
            queued={queued}
            active={activeChange}
            phase={phase}
            mainVersion={visibleVersion}
            onFailure={failScene}
            onResubmit={onResubmit}
            user={user}
            fallback={<QueueTrain2DScene active={activeChange} phase={phase} queued={queued} visibleVersion={visibleVersion} reducedMotion={reducedMotion} isNarrow={isNarrow} onOpen={onOpen} onResubmit={onResubmit} userId={user?.id} />}
          />
        </Suspense>
      </SceneErrorBoundary>}

      {!use3D && <QueueTrain2DScene active={activeChange} phase={phase} queued={queued} visibleVersion={visibleVersion} reducedMotion={reducedMotion} isNarrow={isNarrow} onOpen={onOpen} onResubmit={onResubmit} userId={user?.id} />}
      <p className="train-caption">{active ? `${active.status === "merged" ? "Coupling into main" : "Taking the side track"} · ${active.title}` : "Queued changes follow in merge order."}</p>
    </section>
  );
}
