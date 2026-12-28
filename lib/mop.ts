/** MOP (Method of Procedure) формын төрөл, анхны утга — client/server хоёуланд ашиглана */

export const MOP_RESULTS = ["yes/no", "yes", "no"] as const;
export const MOP_APPLICATIONS = ["GP-POS", "GP-HQ", "GP-SMS"] as const;
export const MOP_DOWNTIMES = ["No", "Yes"] as const;

export type MopResult = (typeof MOP_RESULTS)[number];
export type MopApplication = (typeof MOP_APPLICATIONS)[number];
export type MopDowntime = (typeof MOP_DOWNTIMES)[number];

export interface MopValidation {
  text: string;
  result: MopResult;
}

export interface MopData {
  /** Тухайн өдрийн хэд дэх өөрчлөлт болох (Change ID-ийн сүүлийн 3 орон) */
  sequence: number;
  ticket: string;
  project: string;
  application: MopApplication;
  environment: string;
  engineer: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM — 24:00 зөвшөөрнө */
  time: string;
  downtime: MopDowntime;
  purposes: string[];
  changes: string[];
  prerequisites: string[];
  validations: MopValidation[];
  rollback: string;
}

export const MOP_DEFAULTS = {
  sequence: 1,
  ticket: "",
  project: "GP",
  application: "GP-POS",
  environment: "DC-PROD",
  time: "24:00",
  downtime: "No",
  purposes: [],
  changes: [],
  prerequisites: [],
  validations: [],
  rollback: "",
} satisfies Omit<MopData, "engineer" | "date">;

/** Хоосон талбарт бүдгээр харуулах жишээ — файлд орохгүй */
export function mopExamples(application: MopApplication) {
  return {
    changes: [`${application.replace("-", " ")} file-уудыг шинэчилж оруулна.`, "Receipt file шинэчлэх"],
    prerequisites: ["Anydesk id"],
    validations: [
      "C:\\cvspos\\bin зам дээр file амжилттай хуулагдсан (Date шинэчлэгддэг)",
      `${application} систем ажиллах`,
      "Алдаа гарсан хэсэг засагдсан",
      "C:\\receiptagent зам дээр receipt file амжилттай хуулагдсан эсэх",
    ],
    rollback: "Backup folder доторх файлуудыг C:\\cvspos\\bin дээр хуулах.",
  };
}

/** login — имэйлийн @-ээс өмнөх хэсэг; нэвтэрсэн хүнийг автоматаар сонгоход хэрэглэнэ. name — файлд бичигдэх нэр. */
export const MOP_ENGINEERS = [
  { login: "tuvshinjargal", name: "Э.Түвшинжаргал" },
  { login: "nandintsetseg", name: "Нандинцэцэг" },
  { login: "khuslen", name: "Хүслэн" },
  { login: "khulan", name: "Хулан" },
] as const;

/** ZT-GP-POS-20260811-002 */
export function buildChangeId(d: Pick<MopData, "application" | "date" | "sequence">): string {
  return `ZT-${d.application}-${d.date.replaceAll("-", "")}-${String(d.sequence).padStart(3, "0")}`;
}

export function mopFileName(changeId: string): string {
  return `MOP_${changeId.replace(/[^\w.-]+/g, "_")}.docx`;
}

const TIME_RE = /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/;
const MAX_TEXT = 2000;
const MAX_ITEMS = 50;

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Request body-г шалгаж цэвэрлэнэ. Буруу бол хэрэглэгчид харуулах алдаа шиднэ. */
export function parseMopData(input: unknown): MopData {
  if (!input || typeof input !== "object") throw new Error("Буруу өгөгдөл");
  const raw = input as Record<string, unknown>;

  const text = (value: unknown, label: string): string => {
    const result = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
    if (!result) throw new Error(`«${label}» хоосон байна`);
    if (result.length > MAX_TEXT) throw new Error(`«${label}» хэт урт байна`);
    return result;
  };
  const items = (value: unknown, label: string): unknown[] => {
    if (!Array.isArray(value) || value.length === 0) throw new Error(`«${label}» хоосон байна`);
    if (value.length > MAX_ITEMS) throw new Error(`«${label}» ${MAX_ITEMS}-аас олон мөртэй байна`);
    return value;
  };
  const list = (value: unknown, label: string) => items(value, label).map((v) => text(v, label));

  const date = text(raw.date, "Товлосон огноо");
  if (!isValidDate(date)) throw new Error("Товлосон огноо буруу байна");
  const time = text(raw.time, "Цаг");
  if (!TIME_RE.test(time)) throw new Error("Цаг HH:MM хэлбэртэй байх ёстой (ж: 24:00)");
  const sequence = Number(raw.sequence);
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > 999) {
    throw new Error("Дугаар 1–999 хооронд байх ёстой");
  }
  const application = MOP_APPLICATIONS.find((a) => a === raw.application);
  if (!application) throw new Error("Application буруу байна");
  const downtime = MOP_DOWNTIMES.find((d) => d === raw.downtime);
  if (!downtime) throw new Error("Downtime буруу байна");

  return {
    sequence,
    ticket: text(raw.ticket, "Ticket"),
    project: text(raw.project, "Төсөл"),
    application,
    environment: text(raw.environment, "Environment"),
    engineer: text(raw.engineer, "Engineer"),
    date,
    time,
    downtime,
    purposes: list(raw.purposes, "Өөрчлөлтийн зорилго"),
    changes: list(raw.changes, "Өөрчлөлтийн агуулга"),
    prerequisites: list(raw.prerequisites, "Prerequisites"),
    validations: items(raw.validations, "Баталгаажуулах жагсаалт").map((v) => {
      const row = (v ?? {}) as Record<string, unknown>;
      const result = MOP_RESULTS.find((r) => r === row.result);
      if (!result) throw new Error("Баталгаажуулалтын үр дүн буруу байна");
      return { text: text(row.text, "Баталгаажуулах жагсаалт"), result };
    }),
    rollback: text(raw.rollback, "Rollback Procedure"),
  };
}
