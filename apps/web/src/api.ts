import { translatedError, tr } from "@polka/ui/locale";
import { PolkaClient, ApiError } from "@polka/api-client";
import { getRuntimeConfig } from "./runtime-config.js";
import { auth } from "./auth.js";
export const getAccessToken = async () => {
  const user = await auth.getUser();
  if (!user || user.expired) throw new ApiError("unauthorized", 401, tr("Войдите повторно"));
  return user.access_token;
};
export const client = new PolkaClient(getRuntimeConfig().apiURL, getAccessToken);
// Server messages are written for people and never contain closed data; anything else gets a fallback.
export const explain = (error: unknown, fallback: string) =>
  error instanceof ApiError && error.status < 500 && error.code !== "unexpected_error"
    ? translatedError(error.message, fallback)
    : fallback;
