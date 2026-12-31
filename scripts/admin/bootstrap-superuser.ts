// One-time install command: the first superuser of ПОЛКА (F-005). Run inside the API container:
//   pnpm exec tsx scripts/admin/bootstrap-superuser.ts --email admin@example.org --name "Имя Фамилия" \
//     [--organization "Компания"]   (only on an installation without an organization)
// The account itself, its password and second factor are created in Keycloak; the role is granted at
// once if the person has already signed in with this verified email, otherwise at the first sign-in.
import { parseArgs } from "node:util";
import { pool } from "@polka/db";
import { DomainError } from "@polka/kernel";
import { z } from "@polka/contracts";
import { bootstrapSuperuser } from "../../apps/api/src/modules/identity/application/bootstrap.use-case.js";
const { values } = parseArgs({
  options: { email: { type: "string" }, name: { type: "string" }, organization: { type: "string" } },
  strict: true,
});
try {
  const result = await bootstrapSuperuser(values);
  console.log(
    result.state === "granted"
      ? "Суперпользователь назначен."
      : "Роль будет выдана при первом входе с этим подтверждённым адресом.",
  );
} catch (error) {
  console.error(
    error instanceof DomainError
      ? error.message
      : error instanceof z.ZodError
        ? "Проверьте --email и --name"
        : "Не удалось выполнить команду",
  );
  process.exitCode = 1;
} finally {
  await pool.end();
}
