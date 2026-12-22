import { workKey } from "./programYears";

const PROFEA_CODE = /^(?:\d{5}[\s./:_-]*(?:GR|EE)|(?:GR|EE)[\s./:_-]*\d{5})$/i;
const CODE_PREFIX = /^\s*((?:\d{5}[\s./:_-]*(?:GR|EE)|(?:GR|EE)[\s./:_-]*\d{5}))\b\s*(?:[–—:;,-]\s*)?/i;

export function normalizeProjectCode(value: string): string {
  const clean = value.trim().replace(/\s+/g, " ").toUpperCase();
  return PROFEA_CODE.test(clean) ? workKey(clean).replace(/(\d{5})(GR|EE)$/, "$1 $2") : clean;
}

export function projectIdentity(row: { nombre?: string; codigo?: string; tituloProyecto?: string } | undefined, fallback = "") {
  const name = (row?.nombre || fallback).trim();
  const code = normalizeProjectCode(row?.codigo || name.match(CODE_PREFIX)?.[1] || "");
  const prefix = name.match(CODE_PREFIX);
  const legacyTitle = prefix ? name.slice(prefix[0].length).trim() : code && normalizeProjectCode(name) === code ? "" : name;
  return { code, title: row?.tituloProyecto != null ? row.tituloProyecto.trim() : legacyTitle };
}

export function extractProjectIdentity(rawText: string, structured: Record<string, unknown> = {}) {
  const pick = (...keys: string[]) => keys.map(k => structured[k]).find(v => (typeof v === "string" && v.trim()) || typeof v === "number");
  const codeLabel = /(?:c[oó]digo\s*(?:de\s*(?:la\s*)?)?obra|c[oó]digo\s*PROFEA)\s*[:=\-]?\s*(\d{5}[\s./:_-]*(?:GR|EE)|(?:GR|EE)[\s./:_-]*\d{5}|[\w/.-]+)/i;
  const titleLabel = /(?:t[ií]tulo\s*(?:del?\s*)?proyecto|denominaci[oó]n(?:\s*de\s*(?:la\s*)?obra)?|nombre\s*de\s*la\s*obra|proyecto)\s*[:=\-]\s*([^\r\n]+)/i;
  const rawTitle = String(pick("tituloProyecto", "titulo_proyecto", "titulo", "nombre", "denominacion", "obra") || rawText.match(titleLabel)?.[1] || "").trim();
  const legacy = projectIdentity({ nombre: rawTitle });
  const code = normalizeProjectCode(String(pick("codigoObra", "codigo_obra", "codigo", "code") || rawText.match(codeLabel)?.[1] || legacy.code || ""));
  const title = legacy.code && legacy.code === code ? legacy.title : rawTitle;
  return { code, title };
}
