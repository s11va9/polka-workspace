const dayMs = 86400000;
export const day = (d: string) => new Date(d + "T00:00:00Z");
export const shift = (d: string, n: number) => {
  const v = day(d);
  v.setUTCDate(v.getUTCDate() + n);
  return v.toISOString().slice(0, 10);
};
export const span = (from: string, to: string) =>
  Math.round((day(to).getTime() - day(from).getTime()) / dayMs);
