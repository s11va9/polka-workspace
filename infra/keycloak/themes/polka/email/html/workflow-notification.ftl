<#import "template.ftl" as layout>
<@layout.emailLayout>
  <h2>${msg(subjectKey, daysRemaining, reason)}</h2>
  <#if messageKey == "customMessage">
    <p>${kcSanitize(customMessage)?no_esc}</p>
  <#else>
    <p>${msg(messageKey, daysRemaining, reason)}</p>
    <p>${msg("polkaContactAdmin")}</p>
  </#if>
</@layout.emailLayout>
