"use client";

// 메뉴 청문회 화면: 준비(확인·동의) → 증언 → 변론 → 판결. 숫자·메뉴 이름은 서버 스냅샷에서만 그린다.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Char, type CharName } from "@/app/_components/Char";
import { CONSENT_VERSION, JUDGE, REASON_LABEL, REASONS, render, type ActionId, type Decision, type OfferedStatus, type ReasonCode, type Utterance, type WitnessKind } from "@/lib/hearing/schema";
import type { HearingView } from "@/lib/hearing/view";

const KIND_CHAR: Record<WitnessKind, CharName> = {
  challenge_eaten: "hachiware-shrimp",
  ask_choice: "momonga-skewer",
  challenge_absent: "chiikawa-rice",
  supplement: "usagi-salad",
};
const KIND_LABEL: Record<WitnessKind, string> = {
  challenge_eaten: "먹은 메뉴",
  ask_choice: "먹은 메뉴",
  challenge_absent: "안 먹은 메뉴",
  supplement: "보완 후보",
};
const DECISION_LABEL: Record<Decision, string> = {
  choice_respected: "선택 존중",
  alternative_available: "다른 선택지 있었음",
  claim_withdrawn: "항의 철회",
  insufficient_context: "판단 보류",
  correction_needed: "기록 확인 필요",
};
const STATUS_LABEL: Record<OfferedStatus, string> = { not_eaten: "안 먹었어요", eaten_unlogged: "먹었는데 기록 안 함", unavailable: "품절·없었어요", unknown: "모르겠어요" };
const ERROR_LABEL: Record<string, string> = {
  daily_limit: "청문회는 하루 5번까지 열 수 있어요. 내일 다시 열어 주세요.",
  login_required: "로그인이 필요해요.",
  in_progress: "이미 열리는 중이에요. 잠시 뒤 새로 고쳐 주세요.",
  stale: "기록이 바뀌어서 이 청문회는 끝났어요. 다시 열어 주세요.",
  empty_meal: "메뉴가 없는 기록은 청문회를 열 수 없어요.",
  not_found: "기록을 찾을 수 없어요.",
};

type Prep = { mealLogId: number; title: string; notLogged: { id: number; name: string }[]; provider: { configured: boolean; host: string | null; model: string | null } };
type Props = { demo: true; initial: null; prep?: undefined } | { demo?: false; initial: HearingView | null; prep: Prep };

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({ error: "network" }));
  if (!res.ok) throw new Error(json.error ?? "error");
  return json;
}

export function Courtroom(props: Props) {
  const [view, setView] = useState<HearingView | null>(props.initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [moved, setMoved] = useState(false); // 이 화면에서 열거나 판결했을 때만 새 내용으로 초점을 옮긴다 (첫 로드는 그대로)
  const running = useRef(false);

  async function run(f: () => Promise<HearingView>) {
    if (running.current) return; // 다시 그려지기 전 두 번 눌러도 요청은 하나 (회차·하루 한도가 두 번 깎이지 않게)
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      setView(await f());
      setMoved(true);
    } catch (e) {
      const code = e instanceof Error ? e.message : "error";
      // 변론 중 기록이 바뀌면 변론 폼 대신 "새 청문회 준비"를 보여 준다
      if (code === "stale") setView((v) => v && { ...v, stale: true });
      else setError(code);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const restart = () => {
    setView(null);
    setError(null);
  };

  const open = (statuses: Record<number, OfferedStatus>, complete: boolean) =>
    run(async () => {
      if (props.demo) return post("/api/hearings/demo", { stage: "opening" });
      return post("/api/hearings", { meal_log_id: props.prep.mealLogId, statuses, complete, consent_version: CONSENT_VERSION, request_id: crypto.randomUUID() });
    });

  const defend = (reason: ReasonCode | null, target: string | null, text?: string) =>
    run(async () => {
      if (props.demo) {
        const v: HearingView = await post("/api/hearings/demo", { stage: "verdict", reason, target, text });
        return { ...v, opening: view!.opening, openingSource: view!.openingSource }; // 예시는 저장하지 않으니 증언은 화면에 있던 것
      }
      return post(`/api/hearings/${view!.id}/defense`, { reason, target, text });
    });

  return (
    <div className="space-y-4">
      <p role="status" className="sr-only">
        {busy ? (view ? "판결을 기다리는 중이에요" : "증인을 부르는 중이에요") : ""}
      </p>
      {!view && (props.demo ? <DemoStart busy={busy} onOpen={() => open({}, true)} /> : <PrepForm prep={props.prep} busy={busy} onOpen={open} />)}
      {view && <Hearing view={view} busy={busy} demo={!!props.demo} onDefend={defend} onRestart={restart} focus={moved} mealLogId={props.prep?.mealLogId} />}
      {error && (
        <p role="alert" className="card rounded-2xl p-3 text-sm text-red-700">
          {ERROR_LABEL[error] ?? "잠시 문제가 생겼어요. 다시 시도해 주세요."}
        </p>
      )}
      {view?.stale && !props.demo && (
        <div className="card space-y-2 rounded-2xl p-4 text-sm">
          <p>{ERROR_LABEL.stale}</p>
          <button type="button" className="btn-primary w-full rounded-2xl p-3 font-semibold" onClick={restart}>
            새 청문회 준비
          </button>
        </div>
      )}
    </div>
  );
}

function DemoStart({ busy, onOpen }: { busy: boolean; onOpen: () => void }) {
  return (
    <section className="card space-y-3 rounded-3xl p-4">
      <p className="inline-block rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">예시 식사</p>
      <p className="text-sm text-gray-700">점심에 돈까스·잡곡밥·미역국·배추김치를 먹었고, 그린샐러드·계란말이·시금치나물은 안 먹은 가상의 식사예요. 저장되지 않아요.</p>
      <button type="button" disabled={busy} onClick={onOpen} className="btn-primary w-full rounded-2xl p-3 font-semibold disabled:opacity-40">
        {busy ? "증인 부르는 중…" : "청문회 열기"}
      </button>
    </section>
  );
}

function PrepForm({ prep, busy, onOpen }: { prep: Prep; busy: boolean; onOpen: (s: Record<number, OfferedStatus>, complete: boolean) => void }) {
  const [statuses, setStatuses] = useState<Record<number, OfferedStatus>>({});
  const [complete, setComplete] = useState(false);
  return (
    <section className="card space-y-4 rounded-3xl p-4">
      <h2 className="font-semibold">{prep.title}</h2>
      {prep.notLogged.length > 0 ? (
        <div className="space-y-2">
          <p className="text-sm text-gray-600">식단표에 있었지만 기록에 없는 메뉴예요. &ldquo;안 먹었어요&rdquo;로 고른 메뉴만 증인으로 나와요.</p>
          {prep.notLogged.map((m) => (
            <label key={m.id} className="flex items-center justify-between gap-2 text-sm">
              <span>{m.name}</span>
              <select
                value={statuses[m.id] ?? "unknown"}
                onChange={(e) => setStatuses({ ...statuses, [m.id]: e.target.value as OfferedStatus })}
                className="min-h-11 shrink-0 rounded-xl border border-gray-200 px-2"
              >
                {(Object.keys(STATUS_LABEL) as OfferedStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-600">이 끼니 식단표가 없거나 모두 기록했어요. 먹은 메뉴만 증인으로 나와요.</p>
      )}
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={complete} onChange={(e) => setComplete(e.target.checked)} className="size-5 shrink-0" />
        <span>이 기록이 이번 끼니에 먹은 전부예요</span>
      </label>
      <p className="rounded-2xl bg-white/60 p-3 text-xs leading-relaxed text-gray-600">
        {prep.provider.configured ? (
          <>
            대사를 만들려고 메뉴 이름·추정 수치·날짜와 끼니·고른 변론 이유(&ldquo;직접 말하기&rdquo;면 쓴 글도)를 외부 AI(
            {prep.provider.host}, {prep.provider.model})로 보내요. 사진·이름·이메일·키·몸무게는 보내지 않아요. 결과는 30일 뒤 지워져요.
          </>
        ) : (
          <>지금은 외부 AI가 연결되어 있지 않아 기본 대사로 진행해요. 수치는 같은 규칙으로 계산해요.</>
        )}
      </p>
      <button type="button" disabled={busy} onClick={() => onOpen(statuses, complete)} className="btn-primary w-full rounded-2xl p-3 font-semibold disabled:opacity-40">
        {busy ? "증인 부르는 중…" : "동의하고 청문회 열기"}
      </button>
    </section>
  );
}

function Bubble({ u, view, label }: { u: Utterance; view: HearingView; label?: string }) {
  const judge = u.speaker_id === JUDGE;
  const w = view.case.witnesses.find((x) => x.id === u.speaker_id);
  const name = judge ? "판사" : w ? `${view.case.menus[w.menuRef] ?? ""} · ${KIND_LABEL[w.kind]}` : "";
  return (
    <div className={`pop flex items-end gap-2 ${judge ? "flex-row-reverse" : ""}`}>
      <Char name={judge ? "kurimanju-tea" : w ? KIND_CHAR[w.kind] : "chiikawa-chef"} size={56} className="shrink-0" />
      <div className={`card min-w-0 flex-1 rounded-3xl p-3 ${judge ? "rounded-br-md" : "rounded-bl-md"} ${w?.withdrawn ? "opacity-70" : ""}`}>
        <p className="text-xs font-semibold text-gray-500">
          {name}
          {label && <span className="ml-1 rounded-full bg-brand-soft px-2 py-0.5 text-brand">{label}</span>}
        </p>
        <p className="mt-1 text-[15px] leading-relaxed">{render(u.parts, view.case)}</p>
        {u.evidence_ids.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1">
            {u.evidence_ids.map((id) => (
              <li key={id} className="rounded-full bg-white/70 px-2 py-0.5 text-xs text-gray-600">
                {view.case.facts[id]}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

const ACTION: Record<Exclude<ActionId, "none">, (id?: number) => { href: string; label: string }> = {
  keep_choice: () => ({ href: "/", label: "이번 선택 유지" }),
  edit_log: (id) => ({ href: `/log/${id}`, label: "기록 고치기" }),
  next_menu: () => ({ href: "/", label: "다음 식단 보기" }),
};

function Hearing({
  view,
  busy,
  demo,
  mealLogId,
  onDefend,
  onRestart,
  focus,
}: {
  view: HearingView;
  busy: boolean;
  demo: boolean;
  mealLogId?: number;
  onDefend: (r: ReasonCode | null, target: string | null, text?: string) => void;
  onRestart: () => void;
  focus: boolean;
}) {
  const active = view.case.witnesses.filter((w) => !w.withdrawn || view.verdict);
  const [reason, setReason] = useState<ReasonCode | null>(null);
  const [target, setTarget] = useState<string | null>(active[0]?.id ?? null);
  const [text, setText] = useState("");
  const source = (s: string | null) => (s === "fallback" ? "기본 대사" : undefined);
  const noWitness = view.case.witnesses.length === 0;
  const openRef = useRef<HTMLElement>(null);
  const verdictRef = useRef<HTMLElement>(null);
  // 새 증언·판결로 초점을 옮겨 화면 읽기 사용자도 바로 듣게 한다
  useEffect(() => {
    if (focus) (view.verdict ? verdictRef : openRef).current?.focus();
  }, [focus, view.verdict]);

  return (
    <>
      {view.case.example && <p className="inline-block rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">예시 식사</p>}
      <section ref={openRef} tabIndex={-1} aria-label="증언" className="space-y-4 outline-none">
        {view.opening.utterances.length === 0 ? (
          <p className="card rounded-2xl p-3 text-sm text-gray-600">이번 식사에는 부를 증인이 없어요.</p>
        ) : (
          view.opening.utterances.map((u, i) => <Bubble key={`o${i}`} u={u} view={view} label={i === 0 ? source(view.openingSource) : undefined} />)
        )}
      </section>

      {!view.verdict && !view.stale && (
        <section className="card space-y-3 rounded-3xl p-4">
          <h2 className="font-semibold">변론</h2>
          {/* 증인이 없으면 변론할 상대가 없어 바로 판결만 */}
          {!noWitness && (
            <div role="group" aria-label="변론 이유" className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => setReason(r)}
                  className={`min-h-11 rounded-full px-3 text-sm ${reason === r ? "btn-primary font-semibold" : "bg-white/60"}`}
                >
                  {REASON_LABEL[r]}
                </button>
              ))}
            </div>
          )}
          {view.case.witnesses.length > 1 && (
            <label className="flex items-center gap-2 text-sm">
              <span className="shrink-0 text-gray-600">누구에게</span>
              <select value={target ?? ""} onChange={(e) => setTarget(e.target.value || null)} className="min-h-11 min-w-0 flex-1 rounded-xl border border-gray-200 px-2">
                {view.case.witnesses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {view.case.menus[w.menuRef]} ({KIND_LABEL[w.kind]})
                  </option>
                ))}
              </select>
            </label>
          )}
          {reason === "other" && (
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={80}
              aria-label="변론 직접 쓰기"
              placeholder="80자 이내 · AI에 보내고 저장은 안 해요"
              className="min-h-11 w-full rounded-xl border border-gray-200 px-3 text-sm"
            />
          )}
          <div className="flex gap-2">
            {!noWitness && (
              <button
                type="button"
                disabled={busy || !reason}
                onClick={() => onDefend(reason, target, reason === "other" ? text : undefined)}
                className="btn-primary flex-1 rounded-2xl p-3 font-semibold disabled:opacity-40"
              >
                {busy ? "판결 중…" : "변론하기"}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => onDefend(null, null)}
              className={`min-h-11 rounded-2xl px-4 font-semibold disabled:opacity-40 ${noWitness ? "btn-primary flex-1" : "bg-white/60"}`}
            >
              바로 판결
            </button>
          </div>
        </section>
      )}

      {view.verdict && (
        <section ref={verdictRef} tabIndex={-1} aria-label="판결" className="space-y-4 outline-none">
          {view.verdict.utterances.map((u, i) => (
            <Bubble key={`v${i}`} u={u} view={view} label={u.speaker_id === JUDGE ? source(view.verdictSource) : undefined} />
          ))}
          <section className="card space-y-3 rounded-3xl p-4 text-center">
            <p className="text-sm text-gray-500">판결</p>
            <p className="font-[family-name:var(--font-jua)] text-2xl">{DECISION_LABEL[view.verdict.decision_code]}</p>
            <div className="flex gap-2">
              {view.case.actions
                .filter((a) => a !== "none" && !(demo && a === "edit_log"))
                .map((a) => {
                  const { href, label } = ACTION[a as Exclude<ActionId, "none">](mealLogId);
                  return (
                    <Link key={a} href={href} className={`flex-1 rounded-2xl p-3 text-sm font-semibold ${a === view.verdict!.action_id ? "btn-primary" : "bg-white/60"}`}>
                      {label}
                    </Link>
                  );
                })}
            </div>
            {/* 판결 뒤 같은 식사로 새 회차 (하루 5번 제한은 그대로) */}
            <button type="button" disabled={busy} onClick={onRestart} className="block min-h-11 w-full text-sm text-gray-600 underline">
              {demo ? "예시 청문회 다시 보기" : "이 식사로 청문회 다시 열기"}
            </button>
            {demo && (
              <Link href="/login?next=/log/new" className="block py-3 text-sm underline">
                내 식사로 청문회 열기
              </Link>
            )}
          </section>
        </section>
      )}
    </>
  );
}
