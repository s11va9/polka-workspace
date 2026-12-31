<#ftl output_format="plainText">
${msg(subjectKey, daysRemaining, reason)}

<#if messageKey == "customMessage">
${kcSanitize(customMessage)}
<#else>
${msg(messageKey, daysRemaining, reason)}

${msg("polkaContactAdmin")}
</#if>
