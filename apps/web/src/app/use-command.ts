import { useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { ApiError } from "@polka/api-client";
export function useCommand<T>(
  run: (v: T) => Promise<unknown>,
  done: (value: unknown) => void,
  refresh: () => void,
) {
  const intent = useRef<T | null>(null);
  const mutation = useMutation({
    mutationFn: run,
    onSuccess: (value) => {
      intent.current = null;
      done(value);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.status < 500) {
        intent.current = null;
        if (e.status === 409) refresh();
      }
    },
  });
  return {
    ...mutation,
    frozen:
      mutation.isPending ||
      (mutation.isError && (!(mutation.error instanceof ApiError) || mutation.error.status >= 500)),
    submit: (input: T) => {
      intent.current ??= input;
      mutation.mutate(intent.current);
    },
  };
}
