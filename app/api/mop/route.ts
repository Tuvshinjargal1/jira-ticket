import { NextResponse } from "next/server";
import { buildChangeId, mopFileName, parseMopData, type MopData } from "@/lib/mop";
import { buildMopDocx } from "@/lib/mop-docx";
import { assertApiSession } from "@/lib/session";

export async function POST(request: Request) {
  const denied = await assertApiSession();
  if (denied) return denied;

  let data: MopData;
  try {
    data = parseMopData(await request.json());
  } catch (error: unknown) {
    const message =
      error instanceof SyntaxError || !(error instanceof Error) ? "Буруу өгөгдөл" : error.message;
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    const file = await buildMopDocx(data);
    return new NextResponse(file, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${mopFileName(buildChangeId(data))}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
