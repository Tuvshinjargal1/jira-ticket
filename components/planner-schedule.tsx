"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, ExternalLink, Loader2, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import type { BoardTask, ChecklistItem } from "@/lib/planner-board";
import { cn } from "@/lib/utils";
import { DueDatePicker } from "@/components/due-date-picker";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

type Person = { name: string; tasks: BoardTask[] };

type Board = { planUrl: string; people: Person[] };

type Account = { email: string; name: string };

function todayInUlaanbaatar(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ulaanbaatar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function daysUntil(dueDate: string | null, today: string): number | null {
  if (!dueDate) return null;
  const due = Date.parse(`${dueDate}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  return Math.round((due - now) / 86_400_000);
}

function formatDay(dueDate: string): string {
  const [year, month, day] = dueDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("mn-MN", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
  });
}

function dueLabel(dueDate: string | null, today: string): string {
  const days = daysUntil(dueDate, today);
  if (days === null || !dueDate) return "Огноо тавих";
  const when = formatDay(dueDate);
  if (days < 0) return `${when} · ${-days} хоног хэтэрсэн`;
  if (days === 0) return `${when} · Өнөөдөр`;
  if (days === 1) return `${when} · Маргааш`;
  return `${when} · ${days} хоног үлдсэн`;
}

async function fetchBoard(completed: boolean, fresh: boolean): Promise<Board> {
  const params = new URLSearchParams();
  if (completed) params.set("completed", "1");
  if (fresh) params.set("fresh", "1");
  const query = params.toString();
  const response = await fetch(`/api/planner/schedule${query ? `?${query}` : ""}`);
  const data = (await response.json()) as Board & { error?: string };
  if (!response.ok) throw new Error(data.error || "Хуваарь татаж чадсангүй");
  return { planUrl: data.planUrl, people: data.people };
}

function mergeCompleted(open: Board, done: Board): Board {
  const byName = new Map(open.people.map((person) => [person.name, new Map(person.tasks.map((task) => [task.id, task]))]));
  for (const person of done.people) {
    const tasks = byName.get(person.name) ?? new Map<string, BoardTask>();
    for (const task of person.tasks) tasks.set(task.id, task);
    byName.set(person.name, tasks);
  }
  const order = open.people.map((person) => person.name);
  for (const person of done.people) {
    if (!order.includes(person.name)) order.push(person.name);
  }
  return {
    planUrl: open.planUrl,
    people: order.map((name) => ({
      name,
      tasks: [...(byName.get(name)?.values() ?? [])],
    })),
  };
}

function compareTasks(a: BoardTask, b: BoardTask): number {
  if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  if (a.dueDate) return -1;
  if (b.dueDate) return 1;
  return a.title.localeCompare(b.title);
}

function dueTone(dueDate: string | null, today: string): string {
  const days = daysUntil(dueDate, today);
  if (days === null) return "text-muted-foreground hover:bg-muted hover:text-foreground";
  if (days < 0) return "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300";
  if (days <= 2) return "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300";
  if (days <= 7) return "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300";
  return "bg-muted text-muted-foreground";
}

/** Багана доторх бүлгүүд — Planner-ийн статусын дарааллаар */
const STATUS_GROUPS: { status: BoardTask["status"]; label: string; dot: string }[] = [
  { status: "In Progress", label: "Хийгдэж байгаа", dot: "bg-blue-500" },
  { status: "Not Started", label: "Эхлээгүй", dot: "bg-emerald-500" },
  { status: "Completed", label: "Дууссан", dot: "bg-muted-foreground/50" },
];

const COLUMN_STORAGE_KEY = "planner-schedule-columns";
const SCHEDULE_CACHE_MS = 3 * 60 * 1000;

type ScheduleCache = {
  fetchedAt: number;
  board: Board;
  checks: Record<string, ChecklistItem[]>;
  doneLoaded: boolean;
  showDone: boolean;
};

let scheduleCache: ScheduleCache | null = null;

export function clearScheduleCache() {
  scheduleCache = null;
}

function readScheduleCache(): ScheduleCache | null {
  if (!scheduleCache) return null;
  if (Date.now() - scheduleCache.fetchedAt > SCHEDULE_CACHE_MS) {
    scheduleCache = null;
    return null;
  }
  return scheduleCache;
}

function rememberSchedule(next: Omit<ScheduleCache, "fetchedAt">) {
  scheduleCache = {
    fetchedAt: scheduleCache?.fetchedAt ?? Date.now(),
    ...next,
  };
}

function readHiddenColumns(): string[] {
  try {
    const raw = localStorage.getItem(COLUMN_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}

function displayTitle(task: BoardTask): string {
  if (!task.key) return task.title;
  const prefix = `[${task.key}]`;
  return task.title.startsWith(prefix) ? task.title.slice(prefix.length).trim() : task.title;
}

/** Bucket нэр нь имэйлийн @-ийн өмнөх хэсэг эсвэл нэрийн аль нэг үгтэй таарвал тухайн хүнийх */
function isOwnColumn(column: string, account: Account): boolean {
  const name = column.trim().toLowerCase();
  if (!name) return false;
  if (account.email.split("@")[0].toLowerCase() === name) return true;
  return account.name.toLowerCase().split(/\s+/).includes(name);
}

export function PlannerSchedule({
  mode = "team",
  account = null,
}: {
  mode?: "team" | "mine";
  account?: Account | null;
}) {
  const mineOnly = mode === "mine";
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [doneLoaded, setDoneLoaded] = useState(false);
  const [loadingDone, setLoadingDone] = useState(false);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [columnsReady, setColumnsReady] = useState(false);
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [checks, setChecks] = useState<Record<string, ChecklistItem[]>>({});
  const [checkError, setCheckError] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [savingDue, setSavingDue] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ taskId: string; itemId: string; text: string } | null>(null);
  const showDoneRef = useRef(false);
  const today = todayInUlaanbaatar();
  showDoneRef.current = showDone;

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    setError(null);
    setDoneLoaded(false);
    if (fresh) scheduleCache = null;
    try {
      const openBoard = await fetchBoard(false, fresh);
      if (!showDoneRef.current) {
        setBoard(openBoard);
        rememberSchedule({ board: openBoard, checks: {}, doneLoaded: false, showDone: false });
        return;
      }
      const completed = await fetchBoard(true, fresh);
      const merged = mergeCompleted(openBoard, completed);
      setBoard(merged);
      setDoneLoaded(true);
      rememberSchedule({ board: merged, checks: {}, doneLoaded: true, showDone: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  async function loadCompleted() {
    setLoadingDone(true);
    setError(null);
    try {
      const data = await fetchBoard(true, false);
      setBoard((current) => {
        const merged = current ? mergeCompleted(current, data) : data;
        rememberSchedule({
          board: merged,
          checks,
          doneLoaded: true,
          showDone: true,
        });
        return merged;
      });
      setDoneLoaded(true);
      setShowDone(true);
    } catch (err: unknown) {
      setShowDone(false);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingDone(false);
    }
  }

  useEffect(() => {
    const cached = readScheduleCache();
    if (cached) {
      setBoard(cached.board);
      setChecks(cached.checks);
      setDoneLoaded(cached.doneLoaded);
      setShowDone(cached.showDone);
      setLoading(false);
      return;
    }
    load();
  }, [load]);

  useEffect(() => {
    if (loading || !board) return;
    rememberSchedule({ board, checks, doneLoaded, showDone });
  }, [board, checks, doneLoaded, showDone, loading]);

  useEffect(() => {
    setHiddenColumns(readHiddenColumns());
    setColumnsReady(true);
  }, []);

  useEffect(() => {
    if (!columnsReady) return;
    localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(hiddenColumns));
  }, [hiddenColumns, columnsReady]);

  const visiblePeople = useMemo(() => {
    if (!board) return [];
    return board.people.map((person) => ({
      ...person,
      tasks: person.tasks
        .filter((task) => showDone || task.percentComplete < 100)
        .sort(compareTasks),
    }));
  }, [board, showDone]);

  const ownColumn = useMemo(() => {
    if (!board || !account) return null;
    return board.people.find((person) => isOwnColumn(person.name, account))?.name ?? null;
  }, [board, account]);

  const shownPeople = useMemo(
    () =>
      visiblePeople.filter((person) =>
        mineOnly ? person.name === ownColumn : !hiddenColumns.includes(person.name)
      ),
    [visiblePeople, hiddenColumns, mineOnly, ownColumn]
  );

  function hideColumn(name: string) {
    setHiddenColumns((prev) => (prev.includes(name) ? prev : [...prev, name]));
  }

  function showColumn(name: string) {
    setHiddenColumns((prev) => prev.filter((item) => item !== name));
  }

  const summary = useMemo(() => {
    const tasks = shownPeople.flatMap((person) => person.tasks);
    return {
      open: tasks.length,
      overdue: tasks.filter((task) => (daysUntil(task.dueDate, today) ?? 0) < 0 && task.dueDate).length,
      week: tasks.filter((task) => {
        const days = daysUntil(task.dueDate, today);
        return days !== null && days >= 0 && days <= 7;
      }).length,
      undated: tasks.filter((task) => !task.dueDate).length,
    };
  }, [shownPeople, today]);

  async function loadChecks(taskId: string) {
    setCheckError((prev) => ({ ...prev, [taskId]: "" }));
    try {
      const response = await fetch(`/api/planner/tasks/${taskId}/checklist`);
      const data = (await response.json()) as { items?: ChecklistItem[]; error?: string };
      if (!response.ok) throw new Error(data.error || "task татаж чадсангүй");
      setChecks((prev) => ({ ...prev, [taskId]: data.items ?? [] }));
    } catch (err: unknown) {
      setCheckError((prev) => ({
        ...prev,
        [taskId]: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  function toggleTask(taskId: string) {
    setOpenTask((current) => {
      const next = current === taskId ? null : taskId;
      if (next && !checks[next]) loadChecks(next);
      return next;
    });
  }

  async function addSubtask(taskId: string) {
    const title = (drafts[taskId] ?? "").trim();
    if (!title) return;
    setSaving(taskId);
    setCheckError((prev) => ({ ...prev, [taskId]: "" }));
    try {
      const response = await fetch(`/api/planner/tasks/${taskId}/checklist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      const data = (await response.json()) as { items?: ChecklistItem[]; error?: string };
      if (!response.ok) throw new Error(data.error || "task нэмэгдсэнгүй");
      setChecks((prev) => ({ ...prev, [taskId]: data.items ?? [] }));
      setDrafts((prev) => ({ ...prev, [taskId]: "" }));
    } catch (err: unknown) {
      setCheckError((prev) => ({
        ...prev,
        [taskId]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setSaving(null);
    }
  }

  function applyDueDate(taskId: string, dueDate: string | null) {
    setBoard((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        people: prev.people.map((person) => ({
          ...person,
          tasks: person.tasks.map((task) =>
            task.id === taskId
              ? { ...task, dueDate, dueSource: dueDate ? "planner" : null }
              : task
          ),
        })),
      };
    });
  }

  async function saveDueDate(taskId: string, value: string, previous: string | null) {
    const dueDate = value || null;
    applyDueDate(taskId, dueDate);
    setSavingDue(taskId);
    setCheckError((prev) => ({ ...prev, [taskId]: "" }));
    try {
      const response = await fetch(`/api/planner/tasks/${taskId}/due`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dueDate }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Огноо хадгалагдсангүй");
    } catch (err: unknown) {
      applyDueDate(taskId, previous);
      setCheckError((prev) => ({
        ...prev,
        [taskId]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setSavingDue(null);
    }
  }

  async function removeSubtask(taskId: string, item: ChecklistItem) {
    const previous = checks[taskId] ?? [];
    setChecks((prev) => ({
      ...prev,
      [taskId]: previous.filter((row) => row.id !== item.id),
    }));
    try {
      const response = await fetch(`/api/planner/tasks/${taskId}/checklist`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: item.id }),
      });
      const data = (await response.json()) as { items?: ChecklistItem[]; error?: string };
      if (!response.ok) throw new Error(data.error || "task устгагдсангүй");
      setChecks((prev) => ({ ...prev, [taskId]: data.items ?? [] }));
    } catch (err: unknown) {
      setChecks((prev) => ({ ...prev, [taskId]: previous }));
      setCheckError((prev) => ({
        ...prev,
        [taskId]: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  async function renameSubtask(taskId: string, item: ChecklistItem, title: string) {
    const text = title.trim();
    if (!text || text === item.title) {
      setEditing(null);
      return;
    }
    setSaving(taskId);
    setCheckError((prev) => ({ ...prev, [taskId]: "" }));
    try {
      const response = await fetch(`/api/planner/tasks/${taskId}/checklist`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: item.id, title: text }),
      });
      const data = (await response.json()) as { items?: ChecklistItem[]; error?: string };
      if (!response.ok) throw new Error(data.error || "task засагдсангүй");
      setChecks((prev) => ({ ...prev, [taskId]: data.items ?? [] }));
      setEditing(null);
    } catch (err: unknown) {
      setCheckError((prev) => ({
        ...prev,
        [taskId]: err instanceof Error ? err.message : String(err),
      }));
    } finally {
      setSaving(null);
    }
  }

  async function toggleSubtask(taskId: string, item: ChecklistItem) {
    const previous = checks[taskId] ?? [];
    setChecks((prev) => ({
      ...prev,
      [taskId]: previous.map((row) =>
        row.id === item.id ? { ...row, isChecked: !row.isChecked } : row
      ),
    }));
    try {
      const response = await fetch(`/api/planner/tasks/${taskId}/checklist`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: item.id, isChecked: !item.isChecked }),
      });
      const data = (await response.json()) as { items?: ChecklistItem[]; error?: string };
      if (!response.ok) throw new Error(data.error || "task шинэчлэгдсэнгүй");
      setChecks((prev) => ({ ...prev, [taskId]: data.items ?? [] }));
    } catch (err: unknown) {
      setChecks((prev) => ({ ...prev, [taskId]: previous }));
      setCheckError((prev) => ({
        ...prev,
        [taskId]: err instanceof Error ? err.message : String(err),
      }));
    }
  }

  function renderTask(task: BoardTask) {
    const expanded = openTask === task.id;
    const items = checks[task.id];
    return (
      <div
        key={task.id}
        className={cn(
          "rounded-lg bg-card ring-1 ring-foreground/10",
          task.status === "Completed" && "opacity-60"
        )}
      >
        <button
          type="button"
          aria-expanded={expanded}
          className="flex w-full items-start gap-1.5 px-2.5 pt-2.5 text-left"
          onClick={() => toggleTask(task.id)}
        >
          {expanded ? (
            <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 flex-1 text-sm leading-snug">{displayTitle(task)}</span>
        </button>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1.5 pr-2.5 pb-2 pl-8">
          {task.key && (
            <a
              href={`https://zerotech.atlassian.net/browse/${task.key}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
            >
              {task.key}
            </a>
          )}
          <DueDatePicker
            value={task.dueDate}
            today={today}
            label={dueLabel(task.dueDate, today)}
            tone={dueTone(task.dueDate, today)}
            disabled={savingDue === task.id}
            onChange={(value) => saveDueDate(task.id, value, task.dueDate)}
            className="mt-0"
          />
        </div>
        {!expanded && checkError[task.id] && (
          <p className="pr-2.5 pb-2 pl-8 text-xs text-destructive">{checkError[task.id]}</p>
        )}

        {expanded && (
          <div className="mx-2.5 mb-2.5 space-y-2 border-t pt-2.5">
            {!items && !checkError[task.id] && (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" />
                task татаж байна…
              </p>
            )}
            {items?.length === 0 && (
              <p className="text-xs text-muted-foreground">task алга.</p>
            )}
            {items?.map((item) =>
              editing?.taskId === task.id && editing.itemId === item.id ? (
                <form
                  key={item.id}
                  className="flex gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    renameSubtask(task.id, item, editing.text);
                  }}
                >
                  <input
                    autoFocus
                    value={editing.text}
                    maxLength={100}
                    onChange={(event) =>
                      setEditing({ taskId: task.id, itemId: item.id, text: event.target.value })
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Escape") setEditing(null);
                    }}
                    className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                  />
                  <Button type="submit" size="sm" disabled={saving === task.id}>
                    Хадгалах
                  </Button>
                </form>
              ) : (
                <div key={item.id} className="flex items-start gap-2 text-sm">
                  <Checkbox
                    checked={item.isChecked}
                    onCheckedChange={() => toggleSubtask(task.id, item)}
                    className="mt-0.5"
                  />
                  <span className={cn("min-w-0 flex-1", item.isChecked && "text-muted-foreground line-through")}>
                    {item.title}
                  </span>
                  <button
                    type="button"
                    aria-label="task засах"
                    className="rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => setEditing({ taskId: task.id, itemId: item.id, text: item.title })}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="task устгах"
                    className="rounded-md p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
                    onClick={() => removeSubtask(task.id, item)}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              )
            )}
            <form
              className="flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                addSubtask(task.id);
              }}
            >
              <input
                value={drafts[task.id] ?? ""}
                onChange={(event) =>
                  setDrafts((prev) => ({ ...prev, [task.id]: event.target.value }))
                }
                placeholder="task бичих…"
                maxLength={100}
                className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
              <Button type="submit" size="sm" disabled={saving === task.id}>
                {saving === task.id ? <Loader2 className="animate-spin" /> : <Plus />}
                Нэмэх
              </Button>
            </form>
            {checkError[task.id] && (
              <p className="text-xs text-destructive">{checkError[task.id]}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  const someHidden = visiblePeople.some((person) => hiddenColumns.includes(person.name));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-card px-3 py-2 ring-1 ring-foreground/10">
        {mineOnly ? (
          <span className="text-sm font-medium">
            {account ? `${account.name} — таны ажлууд` : "Нэвтэрсэн хэрэглэгчийг тодорхойлж байна…"}
          </span>
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs text-muted-foreground">Багана</span>
            {visiblePeople.map((person) => {
              const shown = !hiddenColumns.includes(person.name);
              return (
                <Button
                  key={person.name}
                  type="button"
                  size="sm"
                  variant={shown ? "secondary" : "ghost"}
                  aria-pressed={shown}
                  className={cn(!shown && "text-muted-foreground")}
                  onClick={() => (shown ? hideColumn(person.name) : showColumn(person.name))}
                >
                  {shown ? <Check /> : <Plus />}
                  {person.name}
                  <span className="text-xs tabular-nums opacity-60">{person.tasks.length}</span>
                </Button>
              );
            })}
            {someHidden && (
              <Button type="button" size="sm" variant="link" onClick={() => setHiddenColumns([])}>
                Бүгдийг харуулах
              </Button>
            )}
          </div>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <Checkbox
              checked={showDone}
              disabled={loading || loadingDone}
              onCheckedChange={(value) => {
                const next = value === true;
                if (next && !doneLoaded) {
                  loadCompleted();
                  return;
                }
                setShowDone(next);
              }}
            />
            {loadingDone ? "Дууссаныг татаж байна…" : "Дууссаныг харуулах"}
          </label>
          <Button variant="outline" size="sm" onClick={() => load(true)} disabled={loading}>
            <RefreshCw className={cn(loading && "animate-spin")} />
            Шинэчлэх
          </Button>
          {board && (
            <a
              href={board.planUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
            >
              Planner
              <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
      </div>

      {error && (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
      )}

      {loading && !board && (
        <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Хуваарь татаж байна…
        </div>
      )}

      {board && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Үлдсэн ажил" value={summary.open} />
            <Stat
              label="Хэтэрсэн"
              value={summary.overdue}
              className={summary.overdue > 0 ? "text-red-600 dark:text-red-400" : undefined}
            />
            <Stat label="7 хоногт" value={summary.week} />
            <Stat label="Огноогүй" value={summary.undated} />
          </div>

          {shownPeople.length === 0 && (!mineOnly || account) && (
            <p className="rounded-xl bg-card px-4 py-8 text-center text-sm text-muted-foreground ring-1 ring-foreground/10">
              {mineOnly
                ? `Planner дээр таны нэртэй багана олдсонгүй (${account?.email}).`
                : "Багана сонгоогүй байна. Дээрх нэр дээр дарж нэмнэ."}
            </p>
          )}

          <div
            className={cn(
              "grid items-start gap-3",
              mineOnly
                ? "grid-cols-1"
                : shownPeople.length === 1
                ? "grid-cols-1 md:grid-cols-2"
                : "grid-cols-1 md:grid-cols-2 xl:grid-cols-[repeat(auto-fit,minmax(15rem,1fr))]"
            )}
          >
            {shownPeople.map((person) => {
              const overdue = person.tasks.filter(
                (task) => task.dueDate && (daysUntil(task.dueDate, today) ?? 0) < 0
              ).length;
              return (
                <section
                  key={person.name}
                  className={cn(
                    "flex min-w-0 flex-col rounded-xl bg-muted/50 ring-1 ring-foreground/10",
                    !mineOnly && "max-h-[70vh] md:max-h-[calc(100vh-14rem)]"
                  )}
                >
                  <header className="flex items-start gap-2 border-b px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{person.name}</div>
                      <div className="text-xs tabular-nums text-muted-foreground">
                        {person.tasks.length} ажил
                        {overdue > 0 && (
                          <span className="font-medium text-red-600 dark:text-red-400"> · {overdue} хэтэрсэн</span>
                        )}
                      </div>
                    </div>
                    {!mineOnly && (
                      <button
                        type="button"
                        aria-label={`${person.name} баганыг хасах`}
                        className="-mr-1 rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                        onClick={() => hideColumn(person.name)}
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </header>
                  <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-2">
                    {person.tasks.length === 0 && (
                      <p className="px-1 py-2 text-sm text-muted-foreground">Үлдсэн ажил алга.</p>
                    )}
                    {STATUS_GROUPS.map((group) => {
                      const tasks = person.tasks.filter((task) => task.status === group.status);
                      if (!tasks.length) return null;
                      return (
                        <div key={group.status} className="space-y-1.5">
                          <div className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted-foreground">
                            <span className={cn("size-1.5 rounded-full", group.dot)} />
                            {group.label}
                            <span className="tabular-nums opacity-70">{tasks.length}</span>
                          </div>
                          <div
                            className={cn(
                              "flex flex-col gap-1.5",
                              mineOnly && "md:grid md:grid-cols-2 md:items-start"
                            )}
                          >
                            {tasks.map(renderTask)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 rounded-lg bg-card px-3 py-2 ring-1 ring-foreground/10">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className={cn("text-lg font-semibold tabular-nums", className)}>{value}</span>
    </div>
  );
}
