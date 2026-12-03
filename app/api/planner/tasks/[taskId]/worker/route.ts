import { NextResponse } from "next/server";
import { setTaskWorkers } from "@/lib/planner-board";
import { assertApiSession } from "@/lib/session";

type Context = { params: Promise<{ taskId: string }> };

export async function PATCH(req: Request, context: Context) {
  const denied = await assertApiSession();
  if (denied) return denied;

  try {
    const { taskId } = await context.params;
    const body = (await req.json()) as { workers?: unknown };
    if (!Array.isArray(body.workers) || body.workers.some((name) => typeof name !== "string")) {
      return NextResponse.json({ error: "workers массив байх ёстой" }, { status: 400 });
    }
    const workers = body.workers as string[];
    await setTaskWorkers(taskId, workers);
    return NextResponse.json({ workers });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const status = message.includes("буруу") ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
