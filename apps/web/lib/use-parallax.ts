'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const SCENARIO_ID = 'web-licensing-1993';
const END_YEAR = 2010;
const YEARS_PER_TURN = 5;
const WORLD_STORAGE_KEY = 'parallax:world:v1';
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export type Scenario = {
  id: string;
  title: string;
  divergence_date: string;
  historical_summary: string;
  intervention: string;
  sources: { title: string; url: string }[];
};

export type World = {
  world_id: string;
  scenario_id: string | null;
  current_year: number;
  head_snapshot_id: string;
  status: 'ready';
  state: {
    confirmed_assumptions: string[];
    custom?: {
      premise: string;
      setup: {
        title: string;
        start_year: number;
        start_label: string;
        summary: string;
        assumptions: string[];
        opening_event: { title: string; description: string };
        choices: string[];
      };
      progress?: {
        turn_number: number;
        time_label: string;
        summary: string;
        choices: string[];
        action: { choice_index: number | null; intervention: string | null; label: string | null };
      } | null;
    } | null;
  };
};

export type WorldEvent = {
  event_id: string;
  year: number;
  title: string;
  description: string;
  domain: string;
  kind: 'simulated';
  turn_number?: number | null;
};

type Timeline = { world_id: string; events: WorldEvent[] };
type Turn = Timeline & Pick<World, 'current_year' | 'head_snapshot_id'> & {
  turn_id: string;
  state?: World['state'] | null;
};
type LoadedWorld = { world: World; events: WorldEvent[] };
type Operation = 'load' | 'start' | 'advance';
type PendingRequest = { payload: string; key: string };
type StartPayload = { scenario_id: string; intervention: string } | { premise: string };
type TurnPayload =
  | { target_year: number; intervention: string | null }
  | { choice_index?: number; intervention?: string };
type CustomTurnAction = { choiceIndex?: number; intervention?: string };

class ApiError extends Error {
  constructor(readonly status: number, readonly code?: string) {
    super(`Parallax API status ${status}`);
  }
}

async function request<T>(path: string, signal: AbortSignal, body?: object): Promise<T> {
  const options = body === undefined ? undefined : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
  const response = await fetch(`/api/v1${path}`, { ...options, signal, cache: 'no-store' });
  if (!response.ok) {
    const detail: unknown = (await response.json().catch(() => null))?.detail;
    const code = typeof detail === 'object' && detail !== null && 'code' in detail && typeof detail.code === 'string'
      ? detail.code
      : undefined;
    throw new ApiError(response.status, code);
  }
  return (await response.json()) as T;
}

async function loadWorld(worldId: string, signal: AbortSignal): Promise<LoadedWorld> {
  const path = `/worlds/${encodeURIComponent(worldId)}`;
  const world = await request<World>(path, signal);
  const timeline = await request<Timeline>(`${path}/timeline`, signal);
  const turnNumber = world.state.custom?.progress?.turn_number ?? 0;
  const events = world.scenario_id === null
    ? timeline.events.filter((event) => event.turn_number != null && event.turn_number <= turnNumber)
    : timeline.events.filter((event) => event.year <= world.current_year);
  return { world, events };
}

function readSavedWorldId(): string | null {
  try {
    const worldId = localStorage.getItem(WORLD_STORAGE_KEY);
    if (worldId === null || UUID_PATTERN.test(worldId)) return worldId;
    localStorage.removeItem(WORLD_STORAGE_KEY);
  } catch {
    // Local storage can be blocked by the browser.
  }
  return null;
}

function saveWorldId(worldId: string) {
  try {
    localStorage.setItem(WORLD_STORAGE_KEY, worldId);
  } catch {
    // The world still works in this session when storage is unavailable.
  }
}

function removeSavedWorldId(worldId: string) {
  try {
    if (localStorage.getItem(WORLD_STORAGE_KEY) === worldId) {
      localStorage.removeItem(WORLD_STORAGE_KEY);
    }
  } catch {
    // The in-memory world is cleared even when storage is unavailable.
  }
}

function createRequestKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  // LAN pages served over HTTP can use getRandomValues, but may lack randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function pendingKey(current: PendingRequest | null, payload: object): PendingRequest {
  const serialized = JSON.stringify(payload);
  if (current?.payload === serialized) return current;
  return { payload: serialized, key: createRequestKey() };
}

function hasStatus(error: unknown, status: number): boolean {
  return error instanceof ApiError && error.status === status;
}

function errorMessage(error: unknown, fallback: string, operation: 'start' | 'advance' = 'start'): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'generation_unavailable':
        return '지금은 세계선 생성 서비스를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.';
      case 'generation_refused':
        return operation === 'advance'
          ? '이 내용으로는 세계선을 진행할 수 없습니다. 다른 선택이나 개입으로 다시 시도해 주세요.'
          : '이 전제로는 세계선을 만들 수 없습니다. 전제를 바꿔 다시 시도해 주세요.';
      case 'generation_failed':
        return '세계선 생성 결과를 처리하지 못했습니다. 다시 시도해 주세요.';
    }
  }
  if (error instanceof TypeError || (error instanceof ApiError && error.status >= 500)) {
    return '서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.';
  }
  if (hasStatus(error, 422)) return '입력 내용을 확인하고 다시 시도해 주세요.';
  return fallback;
}

const MISSING_WORLD = '저장된 세계선을 찾을 수 없습니다. 새 세계선을 시작해 주세요.';

export function useParallax() {
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [loaded, setLoaded] = useState<LoadedWorld | null>(null);
  const [busy, setBusy] = useState<Operation | null>('load');
  const [error, setError] = useState<string | null>(null);

  const activeOperation = useRef<AbortController | null>(null);
  const activeWorldId = useRef<string | null>(null);
  const pendingStart = useRef<PendingRequest | null>(null);
  const pendingCustomStart = useRef<PendingRequest | null>(null);
  const pendingTurn = useRef<PendingRequest | null>(null);

  const begin = useCallback((operation: Operation) => {
    if (activeOperation.current !== null) return null;
    const controller = new AbortController();
    activeOperation.current = controller;
    setError(null);
    setBusy(operation);
    return controller;
  }, []);

  const finish = useCallback((controller: AbortController) => {
    if (activeOperation.current !== controller) return;
    activeOperation.current = null;
    setBusy(null);
  }, []);

  const clearWorld = useCallback((worldId: string) => {
    activeWorldId.current = null;
    pendingTurn.current = null;
    removeSavedWorldId(worldId);
    setLoaded(null);
  }, []);

  const reload = useCallback(async () => {
    const controller = begin('load');
    if (!controller) return;
    const { signal } = controller;
    const worldId = activeWorldId.current ?? readSavedWorldId();

    try {
      const [scenarioResult, worldResult] = await Promise.allSettled([
        request<Scenario>(`/scenarios/${SCENARIO_ID}`, signal),
        worldId ? loadWorld(worldId, signal) : Promise.resolve(null),
      ]);
      if (signal.aborted) return;

      if (scenarioResult.status === 'fulfilled') {
        setScenario(scenarioResult.value);
      } else {
        setError(errorMessage(scenarioResult.reason, '시나리오를 불러오지 못했습니다.'));
      }

      if (worldResult.status === 'fulfilled') {
        activeWorldId.current = worldResult.value?.world.world_id ?? null;
        setLoaded(worldResult.value);
      } else if (worldId && hasStatus(worldResult.reason, 404)) {
        clearWorld(worldId);
        setError(MISSING_WORLD);
      } else {
        setError(errorMessage(worldResult.reason, '이전 세계선을 불러오지 못했습니다. 다시 시도해 주세요.'));
      }
    } finally {
      finish(controller);
    }
  }, [begin, clearWorld, finish]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void reload();
    });
    return () => {
      cancelled = true;
      activeOperation.current?.abort();
      activeOperation.current = null;
    };
  }, [reload]);

  async function startWorld(payload: StartPayload): Promise<boolean> {
    const controller = begin('start');
    if (!controller) return false;
    const { signal } = controller;
    const isCustom = 'premise' in payload;
    const pending = isCustom ? pendingCustomStart : pendingStart;

    try {
      pending.current = pendingKey(pending.current, payload);
      const body = { ...payload, request_key: pending.current.key };
      let result: LoadedWorld;
      if (isCustom) {
        const world = await request<World>('/worlds/custom', signal, body);
        result = { world, events: [] };
      } else {
        const created = await request<Pick<World, 'world_id'>>('/worlds', signal, body);
        result = await loadWorld(created.world_id, signal);
      }
      if (signal.aborted) return false;

      pending.current = null;
      pendingTurn.current = null;
      activeWorldId.current = result.world.world_id;
      saveWorldId(result.world.world_id);
      setLoaded(result);
      return true;
    } catch (error) {
      if (!signal.aborted) {
        if (hasStatus(error, 409)) pending.current = null;
        setError(errorMessage(error, '새 세계선을 시작하지 못했습니다. 다시 시도해 주세요.'));
      }
      return false;
    } finally {
      finish(controller);
    }
  }

  async function start(): Promise<boolean> {
    if (!scenario) return false;
    return startWorld({ scenario_id: scenario.id, intervention: scenario.intervention });
  }

  function startCustom(premise: string): Promise<boolean> {
    return startWorld({ premise: premise.trim() });
  }

  const world = loaded?.world ?? null;
  const nextYear = world && world.scenario_id !== null && world.current_year < END_YEAR
    ? Math.min(world.current_year + YEARS_PER_TURN, END_YEAR)
    : null;

  async function advanceWorld({ world, events }: LoadedWorld, action: TurnPayload): Promise<boolean> {
    const controller = begin('advance');
    if (!controller) return false;
    const { signal } = controller;
    const worldId = world.world_id;
    const isCustom = world.scenario_id === null;

    try {
      const payload = {
        expected_head_snapshot_id: world.head_snapshot_id,
        ...action,
      };
      pendingTurn.current = pendingKey(pendingTurn.current, { worldId, ...payload });
      const turn = await request<Turn>(`/worlds/${encodeURIComponent(worldId)}/turns`, signal, {
        ...payload,
        request_key: pendingTurn.current.key,
      });
      if (signal.aborted) return false;

      if (isCustom && !turn.state) throw new ApiError(502, 'generation_failed');
      const assumptions = world.state.confirmed_assumptions;
      const state = turn.state ?? {
        confirmed_assumptions: action.intervention ? [...assumptions, action.intervention] : assumptions,
      };
      pendingTurn.current = null;
      setLoaded({
        world: {
          ...world,
          current_year: turn.current_year,
          head_snapshot_id: turn.head_snapshot_id,
          state,
        },
        events: [...events, ...turn.events],
      });
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      if (hasStatus(error, 409)) {
        pendingTurn.current = null;
        try {
          const latest = await loadWorld(worldId, signal);
          if (signal.aborted) return false;
          setLoaded(latest);
          if (isCustom) {
            setError('세계선의 최신 상태를 불러왔습니다. 새 선택지를 확인한 뒤 진행해 주세요.');
          } else if (latest.world.current_year < END_YEAR) {
            setError('세계선의 최신 상태를 불러왔습니다. 다음 턴을 다시 진행해 주세요.');
          } else {
            setError('세계선의 최신 상태를 불러왔습니다. 시뮬레이션이 2010년까지 진행되었습니다.');
          }
        } catch (refreshError) {
          if (signal.aborted) return false;
          if (hasStatus(refreshError, 404)) {
            clearWorld(worldId);
            setError(MISSING_WORLD);
          } else {
            setError('세계선이 변경되었습니다. 최신 상태를 다시 불러와 주세요.');
          }
        }
      } else if (hasStatus(error, 404)) {
        clearWorld(worldId);
        setError(MISSING_WORLD);
      } else if (isCustom && hasStatus(error, 400)) {
        setError('현재 세계선에서 사용할 수 있는 선택지를 골라 다시 시도해 주세요.');
      } else {
        setError(errorMessage(error, '턴을 진행하지 못했습니다. 다시 시도해 주세요.', 'advance'));
      }
      return false;
    } finally {
      finish(controller);
    }
  }

  async function advance(intervention?: string): Promise<boolean> {
    if (!loaded || nextYear === null) return false;
    return advanceWorld(loaded, { target_year: nextYear, intervention: intervention?.trim() || null });
  }

  async function advanceCustom(action?: CustomTurnAction): Promise<boolean> {
    if (!loaded || loaded.world.scenario_id !== null) return false;
    const intervention = action?.intervention?.trim();
    if (intervention) return advanceWorld(loaded, { intervention });
    return advanceWorld(loaded, action?.choiceIndex === undefined ? {} : { choice_index: action.choiceIndex });
  }

  return {
    scenario, world, events: loaded?.events ?? [], busy, error,
    reload, start, startCustom, advance, advanceCustom, nextYear,
  };
}
