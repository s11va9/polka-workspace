import { test, expect } from "vitest";
import * as Y from "yjs";
import {
  safeLink,
  youtubeVideoId,
  documentJSON,
  validateDocumentJSON,
  documentSchema,
  legacyProbe,
} from "@polka/document-model";
const doc = (node: object) => ({ type: "doc", content: [node] });
test("safe links and embeds never admit script, data, credentials, backslash or lookalike hosts", () => {
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,x",
    "https://user:secret@x.test",
    "//x.test",
    "/\\evil.test",
    "https://x.test\nfoo",
  ])
    expect(safeLink(value)).toBeNull();
  expect(safeLink("/?page=123")).toBe("/?page=123");
  expect(safeLink("https://example.org/docs")).toBe("https://example.org/docs");
  expect(youtubeVideoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  for (const value of [
    "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ",
    "http://youtu.be/dQw4w9WgXcQ",
    "https://youtu.be/../../x",
    "https://www.youtube.com/embed/arbitrary",
  ])
    expect(youtubeVideoId(value)).toBeNull();
});
test("shared editor schema accepts typed blocks and rejects unsafe or unknown content", () => {
  const paragraph = { type: "paragraph", content: [{ type: "text", text: "Заметка" }] };
  const valid = {
    type: "doc",
    content: [
      paragraph,
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Заголовок" }] },
      { type: "callout", attrs: { kind: "note" }, content: [paragraph] },
      { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [paragraph] }] },
      {
        type: "details",
        attrs: { open: true },
        content: [
          { type: "detailsSummary", content: [{ type: "text", text: "Раздел" }] },
          { type: "detailsContent", content: [paragraph] },
        ],
      },
      { type: "fileBlock", attrs: { fileId: "50000000-0000-4000-8000-000000000001", kind: "image" } },
      { type: "allowedEmbed", attrs: { videoId: "dQw4w9WgXcQ" } },
    ],
  };
  expect(validateDocumentJSON(valid).content).toHaveLength(7);
  for (const node of [
    { type: "script" },
    { type: "paragraph", attrs: { onclick: "x" } },
    { type: "paragraph", attrs: { constructor: "x" } },
    { type: "paragraph", hidden: "x" },
    { type: "callout", attrs: { kind: "unknown" }, content: [paragraph] },
    { type: "allowedEmbed", attrs: { videoId: "../evil" } },
    { type: "fileBlock", attrs: { fileId: "https://evil.test", kind: "image" } },
    {
      type: "paragraph",
      content: [
        { type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] },
      ],
    },
  ])
    expect(() => validateDocumentJSON(doc(node))).toThrow();
  expect(() =>
    validateDocumentJSON({ type: "doc", content: Array.from({ length: 10001 }, () => paragraph) }),
  ).toThrow(/limit/);
  expect(documentSchema.nodes.fileBlock).toBeDefined();
});
test("server validates Yjs fragment and rejects hidden shared data", () => {
  const y = new Y.Doc();
  expect(documentJSON(y).type).toBe("doc");
  const p = new Y.XmlElement("paragraph"),
    text = new Y.XmlText();
  text.insert(0, "Безопасно");
  p.insert(0, [text]);
  y.getXmlFragment("default").insert(0, [p]);
  expect(JSON.stringify(documentJSON(y))).toContain("Безопасно");
  y.getMap("hidden").set("payload", "secret");
  expect(() => documentJSON(y)).toThrow(/shared/);
  y.destroy();
});

test("unresolved Yjs dependencies cannot become an acknowledged empty document", () => {
  const source = new Y.Doc(),
    p = new Y.XmlElement("paragraph"),
    value = new Y.XmlText();
  p.insert(0, [value]);
  source.getXmlFragment("default").insert(0, [p]);
  const known = Y.encodeStateVector(source);
  value.insert(0, "depends");
  const candidate = new Y.Doc();
  Y.applyUpdate(candidate, Y.encodeStateAsUpdate(source, known));
  expect(() => documentJSON(candidate)).toThrow(/dependencies/);
  source.destroy();
  candidate.destroy();
});
test("stored legacy probe is preserved immutably and new auxiliary roots are refused", () => {
  const y = new Y.Doc();
  y.getText("probe").insert(0, "legacy");
  const baseline = legacyProbe(y);
  expect(documentJSON(y, baseline).type).toBe("doc");
  y.getText("probe").insert(0, "changed");
  expect(() => documentJSON(y, baseline)).toThrow(/shared/);
  y.destroy();
});

test("schema 2 upgrades preserve text identity, immutable schema 1 revisions and fresh clone block IDs", async () => {
  const {
    upgradeDocumentContent,
    ensureBlockIdentities,
    captureDocumentAnchor,
    documentAnchorContext,
    resolveDocumentAnchor,
  } = await import("@polka/document-model");
  const original = doc({ type: "paragraph", content: [{ type: "text", text: "prefix решение suffix" }] });
  const encoded = JSON.stringify(original);
  const upgraded = upgradeDocumentContent(original);
  expect(JSON.stringify(original)).toBe(encoded);
  expect(validateDocumentJSON(original, "1").content![0]!.attrs?.blockId).toBeUndefined();
  expect(() => validateDocumentJSON(upgraded, "1")).toThrow(/attribute/);
  expect(upgradeDocumentContent(upgraded).content![0]!.attrs!.blockId).toBe(
    upgraded.content![0]!.attrs!.blockId,
  );
  expect(upgradeDocumentContent(upgraded, true).content![0]!.attrs!.blockId).not.toBe(
    upgraded.content![0]!.attrs!.blockId,
  );
  const y = new Y.Doc(),
    p = new Y.XmlElement("paragraph"),
    text = new Y.XmlText();
  text.insert(0, "prefix решение suffix");
  p.insert(0, [text]);
  y.getXmlFragment("default").insert(0, [p]);
  expect(ensureBlockIdentities(y)).not.toBeNull();
  expect(y.getXmlFragment("default").get(0)).toBe(p);
  expect(p.get(0)).toBe(text);
  expect(ensureBlockIdentities(y)).toBeNull();
  const priorId = String(p.getAttribute("blockId"));
  p.setAttribute("blockId", priorId.toUpperCase());
  const anchor = captureDocumentAnchor(documentAnchorContext(y), 8, 15);
  expect(anchor.blockId).toBe(priorId.toLowerCase());
  expect(resolveDocumentAnchor(documentAnchorContext(y), anchor)).toMatchObject({
    state: "anchored",
    text: "решение",
  });
  y.destroy();
});
test("schema 2 rejects malformed and duplicate block identities, including case variants", async () => {
  const { upgradeDocumentContent } = await import("@polka/document-model");
  const content = upgradeDocumentContent(doc({ type: "paragraph", content: [{ type: "text", text: "a" }] }));
  const p = content.content![0]!;
  expect(() =>
    validateDocumentJSON({
      type: "doc",
      content: [p, { ...p, attrs: { ...p.attrs, blockId: String(p.attrs!.blockId).toUpperCase() } }],
    }),
  ).toThrow(/duplicate/);
  expect(() => validateDocumentJSON(doc({ ...p, attrs: { blockId: "javascript:bad" } }))).toThrow(/block_id/);
});
test("durable anchors survive concurrent surrounding inserts, encoded reload and exact-identity block moves", async () => {
  const {
    replaceDocumentContent,
    upgradeDocumentContent,
    documentAnchorContext,
    captureDocumentAnchor,
    reconcileDocumentAnchor,
    resolveDocumentAnchor,
  } = await import("@polka/document-model");
  const source = new Y.Doc();
  replaceDocumentContent(
    source,
    upgradeDocumentContent({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "prefix решение suffix" }] },
        { type: "paragraph", content: [{ type: "text", text: "Второй блок" }] },
      ],
    }),
  );
  let anchor = captureDocumentAnchor(documentAnchorContext(source), 8, 15);
  const left = new Y.Doc(),
    right = new Y.Doc();
  Y.applyUpdate(left, Y.encodeStateAsUpdate(source));
  Y.applyUpdate(right, Y.encodeStateAsUpdate(source));
  const lt = (left.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
  const rt = (right.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
  lt.insert(0, "до ");
  rt.insert(rt.length, " после");
  Y.applyUpdate(left, Y.encodeStateAsUpdate(right));
  Y.applyUpdate(right, Y.encodeStateAsUpdate(left));
  expect(resolveDocumentAnchor(documentAnchorContext(left), anchor)).toMatchObject({
    state: "anchored",
    text: "решение",
  });
  expect(resolveDocumentAnchor(documentAnchorContext(right), anchor)).toEqual(
    resolveDocumentAnchor(documentAnchorContext(left), anchor),
  );
  const before = documentAnchorContext(left),
    content = documentJSON(left);
  replaceDocumentContent(right, { type: "doc", content: [content.content![1]!, content.content![0]!] });
  anchor = reconcileDocumentAnchor(before, documentAnchorContext(right), anchor)!;
  expect(anchor).not.toBeNull();
  expect(resolveDocumentAnchor(documentAnchorContext(right), anchor)).toMatchObject({
    state: "anchored",
    text: "решение",
  });
  const loaded = new Y.Doc();
  Y.applyUpdate(loaded, Y.encodeStateAsUpdate(right));
  expect(resolveDocumentAnchor(documentAnchorContext(loaded), anchor)).toEqual(
    resolveDocumentAnchor(documentAnchorContext(right), anchor),
  );
  for (const d of [source, left, right, loaded]) d.destroy();
});
test("deleted ranges and unrelated replicas cannot attach to matching text or a cloned block", async () => {
  const {
    replaceDocumentContent,
    upgradeDocumentContent,
    documentAnchorContext,
    captureDocumentAnchor,
    captureRelativeDocumentAnchor,
    reconcileDocumentAnchor,
    resolveDocumentAnchor,
  } = await import("@polka/document-model");
  const source = new Y.Doc();
  replaceDocumentContent(
    source,
    upgradeDocumentContent({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "prefix решение suffix" }] },
        { type: "paragraph", content: [{ type: "text", text: "prefix решение suffix" }] },
      ],
    }),
  );
  const anchor = captureDocumentAnchor(documentAnchorContext(source), 8, 15),
    before = documentAnchorContext(source),
    independent = new Y.Doc();
  replaceDocumentContent(independent, upgradeDocumentContent(documentJSON(source), true));
  expect(() =>
    captureRelativeDocumentAnchor(documentAnchorContext(independent), anchor.start, anchor.end),
  ).toThrow(/anchor/);
  expect(resolveDocumentAnchor(documentAnchorContext(independent), anchor).state).toBe("orphaned");
  const deleted = new Y.Doc();
  Y.applyUpdate(deleted, Y.encodeStateAsUpdate(source));
  ((deleted.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText).delete(7, 7);
  expect(reconcileDocumentAnchor(before, documentAnchorContext(deleted), anchor)).toBeNull();
  expect(resolveDocumentAnchor(documentAnchorContext(deleted), anchor).state).toBe("orphaned");
  expect(() => captureRelativeDocumentAnchor(before, new Uint8Array(257), anchor.end)).toThrow(/anchor/);
  expect(() => captureDocumentAnchor(before, 0, 1)).toThrow(/anchor/);
  for (const d of [source, deleted, independent]) d.destroy();
});
