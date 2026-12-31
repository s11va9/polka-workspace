export function initialTheme(): "light" | "dark" {
  try {
    return localStorage.getItem("polka.theme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}
