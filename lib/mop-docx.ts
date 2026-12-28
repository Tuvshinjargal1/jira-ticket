import { readFile } from "node:fs/promises";
import path from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { buildChangeId, type MopData } from "@/lib/mop";

/** {{token}} тэмдэглэгээтэй Word загвар. Хэлбэржүүлэлт, deploy алхмын зургууд загвар дотроо байна. */
const TEMPLATE = path.join(process.cwd(), "templates", "mop-pos.docx");

function escapeXml(value: string): string {
  return value
    // XML 1.0-д зөвшөөрөгдөөгүй control тэмдэгтүүд Word файлыг эвддэг
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    // Хэрэглэгчийн бичсэн {{...}}-г token гэж андуурахаас сэргийлнэ
    .replace(/\{/g, "&#123;");
}

function fill(xml: string, values: Record<string, string>): string {
  return xml.replace(/\{\{(\w+)\}\}/g, (token, name: string) =>
    name in values ? escapeXml(values[name]) : token
  );
}

/** token агуулсан элементийг (w:p эсвэл w:tr) мөр бүрт хувилна */
function repeat(xml: string, tag: "w:p" | "w:tr", token: string, rows: Record<string, string>[]): string {
  const at = xml.indexOf(`{{${token}}}`);
  const start = Math.max(xml.lastIndexOf(`<${tag}>`, at), xml.lastIndexOf(`<${tag} `, at));
  const close = `</${tag}>`;
  const end = xml.indexOf(close, at) + close.length;
  if (at < 0 || start < 0 || end < close.length) {
    throw new Error(`MOP загварт {{${token}}} олдсонгүй`);
  }
  const block = xml.slice(start, end);
  return xml.slice(0, start) + rows.map((row) => fill(block, row)).join("") + xml.slice(end);
}

export async function buildMopDocx(data: MopData): Promise<Uint8Array<ArrayBuffer>> {
  const files = unzipSync(new Uint8Array(await readFile(TEMPLATE)));

  const values = {
    changeId: buildChangeId(data),
    ticket: data.ticket,
    project: data.project,
    application: data.application,
    environment: data.environment,
    engineer: data.engineer,
    schedule: `${data.date} ${data.time}`,
    downtime: data.downtime,
    rollback: data.rollback,
    now: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  };

  let xml = strFromU8(files["word/document.xml"]);
  xml = repeat(xml, "w:p", "purpose", data.purposes.map((purpose) => ({ purpose })));
  xml = repeat(xml, "w:p", "change", data.changes.map((change) => ({ change })));
  xml = repeat(xml, "w:p", "prerequisite", data.prerequisites.map((prerequisite) => ({ prerequisite })));
  xml = repeat(
    xml,
    "w:tr",
    "validation",
    data.validations.map((v) => ({ validation: v.text, result: v.result }))
  );
  files["word/document.xml"] = strToU8(fill(xml, values));
  files["docProps/core.xml"] = strToU8(fill(strFromU8(files["docProps/core.xml"]), values));

  return new Uint8Array(zipSync(files));
}
