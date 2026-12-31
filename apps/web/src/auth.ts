import { getRuntimeConfig } from "./runtime-config.js";
import { UserManager, WebStorageStateStore } from "oidc-client-ts";
export const auth = new UserManager({
  authority: getRuntimeConfig().oidcAuthority,
  client_id: getRuntimeConfig().oidcClientId,
  redirect_uri: new URL("/auth/callback", location.origin).href,
  post_logout_redirect_uri: new URL("/", location.origin).href,
  response_type: "code",
  scope: "openid profile email",
  automaticSilentRenew: true,
  accessTokenExpiringNotificationTimeInSeconds: 15,
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
});
