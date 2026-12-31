import { Node, getSchema, type JSONContent, type Extensions } from "@tiptap/core";
import UniqueID from "@tiptap/extension-unique-id";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { TaskList, TaskItem } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Details, DetailsSummary, DetailsContent } from "@tiptap/extension-details";
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
export const EDITOR_SCHEMA_VERSION = "2";
export type DocumentSchemaVersion = "1" | "2";
export function supportedDocumentSchema(value: string): value is DocumentSchemaVersion {
  return value === "1" || value === "2";
}
export const BLOCK_ID_TYPES = [
  "paragraph",
  "heading",
  "codeBlock",
  "blockquote",
  "bulletList",
  "orderedList",
  "listItem",
  "taskList",
  "taskItem",
  "table",
  "tableRow",
  "tableCell",
  "tableHeader",
  "details",
  "detailsSummary",
  "detailsContent",
  "callout",
  "fileBlock",
  "allowedEmbed",
  "horizontalRule",
];
export const BlockIdentity = UniqueID.extend({
  addGlobalAttributes() {
    return [
      {
        types: BLOCK_ID_TYPES,
        attributes: {
          blockId: {
            default: null,
            parseHTML: (element) => element.getAttribute("data-block-id"),
            renderHTML: (attributes) => (attributes.blockId ? { "data-block-id": attributes.blockId } : {}),
          },
        },
      },
    ];
  },
}).configure({
  attributeName: "blockId",
  types: BLOCK_ID_TYPES,
  updateDocument: false,
  generateID: () => crypto.randomUUID(),
});
export const DOCUMENT_MAX_BYTES = 2 * 1024 * 1024;
export function safeLink(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > 2048 || /[\s\p{Cc}\\]/u.test(value)) return null;
  if (/^\/(?!\/)/u.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.username || url.password || !["https:", "http:", "mailto:"].includes(url.protocol)) return null;
    return url.href;
  } catch {
    return null;
  }
}
export function youtubeVideoId(value: string): string | null {
  try {
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
    const id =
      u.hostname === "youtu.be"
        ? u.pathname.slice(1)
        : ["www.youtube.com", "youtube.com"].includes(u.hostname) && u.pathname === "/watch"
          ? u.searchParams.get("v")
          : null;
    return id && /^[a-zA-Z0-9_-]{11}$/u.test(id) ? id : null;
  } catch {
    return null;
  }
}
export const SafeLink = Link.extend({
  renderHTML({ HTMLAttributes }) {
    const href = safeLink(HTMLAttributes.href);
    return href ? ["a", { href, target: "_blank", rel: "noopener noreferrer nofollow" }, 0] : ["span", {}, 0];
  },
}).configure({ autolink: false, openOnClick: false, isAllowedUri: (url) => !!safeLink(url) });
export const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return { kind: { default: "note", parseHTML: (el) => el.getAttribute("data-callout") } };
  },
  parseHTML() {
    return [{ tag: "aside[data-callout]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "aside",
      {
        ...HTMLAttributes,
        "data-callout": ["note", "info", "warning"].includes(node.attrs.kind) ? node.attrs.kind : "note",
      },
      0,
    ];
  },
});
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
export const FileBlock = Node.create({
  name: "fileBlock",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      fileId: { default: null, parseHTML: (el) => el.getAttribute("data-file-id") },
      kind: { default: "file", parseHTML: (el) => el.getAttribute("data-file-kind") },
    };
  },
  parseHTML() {
    return [{ tag: "figure[data-file-id]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "figure",
      {
        ...HTMLAttributes,
        "data-file-id": uuid.test(String(node.attrs.fileId)) ? node.attrs.fileId : "",
        "data-file-kind": node.attrs.kind === "image" ? "image" : "file",
      },
      "Вложение",
    ];
  },
});
export const Embed = Node.create({
  name: "allowedEmbed",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { videoId: { default: null, parseHTML: (el) => el.getAttribute("data-video-id") } };
  },
  parseHTML() {
    return [{ tag: "figure[data-video-id]" }];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "figure",
      {
        ...HTMLAttributes,
        "data-video-id": /^[a-zA-Z0-9_-]{11}$/u.test(String(node.attrs.videoId)) ? node.attrs.videoId : "",
      },
      "Видео YouTube",
    ];
  },
});
export const DetailsBlock = Details.configure({
  persist: true,
  renderToggleButton: ({ element, isOpen }) => {
    element.setAttribute("aria-expanded", String(isOpen));
    element.setAttribute("aria-label", isOpen ? "Свернуть раздел" : "Развернуть раздел");
    element.textContent = isOpen ? "▾" : "▸";
  },
});
export function documentExtensions(version: DocumentSchemaVersion = EDITOR_SCHEMA_VERSION): Extensions {
  return [
    StarterKit.configure({ undoRedo: false, link: false }),
    SafeLink,
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit.configure({ table: { resizable: false } }),
    DetailsBlock,
    DetailsSummary,
    DetailsContent,
    Callout,
    FileBlock,
    Embed,
    ...(version === "2" ? [BlockIdentity] : []),
  ];
}
export const documentSchema = getSchema(documentExtensions());
const legacyDocumentSchema = getSchema(documentExtensions("1"));
export function validateDocumentJSON(
  json: JSONContent,
  version: DocumentSchemaVersion = EDITOR_SCHEMA_VERSION,
) {
  const schema = version === "1" ? legacyDocumentSchema : documentSchema;
  const identities = new Set<string>();
  const stack: Array<[JSONContent, number]> = [[json, 0]];
  let nodes = 0,
    text = 0;
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (++nodes > 10000 || depth > 32) throw new Error("document_limit");
    for (const key of Object.keys(node))
      if (!["type", "attrs", "content", "text", "marks"].includes(key))
        throw new Error("document_unknown_field");
    const spec = node.type && schema.nodes[node.type];
    if (!spec) throw new Error("document_unknown_node");
    text += node.text?.length ?? 0;
    if (text > 1000000) throw new Error("document_limit");
    for (const key of Object.keys(node.attrs ?? {}))
      if (!Object.hasOwn(spec.spec.attrs ?? {}, key)) throw new Error("document_unknown_attribute");
    const attrs = {
      ...Object.fromEntries(
        Object.entries(spec.spec.attrs ?? {}).map(([key, definition]) => [key, definition.default]),
      ),
      ...node.attrs,
    };
    if (attrs.blockId != null) {
      if (typeof attrs.blockId !== "string" || !uuid.test(attrs.blockId))
        throw new Error("document_block_id");
      const identity = attrs.blockId.toLowerCase();
      if (identities.has(identity)) throw new Error("document_duplicate_block_id");
      identities.add(identity);
    }
    if (attrs.dir != null && !["ltr", "rtl", "auto"].includes(attrs.dir))
      throw new Error("document_direction");
    if (
      node.type === "codeBlock" &&
      attrs.language != null &&
      !/^[a-zA-Z0-9_+-]{1,32}$/u.test(attrs.language)
    )
      throw new Error("document_code_language");
    if (
      node.type === "orderedList" &&
      (!Number.isInteger(attrs.start) || attrs.start < 1 || attrs.start > 1000000)
    )
      throw new Error("document_list");
    if (node.type === "heading" && ![1, 2, 3, 4, 5, 6].includes(attrs.level))
      throw new Error("document_heading");
    if (node.type === "callout" && !["note", "info", "warning"].includes(attrs.kind))
      throw new Error("document_callout");
    if (node.type === "fileBlock" && (!uuid.test(attrs.fileId) || !["image", "file"].includes(attrs.kind)))
      throw new Error("document_file");
    if (node.type === "allowedEmbed" && !/^[a-zA-Z0-9_-]{11}$/u.test(attrs.videoId))
      throw new Error("document_embed");
    if (node.type === "details" && typeof attrs.open !== "boolean") throw new Error("document_details");
    if (node.type === "taskItem" && typeof attrs.checked !== "boolean") throw new Error("document_task");
    if (["tableCell", "tableHeader"].includes(node.type ?? "")) {
      for (const key of ["colspan", "rowspan"])
        if (!Number.isInteger(attrs[key]) || attrs[key] < 1 || attrs[key] > 100)
          throw new Error("document_table");
      if (
        attrs.colwidth !== null &&
        attrs.colwidth !== undefined &&
        (!Array.isArray(attrs.colwidth) ||
          attrs.colwidth.length > 100 ||
          attrs.colwidth.some(
            (v: unknown) => typeof v !== "number" || !Number.isFinite(v) || v < 1 || v > 10000,
          ))
      )
        throw new Error("document_table");
    }
    for (const mark of node.marks ?? []) {
      const type = schema.marks[mark.type];
      if (!type) throw new Error("document_unknown_mark");
      for (const key of Object.keys(mark.attrs ?? {}))
        if (!Object.hasOwn(type.spec.attrs ?? {}, key)) throw new Error("document_unknown_attribute");
      if (mark.type === "link") {
        if (!safeLink(mark.attrs?.href)) throw new Error("document_link");
        if (mark.attrs?.class != null || (mark.attrs?.target != null && mark.attrs.target !== "_blank"))
          throw new Error("document_link");
      }
    }
    for (const child of node.content ?? []) stack.push([child, depth + 1]);
  }
  const parsed = schema.nodeFromJSON(json);
  parsed.check();
  parsed.descendants((node) => {
    if (node.type.name === "table") {
      if (node.childCount > 100) throw new Error("document_table_limit");
      node.forEach((row) => {
        let columns = 0;
        row.forEach((cell) => {
          columns += cell.attrs.colspan;
        });
        if (columns > 100) throw new Error("document_table_limit");
      });
    }
  });
  const normalized = parsed.toJSON() as JSONContent;
  documentFiles(normalized);
  return normalized;
}
export function legacyProbe(document: Y.Doc): string | undefined {
  if (!document.share.has("probe")) return undefined;
  const probe = document.getText("probe");
  const serialized = JSON.stringify({ delta: probe.toDelta(), attrs: probe.getAttributes() });
  if (serialized.length > 65536) throw new Error("legacy_probe_limit");
  return serialized;
}
export function documentJSON(document: Y.Doc, storedProbe?: string) {
  for (const key of document.share.keys())
    if (
      key !== "default" &&
      !(key === "probe" && storedProbe !== undefined && legacyProbe(document) === storedProbe)
    )
      throw new Error("document_unknown_shared_type");
  if (document.store.pendingStructs || document.store.pendingDs)
    throw new Error("document_missing_dependencies");
  if (Y.encodeStateAsUpdate(document).byteLength > DOCUMENT_MAX_BYTES) throw new Error("document_limit");
  const json = yXmlFragmentToProsemirrorJSON(document.getXmlFragment("default")) as JSONContent;
  // An empty legacy document has no paragraph yet; preserve it without synthesizing a CRDT update.
  return validateDocumentJSON(
    json.content?.length ? json : { type: "doc", content: [{ type: "paragraph" }] },
  );
}

export function documentFiles(json: JSONContent) {
  const files = new Map<string, "file" | "image">();
  const visit = (node: JSONContent) => {
    if (node.type === "fileBlock")
      files.set(String(node.attrs?.fileId), node.attrs?.kind === "image" ? "image" : "file");
    for (const child of node.content ?? []) visit(child);
  };
  visit(json);
  if (files.size > 100) throw new Error("document_file_limit");
  return files;
}

// Restore changes the current fragment, preserving the shared document and its prior CRDT history.
export function replaceDocumentContent(doc: Y.Doc, json: JSONContent) {
  validateDocumentJSON(json);
  const before = Y.encodeStateVector(doc);
  const probe = legacyProbe(doc);
  prosemirrorJSONToYXmlFragment(documentSchema, json, doc.getXmlFragment("default"));
  documentJSON(doc, probe);
  return Y.encodeStateAsUpdate(doc, before);
}

// Explicit upgrade/clone conversion; immutable schema-1 revisions are never rewritten.
export function upgradeDocumentContent(json: JSONContent, regenerate = false): JSONContent {
  const normalized = validateDocumentJSON(json);
  const visit = (node: JSONContent) => {
    if (node.type && BLOCK_ID_TYPES.includes(node.type)) {
      node.attrs = {
        ...node.attrs,
        blockId: regenerate || !node.attrs?.blockId ? crypto.randomUUID() : node.attrs.blockId,
      };
    }
    for (const child of node.content ?? []) visit(child);
  };
  visit(normalized);
  return validateDocumentJSON(normalized);
}
// Attribute-only migration keeps the original CRDT text/type identities and the legacy probe.
export function ensureBlockIdentities(doc: Y.Doc): Uint8Array | null {
  const probe = legacyProbe(doc);
  documentJSON(doc, probe);
  const before = Y.encodeStateVector(doc);
  let changed = false;
  doc.transact(() => {
    const visit = (parent: Y.XmlFragment | Y.XmlElement) => {
      for (const node of parent.toArray())
        if (node instanceof Y.XmlElement) {
          if (BLOCK_ID_TYPES.includes(node.nodeName) && node.getAttribute("blockId") == null) {
            node.setAttribute("blockId", crypto.randomUUID());
            changed = true;
          }
          visit(node);
        }
    };
    visit(doc.getXmlFragment("default"));
  });
  documentJSON(doc, probe);
  return changed ? Y.encodeStateAsUpdate(doc, before) : null;
}
export * from "./anchors.js";
