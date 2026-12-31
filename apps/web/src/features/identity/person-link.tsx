import { currentLanguage, tr } from "@polka/ui/locale";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import "./people.css";

export function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => Array.from(word)[0])
      .join("")
      .toLocaleUpperCase(currentLanguage()) || "?"
  );
}
export function PersonLink({
  id,
  name,
  children,
  className,
  online,
  active = true,
  onClick,
}: {
  id: string;
  name: string;
  children?: ReactNode;
  className?: string;
  online?: boolean;
  active?: boolean;
  onClick?: () => void;
}) {
  if (!active)
    return (
      <span className={className ?? "person-link"} title={name + tr(" · не в проекте")}>
        {children ?? name}
      </span>
    );
  return (
    <Link
      to="/"
      search={{ section: "profile", person: id }}
      aria-label={tr("Профиль: {0}", name)}
      className={className ?? "person-link"}
      title={name + (online ? tr(" · онлайн") : "")}
      data-online={online}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.();
      }}
    >
      {children ?? name}
    </Link>
  );
}
export function PersonAvatar({ name, online }: { name: string; online?: boolean }) {
  return (
    <span className="person-avatar" data-online={online} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
