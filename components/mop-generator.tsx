"use client";

import { useEffect, useState } from "react";
import { FileDown, Loader2, Plus, RotateCcw, Trash2, XCircle } from "lucide-react";
import type { TicketWithParticipants } from "@/types";
import {
  buildChangeId,
  MOP_APPLICATIONS,
  MOP_DEFAULTS,
  MOP_DOWNTIMES,
  MOP_ENGINEERS,
  MOP_RESULTS,
  mopExamples,
  mopFileName,
  type MopApplication,
  type MopData,
  type MopValidation,
} from "@/lib/mop";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Жагсаалтуудыг textarea-д мөр мөрөөр нь засна; engineer=null үед нэвтэрсэн хүн */
type FormState = Omit<MopData, "engineer" | "purposes" | "changes" | "prerequisites"> & {
  engineer: string | null;
  purposes: string;
  changes: string;
  prerequisites: string;
};

const FIELD =
  "w-full rounded-lg border bg-background px-3 text-sm outline-none placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40";

function todayLocal(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function emptyForm(): FormState {
  return {
    ...MOP_DEFAULTS,
    engineer: null,
    date: todayLocal(),
    purposes: "",
    changes: "",
    prerequisites: "",
    validations: Array.from({ length: 4 }, () => ({ text: "", result: "yes/no" as const })),
  };
}

const toLines = (value: string) =>
  value.split("\n").map((line) => line.trim()).filter(Boolean);

const splitKeys = (value: string) => value.split(/[\s,]+/).filter(Boolean);

/** Өөр tab руу шилжээд буцахад бөглөсөн зүйл алдагдахгүй */
let draft: FormState | null = null;

function Field({ label, hint, className, children }: {
  label: string;
  hint?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted-foreground">{hint}</span>}
    </label>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="gap-0 py-0">
      <h2 className="border-b px-5 py-3 text-sm font-semibold">{title}</h2>
      <div className="space-y-4 p-5">{children}</div>
    </Card>
  );
}

export function MopGenerator({
  tickets,
  account,
}: {
  tickets: TicketWithParticipants[];
  account: { email: string } | null;
}) {
  const [form, setForm] = useState<FormState>(() => draft ?? emptyForm());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    draft = form;
  }, [form]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const setValidation = (index: number, patch: Partial<MopValidation>) =>
    setForm((prev) => ({
      ...prev,
      validations: prev.validations.map((v, i) => (i === index ? { ...v, ...patch } : v)),
    }));

  const login = account?.email.split("@")[0].toLowerCase();
  const engineer = form.engineer ?? MOP_ENGINEERS.find((e) => e.login === login)?.name ?? "";
  const examples = mopExamples(form.application);
  const changeId = buildChangeId(form);
  const usedKeys = splitKeys(form.ticket);
  const availableTickets = tickets.filter((t) => !usedKeys.includes(t.key));

  /** Ticket-ийн дугаарыг нэмж, гарчгийг нь зорилгын шинэ мөр болгоно */
  const addTicket = (key: string) => {
    const ticket = tickets.find((t) => t.key === key);
    if (!ticket) return;
    setForm((prev) => ({
      ...prev,
      ticket: [...splitKeys(prev.ticket), key].join(", "),
      purposes: [...toLines(prev.purposes), ticket.fields.summary.trim()].join("\n"),
    }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: MopData = {
        ...form,
        engineer,
        purposes: toLines(form.purposes),
        changes: toLines(form.changes),
        prerequisites: toLines(form.prerequisites),
        validations: form.validations.filter((v) => v.text.trim()),
      };
      const res = await fetch("/api/mop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error ?? "MOP үүсгэхэд алдаа гарлаа");
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = mopFileName(changeId);
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <Section title="1. Өөрчлөлтийн мэдээлэл">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <span className="text-xs font-medium text-muted-foreground">Change ID (автомат)</span>
            <output className="flex h-9 items-center rounded-lg border bg-muted/50 px-3 font-mono text-sm">
              {changeId}
            </output>
          </div>
          <Field label="Тухайн өдрийн дугаар">
            <input
              type="number"
              min={1}
              max={999}
              required
              value={form.sequence || ""}
              onChange={(e) => set("sequence", Number(e.target.value))}
              className={cn(FIELD, "h-9")}
            />
          </Field>
          <Field label="Downtime">
            <select
              value={form.downtime}
              onChange={(e) => set("downtime", e.target.value as MopData["downtime"])}
              className={cn(FIELD, "h-9")}
            >
              {MOP_DOWNTIMES.map((d) => <option key={d}>{d}</option>)}
            </select>
          </Field>

          <Field label="Ticket" className="sm:col-span-2">
            <input
              required
              value={form.ticket}
              onChange={(e) => set("ticket", e.target.value)}
              placeholder="DC-764"
              className={cn(FIELD, "h-9")}
            />
          </Field>
          <div className="space-y-1.5 sm:col-span-2">
            <span className="text-xs font-medium text-muted-foreground">
              Нээлттэй ticket-ээс нэмэх (гарчиг нь зорилгод орно)
            </span>
            <Select value="" onValueChange={addTicket} disabled={availableTickets.length === 0}>
              <SelectTrigger className="w-full data-[size=default]:h-9" aria-label="Ticket нэмэх">
                <SelectValue
                  placeholder={availableTickets.length ? "Ticket сонгох…" : "Сонгох ticket алга"}
                />
              </SelectTrigger>
              <SelectContent>
                {availableTickets.map((t) => (
                  <SelectItem key={t.key} value={t.key}>
                    <span className="font-mono text-xs text-muted-foreground">{t.key}</span>
                    <span className="max-w-96 truncate">{t.fields.summary}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <Field label="Төсөл">
            <input required value={form.project} onChange={(e) => set("project", e.target.value)} className={cn(FIELD, "h-9")} />
          </Field>
          <Field label="Application">
            <select
              value={form.application}
              onChange={(e) => set("application", e.target.value as MopApplication)}
              className={cn(FIELD, "h-9")}
            >
              {MOP_APPLICATIONS.map((a) => <option key={a}>{a}</option>)}
            </select>
          </Field>
          <Field label="Environment">
            <input required value={form.environment} onChange={(e) => set("environment", e.target.value)} className={cn(FIELD, "h-9")} />
          </Field>
          <Field label="Engineer">
            <select required value={engineer} onChange={(e) => set("engineer", e.target.value)} className={cn(FIELD, "h-9")}>
              <option value="" disabled>Сонгох…</option>
              {MOP_ENGINEERS.map((e) => <option key={e.login}>{e.name}</option>)}
            </select>
          </Field>

          <Field label="Товлосон огноо">
            <input type="date" required value={form.date} onChange={(e) => set("date", e.target.value)} className={cn(FIELD, "h-9")} />
          </Field>
          <Field label="Цаг">
            <input
              required
              value={form.time}
              onChange={(e) => set("time", e.target.value)}
              pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00"
              title="HH:MM, ж: 24:00"
              placeholder="24:00"
              className={cn(FIELD, "h-9")}
            />
          </Field>
        </div>
      </Section>

      <Section title="2. Өөрчлөлтийн зорилго, агуулга">
        <Field label="Зорилго" hint="Мөр бүр тусдаа догол мөр болно">
          <textarea
            required
            rows={5}
            value={form.purposes}
            onChange={(e) => set("purposes", e.target.value)}
            placeholder="Receipt рүү илгээх үнийн дүнгийн ард таслал байсанг засах."
            className={cn(FIELD, "py-2")}
          />
        </Field>
        <Field label="Өөрчлөлтийн агуулга" hint="Мөр бүр жагсаалтын нэг зүйл болно">
          <textarea required rows={3} value={form.changes} onChange={(e) => set("changes", e.target.value)} placeholder={examples.changes.join("\n")} className={cn(FIELD, "py-2")} />
        </Field>
      </Section>

      <Section title="3. Prerequisites">
        <Field label="Шаардлагатай хандалтын эрх" hint="Мөр бүр жагсаалтын нэг зүйл болно">
          <textarea required rows={2} value={form.prerequisites} onChange={(e) => set("prerequisites", e.target.value)} placeholder={examples.prerequisites.join("\n")} className={cn(FIELD, "py-2")} />
        </Field>
      </Section>

      <Section title="4. Deploy хийх алхам">
        <p className="text-sm text-muted-foreground">
          Шинэчлэлт үүсгэх, файл бүртгэх, салбар бүртгэх 3 алхам зурагтайгаа загвараас автоматаар орно.
        </p>
      </Section>

      <Section title="7. Баталгаажуулах жагсаалт">
        <ul className="space-y-2">
          {form.validations.map((v, i) => (
            <li key={i} className="flex items-center gap-2">
              <input
                value={v.text}
                onChange={(e) => setValidation(i, { text: e.target.value })}
                placeholder={examples.validations[i]}
                aria-label={`Шалгуур ${i + 1}`}
                className={cn(FIELD, "h-9 min-w-0 flex-1")}
              />
              <select
                value={v.result}
                onChange={(e) => setValidation(i, { result: e.target.value as MopValidation["result"] })}
                aria-label={`Шалгуур ${i + 1} үр дүн`}
                className={cn(FIELD, "h-9 w-24 shrink-0")}
              >
                {MOP_RESULTS.map((r) => <option key={r}>{r}</option>)}
              </select>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Шалгуур ${i + 1} устгах`}
                onClick={() => set("validations", form.validations.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => set("validations", [...form.validations, { text: "", result: "yes/no" }])}
        >
          <Plus /> Мөр нэмэх
        </Button>
      </Section>

      <Section title="8. Rollback Procedure">
        <textarea
          required
          rows={2}
          value={form.rollback}
          onChange={(e) => set("rollback", e.target.value)}
          placeholder={examples.rollback}
          aria-label="Rollback Procedure"
          className={cn(FIELD, "py-2")}
        />
      </Section>

      {error && (
        <Alert variant="destructive">
          <XCircle />
          <AlertTitle>Алдаа</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex items-center gap-3">
        <Button type="submit" size="lg" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <FileDown />}
          {busy ? "Үүсгэж байна…" : "MOP файл татах (.docx)"}
        </Button>
        <Button
          type="button"
          size="lg"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            setForm(emptyForm());
            setError(null);
          }}
        >
          <RotateCcw /> Цэвэрлэх
        </Button>
      </div>
    </form>
  );
}
