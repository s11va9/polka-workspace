import { currentLanguage } from "@polka/ui/locale";
// PostgreSQL numeric sums travel as decimal strings; do not round through JS Number.
export function formatNumberTotal(value: string) {
  const [whole, fraction] = value.split(".");
  const integer = BigInt(whole!);
  const decimal = fraction?.replace(/0+$/u, "");
  const sign = integer === 0n && value.startsWith("-") && decimal ? "−" : "";
  const language = currentLanguage();
  return (
    sign +
    new Intl.NumberFormat(language).format(integer) +
    (decimal ? (language === "ru" ? "," : ".") + decimal : "")
  );
}
