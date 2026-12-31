import { Search } from "lucide-react";
import { ShadcnInput as Input } from "@polka/ui/shadcn";

export function PeopleSearch({
  label,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <label className="people-search">
      <Search size={16} aria-hidden="true" />
      <Input
        type="search"
        maxLength={120}
        value={value}
        aria-label={label}
        placeholder={label}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
    </label>
  );
}
