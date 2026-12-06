"use client";

import {
  BookOpen,
  Clock3,
  Compass,
  LoaderCircle,
  Orbit,
  Play,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import Image from "next/image";
import { type CSSProperties, useRef, useState } from "react";

import { useParallax } from "../lib/use-parallax";

const START_YEAR = 1993;
const END_YEAR = 2010;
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
const MILESTONES = [START_YEAR, 1998, 2003, 2008, END_YEAR];
const CHOICES = [
  { id: "open", label: "개방형 대체 기술을 지원한다", intervention: "개방형 대체 기술을 지원한다" },
  { id: "paid", label: "유료 라이선스를 유지한다", intervention: "유료 라이선스를 유지한다" },
  { id: "observe", label: "추가 개입 없이 관찰한다", intervention: undefined },
] as const;
const DOMAINS: Record<string, string> = {
  economy: "경제",
  politics: "정치",
  society: "사회",
  technology: "기술",
  world: "세계",
};

type ChoiceId = (typeof CHOICES)[number]["id"];
type Action = { kind: "load" | "preset" | "advance" | "advanceCustom" } | { kind: "custom"; premise: string };
type Game = ReturnType<typeof useParallax>;
type World = NonNullable<Game["world"]>;
type CustomWorld = NonNullable<World["state"]["custom"]>;
type CustomTurnSelection = { kind: "observe" | "intervention" } | { kind: "choice"; index: number; snapshotId: string };

function yearPosition(year: number) {
  return `${Math.max(0, Math.min(100, ((year - START_YEAR) / (END_YEAR - START_YEAR)) * 100))}%`;
}

function TimelineRuler({ currentYear }: { currentYear: number }) {
  return (
    <section id="timeline" aria-labelledby="timeline-title" className="timeline-ruler">
      <h2 id="timeline-title" className="ruler-title">
        <Clock3 size={17} aria-hidden="true" />
        타임라인
      </h2>
      <div className="ruler-scale" style={{ "--progress": yearPosition(currentYear) } as CSSProperties}>
        <div className="ruler-track" aria-hidden="true" />
        <ol className="ruler-years" role="list" aria-label={`현재 연도 ${currentYear}년`}>
          {MILESTONES.map((year) => (
            <li
              key={year}
              className="ruler-year"
              style={{ "--year-position": yearPosition(year) } as CSSProperties}
              aria-current={year === currentYear ? "step" : undefined}
              data-elapsed={year < currentYear || undefined}
            >
              <span className="ruler-point" aria-hidden="true" />
              <span>{year}</span>
            </li>
          ))}
          {MILESTONES.includes(currentYear) ? null : (
            <li className="ruler-current-point" aria-current="step">
              <span className="visually-hidden">{currentYear}년</span>
            </li>
          )}
        </ol>
      </div>
    </section>
  );
}

function HistoryPanel({ scenario, loading, selected, busy, onPlay }: {
  scenario: Game["scenario"];
  loading: boolean;
  selected: boolean;
  busy: boolean;
  onPlay: () => void;
}) {
  const date = scenario?.divergence_date.replaceAll("-", ".");

  return (
    <section id="history" aria-labelledby="history-title" className="panel history-panel" aria-busy={loading}>
      <div className="panel-heading">
        <span className="panel-icon history-icon"><BookOpen size={20} aria-hidden="true" /></span>
        <h2 id="history-title">CERN 예시</h2>
      </div>
      {scenario ? (
        <>
          <h3 className="example-title">{scenario.title}</h3>
          <div className="historical-note">
            <time dateTime={scenario.divergence_date}>{date}</time>
            <h4>실제 역사 · 웹 소프트웨어 공개</h4>
            <p>{scenario.historical_summary}</p>
          </div>
          <ul className="source-list" role="list" aria-label="역사 자료 출처">
            {scenario.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  <span>{source.title}</span>
                </a>
              </li>
            ))}
          </ul>
          <button className="button button-secondary example-play" type="button" disabled={busy} onClick={onPlay}>
            <Play size={15} fill="currentColor" aria-hidden="true" />
            {selected ? "CERN 예시 이어가기" : "CERN 예시 플레이"}
          </button>
        </>
      ) : (
        <p className="panel-message">
          {loading ? "CERN 예시를 불러오는 중입니다." : "서버에 다시 연결하면 CERN 예시를 볼 수 있습니다."}
        </p>
      )}
    </section>
  );
}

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
      {events.length > 0 ? <EventTimeline events={events} custom /> : null}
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

function EventTimeline({ events, custom = false }: { events: Game["events"]; custom?: boolean }) {
  return (
    <section className="events-section" aria-labelledby="events-title">
      <h3 id="events-title">가상 사건</h3>
      {events.length > 0 ? (
        <ol className="event-list" role="list">
          {events.map((event) => (
            <li key={event.event_id} className="timeline-event">
              <div className="event-meta">
                <span>{custom ? (event.turn_number == null ? "진행 기록" : `${event.turn_number}턴`) : `${event.year}년`}</span>
                <span className="event-domain">{DOMAINS[event.domain] ?? event.domain}</span>
              </div>
              <h4>{event.title}</h4>
              <p>{event.description}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="panel-message">시간을 진행하면 여기에 가상 사건이 쌓입니다.</p>
      )}
    </section>
  );
}

export function GameScreen() {
  const game = useParallax();
  const [premise, setPremise] = useState("");
  const [choice, setChoice] = useState<ChoiceId>("observe");
  const [action, setAction] = useState<Action>({ kind: "load" });
  const playSection = useRef<HTMLElement>(null);
  const playHeading = useRef<HTMLHeadingElement>(null);
  const customWorld = game.world?.state.custom;
  const customProgress = customWorld?.progress;
  const presetWorld = game.world?.scenario_id ? game.world : null;
  const trimmedPremise = premise.trim();
  const premiseLength = Array.from(trimmedPremise).length;
  const validPremise = premiseLength >= MIN_PREMISE_LENGTH && premiseLength <= MAX_PREMISE_LENGTH;
  const busy = game.busy !== null;
  const creatingWorld = game.busy === "start" && action.kind === "custom";
  const loadingExample = game.busy === "start" && action.kind === "preset";
  const customError = !busy && action.kind === "custom" && action.premise === trimmedPremise ? game.error : null;
  const restoreError = !busy && (action.kind === "load" || (!game.world && (
    action.kind === "advance" || action.kind === "advanceCustom"
  ))) ? game.error : null;
  const confirmedAssumption = presetWorld?.state.confirmed_assumptions.at(-1);

  function focusPlay() {
    playHeading.current?.focus({ preventScroll: true });
    playSection.current?.scrollIntoView({ block: "start" });
  }

  function confirmReplacement() {
    return !game.world || window.confirm("이 브라우저에서 새 세계를 이어갈까요?");
  }

  async function createWorld(nextPremise: string) {
    setAction({ kind: "custom", premise: nextPremise });
    if (await game.startCustom(nextPremise)) requestAnimationFrame(focusPlay);
  }

  async function startPreset() {
    setAction({ kind: "preset" });
    if (await game.start()) {
      setChoice("observe");
      requestAnimationFrame(focusPlay);
    }
  }

  async function advanceWorld() {
    setAction({ kind: "advance" });
    const intervention = CHOICES.find((item) => item.id === choice)?.intervention;
    if (await game.advance(intervention)) setChoice("observe");
  }

  function advanceCustomWorld(turnAction?: Parameters<Game["advanceCustom"]>[0]) {
    setAction({ kind: "advanceCustom" });
    return game.advanceCustom(turnAction);
  }

  function restoreWorld() {
    setAction({ kind: "load" });
    void game.reload();
  }

  function playExample() {
    if (presetWorld) {
      focusPlay();
    } else if (confirmReplacement()) {
      void startPreset();
    }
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
          <nav className="site-nav" aria-label="주요 탐색">
            {game.world ? <a href="#play"><Compass size={15} aria-hidden="true" />내 세계</a> : null}
            <a href="#history"><BookOpen size={15} aria-hidden="true" />CERN 예시</a>
          </nav>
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
                {game.world ? <a className="hero-link" href="#play" onClick={(event) => {
                  event.preventDefault();
                  focusPlay();
                }}>저장한 세계 보기</a> : null}
              </div>
            </form>
            {creatingWorld ? <p className="visually-hidden" role="status">세계의 초기 설정과 첫 사건을 만드는 중입니다.</p> : null}
            {customError ? (
              <ErrorMessage message={customError} onRetry={() => void createWorld(trimmedPremise)} />
            ) : restoreError ? (
              <ErrorMessage message={restoreError} onRetry={restoreWorld} />
            ) : null}
          </div>
        </section>

        <div className="workspace-grid" data-has-world={Boolean(game.world)}>
          {game.world ? (
            <section id="play" ref={playSection} aria-labelledby="play-title" className="panel play-panel">
              <div className="panel-heading play-heading">
                <span className="panel-icon play-icon"><Compass size={21} aria-hidden="true" /></span>
                <div>
                  {customWorld ? (
                    <p className="section-label">{customProgress ? "현재 시점" : "시작 시점"} · {customProgress?.time_label ?? customWorld.setup.start_label}</p>
                  ) : null}
                  <h2 id="play-title" ref={playHeading} tabIndex={-1}>{customWorld?.setup.title ?? "CERN 예시 세계선"}</h2>
                </div>
                {presetWorld ? <span className="current-year">{presetWorld.current_year}년</span> : null}
                {customWorld ? <span className="current-year">{customProgress ? `${customProgress.turn_number}턴` : "시작"}</span> : null}
              </div>
              {customWorld ? (
                <CustomWorldPlay
                  world={game.world}
                  events={game.events}
                  busy={busy}
                  advancing={game.busy === "advance"}
                  error={action.kind === "advanceCustom" && !busy ? game.error : null}
                  onAdvance={advanceCustomWorld}
                />
              ) : presetWorld ? (
                <>
                  <p className="visually-hidden" role="status">
                    {game.busy === "advance" ? "다음 가상 사건을 불러오는 중입니다." : (
                      `현재 ${presetWorld.current_year}년, 가상 사건 ${game.events.length}건`
                    )}
                  </p>
                  {!busy && game.error && action.kind === "advance" ? (
                    <ErrorMessage message={game.error} onRetry={() => void advanceWorld()} />
                  ) : null}
                  <TimelineRuler currentYear={presetWorld.current_year} />
                  {confirmedAssumption ? (
                    <div className="assumption">
                      <span className="assumption-label">가정</span>
                      <p>{confirmedAssumption}</p>
                    </div>
                  ) : null}
                  {game.nextYear === null ? (
                    <p className="completion-message">{presetWorld.current_year}년까지의 가상 사건을 돌아보세요.</p>
                  ) : (
                    <form onSubmit={(event) => {
                      event.preventDefault();
                      void advanceWorld();
                    }}>
                      <fieldset className="choices" disabled={busy}>
                        <legend>다음 선택</legend>
                        {CHOICES.map((item) => (
                          <label className="choice" key={item.id}>
                            <input
                              type="radio"
                              name="intervention"
                              value={item.id}
                              checked={choice === item.id}
                              onChange={() => setChoice(item.id)}
                            />
                            <span className="choice-indicator" aria-hidden="true" />
                            <span>{item.label}</span>
                          </label>
                        ))}
                      </fieldset>
                      <button type="submit" className="button button-primary advance-button" disabled={busy}>
                        {game.busy === "advance" ? (
                          <><LoaderCircle className="spinner" size={17} aria-hidden="true" />시간 진행 중</>
                        ) : (
                          <>{game.nextYear}년으로 진행</>
                        )}
                      </button>
                    </form>
                  )}
                  <EventTimeline events={game.events} />
                  <button
                    type="button"
                    className="button button-secondary restart-button"
                    onClick={() => {
                      if (confirmReplacement()) void startPreset();
                    }}
                    disabled={busy || !game.scenario}
                  >
                    <RotateCcw size={15} aria-hidden="true" />CERN 예시 다시 시작
                  </button>
                </>
              ) : null}
            </section>
          ) : null}

          <div className="example-panel">
            <HistoryPanel
              scenario={game.scenario}
              loading={game.busy === "load"}
              selected={Boolean(presetWorld)}
              busy={busy}
              onPlay={playExample}
            />
            {loadingExample ? <p role="status" className="panel-message">CERN 예시를 시작하는 중입니다.</p> : null}
            {!busy && game.error && action.kind === "preset" && game.scenario ? (
              <ErrorMessage message={game.error} onRetry={() => void startPreset()} />
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}
