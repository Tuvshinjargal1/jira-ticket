import { NextRequest, NextResponse } from "next/server";
import { getMsToken, graphGet, graphPatch } from "@/lib/graph";
import { WORKERS, workerIds, workersOf } from "@/lib/planner-board";
import { assertApiSession } from "@/lib/session";

const GP_GROUP_NAME = process.env.MS_GROUP_NAME ?? "GP Team";
const GP_PLAN_NAME = process.env.MS_PLAN_NAME ?? "GP Team";
const ENV_PLAN_ID = process.env.MS_PLAN_ID ?? "";

async function resolvePlanId(token: string): Promise<string> {
  if (ENV_PLAN_ID) return ENV_PLAN_ID;

  const groups = (await graphGet(
    token,
    `/groups?$filter=displayName eq '${GP_GROUP_NAME}'&$select=id`
  )) as { value: { id: string }[] };

  if (!groups.value?.length) {
    throw new Error(`"${GP_GROUP_NAME}" group олдсонгүй`);
  }
  const groupId = groups.value[0].id;

  const plans = (await graphGet(token, `/groups/${groupId}/planner/plans`)) as {
    value: { id: string; title: string }[];
  };
  const plan = plans.value?.find((p) => p.title === GP_PLAN_NAME);
  if (!plan) throw new Error(`"${GP_PLAN_NAME}" plan олдсонгүй`);
  return plan.id;
}

function plannerDay(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

/** percentComplete → хүний уншихад тохиромжтой статус */
function toStatusLabel(percentComplete: number): string {
  if (percentComplete >= 100) return "Completed";
  if (percentComplete > 0) return "In Progress";
  return "Not Started";
}

/** Planner-д байгаа бүх [JIRA-KEY] task-ийн key болон статусыг буцаана */
export async function GET() {
  const denied = await assertApiSession();
  if (denied) return denied;

  try {
    const token = await getMsToken();
    const planId = await resolvePlanId(token);

    const [data, nameToId] = await Promise.all([
      graphGet(token, `/planner/plans/${planId}/tasks?$select=id,title,percentComplete,dueDateTime,assignments`) as Promise<{
        value: {
          id: string;
          title: string;
          percentComplete: number;
          dueDateTime?: string | null;
          assignments?: Record<string, unknown>;
        }[];
      }>,
      workerIds(token),
    ]);

    const keyPattern = /^\[([A-Z]+-\d+)\]/;
    const tasks = (data.value ?? [])
      .map((t) => {
        const match = keyPattern.exec(t.title);
        if (!match) return null;
        return {
          key: match[1],
          status: toStatusLabel(t.percentComplete ?? 0),
          taskId: t.id,
          dueDate: plannerDay(t.dueDateTime),
          workers: workersOf(t.assignments, nameToId),
        };
      })
      .filter(
        (t): t is { key: string; status: string; taskId: string; dueDate: string | null; workers: string[] } =>
          t !== null
      );

    return NextResponse.json({ tasks, workers: WORKERS });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** status нэрийг percentComplete руу хөрвүүлнэ */
function toPercentComplete(status: string): number {
  if (status === "Completed") return 100;
  if (status === "In Progress") return 50;
  return 0;
}

/** Planner task-ийн статусыг шинэчилнэ */
export async function PATCH(req: NextRequest) {
  const denied = await assertApiSession();
  if (denied) return denied;

  try {
    const { taskId, status } = (await req.json()) as { taskId: string; status: string };
    if (!taskId || !status) {
      return NextResponse.json({ error: "taskId болон status шаардлагатай" }, { status: 400 });
    }

    const token = await getMsToken();

    // eTag авах
    const taskData = (await graphGet(token, `/planner/tasks/${taskId}`)) as Record<string, unknown>;
    const etag = taskData["@odata.etag"] as string;

    await graphPatch(
      token,
      `/planner/tasks/${taskId}`,
      { percentComplete: toPercentComplete(status) },
      etag
    );

    return NextResponse.json({ ok: true });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
