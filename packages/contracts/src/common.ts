import { z } from "zod";
export const Id = z.uuid();
export const LanguageSchema = z.enum(["en", "ru", "zh-CN"]);
export type Language = z.infer<typeof LanguageSchema>;
export const Version = z.number().int().positive();
// A short label typed by a person: trimmed, no control characters (line breaks included).
export const Label = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}]*$/u, "Недопустимые символы");
export const nonEmpty = (value: object) => Object.keys(value).length > 0;
