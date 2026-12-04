"use client";

import {
  BookOpen,
  Clock3,
  Compass,
  LoaderCircle,
  Orbit,
  Play,
  RotateCcw,
} from "lucide-react";
import Image from "next/image";
import { type CSSProperties, useRef, useState } from "react";

import { useParallax } from "../lib/use-parallax";

const START_YEAR = 1993;
const END_YEAR = 2010;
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
};

type ChoiceId = (typeof CHOICES)[number]["id"];
type RetryAction = "load" | "start" | "advance";
type Game = ReturnType<typeof useParallax>;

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

function HistoryPanel({ scenario, loading, date }: { scenario: Game["scenario"]; loading: boolean; date: string }) {
  return (
    <section id="history" aria-labelledby="history-title" className="panel history-panel" aria-busy={loading}>
      <div className="panel-heading">
        <span className="panel-icon history-icon"><BookOpen size={20} aria-hidden="true" /></span>
        <h2 id="history-title">실제 역사</h2>
      </div>
      {scenario ? (
        <>
          <div className="historical-note">
            <time dateTime={scenario.divergence_date}>{date}</time>
            <h3>웹 소프트웨어 공개</h3>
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
        </>
      ) : (
        <p className="panel-message">
          {loading ? "역사 자료를 불러오는 중입니다." : "시나리오에 다시 연결하면 역사 자료를 볼 수 있습니다."}
        </p>
      )}
    </section>
  );
}

function EventTimeline({ events }: { events: Game["events"] }) {
  return (
    <section className="events-section" aria-labelledby="events-title">
      <h3 id="events-title">가상 사건</h3>
      {events.length > 0 ? (
        <ol className="event-list" role="list">
          {events.map((event) => (
            <li key={event.event_id} className="timeline-event">
              <div className="event-meta">
                <span>{event.year}년</span>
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
  const [choice, setChoice] = useState<ChoiceId>("observe");
  const [retryAction, setRetryAction] = useState<RetryAction>("load");
  const playSection = useRef<HTMLElement>(null);
  const playHeading = useRef<HTMLHeadingElement>(null);
  const currentYear = game.world?.current_year ?? START_YEAR;
  const date = (game.scenario?.divergence_date ?? "1993-04-30").replaceAll("-", ".");
  const busy = game.busy !== null;
  const showReconnect = !game.scenario && !game.world && game.error !== null;
  const assumptions = game.world?.state.confirmed_assumptions;
  const currentAssumption = assumptions?.at(-1) ?? game.scenario?.intervention;

  function focusPlay() {
    playHeading.current?.focus({ preventScroll: true });
    playSection.current?.scrollIntoView({ block: "start" });
  }

  async function startWorld() {
    setRetryAction("start");
    if (await game.start()) setChoice("observe");
    focusPlay();
  }

  async function advanceWorld() {
    setRetryAction("advance");
    const intervention = CHOICES.find((item) => item.id === choice)?.intervention;
    if (await game.advance(intervention)) setChoice("observe");
  }

  function handleHeroAction() {
    if (game.world) {
      focusPlay();
    } else if (game.scenario) {
      void startWorld();
    } else {
      void game.reload();
    }
  }

  function restartWorld() {
    if (window.confirm("새 세계선을 시작하시겠어요? 이 브라우저에서는 새 세계선으로 이어집니다.")) {
      void startWorld();
    }
  }

  function retry() {
    if (retryAction === "start" && game.scenario) {
      void startWorld();
    } else if (retryAction === "advance" && game.nextYear !== null) {
      void advanceWorld();
    } else {
      void game.reload();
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
            <a href="#history"><BookOpen size={15} aria-hidden="true" />실제 역사</a>
            <a href="#timeline"><Clock3 size={15} aria-hidden="true" />타임라인</a>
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
            <p className="hero-date">
              <span aria-hidden="true" />
              <time dateTime={game.scenario?.divergence_date ?? "1993-04-30"}>{date}</time>
              <span className="hero-date-name">역사의 분기점</span>
            </p>
            <h1 id="hero-title">웹이 무료가<br /><em>아니었다면?</em></h1>
            <p className="hero-description">1993년 CERN의 결정을 바꾸고, 우리가 아는 웹과 다른 역사를 만들어 보세요.</p>
            <div className="hero-actions">
              <button
                className="button button-primary"
                type="button"
                disabled={!game.world && (busy || (!game.scenario && !showReconnect))}
                onClick={handleHeroAction}
              >
                {game.busy === "start" && !game.world ? (
                  <><LoaderCircle className="spinner" size={17} aria-hidden="true" /> 시작하는 중</>
                ) : showReconnect ? (
                  <><RotateCcw size={16} aria-hidden="true" />서버 다시 연결</>
                ) : (
                  <><Play size={16} fill="currentColor" aria-hidden="true" />{game.world ? "세계선 이어가기" : "시뮬레이션 시작"}</>
                )}
              </button>
              <a className="hero-link" href="#history"><BookOpen size={15} aria-hidden="true" />실제 역사 보기</a>
            </div>
          </div>
        </section>

        <TimelineRuler currentYear={currentYear} />

        <div className="workspace-grid">
          <HistoryPanel scenario={game.scenario} loading={game.busy === "load"} date={date} />

          <section id="play" ref={playSection} aria-labelledby="play-title" className="panel play-panel">
            <div className="panel-heading play-heading">
              <span className="panel-icon play-icon"><Compass size={21} aria-hidden="true" /></span>
              <h2 id="play-title" ref={playHeading} tabIndex={-1}>나의 세계선</h2>
              {game.world ? <span className="current-year">{currentYear}년</span> : null}
            </div>

            <p className="visually-hidden" role="status">
              {game.busy === "advance"
                ? "다음 가상 사건을 불러오는 중입니다."
                : game.world ? `현재 ${currentYear}년, 가상 사건 ${game.events.length}건` : ""}
            </p>

            {game.error ? (
              <div className="play-error">
                <p role="alert">{game.error}</p>
                <button type="button" className="button button-secondary" onClick={retry} disabled={busy}>
                  <RotateCcw size={15} aria-hidden="true" />다시 시도
                </button>
              </div>
            ) : null}

            {currentAssumption ? (
              <div className="assumption">
                <span className="assumption-label">가정</span>
                <p>{currentAssumption}</p>
              </div>
            ) : null}

            {game.world ? (
              <>
                {game.nextYear === null ? (
                  <p className="completion-message">{currentYear}년에 도착했습니다. 지금까지의 가상 사건을 돌아보거나 새 세계선을 시작하세요.</p>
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
                  onClick={restartWorld}
                  disabled={busy || !game.scenario}
                >
                  <RotateCcw size={15} aria-hidden="true" />새 세계선 시작
                </button>
              </>
            ) : game.scenario ? (
              <div className="first-launch">
                <p>분기점에서 출발해 2010년까지 시간을 진행하세요.</p>
                <button type="button" className="button button-primary" onClick={() => void startWorld()} disabled={busy}>
                  {game.busy === "start" ? (
                    <><LoaderCircle className="spinner" size={17} aria-hidden="true" />생성 중</>
                  ) : (
                    <>세계선 만들기</>
                  )}
                </button>
              </div>
            ) : game.busy === "load" ? (
              <p className="panel-message" role="status">
                <LoaderCircle className="spinner" size={17} aria-hidden="true" /> 시나리오를 불러오는 중입니다.
              </p>
            ) : null}
          </section>
        </div>
      </main>
    </div>
  );
}
