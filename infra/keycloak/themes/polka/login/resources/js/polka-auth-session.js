import { checkAuthSession, startSessionPolling } from "./authChecker.js";

const { ssoUrl, authSession } = document.body.dataset;
if (ssoUrl) startSessionPolling(ssoUrl);
if (authSession) checkAuthSession(authSession);
