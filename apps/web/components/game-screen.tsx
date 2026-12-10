"use client";

import {
  Compass,
  LoaderCircle,
  Orbit,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import Image from "next/image";
import { useRef, useState } from "react";

import { useParallax } from "../lib/use-parallax";

const MIN_PREMISE_LENGTH = 8;
const MAX_PREMISE_LENGTH = 1000;
const MAX_INTERVENTION_LENGTH = 500;
const EXAMPLES = [
  {
    label: "대체 역사",
    premise: "세계 최초의 달 착륙이 실패한 뒤, 각국이 함께 달 기지를 짓기로 한 1970년대의 세계",
  },
  {
    label: "창작 세계",
    premise: "사람들이 기억을 물건처럼 사고파는 도시에서 아무도 값을 매길 수 없는 기억이 발견되는 세계",
  },
] as const;
const DOMAINS: Record<string, string> = {
  economy: "경제",
  politics: "정치",
  society: "사회",
  technology: "기술",
  world: "세계",
};

type Action = { kind: "load" | "advance" } | { kind: "create"; premise: string };
type Game = ReturnType<typeof useParallax>;
type World = NonNullable<Game["world"]>;
type CustomWorld = NonNullable<World["state"]["custom"]>;
type CustomTurnSelection = { kind: "observe" | "intervention" } | { kind: "choice"; index: number; snapshotId: string };

function ErrorMessage({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="play-error">
      <p role="alert">{message}</p>
      <button type="button" className="button button-secondary" onClick={onRetry}>
        <RotateCcw size={15} aria-hidden="true" />다시 시도
      </button>
    </div>
  );
}

function OpeningEvent({ event }: { event: CustomWorld["setup"]["opening_event"] }) {
  return (
    <section className="opening-event" aria-labelledby="opening-event-title">
      <p className="section-label">첫 가상 사건</p>
      <h3 id="opening-event-title">{event.title}</h3>
      <p>{event.description}</p>
    </section>
  );
}

function CustomTurnControls({ choices, snapshotId, busy, advancing, error, onAdvance }: {
  choices: string[];
  snapshotId: string;
  busy: boolean;
  advancing: boolean;
  error: string | null;
  onAdvance: Game["advanceCustom"];
}) {
  const [selection, setSelection] = useState<CustomTurnSelection>({ kind: "observe" });
  const [draft, setDraft] = useState("");
  const intervention = draft.trim();
  const interventionLength = Array.from(intervention).length;
  const staleChoice = selection.kind === "choice" && (
    selection.snapshotId !== snapshotId || selection.index >= choices.length
  );
  const invalidIntervention = selection.kind === "intervention" && (
    interventionLength === 0 || interventionLength > MAX_INTERVENTION_LENGTH
  );
  const canAdvance = !busy && !staleChoice && !invalidIntervention;

  async function submitTurn() {
    if (!canAdvance) return;
    const turnAction = selection.kind === "choice" ? { choiceIndex: selection.index }
      : selection.kind === "intervention" ? { intervention }
      : undefined;

    if (await onAdvance(turnAction)) {
      setSelection({ kind: "observe" });
      setDraft("");
    }
  }

  return (
    <form className="custom-turn-form" aria-busy={advancing} onSubmit={(event) => {
      event.preventDefault();
      void submitTurn();
    }}>
      <fieldset className="choices" disabled={busy}>
        <legend>다음에 무엇을 할까요?</legend>
        {choices.map((suggestion, index) => (
          <label className="choice" key={suggestion}>
            <input
              type="radio"
              name="custom-turn-action"
              checked={selection.kind === "choice" && !staleChoice && selection.index === index}
              onChange={() => setSelection({ kind: "choice", index, snapshotId })}
            />
            <span className="choice-indicator" aria-hidden="true" />
            <span>{suggestion}</span>
          </label>
        ))}
        <label className="choice">
          <input
            type="radio"
            name="custom-turn-action"
            checked={selection.kind === "intervention"}
            onChange={() => setSelection({ kind: "intervention" })}
          />
          <span className="choice-indicator" aria-hidden="true" />
          <span>직접 개입하기</span>
        </label>
        {selection.kind === "intervention" ? (
          <div className="intervention-field">
            <label htmlFor="turn-intervention">하고 싶은 행동</label>
            <textarea
              id="turn-intervention"
              name="intervention"
              rows={3}
              value={draft}
              maxLength={MAX_INTERVENTION_LENGTH * 2}
              placeholder="예시로 기억 시장을 운영하는 길드와 협상을 시작해 보세요."
              aria-describedby="intervention-length"
              aria-invalid={interventionLength > MAX_INTERVENTION_LENGTH || undefined}
              onChange={(event) => setDraft(event.target.value)}
            />
            <p id="intervention-length" className="premise-length" data-too-long={interventionLength > MAX_INTERVENTION_LENGTH}>
              {interventionLength > 0 ? `${interventionLength}자 · ` : ""}1~{MAX_INTERVENTION_LENGTH}자
            </p>
          </div>
        ) : null}
        <label className="choice">
          <input
            type="radio"
            name="custom-turn-action"
            checked={selection.kind === "observe"}
            onChange={() => setSelection({ kind: "observe" })}
          />
          <span className="choice-indicator" aria-hidden="true" />
          <span>개입 없이 진행</span>
        </label>
      </fieldset>
      {error ? <p className="play-error" role="alert">{error}</p> : null}
      {staleChoice && !error ? <p className="turn-instruction" role="status">현재 세계에 제안된 선택지를 다시 골라 주세요.</p> : null}
      <button type="submit" className="button button-primary advance-button" disabled={!canAdvance}>
        {advancing ? <><LoaderCircle className="spinner" size={17} aria-hidden="true" />다음 턴 만드는 중</> : "다음 턴 진행"}
      </button>
    </form>
  );
}

function CustomWorldPlay({ world, events, busy, advancing, error, onAdvance }: {
  world: World;
  events: Game["events"];
  busy: boolean;
  advancing: boolean;
  error: string | null;
  onAdvance: Game["advanceCustom"];
}) {
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const custom = world.state.custom;
  if (!custom) return null;

  const { premise, progress, setup } = custom;
  const assumptions = world.state.confirmed_assumptions.length > 0 ? world.state.confirmed_assumptions : setup.assumptions;
  const previousAction = progress?.action.intervention ?? progress?.action.label ?? (
    progress?.action.choice_index == null ? "개입 없이 진행" : `${progress.action.choice_index + 1}번 선택지`
  );

  async function advance(action: Parameters<Game["advanceCustom"]>[0]) {
    const succeeded = await onAdvance(action);
    if (succeeded) requestAnimationFrame(() => summaryHeading.current?.focus());
    return succeeded;
  }

  return (
    <div className="world-opening">
      <section aria-labelledby="overview-title">
        <h3 id="overview-title" ref={summaryHeading} tabIndex={-1}>
          {progress ? "현재까지의 가상 이야기" : "가상 세계 소개"}
        </h3>
        <p>{progress?.summary ?? setup.summary}</p>
        {progress ? (
          <p className="previous-action"><span className="section-label">지난 턴의 행동</span>{previousAction}</p>
        ) : <OpeningEvent event={setup.opening_event} />}
      </section>
      <p className="visually-hidden" role="status">
        {advancing ? "다음 턴의 가상 사건을 만드는 중입니다." : `${progress?.time_label ?? setup.start_label}, ${progress?.turn_number ?? 0}턴`}
      </p>
      <CustomTurnControls
        key={world.world_id}
        choices={progress?.choices ?? setup.choices}
        snapshotId={world.head_snapshot_id}
        busy={busy}
        advancing={advancing}
        error={error}
        onAdvance={advance}
      />
      {events.length > 0 ? <EventTimeline events={events} /> : null}
      <blockquote className="premise-quote">
        <p className="section-label">내가 입력한 세계</p>
        <p className="preserve-lines">{premise}</p>
      </blockquote>
      <section aria-labelledby="assumptions-title">
        <h3 id="assumptions-title">세계의 기본 설정</h3>
        <ul className="world-assumptions">
          {assumptions.map((assumption, index) => <li key={index}>{assumption}</li>)}
        </ul>
      </section>
      {progress ? <OpeningEvent event={setup.opening_event} /> : null}
    </div>
  );
}

function EventTimeline({ events }: { events: Game["events"] }) {
  return (
    <section className="events-section" aria-labelledby="events-title">
      <h3 id="events-title">가상 사건</h3>
      <ol className="event-list" role="list">
        {events.map((event) => (
          <li key={event.event_id} className="timeline-event">
            <div className="event-meta">
              <span>{event.turn_number == null ? "진행 기록" : `${event.turn_number}턴`}</span>
              <span className="event-domain">{DOMAINS[event.domain] ?? event.domain}</span>
            </div>
            <h4>{event.title}</h4>
            <p>{event.description}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function GameScreen() {
  const game = useParallax();
  const [premise, setPremise] = useState("");
  const [action, setAction] = useState<Action>({ kind: "load" });
  const playSection = useRef<HTMLElement>(null);
  const playHeading = useRef<HTMLHeadingElement>(null);
  const customWorld = game.world?.state.custom;
  const customProgress = customWorld?.progress;
  const trimmedPremise = premise.trim();
  const premiseLength = Array.from(trimmedPremise).length;
  const validPremise = premiseLength >= MIN_PREMISE_LENGTH && premiseLength <= MAX_PREMISE_LENGTH;
  const busy = game.busy !== null;
  const creatingWorld = game.busy === "start";
  const creationError = !busy && action.kind === "create" && action.premise === trimmedPremise ? game.error : null;
  const restoreError = !busy && (action.kind === "load" || (!game.world && action.kind === "advance")) ? game.error : null;

  function focusPlay() {
    playHeading.current?.focus({ preventScroll: true });
    playSection.current?.scrollIntoView({ block: "start" });
  }

  function confirmReplacement() {
    return !game.world || window.confirm("이 브라우저에서 새 세계를 이어갈까요?");
  }

  async function createWorld(nextPremise: string) {
    setAction({ kind: "create", premise: nextPremise });
    if (await game.startCustom(nextPremise)) requestAnimationFrame(focusPlay);
  }

  function advanceWorld(turnAction?: Parameters<Game["advanceCustom"]>[0]) {
    setAction({ kind: "advance" });
    return game.advanceCustom(turnAction);
  }

  function restoreWorld() {
    setAction({ kind: "load" });
    void game.reload();
  }

  return (
    <div className="site" id="top">
      <a className="skip-link" href="#main">본문으로 건너뛰기</a>
      <header className="site-header">
        <div className="shell header-inner">
          <a className="wordmark" href="#top" aria-label="Parallax, 페이지 맨 위">
            <span className="brand-orbit"><Orbit size={23} strokeWidth={1.7} aria-hidden="true" /></span>
            <span>PARALLAX</span>
          </a>
          {customWorld ? (
            <nav className="site-nav" aria-label="주요 탐색">
              <a href="#play"><Compass size={15} aria-hidden="true" />내 세계</a>
            </nav>
          ) : null}
        </div>
      </header>

      <main id="main" className="shell page-content">
        <section className="hero" aria-labelledby="hero-title">
          <Image
            src="/images/cern-1993.webp"
            alt=""
            fill
            preload
            sizes="(max-width: 600px) calc(100vw - 32px), (max-width: 1260px) calc(100vw - 64px), 1200px"
            className="hero-image"
          />
          <div className="hero-shade" aria-hidden="true" />
          <div className="hero-content">
            <h1 id="hero-title">어떤 세계를<br /><em>만들어 볼까요?</em></h1>
            <p className="hero-description">상상한 세계를 적어 보세요. AI가 그곳의 모습과 첫 사건을 만듭니다.</p>
            <form className="create-world-form" aria-busy={creatingWorld} onSubmit={(event) => {
              event.preventDefault();
              if (validPremise && !busy && confirmReplacement()) void createWorld(trimmedPremise);
            }}>
              <label htmlFor="world-premise">만들고 싶은 세계</label>
              <textarea
                id="world-premise"
                name="premise"
                rows={3}
                value={premise}
                maxLength={MAX_PREMISE_LENGTH * 2}
                placeholder="예시로 기억을 사고파는 도시를 상상해 보세요."
                aria-describedby="premise-length"
                aria-invalid={premiseLength > MAX_PREMISE_LENGTH || undefined}
                disabled={creatingWorld}
                onChange={(event) => setPremise(event.target.value)}
              />
              <div className="premise-toolbar">
                <div className="premise-examples" role="group" aria-label="입력 예시">
                  {EXAMPLES.map((example) => (
                    <button
                      key={example.label}
                      type="button"
                      className="button button-secondary example-chip"
                      disabled={creatingWorld}
                      aria-controls="world-premise"
                      onClick={() => setPremise(example.premise)}
                    >
                      {example.label} 예시
                    </button>
                  ))}
                </div>
                <p id="premise-length" className="premise-length" data-too-long={premiseLength > MAX_PREMISE_LENGTH}>
                  {premiseLength > 0 ? `${premiseLength}자 · ` : ""}{MIN_PREMISE_LENGTH}~1,000자
                </p>
              </div>
              <div className="hero-actions">
                <button className="button button-primary" type="submit" disabled={!validPremise || busy}>
                  {creatingWorld ? <><LoaderCircle className="spinner" size={17} aria-hidden="true" />세계 만드는 중</> : (
                    <><Sparkles size={17} aria-hidden="true" />세계 만들기</>
                  )}
                </button>
                {customWorld ? <a className="hero-link" href="#play" onClick={(event) => {
                  event.preventDefault();
                  focusPlay();
                }}>저장한 세계 보기</a> : null}
              </div>
            </form>
            {creatingWorld ? <p className="visually-hidden" role="status">세계의 초기 설정과 첫 사건을 만드는 중입니다.</p> : null}
            {creationError ? (
              <ErrorMessage message={creationError} onRetry={() => void createWorld(trimmedPremise)} />
            ) : restoreError ? (
              <ErrorMessage message={restoreError} onRetry={restoreWorld} />
            ) : null}
          </div>
        </section>

        {game.world && customWorld ? (
          <section id="play" ref={playSection} aria-labelledby="play-title" className="play-panel">
            <div className="panel-heading play-heading">
              <span className="panel-icon play-icon"><Compass size={21} aria-hidden="true" /></span>
              <div>
                <p className="section-label">
                  {customProgress ? "현재 시점" : "시작 시점"} · {customProgress?.time_label ?? customWorld.setup.start_label}
                </p>
                <h2 id="play-title" ref={playHeading} tabIndex={-1}>{customWorld.setup.title}</h2>
              </div>
              <span className="turn-badge">{customProgress ? `${customProgress.turn_number}턴` : "시작"}</span>
            </div>
            <CustomWorldPlay
              world={game.world}
              events={game.events}
              busy={busy}
              advancing={game.busy === "advance"}
              error={action.kind === "advance" && !busy ? game.error : null}
              onAdvance={advanceWorld}
            />
          </section>
        ) : null}
      </main>
    </div>
  );
}
