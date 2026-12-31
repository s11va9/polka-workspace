import { DomainError } from "@polka/kernel";
export function timerSeconds(start: Date, end: Date) {
  const seconds = (end.getTime() - start.getTime()) / 1000;
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > 315360000)
    throw new DomainError(
      "invalid_time",
      400,
      "Часы сервера изменились или таймер работает слишком долго. Отмените таймер и внесите факт вручную.",
    );
  return seconds;
}
export function timeEnd(start: string, seconds: number) {
  const end = new Date(Date.parse(start) + seconds * 1000);
  if (end.getUTCFullYear() > 2199)
    throw new DomainError("invalid_time", 400, "Окончание вне допустимого диапазона");
  return end;
}
