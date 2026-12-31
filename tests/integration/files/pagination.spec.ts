import { afterAll, expect, test } from "vitest";
import { FilePageSchema } from "@polka/contracts";
import { pool } from "@polka/db";
import { dropScratchProject, FIXTURES, request, scratchProject, token } from "../../helpers.js";

afterAll(() => pool.end());

test("project and page attachment cursors retain microseconds and reject the other scope", async () => {
  const { projectId, pageId } = await scratchProject([[FIXTURES.alice, "manager"]]);
  try {
    const jwt = await token();
    const urls = [`/api/v1/uploads?projectId=${projectId}`, `/api/v1/uploads?pageId=${pageId}`];
    for (const [i, url] of urls.entries()) {
      // Ties straddle both page boundaries. All rows fit in the same JS millisecond.
      const { rows } = await pool.query<{ id: string }>(
        `WITH inserted AS (
           INSERT INTO uploads(id,project_id,page_id,actor_id,object_key,filename,content_type,size,state,created_at)
           SELECT gen_random_uuid(),$1,$2,$3,gen_random_uuid()::text,'sample.txt','text/plain',10,'preparing',
             date_trunc('milliseconds',now()) + ((n+2)/4+1)*interval '1 microsecond'
           FROM generate_series(0,100) n RETURNING id,created_at
         ) SELECT id FROM inserted ORDER BY created_at DESC,id DESC`,
        [i === 0 ? projectId : null, i === 1 ? pageId : null, FIXTURES.alice],
      );
      let suffix = "";
      const seen: string[] = [];
      for (const size of [50, 50, 1]) {
        const response = await request(url + suffix, jwt);
        expect(response.status).toBe(200);
        const page = FilePageSchema.parse(await response.json());
        expect(page.files).toHaveLength(size);
        seen.push(...page.files.map((file) => file.id));
        if (size === 1) expect(page.nextCursor).toBeNull();
        else {
          expect(page.nextCursor).toBe(seen.at(-1));
          suffix = `&cursor=${page.nextCursor}`;
        }
      }
      expect(seen).toEqual(rows.map((row) => row.id));
      expect((await request(urls[1 - i]! + suffix, jwt)).status).toBe(400);
    }
  } finally {
    await dropScratchProject(projectId);
  }
});
