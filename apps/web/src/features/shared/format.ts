import { localDateFormat, localPlurals, tr } from "@polka/ui/locale";
const plurals = localPlurals;
const nouns = {
  record: {
    get one() {
      return tr("запись");
    },
    get few() {
      return tr("записи");
    },
    get many() {
      return tr("записей");
    },
  },
  task: {
    get one() {
      return tr("задача");
    },
    get few() {
      return tr("задачи");
    },
    get many() {
      return tr("задач");
    },
  },
  member: {
    get one() {
      return tr("участник");
    },
    get few() {
      return tr("участника");
    },
    get many() {
      return tr("участников");
    },
  },
  object: {
    get one() {
      return tr("объект");
    },
    get few() {
      return tr("объекта");
    },
    get many() {
      return tr("объектов");
    },
  },
};

export function formatCount(count: number, noun: keyof typeof nouns) {
  const category = plurals.select(count);
  const form = category === "one" || category === "few" ? category : "many";
  return `${count} ${nouns[noun][form]}`;
}

export function taskProgress(shown: number, total: number | undefined) {
  if (total === undefined) return "";
  return shown === total ? formatCount(total, "task") : tr("{0} из {1} задач", shown, total);
}

const shortDate = localDateFormat({ day: "numeric", month: "short", timeZone: "UTC" });
const datedYear = localDateFormat({ day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
export function formatShortDate(value: string) {
  const date = new Date(`${value}T12:00:00Z`);
  return date.getUTCFullYear() === new Date().getFullYear() ? shortDate.format(date) : datedYear.format(date);
}

export const formatSeconds = (v: number | string | bigint) => {
  const n = BigInt(v),
    s = n < 0n ? -n : n;
  return tr("{0}{1}ч {2}м {3}с", n < 0n ? "−" : "", s / 3600n, (s % 3600n) / 60n, s % 60n);
};
