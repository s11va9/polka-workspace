<!doctype html>
<html lang="${lang}" class="polka-auth-page">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex,nofollow">
    <title>${msg("polkaSignIn")}</title>
    <link rel="icon" href="${url.resourcesPath}/img/polka-logo.svg" type="image/svg+xml">
    <link rel="stylesheet" href="${url.resourcesPath}/welcome/login.css">
    <script type="module" src="${url.resourcesPath}/welcome/login.js"></script>
    <script type="module" src="${url.resourcesPath}/js/polka-auth-session.js"></script>
  </head>
  <body data-sso-url="${url.ssoLoginInOtherTabsUrl}"<#if authenticationSession??> data-auth-session="${authenticationSession.authSessionIdHash}"</#if>>
    <main class="login-shell polka-login">
      <div class="login-layout">
        <header class="login-brand">
          <img src="${url.resourcesPath}/img/polka-logo.svg" alt="" width="38" height="38">
          <b>${msg("polkaBrand")}</b>
        </header>
        <section class="login-copy" aria-labelledby="login-title">
          <h1 id="login-title">${msg("polkaHeadline")} <em>${msg("polkaHeadlineAccent")}</em></h1>
          <p class="login-description">${msg("polkaIntro")}</p>
          <#if realm.password>
            <#assign failed = messagesPerField.existsError('username','password')>
            <form id="kc-form-login" class="login-form" action="${url.loginAction}" method="post">
              <#if !usernameHidden??>
                <label for="username"><#if realm.loginWithEmailAllowed>${msg("usernameOrEmail")}<#else>${msg("polkaUsername")}</#if></label>
                <input id="username" name="username" type="text" value="${(login.username!'')}"
                  autocomplete="username" autocapitalize="none" spellcheck="false" required
                  <#if failed>aria-invalid="true" aria-describedby="login-error"</#if>>
              </#if>
              <label for="password">${msg("password")}</label>
              <div class="login-password">
                <input id="password" name="password" type="password" autocomplete="current-password" required
                  <#if failed>aria-invalid="true" aria-describedby="login-error"</#if>>
                <button id="login-password-toggle" type="button" aria-label="${msg("polkaShowPassword")}" aria-controls="password" aria-pressed="false" hidden>
                  <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/>
                    <circle cx="12" cy="12" r="2.5"/>
                  </svg>
                </button>
              </div>
              <#if failed>
                <p class="login-error" id="login-error" role="alert">${kcSanitize(messagesPerField.getFirstError('username','password'))?no_esc}</p>
              <#elseif message?has_content>
                <p class="login-error" role="<#if message.type == 'error'>alert<#else>status</#if>">${kcSanitize(message.summary)?no_esc}</p>
              </#if>
              <#if realm.rememberMe && !usernameHidden??>
                <label class="login-remember"><input id="rememberMe" name="rememberMe" type="checkbox"<#if login.rememberMe??> checked</#if>> ${msg("rememberMe")}</label>
              </#if>
              <#if auth.selectedCredential?has_content>
                <input type="hidden" name="credentialId" value="${auth.selectedCredential}">
              </#if>
              <div class="login-form-actions">
                <button class="login-sign-in" id="kc-login" name="login" type="submit">${msg("polkaSignIn")}</button>
                <#if realm.resetPasswordAllowed><a href="${url.loginResetCredentialsUrl}">${msg("doForgotPassword")}</a></#if>
              </div>
            </form>
          </#if>
          <#if social.providers?? && social.providers?has_content>
            <ul class="login-providers">
              <#list social.providers as provider>
                <li><a href="${provider.loginUrl}">${provider.displayName!}</a></li>
              </#list>
            </ul>
          </#if>
        </section>
        <div class="login-demo-host" id="login-demo-root"></div>
      </div>
    </main>
  </body>
</html>
