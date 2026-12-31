import { localDateFormat, tr } from "@polka/ui/locale";
import { useState } from "react";
import { ShadcnInput as Input } from "@polka/ui/shadcn";
import "./duration.css";

export function durationParts(seconds: number | null) {
  if (seconds === null) return { hours: "", minutes: "", seconds: "" };
  return {
    hours: String(Math.floor(seconds / 3600)),
    minutes: String(Math.floor((seconds % 3600) / 60)),
    seconds: seconds % 60 ? String(seconds % 60) : "",
  };
}
type Parts = ReturnType<typeof durationParts>;

export function durationValue({ hours, minutes, seconds }: Parts) {
  if (!hours && !minutes && !seconds) return null;
  if (
    ![hours, minutes, seconds].every((v) => /^\d*$/.test(v)) ||
    Number(minutes) > 59 ||
    Number(seconds) > 59
  )
    return Number.NaN;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

export function DurationFields({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: Parts;
  onChange: (value: Parts) => void;
  disabled: boolean;
}) {
  const [precise, setPrecise] = useState(Boolean(value.seconds));
  const field = (key: keyof Parts, name: string) => (
    <label>
      {name}
      <Input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="0"
        value={value[key]}
        onChange={(event) => onChange({ ...value, [key]: event.target.value })}
      />
    </label>
  );
  return (
    <fieldset className="time-duration" disabled={disabled}>
      <legend>{label}</legend>
      <div>
        {field("hours", tr("Часы"))}
        {field("minutes", tr("Минуты"))}
        {precise && field("seconds", tr("Секунды"))}
      </div>
      {!precise && (
        <button type="button" className="time-duration-precision" onClick={() => setPrecise(true)}>
          {tr("Указать секунды")}
        </button>
      )}
    </fieldset>
  );
}

export function formatTimeInstant(instant: string, timeZone?: string) {
  return localDateFormat({
    dateStyle: "short",
    timeStyle: "medium",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(instant));
}
