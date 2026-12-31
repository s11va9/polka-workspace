// Require an explicit target before launching a browser or sending demo credentials.
export function qaOrigin(value = process.env.POLKA_QA_ORIGIN) {
  const url = URL.parse(value ?? "");
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  ) {
    throw new Error("Set POLKA_QA_ORIGIN to the test server origin, e.g. http://localhost:4173");
  }
  return url.origin;
}
